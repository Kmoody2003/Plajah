// The four Blue Lantern rooms as raw arrays for bake.py:   npx tsx tools/club/export.ts <out dir>
import { writeFileSync, mkdirSync } from 'node:fs';
import { buildClubKit, clubTints, CLUB_EMITTERS, type ClubMat } from '../../services/jazz/club/clubKit';
import { CLUB_VENUES } from '../../services/jazz/club/clubVenues';
const root = process.argv[2];
for (const spec of Object.values(CLUB_VENUES)) {
  const out = `${root}/${spec.id}`; mkdirSync(out, { recursive: true });
  const kit = buildClubKit(spec), tints = clubTints(spec), b = kit.layout.bounds, mats: { name: string; verts: number; tris: number; emit: boolean; tint: number[] }[] = [];
  for (const name of Object.keys(kit.mats) as ClubMat[]) {
    const m = kit.mats[name]; if (!m.idx.length) continue;
    writeFileSync(`${out}/${name}.pos`, new Float32Array(m.pos)); writeFileSync(`${out}/${name}.luv`, new Float32Array(m.luv)); writeFileSync(`${out}/${name}.idx`, new Uint32Array(m.idx));
    mats.push({ name, verts: m.pos.length / 3, tris: m.idx.length / 3, emit: CLUB_EMITTERS.includes(name), tint: tints[name] });
  }
  const lights = kit.layout.stageLights.map((l) => ({ ...l, color: [(l.color >> 16) & 255, (l.color >> 8) & 255, l.color & 255].map((v) => (v / 255) ** 2.2) }));
  writeFileSync(`${out}/meta.json`, JSON.stringify({ id: spec.id, hash: kit.hash, rows: kit.rows, k: kit.k, bounds: b, mats, lights, eye: [0, Math.min(b.height * 0.5, 1.7), Math.min(b.zFront * 0.42, 6)], deckH: spec.deckH, bandD: spec.bandD, entrance: kit.layout.entrance, booths: kit.layout.booths }));
  console.log(spec.id, 'rows', kit.rows, 'k', kit.k, 'hash', kit.hash, mats.reduce((a, m) => a + m.tris, 0), 'tris');
}
