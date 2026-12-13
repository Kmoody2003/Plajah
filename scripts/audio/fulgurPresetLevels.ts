// Calibrates FULGUR preset loudness: writes every preset's params to JSON, the Rust probe
// `fulgur_demos::fulgur_preset_levels` plays a test phrase through each and suggests the OUTPUT
// that puts it at the shared loudness, then this script writes those back into presets.ts.
//
//   npx tsx scripts/audio/fulgurPresetLevels.ts export  → $FULGUR_JSON (default D:/plajah-tmp/fulgur-presets.json)
//   cargo test --release --lib fulgur_preset_levels -- --ignored --nocapture   (in rust/plajah-audio)
//   npx tsx scripts/audio/fulgurPresetLevels.ts apply   ← $FULGUR_JSON.levels.json
import fs from 'node:fs';
import path from 'node:path';
import { FULGUR_PRESETS } from '../../services/melos/instruments/fulgur/presets';
import { FULGUR_BASE } from '../../services/melos/instruments/fulgur/params';

const json = process.env.FULGUR_JSON || 'D:/plajah-tmp/fulgur-presets.json';
const mode = process.argv[2];

if (mode === 'export') {
  const out = FULGUR_PRESETS.map((p) => ({
    id: p.id,
    params: Object.entries(p.params)
      .map(([k, v]) => [Number(k), v] as [number, number])
      .filter(([k]) => k >= FULGUR_BASE && k < FULGUR_BASE + 100),
  }));
  fs.writeFileSync(json, JSON.stringify(out));
  console.log(`wrote ${out.length} presets → ${json}`);
} else if (mode === 'apply') {
  const levels = JSON.parse(fs.readFileSync(`${json}.levels.json`, 'utf8')) as Record<string, number>;
  const file = path.resolve('services/melos/instruments/fulgur/presets.ts');
  let src = fs.readFileSync(file, 'utf8');
  let n = 0;
  for (const [id, out] of Object.entries(levels)) {
    const at = src.indexOf(`mk('${id}'`);
    if (at < 0) continue;
    const end = src.indexOf('}),', at);
    const block = src.slice(at, end);
    const next = block.replace(/\[OUTPUT\]: [0-9.]+/, `[OUTPUT]: ${out.toFixed(2)}`);
    if (next !== block) n++;
    src = src.slice(0, at) + next + src.slice(end);
  }
  fs.writeFileSync(file, src);
  console.log(`set OUTPUT on ${n} presets`);
} else {
  console.log('usage: fulgurPresetLevels.ts export|apply');
}
