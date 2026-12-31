// A small Apex dev server for the storefront street (shops-lab.html, and region.html while working on it): port 4358, no hot reload; only src/places is watched.
import base from './vite.config.mjs';

export default (env) => {
  const c = typeof base === 'function' ? base(env) : base;
  return { ...c, cacheDir: c.cacheDir + '-shops', server: { ...c.server, port: 4358, strictPort: true, hmr: false, watch: { ignored: (f) => /\.[a-z]+$/i.test(f) ? !/src[\\/]places[\\/]/.test(f) : false } } };
};
