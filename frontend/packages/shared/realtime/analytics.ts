import type { AiLogEntry, AnalyticsSummary, InsightFocus, InsightResult, Menu, Order } from '../types'
import { netQty, yuan } from '../utils/price'
import { day } from './orders'

export function summarize(menu: Menu, orders: Order[], logs: AiLogEntry[], days = 7): AnalyticsSummary {
  const daily = Array.from({length: days}, (_, index) => {
    const date = new Date()
    date.setDate(date.getDate() + index + 1 - days)
    return {date: day(date.getTime()), orderCount: 0, revenueFen: 0}
  })
  const hourly = Array.from({length: 24}, (_, hour) => ({hour, orderCount: 0, revenueFen: 0}))
  const today = {revenueFen:0, orderCount:0, avgTicketFen:0, cancelledCount:0, refundedItems:0,
    dineInCount:0, takeawayCount:0, aiOrderCount:0, aiOrderRate:0, avgCookSec:0, timeoutCount:0}
  const period = {daily, revenueFen:0, orderCount:0, avgTicketFen:0}
  const categories: AnalyticsSummary['categories'] = []
  const sales: AnalyticsSummary['topDishes'] = []
  const cookTimes: number[] = []
  for (const order of orders) {
    const bucket = daily.find(entry => entry.date === day(order.createdAt))
    if (!bucket) continue
    const isToday = bucket === daily.at(-1)
    if (order.status === 'cancelled') {
      if (isToday) today.cancelledCount++
      continue
    }
    for (const target of [period, bucket, hourly[new Date(order.createdAt).getHours()]]) {
      target.orderCount++
      target.revenueFen += order.totalFen
    }
    if (isToday) {
      today.orderCount++
      today.revenueFen += order.totalFen
      if (order.dineType === 'takeaway') today.takeawayCount++
      else today.dineInCount++
      if (order.items.some(item => item.ai && netQty(item))) today.aiOrderCount++
      const {ready, done} = order.timeline
      if (ready) cookTimes.push((ready - order.createdAt) / 1000)
      if ((ready ?? done ?? Date.now()) - order.createdAt > menu.settings.urgentMinutes * 60000) today.timeoutCount++
    }
    for (const item of order.items) {
      if (isToday) today.refundedItems += item.refundedQty ?? 0
      const qty = netQty(item)
      if (!qty) continue
      const name = menu.dishes.find(dish => dish.id === item.dishId)?.category ?? '其他'
      let category = categories.find(entry => entry.name === name)
      if (!category) categories.push(category = {name, qty:0, revenueFen:0})
      let sale = sales.find(entry => entry.dishId === item.dishId)
      if (!sale) sales.push(sale = {dishId:item.dishId, name:item.name, qty:0, revenueFen:0})
      for (const target of [category, sale]) {
        target.qty += qty
        target.revenueFen += qty * item.price
      }
    }
  }
  for (const target of [today,period]) target.avgTicketFen = Math.round(target.revenueFen / (target.orderCount || 1))
  today.aiOrderRate = Math.round(today.aiOrderCount * 100 / (today.orderCount || 1))
  today.avgCookSec = Math.round(cookTimes.reduce((total,time) => total + time,0) / (cookTimes.length || 1))
  const visible = menu.dishes.filter(dish => dish.visible)
  const recent = logs.filter(log => log.at >= Date.now() - days * 86400000)
  return {days, today, period, hourly, categories: categories.sort((left,right) => right.revenueFen - left.revenueFen),
    topDishes: sales.sort((left,right) => right.qty - left.qty).slice(0,8),
    slowDishes: visible.filter(dish => !dish.soldOut).map(dish => ({dishId:dish.id, name:dish.name,
      category:dish.category, qty:sales.find(entry => entry.dishId === dish.id)?.qty ?? 0}))
      .sort((left,right) => left.qty - right.qty).slice(0,5),
    stockAlerts: visible.filter(dish => dish.soldOut || (dish.stock != null && dish.stock <= 5))
      .map(dish => ({dishId:dish.id, name:dish.name, stock:dish.stock ?? null, soldOut:dish.soldOut})),
    ai: {totalCalls:recent.length, errorCalls:recent.filter(log => log.status === 'error').length,
      avgLatencyMs:Math.round(recent.reduce((total,log) => total + log.latencyMs,0)/(recent.length || 1)),
      totalTokens:recent.reduce((total,log) => total + log.usage.total_tokens,0)}}
}

export function localInsights(summary: AnalyticsSummary, focus: InsightFocus): InsightResult {
  const {today, period, stockAlerts, hourly, slowDishes, topDishes} = summary
  const peak = hourly.reduce((busy,entry) => entry.orderCount > busy.orderCount ? entry : busy)
  const highlights = ['今日 ' + today.orderCount + ' 单，营收 ' + yuan(today.revenueFen) + ' 元，AI 点单 ' + today.aiOrderCount + ' 单。']
  const prepAdvice = [stockAlerts.length ? '开餐前核对余量并补料：' + stockAlerts.map(entry => entry.name).join('、') : '当前没有库存预警，按客流分批备料。']
  if (topDishes.length) prepAdvice.push(topDishes[0].name + ' 近 ' + summary.days + ' 天售出 ' + topDishes[0].qty + ' 份，可参考日均用量。')
  const operationsAdvice = [peak.orderCount ? peak.hour + ' 时订单集中，请提前安排出餐人手。' : '暂无订单样本，开餐前请检查接单设备。']
  const menuAdvice = [period.orderCount && slowDishes.length ? '关注销量偏低的 ' + slowDishes[0].name + '，检查图片、定价和分类。' : '积累销量后再调整菜单顺序。']
  const headline = {daily:highlights,prep:prepAdvice,menu:menuAdvice}[focus][0]
  return {source:'local',model:'local',generatedAt:Date.now(),headline,highlights,prepAdvice,operationsAdvice,menuAdvice,
    summaryText:[...highlights,...prepAdvice,...operationsAdvice,...menuAdvice].join('\n')}
}
