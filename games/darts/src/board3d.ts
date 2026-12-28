// Photoreal 3D Bristle Dartboard, Walnut Cabinet with Live Chalkboards, Brass Gallery Lamp,
// and Steel-Tip 3D Darts inside the Blue Lantern Club.

import * as THREE from 'three';
import {
  BOARD_SPEC,
  CRICKET_NUMBERS,
  WEDGE_ORDER,
  type CricketNumber,
  type DartsMatchState,
} from '../../../playkit/physics/darts';
import type { ParlorMaterials } from '../../../playkit/tabletop/parlorKit';

export interface DartAppearance {
  barrelId: string;
  flightId: string;
}

export interface BarrelStyle {
  id: string;
  color: number;
  ringColor: number;
  metalness: number;
  roughness: number;
  shaftColor: number;
}

export interface FlightStyle {
  id: string;
  primary: string;
  secondary: string;
  accent: string;
  emblem: string;
}

export const BARREL_STYLES: Record<string, BarrelStyle> = {
  'barrel-brass': {
    id: 'barrel-brass',
    color: 0xd9a74a,
    ringColor: 0x3b260b,
    metalness: 0.88,
    roughness: 0.24,
    shaftColor: 0x181a22,
  },
  'barrel-tungsten': {
    id: 'barrel-tungsten',
    color: 0xc8d0da,
    ringColor: 0x263242,
    metalness: 0.92,
    roughness: 0.18,
    shaftColor: 0x1a3052,
  },
  'barrel-obsidian': {
    id: 'barrel-obsidian',
    color: 0x252830,
    ringColor: 0xd9a74a,
    metalness: 0.86,
    roughness: 0.22,
    shaftColor: 0x8f1d28,
  },
};

export const FLIGHT_STYLES: Record<string, FlightStyle> = {
  'flight-lantern': {
    id: 'flight-lantern',
    primary: '#163c78',
    secondary: '#2d79e6',
    accent: '#f2c94c',
    emblem: 'BL',
  },
  'flight-emerald': {
    id: 'flight-emerald',
    primary: '#0e4a2b',
    secondary: '#1c8c50',
    accent: '#f2c94c',
    emblem: '♣',
  },
  'flight-gold': {
    id: 'flight-gold',
    primary: '#7a1922',
    secondary: '#c42b38',
    accent: '#f7d46c',
    emblem: '★',
  },
};

export interface DartboardRig {
  group: THREE.Group;
  boardPlaneMesh: THREE.Mesh;
  reticle: THREE.Group;
  checkoutHalo: THREE.Mesh;
  updateReticle: (x: number, y: number, charge: number, visible: boolean) => void;
  setCheckoutMarker: (pt: { x: number; y: number } | null) => void;
  updateCabinetChalkboards: (
    state: DartsMatchState | null,
    opts?: { checkout?: string[] | null; challengeTitle?: string; challengeNote?: string; leftLines?: string[]; rightLines?: string[] },
  ) => void;
  createDartMesh: (appearance: DartAppearance, isOpponent?: boolean) => THREE.Group;
  dispose: () => void;
}

/** Generate high-res 1024x1024 procedural sisal-bristle dartboard color & bump textures. */
function buildBristleTextures(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const size = 1024;
  const cx = size / 2;
  const cy = size / 2;
  const R = BOARD_SPEC.outerRadius;
  const pxPerM = (size * 0.5) / R;

  const colCanvas = document.createElement('canvas');
  colCanvas.width = size;
  colCanvas.height = size;
  const g = colCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 512;
  bumpCanvas.height = 512;
  const bg = bumpCanvas.getContext('2d')!;
  bg.fillStyle = '#808080';
  bg.fillRect(0, 0, 512, 512);

  // Outer matte charcoal surround
  g.fillStyle = '#131215';
  g.fillRect(0, 0, size, size);

  const rDoubleOut = BOARD_SPEC.doubleOuter * pxPerM;
  const rDoubleIn = BOARD_SPEC.doubleInner * pxPerM;
  const rTripleOut = BOARD_SPEC.tripleOuter * pxPerM;
  const rTripleIn = BOARD_SPEC.tripleInner * pxPerM;
  const rOuterBull = BOARD_SPEC.outerBull * pxPerM;
  const rInnerBull = BOARD_SPEC.innerBull * pxPerM;

  const BLACK = '#18171a';
  const CREAM = '#e8dec6';
  const CRIMSON = '#ba2027';
  const EMERALD = '#146e3b';

  const step = Math.PI / 10;
  for (let k = 0; k < 20; k++) {
    // 12 o'clock on canvas is -PI/2; clockwise increases angle
    const a0 = -Math.PI / 2 + (k - 0.5) * step;
    const a1 = a0 + step;
    const even = k % 2 === 0;
    const singleCol = even ? BLACK : CREAM;
    const ringCol = even ? CRIMSON : EMERALD;

    const drawAnnulus = (r0: number, r1: number, fill: string) => {
      g.beginPath();
      g.arc(cx, cy, r1, a0, a1);
      g.arc(cx, cy, r0, a1, a0, true);
      g.closePath();
      g.fillStyle = fill;
      g.fill();
    };

    drawAnnulus(rOuterBull, rTripleIn, singleCol);
    drawAnnulus(rTripleIn, rTripleOut, ringCol);
    drawAnnulus(rTripleOut, rDoubleIn, singleCol);
    drawAnnulus(rDoubleIn, rDoubleOut, ringCol);
  }

  // Outer bull (25) & Inner bullseye (50)
  g.beginPath();
  g.arc(cx, cy, rOuterBull, 0, Math.PI * 2);
  g.fillStyle = EMERALD;
  g.fill();

  g.beginPath();
  g.arc(cx, cy, rInnerBull, 0, Math.PI * 2);
  g.fillStyle = CRIMSON;
  g.fill();

  // Organic compressed sisal bristle grain & hairline biscuit seams
  let seed = 42071;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;

  // Fine granular bristle speckles
  for (let i = 0; i < 18000; i++) {
    const ang = rand() * Math.PI * 2;
    const rad = Math.sqrt(rand()) * (size * 0.495);
    const x = cx + Math.cos(ang) * rad;
    const y = cy + Math.sin(ang) * rad;
    const light = rand() > 0.5;
    g.fillStyle = light
      ? `rgba(255,248,232,${0.015 + rand() * 0.035})`
      : `rgba(8,6,5,${0.02 + rand() * 0.055})`;
    const w = 1 + rand() * 2.2;
    g.fillRect(x, y, w, w);

    // Matching micro-relief on bump canvas
    const bx = x * 0.5;
    const by = y * 0.5;
    bg.fillStyle = light ? 'rgba(215,215,215,0.22)' : 'rgba(42,42,42,0.24)';
    bg.fillRect(bx, by, 1.4, 1.4);
  }

  // Subtle compressed sisal biscuit vein lines
  g.save();
  g.beginPath();
  g.arc(cx, cy, rDoubleOut + 2, 0, Math.PI * 2);
  g.clip();
  for (let v = 0; v < 26; v++) {
    const ang = rand() * Math.PI * 2;
    const rad = rand() * rDoubleOut * 0.85;
    let vx = cx + Math.cos(ang) * rad;
    let vy = cy + Math.sin(ang) * rad;
    g.strokeStyle = `rgba(12,10,9,${0.045 + rand() * 0.045})`;
    g.lineWidth = 0.8 + rand() * 0.8;
    g.beginPath();
    g.moveTo(vx, vy);
    for (let s = 0; s < 5; s++) {
      vx += (rand() - 0.5) * 44;
      vy += (rand() - 0.5) * 44;
      g.lineTo(vx, vy);
    }
    g.stroke();
  }
  g.restore();

  // Subtle ambient contact shadow ring inside the outer surround & brand print
  const rimGrad = g.createRadialGradient(cx, cy, rDoubleOut - 4, cx, cy, size * 0.5);
  rimGrad.addColorStop(0, 'rgba(0,0,0,0.35)');
  rimGrad.addColorStop(0.12, 'rgba(0,0,0,0)');
  rimGrad.addColorStop(0.88, 'rgba(0,0,0,0.22)');
  rimGrad.addColorStop(1, 'rgba(0,0,0,0.62)');
  g.fillStyle = rimGrad;
  g.fillRect(0, 0, size, size);

  // Authentic subtle club markings in the outer black rim (between top-left / bottom-right numbers)
  const paintCurvedText = (txt: string, radius: number, centerAngle: number, flip = false) => {
    g.save();
    g.font = '700 20px "Outfit", system-ui, sans-serif';
    g.fillStyle = 'rgba(232, 206, 148, 0.72)';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const spread = 0.056;
    const start = centerAngle - ((txt.length - 1) * spread) / 2;
    for (let i = 0; i < txt.length; i++) {
      const a = flip ? start + (txt.length - 1 - i) * spread : start + i * spread;
      g.save();
      g.translate(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius);
      g.rotate(a + (flip ? -Math.PI / 2 : Math.PI / 2));
      g.fillText(txt[i], 0, 0);
      g.restore();
    }
    g.restore();
  };
  paintCurvedText('BLUE LANTERN', size * 0.482, -Math.PI / 2 - 0.54, false);
  paintCurvedText('PRO BRISTLE', size * 0.482, -Math.PI / 2 + 0.54, false);
  paintCurvedText('EST · 1954', size * 0.482, Math.PI / 2, true);

  const map = new THREE.CanvasTexture(colCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.anisotropy = 4;

  return { map, bumpMap };
}

/** Crisp upright metallic numeral decal for the floating perimeter wire ring. */
function makeNumberTexture(num: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 128, 128);
  g.font = '800 72px "Outfit", system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  // Subtle dark rim shadow for legibility
  g.lineWidth = 8;
  g.strokeStyle = 'rgba(10, 10, 12, 0.85)';
  g.strokeText(String(num), 64, 66);
  g.fillStyle = '#f2ede2';
  g.fillText(String(num), 64, 66);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Procedural crest pattern for 4-fin dart flights. */
function makeFlightTexture(style: FlightStyle): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;

  const grad = g.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, style.primary);
  grad.addColorStop(0.55, style.secondary);
  grad.addColorStop(1, style.primary);
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);

  // Diagonal racing stripes
  g.strokeStyle = style.accent;
  g.lineWidth = 10;
  g.beginPath();
  g.moveTo(0, 190);
  g.lineTo(190, 0);
  g.moveTo(64, 256);
  g.lineTo(256, 64);
  g.stroke();

  // Outer border trim
  g.strokeStyle = 'rgba(255,255,255,0.45)';
  g.lineWidth = 8;
  g.strokeRect(10, 10, 236, 236);

  // Center crest badge
  g.beginPath();
  g.arc(128, 128, 52, 0, Math.PI * 2);
  g.fillStyle = 'rgba(10, 14, 24, 0.72)';
  g.fill();
  g.lineWidth = 5;
  g.strokeStyle = style.accent;
  g.stroke();

  g.fillStyle = style.accent;
  g.font = '800 44px "Outfit", system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(style.emblem, 128, 132);

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Paint a walnut cabinet inner door chalkboard canvas cleanly. */
function paintDoorChalkboard(
  canvas: HTMLCanvasElement,
  side: 'left' | 'right',
  state: DartsMatchState | null,
  opts?: {
    checkout?: string[] | null;
    challengeTitle?: string;
    challengeNote?: string;
    leftLines?: string[];
    rightLines?: string[];
  },
): void {
  const g = canvas.getContext('2d')!;
  const W = canvas.width;
  const H = canvas.height;

  // Slate chalkboard background with realistic chalk dust smudges
  g.fillStyle = '#182021';
  g.fillRect(0, 0, W, H);
  let s = side === 'left' ? 31 : 73;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 42; i++) {
    g.strokeStyle = `rgba(225,232,226,${0.014 + r() * 0.025})`;
    g.lineWidth = 14 + r() * 34;
    g.beginPath();
    const x = r() * W;
    const y = r() * H;
    g.moveTo(x, y);
    g.quadraticCurveTo(x + 40, y + (r() - 0.5) * 60, x + (r() - 0.4) * 180, y + (r() - 0.5) * 90);
    g.stroke();
  }

  // Border chalk rule
  g.strokeStyle = 'rgba(232,228,214,0.35)';
  g.lineWidth = 3;
  g.strokeRect(18, 18, W - 36, H - 36);

  const chalk = (
    text: string,
    x: number,
    y: number,
    px: number,
    align: CanvasTextAlign = 'center',
    col = 'rgba(242,238,225,0.9)',
  ) => {
    g.font = `italic 700 ${px}px "Segoe Print", "Bradley Hand", Georgia, serif`;
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.fillStyle = col;
    g.fillText(text, x, y);
  };

  if (opts?.challengeTitle) {
    if (side === 'left') {
      chalk('CLUB DRILL', W / 2, 62, 30, 'center', 'rgba(146,196,248,0.92)');
      chalk(opts.challengeTitle, W / 2, 114, 34, 'center', 'rgba(246,216,132,0.96)');
      g.strokeStyle = 'rgba(235,232,220,0.45)';
      g.beginPath();
      g.moveTo(40, 150);
      g.lineTo(W - 40, 150);
      g.stroke();
      const lines = opts.leftLines ?? [];
      lines.forEach((line, i) => {
        chalk(line, W / 2, 210 + i * 64, 30);
      });
    } else {
      chalk('SCORECARD', W / 2, 62, 30, 'center', 'rgba(146,196,248,0.92)');
      const lines = opts.rightLines ?? [opts.challengeNote ?? 'Aim steady'];
      lines.forEach((line, i) => {
        chalk(line, W / 2, 160 + i * 68, i === 0 ? 44 : 28, 'center', i === 0 ? 'rgba(246,216,132,0.96)' : 'rgba(236,232,222,0.88)');
      });
    }
    return;
  }

  if (!state) {
    if (side === 'left') {
      chalk('BLUE LANTERN', W / 2, 95, 36, 'center', 'rgba(146,196,248,0.95)');
      chalk('DARTS', W / 2, 165, 58, 'center', 'rgba(246,216,132,0.95)');
      chalk('501 · 301', W / 2, 265, 32);
      chalk('CRICKET · CLOCK', W / 2, 330, 28);
      chalk('Oche 7ft 9¼in', W / 2, 465, 24, 'center', 'rgba(220,214,200,0.72)');
    } else {
      chalk('HOUSE RULES', W / 2, 95, 34, 'center', 'rgba(146,196,248,0.95)');
      chalk('Double Out', W / 2, 195, 32);
      chalk('180 = Free Round', W / 2, 265, 26, 'center', 'rgba(246,216,132,0.92)');
      chalk('Winner Stays On', W / 2, 340, 26);
      chalk('Est. 1954', W / 2, 465, 24, 'center', 'rgba(220,214,200,0.72)');
    }
    return;
  }

  if (state.mode === 'cricket') {
    // Authentic pub Cricket chalk marks!
    if (side === 'left') {
      const p0 = state.players[0];
      const p1 = state.players[1] ?? null;
      chalk('CRICKET', W / 2, 54, 34, 'center', 'rgba(146,196,248,0.94)');
      chalk(p0.name.slice(0, 7), 104, 108, 28, 'center', state.currentPlayer === 0 ? '#f6d884' : '#e6e2d8');
      if (p1) chalk(p1.name.slice(0, 7), W - 104, 108, 28, 'center', state.currentPlayer === 1 ? '#f6d884' : '#e6e2d8');

      g.strokeStyle = 'rgba(235,232,220,0.5)';
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(32, 134);
      g.lineTo(W - 32, 134);
      g.moveTo(W / 2 - 46, 86);
      g.lineTo(W / 2 - 46, H - 78);
      g.moveTo(W / 2 + 46, 86);
      g.lineTo(W / 2 + 46, H - 78);
      g.stroke();

      const drawMark = (mx: number, my: number, count: number, color: string) => {
        if (count <= 0) return;
        g.save();
        g.strokeStyle = color;
        g.lineWidth = 4;
        g.lineCap = 'round';
        if (count >= 1) {
          g.beginPath();
          g.moveTo(mx - 12, my + 12);
          g.lineTo(mx + 12, my - 12);
          g.stroke();
        }
        if (count >= 2) {
          g.beginPath();
          g.moveTo(mx - 12, my - 12);
          g.lineTo(mx + 12, my + 12);
          g.stroke();
        }
        if (count >= 3) {
          g.beginPath();
          g.arc(mx, my, 17, 0, Math.PI * 2);
          g.stroke();
        }
        g.restore();
      };

      CRICKET_NUMBERS.forEach((num: CricketNumber, idx) => {
        const y = 172 + idx * 54;
        chalk(num === 25 ? 'B' : String(num), W / 2, y, 30, 'center', 'rgba(246,216,132,0.92)');
        drawMark(104, y, p0.cricketMarks[num], 'rgba(244,240,230,0.92)');
        if (p1) drawMark(W - 104, y, p1.cricketMarks[num], 'rgba(244,240,230,0.92)');
      });

      chalk(String(p0.score), 104, H - 46, 36, 'center', '#7ee3b2');
      if (p1) chalk(String(p1.score), W - 104, H - 46, 36, 'center', '#7ee3b2');
    } else {
      chalk('MATCH INFO', W / 2, 62, 32, 'center', 'rgba(146,196,248,0.94)');
      chalk(`Leg ${state.legNumber}`, W / 2, 128, 30);
      if (state.playerCount === 2 && state.players[1]) {
        chalk(
          `Legs: ${state.players[0].legsWon} – ${state.players[1].legsWon}`,
          W / 2,
          186,
          34,
          'center',
          '#f6d884',
        );
      }
      chalk('THIS VISIT', W / 2, 270, 26, 'center', 'rgba(200,210,214,0.75)');
      const visitTxt = state.visitDarts.length
        ? state.visitDarts.map((d) => d.label).join(' · ')
        : 'Ready';
      chalk(visitTxt, W / 2, 324, 34, 'center', '#f3efe6');
      chalk(`Darts left: ${state.dartsLeftInVisit}`, W / 2, 386, 26);
      if (state.lastVisitSummary) {
        chalk(state.lastVisitSummary.slice(0, 24), W / 2, 472, 21, 'center', 'rgba(220,216,204,0.75)');
      }
    }
    return;
  }

  // 501 / 301 / Around the Clock
  if (side === 'left') {
    const p0 = state.players[0];
    const active = state.currentPlayer === 0;
    chalk(state.mode === 'clock' ? 'CLOCK' : state.mode, W / 2, 58, 34, 'center', 'rgba(146,196,248,0.94)');
    chalk(p0.name, W / 2, 118, 36, 'center', active ? '#f6d884' : '#e8e3d6');
    if (active) {
      g.strokeStyle = '#f6d884';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(74, 142);
      g.lineTo(W - 74, 142);
      g.stroke();
    }
    const bigVal =
      state.mode === 'clock'
        ? p0.clockTarget <= 20
          ? `#${p0.clockTarget}`
          : p0.clockTarget === 21
            ? 'BULL'
            : 'DONE'
        : String(p0.score);
    chalk(bigVal, W / 2, 246, 98, 'center', '#f6d884');
    chalk(`Legs: ${p0.legsWon} / ${state.legsToWin}`, W / 2, 354, 28);
    if (state.mode === '501' || state.mode === '301') {
      const avg = p0.dartsThrown > 0 ? ((p0.totalPoints / p0.dartsThrown) * 3).toFixed(1) : '0.0';
      chalk(`3-Dart Avg: ${avg}`, W / 2, 412, 24, 'center', 'rgba(224,220,210,0.82)');
      chalk(`Best Visit: ${p0.highestVisit}`, W / 2, 464, 24, 'center', 'rgba(224,220,210,0.75)');
    } else {
      chalk(`Darts: ${p0.dartsThrown}`, W / 2, 424, 26);
    }
  } else {
    const p1 = state.players[1] ?? null;
    if (p1) {
      const active = state.currentPlayer === 1;
      chalk(state.doubleOut && (state.mode === '501' || state.mode === '301') ? 'DOUBLE OUT' : 'STRAIGHT', W / 2, 58, 28, 'center', 'rgba(146,196,248,0.92)');
      chalk(p1.name, W / 2, 118, 36, 'center', active ? '#f6d884' : '#e8e3d6');
      if (active) {
        g.strokeStyle = '#f6d884';
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(74, 142);
        g.lineTo(W - 74, 142);
        g.stroke();
      }
      const bigVal =
        state.mode === 'clock'
          ? p1.clockTarget <= 20
            ? `#${p1.clockTarget}`
            : p1.clockTarget === 21
              ? 'BULL'
              : 'DONE'
          : String(p1.score);
      chalk(bigVal, W / 2, 246, 98, 'center', '#f6d884');
      chalk(`Legs: ${p1.legsWon} / ${state.legsToWin}`, W / 2, 354, 28);
      if (opts?.checkout && opts.checkout.length > 0 && state.currentPlayer === 0) {
        chalk('CHECKOUT', W / 2, 418, 24, 'center', '#7ee3b2');
        chalk(opts.checkout.join(' · '), W / 2, 466, 30, 'center', '#7ee3b2');
      } else {
        const visitTxt = state.visitDarts.length
          ? state.visitDarts.map((d) => d.label).join(' · ')
          : `Leg ${state.legNumber}`;
        chalk(visitTxt, W / 2, 444, 28, 'center', 'rgba(232,228,218,0.85)');
      }
    } else {
      chalk('CHECKOUT / VISIT', W / 2, 62, 28, 'center', 'rgba(146,196,248,0.92)');
      if (opts?.checkout && opts.checkout.length > 0) {
        chalk(opts.checkout.join(' · '), W / 2, 178, 38, 'center', '#7ee3b2');
      } else {
        chalk(state.visitDarts.map((d) => d.label).join(' · ') || 'Ready', W / 2, 178, 36, 'center', '#f6d884');
      }
      chalk(`Visit: ${state.visitTotal}`, W / 2, 284, 42);
      chalk(`Darts thrown: ${state.players[0].dartsThrown}`, W / 2, 376, 26);
      chalk(`180s: ${state.players[0].ton80s} · Bulls: ${state.players[0].bulls}`, W / 2, 444, 24, 'center', 'rgba(220,216,204,0.82)');
    }
  }
}

/** Build the complete 3D bristle dartboard, walnut cabinet, gallery lamp, reticle, and dart factory. */
export function buildDartboardRig(
  materials: ParlorMaterials,
  floorY: number,
): DartboardRig {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  // Shared steel/chrome material for spider wires & floating number ring
  const spiderChrome = new THREE.MeshStandardMaterial({
    color: 0xd9dee6,
    metalness: 0.92,
    roughness: 0.2,
  });
  const matteSteel = new THREE.MeshStandardMaterial({
    color: 0x262930,
    metalness: 0.78,
    roughness: 0.35,
  });
  disposables.push(spiderChrome, matteSteel);

  // ---- 1. Handcrafted Walnut Dart Cabinet (mounted flush against brick wall at z = -0.155) ----
  const cabGroup = new THREE.Group();
  const cabW = 0.68;
  const cabH = 0.72;
  const cabD = 0.105;
  const cabBackZ = -0.155;

  // Back matte charcoal interior backboard (deep & opaque so nothing behind the cabinet bleeds through)
  const cabBackMat = new THREE.MeshStandardMaterial({
    color: 0x100f13,
    roughness: 0.94,
    metalness: 0.02,
  });
  disposables.push(cabBackMat);
  const backPanel = new THREE.Mesh(
    new THREE.BoxGeometry(cabW - 0.02, cabH - 0.02, 0.028),
    cabBackMat,
  );
  backPanel.position.set(0, 0, cabBackZ + 0.014);
  backPanel.receiveShadow = true;
  cabGroup.add(backPanel);

  // Outer walnut carcass frame (top, bottom, left, right)
  const sideBarGeo = new THREE.BoxGeometry(0.032, cabH, cabD);
  for (const sx of [-1, 1]) {
    const bar = new THREE.Mesh(sideBarGeo, materials.tableWood);
    bar.position.set(sx * (cabW / 2 - 0.016), 0, cabBackZ + cabD / 2);
    bar.castShadow = true;
    bar.receiveShadow = true;
    cabGroup.add(bar);
  }
  const horizBarGeo = new THREE.BoxGeometry(cabW + 0.02, 0.034, cabD + 0.01);
  const topBar = new THREE.Mesh(horizBarGeo, materials.tableWood);
  topBar.position.set(0, cabH / 2 - 0.014, cabBackZ + cabD / 2 + 0.004);
  topBar.castShadow = true;
  cabGroup.add(topBar);

  // Sculpted crown moulding + brass club plaque
  const crown = new THREE.Mesh(new THREE.BoxGeometry(cabW + 0.07, 0.032, cabD + 0.036), materials.darkWood);
  crown.position.set(0, cabH / 2 + 0.016, cabBackZ + cabD / 2 + 0.014);
  cabGroup.add(crown);

  const plaque = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.024, 0.006), materials.brass);
  plaque.position.set(0, cabH / 2 + 0.016, cabBackZ + cabD + 0.032);
  cabGroup.add(plaque);

  // Bottom ledge shelf with dart-rest rail & chalk sticks
  const botBar = new THREE.Mesh(new THREE.BoxGeometry(cabW + 0.04, 0.036, cabD + 0.045), materials.tableWood);
  botBar.position.set(0, -cabH / 2 + 0.014, cabBackZ + cabD / 2 + 0.02);
  botBar.receiveShadow = true;
  cabGroup.add(botBar);

  const chalkMat = new THREE.MeshStandardMaterial({ color: 0xeee9dc, roughness: 0.92 });
  disposables.push(chalkMat);
  for (let i = 0; i < 2; i++) {
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.068, 10), chalkMat);
    stick.rotation.z = Math.PI / 2 + (i === 0 ? 0.06 : -0.09);
    stick.position.set(-0.21 + i * 0.08, -cabH / 2 + 0.038, cabBackZ + cabD + 0.024);
    cabGroup.add(stick);
  }

  // Open Hinged Walnut Doors with Live Inner Chalkboards
  const doorW = cabW * 0.5;
  const doorH = cabH - 0.02;
  const doorT = 0.024;
  const hingeZ = cabBackZ + cabD;

  const leftCanvas = document.createElement('canvas');
  leftCanvas.width = 384;
  leftCanvas.height = 560;
  const rightCanvas = document.createElement('canvas');
  rightCanvas.width = 384;
  rightCanvas.height = 560;
  const leftChalkTex = new THREE.CanvasTexture(leftCanvas);
  leftChalkTex.colorSpace = THREE.SRGBColorSpace;
  leftChalkTex.anisotropy = 4;
  const rightChalkTex = new THREE.CanvasTexture(rightCanvas);
  rightChalkTex.colorSpace = THREE.SRGBColorSpace;
  rightChalkTex.anisotropy = 4;
  disposables.push(leftChalkTex, rightChalkTex);

  const buildDoor = (side: 'left' | 'right', tex: THREE.CanvasTexture) => {
    const hinge = new THREE.Group();
    const isLeft = side === 'left';
    hinge.position.set(isLeft ? -cabW / 2 : cabW / 2, 0, hingeZ);
    // Open cleanly outward with slight natural toe-in toward the player (+Z)
    hinge.rotation.y = isLeft ? -Math.PI + 0.24 : Math.PI - 0.24;

    const dir = isLeft ? 1 : -1;
    const panel = new THREE.Mesh(new THREE.BoxGeometry(doorW, doorH, doorT), materials.tableWood);
    panel.position.set(dir * (doorW / 2), 0, -doorT / 2);
    panel.castShadow = true;
    panel.receiveShadow = true;
    hinge.add(panel);

    // Beveled brass inner border around chalkboard
    const trim = new THREE.Mesh(
      new THREE.BoxGeometry(doorW - 0.036, doorH - 0.05, 0.004),
      materials.brass,
    );
    trim.position.set(dir * (doorW / 2), 0, -doorT - 0.001);
    hinge.add(trim);

    // Live Chalkboard plane on inner (-Z) door surface
    const slateMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.86, metalness: 0.02 });
    disposables.push(slateMat);
    const slate = new THREE.Mesh(new THREE.PlaneGeometry(doorW - 0.052, doorH - 0.066), slateMat);
    slate.rotation.y = Math.PI;
    slate.position.set(dir * (doorW / 2), 0, -doorT - 0.004);
    hinge.add(slate);

    // Brass barrel hinges along pivot axis
    for (const hy of [-0.22, 0.22]) {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.044, 12), materials.brass);
      barrel.position.set(0, hy, 0.004);
      hinge.add(barrel);
    }

    // Small brass door knob on outer edge
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.011, 12, 10), materials.brass);
    knob.position.set(dir * (doorW - 0.024), 0, 0.012);
    hinge.add(knob);

    return hinge;
  };

  cabGroup.add(buildDoor('left', leftChalkTex), buildDoor('right', rightChalkTex));
  group.add(cabGroup);

  // ---- 2. Photoreal 3D Bristle Dartboard (front face at EXACT z = 0) ----
  const boardGroup = new THREE.Group();
  const boardThick = 0.042;
  const { map: sisalMap, bumpMap: sisalBump } = buildBristleTextures();
  disposables.push(sisalMap, sisalBump);

  // Cylindrical board body (extends from z = -boardThick to z = 0)
  const rimBandMat = new THREE.MeshStandardMaterial({
    color: 0x16171b,
    metalness: 0.55,
    roughness: 0.42,
  });
  const sisalMat = new THREE.MeshStandardMaterial({
    map: sisalMap,
    bumpMap: sisalBump,
    bumpScale: 0.0032,
    roughness: 0.92,
    metalness: 0.01,
  });
  disposables.push(rimBandMat, sisalMat);

  const boardDrum = new THREE.Mesh(
    new THREE.CylinderGeometry(BOARD_SPEC.outerRadius + 0.003, BOARD_SPEC.outerRadius + 0.003, boardThick, 72),
    rimBandMat,
  );
  boardDrum.rotation.x = Math.PI / 2;
  // Offset drum -3 mm behind front sisal circle so zero coplanar Z-fighting ever occurs
  boardDrum.position.z = -boardThick / 2 - 0.003;
  boardDrum.castShadow = true;
  boardDrum.receiveShadow = true;
  boardGroup.add(boardDrum);

  // Front sisal face at z = 0 (also serves as exact raycast plane!)
  const boardPlaneMesh = new THREE.Mesh(new THREE.CircleGeometry(BOARD_SPEC.outerRadius, 96), sisalMat);
  boardPlaneMesh.position.z = 0;
  boardPlaneMesh.receiveShadow = true;
  boardGroup.add(boardPlaneMesh);

  // Raised 3D Chrome Spider Wire Rings
  const ringRadii = [
    BOARD_SPEC.innerBull,
    BOARD_SPEC.outerBull,
    BOARD_SPEC.tripleInner,
    BOARD_SPEC.tripleOuter,
    BOARD_SPEC.doubleInner,
    BOARD_SPEC.doubleOuter,
  ];
  for (const r of ringRadii) {
    const wire = new THREE.Mesh(new THREE.TorusGeometry(r, 0.00085, 8, 96), spiderChrome);
    wire.position.z = 0.0012;
    boardGroup.add(wire);
  }

  // 20 Radial Chrome Spider Wires (outerBull -> doubleOuter)
  const radialLen = BOARD_SPEC.doubleOuter - BOARD_SPEC.outerBull;
  const radialMid = (BOARD_SPEC.doubleOuter + BOARD_SPEC.outerBull) * 0.5;
  const radialGeo = new THREE.CylinderGeometry(0.00075, 0.00075, radialLen, 6);
  for (let k = 0; k < 20; k++) {
    const theta = (k + 0.5) * (Math.PI / 10); // clockwise from +Y
    const wire = new THREE.Mesh(radialGeo, spiderChrome);
    wire.position.set(Math.sin(theta) * radialMid, Math.cos(theta) * radialMid, 0.0012);
    wire.rotation.z = -theta;
    boardGroup.add(wire);
  }

  // Floating Steel Number Ring + 4 Mounting Clips + 20 Upright Numerals
  const numRingR = 0.202;
  const numRing = new THREE.Mesh(new THREE.TorusGeometry(numRingR, 0.0021, 8, 96), matteSteel);
  numRing.position.z = 0.0065;
  boardGroup.add(numRing);

  for (let c = 0; c < 4; c++) {
    const a = (c + 0.5) * (Math.PI / 2);
    const clip = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.018, 0.012), spiderChrome);
    clip.position.set(Math.sin(a) * numRingR, Math.cos(a) * numRingR, 0.003);
    clip.rotation.z = -a;
    boardGroup.add(clip);
  }

  const numPlaneGeo = new THREE.PlaneGeometry(0.032, 0.032);
  for (let k = 0; k < 20; k++) {
    const sector = WEDGE_ORDER[k];
    const theta = k * (Math.PI / 10);
    const nTex = makeNumberTexture(sector);
    const nMat = new THREE.MeshBasicMaterial({
      map: nTex,
      transparent: true,
      depthWrite: false,
    });
    disposables.push(nTex, nMat);
    const badge = new THREE.Mesh(numPlaneGeo, nMat);
    badge.position.set(Math.sin(theta) * 0.198, Math.cos(theta) * 0.198, 0.0088);
    boardGroup.add(badge);
  }

  group.add(boardGroup);

  // ---- 3. Dedicated Brass Gallery Dartboard Lamp above the cabinet ----
  const lampGroup = new THREE.Group();
  lampGroup.position.set(0, cabH / 2 + 0.06, cabBackZ + 0.02);

  const wallPlate = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.05, 0.018), materials.brass);
  lampGroup.add(wallPlate);

  for (const sx of [-0.075, 0.075]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.34, 12), materials.brass);
    arm.rotation.x = Math.PI / 2 - 0.18;
    arm.position.set(sx, 0.04, 0.16);
    lampGroup.add(arm);
  }

  const shade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024, 0.032, 0.44, 18, 1, false, 0, Math.PI * 1.4),
    materials.brass,
  );
  shade.rotation.z = Math.PI / 2;
  shade.rotation.x = 0.45;
  shade.position.set(0, 0.07, 0.32);
  lampGroup.add(shade);

  const diffuser = new THREE.Mesh(
    new THREE.CylinderGeometry(0.015, 0.015, 0.4, 12),
    new THREE.MeshBasicMaterial({ color: 0xfff3d4 }),
  );
  diffuser.rotation.z = Math.PI / 2;
  diffuser.position.set(0, 0.06, 0.315);
  lampGroup.add(diffuser);

  // Dedicated warm crisp spotlight focused onto the bristle face & chalkboards
  const boardSpot = new THREE.SpotLight(0xffe6bf, 9.5, 4.5, Math.PI * 0.36, 0.58, 1.2);
  boardSpot.position.set(0, 0.48, 0.38);
  boardSpot.target.position.set(0, -0.02, -0.02);
  boardSpot.castShadow = true;
  boardSpot.shadow.mapSize.set(1024, 1024);
  boardSpot.shadow.bias = -0.0005;
  boardSpot.shadow.normalBias = 0.008;
  group.add(lampGroup, boardSpot, boardSpot.target);

  // ---- 4. Wooden & Brass Oche Throw Line on the floor at z = 2.37 m ----
  const ocheStrip = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.026, 0.068), materials.tableWood);
  ocheStrip.position.set(0, floorY + 0.013, BOARD_SPEC.ocheDistance);
  ocheStrip.receiveShadow = true;
  const ocheBrass = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.006, 0.022), materials.brass);
  ocheBrass.position.set(0, floorY + 0.027, BOARD_SPEC.ocheDistance);
  group.add(ocheStrip, ocheBrass);

  // ---- 5. Floating 3D Glowing Aim Reticle & Checkout Halo ----
  const reticle = new THREE.Group();
  reticle.position.z = 0.014;

  const retOuterMat = new THREE.MeshBasicMaterial({
    color: 0x74c7ff,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  });
  const retOuter = new THREE.Mesh(new THREE.RingGeometry(0.014, 0.0175, 40), retOuterMat);
  reticle.add(retOuter);

  const retDotMat = new THREE.MeshBasicMaterial({
    color: 0xf7d972,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });
  const retDot = new THREE.Mesh(new THREE.CircleGeometry(0.0026, 18), retDotMat);
  reticle.add(retDot);

  const tickGeo = new THREE.PlaneGeometry(0.0022, 0.009);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const tick = new THREE.Mesh(tickGeo, retOuterMat);
    tick.position.set(Math.sin(a) * 0.022, Math.cos(a) * 0.022, 0);
    tick.rotation.z = -a;
    reticle.add(tick);
  }
  disposables.push(retOuterMat, retDotMat);
  group.add(reticle);

  const checkoutHaloMat = new THREE.MeshBasicMaterial({
    color: 0x62e8a4,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  });
  const checkoutHalo = new THREE.Mesh(new THREE.RingGeometry(0.008, 0.012, 32), checkoutHaloMat);
  checkoutHalo.position.z = 0.011;
  checkoutHalo.visible = false;
  disposables.push(checkoutHaloMat);
  group.add(checkoutHalo);

  // ---- 6. Detailed 3D Steel-Tip Dart Builder (Tip at local z=0, tail along +Z) ----
  const needleMat = new THREE.MeshStandardMaterial({
    color: 0xe2e6ec,
    metalness: 0.95,
    roughness: 0.14,
  });
  const flightTexCache = new Map<string, THREE.CanvasTexture>();
  disposables.push(needleMat);

  // Barrel lathe profile along +Y then rotated to +Z
  const barrelPts = [
    [0.0011, 0.026],
    [0.0031, 0.032],
    [0.0038, 0.040],
    [0.0034, 0.043],
    [0.0039, 0.046],
    [0.0034, 0.049],
    [0.0039, 0.052],
    [0.0035, 0.060],
    [0.0031, 0.068],
    [0.0023, 0.075],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const barrelGeo = new THREE.LatheGeometry(barrelPts, 20);
  barrelGeo.rotateX(Math.PI / 2);

  const needleGeo = new THREE.CylinderGeometry(0.0011, 0.00025, 0.028, 12);
  needleGeo.rotateX(Math.PI / 2);
  needleGeo.translate(0, 0, 0.014);

  const shaftGeo = new THREE.CylinderGeometry(0.0017, 0.0022, 0.046, 12);
  shaftGeo.rotateX(Math.PI / 2);
  shaftGeo.translate(0, 0, 0.098);

  // Tapered diamond-wing flight blade (4-fin cross)
  const wingGeo = new THREE.PlaneGeometry(0.042, 0.046);
  // Gently taper leading corners of the plane
  const posAttr = wingGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const px = posAttr.getX(i);
    const py = posAttr.getY(i);
    if (py < 0) posAttr.setX(i, px * 0.45);
  }
  wingGeo.computeVertexNormals();
  wingGeo.rotateX(Math.PI / 2);
  wingGeo.translate(0, 0, 0.141);

  const createDartMesh = (appearance: DartAppearance, isOpponent = false): THREE.Group => {
    const dart = new THREE.Group();
    const bStyle = BARREL_STYLES[appearance.barrelId] ?? BARREL_STYLES['barrel-brass'];
    const fStyle = isOpponent
      ? {
          id: 'opp',
          primary: '#731620',
          secondary: '#ba2838',
          accent: '#f2e8d4',
          emblem: '♦',
        }
      : FLIGHT_STYLES[appearance.flightId] ?? FLIGHT_STYLES['flight-lantern'];

    const needle = new THREE.Mesh(needleGeo, needleMat);
    needle.castShadow = true;
    dart.add(needle);

    const barrelMat = new THREE.MeshStandardMaterial({
      color: isOpponent ? 0xc2b8a8 : bStyle.color,
      metalness: bStyle.metalness,
      roughness: bStyle.roughness,
    });
    const barrel = new THREE.Mesh(barrelGeo, barrelMat);
    barrel.castShadow = true;
    dart.add(barrel);

    // Knurled grip rings
    const ringMat = new THREE.MeshStandardMaterial({
      color: isOpponent ? 0x6b1822 : bStyle.ringColor,
      metalness: 0.55,
      roughness: 0.45,
    });
    for (const rz of [0.043, 0.049, 0.055]) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.00375, 0.00055, 8, 20), ringMat);
      band.position.z = rz;
      dart.add(band);
    }

    const shaftMat = new THREE.MeshStandardMaterial({
      color: isOpponent ? 0x201518 : bStyle.shaftColor,
      roughness: 0.34,
      metalness: 0.18,
    });
    const shaft = new THREE.Mesh(shaftGeo, shaftMat);
    shaft.castShadow = true;
    dart.add(shaft);

    let fTex = flightTexCache.get(fStyle.id);
    if (!fTex) {
      fTex = makeFlightTexture(fStyle);
      flightTexCache.set(fStyle.id, fTex);
      disposables.push(fTex);
    }
    const flightMat = new THREE.MeshStandardMaterial({
      map: fTex,
      roughness: 0.42,
      metalness: 0.06,
      side: THREE.DoubleSide,
    });

    const finA = new THREE.Mesh(wingGeo, flightMat);
    const finB = new THREE.Mesh(wingGeo, flightMat);
    finB.rotation.z = Math.PI / 2;
    finA.castShadow = true;
    finB.castShadow = true;
    dart.add(finA, finB);

    return dart;
  };

  // Paint initial cabinet chalkboards
  paintDoorChalkboard(leftCanvas, 'left', null);
  paintDoorChalkboard(rightCanvas, 'right', null);
  leftChalkTex.needsUpdate = true;
  rightChalkTex.needsUpdate = true;

  return {
    group,
    boardPlaneMesh,
    reticle,
    checkoutHalo,
    updateReticle(x, y, charge, visible) {
      reticle.visible = visible;
      if (!visible) return;
      reticle.position.set(x, y, 0.014);
      const scale = Math.max(0.55, 1.15 - charge * 0.55);
      retOuter.scale.setScalar(scale);
      const sweet = charge >= 0.72 && charge <= 0.88;
      retOuterMat.color.setHex(sweet ? 0xf7d972 : charge > 0.88 ? 0xf05c48 : 0x74c7ff);
      retDotMat.color.setHex(sweet ? 0x62e8a4 : 0xf7d972);
    },
    setCheckoutMarker(pt) {
      checkoutHalo.visible = !!pt;
      if (pt) {
        checkoutHalo.position.set(pt.x, pt.y, 0.011);
      }
    },
    updateCabinetChalkboards(state, opts) {
      paintDoorChalkboard(leftCanvas, 'left', state, opts);
      paintDoorChalkboard(rightCanvas, 'right', state, opts);
      leftChalkTex.needsUpdate = true;
      rightChalkTex.needsUpdate = true;
    },
    createDartMesh,
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
