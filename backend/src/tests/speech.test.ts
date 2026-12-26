import { expect, it } from 'vitest'
import { initialMenu } from '../shared/initialMenu.js'
import { quote } from '../shared/price.js'
import { spokenNo, spokenNumber, spokenPrice, confirmSpeech, addedSpeech } from '../shared/speech.js'

it('取餐号保留前导零，数量按位值读', () => {
  expect(spokenNo('012')).toBe('零一二')
  expect(spokenNumber(1003)).toBe('一千零三')
})
it('金额播报覆盖零元、角和分', () => {
  expect([0, 1250, 1205, 1235].map(spokenPrice)).toEqual(['不要钱', '十二块五', '十二元五分', '十二元三角五分'])
})
it('加菜与下单确认使用实际数量和规格', () => {
  const items = [quote(initialMenu[0], 'default', 2)!]
  expect(addedSpeech(items, 1, 3600)).toContain('两碗牛肉拉面，小份 · 不辣')
  expect(confirmSpeech(items, 3600)).toContain('一共三十六元')
})
