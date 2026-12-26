<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import { router } from '../../router'
import { tr } from '../../feedback'
defineProps<{ q?: string }>()
const hour = new Date().getHours(),
  first = !sessionStorage.banner
sessionStorage.banner = '1'
</script>
<template>
  <button
    class="banner row block"
    :class="{ first }"
    @click="router.push({ path: '/ai', query: q ? { q } : {} })"
  >
    <span class="dot" />
    <div class="grow">
      {{ tr(q ? 'search.looksLikeQuestion' : 'menu.aiBanner')
      }}<small v-if="!q && ((hour >= 11 && hour < 14) || hour >= 17)">{{
        tr(hour >= 17 ? 'menu.aiBannerDinner' : 'menu.aiBannerLunch')
      }}</small>
    </div>
    <ChevronRight />
  </button>
</template>
<style scoped>
.banner {
  padding: var(--sp-1) var(--sp-4);
  border-radius: var(--r-md);
  background: var(--cinnabar-soft);
  text-align: left;
  min-height: 52px;
  line-height: 1.45;
}
.first {
  animation: enter var(--dur-base);
}
small {
  display: block;
}
svg {
  color: var(--c-primary);
}
@keyframes enter {
  from {
    opacity: 0;
    transform: translateY(-6px);
  }
}
@media (max-width: 359px) {
  .banner {
    font-size: var(--medium);
    padding-inline: var(--sp-2);
  }
}
</style>
