/**
 * makeShapeKit.ts — the live body for the Character Designer.
 *
 * Exports one MakeHuman body per slider extreme (same topology), then the neutral body with the difference to each
 * extreme baked in as a body_<slider>_<min|max> blend shape. In the designer, a slider's value sets those two weights
 * (linear around the default), so the body reshapes live; Save makes the exact body with makeBases-style export.
 *
 *   npx tsx scripts/avatar/makeShapeKit.ts            # → D:\Plajah Runtime\avatar\kit\neutral\body.glb + kit.json
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SLIDERS, slidersToMakeHuman, type SliderValues } from '../../playkit/avatar/bodyContract';
import { SCULPT } from '../../playkit/avatar/sculpt';

const OUT = process.env.AVATAR_KIT_DIR ?? 'D:/Plajah Runtime/avatar/kit';
const PY = process.env.BLENDER_PYTHON ?? 'python';

function exportBody(id: string, sliders: SliderValues, extra: Record<string, unknown> = {}) {
  const dir = join(OUT, id);
  mkdirSync(dir, { recursive: true });
  const job = join(dir, 'job.json');
  writeFileSync(job, JSON.stringify({ id, sliders, makehuman: slidersToMakeHuman(sliders), outDir: dir, ...extra }, null, 1));
  const r = spawnSync(PY, ['scripts/avatar/mh_export.py', job], { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
  const line = (r.stdout || '').split('\n').find((l) => l.startsWith('[mh_export]'));
  if (r.status !== 0) throw new Error(`${id}: export failed\n${(r.stderr || '').slice(-1500)}`);
  console.log(line ?? `${id} exported`);
  return join(dir, 'body.sample.json');
}

/** Extremes: every body slider at its min and max; the appearance blend at each pure corner. */
const extremes: Array<{ name: string; sliders: SliderValues }> = [];
for (const s of SLIDERS) {
  if (s.id.startsWith('blend')) {
    const pure: SliderValues = { blendA: 0, blendB: 0, blendC: 0, [s.id]: 1 };
    extremes.push({ name: `${s.id}_max`, sliders: pure });
  } else {
    extremes.push({ name: `${s.id}_min`, sliders: { [s.id]: s.min } }, { name: `${s.id}_max`, sliders: { [s.id]: s.max } });
  }
}

// --neutral-only: reuse the extremes already exported (their body.sample.json) and rebuild just the neutral body.
const neutralOnly = process.argv.includes('--neutral-only');
const kit: Record<string, string> = {};
for (const e of extremes) {
  const sample = join(OUT, e.name, 'body.sample.json');
  kit[e.name] = neutralOnly && existsSync(sample) ? sample : exportBody(e.name, e.sliders);
}
const neutralSample = exportBody('neutral', {}, { shapeKit: kit, sculpt: SCULPT.map((c) => ({ id: c.id, min: c.min, max: c.max })) });
// How each extreme moves the joints (bone heads, contract axes): the avatar loader moves the skeleton with the shape.
const heads = (path: string) => JSON.parse(readFileSync(path, 'utf8')).boneHeads as Record<string, [number, number, number]>;
const base = heads(neutralSample);
const bones: Record<string, Record<string, [number, number, number]>> = {};
for (const e of extremes) {
  const h = heads(kit[e.name]);
  const d: Record<string, [number, number, number]> = {};
  for (const [b, p] of Object.entries(h)) {
    const q = base[b];
    if (!q) continue;
    const v = [p[0] - q[0], p[1] - q[1], p[2] - q[2]].map((x) => Math.round(x * 1e5) / 1e5) as [number, number, number];
    if (Math.hypot(...v) > 1e-4) d[b] = v;
  }
  bones[`body_${e.name}`] = d;
}
writeFileSync(join(OUT, 'kit.json'), JSON.stringify({
  contract: 1,
  body: 'neutral/body.glb',
  sliders: SLIDERS.map((s) => ({ id: s.id, label: s.label, min: s.min, max: s.max, default: s.default })),
  shapes: extremes.map((e) => `body_${e.name}`),
  sculpt: SCULPT.map((c) => c.id),
  bones,
}));
console.log(`kit: ${extremes.length} shapes → ${OUT}/neutral/body.glb`);
