import { createHash } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { ApiError, check } from '../../infra/errors.js'
import { quote, sum } from '../../shared/price.js'
import type { CartItem, ConflictItem, Dish, Order, OrderAdjustment, SubmitResult } from '../../shared/types.js'
import { publicDish } from '../menu/mapping.js'

const fen = z.int32().nonnegative()
export const orderNumber = z.string().regex(/^\d{8}-\d{3}$/)
const cartItem = z.strictObject({ dishId: z.int32().positive(), name: z.string().max(120), specKey: z.string().max(4096),
  qty: z.int32().min(1).max(99), price: fen, remark: z.string().max(30), unit: z.string().max(120), ai: z.boolean().default(false) })
const bodySchema = z.strictObject({ table: z.string().trim().max(120), dineType: z.enum(['dine_in', 'takeaway']),
  items: z.array(cartItem), packFee: fen, remark: z.string().max(50), people: z.int32().positive().optional(),
  parentNo: orderNumber.optional() })

export const withItems = { items: { orderBy: { id: 'asc' } } } as const
type Row = Prisma.OrderGetPayload<{ include: typeof withItems }>
function safeJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback
  try { return JSON.parse(raw) as T } catch { return fallback }
}

export function publicOrder(row: Row): Order {
  const { orderNo, pickupNo, idempotencyKey, table, packFee, totalFen, remark } = row
  const adjustments = safeJson<OrderAdjustment[] | undefined>(row.adjustmentsJson, undefined)
  return {
    orderNo, pickupNo, idempotencyKey, table, packFee, totalFen, remark,
    createdAt: Number(row.createdAt),
    timeline: safeJson(row.timelineJson, {}),
    status: row.status as Order['status'],
    people: row.people ?? undefined,
    parentNo: row.parentNo ?? undefined,
    dineType: row.dineType as Order['dineType'],
    ...(row.remindCount > 0 ? { remindCount: row.remindCount } : {}),
    ...(row.lastRemindAt ? { lastRemindAt: Number(row.lastRemindAt) } : {}),
    ...(adjustments?.length ? { adjustments } : {}),
    items: row.items.map(({ orderNo: _orderNo, id: _id, refundedQty, ...item }) =>
      refundedQty > 0 ? { ...item, refundedQty } : item),
  }
}

const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' })
export const bizDay = (at: number) => date.format(at).replaceAll('-', '')

export function parseSubmission(key: unknown, body: unknown) {
  const idempotencyKey = z.string().trim().min(1).max(256).parse(key)
  // 严格结构按固定字段顺序生成请求摘要，保留前端的明细顺序。
  const input = bodySchema.parse(body)
  const requestHash = createHash('sha256').update(JSON.stringify(input)).digest('hex')
  return { idempotencyKey, input, requestHash }
}

export async function checkout(tx: Prisma.TransactionClient, submission: ReturnType<typeof parseSubmission>):
  Promise<{ result: SubmitResult; created?: boolean; stockUpdates?: Dish[] }> {
  const { idempotencyKey, input, requestHash } = submission
  const existing = await tx.order.findUnique({ where: { idempotencyKey }, include: withItems })
  if (existing) {
    if (existing.requestHash !== requestHash) throw new ApiError('IDEMPOTENCY_CONFLICT', '重复的下单请求内容不一致', 409)
    // 重试只重放首次提交的快照，当前制作进度由订单查询和状态事件同步。
    const order = publicOrder(existing)
    order.status = 'submitted'
    order.timeline = { submitted: order.createdAt }
    return { result: { status: 201, order } }
  }
  const store = await tx.storeConfig.findUniqueOrThrow({ where: { id: 1 } })
  if (!store.open) return { result: { status: 403, code: 'STORE_CLOSED' } }
  check(input.items.length, '请先选择菜品', 'EMPTY_ORDER')
  check(input.items.reduce((n, i) => n + i.qty, 0) <= (store.maxItems ?? 99), '超出单笔份数上限', 'ORDER_LIMIT')
  if (input.dineType === 'dine_in') {
    const table = await tx.diningTable.findUnique({ where: { id: input.table } })
    check(table?.enabled, '桌号不存在或已停用', 'INVALID_TABLE')
  }
  const createdAt = Date.now(), bizDate = bizDay(createdAt)
  if (input.parentNo) {
    const parent = await tx.order.findUnique({ where: { orderNo: input.parentNo } })
    check(parent && parent.status !== 'cancelled' && parent.table === input.table && parent.bizDate === bizDate,
      '关联主单无效或已取消', 'INVALID_PARENT')
  }
  const rows = await tx.dish.findMany({ where: { id: { in: input.items.map(i => i.dishId) }, visible: true,
    category: { visible: true } }, include: { category: { select: { name: true } } } })
  const dishes = new Map(rows.map(d => [d.id, publicDish(d)]))
  const requestedByDish = new Map<number, number>()
  for (const item of input.items) {
    requestedByDish.set(item.dishId, (requestedByDish.get(item.dishId) ?? 0) + item.qty)
  }
  const items: CartItem[] = [], sold: ConflictItem[] = [], changed: ConflictItem[] = []
  for (const item of input.items) {
    const dish = dishes.get(item.dishId)
    const insufficient = dish && dish.stock !== null && dish.stock !== undefined &&
      (requestedByDish.get(item.dishId) ?? 0) > dish.stock
    const line = insufficient ? undefined : quote(dish, item.specKey, item.qty, item.remark, item.ai)
    if (!line) {
      sold.push({ ...item, oldPrice: item.price, newPrice: 0 })
      continue
    }
    if (line.price !== item.price) changed.push({ ...line, oldPrice: item.price, newPrice: line.price })
    items.push(line)
  }
  const packFee = input.dineType === 'takeaway' && items.length ? store.packFee : 0
  const totalFen = sum(items) + packFee
  if (sold.length) return { result: { status: 409, code: 'SOLD_OUT', items: sold, totalFen, packFee } }
  if (packFee !== input.packFee) changed.push({ dishId: 0, name: '打包费', qty: 1, specKey: 'default', unit: '份',
    remark: '', price: packFee, oldPrice: input.packFee, newPrice: packFee })
  if (changed.length) return { result: { status: 409, code: 'PRICE_CHANGED', items: changed, totalFen, packFee } }
  check(totalFen <= 2147483647, '订单金额超出范围')
  const { lastSeq } = await tx.dailyCounter.upsert({ where: { bizDate }, create: { bizDate, lastSeq: 1 },
    update: { lastSeq: { increment: 1 } } })
  if (lastSeq > 999) throw new ApiError('DAILY_LIMIT', '今日取餐号已用完，请联系店员', 503)
  const pickupNo = String(lastSeq).padStart(3, '0')
  const row = await tx.order.create({ data: { ...input, items: { create: items }, packFee, totalFen,
    orderNo: bizDate + '-' + pickupNo, pickupNo, bizDate, createdAt, status: 'submitted',
    timelineJson: JSON.stringify({ submitted: createdAt }), requestHash, idempotencyKey }, include: withItems })
  const stockUpdates: Dish[] = []
  for (const [dishId, qty] of requestedByDish) {
    const dish = dishes.get(dishId)
    if (!dish || dish.stock === null || dish.stock === undefined) continue
    const remaining = Math.max(0, dish.stock - qty)
    const updatedDish = await tx.dish.update({
      where: { id: dishId },
      data: { stock: remaining, ...(remaining === 0 ? { soldOut: true } : {}) },
      include: { category: { select: { name: true } } },
    })
    stockUpdates.push(publicDish(updatedDish))
  }
  if (stockUpdates.length) await tx.storeConfig.update({ where: { id: 1 }, data: { menuVersion: { increment: 1 } } })
  return { result: { status: 201, order: publicOrder(row) }, created: true, stockUpdates }
}
