<script setup lang="ts">
import {statuses} from './utils'
import type {OrderStatus} from '@xiangkou/shared'
defineProps<{status:OrderStatus}>()
</script>
<template><el-tag effect="plain" :class="status" :type="status==='ready'?'success':status==='cancelled'?'danger':'info'">{{statuses[status]}}</el-tag></template>
<style scoped>.done{background:var(--paper-sunken);color:var(--ink-2)}.submitted{color:var(--ink-2)}.cooking:before{content:'';background:var(--ink);width:5px;height:5px;border-radius:50%;margin-right:5px}</style>