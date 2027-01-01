import {defineStore} from 'pinia'
import {computed,nextTick,ref} from 'vue'
import {bus,day,t,useMock,type Dish,type Order,type OrderStatus,type ServiceAlert} from '@xiangkou/shared'
import {formatSec,active,sequence,tableLabel} from '@xiangkou/shared/utils/service'
import {settings} from '@xiangkou/shared/data/mockMenu'
import {printTicket} from '@xiangkou/shared/ui/printTicket'
import {unlock,release,ring} from './devices'
export const isNew=(o:Order)=>o.status==='received'||o.status==='submitted'
export function elapsed(o:Order,now:number){
return formatSec(Math.floor((now-o.createdAt)/1000))
}
const pause=(ms:number)=>new Promise<void>(ok=>setTimeout(ok,ms))
export const useKitchen=defineStore('kitchen',()=>{
 const alerts=ref<ServiceAlert[]>(loadAlerts()),dishes=ref<Dish[]>([]),estimate=ref(false)
 const orders=ref<Order[]>([]),shop=ref({...settings}),now=ref(Date.now()),started=ref(false),sound=ref(true)
 const today=computed(()=>orders.value.filter(o=>day(o.createdAt)===day(now.value)))
 const list=computed(()=>orders.value.filter(active))
 const detail=ref(''),preview=ref(''),latest=ref(''),problem=ref(''),recovered=ref(''),offline=ref(0)
 const undo=ref<{no:string;from:OrderStatus;to:OrderStatus;text:string;at:number}>()
 const cancelled=ref<Record<string,OrderStatus>>({})
 let timer=0,leave:(()=>void)|undefined,flash='',repeat=0,lastBass=0,lastPull=0,generation=0,revision=0
 let socketOnline=useMock,lastMenuPull=0,menuRevision=0
 const toggling=new Set<number>()
 const busy=new Set<string>(),pending=new Set<string>()
 const title=()=>shop.value.name+' · 后厨'
 function quiet(){flash='';document.title=title()}
 const get=(no:string)=>orders.value.find(o=>o.orderNo===no)
 function print(o:Order){return printTicket(o,false,shop.value.name,sequence(o,orders.value))}
 function alarm(low=false){if(sound.value)ring(low)}
 async function acknowledge(o:Order){
 const no=o.orderNo
 if(pending.has(no))return
 pending.add(no)
 const session=generation
 await nextTick()
 await new Promise<void>(ok=>requestAnimationFrame(()=>ok()))
 try{
 for(let n=0;n<4;n++){
 if(session!==generation||offline.value||get(no)?.status!=='submitted')return
 try{await bus.ack(no);return}catch{if(n<3)await pause(1000)}
 }
 problem.value='收单确认失败，请检查连接'
 }finally{pending.delete(no)}
 }
 function incoming(o:Order){
 latest.value=o.orderNo
 flash=t('kds.titleFlash',{table:tableLabel(o)})
 repeat=Date.now()+30000
 alarm()
 if(o.status==='submitted')void acknowledge(o)
 if(shop.value.autoPrint==='new')void print(o)
 }
 async function pull(reconnect=false){
 const session=generation,version=revision
 lastPull=Date.now()
 try{
 const data=await bus.getOrders()
 if(session!==generation||!started.value)return
 if(version!==revision){void pull(reconnect);return}
 const added=data.filter(o=>active(o)&&!get(o.orderNo))
 orders.value=data
 problem.value=''
 if(reconnect){
 recovered.value=t('kds.reconnected',{n:added.length})
 setTimeout(()=>recovered.value='',3000)
 }
 for(const o of added.filter(isNew))incoming(o)
 for(const o of data)if(o.status==='submitted')void acknowledge(o)
 }catch{problem.value='同步订单失败，请重试'}
 }
 async function move(o:Order,to:OrderStatus,action=''){
 const no=o.orderNo,from=o.status
 if(busy.has(no)||from==='cancelled'||from==='submitted'||offline.value)return
 busy.add(no)
 try{
 await bus.setStatus(no,to)
 if(to==='cooking'&&from==='received')repeat=0
 if(to==='ready'&&from==='cooking'&&shop.value.autoPrint==='ready')void print(o)
 detail.value=''
 undo.value=action?{no,from,to,text:t('kds.undo',{no:o.pickupNo,action}),at:Date.now()}:undefined
 if(undo.value){const entry=undo.value;setTimeout(()=>{if(undo.value===entry)undo.value=undefined},5000)}
 }catch{problem.value='操作没有保存，请重试'}finally{busy.delete(no)}
 }
 function revert(){
 const u=undo.value,o=u&&get(u.no)
 if(u&&o?.status===u.to)void move(o,u.from)
 undo.value=undefined
 }
 function connect(){
 if(!started.value)return
 if(!navigator.onLine||!socketOnline){
 if(!offline.value){offline.value=Date.now();lastBass=offline.value;leave?.();leave=undefined;generation++}
 }else if(offline.value){
 offline.value=0;leave=bus.registerKds();void pull(true);void loadShop()
 }
 }
 function tick(){
 const time=now.value=Date.now()
 if(offline.value){if(time-lastBass>=5000){alarm(true);lastBass=time}return}
 if(time-lastPull>=30000)void pull()
 if(!useMock && time-lastMenuPull >= (estimate.value?5000:30000))void loadShop()
 if(!list.value.some(isNew)){repeat=0;quiet()}
 if(flash)document.title=document.title===flash?title():flash
 if(repeat&&time>=repeat){alarm();repeat=time+30000}
 for(const o of list.value)if(o.status==='ready'&&o.timeline.ready&&time-o.timeline.ready>=1800000)void move(o,'done')
 }
 function loadAlerts():ServiceAlert[]{try{return JSON.parse(localStorage.getItem('xiangkou:kdsAlerts')??'[]') as ServiceAlert[]}catch{return []}}
 function addAlert(alert:ServiceAlert){if(!started.value)return;alerts.value=[alert,...alerts.value].slice(0,50);localStorage.setItem('xiangkou:kdsAlerts',JSON.stringify(alerts.value));alarm(true)}
 function clearAlert(alert:ServiceAlert){alerts.value=alerts.value.filter(item=>item!==alert);localStorage.setItem('xiangkou:kdsAlerts',JSON.stringify(alerts.value))}
 async function toggleSoldOut(dish:Dish,soldOut:boolean){
  if(toggling.has(dish.id)||offline.value)return
  toggling.add(dish.id)
  try{
   const updated=await bus.kdsToggleSoldOut(dish.id,soldOut)
   menuRevision++
   const target=dishes.value.find(entry=>entry.id===dish.id)
   if(target)Object.assign(target,updated)
  }catch{problem.value='估清状态同步失败，请重试'}
  finally{toggling.delete(dish.id)}
 }
 async function loadShop(){
  const token=++menuRevision
  lastMenuPull=Date.now()
  try{
   const menu=await bus.getMenu()
   if(token!==menuRevision||!started.value)return
   shop.value=menu.settings;dishes.value=menu.dishes
  }catch{problem.value='店铺信息加载失败'}
 }
 function start(){
 unlock();started.value=true;generation++;orders.value=[];offline.value=0;now.value=Date.now()
 leave=bus.registerKds()
 connect();void loadShop()
 if(!offline.value)void pull()
 timer=window.setInterval(tick,1000)
 }
 function stop(){
 if(!started.value)return
 generation++;started.value=false;clearInterval(timer);leave?.();leave=undefined;alerts.value=[];localStorage.removeItem('xiangkou:kdsAlerts');estimate.value=false
 quiet();release();detail.value=preview.value='';undo.value=undefined
 }
 window.addEventListener('offline',connect);window.addEventListener('online',connect)
 window.addEventListener('pageshow',e=>{if(e.persisted&&started.value){leave=bus.registerKds();void pull(true)}})
 window.addEventListener('pointerdown',quiet);window.addEventListener('keydown',quiet)
 bus.on('connection',v=>{socketOnline=v.online;connect()})
 bus.on('menu:reload',()=>{if(started.value)void loadShop()})
 bus.on('menu:dish_updated',patch=>{
  if(!started.value)return
  const dish=dishes.value.find(entry=>entry.id===patch.id)
  if(dish)Object.assign(dish,patch)
  else void loadShop()
 })
 bus.on('store:status',v=>Object.assign(shop.value,v))
 bus.on('staff:call',alert=>addAlert(alert))
 bus.on('order:reminded',alert=>{addAlert(alert);revision++;const order=get(alert.orderNo);if(order){order.remindCount=alert.count;order.lastRemindAt=alert.at}})
 bus.on('order:new',o=>{
 if(!started.value||offline.value||get(o.orderNo))return
 revision++;orders.value.unshift(o);incoming(o)
 })
 bus.on('order:status',({orderNo:no,status,at})=>{
 if(!started.value||offline.value)return
 const o=get(no)
 if(!o){void pull();return}
 revision++
 if(status==='cancelled'){
 cancelled.value[no]=o.status;alarm(true)
 setTimeout(()=>delete cancelled.value[no],3000)
 }
 if(status!=='received'||!o.timeline.received)o.timeline[status]=at
 o.status=status
 })
 bus.on('order:updated',patch=>{
 if(!started.value||offline.value)return
 const o=get(patch.orderNo)
 if(!o){void pull();return}
 revision++
 if(patch.status==='cancelled'&&o.status!=='cancelled'){
 cancelled.value[patch.orderNo]=o.status;alarm(true)
 setTimeout(()=>delete cancelled.value[patch.orderNo],3000)
 }
 Object.assign(o,patch)
 if(patch.timeline)o.timeline={...o.timeline,...patch.timeline}
 })
 return {orders,shop,loadShop,dishes,estimate,alerts,clearAlert,toggleSoldOut,started,sound,now,today,list,offline,recovered,detail,preview,latest,problem,undo,cancelled,get,start,stop,move,revert,pull,print}
})
