<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {Sparkles} from 'lucide-vue-next'
import {bus,t,formatPrice,netQty,type OrderMeta} from '@xiangkou/shared'
import {clock,tableLabel,duration,sequence} from '@xiangkou/shared/utils/service'
import {printTicket} from '@xiangkou/shared/ui/printTicket'
import {useAdmin} from './store'
import {confirmAction,notice} from './utils'
import StatusTag from './StatusTag.vue'
import DotLeaderRow from './DotLeaderRow.vue'
const s=useAdmin(),busy=ref(false),order=computed(()=>s.orders.find(o=>o.orderNo===s.detail)),ai=computed(()=>order.value?.items.filter(i=>i.ai).length)
const meta=ref<OrderMeta>(),refundId=ref<number>(),qty=ref(1),reason=ref(''),table=ref(''),failed=ref(false)
const targets=computed(()=>s.menu.tables.filter(entry=>entry.enabled&&entry.id!==order.value?.table))
let revision=0
async function loadMeta(){
 const token=++revision, no=s.detail
 if(!no)return
 failed.value=false
 try{
  const response=await bus.getOrderMeta(no)
  if(token===revision&&s.detail===no)meta.value=response
 }catch{if(token===revision)failed.value=true}
}
watch(()=>s.detail,()=>{meta.value=undefined;refundId.value=undefined;table.value='';void loadMeta()},{immediate:true})
watch(()=>[order.value?.status,order.value?.adjustments?.length,order.value?.remindCount,s.orders.length],()=>{if(s.detail)void loadMeta()})
function beginRefund(id:number){refundId.value=id;qty.value=1;reason.value=''}
async function adjust(item?:OrderMeta['items'][number]){
 const no=s.detail,destination=table.value,amount=qty.value,note=reason.value.trim()
 if(!no || busy.value)return
 if(item && (!Number.isInteger(amount)||amount<1||amount>netQty(item)))return notice('请核对退菜份数')
 if(!item&&!targets.value.some(entry=>entry.id===destination))return notice('请选择目标桌号')
 const prompt=item?'确认退 '+item.name+' ×'+amount+'？':'确认换到 '+destination+' 桌？'
 busy.value=true
 try{
  if(!await confirmAction(prompt)||no!==s.detail)return
  const updated=item?await bus.refundOrderItem(no,item.id,amount,note||undefined):await bus.transferOrderTable(no,destination)
  syncOrder(updated)
  if(s.detail===no){refundId.value=undefined;table.value='';await loadMeta()}
  notice(item?'已退菜并更新金额':'已换桌')
 }catch(error){notice(error instanceof Error?error.message:'调整失败，请重试');void loadMeta()}
 finally{busy.value=false}
}
const timeline={submitted:'顾客下单',received:'后厨已收单',cooking:'开始制作',ready:'出餐',done:'已取餐',cancelled:'已取消'}
const nextAction=computed<{status:'cooking'|'ready'|'done';label:string}|null>(()=>{
 const st=order.value?.status
 if(st==='submitted'||st==='received')return {status:'cooking',label:'开始制作'}
 if(st==='cooking')return {status:'ready',label:'标为待取餐'}
 if(st==='ready')return {status:'done',label:'确认已取餐'}
 return null
})
function syncOrder(updated:Awaited<ReturnType<typeof bus.adminOrderStatus>>){
 const idx=s.orders.findIndex(o=>o.orderNo===updated.orderNo)
 if(idx>=0)s.orders[idx]=updated
}
async function advance(){
 const o=order.value,act=nextAction.value
 if(!o||!act||busy.value)return
 busy.value=true
 try{
  const updated=await bus.adminOrderStatus(o.orderNo,act.status)
  syncOrder(updated)
  notice('已更新为「'+act.label.replace(/^(标为|确认)/,'')+'」')
 }catch(e){
  notice(e instanceof Error&&e.message?e.message:'状态更新失败，请重试')
 }finally{busy.value=false}
}
async function cancel(){
 const o=order.value
 if(!o||busy.value)return
 if(!await confirmAction(t('admin.orderCancelConfirm'),'取消订单'))return
 busy.value=true
 try{
  const updated=await bus.adminCancelOrder(o.orderNo,'店主后台取消')
  syncOrder(updated)
  notice('订单已取消并同步通知')
 }catch(e){
  notice(e instanceof Error&&e.message?e.message:'取消失败，请重试')
 }finally{busy.value=false}
}
function print(customer:boolean){const o=order.value;if(o)void printTicket(o,customer,s.shop.name,sequence(o,s.orders))}
</script>
<template>
<el-drawer :model-value="!!order" append-to-body size="520px" title="订单详情" @close="s.detail=''">
<div v-if="order" class="stack">
<div class="row"><b class="num" style="font-size:28px">{{order.pickupNo}}</b><StatusTag :status="order.status"/>{{tableLabel(order)}} {{order.dineType==='dine_in'?' · 堂食':''}} {{order.people?' · '+order.people+' 人':''}}</div>
<div v-if="failed" class="alert">订单详情加载失败 <el-button @click="loadMeta">重试</el-button></div>
<p v-if="meta?.cancelReason" class="alert">取消原因 · {{meta.cancelReason}}</p>
<p>催单 {{meta?.remindCount??order.remindCount??0}} 次</p>
<div v-if="order.dineType==='dine_in'&&nextAction" class="row">
<el-select v-model="table" placeholder="选择目标桌号" clearable><el-option v-for="entry in targets" :key="entry.id" :label="entry.id+' 桌'" :value="entry.id"/></el-select>
<el-button :disabled="busy||!table" @click="adjust()">换桌</el-button></div>
<el-timeline>
<template v-for="(label,key) in timeline" :key="key"><el-timeline-item v-if="order.timeline[key]||key!=='cancelled'&&order.status!=='cancelled'" :hollow="!order.timeline[key]" :type="key==='received'?'success':'info'">
<span class="num">{{order.timeline[key]?clock(order.timeline[key]!):'—'}}</span>　{{label}} <b v-if="key==='received'&&order.timeline.received" class="green">送达用时 {{duration(order)}}</b></el-timeline-item></template>
</el-timeline>
<div class="card stack"><template v-if="meta">
<div v-for="item in meta.items" :key="item.id">
<DotLeaderRow :item="item"/>
<small v-if="item.refundedQty">原 {{item.qty}} 份 · 已退 {{item.refundedQty}} 份</small>
<template v-if="order.status!=='cancelled'&&netQty(item)">
<div v-if="refundId===item.id" class="stack"><el-input-number v-model="qty" aria-label="退菜份数" :min="1" :max="netQty(item)" :precision="0"/>
<el-input v-model="reason" maxlength="80" placeholder="退菜原因（选填）"/>
<div><el-button :disabled="busy" @click="refundId=undefined">取消</el-button><el-button :loading="busy" type="primary" @click="adjust(item)">确认退菜</el-button></div>
</div><el-button v-else text :disabled="busy" @click="beginRefund(item.id)">退菜</el-button>
</template></div></template>
<template v-else><DotLeaderRow v-for="(item,index) in order.items" :key="index" :item="item"/></template>
<div v-if="order.packFee" class="between">打包费 <span>{{formatPrice(order.packFee)}}</span></div>
<h1 class="between">合计 <span class="num">{{formatPrice(order.totalFen)}}</span></h1></div>
<section v-if="meta?.children.length" class="stack"><h3>关联加菜单</h3>
<button v-for="child in meta.children" :key="child.orderNo" class="between" @click="s.detail=child.orderNo">{{child.pickupNo}} 号 · {{clock(child.createdAt)}} <StatusTag :status="child.status"/> {{formatPrice(child.totalFen)}}</button></section>
<section v-if="meta?.adjustments.length"><h3>调整记录</h3><el-timeline><el-timeline-item v-for="(entry,index) in meta.adjustments" :key="index" :timestamp="clock(entry.at)">
{{entry.detail}} <span v-if="entry.deltaFen!=null">{{formatPrice(entry.deltaFen)}}</span></el-timeline-item></el-timeline></section>
<p v-if="order.remark" class="alert">备注 · {{order.remark}}</p><p v-if="ai"><Sparkles/> 含 AI 推荐 {{ai}} 样</p>
</div>
<template #footer><template v-if="order">
<el-dropdown trigger="click" @command="print"><el-button>{{t('admin.reprint')}}</el-button><template #dropdown><el-dropdown-menu><el-dropdown-item :command="false">后厨联</el-dropdown-item><el-dropdown-item :command="true">顾客联</el-dropdown-item></el-dropdown-menu></template></el-dropdown>
<el-button class="red" :disabled="busy" v-if="!['done','cancelled'].includes(order.status)" @click="cancel">取消订单</el-button>
<el-button type="primary" :loading="busy" v-if="nextAction" @click="advance">{{nextAction.label}}</el-button>
</template></template>
</el-drawer>
</template>
