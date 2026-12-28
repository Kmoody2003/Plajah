// 3D Boutique Blue Lantern Lanes Bowling Alley scene builder.
// Built inside the shared Blue Lantern parlor venue with 39-board oiled maple texture,
// Art Deco overhead masking unit, live 10-frame retro-club scoreboard, lathe-turned pins,
// mechanical sweep bar, ball return hood, and swirled clearcoat urethane balls.

import * as THREE from 'three';
import {
  BOWLING_LANE,
  PIN_POSITIONS,
  type BowlingBallState,
  type BowlingPin,
  type BowlingScoreboard,
} from '../../../playkit/physics/bowling';
import { createParlorVenue, type ParlorVenueHandle } from '../../../playkit/tabletop/parlorKit';

export type BallFinishId = 'ball-midnight' | 'ball-amber' | 'ball-emerald' | 'ball-gold';
export type LaneFinishId = 'lane-honey' | 'lane-mahogany';

interface BallPalette {
  base: string;
  swirl1: string;
  swirl2: string;
  sparkle: string;
}

const BALL_PALETTES: Record<BallFinishId, BallPalette> = {
  'ball-midnight': { base: '#0c1d3d', swirl1: '#2359a8', swirl2: '#7ec8ff', sparkle: '#d9ecff' },
  'ball-amber': { base: '#571911', swirl1: '#b84b18', swirl2: '#f2b149', sparkle: '#ffe4a8' },
  'ball-emerald': { base: '#083226', swirl1: '#157a55', swirl2: '#6de0a8', sparkle: '#f4d170' },
  'ball-gold': { base: '#191410', swirl1: '#a87c24', swirl2: '#f6d16b', sparkle: '#fff2be' },
};

/** Generate high-res 512x2048 procedural 39-board oiled maple (or smoked walnut) bowling lane texture. */
function buildLaneTextures(style: LaneFinishId): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const W = 512;
  const H = 2048;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;

  const isDark = style === 'lane-mahogany';
  const boards = 39;
  const bw = W / boards;

  // Deterministic PRNG for wood boards & grain
  let seed = isDark ? 9137 : 4219;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;

  // Lane geometry spans Z from +4.2 (approach) to -19.4 (pin deck end): total 23.6 m
  // Texture V=0 (top of canvas, y=0) -> Z = -19.4 (pin deck), V=1 (bottom of canvas, y=H) -> Z = +4.2 (approach)
  const zToCanvasY = (z: number) => ((z - -19.4) / (4.2 - -19.4)) * H;

  for (let b = 0; b < boards; b++) {
    const x0 = b * bw;
    const tone = rand();
    const r = isDark
      ? Math.round(92 + tone * 34)
      : Math.round(196 + tone * 36);
    const gr = isDark
      ? Math.round(54 + tone * 24)
      : Math.round(142 + tone * 32);
    const bl = isDark
      ? Math.round(32 + tone * 16)
      : Math.round(78 + tone * 24);
    g.fillStyle = `rgb(${r},${gr},${bl})`;
    g.fillRect(x0, 0, Math.ceil(bw) + 1, H);

    // Longitudinal wood grain streaks per board
    for (let k = 0; k < 10; k++) {
      const gx = x0 + rand() * bw;
      g.strokeStyle =
        rand() < 0.65
          ? `rgba(42,20,8,${0.06 + rand() * 0.11})`
          : `rgba(255,224,168,${0.05 + rand() * 0.08})`;
      g.lineWidth = 0.7 + rand() * 1.4;
      g.beginPath();
      g.moveTo(gx, 0);
      for (let y = 0; y <= H; y += 128) {
        g.lineTo(gx + Math.sin(y * 0.008 + b * 1.7 + k) * 1.6, y);
      }
      g.stroke();
    }

    // Subtle butt joints & board seams
    g.fillStyle = 'rgba(28,12,4,0.28)';
    g.fillRect(x0, 0, 1, H);
    const jointY = rand() * H;
    g.fillStyle = 'rgba(36,16,6,0.22)';
    g.fillRect(x0, jointY, bw, 1.5);
  }

  // Subtle oiled lane shimmer band (z: 0 to -12m) vs dry satin backend
  const oilTopY = zToCanvasY(BOWLING_LANE.oilEndZ);
  const foulY = zToCanvasY(BOWLING_LANE.foulLineZ);
  const oilGrad = g.createLinearGradient(0, oilTopY - 80, 0, foulY);
  oilGrad.addColorStop(0, 'rgba(255,244,218,0)');
  oilGrad.addColorStop(0.25, 'rgba(255,246,224,0.08)');
  oilGrad.addColorStop(1, 'rgba(255,248,230,0.11)');
  g.fillStyle = oilGrad;
  g.fillRect(0, oilTopY - 80, W, foulY - oilTopY + 80);

  // Darker hardwood edge gutters / pin-deck highlight apron
  const deckY = zToCanvasY(-17.8);
  g.fillStyle = isDark ? 'rgba(255,215,150,0.06)' : 'rgba(255,244,220,0.12)';
  g.fillRect(0, 0, W, deckY);

  // Subtle inlaid pin spot markers on pin deck
  for (const p of PIN_POSITIONS) {
    const px = ((p.x + BOWLING_LANE.halfWidth) / BOWLING_LANE.width) * W;
    const py = zToCanvasY(p.z);
    g.fillStyle = 'rgba(32,16,6,0.38)';
    g.beginPath();
    g.arc(px, py, 4.5, 0, Math.PI * 2);
    g.fill();
  }

  // Crisp black foul line with brushed brass hairline trim at z = 0
  g.fillStyle = '#141214';
  g.fillRect(0, foulY - 7, W, 14);
  g.fillStyle = '#d4a24a';
  g.fillRect(0, foulY - 9, W, 2);
  g.fillRect(0, foulY + 7, W, 2);

  // 7 Regulation Rangefinder Aiming Arrows (~15 ft / -4.57 m) in chevron formation
  const arrowBoards = [5, 10, 15, 20, 25, 30, 35]; // 1-indexed board centers across 39 boards
  arrowBoards.forEach((brd, idx) => {
    const cx = ((brd - 0.5) / boards) * W;
    const chevronOffsetZ = Math.abs(idx - 3) * 0.28;
    const cy = zToCanvasY(-4.57 + chevronOffsetZ);
    g.save();
    g.translate(cx, cy);
    g.fillStyle = '#181414';
    g.beginPath();
    g.moveTo(0, -34);
    g.lineTo(10, 16);
    g.lineTo(0, 6);
    g.lineTo(-10, 16);
    g.closePath();
    g.fill();
    g.strokeStyle = '#e2b65c';
    g.lineWidth = 1.6;
    g.stroke();
    g.restore();
  });

  // 7 Down-lane foul-line sighting dots (z = -2.1 m) + Approach stance dots (z = +0.45 m & +3.2 m)
  const drawDots = (zPos: number, radius: number, color: string) => {
    const cy = zToCanvasY(zPos);
    for (const brd of arrowBoards) {
      const cx = ((brd - 0.5) / boards) * W;
      g.fillStyle = color;
      g.beginPath();
      g.arc(cx, cy, radius, 0, Math.PI * 2);
      g.fill();
    }
  };
  drawDots(-2.1, 4.2, '#1e1918');
  drawDots(0.45, 4.5, '#1e1918');
  drawDots(2.6, 5.2, '#1e1918');

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 16;

  // Paired roughness map: ultra-glossy oil zone (dark) -> satin dry backend (brighter)
  const rc = document.createElement('canvas');
  rc.width = 128;
  rc.height = 512;
  const rg = rc.getContext('2d')!;
  const ryOil = (oilTopY / H) * 512;
  const ryFoul = (foulY / H) * 512;
  rg.fillStyle = '#525252'; // approach / dry backend satin
  rg.fillRect(0, 0, 128, 512);
  const rGrad = rg.createLinearGradient(0, ryOil - 18, 0, ryFoul);
  rGrad.addColorStop(0, '#505050');
  rGrad.addColorStop(0.22, '#222222'); // slick oiled maple!
  rGrad.addColorStop(0.95, '#1e1e1e');
  rGrad.addColorStop(1, '#444444');
  rg.fillStyle = rGrad;
  rg.fillRect(0, ryOil - 18, 128, ryFoul - ryOil + 18);

  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.colorSpace = THREE.NoColorSpace;

  return { map, roughnessMap };
}

/** Generate glossy white-maple pin texture with twin crimson neck stripes & Blue Lantern gold crest. */
function buildPinTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const g = c.getContext('2d')!;

  // Warm ivory lacquer maple body
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#fffdf7');
  grad.addColorStop(0.4, '#f7f1e3');
  grad.addColorStop(0.85, '#eee4cf');
  grad.addColorStop(1, '#dfd2b8');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 512);

  // Twin iconic crimson neck rings (LatheGeometry V=0 at bottom, V=1 at top -> canvas Y=0 is top!)
  g.fillStyle = '#b91c28';
  g.fillRect(0, 118, 256, 22);
  g.fillRect(0, 152, 256, 22);

  // Delicate Blue Lantern gold accent line between neck bands
  g.fillStyle = '#d9a441';
  g.fillRect(0, 143, 256, 6);

  // Subtle bottom wear base band
  g.fillStyle = '#ccbda0';
  g.fillRect(0, 496, 256, 16);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Build swirled pearl/urethane bowling ball texture with authentic 3-hole bowling grip so spin reads clearly! */
function buildBallTexture(finish: BallFinishId): THREE.CanvasTexture {
  const pal = BALL_PALETTES[finish];
  const W = 512;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;

  g.fillStyle = pal.base;
  g.fillRect(0, 0, W, H);

  // Layered flowing reactive pearl marble ribbons
  for (let i = 0; i < 42; i++) {
    const y0 = (i / 42) * H;
    g.strokeStyle = i % 2 === 0 ? pal.swirl1 : pal.swirl2;
    g.globalAlpha = 0.22 + (i % 5) * 0.08;
    g.lineWidth = 4 + (i % 4) * 5;
    g.beginPath();
    for (let x = 0; x <= W; x += 16) {
      const t = (x / W) * Math.PI * 2;
      const y =
        y0 +
        Math.sin(t * 2 + i * 0.7) * 26 +
        Math.cos(t * 3 - i * 0.4) * 14;
      if (x === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }

  // Pearl metallic micro-flake highlights
  g.globalAlpha = 0.55;
  let s = finish.length * 911;
  const rand = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  g.fillStyle = pal.sparkle;
  for (let i = 0; i < 240; i++) {
    g.fillRect(rand() * W, rand() * H, 2, 2);
  }
  g.globalAlpha = 1;

  // Classic 3-hole bowling grip (2 fingers + thumb) near equatorial belt so roll/hook rotation pops visually
  const drawHole = (x: number, y: number, r: number) => {
    g.fillStyle = '#07080a';
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.25)';
    g.lineWidth = 2;
    g.stroke();
  };
  drawHole(242, 108, 9);
  drawHole(270, 108, 9);
  drawHole(256, 152, 11.5);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/** Paint the Art Deco backlit "BLUE LANTERN LANES" masking unit marquee banner. */
function buildMarqueeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 192;
  const g = c.getContext('2d')!;

  const bg = g.createLinearGradient(0, 0, 0, 192);
  bg.addColorStop(0, '#0a152e');
  bg.addColorStop(0.5, '#112854');
  bg.addColorStop(1, '#091124');
  g.fillStyle = bg;
  g.fillRect(0, 0, 1024, 192);

  // Art Deco gold double border & geometric corner rays
  g.strokeStyle = '#f2c96b';
  g.lineWidth = 4;
  g.strokeRect(14, 14, 996, 164);
  g.strokeStyle = 'rgba(116,192,255,0.75)';
  g.lineWidth = 2;
  g.strokeRect(24, 24, 976, 144);

  // Decorative side sunbursts
  for (const cx of [118, 906]) {
    g.save();
    g.translate(cx, 96);
    g.strokeStyle = 'rgba(242,201,107,0.75)';
    g.lineWidth = 2.5;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      g.beginPath();
      g.moveTo(Math.cos(a) * 16, Math.sin(a) * 16);
      g.lineTo(Math.cos(a) * 44, Math.sin(a) * 44);
      g.stroke();
    }
    g.fillStyle = '#79c2ff';
    g.beginPath();
    g.arc(0, 0, 14, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = 'rgba(104, 186, 255, 0.9)';
  g.shadowBlur = 18;
  g.fillStyle = '#fff5da';
  g.font = '800 58px Georgia, "Times New Roman", serif';
  g.fillText('BLUE LANTERN LANES', 512, 82);

  g.shadowBlur = 8;
  g.fillStyle = '#8fd0ff';
  g.font = '600 21px Outfit, system-ui, sans-serif';
  g.fillText('EST. 1938  ·  BOUTIQUE MAPLE ALLEYS  ·  LANE 02', 512, 138);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Paint the live 10-frame backlit retro-club overhead scoreboard canvas. */
function paintOverheadScoreboard(
  canvas: HTMLCanvasElement,
  rows: Array<{ name: string; board: BowlingScoreboard; active: boolean }>,
  bannerNote: string,
): void {
  const g = canvas.getContext('2d')!;
  const W = canvas.width;
  const H = canvas.height;

  // Deep backlit cobalt-ebony glass panel
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0a1020');
  bg.addColorStop(1, '#10182b');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  g.strokeStyle = '#d8a64e';
  g.lineWidth = 4;
  g.strokeRect(4, 4, W - 8, H - 8);

  // Header row (frame numbers 1..10 + TOTAL)
  const nameW = 148;
  const totalW = 104;
  const frameAreaW = W - nameW - totalW - 16;
  const maxFrames = rows[0]?.board.frames.length || 10;
  const fw = frameAreaW / maxFrames;

  g.fillStyle = 'rgba(242,201,107,0.14)';
  g.fillRect(8, 8, W - 16, 36);

  g.font = '700 18px Outfit, system-ui, sans-serif';
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.fillStyle = '#f2c96b';
  g.fillText(bannerNote || 'LANE 02 · LIVE FRAME SHEET', 18, 26);

  g.textAlign = 'center';
  g.fillStyle = '#a8c8f0';
  g.font = '700 16px Outfit, system-ui, sans-serif';
  for (let f = 0; f < maxFrames; f++) {
    g.fillText(String(f + 1), nameW + f * fw + fw / 2, 26);
  }
  g.fillStyle = '#f2c96b';
  g.fillText('TOTAL', W - totalW / 2 - 6, 26);

  // Player rows (up to 2)
  const rowH = (H - 52) / Math.max(1, rows.length);
  rows.forEach((row, rIdx) => {
    const y0 = 46 + rIdx * rowH;
    g.fillStyle = row.active ? 'rgba(242, 201, 107, 0.11)' : 'rgba(255, 255, 255, 0.025)';
    g.fillRect(8, y0, W - 16, rowH - 4);

    // Name column
    g.textAlign = 'left';
    g.fillStyle = row.active ? '#f6d67a' : '#d6d0c4';
    g.font = '700 22px Outfit, system-ui, sans-serif';
    g.fillText(row.name.slice(0, 10), 18, y0 + rowH * 0.5);

    // Frame boxes
    row.board.frames.forEach((fr, fIdx) => {
      const fx = nameW + fIdx * fw;
      const isCurr = row.active && fIdx === row.board.currentFrame && !row.board.isGameOver;
      g.strokeStyle = isCurr ? '#f2c94c' : 'rgba(165,198,242,0.28)';
      g.lineWidth = isCurr ? 2.5 : 1.2;
      g.strokeRect(fx + 1, y0 + 2, fw - 2, rowH - 8);

      // Small roll sub-boxes along top half
      const slots = fIdx === maxFrames - 1 ? 3 : 2;
      const sw = (fw - 4) / slots;
      const boxH = (rowH - 8) * 0.44;
      g.font = '800 17px Outfit, system-ui, sans-serif';
      g.textAlign = 'center';
      for (let s = 0; s < slots; s++) {
        const sx = fx + 2 + s * sw;
        g.strokeStyle = 'rgba(165,198,242,0.2)';
        g.lineWidth = 1;
        g.strokeRect(sx, y0 + 2, sw, boxH);
        const sym = fr.symbols[s] ?? '';
        g.fillStyle = sym === 'X' ? '#f2c94c' : sym === '/' ? '#7dd4ff' : '#f2ede2';
        g.fillText(sym, sx + sw / 2, y0 + 2 + boxH * 0.54);
      }

      // Cumulative frame score along lower half
      if (fr.cumulative !== null) {
        g.fillStyle = '#ffffff';
        g.font = '800 23px Outfit, system-ui, sans-serif';
        g.fillText(String(fr.cumulative), fx + fw / 2, y0 + boxH + (rowH - boxH - 6) * 0.52);
      }
    });

    // Total score cell
    g.fillStyle = row.active ? '#f6d67a' : '#ffffff';
    g.font = '800 36px Outfit, system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText(String(row.board.totalScore), W - totalW / 2 - 6, y0 + rowH * 0.52);
  });
}

/** Build regulation bottle-shaped white maple pin mesh using LatheGeometry. */
function buildPinGeometry(): THREE.LatheGeometry {
  // Exact regulation proportions scaled to pinHeight = 0.381 m, belly radius = 0.060 m
  const pts: Array<[number, number]> = [
    [0.0, 0.0],
    [0.0285, 0.0],
    [0.036, 0.028],
    [0.049, 0.068],
    [0.059, 0.105],
    [0.060, 0.132],
    [0.056, 0.165],
    [0.045, 0.205],
    [0.031, 0.245],
    [0.0235, 0.275],
    [0.024, 0.302],
    [0.031, 0.332],
    [0.0325, 0.354],
    [0.026, 0.371],
    [0.014, 0.379],
    [0.0, 0.381],
  ];
  return new THREE.LatheGeometry(
    pts.map(([r, y]) => new THREE.Vector2(r, y)),
    26,
  );
}

export interface BowlingAlleyHandle {
  venue: ParlorVenueHandle;
  ballMesh: THREE.Mesh;
  pinMeshes: THREE.Mesh[];
  aimRibbon: THREE.Mesh;
  updateBall: (state: BowlingBallState | { x: number; y: number; z: number; rollAngle?: number; sideAngle?: number }) => void;
  updatePins: (pins: readonly BowlingPin[]) => void;
  updateAimRibbon: (pts: ReadonlyArray<{ x: number; z: number; gutter: boolean }>, visible: boolean) => void;
  updateOverheadScoreboard: (
    rows: Array<{ name: string; board: BowlingScoreboard; active: boolean }>,
    bannerNote?: string,
  ) => void;
  setSweepProgress: (p: number) => void;
  setBallFinish: (finish: BallFinishId) => void;
  setLaneFinish: (finish: LaneFinishId) => void;
  triggerCelebration: (isStrike: boolean) => void;
  stepVisuals: (dt: number) => void;
  dispose: () => void;
}

export async function createBowlingAlley(host: HTMLElement): Promise<BowlingAlleyHandle> {
  const venue = await createParlorVenue(host, {
    gameId: 'bowling',
    mood: 'alley',
    width: 9.2,
    length: 30,
    height: 3.8,
    floorY: 0,
    centerZ: -8.5,
    archOnFarWall: false,
    posters: true,
    chalkboard: {
      title: 'Blue Lantern Lanes',
      subtitle: 'High Series & House Match',
      x: 4.54,
      y: 1.9,
      z: -3.4,
      ry: -Math.PI / 2,
    },
    overheadLamps: [
      { x: 0, y: 2.85, z: -2.0, shadeColor: 0x0b4a2c, intensity: 22 },
      { x: 0, y: 2.85, z: -9.5, shadeColor: 0x103666, intensity: 20 },
      { x: 0, y: 2.85, z: -16.8, shadeColor: 0x0b4a2c, intensity: 24 },
    ],
  });

  const { scene, materials } = venue;
  const alleyGroup = new THREE.Group();
  scene.add(alleyGroup);

  // ---- Oiled Honey-Maple Lanes (active center + 2 neighboring lanes for boutique alley depth) ----
  let laneTexPack = buildLaneTextures('lane-honey');
  const laneMat = new THREE.MeshPhysicalMaterial({
    map: laneTexPack.map,
    roughnessMap: laneTexPack.roughnessMap,
    roughness: 0.9,
    metalness: 0.04,
    clearcoat: 0.95,
    clearcoatRoughness: 0.14,
  });

  const gutterMat = new THREE.MeshStandardMaterial({
    color: 0x16171d,
    roughness: 0.36,
    metalness: 0.25,
  });

  const laneLen = 23.6; // Z: +4.2 to -19.4
  const laneCenterZ = (4.2 + -19.4) / 2; // -7.6
  const laneOffsets = [0, -2.28, 2.28];

  // Shared pin geometry & texture (used on active lane + decorative neighbor racks)
  const pinGeo = buildPinGeometry();
  const pinTex = buildPinTexture();
  const pinMat = new THREE.MeshPhysicalMaterial({
    map: pinTex,
    roughness: 0.2,
    metalness: 0.02,
    clearcoat: 0.9,
    clearcoatRoughness: 0.12,
  });

  const gutterGeo = new THREE.CylinderGeometry(0.115, 0.115, laneLen - 4.2, 14, 1, true, 0, Math.PI);
  gutterGeo.rotateZ(Math.PI); // concave upward trough
  gutterGeo.rotateX(Math.PI / 2);

  for (const lx of laneOffsets) {
    // Lane wood bed (slightly raised 2cm above hall floor for crisp edge profile)
    const bed = new THREE.Mesh(
      new THREE.BoxGeometry(BOWLING_LANE.width, 0.04, laneLen),
      laneMat,
    );
    bed.position.set(lx, -0.02, laneCenterZ);
    bed.receiveShadow = true;
    alleyGroup.add(bed);

    // Left & right recessed dark gutters (from foul line z = 0 to pit z = -19.4)
    for (const side of [-1, 1]) {
      const gutter = new THREE.Mesh(gutterGeo, gutterMat);
      gutter.position.set(lx + side * 0.615, 0.0, -9.7);
      alleyGroup.add(gutter);

      // Raised walnut + brass lane divider capping outside gutters
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.065, laneLen - 4.0), materials.darkWood);
      cap.position.set(lx + side * 0.84, 0.02, -9.7);
      alleyGroup.add(cap);

      const brassStrip = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.012, laneLen - 4.0), materials.brass);
      brassStrip.position.set(lx + side * 0.74, 0.056, -9.7);
      alleyGroup.add(brassStrip);
    }

    // Neighboring lanes get decorative standing pins for rich spatial depth
    if (lx !== 0) {
      for (const p of PIN_POSITIONS) {
        const m = new THREE.Mesh(pinGeo, pinMat);
        m.position.set(lx + p.x, 0, p.z);
        alleyGroup.add(m);
      }
    }
  }

  // Wide hardwood approach lounge floor deck behind foul line (z: 0..+4.2)
  const approachDeck = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.04, 4.2), materials.boards);
  approachDeck.position.set(0, -0.021, 2.1);
  approachDeck.receiveShadow = true;
  alleyGroup.add(approachDeck);

  // Dark recessed rear pit cavity behind pin decks + phenolic kickback walls
  const pitBack = new THREE.Mesh(
    new THREE.BoxGeometry(7.8, 1.4, 1.5),
    new THREE.MeshStandardMaterial({ color: 0x0b0b0e, roughness: 0.92 }),
  );
  pitBack.position.set(0, 0.4, -20.2);
  alleyGroup.add(pitBack);

  const kickbackMat = new THREE.MeshStandardMaterial({
    color: 0x2a2420,
    roughness: 0.45,
    metalness: 0.1,
  });
  for (const lx of laneOffsets) {
    for (const side of [-1, 1]) {
      const kb = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.75, 1.85), kickbackMat);
      kb.position.set(lx + side * 0.60, 0.37, -18.55);
      alleyGroup.add(kb);
    }
  }

  // ---- Walnut & Brass Ball Return Hood + Spare Balls Rack (left of active approach) ----
  const returnGroup = new THREE.Group();
  returnGroup.position.set(-1.14, 0, 1.45);
  const hoodBase = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.54, 1.55), materials.darkWood);
  hoodBase.position.set(0, 0.27, 0);
  hoodBase.castShadow = true;
  returnGroup.add(hoodBase);

  const hoodCrown = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.44, 18), materials.tableWood);
  hoodCrown.rotation.z = Math.PI / 2;
  hoodCrown.position.set(0, 0.56, -0.58);
  returnGroup.add(hoodCrown);

  const hoodBezel = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.012, 8, 24), materials.brass);
  hoodBezel.rotation.y = Math.PI / 2;
  hoodBezel.position.set(0.22, 0.56, -0.58);
  returnGroup.add(hoodBezel);

  // Twin brass rack rails + 4 gleaming spare bowling balls
  for (const rx of [-0.09, 0.09]) {
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.15, 10), materials.brass);
    rail.rotation.x = Math.PI / 2;
    rail.position.set(rx, 0.56, 0.14);
    returnGroup.add(rail);
  }
  const spareFinishes: BallFinishId[] = ['ball-amber', 'ball-emerald', 'ball-gold', 'ball-midnight'];
  const ballGeo = new THREE.SphereGeometry(BOWLING_LANE.ballRadius, 32, 24);
  spareFinishes.forEach((fin, idx) => {
    const sm = new THREE.Mesh(
      ballGeo,
      new THREE.MeshPhysicalMaterial({
        map: buildBallTexture(fin),
        roughness: 0.14,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
      }),
    );
    sm.position.set(0, 0.65, -0.22 + idx * 0.24);
    sm.rotation.set(0.5 + idx, idx * 0.8, 0.2);
    returnGroup.add(sm);
  });
  alleyGroup.add(returnGroup);

  // ---- Art Deco Overhead Pin-Deck Masking Unit & Live 10-Frame Backlit Scoreboard ----
  const maskGroup = new THREE.Group();
  maskGroup.position.set(0, 0, -17.95);

  // Main upper proscenium fascia spanning all 3 lanes
  const fascia = new THREE.Mesh(new THREE.BoxGeometry(7.6, 1.95, 0.36), materials.darkWood);
  fascia.position.set(0, 2.28, 0);
  maskGroup.add(fascia);

  // Stepped Art Deco pillars between the 3 pin-deck bays
  for (const px of [-3.4, -1.14, 1.14, 3.4]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.8, 0.42), materials.lacquer);
    pillar.position.set(px, 1.4, 0.02);
    maskGroup.add(pillar);
    const flute = new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.5, 0.45), materials.brass);
    flute.position.set(px, 1.4, 0.03);
    maskGroup.add(flute);
  }

  // Cobalt neon horizontal accent tubes + warm brass cornice
  const neonMat = new THREE.MeshBasicMaterial({ color: 0x6ec3ff });
  const goldGlowMat = new THREE.MeshBasicMaterial({ color: 0xffe09c });
  const neonBottom = new THREE.Mesh(new THREE.BoxGeometry(7.45, 0.035, 0.04), neonMat);
  neonBottom.position.set(0, 1.32, 0.19);
  maskGroup.add(neonBottom);
  const neonTop = new THREE.Mesh(new THREE.BoxGeometry(7.45, 0.035, 0.04), neonMat);
  neonTop.position.set(0, 3.24, 0.19);
  maskGroup.add(neonTop);

  // Cove light strips hidden under masking unit illuminating all 3 pin decks brightly
  for (const lx of laneOffsets) {
    const cove = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.03, 0.14), goldGlowMat);
    cove.position.set(lx, 1.28, -0.15);
    maskGroup.add(cove);
  }

  // Backlit "BLUE LANTERN LANES" Art Deco marquee banner
  const marqueeTex = buildMarqueeTexture();
  const marqueePanel = new THREE.Mesh(
    new THREE.PlaneGeometry(4.8, 0.9),
    new THREE.MeshBasicMaterial({ map: marqueeTex }),
  );
  marqueePanel.position.set(0, 2.74, 0.195);
  maskGroup.add(marqueePanel);

  // Live 10-Frame Retro-Club Overhead Scoreboard right above active Lane 02
  const scoreCanvas = document.createElement('canvas');
  scoreCanvas.width = 1024;
  scoreCanvas.height = 256;
  const scoreTex = new THREE.CanvasTexture(scoreCanvas);
  scoreTex.colorSpace = THREE.SRGBColorSpace;
  scoreTex.anisotropy = 8;

  const scoreFrame = new THREE.Mesh(new THREE.BoxGeometry(2.74, 0.72, 0.06), materials.brass);
  scoreFrame.position.set(0, 1.84, 0.19);
  maskGroup.add(scoreFrame);

  const scoreMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2.64, 0.66),
    new THREE.MeshBasicMaterial({ map: scoreTex }),
  );
  scoreMesh.position.set(0, 1.84, 0.225);
  maskGroup.add(scoreMesh);

  alleyGroup.add(maskGroup);

  // Dedicated warm pin-deck showcase spotlight so pins gleam against the dark recessed pit
  const deckLight = new THREE.PointLight(0xfff1d6, 5.5, 6.5, 1.4);
  deckLight.position.set(0, 1.22, -18.35);
  scene.add(deckLight);

  const neonFill = new THREE.PointLight(0x6dbaff, 2.8, 10, 1.5);
  neonFill.position.set(0, 2.6, -17.2);
  scene.add(neonFill);

  // ---- Mechanical Pinsetter Sweep Bar ----
  const sweepGroup = new THREE.Group();
  const sweepBar = new THREE.Mesh(
    new THREE.BoxGeometry(1.1, 0.14, 0.055),
    new THREE.MeshStandardMaterial({ color: 0x1a1c22, roughness: 0.35, metalness: 0.65 }),
  );
  sweepGroup.add(sweepBar);
  const sweepStripe = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.025, 0.06), materials.brass);
  sweepGroup.add(sweepStripe);
  for (const sx of [-0.46, 0.46]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.65, 0.032), materials.brass);
    arm.position.set(sx, 0.36, -0.02);
    sweepGroup.add(arm);
  }
  sweepGroup.position.set(0, 1.05, -17.75);
  alleyGroup.add(sweepGroup);

  // ---- Active Lane 10 Lathe-Turned Maple Pins ----
  const pinMeshes: THREE.Mesh[] = PIN_POSITIONS.map((p) => {
    const m = new THREE.Mesh(pinGeo, pinMat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.position.set(p.x, 0, p.z);
    alleyGroup.add(m);
    return m;
  });

  // ---- Active Player Swirled Bowling Ball ----
  const ballTexCache = new Map<BallFinishId, THREE.CanvasTexture>();
  const getBallTex = (id: BallFinishId) => {
    let t = ballTexCache.get(id);
    if (!t) {
      t = buildBallTexture(id);
      ballTexCache.set(id, t);
    }
    return t;
  };
  const ballMat = new THREE.MeshPhysicalMaterial({
    map: getBallTex('ball-midnight'),
    roughness: 0.12,
    metalness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });
  const ballMesh = new THREE.Mesh(ballGeo, ballMat);
  ballMesh.castShadow = true;
  ballMesh.position.set(0.24, BOWLING_LANE.ballRadius, 0.15);
  alleyGroup.add(ballMesh);

  // ---- Curved Skid-to-Hook Aim Ribbon ----
  const maxRibbonPts = 56;
  const ribbonPositions = new Float32Array(maxRibbonPts * 2 * 3);
  const ribbonIndices: number[] = [];
  for (let i = 0; i < maxRibbonPts - 1; i++) {
    ribbonIndices.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
  }
  const ribbonGeo = new THREE.BufferGeometry();
  ribbonGeo.setIndex(ribbonIndices);
  ribbonGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(ribbonPositions, 3).setUsage(THREE.DynamicDrawUsage),
  );
  const ribbonMat = new THREE.MeshBasicMaterial({
    color: 0xf6cf65,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const aimRibbon = new THREE.Mesh(ribbonGeo, ribbonMat);
  aimRibbon.frustumCulled = false;
  aimRibbon.renderOrder = 3;
  alleyGroup.add(aimRibbon);

  // ---- Lightweight Golden Strike / Spare Sparkle Burst ----
  const sparkCount = 42;
  const sparkGeo = new THREE.OctahedronGeometry(0.032, 0);
  const sparkMatGold = new THREE.MeshBasicMaterial({ color: 0xf7d66b });
  const sparkMatBlue = new THREE.MeshBasicMaterial({ color: 0x76c7ff });
  const sparks: Array<{
    mesh: THREE.Mesh;
    vx: number;
    vy: number;
    vz: number;
    life: number;
    maxLife: number;
  }> = [];
  for (let i = 0; i < sparkCount; i++) {
    const mesh = new THREE.Mesh(sparkGeo, i % 3 === 0 ? sparkMatBlue : sparkMatGold);
    mesh.visible = false;
    alleyGroup.add(mesh);
    sparks.push({ mesh, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1 });
  }

  // Reusable math helpers for smooth per-frame pin tilt orientation
  const upAxis = new THREE.Vector3(0, 1, 0);
  const tiltAxis = new THREE.Vector3();
  const qTilt = new THREE.Quaternion();
  const qYaw = new THREE.Quaternion();
  const qRoll = new THREE.Quaternion();
  const qHook = new THREE.Quaternion();
  const xAxis = new THREE.Vector3(1, 0, 0);
  const zAxis = new THREE.Vector3(0, 0, 1);

  return {
    venue,
    ballMesh,
    pinMeshes,
    aimRibbon,
    updateBall(st) {
      ballMesh.position.set(st.x, st.y, st.z);
      const roll = st.rollAngle ?? 0;
      const side = st.sideAngle ?? 0;
      qRoll.setFromAxisAngle(xAxis, -roll);
      qHook.setFromAxisAngle(zAxis, -side);
      ballMesh.quaternion.copy(qHook).multiply(qRoll);
    },
    updatePins(pins) {
      for (let i = 0; i < pinMeshes.length; i++) {
        const p = pins[i];
        const m = pinMeshes[i];
        if (!p || !p.active || (p.inPit && p.y <= -0.3)) {
          m.visible = false;
          continue;
        }
        m.visible = true;
        // Raise resting horizontal pin slightly by belly radius so it doesn't clip through deck
        const restLift = Math.sin(p.tiltAngle) * BOWLING_LANE.pinRadius * 0.92;
        m.position.set(p.x, p.y + restLift, p.z);
        // Tilt around axis perpendicular to tiltDir in XZ plane
        tiltAxis.set(Math.cos(p.tiltDir), 0, -Math.sin(p.tiltDir)).normalize();
        qTilt.setFromAxisAngle(tiltAxis, p.tiltAngle);
        qYaw.setFromAxisAngle(upAxis, p.spinYaw);
        m.quaternion.copy(qTilt).multiply(qYaw);
      }
    },
    updateAimRibbon(pts, visible) {
      aimRibbon.visible = visible && pts.length > 1;
      if (!aimRibbon.visible) return;
      const willGutter = pts.some((p) => p.gutter);
      ribbonMat.color.setHex(willGutter ? 0xe55248 : 0xf6cf65);
      const halfW = 0.022;
      for (let i = 0; i < maxRibbonPts; i++) {
        const idx = Math.min(pts.length - 1, Math.round((i / (maxRibbonPts - 1)) * (pts.length - 1)));
        const a = pts[Math.max(0, idx - 1)];
        const b = pts[Math.min(pts.length - 1, idx + 1)];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const len = Math.hypot(dx, dz) || 1;
        const nx = -dz / len;
        const nz = dx / len;
        const p = pts[idx];
        const o = i * 6;
        ribbonPositions[o] = p.x - nx * halfW;
        ribbonPositions[o + 1] = 0.004;
        ribbonPositions[o + 2] = p.z - nz * halfW;
        ribbonPositions[o + 3] = p.x + nx * halfW;
        ribbonPositions[o + 4] = 0.004;
        ribbonPositions[o + 5] = p.z + nz * halfW;
      }
      ribbonGeo.attributes.position.needsUpdate = true;
    },
    updateOverheadScoreboard(rows, bannerNote = '') {
      paintOverheadScoreboard(scoreCanvas, rows, bannerNote);
      scoreTex.needsUpdate = true;
    },
    setSweepProgress(p) {
      const t = Math.max(0, Math.min(1, p));
      if (t <= 0.001 || t >= 0.999) {
        sweepGroup.position.set(0, 1.08, -17.85);
        return;
      }
      if (t < 0.25) {
        // Lower smoothly in front of pin deck
        const u = t / 0.25;
        sweepGroup.position.set(0, 1.08 - u * 0.98, -17.85);
      } else if (t < 0.72) {
        // Sweep pins back into rear pit
        const u = (t - 0.25) / 0.47;
        sweepGroup.position.set(0, 0.1, -17.85 - u * 1.5);
      } else {
        // Retract back up inside masking unit
        const u = (t - 0.72) / 0.28;
        sweepGroup.position.set(0, 0.1 + u * 0.98, -19.35 + u * 1.5);
      }
    },
    setBallFinish(finish) {
      ballMat.map = getBallTex(finish);
      ballMat.needsUpdate = true;
    },
    setLaneFinish(finish) {
      laneTexPack.map.dispose();
      laneTexPack.roughnessMap.dispose();
      laneTexPack = buildLaneTextures(finish);
      laneMat.map = laneTexPack.map;
      laneMat.roughnessMap = laneTexPack.roughnessMap;
      laneMat.needsUpdate = true;
    },
    triggerCelebration(isStrike) {
      const count = isStrike ? sparkCount : Math.floor(sparkCount * 0.55);
      for (let i = 0; i < sparkCount; i++) {
        const sp = sparks[i];
        if (i >= count) {
          sp.life = 0;
          sp.mesh.visible = false;
          continue;
        }
        const a = Math.random() * Math.PI * 2;
        const speed = 1.2 + Math.random() * 2.6;
        sp.mesh.position.set(
          (Math.random() - 0.5) * 0.5,
          0.35 + Math.random() * 0.35,
          BOWLING_LANE.headPinZ - 0.35,
        );
        sp.vx = Math.cos(a) * speed * 0.7;
        sp.vy = 1.8 + Math.random() * 2.6;
        sp.vz = Math.sin(a) * speed * 0.5;
        sp.maxLife = 0.85 + Math.random() * 0.55;
        sp.life = sp.maxLife;
        sp.mesh.visible = true;
        sp.mesh.scale.setScalar(1);
      }
    },
    stepVisuals(dt) {
      for (const sp of sparks) {
        if (sp.life <= 0) continue;
        sp.life -= dt;
        if (sp.life <= 0) {
          sp.mesh.visible = false;
          continue;
        }
        sp.vy -= 5.8 * dt;
        sp.mesh.position.x += sp.vx * dt;
        sp.mesh.position.y += sp.vy * dt;
        sp.mesh.position.z += sp.vz * dt;
        sp.mesh.rotation.x += dt * 7;
        sp.mesh.rotation.y += dt * 5;
        sp.mesh.scale.setScalar(Math.max(0.01, sp.life / sp.maxLife));
      }
    },
    dispose() {
      laneTexPack.map.dispose();
      laneTexPack.roughnessMap.dispose();
      scoreTex.dispose();
      marqueeTex.dispose();
      pinTex.dispose();
      ballTexCache.forEach((t) => t.dispose());
      venue.dispose();
    },
  };
}
