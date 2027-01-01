import type { CartItem, Category, Dish } from '@xiangkou/shared'

/**
 * 搭配建议：只提不在购物车里、且与已点菜品不同类的配菜或饮品。
 * 菜单按「主菜在前、配菜饮品在后」排列，所以从末尾两个分类里挑；主菜类不参与。
 * withDish 用于菜品详情：这道菜所属的分类视为已经有了，不再推荐同类。
 */
export function pairingsFor(
  cart: CartItem[],
  dishes: Dish[],
  groups: Category[],
  limit = 1,
  withDish?: Dish,
): Dish[] {
  const [side, drink] = groups.slice(-2).map((g) => g.id)
  if (side === undefined || drink === undefined) return []
  const inCart = new Set(cart.map((i) => i.dishId))
  const filled = new Set(cart.map((i) => dishes.find((d) => d.id === i.dishId)?.categoryId))
  if (withDish) filled.add(withDish.categoryId)
  const pick = (groupId: number) =>
    dishes.find((d) => d.categoryId === groupId && !d.soldOut && d.image && !inCart.has(d.id) && d.id !== withDish?.id)
  const out: Dish[] = []
  if (!filled.has(side)) {
    const found = pick(side)
    if (found) out.push(found)
  }
  if (!filled.has(drink) && out.length < limit) {
    const found = pick(drink)
    if (found) out.push(found)
  }
  return out.slice(0, limit)
}

/** 多规格的菜需要先选规格，不能一步直加。 */
export const needsSpec = (dish: Dish) => dish.specs.some((group) => group.options.length > 1)
