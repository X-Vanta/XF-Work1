import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import serveStatic from '@fastify/static'
import type { FastifyInstance, FastifyReply } from 'fastify'

const escapeHtml = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')

async function customerPage(app: FastifyInstance, html: string) {
  const store = await app.prisma.storeConfig.findUniqueOrThrow({ where: { id: 1 },
    select: { name: true, shareTitle: true, shareText: true, shareImage: true } })
  const fields = { title: store.shareTitle || store.name, description: store.shareText, image: store.shareImage }
  const tags = Object.entries(fields).map(([key, value]) =>
    '<meta property="og:' + key + '" content="' + escapeHtml(value || '') + '">')
  return html.replace(/<title>.*?<\/title>/is, () =>
    ['<title>' + escapeHtml(store.name) + '</title>', ...tags].join('\n'))
}

export async function frontendRoutes(app: FastifyInstance, directory: string) {
  for (const name of ['admin', 'kds', 'customer']) {
    const root = join(directory, name, 'dist')
    const indexPath = join(root, 'index.html')
    const prefix = name === 'customer' ? '/' : '/' + name + '/'
    let cachedHtml: string
    let cachedMtime = 0
    try {
      const info = await stat(indexPath)
      cachedHtml = await readFile(indexPath, 'utf8')
      cachedMtime = info.mtimeMs
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
      throw error
    }
    const readHtml = async () => {
      try {
        const info = await stat(indexPath)
        if (info.mtimeMs !== cachedMtime) {
          cachedHtml = await readFile(indexPath, 'utf8')
          cachedMtime = info.mtimeMs
        }
      } catch { /* 保留上一次可用 HTML */ }
      return cachedHtml
    }
    // 动态托管 assets 子目录，避免重新构建前端后旧 hash 404；同时不注册根通配符，不干扰接口与上传目录。
    await app.register(serveStatic, {
      root: join(root, 'assets'),
      prefix: prefix + 'assets/',
      decorateReply: false,
      wildcard: true,
      index: false,
      dotfiles: 'deny',
      cacheControl: false,
      setHeaders(res, file) {
        const hashed = /-[\w-]{8,}\.\w+$/.test(file)
        res.setHeader('Cache-Control', hashed ? 'public, max-age=31536000, immutable' : 'no-cache')
      },
    })
    await app.register(serveStatic, {
      root,
      prefix,
      decorateReply: false,
      wildcard: false,
      index: false,
      dotfiles: 'deny',
      cacheControl: false,
      globIgnore: ['index.html', 'assets{,/**}', ...(name === 'customer' ? ['{api,socket.io,uploads,admin,kds}{,/**}'] : [])],
      setHeaders(res) {
        res.setHeader('Cache-Control', 'no-cache')
      },
    })
    const page = async (_: unknown, reply: FastifyReply) => {
      reply.header('Cache-Control', 'no-cache').type('text/html; charset=utf-8')
      const html = await readHtml()
      return name === 'customer' ? customerPage(app, html) : html
    }
    if (name === 'customer') {
      for (const path of ['/', '/index.html', '/menu', '/ai', '/elder', '/elder/confirm', '/checkout', '/order/*', '/orders', '/error/*']) {
        if (!app.hasRoute({ method: 'GET', url: path })) app.get(path, page)
      }
    } else {
      app.get('/' + name, (req, reply) => reply.redirect(prefix + req.url.slice(name.length + 1), 302))
      app.get(prefix + '*', page)
    }
  }
}
