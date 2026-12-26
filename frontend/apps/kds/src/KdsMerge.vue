<script setup lang="ts">
import {computed,ref} from 'vue'
import {X} from 'lucide-vue-next'
import {specText,t} from '@xiangkou/shared'
import {tableLabel} from '@xiangkou/shared/utils/service'
import {useKitchen,elapsed,isNew} from './store'
import {merge} from './merge'
import KdsBigButton from './KdsBigButton.vue'
const k=useKitchen(),id=ref(0),batches=computed(()=>merge(k.list)),selected=computed(()=>batches.value.find(b=>b.id===id.value))
</script>
<template><main class="merged">
<div v-if="!batches.length" class="empty">{{t('kds.emptyAll')}}</div>
<button v-for="b in batches" :key="b.id" class="batch" @click="id=b.id">
<h2 class="between">{{b.name}}<b class="num" :class="{red:b.total>=5}" :key="b.total">× {{b.total}}</b></h2>
<div v-for="(group,i) in b.specs" :key="i"><span v-for="[v,n] of group" :key="v">{{v}} {{n}}　</span></div>
<mark v-for="[v,n] of b.notes" :key="v">{{v}} ×{{n}}</mark>
<small>{{t('kds.mergeFrom',{tables:b.sources.map(({order:o})=>o.dineType==='takeaway'?'打包'+o.pickupNo:o.table).join(' ')})}}</small>
</button>
<div v-if="selected" class="mask" @click.self="id=0"><aside class="drawer" role="dialog"><h2 class="between">{{selected.name}}<button aria-label="关闭" @click="id=0"><X/></button></h2>
<section v-for="({order:o,item},i) in selected.sources" :key="i">
<h3>{{tableLabel(o)}} #{{o.pickupNo}} · {{elapsed(o,k.now)}}</h3>
<p>{{item.qty}} {{item.name}} {{specText(item.specKey)}}</p><mark v-if="item.remark||o.remark">{{item.remark}} {{o.remark}}</mark>
<KdsBigButton v-if="isNew(o)" @apply="k.move(o,'cooking','开始制作')">{{t('kds.btnStart')}}</KdsBigButton><small v-else>制作中</small>
</section></aside></div>
</main></template>