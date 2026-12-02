// Hunting in the wild places: animals with senses, tracks to follow, seasons and a fair shot. Pure game logic (no three.js) so it can be tested;
// huntFx.ts draws the animals, the sign and the scope, region.ts feeds in the hunter on foot.
//
// Animals are placed by a roll per 200 m cell of wild country round the hunter (the same cells hold the same herds), in the habitat they live in:
// deer, elk and turkey in the woods, turkey and rabbit in the fields, mallards on the water.
// Each one hears (your footsteps: running is loud, crouched creeping is quiet), sees (you, if you are upright and moving, in the open) and smells
// (you, if the wind carries from you to it). Alarm builds: it looks up and stares, then bolts. A shot spooks everything within 400 m.
// Animals leave sign as they move: tracks, droppings now and then, blood if hit. A wounded animal runs, then beds down where you can track it.

export type Species = 'deer' | 'elk' | 'turkey' | 'mallard' | 'rabbit';
export type Weapon = 'rifle' | 'bow' | 'camera';
export type Habitat = 'forest' | 'field' | 'water' | 'blocked';
export type AnimalState = 'relaxed' | 'alert' | 'flee' | 'wounded' | 'bedded' | 'down' | 'gone';

export interface SpeciesInfo { name: string; habitat: Habitat[]; herd: [number, number]; hear: number; sight: number; smell: number; walk: number; run: number;
  vital: { r: number; y: number; fwd: number }; body: { r: number; len: number; y: number }; weight: [number, number]; value: number; seasons: Partial<Record<Exclude<Weapon, 'camera'>, number[]>>; flies?: boolean }

export const SPECIES: Record<Species, SpeciesInfo> = {
  deer: { name: 'White-tailed deer', habitat: ['forest', 'field'], herd: [2, 5], hear: 90, sight: 110, smell: 220, walk: 0.8, run: 13, vital: { r: 0.2, y: 0.95, fwd: 0.25 }, body: { r: 0.36, len: 1.5, y: 0.95 }, weight: [45, 110], value: 900, seasons: { rifle: [11], bow: [10, 11, 12] } },
  elk: { name: 'Elk', habitat: ['forest'], herd: [3, 8], hear: 110, sight: 130, smell: 300, walk: 0.9, run: 12, vital: { r: 0.28, y: 1.35, fwd: 0.35 }, body: { r: 0.55, len: 2.2, y: 1.35 }, weight: [180, 330], value: 2400, seasons: { rifle: [9, 12] } },
  turkey: { name: 'Wild turkey', habitat: ['forest', 'field'], herd: [4, 9], hear: 70, sight: 120, smell: 0, walk: 0.6, run: 7, vital: { r: 0.11, y: 0.55, fwd: 0.1 }, body: { r: 0.2, len: 0.6, y: 0.5 }, weight: [4, 11], value: 300, seasons: { rifle: [4, 5, 10], bow: [4, 5, 10] } },
  mallard: { name: 'Mallard', habitat: ['water'], herd: [3, 10], hear: 50, sight: 60, smell: 0, walk: 0.3, run: 18, vital: { r: 0.09, y: 0.1, fwd: 0.05 }, body: { r: 0.14, len: 0.45, y: 0.1 }, weight: [1, 1.5], value: 120, seasons: { rifle: [10, 11, 12] }, flies: true },
  rabbit: { name: 'Cottontail', habitat: ['field'], herd: [1, 3], hear: 30, sight: 25, smell: 0, walk: 0.5, run: 9, vital: { r: 0.08, y: 0.18, fwd: 0.05 }, body: { r: 0.12, len: 0.35, y: 0.16 }, weight: [1, 1.6], value: 80, seasons: { rifle: [9, 10, 11, 12, 1, 2, 3], bow: [9, 10, 11, 12, 1, 2, 3] } },
};

export const WEAPONS: Record<Weapon, { name: string; speed: number; range: number; zoom: number; note: string }> = {
  rifle: { name: 'Rifle (.30-06)', speed: 820, range: 300, zoom: 6, note: 'Flat and far. Loud: everything for 400 m hears it.' },
  bow: { name: 'Compound bow', speed: 95, range: 60, zoom: 2.5, note: 'Quiet, but the arrow drops: hold over past 30 m.' },
  camera: { name: 'Camera', speed: Infinity, range: 400, zoom: 8, note: 'Photo hunting: no season, no tag. Unaware animals make the best pictures.' },
};

export interface Animal {
  id: number; sp: Species; x: number; z: number; y: number; vx: number; vz: number; face: number;
  state: AnimalState; alarm: number; home: [number, number]; t: number; seen: number; buck: boolean; points: number; weight: number;
  wound: number; lastSign: number; cell: string;
}
export interface Sign { kind: 'track' | 'droppings' | 'blood' | 'bed'; x: number; z: number; face: number; t: number; sp: Species; animal: number }
export interface Hunter { x: number; z: number; y: number; speed: number; crouch: boolean }
export type HuntEvent =
  | { kind: 'alert'; id: number } | { kind: 'flee'; id: number; why: 'heard' | 'saw' | 'smelled' | 'shot' } | { kind: 'hit'; id: number; vital: boolean; dist: number }
  | { kind: 'miss'; dist: number } | { kind: 'down'; id: number } | { kind: 'bedded'; id: number } | { kind: 'photo'; id: number; score: number } | { kind: 'flush'; id: number };
export interface WorldQuery { habitat: (x: number, z: number) => Habitat; ground: (x: number, z: number) => number }

const CELL = 200;
function h32(...p: (string | number)[]): number { let h = 2166136261; for (const s of p.join('|')) { h ^= s.charCodeAt(0); h = Math.imul(h, 16777619); } h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13; return (h >>> 0) / 4294967296; }

/** is it legal to take this animal with this weapon in this month (1-12)? the camera always is */
export function inSeason(sp: Species, w: Weapon, month: number): boolean { return w === 'camera' || !!SPECIES[sp].seasons[w]?.includes(month); }

/** the wind as a unit vector the air moves along (from x,z toward +x,+z) */
export function windAt(t: number, seed = 1): { x: number; z: number; speed: number } {
  const a = 1.2 + Math.sin(t / 240 + seed) * 1.1 + Math.sin(t / 61) * 0.3;
  return { x: Math.cos(a), z: Math.sin(a), speed: 2 + Math.sin(t / 90) * 1.5 };
}

export class HuntWorld {
  animals: Animal[] = [];
  sign: Sign[] = [];
  time = 0;
  events: HuntEvent[] = [];
  private cells = new Set<string>();
  private seed: number;
  constructor(private q: WorldQuery, seed = 7) { this.seed = seed; }
  private rnd(): number { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
  drain(): HuntEvent[] { const e = this.events; this.events = []; return e; }

  /** fill the cells round the hunter with their herds (and forget the far ones) */
  populate(px: number, pz: number, radius = 600): void {
    const r = Math.ceil(radius / CELL), cx = Math.floor(px / CELL), cz = Math.floor(pz / CELL);
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
      const key = `${cx + a},${cz + b}`;
      if (this.cells.has(key)) continue;
      this.cells.add(key);
      const x0 = (cx + a) * CELL, z0 = (cz + b) * CELL;
      if (h32('herd', key) > 0.32) continue;                                             // most cells are empty
      // the habitat at the cell's middle picks who lives there
      const mx = x0 + CELL / 2, mz = z0 + CELL / 2, hab = this.q.habitat(mx, mz);
      if (hab === 'blocked') continue;
      const cands = (Object.keys(SPECIES) as Species[]).filter((s) => SPECIES[s].habitat.includes(hab));
      if (!cands.length) continue;
      let sp = cands[Math.floor(h32('sp', key) * cands.length)];
      if (sp === 'elk' && h32('elk', key) > 0.25) sp = 'deer';                           // elk are rare
      const info = SPECIES[sp], n = info.herd[0] + Math.floor(h32('n', key) * (info.herd[1] - info.herd[0] + 1));
      for (let i = 0; i < n; i++) {
        const x = mx + (h32('x', key, i) - 0.5) * 60, z = mz + (h32('z', key, i) - 0.5) * 60;
        if (this.q.habitat(x, z) === 'blocked' || (sp === 'mallard') !== (this.q.habitat(x, z) === 'water')) continue;
        const buck = (sp === 'deer' || sp === 'elk' || sp === 'turkey') && h32('buck', key, i) < 0.4;
        const w = info.weight[0] + (info.weight[1] - info.weight[0]) * h32('w', key, i) ** 1.6;
        this.animals.push({ id: this.animals.length, sp, x, z, y: this.q.ground(x, z), vx: 0, vz: 0, face: h32('f', key, i) * Math.PI * 2, state: 'relaxed', alarm: 0, home: [mx, mz], t: h32('t', key, i) * 10,
          seen: 0, buck, points: buck && sp !== 'turkey' ? 4 + Math.floor(h32('pts', key, i) ** 2 * 8) : 0, weight: Math.round(w), wound: 0, lastSign: 0, cell: key });
      }
    }
    // forget animals far behind (they are still there when you come back: the cell is cleared so it rolls them again)
    for (const an of this.animals) if (an.state !== 'down' && an.state !== 'gone' && Math.hypot(an.x - px, an.z - pz) > radius * 1.8) { an.state = 'gone'; this.cells.delete(an.cell); }
    this.animals = this.animals.filter((an) => an.state !== 'gone' || Math.hypot(an.x - px, an.z - pz) < radius * 2);
    this.sign = this.sign.filter((s) => this.time - s.t < 900 && Math.hypot(s.x - px, s.z - pz) < radius * 1.5);
  }

  /** how loud the hunter is right now (0..1) */
  static noise(h: Hunter): number { const s = Math.abs(h.speed); return s < 0.2 ? 0.03 : h.crouch ? 0.12 + s * 0.04 : s > 3 ? 1 : 0.4 + s * 0.1; }

  step(dt: number, h: Hunter, rain = 0): HuntEvent[] {
    this.time += dt;
    const wind = windAt(this.time), noise = HuntWorld.noise(h) * (1 - 0.5 * rain), cover = this.q.habitat(h.x, h.z) === 'forest' ? 0.6 : 1;
    for (const an of this.animals) {
      if (an.state === 'down' || an.state === 'gone') continue;
      const info = SPECIES[an.sp];
      const dx = h.x - an.x, dz = h.z - an.z, d = Math.hypot(dx, dz) || 0.01;
      // senses
      let gain = 0, why: 'heard' | 'saw' | 'smelled' = 'heard';
      const hear = noise * info.hear / d;
      if (hear > 0.5) { gain += (hear - 0.5) * 1.2; why = 'heard'; }
      const look = Math.cos(Math.atan2(dx, dz) - an.face);                                 // in front: 1, behind: -1
      const vis = (h.crouch ? 0.45 : 1) * (Math.abs(h.speed) > 0.3 ? 1.5 : 0.7) * cover;
      if (look > -0.5 && d < info.sight * vis) { const g = (1 - d / (info.sight * vis)) * (an.state === 'alert' ? 2.2 : 0.9); if (g * dt > 0) { gain += g; if (g > 0.4) why = 'saw'; } }
      // scent: the wind carries from the hunter to the animal
      if (info.smell > 0 && d < info.smell) { const along = (-dx * wind.x + -dz * wind.z) / d; if (along > 0.75) { gain += (1 - d / info.smell) * 2.5; why = 'smelled'; } }
      if (an.state === 'wounded' || an.state === 'flee') gain = Math.max(gain, 0);
      an.alarm = Math.max(0, Math.min(1.2, an.alarm + gain * dt - (gain < 0.05 ? dt * 0.06 : 0)));
      if (info.flies && d < 40 + noise * 40 && an.state !== 'flee') { an.alarm = 1.2; this.events.push({ kind: 'flush', id: an.id }); }
      // state changes
      if (an.state === 'relaxed' && an.alarm > 0.45) { an.state = 'alert'; an.t = 0; this.events.push({ kind: 'alert', id: an.id }); }
      if ((an.state === 'relaxed' || an.state === 'alert') && an.alarm > 0.9) this.bolt(an, h.x, h.z, why);
      if (an.state === 'alert' && an.alarm < 0.25) an.state = 'relaxed';
      if (an.state === 'flee' && an.t > 12 && d > 250) { an.state = 'relaxed'; an.alarm = 0.3; an.home = [an.x, an.z]; }
      if (an.state === 'wounded' && an.t > 8 + an.wound * 4) { an.state = 'bedded'; an.vx = an.vz = 0; this.sign.push({ kind: 'bed', x: an.x, z: an.z, face: an.face, t: this.time, sp: an.sp, animal: an.id }); this.events.push({ kind: 'bedded', id: an.id }); }
      if (an.state === 'bedded' && an.wound >= 2 && an.t > 30) { an.state = 'down'; this.events.push({ kind: 'down', id: an.id }); }
      this.move(an, dt, h);
    }
    return this.drain();
  }

  private bolt(an: Animal, fx: number, fz: number, why: 'heard' | 'saw' | 'smelled' | 'shot'): void {
    if (an.state === 'down' || an.state === 'bedded' && an.wound >= 2) return;
    const wounded = an.state === 'wounded' || an.wound > 0;
    an.state = wounded ? 'wounded' : 'flee'; an.t = 0; an.alarm = 1.2;
    const ax = an.x - fx, az = an.z - fz, L = Math.hypot(ax, az) || 1, jitter = (this.rnd() - 0.5) * 0.8;
    const c = Math.cos(jitter), s = Math.sin(jitter), ux = (ax / L) * c - (az / L) * s, uz = (ax / L) * s + (az / L) * c;
    const sp = SPECIES[an.sp].run * (wounded ? 0.7 : 1);
    an.vx = ux * sp; an.vz = uz * sp; an.face = Math.atan2(ux, uz);
    this.events.push({ kind: 'flee', id: an.id, why });
  }

  private move(an: Animal, dt: number, h: Hunter): void {
    const info = SPECIES[an.sp];
    an.t += dt;
    if (an.state === 'relaxed') {
      // graze and wander round home
      const hx = an.home[0] - an.x, hz = an.home[1] - an.z, hd = Math.hypot(hx, hz);
      if (Math.floor(an.t / 4) !== Math.floor((an.t - dt) / 4)) { const a = hd > 40 ? Math.atan2(hx, hz) : an.face + (this.rnd() - 0.5) * 1.6; const go = this.rnd() < 0.5 ? info.walk : 0; an.vx = Math.sin(a) * go; an.vz = Math.cos(a) * go; if (go) an.face = a; }
    } else if (an.state === 'alert' || an.state === 'bedded' || an.state === 'down') {
      an.vx *= Math.exp(-dt * 5); an.vz *= Math.exp(-dt * 5);
      if (an.state === 'alert') an.face = Math.atan2(h.x - an.x, h.z - an.z);              // staring right at you
    }
    const nx = an.x + an.vx * dt, nz = an.z + an.vz * dt;
    const hab = this.q.habitat(nx, nz);
    const ok = info.flies ? true : an.sp === 'mallard' ? hab === 'water' : hab !== 'blocked' && hab !== 'water';
    if (ok) { an.x = nx; an.z = nz; } else { an.vx = -an.vx * 0.5; an.vz = -an.vz * 0.5; an.face += Math.PI * 0.7; }
    // fliers rise off the water when flushed
    if (info.flies && (an.state === 'flee' || an.state === 'wounded')) an.y += Math.min(12, an.t * 4) * dt; else an.y = this.q.ground(an.x, an.z) + (an.sp === 'mallard' ? 0 : 0);
    if (info.flies && an.state === 'flee' && an.t > 10) an.state = 'gone';
    // sign: tracks every few metres, droppings now and then, blood while wounded
    const moved = Math.hypot(an.vx, an.vz) * dt;
    an.lastSign += moved;
    if (!info.flies && an.lastSign > (an.state === 'flee' || an.state === 'wounded' ? 4 : 2.5)) {
      an.lastSign = 0;
      this.sign.push({ kind: 'track', x: an.x, z: an.z, face: an.face, t: this.time, sp: an.sp, animal: an.id });
      if (an.state === 'wounded') this.sign.push({ kind: 'blood', x: an.x + (this.rnd() - 0.5) * 0.6, z: an.z + (this.rnd() - 0.5) * 0.6, face: 0, t: this.time, sp: an.sp, animal: an.id });
      else if (this.rnd() < 0.02) this.sign.push({ kind: 'droppings', x: an.x, z: an.z, face: 0, t: this.time, sp: an.sp, animal: an.id });
    }
  }

  /**
   * a shot (or a photo) from (ox, oy, oz) along the unit direction (dx, dy, dz). The rifle and the bow fly a ballistic path (the arrow drops);
   * the first animal whose body the path passes through is hit, in the vitals or not. Everything within 400 m runs from a rifle shot.
   */
  shoot(w: Weapon, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, month: number): { hit: Animal | null; vital: boolean; dist: number; legal: boolean; photo?: number } {
    const W = WEAPONS[w];
    if (w === 'camera') return this.photo(ox, oy, oz, dx, dy, dz);
    // march the projectile: 0.5 m steps (fine for a 0.2 m vital zone at hunting speeds)
    let px = ox, py = oy, pz = oz, vx = dx * W.speed, vy = dy * W.speed, vz = dz * W.speed, t = 0, travelled = 0;
    let hit: Animal | null = null, vital = false;
    const stepT = 0.5 / W.speed;
    while (travelled < W.range * 1.3 && !hit) {
      vy -= 9.81 * stepT; px += vx * stepT; py += vy * stepT; pz += vz * stepT; t += stepT; travelled += 0.5;
      if (py < this.q.ground(px, pz) - 0.05) break;                                       // into the ground
      for (const an of this.animals) {
        if (an.state === 'gone') continue;
        const info = SPECIES[an.sp], fx = Math.sin(an.face), fz = Math.cos(an.face);
        // body: a capsule along the animal's length; vitals: a sphere just behind the front legs
        const vx0 = an.x + fx * info.vital.fwd, vz0 = an.z + fz * info.vital.fwd, vy0 = an.y + info.vital.y;
        if (Math.hypot(px - vx0, py - vy0, pz - vz0) < info.vital.r) { hit = an; vital = true; break; }
        const ax = an.x - fx * info.body.len / 2, az = an.z - fz * info.body.len / 2, bx = an.x + fx * info.body.len / 2, bz = an.z + fz * info.body.len / 2;
        const sx = bx - ax, sz = bz - az, L2 = sx * sx + sz * sz, u = Math.max(0, Math.min(1, ((px - ax) * sx + (pz - az) * sz) / L2));
        if (Math.hypot(px - (ax + sx * u), py - (an.y + info.body.y), pz - (az + sz * u)) < info.body.r) { hit = an; vital = false; break; }
      }
    }
    const dist = Math.hypot(px - ox, pz - oz);
    let legal = true;
    if (hit) {
      legal = inSeason(hit.sp, w, month);
      this.events.push({ kind: 'hit', id: hit.id, vital, dist });
      if (vital || hit.wound >= 1) { hit.wound = 2; if (vital && (hit.sp !== 'deer' && hit.sp !== 'elk' || this.rnd() < 0.55)) { hit.state = 'down'; hit.vx = hit.vz = 0; this.events.push({ kind: 'down', id: hit.id }); } else { hit.state = 'wounded'; this.bolt(hit, ox, oz, 'shot'); } }
      else { hit.wound = 1; hit.state = 'wounded'; this.bolt(hit, ox, oz, 'shot'); }
    } else this.events.push({ kind: 'miss', dist });
    // the report: a rifle spooks everything near; a bow only what is close
    const spook = w === 'rifle' ? 400 : 35;
    for (const an of this.animals) if (an !== hit && an.state !== 'down' && Math.hypot(an.x - ox, an.z - oz) < spook) { an.alarm = 1.2; this.bolt(an, ox, oz, 'shot'); }
    return { hit, vital, dist, legal };
  }

  /** a photograph: the best animal in the frame, scored on how big and central it is and whether it had no idea you were there */
  private photo(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): { hit: Animal | null; vital: boolean; dist: number; legal: boolean; photo: number } {
    let best: Animal | null = null, bs = 0, bd = 0;
    for (const an of this.animals) {
      if (an.state === 'gone') continue;
      const ax = an.x - ox, ay = an.y + SPECIES[an.sp].body.y - oy, az = an.z - oz, d = Math.hypot(ax, ay, az);
      if (d > WEAPONS.camera.range || d < 1) continue;
      const cosA = (ax * dx + ay * dy + az * dz) / d;
      if (cosA < Math.cos(0.06)) continue;                                                 // outside the frame at 8x
      const size = Math.min(1, SPECIES[an.sp].body.len * 8 / d), centre = (cosA - Math.cos(0.06)) / (1 - Math.cos(0.06));
      const s = Math.round(100 * (0.45 * size + 0.3 * centre + 0.25 * (an.state === 'relaxed' ? 1 : an.state === 'alert' ? 0.6 : 0.2)) * (an.buck ? 1.15 : 1));
      if (s > bs) { bs = s; best = an; bd = d; }
    }
    if (best) this.events.push({ kind: 'photo', id: best.id, score: Math.min(100, bs) });
    return { hit: best, vital: false, dist: bd, legal: true, photo: best ? Math.min(100, bs) : 0 };
  }

  /** tag an animal that is down beside the hunter: its record */
  tag(id: number): { sp: Species; weight: number; points: number; value: number } | null {
    const an = this.animals[id]; if (!an || an.state !== 'down') return null;
    an.state = 'gone';
    const info = SPECIES[an.sp], value = Math.round(info.value * (an.weight / info.weight[1]) * (1 + an.points * 0.08));
    return { sp: an.sp, weight: an.weight, points: an.points, value };
  }
}
