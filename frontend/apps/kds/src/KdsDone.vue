<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {ChevronLeft,ChevronRight} from 'lucide-vue-next'
import {t,netQty,type Order} from '@xiangkou/shared'
import {clock,delivery,formatSec,mean,tableLabel} from '@xiangkou/shared/utils/service'
import {useKitchen} from './store'
const k=useKitchen(),page=ref(1)
const done=computed(()=>k.today.filter(o=>o.status==='done').sort((a,b)=>(b.timeline.done??0)-(a.timeline.done??0)))
const pages=computed(()=>Math.max(1,Math.ceil(done.value.length/20)))
watch(pages,v=>page.value=Math.min(page.value,v))
const cookTime=(order:Order)=>order.timeline.ready ? [(order.timeline.ready-order.createdAt)/1000] : []
const average=(samples:number[])=>formatSec(samples.length?mean(samples):null)
const target=ref<Order>()
function proceed(){if(target.value?.status==='done')void k.move(target.value,'ready','退回待取餐');target.value=undefined}
</script>
<template><main class="done">
<h2>今日完成 {{done.length}} 单 · 平均出餐 {{average(done.flatMap(cookTime))}} · 平均送达后厨 {{average(done.flatMap(o=>delivery(o)??[]))}}</h2>
<div class="doneRow"><span>取餐号</span><span>桌号</span><span>菜品</span><span>下单时间</span><span>出餐时间</span><span>总用时</span><span>操作</span></div>
<div class="doneRow" v-for="o in done.slice((page-1)*20,page*20)" :key="o.orderNo"><b class="num">{{o.pickupNo}}</b>{{tableLabel(o)}}<span>{{o.items.map(i=>i.name+' ×'+netQty(i)).join('、')}}</span>{{clock(o.createdAt)}}<span>{{o.timeline.ready?clock(o.timeline.ready):'—'}}</span>{{formatSec(cookTime(o)[0]??null)}}<button class="big" @click="target=o">{{t('kds.doneRevert')}}</button></div>
<div v-if="target" class="mask" @click.self="target=undefined" @keydown.esc="target=undefined"><section class="paper" role="alertdialog" aria-modal="true" aria-label="撤回订单"><h2>{{target.pickupNo}} 号确定撤回到待取餐？</h2><button class="big" @click="target=undefined">取消</button><button class="big" @click="proceed">确认撤回</button></section></div>
<div class="pager"><button class="big" :disabled="page===1" aria-label="上一页" @click="page--"><ChevronLeft/></button>{{page}} / {{pages}}<button class="big" :disabled="page===pages" aria-label="下一页" @click="page++"><ChevronRight/></button></div>
</main></template>
