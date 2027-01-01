import {formatSec,demoPin as defaultKdsPin} from '../packages/shared/utils/service'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mockMenu as dishes, settings, categories, tables } from '../packages/shared/data/mockMenu'
import {
  bus,
  netQty,
  sum,
  type Reminder,
  type InsightResult,
  dictionary,
  filterSentences,
  findWords,
  formatPrice,
  matches,
  messages,
  quote,
  readSSE,
  replaceWords,
  spokenNo,
  spokenPrice,
  t,
  validateOrder,
  type ChatRequest,
  type OrderRequest,
} from '../packages/shared/index'
import { context, respond } from '../packages/shared/realtime/mockChat'
const menu = { settings, categories, tables, dishes, version: 1 }
const order: OrderRequest = {
  items: [quote(dishes[0], '大份|不辣')!, quote(dishes[12], 'default', 2)!],
  table: 'takeaway',
  dineType: 'takeaway',
  packFee: 100,
  remark: '',
}
test('price, units and voice', () => {
  assert.deepEqual(
    [0, 1800, 1850].map((f) => formatPrice(f)),
    ['免费', '¥ 18', '¥ 18.50'],
  )
  assert.deepEqual(
    [0, 1800, 1850].map((f) => formatPrice(f, true)),
    ['不要钱', '18 元', '18.50 元'],
  )
  assert.equal(spokenPrice(1850), '十八块五')
  assert.equal(spokenPrice(4600), '四十六元')
  assert.equal(spokenNo('027'), '零二七')
  assert.equal(t('welcome.table', { table: 'A3' }, true), 'A3 桌，欢迎您')
})
test('token and translation coverage', () => {
  const read = (name: string) => readFileSync('../前端设计方案/' + name + '.md', 'utf8').replaceAll('\r', '')
  const css = read('01-设计系统')
  for (const name of ['tokens', 'vant-theme', 'element-theme', 'kds-theme'])
    assert.ok(
      css.includes(readFileSync('packages/shared/styles/' + name + '.css', 'utf8').replaceAll('\r', '')),
    )
  const keys = [
    ...read('08-文案库')
      .split('## 三、')[0]
      .matchAll(/\| \x60([a-z]+\.\w+)\x60 \|/g),
  ].map((m) => m[1])
  assert.equal(keys.length, 310)
  for (const key of keys) assert.ok(key in messages, key)
  assert.equal(dishes.length, 22)
  assert.equal(tables.length, 12)
})
test('pinyin and aliases', () => {
  const initials = [
    'nrlm',
    'fqjdm',
    'stm',
    'cybm',
    'zjm',
    'qcrsm',
    'qjrsgf',
    'fqcdgf',
    'hsrgf',
    'gbjdgf',
    'mpdfgf',
    'jj',
    'ld',
    'zdg',
    'cyb',
    'phg',
    'lbme',
    'lbss',
    'smt',
    'xmz',
    'dj',
    'nmc',
  ]

  dishes.forEach((d, i) => assert.ok(matches(d, initials[i]), d.name))
  assert.ok(matches(dishes[0], '牛肉面'))
})
test('word rules, whitelist and phrase removal', () => {
  assert.equal(dictionary.rules.length, 128)
  for (const rule of dictionary.rules)
    assert.ok(findWords(rule.word === '最' ? '最香' : rule.word).length, rule.word)
  for (const v of dictionary.whitelist) assert.equal(findWords(v).length, 0)
  assert.equal(findWords('最 好 吃、Ｎo．１').length, 2)
  assert.equal(filterSentences('小火慢炖，最，好吃。汤头酸甜。'), '小火慢炖，汤头酸甜。')
  assert.equal(replaceWords('爆款'), '店长推荐')
})
test('reprice, sold out, quantity, fee, idempotency and daily numbering', () => {
  const r = validateOrder(order, menu, [], 'abc')
  assert.equal(r.status, 201)
  if (r.status !== 201) return
  assert.equal(r.order.totalFen, 2900)
  assert.equal(r.order.pickupNo, '001')
  assert.deepEqual(validateOrder(order, menu, [r.order], 'abc'), r)
  const newer = validateOrder(order, menu, [r.order], 'next')
  assert.equal(newer.status === 201 && newer.order.pickupNo, '002')
  const tomorrow = validateOrder(order, menu, [r.order], 'tmr', Date.now() + 86400000)
  assert.equal(tomorrow.status === 201 && tomorrow.order.pickupNo, '001')
  const lower = validateOrder({ ...order, packFee: 0 }, menu, [], 'abc')
  assert.equal(lower.status === 409 && lower.code, 'PRICE_CHANGED')
  const updated = structuredClone(menu)
  updated.dishes[0].price += 200
  const changed = validateOrder(order, updated, [], 'abc')
  assert.equal(changed.status === 409 && changed.code, 'PRICE_CHANGED')
  assert.equal(changed.status === 409 && changed.totalFen, 3100)
  updated.dishes[0].specs[0].options[1].soldOut = true
  const sold = validateOrder(order, updated, [], 'abc')
  assert.equal(sold.status === 409 && sold.code, 'SOLD_OUT')
  assert.equal(sold.status === 409 && sold.totalFen, 700)
  assert.equal(quote(dishes[0], 'invalid'), undefined)
  assert.equal(quote(dishes[0], 'default', -1), undefined)
  updated.settings.open = false
  assert.equal(validateOrder(order, updated, [], 'abc').status, 403)
})
test('AI filters, budget, allergy, follow-up and explicit consent', () => {
  const input: ChatRequest = {
    sessionId: 'a',
    message: '两个人，一百以内，不要辣',
    table: 'A3',
    dineType: 'dine_in',
    mode: 'standard',
    cart: [],
  }
  const c = context(input.message)
  const ask = (message: string, ctx = context(message)) =>
    respond({ ...input, message }, dishes, ctx, dictionary)
  const r = ask(input.message, c)
  assert.equal(c.budgetFen, 10000)
  assert.equal(r.patch.length, 0)
  assert.equal(r.items.length, 4)
  assert.ok(
    r.items.every(
      (i) => !dishes[i.dishId - 1].soldOut && !['微辣', '中辣'].includes(dishes[i.dishId - 1].spicy),
    ),
  )
  assert.ok(r.items.reduce((sum, x) => sum + dishes[x.dishId - 1].price * x.qty, 0) <= 10000)
  assert.equal(ask('就这些，帮我加上', c).patch.length, 4)
  assert.equal(ask('给老人吃软一点').items.length, 3)
  assert.ok(ask('有不含花生的凉菜吗').items.every((x) => x.dishId !== 18))
  assert.match(ask('喝酸梅汤是不是能去火？').text, /乌梅/)
  assert.match(ask('写一篇作文').text, /帮不上/)
  assert.equal(ask('来碗牛肉面，不要香菜').patch[0].remark, '不要香菜')
  assert.equal(ask('来两个卤蛋').patch[0].qty, 2)
  assert.equal(ask('不要卤蛋').patch.length, 0)
  assert.ok(ask('推荐中辣的面').items.every((c) => c.specKey?.includes('中辣')))
  assert.equal(ask('先别下单').checkout, false)
  assert.equal(ask('预算2元，一个人').items.length, 0)
  assert.equal(
    ask('推荐红烧肉盖饭').items.some((i) => i.dishId === 9),
    false,
  )
})
test('SSE supports split UTF-8 and CRLF frames', async () => {
  const bytes = new TextEncoder().encode('event: delta\r\ndata: {"text":"好"}\r\n\r\n')
  const stream = new ReadableStream({
    start(c) {
      for (const b of bytes) c.enqueue(Uint8Array.of(b))
      c.close()
    },
  })
  const events = []
  for await (const event of readSSE(stream)) events.push(event)
  assert.deepEqual(events, [{ event: 'delta', data: { text: '好' } }])
})


test('custom word rules are live, disabled builtins and whitelist retain semantics',()=>{
 const dict={rules:[...dictionary.rules.map(r=>({...r,disabled:true})),{word:'临时检测词',category:'custom' as const,suggestion:'现做',replacement:'现做'}],whitelist:['允许临时检测词']}
 assert.equal(findWords('临时检测词',dict).length,1)
 assert.equal(replaceWords('临时检测词',dict),'现做')
 assert.equal(findWords('允许临时检测词',dict).length,0)
 assert.equal(findWords('最正宗',dict).length,0)
})
test('configured quantity limit is enforced by order validation',()=>{
 const limited=structuredClone(menu);limited.settings.maxItems=1
 assert.throws(()=>validateOrder(order,limited,[],'limit'),/ORDER_LIMIT/)
})
test('kitchen merge preserves specifications, notes and source orders',async()=>{
 const {merge}=await import('../apps/kds/src/merge')
 const result=validateOrder(order,menu,[],'merge')
 assert.equal(result.status,201)
 if(result.status!==201)return
 const a=result.order,b=structuredClone(a)
 a.status='received';a.remark='不要葱';a.items[0].remark='不要葱'
 b.status='cooking';b.orderNo+='b';b.items[0].qty=2;b.items[0].specKey='小份|微辣'
 const done=structuredClone(a);done.status='done'
 const batches=merge([a,b,done]),noodle=batches.find(x=>x.id===1)!
 assert.equal(noodle.total,3);assert.equal(noodle.sources.length,2)
 assert.equal(noodle.specs[0].get('大份'),1);assert.equal(noodle.specs[0].get('小份'),2)
 assert.equal(noodle.notes.get('不要葱'),1)
})
test('delivery duration uses the original acknowledgement timestamp',async()=>{
 const {delivery}=await import('../packages/shared/utils/service')
 const result=validateOrder(order,menu,[],'latency')
 if(result.status!==201)throw Error('missing fixture')
 assert.equal(delivery(result.order),null)
 result.order.timeline.received=result.order.createdAt+1800
 assert.equal(delivery(result.order),1.8)
})
test('admin prompt matches design section 7.1 verbatim',()=>{
 const spec=readFileSync('../前端设计方案/05-AI点单交互.md','utf8')
 const expected=spec.split('### 7.1')[1].match(/\x60\x60\x60text\r?\n([\s\S]*?)\x60\x60\x60/)![1]
 assert.equal(readFileSync('apps/admin/src/system-prompt.txt','utf8'),expected)
})

test('KDS default store PIN is 1234',()=>{assert.equal(defaultKdsPin,'1234')})


test('formatSec handles missing, negative, short and minute durations', () => {
  assert.deepEqual([null, NaN, Infinity, -1, 1.8, 32.8, 60, 125].map(formatSec),
    ['—','—','—','0.0 秒','1.8 秒','33 秒','1 分钟','2 分 5 秒'])
})

test('limited stock is shared by multiple specifications', () => {
  const limited = structuredClone(menu)
  const dish = limited.dishes[0]
  dish.stock = 1
  const items = [quote(dish,'大份|不辣')!, quote(dish,'小份|微辣')!]
  assert.ok(items.every(Boolean))
  assert.equal(validateOrder({...order,items},limited,[],'both').status,409)
  assert.equal(quote(dish,'大份|不辣',2),undefined)
  dish.stock = 0
  assert.equal(quote(dish),undefined)
  dish.stock = null
  assert.ok(quote(dish))
})

test('kitchen merge excludes refunded portions and filters drink notes in the drawer', async () => {
  const {merge} = await import('../apps/kds/src/merge')
  const result = validateOrder(order,menu,[],'net')
  if (result.status !== 201) throw Error('missing fixture')
  const drink = {...order.items[1],name:'酸梅汤',qty:3,refundedQty:2}
  const items = [{...order.items[0],refundedQty:1},drink]
  const batches = merge([{...result.order,items,remark:'不要香菜'}])
  assert.equal(netQty(drink),1)
  assert.equal(sum(items),drink.price)
  assert.equal(batches.length,1)
  assert.equal(batches[0].total,1)
  assert.deepEqual(batches[0].sources[0].notes,[])
})

test('mock order lifecycle, stock, cooldown, metadata, analytics and insights', async (testContext) => {
  const storage = new Map<string,string>()
  const memory = {
    getItem:(key:string) => storage.get(key) ?? null,
    setItem:(key:string,value:string) => storage.set(key,value),
    removeItem:(key:string) => storage.delete(key),
    'xiangkou:kds:fixture':String(Date.now()+60000),
  }
  storage.set('xiangkou:kds:fixture', memory['xiangkou:kds:fixture'])
  for (const key of ['localStorage','sessionStorage']) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{configurable:true,value:memory})
    testContext.after(()=>{if(descriptor)Object.defineProperty(globalThis,key,descriptor);else Reflect.deleteProperty(globalThis,key)})
  }
  const draft = structuredClone(menu)
  draft.dishes[12].stock=2
  await bus.saveMenu(draft,1)
  await assert.rejects(bus.saveMenu(draft,1),/菜单已有更新/)
  const enabled=tables.filter(entry=>entry.enabled)
  const request:OrderRequest={...order,table:enabled[0].id,dineType:'dine_in',packFee:0,items:[{...order.items[1],ai:true}]}
  const result=await bus.submitOrder(request,'fixture')
  if(result.status!==201)throw Error('missing order')
  const no=result.order.orderNo
  const stock=async()=> (await bus.getMenu()).dishes[12]
  assert.equal((await stock()).soldOut,true)
  const events:Reminder[]=[]
  const off=bus.on('order:reminded',event=>events.push(event))
  testContext.after(off)
  const reminder=await bus.remindOrder(no,request.table)
  assert.equal(reminder.count,1)
  assert.deepEqual(events,[reminder])
  await assert.rejects(bus.remindOrder(no,request.table),{status:429})
  await bus.transferOrderTable(no,enabled[1].id)
  const item=(await bus.getOrderMeta(no)).items[0]
  const updated=await bus.refundOrderItem(no,item.id,1,'份数调整')
  assert.equal(updated.totalFen,item.price)
  assert.equal(updated.table,enabled[1].id)
  assert.equal((await stock()).stock,1)
  assert.equal((await stock()).soldOut,false)
  const meta=await bus.getOrderMeta(no)
  assert.deepEqual(meta.adjustments.map(entry=>entry.type),['remind','transfer_table','refund_item'])
  assert.equal(meta.items[0].refundedQty,1)
  const summary=await bus.getAnalyticsSummary(7)
  assert.equal(summary.today.refundedItems,1)
  assert.equal(summary.today.aiOrderRate,100)
  assert.equal(summary.period.revenueFen,item.price)
  assert.equal(summary.hourly.length,24)
  assert.equal(summary.categories[0].qty,1)
  const insight:InsightResult=await bus.generateAiInsights({focus:'prep'})
  assert.equal(insight.source,'local')
  assert.equal((await bus.getLogs())[0].kind,'insight')
  await bus.adminCancelOrder(no,'取消测试')
  assert.equal((await stock()).stock,2)
  assert.equal((await bus.getOrderMeta(no)).cancelReason,'取消测试')
  await bus.kdsToggleSoldOut(item.dishId,true)
  assert.equal((await stock()).soldOut,true)
  const quick=await bus.aiFallback({sessionId:'test',cart:[],message:'不吃辣',table:request.table,dineType:'dine_in',mode:'standard'})
  assert.ok(quick.items.length && quick.items.every(card=>card.dishId!==item.dishId))
})

test('dietary preference filter and dish detail prefill stay consistent', async () => {
  const { checkDishPrefs, prefillForDish } = await import('../apps/customer/src/prefs')
  const beefNoodle = dishes.find((d) => d.id === 1)!
  const sourNoodle = dishes.find((d) => d.id === 3)!
  const kungPao = dishes.find((d) => d.id === 10)!
  assert.deepEqual(checkDishPrefs(beefNoodle, ['不吃辣', '不要香菜']), { blocked: false, note: '可选不辣' })
  assert.equal(checkDishPrefs(sourNoodle, ['不吃辣']).blocked, true)
  assert.equal(checkDishPrefs(kungPao, ['花生过敏']).blocked, true)
  assert.equal(checkDishPrefs(dishes.find((d) => d.id === 12)!, ['牙口软']).blocked, true)
  const filled = prefillForDish(beefNoodle, ['小份', '微辣'], ['不吃辣', '不要香菜'])
  assert.deepEqual(filled.choices, ['小份', '不辣'])
  assert.deepEqual(filled.avoid, ['不要香菜'])
})
