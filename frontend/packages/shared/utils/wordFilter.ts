import { builtins } from '../data/words'
import type { Dictionary, WordRule } from '../types'
export const dictionary: Dictionary = {
  rules: builtins,
  whitelist: ['最近', '最后', '最少放', '最多 99 份', '最多点 99 份'],
}
const clean = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{Cf}]/gu, (c) => (c === '%' ? c : ''))
export interface Hit extends WordRule {
  start: number
  end: number
}
const predicate =
  /^[好坏佳优强大小高低快慢新老鲜香辣美贵便火受爱值正精嫩甜热冰凉适推棒多少红全有人想卖划实省重轻能懂特真会可爽赞地纯]/u
export function findWords(s: string, dict = dictionary): Hit[] {
  const positions: number[] = []
  let text = ''
  for (let i = 0; i < s.length; i++) {
    const c = clean(s[i])
    for (let j = 0; j < c.length; j++) positions.push(i)
    text += c
  }
  const allow = dict.whitelist.map(clean).filter(Boolean)
  const rules = dict.rules
    .filter(rule=>!rule.disabled)
    .map((rule) => ({ rule, key: clean(rule.word) }))
    .filter((r) => r.key)
    .sort((a, b) => b.key.length - a.key.length)
  const hits: Hit[] = []
  for (let i = 0; i < text.length;) {
    const white = allow.find((w) => text.startsWith(w, i))
    if (white) {
      i += white.length
      continue
    }
    const item = rules.find(
      ({ key }) => text.startsWith(key, i) && (key !== '最' || predicate.test(text.slice(i + 1))),
    )
    if (!item) {
      i++
      continue
    }
    const start = positions[i]
    i += item.key.length
    hits.push({ ...item.rule, start, end: positions[i - 1] + 1 })
  }
  return hits
}
function transform(s: string, dict: Dictionary, suggest: boolean) {
  const hits = findWords(s, dict)
  if (!hits.length) return s
  let out = ''
  for (const m of s.matchAll(/[^，。！？；\n]+[，。！？；\n]?|[，。！？；\n]/gu)) {
    const pos = m.index
    const local = hits.filter((h) => h.end > pos && h.start < pos + m[0].length)
    if (!local.length) {
      out += m[0]
      continue
    }
    if (!suggest) continue
    let chunk = m[0]
    for (const h of local.reverse()) {
      const replacement = h.replacement ?? h.suggestion.match(/"([^"]+)"/)?.[1]
      if (!replacement || h.start < pos || h.end > pos + m[0].length) {
        chunk = ''
        break
      }
      chunk = chunk.slice(0, h.start - pos) + replacement + chunk.slice(h.end - pos)
    }
    out += chunk
  }
  return out.replace(/^[，。！？；\s]+/, '').replace(/，$/, '。')
}
export const filterSentences = (s: string, dict = dictionary) => transform(s, dict, false)
export const replaceWords = (s: string, dict = dictionary) => transform(s, dict, true)
export const wordFilter = { findWords, filterSentences, replaceWords }
