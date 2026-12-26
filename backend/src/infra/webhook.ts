import { ApiError, check } from './errors.js'

export type Channel = 'wecom' | 'feishu'
export type FetchImpl = (url: string, init: RequestInit) => Promise<Response>
export interface Card { title: string; lines: string[] }

const hosts = { wecom: ['qyapi.weixin.qq.com'], feishu: ['open.feishu.cn', 'open.larksuite.com'] }
export function webhookUrl(kind: Channel, value: string) {
  const url = URL.parse(value)
  check(url && url.protocol === 'https:' && hosts[kind].includes(url.hostname) &&
    !url.username && !url.password && !url.port && !url.hash && !value.includes('****') &&
    /^https:\/\/[a-z0-9.]+(?::443)?\//i.test(value) && !/[\s\\]/.test(value),
    '请填写对应平台的 HTTPS 群机器人地址', 'INVALID_WEBHOOK')
  return url
}

export function maskUrl(kind: Channel, value: string) {
  if (!value) return ''
  const url = webhookUrl(kind, value)
  const token = url.searchParams.get('key') ?? url.pathname.split('/').at(-1) ?? ''
  const suffix = token.length > 8 && /^[\w-]+$/.test(token) ? token.slice(-4) : ''
  const prefix = kind === 'wecom' ? '/cgi-bin/webhook/send?key=' : '/open-apis/bot/v2/hook/'
  return url.origin + prefix + '****' + suffix
}

function payload(kind: Channel, card: Card) {
  const clean = (s: string) => s.replace(/[\r\n<>@]/g, ' ')
  const title = clean(card.title)
  const content = card.lines.map(clean).join('\n')
  if (kind === 'wecom') {
    // 企业微信 markdown 限制为 4096 字节，截取时保留完整字符。
    const body = Array.from(content.replace(/[*_\[\]()]/g, ' ')).slice(0, 940).join('')
    return { msgtype: 'markdown', markdown: { content: '**' + title + '**\n' + body } }
  }
  return { msg_type: 'interactive', card: {
    header: { template: 'blue', title: { tag: 'plain_text', content: title } },
    elements: [{ tag: 'div', text: { tag: 'plain_text', content: content.slice(0, 4000) } }],
  } }
}

export async function sendCard(kind: Channel, value: string, card: Card, fetchImpl: FetchImpl) {
  const url = webhookUrl(kind, value)
  const controller = new AbortController()
  const { signal } = controller
  const deadline = setTimeout(() => controller.abort(), 3000)
  const send = async () => {
    const response = await fetchImpl(url.href, { method: 'POST', redirect: 'error', signal,
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload(kind, card)) })
    if (!response.ok) throw Error()
    const result = await response.json() as { errcode?: number; code?: number; StatusCode?: number }
    const code = kind === 'wecom' ? result.errcode : result.code ?? result.StatusCode
    if (code !== 0) throw Error()
  }
  try {
    // 超时覆盖读取回执，注入的传输实现未处理取消信号时也能结束等待。
    const timeout = new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    })
    await Promise.race([send(), timeout])
  } catch {
    throw new ApiError('NOTIFICATION_FAILED', '群消息发送失败，请检查机器人配置或网络', 502)
  } finally {
    clearTimeout(deadline)
  }
}
