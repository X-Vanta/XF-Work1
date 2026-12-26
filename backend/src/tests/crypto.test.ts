import { randomBytes } from 'node:crypto'
import { expect, it } from 'vitest'
import { hashPassword, verifyPassword, encrypt, decrypt, signSession, verifySession, redactSensitive } from '../infra/crypto.js'

const secret = randomBytes(32).toString('hex')
it('相同口令独立加盐，拒绝错误口令和损坏的哈希', async () => {
  const hash = await hashPassword('7291')
  expect(hash).not.toBe(await hashPassword('7291'))
  expect(await verifyPassword('7291', hash)).toBe(true)
  expect(await verifyPassword('7290', hash)).toBe(false)
  expect(await verifyPassword('7291', 'invalid')).toBe(false)
})
it('GCM 每次独立加密并验证完整性', () => {
  const value = '门店配置'
  const sealed = encrypt(value, secret)
  expect(encrypt(value, secret)).not.toBe(sealed)
  expect(decrypt(sealed, secret)).toBe(value)
  expect(() => decrypt(sealed, secret + 'x')).toThrow()
  expect(() => decrypt(sealed.slice(0, -3), secret)).toThrow()
})
it('签名会话拒绝篡改、过期、错误密钥', () => {
  const data = { role: 'kds', pinRevision: 1, exp: Date.now() + 10000 } as const
  const token = signSession(data, secret)
  expect(verifySession(token, secret)).toEqual(data)
  expect(verifySession('x' + token, secret)).toBeUndefined()
  expect(verifySession(token, secret + 'x')).toBeUndefined()
  expect(verifySession(signSession({ ...data, exp: Date.now() }, secret), secret)).toBeUndefined()
})
it('递归清除认证字段与文本中的敏感值，保留用量', () => {
  expect(redactSensitive({ apiKey: 'x', nested: [{ password: 'a', authorization: 'b', token: 'c' }],
    content: 'Bearer abc sk-xyz 13800000000', total_tokens: 20 })).toEqual({ apiKey: '****',
    nested: [{ password: '****', authorization: '****', token: '****' }], content: '*** *** ***', total_tokens: 20 })
})
