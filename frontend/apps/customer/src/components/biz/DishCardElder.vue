<script setup lang="ts">
import XButton from '../base/XButton.vue'
import XPrice from '../base/XPrice.vue'
import XImage from '../base/XImage.vue'

import { computed } from 'vue'
import { Minus, Plus } from 'lucide-vue-next'
import { defaults, specText, type Dish } from '@xiangkou/shared'
import { showSheet } from '../../router'
import { useShop } from '../../store'
import { tr } from '../../feedback'
const props = defineProps<{ dish: Dish }>()
const s = useShop(),
  count = computed(() => s.qty(props.dish.id)),
  current = computed(() => s.rows(props.dish.id).at(-1)),
  hasChoices = computed(() => props.dish.specs.some((g) => g.options.length > 1)),
  spicyLabel = computed(() => (props.dish.spicy === '可选' ? '辣度可选' : props.dish.spicy))
</script>
<template>
  <article class="card">
    <div class="hero">
      <XImage :src="dish.image" :name="dish.name" large :sold-out="dish.soldOut" /><span
        v-if="count"
        class="badge"
        >{{ tr('elder.addedBadge', { n: count }) }}</span
      >
    </div>
    <div class="info stack compact">
      <div class="between">
        <h2 class="big">{{ dish.name }}</h2>
        <XPrice size="xl" :fen="current?.price ?? dish.price" />
      </div>
      <p class="ellipsis muted">{{ dish.elderDescription }}</p>
      <div class="chips"><span v-if="!dish.soldOut && dish.stock != null && dish.stock > 0 && dish.stock <= 5" class="tag">余 {{ dish.stock }} 份</span>
        <small v-if="dish.spicy && dish.spicy !== '—'">{{ spicyLabel }}</small
        ><small v-for="v in dish.allergens" :key="v">含{{ v }}</small>
      </div>
      <template v-if="s.shop.open">
        <XButton v-if="dish.soldOut" disabled block>{{ tr('elder.soldOut') }}</XButton>
        <div v-else-if="count" class="quantity">
          <button :aria-label="tr('ui.minus', { name: dish.name })" @click="s.adjust(dish, -1)">
            <Minus /></button
          ><span>{{ tr('elder.qty', { n: count }) }}</span
          ><button :aria-label="tr('ui.add', { name: dish.name })" @click="s.adjust(dish, 1)">
            <Plus />
          </button>
        </div>
        <XButton v-else block @click="s.adjust(dish, 1)">{{ tr('elder.add') }}</XButton>
        <button
          v-if="hasChoices && !dish.soldOut"
          class="small muted"
          @click="showSheet('dish', dish.id)"
        >
          {{ tr('elder.changeSpec', { spec: specText(current?.specKey ?? defaults(dish)) }) }}
        </button>
      </template>
    </div>
  </article>
</template>
<style scoped>
.card {
  flex: none;
}
.hero {
  position: relative;
}
.hero .picture {
  border-radius: 0;
}
.badge {
  position: absolute;
  top: var(--sp-3);
  left: var(--sp-3);
  padding: 0 var(--sp-3);
  background: var(--ink);
  color: var(--paper);
  line-height: 32px;
  border-radius: var(--r-pill);
  font-size: var(--medium);
}
.info {
  padding: var(--sp-4);
}
.quantity {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  border: 1px solid var(--ink);
  border-radius: var(--r-pill);
  text-align: center;
  align-items: center;
}
.chips small {
  border: var(--hairline);
  padding-inline: var(--sp-3);
  border-radius: var(--r-pill);
}
.chips:empty {
  display: none;
}
</style>
