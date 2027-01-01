<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {MoreHorizontal} from 'lucide-vue-next'
import {ElMessageBox} from 'element-plus'
import Seal from '@xiangkou/shared/ui/Seal.vue'
import {label,pdf,zip,qr,sign} from './pdf'
import {notice,confirmAction} from './utils'
import {useAdmin} from './store'
const s=useAdmin(),codes=ref<Record<string,string>>({}),prefix=ref('C'),first=ref(1),last=ref(8),adding=ref(false),busy=ref(''),preview=ref('')
const tables=computed(()=>[...s.menu.tables.map(x=>x.id),'takeaway'])
watch(tables,async ids=>{for(const id of ids)codes.value[id]??=await qr(id)},{immediate:true})
const running=(id:string)=>s.pending.filter(o=>o.table===id).length
const batch=computed(()=>/^[A-Z]{1,4}$/.test(prefix.value)&&first.value&&last.value>=first.value&&last.value-first.value<100?Array.from({length:last.value-first.value+1},(_,i)=>prefix.value+(first.value+i)).filter(x=>!tables.value.includes(x)):[])
async function add(){
 if(!batch.value.length)return
 if(await s.save(m=>m.tables.push(...batch.value.map(id=>({id,enabled:true})))))adding.value=false
}
async function more(cmd:string,id:string){
 if(running(id)){notice('本桌有进行中订单，请先完成');return}
 if(cmd==='delete'){
 if(await confirmAction('删除 '+id+' 桌？'))await s.save(m=>m.tables=m.tables.filter(t=>t.id!==id))
 }else{
 const result=await ElMessageBox.prompt('新桌号','重命名',{inputValue:id,inputPattern:/^[A-Za-z]{1,4}\d{1,4}$/,inputErrorMessage:'请填写字母和数字'}).catch(()=>null)
 if(!result)return
 const name=result.value.toUpperCase()
 if(tables.value.includes(name)){notice('桌号已存在');return}
 await s.save(m=>m.tables.find(t=>t.id===id)!.id=name)
 }
}
async function show(id:string){preview.value=(await sign(id,s.shop.name,codes.value[id])).toDataURL()}
async function exportAll(kind:string){
 busy.value=kind
 try{if(kind==='pdf')await pdf(tables.value,s.shop.name);else await zip(tables.value)}
 catch{notice('导出失败，请重试')}finally{busy.value=''}
}
</script>
<template><section class="stack"><div class="filters">
<Seal :size="36" :text="s.shop.name"/><h2 class="grow">{{s.shop.name}} · 桌码 · {{tables.length-1}} 桌</h2>
<el-button type="primary" @click="adding=true">+ 批量添加</el-button>
<el-button :loading="busy==='pdf'" @click="exportAll('pdf')">下载全部桌牌 PDF</el-button>
<el-button :loading="busy==='zip'" @click="exportAll('zip')">下载二维码 ZIP</el-button>
</div>
<div class="tables"><article class="card" v-for="id in tables" :key="id">
<img class="code" :src="codes[id]" :alt="label(id)"/><h2>{{label(id)}}</h2>
<small>{{running(id)?'进行中 '+running(id):'今日 '+s.today.filter(o=>o.table===id).length+' 单'}}</small>
<div class="row"><button @click="show(id)" :disabled="!codes[id]">预览</button><a :href="codes[id]" :download="id+'.png'">下载</a>
<el-dropdown v-if="id!=='takeaway'" trigger="click" @command="(cmd:string)=>more(cmd,id)"><button aria-label="更多"><MoreHorizontal/></button><template #dropdown><el-dropdown-menu><el-dropdown-item command="rename">重命名</el-dropdown-item><el-dropdown-item command="delete">删除</el-dropdown-item></el-dropdown-menu></template></el-dropdown></div>
</article></div>
<el-dialog v-model="adding" title="批量添加" width="500px"><div class="stack">
<label>前缀<el-input :model-value="prefix" maxlength="4" @input="(v:string)=>prefix=v.toUpperCase()"/></label>
<div class="filters">起止号 <el-input-number v-model="first" :min="1" :max="9999"/> 至 <el-input-number v-model="last" :min="1" :max="9999"/></div>
<div class="filters"><el-tag v-for="id in batch" :key="id" effect="plain">{{id}}</el-tag><small v-if="!batch.length">请检查前缀和起止号，重复桌号会跳过，每次限 100 张</small></div></div>
<template #footer><el-button type="primary" :disabled="!batch.length" @click="add">确认生成</el-button></template></el-dialog>
<el-dialog :model-value="!!preview" @close="preview=''" title="桌牌预览 · A6 105 × 148 mm" width="460px" top="5vh"><img class="preview" :src="preview||undefined" alt="桌牌预览"/></el-dialog>
</section></template>
<style scoped>
.tables{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:16px}
article{display:flex;flex-direction:column;align-items:center;justify-content:space-between;min-height:260px;padding:14px}
article h2{font-size:20px}.code{width:140px;height:140px}.preview{display:block;width:105mm;max-width:100%;height:auto;margin:auto}
</style>
