<script setup lang="ts">
import {computed} from 'vue'
import {ChevronRight,Clock,Copy,Cpu,Download,Hash,ShieldAlert,ShieldCheck,Sparkles,Wrench} from 'lucide-vue-next'
import {type AiLogEntry} from '@xiangkou/shared'
import {clock} from '@xiangkou/shared/utils/service'
import {download,notice} from './utils'

const p=defineProps<{log:AiLogEntry}>()
defineEmits<{close:[]}>()

const sections=computed(()=>{
 const tool=p.log.tools.reduce((n,x)=>n+x.latencyMs,0)
 const filter=p.log.filterMs??0
 const model=Math.max(0,p.log.latencyMs-tool-filter)
 return [
  {key:'model',label:'模型',ms:model,cls:'seg-model'},
  {key:'tool',label:'工具',ms:tool,cls:'seg-tool'},
  {key:'filter',label:'过滤',ms:filter,cls:'seg-filter'},
 ]
})
const activeSegments=computed(()=>sections.value.filter(s=>s.ms>0.05))
const shortId=computed(()=>p.log.messageId.slice(0,10))
const shortSession=computed(()=>p.log.request.sessionId.length>14?p.log.request.sessionId.slice(0,12)+'…':p.log.request.sessionId)
const sourceLabel=computed(()=>{
 const table=p.log.request.table
 if(table==='takeaway')return '打包'
 if(table==='后台')return '后台'
 return table+' 桌'
})
const statusMeta=computed(()=>{
 if(p.log.status==='ok')return {text:'已完成',cls:'seal-ok'}
 if(p.log.status==='aborted')return {text:'已中断',cls:'seal-muted'}
 return {text:'调用异常',cls:'seal-err'}
})
const filterState=computed(()=>{
 if(p.log.filtered.length)return {mode:'hit' as const,short:'已拦截',metric:'拦截 '+p.log.filtered.length+' 处',cls:'red',bannerCls:'is-hit',detail:'已过滤 '+p.log.filtered.join('、')}
 if(p.log.status!=='ok'&&!p.log.response.text)return {mode:'skip' as const,short:'未执行',metric:'未生成正文',cls:'muted',bannerCls:'is-skip',detail:'本次调用未生成正文，未进入输出过滤'}
 return {mode:'pass' as const,short:'通过',metric:'全部合规',cls:'green',bannerCls:'is-pass',detail:'未命中违禁词，正文合规输出'}
})

function json(data:unknown){
 return JSON.stringify(data,(key,value:unknown)=>/authorization|api.?key|secret|password|access.?token/i.test(key)?'****':typeof value==='string'?value.replace(/Bearer\s+\S+|sk-[\w-]+|1\d{10}/gi,'***'):value,2)
}
const raw=computed(()=>json(p.log))
function exportLog(){download('调用详情-'+shortId.value+'.json',new Blob([raw.value],{type:'application/json'}))}
async function copy(text=raw.value,tip='已复制'){
 try{await navigator.clipboard.writeText(text);notice(tip)}catch{notice('请手动复制')}
}
</script>
<template>
<el-drawer :model-value="true" append-to-body size="720px" @close="$emit('close')">
 <template #header>
  <div class="head between">
   <div class="head-left">
    <div class="row head-title">
     <h2>调用详情</h2>
     <button class="id-pill" :title="log.messageId" @click="copy(log.messageId,'已复制调用编号')">
      <Hash/><span>{{shortId}}</span>
     </button>
    </div>
    <div class="meta row">
     <span>{{sourceLabel}}</span>
     <i class="sep"/>
     <span class="meta-item"><Clock/>{{clock(log.at)}}</span>
     <i class="sep"/>
     <span class="meta-item"><Cpu/>{{log.model}}</span>
     <i class="sep"/>
     <span class="meta-item" :title="log.request.sessionId">会话 {{shortSession}}</span>
    </div>
   </div>
   <span class="status-seal" :class="statusMeta.cls">{{statusMeta.text}}</span>
  </div>
 </template>

 <div class="dossier stack">
  <section class="metrics">
   <div class="metric">
    <small>总耗时</small>
    <div class="metric-val num">{{(log.latencyMs/1000).toFixed(2)}}<span class="unit">s</span></div>
    <small class="metric-sub">模型 {{sections[0].ms.toFixed(0)}}ms</small>
   </div>
   <div class="metric">
    <small>tokens 用量</small>
    <div class="metric-val num">{{log.usage.total_tokens.toLocaleString()}}</div>
    <small class="metric-sub">输入 {{log.usage.prompt_tokens??'—'}} · 输出 {{log.usage.completion_tokens??'—'}}</small>
   </div>
   <div class="metric">
    <small>合规输出过滤</small>
    <div class="metric-val status-line" :class="filterState.cls">
     <ShieldAlert v-if="filterState.mode==='hit'"/><Clock v-else-if="filterState.mode==='skip'"/><ShieldCheck v-else/>
     <span>{{filterState.metric}}</span>
    </div>
    <small class="metric-sub">{{log.tools.length?'调用 '+log.tools.length+' 次工具':log.status==='ok'?'纯文本回复':'无有效回复'}}</small>
   </div>
  </section>

  <section class="timeline-card">
   <div class="between legend-head">
    <span class="legend-title">耗时构成</span>
    <div class="legend row">
     <span v-for="seg in sections" :key="seg.key" class="legend-item">
      <i class="swatch" :class="seg.cls"/>{{seg.label}} <b class="num">{{seg.ms.toFixed(1)}}ms</b>
     </span>
    </div>
   </div>
   <div class="bar" aria-label="耗时分布">
    <template v-if="activeSegments.length">
     <i v-for="seg in activeSegments" :key="seg.key" :class="seg.cls" :style="{flexGrow:seg.ms}"/>
    </template>
    <i v-else class="seg-empty" style="flex-grow:1"/>
   </div>
  </section>

  <details class="folio" open>
   <summary class="folio-head">
    <span class="folio-title"><ChevronRight class="arrow"/>① 对话回放</span>
    <small>{{log.response.items.length?'推荐 '+log.response.items.length+' 道菜':''}}</small>
   </summary>
   <div class="folio-body dialogue">
    <div class="turn-user">
     <small class="turn-role">顾客 · {{sourceLabel}}</small>
     <p class="question">{{log.request.message}}</p>
    </div>
    <div class="turn-ai">
     <div class="ai-mark"><i class="cinnabar-dot"/><span>小馆</span></div>
     <p v-if="log.response.text" class="answer">{{log.response.text}}</p>
     <div v-else-if="log.status==='error'" class="empty-alert">
      本次模型调用未返回内容，请前往「配置」检查 API Key、接口地址或网络连通性。
     </div>
     <p v-else class="muted">本次回复仅执行工具操作，未输出正文。</p>
     <div v-if="log.response.items.length||log.response.patch.length||log.response.checkout" class="ai-pills row">
      <span v-if="log.response.items.length" class="mini-pill"><Sparkles/>推荐菜品 {{log.response.items.length}} 道</span>
      <span v-if="log.response.patch.length" class="mini-pill">购物车更新 {{log.response.patch.length}} 项</span>
      <span v-if="log.response.checkout" class="mini-pill">引导核对结账</span>
     </div>
    </div>
   </div>
  </details>

  <details class="folio" open>
   <summary class="folio-head">
    <span class="folio-title"><ChevronRight class="arrow"/>② 工具调用</span>
    <small>{{log.tools.length?log.tools.length+' 步':'0 步'}}</small>
   </summary>
   <div class="folio-body">
    <p v-if="!log.tools.length" class="quiet-note">本次未调用门店工具</p>
    <div v-else class="tool-list">
     <details v-for="(tool,i) in log.tools" :key="i" class="tool-item">
      <summary class="tool-head between">
       <span class="row tool-name">
        <Wrench/>
        <code>{{tool.name}}</code>
        <small class="ellipsis">{{json(tool.args)}}</small>
       </span>
       <span class="tool-ms num">{{tool.latencyMs}}ms</span>
      </summary>
      <pre class="code-box">{{json(tool)}}</pre>
     </details>
    </div>
   </div>
  </details>

  <details class="folio" open>
   <summary class="folio-head">
    <span class="folio-title"><ChevronRight class="arrow"/>③ 输出过滤</span>
    <small :class="filterState.cls">{{filterState.short}}</small>
   </summary>
   <div class="folio-body">
    <div class="filter-banner" :class="filterState.bannerCls">
     <ShieldAlert v-if="filterState.mode==='hit'"/><Clock v-else-if="filterState.mode==='skip'"/><ShieldCheck v-else/>
     <span>{{filterState.detail}}</span>
    </div>
   </div>
  </details>

  <details class="folio">
   <summary class="folio-head">
    <span class="folio-title"><ChevronRight class="arrow"/>④ 原始请求 / 响应 JSON</span>
    <small>已自动脱敏</small>
   </summary>
   <div class="folio-body stack">
    <div class="row json-actions">
     <el-button size="small" @click="copy()"><Copy/>复制</el-button>
     <el-button size="small" @click="exportLog()"><Download/>下载</el-button>
    </div>
    <pre class="code-box"><span v-for="(part,i) in raw.split(/(&quot;[^&quot;\n]*&quot;(?=\s*:))/)" :key="i" :class="{green:i%2}">{{part}}</span></pre>
   </div>
  </details>
 </div>
</el-drawer>
</template>
<style scoped>
.head{align-items:flex-start;gap:16px;padding-right:12px}
.head-left{display:flex;flex-direction:column;gap:8px;min-width:0;flex:1}
.head-title{gap:10px;flex-wrap:wrap}
.id-pill{display:inline-flex;align-items:center;gap:4px;padding:2px 10px;border-radius:999px;background:var(--paper-sunken);color:var(--ink-2);font:12px/20px Consolas,monospace;border:var(--hairline)}
.id-pill .lucide{width:12px;height:12px}
.meta{gap:8px;flex-wrap:wrap;font-size:12px;color:var(--ink-2)}
.meta-item{display:inline-flex;align-items:center;gap:4px}
.meta-item .lucide{width:13px;height:13px;color:var(--ink-3)}
.sep{width:3px;height:3px;border-radius:50%;background:var(--line-strong);display:inline-block}
.status-seal{flex:none;padding:4px 12px;border-radius:6px;font-family:var(--font-serif);font-size:12px;font-weight:600;letter-spacing:.08em;border:1px solid}
.seal-ok{color:var(--jade);border-color:var(--jade);background:var(--jade-soft)}
.seal-err{color:var(--cinnabar);border-color:var(--cinnabar);background:var(--cinnabar-soft)}
.seal-muted{color:var(--ink-2);border-color:var(--line-strong);background:var(--paper-sunken)}

.dossier{gap:18px;overflow-wrap:anywhere}
.metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.metric{padding:14px 16px;border-radius:12px;background:var(--paper);border:var(--hairline);display:flex;flex-direction:column;gap:6px;min-width:0}
.metric-val{font-size:24px;line-height:1.2;color:var(--ink)}
.metric-val .unit{font-size:13px;margin-left:2px;color:var(--ink-2)}
.metric-sub{font-size:12px;color:var(--ink-2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.status-line{display:flex;align-items:center;gap:6px;font-size:16px;font-family:var(--font-serif);font-weight:600;min-height:29px}
.status-line .lucide{width:18px;height:18px}

.timeline-card{padding:14px 16px;border-radius:12px;background:var(--paper);border:var(--hairline);display:flex;flex-direction:column;gap:10px}
.legend-head{gap:8px}
.legend-title{font-size:12px;font-weight:500;color:var(--ink-2)}
.legend{gap:14px;flex-wrap:wrap}
.legend-item{display:inline-flex;align-items:center;gap:5px;font-size:12px;color:var(--ink-2)}
.legend-item b{color:var(--ink);font-weight:500}
.swatch{width:8px;height:8px;border-radius:2px;display:inline-block}
.bar{display:flex;gap:3px;height:7px;border-radius:999px;overflow:hidden;background:var(--paper-sunken)}
.bar i{min-width:6px;border-radius:999px}
.seg-model{background:var(--ink)}
.seg-tool{background:var(--jade)}
.seg-filter{background:var(--cinnabar)}
.seg-empty{background:var(--line-strong)}

.folio{border:var(--hairline);border-radius:12px;background:var(--paper-raised);overflow:hidden}
.folio-head{list-style:none;display:flex;align-items:center;justify-content:space-between;padding:13px 16px;background:var(--paper);cursor:pointer;user-select:none}
.folio-head::-webkit-details-marker{display:none}
.folio-title{display:inline-flex;align-items:center;gap:6px;font-family:var(--font-serif);font-size:15px;font-weight:600;color:var(--ink)}
.arrow{width:16px;height:16px;color:var(--ink-2);transition:transform var(--dur-fast) var(--ease-out)}
.folio[open]>.folio-head .arrow{transform:rotate(90deg)}
.folio-body{padding:16px;border-top:var(--hairline)}

.dialogue{display:flex;flex-direction:column;gap:16px}
.turn-user{display:flex;flex-direction:column;align-items:flex-end;gap:6px}
.turn-role{font-size:12px;color:var(--ink-3)}
.question{padding:10px 16px;border-radius:14px 14px 4px 14px;background:var(--paper-sunken);color:var(--ink);max-width:84%;line-height:1.6}
.turn-ai{display:flex;flex-direction:column;gap:8px;padding-left:2px}
.ai-mark{display:inline-flex;align-items:center;gap:7px;font-family:var(--font-serif);font-size:13px;font-weight:600;color:var(--ink-2)}
.cinnabar-dot{width:6px;height:6px;border-radius:50%;background:var(--cinnabar);display:inline-block}
.answer{padding-left:13px;line-height:1.75;color:var(--ink);font-size:14px}
.empty-alert{margin-left:13px;padding:10px 14px;border-radius:10px;background:var(--cinnabar-soft);color:var(--cinnabar);font-size:13px;line-height:1.6;border:var(--hairline)}
.ai-pills{padding-left:13px;gap:8px;flex-wrap:wrap}
.mini-pill{display:inline-flex;align-items:center;gap:4px;padding:2px 10px;border-radius:999px;background:var(--paper);border:var(--hairline);font-size:12px;color:var(--ink-2)}
.mini-pill .lucide{width:12px;height:12px;color:var(--cinnabar)}

.quiet-note{color:var(--ink-2);font-size:13px}
.tool-list{display:flex;flex-direction:column;gap:10px}
.tool-item{border:var(--hairline);border-radius:10px;background:var(--paper);overflow:hidden}
.tool-head{list-style:none;padding:10px 14px;cursor:pointer;gap:12px}
.tool-head::-webkit-details-marker{display:none}
.tool-name{gap:8px;flex:1;min-width:0}
.tool-name .lucide{width:14px;height:14px;color:var(--jade)}
.tool-name code{font-weight:600;color:var(--ink);flex:none}
.tool-ms{font-size:12px;color:var(--ink-2);flex:none;padding:2px 8px;border-radius:999px;background:var(--paper-raised);border:var(--hairline)}

.filter-banner{display:flex;align-items:center;gap:8px;padding:10px 14px;border-radius:10px;font-size:13px}
.filter-banner .lucide{width:16px;height:16px}
.filter-banner.is-pass{background:var(--jade-soft);color:var(--jade)}
.filter-banner.is-hit{background:var(--cinnabar-soft);color:var(--cinnabar)}
.filter-banner.is-skip{background:var(--paper-sunken);color:var(--ink-2)}

.json-actions{justify-content:flex-end;gap:8px}
.json-actions .lucide{width:14px;height:14px;margin-right:4px}
.code-box{margin:0;max-height:360px;overflow:auto;border:var(--hairline);background:var(--paper-sunken)}

@media(max-width:767px){
 .metrics{grid-template-columns:1fr}
}
</style>
