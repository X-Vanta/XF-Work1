<script setup lang="ts">
import { onMounted, onUnmounted, useId } from 'vue'
import { dialog } from '../../feedback'
const heading = useId()
function escape(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !dialog.value) return
  event.stopImmediatePropagation()
  dialog.value.answer(false)
}
onMounted(() => window.addEventListener('keydown', escape, true))
onUnmounted(() => window.removeEventListener('keydown', escape, true))
</script>
<template>
  <Transition name="fade"
    ><div v-if="dialog" class="full center mask">
      <section role="alertdialog" :aria-labelledby="heading" aria-modal="true" class="card tc">
        <div class="pad stack">
          <h2 :id="heading">{{ dialog.text }}</h2>
          <p v-if="dialog.sub">{{ dialog.sub }}</p>
        </div>
        <div class="row">
          <button class="grow muted" v-if="dialog.cancel" @click="dialog.answer(false)">
            {{ dialog.cancel }}</button
          ><button class="danger grow" @click="dialog.answer(true)">{{ dialog.confirm }}</button>
        </div>
      </section>
    </div></Transition
  >
</template>
<style scoped>
.mask {
  background: var(--mask);
  z-index: var(--z-dialog);
}
section {
  width: min(320px, 100vw - 48px);
}
.elder section {
  width: calc(100% - 32px);
}
.row {
  border-top: var(--hairline);
  gap: 0;
}
.row button + button {
  border-left: var(--hairline);
}
.pad {
  padding: var(--sp-6);
}
</style>
