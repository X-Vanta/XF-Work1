<script setup lang="ts">
import ThinkingDots from '../biz/ThinkingDots.vue'

import { tr } from '../../feedback'
withDefaults(
  defineProps<{
    variant?: 'primary' | 'outline' | 'ghost' | 'icon' | 'dark'
    size?: 'sm' | 'md' | 'lg'
    block?: boolean
    disabled?: boolean
    loading?: boolean
  }>(),
  { variant: 'primary', size: 'md' },
)
</script>
<template>
  <button
    type="button"
    :class="['btn', variant, size, { block, loading }]"
    :disabled="disabled || loading"
    :aria-busy="loading"
  >
    <span class="center"><slot /></span><ThinkingDots v-if="loading" :aria-label="tr('common.loading')" />
  </button>
</template>
<style scoped>
.btn {
  position: relative;
  min-height: var(--btn-h-md);
  border-radius: var(--r-pill);
  font-size: var(--fs-body-l);
  padding: 0 var(--sp-5);
  font-weight: 500;
}
.lg {
  min-height: var(--btn-h-lg);
  font-size: var(--fs-h2);
  padding-inline: var(--sp-6);
}
.sm {
  font-size: var(--small);
  padding-inline: var(--gutter);
  min-height: var(--hit);
}
.primary,
.dark {
  --price-ink: var(--paper-raised);
}
.primary {
  background: var(--c-primary);
  color: var(--paper-raised);
}
.primary:active {
  background: var(--c-primary-press);
}
.dark {
  background: var(--ink);
  color: var(--paper);
}
.outline {
  border: var(--border);
}
.ghost {
  color: var(--ink-2);
  padding-inline: var(--sp-1);
}
.icon {
  padding: 0;
}
.btn:disabled:not(.loading) {
  background: var(--c-disabled-bg);
  color: var(--c-disabled-text);
  border-color: transparent;
}
.loading > span {
  visibility: hidden;
}
.loading :deep(.dots) {
  position: absolute;
  inset: 0;
  margin: auto;
}
</style>
