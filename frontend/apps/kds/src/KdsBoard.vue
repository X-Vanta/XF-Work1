<script setup lang="ts">
import {computed,nextTick,ref,watch} from 'vue'
import {t,type Order} from '@xiangkou/shared'
import {clock} from '@xiangkou/shared/utils/service'
import {useKitchen} from './store'
import KdsTicket from './KdsTicket.vue'
const k=useKitchen()
const columns=[t('kds.colNew'),t('kds.colCooking'),t('kds.colReady')]
const first=ref<HTMLElement>(),unseen=ref(0)
function stage(o:Order){return k.cancelled[o.orderNo]??o.status}
const lists=computed(()=>['received','cooking','ready'].map(status=>k.orders.filter(o=>stage(o)===status||(status==='received'&&stage(o)==='submitted')).sort((a,b)=>{
 const key=status==='cooking'?'cooking':status==='ready'?'ready':'submitted'
 return (a.timeline[key]??a.createdAt)-(b.timeline[key]??b.createdAt)
})))
function end(){const e=first.value;return !e||e.scrollTop+e.clientHeight>=e.scrollHeight-3}
watch(()=>k.latest,async()=>{await nextTick();if(!end())unseen.value++})
function bottom(){first.value?.scrollTo({top:first.value.scrollHeight,behavior:'smooth'});unseen.value=0}
</script>
<template><main class="board">
<section v-for="(col,i) in lists" :key="i" class="column">
<h2>{{columns[i]}} · <b :key="col.length">{{col.length}}</b></h2>
<div class="tickets" :ref="el=>{if(i===0)first=el as HTMLElement}" @scroll="i===0&&end()&&(unseen=0)">
<KdsTicket v-for="o in col" :key="o.orderNo" :order="o"/>
</div>
<div v-if="!col.length" class="empty"><h2 v-if="!i&&!k.list.length">{{t('kds.emptyAll')}}<br>{{clock(k.now)}}</h2><template v-else>{{i?'暂无'+columns[i]+'订单':t('kds.emptyNew')}}</template></div>
<button class="unseen" v-if="!i&&unseen&&col.length" @click="bottom">↓ 新单 {{unseen}}</button>
</section>
</main></template>