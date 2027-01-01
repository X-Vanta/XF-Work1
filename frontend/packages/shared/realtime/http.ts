import type { ChatRequest, StreamEvent } from '../types'
export const useMock = import.meta.env?.VITE_USE_MOCK !== 'false'
export const apiBase = (import.meta.env?.VITE_API_BASE || '/api').replace(/\/$/, '')
export async function request<T>(
  path: string,
  body?: unknown,
  options: RequestInit = {},
  accepted: number[] = [],
  timeoutMs = 10000,
): Promise<T> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const form = body instanceof FormData
    const res = await fetch(apiBase + path, {
      method: body === undefined ? 'GET' : 'POST',
      ...options,
      credentials: 'same-origin',
      signal: options.signal ?? controller.signal,
      headers: {
        ...(!form && body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
      body: form ? body : JSON.stringify(body),
    })
    if(res.status===401)window.dispatchEvent(new Event('auth-expired'))
    if (!res.ok && !accepted.includes(res.status)) {
      let detail = ''
      try {
        const data = (await res.json()) as { message?: string }
        if (typeof data?.message === 'string') detail = data.message.trim()
      } catch { /* fallback to status text */ }
      throw Object.assign(Error(detail || 'HTTP ' + res.status), { status: res.status })
    }
    return res.status === 204 ? (undefined as T) : ((await res.json()) as T)
  } finally {
    clearTimeout(timeout)
  }
}
export async function* readSSE(input: ReadableStream<Uint8Array>): AsyncGenerator<StreamEvent> {
  const reader = input.getReader(),
    decoder = new TextDecoder()
  let buffer = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      buffer += decoder.decode(value, { stream: !done }) + (done ? '\n\n' : '')
      buffer = buffer.replace(/\r\n/g, '\n')
      let sep
      while ((sep = buffer.indexOf('\n\n')) >= 0) {
        const lines = buffer.slice(0, sep).split('\n')
        buffer = buffer.slice(sep + 2)
        const event = lines
          .find((l) => l.startsWith('event:'))
          ?.slice(6)
          .trim()
        const raw = lines
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trimStart())
          .join('\n')
        if (raw && event) yield { event, data: JSON.parse(raw) } as StreamEvent
      }
      if (done) return
    }
  } finally {
    await reader.cancel()
    reader.releaseLock()
  }
}
export async function* remoteChat(payload: ChatRequest, signal: AbortSignal) {
  const res = await fetch(apiBase + '/ai/chat', {
    method: 'POST',
    credentials: 'same-origin',
    signal,
    headers: { Accept: 'text/event-stream', 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!res.ok || !res.body) {
    yield {
      event: 'error',
      data: { code: res.status === 429 ? 'RATE_LIMIT' : 'LLM_EMPTY', message: '' },
    } as const
    return
  }
  yield* readSSE(res.body)
}
