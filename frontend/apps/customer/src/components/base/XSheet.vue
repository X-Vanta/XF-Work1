<script setup lang="ts">
import { Popup } from 'vant'
import { ref, onMounted, onUnmounted } from 'vue'
import { reduced } from '../../feedback'
import { hideSheet } from '../../router'
const props = defineProps<{ query?: string; tall?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const open = ref(false),
  offset = ref(0),
  scroll = ref<HTMLElement>()
let start = 0,
  at = 0,
  drag = false
const sheet = ref<HTMLElement>()
function escape(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !open.value) return
  const sheets = document.querySelectorAll('.sheet-popup .sheet')
  if (sheets.item(sheets.length - 1) === sheet.value) {
    event.stopImmediatePropagation()
    close()
  }
}
onMounted(() => { open.value = true; window.addEventListener('keydown', escape) })
onUnmounted(() => window.removeEventListener('keydown', escape))
function close() {
  open.value = false
  if (props.query) hideSheet(props.query)
  emit('close')
}
function down(e: TouchEvent) {
  drag = !scroll.value?.scrollTop
  start = e.touches[0].clientY
  at = performance.now()
}
function move(e: TouchEvent) {
  if (!drag) return
  const diff = e.touches[0].clientY - start
  if (diff < 0) {
    drag = false
    offset.value = 0
    return
  }
  if (e.cancelable) e.preventDefault()
  offset.value = diff
}
function gripDown(e: PointerEvent) {
  if (e.pointerType === 'touch') return
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  start = e.clientY
  at = performance.now()
  drag = true
}
function gripMove(e: PointerEvent) {
  if (e.pointerType !== 'touch' && drag) offset.value = Math.max(0, e.clientY - start)
}
function gripUp(e: PointerEvent) {
  if (e.pointerType !== 'touch' && drag) end()
}
function end() {
  const n = offset.value
  drag = false
  offset.value = 0
  if (n > 120 || (n > 15 && n / (performance.now() - at) > 0.5)) close()
}
function cancelGrip() {
  drag = false
  offset.value = 0
}
</script>
<template>
  <Popup
    :show="open"
    position="bottom"
    round
    :z-index="100"
    :duration="reduced.matches ? 0 : 0.28"
    :close-on-popstate="false"
    class="sheet-popup"
    @click-overlay="close"
  >
    <div
      ref="sheet" class="sheet column"
      :class="{ tall }"
      :style="{ transform: 'translateY(' + offset + 'px)', transition: offset ? 'none' : undefined }"
      @touchstart.passive="down"
      @touchmove="move"
      @touchend="end"
      @touchcancel="offset = 0"
    >
      <div
        class="grip"
        @pointerdown="gripDown"
        @pointermove="gripMove"
        @pointerup="gripUp"
        @pointercancel="cancelGrip"
      />
      <div class="body" ref="scroll"><slot /></div>
      <div class="foot" v-if="$slots.footer"><slot name="footer" /></div></div
  ></Popup>
</template>
<style>
.van-popup.sheet-popup {
  width: var(--sheet-width);
  max-height: none;
  inset-inline: 0;
  margin: auto;
  bottom: calc(100% - var(--viewport) - var(--offset));
  background: transparent;
  overflow: visible;
}
.sheet {
  max-height: calc(var(--viewport) * 0.85);
  background: var(--c-surface);
  border-radius: var(--r-lg) var(--r-lg) 0 0;
  box-shadow: var(--shadow-sheet);
  transition: transform var(--dur-base);
}
.sheet.tall {
  height: calc(var(--viewport) * 0.8);
}
.sheet .grip {
  cursor: grab;
  position: relative;
  height: var(--sp-1);
  width: 36px;
  background: var(--line-strong);
  margin: var(--sp-2) auto var(--sp-4);
  border-radius: var(--r-pill);
  flex: none;
}
.sheet .grip:before {
  content: '';
  position: absolute;
  inset: -8px -80px -14px;
}
.sheet .body {
  overflow-y: auto;
  min-height: 0;
  padding: 0 var(--page-x) var(--sp-4);
  overscroll-behavior: contain;
}
.sheet.tall .body {
  flex: 1;
}
</style>
