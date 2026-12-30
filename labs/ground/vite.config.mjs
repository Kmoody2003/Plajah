import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
const root = fileURLToPath(new URL('../../', import.meta.url)).replaceAll('\\', '/');
export default defineConfig({ root: root + 'labs/ground', cacheDir: 'D:/plajah-tmp/vite-ground-lab', publicDir: false, server: { host: '127.0.0.1', port: 3417, strictPort: true, fs: { allow: [root] } } });
