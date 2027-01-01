import type { FastifyInstance } from 'fastify'
import type { AiConfig, PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { encrypt, decrypt } from '../../infra/crypto.js'
import { ApiError } from '../../infra/errors.js'
import { ModelError, type LlmClient, type Connection, type ModelErrorReason } from '../../infra/llm.js'
import { probePrompt } from './prompts.js'
import { scrub, safeData } from './streamFilter.js'

function isBlockedHost(hostname: string) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (host === 'metadata.google.internal' || host === '169.254.169.254' || host.startsWith('169.254.')) return true
  if (host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) return true
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_LOCAL_LLM !== 'true') {
    if (host === 'localhost' || host === '::1' || host === '0.0.0.0' || host.startsWith('127.')) return true
    if (host.startsWith('10.') || host.startsWith('192.168.') || /^172\.(?:1[6-9]|2\d|3[01])\./.test(host)) return true
  }
  return false
}

const configSchema = z.object({ provider: z.string().trim().min(1).max(100), model: z.string().trim().min(1).max(160),
  baseUrl: z.string().trim().max(2048).refine(s => {
    const url = URL.parse(s)
    return /^https?:\/\//i.test(s) && url && !url.username && !url.password && !url.search && !url.hash && !isBlockedHost(url.hostname)
  }), temperature: z.number().min(0).max(2).default(0.4), apiKey: z.string().trim().max(8192).optional() })
const where = { id: 1 }
const probeErrors: Record<ModelErrorReason, string> = {
  TIMEOUT: '连接超时（15 秒无响应），请检查网络或代理分流设置',
  AUTH: '认证失败（401/403），请确认 API Key 正确且已开启',
  NOT_FOUND: '接口地址或模型不存在（404），请检查 Base URL 与模型名',
  BAD_REQUEST: '请求被接口拒绝（400），请检查模型名是否支持对话接口',
  RATE_LIMIT: '上游接口限流或额度不足（429），请稍后再试',
  NETWORK: '无法连接模型服务器，请检查地址、端口及本机网络/代理',
  EMPTY: '连接失败或模型返回空内容，请检查配置',
}
export async function initConfig(db: PrismaClient, secret: string) {
  const existing = await db.aiConfig.findUnique({ where })
  const env = process.env
  const envKey = env.LLM_API_KEY?.trim() || ''
  if (existing && (existing.apiKeyEnc || !envKey)) return
  const { apiKey, ...fields } = configSchema.parse({ provider: env.LLM_PROVIDER || 'DeepSeek',
    baseUrl: env.LLM_BASE_URL || 'https://api.deepseek.com', model: env.LLM_MODEL || 'deepseek-chat',
    temperature: Number(env.LLM_TEMPERATURE || '0.4'), apiKey: envKey || undefined })
  await db.aiConfig.upsert({ where, create: { ...fields, apiKeyEnc: apiKey ? encrypt(apiKey, secret) : '' },
    update: { ...fields, apiKeyEnc: apiKey ? encrypt(apiKey, secret) : '' } })
}
function unlock(row: AiConfig, secret: string) { return row.apiKeyEnc ? decrypt(row.apiKeyEnc, secret) : '' }
export async function connect(db: PrismaClient, secret: string): Promise<Connection> {
  const row = await db.aiConfig.findUniqueOrThrow({ where })
  return { baseUrl: row.baseUrl, temperature: row.temperature, model: row.model, apiKey: unlock(row, secret) }
}
export function configRoutes(app: FastifyInstance, db: PrismaClient, secret: string, llm: LlmClient) {
  const admin = { onRequest: app.auth.requireAdmin }
  app.get('/admin/ai', admin, async () => {
    const row = await db.aiConfig.findUniqueOrThrow({ where })
    const { provider, baseUrl, model, temperature } = row
    return { ...safeData({ provider, baseUrl, model, temperature }, unlock(row, secret)), hasApiKey: Boolean(row.apiKeyEnc) }
  })
  app.put('/admin/ai', admin, async (req, reply) => {
    const { apiKey, ...fields } = configSchema.parse(req.body)
    await db.aiConfig.update({ where, data: { ...fields, apiKeyEnc: apiKey ? encrypt(apiKey, secret) : undefined } })
    return reply.code(204).send()
  })
  app.post('/admin/ai/test', admin, async req => {
    const { apiKey, message, baseUrl, model } = configSchema.extend({ message: z.string().max(500).optional() }).parse(req.body)
    let reason: ModelErrorReason = 'EMPTY'
    try {
      const key = apiKey || unlock(await db.aiConfig.findUniqueOrThrow({ where }), secret)
      const result = await llm.complete({ baseUrl, model, apiKey: key, temperature: 0.2, max_tokens: 40,
        messages: [{ role: 'system', content: probePrompt }, { role: 'user', content: message || '你好' }] }, AbortSignal.timeout(15000))
      const text = scrub(result.content, key).trim()
      if (text) return { text }
      if (result.reasoning?.trim()) return { text: '接口已连通（思考模型响应正常）' }
    } catch (e) {
      if (e instanceof ModelError) reason = e.reason
    }
    throw new ApiError('LLM_UNAVAILABLE', probeErrors[reason], 502)
  })
}
