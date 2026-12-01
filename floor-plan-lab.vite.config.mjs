// Standalone dev server for the Floor Plan Builder (no Express/Firebase boot):
//   npm run lab:floorplan  ->  http://127.0.0.1:3162/floor-plan-lab.html
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  cacheDir: 'node_modules/.vite-floor-plan-lab',
  plugins: [react(), tailwindcss()],
  optimizeDeps: { entries: ['floor-plan-lab.html'] },
  server: { host: '127.0.0.1', port: 3162, strictPort: true, hmr: false, watch: null },
});
