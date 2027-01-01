<script setup lang="ts">
import XPrice from '../base/XPrice.vue'
import XStepper from '../base/XStepper.vue'
import XImage from '../base/XImage.vue'

import { useShop } from '../../store'
import { showSheet } from '../../router'
import { computed } from 'vue'
import { quote, type Dish } from '@xiangkou/shared'
const props = defineProps<{ dish: Dish; specKey?:string; remark?:string; reason?: string; qty?: number; mini?: boolean }>()
const s = useShop()
const line = computed(() => quote(props.dish,props.specKey,1,props.remark,true))
const count = computed(() => s.rows(props.dish.id).find(item => item.specKey === line.value?.specKey && item.remark === line.value?.remark)?.qty ?? 0)
</script>
<template>
  <article class="card" :class="{ mini }">
    <button class="block pic" @click="showSheet('dish', dish.id)">
      <XImage :src="dish.thumbnail || dish.image" :name="dish.name" :sold-out="dish.soldOut" /><slot name="badge" />
      <span class="serif ellipsis name">{{ dish.name }} <span v-if="qty && qty > 1">×{{ qty }}</span></span>
    </button>
    <div class="bottom">
      <small v-if="reason" class="ellipsis reason">{{ reason }}</small>
      <div class="line">
        <XPrice size="sm" :fen="line?.price ?? dish.price" /><XStepper
          v-if="!mini && s.shop.open"
          :name="dish.name"
          :sold-out="dish.soldOut"
          :model-value="count"
          @update:model-value="line && s.modify(line, $event - count)"
        />
      </div>
    </div>
  </article>
</template>
<style scoped>
.card {
  width: 156px;
  display: flex;
  flex-direction: column;
  height: 100%;
}
.mini {
  width: 120px;
}
.pic {
  text-align: left;
  padding: 0;
}
.bottom {
  padding: var(--sp-1) 10px var(--sp-2);
  text-align: left;
  margin-top: auto;
}
.reason {
  display: block;
  min-height: 18px;
}
.line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: nowrap;
  gap: var(--sp-1);
  min-height: 36px;
  white-space: nowrap;
}
.line :deep(.step) {
  width: 34px;
}
.line :deep(.step.expanded) {
  width: 84px;
}
.line :deep(.step button) {
  min-width: 30px;
  min-height: 34px;
}
.line :deep(.step i) {
  width: 24px;
  height: 24px;
}
.line :deep(.step i svg.lucide) {
  width: 14px;
  height: 14px;
}
.line :deep(.step .num) {
  width: 20px;
  font-size: var(--small);
}
.picture {
  border-radius: 0;
}
.name {
  display: block;
  padding: 8px 10px 0;
}
</style>
