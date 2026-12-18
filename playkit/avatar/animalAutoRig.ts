/**
 * animalAutoRig.ts — Automatic Anatomical Landmark Skeleton & Smooth Skinning for Real Sculpted Quadruped GLBs.
 *
 * Takes any standing CC0 realistic quadruped 3D base mesh (Horse, Cow, Dogs, Cats, Pig, Sheep, Goat),
 * canonicalizes its orientation & real-world veterinary height (grounded strictly on y = 0, facing +Z),
 * measures all anatomical landmarks directly from the 3D vertex cloud (4 hooves/paws, leg columns,
 * belly clearance, withers/croup, ribcage cavity, neck, cranium, tail), constructs a 24-bone veterinary
 * skeleton with strict branch-isolated smooth skinning (ZERO cross-leg webbing or tearing!), preserves
 * all original PBR albedo/normal/roughness textures while injecting live cardiovascular blood perfusion,
 * and drives anatomically grounded 4-beat walk, gallop, jump, and breathing kinematics.
 */

import * as THREE from 'three';
import type { AnimalBaseSpec } from '../character/animalLibrary';

export const AUTO_QUAD_BONES = [
  'hips',
  'spine',
  'chest',
  'neck0',
  'neck1',
  'head',
  'tail0',
  'tail1',
  'shoulder_L',
  'elbow_L',
  'carpus_L',
  'foot_L',
  'shoulder_R',
  'elbow_R',
  'carpus_R',
  'foot_R',
  'hip_L',
  'stifle_L',
  'hock_L',
  'hindfoot_L',
  'hip_R',
  'stifle_R',
  'hock_R',
  'hindfoot_R',
] as const;

export type AutoQuadBoneName = (typeof AUTO_QUAD_BONES)[number];

const BONE_PARENT: Record<AutoQuadBoneName, AutoQuadBoneName | null> = {
  hips: null,
  spine: 'hips',
  chest: 'spine',
  neck0: 'chest',
  neck1: 'neck0',
  head: 'neck1',
  tail0: 'hips',
  tail1: 'tail0',
  shoulder_L: 'chest',
  elbow_L: 'shoulder_L',
  carpus_L: 'elbow_L',
  foot_L: 'carpus_L',
  shoulder_R: 'chest',
  elbow_R: 'shoulder_R',
  carpus_R: 'elbow_R',
  foot_R: 'carpus_R',
  hip_L: 'hips',
  stifle_L: 'hip_L',
  hock_L: 'stifle_L',
  hindfoot_L: 'hock_L',
  hip_R: 'hips',
  stifle_R: 'hip_R',
  hock_R: 'stifle_R',
  hindfoot_R: 'hock_R',
};

const BONE_INDEX = new Map<AutoQuadBoneName, number>(
  AUTO_QUAD_BONES.map((n, i) => [n, i]),
);

export interface AutoRigLandmarks {
  height: number;
  width: number;
  length: number;
  yBelly: number;
  yWithers: number;
  yCroup: number;
  torsoH: number;
  chestHalfW: number;
  organUnit: number;
  zBackFoot: number;
  zFrontFoot: number;
  zNeckStart: number;
  zTailStart: number;
  joints: Record<AutoQuadBoneName, THREE.Vector3>;
}

export interface AutoRiggedAnimal {
  spec: AnimalBaseSpec;
  mesh: THREE.SkinnedMesh;
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  skeleton: THREE.Skeleton;
  bones: Map<AutoQuadBoneName, THREE.Bone>;
  restLocalPos: Map<AutoQuadBoneName, THREE.Vector3>;
  restFootY: number;
  landmarks: AutoRigLandmarks;
  restPositions: Float32Array;
  vertices: number;
  triangles: number;
  buildMs: number;
  uniforms: {
    uBlood: { value: number };
    uPulse: { value: number };
  };
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

function pointToSegDistSq(
  px: number, py: number, pz: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
): { distSq: number; t: number } {
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const lenSq = abx * abx + aby * aby + abz * abz;
  if (lenSq < 1e-10) {
    const dx = px - ax, dy = py - ay, dz = pz - az;
    return { distSq: dx * dx + dy * dy + dz * dz, t: 0 };
  }
  const t = clamp(((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / lenSq, 0, 1);
  const cx = ax + abx * t, cy = ay + aby * t, cz = az + abz * t;
  const dx = px - cx, dy = py - cy, dz = pz - cz;
  return { distSq: dx * dx + dy * dy + dz * dz, t };
}

/** Measure exact anatomical joints and thoracic organ cavity directly from a normalized (+Z forward, y>=0) quadruped mesh. */
export function detectQuadrupedLandmarks(pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): AutoRigLandmarks {
  const n = pos.count;
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const W = Math.max(0.05, maxX - minX);
  const H = Math.max(0.10, maxY - minY);
  const L = Math.max(0.10, maxZ - minZ);

  // 1. Find exact 4 foot clusters from bottom 9% of height
  const botMaxY = minY + H * 0.09;
  let botMinZ = Infinity, botMaxZ = -Infinity, botMinX = Infinity, botMaxX = -Infinity;
  for (let i = 0; i < n; i++) {
    if (pos.getY(i) <= botMaxY) {
      const x = pos.getX(i), z = pos.getZ(i);
      if (z < botMinZ) botMinZ = z; if (z > botMaxZ) botMaxZ = z;
      if (x < botMinX) botMinX = x; if (x > botMaxX) botMaxX = x;
    }
  }
  const zFootMid = Number.isFinite(botMinZ) ? 0.5 * (botMinZ + botMaxZ) : 0;
  const xFootMid = Number.isFinite(botMinX) ? 0.5 * (botMinX + botMaxX) : 0;

  type Acc = { x: number; y: number; z: number; c: number };
  const makeAcc = (): Acc => ({ x: 0, y: 0, z: 0, c: 0 });
  const feet = { FL: makeAcc(), FR: makeAcc(), BL: makeAcc(), BR: makeAcc() };
  for (let i = 0; i < n; i++) {
    const y = pos.getY(i);
    if (y <= botMaxY) {
      const x = pos.getX(i), z = pos.getZ(i);
      const k = `${z >= zFootMid ? 'F' : 'B'}${x >= xFootMid ? 'L' : 'R'}` as keyof typeof feet;
      feet[k].x += x; feet[k].y += y; feet[k].z += z; feet[k].c++;
    }
  }
  const footCenter = (k: keyof typeof feet, fx: number, fz: number): THREE.Vector3 => {
    const a = feet[k];
    return a.c > 0
      ? new THREE.Vector3(a.x / a.c, minY + H * 0.03, a.z / a.c)
      : new THREE.Vector3(fx, minY + H * 0.03, fz);
  };
  const footFL = footCenter('FL', W * 0.18, L * 0.24);
  const footFR = footCenter('FR', -W * 0.18, L * 0.24);
  const footBL = footCenter('BL', W * 0.18, -L * 0.24);
  const footBR = footCenter('BR', -W * 0.18, -L * 0.24);

  const zFrontFoot = 0.5 * (footFL.z + footFR.z);
  const zBackFoot = 0.5 * (footBL.z + footBR.z);
  const legSpanZ = Math.max(L * 0.22, zFrontFoot - zBackFoot);
  const legHalfX = Math.max(W * 0.10, 0.25 * (Math.abs(footFL.x - xFootMid) + Math.abs(footFR.x - xFootMid) + Math.abs(footBL.x - xFootMid) + Math.abs(footBR.x - xFootMid)));

  // 2. Detect true mid-abdomen belly clearance strictly BETWEEN front and back legs (immune to chest ruff & hanging tail!)
  const midZLo = zBackFoot + legSpanZ * 0.22;
  const midZHi = zFrontFoot - legSpanZ * 0.22;
  const centerBandX = Math.max(W * 0.08, legHalfX * 0.55);
  let yBelly = minY + H * 0.30;
  for (let step = 14; step <= 62; step++) {
    const fY = step / 100;
    const yLo = minY + (fY - 0.015) * H;
    const yHi = minY + (fY + 0.015) * H;
    let hits = 0;
    for (let i = 0; i < n; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (y >= yLo && y <= yHi && z >= midZLo && z <= midZHi && Math.abs(x - xFootMid) <= centerBandX) {
        hits++;
      }
    }
    if (hits >= 8) {
      yBelly = minY + fY * H;
      break;
    }
  }
  yBelly = clamp(yBelly, minY + H * 0.16, minY + H * 0.52);

  // 3. Measure true dorsal spine / withers / croup height & ribcage width strictly over the trunk (excluding neck/head!)
  const torsoYsFront: number[] = [];
  const torsoYsBack: number[] = [];
  const torsoXs: number[] = [];
  const zTrunkFront = zFrontFoot - legSpanZ * 0.06;
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (y < yBelly) continue;
    if (z >= zBackFoot && z <= zTrunkFront) {
      torsoXs.push(Math.abs(x - xFootMid));
      if (z >= zFrontFoot - legSpanZ * 0.34 && Math.abs(x - xFootMid) <= W * 0.32) {
        torsoYsFront.push(y);
      }
      if (z <= zBackFoot + legSpanZ * 0.30 && Math.abs(x - xFootMid) <= W * 0.32) {
        torsoYsBack.push(y);
      }
    }
  }
  const pct = (arr: number[], p: number, fallback: number) => {
    if (arr.length < 4) return fallback;
    arr.sort((a, b) => a - b);
    return arr[Math.min(arr.length - 1, Math.floor(arr.length * p))];
  };
  const yWithers = clamp(pct(torsoYsFront, 0.94, minY + H * 0.68), yBelly + H * 0.18, minY + H * 0.88);
  const yCroup = clamp(pct(torsoYsBack, 0.94, yWithers * 0.96), yBelly + H * 0.16, minY + H * 0.86);
  const torsoH = Math.max(H * 0.18, yWithers - yBelly);
  const chestHalfW = clamp(pct(torsoXs, 0.86, W * 0.28), W * 0.15, W * 0.46);
  const organUnit = Math.max(0.032, Math.min(chestHalfW * 0.84, torsoH * 0.42, legSpanZ * 0.32));

  // 4. Trace each leg column bottom-up from real cross-section centroids
  const traceLeg = (isFront: boolean, isLeft: boolean, foot: THREE.Vector3) => {
    const sampleBand = (yFrac: number, fallbackZ: number) => {
      const yTarget = minY + yFrac * (yBelly - minY);
      const yBand = Math.max(H * 0.035, (yBelly - minY) * 0.14);
      let sx = 0, sz = 0, c = 0;
      for (let i = 0; i < n; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        if (Math.abs(y - yTarget) > yBand) continue;
        if ((z >= zFootMid) !== isFront) continue;
        if ((x >= xFootMid) !== isLeft) continue;
        // Avoid tail tips hanging behind hind legs
        if (!isFront && z < foot.z - legSpanZ * 0.34) continue;
        // Avoid low chest fur hanging in front of front legs
        if (isFront && z > foot.z + legSpanZ * 0.34) continue;
        sx += x; sz += z; c++;
      }
      return c >= 4
        ? new THREE.Vector3(sx / c, yTarget, sz / c)
        : new THREE.Vector3(foot.x, yTarget, fallbackZ);
    };
    const midJoint = sampleBand(0.48, foot.z + (isFront ? 0.0 : -legSpanZ * 0.05));
    const upperJoint = sampleBand(0.92, foot.z + (isFront ? -legSpanZ * 0.04 : legSpanZ * 0.05));
    const rootSocket = new THREE.Vector3(
      upperJoint.x * 0.82,
      yBelly + torsoH * (isFront ? 0.50 : 0.48),
      upperJoint.z * 0.88 + (isFront ? zFrontFoot * 0.12 : zBackFoot * 0.12),
    );
    return { rootSocket, upperJoint, midJoint, foot: foot.clone() };
  };

  const legFL = traceLeg(true, true, footFL);
  const legFR = traceLeg(true, false, footFR);
  const legBL = traceLeg(false, true, footBL);
  const legBR = traceLeg(false, false, footBR);

  // 5. Spine, Chest (centered inside true ribcage behind shoulder line), Neck, Head & Tail directly from mesh vertices
  const hipsPos = new THREE.Vector3(xFootMid, yBelly + torsoH * 0.54, zBackFoot + legSpanZ * 0.06);
  const chestPos = new THREE.Vector3(xFootMid, yBelly + torsoH * 0.52, zFrontFoot - legSpanZ * 0.10);
  const spinePos = new THREE.Vector3(xFootMid, yBelly + torsoH * 0.53, 0.5 * (hipsPos.z + chestPos.z));

  const zNeckStart = zFrontFoot + legSpanZ * 0.06;
  const headZCut = zFrontFoot + Math.max(0.05, (maxZ - zFrontFoot) * 0.42);
  let hx = 0, hy = 0, hz = 0, hc = 0;
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (z >= headZCut && y >= yBelly * 0.85) {
      hx += x; hy += y; hz += z; hc++;
    }
  }
  const headPos = hc >= 12
    ? new THREE.Vector3(xFootMid, hy / hc, hz / hc - (maxZ - headZCut) * 0.16)
    : new THREE.Vector3(xFootMid, yWithers + H * 0.14, maxZ - L * 0.12);
  const neck0Pos = chestPos.clone().lerp(headPos, 0.34);
  const neck1Pos = chestPos.clone().lerp(headPos, 0.70);

  const zTailStart = zBackFoot - legSpanZ * 0.15;
  let tx = 0, ty = 0, tz = 0, tc = 0;
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (z <= zTailStart && y >= yBelly * 0.30 && Math.abs(x - xFootMid) <= chestHalfW * 0.65) {
      tx += x; ty += y; tz += z; tc++;
    }
  }
  const tail0Pos = new THREE.Vector3(xFootMid, yBelly + torsoH * 0.72, Math.max(minZ + L * 0.04, zTailStart));
  const tail1Pos = tc >= 12
    ? new THREE.Vector3(tx / tc, ty / tc, tz / tc)
    : new THREE.Vector3(xFootMid, tail0Pos.y - H * 0.04, Math.max(minZ + L * 0.02, tail0Pos.z - L * 0.08));

  const joints: Record<AutoQuadBoneName, THREE.Vector3> = {
    hips: hipsPos,
    spine: spinePos,
    chest: chestPos,
    neck0: neck0Pos,
    neck1: neck1Pos,
    head: headPos,
    tail0: tail0Pos,
    tail1: tail1Pos,
    shoulder_L: legFL.rootSocket,
    elbow_L: legFL.upperJoint,
    carpus_L: legFL.midJoint,
    foot_L: legFL.foot,
    shoulder_R: legFR.rootSocket,
    elbow_R: legFR.upperJoint,
    carpus_R: legFR.midJoint,
    foot_R: legFR.foot,
    hip_L: legBL.rootSocket,
    stifle_L: legBL.upperJoint,
    hock_L: legBL.midJoint,
    hindfoot_L: legBL.foot,
    hip_R: legBR.rootSocket,
    stifle_R: legBR.upperJoint,
    hock_R: legBR.midJoint,
    hindfoot_R: legBR.foot,
  };

  return {
    height: H,
    width: W,
    length: L,
    yBelly,
    yWithers,
    yCroup,
    torsoH,
    chestHalfW,
    organUnit,
    zBackFoot,
    zFrontFoot,
    zNeckStart,
    zTailStart,
    joints,
  };
}

/**
 * Build strict branch-isolated smooth skinning attributes on a spatially welded canonical mesh
 * with topological edge Laplacian diffusion — mathematically guarantees BIT-IDENTICAL skin weights
 * across all UV-seam duplicate vertices (ZERO cracks or seam splitting under any deformation!).
 */
function computeBranchIsolatedSkinning(
  geometry: THREE.BufferGeometry,
  pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  lm: AutoRigLandmarks,
): { skinIndex: Uint16Array; skinWeight: Float32Array } {
  const n = pos.count;
  const numBones = AUTO_QUAD_BONES.length;
  const skinIndex = new Uint16Array(n * 4);
  const skinWeight = new Float32Array(n * 4);

  // 1. Spatially weld coincident UV-seam duplicate vertices into canonical 3D positions
  const weldScale = 1 / Math.max(1e-4, lm.height * 0.0004);
  const canonOf = new Uint32Array(n);
  const keyToCanon = new Map<string, number>();
  const canonPos: number[] = [];
  let m = 0;
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const key = `${Math.round(x * weldScale)},${Math.round(y * weldScale)},${Math.round(z * weldScale)}`;
    let cid = keyToCanon.get(key);
    if (cid === undefined) {
      cid = m++;
      keyToCanon.set(key, cid);
      canonPos.push(x, y, z);
    }
    canonOf[i] = cid;
  }

  let W = new Float32Array(m * numBones);

  const J = lm.joints;
  const zFootMid = 0.5 * (lm.zFrontFoot + lm.zBackFoot);
  const torsoLen = Math.max(0.08, lm.zFrontFoot - lm.zBackFoot);

  type ChainSeg = { a: AutoQuadBoneName; b: AutoQuadBoneName; pa: THREE.Vector3; pb: THREE.Vector3 };
  const makeChain = (names: AutoQuadBoneName[]): ChainSeg[] => {
    const segs: ChainSeg[] = [];
    for (let i = 0; i < names.length - 1; i++) {
      segs.push({ a: names[i], b: names[i + 1], pa: J[names[i]], pb: J[names[i + 1]] });
    }
    return segs;
  };

  const legChains = [
    { key: 'FL', isFront: true, root: 'chest' as AutoQuadBoneName, top: 'shoulder_L' as AutoQuadBoneName, segs: makeChain(['shoulder_L', 'elbow_L', 'carpus_L', 'foot_L']) },
    { key: 'FR', isFront: true, root: 'chest' as AutoQuadBoneName, top: 'shoulder_R' as AutoQuadBoneName, segs: makeChain(['shoulder_R', 'elbow_R', 'carpus_R', 'foot_R']) },
    { key: 'BL', isFront: false, root: 'hips' as AutoQuadBoneName, top: 'hip_L' as AutoQuadBoneName, segs: makeChain(['hip_L', 'stifle_L', 'hock_L', 'hindfoot_L']) },
    { key: 'BR', isFront: false, root: 'hips' as AutoQuadBoneName, top: 'hip_R' as AutoQuadBoneName, segs: makeChain(['hip_R', 'stifle_R', 'hock_R', 'hindfoot_R']) },
  ];
  const neckChain = makeChain(['chest', 'neck0', 'neck1', 'head']);
  const spineChain = makeChain(['hips', 'spine', 'chest']);
  const tailChain = makeChain(['hips', 'tail0', 'tail1']);

  const accum = new Float32Array(numBones);
  const addChainWeights = (
    vx: number, vy: number, vz: number,
    segs: ChainSeg[],
    sigmaScale: number,
    scaleWeight: number,
  ) => {
    if (scaleWeight <= 1e-5) return;
    let bestD = Infinity;
    const segD = new Float32Array(segs.length);
    const segT = new Float32Array(segs.length);
    for (let s = 0; s < segs.length; s++) {
      const g = segs[s];
      const r = pointToSegDistSq(vx, vy, vz, g.pa.x, g.pa.y, g.pa.z, g.pb.x, g.pb.y, g.pb.z);
      segD[s] = Math.sqrt(r.distSq);
      segT[s] = r.t;
      if (segD[s] < bestD) bestD = segD[s];
    }
    const sigma = Math.max(lm.height * 0.032, sigmaScale);
    const inv2Sig2 = 1 / (2 * sigma * sigma);
    let localSum = 0;
    const tmp = new Float32Array(segs.length * 2);
    for (let s = 0; s < segs.length; s++) {
      const dd = segD[s] - bestD;
      const w = Math.exp(-dd * dd * inv2Sig2);
      const t = segT[s];
      const ht = t * t * (3 - 2 * t);
      tmp[s * 2] = w * (1 - ht);
      tmp[s * 2 + 1] = w * ht;
      localSum += w;
    }
    if (localSum < 1e-8) return;
    const mul = scaleWeight / localSum;
    for (let s = 0; s < segs.length; s++) {
      accum[BONE_INDEX.get(segs[s].a)!] += tmp[s * 2] * mul;
      accum[BONE_INDEX.get(segs[s].b)!] += tmp[s * 2 + 1] * mul;
    }
  };

  const legDistAtY = (vx: number, vy: number, vz: number, segs: ChainSeg[]) => {
    let best = Infinity;
    for (let s = 0; s < segs.length; s++) {
      const g = segs[s];
      const r = pointToSegDistSq(vx, vy, vz, g.pa.x, g.pa.y, g.pa.z, g.pb.x, g.pb.y, g.pb.z);
      if (r.distSq < best) best = r.distSq;
    }
    return Math.sqrt(best);
  };

  // 2. Compute branch-isolated raw weights on each unique canonical 3D vertex
  for (let cid = 0; cid < m; cid++) {
    const vx = canonPos[cid * 3], vy = canonPos[cid * 3 + 1], vz = canonPos[cid * 3 + 2];
    accum.fill(0);

    // Strict centerline high-rump tail gate: NEVER touches lower hind-leg hocks or thighs!
    const isTailZone =
      vz < lm.zTailStart &&
      vy > lm.yBelly + lm.torsoH * 0.26 &&
      Math.abs(vx) < lm.chestHalfW * 0.42;

    const isHeadNeckZone =
      vz > lm.zNeckStart &&
      vy > lm.yBelly * 0.84;

    if (isTailZone) {
      addChainWeights(vx, vy, vz, tailChain, lm.length * 0.08, 1.0);
    } else if (isHeadNeckZone) {
      const headProj = (vz - J.neck1.z) / Math.max(0.03, J.head.z - J.neck1.z);
      if (headProj > 0.72 || vy > Math.max(lm.yWithers, J.neck1.y) + lm.height * 0.06) {
        const rigid = smoothstep(0.55, 1.05, headProj);
        addChainWeights(vx, vy, vz, neckChain, lm.height * 0.09, 1 - rigid);
        accum[BONE_INDEX.get('head')!] += rigid;
      } else {
        const neckBlend = smoothstep(lm.zNeckStart, lm.zNeckStart + torsoLen * 0.16, vz);
        addChainWeights(vx, vy, vz, neckChain, lm.height * 0.10, neckBlend);
        addChainWeights(vx, vy, vz, spineChain, lm.length * 0.14, 1 - neckBlend);
      }
    } else if (vy <= lm.yBelly + lm.torsoH * 0.46) {
      const isFront = vz >= zFootMid;
      const isLeft = vx >= 0;
      const legIdx = (isFront ? 0 : 2) + (isLeft ? 0 : 1);
      const leg = legChains[legIdx];

      const hFrac = smoothstep(lm.yBelly * 0.78, lm.yBelly + lm.torsoH * 0.44, vy);
      const dLeg = legDistAtY(vx, vy, vz, leg.segs);
      const legReach = Math.max(lm.chestHalfW * 1.02, torsoLen * 0.34);
      const radial = 1 - smoothstep(legReach * 0.40, legReach * 1.22, dLeg);
      const upperBlend = hFrac * (1 - radial * 0.38);
      const legW = clamp(1 - upperBlend, 0, 1);
      addChainWeights(vx, vy, vz, leg.segs, lm.height * 0.085, legW);
      if (1 - legW > 1e-4) {
        addChainWeights(vx, vy, vz, spineChain, torsoLen * 0.26, 1 - legW);
      }
    } else {
      addChainWeights(vx, vy, vz, spineChain, torsoLen * 0.24, 1.0);
    }

    let rawSum = 0;
    for (let b = 0; b < numBones; b++) rawSum += accum[b];
    const base = cid * numBones;
    if (rawSum < 1e-6) {
      W[base + BONE_INDEX.get('spine')!] = 1;
    } else {
      const inv = 1 / rawSum;
      for (let b = 0; b < numBones; b++) W[base + b] = accum[b] * inv;
    }
  }

  // 3. 5-iteration Welded-Topology Edge Laplacian Weight Diffusion (smooths seamlessly across EVERY UV seam!)
  const idxAttr = geometry.index;
  if (idxAttr && idxAttr.count >= 3) {
    const triCount = Math.floor(idxAttr.count / 3);
    const deg = new Uint16Array(m);
    for (let t = 0; t < triCount; t++) {
      const a = canonOf[idxAttr.getX(t * 3)];
      const b = canonOf[idxAttr.getX(t * 3 + 1)];
      const c = canonOf[idxAttr.getX(t * 3 + 2)];
      deg[a] += 2; deg[b] += 2; deg[c] += 2;
    }
    const offs = new Uint32Array(m + 1);
    for (let i = 0; i < m; i++) offs[i + 1] = offs[i] + deg[i];
    const adj = new Uint32Array(offs[m]);
    const cursor = offs.slice(0, m);
    for (let t = 0; t < triCount; t++) {
      const a = canonOf[idxAttr.getX(t * 3)];
      const b = canonOf[idxAttr.getX(t * 3 + 1)];
      const c = canonOf[idxAttr.getX(t * 3 + 2)];
      adj[cursor[a]++] = b; adj[cursor[a]++] = c;
      adj[cursor[b]++] = c; adj[cursor[b]++] = a;
      adj[cursor[c]++] = a; adj[cursor[c]++] = b;
    }
    let Wnext = new Float32Array(m * numBones);
    const alpha = 0.48;
    for (let iter = 0; iter < 5; iter++) {
      for (let cid = 0; cid < m; cid++) {
        const s0 = offs[cid], s1 = offs[cid + 1];
        const cnt = s1 - s0;
        const dst = cid * numBones;
        if (cnt === 0) {
          for (let b = 0; b < numBones; b++) Wnext[dst + b] = W[dst + b];
          continue;
        }
        const invCnt = alpha / cnt;
        const selfKeep = 1 - alpha;
        for (let b = 0; b < numBones; b++) Wnext[dst + b] = W[dst + b] * selfKeep;
        for (let e = s0; e < s1; e++) {
          const nb = adj[e] * numBones;
          for (let b = 0; b < numBones; b++) Wnext[dst + b] += W[nb + b] * invCnt;
        }
      }
      const swap = W; W = Wnext; Wnext = swap;
    }
  }

  // 4. Extract top-4 normalized bone weights ONCE per canonical vertex, then broadcast bit-identically to UV twins!
  const canonIdx = new Uint16Array(m * 4);
  const canonW = new Float32Array(m * 4);
  for (let cid = 0; cid < m; cid++) {
    const base = cid * numBones;
    const bestI = [0, 0, 0, 0];
    const bestW = [0, 0, 0, 0];
    for (let b = 0; b < numBones; b++) {
      const w = W[base + b];
      if (w <= bestW[3]) continue;
      let slot = 3;
      while (slot > 0 && w > bestW[slot - 1]) {
        bestW[slot] = bestW[slot - 1];
        bestI[slot] = bestI[slot - 1];
        slot--;
      }
      bestW[slot] = w;
      bestI[slot] = b;
    }
    let sum = bestW[0] + bestW[1] + bestW[2] + bestW[3];
    if (sum < 1e-6) {
      bestI[0] = BONE_INDEX.get('spine')!;
      bestW[0] = 1;
      sum = 1;
    }
    const o = cid * 4;
    for (let k = 0; k < 4; k++) {
      canonIdx[o + k] = bestI[k];
      canonW[o + k] = bestW[k] / sum;
    }
  }

  for (let i = 0; i < n; i++) {
    const co = canonOf[i] * 4;
    const vo = i * 4;
    skinIndex[vo] = canonIdx[co];
    skinIndex[vo + 1] = canonIdx[co + 1];
    skinIndex[vo + 2] = canonIdx[co + 2];
    skinIndex[vo + 3] = canonIdx[co + 3];
    skinWeight[vo] = canonW[co];
    skinWeight[vo + 1] = canonW[co + 1];
    skinWeight[vo + 2] = canonW[co + 2];
    skinWeight[vo + 3] = canonW[co + 3];
  }

  return { skinIndex, skinWeight };
}

/**
 * Extract the primary mesh from a loaded GLB scene, normalize it to exact veterinary metres grounded at y=0,
 * auto-rig it with a 24-bone anatomical quadruped skeleton, preserve all PBR maps, and inject live blood perfusion.
 */
export function autoRigQuadrupedGlb(gltfScene: THREE.Object3D, spec: AnimalBaseSpec): AutoRiggedAnimal {
  const t0 = performance.now();
  gltfScene.updateMatrixWorld(true);

  // Locate primary mesh inside GLB
  let srcMesh: THREE.Mesh | null = null;
  gltfScene.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!srcMesh && m.isMesh && m.geometry?.attributes?.position) {
      srcMesh = m;
    }
  });
  if (!srcMesh) throw new Error(`No mesh geometry found in animal GLB for ${spec.id}`);
  const foundMesh = srcMesh as THREE.Mesh;

  // Clone geometry and bake world matrix so orientation & transforms are clean
  const geometry = foundMesh.geometry.clone();
  geometry.applyMatrix4(foundMesh.matrixWorld);
  const posAttr = geometry.attributes.position as THREE.BufferAttribute;

  // Measure raw bounds & detect facing axis (all 12 vetted CC0 GLBs face +Z, double-check dynamically!)
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i), y = posAttr.getY(i), z = posAttr.getZ(i);
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const rawDx = maxX - minX;
  const rawDy = Math.max(0.05, maxY - minY);
  const rawDz = maxZ - minZ;

  // Rotate around Y if an external model happens to be oriented along X or -Z
  let yawFix = 0;
  if (rawDx > rawDz * 1.15) {
    // Oriented along X; inspect top-15% head peak along X
    let topX = 0, topN = 0;
    const threshY = minY + rawDy * 0.85;
    for (let i = 0; i < posAttr.count; i++) {
      if (posAttr.getY(i) >= threshY) { topX += posAttr.getX(i); topN++; }
    }
    const midX = 0.5 * (minX + maxX);
    yawFix = (topX / Math.max(1, topN)) >= midX ? -Math.PI / 2 : Math.PI / 2;
  } else {
    let topZ = 0, topN = 0;
    const threshY = minY + rawDy * 0.85;
    for (let i = 0; i < posAttr.count; i++) {
      if (posAttr.getY(i) >= threshY) { topZ += posAttr.getZ(i); topN++; }
    }
    const midZ = 0.5 * (minZ + maxZ);
    if ((topZ / Math.max(1, topN)) < midZ) yawFix = Math.PI;
  }
  if (Math.abs(yawFix) > 1e-4) {
    geometry.applyMatrix4(new THREE.Matrix4().makeRotationY(yawFix));
    minX = Infinity; maxX = -Infinity; minY = Infinity; maxY = -Infinity; minZ = Infinity; maxZ = -Infinity;
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i), y = posAttr.getY(i), z = posAttr.getZ(i);
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
  }

  // Normalize scale to exact veterinary standing height (grounded strictly at y = 0, centered X & Z)
  const spanY = Math.max(0.05, maxY - minY);
  const targetH = spec.physiology.heightMeters;
  const scale = targetH / spanY;
  const cx = 0.5 * (minX + maxX);
  const cz = 0.5 * (minZ + maxZ);
  for (let i = 0; i < posAttr.count; i++) {
    posAttr.setXYZ(
      i,
      (posAttr.getX(i) - cx) * scale,
      (posAttr.getY(i) - minY) * scale,
      (posAttr.getZ(i) - cz) * scale,
    );
  }
  posAttr.needsUpdate = true;
  if (!geometry.attributes.normal) geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  const restPositions = new Float32Array(posAttr.array as Float32Array);

  // Measure real anatomical landmarks & build branch-isolated smooth skinning with Laplacian diffusion
  const landmarks = detectQuadrupedLandmarks(posAttr);
  const { skinIndex, skinWeight } = computeBranchIsolatedSkinning(geometry, posAttr, landmarks);
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));

  // Build 24-bone skeleton hierarchy & exact world-metre boneInverses (DetachedBindMode!)
  const bones = new Map<AutoQuadBoneName, THREE.Bone>();
  const restLocalPos = new Map<AutoQuadBoneName, THREE.Vector3>();
  const boneList: THREE.Bone[] = [];
  const boneInverses: THREE.Matrix4[] = [];

  for (const name of AUTO_QUAD_BONES) {
    const b = new THREE.Bone();
    b.name = name;
    bones.set(name, b);
    boneList.push(b);
  }
  for (const name of AUTO_QUAD_BONES) {
    const b = bones.get(name)!;
    const pName = BONE_PARENT[name];
    const worldP = landmarks.joints[name];
    if (pName) {
      const parent = bones.get(pName)!;
      const parentWorld = landmarks.joints[pName];
      const local = worldP.clone().sub(parentWorld);
      b.position.copy(local);
      restLocalPos.set(name, local.clone());
      parent.add(b);
    } else {
      b.position.copy(worldP);
      restLocalPos.set(name, worldP.clone());
    }
    boneInverses.push(new THREE.Matrix4().makeTranslation(-worldP.x, -worldP.y, -worldP.z));
  }
  bones.get('hips')!.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(boneList, boneInverses);

  // Preserve original GLB PBR textures (albedo + normal + roughness/metalness) and calibrate coat/skin shading
  const rawMat = (Array.isArray(foundMesh.material) ? foundMesh.material[0] : foundMesh.material) as THREE.MeshStandardMaterial | undefined;
  const material = rawMat && (rawMat as THREE.MeshStandardMaterial).isMeshStandardMaterial
    ? rawMat.clone()
    : new THREE.MeshStandardMaterial({ color: '#8b684b', roughness: 0.78, metalness: 0.0 });

  // Natural organic coat/skin roughness calibration (no plastic shine!)
  const isBareSkin = spec.physiology.skinBloodFlush >= 0.45;
  const isWool = !!spec.features.woolFleece;
  const isHorse = spec.id === 'farm-horse';
  material.metalness = 0.0;
  material.roughness = isWool ? 0.94 : isBareSkin ? 0.62 : isHorse ? 0.68 : 0.80;
  material.envMapIntensity = isHorse ? 0.95 : 0.75;
  material.side = THREE.FrontSide;
  if (material.map) {
    material.map.colorSpace = THREE.SRGBColorSpace;
    material.map.needsUpdate = true;
  }

  // Inject non-destructive cardiovascular blood perfusion & thin-skin rim scattering shader hook
  const uniforms = {
    uBlood: { value: 0 },
    uPulse: { value: 0 },
  };
  material.customProgramCacheKey = () => `plajah-animal-glb-pbr-v1`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBlood = uniforms.uBlood;
    shader.uniforms.uPulse = uniforms.uPulse;
    shader.fragmentShader =
      'uniform float uBlood;\nuniform float uPulse;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float _perf = clamp(uBlood * (0.72 + 0.28 * uPulse), 0.0, 1.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.14, 0.88, 0.86) + vec3(0.055, 0.008, 0.006), _perf * 0.55);`,
      );
  };
  material.needsUpdate = true;

  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.name = `animal-glb:${spec.id}`;
  mesh.bindMode = THREE.DetachedBindMode;
  mesh.bind(skeleton, new THREE.Matrix4());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  const restFootY = Math.min(
    landmarks.joints.foot_L.y,
    landmarks.joints.foot_R.y,
    landmarks.joints.hindfoot_L.y,
    landmarks.joints.hindfoot_R.y,
  );
  const triangles = geometry.index ? Math.round(geometry.index.count / 3) : Math.round(posAttr.count / 3);

  return {
    spec,
    mesh,
    geometry,
    material,
    skeleton,
    bones,
    restLocalPos,
    restFootY,
    landmarks,
    restPositions,
    vertices: posAttr.count,
    triangles,
    buildMs: Math.round(performance.now() - t0),
    uniforms,
  };
}

/**
 * Drive anatomically grounded quadruped kinematics + live respiratory chest motion + head gaze tracking
 * on any auto-rigged real sculpted animal GLB.
 */
export function poseAutoRiggedAnimal(
  animal: AutoRiggedAnimal,
  t: number,
  mode: 'still' | 'walk' | 'run' | 'jump',
  arousal = 0.25,
  lungInflation = 0.5,
  lookAt?: THREE.Vector3,
  windVec?: THREE.Vector3,
): void {
  const B = animal.bones;
  const R = animal.restLocalPos;
  const H = animal.landmarks.height;
  const isHeavy = animal.spec.physiology.weightKg >= 120;
  const isSmall = animal.spec.physiology.weightKg <= 15;

  // Reset all bones to clean rest pose
  for (const name of AUTO_QUAD_BONES) {
    const b = B.get(name)!;
    b.position.copy(R.get(name)!);
    b.rotation.set(0, 0, 0);
    b.scale.set(1, 1, 1);
  }

  const hips = B.get('hips')!;
  const spine = B.get('spine')!;
  const chest = B.get('chest')!;
  const neck0 = B.get('neck0')!;
  const neck1 = B.get('neck1')!;
  const head = B.get('head')!;
  const tail0 = B.get('tail0')!;
  const tail1 = B.get('tail1')!;

  const shL = B.get('shoulder_L')!, elL = B.get('elbow_L')!, caL = B.get('carpus_L')!, ftL = B.get('foot_L')!;
  const shR = B.get('shoulder_R')!, elR = B.get('elbow_R')!, caR = B.get('carpus_R')!, ftR = B.get('foot_R')!;
  const hiL = B.get('hip_L')!, stL = B.get('stifle_L')!, hoL = B.get('hock_L')!, hfL = B.get('hindfoot_L')!;
  const hiR = B.get('hip_R')!, stR = B.get('stifle_R')!, hoR = B.get('hock_R')!, hfR = B.get('hindfoot_R')!;

  // Live respiratory ribcage expansion synced directly to veterinary physiology lungInflation (0..1)
  const breath = (lungInflation - 0.5) * 2; // -1..+1
  const ribExpand = 1 + breath * (0.012 + arousal * 0.010);
  chest.scale.set(ribExpand, 1 + breath * 0.008, 1);

  // Subtle ambient wind deflection on tail
  const windX = windVec ? clamp(windVec.x * 0.035, -0.25, 0.25) : 0;

  if (mode === 'still') {
    // Quiet living stance: all 4 hooves/paws rock-solid on y = 0, breathing thorax, curious head & gentle tail swish
    spine.rotation.x = breath * 0.008;
    neck0.rotation.x = -breath * 0.012 + Math.sin(t * 0.9) * 0.018;
    neck1.rotation.y = Math.sin(t * 0.65) * 0.055;
    head.rotation.x = Math.sin(t * 1.15) * 0.016;
    head.rotation.z = Math.sin(t * 0.52) * 0.025;

    // Gentle gaze tracking toward camera/cursor
    if (lookAt) {
      const yaw = clamp(Math.atan2(lookAt.x, Math.max(0.4, lookAt.z)) * 0.28, -0.32, 0.32);
      const pitch = clamp((lookAt.y - animal.landmarks.joints.head.y) * 0.09, -0.14, 0.14);
      neck1.rotation.y += yaw * 0.45;
      head.rotation.y += yaw * 0.55;
      head.rotation.x -= pitch * 0.5;
    }

    const tailRate = animal.spec.category === 'dog' ? 3.2 : 1.5;
    const tailAmp = animal.spec.category === 'dog' ? 0.14 + arousal * 0.18 : 0.08 + arousal * 0.08;
    tail0.rotation.y = Math.sin(t * tailRate) * tailAmp + windX;
    tail1.rotation.y = Math.sin(t * tailRate - 0.8) * tailAmp * 1.35 + windX * 1.4;
    tail0.rotation.x = Math.sin(t * tailRate * 0.5) * 0.04;
    return;
  }

  // Locomotion cadences scaled by species body size (small cats/dogs step faster than horses/cows)
  const cadence = mode === 'run'
    ? (isHeavy ? 2.15 : isSmall ? 3.25 : 2.65)
    : mode === 'jump'
      ? 1.15
      : (isHeavy ? 1.12 : isSmall ? 1.85 : 1.48);
  const ph = t * cadence * Math.PI * 2;

  if (mode === 'walk') {
    // True 4-beat lateral walk sequence: BL (0.00) -> FL (0.25) -> BR (0.50) -> FR (0.75)
    const swing = isHeavy ? 0.19 : 0.23;
    const driveFront = (sh: THREE.Bone, el: THREE.Bone, ca: THREE.Bone, ft: THREE.Bone, offset: number) => {
      const p = ph + offset * Math.PI * 2;
      const s = Math.sin(p);
      const lift = Math.max(0, Math.cos(p)); // positive during swing phase
      sh.rotation.x = -s * swing * 0.72;
      el.rotation.x = -s * swing * 0.35 + lift * swing * 0.75;
      ca.rotation.x = -lift * swing * 1.05;
      ft.rotation.x = lift * swing * 0.32;
    };
    const driveHind = (hi: THREE.Bone, st: THREE.Bone, ho: THREE.Bone, hf: THREE.Bone, offset: number) => {
      const p = ph + offset * Math.PI * 2;
      const s = Math.sin(p);
      const lift = Math.max(0, Math.cos(p));
      hi.rotation.x = -s * swing * 0.72;
      st.rotation.x = -s * swing * 0.28 - lift * swing * 0.65;
      ho.rotation.x = lift * swing * 0.90;
      hf.rotation.x = -lift * swing * 0.28;
    };

    driveHind(hiL, stL, hoL, hfL, 0.00);
    driveFront(shL, elL, caL, ftL, 0.25);
    driveHind(hiR, stR, hoR, hfR, 0.50);
    driveFront(shR, elR, caR, ftR, 0.75);

    hips.position.y += Math.abs(Math.sin(ph * 2)) * H * 0.012;
    hips.position.x += Math.sin(ph) * H * 0.010;
    hips.rotation.z = Math.sin(ph) * 0.025;
    spine.rotation.y = -Math.sin(ph) * 0.045;
    chest.rotation.y = Math.sin(ph) * 0.035;
    // Natural equine / quadruped head-nod counterbalance
    neck0.rotation.x = Math.sin(ph * 2) * (isHeavy ? 0.045 : 0.025);
    head.rotation.x = -Math.sin(ph * 2) * (isHeavy ? 0.030 : 0.018);
    tail0.rotation.y = Math.sin(ph) * 0.14 + windX;
    tail1.rotation.y = Math.sin(ph - 0.7) * 0.20 + windX * 1.3;
  } else if (mode === 'run') {
    // Athletic rotary gallop / energetic trot with spinal flexion-extension
    const swing = isHeavy ? 0.34 : 0.42;
    const phases = isHeavy ? [0.0, 0.50, 0.50, 0.0] : [0.00, 0.16, 0.48, 0.64]; // trot for heavy livestock, gallop for agile runners
    const driveFront = (sh: THREE.Bone, el: THREE.Bone, ca: THREE.Bone, ft: THREE.Bone, offset: number) => {
      const p = ph + offset * Math.PI * 2;
      const s = Math.sin(p);
      const lift = Math.max(0, Math.cos(p));
      sh.rotation.x = -s * swing;
      el.rotation.x = lift * swing * 0.95;
      ca.rotation.x = -lift * swing * 1.15;
      ft.rotation.x = lift * swing * 0.40;
    };
    const driveHind = (hi: THREE.Bone, st: THREE.Bone, ho: THREE.Bone, hf: THREE.Bone, offset: number) => {
      const p = ph + offset * Math.PI * 2;
      const s = Math.sin(p);
      const lift = Math.max(0, Math.cos(p));
      hi.rotation.x = -s * swing * 1.05;
      st.rotation.x = -lift * swing * 0.85;
      ho.rotation.x = lift * swing * 1.05;
      hf.rotation.x = -lift * swing * 0.35;
    };

    driveHind(hiL, stL, hoL, hfL, phases[0]);
    driveHind(hiR, stR, hoR, hfR, phases[1]);
    driveFront(shL, elL, caL, ftL, phases[2]);
    driveFront(shR, elR, caR, ftR, phases[3]);

    const gallopPitch = isHeavy ? 0.025 : 0.075;
    hips.position.y += Math.max(0, Math.sin(ph)) * H * (isHeavy ? 0.028 : 0.055);
    hips.rotation.x = Math.cos(ph) * gallopPitch * 0.7;
    spine.rotation.x = -Math.cos(ph) * gallopPitch;
    chest.rotation.x = -Math.cos(ph) * gallopPitch * 0.5;
    neck0.rotation.x = Math.cos(ph) * 0.06 + 0.05;
    head.rotation.x = -Math.cos(ph) * 0.05;
    tail0.rotation.x = 0.14 + Math.sin(ph) * 0.12;
    tail0.rotation.y = Math.sin(ph) * 0.16 + windX;
    tail1.rotation.y = Math.sin(ph - 0.6) * 0.24 + windX * 1.5;
  } else {
    // Athletic quadruped leap / hop
    const cyc = (ph / (Math.PI * 2)) % 1;
    const air = cyc > 0.22 && cyc < 0.78 ? Math.sin(((cyc - 0.22) / 0.56) * Math.PI) : 0;
    const crouch = cyc <= 0.22 ? Math.sin((cyc / 0.22) * Math.PI) : 0;
    hips.position.y += air * H * 0.26 - crouch * H * 0.05;
    hips.rotation.x = -air * 0.16 + crouch * 0.08;
    spine.rotation.x = air * 0.10;
    shL.rotation.x = shR.rotation.x = -air * 0.48 + crouch * 0.18;
    elL.rotation.x = elR.rotation.x = air * 0.55;
    caL.rotation.x = caR.rotation.x = -air * 0.65;
    hiL.rotation.x = hiR.rotation.x = air * 0.45 - crouch * 0.22;
    hoL.rotation.x = hoR.rotation.x = air * 0.35 + crouch * 0.20;
    neck0.rotation.x = -air * 0.10;
    tail0.rotation.x = air * 0.22;
  }

  // Auto-grounding floor clamp: ensure lowest foot bone never penetrates beneath the turntable floor (y = 0)
  hips.updateMatrixWorld(true);
  const footBones = [ftL, ftR, hfL, hfR];
  let minFootY = Infinity;
  const tmpV = new THREE.Vector3();
  for (const fb of footBones) {
    fb.getWorldPosition(tmpV);
    if (tmpV.y < minFootY) minFootY = tmpV.y;
  }
  const dropBelowFloor = animal.restFootY - minFootY;
  if (dropBelowFloor > 0) {
    hips.position.y += dropBelowFloor;
  }
}
