<script setup lang="ts">
import XSkeleton from '../components/base/XSkeleton.vue'
import XEmpty from '../components/base/XEmpty.vue'
import XNoticeBar from '../components/base/XNoticeBar.vue'
import XNavBar from '../components/base/XNavBar.vue'
import Seal from '../components/biz/Seal.vue'
import DishRow from '../components/biz/DishRow.vue'
import CartBar from '../components/biz/CartBar.vue'
import CategoryNav from '../components/biz/CategoryNav.vue'
import SearchBar from '../components/biz/SearchBar.vue'
import AiEntryBanner from '../components/biz/AiEntryBanner.vue'

import { onActivated, onDeactivated, ref, watch, computed, nextTick } from 'vue'
import { ChevronDown, Receipt, Soup, WifiOff } from 'lucide-vue-next'
import { router, showSheet } from '../router'
import { tr, reduced } from '../feedback'
import { useShop } from '../store'
const s = useShop(),
  list = ref<HTMLElement>(),
  active = ref(1),
  scrolled = ref(false),
  dismissed = ref(sessionStorage.notice)
const sorted = ref<number[]>([])
function sort() {
  if (!s.groups.some((c) => c.id === active.value)) active.value = s.groups[0]?.id ?? 1
  sorted.value = s.dishes
    .slice()
    .sort((a, b) => Number(a.soldOut) - Number(b.soldOut) || a.sort - b.sort)
    .map((d) => d.id)
}
const categories = computed(() =>
  s.groups.map((g) => ({
    ...g,
    items: sorted.value.map((id) => s.dish(id)).filter((d) => d && d.categoryId === g.id),
  })),
)
watch(() => [s.menu.version, s.dishes.map((d) => d.id).join()], sort, { immediate: true })
let position = 0,
  until = 0
onDeactivated(() => {
  position = list.value?.scrollTop ?? position
})
onActivated(async () => {
  sort()
  await nextTick()
  if (list.value) list.value.scrollTop = position
})
function scroll() {
  const el = list.value
  if (!el) return
  scrolled.value = el.scrollTop > 8
  position = el.scrollTop
  if (performance.now() < until) return
  const nodes = Array.from(el.querySelectorAll<HTMLElement>('[data-group]'))
  const target =
    el.scrollHeight - el.clientHeight - el.scrollTop < 2
      ? nodes.at(-1)
      : nodes
          .filter(
            (n) => n.getBoundingClientRect().top <= el.getBoundingClientRect().top + el.clientHeight / 3,
          )
          .at(-1)
  active.value = Number(target?.dataset.group ?? s.groups[0]?.id)
}
function pick(id: number) {
  const el = list.value,
    node = el?.querySelector<HTMLElement>('[data-group="' + id + '"]')
  if (!el || !node) return
  active.value = id
  until = performance.now() + 600
  position = el.scrollTop + node.getBoundingClientRect().top - el.getBoundingClientRect().top
  el.scrollTo({ top: position, behavior: reduced.matches ? 'instant' : 'smooth' })
}
function dismiss() {
  dismissed.value = sessionStorage.notice = s.shop.notice
}
</script>
<template>
  <section class="page menu">
    <XNavBar home :scrolled="scrolled"
      ><div class="row">
        <Seal :size="28" />
        <h2>{{ s.shop.name }}</h2>
      </div>
      <template #right>
        <div class="nav-right row">
          <button class="orders-btn small center" aria-label="我的订单" @click="router.push('/orders')">
            <Receipt /><span>订单</span><em v-if="s.activeOrders.length" class="order-dot">{{ s.activeOrders.length }}</em>
          </button>
          <button @click="showSheet('table')">
            <span class="table small center">{{ s.label }}<ChevronDown /></span>
          </button>
        </div>
      </template></XNavBar>
    <XNoticeBar type="warn" v-if="!s.shop.open">{{ tr('common.closedBar') }}</XNoticeBar>
    <XNoticeBar v-else-if="s.shop.noticeVisible!==false && s.shop.notice && s.shop.notice !== dismissed" closable @close="dismiss">{{
      s.shop.notice
    }}</XNoticeBar>
    <div class="search px"><SearchBar /></div>
    <main class="scroll" ref="list" @scroll.passive="scroll">
      <div class="px banner"><AiEntryBanner /></div>
      <XSkeleton v-if="s.loading" @retry="s.refresh()" />
      <XEmpty
        v-else-if="s.error"
        :icon="WifiOff"
        :title="tr('menu.loadFail')"
        :sub="tr('menu.loadFailSub')"
        :action="tr('menu.reload')"
        @action="s.refresh()"
      />
      <XEmpty
        v-else-if="!s.dishes.length"
        :icon="Soup"
        :title="tr('menu.empty')"
        :sub="tr('menu.emptySub')"
      />
      <div v-else class="columns">
        <CategoryNav :active="active" @pick="pick" />
        <div class="grow">
          <section v-for="g in categories" :key="g.id" :data-group="g.id">
            <h3 class="muted medium">{{ g.name }}</h3>
            <template v-for="d in g.items" :key="d?.id"><DishRow v-if="d" :dish="d" /></template>
          </section>
          <button class="block serif small muted" @click="router.push('/ai')">{{ tr('menu.end') }}</button>
        </div>
      </div>
    </main>
    <CartBar />
  </section>
</template>
<style scoped>
.menu {
  position: relative;
}
.menu .scroll {
  scrollbar-width: none;
}
.menu .scroll::-webkit-scrollbar {
  display: none;
}
.nav-right {
  gap: var(--sp-2);
}
.orders-btn,
.table {
  height: 30px;
  border: var(--hairline);
  padding-inline: var(--sp-3);
  border-radius: var(--r-pill);
  gap: var(--sp-1);
  background: var(--surface);
}
.orders-btn svg.lucide,
.table svg.lucide {
  width: 14px;
  height: 14px;
}
.order-dot {
  font-style: normal;
  min-width: 16px;
  height: 16px;
  padding-inline: 4px;
  border-radius: var(--r-pill);
  background: var(--cinnabar);
  color: var(--paper);
  font-size: var(--fs-caption);
  line-height: 16px;
  text-align: center;
}
.columns {
  display: flex;
  padding-bottom: calc(156px + var(--safe));
}
.search {
  padding-block: var(--sp-2);
}
.banner {
  margin-bottom: var(--sp-3);
}
.columns .grow {
  min-width: 0;
}
h3 {
  position: sticky;
  top: 0;
  background: var(--paper);
  z-index: 4;
  margin: 0;
  padding: var(--sp-2) var(--sp-3);
  border-bottom: var(--hairline);
}
</style>
