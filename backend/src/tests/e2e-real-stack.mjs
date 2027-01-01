import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = resolve(fileURLToPath(new URL('.', import.meta.url)))
const backend = resolve(here, '../..')
const repo = resolve(backend, '..')
const frontend = join(repo, 'frontend')
const tempBase = resolve(process.env.TEMP || process.env.TMP || tmpdir())
const tempRoot = await mkdtemp(join(tempBase, 'xiangkou-e2e-'))
const dbFile = join(tempRoot, 'xiangkou.db')
const uploads = join(tempRoot, 'uploads')
const secret = 'xiangkou-e2e-secret-012345678901234567890123'

let llmServer
let appProcess
let browser
let expectingCheckoutConflict = false
const contexts = []
const dailyInsight = {
  headline: '堂食经营复盘',
  highlights: ['面食已有堂食成交。'],
  prepAdvice: ['开餐前核对面条余量。'],
  operationsAdvice: ['按小时订单分布安排人手。'],
  menuAdvice: ['观察牛肉拉面的复购情况。'],
}

async function freePort() {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = server.address().port
  await new Promise(resolveClose => server.close(resolveClose))
  return port
}

function sseFrame(value) {
  return `data: ${JSON.stringify(value)}\n\n`
}

function buildSseStream(body) {
  const messages = Array.isArray(body.messages) ? body.messages : []
  const hasTools = Array.isArray(body.tools) && body.tools.length > 0
  const hasToolResult = messages.some(item => item.role === 'tool')
  const calledRecommend = messages.some(
    item => Array.isArray(item.tool_calls) && item.tool_calls.some(call => call.function?.name === 'recommend_dishes'),
  )
  const isDescription = messages.some(
    item => item.role === 'system' && String(item.content ?? '').includes('菜单文案编辑'),
  )

  if (hasTools && !hasToolResult) {
    return [
      sseFrame({
        choices: [
          {
            delta: {
              tool_calls: [{ index: 0, id: 'call_menu_1', type: 'function', function: { name: 'get_menu', arguments: '{}' } }],
            },
          },
        ],
      }),
      sseFrame({
        choices: [{ delta: {}, finish_reason: 'tool_calls' }],
        usage: { prompt_tokens: 180, completion_tokens: 12, total_tokens: 192 },
      }),
      'data: [DONE]\n\n',
    ].join('')
  }

  if (hasTools && hasToolResult && !calledRecommend) {
    const args = JSON.stringify({
      title: '推荐',
      items: [
        { dishId: 2, qty: 1, reason: '汤头酸甜' },
        { dishId: 12, qty: 1, reason: '现包现煎' },
      ],
      quickReplies: ['再便宜点', '换一套'],
    })
    return [
      sseFrame({
        choices: [
          {
            delta: {
              tool_calls: [
                { index: 0, id: 'call_rec_1', type: 'function', function: { name: 'recommend_dishes', arguments: args } },
              ],
            },
          },
        ],
      }),
      sseFrame({
        choices: [{ delta: {}, finish_reason: 'tool_calls' }],
        usage: { prompt_tokens: 420, completion_tokens: 36, total_tokens: 456 },
      }),
      'data: [DONE]\n\n',
    ].join('')
  }

  const text = isDescription
    ? '全城最好的手艺，清汤牛骨慢火熬底，手工拉面配薄切牛肉。'
    : '两个人不吃辣，配了一碗番茄鸡蛋面和一份煎饺，你看看合不合口味。'

  return [
    ...[...text].map(ch => sseFrame({ choices: [{ delta: { content: ch } }] })),
    sseFrame({
      choices: [{ delta: {}, finish_reason: 'stop' }],
      usage: { prompt_tokens: 460, completion_tokens: text.length, total_tokens: 460 + text.length },
    }),
    'data: [DONE]\n\n',
  ].join('')
}

async function startLlm() {
  llmServer = createServer((req, res) => {
    if (req.method !== 'POST' || !req.url?.endsWith('/chat/completions')) {
      res.writeHead(404, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'not found' }))
      return
    }
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => {
      let body = {}
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      } catch {}
      if (!body.stream) {
        const isReview = body.messages?.some(message =>
          message.role === 'user' && message.content.includes('今日全店经营复盘') && message.content.includes('牛肉拉面'),
        )
        const reply = isReview ? JSON.stringify(dailyInsight) : '你好，想吃点什么？'
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
        res.end(
          JSON.stringify({
            choices: [{ index: 0, message: { role: 'assistant', content: reply }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 24, completion_tokens: reply.length, total_tokens: 24 + reply.length },
          }),
        )
        return
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      })
      res.end(buildSseStream(body))
    })
  })
  llmServer.listen(0, '127.0.0.1')
  await once(llmServer, 'listening')
  return llmServer.address().port
}

async function waitForHttp(url, predicate, timeout = 30000) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    if (appProcess.exitCode !== null || appProcess.signalCode !== null) {
      throw new Error(`Backend exited before readiness: ${appProcess.exitCode ?? appProcess.signalCode}`)
    }
    try {
      const response = await fetch(url)
      if (predicate(response)) return response
    } catch {}
    await new Promise(r => setTimeout(r, 150))
  }
  throw new Error(`Timed out waiting for ${url}`)
}

async function createDeviceContext(viewport) {
  if (!browser) {
    const playwrightPath = join(frontend, 'node_modules', 'playwright', 'index.mjs')
    await access(playwrightPath)
    const playwright = await import(pathToFileURL(playwrightPath).href)
    browser = await playwright.chromium.launch({
      headless: true,
      executablePath: process.env.CHROMIUM_PATH,
      args: [
        '--disable-gpu',
        '--disable-crash-reporter',
        '--disable-breakpad',
        '--disable-background-networking',
        '--disable-component-update',
        '--no-first-run',
        '--disable-sync',
      ],
    })
  }
  const ctx = await browser.newContext({ viewport, locale: 'zh-CN', serviceWorkers: 'block' })
  await ctx.route(/^https:\/\/fonts\./, route => route.fulfill({ status: 200, body: '', contentType: 'text/css' }))
  await ctx.addInitScript(() => {
    window.print = () => document.documentElement.setAttribute('data-print-invoked', 'true')
  })
  contexts.push(ctx)
  return ctx
}

function monitorPage(page, label) {
  const errors = []
  page.setDefaultTimeout(15000)
  page.on('console', msg => {
    if (msg.type() !== 'error') return
    const text = msg.text()
    if (
      label === 'customer' &&
      expectingCheckoutConflict &&
      text.includes('the server responded with a status of 409')
    ) {
      return
    }
    errors.push(`${label}:console:${text}`)
  })
  page.on('pageerror', err => errors.push(`${label}:pageerror:${err.message}`))
  page.on('response', res => {
    if (res.status() >= 500) errors.push(`${label}:5xx:${res.status()} ${res.url()}`)
  })
  return errors
}

async function clickButton(page, name) {
  await page.getByRole('button', { name, exact: true }).filter({ visible: true }).first().click()
}

async function waitText(page, str, timeout = 15000) {
  await page.getByText(str, { exact: false }).filter({ visible: true }).first().waitFor({ timeout })
}

async function holdKdsButton(page, name) {
  const el = page.getByRole('button', { name, exact: true }).filter({ visible: true }).first()
  await el.click({ delay: 220 })
}

async function checkKitchenStock(kds, customer) {
  const dish = customer.locator('.dish').filter({ hasText: '牛肉拉面' })
  const drawer = kds.getByRole('dialog', { name: '估清菜品' })
  const toggle = drawer.getByRole('button', { name: /牛肉拉面/ })
  await dish.getByText('选规格').waitFor()
  await kds.getByRole('button', { name: /^估清 ·/ }).click()
  await drawer.waitFor()
  await toggle.getByText('按住估清').waitFor()
  await toggle.click({ delay: 220 })
  await toggle.getByText('按住恢复').waitFor()
  await dish.getByText('今日已售完').waitFor({ timeout: 5000 })
  const picture = await dish.locator('.picture.sold').elementHandle()
  await customer.waitForFunction(element => getComputedStyle(element).filter === 'grayscale(1)', picture)
  await toggle.click({ delay: 220 })
  await toggle.getByText('按住估清').waitFor()
  await dish.getByText('选规格').waitFor({ timeout: 5000 })
  await customer.waitForFunction(element => getComputedStyle(element).filter === 'none', picture)
  await drawer.getByRole('button', { name: '关闭', exact: true }).click()
  await drawer.waitFor({ state: 'hidden' })
}

async function checkAlerts(customer, kds) {
  const banner = kds.getByRole('status').getByRole('button').filter({ hasText: 'A3 桌' })
  const ticket = kds.locator('.ticket').filter({ hasText: '牛肉拉面' })
  await clickButton(customer, '催一下单')
  await waitText(customer, '已催单 1 次')
  assert.ok(await customer.getByRole('button', { name: /已催 \d+s/ }).isDisabled())
  const reminder = banner.filter({ hasText: '顾客催单 ×1' })
  await reminder.waitFor({ timeout: 5000 })
  await ticket.getByText('催单 ×1', { exact: true }).waitFor({ timeout: 5000 })
  await reminder.click()
  await reminder.waitFor({ state: 'hidden' })
  await ticket.getByText('催单 ×1', { exact: true }).waitFor()
  await clickButton(customer, '叫店员')
  const call = banner.filter({ hasText: '呼叫服务员' })
  await call.waitFor({ timeout: 5000 })
  await call.click()
  await call.waitFor({ state: 'hidden' })
}

async function transferTable(admin, customer, kds, base) {
  await admin.goto(`${base}/admin/orders`, { waitUntil: 'domcontentloaded' })
  const row = admin.getByRole('row').filter({ hasText: '牛肉拉面' })
  await row.getByText('A3 桌').waitFor()
  await clickButton(row, '详情')
  const drawer = admin.getByRole('dialog', { name: '订单详情' })
  await waitText(drawer, '催单 1 次')
  await drawer.locator('.el-select__wrapper').click()
  await admin.getByRole('option', { name: 'A1 桌', exact: true }).click()
  await clickButton(drawer, '换桌')
  await waitText(admin, '确认换到 A1 桌')
  await clickButton(admin, '确定')
  await row.getByText('A1 桌').waitFor()
  await waitText(customer, '换桌：A3 桌 → A1 桌', 5000)
  assert.equal(await customer.evaluate(() => sessionStorage.table), 'A1')
  await kds.locator('.ticket').filter({ hasText: '牛肉拉面' }).getByText('A1 桌').waitFor({ timeout: 5000 })
}

async function checkDashboard(admin, base) {
  await admin.goto(`${base}/admin/`, { waitUntil: 'domcontentloaded' })
  await waitText(admin, 'AI 点单渗透率')
  await waitText(admin, '后厨平均出餐耗时')
  await waitText(admin, '24 小时订单分布')
  const hours = admin.locator('.hours > div')
  assert.equal(await hours.count(), 24)
  assert.equal(await hours.locator('small:first-child').allTextContents().then(values => values.join('')), '1')
  const categories = admin.locator('section').filter({ has: admin.getByRole('heading', { name: /分类营收占比/ }) })
  await waitText(categories, '面食')
  await waitText(categories, '¥ 21')
  const advisor = admin.locator('.advisor')
  await waitText(advisor, 'AI 经营参谋')
  const [response] = await Promise.all([
    admin.waitForResponse(`${base}/api/ai/insights`),
    clickButton(advisor, '今日复盘'),
  ])
  assert.equal(response.status(), 200)
  assert.equal((await response.json()).source, 'llm')
  await advisor.getByRole('heading', { name: dailyInsight.headline }).waitFor()
  for (const line of Object.values(dailyInsight).flat()) await waitText(advisor, line)
}

async function checkBackup(admin, base) {
  const response = await admin.evaluate(async () => {
    const result = await fetch('/api/admin/backup/export')
    const bytes = new Uint8Array(await result.arrayBuffer())
    return {
      status: result.status,
      disposition: result.headers.get('content-disposition'),
      signature: String.fromCharCode(...bytes.subarray(0, 16)),
    }
  })
  assert.equal(response.status, 200)
  assert.match(response.disposition ?? '', /^attachment;.*\.db/)
  assert.equal(response.signature, 'SQLite format 3\0')
}

async function pageApi(page, path, init = {}) {
  return page.evaluate(
    async ({ path, init }) => {
      const response = await fetch('/api' + path, { credentials: 'same-origin', ...init })
      const text = await response.text()
      let body
      try {
        body = text ? JSON.parse(text) : undefined
      } catch {
        body = text
      }
      return { status: response.status, body }
    },
    { path, init },
  )
}

async function main() {
  await mkdir(uploads, { recursive: true })
  const llmPort = await startLlm()
  const port = await freePort()
  const adminPass = 'AdminPass_2026'
  const kdsPin = '2468'

  const env = {
    ...process.env,
    NODE_ENV: 'production',
    DOTENV_CONFIG_PATH: join(tempRoot, '.env'),
    HOST: '127.0.0.1',
    PORT: String(port),
    APP_SECRET: secret,
    DATABASE_URL: `file:${dbFile.replaceAll('\\', '/')}`,
    UPLOADS_DIR: uploads,
    FRONTEND_DIR: join(frontend, 'apps'),
    SERVE_FRONTEND: 'true',
    INIT_ADMIN_USER: 'admin',
    INIT_ADMIN_PASS: adminPass,
    INIT_KDS_PIN: kdsPin,
    ALLOW_LOCAL_LLM: 'true',
    LLM_PROVIDER: '自定义',
    LLM_BASE_URL: `http://127.0.0.1:${llmPort}/v1`,
    LLM_MODEL: 'local-openai-e2e',
    LLM_API_KEY: 'sk-local-e2e-secret-key',
  }

  appProcess = spawn(process.execPath, ['dist/server.js'], {
    cwd: backend,
    env,
    stdio: 'ignore',
  })

  const base = `http://127.0.0.1:${port}`
  await waitForHttp(`${base}/api/menu`, res => res.status === 200)
  const health = await fetch(`${base}/api/health`)
  assert.equal(health.status, 200)
  const probe = await health.json()
  assert.equal(probe.ok, true)
  assert.equal(probe.version, '3.0.0')

  // 验证 /api 未命中路径严格返回 404 JSON，不落入前端 SPA HTML
  const notFoundRes = await fetch(`${base}/api/not-found`)
  assert.equal(notFoundRes.status, 404)
  assert.ok((notFoundRes.headers.get('content-type') || '').includes('application/json'))

  // 创建三个完全独立的浏览器上下文（模拟三台设备：店主电脑、后厨平板、顾客手机）
  const adminCtx = await createDeviceContext({ width: 1440, height: 900 })
  const kdsCtx = await createDeviceContext({ width: 1280, height: 800 })
  const customerCtx = await createDeviceContext({ width: 375, height: 812 })

  const admin = await adminCtx.newPage()
  const kds = await kdsCtx.newPage()
  const customer = await customerCtx.newPage()

  const trackedErrors = [
    monitorPage(admin, 'admin'),
    monitorPage(kds, 'kds'),
    monitorPage(customer, 'customer'),
  ]

  // 1. 店主后台真实账密登录（同源 Cookie + Socket 无刷新升入 role:admin）
  await admin.goto(`${base}/admin/login`, { waitUntil: 'domcontentloaded' })
  await admin.locator('input').first().fill('admin')
  await admin.locator('input[type="password"]').fill(adminPass)
  await clickButton(admin, '登录')
  await waitText(admin, '今日营业额')

  // 2. 后厨屏输入 4 位门店口令并解锁开始接单
  await kds.goto(`${base}/kds/start`, { waitUntil: 'domcontentloaded' })
  await kds.keyboard.type(kdsPin)
  await clickButton(kds, '开始接单')
  await waitText(kds, '已连接')

  // 3. 顾客手机扫码进入 A3 桌堂食菜单
  await customer.goto(`${base}/?t=A3`, { waitUntil: 'domcontentloaded' })
  await customer.getByRole('radio').filter({ hasText: '堂食' }).click()
  await waitText(customer, '牛肉拉面')
  await checkKitchenStock(kds, customer)

  // 4. 后台实时售罄开关 + 行内改价 → 顾客端无需刷新实时置灰与更新价格
  await admin.goto(`${base}/admin/dishes`, { waitUntil: 'domcontentloaded' })
  await admin.locator('.content').waitFor()
  await admin.getByRole('switch', { name: '牛肉拉面售罄', exact: true }).locator('..').click()
  await customer.locator('.dish').filter({ hasText: '牛肉拉面' }).getByText('今日已售完').waitFor()

  // 恢复在售并把牛肉拉面从 ¥ 18 改为 ¥ 20
  await admin.getByRole('switch', { name: '牛肉拉面售罄', exact: true }).locator('..').click()
  await customer.locator('.dish').filter({ hasText: '牛肉拉面' }).getByText('今日已售完').waitFor({ state: 'hidden' })
  await admin.getByRole('button', { name: '牛肉拉面改价', exact: true }).click()
  const priceInput = admin.getByRole('textbox', { name: '价格（元）', exact: true })
  await priceInput.fill('20')
  await priceInput.press('Enter')
  await clickButton(admin, '确认改价')
  await customer.waitForFunction(
    () => {
      const row = [...document.querySelectorAll('.dish')].find(el => el.textContent?.includes('牛肉拉面'))
      return !!row && row.textContent.includes('20')
    },
    null,
    { timeout: 10000 },
  )

  // 5. 顾客端 AI 流式点单 + 整套加入购物车 + 后台 A08 实时收到脱敏日志 + 连接测试
  await admin.goto(`${base}/admin/ai`, { waitUntil: 'domcontentloaded' })
  await admin.locator('.content').waitFor()
  await customer.goto(`${base}/ai`, { waitUntil: 'domcontentloaded' })
  await customer.locator('textarea').fill('两个人，一百以内，不要辣')
  await clickButton(customer, '发送')
  await waitText(customer, '番茄鸡蛋面')
  await customer.getByRole('button', { name: /整套加入/ }).click()
  await customer.locator('.receipt').first().waitFor({ state: 'visible' })
  assert.ok(!(await customer.locator('main').innerText()).includes('最好'))

  // 后台 A08 无需刷新实时收到该笔调用日志并可点开 720px 详情抽屉，且密钥零泄露
  await waitText(admin, '两个人，一百以内，不要辣')
  await admin.getByText('两个人，一百以内，不要辣', { exact: true }).first().click()
  await admin.locator('.el-drawer:visible').waitFor()
  const drawerText = await admin.locator('.el-drawer:visible').innerText()
  assert.ok(drawerText.includes('① 对话回放'))
  assert.ok(drawerText.includes('recommend_dishes'))
  assert.ok(!drawerText.includes('sk-local-e2e-secret-key'))
  await admin.locator('.el-drawer:visible .el-drawer__close-btn').click()

  await admin.getByRole('tab', { name: '配置', exact: true }).click()
  await clickButton(admin, '测试连接')
  await waitText(admin, '连接正常')

  // 6. 结账页 409 实时改价冲突弹窗 → 点击「按新价格下单」复用同一幂等键成功建单
  await customer.goto(`${base}/menu`, { waitUntil: 'domcontentloaded' })
  await waitText(customer, '牛肉拉面')
  // 清空已有购物车后单独加入一碗默认规格牛肉拉面（当前 ¥ 20）以便精准验证 20 → 21 冲突弹窗
  await customer.evaluate(() => {
    const item = {
      dishId: 1,
      name: '牛肉拉面',
      unit: '碗',
      price: 2000,
      qty: 1,
      specKey: '小份|不辣',
      remark: '不要香菜',
      ai: false,
    }
    localStorage.setItem('cart_A3', JSON.stringify({ at: Date.now(), items: [item] }))
  })
  await customer.goto(`${base}/checkout`, { waitUntil: 'domcontentloaded' })
  await waitText(customer, '确认下单')

  const submitUrl = `${base}/api/orders`
  let patchRes
  await customer.route(submitUrl, async route => {
    patchRes = await pageApi(admin, '/dishes/1', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ price: 2100 }),
    })
    await route.continue()
  }, { times: 1 })
  expectingCheckoutConflict = true
  const [conflict] = await Promise.all([customer.waitForResponse(submitUrl), clickButton(customer, '确认下单')])
  assert.equal(patchRes.status, 200)
  assert.equal(conflict.status(), 409)
  assert.equal((await conflict.json()).code, 'PRICE_CHANGED')
  const orderKey = conflict.request().headers()['idempotency-key']
  assert.ok(orderKey)
  await waitText(customer, '有菜的价格刚刚调整了')
  expectingCheckoutConflict = false
  const [accepted] = await Promise.all([customer.waitForResponse(submitUrl), clickButton(customer, '按新价格下单')])
  assert.equal(accepted.status(), 201)
  assert.equal(accepted.request().headers()['idempotency-key'], orderKey)
  assert.equal((await accepted.json()).order.totalFen, 2100)
  await customer.waitForURL(/\/order\/\d{8}-\d{3}$/, { timeout: 15000 })
  const orderNo = customer.url().split('/').pop()
  assert.ok(orderNo)

  // 7. 后厨屏 KDS 秒级弹出新单并自动回传 ACK → 顾客端显示秒级送达用时 → KDS 开始做 & 出餐 & 58mm 小票
  await waitText(customer, '已送达后厨')
  await waitText(kds, '牛肉拉面')
  const ackLine = await customer.getByText(/已送达后厨.*\d+\.\d 秒/).innerText()
  const ackSeconds = Number(ackLine.match(/(\d+\.\d) 秒/)?.[1] ?? '99')
  assert.ok(ackSeconds < 5, `Expected KDS ack < 5s, got ${ackLine}`)

  await checkAlerts(customer, kds)
  await transferTable(admin, customer, kds, base)
  const estimateDrawer = kds.getByRole('dialog', { name: '估清菜品' })
  if (await estimateDrawer.isVisible()) await estimateDrawer.getByRole('button', { name: '关闭', exact: true }).click()
  await estimateDrawer.waitFor({ state: 'hidden' })
  await holdKdsButton(kds, '开始做')
  await waitText(customer, '正在做')
  await holdKdsButton(kds, '出餐')
  await waitText(customer, '端上')

  await kds.locator('.ticket.ready').first().click()
  await clickButton(kds, '预览小票')
  assert.equal(await kds.locator('.thermal').count(), 1)
  await clickButton(kds, '打印小票')
  await kds.waitForFunction(() =>
    [...document.querySelectorAll('iframe')].some(
      frame => frame.contentDocument?.documentElement.getAttribute('data-print-invoked') === 'true',
    ),
  )
  await clickButton(kds, '关闭预览')
  await kds.getByRole('button', { name: '关闭订单', exact: true }).click()
  await kds.keyboard.press('Escape')
  await holdKdsButton(kds, '已取')
  await kds.locator('.ticket.ready').waitFor({ state: 'hidden' })
  await checkDashboard(admin, base)
  await checkBackup(admin, base)

  // 8. 后台 A04「AI 写描述」SSE 流式生成（按句自动剔除违禁词）+ 违禁词保存拦截 + A09 热更新 + A10 设置与动态 OG
  await admin.goto(`${base}/admin/dishes`, { waitUntil: 'domcontentloaded' })
  await admin.locator('.content').waitFor()
  await admin.locator('.el-table__body tr').first().getByRole('button', { name: '编辑', exact: true }).click()
  await clickButton(admin, 'AI 写描述')
  await clickButton(admin, '替换')
  const descBox = admin.getByRole('textbox', { name: '描述', exact: true })
  await admin.waitForFunction(
    () => {
      const box = document.querySelector('textarea[aria-label="描述"]')
      return !!box && box.value.includes('清汤牛骨')
    },
    null,
    { timeout: 10000 },
  )
  const generatedDesc = await descBox.inputValue()
  assert.ok(!generatedDesc.includes('最好'), `Forbidden clause should be stripped by streamFilter: ${generatedDesc}`)

  await descBox.fill('全城最正宗的面，降火')
  await clickButton(admin, '保存')
  await waitText(admin, '描述里还有违禁词')
  await clickButton(admin, '一键替换')
  await clickButton(admin, '保存')
  await admin.locator('.el-drawer:visible').waitFor({ state: 'hidden' })

  await admin.goto(`${base}/admin/words`, { waitUntil: 'domcontentloaded' })
  await admin.locator('.content').waitFor()
  await clickButton(admin, '+ 添加词')
  await admin.getByPlaceholder('词条', { exact: true }).fill('内部禁词测试')
  await admin.getByPlaceholder('替换词（留空删除短句）', { exact: true }).fill('现做')
  await clickButton(admin, '添加')
  await waitText(admin, '内部禁词测试')

  await admin.goto(`${base}/admin/settings`, { waitUntil: 'domcontentloaded' })
  await admin.locator('.content').waitFor()
  const noticeInput = admin.getByRole('textbox', { name: '公告', exact: true })
  await noticeInput.fill('今日牛骨新熬，欢迎堂食')
  await admin.getByLabel('分享标题').fill('巷口小馆 · 今日热汤现煮')
  await clickButton(admin, '保存设置')
  await admin.locator('.stick').waitFor({ state: 'hidden' })

  // 验证顾客端菜单页实时收到新公告，且 GET / 首页 HTML 已动态注入最新 og:title
  await customer.goto(`${base}/menu`, { waitUntil: 'domcontentloaded' })
  await waitText(customer, '今日牛骨新熬，欢迎堂食')
  const indexHtml = await (await fetch(`${base}/`)).text()
  assert.ok(indexHtml.includes('巷口小馆 · 今日热汤现煮'), 'Expected dynamic og:title in customer index.html')

  // 9. 长辈模式大字菜单与大字确认页真实数据校验
  await customer.evaluate(() => {
    localStorage.mode = 'elder'
  })
  await customer.goto(`${base}/elder`, { waitUntil: 'domcontentloaded' })
  await customer.locator('html.elder').waitFor({ state: 'attached' })
  await waitText(customer, '牛肉拉面')
  await waitText(customer, '21 元')
  await customer.locator('.card, article').filter({ hasText: '番茄鸡蛋面' }).getByRole('button', { name: '来一份' }).click()
  await clickButton(customer, '点好了')
  await customer.waitForURL(/\/elder\/confirm$/)
  await waitText(customer, '就这样下单')

  const allErrors = trackedErrors.flat()
  assert.deepEqual(allErrors, [], `Unexpected browser errors:\n${allErrors.join('\n')}`)

  console.log(
    `REAL-STACK E2E PASSED: version=${probe.version}, order=${orderNo}, kdsAck=${ackSeconds.toFixed(1)}s, contexts=3, stock=ok, alerts=ok, transfer=ok, insights=ok, backup=ok, aiStream=ok, wordFilter=ok, ogMeta=ok, zeroConsoleErrors=ok`,
  )
}

async function closeAll() {
  for (const ctx of contexts) await ctx.close().catch(() => {})
  if (browser) await browser.close().catch(() => {})
  if (appProcess && appProcess.exitCode === null && appProcess.signalCode === null) {
    const exited = once(appProcess, 'exit')
    const forceStop = setTimeout(() => appProcess.kill('SIGKILL'), 3000)
    appProcess.kill('SIGTERM')
    await exited.finally(() => clearTimeout(forceStop))
  }
  if (llmServer) await new Promise(resolveClose => llmServer.close(resolveClose))
  assert.equal(dirname(tempRoot), tempBase)
  await rm(tempRoot, { recursive: true, force: true, maxRetries: 5 })
}

process.on('SIGINT', async () => {
  await closeAll()
  process.exit(130)
})
process.on('SIGTERM', async () => {
  await closeAll()
  process.exit(143)
})

try {
  await main()
} catch (error) {
  console.error('E2E FAILED:', error)
  process.exitCode = 1
} finally {
  await closeAll()
}
