<script setup lang="ts">
import { Minus, Plus } from 'lucide-vue-next'
import { tr, toast } from '../../feedback'
const props = withDefaults(
  defineProps<{ modelValue: number; name: string; min?: number; spec?: boolean; soldOut?: boolean }>(),
  { min: 0 },
)
const emit = defineEmits<{ 'update:modelValue': [value: number]; spec: [] }>()
function set(n: number) {
  if (n > 99) toast(tr('common.max99'))
  else if (n >= props.min) emit('update:modelValue', n)
}
</script>
<template>
  <Transition name="fade" mode="out-in"
    ><span v-if="soldOut" class="sold small">{{ tr('menu.soldOut') }}</span>
    <button v-else-if="spec" class="small" @click.stop="emit('spec')">
      <span class="pick">{{ tr('menu.pickSpec') }}</span>
    </button>
    <div v-else class="step row" :class="{ expanded: modelValue > 0 }">
      <button
        v-if="modelValue"
        :aria-label="tr('ui.minus', { name })"
        :disabled="modelValue <= min"
        @click.stop="set(modelValue - 1)"
      >
        <i><Minus /></i>
      </button>
      <span class="num" aria-live="polite" v-if="modelValue">{{ modelValue }}</span>
      <button
        :aria-label="tr('ui.add', { name })"
        :aria-disabled="modelValue >= 99"
        @click.stop="set(modelValue + 1)"
      >
        <i><Plus /></i>
      </button></div
  ></Transition>
</template>
<style scoped>
.step {
  gap: 0;
  justify-content: end;
  width: var(--hit);
  transition: width var(--dur-base);
  white-space: nowrap;
}
.step.expanded {
  width: calc(2 * var(--hit) + 24px);
}
.step button {
  display: grid;
  place-items: center;
}
.step i,
.pick {
  height: var(--round);
  border-radius: var(--r-pill);
  border: 1px solid;
  display: grid;
  place-items: center;
}
.step i {
  width: var(--round);
}
.pick {
  padding: 0 var(--sp-3);
}
.expanded button:last-child i {
  background: var(--ink);
  color: var(--paper);
}
.expanded button[aria-disabled='true'] i {
  background: var(--c-disabled-bg);
  color: var(--c-disabled-text);
}
.num {
  width: var(--sp-6);
  text-align: center;
}
.sold {
  color: var(--c-disabled-text);
  line-height: var(--hit);
}
</style>
