import type { FastifyInstance } from 'fastify'
import type { PrismaClient, Prisma } from '@prisma/client'
import { z } from 'zod'
import type { Menu } from '../../shared/types.js'
import { ApiError, check } from '../../infra/errors.js'
import type { RealtimeBridge } from '../../infra/realtimeBridge.js'
import type { Auth } from '../auth/index.js'
import type { WordService } from '../words/index.js'
import { dishRow, publicDish, publicSettings } from './mapping.js'
import { cleanupOrphanImages, saveImages } from './images.js'
import { id, dishSchema, menuSchema, settingsSchema, unique, validateDish, validateSettings } from './validation.js'

const store = { id: 1 }
const increment = { menuVersion: { increment: 1 } }
const orderBy = [{ sort: 'asc' }, { id: 'asc' }] as const
const active = ['submitted', 'received', 'cooking', 'ready']
const include = { category: { select: { name: true } } }
const businessDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' })
const kdsSoldOutBody = z.strictObject({ soldOut: z.boolean() })

async function readMenu(tx: Prisma.TransactionClient): Promise<Menu> {
  const config = await tx.storeConfig.findUniqueOrThrow({ where: store })
  const categories = await tx.category.findMany({ orderBy: [...orderBy] })
  const dishes = await tx.dish.findMany({ orderBy: [...orderBy], include })
  const tables = await tx.diningTable.findMany({ orderBy: [...orderBy], select: { id: true, enabled: true } })
  return { categories, dishes: dishes.map(publicDish), tables, settings: publicSettings(config), version: config.menuVersion }
}

async function replaceMenu(tx: Prisma.TransactionClient, input: unknown, words: WordService, root: string) {
  const { categories, dishes, tables, expectedVersion } = menuSchema.parse(input)
  if (expectedVersion !== undefined) {
    const current = await tx.storeConfig.findUniqueOrThrow({ where: store, select: { menuVersion: true } })
    if (current.menuVersion !== expectedVersion) {
      throw new ApiError('VERSION_CONFLICT', '菜单已被其他终端更新，请刷新后再保存', 409)
    }
  }
  const categoryIds = categories.map(c => c.id)
  const tableIds = tables.map(t => t.id)
  unique(categoryIds, '分类编号重复')
  unique(categories.map(c => c.name), '分类名称重复')
  unique(tableIds, '桌号重复')
  unique(dishes.map(d => d.id), '菜品编号重复')
  unique(dishes.map(d => d.name), '已经有叫这个名字的菜了')
  check(!await tx.dish.findFirst({ where: { categoryId: { notIn: categoryIds } } }),
    '请先移走该分类下的菜品', 'CATEGORY_IN_USE')
  const removed = await tx.diningTable.findMany({ where: { id: { notIn: tableIds } } })
  if (removed.length) {
    check(!await tx.order.findFirst({ where: { table: { in: removed.map(t => t.id) }, status: { in: active } } }),
      '该桌台还有进行中的订单', 'TABLE_IN_USE')
  }
  for (const c of categories) words.checkText(c.name)
  for (const dish of dishes) {
    check(categoryIds.includes(dish.categoryId), '菜品所属分类不存在')
    if (dish.stock === 0) dish.soldOut = true
    validateDish(dish, words)
  }
  await saveImages(root, dishes)
  // 订单独立保存成交快照。整包替换允许同一事务内互换菜名，保留前端编号和排序。
  await tx.dish.deleteMany()
  await tx.category.deleteMany()
  await tx.diningTable.deleteMany()
  if (categories.length) await tx.category.createMany({ data: categories })
  if (dishes.length) await tx.dish.createMany({ data: dishes.map(dishRow) })
  if (tables.length) await tx.diningTable.createMany({ data: tables.map((t, sort) => ({ ...t, sort })) })
  const updated = await tx.storeConfig.update({ where: store, data: increment, select: { menuVersion: true } })
  return { ...updated, dishes }
}

export function menuRoutes(app: FastifyInstance, db: PrismaClient, auth: Auth, words: WordService,
  events: RealtimeBridge, root: string) {
  const admin = { onRequest: auth.requireAdmin }
  const kitchen = { onRequest: auth.requireKdsOrAdmin }
  const imageRequest = { ...admin, bodyLimit: 20 * 1024 * 1024 }
  app.get('/menu', () => db.$transaction(readMenu))
  app.get('/menu/hot', async () => {
    const bizDate = businessDate.format(new Date()).replaceAll('-', '')
    const rows = await db.orderItem.groupBy({ by: ['dishId'], _sum: { qty: true, refundedQty: true },
      where: { order: { bizDate, status: { not: 'cancelled' } } } })
    return Object.fromEntries(rows
      .map(row => [row.dishId, Math.max(0, (row._sum.qty ?? 0) - (row._sum.refundedQty ?? 0))] as const)
      .filter(([, n]) => n > 0))
  })
  app.patch<{ Params: { id: string } }>('/dishes/:id', imageRequest, async req => {
    const dishId = id.parse(Number(req.params.id))
    const patch = dishSchema.partial().parse(req.body)
    check(Object.keys(patch).length && (patch.id === undefined || patch.id === dishId), '请检查菜品编号及修改内容')
    const result = await db.$transaction(async tx => {
      const where = { id: dishId }
      const row = await tx.dish.findUnique({ where, include })
      if (!row) throw new ApiError('DISH_NOT_FOUND', '未找到该菜品', 404)
      const dish = { ...publicDish(row), ...patch }
      if (patch.stock === 0 && patch.soldOut === undefined) dish.soldOut = true
      else if (typeof patch.stock === 'number' && patch.stock > 0 && row.stock === 0 && patch.soldOut === undefined) dish.soldOut = false
      validateDish(dish, words)
      check(await tx.category.findUnique({ where: { id: dish.categoryId } }), '菜品所属分类不存在')
      check(!await tx.dish.findFirst({ where: { name: dish.name, id: { not: dishId } } }), '已经有叫这个名字的菜了')
      await saveImages(root, [dish])
      const updated = await tx.dish.update({ where, data: dishRow(dish), include })
      await tx.storeConfig.update({ where: store, data: increment })
      return publicDish(updated)
    })
    events.publish('menu:dish_updated', result)
    return result
  })
  app.patch<{ Params: { id: string } }>('/kds/dishes/:id/sold-out', kitchen, async req => {
    const dishId = id.parse(Number(req.params.id))
    const { soldOut } = kdsSoldOutBody.parse(req.body)
    const result = await db.$transaction(async tx => {
      const where = { id: dishId }
      const row = await tx.dish.findUnique({ where, include })
      if (!row) throw new ApiError('DISH_NOT_FOUND', '未找到该菜品', 404)
      const nextStock = !soldOut && row.stock === 0 ? null : row.stock
      const updated = await tx.dish.update({ where, data: { soldOut, stock: nextStock }, include })
      await tx.storeConfig.update({ where: store, data: increment })
      return publicDish(updated)
    })
    events.publish('menu:dish_updated', result)
    return result
  })
  app.put('/menu', imageRequest, async (req, reply) => {
    const result = await db.$transaction(tx => replaceMenu(tx, req.body, words, root))
    void cleanupOrphanImages(root, result.dishes)
    events.publish('menu:reload', { version: result.menuVersion })
    return reply.code(204).send()
  })
  app.patch('/settings', admin, async req => {
    const { periods, ...patch } = settingsSchema.parse(req.body)
    const settings = await db.$transaction(async tx => {
      const current = publicSettings(await tx.storeConfig.findUniqueOrThrow({ where: store }))
      validateSettings({ ...current, ...patch, periods: periods ?? current.periods }, words)
      return publicSettings(await tx.storeConfig.update({ where: store, data: {
        ...patch, periodsJson: JSON.stringify(periods), ...increment,
      } }))
    })
    events.publish('store:status', settings)
    return settings
  })
}
