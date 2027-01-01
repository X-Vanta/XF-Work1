import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
const dir = 'test-results'
mkdirSync(dir, { recursive: true })
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: [
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    '--disable-gpu',
    '--disable-crash-reporter',
    '--disable-breakpad',
    '--disable-background-networking',
    '--disable-component-update',
    '--no-first-run',
    '--disable-sync',
  ],
})
const ctx = await browser.newContext({
  viewport: { width: 375, height: 812 },
  isMobile: true,
  hasTouch: true,
  permissions: ['microphone'],
  locale: 'zh-CN',
})
await ctx.route('https://fonts.**/*', (r) => r.abort())
await ctx.route(/^https:\/\/fonts\./, (r) => r.abort())
const errors = []
ctx.on('page', (p) => {
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e)
  })
  p.on('console', (m) => {
    if (m.type() === 'warning' && !m.text().includes('vibrate')) console.log(m.text().slice(0, 250))
  })
})
const p = await ctx.newPage()
p.setDefaultTimeout(10000)
const url = process.env.CUSTOMER_TEST_URL ?? 'http://localhost:5173'
const shot = async (name) => {
  await p.waitForTimeout(680)
  await p.screenshot({ path: dir + '/' + name + '.png' })
}
const click = async (text) => p.getByText(text, { exact: true }).filter({ visible: true }).first().click()
const check = async (text) => p.getByText(text, { exact: false }).filter({ visible: true }).first().waitFor()
const add = async (name) =>
  p
    .getByRole('button', { name: '加一份' + name, exact: true })
    .first()
    .click()
const go = async (path) => {
  await p.goto(url + path, { waitUntil: 'domcontentloaded' })
  await p.locator('#app > section').first().waitFor()
}
try {
  await go('/?t=A3')
  await check('A3 桌 · 扫码即点，现做热食')
  await p.locator('.brand .seal').evaluate((node) => Promise.all(node.getAnimations().map((a) => a.finished)))
  await shot('welcome')
  await click('堂食')
  await check('牛肉拉面')
  await shot('menu')
  await click('选规格')
  await p.locator('.sheet').waitFor()
  await shot('dish')
  await p.locator('.sheet .chip').filter({ hasText: '大份' }).click()
  await click('不要香菜')
  await p.locator('.sheet .add').click()
  await click('小吃凉菜')
  await add('卤蛋')
  await add('卤蛋')
  await click('选好了')
  await check('去结算')
  await shot('cart')
  await click('去结算')
  await check('确认下单')
  await shot('checkout')
  const other = await ctx.newPage()
  await other.goto(url + '/', { waitUntil: 'domcontentloaded' })
  await other.evaluate(async () => {
    const src = await (await fetch('/src/store.ts')).text()
    const path = src.match(/from "([^"]+shared\/index\.ts[^"]*)"/)?.[1]
    if (!path) throw Error(src.slice(0, 450))
    const module = await import(path)
    window.bus = module.bus
    window.events = []
    for (const name of [
      'ai:log',
      'menu:dish_updated',
      'order:new',
      'order:ack',
      'order:status',
      'staff:call',
      'order:reminded',
      'queue:updated',
    ])
      window.bus.on(name, (data) => window.events.push([name, data]))
  })
  await other.evaluate(() => window.bus.updateDish(1, { price: 2000 }))
  await check('菜品或费用有变化')
  await shot('price')
  await click('确认下单')
  await check('001')
  await check('已送达后厨')
  await shot('order')
  await click('催一下单')
  await check('已催单 1 次')
  await other.waitForFunction(() => window.events.some(([name]) => name === 'order:reminded'))
  await p.reload()
  await check('已催 ')
  await click('叫店员')
  await check('已叫 ')
  await other.evaluate(() =>
    window.bus.setStatus(window.events.find(([n]) => n === 'order:new')[1].orderNo, 'ready'),
  )
  await check('马上为你端上')
  await click('加菜')
  await check('牛肉拉面')
  await p.locator('.search button').first().click()
  await p.locator('input').fill('nrlm')
  await p.locator('.full .dish').first().waitFor()
  assert.equal(await p.locator('.full .dish').count(), 1)
  await click('取消')
  await add('炸酱面')
  await add('青菜肉丝面')
  await click('选好了')
  await click('去结算')
  await check('确认下单')
  await other.evaluate(() => {
    window.leave = window.bus.registerKds()
    return window.bus.updateDish(5, { soldOut: true })
  })
  await check('已售罄，点此移除')
  await p.getByRole('button', {name:/已售罄，点此移除/}).click()
  await click('确认下单')
  await check('002')
  await p.waitForTimeout(2250)
  await check('正在送往后厨')
  const order = await other.evaluate(async () => {
    const o = (await window.bus.getOrders())[0]
    await window.bus.ack(o.orderNo)
    window.leave()
    return o
  })
  assert.equal(order.totalFen, 1500)
  assert.ok(order.parentNo)
  await check('已送达后厨')
  await click('回菜单')
  await p.locator('.table').click()
  await click('我的订单')
  await check('002')
  console.log('Live price/sold-out, reminder cooldown, independent ack, queue, ready, staff, add-on, pinyin, order history OK')
  await go('/ai?debug=1')
  await click('不要香菜')
  await p.reload()
  await p.getByRole('button',{name:'不要香菜',pressed:true}).waitFor()
  await click('不要香菜')
  await check('问问小馆')
  await shot('ai')
  const send = async (q) => {
    await p.locator('textarea').fill(q)
    await p.getByRole('button', { name: '发送', exact: true }).click()
  }
  await send('两个人，一百以内，不要辣')
  await check('整套加入')
  await shot('aiSet')
  assert.equal(await p.locator('.tool').count(),0)
  assert.equal(await p.locator('.carousel .card').count(), 4)
  await p.getByText('整套加入').click()
  await click('撤销')
  await p.getByText('整套加入').click()
  await send('下单吧')
  await check('确认下单')
  await p.getByRole('button', { name: '返回', exact: true }).click()
  await p.locator('.table').click()
  await click('切换长辈模式')
  await check('返回标准模式')
  await shot('elder')
  const hold = async () => {
    const b = await p.locator('.dock .hold').boundingBox()
    await p.mouse.move(b.x + b.width / 2, b.y + 25)
    await p.mouse.down()
    await check('我在听')
    await p.waitForTimeout(900)
    await shot('recording')
    await p.mouse.up()
    await check('试说选项')
  }
  await hold()
  await click('要一碗牛肉面，不要香菜')
  await check('不对，重说')
  await shot('voice')
  await click('不对，重说')
  await click('不了')
  await hold()
  await click('来碗面')
  await check('哪一种面')
  await p.locator('.voice .choice').first().click()
  await check('对，就这样')
  await p.locator('.voice .primary').click()
  await click('点好了')
  await check('念给我听')
  await shot('elderConfirm')
  assert.equal((await p.locator('body').innerText()).includes('¥'), false)
  await click('就这样下单')
  await check('请记住这个号')
  await shot('elderStatus')
  console.log('AI streaming, undo, checkout, shared cart, MediaRecorder, ASR fallback, retry, elder order OK')
  await other.bringToFront()
  const logs = await other.evaluate(async () => ({
    logs: await window.bus.getLogs(),
    events: window.events.map(([name]) => name),
  }))
  assert.ok(logs.logs.length >= 4)
  assert.ok(logs.events.includes('ai:log'))
  assert.ok(logs.logs.some((log) => log.tools.some((t) => t.name === 'recommend_dishes')))
  assert.ok(logs.events.includes('queue:updated') && logs.events.includes('staff:call'))
  await p.bringToFront()
  await other.evaluate(async () => {
    const order = (await window.bus.getOrders())[0]
    await window.bus.setStatus(order.orderNo, 'ready')
  })
  await check('做好了 · ')
  console.log('A08 log broadcast, tool chain, ready overlay OK')

  await other.close()
  await p.evaluate(() => {
    localStorage.clear()
    sessionStorage.clear()
  })
  await p.emulateMedia({ reducedMotion: 'reduce' })

  await go('/?t=Z99')
  await check('这个桌码好像不对')
  await click('直接打包点餐')
  await check('牛肉拉面')
  await click('选规格')
  await p.locator('.sheet').waitFor()
  await p.goBack()
  await p.locator('.sheet').waitFor({ state: 'hidden' })
  await click('选规格')
  await p.locator('.sheet .grip').waitFor()
  await p.waitForTimeout(360)
  const grip = await p.locator('.sheet .grip').boundingBox()
  await p.mouse.move(grip.x + 10, grip.y + 2)
  await p.mouse.down()
  await p.mouse.move(grip.x + 10, grip.y + 165, { steps: 6 })
  await p.mouse.up()
  await p.locator('.sheet').waitFor({ state: 'hidden' })
  await click('选规格')
  await p.locator('.sheet .chip').filter({ hasText: '大份' }).click()
  await p.locator('.sheet .add').click()
  await add('卤蛋')
  await add('卤蛋')
  await click('选好了')
  await check('打包费')
  assert.ok((await p.locator('.sheet .foot').innerText()).includes('29'))
  await p.locator('.sheet').getByRole('button', { name: '减一份牛肉拉面' }).click()
  await click('撤销')
  await check('去结算')
  await click('清空')
  await p.locator('.mask').getByText('取消').click()
  await click('去结算')
  await check('确认下单')
  await ctx.setOffline(true)
  await check('网络断了')
  await ctx.setOffline(false)
  await click('确认下单')
  await check('取餐号')
  await go('/')
  await click('堂食')
  await click('B2')
  await click('就坐这桌')
  await check('B2 桌')
  for (const width of [320, 375, 430, 768]) {
    await p.setViewportSize({ width, height: 720 })
    await shot('width' + width)
    const sizes = await p.evaluate(() => [
      document.body.scrollWidth,
      document.querySelector('#app').clientWidth,
      document.querySelector('main').scrollWidth,
    ])
    assert.equal(sizes[0], width)
    assert.equal(sizes[1], Math.min(480, width))
    assert.equal(sizes[2], sizes[1])
  }
  await p.setViewportSize({ width: 320, height: 640 })
  await add('卤蛋')
  await p.locator('.table').click()
  await click('切换长辈模式')
  await check('按住说话点菜')
  await shot('narrow')
  const widths = await p.evaluate(() =>
    Array.from(document.querySelectorAll('button'))
      .filter((b) => b.clientHeight < 54 || b.clientWidth < 54)
      .map((b) => [b.textContent, b.clientWidth, b.clientHeight]),
  )
  assert.deepEqual(widths, [])
  const control = await ctx.newPage()
  await control.goto(url + '/', { waitUntil: 'domcontentloaded' })
  await control.evaluate(async () => {
    const src = await (await fetch('/src/store.ts')).text()
    const path = src.match(/from "([^"]+shared\/index\.ts[^"]*)"/)?.[1]
    if (!path) throw Error(src.slice(0, 450))
    window.bus = (await import(path)).bus
    await window.bus.updateDish(13, { soldOut: true })
  })
  await check('刚卖完了')
  await check('还没点菜')
  await control.evaluate(() => window.bus.updateSettings({ open: false }))
  await check('今天已经打烊了')
  assert.equal(await p.locator('.dock').count(), 0)
  console.log(
    'Invalid code, history back, manual table, takeaway 29, undo, offline, responsive and store status OK',
  )
  assert.deepEqual(errors, [])
  console.log('Browser checks passed')
} catch (e) {
  console.error(p.url(), (await p.locator('body').innerText()).slice(0, 550))
  await shot('failure')
  throw e
} finally {
  await browser.close()
}
