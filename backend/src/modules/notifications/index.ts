import type { FastifyInstance, FastifyBaseLogger } from 'fastify'
import type { PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { decrypt, encrypt } from '../../infra/crypto.js'
import { maskUrl, sendCard, webhookUrl, type Card, type Channel, type FetchImpl } from '../../infra/webhook.js'
import type { Auth } from '../auth/index.js'
import type { Order, SocketPayloads } from '../../shared/types.js'
import { detail, yuan } from '../../shared/price.js'

const channels = ['wecom', 'feishu'] as const
const defaultKinds = ['新单', '叫店员', '超时'] as const
const kinds = ['新单', '叫店员', '超时', '催单'] as const
const address = z.string().trim().max(2048)
const config = z.strictObject({ wecom: address, feishu: address,
  events: z.array(z.enum(kinds)).max(4).refine(items => new Set(items).size === items.length) })
const test = z.strictObject({ kind: z.enum(channels), url: address })
const defaults = { wecomEnc: '', feishuEnc: '', eventsJson: JSON.stringify(defaultKinds) }
const tableName = (table: string) => table === 'takeaway' ? '打包' : table + ' 桌'

export class Notifications {
  private pending = new Set<Promise<void>>()
  constructor(private db: PrismaClient, private secret: string, private log: FastifyBaseLogger,
    private fetchImpl: FetchImpl = fetch) {}

  private unseal(value: string) { return value ? decrypt(value, this.secret) : '' }
  private resolve(kind: Channel, url: string, previous: string) {
    if (!url) return ''
    if (previous && url.includes('****')) {
      const saved = this.unseal(previous)
      if (url === maskUrl(kind, saved)) return saved
    }
    return webhookUrl(kind, url).href
  }
  private seal(kind: Channel, url: string, previous: string) {
    const address = this.resolve(kind, url, previous)
    if (!address) return ''
    return url.includes('****') ? previous : encrypt(address, this.secret)
  }

  async read() {
    const row = await this.db.notificationConfig.findUnique({ where: { id: 1 } }) ?? defaults
    return { wecom: maskUrl('wecom', this.unseal(row.wecomEnc)), feishu: maskUrl('feishu', this.unseal(row.feishuEnc)),
      events: JSON.parse(row.eventsJson) }
  }

  async save(body: unknown) {
    const input = config.parse(body)
    await this.db.$transaction(async tx => {
      const where = { id: 1 }
      const row = await tx.notificationConfig.findUnique({ where }) ?? defaults
      const data = { wecomEnc: this.seal('wecom', input.wecom, row.wecomEnc),
        feishuEnc: this.seal('feishu', input.feishu, row.feishuEnc), eventsJson: JSON.stringify(input.events) }
      await tx.notificationConfig.upsert({ where, create: data, update: data })
    })
  }

  async test(body: unknown) {
    const { kind, url } = test.parse(body)
    const row = await this.db.notificationConfig.findUnique({ where: { id: 1 } }) ?? defaults
    const address = this.resolve(kind, url, kind === 'wecom' ? row.wecomEnc : row.feishuEnc)
    const store = await this.db.storeConfig.findUniqueOrThrow({ where: { id: 1 }, select: { name: true } })
    await sendCard(kind, address, { title: store.name + ' · 群通知连接测试正常', lines: ['群机器人已连接'] }, this.fetchImpl)
  }

  private async dispatch(event: typeof kinds[number], card: Card) {
    const row = await this.db.notificationConfig.findUnique({ where: { id: 1 } })
    if (!row) return
    let enabled: string[] = []
    try { enabled = JSON.parse(row.eventsJson) } catch { return }
    if (!enabled.includes(event)) return
    await Promise.all(channels.map(async kind => {
      const value = kind === 'wecom' ? row.wecomEnc : row.feishuEnc
      if (!value) return
      try { await sendCard(kind, this.unseal(value), card, this.fetchImpl) }
      catch (err) { this.log.warn({ event, kind, err: err instanceof Error ? err.message : 'unknown' }, '群通知未送达') }
    }))
  }

  private enqueue(event: typeof kinds[number], card: Card) {
    const task = this.dispatch(event, card).catch(err => {
      this.log.warn({ event, err: err instanceof Error ? err.message : 'unknown' }, '无法读取群通知配置')
    })
    this.pending.add(task)
    void task.finally(() => this.pending.delete(task))
  }
  async drain() { await Promise.all(this.pending) }

  newOrder(o: Order) {
    this.enqueue('新单', { title: '新单 · ' + tableName(o.table) + ' · 取餐号 ' + o.pickupNo,
      lines: [o.orderNo + '  合计 ' + yuan(o.totalFen) + ' 元', '备注 ' + (o.remark || '无'),
        ...o.items.map(i => [i.name, '×' + i.qty, detail(i)].join(' '))] })
  }
  staff(call: SocketPayloads['staff:call']) {
    this.enqueue('叫店员', { title: '叫店员 · ' + tableName(call.table), lines: [call.orderNo ?? '请到桌边协助顾客'] })
  }
  remind(r: SocketPayloads['order:reminded']) {
    this.enqueue('催单', {
      title: '顾客催单 · ' + tableName(r.table) + ' · 取餐号 ' + r.pickupNo,
      lines: [r.orderNo, '已第 ' + r.count + ' 次催单，请后厨优先核对出餐进度'],
    })
  }
  timeout(order: Pick<Order, 'orderNo' | 'table' | 'pickupNo'>, minutes: number) {
    this.enqueue('超时', { title: '制作超时 · ' + tableName(order.table) + ' · 取餐号 ' + order.pickupNo,
      lines: [order.orderNo, '已等待 ' + minutes + ' 分钟，请尽快核对进度'] })
  }
}

export function notificationRoutes(app: FastifyInstance, auth: Auth, notifications: Notifications) {
  const admin = { onRequest: auth.requireAdmin }
  app.get('/admin/notifications', admin, () => notifications.read())
  app.put('/admin/notifications', admin, async (req, reply) => {
    await notifications.save(req.body)
    return reply.code(204).send()
  })
  app.post('/admin/notifications/test', admin, async req => {
    await notifications.test(req.body)
    return { ok: true }
  })
}
