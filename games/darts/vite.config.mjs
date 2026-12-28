import { defineConfig } from 'vite';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const pub = path.resolve(here, '../../public');

export default defineConfig(({ command }) => ({
  root: here,
  base: command === 'build' ? '/games/darts/play/' : '/',
  publicDir: command === 'build' ? false : pub,
  cacheDir: path.resolve(here, '../../node_modules/.vite-darts'),
  server: {
    port: 3383,
    strictPort: true,
    fs: { allow: [path.resolve(here, '../..')] },
  },
  build: {
    outDir: path.resolve(pub, 'games/darts/play'),
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 3000,
  },
}));
