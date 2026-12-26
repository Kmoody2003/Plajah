// How the table, the balls and the cue are lit: by the three shades over the cloth, worked out exactly, and by the room as Plajah Light traced it (tools/light).
// No shadow maps and no lamps of three.js: every ball throws a soft shadow from each shade, sees the shades, the cloth and its neighbours in its polish.
import * as THREE from 'three';
import * as GPU from 'three/webgpu';
import { Fn, If, Loop, abs, attribute, cameraPosition, cameraWorldMatrix, clamp, dot, equirectUV, exp2, float, length, max, min, mix, normalMap, normalWorld, normalWorldGeometry, normalize, positionWorld, pow, reflect, select, smoothstep, sqrt, step, texture as tex, uniform, uniformArray, uv, vec2, vec3, vec4 } from 'three/tsl';
import { loadClubBaked, loadClubSurface } from '../../../services/jazz/club/clubKitMesh';
import { CLUB_LM } from '../../../services/jazz/club/clubKit';
import { POOL_ROOM as P, buildPoolRoom } from '../../../services/jazz/club/poolRoomKit';
/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

export const GAIN = 1.25, R = 0.028575;
const LAMP: [number, number, number] = [30 * GAIN, 24 * GAIN, 16.2 * GAIN], GLASS = P.lamp.glass, LH = P.lamp.h + 0.035, SPOTS = [-1, 0, 1].map((s) => new THREE.Vector3(s * P.lamp.gap, LH, 0));
/** where the sixteen balls are (w: in play), what they are coloured, and the cue from tip to butt (w: seen) */
export const ballAt = Array.from({ length: 16 }, () => new THREE.Vector4(0, -9, 0, 0)), ballTint = Array.from({ length: 16 }, () => new THREE.Vector3(0.5, 0.5, 0.5)), cueTip = uniform(new THREE.Vector4(0, -9, 0, 0)), cueEnd = uniform(new THREE.Vector4(0, -9, 1, 0)), clothTint = uniform(new THREE.Color(0.022, 0.135, 0.085));
const uBall: N = uniformArray(ballAt); export { uBall as ballSpots };
const uTint: N = uniformArray(ballTint);

const kit = buildPoolRoom();
/** The room's reflections without the three shades: those are worked out exactly, and must not count twice. Where they hung, the ceiling round them. */
function lampless(env: THREE.Texture, eyeY: number): THREE.Texture {
  const im = env.image as ImageBitmap | HTMLImageElement, W = im.width, H = im.height, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true })!; if (!env.flipY) { g.translate(0, H); g.scale(1, -1); } g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, W, H), hole: number[] = [], sum = [0, 0, 0, 0], h = P.lamp.h - eyeY;
  for (let j = 0; j < H / 2; j++) for (let i = 0; i < W; i++) { const el = (0.5 - (j + 0.5) / H) * Math.PI, az = ((i + 0.5) / W - 0.5) * 2 * Math.PI, y = Math.sin(el), z = Math.sin(az) * Math.cos(el), x = Math.cos(az) * Math.cos(el); let best = 9; for (let k = 0; k <= 18; k += 3) { const t = (h + k * 0.01) / Math.max(y, 1e-3), rim = 0.2 - k * 0.0085; for (const s of SPOTS) for (const off of [0, P.second.x - P.table.x]) best = Math.min(best, Math.hypot(x * t - off, z * t - s.x) - rim); } const o = (j * W + i) * 4; if (best < 0.035) hole.push(o); else if (best < 0.14) { for (let k = 0; k < 3; k++) sum[k] += d.data[o + k]; sum[3]++; } }
  for (const o of hole) for (let k = 0; k < 3; k++) d.data[o + k] = sum[k] / Math.max(1, sum[3]); g.setTransform(1, 0, 0, 1, 0, 0); g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; return t;
}
export async function loadLight() {
  const [B, felt] = await Promise.all([loadClubBaked(P.id, kit.hash, { stage: true }), loadClubSurface('felt')]); if (!B) throw new Error('The pool room has no baked light');
  const env = lampless(B.env, B.eye[1] - P.cloth); B.lightRange *= GAIN; B.envRange *= GAIN; const scale = CLUB_LM / B.rows, X = P.halfX + P.cushion, Z = P.halfZ + P.cushion, [u0, v0, u1, v1] = kit.bed;
  /** the room's own directions: it stands a quarter turn round from the table */
  const inRoom = (v: N): N => vec3(v.z, v.y, v.x.negate());
  const room = (r: N, level: N): N => (tex(env, equirectUV(inRoom(r))) as N).level(level).rgb.mul(B.envRange);
  const bedLight = (q: N): N => (tex(B.light, vec2(mix(float(u0), float(u1), clamp(q.y.add(X).div(2 * X), 0, 1)), mix(float(v0 * scale), float(v1 * scale), clamp(float(Z).sub(q.x).div(2 * Z), 0, 1)))) as N).level(0).rgb.mul(B.lightRange);

  /** what lies on one table and hangs over it. `far`: a table that stands elsewhere, nobody playing on it: no balls or cue of yours in its light */
  const forTable = (far: THREE.Vector3 | null) => {
  const mine = !far, here = (w: N): N => (far ? w.sub(vec3(far.x, far.y, far.z)) : w);
  /** how much of each shade a point sees past the balls and the cue. `self`: the ball it lies on */
  const seen: N = Fn(([p, self]: N[]): N => {
    const lit = vec3(1).toVar(), to = SPOTS.map((s) => vec3(s.x, s.y, s.z).sub(p).toVar()), l2 = to.map((v) => dot(v, v).toVar());
    if (mine) Loop(16, ({ i }: N) => {
      const c = uBall.element(i).toVar();
      If(length(c.xyz.sub(self)).greaterThan(0.004).and(c.w.greaterThan(0.5)), () => {
        const v = c.xyz.sub(p).toVar(); to.forEach((L, k) => { const t = clamp(dot(v, L).div(l2[k]), 0, 1), a = max(t.mul(GLASS), 0.0012), d = length(L.mul(t).sub(v)); lit[(['x', 'y', 'z'] as const)[k]].mulAssign(float(1).sub(float(1).sub(smoothstep(max(float(R).sub(a), 0), a.add(R), d)).mul(min(1, float(R * R).div(a.mul(a)))).mul(step(0.0001, t)))); });
      });
    });
    if (mine) If(cueTip.w.greaterThan(0.5), () => {
      const A = cueTip.xyz, u = cueEnd.xyz.sub(A).toVar(), uu = dot(u, u), w = p.sub(A).toVar();
      to.forEach((L, k) => { const b = dot(L, u), d = dot(L, w), e = dot(u, w), D = max(l2[k].mul(uu).sub(b.mul(b)), 1e-6), t = clamp(b.mul(e).sub(uu.mul(d)).div(D), 0, 1), s = clamp(e.add(t.mul(b)).div(uu), 0, 1), gap = length(w.add(L.mul(t)).sub(u.mul(s))), rad = mix(float(0.0062), float(0.0145), s), a = max(t.mul(GLASS), 0.0012); lit[(['x', 'y', 'z'] as const)[k]].mulAssign(float(1).sub(float(1).sub(smoothstep(max(rad.sub(a), 0), rad.add(a), gap)).mul(min(1, rad.div(a).mul(1.27))).mul(step(0.0005, t)))); });
    });
    return lit;
  });
  /** the shades' light on a surface, as the light map counts it (what a white one would send back) */
  const direct: N = (p: N, n: N, lit: N): N => { let e: N = float(0); SPOTS.forEach((s, k) => { const L = vec3(s.x, s.y, s.z).sub(p), d2 = dot(L, L), l = L.div(sqrt(d2)); e = e.add(lit[(['x', 'y', 'z'] as const)[k]].mul(clamp(dot(n, l).add(0.06).div(1.06), 0, 1)).mul(clamp(l.y, 0, 1)).mul(GLASS * GLASS).div(d2)); }); return (vec3(...LAMP) as N).mul(e); };
  /** soft light from all round, with the cloth's colour from below */
  const around = (p: N, n: N): N => { const up = room(normalize(vec3(n.x, max(n.y, 0.12), n.z)), 6.5), below = clothTint.mul(bedLight(p.xz)).mul(0.62), k = clamp(n.y.mul(-0.5).add(0.5), 0, 1).mul(smoothstep(1.62, 1.2, abs(p.x))).mul(smoothstep(0.98, 0.58, abs(p.z))); return mix(up, below, k.mul(k)); };

  /** what a polished surface mirrors: the shades where they really hang, the cloth and the other balls, then the room */
  const mirrored: N = Fn(([p, r, rough, self, low]: N[]): N => {
    const c = min(room(normalize(vec3(r.x, max(r.y, abs(r.y).mul(0.25)), r.z)), clamp(rough.mul(8), 0, 7)), vec3(1.6, 1.6, 1.6)).mul(mix(float(0.3), float(1), smoothstep(-0.25, 0.05, r.y))).toVar(), best = float(1e3).toVar();
    If(r.y.greaterThan(0.02), () => { const t: N = (float(LH) as N).sub(p.y).div(r.y).toVar(), q = p.xz.add(r.xz.mul(t)).toVar(), soft: N = t.mul(rough).mul(0.75).add(0.004).toVar(), full = float(GLASS * GLASS).div(soft.mul(soft).add(GLASS * GLASS)); If(t.greaterThan(0), () => { for (const s of SPOTS) c.addAssign((vec3(...LAMP) as N).mul((float(1) as N).sub(smoothstep(max(float(GLASS).sub(soft), 0), soft.add(GLASS), length(q.sub(vec2(s.x, s.z)))))).mul(full)); }); });
    If(r.y.lessThan(-0.01), () => { const t: N = p.y.div(r.y.negate()).toVar(), q = p.xz.add(r.xz.mul(t)).toVar(), inside: N = smoothstep(1.34, 1.27, abs(q.x)).mul(smoothstep(0.71, 0.635, abs(q.y))), own: N = smoothstep(0, R * 2.4, length(q.sub(self.xz))).mul(0.85).add(0.15); If(t.greaterThan(0), () => { c.assign(mix(c, clothTint.mul(bedLight(q)).mul(0.8).mul(own), inside.mul(low))); best.assign(t); }); });
    if (mine) Loop(16, ({ i }: N) => { const b = uBall.element(i).toVar(), oc = p.sub(b.xyz).toVar(), k = dot(oc, r).toVar(), h = k.mul(k).sub(dot(oc, oc).sub(R * R)).toVar(); If(h.greaterThan(0).and(k.lessThan(0)).and(b.w.greaterThan(0.5)).and(length(b.xyz.sub(self)).greaterThan(0.004)), () => { const t = k.negate().sub(sqrt(h)).toVar(); If(t.greaterThan(0).and(t.lessThan(best)), () => { best.assign(t); const m = normalize(oc.add(r.mul(t))), up = clamp(m.y.mul(0.6).add(0.4), 0, 1); c.assign(uTint.element(i).mul(mix(clothTint.mul(0.35), vec3(1.0, 0.86, 0.64), up.mul(up)))); }); }); });
    return c;
  });
  /** a finished surface: matt body under a polish, or metal. `self`: the middle of the ball it belongs to */
  const finish = ({ colour, rough = 0.3, metal = 0, f0 = 0.045, normal = normalWorld, self = null, shadow = true, shine = 1, low = 1 }: { colour: N; rough?: N; metal?: number; f0?: number; normal?: N; self?: N; shadow?: boolean; shine?: number; /** how much of the cloth it mirrors from above */ low?: number }): GPU.MeshBasicNodeMaterial => {
    const m = new GPU.MeshBasicNodeMaterial(); m.fog = false;
    m.colorNode = Fn(() => {
      const p = here(positionWorld).toVar(), n = normalize(normal).toVar(), v = normalize(here(cameraPosition).sub(p)).toVar(), nv = clamp(dot(n, v), 0.02, 1).toVar(), me: N = self ?? vec3(0, -50, 0), c: N = vec3(colour).toVar(), rg: N = float(rough).toVar(), lit: N = shadow ? seen(p.add(n.mul(0.0008)), me).toVar() : vec3(1);
      const body = c.mul(1 - metal).mul(direct(p, n, lit).add(around(p, n))), F = mix(vec3(f0), c, metal), fres = F.add(max(vec3(float(1).sub(rg)), F).sub(F).mul(pow(float(1).sub(nv), 5))), mir = mirrored(p.add(n.mul(0.0005)), normalize(reflect(v.negate(), n)), rg, me, float(low));
      return body.add(mir.mul(fres).mul(shine));
    })(); return m;
  };
  /** the wool: the traced light of the lamps on the empty bed, the balls' and the cue's shadows on it, a nap that pales as you look along it */
  const cloth = (wear: THREE.Texture | null): GPU.MeshBasicNodeMaterial => {
    const m = new GPU.MeshBasicNodeMaterial({ side: THREE.DoubleSide }); m.fog = false;
    m.colorNode = Fn(() => {
      const p = here(positionWorld).toVar(), n = normalWorld.toVar(), v = normalize(here(cameraPosition).sub(p)).toVar(), at = wear ? p.xz : p.xz.add(p.y), w: N = (tex as N)(felt.a, at.div(0.3)).rgb.div(0.8), fine: N = tex(felt.n, at.div(0.3)).xy.mul(2).sub(1), lit = seen(p.add(vec3(0, 0.0004, 0)), vec3(0, -50, 0)).toVar();
      const full = direct(p, n, vec3(1)).toVar(), share = dot(direct(p, n, lit), vec3(1)).div(max(dot(full, vec3(1)), 1e-4)); let E: N = wear ? bedLight(p.xz).mul(mix(float(0.13), float(1), share)) : full.mul(share).mul(0.92).add(around(p, n));
      const near = float(1).toVar(); if (mine) Loop(16, ({ i }: N) => { const b = uBall.element(i).toVar(), d = b.xyz.sub(p).toVar(), l2 = max(dot(d, d), R * R); If(b.w.greaterThan(0.5).and(l2.lessThan(0.02)), () => { near.mulAssign(float(1).sub(clamp(dot(n, d).div(sqrt(l2)), 0, 1).mul(R * R).div(l2).mul(0.7))); }); }); E = E.mul(near);
      const nap = pow(float(1).sub(clamp(abs(dot(n, v)), 0, 1)), 3).mul(0.32), slope: N = (fine as N).x.mul((v as N).x).add((fine as N).y.mul((v as N).z)).mul(0.5).add(1); let c: N = (clothTint as N).mul(w).mul(slope); if (wear) c = mix(c, vec3(0.42, 0.5, 0.56), tex(wear, vec2(p.x.div(2 * Z).add(0.5), p.z.div(2 * X).add(0.5))).r.mul(0.085));
      return c.add(clothTint.mul(0.55).add(0.018).mul(nap)).mul(E);
    })(); return m;
  };
  return { finish, cloth, here };
  };
  /** A surface of the room, to the subway station's standard (games/apex/src/structures/subwayStation.ts): traced light on its colour; relief that leans to the lamps nearest it; soot, scuffs and
   *  mop lines that dull the shine too; and in the polish the room where it really stands: the mirror ray meets its walls, the shades are found exactly, a table hides what is behind it. */
  const grime = new THREE.TextureLoader().load('/games/apex/tex/subway/grime.webp'); grime.wrapS = grime.wrapT = THREE.RepeatWrapping; grime.anisotropy = 8;
  const surface = (S: { a: THREE.Texture; n: THREE.Texture } | null, tint: readonly number[], metal: number, live: N, smooth: number, relief: number, dirty: number, /** long-grained wood in place of the drawn colour */ grain: THREE.Texture | null = null): N => Fn(() => {
    const w: N = positionWorld.toVar(), at: N = vec3(w.z, w.y.add(P.cloth), float(P.table.z).sub(w.x)).toVar(), here: N = step(P.wall - 0.3, at.z).toVar(), ng: N = inRoom(normalWorldGeometry).toVar(); let n: N = ng, albedo: N = vec3(...(tint as [number, number, number])), rough: N = float(S ? 0.5 : smooth);
    if (S) { albedo = grain ? mix(vec3(0.1, 0.045, 0.024), (tex(grain, (uv() as N).yx.mul(vec2(0.8, 1.5))) as N).rgb, 0.7).mul(vec3(1.05, 0.84, 0.72)) : albedo.mul(tex(S.a, uv()).rgb); const nr: N = tex(S.n, uv()).toVar(), xy = nr.xy.mul(2).sub(1).mul(relief); rough = nr.z; const nv: N = normalMap(vec3(xy.mul(0.5).add(0.5), sqrt(max(0.01, float(1).sub(dot(xy, xy)))).mul(0.5).add(0.5)) as N); n = inRoom(normalize((cameraWorldMatrix as N).mul(vec4(nv, 0)).xyz)); } n = n.toVar();
    // wear: soot under the ceiling, scuffs above the floor, paths worn round the tables
    const wall = float(1).sub(abs(ng.y)), G: N = (tex as N)(grime, vec2(at.z.add(at.x.mul(0.83)).div(4.6), at.y.add(at.x.mul(wall.oneMinus()).mul(0.6)).div(4.6))).toVar(), low = smoothstep(0.7, 0.04, at.y), high = smoothstep(1.7, 3.4, at.y);
    const dirt = clamp(G.x.sub(0.42).mul(0.8).add(wall.mul(G.y.mul(high.mul(0.8).add(0.1)).add(low.mul(G.z).mul(0.7)))), 0, 0.85).mul(dirty).toVar(); albedo = albedo.mul(mix(vec3(1), vec3(0.4, 0.34, 0.27), dirt)).toVar(); rough = clamp(rough.add(dirt.mul(0.35)), smooth, 1).toVar();
    let E: N = tex(B.light, attribute('uv1', 'vec2') as N).rgb.mul(B.lightRange); if (B.stage) E = E.add(tex(B.stage, attribute('uv1', 'vec2') as N).rgb.mul(B.stageRange).mul(live)); E = E.div(max(dot(E, vec3(0.3, 0.6, 0.1)).sub(0.45), 0).mul(1.1).add(1)).toVar(); // the eye closes a little for the bar's own lights
    // the trace knows the flat face; the relief turns towards or away from where the light comes from
    if (S) { const from: N = vec3(0, 0.02, 0).toVar(), add = (x: number, y: number, z: number, k: N): void => { const d = vec3(x, y, z).sub(at).toVar(), l2 = max(dot(d, d), 0.02); from.addAssign(d.div(l2.mul(sqrt(l2))).mul(k)); }; for (const [x, y, z] of kit.sconces) add(x, y, z, 0.3); for (const t of [P.table, P.second]) for (const s of SPOTS) add(t.x, P.cloth + LH, t.z + s.x, clamp(float(P.cloth + LH).sub(at.y), 0, 1).mul(0.75)); add(0, 3.2, 0.4, here.oneMinus().mul(3)); const dl = normalize(from).toVar(); E.mulAssign(clamp(dot(n, dl).sub(dot(ng, dl)).mul(1.15).add(1), 0.3, 1.9)); }
    const v: N = inRoom(normalize(cameraPosition.sub(w))).toVar(), nv = clamp(dot(n, v), 0.02, 1).toVar(), r: N = normalize(reflect(v.negate(), n)).toVar(), a2 = rough.mul(rough).toVar();
    const wallAt = (a: N, d: N, lo: number, hi: number): N => select(d.greaterThan(0), float(hi), float(lo)).sub(a).div(select(abs(d).lessThan(1e-4), float(1e-4), d)), t: N = max(min(min(wallAt(at.x, r.x, P.left, P.right), wallAt(at.z, r.z, P.wall, P.end)), wallAt(at.y, r.y, 0, P.height)), 0.02).toVar(), eye = vec3(...B.eye), hit = at.add(r.mul(t)).sub(eye);
    const see: N = (tex(env, equirectUV(mix(r, normalize(hit), here))) as N).level(clamp(rough.mul(6.5), 0.6, 7)).rgb.mul(B.envRange).toVar();
    // the tables stand on this floor: a ray that goes through one sees its dark side, not the lamp above it
    const open: N = float(1).toVar(); for (const T of [P.table, P.second]) { const k = float(P.cloth - 0.16).sub(at.y).div(max(abs(r.y), 1e-3)), q = at.add(r.mul(k)), soft = a2.mul(k).mul(0.7).add(0.01); open.mulAssign(float(1).sub(step(at.y, P.cloth - 0.2).mul(step(0.001, r.y)).mul(smoothstep(soft, soft.negate(), abs(q.x.sub(T.x)).sub(P.halfX + 0.2))).mul(smoothstep(soft, soft.negate(), abs(q.z.sub(T.z)).sub(P.halfZ + 0.2))))); }
    const up: N = float(P.cloth + LH).sub(at.y).div(max(r.y, 1e-3)).toVar(), q: N = (at.xz as N).add(r.xz.mul(up)).toVar(), blur: N = max(0.012, a2.mul(up).mul(0.9)).toVar(), full = float(GLASS * GLASS).div(blur.mul(blur).add(GLASS * GLASS)), lamp: N = float(0).toVar(); for (const T of [P.table, P.second]) for (const s of SPOTS) lamp.addAssign(smoothstep(blur.add(GLASS), max(float(GLASS).sub(blur), 0), length(q.sub(vec2(T.x, T.z + s.x))))); lamp.mulAssign(full.mul(step(0.01, r.y)).mul(step(0, up)).mul(here));
    { const down = step(r.y, -0.01).mul(step(at.y.add(r.y.mul(t)), 0.02)).mul(here); see.assign(mix(see as N, vec3(0.05, 0.03, 0.018), down as N) as N); } see.assign(mix(vec3(0.03, 0.018, 0.011), see.add((vec3(...LAMP) as N).mul(clamp(lamp, 0, 1))), open)); const seen: N = mix(see, E.mul(0.9), smoothstep(0.12, 0.55, rough).mul(metal * 0.8));
    const f0: N = mix(vec3(0.045), albedo, float(metal)), c0 = rough.mul(-1).add(1), c1 = rough.mul(-0.0275).add(0.0425), a004 = min(c0.mul(c0), exp2(nv.mul(-9.28))).mul(c0).add(c1), A = a004.mul(-1.04).add(rough.mul(-0.572).add(1.04)), Bk = a004.mul(1.04).add(rough.mul(0.022).sub(0.04)), lit = clamp(dot(E, vec3(0.3, 0.6, 0.1)).mul(9), 0.08, 1);
    return albedo.mul(1 - metal).mul(E).add(seen.mul(f0.mul(A).add(Bk)).mul(lit));
  })();
  return { ...forTable(null), forTable, B, surface, room, bedLight, kit };
}
export type PoolLight = Awaited<ReturnType<typeof loadLight>>; export type TableLight = Pick<PoolLight, 'finish' | 'cloth' | 'here'>;
/** The lamps as the people see them. Everything else in the room carries its own light, so these fall on nobody else. */
export function peopleLight(): THREE.Group {
  const g = new THREE.Group(); g.add(new THREE.HemisphereLight(0xffdcb4, 0x3a2a1c, 0.55)); for (const x of [-0.62, 0.62]) { const p = new THREE.PointLight(0xffd9a4, 3.4, 0, 2); p.position.set(x, 0.82, 0); g.add(p); }
  const rim = new THREE.DirectionalLight(0xffb878, 0.5); rim.position.set(-3, 2.4, 3); g.add(rim); return g;
}
