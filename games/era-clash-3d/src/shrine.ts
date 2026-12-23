// The Archangel's Glade (docs/era-clash-3d-forest-road.md, phase 5): a clearing off the forest road past the river
// bridge, on the east side. A trail of moss-grown stone lanterns leads in from the road. In the glade stands a
// weathered stone statue of Michael the archangel, wings raised, sword lifted over a spring that rises from the
// altar at his feet. Drinking (interact) grants the blessing (harder blows, health that returns between fights) and
// unlocks the Guiding Petals: a stream of glowing petals that drifts from Haru toward the current objective.
// No Elohim or Void canon is invented here; the journal text for "Mystery I" stays Kenne's to write.
import * as THREE from 'three/webgpu';
import { color, normalView, positionViewDirection, smoothstep, uv } from 'three/tsl';
import { collide } from './core/collision';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { archangel, foot, springStones } from './archangel';
import { weatherBuilding } from './buildingWeather';
import { builtMaterial } from './builtSurfaces';
import { toro } from './outworksKit';

/** The glade's centre and the clearing the forest keeps open round it (chapter1 plants no trees inside). */
export const SHRINE = { x: 27, z: -168, clear: 14 };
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
    // grey granite, a hundred years in the rain (builtSurfaces.ts, buildingWeather.ts), and the same under moss
    const stone = weatherBuilding(builtMaterial('granite', { tint: [0.92, 0.92, 0.9] }), 'stone', { stain: 0.8, moss: 0.75 });
    const carved = weatherBuilding(builtMaterial('granite', { tint: [0.8, 0.8, 0.77], scale: 0.42, bump: 0.45 }), 'stone', { stain: 0.9, moss: 0.6 });   // rubbed smooth
    const moss = weatherBuilding(builtMaterial('granite', { tint: [0.6, 0.62, 0.52] }), 'stone', { stain: 0.6, moss: 1 });
    const verdigris = builtMaterial('bronze', { tint: [0.16, 0.24, 0.19], metal: 0.35, rough: 1.2 });
    // the statue faces the trail (west-southwest, toward the road)
    const face = Math.atan2(SHRINE_TRAIL[0][0] - x, SHRINE_TRAIL[0][1] - z);
    const root = new THREE.Group(); root.position.set(x, y, z); root.rotation.y = face; this.group.add(root);

    // ── the archangel on his plinth, the altar, the basin and the pool's stones (archangel.ts) ──
    const add = (g: THREE.BufferGeometry, m: THREE.Material, y0 = 0, solid = false) => { const o = new THREE.Mesh(g, m); o.position.y = y0; o.castShadow = o.receiveShadow = true; root.add(solid ? collide(o) : o); return o; };
    const spring = springStones(), fig = archangel();
    add(foot(spring.cut), stone, 0, true); add(foot(spring.moss), moss);
    add(foot(fig.stone, -1.6), carved, 1.6); add(fig.bronze, verdigris, 1.6);
    const altar = new THREE.Group(); altar.position.set(0, 0, 2.3); root.add(altar);
    const pool = new THREE.Group(); pool.position.set(0, 0, 3.9); root.add(pool);
    const waterMat = new THREE.MeshStandardNodeMaterial({ color: 0x1d3c44, roughness: 0.04, metalness: 0.25, emissive: new THREE.Color(0x0b2a30), emissiveIntensity: 0.6 });
    this.water = new THREE.Mesh(new THREE.CircleGeometry(1.65, 32).rotateX(-Math.PI / 2), waterMat); this.water.position.y = 0.08; pool.add(this.water);
    const bowlWater = new THREE.Mesh(new THREE.CircleGeometry(0.38, 18).rotateX(-Math.PI / 2), waterMat); bowlWater.position.y = 1.055; altar.add(bowlWater);
    // a runnel from the altar to the pool
    const run = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 1.0), waterMat); run.position.set(0, 0.07, 3.0); root.add(run);
    this.drinkAt = new THREE.Vector3().copy(this.centre).add(new THREE.Vector3(Math.sin(face) * 6.1, 0, Math.cos(face) * 6.1));   // at the pool's rim, facing the statue
    this.drinkAt.y = heightAt(this.drinkAt.x, this.drinkAt.z);

    // ── the light: a shaft of late sun through the canopy onto the statue, and motes drifting in it (unlit,
    //    additive, fog off; a real light would change every lit material's pipeline) ──
    this.shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 4.2, 26, 20, 1, true).translate(0, 13, 0),
      new THREE.MeshBasicNodeMaterial({ color: 0xffe2a8, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    // no edge to it: gone where it is seen side-on, at the canopy and at the ground
    (this.shaft.material as THREE.MeshBasicNodeMaterial).colorNode = color(0xffe2a8).mul(smoothstep(0.05, 0.95, normalView.dot(positionViewDirection).abs()).pow(1.5)).mul(smoothstep(0, 0.3, uv().y)).mul(smoothstep(1, 0.6, uv().y)).mul(1.6);
    this.shaft.position.set(x, y, z); this.shaft.rotation.set(0.18, 0, -0.22); this.group.add(this.shaft);
    const moteMat = new THREE.MeshBasicNodeMaterial({ color: 0xfff0c8, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    this.motes = new THREE.InstancedMesh(new THREE.SphereGeometry(0.025, 5, 3), moteMat, 60);
    this.motes.frustumCulled = false; this.group.add(this.motes);
    for (let i = 0; i < 60; i++) this.moteSeed.push({ a: Math.random() * 6.28, r: 0.4 + Math.random() * 3, h: Math.random() * 5, s: 0.2 + Math.random() * 0.5 });

    // ── the lantern trail from the road: ishi-dōrō, moss on the caps, a faint glow in the fire box ──
    const glow = new THREE.MeshBasicNodeMaterial({ color: 0xffc070, fog: false });
    const parts: Partial<Record<'quoin' | 'wood', THREE.BufferGeometry[]>> = {};
    SHRINE_TRAIL.forEach(([lx, lz], i) => toro((g, k) => { (parts[k as 'quoin' | 'wood'] ??= []).push(foot(g.clone()).applyMatrix4(new THREE.Matrix4().makeRotationY(0.4 + i * 0.3).setPosition(lx, heightAt(lx, lz), lz))); }, 0.9 + (i % 2) * 0.15));
    for (const [g, m] of [[parts.quoin, moss], [parts.wood, glow]] as const) { const o = new THREE.Mesh(mergeGeometries(g!)!, m); o.castShadow = m === moss; o.receiveShadow = true; this.group.add(o); }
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
