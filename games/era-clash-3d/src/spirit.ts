// The spirit warrior's gifts, woken by the drink at Michael's spring (shrine.ts): Haru is becoming one of the first
// spirit warriors of his kind.
//   Spirit sight: the light in people shows as an aura (foes a smoulder of red, companions gold, the townsfolk a
//     quiet blue), through leaves and smoke, so he reads a fight before it reaches him.
//   The blade's flow: chained blows draw spirit energy off the katana (a pale trail and motes, the steel lit from
//     within), building the spirit bar.
//   Spirit burst: a full bar is released as a ring of force (R / LB, or on its own on a string's finisher) that throws
//     every raider near him back. main.ts applies the push and the damage; this module draws it.
import * as THREE from 'three/webgpu';
import { Particles, Rings, Trail } from './core/vfx';

export type AuraKind = 'foe' | 'friend' | 'folk';
export interface AuraTarget { obj: THREE.Object3D; kind: AuraKind; alive: boolean; height?: number }

const AURA_COL: Record<AuraKind, number> = { foe: 0xff5a32, friend: 0xffd88a, folk: 0x8fd4ff };

function auraTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 128;
  const g = c.getContext('2d')!;
  // a tall soft flame of light: bright core low on the body, thinning upward
  const grad = g.createRadialGradient(32, 74, 2, 32, 70, 60);
  grad.addColorStop(0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.save(); g.translate(32, 64); g.scale(0.55, 1); g.translate(-32, -64); g.fillRect(0, 0, 64, 128); g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Spirit {
  /** 0 … 1; full = a burst is ready. */
  energy = 0;
  awakened = false;
  sight = true;
  readonly trail = new Trail();
  readonly rings = new Rings(4);
  readonly motes = new Particles(320, true);
  private auras = new Map<THREE.Object3D, { mesh: THREE.Mesh; mat: THREE.MeshBasicNodeMaterial; ph: number }>();
  private tex = auraTexture();
  private geo = new THREE.PlaneGeometry(1, 1);
  private t = 0;
  private _b = new THREE.Vector3(); private _tp = new THREE.Vector3(); private _c = new THREE.Color();
  private readonly scene: THREE.Scene;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.trail.color.set(0xe8f0ff);
    scene.add(this.trail.mesh, this.rings.group, this.motes.mesh);
  }

  get full() { return this.energy >= 1; }
  /** Add energy; true the moment the bar fills. */
  gain(n: number) {
    if (!this.awakened || n <= 0) return false;
    const was = this.energy < 1;
    this.energy = Math.min(1, this.energy + n);
    return was && this.energy >= 1;
  }

  /** The burst's light: two rings and a sphere of motes out from `at`. */
  burst(at: THREE.Vector3) {
    this.rings.spawn(at, 7, 0xfff2d0, 0.55);
    this.rings.spawn(at, 4.5, 0xa8d4ff, 0.8);
    for (let i = 0; i < 90; i++) {
      const a = Math.random() * Math.PI * 2, up = Math.random() * 0.6;
      const v = new THREE.Vector3(Math.cos(a), up, Math.sin(a)).normalize().multiplyScalar(6 + Math.random() * 7);
      this.motes.emit({ pos: at.clone().add(new THREE.Vector3(0, 1 + Math.random() * 0.6, 0)), vel: v,
        color: new THREE.Color(i % 3 ? 0xfff0c8 : 0xa8d4ff), size: 0.09 + Math.random() * 0.08, life: 0.5 + Math.random() * 0.4, drag: 2.5 });
    }
  }

  /**
   * Once a frame. `flowing`: a combo is under way (the blade gives off spirit). `steel`: the katana's material.
   */
  update(dt: number, cam: THREE.Camera, o: {
    blade: { base: THREE.Object3D; tip: THREE.Object3D; steel: THREE.MeshStandardNodeMaterial } | null;
    flowing: boolean; people: AuraTarget[]; heroPos: THREE.Vector3; fighting: boolean;
  }) {
    this.t += dt;
    const on = this.awakened;
    // ── the blade ──
    if (o.blade) {
      o.blade.base.getWorldPosition(this._b); o.blade.tip.getWorldPosition(this._tp);
      const flow = on && o.flowing;
      this.trail.intensity = 0.9 + 1.8 * this.energy;
      this.trail.color.set(0xffe2a0).lerp(this._c.set(0xcfe6ff), this.energy);
      this.trail.update(dt, this._b, this._tp, flow);
      if (flow) {
        const n = 2 + Math.round(4 * this.energy);
        for (let i = 0; i < n; i++) {
          const p = this._b.clone().lerp(this._tp, 0.25 + Math.random() * 0.75);
          this.motes.emit({ pos: p, vel: new THREE.Vector3((Math.random() - 0.5) * 0.8, 0.4 + Math.random() * 0.9, (Math.random() - 0.5) * 0.8),
            color: this._c.set(0xffe8b0).lerp(new THREE.Color(0xbfe0ff), Math.random() * this.energy).clone(), size: 0.035 + Math.random() * 0.04, life: 0.35 + Math.random() * 0.35, drag: 1.5 });
        }
      }
      // the steel lit from within: brighter as the spirit gathers, a slow pulse when the bar is full
      const st = o.blade.steel;
      const glow = !on ? 0 : flow ? 0.6 + 2.2 * this.energy : this.full ? 0.7 + 0.5 * Math.sin(this.t * 4) : 0.15 * this.energy;
      st.emissive.setRGB(0.75, 0.86, 1);
      st.emissiveIntensity = glow;
    }
    this.rings.update(dt);
    this.motes.update(dt, cam);
    // gathered spirit stays gathered: a full bar waits for the moment Haru chooses

    // ── spirit sight ──
    const seen = new Set<THREE.Object3D>();
    if (on && this.sight) {
      for (const p of o.people) {
        if (!p.alive) continue;
        const d = p.obj.position.distanceTo(o.heroPos);
        if (d > 38) continue;
        seen.add(p.obj);
        let a = this.auras.get(p.obj);
        if (!a) {
          const mat = new THREE.MeshBasicNodeMaterial({ map: this.tex, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, fog: false });
          const mesh = new THREE.Mesh(this.geo, mat);
          mesh.renderOrder = 7; mesh.frustumCulled = false;
          this.scene.add(mesh);
          a = { mesh, mat, ph: Math.random() * 6 };
          this.auras.set(p.obj, a);
        }
        const h = p.height ?? 1.8;
        const pulse = 1 + 0.06 * Math.sin(this.t * (p.kind === 'foe' ? 5.5 : 2.2) + a.ph);
        a.mesh.position.copy(p.obj.position); a.mesh.position.y += h * 0.52;
        a.mesh.scale.set(h * 0.78 * pulse, h * 1.35 * pulse, 1);
        a.mesh.quaternion.copy(cam.quaternion);
        const fade = THREE.MathUtils.smoothstep(38 - d, 0, 10) * (d < 1.2 ? 0.4 : 1);
        const base = p.kind === 'foe' ? (o.fighting ? 0.5 : 0.36) : p.kind === 'friend' ? 0.32 : 0.24;
        a.mat.color.set(AURA_COL[p.kind]).multiplyScalar(base * fade);
        a.mesh.visible = true;
      }
    }
    for (const [obj, a] of this.auras) {
      if (seen.has(obj)) continue;
      a.mesh.visible = false;
      if (!obj.parent) { this.scene.remove(a.mesh); a.mat.dispose(); this.auras.delete(obj); }
    }
  }
}
