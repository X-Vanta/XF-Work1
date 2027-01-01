<script setup lang="ts">
import {ref} from 'vue'
import {GripVertical} from 'lucide-vue-next'
import {ElMessageBox} from 'element-plus'
import {t,type Category} from '@xiangkou/shared'
import {useAdmin} from './store'
import {notice,confirmAction,reorder} from './utils'
const s=useAdmin(),name=ref(''),drag=ref(0)
const count=(id:number)=>s.menu.dishes.filter(d=>d.categoryId===id).length
function move(index:number,step:number){const target=s.menu.categories[index+step];if(target){drag.value=s.menu.categories[index].id;drop(target.id)}}
function drop(id:number){if(drag.value&&drag.value!==id)void s.save(m=>reorder(m.categories,drag.value,id),'顺序已更新');drag.value=0}
async function edit(c?:Category){
 const value=c?(await ElMessageBox.prompt('分类名（不超过 6 字）','重命名',{inputValue:c.name}).catch(()=>null))?.value?.trim():name.value.trim()
 if(!value||c?.name===value)return
 if(value.length>6||s.menu.categories.some(v=>v.name===value)){notice('请输入不重复的分类名，限 6 字');return}
 if(await s.save(m=>{
 if(c){m.categories.find(v=>v.id===c.id)!.name=value;m.dishes.forEach(d=>{if(d.categoryId===c.id)d.category=value})}
 else m.categories.push({id:1+Math.max(0,...m.categories.map(v=>v.id)),sort:m.categories.length+1,name:value,visible:true})
 }))name.value=''
}
async function remove(c:Category){
 const n=count(c.id)
 if(n){notice('这个分类下还有 '+n+' 道菜，先移走才能删除');return}
 if(await confirmAction(t('admin.deleteConfirm',{name:c.name})))await s.save(m=>m.categories=m.categories.filter(x=>x.id!==c.id))
}
</script>
<template><section class="card" style="max-width:640px">
<div v-for="(c,i) in s.menu.categories" :key="c.id" class="filters cat" draggable="true" @dragstart="drag=c.id" @dragover.prevent @drop="drop(c.id)">
<GripVertical/><h3 class="grow">{{c.name}}</h3><small>{{count(c.id)}} 道</small>
<small v-if="i>=4">长辈模式中归入『更多』</small>
<el-switch :model-value="c.visible" :aria-label="c.name+'显示'" @change="s.save(m=>m.categories[i].visible=!c.visible)"/><small class="vis-text">{{c.visible?'顾客端展示':'已隐藏'}}</small><el-button :disabled="!i" @click="move(i,-1)">上移</el-button><el-button :disabled="i===s.menu.categories.length-1" @click="move(i,1)">下移</el-button><button @click="edit(c)">重命名</button><button @click="remove(c)">删除</button>
</div>
<form class="row" style="margin-top:16px" @submit.prevent="edit()"><el-input v-model="name" maxlength="6" placeholder="分类名称"/><el-button native-type="submit">+ 新增分类</el-button></form>
</section></template>
<style scoped>.cat{min-height:56px;border-bottom:var(--hairline);cursor:grab}.vis-text{min-width:68px}</style>
