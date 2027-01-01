<script setup lang="ts">
import { flyDots } from '../../fly'
</script>
<template>
  <div class="fly-layer" aria-hidden="true">
    <span
      v-for="dot in flyDots"
      :key="dot.id"
      class="fly-dot"
      :style="{
        transform: `translate3d(${dot.x - 6}px, ${dot.y - 6}px, 0) scale(${dot.scale})`,
        opacity: dot.opacity,
      }"
    />
  </div>
</template>
<style scoped>
.fly-layer {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: var(--z-toast);
  overflow: hidden;
}
.fly-dot {
  position: absolute;
  top: 0;
  left: 0;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--cinnabar);
  box-shadow: 0 0 0 3px var(--cinnabar-soft);
  will-change: transform, opacity;
}
</style>
