// Chopsticks play-tests: dev server without HMR so concurrent edits elsewhere can't reload a run.
// npx vite --config tools/chop/vite.config.mjs --port 5178 --host 127.0.0.1
import { defineConfig } from 'vite';
export default defineConfig({
  root: process.cwd(),
  base: './',
  server: { hmr: false },
  optimizeDeps: { exclude: ['@mediapipe/tasks-vision'] },
});
