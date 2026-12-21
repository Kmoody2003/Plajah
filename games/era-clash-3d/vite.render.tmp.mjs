// Dev-only: a frozen copy of the Era Clash dev server on :4341 for long renders (renderOpening): no file watching,
// no HMR, so other sessions' edits can't reload the page mid-render. Not committed.
import base from './vite.config.mjs';
export default (env) => {
  const c = typeof base === 'function' ? base(env) : base;
  return { ...c, cacheDir: 'D:/plajah-tmp/vite-eraclash-render', server: { ...c.server, port: 4341, hmr: false, watch: null } };
};
