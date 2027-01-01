import type { Dish as DishRow, StoreConfig } from '@prisma/client'
import type { Dish, StoreSettings } from '../../shared/types.js'

function parseJson<T>(raw: string, fallback: T): T {
  try { return JSON.parse(raw) as T } catch { return fallback }
}

export function dishRow(dish: Dish) {
  const { category, specs, tags, ingredients, aliases, allergens, stock, ...fields } = dish
  return {
    ...fields,
    stock: stock === undefined ? null : stock,
    specsJson: JSON.stringify(specs),
    tagsJson: JSON.stringify(tags),
    ingredientsJson: JSON.stringify(ingredients),
    aliasesJson: JSON.stringify(aliases),
    allergensJson: JSON.stringify(allergens),
  }
}

export function publicDish(row: DishRow & { category: { name: string } }): Dish {
  const {
    category, specsJson, tagsJson, ingredientsJson, aliasesJson, allergensJson,
    image, thumbnail, stock, ...fields
  } = row
  return {
    ...fields,
    category: category.name,
    specs: parseJson(specsJson, []),
    tags: parseJson(tagsJson, []),
    ingredients: parseJson(ingredientsJson, []),
    aliases: parseJson(aliasesJson, []),
    allergens: parseJson(allergensJson, []),
    ...(stock !== null && stock !== undefined ? { stock } : {}),
    image: image ?? undefined,
    thumbnail: thumbnail ?? undefined,
  }
}

export function publicSettings(row: StoreConfig): StoreSettings {
  const {
    id, kdsPinHash, kdsPinRevision, kdsFailedAttempts, kdsLockedUntil,
    menuVersion, periodsJson, ...fields
  } = row
  return {
    ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== null)),
    periods: periodsJson ? parseJson(periodsJson, undefined) : undefined,
  } as StoreSettings
}
