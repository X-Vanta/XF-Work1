import 'dotenv/config'
import { PrismaClient } from '@prisma/client'
import { execFile } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { resolve, dirname } from 'node:path'
import { createRequire } from 'node:module'
import { promisify } from 'node:util'

export function databaseUrl(input = process.env.DATABASE_URL || 'file:../data/xiangkou.db') {
  if (!input.startsWith('file:')) throw new Error('请配置 SQLite 文件路径')
  const [file, query] = input.slice(5).split('?')
  const options = new URLSearchParams(query)
  // SQLite 的连接级设置和写事务均使用同一连接。
  options.set('connection_limit', '1')
  return 'file:' + resolve('prisma', file).replaceAll('\\', '/') + '?' + options
}

async function ensureV3Schema(db: PrismaClient) {
  const columns = async (table: string) =>
    new Set((await db.$queryRawUnsafe<{ name: string }[]>(`PRAGMA table_info("${table}")`)).map(r => r.name))
  const addColumn = async (table: string, col: string, ddl: string) => {
    const cols = await columns(table)
    if (!cols.has(col)) await db.$executeRawUnsafe(`ALTER TABLE "${table}" ADD COLUMN "${col}" ${ddl}`)
  }
  await addColumn('StoreConfig', 'kdsFailedAttempts', 'INTEGER NOT NULL DEFAULT 0')
  await addColumn('StoreConfig', 'kdsLockedUntil', 'BIGINT NOT NULL DEFAULT 0')
  await addColumn('Dish', 'stock', 'INTEGER')
  await addColumn('Order', 'cancelReason', 'TEXT')
  await addColumn('Order', 'remindCount', 'INTEGER NOT NULL DEFAULT 0')
  await addColumn('Order', 'lastRemindAt', 'BIGINT')
  await addColumn('Order', 'adjustmentsJson', 'TEXT')
  await addColumn('OrderItem', 'refundedQty', 'INTEGER NOT NULL DEFAULT 0')
  await db.$executeRawUnsafe(
    'CREATE TABLE IF NOT EXISTS "RevokedSession" ("jti" TEXT NOT NULL PRIMARY KEY, "exp" BIGINT NOT NULL)',
  )
  await db.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "RevokedSession_exp_idx" ON "RevokedSession"("exp")')
}

export async function checkpointWal(db: PrismaClient, mode: 'PASSIVE' | 'TRUNCATE' = 'PASSIVE') {
  try {
    await db.$queryRawUnsafe(`PRAGMA wal_checkpoint(${mode})`)
  } catch { /* 关停或只读场景下忽略 checkpoint 异常 */ }
}

export async function openDatabase(input?: string) {
  const url = databaseUrl(input)
  await mkdir(dirname(url.slice(5).split('?')[0]), { recursive: true })
  const db = new PrismaClient({ datasourceUrl: url })
  try {
    const tables = await db.$queryRaw<{name: string}[]>`SELECT name FROM sqlite_master WHERE type='table' LIMIT 1`
    if (!tables.length) {
      // 仅在空库建表。已有数据库的结构变更通过增量迁移处理。
      const cli = resolve(dirname(createRequire(import.meta.url).resolve('prisma/package.json')), 'build/index.js')
      await promisify(execFile)(process.execPath, [cli, 'db', 'push', '--skip-generate'], {
        windowsHide: true, env: { ...process.env, DATABASE_URL: url },
      })
    } else {
      await ensureV3Schema(db)
    }
    await db.$queryRaw`PRAGMA journal_mode = WAL`
    await db.$queryRaw`PRAGMA busy_timeout = 5000`
    await db.$queryRaw`PRAGMA foreign_keys = ON`
    return db
  } catch (error) {
    await db.$disconnect()
    throw error
  }
}
