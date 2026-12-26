import 'dotenv/config'
import { frontendDirectory } from './config.js'
import { frontendRoutes } from './infra/frontend.js'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { randomBytes } from 'node:crypto'
import Fastify, { LogController } from 'fastify'
import cookie from '@fastify/cookie'
import multipart from '@fastify/multipart'
import rateLimit from '@fastify/rate-limit'
import serveStatic from '@fastify/static'
import { ZodError } from 'zod'
import { ensureSeeded } from '../prisma/seed.js'
import { openDatabase } from './infra/prisma.js'
import { ApiError } from './infra/errors.js'
import type { RealtimeBridge } from './infra/realtimeBridge.js'
import { socketGateway } from './infra/socket.js'
import type { FetchImpl } from './infra/webhook.js'
import { Scheduler } from './infra/scheduler.js'
import { Notifications, notificationRoutes } from './modules/notifications/index.js'
import { Orders } from './modules/orders/service.js'
import { orderRoutes } from './modules/orders/index.js'
import { createAuth, authRoutes } from './modules/auth/index.js'
import { WordService, wordRoutes } from './modules/words/index.js'
import { OpenAiClient, type LlmClient } from './infra/llm.js'
import { initConfig } from './modules/ai/config.js'
import type { VoiceProvider } from './infra/voiceProvider.js'
import { voiceRoutes } from './modules/voice/index.js'
import { aiRoutes } from './modules/ai/index.js'
import { menuRoutes } from './modules/menu/index.js'

declare module 'fastify' {
  interface FastifyInstance {
    prisma: Awaited<ReturnType<typeof openDatabase>>
    auth: ReturnType<typeof createAuth>
    words: WordService
    events: RealtimeBridge
    scheduler: Scheduler
    notifications: Notifications
  }
}

interface Options {
  databaseUrl?: string
  uploadsDir?: string
  secret?: string
  events?: RealtimeBridge
  logger?: boolean
  fetchImpl?: FetchImpl
  llm?: LlmClient
  voiceProvider?: VoiceProvider
}

export async function buildApp(options: Options = {}) {
  const production = process.env.NODE_ENV === 'production'
  const secret = options.secret ?? process.env.APP_SECRET ?? (production ? '' : randomBytes(32).toString('hex'))
  if (Buffer.byteLength(secret) < 32) throw new Error('请配置至少 32 字节的 APP_SECRET')
  const app = Fastify({ logger: options.logger ?? false, logController: new LogController({ disableRequestLogging: true }) })
  const db = await openDatabase(options.databaseUrl)
  app.addHook('onClose', async () => db.$disconnect())
  try {
    await ensureSeeded(db)
    await initConfig(db, secret)
    const root = resolve(options.uploadsDir ?? process.env.UPLOADS_DIR ?? 'uploads')
    await mkdir(resolve(root, 'dishes'), { recursive: true })
    const auth = createAuth(db, secret)
    const words = new WordService(db)
    await words.load()
    app.setErrorHandler((error: Error & {statusCode?: number}, req, reply) => {
      if (error instanceof ApiError) return reply.code(error.statusCode).send({ code: error.code, message: error.message })
      const status = error instanceof ZodError ? 400 : error.statusCode ?? 500
      if (status === 429) return reply.code(429).send({ code: 'RATE_LIMIT', message: '尝试次数过多，请稍后再试' })
      if (status >= 400 && status < 500) return reply.code(status).send({ code: 'INVALID_INPUT',
        message: status === 413 ? '提交内容过大，请压缩后再试' : '请检查提交的信息' })
      req.log.error({ requestId: req.id, route: req.routeOptions.url }, '请求处理失败')
      return reply.code(500).send({ code: 'INTERNAL_ERROR', message: '服务暂时不可用，请稍后再试' })
    })
    app.setNotFoundHandler((_, reply) => reply.code(404).send({ code: 'NOT_FOUND', message: '未找到该资源' }))
    await app.register(cookie)
    const notifications = new Notifications(db, secret, app.log, options.fetchImpl)
    const events: RealtimeBridge = socketGateway(app, auth, no => orders.ack(no), options.events)
    const orders = new Orders(db, events, notifications)
    const scheduler = new Scheduler(db, orders, notifications, events, app.log)
    app.addHook('onReady', async () => { scheduler.start() })
    app.addHook('onClose', async () => {
      await scheduler.stop()
      await notifications.drain()
    })
    await app.register(rateLimit, { global: false })
    await app.register(multipart, { limits: { fileSize: 1024 * 1024 } })
    await app.register(serveStatic, { root, prefix: '/uploads/', index: false, dotfiles: 'deny',
      setHeaders: res => res.setHeader('X-Content-Type-Options', 'nosniff') })
    app.decorate('prisma', db).decorate('auth', auth).decorate('words', words).decorate('events', events)
    await app.register(async api => {
      authRoutes(api, db, auth, secret, events)
      wordRoutes(api, words, auth, events)
      menuRoutes(api, db, auth, words, events, root)
      orderRoutes(api, db, auth, orders)
      notificationRoutes(api, auth, notifications)
      const ai = aiRoutes(api, secret, options.llm ?? new OpenAiClient())
      voiceRoutes(api, ai, root, options.voiceProvider)
    }, { prefix: '/api' })
    const frontend = frontendDirectory()
    if (frontend) await frontendRoutes(app, frontend)
    return app.decorate('scheduler', scheduler).decorate('notifications', notifications)
  } catch (error) {
    await db.$disconnect()
    throw error
  }
}
