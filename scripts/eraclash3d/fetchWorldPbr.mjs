// Era Clash 3D: the world's CC0 Poly Haven surface sets at full resolution (2k by default; 4k for hero surfaces), into
// the shared Poly Haven pool the engine's materials read (public/games/ravencrest/assets/polyhaven). The 2k files are
// gitignored (the web build ships the 1k tier); the desktop app and ?tex=2k read them. Then run
// scripts/ravencrest/pack_textures.py to pack AO/rough/disp (ard.jpg) and write the 1k tier.
//   node scripts/eraclash3d/fetchWorldPbr.mjs [res=2k] [id,id,…]
import fs from 'node:fs/promises';
import path from 'node:path';

const RES = process.argv[2] ?? '2k';
const OUT = path.resolve('public/games/ravencrest/assets/polyhaven');
const UA = { 'User-Agent': 'plajah-eraclash3d-fetch' };
// what the world already wears (ground.ts, chapter1.ts, landmarks.ts, village.ts, otsu.ts, forestFloor.ts, roadStones.ts)
const WORN = ['forrest_ground_01', 'brown_mud_02', 'rocks_ground_05', 'coast_sand_01', 'coast_sand_rocks_02', 'cobblestone_large_01',
  'japanese_stone_wall', 'grey_roof_tiles', 'aerial_grass_rock', 'aerial_rocks_02', 'painted_plaster_wall', 'clay_plaster',
  'japanese_cedar_planks', 'black_painted_planks', 'sakura_bark', 'stone_tiles_02'];
// the Sengoku look of Kenne's Flow refs: weathered sugi and hinoki boarding, rough lime plaster, mossy ishigaki, thatch,
// raked castle-yard gravel, leaf litter and moss under the pines, wet sea rock and damp beach, pine bark, lacquer
const NEW = ['japanese_wooden_wall', 'hinoki_planks', 'weathered_brown_planks', 'worn_plaster_wall', 'white_plaster_rough_01',
  'mossy_stone_wall', 'stacked_stone_wall', 'thatch_roof_angled', 'gravel_floor_02', 'leaves_forest_ground', 'mossy_rock',
  'seaside_rock', 'damp_beach_sand', 'pine_bark', 'lacquered_cherry_wood', 'old_wood_floor',
  // period town (12-19): earthen tsuchikabe walls, weathered overlapping boards, stony street dirt
  'clay_plaster', 'dark_planks', 'pebble_ground_01', 'dry_river_pebbles'];
const IDS = process.argv[3] ? process.argv[3].split(',') : [...WORN, ...NEW];
const TEX_MAPS = { Diffuse: 'diff', nor_gl: 'nor_gl', Rough: 'rough', AO: 'ao', Displacement: 'disp' };

const getJson = async (u) => { const r = await fetch(u, { headers: UA }); if (!r.ok) throw new Error(`${r.status} ${u}`); return r.json(); };
const index = JSON.parse(await fs.readFile(path.join(OUT, 'index.json'), 'utf8'));
let bytes = 0;
for (const id of IDS) {
  const files = await getJson(`https://api.polyhaven.com/files/${id}`);
  const out = {};
  for (const [key, short] of Object.entries(TEX_MAPS)) {
    const f = files[key]?.[RES]?.jpg ?? files[key]?.[RES]?.png;
    if (!f) continue;
    const suffix = RES === '2k' ? '' : `_${RES}`;
    const dest = path.join(OUT, 'textures', id, `${short}${suffix}${path.extname(new URL(f.url).pathname)}`);
    try { await fs.access(dest); } catch {
      const r = await fetch(f.url, { headers: UA }); if (!r.ok) throw new Error(`${r.status} ${f.url}`);
      const b = Buffer.from(await r.arrayBuffer()); await fs.mkdir(path.dirname(dest), { recursive: true }); await fs.writeFile(dest, b); bytes += b.length;
    }
    if (RES === '2k') out[short] = path.relative(OUT, dest).replaceAll('\\', '/');
  }
  if (RES === '2k') index.textures[id] = out;
  console.log('tex', id, RES, Object.keys(files.Diffuse ?? {}).join('/'));
}
await fs.writeFile(path.join(OUT, 'index.json'), JSON.stringify(index, null, 2));
console.log(`done, ${(bytes / 1e6).toFixed(1)} MB`);
