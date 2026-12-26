import { findWords } from '../../shared/wordFilter.js'
import type { WordService } from '../words/index.js'

export function scrub(text: string, key = '') {
  for (const secret of [key, process.env.LLM_API_KEY, process.env.VOICE_API_KEY, process.env.VOICE_API_SECRET, process.env.VOICE_NLS_TOKEN]) {
    if (secret) text = text.replaceAll(secret, '')
  }
  return text.replace(/(?:authorization|api[_-]?key)\s*[:=]?\s*(?:bearer\s*)?[\w.+/=-]*|bearer\s+[\w.+/=-]+|sk-[\w.-]+/gi, '')
}
export function safeData<T>(value: T, key: string): T {
  return JSON.parse(JSON.stringify(value, (k, v) => /authorization|api.?key|password|secret|cookie/i.test(k) || scrub(k, key) !== k ? undefined :
    typeof v === 'string' ? scrub(v, key) : v))
}
export const plain = (s: string) => s.replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200d\ufe0f\u20e3]/gu, '')
  .replace(/[!！]+/g, '。').replace(/[~～*]/g, '')
const amount = /((?:总价|合计|共计|总共|一共|共|价格|售价|单价|只要|需要|总计)?(?:是|为)?\s*)(?:[¥￥]\s*\d+(?:\.\d+)?\s*元?|[\d零〇一二两三四五六七八九十百千万]+(?:[.点][\d零一二三四五六七八九]+)?\s*(?:块钱?|元)(?:[\d一二三四五六七八九]+角)?)/gu
const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{Cf}]/gu, '')

export class StreamFilter {
  private pending = ''
  private length = 0
  private sentence = 0
  constructor(private words: WordService, private mode: 'standard' | 'elder' | 'description',
    private stats: { filtered: string[]; filterMs: number }, private emit: (text: string) => void,
    private key = '', private totalYuan?: string) {}

  private incomplete(boundary: boolean) {
    const tail = normalize(this.pending)
    if (!boundary && /[¥￥\d零一二两三四五六七八九十百千万点.\w-]\s*$/u.test(this.pending)) return true
    const partial = (word: string) => {
      for (let n = 1; n <= Math.min(tail.length, word.length - 1); n++) if (tail.endsWith(word.slice(0, n))) return true
      return false
    }
    return partial(normalize(this.key)) || tail.endsWith('最') ||
      this.words.dictionary.rules.some(r => !r.disabled && partial(normalize(r.word)))
  }

  push(delta: string) {
    for (const c of plain(delta)) {
      this.pending += c
      const boundary = /[，。？；\n]/u.test(c)
      if ((boundary || this.pending.length >= 18) && !this.incomplete(boundary)) this.drain()
    }
  }

  private drain() {
    const start = performance.now()
    let text = scrub(this.pending, this.key)
    this.pending = ''
    const hits = findWords(text, this.words.dictionary)
    this.stats.filterMs += performance.now() - start
    if (hits.length) {
      this.stats.filtered.push(...hits.map(h => h.word))
      return
    }
    const beforeAmount = text
    text = text.replace(amount, (_, prefix: string) => this.mode === 'standard' && this.totalYuan &&
      /(?:总价|合计|共计|总共|一共|共|总计|只要|需要)/.test(prefix) ? prefix + this.totalYuan + '元' : '')
    if (text !== beforeAmount && !/[\p{L}\d]/u.test(text)) return
    if (!text.trim() || (!this.length && !/[\p{L}\d]/u.test(text))) return
    if (this.mode === 'elder') {
      text = text.replaceAll('你', '您').replace(/您们/g, '您')
      let out = ''
      for (const c of text) {
        if (this.sentence >= 14 && !/[。？；\n]/.test(c)) { out += '。'; this.sentence = 0 }
        out += c
        this.sentence = /[。？；\n]/.test(c) ? 0 : this.sentence + 1
      }
      text = out
    }
    text = [...text].slice(0, (this.mode === 'description' ? 40 : 60) - this.length).join('')
    if (text) { this.length += [...text].length; this.emit(text) }
  }

  flush() {
    if (this.pending) this.drain()
    if (!this.length && this.mode !== 'description') {
      this.emit(this.mode === 'elder' ? '这几样，您看看。' : '我推荐这几样，你看看合不合口味。')
    }
  }
}
