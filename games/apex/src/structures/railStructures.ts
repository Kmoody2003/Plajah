import * as THREE from 'three';
import type { RailLine, RailNetwork } from '../sim/rail';
import type { RailProfile } from '../sim/railProfile';

/**
 * The railway's civil structures: what holds a line up over a road, a river or a gorge, and what it goes into a hill through. Each bridge run on a
 * profile is given a type from where it is and how high it stands:
 * - girder: a concrete deck on tapered piers every 40 m (river crossings, short spans over roads)
 * - city: a viaduct over downtown streets, on hammerhead columns every 30 m (one column in the median, a cap beam under both tracks)
 * - arch: a scenic line's concrete arch viaduct, one arch per 40 m span springing from the piers
 * - truss: over a deep gorge (deck more than 45 m up), a steel Warren deck truss on tall steel towers every 60 m
 * Every bridge ends on an abutment with wing walls; every tunnel mouth has a portal with wing walls (a short cut-and-cover box under a street gets a
 * square opening and a parapet instead of an arch); a road bridge over the line stands on two abutment walls either side of the bed.
 * planRailStructures is pure (tested in tests/railStructures.test.ts); buildRailStructures makes the meshes.
 */
export type BridgeType = 'girder' | 'city' | 'arch' | 'truss';

export interface Pier { x: number; z: number; yaw: number; w: number; d: number; y0: number; y1: number; steel: boolean }
export interface Block { x: number; y: number; z: number; yaw: number; w: number; h: number; d: number }
export interface Beam { a: [number, number, number]; b: [number, number, number]; t: number }
export interface Arch { x: number; z: number; yaw: number; len: number; top: number; spring: number; depth: number }
export interface Portal { x: number; y: number; z: number; yaw: number; ow: number; oh: number; box: boolean; dir: 1 | -1 }
export interface RailStructurePlan { bridges: { line: number; from: number; to: number; type: BridgeType; height: number }[]; piers: Pier[]; caps: Block[]; walls: Block[]; beams: Beam[]; arches: Arch[]; portals: Portal[] }

/** the deck's underside below the rail head, and the deck width */
export const DECK_DEPTH = 1.95;
export const deckWidth = (line: RailLine): number => (line.tracks === 2 ? line.trackSpacing + 5.4 : 5.6);
export const TRUSS_DEPTH = 6;

function frame(P: RailProfile, i: number): { tx: number; tz: number; nx: number; nz: number } {
  const a = P.pts[Math.max(0, i - 1)], b = P.pts[Math.min(P.pts.length - 1, i + 1)];
  let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
  return { tx: dx, tz: dz, nx: -dz, nz: dx };
}

export function bridgeType(line: RailLine, b: { from: number; to: number; water: boolean }): { type: BridgeType; height: number } {
  const P = line.profile;
  let h = 0; for (let i = b.from; i <= b.to; i++) h = Math.max(h, P.y[i] - Math.max(P.g[i], 0));
  if (h > 45) return { type: 'truss', height: h };
  if (line.city) return { type: 'city', height: h };
  if (line.scenic && h > 12) return { type: 'arch', height: h };
  return { type: 'girder', height: h };
}

export function planRailStructures(net: RailNetwork): RailStructurePlan {
  const out: RailStructurePlan = { bridges: [], piers: [], caps: [], walls: [], beams: [], arches: [], portals: [] };
  for (const line of net.lines) {
    const P = line.profile, n = P.pts.length, w = deckWidth(line), dbl = line.tracks === 2;
    for (const b of P.bridges) {
      const a = Math.max(0, b.from), e = Math.min(n - 1, b.to), { type, height } = bridgeType(line, b);
      out.bridges.push({ line: line.index, from: a, to: e, type, height });
      const step = type === 'truss' ? 6 : type === 'city' ? 3 : 4;
      const under = (i: number): number => P.y[i] - DECK_DEPTH - (type === 'truss' ? TRUSS_DEPTH : 0);
      // the piers: spaced evenly between the abutments
      const spans = Math.max(1, Math.round((e - a) / step)), at: number[] = [];
      for (let k = 1; k < spans; k++) at.push(Math.round(a + ((e - a) * k) / spans));
      for (const i of at) {
        const f = frame(P, i), top = under(i), base = Math.min(P.g[i], top - 3) - 3, h = top - base;
        const yaw = Math.atan2(f.tx, f.tz);
        if (type === 'city') {
          // NYC / Ironport Elevated ("El") riveted steel portal bent: twin side steel columns straddling the
          // boulevard/race carriageway (zero center pillar in traffic!), heavy cross-girder & diagonal knee braces.
          const legOff = w * 0.5 + 0.65;
          for (const sd of [-1, 1]) {
            const lx = P.pts[i][0] + f.nx * sd * legOff;
            const lz = P.pts[i][1] + f.nz * sd * legOff;
            out.piers.push({ x: lx, z: lz, yaw, w: 0.92, d: 0.92, y0: base, y1: top - 1.1, steel: true });
            // Grounded concrete crash-pier footing extending all the way down into the subsurface foundation (never floats over road cuts!)
            const pedTop = Math.min(P.g[i] + 0.35, top - 5.2);
            const pedBot = base - 2.2;
            const pedH = Math.max(2.2, pedTop - pedBot);
            out.walls.push({ x: lx, y: pedBot + pedH * 0.5, z: lz, yaw, w: 1.45, h: pedH, d: 1.45 });
            // Diagonal steel knee-brace gusset from column into cross-girder
            const kneeY = Math.max(base + 3.2, top - 3.0);
            out.beams.push({
              a: [lx, kneeY, lz],
              b: [P.pts[i][0] + f.nx * sd * (legOff - 2.3), top - 0.85, P.pts[i][1] + f.nz * sd * (legOff - 2.3)],
              t: 0.34,
            });
          }
          // Heavy riveted cross-girder beam spanning cleanly above the street between the twin steel columns
          out.beams.push({
            a: [P.pts[i][0] - f.nx * (legOff + 0.35), top - 0.55, P.pts[i][1] - f.nz * (legOff + 0.35)],
            b: [P.pts[i][0] + f.nx * (legOff + 0.35), top - 0.55, P.pts[i][1] + f.nz * (legOff + 0.35)],
            t: 1.05,
          });
        } else {
          // tall piers get thicker along the track (a 1:40 batter each way), so a 150 m tower is not a stick
          out.piers.push({ x: P.pts[i][0], z: P.pts[i][1], yaw, w: type === 'truss' ? w + 1 : w * 0.78, d: Math.max(2.4, h * 0.05), y0: base, y1: top, steel: type === 'truss' });
        }
      }
      // Longitudinal dark-steel plate girders, upper safety parapet truss rails & diagonal lattice struts along NYC-style city elevated viaducts
      if (type === 'city') {
        const edgeOff = w * 0.5 + 0.15;
        const stepG = 2; // every 20 m span
        for (let k = a; k < e; k += stepG) {
          const k2 = Math.min(e, k + stepG);
          const f0 = frame(P, k), f1 = frame(P, k2);
          const y0 = P.y[k] - DECK_DEPTH * 0.52, y1 = P.y[k2] - DECK_DEPTH * 0.52;
          const r0 = P.y[k] + 1.15, r1 = P.y[k2] + 1.15;
          for (const sd of [-1, 1]) {
            const ax = P.pts[k][0] + f0.nx * sd * edgeOff, az = P.pts[k][1] + f0.nz * sd * edgeOff;
            const bx = P.pts[k2][0] + f1.nx * sd * edgeOff, bz = P.pts[k2][1] + f1.nz * sd * edgeOff;
            // Heavy riveted lower plate girder
            out.beams.push({ a: [ax, y0, az], b: [bx, y1, bz], t: 0.78 });
            // Short lattice panels follow the girder grade. Put transverse
            // floor beams below the tracks so the underside reads from the road.
            const bays = Math.max(1, Math.ceil(Math.hypot(bx-ax,bz-az)/3.6));
            const point = (j:number, high:boolean): [number,number,number] => {
              const u=j/bays;
              return [ax+(bx-ax)*u, high ? r0+(r1-r0)*u : y0+(y1-y0)*u+.34, az+(bz-az)*u];
            };
            out.beams.push({a:point(0,true),b:point(bays,true),t:.13});
            for(let j=0;j<bays;j++){
              out.beams.push({a:point(j,false),b:point(j,true),t:.11});
              out.beams.push({a:point(j,!!(j%2)),b:point(j+1,!(j%2)),t:.095});
              if(sd===1){
                const u=j/bays;
                const end=(sign:number):[number,number,number]=>[
                  P.pts[k][0]*(1-u)+P.pts[k2][0]*u+sign*edgeOff*(f0.nx*(1-u)+f1.nx*u),
                  y0+(y1-y0)*u-.39,
                  P.pts[k][1]*(1-u)+P.pts[k2][1]*u+sign*edgeOff*(f0.nz*(1-u)+f1.nz*u)];
                out.beams.push({a:end(-1),b:end(1),t:.32});
              }
            }
            if(k2===e)out.beams.push({a:point(bays,false),b:point(bays,true),t:.11});
          }
        }
      }
      // abutments at both ends, with wing walls running back along the bank
      for (const [i, dir] of [[a, -1], [e, 1]] as [number, 1 | -1][]) {
        const f = frame(P, i), top = P.y[i] - 0.1, bot = Math.min(P.g[i], top - 2) - 1.5, h = top - bot, yaw = Math.atan2(f.tx, f.tz);
        out.walls.push({ x: P.pts[i][0], y: bot + h / 2, z: P.pts[i][1], yaw, w: w + 2, h, d: 3 });
        for (const sd of [-1, 1]) {
          const lat = sd * (w / 2 + 0.6), back = dir * 5;
          out.walls.push({ x: P.pts[i][0] + f.nx * lat + f.tx * back, y: bot + h / 2, z: P.pts[i][1] + f.nz * lat + f.tz * back, yaw, w: 0.8, h, d: 9 });
        }
      }
      // the arches: one per span, from pier to pier, the crown 2.2 m under the deck; the spring no lower than the ground at either pier
      if (type === 'arch') {
        const ends = [a, ...at, e];
        for (let k = 0; k + 1 < ends.length; k++) {
          const i0 = ends[k], i1 = ends[k + 1], im = Math.round((i0 + i1) / 2), f = frame(P, im);
          const len = Math.hypot(P.pts[i1][0] - P.pts[i0][0], P.pts[i1][1] - P.pts[i0][1]), top = (P.y[i0] + P.y[i1]) / 2 - DECK_DEPTH;
          const ground = Math.max(Math.min(P.g[i0], P.g[i1]), top - len * 0.85);
          if (top - ground < 4) continue;
          out.arches.push({ x: (P.pts[i0][0] + P.pts[i1][0]) / 2, z: (P.pts[i0][1] + P.pts[i1][1]) / 2, yaw: Math.atan2(-f.tz, f.tx), len, top, spring: ground - top, depth: w * 0.86 });
        }
      }
      // the truss: two Warren girders under the deck edges (top and bottom chords, diagonals every 6 m) and lateral bracing between the bottom chords
      if (type === 'truss') {
        const lat = w / 2 - 0.4;
        const pt = (s: number, l: number, dy: number): [number, number, number] => {
          const f = Math.max(a, Math.min(e, s / 10)), i = Math.min(e - 1, Math.floor(f)), t = f - i, fr = frame(P, i);
          const x = P.pts[i][0] + (P.pts[i + 1][0] - P.pts[i][0]) * t, z = P.pts[i][1] + (P.pts[i + 1][1] - P.pts[i][1]) * t, y = P.y[i] + (P.y[i + 1] - P.y[i]) * t;
          return [x + fr.nx * l, y - DECK_DEPTH + dy, z + fr.nz * l];
        };
        const s0 = P.cum[a], s1 = P.cum[e], panels = Math.max(2, Math.round((s1 - s0) / 6)), ds = (s1 - s0) / panels;
        for (const sd of [-1, 1]) for (let k = 0; k < panels; k++) {
          const sa = s0 + k * ds, sb = sa + ds, l = sd * lat;
          out.beams.push({ a: pt(sa, l, 0), b: pt(sb, l, 0), t: 0.7 }, { a: pt(sa, l, -TRUSS_DEPTH), b: pt(sb, l, -TRUSS_DEPTH), t: 0.7 });
          out.beams.push(k % 2 ? { a: pt(sa, l, 0), b: pt(sb, l, -TRUSS_DEPTH), t: 0.45 } : { a: pt(sa, l, -TRUSS_DEPTH), b: pt(sb, l, 0), t: 0.45 });
          if (sd > 0 && k % 2 === 0) out.beams.push({ a: pt(sa, -lat, -TRUSS_DEPTH), b: pt(sb, lat, -TRUSS_DEPTH), t: 0.3 }, { a: pt(sa, lat, -TRUSS_DEPTH), b: pt(sb, -lat, -TRUSS_DEPTH), t: 0.3 });
        }
      }
    }
    // tunnel portals: an arched face in rock cuttings and long tunnels; a square box mouth with a parapet where a short cut-and-cover passes under a street
    for (const t of P.tunnels) {
      const box = (t.to - t.from) * 10 <= 90, ow = dbl ? 6.4 : 3.6, oh = box ? 5.6 : 6.2;
      for (const [i, dir] of [[t.from, 1], [t.to, -1]] as [number, 1 | -1][]) {
        const f = frame(P, i);
        out.portals.push({ x: P.pts[i][0], y: P.y[i], z: P.pts[i][1], yaw: Math.atan2(f.tx, f.tz), ow, oh, box, dir });
      }
    }
  }
  // road bridges over the railway: two abutment walls along the track either side of the bed, up to the deck
  for (const c of net.crossings) {
    if (c.kind !== 'roadOver') continue;
    const line = net.lines[c.line], P = line.profile, i = Math.max(1, Math.min(P.pts.length - 2, Math.round(c.s / 10))), f = frame(P, i);
    const sin = Math.max(0.35, Math.abs(c.rx * f.tz - c.rz * f.tx)), deck = Math.max(c.roadY, c.railY + 7.4) - 1.2, bed = (line.tracks === 2 ? line.trackSpacing / 2 : 0) + 5;
    const h = deck - (c.railY - 0.6), yaw = Math.atan2(f.tx, f.tz);
    for (const sd of [-1, 1]) out.walls.push({ x: c.x + f.nx * sd * bed, y: c.railY - 0.6 + h / 2, z: c.z + f.nz * sd * bed, yaw, w: 1.2, h, d: (c.half / sin) * 2 + 6 });
  }
  return out;
}

/** a box with its top shrunk by `taper` (1: straight): a battered pier */
function taperedBox(taper: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1), p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let k = 0; k < p.count; k++) if (p.getY(k) > 0) { p.setX(k, p.getX(k) * taper); p.setZ(k, p.getZ(k) * taper); }
  g.computeVertexNormals();
  return g;
}

export function buildRailStructures(plan: RailStructurePlan, mats: { concrete: THREE.Material; steel: THREE.Material }): THREE.Group {
  const G = new THREE.Group(); G.name = 'rail-structures';
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), sc = new THREE.Vector3(), tp = new THREE.Vector3();
  const girderSteel = new THREE.MeshStandardMaterial({ color: 0x3b444b, metalness: 0.72, roughness: 0.48 });   // weathered NYC dark elevated viaduct steel
  const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, n: number, set: (k: number) => void): void => {
    if (!n) return;
    const im = new THREE.InstancedMesh(geo, mat, n);
    for (let k = 0; k < n; k++) { set(k); im.setMatrixAt(k, m4); }
    im.castShadow = im.receiveShadow = true; G.add(im);
  };
  const piers = plan.piers.filter((p) => !p.steel), towers = plan.piers.filter((p) => p.steel);
  const pierSet = (L: Pier[]) => (k: number): void => { const p = L[k], h = Math.max(1, p.y1 - p.y0); q.setFromAxisAngle(up, p.yaw); m4.compose(tp.set(p.x, p.y0 + h / 2, p.z), q, sc.set(p.w, h, p.d)); };
  inst(taperedBox(0.8), mats.concrete, piers.length, pierSet(piers));
  inst(taperedBox(0.55), girderSteel, towers.length, pierSet(towers));
  const blocks = [...plan.caps, ...plan.walls];
  inst(new THREE.BoxGeometry(1, 1, 1), mats.concrete, blocks.length, (k) => { const b = blocks[k]; q.setFromAxisAngle(up, b.yaw); m4.compose(tp.set(b.x, b.y, b.z), q, sc.set(b.w, b.h, b.d)); });
  // truss members: unit boxes stretched from end to end
  const dir = new THREE.Vector3(), zAxis = new THREE.Vector3(0, 0, 1);
  inst(new THREE.BoxGeometry(1, 1, 1), girderSteel, plan.beams.length, (k) => {
    const b = plan.beams[k]; dir.set(b.b[0] - b.a[0], b.b[1] - b.a[1], b.b[2] - b.a[2]); const L = dir.length() || 1;
    q.setFromUnitVectors(zAxis, dir.multiplyScalar(1 / L));
    m4.compose(tp.set((b.a[0] + b.b[0]) / 2, (b.a[1] + b.b[1]) / 2, (b.a[2] + b.b[2]) / 2), q, sc.set(b.t, b.t, L + b.t));
  });
  // arches: a spandrel wall per span whose underside is the arch (a half-ellipse from pier to pier), extruded across the deck
  const archGeo: THREE.BufferGeometry[] = [];
  for (const a of plan.arches) {
    const s = new THREE.Shape(), hl = a.len / 2, crown = -2.2;
    s.moveTo(-hl, 0); s.lineTo(hl, 0); s.lineTo(hl, a.spring);
    for (let k = 1; k < 16; k++) { const th = (k / 16) * Math.PI; s.lineTo(hl * Math.cos(th), a.spring + (crown - a.spring) * Math.sin(th)); }
    s.lineTo(-hl, a.spring); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: a.depth, bevelEnabled: false, curveSegments: 4 });
    g.translate(0, 0, -a.depth / 2); g.rotateY(a.yaw); g.translate(a.x, a.top, a.z);
    archGeo.push(g);
  }
  // portals: a face with an arched (or, on a box, square) opening, and two wing walls splayed 30 degrees back into the cutting
  for (const p of plan.portals) {
    const W2 = p.ow + 7, top = p.box ? p.oh + 1.6 : p.oh + 4.5, s = new THREE.Shape();
    s.moveTo(-W2, -2.5); s.lineTo(W2, -2.5); s.lineTo(W2, top); s.lineTo(-W2, top); s.closePath();
    const hole = new THREE.Path();
    if (p.box) { hole.moveTo(-p.ow, 0); hole.lineTo(p.ow, 0); hole.lineTo(p.ow, p.oh); hole.lineTo(-p.ow, p.oh); hole.lineTo(-p.ow, 0); }
    else { hole.moveTo(-p.ow, 0); hole.lineTo(p.ow, 0); hole.lineTo(p.ow, p.oh - p.ow * 0.6); hole.absarc(0, p.oh - p.ow * 0.6, p.ow, 0, Math.PI, false); hole.lineTo(-p.ow, 0); }
    s.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(s, { depth: 3, bevelEnabled: false });
    const back = p.dir === 1 ? -3 : 0;
    g.translate(0, 0, back); g.rotateY(p.yaw); g.translate(p.x, p.y, p.z);
    archGeo.push(g);
    if (p.box) {
      // the parapet along the street over the box
      const pg = new THREE.BoxGeometry(W2 * 2, 1.1, 0.4); pg.translate(0, top + 0.55, back + (p.dir === 1 ? 0.2 : 2.8)); pg.rotateY(p.yaw); pg.translate(p.x, p.y, p.z); archGeo.push(pg);
    }
    for (const sd of [-1, 1]) {
      const wg = new THREE.BoxGeometry(0.9, top + 2.5, 10);
      // out from the face's corner, back along the approach (away from the tunnel), splayed outward
      wg.translate(0, (top - 2.5) / 2, -p.dir * 5); wg.rotateY(sd * p.dir * (Math.PI / 6)); wg.translate(sd * W2, 0, back + (p.dir === 1 ? 0 : 3));
      wg.rotateY(p.yaw); wg.translate(p.x, p.y, p.z); archGeo.push(wg);
    }
  }
  if (archGeo.length) {
    // one draw for every arch, portal and wing wall (non-indexed so extrusions and boxes merge)
    const parts = archGeo.map((g) => (g.index ? g.toNonIndexed() : g));
    const count = parts.reduce((a, g) => a + g.getAttribute('position').count, 0), pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), uv = new Float32Array(count * 2);
    let o = 0;
    for (const g of parts) {
      g.computeVertexNormals();
      const p = g.getAttribute('position'), nn = g.getAttribute('normal'), u = g.getAttribute('uv');
      for (let k = 0; k < p.count; k++) {
        pos[(o + k) * 3] = p.getX(k); pos[(o + k) * 3 + 1] = p.getY(k); pos[(o + k) * 3 + 2] = p.getZ(k);
        nor[(o + k) * 3] = nn.getX(k); nor[(o + k) * 3 + 1] = nn.getY(k); nor[(o + k) * 3 + 2] = nn.getZ(k);
        uv[(o + k) * 2] = u ? u.getX(k) * 0.08 : 0; uv[(o + k) * 2 + 1] = u ? u.getY(k) * 0.08 : 0;
      }
      o += p.count; g.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, mats.concrete); mesh.castShadow = mesh.receiveShadow = true; mesh.name = 'rail-arches-portals'; G.add(mesh);
  }
  // Warm street-underpass soffit lights tucked under NYC city elevated cross-girders (illuminates road overpasses at night!)
  const cityCaps = plan.beams.filter((b) => Math.abs(b.t - 1.05) < 0.02);
  if (cityCaps.length) {
    const soffitMat = new THREE.MeshBasicMaterial({ color: 0xffe4ad, toneMapped: false });
    inst(new THREE.BoxGeometry(2.6, 0.18, 0.36), soffitMat, cityCaps.length, (k) => {
      const b = cityCaps[k];
      dir.set(b.b[0] - b.a[0], 0, b.b[2] - b.a[2]);
      const L = dir.length() || 1;
      q.setFromUnitVectors(zAxis, dir.multiplyScalar(1 / L));
      m4.compose(tp.set((b.a[0] + b.b[0]) / 2, (b.a[1] + b.b[1]) / 2 - 0.62, (b.a[2] + b.b[2]) / 2), q, sc.set(1, 1, 1));
    });
  }
  return G;
}
