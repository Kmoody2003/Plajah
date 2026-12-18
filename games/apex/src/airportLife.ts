import * as THREE from 'three';
import type { AirportLayout, AirportSim, Plane, AircraftType } from './sim/airport';
import { turnPhase, PHASES } from './sim/airport';
import type { GaTraffic, GaCraft } from './sim/gaTraffic';
import { AIRLINER, type AirlinerKind, type GroundKind, airlinerGeometry, groundGeometry, carGeometry, personGeometry, bagGeometry } from './airportModels';
import { CONCOURSE_A, DEPARTURES_DECK, EAST_TERMINAL, HANGAR_SPOTS, HEADHOUSE, KERBS, LOTS, ROADS, SHUTTLE_EAST, SHUTTLE_LOOP, BUILDINGS, RAIL_STATION, LIVE_RADIUS, distToAirport, type GaSpot } from './sim/halcyon';
import { buildParkingGarage, buildSurfaceLot, type Stall } from './parkingGarage';
import { makeHeliRig, makePlaneRig, type AircraftRig } from './air/models';
import { cumLen, sampleAt, type P2 } from './sim/geom';

/**
 * Halcyon's populated layer: everything that makes the airport look staffed and busy, all instanced.
 *  - the airliners the sim moves (four code-built types, an instanced base and an instanced livery each) with beacons, nav and landing lights;
 *  - each turnaround's ground crew: belt loaders, a baggage tractor with carts, the fuel truck, catering, the pushback tug, stairs at the
 *    regional stands, ramp agents in hi-vis and a marshaller;
 *  - travellers: walking out to the regional jets and back, at the kerbs with their bags, in the rental-car queue, at the shuttle stops;
 *  - landside traffic: cars dropping off on the departures deck and picking up at the arrivals kerb, the rental and economy-lot shuttles;
 *  - the garages and lots full of parked cars, the Concourse A tram, and the GA aircraft (the Skylark, Swift, Pelican and Heron rigs).
 * Hidden beyond LIVE_RADIUS of the airport, and thinned off the high tier.
 */
const AIRLINE_COLOURS = [0x1d4e89, 0x0f7a6b, 0xb02a37, 0x5b3cc4, 0xd98a00, 0x16324f, 0x2a8fd6];
const SHIRTS = [0x2f5d8a, 0x8a2f2f, 0x2f7a4a, 0xd0b060, 0x6a4a8a, 0xe0e0e0, 0x303030, 0xc06030, 0x4a6a8a, 0x9a7a5a];
const CAR_COLOURS = [0xe8e8e8, 0x1c1c1e, 0x9a9da2, 0x5a5f66, 0x7a1c1c, 0x1c3a6a, 0xd6d0c4, 0x2f4f3f, 0xb8b8b8, 0x30343a, 0x8c6a3a, 0xf0f0f0];
const HIVIS = 0xff8a1a;
const kindOf = (t: AircraftType): AirlinerKind => (t === 'prop' || t === 'regional' ? 'regional' : t === 'wide' ? 'wide' : t === 'cargo' ? 'cargo' : 'narrow');

interface Loop { pts: P2[]; cum: number[]; ys?: number[]; len: number }
const loop = (pts: P2[], ys?: number[]): Loop => { const cum = cumLen(pts); return { pts, cum, ys, len: cum[cum.length - 1] }; };
function loopY(l: Loop, s: number): number {
  if (!l.ys) return 0;
  let i = 0; while (i < l.cum.length - 2 && l.cum[i + 1] < s) i++;
  const t = (s - l.cum[i]) / ((l.cum[i + 1] - l.cum[i]) || 1);
  return l.ys[i] + (l.ys[i + 1] - l.ys[i]) * Math.max(0, Math.min(1, t));
}
interface Mover { l: Loop; s: number; v: number; wait: number; colour: number; stopAt: [number, number][]; served: number; /** +1 keeps right, -1 keeps left (the kerb side) */ side: number }

export interface AirportLife { group: THREE.Group; update: (now: number, dt: number, cam?: THREE.Vector3) => void; stats: () => Record<string, number> }

export function buildAirportLife(o: { L: AirportLayout; sim: AirportSim | null; ga: GaTraffic | null; Y: number }): AirportLife {
  const { L, Y } = o, group = new THREE.Group(); group.name = 'airport-life';
  const high = typeof window === 'undefined' || (window as unknown as { perfTier?: string }).perfTier === 'high';
  const q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), p3 = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), m4 = new THREE.Matrix4(), col = new THREE.Color();
  const im = (geo: THREE.BufferGeometry, mat: THREE.Material, cap: number, name: string, colours = false): THREE.InstancedMesh => {
    const m = new THREE.InstancedMesh(geo, mat, cap); m.name = name; m.count = 0; m.frustumCulled = false; m.castShadow = high; m.receiveShadow = true;
    if (colours) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
    group.add(m); return m;
  };
  const vc = (rough = 0.45, metal = 0.15, side: THREE.Side = THREE.FrontSide): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: metal, side });
  const put = (m: THREE.InstancedMesh, i: number, x: number, y: number, z: number, yaw: number, pitch = 0, roll = 0, s = 1): void => {
    e.set(pitch, yaw, roll, 'YXZ'); q.setFromEuler(e); m.setMatrixAt(i, m4.compose(p3.set(x, y, z), q, s === 1 ? one : p3.clone().set(s, s, s)));
  };
  const finish = (m: THREE.InstancedMesh, n: number): void => { m.count = n; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; };

  // ---- airliners ----
  const kinds: AirlinerKind[] = ['regional', 'narrow', 'wide', 'cargo'];
  const jets = new Map<AirlinerKind, { base: THREE.InstancedMesh; liv: THREE.InstancedMesh; n: number }>();
  for (const k of kinds) {
    const g = airlinerGeometry(k), cap = k === 'narrow' ? 40 : 16;
    jets.set(k, { base: im(g.base, vc(0.35, 0.25, THREE.DoubleSide), cap, 'jet-' + k), liv: im(g.livery, new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.2, vertexColors: true, side: THREE.DoubleSide }), cap, 'jet-livery-' + k, true), n: 0 });
  }
  const lamp = im(new THREE.SphereGeometry(0.55, 6, 5), new THREE.MeshBasicMaterial({ color: 0xffffff }), 300, 'jet-lights', true);
  lamp.castShadow = false;

  // ---- ground vehicles ----
  const gKinds: GroundKind[] = ['tug', 'bagtug', 'cart', 'belt', 'fuel', 'catering', 'followme', 'bus', 'stairs'];
  const gv = new Map<GroundKind, { m: THREE.InstancedMesh; n: number }>();
  for (const k of gKinds) gv.set(k, { m: im(groundGeometry(k), vc(0.55, 0.2), k === 'cart' ? 260 : 70, 'gse-' + k), n: 0 });
  const veh = (k: GroundKind, x: number, z: number, yaw: number, y = Y): void => { const r = gv.get(k)!; if (r.n < r.m.instanceMatrix.count) put(r.m, r.n++, x, y, z, yaw); };

  // ---- people, bags ----
  const capP = high ? 900 : 360;
  const people = im(personGeometry(), vc(0.8, 0), capP, 'people', true), bags = im(bagGeometry(), vc(0.6, 0.1), capP, 'bags');
  let np = 0, nb = 0;
  const person = (x: number, z: number, yaw: number, shirt: number, y = Y, walking = 0, bag = false): void => {
    if (np >= capP) return;
    const bob = walking ? Math.abs(Math.sin(walking)) * 0.05 : 0;
    put(people, np, x, y + bob, z, yaw); people.setColorAt(np++, col.setHex(shirt));
    if (bag && nb < capP) put(bags, nb++, x - Math.cos(yaw) * 0.45 - Math.sin(yaw) * 0.35, y, z + Math.sin(yaw) * 0.45 - Math.cos(yaw) * 0.35, yaw);
  };

  // ---- cars: parked (static, per lot) and moving (kerbs) ----
  const carGeo = carGeometry(), carMat = vc(0.35, 0.4);
  const parked: THREE.InstancedMesh[] = [];
  const statics = new THREE.Group(); statics.name = 'airport-landside-static'; group.add(statics);
  let carBudget = high ? 9000 : 1600;
  let seed = 4421; const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const fill = (stalls: Stall[], rate: number, name: string, palette = CAR_COLOURS, keep?: (s: Stall) => boolean): void => {
    const pick = stalls.filter((s) => (!keep || keep(s)) && rnd() < rate);
    // a share of the whole airport's budget (high tier 9000 cars, otherwise 1600), thinned evenly over the lot rather than cut off
    const cap = Math.min(pick.length, high ? 4000 : 900, Math.max(0, carBudget)); carBudget -= cap;
    if (!cap) return;
    const m = new THREE.InstancedMesh(carGeo, carMat, cap); m.name = 'parked:' + name; m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    // instance i takes the stall at golden-ratio step i (not the i-th in row order), so any first N instances are spread over the whole lot:
    // the lean tiers draw only a share of them (update) and the lot thins evenly instead of emptying from one end
    let step = Math.max(1, Math.round(cap * 0.6180339887)); const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a); while (gcd(step, cap) !== 1) step++;
    for (let i = 0; i < cap; i++) { const s = pick[Math.floor(((i * step) % cap) * pick.length / cap)]; put(m, i, s.x, s.y, s.z, s.yaw + (rnd() - 0.5) * 0.06); m.setColorAt(i, col.setHex(palette[Math.floor(rnd() * palette.length)])); }
    m.userData.fullCount = cap;
    m.count = cap; m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); m.castShadow = false; m.receiveShadow = true; statics.add(m); parked.push(m);
  };
  if (L.halcyon) {
    for (const lot of LOTS) {
      if (lot.kind === 'garage') {
        const G = buildParkingGarage({ name: lot.name, x0: lot.x0, z0: lot.z0, x1: lot.x1, z1: lot.z1, levels: lot.levels, y: Y, sign: lot.name.toUpperCase(), colour: lot.id === 'garage-east' ? 0x2f7a4a : 0x2d5d9b });
        statics.add(G.group);
        const top = Math.max(...G.stalls.map((s) => s.level));
        // the top deck shows from the air; the lower decks only through their open sides, so only their outer rows are filled
        fill(G.stalls, 0.72, lot.id, CAR_COLOURS, (s) => s.level === top || s.level === 0 || Math.min(s.x - lot.x0, lot.x1 - s.x, s.z - lot.z0, lot.z1 - s.z) < 12);
      } else {
        const S = buildSurfaceLot({ name: lot.name, x0: lot.x0, z0: lot.z0, x1: lot.x1, z1: lot.z1, y: Y });
        statics.add(S.group);
        fill(S.stalls, lot.kind === 'rental' ? 0.9 : lot.kind === 'staff' ? 0.8 : 0.55, lot.id, lot.kind === 'rental' ? [0xf0f0f0, 0xb8b8b8, 0x1c1c1e, 0x6a7a8a] : CAR_COLOURS);
      }
    }
    // the rental car centre: a three-level ready/return garage
    const rcc = BUILDINGS.find((b) => b.kind === 'rcc')!;
    const RG = buildParkingGarage({ name: 'Rental Car Center', x0: rcc.x0, z0: rcc.z0, x1: rcc.x1, z1: rcc.z1, levels: rcc.levels ?? 3, y: Y, storey: 3.6, sign: 'RENTAL CAR CENTER', colour: 0xd98a00 });
    statics.add(RG.group);
    fill(RG.stalls, 0.85, 'rcc', [0xf0f0f0, 0xb8b8b8, 0x1c1c1e, 0x6a7a8a, 0x7a1c1c]);
  }
  const movingCars = im(carGeo, carMat, high ? 80 : 40, 'kerb-cars', true);

  // landside movers: kerb traffic on the departures deck and at the arrivals kerb, the East loop, the shuttles
  const movers: Mover[] = [], buses: Mover[] = [];
  if (L.halcyon) {
    const ring = ROADS.find((r) => r.id === 'kipt-ring')!.xz, east = ROADS.find((r) => r.id === 'kipt-east-loop')!.xz;
    const deckPts: P2[] = [...DEPARTURES_DECK.xz, [-5210, 4150], [-5245, 4115], [-5245, 3985], [-5200, 3950], DEPARTURES_DECK.xz[0]];
    const deckYs = [0, 4, 7.5, 7.5, 4, 0, 0, 0, 0, 0, 0];
    const lr = loop(ring), ld = loop(deckPts, deckYs), le = loop(east);
    const kerbRange = (l: Loop, a: P2, b: P2): [number, number] => {
      const near = (p: P2): number => { let bs = 0, bd = Infinity; for (let s = 0; s < l.len; s += 2) { const sm = sampleAt(l.pts, l.cum, s); const d = Math.hypot(sm.x - p[0], sm.z - p[1]); if (d < bd) { bd = d; bs = s; } } return bs; };
      const s0 = near(a), s1 = near(b); return [Math.min(s0, s1), Math.max(s0, s1)];
    };
    const kArr = kerbRange(lr, KERBS[1].a, KERBS[1].b), kDep = kerbRange(ld, KERBS[0].a, KERBS[0].b), kEast = kerbRange(le, KERBS[2].a, KERBS[2].b);
    // which side of the road the kerb is on, so the cars pull in to it
    const sideOf = (l: Loop, r: [number, number], kb: { a: P2; b: P2 }): number => { const sm = sampleAt(l.pts, l.cum, (r[0] + r[1]) / 2), kx = (kb.a[0] + kb.b[0]) / 2 - sm.x, kz = (kb.a[1] + kb.b[1]) / 2 - sm.z; return kx * -sm.dz + kz * sm.dx >= 0 ? 1 : -1; };
    const sR = sideOf(lr, kArr, KERBS[1]), sD = sideOf(ld, kDep, KERBS[0]), sE = sideOf(le, kEast, KERBS[2]);
    const nR = high ? 20 : 9, nD = high ? 14 : 7, nE = high ? 10 : 5;
    for (let i = 0; i < nR; i++) movers.push({ l: lr, s: (i / nR) * lr.len, v: 8, wait: 0, colour: CAR_COLOURS[i % CAR_COLOURS.length], stopAt: [kArr], served: -1, side: sR });
    for (let i = 0; i < nD; i++) movers.push({ l: ld, s: (i / nD) * ld.len, v: 8, wait: 0, colour: CAR_COLOURS[(i * 5) % CAR_COLOURS.length], stopAt: [kDep], served: -1, side: sD });
    for (let i = 0; i < nE; i++) movers.push({ l: le, s: (i / nE) * le.len, v: 8, wait: 0, colour: CAR_COLOURS[(i * 7) % CAR_COLOURS.length], stopAt: [kEast], served: -1, side: sE });
    const ls = loop(SHUTTLE_LOOP), lse = loop(SHUTTLE_EAST);
    const stop = (l: Loop, p: P2): [number, number] => { const r = kerbRange(l, p, p); return [r[0] - 6, r[0] + 6]; };
    for (let i = 0; i < 3; i++) buses.push({ l: ls, s: (i / 3) * ls.len, v: 9, wait: 0, colour: 0, stopAt: [stop(ls, [-5300, 4060]), stop(ls, [-4735, 4060])], served: -1, side: 1 });
    for (let i = 0; i < 2; i++) buses.push({ l: lse, s: (i / 2) * lse.len, v: 9, wait: 0, colour: 0, stopAt: [stop(lse, [-2700, 4290]), stop(lse, [-2700, 4075])], served: -1, side: 1 });
  }
  const stepMovers = (list: Mover[], dt: number, gap: number, dwell: () => number): void => {
    // per loop: spacing behind the next one ahead
    for (const m of list) {
      if (m.wait > 0) { m.wait -= dt; m.v = 0; continue; }
      let ahead = Infinity;
      for (const n of list) if (n !== m && n.l === m.l) { const d = (n.s - m.s + m.l.len) % m.l.len; if (d > 0 && d < ahead) ahead = d; }
      let want = ahead < gap ? 0 : ahead < gap * 2.5 ? 4 : 10;
      for (let k = 0; k < m.stopAt.length; k++) {
        const [a, b] = m.stopAt[k], mid = (a + b) / 2, inside = m.s >= a && m.s <= b;
        if (inside && m.served !== k) {
          want = Math.min(want, 3);
          if (Math.abs(m.s - mid) < 2 || m.s > mid) { m.wait = dwell(); m.served = k; }
        }
      }
      m.v += Math.max(-6 * dt, Math.min(2.5 * dt, want - m.v)); m.v = Math.max(0, m.v);
      m.s = (m.s + m.v * dt) % m.l.len;
      if (m.served >= 0) { const [a, b] = m.stopAt[m.served]; if (m.s < a - 5 || m.s > b + 30) m.served = m.served === m.stopAt.length - 1 ? -1 : m.served; }
    }
  };

  // ---- the Concourse A tram: two three-car trains along the roof spine ----
  const tramGeo = (() => { const g = new THREE.BoxGeometry(11, 3.2, 3); g.translate(0, 1.6, 0); return g; })();
  const tram = im(tramGeo, new THREE.MeshStandardMaterial({ color: 0xd8e2ea, roughness: 0.25, metalness: 0.6 }), 6, 'tram');
  const tramStops = [CONCOURSE_A.x0 + 40, (CONCOURSE_A.x0 + CONCOURSE_A.x1) / 2, CONCOURSE_A.x1 - 40];
  const trams = [{ x: tramStops[0], dir: 1, wait: 0, v: 0 }, { x: tramStops[2], dir: -1, wait: 10, v: 0 }];
  const tramZ = [(CONCOURSE_A.z0 + CONCOURSE_A.z1) / 2 - 2.2, (CONCOURSE_A.z0 + CONCOURSE_A.z1) / 2 + 2.2], tramY = Y + CONCOURSE_A.h + 1.6;

  // ---- GA aircraft: the sheet rigs, made when the camera first comes near ----
  const rigs = new Map<string, { rig: AircraftRig; kind: GaSpot['kind'] }>();
  const gaGroup = new THREE.Group(); gaGroup.name = 'ga-aircraft'; group.add(gaGroup);
  const rigFor = (id: string, kind: GaSpot['kind']): AircraftRig => {
    let r = rigs.get(id);
    if (!r) { r = { rig: kind === 'heron' ? makeHeliRig() : makePlaneRig(kind), kind }; rigs.set(id, r); gaGroup.add(r.rig.group); }
    return r.rig;
  };
  const hangarRigs: AircraftRig[] = [];

  let lastNear = false;
  const DETAIL_R = 1100;
  let detailHidden = false, lastParkedShare = 1;
  const detailObjs: THREE.Object3D[] = [...parked, people, bags, lamp, movingCars, tram, gaGroup, ...[...gv.values()].map((r) => r.m)];
  const stats = { planes: 0, people: 0, gse: 0, cars: 0, parked: 0 };
  const update = (now: number, dt: number, cam?: THREE.Vector3): void => {
    const near = !cam || distToAirport(cam.x, cam.z) < LIVE_RADIUS;
    group.visible = near;
    if (!near) { lastNear = false; return; }
    if (!lastNear && L.halcyon && !hangarRigs.length) for (const s of HANGAR_SPOTS) { const r = rigFor(s.id, s.kind); r.group.position.set(s.x, Y, s.z); r.group.rotation.y = s.yaw; hangarRigs.push(r); }
    lastNear = true;
    // 12-17 perf: below the high tier, from more than DETAIL_R off the field (the cliff raceway's grid is ~2 km out) the people, bags, ground
    // vehicles, kerb cars, lamps, tram, GA aircraft and ~2,300 parked cars (~850k triangles) are specks: hidden, and only the airliners are moved
    const far = !!cam && (window as unknown as { perfTier?: string }).perfTier !== 'high' && distToAirport(cam.x, cam.z) > DETAIL_R;
    if (far !== detailHidden) { detailHidden = far; for (const d of detailObjs) d.visible = !far; }
    // lean tiers: a third of the parked cars (the airport's ~2,300 parked instances were ~850k of the cliff race view's triangles)
    const parkedShare = (window as unknown as { perfTier?: string }).perfTier === 'high' ? 1 : 0.34;
    if (parkedShare !== lastParkedShare) { lastParkedShare = parkedShare; for (const m of parked) m.count = Math.max(1, Math.ceil((m.userData.fullCount as number) * parkedShare)); }
    if (far) {
      for (const J of jets.values()) J.n = 0;
      for (const p of o.sim?.planes ?? []) {
        const J = jets.get(kindOf(p.type))!;
        if (J.n >= J.base.instanceMatrix.count) continue;
        const y = Y + p.alt + 0.02;
        put(J.base, J.n, p.x, y, p.z, p.yaw, -p.pitch); put(J.liv, J.n, p.x, y, p.z, p.yaw, -p.pitch);
        J.liv.setColorAt(J.n, col.setHex(kindOf(p.type) === 'cargo' ? 0x6a4a1a : AIRLINE_COLOURS[p.livery % AIRLINE_COLOURS.length])); J.n++;
      }
      for (const J of jets.values()) { finish(J.base, J.n); finish(J.liv, J.n); }
      return;
    }
    np = 0; nb = 0;
    for (const r of gv.values()) r.n = 0;
    for (const j of jets.values()) j.n = 0;
    let nl = 0;
    const light = (x: number, y: number, z: number, c: number, s = 1): void => { if (nl < 300) { put(lamp, nl, x, y, z, 0, 0, 0, s); lamp.setColorAt(nl++, col.setHex(c)); } };
    // airliners and their turnarounds
    for (const p of o.sim?.planes ?? []) {
      const k = kindOf(p.type), J = jets.get(k)!, S = AIRLINER[k];
      if (J.n >= J.base.instanceMatrix.count) continue;
      const y = Y + p.alt + 0.02;
      put(J.base, J.n, p.x, y, p.z, p.yaw, -p.pitch); put(J.liv, J.n, p.x, y, p.z, p.yaw, -p.pitch);
      J.liv.setColorAt(J.n, col.setHex(k === 'cargo' ? 0x6a4a1a : AIRLINE_COLOURS[p.livery % AIRLINE_COLOURS.length])); J.n++;
      const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw), rx = -fz, rz = fx;   // forward and right
      const rel = (a: number, f: number, h = 0): [number, number, number] => [p.x + rx * a + fx * f, y + h, p.z + rz * a + fz * f];
      // lights: beacon, wingtips, landing
      if (Math.floor(now * 1.6 + p.id * 0.37) % 2 === 0 || p.state !== 'parked') { const b = rel(0, -2, S.gearH + S.dia + 0.3); if (p.state !== 'parked' || turnPhase(p) === 'boarding') light(b[0], b[1], b[2], 0xff2020); }
      if (p.state !== 'parked') {
        const l1 = rel(-S.span / 2, -Math.tan(S.sweep) * S.span / 2, S.gearH + 0.8), l2 = rel(S.span / 2, -Math.tan(S.sweep) * S.span / 2, S.gearH + 0.8);
        light(l1[0], l1[1], l1[2], 0xff2a2a, 0.5); light(l2[0], l2[1], l2[2], 0x2aff6a, 0.5);
        if (p.state === 'approach' || p.state === 'rollout' || p.state === 'takeoff' || (p.state === 'climb' && p.alt < 300)) { const ll = rel(0, S.len / 2 - 6, S.gearH * 0.8); light(ll[0], ll[1], ll[2], 0xfff6d0, 1.6); }
      }
      if (!L.halcyon) continue;
      const st = p.gate >= 0 ? L.stands[p.gate] : null;
      if (p.state === 'pushback') { const t = rel(0, S.len / 2 + 3.5); veh('tug', t[0], t[2], p.yaw + Math.PI); const w = rel(-S.span * 0.5 - 4, 0); person(w[0], w[2], p.yaw, HIVIS); }
      if (p.state === 'taxi_in' && st && Math.hypot(p.x - st.x, p.z - st.z) < 90) { const mk = [st.x + Math.sin(st.yaw) * (S.len / 2 + 14), st.z + Math.cos(st.yaw) * (S.len / 2 + 14)]; person(mk[0], mk[1], st.yaw + Math.PI, HIVIS); }
      if (p.state !== 'parked' || !st) continue;
      const ph = turnPhase(p), kk = p.turn > 0 ? 1 - p.timer / p.turn : 1;
      // service vehicles come in at the start of servicing and leave at its end
      const svc = ph === 'service' ? Math.min(1, (kk - PHASES.deboard) / 0.06, (PHASES.service - kk) / 0.06) : 0;
      const slide = (1 - svc) * 45, R = S.dia / 2;
      if (svc > 0) {
        const b1 = rel(R + 3.5 + slide, S.len * 0.22); veh('belt', b1[0], b1[2], p.yaw - Math.PI / 2 + 0.3);
        const b2 = rel(R + 3.5 + slide, -S.len * 0.22); veh('belt', b2[0], b2[2], p.yaw - Math.PI / 2 - 0.3);
        const bt = rel(R + 11 + slide, S.len * 0.1); veh('bagtug', bt[0], bt[2], p.yaw + Math.PI);
        for (let c = 0; c < (k === 'regional' ? 2 : k === 'narrow' ? 3 : 4); c++) { const ct = rel(R + 11 + slide, S.len * 0.1 - 4.2 - c * 3.4); veh('cart', ct[0], ct[2], p.yaw + Math.PI); }
        const fu = rel(S.span * 0.24 + slide, -2); veh('fuel', fu[0], fu[2], p.yaw);
        if (k !== 'regional') { const ca = rel(R + 3 + slide, -S.len * 0.38); veh('catering', ca[0], ca[2], p.yaw - Math.PI / 2); }
        const w1 = rel(R + 5, S.len * 0.2), w2 = rel(R + 6, -S.len * 0.25);
        person(w1[0], w1[2], p.yaw - Math.PI / 2, HIVIS, Y, now * 3 + p.id); person(w2[0], w2[2], p.yaw + 1, HIVIS);
      }
      // the pushback tug waits at the nose while boarding; an agent at the nose
      if (ph === 'boarding') { const t = rel(0, S.len / 2 + 3.5); veh('tug', t[0], t[2], p.yaw + Math.PI); }
      const ag = rel(-2.5, S.len / 2 - 2); person(ag[0], ag[2], p.yaw, HIVIS);
      // the regional stands have no bridge: stairs and a line of passengers walking out (boarding) or in (deplaning)
      if (st.size === 'regional') {
        const door = rel(-(R + 2.2), S.len * 0.32), face = [st.x + Math.sin(st.yaw) * (S.len / 2 + 4), st.z + Math.cos(st.yaw) * (S.len / 2 + 4)];
        veh('stairs', door[0], door[2], p.yaw - Math.PI / 2);
        if (ph !== 'service') {
          const n = 14, out = ph === 'boarding', dx = door[0] - face[0], dz = door[2] - face[1], yawW = Math.atan2(out ? dx : -dx, out ? dz : -dz);
          for (let i = 0; i < n; i++) { const t = (now * 0.035 + i / n) % 1, k2 = out ? t : 1 - t; person(face[0] + dx * k2 + Math.sin(i * 7.1) * 0.6, face[1] + dz * k2 + Math.cos(i * 3.3) * 0.6, yawW, SHIRTS[(i + p.id) % SHIRTS.length], Y, now * 7 + i, i % 2 === 0); }
        }
      }
    }
    for (const J of jets.values()) { finish(J.base, J.n); finish(J.liv, J.n); }
    stats.planes = [...jets.values()].reduce((s, j) => s + j.n, 0);
    if (L.halcyon) {
      // roaming baggage trains along the concourse faces (the head-of-stand roads under the bridges)
      for (let i = 0; i < 6; i++) {
        const span = CONCOURSE_A.x1 - CONCOURSE_A.x0, t = ((now * 6 + i * span / 6) % (2 * span)), back = t > span, x = CONCOURSE_A.x0 + (back ? 2 * span - t : t);
        const z = i % 2 ? CONCOURSE_A.z1 + 3 : CONCOURSE_A.z0 - 3, yaw = back ? -Math.PI / 2 : Math.PI / 2;
        veh('bagtug', x, z, yaw);
        for (let c = 1; c <= 3; c++) veh('cart', x - Math.sin(yaw) * (c * 3.4 + 0.6), z, yaw);
      }
      { const t = (now * 9) % 1400, x = -4440 + (t < 700 ? t : 1400 - t) * 1.6; veh('followme', x, 4185, t < 700 ? Math.PI / 2 : -Math.PI / 2); }
      // landside cars and shuttles
      stepMovers(movers, dt, 9, () => 5 + rnd() * 10);
      stepMovers(buses, dt, 22, () => 14);
      let nc = 0;
      for (const m of movers) {
        const sm = sampleAt(m.l.pts, m.l.cum, m.s), y = Y + loopY(m.l, m.s), yaw = Math.atan2(sm.dx, sm.dz);
        const ox = -sm.dz * 2.2 * m.side, oz = sm.dx * 2.2 * m.side;             // the lane beside the kerb
        if (nc < movingCars.instanceMatrix.count) { put(movingCars, nc, sm.x + ox, y + 0.02, sm.z + oz, yaw); movingCars.setColorAt(nc++, col.setHex(m.colour)); }
        if (m.wait > 0) {                                                        // someone getting out with a bag (or in)
          const side = 1.6, k2 = Math.max(0, Math.min(1, (6 - m.wait) / 3));
          person(sm.x + ox * (1 + side * k2 / 2.2), sm.z + oz * (1 + side * k2 / 2.2), yaw + Math.PI / 2, SHIRTS[(m.colour >> 3) % SHIRTS.length], y, now * 6, true);
        }
      }
      finish(movingCars, nc); stats.cars = nc;
      for (const b of buses) { const sm = sampleAt(b.l.pts, b.l.cum, b.s); veh('bus', sm.x - sm.dz * 2.2, sm.z + sm.dx * 2.2, Math.atan2(sm.dx, sm.dz)); }
      // travellers at the kerbs: standing with their bags, walking to and from the doors
      const crowd = high ? 1 : 0.45;
      KERBS.forEach((kb, ki) => {
        const n = Math.round((kb.level === 'departures' ? 34 : 28) * crowd), dx = kb.b[0] - kb.a[0], dz = kb.b[1] - kb.a[1], len = Math.hypot(dx, dz) || 1;
        const nx = ki === 2 ? 0 : 1, nz = ki === 2 ? -1 : 0;                   // toward the doors
        for (let i = 0; i < n; i++) {
          const u = ((i * 0.618 + ki * 0.31) % 1), walk = i % 3 === 0, t = walk ? (now * 0.08 + i * 0.137) % 1 : 0;
          const off = 3 + (walk ? t * 9 : (i % 4) * 0.8), x = kb.a[0] + dx * u + nx * off, z = kb.a[1] + dz * u + nz * off;
          person(x, z, walk ? Math.atan2(nx, nz) : Math.atan2(-nx, -nz) + Math.sin(i) * 0.6, SHIRTS[(i * 3 + ki) % SHIRTS.length], Y + kb.y, walk ? now * 6 + i : 0, i % 2 === 0);
        }
        void len;
      });
      // the rental counter queue and the shuttle stops
      const rcc = BUILDINGS.find((b) => b.kind === 'rcc')!;
      for (let i = 0; i < Math.round(16 * crowd); i++) person(rcc.x1 + 4 + (i % 2) * 0.8, rcc.z0 + 10 + i * 1.1, Math.PI / 2, SHIRTS[i % SHIRTS.length], Y, 0, true);
      for (const [sx, sz] of [[-5300, 4068], [-4728, 4068], [-2700, 4300], [-2700, 4068]] as P2[]) for (let i = 0; i < Math.round(10 * crowd); i++) person(sx + Math.sin(i * 2.3) * 3, sz + 4 + Math.cos(i * 1.7) * 1.5, i * 1.3, SHIRTS[(i * 7) % SHIRTS.length], Y, 0, i % 2 === 0);
      // the station walkway to the headhouse
      const [[wx, wz], [wx1, wz1]] = RAIL_STATION.walk, wl = Math.hypot(wx1 - wx, wz1 - wz);
      for (let i = 0; i < Math.round(24 * crowd); i++) { const t = (now * 1.4 / wl + i / 24) % 1, back = i % 2; person(wx + (wx1 - wx) * (back ? 1 - t : t), wz + (wz1 - wz) * (back ? 1 - t : t) + (back ? 1.5 : 0), back ? Math.PI * 0.8 : 0.2, SHIRTS[i % SHIRTS.length], Y, now * 6 + i, true); }
      // the tram
      for (const tr of trams) {
        if (tr.wait > 0) { tr.wait -= dt; tr.v = 0; }
        else {
          const next = tr.dir > 0 ? tramStops.find((s) => s > tr.x + 1) ?? tramStops[2] : [...tramStops].reverse().find((s) => s < tr.x - 1) ?? tramStops[0];
          const d = Math.abs(next - tr.x); tr.v = Math.min(14, Math.max(1.5, Math.sqrt(2 * 0.9 * d)), tr.v + 1.1 * dt);
          tr.x += tr.dir * Math.min(d, tr.v * dt);
          if (Math.abs(next - tr.x) < 0.3) { tr.x = next; tr.wait = 18; if (next === tramStops[0] || next === tramStops[2]) tr.dir *= -1; }
        }
      }
      trams.forEach((tr, ti) => { for (let c = 0; c < 3; c++) put(tram, ti * 3 + c, tr.x - tr.dir * c * 11.6, tramY, tramZ[ti], Math.PI / 2); });
      finish(tram, 6);
    }
    // GA aircraft
    if (o.ga) for (const c of o.ga.craft) {
      const r = rigFor(c.spot.id, c.spot.kind);
      r.group.position.set(c.x, Y + c.alt, c.z); r.group.rotation.set(0, 0, 0); r.group.rotation.order = 'YXZ'; r.group.rotation.y = c.yaw; r.group.rotation.x = -c.pitch; r.group.rotation.z = c.roll;
      r.update(dt, c.power, { pitch: 0, roll: 0, yaw: 0 }, c.alt < 0.5);
      if (c.state === 'parked' && c.power < 0.05 && c.spot.kind !== 'heron') { const w = gaPilot(c); if (w) person(w[0], w[1], w[2], SHIRTS[c.spot.id.length % SHIRTS.length]); }
    }
    for (const r of gv.values()) finish(r.m, r.n);
    finish(people, np); finish(bags, nb); finish(lamp, nl);
    stats.people = np; stats.gse = [...gv.values()].reduce((s, r) => s + r.n, 0); stats.parked = parked.reduce((s, m) => s + m.count, 0);
  };
  // a pilot doing the walk-round on some of the parked light aircraft
  const gaPilot = (c: GaCraft): [number, number, number] | null => {
    const h = [...c.spot.id].reduce((s, ch) => s + ch.charCodeAt(0), 0);
    if (h % 3) return null;
    const a = (performance.now() / 1000) * 0.2 + h, r = 6;
    return [c.x + Math.cos(a) * r, c.z + Math.sin(a) * r, -a];
  };
  void EAST_TERMINAL;
  return { group, update, stats: () => ({ ...stats }) };
}
