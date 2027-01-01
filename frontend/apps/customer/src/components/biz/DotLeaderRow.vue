<script setup lang="ts">
import XPrice from '../base/XPrice.vue'

import { netQty, detail, type CartItem } from '@xiangkou/shared'
defineProps<{ item?: CartItem; name?: string; fen?: number }>()
</script>
<template>
  <div class="leader">
    <div class="row">
      <span>{{ item ? item.name + ' × ' + netQty(item) : name }}</span
      ><i class="grow" /><XPrice size="sm" :fen="item ? item.price * netQty(item) : (fen ?? 0)" />
    </div>
    <small v-if="item && detail(item)">{{ detail(item) }}</small>
  </div>
</template>
<style scoped>
.leader {
  padding-block: var(--sp-1);
}
.leader i {
  border-bottom: 1px dotted var(--line-strong);
  align-self: baseline;
}
.row {
  align-items: baseline;
}
small {
  overflow-wrap: anywhere;
}
</style>
