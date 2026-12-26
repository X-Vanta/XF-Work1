<script setup lang="ts">
import {computed,ref} from 'vue'
import {Sparkles} from 'lucide-vue-next'
import {bus,t,formatPrice} from '@xiangkou/shared'
import {clock,tableLabel,duration,sequence} from '@xiangkou/shared/utils/service'
import {printTicket} from '@xiangkou/shared/ui/printTicket'
import {useAdmin} from './store'
import {confirmAction,notice} from './utils'
import StatusTag from './StatusTag.vue'
import DotLeaderRow from './DotLeaderRow.vue'
const s=useAdmin(),busy=ref(false),order=computed(()=>s.orders.find(o=>o.orderNo===s.detail)),ai=computed(()=>order.value?.items.filter(i=>i.ai).length)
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
<el-timeline>
<template v-for="(label,key) in timeline" :key="key"><el-timeline-item v-if="order.timeline[key]||key!=='cancelled'&&order.status!=='cancelled'" :hollow="!order.timeline[key]" :type="key==='received'?'success':'info'">
<span class="num">{{order.timeline[key]?clock(order.timeline[key]!):'—'}}</span>　{{label}} <b v-if="key==='received'&&order.timeline.received" class="green">送达用时 {{duration(order)}}</b></el-timeline-item></template>
</el-timeline>
<div class="card stack"><DotLeaderRow v-for="(item,i) in order.items" :item="item" :key="i"/>
<div v-if="order.packFee" class="between">打包费 <span>{{formatPrice(order.packFee)}}</span></div>
<h1 class="between">合计 <span class="num">{{formatPrice(order.totalFen)}}</span></h1></div>
<p v-if="order.remark" class="alert">备注 · {{order.remark}}</p><p v-if="ai"><Sparkles/> 含 AI 推荐 {{ai}} 样</p>
</div>
<template #footer><template v-if="order">
<el-dropdown trigger="click" @command="print"><el-button>{{t('admin.reprint')}}</el-button><template #dropdown><el-dropdown-menu><el-dropdown-item :command="false">后厨联</el-dropdown-item><el-dropdown-item :command="true">顾客联</el-dropdown-item></el-dropdown-menu></template></el-dropdown>
<el-button class="red" :disabled="busy" v-if="!['done','cancelled'].includes(order.status)" @click="cancel">取消订单</el-button>
<el-button type="primary" :loading="busy" v-if="nextAction" @click="advance">{{nextAction.label}}</el-button>
</template></template>
</el-drawer>
</template>