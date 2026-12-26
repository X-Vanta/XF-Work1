<script setup lang="ts">
import XButton from '../base/XButton.vue'
import XPrice from '../base/XPrice.vue'
import XImage from '../base/XImage.vue'
import ThinkingDots from './ThinkingDots.vue'

import { ref, computed, onUnmounted, watch } from 'vue'
import { Mic, MicOff, Volume2, Ellipsis, Settings, ChevronRight } from 'lucide-vue-next'
import {
  bus,
  record,
  recognize,
  useMock,
  supported,
  speak,
  stopSpeech,
  unlock,
  avoidOptions,
  trials,
  addedSpeech,
  detail,
  yuan,
  filterSentences,
  type Recognition,
  type CartItem,
  type Dish,
} from '@xiangkou/shared'
import { tr, elder, toast } from '../../feedback'
import { useShop } from '../../store'
import { router } from '../../router'
const props = defineProps<{ note?: boolean; disabled?: boolean }>()
const emit = defineEmits<{ text: [text: string] }>()
const s = useShop()
type Phase =
  'idle' | 'permission' | 'record' | 'asr' | 'demo' | 'thinking' | 'result' | 'denied' | 'error' | 'retry'
const phase = ref<Phase>('idle'),
  cancel = ref(false),
  levels = ref([0, 0, 0, 0, 0]),
  time = ref(0)
const heard = ref(''),
  reply = ref(''),
  changes = ref<CartItem[]>([]),
  choices = ref<Dish[]>([]),
  seconds = ref(0),
  failures = ref(0)
const choicesShown = computed(() => choices.value.filter((d) => !d.soldOut).slice(0, 3))
const recording = computed(() => phase.value === 'record')
const available = supported()
const phrase = computed(() => tr(props.note ? 'elder.remarkVoice' : 'voice.hold'))
let pointer: number | undefined
function listen(id: number) {
  pointer = id
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', endPress)
  window.addEventListener('pointercancel', cancelled)
}
function unlisten() {
  pointer = undefined
  window.removeEventListener('pointermove', move)
  window.removeEventListener('pointerup', endPress)
  window.removeEventListener('pointercancel', cancelled)
}
function endPress(e: PointerEvent) {
  if (e.pointerId === pointer) void up()
}
let release: (() => Promise<Blob>) | undefined,
  start = 0,
  y = 0,
  timer = 0,
  auto = 0,
  job = 0,
  touched = false,
  controller: AbortController | undefined,
  spoken = ''
function interrupt() {
  clearInterval(auto)
  seconds.value = 0
  touched = true
  stopSpeech()
}
function close() {
  job++
  controller?.abort()
  clearInterval(timer)
  unlisten()
  interrupt()
  if (release) void release()
  release = undefined
  phase.value = 'idle'
}
onUnmounted(close)
watch(phase, (v) => {
  if (v === 'idle') cancel.value = false
})
async function help() {
  try {
    await bus.callStaff(s.table)
    toast(tr('common.callStaffDone', { s: 60 }), true)
  } catch {
    toast(tr('ui.help'))
  }
}
async function down(e: PointerEvent) {
  if (!['idle', 'retry', 'result', 'error'].includes(phase.value) || props.disabled || e.button !== 0) return
  if (!s.online) {
    toast(tr('ui.offlineVoice'))
    return
  }
  if (!available) {
    if (useMock) phase.value = 'demo'
    else await help()
    return
  }
  listen(e.pointerId)
  y = e.clientY
  cancel.value = false
  unlock()
  sessionStorage.unlocked = '1'
  interrupt()
  navigator.vibrate?.(15)
  const token = ++job
  phase.value = 'permission'
  try {
    const stop = await record((data) => (levels.value = data))
    if (token !== job) {
      await stop()
      return
    }
    release = stop
    time.value = 0
    start = Date.now()
    phase.value = 'record'
    timer = window.setInterval(() => {
      time.value = Math.floor((Date.now() - start) / 1000)
      if (time.value >= 30) void up()
    }, 100)
  } catch (e) {
    if (token !== job) return
    unlisten()
    if (e instanceof DOMException && ['NotAllowedError', 'SecurityError'].includes(e.name))
      phase.value = 'denied'
    else if (useMock) phase.value = 'demo'
    else fail()
  }
}
function move(e: PointerEvent) {
  if (e.pointerId === pointer && recording.value) cancel.value = y - e.clientY > 60
}
function fail(slow = false) {
  phase.value = 'error'
  failures.value++
  reply.value = tr(slow ? 'voice.slow' : 'voice.notHeard')
  if (elder.value) void speak(reply.value)
}
async function up() {
  unlisten()
  if (phase.value === 'permission') {
    job++
    phase.value = 'idle'
    return
  }
  if (!recording.value || !release) return
  clearInterval(timer)
  const token = job,
    duration = Date.now() - start,
    stop = release
  release = undefined
  phase.value = 'asr'
  try {
    const audio = await stop()
    if (token !== job) return
    if (cancel.value || duration < 800) {
      if (!cancel.value) toast(tr('voice.tooShort'))
      close()
      return
    }
    const result = await recognize(audio, s.chatInput(''))
    if (token !== job) return
    if (useMock) {
      phase.value = 'demo'
      return
    }
    if (!result.text) {
      fail()
      return
    }
    await send(result.text, result)
  } catch (e) {
    if (token === job) fail(e instanceof DOMException && e.name === 'AbortError')
  }
}
async function send(text: string, result?: Recognition) {
  if (!elder.value || props.note) {
    close()
    emit('text', text)
    return
  }
  const token = ++job
  phase.value = 'thinking'
  heard.value = text
  changes.value = []
  choices.value = []
  reply.value = ''
  controller = new AbortController()
  const timeout = setTimeout(() => controller?.abort(), 25000)
  let checkout = false
  try {
    if (result?.reply) {
      reply.value = filterSentences(result.reply, bus.words())
      changes.value = s.patch(result.cartPatch ?? [])
    } else {
      let raw = ''
      for await (const part of bus.chat(s.chatInput(text), controller.signal)) {
        if (token !== job) return
        if (part.event === 'delta') raw += part.data.text
        if (part.event === 'cards')
          choices.value = part.data.items
            .map((c) => s.dish(c.dishId))
            .filter((d): d is Dish => !!d && !d.soldOut)
        if (part.event === 'cart') {
          checkout = part.data.reason === 'go_checkout'
          changes.value = s.patch(part.data.patch)
        }
        if (part.event === 'error') throw Error(part.data.code)
      }
      reply.value = filterSentences(raw, bus.words())
    }
    if (token !== job) return
    if (checkout && s.cart.length) {
      close()
      void router.push(s.checkoutPath)
      return
    }
    if (!reply.value && !changes.value.length) {
      fail()
      return
    }
    failures.value = 0
    phase.value = 'result'
    touched = false
    spoken = changes.value.some((i) => i.qty > 0)
      ? addedSpeech(changes.value, s.cart.length, s.total + s.fee)
      : reply.value + choicesShown.value.map((d) => d.name).join('、')
    await speak(spoken, result?.tts)
    if (token !== job || touched || !changes.value.length) return
    seconds.value = 5
    auto = window.setInterval(() => {
      if (--seconds.value <= 0) close()
    }, 1000)
  } catch {
    if (token === job) fail()
  } finally {
    clearTimeout(timeout)
  }
}
function retry() {
  s.undo(changes.value)
  changes.value = []
  interrupt()
  phase.value = 'retry'
}
function cancelled(e: PointerEvent) {
  if (e.pointerId === pointer && (recording.value || phase.value === 'permission')) close()
}
</script>
<template>
  <button
    v-if="available || useMock || elder"
    :disabled="disabled"
    class="hold center"
    :class="{ hot: recording }"
    :aria-label="phrase"
    @contextmenu.prevent
    @pointerdown.prevent="down"
    @keydown.enter="useMock && (phase = 'demo')"
  >
    <template v-if="!available && !useMock">{{ tr('voice.unsupported') }}</template><template v-else
      ><Mic /><span v-if="elder">{{ phrase }}</span></template
    >
  </button>
  <Teleport to="#app">
    <div
      v-if="phase !== 'idle' && phase !== 'permission'"
      class="voice full"
      :class="{ mask: phase !== 'result' }"
      @pointerdown="interrupt"
    >
      <div class="stack panel tc" v-if="recording || phase === 'asr' || phase === 'thinking'">
        <template v-if="recording"
          ><h2 class="big">{{ tr('voice.listening') }}</h2>
          <div class="wave center" :class="{ cancel }">
            <i v-for="(level, i) in levels" :key="i" :style="{ height: 12 + 44 * level + 'px' }" />
          </div>
          <p class="num big" :class="{ danger: time >= 25 }">0:{{ String(time).padStart(2, '0') }}</p>
          <p v-if="time >= 25">{{ tr('voice.limit', { s: 30 - time }) }}</p>
          <p class="muted" v-if="elder">{{ tr('voice.example') }}</p>
          <p>{{ tr(cancel ? 'voice.cancelZone' : 'voice.recording') }}</p></template
        >
        <template v-else
          ><h2 v-if="phase === 'thinking'">{{ heard }}</h2>
          <p>{{ tr(phase === 'asr' ? 'voice.recognizing' : 'voice.understanding') }}</p>
          <div><ThinkingDots /></div
        ></template>
      </div>
      <div class="stack panel" v-else-if="phase === 'demo'">
        <h2>{{ tr('ui.demo') }}</h2>
        <XButton v-for="q in note ? avoidOptions : trials" :key="q" variant="outline" @click="send(q)">{{
          q
        }}</XButton>
        <XButton variant="ghost" @click="close">{{ tr('common.cancel') }}</XButton>
      </div>
      <div class="stack panel tc" v-else-if="phase === 'denied'">
        <div><MicOff /></div>
        <h2>{{ tr('voice.permTitle') }}</h2>
        <p>{{ tr(elder ? 'voice.permSub' : 'ui.mic') }}</p>
        <div class="center"><Ellipsis /><ChevronRight /><Settings /><ChevronRight /><Mic /></div>
        <XButton v-if="useMock" variant="outline" @click="phase = 'demo'">{{ tr('ui.asr') }}</XButton>
        <XButton variant="outline" @click="close">{{ tr(elder ? 'voice.permAlt' : 'ui.type') }}</XButton>
      </div>
      <div class="stack panel tc" v-else-if="phase === 'error' || phase === 'retry'">
        <h2>{{ phase === 'error' ? reply : tr('ui.sendAgain') }}</h2>
        <template v-if="failures >= 2"
          ><p>{{ tr('voice.notHeard2') }}</p>
          <button @click="help">{{ tr('common.callStaff') }}</button></template
        >
        <button class="hold center" @pointerdown.prevent="down"><Mic />{{ phrase }}</button>
        <button @click="close">{{ tr('common.cancel') }}</button>
      </div>
      <div class="stack pad result" v-else>
        <div>
          <p class="muted">{{ tr('voice.youSaid') }}</p>
          <h2 class="big">{{ heard }}</h2>
        </div>
        <template v-if="changes.length">
          <p>{{ reply }}</p>
          <div class="row" v-for="item in changes" :key="item.dishId">
            <XImage :src="s.dish(item.dishId)?.image" :name="item.name" />
            <div class="grow">
              <h2>{{ item.name }} {{ item.qty }} {{ item.unit }}</h2>
              {{ detail(item) }} <XPrice :fen="item.price * Math.abs(item.qty)" />
            </div>
          </div>
          <h2 class="big">{{ tr('voice.nowTotal', { n: s.cart.length, total: yuan(s.total + s.fee) }) }}</h2>
          <XButton variant="outline" @click="speak(spoken)"><Volume2 />{{ tr('voice.again') }}</XButton>
          <div class="line">
            <XButton size="lg" variant="outline" class="grow" @click="retry">{{ tr('voice.wrong') }}</XButton>
            <XButton size="lg" class="grow" @click="close"
              >{{ tr('voice.ok') }}
              <span class="ring" v-if="seconds" :aria-label="String(seconds)">{{ seconds }}</span></XButton
            >
          </div>
        </template>
        <template v-else>
          <h2 class="big">{{ reply }}</h2>
          <button
            class="choice row card"
            v-for="d in choicesShown"
            :key="d.id"
            @click="send(tr('elder.add') + d.name)"
          >
            <XImage :src="d.image" :name="d.name" />
            <h2>{{ d.name }}</h2>
          </button>
          <button class="hold center" @pointerdown.prevent="down"><Mic />{{ tr('ui.answer') }}</button>
          <button @click="close">{{ tr('common.close') }}</button></template
        >
      </div>
    </div></Teleport
  >
</template>
<style scoped>
.hold {
  border: var(--border);
  border-radius: var(--r-pill);
  user-select: none;
  -webkit-touch-callout: none;
  touch-action: none;
}
.elder .hold {
  width: 100%;
  min-height: var(--btn-h-lg);
  font-size: var(--fs-body-l);
  border-color: var(--ink);
}
.hot {
  background: var(--c-primary);
  color: var(--c-surface);
}
.voice {
  z-index: 150;
}
.mask {
  background: var(--mask);
  padding: var(--sp-4);
}
.panel {
  margin: auto 0;
  background: var(--c-surface);
  border-radius: var(--r-lg);
  padding: var(--sp-6);
}
.result {
  margin: auto 0;
  gap: var(--sp-6);
  padding-bottom: var(--safe);
  overflow-wrap: anywhere;
}
.wave {
  height: 56px;
  gap: 6px;
  color: var(--c-primary);
}
.wave.cancel {
  color: var(--ink-3);
}
.wave i {
  width: 6px;
  background: currentColor;
  border-radius: var(--r-pill);
}
.picture {
  width: 96px;
}
.choice {
  min-height: 88px;
  padding: var(--sp-2);
}
.ring {
  border: 1px solid currentColor;
  border-radius: 50%;
  width: 24px;
  height: 24px;
  font-size: var(--fs-caption);
  line-height: 22px;
}
.line {
  gap: var(--sp-2);
}
.line button {
  padding: var(--sp-2);
}
</style>
