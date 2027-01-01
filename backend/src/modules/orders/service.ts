import type { PrismaClient, Prisma } from '@prisma/client'
import type { Dish, Order, OrderAdjustment, OrderStatus, SocketPayloads } from '../../shared/types.js'
import type { RealtimeBridge } from '../../infra/realtimeBridge.js'
import { ApiError, check } from '../../infra/errors.js'
import type { Notifications } from '../notifications/index.js'
import { publicDish } from '../menu/mapping.js'
import { checkout, parseSubmission, publicOrder, withItems } from './checkout.js'
import { orderQueues, pending, queueSnapshot, withQueue } from './queue.js'

export const stages = ['submitted', 'received', 'cooking', 'ready', 'done'] as const
const transitions: Record<OrderStatus, OrderStatus[]> = {
  submitted: ['received', 'cancelled'], received: ['cooking', 'cancelled'], cooking: ['ready', 'received', 'cancelled'],
  ready: ['done', 'cooking'], done: ['ready'], cancelled: [],
}
export const readyWait = 30 * 60_000
const remindCooldownMs = 120_000

function parseAdjustments(raw?: string | null): OrderAdjustment[] {
  if (!raw) return []
  try { return JSON.parse(raw) as OrderAdjustment[] } catch { return [] }
}

async function restoreStock(tx: Prisma.TransactionClient, restoreList: { dishId: number; qty: number }[]) {
  const byDish = new Map<number, number>()
  for (const item of restoreList) {
    if (item.qty > 0) byDish.set(item.dishId, (byDish.get(item.dishId) ?? 0) + item.qty)
  }
  const updates: Dish[] = []
  for (const [dishId, qty] of byDish) {
    const row = await tx.dish.findUnique({ where: { id: dishId }, include: { category: { select: { name: true } } } })
    if (!row || row.stock === null) continue
    const nextStock = Math.min(9999, row.stock + qty)
    const updated = await tx.dish.update({
      where: { id: dishId },
      data: { stock: nextStock, ...(row.stock === 0 && nextStock > 0 ? { soldOut: false } : {}) },
      include: { category: { select: { name: true } } },
    })
    updates.push(publicDish(updated))
  }
  if (updates.length) await tx.storeConfig.update({ where: { id: 1 }, data: { menuVersion: { increment: 1 } } })
  return updates
}

export class Orders {
  private tail = Promise.resolve()
  constructor(private db: PrismaClient, private events: RealtimeBridge, private notifications: Notifications) {}

  // 同一门店按到达顺序提交写事务并发布事件。任务失败不阻塞后续订单。
  private serial<T>(work: () => Promise<T>) {
    const task = this.tail.then(work)
    this.tail = task.then(() => {}, () => {})
    return task
  }

  submit(key: unknown, body: unknown) {
    const submission = parseSubmission(key, body)
    return this.serial(async () => {
      const { result, created, queues, stockUpdates } = await this.db.$transaction(async tx => {
        const outcome = await checkout(tx, submission)
        if (outcome.result.status !== 201) return { ...outcome, queues: [] }
        const { order } = outcome.result
        const queues = outcome.created ? await queueSnapshot(tx, order.orderNo.slice(0, 8)) : []
        outcome.result.order = withQueue(order, (await orderQueues(tx)).find(queue => queue.orderNo === order.orderNo))
        return { ...outcome, queues }
      })
      if (created && result.status === 201) {
        this.events.publish('order:new', result.order)
        for (const q of queues) this.events.publish('queue:updated', q)
        for (const dish of stockUpdates ?? []) this.events.publish('menu:dish_updated', dish)
        this.notifications.newOrder(result.order)
      }
      return result
    })
  }

  ack(orderNo: string) { return this.move(orderNo, 'received', 'ack') }
  status(orderNo: string, status: OrderStatus) { return this.move(orderNo, status, 'manual') }
  completeReady(orderNo: string, now: number) { return this.move(orderNo, 'done', 'automatic', now) }

  intervene(orderNo: string, status: 'cooking' | 'ready' | 'done' | 'cancelled', reason?: string) {
    return this.serial(async () => {
      const { order, queues, at, stockUpdates } = await this.db.$transaction(async tx => {
        const row = await tx.order.findUnique({ where: { orderNo }, include: withItems })
        if (!row) throw new ApiError('ORDER_NOT_FOUND', '未找到订单', 404)
        const current = publicOrder(row)
        const { timeline } = current
        if (current.status === 'done' || current.status === 'cancelled') {
          throw new ApiError('INVALID_TRANSITION', '订单已结束，无法修改', 409)
        }
        if (current.status === status) {
          const queue = status === 'cooking' ? (await orderQueues(tx)).find(item => item.orderNo === orderNo) : undefined
          return { order: withQueue(current, queue), stockUpdates: [] as Dish[] }
        }
        const at = Date.now()
        if (status !== 'cancelled') {
          if (stages.indexOf(status) < stages.indexOf(current.status)) {
            throw new ApiError('INVALID_TRANSITION', '不能退回之前的制作状态', 409)
          }
          timeline.submitted ??= current.createdAt
          for (const stage of stages.slice(1, stages.indexOf(status))) timeline[stage] ??= at
        }
        timeline[status] = at
        const stockUpdates = status === 'cancelled'
          ? await restoreStock(tx, row.items.map(i => ({ dishId: i.dishId, qty: Math.max(0, i.qty - i.refundedQty) })))
          : []
        await tx.order.update({
          where: { orderNo },
          data: {
            status,
            timelineJson: JSON.stringify(timeline),
            ...(status === 'cancelled' && reason ? { cancelReason: reason } : {}),
          },
        })
        const queues = await queueSnapshot(tx, row.bizDate)
        const queue = status === 'cooking' ? (await orderQueues(tx)).find(item => item.orderNo === orderNo) : undefined
        if (!queue) queues.push({ orderNo, ahead: 0, etaMin: 0 })
        return { order: withQueue({ ...current, status }, queue), queues, at, stockUpdates }
      })
      if (queues) {
        this.events.publish('order:status', { orderNo, status, at })
        this.events.publish('order:updated', order)
        for (const queue of queues) this.events.publish('queue:updated', queue)
        for (const dish of stockUpdates ?? []) this.events.publish('menu:dish_updated', dish)
      }
      return order
    })
  }

  private move(orderNo: string, status: OrderStatus, source: 'ack' | 'manual' | 'automatic', now?: number) {
    return this.serial(async () => {
      const change = await this.db.$transaction(async tx => {
        const order = await tx.order.findUnique({ where: { orderNo }, include: withItems })
        if (!order) throw new ApiError('ORDER_NOT_FOUND', '未找到订单', 404)
        const from = order.status as OrderStatus
        if (source === 'ack' && from !== 'submitted') return
        let timeline: Order['timeline'] = {}
        try { timeline = JSON.parse(order.timelineJson) } catch { timeline = {} }
        const at = now ?? Date.now()
        if (source === 'automatic' && (from !== 'ready' || timeline.ready === undefined || at - timeline.ready < readyWait)) return
        if (from === status && from !== 'cancelled') return
        if (!transitions[from].includes(status)) throw new ApiError('INVALID_TRANSITION', '当前订单状态不允许此操作', 409)
        if (status !== 'cancelled') {
          for (const later of stages.slice(stages.indexOf(status) + 1)) delete timeline[later]
        }
        if (status !== 'received' || timeline.received === undefined) timeline[status] = at
        const stockUpdates = status === 'cancelled'
          ? await restoreStock(tx, order.items.map(i => ({ dishId: i.dishId, qty: Math.max(0, i.qty - i.refundedQty) })))
          : []
        await tx.order.update({ where: { orderNo }, data: { status, timelineJson: JSON.stringify(timeline) } })
        const queues = await queueSnapshot(tx, order.bizDate)
        if (!pending.includes(status)) queues.push({ orderNo, ahead: 0, etaMin: 0 })
        return { at, queues, ack: from === 'submitted' && status === 'received', stockUpdates }
      })
      if (!change) return
      if (change.ack) this.events.publish('order:ack', { orderNo, at: change.at })
      this.events.publish('order:status', { orderNo, status, at: change.at })
      for (const q of change.queues) this.events.publish('queue:updated', q)
      for (const dish of change.stockUpdates) this.events.publish('menu:dish_updated', dish)
    })
  }

  remind(orderNo: string, table?: string) {
    return this.serial(async () => {
      const payload = await this.db.$transaction(async tx => {
        const order = await tx.order.findUnique({ where: { orderNo } })
        if (!order) throw new ApiError('ORDER_NOT_FOUND', '未找到订单', 404)
        if (table) check(order.table === table, '请核对订单和桌号')
        if (!pending.includes(order.status)) {
          throw new ApiError('INVALID_TRANSITION', '该订单已出餐或结束，无需催单', 409)
        }
        const at = Date.now()
        if (order.lastRemindAt && at - Number(order.lastRemindAt) < remindCooldownMs) {
          throw new ApiError('REMIND_COOLDOWN', '已提醒后厨加紧制作，请稍候', 429)
        }
        const count = order.remindCount + 1
        const adjustments = parseAdjustments(order.adjustmentsJson)
        adjustments.push({ type: 'remind', at, detail: `顾客第 ${count} 次催单` })
        await tx.order.update({
          where: { orderNo },
          data: { remindCount: count, lastRemindAt: at, adjustmentsJson: JSON.stringify(adjustments) },
        })
        return { orderNo, pickupNo: order.pickupNo, table: order.table, count, at }
      })
      this.events.publish('order:reminded', payload)
      this.notifications.remind(payload)
      return payload
    })
  }

  refundItem(orderNo: string, itemId: number, qty: number, reason = '') {
    return this.serial(async () => {
      const { order, queues, stockUpdates, cancelledAt } = await this.db.$transaction(async tx => {
        const row = await tx.order.findUnique({ where: { orderNo }, include: withItems })
        if (!row) throw new ApiError('ORDER_NOT_FOUND', '未找到订单', 404)
        if (row.status === 'cancelled') throw new ApiError('INVALID_TRANSITION', '已取消订单无法退菜', 409)
        const target = row.items.find(i => i.id === itemId)
        if (!target) throw new ApiError('ITEM_NOT_FOUND', '未找到该菜品明细', 404)
        const activeQty = target.qty - target.refundedQty
        check(qty >= 1 && qty <= activeQty, '退菜份数超出可退数量', 'INVALID_REFUND_QTY')
        const nextRefunded = target.refundedQty + qty
        await tx.orderItem.update({ where: { id: itemId }, data: { refundedQty: nextRefunded } })
        const itemsAfter = row.items.map(i => (i.id === itemId ? { ...i, refundedQty: nextRefunded } : i))
        const remainingCount = itemsAfter.reduce((sum, i) => sum + Math.max(0, i.qty - i.refundedQty), 0)
        const goodsFen = itemsAfter.reduce((sum, i) => sum + Math.max(0, i.qty - i.refundedQty) * i.price, 0)
        const nextPackFee = remainingCount > 0 ? row.packFee : 0
        const nextTotal = goodsFen + nextPackFee
        const deltaFen = nextTotal - row.totalFen
        const at = Date.now()
        const adjustments = parseAdjustments(row.adjustmentsJson)
        adjustments.push({
          type: 'refund_item',
          at,
          deltaFen,
          detail: `退菜：${target.name} ×${qty}${reason ? `（${reason}）` : ''}`,
        })
        let timeline: Order['timeline'] = {}
        try { timeline = JSON.parse(row.timelineJson) } catch { timeline = {} }
        let nextStatus = row.status as OrderStatus
        let cancelledAt: number | undefined
        if (remainingCount === 0 && row.status !== 'done') {
          nextStatus = 'cancelled'
          timeline.cancelled = at
          cancelledAt = at
        }
        const updated = await tx.order.update({
          where: { orderNo },
          data: {
            status: nextStatus,
            packFee: nextPackFee,
            totalFen: nextTotal,
            timelineJson: JSON.stringify(timeline),
            adjustmentsJson: JSON.stringify(adjustments),
            ...(cancelledAt && reason ? { cancelReason: reason } : {}),
          },
          include: withItems,
        })
        const stockUpdates = await restoreStock(tx, [{ dishId: target.dishId, qty }])
        const queues = await queueSnapshot(tx, row.bizDate)
        const queue = pending.includes(nextStatus) ? (await orderQueues(tx)).find(q => q.orderNo === orderNo) : undefined
        if (!queue && cancelledAt) queues.push({ orderNo, ahead: 0, etaMin: 0 })
        return { order: withQueue(publicOrder(updated), queue), queues, stockUpdates, cancelledAt }
      })
      if (cancelledAt) this.events.publish('order:status', { orderNo, status: 'cancelled', at: cancelledAt })
      this.events.publish('order:updated', order)
      for (const q of queues) this.events.publish('queue:updated', q)
      for (const dish of stockUpdates) this.events.publish('menu:dish_updated', dish)
      return order
    })
  }

  transferTable(orderNo: string, targetTable: string) {
    return this.serial(async () => {
      const order = await this.db.$transaction(async tx => {
        const row = await tx.order.findUnique({ where: { orderNo }, include: withItems })
        if (!row) throw new ApiError('ORDER_NOT_FOUND', '未找到订单', 404)
        if (row.status === 'done' || row.status === 'cancelled') {
          throw new ApiError('INVALID_TRANSITION', '已结束订单无法换桌', 409)
        }
        check(row.dineType === 'dine_in', '仅堂食订单支持换桌', 'INVALID_TRANSFER')
        check(row.table !== targetTable, '目标桌号与当前桌号相同', 'INVALID_TRANSFER')
        const dest = await tx.diningTable.findUnique({ where: { id: targetTable } })
        check(dest?.enabled, '目标桌号不存在或已停用', 'INVALID_TABLE')
        const at = Date.now()
        const adjustments = parseAdjustments(row.adjustmentsJson)
        adjustments.push({ type: 'transfer_table', at, detail: `换桌：${row.table} 桌 → ${targetTable} 桌` })
        const updated = await tx.order.update({
          where: { orderNo },
          data: { table: targetTable, adjustmentsJson: JSON.stringify(adjustments) },
          include: withItems,
        })
        const queue = pending.includes(row.status) ? (await orderQueues(tx)).find(q => q.orderNo === orderNo) : undefined
        return withQueue(publicOrder(updated), queue)
      })
      this.events.publish('order:updated', order)
      return order
    })
  }

  call(input: Omit<SocketPayloads['staff:call'], 'at'>) {
    return this.serial(async () => {
      const call = await this.db.$transaction(async tx => {
        const { table, orderNo } = input
        if (orderNo) {
          const order = await tx.order.findUnique({ where: { orderNo }, select: { table: true } })
          check(order?.table === table, '请核对订单和桌号')
        } else {
          check(table === 'takeaway' || (await tx.diningTable.findUnique({ where: { id: table } }))?.enabled, '请核对桌号')
        }
        const at = Date.now()
        const targets: Prisma.StaffCallLogWhereInput[] = [{ table }]
        if (orderNo) targets.push({ orderNo })
        const recent = await tx.staffCallLog.findFirst({ where: { at: { gt: at - 60000 }, OR: targets } })
        if (recent) throw new ApiError('CALL_COOLDOWN', '已通知店员，请稍候', 429)
        await tx.staffCallLog.create({ data: { ...input, at } })
        return { ...input, at }
      })
      this.events.publish('staff:call', call)
      this.notifications.staff(call)
    })
  }
}
