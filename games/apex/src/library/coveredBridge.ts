import * as THREE from 'three';
import { cloneSharedPbrTex } from './kit';

/**
 * A timber covered bridge for the Plajah asset library: board-and-batten side walls with small windows, gabled portal
 * ends, a Town lattice truss inside, a shingle roof with real overhangs, fascia and ridge cap, plank deck on stringers,
 * and battered rubble-stone abutments with wing walls. Reference: Apex reference shot 1 (misty covered bridge).
 *
 * Every surface carries the shared 2K PBR sets (timber siding, asphalt shingle, stone rubble) with UVs in metres, so
 * boards, shingles and stones are the size they are in the world on both renderers. Inner faces are darker on purpose:
 * the inside of a covered bridge is a dark tunnel and that contrast is most of what makes it read.
 *
 * Local frame: +x runs along the road, +y up with 0 at the deck top, +z across. Centred on the span.
 */
export interface CoveredBridgeOpts {
  /** clear span between the portals (m) */ length?: number;
  /** clear width inside the walls (m) */ width?: number;
  /** wall height from deck to eaves (m) */ wallH?: number;
  /** abutment height below the deck (m) */ abutDepth?: number;
}

const TILE = { timber: 2.4, shingle: 2.2, stone: 3.0 };

/** Planar UVs in metres from each triangle's dominant axis, so a texture repeat of 1/tile is a tile of that many metres. */
export function metreUV(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  const p = geo.getAttribute('position'), uv = new Float32Array(p.count * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    n.subVectors(c, b).cross(a.clone().sub(b)); const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    for (let k = 0; k < 3; k++) {
      const x = p.getX(i + k), y = p.getY(i + k), z = p.getZ(i + k);
      const [u, v] = ay >= ax && ay >= az ? [x, z] : ax >= az ? [z, y] : [x, y];
      uv[(i + k) * 2] = u; uv[(i + k) * 2 + 1] = v;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}

function tex(stem: string, kind: 'base' | 'nrm' | 'orm', tile: number, rot: number): THREE.Texture {
  const t = cloneSharedPbrTex(stem, kind, 1 / tile, 1 / tile);
  t.rotation = rot;
  return t;
}

const matCache = new Map<string, THREE.MeshStandardMaterial>();
function pbr(stem: string, tile: number, opts: { tint?: number; rot?: number; rough?: number; nrm?: number } = {}): THREE.MeshStandardMaterial {
  const key = `${stem}|${tile}|${opts.tint ?? 0xffffff}|${opts.rot ?? 0}|${opts.rough ?? 1}|${opts.nrm ?? 1}`;
  let m = matCache.get(key);
  if (!m) {
    const orm = tex(stem, 'orm', tile, opts.rot ?? 0);
    m = new THREE.MeshStandardMaterial({
      map: tex(stem, 'base', tile, opts.rot ?? 0), normalMap: tex(stem, 'nrm', tile, opts.rot ?? 0),
      normalScale: new THREE.Vector2(opts.nrm ?? 1.3, opts.nrm ?? 1.3),
      roughnessMap: orm, aoMap: orm, aoMapIntensity: 1, roughness: opts.rough ?? 1, metalness: 0,
      color: opts.tint ?? 0xffffff,
    });
    matCache.set(key, m);
  }
  return m;
}

/** the abutment stone, for the causeway skirts the road builder adds beside the bridge */
export function coveredBridgeStone(): THREE.MeshStandardMaterial { return pbr('tex-shared-24-stone-rubble', TILE.stone, { tint: 0xc9c4ba, nrm: 1.5 }); }

export function buildCoveredBridge(o: CoveredBridgeOpts = {}): THREE.Group {
  const L = o.length ?? 30, W = o.width ?? 9.6, WH = o.wallH ?? 5.2, AB = o.abutDepth ?? 9;
  const G = new THREE.Group(); G.name = 'covered-bridge';
  // weathered silver-brown boards outside, the same boards much darker inside; vertical boards (texture turned 90°)
  const boards = pbr('tex-shared-18-timber-siding', TILE.timber, { tint: 0xf2f4f5, rot: Math.PI / 2 });
  const boardsIn = pbr('tex-shared-18-timber-siding', TILE.timber, { tint: 0x3a332c, rot: Math.PI / 2 });
  const timber = pbr('tex-shared-18-timber-siding', TILE.timber, { tint: 0xcfcfcc });
  const timberDark = pbr('tex-shared-18-timber-siding', TILE.timber, { tint: 0x4a4038 });
  const deckMat = pbr('tex-shared-18-timber-siding', 1.6, { tint: 0x6e6256 });
  const shingle = pbr('tex-shared-22-asphalt-shingle', TILE.shingle, { tint: 0xb8b4ae, nrm: 1.4 });
  const stone = pbr('tex-shared-24-stone-rubble', TILE.stone, { tint: 0xc9c4ba, nrm: 1.5 });
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, cast = true): THREE.Mesh => {
    const mesh = new THREE.Mesh(metreUV(g), m); mesh.position.set(x, y, z); mesh.castShadow = cast; mesh.receiveShadow = true; G.add(mesh); return mesh;
  };

  // ---- deck: planks on three stringers and cross beams (seen from the river) ----
  add(new THREE.BoxGeometry(L + 1.2, 0.22, W + 0.6), deckMat, 0, -0.11, 0);
  for (const z of [-W / 2 + 0.3, 0, W / 2 - 0.3]) add(new THREE.BoxGeometry(L + 1.6, 0.9, 0.45), timberDark, 0, -0.67, z);
  for (let x = -L / 2; x <= L / 2 + 0.01; x += 2.5) add(new THREE.BoxGeometry(0.3, 0.3, W + 0.9), timberDark, x, -0.37, 0, false);

  // ---- side walls: a board skin with window holes, outer face light, inner face dark ----
  const win = { n: 5, w: 0.95, h: 0.75, y: 3.1 };
  for (const s of [-1, 1]) {
    const sh = new THREE.Shape(); sh.moveTo(-L / 2, 0); sh.lineTo(L / 2, 0); sh.lineTo(L / 2, WH); sh.lineTo(-L / 2, WH); sh.closePath();
    for (let i = 0; i < win.n; i++) {
      const cx = -L / 2 + (i + 0.5) * (L / win.n), h = new THREE.Path();
      h.moveTo(cx - win.w / 2, win.y); h.lineTo(cx + win.w / 2, win.y); h.lineTo(cx + win.w / 2, win.y + win.h); h.lineTo(cx - win.w / 2, win.y + win.h); h.closePath();
      sh.holes.push(h);
    }
    const skin = new THREE.ExtrudeGeometry(sh, { depth: 0.12, bevelEnabled: false });
    // outer and inner faces get different materials: ExtrudeGeometry's groups are [caps, sides]; split caps by facing
    const wall = add(skin, [boards, boardsIn] as unknown as THREE.Material, 0, 0, s * (W / 2) - (s < 0 ? 0.12 : 0));
    const geo = wall.geometry as THREE.BufferGeometry; geo.clearGroups();
    const nAttr = geo.getAttribute('normal'); let start = 0, cur = -1;
    for (let i = 0; i < nAttr.count; i += 3) {
      const out = Math.sign(nAttr.getZ(i)) === s && Math.abs(nAttr.getZ(i)) > 0.5 ? 0 : 1;
      if (out !== cur) { if (cur >= 0) geo.addGroup(start, i - start, cur); start = i; cur = out; }
    }
    geo.addGroup(start, nAttr.count - start, cur);
    // battens: 6 cm strips over the board joints, every 0.55 m, for real shadow lines
    const batten = new THREE.InstancedMesh(metreUV(new THREE.BoxGeometry(0.07, WH - 0.1, 0.05)), boards, Math.ceil(L / 0.55));
    let k = 0; const m4 = new THREE.Matrix4();
    for (let x = -L / 2 + 0.3; x < L / 2; x += 0.55) {
      if (Array.from({ length: win.n }, (_, i) => -L / 2 + (i + 0.5) * (L / win.n)).some((cx) => Math.abs(x - cx) < win.w / 2 + 0.05)) continue;
      m4.makeTranslation(x, WH / 2, s * (W / 2 + 0.145)); batten.setMatrixAt(k++, m4);
    }
    batten.count = k; batten.castShadow = true; batten.receiveShadow = true; G.add(batten);
    // window frames, sill beam and top plate (chords)
    for (let i = 0; i < win.n; i++) {
      const cx = -L / 2 + (i + 0.5) * (L / win.n), zf = s * (W / 2 + 0.17);
      add(new THREE.BoxGeometry(win.w + 0.24, 0.1, 0.1), timber, cx, win.y - 0.05, zf);
      add(new THREE.BoxGeometry(win.w + 0.24, 0.1, 0.1), timber, cx, win.y + win.h + 0.05, zf);
      for (const e of [-1, 1]) add(new THREE.BoxGeometry(0.1, win.h + 0.2, 0.1), timber, cx + e * (win.w / 2 + 0.07), win.y + win.h / 2, zf);
    }
    add(new THREE.BoxGeometry(L + 0.4, 0.42, 0.3), timberDark, 0, 0.12, s * (W / 2 + 0.18));
    add(new THREE.BoxGeometry(L + 0.4, 0.3, 0.32), timber, 0, WH - 0.1, s * (W / 2 + 0.06));
    // Town lattice truss inside: crossing planks at ±45°, dark
    const span = WH - 0.6, step = 1.3, n = Math.ceil(L / step) + 2;
    const plank = new THREE.InstancedMesh(metreUV(new THREE.BoxGeometry(0.28, span * Math.SQRT2, 0.08)), timberDark, n * 2);
    let j = 0; const q = new THREE.Quaternion(), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    for (let i = 0; i < n; i++) for (const d of [-1, 1]) {
      const x = -L / 2 + i * step - step / 2;
      if (Math.abs(x) > L / 2 - span / 2) continue;
      q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), d * Math.PI / 4);
      pos.set(x, 0.3 + span / 2, s * (W / 2 - 0.06));
      plank.setMatrixAt(j++, m4.compose(pos, q, one));
    }
    plank.count = j; plank.castShadow = false; plank.receiveShadow = true; G.add(plank);
  }

  // ---- portal ends: board gable with the road opening, trim, header plank ----
  const tanA = 0.62, ang = Math.atan(tanA);                                         // roof pitch ~32°
  const rise = (W / 2 + 0.12) * tanA;                                               // eave to ridge over the wall line
  const open = { w: W - 1.6, h: 4.5 };
  for (const e of [-1, 1]) {
    // one outline around the road opening (a hole touching the outline does not triangulate)
    const sh = new THREE.Shape(), X = W / 2 + 0.12;
    sh.moveTo(-X, 0); sh.lineTo(-open.w / 2, 0); sh.lineTo(-open.w / 2, open.h); sh.lineTo(open.w / 2, open.h); sh.lineTo(open.w / 2, 0);
    sh.lineTo(X, 0); sh.lineTo(X, WH); sh.lineTo(0, WH + rise); sh.lineTo(-X, WH); sh.closePath();
    // shape x becomes world z after the turn, the extrusion runs toward -x: this puts the 14 cm skin just outside the span
    const gable = add(new THREE.ExtrudeGeometry(sh, { depth: 0.14, bevelEnabled: false }), boards, e * (L / 2) + (e > 0 ? 0.14 : 0), 0, 0);
    gable.rotation.y = -Math.PI / 2;
    // portal trim and a header plank above the opening
    const xf = e * (L / 2 + 0.22);
    add(new THREE.BoxGeometry(0.16, 0.34, open.w + 0.5), timberDark, xf, open.h + 0.17, 0);
    for (const sz of [-1, 1]) add(new THREE.BoxGeometry(0.16, open.h, 0.3), timberDark, xf, open.h / 2, sz * (open.w / 2 + 0.15));
    add(new THREE.BoxGeometry(0.06, 0.45, 2.2), timber, xf + e * 0.06, open.h + 0.95, 0);
  }

  // ---- roof: two shingle slabs with overhang, fascia, rake boards and a ridge cap; dark rafters inside ----
  const ov = { side: 0.9, end: 0.8 };
  const run = W / 2 + 0.12 + ov.side, slope = run / Math.cos(ang), ridgeY = WH + rise + 0.08, roofL = L + 0.28 + ov.end * 2;
  const lift = 0.07 / Math.cos(ang);                                                // the slab's own half thickness, so its underside sits on the pitch line
  for (const s of [-1, 1]) {
    const slab = add(new THREE.BoxGeometry(roofL, 0.14, slope + 0.06), shingle, 0, ridgeY - run * tanA / 2 + lift, s * run / 2);
    slab.rotation.x = s * ang;
    const under = add(new THREE.BoxGeometry(roofL - 0.1, 0.03, slope), timberDark, 0, ridgeY - run * tanA / 2 - 0.02, s * run / 2, false);
    under.rotation.x = s * ang;
    add(new THREE.BoxGeometry(roofL + 0.04, 0.26, 0.06), timberDark, 0, ridgeY - run * tanA - 0.06, s * (run + 0.02));      // fascia
    for (const e of [-1, 1]) {                                                       // rake boards on the gable ends
      const rake = add(new THREE.BoxGeometry(0.06, 0.3, slope + 0.08), timberDark, e * (roofL / 2 + 0.03), ridgeY - run * tanA / 2 - 0.02, s * run / 2);
      rake.rotation.x = s * ang;
    }
  }
  add(new THREE.BoxGeometry(roofL + 0.06, 0.16, 0.46), shingle, 0, ridgeY + 0.12, 0);   // ridge cap
  for (let x = -L / 2 + 1; x < L / 2; x += 2) add(new THREE.BoxGeometry(0.22, 0.26, W), timberDark, x, WH + 0.15, 0, false);   // tie beams

  // ---- abutments: battered rubble stone with wing walls, down below the bank ----
  for (const e of [-1, 1]) {
    const g = new THREE.BoxGeometry(6.5, AB, W + 3.2, 1, 1, 1);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {                                              // batter: the river face leans back 1 in 8, the foot spreads
      const y = p.getY(i), x = p.getX(i), z = p.getZ(i), foot = (AB / 2 - y) / AB;
      if (x * e < 0) p.setX(i, x - e * foot * AB / 8);
      p.setZ(i, z * (1 + foot * 0.12));
    }
    p.needsUpdate = true;
    add(g, stone, e * (L / 2 + 2.2), -AB / 2 - 0.05, 0);
    add(new THREE.BoxGeometry(6.9, 0.35, W + 3.6), stone, e * (L / 2 + 2.2), -0.2, 0);        // cap course
    for (const sz of [-1, 1]) {                                                       // wing walls angled back into the bank
      const wing = add(new THREE.BoxGeometry(7, AB * 0.8, 0.9), stone, e * (L / 2 + 5.2), -AB * 0.4, sz * (W / 2 + 2.2));
      wing.rotation.y = e * sz * 0.5;
    }
  }
  return G;
}
