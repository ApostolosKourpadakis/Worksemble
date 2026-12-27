import { defineConfig, loadEnv } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// .env.local is gitignored, so a fresh clone has no Firebase settings and cannot sign anyone in.
const warnMissingFirebaseEnv = {
  name: 'worksemble-env-check',
  configResolved(config) {
    const env = loadEnv(config.mode, config.envDir || config.root, 'VITE_');
    const missing = ['VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_PROJECT_ID', 'VITE_FIREBASE_APP_ID'].filter(key => !env[key]);
    if (missing.length) {
      // Never publish a site that nobody can sign in to.
      if (config.command === 'build' && !config.build.ssr) throw new Error(`Missing ${missing.join(', ')}. Add them to .env.local before building.`);
      config.logger.warn(`\n[worksemble] Missing ${missing.join(', ')} in ${config.root}/.env.local. Sign-up and sign-in will not work.\n`);
    }
  }
};

// Installable app. Only the build's own files are cached; Auth and Firestore always use the network.
const pwa = VitePWA({
  registerType: 'prompt',
  injectRegister: null, // js/pwa.js registers it
  includeAssets: ['icons/icon.svg', 'icons/apple-touch-icon.png'],
  manifest: {
    id: '/',
    name: 'Worksemble',
    short_name: 'Worksemble',
    description: 'Onboard, train and organize your team in one place.',
    lang: 'en',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    theme_color: '#17243B',
    background_color: '#17243B',
    categories: ['business', 'productivity'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
    ]
  },
  workbox: {
    globPatterns: ['**/*.{js,css,html}'],
    navigateFallback: '/index.html',
    navigateFallbackDenylist: [/^\/__\//], // Firebase's own pages, such as password reset links
    cleanupOutdatedCaches: true
  }
});

// Worksemble frontend build.
// Vite serves the app at http://localhost:5173 in dev and emits a static bundle to dist/ for Firebase Hosting.
export default defineConfig({
  plugins: [warnMissingFirebaseEnv, pwa],
  server: {
    port: 5173,
    strictPort: false
  },
  preview: {
    port: 4173
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false // hosted source maps would publish the original source
  }
});
