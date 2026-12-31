// Frame-Accurate Broadcast Replay Engine & Gran Turismo / Forza Camera Director
//
// Records 1:1 vehicle dynamics (exact body pose, true steered wheel angle, brake & rotor glow,
// headlights/wetness, drift/airborne/tunnel/discontinuity flags, RPM, gear, and synchronized
// full-pose opponents) and plays them back via Plajah's Council-guided Replay Director
// (replayDirector.ts) with 3D building/terrain LOS verification and live occlusion recovery.
import * as THREE from 'three';
import {
  DIRECTOR_STYLES,
  DASH_MOUNTS,
  DRONE_MOVES,
  type DirectorStyleId,
  type DirectorWorld,
  type DirectedShot,
  MANUAL_SHOT_ORDER,
  REPLAY_FLAG_AIRBORNE,
  REPLAY_FLAG_DISCONTINUITY,
  REPLAY_FLAG_DRIFT,
  REPLAY_FLAG_HEADLIGHTS,
  REPLAY_FLAG_TUNNEL,
  type ReplayOppSample,
  type ReplaySample,
  type ReplayShotType,
  SHOT_LABEL,
  SCENIC_HELI_FOV,
  DRONE_REVEAL_FOV,
  revealAim,
  scenicHeliAim,
  isSegmentClear3D,
  maxObstacleTopNear,
  planBroadcastEdit,
  resolveClearMovingCamera,
  solveStaticRigAnchor,
} from './replayDirector';
import { ReplayEnvTrack, ReplayTrack, type ReplayOppPose, type ReplayOppRecord, type ReplayRecordFrame } from './replayTrack';

export {
  REPLAY_FLAG_AIRBORNE,
  REPLAY_FLAG_DISCONTINUITY,
  REPLAY_FLAG_DRIFT,
  REPLAY_FLAG_HEADLIGHTS,
  REPLAY_FLAG_TUNNEL,
  type DirectorStyleId,
};

export { REPLAY_HZ, type ReplayRecordFrame } from './replayTrack';

export interface ReplayOpponentSource {
  mesh: THREE.Object3D;
  speed?: number;
  steer?: number;
  pitch?: number;
  roll?: number;
  brake?: number;
  wetNight?: number;
  /** suspension compression of its four wheels, when the car has a live suspension */
  wheelComp?: readonly number[];
}

/**
 * The world's environment for the replay: weather, time of day, wind, road water. The caller owns the vector layout.
 * capture() reads the live state; apply() drives it from the recording (snap = a cut in time: start, seek, loop, exit);
 * freeze(true) stops the live weather from evolving on its own while the replay runs, freeze(false) hands it back.
 */
export interface ReplayEnvHooks {
  capture: () => ArrayLike<number>;
  apply: (v: Float32Array, snap: boolean) => void;
  freeze: (on: boolean) => void;
  /** vector indices that step instead of blending (a weather name index) */
  discrete?: number[];
  /** vector indices that wrap with the given period (the hour of the day: 24) */
  wrap?: [number, number][];
}

export interface ReplayDeps {
  camera: THREE.PerspectiveCamera;
  car: () => THREE.Group | null;
  /** Live opponent / traffic car meshes to record alongside the player car and animate during replay. */
  opponents?: () => ReplayOpponentSource[];
  hAt: (x: number, z: number) => number;
  /** Optional: the lowest y a car body may sit at (x, z, yaw): the road under its four wheels. Replay poses are clamped to it so a car never sinks into a crest. */
  floorAt?: (x: number, z: number, yaw: number, y?: number) => number;
  /** each wheel's travel that puts the tyre on the road under the posed car (out: FL FR RL RR, + = up); replaces the recorded travel when given */
  wheelTravel?: (m: THREE.Object3D, out: number[]) => readonly number[];
  exag: () => number;
  blocked: (x: number, z: number) => boolean;
  /** Optional 3D building rooftop height oracle at (x, z) expanded by `margin` m (returns -Infinity when clear). */
  buildingTopAt?: (x: number, z: number, margin: number) => number;
  /** Optional tunnel detector so aerial cameras switch cleanly to low tunnel chase rigs. */
  inTunnel?: (x: number, z: number) => boolean;
  lapInfo: () => string;
  /** Optional: the drivable surface height at (x, z) (road deck, bridge, kerb), not the bare terrain. Trackside cameras stand on it. */
  deckY?: (x: number, z: number) => number;
  /** Optional: the circuit barrier nearest (x, z): off = signed metres outside the barrier line (> 0 = behind it), top = its top height (wall + any fence). */
  barrierAt?: DirectorWorld['barrierAt'];
  /** Optional: true when trees or tall grass stand between a camera and the car (trunks, crowns, verge grass at the lens). */
  foliageBlocks?: DirectorWorld['foliageBlocks'];
  /** Optional: weather / time of day / wind / road water, recorded at the start and about once a second, replayed and restored. */
  env?: ReplayEnvHooks;
  /** Optional: the lake / sea level (world y). Terrain below it is open water: turns on the director's scenic coast shots. */
  waterY?: () => number | undefined;
  /** Optional: the direction toward the sun, for backlit-water framing */
  sunDir?: () => { x: number; y: number; z: number };
}

const STYLE_CYCLE: DirectorStyleId[] = ['gt', 'forza', 'auteur'];
const _carP = new THREE.Vector3();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();

export class Replay {
  readonly track = new ReplayTrack();
  readonly envTrack: ReplayEnvTrack;
  private savedCar: { pos: THREE.Vector3; rot: THREE.Euler } | null = null;
  private savedOpps: Array<{ mesh: THREE.Object3D; x: number; y: number; z: number; rx: number; ry: number; rz: number }> = [];
  private savedEnv: Float32Array | null = null;
  private envSnap = true;

  get n(): number { return this.track.n; }
  active = false;
  currentSample?: ReplaySample;
  cameraCut = false;
  paused = false;
  rate = 1;
  pt = 0;
  style: DirectorStyleId = 'gt';

  private shots: DirectedShot[] = [];
  private shotIdx = -1;
  private manualCam: number | null = null;
  private manualVariant = 0;
  private manualShown = false;
  private manualAnchor = new THREE.Vector3();
  private manualAnchorEnd = new THREE.Vector3();
  private manualHasAnchor = false;
  private manualAnchorShotIdx = -1;
  private occludedTimer = 0;
  private overrideType: ReplayShotType | null = null;
  private overrideReason = '';

  /** the rig's raw target last frame (and the car under it): a target that jumps within a shot is cut to, not eased to */
  private prevRigWant = new THREE.Vector3();
  private prevRigCar = new THREE.Vector3();
  private prevRigFov = 40;
  private prevActiveType: ReplayShotType | null = null;
  private haveRig = false;
  private sinceCut = 0;
  /** the battle shot's rival, held for the whole shot (switching to whoever was nearest swung the two-shot and its lens mid-shot) */
  private battleSlot = -1;

  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private fov = 40;
  /** the camera and its aim relative to the car: the rigs ease these, and the car's own (already smooth) motion is added back exactly */
  private camOff = new THREE.Vector3();
  private lookOff = new THREE.Vector3();
  /** debug A/B: the old smoothing (easing the world position toward a target moving at race speed: its lag changed with every frame time) */
  legacySmooth = false;
  /** the replayed car's body box in its own frame (start()): where the action cam mounts go */
  private carBox = { x: 0.95, yTop: 1.35, zF: 2.25, zR: -2.25 };
  private dashP = new THREE.Vector3();
  private dashQ = new THREE.Vector3();
  private dashUp = new THREE.Vector3(0, 1, 0);
  private dashRough = 0;
  private dashPrevComp = [0, 0, 0, 0];
  /** Aerodynamic close-pass wake buffeting energy (0..1) when a fast car whizzes past a trackside/low replay camera. */
  private flybyEnergy = 0;
  private flybySide = 1;
  /** the heli's climb over whatever blocks its long lens (m), its target, and when it last changed (replay s) */
  private heliLift = 0;
  private heliLiftT = 0;
  private heliLiftAt = -1e9;
  /** the heli's swing round the car to a clear bearing (rad) before it climbs, its target, when it last looked, and whether to jump there (a cut) */
  private heliSwing = 0;
  private heliSwingT = 0;
  private heliSwingAt = -1e9;
  private heliSwingSnap = true;
  private droneFloorY = 0;
  private droneFloorInit = false;
  private frameDt = 0;
  private replayFrame = 0;
  private cachedOpps: ReplayOpponentSource[] = [];
  private lastClearNow = true;
  private sheared = false;
  private dashTunnel = false;
  /** the action cam's fisheye (the post pass's barrel amount, 0 = off) and its auto-exposure lag (a multiplier on the frame's exposure) */
  lensBarrel = 0;
  exposureBias = 1;
  /** crash slow-mo factor (1 = normal); read by the replay's music sync */
  slow = 1;
  private t = 0;
  private baseNear = 1;
  private baseFov = 55;
  private world: DirectorWorld;
  private uiLast = { fill: '', style: '', tower: '', cam: '', reason: '', rec: false, recTime: '', recDot: '' };

  private el: {
    root: HTMLElement;
    top: HTMLElement;
    bot: HTMLElement;
    tag: HTMLElement;
    styleBtn: HTMLElement;
    tower: HTMLElement;
    cam: HTMLElement;
    reason: HTMLElement;
    bar: HTMLElement;
    fill: HTMLElement;
    hint: HTMLElement;
    rec: HTMLElement;
    recDot: HTMLElement;
    recTime: HTMLElement;
  };

  constructor(private d: ReplayDeps) {
    this.world = {
      groundY: (x: number, z: number) => this.d.hAt(x, z) * this.d.exag(),
      blocked2D: (x: number, z: number) => this.d.blocked(x, z),
      buildingTopAt: this.d.buildingTopAt,
      inTunnel: this.d.inTunnel,
      deckY: this.d.deckY,
      barrierAt: this.d.barrierAt,
      foliageBlocks: this.d.foliageBlocks,
      sunDir: this.d.sunDir,
    };
    const waterY = this.d.waterY;
    if (waterY) Object.defineProperty(this.world, 'waterY', { get: waterY, enumerable: true });
    const env = this.d.env;
    this.envTrack = new ReplayEnvTrack(0.25, new Set(env?.discrete ?? []), new Map(env?.wrap ?? []));

    const root = document.createElement('div');
    root.style.cssText = 'position:fixed;inset:0;display:none;pointer-events:none;font-family:Outfit,Inter,sans-serif;color:#fff;z-index:30';
    root.innerHTML = `
      <div data-r="top" style="position:absolute;left:0;right:0;top:0;height:0;background:linear-gradient(180deg,rgba(0,0,0,0.94),rgba(0,0,0,0.82));transition:height .45s"></div>
      <div data-r="bot" style="position:absolute;left:0;right:0;bottom:0;height:0;background:linear-gradient(0deg,rgba(0,0,0,0.94),rgba(0,0,0,0.82));transition:height .45s"></div>
      <div style="position:absolute;inset:0;background:radial-gradient(ellipse at center,transparent 58%,rgba(6,4,14,.52) 100%)"></div>
      <div style="position:absolute;left:26px;top:calc(8vh + 16px);display:flex;align-items:center;gap:10px;pointer-events:auto">
        <div data-r="tag" style="padding:6px 15px 6px 11px;background:#c4122f;font:800 18px Outfit,sans-serif;letter-spacing:.09em;border-radius:3px;box-shadow:0 4px 16px rgba(0,0,0,.45)">&#9679; REPLAY</div>
        <button data-r="styleBtn" style="cursor:pointer;padding:6px 13px;background:rgba(16,12,28,.82);color:#eef6ff;border:1px solid rgba(0,218,243,.45);border-radius:3px;font:700 12px Outfit,sans-serif;letter-spacing:.12em;text-transform:uppercase">DIRECTOR · GT BROADCAST</button>
      </div>
      <div data-r="tower" style="position:absolute;left:26px;top:calc(8vh + 60px);min-width:250px;background:rgba(14,10,24,.78);backdrop-filter:blur(8px);border-left:4px solid #FF8C00;font:600 13px JetBrains Mono,monospace;padding:9px 14px;line-height:1.55;border-radius:0 4px 4px 0"></div>
      <div style="position:absolute;left:26px;bottom:calc(8vh + 50px);display:flex;align-items:center;gap:10px">
        <div data-r="cam" style="padding:6px 14px;background:rgba(14,10,24,.82);backdrop-filter:blur(8px);border-left:4px solid #00DAF3;font:700 14px Outfit,sans-serif;letter-spacing:.13em"></div>
        <div data-r="reason" style="padding:5px 10px;background:rgba(14,10,24,.64);font:600 11px JetBrains Mono,monospace;letter-spacing:.08em;color:#ffd166;border-radius:3px"></div>
      </div>
      <div data-r="bar" style="position:absolute;left:26px;right:26px;bottom:calc(8vh + 24px);height:5px;background:rgba(255,255,255,.18);border-radius:3px"><div data-r="fill" style="height:100%;width:100%;transform:scaleX(0);transform-origin:0 50%;background:linear-gradient(90deg,#FF8C00,#00DAF3);border-radius:3px"></div></div>
      <div data-r="rec" style="position:absolute;right:30px;top:calc(8vh + 64px);display:none;font:600 13px JetBrains Mono,monospace;letter-spacing:.08em;color:rgba(255,255,255,.84);text-shadow:0 1px 3px rgba(0,0,0,.7)"><span data-r="recDot" style="color:#ff3b30">&#9679;</span> REC <span data-r="recTime"></span></div>
      <div data-r="hint" style="position:absolute;left:26px;bottom:calc(8vh + 5px);font:500 11px Inter,sans-serif;opacity:.78;letter-spacing:.05em">Space pause · ← → seek 5s · [ ] speed · G director style · C next cut · 1-9, 0 pick camera · Esc return</div>`;
    document.body.appendChild(root);
    const q = (k: string): HTMLElement => root.querySelector(`[data-r="${k}"]`) as HTMLElement;
    this.el = {
      root,
      top: q('top'),
      bot: q('bot'),
      tag: q('tag'),
      styleBtn: q('styleBtn'),
      tower: q('tower'),
      cam: q('cam'),
      reason: q('reason'),
      bar: q('bar'),
      fill: q('fill'),
      hint: q('hint'),
      rec: q('rec'),
      recDot: q('recDot'),
      recTime: q('recTime'),
    };
    this.el.styleBtn.addEventListener('click', () => this.cycleStyle());
  }

  get startTime(): number { return this.track.startTime; }
  get endTime(): number { return this.track.endTime; }
  get length(): number { return this.track.length; }

  /** Marks the next recorded sample as a hard discontinuity (KeyR reset / respawn) so replay snaps instead of flying through walls. */
  markDiscontinuity(): void {
    this.track.markDiscontinuity();
  }

  setStyle(style: DirectorStyleId): void {
    this.style = style;
    if (this.active) {
      this.manualCam = null;
      this.overrideType = null;
      this.plan();
      this.shotIdx = -1;
    }
  }

  cycleStyle(): void {
    const next = STYLE_CYCLE[(STYLE_CYCLE.indexOf(this.style) + 1) % STYLE_CYCLE.length];
    this.setStyle(next);
  }

  record(frame: ReplayRecordFrame): void {
    const opps = this.d.opponents?.() ?? [];
    const recs: ReplayOppRecord[] = opps.map((op) => ({
      x: op.mesh.position.x, y: op.mesh.position.y, z: op.mesh.position.z,
      yaw: op.mesh.rotation.y, pitch: op.pitch ?? op.mesh.rotation.x, roll: op.roll ?? op.mesh.rotation.z,
      speed: op.speed, steer: op.steer, brake: op.brake, wetNight: op.wetNight, wheelComp: op.wheelComp,
    }));
    const before = this.track.n;
    this.track.record(frame, recs);
    if (this.track.n === before && before > 0) return;
    // the environment: the first keyframe is the green light's conditions, then about one a second
    const env = this.d.env;
    if (env) {
      this.envTrack.record(frame.t, env.capture, this.envTrack.size === 0);
      this.envTrack.trimBefore(this.track.startTime);
    }
  }

  clear(): void {
    this.track.clear();
    this.envTrack.clear();
  }

  sampleAt(relT: number): ReplaySample {
    return this.track.sampleAt(relT);
  }

  private sampleOpponentsAt(relT: number): ReplayOppPose[] {
    return this.track.sampleOpponents(relT);
  }

  private plan(): void {
    this.shots = planBroadcastEdit(
      this.length,
      this.style,
      (t) => this.sampleAt(t),
      (t) => this.sampleOpponentsAt(t),
      this.world,
    );
  }

  /** Diagnostics hook for verification & debugging: exposes current shot plan and occlusion state. */
  getDiagnostics(): {
    active: boolean;
    frames: number;
    length: number;
    style: DirectorStyleId;
    shotCount: number;
    shotIdx: number;
    activeShot: string;
    cameraOccluded: boolean;
    camPos: [number, number, number];
  } {
    const sh = this.shots[Math.max(0, this.shotIdx)];
    const s = this.n > 0 ? this.sampleAt(this.pt) : null;
    const occ = s ? !isSegmentClear3D(this.world, this.camPos.x, this.camPos.y, this.camPos.z, s.x, s.y + 0.72, s.z, 0.85) : false;
    return {
      active: this.active,
      frames: this.n,
      length: Number(this.length.toFixed(2)),
      style: this.style,
      shotCount: this.shots.length,
      shotIdx: this.shotIdx,
      activeShot: this.overrideType ?? (this.manualCam !== null ? MANUAL_SHOT_ORDER[this.manualCam] : sh?.type ?? 'none'),
      cameraOccluded: occ,
      camPos: [Number(this.camPos.x.toFixed(1)), Number(this.camPos.y.toFixed(1)), Number(this.camPos.z.toFixed(1))],
    };
  }

  start(): boolean {
    if (this.n < 10 || this.length < 0.3) return false;
    this.active = true;
    this.paused = false;
    this.rate = 1;
    this.pt = 0;
    this.slow = 1;
    this.occludedTimer = 0;
    this.overrideType = null;
    this.overrideReason = '';
    this.haveRig = false;
    this.prevActiveType = null;
    this.battleSlot = -1;
    this.baseNear = this.d.camera.near;
    this.baseFov = this.d.camera.fov;

    const c = this.d.car();
    this.savedCar = c ? { pos: c.position.clone(), rot: c.rotation.clone() } : null;
    if (c && this.savedCar) {
      // Cache the car's local bounding box once per car rig so re-entering replay never walks 50k+ vertices on the entry frame.
      const cached = c.userData.__replayCarBox as { x: number; yTop: number; zF: number; zR: number } | undefined;
      if (cached) {
        this.carBox = cached;
      } else {
        c.position.set(0, 0, 0); c.rotation.set(0, 0, 0); c.updateMatrixWorld(true);
        const b = new THREE.Box3().setFromObject(c);
        c.position.copy(this.savedCar.pos); c.rotation.copy(this.savedCar.rot); c.updateMatrixWorld(true);
        const cl = (v: number, lo: number, hi: number): number => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : (lo + hi) / 2);
        if (!b.isEmpty()) this.carBox = { x: cl(Math.max(-b.min.x, b.max.x), 0.75, 1.1), yTop: cl(b.max.y, 1.0, 1.75), zF: cl(b.max.z, 1.7, 2.6), zR: cl(b.min.z, -2.6, -1.7) };
        c.userData.__replayCarBox = this.carBox;
      }
    }
    this.cachedOpps = this.d.opponents?.() ?? [];
    this.replayFrame = 0;
    this.lastClearNow = true;
    this.savedOpps = this.cachedOpps.map((o) => ({
      mesh: o.mesh,
      x: o.mesh.position.x,
      y: o.mesh.position.y,
      z: o.mesh.position.z,
      rx: o.mesh.rotation.x,
      ry: o.mesh.rotation.y,
      rz: o.mesh.rotation.z,
    }));

    // the world goes back to the green light: live weather stops evolving and is driven from the recording until Esc
    const env = this.d.env;
    if (env && this.envTrack.size) {
      this.savedEnv = Float32Array.from(env.capture());
      env.freeze(true);
      this.envSnap = true;
      this.applyEnv();
    }

    this.plan();
    this.shotIdx = -1;
    this.manualCam = null;
    this.manualShown = false;
    this.manualHasAnchor = false;
    this.el.root.style.display = 'block';
    requestAnimationFrame(() => {
      this.el.top.style.height = '8vh';
      this.el.bot.style.height = '8vh';
    });
    return true;
  }

  stop(): void {
    this.active = false;
    const c = this.d.car();
    if (c && this.savedCar) {
      c.position.copy(this.savedCar.pos);
      c.rotation.copy(this.savedCar.rot);
    }
    for (const o of this.savedOpps) {
      o.mesh.position.set(o.x, o.y, o.z);
      o.mesh.rotation.set(o.rx, o.ry, o.rz);
    }
    this.savedCar = null;
    this.savedOpps = [];
    this.cachedOpps = [];
    const env = this.d.env;
    if (env && this.savedEnv) {
      env.apply(this.savedEnv, true);
      env.freeze(false);
    }
    this.savedEnv = null;
    this.el.root.style.display = 'none';
    this.el.top.style.height = '0';
    this.el.bot.style.height = '0';
    this.d.camera.near = this.baseNear;
    this.d.camera.fov = this.baseFov;
    this.d.camera.up.set(0, 1, 0);
    this.d.camera.updateProjectionMatrix();
    this.lensBarrel = 0;
    this.exposureBias = 1;
    this.sheared = false;
    this.flybyEnergy = 0;
    this.el.rec.style.display = 'none';
  }

  key(code: string): boolean {
    if (!this.active) return false;
    if (code === 'Escape') { this.stop(); return true; }
    if (code === 'Space') this.paused = !this.paused;
    else if (code === 'ArrowRight') { this.pt = Math.min(this.length, this.pt + 5); this.envSnap = true; }
    else if (code === 'ArrowLeft') { this.pt = Math.max(0, this.pt - 5); this.envSnap = true; }
    else if (code === 'BracketRight') this.rate = Math.min(4, this.rate * 2);
    else if (code === 'BracketLeft') this.rate = Math.max(0.125, this.rate / 2);
    else if (code === 'KeyG') this.cycleStyle();
    else if (code === 'KeyC') {
      this.manualCam = null;
      this.overrideType = null;
      const next = this.shots[Math.min(this.shots.length - 1, Math.max(0, this.shotIdx) + 1)];
      this.pt = next ? next.t0 : 0;
      this.envSnap = true;
    } else if (/^Digit[0-9]$/.test(code)) {
      const k = Number(code.slice(5));
      const pick = Math.min(MANUAL_SHOT_ORDER.length - 1, k === 0 ? 9 : k - 1);
      this.manualVariant = pick === this.manualCam ? this.manualVariant + 1 : 0;
      this.manualCam = pick;
      this.manualShown = false;
      this.manualHasAnchor = false;
      this.overrideType = null;
    }
    return true;
  }

  private local(s: ReplaySample, lx: number, ly: number, lz: number, out: THREE.Vector3): THREE.Vector3 {
    const c = Math.cos(s.yaw);
    const sn = Math.sin(s.yaw);
    return out.set(s.x + lx * c + lz * sn, s.y + ly, s.z - lx * sn + lz * c);
  }

  private computeRigFrame(
    type: ReplayShotType,
    shot: DirectedShot,
    u: number,
    s: ReplaySample,
    opps: ReplayOppPose[],
    anchorStart: THREE.Vector3,
    anchorEnd: THREE.Vector3,
    hasAnchor: boolean,
  ): { want: THREE.Vector3; look: THREE.Vector3; fov: number; follow: number; isStatic: boolean; rigid?: boolean } {
    const style = DIRECTOR_STYLES[this.style];
    const speed = Math.abs(s.speed);
    const fx = Math.sin(s.yaw);
    const fz = Math.cos(s.yaw);
    const lx = Math.cos(s.yaw);
    const lz = -Math.sin(s.yaw);
    const inTun = (s.flags & REPLAY_FLAG_TUNNEL) !== 0 || !!this.world.inTunnel?.(s.x, s.z);

    // Rule-of-thirds lead space: look slightly ahead of the car along its travel vector
    const leadDist = Math.min(4.8, 0.8 + speed * 0.065) * style.leadWeight;
    const want = new THREE.Vector3();
    const look = new THREE.Vector3(s.x + fx * leadDist * 0.45, s.y + 0.72, s.z + fz * leadDist * 0.45);
    let fov = 40;
    let follow = 8;
    let isStatic = false;

    switch (type) {
      case 'trackside':
      case 'apex-kerb':
      case 'crane-jib': {
        if (hasAnchor) {
          if (type === 'crane-jib') {
            const ease = u * u * (3 - 2 * u);
            want.lerpVectors(anchorStart, anchorEnd, ease);
          } else {
            want.copy(anchorStart);
          }
          const d = want.distanceTo(look);
          // lenses by the width of the frame at the car (16:9): fov = 2 atan(W / (2 d aspect)). The car (4.6 m) fills a third of a 13 m frame.
          const lens = (w: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, (2 * Math.atan(w / (3.56 * Math.max(1, d))) * 180) / Math.PI));
          if (type === 'apex-kerb') {
            look.set(s.x + fx * 0.9, s.y + 0.46, s.z + fz * 0.9);
            fov = lens(10, 22, 48);
          } else if (type === 'crane-jib') {
            look.set(s.x + fx * leadDist * 0.75, s.y + 0.85, s.z + fz * leadDist * 0.75);
            fov = lens(shot.scenic ? 40 : 24, 18, 42);
          } else if (shot.scenic) {
            // the lake vista: a wider frame (26 m) aimed a little past the car toward the water, so the lake and the horizon fill the background
            look.set(s.x + fx * leadDist * 0.5 + lx * shot.side * 3, s.y + 0.4, s.z + fz * leadDist * 0.5 + lz * shot.side * 3);
            fov = lens(26, 16, 40);
          } else {
            // Classic GT telephoto lens breathing as car streaks past camera: a tight 13 m frame, the car a third of it
            look.set(s.x + fx * leadDist * 0.5, s.y + 0.74, s.z + fz * leadDist * 0.5);
            fov = lens(18, 16, 36);
          }
          follow = 0;
          isStatic = true;
          break;
        }
        // If no static anchor was clear, fall straight into chase-dolly below!
      }
      // eslint-disable-next-line no-fallthrough
      case 'chase-dolly': {
        // Parallel broadcast camera-car tracking beside front-3/4 or rear-3/4 quarter panel
        const sweep = shot.side * (0.68 - u * 0.55);
        const ang = s.yaw + Math.PI + sweep;
        const r = 5.4 + Math.min(2.2, speed * 0.032);
        want.set(s.x + Math.sin(ang) * r, s.y + 1.28 + u * 0.34, s.z + Math.cos(ang) * r);
        look.set(s.x + fx * leadDist * 0.95, s.y + 0.78, s.z + fz * leadDist * 0.95);
        fov = 38 + Math.min(8, speed * 0.085);
        follow = 8.5;
        break;
      }
      case 'battle': {
        // Two-shot framing both player AND nearest rival!
        let bestOpp: ReplayOppPose | null = null;
        let bestD = 32;
        const held = this.battleSlot >= 0 ? opps.find((op) => op.slot === this.battleSlot) : undefined;
        const heldD = held ? Math.hypot(held.x - s.x, held.z - s.z) : Infinity;
        if (held && heldD < 48) { bestOpp = held; bestD = heldD; }
        else {
          for (const op of opps) {
            const d = Math.hypot(op.x - s.x, op.z - s.z);
            if (d < bestD) { bestD = d; bestOpp = op; }
          }
          this.battleSlot = bestOpp ? bestOpp.slot : -1;
        }
        if (bestOpp) {
          const midX = (s.x + bestOpp.x) * 0.5;
          const midY = (s.y + bestOpp.y) * 0.5 + 0.8;
          const midZ = (s.z + bestOpp.z) * 0.5;
          const back = Math.max(7.2, bestD * 0.72 + 4.5);
          const sideOff = shot.side * (3.6 + bestD * 0.22);
          want.set(midX - fx * back + lx * sideOff, midY + 2.3 + bestD * 0.08, midZ - fz * back + lz * sideOff);
          look.set(midX + fx * 2.5, midY + 0.2, midZ + fz * 2.5);
          fov = Math.max(32, Math.min(50, 34 + bestD * 0.45));
          follow = 7.5;
        } else {
          // Graceful fallback to low front-3/4 hero tracking
          const ang = s.yaw + shot.side * (0.48 - u * 0.22);
          want.set(s.x + Math.sin(ang) * 6.4, s.y + 1.25, s.z + Math.cos(ang) * 6.4);
          look.set(s.x, s.y + 0.68, s.z);
          fov = 38;
          follow = 8.5;
        }
        break;
      }
      case 'fender-brake': {
        // Tight GT/Forza wheel-arch & glowing brake-disc shot (stays tightly hugged to body = zero building clip!)
        const side = shot.side;
        this.local(s, side * 1.95, 0.44 + s.brake * 0.06, 0.92 - u * 0.55, want);
        this.local(s, side * 0.78, 0.38, 1.42, look);
        fov = 34;
        follow = 14;
        break;
      }
      case 'heli': {
        const sway = (k: number): number => Math.sin(this.pt * 0.61 + k) * 0.7 + Math.sin(this.pt * 1.37 + k * 2.1) * 0.3;
        if (shot.scenic && hasAnchor) {
          // over the lake: the camera ship holds station off the cliff (a slow drift), the car small on the road above the water
          const ease = u * u * (3 - 2 * u);
          const wy0 = this.world.waterY;
          const overWater = wy0 !== undefined && this.world.groundY(anchorStart.x, anchorStart.z) < wy0;
          if (overWater) want.lerpVectors(anchorStart, anchorEnd, ease);
          else { this.carRelative(anchorStart, shot, s, _v2); this.carRelative(anchorEnd, shot, s, want); want.lerpVectors(_v2, want, ease); }   // the bluff heli flies with the car
          want.x += sway(0) * 1.2; want.y += sway(1.7) * 0.8; want.z += sway(3.1) * 1.2;
          // over the water: the car in the upper third, the lake filling the bottom of the frame. Over land (the lake far below the
          // bluff): looking out past the car to the water, the car held inside the bottom edge.
          _v.set(s.x + fx * leadDist, s.y + 0.6, s.z + fz * leadDist);
          const wy = this.world.waterY;
          if (wy !== undefined && this.world.groundY(anchorStart.x, anchorStart.z) < wy) scenicHeliAim(want, _v, look);
          else revealAim(want, _v, lx * shot.side, lz * shot.side, SCENIC_HELI_FOV, look);
          fov = SCENIC_HELI_FOV;
          follow = 0;
          isStatic = overWater;
          if (!overWater) return { want, look, fov, follow, isStatic };   // flies with the car: no pull-in solver (the solved path is clear)
          break;
        }
        // Broadcast helicopter: high and far on the side or front quarter, a long lens, a slow orbit and a slight sway. It flies to where the
        // car will be (a second ahead), so it leads through the corners instead of trailing them.
        const ahead = this.sampleAt(this.pt + 1.1);
        const dYaw = Math.atan2(Math.sin(ahead.yaw - s.yaw), Math.cos(ahead.yaw - s.yaw));
        const heading = s.yaw + dYaw * 0.6;
        const quarter = shot.seed < 0.5 ? 0.6 : 1.25;                 // front quarter or abeam
        const baseAng = heading + shot.side * (quarter + 0.35 * u);
        const r = 82 + shot.seed * 26;
        const cx = s.x + (ahead.x - s.x) * 0.35, cz = s.z + (ahead.z - s.z) * 0.35;
        const heliAt = (off: number, out: THREE.Vector3): THREE.Vector3 => {
          const a = baseAng + off;
          const x = cx + Math.sin(a) * r, z = cz + Math.cos(a) * r;
          const top = maxObstacleTopNear(this.world, x, z, 26);
          return out.set(x, Math.max(s.y + 30 + shot.seed * 16, top + 16, this.world.groundY(x, z) + 24), z);
        };
        // a tower or a ridge in the long lens's line: first the ship swings round the car to the nearest clear bearing (downtown a climb
        // alone never clears a block); only when no bearing is clear does it climb. Looked at every 0.35 s; on a cut it starts there.
        if (this.heliSwingSnap || this.pt - this.heliSwingAt > 0.35) {
          this.heliSwingAt = this.pt;
          const clearAt = (off: number): boolean => {
            heliAt(off, _v2);
            return isSegmentClear3D(this.world, _v2.x, _v2.y + this.heliLiftT, _v2.z, s.x, s.y + 0.8, s.z, 3);   // a wide berth: a tower grazing the long lens fills half the frame
          };
          if (!clearAt(this.heliSwingT)) {
            let found = NaN;
            const sg0 = shot.side || 1;
            for (const d of [0.45, 0.9, 1.4, 2.0, 2.7]) {
              for (const sg of [sg0, -sg0]) {
                const off = this.heliSwingT + sg * d;
                if (Math.abs(off) <= 3.2 && clearAt(off)) { found = off; break; }
              }
              if (!Number.isNaN(found)) break;
            }
            if (!Number.isNaN(found)) this.heliSwingT = found;
            else if (this.pt - this.heliLiftAt > 0.35) { this.heliLiftT = Math.min(80, this.heliLiftT + 20); this.heliLiftAt = this.pt; }
          } else if (this.pt - this.heliLiftAt > 2.5 && this.heliLiftT > 0) { this.heliLiftT = Math.max(0, this.heliLiftT - 10); this.heliLiftAt = this.pt; }
        }
        if (this.heliSwingSnap) { this.heliSwing = this.heliSwingT; this.heliLift = this.heliLiftT; this.heliSwingSnap = false; }
        else {
          const step = this.frameDt * 0.75;   // a banking swing at most 0.75 rad/s, never a jump
          this.heliSwing += Math.max(-step, Math.min(step, this.heliSwingT - this.heliSwing));
        }
        heliAt(this.heliSwing, want);
        want.x += sway(0) * 1.5; want.y += sway(2.3); want.z += sway(4.1) * 1.5;
        this.heliLift += (this.heliLiftT - this.heliLift) * Math.min(1, this.frameDt * 2.2);
        want.y += this.heliLift;
        const lead = Math.min(4, speed * 0.1);   // the frame is only 24 m wide at the car: a bigger lead pushes the car to the edge
        look.set(s.x + fx * lead, s.y + 0.7, s.z + fz * lead);
        // a 24 m frame at the car: long glass from far away
        fov = Math.max(16, Math.min(30, (2 * Math.atan(26 / (3.56 * Math.max(1, want.distanceTo(look)))) * 180) / Math.PI));
        follow = 1.6;
        break;
      }
      case 'drone': {
        if (shot.scenic && hasAnchor) {
          // the coast reveal: low beside the road on the land side, rising out over the cliff edge; the aim slides from the car to the water
          const ease = u * u * (3 - 2 * u);
          // the reveal flies with the car: the solved path (placed about the shot's middle) is carried along the road
          this.carRelative(anchorStart, shot, s, _v2);
          this.carRelative(anchorEnd, shot, s, want);
          want.lerpVectors(_v2, want, ease);
          _v.set(s.x, s.y + 0.7, s.z);
          revealAim(want, _v, lx * shot.side, lz * shot.side, DRONE_REVEAL_FOV, look);
          // the aim slides from the car to the reveal (unit-length blend of the two directions, so the turn is even)
          const toCar = _v2.subVectors(_v, want).normalize();
          look.sub(want).normalize().lerp(toCar, 1 - ease).normalize().multiplyScalar(100).add(want);
          fov = DRONE_REVEAL_FOV;
          follow = 0;
          return { want, look, fov, follow, isStatic: false };              // flies with the car: no pull-in solver (the solved path is clear)
        }
        const move = shot.variant ?? 0;
        const safeY = (x: number, z: number, y: number): number => {
          const target = Math.max(y, maxObstacleTopNear(this.world, x, z, 24) + 12, this.world.groundY(x, z) + 14);
          if (!this.droneFloorInit) { this.droneFloorY = target; this.droneFloorInit = true; }
          else {
            const k = target > this.droneFloorY ? 1 - Math.exp(-this.frameDt * 2.4) : 1 - Math.exp(-this.frameDt * 0.7);
            this.droneFloorY += (target - this.droneFloorY) * k;
          }
          return Math.max(y, this.droneFloorY);
        };
        if (move === 0) {
          // top-down: straight over the car, a little ahead, slowly climbing and turning with it
          const h = 34 + u * 14;
          const px = s.x + fx * (4 + speed * 0.12), pz = s.z + fz * (4 + speed * 0.12);
          want.set(px - fx * 0.6, safeY(px, pz, s.y + h), pz - fz * 0.6);
          look.set(px, s.y, pz);
          fov = 46;
          follow = 4;
        } else if (move === 1) {
          // high three-quarter reveal: from behind and above, rising and pushing past the car as it runs on
          const back = 26 - u * 20, h = 14 + u * 22;
          const px = s.x - fx * back + lx * shot.side * 14, pz = s.z - fz * back + lz * shot.side * 14;
          want.set(px, safeY(px, pz, s.y + h), pz);
          // aimed just ahead of the car (a long lead tipped it out of the bottom of the frame as the drone climbed)
          look.set(s.x + fx * (2 + u * 5), s.y + 0.5, s.z + fz * (2 + u * 5));
          fov = 46;
          follow = 5;
        } else {
          // corner sweep: the drone swings across the corner as the car goes through it, high and wide
          const ang = s.yaw + Math.PI * 0.5 * shot.side + (u - 0.5) * 1.6 * shot.side;
          const px = s.x + Math.sin(ang) * 30, pz = s.z + Math.cos(ang) * 30;
          want.set(px, safeY(px, pz, s.y + 24 - u * 6), pz);
          look.set(s.x + fx * 4, s.y + 0.5, s.z + fz * 4);
          fov = 42;
          follow = 2.6;
        }
        break;
      }
      case 'dashcam': {
        // an action cam bolted to the car: rides the body rigidly (pitch, roll, every bump), a fisheye lens
        const car = this.d.car();
        const B = this.carBox;
        const sd = shot.side >= 0 ? 1 : -1;
        const mount = shot.variant ?? 0;
        const p = this.dashP, q = this.dashQ;
        if (mount === 0) { p.set(0, B.yTop * 0.74 + 0.08, B.zF * 0.42); q.set(0, B.yTop * 0.55, B.zF + 30); }
        else if (mount === 1) { p.set(0, B.yTop + 0.13, -0.15); q.set(0, B.yTop * 0.75, 30); }
        else if (mount === 2) { p.set(sd * (B.x + 0.1), B.yTop * 0.68, B.zF * 0.36); q.set(sd * B.x * 0.75, 0.5, B.zR - 7); }
        else if (mount === 3) { p.set(0, B.yTop * 0.42, B.zR - 0.07); q.set(0, B.yTop * 0.4, B.zR - 30); }
        else { p.set(sd * (B.x + 0.24), 0.3, -0.05); q.set(sd * B.x * 0.9, 0.34, B.zF * 0.66); }
        if (car) {
          car.updateMatrixWorld();
          want.copy(p).applyMatrix4(car.matrixWorld);
          look.copy(q).applyMatrix4(car.matrixWorld);
          this.dashUp.set(0, 1, 0).transformDirection(car.matrixWorld);
        } else {
          this.local(s, p.x, p.y, p.z, want);
          this.local(s, q.x, q.y, q.z, look);
          this.dashUp.set(0, 1, 0);
        }
        fov = 84;                                                       // ~118 deg across a 16:9 frame
        follow = 0;
        return { want, look, fov, follow, isStatic: false, rigid: true };
      }
      case 'tunnel-chase': {
        // Tight low-slung chase camera guaranteed clear inside tunnels & narrow street canyons
        const dist = inTun ? 4.4 : 4.9;
        const h = inTun ? 1.25 : 1.45;
        want.set(s.x - fx * dist + lx * shot.side * 0.85, s.y + h, s.z - fz * dist + lz * shot.side * 0.85);
        look.set(s.x + fx * 6.0, s.y + 0.78, s.z + fz * 6.0);
        fov = 50 + Math.min(10, speed * 0.12);
        follow = 10;
        break;
      }
    }

    if (!isStatic && type !== 'heli' && type !== 'drone') {
      want.copy(resolveClearMovingCamera(this.world, s.x, s.y, s.z, want, type === 'fender-brake' ? 0.28 : 0.7, inTun));
    }

    return { want, look, fov, follow, isStatic };
  }

  /**
   * A coast shot's solved camera point (placed about the shot's middle sample) carried with the car: the same offset in the car's frame,
   * turned with its heading, kept 5 m over the ground.
   */
  private carRelative(p: THREE.Vector3, shot: DirectedShot, s: ReplaySample, out: THREE.Vector3): THREE.Vector3 {
    const m = this.sampleAt((shot.t0 + shot.t1) * 0.5);
    const dyaw = s.yaw - m.yaw, c = Math.cos(dyaw), sn = Math.sin(dyaw);
    const dx = p.x - m.x, dz = p.z - m.z;
    out.set(s.x + dx * c + dz * sn, p.y - m.y + s.y, s.z - dx * sn + dz * c);
    out.y = Math.max(out.y, this.world.groundY(out.x, out.z) + 5);
    return out;
  }

  /** drives the world's weather / time of day from the recording at the playhead */
  private applyEnv(): void {
    const env = this.d.env;
    if (!env || !this.savedEnv) { this.envSnap = false; return; }
    const v = this.envTrack.sampleAt(this.startTime + this.pt);
    if (v) env.apply(v, this.envSnap);
    this.envSnap = false;
  }

  private applyLivePose(s: ReplaySample, opps: ReplayOppPose[], stepDt: number): void {
    type CarUpdate = (sp: number, st: number, dt: number, lights?: boolean, brake?: number, wetNight?: number, wheelComp?: readonly [number, number, number, number], wheelSpeed?: readonly number[], brakeHeat?: readonly number[]) => void;
    const car = this.d.car();
    if (car) {
      const fl = this.d.floorAt ? this.d.floorAt(s.x, s.z, s.yaw, s.y) : -Infinity;
      car.position.set(s.x, Number.isFinite(fl) ? Math.max(s.y, fl) : s.y, s.z);
      car.rotation.order = 'YXZ';
      car.rotation.set(s.pitch, s.yaw, s.roll);
      // the recorded steer, lights, brake, wet/night AND the four wheels' suspension travel, so wheels, arms and dampers stay joined; the travel is
      // re-seated on the road under the body as it is drawn now (the floor clamp and the interpolation move it), so no tyre floats or sinks
      const wt = this.d.wheelTravel ? this.d.wheelTravel(car, (car.userData.__replayTravel as number[] | undefined) ?? (car.userData.__replayTravel = [0, 0, 0, 0])) : s.wheelComp;
      (car.userData.update as CarUpdate | undefined)?.(s.speed, s.steerAngle, stepDt, (s.flags & REPLAY_FLAG_HEADLIGHTS) !== 0 || s.wetNight > 0.25, s.brake, s.wetNight, wt as readonly [number, number, number, number] | undefined, s.wheelSpeed, s.brakeHeat);
    }
    if (!opps.length) return;
    const live = this.cachedOpps.length ? this.cachedOpps : (this.d.opponents?.() ?? []);
    const camX = this.camPos.x, camZ = this.camPos.z;
    for (const p of opps) {
      const src = live[p.slot];
      if (!src) continue;
      const m = src.mesh;
      const dx = p.x - camX, dz = p.z - camZ;
      const nearCam = m.visible && (dx * dx + dz * dz) < 75 * 75;
      const ofl = nearCam && this.d.floorAt ? this.d.floorAt(p.x, p.z, p.yaw, p.y) : -Infinity;
      m.position.set(p.x, Number.isFinite(ofl) ? Math.max(p.y, ofl) : p.y, p.z);
      m.rotation.order = 'YXZ';
      m.rotation.set(p.pitch, p.yaw, p.roll);
      const owt = nearCam && this.d.wheelTravel
        ? this.d.wheelTravel(m, (m.userData.__replayTravel as number[] | undefined) ?? (m.userData.__replayTravel = [0, 0, 0, 0]))
        : p.wheelComp ?? undefined;
      (m.userData.update as CarUpdate | undefined)?.(p.speed, p.steer, stepDt, p.wetNight > 0.25, p.brake, p.wetNight, owt as readonly [number, number, number, number] | undefined);
    }
  }

  step(dt: number): void {
    if (!this.active || this.n < 2) return;
    // the real frame time: the samples are already smooth, a low-passed clock only made the playhead surge after every hitch
    const playDt = this.paused ? 0 : Math.min(Math.max(dt, 0), 0.1);
    if (!this.paused) this.t += playDt;

    // Only apply dramatic slow-mo on genuine high-impact crashes (>= 0.78), never on ordinary driving or minor kerb taps
    const curS = this.sampleAt(this.pt);
    const nextS = this.sampleAt(this.pt + 0.35);
    const heavyCrash = curS.hit >= 0.78 || nextS.hit >= 0.78;
    this.slow += ((heavyCrash ? 0.35 : 1) - this.slow) * Math.min(1, playDt * 4.5);

    if (!this.paused) this.pt += playDt * this.rate * this.slow;
    if (this.pt >= this.length) {
      // loop: back to the start, the start's weather and light included
      this.pt = 0;
      this.shotIdx = -1;
      this.overrideType = null;
      this.envSnap = true;
    }
    if (this.envSnap) this.shotIdx = -1;
    this.applyEnv();

    const s = this.currentSample = this.sampleAt(this.pt);
    const opps = this.sampleOpponentsAt(this.pt);
    const stepDt = this.paused ? 0 : playDt * this.rate * this.slow;
    this.applyLivePose(s, opps, stepDt);

    if (!this.shots.length) this.plan();
    const previous = this.shots[this.shotIdx];
    let idx = previous && this.pt >= previous.t0 && this.pt < previous.t1 ? this.shotIdx : this.shots.findIndex((x) => this.pt >= x.t0 && this.pt < x.t1);
    if (idx < 0) idx = Math.max(0, this.shots.length - 1);
    const baseShot = this.shots[idx];

    const cutNow = idx !== this.shotIdx || (this.manualCam !== null && !this.manualShown);
    this.cameraCut = cutNow;
    this.frameDt = playDt;
    if (cutNow) {
      this.flybyEnergy = 0;
      this.heliLift = this.heliLiftT = 0;
      this.heliLiftAt = -1e9;
      this.heliSwing = this.heliSwingT = 0;
      this.heliSwingAt = -1e9;
      this.heliSwingSnap = true;
      this.droneFloorInit = false;
      this.shotIdx = idx;
      this.manualShown = this.manualCam !== null;
      this.battleSlot = -1;
      this.occludedTimer = 0;
      this.overrideType = null;
      this.overrideReason = '';
      if (this.manualCam !== null) {
        const mType = MANUAL_SHOT_ORDER[this.manualCam];
        if (mType === 'trackside' || mType === 'apex-kerb' || mType === 'crane-jib') {
          const samples: ReplaySample[] = [];
          const wEnd = Math.min(this.length, this.pt + 4.0);
          for (let k = 0; k < 7; k++) samples.push(this.sampleAt(this.pt + ((wEnd - this.pt) * k) / 6));
          const solved = solveStaticRigAnchor(this.world, mType, samples, baseShot.side, baseShot.seed);
          if (solved) {
            this.manualAnchor.copy(solved.start);
            this.manualAnchorEnd.copy(solved.end);
            this.manualHasAnchor = true;
          } else {
            this.manualHasAnchor = false;
          }
          this.manualAnchorShotIdx = idx;
        }
      }
    }
    if (this.manualCam === null) this.manualShown = false;

    let activeType: ReplayShotType =
      this.overrideType ?? (this.manualCam !== null ? MANUAL_SHOT_ORDER[this.manualCam] : baseShot.type);
    // an aerial picked by hand while the car is under the rock would film the hillside: the low chase until it comes out
    if ((activeType === 'heli' || activeType === 'drone') && ((s.flags & REPLAY_FLAG_TUNNEL) !== 0 || !!this.world.inTunnel?.(s.x, s.z))) activeType = 'tunnel-chase';
    const useManualAnchor = this.manualCam !== null && this.manualAnchorShotIdx === idx;
    const anchorStart = useManualAnchor ? this.manualAnchor : baseShot.anchor;
    const anchorEnd = useManualAnchor ? this.manualAnchorEnd : baseShot.anchorEnd;
    const hasAnchor = useManualAnchor ? this.manualHasAnchor : baseShot.hasAnchor;

    const u = Math.max(0, Math.min(1, (this.pt - baseShot.t0) / Math.max(0.05, baseShot.t1 - baseShot.t0)));
    // a manual pick of another camera type: the planned shot's coast anchor and move are not its own (the key pressed again steps the drone move / cam mount)
    const rigShot: DirectedShot = this.manualCam !== null && activeType !== baseShot.type
      ? { ...baseShot, scenic: 0, variant: this.manualVariant % (activeType === 'drone' ? DRONE_MOVES.length : DASH_MOUNTS.length) }
      : baseShot;
    let rig = this.computeRigFrame(activeType, rigShot, u, s, opps, anchorStart, anchorEnd, hasAnchor && (useManualAnchor || rigShot === baseShot || !baseShot.scenic));

    // Live mid-shot 3D occlusion watchdog: evaluate immediately on cuts and every 4th frame (~15 Hz) mid-shot
    // so Replay avoids 60 Hz building+foliage raywalks while still cutting clear within 0.14s if occluded!
    this.replayFrame++;
    const clearNow = (this.cameraCut || (this.replayFrame & 3) === 0 || !this.lastClearNow)
      ? (this.lastClearNow = isSegmentClear3D(this.world, rig.want.x, rig.want.y, rig.want.z, s.x, s.y + 0.72, s.z, 0.85))
      : this.lastClearNow;
    if (!clearNow) {
      this.occludedTimer += playDt;
      // (the heli gets a moment to swing or climb clear; it opens on its best bearing, so a shot that opens blocked has none: never open on a wall)
      const patience = activeType === 'heli' ? (this.cameraCut ? 0 : 0.45) : 0.14;
      if (this.occludedTimer > patience && !this.overrideType && activeType !== 'tunnel-chase' && activeType !== 'fender-brake' && activeType !== 'dashcam') {
        const inTun = (s.flags & REPLAY_FLAG_TUNNEL) !== 0 || !!this.world.inTunnel?.(s.x, s.z);
        this.overrideType = inTun ? 'tunnel-chase' : 'chase-dolly';
        this.cameraCut = true;
        this.overrideReason = 'LOS RECOVERY CUT';
        this.occludedTimer = 0;
        rig = this.computeRigFrame(this.overrideType, baseShot, u, s, opps, anchorStart, anchorEnd, false);
        this.camPos.copy(rig.want);
        this.camLook.copy(rig.look);
        this.fov = rig.fov;
      }
    } else {
      this.occludedTimer = Math.max(0, this.occludedTimer - playDt * 2);
    }

    // Any camera-type change (director cut, manual key, tunnel fallback, LOS recovery) is a hard cut — snap body AND lens.
    if (this.prevActiveType !== null && activeType !== this.prevActiveType) this.cameraCut = true;
    this.prevActiveType = activeType;

    // A rig whose target jumps inside a shot (the battle rival lost and the two-shot falling back to the hero angle, the clear-camera
    // solver mirroring or pulling in past a facade) is a new camera, not a camera move. Easing toward it swooped
    // the body across the street and ramped the lens at the zoom limit for a second or more: the "zoom" after some cuts. Cut to it.
    // (Use a short 0.15s debounce so post-cut snaps still fire immediately without strobing at a colonnade; catch large FOV jumps even on heli/dashcam.)
    this.sinceCut += playDt;
    if (!this.cameraCut && this.haveRig && this.sinceCut > 0.15) {
      const adv = playDt * this.rate * this.slow;                       // replay seconds this frame: continuous rigs move with them
      const fovDelta = Math.abs(rig.fov - this.prevRigFov);
      if (!rig.isStatic && activeType !== 'heli' && activeType !== 'drone' && fovDelta > 10 + 70 * adv) {
        this.cameraCut = true;
      } else if (activeType !== 'heli' && activeType !== 'dashcam') {
        const cx = rig.isStatic ? 0 : s.x - this.prevRigCar.x;
        const cy = rig.isStatic ? 0 : s.y - this.prevRigCar.y;
        const cz = rig.isStatic ? 0 : s.z - this.prevRigCar.z;
        const jump = Math.hypot(rig.want.x - this.prevRigWant.x - cx, rig.want.y - this.prevRigWant.y - cy, rig.want.z - this.prevRigWant.z - cz);
        if (jump > 2.5 + 40 * adv || fovDelta > 6 + 60 * adv) this.cameraCut = true;
      }
    }
    if (this.cameraCut) this.sinceCut = 0;
    this.prevRigWant.copy(rig.want);
    this.prevRigCar.set(s.x, s.y, s.z);
    this.prevRigFov = rig.fov;
    this.haveRig = true;

    const styleMeta = DIRECTOR_STYLES[this.style];
    // On choppy frame rates (> 35 ms), cap per-frame camera damping step so panning never lunges or snaps violently
    const camDt = Math.min(playDt, 0.05);
    const carP = _carP.set(s.x, s.y, s.z);
    if (this.cameraCut) {
      // Snap cleanly on broadcast cuts — never swoop across the city!
      this.camPos.copy(rig.want);
      this.camLook.copy(rig.look);
      this.fov = rig.fov;
    } else if (this.legacySmooth) {
      if (rig.follow === 0) this.camPos.copy(rig.want);
      else this.camPos.lerp(rig.want, Math.min(0.45, 1 - Math.exp(-camDt * rig.follow)));
      this.camLook.lerp(rig.look, Math.min(0.45, 1 - Math.exp(-camDt * styleMeta.panLag)));
      // Smooth lens motion between cuts without jarring mid-shot snap zooms; real cuts already snap this.fov above.
      const lensStep = (rig.fov - this.fov) * (1 - Math.exp(-camDt * 6));
      const limit = camDt * 24;
      this.fov += Math.max(-limit, Math.min(limit, lensStep));
    } else {
      // The rigs ease in the car's frame. Easing the world position toward a target running at 50 m/s left the camera metres behind it,
      // and how many metres changed with every frame's length (a 33 ms frame closes more of the gap than a 16 ms one): the car shook in
      // the frame on every uneven frame. Here the car's own motion (already smooth) is carried exactly; only the offset eases.
      if (rig.rigid || rig.follow === 0) this.camOff.subVectors(rig.want, carP);
      else this.camOff.lerp(_v.subVectors(rig.want, carP), Math.min(0.45, 1 - Math.exp(-camDt * rig.follow)));
      if (rig.rigid) this.lookOff.subVectors(rig.look, carP);
      else this.lookOff.lerp(_v.subVectors(rig.look, carP), Math.min(0.5, 1 - Math.exp(-camDt * styleMeta.panLag)));
      this.camPos.addVectors(carP, this.camOff);
      this.camLook.addVectors(carP, this.lookOff);
      // the lens: real cuts snap this.fov immediately above; within a shot, track smoothly without jarring mid-shot zoom snaps or yo-yo lag
      const fixed = rig.isStatic || rig.rigid;
      const lensStep = (rig.fov - this.fov) * (1 - Math.exp(-camDt * (fixed ? 12 : 6)));
      const limit = camDt * (fixed ? 48 : 22);
      this.fov += Math.max(-limit, Math.min(limit, lensStep));
    }
    if (this.cameraCut || this.legacySmooth) { this.camOff.subVectors(this.camPos, carP); this.lookOff.subVectors(this.camLook, carP); }

    const cam = this.d.camera;
    cam.position.copy(this.camPos);
    const onboard = activeType === 'dashcam';
    this.lensBarrel = onboard ? 0.3 : 0;
    const shakeScale = dt > 0.04 ? Math.max(0.15, 1 - (dt - 0.04) * 14) : 1; // suppress high-frequency shake aliasing on choppy frames
    if (onboard) {
      // mount vibration: speed and road roughness (the suspension's own movement), a buzz the frame rate aliases like a real action cam's
      const wc = s.wheelComp;
      const rough = wc ? Math.abs(wc[0] - this.dashPrevComp[0]) + Math.abs(wc[1] - this.dashPrevComp[1]) + Math.abs(wc[2] - this.dashPrevComp[2]) + Math.abs(wc[3] - this.dashPrevComp[3]) : 0;
      if (wc) for (let k = 0; k < 4; k++) this.dashPrevComp[k] = wc[k];
      this.dashRough += (Math.min(0.2, rough + s.hit * 0.1) - this.dashRough) * Math.min(1, playDt * 8);
      const sp = Math.abs(s.speed), tt = this.pt;
      const amp = (0.0012 + sp * 0.00005) * (1 + this.dashRough * 40) * (this.paused ? 0 : 1) * shakeScale;
      cam.position.x += (Math.sin(tt * 97.1) * 0.6 + Math.sin(tt * 151.7 + 1.1) * 0.4) * amp;
      cam.position.y += (Math.sin(tt * 83.3 + 0.4) * 0.6 + Math.sin(tt * 173.9) * 0.4) * amp * 1.4;
      cam.position.z += Math.sin(tt * 119.3 + 2.2) * amp * 0.5;
      cam.up.copy(this.dashUp);
      // auto exposure that lags: blown out for a moment after the cut and at a tunnel exit, dark at a tunnel entry
      const tun = (s.flags & REPLAY_FLAG_TUNNEL) !== 0;
      if (this.cameraCut) { this.exposureBias = 1.45; this.dashTunnel = tun; }
      else if (tun !== this.dashTunnel) { this.exposureBias = tun ? 0.5 : 2.1; this.dashTunnel = tun; }
      this.exposureBias += (1 - this.exposureBias) * (1 - Math.exp(-playDt * 1.7));
    } else {
      cam.up.set(0, 1, 0);
      this.exposureBias = 1;
      this.dashRough = 0;
    }
    if (activeType !== 'heli' && activeType !== 'fender-brake' && !onboard) {
      // Aerodynamic close-pass wake buffeting: when the player car or any rival blasts close past a trackside,
      // kerb, jib, or low dolly lens, bow-wave pressure punches the tripod & trails off in turbulent slipstream!
      const isStaticRig = activeType === 'trackside' || activeType === 'apex-kerb' || activeType === 'crane-jib';
      const maxWakeD = isStaticRig ? 18 : 11;
      let peakWake = 0;
      let peakSide = this.flybySide;
      const evalWake = (cx: number, cy: number, cz: number, yaw: number, spRaw: number) => {
        const sp = Math.abs(spRaw);
        if (sp < 12) return;
        const rx = this.camPos.x - cx, ry = this.camPos.y - (cy + 0.7), rz = this.camPos.z - cz;
        const d = Math.hypot(rx, ry * 1.35, rz);
        if (d > maxWakeD) return;
        const fxC = Math.sin(yaw) * (spRaw >= 0 ? 1 : -1);
        const fzC = Math.cos(yaw) * (spRaw >= 0 ? 1 : -1);
        // Dot along car's travel: <0 means car is approaching, ~0 abeam, >0 trailing wake slamming the camera!
        const behind = (-rx * fxC - rz * fzC) / Math.max(1.0, d);
        const wakeEnv = behind < -0.55 ? 0 : behind < 0.0 ? (behind + 0.55) / 0.55 : Math.max(0.25, 1.0 - behind * 0.45);
        const prox = Math.max(0, 1 - d / maxWakeD);
        const spK = Math.min(2.0, Math.pow(sp / 42, 1.85));
        const rigMul = isStaticRig ? 1.35 : 0.72;
        const w = Math.min(1.0, prox * prox * spK * wakeEnv * rigMul * 1.6);
        if (w > peakWake) {
          peakWake = w;
          peakSide = (rx * fzC - rz * fxC) >= 0 ? 1 : -1;
        }
      };
      if (!this.paused) {
        evalWake(s.x, s.y, s.z, s.yaw, s.speed);
        for (const op of opps) evalWake(op.x, op.y, op.z, op.yaw, op.speed);
      }
      if (peakWake > this.flybyEnergy) {
        this.flybyEnergy += (peakWake - this.flybyEnergy) * Math.min(1, playDt * 22);
        this.flybySide = peakSide;
      } else {
        this.flybyEnergy *= Math.exp(-playDt * 5.2);
        if (this.flybyEnergy < 0.002) this.flybyEnergy = 0;
      }

      // Subtle low-frequency broadcast camera breathing (eliminates 39/53 rad/s high-frequency aliasing jitter!)
      const speed = Math.abs(s.speed);
      const prox = 1 / Math.max(1, this.camPos.distanceTo(this.camLook) * 0.08);
      const baseAmp = speed * 0.00008 * styleMeta.shakeScale * shakeScale * (activeType === 'apex-kerb' ? 1.8 : 1.0) * (0.4 + prox);
      const wakeAmp = this.flybyEnergy * 0.095 * shakeScale * (activeType === 'apex-kerb' ? 1.35 : 1.0);
      const tt = this.t;
      cam.position.x += Math.sin(tt * 3.1) * baseAmp + (Math.sin(tt * 37.3) * 0.6 + Math.sin(tt * 61.9 + 1.3) * 0.4) * wakeAmp;
      cam.position.y += Math.sin(tt * 4.3) * baseAmp + (Math.cos(tt * 43.1 + 0.7) * 0.6 + Math.sin(tt * 71.3) * 0.4) * wakeAmp * 0.85;
      cam.position.z += Math.sin(tt * 29.7 + 2.1) * wakeAmp * 0.35;
      // Directional bow-wave tilt jolt as the car punches past abeam
      const rollTilt = this.flybyEnergy * 0.028 * this.flybySide * shakeScale * (0.45 + 0.55 * Math.sin(tt * 23.7));
      cam.up.set(rollTilt, 1, 0).normalize();
    } else if (!onboard) {
      this.flybyEnergy = 0;
    }
    cam.lookAt(this.camLook);
    const near = onboard ? 0.05 : cam.position.distanceTo(this.camLook) < 5 ? 0.075 : 0.35;
    // the action cam's rolling shutter: on a bump the frame skews a little (rows read out at different times), a shear in the projection
    const shear = onboard && !this.paused ? this.dashRough * 0.5 * Math.sin(this.pt * 61.0) : 0;
    if (cam.near !== near || this.cameraCut || Math.abs(cam.fov - this.fov) > 0.03 || shear !== 0 || this.sheared) {
      cam.near = near;
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
      if (shear !== 0) {
        cam.projectionMatrix.elements[4] = shear * cam.projectionMatrix.elements[5] * 0.08;
        cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
      }
      this.sheared = shear !== 0;
    }

    this.updateUi(activeType, rigShot, s);
  }

  private updateUi(type: ReplayShotType, shot: DirectedShot, s: ReplaySample): void {
    const e = this.el;
    const styleMeta = DIRECTOR_STYLES[this.style];
    // the overlay is written only when its text changes (it was re-parsed and laid out every frame)
    const fill = `scaleX(${(this.pt / Math.max(0.01, this.length)).toFixed(4)})`;     // a transform: no layout
    if (fill !== this.uiLast.fill) { this.uiLast.fill = fill; e.fill.style.transform = fill; }
    const mm = Math.floor(this.pt / 60);
    const ss = (this.pt % 60).toFixed(1).padStart(4, '0');
    const kmh = Math.round(Math.abs(s.speed) * 3.6);
    const gearStr = s.speed < -0.5 ? 'R' : s.gear <= 0 ? 'N' : String(s.gear);
    const badges: string[] = [];
    if (s.brake > 0.35) badges.push('<span style="color:#ff5252">BRK</span>');
    if ((s.flags & REPLAY_FLAG_DRIFT) !== 0 || Math.abs(s.latSpeed) > 3.2) badges.push('<span style="color:#00daf3">DRIFT</span>');
    if (this.rate !== 1) badges.push(`${this.rate}x`);
    if (this.slow < 0.8) badges.push('SLOW-MO');

    const styleTxt = `DIRECTOR · ${styleMeta.label}`;
    if (styleTxt !== this.uiLast.style) { this.uiLast.style = styleTxt; e.styleBtn.textContent = styleTxt; }
    const tower =
      `<div style="opacity:.72;font-size:11px;letter-spacing:.12em">${this.d.lapInfo() || 'FREE ROAM'}</div>` +
      `<div style="display:flex;justify-content:space-between;align-items:baseline;gap:14px;margin-top:2px">` +
      `<span style="font-size:18px;font-weight:800">${kmh} <span style="font-size:11px;opacity:.75">km/h</span></span>` +
      `<span style="color:#ffd166;font-weight:800">G${gearStr}</span>` +
      `<span style="opacity:.85">${mm}:${ss}</span></div>` +
      `<div style="opacity:.72;font-size:10px;letter-spacing:.08em;margin-top:3px">${styleMeta.council}${badges.length ? ' · ' + badges.join(' · ') : ''}${this.paused ? ' · PAUSED' : ''}</div>`;

    if (tower !== this.uiLast.tower) { this.uiLast.tower = tower; e.tower.innerHTML = tower; }
    const focalEq = Math.round(24 / Math.max(0.15, Math.tan((this.fov * Math.PI) / 360)));
    const v = shot.variant ?? 0;
    const label = type === 'drone' ? `${SHOT_LABEL[type]} · ${shot.scenic ? 'COAST REVEAL' : DRONE_MOVES[v % DRONE_MOVES.length]}`
      : type === 'dashcam' ? `${SHOT_LABEL[type]} · ${DASH_MOUNTS[v % DASH_MOUNTS.length]}`
      : SHOT_LABEL[type];
    const lensTxt = type === 'dashcam' ? 'FISHEYE 118°' : `${focalEq}mm`;
    const camTxt = `CAM ${this.shotIdx + 1} · ${label} · ${lensTxt}`;
    if (camTxt !== this.uiLast.cam) { this.uiLast.cam = camTxt; e.cam.textContent = camTxt; }
    // the action cam's own overlay: a recording dot and a running clock, small, top right
    const recOn = type === 'dashcam';
    if (recOn !== this.uiLast.rec) { this.uiLast.rec = recOn; e.rec.style.display = recOn ? 'block' : 'none'; }
    if (recOn) {
      const clock = 14 * 3600 + 32 * 60 + Math.floor(this.pt);
      const rt = `${String(Math.floor(clock / 3600)).padStart(2, '0')}:${String(Math.floor(clock / 60) % 60).padStart(2, '0')}:${String(clock % 60).padStart(2, '0')}`;
      if (rt !== this.uiLast.recTime) { this.uiLast.recTime = rt; e.recTime.textContent = rt; }
      const dot = Math.floor(this.pt * 1.6) % 2 === 0 ? '1' : '0.25';
      if (dot !== this.uiLast.recDot) { this.uiLast.recDot = dot; e.recDot.style.opacity = dot; }
    }
    const reason = this.overrideReason || (this.manualCam !== null ? 'MANUAL LOCK' : shot.reason);
    if (reason !== this.uiLast.reason) { this.uiLast.reason = reason; e.reason.textContent = reason; }
  }
}
