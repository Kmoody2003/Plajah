// Rafts on the waterways (waterways.ts): log rafts lashed with rope, a punting pole aboard. Step on with G at a
// landing or from the water's edge, steer with the move keys (it carries way and drifts to a stop), step ashore
// with G wherever the bank or a landing stage is within reach. They float on whatever water is under them: the
// canal, the channel (down through the water gate) and the sea off the harbour.
//
// The same system carries the tenma: a small Japanese rowing boat, sculled from the stern with a ro (the long
// yuloh oar that works like a fish's tail). It seats two companions, rides the swell on the open sea (core/ocean.ts
// via a Floater), throws a wake and spray (core/wake.ts), and steers clear of ships (`obstacles`).
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Water } from './waterways';
import type { CollisionWorld } from './core/collision';
import { Floater, type Surface } from './core/buoyancy';
import type { Wake } from './core/wake';
import { hullGeometry, deckGeometry, hullStation, type HullSpec } from './ships';
import { sheetMaterial } from './core/materials';
import { flowModel } from './flowAssets';

export type BoatKind = 'raft' | 'tenma';
interface Dims { len: number; beam: number; deck: number; fast: number; slow: number; turn: number; reach: number }
/** The raft, and its deck's height above the water; the tenma: longer, faster, sculled. Speeds m/s (sprint / walk). */
const DIMS: Record<BoatKind, Dims> = {
  raft: { len: 3.3, beam: 1.5, deck: 0.2, fast: 3.4, slow: 1.5, turn: 1.4, reach: 2.6 },
  tenma: { len: 7.4, beam: 1.9, deck: 0.42, fast: 5.6, slow: 2.4, turn: 0.75, reach: 4.2 },
};
// freeboard for the open sea: the floorboards ride ~0.3 m above the waterline, the gunwale ~0.8 m (it was 0.55 m and
// the swell came over the floor); the sea is cut out inside the hull too (Ocean.setHulls)
const TENMA: HullSpec = { len: 7.4, beam: 1.9, depth: 1.12, draft: 0.3, sheerBow: 0.5, sheerStern: 0.22, transom: 0.6, rake: 0.8, rocker: 0.25 };

interface Raft { group: THREE.Group; pos: THREE.Vector3; yaw: number; vel: THREE.Vector3; seed: number; kind: BoatKind; d: Dims; floater: Floater; ro?: THREE.Object3D; stroke: number; /** How hard the rower pulls (the stick / keys, 0…1): the ro sweeps with it. */ pull: number }

export class Rafts {
  readonly list: Raft[] = [];
  riding = -1;
  private t = 0;
  /** The open sea, when there is one: boats on it ride its swell (core/ocean.ts). */
  sea: (Surface & { level: number }) | null = null;
  /** Where the open sea begins (z below this): inside it the boats float on `sea`. */
  seaZ = -Infinity;
  /** Foam and spray (core/wake.ts). */
  wake: Wake | null = null;
  /** Moving things to steer round (ships): circles in world x/z. */
  obstacles: (() => { x: number; z: number; r: number }[]) | null = null;
  /**
   * Who rows (the player controller): a boat is piloted boat-relative from its raw input: forward/back rows and
   * backs water, left/right turns her, whatever the camera does, and the rower faces the bow (carrierYaw).
   * Without it (or on the bamboo raft) the old way: the hero's move intent, the raft turns to follow it.
   */
  rider: { input: THREE.Vector2; carrierYaw: number | null } | null = null;
  /** A stroke of the ro (each pull), for its sound. */
  onStroke: ((r: Raft, k: number) => void) | null = null;

  constructor(private o: { scene: THREE.Scene; water: Water; posts: { x: number; z: number; r: number }[]; world: () => CollisionWorld | null;
    mats: { wood: THREE.Material; darkWood: THREE.Material } }, spots: { p: THREE.Vector3; yaw: number; kind?: BoatKind }[]) {
    const LEN = DIMS.raft.len, BEAM = DIMS.raft.beam, DECK = DIMS.raft.deck;
    const logs: THREE.BufferGeometry[] = [], ties: THREE.BufferGeometry[] = [];
    const n = 7;
    for (let i = 0; i < n; i++) {
      const r = 0.105 + ((i * 37) % 5) * 0.004, x = -BEAM / 2 + (i + 0.5) * (BEAM / n);
      const g = new THREE.CylinderGeometry(r, r * 1.08, LEN - ((i * 13) % 3) * 0.12, 9).rotateX(Math.PI / 2);
      g.translate(x, DECK - r, ((i * 7) % 3 - 1) * 0.05);
      logs.push(g);
    }
    for (const z of [-LEN * 0.36, 0, LEN * 0.36]) {
      const b = new THREE.BoxGeometry(BEAM + 0.1, 0.09, 0.12); b.translate(0, DECK + 0.02, z); logs.push(b);
      for (let i = 0; i < n; i++) { const t = new THREE.TorusGeometry(0.11, 0.018, 4, 10).rotateY(Math.PI / 2); t.translate(-BEAM / 2 + (i + 0.5) * (BEAM / n), DECK - 0.1, z + 0.07); ties.push(t); }
    }
    const pole = new THREE.CylinderGeometry(0.03, 0.035, 3.8, 6).rotateX(Math.PI / 2).rotateY(0.08); pole.translate(BEAM / 2 - 0.2, DECK + 0.07, 0.2);
    ties.push(pole);
    const rope = sheetMaterial('hemp_rope', [6, 1]);
    const logGeo = mergeGeometries(logs.map((g) => g.index ? g.toNonIndexed() : g).map((g) => { for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k); return g; }), false)!;
    const tieGeo = mergeGeometries(ties.map((g) => g.index ? g.toNonIndexed() : g).map((g) => { for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k); return g; }), false)!;
    for (const s of spots) {
      const kind = s.kind ?? 'raft', d = DIMS[kind];
      const group = new THREE.Group();
      let ro: THREE.Object3D | undefined;
      if (kind === 'raft') {
        const a = new THREE.Mesh(logGeo, o.mats.wood), b = new THREE.Mesh(tieGeo, rope);
        a.castShadow = a.receiveShadow = b.castShadow = true;
        group.add(a, b);
      } else ro = this.buildTenma(group, rope);
      o.scene.add(group);
      this.list.push({ group, pos: s.p.clone(), yaw: s.yaw, vel: new THREE.Vector3(), seed: this.list.length * 1.7, kind, d,
        floater: new Floater(d.len, d.beam, kind === 'raft' ? 10 : 8, kind === 'raft' ? 4 : 3.4), ro, stroke: 0, pull: 0 });
    }
    for (const r of this.list) this.place(r, 0, 0);
  }

  /** The tenma: a lofted hull (ships.ts) with floorboards, thwarts, the ro at the stern on its pin. */
  private buildTenma(group: THREE.Group, rope: THREE.Material) {
    const hull = new THREE.Mesh(hullGeometry(TENMA), this.o.mats.wood);
    (hull.material as THREE.Material).side = THREE.DoubleSide;
    const floor = new THREE.Mesh(deckGeometry(TENMA, 0.5, 0.06, 0.88), this.o.mats.wood);
    const parts: THREE.BufferGeometry[] = [];
    const uOf = (z: number) => (z + TENMA.len / 2) / TENMA.len;
    for (const z of [-1.9, 0.2, 1.9]) { const st = hullStation(TENMA, uOf(z)); parts.push(new THREE.BoxGeometry(st.hw * 1.85, 0.07, 0.28).translate(0, st.sheer - 0.22, z)); }
    for (let i = 0; i < 12; i++) {
      const u0 = 0.05 + i * 0.075, a = hullStation(TENMA, u0), b = hullStation(TENMA, u0 + 0.075);
      for (const sd of [-1, 1]) {
        const ax = sd * a.hw, bx = sd * b.hw, len = Math.hypot(bx - ax, b.z - a.z);
        parts.push(new THREE.BoxGeometry(0.1, 0.09, len + 0.03).applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3((ax + bx) / 2, (a.sheer + b.sheer) / 2 + 0.03, (a.z + b.z) / 2),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.atan2(b.sheer - a.sheer, len), Math.atan2(bx - ax, b.z - a.z), 0)), new THREE.Vector3(1, 1, 1))));
      }
    }
    const rim = mergeGeometries(parts.map((g) => { const c = g.toNonIndexed(); for (const k of Object.keys(c.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') c.deleteAttribute(k); return c; }), false)!;
    const fit = new THREE.Mesh(rim, this.o.mats.darkWood);
    // the ro: a long oar on a pin at the stern quarter, its loom lashed down by a rope (the rower sways it side to side)
    const st = hullStation(TENMA, 0.06);
    const ro = new THREE.Group(); ro.position.set(-0.35, st.sheer + 0.05, st.z + 0.3);
    const loom = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 4.6, 6).rotateX(Math.PI / 2).translate(0, 0, -0.9), this.o.mats.darkWood);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.22, 1.5).translate(0, 0, -2.9), this.o.mats.darkWood);
    const lash = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.7, 4).translate(0, -0.35, 0.9), rope);
    ro.add(loom, blade, lash); ro.rotation.x = -0.42;   // the loom rises inboard, the blade dips astern into the water
    for (const m of [hull, floor, fit, loom, blade]) { m.castShadow = true; m.receiveShadow = true; }
    group.add(hull, floor, fit, ro);
    // Kenne's Flow tenma (flowAssets.ts, lofted on TENMA): replaces the code hull when it loads; its ro rides the
    // game's ro group (same pin, same rake), so the sculling animation drives it
    void flowModel('tenma').then((m) => {
      const fro = m.getObjectByName('ro');
      if (fro) { fro.removeFromParent(); fro.position.set(0, 0, 0); fro.rotation.set(0, 0, 0); for (const c of [loom, blade, lash]) c.visible = false; ro.add(fro); }
      for (const c of [hull, floor, fit]) c.visible = false;
      group.add(m);
    }, (e) => console.warn('[eraclash3d] tenma kept its code hull', e));
    return ro;
  }

  /** Where the companions sit in a boat (world): the thwarts forward and amidships. */
  seats(i: number) {
    const r = this.list[i]; if (!r) return [];
    r.group.updateMatrixWorld(true);
    const out: THREE.Vector3[] = [];
    if (r.kind === 'tenma') for (const z of [1.5, 0.0]) { const st = hullStation(TENMA, (z + TENMA.len / 2) / TENMA.len); out.push(new THREE.Vector3(z > 1 ? 0.25 : -0.25, st.sheer - 0.48, z).applyMatrix4(r.group.matrixWorld)); }
    else for (const z of [0.9, -0.2]) out.push(new THREE.Vector3(0, r.d.deck + 0.02, z).applyMatrix4(r.group.matrixWorld));
    return out;
  }
  /** The boat's heading (radians). */
  heading(i: number) { return this.list[i]?.yaw ?? 0; }
  private surface(x: number, z: number) {
    if (this.sea && z < this.seaZ) return this.sea.heightAt(x, z);
    return this.o.water.surfaceAt(x, z);
  }

  /** The raft within reach of a point (to step aboard), or -1. */
  near(p: THREE.Vector3) {
    let best = -1, bd = 2.6;
    this.list.forEach((r, i) => { const d = Math.hypot(r.pos.x - p.x, r.pos.z - p.z) - (r.d.reach - 2.6); if (d < bd && Math.abs(r.pos.y - p.y) < 2.4) { bd = d; best = i; } });
    return best;
  }

  /** Water clear for the raft at c (corners in the water, deep enough, off the bridge piers). */
  private ok(r: Raft, c: THREE.Vector3, yaw: number) { return this.bad(r, c, yaw) === 0; }
  private _obs: { x: number; z: number; r: number }[] = [];
  /** How many of the boat's corners (and centre) are out of the water, on a pier or against a ship (0: clear). */
  private bad(r: Raft, c: THREE.Vector3, yaw: number) {
    const s = Math.sin(yaw), co = Math.cos(yaw), hl = r.d.len * 0.47, hb = r.d.beam * 0.47;
    let n = 0;
    for (const [lx, lz] of [[-hb, -hl], [hb, -hl], [-hb, hl], [hb, hl], [0, 0]]) {
      const x = c.x + lx * co + lz * s, z = c.z - lx * s + lz * co;
      if (this.o.water.surfaceAt(x, z) === null || this.o.water.depthAt(x, z) < 0.35) n++;
    }
    const pad = r.kind === 'raft' ? 0.75 : 1.0;
    for (const p of this.o.posts) if (Math.hypot(c.x - p.x, c.z - p.z) < p.r + pad) n++;
    // ships: test the boat's ends and middle against their circles
    for (const p of this._obs) for (const k of [-0.4, 0, 0.4]) if (Math.hypot(c.x + k * r.d.len * s - p.x, c.z + k * r.d.len * co - p.z) < p.r + hb) { n++; break; }
    return n;
  }

  private place(r: Raft, t: number, dt: number) {
    const s = this.surface(r.pos.x, r.pos.z) ?? r.pos.y;
    r.pos.y = s;
    const sp = Math.hypot(r.vel.x, r.vel.z);
    if (this.sea && r.pos.z < this.seaZ + 30) {
      // the swell: heave, pitch and roll from the sea under the hull (inside the harbour the floater just reads calm water)
      r.floater.update(dt, { heightAt: (x, z) => this.surface(x, z) ?? s }, r.pos.x, r.pos.z, r.yaw, sp);
      r.floater.apply(r.group, r.pos.x, r.pos.z, r.yaw, 0.04);
      r.group.rotation.x += Math.sin(t * 0.9 + r.seed) * 0.008;
    } else {
      r.group.position.set(r.pos.x, s + Math.sin(t * 1.3 + r.seed) * 0.025 - 0.04, r.pos.z);
      r.group.rotation.set(Math.sin(t * 0.9 + r.seed) * 0.02, r.yaw, Math.sin(t * 1.1 + r.seed * 2) * 0.025);
    }
    // the ro sways side to side with each stroke
    if (r.ro) {
      const k = Math.min(1, Math.max(sp / r.d.fast, r.pull));
      r.stroke += dt * (1.2 + k * 2.2);
      const sw = Math.sin(r.stroke) * (0.1 + 0.42 * k);
      r.ro.rotation.set(-0.42 + Math.abs(sw) * 0.08, sw, -sw * 0.6, 'YXZ');
      if (k > 0.12 && Math.floor((r.stroke - dt * (1.2 + k * 2.2)) / Math.PI) !== Math.floor(r.stroke / Math.PI)) this.onStroke?.(r, k);
    }
    if (this.wake && this.sea && r.pos.z < this.seaZ + 60 && sp > 0.4) {
      this.wake.trail(r, r.pos.x, r.pos.z, r.yaw, sp, r.d.len, r.d.beam, dt);
      // the bow slaps a wave: spray
      if (r.floater.slam > 0.55 && sp > 2 && Math.random() < dt * 8) {
        const b = new THREE.Vector3(0, 0, r.d.len * 0.45).applyAxisAngle(new THREE.Vector3(0, 1, 0), r.yaw).add(r.pos);
        this.wake.splash(b, 6, 2.2, 1.6, 0.45);
      }
    }
  }

  /** Steer the ridden raft: `want` is the hero's move intent (m/s). Returns where the hero's feet go. */
  drive(want: THREE.Vector3, dt: number) {
    const r = this.list[this.riding];
    this._obs = this.obstacles?.() ?? [];
    if (r.kind !== 'raft' && this.rider) return this.pilot(r, want.length() > 3, dt);
    const sp = want.length();
    r.pull += ((sp > 0.05 ? (sp > 3 ? 1 : 0.6) : 0) - r.pull) * Math.min(1, dt * 4);
    // a boat backs water when the stick pulls behind her (she doesn't spin round to face it)
    const bowF = new THREE.Vector3(Math.sin(r.yaw), 0, Math.cos(r.yaw));
    const astern = r.kind !== 'raft' && sp > 0.05 && want.dot(bowF) < -0.35 * sp;
    const target = sp > 0.05 ? (astern ? bowF.clone().multiplyScalar(-r.d.slow * 0.55) : want.clone().setLength(sp > 3 ? r.d.fast : r.d.slow)) : new THREE.Vector3();
    // a raft carries way: slow to gather speed, slower still to lose it (a boat holds it longer)
    r.vel.lerp(target, 1 - Math.exp(-dt * (sp > 0.05 ? (r.kind === 'raft' ? 1.3 : 0.9) : (r.kind === 'raft' ? 0.6 : 0.35))));
    this.fendOff(r, dt);
    if (r.vel.lengthSq() > 0.04 && !astern) {
      const ty = Math.atan2(r.vel.x, r.vel.z);
      // it turns end-on to its way (either end leads)
      let d = Math.atan2(Math.sin(ty - r.yaw), Math.cos(ty - r.yaw));
      if (Math.abs(d) > Math.PI / 2) d = Math.atan2(Math.sin(ty + Math.PI - r.yaw), Math.cos(ty + Math.PI - r.yaw));
      const y0 = r.yaw, b0 = this.bad(r, r.pos, y0);
      // a raft turns either end to its way; a boat turns its bow (and only while it has way on)
      if (r.kind !== 'raft') d = Math.atan2(Math.sin(ty - r.yaw), Math.cos(ty - r.yaw));
      const turn = r.d.turn * (r.kind === 'raft' ? 1 : Math.min(1, Math.hypot(r.vel.x, r.vel.z) / 1.2 + 0.25));
      r.yaw += THREE.MathUtils.clamp(d, -turn * dt, turn * dt);
      if (this.bad(r, r.pos, r.yaw) > b0) r.yaw = y0;   // no turning into the bank
      // a boat's way follows its bow: the keel bites, so sideways drift dies quickly
      if (r.kind !== 'raft') {
        const f = new THREE.Vector3(Math.sin(r.yaw), 0, Math.cos(r.yaw)), along = r.vel.dot(f), side = r.vel.clone().addScaledVector(f, -along);
        r.vel.copy(f.multiplyScalar(along)).addScaledVector(side, Math.exp(-dt * 2.5));
      }
    }
    return this.settleMove(r, dt);
  }

  /** Fend off: piers, banks and ships alongside ease her away (a pole push), so she lines up to pass under a bridge. */
  private fendOff(r: Raft, dt: number) {
    if (r.vel.lengthSq() > 0.01) {
      for (const p of this.o.posts) {
        const dx = r.pos.x - p.x, dz = r.pos.z - p.z, d = Math.hypot(dx, dz), reach = p.r + 2.2;
        if (d < reach && d > 1e-3) { const k = ((reach - d) / reach) * 4 * dt; r.vel.x += (dx / d) * k * 2; r.vel.z += (dz / d) * k * 2; }
      }
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2, rr = r.kind === 'raft' ? 1.5 : 2.6, x = r.pos.x + Math.sin(a) * rr, z = r.pos.z + Math.cos(a) * rr;
        if (this.o.water.surfaceAt(x, z) === null || this.o.water.depthAt(x, z) < 0.35) { r.vel.x -= Math.sin(a) * 1.6 * dt; r.vel.z -= Math.cos(a) * 1.6 * dt; }
      }
      // a ship alongside: ease off its side rather than grind into it
      for (const p of this._obs) {
        const dx = r.pos.x - p.x, dz = r.pos.z - p.z, d = Math.hypot(dx, dz), reach = p.r + r.d.beam;
        if (d < reach && d > 1e-3) { const k = ((reach - d) / reach) * 3 * dt; r.vel.x += (dx / d) * k; r.vel.z += (dz / d) * k; }
      }
    }
  }
  /** Move her along her way (glancing off banks), set her on the water; returns where the rower's feet go. */
  private settleMove(r: Raft, dt: number) {
    const next = r.pos.clone().addScaledVector(r.vel, dt);
    const now = this.bad(r, r.pos, r.yaw);
    // a raft already wedged (turned against a bank) may move anywhere that frees it a little
    if (this.ok(r, next, r.yaw) || (now > 0 && this.bad(r, next, r.yaw) < now)) r.pos.copy(next);
    else {
      // glance along the bank: keep whichever axis is free, lose most of the way
      const nx = r.pos.clone(); nx.x = next.x; const nz = r.pos.clone(); nz.z = next.z;
      if (this.ok(r, nx, r.yaw)) { r.pos.copy(nx); r.vel.z *= -0.2; }
      else if (this.ok(r, nz, r.yaw)) { r.pos.copy(nz); r.vel.x *= -0.2; }
      else r.vel.multiplyScalar(-0.25);
    }
    this.place(r, this.t, dt);
    if (r.kind === 'raft') return new THREE.Vector3(r.pos.x, r.group.position.y + r.d.deck + 0.02, r.pos.z);
    // the rower stands at the stern by the ro
    r.group.updateMatrixWorld(true);
    const st = hullStation(TENMA, 0.14);
    return new THREE.Vector3(0.1, st.sheer - 0.5, st.z).applyMatrix4(r.group.matrixWorld);
  }
  private move(r: Raft, dt: number) { this.fendOff(r, dt); return this.settleMove(r, dt); }

  /** The boat at the oar: `row` (input y) forward / astern, `steer` (input x) turns her; `hard` the sprint. */
  private pilot(r: Raft, hard: boolean, dt: number) {
    const inp = this.rider!.input, row = THREE.MathUtils.clamp(inp.y, -1, 1), steer = THREE.MathUtils.clamp(inp.x, -1, 1);
    const sp = Math.hypot(r.vel.x, r.vel.z);
    r.pull += ((Math.abs(row) > 0.1 ? (hard ? 1 : 0.65) : Math.abs(steer) > 0.1 ? 0.4 : 0) - r.pull) * Math.min(1, dt * 5);
    // turning: the ro sculls her round even from a standstill, quicker with way on
    const y0 = r.yaw, b0 = this.bad(r, r.pos, y0);
    r.yaw -= steer * r.d.turn * (0.55 + 0.6 * Math.min(1, sp / 2)) * dt;
    if (this.bad(r, r.pos, r.yaw) > b0) r.yaw = y0;
    const f = new THREE.Vector3(Math.sin(r.yaw), 0, Math.cos(r.yaw));
    const tgt = row > 0.1 ? row * (hard ? r.d.fast : r.d.slow * 1.25) : row < -0.1 ? row * r.d.slow * 0.6 : 0;
    const along = r.vel.dot(f), side = r.vel.clone().addScaledVector(f, -along);
    const nAlong = along + (tgt - along) * (1 - Math.exp(-dt * (Math.abs(row) > 0.1 ? 1.6 : 0.4)));
    r.vel.copy(f.multiplyScalar(nAlong)).addScaledVector(side, Math.exp(-dt * 2.5));
    this.rider!.carrierYaw = r.yaw;
    return this.move(r, dt);
  }

  /** Somewhere to step ashore from the ridden raft (a bank, a landing stage, the beach), or null. */
  landing(): THREE.Vector3 | null {
    const r = this.list[this.riding], w = this.o.world();
    if (!r || !w) return null;
    const s = r.pos.y;
    let best: THREE.Vector3 | null = null, bd = Infinity;
    const ds = r.kind === 'raft' ? [1.4, 1.9, 2.5] : [1.6, 2.2, 2.9, 3.8];
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      for (const d of ds) {
        const x = r.pos.x + Math.sin(a) * d, z = r.pos.z + Math.cos(a) * d;
        if (this.o.water.surfaceAt(x, z) !== null && this.o.water.depthAt(x, z) > 0.5) continue;
        const g = w.groundAt(x, z, s + 2.4, 3.6);
        if (g === null || g < s - 0.5 || g > s + 2.1) continue;
        const res = w.resolve(new THREE.Vector3(x, g + 0.02, z), 0.32, 1.8);
        if (Math.abs(res.pos.x - x) + Math.abs(res.pos.z - z) > 0.2) continue;
        if (d < bd) { bd = d; best = new THREE.Vector3(x, g, z); }
      }
    }
    return best;
  }

  update(dt: number) {
    this.t += dt;
    this._obs = this.obstacles?.() ?? [];
    this.list.forEach((r, i) => {
      if (i === this.riding) return;
      // an empty raft drifts to a stop where it was left
      r.vel.multiplyScalar(Math.exp(-dt * 0.8));
      const next = r.pos.clone().addScaledVector(r.vel, dt);
      if (this.ok(r, next, r.yaw)) r.pos.copy(next); else r.vel.set(0, 0, 0);
      this.place(r, this.t, dt);
    });
  }
  /** Bring a boat alongside a point and hold it there (tied off to a ship while its crew fights aboard). */
  moor(i: number, p: THREE.Vector3, yaw: number) { const r = this.list[i]; if (!r) return; r.pos.x = p.x; r.pos.z = p.z; r.yaw = yaw; r.vel.set(0, 0, 0); }
}
