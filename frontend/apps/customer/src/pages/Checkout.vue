<script setup lang="ts">
import XButton from '../components/base/XButton.vue'
import XPrice from '../components/base/XPrice.vue'
import XStepper from '../components/base/XStepper.vue'
import XChip from '../components/base/XChip.vue'
import XSheet from '../components/base/XSheet.vue'
import XImage from '../components/base/XImage.vue'
import XNavBar from '../components/base/XNavBar.vue'
import DotLeaderRow from '../components/biz/DotLeaderRow.vue'
import ModeSwitch from '../components/biz/ModeSwitch.vue'

import { ref, computed, onUnmounted, watch } from 'vue'
import { ChevronRight, Volume2 } from 'lucide-vue-next'
import {
  bus,
  uuid,
  yuan,
  sum,
  detail,
  lineKey,
  speak,
  stopSpeech,
  unlock,
  confirmSpeech,
  type Conflict,
  type OrderRequest,
  type CartItem,
} from '@xiangkou/shared'
import { tr, ask, toast, elder, etaMinutes } from '../feedback'
import { useShop } from '../store'
import { router, showSheet } from '../router'
const s = useShop(),
  items = computed(() => s.cart),
  fee = computed(() => s.fee)
const note = ref(''),
  people = ref<number>(),
  busy = ref(false),
  failed = ref(false),
  reading = ref(false)
const conflict = ref<Conflict>(),
  key = uuid()
const total = computed(() => sum(items.value) + fee.value)
const eta = computed(() => etaMinutes(s.pulse))
const priceConflict = computed(() => conflict.value?.code === 'PRICE_CHANGED')
const title = computed(() =>
  tr(priceConflict.value ? 'checkout.priceChangedTitle' : 'checkout.soldOutTitle', {
    total: yuan(conflict.value?.totalFen ?? 0),
  }),
)
const count = computed(() => items.value.reduce((n, i) => n + i.qty, 0))
function back() {
  void router.replace(s.menuPath)
}

watch(() => s.cart.length, length => {
  if (!length && !busy.value && !conflict.value) back()
})
watch(() => [s.cart.map(item => item.price), s.unavailable.map(lineKey).join(','), s.fee] as const,
  ([prices, sold, fee], [previousPrices, previousSold, previousFee]) => {
    if (busy.value || conflict.value || !items.value.length) return
    const repriced = prices.length === previousPrices.length && prices.some((price,index) => price !== previousPrices[index])
    if (sold !== previousSold || fee !== previousFee || repriced) {
      stopSpeech()
      toast('菜品或费用有变化，请再核对一下')
    }
  })
async function update(item: CartItem, n: number) {
  if (!n && !(await s.confirmRemove(item))) return
  if (n > item.qty && s.invalid(item)) {
    toast(tr('elder.soldOut'))
    return
  }
  if(!s.modify(item,n-item.qty))return
}
async function read() {
  if (reading.value) {
    stopSpeech()
    reading.value = false
    return
  }
  unlock()
  reading.value = true
  if (!(await speak(confirmSpeech(items.value, total.value)))) toast(tr('ui.readFail'))
  reading.value = false
}
onUnmounted(stopSpeech)
async function submit() {
  if (busy.value || !s.online || !items.value.length || s.unavailable.length) return
  if(count.value>(s.shop.maxItems??99)){toast('单笔上限为 '+s.shop.maxItems+' 份');return}
  stopSpeech()
  busy.value = true
  const input: OrderRequest = {
    table: s.table,
    dineType: s.dineType,
    packFee: fee.value,
    items: items.value.map(item => ({...item})),
    remark: note.value,
    people: people.value,
    parentNo: sessionStorage.parentNo,
  }
  try {
    const result = await bus.submitOrder(input, key)
    if (result.status === 201) {
      s.complete(result.order)
      await router.replace('/order/' + result.order.orderNo)
    } else if (result.status === 409) {
      conflict.value = result
      await s.refresh(true)
      if (elder.value) void speak(title.value)
    } else await ask(tr('checkout.closed'), tr('checkout.closedOk'), '')
  } catch {
    failed.value = true
    toast(tr('checkout.fail'))
  } finally {
    busy.value = false
  }
}
function revise() {
  stopSpeech()
  if (conflict.value?.code === 'SOLD_OUT') back()
  conflict.value = undefined
}
function accept() {
  const result = conflict.value
  if (!result) return
  stopSpeech()
  if (result.code === 'SOLD_OUT') {
    const removed = result.items.map(lineKey)
    s.cart = s.cart.filter((i) => !removed.includes(lineKey(i)))
  }
  conflict.value = undefined
  if (!items.value.length) {
    back()
    return
  }
  if (total.value !== result.totalFen) { toast('金额有变动，请核对后提交'); return }
  void submit()
}
</script>
<template>
  <section class="page">
    <XNavBar :title="tr('checkout.title')" :back="s.menuPath"
      ><template #right v-if="elder"><ModeSwitch /></template
    ></XNavBar>
    <div class="scroll pad" :inert="busy">
      <button v-if="s.unavailable.length" class="danger block" @click="s.cart = s.cart.filter(item => !s.invalid(item))">
        {{ s.unavailable.map(item => item.name).join('、') }} 已售罄，点此移除
      </button>
      <div class="stack spaced" v-if="!elder">
        <div class="ticket card pad">
          <div class="between tear">
            <h2>
              {{
                s.dineType === 'takeaway'
                  ? s.label
                  : tr('checkout.head', { table: s.table, dineType: tr('welcome.dineIn') })
              }}
            </h2>
            <button class="muted small" @click="showSheet('table')">
              {{ tr('checkout.edit') }}<ChevronRight />
            </button>
          </div>
          <div class="tear">
            <DotLeaderRow v-for="i in items" :key="lineKey(i)" :item="i" /><DotLeaderRow
              v-if="fee"
              :name="tr('cart.packFee')"
              :fen="fee"
            />
          </div>
          <div class="between">
            <span class="small muted">{{ tr('checkout.count', { n: count }) }}<template v-if="eta"> · {{ tr('pulse.etaLine', { m: eta }) }}</template></span>
            <h2>{{ tr('ui.summary') }} <XPrice :fen="total" size="xl" /></h2>
          </div>
        </div>
        <label class="stack compact"
          ><h3>{{ tr('checkout.remarkLabel') }}</h3>
          <div class="field">
            <input maxlength="50" v-model="note" :placeholder="tr('checkout.remarkPh')" /><small
              >{{ note.length }}/50</small
            >
          </div></label
        >
        <div class="line" v-if="s.dineType === 'dine_in' && s.shop.showPeople!==false">
          <h3>{{ tr('checkout.people') }}</h3>
          <div class="row people">
            <XChip
              v-for="n in 5"
              :key="n"
              :selected="people === n"
              @click="people = people === n ? undefined : n"
              >{{ n === 5 ? '5+' : n }}</XChip
            >
          </div>
        </div>
      </div>
      <div class="stack" v-else>
        <h1>{{ tr('ui.you', { n: items.length }) }} <XPrice :fen="total" class="money" /></h1>
        <p>
          {{ s.label }}<template v-if="s.dineType === 'dine_in'"> · {{ tr('welcome.dineIn') }}</template>
          <template v-if="eta"> · {{ tr('pulse.etaLine', { m: eta }) }}</template>
        </p>
        <div class="card px">
          <article v-for="i in items" :key="lineKey(i)" class="row hair">
            <XImage :name="i.name" :src="s.dish(i.dishId)?.image" />
            <div class="grow">
              <h2>{{ i.name }}</h2>
              <p>{{ i.qty }} {{ i.unit }} {{ detail(i) }}</p>
              <div class="line">
                <XPrice :fen="i.price * i.qty" /><XStepper
                  :model-value="i.qty"
                  :name="i.name"
                  @update:model-value="update(i, $event)"
                />
              </div>
            </div>
          </article>
          <DotLeaderRow v-if="fee" :name="tr('cart.packFee')" :fen="fee" />
        </div>
        <XButton class="read" size="lg" variant="outline" @click="read"
          ><Volume2 :class="{ playing: reading }" />{{
            tr(reading ? 'checkout.stopRead' : 'checkout.readAloud')
          }}</XButton
        >
      </div>
    </div>
    <footer class="foot tc">
      <XButton block size="lg" :disabled="!s.online || !!s.unavailable.length || !items.length" :loading="busy" @click="submit">{{
        tr(failed ? 'checkout.resubmit' : 'checkout.submit')
      }}</XButton>
      <small v-if="!s.online || !elder">{{ tr(!s.online ? 'checkout.offline' : 'checkout.note') }}</small>
      <XButton v-if="elder" block variant="ghost" :disabled="busy" @click="back">{{
        tr('checkout.addMore')
      }}</XButton>
    </footer>
    <XSheet v-if="conflict" @close="revise"
      ><div class="stack">
        <h1>{{ title }}</h1>
        <div v-for="i in conflict.items" :key="lineKey(i)" class="row">
          <XImage v-if="!priceConflict" :name="i.name" :src="s.dish(i.dishId)?.image" sold-out />{{ i.name }}
          <template v-if="priceConflict"
            ><XPrice :fen="i.oldPrice" /> → <XPrice :fen="i.newPrice"
          /></template>
        </div>
        <h2>{{ tr('ui.summary') }} <XPrice size="xl" :fen="conflict.totalFen" /></h2>
      </div>
      <template #footer>
        <XButton block size="lg" @click="accept">{{
          tr(
            priceConflict
              ? 'checkout.priceChangedOk'
              : items.length > conflict.items.length
                ? 'checkout.soldOutOk'
                : 'cart.remove',
          )
        }}</XButton>
        <XButton block variant="ghost" @click="revise">{{
          tr(priceConflict ? 'checkout.priceChangedBack' : 'checkout.soldOutBack')
        }}</XButton></template
      >
    </XSheet>
  </section>
</template>
<style scoped>
.ticket {
  padding-block: var(--sp-6);
  mask:
    radial-gradient(circle at 50% 0, transparent 4px, var(--ink) 4.5px) 0 0/12px 51% repeat-x,
    radial-gradient(circle at 50% 100%, transparent 4px, var(--ink) 4.5px) 0 100%/12px 51% repeat-x;
}
.tear {
  border-bottom: 1px dashed var(--line-strong);
  padding-bottom: var(--sp-3);
  margin-bottom: var(--sp-4);
}
.people {
  gap: 0;
}
.picture {
  width: 48px;
}
.money {
  font-size: var(--hero);
}
article {
  align-items: flex-start;
  padding-block: var(--sp-4);
}
article .picture {
  width: min(120px, 30vw);
}
.elder .card {
  padding-inline: var(--sp-3);
}
.read {
  animation: pulse 2s infinite;
}
.playing {
  animation: breathe 1s infinite;
}
.foot small {
  display: block;
  margin-top: var(--sp-2);
}
.foot .ghost {
  margin-top: var(--sp-3);
}
@keyframes pulse {
  50% {
    border-color: var(--ink);
  }
}
</style>
