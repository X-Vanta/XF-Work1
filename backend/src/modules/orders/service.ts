import type { PrismaClient, Prisma } from '@prisma/client'
import type { Order, OrderStatus, SocketPayloads } from '../../shared/types.js'
import type { RealtimeBridge } from '../../infra/realtimeBridge.js'
import { ApiError, check } from '../../infra/errors.js'
import type { Notifications } from '../notifications/index.js'
import { checkout, parseSubmission, publicOrder, withItems } from './checkout.js'
import { orderQueues, pending, queueFor, queueSnapshot, withQueue } from './queue.js'

export const stages = ['submitted', 'received', 'cooking', 'ready', 'done'] as const
const transitions: Record<OrderStatus, OrderStatus[]> = {
  submitted: ['received', 'cancelled'], received: ['cooking', 'cancelled'], cooking: ['ready', 'received', 'cancelled'],
  ready: ['done', 'cooking'], done: ['ready'], cancelled: [],
}
export const readyWait = 30 * 60_000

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
      const { result, created, queues } = await this.db.$transaction(async tx => {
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
        this.notifications.newOrder(result.order)
      }
      return result
    })
  }

  ack(orderNo: string) { return this.move(orderNo, 'received', 'ack') }
  status(orderNo: string, status: OrderStatus) { return this.move(orderNo, status, 'manual') }
  completeReady(orderNo: string, now: number) { return this.move(orderNo, 'done', 'automatic', now) }

  intervene(orderNo: string, status: 'cooking' | 'ready' | 'done' | 'cancelled') {
    return this.serial(async () => {
      const { order, queues, at } = await this.db.$transaction(async tx => {
        const row = await tx.order.findUnique({ where: { orderNo }, include: withItems })
        if (!row) throw new ApiError('ORDER_NOT_FOUND', '未找到订单', 404)
        const current = publicOrder(row)
        const { timeline } = current
        if (current.status === 'done' || current.status === 'cancelled') {
          throw new ApiError('INVALID_TRANSITION', '订单已结束，无法修改', 409)
        }
        if (current.status === status) {
          const queue = status === 'cooking' ? (await orderQueues(tx)).find(item => item.orderNo === orderNo) : undefined
          return { order: withQueue(current, queue) }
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
        await tx.order.update({ where: { orderNo }, data: { status, timelineJson: JSON.stringify(timeline) } })
        const queues = await queueSnapshot(tx, row.bizDate)
        const queue = status === 'cooking' ? (await orderQueues(tx)).find(item => item.orderNo === orderNo) : undefined
        if (!queue) queues.push({ orderNo, ahead: 0, etaMin: 0 })
        return { order: withQueue({ ...current, status }, queue), queues, at }
      })
      if (queues) {
        this.events.publish('order:status', { orderNo, status, at })
        this.events.publish('order:updated', order)
        for (const queue of queues) this.events.publish('queue:updated', queue)
      }
      return order
    })
  }

  private move(orderNo: string, status: OrderStatus, source: 'ack' | 'manual' | 'automatic', now?: number) {
    return this.serial(async () => {
      const change = await this.db.$transaction(async tx => {
        const order = await tx.order.findUnique({ where: { orderNo } })
        if (!order) throw new ApiError('ORDER_NOT_FOUND', '未找到订单', 404)
        const from = order.status as OrderStatus
        if (source === 'ack' && from !== 'submitted') return
        const timeline: Order['timeline'] = JSON.parse(order.timelineJson)
        const at = now ?? Date.now()
        if (source === 'automatic' && (from !== 'ready' || timeline.ready === undefined || at - timeline.ready < readyWait)) return
        if (from === status && from !== 'cancelled') return
        if (!transitions[from].includes(status)) throw new ApiError('INVALID_TRANSITION', '当前订单状态不允许此操作', 409)
        if (status !== 'cancelled') {
          for (const later of stages.slice(stages.indexOf(status) + 1)) delete timeline[later]
        }
        if (status !== 'received' || timeline.received === undefined) timeline[status] = at
        await tx.order.update({ where: { orderNo }, data: { status, timelineJson: JSON.stringify(timeline) } })
        const queues = await queueSnapshot(tx, order.bizDate)
        if (!pending.includes(status)) queues.push(await queueFor(tx, orderNo))
        return { at, queues, ack: from === 'submitted' && status === 'received' }
      })
      if (!change) return
      if (change.ack) this.events.publish('order:ack', { orderNo, at: change.at })
      this.events.publish('order:status', { orderNo, status, at: change.at })
      for (const q of change.queues) this.events.publish('queue:updated', q)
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
