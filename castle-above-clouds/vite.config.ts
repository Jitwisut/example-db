/// <reference types="vitest/config" />
import { resolve } from 'node:path'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ command, mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env }

  const hasSupabase = Boolean(env.VITE_SUPABASE_URL?.trim() && env.VITE_SUPABASE_ANON_KEY?.trim())

  // CAC-023: Prevent accidentally shipping an offline demo build to production.
  if (command === 'build') {
    const allowOffline =
      mode === 'offline' || String(env.VITE_ALLOW_OFFLINE_BUILD ?? '').toLowerCase() === 'true'
    if (!hasSupabase && !allowOffline) {
      throw new Error(
        '[CAC-023] Refusing to build production bundle without VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY. ' +
          'Set Supabase env vars for an online build, or run `npm run build:offline` / set VITE_ALLOW_OFFLINE_BUILD=true for an explicit offline demo build.',
      )
    }
  }

  return {
    plugins: [react()],
    worker: { format: 'es' },
    build: {
      target: 'es2022',
      chunkSizeWarningLimit: 600,
      rollupOptions: {
        input: {
          main: resolve(__dirname, 'index.html'),
          classic: resolve(__dirname, 'legacy/classic.html'),
        },
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/three')) return 'three'
            if (hasSupabase && id.includes('node_modules/@supabase')) return 'supabase'
            if (id.includes('node_modules/lucide-react')) return 'icons'
            if (id.includes('node_modules/react')) return 'react-vendor'
            return undefined
          },
        },
      },
    },
    test: {
      environment: 'node',
      include: ['src/**/*.test.ts'],
    },
  }
})
