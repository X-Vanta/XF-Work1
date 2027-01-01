<script setup lang="ts">
import {computed,nextTick,ref,watch} from 'vue'
import type {ServiceAlert} from '@xiangkou/shared'
import {t,type Order} from '@xiangkou/shared'
import {clock} from '@xiangkou/shared/utils/service'
import {useKitchen} from './store'
import KdsTicket from './KdsTicket.vue'
import KdsBigButton from './KdsBigButton.vue'
const k=useKitchen()
const columns=[t('kds.colNew'),t('kds.colCooking'),t('kds.colReady')]
const first=ref<HTMLElement>(),unseen=ref(0)
watch(()=>k.estimate,open=>{if(open)void k.loadShop()})
const soldCount=computed(()=>k.dishes.filter(dish=>dish.soldOut).length)
function alertText(alert:ServiceAlert){return 'pickupNo' in alert?'顾客催单 ×'+alert.count:'呼叫服务员'}
function alertKey(alert:ServiceAlert){return 'pickupNo' in alert?alert.orderNo+alert.at:alert.at+alert.table}
function stage(o:Order){return k.cancelled[o.orderNo]??o.status}
const lists=computed(()=>['received','cooking','ready'].map(status=>k.orders.filter(o=>stage(o)===status||(status==='received'&&stage(o)==='submitted')).sort((a,b)=>{
 const key=status==='cooking'?'cooking':status==='ready'?'ready':'submitted'
 return (a.timeline[key]??a.createdAt)-(b.timeline[key]??b.createdAt)
})))
function end(){const e=first.value;return !e||e.scrollTop+e.clientHeight>=e.scrollHeight-3}
watch(()=>k.latest,async()=>{await nextTick();if(!end())unseen.value++})
function bottom(){first.value?.scrollTo({top:first.value.scrollHeight,behavior:'smooth'});unseen.value=0}
</script>
<template>
<header class="est-head" role="status"><strong>订单提醒</strong><button v-for="alert in k.alerts" :key="alertKey(alert)" class="alert-row" @click="k.clearAlert(alert)"><b>{{alert.table==='takeaway'?'打包':alert.table+' 桌'}}</b><span>{{alertText(alert)}}</span><span>{{clock(alert.at)}} · 已知晓</span></button><span v-if="!k.alerts.length" class="muted">暂无提醒</span>
<button class="estimate-toggle" @click="k.estimate=!k.estimate">估清 · {{soldCount}}</button></header>
<div v-if="k.estimate" class="mask" @click.self="k.estimate=false"><aside class="drawer" role="dialog" aria-modal="true" aria-label="估清菜品" @keydown.esc="k.estimate=false">
<h2 class="between">门店菜品 <button class="big" @click="k.estimate=false">关闭</button></h2>
<small>按住菜品切换估清。余量为 0 时恢复将改为不限量。</small>
<section v-for="category in [...new Set(k.dishes.map(dish=>dish.category))]" :key="category"><h3>{{category}}</h3>
<KdsBigButton v-for="dish in k.dishes.filter(entry=>entry.category===category)" :key="dish.id" class="estimate-dish row" :class="{sold:dish.soldOut}" :disabled="!!k.offline" @apply="k.toggleSoldOut(dish,!dish.soldOut)"><span class="grow">{{dish.name}}</span><small>{{dish.stock==null?'不限量':'余 '+dish.stock+' 份'}}</small><b>{{dish.soldOut?'按住恢复':'按住估清'}}</b></KdsBigButton>
</section></aside></div>
<main class="board">
<section v-for="(col,i) in lists" :key="i" class="column">
<h2>{{columns[i]}} · <b :key="col.length">{{col.length}}</b></h2>
<div class="tickets" :ref="el=>{if(i===0)first=el as HTMLElement}" @scroll="i===0&&end()&&(unseen=0)">
<KdsTicket v-for="o in col" :key="o.orderNo" :order="o"/>
</div>
<div v-if="!col.length" class="empty"><h2 v-if="!i&&!k.list.length">{{t('kds.emptyAll')}}<br>{{clock(k.now)}}</h2><template v-else>{{i?'暂无'+columns[i]+'订单':t('kds.emptyNew')}}</template></div>
<button class="unseen" v-if="!i&&unseen&&col.length" @click="bottom">↓ 新单 {{unseen}}</button>
</section>
</main></template>
<style scoped>
.est-head,.alert-row,.estimate-toggle,.estimate-dish{display:flex;gap:12px;align-items:center;white-space:nowrap;min-height:52px}
.est-head{overflow-x:auto;flex:none;padding:4px 16px;background:var(--c-surface-2)}
.estimate-toggle{margin-left:auto;position:sticky;right:0;background:var(--c-surface);border-radius:10px;padding-inline:18px}
.alert-row{background:var(--cinnabar);padding-inline:16px;border-radius:10px}
.estimate-dish{justify-content:space-between;padding-inline:12px;font-size:18px;touch-action:pan-y}
.estimate-dish.sold{background:var(--c-alert-bg)}
</style>
