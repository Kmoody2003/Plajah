// playkit/character/eyeOptics.ts
// An eye as the thing it is: a white ball with a clear dome on its front, water behind the dome, and the iris lying at the bottom of it.
//
// A picture of an iris on a sphere looks painted on, because it moves with the surface. In a real eye the iris is 3 mm behind the cornea and seen through
// it, bent: from the side it swims toward you, the pupil is never where the highlight says it is, and light coming in from one side gathers on the far side
// of the iris. All of that is worked out here per pixel from the ball's own direction, so a ball of a few hundred triangles does as well as a fine one.
import * as THREE from 'three/webgpu';
import { cameraPosition, cameraViewMatrix, clamp, dot, float, length, max, mix, normalGeometry, normalize, normalView, positionWorld, reflect, refract, smoothstep, sqrt, texture, uniform, vec2, vec3, vec4, property } from 'three/tsl';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const diffuseContribution = property('vec3', 'DiffuseContribution') as N;       // three's own, not among its exports
/** 1 the clear dome, 0 the plain painted ball */
export const eyeOpticsAmount = uniform(1);

/** the iris' edge as an angle on the ball, and the angle at the picture's edge (playkit/avatar/eyeMaterial.ts), the ball's and the dome's radius in mm */
const IRIS = 0.37, EDGE = 1.2, BALL = 15.7, DOME = 7.9, WATER = 1.336;

/** the dome over an iris `iris` mm wide (half) on a ball of `ball` mm: where its centre sits and how deep the iris lies, mm from the ball's centre along the gaze */
export function domeOf(ball: number, iris = BALL * Math.sin(IRIS)): { centre: number; plane: number; top: number } {
  const plane = Math.sqrt(Math.max(1, ball * ball - iris * iris)), centre = plane - Math.sqrt(Math.max(1, DOME * DOME - iris * iris));
  return { centre, plane: plane - 0.35, top: centre + DOME };
}
/** what the shader does, on the processor (tests): the point on the iris, mm, seen at ball direction `d` looking along `-v` */
export function seenIris(d: THREE.Vector3, v: THREE.Vector3, ball: number): THREE.Vector2 | null {
  const e = domeOf(ball), p = d.clone().multiplyScalar(ball), o = p.clone().sub(new THREE.Vector3(0, 0, e.centre)), b = o.dot(v), h = b * b - o.lengthSq() + DOME * DOME; if (h < 0) return null;
  const q = p.addScaledVector(v, -b + Math.sqrt(h)), n = q.clone().sub(new THREE.Vector3(0, 0, e.centre)).normalize(), c = n.dot(v), k = 1 / WATER, s = 1 - k * k * (1 - c * c);
  const r = v.clone().multiplyScalar(-k).addScaledVector(n, k * c - Math.sqrt(s)), t = (e.plane - q.z) / r.z; return new THREE.Vector2(q.x + r.x * t, q.y + r.y * t);
}

/** the light of a dome made by clearDome, for another material on the same nodes */
export const relightDome = new WeakMap<THREE.Material, (m: THREE.MeshPhysicalNodeMaterial) => void>();
const M = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
/** how the ball is turned in the world now: its own axes as a rotation, through whatever bone carries it */
export function ballTurn(m: THREE.Mesh, into: THREE.Matrix3): THREE.Matrix3 {
  const s = m as THREE.SkinnedMesh, si = m.geometry.getAttribute('skinIndex'), sw = m.geometry.getAttribute('skinWeight');
  if (s.isSkinnedMesh && s.skeleton && si && sw) {
    let k = 0; for (let i = 1; i < 4; i++) if (sw.getComponent(0, i) > sw.getComponent(0, k)) k = i;
    const b = si.getComponent(0, k); M.multiplyMatrices(m.matrixWorld, s.bindMatrixInverse).multiply(s.skeleton.bones[b].matrixWorld).multiply(s.skeleton.boneInverses[b]).multiply(s.bindMatrix);
  } else M.copy(m.matrixWorld);
  M.extractBasis(X, Y, Z); X.normalize(); Y.normalize(); Z.normalize();
  return into.set(X.x, Y.x, Z.x, X.y, Y.y, Z.y, X.z, Y.z, Z.z);
}

/**
 * The clear dome for one eyeball drawn by playkit/avatar/eyeMaterial.ts. `mat.colorNode` keeps its shading (lids, tear line) but takes its colour from `picture`,
 * which this returns: the iris seen through the dome. Sets the material's normal and its light on the iris.
 */
export function clearDome(mat: THREE.MeshPhysicalNodeMaterial, mesh: THREE.Mesh, map: THREE.Texture, perObject = false): N {
  const turn = new THREE.Matrix3(), size = Number(mesh.geometry.userData.eyeMapped ?? 1) || 1, ball = BALL * size, e = domeOf(ball) as { centre: N; plane: N }, iris = BALL * Math.sin(IRIS);
  // shared by a cast (livingSkin.ts sharingShader): the ball's size and picture are the drawn eye's own
  const uTurn: N = (uniform(turn) as N).onObjectUpdate(({ object }: { object: THREE.Mesh }) => ballTurn(perObject ? object : mesh, turn)), back: N = uTurn.transpose();
  const d: N = normalize(normalGeometry).toVar(), v: N = back.mul(normalize(cameraPosition.sub(positionWorld))).toVar();
  const own = new THREE.Vector3(ball, e.centre, e.plane), size3: N = perObject ? (uniform(own) as N).onObjectUpdate(({ object }: { object: THREE.Object3D }) => { const b3 = (object.userData.living as { ball?: number[] } | undefined)?.ball; if (b3) own.fromArray(b3); return own; }) : null;
  if (size3) { e.centre = size3.y; e.plane = size3.z; }
  // on to the dome: from the ball's surface toward the eye that looks at it
  const p: N = d.mul(size3 ? size3.x : ball), o: N = p.sub(vec3(0, 0, e.centre)), b: N = dot(o, v), q: N = p.add(v.mul(b.negate().add(sqrt(max(b.mul(b).sub(dot(o, o)).add(DOME * DOME), 0.0))))).toVar();
  const nq: N = normalize(q.sub(vec3(0, 0, e.centre))).toVar();
  const over: N = smoothstep(iris * 1.1, iris * 0.92, length(q.xy)).mul(smoothstep(0.0, 0.25, d.z)).mul(eyeOpticsAmount).toVar();      // 1 on the dome, 0 on the white, soft where they meet
  // through it, bent, down to the iris
  const r: N = refract(v.negate(), nq, float(1 / WATER)), hit: N = q.add(r.mul(float(e.plane).sub(q.z).div(r.z.min(-0.05)))).toVar();
  const at: N = hit.xy.div(iris).toVar(), t: N = length(at);
  const flat: N = vec2(at.x, at.y.negate()).mul(IRIS / EDGE * 0.5).add(0.5);
  const eye: N = texture(map), plain: N = eye.toVar(), seen: N = eye.sample(flat).toVar();
  if (perObject) eye.onObjectUpdate(({ material }: { material: THREE.MeshPhysicalMaterial }) => material.map);
  // past its rim the ray meets the dark angle between iris and white
  const picture: N = vec4(mix(plain.rgb, seen.rgb.mul(float(1).sub(smoothstep(0.97, 1.16, t).mul(0.75))), over), plain.a);
  const nW: N = normalize(uTurn.mul(normalize(mix(d, nq, over)))).toVar();
  mat.normalNode = normalize(cameraViewMatrix.mul(vec4(nW, 0.0)).xyz);
  // What an eye mirrors: the sky and the room at brow height. Below that is its own cheek and lower lid, above it the brow. With the bare ground in it a
  // flat grey band lay across the lower half of every iris (2026-12-27)
  const up: N = reflect(normalize(positionWorld.sub(cameraPosition)), nW).y, open: N = smoothstep(-0.05, 0.4, up).mul(float(1).sub(smoothstep(0.8, 1.0, up).mul(0.6))).mul(0.92).add(0.08);
  mat.clearcoatNode = mix(float(1), open, eyeOpticsAmount).mul(0.55); mat.specularIntensityNode = mix(float(1), open, eyeOpticsAmount).mul(0.12);

  const light = (mat: THREE.MeshPhysicalNodeMaterial): void => {
  const own = (mat as unknown as { setupLightingModel(b: unknown): N }).setupLightingModel.bind(mat);
  (mat as unknown as { setupLightingModel(b: unknown): N }).setupLightingModel = (builder) => {
    const model = own(builder), direct = model.direct.bind(model);
    model.direct = (input: { lightDirection: N; lightColor: N; reflectedLight: N }, bb: unknown): void => {
      direct(input, bb);
      const L = input.lightDirection, l: N = back.mul(L.transformDirection(cameraViewMatrix)), nl: N = dot(normalView, L), was: N = clamp(nl, 0.0, 1.0);
      // the iris lies flat, and the dome gathers the light on its far side; the white lets light wander, so it has no hard edge
      const far: N = smoothstep(0.05, 0.75, dot(at, l.xy).negate()).mul(smoothstep(0.35, 0.8, t)), onIris: N = clamp(l.z, 0.0, 1.0).mul(far.mul(1.3).add(0.8));
      const onWhite: N = vec3(clamp(nl.add(0.42).div(1.42), 0.0, 1.0), clamp(nl.add(0.28).div(1.28), 0.0, 1.0), clamp(nl.add(0.22).div(1.22), 0.0, 1.0));
      input.reflectedLight.directDiffuse.addAssign(input.lightColor.mul(diffuseContribution).mul(mix(onWhite, vec3(onIris), over).sub(was)).mul(eyeOpticsAmount).div(Math.PI));
    };
    return model;
  };
  }; light(mat);
  relightDome.set(mat, light);
  return picture;
}
