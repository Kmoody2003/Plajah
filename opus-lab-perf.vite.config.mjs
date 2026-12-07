// Local-only (not committed): second Opus lab on :3329 with its own Vite cache dir, watching this worktree.
import base from './opus-lab.vite.config.mjs';
const ignored = base.server.watch.ignored.filter((x) => x !== '**/.claude/**');
export default { ...base, cacheDir: 'D:/plajah-tmp/vite-opus-perf', server: { ...base.server, port: 3329, watch: { ...base.server.watch, ignored } } };
