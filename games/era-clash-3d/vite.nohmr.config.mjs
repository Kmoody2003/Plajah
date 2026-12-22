// dev only: the Era Clash 3D server with live reload off (port 4342), for play-testing and measuring while other
// sessions keep editing files. Restart it to pick up new code.
import base from './vite.config.mjs';
import path from 'node:path';
export default (env) => {
  const c = base(env);
  return { ...c, cacheDir: path.resolve(c.root, '../../node_modules/.vite-eraclash-3d-nohmr'), server: { ...c.server, port: 4342, hmr: false, watch: { ignored: ['**/*'] } } };
};
