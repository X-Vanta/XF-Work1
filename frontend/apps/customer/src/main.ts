import { createApp, nextTick } from 'vue'
import { createPinia } from 'pinia'
import 'vant/es/popup/style/index'
import '@xiangkou/shared/styles/tokens.css'
import '@xiangkou/shared/styles/vant-theme.css'
import './styles.css'
import { router } from './router'
import App from './App.vue'
import { elder, keyboard } from './feedback'
import { useShop } from './store'
document.documentElement.classList.toggle('elder', elder.value)
function viewport() {
  const v = window.visualViewport
  if (!v) return
  keyboard.value = innerHeight - v.height > 110
  document.documentElement.style.setProperty('--viewport', v.height + 'px')
  document.documentElement.style.setProperty('--offset', v.offsetTop + 'px')
  if (keyboard.value) document.activeElement?.scrollIntoView({ block: 'center' })
}
window.visualViewport?.addEventListener('resize', viewport)
window.visualViewport?.addEventListener('scroll', viewport)
viewport()
const pinia = createPinia()
const app = createApp(App).use(pinia).use(router)
const splashAt = (window as unknown as { __splashAt?: number }).__splashAt ?? performance.now()
// 开屏停留到盖章动画播完再撤，首屏就绪后立即跳转，不额外等待
const splashMin = 600
function leaveSplash(name: string) {
  const splash = document.getElementById('splash')
  if (!splash || splash.classList.contains('is-leaving')) return
  const title = document.getElementById('splash-name')
  if (title && name) {
    title.textContent = name
    const chars = Array.from(name)
    splash.querySelectorAll('svg text').forEach((node,index) => { node.textContent = chars[index] ?? '' })
  }
  splash.classList.add('is-leaving')
  window.setTimeout(() => splash.remove(), 320)
}
void router.isReady().then(async () => {
  app.mount('#app')
  const s = useShop(pinia)
  await Promise.race([s.ready, new Promise((ok) => window.setTimeout(ok, 5000))])
  await nextTick()
  window.setTimeout(
    () =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => leaveSplash(s.shop.name)),
      ),
    Math.max(0, splashMin - (performance.now() - splashAt)),
  )
})
