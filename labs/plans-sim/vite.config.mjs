// npx vite --config labs/plans-sim/vite.config.mjs  ->  http://127.0.0.1:3434/labs/plans-sim/index.html
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { watchIgnored } from '../../vite.watch-ignore.mjs';
export default defineConfig({
  root: path.resolve('.'), cacheDir: 'node_modules/.vite-plans-sim', plugins: [react()], resolve: { alias: { '@': path.resolve('.') }, dedupe: ['react', 'react-dom', 'three'] }, worker: { format: 'es' }, publicDir: false,
  optimizeDeps: { entries: ['labs/plans-sim/index.html'], include: ['three', 'three/webgpu', 'three/tsl', 'three/addons/objects/SkyMesh.js', 'three/addons/environments/RoomEnvironment.js', 'three/addons/utils/BufferGeometryUtils.js'] },
  server: { host: '127.0.0.1', port: 3434, strictPort: true, hmr: false, fs: { strict: false }, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/scripts/**'] } },
});
