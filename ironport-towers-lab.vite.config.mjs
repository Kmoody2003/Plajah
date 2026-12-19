// Ironport 100-Tower Showcase & Architecture Council Lab
//   npx vite --config ironport-towers-lab.vite.config.mjs -> http://127.0.0.1:3234/
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { watchIgnored } from './vite.watch-ignore.mjs';

export default defineConfig({
  cacheDir: 'node_modules/.vite-ironport-towers-lab',
  plugins: [
    {
      name: 'stub-pwa-register',
      resolveId: (id) => (id === 'virtual:pwa-register' ? 'virtual-pwa-stub' : null),
      load: (id) => (id === 'virtual-pwa-stub' ? 'export const registerSW = () => () => {};' : null),
    },
    {
      name: 'lab-at-root',
      configureServer: (server) => {
        server.middlewares.use((req, _res, next) => {
          const [path, query] = (req.url || '').split('?');
          if (path === '/' || path === '/index.html') req.url = '/ironport-towers-lab.html' + (query ? `?${query}` : '');
          next();
        });
      },
    },
    react(),
    tailwindcss(),
  ],
  optimizeDeps: { entries: ['ironport-towers-lab.html'] },
  server: {
    host: '127.0.0.1',
    port: Number(process.env.PORT) || 3234,
    strictPort: true,
    hmr: false,
    watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/scripts/**'] },
  },
});
