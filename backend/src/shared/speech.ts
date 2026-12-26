import type { CartItem } from './types.js'
import { detail } from './price.js'
const digits = '零一二三四五六七八九'
export const spokenNo = (s: string) => Array.from(s, (n) => digits[Number(n)] ?? n).join('')
export function spokenNumber(n: number): string {
  if (n < 10) return digits[n]
  const unit = n >= 10000 ? 10000 : n >= 1000 ? 1000 : n >= 100 ? 100 : 10
  const r = n % unit
  return (
    (unit === 10 && n < 20 ? '' : spokenNumber(Math.floor(n / unit))) +
    { 10: '十', 100: '百', 1000: '千', 10000: '万' }[unit] +
    (r ? (r < unit / 10 ? '零' : '') + spokenNumber(r) : '')
  )
}
export const countSpoken = (n: number) => (n === 2 ? '两' : spokenNumber(n))
export function spokenPrice(fen: number) {
  const whole = spokenNumber(Math.floor(fen / 100))
  if (!fen) return '不要钱'
  if (!(fen % 100)) return whole + '元'
  if (!(fen % 10)) return whole + '块' + digits[(fen % 100) / 10]
  return (
    whole +
    '元' +
    (fen % 100 >= 10 ? digits[Math.floor((fen % 100) / 10)] + '角' : '') +
    digits[fen % 10] +
    '分'
  )
}
export const speakItems = (items: CartItem[]) =>
  items.map((i) => countSpoken(i.qty) + i.unit + i.name + (detail(i) ? '，' + detail(i) : '')).join('，')
export const confirmSpeech = (items: CartItem[], fen: number) =>
  '您点了' +
  countSpoken(items.length) +
  '样：' +
  speakItems(items) +
  '。一共' +
  spokenPrice(fen) +
  '。没问题的话，点下面红色的“就这样下单”。'
export const addedSpeech = (items: CartItem[], n: number, fen: number) =>
  '好的，帮您加了' + speakItems(items) + '。现在一共' + countSpoken(n) + '样，' + spokenPrice(fen) + '。'
