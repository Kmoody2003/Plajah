import * as THREE from 'three';
import { Climb, climbable, type ClimbEvent, type Dir } from './climb';
import { buildResort, RUN_HALF_W, Skier, type Resort, type Run, type SkiEvent } from './ski';

// The mountains on foot: climb any steep face (E facing the rock: W/A/S/D reach for the next hold, SPACE lets go), and the ski resort on the
// highest summit (E at the gondola's bottom station rides to the top; Q picks a run, E pushes off; A/D carve, W tuck, S snowplough; E at a stop
// takes the skis off). Runs are timed from the top to the bottom with your best time kept.

export interface MountainHost {
  scene: THREE.Scene;
  ground: (x: number, z: number) => number;
  banner: (t: string, k?: 'ok' | 'bad' | 'gold' | '', ms?: number) => void;
  grant: (credits: number, xp: number) => void;
  discover: (key: string) => boolean;
}

const GRADE_COL = { green: 0x2ecc71, blue: 0x2a7fff, black: 0x111111 };
const GONDOLA_SPEED = 12;

export class Mountains {
  climb: Climb | null = null;
  skier: Skier | null = null;
  riding: { t: number; cabin: THREE.Group } | null = null;
  atTop = false;
  readonly resort: Resort;
  private runIdx = 0;
  private built = false;
  private group = new THREE.Group();
  private holdMesh: THREE.InstancedMesh;
  private skis: THREE.Group;
  private hud: HTMLDivElement;
  private cabins: THREE.Group[] = [];
  private t = 0;

  constructor(private host: MountainHost, resortAt: [number, number]) {
    this.resort = buildResort({ ground: host.ground }, resortAt);
    this.group.name = 'mountains'; host.scene.add(this.group);
    const hg = new THREE.SphereGeometry(0.07, 6, 4); hg.scale(1.3, 0.7, 1);
    this.holdMesh = new THREE.InstancedMesh(hg, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), 64);
    this.holdMesh.count = 0; this.holdMesh.frustumCulled = false; this.group.add(this.holdMesh);
    this.skis = new THREE.Group();
    for (const x of [-0.12, 0.12]) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.03, 1.7), new THREE.MeshStandardMaterial({ color: 0xd7262e, roughness: 0.4 })); s.position.set(x, 0.02, 0.1); this.skis.add(s); }
    this.hud = document.createElement('div');
    this.hud.style.cssText = 'position:fixed;left:50%;top:18px;transform:translateX(-50%);display:none;padding:9px 20px;border-radius:999px;background:rgba(8,14,26,.72);backdrop-filter:blur(12px);border:1px solid rgba(255,255,255,.14);color:#fff;font:600 12.5px Outfit,sans-serif;letter-spacing:.06em;pointer-events:none;z-index:30;white-space:nowrap';
    document.body.appendChild(this.hud);
  }

  get busy(): boolean { return !!(this.climb || this.skier || this.riding || this.atTop); }
  get run(): Run { return this.resort.runs[this.runIdx]; }

  /** the runs, the gondola and the stations: built the first time you come within 3 km */
  private build(): void {
    if (this.built) return; this.built = true;
    const g = this.host.ground;
    // snow on the high ground round the resort: a blanket draped over the terrain, full white above 450 m, thinning out to nothing at 380 m
    {
      const R = 2600, N = 130, [cx, cz] = this.resort.top, pos: number[] = [], col: number[] = [], idx: number[] = [];
      for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
        const x = cx - R + (2 * R * i) / N, z = cz - R + (2 * R * j) / N, y = g(x, z), k = Math.max(0, Math.min(1, (y - 380) / 70));
        pos.push(x, Math.max(y, g(x + 6, z), g(x - 6, z), g(x, z + 6), g(x, z - 6)) + 0.9, z); col.push(0.93 + 0.05 * k, 0.95 + 0.04 * k, 1, k);   // over the highest of the drawn cell's corners
      }
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); geo.setIndex(idx); geo.computeVertexNormals();
      const snow = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }));
      snow.renderOrder = 1; this.group.add(snow);
    }
    for (const run of this.resort.runs) {
      // a groomed strip draped on the snow, marker poles down both edges in the run's colour
      const pos: number[] = [], idx: number[] = [];
      run.pts.forEach((p, k) => {
        const a = run.pts[Math.max(0, k - 1)], b = run.pts[Math.min(run.pts.length - 1, k + 1)], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L;
        for (const s of [-1, 1]) { const x = p[0] + nx * RUN_HALF_W * s, z = p[1] + nz * RUN_HALF_W * s; pos.push(x, Math.max(g(x, z), g(p[0], p[1])) + 1.2, z); }   // clear of the drawn terrain on steep ground
        if (k > 0) { const o = (k - 1) * 2; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
      });
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
      const strip = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xf4f8ff, roughness: 0.6, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
      this.group.add(strip);
      const pole = new THREE.CylinderGeometry(0.04, 0.04, 1.6, 5), pm = new THREE.MeshStandardMaterial({ color: GRADE_COL[run.grade] });
      for (let k = 0; k < run.pts.length; k += 5) for (const s of [-1, 1]) {
        const a = run.pts[Math.max(0, k - 1)], b = run.pts[Math.min(run.pts.length - 1, k + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, x = run.pts[k][0] - (b[1] - a[1]) / L * (RUN_HALF_W + 1) * s, z = run.pts[k][1] + (b[0] - a[0]) / L * (RUN_HALF_W + 1) * s;
        const m = new THREE.Mesh(pole, pm); m.position.set(x, g(x, z) + 0.8, z); this.group.add(m);
      }
    }
    // the gondola: towers every 110 m, the cable, the stations, cabins going round
    const L = this.resort.lift, steel = new THREE.MeshStandardMaterial({ color: 0x8a9098, metalness: 0.6, roughness: 0.4 });
    const n = Math.ceil(L.length / 110), cable: number[] = [];
    for (let k = 0; k <= n; k++) {
      const t = k / n, x = L.from[0] + (L.to[0] - L.from[0]) * t, z = L.from[1] + (L.to[1] - L.from[1]) * t, y = g(x, z);
      const tw = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 14, 6), steel); tw.position.set(x, y + 7, z); this.group.add(tw);
      cable.push(x, y + 14, z);
    }
    const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(cable, 3));
    this.group.add(new THREE.Line(cg, new THREE.LineBasicMaterial({ color: 0x222222 })));
    for (const [p, h] of [[L.from, 5], [L.to, 6]] as [[number, number], number][]) { const st = new THREE.Mesh(new THREE.BoxGeometry(10, h, 14), new THREE.MeshStandardMaterial({ color: 0x5a4a3a })); st.position.set(p[0], g(p[0], p[1]) + h / 2, p[1]); st.rotation.y = Math.atan2(L.to[0] - L.from[0], L.to[1] - L.from[1]); this.group.add(st); }
    for (let k = 0; k < Math.ceil(L.length / 160); k++) { const c = this.cabin(); this.cabins.push(c); this.group.add(c); }
  }
  private cabin(): THREE.Group {
    const c = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.9, 1.8), new THREE.MeshStandardMaterial({ color: 0xd7262e, roughness: 0.4 })); body.position.y = -2.4; c.add(body);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(1.84, 0.7, 1.84), new THREE.MeshStandardMaterial({ color: 0x9cc8ff, roughness: 0.1, transparent: true, opacity: 0.6 })); glass.position.y = -2.0; c.add(glass);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.5, 0.08), new THREE.MeshStandardMaterial({ color: 0x444444 })); arm.position.y = -0.75; c.add(arm);
    return c;
  }
  /** a point along the gondola line (0 bottom .. 1 top), at cable height */
  private along(t: number): THREE.Vector3 {
    const L = this.resort.lift, x = L.from[0] + (L.to[0] - L.from[0]) * t, z = L.from[1] + (L.to[1] - L.from[1]) * t;
    const n = Math.ceil(L.length / 110), k = Math.min(n - 1, Math.floor(t * n)), a = k / n, b = (k + 1) / n;
    const ya = this.host.ground(L.from[0] + (L.to[0] - L.from[0]) * a, L.from[1] + (L.to[1] - L.from[1]) * a) + 14, yb = this.host.ground(L.from[0] + (L.to[0] - L.from[0]) * b, L.from[1] + (L.to[1] - L.from[1]) * b) + 14;
    return new THREE.Vector3(x, ya + (yb - ya) * ((t - a) / (b - a)) - 0.6 * Math.sin(((t - a) / (b - a)) * Math.PI), z);
  }

  /** near the bottom station */
  atBase(x: number, z: number): boolean { const b = this.resort.lift.from; return Math.hypot(x - b[0], z - b[1]) < 16; }

  /** E: start a climb if facing steep rock, or ride the gondola from the bottom station; returns whether it did something */
  tryStart(pos: THREE.Vector3, yaw: number): boolean {
    if (this.atBase(pos.x, pos.z)) { this.ride(); return true; }
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    for (const d of [0.8, 1.4]) {
      const x = pos.x + fx * d, z = pos.z + fz * d;
      if (climbable({ ground: this.host.ground }, x, z)) {
        this.climb = new Climb({ ground: this.host.ground }, x, z);
        if (this.host.discover('climbing')) this.host.banner('DISCOVERED · CLIMBING  —  W/A/S/D reach for holds · rest on the big ones · SPACE lets go', 'gold', 4000);
        this.hud.style.display = 'block';
        return true;
      }
    }
    return false;
  }

  private ride(): void {
    this.build();
    const c = this.cabin(); this.group.add(c);
    this.riding = { t: 0, cabin: c };
    this.hud.style.display = 'block';
    if (this.host.discover('skiing')) this.host.banner(`DISCOVERED · SKIING  —  ${this.resort.runs.length} runs off the summit · E to skip the ride`, 'gold', 3800);
  }

  /** each frame on foot near the mountains: the cabins go round; a climb, a ride or a run in progress. Returns where to put the walker (or null) */
  step(dt: number, walker: THREE.Vector3, input: { w: boolean; a: boolean; s: boolean; d: boolean; space: boolean; spacePress: boolean }): { x: number; y: number; z: number; yaw: number; line: string } | null {
    this.t += dt;
    const near = Math.hypot(walker.x - this.resort.top[0], walker.z - this.resort.top[1]) < 3500;
    if (near) this.build();
    if (this.built) this.cabins.forEach((c, k) => { const t = ((this.t * GONDOLA_SPEED / this.resort.lift.length) + k / this.cabins.length) % 2, u = t > 1 ? 2 - t : t; c.position.copy(this.along(u)); c.position.x += t > 1 ? 3 : -3; });
    if (this.riding) {
      const r = this.riding; r.t += dt * GONDOLA_SPEED / this.resort.lift.length;
      const p = this.along(Math.min(1, r.t)); r.cabin.position.copy(p);
      this.hud.innerHTML = `GONDOLA · ${Math.round(r.t * 100)}% to the summit · E to skip`;
      if (r.t >= 1) this.arriveTop();
      return { x: p.x, y: p.y - 3.3, z: p.z, yaw: Math.atan2(this.resort.lift.to[0] - this.resort.lift.from[0], this.resort.lift.to[1] - this.resort.lift.from[1]), line: 'GONDOLA · enjoy the view · E to skip to the top' };
    }
    if (this.atTop) {
      const run = this.run, [x, z] = this.resort.top;
      this.hud.innerHTML = `SUMMIT · ${run.name} <span style="color:${run.grade === 'black' ? '#ddd' : '#' + GRADE_COL[run.grade].toString(16).padStart(6, '0')}">● ${run.grade.toUpperCase()}</span> · ${(run.length / 1000).toFixed(1)} km · ${Math.round(run.drop)} m drop · best ${this.best(run) ? this.best(run)!.toFixed(1) + ' s' : '—'} · Q change run · E push off`;
      return { x, y: this.host.ground(x, z), z, yaw: Math.atan2(run.pts[3][0] - x, run.pts[3][1] - z), line: 'SUMMIT · Q pick a run · E push off' };
    }
    if (this.skier) {
      const s = this.skier;
      const ev = s.step(dt, { steer: (input.a ? 1 : 0) - (input.d ? 1 : 0), tuck: input.w, brake: input.s });
      for (const e of ev) this.onSki(e);
      const kmh = Math.round(s.speed * 3.6);
      this.hud.innerHTML = `${s.run?.name ?? 'SKIING'} · ${kmh} km/h · ${s.started && !s.finished ? s.time.toFixed(1) + ' s' : s.finished ? 'finished' : 'push off'}${s.down > 0 ? ' · <span style="color:#ff7a59">WIPEOUT</span>' : ''}`;
      return { x: s.x, y: s.y + 1.1 + (s.down > 0 ? -0.4 : 0), z: s.z, yaw: s.heading, line: 'SKIING · A/D carve · W tuck · S snowplough · E at a stop: skis off' };
    }
    if (this.climb) {
      const c = this.climb;
      const dir: Dir | null = input.w ? 'up' : input.s ? 'down' : input.a ? 'left' : input.d ? 'right' : null;
      for (const e of c.step(dt, dir, input.spacePress, c.stamina < 0.5)) this.onClimb(e);
      this.drawHolds(c);
      const { up } = c.frame(), L = Math.hypot(up[0], up[2]) || 1, yaw = Math.atan2(up[0] / L, up[2] / L);
      const height = c.y - c.startY;
      this.hud.innerHTML = `CLIMBING · ${height.toFixed(1)} m up · grip <span style="display:inline-block;width:110px;height:8px;border-radius:8px;background:rgba(255,255,255,.15);vertical-align:middle;overflow:hidden"><i style="display:block;height:100%;width:${Math.round(Math.max(0, c.stamina) * 100)}%;background:${c.stamina > 0.5 ? '#2ecc71' : c.stamina > 0.25 ? '#f2c200' : '#ff3b30'}"></i></span>${c.hold.q > 0.8 ? ' · <span style="color:#2ecc71">good hold: rest here</span>' : ''}`;
      const res = { x: c.x - up[0] / L * 0.35, y: c.y - 1.2, z: c.z - up[2] / L * 0.35, yaw, line: 'CLIMBING · W/A/S/D reach · green holds are jugs: hang there to rest · SPACE let go' };
      if (c.done) { this.climb = null; this.holdMesh.count = 0; this.hud.style.display = 'none'; return { ...res, y: this.host.ground(c.x, c.z) }; }
      return res;
    }
    return null;
  }

  /** E while busy: skip the ride, push off, or take the skis off */
  act(): void {
    if (this.riding) { this.riding.t = 1; return; }
    if (this.atTop) { const run = this.run, [x, z] = this.resort.top; this.atTop = false; this.skier = new Skier({ ground: this.host.ground }, x, z, Math.atan2(run.pts[3][0] - x, run.pts[3][1] - z), run); this.host.banner(`${run.name.toUpperCase()} · ${run.grade.toUpperCase()} · GO!`, 'ok', 1400); return; }
    if (this.skier && this.skier.speed < 1.5) { this.skier = null; this.hud.style.display = 'none'; this.skis.parent?.remove(this.skis); this.host.banner('SKIS OFF', '', 900); }
  }
  cycleRun(): void { if (this.atTop) this.runIdx = (this.runIdx + 1) % this.resort.runs.length; }
  /** the skis go on the walker while skiing */
  wearSkis(mesh: THREE.Object3D): void { if (this.skier && this.skis.parent !== mesh) mesh.add(this.skis); if (!this.skier && this.skis.parent) this.skis.parent.remove(this.skis); }

  stop(): void { this.climb = null; this.skier = null; this.atTop = false; if (this.riding) { this.group.remove(this.riding.cabin); this.riding = null; } this.holdMesh.count = 0; this.hud.style.display = 'none'; this.skis.parent?.remove(this.skis); }

  private arriveTop(): void { if (this.riding) this.group.remove(this.riding.cabin); this.riding = null; this.atTop = true; this.host.banner('THE SUMMIT · Q TO PICK A RUN · E TO PUSH OFF', 'gold', 2400); }

  private best(run: Run): number | null { try { const v = localStorage.getItem('apex.ski.' + run.id); return v ? Number(v) : null; } catch { return null; } }
  private onSki(e: SkiEvent): void {
    if (e.kind === 'wipeout') this.host.banner(`WIPEOUT AT ${Math.round(e.speed * 3.6)} KM/H`, 'bad', 1400);
    else if (e.kind === 'offpiste') this.host.banner('OFF THE RUN · DEEP SNOW', '', 1000);
    else if (e.kind === 'finish') {
      const run = this.skier?.run; if (!run) return;
      const prev = this.best(run), rec = !prev || e.time < prev;
      if (rec) try { localStorage.setItem('apex.ski.' + run.id, e.time.toFixed(2)); } catch { /* storage */ }
      const credits = Math.round(run.drop * (run.grade === 'black' ? 3 : run.grade === 'blue' ? 2 : 1.2));
      this.host.grant(credits, 80);
      this.host.banner(`${run.name.toUpperCase()} · ${e.time.toFixed(1)} s${rec ? ' · NEW BEST' : ` · best ${prev!.toFixed(1)} s`} · +${credits} cr · the gondola is at the bottom`, rec ? 'gold' : 'ok', 4000);
    }
  }
  private onClimb(e: ClimbEvent): void {
    if (e.kind === 'pump') this.host.banner('PUMPED · FIND A BIG HOLD AND REST', 'bad', 1200);
    else if (e.kind === 'stuck') this.host.banner('NO HOLD THAT WAY', '', 600);
    else if (e.kind === 'fall') this.host.banner(`YOU CAME OFF · ${e.height.toFixed(0)} m`, 'bad', 1600);
    else if (e.kind === 'top') { const credits = Math.round(e.height * 25); this.host.grant(credits, 40 + Math.round(e.height)); this.host.banner(`TOPPED OUT · ${e.height.toFixed(0)} m CLIMBED · +${credits} cr`, 'gold', 3000); }
  }
  private drawHolds(c: Climb): void {
    const holds = c.holdsNear(c.x, c.y, c.z, 2.2).slice(0, 64), m = new THREE.Matrix4(), col = new THREE.Color();
    holds.forEach((h, i) => { m.makeTranslation(h.x, h.y, h.z); this.holdMesh.setMatrixAt(i, m); this.holdMesh.setColorAt(i, col.setHex(h.q > 0.8 ? 0x2ecc71 : h.q > 0.5 ? 0xf2c200 : 0xe0603a)); });
    this.holdMesh.count = holds.length; this.holdMesh.instanceMatrix.needsUpdate = true; if (this.holdMesh.instanceColor) this.holdMesh.instanceColor.needsUpdate = true;
  }
}
