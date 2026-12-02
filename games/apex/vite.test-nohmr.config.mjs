// dev only: the Apex server with live reload off, for play-testing while other sessions keep editing files
import base from './vite.config.mjs';
import path from 'node:path';
export default (env) => {
  const c = base(env);
  return { ...c, cacheDir: path.resolve(c.root, '../../node_modules/.vite-apex-nohmr'), server: { ...c.server, port: 4335, hmr: false, watch: { ignored: ['**/*'] } } };
};
