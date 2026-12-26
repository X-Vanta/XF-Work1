<script setup lang="ts">
import {computed,ref} from 'vue'
import {Lock,X} from 'lucide-vue-next'
import {bus,dictionary,type Dictionary,type WordRule} from '@xiangkou/shared'
import {clone,notice} from './utils'
import {useAdmin} from './store'
import WordCheckResult from './WordCheckResult.vue'
const s=useAdmin(),category=ref('all'),query=ref(''),text=ref(''),checked=ref(false),adding=ref(false),word=ref(''),suggestion=ref(''),kind=ref<WordRule['category']|'white'>('custom')
const labels={limit:'极限词',health:'功效',promise:'诱导',white:'白名单',custom:'自定义'}
type Row=Omit<WordRule,'category'>&{category:keyof typeof labels}
const rows=computed<Row[]>(()=>[...s.words.rules,...s.words.whitelist.map(word=>({category:'white' as const,word,suggestion:'允许使用',builtin:dictionary.whitelist.includes(word)}))])
const list=computed(()=>rows.value.filter(r=>(category.value==='all'||category.value===r.category)&&r.word.includes(query.value)))
async function save(change:(d:Dictionary)=>void){
 const draft=clone(s.words)
 change(draft);try{await bus.saveWords(draft);s.words=await bus.getWords();notice('词表已更新，立即生效')}catch{notice('词表保存失败，请重试')}
}
function toggle(row:Row){void save(d=>{const rule=d.rules.find(r=>r.word===row.word);if(rule)rule.disabled=!rule.disabled})}
function remove(row:Row){
 if(row.builtin)return
 void save(d=>{if(row.category==='white')d.whitelist=d.whitelist.filter(w=>w!==row.word);else d.rules=d.rules.filter(r=>r.word!==row.word)})
}
async function add(){
 const key=word.value.trim()
 if(!key||rows.value.some(r=>r.word===key&&(r.category==='white')===(kind.value==='white'))){notice('请填写未重复的词');return}
 await save(d=>{
 if(kind.value==='white')d.whitelist.push(key)
 else d.rules.push({category:kind.value,word:key,suggestion:suggestion.value||'删除',replacement:suggestion.value||undefined})
 })
 adding.value=false;word.value=suggestion.value=''
}
async function load(file?:File){
 if(!file)return
 const lines=(await file.text()).split(/\r?\n/).map(v=>v.trim()).filter(Boolean)
 await save(d=>{
 for(const line of lines){
 const [word,suggestion='',group='custom']=line.split('\t')
 if(group==='white'){if(!d.whitelist.includes(word))d.whitelist.push(word);continue}
 if(word&&!d.rules.some(r=>r.word===word))d.rules.push({word,category:group==='limit'||group==='health'||group==='promise'?group:'custom',suggestion:suggestion||'删除',replacement:suggestion&&suggestion!=='删除'?suggestion:undefined})
 }
 })
}
function exportWords(){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([rows.value.map(r=>[r.word,r.suggestion,r.category].join('\t')).join('\r\n')],{type:'text/plain;charset=utf-8'}))
 a.download='词表.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
</script>
<template><div class="stack"><small>菜品描述保存、AI 回复输出时都会按此词表检查。</small>
<div class="grid"><section class="card stack"><h2>词表 · {{rows.length}} 个</h2>
<div class="filters"><button v-for="(label,key) in {all:'全部',...labels}" :key="key" class="chip" :class="{selected:category===key}" @click="category=key">{{label}} {{key==='all'?rows.length:rows.filter(r=>r.category===key).length}}</button></div>
<div class="row"><el-input clearable v-model="query" placeholder="搜索"/><el-button @click="adding=true">+ 添加词</el-button></div>
<div class="list"><div class="row rule" v-for="r in list" :key="r.category+r.word">
<div class="grow">{{r.word}}　<small v-if="r.category!=='white'">→ {{r.suggestion}}</small></div>
<el-tag effect="plain">{{labels[r.category]}}</el-tag>
<el-switch v-if="r.category!=='white'" :model-value="!r.disabled" :aria-label="r.word+'启用'" @change="toggle(r)"/>
<Lock v-if="r.builtin"/><button v-else aria-label="删除" @click="remove(r)"><X/></button>
</div></div>
<div class="row"><label class="chip">导入 TXT<input type="file" hidden accept=".txt" @change="load(($event.target as HTMLInputElement).files?.[0]);($event.target as HTMLInputElement).value=''"/></label><el-button @click="exportWords">导出</el-button></div>
</section>
<section class="card stack"><h2>在线检测</h2><el-input type="textarea" :rows="7" placeholder="粘贴一段菜单描述或文案…" v-model="text"/><el-button type="primary" @click="checked=true">检测</el-button>
<WordCheckResult v-if="checked" :value="text" copy @replace="text=$event"/>
</section></div>
<el-dialog v-model="adding" title="添加词" width="420px"><div class="stack">
<el-input v-model="word" placeholder="词条"/><el-select v-model="kind"><el-option v-for="(label,key) in labels" :key="key" :value="key" :label="label"/></el-select>
<el-input v-if="kind!=='white'" v-model="suggestion" placeholder="替换词（留空删除短句）"/></div>
<template #footer><el-button type="primary" @click="add">添加</el-button></template></el-dialog></div></template>
<style scoped>.list{height:clamp(280px,50vh,660px);overflow:auto}.rule{min-height:48px;border-bottom:var(--hairline);gap:6px;overflow-wrap:anywhere}.rule small{font-size:12px}.chip{cursor:pointer}</style>