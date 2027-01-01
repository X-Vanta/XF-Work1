import type { Usage } from '../shared/types.js'

export interface Connection { baseUrl: string; model: string; apiKey: string; temperature: number }
export interface Call { id: string; type: 'function'; function: { name: string; arguments: string } }
export interface Message {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | null
  tool_calls?: Call[]
  tool_call_id?: string
}
export interface Completion { content: string; calls: Call[]; usage?: Usage; reasoning?: string }
export interface LlmInput extends Connection { messages: Message[]; tools?: object[]; max_tokens: number }
export interface LlmClient {
  stream(input: LlmInput, signal: AbortSignal, delta: (text: string) => void): Promise<Completion>
  complete(input: LlmInput, signal: AbortSignal): Promise<Completion>
}
export type ModelErrorReason = 'TIMEOUT' | 'AUTH' | 'NOT_FOUND' | 'BAD_REQUEST' | 'RATE_LIMIT' | 'NETWORK' | 'EMPTY'
export class ModelError extends Error {
  constructor(
    readonly code: 'RATE_LIMIT' | 'LLM_EMPTY' | 'LLM_TIMEOUT' = 'LLM_EMPTY',
    readonly reason: ModelErrorReason = code === 'LLM_TIMEOUT' ? 'TIMEOUT' : code === 'RATE_LIMIT' ? 'RATE_LIMIT' : 'EMPTY',
  ) { super(code) }
}

function statusReason(status: number): ModelErrorReason {
  if (status === 401 || status === 403) return 'AUTH'
  if (status === 404) return 'NOT_FOUND'
  if (status === 400 || status === 422) return 'BAD_REQUEST'
  if (status === 429) return 'RATE_LIMIT'
  return 'EMPTY'
}

export class OpenAiClient implements LlmClient {
  constructor(private http: typeof fetch = fetch) {}

  complete(input: LlmInput, signal: AbortSignal) { return this.request(input, signal) }
  stream(input: LlmInput, signal: AbortSignal, delta: (text: string) => void) {
    return this.request(input, signal, delta)
  }

  private async request({ baseUrl, apiKey, ...params }: LlmInput, signal: AbortSignal,
    delta?: (text: string) => void): Promise<Completion> {
    try {
      const url = baseUrl.replace(/\/+$/, '').replace(/\/chat\/completions$/, '') + '/chat/completions'
      const send = (usage: boolean, effort: boolean) => this.http(url, {
        method: 'POST', signal, redirect: 'error',
        headers: { 'Content-Type': 'application/json', ...(apiKey && { Authorization: 'Bearer ' + apiKey }) },
        body: JSON.stringify({ ...params, ...(effort ? { reasoning_effort: 'low' } : {}), stream: !!delta,
          stream_options: usage ? { include_usage: true } : undefined }),
      })
      const unsupported = /unsupported|not supported|does not support|unknown|unrecognized|unexpected|not allowed|extra|不支持|未知/i
      let res = await send(!!delta, true)
      if (res.status === 400) {
        let reason = await res.text()
        if (delta && /stream_options|include_usage/i.test(reason) && unsupported.test(reason)) {
          res = await send(false, true)
          if (res.status === 400) {
            reason = await res.text()
            if (/reasoning_effort/i.test(reason)) res = await send(false, false)
          }
        } else if (/reasoning_effort/i.test(reason)) {
          res = await send(!!delta, false)
        }
      }
      if (!res.ok || !res.body) {
        await res.body?.cancel()
        throw new ModelError(res.status === 429 ? 'RATE_LIMIT' : 'LLM_EMPTY', statusReason(res.status))
      }
      if (!delta) {
        const body = await res.json()
        const msg = body.choices?.[0]?.message
        if (!msg) throw new ModelError('LLM_EMPTY', 'EMPTY')
        return {
          content: msg.content ?? '',
          reasoning: typeof msg.reasoning_content === 'string' ? msg.reasoning_content : undefined,
          calls: msg.tool_calls ?? [],
          usage: body.usage,
        }
      }
      return await parseStream(res.body, delta)
    } catch (e) {
      // Do not propagate upstream body, headers or fetch cause.
      if (e instanceof ModelError) throw e
      throw new ModelError(signal.aborted ? 'LLM_TIMEOUT' : 'LLM_EMPTY', signal.aborted ? 'TIMEOUT' : 'NETWORK')
    }
  }
}

async function parseStream(body: ReadableStream<Uint8Array>, delta: (text: string) => void) {
  const calls = new Map<number, Call>()
  let content = '', usage: Usage | undefined, buffer = '', finished = false
  function line(value: string) {
    if (!value.startsWith('data:')) return false
    const data = value.slice(5).trim()
    if (data === '[DONE]') return true
    if (!data) return false
    let frame: {
      error?: unknown
      usage?: Usage
      choices?: { finish_reason?: string; delta?: { reasoning_content?: string; content?: string; tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[] } }[]
    }
    try { frame = JSON.parse(data) } catch { return false }
    if (frame.error) throw new ModelError()
    usage = frame.usage ?? usage
    const choice = frame.choices?.[0]
    if (choice?.finish_reason) finished = true
    const part = choice?.delta
    if (part?.reasoning_content) delta('') // 推理模型的思考输出也算首 token 活动
    if (part?.content) {
      content += part.content
      delta(part.content)
    }
    for (const fragment of part?.tool_calls ?? []) {
      const i = fragment.index ?? 0
      const call = calls.get(i) ?? { type: 'function', id: '', function: { name: '', arguments: '' } }
      call.id += fragment.id ?? ''
      call.function.name += fragment.function?.name ?? ''
      call.function.arguments += fragment.function?.arguments ?? ''
      calls.set(i, call)
      delta('') // A tool fragment counts as first-token activity.
    }
    return false
  }
  const decoder = new TextDecoder()
  const reader = body.getReader()
  try {
    while (true) {
      const { value, done } = await reader.read()
      buffer += decoder.decode(value, { stream: !done })
      const lines = buffer.split(/\r\n|\r|\n/)
      buffer = done ? '' : lines.pop()!
      if (lines.some(line)) break
      if (done) {
        if (!finished) throw new ModelError()
        break
      }
    }
  } finally { await reader.cancel() }
  return { content, usage, calls: [...calls.entries()].sort(([a], [b]) => a - b).map(([, c]) => c) }
}
