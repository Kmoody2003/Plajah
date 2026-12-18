import * as THREE from 'three';
import { Kit, PAL, mat, seeded } from './kit';
import { shippingContainerMaterials } from './industrial';

/**
 * Port and dock pieces for the Plajah asset library, sized from Kenne's sheets (D:\plajah game assets deign from promtps\racer\industrial districts):
 * Cargo_container_ships_and_barges (Panamax container carrier, harbor tugboat; a geared bulk carrier in the same build) and Heavy_port_machinery_asset_sheet
 * (reach stacker, straddle carrier), with the yard's rubber-tyred gantry, terminal tractor, high-mast floodlight, mooring bollard and a concrete pier on piles.
 * Every piece: metres, centred on its footprint, front (bow, cab, boom) toward +z. Vessels float with the waterline at y = 0; everything else stands on y = 0.
 * Returns a THREE.Group named `lib:<id>`.
 */

const CONTAINER_COLOURS = [0x9a3b2e, 0x2c5c8a, 0x7b838c, 0x37693a, 0xc79024, 0x6b2f5a, 0xc8c7c2, 0x1f4f6f, 0xb4532a];

// ---------- hulls ----------

/** a hull's lines: length, beam, draft below the waterline, freeboard above it, where the bow starts to narrow (0 stern .. 1 bow), the transom's width
 *  (fraction of the beam) and how blunt the bow is (0 a ship's fine entry, 1 a tug's round one) */
export interface HullLines { len: number; beam: number; draft: number; freeboard: number; bow: number; stern: number; blunt: number }

/** the hull's half-breadth at t (0 transom .. 1 stem) and s (0 keel .. 1 deck): wall-sided amidships with a bilge radius, flared at the bow, a narrower run aft */
export function hullHalfWidth(h: HullLines, t: number, s: number): number {
  const bilge = s < 0.18 ? 0.55 + 0.45 * Math.sin((s / 0.18) * Math.PI / 2) : 1;
  let plan = 1;
  if (t > h.bow) {
    const u = Math.min(1, (t - h.bow) / (1 - h.bow));
    const deck = Math.sqrt(Math.max(0, 1 - Math.pow(u, 2 + h.blunt * 2)));
    const keel = Math.pow(1 - u, 1.4 - h.blunt * 0.6);
    plan = keel + (deck - keel) * Math.pow(s, 0.8);
  } else if (t < 0.14) {
    const u = 1 - t / 0.14;
    const deck = 1 - (1 - h.stern) * u * u;
    const keel = 1 - (1 - h.stern * 0.4) * Math.pow(u, 1.3);
    plan = keel + (deck - keel) * s;
  }
  return (h.beam / 2) * bilge * plan;
}

/** one band of the hull's shell between heights y0 and y1 (lofted through stations along z), closed at the transom; the lowest band closes along the keel */
function hullBand(h: HullLines, y0: number, y1: number, keel: boolean): THREE.BufferGeometry {
  const NS = 48, depth = h.draft + h.freeboard, rows: number[] = [];
  const nr = Math.max(2, Math.ceil((y1 - y0) / 1.6) + 1);
  for (let j = 0; j < nr; j++) rows.push(y1 - (y1 - y0) * j / (nr - 1));           // top to bottom
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const ring = rows.length * 2 + (keel ? 1 : 0);
  for (let i = 0; i <= NS; i++) {
    const t = i / NS;
    const pt = (y: number, side: number): void => {
      const s = (y + h.draft) / depth, u = t > h.bow ? (t - h.bow) / (1 - h.bow) : 0;
      const z = -h.len / 2 + t * h.len - (1 - s) * h.len * 0.03 * u;              // the stem rakes forward
      pos.push(side * hullHalfWidth(h, t, s), y, z); uv.push(z / 4, y / 4);
    };
    for (const y of rows) pt(y, -1);                                                 // port side, deck edge down
    if (keel) { const u = t > h.bow ? (t - h.bow) / (1 - h.bow) : 0, z = -h.len / 2 + t * h.len - h.len * 0.03 * u; pos.push(0, -h.draft, z); uv.push(z / 4, 0); }   // the keel line
    for (let j = rows.length - 1; j >= 0; j--) pt(rows[j], 1);                       // starboard, up to the deck edge
  }
  for (let i = 0; i < NS; i++) for (let j = 0; j < ring - 1; j++) {
    const a = i * ring + j, b = a + 1, c = a + ring, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  // the transom: a fan from its middle
  const cIdx = pos.length / 3; pos.push(0, (y0 + y1) / 2, -h.len / 2); uv.push(0, 0);
  for (let j = 0; j < ring - 1; j++) idx.push(cIdx, j + 1, j);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** the deck: a flat cap over the deck-edge outline */
function hullDeck(h: HullLines): THREE.BufferGeometry {
  const NS = 48, sh = new THREE.Shape(), pts: [number, number][] = [];
  for (let i = 0; i <= NS; i++) { const t = i / NS; pts.push([-hullHalfWidth(h, t, 1), -h.len / 2 + t * h.len]); }
  for (let i = NS; i >= 0; i--) { const t = i / NS; pts.push([hullHalfWidth(h, t, 1), -h.len / 2 + t * h.len]); }
  pts.forEach(([x, z], i) => (i ? sh.lineTo(x, -z) : sh.moveTo(x, -z)));
  const g = new THREE.ShapeGeometry(sh); g.rotateX(-Math.PI / 2); g.translate(0, h.freeboard, 0);
  const uv = g.getAttribute('uv'); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 4, uv.getY(i) / 4);
  return g;
}

/** a hull into the kit: antifouling below the boot-top, the hull colour above it, a deck, and a rubbing strake along the sheer */
function addHull(k: Kit, h: HullLines, low: THREE.Material, top: THREE.Material, deck: THREE.Material, bootTop: number, strake?: { r: number; m: THREE.Material }): void {
  const add = (g: THREE.BufferGeometry, m: THREE.Material, shadow = true): void => { const mesh = new THREE.Mesh(g, m); mesh.castShadow = shadow; mesh.receiveShadow = true; k.g.add(mesh); };
  add(hullBand(h, -h.draft, bootTop, true), low, false);
  add(hullBand(h, bootTop, h.freeboard, false), top);
  add(hullDeck(h), deck);
  if (strake) {
    const NS = 24, y = h.freeboard - strake.r * 1.2;
    for (const side of [-1, 1]) for (let i = 0; i < NS; i++) {
      const t0 = i / NS, t1 = (i + 1) / NS;
      k.beam([side * (hullHalfWidth(h, t0, 1) + strake.r * 0.4), y, -h.len / 2 + t0 * h.len], [side * (hullHalfWidth(h, t1, 1) + strake.r * 0.4), y, -h.len / 2 + t1 * h.len], strake.r, strake.m);
    }
    k.beam([-hullHalfWidth(h, 0, 1), y, -h.len / 2 - strake.r * 0.4], [hullHalfWidth(h, 0, 1), y, -h.len / 2 - strake.r * 0.4], strake.r, strake.m);
  }
}

/** an instanced stack of 40 ft containers lying along z, each tinted; cells are [x, y-bottom, z] */
function containerStack(cells: [number, number, number][], seed: number): THREE.InstancedMesh {
  const r = seeded(seed), im = new THREE.InstancedMesh(new THREE.BoxGeometry(12.2, 2.59, 2.44), shippingContainerMaterials(), Math.max(1, cells.length));
  const m4 = new THREE.Matrix4(), rot = new THREE.Matrix4().makeRotationY(Math.PI / 2), col = new THREE.Color();
  cells.forEach(([x, y, z], i) => { im.setMatrixAt(i, m4.makeTranslation(x, y + 1.3, z).multiply(rot)); im.setColorAt(i, col.setHex(CONTAINER_COLOURS[Math.floor(r() * CONTAINER_COLOURS.length)]).multiplyScalar(0.85 + r() * 0.25)); });
  im.count = cells.length; im.castShadow = im.receiveShadow = true; im.name = 'containers';
  return im;
}

// ---------- vessels ----------

/**
 * A cargo ship along local z (bow +z), waterline at y = 0. 'container': a Panamax-class carrier, blue topsides over red antifouling, container bays stacked
 * on hatch covers from the house to the forecastle, the accommodation house aft with bridge wings, funnel, radar mast and lifeboats.
 * 'bulk': a geared bulk carrier with raised hatch covers and deck cranes between the holds.
 */
export function cargoShip(seed = 1, len = 200, beam = 32, kind: 'container' | 'bulk' = 'container', hullColour?: number): THREE.Group {
  const r = seeded(seed), k = new Kit('lib:cargo-ship-' + kind);
  const draft = Math.max(5, len * 0.05), free = Math.max(6, len * 0.045);
  const H: HullLines = { len, beam, draft, freeboard: free, bow: 0.74, stern: 0.8, blunt: kind === 'bulk' ? 0.35 : 0.1 };
  const hc = hullColour ?? (kind === 'container' ? [0x24364f, 0x1f4e6e, 0x2d3036][Math.floor(r() * 3)] : [0x2d3036, 0x5a1f1c, 0x2a3b2f][Math.floor(r() * 3)]);
  const white = mat(PAL.white, 0.6, 0.1), glass = mat(PAL.glass, 0.15, 0.4), steel = mat(PAL.steel, 0.5, 0.6), deckM = mat(0x5d6266, 0.85, 0.2);
  addHull(k, H, mat(0x7a2620, 0.7, 0.15), mat(hc, 0.55, 0.3), deckM, 1.2, { r: 0.18, m: mat(PAL.black, 0.6, 0.3) });
  // the bulbous bow
  const bulb = k.sphere(0, -draft * 0.55, len / 2 - len * 0.06, beam * 0.11, mat(0x7a2620, 0.7, 0.15), 16); bulb.scale.set(1, 1, 2.6);
  // forecastle bulwark and the breakwater ahead of the cargo
  const tF = 0.86, hwF = hullHalfWidth(H, tF, 1);
  k.slab(0, free, -len / 2 + tF * len, hwF * 2, 1.4, 0.4, mat(hc, 0.55, 0.3));
  for (const side of [-1, 1]) k.slab(side * (beam / 2 - 0.15), free, -len * 0.07, 0.12, 1.1, len * 0.78, mat(PAL.galvanized, 0.5, 0.5));   // deck rails
  for (const z of [len / 2 - len * 0.07, -len / 2 + len * 0.03]) for (const s of [-1, 1]) k.cylX(s * beam * 0.18, free + 0.8, z, 0.7, 2.2, mat(PAL.green, 0.7, 0.3), 12);   // mooring winches
  // Deck fittings and open bow guard, above the sheer line.
  for (const side of [-1,1]) {
    const x=side*beam*0.29;
    for (const t of [0.36,0.4]) {
      k.cyl(x,free,len*t,0.45,0.8,steel,10);
      k.cyl(x,free+0.8,len*t,0.56,0.13,steel,10);
    }
    for (let i=0;i<=5;i++) {
      const z=len*(0.33+i*0.025), sx=side*beam*(0.41-i*0.039);
      k.cyl(sx,free,z,0.06,1.12,white,6);
      if (i) for (const y of [0.53,1.08])
        k.beam([sx+side*beam*0.039,free+y,z-len*0.025],[sx,free+y,z],0.055,white);
    }
  }
  // the house aft: decks of cabins, a bridge deck with wings, the funnel and the mast
  const zs = -len / 2 + len * 0.1, dz = len * 0.075, wH = beam * 0.84, decks = kind === 'container' ? 5 : 4, top = free + decks * 2.8;
  for (let i = 0; i < decks; i++) {
    k.slab(0, free + i * 2.8, zs, wH, 2.8, dz, white);
    k.slab(0, free + i * 2.8 + 1.1, zs + dz / 2 + 0.03, wH * 0.86, 0.9, 0.06, glass);
    for (const s of [-1, 1]) k.slab(s * (wH / 2 + 0.03), free + i * 2.8 + 1.1, zs, 0.06, 0.9, dz * 0.8, glass);
  }
  k.slab(0, top, zs + dz * 0.15, beam + 1.6, 3.0, dz * 0.55, white);                               // the bridge and its wings
  k.slab(0, top + 1.0, zs + dz * 0.15 + dz * 0.275 + 0.03, beam * 0.9, 1.3, 0.06, glass);
  k.slab(0, top + 3.0, zs + dz * 0.15, beam * 0.7, 0.25, dz * 0.5, white);
  k.beam([0, top + 3.2, zs], [0, top + 12, zs - 1], 0.22, steel);                                    // radar mast
  k.slab(0, top + 9, zs - 1, 5, 0.25, 0.5, steel);
  const fun = kind === 'container' ? mat(PAL.navy, 0.5, 0.3) : mat(0x1d1e20, 0.6, 0.3);
  k.slab(0, top - 2, zs - dz * 0.72, beam * 0.24, 10, dz * 0.42, fun);                              // funnel
  k.slab(0, top + 5, zs - dz * 0.72, beam * 0.245, 1.4, dz * 0.43, mat(PAL.red, 0.55, 0.2));
  k.slab(0, top + 8, zs - dz * 0.72, beam * 0.2, 0.5, dz * 0.36, mat(PAL.black, 0.8));
  for (const s of [-1, 1]) {                                                                          // lifeboats in their davits
    const lb = k.cylZ(s * (wH / 2 + 1.4), free + 6.2, zs - dz * 0.1, 1.2, 7.5, mat(0xe06a1c, 0.5, 0.1), 12); lb.scale.set(1, 0.85, 1);
    k.beam([s * (wH / 2 + 0.2), free + 8.2, zs - dz * 0.1 - 3], [s * (wH / 2 + 1.6), free + 8.2, zs - dz * 0.1 - 3], 0.15, steel);
    k.beam([s * (wH / 2 + 0.2), free + 8.2, zs - dz * 0.1 + 3], [s * (wH / 2 + 1.6), free + 8.2, zs - dz * 0.1 + 3], 0.15, steel);
  }
  const t0 = 0.165, t1 = 0.86;
  if (kind === 'container') {
    const cells: [number, number, number][] = [], hatch = mat(0x3d4d5c, 0.7, 0.35);
    const bays = Math.floor(((t1 - t0) * len) / 13);
    for (let b = 0; b < bays; b++) {
      const z = -len / 2 + t0 * len + 6.5 + b * 13, t = (z + len / 2) / len, hw = hullHalfWidth(H, t, 1) - 1.2;
      const rows = Math.floor((2 * hw) / 2.5);
      if (rows < 2) continue;
      k.slab(0, free, z, rows * 2.5 + 0.4, 0.9, 12.6, hatch);
      const fwd = t > H.bow ? 0.55 : 1, base = 2 + Math.floor(r() * 3);
      for (let a = 0; a < rows; a++) {
        const tiers = Math.max(1, Math.round((base + (r() < 0.25 ? -1 : 0) + (a > 0 && a < rows - 1 ? 1 : 0)) * fwd));
        for (let tr = 0; tr < tiers; tr++) cells.push([(a - (rows - 1) / 2) * 2.5, free + 0.9 + tr * 2.6, z]);
      }
    }
    k.g.add(containerStack(cells, seed * 31 + 7));
  } else {
    const holds = Math.max(4, Math.floor(((t1 - t0) * len) / 24)), hl = ((t1 - t0) * len) / holds;
    const cover = mat([0x8a3a2c, 0x3f6b3c, 0x9a7a2a][Math.floor(r() * 3)], 0.6, 0.35), craneM = mat(PAL.yellow, 0.55, 0.3);
    for (let i = 0; i < holds; i++) {
      const z = -len / 2 + t0 * len + hl * (i + 0.5), t = (z + len / 2) / len, hw = hullHalfWidth(H, t, 1);
      k.slab(0, free, z, hw * 1.25, 1.5, hl * 0.66, mat(hc, 0.55, 0.3));                          // coaming
      k.gable(0, free + 1.5, z, hw * 1.28, hl * 0.68, 0.9, cover, Math.PI / 2);                     // hatch cover
      if (i < holds - 1) {                                                                         // a deck crane between this hold and the next
        const zc = z + hl / 2;
        k.cyl(0, free, zc, 1.3, 7, craneM, 14);
        k.slab(0, free + 7, zc, 3.2, 3, 3.2, craneM);
        const jib = k.box(0, free + 12.5, zc + 9, 0.9, 0.9, 22, craneM); jib.rotation.x = -0.42;
        k.beam([0, free + 10, zc + 1.6], [0, free + 18.5, zc + 18], 0.06, steel);
      }
    }
  }
  return k.g;
}

/** a harbour tug (ASD class) along local z, bow +z, waterline at y = 0: a beamy rounded hull, black topsides over red, a rubbing strake and tyre fenders
 *  all round, the deckhouse and wheelhouse glazed all round, twin funnels, a mast with a light bar, a towing winch aft and a bow winch */
export function tugboat(seed = 1, len = 28): THREE.Group {
  const r = seeded(seed), k = new Kit('lib:tugboat'), beam = len * 0.4, free = 2.4;
  const H: HullLines = { len, beam, draft: 3.4, freeboard: free, bow: 0.62, stern: 0.84, blunt: 1 };
  const black = mat(0x1d2022, 0.6, 0.3), rubber = mat(0x141516, 0.95), white = mat(PAL.white, 0.6, 0.1), glass = mat(PAL.glass, 0.15, 0.4), trim = mat([PAL.red, 0xd9a52a, 0x2c5c8a][Math.floor(r() * 3)], 0.55, 0.2);
  addHull(k, H, mat(0x7a3424, 0.7, 0.15), black, mat(0x6a6d70, 0.85, 0.2), 0.6, { r: 0.42, m: rubber });
  // tyre fenders hung along the sides and round the bow
  const tyre = new THREE.TorusGeometry(0.55, 0.24, 6, 12);
  for (let t = 0.12; t < 0.98; t += 0.06) for (const side of [-1, 1]) {
    const z = -len / 2 + t * len, hw = hullHalfWidth(H, t, 0.85), m = new THREE.Mesh(tyre, rubber);
    const t2 = Math.min(1, t + 0.01), dx = side * (hullHalfWidth(H, t2, 0.85) - hw), dzz = len * 0.01;
    m.position.set(side * (hw + 0.28), free - 1.3, z); m.rotation.y = Math.atan2(dx, dzz) + Math.PI / 2; m.castShadow = true; k.g.add(m);
  }
  // deckhouse with a coloured band, the wheelhouse above it glazed all round
  k.slab(0, free, 1, beam * 0.62, 2.6, len * 0.3, white);
  k.slab(0, free + 1.8, 1, beam * 0.625, 0.5, len * 0.305, trim);
  k.slab(0, free + 2.6, 1.8, beam * 0.56, 2.5, len * 0.2, white);
  k.slab(0, free + 3.5, 1.8, beam * 0.565, 1.2, len * 0.205, glass);
  k.slab(0, free + 5.1, 1.8, beam * 0.6, 0.25, len * 0.22, white);
  for (const s of [-1, 1]) for (const z of [1.8 - len * 0.1, 1.8 + len * 0.1]) k.beam([s * beam * 0.29, free + 5.35, z], [s * beam * 0.29, free + 6.3, z], 0.04, mat(PAL.galvanized, 0.5, 0.5));
  k.beam([0, free + 5.35, 0.5], [0, free + 12, 0.2], 0.12, white);                                    // mast
  k.slab(0, free + 9.5, 0.3, 2.6, 0.18, 0.3, white);
  for (const s of [-1, 1]) { k.cyl(s * beam * 0.2, free + 2.6, -len * 0.14, 0.42, 4.6, mat(0xc4c6c8, 0.4, 0.6), 12); k.cyl(s * beam * 0.2, free + 6.6, -len * 0.14, 0.44, 0.6, trim, 12); }
  k.cylX(0, free + 0.9, -len * 0.3, 0.8, beam * 0.4, mat(PAL.navy, 0.6, 0.3), 14);                     // towing winch
  k.slab(0, free, -len * 0.42, beam * 0.5, 1.2, 0.6, mat(PAL.yellow, 0.6, 0.3));                      // towing staple
  k.cylX(0, free + 0.7, len * 0.36, 0.6, beam * 0.3, mat(PAL.navy, 0.6, 0.3), 14);                     // bow winch
  for (const s of [-1, 1]) k.slab(s * (beam / 2 - 0.4), free, -len * 0.05, 0.25, 0.9, len * 0.75, black);   // bulwarks
  return k.g;
}

/** an industrial deck and bulk cargo barge along local z (raked bow +z), waterline at y = 0: a weathered steel hull, push knees on the bow, the hold in four
 *  compartments heaped with aggregate, a small deckhouse and wheelhouse aft and a deck crane beside it */
export function cargoBarge(seed = 1, len = 62, beam = 14): THREE.Group {
  const r = seeded(seed), k = new Kit('lib:cargo-barge'), draft = 2.6, free = 2.4, rake = Math.min(8, len * 0.1);
  const hull = mat([0x4a3f38, 0x3b3f42, 0x5a3a2a][Math.floor(r() * 3)], 0.85, 0.35), rust = mat(PAL.rust, 0.9, 0.2), white = mat(PAL.white, 0.6, 0.1), glass = mat(PAL.glass, 0.15, 0.4);
  const prof = new THREE.Shape();                                                                   // the side profile (z, y), extruded across the beam
  prof.moveTo(-len / 2, -draft); prof.lineTo(len / 2 - rake, -draft); prof.lineTo(len / 2, free); prof.lineTo(-len / 2, free); prof.closePath();
  const hg = new THREE.ExtrudeGeometry(prof, { depth: beam, bevelEnabled: false }); hg.rotateY(-Math.PI / 2); hg.translate(beam / 2, 0, 0);
  const uv = hg.getAttribute('uv'); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 4, uv.getY(i) / 4);
  const hm = new THREE.Mesh(hg, hull); hm.castShadow = hm.receiveShadow = true; k.g.add(hm);
  k.slab(0, -draft, -len * 0.1, beam + 0.05, draft + 0.9, len * 0.8, mat(0x6b2a20, 0.8, 0.2));     // antifouling up to the light line
  for (const s of [-1, 1]) k.slab(s * (beam / 2 - 1.6), free, len / 2 - 0.6, 0.6, 2.8, 1.2, rust); // push knees
  const z0 = -len / 2 + len * 0.2, z1 = len / 2 - rake - 2, hl = (z1 - z0) / 2, coam = mat(0x3a3330, 0.85, 0.35);
  for (const s of [-1, 1]) k.slab(s * (beam / 2 - 1.2), free, (z0 + z1) / 2, 0.4, 1.6, z1 - z0, coam);
  for (const z of [z0, (z0 + z1) / 2, z1]) k.slab(0, free, z, beam - 2.0, 1.6, 0.4, coam);
  k.slab(0, free, (z0 + z1) / 2, 0.3, 1.4, z1 - z0, coam);
  const heaps = [0x8a8580, 0x7a6450, 0x9a9488, 0x5e5650];
  for (const zi of [0, 1]) for (const s of [-1, 1]) {
    const heap = k.dome(s * (beam / 4 - 0.4), free - 0.4, z0 + hl * (zi + 0.5), Math.min(hl, beam / 2) * 0.46, 1.8 + r() * 1.4, mat(heaps[Math.floor(r() * heaps.length)], 1));
    heap.scale.z *= hl / Math.min(hl, beam / 2) * 0.9;
  }
  const zh = -len / 2 + len * 0.09;
  k.slab(0, free, zh, beam * 0.55, 2.6, len * 0.12, white);
  k.slab(0, free + 2.6, zh + 0.5, beam * 0.4, 2.2, len * 0.07, white);
  k.slab(0, free + 3.3, zh + 0.5 + len * 0.035 + 0.03, beam * 0.36, 0.9, 0.06, glass);
  k.beam([0, free + 4.8, zh], [0, free + 10, zh - 0.3], 0.1, white);
  const yel = mat(PAL.yellow, 0.55, 0.3), xc = beam / 2 - 2.2, zc = zh + len * 0.1;
  k.cyl(xc, free, zc, 0.8, 3.5, yel, 12);
  const jib = k.box(xc, free + 6.5, zc + 6.5, 0.6, 0.6, 15, yel); jib.rotation.x = -0.45;
  k.beam([xc, free + 9.6, zc + 13.2], [xc, free + 5, zc + 13.2], 0.03, mat(PAL.darkSteel, 0.6, 0.5));
  return k.g;
}

// ---------- yard machinery ----------

/** hazard chevrons: alternating yellow and black panels along local x across a face at (x, y0, z) */
function hazardBand(k: Kit, x: number, y0: number, z: number, w: number, h: number, n = 6): void {
  const yel = mat(PAL.safetyYellow, 0.55, 0.2), blk = mat(PAL.black, 0.7, 0.2);
  for (let i = 0; i < n; i++) k.slab(x - w / 2 + (i + 0.5) * w / n, y0, z, w / n, h, 0.06, i % 2 ? blk : yel);
}

/** a rubber-tyred gantry crane straddling a container block: legs `span` apart across local x, the gantry travels along z on four tyred bogies; girders,
 *  trolley with machinery house, the operator's cab under the trolley, hoist ropes and the spreader (lowered to `hook` m) */
export function rtgCrane(seed = 1, span = 23.5, lift = 18, hook = 11): THREE.Group {
  const r = seeded(seed), k = new Kit('lib:rtg-crane'), yel = mat(PAL.safetyYellow, 0.5, 0.4), dark = mat(PAL.darkSteel, 0.6, 0.5), tyre = mat(0x161718, 0.95), white = mat(PAL.white, 0.6, 0.2);
  const wb = 6.4;
  for (const sx of [-span / 2, span / 2]) {
    for (const sz of [-wb, wb]) {
      k.slab(sx, 2.0, sz, 1.1, lift - 2, 1.5, yel);
      k.slab(sx, 0.55, sz, 1.4, 1.1, 3.8, dark);
      for (const dz of [-1.1, 1.1]) for (const dx of [-0.45, 0.45]) k.cylX(sx + dx, 0.8, sz + dz, 0.8, 0.42, tyre, 14);
      hazardBand(k, sx, 0.6, sz + 1.95, 1.4, 0.9, 4);
    }
    k.slab(sx, 1.3, 0, 1.4, 1.5, wb * 2 + 1.6, yel);                                                 // sill beam
    k.beam([sx, 2.8, -wb], [sx, lift - 1.5, wb], 0.22, yel);
    k.slab(sx, lift, 0, 1.3, 1.6, wb * 2 + 1.6, yel);                                                // top end beam
    k.beam([sx + 0.75, 2.8, wb - 0.8], [sx + 0.75, lift, wb - 0.8], 0.06, mat(PAL.galvanized, 0.5, 0.5));   // ladder rail
  }
  for (const sz of [-wb, wb]) k.slab(0, lift, sz, span + 1.4, 1.9, 1.2, yel);                       // main girders
  const tx = (r() - 0.5) * span * 0.5;
  k.slab(tx, lift + 1.9, 0, 4.6, 1.6, wb * 2 + 1.2, yel);                                          // trolley
  k.slab(tx, lift + 3.5, -1.5, 3.6, 2.2, 4.5, white);                                              // machinery house
  k.slab(tx + 2.8, lift - 2.6, wb - 1.5, 2.2, 2.5, 2.3, white);                                    // operator's cab
  k.slab(tx + 2.8, lift - 1.7, wb - 0.32, 2.0, 1.2, 0.06, mat(PAL.glass, 0.15, 0.4));
  for (const dz of [-4.5, 4.5]) for (const dx of [-0.6, 0.6]) k.beam([tx + dx, lift, dz], [tx + dx, hook + 0.8, dz], 0.04, dark);
  k.slab(tx, hook, 0, 2.5, 0.8, 12.4, yel);                                                       // spreader
  for (const dz of [-6.1, 6.1]) hazardBand(k, tx, hook, dz, 2.5, 0.8, 4);
  k.slab(span / 2 + 1.4, 1.9, 2.5, 2.2, 2.6, 4.6, white);                                          // diesel genset house
  return k.g;
}

/** a straddle carrier: four legs on eight tyres either side of one container lane (across local x), the cab on top at the front, the spreader under the frame */
export function straddleCarrier(seed = 1): THREE.Group {
  const k = new Kit('lib:straddle-carrier'), yel = mat(PAL.safetyYellow, 0.5, 0.4), tyre = mat(0x161718, 0.95), dark = mat(PAL.darkSteel, 0.6, 0.5), H = 14, half = 2.4, L = 9.5;
  void seed;
  for (const sx of [-half, half]) {
    k.slab(sx, 0.9, 0, 0.9, 1.2, L, yel);                                                            // sill
    for (const z of [-L / 2 + 1.1, -L / 2 + 3.6, L / 2 - 3.6, L / 2 - 1.1]) k.cylX(sx, 0.75, z, 0.75, 0.6, tyre, 14);
    for (const sz of [-L / 2 + 0.6, L / 2 - 0.6]) k.slab(sx, 2.1, sz, 0.8, H - 2.1, 0.9, yel);
    k.beam([sx, 2.4, -L / 2 + 1], [sx, H - 1, L / 2 - 1], 0.16, yel);
    hazardBand(k, sx, 0.9, L / 2 + 0.03, 0.9, 1.2, 3);
  }
  for (const sz of [-L / 2 + 0.6, L / 2 - 0.6]) k.slab(0, H - 1.2, sz, half * 2 + 0.9, 1.2, 1.0, yel);
  for (const sx of [-half, half]) k.slab(sx, H - 1.2, 0, 0.9, 1.2, L, yel);
  for (let x = -half; x <= half + 0.01; x += half / 2) k.beam([x, H, -L / 2 + 0.6], [x, H + 1.1, -L / 2 + 0.6], 0.04, mat(PAL.galvanized, 0.5, 0.5));
  k.slab(-half + 0.6, H, L / 2 - 1.6, 2.0, 2.4, 2.4, yel);                                         // cab
  k.slab(-half + 0.6, H + 0.9, L / 2 - 0.37, 1.8, 1.2, 0.06, mat(PAL.glass, 0.15, 0.4));
  k.slab(half - 0.8, H, -1, 1.8, 1.6, 4, mat(PAL.white, 0.6, 0.2));                                 // engine house
  k.slab(0, 6, 0, half * 2 - 1.2, 0.6, 9.2, dark);                                                 // spreader
  for (const dz of [-3.5, 3.5]) k.beam([0, 6.6, dz], [0, H - 1.2, dz], 0.04, dark);
  return k.g;
}

/** a reach stacker (RS-450 class) along local z, boom forward (+z): twin-tyred drive axle at the front, the cab offset to the left, the counterweighted
 *  engine bay at the back, the telescopic boom from the rear pivot over the cab, the top-lift spreader across the front with hazard-striped ends */
export function reachStacker(seed = 1, colour = PAL.safetyYellow): THREE.Group {
  const k = new Kit('lib:reach-stacker'), body = mat(colour, 0.5, 0.35), tyre = mat(0x161718, 0.95), dark = mat(PAL.darkSteel, 0.6, 0.5), glass = mat(PAL.glass, 0.15, 0.4);
  void seed;
  k.slab(0, 0.9, -0.5, 3.0, 1.3, 9.6, body);                                                       // chassis
  for (const s of [-1, 1]) { for (const dx of [1.25, 1.95]) k.cylX(s * dx, 0.95, 3.0, 0.95, 0.62, tyre, 16); k.cylX(s * 1.5, 0.85, -3.6, 0.85, 0.6, tyre, 16); }
  k.slab(0, 0.6, -5.0, 3.4, 2.6, 1.4, body); hazardBand(k, 0, 0.9, -5.73, 3.4, 0.7, 6);              // counterweight
  k.slab(0, 2.2, -3.4, 2.4, 1.5, 2.6, body);                                                       // engine hood
  k.cyl(0.9, 3.7, -3.0, 0.12, 1.4, dark, 8);                                                       // exhaust
  k.slab(-1.15, 2.2, 0.4, 1.7, 2.3, 2.1, body);                                                    // cab
  k.slab(-1.15, 3.1, 1.48, 1.5, 1.2, 0.06, glass); k.slab(-2.02, 3.1, 0.4, 0.06, 1.2, 1.7, glass);
  const pv: [number, number, number] = [0.5, 3.6, -3.8], tip: [number, number, number] = [0.5, 9.4, 6.6];
  const L = Math.hypot(tip[1] - pv[1], tip[2] - pv[2]), a = Math.atan2(tip[1] - pv[1], tip[2] - pv[2]);
  const boom = k.box(pv[0], (pv[1] + tip[1]) / 2, (pv[2] + tip[2]) / 2, 0.95, 1.05, L, body); boom.rotation.x = -a;
  const inner = k.box(pv[0], pv[1] + (tip[1] - pv[1]) * 0.85, pv[2] + (tip[2] - pv[2]) * 0.85, 0.7, 0.8, L * 0.4, dark); inner.rotation.x = -a;
  k.beam([0.5, 1.9, 1.2], [0.5, 6.2, 2.2], 0.22, mat(PAL.galvanized, 0.4, 0.7));                    // lift ram
  k.slab(0.5, tip[1] - 1.8, tip[2] + 0.3, 1.1, 1.8, 1.1, dark);                                    // rotator head
  k.slab(0.5, tip[1] - 2.6, tip[2] + 0.3, 6.4, 0.7, 1.2, dark);                                    // spreader
  for (const s of [-1, 1]) { k.slab(0.5 + s * 3.9, tip[1] - 2.6, tip[2] + 0.3, 1.6, 0.7, 1.3, dark); hazardBand(k, 0.5 + s * 4.1, tip[1] - 2.6, tip[2] + 0.98, 1.2, 0.7, 4); }
  return k.g;
}

/** a terminal tractor and a 40 ft skeletal chassis along local z (cab forward, +z), carrying a container when `loaded` */
export function yardTractor(seed = 1, loaded = true): THREE.Group {
  const r = seeded(seed), k = new Kit('lib:yard-tractor'), yel = mat([PAL.yellow, 0xd9d9d4, 0x2c5c8a][Math.floor(r() * 3)], 0.5, 0.35), tyre = mat(0x161718, 0.95), dark = mat(PAL.darkSteel, 0.6, 0.5);
  const zc = 6.6;                                                                                    // tractor centre
  k.slab(0, 0.6, zc, 2.4, 0.6, 5.2, dark);
  k.slab(-0.35, 1.2, zc + 1.4, 1.7, 2.2, 1.9, yel);                                                 // offset cab
  k.slab(-0.35, 2.3, zc + 2.36, 1.5, 0.9, 0.06, mat(PAL.glass, 0.15, 0.4));
  k.slab(0.7, 1.2, zc + 1.6, 0.9, 1.2, 1.6, yel);                                                   // engine hood
  k.cyl(0.95, 2.2, zc + 0.5, 0.1, 1.6, dark, 8);
  k.slab(0, 1.2, zc - 1.5, 1.6, 0.25, 1.6, dark);                                                  // fifth wheel
  for (const s of [-1, 1]) for (const z of [zc + 1.6, zc - 1.4]) k.cylX(s * 1.1, 0.55, z, 0.55, 0.45, tyre, 12);
  k.slab(0, 1.0, -1.0, 1.2, 0.3, 12.4, dark);                                                      // chassis spine
  for (const z of [-6.7, -1, 4.6]) k.slab(0, 1.0, z, 2.44, 0.25, 0.3, dark);
  for (const s of [-1, 1]) for (const z of [-5.6, -4.4]) k.cylX(s * 1.0, 0.5, z, 0.5, 0.4, tyre, 12);
  if (loaded) {
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(12.2, 2.59, 2.44), shippingContainerMaterials(), 1);
    im.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 2.55, -1.0).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)));
    im.setColorAt(0, new THREE.Color(CONTAINER_COLOURS[Math.floor(r() * CONTAINER_COLOURS.length)]));
    im.castShadow = im.receiveShadow = true; k.g.add(im);
  }
  return k.g;
}

// ---------- batching ----------

/**
 * Fuse the InstancedMeshes under `root` that share a material and the same geometry (the library's container blocks, ship cargo, rail sleepers) into one
 * InstancedMesh per `cell` m square, so a yard of dozens of blocks draws a few times instead of once per block. Returns how many meshes were fused away.
 */
export function fuseInstances(root: THREE.Object3D, cell = 500): number {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), p = new THREE.Vector3();
  const ids = new Map<unknown, number>(), id = (o: unknown): number => { let v = ids.get(o); if (v === undefined) ids.set(o, v = ids.size); return v; };
  const buckets = new Map<string, THREE.InstancedMesh[]>();
  root.traverse((o) => {
    const im = o as THREE.InstancedMesh;
    if (!im.isInstancedMesh || im.userData.keep || im.userData.dynamicInstanced || !im.count) return;
    const g = im.geometry as THREE.BufferGeometry & { parameters?: unknown };
    p.setFromMatrixPosition(im.matrixWorld);
    const key = `${id(im.material)}|${g.type}|${g.parameters ? JSON.stringify(g.parameters) : g.uuid}|${+im.castShadow}${+im.receiveShadow}|${Math.floor(p.x / cell)},${Math.floor(p.z / cell)}`;
    let b = buckets.get(key); if (!b) buckets.set(key, b = []);
    b.push(im);
  });
  let fused = 0;
  const rel = new THREE.Matrix4(), mi = new THREE.Matrix4(), c = new THREE.Color();
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    const out = new THREE.InstancedMesh(list[0].geometry, list[0].material, list.reduce((a, m) => a + m.count, 0));
    const coloured = list.some((m) => !!m.instanceColor);
    let n = 0;
    for (const m of list) {
      rel.multiplyMatrices(inv, m.matrixWorld);
      for (let i = 0; i < m.count; i++) {
        m.getMatrixAt(i, mi); out.setMatrixAt(n, mi.premultiply(rel));
        if (coloured) { if (m.instanceColor) m.getColorAt(i, c); else c.setRGB(1, 1, 1); out.setColorAt(n, c); }
        n++;
      }
      m.removeFromParent();
    }
    out.castShadow = list[0].castShadow; out.receiveShadow = list[0].receiveShadow; out.name = list[0].name;
    out.computeBoundingSphere();
    root.add(out);
    fused += list.length - 1;
  }
  return fused;
}

// ---------- quay furniture ----------

/** a high-mast yard floodlight: a tapered galvanised pole on a base plate, a head frame with a ring of lamps (lit) and a service platform */
export function floodMast(h = 30): THREE.Group {
  const k = new Kit('lib:flood-mast'), galv = mat(PAL.galvanized, 0.45, 0.6), lamp = mat(0xfff1c8, 0.4, 0, 0xffe2a0);
  k.slab(0, 0, 0, 1.6, 0.4, 1.6, mat(PAL.concrete));
  k.cyl(0, 0.4, 0, 0.42, h - 0.4, galv, 10, 0.2);
  k.cyl(0, h - 1.2, 0, 1.4, 0.15, galv, 12);
  k.cyl(0, h, 0, 1.6, 0.25, galv, 12);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2, b = k.slab(Math.cos(a) * 1.5, h + 0.25, Math.sin(a) * 1.5, 1.1, 0.7, 0.35, lamp); b.rotation.y = -a + Math.PI / 2; }
  return k.g;
}

/** a cast-iron mooring bollard (tee head) on its base plate, the cap painted yellow */
export function mooringBollard(): THREE.Group {
  const k = new Kit('lib:mooring-bollard'), iron = mat(0x23262b, 0.6, 0.5);
  k.slab(0, 0, 0, 1.1, 0.1, 1.1, iron);
  k.cyl(0, 0.1, 0, 0.36, 0.62, iron, 12, 0.3);
  k.cyl(0, 0.72, 0, 0.32, 0.14, iron, 12, 0.46);
  k.slab(0, 0.6, 0, 1.0, 0.16, 0.22, iron);                                                        // the tee horns
  k.cyl(0, 0.86, 0, 0.46, 0.06, mat(PAL.safetyYellow, 0.55, 0.2), 12);
  return k.g;
}

/** a concrete pier on piles along local z, `len` long, `w` wide, its deck top at y = 0: kerbs, a painted edge line, rubber fenders every 12 m and bollards every 14 m */
export function concretePier(len = 200, w = 30): THREE.Group {
  const k = new Kit('lib:concrete-pier'), conc = mat(PAL.concrete, 0.9), pile = mat(PAL.darkConcrete, 0.9), rubber = mat(0x141516, 0.95);
  k.slab(0, -1.4, 0, w, 1.4, len, conc);
  k.slab(0, -2.4, 0, w - 2, 1.0, len - 2, pile);                                                    // the deck beams
  for (let z = -len / 2 + 4; z <= len / 2 - 2; z += 8) for (const x of [-(w / 2 - 1.2), 0, w / 2 - 1.2]) k.cyl(x, -14, z, 0.55, 11.6, pile, 10);
  for (const s of [-1, 1]) {
    k.slab(s * (w / 2 - 0.25), 0, 0, 0.5, 0.3, len, mat(PAL.darkConcrete, 0.85));                   // kerb
    k.slab(s * (w / 2 - 1.0), 0, 0, 0.25, 0.02, len, mat(PAL.safetyYellow, 0.6));                    // edge line
    for (let z = -len / 2 + 6; z < len / 2; z += 12) k.slab(s * (w / 2 + 0.2), -2.6, z, 0.4, 2.4, 1.0, rubber);
    for (let z = -len / 2 + 7; z < len / 2; z += 14) { const b = mooringBollard(); b.position.set(s * (w / 2 - 0.9), 0, z); k.g.add(b); }
  }
  k.slab(0, 0, len / 2 - 0.25, w, 0.3, 0.5, mat(PAL.darkConcrete, 0.85));
  for (const x of [-(w / 2 - 1.2), w / 2 - 1.2]) k.slab(x, -2.6, len / 2 + 0.2, 1.0, 2.4, 0.4, rubber);
  return k.g;
}
