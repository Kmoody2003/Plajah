// Frame-Accurate Broadcast Replay Engine & Gran Turismo / Forza Camera Director
//
// Records 1:1 vehicle dynamics (exact body pose, true steered wheel angle, brake & rotor glow,
// headlights/wetness, drift/airborne/tunnel/discontinuity flags, RPM, gear, and synchronized
// full-pose opponents) and plays them back via Plajah's Council-guided Replay Director
// (replayDirector.ts) with 3D building/terrain LOS verification and live occlusion recovery.
import * as THREE from 'three';
import {
  DIRECTOR_STYLES,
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
  floorAt?: (x: number, z: number, yaw: number) => number;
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
}

const STYLE_CYCLE: DirectorStyleId[] = ['gt', 'forza', 'auteur'];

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
  private haveRig = false;
  private sinceCut = 0;
  /** the battle shot's rival, held for the whole shot (switching to whoever was nearest swung the two-shot and its lens mid-shot) */
  private battleSlot = -1;

  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private fov = 40;
  private slow = 1;
  private t = 0;
  private baseNear = 1;
  private baseFov = 55;
  private world: DirectorWorld;
  private uiLast = { fill: '', style: '', tower: '', cam: '', reason: '' };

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
    };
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
      <div data-r="hint" style="position:absolute;left:26px;bottom:calc(8vh + 5px);font:500 11px Inter,sans-serif;opacity:.78;letter-spacing:.05em">Space pause · ← → seek 5s · [ ] speed · G director style · C next cut · 1-8 pick camera · Esc return</div>`;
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
    this.battleSlot = -1;
    this.baseNear = this.d.camera.near;
    this.baseFov = this.d.camera.fov;

    const c = this.d.car();
    this.savedCar = c ? { pos: c.position.clone(), rot: c.rotation.clone() } : null;
    this.savedOpps = (this.d.opponents?.() ?? []).map((o) => ({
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
    this.d.camera.updateProjectionMatrix();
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
    } else if (/^Digit[1-8]$/.test(code)) {
      this.manualCam = Number(code.slice(5)) - 1;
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
  ): { want: THREE.Vector3; look: THREE.Vector3; fov: number; follow: number; isStatic: boolean } {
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
          if (type === 'apex-kerb') {
            look.set(s.x + fx * 0.9, s.y + 0.46, s.z + fz * 0.9);
            fov = Math.max(24, Math.min(48, 50 - d * 0.52));
          } else if (type === 'crane-jib') {
            look.set(s.x + fx * leadDist * 0.75, s.y + 0.85, s.z + fz * leadDist * 0.75);
            fov = Math.max(22, Math.min(44, 46 - d * 0.25));
          } else {
            // Classic GT telephoto lens breathing as car streaks past camera
            look.set(s.x + fx * leadDist * 0.5, s.y + 0.74, s.z + fz * leadDist * 0.5);
            fov = Math.max(12, Math.min(34, 430 / Math.max(12, d + 9)));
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
        fov = 42 + Math.min(10, speed * 0.11);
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
        // Broadcast helicopter sweeping smoothly above downtown skyline (auto-elevated above surrounding roofs)
        const ang = s.yaw + Math.PI + shot.side * (0.78 - u * 1.28);
        const r = 46 - u * 11;
        const rawX = s.x + Math.sin(ang) * r;
        const rawZ = s.z + Math.cos(ang) * r;
        const obstacleTop = maxObstacleTopNear(this.world, rawX, rawZ, 22);
        const h = Math.max(s.y + 34 - u * 6, obstacleTop + 14);
        want.set(rawX, h, rawZ);
        look.set(s.x + fx * 12, s.y + 0.8, s.z + fz * 12);
        fov = 32;
        follow = 3.2;
        break;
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

    if (!isStatic) {
      want.copy(resolveClearMovingCamera(this.world, s.x, s.y, s.z, want, type === 'fender-brake' ? 0.28 : 0.7, inTun));
    }

    return { want, look, fov, follow, isStatic };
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
    type CarUpdate = (sp: number, st: number, dt: number, lights?: boolean, brake?: number, wetNight?: number, wheelComp?: readonly [number, number, number, number]) => void;
    const car = this.d.car();
    if (car) {
      const fl = this.d.floorAt ? this.d.floorAt(s.x, s.z, s.yaw) : -Infinity;
      car.position.set(s.x, Number.isFinite(fl) ? Math.max(s.y, fl) : s.y, s.z);
      car.rotation.order = 'YXZ';
      car.rotation.set(s.pitch, s.yaw, s.roll);
      // the recorded steer, lights, brake, wet/night AND the four wheels' suspension travel, so wheels, arms and dampers stay joined
      (car.userData.update as CarUpdate | undefined)?.(s.speed, s.steerAngle, stepDt, (s.flags & REPLAY_FLAG_HEADLIGHTS) !== 0 || s.wetNight > 0.25, s.brake, s.wetNight, s.wheelComp);
    }
    if (!opps.length) return;
    const live = this.d.opponents?.() ?? [];
    for (const p of opps) {
      const src = live[p.slot];
      if (!src) continue;
      const m = src.mesh;
      const ofl = this.d.floorAt ? this.d.floorAt(p.x, p.z, p.yaw) : -Infinity;
      m.position.set(p.x, Number.isFinite(ofl) ? Math.max(p.y, ofl) : p.y, p.z);
      m.rotation.order = 'YXZ';
      m.rotation.set(p.pitch, p.yaw, p.roll);
      (m.userData.update as CarUpdate | undefined)?.(p.speed, p.steer, stepDt, p.wetNight > 0.25, p.brake, p.wetNight, p.wheelComp ?? undefined);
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
    if (cutNow) {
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

    const activeType: ReplayShotType =
      this.overrideType ?? (this.manualCam !== null ? MANUAL_SHOT_ORDER[this.manualCam] : baseShot.type);
    const useManualAnchor = this.manualCam !== null && this.manualAnchorShotIdx === idx;
    const anchorStart = useManualAnchor ? this.manualAnchor : baseShot.anchor;
    const anchorEnd = useManualAnchor ? this.manualAnchorEnd : baseShot.anchorEnd;
    const hasAnchor = useManualAnchor ? this.manualHasAnchor : baseShot.hasAnchor;

    const u = Math.max(0, Math.min(1, (this.pt - baseShot.t0) / Math.max(0.05, baseShot.t1 - baseShot.t0)));
    let rig = this.computeRigFrame(activeType, baseShot, u, s, opps, anchorStart, anchorEnd, hasAnchor);

    // Live mid-shot 3D occlusion watchdog: if a building/bridge/cliff blocks sightline for > 0.14s,
    // cleanly cut to an unobstructed camera-car dolly / tunnel-chase rig!
    const clearNow = isSegmentClear3D(this.world, rig.want.x, rig.want.y, rig.want.z, s.x, s.y + 0.72, s.z, 0.85);
    if (!clearNow) {
      this.occludedTimer += playDt;
      if (this.occludedTimer > 0.14 && !this.overrideType && activeType !== 'tunnel-chase' && activeType !== 'fender-brake') {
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

    // A rig whose target jumps inside a shot (the battle rival lost and the two-shot falling back to the hero angle, the clear-camera
    // solver mirroring or pulling in past a facade) is a new camera, not a camera move. Easing toward it swooped
    // the body across the street and ramped the lens at the zoom limit for a second or more: the "zoom" after some cuts. Cut to it.
    // (Not the heli: it rides over roofs on purpose. At most one such cut per 0.6 s, so a solver flickering at a colonnade can't strobe.)
    this.sinceCut += playDt;
    if (!this.cameraCut && this.haveRig && activeType !== 'heli' && this.sinceCut > 0.6) {
      const adv = playDt * this.rate * this.slow;                       // replay seconds this frame: continuous rigs move with them
      const cx = rig.isStatic ? 0 : s.x - this.prevRigCar.x;
      const cy = rig.isStatic ? 0 : s.y - this.prevRigCar.y;
      const cz = rig.isStatic ? 0 : s.z - this.prevRigCar.z;
      const jump = Math.hypot(rig.want.x - this.prevRigWant.x - cx, rig.want.y - this.prevRigWant.y - cy, rig.want.z - this.prevRigWant.z - cz);
      if (jump > 2.5 + 40 * adv || Math.abs(rig.fov - this.prevRigFov) > 6 + 60 * adv) this.cameraCut = true;
    }
    if (this.cameraCut) this.sinceCut = 0;
    this.prevRigWant.copy(rig.want);
    this.prevRigCar.set(s.x, s.y, s.z);
    this.prevRigFov = rig.fov;
    this.haveRig = true;

    const styleMeta = DIRECTOR_STYLES[this.style];
    if (this.cameraCut) {
      // Snap cleanly on broadcast cuts — never swoop across the city!
      this.camPos.copy(rig.want);
      this.camLook.copy(rig.look);
      this.fov = rig.fov;
    } else {
      if (rig.follow === 0) this.camPos.copy(rig.want);
      else this.camPos.lerp(rig.want, 1 - Math.exp(-playDt * rig.follow));
      this.camLook.lerp(rig.look, 1 - Math.exp(-playDt * styleMeta.panLag));
      // Limit zoom velocity between cuts, especially when a subject passes a fixed lens.
      const lensStep = (rig.fov-this.fov)*(1-Math.exp(-playDt*4));
      const limit = Math.min(0.65,playDt*9);
      this.fov += Math.max(-limit,Math.min(limit,lensStep));
    }

    const cam = this.d.camera;
    cam.position.copy(this.camPos);
    if (activeType !== 'heli' && activeType !== 'fender-brake') {
      // Subtle low-frequency broadcast camera breathing (eliminates 39/53 rad/s high-frequency aliasing jitter!)
      const speed = Math.abs(s.speed);
      const prox = 1 / Math.max(1, this.camPos.distanceTo(this.camLook) * 0.08);
      const amp = speed * 0.00008 * styleMeta.shakeScale * (activeType === 'apex-kerb' ? 1.8 : 1.0) * (0.4 + prox);
      cam.position.x += Math.sin(this.t * 3.1) * amp;
      cam.position.y += Math.sin(this.t * 4.3) * amp;
    }
    cam.lookAt(this.camLook);
    const near = cam.position.distanceTo(this.camLook) < 5 ? 0.075 : 0.35;
    if (cam.near !== near || this.cameraCut || Math.abs(cam.fov - this.fov) > 0.001) {
      cam.near = near;
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }

    this.updateUi(activeType, baseShot, s);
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
    const camTxt = `CAM ${this.shotIdx + 1} · ${SHOT_LABEL[type]} · ${focalEq}mm`;
    if (camTxt !== this.uiLast.cam) { this.uiLast.cam = camTxt; e.cam.textContent = camTxt; }
    const reason = this.overrideReason || (this.manualCam !== null ? 'MANUAL LOCK' : shot.reason);
    if (reason !== this.uiLast.reason) { this.uiLast.reason = reason; e.reason.textContent = reason; }
  }
}
