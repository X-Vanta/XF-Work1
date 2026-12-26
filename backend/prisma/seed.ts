import type { PrismaClient } from '@prisma/client'
import { pathToFileURL } from 'node:url'
import { z } from 'zod'
import { hashPassword } from '../src/infra/crypto.js'
import { openDatabase } from '../src/infra/prisma.js'
import { dishRow } from '../src/modules/menu/mapping.js'
import { categories, tables, settings, initialMenu } from '../src/shared/initialMenu.js'
import { dictionary } from '../src/shared/wordFilter.js'

export async function ensureSeeded(prisma: PrismaClient) {
  await prisma.$transaction(async db => {
    const production = process.env.NODE_ENV === 'production'
    const store = await db.storeConfig.findUnique({ where: { id: 1 } })
    if (!store) {
      const pin = z.string().regex(/^\d{4}$/).parse(process.env.INIT_KDS_PIN ?? '1234')
      if (production && pin === '1234') throw new Error('请设置独立的 INIT_KDS_PIN')
      const { periods, ...fields } = settings
      await db.storeConfig.create({ data: { ...fields, periodsJson: JSON.stringify(periods),
        kdsPinHash: await hashPassword(pin), kdsPinRevision: Date.now() } })
    }
    if (!await db.adminUser.count()) {
      const username = z.string().trim().min(1).max(128).parse(process.env.INIT_ADMIN_USER ?? 'admin')
      const password = z.string().min(6).max(256).parse(process.env.INIT_ADMIN_PASS ?? '123456')
      if (production && password === '123456') throw new Error('请设置独立的 INIT_ADMIN_PASS')
      await db.adminUser.create({ data: { username, passwordHash: await hashPassword(password) } })
    }
    // 门店已编辑过菜单时，保留店主主动清空的菜品或桌台。
    if (!store || store.menuVersion === 1) {
      if (!await db.category.count()) await db.category.createMany({ data: categories })
      if (!await db.dish.count()) await db.dish.createMany({ data: initialMenu.map(dishRow) })
      if (!await db.diningTable.count()) await db.diningTable.createMany({ data: tables.map((t, sort) => ({ ...t, sort })) })
    }
    // 为已有数据库里尚未配置图片的初始菜品自动补图，不覆盖店主自行上传的图片。
    for (const dish of initialMenu) {
      if (!dish.image) continue
      await db.dish.updateMany({
        where: { id: dish.id, OR: [{ image: null }, { image: '' }] },
        data: { image: dish.image, thumbnail: dish.thumbnail ?? dish.image },
      })
    }
    if (!await db.wordRule.count()) await db.wordRule.createMany({ data: dictionary.rules })
    if (!await db.wordWhitelist.count()) await db.wordWhitelist.createMany({
      data: dictionary.whitelist.map(word => ({ word, builtin: true })),
    })
  }, { timeout: 15000 })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = await openDatabase()
  try { await ensureSeeded(db) } finally { await db.$disconnect() }
}
