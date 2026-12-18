// Apex dev server for play-testing while other sessions are editing the code: same config as vite.config.mjs,
// but with hot reload turned off, so a saved file never reloads the page mid-drive. Press F5 to pick up new code.
import { defineConfig, mergeConfig } from 'vite';
import base from './vite.config.mjs';

export default defineConfig((env) => mergeConfig(base(env), {
  server: { port: 4333, strictPort: true, hmr: false },
}));
