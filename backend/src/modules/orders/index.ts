import type { FastifyInstance } from 'fastify'
import type { Prisma, PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { ApiError, check } from '../../infra/errors.js'
import type { Auth } from '../auth/index.js'
import { orderNumber, publicOrder, withItems } from './checkout.js'
import { active, pending, queueFor, orderQueues, withQueue } from './queue.js'
import { stages, type Orders } from './service.js'

const params = z.object({ orderNo: z.string().min(1) })
const query = z.strictObject({ ids: z.string().optional(), status: z.literal('active').optional() })
const statusBody = z.strictObject({ status: z.enum([...stages, 'cancelled']) })
const adminStatusBody = z.strictObject({ status: z.enum(['cooking', 'ready', 'done']) })
const cancelBody = z.strictObject({ reason: z.string().trim().max(100).optional() })
const callBody = z.strictObject({ table: z.string().trim().min(1).max(120), orderNo: orderNumber.optional() })

export function orderRoutes(app: FastifyInstance, db: PrismaClient, auth: Auth, orders: Orders) {
  const kitchen = { onRequest: auth.requireKdsOrAdmin }
  const admin = { onRequest: app.auth.requireAdmin }
  const readOrders = (where: Prisma.OrderWhereInput) => db.$transaction(async tx => {
    const rows = await tx.order.findMany({ where, include: withItems, orderBy: [{ createdAt: 'desc' }, { orderNo: 'desc' }] })
    const queues = rows.some(row => pending.includes(row.status)) ? await orderQueues(tx) : []
    const byNumber = new Map(queues.map(queue => [queue.orderNo, queue]))
    return rows.map(row => withQueue(publicOrder(row), byNumber.get(row.orderNo)))
  })
  app.post('/orders', async (req, reply) => {
    const result = await orders.submit(req.headers['idempotency-key'], req.body)
    return reply.code(result.status).send(result)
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
  app.post('/admin/orders/:orderNo/status', admin, async req => {
    const { status } = adminStatusBody.parse(req.body)
    return orders.intervene(params.parse(req.params).orderNo, status)
  })
  app.post('/admin/orders/:orderNo/cancel', admin, async req => {
    cancelBody.parse(req.body === undefined ? {} : req.body)
    return orders.intervene(params.parse(req.params).orderNo, 'cancelled')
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
  app.post('/staff/call', async (req, reply) => {
    await orders.call(callBody.parse(req.body))
    return reply.code(204).send()
  })
}
