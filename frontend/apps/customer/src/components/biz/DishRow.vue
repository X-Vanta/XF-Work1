<script setup lang="ts">
import XPrice from '../base/XPrice.vue'
import XStepper from '../base/XStepper.vue'
import XImage from '../base/XImage.vue'

import { computed } from 'vue'
import type { Dish } from '@xiangkou/shared'
import { useShop } from '../../store'
import { showSheet } from '../../router'
import { checkDishPrefs } from '../../prefs'
const props = defineProps<{ dish: Dish; keyword?: string }>()
const s = useShop()
const qty = computed(() => s.qty(props.dish.id))
const prefNote = computed(() => checkDishPrefs(props.dish, s.prefs).note)
const open = () => showSheet('dish', props.dish.id)
const parts = computed(() => (props.keyword ? props.dish.name.split(props.keyword) : [props.dish.name]))
const hint = computed(() =>
  props.dish.specs
    .map((group) =>
      group.options.map((o) => o.name + (o.extraFen ? ' +¥' + o.extraFen / 100 : '')).join(' / '),
    )
    .join(' · '),
)
</script>
<template>
  <article class="dish" :class="{ sold: dish.soldOut }">
    <button class="pic" :aria-label="dish.name" @click="open">
      <XImage class="block" :name="dish.name" :src="dish.thumbnail || dish.image" :sold-out="dish.soldOut" />
    </button>
    <div class="grow hair">
      <button class="info block" @click="open">
        <h2>
          <template v-for="(part, i) in parts" :key="i"
            ><b v-if="i">{{ keyword }}</b
            >{{ part }}</template
          >
          <span v-if="dish.tags[0]" class="tag">{{ dish.tags[0] }}</span>
          <span v-if="!dish.soldOut && dish.stock != null && dish.stock > 0 && dish.stock <= 5" class="tag">余 {{ dish.stock }} 份</span>
          <span v-if="prefNote" class="tag picked">{{ prefNote }}</span>
          <span v-if="qty" class="tag picked">已点 {{ qty }}</span>
        </h2>
        <div class="small muted ellipsis">{{ dish.description }}</div>
        <div v-if="hint" class="caption muted ellipsis">{{ hint }}</div>
      </button>
      <div class="line">
        <XPrice :fen="dish.price" /><XStepper
          v-if="s.shop.open"
          :name="dish.name"
          :model-value="qty"
          :spec="dish.specs.some(group => group.options.length > 1)"
          :sold-out="dish.soldOut"
          @spec="open"
          @update:model-value="s.adjust(dish, $event - qty)"
        />
      </div>
    </div>
  </article>
</template>
<style scoped>
.dish {
  display: flex;
  align-items: flex-start;
  gap: var(--sp-3);
  padding-inline: var(--sp-3);
}
.pic {
  width: var(--thumb);
  margin-top: var(--gutter);
  flex: none;
}
.info {
  display: block;
  text-align: left;
}
.grow {
  padding: var(--gutter) 0 var(--sp-1);
}
h2 {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  margin-bottom: var(--sp-1);
}
b {
  font-weight: 800;
}
.tag.picked {
  color: var(--jade);
  background: var(--jade-soft);
}
.sold {
  color: var(--ink-3);
  --price-ink: var(--ink-3);
}
.line {
  min-height: var(--hit);
}
@media (max-width: 359px) {
  .dish {
    gap: var(--sp-2);
    padding-inline: var(--sp-2);
  }
}
</style>
