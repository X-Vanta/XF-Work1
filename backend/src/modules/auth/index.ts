import { randomUUID } from 'node:crypto'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { PrismaClient, AdminUser } from '@prisma/client'
import { z } from 'zod'
import { hashPassword, verifyPassword, signSession, verifySession, type Session } from '../../infra/crypto.js'
import type { RealtimeBridge } from '../../infra/realtimeBridge.js'
import { ApiError } from '../../infra/errors.js'
import { cookiePolicy } from '../../config.js'

const day = 86400
const loginLimit = { config: { rateLimit: { max: 10, timeWindow: 60000 } } }
const login = z.strictObject({ username: z.string().trim().min(1).max(128), password: z.string().max(256),
  remember: z.boolean().default(false) })
const pinBody = z.strictObject({ pin: z.string().regex(/^\d{4}$/) })
const expired = () => new ApiError('AUTH_EXPIRED', '登录已过期，请重新登录', 401)
const denied = () => new ApiError('LOGIN_FAILED', '账号或密码错误', 401)
const locked = () => new ApiError('ACCOUNT_LOCKED', '尝试次数过多，请稍后再登录', 401)

type AdminSession = Extract<Session, {role: 'admin'}>
export function createAuth(db: PrismaClient, secret: string) {
  const authenticated = new WeakMap<FastifyRequest, AdminSession>()
  async function isRevoked(jti?: string) {
    if (!jti) return false
    return Boolean(await db.revokedSession.findUnique({ where: { jti }, select: { jti: true } }))
  }
  async function adminSession(token?: string) {
    const claims = verifySession(token, secret)
    if (claims?.role !== 'admin') return
    if (await isRevoked(claims.jti)) return
    const user = await db.adminUser.findUnique({ where: { id: claims.id }, select: { tokenVersion: true } })
    return user?.tokenVersion === claims.tokenVersion ? claims : undefined
  }
  async function isAdmin(req: FastifyRequest) {
    const claims = await adminSession(req.cookies.admin_session)
    if (!claims) return false
    authenticated.set(req, claims)
    return true
  }
  async function requireAdmin(req: FastifyRequest) {
    if (!await isAdmin(req)) throw expired()
  }
  async function kdsSession(token?: string) {
    const claims = verifySession(token, secret)
    if (claims?.role !== 'kds') return
    if (await isRevoked(claims.jti)) return
    const store = await db.storeConfig.findUnique({ where: { id: 1 }, select: { kdsPinRevision: true } })
    return store?.kdsPinRevision === BigInt(claims.pinRevision) ? claims : undefined
  }
  async function requireKdsOrAdmin(req: FastifyRequest) {
    if (!await isAdmin(req) && !await kdsSession(req.cookies.kds_session)) throw expired()
  }
  return { requireAdmin, requireKdsOrAdmin, authenticated, adminSession, kdsSession }
}
export type Auth = ReturnType<typeof createAuth>

async function authenticate(db: PrismaClient, username: string, password: string) {
  const user = await db.adminUser.findUnique({ where: { username } })
  if (!user) throw denied()
  if (user.lockedUntil > Date.now()) throw locked()
  // 慢哈希在写事务外执行，事务内重读锁定状态和版本，避免并发失败次数丢失。
  const valid = await verifyPassword(password, user.passwordHash)
  const result = await db.$transaction(async tx => {
    const current = await tx.adminUser.findUniqueOrThrow({ where: { username } })
    if (current.tokenVersion !== user.tokenVersion) throw denied()
    if (current.lockedUntil > Date.now()) throw locked()
    const failedAttempts = valid ? 0 : current.failedAttempts + 1
    const lock = failedAttempts >= 5
    return tx.adminUser.update({ where: { username }, data: {
      failedAttempts: lock ? 0 : failedAttempts, lockedUntil: lock ? Date.now() + 60000 : 0,
    } })
  })
  if (result.lockedUntil) throw locked()
  if (!valid) throw denied()
  return result
}

async function authenticateKds(db: PrismaClient, pinInput?: string) {
  const store = await db.storeConfig.findUniqueOrThrow({ where: { id: 1 } })
  if (store.kdsLockedUntil > Date.now()) throw locked()
  const valid = Boolean(pinInput && await verifyPassword(pinInput, store.kdsPinHash))
  const updated = await db.$transaction(async tx => {
    const current = await tx.storeConfig.findUniqueOrThrow({ where: { id: 1 } })
    if (current.kdsLockedUntil > Date.now()) throw locked()
    const attempts = valid ? 0 : current.kdsFailedAttempts + 1
    const lock = attempts >= 5
    return tx.storeConfig.update({
      where: { id: 1 },
      data: { kdsFailedAttempts: lock ? 0 : attempts, kdsLockedUntil: lock ? Date.now() + 60000 : 0 },
    })
  })
  if (updated.kdsLockedUntil) throw locked()
  if (!valid) throw new ApiError('LOGIN_FAILED', '后厨口令错误', 401)
  return updated
}

export function authRoutes(app: FastifyInstance, db: PrismaClient, auth: Auth, secret: string, events: RealtimeBridge) {
  const options = cookiePolicy()
  const revoke = async (claims?: Session) => {
    if (!claims?.jti) return
    await db.revokedSession.upsert({
      where: { jti: claims.jti },
      create: { jti: claims.jti, exp: claims.exp },
      update: { exp: claims.exp },
    })
  }
  const adminCookie = (req: FastifyRequest, reply: FastifyReply, { id, tokenVersion }: AdminUser, maxAge: number) => {
    const token = signSession({ role: 'admin', id, tokenVersion, exp: Date.now() + maxAge * 1000, jti: randomUUID() }, secret)
    reply.setCookie('admin_session', token, { ...options(req), maxAge })
  }
  app.post('/admin/login', loginLimit, async (req, reply) => {
    const { username, password, remember } = login.parse(req.body)
    const user = await authenticate(db, username, password)
    adminCookie(req, reply, user, remember ? day * 7 : day)
    return { ok: true }
  })
  const admin = { onRequest: auth.requireAdmin }
  app.post('/admin/logout', admin, async (req, reply) => {
    await revoke(auth.authenticated.get(req))
    reply.clearCookie('admin_session', options(req))
    return reply.code(204).send()
  })
  app.put('/admin/password', admin, async (req, reply) => {
    const { password } = z.strictObject({ password: z.string().min(6).max(256) }).parse(req.body)
    const { id, tokenVersion, exp } = auth.authenticated.get(req)!
    const passwordHash = await hashPassword(password)
    const user = await db.$transaction(async tx => {
      const changed = await tx.adminUser.updateMany({ where: { id, tokenVersion }, data: {
        passwordHash, tokenVersion: { increment: 1 }, failedAttempts: 0, lockedUntil: 0,
      } })
      if (!changed.count) throw expired()
      return tx.adminUser.findUniqueOrThrow({ where: { id } })
    })
    adminCookie(req, reply, user, Math.max(1, Math.ceil((exp - Date.now()) / 1000)))
    return reply.code(204).send()
  })
  app.post('/kds/login', loginLimit, async (req, reply) => {
    const body = pinBody.safeParse(req.body)
    const store = await authenticateKds(db, body.success ? body.data.pin : undefined)
    const token = signSession({
      role: 'kds', pinRevision: Number(store.kdsPinRevision), exp: Date.now() + day * 1000, jti: randomUUID(),
    }, secret)
    reply.setCookie('kds_session', token, { ...options(req), maxAge: day })
    return { ok: true }
  })
  app.post('/kds/logout', async (req, reply) => {
    const claims = await auth.kdsSession(req.cookies.kds_session)
    if (claims) await revoke(claims)
    reply.clearCookie('kds_session', options(req))
    return reply.code(204).send()
  })
  app.put('/kds/pin', admin, async (req, reply) => {
    const { pin } = pinBody.parse(req.body)
    const kdsPinHash = await hashPassword(pin)
    const revision = await db.$transaction(async tx => {
      const store = await tx.storeConfig.findUniqueOrThrow({ where: { id: 1 } })
      const next = Math.max(Date.now(), Number(store.kdsPinRevision) + 1)
      await tx.storeConfig.update({ where: { id: 1 }, data: {
        kdsPinHash, kdsPinRevision: next, kdsFailedAttempts: 0, kdsLockedUntil: 0,
      } })
      return next
    })
    events.publish('kds:pin', { revision: revision })
    return reply.code(204).send()
  })
}
