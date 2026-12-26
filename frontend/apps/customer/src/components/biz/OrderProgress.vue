<script setup lang="ts">
import { computed } from 'vue'
import type { Order, OrderStatus, TextKey } from '@xiangkou/shared'
import { tr, clock } from '../../feedback'
const props = defineProps<{ order: Order }>()
const steps: { key: OrderStatus; label: TextKey }[] = [
  { key: 'received', label: 'order.stepReceived' },
  { key: 'cooking', label: 'order.stepCooking' },
  { key: 'ready', label: 'order.stepReady' },
]
const current = computed(() =>
  props.order.status === 'done' ? 3 : steps.findIndex((x) => x.key === props.order.status),
)
</script>
<template>
  <div class="progress">
    <div
      v-for="(step, i) in steps"
      :key="step.key"
      :class="{ past: i <= current, active: i === Math.max(0, current) }"
    >
      <i />
      <p>{{ tr(step.label) }}</p>
      <small>{{ clock(order.timeline[step.key]) }}</small>
    </div>
  </div>
</template>
<style scoped>
.progress {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  --point: 12px;
  font-size: var(--medium);
}
.elder .progress {
  --point: 16px;
  font-size: var(--fs-body);
}
.progress > div {
  position: relative;
}
i {
  display: block;
  margin: 0 auto var(--sp-2);
  height: var(--point);
  width: var(--point);
  border-radius: 50%;
  border: var(--border);
}
.progress > div + div:before {
  content: '';
  position: absolute;
  top: calc(var(--point) / 2);
  right: calc(50% + var(--point) / 2);
  width: calc(100% - var(--point));
  border-top: 1px dashed var(--line);
}
.past i {
  background: var(--jade);
  border-color: var(--jade);
}
.progress > div + .past:before {
  border-top: 2px solid var(--jade);
}
.active i {
  border-color: var(--jade);
  background: var(--jade-soft);
  animation: pulse 2s infinite;
}
.past.active i {
  background: var(--jade);
}
@keyframes pulse {
  50% {
    box-shadow: 0 0 0 4px var(--jade-soft);
  }
}
</style>
