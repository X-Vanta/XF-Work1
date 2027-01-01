<script setup lang="ts">
import { ref, watch } from 'vue'
const props = withDefaults(
  defineProps<{ name: string; src?: string; ratio?: string; soldOut?: boolean; large?: boolean }>(),
  { ratio: '4/3' },
)
const state = ref(''),
  fallback = ref(false)
watch(
  () => props.src,
  () => {
    state.value = ''
    fallback.value = false
  },
)
function failed() {
  if (!fallback.value && props.src?.endsWith('.webp')) fallback.value = true
  else state.value = 'error'
}
</script>
<template>
  <span class="picture" :style="{ aspectRatio: ratio }" :class="{ sold: soldOut, large }">
    <img
      v-if="src && state !== 'error'"
      :key="src"
      loading="lazy"
      :src="fallback ? src.slice(0, -5) + '.jpg' : src"
      :alt="name"
      :class="{ loaded: state === 'loaded' }"
      @load="state = 'loaded'"
      @error="failed"
    />
    <span v-else aria-hidden="true" class="plaque">
      <strong class="serif">{{ name.length <= 2 ? name : name.slice(0, 2) }}</strong>
      <small v-if="name.length > 2">{{ name.slice(2, 6) }}</small>
    </span></span
  >
</template>
<style scoped>
.picture {
  display: grid;
  place-items: center;
  overflow: hidden;
  border-radius: var(--r-sm);
  position: relative;
  background: linear-gradient(145deg, var(--paper-raised), var(--paper-sunken));
  color: var(--ink-2);
  transition:
    filter 300ms,
    opacity 300ms;
  pointer-events: none;
  -webkit-touch-callout: none;
  flex: none;
}
.plaque {
  width: calc(100% - 12px);
  height: calc(100% - 12px);
  border: var(--hairline);
  border-radius: calc(var(--r-sm) - 2px);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 4px;
  text-align: center;
}
.plaque strong {
  font-size: 20px;
  line-height: 1.15;
  letter-spacing: 0.08em;
  color: var(--ink-2);
}
.plaque small {
  font-size: 11px;
  line-height: 1.2;
  color: var(--ink-3);
  letter-spacing: 0.06em;
}
.large .plaque {
  width: calc(100% - 28px);
  height: calc(100% - 28px);
  gap: var(--sp-2);
}
.large .plaque strong {
  font-size: 40px;
}
.large .plaque small {
  font-size: 18px;
}
.plaque:after {
  content: '';
  position: absolute;
  width: 8px;
  height: 8px;
  background: var(--c-primary);
  border-radius: var(--r-seal);
  bottom: var(--sp-2);
  right: var(--sp-2);
  opacity: 0.72;
}
.large .plaque:after {
  width: 12px;
  height: 12px;
  bottom: var(--sp-4);
  right: var(--sp-4);
}
img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  opacity: 0;
  transition: opacity var(--dur-base);
}
img.loaded {
  opacity: 1;
}
.sold {
  filter: grayscale(1);
  opacity: 0.5;
}
</style>
