/**
 * livingSkin.ts — a face's skin that moves with its expression, for three's WebGPU renderer (node materials).
 *
 * The same three things playkit/avatar/skinMaterial.ts gives WebGL avatars, rebuilt as nodes for the Forge's heads:
 *  - Wrinkles: lines across the forehead when the brows go up, two between the brows in a frown, the fan at each
 *    eye's outer corner in a squint or smile, the fold from the nose's wing to the mouth's corner. Drawn as dents in
 *    the surface (the light catches them; nothing moves), each as deep as its muscles are pulling.
 *  - Blood: anger and effort flush the face, fear drains it, and skin bunched by a smile or a frown reddens.
 *  - Pores and grain: the skin's fine relief, made where it is drawn (3D noise on the bind-pose surface, so the head's
 *    many texture islands leave no seams): pores biggest on the nose and the cheeks, finer on the brow, none on the lips
 *    or the lids, with a finer grain over all. It fades as it gets smaller than a pixel, and the shine roughens instead
 *    (what can't be drawn as relief is still there as a rougher surface).
 *  - Shine: oily on the brow and down the nose, wet on the lips, drier on the cheeks, dull in the stubble.
 *  - Flesh: light let through where the flesh is thin (the ears, the nose's wings) when lit from behind
 *    (three's MeshSSSNodeMaterial translucency term).
 * playkit/avatar/faceDriver.ts drives it unchanged: every frame it writes the six wrinkle amounts to the material's
 * `userData.wrinkle.value` and the flush (−1 pale … +1 flushed) to `userData.blood.value`.
 *
 *  - Teeth (`opts.teeth`, contract bodies): the kit's two plain tooth bands drawn as teeth from the `tooth` attribute
 *    playkit/avatar/skinMaterial.ts writes (mm round the arch, root→edge, which arch): each tooth at its own width,
 *    the dark between them opening toward the edge, the gum's scalloped margin, enamel warmer at the neck, the arch
 *    falling into the mouth's dark at the molars, wet; the tongue in the mouth's shade.
 *
 * Where a point is on the face comes from the head's own 468 landmarks (the Forge stores them on the head node,
 * extras.face.landmarks, in the mesh's bind space): x in half eye-distances from the midline (the subject's left eye
 * at +1), y in eye-to-mouth heights from the eye line (the mouth at −1), z = 1 on the face's front, 0 elsewhere.
 */
import * as THREE from 'three/webgpu';
import { Fn, attribute, float, vec2, vec3, vec4, abs, exp, sin, cos, atan, length, max, min, pow, sqrt, clamp, mix, step, smoothstep, dot, cross, normalize, sign, uniform, uniformArray, texture, uv, materialColor, vertexColor, normalLocal, normalView, positionView, positionGeometry, cameraPosition, modelViewMatrix, faceDirection, fwidth, mx_worley_noise_float, mx_noise_float } from 'three/tsl';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** MediaPipe face mesh indices used to place the face. */
const LM = { eyeLOut: 263, eyeLIn: 362, eyeROut: 33, eyeRIn: 133, lipUp: 13, lipDown: 14, chin: 152, sideL: 454, sideR: 234 };

/** The face's own coordinates per vertex (see the header) as a `faceCoord` attribute; returns the face's size in mm. */
export function addFaceCoords(geometry: THREE.BufferGeometry, landmarks: ArrayLike<number>): [number, number] {
  const L = (i: number) => [landmarks[i * 3], landmarks[i * 3 + 1], landmarks[i * 3 + 2]];
  const avg = (a: number[], b: number[]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const eyeL = avg(L(LM.eyeLOut), L(LM.eyeLIn)), eyeR = avg(L(LM.eyeROut), L(LM.eyeRIn)), mouth = avg(L(LM.lipUp), L(LM.lipDown));
  const midX = (eyeL[0] + eyeR[0]) / 2, eyeY = (eyeL[1] + eyeR[1]) / 2;
  const half = Math.max(0.01, Math.abs(eyeL[0] - eyeR[0]) / 2), tall = Math.max(0.02, eyeY - mouth[1]);
  const chinY = L(LM.chin)[1], centreZ = (L(LM.sideL)[2] + L(LM.sideR)[2]) / 2;
  const pos = geometry.getAttribute('position'), out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    out[i * 3] = (x - midX) / half; out[i * 3 + 1] = (y - eyeY) / tall;
    out[i * 3 + 2] = y > chinY - 0.01 && Math.abs(x - midX) < half * 4 && z > centreZ - 0.02 ? 1 : 0;
  }
  geometry.setAttribute('faceCoord', new THREE.BufferAttribute(out, 3));
  return [half * 1000, tall * 1000];
}

const wrLine = (d: N, w: number | N): N => { const q = d.div(w); return exp(q.mul(q).negate()); };
/** each tooth's width round the arch from the midline, mm (as playkit/avatar/skinMaterial.ts) */
const TOOTH_MM = { upper: [8.6, 6.6, 7.6, 7.0, 6.8, 10.2, 9.6], lower: [5.4, 5.9, 6.9, 7.0, 7.2, 11.0, 10.4] };
const col = (hex: string): N => { const c = new THREE.Color(hex); return vec3(c.r, c.g, c.b); };

/**
 * A contract-body avatar (playkit/avatar: skinMaterial.ts has laid its skin) on the WebGPU renderer: its skin becomes
 * a living skin with teeth. The body's `face` attribute is the same face frame as `faceCoord`. Returns the new material.
 */
export function livingSkinOnBody(body: THREE.Mesh): THREE.MeshSSSNodeMaterial | null {
  const g = body.geometry, src = body.material as THREE.Material;
  if (!g.getAttribute('face') || (src.userData as { livingSkin?: boolean }).livingSkin) return null;
  g.setAttribute('faceCoord', g.getAttribute('face'));
  const mm = (src.userData.faceMm?.value as THREE.Vector2 | undefined) ?? new THREE.Vector2(32, 65);
  const mat = livingSkinMaterial(src, [mm.x, mm.y], { teeth: !!g.getAttribute('tooth') });
  body.material = mat;
  return mat;
}

/**
 * WebGPU node material for eyeballs (`eyeMaterial.ts` onBeforeCompile only runs on WebGL).
 * Applies gaze-coupled socket/upper-lid ambient occlusion, wet corneal meniscus sheen, and iris
 * caustic light bounce so eyes match MetaHuman clarity identically on WebGPU & WebGL.
 */
export function livingEyeMaterial(source: THREE.Material): THREE.MeshPhysicalNodeMaterial {
  const mat = new THREE.MeshPhysicalNodeMaterial();
  for (const key in source) (mat as unknown as Record<string, unknown>)[key] = (source as unknown as Record<string, unknown>)[key];
  (mat as unknown as { type: string }).type = 'MeshPhysicalNodeMaterial';
  const gaze = uniform(new THREE.Vector4(0, 0, 0, 1)) as N;
  mat.userData = { ...source.userData, gaze, livingEye: true };
  mat.colorNode = Fn(() => {
    const base: N = materialColor;
    const n: N = normalize(normalLocal);
    const qv: N = gaze.xyz;
    const qw: N = gaze.w;
    const rotated: N = normalize(n.add(cross(qv, cross(qv, n).add(n.mul(qw))).mul(2.0)));
    const lid: N = float(1.0).sub(smoothstep(0.10, 0.58, rotated.y).mul(0.36));
    const corner: N = float(1.0).sub(smoothstep(0.38, 0.80, abs(rotated.x)).mul(0.28));
    const under: N = float(1.0).sub(smoothstep(0.26, 0.62, rotated.y.negate()).mul(0.16));
    // Concave iris caustic warmth: subtle bright scatter on the lower iris rim opposite overhead key light
    const irisZone: N = smoothstep(0.84, 0.96, n.z);
    const caustic: N = irisZone.mul(smoothstep(0.05, -0.32, n.y)).mul(0.18);
    // Wet tear meniscus along lower eyelid contact line
    const meniscus: N = smoothstep(-0.36, -0.19, rotated.y).mul(smoothstep(-0.04, -0.19, rotated.y)).mul(0.11);
    const rgb: N = base.rgb.mul(lid).mul(corner).mul(under).mul(float(1.0).add(caustic)).add(vec3(0.95, 0.96, 1.0).mul(meniscus));
    return vec4(rgb, base.a);
  })();
  mat.roughness = 0.08;
  mat.clearcoat = 1.0;
  mat.clearcoatRoughness = 0.025;
  mat.specularIntensity = 0.95;
  mat.needsUpdate = true;
  return mat;
}

/** Upgrade all `Eye*` meshes under `root` to WebGPU node eye materials with dynamic lid AO & wet sheen. */
export function livingEyesOnRoot(root: THREE.Object3D): THREE.MeshPhysicalNodeMaterial[] {
  const created: THREE.MeshPhysicalNodeMaterial[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !/^Eye/.test(m.name + (m.parent?.name ?? ''))) return;
    const src = m.material as THREE.Material | undefined;
    if (!src || (src.userData as { livingEye?: boolean }).livingEye) return;
    const mat = livingEyeMaterial(src);
    m.material = mat;
    m.receiveShadow = false;
    created.push(mat);
  });
  return created;
}

/**
 * WebGPU TSL Dual-Scattering Marschner Hair Node Material — 1:1 parity with `createAaaHairMaterial`
 * (`playkit/avatar/wardrobe/hairEngine.ts`) so Apex WebGPU renders identical glossy R + TRT + TT
 * backlit anisotropic hair cards without relying on WebGL `onBeforeCompile`.
 */
export function livingHairMaterial(source: THREE.Material): THREE.MeshPhysicalNodeMaterial {
  const mat = new THREE.MeshPhysicalNodeMaterial();
  for (const key in source) {
    if (key === 'onBeforeCompile' || key === 'customProgramCacheKey') continue;
    (mat as unknown as Record<string, unknown>)[key] = (source as unknown as Record<string, unknown>)[key];
  }
  (mat as unknown as { type: string }).type = 'MeshPhysicalNodeMaterial';
  const ud = source.userData as {
    hairPropMap?: { value?: THREE.Texture };
    hairTrtColor?: { value?: THREE.Color };
    hairTtColor?: { value?: THREE.Color };
    hairSoft?: boolean;
  };
  const propTex = ud.hairPropMap?.value;
  const trtCol = ud.hairTrtColor?.value ?? new THREE.Color(0x523424);
  const ttCol = ud.hairTtColor?.value ?? new THREE.Color(0x6e4830);
  const uTrt = uniform(trtCol) as N;
  const uTt = uniform(ttCol) as N;
  mat.userData = { ...source.userData, livingHair: true };

  const hUv: N = uv();
  const propSample: N = propTex ? texture(propTex, hUv).rgb : vec3(0.5, 0.45, 0.78);

  // Clump-valley AO + lifted ridge contrast on base color
  mat.colorNode = Fn(() => {
    const base: N = materialColor;
    const aoMult: N = mix(float(0.54), float(1.18), propSample.z);
    return vec4(base.rgb.mul(aoMult), base.a);
  })();

  mat.roughnessNode = clamp(mix(float(0.32), float(0.58), propSample.y), 0.28, 0.68);

  // Dual-Scattering Marschner R + TRT + TT + multi-scatter fiber wrap in view space
  const kajiya = (T: N, V: N, L: N, expVal: number): N => {
    const H: N = normalize(L.add(V));
    const dotTH: N = dot(T, H);
    const sinTH: N = sqrt(max(float(0.0), float(1.0).sub(dotTH.mul(dotTH))));
    const dirAtten: N = smoothstep(-0.85, 0.15, dotTH);
    return dirAtten.mul(pow(sinTH, float(expVal)));
  };
  const marschnerTT = (T: N, V: N, L: N): N => {
    const backAlign: N = clamp(dot(V, L.negate()), 0.0, 1.0);
    const dotTL: N = dot(T, L);
    const sinTL: N = sqrt(max(float(0.0), float(1.0).sub(dotTL.mul(dotTL))));
    return pow(backAlign, float(2.6)).mul(sinTL).mul(sinTL);
  };

  mat.emissiveNode = Fn(() => {
    // Derive exact GPU-skinned view-space hair strand tangent along `uv.y` (`∂P/∂v`) so head turns AND
    // all 20 spring-bone chains accurately rotate the Marschner anisotropic highlight ribbon in WebGPU!
    const dPdx: N = positionView.dFdx(), dPdy: N = positionView.dFdy();
    const dUVdx: N = hUv.dFdx(), dUVdy: N = hUv.dFdy();
    const det: N = dUVdx.x.mul(dUVdy.y).sub(dUVdx.y.mul(dUVdy.x));
    const rawBv: N = dPdy.mul(dUVdx.x).sub(dPdx.mul(dUVdy.x)).mul(sign(det.add(1e-7)));
    const rawTan: N = attribute('aHairTangent', 'vec3');
    const safeTan: N = mix(vec3(0.0, -1.0, 0.0), rawTan, step(0.1, length(rawTan)));
    const fallbackTan: N = normalize(modelViewMatrix.mul(vec4(safeTan, 0.0)).xyz);
    const Th: N = normalize(mix(fallbackTan, normalize(rawBv.add(fallbackTan.mul(1e-5))), step(1e-5, length(rawBv))));
    const Nh: N = normalize(normalView);
    const Vh: N = normalize(positionView.negate());
    const shift: N = propSample.x.sub(0.5).mul(0.30);
    const T1: N = normalize(Th.add(Nh.mul(float(-0.085).add(shift))));
    const T2: N = normalize(Th.add(Nh.mul(float(0.145).add(shift.mul(1.35)))));
    const keyL: N = normalize(vec3(0.45, 0.74, 0.50));
    const fillL: N = normalize(vec3(-0.58, 0.42, 0.54));
    const backL: N = normalize(vec3(0.05, 0.55, -0.82));
    const keyGate: N = smoothstep(-0.22, 0.62, dot(Nh, keyL));
    const fillGate: N = smoothstep(-0.24, 0.58, dot(Nh, fillL));
    const backGate: N = smoothstep(-0.20, 0.65, dot(Nh, backL));
    const specR: N = kajiya(T1, Vh, keyL, 108.0).mul(0.088).mul(keyGate)
      .add(kajiya(T1, Vh, fillL, 76.0).mul(0.028).mul(fillGate));
    const specTRT: N = kajiya(T2, Vh, keyL, 26.0).mul(0.26).mul(keyGate)
      .add(kajiya(T2, Vh, fillL, 22.0).mul(0.09).mul(fillGate))
      .add(kajiya(T2, Vh, backL, 24.0).mul(0.09).mul(backGate));
    const fresnel: N = pow(float(1.0).sub(clamp(abs(dot(Nh, Vh)), 0.0, 1.0)), float(3.1));
    const specTT: N = marschnerTT(Th, Vh, backL).mul(0.22).add(marschnerTT(Th, Vh, keyL).mul(0.06)).mul(float(0.25).add(fresnel.mul(0.75)));
    const dotTLKey: N = dot(Th, keyL);
    const sinTLKey: N = sqrt(max(float(0.0), float(1.0).sub(dotTLKey.mul(dotTLKey))));
    const multiScatter: N = float(0.012).add(sinTLKey.mul(keyGate).mul(0.024)).mul(float(0.45).add(propSample.z.mul(0.55)));
    const rim: N = fresnel.mul(keyGate.mul(0.065).add(backGate.mul(0.085)));
    const tipMask: N = smoothstep(0.10, 0.30, hUv.y);
    const aoScale: N = float(0.42).add(propSample.z.mul(0.58));
    return vec3(1.0, 0.97, 0.93).mul(specR)
      .add(uTrt.mul(specTRT.add(multiScatter)))
      .add(uTt.mul(specTT.add(rim)))
      .mul(tipMask).mul(aoScale);
  })();
  void cameraPosition;
  mat.needsUpdate = true;
  return mat;
}

/** Upgrade all AAA hair card meshes (`userData.isAaaHair`) under `root` to WebGPU Dual-Scattering Marschner node materials. */
export function livingHairOnRoot(root: THREE.Object3D): THREE.MeshPhysicalNodeMaterial[] {
  const created: THREE.MeshPhysicalNodeMaterial[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const src = m.material as THREE.Material | undefined;
    if (!src || !(src.userData as { isAaaHair?: boolean }).isAaaHair || (src.userData as { livingHair?: boolean }).livingHair) return;
    const mat = livingHairMaterial(src);
    m.material = mat;
    created.push(mat);
  });
  return created;
}

/**
 * A node material for a face: the given material's look (every property copied, as three's own conversion does)
 * as a MeshSSSNodeMaterial, with the wrinkles, blood and thin flesh added. The geometry must carry `faceCoord`.
 */
export function livingSkinMaterial(source: THREE.Material, faceMm: [number, number], opts: { teeth?: boolean } = {}): THREE.MeshSSSNodeMaterial {
  const mat = new THREE.MeshSSSNodeMaterial();
  for (const key in source) {
    if (key === 'onBeforeCompile' || key === 'customProgramCacheKey') continue;
    (mat as unknown as Record<string, unknown>)[key] = (source as unknown as Record<string, unknown>)[key];
  }
  (mat as unknown as { type: string }).type = 'MeshSSSNodeMaterial';
  // Handle vertexColors inside colorNode so MakeHuman's teeth texel-division vertexColor (~5-8x) NEVER multiplies teethRgb!
  const useVertCol = !!(source as THREE.MeshPhysicalMaterial).vertexColors;
  mat.vertexColors = false;
  const wrinkle = uniformArray([0, 0, 0, 0, 0, 0], 'float') as N;
  const blood = uniform(0) as N;
  const mm = uniform(new THREE.Vector2(faceMm[0], faceMm[1])) as N;
  mat.userData = { ...source.userData, wrinkle: { get value() { return wrinkle.array; } }, blood, livingSkin: true };

  const fc: N = attribute('faceCoord', 'vec3');
  const W = (i: number): N => wrinkle.element(i);

  /** how deep the skin is creased here, in metres */
  const depth: N = Fn(() => {
    const on: N = smoothstep(0.9, 1.0, fc.z);
    const x: N = fc.x, y: N = fc.y, ax: N = abs(x), side: N = step(0.0, x);
    // forehead: four lines that wander a little
    const fy: N = y.add(sin(x.mul(3.1).add(y.mul(5.0))).mul(0.03));
    const fm: N = smoothstep(2.0, 1.3, ax).mul(smoothstep(0.42, 0.52, y)).mul(smoothstep(1.2, 1.08, y));
    let d: N = W(0).mul(fm).mul(wrLine(fy.sub(0.56), 0.032).add(wrLine(fy.sub(0.72), 0.034)).add(wrLine(fy.sub(0.88), 0.034).mul(0.9)).add(wrLine(fy.sub(1.03), 0.032).mul(0.7))).mul(0.00045);
    // between the brows: two upright lines, leaning out as they rise
    d = d.add(W(1).mul(wrLine(ax.sub(0.15).sub(y.sub(0.25).mul(0.12)), 0.04)).mul(smoothstep(0.1, 0.24, y)).mul(smoothstep(0.56, 0.36, y)).mul(0.00042));
    // the eye's outer corner: a fan of three
    const c: N = vec2(ax.sub(1.42).mul(mm.x), y.add(0.03).mul(mm.y)).toVar();
    const r: N = length(c), a: N = atan(c.y, max(c.x, 0.001));
    const crow: N = wrLine(a.add(0.55).mul(r), 1.1).add(wrLine(a.add(0.08).mul(r), 1.1)).add(wrLine(a.sub(0.42).mul(r), 1.1)).mul(smoothstep(2.0, 5.0, c.x)).mul(smoothstep(20.0, 11.0, r));
    d = d.add(mix(W(3), W(2), side).mul(crow).mul(0.0004));
    // nose wing to mouth corner
    const p: N = vec2(ax.mul(mm.x), y.mul(mm.y)), fa: N = vec2(mm.x.mul(0.48), mm.y.mul(-0.5)), fb: N = vec2(mm.x.mul(0.98), mm.y.mul(-1.08));
    const ab: N = fb.sub(fa), t: N = clamp(dot(p.sub(fa), ab).div(dot(ab, ab)), 0.0, 1.0);
    d = d.add(mix(W(5), W(4), side).mul(wrLine(length(p.sub(mix(fa, fb, t))), 2.4)).mul(sin(clamp(t.mul(1.1), 0.0, 1.0).mul(Math.PI))).mul(0.0008));
    return d.mul(on);
  })().toVar();

  const g2 = (u: N, s: number): N => u.div(s).mul(u.div(s));
  /** where on the face: [pores' size and depth 0…1, base roughness] */
  const region: N = Fn(() => {
    const on: N = smoothstep(0.9, 1.0, fc.z), x: N = fc.x, ax: N = abs(x), y: N = fc.y;
    const nose: N = exp(g2(ax, 0.42).add(g2(y.add(0.45), 0.5)).negate());
    const cheek: N = exp(g2(ax.sub(1.15), 0.55).add(g2(y.add(0.45), 0.5)).negate());
    const brow: N = exp(g2(ax, 1.3).add(g2(y.sub(0.8), 0.45)).negate());
    const lips: N = exp(g2(ax, 0.62).add(g2(y.add(1.0), 0.17)).negate());
    const lids: N = exp(g2(ax.sub(1.0), 0.5).add(g2(y.sub(0.06), 0.13)).negate());
    const beard: N = smoothstep(-0.75, -1.15, y).mul(on).mul(float(1).sub(lips));
    const pores: N = clamp(float(0.45).add(nose.mul(0.55)).add(cheek.mul(0.4)).sub(brow.mul(0.15)).sub(lips.mul(1.2)).sub(lids.mul(1.0)), 0.0, 1.0);
    let rough: N = float(0.5).sub(nose.mul(0.13)).sub(brow.mul(0.1)).sub(lips.mul(0.18)).sub(lids.mul(0.07)).add(beard.mul(0.08));
    rough = mix(float(0.5), rough, on);
    return vec2(mix(float(0.45), pores, on), rough);
  })().toVar();

  // the fine relief, in metres: pores (cells ~0.5 mm across, dents up to ~20 µm) and a finer grain
  const P: N = positionGeometry;
  const PORE = 1900.0, GRAIN = 5200.0;
  const fine: N = clamp(length(fwidth(P)).mul(PORE), 0.0, 4.0);
  const show: N = smoothstep(1.3, 0.55, fine).toVar();           // fades before it would shimmer (fine ≈ 2 px per pore cell)
  const micro: N = Fn(() => {
    const f1: N = mx_worley_noise_float(P.mul(PORE), 0.9);
    const size: N = region.x;
    const pore: N = smoothstep(float(0.12).add(size.mul(0.2)), 0.02, f1).mul(size).mul(0.00002);
    const grain: N = mx_noise_float(P.mul(GRAIN)).mul(0.000004).add(mx_noise_float(P.mul(GRAIN * 0.37)).mul(0.000006));
    return pore.add(grain).mul(show);
  })().toVar();

  // teeth and tongue (a contract body's mouth pieces): 0 elsewhere
  const tz: N = opts.teeth ? attribute('tooth', 'vec3') : vec3(0, 0, 0);
  const isTooth: N = step(0.5, tz.z), isTongue: N = step(2.5, tz.z);
  const teethRgb: N = opts.teeth ? Fn(() => {
    const ts: N = abs(tz.x), tv: N = clamp(tz.y, 0.0, 1.0), upper: N = float(1).sub(step(1.5, tz.z));
    let acc: N = float(0), lo: N = float(0), hi: N = float(TOOTH_MM.upper[0]).mul(upper).add(float(TOOTH_MM.lower[0]).mul(float(1).sub(upper)));
    for (let i = 0; i < 7; i++) {
      const w: N = float(TOOTH_MM.lower[i]).add(float(TOOTH_MM.upper[i] - TOOTH_MM.lower[i]).mul(upper));
      const past: N = step(acc, ts);
      lo = mix(lo, acc, past); hi = mix(hi, acc.add(w), past); acc = acc.add(w);
    }
    const tt: N = clamp(ts.sub(lo).div(max(hi.sub(lo), 0.001)), 0.0, 1.0);
    const edge: N = max(0.0, min(ts.sub(lo), hi.sub(ts)));                       // mm to the nearest gap
    const round: N = float(0.5).sub(float(0.5).mul(cos(tt.mul(6.2832))));       // 0 at a tooth's sides, 1 down its middle
    const gumLine: N = float(0.52).sub(round.mul(0.07));                       // the gum comes down between the teeth
    const gum: N = float(1).sub(smoothstep(gumLine.sub(0.025), gumLine.add(0.025), tv));
    const gap: N = float(1).sub(smoothstep(0.0, float(0.22).add(tv.mul(tv).mul(tv).mul(1.1)), edge));
    let c: N = mix(col('#d9c9a6'), col('#ece6d8'), smoothstep(gumLine, gumLine.add(0.3), tv));
    c = mix(c, col('#cfd6dc'), smoothstep(0.86, 1.0, tv).mul(0.45));
    c = c.mul(float(1).sub(gap.mul(0.6))).mul(float(0.88).add(round.mul(0.12)));
    c = mix(c, col('#b25a63').mul(float(0.8).add(round.mul(0.2))), gum);
    c = c.mul(mix(float(1), float(0.35), smoothstep(12.0, 42.0, ts)));        // the arch runs back into the mouth's dark
    return mix(c, col('#8a3f48').mul(0.3), isTongue);                          // the tongue, in the mouth's shade
  })().toVar() : vec3(0, 0, 0);

  // Subtle oral cavity bounce light on teeth (0.05 prevents dark shadow crush without glowing bright white through parted lips!)
  if (opts.teeth) mat.emissiveNode = teethRgb.mul(isTooth.mul(float(1).sub(isTongue)).mul(0.05));
  mat.roughnessNode = mix(clamp(region.y.add(float(1).sub(show).mul(0.06)).add(micro.mul(1500.0)), 0.25, 0.85), mix(float(0.2), float(0.34), isTongue), isTooth);

  // colour: a crease holds a little shade; the blood under the skin
  mat.colorNode = Fn(() => {
    const base: N = materialColor;
    const skinBase: N = useVertCol ? base.rgb.mul(vertexColor().rgb) : base.rgb;
    let rgb: N = skinBase.mul(float(1).sub(min(0.3, depth.add(micro.mul(float(1).sub(isTooth)).mul(6.0)).mul(420.0))));
    const bx: N = abs(fc.x), by: N = fc.y, on: N = smoothstep(0.9, 1.0, fc.z), side: N = step(0.0, fc.x);
    const g = (u: N, s: number): N => u.div(s).mul(u.div(s));
    const cheek: N = exp(g(bx.sub(1.25), 0.7).add(g(by.add(0.5), 0.45)).negate());
    const nose: N = exp(g(bx, 0.45).add(g(by.add(0.45), 0.3)).negate());
    const brow: N = exp(g(bx, 0.5).add(g(by.sub(0.3), 0.25)).negate());
    let b: N = blood.mul(on).mul(clamp(cheek.mul(0.6).add(nose.mul(0.4)).add(0.4), 0.0, 1.0));
    b = b.add(on.mul(cheek.mul(mix(W(5), W(4), side)).mul(0.3).add(brow.mul(W(1)).mul(0.35))));   // bunched skin reddens
    rgb = rgb.mul(mix(vec3(1.0), vec3(1.04, 0.76, 0.76), clamp(b, 0.0, 1.0)));
    const pale: N = clamp(b.negate(), 0.0, 1.0), lum: N = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
    rgb = mix(rgb, vec3(1.1, 1.05, 0.93).mul(lum), pale.mul(0.45));
    rgb = mix(rgb, teethRgb, isTooth);
    return vec4(rgb, base.a);
  })();

  // the crease as a dent in the surface (screen-space derivative bump, as the WebGL skin does)
  mat.normalNode = Fn(() => {
    const n: N = normalView;
    const sx: N = positionView.dFdx(), sy: N = positionView.dFdy();
    const h: N = depth.add(micro.mul(float(1).sub(isTooth))).negate(), bx: N = h.dFdx(), by: N = h.dFdy();
    const r1: N = cross(sy, n), r2: N = cross(n, sx);
    const det: N = dot(sx, r1).mul(faceDirection as N);
    return normalize(abs(det).mul(n).sub(sign(det).mul(r1.mul(bx).add(r2.mul(by)))));
  })();

  // thin flesh: ONLY the outer ear pinna and nose wings let subtle warm crimson-rose backlight through
  // (calibrated for high-intensity outdoor HDR sunlight ~4-6x so backlit ears never clip to yellow-white!)
  const thin: N = Fn(() => {
    const on: N = smoothstep(0.9, 1.0, fc.z), ax: N = abs(fc.x), y: N = fc.y;
    const ear: N = on.mul(smoothstep(2.15, 2.65, ax)).mul(smoothstep(-0.72, -0.34, y)).mul(smoothstep(0.06, -0.18, y));
    const wing: N = on.mul(exp(ax.sub(0.42).div(0.14).mul(ax.sub(0.42).div(0.14)).add(y.add(0.62).div(0.16).mul(y.add(0.62).div(0.16))).negate()));
    return clamp(ear.add(wing.mul(0.55)), 0.0, 1.0);
  })();
  mat.thicknessColorNode = vec3(0.72, 0.16, 0.08).mul(thin);
  mat.thicknessDistortionNode = float(0.22);
  mat.thicknessPowerNode = float(3.8);
  mat.thicknessScaleNode = float(0.22);
  mat.thicknessAttenuationNode = float(0.25);
  mat.needsUpdate = true;
  return mat;
}
