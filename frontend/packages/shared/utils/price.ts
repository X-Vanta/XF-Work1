import type { Dish, CartItem } from '../types'
export function yuan(fen: number) {
  return (fen / 100).toFixed(fen % 100 ? 2 : 0)
}
export function formatPrice(fen: number, elder = false) {
  if (fen === 0) return elder ? '不要钱' : '免费'
  return elder ? yuan(fen) + ' 元' : '¥ ' + yuan(fen)
}
export const netQty = (item: CartItem) => Math.max(0, item.qty - (item.refundedQty ?? 0))
export const sum = (items: CartItem[]) => items.reduce((a, b) => a + netQty(b) * b.price, 0)
export const lineKey = (item: CartItem) => JSON.stringify([item.dishId, item.specKey, item.remark])
export const specText = (key: string) => (key === 'default' ? '' : key.split('|').join(' · '))
export const detail = (item: CartItem) => [specText(item.specKey), item.remark].filter(Boolean).join(' · ')
export const defaults = (d: Dish) =>
  d.specs.map((g) => g.options.find((o) => !o.soldOut)?.name ?? '').join('|') || 'default'
export function quote(
  d: Dish | undefined,
  specKey = 'default',
  qty = 1,
  remark = '',
  ai = false,
): CartItem | undefined {
  if (!d || d.soldOut || (d.stock != null && qty > d.stock) || !d.visible || !Number.isInteger(qty) || qty < 1 || qty > 99) return
  const key = specKey === 'default' ? defaults(d) : specKey
  const choices = key === 'default' ? [] : key.split('|')
  if (choices.length !== d.specs.length) return
  let price = d.price
  for (const [i, g] of d.specs.entries()) {
    if(!choices[i]&&!g.required)continue
    const selected=g.multiple?choices[i].split('+'):[choices[i]]
    if(new Set(selected).size!==selected.length)return
    for(const name of selected){
      const o = g.options.find((x) => x.name === name && !x.soldOut)
      if (!o) return
      price += o.extraFen
    }
  }
  if (!Number.isSafeInteger(price) || price < 0) return
  return {
    dishId: d.id,
    name: d.name,
    unit: d.unit,
    price,
    qty,
    specKey: key,
    remark: remark.slice(0, 30),
    ai,
  }
}
