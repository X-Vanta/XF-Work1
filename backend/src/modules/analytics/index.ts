import type { FastifyInstance } from 'fastify'
import type { PrismaClient } from '@prisma/client'
import { z } from 'zod'
import type { LlmClient } from '../../infra/llm.js'
import type { AnalyticsSummary, InsightResult } from '../../shared/types.js'
import { yuan } from '../../shared/price.js'
import { filterSentences } from '../../shared/wordFilter.js'
import type { Auth } from '../auth/index.js'
import type { WordService } from '../words/index.js'
import { audit, type AiService } from '../ai/service.js'
import { plain, scrub } from '../ai/streamFilter.js'
import { bizDay } from '../orders/checkout.js'

const dayMs = 86400_000
const hourFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Shanghai', hour: '2-digit', hourCycle: 'h23' })
const summaryQuery = z.object({ days: z.coerce.number().int().min(1).max(30).default(7) })
const insightBody = z.object({
  days: z.coerce.number().int().min(1).max(30).default(7),
  focus: z.enum(['daily', 'prep', 'menu']).default('daily'),
}).default({ days: 7, focus: 'daily' })

function parseTimeline(raw: string): Record<string, number> {
  try { return JSON.parse(raw) as Record<string, number> } catch { return {} }
}

export async function buildAnalyticsSummary(db: PrismaClient, days = 7): Promise<AnalyticsSummary> {
  const now = Date.now()
  const todayStr = bizDay(now)
  const dayList: string[] = []
  for (let i = days - 1; i >= 0; i--) dayList.push(bizDay(now - i * dayMs))
  const startBizDate = dayList[0]

  const [orders, dishes, logs] = await Promise.all([
    db.order.findMany({
      where: { bizDate: { gte: startBizDate } },
      include: { items: true },
      orderBy: { createdAt: 'desc' },
    }),
    db.dish.findMany({ include: { category: { select: { name: true } } }, orderBy: [{ sort: 'asc' }, { id: 'asc' }] }),
    db.aiLog.findMany({ where: { at: { gte: now - days * dayMs } }, select: { status: true, latencyMs: true, totalTokens: true } }),
  ])

  const dishMap = new Map(dishes.map(d => [d.id, d]))
  const dailyMap = new Map(dayList.map(d => [d, { date: d, revenueFen: 0, orderCount: 0 }]))
  const hourly = Array.from({ length: 24 }, (_, hour) => ({ hour, orderCount: 0, revenueFen: 0 }))
  const categoryMap = new Map<string, { name: string; qty: number; revenueFen: number }>()
  const dishSales = new Map<number, { dishId: number; name: string; qty: number; revenueFen: number }>()

  let todayRev = 0, todayCount = 0, todayCancelled = 0, todayRefunded = 0
  let todayDineIn = 0, todayTakeaway = 0, todayAiOrders = 0, todayTimeout = 0
  let cookSecTotal = 0, cookSecSamples = 0
  let periodRev = 0, periodCount = 0

  for (const o of orders) {
    const isToday = o.bizDate === todayStr
    if (o.status === 'cancelled') {
      if (isToday) todayCancelled++
      continue
    }
    periodRev += o.totalFen
    periodCount++
    const dayBucket = dailyMap.get(o.bizDate)
    if (dayBucket) {
      dayBucket.revenueFen += o.totalFen
      dayBucket.orderCount++
    }
    const h = Number(hourFmt.format(new Date(Number(o.createdAt))))
    if (h >= 0 && h < 24) {
      hourly[h].orderCount++
      hourly[h].revenueFen += o.totalFen
    }
    let hasAi = false
    for (const item of o.items) {
      const netQty = Math.max(0, item.qty - item.refundedQty)
      if (isToday && item.refundedQty > 0) todayRefunded += item.refundedQty
      if (item.ai) hasAi = true
      if (!netQty) continue
      const rev = netQty * item.price
      const catName = dishMap.get(item.dishId)?.category.name ?? '其他'
      const catEntry = categoryMap.get(catName) ?? { name: catName, qty: 0, revenueFen: 0 }
      catEntry.qty += netQty
      catEntry.revenueFen += rev
      categoryMap.set(catName, catEntry)
      const ds = dishSales.get(item.dishId) ?? { dishId: item.dishId, name: item.name, qty: 0, revenueFen: 0 }
      ds.qty += netQty
      ds.revenueFen += rev
      dishSales.set(item.dishId, ds)
    }
    if (isToday) {
      todayRev += o.totalFen
      todayCount++
      if (o.dineType === 'takeaway') todayTakeaway++
      else todayDineIn++
      if (hasAi) todayAiOrders++
      if (o.timeoutNotified) todayTimeout++
      const tl = parseTimeline(o.timelineJson)
      if (tl.ready && tl.submitted && tl.ready >= tl.submitted) {
        cookSecTotal += (tl.ready - tl.submitted) / 1000
        cookSecSamples++
      }
    }
  }

  const topDishes = [...dishSales.values()].sort((a, b) => b.qty - a.qty || b.revenueFen - a.revenueFen).slice(0, 8)
  const slowDishes = dishes
    .filter(d => d.visible && !d.soldOut)
    .map(d => ({ dishId: d.id, name: d.name, category: d.category.name, qty: dishSales.get(d.id)?.qty ?? 0 }))
    .sort((a, b) => a.qty - b.qty || a.dishId - b.dishId)
    .slice(0, 5)
  const stockAlerts = dishes
    .filter(d => d.visible && (d.soldOut || (d.stock !== null && d.stock <= 5)))
    .map(d => ({ dishId: d.id, name: d.name, soldOut: d.soldOut, stock: d.stock }))

  const totalCalls = logs.length
  const errorCalls = logs.filter(l => l.status !== 'ok').length
  const avgLatencyMs = totalCalls ? Math.round(logs.reduce((s, l) => s + l.latencyMs, 0) / totalCalls) : 0
  const totalTokens = logs.reduce((s, l) => s + l.totalTokens, 0)

  return {
    days,
    today: {
      revenueFen: todayRev,
      orderCount: todayCount,
      avgTicketFen: todayCount ? Math.round(todayRev / todayCount) : 0,
      cancelledCount: todayCancelled,
      refundedItems: todayRefunded,
      dineInCount: todayDineIn,
      takeawayCount: todayTakeaway,
      aiOrderCount: todayAiOrders,
      aiOrderRate: todayCount ? Math.round((todayAiOrders / todayCount) * 100) : 0,
      avgCookSec: cookSecSamples ? Math.round(cookSecTotal / cookSecSamples) : 0,
      timeoutCount: todayTimeout,
    },
    period: {
      revenueFen: periodRev,
      orderCount: periodCount,
      avgTicketFen: periodCount ? Math.round(periodRev / periodCount) : 0,
      daily: dayList.map(d => dailyMap.get(d)!),
    },
    hourly,
    categories: [...categoryMap.values()].sort((a, b) => b.revenueFen - a.revenueFen),
    topDishes,
    slowDishes,
    stockAlerts,
    ai: { totalCalls, errorCalls, avgLatencyMs, totalTokens },
  }
}

function buildLocalInsight(summary: AnalyticsSummary, focus: 'daily' | 'prep' | 'menu'): InsightResult {
  const peak = [...summary.hourly].sort((a, b) => b.orderCount - a.orderCount)[0]
  const top3 = summary.topDishes.slice(0, 3).map(d => d.name + '（' + d.qty + ' 份）')
  const slowNames = summary.slowDishes.filter(d => d.qty <= 1).slice(0, 3).map(d => d.name)
  const soldOutNames = summary.stockAlerts.filter(a => a.soldOut).map(a => a.name)
  const lowStockNames = summary.stockAlerts.filter(a => !a.soldOut && a.stock !== null).map(a => a.name + '余 ' + a.stock + ' 份')

  const focusLabel = focus === 'prep' ? '明日备料建议' : focus === 'menu' ? '菜单结构诊断' : '今日经营复盘'
  const headline = summary.today.orderCount
    ? `${focusLabel}：今日实收 ${yuan(summary.today.revenueFen)} 元，共 ${summary.today.orderCount} 单，客单价 ${yuan(summary.today.avgTicketFen)} 元。`
    : `${focusLabel}：近 ${summary.days} 天累计实收 ${yuan(summary.period.revenueFen)} 元，共 ${summary.period.orderCount} 单，今日尚无成交订单。`

  const highlights: string[] = []
  if (top3.length) highlights.push('近期热销前三：' + top3.join('、') + '。')
  if (summary.today.aiOrderCount > 0) {
    highlights.push(`AI 点单助手带动 ${summary.today.aiOrderCount} 单（占比 ${summary.today.aiOrderRate}%），平均响应 ${(summary.ai.avgLatencyMs / 1000).toFixed(1)} 秒。`)
  }
  if (summary.categories.length) {
    highlights.push('主力品类为「' + summary.categories[0].name + '」，贡献营业额 ' + yuan(summary.categories[0].revenueFen) + ' 元。')
  }
  if (!highlights.length) highlights.push('目前订单样本较少，建议继续观察午晚市自然客流表现。')

  const prepAdvice: string[] = []
  if (top3.length) prepAdvice.push('主料备货优先保障：' + summary.topDishes.slice(0, 3).map(d => d.name).join('、') + '，建议提前半小时分装底料。')
  if (soldOutNames.length) prepAdvice.push('当前已售罄菜品：' + soldOutNames.join('、') + '，开市前请确认补料或调整菜单排序。')
  if (lowStockNames.length) prepAdvice.push('库存偏低提醒：' + lowStockNames.join('、') + '，注意及时补货并在后台更新余量。')
  if (!prepAdvice.length) prepAdvice.push('当前库存与供应状态平稳，按常规备料计划执行即可。')

  const operationsAdvice: string[] = []
  if (peak && peak.orderCount > 0) {
    operationsAdvice.push(`高峰集中在 ${String(peak.hour).padStart(2, '0')}:00–${String((peak.hour + 1) % 24).padStart(2, '0')}:00（${peak.orderCount} 单），建议在高峰前提前起锅并开启 KDS 合并视图合炒。`)
  }
  if (summary.today.avgCookSec > 0) {
    operationsAdvice.push(`今日后厨平均出餐约 ${Math.max(1, Math.round(summary.today.avgCookSec / 60))} 分钟，超时订单 ${summary.today.timeoutCount} 笔。`)
  }
  if (summary.today.cancelledCount > 0 || summary.today.refundedItems > 0) {
    operationsAdvice.push(`今日取消 ${summary.today.cancelledCount} 单、退菜 ${summary.today.refundedItems} 份，建议核查退单原因并及时使用 KDS 一键估清。`)
  }
  if (!operationsAdvice.length) operationsAdvice.push('后厨履约节奏稳定，建议保持单灶预估参数与实际出餐速度一致。')

  const menuAdvice: string[] = []
  if (slowNames.length) menuAdvice.push('近期动销较低的菜品：' + slowNames.join('、') + '，可优化菜品描述或在 AI 推荐中作为搭配项展示。')
  if (summary.today.takeawayCount > summary.today.dineInCount && summary.today.takeawayCount > 0) {
    menuAdvice.push('今日打包单占比偏高，建议检查汤面干湿分离打包耗材与打包费设置。')
  }
  if (!menuAdvice.length) menuAdvice.push('菜单结构均衡，四类菜品均有覆盖，适合持续维持当前定价与规格体系。')

  return {
    source: 'local',
    model: 'local-analytics-v3',
    generatedAt: Date.now(),
    headline,
    highlights,
    prepAdvice,
    operationsAdvice,
    menuAdvice,
    summaryText: [headline, ...highlights, ...prepAdvice, ...operationsAdvice, ...menuAdvice].join('\n'),
  }
}

export function analyticsRoutes(app: FastifyInstance, db: PrismaClient, auth: Auth, words: WordService,
  ai: AiService, llm: LlmClient) {
  const admin = { onRequest: auth.requireAdmin }

  app.get('/admin/analytics/summary', admin, async req => {
    const { days } = summaryQuery.parse(req.query)
    return buildAnalyticsSummary(db, days)
  })

  app.post('/ai/insights', { ...admin, config: { rateLimit: { max: 10, timeWindow: 60000 } } }, async req => {
    const { days, focus } = insightBody.parse(req.body ?? {})
    const summary = await buildAnalyticsSummary(db, days)
    const fallback = buildLocalInsight(summary, focus)
    const focusName = focus === 'prep' ? '明日备料建议' : focus === 'menu' ? '菜单结构与低动销优化' : '今日全店经营复盘'
    const log = audit('insight', {
      sessionId: 'admin-insight',
      table: '后台',
      dineType: 'dine_in',
      mode: 'standard',
      cart: [],
      message: `[经营参谋] ${focusName}（近 ${days} 天）`,
    })
    let key = ''
    try {
      const config = await ai.connection()
      key = config.apiKey
      log.model = config.model
      if (!key) {
        log.model = fallback.model
        log.status = 'ok'
        log.response.text = fallback.summaryText
        await ai.record(log, '')
        return fallback
      }
      const prompt = [
        '你是社区小吃店「巷口小馆」的经营参谋。请根据下面真实经营统计 JSON，输出简洁务实的中文经营复盘。',
        '必须严格返回 JSON 对象，字段如下：',
        '{"headline":"一句话总览(≤40字)","highlights":["亮点1","亮点2"],"prepAdvice":["备料建议1","备料建议2"],"operationsAdvice":["运营排班建议1"],"menuAdvice":["菜单优化建议1"]}',
        '严禁使用任何极限词、功效词、诱导词（如：最、第一、爆款、必点、仅剩、养生、降火等），不用 emoji 和感叹号。',
        '当前关注主题：' + focusName,
        '经营数据：' + JSON.stringify(summary),
      ].join('\n')
      const res = await llm.complete({
        ...config,
        temperature: 0.3,
        max_tokens: 900,
        messages: [
          { role: 'system', content: '你只输出合法 JSON 对象，不加 Markdown 代码块，语气克制平实。' },
          { role: 'user', content: prompt },
        ],
      }, AbortSignal.timeout(18000))
      if (res.usage) log.usage = res.usage
      const raw = scrub(res.content, key).trim().replace(/^```(?:json)?\s*|\s*```$/g, '')
      const parsed = z.object({
        headline: z.string().min(1),
        highlights: z.array(z.string()).default([]),
        prepAdvice: z.array(z.string()).default([]),
        operationsAdvice: z.array(z.string()).default([]),
        menuAdvice: z.array(z.string()).default([]),
      }).parse(JSON.parse(raw))
      const cleanLine = (s: string) => filterSentences(plain(s).trim(), words.dictionary)
      const cleanList = (arr: string[], fb: string[]) => {
        const list = arr.map(cleanLine).filter(Boolean).slice(0, 4)
        return list.length ? list : fb
      }
      const headline = cleanLine(parsed.headline) || fallback.headline
      const result: InsightResult = {
        source: 'llm',
        model: config.model,
        generatedAt: Date.now(),
        headline,
        highlights: cleanList(parsed.highlights, fallback.highlights),
        prepAdvice: cleanList(parsed.prepAdvice, fallback.prepAdvice),
        operationsAdvice: cleanList(parsed.operationsAdvice, fallback.operationsAdvice),
        menuAdvice: cleanList(parsed.menuAdvice, fallback.menuAdvice),
        summaryText: '',
      }
      result.summaryText = [result.headline, ...result.highlights, ...result.prepAdvice, ...result.operationsAdvice, ...result.menuAdvice].join('\n')
      log.status = 'ok'
      log.response.text = result.summaryText
      await ai.record(log, key)
      return result
    } catch {
      log.status = 'ok'
      log.model = fallback.model
      log.response.text = fallback.summaryText
      await ai.record(log, key).catch(() => {})
      return fallback
    }
  })
}
