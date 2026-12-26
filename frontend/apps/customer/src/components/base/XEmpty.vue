<script setup lang="ts">
import XButton from './XButton.vue'

import type { Component } from 'vue'
defineProps<{ icon: Component; title: string; sub?: string; action?: string; primary?: boolean }>()
defineEmits<{ action: [] }>()
</script>
<template>
  <div class="empty stack tc">
    <component :is="icon" />
    <h2>{{ title }}</h2>
    <p class="muted small" v-if="sub">{{ sub }}</p>
    <XButton v-if="action" :variant="primary ? 'primary' : 'outline'" @click="$emit('action')">{{
      action
    }}</XButton>
  </div>
</template>
<style scoped>
.empty {
  align-items: center;
  justify-content: center;
  padding: var(--sp-8);
  min-height: 76%;
}
.empty svg.lucide {
  width: 48px;
  height: 48px;
  color: var(--ink-3);
}
button {
  overflow-wrap: anywhere;
}
</style>
