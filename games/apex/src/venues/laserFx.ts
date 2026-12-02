import * as THREE from 'three';
import type { LaserTagGame, PickupKind } from './laserTag';

// The look of Derby Laser Tag: an emitter dome on every roof, beams for the locks in progress (thin while locking, a bright flash on a tag),
// the four pickup pads with their spinning tokens, and a flicker on jammed cars.

const PICK_COLOR: Record<PickupKind, number> = { shield: 0x3fa9ff, rapid: 0xffd400, emp: 0xb05cff, boost: 0x2bff88 };
const ROOF = 1.55;

export class LaserFx {
  readonly group = new THREE.Group();
  private beamGeo = new THREE.BufferGeometry();
  private beamPos: Float32Array;
  private beamCol: Float32Array;
  private beams: THREE.LineSegments;
  private flashes: { a: number; b: number; t: number; color: THREE.Color }[] = [];
  private tokens: THREE.Mesh[] = [];
  private emitters: THREE.Mesh[] = [];
  private t = 0;

  constructor(private g: LaserTagGame, private cars: (THREE.Object3D | null)[], private ground: (x: number, z: number) => number) {
    this.group.name = 'laser-tag';
    const maxSeg = g.cars.length * 2;
    this.beamPos = new Float32Array(maxSeg * 6); this.beamCol = new Float32Array(maxSeg * 6);
    this.beamGeo.setAttribute('position', new THREE.BufferAttribute(this.beamPos, 3));
    this.beamGeo.setAttribute('color', new THREE.BufferAttribute(this.beamCol, 3));
    this.beams = new THREE.LineSegments(this.beamGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.beams.frustumCulled = false; this.beams.renderOrder = 10;
    this.group.add(this.beams);
    // roof emitters
    const domeGeo = new THREE.SphereGeometry(0.22, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    cars.forEach((m, i) => {
      if (!m) { this.emitters.push(null as unknown as THREE.Mesh); return; }
      const col = new THREE.Color(g.cars[i].paint).lerp(new THREE.Color(0xffffff), 0.08);
      const dome = new THREE.Mesh(domeGeo, new THREE.MeshStandardMaterial({ color: 0x111111, emissive: col, emissiveIntensity: 1.1 }));   // tone-mapped: reads as the team colour, not a white bloom
      dome.name = 'laser-emitter';
      // models come in at different scales (the player's car is a scaled scan): size and seat the dome in world metres on the roof
      m.updateMatrixWorld(true);
      const ws = m.getWorldScale(new THREE.Vector3()).y || 1, box = new THREE.Box3().setFromObject(m);
      const top = Number.isFinite(box.max.y) ? (box.max.y - m.getWorldPosition(new THREE.Vector3()).y) / ws : ROOF / ws;
      dome.userData.base = 1 / ws;
      dome.scale.setScalar(dome.userData.base); dome.position.set(0, top - 0.04 / ws, 0);
      m.add(dome); this.emitters.push(dome);
    });
    // pickup pads
    const padGeo = new THREE.CylinderGeometry(3.2, 3.2, 0.06, 32), tokGeo = new THREE.OctahedronGeometry(0.75);
    for (const p of g.pickups) {
      const c = PICK_COLOR[p.kind], y = ground(p.x, p.z);
      const pad = new THREE.Mesh(padGeo, new THREE.MeshStandardMaterial({ color: 0x080808, emissive: c, emissiveIntensity: 0.5, transparent: true, opacity: 0.85 }));
      pad.position.set(p.x, y + 0.04, p.z); this.group.add(pad);
      const tok = new THREE.Mesh(tokGeo, new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.9 }));
      tok.position.set(p.x, y + 1.4, p.z); this.group.add(tok); this.tokens.push(tok);
    }
  }

  /** a tag landed: a bright beam that fades out */
  flash(a: number, b: number): void { this.flashes.push({ a, b, t: 0.35, color: new THREE.Color(this.g.cars[a].paint).lerp(new THREE.Color(0xffffff), 0.5) }); }

  update(dt: number): void {
    this.t += dt;
    const g = this.g;
    let n = 0;
    const seg = (a: number, b: number, c: THREE.Color, k: number): void => {
      if (n * 6 + 6 > this.beamPos.length) return;
      const A = g.cars[a], B = g.cars[b];
      const ya = this.ground(A.x, A.z) + ROOF, yb = this.ground(B.x, B.z) + ROOF * 0.8;
      this.beamPos.set([A.x + Math.sin(A.yaw) * 0.1, ya, A.z + Math.cos(A.yaw) * 0.1, B.x, yb, B.z], n * 6);
      this.beamCol.set([c.r * k, c.g * k, c.b * k, c.r * k, c.g * k, c.b * k], n * 6);
      n++;
    };
    const tmp = new THREE.Color();
    for (const b of g.beams()) { tmp.set(g.cars[b.a].paint).lerp(new THREE.Color(0xffffff), 0.3); seg(b.a, b.b, tmp, 0.15 + b.k * 0.6); }
    this.flashes = this.flashes.filter((f) => (f.t -= dt) > 0);
    for (const f of this.flashes) seg(f.a, f.b, f.color, 1.5 * (f.t / 0.35) + 0.4);
    this.beamGeo.setDrawRange(0, n * 2);
    (this.beamGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.beamGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    // pickups spin and bob; hidden while down
    g.pickups.forEach((p, i) => { const tk = this.tokens[i]; tk.visible = p.down === 0; tk.rotation.y = this.t * 2; tk.position.y = this.ground(p.x, p.z) + 1.4 + Math.sin(this.t * 3 + i) * 0.2; });
    // jammed emitters flicker; shields glow blue
    this.emitters.forEach((e, i) => {
      if (!e) return;
      const s = g.tag[i], m = e.material as THREE.MeshStandardMaterial;
      m.emissiveIntensity = s.jam > 0 ? (Math.floor(this.t * 12) % 2 ? 0.05 : 0.8) : s.rapid > 0 ? 1.8 : 1.1;
      e.scale.setScalar((e.userData.base as number) * (s.shield > 0 ? 1.6 : 1));
      if (s.shield > 0) m.emissive.setHex(PICK_COLOR.shield); else m.emissive.set(g.cars[i].paint).lerp(new THREE.Color(0xffffff), 0.08);
    });
  }

  dispose(): void {
    for (const e of this.emitters) e?.parent?.remove(e);
    this.group.parent?.remove(this.group);
    this.group.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose?.(); });
  }
}
