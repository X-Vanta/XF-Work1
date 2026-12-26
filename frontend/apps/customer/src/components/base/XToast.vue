<script setup lang="ts">
import { Check } from 'lucide-vue-next'
import { toastState as state, tr } from '../../feedback'
function undo() {
  const action = state.value?.undo
  state.value = undefined
  action?.()
}
</script>
<template>
  <Transition name="fade"
    ><div v-if="state" class="toast row" role="status">
      <Check v-if="state.ok" />{{ state.text
      }}<button class="under" v-if="state.undo" @click="undo">
        {{ tr('common.undo') }}
      </button>
    </div></Transition
  >
</template>
<style scoped>
.toast {
  position: fixed;
  bottom: var(--toast-bottom);
  z-index: var(--z-toast);
  inset-inline: 0;
  margin: auto;
  width: max-content;
  max-width: 90%;
  color: var(--paper);
  background: var(--van-toast-background);
  padding: 10px var(--sp-4);
  border-radius: var(--sp-3);
  font-size: var(--medium);
}
svg.lucide {
  color: var(--jade-on-dark);
  width: 16px;
}
</style>
