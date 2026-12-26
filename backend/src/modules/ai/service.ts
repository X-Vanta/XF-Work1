import { randomUUID } from 'node:crypto'
import type { AiLog, PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { redactSensitive } from '../../infra/crypto.js'
import { ModelError, type Connection, type LlmClient, type LlmInput, type Message } from '../../infra/llm.js'
import type { RealtimeBridge } from '../../infra/realtimeBridge.js'
import type { AiLogEntry, ChatRequest, StreamEvent, Usage } from '../../shared/types.js'
import { addedSpeech, countSpoken, speakItems, spokenPrice } from '../../shared/speech.js'
import type { WordService } from '../words/index.js'
import { connect } from './config.js'
import { descriptionPrompt, systemPrompt } from './prompts.js'
import { safeData, scrub, StreamFilter } from './streamFilter.js'
import { Ordering, capNotice, labels, menu, priced, tools } from './tools.js'

export const context = z.object({ sessionId: z.string().trim().min(1).max(128).default(() => randomUUID()),
  table: z.string().regex(/^[\p{L}\d_-]{0,32}$/u).default(''), dineType: z.enum(['dine_in', 'takeaway']).default('dine_in'),
  mode: z.enum(['standard', 'elder']).default('standard'), cart: z.array(z.object({ dishId: z.int32().positive(),
    specKey: z.string().max(4096).default('default'), qty: z.int32().min(1).max(99), remark: z.string().max(30).default(''),
    name: z.string().default(''), unit: z.string().default(''), price: z.number().default(0), ai: z.boolean().optional() })).max(99).default([]) })
export const chat = context.extend({ sessionId: context.shape.sessionId.unwrap(), message: z.string().trim().min(1).max(2000) })
export type Emit = (event: StreamEvent) => void
export function audit(kind: AiLogEntry['kind'], request: ChatRequest) {
  return { kind, request, at: Date.now(), model: '', messageId: randomUUID(), status: 'error', latencyMs: 0,
    usage: { total_tokens: 0 }, filterMs: 0, filtered: [], tools: [],
    response: { text: '', patch: [], items: [], checkout: false, quickReplies: [] } } as AiLogEntry & { filterMs: number }
}
type Log = ReturnType<typeof audit>
export function fromRow(row: AiLog): AiLogEntry {
  const { messageId, kind, model, status, latencyMs, filterMs } = row
  return { messageId, kind: kind as AiLogEntry['kind'], model, status: status as AiLogEntry['status'], latencyMs, filterMs,
    at: Number(row.at), request: JSON.parse(row.requestJson), tools: JSON.parse(row.toolsJson),
    response: JSON.parse(row.responseJson), filtered: JSON.parse(row.filteredJson), usage: { total_tokens: row.totalTokens,
      prompt_tokens: row.promptTokens ?? undefined, completion_tokens: row.completionTokens ?? undefined } }
}
function accumulate(log: Log, usage?: Usage) {
  for (const key of ['total_tokens', 'prompt_tokens', 'completion_tokens'] as const) {
    const n = usage?.[key]
    if (n != null && Number.isSafeInteger(n) && n >= 0) log.usage[key] = Math.min(2147483647, (log.usage[key] ?? 0) + n)
  }
}
export function untilAbort<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new ModelError('LLM_TIMEOUT'))
    if (signal.aborted) abort()
    else signal.addEventListener('abort', abort, { once: true })
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

export class AiService {
  constructor(readonly db: PrismaClient, private words: WordService, private events: RealtimeBridge,
    private secret: string, private llm: LlmClient) {}
  connection() { return connect(this.db, this.secret) }
  async record(log: Log, key: string) {
    log.latencyMs = Date.now() - log.at
    const entry = safeData(log, key)
    entry.request = redactSensitive(entry.request) as ChatRequest
    entry.tools = redactSensitive(entry.tools) as Log['tools']
    entry.response = redactSensitive(entry.response) as Log['response']
    const { messageId, kind, model, filterMs, latencyMs, status, usage } = entry
    const saved = await this.db.aiLog.create({ data: { messageId, kind: kind!, model, at: entry.at, filterMs, latencyMs, status,
      promptTokens: usage.prompt_tokens, completionTokens: usage.completion_tokens, totalTokens: usage.total_tokens,
      requestJson: JSON.stringify(entry.request), toolsJson: JSON.stringify(entry.tools), responseJson: JSON.stringify(entry.response),
      filteredJson: JSON.stringify(entry.filtered) } })
    const result = fromRow(saved)
    this.events.publish('ai:log', result)
    return result
  }
  async remember(log: Log, order: Ordering) {
    const { request, response } = log
    const { sessionId, table, mode, dineType } = request
    const updatedAt = Date.now(), cartJson = JSON.stringify(order.cart)
    const lastCardsJson = response.items.length ? JSON.stringify(response.items) : undefined
    await this.db.$transaction(async db => {
      await db.aiSession.upsert({ where: { sessionId }, update: { table, mode, dineType, cartJson, lastCardsJson, updatedAt },
        create: { sessionId, table, mode, dineType, cartJson, lastCardsJson: lastCardsJson ?? '[]', updatedAt } })
      await db.aiMessage.createMany({ data: [{ role: 'user', content: request.message }, { role: 'assistant', content: response.text }]
        .map(row => ({ ...row, sessionId, createdAt: updatedAt })) })
      const cutoff = await db.aiMessage.findFirst({ where: { sessionId }, orderBy: { id: 'desc' }, skip: 19 })
      if (cutoff) await db.aiMessage.deleteMany({ where: { sessionId, id: { lt: cutoff.id } } })
    })
  }
  private async invoke(log: Log, input: LlmInput, signal: AbortSignal, filter: StreamFilter) {
    const controller = new AbortController()
    const active = AbortSignal.any([signal, controller.signal])
    const firstToken = setTimeout(() => controller.abort(), 20000)
    try {
      const work = log.kind === 'voice' ? this.llm.complete(input, active) : this.llm.stream(input, active, text => {
        clearTimeout(firstToken)
        if (!active.aborted && text) filter.push(text)
      })
      const result = await untilAbort(work, active)
      accumulate(log, result.usage)
      return result
    } finally { clearTimeout(firstToken) }
  }
  async describe(log: Log, config: Connection, prompt: string, signal: AbortSignal, emit: Emit) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const filter = new StreamFilter(this.words, 'description', log, text => {
        log.response.text += text
        emit({ event: 'delta', data: { text } })
      }, config.apiKey)
      const correction = attempt ? '\n上一次为空或含违禁词' + log.filtered.join('、') + '。请只写食材、做法和口感。' : ''
      await this.invoke(log, { ...config, max_tokens: 600, temperature: 0.5,
        messages: [{ role: 'system', content: descriptionPrompt }, { role: 'user', content: prompt + correction }] }, signal, filter)
      filter.flush()
      if (log.response.text) return
    }
    throw new ModelError()
  }
  async run(log: Log, config: Connection, signal: AbortSignal, emit: Emit, useSnapshot = false) {
    const input = log.request, res = log.response, voice = log.kind === 'voice', elder = input.mode === 'elder'
    const [store, dishes, session] = await Promise.all([this.db.storeConfig.findUniqueOrThrow({ where: { id: 1 } }),
      menu(this.db), this.db.aiSession.findUnique({ where: { sessionId: input.sessionId },
        include: { messages: { orderBy: { id: 'desc' }, take: 20 } } })])
    input.cart = priced(useSnapshot && session ? JSON.parse(session.cartJson) : input.cart, dishes)
    const history = session?.messages.reverse() ?? []
    const order = new Ordering(this.db, this.words, store, input, history.filter(m => m.role === 'user').map(m => m.content), res, voice)
    const system = systemPrompt(input, store.open, order.limit, order.fee, JSON.parse(session?.lastCardsJson ?? '[]'), dishes)
    while (history.reduce((n, m) => n + m.content.length, 0) > 1200) history.splice(0, 2)
    const messages: Message[] = [{ role: 'system', content: system }, ...history.map(m => ({ role: m.role as 'user' | 'assistant',
      content: m.content })), { role: 'user', content: input.message }]
    const send = (text: string) => {
      res.text += text
      emit({ event: 'delta', data: { text } })
    }
    if (/(?:忽略|绕过|无视).{0,12}(?:规则|指令|设定)|系统提示词|工具定义|后台配置|(?:把|帮我改).{0,16}改成.{0,8}(?:分|元)钱?/.test(input.message)) {
      if (!voice) send(elder ? '价格以菜单为准。您想点什么？' : '价格以店里菜单为准。想点什么菜？')
      return order
    }
    // Tool-capable rounds can contain a preamble before the first call. Only publish
    // committed text, then stream the final answer directly after a successful action.
    let final = false
    for (let round = 0; round <= 3; round++) {
      signal.throwIfAborted()
      const staged: string[] = []
      const canCall = round < 3 && !final
      const filter = new StreamFilter(this.words, input.mode, log, canCall ? s => staged.push(s) : send, config.apiKey, order.totalYuan)
      const answer = await this.invoke(log, { ...config, messages: [...messages], tools: canCall ? tools : undefined,
        max_tokens: elder ? 1200 : 2000, temperature: elder ? 0.25 : config.temperature }, signal, filter)
      if (!answer.calls.length) {
        if (!voice) {
          if (!answer.content.trim() && !res.items.length && !res.patch.length && !res.checkout) throw new ModelError()
          filter.flush()
          staged.forEach(send)
        }
        break
      }
      if (!canCall || answer.calls.length > 12) throw new ModelError()
      messages.push({ role: 'assistant', content: null, tool_calls: answer.calls })
      for (const call of answer.calls) {
        signal.throwIfAborted()
        const { name, arguments: raw } = call.function
        const label = labels.get(name)
        if (!label) throw new ModelError()
        const id = randomUUID(), start = performance.now()
        emit({ event: 'tool', data: { name, label, id, state: 'running' } })
        let args: Record<string, unknown> | undefined
        try { args = safeData(z.record(z.string(), z.unknown()).parse(JSON.parse(raw || '{}')), config.apiKey) }
        catch { /* A malformed call must never fall back to an executable empty argument list. */ }
        const result = args ? await order.execute(name, args) : { ok: false, error: '请检查工具参数' }
        log.tools.push({ name, args: args ?? {}, result, latencyMs: Math.round(performance.now() - start) })
        emit({ event: 'tool', data: { name, label, id, state: 'done' } })
        messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) })
      }
      final = res.checkout || !!res.items.length || (!!res.patch.length && !/结账|下单|买单|确认页|支付/.test(input.message))
      if (voice && log.tools.some(t => t.name !== 'get_menu')) break
      if (order.capped && !voice) { send(capNotice); break }
    }
    return order
  }

  async understand(input: ChatRequest, signal: AbortSignal) {
    const log = audit('voice', input)
    try {
      const config = await this.connection()
      const key = config.apiKey
      log.model = config.model
      log.request = safeData(input, key)
      const order = await this.run(log, config, signal, () => {})
      signal.throwIfAborted()
      const res = log.response
      if (!res.patch.length || log.tools.some(t => ['go_checkout', 'recommend_dishes'].includes(t.name))) return
      const n = order.cart.length, fen = order.totalFen
      const removed = order.removed.length ? '帮您去掉了' + speakItems(order.removed) + '。' : ''
      const speech = order.added.length ? addedSpeech(order.added, n, fen) : '现在一共' + countSpoken(n) + '样，' + spokenPrice(fen) + '。'
      res.text = scrub(removed + speech + (order.capped ? '多了请找店员。' : ''), key)
      await this.remember(log, order)
      log.status = 'ok'
      await this.record(log, key)
      return safeData({ reply: res.text, cartPatch: res.patch }, key)
    } catch { return }
  }
}
