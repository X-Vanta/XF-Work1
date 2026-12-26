import { ref, shallowRef } from 'vue'
import { t, type TextKey, type Params } from '@xiangkou/shared'
export const elder = ref(localStorage.mode === 'elder')
export const tr = (key: TextKey, params?: Params) => t(key, params, elder.value)
export const reduced = matchMedia('(prefers-reduced-motion: reduce)')
export const keyboard = ref(false)
export const toastState = shallowRef<{ text: string; ok: boolean; undo?: () => void }>()
let timer = 0
export function toast(text: string, ok = false, undo?: () => void) {
  clearTimeout(timer)
  toastState.value = { text, ok, undo }
  timer = window.setTimeout(
    () => {
      toastState.value = undefined
    },
    undo ? 5000 : 1800,
  )
}
export const dialog = shallowRef<{
  text: string
  confirm: string
  cancel: string
  sub: string
  answer: (ok: boolean) => void
}>()
export function ask(text: string, confirm = tr('common.confirm'), cancel = tr('common.cancel'), sub = '') {
  return new Promise<boolean>((resolve) => {
    dialog.value = {
      text,
      confirm,
      cancel,
      sub,
      answer(ok) {
        dialog.value = undefined
        resolve(ok)
      },
    }
  })
}
export const clock = (at?: number) => (at ? new Date(at).toTimeString().slice(0, 5) : '')
