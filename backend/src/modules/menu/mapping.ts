import type { Dish as DishRow, StoreConfig } from '@prisma/client'
import type { Dish, StoreSettings } from '../../shared/types.js'

export function dishRow(dish: Dish) {
  const { category, specs, tags, ingredients, aliases, allergens, ...fields } = dish
  return { ...fields, specsJson: JSON.stringify(specs), tagsJson: JSON.stringify(tags),
    ingredientsJson: JSON.stringify(ingredients), aliasesJson: JSON.stringify(aliases),
    allergensJson: JSON.stringify(allergens) }
}

export function publicDish(row: DishRow & {category: {name: string}}): Dish {
  const { category, specsJson, tagsJson, ingredientsJson, aliasesJson, allergensJson, image, thumbnail, ...fields } = row
  return { ...fields, category: category.name, specs: JSON.parse(specsJson), tags: JSON.parse(tagsJson),
    ingredients: JSON.parse(ingredientsJson), aliases: JSON.parse(aliasesJson), allergens: JSON.parse(allergensJson),
    image: image ?? undefined, thumbnail: thumbnail ?? undefined }
}

export function publicSettings(row: StoreConfig): StoreSettings {
  const { id, kdsPinHash, kdsPinRevision, menuVersion, periodsJson, ...fields } = row
  return { ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== null)),
    periods: periodsJson ? JSON.parse(periodsJson) : undefined } as StoreSettings
}
