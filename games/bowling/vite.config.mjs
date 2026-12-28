import { defineConfig } from 'vite';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const repo = path.resolve(here, '../..');
const pub = path.resolve(repo, 'public');

export default defineConfig(({ command }) => ({
  root: here,
  base: command === 'build' ? '/games/bowling/play/' : '/',
  publicDir: command === 'build' ? false : pub,
  cacheDir: path.resolve(repo, 'node_modules/.vite-bowling'),
  server: {
    port: 3385,
    strictPort: true,
    fs: { allow: [repo] },
  },
  build: {
    outDir: path.resolve(pub, 'games/bowling/play'),
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 3000,
  },
}));
