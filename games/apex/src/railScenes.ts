import { metroCar } from './metroCar';
import * as THREE from 'three';
import type { RailLine, RailNetwork, Train, TrainSim } from './sim/rail';
import { type RailProfile, profileModeAt } from './sim/railProfile';
import { clockText } from './sim/timetable';
import { mergeByMaterial, mergeStaticScenery } from './carBatch';
import { buildMetroTrack, planMetroTrack, spare } from './structures/metroTrack';
import { bendToTrack, onTrack } from './structures/trackBend';
import { buildMetroTubes, buildSubwayStations } from './structures/subwayStation';
import { PIT, TOWER, type StreetMats, stairTower, subwayEntrance } from './structures/metroStreet';
import { buildRailStructures, planRailStructures } from './structures/railStructures';
import { locomotive as libLocomotive, wagon as libWagon, type WagonKind } from './library/industrial';

/**
 * Railways in the world: ballast and rails laid on the carved ground, bridges on piers, tunnel portals, level crossings with flashing lights and gates,
 * platforms, canopies and station buildings, and the trains themselves (a few meshes per train, positioned from the sim every frame).
 */
/**
 * Bridges another builder carries instead (the Ironworks circuit's through plate-girder span over its rail underpass): the line's own deck, side walls,
 * piers, caps and abutments are left out along them, and the ballast, sleepers and rails are laid on the other builder's deck at the profile's height
 * as everywhere else (so the trains run where they always did). Set before the rail scenes are built (region.ts).
 */
let carriedBridges: { line: number; from: number; to: number }[] = [];

/** a departure board's canvas, painted dark until the camera comes near and draws the timetable: a canvas with no 2D context yet has no pixels, so its
 *  first upload failed ("CopyExternalImageToTexture(): Browser fails extracting valid resource", ~25 a race start, 2026-12-21) */
function blankBoard(cv: HTMLCanvasElement): void {
  const g = cv.getContext('2d');
  if (g) { g.fillStyle = '#05080d'; g.fillRect(0, 0, cv.width, cv.height); }
}

export function setCarriedRailBridges(list: { line: number; from: number; to: number }[]): void { carriedBridges = list; }

interface Acc { pos: number[]; uv: number[]; idx: number[]; v: number }
const acc = (): Acc => ({ pos: [], uv: [], idx: [], v: 0 });
function accMesh(a: Acc, mat: THREE.Material, shadow = true): THREE.Mesh | null {
  if (!a.pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(a.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(a.uv, 2)); g.setIndex(a.idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.receiveShadow = shadow; m.castShadow = false; m.frustumCulled = true; return m;
}
const rng = (seed: number): (() => number) => { let s = seed | 0 || 1; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; };

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat?: [number, number]): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

/** tangent and normal at a profile sample */
function frame(P: RailProfile, i: number): { tx: number; tz: number; nx: number; nz: number } {
  const a = P.pts[Math.max(0, i - 1)], b = P.pts[Math.min(P.pts.length - 1, i + 1)];
  let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
  return { tx: dx, tz: dz, nx: -dz, nz: dx };
}

/** a sign that reads the right way from both sides */
function signFaces(w: number, h: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), a = w / 2, b = h / 2, d = 0.012;
  g.setAttribute('position', new THREE.Float32BufferAttribute([-a, b, d, a, b, d, -a, -b, d, a, -b, d, a, b, -d, -a, b, -d, a, -b, -d, -a, -b, -d], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 0, 0, 1, 0, 0, 1, 1, 1, 0, 0, 1, 0], 2)); g.setIndex([0, 2, 1, 2, 3, 1, 4, 6, 5, 6, 7, 5]); return g;
}
/** the profile sample an underground station is built round */
const stopSample = (P: RailProfile, s: number): number => Math.max(1, Math.min(P.pts.length - 2, Math.round(s / 10)));

export interface RailScenes {
  group: THREE.Group;
  /** call every frame with the clock in seconds; pass `cam` while driving to distance-cull far trains & stations */
  update: (t: number, dt: number, cam?: THREE.Vector3) => void;
  /** is this point within r metres of the track (for clearing trees and grass)? */
  near: (x: number, z: number, r: number) => boolean;
  /** the station buildings and freight sheds as placed (world centre, half sizes along the local x and z, the yaw): solid, and checked against the roads */
  buildings: { x: number; z: number; hw: number; hd: number; rot: number; kind: 'station' | 'depot'; moved: boolean }[];
  /** world-space spots to look at */
  shots: { name: string; cam: [number, number, number]; at: [number, number, number] }[];
  /** the car a player is sitting in (src/railRide): its outside is not drawn, they see its inside */
  riding: { id: number; car: number } | null;
}

export function buildRailScenes(o: { net: RailNetwork; sim: TrainSim | null; ground: (x: number, z: number) => number; /** the drivable surface (road pavement where there is one): the crossing's pavement markings are laid on it */ surface?: (x: number, z: number) => number;
  /** a road's footprint here (carriageway, shoulders, verges): a station building or freight shed is never stood on one; it goes to the other side of the
   *  track, further along the platform or further back, the way a real depot faces the line and the road from beside them */
  keepOut?: (x: number, z: number) => boolean;
  /** distance to the nearest road centreline: a station's building and single platform go on the side away from it */
  roadDist?: (x: number, z: number) => number }): RailScenes {
  const { net } = o, group = new THREE.Group(); group.name = 'rail-scenes';
  const ballastMap = (tie: string): THREE.CanvasTexture => canvasTex(128, 128, (g) => {
    const r = rng(3);
    g.fillStyle = '#5d5a55'; g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 2600; i++) { const v = 70 + Math.floor(r() * 80); g.fillStyle = `rgb(${v},${v - 3},${v - 8})`; g.fillRect(r() * 128, r() * 128, 1 + r() * 2, 1 + r() * 2); }
    g.fillStyle = tie; for (let y = 8; y < 128; y += 32) g.fillRect(14, y, 100, 7);                    // sleepers
  }, [1, 1]);
  const ballast = new THREE.MeshStandardMaterial({ map: ballastMap('#3b3329'), roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x9a9da1, metalness: 0.85, roughness: 0.32, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const concreteTex = canvasTex(128, 128, (g) => { const r = rng(9); g.fillStyle = '#8e8c87'; g.fillRect(0, 0, 128, 128); for (let i = 0; i < 1800; i++) { const v = 110 + r() * 60; g.fillStyle = `rgba(${v},${v},${v - 6},0.5)`; g.fillRect(r() * 128, r() * 128, 1 + r() * 3, 1 + r() * 2); } }, [1, 1]);
  const concrete = new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.95, side: THREE.DoubleSide });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 1, side: THREE.DoubleSide });
  const A = { ballast: acc(), steel: acc(), deck: acc(), wall: acc(), lining: acc() };

  const strip = (P: RailProfile, i0: number, i1: number, lat0: number, lat1: number, y: number, a: Acc, uvLen: number, trackLat = 0): void => {
    const base = a.v; let dist = 0;
    for (let i = i0; i <= i1; i++) {
      const f = frame(P, i), p = P.pts[i];
      if (i > i0) dist += Math.hypot(p[0] - P.pts[i - 1][0], p[1] - P.pts[i - 1][1]);
      a.pos.push(p[0] + f.nx * (trackLat + lat0), P.y[i] + y, p[1] + f.nz * (trackLat + lat0), p[0] + f.nx * (trackLat + lat1), P.y[i] + y, p[1] + f.nz * (trackLat + lat1));
      a.uv.push(0, dist / uvLen, 1, dist / uvLen);
    }
    for (let i = 0; i < i1 - i0; i++) { const q = base + i * 2; a.idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }   // wound to face up (the other way culled the bed and rail heads from above)
    a.v += (i1 - i0 + 1) * 2;
  };
  /** a strip whose two edges stand at different heights (the ballast shoulders) */
  const slope = (P: RailProfile, i0: number, i1: number, lat0: number, y0: number, lat1: number, y1: number, a: Acc, uvLen: number, trackLat = 0): void => {
    const base = a.v; let dist = 0;
    for (let i = i0; i <= i1; i++) {
      const f = frame(P, i), p = P.pts[i];
      if (i > i0) dist += Math.hypot(p[0] - P.pts[i - 1][0], p[1] - P.pts[i - 1][1]);
      a.pos.push(p[0] + f.nx * (trackLat + lat0), P.y[i] + y0, p[1] + f.nz * (trackLat + lat0), p[0] + f.nx * (trackLat + lat1), P.y[i] + y1, p[1] + f.nz * (trackLat + lat1));
      a.uv.push(0, dist / uvLen, 1, dist / uvLen);
    }
    for (let i = 0; i < i1 - i0; i++) { const q = base + i * 2; a.idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }   // wound to face up (the other way culled the bed and rail heads from above)
    a.v += (i1 - i0 + 1) * 2;
  };
  // timber sleepers: real boxes every 0.65 m, instanced in 300 m pieces and drawn within ~450 m of the camera (the ballast texture's painted sleepers
  // carry the look further out)
  const sleeperGeo = new THREE.BoxGeometry(2.6, 0.16, 0.24), sleeperMat = new THREE.MeshStandardMaterial({ color: 0x4d4034, roughness: 0.95 });
  const sleeperCull: { m: THREE.InstancedMesh; cx: number; cz: number }[] = [];
  const sleepers = (P: RailProfile, i0: number, i1: number, trackLat: number): void => {
    const mats: THREE.Matrix4[] = [];
    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    const flush = (): void => {
      if (!mats.length) return;
      const im = new THREE.InstancedMesh(sleeperGeo, sleeperMat, mats.length);
      let cx = 0, cz = 0; const v = new THREE.Vector3();
      mats.forEach((m, k) => { im.setMatrixAt(k, m); v.setFromMatrixPosition(m); cx += v.x; cz += v.z; });
      im.receiveShadow = true; im.castShadow = false; im.frustumCulled = true; im.computeBoundingSphere();
      group.add(im); sleeperCull.push({ m: im, cx: cx / mats.length, cz: cz / mats.length }); mats.length = 0;
    };
    let carry = 0;
    for (let i = i0; i < i1; i++) {
      const a = P.pts[i], b = P.pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1e-3) continue;
      const f = frame(P, i);
      q.setFromAxisAngle(up, Math.atan2(f.tx, f.tz));
      for (let t = carry; t < L; t += 0.65) {
        const k = t / L, y = P.y[i] + (P.y[i + 1] - P.y[i]) * k;
        mats.push(new THREE.Matrix4().compose(new THREE.Vector3(a[0] + (b[0] - a[0]) * k + f.nx * trackLat, y - 0.21, a[1] + (b[1] - a[1]) * k + f.nz * trackLat), q, one));
        if (mats.length >= 460) flush();                                               // about 300 m a piece
      }
      carry = ((carry - L) % 0.65 + 0.65) % 0.65;
    }
    flush();
  };
  /** a vertical face along the line, facing +normal (flip: facing -normal) */
  const wall = (P: RailProfile, i0: number, i1: number, lat: number, yLo: number, yHi: number, a: Acc, flip = false): void => {
    const base = a.v;
    for (let i = i0; i <= i1; i++) { const f = frame(P, i), p = P.pts[i]; a.pos.push(p[0] + f.nx * lat, P.y[i] + yLo, p[1] + f.nz * lat, p[0] + f.nx * lat, P.y[i] + yHi, p[1] + f.nz * lat); a.uv.push(0, i * 0.2, 1, i * 0.2); }
    for (let i = 0; i < i1 - i0; i++) { const q = base + i * 2; if (flip) a.idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); else a.idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
    a.v += (i1 - i0 + 1) * 2;
  };

  const corridor = new Map<number, number[]>();
  // the corridor: each track segment (x0, z0, x1, z1, extra half-width) filed under every 24 m cell it passes, so near() measures to the line itself, not to
  // sample points (points 8 m apart left grass growing on the ballast between them)
  const addCorr = (x0: number, z0: number, x1: number, z1: number, extra: number): void => {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(L / 12)), seen = new Set<number>();
    for (let s = 0; s <= n; s++) { const x = x0 + (x1 - x0) * s / n, z = z0 + (z1 - z0) * s / n, k = Math.floor(x / 24) * 8192 + Math.floor(z / 24); if (seen.has(k)) continue; seen.add(k); let a = corridor.get(k); if (!a) { a = []; corridor.set(k, a); } a.push(x0, z0, x1, z1, extra); }
  };

  for (const line of net.lines) {
    const P = line.profile, n = P.pts.length, dbl = line.tracks === 2, sp = line.trackSpacing;
    const lats = dbl ? [-sp / 2, sp / 2] : [0];
    // the open runs, carried 60 m into each tunnel (as far as its lining): the track used to stop 10 m short of every portal. City lines have their own track (metroTrack.ts)
    const laid = (k: number): boolean => { for (let q = Math.max(0, k - 6); q <= Math.min(n - 1, k + 7); q++) if (P.mode[q] !== 'tunnel') return true; return false; };
    for (let i = 0; i + 1 < n && !line.city; i++) {
      if (!laid(i)) continue;
      let j = i; while (j + 1 < n && laid(j)) j++;
      if (j > i) {
        for (const lat of lats) {
          // the ballast bed (reference: Locomotives_and_railway_asset_sheet, straight ballasted track): a flat top the sleepers sit in, shoulders sloping away
          strip(P, i, j, -1.5, 1.5, -0.17, A.ballast, 6, lat);                         // 8 cm above the graded ground (-0.25): no fighting with the terrain
          slope(P, i, j, -2.45, -0.62, -1.5, -0.17, A.ballast, 6, lat); slope(P, i, j, 1.5, -0.17, 2.45, -0.62, A.ballast, 6, lat);
          sleepers(P, i, j, lat);
          // the rails: a 74 mm head on a web, standing on the sleepers (rail top at +0.03, where the wheels ride)
          for (const s of [-0.7175, 0.7175]) {
            strip(P, i, j, s - 0.037, s + 0.037, 0.03, A.steel, 6, lat);
            wall(P, i, j, lat + s - 0.037, -0.13, 0.03, A.steel, true); wall(P, i, j, lat + s + 0.037, -0.13, 0.03, A.steel);
          }
        }
      }
      i = j;
    }
    for (let i = 0; i + 1 < n; i++) if (P.mode[i] !== 'tunnel' || P.mode[i + 1] !== 'tunnel') addCorr(P.pts[i][0], P.pts[i][1], P.pts[i + 1][0], P.pts[i + 1][1], dbl ? sp / 2 : 0);
    // bridges and viaducts
    for (const b of P.bridges) {
      const w = (dbl ? sp + 5.4 : 5.6);
      // the run, less any stretch another builder's span carries (its deck meets the span's ends)
      let runs: [number, number][] = [[Math.max(0, b.from), Math.min(n - 1, b.to)]];
      for (const c of carriedBridges) if (c.line === line.index) runs = runs.flatMap(([a, e]): [number, number][] => (c.to <= a || c.from >= e ? [[a, e]] : [[a, c.from], [c.to, e]]).filter(([x, y]) => y > x) as [number, number][]);
      if (!line.city) for (const [a, e] of runs) {                                                           // (the elevated has an open steel deck)
        strip(P, a, e, -w / 2, w / 2, -1.95, A.deck, 4);
        wall(P, a, e, -w / 2, -1.95, -0.1, A.wall); wall(P, a, e, w / 2, -1.95, -0.1, A.wall);
        wall(P, a, e, -w / 2, -0.1, 0.55, A.wall); wall(P, a, e, w / 2, -0.1, 0.55, A.wall);               // ballast retaining walls
      }
    }
    for (const t of P.tunnels) {
      const ow = dbl ? 6.4 : 3.6, oh = 6.2;
      if (line.city) {
        // lined, floored and lit by buildMetroTubes (structures/subwayStation.ts), the stations between by buildSubwayStations
      } else {
        for (const [i0, i1] of [[t.from, Math.min(t.to, t.from + 6)], [Math.max(t.from, t.to - 6), t.to]] as [number, number][]) {
          wall(P, i0, i1, -ow, -0.3, oh, A.lining); wall(P, i0, i1, ow, -0.3, oh, A.lining); strip(P, i0, i1, -ow, ow, oh, A.lining, 6); strip(P, i0, i1, -ow, ow, -0.3, A.lining, 6);
        }
      }
    }
  }
  for (const m of [accMesh(A.ballast, ballast), accMesh(A.steel, steel, false), accMesh(A.deck, concrete), accMesh(A.wall, concrete), accMesh(A.lining, dark)]) if (m) group.add(m);

  // the metro's own track: rails on concrete plinths in the subway, an open steel deck on the elevated, concrete ties at street level, a covered third rail
  const metroBallast = new THREE.MeshStandardMaterial({ map: ballastMap('#8f8b83'), roughness: 1, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  // the station halls and the tunnels between them bring their own floor (and in a hall its rails too)
  const halls = net.lines.filter((l) => l.city).flatMap((l) => l.stops.filter((st) => st.kind !== 'terminus' && profileModeAt(l.profile, st.s) === 'tunnel').map((st) => { const i = stopSample(l.profile, st.s); return { line: l.index, from: i - 5, to: i + 5, name: st.name }; }));
  const tubes = net.lines.filter((l) => l.city).flatMap((l) => l.profile.tunnels.flatMap((t) => spare(t.from, Math.min(l.profile.pts.length - 1, t.to), halls.filter((h) => h.line === l.index).map((h) => [h.from, h.to])).map(([a, b]) => ({ line: l.index, from: a, to: b, dayA: a === t.from, dayB: b === t.to }))));
  const metro = buildMetroTrack(net.lines.filter((l) => l.city).map((l) => planMetroTrack(l, net.crossings, carriedBridges)), { rail: steel, concrete, ballast: metroBallast }, { halls, floors: tubes });
  group.add(metro.group); sleeperCull.push(...metro.near);

  // the civil structures: piers, city columns, arch spans, the deep-gorge truss, abutments, tunnel portals with wing walls, road-bridge abutments (structures/railStructures.ts)
  const structPlan = planRailStructures(net, o.ground);
  if (carriedBridges.length) {
    // nothing of the line's own structure where another builder's span carries it: its piers, caps and abutment walls within its deck's reach of the run
    const pts = carriedBridges.flatMap((c) => { const P = net.lines[c.line]?.profile; return P ? P.pts.slice(c.from, c.to + 1) : []; });
    const off = (x: number, z: number): boolean => !pts.some((q) => Math.hypot(q[0] - x, q[1] - z) < 9);
    structPlan.piers = structPlan.piers.filter((q) => off(q.x, q.z)); structPlan.caps = structPlan.caps.filter((q) => off(q.x, q.z)); structPlan.walls = structPlan.walls.filter((q) => off(q.x, q.z));
    structPlan.beams = structPlan.beams.filter((q) => off((q.a[0] + q.b[0]) / 2, (q.a[2] + q.b[2]) / 2)); structPlan.arches = structPlan.arches.filter((q) => off(q.x, q.z));
  }
  group.add(buildRailStructures(structPlan, { concrete, steel }));
  // tunnel portals, tunnel arch ribs/lighting & stations in a dedicated static group so mergeStaticScenery collapses them cleanly!
  const stationsGroup = new THREE.Group(); stationsGroup.name = 'rail-stations'; stationsGroup.userData.neverSitsOut = true; group.add(stationsGroup);

  // the metro under ground: its stations, and the tunnels between them, lit by their own lamps (structures/subwayStation.ts)
  const subway = buildSubwayStations(halls.map((h) => ({ line: net.lines[h.line], i: (h.from + h.to) / 2, name: h.name })), net.lines.filter((l) => l.city));
  const tubeGroup = buildMetroTubes(tubes.map((t) => ({ line: net.lines[t.line], from: t.from, to: t.to, dayA: t.dayA, dayB: t.dayB })), { map: concreteTex });
  group.add(subway.group, tubeGroup);
  // the tunnels are only to be seen from inside them, or into a mouth: 143,000 triangles were drawn under every street (2026-12-27)
  const mouths = tubes.flatMap((t) => { const P = net.lines[t.line].profile; return [...(t.dayA ? [t.from] : []), ...(t.dayB ? [t.to] : [])].map((i) => onTrack(P, 0, 0, 0, i * 10)); });
  // ---- level crossings ----
  const levels = net.crossings.filter((c) => c.level);
  const postGeo = new THREE.BoxGeometry(0.2, 3.4, 0.2), armGeo = new THREE.BoxGeometry(1, 0.13, 0.13); armGeo.translate(0.5, 0, 0);
  const lampGeo = new THREE.SphereGeometry(0.22, 8, 6);
  const armTex = canvasTex(64, 8, (g) => { for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#f4f4f0' : '#d22'; g.fillRect(i * 8, 0, 8, 8); } });
  const posts = new THREE.InstancedMesh(postGeo, new THREE.MeshStandardMaterial({ color: 0xdcdcdc, roughness: 0.6 }), Math.max(1, levels.length * 2));
  const arms = new THREE.InstancedMesh(armGeo, new THREE.MeshStandardMaterial({ map: armTex, roughness: 0.6 }), Math.max(1, levels.length * 2));
  const lamps = new THREE.InstancedMesh(lampGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), Math.max(1, levels.length * 4));
  lamps.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, levels.length * 4) * 3), 3);
  const lv = levels.map((c) => {
    const line = net.lines[c.line], P = line.profile, y = P.y[Math.max(0, Math.min(P.pts.length - 1, Math.round(c.s / 10)))];
    const span = line.tracks === 2 ? line.trackSpacing + 3 : 2.6, rx = c.rx, rz = c.rz, rgx = -rz, rgz = rx, d = span + 3.4;
    const hw = c.half + 0.6;
    // the track at the crossing: its direction, and the rail height there and its grade (the deck follows both the rails and the road)
    let i = 0; while (i < P.cum.length - 2 && P.cum[i + 1] < c.s) i++;
    const sl = Math.max(1e-6, P.cum[i + 1] - P.cum[i]), t = Math.max(0, Math.min(1, (c.s - P.cum[i]) / sl));
    const yc = P.y[i] + (P.y[i + 1] - P.y[i]) * t, slope = (P.y[i + 1] - P.y[i]) / sl;
    const tx = (P.pts[i + 1][0] - P.pts[i][0]) / sl, tz = (P.pts[i + 1][1] - P.pts[i][1]) / sl;
    const trackLats = line.tracks === 2 ? [-line.trackSpacing / 2, line.trackSpacing / 2] : [0];
    return { c, y, rx, rz, rgx, rgz, d, hw, prog: 0, line, span, yc, slope, tx, tz, trackLats };
  });
  // crossbucks (RAILROAD CROSSING) on the gate posts, as on the reference sheet
  if (lv.length) {
    const boardTex = (word: string): THREE.CanvasTexture => canvasTex(256, 48, (g) => { g.fillStyle = '#f4f4f0'; g.fillRect(0, 0, 256, 48); g.strokeStyle = '#111'; g.lineWidth = 4; g.strokeRect(2, 2, 252, 44); g.fillStyle = '#111'; g.font = '800 30px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(word, 128, 26); });
    const mats2 = [new THREE.MeshStandardMaterial({ map: boardTex('RAILROAD'), roughness: 0.6 }), new THREE.MeshStandardMaterial({ map: boardTex('CROSSING'), roughness: 0.6 })];
    const board = new THREE.PlaneGeometry(1.25, 0.23);
    // Every crossing had 8 board meshes (2 posts x 2 words x 2 faces), about 360 draws a frame over the main, shadow and probe passes. They never move, so
    // they are drawn as 4 instanced meshes (word x front/back; only the fronts cast shadows, as before). The loose boards are kept, hidden, for
    // ?railsigns=0 and the A/B switch group.userData.batchSigns(on).
    const loose = new THREE.Group(); loose.name = 'rail-crossbucks-loose'; group.add(loose);
    const batched = new THREE.Group(); batched.name = 'rail-crossbucks'; group.add(batched);
    const boardM: THREE.Matrix4[][] = [[], [], [], []];
    for (const L of lv) for (const s of [0, 1]) {
      const sign = s ? 1 : -1, px = L.c.x + L.rx * L.d * sign + L.rgx * (L.hw + 1.6) * -sign, pz = L.c.z + L.rz * L.d * sign + L.rgz * (L.hw + 1.6) * -sign;
      const face = Math.atan2(L.rx * -sign, L.rz * -sign);                         // facing the traffic coming toward the tracks
      // each board is two faces back to back, so the words read the right way round from both directions (a double-sided plane mirrors them)
      for (const k of [0, 1]) for (const back of [0, 1]) {
        const b = new THREE.Mesh(board, mats2[k]); b.position.set(px - Math.sin(face) * 0.01 * (back ? 1 : -1), L.y + 3.25, pz - Math.cos(face) * 0.01 * (back ? 1 : -1));
        b.rotation.set(0, face + (back ? Math.PI : 0), (k ? Math.PI / 4 : -Math.PI / 4) * (back ? -1 : 1), 'YXZ'); b.castShadow = !back; loose.add(b);
        b.updateMatrix(); boardM[k * 2 + back].push(b.matrix.clone());
      }
    }
    boardM.forEach((list, j) => {
      const im = new THREE.InstancedMesh(board, mats2[j >> 1], list.length);
      list.forEach((m, i) => im.setMatrixAt(i, m));
      im.instanceMatrix.needsUpdate = true; im.castShadow = (j & 1) === 0; im.receiveShadow = false;
      im.computeBoundingSphere(); batched.add(im);
    });
    const setBatched = (on: boolean): void => { batched.visible = on; loose.visible = !on; };
    setBatched(!(typeof location !== 'undefined' && location.search.includes('railsigns=0')));
    group.userData.batchSigns = setBatched;
  }
  const m4 = new THREE.Matrix4(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), tp = new THREE.Vector3(), sc = new THREE.Vector3(), colr = new THREE.Color();
  lv.forEach((L, i) => {
    // post for traffic moving +road direction stands before the tracks on its right; the other mirrors it
    for (const s of [0, 1]) {
      const sign = s ? 1 : -1, px = L.c.x + L.rx * L.d * sign + L.rgx * (L.hw + 1.6) * -sign, pz = L.c.z + L.rz * L.d * sign + L.rgz * (L.hw + 1.6) * -sign;
      posts.setMatrixAt(i * 2 + s, m4.makeTranslation(px, L.y + 1.5, pz));
    }
  });
  posts.instanceMatrix.needsUpdate = true; group.add(posts, arms, lamps);
  posts.castShadow = true;

  // ---- stations ----
  const brick = new THREE.MeshStandardMaterial({ map: canvasTex(128, 64, (g) => { g.fillStyle = '#8a4a3a'; g.fillRect(0, 0, 128, 64); g.fillStyle = '#6e3a2e'; for (let y = 0; y < 64; y += 8) for (let x = (y / 8) % 2 ? 0 : 8; x < 128; x += 16) g.fillRect(x, y, 14, 6); g.fillStyle = '#243447'; for (let x = 10; x < 128; x += 28) g.fillRect(x, 22, 12, 22); }, [3, 1]), roughness: 0.9 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x3d4650, roughness: 0.7, metalness: 0.3 });
  const shedMat = new THREE.MeshStandardMaterial({ map: canvasTex(64, 64, (g) => { g.fillStyle = '#7e8a93'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#6a757d'; for (let x = 0; x < 64; x += 6) g.fillRect(x, 0, 2, 64); }, [10, 1]), roughness: 0.6, metalness: 0.5 });
  const containerMats = [0xb5453a, 0x2f6aa5, 0xd9a21b, 0x4d7a4c, 0x8a8f96].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, metalness: 0.2 }));
  const stationShots: RailScenes['shots'] = [];
  const depGroup = new THREE.Group(); depGroup.name = 'rail-departure-boards'; group.add(depGroup);
  const depBoards: { id: string; name: string; x: number; z: number; cv: HTMLCanvasElement; tx: THREE.CanvasTexture; drawn: number }[] = [];
  const drawBoard = (b: (typeof depBoards)[number]): void => {
    const sim = o.sim; if (!sim) return;
    const g = b.cv.getContext('2d')!, W = 512, H = 288;
    g.fillStyle = '#071326'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#ffb000'; g.font = '700 26px "JetBrains Mono", Consolas, monospace'; g.textAlign = 'left'; g.fillText('DEPARTURES', 16, 34);
    g.textAlign = 'right'; g.fillText(clockText(sim.now), W - 16, 34);
    g.fillStyle = '#9fb3cc'; g.font = '600 17px Outfit, Arial, sans-serif'; g.textAlign = 'left'; g.fillText(b.name.toUpperCase(), 16, 58);
    const rows = sim.departures(b.id, 5);
    g.font = '700 22px "JetBrains Mono", Consolas, monospace';
    rows.forEach((d, i) => {
      const y = 98 + i * 38;
      g.fillStyle = '#ffd24a'; g.textAlign = 'left'; g.fillText(clockText(d.time), 16, y);
      g.fillStyle = '#ffffff'; g.font = '600 21px Outfit, Arial, sans-serif'; g.fillText(d.dest.length > 18 ? d.dest.slice(0, 17) + '…' : d.dest, 104, y);
      g.font = '700 20px "JetBrains Mono", Consolas, monospace'; g.textAlign = 'right';
      g.fillStyle = d.status === 'boarding' ? '#3dff8a' : d.status === 'late' ? '#ff6b5e' : '#ffd24a';
      g.fillText(d.status === 'boarding' ? 'BOARDING' : d.status === 'late' ? 'EXP ' + clockText(d.expected) : d.status === 'due' ? 'DUE' : 'ON TIME', W - 16, y);
      g.fillStyle = '#7f93ad'; g.textAlign = 'left'; g.font = '600 15px Outfit, Arial, sans-serif'; g.fillText(`${d.serviceNo} · platform ${d.platform}`, 104, y + 17);
      g.font = '700 22px "JetBrains Mono", Consolas, monospace';
    });
    if (!rows.length) { g.fillStyle = '#9fb3cc'; g.textAlign = 'left'; g.font = '600 20px Outfit, Arial, sans-serif'; g.fillText('No more departures today', 16, 110); }
    b.tx.needsUpdate = true;
  };
  // the group's local x maps to world (tz, -tx), local z to (tx, tz) (rotation.y = atan2(tx, tz))
  const world = (x: number, z: number, tx: number, tz: number, lx: number, lz: number): { x: number; z: number } => ({ x: x + lx * tz + lz * tx, z: z - lx * tx + lz * tz });
  /** the first spot (side, set-back, slide along the track) where a building hw x hd (local half sizes, 1.5 m more) stands clear of every road */
  const site = (x: number, z: number, tx: number, tz: number, hw: number, hd: number, sideList: number[], backs: number[], slides: number[]): { lx: number; lz: number; moved: boolean } | null => {
    if (!o.keepOut) return { lx: sideList[0] * backs[0], lz: 0, moved: false };
    for (const dz of slides) for (const sd of sideList) for (const b of backs) {
      const lx = sd * b;
      let clear = true;
      for (let u = -1; u <= 1 && clear; u += 0.25) for (let v = -1; v <= 1 && clear; v += 0.125) {
        const p = world(x, z, tx, tz, lx + u * (hw + 1.5), dz + v * (hd + 1.5));
        if (o.keepOut(p.x, p.z)) clear = false;
      }
      if (clear) return { lx, lz: dz, moved: !(dz === 0 && sd === sideList[0] && b === backs[0]) };
    }
    return null;                                                                       // nowhere clear: the platform stands alone (a halt)
  };
  let boardClock = 0;
  const buildings: RailScenes['buildings'] = [];
  // Shared subway & NYC Elevated ("El") station architectural materials (hoisted outside loop so mergeStaticScenery batches all stations into ~6 draw calls!)
  const metroGreen = new THREE.MeshStandardMaterial({ color: 0x1d4d3a, roughness: 0.44, metalness: 0.66 });
  const subSteel = new THREE.MeshStandardMaterial({ color: 0x225c46, emissive: 0x1a3d2f, emissiveIntensity: 0.48, roughness: 0.42, metalness: 0.58 });
  const subConcrete = new THREE.MeshStandardMaterial({ map: concreteTex, emissiveMap: concreteTex, emissive: 0xffebd0, emissiveIntensity: 0.30, roughness: 0.88 });
  const stairDark = new THREE.MeshStandardMaterial({ color: 0x161a1f, roughness: 0.9 });
  const globeGlow = new THREE.MeshStandardMaterial({ color: 0x52f2b0, emissive: 0x1ee694, emissiveIntensity: 1.6, roughness: 0.15 });
  const tileTex = canvasTex(128, 64, (tg) => {
    tg.fillStyle = '#ede9df'; tg.fillRect(0, 0, 128, 64);
    tg.fillStyle = '#c4bfb4';
    for (let ty = 0; ty < 64; ty += 8) tg.fillRect(0, ty, 128, 1);
    for (let tx = 0; tx < 128; tx += 16) tg.fillRect(tx, 0, 1, 64);
    // Classic NYC glazed green/emerald ceramic mosaic frieze stripe with gold trim
    tg.fillStyle = '#146b4c'; tg.fillRect(0, 8, 128, 12);
    tg.fillStyle = '#e6b84c'; tg.fillRect(0, 8, 128, 2); tg.fillRect(0, 18, 128, 2);
  }, [12, 2]);
  const tileWhite = new THREE.MeshStandardMaterial({
    map: tileTex,
    emissiveMap: tileTex,
    emissive: 0xfff2dc,
    emissiveIntensity: 0.56,
    roughness: 0.32,
    metalness: 0.05,
  });
  const safetyYellow = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xd9a014, emissiveIntensity: 0.32, roughness: 0.65 });
  const subLightBar = new THREE.MeshBasicMaterial({ color: 0xfff6dc, toneMapped: false });
  const streetMats: StreetMats = { green: metroGreen, stone: new THREE.MeshStandardMaterial({ map: concreteTex, color: 0xb9b4aa, roughness: 0.75 }), dark: stairDark, globe: globeGlow, steel, stainless: new THREE.MeshStandardMaterial({ color: 0xb8babb, metalness: 0.9, roughness: 0.34 }),
    glass: new THREE.MeshStandardMaterial({ color: 0xa9c6cf, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.24, depthWrite: false }), tread: new THREE.MeshStandardMaterial({ color: 0x6d6f70, metalness: 0.5, roughness: 0.6 }), bronze: new THREE.MeshStandardMaterial({ color: 0xa8743a, metalness: 0.85, roughness: 0.38 }), yellow: safetyYellow, lamp: subLightBar };
  const elGlass = new THREE.MeshStandardMaterial({ color: 0x7cb0d8, roughness: 0.16, metalness: 0.35, transparent: true, opacity: 0.72 });
  for (const line of net.lines) {
    const P = line.profile;
    for (const st of line.stops) {
      if (st.kind === 'terminus') continue;
      const i = Math.max(1, Math.min(P.pts.length - 2, Math.round(st.s / 10))), f = frame(P, i), x = P.pts[i][0], z = P.pts[i][1], y = P.y[i], yaw = Math.atan2(f.tx, f.tz);
      if (profileModeAt(P, st.s) === 'tunnel') {
        // 1. STREET-LEVEL NYC / IRONPORT METRO ENTRANCE KIOSK + DESCENDING STAIR SHAFT:
        const gy = o.surface ? o.surface(x, z) : o.ground(x, z);

        const sideSignSub = 1;
        const atSub = site(x, z, f.tx, f.tz, 2.2, 4.6, [sideSignSub, -sideSignSub], [9.5, 13.5, 17.5], [0, 18, -18, 36, -36]);
        if (atSub) {
          const wp = world(x, z, f.tx, f.tz, atSub.lx, atSub.lz);
          // on a slope it stands on the highest ground round it, or the lawn would lie over the steps
          let sgy = -Infinity, low = Infinity; for (let a = -4; a <= 4; a++) for (const b of [-1, 0, 1]) { const u = b * 1.6, v = a * 0.95, q = world(x, z, f.tx, f.tz, atSub.lx + u, atSub.lz + v), g = Math.max(o.surface ? o.surface(q.x, q.z) : -Infinity, o.ground(q.x, q.z)); sgy = Math.max(sgy, g); low = Math.min(low, g); }
          const SG = new THREE.Group();
          SG.position.set(wp.x, sgy, wp.z);
          SG.rotation.y = yaw;
          stationsGroup.add(SG);
          const sadd = (geo: THREE.BufferGeometry, mat: THREE.Material, px: number, py: number, pz: number) => {
            const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); m.castShadow = m.receiveShadow = true; SG.add(m); return m;
          };
          subwayEntrance(sadd, streetMats, yaw, Math.min(2, sgy - low));
          const scv = document.createElement('canvas'); scv.width = 512; scv.height = 96;
          const sg2 = scv.getContext('2d')!;
          sg2.fillStyle = '#0c2820'; sg2.fillRect(0, 0, 512, 96);
          sg2.fillStyle = '#2de39a'; sg2.beginPath(); sg2.arc(48, 48, 28, 0, Math.PI * 2); sg2.fill();
          sg2.fillStyle = '#061510'; sg2.font = '900 34px Outfit, Arial, sans-serif'; sg2.textAlign = 'center'; sg2.fillText('M', 48, 60);
          sg2.fillStyle = '#ffffff'; sg2.font = '700 32px Outfit, Arial, sans-serif'; sg2.textAlign = 'left';
          sg2.fillText(`${st.name.toUpperCase()} SUBWAY`, 92, 58);
          const stx = new THREE.CanvasTexture(scv); stx.colorSpace = THREE.SRGBColorSpace;
          const sb = new THREE.Mesh(signFaces(3.2, 0.58), new THREE.MeshBasicMaterial({ map: stx }));
          sb.position.set(0, 2.72, PIT.l / 2 + 0.18); SG.add(sb);
          stationShots.push({ name: 'Subway: ' + st.name, cam: [wp.x + 18, sgy + 7, wp.z + 18], at: [wp.x, sgy + 1.8, wp.z] });
        }

        // Underground Station Timetable Departure Screen on Platform 1!
        if (o.sim) {
          const cvd = document.createElement('canvas'); cvd.width = 512; cvd.height = 288; blankBoard(cvd);
          const txd = new THREE.CanvasTexture(cvd); txd.colorSpace = THREE.SRGBColorSpace;
          const G2 = new THREE.Group(), bp = onTrack(P, i, 0, 0, 28); G2.position.set(bp.x, bp.y, bp.z); G2.rotation.y = bp.yaw; depGroup.add(G2);
          const scr = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.24), new THREE.MeshBasicMaterial({ map: txd, color: 0x8c8c8c, fog: false }));
          // hung over the platform in a dark case, a face each way
          scr.position.set(6.7, 4.06, 0.071); const back = scr.clone(); back.position.z = -0.071; back.rotation.y = Math.PI;
          const box = new THREE.Mesh(new THREE.BoxGeometry(2.32, 1.36, 0.14), new THREE.MeshBasicMaterial({ color: 0x0b0d0e, fog: false })); box.position.set(6.7, 4.06, 0); G2.add(scr, back, box);
          for (const q of [-0.9, 0.9]) { const rod = new THREE.Mesh(new THREE.BoxGeometry(0.03, 2.7, 0.03), box.material); rod.position.set(6.7 + q, 6.05, 0); G2.add(rod); }
          depBoards.push({ id: st.id, name: st.name, x, z, cv: cvd, tx: txd, drawn: -1 });
        }
        stationShots.push({ name: 'Underground Hall: ' + st.name, cam: [x + f.tx * 24 + f.nx * 2, y + 3.6, z + f.tz * 24 + f.nz * 2], at: [x, y + 2.4, z] });
        void gy;
        continue;
      }
      const isElevated = profileModeAt(P, st.s) === 'bridge';
      const G = new THREE.Group(); G.position.set(x, y, z); G.rotation.y = yaw; stationsGroup.add(G);   // local +z along the track, +x to the right of travel
      const dbl = line.tracks === 2, len = st.kind === 'station' ? 120 : st.kind === 'halt' ? 56 : 0;
      const rx = Math.cos(yaw), rz = -Math.sin(yaw), bOff = (dbl ? line.trackSpacing / 2 : 0) + 11.5;
      const roomAt = (sd: number): number => { if (!o.roadDist) return 1e9; let m = 1e9; for (let k = -16; k <= 16; k += 8) m = Math.min(m, o.roadDist(x + rx * bOff * sd + f.tx * k, z + rz * bOff * sd + f.tz * k)); return m; };
      const side = roomAt(1) < 14 && roomAt(-1) > roomAt(1) ? -1 : 1;
      const add = (geo: THREE.BufferGeometry, mat: THREE.Material, px: number, py: number, pz: number): THREE.Mesh => { const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); m.castShadow = m.receiveShadow = true; G.add(m); return m; };
      const sideSign = -1;
      const sides = dbl ? [-side, side] : [side];
      if (len) {
        const elGreen = metroGreen;
        const elSafety = safetyYellow;
        const elLamp = subLightBar;
        // platforms and canopies follow the track round its curve and up its grade (built straight and level, their ends stood metres off the rails); the buildings stand upright
        const along: THREE.Mesh[] = [];
        // where each side's stair and elevator tower stands: clear of the roads, as near the middle of the platform as it can be
        const deckHalf = (dbl ? line.trackSpacing * 0.5 : 0) + 5.9 + 0.15 + TOWER.hw;
        const towerAt = (sd: number): number | null => {
          for (const dz of [0, 12, -12, 24, -24, 36, -36, 46, -46]) {
            let ok = true; for (let u = -1; u <= 1 && ok; u += 0.5) for (let v = -1; v <= 1 && ok; v += 0.25) { const q = onTrack(P, i, sd * deckHalf + u * (TOWER.hw + 0.4), 0, dz + v * (TOWER.hd + 0.4)); if (o.keepOut?.(q.x, q.z)) ok = false; }
            if (ok) return dz;
          }
          return null;
        };
        const addLevel = add;
        for (const sd of sides) {
          const add = (...a: Parameters<typeof addLevel>): THREE.Mesh => { const m = addLevel(...a); along.push(m); return m; };
          const px = sd * ((dbl ? line.trackSpacing / 2 : 0) + 1.7 + 2.1);
          add(new THREE.BoxGeometry(4.2, 1.5, len), concrete, px, -0.4, 0);
          add(new THREE.BoxGeometry(0.28, 0.06, len - 2), elSafety, px - sd * 1.92, 0.38, 0);
          if (st.kind === 'station' || isElevated) {
            const colMat = isElevated ? elGreen : steel;
            for (let k = -len / 2 + 8; k <= len / 2 - 8; k += 14) {
              add(new THREE.BoxGeometry(0.32, 3.5, 0.32), colMat, px + sd * 1.6, 2.05, k);
              // Warm overhead suspended platform canopy lamp
              const lm = add(new THREE.BoxGeometry(0.32, 0.14, 2.2), elLamp, px, 3.62, k); lm.castShadow = false;
            }
            add(new THREE.BoxGeometry(4.6, 0.28, len - 6), isElevated ? elGreen : roofMat, px, 3.85, 0);
            if (isElevated) {
              const way = towerAt(sd); if (way !== null) for (const [a, b] of [[-len / 2 + 1, way + TOWER.door[0]], [way + TOWER.door[1], len / 2 - 1]]) {
              // Iconic NYC Elevated ("El") riveted green steel windscreen railing along outer platform edge!
              add(new THREE.BoxGeometry(0.18, 1.45, b - a), elGreen, px + sd * 2.04, 1.05, (a + b) / 2);
              add(new THREE.BoxGeometry(0.08, 1.1, b - a - 1), elGlass, px + sd * 2.06, 2.25, (a + b) / 2);
              } else { add(new THREE.BoxGeometry(0.18, 1.45, len - 2), elGreen, px + sd * 2.04, 1.05, 0); add(new THREE.BoxGeometry(0.08, 1.1, len - 12), elGlass, px + sd * 2.06, 2.25, 0); }
            }
          } else add(new THREE.BoxGeometry(2.6, 2.2, 5), roofMat, px + sd * 0.4, 2.0, 0);
        }
        bendToTrack(G, along, P, i);
        if (isElevated) {
          // NYC Elevated ("El") Suspended Mezzanine Control House & Dual Enclosed Stair/Escalator Towers to Sidewalk Grade!
          const gyEl = o.surface ? o.surface(x, z) : o.ground(x, z);
          const clearH = Math.max(4.5, y - gyEl);
          const deckHalfW = (dbl ? line.trackSpacing * 0.5 : 0) + 5.8;
          void gyEl;
          for (const sd of sides) {
            const dz = towerAt(sd); if (dz === null) continue;                       // a road on that side the whole length of the platform
            const c = onTrack(P, i, sd * deckHalf, 0, dz), T = new THREE.Group(), surf = (q: number, v: number): number => { const p = onTrack(P, i, sd * (deckHalf + q), 0, dz + v); return (o.surface ?? o.ground)(p.x, p.z); };
            T.position.set(c.x, c.y, c.z); T.rotation.y = c.yaw; stationsGroup.add(T);
            const foot = Math.max(surf(0, 0), surf(0, 3), surf(0, -4), surf(sd, 4.6)) - c.y;
            stairTower((geo, mat, px, py, pz) => { const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); m.castShadow = m.receiveShadow = true; T.add(m); return m; }, streetMats, 0, sd as 1 | -1, 0, foot, 0.35, -1.4 - 0.15);
          }
        } else if (st.kind === 'station') {
          const half = dbl ? line.trackSpacing / 2 : 0, home = sides[sides.length - 1];
          const at = site(x, z, f.tx, f.tz, 5.5, 15.6, [home, -home], [half + 11.5, half + 15, half + 19], [0, 24, -24, 44, -44]);
          if (at) {
            const bx = at.lx, bz = at.lz;
            add(new THREE.BoxGeometry(9, 5.2, 26), brick, bx, 2.1, bz);
            const roof = add(new THREE.BoxGeometry(11, 0.6, 28), roofMat, bx, 5.1, bz); roof.rotation.z = 0;
            add(new THREE.BoxGeometry(1.6, 3.4, 1.6), brick, bx, 4.0, bz + 14.5);       // clock tower stub
            buildings.push({ ...world(x, z, f.tx, f.tz, bx, bz), hw: 5.5, hd: 14, rot: yaw, kind: 'station', moved: at.moved });
          }
        }
      } else {
        // freight depot: a long shed, a loading dock and a few stacked containers (the yard, shed to containers, 34 m deep, kept off every road)
        const at = site(x, z, f.tx, f.tz, 14.5, 24, [sides[0], -sides[0]], [20, 26, 34], [0, 30, -30, 60, -60]);
        if (at) {
          const sd = Math.sign(at.lx), o0 = at.lx - sd * 20, dz = at.lz;     // o0: how much further back than usual the yard stands (its middle is 20 m out: dock 5.7 m to containers 34.3 m)
          add(new THREE.BoxGeometry(14, 7.5, 46), shedMat, o0 + 17 * sd, 3.0, dz);
          add(new THREE.BoxGeometry(5, 1.1, 46), concrete, o0 + 8.2 * sd, -0.4, dz);
          for (let k = 0; k < 6; k++) for (let h = 0; h < 2; h++) add(new THREE.BoxGeometry(2.6, 2.6, 12), containerMats[(k * 2 + h) % containerMats.length], o0 + 30 * sd + (k % 2) * 3, 1.3 + h * 2.7, dz - 22 + k * 8);
          buildings.push({ ...world(x, z, f.tx, f.tz, o0 + 17 * sd, dz), hw: 7, hd: 23, rot: yaw, kind: 'depot', moved: at.moved });
        }
      }
      void sideSign;
      // the name on a board
      const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96; const g = cv.getContext('2d')!;
      g.fillStyle = '#10243d'; g.fillRect(0, 0, 512, 96); g.strokeStyle = '#fff'; g.lineWidth = 6; g.strokeRect(5, 5, 502, 86); g.fillStyle = '#fff'; g.font = '700 46px Outfit, Arial, sans-serif'; g.textAlign = 'center'; g.fillText(st.name, 256, 62);
      const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace;
      const board = add(signFaces(9, 1.7), new THREE.MeshBasicMaterial({ map: tx }), 0, 6.4, 0); board.castShadow = false; board.rotation.y = Math.PI / 2;
      // the departure board on the platform: clock times from the timetable, redrawn while the camera is near
      if (len && o.sim) {
        const cvd = document.createElement('canvas'); cvd.width = 512; cvd.height = 288; blankBoard(cvd);
        const txd = new THREE.CanvasTexture(cvd); txd.colorSpace = THREE.SRGBColorSpace;
        const G2 = new THREE.Group(), bp = onTrack(P, i, 0, 0, 12); G2.position.set(bp.x, bp.y, bp.z); G2.rotation.y = bp.yaw; depGroup.add(G2);
        const px = sides[0] * ((dbl ? line.trackSpacing / 2 : 0) + 1.7 + 2.1);
        const scr = new THREE.Mesh(signFaces(3.2, 1.8), new THREE.MeshBasicMaterial({ map: txd, toneMapped: false }));
        scr.position.set(px, 2.75, 0); scr.rotation.y = Math.PI / 2; G2.add(scr);
        const frameM = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.0, 3.4), steel); frameM.position.set(px + sides[0] * 0.1, 2.75, 0); G2.add(frameM);
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.9, 0.14), steel); post.position.set(px + sides[0] * 0.1, 0.9, 0); G2.add(post);
        depBoards.push({ id: st.id, name: st.name, x, z, cv: cvd, tx: txd, drawn: -1 });
      }
      stationShots.push({ name: 'Station: ' + st.name, cam: [x - f.nx * 40 + f.tx * 70, y + 14, z - f.nz * 40 + f.tz * 70], at: [x, y + 2, z] });
    }
  }
  mergeStaticScenery(stationsGroup, 500);
  // what the look-alike merge leaves (glass, signs sharing a picture): one draw per material per cell. An object with parts of its own stays whole.
  stationsGroup.traverse((obj) => { if ((obj as THREE.Mesh).isMesh && obj.children.length) obj.userData.keep = true; });
  mergeByMaterial(stationsGroup, 500);
  // Precompute bounding centers for O(1) distance-culling of station cells while driving
  // `far`: how far it shows. A 3 m sign is a dozen pixels wide at 200 m, and a city view drew 71 station pieces for 1,516 triangles (2026-12-27)
  const stationCullList: { m: THREE.Object3D; cx: number; cz: number; r: number; far: number }[] = [], farOf = (r: number): number => Math.min(520, Math.max(90, r * 130));
  stationsGroup.updateMatrixWorld(true);
  stationsGroup.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh || !m.geometry) return;
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    const bs = m.geometry.boundingSphere;
    if (!bs) return;
    const sp = bs.clone().applyMatrix4(m.matrixWorld);
    stationCullList.push({ m, cx: sp.center.x, cz: sp.center.z, r: sp.radius, far: farOf(sp.radius) });
  });

  // ---- trains ----
  const trainGroup = new THREE.Group(); trainGroup.name = 'trains'; group.add(trainGroup);
  const pax = new THREE.MeshStandardMaterial({ map: canvasTex(256, 64, (g) => { g.fillStyle = '#dfe3e6'; g.fillRect(0, 0, 256, 64); g.fillStyle = '#1d4e89'; g.fillRect(0, 44, 256, 12); g.fillStyle = '#1b2733'; for (let x = 8; x < 256; x += 32) g.fillRect(x, 12, 22, 20); }, [1, 1]), roughness: 0.45, metalness: 0.35 });
  const paxCab = new THREE.MeshStandardMaterial({ color: 0x1d4e89, roughness: 0.4, metalness: 0.4 });
  const frtLoco = new THREE.MeshStandardMaterial({ color: 0xb8461f, roughness: 0.55, metalness: 0.3 });
  const locoLightMat = new THREE.MeshBasicMaterial({ color: 0xfff6d2 });
  const frtCols = [0x7a3b2a, 0x4a4f55, 0x6b4a32, 0x2f4a68, 0x8a8f96, 0x5f6f52].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.75, metalness: 0.25 }));
  const tankMat = new THREE.MeshStandardMaterial({ color: 0x25272a, roughness: 0.5, metalness: 0.6 });
  const bogieMat = new THREE.MeshStandardMaterial({ color: 0x262a31, roughness: 0.58, metalness: 0.78 });
  const bogieFrameGeo = new THREE.BoxGeometry(1.94, 0.44, 2.75);
  const wheelSetGeo = new THREE.CylinderGeometry(0.42, 0.42, 1.72, 6);
  wheelSetGeo.rotateZ(Math.PI / 2);
  const addBogies = (o2: THREE.Group, L: number): void => {
    const zOff = Math.max(2.1, L * 0.34);
    for (const sz of [-zOff, zOff]) {
      const fr = new THREE.Mesh(bogieFrameGeo, bogieMat);
      fr.position.set(0, 0.50, sz);
      o2.add(fr);
      for (const wz of [-0.9, 0.9]) {
        const wh = new THREE.Mesh(wheelSetGeo, bogieMat);
        wh.position.set(0, 0.42, sz + wz);
        o2.add(wh);
      }
    }
    const under = new THREE.Mesh(new THREE.BoxGeometry(2.58, 0.34, L * 0.95), bogieMat);
    under.position.set(0, 0.94, 0);
    o2.add(under);
  };
  type CarMesh = { mesh: THREE.Object3D; back: number; len: number };
  const meshes = new Map<number, { g: THREE.Group; cars: CarMesh[]; seen?: boolean }>();
  // the rolling stock built from Kenne's railroad sheets (games/apex/rail: the sheet-to-shell pipeline, public/games/apex/rail/<id>.glb), each
  // facing +Z, centred, wheels on the rail top; until they load (or if they fail) the trains use the library and box cars below. Trains made
  // before they arrive are rebuilt with them.
  const stock = new Map<string, THREE.Object3D>();
  const STOCK = ['loco', 'boxcar', 'hopper', 'tanker', 'flatcar', 'wellcar', 'autorack', 'caboose', 'cabcar', 'coach'];
  const highTierTrains = typeof window !== 'undefined' && (window as unknown as { perfTier?: string }).perfTier === 'high';
  if (typeof document !== 'undefined' && highTierTrains) void (async () => {
    try {
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js'); const ld = new GLTFLoader();
      await Promise.all(STOCK.map(async (id) => {
        try {
          const sc = (await ld.loadAsync(`/games/apex/rail/${id}.glb`)).scene;
          sc.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.userData.keep = true; const mm = m.material as THREE.MeshStandardMaterial; mm.roughness = 0.6; mm.metalness = 0.25; } });
          stock.set(id, sc);
        } catch { /* this car stays code-built */ }
      }));
      if (!stock.size) return;
      for (const rec of meshes.values()) trainGroup.remove(rec.g);
      meshes.clear();
    } catch { /* no loader: the code-built trains stay */ }
  })();
  const stockCar = (id: string, len: number, flip = false): THREE.Object3D | null => {
    const src = stock.get(id); if (!src) return null;
    const o = new THREE.Group(), c = src.clone(true); c.scale.z = len / (id === 'loco' ? 22 : id === 'caboose' ? 12 : id === 'cabcar' || id === 'coach' ? 24 : 16);
    if (flip) c.rotation.y = Math.PI;
    o.add(c); return o;
  };
  const makeTrain = (t: Train): { g: THREE.Group; cars: CarMesh[] } => {
    const g = new THREE.Group(), cars: CarMesh[] = [], r = rng(t.id * 31 + 7);
    const isMidGpu = typeof window !== 'undefined' && (window as unknown as { perfTier?: string }).perfTier !== 'high';
    const numCars = isMidGpu ? Math.min(t.cars, 6) : t.cars;
    for (let k = 0; k < numCars; k++) {
      let mesh: THREE.Object3D;
      const L = t.carLen - 0.6;
      const lastCar = k === numCars - 1;
      const city = net.lines[t.line].city && t.kind === 'passenger';
      const sheet = city ? metroCar(L,k===0?'front':lastCar?'rear':'middle') : t.kind === 'passenger' ? stockCar(k === 0 || lastCar ? 'cabcar' : 'coach', L, lastCar && k > 0)
        : k === 0 ? stockCar('loco', 22)
        : lastCar ? stockCar('caboose', 12)
        : stockCar((['hopper', 'hopper', 'tanker', 'boxcar', 'boxcar', 'flatcar', 'wellcar', 'autorack'] as const)[Math.floor(r() * 8)], L);
      if (sheet) {
        mesh = sheet;
        if (t.kind !== 'passenger' && k === 0) for (const sx of [-0.85, 0.85]) { const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.12), locoLightMat); hl.position.set(sx, 2.55, 11.0); mesh.add(hl); }
      } else if (t.kind === 'passenger') {
        const m = new THREE.Mesh(new THREE.BoxGeometry(3.1, 3.45, L), k === 0 || k === t.cars - 1 ? paxCab : pax);
        const o2 = new THREE.Group();
        addBogies(o2, L);
        m.position.y = 2.78;
        o2.add(m);
        if (k === 0 || k === t.cars - 1) {
          const nose = new THREE.Mesh(new THREE.BoxGeometry(2.9, 2.55, 3), paxCab);
          nose.position.set(0, 2.30, (k === 0 ? 1 : -1) * (L / 2 + 0.6));
          o2.add(nose);
          // Bright twin locomotive headlights on lead cab
          for (const sx of [-0.75, 0.75]) {
            const hl = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.35, 0.16), locoLightMat);
            hl.position.set(sx, 2.25, (k === 0 ? 1 : -1) * (L / 2 + 2.15));
            o2.add(hl);
          }
        }
        mesh = o2;
      } else if (k === 0) {
        // the freight locomotive and wagons from the asset library (built from the Locomotives_and_railway_asset_sheet reference: a yellow-and-navy
        // six-axle diesel, coal hoppers, tankers, boxcars and container flats); the locomotive is its real 22 m, the wagons 16 m
        const o2 = new THREE.Group(), loco = libLocomotive(t.id + 1);
        o2.add(loco);
        for (const sx of [-0.85, 0.85]) { const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.12), locoLightMat); hl.position.set(sx, 2.55, 11.25); o2.add(hl); }
        mesh = o2;
      } else {
        const kinds: WagonKind[] = ['hopper', 'hopper', 'tanker', 'boxcar', 'flatcar'], o2 = new THREE.Group();
        const w = libWagon(kinds[Math.floor(r() * kinds.length)], t.id * 13 + k);
        w.scale.z = L / 16;
        o2.add(w);
        mesh = o2;
      }
      mesh.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = false; c.receiveShadow = true; } });
      // Collapse 10-14 bogie/wheel/body/headlight sub-meshes per train car into 2-4 merged draws!
      mergeByMaterial(mesh);
      // freight: the locomotive is 22 m long, so the wagons start 6 m further back
      const len = t.kind !== 'passenger' && k === 0 ? 22 : t.carLen, back = t.kind !== 'passenger' ? (k === 0 ? 11 : 22 + (k - 1) * t.carLen + t.carLen / 2) : k * t.carLen + t.carLen / 2;
      g.add(mesh); cars.push({ mesh, back, len });
    }
    trainGroup.add(g);
    return { g, cars };
  };
  const place = { x: 0, z: 0, yaw: 0, y: 0 }, pf = { x: 0, z: 0, yaw: 0, y: 0 }, pr = { x: 0, z: 0, yaw: 0, y: 0 };

  let crossingInit = false;
  // ---- the road side of a level crossing (MUTCD-style): a stop bar before the gate and the RXR marking in each approach lane, and the round yellow
  // advance warning sign, made the first time the camera comes near (the road pavement they lie on is built by then) ----
  const panelTex = canvasTex(128, 128, (g) => { const r = rng(17); g.fillStyle = '#9a9790'; g.fillRect(0, 0, 128, 128); for (let i = 0; i < 1400; i++) { const v = 120 + r() * 50; g.fillStyle = `rgba(${v},${v},${v - 5},0.45)`; g.fillRect(r() * 128, r() * 128, 1 + r() * 2, 1 + r() * 2); } g.fillStyle = '#5f5d58'; g.fillRect(0, 0, 128, 2); g.fillRect(0, 0, 2, 128); }, [1, 1]);
  const paintMat = (tex?: THREE.Texture): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: 0xf2f2ec, map: tex ?? null, transparent: !!tex, alphaTest: tex ? 0.4 : 0, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, depthWrite: !tex });
  const rxrTex = canvasTex(128, 320, (g) => {
    g.clearRect(0, 0, 128, 320); g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = 15; g.lineCap = 'butt';
    g.beginPath(); g.moveTo(10, 10); g.lineTo(118, 310); g.moveTo(118, 10); g.lineTo(10, 310); g.stroke();
    g.font = '900 64px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.save(); g.translate(30, 160); g.scale(0.9, 1.6); g.fillText('R', 0, 0); g.restore();
    g.save(); g.translate(98, 160); g.scale(0.9, 1.6); g.fillText('R', 0, 0); g.restore();
  });
  const signTex = canvasTex(128, 128, (g) => {
    g.clearRect(0, 0, 128, 128); g.fillStyle = '#f5c400'; g.beginPath(); g.arc(64, 64, 62, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#111'; g.lineWidth = 5; g.beginPath(); g.arc(64, 64, 58, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 9; g.beginPath(); g.moveTo(26, 26); g.lineTo(102, 102); g.moveTo(102, 26); g.lineTo(26, 102); g.stroke();
    g.fillStyle = '#111'; g.font = '900 30px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('R', 34, 66); g.fillText('R', 94, 66);
  });
  const barMat = paintMat(), rxrMat = paintMat(rxrTex);
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, transparent: true, alphaTest: 0.5, roughness: 0.5 }), signBack = new THREE.MeshStandardMaterial({ color: 0x8c9196, roughness: 0.5, metalness: 0.6 });
  const signPost = new THREE.MeshStandardMaterial({ color: 0x9da2a6, roughness: 0.45, metalness: 0.8 });
  const dressed = new Set<number>();
  const deckMat = new THREE.MeshStandardMaterial({ map: panelTex, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
  const grooveMat = new THREE.MeshStandardMaterial({ color: 0x1c1c1e, roughness: 1, polygonOffset: true, polygonOffsetFactor: -7, polygonOffsetUnits: -7 });
  const railHeadMat = new THREE.MeshStandardMaterial({ color: 0xb4b7ba, metalness: 0.9, roughness: 0.25, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 });
  const dressCrossing = (L: typeof lv[number]): void => {
    const dressing = new THREE.Group(); allDressing.add(dressing);
    const surf = o.surface ?? o.ground, rx = L.rx, rz = L.rz, gx = L.rgx, gz = L.rgz, half = L.c.half;
    // the deck: concrete panels over the whole road width, a parallelogram with two sides on the road's edges and two along the track (so a skewed
    // crossing is covered too), laid on the pavement as it is (crown and banking) and never under the rail plane; the rails and their flangeway
    // grooves lie in it, flush. (It used to be one flat plane at rail height: the crowned road came up through it and the track showed instead.)
    {
      const tx = L.tx, tz = L.tz, nx = -tz, nz = tx;
      const tg = Math.max(0.3, Math.abs(tx * gx + tz * gz)), rn = Math.max(0.3, Math.abs(rx * nx + rz * nz));
      const S = L.hw / tg, R = (L.span + 1.4) / rn;                                   // half extents: along the track (across the road), along the road (across the track)
      const deckY = (x: number, z: number): number => { const s2 = (x - L.c.x) * tx + (z - L.c.z) * tz; return Math.max(surf(x, z), L.yc + L.slope * s2 + 0.02) + 0.012; };
      const ns = Math.max(2, Math.ceil(2 * S / 0.9)), nr = Math.max(2, Math.ceil(2 * R / 0.9));
      const P: number[] = [], U: number[] = [], I: number[] = [];
      for (let a = 0; a <= nr; a++) for (let b = 0; b <= ns; b++) {
        const r = -R + 2 * R * a / nr, s2 = -S + 2 * S * b / ns, x = L.c.x + rx * r + tx * s2, z = L.c.z + rz * r + tz * s2;
        P.push(x, deckY(x, z), z); U.push(s2 / 2.4, r / 2.4);
      }
      for (let a = 0; a < nr; a++) for (let b = 0; b < ns; b++) { const q = a * (ns + 1) + b; I.push(q, q + 1, q + ns + 1, q + 1, q + ns + 2, q + ns + 1); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals();
      const deck = new THREE.Mesh(g, deckMat); deck.material.side = THREE.DoubleSide; deck.receiveShadow = true; deck.name = 'crossing-deck'; dressing.add(deck);
      // rail heads and grooves: strips along the track, 0.9 m pieces, on the deck
      const RP: number[] = [], RI: number[] = [], GP: number[] = [], GI: number[] = [];
      const strip = (lat0: number, lat1: number, lift: number, Pp: number[], Ii: number[]): void => {
        const v0 = Pp.length / 3;
        for (let b = 0; b <= ns; b++) {
          const s2 = -S + 2 * S * b / ns;
          for (const lat of [lat0, lat1]) { const x = L.c.x + tx * s2 + nx * lat, z = L.c.z + tz * s2 + nz * lat; Pp.push(x, deckY(x, z) + lift, z); }
        }
        for (let b = 0; b < ns; b++) { const q = v0 + b * 2; Ii.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
      };
      for (const tl of L.trackLats) for (const sgn of [-1, 1]) {
        const off = tl + sgn * 0.7175;
        strip(off - 0.037, off + 0.037, 0.006, RP, RI);
        strip(off - sgn * 0.112, off - sgn * 0.037, 0.002, GP, GI);                      // the flangeway on the gauge side
      }
      for (const [Pp, Ii, m] of [[RP, RI, railHeadMat], [GP, GI, grooveMat]] as [number[], number[], THREE.Material][]) {
        const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(Pp, 3)); gg.setIndex(Ii); gg.computeVertexNormals();
        const mm = new THREE.Mesh(gg, m); mm.material.side = THREE.DoubleSide; dressing.add(mm);
      }
    }
    const pos: number[] = [], uv: number[] = [], idx: number[] = [], bars: number[] = [], barIdx: number[] = [];
    /** a painted quad on the pavement: `a0..a1` metres out from the crossing along the road (side `sign`), `b0..b1` across it (toward the approach lane's right) */
    const quad = (sign: number, a0: number, a1: number, b0: number, b1: number, P: number[], I: number[], U?: number[]): void => {
      const v = P.length / 3;
      for (const [a, b] of [[a0, b0], [a0, b1], [a1, b0], [a1, b1]]) {
        const x = L.c.x + rx * a * sign - gx * b * sign, z = L.c.z + rz * a * sign - gz * b * sign;
        P.push(x, surf(x, z) + 0.025, z);
      }
      // texture v = 1 at the end nearer the crossing (the marking reads from the driver's side), u = 0 on the lane's left
      if (U) U.push(0, 1, 1, 1, 0, 0, 1, 0);
      I.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
    };
    const lane = Math.min(3.4, Math.max(2.4, half - 0.5));
    for (const sign of [-1, 1]) {
      quad(sign, L.d + 1.6, L.d + 2.2, 0.15, half - 0.25, bars, barIdx);                                   // stop bar, before the gate arm
      quad(sign, L.d + 26, L.d + 33.5, half / 2 - lane / 2, half / 2 + lane / 2, pos, idx, uv);            // RXR in the approach lane
      // the advance warning sign, on the right shoulder 80 m out, facing the traffic coming toward the tracks
      const sx = L.c.x + rx * (L.d + 80) * sign - gx * (half + 2.2) * sign, sz = L.c.z + rz * (L.d + 80) * sign - gz * (half + 2.2) * sign, sy = o.ground(sx, sz);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.6, 6), signPost); post.position.set(sx, sy + 1.3, sz); dressing.add(post);
      const face = Math.atan2(rx * sign, rz * sign);
      for (const back of [0, 1]) {
        const d = new THREE.Mesh(new THREE.CircleGeometry(0.46, 24), back ? signBack : signMat);
        d.position.set(sx + Math.sin(face) * (back ? -0.015 : 0.015), sy + 2.25, sz + Math.cos(face) * (back ? -0.015 : 0.015)); d.rotation.y = face + (back ? Math.PI : 0);
        d.castShadow = !back; dressing.add(d);
      }
    }
    // the quads are wound for faces seen from above whichever side they are on (sign flips the frame)
    const mk = (P: number[], I: number[], m: THREE.Material, U?: number[]): void => {
      if (!P.length) return;
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); if (U) g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; (mesh.material as THREE.Material).side = THREE.DoubleSide; dressing.add(mesh);
    };
    mk(bars, barIdx, barMat); mk(pos, idx, rxrMat, uv);
    // one draw per material, shown by distance (it used to be drawn for the rest of the session): the signs, posts and paint 80 m each way with the rest
    mergeByMaterial(dressing);
    for (const c of dressing.children) { const m = c as THREE.Mesh; m.geometry.computeBoundingSphere(); const b = m.geometry.boundingSphere!.clone().applyMatrix4(m.matrixWorld); stationCullList.push({ m, cx: b.center.x, cz: b.center.z, r: b.radius, far: m.name === 'crossing-deck' ? 420 : 200 }); }
  };
  // a departure board is a metre or two of text: only those of the stations nearby are drawn (60 draws in a city view, 2026-12-27)
  for (const m of depGroup.children) stationCullList.push({ m, cx: m.position.x, cz: m.position.z, r: 0, far: 180 });
  const allDressing = new THREE.Group(); allDressing.name = 'rail-crossing-dressing'; allDressing.userData.noCull = true; group.add(allDressing);
  const update = (now: number, dt: number, cam?: THREE.Vector3): void => {
    if (cam) for (let i = 0; i < lv.length; i++) {
      if (dressed.has(i)) continue;
      const dx = lv[i].c.x - cam.x, dz = lv[i].c.z - cam.z;
      if (dx * dx + dz * dz < 420 * 420) { dressed.add(i); dressCrossing(lv[i]); }
    }
    // Distance-cull station cells while driving (all visible on Map Overview when cam is omitted)
    if (cam) {
      for (let i = 0; i < stationCullList.length; i++) {
        const s = stationCullList[i];
        const dx = s.cx - cam.x, dz = s.cz - cam.z, reach = s.far + s.r;
        s.m.visible = dx * dx + dz * dz <= reach * reach;
      }
    } else {
      for (let i = 0; i < stationCullList.length; i++) stationCullList[i].m.visible = true;
    }
    subway.update(cam);
    tubeGroup.visible = !!cam && (cam.y < o.ground(cam.x, cam.z) - 0.5 || mouths.some((m) => (m.x - cam.x) ** 2 + (m.z - cam.z) ** 2 < 600 * 600));
    // sleepers: within ~450 m of the driving camera, none on the map overview
    for (let i = 0; i < sleeperCull.length; i++) { const sc2 = sleeperCull[i]; sc2.m.visible = !!cam && (sc2.cx - cam.x) ** 2 + (sc2.cz - cam.z) ** 2 < 450 * 450; }
    // departure boards: redrawn every few seconds while the camera is within 180 m (on the overview, not at all)
    if (o.sim && cam && now - boardClock > 4) {
      boardClock = now;
      for (const b of depBoards) if ((b.x - cam.x) ** 2 + (b.z - cam.z) ** 2 < 180 * 180) drawBoard(b);
    }
    depGroup.visible = !!cam;
    // trains (a train that has gone to the sidings is no longer in the sim: its meshes are hidden until the train is used again)
    for (const rec of meshes.values()) rec.seen = false;
    if (o.sim) for (const t of o.sim.trains) {
      let rec = meshes.get(t.id); if (!rec) { rec = makeTrain(t); meshes.set(t.id, rec); }
      rec.seen = true;
      if (cam) {
        o.sim.place(t, (t.cars * t.carLen) * 0.5, place);
        const dx = place.x - cam.x, dz = place.z - cam.z;
        const reach = (highTierTrains ? 360 : 280) + t.cars * t.carLen * 0.5;
        if (dx * dx + dz * dz > reach * reach) { rec.g.visible = false; continue; }
      }
      const P = net.lines[t.line].profile;
      rec.g.visible = true;
      for (let ci = 0; ci < rec.cars.length; ci++) {
        const c = rec.cars[ci];
        if (api.riding && api.riding.id === t.id && api.riding.car === ci) { c.mesh.visible = false; continue; }
        o.sim.place(t, c.back, place);
        // a car inside a tunnel is not drawn
        if (profileModeAt(P, Math.max(0, Math.min(P.len, t.s - t.dir * c.back))) === 'tunnel') { c.mesh.visible = false; continue; }
        c.mesh.visible = true;
        o.sim.place(t, c.back - c.len / 2, pf); o.sim.place(t, c.back + c.len / 2, pr);
        c.mesh.position.set(place.x, place.y + 0.03, place.z);
        c.mesh.rotation.set(0, 0, 0, 'YXZ');
        c.mesh.rotation.y = Math.atan2(pf.x - pr.x, pf.z - pr.z);
        c.mesh.rotation.x = -Math.atan2(pf.y - pr.y, Math.hypot(pf.x - pr.x, pf.z - pr.z) || 1);
      }
    }
    for (const rec of meshes.values()) if (!rec.seen) rec.g.visible = false;
    // crossings: skip per-frame matrix & GPU upload when no level crossing is near the driving camera!
    let anyCrossingNear = !crossingInit || !cam;
    if (cam && crossingInit) {
      for (let i = 0; i < lv.length; i++) {
        const dx = lv[i].c.x - cam.x, dz = lv[i].c.z - cam.z;
        if (dx * dx + dz * dz < 280 * 280) { anyCrossingNear = true; break; }
      }
    }
    if (lv.length && anyCrossingNear) {
      crossingInit = true;
      for (let i = 0; i < lv.length; i++) {
        const L = lv[i], closed = L.c.closed;
        L.prog += ((closed ? 1 : 0) - L.prog) * Math.min(1, dt * 1.4);
        if (!closed && L.prog < 0.02) L.prog = 0;
        const lift = Math.PI / 2 * (1 - (L.c.closedFor > 1.2 || (!closed && L.prog > 0) ? L.prog : 0));
        for (const s of [0, 1]) {
          const sign = s ? 1 : -1, px = L.c.x + L.rx * L.d * sign + L.rgx * (L.hw + 1.6) * -sign, pz = L.c.z + L.rz * L.d * sign + L.rgz * (L.hw + 1.6) * -sign;
          const dx = L.rgx * sign, dz = L.rgz * sign;                    // across the road, toward its centre line
          q1.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-dz, dx)); q2.setFromAxisAngle(new THREE.Vector3(0, 0, 1), lift); q1.multiply(q2);
          arms.setMatrixAt(i * 2 + s, m4.compose(tp.set(px, L.y + 2.6, pz), q1, sc.set(L.hw + 0.6, 1, 1)));
          const on = (L.c.closed || L.prog > 0.05) ? (Math.floor(now * 2.4 + s) % 2 ? 1 : 0.12) : 0.1;
          for (const k of [0, 1]) { lamps.setMatrixAt(i * 4 + s * 2 + k, m4.compose(tp.set(px, L.y + 3.1, pz + 0), q2.identity(), one).setPosition(px + L.rx * (k ? 0.4 : -0.4) * 0.6, L.y + 3.15, pz + L.rz * (k ? 0.4 : -0.4) * 0.6)); lamps.setColorAt(i * 4 + s * 2 + k, colr.setRGB(on * ((k + Math.floor(now * 2.4)) % 2 ? 1 : 0.15), on * 0.05, on * 0.04)); }
        }
      }
      arms.instanceMatrix.needsUpdate = true; lamps.instanceMatrix.needsUpdate = true; if (lamps.instanceColor) lamps.instanceColor.needsUpdate = true;
    }
  };

  const near = (x: number, z: number, r: number): boolean => {
    const cx = Math.floor(x / 24), cz = Math.floor(z / 24);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const a = corridor.get((cx + i) * 8192 + cz + j); if (!a) continue;
      for (let k = 0; k < a.length; k += 5) {
        const ax = a[k], az = a[k + 1], dx = a[k + 2] - ax, dz = a[k + 3] - az, l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), ex = ax + dx * t - x, ez = az + dz * t - z, rr = r + a[k + 4];
        if (ex * ex + ez * ez < rr * rr) return true;
      }
    }
    return false;
  };

  const shots: RailScenes['shots'] = [...stationShots];
  // a shot of each bridge from the side, further out and lower for the big ones (the arch and truss viaducts are the scenic lines' set pieces)
  const NAMES = { girder: 'bridge', city: 'viaduct', arch: 'arch viaduct', truss: 'truss viaduct' } as const;
  for (const br of structPlan.bridges) { const line = net.lines[br.line], P = line.profile, i = Math.round((br.from + br.to) / 2), f = frame(P, i), far = 45 + Math.min(260, br.height * 2.2); shots.push({ name: `${line.name}: ${NAMES[br.type]}`, cam: [P.pts[i][0] + f.nx * far, Math.max(P.g[i], P.y[i] - br.height * 0.6) + 12, P.pts[i][1] + f.nz * far], at: [P.pts[i][0], P.y[i] - br.height * 0.3, P.pts[i][1]] }); }
  const api: RailScenes = { group, update, near, shots, buildings, riding: null };
  return api;
}

export type { RailLine };
