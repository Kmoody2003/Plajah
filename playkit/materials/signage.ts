// Signage atlas: shop signs and posters drawn in code (docs/plajah-3d-asset-pipeline.md §3.9). No image files.
//
// One 2048² canvas. The top three quarters hold 48 shop signs (4 × 12 cells of 512 × 128): a painted board, a border,
// the shop's name and, on some, a second line, in one of six sign-writer styles (gilt serif on oxblood, cream on
// bottle green, block capitals on black, neon on dark, enamel on cream, deco). The bottom quarter holds 8 posters
// (256 × 512): in-universe events and Plajah's own channels. Parts map into a cell with a UvMap (playkit/parts/types.ts).
// The layout (cell rects) is pure and works without a DOM; drawing needs a canvas (the browser, or OffscreenCanvas).

export const SIGNAGE_SIZE = 2048;
const SIGN_W = 512, SIGN_H = 128, SIGN_COLS = 4, SIGN_ROWS = 12;
const POSTER_W = 256, POSTER_H = 512, POSTER_Y = SIGN_H * SIGN_ROWS;

/** Shop names (original, fictional; a few are Plajah's own). [name, second line] */
export const SHOP_SIGNS: [string, string?][] = [
  ['IRONPORT DELI', 'SANDWICHES · SOUPS'], ['HARBOR LIGHT BAKERY', 'EST. 1921'], ['KESTREL BOOKS'], ['MARLOWE HARDWARE', '& SUPPLY'],
  ['BLUE HERON CAFE'], ['GRAND RIVER TAILORS', 'ALTERATIONS'], ['NOVAK & SONS', 'FINE MEATS'], ['MERIDIAN PHARMACY'],
  ['THE COPPER KETTLE'], ['LAKESIDE FLORIST'], ['ACE KEY & LOCK'], ['PRAIRIE OPTICAL', 'EYE EXAMS'],
  ['SILVER SPOON DINER', 'OPEN 24 HOURS'], ['DOWNTOWN CYCLES'], ['ROSEWOOD JEWELERS'], ['CITY NEWS', 'MAGAZINES · MAPS'],
  ['FOUNDRY COFFEE'], ['NORTHSIDE BARBER'], ['ELM STREET RECORDS', 'VINYL · TAPES'], ['VELVET THEATRE'],
  ['PORTSIDE OYSTER BAR'], ['MAPLE & IRON'], ['LANTERN BOOKSHOP'], ['HALCYON TRAVEL'],
  ['UNION SHOE REPAIR'], ['PEARL LAUNDRY'], ['OAKLEY GROCERS', 'FRESH PRODUCE'], ['STERLING SAVINGS'],
  ['BELLWETHER WINES'], ['CORNER MARKET'], ['GALLERY 21'], ['TWIN PINES PHOTO'],
  ['RIVETER WORKWEAR'], ['NIGHTHAWK CINEMA'], ['APEX AUTO PARTS'], ['CHORA MUSIC', 'INSTRUMENTS · LESSONS'],
  ['REELLO VIDEO'], ['PLAJAH STORE'], ['SAFFRON KITCHEN'], ['GOLDEN LANTERN', 'NOODLES'],
  ['CASA VERDE'], ['LUNA NAILS'], ['IRONWORKS GYM'], ['STATE STREET DENTAL'],
  ['WILLOW BRIDAL'], ['KEYSTONE INSURANCE'], ['BRIGHTWATER PETS'], ['HARBORVIEW HOTEL'],
];

/** Posters: [headline, sub line, palette]. */
export const POSTERS: [string, string, [string, string, string]][] = [
  ['IRONPORT NIGHT GP', 'DEC 19 – 21 · GRAND CIRCUIT', ['#0c1230', '#e8203a', '#ffffff']],
  ['RACE THE CITY', 'PLAJAH MOTORSPORT APEX', ['#111111', '#f2b705', '#ffffff']],
  ['CHORA', 'EVERY SONG · EVERY ARTIST', ['#2a0d45', '#ff5fa2', '#fff4fb']],
  ['PULSE 8.3', 'LIVE ALL NIGHT', ['#050a14', '#21e6ff', '#d8fbff']],
  ['WINTER SEASON', 'IRONPORT SYMPHONY', ['#f3ece0', '#8a1c1c', '#1d1d1d']],
  ['HARBOR FESTIVAL', 'FOOD · MUSIC · LIGHTS', ['#0d3b4f', '#ffb347', '#fff7e6']],
  ['MOVE MORE', 'VIGOR 8.8 · CLASSES DAILY', ['#e9f5ec', '#1f8a4c', '#10301d']],
  ['NEW EXHIBIT', 'IRONPORT MUSEUM OF ART', ['#1b1b1b', '#c9a227', '#f5f0e6']],
];

/**
 * A cell's rect for a UvMap: [u0, v_bottom, u1, v_top]. The texture is uploaded with flipY = false, so v = 0 is the
 * canvas's top row: a panel's bottom edge (t = 0) maps to the cell's bottom (larger canvas y).
 */
function rect(px: number, py: number, w: number, h: number): [number, number, number, number] {
  const S = SIGNAGE_SIZE;
  return [px / S, (py + h) / S, (px + w) / S, py / S];
}
export const signRect = (i: number) => { const k = ((i % SHOP_SIGNS.length) + SHOP_SIGNS.length) % SHOP_SIGNS.length; return rect((k % SIGN_COLS) * SIGN_W, Math.floor(k / SIGN_COLS) * SIGN_H, SIGN_W, SIGN_H); };
export const posterRect = (i: number) => { const k = ((Math.floor(i) % POSTERS.length) + POSTERS.length) % POSTERS.length; return rect(k * POSTER_W, POSTER_Y, POSTER_W, POSTER_H); };
/** A sign's width : height (boards are made to this so the lettering isn't stretched). */
export const SIGN_ASPECT = SIGN_W / SIGN_H;
export const POSTER_ASPECT = POSTER_W / POSTER_H;

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const STYLES = [
  // [board, border, text, font, glow]
  { board: '#5a1414', border: '#c9a24a', text: '#e8c46a', font: 'bold {s}px Georgia, "Times New Roman", serif', glow: '' },
  { board: '#173a2a', border: '#e9dfc4', text: '#efe6cc', font: 'bold {s}px "Trebuchet MS", Verdana, sans-serif', glow: '' },
  { board: '#121212', border: '#3a3a3a', text: '#f4f4f0', font: '900 {s}px Impact, "Arial Black", sans-serif', glow: '' },
  { board: '#0b0d14', border: '#1d2230', text: '#ff4f8b', font: 'bold {s}px "Segoe UI", Arial, sans-serif', glow: '#ff4f8b' },
  { board: '#efe6d2', border: '#1f3a5a', text: '#1f3a5a', font: 'bold {s}px Georgia, serif', glow: '' },
  { board: '#1b2a3a', border: '#d8b25a', text: '#f0d48a', font: '600 {s}px "Copperplate Gothic Light", "Palatino Linotype", serif', glow: '' },
];

function fitText(g: Ctx, text: string, font: string, maxW: number, maxS: number): number {
  let s = maxS;
  while (s > 10) { g.font = font.replace('{s}', String(s)); if (g.measureText(text).width <= maxW) break; s -= 2; }
  return s;
}

function drawSign(g: Ctx, x: number, y: number, i: number) {
  const [name, sub] = SHOP_SIGNS[i];
  const st = STYLES[(i * 5 + 1) % STYLES.length];
  g.save();
  g.fillStyle = st.board; g.fillRect(x, y, SIGN_W, SIGN_H);
  // painted-board grain: faint horizontal streaks
  g.globalAlpha = 0.06;
  for (let k = 0; k < 14; k++) { g.fillStyle = k % 2 ? '#ffffff' : '#000000'; g.fillRect(x, y + ((k * 37 + i * 11) % SIGN_H), SIGN_W, 2); }
  g.globalAlpha = 1;
  g.strokeStyle = st.border; g.lineWidth = 5; g.strokeRect(x + 8, y + 8, SIGN_W - 16, SIGN_H - 16);
  g.lineWidth = 1.5; g.strokeRect(x + 15, y + 15, SIGN_W - 30, SIGN_H - 30);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = st.text;
  if (st.glow) { g.shadowColor = st.glow; g.shadowBlur = 14; }
  const mainS = fitText(g, name, st.font, SIGN_W - 56, sub ? 50 : 64);
  g.font = st.font.replace('{s}', String(mainS));
  g.fillText(name, x + SIGN_W / 2, y + SIGN_H / 2 - (sub ? 13 : 0));
  if (sub) {
    const subFont = st.font.replace('bold ', '').replace('900 ', '').replace('600 ', '');
    const s2 = fitText(g, sub, subFont, SIGN_W - 90, 20);
    g.font = subFont.replace('{s}', String(s2));
    g.fillText(sub, x + SIGN_W / 2, y + SIGN_H / 2 + 30);
  }
  g.restore();
}

function drawPoster(g: Ctx, x: number, y: number, i: number) {
  const [head, sub, [bg, accent, ink]] = POSTERS[i];
  const W = POSTER_W, H = POSTER_H;
  g.save();
  g.beginPath(); g.rect(x, y, W, H); g.clip();
  g.fillStyle = bg; g.fillRect(x, y, W, H);
  // a different graphic per poster: racing stripes, sun discs, waveform, rings, bars
  g.globalAlpha = 0.9;
  if (i === 0 || i === 1) {
    for (let k = 0; k < 5; k++) { g.fillStyle = k % 2 ? ink : accent; g.beginPath(); g.moveTo(x - 40 + k * 34, y + H); g.lineTo(x + 60 + k * 34, y + H); g.lineTo(x + W + 40, y + 90 + k * 30); g.lineTo(x + W + 40, y + 40 + k * 30); g.closePath(); g.fill(); }
  } else if (i === 2 || i === 3) {
    g.strokeStyle = accent; g.lineWidth = 6; g.shadowColor = accent; g.shadowBlur = i === 3 ? 18 : 0;
    g.beginPath();
    for (let k = 0; k <= 60; k++) { const px = x + 14 + (k / 60) * (W - 28), amp = Math.sin(k * 0.7 + i) * Math.sin(k * 0.13) * 90; g.lineTo(px, y + 300 + amp); }
    g.stroke(); g.shadowBlur = 0;
  } else if (i === 4 || i === 7) {
    g.fillStyle = accent; g.fillRect(x + 28, y + 150, W - 56, 220);
    g.fillStyle = bg; g.beginPath(); g.arc(x + W / 2, y + 260, 70, 0, Math.PI * 2); g.fill();
    g.strokeStyle = ink; g.lineWidth = 3; g.strokeRect(x + 20, y + 142, W - 40, 236);
  } else {
    for (let k = 0; k < 6; k++) { g.strokeStyle = k % 2 ? accent : ink; g.lineWidth = 10; g.beginPath(); g.arc(x + W / 2, y + 290, 30 + k * 22, 0, Math.PI * 2); g.stroke(); }
  }
  g.globalAlpha = 1;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = ink;
  const hs = fitText(g, head, '900 {s}px Impact, "Arial Black", sans-serif', W - 30, 46);
  g.font = `900 ${hs}px Impact, "Arial Black", sans-serif`;
  g.fillText(head, x + W / 2, y + 70);
  g.fillStyle = accent; g.fillRect(x + 40, y + 102, W - 80, 4);
  const ss = fitText(g, sub, 'bold {s}px "Segoe UI", Arial, sans-serif', W - 30, 17);
  g.fillStyle = ink; g.font = `bold ${ss}px "Segoe UI", Arial, sans-serif`;
  g.fillText(sub, x + W / 2, y + H - 46);
  g.restore();
}

/** Draw the whole atlas onto a fresh canvas (browser or OffscreenCanvas). */
export function drawSignageAtlas(): HTMLCanvasElement | OffscreenCanvas {
  const c: HTMLCanvasElement | OffscreenCanvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(SIGNAGE_SIZE, SIGNAGE_SIZE) : Object.assign(document.createElement('canvas'), { width: SIGNAGE_SIZE, height: SIGNAGE_SIZE });
  const g = c.getContext('2d') as Ctx;
  g.fillStyle = '#202020'; g.fillRect(0, 0, SIGNAGE_SIZE, SIGNAGE_SIZE);
  SHOP_SIGNS.forEach((_, i) => drawSign(g, (i % SIGN_COLS) * SIGN_W, Math.floor(i / SIGN_COLS) * SIGN_H, i));
  POSTERS.forEach((_, i) => drawPoster(g, i * POSTER_W, POSTER_Y, i));
  return c;
}
