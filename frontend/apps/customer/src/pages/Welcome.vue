<script setup lang="ts">
import XSkeleton from '../components/base/XSkeleton.vue'
import XNoticeBar from '../components/base/XNoticeBar.vue'
import Seal from '../components/biz/Seal.vue'
import ModeSwitch from '../components/biz/ModeSwitch.vue'

import { ref, onMounted, computed } from 'vue'
import { useRoute } from 'vue-router'
import { ShoppingBag, Utensils, Eye, ChevronRight } from 'lucide-vue-next'
import type { DineType, TextKey } from '@xiangkou/shared'
import { useShop } from '../store'
import { router, showSheet } from '../router'
import { tr, elder } from '../feedback'
import PulseBar from '../components/biz/PulseBar.vue'
import HotRail from '../components/biz/HotRail.vue'
const s = useShop(),
  route = useRoute(),
  rawQueryTable = Array.isArray(route.query.table) ? route.query.table[0] : route.query.table,
  rawTable = route.query.t ?? (rawQueryTable === '1' || rawQueryTable === 'elder' ? '' : rawQueryTable),
  id = String(Array.isArray(rawTable) ? rawTable[0] ?? '' : rawTable ?? '').trim().toUpperCase()
const table = id === 'TAKEAWAY' ? '' : id
const params = computed(() => ({ open: s.shop.openTime, close: s.shop.closeTime }))
const selected = ref<DineType>(),
  checking = ref(true)
const large =
  matchMedia('(min-width: 1em)').matches &&
  parseFloat(getComputedStyle(document.documentElement).fontSize) > 16
const ongoing = computed(() =>
  s.orders.find(
    (o) =>
      (!table || o.table === (table || 'takeaway')) &&
      Date.now() - o.createdAt < 7200000 &&
      !['done', 'cancelled'].includes(o.status),
  ),
)
// V4：按时段的老店员招呼，凌晨归到夜深档
const hour = new Date().getHours()
const greetKey: TextKey =
  hour < 11 ? 'welcome.greetMorning' : hour < 14 ? 'welcome.greetNoon' : hour < 17 ? 'welcome.greetAfternoon' : hour < 22 ? 'welcome.greetEvening' : 'welcome.greetNight'
const greet = computed(() => tr(greetKey))
onMounted(async () => {
  await s.ready
  checking.value = false
  // 预取菜单与长辈版分包，点卡片后跳转不再等脚本下载
  void import('./Menu.vue')
  void import('./ElderMenu.vue')
  if (s.error) return
  if (table && !s.menu.tables.some((t) => t.enabled && t.id === table)) {
    void router.replace('/error/table')
    return
  }
  if (table && s.table !== table && localStorage.getItem('cart_' + table)) s.select(table, 'dine_in')
  if (table && s.table === table && s.cart.length) {
    void router.replace(s.menuPath)
    return
  }
  if (route.query.mode === 'elder' && !elder.value) s.mode(true, false)
  void s.pullOrders()
})
function enter(type: DineType, large = false) {
  if (selected.value || checking.value) return
  if (!table && type === 'dine_in') {
    void showSheet('table', large ? 'elder' : '1')
    return
  }
  selected.value = type
  setTimeout(() => {
    s.select(table, type)
    if (large) s.mode(true)
    void router.push(s.menuPath)
  }, 150)
}
</script>
<template>
  <section class="welcome scroll tc stack">
    <div class="brand">
      <Seal :text="s.shop.name" :size="elder ? 88 : 68" />
      <h1>{{ s.shop.name }}</h1>
      <p class="greet serif">{{ greet }}</p>
      <div class="status-pill center small" :class="{ closed: !s.shop.open }">
        <span class="status-dot" aria-hidden="true"></span>
        <span>{{ s.shop.open ? '正在营业 · ' + s.shop.openTime + '–' + s.shop.closeTime : '已打烊 · ' + s.shop.openTime + '–' + s.shop.closeTime }}</span>
      </div>
      <PulseBar v-if="s.shop.open" class="welcome-pulse" />
      <div class="welcome-note">
        <XSkeleton v-if="checking" single />
        <p v-else-if="table" class="table-badge">{{ table }} 桌 · 扫码即点，现做热食</p>
        <p v-else class="muted">{{ tr('welcome.noTable') }} · {{ tr('welcome.ask') }}</p>
      </div>
    </div>
    <div class="actions stack">
      <XNoticeBar v-if="ongoing"
        ><button @click="router.push('/order/' + ongoing.orderNo)">
          进行中订单 {{ ongoing.pickupNo }} 号 · 点此查看进度
        </button></XNoticeBar
      >
      <HotRail v-if="s.shop.open && !elder" auto-scroll />
      <div class="choices" role="radiogroup" :aria-label="tr('ui.method')">
        <button
          class="card choice"
          v-for="type in ['dine_in', 'takeaway'] as const"
          :key="type"
          role="radio"
          :aria-checked="selected === type"
          :disabled="checking || !s.shop.open || s.error"
          @click="enter(type)"
        >
          <span class="choice-visual" :class="{ 'has-steam': type === 'dine_in' }"
            ><component :is="type === 'dine_in' ? Utensils : ShoppingBag" /></span
          >
          <h2>{{ tr(type === 'dine_in' ? 'welcome.dineIn' : 'welcome.takeaway') }}</h2>
          <small v-if="!elder">{{
            tr(type === 'dine_in' ? 'welcome.dineInSub' : 'welcome.takeawaySub')
          }}</small>
        </button>
      </div>
      <button
        v-if="!elder && s.shop.open && !s.error"
        class="card elder-card between"
        :disabled="checking"
        @click="enter(id === 'TAKEAWAY' ? 'takeaway' : 'dine_in', true)"
      >
        <span class="row">
          <span class="elder-icon center"><Eye /></span>
          <span class="elder-copy">
            <strong>长辈大字版</strong>
            <small class="muted">字大清楚 · 按住说话就能点</small>
          </span>
        </span>
        <ChevronRight class="muted" />
      </button>
      <template v-if="s.error"
        ><p>{{ tr('menu.loadFail') }}</p>
        <button @click="router.go(0)">{{ tr('menu.reload') }}</button></template
      >
      <template v-else-if="!s.shop.open"
        ><XNoticeBar type="warn">{{ tr('welcome.closed', params) }}</XNoticeBar
        ><button @click="enter(table ? 'dine_in' : 'takeaway')">{{ tr('welcome.browse') }}</button></template
      >
      <div class="foot-note">
        <p v-if="large && !elder">{{ tr('welcome.bigFontTip') }}</p>
        <ModeSwitch v-if="elder" @welcome="enter(id === 'TAKEAWAY' ? 'takeaway' : 'dine_in', true)" />
        <p class="small muted">社区家常小馆 · 现点现做</p>
      </div>
    </div>
  </section>
</template>
<style scoped>
.welcome {
  justify-content: flex-start;
  gap: var(--sp-3);
  padding: var(--sp-4) var(--page-x) calc(var(--safe) + var(--sp-4));
}
.brand {
  display: flex;
  flex-direction: column;
  align-items: center;
  animation: rise var(--dur-slow) var(--ease-out) both;
}
.brand .seal {
  animation: appear 400ms;
}
h1 {
  font-size: var(--fs-display);
  letter-spacing: 0.08em;
  margin: var(--sp-2) 0 var(--sp-1);
}
.status-pill {
  gap: var(--sp-2);
  padding: var(--sp-1) var(--sp-3);
  border-radius: var(--r-pill);
  background: var(--jade-soft);
  color: var(--jade);
  margin: var(--sp-1) 0;
}
.status-pill.closed {
  background: var(--paper-sunken);
  color: var(--ink-3);
}
.status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: currentColor;
}
.greet {
  font-size: var(--fs-body);
  color: var(--ink-2);
  margin: 0 0 var(--sp-1);
}
.welcome-pulse {
  margin-top: 2px;
}
.welcome-note {
  min-height: 26px;
  margin-top: var(--sp-1);
}
.table-badge {
  display: inline-block;
  padding: 2px var(--sp-4);
  border: 1px solid var(--cinnabar);
  border-radius: var(--r-pill);
  background: var(--cinnabar-soft);
  color: var(--cinnabar);
  font-size: var(--small);
}
.actions {
  gap: var(--sp-3);
  animation: rise var(--dur-slow) var(--ease-out) 80ms both;
}
.choices {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--sp-3);
}
.elder .choices {
  grid-template-columns: 1fr;
}
.choices .choice {
  height: 108px;
  padding-top: var(--sp-2);
  transition: border-color 150ms, background 150ms, transform 120ms;
}
.choices .choice[aria-checked='true'],
.choices .choice:active {
  border: 1px solid var(--cinnabar);
  background: var(--cinnabar-soft);
  transform: scale(0.99);
}
.choices .choice:disabled {
  background: var(--c-disabled-bg);
}
.choices svg.lucide {
  width: 26px;
  height: 26px;
}
.choice-visual {
  position: relative;
  display: inline-grid;
  place-content: center;
  width: 30px;
  height: 30px;
  overflow: visible;
}
.choice-visual.has-steam::before,
.choice-visual.has-steam::after {
  content: '';
  position: absolute;
  top: -11px;
  width: 2px;
  height: 9px;
  border-radius: 2px;
  background: linear-gradient(to top, var(--steam-soft), transparent);
  animation: steam-rise 2.8s ease-in-out infinite;
  pointer-events: none;
}
.choice-visual.has-steam::before {
  left: 10px;
}
.choice-visual.has-steam::after {
  left: 18px;
  animation-delay: 1.3s;
}
.choices h2 {
  margin: var(--sp-1) 0 2px;
}
.elder-card {
  width: 100%;
  padding: var(--sp-3) var(--sp-4);
  text-align: left;
  border: 1px solid var(--line-strong);
  transition: border-color 150ms, background 150ms;
}
.elder-card:active {
  border-color: var(--cinnabar);
  background: var(--cinnabar-soft);
}
.elder-icon {
  width: 38px;
  height: 38px;
  border-radius: 50%;
  background: var(--paper-sunken);
  color: var(--cinnabar);
  flex: none;
}
.elder-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.elder-copy strong {
  font-family: var(--font-serif);
  font-size: var(--fs-body-l);
}
.foot-note {
  margin-top: var(--sp-1);
}
@keyframes appear {
  from {
    opacity: 0;
  }
}
</style>
