import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'DaniloBot',
        short_name: 'DaniloBot',
        description: 'Denari, coppe, spade, bastoni — gioca e ricevi suggerimenti',
        lang: 'it',
        theme_color: '#14532d',
        background_color: '#0f3d22',
        display: 'standalone',
        orientation: 'portrait',
        icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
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
