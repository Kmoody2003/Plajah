// Reusable over-the-shoulder Aim-and-Throw / Bow-and-Arrow mechanic (core/aimThrow.ts).
// Used in Chapter I's clandestine naval raid for throwing Haru's tethered grappling harpoon up onto
// a wakō ship's gunwale rail from the dark sea, and built generically so bows, arrows, and thrown
// weapons later in the campaign share the exact same aiming feel, ballistic preview, and draw-release tension.
import * as THREE from 'three/webgpu';
import { getActiveInputMode } from '../../../../playkit/platform/mobileStandard';
import { flowPart } from '../flowAssets';

export type AimKind = 'harpoon' | 'bow';

export interface AimTarget {
  id: string;
  /** World-space hook/hit point (evaluated live each frame for moving ships/foes). */
  point(out: THREE.Vector3): THREE.Vector3;
  /** Acceptance radius in metres for a locked hit. */
  radius: number;
  label?: string;
}

export interface AimSession {
  kind: AimKind;
  /** World origin of the throw/shot (Haru's throwing hand / bow). */
  origin(out: THREE.Vector3): THREE.Vector3;
  /** World eye/shoulder anchor for the over-the-shoulder aiming camera. */
  camAnchor(out: THREE.Vector3): THREE.Vector3;
  /** Active valid targets (e.g. ship rail grapple points, or enemy weak points later). */
  targets(): AimTarget[];
  /** Initial yaw (radians, +Z = 0, +X = +pi/2) and pitch (radians, + = looking up). */
  initialYaw: number;
  initialPitch: number;
  minSpeed?: number;
  maxSpeed?: number;
  gravity?: number;
  waterY?: number;
  prompt?: string;
  onYawChange?: (yaw: number) => void;
  onHit: (target: AimTarget, hitPos: THREE.Vector3, origin: THREE.Vector3) => void;
  onMiss?: (pos: THREE.Vector3) => void;
  onCancel?: () => void;
}

const ARC_PTS = 28;
const ROPE_PTS = 18;

/** Compute a clean ballistic launch velocity from `from` to `to` at `speed` under downward `gravity`. */
export function solveBallistic(from: THREE.Vector3, to: THREE.Vector3, speed: number, gravity: number, out = new THREE.Vector3()): THREE.Vector3 {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const horiz = Math.hypot(dx, dz);
  const flightT = THREE.MathUtils.clamp(horiz / Math.max(4, speed * 0.82), 0.22, 1.35);
  const vx = dx / flightT;
  const vz = dz / flightT;
  const vy = (dy + 0.5 * gravity * flightT * flightT) / flightT;
  return out.set(vx, vy, vz);
}

export class AimThrow {
  private session: AimSession | null = null;
  private yaw = 0;
  private pitch = 0.25;
  private drawing = false;
  private charge = 0; // 0..1 bow/harpoon draw tension
  private lockedTarget: AimTarget | null = null;
  private lockedPos = new THREE.Vector3();
  private endPos = new THREE.Vector3();
  private flight: {
    pos: THREE.Vector3;
    vel: THREE.Vector3;
    origin: THREE.Vector3;
    target: AimTarget | null;
    targetSnap: THREE.Vector3;
    t: number;
    maxT: number;
    gravity: number;
    stuck: boolean;
    stuckT: number;
  } | null = null;

  // Persistent taut grapple rope (remains visible while Haru scales the hull after a hit!)
  private pinnedRope: { from: THREE.Vector3; to: THREE.Vector3; sag: number } | null = null;

  // 3D scene visuals
  private group = new THREE.Group();
  private arcGeo: THREE.BufferGeometry;
  private arcPos: Float32Array;
  private arcMat: THREE.LineBasicNodeMaterial;
  private arcLine: THREE.Line;
  private ropeGeo: THREE.BufferGeometry;
  private ropePos: Float32Array;
  private ropeLine: THREE.Line;
  private ringMesh: THREE.Mesh;
  private ringMat: THREE.MeshBasicNodeMaterial;
  private beaconGroup = new THREE.Group();
  private beacons: THREE.Mesh[] = [];
  private harpoon: THREE.Group;

  // HUD reticle overlay
  private hud: HTMLDivElement;
  private hudCircle: SVGCircleElement;
  private hudPrompt: HTMLDivElement;
  private hudStatus: HTMLDivElement;

  private _orig = new THREE.Vector3();
  private _anchor = new THREE.Vector3();
  private _tgt = new THREE.Vector3();
  private _vel = new THREE.Vector3();
  private _pt = new THREE.Vector3();
  private _camPos = new THREE.Vector3();
  private _camLook = new THREE.Vector3();
  private _dir = new THREE.Vector3();
  private _right = new THREE.Vector3();
  private keys = new Set<string>();
  private missMsg = '';
  private missT = 0;

  constructor(private scene: THREE.Scene, private dom: HTMLElement, private sfx?: (name: string, gain?: number) => void) {
    this.group.name = 'aimThrow';
    this.scene.add(this.group);

    // Ballistic arc preview line
    this.arcPos = new Float32Array(ARC_PTS * 3);
    this.arcGeo = new THREE.BufferGeometry();
    this.arcGeo.setAttribute('position', new THREE.BufferAttribute(this.arcPos, 3));
    this.arcMat = new THREE.LineBasicNodeMaterial({ color: 0xf4dca0, transparent: true, opacity: 0.72, depthWrite: false });
    this.arcLine = new THREE.Line(this.arcGeo, this.arcMat);
    this.arcLine.frustumCulled = false;
    this.arcLine.visible = false;
    this.group.add(this.arcLine);

    // Tether rope line (harpoon -> Haru's hand / climbing rope)
    this.ropePos = new Float32Array(ROPE_PTS * 3);
    this.ropeGeo = new THREE.BufferGeometry();
    this.ropeGeo.setAttribute('position', new THREE.BufferAttribute(this.ropePos, 3));
    const ropeMat = new THREE.LineBasicNodeMaterial({ color: 0xb69a68, transparent: true, opacity: 0.95 });
    this.ropeLine = new THREE.Line(this.ropeGeo, ropeMat);
    this.ropeLine.frustumCulled = false;
    this.ropeLine.visible = false;
    this.group.add(this.ropeLine);

    // Glowing lock-on ring on target rail
    this.ringMat = new THREE.MeshBasicNodeMaterial({ color: 0xffd86b, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
    this.ringMesh = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.38, 24), this.ringMat);
    this.ringMesh.visible = false;
    this.group.add(this.ringMesh);

    // Subtle target beacons showing valid grapple points along the ship's dark rail
    const bGeo = new THREE.OctahedronGeometry(0.16, 0);
    const bMat = new THREE.MeshBasicNodeMaterial({ color: 0xf0c46a, transparent: true, opacity: 0.65, depthWrite: false });
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(bGeo, bMat);
      m.visible = false;
      this.beaconGroup.add(m);
      this.beacons.push(m);
    }
    this.group.add(this.beaconGroup);

    // Short iron-barbed grappling harpoon mesh (+Z = tip)
    this.harpoon = new THREE.Group();
    const wood = new THREE.MeshStandardNodeMaterial({ color: 0x3a2618, roughness: 0.85 });
    const iron = new THREE.MeshStandardNodeMaterial({ color: 0x8e96a0, roughness: 0.35, metalness: 0.85 });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.95, 7).rotateX(Math.PI / 2), wood);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.22, 6).rotateX(Math.PI / 2), iron);
    tip.position.z = 0.56;
    const barbL = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.14), iron);
    barbL.position.set(0.055, 0, 0.44); barbL.rotation.y = 0.55;
    const barbR = barbL.clone();
    barbR.position.x = -0.055; barbR.rotation.y = -0.55;
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 6, 10), iron);
    hook.position.z = -0.48;
    this.harpoon.add(shaft, tip, barbL, barbR, hook);
    // Kenne's Flow grappling harpoon (flowAssets.ts: built shaft-up, 0.78 m) replaces the primitives once it loads:
    // laid tip to +Z, a little over life size so it reads in flight
    void flowPart('grapple_harpoon', 'harpoon', { fit: 1.1 }).then((h) => {
      h.rotation.x = Math.PI / 2;
      for (const c of [shaft, tip, barbL, barbR, hook]) c.visible = false;
      this.harpoon.add(h);
    }, (e) => console.warn('[eraclash3d] harpoon kept its stand-in', e));
    this.harpoon.visible = false;
    this.group.add(this.harpoon);

    // Minimalist HUD reticle overlay
    this.hud = document.createElement('div');
    this.hud.id = 'aimHud';
    this.hud.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:26;display:none';
    this.hud.innerHTML = `
      <div id="aimRet" style="position:absolute;left:50%;top:46%;transform:translate(-50%,-50%);width:68px;height:68px;display:grid;place-items:center">
        <svg viewBox="0 0 68 68" width="68" height="68" style="overflow:visible">
          <circle cx="34" cy="34" r="24" fill="none" stroke="rgba(244,230,200,0.32)" stroke-width="2" />
          <circle id="aimArc" cx="34" cy="34" r="24" fill="none" stroke="#ffd86b" stroke-width="3"
            stroke-dasharray="150.8" stroke-dashoffset="150.8" transform="rotate(-90 34 34)"
            style="transition:stroke .12s" />
          <path d="M34 6 L34 14 M34 54 L34 62 M6 34 L14 34 M54 34 L62 34" stroke="rgba(244,230,200,0.7)" stroke-width="1.6" />
          <polygon id="aimDot" points="34,30 38,34 34,38 30,34" fill="#fff2c8" />
        </svg>
        <div id="aimStatus" class="cz" style="position:absolute;top:76px;white-space:nowrap;font-size:12px;letter-spacing:.18em;color:#f4e6c8;text-shadow:0 1px 6px #000">AIM AT THE SHIP RAIL</div>
      </div>
      <div id="aimPrompt" style="position:fixed;left:50%;bottom:7.5vh;transform:translateX(-50%);padding:8px 16px;border:1px solid #c9973f88;border-radius:6px;background:rgba(10,7,5,.82);color:#f4e6c8;font:13.5px/1.4 system-ui,sans-serif;text-shadow:0 1px 3px #000;max-width:min(92vw,680px);text-align:center"></div>
    `;
    document.body.appendChild(this.hud);
    this.hudCircle = this.hud.querySelector('#aimArc') as SVGCircleElement;
    this.hudStatus = this.hud.querySelector('#aimStatus') as HTMLDivElement;
    this.hudPrompt = this.hud.querySelector('#aimPrompt') as HTMLDivElement;

    // Input listeners (only intercept when actively aiming)
    addEventListener('mousemove', this.onMouseMove);
    addEventListener('mousedown', this.onMouseDown, true);
    addEventListener('mouseup', this.onMouseUp, true);
    addEventListener('keydown', this.onKeyDown, true);
    addEventListener('keyup', this.onKeyUp, true);
    addEventListener('blur', () => { this.keys.clear(); this.drawing = false; });
  }

  get active(): boolean {
    return this.session !== null;
  }

  /** Enter interactive aiming mode (harpoon throw or bow shot). */
  begin(session: AimSession) {
    this.session = session;
    this.yaw = session.initialYaw;
    this.pitch = session.initialPitch;
    this.drawing = false;
    this.charge = 0;
    this.flight = null;
    this.pinnedRope = null;
    this.missMsg = '';
    this.missT = 0;
    this.lockedTarget = null;
    this.hud.style.display = 'block';
    const mode = getActiveInputMode();
    if (mode === 'touch') {
      this.hudPrompt.textContent = session.kind === 'harpoon'
        ? 'Drag screen to aim at the ship rail · Hold & release RT to throw · Tap B to swim'
        : 'Drag screen to aim · Hold & release RT to loose · Tap B to cancel';
    } else if (mode === 'gamepad') {
      this.hudPrompt.textContent = session.kind === 'harpoon'
        ? 'Right Stick to aim at the ship rail · Hold & release RT to throw · B to swim'
        : 'Right Stick to aim · Hold & release RT to loose · B to cancel';
    } else {
      this.hudPrompt.textContent = session.prompt ?? 'Move mouse / arrows to aim · Hold & release Click / Space / G to throw · Right-click to swim';
    }
    this.arcLine.visible = true;
    this.harpoon.visible = true;
    this.ropeLine.visible = session.kind === 'harpoon';
    try { (this.dom.requestPointerLock?.() as unknown as Promise<void> | undefined)?.catch?.(() => {}); } catch { /* */ }
  }

  /** End interactive aiming (keeping pinnedRope if `preserveRope` is true for the climb animation). */
  end(preserveRope = false) {
    this.session = null;
    this.drawing = false;
    this.charge = 0;
    this.flight = null;
    this.keys.clear();
    this.hud.style.display = 'none';
    this.arcLine.visible = false;
    this.ringMesh.visible = false;
    for (const b of this.beacons) b.visible = false;
    if (!preserveRope) {
      this.pinnedRope = null;
      this.ropeLine.visible = false;
      this.harpoon.visible = false;
    }
  }

  /** Keep the embedded grapple rope visibly stretching between two world points during a climb cutscene. */
  setPinnedRope(from: THREE.Vector3 | null, to: THREE.Vector3 | null, sag = 0.08) {
    if (!from || !to) {
      this.pinnedRope = null;
      if (!this.session) {
        this.ropeLine.visible = false;
        this.harpoon.visible = false;
      }
      return;
    }
    this.pinnedRope = { from: from.clone(), to: to.clone(), sag };
    this.ropeLine.visible = true;
    this.harpoon.visible = true;
    this.harpoon.position.copy(to);
    this.updateRope(from, to, sag);
  }

  /** Gamepad / touch aim nudge. */
  nudge(dYaw: number, dPitch: number) {
    if (!this.session || this.flight) return;
    this.yaw -= dYaw;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dPitch, -0.25, 1.05);
  }

  /** External draw trigger (gamepad RT / touch). */
  setDraw(down: boolean) {
    if (!this.session || this.flight) return;
    if (down && !this.drawing) {
      this.drawing = true;
      this.charge = 0.15;
    } else if (!down && this.drawing) {
      this.release();
    }
  }

  /** Cancel aiming cleanly (touch B button / gamepad B) and invoke session onCancel. */
  cancel() {
    if (!this.session || this.flight) return;
    const cb = this.session.onCancel;
    this.end(false);
    cb?.();
  }

  private onMouseMove = (e: MouseEvent) => {
    if (!this.session || this.flight) return;
    if (Math.abs(e.movementX) > 120 || Math.abs(e.movementY) > 120) return;
    // Allow smooth aiming both with pointer lock AND without (trackpad / windowed play)
    const sens = document.pointerLockElement === this.dom ? 0.0022 : 0.0032;
    this.yaw -= e.movementX * sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * sens * 0.85, -0.22, 1.05);
  };

  private onMouseDown = (e: MouseEvent) => {
    if (!this.session) return;
    if (e.button === 2) {
      e.preventDefault(); e.stopImmediatePropagation();
      const cb = this.session.onCancel;
      this.end(false);
      cb?.();
      return;
    }
    if (e.button === 0 && !this.flight) {
      e.preventDefault(); e.stopImmediatePropagation();
      this.drawing = true;
      this.charge = Math.max(this.charge, 0.2);
    }
  };

  private onMouseUp = (e: MouseEvent) => {
    if (!this.session) return;
    if (e.button === 0 && this.drawing && !this.flight) {
      e.preventDefault(); e.stopImmediatePropagation();
      this.release();
    }
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (!this.session) return;
    this.keys.add(e.code);
    if (e.code === 'Escape') {
      e.preventDefault(); e.stopImmediatePropagation();
      const cb = this.session.onCancel;
      this.end(false);
      cb?.();
      return;
    }
    if (!e.repeat && (e.code === 'Space' || e.code === 'KeyG' || e.code === 'KeyE') && !this.flight) {
      e.preventDefault(); e.stopImmediatePropagation();
      this.drawing = true;
      this.charge = Math.max(this.charge, 0.25);
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
    if (!this.session) return;
    if ((e.code === 'Space' || e.code === 'KeyG' || e.code === 'KeyE') && this.drawing && !this.flight) {
      e.preventDefault(); e.stopImmediatePropagation();
      this.release();
    }
  };

  private currentSpeed(): number {
    const s = this.session;
    const minS = s?.minSpeed ?? 13.5;
    const maxS = s?.maxSpeed ?? 23.5;
    // Even a quick click throws with solid athletic force (0.62); full hold gives maximum arc
    const eff = this.drawing ? Math.max(0.55, this.charge) : 0.72;
    return THREE.MathUtils.lerp(minS, maxS, eff);
  }

  private launchVelocity(out: THREE.Vector3): THREE.Vector3 {
    const sp = this.currentSpeed();
    const cp = Math.cos(this.pitch);
    return out.set(Math.sin(this.yaw) * cp * sp, Math.sin(this.pitch) * sp, Math.cos(this.yaw) * cp * sp);
  }

  private release() {
    const s = this.session;
    if (!s || this.flight) return;
    this.drawing = false;
    const orig = s.origin(this._orig).clone();
    const g = s.gravity ?? 15.5;
    const sp = this.currentSpeed();
    let vel: THREE.Vector3;
    let locked: AimTarget | null = null;
    const snap = new THREE.Vector3();
    if (this.lockedTarget) {
      locked = this.lockedTarget;
      locked.point(snap);
      vel = solveBallistic(orig, snap, Math.max(sp, 17.5), g, new THREE.Vector3());
    } else {
      vel = this.launchVelocity(new THREE.Vector3());
    }
    this.flight = {
      pos: orig.clone(),
      vel,
      origin: orig,
      target: locked,
      targetSnap: snap,
      t: 0,
      maxT: 1.5,
      gravity: g,
      stuck: false,
      stuckT: 0,
    };
    this.arcLine.visible = false;
    this.ringMesh.visible = false;
    this.sfx?.('swingHeavy', 0.85);
    this.charge = 0;
  }

  private updateRope(from: THREE.Vector3, to: THREE.Vector3, sag: number) {
    for (let i = 0; i < ROPE_PTS; i++) {
      const k = i / (ROPE_PTS - 1);
      const x = THREE.MathUtils.lerp(from.x, to.x, k);
      const y = THREE.MathUtils.lerp(from.y, to.y, k) - Math.sin(k * Math.PI) * sag;
      const z = THREE.MathUtils.lerp(from.z, to.z, k);
      this.ropePos[i * 3] = x;
      this.ropePos[i * 3 + 1] = y;
      this.ropePos[i * 3 + 2] = z;
    }
    this.ropeGeo.attributes.position.needsUpdate = true;
  }

  update(dt: number, camera: THREE.PerspectiveCamera) {
    // Update persistent taut rope during climb cutscene even after interactive aim ends
    if (!this.session) {
      if (this.pinnedRope) this.updateRope(this.pinnedRope.from, this.pinnedRope.to, this.pinnedRope.sag);
      return;
    }

    const s = this.session;
    // Keyboard / trackpad smooth aim steering
    if (!this.flight) {
      const kx = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
      const ky = (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) - (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
      if (kx) this.yaw -= kx * 1.35 * dt;
      if (ky) this.pitch = THREE.MathUtils.clamp(this.pitch + ky * 1.1 * dt, -0.22, 1.05);
    }

    if (this.drawing && !this.flight) {
      this.charge = Math.min(1, this.charge + dt / 0.55);
    } else if (!this.drawing) {
      this.charge = Math.max(0, this.charge - dt * 3.5);
    }
    if (this.missT > 0) this.missT = Math.max(0, this.missT - dt);

    s.onYawChange?.(this.yaw);

    // Over-the-shoulder aiming camera
    const orig = s.origin(this._orig);
    const anchor = s.camAnchor(this._anchor);
    const cp = Math.cos(this.pitch);
    this._dir.set(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp).normalize();
    this._right.set(-Math.cos(this.yaw), 0, Math.sin(this.yaw)).normalize();
    const pull = 2.25 - this.charge * 0.45;
    this._camPos.copy(anchor).addScaledVector(this._dir, -pull).addScaledVector(this._right, 0.55).add(new THREE.Vector3(0, 0.25, 0));
    if (s.waterY !== undefined) this._camPos.y = Math.max(s.waterY + 0.45, this._camPos.y);
    this._camLook.copy(anchor).addScaledVector(this._dir, 14);
    camera.position.lerp(this._camPos, Math.min(1, dt * 14));
    camera.lookAt(this._camLook);
    const wantFov = THREE.MathUtils.lerp(46, 36, this.charge);
    camera.fov += (wantFov - camera.fov) * Math.min(1, dt * 10);
    camera.updateProjectionMatrix();

    // Update rail beacons
    const targets = s.targets();
    const pulse = 0.8 + 0.25 * Math.sin(performance.now() * 0.006);
    for (let i = 0; i < this.beacons.length; i++) {
      const m = this.beacons[i];
      if (i < targets.length && !this.flight) {
        targets[i].point(this._tgt);
        m.position.copy(this._tgt).setY(this._tgt.y + 0.22);
        m.rotation.y += dt * 2.2;
        m.scale.setScalar(pulse);
        m.visible = true;
      } else {
        m.visible = false;
      }
    }

    // Active projectile flight
    if (this.flight) {
      const f = this.flight;
      if (f.stuck) {
        f.stuckT += dt;
        if (f.stuckT >= 0.28) {
          const hitTgt = f.target!;
          const hitPos = f.pos.clone();
          const fromPos = orig.clone();
          this.setPinnedRope(fromPos, hitPos, 0.06);
          const cb = s.onHit;
          this.end(true);
          cb(hitTgt, hitPos, fromPos);
        } else {
          this.updateRope(orig, f.pos, 0.08);
        }
        return;
      }

      f.t += dt;
      f.vel.y -= f.gravity * dt;
      f.pos.addScaledVector(f.vel, dt);
      this.harpoon.position.copy(f.pos);
      if (f.vel.lengthSq() > 0.01) {
        this._pt.copy(f.pos).add(f.vel);
        this.harpoon.lookAt(this._pt);
      }
      if (s.kind === 'harpoon') this.updateRope(orig, f.pos, 0.35 * Math.max(0, 1 - f.t));

      // Check hit against locked target or any target
      for (const tgt of targets) {
        tgt.point(this._tgt);
        const rad = tgt === f.target ? Math.max(tgt.radius, 1.3) : tgt.radius;
        if (f.pos.distanceTo(this._tgt) <= rad) {
          f.pos.copy(this._tgt);
          this.harpoon.position.copy(f.pos);
          f.target = tgt;
          f.stuck = true;
          f.stuckT = 0;
          this.sfx?.('splinter', 0.95);
          this.hudStatus.textContent = 'HOOKED! CLIMBING ABOARD!';
          this.hudStatus.style.color = '#ffe28a';
          return;
        }
      }

      // Splash / miss check
      const waterY = s.waterY ?? 0;
      if (f.t > f.maxT || (f.t > 0.22 && f.pos.y <= waterY)) {
        const missPos = f.pos.clone().setY(waterY);
        this.flight = null;
        this.arcLine.visible = true;
        this.missMsg = 'MISSED THE RAIL — AIM HIGHER & HOLD LONGER';
        this.missT = 2.2;
        s.onMiss?.(missPos);
      }
      return;
    }

    // Preview ballistic arc + find magnetic target lock
    const g = s.gravity ?? 15.5;
    const vel = this.launchVelocity(this._vel);
    let bestTarget: AimTarget | null = null;
    let bestDist = Infinity;
    let hitStep = ARC_PTS - 1;
    const waterY = s.waterY ?? -2;

    for (let i = 0; i < ARC_PTS; i++) {
      const t = i * 0.055;
      const px = orig.x + vel.x * t;
      const py = orig.y + vel.y * t - 0.5 * g * t * t;
      const pz = orig.z + vel.z * t;
      this.arcPos[i * 3] = px;
      this.arcPos[i * 3 + 1] = py;
      this.arcPos[i * 3 + 2] = pz;
      this._pt.set(px, py, pz);

      for (const tgt of targets) {
        tgt.point(this._tgt);
        const d = this._pt.distanceTo(this._tgt);
        if (d < tgt.radius * 1.55 && d < bestDist) {
          bestDist = d;
          bestTarget = tgt;
          this.lockedPos.copy(this._tgt);
          hitStep = i;
        }
      }
      if (i > 2 && py < waterY) {
        for (let j = i + 1; j < ARC_PTS; j++) {
          this.arcPos[j * 3] = px; this.arcPos[j * 3 + 1] = waterY; this.arcPos[j * 3 + 2] = pz;
        }
        break;
      }
    }

    // Also allow clean crosshair ray lock if player aims directly at a target rail!
    if (!bestTarget) {
      for (const tgt of targets) {
        tgt.point(this._tgt);
        const toTgt = this._pt.copy(this._tgt).sub(orig);
        const dist = toTgt.length();
        if (dist > 1.5 && dist < 24) {
          const ang = toTgt.normalize().angleTo(this._dir);
          if (ang < 0.24 && dist < bestDist) {
            bestDist = dist;
            bestTarget = tgt;
            this.lockedPos.copy(this._tgt);
          }
        }
      }
    }

    // If locked, draw the crisp guided arc right to the rail hook point!
    if (bestTarget) {
      const guided = solveBallistic(orig, this.lockedPos, Math.max(this.currentSpeed(), 17.5), g, this._vel);
      const flightT = THREE.MathUtils.clamp(Math.hypot(this.lockedPos.x - orig.x, this.lockedPos.z - orig.z) / Math.max(4, Math.max(this.currentSpeed(), 17.5) * 0.82), 0.22, 1.35);
      for (let i = 0; i < ARC_PTS; i++) {
        const t = (i / (ARC_PTS - 1)) * flightT;
        this.arcPos[i * 3] = orig.x + guided.x * t;
        this.arcPos[i * 3 + 1] = orig.y + guided.y * t - 0.5 * g * t * t;
        this.arcPos[i * 3 + 2] = orig.z + guided.z * t;
      }
      this.endPos.copy(this.lockedPos);
    } else {
      this.endPos.set(this.arcPos[hitStep * 3], this.arcPos[hitStep * 3 + 1], this.arcPos[hitStep * 3 + 2]);
    }
    this.arcGeo.attributes.position.needsUpdate = true;

    this.lockedTarget = bestTarget;
    this.arcMat.color.setHex(bestTarget ? 0xffe074 : 0xd6c7a4);
    this.arcMat.opacity = bestTarget ? 0.92 : 0.45;

    // Position harpoon in Haru's raised throwing hand
    this.harpoon.position.copy(orig).addScaledVector(this._dir, -0.18 * this.charge);
    this._pt.copy(this.harpoon.position).add(this._dir);
    this.harpoon.lookAt(this._pt);
    if (s.kind === 'harpoon') {
      this._pt.copy(orig).add(new THREE.Vector3(0, -0.45, 0));
      this.updateRope(this._pt, this.harpoon.position, 0.22);
    }

    // Target ring
    if (bestTarget) {
      this.ringMesh.visible = true;
      this.ringMesh.position.copy(this.lockedPos);
      this.ringMesh.lookAt(camera.position);
      this.ringMesh.scale.setScalar(0.85 + 0.18 * Math.sin(performance.now() * 0.01));
    } else {
      this.ringMesh.visible = false;
    }

    // Update HUD reticle charge ring & status
    const circ = 150.8;
    this.hudCircle.style.strokeDashoffset = String(circ * (1 - this.charge));
    this.hudCircle.style.stroke = bestTarget ? '#ffe27a' : '#f0b868';
    if (this.missT > 0 && this.missMsg) {
      this.hudStatus.textContent = this.missMsg;
      this.hudStatus.style.color = '#ff9d8a';
    } else if (bestTarget) {
      this.hudStatus.textContent = this.drawing ? 'RAIL LOCKED · RELEASE TO THROW!' : `RAIL LOCKED (${bestTarget.label ?? 'GUNWALE'}) · HOLD & RELEASE TO THROW`;
      this.hudStatus.style.color = '#ffe27a';
    } else {
      this.hudStatus.textContent = 'AIM UP AT A GOLDEN RAIL MARKER';
      this.hudStatus.style.color = '#e8d8b0';
    }
  }
}
