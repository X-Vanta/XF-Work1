<script setup lang="ts">
import { useRoute } from 'vue-router'
import { router } from '../../router'
import { elder, tr } from '../../feedback'
import { useShop } from '../../store'
const s = useShop(),
  route = useRoute()
const emit = defineEmits<{ welcome: [] }>()
function change() {
  if (route.path === '/' && !elder.value) {
    emit('welcome')
    return
  }
  s.mode(!elder.value)
  if (route.path !== '/')
    void router.replace(
      route.path.includes('confirm') || route.path === '/checkout' ? s.checkoutPath : s.menuPath,
    )
}
</script>
<template>
  <button class="muted" :class="elder ? 'small' : 'under'" @click="change">
    {{ tr(elder ? 'common.modeToStd' : 'common.modeToElder') }}
  </button>
</template>
