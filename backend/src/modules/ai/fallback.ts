import type { Card, ChatRequest, Dish } from '../../shared/types.js'
import { defaults, quote, yuan } from '../../shared/price.js'
import { findWords } from '../../shared/wordFilter.js'
import type { WordService } from '../words/index.js'

const foods = ['花生', '蛋', '葱', '蒜', '豆制品', '香菜', '辣']
const normalizeFood = (s: string) => s.replace(/黄豆|大豆|豆浆|豆皮|豆干|豆腐|豆芽|豆酱|黄酱|腐竹|酱油/g, '豆制品')

function parseBudget(message: string): number {
  const m = message.match(/(?:预算|不超过|控制在|最多)\s*(\d+(?:\.\d{1,2})?|[一二两三四五六七八九十百]+)|([一二两三四五六七八九十百]+|\d+(?:\.\d{1,2})?)\s*(?:元|块钱?)?以内/)
  if (!m) return Infinity
  const raw = (m[1] ?? m[2]).replace('两', '二')
  if (/^\d/.test(raw)) return Math.round(Number(raw) * 100)
  let total = 0, digit = 0
  for (const c of raw) {
    if (c === '百' || c === '十') { total += (digit || 1) * (c === '百' ? 100 : 10); digit = 0 }
    else digit = '零一二三四五六七八九'.indexOf(c)
  }
  return (total + digit) * 100
}

function parsePeople(message: string): number {
  const m = message.match(/([一二两三四五六1-6])\s*(?:个?人|位)/)
  if (!m) return 1
  const n = '零一二三四五六'.indexOf(m[1].replace('两', '二'))
  return n > 0 ? n : Math.min(6, Math.max(1, Number(m[1]) || 1))
}

function parseAvoid(message: string) {
  const avoid = new Set<string>()
  for (const part of normalizeFood(message).split(/[，,。；;！!?？\n]/)) {
    if (!/忌|过敏|不能|不[要吃能放加爱碰喜辣]|别[放加来]|去掉|不要|免[葱蒜辣]|无辣|吃不了|不耐受/.test(part)) continue
    for (const food of foods) if (part.includes(food)) avoid.add(food)
  }
  return avoid
}

function cleanReason(raw: string, words: WordService) {
  const text = raw.replace(/[!！~～*]/g, '').trim()
  if (!text || findWords(text, words.dictionary).length) return '店里现做'
  return [...text].slice(0, 8).join('')
}

export function fallbackRecommend(input: ChatRequest, dishes: Dish[], words: WordService, limit = 6) {
  const elder = input.mode === 'elder'
  const maxCards = Math.min(limit, elder ? 3 : 6)
  const avoid = parseAvoid(input.message)
  const wantSoft = elder || /老人|长辈|牙口|软|好嚼|清淡/.test(input.message)
  const wantSpicy = !avoid.has('辣') && /微辣|中辣|带辣|吃辣|辣一点|辣的/.test(input.message)
  const budgetFen = parseBudget(input.message)
  const people = parsePeople(input.message)

  const candidates = dishes.filter(d => {
    if (!d.visible || d.soldOut || d.stock === 0) return false
    if (!quote(d, defaults(d))) return false
    for (const food of avoid) {
      if (food === '辣') {
        const hasNoSpicy = d.specs.some(g => g.options.some(o => !o.soldOut && o.name === '不辣'))
        if (!['不辣', '—'].includes(d.spicy) && !hasNoSpicy) return false
        continue
      }
      if (d.allergens.some(v => normalizeFood(v).includes(food))) return false
      if (d.ingredients.some(v => normalizeFood(v).includes(food))) {
        if (!(food === '香菜' && d.category === '面食')) return false
      }
    }
    return true
  })

  const scored = candidates.map(d => {
    let score = 10
    if (wantSoft && d.soft) score += 12
    if (wantSpicy && (d.spicy.includes('辣') || d.specs.some(g => g.options.some(o => o.name.includes('辣'))))) score += 10
    if (input.message.includes(d.name) || d.aliases.some(a => input.message.includes(a))) score += 25
    if (d.tags.some(t => t.includes('推荐') || t.includes('招牌'))) score += 4
    return { dish: d, score }
  }).sort((a, b) => b.score - a.score || a.dish.sort - b.dish.sort)

  const targetCount = elder ? Math.min(3, maxCards) : Math.min(maxCards, people >= 3 ? 5 : people === 2 ? 4 : 3)
  const picked: { dish: Dish; specKey: string; price: number; remark: string }[] = []
  const usedCat = new Set<string>()
  let totalFen = 0

  const tryPick = (d: Dish) => {
    let specKey = defaults(d)
    if (avoid.has('辣') && specKey.includes('辣') && !specKey.includes('不辣')) {
      specKey = specKey.replace(/微辣|中辣/g, '不辣')
    } else if (wantSpicy && specKey.includes('不辣')) {
      const spicyKey = specKey.replace('不辣', '微辣')
      if (quote(d, spicyKey)) specKey = spicyKey
    }
    const line = quote(d, specKey)
    if (!line) return false
    if (totalFen + line.price > budgetFen) return false
    const remark = avoid.has('香菜') && d.category === '面食' ? '不要香菜' : ''
    picked.push({ dish: d, specKey: line.specKey, price: line.price, remark })
    usedCat.add(d.category)
    totalFen += line.price
    return true
  }

  for (const { dish } of scored) {
    if (picked.length >= targetCount) break
    if (!usedCat.has(dish.category)) tryPick(dish)
  }
  for (const { dish } of scored) {
    if (picked.length >= targetCount) break
    if (picked.some(p => p.dish.id === dish.id)) continue
    tryPick(dish)
  }

  const items: Card[] = picked.map(p => ({
    dishId: p.dish.id,
    qty: 1,
    specKey: p.specKey,
    remark: p.remark || undefined,
    reason: cleanReason(p.dish.elderDescription || p.dish.description, words),
  }))

  const text = !items.length
    ? (elder ? '这几样暂时不合适，您看看菜单。' : '当前条件下暂无合适在售菜品，可以放宽条件或直接翻看菜单。')
    : elder
      ? '按店里今日菜单帮您挑了这几样，您看看。'
      : '已切换离线快选，按今日在售菜单挑了 ' + items.length + ' 样，合计 ' + yuan(totalFen) + ' 元。'

  return {
    text,
    title: '离线快选推荐',
    items,
    quickReplies: elder ? ['换几样软点的', '看看面食'] : ['换一套搭配', '来点不辣的', '预算再低一点'],
  }
}
