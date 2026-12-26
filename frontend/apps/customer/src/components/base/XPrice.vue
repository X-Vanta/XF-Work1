<script setup lang="ts">
import { ref, watch } from 'vue'
import { formatPrice } from '@xiangkou/shared'
import { elder, reduced } from '../../feedback'
const props = withDefaults(
  defineProps<{ fen: number; size?: 'sm' | 'md' | 'lg' | 'xl'; animate?: boolean }>(),
  { animate: true, size: 'md' },
)
const changed = ref(false)
let timer = 0
watch(
  () => props.fen,
  () => {
    if (props.animate && !elder.value && !reduced.matches) {
      changed.value = true
      clearTimeout(timer)
      timer = window.setTimeout(() => (changed.value = false), 1200)
    }
  },
)
</script>
<template>
  <span :class="['num', 'price', size, { changed }]" aria-live="polite"
    ><Transition name="roll" :css="animate && !elder && !reduced.matches"
      ><span :key="fen"
        ><span v-if="fen && !elder" class="currency">¥ </span
        >{{ formatPrice(fen, elder).replace('¥ ', '') }}</span
      ></Transition
    ></span
  >
</template>
<style scoped>
.price {
  display: inline-grid;
  white-space: nowrap;
  line-height: 1.4;
  vertical-align: middle;
  color: var(--price-ink, var(--ink));
  overflow: hidden;
  font-size: var(--fs-price);
  box-shadow: inset 0 -0.5px transparent;
  transition: box-shadow var(--dur-base);
}
.price > span {
  grid-area: 1/1;
}
.currency {
  font-size: 0.72em;
  color: var(--price-ink, var(--ink-2));
}
.sm {
  font-size: var(--fs-body);
}
.lg {
  font-size: var(--large);
}
.xl {
  font-size: var(--big);
}
.changed {
  box-shadow: inset 0 -0.5px var(--c-primary);
}
.roll-enter-active,
.roll-leave-active {
  transition: all 240ms var(--ease-out);
}
.roll-enter-from {
  opacity: 0;
  transform: translateY(100%);
}
.roll-leave-to {
  opacity: 0;
  transform: translateY(-100%);
}
</style>
