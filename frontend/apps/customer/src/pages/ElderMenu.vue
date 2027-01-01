<script setup lang="ts">
import XButton from '../components/base/XButton.vue'
import XPrice from '../components/base/XPrice.vue'
import XSkeleton from '../components/base/XSkeleton.vue'
import XEmpty from '../components/base/XEmpty.vue'
import XNoticeBar from '../components/base/XNoticeBar.vue'
import XNavBar from '../components/base/XNavBar.vue'
import DishCardElder from '../components/biz/DishCardElder.vue'
import VoiceButton from '../components/biz/VoiceButton.vue'
import ModeSwitch from '../components/biz/ModeSwitch.vue'

import { computed, ref, watch } from 'vue'
import { WifiOff, Soup } from 'lucide-vue-next'
import { useShop } from '../store'
import { tr, pulseText } from '../feedback'
import { router } from '../router'
const s = useShop(),
  active = ref(1),
  list = ref<HTMLElement>()
const groups = computed(() =>
  s.groups.length <= 4 ? s.groups : [...s.groups.slice(0, 3), { id: -1, name: tr('ui.more') }],
)
watch(
  groups,
  (v) => {
    if (!v.some((c) => c.id === active.value)) active.value = v[0]?.id
  },
  { immediate: true },
)
const rows = computed(() =>
  s.dishes
    .filter((d) =>
      active.value === -1
        ? s.groups.slice(3).some((g) => g.id === d.categoryId)
        : d.categoryId === active.value,
    )
    .sort(
      (a, b) =>
        Number(a.soldOut) - Number(b.soldOut) || Number(!a.image) - Number(!b.image) || a.sort - b.sort,
    ),
)
function select(id: number) {
  active.value = id
  if (list.value) list.value.scrollTop = 0
}
</script>
<template>
  <section class="page elder-menu">
    <XNavBar home
      ><h2>{{ s.shop.name }} · {{ s.label }}</h2>
      <template #right><ModeSwitch /></template
    ></XNavBar>
    <XNoticeBar v-if="!s.shop.open" type="warn">{{ tr('elder.closed') }}</XNoticeBar>
    <button
      v-else-if="s.activeOrders.length"
      class="active-ticket between"
      @click="router.push('/order/' + s.activeOrders[0].orderNo)"
    >
      <span>正在做的单：{{ s.activeOrders[0].pickupNo }} 号</span>
      <span class="active-go">点这里看进度</span>
    </button>
    <nav role="tablist" class="row">
      <button
        v-for="c in groups"
        :key="c.id"
        class="serif grow"
        role="tab"
        :aria-selected="active === c.id"
        @click="select(c.id)"
      >
        {{ c.name }}
      </button>
    </nav>
    <XSkeleton v-if="s.loading" @retry="s.refresh()" />
    <XEmpty
      v-else-if="s.error"
      :icon="WifiOff"
      :title="tr('menu.loadFail')"
      :action="tr('menu.reload')"
      @action="s.refresh()"
    />
    <div v-else class="scroll stack" ref="list">
      <XEmpty v-if="!rows.length" :icon="Soup" :title="tr('menu.empty')" :sub="tr('menu.emptySub')" />
      <DishCardElder v-for="d in rows" :key="d.id" :dish="d" />
    </div>
    <div class="dock stack compact" v-if="s.shop.open">
      <XNoticeBar v-if="s.removed" type="warn">{{ s.removed }}</XNoticeBar>
      <p v-if="pulseText(s.pulse)" class="kitchen-line">{{ pulseText(s.pulse) }}</p>
      <div class="bill between">
        <template v-if="s.count"
          ><div>{{ tr('ui.elderCart', { n: s.cart.length }) }} <XPrice :fen="s.total" size="xl" /></div>
          <XButton @click="router.push('/elder/confirm')">{{ tr('elder.cartGo') }}</XButton></template
        ><template v-else>{{ tr('elder.cartEmpty') }}</template>
      </div>
      <VoiceButton />
    </div>
  </section>
</template>
<style scoped>
.elder-menu {
  position: relative;
}
h2 {
  font-size: var(--fs-body-l);
}
.active-ticket {
  margin: var(--sp-2) var(--sp-4) 0;
  padding: var(--sp-3) var(--sp-4);
  border-radius: var(--r-md);
  background: var(--cinnabar-soft);
  border: 1px solid var(--cinnabar);
  color: var(--cinnabar);
  font-size: var(--fs-body-l);
  font-weight: 600;
}
.active-go {
  font-size: var(--small);
  text-decoration: underline;
}
nav {
  padding: var(--sp-2) var(--sp-3);
  gap: var(--sp-1);
}
nav { overflow-x: auto; }
nav button {
  min-height: var(--hit);
  border: var(--hairline);
  border-radius: var(--r-sm);
  font-size: var(--fs-body-l);
  padding-inline: var(--sp-1);
  white-space: nowrap;
  flex: 1 0 auto;
}
nav button[aria-selected='true'] {
  color: var(--paper);
  background: var(--ink);
}
.scroll {
  padding: var(--sp-2) var(--sp-4) calc(196px + var(--safe));
  scrollbar-width: none;
}
.scroll::-webkit-scrollbar {
  display: none;
}
.dock {
  background: var(--paper);
  position: absolute;
  inset: auto 0 0;
  padding: var(--sp-2) var(--sp-3) calc(var(--sp-3) + var(--safe));
  border-top: var(--hairline);
  box-shadow: var(--shadow-float);
  z-index: 6;
}
.kitchen-line {
  font-size: var(--fs-body-l);
  color: var(--ink-2);
  text-align: center;
  margin: 0;
}
.bill {
  min-height: 64px;
  background: var(--ink);
  color: var(--paper);
  --price-ink: var(--paper);
  padding: var(--sp-1) var(--sp-2);
  border-radius: var(--r-md);
  font-size: var(--fs-body-l);
}
.bill button {
  flex: none;
  padding-inline: var(--sp-3);
}
@media (max-width: 390px) {
  nav button {
    font-size: var(--small);
  }
  .bill {
    font-size: var(--small);
  }
}
@media (max-width: 359px) {
  nav {
    padding-inline: var(--sp-2);
  }
  nav button {
    font-size: var(--fs-caption);
  }
  .elder-menu :deep(.nav.home) {
    padding-inline: var(--sp-2);
  }
  h2 {
    font-size: var(--medium);
    letter-spacing: 0;
  }
}
</style>
