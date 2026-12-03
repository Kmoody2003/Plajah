// Opus 8.4 — Procedural Classical Oil & Fresco Painting Engine (`classicalPainter.ts`).
//
// Generates genuine museum-grade classical artworks 100% procedurally — brushstroke by brushstroke,
// glaze by glaze, with Belgian linen canvas grain and antique varnish patina — across 6 historical
// European painting traditions:
//   1. `baroque-chiaroscuro`    (Rembrandt / Caravaggio / Vermeer dramatic raking light)
//   2. `romantic-landscape`     (Turner / Caspar David Friedrich atmospheric mountains & mirrored lakes)
//   3. `impressionist-pleinair` (Monet / Pissarro / Renoir optical broken-color lily ponds & light)
//   4. `renaissance-fresco`     (Raphael / Venetian architectural colonnades & Tuscan cypress hills)
//   5. `dutch-still-life`       (Vermeer / Heda chiaroscuro gilded vessels, velvet folds & florals)
//   6. `nocturne-tonalist`      (Whistler / Debussy Prussian-blue twilight, silver moon & still water)
//
// Every Device Symphony and User Symphony receives its own deterministic, one-of-a-kind original
// classical painting seeded from `(workSeed, movementIndex, deviceSeed)`!

import type { PaintingStyleId } from './types';

export interface ProceduralPaintingMeta {
  style: PaintingStyleId;
  styleLabel: string;
  tradition: string;
  title: string;
  medium: string;
  seed: number;
  paletteHex: [string, string, string, string, string];
}

export const PAINTING_STYLES: ReadonlyArray<{
  id: PaintingStyleId;
  label: string;
  tradition: string;
  medium: string;
}> = [
  { id: 'baroque-chiaroscuro', label: 'Baroque Chiaroscuro', tradition: 'In the manner of Rembrandt & Vermeer', medium: 'Procedural Oil & Umber Glaze on Linen' },
  { id: 'romantic-landscape', label: 'Romantic Landscape', tradition: 'In the manner of Turner & Friedrich', medium: 'Procedural Oil & Atmospheric Scumble on Canvas' },
  { id: 'impressionist-pleinair', label: 'Impressionist Plein-Air', tradition: 'In the manner of Monet & Pissarro', medium: 'Procedural Broken-Color Impasto on Canvas' },
  { id: 'renaissance-fresco', label: 'Renaissance Fresco', tradition: 'In the manner of Raphael & Venetian Masters', medium: 'Procedural Mineral Pigment on Warm Intonaco' },
  { id: 'dutch-still-life', label: 'Dutch Golden Age Still Life', tradition: 'In the manner of Heda & Vermeer', medium: 'Procedural Candlelit Oil & Pointillé on Panel' },
  { id: 'nocturne-tonalist', label: 'Nocturne Tonalist', tradition: 'In the manner of Whistler & Nocturne Painters', medium: 'Procedural Prussian-Blue Oil Wash on Linen' },
];

const STUDY_TITLES: Record<PaintingStyleId, readonly string[]> = {
  'baroque-chiaroscuro': ['Sunlight Through the Music Room Arch', 'Chiaroscuro Study in Ochre & Umber', 'Vespers Light in the Stone Vault', 'Candlelight & Gilded Viol'],
  'romantic-landscape': ['Alpenglow Over the Quiet Tarn', 'Storm Clearing Above the Valley', 'Twilight Ridge & Golden Horizon', 'Misty Peaks at Dusk'],
  'impressionist-pleinair': ['Water Lilies in Late Afternoon Light', 'Garden Bridge at Giverny Mist', 'Shimmering Meadow & Willows', 'Morning Reflections on the Pond'],
  'renaissance-fresco': ['Tuscan Colonnade Beyond the Arch', 'Loggia Looking Toward the Cypress Hills', 'Golden Ratio Study in Ultramarine', 'Pastoral Arcade at Dawn'],
  'dutch-still-life': ['Golden Goblet & Velvet Drapery', 'Still Life with Citrus, Pewter & Rose', 'Candlelit Table in Delft', 'Autumn Florals in Chiaroscuro'],
  'nocturne-tonalist': ['Nocturne in Indigo and Silver', 'Moonlight Over the Quiet Estuary', 'Silver Reflections After Midnight', 'Twilight Spires in Mist'],
};

function mulberry32(seed: number): () => number {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic 1D smooth value noise for natural mountains, clouds, and painterly ridges. */
function smoothNoise1D(x: number, seed: number): number {
  const xi = Math.floor(x);
  const xf = x - xi;
  const u = xf * xf * (3 - 2 * xf);
  const h = (n: number) => {
    let k = Math.imul(n ^ seed, 0x27d4eb2d) >>> 0;
    k = Math.imul(k ^ (k >>> 15), 0x85ebca6b) >>> 0;
    return ((k ^ (k >>> 13)) >>> 0) / 4294967296;
  };
  return h(xi) + (h(xi + 1) - h(xi)) * u;
}

function fbm1D(x: number, seed: number, octaves = 4): number {
  let v = 0, amp = 0.5, freq = 1, norm = 0;
  for (let o = 0; o < octaves; o++) {
    v += smoothNoise1D(x * freq, seed + o * 97) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.05;
  }
  return v / norm;
}

interface ClassicPalette {
  deep: string;
  mid: string;
  warm: string;
  light: string;
  accent: string;
}

function paletteForStyle(style: PaintingStyleId, r: () => number): ClassicPalette {
  const shift = Math.floor(r() * 3);
  switch (style) {
    case 'baroque-chiaroscuro':
      return shift === 0
        ? { deep: '#120c08', mid: '#3a2416', warm: '#8c5328', light: '#e8c47a', accent: '#6d1f1a' }
        : shift === 1
          ? { deep: '#0e0c0a', mid: '#2f261c', warm: '#7d5b34', light: '#f0d89c', accent: '#233b44' }
          : { deep: '#160d0a', mid: '#45281c', warm: '#9c5a2c', light: '#edd08d', accent: '#4d2b3c' };
    case 'romantic-landscape':
      return shift === 0
        ? { deep: '#161b24', mid: '#3a4a5e', warm: '#b87242', light: '#f4d69c', accent: '#6c7e8c' }
        : shift === 1
          ? { deep: '#18141c', mid: '#4e3c4c', warm: '#c97c4b', light: '#f7dec0', accent: '#3d5852' }
          : { deep: '#11191d', mid: '#2d4652', warm: '#a97a46', light: '#eedbb2', accent: '#6b4c3b' };
    case 'impressionist-pleinair':
      return shift === 0
        ? { deep: '#243c4a', mid: '#4f7a88', warm: '#90ad8c', light: '#f2e4b8', accent: '#d9989e' }
        : shift === 1
          ? { deep: '#273352', mid: '#5d7ba6', warm: '#8fb498', light: '#f7ecc4', accent: '#e0a772' }
          : { deep: '#233c36', mid: '#4e7c6d', warm: '#a8b878', light: '#f5e7be', accent: '#c993b2' };
    case 'renaissance-fresco':
      return shift === 0
        ? { deep: '#261e1a', mid: '#7d523d', warm: '#c48f60', light: '#f1dfb8', accent: '#2c537a' }
        : shift === 1
          ? { deep: '#292118', mid: '#8c5b3e', warm: '#cf9e68', light: '#f4e6c6', accent: '#3c6858' }
          : { deep: '#241b1b', mid: '#7a483a', warm: '#ba835a', light: '#eee0c1', accent: '#3a557c' };
    case 'dutch-still-life':
      return shift === 0
        ? { deep: '#0d0b0a', mid: '#2b1e16', warm: '#8f592c', light: '#f0cf84', accent: '#7c2123' }
        : shift === 1
          ? { deep: '#0b0e0d', mid: '#1e2c26', warm: '#a87c3c', light: '#f2d99a', accent: '#8e3824' }
          : { deep: '#100b0e', mid: '#322026', warm: '#9c6c38', light: '#f3d896', accent: '#405d44' };
    case 'nocturne-tonalist':
      return shift === 0
        ? { deep: '#080e1a', mid: '#162740', warm: '#355270', light: '#d6dfea', accent: '#c7aa6c' }
        : shift === 1
          ? { deep: '#0a0f18', mid: '#1d2d3d', warm: '#445c6e', light: '#e2e6de', accent: '#b89460' }
          : { deep: '#0b0c1a', mid: '#202446', warm: '#465078', light: '#dbe0ee', accent: '#d2b47c' };
  }
}

/** Paint a tapered directional oil brushstroke onto Canvas 2D. */
function paintBristleStroke(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  len: number,
  width: number,
  angle: number,
  color: string,
  alpha: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(0, 0, len * 0.5, width * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Overlay fine Belgian linen weave + warm antique museum varnish vignette. */
function applyCanvasLinenAndVarnish(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  style: PaintingStyleId,
  r: () => number,
): void {
  // Subtle woven linen crosshatch
  ctx.save();
  ctx.globalAlpha = style === 'renaissance-fresco' ? 0.055 : 0.04;
  ctx.strokeStyle = '#f6ebd2';
  ctx.lineWidth = 1;
  const step = Math.max(4, Math.round(w / 240));
  for (let x = 0; x < w; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  ctx.strokeStyle = '#140d07';
  ctx.globalAlpha = 0.035;
  for (let y = 0; y < h; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Subtle aged craquelure hairline veins on Baroque/Renaissance/Dutch works
  if (style === 'baroque-chiaroscuro' || style === 'renaissance-fresco' || style === 'dutch-still-life') {
    ctx.globalAlpha = 0.06;
    ctx.strokeStyle = '#0d0703';
    ctx.lineWidth = 0.7;
    for (let c = 0; c < 18; c++) {
      let cx = r() * w;
      let cy = r() * h;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      for (let s = 0; s < 6; s++) {
        cx += (r() - 0.5) * (w * 0.09);
        cy += (r() - 0.5) * (h * 0.09);
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }
  }

  // Warm antique gallery varnish vignette framing the canvas edges
  const vg = ctx.createRadialGradient(w * 0.5, h * 0.48, Math.min(w, h) * 0.25, w * 0.5, h * 0.5, Math.max(w, h) * 0.76);
  vg.addColorStop(0, 'rgba(255, 232, 184, 0.03)');
  vg.addColorStop(0.68, 'rgba(18, 11, 5, 0.08)');
  vg.addColorStop(1, 'rgba(8, 5, 3, 0.58)');
  ctx.globalAlpha = 1;
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

// ── Individual Classical Painting Tradition Renderers ────────────────────────

function paintBaroqueChiaroscuro(ctx: CanvasRenderingContext2D, w: number, h: number, pal: ClassicPalette, r: () => number): void {
  // 1. Deep umber underpainting ground
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, pal.deep);
  bg.addColorStop(0.55, pal.mid);
  bg.addColorStop(1, pal.deep);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // 2. Vaulted stone chamber archway silhouette
  ctx.save();
  ctx.fillStyle = pal.deep;
  ctx.globalAlpha = 0.72;
  ctx.fillRect(0, 0, w * 0.16, h);
  ctx.fillRect(w * 0.82, 0, w * 0.18, h);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(w, 0);
  ctx.lineTo(w, h * 0.28);
  ctx.quadraticCurveTo(w * 0.5, h * 0.02, 0, h * 0.30);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 3. Dramatic Vermeer/Caravaggio raking diagonal light shaft from upper-left window!
  const beamX = w * (0.14 + r() * 0.14);
  const targetX = w * (0.58 + r() * 0.16);
  const lightGrad = ctx.createLinearGradient(beamX, 0, targetX, h * 0.85);
  lightGrad.addColorStop(0, pal.light);
  lightGrad.addColorStop(0.42, pal.warm);
  lightGrad.addColorStop(1, 'rgba(18, 12, 8, 0)');
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = 0.56;
  ctx.fillStyle = lightGrad;
  ctx.beginPath();
  ctx.moveTo(beamX - w * 0.06, 0);
  ctx.lineTo(beamX + w * 0.24, 0);
  ctx.lineTo(targetX + w * 0.28, h);
  ctx.lineTo(targetX - w * 0.22, h);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 4. Sculpted crimson/velvet drapery folds catching warm chiaroscuro edge highlights
  for (let d = 0; d < 7; d++) {
    const dx = w * (0.56 + d * 0.065);
    const dg = ctx.createLinearGradient(dx - 28, 0, dx + 28, 0);
    dg.addColorStop(0, pal.deep);
    dg.addColorStop(0.45, pal.accent);
    dg.addColorStop(0.65, pal.warm);
    dg.addColorStop(1, pal.deep);
    ctx.save();
    ctx.globalAlpha = 0.34;
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.moveTo(dx - 34, 0);
    ctx.bezierCurveTo(dx + 18, h * 0.35, dx - 24, h * 0.68, dx + 14, h);
    ctx.lineTo(dx + 52, h);
    ctx.lineTo(dx + 32, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // 5. Luminous golden Rembrandt glow center + rich impasto brushwork
  const glowX = w * (0.44 + r() * 0.12);
  const glowY = h * (0.42 + r() * 0.14);
  const rg = ctx.createRadialGradient(glowX, glowY, 10, glowX, glowY, Math.min(w, h) * 0.45);
  rg.addColorStop(0, pal.light);
  rg.addColorStop(0.38, pal.warm);
  rg.addColorStop(1, 'rgba(18, 12, 8, 0)');
  ctx.save();
  ctx.globalAlpha = 0.62;
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  const colors = [pal.deep, pal.mid, pal.warm, pal.light, pal.accent];
  for (let i = 0; i < 420; i++) {
    const px = r() * w;
    const py = r() * h;
    const dist = Math.hypot((px - glowX) / w, (py - glowY) / h);
    const col = dist < 0.22 ? (r() < 0.55 ? pal.light : pal.warm) : dist < 0.45 ? (r() < 0.6 ? pal.warm : pal.mid) : colors[Math.floor(r() * 2)];
    paintBristleStroke(ctx, px, py, 24 + r() * 58, 5 + r() * 14, -0.55 + (r() - 0.5) * 0.4, col, 0.14 + r() * 0.18);
  }
}

function paintRomanticLandscape(ctx: CanvasRenderingContext2D, w: number, h: number, pal: ClassicPalette, r: () => number, seed: number): void {
  const horizon = h * (0.54 + r() * 0.08);
  const sunX = w * (0.28 + r() * 0.44);
  const sunY = horizon - h * (0.12 + r() * 0.14);

  // 1. Turner luminous atmospheric sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, pal.deep);
  sky.addColorStop(0.42, pal.mid);
  sky.addColorStop(0.78, pal.warm);
  sky.addColorStop(1, pal.light);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, horizon + 4);

  // Radiant golden-hour solar mist
  const sg = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, w * 0.52);
  sg.addColorStop(0, pal.light);
  sg.addColorStop(0.32, pal.warm);
  sg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.globalAlpha = 0.72;
  ctx.fillStyle = sg;
  ctx.fillRect(0, 0, w, horizon + 10);
  ctx.restore();

  // 2. Painterly Turner scumbled cloud banks
  for (let c = 0; c < 110; c++) {
    const cx = r() * w;
    const cy = r() * (horizon * 0.78);
    const dist = Math.hypot((cx - sunX) / w, (cy - sunY) / h);
    const col = dist < 0.28 ? pal.light : dist < 0.52 ? pal.warm : pal.mid;
    paintBristleStroke(ctx, cx, cy, 55 + r() * 140, 16 + r() * 38, (r() - 0.5) * 0.28, col, 0.14 + r() * 0.16);
  }

  // 3. Three receding atmospheric mountain ranges (aerial perspective!)
  const layers = [
    { baseY: horizon - h * 0.02, amp: h * 0.22, freq: 2.6, col: pal.accent, alpha: 0.55 },
    { baseY: horizon + h * 0.01, amp: h * 0.16, freq: 3.8, col: pal.mid, alpha: 0.76 },
    { baseY: horizon + h * 0.04, amp: h * 0.11, freq: 5.1, col: pal.deep, alpha: 0.90 },
  ];
  for (let li = 0; li < layers.length; li++) {
    const L = layers[li];
    ctx.save();
    ctx.fillStyle = L.col;
    ctx.globalAlpha = L.alpha;
    ctx.beginPath();
    ctx.moveTo(0, horizon + h * 0.1);
    for (let x = 0; x <= w; x += 6) {
      const n = fbm1D((x / w) * L.freq + li * 4.7, seed + li * 313, 4);
      const y = L.baseY - n * L.amp;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, horizon + h * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // 4. Reflective Alpine Lake mirroring the golden horizon
  const lake = ctx.createLinearGradient(0, horizon, 0, h);
  lake.addColorStop(0, pal.warm);
  lake.addColorStop(0.28, pal.mid);
  lake.addColorStop(1, pal.deep);
  ctx.fillStyle = lake;
  ctx.fillRect(0, horizon, w, h - horizon);

  // Shimmering horizontal oil reflections on water
  for (let i = 0; i < 160; i++) {
    const ry = horizon + r() * (h - horizon);
    const spread = ((ry - horizon) / Math.max(1, h - horizon)) * w * 0.42;
    const rx = sunX + (r() - 0.5) * (w * 0.18 + spread);
    paintBristleStroke(ctx, rx, ry, 28 + r() * 75, 2.5 + r() * 5, 0, r() < 0.6 ? pal.light : pal.warm, 0.16 + r() * 0.20);
  }

  // 5. Foreground Friedrich silhouetted rocky shore & cypress/pine grove
  ctx.save();
  ctx.fillStyle = pal.deep;
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, horizon + h * 0.18);
  ctx.quadraticCurveTo(w * 0.22, horizon + h * 0.22, w * 0.42, h);
  ctx.closePath();
  ctx.fill();
  for (let tr = 0; tr < 9; tr++) {
    const tx = w * (0.03 + tr * 0.038 + r() * 0.015);
    const base = horizon + h * 0.23;
    const th = h * (0.14 + r() * 0.14);
    ctx.beginPath();
    ctx.moveTo(tx, base - th);
    ctx.lineTo(tx - 10 - r() * 8, base);
    ctx.lineTo(tx + 10 + r() * 8, base);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function paintImpressionistPleinAir(ctx: CanvasRenderingContext2D, w: number, h: number, pal: ClassicPalette, r: () => number): void {
  // 1. Soft cerulean & sunlit underwash
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, pal.light);
  bg.addColorStop(0.35, pal.mid);
  bg.addColorStop(0.68, pal.deep);
  bg.addColorStop(1, pal.mid);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // 2. Monet broken-color sky & water impasto dabs (optical color mixing!)
  const skyPool = [pal.light, pal.mid, pal.warm, pal.accent];
  const waterPool = [pal.deep, pal.mid, pal.warm, pal.light];
  const pondLine = h * 0.36;

  for (let i = 0; i < 950; i++) {
    const x = r() * w;
    const y = r() * h;
    const inPond = y > pondLine;
    const col = inPond ? waterPool[Math.floor(r() * waterPool.length)] : skyPool[Math.floor(r() * skyPool.length)];
    const angle = inPond ? (r() - 0.5) * 0.18 : (r() - 0.5) * 0.7;
    paintBristleStroke(ctx, x, y, 16 + r() * 34, 5 + r() * 10, angle, col, 0.24 + r() * 0.22);
  }

  // 3. Weeping willow cascades draping down the upper edges
  for (let s = 0; s < 48; s++) {
    const sx = (s < 24 ? r() * w * 0.34 : w * (0.66 + r() * 0.34));
    const len = h * (0.28 + r() * 0.34);
    for (let y = 0; y < len; y += 10) {
      const sway = Math.sin(y * 0.015 + s) * 10;
      paintBristleStroke(ctx, sx + sway, y, 14, 5, Math.PI * 0.48, r() < 0.55 ? pal.warm : pal.deep, 0.38);
    }
  }

  // 4. Floating Water Lily pads & luminous rose/ivory blossoms in perspective!
  for (let p = 0; p < 55; p++) {
    const t = r();
    const py = pondLine + 24 + t * (h - pondLine - 40);
    const px = w * 0.08 + r() * w * 0.84;
    const scale = 0.45 + t * 1.15;
    paintBristleStroke(ctx, px, py, 34 * scale, 11 * scale, (r() - 0.5) * 0.15, r() < 0.6 ? pal.warm : pal.deep, 0.72);
    if (r() < 0.42) {
      // Blossom dabs in rose/ivory
      paintBristleStroke(ctx, px + 3, py - 3 * scale, 13 * scale, 6 * scale, 0.1, pal.accent, 0.85);
      paintBristleStroke(ctx, px + 2, py - 4 * scale, 7 * scale, 4 * scale, -0.1, pal.light, 0.88);
    }
  }
}

function paintRenaissanceFresco(ctx: CanvasRenderingContext2D, w: number, h: number, pal: ClassicPalette, r: () => number, seed: number): void {
  // 1. Warm plaster & ultramarine Tuscan sky
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.66);
  sky.addColorStop(0, pal.accent);
  sky.addColorStop(0.55, pal.light);
  sky.addColorStop(1, pal.warm);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Rolling sfumato Umbrian hills
  for (let li = 0; li < 3; li++) {
    ctx.save();
    ctx.fillStyle = li === 0 ? pal.accent : li === 1 ? pal.warm : pal.mid;
    ctx.globalAlpha = 0.35 + li * 0.24;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += 8) {
      const y = h * (0.52 + li * 0.09) - fbm1D((x / w) * (2.2 + li), seed + li * 55, 3) * (h * 0.14);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // 2. Golden-ratio Renaissance Loggia (Three classical arches framing the pastoral view!)
  const archCount = 3;
  const colW = w * 0.055;
  const span = (w - colW * (archCount + 1)) / archCount;
  const springY = h * 0.34;
  ctx.save();
  ctx.fillStyle = pal.mid;
  ctx.fillRect(0, 0, w, h * 0.12); // entablature cornice
  ctx.fillStyle = pal.light;
  ctx.globalAlpha = 0.35;
  ctx.fillRect(0, h * 0.10, w, 6);
  ctx.globalAlpha = 1;

  for (let i = 0; i <= archCount; i++) {
    const cx = i * (span + colW);
    const colGrad = ctx.createLinearGradient(cx, 0, cx + colW, 0);
    colGrad.addColorStop(0, pal.deep);
    colGrad.addColorStop(0.35, pal.warm);
    colGrad.addColorStop(0.7, pal.light);
    colGrad.addColorStop(1, pal.mid);
    ctx.fillStyle = colGrad;
    ctx.fillRect(cx, springY - h * 0.06, colW, h - springY + h * 0.06);
    // Classical capital
    ctx.fillStyle = pal.light;
    ctx.fillRect(cx - 6, springY - h * 0.07, colW + 12, 12);
    // Arch spandrel between columns
    if (i < archCount) {
      const aMid = cx + colW + span * 0.5;
      ctx.fillStyle = pal.mid;
      ctx.beginPath();
      ctx.moveTo(cx + colW, h * 0.12);
      ctx.lineTo(cx + colW + span, h * 0.12);
      ctx.lineTo(cx + colW + span, springY);
      ctx.arc(aMid, springY, span * 0.5, 0, Math.PI, true);
      ctx.closePath();
      ctx.fill();
      // Gilded arch ring moulding
      ctx.strokeStyle = pal.light;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(aMid, springY, span * 0.5, Math.PI, 0, false);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  // Marble balustrade across bottom
  ctx.fillStyle = pal.deep;
  ctx.globalAlpha = 0.85;
  ctx.fillRect(0, h * 0.86, w, h * 0.14);
  ctx.fillStyle = pal.warm;
  ctx.fillRect(0, h * 0.85, w, 10);
  ctx.restore();

  // Warm fresco plaster brush patina
  for (let i = 0; i < 240; i++) {
    paintBristleStroke(ctx, r() * w, r() * h, 30 + r() * 60, 8 + r() * 18, (r() - 0.5) * 0.3, r() < 0.5 ? pal.light : pal.warm, 0.07);
  }
}

function paintDutchStillLife(ctx: CanvasRenderingContext2D, w: number, h: number, pal: ClassicPalette, r: () => number): void {
  // 1. Deep dark Delft velvet room background
  const bg = ctx.createRadialGradient(w * 0.42, h * 0.42, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
  bg.addColorStop(0, pal.mid);
  bg.addColorStop(1, pal.deep);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // 2. Oak table plane & draped crimson/velvet cloth
  const tableY = h * 0.70;
  const tg = ctx.createLinearGradient(0, tableY, 0, h);
  tg.addColorStop(0, pal.warm);
  tg.addColorStop(0.25, pal.mid);
  tg.addColorStop(1, pal.deep);
  ctx.fillStyle = tg;
  ctx.fillRect(0, tableY, w, h - tableY);

  // Draped cloth fold on left
  ctx.save();
  ctx.fillStyle = pal.accent;
  ctx.globalAlpha = 0.78;
  ctx.beginPath();
  ctx.moveTo(0, tableY - 12);
  ctx.quadraticCurveTo(w * 0.28, tableY - 26, w * 0.44, tableY + 28);
  ctx.quadraticCurveTo(w * 0.26, h * 0.92, 0, h);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 3. Burnished Golden Goblet / Ewer catching Vermeer candlelight
  const vx = w * 0.46;
  const vy = tableY - h * 0.14;
  const bodyG = ctx.createRadialGradient(vx - 26, vy - 24, 6, vx, vy, w * 0.12);
  bodyG.addColorStop(0, pal.light);
  bodyG.addColorStop(0.45, pal.warm);
  bodyG.addColorStop(1, pal.deep);
  ctx.save();
  ctx.fillStyle = bodyG;
  // Vase / ewer body
  ctx.beginPath();
  ctx.ellipse(vx, vy, w * 0.085, h * 0.15, 0, 0, Math.PI * 2);
  ctx.fill();
  // Neck & flared lip
  ctx.fillRect(vx - w * 0.028, vy - h * 0.24, w * 0.056, h * 0.12);
  ctx.beginPath();
  ctx.ellipse(vx, vy - h * 0.24, w * 0.044, h * 0.018, 0, 0, Math.PI * 2);
  ctx.fill();
  // Pedestal foot
  ctx.beginPath();
  ctx.ellipse(vx, tableY + 6, w * 0.062, h * 0.022, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 4. Chiaroscuro Dutch Floral Bouquet blooming from the vessel
  const topY = vy - h * 0.24;
  for (let b = 0; b < 32; b++) {
    const ang = -Math.PI * 0.85 + (b / 31) * Math.PI * 0.7;
    const dist = h * (0.08 + r() * 0.20);
    const fx = vx + Math.cos(ang) * dist * 1.15;
    const fy = topY + Math.sin(ang) * dist;
    const col = b % 3 === 0 ? pal.light : b % 3 === 1 ? pal.accent : pal.warm;
    paintBristleStroke(ctx, fx, fy, 20 + r() * 26, 12 + r() * 18, ang, col, 0.74);
  }

  // 5. Luminous Vermeer pointillé specular pearls!
  ctx.save();
  ctx.fillStyle = '#fff5dc';
  for (const [px, py, rad] of [
    [vx - w * 0.036, vy - h * 0.05, 5],
    [vx - w * 0.024, vy - h * 0.02, 3],
    [vx + w * 0.11, tableY - 12, 4],
  ] as const) {
    ctx.globalAlpha = 0.88;
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Rich background oil brushwork
  for (let i = 0; i < 220; i++) {
    paintBristleStroke(ctx, r() * w, r() * h, 26 + r() * 48, 6 + r() * 12, -0.3 + r() * 0.6, r() < 0.65 ? pal.mid : pal.warm, 0.11);
  }
}

function paintNocturneTonalist(ctx: CanvasRenderingContext2D, w: number, h: number, pal: ClassicPalette, r: () => number, seed: number): void {
  const horizon = h * (0.58 + r() * 0.06);
  const moonX = w * (0.34 + r() * 0.34);
  const moonY = h * (0.22 + r() * 0.12);

  // 1. Deep Whistler Prussian-blue night veil
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, pal.deep);
  bg.addColorStop(0.55, pal.mid);
  bg.addColorStop(0.62, pal.warm);
  bg.addColorStop(1, pal.deep);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // 2. Luminous silver-pearl moon & misty halo
  const halo = ctx.createRadialGradient(moonX, moonY, 6, moonX, moonY, Math.min(w, h) * 0.42);
  halo.addColorStop(0, pal.light);
  halo.addColorStop(0.22, pal.warm);
  halo.addColorStop(1, 'rgba(8, 14, 26, 0)');
  ctx.save();
  ctx.globalAlpha = 0.78;
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 0.94;
  ctx.fillStyle = pal.light;
  ctx.beginPath();
  ctx.arc(moonX, moonY, Math.min(w, h) * 0.032, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 3. Distant silhouetted twilight horizon & cathedral spires
  ctx.save();
  ctx.fillStyle = pal.deep;
  ctx.globalAlpha = 0.88;
  ctx.beginPath();
  ctx.moveTo(0, horizon + 8);
  for (let x = 0; x <= w; x += 6) {
    const ridge = fbm1D((x / w) * 4.5, seed + 19, 3) * (h * 0.06);
    ctx.lineTo(x, horizon - ridge);
  }
  ctx.lineTo(w, horizon + 8);
  ctx.closePath();
  ctx.fill();

  // Distant lit amber lantern windows along the estuary
  ctx.fillStyle = pal.accent;
  for (let l = 0; l < 11; l++) {
    const lx = w * (0.14 + l * 0.07 + r() * 0.02);
    ctx.globalAlpha = 0.55 + r() * 0.35;
    ctx.fillRect(lx, horizon - 4 - r() * 8, 3, 4);
    ctx.globalAlpha = 0.25;
    ctx.fillRect(lx, horizon + 4, 2, 16 + r() * 28);
  }
  ctx.restore();

  // 4. Shimmering broken silver moonlight dancing down the still water
  for (let i = 0; i < 180; i++) {
    const t = r();
    const ry = horizon + 6 + t * (h - horizon - 10);
    const rx = moonX + (r() - 0.5) * (24 + t * w * 0.22);
    paintBristleStroke(ctx, rx, ry, 18 + r() * 54 * (0.5 + t), 2 + r() * 4, 0, r() < 0.75 ? pal.light : pal.accent, 0.16 + (1 - t) * 0.22);
  }

  // Soft tonalist vertical mist strokes
  for (let i = 0; i < 240; i++) {
    paintBristleStroke(ctx, r() * w, r() * h, 18 + r() * 42, 4 + r() * 10, (r() - 0.5) * 0.2, r() < 0.5 ? pal.mid : pal.warm, 0.09);
  }
}

/** Compute deterministic metadata for a procedural painting without requiring a Canvas context (testable in Node!). */
export function describeProceduralPainting(
  style: PaintingStyleId,
  seed: number,
  customTitle?: string,
): ProceduralPaintingMeta {
  const r = mulberry32((seed ^ 0x45d9f3b) >>> 0);
  const info = PAINTING_STYLES.find((s) => s.id === style) ?? PAINTING_STYLES[0];
  const titles = STUDY_TITLES[style];
  const pal = paletteForStyle(style, r);
  const title = customTitle || titles[Math.floor(r() * titles.length)];
  return {
    style,
    styleLabel: info.label,
    tradition: info.tradition,
    title,
    medium: info.medium,
    seed: seed >>> 0,
    paletteHex: [pal.deep, pal.mid, pal.warm, pal.light, pal.accent],
  };
}

/**
 * Render a complete high-resolution procedural classical oil/fresco painting onto any 2D Canvas.
 * Returns its gallery placard metadata.
 */
export function renderClassicalPainting(
  canvas: HTMLCanvasElement,
  opts: {
    style: PaintingStyleId;
    seed: number;
    customTitle?: string;
  },
): ProceduralPaintingMeta {
  const ctx = canvas.getContext('2d');
  const meta = describeProceduralPainting(opts.style, opts.seed, opts.customTitle);
  if (!ctx) return meta;

  const w = canvas.width;
  const h = canvas.height;
  const r = mulberry32((opts.seed ^ 0x45d9f3b) >>> 0);
  const pal = paletteForStyle(opts.style, r);

  ctx.clearRect(0, 0, w, h);

  switch (opts.style) {
    case 'baroque-chiaroscuro':
      paintBaroqueChiaroscuro(ctx, w, h, pal, r);
      break;
    case 'romantic-landscape':
      paintRomanticLandscape(ctx, w, h, pal, r, opts.seed >>> 0);
      break;
    case 'impressionist-pleinair':
      paintImpressionistPleinAir(ctx, w, h, pal, r);
      break;
    case 'renaissance-fresco':
      paintRenaissanceFresco(ctx, w, h, pal, r, opts.seed >>> 0);
      break;
    case 'dutch-still-life':
      paintDutchStillLife(ctx, w, h, pal, r);
      break;
    case 'nocturne-tonalist':
      paintNocturneTonalist(ctx, w, h, pal, r, opts.seed >>> 0);
      break;
  }

  applyCanvasLinenAndVarnish(ctx, w, h, opts.style, r);
  return meta;
}
