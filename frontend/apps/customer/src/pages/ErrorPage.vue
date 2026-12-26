<script setup lang="ts">
import XEmpty from '../components/base/XEmpty.vue'

import { QrCode, Moon, WifiOff, Compass } from 'lucide-vue-next'
import { useRoute } from 'vue-router'
import { watch } from 'vue'
import { router } from '../router'
import { useShop } from '../store'
import { tr } from '../feedback'
const s = useShop(),
  id = useRoute().params.type,
  kind = id === 'table' || id === 'closed' || id === 'offline' ? id : '404'
const icon = { table: QrCode, closed: Moon, offline: WifiOff, '404': Compass }[kind]
function go() {
  if (kind === 'offline') {
    if (history.state?.back) router.back()
    else void router.replace('/')
    return
  }
  if (kind === 'table' || !s.table) s.select('', 'takeaway')
  void router.replace(s.menuPath)
}
watch(
  () => s.online,
  (v) => {
    if (kind === 'offline' && v) go()
  },
)
</script>
<template>
  <section class="scroll">
    <XEmpty
      :title="tr(`error.${kind}Title`)"
      :sub="kind === '404' ? '' : tr(`error.${kind}Sub`, { open: s.shop.openTime, close: s.shop.closeTime })"
      :icon="icon"
      :primary="kind === '404' || kind === 'offline'"
      :action="tr(`error.${kind}Btn`)"
      @action="go"
    />
  </section>
</template>
