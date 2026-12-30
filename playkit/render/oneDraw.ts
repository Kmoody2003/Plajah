/**
 * Hundreds of small plain things (lamp posts, sign posts, rail pieces, stands) drawn as a handful of draws, for slow processors: phones, Android XR, Quest.
 *
 * A draw costs a headset's processor the same whether it holds two triangles or a million. Things without pictures on them differ only in their colour,
 * roughness, metal and glow, so one shader can draw them all: every point carries the number of its material, and a small picture (the palette) holds what
 * each material looks like now. Lamps that go on at night still go on: the palette is compared with the materials every frame.
 *
 * As in `NearOnly` the things themselves are left as they are, only not drawn: hiding one, moving one, knocking a post over all still work. What moves
 * is given back and draws itself again. A group is drawn only once its shader is there (`ready`); until then the things draw themselves.
 */
import * as THREE from 'three';

export interface OneDrawOptions {
  /** false: everything is drawn as it was made */
  on: () => boolean;
  /** where the merged meshes hang: it must stand at the origin */
  scene: THREE.Object3D;
  /** the group's shader is built. Asked every frame until it is: the place to have it built */
  ready?: (mesh: THREE.Mesh) => boolean;
  /** a copy goes when its radius over its distance falls under this; a thing of its own, under twice this */
  tiny?: number;
  /** metres past which nothing casts a shadow */
  shadow?: number;
  /** metres: only what comes this near is taken in, so a large world does not fill the memory */
  within?: number;
  /** more triangles than this in one thing: it is worth its own draw */
  most?: number;
}

type Std = THREE.MeshStandardMaterial;
const own = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
const WIDE = 256;
const plain = (m: THREE.Material): boolean => { for (const v of Object.values(m)) if ((v as THREE.Texture | null)?.isTexture) return false; return true; };

/** the kind of draw a thing can share, or null where it needs its own */
export function sharedKind(mesh: THREE.Mesh, most = 8000): string | null {
  const m = mesh.material as Std, g = mesh.geometry, i = mesh as THREE.InstancedMesh, u = mesh.userData;
  if (!m || Array.isArray(m) || !g?.attributes?.position || (mesh as THREE.SkinnedMesh).isSkinnedMesh || (mesh as unknown as THREE.BatchedMesh).isBatchedMesh || !mesh.layers.mask || u.nearOnly || u.oneDraw || u.dynamicInstanced) return null;
  const basic = (m as unknown as THREE.MeshBasicMaterial).isMeshBasicMaterial;
  if (m.type !== 'MeshStandardMaterial' && m.type !== 'MeshBasicMaterial') return null;
  if (m.transparent || m.wireframe || m.alphaTest > 0 || m.alphaHash || !m.depthTest || !m.depthWrite || !m.colorWrite || m.stencilWrite || !m.fog || !m.toneMapped || m.blending !== THREE.NormalBlending || m.clippingPlanes?.length || !plain(m)) return null;
  if (m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile || own(m, 'customProgramCacheKey') || Object.keys(m.defines ?? {}).some((k) => k !== 'STANDARD')) return null;
  if (own(mesh, 'onBeforeRender') || own(mesh, 'onAfterRender') || own(mesh, 'onBeforeShadow') || mesh.customDepthMaterial || mesh.morphTargetInfluences?.length || g.morphAttributes.position) return null;
  if ((g as THREE.InstancedBufferGeometry).isInstancedBufferGeometry || g.drawRange.start !== 0 || g.drawRange.count !== Infinity) return null;
  const held = (a?: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | null): boolean => !!a && !(a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute && a.array?.length >= a.count * a.itemSize;
  if (!held(g.attributes.position as THREE.BufferAttribute) || (!basic && !held(g.attributes.normal as THREE.BufferAttribute)) || (g.index && !held(g.index)) || (m.vertexColors && !held(g.attributes.color as THREE.BufferAttribute))) return null;
  if (m.vertexColors && (g.attributes.color as THREE.BufferAttribute).itemSize !== 3) return null;
  if (i.isInstancedMesh && (!held(i.instanceMatrix) || i.instanceMatrix.usage === THREE.StreamDrawUsage || i.morphTexture || (i.instanceColor && !held(i.instanceColor)))) return null;
  const t = (g.index ? g.index.count : g.attributes.position.count) / 3 * (i.isInstancedMesh ? i.instanceMatrix.count : 1); if (!t || t > most) return null;
  return [m.side, m.shadowSide ?? '-', basic ? 0 : +m.flatShading, basic ? 1 : +mesh.receiveShadow, basic ? 1 : m.envMapIntensity, m.polygonOffset ? m.polygonOffsetFactor + ':' + m.polygonOffsetUnits : '', mesh.renderOrder].join('|');
}

/** the shared shader: a standard one that asks the palette */
export function paletteMaterial(palette: THREE.DataTexture): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ name: 'one-draw' });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.pkPalette = { value: palette };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 pkTint; uniform highp sampler2D pkPalette; varying vec4 vPkA; varying vec4 vPkB;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nint pkId = int(pkTint.a * 255.0 + 0.5); vPkA = texelFetch(pkPalette, ivec2(pkId, 0), 0); vPkB = texelFetch(pkPalette, ivec2(pkId, 1), 0); vPkA.rgb *= pkTint.rgb * pkTint.rgb;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vPkA; varying vec4 vPkB;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = vPkA.rgb;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vPkA.a;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vPkB.a;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = vPkB.rgb;');
  };
  m.customProgramCacheKey = () => 'pk-one-draw-1';
  return m;
}

interface Source { mesh: THREE.Mesh; group: Group; place: THREE.Matrix4; made: number; tinted: number; count: number; vert: number; verts: number; tri: number; tris: number; copies: number; seen: boolean; casts: boolean; mask: number; moves: number; material: THREE.Material;
  /** x, y, z and radius of each copy */ spots: Float32Array }
interface Group { key: string; mesh: THREE.Mesh; sources: Source[]; verts: number; tris: number; order: Uint32Array; shown: boolean; dirty: boolean; at: THREE.Vector3; casting: number }

/** a colour part as a byte; the shader squares it, so dark ones keep their steps */
const root8 = (v: number): number => Math.round(Math.sqrt(Math.max(0, Math.min(1, v))) * 255);
const HIDDEN = new THREE.Matrix4(), M = new THREE.Matrix4(), N = new THREE.Matrix3(), V = new THREE.Vector3(), C = new THREE.Color();

export class OneDraw {
  enabled = true;
  readonly groups = new Map<string, Group>();
  private readonly o: Required<OneDrawOptions>; private readonly known = new WeakSet<THREE.Mesh>(); private wait: { mesh: THREE.Mesh; key: string; /** where it is, and how far it reaches */ x: number; y: number; z: number; r: number }[] = []; private far: OneDraw['wait'] = []; private readonly from = new THREE.Vector3(Infinity, 0, 0);
  private readonly slots = new Map<THREE.Material, number>(); private readonly data = new Float32Array(WIDE * 2 * 4); readonly palette: THREE.DataTexture;
  constructor(o: OneDrawOptions) {
    this.o = { ready: () => true, tiny: 0.0015, shadow: 420, within: 2500, most: 8000, ...o };
    this.palette = new THREE.DataTexture(this.data, WIDE, 2, THREE.RGBAFormat, THREE.FloatType);
  }
  get stats(): { waiting: number; /** too far off to take in */ away: number; mb: number; groups: number; shown: number; things: number; full: number; now: number } {
    let shown = 0, things = 0, full = 0, now = 0, mb = 0; for (const g of this.groups.values()) { shown += +g.shown; things += g.sources.length; full += g.tris; const a = g.mesh.geometry; mb += (a.attributes.position.count * 20 + a.index!.count * 4) / 1e6; if (g.shown) now += g.mesh.geometry.drawRange.count / 3; }
    return { waiting: this.wait.length, away: this.far.length, mb: Math.round(mb), groups: this.groups.size, shown, things, full, now };
  }

  /** what can share a draw under `root`. What another keeper has taken (`leave`) is passed over; cheap to call again. */
  add(root: THREE.Object3D, leave: (m: THREE.Mesh) => boolean = () => false): void {
    const visit = (x: THREE.Object3D): void => {
      const m = x as THREE.Mesh;
      if (m.isMesh && (m.visible || m.userData.chunked) && !this.known.has(m) && !leave(m)) { const key = sharedKind(m, this.o.most); if (key !== null) { this.known.add(m); this.far.push({ mesh: m, key, ...this.place(m) }); this.from.x = Infinity; } }
      if (x.visible) for (const c of x.children) visit(c);
    };
    visit(root);
  }

  private place(m: THREE.Mesh): { x: number; y: number; z: number; r: number } {
    const i = m as THREE.InstancedMesh, own = i.isInstancedMesh ? i.boundingSphere : null; if (!own && !m.geometry.boundingSphere) m.geometry.computeBoundingSphere(); m.updateWorldMatrix(true, false);
    if (i.isInstancedMesh && !own) i.computeBoundingSphere(); const s = (i.isInstancedMesh ? i.boundingSphere! : m.geometry.boundingSphere!).clone().applyMatrix4(m.matrixWorld); if (i.isInstancedMesh && !own) i.boundingSphere = null;       // not kept: its copies may still change
    return { x: s.center.x, y: s.center.y, z: s.center.z, r: s.radius };
  }

  /** the number of a material, or -1 where the palette is full */
  private slot(m: THREE.Material): number {
    let n = this.slots.get(m); if (n !== undefined) return n; if (this.slots.size >= WIDE) return -1;
    n = this.slots.size; this.slots.set(m, n); return n;
  }
  /** the palette as the materials are now */
  private look(): void {
    const d = this.data; let changed = false;
    const put = (i: number, v: number): void => { const f = Math.fround(v); if (d[i] !== f) { d[i] = f; changed = true; } };
    for (const [m, n] of this.slots) {
      const s = m as Std, a = n * 4, b = (WIDE + n) * 4;
      if (s.isMeshStandardMaterial) { put(a, s.color.r); put(a + 1, s.color.g); put(a + 2, s.color.b); put(a + 3, s.roughness); const e = s.emissiveIntensity; put(b, s.emissive.r * e); put(b + 1, s.emissive.g * e); put(b + 2, s.emissive.b * e); put(b + 3, s.metalness); }
      else { put(a, 0); put(a + 1, 0); put(a + 2, 0); put(a + 3, 1); put(b, s.color.r); put(b + 1, s.color.g); put(b + 2, s.color.b); put(b + 3, 1); }      // not lit: all of it is glow
    }
    if (changed) this.palette.needsUpdate = true;
  }

  private group(key: string, like: THREE.Mesh, verts: number, tris: number): Group {
    let g = this.groups.get(key); const m0 = like.material as Std;
    if (!g) {
      const m = paletteMaterial(this.palette); m.side = m0.side; m.shadowSide = m0.shadowSide; m.polygonOffset = m0.polygonOffset; m.polygonOffsetFactor = m0.polygonOffsetFactor; m.polygonOffsetUnits = m0.polygonOffsetUnits;
      if (m0.isMeshStandardMaterial) { m.flatShading = m0.flatShading; m.envMapIntensity = m0.envMapIntensity; }
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), m); mesh.name = 'one-draw ' + key; mesh.userData.oneDraw = true; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.raycast = () => undefined; mesh.layers.mask = 0;
      mesh.castShadow = false; mesh.receiveShadow = key.split('|')[3] === '1'; mesh.renderOrder = like.renderOrder;
      g = { key, mesh, sources: [], verts: 0, tris: 0, order: new Uint32Array(0), shown: false, dirty: true, at: new THREE.Vector3(), casting: 0 }; this.groups.set(key, g);
      // what casts comes first in the list: the sun is shown only that much of it
      const it = g; let full = 0; mesh.onBeforeShadow = () => { full = it.mesh.geometry.drawRange.count; it.mesh.geometry.setDrawRange(0, it.casting); }; mesh.onAfterShadow = () => it.mesh.geometry.setDrawRange(0, full);
      this.size(g, verts, tris); this.o.scene.add(mesh);
    } else if (g.verts + verts > g.mesh.geometry.attributes.position.count || g.tris + tris > g.order.length / 3) this.size(g, Math.ceil((g.verts + verts) * 1.4), Math.ceil((g.tris + tris) * 1.4));
    return g;
  }
  private size(g: Group, verts: number, tris: number): void {
    const was = g.mesh.geometry, now = new THREE.BufferGeometry(), copy = <T extends Float32Array | Int8Array | Uint8Array>(k: string, to: T): T => { const a = was.attributes[k]; if (a) to.set(a.array as never); return to; };
    now.setAttribute('position', new THREE.BufferAttribute(copy('position', new Float32Array(verts * 3)), 3)); now.setAttribute('normal', new THREE.BufferAttribute(copy('normal', new Int8Array(verts * 4)), 4, true)); now.setAttribute('pkTint', new THREE.BufferAttribute(copy('pkTint', new Uint8Array(verts * 4)), 4, true));
    const order = new Uint32Array(tris * 3); order.set(g.order.subarray(0, Math.min(order.length, g.order.length))); g.order = order;
    const index = new THREE.BufferAttribute(new Uint32Array(tris * 3), 1); index.setUsage(THREE.DynamicDrawUsage); now.setIndex(index); now.setDrawRange(0, 0); now.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    g.mesh.geometry = now; g.dirty = true; was.dispose();
  }

  /** a thing's points, in the world. Returns false where its colours do not fit */
  private *write(s: Source): Generator<void, boolean> {
    const { mesh, group: g } = s, geo = mesh.geometry, i = mesh as THREE.InstancedMesh, m = mesh.material as Std, p = geo.attributes.position, n = geo.attributes.normal, vc = m.vertexColors ? geo.attributes.color : null, id = this.slot(m), P = g.mesh.geometry.attributes, pos = P.position.array as Float32Array, nor = P.normal.array as Int8Array, tint = P.pkTint.array as Uint8Array;
    if (id < 0) return false; if (!geo.boundingSphere) geo.computeBoundingSphere(); const ball = geo.boundingSphere!, each = p.count; let v = s.vert, fits = true, work = 0;
    s.made = i.isInstancedMesh ? i.instanceMatrix.version : 0; s.tinted = i.instanceColor?.version ?? 0; s.count = i.isInstancedMesh ? i.count : 1; s.place.copy(mesh.matrixWorld);
    for (let k = 0; k < s.copies; k++) {
      const there = k < s.count; if (!i.isInstancedMesh) M.copy(mesh.matrixWorld); else if (there) M.fromArray(i.instanceMatrix.array, k * 16).premultiply(mesh.matrixWorld); else M.copy(HIDDEN);
      N.getNormalMatrix(M); C.setRGB(1, 1, 1); if (i.instanceColor && there) C.fromArray(i.instanceColor.array, k * i.instanceColor.itemSize);
      V.copy(ball.center).applyMatrix4(M); const r = there ? ball.radius * M.getMaxScaleOnAxis() : 0; s.spots[k * 4] = V.x; s.spots[k * 4 + 1] = V.y; s.spots[k * 4 + 2] = V.z; s.spots[k * 4 + 3] = r;
      // numbers of its own from here on: another thing may be written while this one rests
      const [a0, a1, a2, , a4, a5, a6, , a8, a9, a10, , a12, a13, a14] = M.elements, [n0, n1, n2, n3, n4, n5, n6, n7, n8] = N.elements, cr = C.r, cg = C.g, cb = C.b, tr = root8(cr), tg = root8(cg), tb = root8(cb); if (cr > 1.004 || cg > 1.004 || cb > 1.004) fits = false;
      for (let j = 0; j < each; j++, v++) {
        if (++work % 1500 === 0) yield;
        const x = p.getX(j), y = p.getY(j), z = p.getZ(j), o3 = v * 3, o4 = v * 4; pos[o3] = a0 * x + a4 * y + a8 * z + a12; pos[o3 + 1] = a1 * x + a5 * y + a9 * z + a13; pos[o3 + 2] = a2 * x + a6 * y + a10 * z + a14;
        if (n) { const nx = n.getX(j), ny = n.getY(j), nz = n.getZ(j), X = n0 * nx + n3 * ny + n6 * nz, Y = n1 * nx + n4 * ny + n7 * nz, Z = n2 * nx + n5 * ny + n8 * nz, l = 127 / (Math.sqrt(X * X + Y * Y + Z * Z) || 1); nor[o4] = Math.round(X * l); nor[o4 + 1] = Math.round(Y * l); nor[o4 + 2] = Math.round(Z * l); } else nor[o4 + 1] = 127;
        if (vc) { const R = cr * vc.getX(j), G = cg * vc.getY(j), B = cb * vc.getZ(j); if (R > 1.004 || G > 1.004 || B > 1.004) fits = false; tint[o4] = root8(R); tint[o4 + 1] = root8(G); tint[o4 + 2] = root8(B); } else { tint[o4] = tr; tint[o4 + 1] = tg; tint[o4 + 2] = tb; }
        tint[o4 + 3] = id;
      }
    }
    for (const k of ['position', 'normal', 'pkTint']) { const a = P[k] as THREE.BufferAttribute; a.addUpdateRange(s.vert * a.itemSize, s.verts * a.itemSize); a.needsUpdate = true; }
    return fits;
  }

  private *take(mesh: THREE.Mesh, key: string): Generator<void, void> {
    const geo = mesh.geometry, i = mesh as THREE.InstancedMesh, copies = i.isInstancedMesh ? i.instanceMatrix.count : 1, each = geo.attributes.position.count, tri = (geo.index ? geo.index.count : each) / 3, verts = each * copies, tris = tri * copies;
    // room for all of its kind that wait, so a group is made once
    let v = verts, t = tris; if (!this.groups.has(key)) { for (const w of this.wait) if (w.key === key) { const a = w.mesh as THREE.InstancedMesh, c = a.isInstancedMesh ? a.instanceMatrix.count : 1, q = w.mesh.geometry; v += q.attributes.position.count * c; t += (q.index ? q.index.count : q.attributes.position.count) / 3 * c; } v = Math.ceil(v * 1.15); t = Math.ceil(t * 1.15); }
    const g = this.group(key, mesh, v, t), s: Source = { mesh, group: g, place: new THREE.Matrix4(), made: 0, tinted: 0, count: 0, vert: g.verts, verts, tri: g.tris, tris: tri, copies, seen: false, casts: false, mask: mesh.layers.mask, moves: 0, material: mesh.material as THREE.Material, spots: new Float32Array(copies * 4) };
    if (!(yield* this.write(s))) return;                                      // its place in the group is used by the next one
    const flip = mesh.matrixWorld.determinant() < 0, ix = geo.index?.array; let q = s.tri * 3;
    for (let k = 0; k < copies; k++) for (let j = 0; j < tri; j++) for (let c = 0; c < 3; c++) { const at = j * 3 + (flip && c ? 3 - c : c); g.order[q++] = s.vert + k * each + (ix ? ix[at] : at); }
    g.verts += verts; g.tris += tris; g.sources.push(s); g.dirty = true;
  }

  private job: Generator<void, void> | null = null;
  /** merges what is within reach of `eye` for about `ms` milliseconds: best while a menu or a film covers the picture */
  prepare(ms: number, eye: THREE.Vector3): void {
    if (this.from.distanceToSquared(eye) > 200 * 200 || this.from.x === Infinity) {
      this.from.copy(eye); const { within } = this.o, d = (w: OneDraw['wait'][number]): number => Math.hypot(w.x - eye.x, w.y - eye.y, w.z - eye.z) - w.r, all = this.wait.concat(this.far); this.wait = all.filter((w) => d(w) < within).sort((a, b) => d(a) - d(b)); this.far = all.filter((w) => d(w) >= within);
    }
    const end = performance.now() + ms;
    while (performance.now() < end) {
      if (!this.job) { const w = this.wait.shift(); if (!w) return; if (!w.mesh.parent) continue; w.mesh.updateWorldMatrix(true, false); this.job = this.take(w.mesh, w.key); }
      if (this.job.next().done) this.job = null;
    }
  }

  private seen(m: THREE.Object3D): boolean { let o: THREE.Object3D | null = m; while (o) { if (!o.visible) return false; if (o === this.o.scene) return true; o = o.parent; } return false; }

  /** once a frame, before drawing */
  update(eye: THREE.Vector3, step = 30): void {
    const on = this.enabled && this.o.on();
    if (!on) { for (const g of this.groups.values()) { if (g.shown) this.show(g, false); if (g.sources.length) this.o.ready(g.mesh); } return; }                    // its shader can be built meanwhile
    this.look(); let due: Group | null = null, far = step * step * 0.25;
    for (const g of this.groups.values()) {
      for (let k = g.sources.length - 1; k >= 0; k--) {
        const s = g.sources[k], m = s.mesh as THREE.InstancedMesh, seen = this.seen(m);
        if (seen !== s.seen || m.castShadow !== s.casts) { s.seen = seen; s.casts = m.castShadow; g.dirty = true; }
        if (!seen) continue;
        if (m.material !== s.material || !s.place.equals(m.matrixWorld)) { this.release(s); continue; }                      // it moves, or is painted anew: it draws itself from now on
        if (m.isInstancedMesh && (m.instanceMatrix.version !== s.made || m.count !== s.count || (m.instanceColor?.version ?? 0) !== s.tinted)) {
          if (++s.moves > 12) { this.release(s); continue; }
          const w = this.write(s); while (!w.next().done) { /* a post knocked over: a few hundred points */ } g.dirty = true;
        }
      }
      if (!g.shown) { if (g.sources.length > 1 && this.o.ready(g.mesh)) { this.fill(g, eye, step); this.show(g, true); } continue; }
      const d = g.at.distanceToSquared(eye); if (g.dirty || d > step * step) { if (g.dirty) for (const s of g.sources) s.mesh.layers.mask = 0; this.fill(g, eye, step); } else if (d > far) { far = d; due = g; }
    }
    if (due) this.fill(due, eye, step);
  }

  /** the list of what is in reach */
  private fill(g: Group, eye: THREE.Vector3, step: number): void {
    const { tiny, shadow } = this.o, index = g.mesh.geometry.index!, to = index.array as Uint32Array; let q = 0;
    const pass = (casting: boolean): void => {
      for (const s of g.sources) {
        if (!s.seen || (casting && !s.casts)) continue; const cut = (s.mesh.userData.farCut as number | undefined) ?? Infinity, by = s.copies > 1 ? tiny : tiny * 2, run = s.tris * 3;
        for (let k = 0; k < s.count; k++) {
          const r = s.spots[k * 4 + 3]; if (r <= 0) continue; const d = Math.hypot(s.spots[k * 4] - eye.x, s.spots[k * 4 + 1] - eye.y, s.spots[k * 4 + 2] - eye.z) - step; if (r < d * by || d - r > cut) continue;
          if (s.casts && (d - r < shadow) !== casting) continue; const from = s.tri * 3 + k * run; to.set(g.order.subarray(from, from + run), q); q += run;
        }
      }
    };
    pass(true); g.casting = q; pass(false);
    g.mesh.castShadow = g.casting > 0; g.mesh.geometry.setDrawRange(0, q); g.mesh.visible = q > 0; index.clearUpdateRanges(); index.addUpdateRange(0, q); if (q) index.needsUpdate = true; g.at.copy(eye); g.dirty = false;
  }

  private show(g: Group, on: boolean): void { g.shown = on; g.mesh.layers.mask = on ? 1 : 0; for (const s of g.sources) s.mesh.layers.mask = on ? 0 : s.mask; }
  private release(s: Source): void { s.mesh.layers.mask = s.mask; s.group.sources.splice(s.group.sources.indexOf(s), 1); s.group.dirty = true; }
  dispose(): void { for (const g of this.groups.values()) { this.show(g, false); g.mesh.removeFromParent(); g.mesh.geometry.dispose(); (g.mesh.material as THREE.Material).dispose(); } this.groups.clear(); this.wait = []; this.far = []; this.job = null; this.palette.dispose(); }
}

/**
 * Still meshes that share a parent, as one shape that only the sun sees: a wall's material does not matter to its shadow, so thirty materials need not be
 * thirty shadow draws. The meshes stop casting; the shape returned casts for them. One shape for each side the shadow is taken from.
 */
export function oneShadow(meshes: THREE.Mesh[]): THREE.Mesh[] {
  const sides = new Map<THREE.Side, THREE.Mesh[]>(), out: THREE.Mesh[] = [], v = new THREE.Vector3();
  for (const m of meshes) { const a = m.material as THREE.Material, s = a.shadowSide ?? (a.side === THREE.FrontSide ? THREE.BackSide : a.side === THREE.BackSide ? THREE.FrontSide : THREE.DoubleSide); const l = sides.get(s); if (l) l.push(m); else sides.set(s, [m]); }
  for (const [side, list] of sides) {
    let verts = 0, corners = 0; for (const m of list) { const n = m.geometry.attributes.position.count; verts += n; corners += m.geometry.index?.count ?? n; }
    const pos = new Float32Array(verts * 3), index = new Uint32Array(corners); let a = 0, b = 0;
    for (const m of list) {
      const p = m.geometry.attributes.position, ix = m.geometry.index; m.updateMatrix(); const from = a;
      for (let i = 0; i < p.count; i++, a++) { v.fromBufferAttribute(p, i).applyMatrix4(m.matrix); pos[a * 3] = v.x; pos[a * 3 + 1] = v.y; pos[a * 3 + 2] = v.z; }
      const n = ix?.count ?? p.count; for (let i = 0; i < n; i++) index[b++] = from + (ix ? ix.getX(i) : i); m.castShadow = false;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(index, 1)); g.computeBoundingSphere(); g.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }); mat.shadowSide = side;
    const s = new THREE.Mesh(g, mat); s.name = 'one-shadow'; s.castShadow = true; s.matrixAutoUpdate = false; s.raycast = () => undefined; s.userData.oneDraw = true;
    s.onBeforeShadow = () => g.setDrawRange(0, Infinity); s.onAfterShadow = () => g.setDrawRange(0, 0); out.push(s);           // nothing of it in the picture itself
  }
  return out;
}
