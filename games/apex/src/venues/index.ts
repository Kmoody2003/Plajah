import * as THREE from 'three';
import type { VehicleKind } from '../worldVehicles';
import { WallSet, gridHeight, inRect, rectPt, type HeightGrid, type P2 } from './geom';
import { buildOval, carveOval, designOval, ovalBankAt, ovalGate, ovalOffset, ovalWallPen, ovalY, type OvalDesign, type OvalSpec } from './oval';
import { buildMoto, carveMoto, designMoto, motoNear, supercrossLoop, type MotoDesign, type MotoSpec } from './moto';
import { buildDuneField, type DuneField } from './dunes';
import { buildBowl, designBowl, inBowl, type BowlDesign, type BowlSpec } from './derby';
import { buildArena, designArena, inArena, onArenaFloor, type ArenaDesign, type ArenaSpec } from './arena';

// The motorsport venues (region/venues.json, tools/plan_venues.py): the speedway, the two derby bowls, Ironport Arena and the three motorbike courses.
// region.ts calls these in boot order: circuit stubs and access roads (before the road network is graded), pads, carve (after the road grading, before the
// terrain is meshed), build (with the furniture), then asks per frame for surfaces, banking and walls.

export interface VenueData { oval: OvalSpec; derby: BowlSpec[]; arena: ArenaSpec; moto: MotoSpec[] }
export type SurfaceKind = 'asphalt' | 'sand' | 'grass' | 'gravel';
export interface CircuitStub { name: string; kind: string; xz: number[][]; y?: number[] }
export interface VenueEvent {
  id: string; kind: 'race' | 'derby' | 'pull'; tag: string; name: string; sub: string; color: string; vehicle: VehicleKind;
  lines: string[]; blurb: string; circuit?: string; venue: string; at: P2;
  /** a derby variant: laser tag (free-for-all or red vs blue) */
  derbyMode?: 'laser' | 'laserTeams';
}

export class Venues {
  oval: OvalDesign | null = null;
  bowls: BowlDesign[] = [];
  arena: ArenaDesign | null = null;
  moto: MotoDesign[] = [];
  dunes: DuneField | null = null;
  sled: THREE.Group | null = null;
  readonly walls = new WallSet();
  /** the bowl whose gate is shut (a derby is running there) */
  derbyAt: string | null = null;
  private stubs: Record<string, CircuitStub> = {};
  private boxes = new Map<object, [number, number, number, number]>();               // x0, z0, x1, z1 of each course, with a margin
  private box(o: { P: { x: number; z: number }[] }, pad: number): [number, number, number, number] {
    let b = this.boxes.get(o);
    if (!b) { b = [1e9, 1e9, -1e9, -1e9]; for (const p of o.P) { b[0] = Math.min(b[0], p.x); b[1] = Math.min(b[1], p.z); b[2] = Math.max(b[2], p.x); b[3] = Math.max(b[3], p.z); } this.boxes.set(o, b); }
    return [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad];
  }
  private inBox(o: { P: { x: number; z: number }[] }, x: number, z: number, pad: number): boolean { const b = this.box(o, pad); return x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3]; }
  constructor(readonly data: VenueData) {}

  get sxId(): string { return this.data.arena.id + '_sx'; }

  /** the venue circuits' lines (no heights yet) for meta.circuits: the speedway, the motocross courses and the arena's supercross */
  circuitStubs(): Record<string, CircuitStub> {
    const D = designOval(this.data.oval, this.data.oval.level);
    const lineW = -D.half + D.half * 0.65;
    const xz: number[][] = [];
    for (let i = 0; i < D.P.length; i += 3) xz.push([D.P[i].x + D.P[i].nx * lineW, D.P[i].z + D.P[i].nz * lineW]);
    this.stubs[this.data.oval.id] = { name: this.data.oval.name, kind: 'oval', xz };
    for (const m of this.data.moto) this.stubs[m.id] = { name: m.name, kind: 'motocross', xz: m.xz };
    const a = this.data.arena;
    this.stubs[this.sxId] = { name: a.name + ' Supercross', kind: 'supercross', xz: supercrossLoop(a.x, a.z, a.rot).map((p) => [p.x, p.z]) };
    return this.stubs;
  }

  /** where each venue's road meets it, and a point 30 m out from there for the drive in */
  private entrances(): { id: string; gate: P2; out: P2; kind: 'paved' | 'dirt'; half: number }[] {
    const out: { id: string; gate: P2; out: P2; kind: 'paved' | 'dirt'; half: number }[] = [];
    {
      const D = designOval(this.data.oval, this.data.oval.level), g = ovalGate(D), i = Math.round((g[0] + g[1]) / 2), p = D.P[i];
      out.push({ id: this.data.oval.id, gate: { x: p.x + p.nx * (D.half + 2), z: p.z + p.nz * (D.half + 2) }, out: { x: p.x + p.nx * (D.half + 70), z: p.z + p.nz * (D.half + 70) }, kind: 'paved', half: 5 });
    }
    for (const b of this.data.derby) {
      const g = rectPt(b.x, b.z, b.rot, b.arenaW / 2 + 12, 0), o = rectPt(b.x, b.z, b.rot, b.w / 2 + 25, 0);
      out.push({ id: b.id, gate: g, out: o, kind: 'dirt', half: 4 });
    }
    {
      const a = this.data.arena;
      for (const sx of [-1, 1]) out.push({ id: a.id, gate: rectPt(a.x, a.z, a.rot, sx * (a.w / 2 + 2), 32), out: rectPt(a.x, a.z, a.rot, sx * (a.w / 2 + 22), 32), kind: 'paved', half: 4.5 });
    }
    for (const m of this.data.moto) {
      const p = m.xz[0], q = m.xz[Math.min(m.xz.length - 1, 6)], tx = q[0] - p[0], tz = q[1] - p[1], L = Math.hypot(tx, tz) || 1;
      out.push({ id: m.id, gate: { x: p[0] - tz / L * 12, z: p[1] + tx / L * 12 }, out: { x: p[0] - tz / L * 45, z: p[1] + tx / L * 45 }, kind: 'dirt', half: 3.5 });
    }
    return out;
  }

  /** a drive from each venue to the nearest road of the network (straight, with a point every 20 m; the road grade pass grades it) */
  accessRoads(roads: { xz: number[][]; kind?: string }[]): { kind: 'paved' | 'dirt'; xz: number[][]; half: number; venue: string }[] {
    const pts: number[][] = [];
    for (const r of roads) if (r.kind !== 'drive') for (let i = 0; i < r.xz.length; i += 1) pts.push(r.xz[i]);
    const res: { kind: 'paved' | 'dirt'; xz: number[][]; half: number; venue: string }[] = [];
    for (const e of this.entrances()) {
      let best: number[] | null = null, bd = 1e18;
      for (const p of pts) { const d = (p[0] - e.out.x) ** 2 + (p[1] - e.out.z) ** 2; if (d < bd) { bd = d; best = p; } }
      if (!best || Math.sqrt(bd) > 1400) { console.warn('venue access: no road near', e.id, Math.round(Math.sqrt(bd))); continue; }
      const xz: number[][] = [[e.gate.x, e.gate.z], [e.out.x, e.out.z]];
      const L = Math.hypot(best[0] - e.out.x, best[1] - e.out.z), n = Math.max(1, Math.round(L / 20));
      for (let k = 1; k <= n; k++) xz.push([e.out.x + (best[0] - e.out.x) * k / n, e.out.z + (best[1] - e.out.z) * k / n]);
      res.push({ kind: e.kind, xz, half: e.half, venue: e.id });
    }
    return res;
  }

  /** graded pads under the bowls (the arena stands on its old landmark's pad) */
  pads(): { x: number; z: number; w: number; d: number; rot: number }[] {
    return this.data.derby.map((b) => ({ x: b.x, z: b.z, w: b.w, d: b.d, rot: b.rot }));
  }

  /** design every venue on the ground as graded so far and grade it for them; raw height units, before the terrain is meshed */
  carve(g: HeightGrid): Record<string, unknown> {
    const log: Record<string, unknown> = {};
    const o = this.data.oval;
    {
      // the infield level: the median of the ground inside the oval
      const pre = designOval(o, o.level), hs: number[] = [];
      for (let i = 0; i < pre.P.length; i += 4) { const p = pre.P[i]; for (const k of [20, 80, 160]) hs.push(gridHeight(g, p.x - p.nx * k, p.z - p.nz * k)); }
      hs.sort((a, b) => a - b);
      this.oval = designOval(o, hs[hs.length >> 1]);
      log.oval = { level: Math.round(this.oval.level * 10) / 10, length: Math.round(this.oval.length), cells: carveOval(g, this.oval) };
    }
    this.bowls = this.data.derby.map((b) => designBowl(b, gridHeight(g, b.x, b.z)));
    const a = this.data.arena;
    this.arena = designArena(a, gridHeight(g, a.x, a.z));
    log.arena = { level: Math.round(this.arena.level * 10) / 10, sxLength: Math.round(this.arena.sx.P.length * 2) };
    this.moto = this.data.moto.map((m) => designMoto(m, (x, z) => gridHeight(g, x, z), { maxGrade: m.kind === 'dunes' ? 0.3 : 0.24 }));
    for (const m of this.moto) log[m.spec.id] = { length: m.P.length * 2, features: m.features.length, ...carveMoto(g, m) };
    return log;
  }

  /** build every venue; `meshH` is the drawn terrain's height. Returns the group to add and the drivable surfaces, and the final circuits (with heights) */
  build(meshH: (x: number, z: number) => number): { group: THREE.Group; surfaces: THREE.Mesh[]; circuits: Record<string, CircuitStub> } {
    const group = new THREE.Group(); group.name = 'venues';
    const surfaces: THREE.Mesh[] = [];
    const circuits: Record<string, CircuitStub> = {};
    if (this.oval) {
      const b = buildOval(this.oval, meshH, ovalGate(this.oval));
      b.group.name = 'circuit:venue_' + this.oval.spec.id;
      group.add(b.group); surfaces.push(...b.surfaces); circuits[this.oval.spec.id] = b.circuit;
    }
    for (const D of this.bowls) {
      const b = buildBowl(D, meshH, () => this.derbyAt === D.spec.id);
      group.add(b.group); surfaces.push(...b.surfaces); for (const w of b.walls) this.walls.add(w);
    }
    if (this.arena) {
      const b = buildArena(this.arena);
      group.add(b.group, b.landmark); surfaces.push(...b.surfaces); for (const w of b.walls) this.walls.add(w);
      this.sled = b.sled;
      const sx = buildMoto(this.arena.sx, () => this.arena!.level, { lift: 0.06, paddock: false });
      sx.group.name = 'circuit:venue_' + this.sxId;
      group.add(sx.group); surfaces.push(...sx.surfaces); circuits[this.sxId] = sx.circuit;
    }
    for (const D of this.moto) {
      if (D.spec.kind === 'dunes') {
        this.dunes = buildDuneField(D, meshH);
        const b = buildMoto(D, meshH, { ribbon: false, surfaceY: this.dunes.surface });
        b.group.add(this.dunes.mesh);
        group.add(b.group); surfaces.push(this.dunes.mesh); circuits[D.spec.id] = b.circuit;
      } else {
        const b = buildMoto(D, meshH);
        group.add(b.group); surfaces.push(...b.surfaces); circuits[D.spec.id] = b.circuit;
      }
    }
    // the drivable surfaces (track, floors, ribbons, dune sheet) stay drawn at any distance: they are cheap, and a venue seen from far off (an aerial, the
    // map edge of a long view) must not lose its track. The details (stands, fences, markers) stay in their venue groups, culled by distance like circuits
    const keep = new THREE.Group(); keep.name = 'venue-surfaces'; group.add(keep);
    for (const m of surfaces) { m.updateMatrixWorld(true); keep.attach(m); m.userData.noCull = true; }
    return { group, surfaces, circuits };
  }

  /** on or inside a venue (with a margin): nothing else (trees, yards, lots, houses) may stand there */
  near(x: number, z: number, pad = 0): boolean {
    const o = this.data.oval;
    {
      const c = Math.cos(o.heading), s = Math.sin(o.heading), dx = x - o.x, dz = z - o.z;
      const u = dx * c + dz * s, v = -dx * s + dz * c;
      if (Math.abs(u) < o.straight / 2 + o.radius + 75 + pad && Math.abs(v) < o.radius + 75 + pad) return true;
    }
    for (const b of this.data.derby) if (inRect(x, z, b.x, b.z, b.rot, b.w / 2, b.d / 2, pad)) return true;
    const a = this.data.arena;
    if (inRect(x, z, a.x, a.z, a.rot, a.w / 2, a.d / 2, pad + 3)) return true;
    for (const m of this.moto) {
      if (!this.inBox(m, x, z, 70 + pad)) continue;
      if (motoNear(m, x, z, pad + 1.5)) return true;
      const s = m.P[0]; if (Math.hypot(x - s.x, z - s.z) < 60 + pad) return true;        // the start and paddock
    }
    if (this.dunes?.onSand(x, z)) return true;
    return false;
  }

  /** the surface under a point, where a venue sets it */
  surfaceAt(x: number, z: number): SurfaceKind | null {
    if (this.dunes?.onSand(x, z)) return 'sand';
    for (const b of this.bowls) if (inBowl(b, x, z, 1.5)) return 'gravel';
    if (this.arena && onArenaFloor(this.arena, x, z)) return 'gravel';
    for (const m of this.moto) if (this.inBox(m, x, z, 20) && motoNear(m, x, z, 0.6)) return 'gravel';
    if (this.oval && this.inBox(this.oval, x, z, 40)) { const r = ovalOffset(this.oval, x, z, 40); if (r && r.w >= -this.oval.half - this.oval.apron - 18 && r.w <= this.oval.half + 0.5) return 'asphalt'; }
    return null;
  }

  /** the derby bowls' floors are mud (surfaceFx: slung mud, spatter on the cars) */
  mudAt(x: number, z: number): boolean { for (const b of this.bowls) if (inBowl(b, x, z, 1.5)) return true; return false; }

  /** on a motocross course or the arena's supercross floor: jump faces and berms, steep on purpose */
  onMoto(x: number, z: number): boolean { return (!!this.arena && onArenaFloor(this.arena, x, z)) || this.moto.some((m) => this.inBox(m, x, z, 20) && motoNear(m, x, z, 0.6)); }

  /** the speedway's banking under a point (radians) */
  bankAt(x: number, z: number): number { return this.oval && this.inBox(this.oval, x, z, 20) ? ovalBankAt(this.oval, x, z) : 0; }

  /** the deepest any wall holds a point (y is the car's height): depth and the direction into the wall */
  wallHit(x: number, y: number, z: number): { d: number; ux: number; uz: number } {
    let best = this.walls.hit(x, y, z);
    if (this.oval && this.inBox(this.oval, x, z, 30)) {
      const r = ovalOffset(this.oval, x, z, 30);
      const gt = ovalGate(this.oval), inGate = r && r.i >= gt[0] && r.i <= gt[1];
      if (r && !inGate && y < ovalY(this.oval, r.i, this.oval.half) + 3) { const o = ovalWallPen(this.oval, x, z); if (o.d > best.d) best = o; }
    }
    return best;
  }

  /** a world point in a bowl's frame */
  bowl(id: string): BowlDesign | undefined { return this.bowls.find((b) => b.spec.id === id); }

  /** the events the venues hold, for the map's event strip */
  events(): VenueEvent[] {
    const o = this.data.oval, a = this.data.arena;
    const ev: VenueEvent[] = [
      { id: 'v_' + o.id, kind: 'race', tag: 'OVAL · STOCK CARS', name: o.name, sub: '2.5 km · 24° banking · the Superior Range on the horizon', color: '#ffb000', vehicle: 'car', circuit: o.id, venue: o.id, at: { x: o.x, z: o.z },
        lines: ['2.5 km oval  ·  counter-clockwise  ·  3 laps', 'Turns banked 24°, straights 6°: carry speed, run the high line', 'The main grandstand looks north across the infield to the Superior Range'],
        blurb: 'Pure oval racing: draft, dive low into the turns, let the banking hold the car. Lift too late and the wall is waiting.' },
      ...this.data.derby.map((b): VenueEvent => ({
        id: 'v_' + b.id, kind: 'derby', tag: 'DEMOLITION DERBY', name: b.name, sub: b.kind === 'fairground' ? 'County fair · mud bowl · 8 cars, last one running wins' : 'Industrial speedbowl · 8 cars, last one running wins',
        color: '#ff5a1f', vehicle: 'car', venue: b.id, at: { x: b.x, z: b.z },
        lines: ['8 cars in a walled mud bowl  ·  4 minutes', 'Your nose is your engine: back into the others to protect the radiator', 'Keep hitting: a car that sits out too long is penalised'],
        blurb: 'Last car running wins. Hits on the nose hurt most, the tail least; every car you finish off counts.' })),
      ...this.data.derby.map((b, i): VenueEvent => ({
        id: 'v_' + b.id + '_laser', kind: 'derby', derbyMode: i % 2 === 0 ? 'laser' : 'laserTeams', tag: 'DERBY LASER TAG', name: b.name + (i % 2 === 0 ? ' Laser Tag' : ' Laser Tag · Teams'),
        sub: i % 2 === 0 ? '8 cars · roof lasers · 3 minutes, top score wins' : 'Red vs blue · 4 a side · roof lasers · 3 minutes',
        color: '#22e6ff', vehicle: 'car', venue: b.id, at: { x: b.x, z: b.z },
        lines: ['Hold a rival in your nose cone for a moment to tag it  ·  from behind scores double', 'Ram with your nose for a 2-point tag  ·  run a car down for 3', 'Tagged cars are jammed for 3 s  ·  grab SHIELD, RAPID, EMP and BOOST on the pads'],
        blurb: i % 2 === 0 ? 'Nobody goes out: every car stays in for the full three minutes. Line up shots, steal pickups, keep moving.' : 'Two teams of four, no friendly fire. Highest team total when the clock runs out wins.' })),
      { id: 'v_' + this.sxId, kind: 'race', tag: 'SUPERCROSS · INDOOR', name: a.name + ' Supercross', sub: 'Motorbikes · whoops, triples and berms under the roof', color: '#ff2d9a', vehicle: 'moto', circuit: this.sxId, venue: a.id, at: { x: a.x, z: a.z },
        lines: ['Indoor dirt track in the downtown arena  ·  3 laps', 'Rhythm sections, whoops, a step-up and a long tabletop', 'Full house, lights down, the scoreboard over the floor'],
        blurb: 'Short, tight and all about the jumps. Stay on the gas over the whoops and land the tabletops smooth.' },
      { id: 'v_' + a.id + '_pull', kind: 'pull', tag: 'MONSTER TRUCK PULL', name: a.name + ' Truck Pull', sub: '100 m sled pull · 66-inch tyres · 1,500 hp', color: '#2ecc71', vehicle: 'monster', venue: a.id, at: { x: a.x, z: a.z },
        lines: ['Drag the weight sled 100 m down the arena floor', 'The weight box slides forward: the further you go, the harder it digs in', 'Floor it from a standstill and the truck bogs down: feather the throttle'],
        blurb: 'Gold at 95 m, a full pull at 100. Carry your momentum and do not spin the tyres.' },
      ...this.data.moto.map((m): VenueEvent => ({
        id: 'v_' + m.id, kind: 'race', tag: m.kind === 'mountain' ? 'MOTOCROSS · MOUNTAIN' : m.kind === 'dunes' ? 'MOTOCROSS · SAND' : 'MOTOCROSS · COUNTRY',
        name: m.name, sub: `${((m.length_m ?? m.xz.length * 6) / 1000).toFixed(1)} km · motorbikes · ` + (m.kind === 'mountain' ? 'under the glaciers' : m.kind === 'dunes' ? 'dunes over the lake' : 'kettle lakes and farms'),
        color: m.kind === 'mountain' ? '#7fd1ff' : m.kind === 'dunes' ? '#ffd27f' : '#9be26b', vehicle: 'moto', circuit: m.id, venue: m.id, at: { x: m.xz[0][0], z: m.xz[0][1] },
        lines: m.kind === 'mountain' ? ['Alpine meadow loop below Glacier Pass  ·  3 laps', 'Climbs and drops of 50 m, the range filling the skyline', 'Tabletops, doubles and a step-up on the straights, berms in the hairpins']
          : m.kind === 'dunes' ? ['A dune field on the bluffs over the lake  ·  3 laps', 'Sand rollers and slip faces, the open water to the west', 'Soft sand: keep the power on and the front light']
          : ['Rolling farm country past the kettle lakes  ·  3 laps', 'Fast sweepers along the fields, jumps on every straight', 'Berms in the hairpins, whoops by the water'],
        blurb: m.kind === 'mountain' ? 'Big air with the glaciers behind it. Brake before the hairpins: the berms will catch you.' : m.kind === 'dunes' ? 'The sand moves under you. Pick a line over the rollers and stay committed.' : 'Fast and flowing. The view is the best on the map; the jumps come quick.' })),
    ];
    return ev;
  }

  /** names on the map */
  landmarks(): { name: string; x: number; z: number }[] {
    return [
      { name: this.data.oval.name, x: this.data.oval.x, z: this.data.oval.z },
      ...this.data.derby.map((b) => ({ name: b.name, x: b.x, z: b.z })),
      { name: this.data.arena.name, x: this.data.arena.x, z: this.data.arena.z },
      ...this.data.moto.map((m) => { const c = m.xz.reduce((a, p) => [a[0] + p[0] / m.xz.length, a[1] + p[1] / m.xz.length], [0, 0]); return { name: m.name, x: c[0], z: c[1] }; }),
    ];
  }

  /** the pull lane: where the truck lines up ahead of the sled, and its heading */
  pullStart(): { x: number; z: number; yaw: number; dir: P2 } | null {
    if (!this.arena) return null;
    const p = this.arena.pull;
    return { x: p.start.x + p.dir.x * 7.5, z: p.start.z + p.dir.z * 7.5, yaw: p.yaw, dir: p.dir };
  }

  /** inside the arena building */
  inArena(x: number, z: number): boolean { return !!this.arena && inArena(this.arena, x, z); }
}
