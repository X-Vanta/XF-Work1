import { randomUUID } from 'node:crypto'
import { mkdir, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { buildApp } from '../app.js'
import { ensureSeeded } from '../../prisma/seed.js'
import { categories, initialMenu, settings, tables } from '../shared/initialMenu.js'
import { dictionary } from '../shared/wordFilter.js'
import type { Menu, Dictionary } from '../shared/types.js'

const root = resolve(process.env.TEMP || process.env.TMP || tmpdir())
const base = join(root, 'xiangkou-m1-test-' + randomUUID())
const file = base + '.db'
const uploadsDir = base + '-uploads'
const events: [string, unknown][] = []
let app: Awaited<ReturnType<typeof buildApp>>
let admin: string
const credentials = { username: 'admin', password: '123456' }
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const image = 'data:image/png;base64,' + png

function request(method: 'GET' | 'POST' | 'PUT' | 'PATCH', path: string, payload?: object, cookie?: string,
  remoteAddress = '127.0.0.1') {
  return app.inject({ method, url: '/api' + path, payload, remoteAddress, headers: cookie ? { cookie } : {} })
}
const menu = async () => (await request('GET', '/menu')).json<Menu>()
const words = async () => (await request('GET', '/words')).json<Dictionary>()
const login = (password = credentials.password) => request('POST', '/admin/login', { ...credentials, password })
function session(res: { headers: { 'set-cookie'?: string | string[] } }) {
  const header = String(res.headers['set-cookie'])
  expect(header).toContain('HttpOnly')
  expect(header).toContain('Path=/')
  expect(header).toContain('SameSite=Lax')
  return header.split(';')[0]
}

beforeAll(async () => {
  vi.stubEnv('NODE_ENV', 'test')
  await mkdir(root, { recursive: true })
  vi.stubEnv('INIT_ADMIN_USER', credentials.username)
  vi.stubEnv('INIT_ADMIN_PASS', credentials.password)
  vi.stubEnv('INIT_KDS_PIN', '1234')
  app = await buildApp({ databaseUrl: 'file:' + file, uploadsDir, secret: randomUUID(),
    events: { publish: (name, data) => events.push([name, data]) } })
  app.get('/api/check-kitchen', { onRequest: app.auth.requireKdsOrAdmin }, async () => ({ ok: true }))
  const result = await login()
  expect(result.statusCode).toBe(200)
  expect(result.headers['set-cookie']).toContain('Max-Age=86400')
  admin = session(result)
}, 30000)

afterAll(async () => {
  vi.unstubAllEnvs()
  await app?.close()
  for (const suffix of ['', '-shm', '-wal', '-journal']) await rm(file + suffix, { force: true })
  if (dirname(uploadsDir) !== root || !uploadsDir.startsWith(join(root, 'xiangkou-m1-test-'))) throw Error('临时目录不匹配')
  await rm(uploadsDir, { recursive: true, force: true, maxRetries: 3 })
})

it('首启建表、填充完整菜单与内置词库，再次初始化保留原数据', async () => {
  const config = await app.prisma.storeConfig.findFirstOrThrow()
  expect(config.kdsPinHash).toMatch(/^scrypt-v1/)
  expect((await app.prisma.adminUser.findFirstOrThrow()).passwordHash).toMatch(/^scrypt-v1/)
  await ensureSeeded(app.prisma)
  expect(await app.prisma.storeConfig.findFirst()).toEqual(config)
  const data = await menu()
  expect(data.dishes).toHaveLength(22)
  expect(data.tables).toHaveLength(12)
  expect(data.categories).toHaveLength(4)
  const dishes = initialMenu.map(d => ({ ...d, category: categories.find(c => c.id === d.categoryId)!.name }))
  expect(data).toEqual({ categories, dishes, settings, tables, version: 1 })
  const dict = await words()
  expect(dict.whitelist).toEqual(dictionary.whitelist)
  expect(dict.rules).toEqual(dictionary.rules.map(rule => ({ ...rule, disabled: false })))
  expect(await app.prisma.$queryRaw`PRAGMA journal_mode`).toEqual([{ journal_mode: 'wal' }])
  expect(await app.prisma.$queryRaw`PRAGMA busy_timeout`).toEqual([{ timeout: 5000n }])
  expect(await app.prisma.$queryRaw`PRAGMA foreign_keys`).toEqual([{ foreign_keys: 1n }])
})

it('未登录或签名无效的写操作统一拒绝', async () => {
  for (const [method, path] of [['PATCH', '/dishes/1'], ['PATCH', '/settings'], ['PUT', '/words'],
    ['PUT', '/menu'], ['PUT', '/admin/password'], ['PUT', '/kds/pin'], ['POST', '/admin/logout']] as const) {
    const res = await request(method, path, {})
    expect(res.statusCode).toBe(401)
    expect(res.json()).toEqual({ code: 'AUTH_EXPIRED', message: '登录已过期，请重新登录' })
  }
  expect((await request('PATCH', '/settings', { open: false }, admin + 'x')).statusCode).toBe(401)
})

it('连续五次失败锁定账号 60 秒，解锁后允许记住登录七天', async () => {
  const start = Date.now()
  for (let i = 0; i < 5; i++) expect((await login('wrong')).statusCode).toBe(401)
  const { lockedUntil } = await app.prisma.adminUser.findFirstOrThrow()
  expect(Number(lockedUntil)).toBeGreaterThanOrEqual(start + 60000)
  expect(Number(lockedUntil)).toBeLessThanOrEqual(Date.now() + 60000)
  expect((await login()).json().code).toBe('ACCOUNT_LOCKED')
  await app.prisma.adminUser.update({ where: { id: 1 }, data: { lockedUntil: Date.now() - 1 } })
  const res = await request('POST', '/admin/login', { ...credentials, remember: true })
  expect(res.json()).toEqual({ ok: true })
  expect(res.headers['set-cookie']).toContain('Max-Age=604800')
  expect(session(res)).toMatch(/^admin_session=/)
  const logout = await request('POST', '/admin/logout', {}, session(res))
  expect(logout.statusCode).toBe(204)
  expect(logout.headers['set-cookie']).toContain('admin_session=;')
})

it('改密后旧终端立即失效，当前终端获得有效新会话', async () => {
  const old = admin
  expect((await request('PUT', '/admin/password', { password: '12345' }, admin)).statusCode).toBe(400)
  const password = randomUUID()
  const changed = await request('PUT', '/admin/password', { password }, admin)
  expect(changed.statusCode).toBe(204)
  admin = session(changed)
  expect((await request('GET', '/check-kitchen', undefined, old)).statusCode).toBe(401)
  expect((await request('GET', '/check-kitchen', undefined, admin)).statusCode).toBe(200)
  expect((await login()).statusCode).toBe(401)
  expect((await login(password)).statusCode).toBe(200)
})

it('后厨凭据与管理员隔离，换口令后原后厨屏需重新登录', async () => {
  const res = await request('POST', '/kds/login', { pin: '1234' })
  const kitchen = session(res)
  expect(kitchen).toMatch(/^kds_session=/)
  expect(res.headers['set-cookie']).toContain('Max-Age=86400')
  expect((await request('GET', '/check-kitchen', undefined, kitchen)).statusCode).toBe(200)
  expect((await request('PATCH', '/settings', {}, kitchen)).statusCode).toBe(401)
  expect((await request('PUT', '/kds/pin', { pin: '12ab' }, admin)).statusCode).toBe(400)
  expect((await request('PUT', '/kds/pin', { pin: '0057' }, admin)).statusCode).toBe(204)
  const config = await app.prisma.storeConfig.findFirstOrThrow()
  expect(events.at(-1)).toEqual(['kds:pin', { revision: Number(config.kdsPinRevision) }])
  expect((await request('GET', '/check-kitchen', undefined, kitchen)).statusCode).toBe(401)
  expect((await request('POST', '/kds/login', { pin: '1234' })).statusCode).toBe(401)
  expect((await request('POST', '/kds/login', { pin: '0057' })).statusCode).toBe(200)
})

it('两种登录均按来源地址每分钟限流十次', async () => {
  for (const path of ['/admin/login', '/kds/login']) {
    for (let i = 0; i < 11; i++) {
      const res = await request('POST', path, { username: 'unknown', password: 'x' }, undefined, '192.0.2.10')
      expect(res.statusCode).toBe(i < 10 ? 401 : 429)
    }
  }
})

it('行内改价和售罄返回完整菜品，校验失败不改版本与事件', async () => {
  const before = await menu()
  const patch = (value: object) => request('PATCH', '/dishes/1', value, admin)
  const updated = await patch({ price: 2001, soldOut: true })
  expect(updated.json()).toEqual({ ...before.dishes[0], price: 2001, soldOut: true })
  expect(events.at(-1)).toEqual(['menu:dish_updated', updated.json()])
  const count = events.length
  for (const data of [{ price: -1 }, { price: 1.5 }, { name: before.dishes[1].name }]) {
    expect((await patch(data)).statusCode).toBe(400)
  }
  for (const field of ['description', 'name', 'elderDescription', 'tags', 'aliases']) {
    const bad = '全城最正宗、降火'
    const res = await patch({ [field]: ['tags', 'aliases'].includes(field) ? [bad] : bad })
    expect(res.statusCode).toBe(400)
    expect(res.json()).toEqual({ code: 'WORD_BLOCKED', message: '描述里还有违禁词，改完才能保存' })
  }
  expect(events.length).toBe(count)
  expect((await menu()).version).toBe(before.version + 1)
})

it('整包保存图片和缩略图，按排序及分类名返回，静态访问与原文件相同', async () => {
  const draft = await menu()
  draft.categories[0].name = '手工面食'
  draft.categories.reverse()
  draft.dishes[0].image = draft.dishes[0].thumbnail = image
  draft.dishes.reverse()
  draft.settings.packFee = -1
  const res = await request('PUT', '/menu', draft, admin)
  expect(res.statusCode).toBe(204)
  const saved = await menu()
  expect(saved.version).toBe(draft.version + 1)
  expect(events.at(-1)).toEqual(['menu:reload', { version: saved.version }])
  expect(saved.settings.packFee).toBe(settings.packFee)
  expect(saved.categories[0].name).toBe('手工面食')
  const first = saved.dishes[0]
  expect(first.category).toBe('手工面食')
  expect(first.image).toMatch(/^\/uploads\/dishes\/1-[a-f0-9]+\.png$/)
  expect(first.thumbnail).toBe(first.image)
  const bytes = Buffer.from(png, 'base64')
  expect(await readFile(join(uploadsDir, first.image!.slice('/uploads/'.length)))).toEqual(bytes)
  const download = await app.inject({ url: first.image! })
  expect(download.statusCode).toBe(200)
  expect(download.headers['content-type']).toContain('image/png')
  expect(download.rawPayload).toEqual(bytes)
  await ensureSeeded(app.prisma)
  expect(await menu()).toEqual(saved)
})

it('整包拒绝删除有菜分类、重名、违规文案、非法加价和伪造图片，保持原菜单', async () => {
  const before = await menu()
  const count = events.length
  const changes: ((draft: Menu) => void)[] = [
    m => { m.categories.shift(); m.dishes = m.dishes.filter(d => d.categoryId !== 1) },
    m => { m.dishes[0].name = m.dishes[1].name },
    m => { m.categories[0].name = m.categories[1].name },
    m => { m.tables[0].id = 'takeaway' },
    m => { m.dishes[0].aliases = ['降火'] },
    m => { m.dishes[0].price = -1 },
    m => { m.dishes[0].specs[0].options[1].name = '小份' },
    m => { m.dishes[0].specs[0].options[0].name = '大|小' },
    m => { m.dishes[0].specs[0].options[0].name = '大+小' },
    m => { m.dishes[0].specs[0].options[0].extraFen = 9901 },
    m => { m.dishes[0].image = image.replace('png', 'jpeg') },
    m => { m.dishes[0].thumbnail = 'data:image/png;base64,!!!' },
    m => { m.dishes[0].image = 'data:image/png;base64,' + Buffer.alloc(5 * 1024 * 1024 + 1).toString('base64') },
  ]
  for (const change of changes) {
    const draft = structuredClone(before)
    change(draft)
    const response = await request('PUT', '/menu', draft, admin)
    expect(response.statusCode).toBe(400)
  }
  expect(await menu()).toEqual(before)
  expect(events.length).toBe(count)
})

it('销量仅汇总营业日内未取消订单，活动订单保护桌台', async () => {
  const bizDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date()).replaceAll('-', '')
  for (const [i, status] of ['submitted', 'done', 'cancelled', 'received'].entries()) {
    const orderNo = bizDate + '-' + (100 + i)
    await app.prisma.order.create({ data: { orderNo, pickupNo: String(100 + i), idempotencyKey: orderNo,
      requestHash: randomUUID(), table: i === 3 ? 'A2' : 'A1', dineType: 'dine_in', status,
      packFee: 0, totalFen: (i + 1) * 1800, remark: '', timelineJson: '{}', createdAt: Date.now(),
      bizDate: i === 3 ? '20200101' : bizDate,
      items: { create: { dishId: 1, name: '牛肉拉面', specKey: '小份|不辣', qty: i + 1, price: 1800, remark: '', unit: '碗' } } } })
  }
  expect((await request('GET', '/menu/hot')).json()).toEqual({ 1: 3 })
  const draft = await menu()
  draft.tables.shift()
  for (const status of ['submitted', 'received', 'cooking', 'ready']) {
    await app.prisma.order.update({ where: { orderNo: bizDate + '-100' }, data: { status } })
    expect((await request('PUT', '/menu', draft, admin)).json().code).toBe('TABLE_IN_USE')
  }
  await app.prisma.order.update({ where: { orderNo: bizDate + '-100' }, data: { status: 'done' } })
  expect((await request('PUT', '/menu', draft, admin)).statusCode).toBe(204)
  expect((await menu()).tables).toEqual(draft.tables)
})

it('校验公告、打包费、时段和提醒阈值，禁止更新内部字段', async () => {
  const patch = (fields: object) => request('PATCH', '/settings', fields, admin)
  const before = await menu()
  expect((await patch({ notice: '限时抢购，最便宜' })).json().code).toBe('WORD_BLOCKED')
  const lunch = { start: '10:00', end: '14:00' }
  for (const fields of [{ packFee: -1 }, { packFee: 1.5 }, { urgentMinutes: 8 }, { warnMinutes: 12 }, { recommendationLimit: 7 },
    { periods: [] }, { periods: [lunch, { start: '13:00', end: '16:00' }] },
    { periods: [{ start: '18:00', end: '17:00' }] }, { openTime: '25:00' }, { kdsPinHash: 'x' }]) {
    expect((await patch(fields)).statusCode).toBe(400)
  }
  const fields = { notice: '周一休息', packFee: 220, periods: [lunch, { start: '14:00', end: '21:00' }] }
  const res = await patch(fields)
  expect(res.statusCode).toBe(200)
  expect(res.json()).toEqual({ ...before.settings, ...fields })
  expect(events.at(-1)).toEqual(['store:status', res.json()])
  expect((await menu()).version).toBe(before.version + 1)
})

it('保护内置规则与白名单，启停和自定义词条持久化后立即生效', async () => {
  const original = await words()
  const save = (data: Dictionary) => request('PUT', '/words', data, admin)
  for (const change of ['remove', 'edit', 'allow']) {
    const draft = structuredClone(original)
    if (change === 'remove') draft.rules.shift()
    if (change === 'edit') draft.rules[0].suggestion = '修改'
    if (change === 'allow') draft.whitelist.pop()
    expect((await save(draft)).statusCode).toBe(400)
  }
  expect(await words()).toEqual(original)
  const next = structuredClone(original)
  next.rules[0].disabled = true
  next.rules.push({ word: '新鲜出锅', category: 'custom', suggestion: '删除' })
  next.whitelist.push('新鲜出锅时间')
  expect((await save(next)).statusCode).toBe(204)
  expect(events.at(-1)).toEqual(['words:updated', next])
  expect((await request('PATCH', '/dishes/2', { description: '新鲜出锅' }, admin)).json().code).toBe('WORD_BLOCKED')
  expect((await request('PATCH', '/settings', { notice: '新鲜出锅时间' }, admin)).statusCode).toBe(200)
  await app.words.load()
  expect((await words()).rules[0].disabled).toBe(true)
  expect(() => app.words.checkText('新鲜出锅')).toThrow()
  expect(() => app.words.checkText('最香')).not.toThrow()
  expect((await save(original)).statusCode).toBe(204)
  expect(() => app.words.checkText('新鲜出锅')).not.toThrow()
  expect(() => app.words.checkText('最香')).toThrow()
})

it('整包保存允许同一事务交换菜名，保留店主有意清空的菜品列表', async () => {
  const draft = await menu()
  const [first, second] = draft.dishes
  const previous = first.name
  first.name = second.name
  second.name = previous
  expect((await request('PUT', '/menu', draft, admin)).statusCode).toBe(204)
  expect((await menu()).dishes.slice(0, 2)).toEqual([first, second])
  draft.dishes = []
  expect((await request('PUT', '/menu', draft, admin)).statusCode).toBe(204)
  await ensureSeeded(app.prisma)
  expect((await menu()).dishes).toEqual([])
})
