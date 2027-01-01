import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { buildApp } from '../app.js'
import type { LlmClient } from '../infra/llm.js'
import type { FetchImpl } from '../infra/webhook.js'
import { initialMenu } from '../shared/initialMenu.js'
import { quote, yuan } from '../shared/price.js'
import { findWords } from '../shared/wordFilter.js'
import type { Card, Menu, Order, OrderRequest, SocketEvent } from '../shared/types.js'

const root = resolve(process.env.TEMP || process.env.TMP || tmpdir())
const credentials = { username: 'v3-admin', password: randomUUID() }
const pin = '7392'
const events: [SocketEvent, unknown][] = []
const send = vi.fn<FetchImpl>(async () => Response.json({ errcode: 0 }))
const llm = { complete: vi.fn<LlmClient['complete']>(), stream: vi.fn<LlmClient['stream']>() }
let directory: string
let app: Awaited<ReturnType<typeof buildApp>>
let admin: string, kitchen: string

const noodles = quote(initialMenu[0], '大份|不辣')!
const cart: OrderRequest = { table: 'A1', dineType: 'dine_in', packFee: 0, remark: '', items: [noodles] }
const packed: OrderRequest = { ...cart, table: 'takeaway', dineType: 'takeaway', packFee: 100 }
function api(method: 'GET' | 'POST' | 'PUT' | 'PATCH', path: string, payload?: object, cookie?: string) {
  return app.inject({ method, url: '/api' + path, payload, headers: cookie ? { cookie } : {} })
}
async function login(path: string, payload: object) {
  const response = await api('POST', path, payload)
  expect(response.statusCode).toBe(200)
  return String(response.headers['set-cookie']).split(';')[0]
}
const submit = (body: OrderRequest = cart, key = randomUUID()) =>
  app.inject({ method: 'POST', url: '/api/orders', payload: body, headers: { 'idempotency-key': key } })
async function place(body: OrderRequest = cart) {
  const result = await submit(body)
  expect(result.statusCode).toBe(201)
  return result.json<{ order: Order }>().order
}
const getMenu = async () => (await api('GET', '/menu')).json<Menu>()
const dish = () => app.prisma.dish.findUniqueOrThrow({ where: { id: 1 } })
const adminOrder = (orderNo: string) => '/admin/orders/' + orderNo
const meta = async (orderNo: string) => {
  const response = await api('GET', adminOrder(orderNo) + '/meta', undefined, admin)
  expect(response.statusCode).toBe(200)
  return response.json()
}

beforeAll(async () => {
  vi.stubEnv('NODE_ENV', 'test')
  vi.stubEnv('INIT_ADMIN_USER', credentials.username)
  vi.stubEnv('INIT_ADMIN_PASS', credentials.password)
  vi.stubEnv('INIT_KDS_PIN', pin)
  vi.stubEnv('LLM_API_KEY', '')
  vi.stubEnv('LLM_BASE_URL', 'https://model.example.com')
  await mkdir(root, { recursive: true })
  directory = await mkdtemp(join(root, 'xiangkou-v3-'))
  app = await buildApp({ databaseUrl: 'file:' + join(directory, 'test.db'), uploadsDir: join(directory, 'uploads'),
    secret: randomUUID(), fetchImpl: send, llm, events: { publish: (event, data) => events.push([event, data]) } })
  await app.ready()
  await app.scheduler.stop()
  admin = await login('/admin/login', credentials)
  kitchen = await login('/kds/login', { pin })
}, 30000)

beforeEach(async () => {
  await app.notifications.drain()
  const db = app.prisma
  await db.$transaction([
    db.orderItem.deleteMany(), db.order.deleteMany(), db.dailyCounter.deleteMany(), db.notificationConfig.deleteMany(),
    db.diningTable.updateMany({ data: { enabled: true } }),
    db.storeConfig.update({ where: { id: 1 }, data: { kdsFailedAttempts: 0, kdsLockedUntil: 0 } }),
    db.dish.updateMany({ data: { soldOut: false, stock: null, visible: true } }),
    db.dish.update({ where: { id: 1 }, data: { price: initialMenu[0].price, elderDescription: initialMenu[0].elderDescription } }),
  ])
  events.length = 0
  send.mockClear()
})

afterAll(async () => {
  await app?.close()
  vi.unstubAllEnvs()
  if (directory && dirname(directory) === root && directory.startsWith(join(root, 'xiangkou-v3-'))) {
    await rm(directory, { recursive: true, force: true, maxRetries: 3 })
  }
})

it('健康检查返回 V3 版本', async () => {
  const response = await api('GET', '/health')
  expect(response.statusCode).toBe(200)
  expect(response.json()).toMatchObject({ ok: true, version: '3.0.0' })
})

it('管理员登出只吊销当前设备的 jti', async () => {
  const deviceA = await login('/admin/login', credentials)
  const access = (cookie: string) => api('GET', '/admin/ai', undefined, cookie)
  expect((await access(deviceA)).statusCode).toBe(200)
  expect((await api('POST', '/admin/logout', {}, deviceA)).statusCode).toBe(204)
  expect((await access(deviceA)).statusCode).toBe(401)
  expect((await access(admin)).statusCode).toBe(200)
})

it('KDS 连续五次口令错误锁定 60 秒，解锁后可登录并吊销会话', async () => {
  const start = Date.now()
  for (let attempt = 1; attempt <= 5; attempt++) {
    const failed = await api('POST', '/kds/login', { pin: '0000' })
    expect(failed.statusCode).toBe(401)
    expect(failed.json().code).toBe(attempt === 5 ? 'ACCOUNT_LOCKED' : 'LOGIN_FAILED')
  }
  const { kdsLockedUntil } = await app.prisma.storeConfig.findFirstOrThrow()
  expect(Number(kdsLockedUntil)).toBeGreaterThanOrEqual(start + 60000)
  expect(Number(kdsLockedUntil)).toBeLessThanOrEqual(Date.now() + 60000)
  expect((await api('POST', '/kds/login', { pin })).json().code).toBe('ACCOUNT_LOCKED')
  await app.prisma.storeConfig.update({ where: { id: 1 }, data: { kdsLockedUntil: Date.now() - 1 } })
  const session = await login('/kds/login', { pin })
  expect((await api('GET', '/orders', undefined, session)).statusCode).toBe(200)
  expect((await api('POST', '/kds/logout', {}, session)).statusCode).toBe(204)
  expect((await api('GET', '/orders', undefined, session)).statusCode).toBe(401)
  expect((await api('GET', '/orders', undefined, kitchen)).statusCode).toBe(200)
})

it('同菜跨规格合并校验，超库存时整单拒绝且不扣其他菜库存', async () => {
  await app.prisma.dish.updateMany({ where: { id: { in: [1, 2] } }, data: { stock: 1 } })
  const result = await submit({ ...cart, items: [quote(initialMenu[1])!, noodles, quote(initialMenu[0])!] })
  expect(result.statusCode).toBe(409)
  expect(result.json().code).toBe('SOLD_OUT')
  expect(await app.prisma.order.count()).toBe(0)
  expect(await app.prisma.dish.count({ where: { stock: 1 } })).toBe(2)
  expect(events).toEqual([])
})

it('并发争抢限量库存只成交一次，售罄广播，取消后恢复库存和在售状态', async () => {
  expect((await api('PATCH', '/dishes/1', { stock: 2 }, admin)).statusCode).toBe(200)
  events.length = 0
  const body = { ...cart, items: [{ ...noodles, qty: 2 }] }
  const results = await Promise.all([submit(body), submit(body)])
  expect(results.map(result => result.statusCode).sort()).toEqual([201, 409])
  expect(results.find(result => result.statusCode === 409)!.json().code).toBe('SOLD_OUT')
  const { orderNo } = results.find(result => result.statusCode === 201)!.json().order
  expect(await dish()).toMatchObject({ stock: 0, soldOut: true })
  expect(events).toContainEqual(['menu:dish_updated', expect.objectContaining({ id: 1, stock: 0, soldOut: true })])
  const cancel = await api('POST', adminOrder(orderNo) + '/cancel', { reason: '顾客取消' }, admin)
  expect(cancel.statusCode).toBe(200)
  expect(await dish()).toMatchObject({ stock: 2, soldOut: false })
  expect(events).toContainEqual(['menu:dish_updated', expect.objectContaining({ id: 1, stock: 2, soldOut: false })])
})

it('按单品退菜重算金额并记录明细，退完自动取消且打包费清零', async () => {
  await app.prisma.dish.update({ where: { id: 1 }, data: { stock: 2 } })
  const order = await place({ ...packed, items: [{ ...noodles, qty: 2 }, quote(initialMenu[1])!] })
  const [first, second] = (await meta(order.orderNo)).items
  const refund = async (itemId: number, qty: number) => {
    const response = await api('POST', adminOrder(order.orderNo) + '/items/' + itemId + '/refund',
      { qty, reason: '临时减量' }, admin)
    expect(response.statusCode).toBe(200)
    return response.json<Order>()
  }
  expect(await refund(first.id, 1)).toMatchObject({ totalFen: order.totalFen - noodles.price, packFee: 100, status: 'submitted' })
  expect(await dish()).toMatchObject({ stock: 1, soldOut: false })
  const details = await meta(order.orderNo)
  expect(details.items[0]).toMatchObject({ id: first.id, refundedQty: 1 })
  expect(details.adjustments).toEqual([expect.objectContaining({ type: 'refund_item', deltaFen: -noodles.price,
    detail: expect.stringContaining('临时减量') })])
  expect((await refund(first.id, 1)).totalFen).toBe(second.price + packed.packFee)
  expect(await refund(second.id, 1)).toMatchObject({ status: 'cancelled', totalFen: 0, packFee: 0 })
  expect((await dish()).stock).toBe(2)
})

it('换桌更新桌号、审计记录和事件，非法桌、停用桌和打包单均拒绝', async () => {
  const { orderNo } = await place()
  const transfer = (no: string, table: string) => api('POST', adminOrder(no) + '/transfer', { table }, admin)
  const moved = await transfer(orderNo, 'A2')
  expect(moved.statusCode).toBe(200)
  expect(moved.json().table).toBe('A2')
  expect(events).toContainEqual(['order:updated', expect.objectContaining({ orderNo, table: 'A2' })])
  await app.prisma.diningTable.update({ where: { id: 'A3' }, data: { enabled: false } })
  expect((await transfer(orderNo, '无效')).statusCode).toBe(400)
  for (const target of ['Z99', 'A3']) expect((await transfer(orderNo, target)).json().code).toBe('INVALID_TABLE')
  expect((await transfer((await place(packed)).orderNo, 'A2')).json().code).toBe('INVALID_TRANSFER')
  expect((await api('GET', '/orders/' + orderNo)).json().table).toBe('A2')
  expect((await meta(orderNo)).adjustments).toEqual([expect.objectContaining({ type: 'transfer_table',
    detail: expect.stringMatching(/A1.*A2/) })])
})

it('催单推送事件和已订阅的群通知，120 秒冷却内不重复通知', async () => {
  const wecom = 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=' + randomUUID()
  const configure = (events: string[]) => api('PUT', '/admin/notifications', { wecom, feishu: '', events }, admin)
  expect((await configure(['催单'])).statusCode).toBe(204)
  const { orderNo } = await place()
  const remind = () => api('POST', '/orders/' + orderNo + '/remind', { table: 'A1' })
  const first = await remind()
  expect(first.statusCode).toBe(200)
  expect(first.json()).toMatchObject({ orderNo, count: 1 })
  expect(events).toContainEqual(['order:reminded', first.json()])
  const clock = vi.spyOn(Date, 'now')
  try {
    clock.mockReturnValue(first.json().at + 119999)
    const blocked = await remind()
    expect(blocked.statusCode).toBe(429)
    expect(blocked.json().code).toBe('REMIND_COOLDOWN')
    await app.notifications.drain()
    expect(send).toHaveBeenCalledTimes(1)
    expect(String(send.mock.calls[0][1].body)).toContain('催单')
    expect(String(send.mock.calls[0][1].body)).toContain(orderNo)
    expect(events.filter(([event]) => event === 'order:reminded')).toHaveLength(1)
    expect((await configure([])).statusCode).toBe(204)
    clock.mockReturnValue(first.json().at + 120000)
    expect((await remind()).json().count).toBe(2)
    await app.notifications.drain()
    expect(send).toHaveBeenCalledTimes(1)
  } finally { clock.mockRestore() }
})

it('KDS 快捷估清需认证且广播菜单变化', async () => {
  const path = '/kds/dishes/1/sold-out'
  expect((await api('PATCH', path, { soldOut: true })).statusCode).toBe(401)
  expect((await dish()).soldOut).toBe(false)
  for (const soldOut of [true, false]) {
    const updated = await api('PATCH', path, { soldOut }, kitchen)
    expect(updated.statusCode).toBe(200)
    expect(updated.json()).toMatchObject({ id: 1, soldOut })
    expect((await dish()).soldOut).toBe(soldOut)
    expect(events.at(-1)).toEqual(['menu:dish_updated', updated.json()])
  }
})

it('菜单乐观锁拒绝覆盖其他设备的修改', async () => {
  const draft = await getMenu()
  expect((await api('PATCH', '/dishes/1', { soldOut: true }, admin)).statusCode).toBe(200)
  const conflict = await api('PUT', '/menu', { ...draft, expectedVersion: draft.version }, admin)
  expect(conflict.statusCode).toBe(409)
  expect(conflict.json().code).toBe('VERSION_CONFLICT')
  expect((await dish()).soldOut).toBe(true)
})

it('仅管理员可导出 SQLite 快照', async () => {
  expect((await api('GET', '/admin/backup/export')).statusCode).toBe(401)
  const backup = await api('GET', '/admin/backup/export', undefined, admin)
  expect(backup.statusCode).toBe(200)
  expect(backup.rawPayload.subarray(0, 16).toString()).toBe('SQLite format 3\0')
})

it('七天经营概览汇总成交金额，无密钥时本地生成洞察并写入 AiLog', async () => {
  const order = await place()
  const summary = await api('GET', '/admin/analytics/summary?days=7', undefined, admin)
  expect(summary.statusCode).toBe(200)
  expect(summary.json()).toMatchObject({ days: 7, period: { orderCount: 1, revenueFen: order.totalFen } })
  expect(summary.json().period.daily).toHaveLength(7)
  const insights = await api('POST', '/ai/insights', { days: 7 }, admin)
  expect(insights.statusCode).toBe(200)
  expect(insights.json()).toMatchObject({ source: 'local', model: 'local-analytics-v3' })
  expect(llm.complete).not.toHaveBeenCalled()
  const log = await app.prisma.aiLog.findFirstOrThrow({ where: { kind: 'insight' } })
  expect(log).toMatchObject({ status: 'ok', model: insights.json().model })
  expect(JSON.parse(log.responseJson).text).toBe(insights.json().summaryText)
})

it('离线快选按预算和忌口排除售罄及零库存，按实时菜单核价并过滤违禁词', async () => {
  const db = app.prisma
  await db.dish.updateMany({ where: { id: { notIn: [1, 2, 10, 12, 19, 20] } }, data: { visible: false } })
  await db.dish.update({ where: { id: 1 }, data: { price: 1250, elderDescription: '全城最香' } })
  await db.dish.update({ where: { id: 12 }, data: { soldOut: true } })
  await db.dish.update({ where: { id: 19 }, data: { stock: 0, soldOut: false } })
  const recommend = (message: string) => api('POST', '/ai/fallback', { sessionId: randomUUID(), table: 'A1', message })
  const response = await recommend('想吃牛肉拉面、煎饺、酸梅汤、番茄鸡蛋面和宫保鸡丁盖饭，预算60元，不吃蛋，花生过敏')
  expect(response.statusCode).toBe(200)
  const result = response.json<{ items: Card[]; text: string }>()
  expect(result.items.map(item => item.dishId)).toEqual([1, 20])
  const menu = await getMenu()
  const total = result.items.reduce((sum, item) => {
    const dish = menu.dishes.find(row => row.id === item.dishId)
    const line = quote(dish, item.specKey, item.qty, item.remark)!
    return sum + line.price * line.qty
  }, 0)
  expect(total).toBe(1750)
  expect(result.text).toContain('合计 ' + yuan(total) + ' 元')
  expect(findWords(JSON.stringify(response.json()), app.words.dictionary)).toEqual([])
  const limited = await recommend('预算五元，不吃蛋，花生过敏')
  expect(limited.json().items).toEqual([expect.objectContaining({ dishId: 20, qty: 1 })])
})

it('AI 对话收到 JSON null 时返回 400 而非 500', async () => {
  const response = await app.inject({ method: 'POST', url: '/api/ai/chat', payload: 'null',
    headers: { 'content-type': 'application/json' } })
  expect(response.statusCode).toBe(400)
  expect(response.json().code).toBe('INVALID_INPUT')
})

it('管理端拒绝将云元数据地址设为模型服务', async () => {
  const config = { provider: 'DeepSeek', model: 'deepseek-chat', temperature: 0.4,
    baseUrl: 'http://169.254.169.254/latest/meta-data' }
  const response = await api('PUT', '/admin/ai', config, admin)
  expect(response.statusCode).toBe(400)
  expect((await api('GET', '/admin/ai', undefined, admin)).json().baseUrl).not.toBe(config.baseUrl)
})

// 同一 IP 的脉搏请求共用 60 次/分的限流窗口，跨用例累计以便断言精确。
let pulseCalls = 0
const pulse = async () => {
  pulseCalls++
  return (await api('GET', '/kitchen/pulse')).json<{ open: boolean; pending: number; etaMin: number }>()
}

it('灶台脉搏：公开只读，按当日待做单数估时且无单时回落到门店基准', async () => {
  const store = await app.prisma.storeConfig.findUniqueOrThrow({ where: { id: 1 } })
  const eta = (ahead: number) =>
    store.stoves && store.cookMinutes
      ? Math.ceil(ahead / store.stoves) * store.cookMinutes
      : store.baseMinutes + store.minutesPerOrder * ahead
  expect(await pulse()).toEqual({ open: true, pending: 0, etaMin: store.baseMinutes })
  await place()
  const { orderNo } = await place()
  expect(await pulse()).toEqual({ open: true, pending: 2, etaMin: eta(2) })
  for (const status of ['received', 'cooking', 'ready']) {
    expect((await api('POST', '/orders/' + orderNo + '/status', { status }, kitchen)).statusCode).toBe(204)
  }
  expect(await pulse()).toMatchObject({ pending: 1, etaMin: eta(1) })
  // 非当日订单不计入
  await app.prisma.order.updateMany({ where: {}, data: { bizDate: '20000101' } })
  expect((await pulse()).pending).toBe(0)
  await app.prisma.storeConfig.update({ where: { id: 1 }, data: { open: false } })
  expect((await pulse()).open).toBe(false)
  await app.prisma.storeConfig.update({ where: { id: 1 }, data: { open: true } })
})

it('灶台脉搏限流：每分钟 60 次，超出返回 429', async () => {
  const allowed = 60 - pulseCalls
  expect(allowed).toBeGreaterThan(0)
  const statuses: number[] = []
  for (let i = 0; i <= allowed; i++) statuses.push((await api('GET', '/kitchen/pulse')).statusCode)
  expect(statuses.slice(0, allowed).every((status) => status === 200)).toBe(true)
  expect(statuses[allowed]).toBe(429)
  expect((await api('GET', '/kitchen/pulse')).json().code).toBe('RATE_LIMIT')
})
it('后厨逐步推进至 ready 时清零该单排队信息', async () => {
  await place()
  const { orderNo } = await place()
  for (const status of ['received', 'cooking', 'ready']) {
    events.length = 0
    const result = await api('POST', '/orders/' + orderNo + '/status', { status }, kitchen)
    expect(result.statusCode).toBe(204)
  }
  expect(events).toContainEqual(['queue:updated', { orderNo, ahead: 0, etaMin: 0 }])
})

it('加菜关联同桌有效主单，拒绝不存在、跨桌或已取消的主单', async () => {
  const { orderNo: parentNo } = await place()
  const child = await place({ ...cart, parentNo })
  expect(child.parentNo).toBe(parentNo)
  expect((await meta(parentNo)).children).toEqual([expect.objectContaining({ orderNo: child.orderNo })])
  const reject = async (body: OrderRequest) => {
    const result = await submit(body)
    expect(result.statusCode).toBe(400)
    expect(result.json().code).toBe('INVALID_PARENT')
  }
  await reject({ ...cart, parentNo: '20000101-999' })
  await reject({ ...cart, parentNo, table: 'A2' })
  expect((await api('POST', adminOrder(parentNo) + '/cancel', {}, admin)).statusCode).toBe(200)
  await reject({ ...cart, parentNo })
  expect(await app.prisma.order.count()).toBe(2)
})
