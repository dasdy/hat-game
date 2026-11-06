import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// Dev ports. `make dev HAT_BE_PORT=9000 HAT_FE_PORT=3000` sets both; the proxy follows the backend.
const bePort = process.env.HAT_BE_PORT ?? '8080'
const fePort = Number(process.env.HAT_FE_PORT ?? '5173')

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: false,
      injectRegister: 'auto',
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/api/, /^\/ws/],
      },
    }),
  ],
  build: {
    outDir: '../server/static',
    emptyOutDir: true,
  },
  server: {
    port: fePort,
    strictPort: true,
    proxy: {
      '/api': `http://localhost:${bePort}`,
      '/ws': { target: `ws://localhost:${bePort}`, ws: true },
    },
  },
})
