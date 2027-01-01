<script setup lang="ts">
import XButton from '../base/XButton.vue'
import XPrice from '../base/XPrice.vue'
import XStepper from '../base/XStepper.vue'
import XChip from '../base/XChip.vue'
import XSheet from '../base/XSheet.vue'
import XImage from '../base/XImage.vue'
import DishCardH from './DishCardH.vue'
import VoiceButton from './VoiceButton.vue'

import { computed, ref, watch } from 'vue'
import { X } from 'lucide-vue-next'
import { quote, defaults, avoidOptions, specText, type Dish } from '@xiangkou/shared'
import { tr, toast, elder } from '../../feedback'
import { useShop } from '../../store'
import { hideSheet, showSheet } from '../../router'
import { pairingsFor, needsSpec } from '../../pairing'
import { prefillForDish } from '../../prefs'
const props = defineProps<{ dish: Dish }>()
const s = useShop(),
  existing = elder.value ? s.rows(props.dish.id).at(-1) : undefined
const pairs = computed(() =>
  !elder.value && !props.dish.soldOut ? pairingsFor(s.cart, s.dishes, s.groups, 2, props.dish) : [],
)
const initialPref = existing
  ? { choices: existing.specKey.split('|'), avoid: [] as string[] }
  : prefillForDish(props.dish, defaults(props.dish).split('|'), s.prefs)
const choices = ref(initialPref.choices)
const remark = ref(existing?.remark ?? ''),
  avoid = ref<string[]>(initialPref.avoid),
  qty = ref(existing?.qty ?? 1),
  expanded = ref(false),
  missing = ref(false)
const item = computed(() =>
  quote(
    props.dish,
    choices.value.join('|'),
    qty.value,
    [...avoid.value.slice().sort(), remark.value.trim()].filter(Boolean).join('，'),
  ),
)
const similar = computed(() =>
  s.dishes
    .filter((d) => d.categoryId === props.dish.categoryId && !d.soldOut && d.id !== props.dish.id)
    .slice(0, 3),
)
function select(i:number,name:string){
 const group=props.dish.specs[i]
 const before=choices.value[i]?.split('+')??[]
 const next=before.includes(name)?before.filter(x=>x!==name):group.multiple?[...before,name]:[name]
 if(next.length||!group.required)choices.value[i]=group.options.filter(o=>next.includes(o.name)).map(o=>o.name).join('+')
}
function toggle(v: string) {
  avoid.value = avoid.value.includes(v) ? avoid.value.filter((a) => a !== v) : [...avoid.value, v]
}
watch(
  () => props.dish.soldOut,
  (v) => {
    if (v) toast(tr('dish.justSoldOut'))
  },
)
watch(
  () => props.dish.specs,
  (groups) => {
    groups.forEach((g, i) => {
      if (g.options.some((o) => !o.soldOut && o.name === choices.value[i])) return
      const first = g.options.find((o) => !o.soldOut)
      if (first) toast(tr('dish.specSoldOut', { spec: choices.value[i], newSpec: first.name }))
      choices.value[i] = first?.name ?? ''
    })
  },
  { deep: true },
)
function add() {
  const v = item.value
  const stock = props.dish.stock
  if (stock != null && s.qty(props.dish.id) - (existing?.qty ?? 0) + qty.value > stock) {
    toast('余 ' + stock + ' 份，请调整数量')
    return
  }
  if (!v) {
    missing.value = true
    setTimeout(() => (missing.value = false), 1500)
    return
  }
  if (existing && v.specKey === existing.specKey && v.remark === existing.remark) {
    hideSheet('dish')
    return
  }
  if (existing) s.modify(existing, -existing.qty)
  if (!s.modify(v, v.qty)) return
  const spec = specText(v.specKey)
  hideSheet('dish')
  toast(tr('dish.added', { name: v.name, spec: spec ? '（' + spec + '）' : '' }), true)
}
</script>
<template>
  <XSheet query="dish" :tall="!elder">
    <div class="stack">
      <div v-if="!elder" class="hero">
        <XImage :name="dish.name" :src="dish.image" large :sold-out="dish.soldOut" /><button
          class="icon"
          :aria-label="tr('common.close')"
          @click="hideSheet('dish')"
        >
          <X />
        </button>
      </div>
      <div class="hair desc">
        <h1>
          {{ dish.name }} <span v-if="dish.tags.length" class="tag">{{ dish.tags[0] }}</span>
        </h1>
        <XPrice :fen="item?.price ?? dish.price" size="lg" />
        <p class="muted" :class="{ clamp: !expanded }"><template v-if="!elder"><span class="craft">{{ tr('dish.craft') }}</span></template>{{ elder ? dish.elderDescription : dish.description }}</p>
        <button class="muted" v-if="!expanded && dish.description.length > 42" @click="expanded = true">
          {{ tr('dish.expand') }}
        </button>
      </div>
      <template v-if="dish.soldOut"
        ><p>{{ tr('dish.soldOutSub') }}</p>
        <div class="carousel"><DishCardH v-for="d in similar" :key="d.id" :dish="d" mini /></div
      ></template>
      <template v-else>
        <section v-if="pairs.length">
          <h3>{{ tr('dish.pair') }}</h3>
          <div class="pair-grid">
            <div v-for="p in pairs" :key="p.id" class="pair-card card">
              <XImage :name="p.name" :src="p.image" ratio="16/9" :sold-out="p.soldOut" />
              <div class="between pair-head">
                <span class="serif ellipsis">{{ p.name }}</span>
                <XPrice :fen="p.price" size="sm" />
              </div>
              <XButton
                size="md"
                variant="outline"
                class="pair-add"
                :disabled="!s.shop.open || p.soldOut"
                @click="needsSpec(p) ? showSheet('dish', p.id) : s.modify(quote(p)!, 1)"
                >{{ tr('ui.addBtn') }}</XButton
              >
            </div>
          </div>
        </section>
        <section v-for="(group, i) in dish.specs" :key="group.name">
          <h3 :class="{ missing: missing && !choices[i] }">
            {{ group.name }} <small v-if="group.required">{{ tr('dish.required') }}</small>
          </h3>
          <div class="chips" :class="{ options: elder }">
            <XChip
              v-for="o in group.options"
              :key="o.name"
              :extra="o.extraFen"
              :disabled="o.soldOut"
              :selected="choices[i]?.split('+').includes(o.name)"
              @click="select(i,o.name)"
              >{{ o.name }}</XChip
            >
          </div>
        </section>
        <template v-if="!elder"
          ><section v-if="dish.categoryId !== 4">
            <h3>{{ tr('ui.avoid') }}</h3>
            <div class="chips">
              <XChip v-for="v in avoidOptions" :key="v" :selected="avoid.includes(v)" @click="toggle(v)">{{
                v
              }}</XChip>
            </div>
          </section>
          <label
            ><h3>{{ tr('ui.remark') }}</h3>
            <div class="field">
              <input v-model="remark" maxlength="30" :placeholder="tr('dish.remarkPh')" /><small
                >{{ remark.length }}/30</small
              >
            </div></label
          ></template
        >
        <template v-else
          ><VoiceButton note @text="remark = $event.slice(0, 30)" />
          <p v-if="remark">{{ tr('elder.remarkShow', { remark }) }}</p></template
        >
      </template>
    </div>
    <template #footer
      ><div class="line">
        <XStepper v-if="!elder && !dish.soldOut && s.shop.open" v-model="qty" :name="dish.name" :min="1" />
        <XButton size="lg" class="grow add" :disabled="dish.soldOut || !s.shop.open" @click="add">
          <template v-if="!s.shop.open">{{ tr('menu.cartClosed') }}</template><template
            v-else-if="dish.soldOut"
            >{{ tr('dish.soldOut') }}</template
          >
          <template v-else
            >{{ tr('ui.addBtn') }} · <XPrice :fen="(item?.price ?? dish.price) * qty" /></template
        ></XButton>
      </div>
      <small v-if="missing" class="danger">{{ tr('ui.choice') }}</small></template
    ></XSheet
  >
</template>
<style scoped>
.hero {
  position: relative;
}
.hero button {
  position: absolute;
  top: var(--sp-2);
  right: var(--sp-2);
  border-radius: 50%;
  background: var(--c-surface);
  opacity: 0.9;
}
.desc {
  padding-bottom: var(--sp-4);
}
.clamp {
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.options {
  display: grid;
  grid-template-columns: 1fr 1fr;
}
.elder h3 {
  font-size: var(--fs-h2);
}
.add {
  --price-ink: var(--paper-raised);
  padding-inline: var(--sp-2);
}
.missing {
  color: var(--c-primary);
  animation: shake 200ms 3;
}
.craft {
  font-size: var(--tiny);
  color: var(--cinnabar);
  border: 1px solid var(--cinnabar);
  border-radius: var(--r-xs);
  padding: 0 var(--sp-1);
  margin-right: var(--sp-2);
}
.pair-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--sp-2);
}
.pair-card {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
  padding: var(--sp-2) var(--sp-3) var(--sp-3);
  border-radius: var(--r-md);
}
.pair-head {
  min-height: 24px;
}
.pair-head .serif {
  font-size: var(--medium);
}
.pair-add {
  width: 100%;
}
h3 {
  margin-bottom: var(--sp-2);
}
@keyframes shake {
  25% {
    transform: translateX(4px);
  }
  75% {
    transform: translateX(-4px);
  }
}
</style>
