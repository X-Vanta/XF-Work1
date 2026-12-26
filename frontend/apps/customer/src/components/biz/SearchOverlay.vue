<script setup lang="ts">
import XChip from '../base/XChip.vue'
import XEmpty from '../base/XEmpty.vue'
import DishRow from './DishRow.vue'
import SearchBar from './SearchBar.vue'
import AiEntryBanner from './AiEntryBanner.vue'

import { computed, ref, watch, onUnmounted, onMounted } from 'vue'
import { Search } from 'lucide-vue-next'
import { matches, isQuestion, bus } from '@xiangkou/shared'
import { router, hideSheet } from '../../router'
import { tr } from '../../feedback'
import { useShop } from '../../store'
const s = useShop(),
  input = ref(''),
  q = ref(''),
  sales = ref<Record<number, number>>({})
let timer = 0
watch(input, (v) => {
  clearTimeout(timer)
  timer = window.setTimeout(() => (q.value = v.trim()), 150)
})
onUnmounted(() => clearTimeout(timer))
const items = computed(() => s.dishes.filter((d) => matches(d, q.value)))
const hot = computed(() =>
  s.dishes
    .filter((d) => !d.soldOut)
    .sort((a, b) => (sales.value[b.id] || 0) - (sales.value[a.id] || 0))
    .slice(0, 6),
)
onMounted(async () => {
  sales.value = await bus.getHotDishes().catch(() => ({}))
})
function askAi() {
  if (input.value.trim()) void router.replace({ path: '/ai', query: { q: input.value.trim() } })
}
</script>
<template>
  <section class="full">
    <div class="row pad">
      <SearchBar active v-model="input" @enter="!s.dishes.some((d) => matches(d, input)) && askAi()" /><button
        @click="hideSheet('search')"
      >
        {{ tr('search.cancel') }}
      </button>
    </div>
    <div v-if="!q" class="stack pad">
      <h3 class="muted">{{ tr('search.hot') }}</h3>
      <div class="chips">
        <XChip v-for="d in hot" :key="d.id" @click="input = d.name">{{ d.name }}</XChip>
      </div>
    </div>
    <div v-else class="scroll px">
      <AiEntryBanner v-if="isQuestion(q)" :q="q" />
      <DishRow v-for="dish in items" :key="dish.id" :dish="dish" :keyword="q" />
      <XEmpty
        v-if="!items.length"
        :icon="Search"
        :title="tr('search.none', { q })"
        :sub="tr('search.noneSub')"
        :action="tr('search.askAi', { q })"
        @action="askAi"
      />
    </div>
  </section>
</template>
