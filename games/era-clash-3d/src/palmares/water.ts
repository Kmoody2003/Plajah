// The river: clear and tea-brown over its stones, dark under the trees, bright where it opens to the sky; the shallow ford;
// and the falls upstream. Unlit by design: colour comes from what lies under it and what it mirrors.
import * as THREE from 'three/webgpu';
import { attribute, positionWorld, cameraPosition, texture, time, vec2, vec3, float, mix, smoothstep, pow, max, dot, normalize, reflect, uv, abs, sin } from 'three/tsl';
import { rippleNormals } from '../ground';
import { Particles } from '../core/vfx';
import { triplanarMaterial } from '../core/materials';
import { sunU } from './light';
import { FALLS_X, riverLevel, noise2, type Land } from './land';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export function buildWater(land: Land) {
  const group = new THREE.Group(); group.name = 'palmares-water';
  const rip = rippleNormals();
  // ── the surface: a ribbon across the bed, wider than the water so the ground cuts its edge ──
  const pos: number[] = [], info: number[] = [], flow: number[] = [], idx: number[] = [], R = land.river, W = 14;
  R.forEach((p, i) => {
    const a = R[Math.max(0, i - 1)], b = R[Math.min(R.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, tx = (b.x - a.x) / l, tz = (b.z - a.z) / l, half = land.riverHalf(p.x) + 1.6;
    for (let k = 0; k <= W; k++) {
      const u = (k / W) * 2 - 1, x = p.x - tz * u * half, z = p.z + tx * u * half, y = riverLevel(p.x);
      pos.push(x, y, z);
      const quick = Math.exp(-(((p.x + 7) / 15) ** 2)) * 0.8 + Math.exp(-(((p.x - FALLS_X - 8) / 12) ** 2));
      info.push(Math.max(0, y - land.heightAt(x, z)), Math.min(1, quick), Math.min(1, land.canopyAt(x + 7, z) * 0.6 + land.canopyAt(x - 7, z) * 0.6));
      flow.push(u * half, p.s);
    }
  });
  const row = W + 1;
  for (let i = 0; i < R.length - 1; i++) {
    if ((R[i].x < FALLS_X) !== (R[i + 1].x < FALLS_X)) continue;   // the lip: the falls draw this step
    for (let k = 0; k < W; k++) { const a = i * row + k; idx.push(a, a + 1, a + row, a + 1, a + row + 1, a + row); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('info', new THREE.Float32BufferAttribute(info, 3)); g.setAttribute('flow', new THREE.Float32BufferAttribute(flow, 2)); g.setIndex(idx);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false });
  const inf: N = attribute('info', 'vec3'), fl: N = attribute('flow', 'vec2'), depth: N = inf.x, quick: N = inf.y, shade: N = inf.z;
  // two ripple sheets carried downstream (flow.y grows downstream), quicker and rougher at the ford
  const n1: N = texture(rip, vec2(fl.x.mul(0.19), fl.y.mul(0.11).sub(time.mul(0.13)))).rgb.mul(2).sub(1);
  const n2: N = texture(rip, vec2(fl.x.mul(0.43).add(0.3), fl.y.mul(0.31).sub(time.mul(0.31)))).rgb.mul(2).sub(1);
  const nn: N = n1.add(n2.mul(0.7)).mul(quick.mul(0.24).add(0.075));
  const nrm: N = normalize(vec3(nn.x, 1, nn.y));
  const v: N = normalize(positionWorld.sub(cameraPosition)), r: N = reflect(v, nrm), up: N = r.y.max(0.02);
  const fres: N = pow(float(1).sub(max(dot(v.negate(), nrm), 0)), 5).mul(0.94).add(0.035);
  // the mirror: forest wall low down (broken by its own crowns), then the sky
  const wall: N = sin(r.x.mul(23).add(positionWorld.x.mul(0.21))).mul(sin(r.z.mul(17).add(positionWorld.z.mul(0.17)))).mul(0.11).add(shade.mul(0.32).add(0.22));
  const skyR: N = mix(sunU.low, sunU.sky, smoothstep(0.1, 0.65, up)).mul(sunU.amt.mul(0.85).add(0.12));
  const treesR: N = mix(vec3(0.02, 0.035, 0.014), sunU.low.mul(0.16), pow(max(dot(r, sunU.dir), 0), 3).mul(sunU.amt));
  const mirror: N = mix(treesR, skyR, smoothstep(wall.sub(0.05), wall.add(0.09), up));
  const glint: N = pow(max(dot(r, sunU.dir), 0), 520).mul(26).add(pow(max(dot(r, sunU.dir), 0), 60).mul(0.5)).mul(sunU.amt).mul(float(1).sub(shade.mul(0.8)));
  const body: N = mix(vec3(0.16, 0.13, 0.06), vec3(0.02, 0.034, 0.02), smoothstep(0.1, 1.3, depth)).mul(sunU.amt.mul(0.7).add(0.12)).mul(float(1).sub(shade.mul(0.45)));
  // foam: where it runs quick over stones, and a thin line at the banks
  const f1: N = texture(rip, vec2(fl.x.mul(0.31), fl.y.mul(0.16).sub(time.mul(0.22)))).r, f2: N = texture(rip, vec2(fl.x.mul(0.77), fl.y.mul(0.5).sub(time.mul(0.47)))).g;
  const foam: N = smoothstep(0.62, 0.82, f1.mul(0.6).add(f2.mul(0.45)).add(quick.mul(0.13))).mul(quick).add(smoothstep(0.1, 0.02, depth).mul(smoothstep(0.45, 0.62, f2)).mul(0.5)).clamp(0, 1);
  const foamC: N = mix(sunU.sky, sunU.low, 0.4).mul(sunU.amt.mul(0.75).add(0.08));
  m.colorNode = mix(mix(body, mirror, fres), foamC, foam.mul(0.8)).add(sunU.col.mul(glint));
  m.opacityNode = max(max(smoothstep(0.0, 0.95, depth).mul(0.86), fres), foam.mul(0.85)).mul(smoothstep(0, 0.045, depth));
  const water = new THREE.Mesh(g, m); water.renderOrder = 2; water.frustumCulled = false; group.add(water);

  // ── the falls: three curtains pouring over the rock lip ──
  const li = R.findIndex((p) => p.x >= FALLS_X), lip = R[li], nxt = R[li + 1], tl = Math.hypot(nxt.x - lip.x, nxt.z - lip.z), tx = (nxt.x - lip.x) / tl, tz = (nxt.z - lip.z) / tl;
  const top = riverLevel(FALLS_X - 1), bot = riverLevel(FALLS_X + 1);
  {
    const p: number[] = [], u: number[] = [], id: number[] = [], C = 26, S = 14;
    const curtain = (from: number, to: number, out: number, drop: number) => {
      const b0 = p.length / 3;
      for (let j = 0; j <= S; j++) for (let i = 0; i <= C; i++) {
        const a = lerp(from, to, i / C), t = j / S, wob = noise2(a * 1.3, t * 2.5 + from) * 0.35 * t, fwd = -2.2 + Math.min(1, t * 6) * 2.2 + out * Math.sqrt(t) + wob;
        p.push(lip.x + tx * fwd - tz * a, t < 0.16 ? top - 0.02 - (t / 0.16) ** 2 * 0.25 : lerp(top - 0.27, bot - 0.2 + drop, (t - 0.16) / 0.84), lip.z + tz * fwd + tx * a);
        u.push(a * 0.4, t);
      }
      for (let j = 0; j < S; j++) for (let i = 0; i < C; i++) { const a = b0 + j * (C + 1) + i; id.push(a, a + 1, a + C + 1, a + 1, a + C + 2, a + C + 1); }
    };
    curtain(-6.2, 6.2, 1.0, 0); curtain(-5.4, -0.9, 1.9, 0); curtain(0.6, 5.2, 1.7, 0);
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); fg.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); fg.setIndex(id);
    const fm = new THREE.MeshBasicNodeMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false });
    const q: N = uv(), a1: N = texture(rip, vec2(q.x.mul(1.1), q.y.mul(0.55).sub(time.mul(0.62)))).r, a2: N = texture(rip, vec2(q.x.mul(2.7).add(0.4), q.y.mul(0.9).sub(time.mul(0.95)))).g;
    const st: N = a1.mul(0.55).add(a2.mul(0.45)), white: N = smoothstep(0.34, 0.66, st.add(q.y.mul(0.14)));
    fm.colorNode = mix(vec3(0.1, 0.12, 0.1), mix(sunU.sky, sunU.low, 0.35).mul(1.05), white).mul(sunU.amt.mul(0.8).add(0.1));
    // it breaks into strands as it drops, and its sides are never a straight edge
    const strand: N = texture(rip, vec2(q.x.mul(0.62).add(0.2), q.y.mul(0.09).sub(time.mul(0.06)))).r, gap: N = smoothstep(0.3, 0.52, strand.mul(0.62).add(st.mul(0.5)).add(q.y.oneMinus().mul(0.16))), side: N = smoothstep(0, 0.75, float(2.5).sub(abs(q.x)).sub(strand.mul(1.15)).sub(st.mul(0.5)).add(0.35));
    fm.opacityNode = mix(float(0.16), float(0.94), white).mul(gap.mul(0.86).add(0.14)).mul(smoothstep(0, 0.05, q.y)).mul(side);
    const falls = new THREE.Mesh(fg, fm); falls.renderOrder = 3; group.add(falls);
  }
  // rocks: round the falls and its pool, and stepping up through the ford's edges
  {
    const base = new THREE.IcosahedronGeometry(1, 3), bp = base.attributes.position as THREE.BufferAttribute, v3 = new THREE.Vector3();
    for (let i = 0; i < bp.count; i++) { v3.fromBufferAttribute(bp, i); const k = 1 + noise2(v3.x * 1.7 + 3, v3.y * 1.7 + v3.z * 2.1) * 0.24 + noise2(v3.z * 3.9, v3.x * 3.3 + v3.y * 4.1) * 0.1; bp.setXYZ(i, v3.x * k, v3.y * k * 0.78, v3.z * k); }
    base.computeVertexNormals();
    const spots: [number, number, number][] = [];
    for (const [a, f, r] of [[-6.9, 0.2, 1.7], [-2.9, -0.5, 1.05], [2.7, -0.4, 1.2], [7.0, 0.3, 1.9], [-5.2, 1.4, 1.1], [4.9, 1.5, 1.25]]) spots.push([lip.x + tx * f - tz * a, lip.z + tz * f + tx * a, r]);
    let s = 11; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 46; i++) { const a = (rnd() - 0.5) * 21, f = rnd() * 5 - 1.5, far = Math.abs(a) > 6.6; spots.push([lip.x + tx * (far ? f : f + 1.8) - tz * a, lip.z + tz * (far ? f : f + 1.8) + tx * a, far ? 1.1 + rnd() * 1.7 : 0.5 + rnd() * 0.7]); }
    for (let i = 0; i < 260; i++) { const p = R[Math.floor(rnd() * R.length)], sd = rnd() < 0.5 ? -1 : 1, d = land.riverHalf(p.x) + rnd() * 3.4 - 1.9, x = p.x + (rnd() - 0.5) * 3, z = p.z + sd * d; if (Math.abs(x + 8) < 5.5 && land.pathAt(x, z) < 3.4) continue; spots.push([x, z, 0.2 + rnd() ** 2.4 * 1.05]); }
    const im = new THREE.InstancedMesh(base, triplanarMaterial('mossy_rock', { metresPerTile: 1.9, tint: 0xb4aa98, bump: 1.4 }), spots.length), d = new THREE.Object3D();
    spots.forEach(([x, z, r], i) => { d.position.set(x, land.heightAt(x, z) + r * 0.16, z); d.rotation.set(rnd() * 0.5, rnd() * 6.28, rnd() * 0.5); d.scale.set(r * (0.8 + rnd() * 0.5), r, r * (0.8 + rnd() * 0.5)); d.updateMatrix(); im.setMatrixAt(i, d.matrix); });
    im.castShadow = im.receiveShadow = true; im.computeBoundingSphere(); im.frustumCulled = false; group.add(im);
  }
  const spray = new Particles(260, false, true); group.add(spray.mesh);
  let acc = 0;
  const foot = new THREE.Vector3(lip.x + tx * 2, bot, lip.z + tz * 2);
  return {
    group, foot,
    update(dt: number, cam: THREE.Camera) {
      if (cam.position.distanceTo(foot) < 170) {
        acc += dt * 30;
        const c = new THREE.Color().copy(sunU.sky.value).lerp(sunU.low.value, 0.45).multiplyScalar(0.85 * (sunU.amt.value * 0.9 + 0.1));
        while (acc > 1) { acc--; const a = (Math.random() - 0.5) * 12; spray.emit({ pos: new THREE.Vector3(foot.x - tz * a, bot + 0.1, foot.z + tx * a), vel: new THREE.Vector3((Math.random() - 0.3) * 1.3, 0.7 + Math.random() * 1.4, (Math.random() - 0.5) * 1.3), color: c, size: 1.0 + Math.random() * 1.2, life: 2.2 + Math.random() * 2, drag: 0.7, grow: 2.2 }); }
      }
      spray.update(dt, cam);
    },
  };
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
