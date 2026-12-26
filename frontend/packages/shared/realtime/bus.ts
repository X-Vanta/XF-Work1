import type {
  SocketEvent,
  SocketPayloads,
  Envelope,
  Menu,
  Dish,
  StoreSettings,
  Order,
  OrderRequest,
  OrderStatus,
  SubmitResult,
  Queue,
  Dictionary,
  AiLogEntry,
  ChatRequest,
  StreamEvent,
} from '../types'
import { settings, tables, mockMenu, categories } from '../data/mockMenu'
import { dictionary, findWords } from '../utils/wordFilter'
import { useMock, apiBase, request, remoteChat } from './http'
import { day, validateOrder, visibleDishes } from './orders'
import { mockChat } from './mockChat'

export const uuid = () =>
  crypto.randomUUID?.() ??
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) =>
    ((crypto.getRandomValues(new Uint8Array(1))[0] & (c === 'x' ? 15 : 3)) | (c === 'x' ? 0 : 8)).toString(
      16,
    ),
  )
const prefix = 'xiangkou:'
function write(key: string, value: unknown) {
  localStorage.setItem(prefix + key, JSON.stringify(value))
}
function read<T>(key: string, initial: T): T {
  const data = localStorage.getItem(prefix + key)
  if (data) return JSON.parse(data)
  write(key, initial)
  return initial
}
const current = () => {
  const menu=read<Menu>('menu', { settings, tables, dishes: mockMenu, categories, version: 1 })
  if(menu.settings.automatic&&menu.settings.periods?.length){
    const now=new Date(),time=String(now.getHours()).padStart(2,'0')+':'+String(now.getMinutes()).padStart(2,'0')
    const open=menu.settings.periods.some(p=>p.start<=time&&time<p.end)
    if(open!==menu.settings.open){menu.settings.open=open;write('menu',menu);publish({event:'store:status',data:menu.settings})}
  }
  return menu
}
const orders = () => read<Order[]>('orders', [])
const logs = () => read<AiLogEntry[]>('logs', [])
let remoteWords=dictionary
const words = () => (useMock ? read('words', dictionary) : remoteWords)
const listeners = new Set<(e: Envelope) => void>()
function deliver(e: Envelope) {
  if(e.event==='words:updated')remoteWords=e.data
  listeners.forEach((fn) => fn(e))
}
const channel =
  useMock && typeof window !== 'undefined' && 'BroadcastChannel' in window
    ? new BroadcastChannel('xiangkou_realtime')
    : null
if (channel) channel.onmessage = (e: MessageEvent<Envelope>) => deliver(e.data)
else if (useMock && typeof window !== 'undefined')
  window.addEventListener('storage', (e) => {
    if (e.key === prefix + 'event' && e.newValue) deliver(JSON.parse(e.newValue))
  })
function publish(e: Envelope) {
  if (channel) channel.postMessage(JSON.parse(JSON.stringify(e)))
  else write('event', { ...e, nonce: uuid() })
  deliver(e)
}
let socket: import('socket.io-client').Socket | undefined
if (!useMock) {
  void import('socket.io-client').then(({ io }) => {
    socket = io(new URL(apiBase, location.href).origin)
    socket.onAny((event: SocketEvent, data: SocketPayloads[SocketEvent]) =>
      deliver({ event, data } as Envelope),
    )
    socket.on('connect', () => deliver({ event: 'connection', data: { online: true } }))
    socket.on('disconnect', () => deliver({ event: 'connection', data: { online: false } }))
    socket.on('connect_error', () => deliver({ event: 'connection', data: { online: false } }))
  })
}
function on<K extends SocketEvent>(event: K, fn: (p: SocketPayloads[K]) => void) {
  const handler = (e: Envelope) => {
    if (event === e.event) fn(e.data as SocketPayloads[K])
  }
  listeners.add(handler)
  return () => {
    listeners.delete(handler)
  }
}
function locked<T>(task: () => T): Promise<T> {
  return navigator.locks ? navigator.locks.request(prefix + 'orders', task) : Promise.resolve(task())
}
function registerKds() {
  if (!useMock) return () => {}
  const key = prefix + 'kds:' + uuid()
  const beat = () => localStorage.setItem(key, String(Date.now() + 6500))
  beat()
  const timer = setInterval(beat, 2000)
  function leave() {
    clearInterval(timer)
    localStorage.removeItem(key)
    window.removeEventListener('pagehide', leave)
  }
  window.addEventListener('pagehide', leave)
  return leave
}
function onlineKds() {
  return Object.keys(localStorage).some(
    (k) => k.startsWith(prefix + 'kds:') && Number(localStorage.getItem(k)) > Date.now(),
  )
}
function queue(orderNo: string, list = orders()): Queue {
  const target = list.find((o) => o.orderNo === orderNo)
  const ahead = list.filter(
    (o) =>
      target &&
      o.orderNo !== orderNo &&
      o.createdAt <= target.createdAt &&
      ['received', 'cooking', 'submitted'].includes(o.status) &&
      day(o.createdAt) === day(target.createdAt),
  ).length
  const s = current().settings
  return {orderNo,ahead,etaMin:s.stoves && s.cookMinutes ? Math.ceil(ahead/s.stoves)*s.cookMinutes:s.baseMinutes+s.minutesPerOrder*ahead}
}
function notifyQueue(list: Order[]) {
  for (const o of list)
    if (['submitted', 'received', 'cooking'].includes(o.status))
      publish({ event: 'queue:updated', data: queue(o.orderNo, list) })
}
async function setStatus(orderNo: string, status: OrderStatus,ackOnly=false) {
  if (!useMock)
    return request<void>('/orders/' + orderNo + (ackOnly ? '/ack' : '/status'), { status })
  return locked(() => {
    const list = orders(),
      order = list.find((o) => o.orderNo === orderNo)
    if (
      !order ||
      order.status === status ||
      order.status === 'cancelled' ||
      (ackOnly && order.status !== 'submitted') || (status==='cancelled'&&['ready','done'].includes(order.status))
    )
      return
    const at = Date.now()
    const stages:OrderStatus[]=['submitted','received','cooking','ready','done']
    if(status!=='cancelled'){
      for(const later of stages.slice(stages.indexOf(status)+1))delete order.timeline[later]
    }
    if(status!=='received'||!order.timeline.received)order.timeline[status]=at
    order.status = status
    write('orders', list)
    if (status === 'received') publish({ event: 'order:ack', data: { orderNo, at } })
    publish({ event: 'order:status', data: { orderNo, status, at } })
    notifyQueue(list)
  })
}
if(useMock&&typeof window!=='undefined')setInterval(()=>{current()},15000)
const scheduled = new Set<string>()
function scheduleAck(order: Order) {
  const no = order.orderNo
  if (order.status !== 'submitted' || scheduled.has(no) || onlineKds()) return
  scheduled.add(no)
  setTimeout(
    () => {
      scheduled.delete(no)
      if (!onlineKds()) void setStatus(no, 'received',true)
    },
    Math.max(0, order.createdAt + 2000 - Date.now()),
  )
}
async function submitOrder(data: OrderRequest, key: string): Promise<SubmitResult> {
  if (!useMock)
    return request<SubmitResult>('/orders', data, { headers: { 'Idempotency-Key': key } }, [409, 403])
  return locked(() => {
    const list = orders()
    const result = validateOrder(data, current(), list, key)
    if (result.status === 201 && !list.some((o) => o.idempotencyKey === key)) {
      const order = result.order
      list.unshift(order)
      write('orders', list)
      publish({ event: 'order:new', data: order })
      notifyQueue(list)
      scheduleAck(order)
    }
    return result
  })
}
async function updateDish(id: number, patch: Partial<Dish>) {
  if (!useMock) return request<Dish>('/dishes/' + id, patch, { method: 'PATCH' })
  const menu = current(),
    dish = menu.dishes.find((d) => d.id === id)
  if (!dish) throw Error('DISH_NOT_FOUND')
  if (patch.price !== undefined && (!Number.isSafeInteger(patch.price) || patch.price < 0))
    throw Error('INVALID_PRICE')
  Object.assign(dish, patch, { id })
  if (findWords(dish.name + ' ' + dish.description + ' ' + dish.elderDescription, words()).length)
    throw Error('WORD_BLOCKED')
  menu.version++
  write('menu', menu)
  publish({ event: 'menu:dish_updated', data: dish })
  return dish
}
async function updateSettings(patch: Partial<StoreSettings>) {
  if (!useMock) return request<StoreSettings>('/settings', patch, { method: 'PATCH' })
  const menu = current()
  if (patch.packFee !== undefined && (!Number.isSafeInteger(patch.packFee) || patch.packFee < 0))
    throw Error('INVALID_FEE')
  Object.assign(menu.settings, patch)
  if (findWords(menu.settings.notice, words()).length) throw Error('WORD_BLOCKED')
  menu.version++
  write('menu', menu)
  publish({ event: 'store:status', data: menu.settings })
  return menu.settings
}
function saveLog(log: AiLogEntry) {
  const redacted = JSON.parse(
    JSON.stringify(log, (_key, value: unknown) =>
      /authorization|api.?key|password|secret/i.test(_key)?'****':typeof value==='string'?value.replace(/1\d{10}|Bearer\s+\S+|sk-[\w-]+/gi,'***'):value,
    ),
  ) as AiLogEntry
  write('logs', [redacted, ...logs()].slice(0, 200))
  publish({ event: 'ai:log', data: redacted })
}
export const bus = {
  on,
  reconnect() {
    if (useMock || !socket) return
    socket.disconnect()
    socket.connect()
  },
  registerKds,
  submitOrder,
  updateDish,
  updateSettings,
  setStatus,
  async adminOrderStatus(orderNo: string, status: 'cooking' | 'ready' | 'done') {
    if (!useMock) return request<Order>('/admin/orders/' + orderNo + '/status', { status })
    await setStatus(orderNo, status)
    const found = orders().find((o) => o.orderNo === orderNo)
    if (!found) throw Error('订单不存在')
    publish({ event: 'order:updated', data: found })
    return found
  },
  async adminCancelOrder(orderNo: string, reason?: string) {
    if (!useMock) return request<Order>('/admin/orders/' + orderNo + '/cancel', reason ? { reason } : {})
    return locked(() => {
      const list = orders(), order = list.find((o) => o.orderNo === orderNo)
      if (!order) throw Error('订单不存在')
      if (order.status === 'done' || order.status === 'cancelled') throw Error('当前状态不可取消')
      const at = Date.now()
      order.status = 'cancelled'
      order.timeline.cancelled = at
      write('orders', list)
      publish({ event: 'order:status', data: { orderNo, status: 'cancelled', at } })
      publish({ event: 'order:updated', data: order })
      notifyQueue(list)
      return order
    })
  },
  async getOrder(orderNo: string) {
    if (!useMock) return request<Order>('/orders/' + orderNo)
    const list = orders(), found = list.find((o) => o.orderNo === orderNo)
    if (!found) throw Error('订单不存在')
    const q = ['ready', 'done', 'cancelled'].includes(found.status) ? { ahead: 0, etaMin: 0 } : queue(orderNo, list)
    return { ...found, aheadCount: q.ahead, estimatedMinutes: q.etaMin }
  },
  ack: (no: string) => setStatus(no, 'received',true),
  recordDemoLog:saveLog,
  pinChanged:()=>publish({event:'kds:pin',data:{revision:Date.now()}}),
  getMenu: async () => (useMock ? current() : request<Menu>('/menu')),
  async saveMenu(menu: Menu) {
    if (!useMock) return request<void>('/menu', menu, { method: 'PUT' })
    for (const dish of menu.dishes) {
      if (
        !Number.isSafeInteger(dish.price) ||
        dish.price < 0 ||
        dish.specs.some((g) => g.options.some((o) => !Number.isSafeInteger(o.extraFen) || o.extraFen < 0))
      )
        throw Error('INVALID_PRICE')
      if (
        findWords([dish.name, dish.description, dish.elderDescription, ...dish.tags].join(' '), words())
          .length
      )
        throw Error('WORD_BLOCKED')
    }
    const version = current().version + 1
    write('menu', { ...menu, version })
    publish({ event: 'menu:reload', data: { version } })
  },
  async getOrders(ids?: string[]) {
    if (!useMock)
      return request<Order[]>('/orders' + (ids ? '?ids=' + encodeURIComponent(ids.join(',')) : ''))
    const list = orders().filter((o) => !ids || ids.includes(o.orderNo))
    list.forEach(scheduleAck)
    return list
  },
  async getHotDishes() {
    if (!useMock) return request<Record<number, number>>('/menu/hot')
    const counts: Record<number, number> = {}
    for (const order of orders()) {
      if (order.status === 'cancelled' || day(order.createdAt) !== day()) continue
      for (const item of order.items) counts[item.dishId] = (counts[item.dishId] ?? 0) + item.qty
    }
    return counts
  },
  getQueue: async (no: string) => (useMock ? queue(no) : request<Queue>('/orders/' + no + '/queue')),
  async callStaff(table: string, orderNo?: string) {
    if (!useMock) return request<void>('/staff/call', { table, orderNo })
    publish({ event: 'staff:call', data: { table, orderNo, at: Date.now() } })
  },
  getLogs: async () => (useMock ? logs() : request<AiLogEntry[]>('/ai/logs')),
  words,
  async getWords(){
    if(!useMock)remoteWords=await request<Dictionary>('/words')
    return words()
  },
  async saveWords(dict: Dictionary) {
    if(!useMock){await request<void>('/words',dict,{method:'PUT'});remoteWords=dict;return}
    const saved={rules:[...dictionary.rules.map(r=>({...r,disabled:dict.rules.find(x=>x.word===r.word)?.disabled??false})),...dict.rules.filter(r=>!r.builtin)],whitelist:dict.whitelist}
    write('words', saved)
    publish({event:'words:updated',data:saved})
  },
  chat: (input: ChatRequest, signal: AbortSignal): AsyncGenerator<StreamEvent> =>
    useMock ? mockChat(input, visibleDishes(current()), words(), saveLog, signal,current().settings.recommendationLimit) : remoteChat(input, signal),
  async syncCart(sessionId: string, cart: ChatRequest['cart']) {
    if (!useMock) await request('/ai/cart', { sessionId, cart })
  },
}
