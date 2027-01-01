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
import PulseBar from '../components/biz/PulseBar.vue'
import HotRail from '../components/biz/HotRail.vue'

import { onActivated, onDeactivated, ref, watch, computed, nextTick } from 'vue'
import { ChevronDown, Receipt, Soup, WifiOff } from 'lucide-vue-next'
import { router, showSheet } from '../router'
import { tr, reduced, elder } from '../feedback'
import { FOOD_PREFS, checkDishPrefs } from '../prefs'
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
  s.groups
    .map((g) => ({
      ...g,
      items: sorted.value
        .map((id) => s.dish(id))
        .filter((d): d is NonNullable<typeof d> => Boolean(d && d.categoryId === g.id && !checkDishPrefs(d, s.prefs).blocked)),
    }))
    .filter((g) => !s.prefs.length || g.items.length > 0),
)
const matchedCount = computed(() => categories.value.reduce((sum, g) => sum + g.items.length, 0))
watch(() => s.prefs.join(','), () => {
  if (categories.value.length && !categories.value.some((c) => c.id === active.value)) {
    active.value = categories.value[0].id
  }
})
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
        <Seal :text="s.shop.name" :size="28" />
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
    <PulseBar v-if="s.shop.open && !s.error" class="px" />
    <main class="scroll" ref="list" @scroll.passive="scroll">
      <HotRail v-if="s.shop.open && !s.error && !elder" class="px" />
      <div class="search-row row px" v-if="!elder">
        <div class="search grow"><SearchBar /></div>
        <button class="ai-pill" @click="router.push('/ai')">
          {{ tr('ui.aiAsk') }}<em v-if="s.prefs.length" class="pref-sync-dot" aria-hidden="true" />
        </button>
      </div>
      <div v-if="!elder && s.dishes.length" class="pref-strip px" role="group" aria-label="口味与忌口快筛">
        <div class="pref-scroll row">
          <button
            v-for="pref in FOOD_PREFS"
            :key="pref"
            class="pref-chip"
            :aria-pressed="s.prefs.includes(pref)"
            @click="s.togglePref(pref)"
          >
            {{ pref }}
          </button>
          <button v-if="s.prefs.length" class="pref-clear" @click="s.clearPrefs()">清空</button>
        </div>
        <div v-if="s.prefs.length" class="pref-summary between">
          <span>已为你筛出 {{ matchedCount }} 道合适菜品 · 已同步问小馆</span>
        </div>
      </div>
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
      <XEmpty
        v-else-if="s.prefs.length && !matchedCount"
        :icon="Soup"
        title="当前忌口下暂无合适菜品"
        sub="可以放宽一项条件，或直接问问小馆怎么搭配"
        action="查看全部菜品"
        @action="s.clearPrefs()"
      />
      <div v-else class="columns">
        <CategoryNav :active="active" @pick="pick" />
        <div class="grow">
          <section v-for="g in categories" :key="g.id" :data-group="g.id">
            <h3 class="muted medium"><span class="serif">{{ g.name }}</span><span class="cat-count">{{ g.items.length }} 样</span></h3>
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
.nav-right button { min-height: var(--hit); }
.table {
  height: 30px;
  border: var(--hairline);
  padding-inline: var(--sp-3);
  border-radius: var(--r-pill);
  gap: var(--sp-1);
  background: var(--c-surface);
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
  box-shadow: 0 1px 0 var(--line);
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  scroll-margin-top: 0;
}
section[data-group] {
  scroll-margin-top: calc(var(--nav) + 8px);
}
h3 .serif {
  font-family: var(--font-serif);
  letter-spacing: 0.06em;
}
.cat-count {
  font-size: var(--tiny);
  color: var(--ink-3);
}
.banner {
  margin-block: var(--sp-2) var(--sp-3);
}
.search-row {
  gap: var(--sp-2);
  padding-block: var(--sp-2) var(--sp-2);
}
.search-row > :first-child {
  flex: 1;
  min-width: 0;
}
.ai-pill {
  position: relative;
  flex: none;
  height: 40px;
  padding-inline: var(--sp-3);
  border-radius: var(--r-pill);
  background: var(--cinnabar-soft);
  color: var(--cinnabar);
  font-size: var(--small);
  border: 1px solid var(--cinnabar);
}
.pref-sync-dot {
  position: absolute;
  top: 6px;
  right: 7px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--jade);
}
.pref-strip {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
  padding-bottom: var(--sp-2);
}
.pref-scroll {
  gap: var(--sp-2);
  overflow-x: auto;
  scrollbar-width: none;
  padding-block: 2px;
}
.pref-scroll::-webkit-scrollbar {
  display: none;
}
.pref-chip {
  flex: none;
  min-height: 30px;
  min-width: auto;
  padding: 0 var(--sp-3);
  border-radius: var(--r-pill);
  border: var(--hairline);
  background: var(--c-surface);
  color: var(--ink-2);
  font-size: var(--tiny);
  white-space: nowrap;
}
.pref-chip[aria-pressed='true'] {
  background: var(--ink);
  color: var(--paper);
  border-color: var(--ink);
}
.pref-clear {
  flex: none;
  min-height: 30px;
  min-width: auto;
  padding: 0 var(--sp-2);
  font-size: var(--tiny);
  color: var(--cinnabar);
  white-space: nowrap;
}
.pref-summary {
  font-size: var(--tiny);
  color: var(--jade);
  padding-inline: 2px;
}
</style>
