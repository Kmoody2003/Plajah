// Chapter I's opening at sea (Kenne's design): Haru, Chen and Roland put out from the harbour in a small boat (the
// tenma, raft.ts) into a fog bank. Three wakō ships are feeling their way in. Find each in the mist, come alongside,
// board, cut down her crew, fire her and get back in the boat before she goes down. The mist lies thick on the
// water and only thins as they row back toward the shore; then they land at the quay and fight the raiders on the
// dock, burn the ship the raiders have already moored at the west pier, and take the forest road.
//
// A side task runs alongside: fishing boats the raiders have taken with their crews aboard (two out in the fog,
// one tied up by the beach) — board them or fight on the dock, kill the captors, cut the fishermen free; freed
// boats scull themselves home.
//
// Everything here is built from reusable parts: ships.ts (Ship), raft.ts (the tenma), core/ocean.ts, core/wake.ts,
// core/buoyancy.ts, core/collision.ts (Mover) and look.ts (SEA_MIST). This file is only the mission.
import * as THREE from 'three/webgpu';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { Ship } from './ships';
import { mistTransmit } from './look';
import { loadGLB } from './core/character';
import { COAST_DZ } from './river';
import type { Chapter1World } from './chapter1';
import type { CollisionWorld } from './core/collision';
import type { Rafts } from './raft';
import type { Mob } from './core/mobs';
import type { PlayerController } from './core/player';

export interface NavalCtx {
  scene: THREE.Scene;
  camera: THREE.Camera;
  world: Chapter1World;
  collision: CollisionWorld;
  rafts: Rafts;
  player: PlayerController;
  allies: Mob[];
  /** Raise a raider at a point (its height comes from world.heightAt, decks included). */
  spawn(name: string, at: THREE.Vector3, o?: { hp?: number; dm?: number; aggro?: number; boss?: boolean }): Mob;
  say(id: string): void;
  card(title: string, sub: string): void;
  sfx(name: string, gain?: number): void;
  heal(frac: number): void;
  /** The haze and the sky (look.ts) when the photographed sky is up; else null (the plain fog fallback). */
  look: { setMist(k: number): void } | null;
  /** Ashore: the dock fight begins (main.ts startSection(0)). */
  onLanded(): void;
  /** The wave line on the HUD. */
  hud(text: string): void;
  audio?: { actx: AudioContext; out: AudioNode };
}

type Phase = 'idle' | 'sea' | 'return' | 'shore';
interface Raider { ship: Ship; crew: Mob[]; spawned: boolean; sighted: boolean; crewSize: number; captain: boolean; course: THREE.Vector3 }
interface Hostage { ship: Ship; captors: Mob[]; spawned: boolean; freed: boolean; dock: boolean; fisher: THREE.Object3D | null; home: THREE.Vector3; at: THREE.Vector3 }

/** Where the mission's ships lie (z before COAST_DZ): the three raiders (start, where they heave to, crew, captain),
 *  the moored port ship, the fishermen's boats (x, z, yaw, at the dock). places.ts puts them on the map. */
export const NAVAL_SPOTS = {
  raiders: [
    [-104, -325, -86, -185, 6, false],
    [-12, -365, -22, -205, 6, false],
    [26, -440, 8, -232, 7, true],
  ] as [number, number, number, number, number, boolean][],
  port: { x: -46.6, z: -92 },
  hostages: [[-128, -178, 0.9, false], [34, -166, -0.6, false], [-6.5, -85, Math.PI / 2, true]] as [number, number, number, boolean][],
};

const SHORE_Z = -88 + COAST_DZ;   // the quay's front is at -71; beyond -88 the boat is out among the pier heads

export class Naval {
  phase: Phase = 'idle';
  readonly raiders: Raider[] = [];
  readonly hostages: Hostage[] = [];
  readonly port: Ship;
  portCrew: Mob[] = [];
  portSpawned = false;
  /** The ship (or boat) Haru stands on now. */
  aboard: Ship | null = null;
  /** The tenma's index in rafts. */
  readonly boat: number;
  mist = 1;
  private t = 0;
  private told = new Set<string>();
  private fogFar0 = 620;
  private boatTied: Ship | null = null;
  private _v = new THREE.Vector3(); private _w = new THREE.Vector3();
  private sea: { wash: GainNode; bellT: number } | null = null;

  constructor(private c: NavalCtx) {
    const { world } = c, ocean = world.ocean, wake = world.wake;
    this.boat = c.rafts.list.findIndex((r) => r.kind === 'tenma');
    // the three ships, coming in out of the south in a loose line; they heave to off the harbour mouth to wait for
    // the fog to lift (none of them reaches the shore: the player can't lose them, only find them)
    const L = NAVAL_SPOTS.raiders;   // start x, z, then where they wait x, z, crew, captain
    for (const [x, z, wx, wz, n, cap] of L) {
      const ship = new Ship({ kind: 'wako', at: new THREE.Vector3(x, 0, z + COAST_DZ), yaw: Math.atan2(wx - x, wz - z), ocean, wake, name: cap ? 'The captain’s ship' : 'Wakō ship' });
      const course = new THREE.Vector3(wx, 0, wz + COAST_DZ);
      ship.course = course; ship.targetSpeed = 1.15;
      c.scene.add(ship.group); c.collision.addMover(ship.mover); world.decks.push((px, pz) => ship.deckAt(px, pz));
      this.raiders.push({ ship, crew: [], spawned: false, sighted: false, crewSize: n, captain: cap, course });
    }
    // the ship already in: moored at the west pier with a gangplank to it, bow to the sea
    this.port = new Ship({ kind: 'wako', at: new THREE.Vector3(NAVAL_SPOTS.port.x, 0, NAVAL_SPOTS.port.z + COAST_DZ), yaw: Math.PI, ocean, wake, name: 'The moored ship', gangplank: { side: -1, z: 1.0, len: 2.6, drop: 0.32 } });
    this.port.state = 'moored';
    c.scene.add(this.port.group); c.collision.addMover(this.port.mover); world.decks.push((px, pz) => this.port.deckAt(px, pz));
    // the fishermen's boats the raiders hold: two anchored out in the fog, one tied up off the beach by the quay
    const HB = NAVAL_SPOTS.hostages;
    for (const [x, z, yaw, dock] of HB) {
      const ship = new Ship({ kind: 'kobune', at: new THREE.Vector3(x, 0, z + COAST_DZ), yaw, ocean, wake, name: 'Fishing boat' });
      ship.state = dock ? 'moored' : 'heave';
      c.scene.add(ship.group); c.collision.addMover(ship.mover); world.decks.push((px, pz) => ship.deckAt(px, pz));
      const h: Hostage = { ship, captors: [], spawned: false, freed: false, dock, fisher: null, home: new THREE.Vector3(dock ? -6.5 : x * 0.2 - 4, 0, -96 + COAST_DZ + (x < 0 ? -4 : 4)), at: ship.pos.clone() };
      this.hostages.push(h);
      void this.fisherman(h);
    }
    // the boats steer round the ships
    c.rafts.obstacles = () => [...this.raiders.flatMap((r) => r.ship.circles()), ...this.port.circles(), ...this.hostages.flatMap((h) => h.ship.circles())];
    c.rafts.sea = world.ocean; c.rafts.seaZ = -70 + COAST_DZ; c.rafts.wake = world.wake;
    c.rafts.onStroke = (_r, k) => this.stroke(k);
    // the fires out at sea glow dully through the mist, sharpening as you close
    world.fireSeen = (p) => 0.12 + 0.88 * mistTransmit(c.camera.position, p, this.mist);
    if (c.scene.fog instanceof THREE.Fog) this.fogFar0 = c.scene.fog.far;
  }

  private async fisherman(h: Hostage) {
    try {
      const f = await loadGLB('/games/era-clash/3d/assets/characters/fisherman.glb');
      const node = cloneSkinned(f.scene);
      const box = new THREE.Box3().setFromObject(f.scene); node.scale.setScalar(1.62 / Math.max(0.3, box.max.y - box.min.y));
      node.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.frustumCulled = false; } });
      // bound to the mast: he stands with his back to it, a turn of rope round him
      const sp = h.ship.mastFoot;
      node.position.set(sp.x, sp.y, sp.z - 0.25); node.rotation.y = Math.PI;
      const rope = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.03, 5, 14).rotateX(Math.PI / 2), new THREE.MeshStandardNodeMaterial({ color: 0x8a7552, roughness: 1 }));
      rope.position.set(sp.x, sp.y + 1.0, sp.z - 0.2); rope.name = 'rope';
      h.ship.group.add(node, rope);
      const mixer = new THREE.AnimationMixer(node); const idle = f.animations.find((a) => a.name === 'idle'); if (idle) mixer.clipAction(idle).play();
      node.userData.mixer = mixer;
      h.fisher = node;
    } catch (e) { console.warn('[eraclash3d] fisherman', e); }
  }

  // ── The start: the trio in the boat off the pier heads, the fog on the water ─────────────────────────────
  begin() {
    if (this.boat < 0) return;
    this.phase = 'sea';
    const { rafts, player } = this.c;
    rafts.riding = this.boat; player.carrier = (want, dt) => rafts.drive(want, dt);
    const r = rafts.list[this.boat];
    player.teleport(rafts.drive(new THREE.Vector3(), 0), r.yaw);
    player.camYaw = r.yaw + Math.PI;
    this.seatAllies();
    this.c.hud('THE BAY · THREE SHIPS IN THE FOG');
    window.setTimeout(() => { this.c.say('n-sea-open'); this.c.say('h-sea-open'); }, 3000);
  }

  private seatAllies() {
    const seats = this.c.rafts.seats(this.boat);
    this.c.allies.forEach((a, i) => { a.scripted = true; a.pose('idle'); const s = seats[i % seats.length]; if (s) a.object.position.copy(s); });
  }
  private unseat(at: THREE.Vector3, spots?: THREE.Vector3[]) {
    this.c.allies.forEach((a, i) => {
      a.scripted = false;
      const p = spots?.[i] ?? at.clone().add(new THREE.Vector3(i ? 1.4 : -1.4, 0, -1.2));
      a.object.position.copy(p);
      (a as unknown as { home?: THREE.Vector3 }).home?.copy(p);
    });
  }
  private get seated() { return this.c.allies.some((a) => a.scripted); }

  /** What G does here (and the hint shown for it), or null. */
  /** What G does here now (interact.ts offers it). */
  action(): { label: string; act: () => void } | null {
    const { rafts, player } = this.c, p = player.object.position;
    const riding = rafts.riding === this.boat;
    // in the boat, alongside a ship or a held fishing boat: board her
    if (riding) {
      const bp = rafts.list[this.boat].pos;
      for (const r of this.raiders) if (r.ship.state !== 'sunk' && r.ship.state !== 'sinking' && r.ship.sideDistance(bp) < 3.4)
        return { label: r.ship.state === 'burning' ? 'She is burning — row clear' : 'Board her', act: () => { if (r.ship.state !== 'burning') this.board(r.ship, true); } };
      for (const h of this.hostages) if (!h.dock && h.ship.state !== 'sunk' && h.ship.sideDistance(bp) < 2.6)
        return { label: h.freed ? 'Their boat is free' : 'Board the fishing boat', act: () => { if (!h.freed) this.board(h.ship, false); } };
      return null;
    }
    if (this.aboard) {
      const s = this.aboard;
      const raider = this.raiders.find((r) => r.ship === s), hostage = this.hostages.find((h) => h.ship === s);
      // fire her (a wakō ship with her crew down)
      if (raider && s.state !== 'burning' && s.state !== 'sinking' && raider.spawned && raider.crew.every((m) => !m.alive)
        && p.distanceTo(s.world(s.mastFoot, this._v)) < 3.2) return { label: 'Set her alight', act: () => this.ignite(raider) };
      // cut the fisherman free
      if (hostage && !hostage.freed && hostage.captors.every((m) => !m.alive) && p.distanceTo(s.world(s.mastFoot, this._v)) < 2.8) return { label: 'Cut the fisherman free', act: () => this.free(hostage) };
      // back down into the boat
      const bp = rafts.list[this.boat]?.pos;
      if (bp && Math.hypot(bp.x - p.x, bp.z - p.z) < 5.5) return { label: s.state === 'burning' ? 'Back to the boat — she’s going up!' : 'Down into the boat', act: () => this.toBoat() };
    }
    // the moored ship at the west pier: fire her once her guards are down (from her deck)
    if (this.phase === 'shore' && this.port.state === 'moored' && this.portSpawned && this.portCrew.every((m) => !m.alive)
      && p.distanceTo(this.port.world(this.port.mastFoot, this._v)) < 3.2) return { label: 'Set her alight', act: () => this.ignitePort() };
    // the boat by the beach: cut its fisherman free from the beach or the quay
    const dockH = this.hostages.find((h) => h.dock);
    if (dockH && !dockH.freed && this.phase === 'shore' && dockH.spawned && dockH.captors.every((m) => !m.alive)
      && p.distanceTo(dockH.ship.world(dockH.ship.mastFoot, this._v)) < 3.6) return { label: 'Cut the fisherman free', act: () => this.free(dockH) };
    return null;
  }
  /** G: returns true if it did something here. */
  interact() { const a = this.action(); if (!a) return false; a.act(); return true; }
  /** The hint for G here. */
  prompt() { const a = this.action(); return a ? `[G] ${a.label}` : null; }

  private board(ship: Ship, withCompany: boolean) {
    const { rafts, player } = this.c;
    const bp = rafts.list[this.boat].pos.clone();
    rafts.riding = -1; player.carrier = null;
    this.boatTied = ship;
    const at = ship.railPoint(bp);
    player.teleport(at, Math.atan2(ship.pos.x - bp.x, ship.pos.z - bp.z));
    if (withCompany) {
      const f = new THREE.Vector3(Math.sin(ship.yaw), 0, Math.cos(ship.yaw));
      this.unseat(at, [at.clone().addScaledVector(f, 1.6), at.clone().addScaledVector(f, -1.6)].map((q) => { q.y = this.c.world.heightAt(q.x, q.z) + 0.02; return q; }));
    }
    this.c.sfx('jump', 0.8); this.c.say('h-board');
    this.c.world.wake.splash(bp, 6, 1.6, 1, 0.4);
  }
  private toBoat() {
    const { rafts, player } = this.c;
    this.boatTied = null;
    rafts.riding = this.boat; player.carrier = (want, dt) => rafts.drive(want, dt);
    player.teleport(rafts.drive(new THREE.Vector3(), 0), rafts.list[this.boat].yaw);
    this.seatAllies();
    this.c.sfx('land', 0.7);
  }
  private ignite(r: Raider) {
    const w = this.c.world;
    r.ship.ignite(() => w.addFire(r.captain ? 1.35 : 1.15));
    this.c.sfx('thunder', 0.5); this.c.say('h-fire');
    const burnt = this.raiders.filter((x) => x.ship.burn > 0 || x.ship.state === 'burning' || x.ship.state === 'sinking' || x.ship.state === 'sunk').length;
    window.setTimeout(() => this.c.say(burnt >= 3 ? 'n-ships-done' : burnt === 2 ? 'n-ship-burn-2' : 'n-ship-burn-1'), 1800);
    this.c.card(r.ship.name, burnt >= 3 ? 'All three burn. Back to the boat, and row for the harbour.' : `${burnt} of 3 burning — back to the boat`);
    this.c.heal(0.25);
  }
  private ignitePort() {
    const w = this.c.world;
    this.port.ignite(() => w.addFire(1.3));
    this.c.sfx('thunder', 0.5); this.c.say('h-fire');
    window.setTimeout(() => this.c.say('n-port-burnt'), 1600);
    this.c.card('The Moored Ship', 'Burning at her mooring. They have no way home.');
  }
  private free(h: Hostage) {
    h.freed = true;
    h.fisher?.parent?.getObjectByName('rope')?.removeFromParent();
    this.c.sfx('splinter', 0.8); this.c.say('h-freed-fisher');
    const n = this.freed;
    this.c.card('A Fishing Boat Freed', n >= this.hostages.length ? 'Every boat is free.' : `${n} of ${this.hostages.length} boats free`);
    if (n >= this.hostages.length) window.setTimeout(() => this.c.say('n-fishers-done'), 1500);
    // the fisherman takes his boat home (once Haru's off her)
    if (!h.dock) window.setTimeout(() => { h.ship.state = 'sail'; h.ship.course = h.home; h.ship.targetSpeed = 0.9; }, 9000);
  }

  // ── Status for the quests (quests.ts) ────────────────────────────────────────────────────────────────
  get burnt() { return this.raiders.filter((r) => r.ship.state === 'burning' || r.ship.state === 'sinking' || r.ship.state === 'sunk').length; }
  get freed() { return this.hostages.filter((h) => h.freed).length; }
  get landed() { return this.phase === 'shore'; }
  /** The fishermen's boats are known of (the narrator has told of them, or Haru has found one). */
  get fishersKnown() { return this.told.has('fishers') || this.phase === 'shore'; }
  get portBurnt() { return this.port.state !== 'moored'; }
  /** The sea step's line and marker. */
  seaObjective(): { text: string; at: THREE.Vector3 | null } {
    const p = this.c.player.object.position;
    if (this.aboard) {
      const r = this.raiders.find((x) => x.ship === this.aboard);
      if (r) {
        const left = r.crew.filter((m) => m.alive).length;
        if (r.ship.state === 'burning') return { text: 'She’s burning: get back down into the boat', at: this.c.rafts.list[this.boat]?.pos ?? null };
        if (left) return { text: `Cut down her crew (${r.crewSize - left}/${r.crewSize})`, at: null };
        return { text: 'Set her alight at the foot of the mast', at: r.ship.world(r.ship.mastFoot, new THREE.Vector3()) };
      }
    }
    const left = this.raiders.filter((r) => r.ship.state === 'sail' || r.ship.state === 'heave');
    if (!left.length) return { text: 'Row for the harbour', at: new THREE.Vector3(-24.5, 1.45, -72 + COAST_DZ) };
    // the nearest ship still afloat; until it's sighted the marker is only a bearing (a lantern glimpsed in the fog)
    let best = left[0]; for (const r of left) if (r.ship.pos.distanceTo(p) < best.ship.pos.distanceTo(p)) best = r;
    const d = best.ship.pos.distanceTo(p);
    return { text: `Find the wakō ships in the fog, board them, burn them (${this.burnt}/3 burning)${d > 60 ? '' : ' — come alongside and board'}`, at: best.ship.pos.clone().setY(best.ship.pos.y + 2) };
  }
  /** The fishermen's step: the nearest held boat. */
  fisherObjective(): THREE.Vector3 | null {
    const p = this.c.player.object.position;
    let best: Hostage | null = null;
    for (const h of this.hostages) if (!h.freed && (!h.dock || this.phase === 'shore') && (!best || h.ship.pos.distanceTo(p) < best.ship.pos.distanceTo(p))) best = h;
    return best ? best.ship.world(best.ship.mastFoot, new THREE.Vector3()) : null;
  }
  portAt() { return this.port.world(this.port.mastFoot, new THREE.Vector3()); }

  // ── Each frame ───────────────────────────────────────────────────────────────────────────────────────
  update(dt: number) {
    const { rafts, player, world } = this.c;
    this.t += dt;
    const p = player.object.position;
    for (const r of this.raiders) r.ship.update(dt);
    this.port.update(dt);
    for (const h of this.hostages) { h.ship.update(dt); (h.fisher?.userData.mixer as THREE.AnimationMixer | undefined)?.update(dt); }
    // everyone standing on a deck rides with the hull (her way through the water, her heave and roll)
    const ships = [...this.raiders.map((r) => r.ship), this.port, ...this.hostages.map((h) => h.ship)];
    // dry holds: the sea cut out inside every hull afloat near the camera (a sinking ship fills, so she's left out)
    const cam = this.c.camera.position;
    world.ocean.setHulls([
      ...ships.filter((s) => s.state !== 'sinking' && s.state !== 'sunk').map((s) => ({ x: s.pos.x, z: s.pos.z, yaw: s.yaw, len: s.hull.len, beam: s.hull.beam, transom: s.hull.transom })),
      ...rafts.list.map((r) => ({ x: r.pos.x, z: r.pos.z, yaw: r.yaw, len: r.d.len, beam: r.d.beam, transom: r.kind === 'raft' ? 1 : 0.6 })),
    ], cam.x, cam.z);
    const ride = (o: THREE.Object3D, turn?: (d: number) => void) => {
      for (const s of ships) { const d = s.carry(o.position); if (d !== null) { if (turn) turn(d); else o.rotation.y += d; return; } }
    };
    for (const r of this.raiders) for (const m of r.crew) if (m.alive) ride(m.object, (d) => { m.yaw += d; });
    for (const m of this.portCrew) if (m.alive) ride(m.object, (d) => { m.yaw += d; });
    for (const h of this.hostages) for (const m of h.captors) if (m.alive) ride(m.object, (d) => { m.yaw += d; });
    for (const a of this.c.allies) if (a.alive && !a.scripted) ride(a.object, (d) => { a.yaw += d; });
    if (rafts.riding < 0) ride(player.object, (d) => { player.yaw += d; player.camYaw += d; });
    // a boat tied off alongside the ship it's boarded rides with her
    if (this.boatTied && rafts.riding !== this.boat) {
      const s = this.boatTied, bp = rafts.list[this.boat].pos;
      const side = Math.sign((bp.x - s.pos.x) * Math.cos(s.yaw) - (bp.z - s.pos.z) * Math.sin(s.yaw)) || 1;
      const lz = THREE.MathUtils.clamp((bp.x - s.pos.x) * Math.sin(s.yaw) + (bp.z - s.pos.z) * Math.cos(s.yaw), -s.hull.len * 0.3, s.hull.len * 0.3);
      const off = s.hull.beam / 2 + 1.25;
      this._w.set(s.pos.x + (side * off) * Math.cos(s.yaw) + lz * Math.sin(s.yaw), 0, s.pos.z - (side * off) * Math.sin(s.yaw) + lz * Math.cos(s.yaw));
      rafts.moor(this.boat, this._w, s.yaw);
    }
    if (this.phase === 'idle') return;
    // the company rides seated in the boat
    if (this.seated) {
      const seats = rafts.seats(this.boat), yaw = rafts.heading(this.boat);
      this.c.allies.forEach((a, i) => { if (!a.scripted) return; const s = seats[i % seats.length]; if (s) { a.object.position.copy(s); a.object.rotation.y = yaw + (i ? 0.3 : -0.2); } });
    }
    // where Haru stands: whichever deck is under his feet (boarded from the boat, climbed out of the sea, or up a gangplank)
    this.aboard = null;
    if (rafts.riding < 0 && !player.swimming) {
      for (const s of [...this.raiders.map((r) => r.ship), ...this.hostages.map((h) => h.ship), this.port]) { if (Math.abs(s.deckAt(p.x, p.z) - p.y) < 0.7) { this.aboard = s; break; } }
    }
    if (rafts.riding === this.boat) this.boatTied = null;

    // the ships at sea: when the boat comes near through the fog, she's sighted: she heaves to and her crew lines the rail
    for (const r of this.raiders) {
      const d = r.ship.pos.distanceTo(p);
      if (!r.sighted && d < 62) {
        r.sighted = true; r.ship.state = r.ship.state === 'sail' ? 'heave' : r.ship.state; r.ship.course = null;
        if (!this.told.has('sighted')) { this.told.add('sighted'); this.c.say('n-ship-sighted'); }
        else if (r.captain) this.c.say('n-captain');
        this.c.card(r.ship.name, 'Come alongside and board her');
      }
      if (r.sighted && !r.spawned && d < 48) {
        r.spawned = true;
        r.ship.update(0);
        for (let k = 0; k < r.crewSize; k++) {
          const at = r.ship.world(r.ship.crewSpots[k % r.ship.crewSpots.length], new THREE.Vector3());
          const cap = r.captain && k === r.crewSize - 1;
          r.crew.push(this.c.spawn(cap ? 'Wakō Sea-Captain' : k % 3 === 2 ? 'Wakō Oarsman' : 'Wakō Raider', at, { hp: cap ? 1.4 : 0.5, dm: cap ? 1 : 0.7, aggro: 1.3, boss: cap }));
        }
      }
      // a raider knocked over the side goes down in his armour
      for (const m of r.crew) this.overboard(m);
      // a sinking ship's debris
      if (r.ship.state === 'sinking' && !r.ship.group.userData.broke) { r.ship.group.userData.broke = true; world.debris.burst(r.ship.pos.clone().setY(world.ocean.level), 16, 1.4, 6, 0.7); }
      if (r.ship.state === 'sunk' && !r.ship.group.userData.gone) { r.ship.group.userData.gone = true; world.debris.burst(r.ship.pos.clone().setY(world.ocean.level), 12, 2.2, 4, 0.4); world.wake.splash(r.ship.pos.clone().setY(world.ocean.level), 40, 5, 4, 1.4); }
    }
    for (const m of this.portCrew) this.overboard(m);
    // the held fishing boats: their captors are aboard when you come near (or on the beach, once you're ashore)
    for (const h of this.hostages) {
      if (h.spawned || h.freed) continue;
      const near = h.dock ? this.phase === 'shore' : h.ship.pos.distanceTo(p) < 44;
      if (!near) continue;
      h.spawned = true;
      if (!this.told.has('fishers')) { this.told.add('fishers'); this.c.say('n-fishers'); }
      if (h.dock) {
        // fighting on the dock: they hold the beach and the quay's end beside the boat
        for (const q of [new THREE.Vector3(-12.5, 1.45, -68 + COAST_DZ), new THREE.Vector3(-6, 0, -79 + COAST_DZ), new THREE.Vector3(-3.5, 0, -77 + COAST_DZ)])
          h.captors.push(this.c.spawn('Wakō Captor', q, { hp: 0.55, dm: 0.7, aggro: 1.5 }));
      } else {
        h.ship.update(0);
        for (let k = 0; k < 2; k++) h.captors.push(this.c.spawn(k ? 'Wakō Boatman' : 'Wakō Captor', h.ship.world(h.ship.crewSpots[k + 1], new THREE.Vector3()), { hp: 0.5, dm: 0.7, aggro: 1.4 }));
      }
    }
    for (const h of this.hostages) for (const m of h.captors) this.overboard(m);

    // a while out on the water, word of the fishing boats the raiders took
    if (this.phase === 'sea' && this.t > 40 && !this.told.has('fishers')) { this.told.add('fishers'); this.c.say('n-fishers'); }
    // the way home: the mist thins toward the shore; once all three burn, the harbour
    if (this.phase === 'sea' && this.burnt >= 3) { this.phase = 'return'; this.c.hud('THE BAY · ROW FOR THE HARBOUR'); }
    if (this.phase === 'return' && p.z > -126 + COAST_DZ && !this.told.has('lift')) { this.told.add('lift'); this.c.say('n-mist-lift'); this.c.say('h-land'); }
    // ashore: the dock fight
    if ((this.phase === 'return' || this.phase === 'sea') && rafts.riding < 0 && !this.aboard && !player.swimming && p.z > SHORE_Z && p.z < -40 + COAST_DZ && p.y > 0.4) {
      if (this.phase === 'return') this.land();
    }
    if (this.phase === 'shore' && !this.portSpawned && p.distanceTo(this.port.pos) < 40) {
      this.portSpawned = true;
      this.port.update(0);
      if (!this.told.has('port')) { this.told.add('port'); }
      for (let k = 0; k < 3; k++) this.portCrew.push(this.c.spawn(k === 2 ? 'Wakō Ship-Guard' : 'Wakō Raider', this.port.world(this.port.crewSpots[k + 1], new THREE.Vector3()), { hp: k === 2 ? 0.8 : 0.55, dm: 0.75, aggro: 1.5 }));
      for (const q of [new THREE.Vector3(-40.5, 1.2, -82 + COAST_DZ), new THREE.Vector3(-41.5, 1.2, -88 + COAST_DZ)]) this.portCrew.push(this.c.spawn('Wakō Ship-Guard', q, { hp: 0.6, dm: 0.75, aggro: 1.6 }));
    }
    // the mist: thick out at sea (its bank stays out there once you're ashore, a wall over the water)
    const target = this.phase === 'shore' ? 0.85 : 1;
    this.mist += (target - this.mist) * Math.min(1, dt * 0.3);
    if (this.c.look) this.c.look.setMist(this.mist);
    else if (this.c.scene.fog instanceof THREE.Fog) {
      const k = THREE.MathUtils.smoothstep(-p.z, 488, 545) * this.mist;
      this.c.scene.fog.far = THREE.MathUtils.lerp(this.fogFar0, 95, k); this.c.scene.fog.near = THREE.MathUtils.lerp(70, 6, k);
    }
    // the swell rises a little out in the fog while the ships are out there
    world.ocean.swellTarget = this.phase === 'shore' ? 0.85 : 1.05;
    this.soundscape(dt, p);
  }

  private land() {
    this.phase = 'shore';
    const p = this.c.player.object.position;
    this.unseat(p);
    this.c.allies.forEach((a, i) => { const q = p.clone().add(new THREE.Vector3(i ? 1.5 : -1.5, 0, 1.2)); q.y = this.c.world.heightAt(q.x, q.z); a.object.position.copy(q); });
    this.c.card('Fisherman’s Harbour', 'The raiders hold the quay');
    this.c.onLanded();
    window.setTimeout(() => this.c.say('n-port-ship'), 9000);
  }

  private overboard(m: Mob) {
    if (!m.alive) return;
    const p = m.object.position, s = this.c.world.water.surfaceAt(p.x, p.z);
    if (s !== null && p.y < s - 0.4) {
      m.damage(99999, p.clone().add(new THREE.Vector3(0, 0, 1)));
      this.c.world.wake.splash(p.clone().setY(s), 22, 3.4, 1.8, 0.6);
      this.c.sfx('bodyfall', 0.6);
    }
  }

  // ── Sound: the wash of the swell under the fog, the ro's stroke, a temple bell tolling somewhere ashore ───
  private soundscape(dt: number, p: THREE.Vector3) {
    const A = this.c.audio; if (!A) return;
    if (!this.sea) {
      const { actx, out } = A;
      const len = actx.sampleRate * 3, buf = actx.createBuffer(1, len, actx.sampleRate), d = buf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b0 = 0.997 * b0 + w * 0.029; b1 = 0.985 * b1 + w * 0.032; b2 = 0.95 * b2 + w * 0.048; d[i] = (b0 + b1 + b2) * 0.6; }
      const src = actx.createBufferSource(); src.buffer = buf; src.loop = true;
      const lp = actx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; lp.Q.value = 0.3;
      const wash = actx.createGain(); wash.gain.value = 0;
      src.connect(lp); lp.connect(wash); wash.connect(out); src.start();
      this.sea = { wash, bellT: 6 };
    }
    const atSea = THREE.MathUtils.smoothstep(-p.z, 470, 520);
    // the swell's rhythm: a slow surge and draw every few seconds
    const surge = 0.55 + 0.45 * Math.sin(this.t * 0.95) * Math.sin(this.t * 0.37 + 1);
    this.sea.wash.gain.setTargetAtTime((0.05 + 0.16 * atSea) * surge, A.actx.currentTime, 0.4);
    this.sea.bellT -= dt;
    if (this.sea.bellT <= 0 && this.phase !== 'shore') { this.sea.bellT = 22 + Math.random() * 10; this.bell(0.05 + 0.05 * atSea); }
  }
  /** A temple bell far off across the water: low inharmonic partials, a long hum. */
  private bell(gain: number) {
    const A = this.c.audio; if (!A) return;
    const { actx, out } = A, t0 = actx.currentTime;
    const g = actx.createGain(); g.gain.value = 0;
    const lp = actx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
    g.connect(lp); lp.connect(out);
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(gain, t0 + 0.04); g.gain.exponentialRampToValueAtTime(0.0005, t0 + 9);
    for (const [r, a] of [[0.5, 1], [1, 0.6], [1.19, 0.35], [1.51, 0.25], [2.0, 0.15], [2.52, 0.08]]) {
      const o = actx.createOscillator(); o.frequency.value = 98 * r * (1 + (Math.random() - 0.5) * 0.004);
      const og = actx.createGain(); og.gain.value = a / 2.4; o.connect(og); og.connect(g); o.start(t0); o.stop(t0 + 9.5);
    }
  }
  private stroke(k: number) {
    const A = this.c.audio; if (!A) return;
    const { actx, out } = A, t0 = actx.currentTime;
    const n = actx.createBufferSource(), len = Math.floor(actx.sampleRate * 0.35), b = actx.createBuffer(1, len, actx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
    n.buffer = b;
    const bp = actx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 700 + Math.random() * 300; bp.Q.value = 0.8;
    const g = actx.createGain(); g.gain.value = 0.05 + 0.05 * k;
    n.connect(bp); bp.connect(g); g.connect(out); n.start(t0);
  }
}
