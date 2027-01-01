import { createCipheriv, createDecipheriv, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'

function derive(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (error, key) => error ? reject(error) : resolve(key))
  })
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  return ['scrypt-v1', salt.toString('hex'), (await derive(password, salt)).toString('hex')].join('$')
}

export async function verifyPassword(password: string, hash: string) {
  if (!/^scrypt-v1\$[a-f0-9]{32}\$[a-f0-9]{128}$/.test(hash)) return false
  const [, salt, key] = hash.split('$')
  return timingSafeEqual(await derive(password, Buffer.from(salt, 'hex')), Buffer.from(key, 'hex'))
}

function key(secret: string, purpose: string) {
  if (Buffer.byteLength(secret) < 32) throw new Error('APP_SECRET 至少需要 32 字节')
  return createHmac('sha256', secret).update(purpose).digest()
}

export function encrypt(value: string, secret: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key(secret, 'credentials-v1'), iv)
  const bytes = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), bytes]).toString('base64url')
}

export function decrypt(value: string, secret: string) {
  const bytes = Buffer.from(value, 'base64url')
  if (bytes.length < 28 || bytes.toString('base64url') !== value) throw new Error('密文格式错误')
  const decipher = createDecipheriv('aes-256-gcm', key(secret, 'credentials-v1'), bytes.subarray(0, 12))
  decipher.setAuthTag(bytes.subarray(12, 28))
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8')
}

const positive = z.int().positive()
const jti = z.string().min(8).max(64).optional()
const session = z.discriminatedUnion('role', [
  z.strictObject({ role: z.literal('admin'), id: positive, tokenVersion: positive, exp: positive, jti }),
  z.strictObject({ role: z.literal('kds'), pinRevision: positive, exp: positive, jti }),
])
export type Session = z.infer<typeof session>

function signature(body: string, secret: string) {
  return createHmac('sha256', key(secret, 'session-v1')).update(body).digest('base64url')
}

export function signSession(claims: Session, secret: string) {
  const body = Buffer.from(JSON.stringify(session.parse(claims))).toString('base64url')
  return body + '.' + signature(body, secret)
}

export function verifySession(token: string | undefined, secret: string): Session | undefined {
  if (!token || !/^[\w-]{1,512}\.[\w-]{43}$/.test(token)) return
  const [body, mac] = token.split('.')
  if (!timingSafeEqual(Buffer.from(mac), Buffer.from(signature(body, secret)))) return
  try {
    const claims = session.parse(JSON.parse(Buffer.from(body, 'base64url').toString('utf8')))
    if (claims.exp > Date.now()) return claims
  } catch { return }
}

export function redactSensitive(input: unknown): unknown {
  if (typeof input === 'string') return input.replace(
    /https:\/\/(?:qyapi\.weixin\.qq\.com|open\.feishu\.cn|open\.larksuite\.com)\/\S+|Bearer\s+\S+|sk-[\w-]+|1\d{10}/gi, '***')
  if (Array.isArray(input)) return input.map(redactSensitive)
  if (input && typeof input === 'object') return Object.fromEntries(Object.entries(input).map(([k, v]) =>
    [k, /authorization|api.?key|secret|password|token(?!s$)|cookie|webhook|passphrase|wecom|feishu|pin$/i.test(k)
      ? '****' : redactSensitive(v)]))
  return input
}
