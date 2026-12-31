/**
 * Headlight beams as light, not geometry (WebGPU). Each car gets ONE additive draw holding both lamps' cones and a soft pool on the road ahead.
 *
 * Real beams are nearly invisible in clean air: what shows is a faint scatter glow, brightest at the lens and gone within a few car lengths, plus
 * the lit patch of road. So the cones here are elliptical frusta whose walls fade at their silhouettes (a view-facing term), toward the road
 * (no hard line where a cone meets the tarmac) and with distance from the lamp; the pool is two blurred lobes. Nothing is opaque, nothing writes
 * depth. One material is shared by every car (one pipeline): each car's strength is read from its mesh's `userData.beam` (0 = lamps off).
 */
import * as THREE from 'three';
import * as THREE_GPU from 'three/webgpu';
import { abs, attribute, cameraPosition, clamp, dot, exp, float, length, mix, normalView, positionLocal, positionViewDirection, positionWorld, pow, smoothstep, userData, vec3 } from 'three/tsl';
import { frameUniform as uniform } from '../../../../playkit/render/frameUniform';

const LAMP_X = 0.62, LAMP_Y = 0.66, LAMP_Z = 1.85;   // car frame, from the floor centre: the lens sits about here on every body
const CONE_L = 24, POOL_Z0 = 1.9, POOL_L = 13;

let geo: THREE.BufferGeometry | null = null;
let mat: THREE.Material | null = null;
const uDark = uniform(1);
const uConeScale = uniform(1);

/** how dark the air is (0 bright day .. 1 night / tunnel): a beam's scatter is lost against daylight, so wet daytime beams stay faint */
export function setHeadBeamDarkness(k: number): void { uDark.value = Math.max(0, Math.min(1, k)); }
/** Scale the shaped volumetric cone meshes down when the shared 3D AirVolume renders real headlight beams (keeps ground road pools untouched). */
export function setHeadBeamConeScale(s: number): void { uConeScale.value = Math.max(0, Math.min(1, s)); }

/** both cones + the road pool in one geometry (attribute beamK: 0 cone, 1 pool), in the car frame relative to the floor centre */
function beamGeometry(): THREE.BufferGeometry {
  if (geo) return geo;
  const pos: number[] = [], kind: number[] = [], idx: number[] = [];
  const NL = 9, NS = 14;
  for (const sx of [-1, 1]) {
    const base = pos.length / 3;
    for (let i = 0; i <= NL; i++) {
      const t = Math.pow(i / NL, 1.4);                                   // rings bunched at the lens, where the falloff is steep
      const cx = sx * (LAMP_X + 0.35 * t), cy = LAMP_Y - 0.42 * t, cz = LAMP_Z + CONE_L * t;
      const rx = 0.09 + 2.3 * t, ry = 0.07 + 0.8 * t;                  // wide and flat, like a low beam's cut-off
      for (let j = 0; j < NS; j++) {
        const a = (j / NS) * Math.PI * 2;
        pos.push(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, cz);
        kind.push(0);
      }
    }
    for (let i = 0; i < NL; i++) for (let j = 0; j < NS; j++) {
      const a = base + i * NS + j, b = base + i * NS + ((j + 1) % NS), c = a + NS, d = b + NS;
      idx.push(a, c, b, b, c, d);
    }
  }
  const pb = pos.length / 3;                                             // the pool: a flat quad just above the road
  for (const [x, z] of [[-3.2, POOL_Z0], [3.2, POOL_Z0], [-3.2, POOL_Z0 + POOL_L], [3.2, POOL_Z0 + POOL_L]]) { pos.push(x, 0.07, z); kind.push(1); }
  idx.push(pb, pb + 2, pb + 1, pb + 1, pb + 2, pb + 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('beamK', new THREE.Float32BufferAttribute(kind, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  geo = g;
  return g;
}

function beamMaterial(): THREE.Material {
  if (mat) return mat;
  const m = new THREE_GPU.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
  m.blending = THREE.AdditiveBlending;
  m.polygonOffset = true; m.polygonOffsetFactor = -4; m.polygonOffsetUnits = -4;
  const p = positionLocal;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const k: any = attribute('beamK', 'float');
  // the cone: scatter falls off fast from the lens, fades into the road, and the walls vanish at the silhouette (only the volume's depth shows)
  const t = clamp(p.z.sub(LAMP_Z).div(CONE_L), 0, 1);
  const along = pow(float(1).sub(t), 2.6).mul(smoothstep(0, 0.06, t));
  const nearRoad = smoothstep(0.02, 0.5, p.y);
  const facing = pow(abs(dot(normalView, positionViewDirection)), 1.8);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const coneA: any = along.mul(nearRoad).mul(facing).mul(0.075);
  // the pool: two soft lobes that spread and fade down the road (the lit road itself comes from apexHeadlightSpotTsl on the player's car)
  const tp = clamp(p.z.sub(POOL_Z0).div(POOL_L), 0, 1);
  const w = float(0.5).add(tp.mul(1.9));
  const dx = abs(p.x).sub(float(LAMP_X).add(tp.mul(1.1))).div(w);
  const lobe = exp(dx.mul(dx).mul(-1.6)).add(exp(p.x.div(w).pow(2).mul(-1.2)).mul(0.35));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const poolA: any = lobe.mul(smoothstep(0, 0.18, tp)).mul(pow(float(1).sub(tp), 1.6)).mul(0.15);
  const far = float(1).sub(smoothstep(80, 200, length(positionWorld.sub(cameraPosition))));   // no shimmering slivers far away
  const a = coneA.mul(uConeScale).mul(float(1).sub(k)).add(poolA.mul(k)).mul(far).mul(userData('beam', 'float')).mul(mix(float(0.15), float(1), uDark));
  m.colorNode = vec3(1.0, 0.95, 0.86);
  m.opacityNode = a;
  mat = m as unknown as THREE.Material;
  return mat;
}

/** one car's beam mesh (car frame; place at the floor centre). Set mesh.userData.beam (0..1) each frame; hide it at 0. */
export function createHeadBeamMesh(): THREE.Mesh {
  const mesh = new THREE.Mesh(beamGeometry(), beamMaterial());
  mesh.name = 'head-beams';
  mesh.userData.beam = 0;
  mesh.userData.keep = true;
  mesh.renderOrder = 6;
  mesh.castShadow = false; mesh.receiveShadow = false;
  mesh.frustumCulled = true;
  mesh.visible = false;
  return mesh;
}
