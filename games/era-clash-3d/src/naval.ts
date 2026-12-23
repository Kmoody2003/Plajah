// Chapter I's clandestine pre-dawn naval raid (Kenne's design):
// Under cover of pre-dawn darkness and thick morning sea mist, Haru, Chen, and Roland row out in a small
// tenma skiff toward three unaware wakō warships waiting off Otsu-no-ura.
//
// Each ship plays out as a distinct stealth-action set-piece:
//  1. Row through the pre-dawn fog while character-building dialogue unfolds (Haru, Roland, Chen — including
//     Chen's silver carp omen swimming beside the hull on the approach to Ship 1).
//  2. Slip silently into the dark water while Chen holds the tenma in the mist for the escape; Haru & Roland
//     swim cleanly up to the dark hull (never walking on air!).
//  3. A unique pre-boarding peek cutscene per ship reveals the oblivious raiders drinking, dicing, or
//     mustering on deck before cutting to Haru below the hull with his short grappling harpoon.
//  4. Aim & throw the tethered grappling harpoon up onto the gunwale rail (reusable core/aimThrow.ts mechanic).
//  5. Haru scales up the rope and vaults onto the wide playable deck (elevated high-angle deck combat camera);
//     moments later Roland climbs over the rail and drops through the open cargo hatch to clear the lower hull
//     while Haru clears the deck raiders.
//  6. Once the deck is clear, an automatic cutscene shows Roland emerging from the smoking hold, Haru torching
//     the ship, and both dashing over the rail to leap overboard and swim back into Chen's waiting boat.
//  7. Between each ship — and on the dawn row home after Ship 3 — dialogue deepens their bond and ends with
//     Chen's history and philosophical question about the divine force that brought them together.
import * as THREE from 'three/webgpu';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { Ship } from './ships';
import { mistTransmit } from './look';
import { loadGLB, type Character } from './core/character';
import { castUrl, borrowIdle, CAST_RIG } from './core/castRig';
import { AimThrow, type AimTarget } from './core/aimThrow';
import { seatedPaddler, makePaddle, type SeatedPaddler, type TalkGesture } from './core/seatedPaddle';
import { COAST_DZ } from './river';
import type { Chapter1World } from './chapter1';
import type { CollisionWorld } from './core/collision';
import type { Rafts } from './raft';
import type { Mob } from './core/mobs';
import type { PlayerController } from './core/player';
import type { Voice } from './voice';

export interface NavalCtx {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  dom: HTMLElement;
  world: Chapter1World;
  collision: CollisionWorld;
  rafts: Rafts;
  player: PlayerController;
  character: () => Character | null;
  allies: Mob[]; // [0] = Chen (monk), [1] = Roland (knight)
  voice: Voice;
  /** Raise a raider at a point (its height comes from world.heightAt, decks included). */
  spawn(name: string, at: THREE.Vector3, o?: { hp?: number; dm?: number; aggro?: number; boss?: boolean }): Mob;
  say(id: string): void;
  card(title: string, sub: string): void;
  sfx(name: string, gain?: number): void;
  spark(at: THREE.Vector3, col: number): void;
  heal(frac: number): void;
  /** The haze and the sky (look.ts) when the photographed sky is up; else null (the plain fog fallback). */
  look: { setMist(k: number): void } | null;
  /** Ashore: the dock fight begins (campaign.ts startSection(0)). */
  onLanded(): void;
  /** The wave line on the HUD. */
  hud(text: string): void;
  audio?: { actx: AudioContext; out: AudioNode };
  /** Background shader warm-up of the whole scene against the real post pass, under the lighting as it is now
   *  (campaign.ts post.warm). The sea changes the light, so the valley's pipelines are built again for it. */
  warm?(): Promise<void>;
}

type Phase = 'idle' | 'sea' | 'return' | 'shore';
type RaidState = 'boat' | 'swim' | 'peek' | 'aim' | 'climb' | 'deckFight' | 'torchEscape';

interface Raider {
  index: number;
  ship: Ship;
  crew: Mob[];
  spawned: boolean;
  sighted: boolean;
  peeked: boolean;
  crewSize: number;
  captain: boolean;
  course: THREE.Vector3;
}
interface Hostage {
  ship: Ship;
  captors: Mob[];
  spawned: boolean;
  freed: boolean;
  dock: boolean;
  fisher: THREE.Object3D | null;
  home: THREE.Vector3;
  at: THREE.Vector3;
}

/** Where the mission's ships lie (z before COAST_DZ): the three raiders (start, where they heave to, crew, captain),
 *  the moored port ship, the fishermen's boats (x, z, yaw, at the dock). places.ts puts them on the map. */
export const NAVAL_SPOTS = {
  raiders: [
    [-98, -315, -86, -195, 5, false],
    [-8, -365, -18, -220, 5, false],
    [34, -435, 16, -245, 6, true],
  ] as [number, number, number, number, number, boolean][],
  port: { x: -48.6, z: -92 },
  hostages: [[-132, -182, 0.9, false], [42, -170, -0.6, false], [-6.5, -85, Math.PI / 2, true]] as [number, number, number, boolean][],
};

/** The voyage talk, leg by leg (Haru, Roland and Chen in the tenma; naval.ts lets the lines out as the boat is rowed). */
const VOYAGE: Record<1 | 2 | 3 | 4, string[]> = {
  1: ['h-voy1-sayo', 'r-voy1-tease', 'h-voy1-oath', 'r-voy1-love', 'c-voy1-fish'],
  2: ['r-voy2-thrill', 'h-voy2-stealth', 'c-voy2-humor'],
  3: ['h-voy3-bond', 'r-voy3-honor', 'c-voy3-tea'],
  4: ['c-voy4-past1', 'c-voy4-past2', 'r-voy4-quiet', 'c-voy4-fate'],
};

/**
 * The talk cutaways, staged line by line from Kenne's Flow boat clips (D:\plajah game assets…\Era Clash Assets 12-17-26):
 *  yaw  camera bearing round the speaker from straight ahead of her (+ toward her left), radians
 *  fov  vertical lens, degrees (the clips' long-lens look; d keeps the head as big in frame as the clip has it)
 *  d    distance from the head, metres; push: how far it creeps in over the line
 *  dy   camera height against the eyes (- below)
 *  fx/fy where the head sits in frame, from the centre (-1..1; fy + above)
 * Bearings keep the camera inside the tenma's 1.9 m beam (a 3/4 the clip shoots from outboard is mirrored inboard), but
 * the high wide fish shot, which rises over the gunwale. Distances stay over 1.6 m: campaign.ts hides allies nearer the camera than that (which also clears the bow-side
 * ally out of the way of a frontal shot). Haru has no speaking clip; his shots borrow the knight's grammar.
 */
interface TalkCut { clip: string; yaw: number; fov: number; d: number; push: number; dy: number; fx: number; fy: number; gesture?: TalkGesture; hand?: 1 | -1 }
const deg = Math.PI / 180;
const TALK_CUTS: Record<string, TalkCut> = {
  'h-voy1-sayo':    { clip: 'Knight_speaking_in_boat_82970844',        yaw: -15 * deg, fov: 24, d: 1.85, push: 0.1,  dy: -0.08, fx: -0.06, fy: 0.55 },
  'h-voy1-oath':    { clip: 'Knight_gripping_sword_in_boat_c9791e87',  yaw: 5 * deg,   fov: 24, d: 1.85, push: 0.15, dy: -0.1,  fx: -0.02, fy: 0.57 },
  'h-voy2-stealth': { clip: 'Knight_sitting_in_boat_7a19fbc6',         yaw: -22 * deg, fov: 24, d: 1.85, push: 0,    dy: -0.06, fx: -0.08, fy: 0.55 },
  'h-voy3-bond':    { clip: 'Knight_speaking_in_boat_82970844',        yaw: -12 * deg, fov: 24, d: 1.85, push: 0.2,  dy: -0.08, fx: -0.04, fy: 0.55 },
  'r-voy1-tease':   { clip: 'Knight_teasing_friend_in_boat_af27e5bf',  yaw: 10 * deg,  fov: 24, d: 1.85, push: 0.12, dy: -0.12, fx: -0.1,  fy: 0.62, gesture: 'laugh' },
  'r-voy1-love':    { clip: 'Knight_apologizing_in_rowing_boat_347289ce', yaw: 0,      fov: 24, d: 1.9,  push: 0.15, dy: -0.1,  fx: 0.04,  fy: 0.55, gesture: 'palm', hand: -1 },
  'r-voy2-thrill':  { clip: 'Knight_boasting_in_wooden_boat_48456533', yaw: -10 * deg, fov: 24, d: 1.9,  push: 0.1,  dy: -0.16, fx: -0.05, fy: 0.5,  gesture: 'laugh' },
  'r-voy3-honor':   { clip: 'Knight_points_in_rowing_boat_f5319e6b',   yaw: 5 * deg,   fov: 24, d: 1.95, push: 0.1,  dy: -0.1,  fx: -0.04, fy: 0.55, gesture: 'point', hand: -1 },
  'r-voy4-quiet':   { clip: 'Knight_sitting_in_boat_7a19fbc6',         yaw: 30 * deg, fov: 24, d: 1.85, push: 0.08, dy: -0.06, fx: -0.08, fy: 0.55, gesture: 'gaze' },
  'c-voy1-fish':    { clip: 'Warrior-monk_pointing_at_water_afc3030f', yaw: -12 * deg, fov: 30, d: 2.1,  push: 0.1,  dy: 0.35,  fx: -0.06, fy: 0.62, gesture: 'pointDown', hand: 1 },
  'c-voy2-humor':   { clip: 'Monk_holding_oar_on_boat_4025bba6',       yaw: 10 * deg,  fov: 24, d: 1.85, push: 0.1,  dy: -0.08, fx: 0.1,   fy: 0.58, gesture: 'raise' },
  'c-voy3-tea':     { clip: 'Warrior_monk_rows_boat_ef961fee',         yaw: 15 * deg,  fov: 24, d: 1.9,  push: 0.1,  dy: -0.1,  fx: 0.12,  fy: 0.55 },
  'c-voy4-past1':   { clip: 'Warrior-monk_sitting_in_boat_aeccce66',   yaw: -30 * deg, fov: 20, d: 1.8,  push: 0.06, dy: -0.04, fx: -0.12, fy: 0.5,  gesture: 'gaze' },
  'c-voy4-past2':   { clip: 'Warrior_monk_speaking_in_boat_5e38c140',  yaw: 0,         fov: 20, d: 1.8,  push: 0.12, dy: -0.05, fx: 0,     fy: 0.55 },
  'c-voy4-fate':    { clip: 'Warrior_monk_sitting_in_boat_d8e8fc3e',   yaw: -10 * deg, fov: 22, d: 1.9,  push: 0.2,  dy: -0.06, fx: 0,     fy: 0.48 },
};
const TALK_DEFAULT: TalkCut = { clip: '', yaw: 0.5, fov: 24, d: 1.85, push: 0.1, dy: -0.08, fx: 0, fy: 0.55 };

const SHORE_Z = -88 + COAST_DZ; // quay front is at -71; beyond -88 the boat is out among the pier heads
const ease = (t: number) => t * t * (3 - 2 * t);

export class Naval {
  phase: Phase = 'idle';
  raidState: RaidState = 'boat';
  readonly raiders: Raider[] = [];
  readonly hostages: Hostage[] = [];
  readonly port: Ship;
  portCrew: Mob[] = [];
  portSpawned = false;
  /** The ship (or boat) Haru stands on now. */
  aboard: Ship | null = null;
  /** The tenma's index in rafts. */
  readonly boat: number;
  /** Reusable aim-and-throw projectile system (harpoon now, bow/arrows later). */
  readonly aim: AimThrow;
  mist = 1.15;

  private t = 0;
  private told = new Set<string>();
  // The voyage talk: lines wait here and come one at a time as the boat is rowed (sitting still, nobody talks)
  private voyQ: string[] = [];
  private voyRowed = 0;
  private voyNeed = 4;
  private voyLast = new THREE.Vector3();
  private voyHave = false;
  // The cutaway to whoever is speaking (camera only: the player keeps rowing)
  private talk: { who: 'h' | 'c' | 'r'; id: string; t: number; yaw?: number; dy?: number } | null = null;
  private talkRay = new THREE.Raycaster();
  /** The leg's lines wait for this: every pipeline a cutaway can show, built under the sea's lighting first. */
  private cutsWarm: Promise<void> | null = null;
  private cutsReady = false;
  private gunwaleY: number | undefined;
  // The allies sat on the thwarts, paddling
  private paddlers = new Map<Mob, SeatedPaddler>();
  private strokePh = 0;
  private strokeAmp = 0;
  private paddleWood = new THREE.MeshStandardNodeMaterial({ color: 0x6b4a2c, roughness: 0.8 });
  /** The two paddles, lying in the boat until Chen and Roland pick them up (built now so the warm-up compiles them). */
  private paddles: THREE.Group[] = [];
  private fogFar0 = 620;
  private boatTied: Ship | null = null;
  private activeRaider: Raider | null = null;
  private holdBoatPos = new THREE.Vector3();
  private holdBoatYaw = 0;
  private holdBoatActive = false;

  // Cutscene timers & endpoints
  private cutT = 0;
  private climbPts: { water: THREE.Vector3; rail: THREE.Vector3; deck: THREE.Vector3; side: number; localZ: number } | null = null;
  private fightClearT = -1;

  // Roland's coordinated below-deck hull raid
  private rolandPhase: 'idle' | 'climbing' | 'toHatch' | 'inHold' | 'emerging' = 'idle';
  private rolandT = 0;
  private hullSparkT = 0;
  private hullMidSpoken = false;

  // Torch & overboard escape state
  private escapeStart = new THREE.Vector3();
  private escapeRail = new THREE.Vector3();
  private escapeSplash = new THREE.Vector3();
  private escapeLit = false;
  private escapeSplashed = false;

  // Swim ripple timer & Roland swim offset
  private rippleT = 0;

  // Chen's silver carp omen swimming beside the tenma during Leg 1 dialogue
  private fishGroup: THREE.Group;
  private fishTail: THREE.Object3D;
  private fishT = -1;

  private _v = new THREE.Vector3();
  private _w = new THREE.Vector3();
  private _c = new THREE.Vector3();
  private _l = new THREE.Vector3();
  private sea: { wash: GainNode; bellT: number; oars?: GainNode; fire?: GainNode } | null = null;
  /** Recorded sounds cut from Kenne's Flow clips (assets/sfx/flow_*.mp3); the synthesized ones stand in until they load. */
  private rec: Record<string, AudioBuffer[]> = {};
  private recLoading = false;
  private loadRec() {
    const A = this.c.audio; if (!A || this.recLoading) return;
    this.recLoading = true;
    const sets: Record<string, string[]> = { bell: ['flow_bell_0', 'flow_bell_1'], grapple: ['flow_grapple_0', 'flow_grapple_1'], oars: ['flow_oars_loop'], fire: ['flow_fire_loop'] };
    for (const [k, files] of Object.entries(sets)) {
      void Promise.all(files.map((f) => fetch(`/games/era-clash/3d/assets/sfx/${f}.mp3`).then((r) => r.arrayBuffer()).then((b) => A.actx.decodeAudioData(b)).catch(() => null)))
        .then((bufs) => { const ok = bufs.filter((b): b is AudioBuffer => !!b); if (ok.length) this.rec[k] = ok; });
    }
  }
  private playRec(k: string, gain: number, rate = 1): boolean {
    const A = this.c.audio, takes = this.rec[k]; if (!A || !takes?.length) return false;
    const src = A.actx.createBufferSource(); src.buffer = takes[(Math.random() * takes.length) | 0]; src.playbackRate.value = rate;
    const g = A.actx.createGain(); g.gain.value = gain; src.connect(g); g.connect(A.out); src.start();
    return true;
  }
  private onKey = (e: KeyboardEvent) => {
    if (e.repeat) return;
    if ((this.raidState === 'peek' || this.raidState === 'torchEscape') && (e.code === 'Escape' || e.code === 'Space' || e.code === 'Enter')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (this.raidState === 'peek') this.startHarpoonAim();
      else if (this.raidState === 'torchEscape') this.finishTorchEscape();
    }
  };

  constructor(private c: NavalCtx) {
    const { world } = c, ocean = world.ocean, wake = world.wake;
    this.boat = c.rafts.list.findIndex((r) => r.kind === 'tenma');
    for (let i = 0; i < 2; i++) { const p = makePaddle(this.paddleWood); this.paddles.push(p); this.stowPaddle(p); }
    this.aim = new AimThrow(c.scene, c.dom, (n, g) => c.sfx(n, g));

    // Three wakō warships heaving to in the pre-dawn mist off Otsu-no-ura
    const L = NAVAL_SPOTS.raiders;
    L.forEach(([x, z, wx, wz, n, cap], idx) => {
      const ship = new Ship({
        kind: 'wako',
        at: new THREE.Vector3(x, 0, z + COAST_DZ),
        yaw: Math.atan2(wx - x, wz - z),
        ocean,
        wake,
        name: cap ? 'The Captain’s Flagship' : idx === 0 ? 'Vanguard Wakō Ship' : 'Watch Wakō Ship',
      });
      const course = new THREE.Vector3(wx, 0, wz + COAST_DZ);
      ship.course = course;
      ship.targetSpeed = 1.05;
      c.scene.add(ship.group);
      c.collision.addMover(ship.mover);
      world.decks.push((px, pz) => ship.deckAt(px, pz));
      this.raiders.push({ index: idx, ship, crew: [], spawned: false, sighted: false, peeked: false, crewSize: n, captain: cap, course });
    });

    // Moored ship at the west pier
    this.port = new Ship({
      kind: 'wako',
      at: new THREE.Vector3(NAVAL_SPOTS.port.x, 0, NAVAL_SPOTS.port.z + COAST_DZ),
      yaw: Math.PI,
      ocean,
      wake,
      name: 'The Moored Ship',
      gangplank: { side: -1, z: 1.0, len: 2.8, drop: 0.35 },
    });
    this.port.state = 'moored';
    c.scene.add(this.port.group);
    c.collision.addMover(this.port.mover);
    world.decks.push((px, pz) => this.port.deckAt(px, pz));

    // Held fishing boats (side objective)
    const HB = NAVAL_SPOTS.hostages;
    for (const [x, z, yaw, dock] of HB) {
      const ship = new Ship({ kind: 'kobune', at: new THREE.Vector3(x, 0, z + COAST_DZ), yaw, ocean, wake, name: 'Fishing boat' });
      ship.state = dock ? 'moored' : 'heave';
      c.scene.add(ship.group);
      c.collision.addMover(ship.mover);
      world.decks.push((px, pz) => ship.deckAt(px, pz));
      const h: Hostage = {
        ship, captors: [], spawned: false, freed: false, dock, fisher: null,
        home: new THREE.Vector3(dock ? -6.5 : x * 0.2 - 4, 0, -96 + COAST_DZ + (x < 0 ? -4 : 4)),
        at: ship.pos.clone(),
      };
      this.hostages.push(h);
      void this.fisherman(h);
    }

    // Build Chen's shimmering silver carp (omen swimming beside the tenma during Leg 1 dialogue!)
    this.fishGroup = new THREE.Group();
    const silver = new THREE.MeshStandardNodeMaterial({ color: 0xdce8f4, emissive: new THREE.Color(0x6c92b8), emissiveIntensity: 0.45, roughness: 0.22, metalness: 0.85 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8).scale(0.55, 0.78, 2.3), silver);
    const tailPivot = new THREE.Group();
    tailPivot.position.z = -0.34;
    const tailFin = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.24, 4).rotateX(Math.PI / 2).scale(0.25, 1.1, 1), silver);
    tailFin.position.z = -0.1;
    tailPivot.add(tailFin);
    const dorsal = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.1, 0.22), silver);
    dorsal.position.set(0, 0.12, -0.02);
    this.fishGroup.add(body, tailPivot, dorsal);
    this.fishGroup.visible = false;
    this.fishGroup.userData.warmShow = true;   // hidden until Chen's line: shown to the shader warm-up (core/fastCompile.ts) so it doesn't build mid-cut
    this.fishTail = tailPivot;
    c.scene.add(this.fishGroup);

    // Trigger the silver carp swimming beside the boat right when Chen speaks his omen line!
    const prevLineStart = c.voice.onLineStart;
    c.voice.onLineStart = (id) => {
      prevLineStart?.(id);
      if (id === 'c-voy1-fish' && this.phase === 'sea') this.fishT = 0;
      const m = /^([hcr])-voy/.exec(id);
      if (m && this.raidState === 'boat' && this.c.rafts.riding === this.boat) this.talk = { who: m[1] as 'h' | 'c' | 'r', id, t: 0 };
    };

    c.rafts.obstacles = () => [...this.raiders.flatMap((r) => r.ship.circles()), ...this.port.circles(), ...this.hostages.flatMap((h) => h.ship.circles())];
    c.rafts.sea = world.ocean;
    c.rafts.seaZ = -70 + COAST_DZ;
    c.rafts.wake = world.wake;
    c.rafts.onStroke = (_r, k) => this.stroke(k);
    world.fireSeen = (p) => 0.14 + 0.86 * mistTransmit(c.camera.position, p, this.mist);
    if (c.scene.fog instanceof THREE.Fog) this.fogFar0 = c.scene.fog.far;

    addEventListener('keydown', this.onKey, true);
  }

  /** True when a naval cutscene or harpoon aim session owns the camera & player controls. */
  get busy(): boolean {
    return this.raidState === 'peek' || this.raidState === 'aim' || this.raidState === 'climb' || this.raidState === 'torchEscape';
  }

  /** True when Haru is fighting aboard a wakō warship deck (elevates camera to high tactical angle). */
  get onWarshipDeck(): boolean {
    return this.aboard !== null && this.aboard.kind === 'wako';
  }

  /**
   * Clandestine pre-dawn hour override while at sea: deep pre-dawn twilight (4.92 h) during the raid,
   * warming gradually toward dawn (6.2 h) on the row back to Otsu-no-ura, then handing back to Climate ashore.
   */
  get preDawnHour(): number | null {
    if (this.phase === 'sea') return 4.92;
    if (this.phase === 'return') {
      const z = this.c.player.object.position.z;
      const k = THREE.MathUtils.smoothstep(z, -240 + COAST_DZ, -85 + COAST_DZ);
      return THREE.MathUtils.lerp(4.98, 6.25, k);
    }
    return null;
  }

  private get chen(): Mob | undefined { return this.c.allies[0]; }
  private get roland(): Mob | undefined { return this.c.allies[1]; }

  private async fisherman(h: Hostage) {
    try {
      const f = await loadGLB(castUrl('/games/era-clash/3d/assets/characters/fisherman.glb'));
      const node = cloneSkinned(f.scene);
      const box = new THREE.Box3().setFromObject(f.scene);
      node.scale.setScalar(1.62 / Math.max(0.3, box.max.y - box.min.y));
      node.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.frustumCulled = false; } });
      const sp = h.ship.mastFoot;
      node.position.set(sp.x, sp.y, sp.z - 0.25);
      node.rotation.y = Math.PI;
      const rope = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.03, 5, 14).rotateX(Math.PI / 2), new THREE.MeshStandardNodeMaterial({ color: 0x8a7552, roughness: 1 }));
      rope.position.set(sp.x, sp.y + 1.0, sp.z - 0.2);
      rope.name = 'rope';
      h.ship.group.add(node, rope);
      const mixer = new THREE.AnimationMixer(node);
      const idle = f.animations.find((a) => a.name === 'idle') ?? (CAST_RIG ? await borrowIdle(node, '/games/era-clash/3d/assets/characters/fisherman.glb') : undefined);
      if (idle) mixer.clipAction(idle).play();
      node.userData.mixer = mixer;
      h.fisher = node;
    } catch (e) { console.warn('[eraclash3d] fisherman', e); }
  }

  // ── The start: pre-dawn mist on the water, trio in the tenma boat ──────────────────────────────────────
  begin() {
    if (this.boat < 0) return;
    this.phase = 'sea';
    this.raidState = 'boat';
    const { rafts, player } = this.c;
    rafts.riding = this.boat;
    player.carrier = (want, dt) => rafts.drive(want, dt);
    const r = rafts.list[this.boat];
    player.teleport(rafts.drive(new THREE.Vector3(), 0), r.yaw);
    player.camYaw = r.yaw + Math.PI;
    this.seatAllies();
    this.c.hud('PRE-DAWN BAY · THREE WAKŌ SHIPS IN THE FOG');
    // Opening brief + Leg 1 character-building voyage dialogue as the player rows into the fog
    window.setTimeout(() => {
      if (this.phase !== 'sea') return;
      this.c.say('n-sea-open');
      this.c.say('h-sea-open');
      this.queueVoyageLeg(1);
      // fetch and decode every voyage clip now, so no line (and its cutaway) waits on a download mid-row
      const ids = Object.values(VOYAGE).flat();
      this.c.voice.preload(ids);   // their word timings (the subtitles)
      for (const id of ids) void this.c.voice.clipSec(id);
    }, 2400);
  }

  private queueVoyageLeg(leg: 1 | 2 | 3 | 4) {
    const key = `voy${leg}`;
    if (this.told.has(key)) return;
    this.told.add(key);
    const seq = VOYAGE;
    // held, and let out one at a time as the boat is rowed (update → rowTalk)
    this.voyQ.push(...seq[leg]);
    // build every pipeline the cutaways can show (the valley behind the boat included) under the light as it is now,
    // in the background, before the leg's first line can cut to anyone
    if (this.c.warm) {
      this.cutsReady = false;
      // (never more than 12 s: a warm-up that stalls must not keep the talk from coming)
      const w = this.cutsWarm = Promise.race([this.c.warm().catch(() => {}), new Promise<void>((r) => window.setTimeout(r, 12000))])
        .then(() => { if (this.cutsWarm === w) this.cutsReady = true; });
    } else this.cutsReady = true;
  }

  /** The voyage talk: the next line once the boat has been rowed far enough since the last one ended. */
  private rowTalk() {
    const { rafts, voice } = this.c;
    const r = rafts.list[this.boat];
    const rowing = this.raidState === 'boat' && rafts.riding === this.boat && !!r;
    if (!rowing) { this.voyHave = false; return; }
    if (this.voyHave) this.voyRowed += Math.hypot(r.pos.x - this.voyLast.x, r.pos.z - this.voyLast.z);
    this.voyLast.copy(r.pos); this.voyHave = true;
    if (voice.speaking) { this.voyRowed = 0; return; }   // the distance counts from the end of the last line
    if (this.voyQ.length && this.voyRowed >= this.voyNeed && this.cutsReady) {
      this.c.say(this.voyQ.shift()!);
      this.voyRowed = 0; this.voyNeed = 7;
    }
  }

  /**
   * The cutaway: while a voyage line plays, the camera cuts to its speaker (a close side-front shot at head height,
   * easing in a little), then cuts back when the line ends. Camera only: steering and rowing stay live.
   * Call after the player's camera has been placed for the frame.
   */
  talkCam(camera: THREE.PerspectiveCamera, dt: number) {
    const tk = this.talk;
    if (!tk) return;
    const { rafts, voice, player } = this.c;
    if (!voice.speaking || this.raidState !== 'boat' || rafts.riding !== this.boat) { this.talk = null; return; }
    const who = tk.who === 'h' ? player.object : tk.who === 'c' ? this.chen?.object : this.roland?.object;
    if (!who || !who.visible && tk.who !== 'h') { this.talk = null; return; }
    tk.t += dt;
    const cut = TALK_CUTS[tk.id] ?? TALK_DEFAULT;
    const head = this.headOf(who).add(new THREE.Vector3(0, 0.09, 0));   // the face, not the skull's pivot at the nape
    const q = who.getWorldQuaternion(new THREE.Quaternion());
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q).setY(0).normalize();
    const left = new THREE.Vector3(0, 1, 0).cross(fwd).normalize();
    // a hard cut onto the clip's bearing, height and lens, then its slow creep in. The bearing is chosen once, as the
    // line starts: the clip's, or its mirror (or a little wider) if a ship's hull alongside stands in the way
    const d = cut.d - cut.push * THREE.MathUtils.smoothstep(tk.t, 0, 6);
    if (tk.yaw === undefined) {
      // the clip's bearing first; then its mirror, wider, and raised, until nothing stands between the face and the
      // lens: the tenma's own hull (Chen sits under the bow's raised stem) or a ship alongside
      const hulls = rafts.obstacles?.() ?? [];
      const boat = rafts.list[this.boat]?.group;
      const pos = new THREE.Vector3(), dir = new THREE.Vector3();
      const clear = (yaw: number, dy: number) => {
        pos.copy(head).addScaledVector(fwd, Math.cos(yaw) * cut.d).addScaledVector(left, Math.sin(yaw) * cut.d);
        pos.y += dy;
        const sx = pos.x - head.x, sz = pos.z - head.z, ll = sx * sx + sz * sz;
        const offShips = hulls.every((h) => {
          const k = THREE.MathUtils.clamp(((h.x - head.x) * sx + (h.z - head.z) * sz) / ll, 0, 1);
          return Math.hypot(head.x + sx * k - h.x, head.z + sz * k - h.z) > h.r + 0.2;
        });
        if (!offShips || !boat) return offShips;
        dir.copy(pos).sub(head); const len = dir.length();
        this.talkRay.set(head, dir.normalize()); this.talkRay.far = len;
        const hit = this.talkRay.intersectObject(boat, true).find((x) => (x.object as THREE.Mesh).isMesh && !this.paddles.some((p) => x.object.parent === p));
        return !hit;
      };
      const y = cut.yaw, cands: [number, number][] = [[y, cut.dy], [-y, cut.dy], [y + 0.45, cut.dy], [y - 0.45, cut.dy],
        [y, cut.dy + 0.4], [-y, cut.dy + 0.4], [y + 0.8, cut.dy + 0.4], [y - 0.8, cut.dy + 0.4], [Math.PI * 0.5, 0.5], [-Math.PI * 0.5, 0.5]];
      const pick = cands.find(([a, b]) => clear(a, b)) ?? cands[0];
      tk.yaw = pick[0]; tk.dy = pick[1];
    }
    camera.position.copy(head).addScaledVector(fwd, Math.cos(tk.yaw) * d).addScaledVector(left, Math.sin(tk.yaw) * d);
    camera.position.y += tk.dy ?? cut.dy;
    // keep clear of the hull: inside the beam, or (the wide high shots) over the gunwale
    const rb = rafts.list[this.boat];
    if (rb) {
      const lp = rb.group.worldToLocal(camera.position.clone());
      const gunwale = (this.gunwaleY ??= rafts.seats(this.boat).length ? rb.group.worldToLocal(rafts.seats(this.boat)[0].clone()).y + 0.48 : 0.8);
      if (Math.abs(lp.x) > 0.82 && lp.y < gunwale + 0.3) { lp.y = gunwale + 0.3; camera.position.copy(rb.group.localToWorld(lp)); }
    }
    camera.fov = cut.fov;
    camera.updateProjectionMatrix();
    camera.lookAt(head);
    // then turn off the head so it sits where the clip has it: up (fy) and across (fx)
    const tv = Math.tan(cut.fov * deg / 2);
    camera.rotateY(Math.atan(cut.fx * tv * camera.aspect));
    camera.rotateX(-Math.atan(cut.fy * tv));
  }

  /** The line being cut to and its gesture, for the paddlers (null between lines). */
  private talkGesture(a: Mob): { g: TalkGesture; hand?: 1 | -1 } | null {
    const tk = this.talk;
    if (!tk || (tk.who === 'c' ? this.chen : tk.who === 'r' ? this.roland : null) !== a) return null;
    const cut = TALK_CUTS[tk.id];
    if (cut?.gesture === 'gaze') return { g: 'gaze', hand: (tk.yaw ?? cut.yaw) > 0 ? -1 : 1 };   // she looks off away from the lens
    return cut?.gesture ? { g: cut.gesture, hand: cut.hand } : null;
  }

  private heads = new WeakMap<THREE.Object3D, THREE.Object3D | null>();
  private headOf(o: THREE.Object3D) {
    let h = this.heads.get(o);
    if (h === undefined) {
      h = null;
      o.traverse((b) => { if (!h && (b as THREE.Bone).isBone && /(^|[:|]|mixamorig)Head$/.test(b.name)) h = b; });
      this.heads.set(o, h);
    }
    return h ? h.getWorldPosition(new THREE.Vector3()) : o.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 1.55, 0));
  }

  /** A paddle laid along the tenma's floorboards, one each side of the keel. */
  private stowPaddle(p: THREE.Group) {
    const r = this.c.rafts.list[this.boat];
    if (!r) { this.c.scene.add(p); p.position.set(0, -500, 0); return; }
    const i = this.paddles.indexOf(p);
    r.group.add(p);
    p.position.set(i ? -0.22 : 0.22, 0.12, 0.4); p.rotation.set(Math.PI / 2, 0, 0);
  }

  /** The allies sit and paddle while the boat is rowed (and stand again the moment they leave it). */
  private syncPaddlers(on: boolean) {
    this.c.allies.forEach((a, i) => {
      const has = this.paddlers.get(a);
      if (on && !has && a.scripted && a.object.visible) {
        // Chen on the port thwart paddles to port, Roland to starboard (raft.ts seats: +x then -x)
        const pd = seatedPaddler(a.object, this.c.scene, i % 2 ? -1 : 1, this.paddles[i % 2], (p) => this.stowPaddle(p));
        this.paddlers.set(a, pd);
        a.postPose = () => pd.apply();
      } else if (!on && has) {
        has.dispose(); this.paddlers.delete(a);
        if (a.postPose) a.postPose = null;
      }
    });
  }

  private seatAllies() {
    const seats = this.c.rafts.seats(this.boat);
    this.c.allies.forEach((a, i) => {
      a.scripted = true;
      a.deckClamp = null;
      a.object.visible = true;
      a.object.rotation.x = 0;
      a.pose('idle');
      const s = seats[i % seats.length];
      if (s) a.object.position.copy(s);
    });
  }

  private unseat(at: THREE.Vector3, spots?: THREE.Vector3[]) {
    this.c.allies.forEach((a, i) => {
      a.scripted = false;
      a.deckClamp = null;
      a.object.visible = true;
      a.object.rotation.x = 0;
      const p = spots?.[i] ?? at.clone().add(new THREE.Vector3(i ? 1.4 : -1.4, 0, -1.2));
      a.object.position.copy(p);
      (a as unknown as { home?: THREE.Vector3 }).home?.copy(p);
    });
  }

  private resetHeroRigTransform() {
    const ch = this.c.character();
    if (!ch) return;
    ch.root.position.set(0, 0, 0);
    ch.root.rotation.set(0, 0, 0);
    ch.root.scale.set(1, 1, 1);
  }

  private nearestUnburntRaider(from: THREE.Vector3): Raider | null {
    let best: Raider | null = null;
    let bd = Infinity;
    for (const r of this.raiders) {
      if (r.ship.state === 'burning' || r.ship.state === 'sinking' || r.ship.state === 'sunk') continue;
      const d = r.ship.sideDistance(from);
      if (d < bd) { bd = d; best = r; }
    }
    return best;
  }

  /** What G / RB offers right now (core/interact.ts). */
  action(): { label: string; act: () => void } | null {
    if (this.busy) return null;
    const { rafts, player } = this.c, p = player.object.position;
    const riding = rafts.riding === this.boat;

    if (riding && this.raidState === 'boat') {
      const bp = rafts.list[this.boat].pos;
      // Clandestine swim drop-off: close enough in the mist to swim in silently while Chen holds the skiff!
      const nearR = this.nearestUnburntRaider(bp);
      if (nearR && nearR.ship.sideDistance(bp) < 36) {
        return {
          label: `Slip into the water — swim to ${nearR.ship.name}`,
          act: () => this.beginSwimApproach(nearR),
        };
      }
      // Fishing boat rescue
      for (const h of this.hostages) {
        if (!h.dock && h.ship.state !== 'sunk' && h.ship.sideDistance(bp) < 4.5) {
          return {
            label: h.freed ? 'Their boat is free' : 'Board the fishing boat',
            act: () => { if (!h.freed) this.boardHostageBoat(h); },
          };
        }
      }
      return null;
    }

    // Swimming in the dark sea toward the wakō ship: ready harpoon (if near hull) or climb back into Chen's boat
    if (this.raidState === 'swim') {
      const r = this.activeRaider ?? this.nearestUnburntRaider(p);
      if (r && r.ship.sideDistance(p) < 16.5) {
        return {
          label: 'Aim grappling harpoon at the rail',
          act: () => { this.activeRaider = r; this.startHarpoonAim(); },
        };
      }
      const bp = rafts.list[this.boat]?.pos;
      if (bp && Math.hypot(bp.x - p.x, bp.z - p.z) < 6.5) {
        return { label: 'Climb back into Chen’s boat', act: () => this.returnToBoat() };
      }
      return null;
    }

    // On a fishing boat (side task) or burning ship
    if (this.aboard) {
      const s = this.aboard;
      const hostage = this.hostages.find((h) => h.ship === s);
      if (hostage && !hostage.freed && hostage.captors.every((m) => !m.alive) && p.distanceTo(s.world(s.mastFoot, this._v)) < 3.2) {
        return { label: 'Cut the fisherman free', act: () => this.free(hostage) };
      }
      const bp = rafts.list[this.boat]?.pos;
      if (bp && Math.hypot(bp.x - p.x, bp.z - p.z) < 6.5 && this.raidState !== 'deckFight') {
        return { label: 'Down into the boat', act: () => this.returnToBoat() };
      }
    }

    // Shore phase: moored ship at the west pier + beach fisherman
    if (this.phase === 'shore' && this.port.state === 'moored' && this.portSpawned && this.portCrew.every((m) => !m.alive)
      && p.distanceTo(this.port.world(this.port.mastFoot, this._v)) < 4.0) {
      return { label: 'Set her alight', act: () => this.ignitePort() };
    }
    const dockH = this.hostages.find((h) => h.dock);
    if (dockH && !dockH.freed && this.phase === 'shore' && dockH.spawned && dockH.captors.every((m) => !m.alive)
      && p.distanceTo(dockH.ship.world(dockH.ship.mastFoot, this._v)) < 4.0) {
      return { label: 'Cut the fisherman free', act: () => this.free(dockH) };
    }
    return null;
  }

  interact() { const a = this.action(); if (!a) return false; a.act(); return true; }
  prompt() { const a = this.action(); return a ? `[G] ${a.label}` : null; }

  // ── Clandestine Stage 1: Slip into the water while Chen holds the tenma boat ───────────────────────────
  private beginSwimApproach(r: Raider) {
    const { rafts, player, world } = this.c;
    this.ensureCrewSpawned(r);
    this.activeRaider = r;
    this.raidState = 'swim';
    this.boatTied = null;
    const boat = rafts.list[this.boat];
    // Hold the tenma calmly in the fog where Chen watches for the escape
    this.holdBoatPos.copy(boat.pos);
    this.holdBoatYaw = Math.atan2(r.ship.pos.x - boat.pos.x, r.ship.pos.z - boat.pos.z);
    this.holdBoatActive = true;

    rafts.riding = -1;
    player.carrier = null;
    this.resetHeroRigTransform();

    // Place Haru & Roland quietly in the water toward the ship
    const toShip = r.ship.pos.clone().sub(boat.pos).setY(0).normalize();
    const right = new THREE.Vector3(-toShip.z, 0, toShip.x);
    // over the side, clear of the planking (the tenma is held bow-on to the ship, so straight ahead is still
    // under her bow): a little forward of amidships and out past the beam, so the camera behind Haru is over
    // open water too
    const side = boat.d.beam / 2 + 1.7;
    const dropXZ = boat.pos.clone().addScaledVector(right, side).addScaledVector(toShip, 1.2);
    const surf = world.ocean.heightAt(dropXZ.x, dropXZ.z);
    const dropPos = dropXZ.setY(surf - 1.15);
    const yaw = Math.atan2(toShip.x, toShip.z);
    player.teleport(dropPos, yaw);
    player.swimming = true;

    // Chen stays in the tenma at the stern oar
    if (this.chen) {
      this.chen.scripted = true;
      this.chen.deckClamp = null;
      this.chen.object.visible = true;
      this.chen.object.rotation.x = 0;
      this.chen.pose('idle');
    }
    // Roland slips into the water beside Haru
    if (this.roland) {
      this.roland.scripted = true;
      this.roland.deckClamp = null;
      this.roland.object.visible = true;
      this.roland.object.position.copy(dropPos).addScaledVector(right, 1.9).setY(surf - 1.05);
      this.roland.yaw = yaw;
      this.roland.pose('walk');
    }

    world.wake.splash(dropPos.clone().setY(surf), 10, 1.8, 1.0, 0.45);
    this.c.sfx('bodyfall', 0.35);
    if (!this.told.has('swim-in')) {
      this.told.add('swim-in');
      this.c.say('c-hold-boat');
      this.c.say('h-swim-in');
    } else {
      this.c.card(r.ship.name, 'Swim quietly to the dark hull');
    }
    this.c.hud(`SWIM TO ${r.ship.name.toUpperCase()} · CHEN HOLDS THE BOAT`);
  }

  // ── Clandestine Stage 2: Unique Pre-Boarding Peek Cutscene per Ship ────────────────────────────────────
  private startPeekCutscene(r: Raider) {
    this.ensureCrewSpawned(r);
    r.peeked = true;
    this.activeRaider = r;
    this.raidState = 'peek';
    this.cutT = 0;
    this.c.player.cinematic = true;
    this.c.player.enabled = false;
    document.getElementById('bars')?.classList.add('on');

    const titles = [
      ['Vanguard Deck · Unaware', 'The crew drinks beneath the lanterns, blind to the mist'],
      ['Watch Ship · Unaware', 'Raiders dice over plunder while fog curls over the rail'],
      ['The Captain’s Flagship', 'The Sea-Captain musters his deck guard before dawn'],
    ];
    const [t, sub] = titles[r.index % titles.length];
    this.c.card(t, sub);
  }

  private updatePeekCutscene(dt: number) {
    const r = this.activeRaider;
    if (!r) { this.startHarpoonAim(); return; }
    this.cutT += dt;
    const dur = 4.6;
    const cam = this.c.camera;
    const s = r.ship;
    const p = this.c.player.object.position;
    const surf = this.c.world.ocean.heightAt(p.x, p.z);
    p.y = surf - 1.15;
    this.updateSwimmingRoland(dt, p, Math.atan2(s.pos.x - p.x, s.pos.z - p.z), false);

    if (this.cutT < 3.05) {
      // Unique unaware-deck camera per ship showing the raiders tending to their business!
      const k = ease(this.cutT / 3.05);
      if (r.index === 0) {
        // Ship 1: glide low over the sake barrels & drinking lantern-lit raiders amidships
        s.world(this._v.set(THREE.MathUtils.lerp(-3.2, -1.8, k), 4.1, THREE.MathUtils.lerp(-2.5, 4.5, k)), this._c);
        s.world(this._w.set(1.2, 2.7, 1.5), this._l);
      } else if (r.index === 1) {
        // Ship 2: sweep past the mast & rigging across raiders tending crates and sharpening blades
        s.world(this._v.set(THREE.MathUtils.lerp(3.5, 1.6, k), 4.6, THREE.MathUtils.lerp(8.0, 0.2, k)), this._c);
        s.world(this._w.set(-0.8, 2.7, 3.6), this._l);
      } else {
        // Ship 3: dramatic low crane up the flagship bow toward the Sea-Captain and his armored guard
        s.world(this._v.set(THREE.MathUtils.lerp(-3.4, 2.6, k), THREE.MathUtils.lerp(3.8, 5.2, k), THREE.MathUtils.lerp(9.8, 6.2, k)), this._c);
        s.world(this._w.set(0.2, 3.0, 4.2), this._l);
      }
      cam.position.copy(this._c);
      cam.lookAt(this._l);
      cam.fov = 38;
      cam.updateProjectionMatrix();
    } else {
      // Cut down low to the dark pre-dawn sea below the hull: Haru & Roland treading water, harpoon ready!
      const k = ease((this.cutT - 3.05) / (dur - 3.05));
      const toShip = s.pos.clone().sub(p).setY(0).normalize();
      const side = new THREE.Vector3(-toShip.z, 0, toShip.x);
      this.c.player.yaw = Math.atan2(toShip.x, toShip.z);
      this.c.player.object.rotation.y = this.c.player.yaw;
      this._c.copy(p).addScaledVector(toShip, THREE.MathUtils.lerp(-3.2, -2.4, k)).addScaledVector(side, 1.35).setY(surf + 1.15);
      this._l.copy(p).addScaledVector(toShip, 3.8).setY(surf + 2.3);
      cam.position.copy(this._c);
      cam.lookAt(this._l);
      cam.fov = 36;
      cam.updateProjectionMatrix();
    }

    if (this.cutT >= dur) this.startHarpoonAim();
  }

  // ── Clandestine Stage 3: Aim & Throw Short Grappling Harpoon from the Water ────────────────────────────
  private startHarpoonAim() {
    const r = this.activeRaider;
    if (!r) { this.raidState = 'swim'; return; }
    document.getElementById('bars')?.classList.remove('on');
    this.raidState = 'aim';
    const { player, world } = this.c;
    player.cinematic = true;
    player.enabled = false;

    // Position Haru cleanly at a good throwing distance (~6.5 m off the hull side) so the rail towers above him
    const p = player.object.position;
    const toShip = r.ship.pos.clone().sub(p).setY(0).normalize();
    const dSide = r.ship.sideDistance(p);
    if (dSide > 9.5) {
      p.addScaledVector(toShip, dSide - 7.5);
    } else if (dSide < 3.5) {
      p.addScaledVector(toShip, -(4.5 - dSide));
    }
    const surf = world.ocean.heightAt(p.x, p.z);
    p.y = surf - 1.15;
    const initYaw = Math.atan2(toShip.x, toShip.z);
    player.yaw = initYaw;
    player.object.rotation.y = initYaw;

    // Build live world-space grapple rail targets on the facing side of the ship
    const ship = r.ship;
    const targets = (): AimTarget[] => ship.grappleLocal.map((g) => ({
      id: g.id,
      label: g.label,
      radius: 1.55,
      point: (out: THREE.Vector3) => ship.world(g.local, out),
    }));

    this.c.hud('AIM UP AT THE SHIP RAIL · HOLD & RELEASE TO THROW HARPOON');
    this.aim.begin({
      kind: 'harpoon',
      origin: (out) => out.copy(player.object.position).add(new THREE.Vector3(0, 1.52, 0)),
      camAnchor: (out) => out.copy(player.object.position).add(new THREE.Vector3(0, 1.58, 0)),
      targets,
      initialYaw: initYaw,
      initialPitch: 0.34,
      minSpeed: 13.5,
      maxSpeed: 23.5,
      gravity: 15.5,
      waterY: surf,
      prompt: 'Aim at a golden rail marker (Mouse / Arrows) · Hold & Release Left-Click / Space / G to launch harpoon · Right-Click to swim',
      onYawChange: (y) => { player.yaw = y; player.object.rotation.y = y; },
      onHit: (_target, hitPos) => {
        this.c.spark(hitPos, 0xffd27a);
        if (!this.playRec('grapple', 0.9, 0.95 + Math.random() * 0.1)) this.c.sfx('splinter', 0.5);
        this.startHullClimb(r, hitPos);
      },
      onMiss: (splashPos) => {
        world.wake.splash(splashPos, 10, 2.0, 1.2, 0.4);
        this.c.sfx('bodyfall', 0.3);
      },
      onCancel: () => {
        this.raidState = 'swim';
        player.cinematic = false;
        player.enabled = true;
        this.c.hud(`SWIM TO ${r.ship.name.toUpperCase()} · [G] READY HARPOON`);
      },
    });
  }

  // ── Clandestine Stage 4: Scaling the Ship Hull & Pull-Up Cutscene ──────────────────────────────────────
  private startHullClimb(r: Raider, hitPos: THREE.Vector3) {
    this.activeRaider = r;
    this.raidState = 'climb';
    this.cutT = 0;
    this.climbPts = r.ship.climbPoints(hitPos);
    this.c.player.cinematic = true;
    this.c.player.enabled = false;
    this.c.player.swimming = false;
    this.resetHeroRigTransform();
    document.getElementById('bars')?.classList.add('on');

    const ch = this.c.character();
    if (ch) {
      // Trigger parkour climb/pullup clip if streamed in Stage 2; procedural climb pitch supplements cleanly either way
      ch.act('climb', 1.15);
    }
    this.c.sfx('jump', 0.75);
    this.c.hud(`SCALING ${r.ship.name.toUpperCase()}`);
  }

  private updateHullClimb(dt: number) {
    const r = this.activeRaider, pts = this.climbPts;
    if (!r || !pts) { this.beginDeckFight(); return; }
    this.cutT += dt;
    const dur = 2.35;
    const ship = r.ship;
    // Re-evaluate live world points as the ship heaves gently on the swell
    const u = (pts.localZ + ship.hull.len / 2) / ship.hull.len;
    const st = { hw: ship.hull.beam * 0.47, sheer: ship.hull.depth - ship.hull.draft + 0.5 };
    const waterPt = ship.world(new THREE.Vector3(pts.side * (st.hw + 0.85), -0.75, pts.localZ), new THREE.Vector3());
    const railPt = ship.world(new THREE.Vector3(pts.side * (st.hw * 0.96), st.sheer + 0.35, pts.localZ), new THREE.Vector3());
    const deckPt = ship.world(new THREE.Vector3(pts.side * (st.hw * 0.62), st.sheer - 0.55, pts.localZ), new THREE.Vector3());
    void u;
    const realDeck = ship.deckAt(deckPt.x, deckPt.z);
    if (Number.isFinite(realDeck)) deckPt.y = realDeck + 0.04;

    const p = this.c.player.object.position;
    const ch = this.c.character();
    const inward = deckPt.clone().sub(waterPt).setY(0).normalize();
    const side = new THREE.Vector3(-inward.z, 0, inward.x);
    const faceYaw = Math.atan2(inward.x, inward.z);
    this.c.player.yaw = faceYaw;
    this.c.player.object.rotation.y = faceYaw;

    // Keep grapple rope taut from water line up to the embedded rail hook
    this.aim.setPinnedRope(waterPt.clone().setY(waterPt.y + 0.3), railPt, 0.04);

    if (this.cutT < 1.55) {
      // Climbing hand-over-hand up the dark wet hull planking
      const k = ease(this.cutT / 1.55);
      p.lerpVectors(waterPt, railPt, k);
      p.y -= 0.72 * (1 - k * 0.45);
      if (ch) {
        ch.root.rotation.x = 0.24 + Math.sin(this.cutT * 11) * 0.06;
        ch.root.rotation.z = Math.sin(this.cutT * 9.5) * 0.07;
      }
      if (this.cutT > 1.35 && ch && (!ch.acting || ch.acting.name === 'climb')) {
        ch.act('vault', 1.25);
        this.c.sfx('jump', 0.55);
      }
      // Heroic low-angle camera looking up the hull side as Haru climbs
      this._c.copy(waterPt).addScaledVector(inward, -4.4).addScaledVector(side, 2.3).setY(waterPt.y + 1.5 + k * 2.2);
      this._l.copy(p).add(new THREE.Vector3(0, 1.15, 0));
    } else {
      // Vaulting over the wooden gunwale onto the deck!
      const k = ease((this.cutT - 1.55) / (dur - 1.55));
      p.lerpVectors(railPt, deckPt, k);
      p.y += Math.sin(k * Math.PI) * 0.85;
      if (ch) {
        ch.root.rotation.x = (1 - k) * 0.28;
        ch.root.rotation.z = 0;
      }
      // Camera rises seamlessly up into the elevated tactical deck combat angle!
      this._c.copy(deckPt).addScaledVector(inward, -6.2).addScaledVector(side, 1.8 * (1 - k)).setY(deckPt.y + 3.6 + k * 1.4);
      this._l.copy(deckPt).addScaledVector(inward, 3.0).setY(deckPt.y + 1.25);
    }

    // Roland follows right behind on the lower hull / water
    if (this.roland) {
      const rk = ease(Math.max(0, (this.cutT - 0.65) / 1.7));
      this.roland.object.visible = true;
      this.roland.object.position.lerpVectors(waterPt.clone().addScaledVector(side, 1.15), railPt.clone().addScaledVector(side, 0.85).setY(railPt.y - 0.8), rk);
      this.roland.yaw = faceYaw;
      this.roland.object.rotation.y = faceYaw;
      this.roland.object.rotation.x = 0.2 * rk;
    }

    const cam = this.c.camera;
    cam.position.copy(this._c);
    cam.lookAt(this._l);
    cam.fov = 44;
    cam.updateProjectionMatrix();

    if (this.cutT >= dur) this.beginDeckFight();
  }

  // ── Clandestine Stage 5: Deck Melee + Roland Vaults Into the Lower Hull ───────────────────────────────
  private beginDeckFight() {
    const r = this.activeRaider;
    document.getElementById('bars')?.classList.remove('on');
    this.aim.setPinnedRope(null, null);
    this.resetHeroRigTransform();

    if (!r) { this.raidState = 'boat'; return; }
    this.raidState = 'deckFight';
    this.fightClearT = -1;
    this.rolandPhase = 'climbing';
    this.rolandT = 0;
    this.hullSparkT = 0;
    this.hullMidSpoken = false;

    const { player } = this.c;
    const deckSpot = this.climbPts ? r.ship.railPoint(this.climbPts.deck) : r.ship.railPoint(player.object.position);
    const inwardYaw = Math.atan2(r.ship.pos.x - deckSpot.x, r.ship.pos.z - deckSpot.z);
    player.cinematic = false;
    player.enabled = true;
    player.swimming = false;
    player.teleport(deckSpot, inwardYaw);
    player.deckCam = 1; // Elevated tactical deck-combat camera!
    this.aboard = r.ship;

    // Wake the startled deck crew (strictly clamped to this wide deck — never walking off into air!)
    for (const m of r.crew) {
      if (!m.alive) continue;
      m.unaware = false;
      m.deckClamp = (pos) => r.ship.clampToDeck(pos);
      (m as unknown as { home?: THREE.Vector3 }).home?.copy(m.object.position);
    }

    this.c.sfx('land', 0.8);
    this.c.say('h-board');
    this.c.card(r.ship.name, 'Clear the deck — Roland takes the lower hold!');
    this.c.hud(`${r.ship.name.toUpperCase()} · CLEAR THE DECK`);
  }

  private updateRolandHullRaid(dt: number, r: Raider) {
    const roland = this.roland;
    if (!roland) return;
    this.rolandT += dt;
    const ship = r.ship;
    const hatchW = ship.world(ship.hatchLocal, new THREE.Vector3());

    if (this.rolandPhase === 'climbing') {
      // Moments after Haru lands, Roland finishes hauling over the rail onto the deck!
      const railPos = this.climbPts ? ship.railPoint(this.climbPts.deck) : ship.world(new THREE.Vector3(2.5, 2.4, 0), new THREE.Vector3());
      const k = Math.min(1, this.rolandT / 1.5);
      roland.scripted = true;
      roland.object.visible = true;
      roland.object.position.copy(railPos).setY(railPos.y - (1 - k) * 1.4);
      roland.yaw = Math.atan2(hatchW.x - railPos.x, hatchW.z - railPos.z);
      roland.object.rotation.y = roland.yaw;
      roland.object.rotation.x = (1 - k) * 0.25;
      if (k >= 1) {
        roland.object.rotation.x = 0;
        roland.pose('run');
        this.rolandPhase = 'toHatch';
        this.rolandT = 0;
        this.c.say('r-hull-charge');
      }
      return;
    }

    if (this.rolandPhase === 'toHatch') {
      // Roland sprints across the deck and dives through the glowing open cargo hatch into the lower hull!
      const p = roland.object.position;
      const toH = hatchW.clone().sub(p).setY(0);
      const d = toH.length();
      if (d > 0.65 && this.rolandT < 3.2) {
        toH.normalize();
        p.addScaledVector(toH, Math.min(d, 5.2 * dt));
        ship.clampToDeck(p, 0.55);
        roland.yaw = Math.atan2(toH.x, toH.z);
        roland.object.rotation.y = roland.yaw;
      } else {
        // Drops down the ladder into the glowing hold!
        this.c.sfx('jump', 0.6);
        this.c.spark(hatchW.clone().setY(hatchW.y + 0.5), 0xffb86a);
        roland.object.visible = false;
        this.rolandPhase = 'inHold';
        this.rolandT = 0;
        this.hullSparkT = 1.4;
      }
      return;
    }

    if (this.rolandPhase === 'inHold') {
      // Muffled combat clashes & sparks rising from the open hatch while Roland clears the raiders inside the hull!
      roland.object.visible = false;
      roland.object.position.copy(hatchW).setY(hatchW.y - 2.0);
      this.hullSparkT -= dt;
      if (this.hullSparkT <= 0) {
        this.hullSparkT = 2.2 + Math.random() * 1.4;
        this.c.spark(hatchW.clone().setY(hatchW.y + 0.35), 0xffcf78);
        this.c.sfx(Math.random() < 0.5 ? 'parry' : 'hitHard', 0.42);
      }
      if (!this.hullMidSpoken && this.rolandT > 5.5) {
        this.hullMidSpoken = true;
        this.c.say('r-hull-mid');
      }
    }
  }

  // ── Clandestine Stage 6: Automatic Torching Cutscene & Twin Overboard Leap Back into Chen's Boat ──────
  private startTorchEscape(r: Raider) {
    this.activeRaider = r;
    this.raidState = 'torchEscape';
    this.cutT = 0;
    this.escapeLit = false;
    this.escapeSplashed = false;
    this.rolandPhase = 'emerging';
    this.c.player.cinematic = true;
    this.c.player.enabled = false;
    this.c.player.deckCam = 0;
    this.resetHeroRigTransform();
    document.getElementById('bars')?.classList.add('on');

    const mastW = r.ship.world(r.ship.mastFoot, new THREE.Vector3());
    this.escapeStart.copy(this.c.player.object.position);
    // Pick rail facing Chen's waiting boat
    const boatP = this.c.rafts.list[this.boat]?.pos ?? this.holdBoatPos;
    const toBoat = boatP.clone().sub(r.ship.pos).setY(0).normalize();
    this.escapeRail.copy(r.ship.railPoint(boatP));
    const surf = this.c.world.ocean.heightAt(boatP.x, boatP.z);
    this.escapeSplash.copy(this.escapeRail).addScaledVector(toBoat, 5.5).setY(surf - 0.8);
    // Bring Chen's skiff right into the splash recovery zone so they haul right back aboard!
    this.holdBoatPos.copy(this.escapeSplash).addScaledVector(toBoat, 4.5);
    this.holdBoatYaw = Math.atan2(toBoat.x, toBoat.z);

    this.c.say('r-hull-clear');
    void mastW;
    this.c.hud(`${r.ship.name.toUpperCase()} · TORCHING & ESCAPE!`);
  }

  private updateTorchEscape(dt: number) {
    const r = this.activeRaider;
    if (!r) { this.finishTorchEscape(); return; }
    this.cutT += dt;
    const dur = 5.4;
    const ship = r.ship;
    const p = this.c.player.object.position;
    const ch = this.c.character();
    const cam = this.c.camera;
    const mastW = ship.world(ship.mastFoot, new THREE.Vector3());
    const hatchW = ship.world(ship.hatchLocal, new THREE.Vector3());
    const boatP = this.c.rafts.list[this.boat]?.pos ?? this.holdBoatPos;
    const toBoat = boatP.clone().sub(ship.pos).setY(0).normalize();
    const side = new THREE.Vector3(-toBoat.z, 0, toBoat.x);
    const railW = ship.railPoint(boatP);
    const surf = this.c.world.ocean.heightAt(boatP.x, boatP.z);
    const splashW = railW.clone().addScaledVector(toBoat, 5.2).setY(surf - 0.9);

    if (this.cutT < 1.55) {
      // Phase A: Haru rushes to the mast and sets the ship ablaze; Roland climbs out of the smoking cargo hatch!
      const k = ease(this.cutT / 1.55);
      p.lerpVectors(this.escapeStart, mastW, Math.min(1, k * 1.35));
      const fy = Math.atan2(mastW.x - this.escapeStart.x, mastW.z - this.escapeStart.z);
      this.c.player.yaw = fy;
      this.c.player.object.rotation.y = fy;

      if (this.roland) {
        this.roland.scripted = true;
        this.roland.object.visible = true;
        this.roland.object.position.copy(hatchW).setY(hatchW.y - (1 - k) * 1.4);
        this.roland.yaw = Math.atan2(railW.x - hatchW.x, railW.z - hatchW.z);
        this.roland.object.rotation.y = this.roland.yaw;
        this.roland.pose('idle');
      }

      if (!this.escapeLit && this.cutT >= 0.85) {
        this.escapeLit = true;
        ch?.act('blade_1', 1.2);
        this.igniteRaiderShip(r);
        this.c.spark(mastW.clone().setY(mastW.y + 1.0), 0xff8a30);
      }

      this._c.copy(mastW).addScaledVector(toBoat, 5.2).addScaledVector(side, 2.8).setY(mastW.y + 2.6);
      this._l.copy(mastW).setY(mastW.y + 1.4);
    } else if (this.cutT < 3.65) {
      // Phase B: Haru & Roland dash to the gunwale and leap overboard in a heroic twin arc into the dark sea!
      const localT = this.cutT - 1.55;
      const runDur = 0.85;
      const leapDur = 1.25;
      const runYaw = Math.atan2(splashW.x - mastW.x, splashW.z - mastW.z);
      this.c.player.yaw = runYaw;
      this.c.player.object.rotation.y = runYaw;

      if (localT < runDur) {
        const k = ease(localT / runDur);
        p.lerpVectors(mastW, railW, k);
        if (this.roland) {
          this.roland.object.position.lerpVectors(hatchW, railW.clone().addScaledVector(side, 1.3), k);
          this.roland.yaw = runYaw;
          this.roland.object.rotation.y = runYaw;
          this.roland.pose('run');
        }
      } else {
        const k = Math.min(1, (localT - runDur) / leapDur);
        if (localT - runDur < 0.08 && ch) {
          ch.act('leap', 1.15);
          this.c.sfx('jump', 0.85);
        }
        const arc = Math.sin(k * Math.PI) * 2.4;
        p.lerpVectors(railW, splashW, k);
        p.y += arc;
        if (ch) ch.root.rotation.x = k * 0.55;
        if (this.roland) {
          this.roland.object.position.lerpVectors(railW.clone().addScaledVector(side, 1.3), splashW.clone().addScaledVector(side, 1.6), k);
          this.roland.object.position.y += arc * 0.92;
          this.roland.object.rotation.x = k * 0.45;
        }
        if (!this.escapeSplashed && k >= 0.94) {
          this.escapeSplashed = true;
          this.c.world.wake.splash(splashW.clone().setY(surf), 26, 3.2, 2.4, 0.75);
          this.c.world.wake.splash(splashW.clone().addScaledVector(side, 1.6).setY(surf), 20, 2.8, 2.0, 0.65);
          this.c.sfx('bodyfall', 0.8);
        }
      }

      // Heroic side camera watching them vault off the blazing ship toward Chen's skiff!
      this._c.copy(railW).addScaledVector(toBoat, 7.5).addScaledVector(side, 6.2).setY(railW.y + 2.0);
      this._l.copy(p).lerp(mastW, 0.25).setY(Math.max(surf + 0.8, p.y + 0.6));
    } else {
      // Phase C: Back aboard Chen's tenma pulling away as the burning wakō ship glows behind them in the mist!
      const k = ease((this.cutT - 3.65) / (dur - 3.65));
      this.resetHeroRigTransform();
      const boat = this.c.rafts.list[this.boat];
      if (boat) {
        const away = toBoat.clone().multiplyScalar(5.5 * dt);
        boat.pos.add(away);
        this.holdBoatPos.copy(boat.pos);
        // back aboard: the boat is ridden again (it was let go for the swim). drive() reads the ridden boat, and with
        // none it threw every frame here, so the cut never reached its end: stuck on the ship after the leap
        this.c.rafts.riding = this.boat;
        p.copy(this.c.rafts.drive(new THREE.Vector3(), 0));
        this.seatAllies();
      }
      this._c.copy(boatP).addScaledVector(toBoat, 5.5 + k * 2.5).addScaledVector(side, 2.0).setY(surf + 2.4);
      this._l.copy(mastW).setY(mastW.y + 2.0);
    }

    cam.position.copy(this._c);
    cam.lookAt(this._l);
    cam.fov = 44;
    cam.updateProjectionMatrix();

    if (this.cutT >= dur) this.finishTorchEscape();
  }

  private finishTorchEscape() {
    const r = this.activeRaider;
    if (r && !this.escapeLit) this.igniteRaiderShip(r);
    document.getElementById('bars')?.classList.remove('on');
    this.resetHeroRigTransform();
    this.activeRaider = null;
    this.holdBoatActive = false;
    this.rolandPhase = 'idle';
    this.returnToBoat();

    // Queue next voyage leg character dialogue!
    const burnt = this.burnt;
    if (burnt === 1) {
      window.setTimeout(() => this.queueVoyageLeg(2), 2600);
    } else if (burnt === 2) {
      window.setTimeout(() => this.queueVoyageLeg(3), 2600);
    } else if (burnt >= 3) {
      this.phase = 'return';
      this.c.hud('DAWN BREAKS · ROW FOR OTSU-NO-URA');
      window.setTimeout(() => this.queueVoyageLeg(4), 2800);
    }
  }

  private igniteRaiderShip(r: Raider) {
    const w = this.c.world;
    r.ship.ignite(() => w.addFire(r.captain ? 1.55 : 1.35));
    this.c.sfx('thunder', 0.6);
    this.c.say('h-fire');
    const burnt = this.burnt;
    window.setTimeout(() => this.c.say(burnt >= 3 ? 'n-ships-done' : burnt === 2 ? 'n-ship-burn-2' : 'n-ship-burn-1'), 1600);
    this.c.card(r.ship.name, burnt >= 3 ? 'All three burn! Row home as day breaks.' : `${burnt} of 3 wakō ships burning!`);
    this.c.heal(0.35);
  }

  private boardHostageBoat(h: Hostage) {
    const { rafts, player } = this.c;
    const bp = rafts.list[this.boat].pos.clone();
    rafts.riding = -1;
    player.carrier = null;
    this.boatTied = h.ship;
    const at = h.ship.railPoint(bp);
    player.teleport(at, Math.atan2(h.ship.pos.x - bp.x, h.ship.pos.z - bp.z));
    for (const m of h.captors) {
      if (!m.alive) continue;
      m.unaware = false;
      m.deckClamp = (pos) => h.ship.clampToDeck(pos, 0.45);
    }
    this.c.sfx('jump', 0.75);
    this.c.world.wake.splash(bp, 6, 1.6, 1, 0.4);
  }

  private returnToBoat() {
    const { rafts, player } = this.c;
    this.raidState = 'boat';
    this.boatTied = null;
    this.holdBoatActive = false;
    player.cinematic = false;
    player.enabled = true;
    player.swimming = false;
    player.deckCam = 0;
    this.resetHeroRigTransform();
    rafts.riding = this.boat;
    player.carrier = (want, dt) => rafts.drive(want, dt);
    player.teleport(rafts.drive(new THREE.Vector3(), 0), rafts.list[this.boat].yaw);
    player.camYaw = rafts.list[this.boat].yaw + Math.PI;
    this.seatAllies();
    this.c.sfx('land', 0.7);
    if (this.phase === 'sea') {
      const rem = 3 - this.burnt;
      this.c.hud(rem > 0 ? `PRE-DAWN BAY · ${rem} WAKŌ SHIP${rem === 1 ? '' : 'S'} LEFT` : 'DAWN BREAKS · ROW FOR OTSU-NO-URA');
    }
  }

  private ignitePort() {
    const w = this.c.world;
    this.port.ignite(() => w.addFire(1.4));
    this.c.sfx('thunder', 0.5);
    this.c.say('h-fire');
    window.setTimeout(() => this.c.say('n-port-burnt'), 1600);
    this.c.card('The Moored Ship', 'Burning at her mooring. They have no way home.');
  }

  private free(h: Hostage) {
    h.freed = true;
    h.fisher?.parent?.getObjectByName('rope')?.removeFromParent();
    this.c.sfx('splinter', 0.8);
    this.c.say('h-freed-fisher');
    const n = this.freed;
    this.c.card('A Fishing Boat Freed', n >= this.hostages.length ? 'Every boat is free.' : `${n} of ${this.hostages.length} boats free`);
    if (n >= this.hostages.length) window.setTimeout(() => this.c.say('n-fishers-done'), 1500);
    if (!h.dock) window.setTimeout(() => { h.ship.state = 'sail'; h.ship.course = h.home; h.ship.targetSpeed = 0.9; }, 9000);
  }

  private ensureCrewSpawned(r: Raider) {
    if (r.spawned) return;
    r.spawned = true;
    r.ship.update(0);
    for (let k = 0; k < r.crewSize; k++) {
      const at = r.ship.world(r.ship.crewSpots[k % r.ship.crewSpots.length], new THREE.Vector3());
      const cap = r.captain && k === r.crewSize - 1;
      const m = this.c.spawn(cap ? 'Wakō Sea-Captain' : k % 3 === 2 ? 'Wakō Oarsman' : 'Wakō Raider', at, {
        hp: cap ? 1.45 : 0.55,
        dm: cap ? 1.0 : 0.72,
        aggro: 1.5,
        boss: cap,
      });
      // Raiders are UNAWARE while Haru approaches under cover of pre-dawn mist, and ALWAYS clamped onto the ship deck!
      m.unaware = true;
      m.deckClamp = (pos) => r.ship.clampToDeck(pos);
      r.crew.push(m);
    }
  }

  private updateSwimmingRoland(dt: number, haruPos: THREE.Vector3, haruYaw: number, moving: boolean) {
    const roland = this.roland;
    if (!roland) return;
    roland.scripted = true;
    roland.object.visible = true;
    const right = new THREE.Vector3(-Math.cos(haruYaw), 0, Math.sin(haruYaw));
    const back = new THREE.Vector3(-Math.sin(haruYaw), 0, -Math.cos(haruYaw));
    const want = haruPos.clone().addScaledVector(right, 1.85).addScaledVector(back, 0.8);
    const surf = this.c.world.ocean.heightAt(want.x, want.z);
    want.y = surf - 1.08;
    roland.object.position.lerp(want, 1 - Math.exp(-dt * 4.5));
    roland.object.position.y = surf - 1.08;
    roland.yaw = haruYaw;
    roland.object.rotation.y = haruYaw;
    roland.object.rotation.x += ((moving ? 1.05 : 0.14) - roland.object.rotation.x) * Math.min(1, dt * 5);
    roland.pose(moving ? 'walk' : 'idle');
  }

  // ── Status for quests.ts ───────────────────────────────────────────────────────────────────────────────
  get burnt() { return this.raiders.filter((r) => r.ship.state === 'burning' || r.ship.state === 'sinking' || r.ship.state === 'sunk').length; }
  get freed() { return this.hostages.filter((h) => h.freed).length; }
  get landed() { return this.phase === 'shore'; }
  get fishersKnown() { return this.told.has('fishers') || this.phase === 'shore'; }
  get portBurnt() { return this.port.state !== 'moored'; }

  seaObjective(): { text: string; at: THREE.Vector3 | null } {
    const p = this.c.player.object.position;
    if (this.raidState === 'aim') return { text: 'Aim up at the golden rail marker and launch your grappling harpoon', at: null };
    if (this.raidState === 'climb' || this.raidState === 'peek' || this.raidState === 'torchEscape') return { text: 'Clandestine boarding raid', at: null };
    if (this.raidState === 'swim' && this.activeRaider) {
      return { text: `Swim silently to ${this.activeRaider.ship.name}’s dark hull`, at: this.activeRaider.ship.pos.clone().setY(this.activeRaider.ship.pos.y + 2.5) };
    }
    if (this.raidState === 'deckFight' && this.activeRaider) {
      const left = this.activeRaider.crew.filter((m) => m.alive).length;
      return { text: `Clear the deck (${this.activeRaider.crewSize - left}/${this.activeRaider.crewSize}) — Roland clears the lower hold`, at: null };
    }
    const left = this.raiders.filter((r) => r.ship.state === 'sail' || r.ship.state === 'heave');
    if (!left.length) return { text: 'Row for Otsu-no-ura harbour as dawn breaks', at: new THREE.Vector3(-24.5, 1.45, -72 + COAST_DZ) };
    let best = left[0];
    for (const r of left) if (r.ship.pos.distanceTo(p) < best.ship.pos.distanceTo(p)) best = r;
    const d = best.ship.sideDistance(p);
    return {
      text: `Approach the wakō ships under cover of fog (${this.burnt}/3 burning)${d < 36 ? ' — press G to slip into the water' : ''}`,
      at: best.ship.pos.clone().setY(best.ship.pos.y + 3),
    };
  }

  fisherObjective(): THREE.Vector3 | null {
    const p = this.c.player.object.position;
    let best: Hostage | null = null;
    for (const h of this.hostages) if (!h.freed && (!h.dock || this.phase === 'shore') && (!best || h.ship.pos.distanceTo(p) < best.ship.pos.distanceTo(p))) best = h;
    return best ? best.ship.world(best.ship.mastFoot, new THREE.Vector3()) : null;
  }
  portAt() { return this.port.world(this.port.mastFoot, new THREE.Vector3()); }

  // ── Each frame ─────────────────────────────────────────────────────────────────────────────────────────
  update(dt: number) {
    const { rafts, player, world } = this.c;
    this.t += dt;
    const p = player.object.position;

    for (const r of this.raiders) r.ship.update(dt);
    this.port.update(dt);
    for (const h of this.hostages) { h.ship.update(dt); (h.fisher?.userData.mixer as THREE.AnimationMixer | undefined)?.update(dt); }

    const ships = [...this.raiders.map((r) => r.ship), this.port, ...this.hostages.map((h) => h.ship)];
    const cam = this.c.camera.position;
    world.ocean.setHulls([
      ...ships.filter((s) => s.state !== 'sinking' && s.state !== 'sunk').map((s) => ({ x: s.pos.x, z: s.pos.z, yaw: s.yaw, len: s.hull.len, beam: s.hull.beam, transom: s.hull.transom })),
      ...rafts.list.map((r) => ({ x: r.pos.x, z: r.pos.z, yaw: r.yaw, len: r.d.len, beam: r.d.beam, transom: r.kind === 'raft' ? 1 : 0.6 })),
    ], cam.x, cam.z);

    // Carry fighters standing on moving ship decks
    const ride = (o: THREE.Object3D, turn?: (d: number) => void) => {
      for (const s of ships) { const d = s.carry(o.position); if (d !== null) { if (turn) turn(d); else o.rotation.y += d; return; } }
    };
    for (const r of this.raiders) for (const m of r.crew) if (m.alive) ride(m.object, (d) => { m.yaw += d; });
    for (const m of this.portCrew) if (m.alive) ride(m.object, (d) => { m.yaw += d; });
    for (const h of this.hostages) for (const m of h.captors) if (m.alive) ride(m.object, (d) => { m.yaw += d; });
    for (const a of this.c.allies) if (a.alive && !a.scripted) ride(a.object, (d) => { a.yaw += d; });
    if (rafts.riding < 0 && !this.busy && !player.swimming) ride(player.object, (d) => { player.yaw += d; player.camYaw += d; });

    // Hold Chen's tenma in position in the mist while Haru & Roland raid the ship
    if (this.holdBoatActive && rafts.riding !== this.boat) {
      rafts.moor(this.boat, this.holdBoatPos, this.holdBoatYaw);
      if (this.chen) {
        const boat = rafts.list[this.boat];
        boat.group.updateMatrixWorld(true);
        const stern = new THREE.Vector3(0.05, 0.52, -2.55).applyMatrix4(boat.group.matrixWorld);
        this.chen.scripted = true;
        this.chen.object.visible = true;
        this.chen.object.position.copy(stern);
        this.chen.yaw = boat.yaw;
        this.chen.object.rotation.y = boat.yaw;
        this.chen.pose('idle');
      }
    } else if (this.boatTied && rafts.riding !== this.boat) {
      const s = this.boatTied, bp = rafts.list[this.boat].pos;
      const side = Math.sign((bp.x - s.pos.x) * Math.cos(s.yaw) - (bp.z - s.pos.z) * Math.sin(s.yaw)) || 1;
      const lz = THREE.MathUtils.clamp((bp.x - s.pos.x) * Math.sin(s.yaw) + (bp.z - s.pos.z) * Math.cos(s.yaw), -s.hull.len * 0.3, s.hull.len * 0.3);
      const off = s.hull.beam / 2 + 1.4;
      this._w.set(s.pos.x + (side * off) * Math.cos(s.yaw) + lz * Math.sin(s.yaw), 0, s.pos.z - (side * off) * Math.sin(s.yaw) + lz * Math.cos(s.yaw));
      rafts.moor(this.boat, this._w, s.yaw);
    }

    if (this.phase === 'idle') return;

    // Update Chen's silver carp omen swimming beside the tenma boat!
    this.updateSilverFish(dt);

    // Allies seated in the boat when rowing: sat on the thwarts, facing the bow, paddling as the boat moves
    const inBoat = this.raidState === 'boat' && rafts.riding === this.boat;
    // campaign.ts hides an ally the camera comes within 1.6 m of, and keeps a scripted one hidden after (Roland in the
    // hold); seated in the boat they are always meant to be seen, so it is undone every frame (a cutaway's camera
    // passing the bow ally hides him for those frames only)
    if (inBoat) for (const a of this.c.allies) if (a.scripted) a.object.visible = true;
    this.syncPaddlers(inBoat);
    this.rowTalk();
    if (inBoat) {
      const seats = rafts.seats(this.boat), yaw = rafts.heading(this.boat);
      const rb = rafts.list[this.boat], sp = rb ? Math.hypot(rb.vel.x, rb.vel.z) : 0;
      // the stroke: none when she sits still, full at a good rowing pace; the beat quickens a little with speed
      this.strokeAmp += (THREE.MathUtils.smoothstep(sp, 0.15, 1.4) - this.strokeAmp) * Math.min(1, dt * 2.5);
      this.strokePh += dt * (2.2 + sp * 0.9) * (this.strokeAmp > 0.02 ? 1 : 0);
      this.c.allies.forEach((a, i) => {
        if (!a.scripted) return;
        const s = seats[i % seats.length], pd = this.paddlers.get(a);
        if (s) { a.object.position.copy(s); if (pd) a.object.position.y -= pd.seatDrop; a.object.rotation.y = yaw + (i ? 0.08 : -0.08); }
        if (pd) {
          pd.amp = this.strokeAmp; pd.phase = this.strokePh + i * 0.4;
          // the speaker's gesture eases in over a third of a second and out again when the line ends
          const tg = this.talkGesture(a);
          if (tg) { pd.gesture = tg.g; if (tg.hand) pd.gestureHand = tg.hand; }
          pd.gestureW = THREE.MathUtils.clamp(pd.gestureW + (tg ? dt : -dt) * 3, 0, 1);
          if (!pd.gestureW) pd.gesture = null;
        }
      });
    }

    // Track which ship deck Haru stands on
    this.aboard = null;
    if (rafts.riding < 0 && !player.swimming && !this.busy) {
      for (const s of [...this.raiders.map((r) => r.ship), ...this.hostages.map((h) => h.ship), this.port]) {
        if (Math.abs(s.deckAt(p.x, p.z) - p.y) < 0.85) { this.aboard = s; break; }
      }
    }
    // Elevate camera smoothly while fighting aboard a wakō warship deck!
    player.deckCam = this.onWarshipDeck && !this.busy ? 1 : 0;

    // Swimmers never end up under a boat: anyone in the water inside a tenma or raft's footprint is eased out
    // past her side (a swimmer wedged under the floorboards could neither move nor be seen)
    if (player.swimming) {
      this.keepOutOfHulls(p);
      if (this.roland && this.raidState === 'swim') this.keepOutOfHulls(this.roland.object.position);
    }

    // ── Drive active clandestine raid state ──
    if (this.raidState === 'swim') {
      const moving = player.velocity.length() > 0.35;
      this.updateSwimmingRoland(dt, p, player.yaw, moving);
      // Soft water ripples around Haru & Roland as they swim silently
      this.rippleT -= dt;
      if (this.rippleT <= 0 && moving) {
        this.rippleT = 0.42;
        const surf = world.ocean.heightAt(p.x, p.z);
        world.wake.splash(p.clone().setY(surf), 3, 0.7, 0.45, 0.2);
        if (this.roland) world.wake.splash(this.roland.object.position.clone().setY(surf), 2, 0.6, 0.4, 0.18);
      }
      // Auto-trigger unique unaware-crew peek cutscene as soon as Haru swims close to the dark hull!
      const r = this.activeRaider ?? this.nearestUnburntRaider(p);
      if (r && r.ship.sideDistance(p) < 12.5) {
        this.activeRaider = r;
        if (!r.peeked) this.startPeekCutscene(r);
      }
    } else if (this.raidState === 'peek') {
      this.updatePeekCutscene(dt);
    } else if (this.raidState === 'aim') {
      const surf = world.ocean.heightAt(p.x, p.z);
      p.y = surf - 1.15;
      this.updateSwimmingRoland(dt, p, player.yaw, false);
      this.aim.update(dt, this.c.camera);
    } else if (this.raidState === 'climb') {
      this.aim.update(dt, this.c.camera);
      this.updateHullClimb(dt);
    } else if (this.raidState === 'deckFight' && this.activeRaider) {
      const r = this.activeRaider;
      this.updateRolandHullRaid(dt, r);
      // If Haru ever gets knocked off the deck into the sea, cleanly allow swimming & re-grappling!
      if (player.swimming) {
        this.raidState = 'swim';
        player.deckCam = 0;
        this.c.card('Overboard!', 'Swim back to the hull and launch your grappling harpoon');
      } else if (r.spawned && r.crew.every((m) => !m.alive)) {
        if (this.fightClearT < 0) this.fightClearT = 0.75;
        this.fightClearT -= dt;
        if (this.fightClearT <= 0) this.startTorchEscape(r);
      }
    } else if (this.raidState === 'torchEscape') {
      this.updateTorchEscape(dt);
    }

    // Ship sighting & unaware deck spawns
    for (const r of this.raiders) {
      const d = r.ship.pos.distanceTo(p);
      if (!r.sighted && d < 76) {
        r.sighted = true;
        r.ship.state = r.ship.state === 'sail' ? 'heave' : r.ship.state;
        r.ship.course = null;
        if (!this.told.has('sighted')) { this.told.add('sighted'); this.c.say('n-ship-sighted'); }
        else if (r.captain) this.c.say('n-captain');
        this.c.card(r.ship.name, 'Crew unaware — get close and press G to slip into the water');
      }
      if (r.sighted && !r.spawned && d < 64) this.ensureCrewSpawned(r);
      for (const m of r.crew) this.overboard(m);
      if (r.ship.state === 'sinking' && !r.ship.group.userData.broke) {
        r.ship.group.userData.broke = true;
        world.debris.burst(r.ship.pos.clone().setY(world.ocean.level), 18, 1.6, 6, 0.75);
      }
      if (r.ship.state === 'sunk' && !r.ship.group.userData.gone) {
        r.ship.group.userData.gone = true;
        world.debris.burst(r.ship.pos.clone().setY(world.ocean.level), 14, 2.4, 4, 0.45);
        world.wake.splash(r.ship.pos.clone().setY(world.ocean.level), 44, 5.5, 4, 1.5);
      }
    }
    for (const m of this.portCrew) this.overboard(m);

    // Fishing boat captors (also unaware & clamped to their boats until boarded!)
    for (const h of this.hostages) {
      if (h.spawned || h.freed) continue;
      const near = h.dock ? this.phase === 'shore' : h.ship.pos.distanceTo(p) < 46;
      if (!near) continue;
      h.spawned = true;
      if (!this.told.has('fishers')) { this.told.add('fishers'); this.c.say('n-fishers'); }
      if (h.dock) {
        for (const q of [new THREE.Vector3(-12.5, 1.45, -68 + COAST_DZ), new THREE.Vector3(-6, 0, -79 + COAST_DZ), new THREE.Vector3(-3.5, 0, -77 + COAST_DZ)])
          h.captors.push(this.c.spawn('Wakō Captor', q, { hp: 0.55, dm: 0.7, aggro: 1.5 }));
      } else {
        h.ship.update(0);
        for (let k = 0; k < 2; k++) {
          const m = this.c.spawn(k ? 'Wakō Boatman' : 'Wakō Captor', h.ship.world(h.ship.crewSpots[k + 1], new THREE.Vector3()), { hp: 0.5, dm: 0.7, aggro: 1.4 });
          m.unaware = true;
          m.deckClamp = (pos) => h.ship.clampToDeck(pos, 0.45);
          h.captors.push(m);
        }
      }
    }
    for (const h of this.hostages) for (const m of h.captors) this.overboard(m);

    if (this.phase === 'sea' && this.burnt >= 3) {
      this.phase = 'return';
      this.c.hud('DAWN BREAKS · ROW FOR OTSU-NO-URA');
    }
    if (this.phase === 'return' && p.z > -126 + COAST_DZ && !this.told.has('lift')) {
      this.told.add('lift');
      this.c.say('n-mist-lift');
      this.c.say('h-land');
    }
    if ((this.phase === 'return' || this.phase === 'sea') && rafts.riding < 0 && !this.aboard && !player.swimming && !this.busy && p.z > SHORE_Z && p.z < -40 + COAST_DZ && p.y > 0.4) {
      if (this.phase === 'return') this.land();
    }
    if (this.phase === 'shore' && !this.portSpawned && p.distanceTo(this.port.pos) < 44) {
      this.portSpawned = true;
      this.port.update(0);
      for (let k = 0; k < 3; k++) {
        const m = this.c.spawn(k === 2 ? 'Wakō Ship-Guard' : 'Wakō Raider', this.port.world(this.port.crewSpots[k + 1], new THREE.Vector3()), { hp: k === 2 ? 0.8 : 0.55, dm: 0.75, aggro: 1.5 });
        m.deckClamp = (pos) => this.port.clampToDeck(pos);
        this.portCrew.push(m);
      }
      for (const q of [new THREE.Vector3(-40.5, 1.2, -82 + COAST_DZ), new THREE.Vector3(-41.5, 1.2, -88 + COAST_DZ)])
        this.portCrew.push(this.c.spawn('Wakō Ship-Guard', q, { hp: 0.6, dm: 0.75, aggro: 1.6 }));
    }

    // Thick pre-dawn sea mist while raiding; gradually thins as day breaks on the return to shore
    const targetMist = this.phase === 'shore' ? 0.72 : this.phase === 'return' ? THREE.MathUtils.lerp(1.1, 0.75, THREE.MathUtils.smoothstep(p.z, -240 + COAST_DZ, -90 + COAST_DZ)) : 1.15;
    this.mist += (targetMist - this.mist) * Math.min(1, dt * 0.35);
    if (this.c.look) this.c.look.setMist(this.mist);
    else if (this.c.scene.fog instanceof THREE.Fog) {
      const k = THREE.MathUtils.smoothstep(-p.z, 488, 545) * this.mist;
      this.c.scene.fog.far = THREE.MathUtils.lerp(this.fogFar0, 90, k);
      this.c.scene.fog.near = THREE.MathUtils.lerp(70, 6, k);
    }
    world.ocean.swellTarget = this.phase === 'shore' ? 0.8 : 1.0;
    this.soundscape(dt, p);
  }

  private updateSilverFish(dt: number) {
    if (this.fishT < 0) return;
    this.fishT += dt;
    const dur = 13.5;
    const boat = this.c.rafts.list[this.boat];
    if (!boat || this.fishT > dur || this.raidState !== 'boat') {
      this.fishGroup.visible = false;
      if (this.fishT > dur) this.fishT = -1;
      return;
    }
    this.fishGroup.visible = true;
    const k = this.fishT / dur;
    const fwd = new THREE.Vector3(Math.sin(boat.yaw), 0, Math.cos(boat.yaw));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const along = THREE.MathUtils.lerp(-2.8, 4.6, k);
    const lateral = 1.65 + Math.sin(this.fishT * 1.4) * 0.35;
    const fx = boat.pos.x + fwd.x * along + right.x * lateral;
    const fz = boat.pos.z + fwd.z * along + right.z * lateral;
    const surf = this.c.world.ocean.heightAt(fx, fz);
    // Glides right near the surface, arcing gently out of the water briefly at the midpoint before diving
    const depth = -0.35 + Math.sin(k * Math.PI) * 0.38;
    this.fishGroup.position.set(fx, surf + depth, fz);
    this.fishGroup.rotation.set(-Math.cos(k * Math.PI) * 0.14, boat.yaw + Math.cos(this.fishT * 1.4) * 0.15, 0);
    this.fishTail.rotation.y = Math.sin(this.fishT * 14) * 0.45;
  }

  private land() {
    this.phase = 'shore';
    this.raidState = 'boat';
    this.c.player.deckCam = 0;
    const p = this.c.player.object.position;
    this.unseat(p);
    this.c.allies.forEach((a, i) => {
      const q = p.clone().add(new THREE.Vector3(i ? 1.5 : -1.5, 0, 1.2));
      q.y = this.c.world.heightAt(q.x, q.z);
      a.object.position.copy(q);
    });
    this.c.card('Fisherman’s Harbour', 'Day breaks over Otsu-no-ura — drive the raiders off the quay');
    this.c.onLanded();
    window.setTimeout(() => this.c.say('n-port-ship'), 9000);
  }

  /** Push a point in the water out of every boat's hull footprint, sideways to the nearer beam. */
  private keepOutOfHulls(q: THREE.Vector3) {
    for (const r of this.c.rafts.list) {
      const s = Math.sin(r.yaw), c = Math.cos(r.yaw);
      const dx = q.x - r.pos.x, dz = q.z - r.pos.z;
      const lz = dx * s + dz * c, lx = dx * c - dz * s;
      const hl = r.d.len / 2 + 0.35, hw = r.d.beam / 2 + 0.55;
      if (Math.abs(lz) >= hl || Math.abs(lx) >= hw) continue;
      const nx = (lx >= 0 ? 1 : -1) * hw;
      q.x = r.pos.x + nx * c + lz * s;
      q.z = r.pos.z - nx * s + lz * c;
    }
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

  // ── Soundscape: dark swell wash, distant harbour temple bell, quiet oar strokes ───────────────────────
  private soundscape(dt: number, p: THREE.Vector3) {
    const A = this.c.audio; if (!A) return;
    this.loadRec();
    if (this.sea && !this.sea.oars && this.rec.oars) {
      // the recorded oars and water under the boat, looped; each stroke swells it (stroke())
      const src = A.actx.createBufferSource(); src.buffer = this.rec.oars[0]; src.loop = true;
      const g = A.actx.createGain(); g.gain.value = 0; src.connect(g); g.connect(A.out); src.start();
      this.sea.oars = g;
    }
    if (this.sea && !this.sea.fire && this.rec.fire) {
      const src = A.actx.createBufferSource(); src.buffer = this.rec.fire[0]; src.loop = true;
      const g = A.actx.createGain(); g.gain.value = 0; src.connect(g); g.connect(A.out); src.start();
      this.sea.fire = g;
    }
    if (this.sea?.fire) {
      // the recorded fire (a burning quay, Flow) under any raider ship that burns, louder as you near it
      let near = Infinity;
      for (const r of this.raiders) if (r.ship.state === 'burning') near = Math.min(near, r.ship.sideDistance(p));
      const k = near === Infinity ? 0 : THREE.MathUtils.clamp(1 - near / 90, 0, 1);
      this.sea.fire.gain.setTargetAtTime(0.9 * k * k, A.actx.currentTime, 0.5);
    }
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
    const surge = 0.55 + 0.45 * Math.sin(this.t * 0.95) * Math.sin(this.t * 0.37 + 1);
    this.sea.wash.gain.setTargetAtTime((0.05 + 0.16 * atSea) * surge, A.actx.currentTime, 0.4);
    this.sea.bellT -= dt;
    if (this.sea.bellT <= 0 && this.phase !== 'shore') { this.sea.bellT = 22 + Math.random() * 10; this.bell(0.05 + 0.05 * atSea); }
  }

  private bell(gain: number) {
    const A = this.c.audio; if (!A) return;
    // the temple bell recorded in the Flow clip of the monk at the harbour bell (98 Hz, as the synth below)
    if (this.playRec('bell', gain * 2.2, 0.97 + Math.random() * 0.06)) return;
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
    const oars = this.sea?.oars;
    if (oars) {
      const t = A.actx.currentTime;
      oars.gain.cancelScheduledValues(t);
      oars.gain.setTargetAtTime(0.35 + 0.4 * k, t, 0.08);
      oars.gain.setTargetAtTime(0.06, t + 0.6, 0.7);
      return;
    }
    const { actx, out } = A, t0 = actx.currentTime;
    const n = actx.createBufferSource(), len = Math.floor(actx.sampleRate * 0.35), b = actx.createBuffer(1, len, actx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
    n.buffer = b;
    const bp = actx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 700 + Math.random() * 300; bp.Q.value = 0.8;
    const g = actx.createGain(); g.gain.value = 0.05 + 0.05 * k;
    n.connect(bp); bp.connect(g); g.connect(out); n.start(t0);
  }
}
