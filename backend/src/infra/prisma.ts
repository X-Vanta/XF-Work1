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

export async function openDatabase(input?: string) {
  const url = databaseUrl(input)
  await mkdir(dirname(url.slice(5).split('?')[0]), { recursive: true })
  const db = new PrismaClient({ datasourceUrl: url })
  try {
    const tables = await db.$queryRaw<{name: string}[]>`SELECT name FROM sqlite_master WHERE type='table' LIMIT 1`
    if (!tables.length) {
      // 仅在空库建表。已有数据库的结构变更通过部署流程处理。
      const cli = resolve(dirname(createRequire(import.meta.url).resolve('prisma/package.json')), 'build/index.js')
      await promisify(execFile)(process.execPath, [cli, 'db', 'push', '--skip-generate'], {
        windowsHide: true, env: { ...process.env, DATABASE_URL: url },
      })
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
