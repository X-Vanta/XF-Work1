import type { FastifyInstance } from 'fastify'
import type { Prisma, PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { ApiError, check } from '../../infra/errors.js'
import type { Auth } from '../auth/index.js'
import { orderNumber, publicOrder, withItems } from './checkout.js'
import { active, pending, queueFor, orderQueues, withQueue, estimate } from './queue.js'
import { bizDay } from './checkout.js'
import { stages, type Orders } from './service.js'

const params = z.object({ orderNo: z.string().min(1) })
const itemParams = z.object({ orderNo: z.string().min(1), itemId: z.coerce.number().int().positive() })
const query = z.strictObject({ ids: z.string().optional(), status: z.literal('active').optional() })
const statusBody = z.strictObject({ status: z.enum([...stages, 'cancelled']) })
const adminStatusBody = z.strictObject({ status: z.enum(['cooking', 'ready', 'done']) })
const cancelBody = z.strictObject({ reason: z.string().trim().max(100).optional() })
const callBody = z.strictObject({ table: z.string().trim().min(1).max(120), orderNo: orderNumber.optional() })
const remindBody = z.strictObject({ table: z.string().trim().min(1).max(120).optional() })
const refundBody = z.strictObject({ qty: z.int32().min(1).max(99), reason: z.string().trim().max(80).optional() })
const transferBody = z.strictObject({ table: z.string().trim().regex(/^[A-Z]{1,4}\d{1,4}$/) })

export function orderRoutes(app: FastifyInstance, db: PrismaClient, auth: Auth, orders: Orders) {
  const kitchen = { onRequest: auth.requireKdsOrAdmin }
  const admin = { onRequest: app.auth.requireAdmin }
  const submitLimit = { config: { rateLimit: { max: 120, timeWindow: 60000 } } }
  const callLimit = { config: { rateLimit: { max: 30, timeWindow: 60000 } } }
  const remindLimit = { config: { rateLimit: { max: 15, timeWindow: 60000 } } }
  const pulseLimit = { config: { rateLimit: { max: 60, timeWindow: 60000 } } }
  const readOrders = (where: Prisma.OrderWhereInput) => db.$transaction(async tx => {
    const rows = await tx.order.findMany({ where, include: withItems, orderBy: [{ createdAt: 'desc' }, { orderNo: 'desc' }] })
    const queues = rows.some(row => pending.includes(row.status)) ? await orderQueues(tx) : []
    const byNumber = new Map(queues.map(queue => [queue.orderNo, queue]))
    return rows.map(row => withQueue(publicOrder(row), byNumber.get(row.orderNo)))
  })
  app.post('/orders', submitLimit, async (req, reply) => {
    const result = await orders.submit(req.headers['idempotency-key'], req.body)
    return reply.code(result.status).send(result)
  })
  // 公开只读：当日灶台脉搏，供顾客端在点餐前了解后厨排队情况。
  app.get('/kitchen/pulse', pulseLimit, async () => {
    return db.$transaction(async tx => {
      const store = await tx.storeConfig.findUniqueOrThrow({ where: { id: 1 } })
      const count = await tx.order.count({ where: { bizDate: bizDay(Date.now()), status: { in: pending } } })
      return { open: store.open, pending: count, etaMin: count ? estimate('', count, store).etaMin : store.baseMinutes }
    })
  })
  app.get('/orders', async req => {
    const { ids, status } = query.parse(req.query)
    if (ids === undefined) await auth.requireKdsOrAdmin(req)
    const numbers = ids?.split(',').filter(Boolean)
    if (numbers) {
      if (!numbers.length) return []
      check(numbers.length <= 50, '一次最多查询 50 单')
    }
    return readOrders({
      orderNo: numbers ? { in: numbers } : undefined, status: status ? { in: active } : undefined,
    })
  })
  app.get('/orders/:orderNo', async req => {
    const [order] = await readOrders(params.parse(req.params))
    if (!order) throw new ApiError('ORDER_NOT_FOUND', '未找到订单', 404)
    return order
  })
  app.get('/admin/orders/:orderNo/meta', admin, async req => {
    const { orderNo } = params.parse(req.params)
    const row = await db.order.findUnique({ where: { orderNo }, include: withItems })
    if (!row) throw new ApiError('ORDER_NOT_FOUND', '未找到订单', 404)
    const children = await db.order.findMany({
      where: { parentNo: orderNo },
      select: { orderNo: true, pickupNo: true, status: true, totalFen: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    })
    let adjustments: unknown[] = []
    if (row.adjustmentsJson) {
      try { adjustments = JSON.parse(row.adjustmentsJson) } catch { adjustments = [] }
    }
    return {
      orderNo: row.orderNo,
      cancelReason: row.cancelReason ?? '',
      remindCount: row.remindCount,
      lastRemindAt: row.lastRemindAt ? Number(row.lastRemindAt) : undefined,
      adjustments,
      items: row.items.map(({ orderNo: _o, ...item }) => item),
      children: children.map(c => ({ ...c, createdAt: Number(c.createdAt) })),
    }
  })
  app.post('/admin/orders/:orderNo/status', admin, async req => {
    const { status } = adminStatusBody.parse(req.body)
    return orders.intervene(params.parse(req.params).orderNo, status)
  })
  app.post('/admin/orders/:orderNo/cancel', admin, async req => {
    const { reason } = cancelBody.parse(req.body === undefined ? {} : req.body)
    return orders.intervene(params.parse(req.params).orderNo, 'cancelled', reason)
  })
  app.post('/admin/orders/:orderNo/items/:itemId/refund', admin, async req => {
    const { orderNo, itemId } = itemParams.parse(req.params)
    const { qty, reason } = refundBody.parse(req.body)
    return orders.refundItem(orderNo, itemId, qty, reason ?? '')
  })
  app.post('/admin/orders/:orderNo/transfer', admin, async req => {
    const { orderNo } = params.parse(req.params)
    const { table } = transferBody.parse(req.body)
    return orders.transferTable(orderNo, table)
  })
  app.post('/orders/:orderNo/remind', remindLimit, async req => {
    const { orderNo } = params.parse(req.params)
    const { table } = remindBody.parse(req.body === undefined ? {} : req.body)
    return orders.remind(orderNo, table)
  })
  app.get('/orders/:orderNo/queue', async req => {
    const { orderNo } = params.parse(req.params)
    return db.$transaction(tx => queueFor(tx, orderNo))
  })
  app.post('/orders/:orderNo/ack', kitchen, async (req, reply) => {
    await orders.ack(params.parse(req.params).orderNo)
    return reply.code(204).send()
  })
  app.post('/orders/:orderNo/status', kitchen, async (req, reply) => {
    const { status } = statusBody.parse(req.body)
    if (status === 'cancelled' && !auth.authenticated.has(req)) {
      throw new ApiError('FORBIDDEN', '仅店主可以取消订单', 403)
    }
    await orders.status(params.parse(req.params).orderNo, status)
    return reply.code(204).send()
  })
  app.post('/staff/call', callLimit, async (req, reply) => {
    await orders.call(callBody.parse(req.body))
    return reply.code(204).send()
  })
}
