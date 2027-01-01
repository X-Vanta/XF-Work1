<script setup lang="ts">
import {computed,ref,onUnmounted} from 'vue'
import {Sparkles,X} from 'lucide-vue-next'
import {bus,t,uuid,yuan,useMock,apiBase,readSSE,findWords,type Dish} from '@xiangkou/shared'
import {useAdmin} from './store'
import {guard,clone,notice,confirmAction,confirmPrice,fen} from './utils'
import WordCheckResult from './WordCheckResult.vue'
import ImageCrop from './ImageCrop.vue'
const s=useAdmin(),p=defineProps<{dish:Dish}>(),emit=defineEmits<{close:[]}>()
const d=ref(clone(p.dish)),price=ref(p.dish.id||p.dish.price?yuan(p.dish.price):''),writing=ref(false),saving=ref(false)
const snapshot=()=>JSON.stringify([d.value,price.value]),initial=snapshot()
const canLeave=guard(()=>snapshot()!==initial)
async function close(){if(!saving.value&&await canLeave())emit('close')}
const category=computed(()=>s.menu.categories.find(c=>c.id===d.value.categoryId))
const hits=computed(()=>findWords(d.value.description,s.words))
const controller=new AbortController()
onUnmounted(()=>controller.abort())
async function generate(){
 const item=d.value
 if(!item.name.trim()){notice('请填写菜名');return}
 if(item.description&&!await confirmAction('替换当前描述？','替换'))return
 const at=Date.now(),previous=item.description
 writing.value=true;item.description=''
 try{
 if(useMock){
 const text=(previous&&previous.length>=20&&!findWords(previous,s.words).length?previous.replace(/[。]+$/,'')+'。':item.name+'，'+(item.ingredients.join('、')||item.allergens.join('、')||'按份备好食材')+'，'+(item.spicy==='不辣'?'味道清淡，不加辣椒':'按所选口味调味')+'，做好后装盘。').slice(0,60)
 for(const char of text){await new Promise(ok=>setTimeout(ok,34));if(controller.signal.aborted)return;item.description+=char}
 bus.recordDemoLog({kind:'description',messageId:uuid(),at,model:'local-mock',request:{sessionId:'admin',table:'后台',mode:'standard',dineType:'dine_in',message:'[写描述] '+item.name,cart:[]},tools:[],response:{text,items:[],patch:[],quickReplies:[],checkout:false},filtered:hits.value.map(h=>h.word),latencyMs:Date.now()-at,usage:{total_tokens:0},status:'ok'})
 }else{
 const res=await fetch(apiBase+'/ai/description',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:item.name,category:category.value?.name,spicy:item.spicy,allergens:item.allergens,ingredients:item.ingredients}),signal:controller.signal})
 if(res.status===401)window.dispatchEvent(new Event('auth-expired'))
 if(!res.ok||!res.body)throw Error()
 for await(const e of readSSE(res.body)){if(e.event==='delta')item.description=(item.description+e.data.text).slice(0,60);if(e.event==='error')throw Error()}
 if(!item.description)throw Error()
 }
 }catch{item.description=previous;notice('生成失败，请再试一次')}finally{writing.value=false}
}
async function save(){
 const item=clone(d.value),amount=fen(price.value)
 const current=s.menu.dishes.find(entry=>entry.id===item.id)
 if(current && (current.stock!==p.dish.stock || current.soldOut!==p.dish.soldOut))return notice('库存已变化，请重新打开编辑')
 if(item.stock===0)item.soldOut=true
 else if(p.dish.stock===0)item.soldOut=false
 item.name=item.name.trim()
 if(!item.name)return notice('请填写菜名')
 if(s.menu.dishes.some(x=>x.id!==item.id&&x.name===item.name))return notice('已经有叫这个名字的菜了')
 if(!category.value)return notice('请选择分类')
 if(amount===null)return notice('价格填 0 到 999.99 之间的数')
 if(hits.value.length||[item.name,item.elderDescription,...item.tags,...item.aliases].some(v=>findWords(v,s.words).length))return notice(t('admin.wordBlockSave'))
 for(const g of item.specs){
 if(!g.name.trim())return notice('请给规格组起个名字')
 if(!g.options.length||new Set(g.options.map(o=>o.name)).size!==g.options.length||g.options.some(o=>!o.name.trim()||/[|+]/.test(o.name)||!Number.isInteger(o.extraFen)||o.extraFen<0||o.extraFen>9900))return notice('请检查选项名称和加价，选项不能重复')
 }
 if(item.id&&amount!==p.dish.price&&!await confirmPrice(amount))return
 item.price=amount;item.category=category.value.name;item.unit=item.unit.trim()||'份'
 saving.value=true
 const ok=await s.save(m=>{
 if(!item.id){item.id=Math.max(0,...m.dishes.map(x=>x.id))+1;item.sort=Math.max(0,...m.dishes.map(x=>x.sort))+1;m.dishes.push(item)}
 else m.dishes=m.dishes.map(x=>x.id===item.id?item:x)
 },'已保存，已同步到所有顾客')
 saving.value=false
 if(ok){s.flash('dish'+item.id,600);emit('close')}
}
</script>
<template>
<el-drawer :model-value="true" append-to-body size="560px" :title="d.id?'编辑菜品':'新增菜品'" :before-close="close">
<div class="stack edit">
<ImageCrop :src="d.image" @crop="(src,thumb)=>{d.image=src;d.thumbnail=thumb}"/>
<label>菜名 *<el-input placeholder="请填写菜名" maxlength="12" v-model="d.name" show-word-limit/></label>
<div class="grid"><label>分类 *<el-select v-model="d.categoryId"><el-option v-for="c in s.menu.categories" :key="c.id" :label="c.name" :value="c.id"/></el-select></label>
<label>价格（元）*<el-input v-model="price" inputmode="decimal" placeholder="0–999.99"/></label>
<label>每日限量<el-switch :model-value="d.stock!=null" active-text="按份限量" inactive-text="不限量" @change="(enabled:boolean)=>d.stock=enabled?1:null"/>
<el-input-number v-if="d.stock!=null" v-model="d.stock" :min="0" :max="9999" :precision="0" aria-label="今日余量"/><small>今日余量为 0 时自动售罄</small></label>
<label>单位<el-input v-model="d.unit" maxlength="4"/></label>
<label>辣度<el-select v-model="d.spicy"><el-option v-for="v in ['不辣','微辣','中辣','可选','微辣可选','—']" :key="v" :value="v"/></el-select></label></div>
<div class="row">标签<button v-for="v in ['店长推荐','新上']" :key="v" class="chip" :class="{selected:d.tags.includes(v)}" @click="d.tags=d.tags.includes(v)?[]:[v]">{{v}}</button></div>
<label>含有<el-select v-model="d.allergens" multiple filterable allow-create default-first-option placeholder="输入后按回车"><el-option v-for="a in ['花生','葱','蒜','蛋','豆制品']" :key="a" :value="a"/></el-select></label>
<label>食材<el-input-tag v-model="d.ingredients" placeholder="输入后按回车"/></label>
<div class="between">描述<el-button :loading="writing" @click="generate"><Sparkles/> {{t(writing?'admin.aiGenning':'admin.aiGen')}}</el-button></div>
<div class="description" :class="{writing}">
<div class="mirror" aria-hidden="true"><template v-for="(h,i) in hits" :key="h.start">{{d.description.slice(hits[i-1]?.end??0,h.start)}}<mark>{{d.description.slice(h.start,h.end)}}</mark></template>{{d.description.slice(hits.at(-1)?.end)}}</div>
<textarea v-model="d.description" aria-label="描述" :readonly="writing" maxlength="60" rows="4" placeholder="描述食材、做法与口感"/>
</div>
<small>{{d.description.length}}/60</small>
<WordCheckResult :value="d.description" @replace="d.description=$event"/>
<label>长辈版描述<el-input maxlength="12" show-word-limit v-model="d.elderDescription"/></label>
<div class="between"><h2>规格</h2><el-button @click="d.specs.push({name:'',required:true,options:[{name:'',extraFen:0}]})">+ 添加规格组</el-button></div>
<section v-for="(g,i) in d.specs" :key="i" class="card stack">
<div class="filters"><el-input class="grow" v-model="g.name" placeholder="组名"/><el-checkbox v-model="g.required">必选</el-checkbox><el-checkbox v-model="g.multiple">多选</el-checkbox><button @click="d.specs.splice(i,1)">删除</button></div>
<div class="row" v-for="(o,j) in g.options" :key="j">
<el-input class="grow" v-model="o.name" placeholder="选项名"/>
<el-input-number style="width:86px" :controls="false" :model-value="o.extraFen/100" :min="0" :max="99" :precision="2" @change="(v:number|undefined)=>o.extraFen=Math.round((v??0)*100)"/>
<button style="white-space:nowrap" @click="g.options.unshift(...g.options.splice(j,1))">{{j?'设默认':'默认'}}</button>
<button aria-label="删除选项" @click="g.options.splice(j,1)"><X/></button></div>
<el-button @click="g.options.push({name:'',extraFen:0})">+ 添加选项</el-button>
</section>
<label>别名（搜索用）<el-input-tag v-model="d.aliases" placeholder="输入后按回车"/></label>
</div><template #footer><el-button @click="close">取消</el-button><el-button type="primary" :loading="saving" :disabled="writing" @click="save">保存</el-button></template></el-drawer>
</template>
<style scoped>
.edit label{display:grid;gap:6px}.description{position:relative;background:var(--paper-raised);border:1px solid var(--line-strong);border-radius:10px}
.description textarea,.mirror{padding:10px;width:100%;border:none;font:14px/1.6 var(--font-sans);white-space:pre-wrap;overflow-wrap:anywhere;display:block;min-height:112px}
.mirror{position:absolute;inset:0;color:transparent;pointer-events:none;overflow:hidden}
.mirror mark{color:transparent;text-decoration-color:var(--cinnabar)}
textarea{background:none;position:relative;resize:vertical;color:var(--ink);caret-color:var(--cinnabar)}
.writing{border-color:var(--cinnabar)}
</style>
