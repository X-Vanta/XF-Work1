import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const browser=await chromium.launch({args:['--disable-gpu','--disable-crash-reporter','--disable-breakpad','--disable-background-networking','--disable-component-update','--no-first-run','--disable-sync']})
const ctx=await browser.newContext({viewport:{width:1280,height:800},locale:'zh-CN'})
await ctx.route(/^https:\/\/fonts\./,r=>r.fulfill({status:200,body:'',contentType:'text/css'}))
await ctx.addInitScript(()=>{window.print=()=>document.documentElement.setAttribute('data-print-invoked','true')})
const errors=[]
ctx.on('page',p=>{p.setDefaultTimeout(12000);p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text())})})
const a=await ctx.newPage(),c=await ctx.newPage(),k=await ctx.newPage()
const go=(p,path)=>p.goto('http://localhost:5173'+path,{waitUntil:'domcontentloaded'})
const text=(p,s)=>p.getByText(s,{exact:false}).filter({visible:true}).first().waitFor()
const button=(p,s)=>p.getByRole('button',{name:s,exact:true}).filter({visible:true}).first().click()
const hold=async(p,name)=>{const el=p.getByRole('button',{name,exact:true}).filter({visible:true}).first();await el.scrollIntoViewIfNeeded();const handle=await el.elementHandle();await handle.dispatchEvent('pointerdown',{button:0});await p.waitForTimeout(220);await handle.dispatchEvent('pointerup',{button:0});await p.waitForTimeout(150)}
const route=async(path)=>{await go(a,'/admin'+path);await a.locator('.content').waitFor()}
try{
 await go(a,'/admin/login');await a.locator('input').first().fill('admin');await a.locator('input[type=password]').fill('123456');await button(a,'登录');await text(a,'今日营业额')
 await c.setViewportSize({width:375,height:812});await go(c,'/?t=A3');await c.getByRole('radio').filter({hasText:'堂食'}).click();await text(c,'牛肉拉面')
 await go(k,'/kds/start');await k.keyboard.type('1234');await button(k,'开始接单');await text(k,'已连接')
 console.log('PASS default admin login admin / 123456 and KDS store PIN 1234')
 await route('/dishes');await a.getByRole('switch',{name:'牛肉拉面售罄',exact:true}).locator('..').click();await c.locator('.dish').filter({hasText:'牛肉拉面'}).getByText('今日已售完').waitFor()
 await a.getByRole('switch',{name:'牛肉拉面售罄',exact:true}).locator('..').click()
 await a.getByRole('button',{name:'牛肉拉面改价',exact:true}).click();await a.getByRole('textbox',{name:'价格（元）',exact:true}).fill('20');await a.getByRole('textbox',{name:'价格（元）',exact:true}).press('Enter');await button(a,'确认改价');await text(c,'20')
 console.log('PASS A03 sold-out / price broadcast across actual admin and customer tabs')
 await c.getByRole('button',{name:'加一份卤蛋',exact:true}).click();await button(c,'选好了');await button(c,'去结算');await button(c,'确认下单');await text(c,'已送达后厨');await text(k,'卤蛋')
 const ack=await c.getByText(/已送达后厨.*\d+\.\d 秒/).innerText();const seconds=Number(ack.match(/(\d+\.\d) 秒/)[1]);assert.ok(seconds<3,ack)
 await hold(k,'开始做');await text(c,'正在做');await k.getByRole('link',{name:'合并',exact:true}).click();await text(k,'卤蛋');await k.locator('.batch').first().click();await text(k,'制作中');await button(k,'关闭');await k.getByRole('link',{name:'看板',exact:true}).click();await hold(k,'出餐');await text(c,'端上')
 await k.locator('.ticket.ready').click();await button(k,'预览小票');await text(k,'预览小票');assert.equal(await k.locator('.thermal').count(),1);const ticket=await k.locator('.thermal').evaluate(el=>el.getBoundingClientRect().width);assert.ok(Math.abs(ticket-58*96/25.4)<2)
 await button(k,'打印小票');await k.waitForFunction(()=>[...document.querySelectorAll('iframe')].some(f=>f.contentDocument?.documentElement.getAttribute('data-print-invoked')==='true'));assert.equal(await k.frameLocator('iframe').locator('.thermal').count(),1);
 await k.getByRole('button',{name:'关闭预览',exact:true}).click();await k.keyboard.press('Escape');await hold(k,'已取');await k.getByRole('link',{name:'已完成',exact:true}).click();await text(k,'今日完成 1 单')
 await k.getByRole('link',{name:'合并',exact:true}).click();await text(k,'没有')
 console.log('PASS customer submit → real KDS ack '+seconds.toFixed(1)+'s → cooking / ready / done and 58mm ticket')
 await go(c,'/ai');await route('/ai');await c.locator('textarea').fill('两个人，一百以内，不要辣');await button(c,'发送');await text(a,'两个人，一百以内，不要辣');await a.getByText('两个人，一百以内，不要辣',{exact:true}).click();await a.locator('.el-drawer:visible').waitFor();assert.equal(await a.locator('.el-drawer:visible').evaluate(el=>Math.round(el.getBoundingClientRect().width)),720);await text(a,'① 对话回放');await a.locator('.el-drawer:visible .el-drawer__close-btn').click()
 await a.getByRole('tab',{name:'配置',exact:true}).click();await a.getByRole('switch').last().locator('..').click();await text(a,'已同步到顾客端')
 await a.getByRole('switch').last().locator('..').click();await button(a,'测试连接');await text(a,'连接正常')
 console.log('PASS C05 AI → A08 live log / 720px drawer / AI config switch / connection test')
 await route('/dishes');await a.locator('.el-table__body tr').first().getByRole('button',{name:'编辑',exact:true}).click();await button(a,'AI 写描述');await button(a,'替换');await a.waitForTimeout(3000);const desc=a.getByRole('textbox',{name:'描述',exact:true});assert.ok((await desc.inputValue()).length>5);await desc.fill('最正宗的面，降火');await button(a,'保存');await text(a,'描述里还有违禁词');await button(a,'一键替换');await button(a,'保存');await a.locator('.el-drawer:visible').waitFor({state:'hidden'})
 await route('/tables');await a.getByRole('button',{name:'预览',exact:true}).first().click();await a.getByAltText('桌牌预览',{exact:true}).waitFor();await a.locator('.el-dialog__headerbtn').click()
 for(const [label,magic] of [['下载全部桌牌 PDF','%PDF'],['下载二维码 ZIP','PK']]){const event=a.waitForEvent('download');await button(a,label);const download=await event;assert.equal(await download.failure(),null);const stream=await download.createReadStream();const chunks=[];for await(const x of stream)chunks.push(x);const bytes=Buffer.concat(chunks);assert.ok(bytes.length>1000);assert.ok(bytes.subarray(0,4).toString().startsWith(magic));console.log('PASS '+label+' '+bytes.length+' bytes')}
 await button(a,'+ 批量添加');await button(a,'确认生成');await text(a,'C1 桌')
 await route('/words');await button(a,'+ 添加词');await a.getByPlaceholder('词条',{exact:true}).fill('测试热词');await a.getByPlaceholder('替换词（留空删除短句）',{exact:true}).fill('现做');await button(a,'添加');await text(a,'测试热词');await route('/words');await text(a,'测试热词');await a.locator('textarea').fill('最正宗的面，降火');await button(a,'检测');await text(a,'发现');await button(a,'一键替换并复制');assert.ok(!(await a.locator('textarea').inputValue()).includes('最正宗'))
 await route('/settings');await a.getByRole('textbox',{name:'公告',exact:true}).fill('测试热词');await button(a,'保存设置');await text(a,'请检查店名和公告内容');await button(a,'一键替换');assert.equal(await a.getByRole('textbox',{name:'公告',exact:true}).inputValue(),'现做');await a.getByRole('textbox',{name:'公告',exact:true}).fill('今日现做，欢迎光临');await button(a,'保存设置');await a.locator('.stick').waitFor({state:'hidden'});await route('/settings');assert.equal(await a.getByRole('textbox',{name:'公告',exact:true}).inputValue(),'今日现做，欢迎光临')
 await go(c,'/menu');await text(c,'今日现做，欢迎光临');await a.getByRole('button',{name:'发送测试消息',exact:true}).first().click();await text(a,'发送失败，请检查地址');await a.getByRole('textbox',{name:'联系电话',exact:true}).fill('12345678');await button(a,'放弃');assert.equal(await a.getByRole('textbox',{name:'联系电话',exact:true}).inputValue(),'');
 console.log('PASS A04 AI description and word blocking / A07 preview PDF ZIP batch / A09 replace / A10 persistence')
 await k.evaluate(async()=>{if(document.fullscreenElement)await document.exitFullscreen()})
 for(const [width,height] of [[375,812],[1280,800],[1920,1080]]){
  for(const p of [a,c,k])await p.setViewportSize({width,height})
  for(const path of ['/','/dishes','/categories','/orders','/tables','/ai','/words','/settings']){await route(path);assert.ok(await a.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),path+' overflow '+width)}
  for(const path of ['/menu','/ai','/orders']){await go(c,path);await c.waitForTimeout(200);assert.ok(await c.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'customer '+path+' '+width)}
  if(width>500)for(const name of ['看板','合并','已完成']){await k.getByRole('link',{name,exact:true}).click();assert.ok(await k.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'KDS '+name+' '+width)}
  for(const p of [c,k])assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),p.url()+' overflow '+width)
 }
 assert.deepEqual(errors,[]);console.log('PASS 375×812 / 1280×800 / 1920×1080 no horizontal overflow, zero console errors and pageerrors')
 console.log('Browser checks passed')
}catch(e){console.error('ADMIN',a.url(),(await a.locator('body').innerText()).slice(-1400));console.error('CUSTOMER',(await c.locator('body').innerText()).slice(-1000));console.error('KDS',(await k.locator('body').innerText()).slice(-1000));console.error('ERRORS',errors);throw e}finally{await ctx.close();await browser.close()}
