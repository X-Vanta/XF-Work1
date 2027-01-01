import type { FastifyInstance, FastifyReply } from 'fastify'
import { z } from 'zod'
import { ModelError, type LlmClient } from '../../infra/llm.js'
import type { ChatRequest } from '../../shared/types.js'
import { configRoutes } from './config.js'
import { fallbackRecommend } from './fallback.js'
import { descriptionInput } from './prompts.js'
import { AiService, audit, chat, fromRow, type Emit } from './service.js'
import { safeData } from './streamFilter.js'
import { menu, priced } from './tools.js'

const field = z.string().trim().min(1).max(120)
const description = z.object({ name: field, category: z.string().max(120).optional(), spicy: z.string().max(120).optional(),
  ingredients: z.array(field).max(100).default([]), allergens: z.array(field).max(100).default([]) })

async function stream(service: AiService, reply: FastifyReply, input: ChatRequest, prompt?: string, useSnapshot = false) {
  const log = audit(prompt ? 'description' : 'chat', input)
  const controller = new AbortController(), { signal } = controller
  const raw = reply.raw
  let disconnected = false, key = ''
  const close = () => { disconnected = true; controller.abort() }
  raw.once('close', close)
  reply.hijack()
  raw.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no', Connection: 'keep-alive' })
  raw.flushHeaders?.()
  const heartbeat = setInterval(() => { if (!raw.destroyed) raw.write(': keepalive\n\n') }, 8000)
  const timeout = setTimeout(() => controller.abort(), 40000)
  const emit: Emit = ({ event, data }) => {
    if (!raw.destroyed && !disconnected) raw.write('event: ' + event + '\ndata: ' + JSON.stringify(safeData(data, key)) + '\n\n')
  }
  let errorCode = 'LLM_EMPTY'
  try {
    const config = await service.connection()
    key = config.apiKey
    log.model = config.model
    log.request = safeData(input, key)
    if (prompt) await service.describe(log, config, prompt, signal, emit)
    else {
      const order = await service.run(log, config, signal, emit, useSnapshot)
      signal.throwIfAborted()
      await service.remember(log, order)
      const { items, patch, checkout, quickReplies } = log.response
      if (items.length) emit({ event: 'cards', data: { items, title: order.title } })
      if (patch.length) emit({ event: 'cart', data: { patch, reason: 'user_confirmed' } })
      if (checkout) emit({ event: 'cart', data: { patch: [], reason: 'go_checkout' } })
      if (quickReplies.length) emit({ event: 'quick_replies', data: { items: quickReplies } })
    }
    log.status = 'ok'
  } catch (e) {
    errorCode = signal.aborted ? 'LLM_TIMEOUT' : e instanceof ModelError ? e.code : 'LLM_EMPTY'
  } finally {
    clearInterval(heartbeat)
    clearTimeout(timeout)
    if (disconnected) log.status = 'aborted'
    try {
      const { messageId, usage, latencyMs, model, tools } = await service.record(log, key)
      if (log.status === 'ok') emit({ event: 'done', data: { messageId, usage, latencyMs, model, tools } })
      else emit({ event: 'error', data: { code: errorCode, message: '' } })
    } catch {
      reply.log.error('点单助手日志写入失败')
      emit({ event: 'error', data: { code: 'LLM_EMPTY', message: '' } })
    } finally {
      raw.off('close', close)
      if (!raw.destroyed) raw.end()
    }
  }
}

export function aiRoutes(app: FastifyInstance, secret: string, llm: LlmClient) {
  const db = app.prisma, admin = { onRequest: app.auth.requireAdmin }
  const service = new AiService(db, app.words, app.events, secret, llm)
  const ipBuckets = new Map<string, number[]>()
  configRoutes(app, db, secret, llm)
  app.get('/ai/logs', admin, async () => (await db.aiLog.findMany({ orderBy: { at: 'desc' }, take: 200 })).map(fromRow))
  app.post('/ai/chat', { config: { rateLimit: { hook: 'preHandler', max: 15, timeWindow: 60000,
    keyGenerator: req => {
      const body = req.body && typeof req.body === 'object' ? (req.body as Partial<ChatRequest>) : undefined
      return req.ip + ':' + chat.shape.sessionId.parse(body?.sessionId)
    } } } },
    async (req, reply) => {
      const now = Date.now()
      const stamps = (ipBuckets.get(req.ip) ?? []).filter(t => now - t < 60000)
      if (stamps.length >= 60) {
        return reply.code(429).send({ code: 'RATE_LIMIT', message: '尝试次数过多，请稍后再试' })
      }
      stamps.push(now)
      ipBuckets.set(req.ip, stamps)
      const hasCart = Boolean(req.body && typeof req.body === 'object' && Object.hasOwn(req.body, 'cart'))
      return stream(service, reply, chat.parse(req.body), undefined, !hasCart)
    })
  app.post('/ai/fallback', { config: { rateLimit: { max: 30, timeWindow: 60000 } } }, async req => {
    const input = chat.parse(req.body)
    const [store, dishes] = await Promise.all([db.storeConfig.findUniqueOrThrow({ where: { id: 1 } }), menu(db)])
    return fallbackRecommend(input, dishes, app.words, store.recommendationLimit ?? 6)
  })
  app.post('/ai/cart', { config: { rateLimit: { max: 60, timeWindow: 60000 } } }, async (req, reply) => {
    const { sessionId, cart } = chat.pick({ sessionId: true, cart: true }).parse(req.body)
    const cartJson = JSON.stringify(priced(cart, await menu(db)))
    const updatedAt = Date.now()
    await db.aiSession.upsert({ where: { sessionId }, update: { cartJson, updatedAt }, create: {
      sessionId, table: '', dineType: 'dine_in', mode: 'standard', cartJson, lastCardsJson: '[]', updatedAt } })
    return reply.code(204).send()
  })
  app.post('/ai/description', { ...admin, config: { rateLimit: { max: 15, timeWindow: 60000 } } }, async (req, reply) => {
    const dish = description.parse(req.body)
    await stream(service, reply, { sessionId: 'admin', table: '后台', mode: 'standard', dineType: 'dine_in', cart: [],
      message: '[写描述] ' + dish.name }, descriptionInput(dish))
  })
  return service
}
