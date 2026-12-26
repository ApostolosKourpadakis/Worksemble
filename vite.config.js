import { defineConfig } from 'vite';

// Worksemble frontend build.
// Vite serves the app at http://localhost:5173 in dev and emits a static bundle to dist/ for Firebase Hosting.
export default defineConfig({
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
    sourcemap: true
  }
});
