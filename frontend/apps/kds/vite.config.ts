import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { envDir, proxy } from '../../scripts/proxy'

export default defineConfig(({ mode }) => ({
  base: '/kds/',
  plugins: [vue()],
  envDir,
  server: { proxy: proxy(mode) },
  build: { target: 'es2020' },
}))
