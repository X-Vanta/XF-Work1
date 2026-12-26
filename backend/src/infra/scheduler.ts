import type { PrismaClient } from '@prisma/client'
import type { FastifyBaseLogger } from 'fastify'
import type { RealtimeBridge } from './realtimeBridge.js'
import type { Notifications } from '../modules/notifications/index.js'
import { publicSettings } from '../modules/menu/mapping.js'
import { pending } from '../modules/orders/queue.js'
import { readyWait, type Orders } from '../modules/orders/service.js'

export class Scheduler {
  private timer?: NodeJS.Timeout
  private running?: Promise<void>
  constructor(private db: PrismaClient, private orders: Orders, private notifications: Notifications,
    private events: RealtimeBridge, private log: FastifyBaseLogger) {}

  start() {
    if (this.timer) return
    this.timer = setInterval(() => {
      if (this.running) return
      this.running = this.runSchedulerTick().catch(() => { this.log.error('门店定时任务执行失败') })
        .finally(() => { this.running = undefined })
    }, 30000)
    this.timer.unref()
  }
  async stop() {
    clearInterval(this.timer)
    this.timer = undefined
    await this.running
  }

  async runSchedulerTick(now = Date.now()) {
    const { changed, ready, alerts } = await this.db.$transaction(async tx => {
      const store = await tx.storeConfig.findUniqueOrThrow({ where: { id: 1 } })
      const { automatic, periods, urgentMinutes } = publicSettings(store)
      let changed
      if (automatic && periods?.length) {
        const time = new Date(now).toTimeString().slice(0, 5)
        const open = periods.some(p => p.start <= time && time < p.end)
        if (open !== store.open) {
          changed = publicSettings(await tx.storeConfig.update({ where: { id: 1 },
            data: { open, menuVersion: { increment: 1 } } }))
        }
      }
      const ready = await tx.order.findMany({ where: { status: 'ready' },
        select: { orderNo: true, timelineJson: true } })
      const alerts = await tx.order.updateManyAndReturn({ where: { status: { in: pending }, timeoutNotified: false,
        createdAt: { lte: now - urgentMinutes * 60000 } }, data: { timeoutNotified: true },
        select: { orderNo: true, pickupNo: true, table: true, createdAt: true } })
      return { changed, ready, alerts }
    })
    if (changed) this.events.publish('store:status', changed)
    for (const row of alerts) this.notifications.timeout(row, Math.floor((now - Number(row.createdAt)) / 60000))
    for (const row of ready) {
      if (now - JSON.parse(row.timelineJson).ready >= readyWait) await this.orders.completeReady(row.orderNo, now)
    }
  }
}
