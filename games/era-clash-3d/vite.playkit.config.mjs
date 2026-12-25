// dev only: a second no-reload Era Clash 3D server (port 4352) for the Playkit adoption measurements
// (docs/era-clash-3d-playkit-adoption.md), so it can be restarted without touching the :4342 play-test server.
import base from './vite.config.mjs';
import path from 'node:path';
export default (env) => {
  const c = base(env);
  return { ...c, cacheDir: path.resolve(c.root, '../../node_modules/.vite-eraclash-3d-playkit'), server: { ...c.server, port: 4352, strictPort: true, hmr: false, watch: { ignored: ['**/*'] } } };
};
