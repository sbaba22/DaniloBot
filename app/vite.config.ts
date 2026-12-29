import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        importScripts: ['/push-sw.js'],
        // Le immagini di mazzi e dorsi non sono nel precache: si scaricano solo quando servono.
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/decks/') || url.pathname.startsWith('/backs/'),
            handler: 'CacheFirst',
            options: { cacheName: 'decks', expiration: { maxEntries: 200 } },
          },
        ],
      },
      manifest: {
        name: 'DaniloBot',
        short_name: 'DaniloBot',
        description: 'Denari, coppe, spade, bastoni — gioca e ricevi suggerimenti',
        lang: 'it',
        theme_color: '#14532d',
        background_color: '#0f3d22',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
    }),
  ],
  worker: { format: 'es' },
  server: {
    // In sviluppo il server di gioco gira a parte sulla porta 3000.
    proxy: {
      '/ws': { target: 'ws://localhost:3000', ws: true },
      '/api': 'http://localhost:3000',
    },
  },
});
