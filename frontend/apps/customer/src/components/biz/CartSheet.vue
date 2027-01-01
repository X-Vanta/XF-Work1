<script setup lang="ts">
import XButton from '../base/XButton.vue'
import XPrice from '../base/XPrice.vue'
import XStepper from '../base/XStepper.vue'
import XSheet from '../base/XSheet.vue'
import XEmpty from '../base/XEmpty.vue'
import XImage from '../base/XImage.vue'

import { ShoppingBag, ChevronRight } from 'lucide-vue-next'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { lineKey, detail, yuan, type CartItem } from '@xiangkou/shared'
import { tr, toast, ask } from '../../feedback'
import { router, hideSheet } from '../../router'
import { useShop } from '../../store'
const s = useShop(),
  list = ref<HTMLElement>(),
  expanded = ref('')
const notesText = computed(() => {
  const seen = new Set<string>()
  for (const i of s.cart) for (const part of (i.remark ?? '').split('，')) {
    const word = part.trim()
    if (word && word.length <= 8) seen.add(word)
  }
  return seen.size ? tr('cart.notes', { notes: [...seen].join('、') }) : ''
})
function change(item: CartItem, n: number) {
  if (!n) {
    const backup = { ...item }
    toast(tr('cart.removed', { name: item.name }), false, () => s.modify(backup, backup.qty))
  }
  s.modify(item, n - item.qty)
}
async function clear() {
  if (await ask(tr('cart.clearConfirm'), tr('cart.clearOk'))) s.cart = []
}
function checkout() {
  if (!s.online) {
    toast(tr('cart.offline'))
    return
  }
  void router.replace('/checkout')
}
onMounted(() => list.value?.querySelector('.sold')?.scrollIntoView({ block: 'center' }))
onUnmounted(() => (s.old = {}))
</script>
<template>
  <XSheet query="cart">
    <div class="between hair">
      <h2>{{ tr('cart.title', { n: s.cart.length }) }}</h2>
      <button v-if="s.cart.length" class="muted" @click="clear">{{ tr('cart.clear') }}</button>
    </div>
    <p v-if="notesText" class="notes small muted">{{ notesText }}</p>
    <div v-if="s.cart.length" ref="list">
      <TransitionGroup name="remove"
        ><article v-for="i in s.cart" :key="lineKey(i)" class="row hair" :class="{ sold: s.invalid(i) }">
          <XImage
            :src="s.dish(i.dishId)?.thumbnail || s.dish(i.dishId)?.image"
            :name="i.name"
            :sold-out="s.invalid(i)"
          />
          <div class="grow">
            <button class="block info" @click="expanded = expanded === lineKey(i) ? '' : lineKey(i)">
              <h3>{{ i.name }}</h3>
              <div class="muted caption" :class="{ ellipsis: expanded !== lineKey(i) }">{{ detail(i) }}</div>
            </button>
            <div class="line">
              <XPrice :fen="i.price * i.qty" />
              <button v-if="s.invalid(i)" @click="change(i, 0)">{{ tr('cart.remove') }}</button>
              <XStepper v-else :name="i.name" :model-value="i.qty" @update:model-value="change(i, $event)" />
            </div>
            <small class="danger" v-if="s.invalid(i)">{{ tr('cart.rowSoldOut') }}</small>
            <small v-else-if="s.old[lineKey(i)] !== undefined">{{
              tr('cart.priceChanged', { old: yuan(s.old[lineKey(i)]), new: yuan(i.price) })
            }}</small>
          </div>
        </article></TransitionGroup
      >
      <div class="between fee" v-if="s.fee">{{ tr('cart.packFee') }}<XPrice :fen="s.fee" /></div>
      <button class="small muted" @click="router.replace('/ai')">
        {{ tr('cart.askMore') }} <ChevronRight />
      </button>
    </div>
    <XEmpty
      v-else
      :icon="ShoppingBag"
      :title="tr('cart.empty')"
      :sub="tr('cart.emptySub')"
      :action="tr('cart.emptyBtn')"
      @action="hideSheet('cart')"
    />
    <template #footer v-if="s.cart.length"
      ><div class="between">
        <h2>{{ tr('ui.summary') }} <XPrice size="lg" :fen="s.total + s.fee" /></h2>
        <XButton :disabled="!!s.unavailable.length || !s.shop.open" @click="checkout">{{
          tr('cart.checkout')
        }}</XButton>
      </div>
      <small v-if="s.unavailable.length || !s.shop.open" class="danger">{{
        tr(s.shop.open ? 'cart.needRemove' : 'menu.cartClosed')
      }}</small></template
    >
  </XSheet>
</template>
<style scoped>
.notes {
  padding-block: var(--sp-2);
}
article,
.fee {
  padding: var(--sp-3) 0;
}
article {
  align-items: flex-start;
  max-height: 320px;
  overflow: hidden;
}
.picture {
  width: 48px;
  border-radius: var(--r-xs);
}
.info {
  text-align: left;
}
.sold {
  color: var(--ink-3);
  --price-ink: var(--ink-3);
}
.remove-leave-active {
  transition: all var(--dur-base);
}
.remove-leave-to {
  max-height: 0;
  opacity: 0;
  padding: 0;
}
</style>
