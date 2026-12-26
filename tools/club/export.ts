// The Blue Lantern rooms as raw arrays for tools/light/bake.mjs (Plajah Light):   npx tsx tools/club/export.ts <out dir> [room ...]
import { writeFileSync, mkdirSync } from 'node:fs';
import { buildClubKit, clubTints, CLUB_EMITTERS, type ClubMat } from '../../services/jazz/club/clubKit';
import { CLUB_VENUES } from '../../services/jazz/club/clubVenues';
import { POOL_LOUNGE, POOL_ROOM, buildPoolRoom, poolTints } from '../../services/jazz/club/poolRoomKit';
const root = process.argv[2], only = process.argv.slice(3), POOL = { ...POOL_LOUNGE, id: POOL_ROOM.id };
/** where the reference pictures of the pool room are taken from */
const z = POOL_ROOM.table.z, VIEWS = { a: [[0, 1.25, z + 2.2], [0, 1.05, z - 3]], b: [[2.3, 1.7, z + 2.9], [-3, 0.9, z - 2.5]], c: [[-2, 1.7, z - 2.6], [1.6, 1, z + 3]], d: [[-1.7, 1.6, z], [2.85, 1.2, z - 0.2]], e: [[1.6, 1.6, z + 1.5], [-5.9, 1.2, z]] };
for (const spec of [...Object.values(CLUB_VENUES), POOL]) {
  if (only.length && !only.includes(spec.id)) continue;
  const out = `${root}/${spec.id}`; mkdirSync(out, { recursive: true });
  const pool = spec === POOL ? buildPoolRoom() : null, kit = pool ?? buildClubKit(spec as (typeof CLUB_VENUES)['blue-cellar']), tints = pool ? poolTints() : clubTints(spec as (typeof CLUB_VENUES)['blue-cellar']), b = kit.layout.bounds;
  const mats: { name: string; verts: number; tris: number; emit: boolean; tint: number[]; ghost?: boolean; power?: number }[] = [];
  for (const g of pool?.ghosts ?? []) {                                                                   // in the room for the light alone: they cast it and catch it, and are not baked
    writeFileSync(`${out}/${g.name}.pos`, new Float32Array(g.mesh.pos)); writeFileSync(`${out}/${g.name}.luv`, new Float32Array(g.mesh.luv)); writeFileSync(`${out}/${g.name}.idx`, new Uint32Array(g.mesh.idx));
    mats.push({ name: g.name, verts: g.mesh.pos.length / 3, tris: g.mesh.idx.length / 3, emit: g.emit > 0, tint: g.tint, ghost: true, power: g.emit });
  }
  for (const name of Object.keys(kit.mats) as ClubMat[]) {
    const m = kit.mats[name]; if (!m.idx.length) continue;
    writeFileSync(`${out}/${name}.pos`, new Float32Array(m.pos)); writeFileSync(`${out}/${name}.luv`, new Float32Array(m.luv)); writeFileSync(`${out}/${name}.idx`, new Uint32Array(m.idx));
    mats.push({ name, verts: m.pos.length / 3, tris: m.idx.length / 3, emit: CLUB_EMITTERS.includes(name), tint: tints[name], ...(pool && name === 'amber' ? { power: 40 } : {}) });
  }
  const lights = kit.layout.stageLights.map((l) => ({ ...l, color: [(l.color >> 16) & 255, (l.color >> 8) & 255, l.color & 255].map((v) => (v / 255) ** 2.2) }));
  writeFileSync(`${out}/meta.json`, JSON.stringify({ id: spec.id, hash: kit.hash, rows: kit.rows, k: kit.k, bounds: b, mats, lights, eye: pool ? [POOL_ROOM.table.x, POOL_ROOM.cloth + 0.22, POOL_ROOM.table.z] : [0, Math.min(b.height * 0.5, 1.7), Math.min(b.zFront * 0.42, 6)], range: pool ? 1.6 : 0, views: pool ? VIEWS : undefined, deckH: spec.deckH, bandD: spec.bandD, entrance: kit.layout.entrance, booths: kit.layout.booths }));
  console.log(spec.id, 'rows', kit.rows, 'k', kit.k, 'hash', kit.hash, mats.reduce((a, m) => a + m.tris, 0), 'tris');
}
