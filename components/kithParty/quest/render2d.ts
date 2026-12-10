/**
 * Kith Quest — Canvas 2D renderer. Painterly parallax per biome, lazily-baked terrain chunks
 * (pixels over draw calls: static ground is painted once per 16×16-tile chunk), additive glow pass,
 * particles driven by sim events. Reads QuestState only; never mutates it.
 */
import {T, TILE, type Biome} from './level';
import {MOVE, isEnemy, playerLashBox, type QuestState, type Ent, type Shot} from './sim';
import {questCharacter, questPortrait} from './roster';

const CHUNK = 16;
const VIEW_W = 960;

interface Palette {
 sky: [string, string, string]; far: string; mid: string; near: string; fog: string;
 earthTop: string; earth: string; earthDeep: string; rim: string; lip: string; lipHi: string; blade: string;
 ledge: string; ledgeHi: string; accent: string; light: string;
 ray: string; cloudHi: string; cloudLo: string; bloom: string; water: string;
 ambient: 'fireflies' | 'mist' | 'embers' | 'pollen' | 'starlight' | 'bubbles' | 'snow' | 'petals';
}
const PAL: Record<Biome, Palette> = {
 moss: {
  sky: ['#0d2340', '#2a4f6e', '#e9a77a'], far: '#33577a', mid: '#1d3a52', near: '#0d1f2e', fog: 'rgba(160,220,230,.12)',
  earthTop: '#5b3d52', earth: '#3a2740', earthDeep: '#1b1424', rim: '#140e1c', lip: '#3fae7a', lipHi: '#a8f0a0', blade: '#62d38e',
  ledge: '#6d4a3a', ledgeHi: '#c99a6a', accent: '#8ff7d0', light: '#fff1c4',
  ray: 'rgba(255,232,175,.11)', cloudHi: 'rgba(255,236,210,.26)', cloudLo: 'rgba(65,98,132,.32)', bloom: '#ffd08a', water: 'rgba(80,210,190,.28)',
  ambient: 'fireflies',
 },
 falls: {
  sky: ['#4ea9cf', '#9cdbf2', '#fde3c2'], far: '#7cb0cc', mid: '#5285a6', near: '#244862', fog: 'rgba(255,255,255,.18)',
  earthTop: '#6c7f96', earth: '#4b5c74', earthDeep: '#26324a', rim: '#1d2638', lip: '#59c3a0', lipHi: '#c9f7d8', blade: '#7fe0b2',
  ledge: '#7b6a5a', ledgeHi: '#e4caa2', accent: '#d8fbff', light: '#ffffff',
  ray: 'rgba(255,250,230,.16)', cloudHi: 'rgba(255,255,255,.55)', cloudLo: 'rgba(130,175,210,.35)', bloom: '#d8fbff', water: 'rgba(130,235,255,.34)',
  ambient: 'mist',
 },
 keep: {
  sky: ['#0b0820', '#2b1846', '#7a3a5e'], far: '#3a2752', mid: '#22183a', near: '#110b1f', fog: 'rgba(255,170,120,.09)',
  earthTop: '#5a4a6a', earth: '#3b3049', earthDeep: '#1b1526', rim: '#0e0a16', lip: '#8b7aa0', lipHi: '#d8c8ee', blade: '#7d6c92',
  ledge: '#5c4436', ledgeHi: '#b48a62', accent: '#ffb46b', light: '#ffd28a',
  ray: 'rgba(255,180,115,.10)', cloudHi: 'rgba(205,155,215,.18)', cloudLo: 'rgba(30,18,52,.36)', bloom: '#ffb46b', water: 'rgba(165,115,210,.24)',
  ambient: 'embers',
 },
 sunbloom: {
  sky: ['#1b6278', '#68be9a', '#fde29b'], far: '#4d9288', mid: '#2f6b64', near: '#173b3a', fog: 'rgba(255,244,196,.15)',
  earthTop: '#6d503a', earth: '#4b3328', earthDeep: '#261816', rim: '#190e0e', lip: '#54bd62', lipHi: '#d8fa98', blade: '#7ae272',
  ledge: '#7d563c', ledgeHi: '#f0c482', accent: '#ffe680', light: '#fff8d4',
  ray: 'rgba(255,240,165,.18)', cloudHi: 'rgba(255,252,235,.64)', cloudLo: 'rgba(105,165,175,.32)', bloom: '#ff9ec4', water: 'rgba(110,235,210,.30)',
  ambient: 'pollen',
 },
 lagoon: {
  sky: ['#1f7fa6', '#7fd4d8', '#ffd9a8'], far: '#5fa9b8', mid: '#2f7f8a', near: '#164a55', fog: 'rgba(210,255,250,.16)',
  earthTop: '#e8c890', earth: '#b98c62', earthDeep: '#5d4433', rim: '#3a2a22', lip: '#f4ddb0', lipHi: '#fff6dc', blade: '#58c79a',
  ledge: '#9a6c4a', ledgeHi: '#f0caa0', accent: '#9ff7ff', light: '#fff8e0',
  ray: 'rgba(255,250,220,.16)', cloudHi: 'rgba(255,255,255,.62)', cloudLo: 'rgba(120,190,205,.32)', bloom: '#ff9ab8', water: 'rgba(60,200,215,.42)',
  ambient: 'bubbles',
 },
 frost: {
  sky: ['#18234f', '#4a6aa8', '#c8b8e8'], far: '#7c8fc4', mid: '#4d5f94', near: '#24305c', fog: 'rgba(225,240,255,.16)',
  earthTop: '#8aa0c8', earth: '#5a6a98', earthDeep: '#283358', rim: '#1b2240', lip: '#f4f9ff', lipHi: '#ffffff', blade: '#d8ecff',
  ledge: '#7d86a8', ledgeHi: '#e8f2ff', accent: '#bff3ff', light: '#f4fbff',
  ray: 'rgba(220,240,255,.12)', cloudHi: 'rgba(235,240,255,.34)', cloudLo: 'rgba(60,80,140,.34)', bloom: '#9fe8ff', water: 'rgba(150,220,255,.36)',
  ambient: 'snow',
 },
 orchard: {
  sky: ['#4f8fc8', '#a8d8e8', '#ffe8c8'], far: '#8fb8a8', mid: '#5f9070', near: '#2e5640', fog: 'rgba(255,240,235,.15)',
  earthTop: '#7a5a3e', earth: '#5a4030', earthDeep: '#2a1d18', rim: '#1d1410', lip: '#6cc860', lipHi: '#d8ffa0', blade: '#86dc6e',
  ledge: '#a8743c', ledgeHi: '#ffd48a', accent: '#ffcf6a', light: '#fffaf0',
  ray: 'rgba(255,245,220,.16)', cloudHi: 'rgba(255,255,255,.6)', cloudLo: 'rgba(150,190,210,.3)', bloom: '#ffb0d0', water: 'rgba(110,210,220,.3)',
  ambient: 'petals',
 },
 dream: {
  sky: ['#0b0a2a', '#2a2560', '#6a4f8e'], far: '#3a3a78', mid: '#232458', near: '#121236', fog: 'rgba(190,170,255,.13)',
  earthTop: '#4a4a7a', earth: '#30305a', earthDeep: '#16162e', rim: '#0c0c20', lip: '#5fb08e', lipHi: '#c8ffe4', blade: '#7fd6b0',
  ledge: '#5a4a72', ledgeHi: '#c8b0f0', accent: '#c8b0ff', light: '#f0e8ff',
  ray: 'rgba(200,180,255,.10)', cloudHi: 'rgba(210,195,255,.2)', cloudLo: 'rgba(40,30,90,.36)', bloom: '#ffd8f0', water: 'rgba(120,110,210,.38)',
  ambient: 'fireflies',
 },
 ember: {
  sky: ['#1a0a12', '#5a1a1e', '#e8683a'], far: '#5a2a2a', mid: '#38181c', near: '#1a0c10', fog: 'rgba(255,120,60,.12)',
  earthTop: '#4a3438', earth: '#2e2024', earthDeep: '#140c0e', rim: '#0a0507', lip: '#6a4a48', lipHi: '#ff9a5a', blade: '#8a5a4a',
  ledge: '#4a3434', ledgeHi: '#ff8a4a', accent: '#ffb060', light: '#ffd8a0',
  ray: 'rgba(255,140,70,.10)', cloudHi: 'rgba(255,150,110,.2)', cloudLo: 'rgba(50,15,20,.42)', bloom: '#ff8a3a', water: 'rgba(255,120,40,.5)',
  ambient: 'embers',
 },
 cloud: {
  sky: ['#5aa0e8', '#a8d4ff', '#fff0f4'], far: '#d8e8ff', mid: '#b8d0f4', near: '#8fb0e0', fog: 'rgba(255,255,255,.24)',
  earthTop: '#f8fbff', earth: '#d8e4f8', earthDeep: '#a8b8dc', rim: '#8898c4', lip: '#ffffff', lipHi: '#ffffff', blade: '#ffe6a8',
  ledge: '#f0f4ff', ledgeHi: '#ffffff', accent: '#ffe6a8', light: '#ffffff',
  ray: 'rgba(255,250,235,.2)', cloudHi: 'rgba(255,255,255,.75)', cloudLo: 'rgba(170,200,240,.34)', bloom: '#ffd76a', water: 'rgba(170,210,255,.3)',
  ambient: 'pollen',
 },
 heart: {
  sky: ['#0a0614', '#2a1440', '#a8486a'], far: '#3a2450', mid: '#251838', near: '#120c1e', fog: 'rgba(255,190,120,.12)',
  earthTop: '#6a5468', earth: '#43344a', earthDeep: '#1c1424', rim: '#0e0914', lip: '#c8a060', lipHi: '#ffe0a0', blade: '#b08a50',
  ledge: '#6a4a3a', ledgeHi: '#e8b47a', accent: '#ffd27a', light: '#fff0c8',
  ray: 'rgba(255,200,130,.13)', cloudHi: 'rgba(255,190,200,.18)', cloudLo: 'rgba(30,15,45,.4)', bloom: '#ffcf7a', water: 'rgba(180,140,230,.3)',
  ambient: 'embers',
 },
 starwell: {
  sky: ['#061024', '#143359', '#2b6782'], far: '#1c4469', mid: '#112a46', near: '#091829', fog: 'rgba(120,235,245,.11)',
  earthTop: '#3e4e6e', earth: '#273452', earthDeep: '#121a2e', rim: '#090e1b', lip: '#3ec7b0', lipHi: '#a6fff0', blade: '#5de2c8',
  ledge: '#4d4c72', ledgeHi: '#a8b8f0', accent: '#80f4ff', light: '#d4fbff',
  ray: 'rgba(120,235,255,.14)', cloudHi: 'rgba(165,235,255,.22)', cloudLo: 'rgba(18,45,82,.38)', bloom: '#9fd8ff', water: 'rgba(85,220,245,.36)',
  ambient: 'starlight',
 },
};

/* --------------------------- small helpers ---------------------------- */
const hash = (a: number, b: number, c = 0) => { let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function mulberry(seed: number) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a: number, b: number) => v < a ? a : v > b ? b : v;
function mix(c1: string, c2: string, t: number) {
 const p = (c: string) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
 const a = p(c1), b = p(c2);
 return `rgb(${a.map((v, i) => Math.round(lerp(v, b[i], t))).join(',')})`;
}
function glowSprite(color: string, size = 128) {
 const c = document.createElement('canvas'); c.width = c.height = size;
 const g = c.getContext('2d')!, gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
 gr.addColorStop(0, color); gr.addColorStop(.25, color + 'aa'); gr.addColorStop(1, color + '00');
 g.fillStyle = gr; g.fillRect(0, 0, size, size);
 return c;
}

interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string; kind: 'dot' | 'ring' | 'leaf' | 'star' | 'text' | 'shard' | 'streak'; rot: number; g: number; text?: string; add?: boolean; }

export interface QuestRenderer { render(s: QuestState, dt: number): void; resize(): void; dispose(): void; shake(n: number): void; }

export function createQuestRenderer(canvas: HTMLCanvasElement, s0: QuestState): QuestRenderer {
 const ctx = canvas.getContext('2d', { alpha: false })!;
 const level = s0.level, pal = PAL[level.biome];
 const char = questCharacter(s0.player.character);
 const traits = s0.player.traits;
 const sprite = new Image(); sprite.decoding = 'async'; sprite.src = questPortrait(char);
 let spriteReady = false; sprite.onload = () => { spriteReady = true; };
 const glow = { warm: glowSprite('#ffd28a'), cool: glowSprite('#9ff7e8'), kith: glowSprite(traits.glow), red: glowSprite('#ff5a6e'), white: glowSprite('#ffffff'), violet: glowSprite('#c79bff'), ember: glowSprite('#ff7a30') };
 let scale = 1, vw = VIEW_W, vh = 540, dpr = 1;
 const cam = { x: s0.player.x - 300, y: s0.player.y - 300, look: 0, shake: 0, sx: 0, sy: 0 };
 const particles: Particle[] = [];
 const trail: { x: number; y: number; a: number; f: number; rot: number }[] = [];
 let lastSeq = 0, time = 0;
 const chunks = new Map<string, HTMLCanvasElement>();
 let chunkScale = 1;

 /* ----------------------------- layers ------------------------------ */
 const LW = 1600, LH = 700;
 const layers = buildLayers(level.biome, pal, LW, LH);

 function resize() {
  const r = canvas.getBoundingClientRect();
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(320, Math.round(r.width * dpr)), h = Math.max(200, Math.round(r.height * dpr));
  // cap internal resolution (canon: iGPU baseline) — 1600 px wide is plenty for 2D
  const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  const cap = Math.min(1, (coarse ? 1280 : 1600) / w);
  canvas.width = Math.round(w * cap); canvas.height = Math.round(h * cap);
  // keep ~540 world px of height visible; wide phones show up to 960 px across, tall screens at least 480
  vw = Math.max(480, Math.min(VIEW_W, canvas.width / canvas.height * 540));
  scale = canvas.width / vw; vh = canvas.height / scale;
  const cs = Math.min(1.75, Math.max(1, Math.round(scale * 4) / 4));
  if (cs !== chunkScale) { chunkScale = cs; chunks.clear(); }
 }
 resize();

 /* --------------------------- terrain bake -------------------------- */
 function tile(s: QuestState, c: number, r: number) { if (c < 0 || c >= level.w) return T.SOLID; if (r < 0) return T.EMPTY; if (r >= level.h) return T.SOLID; return s.tiles[r * level.w + c]; }
 const baseTile = (c: number, r: number) => { if (c < 0 || c >= level.w) return T.SOLID; if (r < 0) return T.EMPTY; if (r >= level.h) return T.SOLID; return level.tiles[r * level.w + c]; };
 const isGround = (v: number) => v === T.SOLID || v === T.ICE;
 const openAbove = (v: number) => v === T.EMPTY || v === T.ONEWAY || v === T.SPIKES || v === T.BRICK || v === T.BOX || v === T.CRUMBLE || v === T.WATER || v === T.LAVA;
 /** Masonry biomes paint their ground as cut stone. */
 const stony = level.biome === 'keep' || level.biome === 'starwell' || level.biome === 'heart' || level.biome === 'ember';
 function surfaceDepth(c: number, r: number) { let d = 0; while (d < 8 && isGround(baseTile(c, r - d - 1))) d++; return d; }

 function bakeChunk(cx: number, cy: number) {
  const key = cx + ',' + cy;
  let cv = chunks.get(key);
  if (cv) return cv;
  if (chunks.size > 40) { const first = chunks.keys().next().value!; chunks.delete(first); }
  cv = document.createElement('canvas');
  const px = CHUNK * TILE * chunkScale; cv.width = cv.height = Math.ceil(px);
  const g = cv.getContext('2d')!;
  g.scale(chunkScale, chunkScale);
  g.translate(-cx * CHUNK * TILE, -cy * CHUNK * TILE);
  const c0 = cx * CHUNK - 1, c1 = cx * CHUNK + CHUNK, r0 = cy * CHUNK - 1, r1 = cy * CHUNK + CHUNK;
  // pass 1: ground fill
  for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) {
   const v = baseTile(c, r), x = c * TILE, y = r * TILE;
   if (isGround(v)) {
    const d = surfaceDepth(c, r);
    const shade = (k: number) => k <= 3 ? mix(pal.earthTop, pal.earth, clamp(k / 3, 0, 1)) : mix(pal.earth, pal.earthDeep, clamp((k - 3) / 5, 0, 1));
    const gr = g.createLinearGradient(0, y, 0, y + TILE); gr.addColorStop(0, shade(d)); gr.addColorStop(1, shade(d + 1));
    g.fillStyle = gr;
    g.fillRect(x - .5, y - .5, TILE + 1, TILE + 1);
    if (v === T.ICE) {
     // glassy ice: cool gradient, a diagonal shine and a few frozen bubbles
     const ig = g.createLinearGradient(x, y, x + TILE, y + TILE); ig.addColorStop(0, '#d8f4ff'); ig.addColorStop(.55, '#8fd0f0'); ig.addColorStop(1, '#5a98c8');
     g.fillStyle = ig; g.fillRect(x - .5, y - .5, TILE + 1, TILE + 1);
     g.fillStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.moveTo(x + 4, y + 26); g.lineTo(x + 20, y + 4); g.lineTo(x + 25, y + 4); g.lineTo(x + 9, y + 26); g.fill();
     g.fillStyle = 'rgba(255,255,255,.4)'; g.beginPath(); g.arc(x + 22 + hash(c, r) * 6, y + 20, 1.6, 0, Math.PI * 2); g.arc(x + 8, y + 9 + hash(r, c) * 8, 1.1, 0, Math.PI * 2); g.fill();
     continue;
    }
    if (stony) {
     g.strokeStyle = level.biome === 'starwell' ? 'rgba(90,235,245,.22)' : level.biome === 'ember' ? 'rgba(0,0,0,.45)' : level.biome === 'heart' ? 'rgba(255,200,130,.12)' : 'rgba(0,0,0,.28)'; g.lineWidth = 1.5;
     const off = (r % 2) * 16;
     g.beginPath(); g.moveTo(x, y + .75); g.lineTo(x + TILE, y + .75); g.moveTo(x + off + .5, y); g.lineTo(x + off + .5, y + TILE); g.moveTo(x + off + 16.5, y + 16); g.lineTo(x + off + 16.5, y + TILE); g.moveTo(x, y + 16.5); g.lineTo(x + TILE, y + 16.5); g.stroke();
     g.fillStyle = level.biome === 'starwell' ? 'rgba(130,245,255,.06)' : 'rgba(255,255,255,.035)'; g.fillRect(x + 2, y + 2, 12, 5);
     if (level.biome === 'starwell' && hash(c, r, 11) > .85) { g.fillStyle = 'rgba(143,247,208,.28)'; g.fillRect(x + 12, y + 8, 8, 3); }
     if (level.biome === 'ember' && hash(c, r, 13) > .78) { g.strokeStyle = 'rgba(255,120,40,.55)'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(x + 4, y + 10 + hash(c, r) * 10); g.lineTo(x + 14, y + 16); g.lineTo(x + 26, y + 12 + hash(r, c) * 12); g.stroke(); }
     if (level.biome === 'heart' && hash(c, r, 17) > .9) { g.fillStyle = 'rgba(255,210,122,.22)'; g.beginPath(); g.arc(x + 16, y + 16, 3, 0, Math.PI * 2); g.fill(); }
    } else {
     const n = 2 + Math.floor(hash(c, r) * 3);
     for (let i = 0; i < n; i++) {
      const hx = hash(c, r, i + 1), hy = hash(r, c, i + 7), hs = hash(c + i, r - i);
      g.fillStyle = `rgba(${level.biome === 'sunbloom' || level.biome === 'lagoon' || level.biome === 'orchard' ? '255,232,175' : level.biome === 'moss' || level.biome === 'dream' ? '255,220,255' : level.biome === 'cloud' ? '255,255,255' : '220,240,255'},${(level.biome === 'cloud' ? .22 : .04) + hs * .06})`;
      g.beginPath(); g.ellipse(x + hx * TILE, y + hy * TILE, 3 + hs * 6, 2 + hs * 4, hs * 3, 0, Math.PI * 2); g.fill();
     }
     if (d > 1 && hash(c * 3, r) > .86) { g.fillStyle = 'rgba(0,0,0,.18)'; g.beginPath(); g.ellipse(x + 16, y + 16, 9, 6, hash(c, r) * 3, 0, Math.PI * 2); g.fill(); g.fillStyle = 'rgba(255,255,255,.06)'; g.beginPath(); g.ellipse(x + 14, y + 13, 6, 3, 0, 0, Math.PI * 2); g.fill(); }
    }
   } else if (v === T.SLOPE_UP || v === T.SLOPE_DOWN) {
    g.fillStyle = pal.earthTop;
    g.beginPath();
    if (v === T.SLOPE_UP) { g.moveTo(x - .5, y + TILE + .5); g.lineTo(x + TILE + .5, y - .5); g.lineTo(x + TILE + .5, y + TILE + .5); }
    else { g.moveTo(x - .5, y - .5); g.lineTo(x + TILE + .5, y + TILE + .5); g.lineTo(x - .5, y + TILE + .5); }
    g.closePath(); g.fill();
   }
  }
  // pass 2: rims on exposed sides
  for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) {
   const v = baseTile(c, r); if (!isGround(v)) continue;
   const x = c * TILE, y = r * TILE;
   g.fillStyle = pal.rim;
   if (openAbove(baseTile(c - 1, r)) && baseTile(c - 1, r) !== T.SLOPE_DOWN) { g.fillRect(x, y, 5, TILE); g.fillStyle = 'rgba(255,255,255,.07)'; g.fillRect(x + 5, y, 2, TILE); g.fillStyle = pal.rim; }
   if (openAbove(baseTile(c + 1, r)) && baseTile(c + 1, r) !== T.SLOPE_UP) { g.fillRect(x + TILE - 5, y, 5, TILE); }
   if (openAbove(baseTile(c, r + 1)) && r + 1 < level.h) {
    g.fillRect(x, y + TILE - 6, TILE, 6);
    if (level.biome !== 'keep' && hash(c, r, 41) > .45) {
     g.strokeStyle = pal.lip; g.lineWidth = 2;
     g.beginPath(); g.moveTo(x + 10, y + TILE); g.quadraticCurveTo(x + 14, y + TILE + 9, x + 9, y + TILE + 15); g.stroke();
    }
   }
  }
  // pass 3: grass / moss / cap stones on top surfaces and slopes
  for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) {
   const v = baseTile(c, r), x = c * TILE, y = r * TILE;
   const above = baseTile(c, r - 1);
   if (isGround(v) && openAbove(above)) lip(g, x, y, x + TILE, y, c, r);
   if (v === T.SLOPE_UP) lip(g, x, y + TILE, x + TILE, y, c, r);
   if (v === T.SLOPE_DOWN) lip(g, x, y, x + TILE, y + TILE, c, r);
   if (v === T.ONEWAY) ledge(g, x, y, c, r);
   if (v === T.SPIKES) spikes(g, x, y, c);
  }
  // pass 4: decorations on the surface
  for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) {
   const v = baseTile(c, r); if (!isGround(v) || !openAbove(baseTile(c, r - 1)) || baseTile(c, r - 1) !== T.EMPTY) continue;
   deco(g, c * TILE, r * TILE, c, r);
  }
  chunks.set(key, cv);
  return cv;
 }

 function lip(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, c: number, r: number) {
  const len = Math.hypot(x1 - x0, y1 - y0), nx = (y0 - y1) / len, ny = (x1 - x0) / len; // normal pointing down-ish
  const bare = level.biome === 'keep' || level.biome === 'ember';
  const steps = 6, thick = bare ? 7 : level.biome === 'cloud' || level.biome === 'frost' ? 12 : 10;
  g.fillStyle = pal.lip;
  g.beginPath();
  g.moveTo(x0 - 1, y0 - 2);
  for (let i = 0; i <= steps; i++) { const t = i / steps, bump = Math.sin((c * 7 + r * 3 + i) * 1.7) * 1.8; g.lineTo(lerp(x0, x1, t), lerp(y0, y1, t) - 2 + bump * .4); }
  for (let i = steps; i >= 0; i--) { const t = i / steps, sag = thick + Math.sin((c * 5 + i * 2.3)) * 3 + (bare ? 0 : hash(c, i) * 3.5); g.lineTo(lerp(x0, x1, t) + nx * sag, lerp(y0, y1, t) + ny * sag); }
  g.closePath(); g.fill();
  g.strokeStyle = pal.lipHi; g.lineWidth = 2.2; g.globalAlpha = .78;
  g.beginPath(); g.moveTo(x0, y0 - 1.5); g.lineTo(x1, y1 - 1.5); g.stroke(); g.globalAlpha = 1;
  if (level.biome === 'frost') {
   // snow cap with icicles
   g.fillStyle = 'rgba(200,235,255,.9)';
   for (let i = 0; i < 3; i++) { if (hash(c, r, i + 50) < .45) continue; const ix = lerp(x0, x1, .2 + i * .3), iy = lerp(y0, y1, .2 + i * .3) + thick - 2, ih = 6 + hash(r, c, i) * 12; g.beginPath(); g.moveTo(ix - 3, iy); g.lineTo(ix, iy + ih); g.lineTo(ix + 3, iy); g.fill(); }
  } else if (level.biome === 'cloud') {
   // puffy cloud lip
   g.fillStyle = '#ffffff';
   for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(lerp(x0, x1, .15 + i * .35), lerp(y0, y1, .15 + i * .35) + 2, 7 + hash(c, i) * 4, 0, Math.PI * 2); g.fill(); }
   g.fillStyle = 'rgba(160,190,240,.35)'; g.beginPath(); g.ellipse(lerp(x0, x1, .5), lerp(y0, y1, .5) + thick + 2, 14, 3, 0, 0, Math.PI * 2); g.fill();
  } else if (!bare) {
   g.strokeStyle = pal.blade; g.lineWidth = 1.7; g.lineCap = 'round';
   for (let i = 0; i < 5; i++) {
    const t = hash(c, r, i), bx = lerp(x0, x1, t), by = lerp(y0, y1, t) - 1, h = 5 + hash(r, c, i) * 9, lean = (hash(i, c) - .5) * 7;
    g.beginPath(); g.moveTo(bx, by); g.quadraticCurveTo(bx + lean * .3, by - h * .6, bx + lean, by - h); g.stroke();
   }
   // studio ghibli wildflower / glow-bud tufts
   if (hash(c, r, 71) > .58) {
    const bt = .25 + hash(r, c, 71) * .5, bx = lerp(x0, x1, bt), by = lerp(y0, y1, bt) - 6;
    g.fillStyle = pal.bloom; g.beginPath(); g.arc(bx, by, 2.6, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff9d8'; g.beginPath(); g.arc(bx, by, 1.1, 0, Math.PI * 2); g.fill();
   }
   // moss drips down exposed faces
   if (hash(c, r, 99) > .55) { g.fillStyle = pal.lip; const dx = x0 + hash(c, r, 5) * 24 + 4, dh = 7 + hash(r, c, 3) * 14; g.beginPath(); g.ellipse(dx, lerp(y0, y1, .5) + thick + dh * .4, 2.3, dh * .5, 0, 0, Math.PI * 2); g.fill(); }
  } else {
   g.fillStyle = 'rgba(0,0,0,.25)'; for (let i = 0; i < 2; i++) g.fillRect(lerp(x0, x1, i * .5) + 15, lerp(y0, y1, i * .5) - 1, 1.5, thick);
  }
 }
 function ledge(g: CanvasRenderingContext2D, x: number, y: number, c: number, r: number) {
  if (level.biome === 'keep' || level.biome === 'ember' || level.biome === 'heart') {
   g.fillStyle = pal.earthTop; g.fillRect(x, y, TILE, 10); g.fillStyle = pal.lipHi; g.globalAlpha = .5; g.fillRect(x, y, TILE, 2); g.globalAlpha = 1;
   g.fillStyle = pal.rim; g.fillRect(x, y + 10, TILE, 3);
   if (baseTile(c - 1, r) !== T.ONEWAY || c % 3 === 0) { g.fillStyle = pal.earth; g.beginPath(); g.moveTo(x + 4, y + 12); g.lineTo(x + 16, y + 26); g.lineTo(x + 20, y + 12); g.fill(); }
   return;
  }
  g.fillStyle = pal.ledge; g.beginPath(); g.roundRect(x - .5, y, TILE + 1, 11, 3); g.fill();
  g.fillStyle = pal.ledgeHi; g.fillRect(x, y + 1, TILE, 2);
  g.strokeStyle = 'rgba(0,0,0,.3)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x + 16, y + 3); g.lineTo(x + 16, y + 10); g.stroke();
  const left = baseTile(c - 1, r) !== T.ONEWAY, right = baseTile(c + 1, r) !== T.ONEWAY;
  g.fillStyle = pal.lip;
  if (left || right || hash(c, r) > .5) { g.beginPath(); g.ellipse(x + 16, y + 1, 14, 3.5, 0, 0, Math.PI * 2); g.fill(); }
  g.strokeStyle = pal.blade; g.lineWidth = 1.4;
  if (hash(c, r, 3) > .4) { g.beginPath(); g.moveTo(x + 8, y + 11); g.quadraticCurveTo(x + 6, y + 20, x + 10, y + 26 + hash(c, r) * 8); g.stroke(); }
 }
 function spikes(g: CanvasRenderingContext2D, x: number, y: number, c: number) {
  g.fillStyle = level.biome === 'keep' || level.biome === 'heart' ? '#9aa0b8' : level.biome === 'frost' ? '#a8d8f8' : '#3a1f3a';
  for (let i = 0; i < 4; i++) {
   const bx = x + i * 8, h = 14 + hash(c, i) * 8;
   g.beginPath(); g.moveTo(bx, y + TILE); g.lineTo(bx + 4, y + TILE - h); g.lineTo(bx + 8, y + TILE); g.fill();
  }
  g.fillStyle = level.biome === 'keep' ? '#e8ecff' : '#d0507a';
  for (let i = 0; i < 4; i++) { const bx = x + i * 8, h = 14 + hash(c, i) * 8; g.beginPath(); g.arc(bx + 4, y + TILE - h + 2, 1.5, 0, Math.PI * 2); g.fill(); }
 }
 function deco(g: CanvasRenderingContext2D, x: number, y: number, c: number, r: number) {
  const h = hash(c, r, 42);
  if (level.biome === 'moss') {
   if (h > .82) { // glowing mushrooms
    for (let i = 0; i < 2; i++) {
     const mx = x + 8 + i * 12 + hash(c, i) * 4, mh = 7 + hash(r, i) * 9;
     g.fillStyle = '#e8d8c8'; g.fillRect(mx - 1.2, y - mh, 2.4, mh);
     g.fillStyle = i ? '#8ff7d0' : '#7fc8ff'; g.beginPath(); g.ellipse(mx, y - mh, 5 + i, 3.4, 0, Math.PI, 0); g.fill();
     g.fillStyle = 'rgba(255,255,255,.7)'; g.beginPath(); g.arc(mx - 1.5, y - mh - 1.6, .9, 0, Math.PI * 2); g.fill();
    }
   } else if (h > .66) { // fern
    g.strokeStyle = '#2f8f68'; g.lineWidth = 1.5;
    for (let k = 0; k < 3; k++) { const a = -Math.PI / 2 + (k - 1) * .6; g.beginPath(); g.moveTo(x + 16, y); g.quadraticCurveTo(x + 16 + Math.cos(a) * 10, y + Math.sin(a) * 18, x + 16 + Math.cos(a) * 18, y + Math.sin(a) * 14); g.stroke(); }
   } else if (h > .58) { g.fillStyle = '#4b3b5a'; g.beginPath(); g.ellipse(x + 16, y - 3, 9, 5, 0, Math.PI, 0); g.fill(); g.fillStyle = '#62d38e'; g.beginPath(); g.ellipse(x + 15, y - 6, 6, 2, 0, Math.PI, 0); g.fill(); }
  } else if (level.biome === 'falls') {
   if (h > .8) { g.fillStyle = '#f7d6e0'; for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(x + 6 + i * 9, y - 4 - hash(c, i) * 6, 2.4, 0, Math.PI * 2); g.fill(); } g.fillStyle = '#ffe48a'; for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(x + 6 + i * 9, y - 4 - hash(c, i) * 6, 1, 0, Math.PI * 2); g.fill(); } }
   else if (h > .66) { g.fillStyle = '#8b9cb3'; g.beginPath(); g.ellipse(x + 16, y - 4, 10, 6, 0, Math.PI, 0); g.fill(); g.fillStyle = '#59c3a0'; g.beginPath(); g.ellipse(x + 13, y - 8, 6, 2, 0, Math.PI, 0); g.fill(); }
  } else if (level.biome === 'lagoon') {
   if (h > .82) { // conch + starfish
    g.fillStyle = '#ffb08a'; g.save(); g.translate(x + 12, y - 4); g.rotate(hash(c, r) * 2); g.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5, rr = i % 2 ? 2.2 : 6; g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } g.closePath(); g.fill(); g.restore();
    g.fillStyle = '#f4d0e8'; g.beginPath(); g.ellipse(x + 24, y - 4, 5, 3.5, -.4, 0, Math.PI * 2); g.fill();
   } else if (h > .64) { g.strokeStyle = '#3fae7a'; g.lineWidth = 2; for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(x + 10 + k * 6, y); g.quadraticCurveTo(x + 6 + k * 6, y - 10, x + 12 + k * 6, y - 18 - hash(c, k) * 8); g.stroke(); } }
  } else if (level.biome === 'frost') {
   if (h > .8) { // little snow pine
    g.fillStyle = '#2e4870'; g.beginPath(); g.moveTo(x + 16, y - 28); g.lineTo(x + 26, y - 4); g.lineTo(x + 6, y - 4); g.fill();
    g.fillStyle = '#f4f9ff'; g.beginPath(); g.moveTo(x + 16, y - 28); g.lineTo(x + 21, y - 16); g.lineTo(x + 11, y - 16); g.fill(); g.fillRect(x + 14, y - 4, 4, 4);
   } else if (h > .66) { g.fillStyle = 'rgba(190,240,255,.85)'; for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(x + 8 + k * 7, y); g.lineTo(x + 10 + k * 7, y - 8 - hash(c, k) * 8); g.lineTo(x + 13 + k * 7, y); g.fill(); } }
  } else if (level.biome === 'orchard') {
   if (h > .8) { // fallen blossoms + a tiny brass cog
    g.fillStyle = '#ffc0d8'; for (let k = 0; k < 4; k++) { g.beginPath(); g.ellipse(x + 6 + k * 6, y - 2 - hash(c, k) * 2, 2.6, 1.6, k, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = '#c8963c'; g.lineWidth = 2; g.beginPath(); g.arc(x + 24, y - 6, 4, 0, Math.PI * 2); g.stroke();
   } else if (h > .66) { g.fillStyle = '#fff2a8'; for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(x + 8 + k * 8, y - 6 - hash(c, k) * 5, 2.4, 0, Math.PI * 2); g.fill(); } }
  } else if (level.biome === 'dream') {
   if (h > .78) { // glowing toadstools
    for (let i = 0; i < 2; i++) { const mx = x + 9 + i * 12, mh = 6 + hash(r, i) * 10; g.fillStyle = '#d8d0f0'; g.fillRect(mx - 1, y - mh, 2, mh); g.fillStyle = i ? '#ffb0e8' : '#b0a8ff'; g.beginPath(); g.ellipse(mx, y - mh, 5.5, 3.6, 0, Math.PI, 0); g.fill(); }
   } else if (h > .62) { g.strokeStyle = '#4a7a6a'; g.lineWidth = 1.6; for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(x + 10 + k * 5, y); g.lineTo(x + 10 + k * 5 + (k - 1) * 3, y - 16 - k * 3); g.stroke(); } g.fillStyle = '#6a4a3a'; g.fillRect(x + 14, y - 22, 3, 7); }
  } else if (level.biome === 'ember') {
   if (h > .8) { g.fillStyle = '#1a0c10'; g.beginPath(); g.moveTo(x + 6, y); g.lineTo(x + 12, y - 16); g.lineTo(x + 18, y); g.fill(); g.fillStyle = 'rgba(255,120,40,.8)'; g.fillRect(x + 11, y - 9, 2, 6); }
   else if (h > .66) { g.fillStyle = '#3a2024'; g.beginPath(); g.ellipse(x + 16, y - 3, 9, 4, 0, Math.PI, 0); g.fill(); g.fillStyle = 'rgba(255,140,60,.6)'; g.beginPath(); g.arc(x + 16, y - 4, 1.5, 0, Math.PI * 2); g.fill(); }
  } else if (level.biome === 'cloud') {
   if (h > .8) { g.fillStyle = '#ffe6a8'; g.fillRect(x + 15, y - 20, 2, 20); g.beginPath(); g.moveTo(x + 17, y - 20); g.lineTo(x + 28, y - 16); g.lineTo(x + 17, y - 12); g.fill(); }
  } else {
   if (h > .84) { g.fillStyle = '#2a2236'; g.fillRect(x + 6, y - 14, 4, 14); g.fillRect(x + 4, y - 15, 8, 3); }
   else if (h > .74) { g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.ellipse(x + 16, y - 2, 10, 3, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = '#c9c0d8'; g.beginPath(); g.arc(x + 14, y - 5, 4, 0, Math.PI * 2); g.fill(); g.fillStyle = '#1a1424'; g.fillRect(x + 12, y - 6, 1.5, 1.5); g.fillRect(x + 15, y - 6, 1.5, 1.5); }
  }
 }

 /* ------------------------------ events ------------------------------ */
 function burst(x: number, y: number, n: number, color: string, speed = 220, kind: Particle['kind'] = 'dot', size = 3, g = 600, add = true) {
  for (let i = 0; i < n; i++) {
   const a = Math.random() * Math.PI * 2, v = speed * (.3 + Math.random() * .7);
   particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * .3, life: .5 + Math.random() * .5, max: 1, size: size * (.6 + Math.random() * .8), color, kind, rot: Math.random() * 6, g, add });
  }
 }
 function text(x: number, y: number, t: string, color = '#fff') { particles.push({ x, y, vx: 0, vy: -60, life: 1, max: 1, size: 14, color, kind: 'text', rot: 0, g: 0, text: t }); }
 function ring(x: number, y: number, color: string, size = 30, life = .35) { particles.push({ x, y, vx: 0, vy: 0, life, max: life, size, color, kind: 'ring', rot: 0, g: 0, add: true }); }
 function dust(x: number, y: number, n = 6, dir = 0) { for (let i = 0; i < n; i++) particles.push({ x: x + (Math.random() - .5) * 16, y, vx: (Math.random() - .5) * 120 + dir * 80, vy: -Math.random() * 80, life: .4 + Math.random() * .3, max: .7, size: 4 + Math.random() * 5, color: level.biome === 'falls' || level.biome === 'frost' || level.biome === 'cloud' ? 'rgba(255,255,255,.6)' : level.biome === 'lagoon' ? 'rgba(250,230,190,.55)' : level.biome === 'ember' ? 'rgba(90,70,70,.5)' : 'rgba(220,200,230,.4)', kind: 'dot', rot: 0, g: -40, add: false }); }

 function consume(s: QuestState) {
  for (const e of s.events) {
   if (e.seq <= lastSeq) continue;
   lastSeq = e.seq;
   switch (e.type) {
    case 'jump': dust(e.x, e.y, 5); break;
    case 'djump': ring(e.x, e.y, traits.glow, 26, .3); burst(e.x, e.y, 10, traits.glow, 160, 'star', 3, 200); break;
    case 'walljump': burst(e.x, e.y, 8, '#ffffff', 140, 'dot', 2.5); break;
    case 'land': dust(e.x, e.y, 6); break;
    case 'dash': ring(e.x, e.y, '#ffffff', 34, .25); cam.shake = Math.max(cam.shake, 3); break;
    case 'skid': if (Math.random() < .3) dust(e.x, e.y, 1, -s.player.facing); break;
    case 'roll': case 'spinRelease': burst(e.x, e.y - 8, 10, traits.color, 180, 'streak', 3, 0); cam.shake = Math.max(cam.shake, e.type === 'spinRelease' ? 6 : 2); break;
    case 'rev': ring(e.x, e.y - 12, traits.glow, 18 + Number(e.data) * 10, .25); dust(e.x, e.y, 3, -s.player.facing); break;
    case 'mote': burst(e.x, e.y, 6, '#bff8ff', 110, 'star', 2.5, 0); break;
    case 'seed': burst(e.x, e.y, 30, '#ffe46b', 260, 'star', 4, 100); ring(e.x, e.y, '#ffe46b', 60, .6); text(e.x, e.y - 20, 'STAR SEED!', '#ffe46b'); break;
    case 'petal': burst(e.x, e.y, 12, '#ff8fc4', 140, 'leaf', 4, 100); text(e.x, e.y - 16, '+1 PETAL', '#ffc0dc'); break;
    case 'spark': burst(e.x, e.y, 10, '#ffd28a', 140, 'star', 3, 100); text(e.x, e.y - 16, '+3 SPARKS', '#ffd28a'); break;
    case 'box': burst(e.x, e.y, 8, '#ffe8a8', 160, 'star', 3); ring(e.x, e.y, '#ffe8a8', 26, .25); break;
    case 'brick': for (let i = 0; i < 8; i++) particles.push({ x: e.x + (Math.random() - .5) * 20, y: e.y + (Math.random() - .5) * 20, vx: (Math.random() - .5) * 360, vy: -200 - Math.random() * 300, life: 1, max: 1, size: 6 + Math.random() * 5, color: level.biome === 'keep' ? '#6b5a80' : '#8a5a4a', kind: 'shard', rot: Math.random() * 6, g: 1500 }); cam.shake = Math.max(cam.shake, 3); break;
    case 'lantern': burst(e.x, e.y, 16, '#ffb46b', 200, 'dot', 3, 400); ring(e.x, e.y, '#ffb46b', 30); break;
    case 'pop': burst(e.x, e.y, 14, '#ffffff', 220, 'star', 3.5, 300); ring(e.x, e.y, '#ffffff', 34); cam.shake = Math.max(cam.shake, 4); break;
    case 'hit': burst(e.x, e.y, 6, '#ffffff', 160, 'dot', 2.5); break;
    case 'stomp': ring(e.x, e.y, '#ffffff', 28, .25); text(e.x, e.y - 24, 'BOP!', '#fff6c8'); break;
    case 'hurt': burst(e.x, e.y, 12, '#ff5a6e', 220, 'dot', 3); cam.shake = Math.max(cam.shake, 8); break;
    case 'die': burst(e.x, e.y, 30, traits.glow, 300, 'star', 4, 300); cam.shake = 12; break;
    case 'fall': cam.shake = Math.max(cam.shake, 6); break;
    case 'respawn': ring(e.x, e.y - 20, traits.glow, 60, .6); burst(e.x, e.y - 20, 16, traits.glow, 160, 'star', 3, 0); break;
    case 'checkpoint': ring(e.x, e.y, '#8ff7d0', 70, .7); burst(e.x, e.y, 24, '#8ff7d0', 220, 'star', 3, 120); text(e.x, e.y - 30, 'CHECKPOINT', '#8ff7d0'); break;
    case 'spring': ring(e.x, e.y, '#ffffff', 30, .3); dust(e.x, e.y, 6); break;
    case 'boost': burst(e.x, e.y, 12, '#9ff7ff', 260, 'streak', 3, 0); cam.shake = Math.max(cam.shake, 3); break;
    case 'lash': break;
    case 'parry': ring(e.x, e.y, '#ffffff', 26, .25); text(e.x, e.y - 18, 'PARRY!', '#ffffff'); break;
    case 'sub': burst(e.x, e.y, 6, traits.glow, 120, 'star', 2.5, 0); break;
    case 'shotHit': burst(e.x, e.y, 10, traits.glow, 180, 'dot', 2.5, 300); break;
    case 'spore': ring(e.x, e.y, '#d7ff7a', 16, .25); break;
    case 'bashAim': ring(e.x, e.y, '#ffffff', 70, .4); break;
    case 'bash': ring(e.x, e.y, '#ffe46b', 80, .45); burst(e.x, e.y, 20, '#ffe46b', 320, 'streak', 3, 0); cam.shake = Math.max(cam.shake, 7); break;
    case 'crumble': dust(e.x, e.y, 4); break;
    case 'crumbleFall': for (let i = 0; i < 5; i++) particles.push({ x: e.x + (Math.random() - .5) * 24, y: e.y, vx: (Math.random() - .5) * 80, vy: Math.random() * 80, life: 1, max: 1, size: 5 + Math.random() * 4, color: pal.earthTop, kind: 'shard', rot: Math.random() * 6, g: 1400 }); break;
    case 'oneup': text(e.x, e.y - 20, '1-UP!', '#9dff9d'); break;
    case 'splash': for (let i = 0; i < 12; i++) particles.push({ x: e.x + (Math.random() - .5) * 20, y: e.y, vx: (Math.random() - .5) * 160, vy: -120 - Math.random() * 220, life: .6, max: .6, size: 2.5 + Math.random() * 2, color: level.biome === 'dream' ? '#c8c0ff' : '#c8faff', kind: 'dot', rot: 0, g: 900, add: true }); ring(e.x, e.y, '#ffffff', 26, .4); break;
    case 'stroke': for (let i = 0; i < 3; i++) particles.push({ x: e.x + (Math.random() - .5) * 14, y: e.y + 10, vx: (Math.random() - .5) * 30, vy: -40 - Math.random() * 40, life: 1, max: 1, size: 2 + Math.random() * 2.5, color: '#e8ffff', kind: 'ring', rot: 0, g: -60, add: true }); break;
    case 'poundStart': ring(e.x, e.y, traits.glow, 30, .2); break;
    case 'pound': { const big = e.data === 'big'; ring(e.x, e.y, traits.glow, big ? 140 : 70, .45); dust(e.x - 10, e.y, big ? 14 : 8, -1); dust(e.x + 10, e.y, big ? 14 : 8, 1); cam.shake = Math.max(cam.shake, big ? 14 : 7); break; }
    case 'crack': for (let i = 0; i < 10; i++) particles.push({ x: e.x + (Math.random() - .5) * 24, y: e.y + (Math.random() - .5) * 20, vx: (Math.random() - .5) * 300, vy: -150 - Math.random() * 300, life: 1, max: 1, size: 6 + Math.random() * 6, color: pal.earthTop, kind: 'shard', rot: Math.random() * 6, g: 1500 }); burst(e.x, e.y, 14, '#ffe8a8', 200, 'star', 3, 200); cam.shake = Math.max(cam.shake, 6); text(e.x, e.y - 30, 'DEEP ROUTE!', '#7ff0e0'); break;
    case 'sizzle': burst(e.x, e.y, 6, '#ffb040', 120, 'dot', 2.5, -100); break;
    case 'beat': ring(e.x, e.y + 30, traits.glow, 24 + Number(e.data) * 14, .35); text(e.x, e.y - 8, Number(e.data) > 1 ? '♫ ♫' : '♪', traits.glow); break;
    case 'flap': for (let i = 0; i < 10; i++) particles.push({ x: e.x + (Math.random() - .5) * 40, y: e.y + 10, vx: (Math.random() - .5) * 140, vy: 60 + Math.random() * 120, life: .6, max: .6, size: 3 + Math.random() * 3, color: i % 2 ? '#ffb03f' : '#ff4a5a', kind: 'leaf', rot: Math.random() * 6, g: 200, add: true }); ring(e.x, e.y, '#ffb03f', 34, .3); break;
    case 'rebirth': ring(e.x, e.y, '#ffb03f', 160, 1); burst(e.x, e.y, 60, '#ffb03f', 380, 'leaf', 5, 100); burst(e.x, e.y, 30, '#ff4a5a', 260, 'star', 4, 100); text(e.x, e.y - 40, 'PHOENIX RISING!', '#ffd27a'); cam.shake = 14; break;
    case 'climb': particles.push({ x: e.x, y: e.y, vx: 0, vy: 40, life: .4, max: .4, size: 3, color: '#9be15d', kind: 'leaf', rot: Math.random() * 6, g: 300 }); break;
    case 'confetti': for (let i = 0; i < 18; i++) particles.push({ x: e.x, y: e.y, vx: (Math.random() - .5) * 260, vy: -Math.random() * 200, life: 1.1, max: 1.1, size: 3, color: ['#ff8fc4', '#ffe46b', '#9ff7ff', '#c79bff'][i % 4], kind: 'shard', rot: Math.random() * 6, g: 300 }); break;
    case 'grapple': ring(e.x, e.y - 22, '#ffd9a1', 30, .3); break;
    case 'grappleEnd': burst(e.x, e.y, 8, '#ffd9a1', 160, 'star', 2.5, 200); break;
    case 'freeze': ring(e.x, e.y, '#bff3ff', 40, .4); burst(e.x, e.y, 12, '#e8fbff', 160, 'star', 3, 200); break;
    case 'thaw': case 'shatter': for (let i = 0; i < 10; i++) particles.push({ x: e.x + (Math.random() - .5) * 24, y: e.y + (Math.random() - .5) * 24, vx: (Math.random() - .5) * 260, vy: -100 - Math.random() * 200, life: .8, max: .8, size: 4 + Math.random() * 4, color: '#d8f4ff', kind: 'shard', rot: Math.random() * 6, g: 1400, add: true }); break;
    case 'zap': burst(e.x, e.y, 10, '#fff3a8', 260, 'streak', 3, 0); break;
    case 'feather': burst(e.x, e.y, 10, '#ffd76a', 150, 'star', 3, 0); text(e.x, e.y - 18, `☀ ${e.data}`, '#ffe08a'); break;
    case 'shell': burst(e.x, e.y, 10, '#7ff0e0', 150, 'star', 3, 0); text(e.x, e.y - 18, `◎ ${e.data}`, '#a8fff0'); break;
    case 'chest': { const sky = e.data === '1'; ring(e.x, e.y - 10, sky ? '#ffd76a' : '#7ff0e0', 90, .8); burst(e.x, e.y - 10, 40, sky ? '#ffd76a' : '#7ff0e0', 320, 'star', 4, 150); text(e.x, e.y - 50, sky ? 'SKY CHEST! +1 LIFE' : 'DEEP CHEST! +5 SPARKS', sky ? '#ffe08a' : '#a8fff0'); cam.shake = Math.max(cam.shake, 5); break; }
    case 'clear': ring(e.x, e.y, '#ffe46b', 120, 1); burst(e.x, e.y, 60, '#ffe46b', 420, 'star', 4, 200); break;
    case 'bossIntro': cam.shake = 10; break;
    case 'bossHit': burst(e.x, e.y, 14, '#ffb46b', 260, 'star', 4, 200); cam.shake = Math.max(cam.shake, 5); if (e.data === 'reflect') text(e.x, e.y - 50, 'REFLECTED!', '#ffe46b'); break;
    case 'bossPhase': ring(e.x, e.y, '#ff5a6e', 140, .8); cam.shake = 14; break;
    case 'bossSlam': cam.shake = 16; dust(e.x - 40, e.y, 10, -1); dust(e.x + 40, e.y, 10, 1); break;
    case 'bossVolley': ring(e.x, e.y, '#c79bff', 40, .3); break;
    case 'bossDown': cam.shake = 20; break;
    case 'bossDead': burst(e.x, e.y, 80, '#ffd28a', 500, 'star', 5, 100); ring(e.x, e.y, '#ffffff', 220, 1.2); cam.shake = 24; break;
   }
  }
 }

 /* ------------------------------ camera ------------------------------ */
 function updateCamera(s: QuestState, dt: number) {
  const p = s.player;
  const lookT = clamp(p.vx * .42, -190, 190);
  cam.look = lerp(cam.look, lookT, 1 - Math.exp(-dt * 2.2));
  let tx = p.x + p.w / 2 - vw / 2 + cam.look;
  const feet = p.y + p.h;
  let ty = cam.y;
  const anchor = vh * .62;
  if (p.onGround || p.wallSliding || feet - cam.y > vh * .78 || feet - cam.y < vh * .25 || p.dead > 0) ty = feet - anchor;
  if (s.arenaLocked && level.arena) {
   const ax0 = level.arena.c0 * TILE - 40, ax1 = (level.arena.c1 + 1) * TILE + 40;
   tx = clamp(ax0 + (ax1 - ax0) / 2 - vw / 2 + (p.x - (ax0 + ax1) / 2) * .25, ax0, Math.max(ax0, ax1 - vw));
  }
  tx = clamp(tx, 0, level.w * TILE - vw);
  ty = clamp(ty, 0, Math.max(0, level.h * TILE - vh));
  const kx = 1 - Math.exp(-dt * 9), ky = 1 - Math.exp(-dt * (Math.abs(p.vy) > 700 ? 12 : 5));
  cam.x = lerp(cam.x, tx, kx); cam.y = lerp(cam.y, ty, ky);
  cam.shake = Math.max(0, cam.shake - dt * 40);
  cam.sx = (Math.random() - .5) * cam.shake; cam.sy = (Math.random() - .5) * cam.shake;
 }

 /* ------------------------------ drawing ----------------------------- */
 function drawSky(s: QuestState) {
  const W = canvas.width, H = canvas.height;
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, pal.sky[0]); g.addColorStop(.6, pal.sky[1]); g.addColorStop(1, pal.sky[2]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // twilight stars / aurora ribbons for night & sanctuary biomes
  const night = level.biome === 'keep' || level.biome === 'starwell' || level.biome === 'moss' || level.biome === 'frost' || level.biome === 'dream' || level.biome === 'heart';
  if (night) {
   ctx.fillStyle = level.biome === 'starwell' || level.biome === 'frost' ? '#c8fcff' : level.biome === 'dream' ? '#f4e0ff' : '#fff5d8';
   for (let i = 0; i < 36; i++) {
    const sx = (hash(i, 1) * W * 1.2 - cam.x * .01 * scale) % W;
    const sy = hash(i, 2) * H * .52;
    const tw = .25 + .6 * (.5 + .5 * Math.sin(time * (1.2 + hash(i, 3) * 2) + i));
    ctx.globalAlpha = tw * (level.biome === 'moss' ? .55 : .85);
    ctx.beginPath(); ctx.arc(sx < 0 ? sx + W : sx, sy, (1 + hash(i, 4) * 1.4) * scale, 0, Math.PI * 2); ctx.fill();
   }
   ctx.globalAlpha = 1;
   if (level.biome === 'dream' || level.biome === 'heart') {
    // a few shooting stars and slow constellation lines
    for (let i = 0; i < 2; i++) { const ph = (time * .13 + i * .5) % 1; if (ph < .12) { const sx = W * (.2 + hash(i, Math.floor(time * .13 + i * .5)) * .6), sy = H * .1 + i * 40 * scale, k = ph / .12; ctx.strokeStyle = `rgba(255,240,255,${.7 * (1 - k)})`; ctx.lineWidth = 2 * scale; ctx.beginPath(); ctx.moveTo(sx + k * 220 * scale, sy + k * 90 * scale); ctx.lineTo(sx + k * 220 * scale - 60 * scale, sy + k * 90 * scale - 25 * scale); ctx.stroke(); } }
   }
   if (level.biome === 'starwell' || level.biome === 'frost' || level.biome === 'dream') {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const auroraA = level.biome === 'frost' ? 'rgba(120,255,200,.16)' : level.biome === 'dream' ? 'rgba(255,150,220,.12)' : 'rgba(130,245,255,.16)';
    const auroraB = level.biome === 'frost' ? 'rgba(150,170,255,.15)' : level.biome === 'dream' ? 'rgba(160,140,255,.14)' : 'rgba(180,140,255,.14)';
    for (let b = 0; b < (level.biome === 'starwell' ? 2 : 3); b++) {
     ctx.beginPath(); ctx.moveTo(0, H * (.2 + b * .09));
     for (let x = 0; x <= W; x += 60 * scale) {
      ctx.lineTo(x, H * (.22 + b * .09) + Math.sin(x * .005 + time * .4 + b * 2) * 24 * scale);
     }
     ctx.strokeStyle = b % 2 ? auroraA : auroraB;
     ctx.lineWidth = (28 + b * 14) * scale; ctx.stroke();
    }
    ctx.restore();
   }
  }
  if (level.biome === 'ember') {
   // a far volcano glow pulsing on the horizon
   ctx.globalCompositeOperation = 'lighter';
   // cached glow sprite instead of a per-frame full-screen gradient (cheap on integrated GPUs)
   const gx = W * .62 - cam.x * .015 * scale, gr = H * .8;
   ctx.globalAlpha = .5 * (.7 + .3 * Math.sin(time * .9)); ctx.drawImage(glow.ember, gx - gr, H * .86 - gr, gr * 2, gr * 2); ctx.globalAlpha = 1;
   ctx.globalCompositeOperation = 'source-over';
  }
  // celestial body + Ghibli cumulus cloud banks
  const mx = W * (level.biome === 'sunbloom' ? .28 : .72) - cam.x * .02 * scale;
  const my = H * (level.biome === 'falls' || level.biome === 'sunbloom' ? .2 : .22) - cam.y * .02 * scale;
  const mr = (level.biome === 'falls' || level.biome === 'sunbloom' ? 58 : 46) * scale;
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(level.biome === 'keep' || level.biome === 'dream' || level.biome === 'heart' ? glow.violet : level.biome === 'starwell' || level.biome === 'frost' ? glow.cool : glow.warm, mx - mr * 4.5, my - mr * 4.5, mr * 9, mr * 9);
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = level.biome === 'keep' || level.biome === 'dream' ? '#f4e9ff' : level.biome === 'starwell' || level.biome === 'frost' ? '#cffaff' : level.biome === 'falls' || level.biome === 'cloud' ? '#fff8e6' : level.biome === 'ember' ? '#ff9a5a' : level.biome === 'heart' ? '#ffe0b0' : '#ffe9c4';
  ctx.beginPath(); ctx.arc(mx, my, mr, 0, Math.PI * 2); ctx.fill();
  if (level.biome === 'dream') { ctx.fillStyle = 'rgba(200,180,255,.35)'; ctx.beginPath(); ctx.arc(mx - mr * .3, my + mr * .2, mr * .18, 0, Math.PI * 2); ctx.arc(mx + mr * .25, my - mr * .3, mr * .12, 0, Math.PI * 2); ctx.fill(); }
  if (level.biome === 'keep' || level.biome === 'frost') { ctx.fillStyle = pal.sky[1]; ctx.beginPath(); ctx.arc(mx + mr * .45, my - mr * .2, mr * .9, 0, Math.PI * 2); ctx.fill(); }
  // painted Studio Ghibli towering cloud clusters
  const clouds = level.biome === 'keep' || level.biome === 'heart' ? 3 : level.biome === 'cloud' ? 10 : 6;
  for (let i = 0; i < clouds; i++) {
   const cw = (170 + hash(i, 9) * 160) * scale;
   const ch = (36 + hash(i, 12) * 32) * scale;
   const span = W + cw * 2;
   const cx0 = ((hash(i, 7) * span - cam.x * .045 * scale + time * (6 + i * 2) * scale) % span + span) % span - cw;
   const cy0 = H * (.16 + hash(i, 8) * .28);
   ctx.fillStyle = pal.cloudLo;
   ctx.beginPath(); ctx.ellipse(cx0 + cw * .5, cy0 + ch * .24, cw * .48, ch * .52, 0, 0, Math.PI * 2); ctx.fill();
   ctx.fillStyle = pal.cloudHi;
   for (let k = 0; k < 4; k++) {
    const ox = (k - 1.5) * cw * .22, oy = Math.abs(k - 1.5) * 6 * scale - ch * .15;
    ctx.beginPath(); ctx.arc(cx0 + cw * .5 + ox, cy0 + oy, ch * (.52 - Math.abs(k - 1.5) * .08), 0, Math.PI * 2); ctx.fill();
   }
  }
  // parallax layers
  const layerFactors = [.12, .28, .5];
  layers.forEach((L, i) => {
   const f = layerFactors[i];
   const h = H * (1.05 + i * .06), w = LW * (h / LH);
   const ox = -((cam.x * f * scale) % w) - (cam.x * f * scale < 0 ? w : 0);
   const oy = H - h + (Math.max(0, (level.h * TILE - vh) - cam.y)) * f * .35 * scale + i * 10 * scale;
   for (let x = ox; x < W; x += w) ctx.drawImage(L, x, oy, w + 1, h);
   if (i === 0 || i === 1) { const fy = oy + h * .45, fg = ctx.createLinearGradient(0, fy, 0, fy + h * .3); fg.addColorStop(0, 'rgba(0,0,0,0)'); fg.addColorStop(1, pal.fog); ctx.fillStyle = fg; ctx.fillRect(0, fy, W, H - fy); }
  });
  // lagoon: a glittering sea band on the horizon
  if (level.biome === 'lagoon') {
   ctx.save(); ctx.globalCompositeOperation = 'lighter';
   for (let i = 0; i < 40; i++) { const gx = ((hash(i, 61) * W * 1.3 - cam.x * .05 * scale) % W + W) % W, gy = H * (.6 + hash(i, 62) * .1); ctx.globalAlpha = .3 + .5 * Math.max(0, Math.sin(time * 3 + i * 1.7)); ctx.fillStyle = '#fffbe0'; ctx.fillRect(gx, gy, 10 * scale, 1.5 * scale); }
   ctx.restore();
  }
  // animated waterfalls / sunbeam pools
  if (level.biome === 'falls' || level.biome === 'sunbloom') {
   const nFalls = level.biome === 'falls' ? 4 : 2;
   for (let i = 0; i < nFalls; i++) {
    const w = (40 + i * 14) * scale, x = ((i * 520 + 200 - cam.x * .5) * scale) % (W + 600) - 100;
    const grd = ctx.createLinearGradient(x, 0, x + w, 0); grd.addColorStop(0, 'rgba(255,255,255,0)'); grd.addColorStop(.5, 'rgba(235,250,255,.42)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grd; ctx.fillRect(x, H * .18, w, H);
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    for (let k = 0; k < 8; k++) { const yy = ((time * 260 + k * 97 + i * 40) % (H * .9)) + H * .18; ctx.fillRect(x + w * (.3 + .4 * hash(k, i)), yy, 2 * scale, 22 * scale); }
   }
  }
  ctx.globalCompositeOperation = 'lighter';
  const rays = level.biome === 'keep' || level.biome === 'dream' || level.biome === 'ember' ? 3 : 5;
  for (let i = 0; i < rays; i++) {
   const x = ((i * 380 + 120 - cam.x * .28) * scale) % (W + 520) - 220;
   ctx.save(); ctx.translate(x, -20); ctx.rotate(level.biome === 'sunbloom' ? .44 : .36);
   const gr = ctx.createLinearGradient(0, 0, 0, H * 1.25);
   gr.addColorStop(0, pal.ray); gr.addColorStop(1, 'rgba(255,240,200,0)');
   ctx.fillStyle = gr; ctx.fillRect(0, 0, (66 + i * 28) * scale * (.72 + .28 * Math.sin(time * .48 + i)), H * 1.25);
   ctx.restore();
  }
  ctx.globalCompositeOperation = 'source-over';
 }

 function worldToScreen() { ctx.setTransform(scale, 0, 0, scale, -Math.round((cam.x + cam.sx) * scale), -Math.round((cam.y + cam.sy) * scale)); }

 function drawTerrain(s: QuestState) {
  const cx0 = Math.floor(cam.x / (CHUNK * TILE)), cx1 = Math.floor((cam.x + vw) / (CHUNK * TILE));
  const cy0 = Math.floor(cam.y / (CHUNK * TILE)), cy1 = Math.floor((cam.y + vh) / (CHUNK * TILE));
  for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) {
   if (cx < 0 || cy < 0 || cx * CHUNK >= level.w || cy * CHUNK >= level.h) continue;
   ctx.drawImage(bakeChunk(cx, cy), cx * CHUNK * TILE - .5, cy * CHUNK * TILE - .5, CHUNK * TILE + 1, CHUNK * TILE + 1);
  }
  // dynamic tiles
  const c0 = Math.floor(cam.x / TILE) - 1, c1 = Math.ceil((cam.x + vw) / TILE) + 1, r0 = Math.floor(cam.y / TILE) - 1, r1 = Math.ceil((cam.y + vh) / TILE) + 1;
  for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) {
   const v = tile(s, c, r), x = c * TILE, y = r * TILE;
   if (v === T.BRICK) brick(x, y, c, r);
   else if (v === T.CRACKED) cracked(x, y, c, r, s);
   else if (v === T.BOX) box(x, y, false);
   else if (v === T.USED) box(x, y, true);
   else if (v === T.CRUMBLE) {
    const t = s.crumble.get(r * level.w + c);
    const shake = t !== undefined && t > 0 ? (Math.random() - .5) * 3 : 0;
    ctx.fillStyle = pal.ledge; ctx.beginPath(); ctx.roundRect(x + 1 + shake, y, TILE - 2, 14, 4); ctx.fill();
    ctx.fillStyle = pal.ledgeHi; ctx.fillRect(x + 3 + shake, y + 2, TILE - 6, 2);
    ctx.strokeStyle = 'rgba(0,0,0,.4)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(x + 10 + shake, y + 2); ctx.lineTo(x + 14 + shake, y + 8); ctx.lineTo(x + 11 + shake, y + 13); ctx.moveTo(x + 22 + shake, y + 1); ctx.lineTo(x + 19 + shake, y + 9); ctx.stroke();
   }
  }
 }
 /** Cracked stone lid over a deep route: looks like the ground, with a glowing fracture that pulses. */
 function cracked(x: number, y: number, c: number, r: number, s: QuestState) {
  const top = !(tile(s, c, r - 1) === T.SOLID || tile(s, c, r - 1) === T.CRACKED);
  ctx.fillStyle = pal.earthTop; ctx.fillRect(x - .5, y - .5, TILE + 1, TILE + 1);
  ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.fillRect(x, y + TILE - 6, TILE, 6);
  if (top) { ctx.fillStyle = pal.lip; ctx.fillRect(x - .5, y - 2, TILE + 1, 6); ctx.fillStyle = pal.lipHi; ctx.globalAlpha = .7; ctx.fillRect(x, y - 2, TILE, 1.5); ctx.globalAlpha = 1; }
  const pulse = .45 + .35 * Math.sin(time * 3 + c);
  ctx.strokeStyle = `rgba(255,236,170,${pulse})`; ctx.lineWidth = 2; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x + 4, y + 8); ctx.lineTo(x + 12, y + 14); ctx.lineTo(x + 10, y + 22); ctx.lineTo(x + 18, y + 28);
  ctx.moveTo(x + 12, y + 14); ctx.lineTo(x + 24, y + 10); ctx.lineTo(x + 29, y + 18); ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 1; ctx.stroke();
  void hash(c, r);
 }
 /** Water and lava, drawn over the actors so a swimmer reads as underwater. */
 function drawLiquids(s: QuestState) {
  // batched: one path per layer, so adjacent tiles share edges (no seams) and a pool costs a handful of draw calls
  const c0 = Math.floor(cam.x / TILE) - 1, c1 = Math.ceil((cam.x + vw) / TILE) + 1, r0 = Math.max(0, Math.floor(cam.y / TILE) - 1), r1 = Math.min(level.h - 1, Math.ceil((cam.y + vh) / TILE) + 1);
  const deep = level.biome === 'dream' ? 'rgba(40,30,110,.62)' : level.biome === 'heart' ? 'rgba(60,40,120,.55)' : 'rgba(10,70,110,.55)';
  let any = false;
  const water = new Path2D(), lava = new Path2D(), wSurf = new Path2D(), lSurf = new Path2D(), caustic = new Path2D(), blobs = new Path2D();
  const depthP = [new Path2D(), new Path2D(), new Path2D(), new Path2D(), new Path2D()];
  for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) {
   const v = tile(s, c, r); if (v !== T.WATER && v !== T.LAVA) continue;
   any = true;
   const x = c * TILE, y = r * TILE, surface = tile(s, c, r - 1) !== v;
   if (v === T.WATER) {
    water.rect(x, y, TILE, TILE);
    let depth = 0; while (depth < 5 && tile(s, c, r - depth - 1) === T.WATER) depth++;
    if (depth > 0) depthP[depth - 1].rect(x, y, TILE, TILE);
    const yy = y + 10 + Math.sin(time * 1.7 + c * .8 + r) * 6; caustic.moveTo(x, yy); caustic.quadraticCurveTo(x + 16, yy + Math.sin(time * 2.3 + c) * 6, x + TILE, yy);
    if (surface) {
     wSurf.moveTo(x, y + 6);
     for (let k = 0; k <= 4; k++) wSurf.lineTo(x + k * 8, y + 2 + Math.sin(time * 3.2 + (c * 4 + k) * .8) * 2);
     wSurf.lineTo(x + TILE, y + 6); wSurf.closePath();
     if (hash(c, r, Math.floor(time * 2)) > .96) particles.push({ x: x + Math.random() * TILE, y: y + 2, vx: 0, vy: -20, life: .6, max: .6, size: 2, color: '#ffffff', kind: 'ring', rot: 0, g: 0, add: true });
    }
   } else {
    lava.rect(x, y, TILE, TILE);
    blobs.ellipse(x + 16 + Math.sin(time + c) * 8, y + 16 + Math.cos(time * .7 + r) * 6, 6, 3, 0, 0, Math.PI * 2); blobs.closePath();
    if (surface) {
     lSurf.moveTo(x, y + 6); for (let k = 0; k <= 4; k++) lSurf.lineTo(x + k * 8, y + Math.sin(time * 2 + (c * 4 + k)) * 2.5); lSurf.lineTo(x + TILE, y + 6); lSurf.closePath();
     if (Math.random() < .015) particles.push({ x: x + Math.random() * TILE, y, vx: (Math.random() - .5) * 40, vy: -160 - Math.random() * 120, life: .7, max: .7, size: 2.5, color: '#ffb040', kind: 'dot', rot: 0, g: 500, add: true });
    }
   }
  }
  if (!any) return;
  ctx.save();
  ctx.fillStyle = pal.water; ctx.fill(water);
  ctx.fillStyle = deep; depthP.forEach((d, i) => { ctx.globalAlpha = (i + 1) / 5 * .8; ctx.fill(d); }); ctx.globalAlpha = 1;
  ctx.fillStyle = '#e2501f'; ctx.fill(lava);
  ctx.fillStyle = 'rgba(255,240,170,.35)'; ctx.fill(blobs);
  ctx.fillStyle = '#ffd060'; ctx.fill(lSurf);
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = `rgba(200,255,250,${.1 + .04 * Math.sin(time * 2)})`; ctx.lineWidth = 1.5; ctx.stroke(caustic);
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.fill(wSurf);
  ctx.restore();
 }
 function brick(x: number, y: number, c: number, r: number) {
  const base = level.biome === 'keep' || level.biome === 'heart' ? '#6b5a80' : level.biome === 'falls' || level.biome === 'frost' ? '#8d7a6a' : level.biome === 'orchard' ? '#b8743c' : level.biome === 'ember' ? '#5a3a3a' : '#8a5a4a';
  ctx.fillStyle = base; ctx.fillRect(x, y, TILE, TILE);
  ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.fillRect(x, y, TILE, 3);
  ctx.strokeStyle = 'rgba(0,0,0,.4)'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(x, y + 16); ctx.lineTo(x + TILE, y + 16); ctx.moveTo(x + 16, y); ctx.lineTo(x + 16, y + 16); ctx.moveTo(x + 6, y + 16); ctx.lineTo(x + 6, y + 32); ctx.moveTo(x + 26, y + 16); ctx.lineTo(x + 26, y + 32); ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.strokeRect(x + .75, y + .75, TILE - 1.5, TILE - 1.5);
  if (hash(c, r) > .5) { ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.moveTo(x + 20, y + 4); ctx.lineTo(x + 24, y + 10); ctx.stroke(); }
 }
 function box(x: number, y: number, used: boolean) {
  const pulse = used ? 0 : .5 + .5 * Math.sin(time * 4 + x * .01);
  ctx.save(); ctx.translate(x + 16, y + 16);
  ctx.fillStyle = used ? '#5e5468' : '#f3b84a';
  ctx.beginPath(); ctx.roundRect(-15, -15, 30, 30, 6); ctx.fill();
  ctx.fillStyle = used ? '#4a4254' : '#d48a2c'; ctx.beginPath(); ctx.roundRect(-15, 4, 30, 11, [0, 0, 6, 6]); ctx.fill();
  ctx.strokeStyle = used ? '#2e2838' : '#7a4a1a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.roundRect(-15, -15, 30, 30, 6); ctx.stroke();
  if (!used) {
   // bloom glyph — four petals
   ctx.fillStyle = `rgba(255,255,240,${.75 + pulse * .25})`;
   for (let i = 0; i < 4; i++) { ctx.rotate(Math.PI / 2); ctx.beginPath(); ctx.ellipse(0, -6, 3.2, 5.5, 0, 0, Math.PI * 2); ctx.fill(); }
   ctx.fillStyle = '#ff8fc4'; ctx.beginPath(); ctx.arc(0, 0, 3, 0, Math.PI * 2); ctx.fill();
  } else { ctx.fillStyle = '#6e6478'; for (const [a, b] of [[-9, -9], [9, -9], [-9, 9], [9, 9]]) { ctx.beginPath(); ctx.arc(a, b, 2, 0, Math.PI * 2); ctx.fill(); } }
  ctx.restore();
 }

 function drawEnt(s: QuestState, e: Ent) {
  const cx = e.x + e.w / 2, by = e.y + e.h, t = time + e.id * .37;
  ctx.save();
  if (e.hurt > 0 && Math.floor(e.hurt * 30) % 2 === 0) ctx.globalAlpha = .45;
  switch (e.kind) {
   case 'feather': {
    // Sun Feather: a golden quill that rocks in the breeze
    ctx.translate(cx, e.y + e.h / 2); ctx.rotate(Math.sin(t * 2.2) * .35 + .4);
    const fg = ctx.createLinearGradient(0, -13, 0, 13); fg.addColorStop(0, '#fff3b0'); fg.addColorStop(1, '#f0a020');
    ctx.fillStyle = fg; ctx.beginPath(); ctx.moveTo(0, -13); ctx.quadraticCurveTo(9, -4, 1, 12); ctx.quadraticCurveTo(-8, -2, 0, -13); ctx.fill();
    ctx.strokeStyle = '#b86a10'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(0, -11); ctx.quadraticCurveTo(2, 0, 1, 14); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.7)'; for (let k = -2; k <= 2; k++) { ctx.beginPath(); ctx.moveTo(1, k * 4); ctx.lineTo(5, k * 4 - 3); ctx.stroke(); }
    break;
   }
   case 'shell': {
    // Tide Shell: a pearly spiral
    ctx.translate(cx, e.y + e.h / 2); ctx.rotate(Math.sin(t * 1.6) * .2);
    const sg = ctx.createRadialGradient(-3, -3, 1, 0, 0, 12); sg.addColorStop(0, '#ffffff'); sg.addColorStop(.5, '#9ff7e8'); sg.addColorStop(1, '#3fb8b0');
    ctx.fillStyle = sg; ctx.beginPath(); ctx.moveTo(-10, 6); ctx.quadraticCurveTo(-11, -9, 0, -10); ctx.quadraticCurveTo(11, -9, 10, 6); ctx.quadraticCurveTo(0, 10, -10, 6); ctx.fill();
    ctx.strokeStyle = 'rgba(30,110,120,.7)'; ctx.lineWidth = 1.2;
    for (let k = -2; k <= 2; k++) { ctx.beginPath(); ctx.moveTo(0, 8); ctx.lineTo(k * 4.5, -8); ctx.stroke(); }
    ctx.fillStyle = '#ffe6f4'; ctx.beginPath(); ctx.arc(0, 0, 2.2 + Math.sin(t * 4) * .5, 0, Math.PI * 2); ctx.fill();
    break;
   }
   case 'chest': {
    const open = e.state === 'open', sky = e.data === 1;
    const body = sky ? ['#ffe08a', '#c8861c'] : ['#8ff0e0', '#2a8a8a'];
    ctx.translate(cx, by);
    ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.beginPath(); ctx.ellipse(0, 0, 22, 4, 0, 0, Math.PI * 2); ctx.fill();
    const bg = ctx.createLinearGradient(0, -24, 0, 0); bg.addColorStop(0, body[0]); bg.addColorStop(1, body[1]);
    ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(-19, -20, 38, 20, 4); ctx.fill();
    ctx.strokeStyle = 'rgba(60,30,10,.6)'; ctx.lineWidth = 2; ctx.strokeRect(-19, -20, 38, 20);
    ctx.save(); ctx.translate(0, -20); if (open) ctx.rotate(-1.1 - Math.min(1, e.stateT * 4) * .3);
    ctx.fillStyle = body[0]; ctx.beginPath(); ctx.moveTo(-20, 0); ctx.quadraticCurveTo(0, -18, 20, 0); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
    ctx.fillStyle = '#fff8d8'; ctx.beginPath(); ctx.arc(0, -12, 3.5, 0, Math.PI * 2); ctx.fill();
    // route emblem
    ctx.fillStyle = sky ? '#fff3b0' : '#e8fffb'; ctx.font = '900 11px system-ui'; ctx.textAlign = 'center'; if (!open) ctx.fillText(sky ? '☀' : '◎', 0, -2);
    if (open) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = .6 * Math.max(0, 1 - e.stateT * .25); ctx.fillStyle = body[0]; ctx.beginPath(); ctx.moveTo(-16, -20); ctx.lineTo(16, -20); ctx.lineTo(28, -90); ctx.lineTo(-28, -90); ctx.fill(); }
    break;
   }
   case 'updraft': {
    // rising warm air: shimmering ribbons climbing the column
    ctx.globalCompositeOperation = 'lighter';
    const col = level.biome === 'ember' ? '255,170,90' : level.biome === 'cloud' ? '255,255,255' : '220,250,255';
    const ug = ctx.createLinearGradient(0, e.y, 0, by); ug.addColorStop(0, `rgba(${col},0)`); ug.addColorStop(1, `rgba(${col},.16)`);
    ctx.fillStyle = ug; ctx.fillRect(e.x + 6, e.y, e.w - 12, e.h);
    ctx.strokeStyle = `rgba(${col},.35)`; ctx.lineWidth = 2; ctx.lineCap = 'round';
    for (let k = 0; k < 5; k++) {
     const ph = ((time * .7 + k / 5) % 1), yy = by - ph * e.h, xx = cx + Math.sin(time * 3 + k * 2) * 16;
     ctx.globalAlpha = Math.sin(ph * Math.PI); ctx.beginPath(); ctx.moveTo(xx - 6, yy + 14); ctx.quadraticCurveTo(xx + 8, yy + 6, xx - 2, yy - 10); ctx.stroke();
    }
    break;
   }
   case 'mote': {
    const y = e.y + e.h / 2 + Math.sin(t * 3) * 3;
    ctx.translate(cx, y); ctx.rotate(Math.sin(t * 2) * .3);
    ctx.fillStyle = '#bff8ff'; ctx.beginPath(); ctx.moveTo(0, -8); ctx.quadraticCurveTo(6, 0, 0, 8); ctx.quadraticCurveTo(-6, 0, 0, -8); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.ellipse(-1.5, -2, 1.6, 3, 0, 0, Math.PI * 2); ctx.fill();
    break;
   }
   case 'seed': {
    const y = e.y + e.h / 2 + Math.sin(t * 2) * 4;
    ctx.translate(cx, y); ctx.rotate(t);
    ctx.fillStyle = '#ffe46b';
    ctx.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5, r = i % 2 ? 6 : 14; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff8d0'; ctx.beginPath(); ctx.arc(0, 0, 4, 0, Math.PI * 2); ctx.fill();
    break;
   }
   case 'petal': {
    ctx.translate(cx, e.y + e.h / 2 + Math.sin(t * 3) * 3);
    for (let i = 0; i < 5; i++) { ctx.rotate(Math.PI * 2 / 5); ctx.fillStyle = i % 2 ? '#ff8fc4' : '#ffb2d6'; ctx.beginPath(); ctx.ellipse(0, -6, 4, 7, 0, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = '#ffe46b'; ctx.beginPath(); ctx.arc(0, 0, 3, 0, Math.PI * 2); ctx.fill();
    break;
   }
   case 'spark': {
    ctx.translate(cx, e.y + e.h / 2 + Math.sin(t * 4) * 3); ctx.rotate(t * 2);
    ctx.fillStyle = '#ffd28a'; ctx.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, r = i % 2 ? 3 : 9; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); ctx.fill();
    break;
   }
   case 'checkpoint': {
    const lit = e.state === 'lit';
    ctx.fillStyle = '#3a2d40'; ctx.fillRect(cx - 3, e.y + 14, 6, e.h - 14);
    ctx.fillStyle = '#5a4860'; ctx.fillRect(cx - 8, by - 6, 16, 6);
    ctx.strokeStyle = '#5a4860'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx, e.y + 14, 10, Math.PI, 0); ctx.stroke();
    ctx.fillStyle = lit ? '#8ff7d0' : '#2c3a44'; ctx.beginPath(); ctx.ellipse(cx, e.y + 18 + (lit ? Math.sin(t * 3) * 2 : 0), 7, 9, 0, 0, Math.PI * 2); ctx.fill();
    if (lit) { ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.ellipse(cx - 2, e.y + 15, 2, 3, 0, 0, Math.PI * 2); ctx.fill(); }
    break;
   }
   case 'goal': {
    // Lantern Gate: twin pillars with a floating flame
    ctx.fillStyle = '#4a3a5a'; ctx.fillRect(e.x - 4, e.y + 10, 12, e.h - 10); ctx.fillRect(e.x + e.w - 8, e.y + 10, 12, e.h - 10);
    ctx.strokeStyle = '#6a5a80'; ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(cx, e.y + 24, e.w / 2 + 2, Math.PI, 0); ctx.stroke();
    const gr = ctx.createLinearGradient(0, e.y, 0, by); gr.addColorStop(0, 'rgba(255,230,140,.0)'); gr.addColorStop(1, 'rgba(255,230,140,.35)');
    ctx.fillStyle = gr; ctx.fillRect(e.x + 8, e.y + 20, e.w - 16, e.h - 20);
    ctx.translate(cx, e.y + 40 + Math.sin(t * 2) * 5);
    ctx.fillStyle = '#ffb46b'; ctx.beginPath(); ctx.moveTo(0, -18); ctx.quadraticCurveTo(12, 0, 0, 12); ctx.quadraticCurveTo(-12, 0, 0, -18); ctx.fill();
    ctx.fillStyle = '#fff4c4'; ctx.beginPath(); ctx.moveTo(0, -8); ctx.quadraticCurveTo(6, 2, 0, 8); ctx.quadraticCurveTo(-6, 2, 0, -8); ctx.fill();
    break;
   }
   case 'spring': {
    const k = e.stateT > 0 ? -6 : 0;
    ctx.fillStyle = '#3a2d40'; ctx.fillRect(e.x + 2, by - 6, e.w - 4, 6);
    ctx.strokeStyle = '#c0c8d8'; ctx.lineWidth = 2.5; ctx.beginPath();
    for (let i = 0; i <= 4; i++) { const yy = by - 6 - i * (6 + k * .3 + (e.stateT > 0 ? 3 : 0)) * .5; ctx.lineTo(cx + (i % 2 ? 8 : -8), yy); } ctx.stroke();
    ctx.fillStyle = '#ff6b8a'; ctx.beginPath(); ctx.roundRect(e.x, by - 16 - (e.stateT > 0 ? 8 : 0), e.w, 7, 3); ctx.fill();
    ctx.fillStyle = '#ffd0dc'; ctx.fillRect(e.x + 4, by - 15 - (e.stateT > 0 ? 8 : 0), e.w - 8, 2);
    break;
   }
   case 'boostR': case 'boostL': {
    const d = e.kind === 'boostR' ? 1 : -1;
    ctx.fillStyle = '#20384a'; ctx.beginPath(); ctx.roundRect(e.x, by - 8, e.w, 8, 3); ctx.fill();
    for (let i = 0; i < 3; i++) {
     const ph = ((time * 3 + i / 3) % 1);
     ctx.fillStyle = `rgba(159,247,255,${1 - ph})`;
     const ax = cx + d * (ph * 24 - 12) - d * 6;
     ctx.beginPath(); ctx.moveTo(ax + d * 8, by - 4); ctx.lineTo(ax, by - 8); ctx.lineTo(ax + d * 3, by - 4); ctx.lineTo(ax, by); ctx.closePath(); ctx.fill();
    }
    break;
   }
   case 'sign': {
    ctx.fillStyle = '#6d4a3a'; ctx.fillRect(cx - 2, by - 22, 4, 22);
    ctx.fillStyle = '#c99a6a'; ctx.beginPath(); ctx.roundRect(cx - 14, by - 34, 28, 18, 3); ctx.fill();
    ctx.fillStyle = '#4a2f24'; ctx.font = 'bold 13px system-ui'; ctx.textAlign = 'center'; ctx.fillText('?', cx, by - 20);
    if (s.sign === e.data && s.signT > 0) { ctx.fillStyle = '#fff6c8'; ctx.globalAlpha = .6 + .4 * Math.sin(time * 6); ctx.fillText('!', cx, by - 40); }
    break;
   }
   case 'lantern': {
    const sw = Math.sin(t * 2) * .12;
    ctx.translate(cx, e.y); ctx.rotate(sw);
    ctx.strokeStyle = '#2a2236'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(0, 2); ctx.stroke();
    ctx.fillStyle = '#3a2d40'; ctx.fillRect(-7, 2, 14, 4); ctx.fillRect(-6, e.h - 4, 12, 4);
    ctx.fillStyle = e.data === 1 ? '#ff8fc4' : '#ffb46b'; ctx.globalAlpha *= .9; ctx.beginPath(); ctx.roundRect(-6, 6, 12, e.h - 10, 3); ctx.fill();
    ctx.fillStyle = '#fff4c4'; ctx.beginPath(); ctx.ellipse(0, e.h / 2 + Math.sin(t * 9) * 1.2, 2.4, 4.5, 0, 0, Math.PI * 2); ctx.fill();
    break;
   }
   case 'bashNode': {
    const cy = e.y + e.h / 2;
    ctx.translate(cx, cy + Math.sin(t * 2) * 4);
    ctx.strokeStyle = '#ffe46b'; ctx.lineWidth = 2; ctx.globalAlpha = .6 + .3 * Math.sin(t * 4);
    ctx.beginPath(); ctx.arc(0, 0, 18 + Math.sin(t * 4) * 2, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
    ctx.rotate(t);
    ctx.fillStyle = '#ffd25a'; ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; ctx.lineTo(Math.cos(a) * 11, Math.sin(a) * 11); } ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fffbe0'; ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fill();
    break;
   }
   case 'platH': case 'platV': {
    ctx.fillStyle = pal.ledge; ctx.beginPath(); ctx.roundRect(e.x, e.y, e.w, e.h, 6); ctx.fill();
    ctx.fillStyle = pal.ledgeHi; ctx.fillRect(e.x + 4, e.y + 2, e.w - 8, 3);
    ctx.fillStyle = pal.lip; ctx.beginPath(); ctx.ellipse(cx, e.y + 1, e.w / 2 - 4, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#8ff7d0'; ctx.globalAlpha = .8; ctx.beginPath(); ctx.arc(cx, e.y + e.h - 3, 4, 0, Math.PI * 2); ctx.fill();
    break;
   }
   case 'walker': { // Thistlebug
    ctx.translate(cx, by); ctx.scale(-e.dir || 1, 1);
    const step = Math.sin(t * 14);
    ctx.strokeStyle = '#2a1830'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) { const lx = -8 + i * 8, sw = (i % 2 ? step : -step) * 3; ctx.beginPath(); ctx.moveTo(lx, -8); ctx.lineTo(lx + sw, -1); ctx.stroke(); }
    ctx.fillStyle = '#7a4a9a'; ctx.beginPath(); ctx.ellipse(0, -13, 15, 11, 0, Math.PI, 0); ctx.lineTo(15, -8); ctx.lineTo(-15, -8); ctx.fill();
    ctx.fillStyle = '#b07ad0'; ctx.beginPath(); ctx.ellipse(-3, -17, 8, 4, -.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#d070c0'; for (let i = 0; i < 5; i++) { const a = Math.PI + .3 + i * .6; ctx.beginPath(); ctx.moveTo(Math.cos(a) * 12, -13 + Math.sin(a) * 9); ctx.lineTo(Math.cos(a) * 19, -13 + Math.sin(a) * 15); ctx.lineTo(Math.cos(a + .25) * 12, -13 + Math.sin(a + .25) * 9); ctx.fill(); }
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(-10, -12, 3.6, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#1a1020'; ctx.beginPath(); ctx.arc(-11, -12, 1.8, 0, Math.PI * 2); ctx.fill();
    break;
   }
   case 'hopper': { // Puffhop
    const sq = e.onGround ? 1 + Math.max(0, .25 - e.stateT) * .8 : .85;
    ctx.translate(cx, by); ctx.scale(sq, 1 / sq);
    ctx.fillStyle = '#e8f0ff'; ctx.beginPath(); ctx.arc(0, -14, 14, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 1.2;
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2 + t * .4; ctx.beginPath(); ctx.moveTo(Math.cos(a) * 12, -14 + Math.sin(a) * 12); ctx.lineTo(Math.cos(a) * 18, -14 + Math.sin(a) * 18); ctx.stroke(); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(Math.cos(a) * 18, -14 + Math.sin(a) * 18, 1.6, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = '#5a4a7a'; ctx.beginPath(); ctx.arc(-5 * e.dir * -1, -16, 2.6, 0, Math.PI * 2); ctx.arc(4 * e.dir * -1 + 0, -16, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ff9ab8'; ctx.beginPath(); ctx.ellipse(-8, -10, 3, 1.6, 0, 0, Math.PI * 2); ctx.ellipse(8, -10, 3, 1.6, 0, 0, Math.PI * 2); ctx.fill();
    break;
   }
   case 'flyer': { // Duskwing
    const cy = e.y + e.h / 2, flap = Math.sin(t * (e.state === 'swoop' ? 26 : 14));
    ctx.translate(cx, cy); ctx.scale(e.dir || 1, 1);
    ctx.fillStyle = '#3b2a5a';
    for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(0, -2); ctx.quadraticCurveTo(sd * 14, -14 - flap * 10, sd * 24, -4 - flap * 8); ctx.quadraticCurveTo(sd * 16, 2, sd * 20, 6 + flap * 3); ctx.quadraticCurveTo(sd * 8, 2, 0, 4); ctx.fill(); }
    ctx.fillStyle = '#56407e'; ctx.beginPath(); ctx.ellipse(0, 0, 8, 10, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffd25a'; ctx.beginPath(); ctx.arc(3, -2, 2.6, 0, Math.PI * 2); ctx.arc(-3, -2, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#56407e'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(-3, -9); ctx.quadraticCurveTo(-8, -18, -4, -20); ctx.moveTo(3, -9); ctx.quadraticCurveTo(8, -18, 4, -20); ctx.stroke();
    break;
   }
   case 'turret': { // Spore pod
    const charge = clamp(e.stateT / 2.3, 0, 1);
    ctx.translate(cx, by);
    ctx.fillStyle = '#2f6a4a'; ctx.beginPath(); ctx.moveTo(-14, 0); ctx.quadraticCurveTo(-18, -14, -6, -22); ctx.lineTo(6, -22); ctx.quadraticCurveTo(18, -14, 14, 0); ctx.fill();
    ctx.fillStyle = '#4c9a5e'; ctx.beginPath(); ctx.ellipse(0, -22, 13 + charge * 2, 11 + charge * 2, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = `rgb(${Math.round(160 + charge * 80)},${Math.round(230 - charge * 40)},90)`; ctx.beginPath(); ctx.ellipse(e.dir * 4, -24, 6, 5 + charge * 2, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#d7ff7a'; for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.arc(-10 + i * 7, -14, 1.6, 0, Math.PI * 2); ctx.fill(); }
    break;
   }
   case 'thornback': {
    ctx.translate(cx, by); ctx.scale(-e.dir || 1, 1);
    const step = Math.sin(t * 9);
    ctx.fillStyle = '#2a1820'; for (let i = 0; i < 2; i++) { ctx.beginPath(); ctx.ellipse(-10 + i * 18, -3, 5, 3 + (i ? step : -step), 0, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = '#5a2a38'; ctx.beginPath(); ctx.ellipse(0, -14, 20, 13, 0, Math.PI, 0); ctx.lineTo(20, -6); ctx.lineTo(-20, -6); ctx.fill();
    ctx.fillStyle = '#ff5a6e';
    for (let i = 0; i < 7; i++) { const a = Math.PI + .2 + i * .45; ctx.beginPath(); ctx.moveTo(Math.cos(a - .15) * 17, -12 + Math.sin(a - .15) * 11); ctx.lineTo(Math.cos(a) * 28, -12 + Math.sin(a) * 22); ctx.lineTo(Math.cos(a + .15) * 17, -12 + Math.sin(a + .15) * 11); ctx.fill(); }
    ctx.fillStyle = '#8a4a50'; ctx.beginPath(); ctx.ellipse(-18, -9, 7, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffd25a'; ctx.beginPath(); ctx.arc(-20, -10, 2.2, 0, Math.PI * 2); ctx.fill();
    break;
   }
   case 'beetle': { // Mossback Shellback (armored charger)
    ctx.translate(cx, by); ctx.scale(-e.dir || 1, 1);
    const wind = e.state === 'windup', rush = e.state === 'charge';
    const step = Math.sin(t * (rush ? 28 : 11));
    ctx.strokeStyle = '#1b2820'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) { const lx = -10 + i * 10; ctx.beginPath(); ctx.moveTo(lx, -7); ctx.lineTo(lx + (i % 2 ? step : -step) * 3.5, 0); ctx.stroke(); }
    ctx.fillStyle = wind ? '#7a5a26' : '#2e5e48';
    ctx.beginPath(); ctx.ellipse(0, -14, 19, 13, 0, Math.PI, 0); ctx.lineTo(19, -6); ctx.lineTo(-19, -6); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#62b884'; ctx.beginPath(); ctx.ellipse(-2, -19, 11, 5, -.15, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#d9b45a'; ctx.lineWidth = 2.5;
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(-6 + i * 7, -23); ctx.lineTo(-4 + i * 7, -14); ctx.stroke(); }
    ctx.fillStyle = wind || rush ? '#ff9d3b' : '#ffe47a';
    ctx.beginPath(); ctx.moveTo(-16, -12); ctx.quadraticCurveTo(-27, -18, -24, -27); ctx.quadraticCurveTo(-19, -20, -14, -15); ctx.fill();
    ctx.fillStyle = wind ? '#ff5a6e' : '#ffd25a'; ctx.beginPath(); ctx.arc(-13, -12, 2.6, 0, Math.PI * 2); ctx.fill();
    if (rush) { ctx.strokeStyle = 'rgba(255,220,120,.65)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(16, -16); ctx.lineTo(30, -16); ctx.moveTo(14, -10); ctx.lineTo(26, -10); ctx.stroke(); }
    break;
   }
   case 'wisp': { // Cinder Wisp (floating caster)
    const cy = e.y + e.h / 2;
    ctx.translate(cx, cy);
    const sway = Math.sin(t * 4 + e.id);
    ctx.fillStyle = level.biome === 'starwell' ? '#4de0c4' : '#ff9f4d';
    ctx.globalAlpha = .32; ctx.beginPath(); ctx.arc(0, 0, 22 + Math.sin(t * 6) * 2, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
    ctx.fillStyle = '#241a38';
    ctx.beginPath(); ctx.moveTo(-12, -2); ctx.quadraticCurveTo(0, -24, 12, -2); ctx.lineTo(9, 12 + sway * 2); ctx.lineTo(3, 8); ctx.lineTo(-2, 14 - sway * 2); ctx.lineTo(-9, 10); ctx.closePath(); ctx.fill();
    ctx.fillStyle = level.biome === 'starwell' ? '#9cf7ff' : '#ffd87a';
    ctx.beginPath(); ctx.ellipse(-4 + e.dir * 2, -3, 2.6, 3.2, 0, 0, Math.PI * 2); ctx.ellipse(4 + e.dir * 2, -3, 2.6, 3.2, 0, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 3; i++) { const a = t * 2.5 + i * Math.PI * 2 / 3; ctx.fillStyle = pal.accent; ctx.beginPath(); ctx.arc(Math.cos(a) * 18, Math.sin(a) * 10 - 2, 2.2, 0, Math.PI * 2); ctx.fill(); }
    break;
   }
   case 'briar': { // Snapbriar Pod (ambush carnivorous bud)
    const cy = e.y + e.h / 2, open = e.state === 'snap' ? 1 : e.state === 'tell' ? .5 : 0;
    const stemDrop = Math.max(0, e.oy - e.y);
    ctx.strokeStyle = '#2d6840'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(cx, by); ctx.quadraticCurveTo(cx + Math.sin(t * 5) * 4, by + stemDrop * .5, cx, by + stemDrop + 4); ctx.stroke();
    ctx.translate(cx, cy);
    ctx.fillStyle = '#38854e'; ctx.beginPath(); ctx.ellipse(0, 10, 14, 7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = e.state === 'tell' ? '#ff6a88' : '#b83c66';
    for (const sd of [-1, 1]) {
     ctx.save(); ctx.rotate(sd * (.22 + open * .55));
     ctx.beginPath(); ctx.ellipse(sd * 5, -4, 9, 15, sd * .15, 0, Math.PI * 2); ctx.fill();
     ctx.fillStyle = '#fff5d8'; ctx.beginPath(); ctx.moveTo(sd * 2, -13); ctx.lineTo(sd * 6, -7); ctx.lineTo(sd * 2, -3); ctx.fill();
     ctx.restore();
     ctx.fillStyle = e.state === 'tell' ? '#ff6a88' : '#b83c66';
    }
    ctx.fillStyle = '#ffe57a'; ctx.beginPath(); ctx.arc(0, -4, 4 + open * 2.5, 0, Math.PI * 2); ctx.fill();
    break;
   }
   case 'sentinel': { // Astral Construct (ancient crystal guard)
    const cy = e.y + e.h / 2;
    ctx.translate(cx, cy);
    ctx.strokeStyle = 'rgba(130,235,255,.55)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(0, 0, 24, 9, Math.sin(t * .9) * .3, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#2c3858';
    ctx.beginPath(); ctx.moveTo(0, -21); ctx.lineTo(15, -4); ctx.lineTo(11, 18); ctx.lineTo(0, 22); ctx.lineTo(-11, 18); ctx.lineTo(-15, -4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#6078a8';
    ctx.beginPath(); ctx.moveTo(0, -21); ctx.lineTo(15, -4); ctx.lineTo(0, -9); ctx.lineTo(-15, -4); ctx.closePath(); ctx.fill();
    const charge = clamp(e.stateT / 2.35, 0, 1);
    ctx.fillStyle = charge > .75 ? '#ff7096' : '#80f4ff';
    ctx.beginPath(); ctx.arc(e.dir * 2, -1, 5 + charge * 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffd878';
    for (let i = 0; i < 2; i++) { const a = t * 2 + i * Math.PI; ctx.fillRect(Math.cos(a) * 20 - 3, Math.sin(a) * 10 - 3, 6, 6); }
    break;
   }
  }
  ctx.restore();
  if (e.state === 'frozen') {
   // Fenn's frost: the foe sits inside a glassy ice block (cracks as it thaws)
   ctx.save(); ctx.fillStyle = 'rgba(190,235,255,.55)'; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 2;
   ctx.beginPath(); ctx.roundRect(e.x - 3, e.y - 3, e.w + 6, e.h + 6, 4); ctx.fill(); ctx.stroke();
   ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.fillRect(e.x + 2, e.y + 2, 6, e.h * .5);
   if (e.stateT > 3.5) { ctx.strokeStyle = 'rgba(60,110,160,.8)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(cx - 8, e.y); ctx.lineTo(cx, e.y + e.h * .5); ctx.lineTo(cx + 6, e.y + e.h); ctx.stroke(); }
   ctx.restore();
  }
 }

 function drawBoss(s: QuestState) {
  const B = s.boss; if (!B || B.state === 'dead' || B.state === 'blink') return;
  const cx = B.x + B.w / 2, cy = B.y + B.h / 2, t = time;
  ctx.save();
  if (B.state === 'dormant') ctx.globalAlpha = .55;
  if (B.hurt > 0 && Math.floor(B.hurt * 30) % 2 === 0) ctx.filter = 'brightness(2.2)';
  if (B.state === 'dying') { ctx.globalAlpha = Math.max(0, 1 - B.stateT / 2.6); ctx.translate((Math.random() - .5) * 8, (Math.random() - .5) * 8); }
  const tell = (B.state === 'swoop' && B.stateT < .7) || B.state === 'rise';
  if (B.kind === 'sovereign') {
   // Gale Sovereign — radiant sky-petal spirit with crescent blades
   for (const sd of [-1, 1]) {
    const fl = Math.sin(t * 7) * 8;
    ctx.fillStyle = 'rgba(255,220,120,.78)';
    ctx.beginPath(); ctx.moveTo(cx, cy - 10); ctx.quadraticCurveTo(cx + sd * 56, cy - 48 + fl, cx + sd * 68, cy - 10 + fl); ctx.quadraticCurveTo(cx + sd * 44, cy + 12, cx, cy + 6); ctx.fill();
   }
   ctx.fillStyle = '#1f5a52';
   ctx.beginPath(); ctx.moveTo(cx - 32, cy - 26); for (let i = 0; i <= 6; i++) ctx.lineTo(cx - 38 + i * 12.6, B.y + B.h + Math.sin(t * 6 + i) * 7); ctx.lineTo(cx + 32, cy - 26); ctx.closePath(); ctx.fill();
   ctx.fillStyle = '#3d8f72'; ctx.beginPath(); ctx.roundRect(cx - 28, cy - 36, 56, 58, 16); ctx.fill();
   ctx.strokeStyle = '#ffe588'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx, cy - 52, 24, 0, Math.PI * 2); ctx.stroke();
   ctx.fillStyle = tell ? '#ff5a6e' : '#fff6c4'; ctx.beginPath(); ctx.arc(cx, cy - 8, 11 + Math.sin(t * 7) * 2, 0, Math.PI * 2); ctx.fill();
   ctx.fillStyle = '#133a36'; ctx.beginPath(); ctx.ellipse(cx, cy - 46, 15, 13, 0, 0, Math.PI * 2); ctx.fill();
   ctx.fillStyle = tell ? '#ff5a6e' : '#ffe46b'; ctx.beginPath(); ctx.arc(cx - 5 + B.dir * 2, cy - 47, 3, 0, Math.PI * 2); ctx.arc(cx + 5 + B.dir * 2, cy - 47, 3, 0, Math.PI * 2); ctx.fill();
   for (const sd of [-1, 1]) {
    const hx = cx + sd * (54 + Math.cos(t * 3 + sd) * 8), hy = cy + Math.sin(t * 3 + sd) * 14 + (B.state === 'volley' ? -16 : 0);
    ctx.fillStyle = '#ffd878'; ctx.beginPath(); ctx.moveTo(hx, hy - 18); ctx.lineTo(hx + sd * 14, hy); ctx.lineTo(hx, hy + 18); ctx.lineTo(hx - sd * 6, hy); ctx.closePath(); ctx.fill();
   }
  } else if (B.kind === 'weaver') {
   // Umbra Weaver — astral oracle with rotating astrolabe rings & star cloak
   ctx.strokeStyle = tell ? '#ff7096' : 'rgba(130,240,255,.72)'; ctx.lineWidth = 2.5;
   ctx.beginPath(); ctx.ellipse(cx, cy - 8, 52, 18, Math.sin(t * 1.1) * .45, 0, Math.PI * 2); ctx.stroke();
   ctx.beginPath(); ctx.ellipse(cx, cy - 8, 18, 52, Math.cos(t * 1.1) * .45, 0, Math.PI * 2); ctx.stroke();
   ctx.fillStyle = '#0f1632';
   ctx.beginPath(); ctx.moveTo(cx - 38, cy - 28); for (let i = 0; i <= 8; i++) ctx.lineTo(cx - 46 + i * 11.5, B.y + B.h + Math.cos(t * 4 + i) * 6 + (i % 2) * 8); ctx.lineTo(cx + 38, cy - 28); ctx.closePath(); ctx.fill();
   ctx.fillStyle = '#253966'; ctx.beginPath(); ctx.roundRect(cx - 30, cy - 38, 60, 62, 18); ctx.fill();
   ctx.fillStyle = tell ? '#ff5a6e' : '#80f4ff'; ctx.beginPath(); ctx.arc(cx, cy - 8, 10 + Math.sin(t * 8) * 1.8, 0, Math.PI * 2); ctx.fill();
   ctx.fillStyle = '#182448'; ctx.beginPath(); ctx.moveTo(cx - 24, cy - 38); ctx.lineTo(cx - 12, cy - 80); ctx.lineTo(cx, cy - 64); ctx.lineTo(cx + 12, cy - 80); ctx.lineTo(cx + 24, cy - 38); ctx.closePath(); ctx.fill();
   ctx.fillStyle = tell ? '#ff5a6e' : '#c8fcff'; ctx.beginPath(); ctx.arc(cx - 6 + B.dir * 2, cy - 48, 3.2, 0, Math.PI * 2); ctx.arc(cx + 6 + B.dir * 2, cy - 48, 3.2, 0, Math.PI * 2); ctx.fill();
   for (const sd of [-1, 1]) {
    const hx = cx + sd * (50 + Math.sin(t * 2.5 + sd) * 7), hy = cy + Math.cos(t * 2.5 + sd) * 12;
    ctx.fillStyle = '#3f5a98'; ctx.beginPath(); ctx.arc(hx, hy, 12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#8ff7d0'; ctx.beginPath(); ctx.arc(hx, hy, 5, 0, Math.PI * 2); ctx.fill();
   }
  } else if (B.kind === 'hush') {
   // The Hush — a soft dusk veil with stars caught in its folds, a quiet crescent eye, and the Heartflame shard it holds
   const breathe = Math.sin(t * 1.6) * 4;
   const vg = ctx.createLinearGradient(0, B.y - 40, 0, B.y + B.h + 20); vg.addColorStop(0, '#2a2050'); vg.addColorStop(1, 'rgba(14,10,34,.2)');
   ctx.fillStyle = vg;
   ctx.beginPath(); ctx.moveTo(cx, B.y - 46 - breathe);
   ctx.bezierCurveTo(cx + 70, B.y - 30, cx + 64, cy + 20, cx + 54, B.y + B.h);
   for (let i = 0; i <= 8; i++) ctx.lineTo(cx + 54 - i * 13.5, B.y + B.h + Math.sin(t * 2.4 + i) * 9 + (i % 2) * 10);
   ctx.bezierCurveTo(cx - 64, cy + 20, cx - 70, B.y - 30, cx, B.y - 46 - breathe); ctx.fill();
   // stars caught in the veil
   for (let i = 0; i < 9; i++) { const sx = cx + Math.sin(i * 2.3 + t * .3) * 40, sy = cy - 20 + Math.cos(i * 1.7) * 40; ctx.fillStyle = `rgba(230,220,255,${.35 + .35 * Math.sin(t * 3 + i)})`; ctx.beginPath(); ctx.arc(sx, sy, 1.6, 0, Math.PI * 2); ctx.fill(); }
   // ribbons (arms)
   ctx.strokeStyle = 'rgba(120,100,200,.65)'; ctx.lineWidth = 6; ctx.lineCap = 'round';
   for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(cx + sd * 40, cy - 10); ctx.bezierCurveTo(cx + sd * 80, cy - 30 + Math.sin(t * 2 + sd) * 20, cx + sd * 90, cy + 30, cx + sd * (70 + Math.sin(t * 3) * 10), cy + 50 + (B.state === 'volley' ? -30 : 0)); ctx.stroke(); }
   // the eye: a closed crescent that opens to tell an attack
   const open = tell || B.state === 'volley' ? 1 : .25 + .1 * Math.sin(t * 2);
   ctx.fillStyle = tell ? '#ff7a96' : '#e8dcff';
   ctx.beginPath(); ctx.ellipse(cx + B.dir * 3, cy - 40, 16, 7 * open + 1, 0, 0, Math.PI * 2); ctx.fill();
   ctx.fillStyle = '#120c28'; ctx.beginPath(); ctx.arc(cx + B.dir * 5, cy - 40, 4 * open + .5, 0, Math.PI * 2); ctx.fill();
   // the stolen Heartflame shard
   ctx.save(); ctx.translate(cx, cy + 4); ctx.rotate(Math.sin(t) * .2);
   ctx.fillStyle = B.phase === 2 ? '#ff9a6a' : '#ffd27a'; ctx.beginPath(); ctx.moveTo(0, -14); ctx.lineTo(9, 0); ctx.lineTo(0, 16); ctx.lineTo(-9, 0); ctx.closePath(); ctx.fill();
   ctx.fillStyle = '#fff6d8'; ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(4, 0); ctx.lineTo(0, 8); ctx.lineTo(-4, 0); ctx.closePath(); ctx.fill();
   ctx.restore();
  } else {
   // Hollow Warden
   ctx.fillStyle = '#1a1028';
   ctx.beginPath(); ctx.moveTo(cx - 38, cy - 30);
   for (let i = 0; i <= 8; i++) { const x = cx - 46 + i * 11.5, y = B.y + B.h + Math.sin(t * 4 + i) * 6 + (i % 2) * 10; ctx.lineTo(x, y); }
   ctx.lineTo(cx + 38, cy - 30); ctx.closePath(); ctx.fill();
   ctx.fillStyle = '#4a3a62'; ctx.beginPath(); ctx.roundRect(cx - 34, cy - 40, 68, 66, 18); ctx.fill();
   ctx.fillStyle = '#6a5a88'; ctx.beginPath(); ctx.roundRect(cx - 34, cy - 40, 68, 14, [18, 18, 4, 4]); ctx.fill();
   ctx.strokeStyle = '#2a2040'; ctx.lineWidth = 3;
   ctx.beginPath(); ctx.ellipse(cx, cy - 6, 15, 19, 0, 0, Math.PI * 2); ctx.stroke();
   ctx.beginPath(); ctx.moveTo(cx, cy - 25); ctx.lineTo(cx, cy + 13); ctx.moveTo(cx - 15, cy - 6); ctx.lineTo(cx + 15, cy - 6); ctx.stroke();
   ctx.fillStyle = tell ? '#ff5a6e' : B.phase === 2 ? '#ff8a5a' : '#ffd28a';
   ctx.beginPath(); ctx.ellipse(cx, cy - 6, 8 + Math.sin(t * 6) * 1.5, 11, 0, 0, Math.PI * 2); ctx.fill();
   ctx.fillStyle = '#2a1f3a'; ctx.beginPath(); ctx.moveTo(cx - 26, cy - 40); ctx.quadraticCurveTo(cx, cy - 86, cx + 26, cy - 40); ctx.closePath(); ctx.fill();
   ctx.fillStyle = '#0c0814'; ctx.beginPath(); ctx.ellipse(cx, cy - 50, 15, 11, 0, 0, Math.PI * 2); ctx.fill();
   ctx.fillStyle = tell ? '#ff5a6e' : '#c79bff'; ctx.beginPath(); ctx.ellipse(cx - 6 + B.dir * 2, cy - 51, 3, 2, 0, 0, Math.PI * 2); ctx.ellipse(cx + 6 + B.dir * 2, cy - 51, 3, 2, 0, 0, Math.PI * 2); ctx.fill();
   for (const sd of [-1, 1]) {
    const hx = cx + sd * (52 + Math.sin(t * 2 + sd) * 6), hy = cy + Math.cos(t * 2.2 + sd) * 10 + (B.state === 'volley' ? -16 : 0);
    ctx.fillStyle = '#5a4a78'; ctx.beginPath(); ctx.roundRect(hx - 11, hy - 12, 22, 24, 7); ctx.fill();
    ctx.fillStyle = '#7a6a98'; ctx.fillRect(hx - 11, hy - 12, 22, 5);
    ctx.fillStyle = '#ffd28a'; ctx.beginPath(); ctx.arc(hx, hy + 3, 3, 0, Math.PI * 2); ctx.fill();
   }
  }
  ctx.restore();
  // slam telegraph
  if (B.state === 'rise') { const floor = (B.y + B.h) + 0; ctx.fillStyle = `rgba(255,90,110,${.2 + .2 * Math.sin(t * 20)})`; ctx.beginPath(); ctx.ellipse(cx, (s.level.arena ? floorY(s) : floor) - 2, 50, 8, 0, 0, Math.PI * 2); ctx.fill(); }
 }
 function floorY(s: QuestState) { const A = s.level.arena!; for (let r = 0; r < level.h; r++) { const v = s.tiles[r * level.w + A.c0 + 2]; if (v === T.SOLID) return r * TILE; } return level.h * TILE; }

 function drawShot(sh: Shot) {
  ctx.save(); ctx.translate(sh.x, sh.y);
  const t = time * 10 + sh.id;
  if (sh.kind === 'spore') { ctx.fillStyle = sh.friendly ? '#ffe46b' : '#d7ff7a'; ctx.beginPath(); ctx.arc(0, 0, sh.r, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = sh.friendly ? '#fff' : '#5a8a2a'; for (let i = 0; i < 5; i++) { const a = t * .3 + i * 1.256; ctx.beginPath(); ctx.arc(Math.cos(a) * sh.r * .55, Math.sin(a) * sh.r * .55, 1.8, 0, Math.PI * 2); ctx.fill(); } }
  else if (sh.kind === 'warden') { ctx.fillStyle = sh.friendly ? '#ffe46b' : '#c79bff'; ctx.beginPath(); ctx.arc(0, 0, sh.r, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(0, 0, sh.r * .45, 0, Math.PI * 2); ctx.fill(); }
  else if (sh.kind === 'shock') { ctx.fillStyle = '#c79bff'; ctx.beginPath(); ctx.moveTo(-sh.r, 12); for (let i = 0; i <= 6; i++) ctx.lineTo(-sh.r + i * sh.r / 3, 12 - (i % 2 ? 26 + Math.sin(t + i) * 5 : 6)); ctx.lineTo(sh.r, 12); ctx.fill(); }
  else if (sh.kind === 'arc') { ctx.rotate(t * .5); ctx.fillStyle = traits.color; ctx.beginPath(); ctx.moveTo(0, -sh.r - 3); ctx.quadraticCurveTo(sh.r, 0, 0, sh.r); ctx.quadraticCurveTo(-sh.r, 0, 0, -sh.r - 3); ctx.fill(); ctx.fillStyle = '#fff4c4'; ctx.beginPath(); ctx.arc(0, 1, sh.r * .4, 0, Math.PI * 2); ctx.fill(); }
  else if (sh.kind === 'bolt') { ctx.strokeStyle = traits.color; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(-Math.sign(sh.vx) * 22, 0); for (let i = 1; i <= 4; i++) ctx.lineTo(-Math.sign(sh.vx) * (22 - i * 6), (i % 2 ? -5 : 5) * Math.sin(t + i)); ctx.stroke(); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(0, 0, 4, 0, Math.PI * 2); ctx.fill(); }
  else if (sh.kind === 'ring') { ctx.rotate(t); ctx.strokeStyle = traits.color; ctx.lineWidth = 3.5; ctx.beginPath(); ctx.arc(0, 0, sh.r, 0, Math.PI * 1.6); ctx.stroke(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(0, 0, sh.r - 5, .5, Math.PI * 1.3); ctx.stroke(); }
  else if (sh.kind === 'frost') { ctx.rotate(t * .4); ctx.strokeStyle = '#e8f8ff'; ctx.lineWidth = 2.5; for (let i = 0; i < 3; i++) { ctx.rotate(Math.PI / 3); ctx.beginPath(); ctx.moveTo(-sh.r, 0); ctx.lineTo(sh.r, 0); ctx.moveTo(sh.r * .5, -3); ctx.lineTo(sh.r * .7, 0); ctx.lineTo(sh.r * .5, 3); ctx.stroke(); } ctx.fillStyle = '#9fe8ff'; ctx.beginPath(); ctx.arc(0, 0, 3.5, 0, Math.PI * 2); ctx.fill(); }
  else if (sh.kind === 'flare') { ctx.rotate(Math.atan2(sh.vy, sh.vx)); const fg = ctx.createLinearGradient(-22, 0, 10, 0); fg.addColorStop(0, 'rgba(255,80,40,0)'); fg.addColorStop(1, '#ffcf5a'); ctx.fillStyle = fg; ctx.beginPath(); ctx.moveTo(10, 0); ctx.quadraticCurveTo(-6, -8, -24, 0); ctx.quadraticCurveTo(-6, 8, 10, 0); ctx.fill(); ctx.fillStyle = '#fff6d0'; ctx.beginPath(); ctx.arc(6, 0, 3, 0, Math.PI * 2); ctx.fill(); }
  else if (sh.kind === 'wave') { ctx.fillStyle = traits.color; ctx.beginPath(); ctx.moveTo(-16, 10); ctx.quadraticCurveTo(-6, -18 + Math.sin(t) * 3, Math.sign(sh.vx) * 14, -6); ctx.quadraticCurveTo(4, 2, 16, 10); ctx.fill(); ctx.fillStyle = '#fff'; ctx.globalAlpha = .7; ctx.beginPath(); ctx.arc(Math.sign(sh.vx) * 8, -8, 3, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
 }

 function drawPlayer(s: QuestState, dt: number) {
  const p = s.player;
  const cx = p.x + p.w / 2, feet = p.y + p.h;
  // afterimage trail
  const fast = p.dashT > 0 || Math.abs(p.vx) > 400 || p.rolling || p.bash;
  if (fast && p.dead <= 0) trail.push({ x: cx, y: feet, a: .55, f: p.facing, rot: p.rolling ? time * 26 * p.facing : 0 });
  for (const tr of trail) tr.a -= dt * 2.6;
  while (trail.length && trail[0].a <= 0) trail.shift();
  if (trail.length > 14) trail.splice(0, trail.length - 14);
  const H = 66, W = H * 300 / 360;
  const drawBody = (x: number, y: number, sx: number, sy: number, rot: number, alpha: number, tint?: string) => {
   if (!spriteReady) { ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = char.color; ctx.beginPath(); ctx.ellipse(x, y - H * .4, W * .35, H * .4, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore(); return; }
   ctx.save(); ctx.globalAlpha = alpha; ctx.translate(x, y - (p.rolling ? 16 : 0)); ctx.rotate(rot);
   ctx.scale(sx, sy);
   if (tint) ctx.filter = tint;
   ctx.drawImage(sprite, -W / 2, p.rolling ? -H / 2 : -H + 2, W, H);
   ctx.restore();
  };
  for (let i = 0; i < trail.length; i += 2) { const tr = trail[i]; ctx.save(); ctx.globalCompositeOperation = 'lighter'; drawBody(tr.x, tr.y, tr.f * (p.rolling ? .62 : 1), p.rolling ? .62 : 1, tr.rot, tr.a * .4); ctx.restore(); }
  if (p.dead > 0) { drawBody(cx, feet, p.facing, 1, time * 10, clamp(p.dead, 0, 1)); return; }
  if (p.invuln > 0 && Math.floor(p.invuln * 18) % 2 === 0) return;
  // pose
  let sx = p.facing as number, sy = 1, rot = 0, bob = 0;
  const speed = Math.abs(p.vx);
  switch (p.anim) {
   case 'run': case 'sprint': bob = Math.abs(Math.sin(p.animT * (p.anim === 'sprint' ? 22 : 16))) * -4; rot = p.facing * clamp(speed / 2200, 0, .2); sy = 1 + Math.sin(p.animT * 32) * .03; break;
   case 'jump': sy = 1 + clamp(-p.vy / 3200, 0, .16); sx *= 1 - clamp(-p.vy / 5000, 0, .1); rot = p.facing * .06; break;
   case 'fall': sy = 1 + clamp(p.vy / 5000, 0, .08); rot = -p.facing * .05; break;
   case 'crouch': case 'rev': sy = .78; sx *= 1.12; break;
   case 'wall': rot = -p.wallDir * .14; break;
   case 'glide': rot = Math.sin(time * 4) * .08; bob = Math.sin(time * 6) * 1.5; break;
   case 'dash': sx *= 1.25; sy = .82; rot = p.facing * .18; break;
   case 'hurt': rot = -p.facing * .3; break;
   case 'bash': sy = .9; sx *= 1.08; break;
   case 'idle': sy = 1 + Math.sin(time * 3) * .025; break;
   case 'swim': rot = p.facing * (.5 + Math.sin(time * 5) * .12); bob = Math.sin(time * 4) * 3; break;
   case 'climb': rot = -p.wallDir * .1; sy = 1 + Math.sin(time * 18) * .05; break;
   case 'pound': sy = 1.18; sx *= .84; rot = 0; break;
   case 'grapple': rot = p.facing * .35; sx *= 1.1; break;
  }
  if (p.land > 0) { const k = p.land / .14; sy *= 1 - .2 * k; sx *= 1 + .18 * k; }
  if (p.rolling) {
   const r = 18;
   ctx.save(); ctx.translate(cx, feet - r);
   ctx.fillStyle = char.color; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
   ctx.rotate(time * 24 * p.facing);
   ctx.strokeStyle = char.accent; ctx.lineWidth = 3;
   for (let i = 0; i < 3; i++) { ctx.rotate(Math.PI * 2 / 3); ctx.beginPath(); ctx.arc(0, 0, r - 4, 0, 1.4); ctx.stroke(); }
   ctx.strokeStyle = char.fin; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, r - 10, 0, Math.PI * 1.2); ctx.stroke();
   ctx.restore();
   ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = traits.glow; ctx.globalAlpha = .5; ctx.lineWidth = 2.5;
   for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(cx - p.facing * (8 + i * 6), feet - r, r + 2 + i * 3, Math.PI * (p.facing > 0 ? .6 : -.4), Math.PI * (p.facing > 0 ? 1.4 : .4)); ctx.stroke(); }
   ctx.restore();
  } else {
   // glide canopy (a glowing leaf parasol)
   if (p.anim === 'glide') {
    ctx.save(); ctx.translate(cx, feet - H - 6 + bob); ctx.rotate(Math.sin(time * 4) * .12);
    ctx.fillStyle = traits.color; ctx.globalAlpha = .9;
    ctx.beginPath(); ctx.moveTo(-30, 6); ctx.quadraticCurveTo(0, -22, 30, 6); ctx.quadraticCurveTo(15, 0, 0, 8); ctx.quadraticCurveTo(-15, 0, -30, 6); ctx.fill();
    ctx.strokeStyle = traits.glow; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, 8); ctx.lineTo(0, -10); ctx.moveTo(0, -2); ctx.lineTo(-14, -2); ctx.moveTo(0, -2); ctx.lineTo(14, -2); ctx.stroke();
    ctx.restore();
   }
   // Tutto's phoenix wings: folded on the ground, open in the air, a big beat on each flap
   if (traits.ability === 'phoenix' && !p.swimming) {
    const air = !p.onGround, open = air ? (p.vy < 0 ? .9 + .1 * Math.sin(time * 26) : .55 + .1 * Math.sin(time * 8)) : .18;
    ctx.save(); ctx.translate(cx, feet - H * .55 + bob); ctx.globalCompositeOperation = 'lighter';
    for (const sd of [-1, 1]) {
     ctx.save(); ctx.scale(sd, 1); ctx.rotate(-open * .9);
     const wg = ctx.createLinearGradient(0, 0, 50, -30); wg.addColorStop(0, 'rgba(255,90,60,.75)'); wg.addColorStop(1, 'rgba(255,200,70,.0)');
     ctx.fillStyle = wg;
     ctx.beginPath(); ctx.moveTo(4, 0); ctx.quadraticCurveTo(30, -20 - open * 20, 56 * (.5 + open * .5), -26 * open); ctx.quadraticCurveTo(36, -6, 44 * (.5 + open * .5), 8); ctx.quadraticCurveTo(24, 6, 4, 10); ctx.fill();
     ctx.restore();
    }
    ctx.restore();
    // flaps left as tiny feathers over the head
    if (air) for (let i = 0; i < p.flaps; i++) { ctx.fillStyle = '#ffc23f'; ctx.beginPath(); ctx.ellipse(cx - 10 + i * 10, p.y - 12, 3, 5, .4, 0, Math.PI * 2); ctx.fill(); }
   }
   // Tavi's grapple line
   if (p.grapple) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = '#ffd9a1'; ctx.lineWidth = 3; ctx.setLineDash([8, 5]); ctx.lineDashOffset = -time * 80;
    ctx.beginPath(); ctx.moveTo(cx, p.y + p.h * .4); ctx.lineTo(p.grapple.x, p.grapple.y); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(p.grapple.x, p.grapple.y, 5, 0, Math.PI * 2); ctx.fill(); ctx.restore();
   }
   // Fenn: frost blooms where they step on water
   if (traits.ability === 'frost' && p.onGround && Math.random() < .3) { const below = Math.floor((feet + 4) / TILE), col = Math.floor(cx / TILE); if (level.tiles[below * level.w + col] === T.WATER) particles.push({ x: cx + (Math.random() - .5) * 16, y: feet, vx: 0, vy: 0, life: .9, max: .9, size: 5 + Math.random() * 4, color: '#e8fbff', kind: 'ring', rot: 0, g: 0, add: true }); }
   // ground pound streak
   if (p.pound > 0 && p.vy > 200) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; const pg = ctx.createLinearGradient(0, feet - 120, 0, feet); pg.addColorStop(0, 'rgba(255,255,255,0)'); pg.addColorStop(1, traits.glow); ctx.fillStyle = pg; ctx.globalAlpha = .6; ctx.fillRect(cx - 14, feet - 120, 28, 120); ctx.restore(); }
   // shadow + Ori spirit rim aura
   const gy = feet;
   ctx.fillStyle = 'rgba(0,0,0,.22)'; if (p.onGround) { ctx.beginPath(); ctx.ellipse(cx, gy, 16 * Math.abs(sx), 4, 0, 0, Math.PI * 2); ctx.fill(); }
   ctx.save();
   ctx.globalCompositeOperation = 'lighter';
   ctx.globalAlpha = .26;
   const aura = ctx.createRadialGradient(cx, feet - H * .44 + bob, 4, cx, feet - H * .44 + bob, 36);
   aura.addColorStop(0, traits.glow); aura.addColorStop(1, 'rgba(255,255,255,0)');
   ctx.fillStyle = aura; ctx.beginPath(); ctx.arc(cx, feet - H * .44 + bob, 36, 0, Math.PI * 2); ctx.fill();
   ctx.restore();
   drawBody(cx, feet + bob, sx, sy, rot, 1);
   if (p.hurtT > 0) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; drawBody(cx, feet + bob, sx, sy, rot, p.hurtT * 2); ctx.restore(); }
   // wall slide sparks
   if (p.anim === 'wall' && Math.random() < .4) particles.push({ x: cx + p.wallDir * 12, y: p.y + p.h * .3, vx: -p.wallDir * 30, vy: 40, life: .3, max: .3, size: 2, color: '#ffffff', kind: 'dot', rot: 0, g: 200, add: true });
   // spin charge glow
   if (p.spin > 0) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = traits.glow; ctx.lineWidth = 3; ctx.globalAlpha = .7; ctx.beginPath(); ctx.arc(cx, feet - 20, 20 + p.spin * 6, time * 20, time * 20 + 4); ctx.stroke(); ctx.restore(); }
  }
  // lash
  if (p.attackT > 0) {
   const k = 1 - p.attackT / MOVE.LASH_T, box = playerLashBox(s);
   ctx.save(); ctx.globalCompositeOperation = 'lighter';
   ctx.strokeStyle = traits.glow; ctx.lineCap = 'round';
   const ox = cx, oy = p.y + p.h * .38;
   const tipX = p.attackAim === 0 ? ox + p.facing * (MOVE.LASH_REACH + 6) * Math.min(1, k * 2.5) : ox + p.facing * 8;
   const tipY = p.attackAim === -1 ? box.y : p.attackAim === 1 ? box.y + box.h : oy;
   const sweep = Math.sin(k * Math.PI) * 26 * (p.attackAim === 0 ? -1 : p.facing);
   for (let pass = 0; pass < 2; pass++) {
    ctx.lineWidth = pass ? 2.5 : 8; ctx.globalAlpha = (pass ? 1 : .35) * (1 - k * .6);
    ctx.strokeStyle = pass ? '#ffffff' : traits.glow;
    ctx.beginPath(); ctx.moveTo(ox, oy);
    if (p.attackAim === 0) ctx.quadraticCurveTo(ox + p.facing * 30, oy + sweep, tipX, tipY);
    else ctx.quadraticCurveTo(ox + sweep, (oy + tipY) / 2, tipX, tipY + (p.attackAim === -1 ? 0 : 0) * (1 - k));
    ctx.stroke();
   }
   ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(tipX, tipY, 4, 0, Math.PI * 2); ctx.fill();
   ctx.restore();
  }
  // bash aim
  if (p.bash) {
   const tgt = p.bash.kind === 'shot' ? s.shots.find(x => x.id === p.bash!.target) : s.ents.find(x => x.id === p.bash!.target);
   const tx = tgt ? ('w' in tgt ? tgt.x + tgt.w / 2 : tgt.x) : cx, ty = tgt ? ('h' in tgt ? tgt.y + tgt.h / 2 : tgt.y) : feet - 30;
   ctx.save(); ctx.globalCompositeOperation = 'lighter';
   ctx.strokeStyle = '#ffe46b'; ctx.lineWidth = 3; ctx.globalAlpha = .8;
   ctx.beginPath(); ctx.arc(tx, ty, 34 + Math.sin(time * 20) * 3, 0, Math.PI * 2); ctx.stroke();
   const ax = p.bash.ax || 0, ay = p.bash.ay || -1, n = Math.hypot(ax, ay) || 1;
   ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(cx, feet - 30); ctx.lineTo(cx + ax / n * 80, feet - 30 + ay / n * 80); ctx.stroke();
   ctx.beginPath(); const hx = cx + ax / n * 90, hy = feet - 30 + ay / n * 90, a = Math.atan2(ay, ax);
   ctx.moveTo(hx, hy); ctx.lineTo(hx - Math.cos(a - .5) * 18, hy - Math.sin(a - .5) * 18); ctx.moveTo(hx, hy); ctx.lineTo(hx - Math.cos(a + .5) * 18, hy - Math.sin(a + .5) * 18); ctx.stroke();
   ctx.restore();
  }
 }

 function drawGlow(s: QuestState) {
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  const g = (img: HTMLCanvasElement, x: number, y: number, r: number, a: number) => { ctx.globalAlpha = a; ctx.drawImage(img, x - r, y - r, r * 2, r * 2); };
  const vx0 = cam.x - 100, vx1 = cam.x + vw + 100;
  for (const e of s.ents) {
   if (!e.alive || e.x < vx0 || e.x > vx1) continue;
   const cx = e.x + e.w / 2, cy = e.y + e.h / 2;
   if (e.kind === 'mote') g(glow.cool, cx, cy, 22, .55);
   else if (e.kind === 'seed') g(glow.warm, cx, cy, 56, .8);
   else if (e.kind === 'lantern') g(glow.warm, cx, cy, 70, .55 + .1 * Math.sin(time * 9 + e.id));
   else if (e.kind === 'checkpoint') g(e.state === 'lit' ? glow.cool : glow.white, cx, e.y + 18, e.state === 'lit' ? 90 : 26, e.state === 'lit' ? .7 : .15);
   else if (e.kind === 'goal') g(glow.warm, cx, e.y + 40, 160, .75);
   else if (e.kind === 'bashNode') g(glow.warm, cx, cy, 70, .65);
   else if (e.kind === 'turret') g(glow.cool, cx, e.y + 8, 30, .3);
   else if (e.kind === 'flyer') g(glow.warm, cx, cy, 20, .4);
   else if (e.kind === 'petal' || e.kind === 'spark') g(glow.warm, cx, cy, 34, .5);
   else if (e.kind === 'platH' || e.kind === 'platV') g(glow.cool, cx, e.y + e.h, 26, .5);
   else if (e.kind === 'feather') g(glow.warm, cx, cy, 30, .6);
   else if (e.kind === 'shell') g(glow.cool, cx, cy, 30, .6);
   else if (e.kind === 'chest') g(e.data === 1 ? glow.warm : glow.cool, cx, e.y + 10, e.state === 'open' ? 70 : 44, e.state === 'open' ? .7 : .4);
  }
  for (const sh of s.shots) g(sh.friendly ? glow.kith : sh.kind === 'spore' ? glow.cool : glow.violet, sh.x, sh.y, sh.r * 4, .8);
  const p = s.player;
  g(glow.kith, p.x + p.w / 2, p.y + p.h / 2, p.topSpeed || p.dashT > 0 ? 120 : 90, level.biome === 'falls' ? .25 : .5);
  if (s.boss && s.boss.state !== 'dead' && s.boss.state !== 'dormant') g(s.boss.phase === 2 ? glow.red : glow.warm, s.boss.x + s.boss.w / 2, s.boss.y + s.boss.h / 2 - 6, 130, .7);
  ctx.restore();
 }

 function drawParticles(dt: number) {
  for (let i = particles.length - 1; i >= 0; i--) {
   const q = particles[i];
   q.life -= dt; if (q.life <= 0) { particles.splice(i, 1); continue; }
   q.vy += q.g * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.rot += dt * 6;
   if (q.kind === 'streak') { q.vx *= .9; q.vy *= .9; }
  }
  if (particles.length > 600) particles.splice(0, particles.length - 600);
  for (const q of particles) {
   const a = clamp(q.life / q.max, 0, 1);
   ctx.save();
   ctx.globalAlpha = a; if (q.add) ctx.globalCompositeOperation = 'lighter';
   ctx.fillStyle = q.color; ctx.strokeStyle = q.color;
   switch (q.kind) {
    case 'dot': ctx.beginPath(); ctx.arc(q.x, q.y, q.size * (q.add ? a : 1), 0, Math.PI * 2); ctx.fill(); break;
    case 'star': ctx.translate(q.x, q.y); ctx.rotate(q.rot); ctx.beginPath(); for (let k = 0; k < 8; k++) { const r = k % 2 ? q.size * .4 : q.size; ctx.lineTo(Math.cos(k * Math.PI / 4) * r, Math.sin(k * Math.PI / 4) * r); } ctx.closePath(); ctx.fill(); break;
    case 'leaf': ctx.translate(q.x, q.y); ctx.rotate(q.rot); ctx.beginPath(); ctx.ellipse(0, 0, q.size, q.size * .5, 0, 0, Math.PI * 2); ctx.fill(); break;
    case 'shard': ctx.translate(q.x, q.y); ctx.rotate(q.rot); ctx.fillRect(-q.size / 2, -q.size / 2, q.size, q.size * .7); break;
    case 'ring': ctx.lineWidth = 3 * a; ctx.beginPath(); ctx.arc(q.x, q.y, q.size * (1.2 - a * .9), 0, Math.PI * 2); ctx.stroke(); break;
    case 'streak': ctx.lineWidth = q.size * .6; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(q.x - q.vx * .06, q.y - q.vy * .06); ctx.stroke(); break;
    case 'text': ctx.font = `900 ${q.size}px "Fredoka", "Baloo 2", system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(20,10,30,.8)'; ctx.strokeText(q.text!, q.x, q.y); ctx.fillText(q.text!, q.x, q.y); break;
   }
   ctx.restore();
  }
 }

 // ambient motes in screen space (fireflies / mist / embers / pollen / starlight)
 const ambient = Array.from({ length: 48 }, (_, i) => ({ x: Math.random(), y: Math.random(), z: .3 + Math.random() * .9, ph: Math.random() * 6, i }));
 function drawAmbient() {
  const W = canvas.width, H = canvas.height;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (const a of ambient) {
   const driftX = pal.ambient === 'pollen' || pal.ambient === 'petals' ? time * 14 * a.z * scale : pal.ambient === 'snow' ? Math.sin(time * .6 + a.ph) * 30 * scale - time * 8 * scale : 0;
   const driftY = pal.ambient === 'embers' || pal.ambient === 'bubbles' ? -time * 30 * a.z * scale : pal.ambient === 'snow' ? time * 34 * a.z * scale : pal.ambient === 'mist' || pal.ambient === 'pollen' || pal.ambient === 'petals' ? time * 9 * scale : pal.ambient === 'starlight' ? Math.sin(time * .8 + a.ph) * 14 * scale : 0;
   let x = (a.x * W - cam.x * a.z * scale * .6 + driftX) % W; if (x < 0) x += W;
   let y = (a.y * H - cam.y * a.z * scale * .3 + driftY) % H; if (y < 0) y += H;
   const tw = .5 + .5 * Math.sin(time * 2.2 + a.ph);
   if (pal.ambient === 'bubbles') { if (a.i % 3) continue; ctx.globalAlpha = .18 + .14 * tw; ctx.strokeStyle = '#e8ffff'; ctx.lineWidth = scale; ctx.beginPath(); ctx.arc(x + Math.sin(time * 1.6 + a.ph) * 8 * scale, y, (2 + a.z * 3) * scale, 0, Math.PI * 2); ctx.stroke(); continue; }
   if (pal.ambient === 'snow') { ctx.globalAlpha = .45 + .4 * a.z; ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x, y, (1.2 + a.z * 2.4) * scale, 0, Math.PI * 2); ctx.fill(); continue; }
   const r = (pal.ambient === 'mist' ? 26 : pal.ambient === 'starlight' ? 11 : 10) * a.z * scale;
   ctx.globalAlpha = (pal.ambient === 'mist' ? .08 : .58) * tw;
   const spr = pal.ambient === 'embers' || pal.ambient === 'pollen' || pal.ambient === 'petals' ? glow.warm : pal.ambient === 'mist' ? glow.white : glow.cool;
   ctx.drawImage(spr, x + Math.sin(time + a.ph) * 10 * scale - r, y - r, r * 2, r * 2);
  }
  if (pal.ambient === 'pollen' || pal.ambient === 'petals') {
   ctx.globalCompositeOperation = 'source-over';
   for (let i = 0; i < (pal.ambient === 'petals' ? 18 : 10); i++) {
    const px = ((hash(i, 31) * W * 1.4 - cam.x * .85 * scale + time * 42 * scale) % W + W) % W;
    const py = ((hash(i, 37) * H + time * (22 + i * 3) * scale) % H + H) % H;
    ctx.save(); ctx.translate(px, py); ctx.rotate(time * 2.4 + i);
    ctx.globalAlpha = .72; ctx.fillStyle = pal.ambient === 'petals' ? (i % 3 ? '#ffc8dc' : '#fff0f4') : i % 2 ? '#ffd4e6' : '#ffe89a';
    ctx.beginPath(); ctx.ellipse(0, 0, 5 * scale, 2.4 * scale, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
   }
  }
  ctx.restore();
 }
 function drawWaterBasin() {
  const wy = (level.h - 1.15) * TILE;
  if (wy > cam.y + vh + 24 || wy < cam.y - 60) return;
  const x0 = Math.max(0, cam.x - 32), x1 = cam.x + vw + 32;
  ctx.save();
  const wg = ctx.createLinearGradient(0, wy, 0, level.h * TILE + 60);
  wg.addColorStop(0, pal.water); wg.addColorStop(1, 'rgba(6,16,32,.82)');
  ctx.fillStyle = wg; ctx.fillRect(x0, wy, x1 - x0, level.h * TILE + 60 - wy);
  ctx.strokeStyle = pal.accent; ctx.globalAlpha = .55; ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = x0; x <= x1; x += 24) {
   const yy = wy + Math.sin(x * .04 + time * 3.2) * 2.5 + Math.cos(x * .02 - time * 2) * 1.5;
   if (x === x0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
  }
  ctx.stroke();
  ctx.restore();
 }
 // foreground silhouettes (parallax > 1) for depth
 const fg = buildForeground(level.biome, pal);
 function drawForeground() {
  const W = canvas.width, H = canvas.height, f = 1.4;
  const h = H * .5, w = fg.width * (h / fg.height), gap = Math.max(W * 1.6, w * 3);
  const ox = -((cam.x * f * scale) % gap);
  ctx.save(); ctx.globalAlpha = .85;
  for (let x = ox - gap; x < W + w; x += gap) ctx.drawImage(fg, x, H - h * .92, w, h);
  ctx.restore();
 }
 function vignette() {
  const W = canvas.width, H = canvas.height;
  const g = ctx.createRadialGradient(W / 2, H * .55, H * .35, W / 2, H * .55, H * .95);
  const edge = level.biome === 'falls' || level.biome === 'lagoon' ? 'rgba(10,30,50,.3)' : level.biome === 'sunbloom' || level.biome === 'orchard' ? 'rgba(20,38,24,.24)' : level.biome === 'cloud' ? 'rgba(60,90,150,.18)' : level.biome === 'starwell' || level.biome === 'frost' ? 'rgba(4,12,28,.46)' : level.biome === 'ember' ? 'rgba(30,4,4,.55)' : 'rgba(5,0,15,.55)';
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, edge);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
 }

 return {
  resize,
  shake(n: number) { cam.shake = Math.max(cam.shake, n); },
  render(s: QuestState, dt: number) {
   time += dt;
   consume(s);
   updateCamera(s, dt);
   ctx.setTransform(1, 0, 0, 1, 0, 0);
   drawSky(s);
   worldToScreen();
   // back-layer ents (platforms, signs, checkpoints, goal) then terrain, then actors
   for (const e of s.ents) if (e.alive && (e.kind === 'goal' || e.kind === 'checkpoint' || e.kind === 'sign' || e.kind === 'lantern') && e.x > cam.x - 120 && e.x < cam.x + vw + 120) drawEnt(s, e);
   drawTerrain(s);
   drawWaterBasin();
   for (const e of s.ents) if (e.alive && !(e.kind === 'goal' || e.kind === 'checkpoint' || e.kind === 'sign' || e.kind === 'lantern') && e.x > cam.x - 120 && e.x < cam.x + vw + 120) drawEnt(s, e);
   drawBoss(s);
   for (const sh of s.shots) drawShot(sh);
   drawPlayer(s, dt);
   drawLiquids(s);
   drawParticles(dt);
   drawGlow(s);
   ctx.setTransform(1, 0, 0, 1, 0, 0);
   drawAmbient();
   drawForeground();
   vignette();
   // shared flash for big moments
   if (s.boss && s.boss.state === 'dying') { ctx.fillStyle = `rgba(255,240,210,${Math.max(0, .5 - s.boss.stateT * .2) * (Math.random() > .5 ? 1 : .4)})`; ctx.fillRect(0, 0, canvas.width, canvas.height); }
  },
  dispose() { chunks.clear(); particles.length = 0; },
 };
}

/* ------------------------- procedural layers ------------------------- */
function buildLayers(biome: Biome, pal: Palette, W: number, H: number): HTMLCanvasElement[] {
 const seed = biome === 'moss' ? 11 : biome === 'falls' ? 23 : biome === 'sunbloom' ? 41 : biome === 'starwell' ? 53 : biome.length * 7 + biome.charCodeAt(0);
 const rnd = mulberry(seed);
 const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
 const out: HTMLCanvasElement[] = [];
 // far
 {
  const c = mk(), g = c.getContext('2d')!;
  g.fillStyle = pal.far;
  if (paintNew(biome, 0, g, pal, W, H, rnd)) { /* new-world art */ }
  else if (biome === 'keep') {
   g.beginPath(); g.moveTo(0, H);
   for (let x = 0; x <= W; x += 40) g.lineTo(x, H * .62 + Math.sin(x * .01) * 30 + Math.sin(x * .031) * 14);
   g.lineTo(W, H); g.fill();
   for (const tx of [180, 620, 1100, 1420]) { const tw = 60 + rnd() * 50, th = 260 + rnd() * 160; g.fillRect(tx, H - th - 120, tw, th + 120); g.beginPath(); g.moveTo(tx - 10, H - th - 120); g.lineTo(tx + tw / 2, H - th - 220 - rnd() * 60); g.lineTo(tx + tw + 10, H - th - 120); g.fill();
    g.fillStyle = '#ffd28a'; for (let k = 0; k < 4; k++) if (rnd() > .3) g.fillRect(tx + tw * (.3 + rnd() * .4), H - th - 80 + k * 50, 6, 10); g.fillStyle = pal.far; }
  } else if (biome === 'sunbloom') {
   // Ghibli floating sky islands + trailing roots & mist waterfalls + distant ridge
   g.beginPath(); g.moveTo(0, H);
   for (let x = 0; x <= W; x += 48) g.lineTo(x, H * .72 + Math.sin(x * .009) * 28 + Math.cos(x * .023) * 14);
   g.lineTo(W, H); g.closePath(); g.fill();
   for (const ix of [170, 560, 980, 1360]) {
    const iy = H * (.2 + rnd() * .24), iw = 130 + rnd() * 90, ih = 56 + rnd() * 34;
    g.fillStyle = pal.far;
    g.beginPath(); g.moveTo(ix - iw * .55, iy); g.quadraticCurveTo(ix, iy - 22, ix + iw * .55, iy); g.lineTo(ix + iw * .28, iy + ih); g.quadraticCurveTo(ix, iy + ih * 1.38, ix - iw * .24, iy + ih); g.closePath(); g.fill();
    // Sunlit crown rim
    g.fillStyle = 'rgba(255,244,186,.35)'; g.beginPath(); g.ellipse(ix, iy - 4, iw * .48, 10, 0, Math.PI, 0); g.fill();
    // Hanging mist ribbon + trailing island root
    g.strokeStyle = 'rgba(220,255,245,.26)'; g.lineWidth = 4; g.beginPath(); g.moveTo(ix + iw * .12, iy + 6); g.quadraticCurveTo(ix + iw * .18, iy + ih + 90, ix + iw * .1, iy + ih + 170); g.stroke();
    g.strokeStyle = pal.far; g.lineWidth = 3; g.beginPath(); g.moveTo(ix - iw * .1, iy + ih); g.quadraticCurveTo(ix - iw * .16, iy + ih + 50, ix - iw * .05, iy + ih + 95); g.stroke();
   }
  } else if (biome === 'starwell') {
   // Sunken crystal sanctuary spires with luminous rune veins
   g.beginPath(); g.moveTo(0, H);
   const peaks = 8;
   for (let i = 0; i <= peaks; i++) {
    const x = i / peaks * W, top = H * (.16 + rnd() * .34);
    g.lineTo(x - 36, H * .72); g.lineTo(x - 14, top + 28); g.lineTo(x, top); g.lineTo(x + 16, top + 34); g.lineTo(x + 40, H * .72);
   }
   g.lineTo(W, H); g.closePath(); g.fill();
   g.strokeStyle = 'rgba(116,247,255,.28)'; g.lineWidth = 2;
   for (let i = 0; i < 6; i++) {
    const sx = 120 + i * 260 + rnd() * 50, sy = H * (.32 + rnd() * .2);
    g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx - 8, sy + 70); g.lineTo(sx + 6, sy + 135); g.stroke();
   }
  } else {
   g.beginPath(); g.moveTo(0, H);
   const peaks = biome === 'falls' ? 9 : 6;
   for (let i = 0; i <= peaks; i++) {
    const x = i / peaks * W, top = biome === 'falls' ? H * (.18 + rnd() * .3) : H * (.35 + rnd() * .2);
    if (biome === 'falls') { g.lineTo(x - 40, H * .7); g.lineTo(x - 22, top + 30); g.lineTo(x - 8, top); g.lineTo(x + 10, top + 24); g.lineTo(x + 30, H * .7); }
    else g.quadraticCurveTo(x - W / peaks / 2, top, x, H * (.5 + rnd() * .15));
   }
   g.lineTo(W, H); g.closePath(); g.fill();
   // Soft Ori atmospheric horizon sheen
   g.strokeStyle = 'rgba(255,255,255,.09)'; g.lineWidth = 2; g.stroke();
  }
  out.push(c);
 }
 // mid
 {
  const c = mk(), g = c.getContext('2d')!;
  g.fillStyle = pal.mid;
  if (paintNew(biome, 1, g, pal, W, H, rnd)) { /* new-world art */ }
  else if (biome === 'moss') {
   for (let i = 0; i < 9; i++) {
    const x = i / 9 * W + rnd() * 80, w = 40 + rnd() * 40;
    g.beginPath(); g.moveTo(x - w * .7, H); g.quadraticCurveTo(x - w * .4, H * .5, x - w * .25, 0); g.lineTo(x + w * .25, 0); g.quadraticCurveTo(x + w * .4, H * .5, x + w * .7, H); g.fill();
    // branches + canopy blobs
    for (let k = 0; k < 4; k++) { const by = H * (.1 + k * .14), d = k % 2 ? 1 : -1; g.beginPath(); g.moveTo(x, by + 20); g.quadraticCurveTo(x + d * 60, by, x + d * 110, by - 20); g.lineTo(x + d * 110, by - 10); g.quadraticCurveTo(x + d * 50, by + 14, x, by + 34); g.fill(); }
    g.globalAlpha = .9; for (let k = 0; k < 6; k++) { g.beginPath(); g.arc(x + (rnd() - .5) * 220, rnd() * H * .3, 50 + rnd() * 60, 0, Math.PI * 2); g.fill(); } g.globalAlpha = 1;
    // hanging glow vines
    g.strokeStyle = 'rgba(143,247,208,.35)'; g.lineWidth = 2; for (let k = 0; k < 3; k++) { const vx = x + (rnd() - .5) * 140; g.beginPath(); g.moveTo(vx, H * .15); g.quadraticCurveTo(vx + 10, H * .35, vx - 4, H * (.4 + rnd() * .2)); g.stroke(); }
   }
   g.fillRect(0, H * .86, W, H * .14);
  } else if (biome === 'falls') {
   for (let i = 0; i < 7; i++) { const x = i / 7 * W + rnd() * 100, w = 50 + rnd() * 70, top = H * (.2 + rnd() * .35); g.beginPath(); g.moveTo(x - w, H); g.lineTo(x - w * .5, top + 40); g.lineTo(x - w * .2, top); g.lineTo(x + w * .3, top + 20); g.lineTo(x + w * .6, top + 70); g.lineTo(x + w, H); g.fill();
    g.fillStyle = '#5fbf98'; g.beginPath(); g.ellipse(x, top + 6, w * .5, 12, 0, Math.PI, 0); g.fill(); g.fillStyle = pal.mid; }
   g.strokeStyle = 'rgba(190,255,245,.18)'; g.lineWidth = 5;
   for (const fx of [280, 860, 1290]) { g.beginPath(); g.moveTo(fx, H * .34); g.lineTo(fx - 6, H * .82); g.stroke(); }
   g.fillRect(0, H * .8, W, H * .2);
  } else if (biome === 'sunbloom') {
   // Spirit canopy trees + golden blossom boughs + warm torii shrine silhouette
   for (let i = 0; i < 8; i++) {
    const x = i / 8 * W + rnd() * 70, w = 34 + rnd() * 34;
    g.fillStyle = pal.mid;
    g.beginPath(); g.moveTo(x - w * .85, H); g.quadraticCurveTo(x - w * .35, H * .52, x - w * .2, 0); g.lineTo(x + w * .2, 0); g.quadraticCurveTo(x + w * .35, H * .52, x + w * .85, H); g.fill();
    // sweeping sunlit boughs
    for (let k = 0; k < 3; k++) {
     const by = H * (.12 + k * .16), d = k % 2 ? 1 : -1;
     g.beginPath(); g.moveTo(x, by + 16); g.quadraticCurveTo(x + d * 68, by - 10, x + d * 124, by - 26); g.lineTo(x + d * 124, by - 14); g.quadraticCurveTo(x + d * 56, by + 10, x, by + 30); g.fill();
    }
    // golden-blossom foliage clusters
    g.fillStyle = 'rgba(255,222,135,.46)';
    for (let k = 0; k < 5; k++) { g.beginPath(); g.arc(x + (rnd() - .5) * 200, H * (.06 + rnd() * .26), 28 + rnd() * 36, 0, Math.PI * 2); g.fill(); }
   }
   // Ghibli shrine arch on hillside
   const sx = W * .48;
   g.fillStyle = pal.mid;
   g.fillRect(sx - 56, H * .54, 14, H * .34); g.fillRect(sx + 42, H * .54, 14, H * .34);
   g.beginPath(); g.moveTo(sx - 78, H * .54); g.quadraticCurveTo(sx, H * .5, sx + 78, H * .54); g.lineTo(sx + 70, H * .565); g.quadraticCurveTo(sx, H * .53, sx - 70, H * .565); g.closePath(); g.fill();
   g.fillRect(sx - 58, H * .59, 116, 8);
   g.fillStyle = 'rgba(255,232,140,.45)';
   g.beginPath(); g.arc(sx - 30, H * .63, 4.5, 0, Math.PI * 2); g.arc(sx + 30, H * .63, 4.5, 0, Math.PI * 2); g.fill();
   g.fillStyle = pal.mid;
   g.fillRect(0, H * .85, W, H * .15);
  } else if (biome === 'starwell') {
   // Gothic star-cathedral arches + faceted crystal monoliths + hanging luminescent teardrops
   for (let i = 0; i < 6; i++) {
    const x = i / 6 * W + 34;
    g.fillStyle = pal.mid;
    g.fillRect(x, H * .26, 28, H * .74); g.fillRect(x + 158, H * .26, 28, H * .74);
    g.beginPath(); g.moveTo(x, H * .28); g.quadraticCurveTo(x + 93, H * .03, x + 186, H * .28); g.lineTo(x + 168, H * .28); g.quadraticCurveTo(x + 93, H * .11, x + 28, H * .28); g.fill();
    // Hanging glow teardrop lantern
    g.strokeStyle = 'rgba(130,245,255,.28)'; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(x + 93, H * .16); g.lineTo(x + 93, H * .44); g.stroke();
    g.fillStyle = 'rgba(130,245,255,.42)';
    g.beginPath(); g.moveTo(x + 93, H * .42); g.lineTo(x + 99, H * .47); g.lineTo(x + 93, H * .52); g.lineTo(x + 87, H * .47); g.closePath(); g.fill();
   }
   g.fillStyle = pal.mid; g.fillRect(0, H * .83, W, H * .17);
  } else {
   for (let i = 0; i < 6; i++) { const x = i / 6 * W + 40; g.fillRect(x, H * .3, 36, H * .7); g.fillRect(x + 160, H * .3, 36, H * .7); g.beginPath(); g.moveTo(x, H * .32); g.quadraticCurveTo(x + 98, H * .05, x + 196, H * .32); g.lineTo(x + 176, H * .32); g.quadraticCurveTo(x + 98, H * .14, x + 36, H * .32); g.fill(); }
   g.fillRect(0, H * .82, W, H * .18);
   g.fillStyle = 'rgba(255,180,110,.25)'; for (let i = 0; i < 6; i++) { g.beginPath(); g.arc(i / 6 * W + 138, H * .55, 4, 0, Math.PI * 2); g.fill(); }
  }
  out.push(c);
 }
 // near
 {
  const c = mk(), g = c.getContext('2d')!;
  g.fillStyle = pal.near;
  g.beginPath(); g.moveTo(0, H);
  for (let x = 0; x <= W; x += 20) g.lineTo(x, H * .8 + Math.sin(x * .013) * 22 + Math.sin(x * .041) * 10);
  g.lineTo(W, H); g.fill();
  if (paintNew(biome, 2, g, pal, W, H, rnd)) { /* new-world art */ }
  else if (biome === 'keep') {
   for (let i = 0; i < 10; i++) { const x = rnd() * W; g.fillRect(x, H * .7, 10, H * .3); g.beginPath(); g.moveTo(x - 6, H * .7); g.lineTo(x + 5, H * .64); g.lineTo(x + 16, H * .7); g.fill(); }
  } else if (biome === 'starwell') {
   for (let i = 0; i < 12; i++) {
    const x = rnd() * W, h = 56 + rnd() * 110;
    g.fillStyle = pal.near;
    g.beginPath(); g.moveTo(x - 10, H); g.lineTo(x - 4, H - h); g.lineTo(x + 6, H - h - 12); g.lineTo(x + 12, H); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(130,245,255,.32)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x + 2, H - h + 6); g.lineTo(x + 2, H - h * .3); g.stroke();
   }
  } else {
   for (let i = 0; i < 14; i++) {
    const x = rnd() * W, h = 60 + rnd() * 120;
    g.fillStyle = pal.near;
    g.beginPath(); g.moveTo(x - 8, H); g.quadraticCurveTo(x - 30, H - h * .6, x - 4, H - h); g.quadraticCurveTo(x + 20, H - h * .5, x + 8, H); g.fill();
    if (biome === 'sunbloom' && i % 2 === 0) {
     g.fillStyle = 'rgba(255,214,132,.6)'; g.beginPath(); g.arc(x - 4, H - h + 4, 4, 0, Math.PI * 2); g.fill();
    }
   }
  }
  out.push(c);
 }
 return out;
}

/** Backdrop art for the second-world biomes. layer 0 far, 1 mid, 2 near. Returns false for biomes it doesn't paint. */
function paintNew(biome: Biome, layer: number, g: CanvasRenderingContext2D, pal: Palette, W: number, H: number, rnd: () => number): boolean {
 const hills = (base: number, amp: number, step = 40) => { g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= W; x += step) g.lineTo(x, H * base + Math.sin(x * .008 + layer) * amp + Math.sin(x * .027) * amp * .4); g.lineTo(W, H); g.closePath(); g.fill(); };
 if (biome === 'lagoon') {
  if (layer === 0) {
   // sea stacks and a far lighthouse isle
   hills(.74, 10, 60);
   for (const x of [160, 520, 880, 1260]) { const w = 40 + rnd() * 50, h = 120 + rnd() * 140; g.beginPath(); g.moveTo(x - w, H * .74); g.quadraticCurveTo(x - w * .7, H * .74 - h, x, H * .74 - h - 10); g.quadraticCurveTo(x + w * .7, H * .74 - h, x + w, H * .74); g.fill(); g.fillStyle = 'rgba(120,200,150,.4)'; g.beginPath(); g.ellipse(x, H * .74 - h - 8, w * .6, 10, 0, Math.PI, 0); g.fill(); g.fillStyle = pal.far; }
   g.fillRect(W * .64, H * .44, 12, H * .3); g.fillStyle = 'rgba(255,240,180,.8)'; g.beginPath(); g.arc(W * .64 + 6, H * .44, 7, 0, Math.PI * 2); g.fill();
  } else if (layer === 1) {
   // palms on dunes
   hills(.8, 18);
   for (let i = 0; i < 7; i++) { const x = i / 7 * W + rnd() * 90, h = H * (.3 + rnd() * .2), lean = (rnd() - .5) * 80; g.strokeStyle = pal.mid; g.lineWidth = 9; g.beginPath(); g.moveTo(x, H * .82); g.quadraticCurveTo(x + lean * .3, H * .82 - h * .6, x + lean, H * .82 - h); g.stroke();
    for (let k = 0; k < 6; k++) { const a = -Math.PI + k * .6 + .1; g.beginPath(); g.moveTo(x + lean, H * .82 - h); g.quadraticCurveTo(x + lean + Math.cos(a) * 60, H * .82 - h + Math.sin(a) * 40 - 10, x + lean + Math.cos(a) * 100, H * .82 - h + 30 + Math.sin(a) * 20); g.quadraticCurveTo(x + lean + Math.cos(a) * 50, H * .82 - h + 6, x + lean, H * .82 - h + 4); g.fill(); } }
  } else {
   for (let i = 0; i < 10; i++) { const x = rnd() * W, h = 40 + rnd() * 70; g.beginPath(); g.ellipse(x, H, 30 + rnd() * 30, h, 0, Math.PI, 0); g.fill(); }
   g.fillStyle = 'rgba(255,160,190,.55)'; for (let i = 0; i < 12; i++) { g.beginPath(); g.arc(rnd() * W, H * (.82 + rnd() * .1), 3 + rnd() * 3, 0, Math.PI * 2); g.fill(); }
  }
  return true;
 }
 if (biome === 'frost') {
  if (layer === 0) {
   // jagged snowy peaks with bright caps
   const tops = Array.from({ length: 9 }, () => H * (.2 + rnd() * .25));
   g.beginPath(); g.moveTo(0, H); for (let i = 0; i <= 8; i++) { const x = i / 8 * W, top = tops[i]; g.lineTo(x - 50, H * .72); g.lineTo(x, top); g.lineTo(x + 50, H * .72); } g.lineTo(W, H); g.closePath(); g.fill();
   g.fillStyle = 'rgba(240,248,255,.55)'; for (let i = 0; i <= 8; i++) { const x = i / 8 * W, top = tops[i]; g.beginPath(); g.moveTo(x - 20, top + (H * .72 - top) * .4); g.lineTo(x, top); g.lineTo(x + 20, top + (H * .72 - top) * .4); g.lineTo(x + 6, top + (H * .72 - top) * .3); g.lineTo(x - 6, top + (H * .72 - top) * .36); g.closePath(); g.fill(); }
  } else if (layer === 1) {
   // tall pines dusted with snow
   hills(.84, 12);
   for (let i = 0; i < 14; i++) { const x = i / 14 * W + rnd() * 60, h = H * (.3 + rnd() * .25), base = H * .86; g.fillStyle = pal.mid; for (let k = 0; k < 4; k++) { const ty = base - h + k * h * .22, w = 18 + k * 12; g.beginPath(); g.moveTo(x, ty); g.lineTo(x + w, ty + h * .3); g.lineTo(x - w, ty + h * .3); g.closePath(); g.fill(); g.fillStyle = 'rgba(240,248,255,.5)'; g.beginPath(); g.moveTo(x, ty); g.lineTo(x + w * .5, ty + h * .14); g.lineTo(x - w * .5, ty + h * .14); g.closePath(); g.fill(); g.fillStyle = pal.mid; } }
  } else {
   g.fillStyle = 'rgba(235,245,255,.55)'; g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= W; x += 20) g.lineTo(x, H * .83 + Math.sin(x * .013) * 18); g.lineTo(W, H); g.fill();
   g.fillStyle = pal.near; for (let i = 0; i < 9; i++) { const x = rnd() * W, h = 60 + rnd() * 90; g.beginPath(); g.moveTo(x - 16, H); g.lineTo(x, H - h); g.lineTo(x + 16, H); g.fill(); }
  }
  return true;
 }
 if (biome === 'orchard') {
  if (layer === 0) {
   // rolling patchwork hills and a windmill
   hills(.62, 30, 30);
   g.fillStyle = 'rgba(255,230,150,.18)'; for (let i = 0; i < 5; i++) { g.beginPath(); g.ellipse(rnd() * W, H * (.7 + rnd() * .1), 120, 20, 0, 0, Math.PI * 2); g.fill(); }
   g.fillStyle = pal.far; const wx = W * .7; g.beginPath(); g.moveTo(wx - 16, H * .66); g.lineTo(wx - 8, H * .42); g.lineTo(wx + 8, H * .42); g.lineTo(wx + 16, H * .66); g.fill();
   g.strokeStyle = pal.far; g.lineWidth = 6; for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + .4; g.beginPath(); g.moveTo(wx, H * .42); g.lineTo(wx + Math.cos(a) * 60, H * .42 + Math.sin(a) * 60); g.stroke(); }
  } else if (layer === 1) {
   // round fruit trees in rows
   hills(.82, 14);
   for (let i = 0; i < 9; i++) { const x = i / 9 * W + rnd() * 60, r = 40 + rnd() * 26, ty = H * .82 - 40 - r; g.fillStyle = pal.mid; g.fillRect(x - 6, ty + r * .6, 12, H * .82 - ty); g.beginPath(); g.arc(x, ty, r, 0, Math.PI * 2); g.arc(x - r * .6, ty + r * .3, r * .7, 0, Math.PI * 2); g.arc(x + r * .6, ty + r * .3, r * .7, 0, Math.PI * 2); g.fill();
    g.fillStyle = i % 3 ? 'rgba(255,150,90,.6)' : 'rgba(255,200,230,.6)'; for (let k = 0; k < 6; k++) { g.beginPath(); g.arc(x + (rnd() - .5) * r * 1.6, ty + (rnd() - .3) * r, 4, 0, Math.PI * 2); g.fill(); } }
  } else {
   // fence line and hay
   g.fillStyle = pal.near; for (let x = 0; x < W; x += 50) g.fillRect(x, H * .76, 6, H * .1); g.fillRect(0, H * .78, W, 4); g.fillRect(0, H * .82, W, 4);
   g.fillStyle = 'rgba(230,190,100,.5)'; for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(rnd() * W, H * .86, 22, Math.PI, 0); g.fill(); }
  }
  return true;
 }
 if (biome === 'dream') {
  if (layer === 0) {
   // floating pillow islands with dangling lanterns
   hills(.8, 16);
   for (let i = 0; i < 6; i++) { const x = i / 6 * W + rnd() * 80, y = H * (.25 + rnd() * .3), w = 70 + rnd() * 60; g.fillStyle = pal.far; g.beginPath(); g.ellipse(x, y, w, 20, 0, 0, Math.PI * 2); g.fill(); g.beginPath(); g.ellipse(x, y + 10, w * .7, 26, 0, 0, Math.PI); g.fill();
    g.strokeStyle = 'rgba(220,200,255,.35)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x + w * .3, y + 20); g.lineTo(x + w * .3, y + 70); g.stroke(); g.fillStyle = 'rgba(255,220,160,.55)'; g.beginPath(); g.arc(x + w * .3, y + 76, 5, 0, Math.PI * 2); g.fill(); }
  } else if (layer === 1) {
   // giant soft mushrooms
   hills(.84, 10);
   for (let i = 0; i < 7; i++) { const x = i / 7 * W + rnd() * 70, h = H * (.25 + rnd() * .3), r = 50 + rnd() * 40; g.fillStyle = pal.mid; g.fillRect(x - 10, H * .84 - h, 20, h); g.beginPath(); g.ellipse(x, H * .84 - h, r, r * .55, 0, Math.PI, 0); g.fill();
    g.fillStyle = 'rgba(200,180,255,.3)'; for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(x + (rnd() - .5) * r * 1.2, H * .84 - h - rnd() * r * .4, 5, 0, Math.PI * 2); g.fill(); } }
  } else {
   for (let i = 0; i < 12; i++) { const x = rnd() * W, h = 30 + rnd() * 60; g.fillStyle = pal.near; g.fillRect(x - 3, H - h, 6, h); g.beginPath(); g.ellipse(x, H - h, 18, 10, 0, Math.PI, 0); g.fill(); g.fillStyle = 'rgba(160,240,220,.45)'; g.beginPath(); g.arc(x, H - h - 4, 3, 0, Math.PI * 2); g.fill(); }
  }
  return true;
 }
 if (biome === 'ember') {
  if (layer === 0) {
   // volcano cone with a glowing crown
   hills(.78, 14);
   const vx = W * .6; g.beginPath(); g.moveTo(vx - 360, H * .8); g.lineTo(vx - 70, H * .3); g.lineTo(vx + 70, H * .3); g.lineTo(vx + 360, H * .8); g.fill();
   const vg = g.createLinearGradient(0, H * .3, 0, H * .6); vg.addColorStop(0, 'rgba(255,120,40,.7)'); vg.addColorStop(1, 'rgba(255,60,20,0)'); g.fillStyle = vg;
   g.beginPath(); g.moveTo(vx - 70, H * .3); g.lineTo(vx + 70, H * .3); g.lineTo(vx + 40, H * .6); g.lineTo(vx - 30, H * .6); g.fill();
   g.strokeStyle = 'rgba(255,110,40,.4)'; g.lineWidth = 3; for (const d of [-30, 10, 40]) { g.beginPath(); g.moveTo(vx + d, H * .31); g.quadraticCurveTo(vx + d * 2, H * .5, vx + d * 3 + 20, H * .78); g.stroke(); }
  } else if (layer === 1) {
   // basalt columns
   for (let i = 0; i < 16; i++) { const x = i / 16 * W + rnd() * 30, w = 30 + rnd() * 30, top = H * (.4 + rnd() * .3); g.fillStyle = pal.mid; g.fillRect(x, top, w, H - top); g.fillStyle = 'rgba(255,140,60,.14)'; g.fillRect(x, top, w, 4); }
  } else {
   for (let i = 0; i < 14; i++) { const x = rnd() * W, h = 50 + rnd() * 90; g.fillStyle = pal.near; g.beginPath(); g.moveTo(x - 14, H); g.lineTo(x - 2, H - h); g.lineTo(x + 14, H); g.fill(); }
   g.fillStyle = 'rgba(255,110,40,.4)'; for (let i = 0; i < 6; i++) g.fillRect(rnd() * W, H * (.9 + rnd() * .05), 30 + rnd() * 40, 2);
  }
  return true;
 }
 if (biome === 'cloud') {
  if (layer === 0) {
   // towering cumulus castles
   for (let i = 0; i < 7; i++) { const x = i / 7 * W + rnd() * 60, top = H * (.2 + rnd() * .3); g.fillStyle = pal.far; for (let k = 0; k < 6; k++) { g.beginPath(); g.arc(x + (rnd() - .5) * 140, top + k * 50 + rnd() * 20, 50 + rnd() * 40, 0, Math.PI * 2); g.fill(); } }
   g.fillRect(0, H * .7, W, H * .3);
  } else if (layer === 1) {
   // sky-ships and floating bell-less towers
   hills(.82, 20, 30);
   for (let i = 0; i < 4; i++) { const x = i / 4 * W + 80 + rnd() * 100, y = H * (.3 + rnd() * .2); g.fillStyle = pal.mid; g.beginPath(); g.moveTo(x - 50, y); g.quadraticCurveTo(x, y + 30, x + 50, y); g.closePath(); g.fill(); g.fillRect(x - 2, y - 50, 4, 50); g.beginPath(); g.moveTo(x + 2, y - 48); g.quadraticCurveTo(x + 36, y - 30, x + 2, y - 8); g.fill(); g.beginPath(); g.ellipse(x, y - 64, 30, 16, 0, 0, Math.PI * 2); g.fill(); }
  } else {
   for (let i = 0; i < 14; i++) { g.beginPath(); g.arc(rnd() * W, H * (.86 + rnd() * .1), 30 + rnd() * 40, 0, Math.PI * 2); g.fill(); }
  }
  return true;
 }
 if (biome === 'heart') {
  if (layer === 0) {
   // the Heartwood: a giant ancient tree silhouette, its hollow glowing
   hills(.82, 10);
   const tx = W * .5; g.beginPath(); g.moveTo(tx - 160, H * .82); g.quadraticCurveTo(tx - 70, H * .5, tx - 60, H * .2); g.lineTo(tx + 60, H * .2); g.quadraticCurveTo(tx + 70, H * .5, tx + 160, H * .82); g.fill();
   for (let k = 0; k < 7; k++) { g.beginPath(); g.arc(tx + (k - 3) * 90, H * (.12 + Math.abs(k - 3) * .03), 90 - Math.abs(k - 3) * 10, 0, Math.PI * 2); g.fill(); }
   const hg = g.createRadialGradient(tx, H * .55, 0, tx, H * .55, 60); hg.addColorStop(0, 'rgba(255,210,130,.7)'); hg.addColorStop(1, 'rgba(255,160,90,0)'); g.fillStyle = hg; g.beginPath(); g.ellipse(tx, H * .55, 34, 52, 0, 0, Math.PI * 2); g.fill();
  } else if (layer === 1) {
   // ruined arches with lantern glints
   for (let i = 0; i < 5; i++) { const x = i / 5 * W + 50; g.fillStyle = pal.mid; g.fillRect(x, H * .36, 30, H * .64); g.fillRect(x + 150, H * .36, 30, H * .64); g.beginPath(); g.moveTo(x, H * .38); g.quadraticCurveTo(x + 90, H * .14, x + 180, H * .38); g.lineTo(x + 150, H * .38); g.quadraticCurveTo(x + 90, H * .24, x + 30, H * .38); g.fill(); g.fillStyle = 'rgba(255,200,120,.35)'; g.beginPath(); g.arc(x + 90, H * .42, 5, 0, Math.PI * 2); g.fill(); }
   g.fillStyle = pal.mid; g.fillRect(0, H * .84, W, H * .16);
  } else {
   for (let i = 0; i < 10; i++) { const x = rnd() * W; g.fillRect(x, H * .72, 12, H * .28); g.beginPath(); g.moveTo(x - 6, H * .72); g.lineTo(x + 6, H * .66); g.lineTo(x + 18, H * .72); g.fill(); }
  }
  return true;
 }
 return false;
}

function buildForeground(biome: Biome, pal: Palette) {
 const c = document.createElement('canvas'); c.width = 600; c.height = 500;
 const g = c.getContext('2d')!, rnd = mulberry(99);
 g.fillStyle = biome === 'falls' ? 'rgba(20,50,60,.85)' : biome === 'sunbloom' ? 'rgba(16,44,46,.82)' : biome === 'starwell' ? 'rgba(10,12,32,.9)' : biome === 'lagoon' ? 'rgba(10,44,52,.84)' : biome === 'frost' ? 'rgba(16,22,48,.88)' : biome === 'orchard' ? 'rgba(20,40,26,.84)' : biome === 'dream' ? 'rgba(8,8,28,.9)' : biome === 'ember' ? 'rgba(14,4,6,.92)' : biome === 'cloud' ? 'rgba(150,175,225,.55)' : 'rgba(6,4,12,.92)';
 if (biome === 'lagoon') {
  // palm fronds overhead + a leaning trunk
  g.lineWidth = 10; g.strokeStyle = g.fillStyle as string; g.beginPath(); g.moveTo(40, 500); g.quadraticCurveTo(70, 250, 150, 60); g.stroke();
  for (let i = 0; i < 6; i++) { const a = -2.6 + i * .55; g.beginPath(); g.moveTo(150, 60); g.quadraticCurveTo(150 + Math.cos(a) * 90, 60 + Math.sin(a) * 60 - 20, 150 + Math.cos(a) * 170, 60 + Math.sin(a) * 40 + 60); g.quadraticCurveTo(150 + Math.cos(a) * 80, 60 + Math.sin(a) * 30 + 10, 150, 66); g.fill(); }
  g.beginPath(); g.ellipse(90, 500, 140, 40, 0, Math.PI, 0); g.fill();
 } else if (biome === 'frost') {
  // a snow-heavy pine bough and icicles
  for (let k = 0; k < 4; k++) { const y = 20 + k * 40; g.beginPath(); g.moveTo(0, y); g.lineTo(240 - k * 40, y + 30); g.lineTo(0, y + 46); g.fill(); g.fillStyle = 'rgba(240,248,255,.7)'; g.beginPath(); g.ellipse(110 - k * 20, y + 18, 90 - k * 14, 7, .12, 0, Math.PI * 2); g.fill(); g.fillStyle = 'rgba(16,22,48,.88)'; }
  for (let i = 0; i < 6; i++) { const x = 30 + rnd() * 170, h = 120 + rnd() * 170; g.beginPath(); g.moveTo(x - 20, 500); g.lineTo(x, 500 - h); g.lineTo(x + 20, 500); g.fill(); }
 } else if (biome === 'orchard') {
  // fruit-heavy branch with blossoms
  g.lineWidth = 9; g.strokeStyle = g.fillStyle as string; g.beginPath(); g.moveTo(0, 40); g.quadraticCurveTo(140, 60, 260, 20); g.stroke();
  for (let i = 0; i < 9; i++) { g.beginPath(); g.arc(20 + i * 28, 40 + Math.sin(i) * 14, 22, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = 'rgba(255,150,90,.7)'; for (const [x, y] of [[60, 74], [150, 70], [210, 52]]) { g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = 'rgba(255,200,220,.6)'; for (let i = 0; i < 8; i++) { g.beginPath(); g.arc(20 + rnd() * 240, 20 + rnd() * 50, 4, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = 'rgba(20,40,26,.84)'; for (let i = 0; i < 6; i++) { const x = 20 + rnd() * 160, h = 120 + rnd() * 180; g.beginPath(); g.moveTo(x - 12, 500); g.quadraticCurveTo(x - 40, 500 - h * .6, x - 6, 500 - h); g.quadraticCurveTo(x + 30, 500 - h * .5, x + 12, 500); g.fill(); }
 } else if (biome === 'dream') {
  // hanging moon-mobile and soft mushroom caps
  g.strokeStyle = 'rgba(200,180,255,.5)'; g.lineWidth = 2; for (const [x, l] of [[60, 120], [140, 80], [210, 150]]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, l); g.stroke(); g.fillStyle = 'rgba(230,210,255,.55)'; g.beginPath(); g.arc(x, l + 10, 10, .6, Math.PI * 2 - .6); g.fill(); }
  g.fillStyle = 'rgba(8,8,28,.9)'; for (let i = 0; i < 4; i++) { const x = 30 + i * 50 + rnd() * 20, h = 140 + rnd() * 160; g.fillRect(x - 6, 500 - h, 12, h); g.beginPath(); g.ellipse(x, 500 - h, 40, 22, 0, Math.PI, 0); g.fill(); }
 } else if (biome === 'ember') {
  // jagged obsidian teeth
  g.beginPath(); g.moveTo(0, 0); g.lineTo(150, 0); g.lineTo(110, 60); g.lineTo(80, 30); g.lineTo(40, 110); g.lineTo(0, 80); g.fill();
  for (let i = 0; i < 6; i++) { const x = 20 + rnd() * 180, h = 140 + rnd() * 200; g.beginPath(); g.moveTo(x - 22, 500); g.lineTo(x - 4, 500 - h); g.lineTo(x + 6, 500 - h + 30); g.lineTo(x + 22, 500); g.fill(); }
  g.strokeStyle = 'rgba(255,120,40,.5)'; g.lineWidth = 2; g.beginPath(); g.moveTo(60, 500); g.lineTo(70, 380); g.lineTo(62, 300); g.stroke();
 } else if (biome === 'cloud') {
  // soft near cloud puffs drifting past the lens
  for (let i = 0; i < 6; i++) { g.beginPath(); g.arc(40 + i * 40 + rnd() * 20, 470 - rnd() * 40, 50 + rnd() * 30, 0, Math.PI * 2); g.fill(); }
 } else if (biome === 'heart') {
  // a broken pillar and a hanging lantern chain
  g.fillRect(30, 140, 50, 360); g.beginPath(); g.moveTo(24, 140); g.lineTo(56, 100); g.lineTo(70, 124); g.lineTo(86, 140); g.fill();
  g.strokeStyle = 'rgba(6,4,12,.9)'; g.lineWidth = 3; g.beginPath(); g.moveTo(200, 0); g.lineTo(200, 140); g.stroke();
  g.fillStyle = 'rgba(255,200,120,.5)'; g.beginPath(); g.arc(200, 150, 9, 0, Math.PI * 2); g.fill();
 } else if (biome === 'keep') {
  g.fillRect(40, 0, 46, 500); g.fillRect(20, 0, 86, 30); g.beginPath(); g.moveTo(86, 30); g.quadraticCurveTo(220, 40, 300, 0); g.lineTo(86, 0); g.fill();
  g.strokeStyle = 'rgba(6,4,12,.9)'; g.lineWidth = 3; g.beginPath(); g.moveTo(180, 0); g.lineTo(180, 120); g.stroke(); g.beginPath(); g.arc(180, 130, 10, 0, Math.PI * 2); g.stroke();
 } else if (biome === 'sunbloom') {
  // Framing sunlit overhead canopy bough + foreground blossom reeds
  g.beginPath(); g.moveTo(0, 0); g.lineTo(260, 0); g.quadraticCurveTo(160, 74, 40, 118); g.quadraticCurveTo(18, 70, 0, 140); g.closePath(); g.fill();
  for (let i = 0; i < 6; i++) {
   const x = 24 + rnd() * 170, h = 150 + rnd() * 200;
   g.beginPath(); g.moveTo(x - 12, 500); g.quadraticCurveTo(x - 46, 500 - h * .6, x - 8 + rnd() * 18, 500 - h); g.quadraticCurveTo(x + 36, 500 - h * .5, x + 12, 500); g.fill();
  }
  g.beginPath(); g.ellipse(96, 500, 136, 54, 0, Math.PI, 0); g.fill();
  g.fillStyle = 'rgba(255,220,136,.32)'; g.beginPath(); g.arc(118, 42, 5, 0, Math.PI * 2); g.arc(74, 68, 4, 0, Math.PI * 2); g.fill();
 } else if (biome === 'starwell') {
  // Crystal frame overhang + hanging teardrop + sharp rune reeds with aqua rim
  g.beginPath(); g.moveTo(0, 0); g.lineTo(180, 0); g.lineTo(132, 86); g.lineTo(94, 44); g.lineTo(52, 128); g.lineTo(0, 90); g.closePath(); g.fill();
  g.strokeStyle = 'rgba(116,247,255,.32)'; g.lineWidth = 2; g.beginPath(); g.moveTo(156, 0); g.lineTo(156, 108); g.stroke();
  g.fillStyle = 'rgba(116,247,255,.45)'; g.beginPath(); g.moveTo(156, 106); g.lineTo(164, 122); g.lineTo(156, 138); g.lineTo(148, 122); g.closePath(); g.fill();
  g.fillStyle = 'rgba(10,12,32,.9)';
  for (let i = 0; i < 6; i++) { const x = 26 + rnd() * 150, h = 150 + rnd() * 190; g.beginPath(); g.moveTo(x - 12, 500); g.lineTo(x - 4, 500 - h); g.lineTo(x + 12, 500); g.closePath(); g.fill(); }
 } else {
  for (let i = 0; i < 7; i++) { const x = 20 + rnd() * 160, h = 180 + rnd() * 220; g.beginPath(); g.moveTo(x - 14, 500); g.quadraticCurveTo(x - 50, 500 - h * .6, x - 10 + rnd() * 20, 500 - h); g.quadraticCurveTo(x + 40, 500 - h * .5, x + 14, 500); g.fill(); }
  g.beginPath(); g.ellipse(100, 500, 140, 60, 0, Math.PI, 0); g.fill();
 }
 return c;
}
