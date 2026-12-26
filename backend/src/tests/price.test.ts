import { expect, it } from 'vitest'
import { initialMenu } from '../shared/initialMenu.js'
import { defaults, quote, sum, formatPrice, lineKey } from '../shared/price.js'

const dish = initialMenu[0]
it('按在售选项选择默认规格并按分核价', () => {
  expect(defaults(dish)).toBe('小份|不辣')
  const a = quote(dish, '大份|微辣', 2)!
  expect(a.price).toBe(2200)
  expect(sum([a, quote(dish)!])).toBe(6200)
  expect(formatPrice(1205)).toBe('¥ 12.05')
  expect(lineKey(a)).not.toBe(lineKey(quote(dish)!))
})
it('拒绝缺少规格、重复多选、售罄项和非法数量', () => {
  const d = structuredClone(dish)
  d.specs[1].multiple = true
  d.specs[0].options[0].soldOut = true
  expect(defaults(d)).toBe('大份|不辣')
  expect(quote(d, '大份|微辣+中辣')?.price).toBe(2200)
  for (const key of ['小份|中辣', '大份', '大份|中辣+中辣', '大份|微辣|', '大份|未知']) expect(quote(d, key)).toBeUndefined()
  for (const qty of [-1, 0, 1.1, 100]) expect(quote(d, 'default', qty)).toBeUndefined()
  expect(quote({ ...dish, soldOut: true })).toBeUndefined()
})
