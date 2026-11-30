// Guitar play-tests: dev server without HMR/file watching so concurrent edits elsewhere can't reload a run.
// npx vite --config tools/vite-guitar.config.mjs --port 5175 --host 127.0.0.1
import { defineConfig } from 'vite';
export default defineConfig({
  root: process.cwd(),
  base: './',
  server: { hmr: false },
  optimizeDeps: { exclude: ['@mediapipe/tasks-vision'] },
});
