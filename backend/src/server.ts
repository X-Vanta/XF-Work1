import { buildApp } from './app.js'

try {
  const app = await buildApp({ logger: true })
  const stop = async () => { await app.close() }
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
  try {
    await app.listen({ host: process.env.HOST ?? '127.0.0.1', port: Number(process.env.PORT ?? 5173) })
  } catch (error) {
    await stop()
    throw error
  }
} catch (error) {
  const detail = error instanceof Error ? error.message : String(error)
  console.error('服务启动失败，请检查端口、数据库路径、APP_SECRET 和门店初始化配置：' + detail)
  process.exitCode = 1
}
