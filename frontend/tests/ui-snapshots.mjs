// 顾客端 V4 改前/改后真机截图（390x844，deviceScaleFactor 2）
// 用法：node tests/ui-snapshots.mjs --out <输出目录> [--url http://127.0.0.1:5199] [--run <隔离运行目录>] [--port 5199] [--clean]
// 不传 --url 时自行拉起 backend/dist/server.js（NODE_ENV=test，临时 SQLite 与上传目录放在 --run），结束后关闭进程。
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const frontend = resolve(here, '..')
const repo = resolve(frontend, '..')
const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const index = args.indexOf('--' + name)
  return index >= 0 ? args[index + 1] : fallback
}
const out = resolve(opt('out', 'test-results/ui-v31'))
const run = resolve(opt('run', join(process.env.TEMP || '.', 'ui-v31', 'run')))
const port = Number(opt('port', 5199))
const base = opt('url', `http://127.0.0.1:${port}`)
mkdirSync(out, { recursive: true })

let child
async function startBackend() {
  mkdirSync(run, { recursive: true })
  child = spawn(process.execPath, ['dist/server.js'], {
    cwd: join(repo, 'backend'),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      DOTENV_CONFIG_PATH: join(run, '.env'),
      HOST: '127.0.0.1',
      PORT: String(port),
      APP_SECRET: 'ui-v31-snapshot-secret-0123456789abcdef',
      DATABASE_URL: 'file:' + join(run, 'xiangkou.db').replaceAll('\\', '/'),
      UPLOADS_DIR: join(run, 'uploads'),
      FRONTEND_DIR: join(frontend, 'apps'),
      SERVE_FRONTEND: 'true',
      INIT_ADMIN_USER: 'admin',
      INIT_ADMIN_PASS: 'ui-v31-snapshot-pass',
      INIT_KDS_PIN: '1234',
      LLM_API_KEY: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let log = ''
  child.stdout.on('data', (chunk) => (log += chunk))
  child.stderr.on('data', (chunk) => (log += chunk))
  const started = Date.now()
  while (Date.now() - started < 90000) {
    if (child.exitCode !== null) throw new Error('后端启动失败：\n' + log.slice(-2000))
    try {
      const response = await fetch(base + '/api/menu')
      if (response.ok) return
    } catch {
      /* 还没起来 */
    }
    await new Promise((ok) => setTimeout(ok, 250))
  }
  throw new Error('后端 90 秒内未就绪：\n' + log.slice(-2000))
}

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--disable-gpu', '--disable-crash-reporter', '--disable-background-networking', '--no-first-run', '--disable-sync'],
})
const errors = []
const open = async (init) => {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'zh-CN',
    ...init,
  })
  await ctx.route(/^https:\/\/fonts\./, (route) => route.fulfill({ status: 200, body: '', contentType: 'text/css' }))
  const page = await ctx.newPage()
  page.setDefaultTimeout(20000)
  page.on('pageerror', (error) => errors.push(error.message))
  return { ctx, page }
}

try {
  if (!opt('url')) await startBackend()
  const { page: p } = await open()
  const shot = async (name) => {
    await p.waitForTimeout(750)
    await p.screenshot({ path: join(out, name + '.png') })
    console.log('saved', name)
  }
  const go = async (page, path) => {
    await page.goto(base + path, { waitUntil: 'domcontentloaded' })
    await page.locator('#app section').first().waitFor()
    await page.locator('#splash').waitFor({ state: 'detached' })
  }

  // 01 欢迎页
  await go(p, '/?t=A3')
  await shot('01-欢迎页')
  await p.getByRole('radio').filter({ hasText: '堂食' }).click()
  // 02 菜单页顶部
  await p.locator('main .dish').first().waitFor()
  await shot('02-菜单页顶部')
  // 02c 菜单页忌口快筛（点亮「不吃辣」与「不要香菜」）
  await p.getByRole('button', { name: '不吃辣', exact: true }).click()
  await p.getByRole('button', { name: '不要香菜', exact: true }).click()
  await shot('02c-菜单页忌口快筛')
  await p.getByRole('button', { name: '清空', exact: true }).click()
  // 03 菜单页中部
  await p.locator('main').evaluate((el) => {
    el.scrollTop = Math.round((el.scrollHeight - el.clientHeight) / 2)
  })
  await shot('03-菜单页中部')
  await p.locator('main').evaluate((el) => {
    el.scrollTop = 0
  })
  // 04 菜品详情弹层
  await p.getByRole('button', { name: '选规格', exact: true }).first().click()
  await p.locator('.sheet').waitFor()
  await shot('04-菜品详情')
  await p.keyboard.press('Escape')
  await p.locator('.sheet').waitFor({ state: 'hidden' })
  // 05 购物车弹层（已加 3 件）
  for (let i = 0; i < 3; i++) {
    await p.getByRole('button', { name: '加一份卤蛋', exact: true }).first().click()
    await p.waitForTimeout(250)
  }
  // 02b 菜单页已点菜（底部购物条与搭配建议）
  await shot('02b-菜单页已点菜')
  await p.getByRole('button', { name: '选好了', exact: true }).click()
  await p.locator('.sheet').waitFor()
  await shot('05-购物车')
  // 06 确认页
  await p.getByRole('button', { name: '去结算', exact: true }).click()
  await p.waitForURL(/\/checkout$/)
  await shot('06-确认页')
  // 07 订单进度页
  await p.locator('footer.foot button').first().click()
  await p.waitForURL(/\/order\/\d{8}-\d{3}$/)
  await shot('07-订单进度')
  // 10 我的订单
  await go(p, '/orders')
  await p.getByText('我的订单', { exact: true }).first().waitFor()
  await shot('10-我的订单')
  // 09 AI 页
  await go(p, '/ai')
  await p.waitForTimeout(1200)
  await shot('09-AI页')

  // 08 长辈菜单页
  const elder = await open({
    storageState: undefined,
  })
  await elder.ctx.addInitScript(() => {
    sessionStorage.table = 'A3'
    sessionStorage.dineType = 'dine_in'
    localStorage.mode = 'elder'
  })
  await go(elder.page, '/elder')
  await elder.page.getByText('牛肉拉面').first().waitFor()
  await elder.page.waitForTimeout(750)
  await elder.page.screenshot({ path: join(out, '08-长辈菜单.png') })
  console.log('saved', '08-长辈菜单')
  // 11 长辈确认页
  await elder.page.getByRole('button', { name: '来一份', exact: true }).first().click()
  await elder.page.getByRole('button', { name: '点好了', exact: true }).click()
  await elder.page.waitForURL(/\/elder\/confirm$/)
  await elder.page.waitForTimeout(750)
  await elder.page.screenshot({ path: join(out, '11-长辈确认页.png') })
  console.log('saved', '11-长辈确认页')
  await elder.ctx.close()

  console.log(JSON.stringify({ out, base, pageErrors: errors }))
} finally {
  await browser.close()
  if (child && child.exitCode === null) {
    const exited = new Promise((ok) => child.once('exit', ok))
    child.kill('SIGTERM')
    await Promise.race([exited, new Promise((ok) => setTimeout(ok, 5000))])
    if (child.exitCode === null) child.kill('SIGKILL')
  }
  if (args.includes('--clean') && !opt('url')) {
    rmSync(run, { recursive: true, force: true, maxRetries: 5 })
    console.log('cleaned', run)
  }
}