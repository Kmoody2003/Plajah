/**
 * headMeshes.ts — reconstruct each look's head in 3D from its sheet: front + side crops (scripts/avatar/headCrops.py)
 * through the local Tela 3D runtime's Hunyuan3D-2mv (shape from several views; runs on this PC, nothing leaves it).
 * Writes D:\Plajah Runtime\avatar\bases\heads\<look>.glb for the likeness wrap (lookFitter fitHead).
 *
 *   npx tsx scripts/avatar/headMeshes.ts [look …]
 *
 * Licence note: Hunyuan3D is under the Tencent Hunyuan Community License (not licensed in the EU, UK or South
 * Korea). Its mesh is only a measuring target here: what ships is our own mesh moved toward it.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { LOOK_REFS } from './lookRefs';

const PY = 'D:/Plajah Runtime/tela3d-py/Scripts/python.exe';
const REFS = 'D:/plajah game assets deign from promtps/racer/Game Avatars & NPCs';
const DIR = 'D:/Plajah Runtime/avatar/bases/heads';
const RUNTIME = 'http://127.0.0.1:51124';

const only = process.argv.slice(2);
const sheets = readdirSync(REFS);
for (const [look, hash] of Object.entries(LOOK_REFS)) {
  if (only.length && !only.includes(look)) continue;
  const sheet = sheets.find((f) => f.includes(hash));
  if (!sheet) continue;
  const crop = spawnSync(PY, ['-I', 'scripts/avatar/headCrops.py', `${REFS}/${sheet}`, DIR, look], { encoding: 'utf8' });
  if (crop.status !== 0) { console.log(`${look}: crop failed ${crop.stderr.slice(-300)}`); continue; }
  const info = JSON.parse(readFileSync(`${DIR}/${look}-heads.json`, 'utf8'));
  const url = (f: string) => `data:image/png;base64,${readFileSync(f).toString('base64')}`;
  const views: Record<string, string> = { front: url(`${DIR}/${look}-front.png`) };
  if (info.side && existsSync(`${DIR}/${look}-side.png`)) views[info.sideFacing ?? 'left'] = url(`${DIR}/${look}-side.png`);
  const t0 = Date.now();
  const r = await fetch(`${RUNTIME}/tela3d/multiview-to-mesh`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ views, options: { steps: 20, octreeResolution: 380 } }) });
  const j = await r.json() as { success?: boolean; glbBase64?: string; error?: string };
  if (!j.success || !j.glbBase64) { console.log(`${look}: ${j.error ?? r.status}`); continue; }
  writeFileSync(`${DIR}/${look}.glb`, Buffer.from(j.glbBase64, 'base64'));
  console.log(`${look}: views ${Object.keys(views).join('+')} → ${look}.glb (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
}
