<script setup lang="ts">
import { ref, computed } from 'vue'
import { Plus, X } from 'lucide-vue-next'
import { useShop } from '../../store'
import { tr } from '../../feedback'
import { pairingsFor, needsSpec } from '../../pairing'
import { quote } from '@xiangkou/shared'
import { showSheet } from '../../router'
import XPrice from '../base/XPrice.vue'
const s = useShop(),
  dismissed = ref(sessionStorage.getItem('pairDismissed') === '1')
const items = computed(() => pairingsFor(s.cart, s.dishes, s.groups, 2))
function dismiss() {
  dismissed.value = true
  sessionStorage.setItem('pairDismissed', '1')
}
function add(dishId: number) {
  const dish = s.dish(dishId)
  if (!dish) return
  if (needsSpec(dish)) {
    showSheet('dish', dishId)
    return
  }
  const line = quote(dish, undefined, 1)
  if (line) s.modify(line, 1)
}
</script>
<template>
  <div v-if="s.count && items.length && !dismissed && s.shop.open" class="pair between">
    <div class="row pair-items grow">
      <span class="pair-title">{{ tr('pair.title') }}</span>
      <button v-for="d in items" :key="d.id" class="pair-item" @click="add(d.id)">
        <span class="ellipsis">{{ d.name }}</span>
        <XPrice :fen="d.price" size="sm" />
        <Plus class="pair-plus" />
      </button>
    </div>
    <button class="pair-close icon" :aria-label="tr('pair.dismiss')" @click="dismiss"><X /></button>
  </div>
</template>
<style scoped>
.pair {
  margin: 0 var(--sp-3) var(--sp-2);
  padding: var(--sp-1) var(--sp-2) var(--sp-1) var(--sp-3);
  border: var(--hairline);
  border-radius: var(--r-md);
  background: var(--c-surface);
  box-shadow: var(--shadow-float);
  gap: var(--sp-2);
}
.pair-title {
  font-size: var(--tiny);
  color: var(--ink-2);
  white-space: nowrap;
  flex: none;
}
.pair-items {
  gap: var(--sp-2);
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
}
.pair-items::-webkit-scrollbar {
  display: none;
}
.pair-item {
  display: inline-flex;
  align-items: center;
  gap: var(--sp-1);
  min-height: 34px;
  padding: 0 var(--sp-2) 0 var(--sp-3);
  border-radius: var(--r-pill);
  border: var(--hairline);
  background: var(--paper);
  font-size: var(--small);
  white-space: nowrap;
  flex: none;
}
.pair-plus {
  width: 14px;
  height: 14px;
  color: var(--cinnabar);
}
.pair-close {
  min-width: 32px;
  min-height: 32px;
  color: var(--ink-3);
  flex: none;
}
.pair-close svg.lucide {
  width: 14px;
  height: 14px;
}
</style>
