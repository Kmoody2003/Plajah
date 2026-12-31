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
import { Fn, If, attribute, materialNormal, float, vec2, vec3, vec4, abs, exp, sin, cos, atan, length, max, min, pow, sqrt, clamp, mix, step, smoothstep, dot, cross, normalize, sign, uniform, uniformArray, texture, uv, materialColor, vertexColor, normalLocal, normalView, positionView, positionGeometry, cameraPosition, modelViewMatrix, faceDirection, cameraProjectionMatrix, normalViewGeometry, screenSize, mx_worley_noise_float, mx_noise_float } from 'three/tsl';

import { lightAsSkin, skinLightAmount } from './skinLight';
import { clearDome, relightDome } from './eyeOptics';
import { faceFade } from '../avatar/faceFade';
import { hairLightAmount, lightAsHair } from './hairLight';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** What one drawn piece brings to a shader the whole cast shares (`object.userData.living`: plain numbers, so a cloned figure keeps its own). */
export interface LivingPart {
  /** metres in one unit of the piece's own points */ metre?: number;
  /** the face's half eye distance and eye-to-mouth height, mm */ mm?: [number, number];
  /** the six creases and the blood now, written by faceDriver.ts */ wrinkle?: number[]; blood?: number;
  /** an eye: its turn from rest (x y z w), and its ball: radius, dome's centre, iris' depth, mm */ gaze?: number[]; ball?: [number, number, number];
  /** hair: the colour of light gone through once, and in and back (sRGB hex) */ once?: number; twice?: number;
}
const relights = new WeakMap<THREE.Material, { was: unknown; relight(m: THREE.MeshPhysicalNodeMaterial): void }>();
/**
 * `source`'s pictures and numbers on `like`'s shader (made with perObject): the same nodes, so three builds the shader once for all of them. The result clones the
 * same way: a foe with a material of its own costs no build.
 */
export function sharingShader(like: THREE.MeshPhysicalNodeMaterial, source: THREE.Material): THREE.MeshPhysicalNodeMaterial {
  const mat = new (like.constructor as new () => THREE.MeshPhysicalNodeMaterial)(), to = mat as unknown as Record<string, unknown>, from = source as unknown as Record<string, unknown>, nodes = like as unknown as Record<string, unknown>;
  for (const k of LOOKS) { const v = from[k]; if (v === undefined || !(k in mat)) continue; const c = to[k] as { isColor?: boolean; isVector2?: boolean; copy?(v: unknown): void } | null; if (c?.isColor || c?.isVector2) c.copy!(v); else to[k] = v; }
  for (const k in nodes) if (/Node$/.test(k)) to[k] = nodes[k];
  mat.name = source.name; mat.vertexColors = like.vertexColors; mat.userData = { shared: true };
  relights.get(like)?.relight(mat); relightDome.get(like)?.(mat);
  mat.clone = function (this: THREE.MeshPhysicalNodeMaterial) { return sharingShader(like, this); } as never;
  return mat;
}
const LOOKS = ['color', 'map', 'normalMap', 'normalScale', 'roughness', 'metalness', 'specularIntensity', 'specularColor', 'ior', 'clearcoat', 'clearcoatRoughness', 'sheen', 'sheenRoughness', 'sheenColor', 'envMapIntensity', 'emissive',
  'emissiveIntensity', 'side', 'transparent', 'opacity', 'alphaTest', 'alphaToCoverage', 'depthWrite', 'polygonOffset', 'polygonOffsetFactor', 'polygonOffsetUnits', 'fog'];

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
    out[i * 3 + 2] = Math.abs(x - midX) < half * 4 ? faceFade(y - chinY, z - centreZ) : 0;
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
export function livingEyeMaterial(source: THREE.Material, mesh?: THREE.Mesh, perObject = false): THREE.MeshPhysicalNodeMaterial {
  const mat = new THREE.MeshPhysicalNodeMaterial();
  for (const key in source) (mat as unknown as Record<string, unknown>)[key] = (source as unknown as Record<string, unknown>)[key];
  (mat as unknown as { type: string }).type = 'MeshPhysicalNodeMaterial';
  const gaze = uniform(new THREE.Vector4(0, 0, 0, 1)) as N;
  if (perObject) gaze.onObjectUpdate(({ object }: { object: THREE.Object3D }) => { const q = (object.userData.living as LivingPart | undefined)?.gaze; if (q) gaze.value.fromArray(q); });
  mat.userData = { ...source.userData, gaze, livingEye: true };
  // a drawn eye (playkit/avatar/eyeMaterial.ts) is seen through its cornea (eyeOptics.ts)
  const map = (source as THREE.MeshPhysicalMaterial).map, picture: N = mesh && (perObject || mesh.geometry.userData.eyeMapped) && map ? clearDome(mat, mesh, map, perObject) : null;
  mat.colorNode = Fn(() => {
    const base: N = picture ?? materialColor;
    const n: N = normalize(normalLocal);
    const qv: N = gaze.xyz;
    const qw: N = gaze.w;
    const rotated: N = normalize(n.add(cross(qv, cross(qv, n).add(n.mul(qw))).mul(2.0)));
    const lid: N = float(1.0).sub(smoothstep(0.02, 0.36, rotated.y).mul(0.55));                  // the upper lid and its lashes shade the top third of the ball
    const corner: N = float(1.0).sub(smoothstep(0.32, 0.80, abs(rotated.x)).mul(0.42));
    const under: N = float(1.0).sub(smoothstep(0.26, 0.62, rotated.y.negate()).mul(0.16));
    // Concave iris caustic warmth: subtle bright scatter on the lower iris rim opposite overhead key light
    const irisZone: N = smoothstep(0.84, 0.96, n.z);
    const caustic: N = irisZone.mul(smoothstep(0.05, -0.32, n.y)).mul(0.18);
    // Wet tear meniscus along lower eyelid contact line
    const meniscus: N = smoothstep(-0.42, -0.36, rotated.y).mul(smoothstep(-0.31, -0.36, rotated.y)).mul(0.05);      // a hair's width at the lid: wider and higher it lay over the iris as a grey band
    const white: N = smoothstep(0.3, 0.62, base.g);                                // the white of an eye is not white: a warm grey, a little darker than teeth
    const rgb: N = base.rgb.mul(mix(vec3(1.0), mix(vec3(0.7, 0.665, 0.645), vec3(0.62, 0.47, 0.44), smoothstep(0.36, 0.78, abs(rotated.x))), white)).mul(lid).mul(corner).mul(under).mul(float(1.0).add(caustic)).add(vec3(0.95, 0.96, 1.0).mul(meniscus));
    return vec4(rgb, base.a);
  })();
  mat.roughness = 0.08;
  mat.clearcoat = 0.55;                                                        // one wet surface, not two: with both at full the sky lay over the pupil as grey (2026-12-27)
  mat.clearcoatRoughness = 0.025;
  mat.specularIntensity = 0.12;
  mat.envMapIntensity = 0.5;                                                     // brow, lashes and cheeks stand between the eye and half the sky
  mat.needsUpdate = true;
  return mat;
}

/**
 * One point for the whole ball's shadow, `out` metres in front of the eye. Per pixel, the lid's shadow on a ball this small is a staircase; with none at all the sun lit the
 * eyes of a face in the shade and they glowed (2026-12-27). A ball is in the shade its face is in, all of it at once.
 */
export function eyeShadePoint(m: THREE.Mesh, into: THREE.Vector3, out = 0.045): THREE.Vector3 {
  const g = m.geometry; if (!g.boundingBox) g.computeBoundingBox();
  g.boundingBox!.getCenter(into); into.z += out;
  const s = m as THREE.SkinnedMesh, si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight');
  if (!s.isSkinnedMesh || !s.skeleton || !si || !sw) return into.applyMatrix4(m.matrixWorld);
  let k = 0; for (let i = 1; i < 4; i++) if (sw.getComponent(0, i) > sw.getComponent(0, k)) k = i;
  const b = si.getComponent(0, k);
  into.applyMatrix4(s.bindMatrix).applyMatrix4(s.skeleton.boneInverses[b]).applyMatrix4(s.skeleton.bones[b].matrixWorld);
  return into.applyMatrix4(s.bindMatrixInverse).applyMatrix4(m.matrixWorld);
}

/** Upgrade all `Eye*` meshes under `root` to WebGPU node eye materials with dynamic lid AO & wet sheen. */
export function livingEyesOnRoot(root: THREE.Object3D): THREE.MeshPhysicalNodeMaterial[] {
  const created: THREE.MeshPhysicalNodeMaterial[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !/^Eye/.test(m.name + (m.parent?.name ?? ''))) return;
    const src = m.material as THREE.Material | undefined;
    if (!src || (src.userData as { livingEye?: boolean }).livingEye) return;
    const mat = livingEyeMaterial(src, m);
    const at = new THREE.Vector3();
    (mat as unknown as { receivedShadowPositionNode: N }).receivedShadowPositionNode = (uniform(at) as N).onObjectUpdate(() => eyeShadePoint(m, at));
    m.material = mat;
    m.receiveShadow = true;
    created.push(mat);
  });
  return created;
}

/**
 * WebGPU TSL Dual-Scattering Marschner Hair Node Material — 1:1 parity with `createAaaHairMaterial`
 * (`playkit/avatar/wardrobe/hairEngine.ts`) so Apex WebGPU renders identical glossy R + TRT + TT
 * backlit anisotropic hair cards without relying on WebGL `onBeforeCompile`.
 */
export function livingHairMaterial(source: THREE.Material, against = true, perObject = false): THREE.MeshPhysicalNodeMaterial {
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
  if (perObject) {
    uTrt.onObjectUpdate(({ object }: { object: THREE.Object3D }) => { const c = (object.userData.living as LivingPart | undefined)?.twice; if (c !== undefined) trtCol.setHex(c); });
    uTt.onObjectUpdate(({ object }: { object: THREE.Object3D }) => { const c = (object.userData.living as LivingPart | undefined)?.once; if (c !== undefined) ttCol.setHex(c); });
  }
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
      .mul(tipMask).mul(aoScale).mul(float(1).sub(hairLightAmount));               // the fixed lights, for comparing: hairLight.ts uses the scene's own
  })();
  // the sky on the scales: at the WebGL look's quarter strength near-black hair got next to nothing from it and the crown went to pure black
  mat.envMapIntensity = 0.8; mat.specularIntensity = 0.45;
  // Two faults made the crown pure black whatever the light (2026-12-27). A strand card's triangles run the other way round from its normals
  // (hairEngine: side = tangent x facing), so three, which turns a two-sided surface's normal by its winding, lit hair from inside the head.
  // And its WebGPU sheen divides by nothing where the light and the eye are both behind that normal; `body` in hairLight.ts does sheen's work here.
  // The hair's own normals point out of the head whichever way a card is wound, so three's turning is undone (turned twice is not turned at all).
  // A strand on the far side of a curl then points away from the eye, and such a surface mirrors the whole sky (blue hair, 2026-12-27): it is turned just far
  // enough to be seen, which leaves the light on it where it was.
  if (against) mat.normalNode = Fn(() => { const own: N = (materialNormal as N).mul(faceDirection as N).toVar(), V: N = normalize(positionView.negate()); return normalize(own.add(V.mul(max(float(0.3).sub(dot(own, V)), 0.0)))); })();
  mat.sheen = 0;
  const relight = (m: THREE.MeshPhysicalNodeMaterial): void => lightAsHair(m, { prop: propSample, once: uTt, twice: uTrt }); if (perObject) relights.set(mat, { was: mat.setupLightingModel, relight }); relight(mat);
  void cameraPosition;
  mat.needsUpdate = true;
  return mat;
}

/** true where a mesh's triangles run the other way round from its normals (a few dozen of them asked) */
export function woundAgainst(g: THREE.BufferGeometry): boolean {
  const P = g.getAttribute('position'), Nn = g.getAttribute('normal'), I = g.index, n = (I ? I.count : P.count) / 3, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(); if (!Nn) return false;
  let vote = 0;
  for (let t = 0, step = Math.max(1, Math.floor(n / 60)); t < n; t += step) {
    const [i, j, k] = [0, 1, 2].map((q) => (I ? I.getX(t * 3 + q) : t * 3 + q));
    a.fromBufferAttribute(P, i); b.fromBufferAttribute(P, j).sub(a); c.fromBufferAttribute(P, k).sub(a); vote += Math.sign(b.cross(c).dot(a.fromBufferAttribute(Nn, i)));
  }
  return vote < 0;
}

/** Upgrade all AAA hair card meshes (`userData.isAaaHair`) under `root` to WebGPU Dual-Scattering Marschner node materials. */
export function livingHairOnRoot(root: THREE.Object3D): THREE.MeshPhysicalNodeMaterial[] {
  const created: THREE.MeshPhysicalNodeMaterial[] = [];
  // short crops: single hairs in one mesh, for the stack of fur layers other renderers get
  const crops: THREE.Object3D[] = []; root.traverse((o) => { if (o.userData.livingCrop) crops.push(o); });
  for (const fur of crops) { const crop = (fur.userData.livingCrop as () => THREE.Object3D)(); fur.userData.livingCrop = undefined; fur.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } }); fur.clear(); for (const m of [...crop.children]) fur.add(m); }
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
export function livingSkinMaterial(source: THREE.Material, faceMm: [number, number], opts: { teeth?: boolean; perObject?: boolean } = {}): THREE.MeshSSSNodeMaterial {
  const mat = new THREE.MeshSSSNodeMaterial();
  for (const key in source) {
    if (key === 'onBeforeCompile' || key === 'customProgramCacheKey') continue;
    (mat as unknown as Record<string, unknown>)[key] = (source as unknown as Record<string, unknown>)[key];
  }
  (mat as unknown as { type: string }).type = 'MeshSSSNodeMaterial';
  // Enforce physically matte, non-plastic dermal specular response (dual-lobe specular in skinLight.ts replaces car-paint clearcoat!)
  mat.clearcoat = 0;
  mat.specularIntensity = Math.min(mat.specularIntensity ?? 0.26, 0.28);
  mat.envMapIntensity = Math.min(mat.envMapIntensity ?? 0.38, 0.40);
  // Handle vertexColors inside colorNode so MakeHuman's teeth texel-division vertexColor (~5-8x) NEVER multiplies teethRgb!
  const useVertCol = !!(source as THREE.MeshPhysicalMaterial).vertexColors;
  mat.vertexColors = false;
  const wrinkle = uniformArray([0, 0, 0, 0, 0, 0], 'float') as N;
  const blood = uniform(0) as N;
  const mm = uniform(new THREE.Vector2(faceMm[0], faceMm[1])) as N;
  // one shader for a whole cast: what is each figure's own is read from the figure as it is drawn (livingCast.ts)
  const own = (object: THREE.Object3D): LivingPart | undefined => object.userData.living as LivingPart | undefined;
  const upper = uniform(new THREE.Vector3()) as N, lower = uniform(new THREE.Vector3()) as N, metre = uniform(1) as N;
  if (opts.perObject) {
    upper.onObjectUpdate(({ object }: { object: THREE.Object3D }) => { const w = own(object)?.wrinkle; if (w) upper.value.set(w[0], w[1], w[2]); else upper.value.set(0, 0, 0); });
    lower.onObjectUpdate(({ object }: { object: THREE.Object3D }) => { const w = own(object)?.wrinkle; if (w) lower.value.set(w[3], w[4], w[5]); else lower.value.set(0, 0, 0); });
    blood.onObjectUpdate(({ object }: { object: THREE.Object3D }) => { blood.value = own(object)?.blood ?? 0; });
    metre.onObjectUpdate(({ object }: { object: THREE.Object3D }) => { metre.value = own(object)?.metre ?? 1; });
    mm.onObjectUpdate(({ object }: { object: THREE.Object3D }) => { const v = own(object)?.mm; if (v) mm.value.set(v[0], v[1]); });
  }
  mat.userData = { ...source.userData, wrinkle: { get value() { return wrinkle.array; } }, blood, livingSkin: true };

  const fc: N = attribute('faceCoord', 'vec3');
  const W = (i: number): N => (opts.perObject ? [upper.x, upper.y, upper.z, lower.x, lower.y, lower.z][i] : wrinkle.element(i));

  /** how deep the skin is creased here, in metres */
  const depth: N = Fn(() => {
    const on: N = clamp(fc.z, 0.0, 1.0);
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
    const on: N = clamp(fc.z, 0.0, 1.0), x: N = fc.x, ax: N = abs(x), y: N = fc.y;
    const nose: N = exp(g2(ax, 0.42).add(g2(y.add(0.45), 0.5)).negate());
    const cheek: N = exp(g2(ax.sub(1.15), 0.55).add(g2(y.add(0.45), 0.5)).negate());
    const brow: N = exp(g2(ax, 1.3).add(g2(y.sub(0.8), 0.45)).negate());
    const lips: N = exp(g2(ax, 0.62).add(g2(y.add(1.0), 0.17)).negate());
    const lids: N = exp(g2(ax.sub(1.0), 0.5).add(g2(y.sub(0.06), 0.13)).negate());
    const beard: N = smoothstep(-0.75, -1.15, y).mul(on).mul(float(1).sub(lips));
    const pores: N = clamp(float(0.45).add(nose.mul(0.55)).add(cheek.mul(0.4)).sub(brow.mul(0.15)).sub(lips.mul(1.2)).sub(lids.mul(1.0)), 0.0, 1.0);
    // Physically matte outdoor/broadcast skin roughness: velvety cheeks/body (0.62), subtle satin T-zone/nose (0.53-0.56), natural lips (0.45)
    let rough: N = float(0.62).sub(nose.mul(0.09)).sub(brow.mul(0.06)).sub(lips.mul(0.17)).sub(lids.mul(0.04)).add(beard.mul(0.06));
    rough = mix(float(0.62), rough, on);
    return vec2(mix(float(0.45), pores, on), rough);
  })().toVar();

  // the fine relief, in metres: pores (cells ~0.5 mm across, dents up to ~20 µm) and a finer grain
  const P: N = opts.perObject ? positionGeometry.mul(metre) : positionGeometry;           // (a packed file keeps its points in a unit of its own)
  const PORE = 1900.0, GRAIN = 5200.0;
  // how much skin one pixel covers, from the distance and the slope. (Measured by the change from pixel to pixel it is one number per triangle, and beside each
  // other one triangle had pores and the next had none: a saw's edge of light on the forehead, there or gone with every step of the camera, 2026-12-27.)
  const pixel: N = positionView.z.negate().mul(2).div(cameraProjectionMatrix.element(1).y.mul(screenSize.y)), slope: N = clamp(abs(dot(normalViewGeometry, normalize(positionView))), 0.25, 1.0);
  const fine: N = clamp(pixel.div(slope).mul(1.35).mul(PORE), 0.0, 4.0);
  const show: N = smoothstep(1.3, 0.55, fine).toVar();           // fades before it would shimmer (fine ≈ 2 px per pore cell)
  const micro: N = Fn(() => {
    const out: N = float(0).toVar();
    If(show.greaterThan(0.004), () => {                            // most of the time nobody is close enough to see a pore: three noises not made
      const f1: N = mx_worley_noise_float(P.mul(PORE), 0.9);
      const size: N = region.x;
      const pore: N = smoothstep(float(0.12).add(size.mul(0.2)), 0.02, f1).mul(size).mul(0.00002);
      const grain: N = mx_noise_float(P.mul(GRAIN)).mul(0.000004).add(mx_noise_float(P.mul(GRAIN * 0.37)).mul(0.000006));
      out.assign(pore.add(grain).mul(show));
    });
    return out;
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
    c = c.mul(0.74);                                                            // behind the lips, not in front of them
    // the tongue and the mouth's lining: wet flesh that loses the light with every millimetre behind the lips
    const dark: N = exp(max(ts.sub(12.0), 0.0).div(17.0).negate()).mul(0.6).add(0.03);
    return mix(c, mix(col('#a8525a'), col('#8c4044'), step(3.5, tz.z)).mul(dark), isTongue);
  })().toVar() : vec3(0, 0, 0);

  // Subtle oral cavity bounce light on teeth (0.05 prevents dark shadow crush without glowing bright white through parted lips!)
  if (opts.teeth) mat.emissiveNode = teethRgb.mul(isTooth.mul(float(1).sub(isTongue)).mul(0.05));
  mat.roughnessNode = mix(clamp(region.y.add(skinLightAmount.mul(0.03)).add(float(1).sub(show).mul(0.05)).add(micro.mul(1500.0)), 0.42, 0.88), mix(float(0.22), float(0.36), isTongue), isTooth);

  // inside the mouth there is no sky to mirror: wet as it is, it shone blue-grey
  if (opts.teeth) {
    const inside: N = exp(max(abs(tz.x).sub(12.0), 0.0).div(17.0).negate()).mul(0.3), shut: N = mix(mix(float(1), float(0.55), isTooth), inside, isTongue);
    mat.aoNode = shut; mat.specularIntensityNode = float(mat.specularIntensity).mul(shut); mat.clearcoatNode = float(mat.clearcoat).mul(shut); mat.sheenNode = vec3(mat.sheenColor.r, mat.sheenColor.g, mat.sheenColor.b).mul(mat.sheen).mul(float(1).sub(isTooth));
  }
  // colour: a crease holds a little shade; the blood under the skin
  mat.colorNode = Fn(() => {
    const base: N = materialColor;
    const skinBase: N = useVertCol ? base.rgb.mul(vertexColor().rgb) : base.rgb;
    let rgb: N = skinBase.mul(float(1).sub(min(0.3, depth.add(micro.mul(float(1).sub(isTooth)).mul(6.0)).mul(420.0))));
    const bx: N = abs(fc.x), by: N = fc.y, on: N = clamp(fc.z, 0.0, 1.0), side: N = step(0.0, fc.x);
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
    const det: N = dot(sx, r1).mul(faceDirection as N), size: N = abs(det).add(1e-12);
    // (a sliver seen edge-on has next to no size on screen, and its dent came out as a spike: no dent tips the skin further than this)
    const dent: N = r1.mul(bx).add(r2.mul(by)).toVar(), held: N = dent.mul(min(float(1), size.mul(0.8).div(max(length(dent), 1e-20))));
    const own: N = normalize(size.mul(n).sub(sign(det).mul(held))).toVar(), V: N = normalize(positionView.negate());
    // Skin that is seen faces the eye, if only just. The smooth normal of a tight fold (under the upper lid) can point away from it, and where the sun is
    // behind that normal too, three's sheen divides nothing by nothing: a black, speckled hole over the eye (2026-12-27)
    return normalize(own.add(V.mul(max(float(0.05).sub(dot(own, V)), 0.0))));
  })();

  // thin flesh: ONLY the outer ear pinna and nose wings let subtle warm crimson-rose backlight through
  // (calibrated for high-intensity outdoor HDR sunlight ~4-6x so backlit ears never clip to yellow-white!)
  const thin: N = Fn(() => {
    const on: N = clamp(fc.z, 0.0, 1.0), ax: N = abs(fc.x), y: N = fc.y;
    const ear: N = on.mul(smoothstep(2.15, 2.65, ax)).mul(smoothstep(-0.72, -0.34, y)).mul(smoothstep(0.06, -0.18, y));
    const wing: N = on.mul(exp(ax.sub(0.42).div(0.14).mul(ax.sub(0.42).div(0.14)).add(y.add(0.62).div(0.16).mul(y.add(0.62).div(0.16))).negate()));
    return clamp(ear.add(wing.mul(0.55)), 0.0, 1.0);
  })();
  mat.thicknessColorNode = vec3(0.72, 0.16, 0.08).mul(thin);
  mat.thicknessDistortionNode = float(0.22);
  mat.thicknessPowerNode = float(3.8);
  mat.thicknessScaleNode = float(0.22);
  mat.thicknessAttenuationNode = float(0.25);
  // how tightly the flesh turns (1/mm), for the light that wanders in it (skinLight.ts)
  const curve: N = Fn(() => {
    const on: N = clamp(fc.z, 0.0, 1.0), ax: N = abs(fc.x), y: N = fc.y;
    const nose: N = exp(g2(ax, 0.3).add(g2(y.add(0.5), 0.3)).negate()), lips: N = exp(g2(ax, 0.62).add(g2(y.add(1.0), 0.17)).negate()), lids: N = exp(g2(ax.sub(1.0), 0.5).add(g2(y.sub(0.06), 0.16)).negate());
    const ear: N = smoothstep(2.0, 2.4, ax);
    return mix(float(1 / 30), clamp(float(1 / 60).add(nose.mul(1 / 11)).add(lips.mul(1 / 9)).add(lids.mul(1 / 12)).add(ear.mul(1 / 7)), 1 / 120, 1 / 4), on);
  })();
  const relight = (m: THREE.MeshPhysicalNodeMaterial): void => lightAsSkin(m, { curve, skin: float(1).sub(isTooth), down: clamp(fc.z, 0.0, 1.0) }); if (opts.perObject) relights.set(mat, { was: mat.setupLightingModel, relight }); relight(mat);
  mat.needsUpdate = true;
  return mat;
}
