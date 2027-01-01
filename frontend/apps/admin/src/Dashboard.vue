<script setup lang="ts">
import {computed,onMounted,onUnmounted,ref,watch} from 'vue'
import {init,use,type ECharts} from 'echarts/core'
import {LineChart} from 'echarts/charts'
import {GridComponent,TooltipComponent} from 'echarts/components'
import {CanvasRenderer} from 'echarts/renderers'
import {notice} from './utils'
import {bus,t,day,yuan,type Order,type AnalyticsSummary,type InsightFocus,type InsightResult} from '@xiangkou/shared'
import {mean,delivery,formatSec} from '@xiangkou/shared/utils/service'
import {useAdmin} from './store'
import {options} from './styles/chartTheme'
import StatCard from './StatCard.vue'
import LiveOrderFeed from './LiveOrderFeed.vue'
use([GridComponent,TooltipComponent,LineChart,CanvasRenderer])
const s=useAdmin(),range=ref(7),el=ref<HTMLElement>()
const summary=ref<AnalyticsSummary>(),insights=ref<InsightResult>(),generating=ref<InsightFocus>(),failed=ref(false)
const focuses={daily:'今日复盘',prep:'明日备料',menu:'菜单诊断'} as const
const sections={highlights:'经营亮点',prepAdvice:'备料建议',operationsAdvice:'排班运营',menuAdvice:'菜单建议'} as const
const peak=computed(()=>Math.max(1,...(summary.value?.hourly.map(entry=>entry.orderCount)??[])))
const categoryTotal=computed(()=>summary.value?.categories.reduce((total,item)=>total+item.revenueFen,0) || 1)
let revision=0
async function refresh(){
 const token=++revision
 try{
  const data=await bus.getAnalyticsSummary(7)
  if(token===revision){summary.value=data;failed.value=false}
 }catch{if(token===revision)failed.value=true}
}
async function generate(focus:InsightFocus){
 if(generating.value)return
 generating.value=focus
 try{insights.value=await bus.generateAiInsights({focus,days:7})}
 catch{notice('生成建议失败，请稍后再试')}
 finally{generating.value=undefined}
}
watch([()=>s.orders,()=>s.menu.dishes,()=>s.date],(_current,_before,cleanup)=>{
 const timer=setTimeout(refresh,300)
 cleanup(()=>clearTimeout(timer))
},{deep:true,immediate:true})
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
const timer=setInterval(()=>{draw();void refresh()},300000)
watch([range,()=>s.today],draw,{deep:true})
onUnmounted(()=>{clearInterval(timer);observer.disconnect();chart?.dispose()})
</script>
<template><div class="stack">
<small>{{date.toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'short'})}} · {{s.shop.open?'营业中':'已打烊'}}（{{s.shop.openTime}}–{{s.shop.closeTime}}）</small>
<div class="grid stats"><StatCard v-for="stat in stats" :key="stat.label" v-bind="stat"/>
<StatCard :label="t('admin.statKitchen')" :value="times.length?formatSec(mean(times)):'—'" :ok="!!times.length&&mean(times)<60" :caption="times.length?'较慢一单 '+formatSec(Math.max(...times)):'等待后厨收单'"/></div>
<div v-if="failed" class="alert">分析数据加载失败 <el-button @click="refresh">重试</el-button></div>
<template v-if="summary">
<div class="grid overview">
<StatCard label="AI 点单渗透率" :value="summary.today.aiOrderRate+'%'" :caption="'今日 AI 点单 '+summary.today.aiOrderCount+' 单'"/>
<StatCard label="后厨平均出餐耗时" :value="formatSec(summary.today.avgCookSec||null)" :caption="'今日超时 '+summary.today.timeoutCount+' 单'"/>
</div>
<div v-if="summary.stockAlerts.length" class="alert filters"><strong>库存预警</strong>
<span v-for="entry in summary.stockAlerts" :key="entry.dishId">{{entry.name}} · {{entry.soldOut?'已售罄':'余 '+entry.stock+' 份'}}</span>
<RouterLink to="/dishes">去补货</RouterLink></div>
</template>
<section class="card stack advisor">
<div class="filters"><h2 class="grow">AI 经营参谋</h2>
<el-button v-for="(label,focus) in focuses" :key="focus" :loading="generating===focus" :disabled="!!generating" @click="generate(focus)">{{label}}</el-button></div>
<template v-if="insights">
<h3>{{insights.headline}}</h3>
<small>{{insights.source==='llm'?'大模型':'本地规则兜底'}} · {{insights.model}} · {{new Date(insights.generatedAt).toLocaleString('zh-CN')}}</small>
<div class="grid overview"><div v-for="(label,key) in sections" :key="key"><strong>{{label}}</strong><p v-for="line in insights[key]" :key="line">{{line}}</p></div></div>
<details v-if="insights.summaryText"><summary>查看完整摘要</summary><p style="white-space:pre-line">{{insights.summaryText}}</p></details>
</template><p v-else class="muted">选择视角，结合近 7 天订单和当前库存生成经营建议。</p>
</section>
<div class="grid panels" v-if="summary">
<section class="card"><h2>近 7 天 · 24 小时订单分布</h2>
<div class="hours"><div v-for="entry in summary.hourly" :key="entry.hour" :title="entry.hour+' 时 · '+entry.orderCount+' 单'">
<small>{{entry.orderCount||''}}</small><i :style="{height:entry.orderCount/peak*120+'px'}"/><small>{{entry.hour}}</small></div></div>
</section>
<section class="card"><h2>近 7 天 · 分类营收占比</h2><p v-if="!summary.categories.length" class="muted">暂无销售记录</p>
<div v-for="category in summary.categories" :key="category.name"><div class="between">{{category.name}}<small>¥ {{yuan(category.revenueFen)}}</small></div>
<el-progress :percentage="Math.round(category.revenueFen/categoryTotal*100)"/></div></section>
</div>
<div class="grid panels"><section class="card">
<div class="between"><h2>近 {{range}} 天营业额</h2><div><button class="chip" :class="{selected:range===n}" v-for="n in [7,30]" :key="n" @click="range=n">{{n}} 天</button></div></div>
<div ref="el" style="height:280px"/></section>
<section class="card"><h2>{{t('admin.hot')}}</h2>
<p class="muted" v-if="!s.hot.length">今日暂无销售记录</p>
<div class="row rank" v-for="([name,n],i) in s.hot.slice(0,8)" :key="name"><b class="num">{{i+1}}</b><span class="ellipsis">{{name}}</span><div class="grow"><i :style="{width:n/s.hot[0][1]*100+'%'}"/></div><b class="num">{{n}}</b></div></section></div>
<LiveOrderFeed/></div></template>
<style scoped>
.overview{grid-template-columns:repeat(2,minmax(0,1fr))}
.advisor{border-top:3px solid var(--cinnabar);overflow-wrap:anywhere}
.hours{display:grid;grid-template-columns:repeat(24,minmax(22px,1fr));gap:4px;overflow-x:auto;padding-top:16px}
.hours div{display:flex;flex-direction:column;justify-content:flex-end;text-align:center;height:176px}
.hours i{background:var(--cinnabar);border-radius:4px 4px 0 0;min-height:1px}
.panels{grid-template-columns:minmax(0,2fr) minmax(0,1fr)}
.rank{height:34px;gap:9px}.rank span{max-width:50%}.rank i{display:block;background:var(--ink);opacity:.2;height:8px;border-radius:4px}
.rank:first-of-type i{background:var(--cinnabar);opacity:.6}.rank:nth-of-type(n+4) b:first-child{color:var(--ink-2)}
@media(max-width:960px){.panels,.overview{grid-template-columns:minmax(0,1fr)}}
</style>
