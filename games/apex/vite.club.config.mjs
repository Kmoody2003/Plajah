// Builds the Blue Lantern booth page (blue-lantern.html) to public/games/blue-lantern/play. It is a small bundle of its own, so it does not wait for an Apex build.
//   node node_modules/vite/bin/vite.js build --config games/apex/vite.club.config.mjs
import { defineConfig } from 'vite';
import path from 'node:path';
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
export default defineConfig({
  root: here, base: '/games/blue-lantern/play/', publicDir: false,
  build: { outDir: path.resolve(here, '../../public/games/blue-lantern/play'), emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 4000, rollupOptions: { input: { club: path.resolve(here, 'blue-lantern.html') } } },
});
