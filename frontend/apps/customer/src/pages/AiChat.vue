<script setup lang="ts">
import XButton from '../components/base/XButton.vue'
import XChip from '../components/base/XChip.vue'
import XNoticeBar from '../components/base/XNoticeBar.vue'
import XNavBar from '../components/base/XNavBar.vue'
import Seal from '../components/biz/Seal.vue'
import DishCardH from '../components/biz/DishCardH.vue'
import CartBar from '../components/biz/CartBar.vue'
import VoiceButton from '../components/biz/VoiceButton.vue'
import ThinkingDots from '../components/biz/ThinkingDots.vue'
import StreamText from '../components/biz/StreamText.vue'

import { computed, ref, nextTick, onMounted, onUnmounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ArrowUp, Check, Mic, Square } from 'lucide-vue-next'
import {
  bus,
  filterSentences,
  findWords,
  speak,
  yuan,
  quote,
  uuid,
  type Card,
  type CartPatch,
  type CartItem,
  type TextKey,
} from '@xiangkou/shared'
import { keyboard, tr, ask, toast, pulseText } from '../feedback'
import { FOOD_PREFS, type FoodPref } from '../prefs'
import { router } from '../router'
import { useShop, resetChat } from '../store'
interface Receipt {
  changes: CartItem[]
  at: number
  total: number
  undone?: boolean
}
interface Turn {
  id: string
  question: string
  voice: boolean
  text: string
  cards: Card[]
  quick: string[]
  title?: string
  progress: string
  error?: TextKey
  receipts: Receipt[]
  added?: number
}
const s = useShop(),
  route = useRoute(),
  input = ref(''),
  box = ref<HTMLTextAreaElement>(),
  list = ref<HTMLElement>()
const turns = ref<Turn[]>(JSON.parse(sessionStorage.chat ?? '[]'))
const pending = ref(''),
  elapsed = ref(0),
  now = ref(Date.now())
const choices = FOOD_PREFS
const preferences = computed(() => s.prefs)
function toggle(value: FoodPref) {
  s.togglePref(value)
}
function requestFor(question:string) {
  const mentioned = [/辣/,/香菜/,/葱.*蒜|蒜.*葱/,/牙口|软/,/花生/]
  const extra = s.prefs.filter(value => !mentioned[choices.indexOf(value)].test(question))
  const suffix = extra.length ? '，忌口偏好：' + extra.join('，') : ''
  return s.chatInput(question.slice(0,200-suffix.length) + suffix)
}
const picking = ref(false)
async function fallback(turn:Turn) {
  if (picking.value || pending.value) return
  picking.value = true
  try {
    const result = await bus.aiFallback(requestFor(turn.question))
    if (!alive) return
    const words = bus.words()
    turn.cards = result.items.filter(card => quote(s.dish(card.dishId),card.specKey,card.qty))
      .map(card => ({...card,reason:filterSentences(card.reason,words)}))
    turn.text = filterSentences(result.text,words)
    turn.title = filterSentences(result.title,words)
    turn.quick = result.quickReplies.filter(value => !findWords(value,words).length)
    turn.progress = ''
    turn.error = undefined
    save()
    scroll()
  } catch { toast('暂时连不上门店，请查看菜单') }
  finally { picking.value = false }
}
const hour = new Date().getHours()
const greetings: [TextKey, ...TextKey[]][] = [
  ['ai.greetMorning', 'ai.quickSolo', 'ai.quickLight', 'ui.noodle', 'ui.quick'],
  ['ai.greetNoon', 'ai.quickSolo', 'ai.quickTwo', 'ai.quickNoSpicy', 'ai.quickFast'],
  ['ai.greetAfternoon', 'ai.quickSnack', 'ui.cold', 'ui.share', 'ui.fresh'],
  ['ai.greetEvening', 'ai.quickParty', 'ai.quickTwo', 'ai.quickNoSpicy', 'ai.quickHot'],
]
const [greeting, ...questions] = greetings[hour < 11 ? 0 : hour < 14 ? 1 : hour < 17 ? 2 : 3]
let controller: AbortController | undefined,
  timeout = 0,
  ticker = 0,
  navigation = 0,
  alive = true
const timer = setInterval(() => (now.value = Date.now()), 300)
const sold = (m: Turn) => m.cards.some((c) => !quote(s.dish(c.dishId), c.specKey, c.qty))
const total = (m: Turn) =>
  m.cards.reduce((a, c) => a + c.qty * (quote(s.dish(c.dishId), c.specKey, c.qty)?.price ?? 0), 0)
function save() {
  sessionStorage.chat = JSON.stringify(turns.value.slice(-30))
}
function scroll() {
  void nextTick(() => {
    if (list.value) list.value.scrollTop = list.value.scrollHeight
  })
}
function resize() {
  if (!box.value) return
  box.value.style.height = 'auto'
  const next = Math.min(box.value.scrollHeight, 104)
  box.value.style.height = Math.max(42, next) + 'px'
  box.value.style.overflowY = box.value.scrollHeight > 104 ? 'auto' : 'hidden'
}
watch(keyboard, scroll)
async function reset() {
  if (!(await ask(tr('ai.resetConfirm'), tr('ai.reset'), tr('common.cancel'), tr('ai.disclaimer')))) return
  controller?.abort()
  clearTimeout(navigation)
  turns.value = []
  resetChat()
}
function apply(m: Turn, ops: CartPatch[]) {
  const changes = s.patch(ops)
  if (!changes.length) {
    toast(tr(s.shop.open ? 'ai.soldOutNotice' : 'menu.cartClosed'))
    return
  }
  m.receipts.push({ changes, at: Date.now(), total: s.total })
  save()
  scroll()
}
function addAll(m: Turn) {
  if (sold(m) || !s.shop.open) return
  const before = m.receipts.length
  apply(
    m,
    m.cards.map((c) => ({ ...c, op: 'add' })),
  )
  if (m.receipts.length > before) m.added = Date.now()
}
function undo(r: Receipt) {
  s.undo(r.changes)
  r.undone = true
  save()
}
function receipt(r: Receipt) {
  const item = r.changes[0]
  return tr(item.qty > 0 ? 'ai.receiptAdd' : 'ai.receiptRemove', {
    name: item.name,
    n: r.changes.length,
    total: yuan(r.total),
  })
}
function stop() {
  controller?.abort()
}
function voice(text: string) {
  input.value = text
  void nextTick(() => send(text, true))
}
async function send(q: string, spoken = false, retried = false) {
  q = q.trim().slice(0, 200)
  if (!q || pending.value || !s.online) return
  clearTimeout(navigation)
  const id = uuid()
  turns.value.push({
    id,
    question: q,
    voice: spoken,
    text: '',
    cards: [],
    quick: [],
    progress: '',
    receipts: [],
  })
  if (turns.value.length > 30) turns.value.shift()
  const m = turns.value.at(-1)!
  input.value = ''
  pending.value = id
  elapsed.value = 0
  void nextTick(resize)
  scroll()
  const start = Date.now()
  controller = new AbortController()
  const signal = controller.signal
  let timedOut = false,
    raw = '',
    retry = false,
    done = false,
    processed = false
  ticker = window.setInterval(() => (elapsed.value = Date.now() - start), 100)
  timeout = window.setTimeout(() => {
    timedOut = true
    stop()
  }, 40000)
  const words = bus.words()
  try {
    for await (const part of bus.chat(requestFor(q), signal)) {
      if (signal.aborted || !alive) break
      switch (part.event) {
        case 'tool':
          m.progress = part.data.state === 'running' ? part.data.label : tr('ui.tools')
          break
        case 'delta':
          raw += part.data.text
          m.text = filterSentences(raw, words)
          break
        case 'cards':
          m.cards = part.data.items
            .filter((c) => !!quote(s.dish(c.dishId), c.specKey, c.qty))
            .slice(0, 6)
            .map((c) => ({ ...c, reason: findWords(c.reason, words).length ? '' : c.reason.slice(0, 8) }))
          if (!m.cards.length) {
            m.error = 'ai.allSoldOut'
            retry = !retried
          }
          break
        case 'cart':
          if (part.data.reason === 'go_checkout' && s.count)
            navigation = window.setTimeout(() => void router.push('/checkout'), 600)
          else if (part.data.patch.length) {
            apply(m, part.data.patch)
            processed = true
          }
          break
        case 'quick_replies':
          m.quick = part.data.items.filter((v) => !findWords(v, words).length).slice(0, 4)
          break
        case 'done':
          done = true
          break
        case 'error':
          m.error =
            part.data.code === 'LLM_TIMEOUT'
              ? 'ai.timeout'
              : part.data.code === 'RATE_LIMIT'
                ? 'ai.rateLimit'
                : 'ai.empty'
          break
      }
      scroll()
    }
    if (signal.aborted) throw Error('abort')
    if (!m.error && (!done || (!m.text && !m.cards.length && !processed))) m.error = 'ai.empty'
    if (spoken && m.text) void speak(m.text)
  } catch {
    m.error = timedOut ? 'ai.timeout' : signal.aborted ? 'ai.interrupted' : 'ai.empty'
  } finally {
    clearTimeout(timeout)
    clearInterval(ticker)
    pending.value = ''
    m.progress = m.progress ? tr('ui.tools') : ''
    save()
    scroll()
    if (retry && alive && !signal.aborted) void send(q, spoken, true)
  }
}
onMounted(async () => {
  await s.ready
  if (typeof route.query.q === 'string' && alive) {
    const q = route.query.q
    await router.replace({ query: { ...route.query, q: undefined } })
    void send(q)
  } else scroll()
})
onUnmounted(() => {
  alive = false
  stop()
  clearInterval(timer)
  clearTimeout(navigation)
  save()
})
</script>
<template>
  <section class="page">
    <XNavBar back="/menu" class="ai-nav"
      ><h2>{{ tr('ai.title') }}</h2>
      <small>{{ tr('ai.subtitle') }}</small
      ><template #right
        ><button class="small muted" @click="reset">{{ tr('ai.reset') }}</button></template
      ></XNavBar
    >
    <div class="row px preferences" role="group" aria-label="忌口偏好">
      <small>忌口偏好</small>
      <XChip v-for="value in choices" :key="value" :selected="preferences.includes(value)" @click="toggle(value)">{{ value }}</XChip>
    </div>
    <main ref="list" class="scroll px">
      <section class="intro stack" v-if="!turns.length">
        <Seal :text="s.shop.name" :size="48" />
        <h1>{{ tr(greeting) }}</h1>
        <p class="muted" v-if="pulseText(s.pulse)">{{ pulseText(s.pulse) }}</p>
        <p class="muted">{{ tr('ai.intro') }}</p>
        <div class="quick-grid">
          <XChip v-for="q in questions" :key="q" @click="send(tr(q))">{{ tr(q) }}</XChip>
        </div>
        <small class="tc">{{ tr('ai.disclaimer') }}</small>
      </section>
      <article v-for="m in turns" :key="m.id" class="stack turn">
        <div class="bubble"><Mic v-if="m.voice" /> {{ m.question }}</div>
        <small v-if="s.shop.showAiDebug && m.progress" class="tool"
          ><Check v-if="m.progress === tr('ui.tools')" /><i v-else /> {{ m.progress }}</small
        >
        <div class="thinking-bubble row small" v-if="pending === m.id && (!m.text || elapsed > 6000)">
          <ThinkingDots />
          <span>{{ elapsed >= 15000 ? tr('ai.wait15') : elapsed >= 5000 ? tr('ai.wait6') : '小馆正在翻菜单思考…' }}</span>
        </div>
        <StreamText v-if="m.text" :text="m.text" :streaming="pending === m.id" />
        <div v-if="m.cards.length" class="stack compact group">
          <h3 v-if="m.title">{{ m.title }}</h3>
          <div class="carousel">
            <template v-for="c in m.cards" :key="c.dishId"
              ><DishCardH v-if="s.dish(c.dishId)" :dish="s.dish(c.dishId)!" :spec-key="c.specKey" :remark="c.remark" :reason="c.reason" :qty="c.qty"
            /></template>
          </div>
          <div v-if="sold(m)" class="small muted">
            {{ tr('ai.soldOutNotice') }}
            <button class="under" @click="send(tr('ai.swap'))">{{ tr('ai.swap') }}</button>
          </div>
          <template v-else
            ><h3>{{ tr('ai.cardsTotal', { n: m.cards.length, total: yuan(total(m)) }) }}</h3>
            <div class="line">
              <XButton
                v-if="m.added && now - m.added < 2000"
                variant="outline"
                class="ok"
                aria-disabled="true"
                ><Check />{{ tr('ui.already') }}</XButton
              >
              <XButton v-else variant="dark" :disabled="!s.shop.open" @click="addAll(m)">{{
                tr('ai.addAll', { total: yuan(total(m)) })
              }}</XButton>
              <XButton variant="ghost" @click="send(tr('ai.another'))">{{ tr('ai.another') }}</XButton>
            </div></template
          >
        </div>
        <div class="receipt between small" v-for="r in m.receipts" :key="r.at">
          <Check />{{ r.undone ? tr('ui.removed') : receipt(r)
          }}<button class="under" v-if="!r.undone && now - r.at < 10000" @click="undo(r)">
            {{ tr('common.undo') }}
          </button>
        </div>
        <div v-if="m.error" class="err-card row between small">
          <span class="muted">
            <template v-if="m.error === 'ai.timeout'"
              >{{ tr('ai.timeout').replace(tr('ai.goMenu'), '')
              }}<button class="under" @click="router.replace('/menu')">{{ tr('ai.goMenu') }}</button></template
            ><template v-else>{{ tr(m.error) }}</template>
          </span>
          <div class="row err-actions">
            <button class="retry-pill" :disabled="picking || !!pending" @click="fallback(m)">离线快选</button>
            <button class="retry-pill" @click="send(m.question)">{{ tr('common.retry') }}</button>
            <button class="menu-pill" @click="router.replace('/menu')">看菜单</button>
          </div>
        </div>
        <div class="chips" v-if="m === turns.at(-1) && !pending">
          <XChip v-for="q in m.quick" :key="q" @click="send(q)">{{ q }}</XChip>
        </div>
      </article>
    </main>
    <XNoticeBar v-if="!s.shop.open" type="warn">{{ tr('common.closedBar') }}</XNoticeBar>
    <XNoticeBar v-if="!s.online" type="offline">{{ tr('ai.offline') }}</XNoticeBar>
    <CartBar v-if="!keyboard" compact />
    <div class="composer row">
      <VoiceButton :disabled="!!pending" @text="voice" />
      <textarea
        ref="box"
        rows="1"
        maxlength="200"
        enterkeyhint="send"
        v-model="input"
        :placeholder="tr('ai.inputPh')"
        @input="resize"
        @keydown.enter.exact.prevent="!$event.isComposing && send(input)"
      />
      <button
        class="send icon"
        :aria-label="tr(pending ? 'ai.stop' : 'ai.send')"
        :disabled="!pending && (!input.trim() || !s.online)"
        @click="pending ? stop() : send(input)"
      >
        <Square v-if="pending" /><ArrowUp v-else />
      </button>
    </div>
  </section>
</template>
<style scoped>
.preferences { overflow-x:auto; flex:none; white-space:nowrap; padding-block:var(--sp-1); }
.preferences > * { flex:none; }
.err-card, .err-actions { flex-wrap:wrap; }
.ai-nav {
  min-height: 56px;
}
.ai-nav small,
.intro small {
  font-size: var(--tiny);
}
.intro {
  padding: clamp(20px, 7vh, 64px) 0 var(--sp-4);
  min-height: 100%;
  align-items: flex-start;
}
.intro p {
  max-width: 18em;
}
.intro .quick-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--sp-2);
  width: 100%;
  margin-block: var(--sp-4);
}
.intro :deep(.chip) {
  width: 100%;
}
.intro :deep(.chip span) {
  height: 44px;
  width: 100%;
  justify-content: center;
}
.intro small {
  width: 100%;
  margin-top: auto;
}
.thinking-bubble {
  align-self: flex-start;
  padding: var(--sp-2) var(--sp-3);
  border-radius: var(--r-md);
  background: var(--paper-sunken);
  color: var(--ink-2);
  gap: var(--sp-2);
}
.err-card {
  padding: var(--sp-3);
  border-radius: var(--r-md);
  background: var(--paper-sunken);
  gap: var(--sp-2);
  flex-wrap: wrap;
}
.err-actions {
  gap: var(--sp-2);
}
.retry-pill,
.menu-pill {
  padding: var(--sp-1) var(--sp-3);
  border-radius: var(--r-pill);
  font-size: var(--fs-caption);
  min-height: 30px;
}
.retry-pill {
  background: var(--cinnabar-soft);
  color: var(--cinnabar);
  border: 1px solid var(--cinnabar);
}
.menu-pill {
  background: var(--c-surface);
  color: var(--ink-2);
  border: var(--hairline);
}
.turn {
  padding-block: var(--sp-4);
  gap: var(--sp-3);
}
.bubble {
  align-self: end;
  max-width: 75%;
  padding: 10px var(--gutter);
  border-radius: var(--sp-4) var(--sp-4) var(--sp-1) var(--sp-4);
  background: var(--paper-sunken);
  overflow-wrap: anywhere;
}
.bubble svg.lucide,
.tool svg.lucide {
  width: 12px;
  height: 12px;
  color: var(--ink-2);
}
.tool i {
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  border: 1px solid;
}
.group {
  padding-inline-start: var(--sp-4);
}
.carousel {
  margin-right: calc(-1 * var(--page-x));
  padding-right: var(--page-x);
}
.receipt {
  padding: var(--sp-1) var(--sp-3);
  border-radius: var(--r-sm);
  background: var(--jade-soft);
  min-height: 40px;
}
.receipt svg {
  color: var(--jade);
  width: 14px;
}
.composer {
  border-top: var(--hairline);
  padding: var(--sp-2) var(--sp-3) var(--safe);
}
textarea {
  background: var(--c-surface);
  border: var(--hairline);
  border-radius: var(--r-lg);
  padding: 9px var(--sp-4);
  min-height: 42px;
  height: 42px;
  max-height: 104px;
  line-height: 1.45;
  resize: none;
  overflow-y: hidden;
  scrollbar-width: none;
}
textarea::-webkit-scrollbar {
  display: none;
}
textarea:focus {
  outline: none;
  border-color: var(--cinnabar);
}
.send {
  border-radius: 50%;
  background: var(--ink);
  color: var(--paper);
}
.send:disabled {
  background: var(--paper-sunken);
  color: var(--ink-3);
}
</style>
