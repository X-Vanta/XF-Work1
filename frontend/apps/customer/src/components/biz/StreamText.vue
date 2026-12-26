<script setup lang="ts">
import { reduced } from '../../feedback'
defineProps<{ text: string; streaming: boolean }>()
</script>
<template>
  <p class="stream">
    <span class="dot" />{{ streaming && reduced.matches ? '' : text }}<i :class="{ active: streaming }" />
  </p>
</template>
<style scoped>
.stream {
  position: relative;
  padding-left: var(--sp-4);
  line-height: 1.7;
  overflow-wrap: anywhere;
}
.dot {
  position: absolute;
  left: 0;
  top: 0.65em;
}
i {
  display: inline-block;
  background: var(--c-primary);
  width: 1.5px;
  height: 1em;
  vertical-align: middle;
  opacity: 0;
  transition: opacity 300ms;
}
.active {
  animation: cursor 530ms infinite alternate;
  opacity: 1;
}
@keyframes cursor {
  to {
    opacity: 0;
  }
}
</style>
