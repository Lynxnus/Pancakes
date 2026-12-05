import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import pkg from './package.json' with { type: 'json' }

const BG = '#FFFFFF'
const THEME = '#FFFFFF'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',            // el usuario decide cuándo actualizar (no hay barra de URL para recargar)
      injectRegister: false,
      includeAssets: ['icons/*.png', 'splash/*.png', 'favicon.svg'],
      manifest: {
        id: '/',
        name: 'Pancakes',
        short_name: 'Pancakes',
        description: 'Las tareas de la casa, con puntos.',
        lang: 'es',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: BG,
        theme_color: THEME,
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2,svg,png}'],
        globIgnores: ['splash/**'],     // los splash los pide iOS solo al instalar
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
        // Los datos de Supabase NO pasan por el service worker: viven en la caché de React Query.
        navigateFallbackDenylist: [/^\/auth/, /^\/rest/],
      },
    }),
  ],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: {
    target: 'safari16',
    cssTarget: 'safari16',
    chunkSizeWarningLimit: 300,
    rolldownOptions: {
      output: {
        // Librerías en archivos propios: cambian poco, así una actualización de la app no las vuelve a bajar.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'router', test: /node_modules[\\/](react-router|react-router-dom)[\\/]/ },
            { name: 'supabase', test: /node_modules[\\/]@supabase[\\/]/ },
            { name: 'query', test: /node_modules[\\/]@tanstack[\\/]/ },
          ],
        },
      },
    },
  },
})
