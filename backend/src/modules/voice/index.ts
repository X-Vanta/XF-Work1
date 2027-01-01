import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { ApiError, check } from '../../infra/errors.js'
import { cloudVoice, unavailable, type VoiceOptions, type VoiceProvider } from '../../infra/voiceProvider.js'
import { context, untilAbort, type AiService } from '../ai/service.js'
import { menu } from '../ai/tools.js'
import { scrub } from '../ai/streamFilter.js'

const limit = (max: number) => ({ config: { rateLimit: { max, timeWindow: 60000 } } })
const maxBytes = 1024 * 1024
const maxTtsFiles = 200
const maxTtsBytes = 50 * 1024 * 1024
const textBody = z.object({ text: z.string().trim().min(1).refine(s => [...s].length <= 300) })

async function pruneTtsCache(dir: string) {
  try {
    const names = (await readdir(dir)).filter(n => n.endsWith('.mp3'))
    if (names.length <= maxTtsFiles) {
      let total = 0
      const stats = await Promise.all(names.map(async name => {
        const s = await stat(join(dir, name)).catch(() => undefined)
        return s ? { name, size: s.size, mtimeMs: s.mtimeMs } : undefined
      }))
      const valid = stats.filter((s): s is { name: string; size: number; mtimeMs: number } => Boolean(s))
      total = valid.reduce((a, b) => a + b.size, 0)
      if (total <= maxTtsBytes) return
      valid.sort((a, b) => a.mtimeMs - b.mtimeMs)
      while (valid.length && total > maxTtsBytes) {
        const oldest = valid.shift()!
        await rm(join(dir, oldest.name), { force: true })
        total -= oldest.size
      }
      return
    }
    const stats = (await Promise.all(names.map(async name => {
      const s = await stat(join(dir, name)).catch(() => undefined)
      return s ? { name, size: s.size, mtimeMs: s.mtimeMs } : undefined
    }))).filter((s): s is { name: string; size: number; mtimeMs: number } => Boolean(s))
    stats.sort((a, b) => a.mtimeMs - b.mtimeMs)
    let total = stats.reduce((a, b) => a + b.size, 0)
    while (stats.length > maxTtsFiles || total > maxTtsBytes) {
      const oldest = stats.shift()
      if (!oldest) break
      await rm(join(dir, oldest.name), { force: true })
      total -= oldest.size
    }
  } catch { /* 清理失败不影响语音合成 */ }
}

export function voiceRoutes(app: FastifyInstance, ai: AiService, root: string, injected?: VoiceProvider) {
  const db = ai.db, cloud = cloudVoice(), dir = join(root, 'tts')
  async function options(): Promise<VoiceOptions> {
    const config = await db.storeConfig.findUniqueOrThrow({ where: { id: 1 } })
    return { voiceService: config.voiceService || process.env.VOICE_PROVIDER || '阿里云',
      voiceName: config.voiceName ?? '', voiceRate: config.voiceRate ?? 1 }
  }
  async function synthesize(text: string, opts: VoiceOptions, signal: AbortSignal) {
    const hash = createHash('sha256').update(opts.voiceService + opts.voiceName + opts.voiceRate + text).digest('hex')
    const path = join(dir, hash + '.mp3'), url = '/uploads/tts/' + hash + '.mp3'
    if ((await stat(path).catch(() => undefined))?.size) return url
    const provider = injected ?? cloud(opts.voiceService)
    const audio = await untilAbort(provider.synthesize(text, opts, signal), signal)
    if (!audio.length) throw unavailable()
    await mkdir(dir, { recursive: true })
    const tmp = join(dir, '.' + randomUUID())
    try {
      await writeFile(tmp, audio, { signal })
      await rename(tmp, path)
      void pruneTtsCache(dir)
    } finally { await rm(tmp, { force: true }) }
    return url
  }
  app.post('/tts', limit(30), async req => {
    const { text } = textBody.parse(req.body)
    try { return { url: await synthesize(text, await options(), AbortSignal.timeout(5000)) } }
    catch { throw unavailable() }
  })
  app.post('/asr', limit(20), async (req, reply) => {
    const deadline = AbortSignal.timeout(7500)
    const controller = new AbortController()
    reply.raw.once('close', () => controller.abort())
    const timed = (ms: number) => AbortSignal.any([deadline, controller.signal, AbortSignal.timeout(ms)])
    let audio: Buffer | undefined, mimeType = '', data: unknown = {}
    for await (const part of req.parts({ limits: { fileSize: maxBytes + 1, files: 1, fields: 1, fieldSize: 256 * 1024 } })) {
      if (part.type === 'file') {
        check(part.fieldname === 'audio', '请上传录音')
        audio = await part.toBuffer()
        if (audio.length > maxBytes || part.file.truncated) throw new ApiError('AUDIO_TOO_LARGE', '录音过长', 413)
        mimeType = part.mimetype
      } else {
        check(part.fieldname === 'context' && !part.valueTruncated, '请检查点餐信息')
        try { data = typeof part.value === 'string' ? JSON.parse(part.value) : part.value }
        catch { throw new ApiError('INVALID_INPUT', '请检查点餐信息') }
      }
    }
    check(audio?.length, '请上传录音')
    const input = context.parse(data), opts = await options(), dishes = await menu(db)
    const words = new Set(['香菜', '葱', '蒜', '花生', '蛋', '豆制品', '微辣', '不辣', '大份', '小份', '不要', '换一份'])
    for (const d of dishes) {
      for (const term of [d.name, ...d.aliases, ...d.specs.flatMap(g => [g.name, ...g.options.map(o => o.name)])]) words.add(term)
    }
    const signal = timed(5000)
    let text: string
    try {
      const provider = injected ?? cloud(opts.voiceService)
      text = scrub(await untilAbort(provider.transcribe(audio, mimeType, [...words], signal), signal), process.env.VOICE_API_KEY).trim()
    } catch {
      if (signal.aborted) throw new ApiError('ASR_TIMEOUT', '语音识别超时', 504)
      throw unavailable()
    }
    if (!/[\p{L}\d]/u.test(text)) return { text: '' }
    if (input.mode !== 'elder') return { text }
    const result = await ai.understand({ ...input, message: text }, timed(4500))
    if (!result) return { text }
    const tts = await synthesize(result.reply, opts, timed(1800)).catch(() => undefined)
    return { text, ...result, tts }
  })
}
