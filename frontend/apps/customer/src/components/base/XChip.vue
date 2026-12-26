<script setup lang="ts">
import { tr, elder } from '../../feedback'
import { yuan, formatPrice } from '@xiangkou/shared'
defineProps<{ selected?: boolean; disabled?: boolean; extra?: number }>()
</script>
<template>
  <button class="chip" :aria-pressed="!!selected" :disabled="disabled">
    <span
      ><slot /><small v-if="extra"> +{{ elder ? formatPrice(extra, true) : '¥' + yuan(extra) }}</small
      ><small v-if="disabled">{{ tr('ui.sold') }}</small></span
    >
  </button>
</template>
<style scoped>
.chip span {
  display: flex;
  align-items: center;
  justify-content: center;
  border: var(--border);
  border-radius: var(--r-pill);
  min-height: var(--btn-h-sm);
  padding: 0 var(--gutter);
}
.chip[aria-pressed='true'] span {
  background: var(--ink);
  color: var(--paper);
  border-color: var(--ink);
}
.chip:disabled span {
  border-style: dashed;
}
.chip small {
  margin-left: var(--sp-1);
}
.chip[aria-pressed='true'] small {
  color: inherit;
}
.elder .chip span {
  min-height: var(--hit);
  font-size: var(--fs-body-l);
}
</style>
