<script setup lang="ts">
import {detail,formatPrice,netQty,type CartItem} from '@xiangkou/shared'
defineProps<{item:CartItem}>()
</script>
<template><div><div class="row">{{item.name}} × {{netQty(item)}} <i class="grow"/><span class="num">{{formatPrice(item.price*netQty(item))}}</span></div><small>{{detail(item)}}</small></div></template>
<style scoped>i{border-bottom:1px dotted var(--line-strong);align-self:baseline}small{overflow-wrap:anywhere}</style>
