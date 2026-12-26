<script setup lang="ts">
import { ChevronLeft } from 'lucide-vue-next'
import { tr } from '../../feedback'
import { router } from '../../router'
function historyBack() {
  if (history.state?.back) router.back()
  else void router.replace('/')
}

defineProps<{ title?: string; home?: boolean; scrolled?: boolean; back?: string }>()
</script>
<template>
  <header class="nav between" :class="{ hair: scrolled, home }">
    <slot name="left"
      ><button
        v-if="!home"
        class="icon"
        :aria-label="tr('common.back')"
        @click="back ? router.replace(back) : historyBack()"
      >
        <ChevronLeft /></button
    ></slot>
    <div class="grow" :class="{ tc: !home }">
      <slot
        ><h2>{{ title }}</h2></slot
      >
    </div>
    <div v-if="$slots.right" class="right"><slot name="right" /></div>
    <span v-else-if="!home" class="space" />
  </header>
</template>

<style scoped>
.nav {
  min-height: var(--nav);
  padding: 0 var(--sp-3);
  background: var(--paper);
  position: relative;
  z-index: var(--z-sticky);
}
.nav.home {
  padding-inline: var(--page-x);
}
.space {
  width: var(--hit);
}
.right {
  flex: none;
}
</style>
