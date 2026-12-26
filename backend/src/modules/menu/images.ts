import { createHash, randomUUID } from 'node:crypto'
import { link, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { check } from '../../infra/errors.js'
import type { Dish } from '../../shared/types.js'

const limit = 5 * 1024 * 1024
function imageType(data: Buffer) {
  if (data.length < 12) return
  if (data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' && data.toString('ascii', 12, 16) === 'IHDR') return 'png'
  if (data.subarray(0, 3).toString('hex') === 'ffd8ff' && data.readUInt16BE(data.length - 2) === 0xffd9) return 'jpeg'
  if (data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP' &&
    data.readUInt32LE(4) + 8 === data.length) return 'webp'
}

export async function saveImages(root: string, dishes: Dish[]) {
  const files = new Map<string, Buffer>()
  for (const dish of dishes) {
    for (const field of ['image', 'thumbnail'] as const) {
      const value = dish[field]
      if (!value) continue
      if (!value.startsWith('data:')) {
        check(value.length <= 2048 && /^(?:\/[^/]|https?:\/\/)/.test(value), '图片地址格式错误')
        continue
      }
      const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value)
      check(match, '仅支持 PNG、JPEG 和 WebP 图片')
      const [, ext, base64] = match
      check(Buffer.byteLength(base64, 'base64') <= limit, '单张图片不能超过 5 MB')
      const bytes = Buffer.from(base64, 'base64')
      check(bytes.toString('base64') === base64 && imageType(bytes) === ext, '图片内容与格式不符')
      const name = dish.id + '-' + createHash('sha256').update(bytes).digest('hex') + '.' + ext
      files.set(name, bytes)
      dish[field] = '/uploads/dishes/' + name
    }
  }
  // 完整写入后再发布，不覆盖相同内容的文件，避免并发读取半张图片。
  for (const [name, data] of files) {
    const tmp = join(root, 'dishes', '.' + randomUUID())
    try {
      await writeFile(tmp, data, { flag: 'wx' })
      await link(tmp, join(root, 'dishes', name)).catch(error => {
        if (error.code !== 'EEXIST') throw error
      })
    } finally {
      await unlink(tmp).catch(error => { if (error.code !== 'ENOENT') throw error })
    }
  }
}
