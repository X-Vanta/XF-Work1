import type { FastifyRequest } from 'fastify'
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { z } from 'zod'

export function secureCookie(value = process.env.COOKIE_SECURE ?? 'auto') {
  const mode = z.enum(['auto', 'true', 'false']).parse(value)
  return (https: boolean, forwarded?: string | string[]) => mode === 'auto' ? https || forwarded === 'https' : mode === 'true'
}

export function cookiePolicy() {
  const secure = secureCookie()
  return (req: FastifyRequest) => ({
    httpOnly: true, path: '/', sameSite: 'lax' as const,
    secure: secure(req.protocol === 'https', req.headers['x-forwarded-proto']),
  })
}

export function frontendDirectory() {
  if (z.enum(['true', 'false']).parse(process.env.SERVE_FRONTEND ?? 'true') === 'false') return
  const parent = resolve(import.meta.dirname, '..')
  const backend = existsSync(resolve(parent, 'package.json')) ? parent : resolve(parent, '..')
  return resolve(backend, process.env.FRONTEND_DIR || '../frontend/apps')
}
