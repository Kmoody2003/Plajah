// scripts/games/worldKey.mjs
//
// The fingerprint of the data a compiled level was made from. scripts/games/compileWorld.ts notes every data file the game read while it built its world; the level stays
// good for as long as those files are the same, byte for byte. A game's Vite config uses worldKeyPlugin(), so a build knows the key of the data it ships with and refuses a
// level compiled from anything else (the game then builds its world itself).
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export function worldKey(publicDir, inputs) {
  const h = createHash('sha256');
  for (const f of [...inputs].sort()) { const at = path.join(publicDir, f); h.update(f + '\0'); h.update(fs.existsSync(at) ? createHash('sha256').update(fs.readFileSync(at)).digest() : 'missing'); }
  return h.digest('hex').slice(0, 24);
}
export function codeKey(root, files) { return worldKey(root, files); }
/** `level`: the loose copy of level.json beside the pack */
export function keyNow(publicDir, level) { try { return worldKey(publicDir, JSON.parse(fs.readFileSync(level, 'utf8')).inputs); } catch { return ''; } }

export function worldKeyPlugin({ publicDir, level }) {
  return {
    name: 'playkit-world-key',
    config: () => ({ define: { __WORLD_KEY__: JSON.stringify(keyNow(publicDir, level)) } }),
    buildStart() {
      try { const m = JSON.parse(fs.readFileSync(level, 'utf8')); if (m.key !== keyNow(publicDir, level)) this.warn(`the compiled level ${m.level} was made from other map data: the game will build that part itself, slower. Compile it again.`); } catch { /* no level */ }
    },
    configureServer(server) { server.middlewares.use('/__world-key', (_q, res) => { res.setHeader('Content-Type', 'text/plain'); res.setHeader('Cache-Control', 'no-store'); res.end(keyNow(publicDir, level)); }); },
  };
}
