/**
 * shoes.ts — shoes lofted from the body's own foot: cross-sections from heel to toe sized to the foot (smoothed into a
 * toe box), a separate sole slab, a collar at the right height for sneakers, loafers and pumps, and a shaft up the shin
 * for boots. Skinned to foot, toes and shin so they flex with the walk.
 */
import * as THREE from 'three';
import { REGION, type BodyMap } from './bodyMap';
import type { GarmentTemplate } from './garments';
import { fabricMaterial, type FabricSpec } from './fabrics';

interface Built { pos: number[]; idx: number[]; skin: Array<[number, number, number, number]> }

function ringStrip(b: Built, rings: number[][], closed = true) {
  for (let r = 0; r < rings.length - 1; r++) {
    const A = rings[r], B = rings[r + 1], n = A.length;
    for (let k = 0; k < (closed ? n : n - 1); k++) {
      const a = A[k], a2 = A[(k + 1) % n], c = B[k], c2 = B[(k + 1) % n];
      b.idx.push(a, c, a2, a2, c, c2);
    }
  }
}
function cap(b: Built, ring: number[], centre: [number, number, number], skin: [number, number, number, number], flip: boolean) {
  const c = b.pos.length / 3;
  b.pos.push(...centre); b.skin.push(skin);
  for (let k = 0; k < ring.length; k++) { const a = ring[k], a2 = ring[(k + 1) % ring.length]; if (flip) b.idx.push(c, a2, a); else b.idx.push(c, a, a2); }
}

export function buildShoes(map: BodyMap, t: GarmentTemplate, fabric: FabricSpec): THREE.Group {
  const grp = new THREE.Group(); grp.name = `garment:${t.id}`;
  const off = t.offset, soleT = t.sole ?? 0.018;
  const upperMat = fabricMaterial(fabric);
  const soleMat = new THREE.MeshPhysicalMaterial({ color: t.soleColor ?? '#1c1a18', roughness: 0.75 });
  for (const side of ['left', 'right'] as const) {
    const sx = side === 'left' ? 1 : -1;
    const footB = map.boneIndex(`${side}Foot`), toesB = map.boneIndex(`${side}Toes`), shinB = map.boneIndex(`${side}LowerLeg`);
    const ankle = map.joints[`${side}Foot`], toesJ = map.joints[`${side}Toes`];
    // the foot's vertices
    const vs: number[] = [];
    for (let i = 0; i < map.count; i++) {
      const r = map.region[i];
      if ((r === REGION.foot || (r === REGION.nails && map.legT[i] > 0.9)) && Math.sign(map.pos[i * 3]) === sx) vs.push(i);
    }
    if (!vs.length) continue;
    let zmin = Infinity, zmax = -Infinity, soleY = Infinity;
    for (const i of vs) { zmin = Math.min(zmin, map.pos[i * 3 + 2]); zmax = Math.max(zmax, map.pos[i * 3 + 2]); soleY = Math.min(soleY, map.pos[i * 3 + 1]); }
    const K = 18, z0 = zmin - 0.006, z1 = zmax + (t.id === 'heel' ? 0.02 : 0.014);
    const lowCut = t.id === 'loafer' || t.id === 'heel' || t.id === 'sandal';
    const collarY = ankle.y + (lowCut ? -0.035 : t.cut.shaft !== undefined ? 0 : -0.012);
    // per section: centre x, half width, top height (from the foot, then smoothed into a toe box)
    const cx: number[] = [], hw: number[] = [], top: number[] = [];
    for (let k = 0; k < K; k++) {
      const z = z0 + (z1 - z0) * (k / (K - 1));
      let mnx = Infinity, mxx = -Infinity, mxy = -Infinity;
      for (const i of vs) if (Math.abs(map.pos[i * 3 + 2] - z) < (z1 - z0) / K) { const x = map.pos[i * 3], y = map.pos[i * 3 + 1]; mnx = Math.min(mnx, x); mxx = Math.max(mxx, x); mxy = Math.max(mxy, y); }
      if (!Number.isFinite(mnx)) { cx.push(cx[k - 1] ?? ankle.x); hw.push((hw[k - 1] ?? 0.04) * 0.85); top.push(top[k - 1] ?? soleY + 0.04); continue; }
      cx.push((mnx + mxx) / 2); hw.push((mxx - mnx) / 2 + off); top.push(mxy + off);
    }
    for (let pass = 0; pass < 4; pass++) for (const arr of [cx, hw, top]) for (let k = 1; k < K - 1; k++) arr[k] = (arr[k - 1] + arr[k] * 2 + arr[k + 1]) / 4;
    for (let k = 0; k < K; k++) {
      const u = k / (K - 1);
      top[k] = Math.min(top[k], u < 0.5 ? collarY : top[k]);                     // the collar around the heel and ankle
      if (u > 0.72) { const e = (u - 0.72) / 0.28; hw[k] *= Math.sqrt(1 - e * e * 0.7); top[k] -= e * e * 0.02; }  // a round toe box
      if (u < 0.08) hw[k] *= 0.85 + u * 1.8;                                       // round the heel
    }
    const b: Built = { pos: [], idx: [], skin: [] };
    const M = 22;
    const skinAt = (y: number, z: number): [number, number, number, number] => {
      const toe = Math.min(1, Math.max(0, (z - (toesJ?.z ?? z1) + 0.01) / 0.04)) * 0.7;
      return [footB, toesB >= 0 ? toesB : footB, 1 - toe, toe];
    };
    const rings: number[][] = [];
    const heelLift = t.id === 'heel' ? 0.06 : 0;
    for (let k = 0; k < K; k++) {
      const z = z0 + (z1 - z0) * (k / (K - 1)), u = k / (K - 1);
      const lift = heelLift * Math.max(0, 1 - u / 0.65);
      const ring: number[] = [];
      for (let q = 0; q < M; q++) {
        const a = (q / M) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
        const x = cx[k] + Math.sign(c) * Math.pow(Math.abs(c), 0.55) * hw[k];
        const y = sn >= 0 ? soleY + lift + (top[k] - soleY - lift) * Math.pow(sn, 0.6) : soleY + lift + 0.004 * sn;
        ring.push(b.pos.length / 3); b.pos.push(x, y, z); b.skin.push(skinAt(y, z));
      }
      rings.push(ring);
    }
    ringStrip(b, rings);
    cap(b, rings[0], [cx[0], (soleY + top[0]) / 2, z0 - 0.002], skinAt(soleY, z0), true);
    cap(b, rings[K - 1], [cx[K - 1], soleY + (top[K - 1] - soleY) * 0.45, z1 + 0.006], skinAt(soleY, z1), false);
    // boots: a shaft up the shin
    if (t.cut.shaft !== undefined) {
      const hip = map.joints[`${side}UpperLeg`], shaftY = ankle.y + (hip.y - ankle.y) * (1 - t.cut.shaft) * 0.85 + 0.04, under = t.shaftUnder;
      const shaftRings: number[][] = [];
      const S = 8;
      for (let k = 0; k <= S; k++) {
        const y = collarY - 0.03 + ((under ? Math.min(shaftY, ankle.y + 0.045) : shaftY) - collarY + 0.03) * (k / S);
        const tL = (y - ankle.y) / (map.joints[`${side}LowerLeg`].y - ankle.y);
        const c = ankle.clone().lerp(map.joints[`${side}LowerLeg`], Math.max(0, tL));
        // (only the ankle's own ring of skin: at the collar the foot's top runs out to the toes, and measuring it made
        //  the lowest shaft ring a 36 cm ellipse, a spike behind the heel — Sayo's tabi in profile)
        let rx = 0.045, rz = 0.05;
        { let mx = 0, mz = 0, n = 0; for (let i = 0; i < map.count; i++) if ((map.region[i] === REGION.shin || map.region[i] === REGION.foot) && Math.sign(map.pos[i * 3]) === sx && Math.abs(map.pos[i * 3 + 1] - y) < 0.012 && Math.abs(map.pos[i * 3 + 2] - c.z) < 0.075) { mx = Math.max(mx, Math.abs(map.pos[i * 3] - c.x)); mz = Math.max(mz, Math.abs(map.pos[i * 3 + 2] - c.z)); n++; } if (n) { rx = mx; rz = mz; } }
        const ring: number[] = [];
        for (let q = 0; q < M; q++) {
          const a = (q / M) * Math.PI * 2;
          ring.push(b.pos.length / 3);
          b.pos.push(c.x + Math.cos(a) * (rx + (under ? 0.001 : off + 0.004)), y, c.z + Math.sin(a) * (rz + (under ? 0.001 : off + 0.006)));
          const w = Math.min(1, Math.max(0, (y - ankle.y) / 0.06));
          b.skin.push([footB, shinB, 1 - w, w]);
        }
        shaftRings.push(ring);
      }
      ringStrip(b, shaftRings);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    const uv: number[] = []; for (let i = 0; i < b.pos.length / 3; i++) uv.push(b.pos[i * 3] * 6, b.pos[i * 3 + 2] * 6 + b.pos[i * 3 + 1] * 6);
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(b.idx); geo.computeVertexNormals();
    setSkin(geo, b.skin);
    grp.add(skinned(map, geo, upperMat, `shoe:${side}`));
    // the sole: a slab under the outline
    const sp: number[] = [], si: number[] = [], ss: Array<[number, number, number, number]> = [];
    const soleRings: number[][] = [[], []];
    const hwMax = Math.max(...hw);
    for (const [level, y] of [[0, soleY - soleT * 0.65], [1, soleY + 0.006]] as const) {
      for (let k = 0; k < K; k++) {
        const z = z0 + (z1 - z0) * (k / (K - 1)), u = k / (K - 1), lift = heelLift * Math.max(0, 1 - u / 0.65);
        soleRings[level].push(sp.length / 3); sp.push(cx[k] + Math.max(hw[k], hwMax * 0.45) * 1.04, y + (level ? lift : 0), Math.min(z, z1 - 0.004)); ss.push(skinAt(y, z));
      }
      for (let k = K - 1; k >= 0; k--) {
        const z = z0 + (z1 - z0) * (k / (K - 1)), u = k / (K - 1), lift = heelLift * Math.max(0, 1 - u / 0.65);
        soleRings[level].push(sp.length / 3); sp.push(cx[k] - Math.max(hw[k], hwMax * 0.45) * 1.04, y + (level ? lift : 0), Math.min(z, z1 - 0.004)); ss.push(skinAt(y, z));
      }
    }
    const sb: Built = { pos: sp, idx: si, skin: ss };
    ringStrip(sb, soleRings);
    const n2 = soleRings[0].length;
    for (let k = 1; k < n2 / 2; k++) { const a = soleRings[0][k - 1], c = soleRings[0][k], a2 = soleRings[0][n2 - k], c2 = soleRings[0][n2 - k - 1]; si.push(a, a2, c, c, a2, c2); }
    if (heelLift) {   // a heel block under the back of a pump
      const hz = z0 + 0.02, hx = cx[1];
      const base = sp.length / 3;
      for (const [dx, dz] of [[-0.012, -0.012], [0.012, -0.012], [0.012, 0.012], [-0.012, 0.012]]) { sp.push(hx + dx, soleY - soleT * 0.6, hz + dz); ss.push([footB, footB, 1, 0]); sp.push(hx + dx * 1.4, soleY + heelLift, hz + dz * 1.6); ss.push([footB, footB, 1, 0]); }
      for (let q = 0; q < 4; q++) { const a = base + q * 2, b2 = base + ((q + 1) % 4) * 2; si.push(a, b2, a + 1, a + 1, b2, b2 + 1); }
    }
    const sgeo = new THREE.BufferGeometry();
    sgeo.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    sgeo.setIndex(si); sgeo.computeVertexNormals();
    setSkin(sgeo, ss);
    grp.add(skinned(map, sgeo, soleMat, `sole:${side}`));
  }
  return grp;
}

function setSkin(geo: THREE.BufferGeometry, skin: Array<[number, number, number, number]>) {
  const n = skin.length, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  skin.forEach(([a, b, wa, wb], i) => { si[i * 4] = Math.max(0, a); si[i * 4 + 1] = Math.max(0, b); sw[i * 4] = wa; sw[i * 4 + 1] = wb; });
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
}
function skinned(map: BodyMap, geo: THREE.BufferGeometry, mat: THREE.Material, name: string): THREE.SkinnedMesh {
  const m = new THREE.SkinnedMesh(geo, mat);
  m.name = name; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
  m.bind(map.body.skeleton, map.body.bindMatrix);
  return m;
}
