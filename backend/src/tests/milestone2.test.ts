import { randomUUID } from 'node:crypto'
import { rm, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { io, type Socket } from 'socket.io-client'
import { buildApp } from '../app.js'
import { secureCookie } from '../config.js'
import { quote } from '../shared/price.js'
import { initialMenu } from '../shared/initialMenu.js'
import type { OrderRequest, Order, OrderStatus, SocketEvent, SocketPayloads } from '../shared/types.js'
import { bizDay } from '../modules/orders/checkout.js'
import type { FetchImpl } from '../infra/webhook.js'

const file = join(resolve(process.env.TEMP || process.env.TMP || tmpdir()), 'xiangkou-m2-test-' + randomUUID() + '.db')
const uploadsDir = file + '-uploads'
const secret = randomUUID()
const credentials = { username: 'shop', password: randomUUID() }
const pin = '7021'
const events: [SocketEvent, unknown][] = []
const fetchImpl = vi.fn<FetchImpl>(async () => Response.json({ errcode: 0, code: 0 }))
const wecom = 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=' + randomUUID()
const feishu = 'https://open.feishu.cn/open-apis/bot/v2/hook/' + randomUUID()
const config = { wecom, feishu, events: ['新单', '叫店员', '超时'] }
let app: Awaited<ReturnType<typeof buildApp>>
let base: string, admin: string, kitchen: string
const body: OrderRequest = { table: 'A1', dineType: 'dine_in', packFee: 0, remark: '分开装',
  items: [quote(initialMenu[0], '大份|不辣', 2, '不要香菜', true)!] }
const sockets: Socket[] = []
function api(method: 'GET' | 'POST' | 'PUT' | 'PATCH', route: string, payload?: object, cookie?: string,
  headers: Record<string, string> = {}) {
  return app.inject({ method, url: '/api' + route, payload, headers: { ...headers, ...(cookie && { cookie }) } })
}
const submit = (data: object = body, key: string = randomUUID()) => api('POST', '/orders', data, undefined, { 'idempotency-key': key })
const orders = async () => (await api('GET', '/orders', undefined, kitchen)).json<Order[]>()
const status = (no: string, status: OrderStatus, cookie = kitchen) => api('POST', '/orders/' + no + '/status', { status }, cookie)
const ack = (no: string) => api('POST', '/orders/' + no + '/ack', { status: 'received' }, kitchen)
const notify = '/admin/notifications'
const configure = (data: object = config) => api('PUT', notify, data, admin)
const message = (kind: string, url: string) => api('POST', notify + '/test', { kind, url }, admin)
const count = (name: SocketEvent) => events.filter(([event]) => event === name).length

beforeAll(async () => {
  vi.stubEnv('NODE_ENV', 'production')
  vi.stubEnv('COOKIE_SECURE', 'auto')
  vi.stubEnv('INIT_ADMIN_USER', credentials.username)
  vi.stubEnv('INIT_ADMIN_PASS', credentials.password)
  vi.stubEnv('INIT_KDS_PIN', pin)
  app = await buildApp({ databaseUrl: 'file:' + file, uploadsDir, secret, fetchImpl,
    events: { publish: (event, data) => events.push([event, data]) } })
  base = await app.listen({ host: '127.0.0.1', port: 0 })
  await app.scheduler.stop()
  const login = await api('POST', '/admin/login', credentials)
  const kds = await api('POST', '/kds/login', { pin })
  admin = String(login.headers['set-cookie']).split(';')[0]
  kitchen = String(kds.headers['set-cookie']).split(';')[0]
  expect(admin).toMatch(/^admin_session=/)
  expect(kitchen).toMatch(/^kds_session=/)
}, 30000)

beforeEach(async () => {
  await app.notifications.drain()
  const db = app.prisma
  await db.$transaction([db.orderItem.deleteMany(), db.order.deleteMany(), db.dailyCounter.deleteMany(),
    db.staffCallLog.deleteMany(), db.notificationConfig.deleteMany(),
    db.storeConfig.update({ where: { id: 1 }, data: { open: true, automatic: false, periodsJson: null,
      packFee: 100, maxItems: 99, stoves: null, cookMinutes: null, urgentMinutes: 12 } }),
    db.diningTable.update({ where: { id: 'A1' }, data: { enabled: true } }),
    db.dish.update({ where: { id: 1 }, data: { soldOut: false, price: 1800, specsJson: JSON.stringify(initialMenu[0].specs) } }),
    db.category.update({ where: { id: 1 }, data: { visible: true } })])
  fetchImpl.mockClear()
  events.length = 0
})

afterAll(async () => {
  for (const socket of sockets) socket.close()
  await app?.close()
  vi.unstubAllEnvs()
  for (const suffix of ['', '-wal', '-shm', '-journal']) await rm(file + suffix, { force: true })
  for (const folder of [join(uploadsDir, 'dishes'), uploadsDir]) {
    await rmdir(folder).catch(e => { if (e.code !== 'ENOENT') throw e })
  }
})

it('局域网 HTTP、代理 HTTPS 及显式 Cookie 策略', async () => {
  expect(secureCookie('true')(false)).toBe(true)
  expect(secureCookie('false')(true)).toBe(false)
  expect(secureCookie('auto')(true)).toBe(true)
  for (const [route, payload] of [['/admin/login', credentials], ['/kds/login', { pin }]] as const) {
    const local = await api('POST', route, payload)
    expect(local.headers['set-cookie']).not.toContain('Secure')
    const remote = await api('POST', route, payload, undefined, { 'x-forwarded-proto': 'https' })
    expect(remote.headers['set-cookie']).toContain('Secure')
  }
})

it('打烊、无效桌台、空单、缺键和超量均不占号', async () => {
  expect((await api('POST', '/orders', body)).statusCode).toBe(400)
  expect((await submit(body, '  ')).statusCode).toBe(400)
  expect((await submit({ ...body, items: [] })).statusCode).toBe(400)
  expect((await submit({ ...body, table: 'Z8' })).statusCode).toBe(400)
  await app.prisma.diningTable.update({ where: { id: 'A1' }, data: { enabled: false } })
  expect((await submit()).json().code).toBe('INVALID_TABLE')
  await api('PATCH', '/settings', { maxItems: 1 }, admin)
  expect((await submit()).json().code).toBe('ORDER_LIMIT')
  await api('PATCH', '/settings', { open: false }, admin)
  const res = await submit()
  expect(res.statusCode).toBe(403)
  expect(res.json()).toEqual({ status: 403, code: 'STORE_CLOSED' })
  expect(await app.prisma.dailyCounter.count()).toBe(0)
})

it('核价纠正菜价与打包费，确认后可用原键重新提交并保存成交快照', async () => {
  const key = randomUUID()
  const revised = { ...body, table: 'takeaway', dineType: 'takeaway', items: [{ ...body.items[0], price: 1 }] }
  const res = await submit(revised, key)
  expect(res.statusCode).toBe(409)
  expect(res.json()).toEqual({ status: 409, code: 'PRICE_CHANGED', totalFen: 4500, packFee: 100,
    items: [{ ...body.items[0], oldPrice: 1, newPrice: 2200 }, { dishId: 0, name: '打包费', qty: 1, specKey: 'default',
      unit: '份', remark: '', price: 100, oldPrice: 0, newPrice: 100 }] })
  const accepted = await submit({ ...revised, packFee: 100, items: [{ ...body.items[0], name: '错误名称' }] }, key)
  expect(accepted.statusCode).toBe(201)
  expect(accepted.json().order).toMatchObject({ pickupNo: '001', totalFen: 4500, items: body.items })
  expect(await app.prisma.orderItem.findFirst()).toMatchObject({ ai: true, price: 2200 })
})

it('整菜售罄、分类隐藏和规格售罄均优先返回缺货明细与剩余金额', async () => {
  const item = body.items[0]
  const other = quote(initialMenu[1])!
  const specs = structuredClone(initialMenu[0].specs)
  specs[0].options[1].soldOut = true
  for (const mode of ['dish', 'category', 'spec']) {
    await app.prisma.category.update({ where: { id: 1 }, data: { visible: mode !== 'category' } })
    await app.prisma.dish.update({ where: { id: 1 }, data: { soldOut: mode === 'dish',
      specsJson: JSON.stringify(mode === 'spec' ? specs : initialMenu[0].specs) } })
    const res = await submit({ ...body, items: mode === 'category' ? [item] : [item, other] })
    expect(res.statusCode).toBe(409)
    expect(res.json()).toEqual({ status: 409, code: 'SOLD_OUT', items: [{ ...item, oldPrice: 2200, newPrice: 0 }],
      totalFen: mode === 'category' ? 0 : other.price, packFee: 0 })
  }
})

it('并发重试只建一单，字段顺序不影响摘要，异体冲突，不同键连续取号', async () => {
  const key = randomUUID()
  const responses = await Promise.all(Array.from({ length: 8 }, () => submit(body, key)))
  const result = responses[0].json()
  expect(result.status).toBe(201)
  expect(responses.every(r => r.statusCode === 201 && r.json().order.orderNo === result.order.orderNo)).toBe(true)
  const reversed = Object.fromEntries(Object.entries(body).reverse())
  expect((await submit(reversed, key)).json()).toEqual(result)
  const conflict = await submit({ ...body, remark: '新备注' }, key)
  expect(conflict.statusCode).toBe(409)
  expect(conflict.json()).toEqual({ code: 'IDEMPOTENCY_CONFLICT', message: '重复的下单请求内容不一致' })
  expect(count('order:new')).toBe(1)
  expect(count('queue:updated')).toBe(1)
  await ack(result.order.orderNo)
  expect((await submit(body, key)).json()).toEqual(result)
  expect((await orders())[0].status).toBe('received')
  await Promise.all(Array.from({ length: 10 }, () => submit()))
  const list = await orders()
  expect(list.map(o => o.pickupNo)).toEqual(Array.from({ length: 11 }, (_, i) => String(11 - i).padStart(3, '0')))
  expect(list[0].orderNo).toBe(bizDay(Date.now()) + '-011')
  expect(await app.prisma.orderItem.count()).toBe(11)
  await app.prisma.dailyCounter.updateMany({ data: { lastSeq: 999 } })
  expect((await submit()).statusCode).toBe(503)
  expect((await app.prisma.dailyCounter.findFirst())?.lastSeq).toBe(999)
})

it('顾客仅按指定单号读取，空列表不泄露订单，整单及操作接口校验会话', async () => {
  const first = (await submit()).json().order.orderNo
  const second = (await submit()).json().order.orderNo
  expect((await api('GET', '/orders')).statusCode).toBe(401)
  expect((await api('GET', '/orders?status=active')).statusCode).toBe(401)
  expect((await api('GET', '/orders?ids=')).json()).toEqual([])
  const result = (await api('GET', '/orders?ids=' + second + ',unknown')).json()
  expect(result).toHaveLength(1)
  expect(result[0].orderNo).toBe(second)
  expect(result[0].requestHash).toBeUndefined()
  expect((await api('GET', '/orders?ids=' + Array(51).fill(first).join(','))).statusCode).toBe(400)
  for (const route of ['ack', 'status']) expect((await api('POST', '/orders/' + first + '/' + route, {})).statusCode).toBe(401)
  expect((await status(first, 'cancelled')).statusCode).toBe(403)
  expect((await status(first, 'cancelled', admin)).statusCode).toBe(204)
  expect((await status(first, 'received')).statusCode).toBe(409)
  expect((await status(first, 'cancelled', admin)).statusCode).toBe(409)
  expect((await api('GET', '/orders?status=active', undefined, admin)).json().map((o: Order) => o.orderNo)).toEqual([second])
  expect((await orders()).map(o => o.orderNo)).toEqual([second, first])
})

it('店主接口拒绝未登录和后厨会话，校验目标状态和取消原因', async () => {
  const no = (await submit()).json().order.orderNo
  const path = '/admin/orders/' + no
  for (const cookie of [undefined, kitchen]) {
    expect((await api('POST', path + '/status', { status: 'done' }, cookie)).statusCode).toBe(401)
    expect((await api('POST', path + '/cancel', {}, cookie)).statusCode).toBe(401)
  }
  for (const target of ['submitted', 'received', 'cancelled', 'unknown']) {
    expect((await api('POST', path + '/status', { status: target }, admin)).statusCode).toBe(400)
  }
  expect((await api('POST', path + '/cancel', { reason: '字'.repeat(101) }, admin)).statusCode).toBe(400)
  expect((await api('POST', '/admin/orders/unknown/cancel', {}, admin)).statusCode).toBe(404)
  expect((await api('GET', '/orders/unknown')).statusCode).toBe(404)
  expect((await orders())[0].status).toBe('submitted')
  expect(count('order:updated')).toBe(0)
})

it('店主跳步完成补齐时间线，三端同步更新且顾客广播不含订单明细', async () => {
  const [owner, cook, customer] = await Promise.all([connect(admin), connect(kitchen), connect()])
  const original: Order = (await submit()).json().order
  const { orderNo } = original
  const path = '/admin/orders/' + orderNo
  const response = await api('POST', path + '/status', { status: 'done' }, admin)
  expect(response.statusCode).toBe(200)
  const updated = response.json<Order>()
  expect(updated).toMatchObject({ ...original, status: 'done', aheadCount: 0, estimatedMinutes: 0 })
  const times = ['submitted', 'received', 'cooking', 'ready', 'done'] as const
  let previous = original.createdAt
  for (const stage of times) {
    expect(updated.timeline[stage]).toBeGreaterThanOrEqual(previous)
    previous = updated.timeline[stage]!
  }
  expect((await api('GET', '/orders/' + orderNo)).json()).toEqual(updated)
  await vi.waitFor(() => {
    for (const client of [owner, cook]) expect(client.received).toContainEqual(['order:updated', updated])
    expect(customer.received).toContainEqual(['order:updated', { orderNo, status: 'done', timeline: updated.timeline,
      aheadCount: 0, estimatedMinutes: 0 }])
  })
  for (const client of [owner, cook, customer]) client.client.close()
  expect((await api('POST', path + '/status', { status: 'done' }, admin)).statusCode).toBe(409)
  expect((await api('POST', path + '/cancel', {}, admin)).statusCode).toBe(409)
  expect(count('order:updated')).toBe(1)
})

it('店主可从待取餐取消，保留已发生的时间，取消后不可重复干预', async () => {
  const no = (await submit()).json().order.orderNo
  const path = '/admin/orders/' + no
  const cooking = await api('POST', path + '/status', { status: 'cooking' }, admin)
  expect(cooking.statusCode).toBe(200)
  expect(cooking.json().timeline.received).toBeTypeOf('number')
  expect((await api('POST', path + '/status', { status: 'cooking' }, admin)).json()).toEqual(cooking.json())
  expect(count('order:updated')).toBe(1)
  const ready = await api('POST', path + '/status', { status: 'ready' }, admin)
  expect(ready.json()).toMatchObject({ status: 'ready', aheadCount: 0, estimatedMinutes: 0, timeline: cooking.json().timeline })
  const response = await api('POST', path + '/cancel', { reason: '  ' + '字'.repeat(100) + '  ' }, admin)
  expect(response.statusCode).toBe(200)
  const cancelled = response.json()
  expect(cancelled).toEqual({ ...ready.json(), status: 'cancelled',
    timeline: { ...ready.json().timeline, cancelled: expect.any(Number) } })
  expect(events).toContainEqual(['order:updated', cancelled])
  expect((await api('POST', path + '/cancel', {}, admin)).statusCode).toBe(409)
  expect((await api('POST', path + '/status', { status: 'ready' }, admin)).statusCode).toBe(409)
  expect((await ack(no)).statusCode).toBe(204)
  expect((await orders())[0]).toEqual(cancelled)
  expect(count('order:updated')).toBe(3)
})

it('并发完成和取消只提交一次终态并广播一次', async () => {
  const no = (await submit()).json().order.orderNo
  const path = '/admin/orders/' + no
  const responses = await Promise.all([api('POST', path + '/status', { status: 'done' }, admin),
    api('POST', path + '/cancel', {}, admin)])
  expect(responses.map(response => response.statusCode).sort()).toEqual([200, 409])
  expect((await orders())[0]).toEqual(responses.find(response => response.statusCode === 200)!.json())
  expect(count('order:updated')).toBe(1)
  expect(count('order:status')).toBe(1)
})

it('跨日仍在制作的订单计入新订单估时，原排队接口和广播保留营业日范围', async () => {
  const first = (await submit()).json().order
  await app.prisma.order.update({ where: { orderNo: first.orderNo }, data: { bizDate: '20200101', createdAt: 1 } })
  events.length = 0
  const second = (await submit()).json().order
  expect(second).toMatchObject({ aheadCount: 1, estimatedMinutes: 4 })
  expect((await api('GET', '/orders/' + second.orderNo)).json()).toEqual(second)
  const queue = (await api('GET', '/orders/' + second.orderNo + '/queue')).json()
  expect(queue).toEqual({ orderNo: second.orderNo, ahead: 0, etaMin: 2 })
  expect(events.filter(([event]) => event === 'queue:updated')).toEqual([['queue:updated', queue]])
})

it('下单、详情与筛选列表按创建时间和单号实时估时，排除已出餐和取消订单', async () => {
  const first: Order = (await submit()).json().order
  const second: Order = (await submit()).json().order
  const third: Order = (await submit()).json().order
  const last: Order = (await submit()).json().order
  expect(first).toMatchObject({ aheadCount: 0, estimatedMinutes: 2 })
  expect(last).toMatchObject({ aheadCount: 3, estimatedMinutes: 8 })
  await app.prisma.order.updateMany({ data: { createdAt: first.createdAt } })
  await ack(first.orderNo)
  await ack(second.orderNo)
  await status(second.orderNo, 'cooking')
  await api('PATCH', '/settings', { stoves: 2, cookMinutes: 5 }, admin)
  const detail = async () => (await api('GET', '/orders/' + last.orderNo)).json()
  expect(await detail()).toMatchObject({ aheadCount: 3, estimatedMinutes: 10 })
  const ids = [second.orderNo, last.orderNo].join(',')
  const filtered = (await api('GET', '/orders?ids=' + ids)).json()
  expect(filtered).toMatchObject([{ aheadCount: 3, estimatedMinutes: 10 }, { aheadCount: 1, estimatedMinutes: 5 }])
  await status(second.orderNo, 'ready')
  expect((await api('POST', '/admin/orders/' + first.orderNo + '/cancel', {}, admin)).statusCode).toBe(200)
  expect(await detail()).toMatchObject({ aheadCount: 1, estimatedMinutes: 5 })
  expect(await orders()).toMatchObject([{ aheadCount: 1, estimatedMinutes: 5 },
    { orderNo: third.orderNo, aheadCount: 0, estimatedMinutes: 1 },
    { status: 'ready', aheadCount: 0, estimatedMinutes: 0 }, { status: 'cancelled', aheadCount: 0, estimatedMinutes: 0 }])
})

it('同日排队使用门店估时参数，完成、取消及跨日订单排除', async () => {
  for (let i = 0; i < 4; i++) await submit()
  const [last, third, second, first] = await orders()
  const queue = async () => (await api('GET', '/orders/' + last.orderNo + '/queue')).json()
  expect(await queue()).toEqual({ orderNo: last.orderNo, ahead: 3, etaMin: 8 })
  await api('PATCH', '/settings', { stoves: 2, cookMinutes: 5 }, admin)
  expect(await queue()).toMatchObject({ ahead: 3, etaMin: 10 })
  await status(second.orderNo, 'cancelled', admin)
  await app.prisma.order.update({ where: { orderNo: first.orderNo }, data: { bizDate: '20200101' } })
  await ack(third.orderNo)
  expect(await queue()).toMatchObject({ ahead: 1, etaMin: 5 })
  await status(third.orderNo, 'cooking')
  await status(third.orderNo, 'ready')
  expect(await queue()).toMatchObject({ ahead: 0, etaMin: 0 })
  expect((await api('GET', '/orders/unknown/queue')).statusCode).toBe(404)
})

it('并发确认幂等，严格流转并在逐级撤回时保留首次收单时间', async () => {
  const no = (await submit()).json().order.orderNo
  expect((await status(no, 'cooking')).statusCode).toBe(409)
  expect((await Promise.all([ack(no), ack(no)])).map(r => r.statusCode)).toEqual([204, 204])
  const { received, submitted } = (await orders())[0].timeline
  expect(received).toBeGreaterThanOrEqual(submitted!)
  expect(count('order:ack')).toBe(1)
  expect(count('order:status')).toBe(1)
  expect(count('queue:updated')).toBe(2)
  for (const step of ['cooking', 'ready', 'done'] as const) {
    expect((await status(no, step)).statusCode).toBe(204)
    const emitted = events.length
    expect((await status(no, step)).statusCode).toBe(204)
    expect((await ack(no)).statusCode).toBe(204)
    expect(events).toHaveLength(emitted)
    if (step !== 'cooking') expect((await status(no, 'cancelled', admin)).statusCode).toBe(409)
  }
  expect((await ack(no)).statusCode).toBe(204)
  expect((await orders())[0].status).toBe('done')
  for (const [back, later] of [['ready', 'done'], ['cooking', 'ready'], ['received', 'cooking']] as const) {
    expect((await status(no, back)).statusCode).toBe(204)
    expect((await orders())[0].timeline[later]).toBeUndefined()
  }
  expect((await orders())[0].timeline).toEqual({ submitted, received })
  expect(count('order:ack')).toBe(1)
})

it('群配置仅限管理员，拒绝非白名单、明文协议、内网和越权事件', async () => {
  expect((await api('GET', notify, undefined, kitchen)).statusCode).toBe(401)
  expect((await api('PUT', notify, config)).statusCode).toBe(401)
  expect((await api('POST', notify + '/test', { kind: 'wecom', url: wecom })).statusCode).toBe(401)
  expect((await api('GET', notify, undefined, admin)).json()).toEqual({ wecom: '', feishu: '', events: config.events })
  for (const url of ['http://qyapi.weixin.qq.com/hook', 'https://127.0.0.1/hook', 'https://localhost/hook',
    'https://192.168.1.4/hook', 'https://qyapi.weixin.qq.com.example.net/hook', 'https://example.com/hook']) {
    expect((await configure({ ...config, wecom: url })).statusCode).toBe(400)
    expect((await message('wecom', url)).statusCode).toBe(400)
  }
  expect((await configure({ ...config, events: ['其他'] })).statusCode).toBe(400)
  expect(fetchImpl).not.toHaveBeenCalled()
})

it('密文保存，掩码回填不改变密文，两类测试卡片回执与失败状态准确', async () => {
  expect((await configure()).statusCode).toBe(204)
  const saved = await app.prisma.notificationConfig.findFirstOrThrow()
  expect(JSON.stringify(saved)).not.toContain('https://')
  const masked = (await api('GET', notify, undefined, admin)).json()
  expect(masked.wecom).toContain('****' + wecom.slice(-4))
  expect(masked.feishu).toContain('****' + feishu.slice(-4))
  expect((await configure(masked)).statusCode).toBe(204)
  expect(await app.prisma.notificationConfig.findFirst()).toEqual(saved)
  expect((await message('wecom', masked.wecom)).json()).toEqual({ ok: true })
  expect((await message('feishu', masked.feishu)).json()).toEqual({ ok: true })
  const calls = fetchImpl.mock.calls
  expect(calls.map(c => c[0])).toEqual([wecom, feishu])
  expect(calls[0][1]).toMatchObject({ method: 'POST', redirect: 'error', signal: expect.any(AbortSignal) })
  expect(JSON.parse(String(calls[0][1].body))).toMatchObject({ msgtype: 'markdown', markdown: { content: expect.stringContaining('连接测试正常') } })
  expect(JSON.parse(String(calls[1][1].body))).toMatchObject({ msg_type: 'interactive', card: { header: expect.any(Object) } })
  fetchImpl.mockResolvedValueOnce(Response.json({ code: 1 }))
  expect((await message('feishu', masked.feishu)).statusCode).toBe(502)
  fetchImpl.mockRejectedValueOnce(Error(wecom))
  const failed = await message('wecom', masked.wecom)
  expect(failed.statusCode).toBe(502)
  expect(failed.body).not.toContain(wecom)
  expect((await configure({ ...masked, wecom: '', feishu: feishu.replace('open.feishu.cn', 'open.larksuite.com') })).statusCode).toBe(204)
  expect((await app.prisma.notificationConfig.findFirstOrThrow()).wecomEnc).toBe('')
})

it('业务推送失败不阻塞出单，叫店员按桌和单冷却，禁用事件不发群', async () => {
  await configure({ ...config, feishu: '' })
  fetchImpl.mockRejectedValueOnce(Error('网络暂不可用'))
  const res = await submit()
  expect(res.statusCode).toBe(201)
  const orderNo = res.json().order.orderNo
  const call = (data: object) => api('POST', '/staff/call', data)
  expect((await call({ table: 'A1', orderNo })).statusCode).toBe(204)
  expect((await call({ table: 'A1' })).statusCode).toBe(429)
  expect((await call({ table: 'A1', orderNo })).statusCode).toBe(429)
  expect(await app.prisma.staffCallLog.count()).toBe(1)
  expect(count('staff:call')).toBe(1)
  await app.notifications.drain()
  expect(fetchImpl).toHaveBeenCalledTimes(2)
  expect(fetchImpl.mock.calls[0][1].body).toContain('牛肉拉面')
  expect(fetchImpl.mock.calls[1][1].body).toContain('叫店员')
  await configure({ ...config, events: [] })
  await app.prisma.staffCallLog.updateMany({ data: { at: Date.now() - 60001 } })
  expect((await call({ table: 'A1', orderNo })).statusCode).toBe(204)
  await app.notifications.drain()
  expect(fetchImpl).toHaveBeenCalledTimes(2)
})

it('营业时段自动开关，待取餐满半小时自动完成，超时告警并发只发一次', async () => {
  await configure({ ...config, wecom: '' })
  const ready = (await submit()).json().order.orderNo
  const waiting = (await submit()).json().order.orderNo
  await ack(ready)
  await status(ready, 'cooking')
  await status(ready, 'ready')
  const now = new Date().setHours(13, 0, 0, 0)
  const row = await app.prisma.order.findUniqueOrThrow({ where: { orderNo: ready } })
  await app.prisma.order.update({ where: { orderNo: ready }, data: { createdAt: now - 2000000,
    timelineJson: JSON.stringify({ ...JSON.parse(row.timelineJson), ready: now - 1800000 }) } })
  await app.prisma.order.update({ where: { orderNo: waiting }, data: { createdAt: now - 720000 } })
  await api('PATCH', '/settings', { automatic: true, periods: [{ start: '10:00', end: '13:00' }] }, admin)
  await app.notifications.drain()
  fetchImpl.mockClear()
  events.length = 0
  await app.scheduler.runSchedulerTick(now - 1)
  expect(fetchImpl).not.toHaveBeenCalled()
  expect(count('order:status')).toBe(0)
  await Promise.all([app.scheduler.runSchedulerTick(now), app.scheduler.runSchedulerTick(now)])
  await app.notifications.drain()
  expect((await app.prisma.storeConfig.findFirstOrThrow()).open).toBe(false)
  expect(count('store:status')).toBe(1)
  expect(count('order:status')).toBe(1)
  expect(count('queue:updated')).toBeGreaterThan(0)
  expect((await orders()).find(o => o.orderNo === ready)?.timeline.done).toBe(now)
  expect((await app.prisma.order.findUniqueOrThrow({ where: { orderNo: waiting } })).timeoutNotified).toBe(true)
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  expect(fetchImpl.mock.calls[0][1].body).toContain('制作超时')
  await app.scheduler.runSchedulerTick(now + 21 * 3600000)
  expect((await app.prisma.storeConfig.findFirstOrThrow()).open).toBe(true)
})

async function connect(cookie = '', polling = false) {
  const received: [string, unknown][] = []
  const client = io(base, { transports: polling ? ['polling', 'websocket'] : ['websocket'],
    forceNew: true, reconnection: false, autoConnect: false, extraHeaders: cookie ? { Cookie: cookie } : {} })
  sockets.push(client)
  client.onAny((event, data) => received.push([event, data]))
  await new Promise<void>((resolve, reject) => {
    client.once('connect', resolve)
    client.once('connect_error', reject)
    client.connect()
  })
  return { client, received, names: () => received.map(([e]) => e) }
}

it('真实三端按会话分房，公共事件和受限事件逐项核对，后厨可通过 Socket 确认', async () => {
  const [a, k, c] = await Promise.all([connect(admin), connect(kitchen), connect('', true)])
  const res = await submit()
  const order = res.json().order as Order
  const orderNo = order.orderNo
  await vi.waitFor(() => {
    expect(a.names()).toContain('queue:updated')
    expect(k.names()).toContain('order:new')
    expect(c.names()).toContain('queue:updated')
  })
  expect(a.names()).toEqual(['order:new', 'queue:updated'])
  expect(k.names()).toEqual(['order:new'])
  expect(c.names()).toEqual(['queue:updated'])
  c.client.emit('order:ack', { orderNo })
  a.client.emit('order:ack', { orderNo })
  await new Promise(resolve => setTimeout(resolve, 60))
  expect((await orders())[0].status).toBe('submitted')
  k.client.emit('order:ack', { orderNo })
  await vi.waitFor(() => expect(c.names()).toContain('order:status'))
  expect((await orders())[0].status).toBe('received')
  expect((await ack(orderNo)).statusCode).toBe(204)
  const log: SocketPayloads['ai:log'] = { messageId: randomUUID(), at: Date.now(), model: 'local',
    request: { sessionId: randomUUID(), table: 'A1', dineType: 'dine_in', mode: 'standard', message: '点菜', cart: [] },
    tools: [], response: { text: '', items: [], patch: [], quickReplies: [], checkout: false },
    filtered: [], latencyMs: 1, usage: { total_tokens: 1 }, status: 'ok' }
  app.events.publish('ai:log', log)
  app.events.publish('staff:call', { table: 'A1', at: Date.now() })
  app.events.publish('menu:dish_updated', initialMenu[0])
  app.events.publish('words:updated', app.words.dictionary)
  app.events.publish('kds:pin', { revision: Date.now() })
  app.events.publish('store:status', { open: true, notice: '' })
  app.events.publish('menu:reload', { version: 10 })
  await vi.waitFor(() => { for (const client of [a, k, c]) expect(client.names()).toContain('menu:reload') })
  expect(a.names()).toEqual(['order:new', 'queue:updated', 'order:ack', 'order:status', 'queue:updated',
    'ai:log', 'staff:call', 'menu:dish_updated', 'words:updated', 'store:status', 'menu:reload'])
  expect(c.names()).toEqual(['queue:updated', 'order:status', 'queue:updated', 'menu:dish_updated',
    'words:updated', 'store:status', 'menu:reload'])
  expect(k.names()).toEqual(['order:new', 'order:ack', 'order:status', 'staff:call', 'kds:pin', 'store:status', 'menu:reload'])
  for (const client of [a, k, c]) client.client.close()
})

it('测试群发送超时返回 502，业务群发送等待期间仍能确认收单', async () => {
  await configure({ ...config, feishu: '' })
  const pending: FetchImpl = () => new Promise(() => {})
  fetchImpl.mockImplementationOnce(pending).mockImplementationOnce(pending)
  const response = message('wecom', wecom)
  const order = (await submit()).json().order
  await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2))
  expect((await ack(order.orderNo)).statusCode).toBe(204)
  expect(fetchImpl.mock.calls.every(([, init]) => !init.signal?.aborted)).toBe(true)
  expect((await response).statusCode).toBe(502)
  await app.notifications.drain()
  expect(fetchImpl.mock.calls.every(([, init]) => init.signal?.aborted)).toBe(true)
}, 7000)

it('登录后已有连接收到重连信号，换口令和改密使旧终端失去受限广播权限', async () => {
  const handshake = await fetch(base + '/socket.io/?EIO=4&transport=polling')
  const cookie = String(handshake.headers.get('set-cookie')).split(';')[0]
  expect(cookie).toMatch(/^realtime_client=/)
  const { sid } = JSON.parse((await handshake.text()).slice(1))
  await fetch(base + '/socket.io/?EIO=4&transport=polling&sid=' + sid, { method: 'POST', body: '1' })
  const unauth = await connect(cookie)
  const login = await api('POST', '/kds/login', { pin }, cookie)
  expect(login.statusCode).toBe(200)
  await vi.waitFor(() => expect(unauth.client.connected).toBe(false))
  const [a, k] = await Promise.all([connect(admin), connect(kitchen)])
  expect((await api('PUT', '/kds/pin', { pin: '3910' }, admin)).statusCode).toBe(204)
  await vi.waitFor(() => expect(k.names()).toContain('kds:pin'))
  expect((await api('PUT', '/admin/password', { password: randomUUID() }, admin)).statusCode).toBe(204)
  await vi.waitFor(() => expect(a.client.connected || k.client.connected).toBe(false))
  const [staleAdmin, staleKds] = await Promise.all([connect(admin), connect(kitchen)])
  await submit()
  await vi.waitFor(() => {
    expect(staleAdmin.names()).toContain('queue:updated')
    expect(staleKds.names()).toContain('queue:updated')
  })
  expect(staleAdmin.names()).toEqual(['queue:updated'])
  expect(staleKds.names()).toEqual(['queue:updated'])
  staleAdmin.client.close()
  staleKds.client.close()
})
