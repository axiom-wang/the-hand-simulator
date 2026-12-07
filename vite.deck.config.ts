// Build config for the offline customer deck (see tools/deck/package.mjs).
// One entry, no code splitting, fonts inlined, public assets packed separately.
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  publicDir: false,
  build: {
    target: 'es2022',
    outDir: 'dist-deck',
    emptyOutDir: true,
    modulePreload: false,
    assetsInlineLimit: 100_000_000,
    chunkSizeWarningLimit: 8000,
    rolldownOptions: { input: { deck: 'deck.html' } },
  },
});
