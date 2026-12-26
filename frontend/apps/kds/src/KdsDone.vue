<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {ChevronLeft,ChevronRight} from 'lucide-vue-next'
import {t,type Order} from '@xiangkou/shared'
import {clock,delivery,mean,tableLabel} from '@xiangkou/shared/utils/service'
import {useKitchen} from './store'
const k=useKitchen(),page=ref(1)
const done=computed(()=>k.today.filter(o=>o.status==='done').sort((a,b)=>(b.timeline.done??0)-(a.timeline.done??0)))
const pages=computed(()=>Math.max(1,Math.ceil(done.value.length/20)))
watch(pages,v=>page.value=Math.min(page.value,v))
const minutes=(o:Order)=>((o.timeline.ready??o.createdAt)-o.createdAt)/60000
function back(o:Order){if(confirm(o.pickupNo+' 号确定撤回到待取餐？'))void k.move(o,'ready','退回待取餐')}
</script>
<template><main class="done">
<h2>今日完成 {{done.length}} 单 · 平均出餐 {{mean(done.map(minutes)).toFixed(1)}} 分钟 · 平均送达后厨 {{mean(done.flatMap(o=>delivery(o)??[])).toFixed(2)}} 秒</h2>
<div class="doneRow"><span>取餐号</span><span>桌号</span><span>菜品</span><span>下单时间</span><span>出餐时间</span><span>总用时</span><span>操作</span></div>
<div class="doneRow" v-for="o in done.slice((page-1)*20,page*20)" :key="o.orderNo"><b class="num">{{o.pickupNo}}</b>{{tableLabel(o)}}<span>{{o.items.map(i=>i.name+' ×'+i.qty).join('、')}}</span>{{clock(o.createdAt)}}<span>{{o.timeline.ready?clock(o.timeline.ready):'—'}}</span>{{minutes(o).toFixed(1)}} 分钟<button class="big" @click="back(o)">{{t('kds.doneRevert')}}</button></div>
<div class="pager"><button class="big" :disabled="page===1" aria-label="上一页" @click="page--"><ChevronLeft/></button>{{page}} / {{pages}}<button class="big" :disabled="page===pages" aria-label="下一页" @click="page++"><ChevronRight/></button></div>
</main></template>