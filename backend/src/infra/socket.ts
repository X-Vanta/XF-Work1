import { randomUUID } from 'node:crypto'
import { ServerResponse, type IncomingMessage } from 'node:http'
import { Server } from 'socket.io'
import type { FastifyInstance } from 'fastify'
import type { Auth } from '../modules/auth/index.js'
import { orderNumber } from '../modules/orders/checkout.js'
import type { RealtimeBridge } from './realtimeBridge.js'
import type { SocketEvent } from '../shared/types.js'
import { secureCookie } from '../config.js'

const admin = 'role:admin', kitchen = 'role:kds', customer = 'role:customer'
const staff = [admin, kitchen], publicMenu = [admin, customer], all = [admin, kitchen, customer]
const rooms: Record<SocketEvent, string[]> = {
  'order:new': staff, 'order:updated': staff, 'order:ack': staff, 'staff:call': staff, 'order:reminded': staff,
  'ai:log': [admin], 'kds:pin': [kitchen],
  'menu:dish_updated': publicMenu, 'words:updated': publicMenu, 'queue:updated': publicMenu,
  'menu:reload': all, 'store:status': all, 'order:status': all, connection: [],
}

export function socketGateway(app: FastifyInstance, auth: Auth, ack: (orderNo: string) => Promise<void>,
  observer?: RealtimeBridge): RealtimeBridge {
  const secure = secureCookie()
  const io = new Server(app.server, { path: '/socket.io', maxHttpBufferSize: 16384,
    allowRequest(req, done) {
      const origin = req.headers.origin
      done(null, !origin || URL.parse(origin)?.host === req.headers.host)
    } })
  // Engine.IO 在 Fastify 之前接管整个前缀，只接受握手与传输端点。
  io.engine.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (res instanceof ServerResponse && !req.url?.startsWith('/socket.io/?')) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ code: 'NOT_FOUND', message: '未找到该资源' }))
      return
    }
    next()
  })
  // 页面可能先建立连接再登录。此标识仅用于通知同一浏览器重新握手，不参与授权。
  const clients = new WeakMap<IncomingMessage, string>()
  io.engine.on('initial_headers', (headers: Record<string, string>, req: IncomingMessage) => {
    const current = app.parseCookie(req.headers.cookie ?? '').realtime_client
    const client = current || randomUUID()
    clients.set(req, client)
    if (!current) headers['Set-Cookie'] = app.serializeCookie('realtime_client', client, {
      path: '/', httpOnly: true, sameSite: 'lax',
      secure: secure('encrypted' in req.socket && !!req.socket.encrypted, req.headers['x-forwarded-proto']),
    })
  })
  io.use(async (socket, next) => {
    try {
      const cookies = app.parseCookie(socket.handshake.headers.cookie ?? '')
      const session = await auth.adminSession(cookies.admin_session) ?? await auth.kdsSession(cookies.kds_session)
      socket.data.room = session ? 'role:' + session.role : customer
      socket.data.expires = session?.exp
      socket.data.client = clients.get(socket.request) ?? cookies.realtime_client
      next()
    } catch { next(new Error('暂时无法连接，请稍后重试')) }
  })
  io.on('connection', socket => {
    const room: string = socket.data.room
    void socket.join(room)
    if (socket.data.expires) {
      const expiry = setTimeout(() => {
        void socket.leave(room)
        socket.conn.close()
      }, Math.max(0, socket.data.expires - Date.now()))
      expiry.unref()
      socket.once('disconnect', () => clearTimeout(expiry))
    }
    if (room !== kitchen) return
    const token = app.parseCookie(socket.handshake.headers.cookie ?? '').kds_session
    socket.on('order:ack', async data => {
      const no = orderNumber.safeParse(data?.orderNo)
      if (!no.success || !socket.rooms.has(kitchen)) return
      try {
        if (await auth.kdsSession(token)) await ack(no.data)
      } catch { app.log.warn('后厨收单确认未完成') }
    })
  })
  app.addHook('onResponse', async (req, reply) => {
    if (reply.statusCode >= 300) return
    const url = req.routeOptions.url
    if (!url || !['/api/admin/login', '/api/kds/login', '/api/admin/logout', '/api/kds/logout', '/api/admin/password', '/api/kds/pin'].includes(url)) return
    const client = req.cookies.realtime_client
    for (const socket of io.sockets.sockets.values()) {
      const invalidate = (url === '/api/admin/password' && socket.rooms.has(admin)) ||
        (url === '/api/kds/pin' && socket.rooms.has(kitchen))
      if (invalidate || (client && client === socket.data.client)) {
        void socket.leave(socket.data.room)
        socket.conn.close()
      }
    }
  })
  app.addHook('preClose', async () => { io.disconnectSockets(true); io.engine.close() })
  app.addHook('onClose', async () => { await io.close() })
  return {
    publish(event, data) {
      const targets = rooms[event]
      if (targets.length) io.to(targets).emit(event, data)
      if (event === 'order:updated' && 'timeline' in data) {
        const { orderNo, status, timeline, aheadCount, estimatedMinutes, adjustments, totalFen, table } = data
        const hasAdjust = Boolean(adjustments?.length)
        io.to(customer).emit(event, {
          orderNo, status, timeline, aheadCount, estimatedMinutes,
          ...(hasAdjust ? { totalFen, table, adjustments } : {}),
        })
      }
      observer?.publish(event, data)
    },
  }
}
