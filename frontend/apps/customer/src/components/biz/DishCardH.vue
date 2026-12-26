<script setup lang="ts">
import XPrice from '../base/XPrice.vue'
import XStepper from '../base/XStepper.vue'
import XImage from '../base/XImage.vue'

import { useShop } from '../../store'
import { showSheet } from '../../router'
import type { Dish } from '@xiangkou/shared'
defineProps<{ dish: Dish; reason?: string; qty?: number; mini?: boolean }>()
const s = useShop()
</script>
<template>
  <article class="card" :class="{ mini }">
    <button class="block" @click="showSheet('dish', dish.id)">
      <XImage :src="dish.thumbnail || dish.image" :name="dish.name" :sold-out="dish.soldOut" />
      <div class="serif ellipsis">
        {{ dish.name }} <span v-if="qty && qty > 1">×{{ qty }}</span>
      </div>
    </button>
    <div class="bottom">
      <small v-if="reason" class="ellipsis">{{ reason }}</small>
      <div class="line">
        <XPrice size="sm" :fen="dish.price" /><XStepper
          v-if="!mini && s.shop.open"
          :name="dish.name"
          :sold-out="dish.soldOut"
          :model-value="s.qty(dish.id)"
          @update:model-value="s.adjust(dish, $event - s.qty(dish.id))"
        />
      </div>
    </div>
  </article>
</template>
<style scoped>
.card {
  width: 148px;
}
.mini {
  width: 120px;
}
.bottom,
.serif {
  padding: 0 10px var(--sp-2);
  text-align: left;
}
.serif {
  padding: 10px 10px 0;
}
.picture {
  border-radius: 0;
}
small {
  display: block;
}
</style>
