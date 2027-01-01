import { z } from 'zod'
import type { PrismaClient, StoreConfig } from '@prisma/client'
import type { AiLogEntry, CartItem, ChatRequest, Dish } from '../../shared/types.js'
import { defaults, lineKey, quote, sum, yuan } from '../../shared/price.js'
import { findWords } from '../../shared/wordFilter.js'
import { publicDish } from '../menu/mapping.js'
import type { WordService } from '../words/index.js'
import { plain } from './streamFilter.js'
export { tools } from './definitions.js'

export const labels = new Map(Object.entries({ get_menu: '正在看今天的菜单…', recommend_dishes: '正在搭配菜品…',
  add_to_cart: '正在加菜…', remove_item: '正在核对购物车…', go_checkout: '正在打开确认页…' }))
export async function menu(db: PrismaClient) {
  return (await db.dish.findMany({ where: { visible: true, category: { visible: true } },
    include: { category: { select: { name: true } } }, orderBy: { sort: 'asc' } })).map(publicDish)
}
export function priced(cart: CartItem[], dishes: Dish[]) {
  return cart.flatMap(i => quote(dishes.find(d => d.id === i.dishId), i.specKey, i.qty, i.remark, i.ai) ?? [])
}

function specKeys(d: Dish) {
  if (d.soldOut || d.stock === 0 || d.specs.some(g => g.required && g.options.every(o => o.soldOut))) return []
  if (!d.specs.length) return ['default']
  let keys = ['']
  for (const [i, group] of d.specs.entries()) {
    const options: string[] = []
    for (const o of group.options.filter(o => !o.soldOut)) {
      if (group.multiple) options.push(...options.map(s => s + '+' + o.name))
      options.push(o.name)
      // Do not expand an unbounded power set into a model request.
      if (options.length > 4096 || keys.length * options.length > 4096) throw new Error('规格组合过多')
    }
    if (!group.required) options.push('')
    if (!options.length) return []
    keys = keys.flatMap(k => options.map(o => k + (i ? '|' : '') + o))
  }
  return keys.filter(k => quote(d, k))
}
function project(d: Dish) {
  const { id, name, category, price, spicy, soft, ingredients, allergens, unit, tags, elderDescription, stock } = d
  const availableSpecKeys = specKeys(d)
  return { id, name, category, priceFen: price, spicy, soft, ingredients, allergens, unit, tags, elderDescription,
    ...(stock !== null && stock !== undefined ? { stock } : {}),
    soldOut: !availableSpecKeys.length, availableSpecKeys, defaultSpecKey: quote(d) ? defaults(d) : availableSpecKeys[0] ?? null }
}

function budget(message: string) {
  const match = message.match(/(?:预算|不超过|控制在|最多)\s*(\d+(?:\.\d{1,2})?|[一二两三四五六七八九十百]+)|([一二两三四五六七八九十百]+|\d+(?:\.\d{1,2})?)\s*(?:元|块钱?)?以内/)
  if (!match) return Infinity
  const amount = (match[1] ?? match[2]).replace('两', '二')
  if (/^\d/.test(amount)) return Math.round(Number(amount) * 100)
  let total = 0, digit = 0
  for (const c of amount) {
    if (c === '百' || c === '十') { total += (digit || 1) * (c === '百' ? 100 : 10); digit = 0 }
    else digit = '零一二三四五六七八九'.indexOf(c)
  }
  return (total + digit) * 100
}
const foods = ['花生', '蛋', '葱', '蒜', '豆制品', '香菜', '辣']
const normalizeFood = (s: string) => s.replace(/黄豆|大豆|豆浆|豆皮|豆干|豆腐|豆芽|豆酱|黄酱|腐竹|酱油/g, '豆制品')
function restrictions(messages: string[]) {
  const avoid = new Set<string>(), allergy = new Set<string>()
  for (const message of messages) {
    for (const part of normalizeFood(message).split(/[，,。；;！!?？\n]/)) {
      if (!/忌|过敏|不能|不[要吃能放加爱碰喜辣]|别[放加来]|去掉|不要|免[葱蒜辣]|无辣|吃不了|不耐受/.test(part)) continue
      for (const food of foods) if (part.includes(food)) {
        avoid.add(food)
        if (/过敏|不耐受/.test(part)) allergy.add(food)
      }
    }
  }
  return { avoid, allergy }
}
const item = z.object({ dishId: z.int32().positive(), specKey: z.string().max(4096).optional(),
  remark: z.string().max(200).optional(), qty: z.int32().positive().optional(), reason: z.string().optional() })
const selection = z.object({ title: z.string().optional(), items: z.array(z.unknown()).max(100),
  quickReplies: z.array(z.string()).optional() })
const fail = (error: string) => ({ ok: false, error })
export const capNotice = '先帮您加五份。多了请找店员。'

export class Ordering {
  readonly limit: number
  readonly cart: CartItem[]
  readonly added: CartItem[] = []
  readonly removed: CartItem[] = []
  private dietary: ReturnType<typeof restrictions>
  title = '推荐'
  capped = false
  totalYuan?: string
  constructor(private db: PrismaClient, private words: WordService, private store: StoreConfig,
    private input: ChatRequest, history: string[], private response: AiLogEntry['response'], private voice: boolean) {
    this.cart = structuredClone(input.cart)
    this.limit = Math.min(store.recommendationLimit ?? 6, input.mode === 'elder' ? 3 : 6)
    this.dietary = restrictions([...history, input.message])
  }
  get fee() { return this.cart.length && this.input.dineType === 'takeaway' ? this.store.packFee : 0 }
  get totalFen() { return sum(this.cart) + this.fee }
  private totals(totalFen = this.totalFen) {
    this.totalYuan = yuan(totalFen)
    return { totalFen, totalYuan: this.totalYuan, total: this.totalYuan }
  }
  private clean(value = '', max = 8) {
    const s = plain(value).trim()
    return findWords(s, this.words.dictionary).length ? '' : [...s].slice(0, max).join('')
  }
  private validate(d: Dish | undefined, i: z.infer<typeof item>, add: boolean): CartItem | string {
    if (!d || d.soldOut || d.stock === 0) return '不存在、已下架或售罄'
    const { avoid, allergy } = this.dietary
    let remark = this.clean(i.remark, 30)
    for (const food of avoid) {
      if (food === '辣') continue
      const marked = d.allergens.some(v => normalizeFood(v).includes(food))
      const contains = d.ingredients.some(v => normalizeFood(v).includes(food))
      const named = [d.name, ...d.aliases].some(n => this.input.message.includes(n))
      const garnish = food === '香菜' && d.category === '面食' && !marked && !allergy.has(food) && named
      if (marked || (contains && !garnish)) return '含顾客忌口/过敏原：' + food
      if ((garnish || (food === '香菜' && d.category === '面食')) && !remark.includes('不要香菜')) {
        remark = ('不要香菜 ' + remark).trim().slice(0, 30)
      }
    }
    let key = i.specKey ?? 'default'
    if (!quote(d, key)) {
      const matched = specKeys(d).map(k => ({ k, score: k.split(/[|+]/).filter(v => v && key.includes(v)).length }))
        .sort((a, b) => b.score - a.score)[0]
      key = matched?.score ? matched.k : defaults(d)
    }
    let qty = i.qty ?? 1
    if (add && (this.voice || this.input.mode === 'elder')) {
      const remaining = 5 - this.added.filter(row => row.dishId === d.id).reduce((s, row) => s + row.qty, 0)
      if (qty > remaining) qty = remaining
      if (qty < 1) return capNotice
    } else if (qty > (add ? 20 : 10)) return '请减少份数'
    if (d.stock !== null && d.stock !== undefined) {
      const existingQty = add ? this.cart.filter(r => r.dishId === d.id).reduce((s, r) => s + r.qty, 0) : 0
      if (existingQty + qty > d.stock) return '库存不足，当前剩余 ' + Math.max(0, d.stock - existingQty) + ' 份'
    }
    const row = quote(d, key, qty, remark, true)
    if (!row) return '规格不可用'
    const choices = row.specKey.split(/[|+]/)
    if (avoid.has('辣') && (choices.some(s => s.includes('辣') && s !== '不辣') ||
      (!['不辣', '—'].includes(d.spicy) && !choices.includes('不辣')))) return '顾客不吃辣，请另选不辣的菜或规格'
    for (const food of avoid) {
      if (food !== '辣' && choices.some(s => normalizeFood(s).includes(food))) return '规格含顾客忌口/过敏原：' + food
    }
    if (add && this.cart.reduce((n, r) => n + r.qty, 0) + qty > (this.store.maxItems ?? 99)) return '超出单笔份数上限'
    if (add && qty < (i.qty ?? 1)) this.capped = true
    return row
  }

  async execute(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const res = this.response
    if (name === 'go_checkout') {
      if (!this.cart.length) return fail('购物车为空，请先选菜')
      res.checkout = true
      return { ok: true, checkout: true, ...this.totals() }
    }
    if (name === 'remove_item') {
      const parsed = item.safeParse(args)
      if (!parsed.success) return fail('请指定要移除的菜品')
      const i = parsed.data
      const row = this.cart.find(r => r.dishId === i.dishId && (!i.specKey || r.specKey === i.specKey) &&
        (i.remark === undefined || r.remark === i.remark))
      if (!row) return fail('购物车中没有这一项')
      const qty = Math.min(i.qty ?? row.qty, row.qty)
      this.removed.push({ ...row, qty })
      row.qty -= qty
      if (!row.qty) this.cart.splice(this.cart.indexOf(row), 1)
      const patch = { op: 'remove' as const, dishId: row.dishId, qty, specKey: row.specKey, remark: row.remark }
      res.patch.push(patch)
      return { ok: true, patch: [patch], ...this.totals() }
    }
    const dishes = await menu(this.db)
    if (name === 'get_menu') {
      const category = typeof args.category === 'string' ? args.category.trim() : ''
      const known = dishes.some(d => d.category === category)
      // 模型偶尔会传“全部”“不限”等不存在的分类，按全量菜单返回，避免误判为菜单为空
      return { ok: true, dishes: dishes.filter(d => !category || !known || d.category === category).map(project) }
    }
    const add = name === 'add_to_cart'
    if (!add && name !== 'recommend_dishes') return fail('工具不可用')
    if (add && /(?:不要|不用|别|先不)(?:帮我)?(?:加入购物车|加菜|加上|下单)|(?:推荐|怎么样|多少钱|有什么|吃什么|介绍|好吃吗|能吃吗|有多辣|是什么)/.test(this.input.message) &&
      !/(?:就这些|都要|全要|直接加|确认加)/.test(this.input.message)) return fail('尚未确认加菜，请先询问顾客')
    if (add && !this.store.open) return fail('门店已打烊，暂不可加菜')
    const parsed = selection.safeParse(args)
    if (!parsed.success) return fail('请重新选择菜品')
    const { title, items, quickReplies } = parsed.data
    const ceiling = budget(this.input.message)
    const ambiguous = this.input.mode === 'elder' && /(?:来|要|点|吃)(?:一|两|个|碗|份|点|些)*面(?:条|食)?(?:[，。！？,\s]|不要|$)/.test(this.input.message)
    if (add && ambiguous && !dishes.some(d => [d.name, ...d.aliases].some(n => this.input.message.includes(n)))) {
      return fail('请先用 recommend_dishes 展示在售面食，让顾客选择')
    }
    const rejected: { dishId?: number; reason: string }[] = []
    const accepted: CartItem[] = [], cards = [], start = res.patch.length
    for (const value of items) {
      if (accepted.length >= (add ? 10 : this.limit)) break
      const result = item.safeParse(value)
      if (!result.success) { rejected.push({ reason: '菜品参数有误' }); continue }
      const i = result.data, d = dishes.find(v => v.id === i.dishId)
      const row = this.validate(d, i, add)
      if (typeof row === 'string') { rejected.push({ dishId: i.dishId, reason: row }); continue }
      const { dishId, specKey, qty, remark } = row
      if (!add && sum(accepted) + qty * row.price > ceiling) {
        rejected.push({ dishId, reason: '超过预算，请换一道菜' })
        continue
      }
      accepted.push(row)
      if (add) {
        this.added.push(row)
        const prev = this.cart.find(r => lineKey(r) === lineKey(row))
        if (prev) prev.qty += qty
        else this.cart.push({ ...row })
        res.patch.push({ op: 'add', dishId, specKey, qty, remark })
      } else cards.push({ dishId, specKey, qty, remark, reason: this.clean(i.reason) || this.clean(d?.elderDescription) })
    }
    if (!accepted.length) return { ...fail('没有可用菜品，请根据拒绝原因从在售菜单重新选择'), rejected }
    if (add) return { ok: true, patch: res.patch.slice(start), rejected, ...this.totals(), notice: this.capped ? capNotice : undefined }
    this.title = this.clean(title) || '推荐'
    res.items = cards
    res.quickReplies = (quickReplies ?? []).map(q => this.clean(q)).filter(Boolean).slice(0, 4)
    return { ok: true, items: cards, rejected, ...this.totals(sum(accepted)) }
  }
}
