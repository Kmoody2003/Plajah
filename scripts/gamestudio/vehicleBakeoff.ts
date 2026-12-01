// Game Studio, Props room: a vehicle (or hard-surface prop) from exact turntable views, on fal.
// The same views go to every engine in ENGINES_3D; each GLB is saved with the engine's answer so
// score_shell.py can judge them side by side. Nothing runs above the spend cap.
//
//   npx tsx scripts/gamestudio/vehicleBakeoff.ts --views <dir of front_*.png, left_*.png, ...> --out <dir>
//       [--engines hunyuan31pro,tripoh31,rodin2,trellismulti] [--cap 5] [--tag r1]
//
// View files are named by tag: front_*.png, left_*.png, back_*.png, right_*.png, left_front_*.png, right_front_*.png, top_*.png.
import fs from 'node:fs';
import path from 'node:path';
import { ENGINES_3D, fal3dClient, glbUrlOf, type ViewTag, type Views } from '../../services/genCloud/fal3d';

const args = process.argv.slice(2);
const flag = (n: string, d?: string): string | undefined => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const viewsDir = path.resolve(flag('views')!);
const out = path.resolve(flag('out')!);
const tag = flag('tag', 'r1')!;
const cap = Number(flag('cap', '5'));
const want = (flag('engines') ?? ENGINES_3D.map((e) => e.id).join(',')).split(',');
fs.mkdirSync(out, { recursive: true });

// fal key from .env.local (only that key is read)
for (const f of ['.env.local', '.env']) {
  if (!fs.existsSync(f)) continue;
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(FAL_KEY)\s*=\s*"?([^"\r\n]*)"?/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}

const t0 = Date.now();
const log = (s: string): void => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${s}`);
const engines = ENGINES_3D.filter((e) => want.includes(e.id));
const est = engines.reduce((s, e) => s + e.estUsd, 0);
log(`engines: ${engines.map((e) => e.label).join(', ')} — estimated $${est.toFixed(2)} (cap $${cap})`);
if (est > cap) { console.error('over the spend cap: nothing sent'); process.exit(2); }

const fal = fal3dClient(process.env.FAL_KEY);
const TAGS: ViewTag[] = ['front', 'left', 'back', 'right', 'left_front', 'right_front', 'top'];
const views: Views = {};
for (const t of TAGS) {
  const file = fs.readdirSync(viewsDir).find((n) => n.startsWith(`${t}_`) && n.endsWith('.png') && !(t === 'left' && n.startsWith('left_front')) && !(t === 'right' && n.startsWith('right_front')));
  if (!file) continue;
  views[t] = await fal.upload(new Uint8Array(fs.readFileSync(path.join(viewsDir, file))), file, 'image/png');
  log(`uploaded ${t} (${file})${views[t]!.startsWith('data:') ? ' as a data URI' : ''}`);
}

const ledgerPath = path.join(out, 'spend.jsonl');
await Promise.all(engines.map(async (e) => {
  const dst = path.join(out, `${e.id}_${tag}.glb`);
  if (fs.existsSync(dst)) { log(`${e.id}: ${path.basename(dst)} exists, skipped`); return; }
  const started = Date.now();
  try {
    const input = e.input(views);
    const job = await fal.submit(e.endpoint, input);
    let last = '';
    const res = await fal.wait(job, 25 * 60_000, (s) => { if (s !== last) { last = s; log(`${e.id}: ${s}`); } });
    fs.writeFileSync(path.join(out, `${e.id}_${tag}.json`), JSON.stringify(res, null, 1));
    const url = glbUrlOf(res);
    if (!url) throw new Error(`no GLB in the answer (keys: ${Object.keys(res).join(', ')})`);
    fs.writeFileSync(dst, await fal.download(url));
    log(`${e.id}: saved ${path.basename(dst)} (${(fs.statSync(dst).size / 1e6).toFixed(1)} MB) in ${((Date.now() - started) / 1000).toFixed(0)} s`);
    fs.appendFileSync(ledgerPath, JSON.stringify({ at: new Date().toISOString(), engine: e.id, endpoint: e.endpoint, tag, estUsd: e.estUsd, ok: true }) + '\n');
  } catch (err) {
    log(`${e.id}: FAILED ${(err as Error).message}`);
    fs.appendFileSync(ledgerPath, JSON.stringify({ at: new Date().toISOString(), engine: e.id, endpoint: e.endpoint, tag, estUsd: e.estUsd, ok: false, error: String((err as Error).message).slice(0, 300) }) + '\n');
  }
}));
log('done');
