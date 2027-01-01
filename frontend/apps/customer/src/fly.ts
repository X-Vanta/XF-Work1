import { ref } from 'vue'
import { elder, reduced } from './feedback'

export interface FlyDot {
  id: number
  x: number
  y: number
  scale: number
  opacity: number
}

export const flyDots = ref<FlyDot[]>([])
export const bagBump = ref(0)

let nextId = 1
let lastPointer: { x: number; y: number; at: number } | undefined

if (typeof window !== 'undefined') {
  const capture = (e: PointerEvent) => {
    lastPointer = { x: e.clientX, y: e.clientY, at: performance.now() }
  }
  window.addEventListener('pointerdown', capture, { capture: true, passive: true })
}

export function triggerBagBump() {
  bagBump.value++
}

/** 从最近点击处抛出一颗朱砂小点落入底栏餐袋，落袋时触发餐袋轻弹。 */
export function launchFly(from?: { x: number; y: number }) {
  if (typeof window === 'undefined' || elder.value || reduced.matches) {
    triggerBagBump()
    return
  }
  const target = document.querySelector<HTMLElement>('[data-cart-bag]')
  if (!target) {
    triggerBagBump()
    return
  }
  const rect = target.getBoundingClientRect()
  if (!rect.width && !rect.height) {
    triggerBagBump()
    return
  }
  const fresh = lastPointer && performance.now() - lastPointer.at < 900 ? lastPointer : undefined
  const origin = from ?? fresh
  if (!origin) {
    triggerBagBump()
    return
  }
  const endX = rect.left + rect.width / 2
  const endY = rect.top + rect.height / 2
  if (Math.hypot(endX - origin.x, endY - origin.y) < 36) {
    triggerBagBump()
    return
  }
  if (flyDots.value.length >= 6) flyDots.value.shift()
  const id = nextId++
  const dot: FlyDot = { id, x: origin.x, y: origin.y, scale: 1, opacity: 1 }
  flyDots.value.push(dot)

  // 二阶贝塞尔控制点：在起点与终点之间轻挑向上，呈现柔和抛物线
  const ctrlX = (origin.x + endX) / 2
  const ctrlY = Math.min(origin.y, endY) - Math.min(96, Math.max(44, Math.abs(endX - origin.x) * 0.35))
  const startAt = performance.now()
  const duration = 400

  function frame(now: number) {
    const raw = Math.min(1, (now - startAt) / duration)
    // ease-in-out cubic 偏快收尾，入袋干脆利落
    const t = raw < 0.5 ? 2 * raw * raw : 1 - Math.pow(-2 * raw + 2, 2) / 2
    const inv = 1 - t
    const x = inv * inv * origin!.x + 2 * inv * t * ctrlX + t * t * endX
    const y = inv * inv * origin!.y + 2 * inv * t * ctrlY + t * t * endY
    const current = flyDots.value.find((item) => item.id === id)
    if (!current) return
    current.x = x
    current.y = y
    current.scale = 1.05 - 0.45 * raw
    current.opacity = raw > 0.82 ? Math.max(0, (1 - raw) / 0.18) : 1
    if (raw < 1) {
      requestAnimationFrame(frame)
    } else {
      flyDots.value = flyDots.value.filter((item) => item.id !== id)
      triggerBagBump()
    }
  }
  requestAnimationFrame(frame)
}
