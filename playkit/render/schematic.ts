// playkit/render/schematic.ts
// An object that arrives as a glowing technical drawing: a pen of light draws its lines, a dark shell with a blueprint grid fills in behind them, and when the real
// model is in, a line of light sweeps along it and leaves the finished object behind. It covers a load with something worth watching.
//
// All objects share two small materials (their state is per object), so there are two shaders to build however many are drawn. The shell stands a little outside the real model and is
// cut away by the sweep: the model's own materials are never touched, so revealing it builds nothing.
import * as THREE from 'three/webgpu';
import { Discard, Fn, attribute, cameraProjectionMatrix, float, fract, fwidth, mix, modelViewMatrix, normalView, positionLocal, positionView, screenSize, sin, smoothstep, step, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import { unpackSchematic, type SchematicData, type SchematicState } from './schematicData';
export * from './schematicData';

interface Slot { p: THREE.Vector4; c: THREE.Color; z: THREE.Vector2 }
const NONE: Slot = { p: new THREE.Vector4(), c: new THREE.Color(0, 0, 0), z: new THREE.Vector2(-1, 1) };
const slot = (o: unknown): Slot => ((o as THREE.Object3D | null)?.userData.schematic as Slot | undefined) ?? NONE;
let shared: { line: THREE.MeshBasicNodeMaterial; shell: THREE.MeshBasicNodeMaterial } | null = null;

function materials(): NonNullable<typeof shared> {
  if (shared) return shared;
  // p: pen 0..1, sweep 0..1, seconds, brightness. z: the object's ends along its length (rear, nose)
  const make = () => ({
    p: uniform(new THREE.Vector4()).onObjectUpdate(({ object }: any, self: any) => { self.value.copy(slot(object).p); }) as any,
    c: uniform(new THREE.Color()).onObjectUpdate(({ object }: any, self: any) => { self.value.copy(slot(object).c); }) as any,
    z: uniform(new THREE.Vector2()).onObjectUpdate(({ object }: any, self: any) => { self.value.copy(slot(object).z); }) as any,
  });
  const ICE = vec3(0.22, 0.72, 1.0), HOT = vec3(1.0, 0.97, 0.9);
  /** how far behind the sweep this z is, metres (it runs nose to tail; below 0: still to come) */
  const behind = (u: any, z: any): any => z.sub(mix(u.z.y.add(0.25), u.z.x.sub(0.9), u.p.y));

  const line = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false, fog: false });
  {
    const u = make(), b: any = attribute('b', 'vec3'), e: any = attribute('e', 'vec4');         // e: which end, which side, the pen's time at each end
    const W = varying(vec4(0)) as any;
    line.vertexNode = Fn(() => {
      const va: any = modelViewMatrix.mul(vec4(positionLocal, 1)).toVar(), vb: any = modelViewMatrix.mul(vec4(b, 1)).toVar();
      // a few centimetres towards the eye, so the lines stand on the shell and not in it
      va.xyz.mulAssign(float(1).sub(float(0.05).div(va.xyz.length()))); vb.xyz.mulAssign(float(1).sub(float(0.05).div(vb.xyz.length())));
      const ca: any = cameraProjectionMatrix.mul(va).toVar(), cb: any = cameraProjectionMatrix.mul(vb).toVar();
      const d: any = cb.xy.div(cb.w).sub(ca.xy.div(ca.w)).mul(screenSize).toVar(), dir: any = d.div(d.length().max(1e-4)), n: any = vec2(dir.y.negate(), dir.x);
      const at: any = mix(ca, cb, e.x).toVar(), half = screenSize.y.mul(0.0042).max(3.2);
      at.xy.addAssign(n.mul(e.y).add(dir.mul(e.x.mul(2).sub(1)).mul(0.35)).mul(half).mul(2).div(screenSize).mul(at.w));
      W.assign(vec4(e.y, mix(e.z, e.w, e.x), mix(positionLocal.z, b.z, e.x), 0));
      return at;
    })() as any;
    line.colorNode = Fn(() => {
      const pen: any = u.p.x.mul(1.02).sub(W.y), left: any = behind(u, W.z);                         // left > 0: the sweep has passed
      Discard(pen.lessThan(0));
      const across: any = W.x.abs(), core = smoothstep(0.34, 0.12, across), halo = across.oneMinus().max(0).pow(2.6).mul(0.32);
      const hot: any = smoothstep(0.03, 0.0, pen).mul(step(u.p.x, 0.999)), cool: any = smoothstep(0.35, 0.0, pen);
      const flow = sin(W.z.mul(2.6).add(u.p.z.mul(4.2))).mul(0.5).add(0.5).pow(6).mul(0.55);        // light running along the finished drawing while it waits
      const near: any = smoothstep(-1.4, 0, left), gone = smoothstep(0, 0.75, left).oneMinus();        // it brightens into the car's own colour as the sweep comes, and dies out behind it
      const col: any = mix(mix(ICE, u.c, near.mul(0.7)), HOT, hot.max(near.mul(0.35)));
      const glow = core.add(halo).mul(float(0.62).add(cool.mul(0.5)).add(hot.mul(3.2)).add(flow).add(near.mul(1.4))).mul(gone).mul(u.p.w);
      return vec4(col.mul(glow), 1);
    })() as any;
  }
  const shell = new THREE.MeshBasicNodeMaterial({ side: THREE.FrontSide, toneMapped: false, fog: false });
  {
    const u = make();
    shell.colorNode = Fn(() => {
      const z: any = positionLocal.z, left: any = behind(u, z), built: any = u.p.x.mul(1.25).sub(u.z.y.sub(z).div(u.z.y.sub(u.z.x).max(0.1)));      // filled in from the nose, a little behind the pen
      Discard(left.greaterThan(0).or(built.lessThan(0.12)));
      const grid = (v: any): any => { const f: any = fract(v.div(0.2).sub(0.5)).sub(0.5).abs(), w: any = fwidth(v.div(0.2)).max(1e-4); return smoothstep(w.mul(1.6), w.mul(0.3), f).mul(smoothstep(0.45, 0.12, w)); };
      const lines: any = grid(positionLocal.x).max(grid(positionLocal.y)).max(grid(z));
      const facing: any = normalView.dot(positionView.normalize().negate()).abs(), rim: any = facing.oneMinus().pow(3);
      const edge: any = smoothstep(-0.16, 0, left), fill: any = smoothstep(0.26, 0.12, built);
      const body: any = vec3(0.004, 0.011, 0.024).add(ICE.mul(lines.mul(0.035).add(rim.mul(0.2))));
      return vec4(body.add(ICE.mul(fill.mul(0.45))).add(mix(u.c, HOT, 0.65).mul(edge.mul(edge).mul(4))).mul(u.p.w.max(0.0001)), 1);
    })() as any;
  }
  return (shared = { line, shell });
}

export class Schematic {
  readonly group = new THREE.Group();
  private readonly slot: Slot;
  private readonly meshes: THREE.Mesh[];
  constructor(d: SchematicData, colour: THREE.ColorRepresentation) {
    const m = materials(), n = d.lines.length / 6, a = new Float32Array(n * 12), b = new Float32Array(n * 12), e = new Float32Array(n * 16), idx = new Uint32Array(n * 6);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 4; k++) { a.set(d.lines.subarray(i * 6, i * 6 + 3), (i * 4 + k) * 3); b.set(d.lines.subarray(i * 6 + 3, i * 6 + 6), (i * 4 + k) * 3); e.set([k >> 1, k & 1 ? 1 : -1, d.when[i * 2], d.when[i * 2 + 1]], (i * 4 + k) * 4); }
      idx.set([0, 1, 2, 2, 1, 3].map((v) => v + i * 4), i * 6);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(a, 3)); g.setAttribute('b', new THREE.BufferAttribute(b, 3)); g.setAttribute('e', new THREE.BufferAttribute(e, 4)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    const s = new THREE.BufferGeometry(); s.setAttribute('position', new THREE.BufferAttribute(d.points, 3)); s.setIndex(new THREE.BufferAttribute(d.index, 1)); s.computeVertexNormals(); s.computeBoundingBox();
    const box = s.boundingBox!, c = new THREE.Color(colour), top = Math.max(c.r, c.g, c.b, 0.05); c.multiplyScalar(1 / top).lerp(new THREE.Color(1, 1, 1), 0.12);          // a black car still draws in light
    this.slot = { p: new THREE.Vector4(0, 0, 0, 1), c, z: new THREE.Vector2(box.min.z, box.max.z) };
    const shell = new THREE.Mesh(s, m.shell), lines = new THREE.Mesh(g, m.line); lines.renderOrder = 6; s.computeBoundingSphere(); g.boundingSphere = s.boundingSphere!.clone();
    this.meshes = [shell, lines]; for (const o of this.meshes) { o.castShadow = o.receiveShadow = false; o.userData.schematic = this.slot; o.userData.noStatic = true; this.group.add(o); }
    this.group.name = shell.name = lines.name = 'schematic';
  }
  set(s: SchematicState, seconds: number, brightness = 1): void { this.slot.p.set(s.draw, s.sweep, seconds % 1000, brightness); this.group.visible = s.phase !== 'waiting' && s.phase !== 'done'; }
  dispose(): void { this.group.removeFromParent(); for (const o of this.meshes) o.geometry.dispose(); }
}

const files = new Map<string, Promise<SchematicData | null>>();
/** a drawing by its address, fetched once; null when there is none (the object then simply appears when it is loaded) */
export function loadSchematic(url: string): Promise<SchematicData | null> {
  let p = files.get(url);
  if (!p) { p = fetch(url).then(async (r) => (r.ok ? unpackSchematic(await r.arrayBuffer()) : null)).catch(() => null); files.set(url, p); void p.then((d) => { if (!d) files.delete(url); }); }
  return p;
}
