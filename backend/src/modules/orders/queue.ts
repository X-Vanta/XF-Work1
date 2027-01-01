import type { Prisma, StoreConfig } from '@prisma/client'
import type { Order, Queue } from '../../shared/types.js'
import { ApiError } from '../../infra/errors.js'

export const pending = ['submitted', 'received', 'cooking']
export const active = [...pending, 'ready']
export function estimate(orderNo: string, ahead: number, store: StoreConfig) {
  const etaMin = store.stoves && store.cookMinutes ? Math.ceil(ahead / store.stoves) * store.cookMinutes
    : store.baseMinutes + store.minutesPerOrder * ahead
  return { orderNo, ahead, etaMin }
}

export function withQueue(order: Order, queue?: Queue): Order {
  return { ...order, aheadCount: queue?.ahead ?? 0, estimatedMinutes: queue ? Math.max(1, queue.etaMin) : 0 }
}

export async function queueFor(tx: Prisma.TransactionClient, orderNo: string) {
  const target = await tx.order.findUnique({ where: { orderNo } })
  if (!target) throw new ApiError('ORDER_NOT_FOUND', '未找到订单', 404)
  const ahead = await tx.order.count({ where: { orderNo: { not: orderNo }, bizDate: target.bizDate,
    createdAt: { lte: target.createdAt }, status: { in: pending } } })
  return estimate(orderNo, ahead, await tx.storeConfig.findUniqueOrThrow({ where: { id: 1 } }))
}

export async function orderQueues(tx: Prisma.TransactionClient) {
  const list = await tx.order.findMany({ where: { status: { in: pending } },
    orderBy: [{ createdAt: 'asc' }, { orderNo: 'asc' }], select: { orderNo: true } })
  if (!list.length) return []
  const store = await tx.storeConfig.findUniqueOrThrow({ where: { id: 1 } })
  return list.map((row, index) => estimate(row.orderNo, index, store))
}

export async function queueSnapshot(tx: Prisma.TransactionClient, bizDate: string) {
  const list = await tx.order.findMany({ where: { bizDate, status: { in: pending } }, orderBy: { createdAt: 'asc' },
    select: { orderNo: true, createdAt: true } })
  if (!list.length) return []
  const store = await tx.storeConfig.findUniqueOrThrow({ where: { id: 1 } })
  let end = 0
  return list.map(row => {
    while (end < list.length && list[end].createdAt <= row.createdAt) end++
    return estimate(row.orderNo, end - 1, store)
  })
}
