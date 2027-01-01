import type { Dish } from '@xiangkou/shared'

export const FOOD_PREFS = ['不吃辣', '不要香菜', '不要葱蒜', '牙口软', '花生过敏'] as const
export type FoodPref = (typeof FOOD_PREFS)[number]

export interface PrefCheck {
  /** 是否与当前忌口冲突（应从筛选结果隐藏或降噪标注） */
  blocked: boolean
  /** 温和提示（如「可选不辣」「可备注免香菜」「软食好嚼」） */
  note: string
}

const hasWord = (list: string[], pattern: RegExp) => list.some((item) => pattern.test(item))

export function loadPrefs(): FoodPref[] {
  const raw = sessionStorage.getItem('foodPrefs') ?? ''
  const parts = raw.split('、').filter(Boolean)
  return FOOD_PREFS.filter((pref) => parts.includes(pref))
}

export function savePrefs(list: FoodPref[]) {
  if (list.length) sessionStorage.setItem('foodPrefs', list.join('、'))
  else sessionStorage.removeItem('foodPrefs')
}

export function checkDishPrefs(dish: Dish, prefs: readonly FoodPref[]): PrefCheck {
  if (!prefs.length) return { blocked: false, note: '' }
  const notes: string[] = []
  for (const pref of prefs) {
    if (pref === '花生过敏') {
      if (hasWord(dish.allergens, /花生/) || hasWord(dish.ingredients, /花生/)) {
        return { blocked: true, note: '含花生' }
      }
    } else if (pref === '不吃辣') {
      const hasNoSpicySpec = dish.specs.some((g) => g.options.some((o) => !o.soldOut && o.name === '不辣'))
      if (!['不辣', '—', ''].includes(dish.spicy)) {
        if (hasNoSpicySpec) notes.push('可选不辣')
        else return { blocked: true, note: dish.spicy }
      }
    } else if (pref === '不要香菜') {
      const hasCoriander = hasWord(dish.allergens, /香菜/) || hasWord(dish.ingredients, /香菜/)
      if (hasCoriander) {
        if (dish.category === '面食') notes.push('可免香菜')
        else return { blocked: true, note: '含香菜' }
      }
    } else if (pref === '不要葱蒜') {
      const hasAllium = hasWord(dish.allergens, /[葱蒜]/) || hasWord(dish.ingredients, /[葱蒜]/)
      if (hasAllium) {
        if (dish.category === '面食') notes.push('可备注免葱蒜')
        else return { blocked: true, note: '含葱蒜' }
      }
    } else if (pref === '牙口软') {
      if (!dish.soft) return { blocked: true, note: '偏脆耐嚼' }
      notes.push('软糯好嚼')
    }
  }
  return { blocked: false, note: notes[0] ?? '' }
}

/** 结合当前全局忌口偏好，帮顾客把详情页的规格与忌口胶囊自动预填妥当。 */
export function prefillForDish(dish: Dish, baseChoices: string[], prefs: readonly FoodPref[]) {
  const choices = [...baseChoices]
  const avoid: string[] = []
  if (prefs.includes('不吃辣')) {
    dish.specs.forEach((group, i) => {
      const mild = group.options.find((o) => !o.soldOut && o.name === '不辣')
      if (mild) choices[i] = mild.name
    })
  }
  if (dish.categoryId !== 4) {
    if (prefs.includes('不要香菜')) avoid.push('不要香菜')
    if (prefs.includes('不要葱蒜')) avoid.push('不要葱', '不要蒜')
  }
  return { choices, avoid }
}
