import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// Modes
//   development (npm run dev)       live data through the /api proxy to the referral server on :6000
//   mock        (npm run dev:mock)  mock data, no server needed
//   preview     (npm run build:preview) mock data, hash routing, no service worker: for shareable previews
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const isPreview = env.VITE_PREVIEW === '1';

  return {
    base: isPreview ? './' : '/',
    resolve: {
    },
    plugins: [
      react(),
      VitePWA({
        disable: isPreview,
        registerType: 'prompt', // never reload mid-booking; we ask first
        injectRegister: false, // registered from src/pwa/registerSW.ts
        includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
        manifest: {
          id: '/',
          name: 'ResQ Health',
          short_name: 'ResQ',
          description: 'Book scans and lab tests, follow every booking and read your results.',
          start_url: '/?source=pwa',
          scope: '/',
          display: 'standalone',
          display_override: ['standalone'],
          orientation: 'any',
          background_color: '#F4F5FA',
          theme_color: '#181962',
          lang: 'en-NG',
          categories: ['medical', 'health', 'productivity'],
          icons: [
            { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
          shortcuts: [
            { name: 'Find a scan', short_name: 'Find', url: '/find?source=shortcut', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
            { name: 'My bookings', url: '/bookings?source=shortcut', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
          ],
        },
        workbox: {
          // Only the app's own static files are cached. Patient data from /api is never cached.
          globPatterns: ['**/*.{js,css,html,woff2,svg,png,webmanifest}'],
          // Vietnamese and Cyrillic font files load only if such text appears; no need to keep them offline.
          globIgnores: ['**/*vietnamese*', '**/*cyrillic*', '**/*greek*'],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//, /^\/auth\/handoff/],
          runtimeCaching: [],
          cleanupOutdatedCaches: true,
          clientsClaim: false,
          skipWaiting: false,
          maximumFileSizeToCacheInBytes: 2 * 1024 * 1024,
        },
        devOptions: { enabled: false },
      }),
    ],
    server: {
      host: 'localhost',
      port: 5174,
      proxy: {
        '/api': { target: env.VITE_DEV_API_TARGET || 'http://localhost:6000', changeOrigin: true, secure: false },
      },
    },
    build: {
      target: 'es2022',
      sourcemap: false, // no source in production; enable per deploy if error monitoring needs it
      chunkSizeWarningLimit: 420, // budget is 200 kB gzipped for the shell; React and the router are most of it
    },
  };
});
