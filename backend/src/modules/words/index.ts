import type { FastifyInstance } from 'fastify'
import type { PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { dictionary, findWords } from '../../shared/wordFilter.js'
import type { Dictionary } from '../../shared/types.js'
import type { Auth } from '../auth/index.js'
import type { RealtimeBridge } from '../../infra/realtimeBridge.js'
import { check } from '../../infra/errors.js'

const word = z.string().min(1).max(100).refine(s => s.trim() === s)
const rule = z.strictObject({ word, category: z.enum(['limit', 'health', 'promise', 'custom']),
  suggestion: z.string().max(500), replacement: z.string().max(500).optional(),
  builtin: z.boolean().optional(), disabled: z.boolean().optional() })
const schema = z.strictObject({ rules: z.array(rule).max(3000), whitelist: z.array(word).max(3000) })
const builtins = new Map(dictionary.rules.map(r => [r.word, r]))

function validate(input: unknown) {
  const next = schema.parse(input)
  const rules = new Map(next.rules.map(r => [r.word, r]))
  check(rules.size === next.rules.length && new Set(next.whitelist).size === next.whitelist.length, '词条不能重复')
  for (const original of builtins.values()) {
    const item = rules.get(original.word)
    check(item?.builtin && item.category === original.category && item.suggestion === original.suggestion &&
      item.replacement === original.replacement, '内置规则只允许切换启用状态', 'BUILTIN_PROTECTED')
  }
  check(next.rules.every(r => !r.builtin || builtins.has(r.word)), '自定义词不能设为内置词')
  check(dictionary.whitelist.every(w => next.whitelist.includes(w)), '内置白名单不能删除', 'BUILTIN_PROTECTED')
  return next
}

export class WordService {
  private current: Dictionary = dictionary
  constructor(private db: PrismaClient) {}

  async load() {
    const [rows, allow] = await this.db.$transaction([
      this.db.wordRule.findMany({ orderBy: { id: 'asc' } }),
      this.db.wordWhitelist.findMany({ orderBy: { id: 'asc' } }),
    ])
    this.current = validate({ rules: rows.map(({ id, replacement, ...r }) => ({ ...r, replacement: replacement ?? undefined })),
      whitelist: allow.map(w => w.word) })
  }

  get dictionary() { return this.current }

  checkText(...fields: string[]) {
    check(!fields.some(text => text && findWords(text, this.current).length),
      '描述里还有违禁词，改完才能保存', 'WORD_BLOCKED')
  }

  async save(input: unknown) {
    const next = validate(input)
    await this.db.$transaction(async tx => {
      await tx.wordRule.deleteMany({ where: { builtin: false } })
      await tx.wordWhitelist.deleteMany({ where: { builtin: false } })
      for (const disabled of [true, false]) {
        const words = next.rules.filter(r => r.builtin && !!r.disabled === disabled).map(r => r.word)
        await tx.wordRule.updateMany({ where: { builtin: true, word: { in: words } }, data: { disabled } })
      }
      const rules = next.rules.filter(r => !r.builtin)
      const allow = next.whitelist.filter(w => !dictionary.whitelist.includes(w))
      if (rules.length) await tx.wordRule.createMany({ data: rules })
      if (allow.length) await tx.wordWhitelist.createMany({ data: allow.map(word => ({ word })) })
    })
    this.current = next
  }
}

export function wordRoutes(app: FastifyInstance, words: WordService, auth: Auth, events: RealtimeBridge) {
  app.get('/words', async () => words.dictionary)
  app.put('/words', { onRequest: auth.requireAdmin }, async (req, reply) => {
    await words.save(req.body)
    events.publish('words:updated', words.dictionary)
    return reply.code(204).send()
  })
}
