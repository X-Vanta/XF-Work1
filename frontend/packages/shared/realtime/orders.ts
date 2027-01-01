import type { OrderRequest, Menu, Order, SubmitResult, ConflictItem } from '../types'
import { quote, sum } from '../utils/price'
export const day = (time = Date.now()) => {
  const d = new Date(time)
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('')
}
export const visibleDishes = (menu: Menu) =>
  menu.dishes.filter((d) => d.visible && menu.categories.some((c) => c.visible && c.id === d.categoryId))
export function validateOrder(
  input: OrderRequest,
  menu: Menu,
  orders: Order[],
  idempotencyKey: string,
  at = Date.now(),
): SubmitResult {
  const existing = orders.find((o) => o.idempotencyKey === idempotencyKey)
  if (existing) return { status: 201, order: existing }
  if (!menu.settings.open) return { status: 403, code: 'STORE_CLOSED' }
  if(input.items.reduce((sum,i)=>sum+i.qty,0)>(menu.settings.maxItems??99))throw Error('ORDER_LIMIT')
  if (!input.items.length || !idempotencyKey) throw Error('EMPTY_ORDER')
  if (input.dineType === 'dine_in' && !menu.tables.some((t) => t.id === input.table && t.enabled))
    throw Error('INVALID_TABLE')
  const dishes = visibleDishes(menu)
  const items = [],
    sold: ConflictItem[] = [],
    changed: ConflictItem[] = []
  const requested = new Map<number, number>()
  for (const item of input.items) requested.set(item.dishId, (requested.get(item.dishId) ?? 0) + item.qty)
  for (const item of input.items) {
    const d = dishes.find((x) => x.id === item.dishId)
    const line = quote(d, item.specKey, item.qty, item.remark, item.ai)
    if (!line || (d?.stock != null && requested.get(item.dishId)! > d.stock)) {
      sold.push({ ...item, oldPrice: item.price, newPrice: 0 })
      continue
    }
    if (line.price !== item.price) changed.push({ ...line, oldPrice: item.price, newPrice: line.price })
    items.push(line)
  }
  const packFee = input.dineType === 'takeaway' && items.length ? menu.settings.packFee : 0
  const totalFen = sum(items) + packFee
  if (sold.length) return { status: 409, code: 'SOLD_OUT', items: sold, totalFen, packFee }
  if (packFee !== input.packFee)
    changed.push({
      dishId: 0,
      name: '打包费',
      qty: 1,
      specKey: 'default',
      unit: '份',
      remark: '',
      price: packFee,
      oldPrice: input.packFee,
      newPrice: packFee,
    })
  if (changed.length) return { status: 409, code: 'PRICE_CHANGED', items: changed, totalFen, packFee }
  const date = day(at)
  const next =
    orders.filter((o) => day(o.createdAt) === date).reduce((n, o) => Math.max(n, Number(o.pickupNo)), 0) + 1
  const pickupNo = String(next).padStart(3, '0')
  const order: Order = {
    ...input,
    items,
    packFee,
    totalFen,
    idempotencyKey,
    pickupNo,
    orderNo: date + '-' + pickupNo,
    status: 'submitted',
    createdAt: at,
    timeline: { submitted: at },
  }
  return { status: 201, order }
}
