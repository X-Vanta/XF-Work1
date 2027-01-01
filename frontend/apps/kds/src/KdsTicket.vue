<script setup lang="ts">
import {computed} from 'vue'
import {Printer,X} from 'lucide-vue-next'
import {t,specText,netQty,type Order} from '@xiangkou/shared'
import {sequence,clock,formatSec,delivery,tableLabel} from '@xiangkou/shared/utils/service'
import {useKitchen,elapsed,isNew} from './store'
import KdsBigButton from './KdsBigButton.vue'
const p=defineProps<{order:Order;large?:boolean}>()
const k=useKitchen(),minutes=computed(()=>(k.now-p.order.createdAt)/60000)
const number=computed(()=>sequence(p.order,k.orders))
const compact=computed(()=>!p.large&&(p.order.status==='ready'||(isNew(p.order)&&k.list.length>30)))
function advance(){
 const o=p.order
 if(isNew(o))void k.move(o,'cooking','开始制作')
 else if(o.status==='cooking')void k.move(o,'ready','出餐')
 else if(o.status==='ready')void k.move(o,'done','取餐')
}
</script>
<template>
<article class="ticket" :class="[order.status,{large,compact,warn:minutes>=k.shop.warnMinutes,urgent:minutes>=k.shop.urgentMinutes}]" tabindex="0" @click="!large&&(k.detail=order.orderNo)" @keydown.enter.self="k.detail=order.orderNo">
<button v-if="large" style="float:right" aria-label="关闭订单" @click.stop="k.detail=''"><X/></button>
<mark v-if="order.remindCount" class="orderRemark">催单 ×{{order.remindCount}}</mark>
<div class="between"><strong class="serif" :class="{pill:order.dineType==='takeaway'}">{{tableLabel(order)}}</strong><time class="num">{{elapsed(order,k.now)}}</time></div>
<div class="between meta"><span class="num">#{{order.pickupNo}}</span><small v-if="order.dineType==='dine_in'&&!compact">堂食</small><span v-if="number>1" class="pill">{{t('kds.sameTable',{n:number})}}</span><span v-if="order.parentNo" class="pill">加菜单</span></div>
<mark v-if="!compact&&order.remark" class="orderRemark">整单备注 · {{order.remark}}</mark>
<div v-for="(item,i) in order.items" :key="i" class="food"><b class="num">{{netQty(item)}}</b> {{item.name}}
<mark v-if="item.refundedQty">退菜 · 原 {{item.qty}} 份 · 实做 {{netQty(item)}} 份</mark>
<template v-if="!compact"><small v-if="specText(item.specKey)">{{specText(item.specKey)}}</small><mark v-if="item.remark">{{item.remark}}</mark></template>
<small v-else-if="order.status==='ready'&&specText(item.specKey)">{{specText(item.specKey)}}</small>
</div>
<mark v-if="compact&&order.status==='ready'&&(order.remark||order.items.some(i=>i.remark))" class="readyNote">忌口核对 · {{[order.remark,...order.items.map(i=>i.remark)].filter(Boolean).join(' / ')}}</mark>
<mark v-else-if="compact&&isNew(order)&&(order.remark||order.items.some(i=>i.remark))" class="readyNote">有备注 · 点击查看</mark>
<div v-if="large"><p v-if="order.people">{{order.people}} 人 · 需 {{order.people}} 套餐具</p><small>下单 {{clock(order.createdAt)}} · 送达后厨用时 {{formatSec(delivery(order))}}</small></div>
<div class="actions" @click.stop>
<KdsBigButton :disabled="!!k.offline||order.status==='submitted'" @apply="advance">{{t(isNew(order)?'kds.btnStart':order.status==='cooking'?'kds.btnReady':'kds.btnDone')}}</KdsBigButton>
<button v-if="large||order.status!=='ready'" class="big" @click="k.preview=order.orderNo"><Printer/>{{large?'预览小票':t('kds.btnPrint')}}</button>
<KdsBigButton v-if="large&&order.status==='cooking'" @apply="k.move(order,'received','退回新单')">退回新单</KdsBigButton>
<KdsBigButton v-if="large&&order.status==='ready'" @apply="k.move(order,'cooking','退回制作中')">退回制作中</KdsBigButton>
</div>
<div v-if="order.status==='cancelled'" class="cancel">已取消</div>
</article>
</template>
