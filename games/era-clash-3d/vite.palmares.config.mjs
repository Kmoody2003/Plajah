// dev only: Palmares, the opening place of the second campaign (palmares.html), on a port and dependency cache of its own, with
// live reload off, so it never disturbs the Haru servers (4340, 4342).
import base from './vite.config.mjs';
import path from 'node:path';
export default (env) => {
  const c = base(env);
  return { ...c, cacheDir: path.resolve(c.root, '../../node_modules/.vite-eraclash-palmares'),
    optimizeDeps: { entries: [path.resolve(c.root, 'palmares.html')], include: ['three', 'three/webgpu', 'three/tsl', 'three-mesh-bvh', '@dgreenheck/ez-tree'] },
    server: { ...c.server, port: 4346, hmr: false } };
};
