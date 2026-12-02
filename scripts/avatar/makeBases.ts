/**
 * makeBases.ts — make the MakeHuman placeholder base bodies and check each against the Plajah body contract.
 *
 *   npx tsx scripts/avatar/makeBases.ts                 # every preset
 *   npx tsx scripts/avatar/makeBases.ts f-adult m-adult # just these
 *   npx tsx scripts/avatar/makeBases.ts --check-only    # re-check bodies already exported
 *
 * Work files go to D:\Plajah Runtime\avatar\bases\<id>\ (body.glb, body.sample.json, export.json, contract.json).
 * Needs Blender-as-a-module with MPFB2 (scripts/avatar/mh_setup.py).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { slidersToMakeHuman, type SliderValues } from '../../playkit/avatar/bodyContract';
import { bodyExtras, validateBody, type BodySample } from '../../playkit/avatar/bodyMeasure';

const OUT = process.env.AVATAR_BASES_DIR ?? 'D:/Plajah Runtime/avatar/bases';
const PY = process.env.BLENDER_PYTHON ?? 'python';

/** The starter set: enough spread in sex, age and build to fit clothes and hair against. */
export const PRESETS: Record<string, SliderValues> = {
  'f-adult': { sex: 0, age: 28 },
  'm-adult': { sex: 1, age: 28 },
  'f-athletic': { sex: 0, age: 26, muscle: 0.75, mass: 0.4 },
  'm-athletic': { sex: 1, age: 26, muscle: 0.75, mass: 0.45 },
  'f-full': { sex: 0, age: 40, mass: 0.8, muscle: 0.4 },
  'm-full': { sex: 1, age: 40, mass: 0.8, muscle: 0.45 },
  'f-elder': { sex: 0, age: 70, muscle: 0.35 },
  'm-elder': { sex: 1, age: 70, muscle: 0.35 },
};

function run(id: string, sliders: SliderValues, checkOnly: boolean) {
  const dir = join(OUT, id);
  mkdirSync(dir, { recursive: true });
  if (!checkOnly) {
    const job = join(dir, 'job.json');
    writeFileSync(job, JSON.stringify({ id, sliders, makehuman: slidersToMakeHuman(sliders), outDir: dir }, null, 1));
    const r = spawnSync(PY, ['scripts/avatar/mh_export.py', job], { stdio: 'inherit' });
    if (r.status !== 0) return { id, ok: false, errors: [`export failed (exit ${r.status})`], warnings: [] };
  }
  const samplePath = join(dir, 'body.sample.json');
  if (!existsSync(samplePath)) return { id, ok: false, errors: ['no body.sample.json'], warnings: [] };
  const raw = JSON.parse(readFileSync(samplePath, 'utf8'));
  const sample: BodySample = { ...raw, positions: Float32Array.from(raw.positions), vertexBone: Uint16Array.from(raw.vertexBone) };
  const report = validateBody(sample);
  const extras = bodyExtras(sample, report.measured, sliders, 'makehuman');
  writeFileSync(join(dir, 'contract.json'), JSON.stringify({ ok: report.ok, errors: report.errors, warnings: report.warnings, extras }, null, 1));
  return { id, ok: report.ok, errors: report.errors, warnings: report.warnings, m: report.measured.measurements };
}

const args = process.argv.slice(2);
const checkOnly = args.includes('--check-only');
const ids = args.filter((a) => !a.startsWith('--'));
const todo = ids.length ? ids : Object.keys(PRESETS);
let failed = 0;
for (const id of todo) {
  if (!PRESETS[id]) { console.error(`unknown preset ${id}`); failed++; continue; }
  const r = run(id, PRESETS[id], checkOnly);
  const m = r.m ? ` height ${r.m.height?.toFixed(2)} m, chest ${r.m.chestGirth?.toFixed(2)}, waist ${r.m.waistGirth?.toFixed(2)}, hips ${r.m.hipGirth?.toFixed(2)}` : '';
  console.log(`${r.ok ? 'PASS' : 'FAIL'} ${id}${m}`);
  r.errors.forEach((e) => console.log(`   ✖ ${e}`));
  r.warnings.forEach((w) => console.log(`   · ${w}`));
  if (!r.ok) failed++;
}
process.exit(failed ? 1 : 0);
