// Test-only dev server without HMR (so concurrent edits don't reload a running play-test).
// npx vite --config tools/vite-nohmr.config.mjs --port 5174 --host 127.0.0.1
import { defineConfig } from 'vite';
export default defineConfig({
  root: process.cwd(),
  base: './',
  server: { hmr: false },
  optimizeDeps: { exclude: ['@mediapipe/tasks-vision'] },
});
