// playkit/render/nightRadiance.ts
//
// The night field (world/radiance/nightField.ts) as one light in a three.js WebGPU scene. Every lit material takes it like any other light, through
// its own surface model: a wet road streaks, paint gleams, brick stays matt. One light however many lamps there are, so no shader is rebuilt as they
// come and go, and by day it costs one comparison a pixel.
//   direct:  the nearest lamps, headlamps and tail lamps, inverse-square, each with its real beam, shaded by the cars standing in it
//   bounced: the grid's light by the way the surface faces, added to the ambient light (so ambient occlusion shapes it)
import * as THREE from 'three/webgpu';
import { Fn, If, Loop, cameraViewMatrix, clamp, dot, exp, float, floor, int, length, max, min, mix, normalWorld, positionWorld, renderGroup, smoothstep, sqrt, storage, vec2, vec3, vec4 } from 'three/tsl';
import { frameUniform, frameUniformArray } from './frameUniform';
import { HEADLAMP_SOFT, NIGHT_BUFFER_FLOATS, packNight, NIGHT_CASTERS, NIGHT_CELL, NIGHT_GRID, NIGHT_LAYERS, NIGHT_SOURCES, type NightField } from '../world/radiance/nightField';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** put one in the scene before the first shader is built, after `installNightRadiance` */
export class NightRadianceLight extends THREE.Light {
  readonly isNightRadianceLight = true;
  readonly nodes: N;
  /** off = dark, without touching a shader (measuring) */
  enabled = true;
  private seen = -1;
  private packed: { data: Float32Array<ArrayBuffer>; gpu: GPUBuffer; version: number } | null = null;
  private readonly attr: THREE.StorageBufferAttribute;
  constructor(readonly field: NightField) {
    super(0xffffff, 1);
    this.name = 'night-radiance';
    this.attr = new THREE.StorageBufferAttribute(field.grid, 4);
    const vec = (n: number): THREE.Vector4[] => Array.from({ length: n }, () => new THREE.Vector4());
    this.nodes = {
      count: frameUniform(0, 'int' as never), casters: frameUniform(0, 'int' as never), on: frameUniform(0), bounce: frameUniform(1), tall: frameUniform(1 / 11), origin: frameUniform(new THREE.Vector2()),
      source: frameUniformArray(vec(NIGHT_SOURCES * 3), 'vec4'), caster: frameUniformArray(vec(NIGHT_CASTERS * 2), 'vec4'),
      grid: (storage(this.attr, 'vec4', field.grid.length / 4) as N).toReadOnly().setGroup(renderGroup),
    };
  }
  /** the same light for the Plajah renderer: one storage buffer, brought up to date once a step */
  gpuBuffer(device: GPUDevice): GPUBuffer {
    const p = this.packed ??= { data: new Float32Array(NIGHT_BUFFER_FLOATS), version: -2,
      gpu: device.createBuffer({ label: 'night-radiance', size: NIGHT_BUFFER_FLOATS * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }) };
    const on = this.nodes.on.value as number, v = on > 0 ? this.field.version : -1;
    if (p.version !== v) { p.version = v; packNight(this.field, on, this.nodes.bounce.value, p.data); device.queue.writeBuffer(p.gpu, 0, p.data, 0, on > 0 ? p.data.length : 8); }
    return p.gpu;
  }
  /** once a frame after field.step(); amount 0 by day */
  sync(amount: number, bounce = 1): void {
    const n = this.nodes, f = this.field; if (!this.enabled) amount = 0;
    n.on.value = amount; n.bounce.value = bounce; n.tall.value = 1 / f.tall; n.count.value = amount > 0 ? f.sourceCount : 0; n.casters.value = amount > 0 ? f.casterCount : 0;
    if (!(amount > 0) || this.seen === f.version) return;
    this.seen = f.version; n.origin.value.set(f.originX, f.originZ);
    for (let i = 0; i < f.sourceCount * 3; i++) n.source.array[i].fromArray(f.sourceData, i * 4);
    for (let i = 0; i < f.casterCount * 2; i++) n.caster.array[i].fromArray(f.casterData, i * 4);
    this.attr.needsUpdate = true;
  }
}

const sq = (x: N): N => x.mul(x);

/** lampPattern() of nightField.ts: q = from the lamp to the point, unit; mode > 0.5 selects Step 5 ECE R112 asymmetric low-beam */
const pattern = (kind: N, q: N, dir: N, mode: N): N => {
  const down = q.y.negate(), street = smoothstep(0.06, 0.40, down).mul(float(1.45).sub(down.mul(0.45))).add(0.015);
  const f = dot(q.xz, dir), h = q.z.mul(dir.x).sub(q.x.mul(dir.y)), v = q.y;
  // Legacy symmetric low-beam
  const lowLegacy = exp(sq(h.div(0.42)).negate()).mul(0.6).add(exp(sq(h.div(0.12)).negate()).mul(0.9));
  const headLegacy = max(f, 0.0).mul(lowLegacy.mul(smoothstep(0.0, 1.0, clamp(float(0.022).sub(v).div(0.034), 0.0, 1.0))).mul(exp(max(v.negate().sub(0.02), 0.0).mul(-3.2))).add(0.07));
  // Step 5: ECE R112 asymmetric low-beam (strict left oncoming cutoff, +15 deg right kerb kick, projector hot-spot below cutoff)
  const cutV = float(-0.012).add(min(float(0.082), max(h, 0.0).mul(0.268)));
  const eceCut = smoothstep(0.0, 1.0, clamp(cutV.sub(v).div(0.013), 0.0, 1.0));
  const hot = exp(sq(v.sub(cutV.sub(0.020)).div(0.032)).negate()).mul(exp(sq(h.sub(0.04).div(0.16)).negate())).mul(1.15);
  const wide = exp(sq(h.div(0.48)).negate()).mul(0.62).add(exp(sq(h.div(0.16)).negate()).mul(0.55));
  const headEce = max(f, 0.0).mul(wide.add(hot).mul(eceCut).mul(exp(max(v.negate().sub(0.025), 0.0).mul(-2.8))).add(smoothstep(0.35, 0.85, f).mul(0.022)));
  const head = mode.greaterThan(0.5).select(headEce, headLegacy);
  return kind.lessThan(0.5).select(smoothstep(0.0, 0.5, f), kind.lessThan(1.5).select(street, head));
};

class NightRadianceNode extends (THREE as N).AnalyticLightNode {
  static get type(): string { return 'NightRadianceNode'; }
  update(): void { /* its numbers are set by NightRadianceLight.sync */ }
  setup(builder: N): void {
    const u = (this as N).light.nodes, { lightingModel, irradiance } = builder.context;
    const P = positionWorld.toVar(), Nw = normalWorld.toVar(), diffuse = vec3(0).toVar(), specular = vec3(0).toVar();
    Loop({ start: int(0), end: u.count, type: 'int', condition: '<' }, ({ i }: N) => {
      const a = u.source.element(i.mul(3)).toVar(), to = a.xyz.sub(P).toVar(), d2 = max(dot(to, to), 0.04).toVar();
      If(d2.lessThan(a.w.mul(a.w)), () => {
        const b = u.source.element(i.mul(3).add(1)).toVar(), c = u.source.element(i.mul(3).add(2)), d = sqrt(d2).toVar(), L = to.div(d).toVar(), nl = dot(Nw, L).toVar();
        If(nl.greaterThan(-0.05), () => {
          const fall = sq(float(1.0).sub(sq(d2.div(a.w.mul(a.w))))), light = b.xyz.mul(pattern(b.w, L.negate(), c.xy, c.z)).mul(fall).div(d2.add(b.w.greaterThan(1.5).select(HEADLAMP_SOFT, 0))).toVar();
          // asphalt seen from the car that lights it sends more back than a matt surface would: grazing headlamp light is lifted
          light.mulAssign(b.w.greaterThan(1.5).select(max(nl, 0.0).add(0.25).div(max(nl, 0.03)).min(9.0), float(1.0)));
          If(max(light.x, max(light.y, light.z)).greaterThan(0.004), () => {
            const open = float(1.0).toVar();
            (Loop as N)({ start: int(0), end: u.casters, type: 'int', condition: '<', name: 'j' }, ({ j }: N) => {
              const k = u.caster.element(j.mul(2)).toVar(), h = u.caster.element(j.mul(2).add(1)).toVar(), rel = P.sub(k.xyz).toVar();
              If(dot(rel, rel).lessThan(500.0), () => {
                // the car as an ellipsoid: how near does the ray to the lamp pass its middle, in units of its size?
                const turn = (q: N): N => vec3(q.x.mul(h.w).sub(q.z.mul(k.w)), q.y, q.x.mul(k.w).add(q.z.mul(h.w))).div(h.xyz);
                const p = turn(rel).toVar(), r = turn(to).toVar(), t = clamp(dot(p, r).negate().div(max(dot(r, r), 1e-4)), 0.0, 1.0);
                const near = length(p.add(r.mul(t)));
                open.mulAssign(mix(smoothstep(0.62, 1.12, near), float(1.0), smoothstep(1.22, 1.08, length(p))));
              });
            });
            // the stones in asphalt throw some light back even when the tar between them is near black
            diffuse.addAssign(light.mul(open).mul(u.on).mul(max(nl, 0.0)).mul(smoothstep(0.75, 0.95, Nw.y)).mul(b.w.greaterThan(1.5).select(0.09, 0.03)).div(Math.PI));
            lightingModel.direct({ lightDirection: cameraViewMatrix.mul(vec4(L, 0.0)).xyz.normalize(), lightColor: light.mul(open).mul(u.on), lightNode: { light: {}, shadowNode: null },
              reflectedLight: { directDiffuse: diffuse, directSpecular: specular } }, builder);
          });
        });
      });
    });
    builder.context.reflectedLight.directDiffuse.addAssign(diffuse);
    builder.context.reflectedLight.directSpecular.addAssign((min as N)(specular, vec3(3.5)));
    irradiance.addAssign(Fn(() => {
      const out = vec3(0).toVar();
      If(u.on.greaterThan(0.0), () => {
        const g = P.xz.add(Nw.xz.mul(1.5)).sub(u.origin).div(NIGHT_CELL).sub(0.5).toVar(), edge = min(min(g.x, g.y), min(float(NIGHT_GRID - 1).sub(g.x), float(NIGHT_GRID - 1).sub(g.y))).toVar();
        If(edge.greaterThan(0.0), () => {
          const c = floor(g).toVar(), f = g.sub(c).toVar(), w = sq(Nw).toVar(), way = vec2(Nw.x.greaterThan(0.0).select(1, 0), Nw.z.greaterThan(0.0).select(3, 2)).toVar();
          for (let n = 0; n < 4; n++) {
            const a = n & 1, b = n >> 1, cell = int(c.y.add(b)).mul(NIGHT_GRID).add(int(c.x.add(a))).mul(NIGHT_LAYERS).toVar();
            const k = (a ? f.x : float(1.0).sub(f.x)).mul(b ? f.y : float(1.0).sub(f.y)), up = u.grid.element(cell.add(4)).toVar();
            const side = u.grid.element(cell.add(int(way.x))).xyz.mul(w.x).add(u.grid.element(cell.add(int(way.y))).xyz.mul(w.z));
            const all = u.grid.element(cell).xyz.add(u.grid.element(cell.add(1)).xyz).add(u.grid.element(cell.add(2)).xyz).add(u.grid.element(cell.add(3)).xyz);
            // undersides and walls see the lit ground; the sky side only what the street scatters; all of it thins with height
            const sum = side.mul(1.6).add(up.xyz.mul(clamp(float(0.5).sub(Nw.y.mul(0.5)), 0.0, 1.0))).add(all.mul(w.y).mul(0.22));
            out.addAssign(sum.mul(k).mul((exp as N)((max as N)(P.y.sub(up.w), 0.0).mul(u.tall).negate())));
          }
          out.mulAssign(smoothstep(0.0, 5.0, edge).mul(u.on).mul(u.bounce));
        });
      });
      return out;
    })());
  }
}

/**
 * The cars' lamps on a surface that paints its own light (an unlit tunnel lining): diffuse and a glazed highlight. Street lamps are left out, since a
 * tunnel's rock stands between. N and V in world space, gloss 0..1.
 */
export function nightCarLight(light: NightRadianceLight, albedo: N, Nw: N, V: N, rough: number, gloss: number): N {
  const u = light.nodes, a2 = float(rough ** 4);
  return Fn(() => {
    const out = vec3(0).toVar(), P = positionWorld;
    Loop({ start: int(0), end: u.count, type: 'int', condition: '<' }, ({ i }: N) => {
      const a = u.source.element(i.mul(3)).toVar(), b = u.source.element(i.mul(3).add(1)).toVar(), to = a.xyz.sub(P).toVar(), d2 = max(dot(to, to), 0.04).toVar();
      If(d2.lessThan(a.w.mul(a.w)).and(b.w.lessThan(0.5).or(b.w.greaterThan(1.5))), () => {
        const L = to.div(sqrt(d2)).toVar(), fall = sq(float(1.0).sub(sq(d2.div(a.w.mul(a.w)))));
        const c = u.source.element(i.mul(3).add(2));
        const e = b.xyz.mul(pattern(b.w, L.negate(), c.xy, c.z)).mul(fall).div(d2.add(b.w.greaterThan(1.5).select(HEADLAMP_SOFT, 0))).toVar();
        const H = L.add(V).normalize(), nl = clamp(dot(Nw, L), 0.0, 1.0), nh = clamp(dot(Nw, H), 0.0, 1.0), nv = clamp(dot(Nw, V), 0.05, 1.0), dd = nh.mul(nh).mul(a2.sub(1.0)).add(1.0);
        const fr = float(0.04).add(float(0.96).mul(float(1.0).sub(clamp(dot(V, H), 0.0, 1.0)).pow(5.0)));
        out.addAssign(e.mul(albedo.mul(nl.add(0.05)).div(Math.PI).add(min(fr.mul(a2).div(dd.mul(dd).mul(Math.PI)).mul(nl).div(nv.mul(4.0).mul(max(nl, 0.05))), 12.0).mul(gloss))));
      });
    });
    return out.mul(u.on);
  })();
}

/** teach this renderer the light; false on WebGL */
export function installNightRadiance(renderer: object): boolean {
  const r = renderer as N;
  if (!r.library?.addLight || r.library.__pkNight) return !!r.library?.__pkNight;
  r.library.addLight(NightRadianceNode, NightRadianceLight); r.library.__pkNight = true;
  return true;
}
