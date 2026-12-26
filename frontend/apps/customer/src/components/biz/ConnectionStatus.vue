<script setup lang="ts">
import XNoticeBar from '../base/XNoticeBar.vue'

import { watch, ref } from 'vue'
import { useShop } from '../../store'
import { tr } from '../../feedback'
const s = useShop(),
  state = ref<'ok' | 'offline'>()
let timer = 0
watch(
  () => s.online,
  (online, old) => {
    clearTimeout(timer)
    if (!online) timer = window.setTimeout(() => (state.value = 'offline'), 3000)
    else if (old === false) {
      state.value = 'ok'
      timer = window.setTimeout(() => (state.value = undefined), 1500)
    }
  },
  { immediate: true },
)
</script>
<template>
  <XNoticeBar v-if="state" :type="state">{{
    tr(state === 'ok' ? 'common.online' : 'common.offline')
  }}</XNoticeBar>
</template>
