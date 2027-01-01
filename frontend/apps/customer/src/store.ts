import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import {
  bus,
  useMock,
  quote,
  sum,
  day,
  uuid,
  visibleDishes,
  lineKey,
  speak,
  setVoicePrefs,
  type Menu,
  type CartItem,
  type CartPatch,
  type DineType,
  type Dish,
  type ChatRequest,
  type KitchenPulse,
  type Order,
} from '@xiangkou/shared'
import { tr, elder, toast, ask } from './feedback'
import { launchFly } from './fly'
import { FOOD_PREFS, loadPrefs, savePrefs, type FoodPref } from './prefs'
import { settings } from '@xiangkou/shared/data/mockMenu'

const ttl = 7200000
const cartKey = (id: string) => 'cart_' + id
function loadCart(table: string): CartItem[] {
  if (!table) return []
  try {
    const item = JSON.parse(localStorage.getItem(cartKey(table)) ?? 'null') as {
      at: number
      items: CartItem[]
    } | null
    if (item && Array.isArray(item.items) && Date.now() - item.at < ttl) return item.items
  } catch {
    localStorage.removeItem(cartKey(table))
  }
  return []
}
export function todayIds(): string[] {
  if (localStorage.ordersDay !== day()) {
    localStorage.orders = '[]'
    localStorage.ordersDay = day()
  }
  const raw = localStorage.getItem('orders')
  if (!raw) return []
  try {
    const ids: unknown = JSON.parse(raw)
    if (Array.isArray(ids)) return ids.filter((id: unknown): id is string => typeof id === 'string')
  } catch {
    localStorage.removeItem('orders')
  }
  return []
}
export function resetChat() {
  sessionStorage.removeItem('ctx_' + sessionStorage.chatId)
  sessionStorage.removeItem('chatId')
  sessionStorage.removeItem('chat')
}
export const useShop = defineStore('shop', () => {
  const table = ref<string>(sessionStorage.table || '')
  const dineType = ref<DineType>(sessionStorage.dineType || 'dine_in')
  const menu = ref<Menu>({ dishes: [], categories: [], settings: { ...settings }, tables: [], version: 0 })
  const shop = computed(() => menu.value.settings)
  watch(shop, setVoicePrefs, { deep: true, immediate: true })
  const dishes = computed(() => visibleDishes(menu.value))
  const groups = computed(() =>
    menu.value.categories.filter((c) => c.visible).sort((a, b) => a.sort - b.sort),
  )
  const label = computed(() =>
    dineType.value === 'takeaway' ? tr('welcome.takeaway') : tr('ui.table', { table: table.value }),
  )
  const dish = (id: number) => dishes.value.find((d) => d.id === id)
  const cart = ref<CartItem[]>(loadCart(table.value))
  const orders = ref<Order[]>([])
  const activeOrders = computed(() => orders.value.filter((o) => !['done', 'cancelled'].includes(o.status)))
  // 全局忌口偏好（菜单页快筛与 AI 问小馆共用同一状态）
  const prefs = ref<FoodPref[]>(loadPrefs())
  function togglePref(value: FoodPref) {
    prefs.value = prefs.value.includes(value)
      ? prefs.value.filter((entry) => entry !== value)
      : FOOD_PREFS.filter((entry) => prefs.value.includes(entry) || entry === value)
    savePrefs(prefs.value)
  }
  function clearPrefs() {
    prefs.value = []
    savePrefs([])
  }
  // 灶台脉搏与当日销量：只读、失败静默，绝不打断点餐
  const pulse = ref<KitchenPulse>(),
    hot = ref<Record<number, number>>({})
  let pulseAt = 0,
    pulseBusy = false,
    pulseTimer = 0,
    hotAt = 0
  function schedulePulse() {
    clearTimeout(pulseTimer)
    pulseTimer = window.setTimeout(() => void pullPulse(), 10000)
  }
  async function pullPulse(force = false) {
    if (pulseBusy || document.hidden) return
    if (!force && Date.now() - pulseAt < 20000) {
      schedulePulse()
      return
    }
    pulseBusy = true
    try {
      pulse.value = await bus.getKitchenPulse()
      pulseAt = Date.now()
    } catch {
      /* 保留上一次的值 */
    } finally {
      pulseBusy = false
    }
  }
  async function pullHot(force = false) {
    if (!force && Date.now() - hotAt < 60000) return
    try {
      hot.value = await bus.getHotDishes()
      hotAt = Date.now()
    } catch {
      /* 没有销量时按「今日现做」展示 */
    }
  }
  const today = computed(() =>
    dishes.value
      .filter((d) => !d.soldOut && d.image)
      .slice()
      .sort(
        (a, b) =>
          (hot.value[b.id] ?? 0) - (hot.value[a.id] ?? 0) ||
          Number(b.tags.includes(tr('menu.tagRecommend'))) - Number(a.tags.includes(tr('menu.tagRecommend'))) ||
          a.sort - b.sort,
      )
      .slice(0, 6),
  )
  const loading = ref(false),
    error = ref(false),
    offline = ref(!navigator.onLine),
    connected = ref(true)
  const invalid = (i: CartItem) => !quote(dish(i.dishId), i.specKey)
  const unavailable = computed(() => cart.value.filter(invalid))
  const valid = computed(() => cart.value.filter((i) => !invalid(i)))
  const total = computed(() => sum(valid.value))
  const count = computed(() => cart.value.reduce((a, i) => a + i.qty, 0))
  const fee = computed(() => (valid.value.length && dineType.value === 'takeaway' ? shop.value.packFee : 0))
  const old = ref<Record<string, number>>({})
  const removed = ref('')
  const online = computed(() => !offline.value && connected.value)
  const menuPath = computed(() => (elder.value ? '/elder' : '/menu'))
  const checkoutPath = computed(() => (elder.value ? '/elder/confirm' : '/checkout'))
  const qty = (id: number) => cart.value.filter((i) => i.dishId === id).reduce((a, i) => a + i.qty, 0)
  const line = (item: CartItem) => cart.value.find((i) => lineKey(i) === lineKey(item))
  const rows = (id: number) => cart.value.filter((i) => i.dishId === id)
  function modify(item: CartItem, change: number) {
    if(change>0 && count.value+change>(shop.value.maxItems??99)){toast('单笔上限为 '+(shop.value.maxItems??99)+' 份');return 0}
    const stock = dish(item.dishId)?.stock
    if (change > 0 && stock != null && qty(item.dishId) + change > stock) {
      toast(item.name + '余 ' + stock + ' 份，请调整数量')
      return 0
    }
    const current = line(item)
    const before = current?.qty ?? 0
    const after = Math.min(99, Math.max(0, before + change))
    if (change > 0 && (!shop.value.open || invalid(item))) return 0
    if (before + change > 99) toast(tr('common.max99'))
    if (!after) cart.value = cart.value.filter((i) => lineKey(i) !== lineKey(item))
    else if (current) {
      current.qty = after
      if (item.ai) current.ai = true
    } else cart.value.push({ ...item, qty: after })
    if (after > before) {
      navigator.vibrate?.(10)
      launchFly()
    }
    return after - before
  }
  async function adjust(d: Dish, n: number) {
    const item = rows(d.id).at(-1) ?? quote(d)
    if (!item) return
    if (elder.value && n < 0 && item.qty === 1 && !(await confirmRemove(item))) return
    modify(item, n)
  }
  const confirmRemove = (i: CartItem) =>
    ask(tr('checkout.removeConfirm', { name: i.name }), tr('checkout.removeOk'), tr('checkout.removeKeep'))
  function patch(ops: CartPatch[]) {
    const changes: CartItem[] = []
    for (const op of ops) {
      const item =
        op.op === 'add'
          ? quote(dish(op.dishId), op.specKey, op.qty, op.remark, true)
          : rows(op.dishId).find(
              (i) =>
                (!op.specKey || op.specKey === 'default' || op.specKey === i.specKey) &&
                (op.remark === undefined || op.remark === i.remark),
            )
      if (!item) continue
      const delta = modify(item, op.op === 'add' ? op.qty : -op.qty)
      if (delta) changes.push({ ...item, qty: delta })
    }
    return changes
  }
  function undo(changes: CartItem[]) {
    for (const i of changes) modify({ ...i, qty: Math.abs(i.qty) }, -i.qty)
    if (sessionStorage.chatId) void bus.syncCart(sessionStorage.chatId, cart.value)
  }
  function persist() {
    if (table.value)
      localStorage.setItem(cartKey(table.value), JSON.stringify({ at: Date.now(), items: cart.value }))
  }
  watch(cart, persist, { deep: true, flush: 'sync' })
  function select(id: string, type: DineType, migrate = false) {
    const key = type === 'takeaway' ? 'takeaway' : id
    if (key !== table.value) {
      if (migrate && table.value) localStorage.removeItem(cartKey(table.value))
      table.value = key
      if (!migrate) cart.value = loadCart(key)
      resetChat()
      old.value = {}
      sessionStorage.removeItem('parentNo')
    }
    dineType.value = type
    sessionStorage.table = key
    sessionStorage.dineType = type
    persist()
    reconcile()
  }
  let removalTimer = 0
  function reconcile() {
    if (!menu.value.version) return
    const remaining = new Map<number, number>()
    for (const item of cart.value) {
      const currentDish = dish(item.dishId)
      const latest = quote(currentDish, item.specKey)
      const stock = remaining.get(item.dishId) ?? currentDish?.stock
      if (stock != null && latest) {
        if (item.qty > stock) {
          item.qty = stock
          toast(item.name + '余量变动，购物车已调整')
        }
        remaining.set(item.dishId,stock - item.qty)
      }
      if (latest && latest.price !== item.price) {
        old.value[lineKey(item)] ??= item.price
        item.price = latest.price
      }
    }
    if (cart.value.some(item => !item.qty)) cart.value = cart.value.filter(item => item.qty > 0)
    if (elder.value && unavailable.value.length) {
      toast('部分菜品已售罄，购物车已调整')
      removed.value = tr('elder.autoRemoved', { name: unavailable.value.map((i) => i.name).join('、') })
      cart.value = valid.value
      if (sessionStorage.unlocked) void speak(removed.value)
      clearTimeout(removalTimer)
      removalTimer = window.setTimeout(() => (removed.value = ''), 5000)
    }
  }
  function mode(value: boolean, notify = true) {
    elder.value = value
    document.documentElement.classList.toggle('elder', value)
    localStorage.mode = value ? 'elder' : 'standard'
    if (notify) toast(tr(value ? 'common.modeElderToast' : 'common.modeStdToast'))
    reconcile()
  }
  async function refresh(silent = false) {
    if (!silent) loading.value = true
    try {
      // 页面内联脚本已提前请求菜单，命中就直接复用，省掉一次往返
      const warm = window as unknown as { __menuWarm?: Promise<Menu | null> }
      const preloaded = useMock ? undefined : warm.__menuWarm
      warm.__menuWarm = undefined
      menu.value = (preloaded ? await preloaded : null) ?? (await bus.getMenu())
      reconcile()
      error.value = false
    } catch {
      error.value = true
    } finally {
      loading.value = false
    }
  }
  async function pullOrders() {
    const ids = todayIds()
    try {
      orders.value = ids.length ? await bus.getOrders(ids) : []
    } catch {
      toast(tr('common.offline'))
    }
  }
  function complete(order: Order) {
    localStorage.orders = JSON.stringify([...new Set([order.orderNo, ...todayIds()])])
    orders.value = [order, ...orders.value.filter((o) => o.orderNo !== order.orderNo)]
    cart.value = []
    old.value = {}
    resetChat()
    sessionStorage.removeItem('parentNo')
  }
  function chatInput(message: string): ChatRequest {
    sessionStorage.chatId ??= uuid()
    return {
      sessionId: sessionStorage.chatId,
      message,
      table: table.value,
      dineType: dineType.value,
      mode: elder.value ? 'elder' : 'standard',
      cart: cart.value.map((i) => ({ ...i })),
    }
  }
  bus.on('menu:dish_updated', (v) => {
    const d = menu.value.dishes.find((x) => x.id === v.id)
    if (d) {
      Object.assign(d, v)
      reconcile()
    } else void refresh(true)
  })
  bus.on('menu:reload', () => void refresh(true))
  bus.on('store:status', (v) => Object.assign(shop.value, v))
  bus.on('order:status', (v) => {
    const o = orders.value.find((x) => x.orderNo === v.orderNo)
    if (o) {
      o.status = v.status
      o.timeline[v.status] = v.at
    }
  })
  bus.on('order:updated', (v) => {
    const o = orders.value.find((x) => x.orderNo === v.orderNo)
    if (o) {
      if (v.table && v.table !== o.table && table.value === o.table && o.dineType === 'dine_in') select(v.table,'dine_in',true)
      Object.assign(o, v)
      if (!v.items && v.adjustments?.some(entry => entry.type === 'refund_item')) void pullOrders()
      if (v.timeline) o.timeline = { ...o.timeline, ...v.timeline }
    }
  })
  bus.on('connection', (v) => (connected.value = v.online))
  window.addEventListener('online', () => (offline.value = false))
  window.addEventListener('offline', () => (offline.value = true))
  watch(online, (online) => {
    if (online) {
      void refresh(true)
      void pullOrders()
      void pullPulse(true)
    }
  })
  for (const event of ['order:new', 'order:status', 'order:updated', 'queue:updated', 'store:status'] as const)
    bus.on(event, schedulePulse)
  window.setInterval(() => void pullPulse(), 120000)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void pullPulse()
  })
  const ready = refresh()
  void ready.then(() => {
    void pullPulse(true)
    void pullHot(true)
  })
  if (todayIds().length) void pullOrders()
  return {
    table,
    dineType,
    shop,
    menu,
    groups,
    dishes,
    orders,
    activeOrders,
    prefs,
    togglePref,
    clearPrefs,
    pulse,
    hot,
    today,
    pullPulse,
    pullHot,
    cart,
    loading,
    error,
    online,
    total,
    count,
    fee,
    old,
    removed,
    menuPath,
    checkoutPath,
    label,
    ready,
    unavailable,
    invalid,
    modify,
    adjust,
    confirmRemove,
    patch,
    undo,
    select,
    mode,
    refresh,
    pullOrders,
    complete,
    chatInput,
    dish,
    qty,
    rows,
  }
})
