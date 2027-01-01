import { createRouter, createWebHistory, type LocationQueryRaw } from 'vue-router'
import { useShop } from './store'
import { elder } from './feedback'
export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: () => import('./pages/Welcome.vue') },
    { path: '/menu', component: () => import('./pages/Menu.vue') },
    { path: '/ai', component: () => import('./pages/AiChat.vue') },
    { path: '/checkout', component: () => import('./pages/Checkout.vue') },
    { path: '/order/:orderNo', component: () => import('./pages/OrderStatus.vue') },
    { path: '/orders', component: () => import('./pages/Orders.vue') },
    { path: '/elder', component: () => import('./pages/ElderMenu.vue') },
    { path: '/elder/confirm', component: () => import('./pages/Checkout.vue') },
    { path: '/error/:type', component: () => import('./pages/ErrorPage.vue') },
    { path: '/:rest(.*)*', redirect: '/error/404' },
  ],
})
router.beforeEach((to) => {
  const s = useShop()
  if (!s.table && to.path !== '/' && !to.path.startsWith('/error'))
    return { path: '/', query: { t: to.query.t, table: to.query.table } }
  if (['/checkout', '/elder/confirm'].includes(to.path) && !s.cart.length) return s.menuPath
  if (to.path.startsWith('/elder') && !elder.value) s.mode(true, false)
  if (['/checkout', '/menu', '/ai'].includes(to.path) && elder.value) s.mode(false, false)
})
export function showSheet(key: string, value: string | number = '1') {
  const route = router.currentRoute.value
  const query = { ...route.query, [key]: String(value) }
  if (route.query[key]) return router.replace({ query })
  return router.push({ query, state: { sheet: key } })
}
export function hideSheet(key: string) {
  if (history.state?.sheet === key) {
    router.back()
    return
  }
  const query: LocationQueryRaw = { ...router.currentRoute.value.query }
  delete query[key]
  void router.replace({ query })
}
