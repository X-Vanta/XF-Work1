<script setup lang="ts">
import { WifiOff, Check, Info, X } from 'lucide-vue-next'
import { tr } from '../../feedback'
defineProps<{ type?: 'info' | 'warn' | 'offline' | 'ok'; closable?: boolean }>()
defineEmits<{ close: [] }>()
</script>
<template>
  <div role="status" :class="['notice row', type]">
    <WifiOff v-if="type === 'offline'" /><Check v-else-if="type === 'ok'" /><Info v-else />
    <div class="grow"><slot /></div>
    <button v-if="closable" :aria-label="tr('common.close')" @click="$emit('close')"><X /></button>
  </div>
</template>
<style scoped>
.notice {
  background: var(--paper-sunken);
  color: var(--ink-2);
  font-size: var(--small);
  min-height: 36px;
  padding-inline: var(--page-x);
  z-index: var(--z-notice);
  animation: rise var(--dur-base);
}
.elder .notice {
  min-height: 48px;
}
.warn {
  background: var(--cinnabar-soft);
  color: var(--c-primary);
}
.ok {
  background: var(--jade-soft);
  color: var(--jade);
}
</style>
