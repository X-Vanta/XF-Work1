<script setup lang="ts">
import {t,formatPrice} from '@xiangkou/shared'
import {clock,tableLabel,duration} from '@xiangkou/shared/utils/service'
import {useAdmin} from './store'
import {summary} from './utils'
import StatusTag from './StatusTag.vue'
const s=useAdmin()
</script>
<template><section class="card"><div class="between"><h2 class="grow">{{t('admin.live')}}</h2><small>待出餐 {{s.pending.filter(o=>o.status!=='ready').length}} 单</small><RouterLink to="/orders">查看全部 ›</RouterLink></div>
<p v-if="!s.orders.length" class="muted">暂无订单</p>
<button v-for="o in s.orders.slice(0,10)" :key="o.orderNo" :class="{flash:s.fresh.has(o.orderNo)}" @click="s.detail=o.orderNo">
<small>{{clock(o.createdAt)}}</small><span>{{tableLabel(o)}}</span><span class="ellipsis">{{summary(o)}}</span><b class="num">{{formatPrice(o.totalFen)}}</b><StatusTag :status="o.status"/><span>{{duration(o)}}</span></button></section></template>
<style scoped>button{display:grid;grid-template-columns:1fr 1fr minmax(0,3fr) 1fr 110px 1fr;gap:10px;align-items:center;width:100%;text-align:left;min-height:48px;border-bottom:var(--hairline)}@media(max-width:767px){button{grid-template-columns:1fr 1fr minmax(0,1.6fr);padding:10px 0}}</style>