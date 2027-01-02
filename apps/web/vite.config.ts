import { fileURLToPath } from 'node:url'
import { paraglideVitePlugin } from '@inlang/paraglide-js'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const apiTarget = process.env.API_PROXY_TARGET ?? 'http://localhost:3001'

export default defineConfig({
  plugins: [react(), paraglideVitePlugin({ project: './project.inlang' })],
  resolve: {
    alias: { '@paraglide': fileURLToPath(new URL('./paraglide', import.meta.url)) },
  },
  server: {
    port: 5173,
    strictPort: true,
    // Same-origin in dev, exactly like production (one process serves both).
    proxy: {
      '/api': { target: apiTarget, changeOrigin: false },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
})
