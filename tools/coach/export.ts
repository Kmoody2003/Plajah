// Apex's observation car as raw arrays for bake.py:   npx tsx tools/coach/export.ts <out dir>
import { writeFileSync, mkdirSync } from 'node:fs';
import { COACH, COACH_EMITTERS, buildCoachKit, coachTints } from '../../games/apex/src/railRide/coachKit';
import type { ClubMat } from '../../services/jazz/club/clubKit';
const out = process.argv[2]; mkdirSync(out, { recursive: true });
const kit = buildCoachKit(), tints = coachTints(), mats: { name: string; tris: number; emit: boolean; tint: number[] }[] = [];
for (const name of Object.keys(kit.mats) as ClubMat[]) {
  const m = kit.mats[name]; if (!m.idx.length) continue;
  writeFileSync(`${out}/${name}.pos`, new Float32Array(m.pos)); writeFileSync(`${out}/${name}.luv`, new Float32Array(m.luv)); writeFileSync(`${out}/${name}.idx`, new Uint32Array(m.idx));
  mats.push({ name, tris: m.idx.length / 3, emit: COACH_EMITTERS.includes(name), tint: tints[name] });
}
writeFileSync(`${out}/meta.json`, JSON.stringify({ id: 'observation-car', hash: kit.hash, rows: kit.rows, mats, eye: COACH.eye }));
console.log('rows', kit.rows, 'k', kit.k, 'hash', kit.hash, 'tris', mats.reduce((a, m) => a + m.tris, 0), mats.map((m) => `${m.name}:${m.tris}`).join(' '));
