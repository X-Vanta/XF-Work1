<script setup lang="ts">
import XButton from '../base/XButton.vue'
import XChip from '../base/XChip.vue'
import XSheet from '../base/XSheet.vue'
import ModeSwitch from './ModeSwitch.vue'

import { ref } from 'vue'
import { useRoute } from 'vue-router'
import { router } from '../../router'
import { tr, ask, elder } from '../../feedback'
import { useShop } from '../../store'
const route = useRoute(),
  s = useShop(),
  welcome = route.path === '/'
const type = ref(welcome ? ('dine_in' as const) : s.dineType),
  id = ref(s.table === 'takeaway' ? '' : s.table)
async function choose() {
  if (
    !welcome &&
    type.value === 'dine_in' &&
    id.value !== s.table &&
    !(await ask(tr('menu.switchTable', { table: id.value })))
  )
    return
  s.select(id.value, type.value, !welcome)
  if (welcome && route.query.table === 'elder') s.mode(true)
  void router.replace(welcome ? s.menuPath : route.path)
}
</script>
<template>
  <XSheet query="table"
    ><div class="stack">
      <h1>{{ tr(welcome ? 'welcome.pickTable' : 'ui.switch') }}</h1>
      <div class="row" v-if="!welcome">
        <XChip :selected="type === 'dine_in'" @click="type = 'dine_in'">{{ tr('welcome.dineIn') }}</XChip
        ><XChip :selected="type === 'takeaway'" @click="type = 'takeaway'">{{
          tr('welcome.takeaway')
        }}</XChip>
      </div>
      <div class="tables" v-if="type === 'dine_in'">
        <button
          class="serif"
          v-for="v in s.menu.tables.filter((t) => t.enabled)"
          :key="v.id"
          :aria-pressed="id === v.id"
          @click="id = v.id"
        >
          {{ v.id }}
        </button>
      </div>
      <div class="between" v-if="!welcome">
        <button @click="router.replace('/orders')">{{ tr('menu.myOrders') }}</button
        ><ModeSwitch v-if="!elder" />
      </div>
    </div>
    <template #footer
      ><XButton block size="lg" :disabled="type === 'dine_in' && !id" @click="choose">{{
        tr(type === 'dine_in' ? 'welcome.pickTableBtn' : 'common.confirm')
      }}</XButton></template
    ></XSheet
  >
</template>
<style scoped>
.tables {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: var(--sp-2);
}
.elder .tables { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.elder .tables button { min-height: max(68px, var(--hit)); }
.tables button {
  border: var(--border);
  border-radius: var(--r-pill);
  min-height: max(48px, var(--hit));
  font-size: var(--fs-h2);
}
.tables button[aria-pressed='true'] {
  background: var(--ink);
  color: var(--paper);
}
</style>
