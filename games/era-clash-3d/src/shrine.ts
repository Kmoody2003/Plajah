// The Archangel's Glade (docs/era-clash-3d-forest-road.md, phase 5): a clearing off the forest road past the river
// bridge, on the east side. A trail of moss-grown stone lanterns leads in from the road. In the glade stands a
// weathered stone statue of Michael the archangel, wings raised, sword lifted over a spring that rises from the
// altar at his feet. Drinking (interact) grants the blessing (harder blows, health that returns between fights) and
// unlocks the Guiding Petals: a stream of glowing petals that drifts from Haru toward the current objective.
// No Elohim or Void canon is invented here; the journal text for "Mystery I" stays Kenne's to write.
import * as THREE from 'three/webgpu';
import { collide } from './core/collision';
import { uvMaterial } from './core/materials';

/** The glade's centre and the clearing the forest keeps open round it (chapter1 plants no trees inside). */
export const SHRINE = { x: 27, z: -168, clear: 14 };
/** The raiders' hidden camp in the lower forest, west of the road. */
export const CAMP = { x: -27, z: -344, clear: 10 };
/** Where the lantern trail leaves the road. */
export const SHRINE_TRAIL: [number, number][] = [[12.5, -172.5], [15.5, -171], [18.4, -170.3], [17.9, -167.4], [19.4, -173]];   // three up the path, two flanking the glade's mouth

type HeightAt = (x: number, z: number) => number;

export class Shrine {
  readonly group = new THREE.Group();
  /** Where the hero stands to drink. */
  readonly drinkAt: THREE.Vector3;
  readonly centre: THREE.Vector3;
  readonly trailHead: THREE.Vector3;
  found = false;
  blessed = false;
  private shaft: THREE.Mesh;
  private motes: THREE.InstancedMesh;
  private moteSeed: { a: number; r: number; h: number; s: number }[] = [];
  private water: THREE.Mesh;
  private t = 0;

  constructor(private heightAt: HeightAt) {
    const { x, z } = SHRINE, y = heightAt(x, z);
    this.centre = new THREE.Vector3(x, y, z);
    this.group.name = 'archangelGlade';
    const stone = new THREE.MeshStandardNodeMaterial({ color: 0x9c978c, roughness: 0.93 });
    const moss = new THREE.MeshStandardNodeMaterial({ color: 0x5c6b3c, roughness: 1 });
    const blocks = uvMaterial('japanese_stone_wall', [0.7, 0.7], { tint: 0x9a9488 });
    // the statue faces the trail (west-southwest, toward the road)
    const face = Math.atan2(SHRINE_TRAIL[0][0] - x, SHRINE_TRAIL[0][1] - z);
    const root = new THREE.Group(); root.position.set(x, y, z); root.rotation.y = face; this.group.add(root);

    // ── the pedestal: three stepped courses of dressed stone ──
    const ped = new THREE.Group();
    [[2.6, 0.35, 2.6], [2.0, 0.55, 2.0], [1.5, 0.7, 1.5]].reduce((h, [w, hh, d]) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), blocks); b.position.y = h + hh / 2; ped.add(b); return h + hh;
    }, 0);
    root.add(collide(ped));
    const top = 1.6;

    // ── the archangel (about 3 m), robed, a belt, a raised sword, wings lifted behind ──
    const fig = new THREE.Group(); fig.position.y = top; root.add(fig);
    const robe = new THREE.LatheGeometry([[0.62, 0], [0.58, 0.25], [0.5, 0.8], [0.42, 1.3], [0.36, 1.7], [0.42, 1.95], [0.47, 2.1], [0.3, 2.28], [0.12, 2.36], [0, 2.37]].map(([r, h]) => new THREE.Vector2(r, h)), 24);
    fig.add(new THREE.Mesh(robe, stone));
    // folds: a few vertical ribs down the skirt
    for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2, rib = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 1.4, 5), stone); rib.position.set(Math.sin(a) * 0.5, 0.7, Math.cos(a) * 0.5); rib.rotation.set(Math.cos(a) * -0.08, 0, Math.sin(a) * 0.08); fig.add(rib); }
    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.39, 0.045, 6, 20), stone); belt.rotation.x = Math.PI / 2; belt.position.y = 1.55; fig.add(belt);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.18, 10), stone); neck.position.y = 2.42; fig.add(neck);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 12), stone); head.scale.set(0.92, 1.08, 1); head.position.y = 2.66; fig.add(head);
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.205, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), stone); hair.position.set(0, 2.69, -0.02); fig.add(hair);
    // arms: the right raises the sword, the left lies open at the side, palm out (a guardian's welcome)
    const limb = (len: number, r0: number, r1: number) => new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, len, 8).translate(0, len / 2, 0), stone);
    const shR = new THREE.Group(); shR.position.set(-0.38, 2.22, 0); fig.add(shR);
    const upR = limb(0.55, 0.1, 0.085); upR.rotation.set(0.35, 0, 0.45); shR.add(upR);
    const elR = new THREE.Group(); elR.position.set(-0.24, 0.47, 0.18); shR.add(elR);
    const loR = limb(0.5, 0.085, 0.07); loR.rotation.set(0.15, 0, -0.1); elR.add(loR);
    const sword = new THREE.Group(); sword.position.set(0.04, 0.52, 0.05); elR.add(sword);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.075, 1.35, 0.02).translate(0, 0.82, 0), stone); sword.add(blade);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.053, 0.16, 4).translate(0, 1.57, 0), stone); tip.rotation.y = Math.PI / 4; sword.add(tip);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.05, 0.06).translate(0, 0.14, 0), stone); sword.add(guard);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.2, 6).translate(0, 0.03, 0), stone); sword.add(grip);
    sword.rotation.set(0.12, 0, 0.18);
    const shL = new THREE.Group(); shL.position.set(0.38, 2.2, 0); fig.add(shL);
    const upL = limb(0.55, 0.1, 0.085); upL.rotation.set(0, 0, Math.PI - 0.22); shL.add(upL);
    const elL = new THREE.Group(); elL.position.set(0.12, -0.52, 0); shL.add(elL);
    const loL = limb(0.48, 0.085, 0.07); loL.rotation.set(-0.9, 0, Math.PI - 0.15); elL.add(loL);
    // wings: a feathered silhouette, three ranks of scallops, lifted and swept back
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 0); wingShape.bezierCurveTo(0.3, 0.55, 0.85, 1.25, 1.35, 1.6);
    wingShape.bezierCurveTo(1.2, 1.15, 1.25, 0.9, 1.1, 0.75);
    for (let i = 0; i < 6; i++) { const t = i / 6, px = 1.1 - t * 0.95, py = 0.75 - t * 1.35; wingShape.quadraticCurveTo(px + 0.12, py - 0.2, px - 0.06, py - 0.22); }
    wingShape.quadraticCurveTo(0.05, -0.55, 0, 0);
    const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 1, curveSegments: 8 });
    for (const s of [-1, 1]) {
      const w = new THREE.Mesh(wingGeo, stone);
      w.scale.set(s * 1.05, 1.05, 1); w.position.set(s * 0.18, 2.0, -0.2); w.rotation.set(0.12, s * 0.62, 0);
      fig.add(w);
      // a second, shorter rank of feathers in front of the first
      const w2 = new THREE.Mesh(wingGeo, stone); w2.scale.set(s * 0.7, 0.7, 1); w2.position.set(s * 0.16, 2.05, -0.12); w2.rotation.set(0.1, s * 0.5, 0); fig.add(w2);
    }
    fig.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    ped.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });

    // ── the altar and the spring: a basin before the pedestal, ringed by mossy stones, water rising in it ──
    const altar = new THREE.Group(); altar.position.set(0, 0, 2.3); root.add(altar);
    const ab = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.85, 0.75), blocks); ab.position.y = 0.42; ab.castShadow = true; altar.add(ab);
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.32, 0.18, 18, 1, true), stone); bowl.position.y = 0.92; altar.add(bowl);
    const pool = new THREE.Group(); pool.position.set(0, 0, 3.9); root.add(pool);
    const waterMat = new THREE.MeshStandardNodeMaterial({ color: 0x1d3c44, roughness: 0.04, metalness: 0.25, emissive: new THREE.Color(0x0b2a30), emissiveIntensity: 0.6 });
    this.water = new THREE.Mesh(new THREE.CircleGeometry(1.65, 32).rotateX(-Math.PI / 2), waterMat); this.water.position.y = 0.08; pool.add(this.water);
    const bowlWater = new THREE.Mesh(new THREE.CircleGeometry(0.38, 18).rotateX(-Math.PI / 2), waterMat); bowlWater.position.y = 0.98; altar.add(bowlWater);
    const rock = new THREE.DodecahedronGeometry(0.32, 0);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2, r = 1.85 + (i % 3) * 0.08;
      const m = new THREE.Mesh(rock, i % 4 === 0 ? moss : stone); m.position.set(Math.sin(a) * r, 0.12, Math.cos(a) * r);
      m.scale.set(1 + (i % 2) * 0.4, 0.55, 0.9); m.rotation.set(i, i * 1.7, 0); m.castShadow = true; pool.add(m);
    }
    // a runnel from the altar to the pool
    const run = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 1.0), waterMat); run.position.set(0, 0.07, 3.0); root.add(run);
    this.drinkAt = new THREE.Vector3().copy(this.centre).add(new THREE.Vector3(Math.sin(face) * 6.1, 0, Math.cos(face) * 6.1));   // at the pool's rim, facing the statue
    this.drinkAt.y = heightAt(this.drinkAt.x, this.drinkAt.z);

    // ── the light: a shaft of late sun through the canopy onto the statue, and motes drifting in it (unlit,
    //    additive, fog off; a real light would change every lit material's pipeline) ──
    this.shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 4.2, 26, 20, 1, true).translate(0, 13, 0),
      new THREE.MeshBasicNodeMaterial({ color: 0xffe2a8, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    this.shaft.position.set(x, y, z); this.shaft.rotation.set(0.18, 0, -0.22); this.group.add(this.shaft);
    const moteMat = new THREE.MeshBasicNodeMaterial({ color: 0xfff0c8, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    this.motes = new THREE.InstancedMesh(new THREE.SphereGeometry(0.025, 5, 3), moteMat, 60);
    this.motes.frustumCulled = false; this.group.add(this.motes);
    for (let i = 0; i < 60; i++) this.moteSeed.push({ a: Math.random() * 6.28, r: 0.4 + Math.random() * 3, h: Math.random() * 5, s: 0.2 + Math.random() * 0.5 });

    // ── the lantern trail from the road: ishi-dōrō, moss on the caps, a faint glow in the fire box ──
    const glow = new THREE.MeshBasicNodeMaterial({ color: 0xffc070, fog: false });
    const post = new THREE.CylinderGeometry(0.11, 0.14, 0.8, 8), base = new THREE.CylinderGeometry(0.28, 0.32, 0.18, 8), box = new THREE.BoxGeometry(0.42, 0.34, 0.42), win = new THREE.BoxGeometry(0.2, 0.16, 0.44), cap = new THREE.ConeGeometry(0.42, 0.3, 4), knob = new THREE.SphereGeometry(0.07, 6, 4);
    SHRINE_TRAIL.forEach(([lx, lz], i) => {
      const g = new THREE.Group(), ly = heightAt(lx, lz);
      g.position.set(lx, ly, lz); g.rotation.y = 0.4 + i * 0.3; g.scale.setScalar(0.9 + (i % 2) * 0.15);
      const parts: [THREE.BufferGeometry, THREE.Material, number][] = [[base, stone, 0.09], [post, stone, 0.58], [box, stone, 1.15], [cap, i % 2 ? moss : stone, 1.47], [knob, stone, 1.66]];
      for (const [geo, mat, h] of parts) { const m = new THREE.Mesh(geo, mat); m.position.y = h; if (geo === cap) m.rotation.y = Math.PI / 4; m.castShadow = true; g.add(m); }
      const w = new THREE.Mesh(win, glow); w.position.y = 1.15; g.add(w);
      this.group.add(g);
    });
    this.trailHead = new THREE.Vector3(SHRINE_TRAIL[0][0], heightAt(...SHRINE_TRAIL[0]), SHRINE_TRAIL[0][1]);
  }

  /** The blessing's numbers. */
  get damageMul() { return this.blessed ? 1.2 : 1; }

  update(dt: number) {
    this.t += dt;
    const m4 = new THREE.Matrix4(), c = this.centre;
    for (let i = 0; i < this.moteSeed.length; i++) {
      const s = this.moteSeed[i], a = s.a + this.t * s.s * 0.3, h = (s.h + this.t * s.s * 0.25) % 5.5;
      m4.makeTranslation(c.x + Math.sin(a) * s.r, c.y + 0.4 + h, c.z + Math.cos(a) * s.r);
      this.motes.setMatrixAt(i, m4);
    }
    this.motes.instanceMatrix.needsUpdate = true;
    (this.shaft.material as THREE.MeshBasicNodeMaterial).opacity = 0.06 + 0.015 * Math.sin(this.t * 0.7) + (this.blessed ? 0.02 : 0);
    this.water.position.y = 0.08 + 0.008 * Math.sin(this.t * 1.3);
  }
}

/** The raiders' hidden camp: two tents, a fire pit, loot. The fire is burned out with interact once the guards fall. */
export function buildCamp(heightAt: HeightAt) {
  const g = new THREE.Group(); g.name = 'raiderCamp';
  const { x, z } = CAMP, y = heightAt(x, z);
  const canvas = new THREE.MeshStandardNodeMaterial({ color: 0x7a6a52, roughness: 0.95, side: THREE.DoubleSide });
  const wood = new THREE.MeshStandardNodeMaterial({ color: 0x4a3524, roughness: 0.85 });
  for (const [dx, dz, r] of [[-3.5, 1.5, 0.4], [3.2, 2.2, -0.5]] as const) {
    const t = new THREE.Mesh(new THREE.ConeGeometry(1.9, 2.4, 6, 1, true), canvas); t.position.set(x + dx, heightAt(x + dx, z + dz) + 1.2, z + dz); t.rotation.y = r; t.castShadow = true; g.add(collide(t));
  }
  const fireAt = new THREE.Vector3(x, y, z);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2, s = new THREE.Mesh(new THREE.DodecahedronGeometry(0.16, 0), new THREE.MeshStandardNodeMaterial({ color: 0x5a5650, roughness: 1 })); s.position.set(x + Math.sin(a) * 0.65, y + 0.06, z + Math.cos(a) * 0.65); g.add(s); }
  for (let i = 0; i < 4; i++) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.9, 6), wood); l.position.set(x, y + 0.18, z); l.rotation.set(Math.PI / 2 - 0.4, i * 0.8, 0); g.add(l); }
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.9, 8, 1, true).translate(0, 0.55, 0), new THREE.MeshBasicNodeMaterial({ color: 0xff9a3a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  flame.position.copy(fireAt); g.add(flame);
  // loot: crates and a stack of stolen rice bales
  const crate = new THREE.BoxGeometry(0.7, 0.6, 0.7), bale = new THREE.CylinderGeometry(0.32, 0.32, 0.8, 10);
  const straw = new THREE.MeshStandardNodeMaterial({ color: 0xb49a62, roughness: 1 });
  [[1.8, -2.4], [2.4, -1.9], [-2, -2.6]].forEach(([dx, dz], i) => { const c = new THREE.Mesh(i < 2 ? crate : bale, i < 2 ? wood : straw); c.position.set(x + dx, heightAt(x + dx, z + dz) + 0.32, z + dz); if (i === 2) c.rotation.z = Math.PI / 2; c.castShadow = true; g.add(c); });
  let burnt = false, t = 0;
  return {
    group: g, fireAt,
    get burnt() { return burnt; },
    burn() { burnt = true; flame.scale.set(2.4, 3.2, 2.4); },
    update(dt: number) {
      t += dt;
      if (!burnt) { flame.scale.y = 1 + 0.15 * Math.sin(t * 9) + 0.1 * Math.sin(t * 23); return; }
      // burnt: a last flare, then embers
      const k = Math.max(0.15, flame.scale.y - dt * 0.6); flame.scale.set(k * 0.8, k, k * 0.8);
      (flame.material as THREE.MeshBasicNodeMaterial).color.setHex(k > 0.5 ? 0xff8a2a : 0xc0441a);
    },
  };
}

/** The Guiding Petals: a stream of glowing petals that flows from Haru toward a point, low over the ground. */
export class GuidePetals {
  readonly mesh: THREE.InstancedMesh;
  private p: { k: number; off: THREE.Vector3; spin: number }[] = [];
  private target: THREE.Vector3 | null = null;
  private showT = 0;
  enabled = false;
  constructor(private heightAt: HeightAt, n = 48) {
    const mat = new THREE.MeshBasicNodeMaterial({ color: 0xffc8d8, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.12, 0.08), mat, n);
    this.mesh.frustumCulled = false; this.mesh.visible = false;
    for (let i = 0; i < n; i++) this.p.push({ k: i / n, off: new THREE.Vector3((Math.random() - 0.5) * 0.8, Math.random() * 0.5, (Math.random() - 0.5) * 0.8), spin: Math.random() * 6 });
  }
  /** Show them toward `to` for `secs` (they fade after). */
  show(to: THREE.Vector3 | null, secs = 14) { if (!this.enabled || !to) return false; this.target = to.clone(); this.showT = secs; return true; }
  get showing() { return this.showT > 0; }
  update(dt: number, from: THREE.Vector3, to: THREE.Vector3 | null) {
    if (to) this.target = to.clone();
    this.showT -= dt;
    if (this.showT <= 0 || !this.target) { this.mesh.visible = false; return; }
    this.mesh.visible = true;
    const dir = this.target.clone().sub(from).setY(0); const d = dir.length(); if (d < 2) { this.showT = 0; return; } dir.normalize();
    const L = Math.min(28, d), side = new THREE.Vector3(-dir.z, 0, dir.x), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    const fade = Math.min(1, this.showT / 2);
    for (let i = 0; i < this.p.length; i++) {
      const s = this.p[i]; s.k = (s.k + dt * 0.11) % 1; s.spin += dt * 2.4;
      const along = 1.2 + s.k * L, wob = Math.sin(s.k * 9 + s.spin) * 0.6;
      const x = from.x + dir.x * along + side.x * (wob + s.off.x), z = from.z + dir.z * along + side.z * (wob + s.off.z);
      const y = this.heightAt(x, z) + 0.7 + s.off.y + Math.sin(s.k * 12 + i) * 0.25;
      const sc = Math.sin(s.k * Math.PI) * fade;
      q.setFromEuler(e.set(s.spin, s.spin * 0.7, 0));
      m4.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sc, sc, sc));
      this.mesh.setMatrixAt(i, m4);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
