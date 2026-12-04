/**
 * headFromTurntable.ts — DEVELOPMENT: a look's Plajah head from its turntable clip, start to finish.
 *
 *     npx tsx scripts/avatar/headFromTurntable.ts [look …]        (default: every look with a turntable)
 *
 *   1. turntableShape.py     the face's 3D landmarks and each tracked frame's camera, from the clip's motion
 *   2. fitHead --landmarks   the look's head bent to the landmarks
 *   3. turntableOutline.py   outlines: tracked frames, the profile(s), the furthest turn
 *   4. fitHead               landmarks + outlines
 *   5. turntableOutline.py   again, against the better head (the profile's place in the picture settles)
 *   6. fitHead               final shape
 *   7. turntableTexture.py   the skin, onto the head's UV space → public/games/apex/avatar/heads/<look>.webp
 *   8. delight.py            the room's light taken out of the skin picture, lids repainted (lidSkin.py)
 *   9. fitHead --publish     likeness + texture details → playkit/avatar/wardrobe/lookHeads.json
 * Check pictures land in D:\Plajah Runtime\avatar\bases\heads: <look>-outline.jpg, <look>-albedo-check.jpg.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { LOOK_TURNTABLES } from './lookRefs';

const CLIPS = process.env.HEAD_CLIPS ?? 'D:/plajah game assets deign from promtps/racer/head and face builder';
const SYS_PY = process.env.LANDMARK_PY ?? join(process.env.LOCALAPPDATA ?? '', 'Microsoft/WindowsApps/PythonSoftwareFoundation.Python.3.11_qbz5n2kfra8p0/python.exe');
const TELA_PY = process.env.TELA_PY ?? 'D:/Plajah Runtime/tela3d-py/Scripts/python.exe';
const WEB = join(process.cwd(), 'public/games/apex/avatar/heads');
mkdirSync(WEB, { recursive: true });
const files = readdirSync(CLIPS);
const textureOnly = process.argv.includes('--texture');        // keep the fitted shape, redo the skin picture
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));

function run(label: string, cmd: string, argv: string[]): boolean {
  const r = spawnSync(cmd, argv, { encoding: 'utf8', maxBuffer: 1 << 26 });
  const lines = `${r.stdout ?? ''}`.split(/\r?\n/).filter((l) => l.trim());
  const tail = lines.filter((l) => /^(\{|profile|furthest|published|theta)/.test(l)).map((l) => l.slice(0, 300));
  if (r.status !== 0) { console.log(`  ✗ ${label}: ${(`${r.stderr ?? ''}`.trim().split(/\r?\n/).pop() ?? lines.pop() ?? '').slice(0, 300)}`); return false; }
  console.log(`  ${label}: ${tail.join(' | ')}`);
  return true;
}
const tsx = (argv: string[]) => ['node', [join(process.cwd(), 'node_modules/tsx/dist/cli.mjs'), ...argv]] as const;

const done: string[] = [], failed: string[] = [];
for (const [look, hash] of Object.entries(LOOK_TURNTABLES)) {
  if (only.length && !only.includes(look)) continue;
  const file = files.find((f) => f.includes(hash) && f.endsWith('.mp4'));
  if (!file) { console.log(`skip ${look}: no clip ${hash}`); continue; }
  const clip = join(CLIPS, file), t0 = Date.now();
  console.log(`${look}  (${file})`);
  const fit = (extra: string[]) => run(`fit ${extra.join(' ')}`.trim(), ...tsx(['scripts/avatar/fitHead.ts', look, ...extra]));
  const outline = () => run('outline', TELA_PY, ['-I', 'scripts/avatar/turntableOutline.py', clip, look]);
  const ok = (textureOnly || (run('shape', SYS_PY, ['-P', 'scripts/avatar/turntableShape.py', clip, look])
    && fit(['--landmarks']) && outline() && fit([]) && outline() && fit([])))
    && run('texture', TELA_PY, ['-I', 'scripts/avatar/turntableTexture.py', clip, look, '2048', join(WEB, `${look}.webp`)])
    && run('delight', SYS_PY, ['-P', 'scripts/avatar/delight.py', look])
    && fit(['--publish']);
  (ok ? done : failed).push(look);
  console.log(`  ${ok ? 'done' : 'FAILED'} in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
console.log(`heads: ${done.length} done${failed.length ? `, failed: ${failed.join(', ')}` : ''}`);
