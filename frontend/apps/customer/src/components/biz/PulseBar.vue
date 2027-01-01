<script setup lang="ts">
import { computed } from 'vue'
import { Flame } from 'lucide-vue-next'
import { useShop } from '../../store'
import { pulseText } from '../../feedback'
const s = useShop()
const text = computed(() => pulseText(s.pulse))
</script>
<template>
  <p v-if="text" class="pulse row" :class="{ slow: s.pulse && s.pulse.pending <= 1 }" role="status">
    <Flame class="steam-flame" aria-hidden="true" /><span class="ellipsis">{{ text }}</span>
  </p>
</template>
<style scoped>
.pulse {
  font-size: var(--tiny);
  color: var(--ink-2);
  gap: var(--sp-1);
  padding-inline: var(--sp-1);
}
.pulse svg.lucide {
  width: 14px;
  height: 14px;
  color: var(--cinnabar);
  animation: breathe 3s ease-in-out infinite;
}
.pulse.slow svg.lucide {
  color: var(--jade);
}
@media (prefers-reduced-motion: reduce) {
  .pulse svg.lucide {
    animation: none;
  }
}
</style>
