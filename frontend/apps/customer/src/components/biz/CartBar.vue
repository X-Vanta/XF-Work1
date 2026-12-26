<script setup lang="ts">
import XButton from '../base/XButton.vue'
import XPrice from '../base/XPrice.vue'

import { ShoppingBag } from 'lucide-vue-next'
import { showSheet } from '../../router'
import { useShop } from '../../store'
import { tr } from '../../feedback'
defineProps<{ compact?: boolean }>()
const s = useShop()
</script>
<template>
  <div v-if="!compact || s.count" class="bar" :class="{ compact }">
    <button class="sold block" v-if="s.unavailable.length" @click="showSheet('cart')">
      {{ tr('menu.cartSoldOutBar', { n: s.unavailable.length }) }}
    </button>
    <div class="bag between" :class="{ empty: !s.count }">
      <button class="left row grow" @click="showSheet('cart')">
        <span class="icon"
          ><ShoppingBag /><span v-if="s.count" :key="s.count" class="badge num">{{ s.count }}</span></span
        >
        <span v-if="!s.shop.open">{{ tr('menu.cartClosed') }}</span><XPrice
          v-else-if="s.count"
          :fen="s.total"
          size="lg"
        /><span v-else>{{ tr('menu.cartEmpty') }}</span>
      </button>
      <XButton
        v-if="s.count"
        :disabled="!s.shop.open || s.unavailable.length === s.cart.length"
        @click="showSheet('cart')"
        >{{ tr('menu.cartGo') }}</XButton
      >
    </div>
  </div>
</template>
<style scoped>
.bar {
  position: absolute;
  bottom: var(--safe);
  inset-inline: var(--sp-3);
  z-index: var(--z-cartbar);
}
.bar.compact {
  position: static;
  margin: var(--sp-2) var(--sp-3);
}
.bag {
  background: var(--ink);
  color: var(--paper);
  border-radius: var(--r-pill);
  height: 56px;
  padding: 6px;
  box-shadow: var(--shadow-float);
  --price-ink: var(--paper);
}
.compact .bag {
  height: 48px;
  padding: 2px;
}
.empty {
  background: var(--paper-sunken);
  color: var(--ink-2);
  box-shadow: none;
}
.icon {
  position: relative;
}
.icon svg.lucide {
  width: 24px;
  height: 24px;
}
.empty .icon {
  color: var(--ink-3);
}
.left {
  padding-left: var(--sp-2);
  gap: var(--sp-4);
}
.badge {
  position: absolute;
  top: 0;
  right: 0;
  border-radius: var(--r-pill);
  min-width: 16px;
  height: 16px;
  color: var(--ink);
  background: var(--paper);
  font-size: var(--tiny);
  animation: bounce 240ms;
}
.sold {
  background: var(--cinnabar-soft);
  color: var(--c-primary);
  border-radius: var(--r-md);
  font-size: var(--small);
}
@keyframes bounce {
  0% {
    transform: translateY(5px);
  }
  50% {
    transform: scale(1.25);
  }
}
</style>
