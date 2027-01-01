<script setup lang="ts">
import XButton from '../base/XButton.vue'
import XPrice from '../base/XPrice.vue'
import { computed, ref, watch } from 'vue'

import { ShoppingBag } from 'lucide-vue-next'
import { showSheet } from '../../router'
import { useShop } from '../../store'
import { tr, etaMinutes } from '../../feedback'
import { bagBump } from '../../fly'
import PairBar from './PairBar.vue'
defineProps<{ compact?: boolean }>()
const s = useShop()
const eta = computed(() => etaMinutes(s.pulse))
const popping = ref(false)
let popTimer = 0
watch(bagBump, () => {
  popping.value = false
  clearTimeout(popTimer)
  requestAnimationFrame(() => {
    popping.value = true
    popTimer = window.setTimeout(() => (popping.value = false), 280)
  })
})
</script>
<template>
  <div v-if="!compact || s.count" class="cart-dock" :class="{ compact }">
    <PairBar v-if="!compact" />
    <div v-if="!compact || s.unavailable.length" class="bar" :class="{ compact }">
      <button class="sold block" v-if="s.unavailable.length" @click="showSheet('cart')">
        {{ tr('menu.cartSoldOutBar', { n: s.unavailable.length }) }}
      </button>
      <div class="bag between" :class="{ empty: !s.count }">
        <button class="left row grow" @click="showSheet('cart')">
          <span class="icon" :class="{ pop: popping }" data-cart-bag
            ><ShoppingBag /><span v-if="s.count" :key="s.count" class="badge num">{{ s.count }}</span><span v-if="s.count" class="steam-thin steam" aria-hidden="true"></span></span
          >
          <span class="left-text" v-if="!s.shop.open">{{ tr('menu.cartClosed') }}</span>
          <template v-else-if="s.count">
            <span class="left-text">
              <XPrice :fen="s.total" size="lg" :animate="false" class="cart-total" />
              <small class="cart-sub">共 {{ s.count }} 份<template v-if="eta"> · {{ tr('pulse.eta', { m: eta }) }}</template></small>
            </span>
          </template>
          <span v-else>{{ tr('menu.cartEmpty') }}</span>
        </button>
        <XButton
          v-if="s.count"
          :disabled="!s.shop.open || s.unavailable.length === s.cart.length"
          @click="showSheet('cart')"
          >{{ tr('menu.cartGo') }}</XButton
        >
      </div>
    </div>
  </div>
</template>
<style scoped>
.cart-dock:not(.compact) {
  background: var(--paper);
  padding-top: var(--sp-2);
}
.bar {
  position: static;
  padding-bottom: var(--safe);
}
.bar:not(.compact) {
  background: var(--paper);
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
.bar:not(.compact) .bag {
  margin-inline: var(--sp-3);
}
.compact .bag {
  height: 48px;
  padding: 2px;
}
.bar:not(.compact) .sold {
  display: block;
  margin: 0 var(--sp-3) var(--sp-2);
  width: calc(100% - var(--sp-6));
  min-height: var(--hit);
  padding: var(--sp-2) var(--sp-3);
  font-size: var(--small);
  text-align: center;
  background: var(--cinnabar-soft);
  color: var(--c-primary);
  border-radius: var(--r-md);
}
.bar.compact .sold {
  margin: 0 var(--sp-3) var(--sp-2);
  width: calc(100% - var(--sp-6));
}
.empty {
  background: var(--paper-sunken);
  color: var(--ink-2);
  box-shadow: none;
}
.icon {
  position: relative;
}
.icon.pop {
  animation: bag-pop 280ms var(--ease-out);
}
.icon .steam-thin {
  position: absolute;
  top: -7px;
  left: 50%;
  transform: translateX(-50%);
  pointer-events: none;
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
  gap: var(--sp-3);
}
.left-text {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0;
  color: var(--paper-raised);
  line-height: 1.2;
  white-space: nowrap;
}
.cart-sub {
  font-size: var(--tiny);
  color: color-mix(in srgb, var(--paper) 72%, transparent);
  line-height: 1.2;
}
.cart-total {
  line-height: 1.15;
  box-shadow: none;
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
  min-height: var(--hit);
  padding: var(--sp-2) var(--sp-3);
}
@keyframes bag-pop {
  0% {
    transform: scale(1) rotate(0deg);
  }
  38% {
    transform: scale(1.2) rotate(-7deg);
  }
  72% {
    transform: scale(0.94) rotate(3deg);
  }
  100% {
    transform: scale(1) rotate(0deg);
  }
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
