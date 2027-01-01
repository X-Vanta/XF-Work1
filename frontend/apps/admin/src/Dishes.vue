<script setup lang="ts">
import {computed,ref,watch,onUnmounted} from 'vue'
import {GripVertical,Search,MoreHorizontal} from 'lucide-vue-next'
import {ElMessageBox} from 'element-plus'
import {t,yuan,type Dish} from '@xiangkou/shared'
import {useAdmin} from './store'
import {clone,confirmAction,reorder,notice} from './utils'
import SoldOutSwitch from './SoldOutSwitch.vue'
import InlinePrice from './InlinePrice.vue'
import DishDrawer from './DishDrawer.vue'
const s=useAdmin(),category=ref<number>(),status=ref(''),keyword=ref(''),search=ref(''),edit=ref<Dish>(),selected=ref<Dish[]>([]),drag=ref(0)
const breakpoint=matchMedia('(max-width:767px)'),mobile=ref(breakpoint.matches)
const resize=()=>mobile.value=breakpoint.matches
breakpoint.addEventListener('change',resize)
onUnmounted(()=>breakpoint.removeEventListener('change',resize))
watch(keyword,(value,_,cleanup)=>{const timer=setTimeout(()=>search.value=value.trim().toLowerCase(),150);cleanup(()=>clearTimeout(timer))})
const state=(d:Dish)=>!d.visible?'下架':d.soldOut?'售罄':'在售'
const total=(v:string)=>s.menu.dishes.filter(d=>state(d)===v).length
const rows=computed(()=>s.menu.categories.flatMap(c=>s.menu.dishes.filter(d=>d.categoryId===c.id&&(!category.value||category.value===c.id)&&(!status.value||state(d)===status.value)&&[d.name,...d.aliases].some(x=>x.toLowerCase().includes(search.value))).sort((a,b)=>a.sort-b.sort)))
function extra(d:Dish){const o=d.specs.flatMap(g=>g.options).find(o=>o.extraFen);return o?o.name+' +¥'+yuan(o.extraFen):''}
function rowClass({row}:{row:Dish}){return [s.fresh.has('dish'+row.id)?'fast':'',row.soldOut?'sold':''].join(' ')}
function create(d?:Dish){
 edit.value=d?clone(d):{id:0,name:'',categoryId:category.value||s.menu.categories[0]?.id,category:'',sort:0,visible:true,price:0,soldOut:false,unit:'份',spicy:'不辣',soft:false,allergens:[],ingredients:[],tags:[],aliases:[],specs:[],description:'',elderDescription:''}
}
async function more(cmd:string,d:Dish){
 if(cmd==='copy'){create({...d,id:0,name:(d.name.slice(0,10)+'副本')});return}
 if(await confirmAction(t('admin.deleteConfirm',{name:d.name})))await s.save(m=>m.dishes=m.dishes.filter(x=>x.id!==d.id))
}
async function batch(patch:Partial<Dish>){
 const ids=selected.value.map(d=>d.id)
 if(await s.save(m=>m.dishes.forEach(d=>{if(ids.includes(d.id))Object.assign(d,patch)}),t('admin.synced')))selected.value=[]
}
function neighbor(dish:Dish,step:number){
 const group=rows.value.filter(item=>item.categoryId===dish.categoryId)
 return group[group.findIndex(item=>item.id===dish.id)+step]
}
function move(dish:Dish,step:number){const next=neighbor(dish,step);if(next){drag.value=dish.id;drop(next)}}
async function restock(dish:Dish){
 const result=await ElMessageBox.prompt('输入补货后的今日余量（1–9999 份）',dish.name+' · 补货',{inputPattern:/^[1-9][0-9]{0,3}$/,inputErrorMessage:'请输入有效份数'}).catch(()=>null)
 if(result)await s.patch(dish,{stock:Number(result.value),soldOut:false})
}
function stockLabel(dish:Dish){return dish.stock==null?'不限量':'余 '+dish.stock+' 份'}
function drop(d:Dish){
 const source=drag.value;drag.value=0
 if(!source||source===d.id)return
 if(s.menu.dishes.find(v=>v.id===source)?.categoryId!==d.categoryId){notice('请在同一分类内排序');return}
 void s.save(m=>reorder(m.dishes.filter(x=>x.categoryId===d.categoryId).sort((a,b)=>a.sort-b.sort),source,d.id),'顺序已更新')
}
</script>
<template><section class="stack">
<div class="between"><div><h2>菜品 · {{s.menu.dishes.length}} 道</h2><small>在售 {{total('在售')}} · 售罄 {{total('售罄')}} · 下架 {{total('下架')}}</small></div><el-button type="primary" @click="create()">+ 新增菜品</el-button></div>
<div class="filters">
<div v-if="mobile" class="row tabs"><button class="chip" :class="{selected:!category}" @click="category=undefined">全部分类</button><button v-for="c in s.menu.categories" :key="c.id" class="chip" :class="{selected:category===c.id}" @click="category=c.id">{{c.name}}</button></div>
<el-select v-else v-model="category" clearable placeholder="全部分类"><el-option v-for="c in s.menu.categories" :key="c.id" :label="c.name" :value="c.id"/></el-select>
<el-select v-model="status" clearable placeholder="全部状态"><el-option v-for="v in ['在售','售罄','下架']" :key="v" :value="v"/></el-select>
<el-input class="grow" style="max-width:260px" :prefix-icon="Search" v-model="keyword" placeholder="搜索菜名" clearable/>
</div>
<template v-if="mobile">
<p v-if="!rows.length">没有匹配的菜品</p>
<article v-for="d in rows" :key="d.id" class="card row" :class="rowClass({row:d})">
<div class="thumb"><img v-if="d.image" :src="d.thumbnail||d.image" alt=""/><template v-else>{{d.name[0]}}</template></div>
<div class="grow"><h3>{{d.name}}</h3><InlinePrice :dish="d"/><p>{{stockLabel(d)}}</p><el-button @click="restock(d)">补货</el-button>
<div><el-button :disabled="!neighbor(d,-1)" @click="move(d,-1)">上移</el-button><el-button :disabled="!neighbor(d,1)" @click="move(d,1)">下移</el-button></div></div><div><SoldOutSwitch :dish="d"/><button style="display:block;width:100%" @click="create(d)">编辑</button></div>
</article>
</template>
<template v-else>
<el-table :data="rows" row-key="id" :row-class-name="rowClass" @selection-change="(v:Dish[])=>selected=v" empty-text="没有匹配的菜品">
<el-table-column type="selection" width="44"/>
<el-table-column label="菜品" min-width="260"><template #default="{row:d}"><div class="row dish" draggable="true" @dragstart="drag=d.id" @dragover.prevent @drop.prevent="drop(d)">
<GripVertical/><div class="thumb"><img v-if="d.image" :src="d.thumbnail||d.image" alt=""/><template v-else>{{d.name[0]}}</template></div>
<div class="grow"><h3>{{d.name}} <el-tag v-if="d.tags[0]" effect="plain" size="small">{{d.tags[0]}}</el-tag></h3><small class="ellipsis">{{d.description}}</small></div>
</div></template></el-table-column>
<el-table-column label="分类" prop="category" width="94"/>
<el-table-column label="价格" align="right" width="132"><template #default="{row}"><InlinePrice :dish="row"/><small class="ellipsis">{{extra(row)}}</small></template></el-table-column>
<el-table-column label="今日余量" width="124"><template #default="{row}">{{stockLabel(row)}} <el-button text @click="restock(row)">补货</el-button></template></el-table-column>
<el-table-column label="排序" width="138"><template #default="{row}"><el-button text :disabled="!neighbor(row,-1)" @click="move(row,-1)">上移</el-button><el-button text :disabled="!neighbor(row,1)" @click="move(row,1)">下移</el-button></template></el-table-column>
<el-table-column label="售罄" align="center" width="112"><template #default="{row}"><SoldOutSwitch :dish="row"/></template></el-table-column>
<el-table-column label="上架" width="72"><template #default="{row}"><el-switch style="--el-switch-on-color:var(--ink)" :aria-label="row.name+'上架'" :model-value="row.visible" @change="s.patch(row,{visible:!row.visible})"/></template></el-table-column>
<el-table-column label="今日销量" width="94" align="right"><template #default="{row}"><span class="num">{{s.hot.find(([n])=>n===row.name)?.[1]??'—'}}</span></template></el-table-column>
<el-table-column label="操作" align="right" width="112"><template #default="{row}"><button @click="create(row)">编辑</button><el-dropdown trigger="click" @command="(cmd:string)=>more(cmd,row)"><button aria-label="更多"><MoreHorizontal/></button><template #dropdown><el-dropdown-menu><el-dropdown-item command="copy">复制</el-dropdown-item><el-dropdown-item command="delete">删除</el-dropdown-item></el-dropdown-menu></template></el-dropdown></template></el-table-column>
</el-table>
<div v-if="selected.length" class="stick">已选 {{selected.length}} 项 <el-button @click="batch({soldOut:true})">批量售罄</el-button><el-button @click="batch({soldOut:false,visible:true})">批量恢复在售</el-button><el-button @click="batch({visible:false})">批量下架</el-button></div>
</template>
<DishDrawer v-if="edit" :dish="edit" @close="edit=undefined"/>
</section></template>
<style scoped>
.thumb{flex:none;position:relative;width:64px;aspect-ratio:4/3;display:grid;place-items:center;background:var(--paper-sunken);color:var(--ink-3);font:32px var(--font-serif);border-radius:6px;overflow:hidden}
.thumb:after{position:absolute;content:'';right:6px;bottom:6px;background:var(--cinnabar);width:8px;height:8px}
.thumb:has(img):after{display:none}.thumb img{width:100%;height:100%;object-fit:cover}
:deep(.sold),.sold{color:var(--ink-2)}:deep(.sold) .thumb,.sold .thumb{filter:grayscale(1);opacity:.5}
.dish{cursor:grab;gap:8px}.dish small{font-size:12px}.tabs{overflow-x:auto;width:100%;padding-bottom:4px}
@media(max-width:767px){.thumb{width:56px}}
</style>
