/**
 * anatomicalBrows.ts — Precision Eye-Anchored 3D Micro-Strand Eyebrows.
 *
 * Measures each eye's ACTUAL current-shape orbital socket center & medial/lateral eye width directly from
 * `map.pos` (and fitted eyeball meshes when present) so eyebrows ALWAYS sit directly over the eyes with
 * authentic human golden-ratio alignment across every height, sex, heritage & face sculpt:
 *   • Inner brow head aligns directly above the inner canthus (glabella gap ~19–22 mm, never wide-set!).
 *   • Arch peak sits cleanly on the supra-orbital ridge (~15–17 mm above pupil center, over lateral iris).
 *   • Outer tail tapers naturally just past the outer eye corner without sprawling onto the temple.
 *   • Inherits every ARKit brow morph (`browInnerUp`, `browDown*`, `browOuterUp*`) and `likeness` morph 1:1.
 */

import * as THREE from 'three';
import { REGION, type BodyMap } from './wardrobe/bodyMap';

let cachedAnatBrowTex: THREE.CanvasTexture | null = null;

/**
 * 512×128 natural micro-hair brow alpha/shade map whose hair strokes begin right at `u = 0.02`
 * (no empty 15–20% inner margin that artificially pushes eyebrows far apart!).
 */
function anatomicalBrowTexture(): THREE.CanvasTexture {
  if (cachedAnatBrowTex) return cachedAnatBrowTex;
  const W = 512, H = 128;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  let s = 29;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  g.lineCap = 'round';

  // Soft wispy base shadow along the true hair-bearing brow core (u = 0.03..0.96)
  const coreGrad = g.createLinearGradient(0, 0, W, 0);
  coreGrad.addColorStop(0.0, 'rgba(225,218,210,0.0)');
  coreGrad.addColorStop(0.06, 'rgba(225,218,210,0.40)');
  coreGrad.addColorStop(0.50, 'rgba(225,218,210,0.56)');
  coreGrad.addColorStop(0.86, 'rgba(225,218,210,0.34)');
  coreGrad.addColorStop(1.0, 'rgba(225,218,210,0.0)');
  g.fillStyle = coreGrad;
  g.beginPath();
  g.ellipse(W * 0.48, H * 0.50, W * 0.46, H * 0.28, 0, 0, Math.PI * 2);
  g.fill();

  // 680 individual directional brow hairs starting right at the inner head (u = 0.02 -> 0.96)
  for (let i = 0; i < 680; i++) {
    const u = 0.02 + rnd() * 0.94;
    // Full height right from the inner head (u ~ 0.06) smoothly tapering toward the outer tail (u -> 0.96)
    const headRamp = Math.min(1, u / 0.065);
    const tailTaper = Math.max(0.16, 1 - Math.pow(Math.max(0, (u - 0.52) / 0.48), 1.35) * 0.80);
    const env = headRamp * tailTaper;

    const x0 = u * W;
    const y0 = H * (0.50 + (rnd() - 0.5) * 0.66 * env);
    const len = (18 + rnd() * 24) * (0.64 + 0.36 * env);
    // Authentic hair direction: nearly vertical-upward feathering at inner head -> sleek horizontal-arch -> tapered tail
    const ang = -1.02 * Math.pow(1 - u, 2.5) + 0.14 * u + (rnd() - 0.5) * 0.22;
    const alpha = (0.52 + 0.46 * rnd()) * Math.min(1, env * 1.25);
    const lum = Math.round(205 + rnd() * 50);
    g.strokeStyle = `rgba(${lum},${Math.round(lum * 0.96)},${Math.round(lum * 0.92)},${Math.min(0.98, alpha)})`;
    g.lineWidth = 1.55 + rnd() * 1.75;
    g.beginPath();
    g.moveTo(x0, y0);
    g.quadraticCurveTo(
      x0 + Math.cos(ang) * len * 0.55,
      y0 + Math.sin(ang) * len * 0.55 - 1.8,
      x0 + Math.cos(ang) * len,
      y0 + Math.sin(ang) * len,
    );
    g.stroke();
  }

  cachedAnatBrowTex = new THREE.CanvasTexture(c);
  cachedAnatBrowTex.colorSpace = THREE.SRGBColorSpace;
  cachedAnatBrowTex.needsUpdate = true;
  return cachedAnatBrowTex;
}

/** Bind face cards to the body's skeleton & morph targets (1:1 ARKit + likeness + body shape sync). */
export function bindBrowCardsToBody(
  body: THREE.SkinnedMesh,
  geo: THREE.BufferGeometry,
  src: number[],
  mat: THREE.Material,
  name: string,
  renderOrder = 2,
): THREE.SkinnedMesh {
  const g = body.geometry;
  const n = src.length;
  for (const attrName of ['skinIndex', 'skinWeight'] as const) {
    const s = g.getAttribute(attrName) as THREE.BufferAttribute;
    const Arr = (s.array as any).constructor;
    const out = new Arr(n * 4);
    for (let i = 0; i < n; i++) {
      const v = src[i];
      for (let k = 0; k < 4; k++) out[i * 4 + k] = s.array[v * 4 + k];
    }
    geo.setAttribute(attrName, new THREE.BufferAttribute(out, 4, s.normalized));
  }

  const bm = g.morphAttributes.position ?? [];
  const dict = body.morphTargetDictionary ?? {};
  const keepNames: string[] = [];
  const keepIdx: number[] = [];
  for (const [k, idx] of Object.entries(dict)) {
    if (idx < 0 || idx >= bm.length) continue;
    // Mirror hair.ts: inherit ALL body/face/sculpt/likeness/ARKit morphs except body-only soft/muscle/anat morphs!
    if (!k.startsWith('soft_') && !k.startsWith('muscle_') && !k.startsWith('anat_')) {
      keepNames.push(k);
      keepIdx.push(idx);
    }
  }
  if (keepIdx.length) {
    geo.morphAttributes.position = keepIdx.map((mi) => {
      const a = bm[mi] as THREE.BufferAttribute;
      const arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const v = src[i];
        arr[i * 3] = a.getX(v);
        arr[i * 3 + 1] = a.getY(v);
        arr[i * 3 + 2] = a.getZ(v);
      }
      return new THREE.BufferAttribute(arr, 3);
    });
    geo.morphTargetsRelative = true;
  }

  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.renderOrder = renderOrder;
  mesh.bind(body.skeleton, body.bindMatrix);
  if (keepNames.length) {
    mesh.morphTargetDictionary = {};
    mesh.morphTargetInfluences = new Array(keepNames.length).fill(0);
    keepNames.forEach((k, i) => {
      mesh.morphTargetDictionary![k] = i;
      const bi = dict[k];
      if (bi !== undefined && body.morphTargetInfluences) {
        mesh.morphTargetInfluences![i] = body.morphTargetInfluences[bi] ?? 0;
      }
    });
  }
  return mesh;
}

/** Measure actual current-shape eyeball centers (accounting for height, sex, sculpts & likeness fit!). */
function measureMorphedEyes(
  map: BodyMap,
  eyes: Array<{ mesh: THREE.Mesh; idx: number }>,
): Array<{ x: number; y: number; z: number; sgn: number; eyeRadius: number }> {
  const out: Array<{ x: number; y: number; z: number; sgn: number; eyeRadius: number }> = [];
  for (const e of eyes) {
    const g = e.mesh.geometry;
    const pos = g.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!pos || pos.count < 8) continue;
    const morphs = g.morphAttributes.position ?? [];
    const inf = e.mesh.morphTargetInfluences ?? [];
    let cx = 0, cy = 0, cz = 0;
    const pts: number[] = new Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      for (let k = 0; k < morphs.length; k++) {
        const w = inf[k];
        if (!w) continue;
        const ma = morphs[k] as THREE.BufferAttribute;
        x += ma.getX(i) * w;
        y += ma.getY(i) * w;
        z += ma.getZ(i) * w;
      }
      pts[i * 3] = x; pts[i * 3 + 1] = y; pts[i * 3 + 2] = z;
      cx += x; cy += y; cz += z;
    }
    cx /= pos.count; cy /= pos.count; cz /= pos.count;
    let maxR = 0;
    for (let i = 0; i < pos.count; i++) {
      const r = Math.hypot(pts[i * 3] - cx, pts[i * 3 + 1] - cy, pts[i * 3 + 2] - cz);
      if (r > maxR) maxR = r;
    }
    out.push({ x: cx, y: cy, z: cz, sgn: cx >= 0 ? 1 : -1, eyeRadius: Math.max(0.010, Math.min(0.016, maxR)) });
  }
  if (out.length === 2) return out;
  return [
    { x: map.head.eyeL.x, y: map.head.eyeL.y, z: map.head.eyeL.z, sgn: Math.sign(map.head.eyeL.x || 1), eyeRadius: 0.0125 },
    { x: map.head.eyeR.x, y: map.head.eyeR.y, z: map.head.eyeR.z, sgn: Math.sign(map.head.eyeR.x || -1), eyeRadius: 0.0125 },
  ];
}

export function buildAnatomicalBrows(
  map: BodyMap,
  style: { id?: string; thick: number; width: number; opacity?: number },
  color: string,
  eyes: Array<{ mesh: THREE.Mesh; idx: number }> = [],
  sex = 0.5,
): THREE.Group {
  const grp = new THREE.Group();
  grp.name = 'brows';
  if (!style.thick || typeof document === 'undefined') return grp;

  const body = map.body;
  const g = body.geometry;
  const P0 = g.getAttribute('position') as THREE.BufferAttribute;
  const N0 = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const measuredEyes = measureMorphedEyes(map, eyes);
  const meanEyeY = measuredEyes.reduce((s, e) => s + e.y, 0) / measuredEyes.length;
  const meanEyeZ = measuredEyes.reduce((s, e) => s + e.z, 0) / measuredEyes.length;

  // Candidate front-facing skin vertices on the supra-orbital brow ridge + ALL nearby forehead/brow skin
  // vertices for the convex maxZ crest envelope (prevents any overhanging brow bone from burying the ribbon!).
  const browCands: number[] = [];
  const browZoneAll: number[] = [];
  for (let i = 0; i < map.count; i++) {
    if (map.region[i] !== REGION.skin && map.region[i] !== REGION.scalp) continue;
    const y = map.pos[i * 3 + 1];
    const z = map.pos[i * 3 + 2];
    if (y < meanEyeY + 0.006 || y > meanEyeY + 0.046 || z < meanEyeZ - 0.018) continue;
    browZoneAll.push(i);
    const nz = N0 ? N0.getZ(i) : 1;
    const ny = N0 ? N0.getY(i) : 0;
    if (nz > 0.25 && ny > -0.45) {
      browCands.push(i);
    }
  }
  if (!browCands.length) return grp;

  const sampleBrowSurface = (tx: number, ty: number): { anchor: number; maxZ: number } => {
    let best = browCands[0];
    let bd = Infinity;
    for (let k = 0; k < browCands.length; k++) {
      const vi = browCands[k];
      const dx = map.pos[vi * 3] - tx;
      const dy = map.pos[vi * 3 + 1] - ty;
      const d2 = dx * dx + dy * dy;
      if (d2 < bd) { bd = d2; best = vi; }
    }
    let maxZ = -Infinity;
    for (let k = 0; k < browZoneAll.length; k++) {
      const vi = browZoneAll[k];
      const dx = map.pos[vi * 3] - tx;
      const dy = map.pos[vi * 3 + 1] - ty;
      if (dx * dx + dy * dy < 0.0065 * 0.0065) {
        const vz = map.pos[vi * 3 + 2];
        if (vz > maxZ) maxZ = vz;
      }
    }
    return { anchor: best, maxZ: Number.isFinite(maxZ) ? maxZ : map.pos[best * 3 + 2] };
  };

  const pos: number[] = [];
  const uv: number[] = [];
  const tris: number[] = [];
  const src: number[] = [];
  const segsU = 16;

  // Feminine brows sit gently arched & ~2mm higher; masculine brows sit straighter & closer to the orbital rim
  const femArch = Math.max(0, Math.min(1, 1 - sex));
  const baseLift = 0.0155 + femArch * 0.0024;
  const archAmp = 0.0032 + femArch * 0.0026;

  for (const eye of measuredEyes) {
    const sgn = eye.sgn;
    const eyeAbsX = Math.abs(eye.x);
    // True anatomical golden-ratio horizontal span directly over the eye:
    //   • Inner brow head aligns directly above the inner canthus (~11.5–13 mm from midline = ~23–26 mm glabella gap, never wide-set!)
    //   • Outer tail tapers naturally ~4–5 mm past the lateral eye corner
    const innerAbsX = Math.max(0.0105, Math.min(eyeAbsX * 0.44, eyeAbsX - 0.0165));
    const outerAbsX = Math.min(map.head.earX * 0.80, eyeAbsX + 0.0205 * Math.max(0.84, Math.min(1.14, style.width)));

    // 3 vertical rows (bottom, convex brow-crest center, top) across two staggered micro-strand depth layers
    // seated cleanly proud (+3.0 mm / +4.4 mm) over the convex brow-ridge envelope!
    for (const [layerOff, vScale] of [[0.0030, 1.0], [0.0044, 0.86]] as const) {
      const base = pos.length / 3;
      for (let iu = 0; iu <= segsU; iu++) {
        const u = iu / segsU; // 0 = inner head above tear duct -> 1 = outer tail above lateral corner
        const absX = innerAbsX + (outerAbsX - innerAbsX) * u;
        const px = sgn * absX;
        const archShape = Math.sin(Math.pow(u, 0.82) * Math.PI);
        const tailDrop = Math.max(0, u - 0.65) * 0.0042;
        const archY = eye.y + baseLift + archAmp * archShape - tailDrop;
        const halfH = style.thick * (1.02 - 0.44 * Math.pow(u, 1.35)) * vScale;

        for (const [rowY, vUv] of [[archY - halfH, 0], [archY, 0.5], [archY + halfH, 1]] as const) {
          const { anchor, maxZ } = sampleBrowSurface(px, rowY);
          const nx0 = N0 ? N0.getX(anchor) : 0;
          const ny0 = N0 ? N0.getY(anchor) : 0;
          const nz0 = N0 ? N0.getZ(anchor) : 1;
          const nl = Math.hypot(nx0, ny0, nz0) || 1;
          const nx = nx0 / nl, ny = ny0 / nl, nz = nz0 / nl;
          const dx = px - map.pos[anchor * 3];
          const dy = rowY - map.pos[anchor * 3 + 1];
          const dzPlane = Math.abs(nz) > 0.30 ? Math.max(-0.003, Math.min(0.004, -(dx * nx + dy * ny) / nz)) : 0;
          const surfZ = Math.max(map.pos[anchor * 3 + 2] + dzPlane, maxZ);
          const rx = P0.getX(anchor) + dx + nx * layerOff;
          const ry = P0.getY(anchor) + dy + ny * layerOff;
          const rz = P0.getZ(anchor) + (surfZ - map.pos[anchor * 3 + 2]) + nz * layerOff;
          pos.push(rx, ry, rz);
          uv.push(u, vUv);
          src.push(anchor);
        }
      }
      for (let iu = 0; iu < segsU; iu++) {
        const a = base + iu * 3;
        const b = a + 3;
        // Lower strip (v = 0..0.5) + Upper strip (v = 0.5..1.0)
        tris.push(a, b, a + 1, a + 1, b, b + 1);
        tris.push(a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
      }
    }
  }

  if (!tris.length) return grp;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(tris);
  geo.computeVertexNormals();

  const baseCol = new THREE.Color(color || '#2a1d16').multiplyScalar(0.90);
  const mat = new THREE.MeshPhysicalMaterial({
    color: baseCol,
    map: anatomicalBrowTexture(),
    transparent: true,
    opacity: style.opacity ?? 0.98,
    depthWrite: false,
    alphaTest: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
    roughness: 0.52,
    sheen: 0.24,
    sheenColor: baseCol.clone().offsetHSL(0.01, 0.05, 0.14),
    side: THREE.DoubleSide,
  });

  grp.add(bindBrowCardsToBody(body, geo, src, mat, 'brow:cards', 2));
  return grp;
}
