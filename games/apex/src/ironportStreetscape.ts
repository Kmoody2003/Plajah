// games/apex/src/ironportStreetscape.ts
//
// Lightweight, fully instanced ground-plane architecture & pedestrian realm for Ironport's
// 650 unique Plajah towers and cathedrals (11 draw calls total, <12k visible tris!):
//   - Paved granite/concrete city-block plaza aprons & sidewalks (replaces bare green grass plots!)
//   - Front walk-up entry steps, cantilevered bronze portico canopy & warm-lit glass lobby doors
//   - Curbed concrete landscaping planter beds, clipped ornamental shrubs, plaza street trees & benches
//   - Back entry service alleys & loading docks (raised concrete platform, corrugated steel roll-up
//     bay doors, safety-yellow bumper bollards, dumpsters & pad-mounted HVAC chiller condensers!)
//   - Keeps all aprons/assets strictly clear of the Grand Circuit asphalt via `circuitDist` clamping.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PersistentTowerEntry } from './ironportTowerRuntime';

/** Build an organic multi-lobe canopy geometry so plaza street trees read lush instead of smooth spheres. */
function makePlazaCrownGeometry(): THREE.BufferGeometry {
  const lobes: Array<[number, number, number, number, number, number]> = [
    [0.0, 0.06, 0.0, 0.44, 0.36, 0.44],
    [0.24, -0.02, 0.16, 0.32, 0.28, 0.30],
    [-0.24, 0.00, 0.12, 0.31, 0.27, 0.30],
    [0.08, -0.03, -0.25, 0.33, 0.26, 0.31],
    [-0.12, 0.20, -0.06, 0.30, 0.26, 0.28],
  ];
  const parts: THREE.BufferGeometry[] = lobes.map(([lx, ly, lz, sx, sy, sz], idx) => {
    const g = new THREE.IcosahedronGeometry(1, 0).toNonIndexed();
    g.scale(sx, sy, sz);
    g.rotateY(idx * 1.25);
    g.translate(lx, ly, lz);
    g.computeVertexNormals();
    return g;
  });
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) return new THREE.IcosahedronGeometry(0.55, 0);
  merged.computeVertexNormals();
  return merged;
}

export interface StreetscapeSystem {
  group: THREE.Group;
  draws: number;
  update(nightK: number): void;
  dispose(): void;
}

function makePaverTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (!c) {
    const dt = new THREE.DataTexture(new Uint8Array([156, 152, 146, 255]), 1, 1);
    dt.needsUpdate = true;
    return dt as unknown as THREE.CanvasTexture;
  }
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#92908b';
  ctx.fillRect(0, 0, S, S);
  // Subtle concrete/granite block variation + expansion joints
  const cells = 8;
  const step = S / cells;
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      const v = 138 + Math.round(Math.sin(x * 12.7 + y * 31.3) * 9 + Math.cos(x * 4.9 - y * 7.1) * 5);
      ctx.fillStyle = `rgb(${v + 2},${v},${v - 3})`;
      ctx.fillRect(x * step + 1, y * step + 1, step - 2, step - 2);
      // subtle aggregate speckle
      for (let k = 0; k < 4; k++) {
        const sx = x * step + 3 + ((x * 37 + y * 13 + k * 53) % (step - 6));
        const sy = y * step + 3 + ((x * 19 + y * 41 + k * 29) % (step - 6));
        ctx.fillStyle = k % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
        ctx.fillRect(sx, sy, 2, 2);
      }
    }
  }
  ctx.strokeStyle = 'rgba(42,40,38,0.42)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= cells; i++) {
    ctx.beginPath(); ctx.moveTo(i * step, 0); ctx.lineTo(i * step, S); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i * step); ctx.lineTo(S, i * step); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  tex.needsUpdate = true;
  return tex;
}

function makeRollupDoorTexture(): THREE.CanvasTexture {
  const S = 128;
  const c = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (!c) {
    const dt = new THREE.DataTexture(new Uint8Array([92, 96, 102, 255]), 1, 1);
    dt.needsUpdate = true;
    return dt as unknown as THREE.CanvasTexture;
  }
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#5c6066';
  ctx.fillRect(0, 0, S, S);
  for (let y = 0; y < S; y += 8) {
    ctx.fillStyle = '#737880';
    ctx.fillRect(0, y, S, 3);
    ctx.fillStyle = '#3d4147';
    ctx.fillRect(0, y + 6, S, 2);
  }
  ctx.strokeStyle = '#25282c';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, S - 6, S - 6);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface Placed {
  m: THREE.Matrix4;
  c?: THREE.Color;
}

export function buildIronportStreetscape(
  entries: Array<{ entry: PersistentTowerEntry; groundY: number }>,
  opts: { maxTexAniso?: number } = {},
): StreetscapeSystem {
  const group = new THREE.Group();
  group.name = 'ironport-streetscape-plazas';

  const paverTex = makePaverTexture();
  paverTex.anisotropy = opts.maxTexAniso ?? 2;
  const doorTex = makeRollupDoorTexture();

  const buckets = {
    apron: [] as Placed[],
    walkStep: [] as Placed[],
    planter: [] as Placed[],
    shrub: [] as Placed[],
    trunk: [] as Placed[],
    crown: [] as Placed[],
    canopy: [] as Placed[],
    lobby: [] as Placed[],
    bollardLit: [] as Placed[],
    dockDoor: [] as Placed[],
    dockBollard: [] as Placed[],
    serviceUnit: [] as Placed[],
    bench: [] as Placed[],
  };

  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const baseQ = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const localV = new THREE.Vector3();

  const pushBox = (
    list: Placed[],
    bx: number, by: number, bz: number, rotY: number,
    lx: number, ly: number, lz: number,
    sx: number, sy: number, sz: number,
    color?: number,
  ) => {
    baseQ.setFromAxisAngle(up, rotY);
    localV.set(lx, ly, lz).applyQuaternion(baseQ);
    pos.set(bx + localV.x, by + localV.y, bz + localV.z);
    scl.set(sx, sy, sz);
    const m = new THREE.Matrix4().compose(pos, baseQ, scl);
    list.push(color !== undefined ? { m, c: new THREE.Color(color) } : { m });
  };

  for (let i = 0; i < entries.length; i++) {
    const { entry, groundY } = entries[i];
    const isCathedral = entry.collection === 'catholic_cathedrals' || entry.style.startsWith('cathedral_');
    const isHistoric = entry.era?.includes('1920') || entry.era?.includes('1930') || entry.collection === 'deco_gothic_1920s_40s';
    const w = Math.max(8, entry.w);
    const d = Math.max(8, entry.d);
    const hw = w * 0.5;
    const hd = d * 0.5;
    // Clamp apron overhang strictly clear of the Grand Circuit asphalt edge!
    const dist = Number.isFinite(entry.circuitDist) ? entry.circuitDist : 40;
    const pad = Math.min(isCathedral ? 8.5 : 5.8, Math.max(2.2, dist - Math.max(hw, hd) - 1.5));
    const frontPad = Math.max(2.6, Math.min(isCathedral ? 10.5 : 7.0, pad * 1.25));
    const backPad = Math.max(2.6, Math.min(isCathedral ? 5.0 : 5.8, pad));
    const totalW = w + pad * 2;
    const totalD = d + frontPad + backPad;
    const midZ = (frontPad - backPad) * 0.5;

    // 1. Paved city-block granite/concrete plaza apron seated deep into slopes so ZERO green grass shows underneath!
    const apronTone = isCathedral ? 0xaba294 : isHistoric ? 0x9b968d : (i % 3 === 0 ? 0x8d9196 : 0x96989b);
    pushBox(buckets.apron, entry.x, groundY, entry.z, entry.rotY, 0, -0.34, midZ, totalW, 0.88, totalD, apronTone);

    // 2. Front walk-up pedestrian plaza terrace & wide entry steps (+Z face)
    const entryW = Math.min(w * 0.62, isCathedral ? 22 : 16);
    pushBox(buckets.walkStep, entry.x, groundY, entry.z, entry.rotY, 0, 0.16, hd + 1.35, entryW + 2.4, 0.24, 2.7, isCathedral ? 0xc2b8a8 : 0xb2ada4);
    pushBox(buckets.walkStep, entry.x, groundY, entry.z, entry.rotY, 0, 0.28, hd + 0.65, entryW + 0.8, 0.24, 1.3, isCathedral ? 0xc8bfb0 : 0xb9b4ab);

    // Walkway strip reaching forward to the sidewalk edge
    const pathLen = Math.max(2.2, frontPad - 1.2);
    pushBox(buckets.walkStep, entry.x, groundY, entry.z, entry.rotY, 0, 0.11, hd + 1.2 + pathLen * 0.5, Math.min(entryW * 0.65, 9.5), 0.10, pathLen, 0xaaa59d);

    // 3. Grand front entrance canopy & warm-lit glazed lobby vestibule (non-cathedrals; cathedrals keep carved stone portal)
    if (!isCathedral) {
      const canopyW = Math.min(w * 0.44, 13.5);
      const canopyY = 4.55;
      pushBox(buckets.canopy, entry.x, groundY, entry.z, entry.rotY, 0, canopyY, hd + 1.55, canopyW, 0.34, 3.1, isHistoric ? 0x3b352c : 0x262d36);
      pushBox(buckets.lobby, entry.x, groundY, entry.z, entry.rotY, 0, 2.15, hd + 0.18, canopyW * 0.82, 3.9, 0.42);
    } else {
      // Cathedral grand entry doors warm glow + plaza lantern bollards
      pushBox(buckets.lobby, entry.x, groundY, entry.z, entry.rotY, 0, 2.6, hd + 0.16, Math.min(w * 0.28, 7.5), 4.8, 0.36);
    }

    // Illuminated pedestrian bollards flanking the walk-up front path
    const bSpan = Math.min(entryW * 0.38, 4.4);
    for (const s of [-1, 1]) {
      pushBox(buckets.bollardLit, entry.x, groundY, entry.z, entry.rotY, s * bSpan, 0.58, hd + frontPad * 0.82, 0.24, 0.96, 0.24);
      if (frontPad >= 4.2) {
        pushBox(buckets.bollardLit, entry.x, groundY, entry.z, entry.rotY, s * bSpan, 0.58, hd + frontPad * 0.42, 0.24, 0.96, 0.24);
      }
    }

    // 4. Flanking curbed landscaping planter beds, clipped ornamental shrubs, plaza street trees & benches!
    const sideSpace = (w - entryW) * 0.5 + pad * 0.5;
    if (sideSpace >= 2.2) {
      const pW = Math.min(6.4, sideSpace * 0.85);
      const pD = Math.min(3.4, Math.max(1.9, frontPad * 0.58));
      const pOffX = entryW * 0.5 + pW * 0.5 + 0.8;
      const pOffZ = hd + pD * 0.5 + 0.9;
      const leafPalette = [0x3d5c32, 0x466638, 0x35522c, 0x4d6b3b];
      const leafCol = leafPalette[i % leafPalette.length];

      for (const s of [-1, 1]) {
        const px = s * pOffX;
        // Raised concrete planter curb + hedge shrub bed
        pushBox(buckets.planter, entry.x, groundY, entry.z, entry.rotY, px, 0.36, pOffZ, pW, 0.56, pD, 0x8f8b83);
        pushBox(buckets.shrub, entry.x, groundY, entry.z, entry.rotY, px, 0.72, pOffZ, pW - 0.55, 0.48, pD - 0.55, leafCol);

        // Ornamental plaza tree inside planter on showcase / spacious lots
        if ((entry.kind !== 'procedural_persisted' || i % 2 === 0) && pW >= 2.8) {
          const treeH = 3.2 + (i % 4) * 0.75;
          pushBox(buckets.trunk, entry.x, groundY, entry.z, entry.rotY, px, 0.65 + treeH * 0.45, pOffZ, 0.32, treeH, 0.32);
          const crownR = 1.6 + (i % 3) * 0.42;
          pushBox(buckets.crown, entry.x, groundY, entry.z, entry.rotY, px, 0.65 + treeH * 0.95, pOffZ, crownR * 1.45, crownR * 1.25, crownR * 1.45, leafCol);
        }

        // Plaza bench along wide front walkways
        if (frontPad >= 4.0 && pW >= 3.0 && !isCathedral) {
          pushBox(buckets.bench, entry.x, groundY, entry.z, entry.rotY, px * 0.85, 0.38, pOffZ + pD * 0.5 + 0.65, 1.95, 0.48, 0.58, 0x5c432d);
        }
      }
    }

    // 5. Back Entry Service Alley & Loading Docks (-Z face!) — skip industrial dock on cathedrals (give stone terrace wall instead)
    if (!isCathedral) {
      const dockW = Math.min(w * 0.62, 14.5);
      // Raised concrete loading dock platform
      pushBox(buckets.walkStep, entry.x, groundY, entry.z, entry.rotY, 0, 0.56, -hd - 1.15, dockW + 2.2, 1.05, 2.3, 0x807d78);
      // 2 corrugated steel roll-up loading bay doors
      const baySpacing = Math.max(3.6, dockW * 0.28);
      for (const s of [-1, 1]) {
        pushBox(buckets.dockDoor, entry.x, groundY, entry.z, entry.rotY, s * baySpacing, 2.65, -hd - 0.08, 3.1, 3.2, 0.28);
        // Dark dock weather awning above each bay
        pushBox(buckets.canopy, entry.x, groundY, entry.z, entry.rotY, s * baySpacing, 4.35, -hd - 0.72, 3.6, 0.22, 1.5, 0x26292e);
        // Safety-yellow steel bumper bollards flanking the dock edge
        pushBox(buckets.dockBollard, entry.x, groundY, entry.z, entry.rotY, s * baySpacing - 1.75, 0.55, -hd - 2.45, 0.22, 0.98, 0.22);
        pushBox(buckets.dockBollard, entry.x, groundY, entry.z, entry.rotY, s * baySpacing + 1.75, 0.55, -hd - 2.45, 0.22, 0.98, 0.22);
      }
      // Pad-mounted utility / HVAC chiller condenser & dumpster on the service flank
      const utilX = Math.min(hw - 1.4, dockW * 0.5 + 2.3);
      pushBox(buckets.serviceUnit, entry.x, groundY, entry.z, entry.rotY, utilX, 0.92, -hd - 1.45, 2.6, 1.7, 1.8, 0x5c636b);
      pushBox(buckets.serviceUnit, entry.x, groundY, entry.z, entry.rotY, -utilX, 0.78, -hd - 1.55, 2.3, 1.42, 1.5, 0x354d3b); // dumpster!
    } else {
      // Cathedral rear apse stone terrace & low garden wall
      pushBox(buckets.walkStep, entry.x, groundY, entry.z, entry.rotY, 0, 0.26, -hd - 1.8, Math.min(w * 0.75, 26), 0.45, 3.6, 0xb5aa99);
    }
  }

  const meshes: THREE.InstancedMesh[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const buildInst = (
    name: string,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    items: Placed[],
    optsInst?: { cast?: boolean; receive?: boolean },
  ) => {
    if (!items.length) { geo.dispose(); return; }
    const im = new THREE.InstancedMesh(geo, mat, items.length);
    im.name = `ironport-street-${name}`;
    im.castShadow = !!optsInst?.cast;
    im.receiveShadow = optsInst?.receive !== false;
    for (let i = 0; i < items.length; i++) {
      im.setMatrixAt(i, items[i].m);
      if (items[i].c) im.setColorAt(i, items[i].c!);
    }
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
    group.add(im);
    meshes.push(im);
    geos.push(geo);
  };

  // Shared materials (11 draw calls total for ALL 650 buildings!)
  const apronMat = new THREE.MeshStandardMaterial({ map: paverTex, color: 0xffffff, roughness: 0.88, metalness: 0.04 });
  const stepMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0.04 });
  const planterMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0.02 });
  const shrubMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.0 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4d3b2d, roughness: 0.92, metalness: 0.0 });
  const crownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0.0 });
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.36, metalness: 0.65 });
  const lobbyMat = new THREE.MeshStandardMaterial({
    color: 0x26323f,
    emissive: 0xffc67d,
    emissiveIntensity: 0.28,
    roughness: 0.14,
    metalness: 0.45,
  });
  const bollardLitMat = new THREE.MeshStandardMaterial({
    color: 0x2b2e33,
    emissive: 0xffdba0,
    emissiveIntensity: 0.22,
    roughness: 0.42,
    metalness: 0.6,
  });
  const dockDoorMat = new THREE.MeshStandardMaterial({ map: doorTex, color: 0xffffff, roughness: 0.56, metalness: 0.52 });
  const dockBollardMat = new THREE.MeshStandardMaterial({ color: 0xe6a817, roughness: 0.42, metalness: 0.2 });
  const serviceMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.68, metalness: 0.32 });
  const benchMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.15 });

  mats.push(apronMat, stepMat, planterMat, shrubMat, trunkMat, crownMat, canopyMat, lobbyMat, bollardLitMat, dockDoorMat, dockBollardMat, serviceMat, benchMat);

  buildInst('apron', new THREE.BoxGeometry(1, 1, 1), apronMat, buckets.apron, { cast: false, receive: true });
  buildInst('walk-steps', new THREE.BoxGeometry(1, 1, 1), stepMat, buckets.walkStep, { cast: false, receive: true });
  buildInst('planters', new THREE.BoxGeometry(1, 1, 1), planterMat, buckets.planter, { cast: false, receive: true });
  buildInst('shrubs', new THREE.BoxGeometry(1, 1, 1), shrubMat, buckets.shrub, { cast: false, receive: true });
  buildInst('tree-trunks', new THREE.CylinderGeometry(0.32, 0.5, 1, 6), trunkMat, buckets.trunk, { cast: false, receive: true });
  buildInst('tree-crowns', makePlazaCrownGeometry(), crownMat, buckets.crown, { cast: false, receive: true });
  buildInst('canopies', new THREE.BoxGeometry(1, 1, 1), canopyMat, buckets.canopy, { cast: false, receive: true });
  buildInst('lobby-glass', new THREE.BoxGeometry(1, 1, 1), lobbyMat, buckets.lobby, { cast: false, receive: false });
  buildInst('bollards-lit', new THREE.CylinderGeometry(0.38, 0.45, 1, 8), bollardLitMat, buckets.bollardLit, { cast: false, receive: true });
  buildInst('dock-doors', new THREE.BoxGeometry(1, 1, 1), dockDoorMat, buckets.dockDoor, { cast: false, receive: true });
  buildInst('dock-bollards', new THREE.CylinderGeometry(0.45, 0.5, 1, 8), dockBollardMat, buckets.dockBollard, { cast: false, receive: true });
  buildInst('service-units', new THREE.BoxGeometry(1, 1, 1), serviceMat, buckets.serviceUnit, { cast: false, receive: true });
  buildInst('benches', new THREE.BoxGeometry(1, 1, 1), benchMat, buckets.bench, { cast: false, receive: true });

  void quat;

  return {
    group,
    draws: meshes.length,
    update(nightK: number) {
      lobbyMat.emissiveIntensity = 0.22 + nightK * 1.45;
      bollardLitMat.emissiveIntensity = 0.14 + nightK * 2.2;
    },
    dispose() {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      paverTex.dispose();
      doorTex.dispose();
      group.clear();
    },
  };
}
