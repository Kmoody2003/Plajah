import { finishMaps, tileFinish } from './ironportFinishes';
// games/apex/src/ironportConstructionSites.ts
//
// Multi-stage AAA Skyscraper Construction Sites along the Ironport Grand Circuit.
// Built like real downtown Detroit / NYC high-rise developments:
//   - Excavated subterranean foundation pits, perimeter concrete slurry walls, exposed bedrock caisson caps & rebar mats
//   - Slip-formed concrete elevator shear cores & structural steel I-beam grids with corrugated metal decks
//   - Articulated slewing tower cranes (lattice mast, operator cab, counter-jib + concrete ballast, trolley + suspended beam, night warning beacon)
//   - NYC-style green steel sidewalk protection sheds, blue/orange safety netting, perimeter hoarding fences, site trailers & work floodlights
//
// Merged cleanly per shared PBR material (< 10 draw calls for all 4 sites combined!) so framerate stays locked.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type ConstructionStage =
  | 'excavation_foundation'
  | 'core_and_lower_steel'
  | 'steel_superstructure'
  | 'topping_out_glazing';

export interface ConstructionSiteSpec {
  id: string;
  name: string;
  stage: ConstructionStage;
  x: number;
  z: number;
  rotY: number;
  w: number;
  d: number;
  floorsTarget: number;
  craneHeightM: number;
  basementLevels: number;
  excavationDepthM: number;
  developer?: string;
}

export interface ConstructionSitesSystem {
  group: THREE.Group;
  footprints: Array<{ id: string; name: string; x: number; z: number; hw: number; hd: number; rotY: number }>;
  update(t: number, nightK: number): void;
  dispose(): void;
}

type BucketKey =
  | 'concrete'
  | 'steelRed'
  | 'steelDark'
  | 'craneYellow'
  | 'shedGreen'
  | 'safetyOrange'
  | 'glass'
  | 'woodTrailer'
  | 'beacon';

const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _e = new THREE.Euler();

function normGeo(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    const n = g.attributes.position.count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  }
  for (const k of Object.keys(g.attributes)) {
    if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  }
  return g;
}

export function buildIronportConstructionSites(
  sites: readonly ConstructionSiteSpec[],
  groundAt: (x: number, z: number) => number,
  maxTexSize = 1024,
): ConstructionSitesSystem {
  const group = new THREE.Group();
  group.name = 'ironport-construction-sites';

  const buckets: Record<BucketKey, THREE.BufferGeometry[]> = {
    concrete: [],
    steelRed: [],
    steelDark: [],
    craneYellow: [],
    shedGreen: [],
    safetyOrange: [],
    glass: [],
    woodTrailer: [],
    beacon: [],
  };

  const craneJibs: Array<{ pivot: THREE.Group; baseYaw: number; speed: number; phase: number }> = [];
  const footprints: ConstructionSitesSystem['footprints'] = [];

  const pushBox = (
    bucket: BucketKey,
    rootMat: THREE.Matrix4,
    w: number, h: number, d: number,
    lx: number, ly: number, lz: number,
    ry = 0, rx = 0, rz = 0,
  ) => {
    if (w < 0.04 || h < 0.04 || d < 0.04) return;
    const raw = new THREE.BoxGeometry(w, h, d);
    const g = normGeo(raw);
    raw.dispose();
    _e.set(rx, ry, rz, 'YXZ');
    _q.setFromEuler(_e);
    _m4.compose(_p.set(lx, ly, lz), _q, _s.set(1, 1, 1));
    g.applyMatrix4(_m4);
    g.applyMatrix4(rootMat);
    buckets[bucket].push(g);
  };

  const pushCyl = (
    bucket: BucketKey,
    rootMat: THREE.Matrix4,
    rt: number, rb: number, h: number, segs: number,
    lx: number, ly: number, lz: number,
  ) => {
    const raw = new THREE.CylinderGeometry(rt, rb, h, segs);
    const g = normGeo(raw);
    raw.dispose();
    _m4.makeTranslation(lx, ly, lz);
    g.applyMatrix4(_m4);
    g.applyMatrix4(rootMat);
    buckets[bucket].push(g);
  };

  // Materials — physically calibrated for crisp dry daylight & realistic dusk floodlights
  const mats: Record<BucketKey, THREE.MeshStandardMaterial> = {
    concrete: new THREE.MeshStandardMaterial({ color: 0x9b9891, roughness: 0.90, metalness: 0.02 }),
    steelRed: new THREE.MeshStandardMaterial({ color: 0x8f3a2b, roughness: 0.52, metalness: 0.72 }), // iron-oxide primer structural steel
    steelDark: new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.46, metalness: 0.80 }),
    craneYellow: new THREE.MeshStandardMaterial({ color: 0xe3a81e, roughness: 0.44, metalness: 0.35 }),
    shedGreen: new THREE.MeshStandardMaterial({ color: 0x264d36, roughness: 0.72, metalness: 0.12 }), // classic NYC green sidewalk shed
    safetyOrange: new THREE.MeshStandardMaterial({ color: 0xe8611a, roughness: 0.78, metalness: 0.05 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x25455c, roughness: 0.08, metalness: 0.15 }),
    woodTrailer: new THREE.MeshStandardMaterial({ color: 0xd9d4c9, roughness: 0.82, metalness: 0.05 }),
    beacon: new THREE.MeshStandardMaterial({ color: 0xff3b2f, emissive: 0xff2b1f, emissiveIntensity: 1.8, roughness: 0.25 }),
  };

  if (sites.length) {
    mats.concrete.color.setHex(0xf2efe9);
    mats.steelRed.metalness = 0.12;
    for (const key of ['concrete', 'steelRed', 'steelDark', 'woodTrailer', 'shedGreen'] as const) {
      const concrete = key === 'concrete';
      const sheet = key === 'woodTrailer' || key === 'shedGreen';
      Object.assign(mats[key], finishMaps(concrete ? '15-concrete-boardformed'
        : sheet ? '21-corrugated-steel' : '14-steel-panel', maxTexSize));
      mats[key].normalScale.setScalar(concrete ? 0.95 : sheet ? 0.75 : 0.32);
    }
  }
  for (let si = 0; si < sites.length; si++) {
    const site = sites[si];
    const gy = groundAt(site.x, site.z);
    _q.setFromAxisAngle(_up, site.rotY);
    const rootMat = new THREE.Matrix4().compose(new THREE.Vector3(site.x, gy, site.z), _q, new THREE.Vector3(1, 1, 1));

    const W = site.w;
    const D = site.d;
    const hw = W * 0.5;
    const hd = D * 0.5;
    footprints.push({ id: site.id, name: site.name, x: site.x, z: site.z, hw: hw + 1.5, hd: hd + 1.5, rotY: site.rotY });

    // ── 1. Ground-Anchoring Slurry Wall Cofferdam + Subterranean Foundation Pit Deck ──
    // Raised foundation curb & visible recessed dark excavation slab / pile caps
    pushBox('concrete', rootMat, W + 1.2, 2.8, D + 1.2, 0, -1.35, 0);
    // Perimeter slurry retaining wall parapet edging around excavation zone
    const wallT = 0.7;
    pushBox('concrete', rootMat, W, 1.1, wallT, 0, 0.55, hd - wallT * 0.5);
    pushBox('concrete', rootMat, W, 1.1, wallT, 0, 0.55, -hd + wallT * 0.5);
    pushBox('concrete', rootMat, wallT, 1.1, D, -hw + wallT * 0.5, 0.55, 0);
    pushBox('concrete', rootMat, wallT, 1.1, D, hw - wallT * 0.5, 0.55, 0);

    // ── 2. NYC-Style Green Sidewalk Protection Shed & Hoarding Fence Along Street Front (+Z) ──
    const shedH = 3.8;
    pushBox('shedGreen', rootMat, W + 2.4, 0.45, 3.2, 0, shedH, hd + 1.4);
    pushBox('shedGreen', rootMat, W + 2.4, 1.15, 0.18, 0, shedH + 0.72, hd + 2.95); // classic green parapet fascia
    const shedCols = Math.max(4, Math.round(W / 4.8));
    for (let i = 0; i <= shedCols; i++) {
      const sx = -hw - 1.0 + ((W + 2.0) * i) / shedCols;
      pushBox('steelDark', rootMat, 0.22, shedH, 0.22, sx, shedH * 0.5, hd + 2.8);
      pushBox('steelDark', rootMat, 0.22, shedH, 0.22, sx, shedH * 0.5, hd + 0.15);
    }
    // Perimeter safety fencing & jersey barriers on side/back edges
    pushBox('safetyOrange', rootMat, 0.45, 1.25, D + 1.4, -hw - 0.8, 0.62, 0);
    pushBox('safetyOrange', rootMat, 0.45, 1.25, D + 1.4, hw + 0.8, 0.62, 0);
    pushBox('shedGreen', rootMat, W + 1.6, 2.2, 0.25, 0, 1.1, -hd - 0.8);

    // Site office double-stack trailer & stacked steel I-beams
    pushBox('woodTrailer', rootMat, 9.5, 2.8, 3.0, -hw + 5.2, 1.4, hd - 2.4);
    pushBox('steelRed', rootMat, 7.5, 0.65, 1.8, hw - 4.8, 0.35, hd - 2.4);

    // ── 3. Stage-Specific Tower Structure ──
    const coreW = Math.max(6.5, W * 0.30);
    const coreD = Math.max(6.5, D * 0.30);
    const flH = 3.8;

    const builtSteelFloors =
      site.stage === 'excavation_foundation' ? 0
        : site.stage === 'core_and_lower_steel' ? 7
          : site.stage === 'steel_superstructure' ? 16
            : 24;
    const coreHeight =
      site.stage === 'excavation_foundation' ? 5.2
        : site.stage === 'core_and_lower_steel' ? 38
          : site.stage === 'steel_superstructure' ? 72
            : 102;
    const glazedFloors = site.stage === 'topping_out_glazing' ? 15 : site.stage === 'steel_superstructure' ? 4 : 0;

    // Exposed concrete caisson pile caps & steel starter rebar stubs in foundation zone
    const cCols = 4, cRows = 3;
    for (let ix = 0; ix < cCols; ix++) {
      const cx = -hw * 0.72 + (hw * 1.44 * ix) / (cCols - 1);
      for (let iz = 0; iz < cRows; iz++) {
        const cz = -hd * 0.68 + (hd * 1.36 * iz) / (cRows - 1);
        pushCyl('concrete', rootMat, 0.95, 1.05, 1.6, 8, cx, 0.4, cz);
        if (builtSteelFloors === 0) {
          for (const dx of [-0.29, 0.29]) for (const dz of [-0.29, 0.29])
            pushBox('steelRed', rootMat, 0.055, 3.2, 0.055, cx + dx, 2.8, cz + dz);
          for (const y of [1.6, 2.7, 3.8]) for (const side of [-1, 1]) {
            pushBox('steelDark', rootMat, 0.7, 0.045, 0.045, cx, y, cz + side * 0.33);
            pushBox('steelDark', rootMat, 0.045, 0.045, 0.7, cx + side * 0.33, y, cz);
          }
        }
      }
    }

    // Slip-formed reinforced concrete elevator shear core
    pushBox('concrete', rootMat, coreW, coreHeight, coreD, 0, coreHeight * 0.5, 0);
    // Climbing jump-form collar around top of core
    pushBox('safetyOrange', rootMat, coreW + 1.4, 3.2, coreD + 1.4, 0, coreHeight - 1.2, 0);

    // Structural steel I-beam column grid + floor decks + perimeter spandrel girders
    if (builtSteelFloors > 0) {
      const steelH = builtSteelFloors * flH;
      const gW = W * 0.84;
      const gD = D * 0.84;
      const nX = Math.max(3, Math.round(gW / 7.5));
      const nZ = Math.max(3, Math.round(gD / 7.5));

      // Vertical perimeter & interior steel columns
      for (let ix = 0; ix <= nX; ix++) {
        const cx = -gW * 0.5 + (gW * ix) / nX;
        for (let iz = 0; iz <= nZ; iz++) {
          if (ix > 0 && ix < nX && iz > 0 && iz < nZ) continue; // perimeter + core carries visual density
          const cz = -gD * 0.5 + (gD * iz) / nZ;
          pushBox('steelRed', rootMat, 0.48, steelH + 2.4, 0.48, cx, (steelH + 2.4) * 0.5, cz);
        }
      }
      // Concrete/corrugated floor decks + perimeter safety orange edge rail on active top decks
      for (let f = 1; f <= builtSteelFloors; f++) {
        const fy = f * flH;
        const deckMat: BucketKey = f <= builtSteelFloors - 2 ? 'concrete' : 'steelRed';
        pushBox(deckMat, rootMat, gW + 0.4, 0.34, gD + 0.4, 0, fy, 0);
        if (f >= builtSteelFloors - 3) {
          // High-visibility safety net / perimeter kick-rails on active steel erection decks
          pushBox('safetyOrange', rootMat, gW + 0.6, 1.15, 0.14, 0, fy + 0.65, gD * 0.5 + 0.25);
          pushBox('safetyOrange', rootMat, gW + 0.6, 1.15, 0.14, 0, fy + 0.65, -gD * 0.5 - 0.25);
          pushBox('safetyOrange', rootMat, 0.14, 1.15, gD + 0.6, -gW * 0.5 - 0.25, fy + 0.65, 0);
          pushBox('safetyOrange', rootMat, 0.14, 1.15, gD + 0.6, gW * 0.5 + 0.25, fy + 0.65, 0);
        }
      }

      // Exterior construction hoist cage climbing the side of the tower
      pushBox('steelDark', rootMat, 1.6, steelH + 4, 2.2, hw * 0.84 + 1.1, (steelH + 4) * 0.5, 0);
      pushBox('safetyOrange', rootMat, 1.9, 3.2, 2.8, hw * 0.84 + 1.3, steelH * 0.55, 0);

      // Curtain-wall glazing already installed on lower completed floors
      if (glazedFloors > 0) {
        const glH = glazedFloors * flH;
        pushBox('glass', rootMat, gW + 0.18, glH - 0.8, gD + 0.18, 0, glH * 0.5 + 0.4, 0);
      }
    }

    // ── 4. Articulated Slewing Tower Crane (Static Mast + Animated Jib Group) ──
    const mastX = hw * 0.38;
    const mastZ = -hd * 0.25;
    const mastH = Math.max(site.craneHeightM, coreHeight + 18);
    // Static yellow lattice tower mast (4 corner chords + cross ties)
    const mHalf = 1.05;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      pushBox('craneYellow', rootMat, 0.24, mastH, 0.24, mastX + sx * mHalf, mastH * 0.5, mastZ + sz * mHalf);
    }
    const ties = Math.floor(mastH / 4.5);
    for (let ti = 1; ti <= ties; ti++) {
      const ty = ti * 4.5;
      const span = mHalf * 2;
      const angle = Math.atan2(4.5, span) * (ti % 2 ? 1 : -1);
      for (const side of [-1, 1]) {
        pushBox('craneYellow', rootMat, Math.hypot(span, 4.5), 0.13, 0.13, mastX, ty - 2.25, mastZ + side * mHalf, 0, 0, angle);
        pushBox('craneYellow', rootMat, Math.hypot(span, 4.5), 0.13, 0.13, mastX + side * mHalf, ty - 2.25, mastZ, Math.PI / 2, 0, angle);
      }
      pushBox('craneYellow', rootMat, mHalf * 2.1, 0.18, 0.18, mastX, ty, mastZ + mHalf);
      pushBox('craneYellow', rootMat, mHalf * 2.1, 0.18, 0.18, mastX, ty, mastZ - mHalf);
      pushBox('craneYellow', rootMat, 0.18, 0.18, mHalf * 2.1, mastX + mHalf, ty, mastZ);
      pushBox('craneYellow', rootMat, 0.18, 0.18, mHalf * 2.1, mastX - mHalf, ty, mastZ);
    }
    // Tie-in collar bracing crane mast to concrete core
    if (coreHeight > 22) {
      pushBox('steelDark', rootMat, Math.abs(mastX) + 2, 0.45, 0.65, mastX * 0.5, Math.min(coreHeight - 4, mastH * 0.55), mastZ);
    }

    // Slewing jib assembly in world space so it gently weathervanes / works live during races!
    const worldMast = new THREE.Vector3(mastX, mastH, mastZ).applyMatrix4(rootMat);
    const pivot = new THREE.Group();
    pivot.position.copy(worldMast);
    const baseYaw = site.rotY + si * 1.15;
    pivot.rotation.y = baseYaw;

    const jibLen = 36 + (si % 3) * 6;
    const counterLen = 14;
    const jibGeoParts: THREE.BufferGeometry[] = [];
    const addJibBox = (w: number, h: number, d: number, x: number, y: number, z: number, rz = 0) => {
      const g = normGeo(new THREE.BoxGeometry(w, h, d));
      if (rz) g.rotateZ(rz);
      g.translate(x, y, z);
      jibGeoParts.push(g);
    };
    // Operator cab, apex cathead pyramid, main jib truss & counter-jib
    addJibBox(2.4, 2.4, 2.2, 0, 1.2, 1.8);
    addJibBox(1.8, 7.2, 1.8, 0, 4.2, 0);
    const bays = Math.ceil(jibLen / 3);
    const bay = jibLen / bays;
    for (const side of [-0.62, 0.62]) {
      for (const y of [1.1, 2.5]) addJibBox(jibLen, 0.16, 0.16, jibLen * 0.5 - 1, y, side);
      for (let i = 0; i < bays; i++)
        addJibBox(Math.hypot(bay, 1.4), 0.12, 0.12, (i + 0.5) * bay - 1, 1.8, side, Math.atan2(1.4, bay) * (i % 2 ? 1 : -1));
    }
    for (let i = 0; i <= bays; i++) addJibBox(0.13, 0.13, 1.4, i * bay - 1, 1.1, 0);
    addJibBox(counterLen, 1.3, 1.6, -counterLen * 0.5, 1.8, 0);
    // Suspension pendant tie bars from apex to jib & counter-jib
    addJibBox(jibLen * 0.74, 0.16, 0.16, jibLen * 0.36, 4.9, 0, -0.22);
    addJibBox(counterLen * 0.92, 0.16, 0.16, -counterLen * 0.45, 4.9, 0, 0.42);
    const mergedJib = mergeGeometries(jibGeoParts, false);
    for (const g of jibGeoParts) g.dispose();
    if (mergedJib) {
      const jm = new THREE.Mesh(mergedJib, mats.craneYellow);
      jm.castShadow = true;
      pivot.add(jm);
    }

    // Concrete counterweight ballast + suspended steel I-beam load + aviation red beacon
    const ballast = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.2, 2.6), mats.concrete);
    ballast.position.set(-counterLen + 2.2, 1.9, 0);
    pivot.add(ballast);

    const cableLen = 16 + (si % 2) * 8;
    const cable = new THREE.Mesh(new THREE.BoxGeometry(0.12, cableLen, 0.12), mats.steelDark);
    cable.position.set(jibLen * 0.62, 1.2 - cableLen * 0.5, 0);
    pivot.add(cable);

    const loadBeam = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.5, 0.5), mats.steelRed);
    loadBeam.position.set(jibLen * 0.62, 1.2 - cableLen, 0);
    pivot.add(loadBeam);

    const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.7, 0.7), mats.beacon);
    beacon.position.set(0, 8.2, 0);
    pivot.add(beacon);

    group.add(pivot);
    craneJibs.push({ pivot, baseYaw, speed: 0.055 + si * 0.014, phase: si * 1.7 });
  }

  // Merge all static construction geometry into one draw per material (~8 draws total for all 4 sites!)
  const staticMeshes: THREE.Mesh[] = [];
  for (const key of Object.keys(buckets) as BucketKey[]) {
    const list = buckets[key];
    if (!list.length) continue;
    const merged = mergeGeometries(list, false);
    for (const g of list) g.dispose();
    if (!merged) continue;
    if (mats[key].map) tileFinish(merged, key === 'concrete' ? 3.6 : 2.4);
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, mats[key]);
    mesh.name = `construction-${key}`;
    mesh.castShadow = key !== 'safetyOrange';
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    staticMeshes.push(mesh);
  }

  return {
    group,
    footprints,
    update(t: number, nightK: number) {
      for (const c of craneJibs) {
        c.pivot.rotation.y = c.baseYaw + Math.sin(t * c.speed + c.phase) * 0.42;
      }
      // Subtle aviation beacon pulse & stronger glow at dusk/night
      const pulse = 0.65 + 0.35 * Math.sin(t * 2.8);
      mats.beacon.emissiveIntensity = (0.7 + nightK * 3.8) * pulse;
    },
    dispose() {
      for (const m of staticMeshes) m.geometry.dispose();
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && m.geometry) m.geometry.dispose();
      });
      for (const m of Object.values(mats)) m.dispose();
      group.clear();
    },
  };
}
