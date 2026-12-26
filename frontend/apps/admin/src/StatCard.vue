<script setup lang="ts">
import {Check} from 'lucide-vue-next'
defineProps<{label:string;value:string|number;caption?:string;ok?:boolean;up?:boolean}>()
</script>
<template><section class="card stat"><div class="between"><small>{{label}}</small><small v-if="ok" class="green"><Check/> 达标</small></div><div class="num">{{value}}</div><small :class="{green:up}">{{caption}}</small></section></template>
<style scoped>.stat{min-height:132px;display:flex;flex-direction:column;justify-content:center}.num{font-size:32px;overflow-wrap:anywhere}.stat>small{font-size:12px}@media(max-width:1190px){.num{font-size:24px}.stat{padding:12px}}</style>