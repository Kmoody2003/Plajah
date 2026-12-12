// AI audio lab (NPU → WebGPU → CPU neural audio):  npx vite --config ai-audio-lab.vite.config.mjs
//   -> http://127.0.0.1:3313/ai-audio-lab.html
//   -> http://127.0.0.1:3313/ai-voice-take-lab.html (the Voice panel's AI ears recording onto a track)
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

import { watchIgnored } from './vite.watch-ignore.mjs';

export default defineConfig({
  cacheDir: 'node_modules/.vite-ai-audio-lab',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve('.') } },
  // ONNX Runtime locates its .wasm via import.meta.url; pre-bundling would break that path.
  optimizeDeps: { entries: ['ai-audio-lab.html', 'ai-voice-take-lab.html'], exclude: ['onnxruntime-web', '@huggingface/transformers'] },
  worker: { format: 'es' },
  server: { host: '127.0.0.1', port: 3313, strictPort: true, hmr: false, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/tests/**', '**/scripts/**'] } },
});
