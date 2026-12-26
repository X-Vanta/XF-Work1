<script setup lang="ts">
import {computed,onMounted,onUnmounted,ref,watch} from 'vue'
import {init,use,type ECharts} from 'echarts/core'
import {LineChart} from 'echarts/charts'
import {GridComponent,TooltipComponent} from 'echarts/components'
import {CanvasRenderer} from 'echarts/renderers'
import {t,day,yuan,type Order} from '@xiangkou/shared'
import {mean,delivery,formatSec} from '@xiangkou/shared/utils/service'
import {useAdmin} from './store'
import {options} from './styles/chartTheme'
import StatCard from './StatCard.vue'
import LiveOrderFeed from './LiveOrderFeed.vue'
use([GridComponent,TooltipComponent,LineChart,CanvasRenderer])
const s=useAdmin(),range=ref(7),el=ref<HTMLElement>()
const date=computed(()=>new Date(+s.date.slice(0,4),+s.date.slice(4,6)-1,+s.date.slice(-2)))
function past(n:number){const d=new Date(date.value);d.setDate(d.getDate()-n);return day(+d)}
const sales=(id:string)=>s.orders.filter(o=>day(o.createdAt)===id&&o.status!=='cancelled')
function metrics(list:Order[]){
 const revenue=list.reduce((a,o)=>a+o.totalFen,0)
 return [revenue,list.length,list.length?Math.round(revenue/list.length):0]
}
const stats=computed(()=>{
 const prev=metrics(sales(past(1)))
 return metrics(s.today).map((v,i)=>{
 const diff=v-prev[i]
 return {label:[t('admin.statRevenue'),t('admin.statOrders'),t('admin.statAvg')][i],value:i===1?v:'¥ '+yuan(v),up:diff>0,caption:t('admin.vsYesterday',{v:(diff>0?'+':'')+(i===1?diff:yuan(diff))})}
 })
})
const times=computed(()=>s.today.flatMap(o=>delivery(o)??[]))
let chart:ECharts|undefined
function draw(){
 const d=Array.from({length:range.value},(_,i)=>past(range.value-1-i))
 chart?.setOption(options(d.map(x=>x.slice(4,6)+'/'+x.slice(6)),d.map(x=>metrics(sales(x))[0]/100)))
}
const observer=new ResizeObserver(()=>chart?.resize())
onMounted(()=>{chart=init(el.value!);observer.observe(el.value!);draw()})
const timer=setInterval(draw,300000)
watch([range,()=>s.today],draw,{deep:true})
onUnmounted(()=>{clearInterval(timer);observer.disconnect();chart?.dispose()})
</script>
<template><div class="stack">
<small>{{date.toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'short'})}} · {{s.shop.open?'营业中':'已打烊'}}（{{s.shop.openTime}}–{{s.shop.closeTime}}）</small>
<div class="grid stats"><StatCard v-for="stat in stats" :key="stat.label" v-bind="stat"/>
<StatCard :label="t('admin.statKitchen')" :value="times.length?formatSec(mean(times)):'—'" :ok="!!times.length&&mean(times)<60" :caption="times.length?'较慢一单 '+formatSec(Math.max(...times)):'等待后厨收单'"/></div>
<div class="grid panels"><section class="card">
<div class="between"><h2>近 {{range}} 天营业额</h2><div><button class="chip" :class="{selected:range===n}" v-for="n in [7,30]" :key="n" @click="range=n">{{n}} 天</button></div></div>
<div ref="el" style="height:280px"/></section>
<section class="card"><h2>{{t('admin.hot')}}</h2>
<p class="muted" v-if="!s.hot.length">今日暂无销售记录</p>
<div class="row rank" v-for="([name,n],i) in s.hot.slice(0,8)" :key="name"><b class="num">{{i+1}}</b><span class="ellipsis">{{name}}</span><div class="grow"><i :style="{width:n/s.hot[0][1]*100+'%'}"/></div><b class="num">{{n}}</b></div></section></div>
<LiveOrderFeed/></div></template>
<style scoped>
.panels{grid-template-columns:minmax(0,2fr) minmax(0,1fr)}
.rank{height:34px;gap:9px}.rank span{max-width:50%}.rank i{display:block;background:var(--ink);opacity:.2;height:8px;border-radius:4px}
.rank:first-of-type i{background:var(--cinnabar);opacity:.6}.rank:nth-of-type(n+4) b:first-child{color:var(--ink-2)}
</style>