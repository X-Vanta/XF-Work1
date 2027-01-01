import { useMock, request } from './http'
import type { CartPatch, ChatRequest, StoreSettings } from '../types'

type VoicePrefs = Pick<StoreSettings, 'voiceRate' | 'voiceName'>
let voicePrefs: VoicePrefs = {}
export function setVoicePrefs(settings: VoicePrefs) {
  voicePrefs = { voiceRate: settings.voiceRate, voiceName: settings.voiceName }
}

export interface Recognition {
  text: string
  reply?: string
  cartPatch?: CartPatch[]
  tts?: string
}
export async function recognize(audio: Blob, context: Omit<ChatRequest, 'message'>): Promise<Recognition> {
  if (audio.size > 1024 * 1024) throw Error('audio too long')
  if (useMock) {
    await new Promise((r) => setTimeout(r, 450))
    return { text: '' }
  }
  const data = new FormData()
  data.append('audio', audio)
  data.append('context', JSON.stringify(context))
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    return await request<Recognition>('/asr', data, { signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}
export const supported = () =>
  !!(
    window.isSecureContext &&
    typeof navigator.mediaDevices?.getUserMedia === 'function' &&
    typeof window.AudioContext === 'function'
  )
function wav(samples: Float32Array[], rate: number) {
  const source = new Float32Array(samples.reduce((n, x) => n + x.length, 0))
  let offset = 0
  for (const part of samples) {
    source.set(part, offset)
    offset += part.length
  }
  const count = Math.floor((source.length * 16000) / rate),
    bytes = count * 2
  const view = new DataView(new ArrayBuffer(44 + bytes))
  const text = (at: number, s: string) =>
    Array.from(s).forEach((c, i) => view.setUint8(i + at, c.charCodeAt(0)))
  const num = (at: number, n: number) => view.setUint32(at, n, true)
  text(0, 'RIFF')
  num(4, 36 + bytes)
  text(8, 'WAVEfmt ')
  num(16, 16)
  num(20, 65537)
  num(24, 16000)
  num(28, 32000)
  num(32, 1048578)
  text(36, 'data')
  num(40, bytes)
  for (let i = 0; i < count; i++)
    view.setInt16(44 + 2 * i, Math.min(1, Math.max(-1, source[Math.floor((i * rate) / 16000)])) * 32767, true)
  return new Blob([view], { type: 'audio/wav' })
}
export async function record(level: (values: number[]) => void) {
  const ctx = new AudioContext()
  let stream: MediaStream | undefined,
    frame = 0
  const cleanup = () => {
    cancelAnimationFrame(frame)
    stream?.getTracks().forEach((track) => track.stop())
    void ctx.close()
  }
  try {
    void ctx.resume()
    stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    const source = ctx.createMediaStreamSource(stream),
      analyser = ctx.createAnalyser()
    source.connect(analyser)
    analyser.fftSize = 256
    const data = new Uint8Array(analyser.frequencyBinCount)
    function tick() {
      analyser.getByteFrequencyData(data)
      level(
        Array.from({ length: 5 }, (_, i) => data.slice(i * 5, i * 5 + 5).reduce((a, v) => a + v, 0) / 1275),
      )
      frame = requestAnimationFrame(tick)
    }
    tick()
    const mimeType =
      typeof MediaRecorder !== 'undefined' &&
      typeof MediaRecorder.isTypeSupported === 'function' &&
      ['audio/webm;codecs=opus', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m))
    if (mimeType) {
      const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 48000 })
      const chunks: Blob[] = []
      recorder.ondataavailable = (e) => chunks.push(e.data)
      recorder.start()
      return () =>
        new Promise<Blob>((resolve) => {
          recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }))
          recorder.stop()
          cleanup()
        })
    }
    const processor = ctx.createScriptProcessor(4096, 1, 1),
      samples: Float32Array[] = []
    source.connect(processor)
    processor.connect(ctx.destination)
    processor.onaudioprocess = (e) => samples.push(e.inputBuffer.getChannelData(0).slice())
    return async () => {
      processor.disconnect()
      cleanup()
      return wav(samples, ctx.sampleRate)
    }
  } catch (e) {
    cleanup()
    throw e
  }
}
let player: HTMLAudioElement | undefined, finish: (() => void) | undefined
export function unlock() {
  if (player) return
  player = new Audio(URL.createObjectURL(wav([new Float32Array(1600)], 16000)))
  void player.play().catch(() => {})
}
export function stopSpeech() {
  finish?.()
  window.speechSynthesis?.cancel()
  player?.pause()
}
export function speak(text: string, url?: string): Promise<boolean> {
  stopSpeech()
  return new Promise((resolve) => {
    let ended = false
    const end = (ok = true) => {
      if (ended) return
      ended = true
      clearTimeout(timer)
      finish = undefined
      resolve(ok)
    }
    const timer = setTimeout(() => end(false), 45000)
    let attemptedLocal = false
    finish = () => end()
    function local() {
      if (ended || attemptedLocal) return
      attemptedLocal = true
      if (!window.speechSynthesis) {
        end(false)
        return
      }
      const u = new SpeechSynthesisUtterance(text)
      u.lang = 'zh-CN'
      let settings = voicePrefs
      if(useMock)try{settings=JSON.parse(localStorage.getItem('xiangkou:menu')??'{}').settings??{}}catch{/* default voice */}
      u.rate = settings.voiceRate??0.9
      const voice=speechSynthesis.getVoices().find(v=>v.name===settings.voiceName)
      if(voice)u.voice=voice
      u.onend = () => end()
      u.onerror = () => end(false)
      speechSynthesis.speak(u)
    }
    function play(src: string) {
      if (ended) return
      player ??= new Audio()
      player.src = src
      player.onended = () => end()
      player.onerror = local
      void player.play().catch(local)
    }
    if (url) play(url)
    else if (useMock) local()
    else
      void request<{ url: string }>('/tts', { text })
        .then((r) => play(r.url))
        .catch(local)
  })
}
