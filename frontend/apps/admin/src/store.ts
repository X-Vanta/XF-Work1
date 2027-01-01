import {computed,ref} from 'vue'
import {defineStore} from 'pinia'
import {bus,day,t,useMock,netQty,type ServiceAlert,type Dish,type Menu,type Order,type AiLogEntry} from '@xiangkou/shared'
import {active} from '@xiangkou/shared/utils/service'
import {settings} from '@xiangkou/shared/data/mockMenu'
import {authenticated,clone,notice} from './utils'
export const useAdmin=defineStore('admin',()=>{
 const alerts=ref<ServiceAlert[]>([])
 function alert(entry:ServiceAlert){if(authenticated())alerts.value.unshift(entry)}
 bus.on('staff:call',alert)
 bus.on('order:reminded',entry=>{
  alert(entry)
  const order=orders.value.find(item=>item.orderNo===entry.orderNo)
  if(order){order.remindCount=entry.count;order.lastRemindAt=entry.at}
 })
 const menu=ref<Menu>({settings:{...settings},tables:[],categories:[],dishes:[],version:0}),orders=ref<Order[]>([]),logs=ref<AiLogEntry[]>([]),words=ref(bus.words())
 const date=ref(day()),online=ref(navigator.onLine&&useMock),loading=ref(true),error=ref(false),detail=ref('')
 const shop=computed(()=>menu.value.settings),today=computed(()=>orders.value.filter(o=>day(o.createdAt)===date.value&&o.status!=='cancelled'))
 const pending=computed(()=>orders.value.filter(active))
 const hot=computed(()=>{
 const result=new Map<string,number>()
 for(const o of today.value)for(const i of o.items)if(netQty(i))result.set(i.name,(result.get(i.name)??0)+netQty(i))
 return [...result.entries()].sort((a,b)=>b[1]-a[1])
 })
 const fresh=ref(new Set<string>())
 function flash(key:string,ms=1000){fresh.value.add(key);setTimeout(()=>fresh.value.delete(key),ms)}
 let revision=0
 async function reload(){const token=++revision;const next=await bus.getMenu();if(token===revision)menu.value=next}
 async function init(){
 if(!authenticated())return
 try{
 error.value=false
 await reload()
 orders.value=await bus.getOrders()
 logs.value=await bus.getLogs()
 words.value=await bus.getWords()
 }catch{error.value=true}finally{loading.value=false}
 }
 async function save(edit:(draft:Menu)=>void,message='已保存'){
 const draft=clone(menu.value)
 edit(draft)
 try{await bus.saveMenu(draft,draft.version);await reload();notice(message);return true}
 catch(e){if(e instanceof Error&&'status' in e&&e.status===409){await reload();notice('菜单已变化，请核对后再保存');return false}
 notice(e instanceof Error&&e.message==='WORD_BLOCKED'?t('admin.wordBlockSave'):'没保存上，请检查内容与存储空间');return false}
 }
 async function patch(dish:Dish,data:Partial<Dish>){
 try{Object.assign(dish,await bus.updateDish(dish.id,data));flash('dish'+dish.id,600);notice(t('admin.synced'));return true}
 catch{notice('没保存上，再试一次');return false}
 }
 bus.on('menu:reload',()=>{if(authenticated())void reload().catch(()=>error.value=true)})
 function refreshVersion(){if(authenticated())void reload().catch(()=>error.value=true)}
 bus.on('menu:dish_updated',data=>{refreshVersion();const dish=menu.value.dishes.find(d=>d.id===data.id);if(dish){Object.assign(dish,data);flash('dish'+data.id,600)}})
 bus.on('store:status',data=>{Object.assign(shop.value,data);refreshVersion()})
 bus.on('words:updated',data=>words.value=data)
 bus.on('order:new',o=>{if(authenticated()&&!orders.value.some(x=>x.orderNo===o.orderNo)){orders.value.unshift(o);flash(o.orderNo)}})
 bus.on('order:status',({orderNo,status,at})=>{
 const o=orders.value.find(x=>x.orderNo===orderNo)
 if(o){
 const stages=['submitted','received','cooking','ready','done'] as const
 const i=stages.findIndex(x=>x===status)
 if(i>=0)for(const later of stages.slice(i+1))delete o.timeline[later]
 o.status=status;if(status!=='received'||!o.timeline.received)o.timeline[status]=at
 }
 })
 bus.on('order:updated',patch=>{
 const o=orders.value.find(x=>x.orderNo===patch.orderNo)
 if(o){
 Object.assign(o,patch)
 if(patch.timeline)o.timeline={...o.timeline,...patch.timeline}
 }else if(authenticated()){
 void bus.getOrders().then(list=>{orders.value=list}).catch(()=>{/* ignore */})
 }
 })
 bus.on('ai:log',log=>{if(authenticated()){logs.value=[log,...logs.value.filter(x=>x.messageId!==log.messageId)].slice(0,200);flash(log.messageId)}})
 bus.on('connection',v=>{online.value=v.online;if(v.online)void init()})
 window.addEventListener('offline',()=>online.value=false)
 window.addEventListener('online',()=>{if(useMock)online.value=true;void init()})
 setInterval(()=>date.value=day(),30000)
 return {alerts,date,online,menu,shop,today,hot,orders,pending,logs,words,fresh,loading,error,detail,init,patch,save,flash}
})
