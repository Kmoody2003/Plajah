// 3D Tournament Walnut & Brass Foosball Cabinet, 8 Chrome Rods, 22 Sculpted Players,
// Sloped Corner Wedges, Recessed Steel Goals, Overhead Sliding Brass Bead Abacus Counters,
// and Resin Ball with Dynamic Velocity Streak.

import * as THREE from 'three';
import {
  FOOS_RODS,
  FOOS_SPEC,
  type FoosballState,
} from '../../../playkit/physics/foosball';
import type { ParlorMaterials } from '../../../playkit/tabletop/parlorKit';

export type CabinetThemeId = 'walnut_emerald' | 'ebony_slate' | 'mahogany_crimson';
export type JerseyKitId = 'club_classic' | 'midnight_gold' | 'blue_lantern_pro';

interface CabinetTheme {
  woodTint: number;
  pitchCenter: string;
  pitchEdge: string;
  pitchRamp: number;
  lineColor: string;
}

const CABINET_THEMES: Record<CabinetThemeId, CabinetTheme> = {
  walnut_emerald: {
    woodTint: 0x7a4726,
    pitchCenter: '#14583b',
    pitchEdge: '#0d3d28',
    pitchRamp: 0x114c33,
    lineColor: '#f4f2e8',
  },
  ebony_slate: {
    woodTint: 0x222024,
    pitchCenter: '#203242',
    pitchEdge: '#15222e',
    pitchRamp: 0x1a2a38,
    lineColor: '#e8c468',
  },
  mahogany_crimson: {
    woodTint: 0x5c221b,
    pitchCenter: '#1b5040',
    pitchEdge: '#11382c',
    pitchRamp: 0x164436,
    lineColor: '#f6eedc',
  },
};

interface JerseyKit {
  t0Primary: number;
  t0Trim: number;
  t0Shorts: number;
  t1Primary: number;
  t1Trim: number;
  t1Shorts: number;
}

const JERSEY_KITS: Record<JerseyKitId, JerseyKit> = {
  club_classic: {
    t0Primary: 0x1a428a, // Navy
    t0Trim: 0xf4eee0, // Ivory
    t0Shorts: 0x11254d,
    t1Primary: 0xa81f2a, // Crimson
    t1Trim: 0xe2b14a, // Brass
    t1Shorts: 0x451218,
  },
  midnight_gold: {
    t0Primary: 0x161d34,
    t0Trim: 0xf2c94c,
    t0Shorts: 0x0d1220,
    t1Primary: 0x146b4c,
    t1Trim: 0xf6eedc,
    t1Shorts: 0x0d3c2b,
  },
  blue_lantern_pro: {
    t0Primary: 0x2474d6,
    t0Trim: 0xdce6f5,
    t0Shorts: 0x112642,
    t1Primary: 0x821432,
    t1Trim: 0xf5cb63,
    t1Shorts: 0x380c18,
  },
};

function buildPitchTexture(theme: CabinetTheme): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 580;
  const g = c.getContext('2d')!;

  const grad = g.createRadialGradient(512, 290, 40, 512, 290, 560);
  grad.addColorStop(0, theme.pitchCenter);
  grad.addColorStop(1, theme.pitchEdge);
  g.fillStyle = grad;
  g.fillRect(0, 0, c.width, c.height);

  // Subtle mowed stadium turf bands
  for (let i = 0; i < 12; i++) {
    if (i % 2 === 0) {
      g.fillStyle = 'rgba(255,255,255,0.025)';
      g.fillRect((i / 12) * c.width, 0, c.width / 12, c.height);
    }
  }

  // Fine laminate sheen grain
  let s = 7731;
  const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 2400; i++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.02)';
    g.fillRect(rnd() * c.width, rnd() * c.height, 2, 2);
  }

  // Crisp white tournament stadium markings
  g.strokeStyle = theme.lineColor;
  g.lineWidth = 6;
  const pad = 18;
  g.strokeRect(pad, pad, c.width - pad * 2, c.height - pad * 2);

  // Halfway line + center circle + kickoff spot
  g.beginPath();
  g.moveTo(c.width / 2, pad);
  g.lineTo(c.width / 2, c.height - pad);
  g.stroke();

  g.beginPath();
  g.arc(c.width / 2, c.height / 2, 74, 0, Math.PI * 2);
  g.stroke();

  g.fillStyle = theme.lineColor;
  g.beginPath();
  g.arc(c.width / 2, c.height / 2, 7, 0, Math.PI * 2);
  g.fill();

  // Penalty boxes & goal boxes at both ends
  const penW = 148;
  const penH = 310;
  const goalW = 58;
  const goalH = 182;
  // Left
  g.strokeRect(pad, (c.height - penH) / 2, penW, penH);
  g.strokeRect(pad, (c.height - goalH) / 2, goalW, goalH);
  g.beginPath();
  g.arc(pad + 104, c.height / 2, 5.5, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.arc(pad + 104, c.height / 2, 68, -0.78, 0.78);
  g.stroke();

  // Right
  g.strokeRect(c.width - pad - penW, (c.height - penH) / 2, penW, penH);
  g.strokeRect(c.width - pad - goalW, (c.height - goalH) / 2, goalW, goalH);
  g.beginPath();
  g.arc(c.width - pad - 104, c.height / 2, 5.5, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.arc(c.width - pad - 104, c.height / 2, 68, Math.PI - 0.78, Math.PI + 0.78);
  g.stroke();

  // Subtle Blue Lantern crest watermark inside center circle
  g.fillStyle = 'rgba(244, 212, 134, 0.22)';
  g.font = '700 18px Outfit, sans-serif';
  g.textAlign = 'center';
  g.fillText('BLUE LANTERN', c.width / 2, c.height / 2 - 26);
  g.fillText('CLUB TOURNAMENT', c.width / 2, c.height / 2 + 40);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function buildFoosBallTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f5ebd4';
  g.fillRect(0, 0, 256, 128);
  // Subtle resin speckle + warm orange tournament band so rolling motion pops visually!
  g.fillStyle = '#e5862e';
  g.fillRect(0, 56, 256, 16);
  g.fillStyle = '#d46b1a';
  for (let i = 0; i < 6; i++) {
    g.beginPath();
    g.arc(22 + i * 42, 64, 5.5, 0, Math.PI * 2);
    g.fill();
  }
  let s = 331;
  const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 600; i++) {
    g.fillStyle = `rgba(110,82,48,${0.06 + rnd() * 0.1})`;
    g.fillRect(rnd() * 256, rnd() * 128, 2, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildShadowTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0,0,0,0.68)');
  grad.addColorStop(0.6, 'rgba(0,0,0,0.28)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Build a custom raised sloped corner wedge geometry matching FOOS_SPEC.cornerRamp. */
function buildCornerRampGeometry(size: number, rise: number): THREE.BufferGeometry {
  // Right triangle in X-Z corner (0,0)-(size,0)-(0,size) rising smoothly to `rise` at the corner (0,0)
  const positions = new Float32Array([
    // Sloped top triangle (CCW looking from +Y)
    0, rise, 0,
    0, 0, size,
    size, 0, 0,
    // Back vertical side 1
    0, 0, 0,
    0, 0, size,
    0, rise, 0,
    // Back vertical side 2
    0, 0, 0,
    0, rise, 0,
    size, 0, 0,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Build a single sculpted 3D foosball player figure centered on the rod axis (y = 0 in rod local space). */
function buildFoosFigure(
  jerseyMat: THREE.MeshStandardMaterial,
  trimMat: THREE.MeshStandardMaterial,
  shortsMat: THREE.MeshStandardMaterial,
  skinMat: THREE.MeshStandardMaterial,
  hairMat: THREE.MeshStandardMaterial,
  facingX: 1 | -1,
): THREE.Group {
  const fig = new THREE.Group();

  // Rod mounting collar sleeve
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.0115, 0.0115, 0.022, 14), jerseyMat);
  sleeve.rotation.x = Math.PI / 2;
  fig.add(sleeve);

  // Upper chest / shoulders (counterbalanced above rod)
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.036, 0.024), jerseyMat);
  torso.position.set(0, 0.013, 0);
  torso.castShadow = true;
  fig.add(torso);

  // Classic chest jersey stripe / sash trim
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.0212, 0.008, 0.0246), trimMat);
  stripe.position.set(0, 0.017, 0);
  fig.add(stripe);

  // Sculpted head & classic cap/hair counter-weight
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.011, 14, 12), skinMat);
  head.position.set(0, 0.041, 0);
  head.castShadow = true;
  fig.add(head);

  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.0116, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), hairMat);
  hair.position.set(-facingX * 0.001, 0.042, 0);
  fig.add(hair);

  // Shorts below rod
  const shorts = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.022, 0.022), shortsMat);
  shorts.position.set(0, -0.018, 0);
  fig.add(shorts);

  // Tapered leg column extending down to ankle
  const leg = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.034, 0.02), jerseyMat);
  leg.position.set(0, -0.044, 0);
  leg.castShadow = true;
  fig.add(leg);

  // White sock stripe
  const sock = new THREE.Mesh(new THREE.BoxGeometry(0.0168, 0.007, 0.0206), trimMat);
  sock.position.set(0, -0.052, 0);
  fig.add(sock);

  // Authentic angled grooved kicking foot (bottom sits right at y = -FOOS_SPEC.footLen = -0.072!)
  const foot = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.014, 0.024), trimMat);
  foot.position.set(facingX * 0.002, -0.065, 0);
  foot.castShadow = true;
  fig.add(foot);

  // Grooved toe lip on both striking faces for pin/tic-tac grip
  const toe = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.005, 0.022), shortsMat);
  toe.position.set(facingX * 0.002, -0.07, 0);
  fig.add(toe);

  return fig;
}

export interface FoosballSceneView {
  group: THREE.Group;
  setCabinetTheme: (id: CabinetThemeId) => void;
  setJerseyKit: (id: JerseyKitId) => void;
  flashGoal: (scorer: 0 | 1) => void;
  sync: (state: FoosballState, activeRods: number[], dt: number) => void;
}

const STREAK_PTS = 18;
const ABACUS_BEADS = 10;

export function buildFoosballView(materials: ParlorMaterials): FoosballSceneView {
  const group = new THREE.Group();
  const { halfX, halfZ, goalHalfW, goalDepth, cornerRamp, ballRadius, rodY } = FOOS_SPEC;

  // ---- Shared Materials ----
  const cabinetWoodMat = new THREE.MeshStandardMaterial({
    color: CABINET_THEMES.walnut_emerald.woodTint,
    map: materials.walnutTex,
    roughness: 0.24,
    metalness: 0.08,
  });
  const railWoodMat = new THREE.MeshStandardMaterial({
    color: 0x4c2815,
    map: materials.walnutTex,
    roughness: 0.18,
    metalness: 0.1,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe6ebf2,
    roughness: 0.13,
    metalness: 0.96,
  });
  const brushedSteelMat = new THREE.MeshStandardMaterial({
    color: 0xc2c8d2,
    roughness: 0.28,
    metalness: 0.88,
  });
  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x16181e,
    roughness: 0.84,
    metalness: 0.04,
  });
  const handleMat = new THREE.MeshStandardMaterial({
    color: 0x201815,
    roughness: 0.52,
    metalness: 0.1,
  });

  // Team jersey materials (updatable from Locker)
  const kit0 = JERSEY_KITS.club_classic;
  const t0JerseyMat = new THREE.MeshStandardMaterial({ color: kit0.t0Primary, roughness: 0.32, metalness: 0.08 });
  const t0TrimMat = new THREE.MeshStandardMaterial({ color: kit0.t0Trim, roughness: 0.36, metalness: 0.18 });
  const t0ShortsMat = new THREE.MeshStandardMaterial({ color: kit0.t0Shorts, roughness: 0.42, metalness: 0.05 });

  const t1JerseyMat = new THREE.MeshStandardMaterial({ color: kit0.t1Primary, roughness: 0.32, metalness: 0.08 });
  const t1TrimMat = new THREE.MeshStandardMaterial({ color: kit0.t1Trim, roughness: 0.28, metalness: 0.48 });
  const t1ShortsMat = new THREE.MeshStandardMaterial({ color: kit0.t1Shorts, roughness: 0.42, metalness: 0.05 });

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xebd0b4, roughness: 0.55 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x261d17, roughness: 0.65 });

  // ---- 1. Pitch Bed & Sloped Anti-Stall Corner Wedges ----
  let pitchTex = buildPitchTexture(CABINET_THEMES.walnut_emerald);
  const pitchMat = new THREE.MeshStandardMaterial({
    map: pitchTex,
    roughness: 0.48,
    metalness: 0.04,
  });
  const rampMat = new THREE.MeshStandardMaterial({
    color: CABINET_THEMES.walnut_emerald.pitchRamp,
    roughness: 0.5,
    metalness: 0.04,
  });

  const pitch = new THREE.Mesh(new THREE.PlaneGeometry(halfX * 2, halfZ * 2), pitchMat);
  pitch.rotation.x = -Math.PI / 2;
  pitch.receiveShadow = true;
  group.add(pitch);

  // Under-cabinet solid wood belly box
  const wallT = 0.044;
  const outerHalfX = halfX + wallT;
  const outerHalfZ = halfZ + wallT;
  const belly = new THREE.Mesh(
    new THREE.BoxGeometry(outerHalfX * 2 + 0.04, 0.16, outerHalfZ * 2),
    cabinetWoodMat,
  );
  belly.position.y = -0.082;
  belly.castShadow = true;
  group.add(belly);

  // 4 Visible sloped corner ramps
  const rampGeo = buildCornerRampGeometry(cornerRamp, 0.018);
  const cornerTransforms: Array<[number, number, number]> = [
    [-halfX, -halfZ, 0],
    [halfX, -halfZ, -Math.PI / 2],
    [halfX, halfZ, Math.PI],
    [-halfX, halfZ, Math.PI / 2],
  ];
  for (const [cx, cz, ry] of cornerTransforms) {
    const ramp = new THREE.Mesh(rampGeo, rampMat);
    ramp.position.set(cx, 0.0005, cz);
    ramp.rotation.y = ry;
    ramp.receiveShadow = true;
    group.add(ramp);
  }

  // ---- 2. Thick Polished Walnut Cabinet Walls, Beveled Top Rails & Brass Corner Brackets ----
  const wallH = 0.155;
  const wallY = wallH / 2 - 0.01;

  // Long side walls (Z = ±(halfZ + wallT/2))
  for (const sz of [-1, 1]) {
    const zPos = sz * (halfZ + wallT / 2);
    const sideWall = new THREE.Mesh(new THREE.BoxGeometry(outerHalfX * 2, wallH, wallT), cabinetWoodMat);
    sideWall.position.set(0, wallY, zPos);
    sideWall.castShadow = true;
    sideWall.receiveShadow = true;
    group.add(sideWall);

    // Beveled top cap rail + brass inlay strip
    const cap = new THREE.Mesh(new THREE.BoxGeometry(outerHalfX * 2 + 0.016, 0.018, wallT + 0.016), railWoodMat);
    cap.position.set(0, wallH - 0.002, zPos);
    group.add(cap);

    const inlay = new THREE.Mesh(new THREE.BoxGeometry(outerHalfX * 2 - 0.04, 0.004, 0.006), materials.brass);
    inlay.position.set(0, wallH + 0.008, zPos);
    group.add(inlay);

    // Brass side serving hole bezel at midfield (x = 0)
    const cup = new THREE.Mesh(new THREE.TorusGeometry(0.023, 0.005, 10, 20), materials.brass);
    cup.position.set(0, 0.095, sz * (halfZ + wallT + 0.002));
    group.add(cup);
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.02, 16), new THREE.MeshBasicMaterial({ color: 0x050507 }));
    hole.position.set(0, 0.095, sz * (halfZ + wallT + 0.001));
    if (sz < 0) hole.rotation.y = Math.PI;
    group.add(hole);
  }

  // End walls split around the 0.205 m wide goal mouths + Recessed Brushed-Steel Goal Boxes
  const wingLen = halfZ - goalHalfW;
  const goalHeight = 0.088;
  const goalFlashMats: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial] = [
    brushedSteelMat.clone(),
    brushedSteelMat.clone(),
  ];

  for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
    const sx = sideIdx === 0 ? -1 : 1; // 0 = Team 0 defended goal (-X), 1 = Team 1 defended goal (+X)
    const xPos = sx * (halfX + wallT / 2);

    // Left & right end wall wings
    for (const sz of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(wallT, wallH, wingLen), cabinetWoodMat);
      wing.position.set(xPos, wallY, sz * (goalHalfW + wingLen / 2));
      wing.castShadow = true;
      wing.receiveShadow = true;
      group.add(wing);
    }

    // Upper header lintel above the goal mouth
    const lintelH = wallH - goalHeight;
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(wallT, lintelH, goalHalfW * 2), cabinetWoodMat);
    lintel.position.set(xPos, goalHeight + lintelH / 2 - 0.01, 0);
    lintel.castShadow = true;
    group.add(lintel);

    // End top cap rail
    const endCap = new THREE.Mesh(new THREE.BoxGeometry(wallT + 0.016, 0.018, outerHalfZ * 2 + 0.016), railWoodMat);
    endCap.position.set(xPos, wallH - 0.002, 0);
    group.add(endCap);

    // Brass goal frame posts & crossbar trim
    for (const sz of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, goalHeight, 12), materials.brass);
      post.position.set(sx * halfX, goalHeight / 2, sz * goalHalfW);
      group.add(post);
    }
    const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, goalHalfW * 2 + 0.01, 12), materials.brass);
    crossbar.rotation.x = Math.PI / 2;
    crossbar.position.set(sx * halfX, goalHeight - 0.006, 0);
    group.add(crossbar);

    // Recessed exterior goal housing + gleaming brushed-steel angled backplate
    const boxX = sx * (halfX + wallT + goalDepth * 0.5 - 0.01);
    const goalFloor = new THREE.Mesh(new THREE.BoxGeometry(goalDepth + 0.02, 0.016, goalHalfW * 2 + 0.04), cabinetWoodMat);
    goalFloor.position.set(boxX, -0.012, 0);
    group.add(goalFloor);

    const goalHood = new THREE.Mesh(new THREE.BoxGeometry(goalDepth + 0.02, 0.018, goalHalfW * 2 + 0.04), railWoodMat);
    goalHood.position.set(boxX, goalHeight + 0.012, 0);
    group.add(goalHood);

    for (const sz of [-1, 1]) {
      const gSide = new THREE.Mesh(new THREE.BoxGeometry(goalDepth + 0.02, goalHeight + 0.02, 0.018), cabinetWoodMat);
      gSide.position.set(boxX, goalHeight / 2, sz * (goalHalfW + 0.012));
      group.add(gSide);
    }

    // Gleaming brushed-steel ringing backplate (tilted slightly to catch overhead lamp light!)
    const backPlate = new THREE.Mesh(
      new THREE.BoxGeometry(0.012, goalHeight + 0.004, goalHalfW * 2 + 0.004),
      goalFlashMats[sideIdx],
    );
    backPlate.position.set(sx * (halfX + wallT + goalDepth - 0.016), goalHeight / 2, 0);
    backPlate.rotation.z = sx * 0.14;
    group.add(backPlate);
  }

  // Heavy Brass Corner Brackets wrapping all 4 outer corners
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const bx = sx * (outerHalfX + 0.004);
      const bz = sz * (outerHalfZ + 0.004);
      const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.095, wallH + 0.024, 0.012), materials.brass);
      b1.position.set(bx - sx * 0.044, wallY + 0.004, bz);
      const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.012, wallH + 0.024, 0.095), materials.brass);
      b2.position.set(bx, wallY + 0.004, bz - sz * 0.044);
      group.add(b1, b2);
    }
  }

  // ---- 3. Tapered Solid-Wood Cabinet Legs with Brass Leveler Feet ----
  const floorY = -0.84;
  const legTopY = -0.15;
  const legH = legTopY - floorY;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const lx = sx * (outerHalfX - 0.09);
      const lz = sz * (outerHalfZ - 0.08);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.032, legH, 8), cabinetWoodMat);
      leg.position.set(lx, (legTopY + floorY) / 2, lz);
      leg.rotation.y = Math.PI / 8;
      leg.castShadow = true;
      group.add(leg);

      // Brass collar & spun leveler foot
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.035, 0.038, 16), materials.brass);
      collar.position.set(lx, floorY + 0.036, lz);
      group.add(collar);
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.018, 20), materials.brass);
      foot.position.set(lx, floorY + 0.009, lz);
      group.add(foot);
    }
    // End leg cross-stretcher
    const stretcher = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, (outerHalfZ - 0.08) * 2, 12), chromeMat);
    stretcher.rotation.x = Math.PI / 2;
    stretcher.position.set(sx * (outerHalfX - 0.09), floorY + 0.22, 0);
    group.add(stretcher);
  }

  // ---- 4. Overhead Sliding Brass Bead Abacus Score Counters (Both Ends!) ----
  interface AbacusRig {
    beads: THREE.Mesh[];
    currentZ: number[];
    targetZ: number[];
  }
  const abacusSpan = 0.26;
  const beadPitch = 0.018;
  const buildAbacus = (xPos: number, beadMat: THREE.MeshStandardMaterial): AbacusRig => {
    const abY = wallH + 0.048;
    // Two brass stanchions
    for (const sz of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.008, 0.052, 12), materials.brass);
      post.position.set(xPos, wallH + 0.025, sz * (abacusSpan / 2 + 0.016));
      group.add(post);
    }
    // Horizontal chrome abacus bar
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, abacusSpan + 0.036, 12), chromeMat);
    bar.rotation.x = Math.PI / 2;
    bar.position.set(xPos, abY, 0);
    group.add(bar);

    const beads: THREE.Mesh[] = [];
    const currentZ: number[] = [];
    const targetZ: number[] = [];
    const beadGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.013, 18);
    beadGeo.rotateX(Math.PI / 2);

    for (let i = 0; i < ABACUS_BEADS; i++) {
      // Every 5th bead gleams pure brass for instant score reading!
      const mesh = new THREE.Mesh(beadGeo, i === 4 || i === 9 ? materials.brass : beadMat);
      const startZ = -abacusSpan / 2 + 0.01 + i * beadPitch;
      mesh.position.set(xPos, abY, startZ);
      group.add(mesh);
      beads.push(mesh);
      currentZ.push(startZ);
      targetZ.push(startZ);
    }
    return { beads, currentZ, targetZ };
  };

  // Left abacus (x = -outerHalfX + wallT/2) counts Team 0's goals; Right abacus counts Team 1's goals!
  const abacus: [AbacusRig, AbacusRig] = [
    buildAbacus(-(halfX + wallT / 2), t0JerseyMat),
    buildAbacus(halfX + wallT / 2, t1JerseyMat),
  ];

  // ---- 5. 8 Gleaming Chrome Steel Rods + Brass Bearings + Bumpers + Ribbed Handles + 22 Sculpted Players ----
  interface RodVisual {
    slideGroup: THREE.Group;
    spinGroup: THREE.Group;
    highlightMat: THREE.MeshBasicMaterial;
    highlightRing: THREE.Mesh;
  }
  const rodVisuals: RodVisual[] = [];

  for (const spec of FOOS_RODS) {
    // Stationary brass flange bearings embedded into both side walls
    for (const sz of [-1, 1]) {
      const bearing = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, wallT + 0.012, 18), materials.brass);
      bearing.rotation.x = Math.PI / 2;
      bearing.position.set(spec.x, rodY, sz * (halfZ + wallT / 2));
      group.add(bearing);
    }

    // Active-rod subtle brass/gold highlight indicator on player's near rail (+Z)
    const highlightMat = new THREE.MeshBasicMaterial({
      color: 0xf2c94c,
      transparent: true,
      opacity: 0.0,
    });
    const highlightRing = new THREE.Mesh(new THREE.RingGeometry(0.021, 0.028, 24), highlightMat);
    highlightRing.position.set(spec.x, rodY, halfZ + wallT + 0.008);
    group.add(highlightRing);

    const slideGroup = new THREE.Group();
    slideGroup.position.set(spec.x, rodY, 0);
    group.add(slideGroup);

    const spinGroup = new THREE.Group();
    slideGroup.add(spinGroup);

    // Chrome rod length extends beyond cabinet walls so telescoping handles look totally real!
    const handleSide = spec.team === 0 ? 1 : -1; // Team 0 handles on +Z (player side), Team 1 on -Z
    const rodLen = 1.24;
    const rodCenterZ = handleSide * 0.11;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.0075, rodLen, 16), chromeMat);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = rodCenterZ;
    shaft.castShadow = true;
    spinGroup.add(shaft);

    // Chrome end-cap on non-handle end
    const tipZ = rodCenterZ - handleSide * (rodLen / 2);
    const tipCap = new THREE.Mesh(new THREE.SphereGeometry(0.009, 12, 10), rubberMat);
    tipCap.position.z = tipZ;
    spinGroup.add(tipCap);

    // Ergonomic ribbed handle on controlling side
    const handleZ = rodCenterZ + handleSide * (rodLen / 2 - 0.058);
    const handleCore = new THREE.Mesh(new THREE.CylinderGeometry(0.0175, 0.016, 0.115, 18), handleMat);
    handleCore.rotation.x = Math.PI / 2;
    handleCore.position.z = handleZ;
    spinGroup.add(handleCore);
    // Brass bolster + ribbed grip bands
    for (let r = -2; r <= 2; r++) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.0172, 0.0022, 8, 18), r === -2 || r === 2 ? materials.brass : rubberMat);
      rib.position.z = handleZ + r * 0.022;
      spinGroup.add(rib);
    }

    // Black accordion rubber bumpers inside the cabinet walls flanking the outermost figures
    const halfSpan = ((spec.figureCount - 1) * spec.spacing) / 2;
    for (const sz of [-1, 1]) {
      const bumperZ = sz * (halfSpan + 0.024);
      const bumper = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.024, 14), rubberMat);
      bumper.rotation.x = Math.PI / 2;
      bumper.position.z = bumperZ;
      spinGroup.add(bumper);
    }

    // Mount all sculpted players along this rod!
    const jMat = spec.team === 0 ? t0JerseyMat : t1JerseyMat;
    const trMat = spec.team === 0 ? t0TrimMat : t1TrimMat;
    const shMat = spec.team === 0 ? t0ShortsMat : t1ShortsMat;
    const facing: 1 | -1 = spec.team === 0 ? 1 : -1;

    for (let i = 0; i < spec.figureCount; i++) {
      const fig = buildFoosFigure(jMat, trMat, shMat, skinMat, hairMat, facing);
      fig.position.z = -halfSpan + i * spec.spacing;
      spinGroup.add(fig);
    }

    rodVisuals.push({ slideGroup, spinGroup, highlightMat, highlightRing });
  }

  // ---- 6. Ivory/Orange Tournament Resin Ball + Dynamic Contact Shadow + High-Velocity Shot Streak ----
  const ballTex = buildFoosBallTexture();
  const ballMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: ballTex,
    roughness: 0.28,
    metalness: 0.04,
    clearcoat: 0.42,
    clearcoatRoughness: 0.22,
  });
  const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(ballRadius, 24, 18), ballMat);
  ballMesh.castShadow = true;
  group.add(ballMesh);

  const shadowMat = new THREE.MeshBasicMaterial({
    map: buildShadowTex(),
    transparent: true,
    depthWrite: false,
    opacity: 0.62,
  });
  const ballShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.068, 0.068), shadowMat);
  ballShadow.rotation.x = -Math.PI / 2;
  ballShadow.position.y = 0.0012;
  group.add(ballShadow);

  // High-velocity shot streak ribbon
  const streakPos = new Float32Array(STREAK_PTS * 2 * 3);
  const streakCol = new Float32Array(STREAK_PTS * 2 * 3);
  const streakIdx: number[] = [];
  for (let i = 0; i < STREAK_PTS - 1; i++) {
    const a = i * 2;
    streakIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const streakGeo = new THREE.BufferGeometry();
  streakGeo.setAttribute('position', new THREE.BufferAttribute(streakPos, 3));
  streakGeo.setAttribute('color', new THREE.BufferAttribute(streakCol, 3));
  streakGeo.setIndex(streakIdx);
  const streakMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const streakMesh = new THREE.Mesh(streakGeo, streakMat);
  streakMesh.frustumCulled = false;
  group.add(streakMesh);

  const streakHist: THREE.Vector3[] = Array.from({ length: STREAK_PTS }, () => new THREE.Vector3());
  let streakLen = 0;
  const goalFlashTimer: [number, number] = [0, 0];
  const ballQuat = new THREE.Quaternion();
  const rollAxis = new THREE.Vector3();
  const dq = new THREE.Quaternion();

  return {
    group,
    setCabinetTheme(id: CabinetThemeId) {
      const t = CABINET_THEMES[id] ?? CABINET_THEMES.walnut_emerald;
      cabinetWoodMat.color.setHex(t.woodTint);
      rampMat.color.setHex(t.pitchRamp);
      pitchTex.dispose();
      pitchTex = buildPitchTexture(t);
      pitchMat.map = pitchTex;
      pitchMat.needsUpdate = true;
    },
    setJerseyKit(id: JerseyKitId) {
      const k = JERSEY_KITS[id] ?? JERSEY_KITS.club_classic;
      t0JerseyMat.color.setHex(k.t0Primary);
      t0TrimMat.color.setHex(k.t0Trim);
      t0ShortsMat.color.setHex(k.t0Shorts);
      t1JerseyMat.color.setHex(k.t1Primary);
      t1TrimMat.color.setHex(k.t1Trim);
      t1ShortsMat.color.setHex(k.t1Shorts);
    },
    flashGoal(scorer: 0 | 1) {
      // Scorer 0 scores into right goal (index 1); Scorer 1 scores into left goal (index 0)
      goalFlashTimer[scorer === 0 ? 1 : 0] = 0.85;
    },
    sync(state: FoosballState, activeRods: number[], dt: number) {
      // 1. Sync all 8 rods (lateral slide + spin angle)
      const activeSet = new Set(activeRods);
      for (let i = 0; i < state.rods.length; i++) {
        const rod = state.rods[i];
        const vis = rodVisuals[i];
        vis.slideGroup.position.z = rod.slide;
        // Positive rod.angle swings foot toward +X -> right-hand rotation around +Z axis!
        vis.spinGroup.rotation.z = rod.angle;
        const isActive = activeSet.has(i);
        vis.highlightMat.opacity += ((isActive ? 0.88 : 0) - vis.highlightMat.opacity) * Math.min(1, dt * 14);
      }

      // 2. Sync ball position, shadow & true physical rolling spin
      const b = state.ball;
      ballMesh.position.set(b.x, b.y, b.z);
      ballShadow.position.set(b.x, 0.0012, b.z);
      const lift = Math.max(0, b.y - ballRadius);
      ballShadow.scale.setScalar(1 + lift * 2.4);
      shadowMat.opacity = Math.max(0.18, 0.62 - lift * 3.5);

      const spinMag = Math.hypot(b.spinX, b.spinZ);
      if (spinMag > 0.05) {
        rollAxis.set(b.spinX / spinMag, 0, b.spinZ / spinMag);
        dq.setFromAxisAngle(rollAxis, Math.min(spinMag * dt, 1.5));
        ballQuat.premultiply(dq);
        ballMesh.quaternion.copy(ballQuat);
      }

      // 3. High-velocity shot streak ribbon
      const speed = Math.hypot(b.vx, b.vz);
      if (speed > 0.95 && state.phase === 'playing') {
        for (let i = STREAK_PTS - 1; i > 0; i--) streakHist[i].copy(streakHist[i - 1]);
        streakHist[0].set(b.x, b.y, b.z);
        streakLen = Math.min(STREAK_PTS, streakLen + 1);
      } else {
        streakLen = Math.max(0, streakLen - 2);
      }

      streakMesh.visible = streakLen >= 2;
      if (streakMesh.visible) {
        const posA = streakGeo.attributes.position as THREE.BufferAttribute;
        const colA = streakGeo.attributes.color as THREE.BufferAttribute;
        const powerHot = Math.min(1, (speed - 0.9) / 2.2);
        const rC = 1.0;
        const gC = 0.84 - powerHot * 0.35;
        const bC = 0.32 - powerHot * 0.2;
        for (let i = 0; i < STREAK_PTS; i++) {
          const p = streakHist[Math.min(i, Math.max(0, streakLen - 1))];
          const t = 1 - i / (STREAK_PTS - 1);
          const hw = (0.011 + powerHot * 0.007) * t * t;
          const idx = i * 2;
          posA.setXYZ(idx, p.x, p.y + 0.002, p.z - hw);
          posA.setXYZ(idx + 1, p.x, p.y + 0.002, p.z + hw);
          const br = t * t * (i < streakLen ? 1 : 0) * (0.4 + powerHot * 0.6);
          colA.setXYZ(idx, rC * br, gC * br, bC * br);
          colA.setXYZ(idx + 1, rC * br, gC * br, bC * br);
        }
        posA.needsUpdate = true;
        colA.needsUpdate = true;
      }

      // 4. Animate overhead sliding brass abacus score beads!
      for (let team = 0; team < 2; team++) {
        const rig = abacus[team];
        const scored = Math.min(ABACUS_BEADS, state.scores[team]);
        for (let i = 0; i < ABACUS_BEADS; i++) {
          // Beads slide cleanly from negative Z cluster to positive Z cluster as each goal is scored
          const isScoredBead = i >= ABACUS_BEADS - scored;
          const rank = isScoredBead ? i - (ABACUS_BEADS - scored) : i;
          rig.targetZ[i] = isScoredBead
            ? abacusSpan / 2 - 0.01 - (scored - 1 - rank) * beadPitch
            : -abacusSpan / 2 + 0.01 + rank * beadPitch;
          rig.currentZ[i] += (rig.targetZ[i] - rig.currentZ[i]) * Math.min(1, dt * 11);
          rig.beads[i].position.z = rig.currentZ[i];
        }
      }

      // 5. Goal backplate golden glint decay
      for (let g = 0; g < 2; g++) {
        if (goalFlashTimer[g] > 0) {
          goalFlashTimer[g] = Math.max(0, goalFlashTimer[g] - dt);
          const glow = goalFlashTimer[g] / 0.85;
          goalFlashMats[g].emissive.setRGB(glow * 0.85, glow * 0.62, glow * 0.16);
        } else {
          goalFlashMats[g].emissive.setRGB(0, 0, 0);
        }
      }
    },
  };
}
