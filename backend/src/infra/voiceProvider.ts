import { spawn } from 'node:child_process'
import { createHash, createHmac, randomUUID } from 'node:crypto'
import { ApiError } from './errors.js'

export interface VoiceOptions { voiceService: string; voiceName: string; voiceRate: number }
export interface VoiceProvider {
  transcribe(audio: Buffer, mimeType: string, hotwords: string[], signal: AbortSignal): Promise<string>
  synthesize(text: string, options: VoiceOptions, signal: AbortSignal): Promise<Buffer>
}
export const unavailable = () => new ApiError('VOICE_UNAVAILABLE', '云语音暂不可用', 503)

// The browser records WebM/Opus, MP4/AAC or 16 kHz mono WAV. Never use a file path supplied by the client.
export async function pcm(audio: Buffer, mimeType: string, signal: AbortSignal): Promise<Buffer> {
  if (mimeType === 'audio/pcm') return audio
  if (audio.length >= 44 && audio.toString('ascii', 0, 4) === 'RIFF' && audio.toString('ascii', 36, 40) === 'data' &&
    audio.readUInt32LE(20) === 65537 && audio.readUInt32LE(24) === 16000 && audio.readUInt16LE(34) === 16) return audio.subarray(44)
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.FFMPEG_PATH || 'ffmpeg', ['-v', 'error', '-protocol_whitelist', 'pipe',
      '-format_whitelist', 'matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,wav,mp3,ogg,aac', '-i', 'pipe:0', '-vn',
      '-t', '60', '-ac', '1', '-ar', '16000', '-f', 's16le', 'pipe:1'], { signal, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
    const chunks: Buffer[] = []
    child.stdout.on('data', chunk => chunks.push(chunk))
    child.stdin.on('error', () => reject(unavailable()))
    child.on('error', () => reject(unavailable()))
    child.on('close', code => code === 0 && chunks.length ? resolve(Buffer.concat(chunks)) : reject(unavailable()))
    child.stdin.end(audio)
  })
}

async function post(url: string, body: BodyInit, headers: Record<string, string>, signal: AbortSignal) {
  const res = await fetch(url, { method: 'POST', body, headers, signal, redirect: 'error' })
  if (!res.ok) { await res.body?.cancel(); throw unavailable() }
  return res
}
async function audioBytes(res: Response) {
  if (!/audio|octet-stream/i.test(res.headers.get('content-type') ?? '')) { await res.body?.cancel(); throw unavailable() }
  const bytes = Buffer.from(await res.arrayBuffer())
  if (!bytes.length || bytes[0] === 123) throw unavailable()
  return bytes
}
const encode = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())
class Aliyun implements VoiceProvider {
  private gateway = 'https://nls-gateway-cn-shanghai.aliyuncs.com/stream/v1/'
  private cached?: { Id: string; ExpireTime: number }
  constructor(private appkey: string, private id: string, private secret: string) {}
  private synced = ''
  private async rpc(host: 'meta' | 'slp', action: string, params: Record<string, string>, signal: AbortSignal) {
    const fields = { AccessKeyId: this.id, Action: action, Format: 'JSON', RegionId: 'cn-shanghai',
      SignatureMethod: 'HMAC-SHA1', SignatureNonce: randomUUID(), SignatureVersion: '1.0',
      Timestamp: new Date().toISOString().slice(0, 19) + 'Z', Version: host === 'meta' ? '2019-02-28' : '2018-11-20', ...params }
    const query = Object.entries(fields).map(([k, v]) => k + '=' + encode(v)).sort().join('&')
    const signature = createHmac('sha1', this.secret + '&').update('POST&%2F&' + encode(query)).digest('base64')
    const res = await post('https://nls-' + host + '.cn-shanghai.aliyuncs.com/', query + '&Signature=' + encode(signature),
      { 'Content-Type': 'application/x-www-form-urlencoded' }, signal)
    return res.json()
  }
  private async vocabulary(words: string[], signal: AbortSignal) {
    const Id = process.env.VOICE_VOCABULARY_ID
    // UpdateAsrVocab replaces the entire vocabulary. Only update an explicitly dedicated list.
    if (Id && process.env.VOICE_SYNC_MENU === 'true' && this.id && this.secret) {
      const terms = words.filter(w => /^[\p{Script=Han}a-zA-Z]{1,10}$/u.test(w)).slice(0, 128)
      const WordWeights = JSON.stringify(Object.fromEntries(terms.map(w => [w, 2])))
      if (this.synced !== Id + WordWeights) {
        const deadline = AbortSignal.any([signal, AbortSignal.timeout(1200)])
        try {
          await this.rpc('slp', 'UpdateAsrVocab', { Id, Name: 'shop_menu', WordWeights }, deadline)
          this.synced = Id + WordWeights
        } catch { signal.throwIfAborted() } // The previous vocabulary remains usable.
      }
    }
    return Id
  }
  private async token(signal: AbortSignal) {
    if (process.env.VOICE_NLS_TOKEN) return process.env.VOICE_NLS_TOKEN
    if (!this.id || !this.secret) throw unavailable()
    if (this.cached && this.cached.ExpireTime > Date.now() / 1000 + 60) return this.cached.Id
    const { Token } = await this.rpc('meta', 'CreateToken', {}, signal)
    if (!Token?.Id) throw unavailable()
    this.cached = Token
    return Token.Id as string
  }
  async transcribe(audio: Buffer, mime: string, hotwords: string[], signal: AbortSignal) {
    const [token, data, vocab] = await Promise.all([this.token(signal), pcm(audio, mime, signal), this.vocabulary(hotwords, signal)])
    const params = new URLSearchParams({ appkey: this.appkey, format: 'pcm', sample_rate: '16000', enable_punctuation_prediction: 'true' })
    if (vocab) params.set('vocabulary_id', vocab)
    const res = await post(this.gateway + 'asr?' + params, new Uint8Array(data), {
      'X-NLS-Token': token, 'Content-Type': 'application/octet-stream' }, signal)
    const { status, result } = await res.json()
    if (status !== 20000000) throw unavailable()
    return correct(result ?? '', hotwords)
  }
  async synthesize(text: string, options: VoiceOptions, signal: AbortSignal) {
    const token = await this.token(signal)
    return audioBytes(await post(this.gateway + 'tts', JSON.stringify({ appkey: this.appkey, token, text,
      voice: options.voiceName || 'xiaoyun', format: 'mp3', sample_rate: 16000,
      speech_rate: Math.round((options.voiceRate - 1) * 1000) }), { 'Content-Type': 'application/json' }, signal))
  }
}

function correct(text: string, words: string[]) {
  const homophones: [string, string][] = [
    ['酸梅糖', '酸梅汤'], ['路蛋', '卤蛋'], ['牛肉棉', '牛肉面'],
    ['坚饺', '煎饺'], ['尖饺', '煎饺'], ['番茄鸡单面', '番茄鸡蛋面'],
    ['葱油办面', '葱油拌面'], ['炸将面', '炸酱面'], ['红烧漏', '红烧肉'],
    ['排黄瓜', '拍黄瓜'], ['凉办木耳', '凉拌木耳'], ['豆将', '豆浆'], ['柠檬茶茶', '柠檬茶'],
  ]
  for (const [wrong, right] of homophones) {
    if (words.some(w => w.includes(right)) && !words.includes(wrong)) text = text.replaceAll(wrong, right)
  }
  return text
}
class Iflytek implements VoiceProvider {
  constructor(private appid: string, private key: string) {}
  private send(service: string, params: object, form: Record<string, string>, signal: AbortSignal) {
    const param = Buffer.from(JSON.stringify(params)).toString('base64'), time = String(Math.floor(Date.now() / 1000))
    const checksum = createHash('md5').update(this.key + time + param).digest('hex')
    return post('https://api.xfyun.cn/v1/service/v1/' + service, new URLSearchParams(form), {
      'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8', 'X-Appid': this.appid,
      'X-CurTime': time, 'X-Param': param, 'X-CheckSum': checksum }, signal)
  }
  async transcribe(audio: Buffer, mime: string, hotwords: string[], signal: AbortSignal) {
    const data = await pcm(audio, mime, signal)
    const res = await this.send('iat', { engine_type: 'sms16k', aue: 'raw', hotword: hotwords.join('|').slice(0, 1000) },
      { audio: data.toString('base64') }, signal)
    const body = await res.json()
    if (String(body.code) !== '0') throw unavailable()
    return correct(body.data ?? '', hotwords)
  }
  async synthesize(text: string, options: VoiceOptions, signal: AbortSignal) {
    return audioBytes(await this.send('tts', { auf: 'audio/L16;rate=16000', aue: 'lame', voice_name: options.voiceName || 'xiaoyan',
      speed: String(Math.round(options.voiceRate * 50)) }, { text }, signal))
  }
}

export function cloudVoice() {
  const id = process.env.VOICE_APP_ID, key = process.env.VOICE_API_KEY ?? '', secret = process.env.VOICE_API_SECRET ?? ''
  const service = process.env.VOICE_PROVIDER ?? ''
  const provider = id && (/^(阿里云|aliyun|ali)$/i.test(service) && (process.env.VOICE_NLS_TOKEN || key && secret)
    ? new Aliyun(id, key, secret) : /^(讯飞|iflytek|xfyun)$/i.test(service) && key ? new Iflytek(id, key) : undefined)
  return (name: string): VoiceProvider => {
    if (!provider || (name && name !== service && name !== (provider instanceof Aliyun ? '阿里云' : '讯飞'))) throw unavailable()
    return provider
  }
}
