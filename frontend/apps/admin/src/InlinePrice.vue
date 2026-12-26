<script setup lang="ts">
import {nextTick,ref} from 'vue'
import {Pencil} from 'lucide-vue-next'
import {formatPrice,yuan,type Dish} from '@xiangkou/shared'
import {useAdmin} from './store'
import {fen,notice,confirmPrice} from './utils'
const p=defineProps<{dish:Dish}>(),s=useAdmin(),editing=ref(false),value=ref(''),input=ref<HTMLInputElement>()
async function begin(){
 value.value=yuan(p.dish.price);editing.value=true;await nextTick();input.value?.select()
}
async function save(){
 if(!editing.value)return
 editing.value=false
 const price=fen(value.value)
 if(price===null){notice('价格填 0 到 999.99 之间的数');return}
 if(price!==p.dish.price&&await confirmPrice(price))await s.patch(p.dish,{price})
}
</script>
<template><input v-if="editing" ref="input" v-model="value" inputmode="decimal" aria-label="价格（元）" @blur="save" @keydown.enter.prevent="save" @keydown.esc="editing=false"/>
<button v-else class="num price" :key="dish.price" :aria-label="dish.name+'改价'" @click="begin">{{formatPrice(dish.price)}} <Pencil/></button></template>
<style scoped>.price{font-size:16px;animation:roll .22s}.price svg{width:14px;opacity:0}.price:hover svg{opacity:1}input{width:96px;height:34px;border:1px solid var(--line-strong);border-radius:6px;padding:6px;background:var(--paper-raised)}@keyframes roll{from{transform:translateY(5px);opacity:0}}@media(max-width:767px){.price svg{opacity:1}.price{min-height:44px}}</style>