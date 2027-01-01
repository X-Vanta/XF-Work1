<script setup lang="ts">
import {computed,ref} from 'vue'
import {day,type AiLogEntry} from '@xiangkou/shared'
import {clock,mean,formatSec} from '@xiangkou/shared/utils/service'
import {useAdmin} from './store'
import StatCard from './StatCard.vue'
import LogDrawer from './LogDrawer.vue'
import AiConfig from './AiConfig.vue'
const s=useAdmin(),tab=ref('logs'),filter=ref(false),type=ref(''),date=ref(day()),search=ref(''),detail=ref<AiLogEntry>()
const today=computed(()=>s.logs.filter(l=>day(l.at)===s.date))
const list=computed(()=>s.logs.filter(l=>(!date.value||day(l.at)===date.value)&&(!type.value||(l.kind??'chat')===type.value)&&(!filter.value||l.filtered.length)&&[l.request.message,l.request.sessionId,l.request.table].some(v=>v.toLowerCase().includes(search.value.toLowerCase()))))
const rowClass=({row}:{row:AiLogEntry})=>s.fresh.has(row.messageId)?'flash':''
</script>
<template>
<el-tabs v-model="tab">
<el-tab-pane label="调用日志" name="logs">
<section class="stack">
<div class="grid stats"><StatCard label="今日调用" :value="today.length+' 次'"/><StatCard label="平均耗时" :value="today.length?formatSec(mean(today.map(x=>x.latencyMs))/1000):'—'"/>
<StatCard label="今日 tokens" :value="today.reduce((v,l)=>v+l.usage.total_tokens,0).toLocaleString()"/><StatCard label="违禁词拦截" :value="today.reduce((v,l)=>v+l.filtered.length,0)+' 处'"/></div>
<div class="filters">
<el-date-picker v-model="date" type="date" value-format="YYYYMMDD" placeholder="全部日期"/>
<el-select v-model="type" clearable placeholder="全部类型"><el-option label="点单对话" value="chat"/><el-option label="写描述" value="description"/><el-option label="语音" value="voice"/><el-option label="经营参谋" value="insight"/></el-select>
<el-input v-model="search" clearable placeholder="会话 ID / 桌号 / 关键词"/><el-switch v-model="filter" active-text="只看拦截"/>
</div>
<el-table :data="list" :row-class-name="rowClass" @row-click="(row:AiLogEntry)=>detail=row" empty-text="暂无调用日志">
<el-table-column label="时间" width="88"><template #default="{row}">{{clock(row.at)}}</template></el-table-column>
<el-table-column label="来源" width="76"><template #default="{row}">{{row.kind==='insight'?'后台':row.request.table==='takeaway'?'打包':row.request.table+(row.request.table==='后台'?'':' 桌')}}</template></el-table-column>
<el-table-column label="类型" width="100"><template #default="{row}">{{row.kind==='insight'?'经营参谋':row.kind==='voice'?'语音':row.kind==='description'?'写描述':'点单对话'}}</template></el-table-column>
<el-table-column label="请求内容" min-width="156" prop="request.message" show-overflow-tooltip/>
<el-table-column label="状态" width="90"><template #default="{row}"><el-tag effect="plain" :type="row.status==='ok'?'success':row.status==='error'?'danger':'info'">{{row.status==='ok'?'正常':row.status==='aborted'?'已中断':'异常'}}</el-tag></template></el-table-column>
<el-table-column label="工具调用链" min-width="240"><template #default="{row}"><template v-for="(tool,i) in row.tools" :key="i">{{i?' → ':''}}<el-tag effect="plain" :type="tool.result.error?'danger':'info'"><code>{{tool.name}}</code></el-tag></template>
<el-tag v-if="row.filtered.length" type="danger" effect="plain">已过滤 {{row.filtered.length}}</el-tag></template></el-table-column>
<el-table-column label="模型" prop="model" width="116"/>
<el-table-column label="耗时" width="80"><template #default="{row}">{{(row.latencyMs/1000).toFixed(2)}}s</template></el-table-column>
<el-table-column label="tokens" width="76" prop="usage.total_tokens"/>
</el-table></section>
<LogDrawer v-if="detail" :log="detail" @close="detail=undefined"/>
</el-tab-pane>
<el-tab-pane label="配置" name="config" lazy><AiConfig/></el-tab-pane>
</el-tabs></template>
