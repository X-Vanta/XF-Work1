import { loadEnv } from 'vite'
import { fileURLToPath } from 'node:url'

export const envDir = fileURLToPath(new URL('../', import.meta.url))
export function proxy(mode: string) {
  const target = loadEnv(mode, envDir).VITE_BACKEND_ORIGIN || 'http://127.0.0.1:5173'
  return { '/api': { target }, '/socket.io': { target, ws: true }, '/uploads': { target }, '/dishes': { target } }
}
