<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch, nextTick } from 'vue'
import { useShop } from '../../store'
import { tr, reduced } from '../../feedback'
import DishCardH from './DishCardH.vue'

const props = defineProps<{ autoScroll?: boolean }>()
const s = useShop()
const today = computed(() => s.today)
const loop = computed(() => Boolean(props.autoScroll && today.value.length > 1 && !reduced.matches))
const rail = ref<HTMLElement>()

let raf = 0
let last = 0
let pos = 0
let paused = false
let resumeTimer = 0

function period(el: HTMLElement) {
  const first = el.querySelector<HTMLElement>('[data-copy="0"]')
  const second = el.querySelector<HTMLElement>('[data-copy="1"]')
  if (!first || !second) return 0
  return Math.max(0, second.offsetLeft - first.offsetLeft)
}

function normalize(el: HTMLElement) {
  const half = period(el)
  if (!half) return 0
  let next = el.scrollLeft
  if (next >= half) {
    next -= half
    el.scrollLeft = next
  }
  pos = next
  return half
}

function pause() {
  paused = true
  clearTimeout(resumeTimer)
  if (rail.value) pos = rail.value.scrollLeft
}

function scheduleResume() {
  clearTimeout(resumeTimer)
  resumeTimer = window.setTimeout(() => {
    if (rail.value) normalize(rail.value)
    paused = false
    last = performance.now()
  }, 2200)
}

function onScroll() {
  if (!loop.value || !rail.value || !paused) return
  pos = rail.value.scrollLeft
}

function tick(now: number) {
  raf = requestAnimationFrame(tick)
  const el = rail.value
  if (!el || !loop.value || paused || document.hidden) {
    last = now
    return
  }
  const dt = Math.min(48, Math.max(0, now - last))
  last = now
  const half = period(el)
  if (!half || el.scrollWidth <= el.clientWidth + 2) return
  // 每秒约 34px 悠然巡航，不眩晕且随时可手滑接管
  pos += (dt / 1000) * 34
  if (pos >= half) pos -= half
  el.scrollLeft = pos
}

function start() {
  stop()
  if (!loop.value) return
  last = performance.now()
  pos = rail.value?.scrollLeft ?? 0
  raf = requestAnimationFrame(tick)
}

function stop() {
  cancelAnimationFrame(raf)
  raf = 0
  clearTimeout(resumeTimer)
}

watch(loop, async () => {
  await nextTick()
  if (loop.value) start()
  else stop()
})

onMounted(() => {
  if (loop.value) start()
})
onUnmounted(stop)
</script>
<template>
  <section v-if="today.length" class="hot" aria-label="今日灶上">
    <div class="between hot-head">
      <h3 class="serif">{{ tr('today.title') }}</h3>
      <small class="muted">{{ tr('today.fresh') }}</small>
    </div>
    <div
      ref="rail"
      class="carousel hot-rail"
      :class="{ loop }"
      @pointerenter="pause"
      @pointerleave="scheduleResume"
      @touchstart.passive="pause"
      @touchend="scheduleResume"
      @touchcancel="scheduleResume"
      @focusin="pause"
      @focusout="scheduleResume"
      @wheel.passive="pause(); scheduleResume()"
      @scroll.passive="onScroll"
    >
      <template v-for="copy in loop ? 2 : 1" :key="copy">
        <div
          v-for="(d, index) in today"
          :key="copy + '-' + d.id"
          class="hot-card"
          :data-copy="index === 0 ? copy - 1 : undefined"
          :aria-hidden="copy === 2 ? 'true' : undefined"
        >
          <DishCardH :dish="d" />
          <span v-if="s.hot[d.id]" class="hot-badge">{{ tr('today.sold', { n: s.hot[d.id] }) }}</span>
          <span v-else class="hot-badge fresh">{{ tr('today.fresh') }}</span>
        </div>
      </template>
    </div>
  </section>
</template>
<style scoped>
.hot {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
  padding-bottom: var(--sp-1);
}
.hot-head {
  padding-inline: 0;
}
.hot-rail {
  margin-inline: calc(-1 * var(--page-x));
  padding-inline: var(--page-x);
  gap: var(--sp-2);
}
.hot-rail.loop {
  scroll-snap-type: none;
  -webkit-mask-image: linear-gradient(
    to right,
    transparent,
    var(--ink) 16px,
    var(--ink) calc(100% - 16px),
    transparent
  );
  mask-image: linear-gradient(
    to right,
    transparent,
    var(--ink) 16px,
    var(--ink) calc(100% - 16px),
    transparent
  );
}
.hot-card {
  position: relative;
  flex: none;
  display: flex;
}
.hot-badge {
  position: absolute;
  top: var(--sp-2);
  left: var(--sp-2);
  z-index: 1;
  padding: 0 var(--sp-2);
  border-radius: var(--r-pill);
  background: var(--ink);
  color: var(--paper);
  font-size: var(--tiny);
  line-height: 18px;
  pointer-events: none;
}
.hot-badge.fresh {
  background: var(--cinnabar-soft);
  color: var(--cinnabar);
}
</style>
