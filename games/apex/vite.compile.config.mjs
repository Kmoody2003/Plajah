// The Apex dev server the World Compiler and its measurements use: vite.config.mjs without hot reload, on its own port, so nobody else's session is disturbed.
import { defineConfig, mergeConfig } from 'vite';
import base from './vite.config.mjs';
export default defineConfig((env) => mergeConfig(base(env), { server: { port: 4393, strictPort: true, hmr: false } }));
