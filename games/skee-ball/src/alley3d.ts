// 3D Vintage Blue Lantern Skee-Ball Cabinet inside the Blue Lantern Parlor.
// Handcrafted mahogany & brass cabinet, cork rolling deck, exact curved maple jump ramp,
// brass-rimmed concentric & corner-100 target pockets, LED flash halos, side ball return rail,
// live Art Deco marquee display, and celebratory golden ticket particle bursts.

import * as THREE from 'three';
import {
  SKEE_LANE,
  SKEE_POCKETS,
  boardLocalToWorld,
  rampProfile,
  type SkeeSim,
} from '../../../playkit/physics/skeeBall';
import { createParlorVenue, type ParlorVenueHandle } from '../../../playkit/tabletop/parlorKit';

export type SkeeBallFinishId = 'ball-maple' | 'ball-mahogany' | 'ball-ivory' | 'ball-gold';
export type SkeeCabinetFinishId = 'cab-burgundy' | 'cab-emerald';

/** Procedural warm cork rolling deck texture with inlaid brass aiming stripe & ramp warning line. */
function buildCorkLaneTexture(): THREE.CanvasTexture {
  const W = 512;
  const H = 1024;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;

  g.fillStyle = '#9c6e46';
  g.fillRect(0, 0, W, H);

  let s = 2027;
  const rand = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;

  // Fine organic cork speckle grain
  for (let i = 0; i < 6500; i++) {
    const dark = rand() < 0.52;
    g.fillStyle = dark
      ? `rgba(62,36,16,${0.08 + rand() * 0.22})`
      : `rgba(226,184,132,${0.08 + rand() * 0.18})`;
    g.fillRect(rand() * W, rand() * H, 2 + rand() * 5, 2 + rand() * 4);
  }

  // Subtle dark leather-padded edge borders
  g.fillStyle = 'rgba(42,16,12,0.42)';
  g.fillRect(0, 0, 26, H);
  g.fillRect(W - 26, 0, 26, H);

  // Subtle inlaid Art Deco center aiming guide + chevron ticks
  g.strokeStyle = 'rgba(242, 206, 128, 0.45)';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(W / 2, 120);
  g.lineTo(W / 2, H - 120);
  g.stroke();

  for (let i = 1; i <= 5; i++) {
    const y = (i / 6) * H;
    g.strokeStyle = 'rgba(242, 206, 128, 0.35)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(W / 2 - 42, y + 18);
    g.lineTo(W / 2, y);
    g.lineTo(W / 2 + 42, y + 18);
    g.stroke();
  }

  // Crisp gold & crimson launch line near ramp entry (top of texture = z=-2.80)
  g.fillStyle = '#7a1924';
  g.fillRect(26, 12, W - 52, 20);
  g.fillStyle = '#e8bd66';
  g.fillRect(26, 8, W - 52, 4);
  g.fillRect(26, 32, W - 52, 4);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Procedural honey-maple texture for the curved wooden launch ramp. */
function buildMapleRampTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#ecc079');
  grad.addColorStop(0.5, '#d89b4f');
  grad.addColorStop(1, '#ba7a36');
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 256);

  for (let i = 0; i < 16; i++) {
    const x = (i / 16) * 512;
    g.fillStyle = 'rgba(72,34,12,0.16)';
    g.fillRect(x, 0, 2, 256);
  }
  g.fillStyle = '#f2c96b';
  g.fillRect(0, 0, 512, 10);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Procedural delicate brass protective wire-mesh texture for the upper target side cages. */
function buildWireMeshTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(218, 174, 92, 0.55)';
  g.lineWidth = 2.2;
  const step = 16;
  for (let i = -128; i < 256; i += step) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 128, 128);
    g.stroke();
    g.beginPath();
    g.moveTo(i + 128, 0);
    g.lineTo(i, 128);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2.5);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Paint the angled burgundy/cream (or emerald/cream) Art Deco target board face with exact pocket openings & numbers. */
function buildTargetBoardTexture(style: SkeeCabinetFinishId): THREE.CanvasTexture {
  const W = 1024;
  const H = 1536;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;

  const isEmerald = style === 'cab-emerald';
  const primary = isEmerald ? '#0d3f31' : '#58131d';
  const accentDark = isEmerald ? '#07271e' : '#350910';
  const cream = '#f3e7cf';
  const gold = '#e8bd62';

  // Map board local (x in [-halfWidth, +halfWidth], s in [0, boardLength]) -> canvas (px, py)
  // Canvas y=0 is top of board (s = boardLength), y=H is bottom lip (s = 0)
  const toX = (x: number) => ((x + SKEE_LANE.halfWidth) / SKEE_LANE.width) * W;
  const toY = (s: number) => (1 - s / SKEE_LANE.boardLength) * H;
  const toRx = (r: number) => (r / SKEE_LANE.width) * W;
  const toRy = (r: number) => (r / SKEE_LANE.boardLength) * H;

  // Vintage painted wood background
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, accentDark);
  bg.addColorStop(0.28, primary);
  bg.addColorStop(0.75, primary);
  bg.addColorStop(1, accentDark);
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  // Subtle cream Art Deco sunburst lines radiating behind target rings
  g.save();
  g.strokeStyle = 'rgba(243, 231, 207, 0.1)';
  g.lineWidth = 4;
  g.strokeRect(22, 22, W - 44, H - 44);
  g.strokeStyle = 'rgba(232, 189, 98, 0.45)';
  g.lineWidth = 5;
  g.strokeRect(36, 36, W - 72, H - 72);
  g.restore();

  // Concentric painted ring bands from largest (20) to tightest (50)
  const bandColors: Record<string, string> = {
    '20': '#bfa37a',
    '30': isEmerald ? '#155945' : '#6c1b27',
    '40': '#cab086',
    '50': '#121318',
    '100L': '#0f121a',
    '100R': '#0f121a',
  };

  // Draw outer 20 -> 30 -> 40 -> 50 -> 100s in back-to-front order
  const order = ['20', '30', '40', '50', '100L', '100R'];
  for (const id of order) {
    const p = SKEE_POCKETS.find((q) => q.id === id)!;
    const cx = toX(p.x);
    const cy = toY(p.s);
    const rx = toRx(p.radius);
    const ry = toRy(p.radius);

    g.save();
    g.beginPath();
    g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    g.fillStyle = bandColors[id];
    g.fill();
    g.strokeStyle = gold;
    g.lineWidth = 8;
    g.stroke();
    g.restore();

    // Recessed dark pocket drop hole centered inside each pocket's capture zone (aimS)
    const holeY = toY(p.aimS);
    const holeRx = toRx(id === '100L' || id === '100R' ? 0.048 : id === '50' ? 0.052 : 0.046);
    const holeRy = toRy(id === '100L' || id === '100R' ? 0.048 : id === '50' ? 0.052 : 0.046);
    g.save();
    g.beginPath();
    g.ellipse(cx, holeY, holeRx, holeRy, 0, 0, Math.PI * 2);
    g.fillStyle = '#07080c';
    g.fill();
    g.strokeStyle = 'rgba(232,189,98,0.45)';
    g.lineWidth = 4;
    g.stroke();
    g.restore();
  }

  // Bottom 10-point trough opening + vintage "10" label
  g.save();
  g.beginPath();
  g.ellipse(toX(0), toY(0.18), toRx(0.085), toRy(0.055), 0, 0, Math.PI * 2);
  g.fillStyle = '#07080c';
  g.fill();
  g.strokeStyle = gold;
  g.lineWidth = 5;
  g.stroke();
  g.restore();

  // Crisp Art Deco painted point numerals positioned clearly above/below each pocket opening
  const drawNum = (txt: string, x: number, s: number, px: number, fill: string, stroke: string) => {
    g.save();
    g.font = `900 ${px}px Georgia, "Times New Roman", serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 7;
    g.strokeStyle = stroke;
    g.strokeText(txt, toX(x), toY(s));
    g.fillStyle = fill;
    g.fillText(txt, toX(x), toY(s));
    g.restore();
  };

  drawNum('100', -0.228, 1.145, 58, '#ffe082', '#171105');
  drawNum('100', 0.228, 1.145, 58, '#ffe082', '#171105');
  drawNum('50', 0, 1.148, 66, '#ffe082', '#171105');
  drawNum('40', 0, 0.902, 58, primary, '#fff7e5');
  drawNum('30', 0, 0.762, 62, '#ffe082', '#171105');
  drawNum('20', 0, 0.622, 64, primary, '#fff7e5');
  drawNum('10', 0, 0.37, 82, '#f5e8ce', '#171105');

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 12;
  return tex;
}

/** Paint the live Art Deco backlit Skee-Ball marquee header with Score, Ball Count, and Golden Tickets. */
function paintMarquee(
  canvas: HTMLCanvasElement,
  score: number,
  ballLabel: string,
  tickets: number,
  callout: string,
): void {
  const g = canvas.getContext('2d')!;
  const W = canvas.width;
  const H = canvas.height;

  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0a1226');
  bg.addColorStop(0.5, '#122245');
  bg.addColorStop(1, '#09101f');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  g.strokeStyle = '#ecc264';
  g.lineWidth = 5;
  g.strokeRect(10, 10, W - 20, H - 20);
  g.strokeStyle = 'rgba(116, 195, 255, 0.65)';
  g.lineWidth = 2;
  g.strokeRect(20, 20, W - 40, H - 40);

  // Title ribbon across top
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = 'rgba(105, 185, 255, 0.8)';
  g.shadowBlur = 12;
  g.fillStyle = '#fff5dc';
  g.font = '800 36px Georgia, "Times New Roman", serif';
  g.fillText(callout || 'BLUE LANTERN SKEE-BALL', W / 2, 54);
  g.shadowBlur = 0;

  // 3 backlit brass display windows: BALLS | SCORE | TICKETS
  const drawBox = (cx: number, w: number, label: string, val: string, valColor: string, size = 56) => {
    g.fillStyle = '#060a14';
    g.fillRect(cx - w / 2, 94, w, 126);
    g.strokeStyle = '#d4a24a';
    g.lineWidth = 3;
    g.strokeRect(cx - w / 2, 94, w, 126);
    g.fillStyle = '#9ec6f2';
    g.font = '700 18px Outfit, system-ui, sans-serif';
    g.fillText(label, cx, 118);
    g.fillStyle = valColor;
    g.font = `800 ${size}px Outfit, system-ui, sans-serif`;
    g.fillText(val, cx, 174);
  };

  drawBox(182, 260, 'BALLS', ballLabel, '#8cd0ff', 44);
  drawBox(512, 330, 'SCORE', String(score).padStart(3, '0'), '#ffd96a', 68);
  drawBox(842, 260, 'CLUB TICKETS', String(tickets), '#7ae6a8', 48);
}

/** Build turned wood / ivory / brass texture for Skee-Ball spheres so roll rotation is unmistakable. */
function buildSkeeBallTexture(finish: SkeeBallFinishId): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;

  const pal: Record<SkeeBallFinishId, [string, string, string]> = {
    'ball-maple': ['#dfb374', '#b87f42', '#70441a'],
    'ball-mahogany': ['#6a2318', '#42120b', '#9e452b'],
    'ball-ivory': ['#f2ead7', '#d8cba9', '#c99a3c'],
    'ball-gold': ['#d8aa45', '#9c6e1b', '#ffe694'],
  };
  const [base, grain, band] = pal[finish];
  g.fillStyle = base;
  g.fillRect(0, 0, 256, 128);

  // Turned wood grain rings
  for (let i = 0; i < 24; i++) {
    g.strokeStyle = grain;
    g.globalAlpha = 0.25;
    g.lineWidth = 1.5 + (i % 3);
    g.beginPath();
    const y = (i / 24) * 128;
    g.moveTo(0, y);
    for (let x = 0; x <= 256; x += 32) {
      g.lineTo(x, y + Math.sin(x * 0.05 + i) * 3);
    }
    g.stroke();
  }
  g.globalAlpha = 0.85;
  g.fillStyle = band;
  g.fillRect(0, 58, 256, 12);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Build exact lofted curved maple launch ramp matching physics rampProfile(z). */
function buildRampGeometry(): THREE.BufferGeometry {
  const segs = 20;
  const hw = SKEE_LANE.halfWidth;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const z = SKEE_LANE.rampStartZ + u * (SKEE_LANE.rampEndZ - SKEE_LANE.rampStartZ);
    const y = rampProfile(z).y;
    positions.push(-hw, y, z, hw, y, z);
    uvs.push(0, 1 - u, 1, 1 - u);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export interface SkeeAlleyHandle {
  venue: ParlorVenueHandle;
  ballMesh: THREE.Mesh;
  updateBall: (st: SkeeSim | { x: number; y: number; z: number; rollAngle?: number }) => void;
  updateAimArc: (pts: ReadonlyArray<{ x: number; y: number; z: number }>, visible: boolean) => void;
  updateMarquee: (score: number, ballLabel: string, tickets: number, callout?: string) => void;
  setBallsQueued: (count: number) => void;
  flashPocket: (pocketId: string, points: number) => void;
  setBallFinish: (finish: SkeeBallFinishId) => void;
  setCabinetFinish: (finish: SkeeCabinetFinishId) => void;
  stepVisuals: (dt: number) => void;
  dispose: () => void;
}

export async function createSkeeAlley(host: HTMLElement): Promise<SkeeAlleyHandle> {
  const venue = await createParlorVenue(host, {
    gameId: 'skee-ball',
    mood: 'alley',
    width: 7.4,
    length: 10.5,
    height: 3.6,
    floorY: -0.78,
    centerZ: -2.0,
    archOnFarWall: true,
    posters: true,
    chalkboard: {
      title: 'Blue Lantern Skee-Ball',
      subtitle: 'High Roller & 9-Ball Club',
      x: -3.64,
      y: 1.08,
      z: -2.1,
      ry: Math.PI / 2,
    },
    overheadLamps: [
      { x: 0, y: 2.05, z: -1.35, shadeColor: 0x0b4a2c, intensity: 18 },
      { x: 0, y: 2.05, z: -3.65, shadeColor: 0x103666, intensity: 22 },
    ],
  });

  const { scene, materials } = venue;
  const cab = new THREE.Group();
  scene.add(cab);

  const hw = SKEE_LANE.halfWidth; // 0.31
  const cabW = SKEE_LANE.width + 0.14; // 0.76

  // ---- Mahogany & Walnut Cabinet Base & Turned Legs (floorY = -0.78 to y = 0) ----
  const laneHull = new THREE.Mesh(new THREE.BoxGeometry(cabW, 0.24, 3.42), materials.darkWood);
  laneHull.position.set(0, -0.12, -1.52);
  laneHull.castShadow = true;
  laneHull.receiveShadow = true;
  cab.add(laneHull);

  // Target cabinet housing base under the angled board
  const targetBase = new THREE.Mesh(new THREE.BoxGeometry(cabW + 0.08, 1.05, 1.48), materials.darkWood);
  targetBase.position.set(0, -0.25, -3.86);
  targetBase.castShadow = true;
  cab.add(targetBase);

  // Turned walnut cabinet legs down to parlor floor
  const legGeo = new THREE.CylinderGeometry(0.038, 0.028, 0.64, 14);
  for (const lx of [-0.31, 0.31]) {
    for (const lz of [0.05, -1.6, -3.12]) {
      const leg = new THREE.Mesh(legGeo, materials.tableWood);
      leg.position.set(lx, -0.46, lz);
      cab.add(leg);
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.04, 0.05, 14), materials.brass);
      foot.position.set(lx, -0.755, lz);
      cab.add(foot);
    }
  }

  // Tufted burgundy leather front bumper rail at player stance
  const bumper = new THREE.Mesh(new THREE.BoxGeometry(cabW + 0.04, 0.12, 0.1), materials.leather);
  bumper.position.set(0, 0.02, 0.18);
  cab.add(bumper);
  const bumperTrim = new THREE.Mesh(new THREE.BoxGeometry(cabW + 0.05, 0.018, 0.106), materials.brass);
  bumperTrim.position.set(0, 0.082, 0.18);
  cab.add(bumperTrim);

  // ---- Cork Rolling Lane & Exact Curved Varnished Maple Launch Ramp ----
  const corkTex = buildCorkLaneTexture();
  const corkDeck = new THREE.Mesh(
    new THREE.PlaneGeometry(SKEE_LANE.width, 2.95),
    new THREE.MeshStandardMaterial({ map: corkTex, roughness: 0.72, metalness: 0.02 }),
  );
  corkDeck.rotation.x = -Math.PI / 2;
  corkDeck.position.set(0, 0.001, -1.325);
  corkDeck.receiveShadow = true;
  cab.add(corkDeck);

  const rampTex = buildMapleRampTexture();
  const rampGeo = buildRampGeometry();
  const rampMesh = new THREE.Mesh(
    rampGeo,
    new THREE.MeshPhysicalMaterial({
      map: rampTex,
      roughness: 0.24,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
      side: THREE.DoubleSide,
    }),
  );
  rampMesh.receiveShadow = true;
  cab.add(rampMesh);

  // Solid wooden underside wedge below the ramp so it has architectural heft
  const rampBlock = new THREE.Mesh(new THREE.BoxGeometry(SKEE_LANE.width, 0.14, 0.35), materials.tableWood);
  rampBlock.position.set(0, 0.04, -2.98);
  cab.add(rampBlock);

  // ---- Mahogany & Brushed-Brass Side Rails (authentic bank-shot rails!) ----
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.16, 3.42), materials.tableWood);
    wall.position.set(side * (hw + 0.034), 0.065, -1.52);
    wall.castShadow = true;
    cab.add(wall);

    const brassCap = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.02, 3.42), materials.brass);
    brassCap.position.set(side * (hw + 0.034), 0.15, -1.52);
    cab.add(brassCap);

    // Inner gleaming brass banking bumper rail facing the rolling ball
    const innerBankRail = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.045, 3.25), materials.brass);
    innerBankRail.position.set(side * (hw + 0.002), 0.04, -1.56);
    cab.add(innerBankRail);
  }

  // ---- Angled Target Board Face (30° tilt) + Raised 3D Brass Rings + Glowing LED Halos ----
  let targetTex = buildTargetBoardTexture('cab-burgundy');
  const targetMat = new THREE.MeshStandardMaterial({
    map: targetTex,
    roughness: 0.86,
    metalness: 0.02,
  });

  // Orient target board group cleanly in board local coordinates!
  // Local +X = world +X; local +Y = up the board slope (s); local +Z = outward normal N!
  // Verify rotation: rotateX(-PI/2 + 30° = -60°):
  // local (0, 1, 0) -> (0, cos(-60°), sin(-60°)) = (0, 0.5, -0.866) = (0, BOARD_SIN, -BOARD_COS) ✓
  // local (0, 0, 1) -> (0, -sin(-60°), cos(-60°)) = (0, 0.866, 0.5) = (0, BOARD_COS, BOARD_SIN) ✓
  const boardGroup = new THREE.Group();
  boardGroup.position.set(0, SKEE_LANE.boardStartY, SKEE_LANE.boardStartZ);
  boardGroup.rotation.x = -Math.PI / 2 + SKEE_LANE.boardTiltRad;

  const boardPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(SKEE_LANE.width, SKEE_LANE.boardLength),
    targetMat,
  );
  boardPlane.position.set(0, SKEE_LANE.boardLength / 2, 0);
  boardPlane.receiveShadow = true;
  boardGroup.add(boardPlane);

  // Raised 3D gleaming brass rings & flashing LED pocket halo accents
  const pocketHalos = new Map<string, { mat: THREE.MeshBasicMaterial; flash: number; baseOpacity: number }>();

  for (const p of SKEE_POCKETS) {
    // Gleaming raised brass torus rim sitting proud on the angled board
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(p.radius, 0.012, 12, 40),
      materials.brass,
    );
    rim.position.set(p.x, p.s, 0.014);
    boardGroup.add(rim);

    // Subtle glowing LED accent ring tucked just inside the brass lip
    const haloColor = p.isCorner100 ? 0x6dd6ff : p.points === 50 ? 0xffdf6b : 0xffbe63;
    const baseOpacity = p.isCorner100 ? 0.55 : p.points === 50 ? 0.45 : 0.22;
    const haloMat = new THREE.MeshBasicMaterial({
      color: haloColor,
      transparent: true,
      opacity: baseOpacity,
      depthWrite: false,
    });
    const halo = new THREE.Mesh(
      new THREE.RingGeometry(p.radius - 0.018, p.radius - 0.005, 36),
      haloMat,
    );
    halo.position.set(p.x, p.s, 0.006);
    boardGroup.add(halo);
    pocketHalos.set(p.id, { mat: haloMat, flash: 0, baseOpacity });
  }

  // 10-point apron trough flash halo
  const halo10Mat = new THREE.MeshBasicMaterial({
    color: 0xffd27a,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
  });
  const halo10 = new THREE.Mesh(new THREE.RingGeometry(0.068, 0.088, 28), halo10Mat);
  halo10.position.set(0, 0.18, 0.006);
  boardGroup.add(halo10);
  pocketHalos.set('10', { mat: halo10Mat, flash: 0, baseOpacity: 0.16 });

  // Cushioned leather top backboard bumper above the 100-point pockets
  const topPad = new THREE.Mesh(new THREE.BoxGeometry(SKEE_LANE.width + 0.04, 0.08, 0.14), materials.leather);
  topPad.position.set(0, SKEE_LANE.boardLength + 0.03, 0.06);
  boardGroup.add(topPad);

  cab.add(boardGroup);

  // ---- Protective Brass Wire-Mesh Side Cages & Backlit Art Deco Marquee Hood ----
  const wireTex = buildWireMeshTexture();
  const wireMat = new THREE.MeshBasicMaterial({
    map: wireTex,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  for (const side of [-1, 1]) {
    // Mahogany vertical posts framing the upper target cage
    const frontPost = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.05, 0.05), materials.darkWood);
    frontPost.position.set(side * (hw + 0.04), 0.62, -3.18);
    cab.add(frontPost);

    const backPost = new THREE.Mesh(new THREE.BoxGeometry(0.065, 1.56, 0.065), materials.darkWood);
    backPost.position.set(side * (hw + 0.04), 0.88, -4.52);
    cab.add(backPost);

    // Angled brass hood strut connecting front post to top marquee
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.46, 10), materials.brass);
    strut.position.set(side * (hw + 0.04), 1.32, -3.85);
    strut.rotation.x = Math.PI / 2 - 0.34;
    cab.add(strut);

    // Delicate woven brass protective cage panel along each side of the target zone
    const meshPanel = new THREE.Mesh(new THREE.PlaneGeometry(1.34, 0.92), wireMat);
    meshPanel.position.set(side * (hw + 0.025), 0.74, -3.85);
    meshPanel.rotation.y = side * (Math.PI / 2);
    cab.add(meshPanel);
  }

  // Warm interior target-board showcase light
  const boardLight = new THREE.PointLight(0xffe7bd, 4.4, 4.8, 1.4);
  boardLight.position.set(0, 1.24, -3.72);
  scene.add(boardLight);

  // ---- Backlit Art Deco Marquee Header Display ----
  const marqueeCanvas = document.createElement('canvas');
  marqueeCanvas.width = 1024;
  marqueeCanvas.height = 256;
  const marqueeTex = new THREE.CanvasTexture(marqueeCanvas);
  marqueeTex.colorSpace = THREE.SRGBColorSpace;
  marqueeTex.anisotropy = 8;

  const marqueeBox = new THREE.Mesh(new THREE.BoxGeometry(cabW + 0.14, 0.44, 0.16), materials.darkWood);
  marqueeBox.position.set(0, 1.44, -4.52);
  cab.add(marqueeBox);

  const marqueeBrass = new THREE.Mesh(new THREE.BoxGeometry(cabW + 0.16, 0.025, 0.18), materials.brass);
  marqueeBrass.position.set(0, 1.66, -4.52);
  cab.add(marqueeBrass);

  // Signature Blue Lantern cobalt neon crown bar atop marquee
  const neonCrown = new THREE.Mesh(
    new THREE.BoxGeometry(cabW + 0.06, 0.022, 0.03),
    new THREE.MeshBasicMaterial({ color: 0x6cc6ff }),
  );
  neonCrown.position.set(0, 1.69, -4.44);
  cab.add(neonCrown);

  const marqueeFace = new THREE.Mesh(
    new THREE.PlaneGeometry(cabW + 0.04, 0.36),
    new THREE.MeshBasicMaterial({ map: marqueeTex }),
  );
  marqueeFace.position.set(0, 1.44, -4.435);
  cab.add(marqueeFace);

  // ---- Side Wooden Ball Return Rail Holding Remaining Queued Wooden Balls ----
  const returnTrack = new THREE.Group();
  const trackRail = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.04, 1.85), materials.tableWood);
  trackRail.position.set(hw + 0.095, 0.06, -0.95);
  trackRail.rotation.x = -0.04;
  returnTrack.add(trackRail);

  for (const ox of [-0.048, 0.048]) {
    const lip = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.06, 1.85), materials.brass);
    lip.position.set(hw + 0.095 + ox, 0.09, -0.95);
    lip.rotation.x = -0.04;
    returnTrack.add(lip);
  }
  cab.add(returnTrack);

  // ---- Active Skee-Ball Sphere + 9 Queued Return-Rail Balls ----
  const ballGeo = new THREE.SphereGeometry(SKEE_LANE.ballRadius, 28, 20);
  const ballTexCache = new Map<SkeeBallFinishId, THREE.CanvasTexture>();
  const getBallTex = (id: SkeeBallFinishId) => {
    let t = ballTexCache.get(id);
    if (!t) {
      t = buildSkeeBallTexture(id);
      ballTexCache.set(id, t);
    }
    return t;
  };
  const ballMat = new THREE.MeshPhysicalMaterial({
    map: getBallTex('ball-maple'),
    roughness: 0.24,
    metalness: 0.06,
    clearcoat: 0.75,
    clearcoatRoughness: 0.14,
  });

  const ballMesh = new THREE.Mesh(ballGeo, ballMat);
  ballMesh.castShadow = true;
  ballMesh.position.set(0, SKEE_LANE.ballRadius, 0);
  cab.add(ballMesh);

  const queuedBalls: THREE.Mesh[] = [];
  for (let i = 0; i < 9; i++) {
    const qb = new THREE.Mesh(ballGeo, ballMat);
    const zPos = -0.14 - i * 0.092;
    const yPos = 0.095 + i * 0.0038;
    qb.position.set(hw + 0.095, yPos, zPos);
    qb.rotation.set(i * 0.6, i * 0.9, 0.3);
    cab.add(qb);
    queuedBalls.push(qb);
  }

  // ---- Smooth Dotted Parabolic Aim Arc Guide ----
  const aimDots: THREE.Mesh[] = [];
  const aimDotGeo = new THREE.SphereGeometry(0.011, 10, 8);
  const aimDotMat = new THREE.MeshBasicMaterial({
    color: 0xf7d265,
    transparent: true,
    opacity: 0.72,
  });
  for (let i = 0; i < 24; i++) {
    const dot = new THREE.Mesh(aimDotGeo, aimDotMat);
    dot.visible = false;
    cab.add(dot);
    aimDots.push(dot);
  }

  // ---- Celebratory Golden Particle Bursts on 50 & 100 Drops ----
  const sparkCount = 44;
  const sparkGeo = new THREE.OctahedronGeometry(0.016, 0);
  const sparkGoldMat = new THREE.MeshBasicMaterial({ color: 0xffe066 });
  const sparkCyanMat = new THREE.MeshBasicMaterial({ color: 0x76d4ff });
  const sparks: Array<{
    mesh: THREE.Mesh;
    vx: number;
    vy: number;
    vz: number;
    life: number;
    maxLife: number;
  }> = [];
  for (let i = 0; i < sparkCount; i++) {
    const m = new THREE.Mesh(sparkGeo, i % 3 === 0 ? sparkCyanMat : sparkGoldMat);
    m.visible = false;
    cab.add(m);
    sparks.push({ mesh: m, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1 });
  }

  const spawnBurstAt = (x: number, y: number, z: number, big: boolean) => {
    const count = big ? sparkCount : Math.floor(sparkCount * 0.55);
    for (let i = 0; i < sparkCount; i++) {
      const sp = sparks[i];
      if (i >= count) {
        sp.life = 0;
        sp.mesh.visible = false;
        continue;
      }
      const a = Math.random() * Math.PI * 2;
      const spd = (big ? 0.9 : 0.6) + Math.random() * 1.4;
      sp.mesh.position.set(x, y + 0.03, z + 0.04);
      sp.vx = Math.cos(a) * spd;
      sp.vy = 0.9 + Math.random() * (big ? 1.8 : 1.1);
      sp.vz = 0.25 + Math.random() * 0.9;
      sp.maxLife = 0.7 + Math.random() * 0.45;
      sp.life = sp.maxLife;
      sp.mesh.visible = true;
      sp.mesh.scale.setScalar(1);
    }
  };

  return {
    venue,
    ballMesh,
    updateBall(st) {
      ballMesh.position.set(st.x, st.y, st.z);
      ballMesh.rotation.set(-(st.rollAngle ?? 0), 0, 0);
    },
    updateAimArc(pts, visible) {
      if (!visible || pts.length < 2) {
        for (const d of aimDots) d.visible = false;
        return;
      }
      for (let i = 0; i < aimDots.length; i++) {
        const idx = Math.min(pts.length - 1, Math.round((i / (aimDots.length - 1)) * (pts.length - 1)));
        const p = pts[idx];
        const d = aimDots[i];
        d.position.set(p.x, p.y, p.z);
        const fade = 1 - i / (aimDots.length + 4);
        d.scale.setScalar(0.65 + fade * 0.55);
        d.visible = true;
      }
    },
    updateMarquee(score, ballLabel, tickets, callout = '') {
      paintMarquee(marqueeCanvas, score, ballLabel, tickets, callout);
      marqueeTex.needsUpdate = true;
    },
    setBallsQueued(count) {
      const n = Math.max(0, Math.min(queuedBalls.length, count));
      queuedBalls.forEach((b, idx) => {
        b.visible = idx < n;
      });
    },
    flashPocket(pocketId, points) {
      const h = pocketHalos.get(pocketId);
      if (h) h.flash = 1.0;
      const spec = SKEE_POCKETS.find((p) => p.id === pocketId);
      if (points >= 50) {
        const worldPos = spec
          ? boardLocalToWorld(spec.x, spec.aimS, 0.04)
          : boardLocalToWorld(0, 0.85, 0.04);
        spawnBurstAt(worldPos.x, worldPos.y, worldPos.z, points >= 100);
      }
    },
    setBallFinish(finish) {
      ballMat.map = getBallTex(finish);
      ballMat.metalness = finish === 'ball-gold' ? 0.72 : 0.06;
      ballMat.roughness = finish === 'ball-gold' ? 0.24 : 0.26;
      ballMat.needsUpdate = true;
    },
    setCabinetFinish(finish) {
      targetTex.dispose();
      targetTex = buildTargetBoardTexture(finish);
      targetMat.map = targetTex;
      targetMat.needsUpdate = true;
    },
    stepVisuals(dt) {
      // Decay pocket LED flashes smoothly
      pocketHalos.forEach((h) => {
        if (h.flash > 0) {
          h.flash = Math.max(0, h.flash - dt * 1.4);
          h.mat.opacity = Math.min(1, h.baseOpacity + h.flash * 0.85);
        } else {
          h.mat.opacity = h.baseOpacity;
        }
      });

      // Step celebratory golden sparks
      for (const sp of sparks) {
        if (sp.life <= 0) continue;
        sp.life -= dt;
        if (sp.life <= 0) {
          sp.mesh.visible = false;
          continue;
        }
        sp.vy -= 4.8 * dt;
        sp.mesh.position.x += sp.vx * dt;
        sp.mesh.position.y += sp.vy * dt;
        sp.mesh.position.z += sp.vz * dt;
        sp.mesh.rotation.x += dt * 8;
        sp.mesh.rotation.y += dt * 6;
        sp.mesh.scale.setScalar(Math.max(0.01, sp.life / sp.maxLife));
      }
    },
    dispose() {
      corkTex.dispose();
      rampTex.dispose();
      wireTex.dispose();
      targetTex.dispose();
      marqueeTex.dispose();
      ballTexCache.forEach((t) => t.dispose());
      venue.dispose();
    },
  };
}
