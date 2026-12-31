// Lumina's buildings (2026-12-25): the plan in region/lumina_city.json (tools/plan_lumina_city.py), built from the same tower and building families as
// Ironport, each lit after dark by its own design (playkit/parts/designedLight.ts).
//
//   far    every building at its lowest detail, one mesh per material per region: always there, so the skyline never changes shape
//   near   the blocks round the camera at street detail, built in the worker as the camera comes up on them and dropped when it has gone;
//          a block's part of the far mesh is blanked in the same frame its near one appears
//   A block's materials share one set of buffers, everything that throws a shadow first: the block's shadow is one draw however many materials it has.
//   lamps  a light in front of each building in the colour of its lighting: the road, the walls and the paint of a passing car take it
import * as THREE from 'three';
import { createDesignedLight, type LitBuilding } from '../../../../playkit/parts/designedLight';
import { createPhotorealWebGLArchMaterials, createPhotorealWebGPUArchMaterial } from '../../../../playkit/parts/photorealArchMaterials';
import { archMaterialMaker } from '../../../../playkit/parts/architecture';
import type { PartMaterial } from '../../../../playkit/parts/materials';
import type { PersistentTowerEntry } from '../ironportTowerRuntime';
import { castsShadow, type TowerPack, type TowerWaveResult } from '../ironportTowerMeshBuilder';
import type { Lamp } from '../nightLamps';
import { Buckets } from './geo';
import { MARINA } from './plan';

export type LuminaBuilding = PersistentTowerEntry & { y: number; front: number; light: { studio: string; p: number; a: number[]; b: number[]; sp: number; ph: number; k: number } };
export interface LuminaPlan { towers: LuminaBuilding[]; lots: number[][]; drives: { kind: 'drive'; driveway: boolean; half: number; xz: number[][] }[]; pads: number[][]; /** stone paving [x, z, w, d, rot, y], from the footways to the walls */ paves: number[][]; trees: number[][] }
export interface LuminaCity {
  group: THREE.Group; footprints: { x: number; z: number; w: number; d: number; rotY: number; h: number }[]; lamps: Lamp[]; ready: Promise<void>;
  update(t: number, night: number, cam: { x: number; z: number }, wet?: number, overcast?: number, overview?: boolean): void;
  /** dev, for A/B: false draws it a mesh per material per block, each with its own shadow, as it was before 12-26 */
  lean(on: boolean): void;
  /** blocks at street detail now, and waiting */
  stats(): { near: number; pending: number; far: number; triangles: number; draws: number };
}

const CELL = 320;
/** blocks to a side of a region of the far view */
const REGION = 4;
/** how the trims fold together in the far view: fewer materials, so fewer draws */
const FAR: Record<string, string> = {
  b_carved_limestone: 'b_limestone', b_travertine: 'b_limestone', b_cast_stone: 'b_limestone', b_sandstone: 'b_limestone', b_marble: 'b_limestone', b_gothic_stone: 'b_limestone', b_terracotta: 'b_limestone',
  b_granite: 'b_concrete', b_aged_granite: 'b_concrete', b_precast: 'b_concrete', b_boardformed: 'b_concrete', b_foundation: 'b_concrete', b_roof: 'b_slate',
  b_metal_dark: 'b_gunmetal', b_steel_frame: 'b_gunmetal', b_bronze: 'b_gunmetal', b_brick_buff: 'b_brick_red', b_alu: 'b_metal_panel', b_titanium: 'b_metal_panel', b_spandrel: 'b_metal_panel', b_champagne_metal: 'b_metal_panel', b_copper_bright: 'b_metal_panel', b_gold_trim: 'b_metal_panel',
  b_sash_white: 'b_limestone', b_shopfront: 'b_gunmetal', b_shop_interior: 'b_glass_blue', b_sign: 'b_gunmetal', b_greenery: 'b_slate', b_beacon: 'b_limestone', b_canvas_green: 'b_slate', b_canvas_stripe_green: 'b_slate', b_canvas_red: 'b_brick_red', b_canvas_navy: 'b_gunmetal', b_canvas_charcoal: 'b_gunmetal', b_canvas_tan: 'b_limestone', b_copper_patina: 'b_slate', b_painted_steel_red: 'b_gunmetal', b_corten_rust: 'b_brick_red', b_brick_brown: 'b_brick_red', b_timber_louver: 'b_gunmetal',
};
const GLASS = ['b_glass', 'b_glass_blue', 'b_glass_cerulean', 'b_glass_emerald', 'b_glass_teal', 'b_glass_warm', 'b_glass_silver', 'b_glass_obsidian'];
for (const g of GLASS) FAR[g] = 'b_glass_blue';
/** near: every glass is one material, its colour is the building's own */
const NEAR: Record<string, string> = Object.fromEntries(GLASS.map((g) => [g, 'b_glass_blue']));
const GLASS_TINT: Record<string, number[]> = {
  glass_blue: [0.42, 0.6, 0.86], glass_cerulean: [0.4, 0.74, 0.9], glass_emerald: [0.4, 0.78, 0.62], glass_teal: [0.38, 0.72, 0.74], glass_warm: [0.86, 0.7, 0.5], glass_silver: [0.78, 0.82, 0.86], glass_obsidian: [0.3, 0.32, 0.38],
};
/** limewash and paint, as multipliers of white stucco: chalk, cream, ochre, rose, salmon, pistachio, pale blue */
const PAINT = [[1, 0.98, 0.94], [1, 0.93, 0.8], [0.96, 0.78, 0.5], [0.95, 0.74, 0.68], [0.96, 0.68, 0.52], [0.8, 0.9, 0.74], [0.74, 0.84, 0.94], [1, 0.95, 0.88]];
const lin = (v: number): number => (v / 255) ** 2.2;

export function buildLuminaCity(o: { plan: LuminaPlan; tier: 'low' | 'mid' | 'high'; maxTexSize: number; anisotropy: number; reach?: number; /** drawn by WebGL: the short version of the lighting */ simple?: boolean; /** three's WebGLRenderer, which cannot draw node materials */ webgl?: boolean; /** builds an object's shaders off the frame */ warm?: (root: THREE.Object3D) => void | Promise<unknown> }): LuminaCity {
  const group = new THREE.Group(); group.name = 'lumina-city';
  const T = o.plan.towers, reach = o.reach ?? (o.tier === 'high' ? 420 : o.tier === 'mid' ? 330 : 230);
  const number = new Map(T.map((t, i) => [t, i]));
  const designed = createDesignedLight(T.map((t, i): LitBuilding => {
    const P = t.recipe.params as Record<string, unknown>;
    return { x: t.x, z: t.z, y: t.y, h: t.heightM, rotY: t.rotY, w: t.w, d: t.d, floorH: Number(P.floorH ?? 3.4), p: t.light.p, a: t.light.a, b: t.light.b, ph: t.light.ph, k: t.light.k,
      wall: PAINT[(i * 7 + Math.floor(t.light.ph * 8)) % PAINT.length], glass: GLASS_TINT[String(P.glass)] ?? [0.62, 0.72, 0.8] };
  }), o.simple || o.webgl);
  // materials: the facade set, with the buildings' own lighting; signs and awnings as the parts kit draws them
  const parts = new Map<string, PartMaterial>(), mats = new Map<string, THREE.Material>(), plain = archMaterialMaker(new Map());
  const tex = { texBase: '/games/apex/tex/bld/', maxTexSize: o.maxTexSize, anisotropy: o.anisotropy }, gl = o.webgl ? createPhotorealWebGLArchMaterials({ ...tex, designed }) : null;
  const material = (id: string): THREE.Material => {
    if (gl) return gl.getMaterial(id, parts.get(id));
    let m = mats.get(id);
    if (!m) {
      const pm = parts.get(id);
      m = pm && /^b_(sign|ad_panel|canvas)/.test(id) ? (plain(pm) as unknown as THREE.Material)
        : (createPhotorealWebGPUArchMaterial(id, pm, { ...tex, designed }) as unknown as THREE.Material);
      mats.set(id, m);
    }
    return m;
  };

  interface Region { index: THREE.BufferAttribute; full: Uint32Array; meshes: THREE.Mesh[]; split: THREE.Mesh[] | null; tris: number }
  interface Cell { key: string; x: number; z: number; list: LuminaBuilding[]; region: Region | null; ranges: TowerPack['ranges']; near: THREE.Mesh[] | null; state: 'far' | 'pending' | 'near' }
  const cells = new Map<string, Cell>(), regions = new Map<string, Cell[]>(), built: Region[] = [];
  for (const t of T) {
    const i = Math.floor(t.x / CELL), j = Math.floor(t.z / CELL), k = `${i},${j}`; let c = cells.get(k);
    if (!c) {
      cells.set(k, c = { key: k, x: (i + 0.5) * CELL, z: (j + 0.5) * CELL, list: [], region: null, ranges: [], near: null, state: 'far' });
      const rk = `${Math.floor(i / REGION)},${Math.floor(j / REGION)}`, r = regions.get(rk); if (r) r.push(c); else regions.set(rk, [c]);
    }
    c.list.push(t);
  }

  let worker: Worker | null = null, id = 0; const wait = new Map<number, { ok: (r: TowerWaveResult) => void; no: (e: Error) => void }>();
  const fail = (e: Error): void => { console.error('lumina city worker', e); for (const w of wait.values()) w.no(e); wait.clear(); worker?.terminate(); worker = null; };
  const build = (list: LuminaBuilding[], lod: 1 | 2): Promise<TowerWaveResult> => new Promise((ok, no) => {
    if (!worker) {
      worker = new Worker(new URL('../ironportTowerWorker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (ev: MessageEvent<{ id: number; ok: boolean; result?: TowerWaveResult; error?: string }>) => { const w = wait.get(ev.data.id); wait.delete(ev.data.id); if (!w) return; if (ev.data.ok && ev.data.result) w.ok(ev.data.result); else w.no(new Error(ev.data.error)); };
      worker.onerror = (ev) => fail(new Error(ev.message));
    }
    wait.set(++id, { ok, no });
    worker.postMessage({ id, entries: list, groundYs: list.map((t) => t.y), partTier: 'low', lodProfile: o.tier, cellSize: lod === 2 ? CELL : 1e6, pack: true, suffix: lod === 2 ? 'far' : 'near', lod, numbers: list.map((t) => number.get(t)!), plinth: 7, fold: lod === 2 ? FAR : NEAR });
  });
  /** a mesh over part of a pack's index; the vertex buffers belong to all of them */
  const part = (base: THREE.BufferGeometry, matId: string, start: number, count: number, name: string): THREE.Mesh => {
    const g = new THREE.BufferGeometry(); for (const k in base.attributes) g.setAttribute(k, base.attributes[k]);
    g.setIndex(base.index); g.setDrawRange(start, count);
    const m = new THREE.Mesh(g, material(matId)); m.name = name; m.receiveShadow = true; m.matrixAutoUpdate = false; m.updateMatrix(); return m;
  };
  const buffers = (r: TowerWaveResult): { base: THREE.BufferGeometry; pack: TowerPack } => {
    for (const m of r.materials) if (!parts.has(m.id)) parts.set(m.id, m);
    const p = r.pack!, base = new THREE.BufferGeometry();
    base.setAttribute('position', new THREE.BufferAttribute(p.positions, 3)); base.setAttribute('normal', new THREE.BufferAttribute(p.normals, 3)); base.setAttribute('uv', new THREE.BufferAttribute(p.uvs, 2));
    base.setAttribute('pjBld', new THREE.BufferAttribute(p.ids!, 1)); base.setIndex(new THREE.BufferAttribute(p.indices, 1));
    return { base, pack: p };
  };
  const bound = (list: TowerPack['ranges']): THREE.Sphere => { const s = new THREE.Sphere(), q = new THREE.Sphere(); list.forEach((r, i) => { q.set(q.center.fromArray(r.sphere), r.sphere[3]); if (i) s.union(q); else s.copy(q); }); return s; };
  let leanOn = true;
  /** one block at street detail: the first mesh draws its own material in the view, and every caster of the block in the shadow pass */
  const nearMeshes = (r: TowerWaveResult): THREE.Mesh[] => {
    const { base, pack } = buffers(r), casters = pack.ranges.filter((q) => castsShadow(q.matId));
    return pack.ranges.map((q, i) => {
      const m = part(base, q.matId, q.start, q.count, `lumina-near-${q.matId}`), caster = i === 0 && casters.length > 0;
      m.geometry.boundingSphere = bound(caster ? casters : [q]); m.castShadow = caster || (!leanOn && i < casters.length);
      if (caster) { m.onBeforeShadow = () => { if (leanOn) m.geometry.setDrawRange(0, pack.casters); }; m.onAfterShadow = () => { m.geometry.setDrawRange(q.start, q.count); }; }
      return m;
    });
  };
  /** a region of the far view: one mesh per material over all its blocks */
  const farRegion = (r: TowerWaveResult, list: Cell[]): void => {
    const { base, pack } = buffers(r), region: Region = { index: base.index!, full: pack.indices.slice(), meshes: [], split: null, tris: pack.indices.length / 3 };
    for (let i = 0; i < pack.ranges.length;) {
      let j = i; while (j < pack.ranges.length && pack.ranges[j].matId === pack.ranges[i].matId) j++;
      const run = pack.ranges.slice(i, j), m = part(base, run[0].matId, run[0].start, run.reduce((n, q) => n + q.count, 0), `lumina-far-${run[0].matId}`);
      m.geometry.boundingSphere = bound(run); region.meshes.push(m); if (leanOn) group.add(m); i = j;
    }
    for (const c of list) { c.region = region; c.ranges = pack.ranges.filter((q) => q.cell === c.key); if (c.state === 'near') showFar(c, false); }
    built.push(region);
    if (!leanOn) split(region, base, pack);
  };
  /** put a block into its region's far view, or blank it there */
  const showFar = (c: Cell, on: boolean): void => {
    const r = c.region; if (!r) return;
    const ix = r.index.array as Uint32Array;
    for (const q of c.ranges) { if (on) ix.set(r.full.subarray(q.start, q.start + q.count), q.start); else ix.fill(0, q.start, q.start + q.count); r.index.addUpdateRange(q.start, q.count); }
    r.index.needsUpdate = true;
  };
  const split = (r: Region, base: THREE.BufferGeometry, pack: Pick<TowerPack, 'ranges'>): void => { r.split = pack.ranges.map((q) => { const m = part(base, q.matId, q.start, q.count, `lumina-far-${q.matId}`); m.geometry.boundingSphere = bound([q]); group.add(m); return m; }); };

  // the harbour: quays round the basin, lit
  const bk = new Buckets();
  bk.box('quay', [(MARINA.x0 + MARINA.x1) / 2, 1.0, MARINA.z0 - 3], MARINA.x1 - MARINA.x0, 2.2, 8, 0, 0xcfd3d8);
  for (const z of [MARINA.z0 + 70, MARINA.z0 + 140]) { bk.box('quay', [MARINA.x0 + 140, 0.6, z], 220, 1.2, 4, 0, 0xbfae94); for (let x = 0; x <= 220; x += 22) bk.box('led', [MARINA.x0 + 30 + x, 1.55, z], 0.18, 0.7, 0.18, 0, 0xffd9a0); }
  const led = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: true });
  bk.build(group, { quay: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }), led }, { quay: true });

  // paving: downtown's ground is stone from the footway to the walls (its lots are graded level, so each is one flat slab)
  {
    const P = o.plan.paves ?? [], pos = new Float32Array(P.length * 12), nrm = new Float32Array(P.length * 12), uv = new Float32Array(P.length * 8), ix: number[] = [];
    P.forEach(([x, z, w, d, rot, y], i) => {
      const c = Math.cos(rot), s = Math.sin(rot);
      [[-w / 2, d / 2], [w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]].forEach(([u, v], k) => { const X = x + u * c + v * s, Z = z - u * s + v * c; pos.set([X, y + 0.035 + (i % 5) * 0.002, Z], (i * 4 + k) * 3); nrm[(i * 4 + k) * 3 + 1] = 1; uv.set([X / 4, Z / 4], (i * 4 + k) * 2); });
      ix.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(ix); g.computeBoundingSphere();
    const mat = gl ? gl.getMaterial('street_plaza') : createPhotorealWebGPUArchMaterial('street_plaza', undefined, { ...tex, anisotropy: Math.max(2, o.anisotropy) }) as unknown as THREE.Material;
    mat.polygonOffset = true; mat.polygonOffsetFactor = -1; mat.polygonOffsetUnits = -2;
    const m = new THREE.Mesh(g, mat); m.name = 'lumina-paving'; m.receiveShadow = true; group.add(m);
  }

  // the light each building throws on the street in front of it: from its canopy, in its own colour
  const lamps: Lamp[] = T.map((t) => {
    const out = t.d / 2 + 1.6, c = t.light.p === 5 || t.light.p === 12 ? t.light.b : t.light.a, h = Math.min(6.5, Math.max(3.2, t.heightM * 0.5)), k = (t.kind === 'showcase_325' ? 3.2 : 1.5) * t.light.k;
    return { x: t.x + Math.sin(t.rotY) * out, y: t.y + h, z: t.z + Math.cos(t.rotY) * out, r: lin(c[0]) * k, g: lin(c[1]) * k, b: lin(c[2]) * k, range: 24 + t.front + h };
  });

  const ready = (async () => {
    for (const list of regions.values()) farRegion(await build(list.flatMap((c) => c.list), 2), list);
  })();
  ready.then(() => console.log('lumina city', T.length, 'buildings', cells.size, 'blocks', group.children.length, 'meshes', built.reduce((n, q) => n + q.tris, 0), 'triangles far'), (e) => console.error('lumina city failed', e));

  // a material's first street-detail mesh: its shader is built while the block still shows from the far view, or the block would be missing until it is done
  const warmed = new Set<string>();
  let busy = false, checked = -1;
  const step = (cam: { x: number; z: number }): void => {
    let want: { c: Cell; d: number } | null = null;
    for (const c of cells.values()) {
      const d = Math.hypot(Math.max(0, Math.abs(cam.x - c.x) - CELL / 2), Math.max(0, Math.abs(cam.z - c.z) - CELL / 2));
      if (c.state === 'near' && d > reach + 160) { for (const m of c.near!) { group.remove(m); m.geometry.dispose(); } c.near = null; c.state = 'far'; showFar(c, true); }
      if (c.state === 'far' && c.region && d < reach && (!want || d < want.d)) want = { c, d };
    }
    if (!want || busy) return;
    const c = want.c; busy = true; c.state = 'pending';
    build(c.list, 1).then(async (r) => {
      const near = nearMeshes(r), fresh = o.warm ? near.filter((m) => !warmed.has(m.name)) : [];
      if (fresh.length) {
        const wait = new THREE.Group(); wait.name = 'lumina-warm'; wait.visible = false; wait.add(...fresh); group.add(wait);
        try { await o.warm!(wait); } finally { group.remove(wait); } for (const m of fresh) { m.visible = true; warmed.add(m.name); }
      }
      c.near = near; group.add(...near); showFar(c, false); c.state = 'near';
    }).catch((e) => { c.state = 'far'; console.error('lumina block', e); }).finally(() => { busy = false; });
  };
  return {
    group, lamps, ready,
    footprints: T.map((t) => ({ x: t.x, z: t.z, w: t.w, d: t.d, rotY: t.rotY, h: t.heightM })),
    lean(on) {
      leanOn = on;
      for (const r of built) { if (!on && !r.split) split(r, r.meshes[0].geometry, { ranges: [...cells.values()].filter((c) => c.region === r).flatMap((c) => c.ranges) }); if (on) { group.remove(...r.split ?? []); group.add(...r.meshes); } else { group.remove(...r.meshes); group.add(...r.split!); } }
      for (const c of cells.values()) c.near?.forEach((m, i) => { m.castShadow = castsShadow(m.name) && (i === 0 || !on); });
    },
    update(t, night, cam, wet = 0, overcast = 0, overview = false) {
      gl?.setAtmosphere?.(night, wet, overcast);
      designed.time.value = t % 3600;
      led.color.setScalar(0.12 + Math.max(0, Math.min(1, (night - 0.2) / 0.55)) * 2.2);
      if (t - checked > 0.2 || t < checked) {
        checked = t;
        // Distance-cull Lumina's 4.8M far triangles when driving > 5.2 km away (e.g. Downtown Ironport ~9-10 km east)
        // while keeping the whole skyline visible from the 4.9 km map overview and across the Lumina Bay Bridge!
        const cx = (MARINA.x0 + MARINA.x1) * 0.5;
        const cz = (MARINA.z0 + MARINA.z1) * 0.5;
        const distToLumina = Math.hypot(cam.x - cx, cam.z - cz);
        const showCity = overview || distToLumina < 5400;
        if (group.visible !== showCity) group.visible = showCity;
        if (showCity) {
          for (const r of built) {
            for (const m of r.meshes) {
              const bs = m.geometry.boundingSphere;
              if (!bs) continue;
              const edgeDist = Math.hypot(cam.x - bs.center.x, cam.z - bs.center.z) - bs.radius;
              m.visible = overview || edgeDist < 4800;
            }
          }
          step(cam);
        }
      }
    },
    stats: () => { const c = [...cells.values()]; return { near: c.filter((q) => q.state === 'near').length, pending: c.filter((q) => q.state === 'pending').length, far: c.length, triangles: built.reduce((n, q) => n + q.tris, 0), draws: group.children.filter((m) => m.visible).length }; },
  };
}
