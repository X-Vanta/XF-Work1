<script setup lang="ts">
import { ref, onUnmounted } from 'vue'
import { tr, elder } from '../../feedback'
defineProps<{ single?: boolean }>()
defineEmits<{ retry: [] }>()
const slow = ref(false),
  timer = setTimeout(() => (slow.value = true), 8000)
onUnmounted(() => clearTimeout(timer))
</script>
<template>
  <i v-if="single" class="single" />
  <div v-else class="scroll pad" :aria-label="tr('common.loading')">
    <p v-if="slow">
      {{ tr('common.slow') }} <button @click="$emit('retry')">{{ tr('common.retry') }}</button>
    </p>
    <div class="row skeleton">
      <div v-if="!elder" class="stack"><i v-for="n in 6" :key="n" /></div>
      <div class="grow stack">
        <div v-for="n in elder ? 2 : 5" :key="n" :class="elder ? 'stack' : 'row'">
          <i class="img" />
          <div class="grow stack"><i /><i /></div>
        </div>
      </div>
    </div>
  </div>
</template>
<style scoped>
.skeleton {
  align-items: flex-start;
  gap: var(--sp-6);
}
i {
  display: block;
  background: linear-gradient(90deg, transparent, var(--paper-raised), transparent) var(--paper-sunken);
  background-size: 200% 100%;
  animation: sweep 1.2s infinite;
  height: 14px;
  width: 48px;
  border-radius: var(--sp-1);
}
.skeleton > .stack:first-child:not(.grow) {
  gap: 28px;
}
.grow > i {
  width: 60%;
}
.grow > i + i {
  width: 40%;
}
.single {
  width: 120px;
  height: 16px;
  margin: auto;
}
.img {
  width: var(--thumb);
  aspect-ratio: 4/3;
  height: auto;
  border-radius: var(--r-sm);
}
.elder .img {
  width: 100%;
}
@keyframes sweep {
  to {
    background-position: -200%;
  }
}
</style>
