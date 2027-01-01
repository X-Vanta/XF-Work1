import { z } from 'zod'
import type { Dish, StoreSettings } from '../../shared/types.js'
import { check } from '../../infra/errors.js'
import type { WordService } from '../words/index.js'

export const id = z.int32().positive()
const fen = z.int32().nonnegative()
const name = z.string().trim().min(1).max(120)
const text = z.string().max(2000)
const list = z.array(name).max(100)
const bool = z.boolean()
const option = z.strictObject({ name: name.regex(/^[^|+]+$/), extraFen: fen.max(9900), soldOut: bool.optional() })
const group = z.strictObject({ name, required: bool, multiple: bool.optional(), options: z.array(option).min(1).max(100) })
const category = z.strictObject({ id, name: name.max(6), sort: z.int32(), visible: bool })
const table = z.strictObject({ id: name.regex(/^[A-Z]{1,4}\d{1,4}$/), enabled: bool })
export const dishSchema = z.strictObject({ id, name, categoryId: id, category: text, sort: z.int32(), visible: bool,
  price: fen, specs: z.array(group).max(50), description: text, elderDescription: text, spicy: text,
  soldOut: bool, stock: z.int32().min(0).max(9999).nullable().optional(), allergens: list, ingredients: list, aliases: list,
  unit: name, tags: list, soft: bool, image: z.string().optional(), thumbnail: z.string().optional() })
export const menuSchema = z.strictObject({ categories: z.array(category), dishes: z.array(dishSchema),
  tables: z.array(table), settings: z.unknown().optional(), version: id.optional(), expectedVersion: id.optional() })

const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
const period = z.strictObject({ start: time, end: time })
export const settingsSchema = z.strictObject({
  name, open: bool, openTime: time, closeTime: time, notice: text, packFee: fen, baseMinutes: fen,
  minutesPerOrder: fen, warnMinutes: id.max(59), urgentMinutes: id.max(60), showAiDebug: bool, recommendationLimit: id.max(6),
  phone: text, address: text, periods: z.array(period).min(1), automatic: bool, noticeVisible: bool,
  maxItems: id.max(99), showPeople: bool, cookMinutes: id, stoves: id, autoPrint: z.enum(['manual', 'new', 'ready']),
  voiceService: text, voiceRate: z.number().min(0.5).max(1.5), voiceName: text, shareTitle: text,
  shareText: text, shareImage: text.refine(s => !s || (s.startsWith('https://') && URL.canParse(s))),
}).partial().refine(p => Object.keys(p).length > 0)

export function validateSettings(s: StoreSettings, words: WordService) {
  words.checkText(s.notice, s.shareTitle ?? '', s.shareText ?? '')
  check(s.urgentMinutes > s.warnMinutes, '紧急阈值应大于提醒阈值')
  check(s.openTime < s.closeTime, '请检查营业时间')
  const periods = [...(s.periods ?? [])].sort((a, b) => a.start.localeCompare(b.start))
  check(periods.every((p, i) => p.start < p.end && (!i || p.start >= periods[i - 1].end)),
    '请填写有效且不重叠的营业时段')
}

export function unique(values: (string | number)[], message: string) {
  check(new Set(values).size === values.length, message)
}

export function validateDish(dish: Dish, words: WordService) {
  words.checkText(dish.name, dish.description, dish.elderDescription, ...dish.tags, ...dish.aliases,
    ...dish.allergens, ...dish.ingredients, dish.unit, dish.spicy)
  let highest = dish.price
  for (const spec of dish.specs) {
    const names = spec.options.map(o => o.name)
    unique(names, '同组规格选项不能重名')
    words.checkText(spec.name, ...names)
    const extras = spec.options.map(o => o.extraFen)
    highest += spec.multiple ? extras.reduce((a, b) => a + b, 0) : Math.max(...extras)
  }
  check(highest <= 2147483647, '规格加价后金额超出范围')
}
