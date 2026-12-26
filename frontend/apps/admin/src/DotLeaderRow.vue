<script setup lang="ts">
import {detail,formatPrice,type CartItem} from '@xiangkou/shared'
defineProps<{item:CartItem}>()
</script>
<template><div><div class="row">{{item.name}} × {{item.qty}} <i class="grow"/><span class="num">{{formatPrice(item.price*item.qty)}}</span></div><small>{{detail(item)}}</small></div></template>
<style scoped>i{border-bottom:1px dotted var(--line-strong);align-self:baseline}small{overflow-wrap:anywhere}</style>