<script setup lang="ts">
import {computed} from 'vue'
import {ShieldCheck} from 'lucide-vue-next'
import {t,findWords,replaceWords} from '@xiangkou/shared'
import {useAdmin} from './store'
import {notice} from './utils'
const s=useAdmin(),p=defineProps<{value:string;copy?:boolean}>(),emit=defineEmits<{replace:[text:string]}>()
const hits=computed(()=>findWords(p.value,s.words))
async function replace(){
 const value=replaceWords(p.value,s.words)
 emit('replace',value)
 if(p.copy)try{await navigator.clipboard.writeText(value);notice('已替换并复制')}catch{notice('已替换，请手动复制')}
}
</script>
<template>
<small v-if="!hits.length" class="green"><ShieldCheck/> {{t('admin.wordPass')}}</small>
<div v-else class="result stack">
<b class="red">{{t('admin.wordHit',{n:hits.length})}}</b>
<p><template v-for="(hit,i) in hits" :key="hit.start">{{value.slice(hits[i-1]?.end??0,hit.start)}}<mark>{{value.slice(hit.start,hit.end)}}</mark></template>{{value.slice(hits.at(-1)?.end)}}</p>
<div v-for="hit in hits" :key="hit.start">{{hit.word}} → {{hit.suggestion}}</div>
<el-button @click="replace">{{t('admin.wordReplace')}}{{copy?'并复制':''}}</el-button>
</div></template>
<style scoped>.result{padding:12px;gap:6px;border:1px solid var(--cinnabar);border-radius:10px;overflow-wrap:anywhere}.result p{white-space:pre-wrap}</style>