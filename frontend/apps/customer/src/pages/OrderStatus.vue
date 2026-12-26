<script setup lang="ts">
import XButton from '../components/base/XButton.vue'
import XEmpty from '../components/base/XEmpty.vue'
import XNoticeBar from '../components/base/XNoticeBar.vue'
import XNavBar from '../components/base/XNavBar.vue'
import Seal from '../components/biz/Seal.vue'
import OrderProgress from '../components/biz/OrderProgress.vue'
import DotLeaderRow from '../components/biz/DotLeaderRow.vue'
import ThinkingDots from '../components/biz/ThinkingDots.vue'

import { ref, computed, onUnmounted, watch } from 'vue'
import { ChevronDown, Check, Volume2, Receipt } from 'lucide-vue-next'
import { useRoute } from 'vue-router'
import { bus, spokenNo, speak, unlock, stopSpeech, lineKey, type Queue } from '@xiangkou/shared'
import { elder, tr, clock, toast } from '../feedback'
import { router } from '../router'
import { useShop, todayIds } from '../store'
const s = useShop(),
  no = String(useRoute().params.orderNo),
  loading = ref(true),
  expanded = ref(false),
  overlay = ref(false),
  now = ref(Date.now()),
  queue = ref<Queue>()
const order = computed(() => s.orders.find((o) => o.orderNo === no)),
  ready = computed(() => order.value?.status === 'ready')
const etaInfo = computed(() => {
  const o = order.value
  if (!o || ['ready', 'done', 'cancelled'].includes(o.status)) return null
  const ahead = queue.value?.ahead ?? o.aheadCount
  const etaMin = queue.value?.etaMin ?? o.estimatedMinutes
  if (ahead === undefined && etaMin === undefined) return null
  return { ahead: ahead ?? 0, etaMin: etaMin ?? 0 }
})
const text = computed(() =>
  tr(order.value?.dineType === 'dine_in' ? 'order.readyDineIn' : 'order.readyTakeaway'),
)
const related = computed(() => {
  const parent = order.value?.parentNo ?? no
  return s.orders
    .filter((o) => o.orderNo === parent || o.parentNo === parent)
    .slice()
    .reverse()
})
const cooldown = ref(Number(localStorage.getItem('staff_' + no) ?? 0))
const seconds = computed(() => Math.max(0, Math.ceil((cooldown.value - now.value) / 1000)))
const off = bus.on('queue:updated', (q) => {
  if (!q.orderNo || q.orderNo === no) queue.value = q
})
const timer = setInterval(() => (now.value = Date.now()), 1000)
let overlayTimer = 0
async function refresh() {
  if (document.hidden) return
  try {
    await s.pullOrders()
    if (todayIds().includes(no)) {
      const [latest, q] = await Promise.all([
        bus.getOrder(no).catch(() => undefined),
        bus.getQueue(no).catch(() => undefined),
      ])
      if (latest) {
        const idx = s.orders.findIndex((o) => o.orderNo === no)
        if (idx >= 0) s.orders[idx] = { ...s.orders[idx], ...latest }
        else s.orders.unshift(latest)
      }
      if (q) queue.value = q
    }
  } finally {
    loading.value = false
  }
}
void refresh()
document.addEventListener('visibilitychange', refresh)
watch(
  () => s.online,
  (v) => {
    if (v) void refresh()
  },
)
function browserSpeak(content: string): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false
  try {
    window.speechSynthesis.cancel()
    const utter = new SpeechSynthesisUtterance(content)
    utter.lang = 'zh-CN'
    utter.rate = 0.92
    window.speechSynthesis.speak(utter)
    return true
  } catch {
    return false
  }
}
async function read(manual = false) {
  if (!order.value) return
  unlock()
  const content = tr('ui.ttsNo', { no: spokenNo(order.value.pickupNo).split('').join('、') })
  const ok = await speak(content)
  if (!ok) {
    const localOk = browserSpeak(content)
    if (!localOk && manual) toast('当前设备暂无法发声，请直接看屏幕大字号')
  }
}
watch(
  () => order.value?.status,
  (status, prev) => {
    const o = order.value
    if (!o) return
    if (elder.value && !prev && ['submitted', 'received'].includes(o.status)) read()
    if (status !== 'ready') return
    navigator.vibrate?.([80, 60, 80])
    if (elder.value) {
      overlay.value = true
      overlayTimer = window.setTimeout(() => (overlay.value = false), 3000)
      void speak(tr('ui.ttsReady', { no: spokenNo(o.pickupNo) }))
    }
  },
  { immediate: true },
)
onUnmounted(() => {
  off()
  clearInterval(timer)
  clearTimeout(overlayTimer)
  document.removeEventListener('visibilitychange', refresh)
  stopSpeech()
})
function more() {
  if (order.value && s.table === order.value.table) sessionStorage.parentNo = order.value.parentNo ?? no
  void router.replace(s.menuPath)
}
async function call() {
  if (seconds.value) return
  cooldown.value = Date.now() + 60000
  try {
    await bus.callStaff(order.value!.table, no)
    localStorage.setItem('staff_' + no, String(cooldown.value))
  } catch {
    cooldown.value = 0
    toast(tr('ui.help'))
  }
}
</script>
<template>
  <section class="page">
    <XNavBar home :title="s.shop.name"
      ><template #right>
        <div class="nav-links row">
          <button @click="router.push('/orders')">我的订单</button>
          <button @click="router.replace(s.menuPath)">{{ tr('order.backMenu') }}</button>
        </div>
      </template></XNavBar
    >
    <XNoticeBar v-if="ready" type="ok">{{ text }}</XNoticeBar>
    <main v-if="order" class="scroll pad tc">
      <div class="ticket stack">
        <h1 v-if="order.status === 'cancelled'" class="muted">{{ tr('ui.cancelled') }}</h1>
        <div v-else>
          <Seal
            variant="stamp"
            :key="String(ready)"
            :text="tr(ready ? 'order.stampReady' : 'order.stamp')"
            :size="elder ? 120 : 96"
            :once="no"
            :animate="['submitted', 'received'].includes(order.status)"
            :class="{ done: order.status === 'done' }"
          />
        </div>
        <div>
          <div class="small muted">{{ tr('order.noLabel') }}</div>
          <h1 class="num">{{ order.pickupNo }}</h1>
          <p v-if="elder">{{ tr('order.noRemember', { noSpoken: spokenNo(order.pickupNo) }) }}</p>
          <div class="small muted">
            {{
              order.dineType === 'dine_in'
                ? tr('order.meta', {
                    table: order.table,
                    dineType: tr('welcome.dineIn'),
                    time: clock(order.createdAt),
                  })
                : tr('welcome.takeaway') + ' · ' + clock(order.createdAt)
            }}
          </div>
        </div>
        <OrderProgress v-if="order.status !== 'cancelled'" :order="order" />
        <div aria-live="polite" class="status-note">
          <p v-if="order.status === 'submitted'">{{ tr('order.submitted') }} <ThinkingDots /></p>
          <p v-else-if="order.status === 'cancelled'">{{ tr('order.cancelled') }}</p>
          <template v-else
            ><p class="ok small" v-if="order.timeline.received">
              <Check />
              {{
                tr('order.received', { s: ((order.timeline.received - order.createdAt) / 1000).toFixed(1) })
              }}
            </p>
            <p v-if="order.status === 'cooking'">{{ tr('order.cooking') }}</p>
            <p v-if="order.status === 'done'">{{ tr('order.done') }}</p>
          </template>
          <p v-if="etaInfo" class="eta-pill">
            {{
              etaInfo.ahead
                ? tr('order.queue', { n: etaInfo.ahead, m: Math.max(1, etaInfo.etaMin) })
                : etaInfo.etaMin
                  ? '正在为您准备 · 预计约 ' + etaInfo.etaMin + ' 分钟'
                  : tr('order.queueNext')
            }}
          </p>
        </div>
        <button class="between" :aria-expanded="expanded" @click="expanded = !expanded">
          {{ tr('order.detail') }}<ChevronDown />
        </button>
        <div v-if="expanded" class="details">
          <section class="hair" v-for="o in related" :key="o.orderNo">
            <h3 v-if="o.parentNo">{{ tr('order.addMoreTag') }} · {{ o.pickupNo }}</h3>
            <DotLeaderRow v-for="item in o.items" :key="lineKey(item)" :item="item" /><DotLeaderRow
              v-if="o.packFee"
              :name="tr('cart.packFee')"
              :fen="o.packFee"
            />
            <p>{{ o.remark }}</p>
            <DotLeaderRow :name="tr('ui.summary')" :fen="o.totalFen" />
          </section>
        </div>
      </div>
    </main>
    <XEmpty
      v-else-if="!loading"
      :icon="Receipt"
      :title="tr('ui.orderMissing')"
      :action="tr('order.backMenu')"
      @action="router.replace(s.menuPath)"
    />
    <div class="foot row" v-if="order">
      <XButton class="grow" variant="outline" :size="elder ? 'lg' : 'md'" @click="elder ? void read(true) : more()"
        ><Volume2 v-if="elder" />{{ tr(elder ? 'order.readNo' : 'order.addMore') }}</XButton
      >
      <XButton
        class="grow"
        variant="outline"
        :disabled="!!seconds"
        :size="elder ? 'lg' : 'md'"
        @click="call"
        >{{ seconds ? tr('common.callStaffDone', { s: seconds }) : tr('common.callStaff') }}</XButton
      >
    </div>
    <button class="full ready center" v-if="overlay && order" @click="overlay = false">
      <Seal variant="stamp" :size="120" :text="tr('order.stampReady')" />
      <h1>{{ tr('elder.readyOverlay', { no: order.pickupNo }) }}</h1>
    </button>
  </section>
</template>
<style scoped>
.ticket {
  padding: var(--sp-6) 0;
  gap: var(--sp-6);
}
h1.num,
.ready h1 {
  font-size: var(--fs-display-xl);
  user-select: none;
  -webkit-touch-callout: none;
}
.done {
  opacity: 0.5;
}
.ticket button {
  border-top: var(--hairline);
  padding-top: var(--sp-3);
}
.details {
  text-align: left;
  overflow-wrap: anywhere;
}
.elder .foot {
  flex-direction: column;
}
.elder .foot button {
  width: 100%;
}
.ready .seal {
  color: var(--jade);
}
.nav-links {
  gap: var(--sp-3);
}
.status-note {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-2);
}
.eta-pill {
  display: inline-block;
  padding: var(--sp-1) var(--sp-4);
  border-radius: var(--r-pill);
  background: var(--paper-2);
  border: var(--hairline);
  font-size: var(--small);
  color: var(--ink-2);
}
</style>
