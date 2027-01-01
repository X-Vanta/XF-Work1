<script setup lang="ts">
import XDialog from './components/base/XDialog.vue'
import XToast from './components/base/XToast.vue'
import ConnectionStatus from './components/biz/ConnectionStatus.vue'
import TableSheet from './components/biz/TableSheet.vue'
import SearchOverlay from './components/biz/SearchOverlay.vue'
import DishSheet from './components/biz/DishSheet.vue'
import CartSheet from './components/biz/CartSheet.vue'
import FlyDots from './components/biz/FlyDots.vue'

import { watchEffect } from 'vue'
import { useRoute } from 'vue-router'
import { useShop } from './store'
const route = useRoute(),
  s = useShop()
watchEffect(() => {
 document.title=s.shop.shareTitle || s.shop.name
 for(const [property,content] of Object.entries({'og:title':s.shop.shareTitle||s.shop.name,'og:description':(s.shop.shareText||'').replace('{table}',s.table),'og:image':s.shop.shareImage||''})){
  let meta=document.querySelector<HTMLMetaElement>('meta[property="'+property+'"]')
  if(!meta){meta=document.createElement('meta');meta.setAttribute('property',property);document.head.append(meta)}
  meta.content=content
 }
})
</script>
<template>
  <ConnectionStatus />
  <RouterView v-slot="{ Component }"
    ><Transition name="page" mode="out-in"
      ><KeepAlive include="Menu"><component :is="Component" :key="route.path" /></KeepAlive></Transition
  ></RouterView>
  <TableSheet v-if="route.query.table === '1' || route.query.table === 'elder'" />
  <SearchOverlay v-if="route.query.search" />
  <DishSheet
    v-if="route.query.dish && s.dish(+route.query.dish)"
    :key="String(route.query.dish)"
    :dish="s.dish(+route.query.dish)!"
  />
  <CartSheet v-if="route.query.cart" />
  <XDialog /><XToast /><FlyDots />
  <img v-if="s.shop.shareImage" class="share-cover" :src="s.shop.shareImage" alt="" width="300" height="300" aria-hidden="true"/>
</template>
<style scoped>.share-cover{position:fixed;left:-9999px;width:300px;height:300px}</style>
