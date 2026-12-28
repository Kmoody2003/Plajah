/**
 * eyeMaterial.ts — drawn eyes for avatars on the Plajah body contract.
 *
 * The kit's eyeballs are plain spheres coloured per vertex, which is too coarse for an iris: it comes out as a few
 * blocky triangles. Here the eye gets a picture instead — the white with its shade toward the lids and a few veins,
 * the dark ring around the iris, the iris' fibres and lighter inner ring, the pupil — drawn in the look's own iris
 * and eye-white colours (for a head built from a turntable both are measured off the photograph, so the eyes are lit
 * like the face around them). The picture is laid on the ball by its own shape: straight ahead is the middle, and the
 * distance from the middle is the angle away from straight ahead, so it needs nothing from the model's UV layout.
 *
 * Plain MeshPhysicalMaterial + CanvasTexture: WebGL and WebGPU (the lids' shade on the ball is WebGL only).
 */
import * as THREE from 'three';

export interface EyeLook { iris: string; sclera?: string | null }

/** the angle from straight ahead (radians) that reaches the picture's edge; beyond it the white repeats its edge */
const EDGE = 1.2;
/** the iris' edge, as an angle on the kit's 15.7 mm ball (5.9 mm iris radius) */
const IRIS = 0.37;
const DEFAULT_SCLERA = '#e6ded8';

const cache = new Map<string, THREE.CanvasTexture>();

function eyeTexture(look: EyeLook): THREE.CanvasTexture {
  const key = `${look.iris}|${look.sclera ?? ''}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const N = 512, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d')!, mid = N / 2, R = (IRIS / EDGE) * mid;
  let s = 11; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  // drawn in display (sRGB) values: three keeps colours linear, a canvas does not
  const white = new THREE.Color(look.sclera ?? DEFAULT_SCLERA).convertLinearToSRGB(), iris = new THREE.Color(look.iris).convertLinearToSRGB();
  const css = (col: THREE.Color, k = 1, a = 1) => `rgba(${Math.round(Math.min(1, col.r * k) * 255)},${Math.round(Math.min(1, col.g * k) * 255)},${Math.round(Math.min(1, col.b * k) * 255)},${a})`;

  // the white: its own colour by the iris, shaded and a little warmer toward the lids and corners
  const shade = white.clone().multiply(new THREE.Color(0.74, 0.62, 0.58));
  const wg = g.createRadialGradient(mid, mid, R, mid, mid, mid);
  wg.addColorStop(0, css(white)); wg.addColorStop(0.42, css(white, 0.92)); wg.addColorStop(1, css(shade));
  g.fillStyle = wg; g.fillRect(0, 0, N, N);
  // baked anatomical upper-lid overhang & lower-rim contact shadow (ensures recessed realism on both WebGPU and WebGL)
  const lidShade = g.createLinearGradient(0, 0, 0, N);
  lidShade.addColorStop(0, 'rgba(28, 16, 14, 0.34)');
  lidShade.addColorStop(0.28, 'rgba(32, 18, 16, 0.16)');
  lidShade.addColorStop(0.48, 'rgba(0, 0, 0, 0.0)');
  lidShade.addColorStop(0.78, 'rgba(30, 16, 14, 0.05)');
  lidShade.addColorStop(1, 'rgba(34, 18, 16, 0.22)');
  g.fillStyle = lidShade; g.fillRect(0, 0, N, N);
  // veins: thin, wavering, from the corners in; they stop short of the iris
  g.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    let a = rnd() * Math.PI * 2, r = mid * (0.92 + rnd() * 0.08); const stop = R * (1.5 + rnd() * 1.6);
    g.strokeStyle = `rgba(150,40,40,${0.05 + rnd() * 0.09})`; g.lineWidth = 0.6 + rnd() * 0.9;
    g.beginPath(); g.moveTo(mid + Math.cos(a) * r, mid + Math.sin(a) * r);
    while (r > stop) { r -= 4 + rnd() * 5; a += (rnd() - 0.5) * 0.09; g.lineTo(mid + Math.cos(a) * r, mid + Math.sin(a) * r); }
    g.stroke();
  }
  // the dark ring where the iris meets the white, soft on the outside
  const lg = g.createRadialGradient(mid, mid, R * 0.9, mid, mid, R * 1.14);
  lg.addColorStop(0, css(iris, 0.3, 0.95)); lg.addColorStop(0.55, css(iris, 0.3, 0.6)); lg.addColorStop(1, css(iris, 0.3, 0));
  g.fillStyle = lg; g.beginPath(); g.arc(mid, mid, R * 1.14, 0, Math.PI * 2); g.fill();
  // the iris: darker at its rim, its own colour through the middle, lighter and warmer around the pupil
  const hsl = { h: 0, s: 0, l: 0 }; iris.getHSL(hsl, THREE.LinearSRGBColorSpace);
  const inner = new THREE.Color().setHSL((hsl.h + 0.02) % 1, Math.min(1, hsl.s * 1.05), Math.min(0.8, hsl.l * 1.3 + 0.03), THREE.LinearSRGBColorSpace);
  const ig = g.createRadialGradient(mid, mid, R * 0.28, mid, mid, R);
  ig.addColorStop(0, css(inner)); ig.addColorStop(0.35, css(iris, 1.0)); ig.addColorStop(0.8, css(iris, 0.8)); ig.addColorStop(1, css(iris, 0.42));
  g.fillStyle = ig; g.beginPath(); g.arc(mid, mid, R, 0, Math.PI * 2); g.fill();
  // fibres: rich layered iris stroma, crypts, and golden-amber collarette flecks
  g.save(); g.beginPath(); g.arc(mid, mid, R, 0, Math.PI * 2); g.clip();
  for (let i = 0; i < 540; i++) {
    const a = rnd() * Math.PI * 2, r0 = R * (0.28 + rnd() * 0.14), r1 = R * (0.52 + rnd() * 0.48), light = rnd() < 0.58;
    g.strokeStyle = light ? css(inner, 1.24, 0.12 + rnd() * 0.18) : css(iris, 0.30, 0.12 + rnd() * 0.22);
    g.lineWidth = 0.5 + rnd() * 1.15;
    const bend = (rnd() - 0.5) * 0.08;
    g.beginPath(); g.moveTo(mid + Math.cos(a) * r0, mid + Math.sin(a) * r0); g.lineTo(mid + Math.cos(a + bend) * r1, mid + Math.sin(a + bend) * r1); g.stroke();
  }
  // subtle Fuchs iris crypts (dark organic pockets around the collarette for photographic depth)
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2 + (rnd() - 0.5) * 0.22;
    const rr = R * (0.44 + rnd() * 0.26);
    g.fillStyle = css(iris, 0.22, 0.24 + rnd() * 0.18);
    g.beginPath();
    g.ellipse(mid + Math.cos(a) * rr, mid + Math.sin(a) * rr, R * (0.04 + rnd() * 0.04), R * (0.018 + rnd() * 0.016), a, 0, Math.PI * 2);
    g.fill();
  }
  // the lighter wavy collarette ring a third of the way out
  g.strokeStyle = css(inner, 1.18, 0.28); g.lineWidth = R * 0.055;
  g.beginPath();
  for (let k = 0; k <= 72; k++) { const a = (k / 72) * Math.PI * 2, r = R * (0.42 + Math.sin(a * 9 + 1.3) * 0.022 + Math.sin(a * 23) * 0.014); const x = mid + Math.cos(a) * r, y = mid + Math.sin(a) * r; if (k) g.lineTo(x, y); else g.moveTo(x, y); }
  g.stroke();
  // subtle concave corneal refraction caustic crescent in lower iris opposite overhead key light
  const cg = g.createRadialGradient(mid + R * 0.08, mid + R * 0.36, R * 0.04, mid + R * 0.05, mid + R * 0.28, R * 0.56);
  cg.addColorStop(0, css(inner, 1.48, 0.28));
  cg.addColorStop(0.6, css(inner, 1.25, 0.10));
  cg.addColorStop(1, css(inner, 1.0, 0));
  g.fillStyle = cg; g.beginPath(); g.arc(mid, mid, R * 0.92, 0, Math.PI * 2); g.fill();
  g.restore();
  // the pupil (deep optical black with crisp inner rim)
  const pg = g.createRadialGradient(mid, mid, R * 0.25, mid, mid, R * 0.32);
  pg.addColorStop(0, 'rgba(3,3,4,1)'); pg.addColorStop(0.82, 'rgba(4,4,6,0.96)'); pg.addColorStop(1, 'rgba(4,4,5,0)');
  g.fillStyle = pg; g.beginPath(); g.arc(mid, mid, R * 0.32, 0, Math.PI * 2); g.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.flipY = false; tex.anisotropy = 8;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  cache.set(key, tex);
  return tex;
}

/** UVs from the ball's own shape: the middle of the picture straight ahead (+z), distance = angle from straight ahead. */
function mapEye(g: THREE.BufferGeometry, ballScale = 1): void {
  // a ball worn smaller (dress.ts EYE_FIT) keeps its iris' real size: the picture is laid on wider by as much
  const wide = Math.asin(Math.min(1, Math.sin(IRIS) / ballScale)) / IRIS;
  const p = g.getAttribute('position') as THREE.BufferAttribute, n = p.count;
  const lo = new THREE.Vector3(Infinity, Infinity, Infinity), hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) { v.fromBufferAttribute(p, i); lo.min(v); hi.max(v); }
  const c = lo.clone().add(hi).multiplyScalar(0.5), uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(p, i).sub(c);
    const r = v.length() || 1, th = Math.acos(Math.max(-1, Math.min(1, v.z / r))), xy = Math.hypot(v.x, v.y) || 1;
    const k = Math.min(1, th / wide / EDGE) * 0.5;
    uv[i * 2] = 0.5 + (v.x / xy) * k; uv[i * 2 + 1] = 0.5 - (v.y / xy) * k;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.userData.eyeMapped = ballScale;
}

/** Give the eyeballs their drawn picture in this look's colours. Safe to call again (colour change, re-dress). */
export function applyEyeLook(eyes: THREE.Mesh[], look: EyeLook): void {
  if (typeof document === 'undefined') return;
  const tex = eyeTexture(look);
  for (const m of eyes) {
    const scale = (m.userData.eyeScale as number | undefined) ?? 1;
    if (m.geometry.userData.eyeMapped !== scale) mapEye(m.geometry, scale);
    let mat = m.material as THREE.MeshPhysicalMaterial;
    if (!mat?.userData?.eye) {
      mat = new THREE.MeshPhysicalMaterial({ roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.025, specularIntensity: 0.92, ior: 1.4 });
      mat.userData.eye = true;
      // Gaze-coupled socket/lid AO + wet corneal tear meniscus + subtle iris caustic bounce (WebGL;
      // 1:1 WebGPU parity lives in playkit/character/livingSkin.ts `livingEyeMaterial`).
      const gaze = { value: new THREE.Vector4(0, 0, 0, 1) };
      const pupilScale = { value: 1.0 };
      const opticsWeight = { value: 1.0 };
      mat.userData.gaze = gaze;
      mat.userData.pupilScale = pupilScale;
      mat.userData.opticsWeight = opticsWeight;
      mat.userData.gaze = gaze;
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uGaze = gaze;
        sh.uniforms.uPupilScale = pupilScale;
        sh.uniforms.uOpticsWeight = opticsWeight;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
uniform vec4 uGaze;
varying vec3 vBall;
varying vec3 vEyeLoc;`)
          .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
vEyeLoc = normalize(objectNormal);
vBall = objectNormal + 2.0 * cross(uGaze.xyz, cross(uGaze.xyz, objectNormal) + uGaze.w * objectNormal);`);
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform float uPupilScale;
uniform float uOpticsWeight;
varying vec3 vBall;
varying vec3 vEyeLoc;`)
          .replace('#include <map_fragment>', `#include <map_fragment>
          { vec3 b = normalize(vBall);
            vec3 el = normalize(vEyeLoc);
            float lid = 1.0 - 0.30 * smoothstep(0.12, 0.60, b.y);
            float corner = 1.0 - 0.25 * smoothstep(0.40, 0.82, abs(b.x));
            float under = 1.0 - 0.09 * smoothstep(0.30, 0.64, -b.y);
            float irisZone = smoothstep(0.84, 0.96, el.z);
            float eyeAngle = acos(clamp(el.z, -1.0, 1.0));
            float pupilEdge = 0.112 * clamp(uPupilScale, 0.72, 1.42);
            float pupilMask = 1.0 - smoothstep(pupilEdge * 0.84, pupilEdge * 1.06, eyeAngle);
            float dilateFactor = smoothstep(1.0, 1.38, uPupilScale);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.008, 0.009, 0.012), pupilMask * (0.45 + 0.55 * dilateFactor));
            float caustic = irisZone * (1.0 - pupilMask) * (1.0 - smoothstep(-0.32, 0.05, el.y)) * (0.16 * uOpticsWeight);
            float meniscus = smoothstep(-0.42, -0.36, b.y) * (1.0 - smoothstep(-0.36, -0.31, b.y)) * (0.10 * uOpticsWeight);
            // caustic scaled above by uOpticsWeight
            // meniscus scaled above by uOpticsWeight
            diffuseColor.rgb = diffuseColor.rgb * (lid * corner * under) * (1.0 + caustic) + vec3(0.95, 0.96, 1.0) * meniscus * 0.28; }`)
          .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          {
            vec3 socket = normalize(vBall);
            float tear = 1.0 - smoothstep(0.008, 0.065, abs(socket.y + 0.19 - 0.12 * socket.x * socket.x));
            float cornea = smoothstep(0.80, 0.93, normalize(vEyeLoc).z);
            roughnessFactor = mix(0.19, mix(0.11, 0.048, uOpticsWeight), max(cornea, tear));
          }`);
      };
      m.material = mat;
    }
    mat.vertexColors = false; mat.color.set(0xffffff); mat.map = tex; mat.needsUpdate = true;
    m.receiveShadow = false;                          // a shadow map's lid shadow on the ball is a staircase at this size
  }
}


/** Update live autonomic pupil dilation (`0.74..1.38`) and corneal optics quality weight (`0..1`) on eye meshes. */
export function updateEyeOpticsLive(eyes: readonly THREE.Mesh[], pupilScale: number, opticsWeight = 1.0): void {
  for (const m of eyes) {
    const mat = m.material as THREE.MeshPhysicalMaterial | undefined;
    if (!mat?.userData?.eye) continue;
    if (mat.userData.pupilScale) mat.userData.pupilScale.value = pupilScale;
    if (mat.userData.opticsWeight) mat.userData.opticsWeight.value = opticsWeight;
  }
}
