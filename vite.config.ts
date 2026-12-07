import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { host: true, port: 5173 },
  build: {
    target: 'es2022',
    rolldownOptions: { input: { game: 'index.html', xynova: 'xynova.html', showcase: 'showcase.html', deck: 'deck.html' } },
    chunkSizeWarningLimit: 4000,
    assetsInlineLimit: 0,
  },
  optimizeDeps: { exclude: ['@mediapipe/tasks-vision'] },
});
