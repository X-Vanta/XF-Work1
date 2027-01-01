<script setup lang="ts">
import { useShop } from '../../store'
import { tr } from '../../feedback'
defineProps<{ active: number }>()
defineEmits<{ pick: [id: number] }>()
const s = useShop()
const count = (id: number) =>
  s.cart.filter((i) => s.dish(i.dishId)?.categoryId === id).reduce((a, i) => a + i.qty, 0)
</script>
<template>
  <aside role="tablist">
    <button
      role="tab"
      v-for="c in s.groups"
      :key="c.id"
      :aria-selected="c.id === active"
      @click="$emit('pick', c.id)"
    >
      {{ c.name }}<span v-if="count(c.id)">{{ count(c.id) }}</span
      ><small v-if="!s.dishes.some((d) => d.categoryId === c.id && !d.soldOut)">{{
        tr('menu.catSoldOut')
      }}</small>
    </button>
  </aside>
</template>
<style scoped>
aside {
  width: var(--rail);
  flex: none;
  border-right: var(--hairline);
  position: sticky;
  top: 0;
  align-self: flex-start;
  max-height: 100%;
  overflow: auto;
}
button {
  height: 56px;
  width: 100%;
  font-size: var(--medium);
  font-family: var(--font-serif);
  letter-spacing: 0.04em;
  color: var(--ink-2);
  position: relative;
}
button[aria-selected='true'] {
  color: var(--ink);
  font-weight: 600;
}
button[aria-selected='true']:before {
  content: '';
  position: absolute;
  left: 0;
  top: 20px;
  background: var(--cinnabar);
  width: 3px;
  height: 18px;
  border-radius: 2px;
}
span {
  position: absolute;
  top: 4px;
  right: 6px;
  min-width: 14px;
  line-height: 14px;
  background: var(--ink);
  color: var(--paper);
  font-size: var(--tiny);
  border-radius: var(--r-pill);
}
small {
  display: block;
}
</style>
