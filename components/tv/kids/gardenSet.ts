// Gouache sets and counting objects for the pilot segment. Stage space is 1920 × 1080.
import { canvas, ellipse, gouache, roundRect, vGrad, vinyl, type Ctx } from './paintKit';
import { makeRng } from '../../../services/yearCurriculum/rng';
import type { ColorName, Item, Scene } from '../../../services/kids/types';

const W = 1920, H = 1080;
const rect = () => { const p = new Path2D(); p.rect(0, 0, W, H); return p; };

interface Palette { sky: string[]; dabs: string[]; hills: [string, string[]][]; ground: string; groundDabs: string[] }
const PALETTES: Record<Scene, Palette> = {
  title: { sky: ['#ffd9a0', '#ff9f8e', '#c86ba8'], dabs: ['#fff0c8', '#ffb199', '#e58ac0'], hills: [['#a877bd', ['#c99ad6', '#8c5fae']], ['#6f5ba8', ['#9a82c8', '#4f4090']]], ground: '#5b9c84', groundDabs: ['#8cc9a0', '#3f7f70', '#b9dc8e'] },
  garden: { sky: ['#8fd0ef', '#bfe6f2', '#ffeccb'], dabs: ['#ffffff', '#a7dcf5', '#ffe6b8'], hills: [['#a9d49a', ['#cbe8ae', '#85bd8b']], ['#7cbb84', ['#a5d595', '#559c76']]], ground: '#67ad6c', groundDabs: ['#9ad07a', '#44895e', '#d2e58a'] },
  butterflies: { sky: ['#b9b6f2', '#f1c5e4', '#ffe3bd'], dabs: ['#ffffff', '#cfc2ff', '#ffd0d6'], hills: [['#a4cfb0', ['#c8e6c0', '#80b89c']], ['#73b095', ['#9ccfab', '#548f80']]], ground: '#62a579', groundDabs: ['#93c98a', '#43836a', '#c9e08c'] },
  drums: { sky: ['#ffb96b', '#ffd793', '#fff0cd'], dabs: ['#fff2c0', '#ffa56b', '#ffe0a0'], hills: [['#e0a46c', ['#f2c389', '#c4875a']], ['#bf7f5e', ['#d9a074', '#9c6150']]], ground: '#b98a55', groundDabs: ['#dcb374', '#95683f', '#e8c98a'] },
  move: { sky: ['#6fc7c4', '#a8e2d0', '#f2f6c8'], dabs: ['#ffffff', '#8ad8d0', '#fff3b0'], hills: [['#8fd09a', ['#b5e6a8', '#6ab686']], ['#5fae80', ['#8acd92', '#418d70']]], ground: '#59a36b', groundDabs: ['#8fcb7c', '#3b805a', '#cbe283'] },
  night: { sky: ['#121a4a', '#2a2a68', '#5a4580'], dabs: ['#2f3a80', '#1c2256', '#4b3a7a'], hills: [['#2c3566', ['#3c4a80', '#222a54']], ['#222c54', ['#32406c', '#181f40']]], ground: '#1e3340', groundDabs: ['#2b4a52', '#142530', '#35505c'] },
  bye: { sky: ['#6d6fc4', '#d58fbd', '#ffc58f'], dabs: ['#ffd6a8', '#a58ee0', '#ff9fae'], hills: [['#9a74ab', ['#bc92c4', '#7b5a94']], ['#665595', ['#8772b4', '#473a7a']]], ground: '#4f8576', groundDabs: ['#78ac8a', '#366660', '#a7c47c'] },
};

function bakeSet(scene: Scene): HTMLCanvasElement {
  const P = PALETTES[scene];
  const [c, ctx] = canvas(W, H);
  const rng = makeRng(`set:${scene}`);
  const sky = ctx.createLinearGradient(0, 0, 0, 760);
  P.sky.forEach((s, i) => sky.addColorStop(i / (P.sky.length - 1), s));
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.globalAlpha = 0.9; gouache(ctx, rect(), { x: 0, y: 0, w: W, h: 700 }, 'rgba(0,0,0,0)', P.dabs, 520, `sky${scene}`, 96); ctx.restore();
  if (scene === 'night') {
    for (let i = 0; i < 150; i++) { ctx.globalAlpha = 0.25 + rng.next() * 0.6; ctx.fillStyle = '#fff6d8'; ctx.fill(ellipse(rng.next() * W, rng.next() * 520, 1 + rng.next() * 2.4, 1 + rng.next() * 2.4)); }
    ctx.globalAlpha = 1;
    const halo = ctx.createRadialGradient(1600, 200, 60, 1600, 200, 260);
    halo.addColorStop(0, 'rgba(255,238,200,0.35)'); halo.addColorStop(1, 'rgba(255,238,200,0)');
    ctx.fillStyle = halo; ctx.fillRect(1300, 0, 620, 520);
    vinyl(ctx, ellipse(1600, 200, 86, 86), { x: 1514, y: 114, w: 172, h: 172 }, ['#fff3cf', '#f0d69a'], { seed: 'moon', shade: 0.2 });
  } else {
  // sun and clouds
  const glow = ctx.createRadialGradient(1580, 190, 20, 1580, 190, 330);
  glow.addColorStop(0, 'rgba(255,250,214,0.95)'); glow.addColorStop(0.28, 'rgba(255,232,160,0.7)'); glow.addColorStop(1, 'rgba(255,220,150,0)');
  ctx.fillStyle = glow; ctx.fillRect(1200, 0, 720, 560);
  for (const [cx, cy, s] of [[360, 170, 1.1], [880, 110, 0.7], [1280, 270, 0.85]]) {
    ctx.save(); ctx.globalAlpha = 0.82; ctx.fillStyle = '#fff8f0';
    for (let i = 0; i < 26; i++) ctx.fill(ellipse(cx + (rng.next() - 0.5) * 230 * s, cy + (rng.next() - 0.5) * 34 * s, (34 + rng.next() * 52) * s, (20 + rng.next() * 24) * s));
    ctx.restore();
  }
  }
  // layered hills
  const baseY = [590, 690];
  P.hills.forEach(([base, dabs], i) => {
    const p = new Path2D(); p.moveTo(0, H); p.lineTo(0, baseY[i]);
    for (let x = 0; x < W; x += 480) p.quadraticCurveTo(x + 240 + (rng.next() - 0.5) * 200, baseY[i] - 150 + rng.next() * 110, x + 480, baseY[i] - 20 + rng.next() * 50);
    p.lineTo(W, H); p.closePath();
    gouache(ctx, p, { x: 0, y: baseY[i] - 170, w: W, h: 420 }, base, dabs, 640, `hill${scene}${i}`, 44);
    // round trees on the ridge
    for (let t = 0; t < (i ? 7 : 11); t++) {
      const x = rng.next() * W, y = baseY[i] - 30 + rng.next() * 26, r = (i ? 46 : 28) * (0.7 + rng.next() * 0.7);
      ctx.fillStyle = '#6b4a4a'; ctx.fillRect(x - r * 0.08, y - r * 0.3, r * 0.16, r * 0.9);
      const crown = ellipse(x, y - r * 0.8, r, r * 1.08);
      gouache(ctx, crown, { x: x - r, y: y - r * 1.9, w: r * 2, h: r * 2.2 }, dabs[1], [dabs[0], base, scene === 'night' ? '#4a5a90' : '#f4e39a'], 46, `tree${i}${t}${scene}`, r * 0.4);
    }
  });
  const ground = new Path2D(); ground.moveTo(0, 780); ground.bezierCurveTo(500, 730, 1300, 820, W, 750); ground.lineTo(W, H); ground.lineTo(0, H); ground.closePath();
  gouache(ctx, ground, { x: 0, y: 730, w: W, h: 350 }, P.ground, P.groundDabs, 900, `ground${scene}`, 36);
  ctx.lineCap = 'round';
  for (let i = 0; i < 420; i++) {
    const x = rng.next() * W, y = 790 + rng.next() * 290, h = 8 + rng.next() * 20;
    ctx.strokeStyle = rng.pick(P.groundDabs); ctx.lineWidth = 2.4; ctx.globalAlpha = 0.75;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 3, y - h * 0.6, x + (rng.next() - 0.5) * 14, y - h); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  return c;
}

const sets = new Map<Scene, HTMLCanvasElement>();
export function drawSet(ctx: Ctx, scene: Scene) {
  let s = sets.get(scene);
  if (!s) sets.set(scene, (s = bakeSet(scene)));
  ctx.drawImage(s, 0, 0);
}

const BLOOMS = [['#ff6b8a', '#d62a64'], ['#ffc24a', '#f2762e'], ['#b58cff', '#7448c8'], ['#ff8f5a', '#e0463c'], ['#6fc8ff', '#3a72d8']];

/** a flower that "paints itself in" as grow goes 0 → 1; ghost = where one is still missing */
export function flower(ctx: Ctx, x: number, y: number, i: number, grow: number, t: number, isNew: boolean) {
  ctx.save(); ctx.translate(x, y);
  if (grow <= 0) {
    ctx.setLineDash([12, 14]); ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath(); ctx.arc(0, -108, 48, 0, Math.PI * 2); ctx.stroke(); ctx.restore(); return;
  }
  const g = Math.min(1, grow), pop = g < 1 ? 1 + Math.sin(g * Math.PI) * 0.22 : 1;
  ctx.strokeStyle = '#2f7a52'; ctx.lineWidth = 11; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(10, -50 * g, 0, -104 * g); ctx.stroke();
  vinyl(ctx, ellipse(22, -34 * g, 24 * g, 11 * g, -0.5), { x: 0, y: -50, w: 48, h: 26 }, ['#8fd070', '#3f9460'], { seed: 'leaf' });
  ctx.translate(0, -108 * g); ctx.rotate(Math.sin(t * 1.3 + i) * 0.07); ctx.scale(g * pop, g * pop);
  const [light, dark] = BLOOMS[i % BLOOMS.length];
  for (let k = 0; k < 6; k++) {
    ctx.save(); ctx.rotate((k / 6) * Math.PI * 2);
    ctx.fillStyle = k % 2 ? light : dark; ctx.fill(ellipse(0, -34, 23, 33));
    ctx.fillStyle = 'rgba(255,255,255,0.3)'; ctx.fill(ellipse(-6, -42, 8, 17, -0.3));
    ctx.restore();
  }
  vinyl(ctx, ellipse(0, 0, 23, 23), { x: -23, y: -23, w: 46, h: 46 }, ['#ffe27a', '#f0a52a'], { seed: 'eye' });
  if (isNew) { ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(0, 0, 66, 0, Math.PI * 2); ctx.stroke(); }
  ctx.restore();
}

export function butterfly(ctx: Ctx, x: number, y: number, i: number, grow: number, t: number, isNew: boolean) {
  ctx.save(); ctx.translate(x, y + Math.sin(t * 1.8 + i * 1.7) * 14);
  if (grow <= 0) {
    ctx.setLineDash([12, 14]); ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath(); ctx.arc(0, 0, 50, 0, Math.PI * 2); ctx.stroke(); ctx.restore(); return;
  }
  const g = Math.min(1, grow); ctx.scale(g, g);
  const flap = 0.62 + Math.abs(Math.sin(t * 5 + i)) * 0.38;
  const [light, dark] = BLOOMS[(i + 2) % BLOOMS.length];
  for (const s of [-1, 1]) {
    ctx.save(); ctx.scale(s * flap, 1);
    vinyl(ctx, ellipse(34, -18, 36, 28, -0.45), { x: -2, y: -46, w: 72, h: 56 }, [light, dark], { seed: 'bw' });
    vinyl(ctx, ellipse(26, 22, 24, 20, 0.5), { x: 2, y: 2, w: 48, h: 40 }, [dark, light], { seed: 'bw2' });
    ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.fill(ellipse(44, -24, 8, 8)); ctx.fill(ellipse(30, 24, 5, 5));
    ctx.restore();
  }
  vinyl(ctx, roundRect(-6, -30, 12, 62, 6), { x: -6, y: -30, w: 12, h: 62 }, ['#4a2f5c', '#2a1838'], { seed: 'bb' });
  if (isNew) { ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(0, 0, 76, 0, Math.PI * 2); ctx.stroke(); }
  ctx.restore();
}

/** a drum beat counter: a painted drum, lit once its beat has been played */
export function drum(ctx: Ctx, x: number, y: number, i: number, grow: number, _t: number, isNew: boolean) {
  ctx.save(); ctx.translate(x, y);
  if (grow <= 0) {
    ctx.setLineDash([12, 14]); ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(120,60,40,0.6)';
    ctx.stroke(roundRect(-48, -84, 96, 84, 18)); ctx.restore(); return;
  }
  const g = Math.min(1, grow), squash = g < 1 ? 1 - Math.sin(g * Math.PI) * 0.18 : 1;
  ctx.scale(2 - squash, squash);
  const [light, dark] = BLOOMS[i % BLOOMS.length];
  vinyl(ctx, roundRect(-48, -78, 96, 78, 18), { x: -48, y: -78, w: 96, h: 78 }, [light, dark], { seed: `drum${i}` });
  ctx.strokeStyle = '#fff3d8'; ctx.lineWidth = 4;
  ctx.beginPath(); for (let k = -48; k <= 48; k += 24) { ctx.lineTo(k, k % 48 ? -14 : -62); } ctx.stroke();
  vinyl(ctx, ellipse(0, -78, 48, 17), { x: -48, y: -95, w: 96, h: 34 }, ['#fffaf0', '#ecd9bc'], { seed: 'skin' });
  if (isNew) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(0, -46, 74, 0, Math.PI * 2); ctx.stroke(); }
  ctx.restore();
}

const HUES: Record<ColorName, [string, string]> = {
  red: ['#ff5a52', '#c81f2c'], blue: ['#4fa8ff', '#1f55c8'], yellow: ['#ffe45a', '#f2ae12'],
  green: ['#6fd36a', '#23874a'], purple: ['#b58cff', '#6a3ac0'], orange: ['#ffab4a', '#e8641c'],
};

function starPath(r: number): Path2D {
  const p = new Path2D();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2, rr = i % 2 ? r * 0.5 : r;
    p.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  p.closePath();
  return p;
}

/** one object centred on (x, y), about 140 px across at size 1 */
export function drawItem(ctx: Ctx, item: Item, x: number, y: number, size: number, t: number, i = 0) {
  const [light, dark] = HUES[item.color ?? 'yellow'];
  const box = { x: -70, y: -70, w: 140, h: 140 };
  ctx.save(); ctx.translate(x, y); ctx.scale(size, size);
  if (drawThing(ctx, item, light, dark)) { /* words, pictures and feelings */ }
  else if (item.kind === 'flower') flower(ctx, 0, 62, i, 1, t, false);
  else if (item.kind === 'butterfly') butterfly(ctx, 0, 0, i, 1, t, false);
  else if (item.kind === 'drum') drum(ctx, 0, 44, i, 1, t, false);
  else if (item.kind === 'balloon') {
    ctx.translate(0, Math.sin(t * 1.4 + i * 2) * 6);
    ctx.strokeStyle = 'rgba(90,60,90,0.7)'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(0, 66); ctx.bezierCurveTo(16, 92, -16, 108, 4, 136); ctx.stroke();
    vinyl(ctx, ellipse(0, -8, 62, 74), { x: -62, y: -82, w: 124, h: 148 }, [light, dark], { seed: 'balloon', light: 0.55 });
    vinyl(ctx, new Path2D('M -9 72 L 0 63 L 9 72 Z'), { x: -9, y: 63, w: 18, h: 9 }, [dark, dark], { seed: 'knot' });
  } else if (item.kind === 'star') vinyl(ctx, starPath(66), box, [light, dark], { seed: 'star', light: 0.5 });
  else if (item.kind === 'circle') vinyl(ctx, ellipse(0, 0, 68, 68), box, [light, dark], { seed: 'circle' });
  else if (item.kind === 'square') vinyl(ctx, roundRect(-62, -62, 124, 124, 6), box, [light, dark], { seed: 'square' });
  else vinyl(ctx, new Path2D('M 0 -70 L 74 58 L -74 58 Z'), box, [light, dark], { seed: 'triangle' });
  ctx.restore();
}

/** the picture-word, feeling and story items; returns false for the kinds drawItem handles itself */
function drawThing(ctx: Ctx, item: Item, light: string, dark: string): boolean {
  const V = (d: string | Path2D, stops: string[], seed: string) => vinyl(ctx, typeof d === 'string' ? new Path2D(d) : d, { x: -70, y: -70, w: 140, h: 140 }, stops, { seed });
  const ink = '#2f1747';
  const stroke = (d: string, color = ink, width = 6) => { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(new Path2D(d)); };
  const dot = (x: number, y: number, r: number, color = ink) => { ctx.fillStyle = color; ctx.fill(ellipse(x, y, r, r)); };
  switch (item.kind) {
    case 'letter':
      V(roundRect(-66, -72, 132, 144, 24), ['#fffaf2', '#f2e4d0'], 'tile');
      ctx.fillStyle = '#5c1a86'; ctx.font = "800 108px Outfit, system-ui, sans-serif"; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(item.letter ?? '', 0, 6); return true;
    case 'face': {
      const m = item.mood ?? 'happy';
      V(ellipse(0, 0, 66, 66), m === 'mad' ? ['#ff9a7a', '#e8503c'] : m === 'sad' ? ['#a9d2ff', '#5a8ad8'] : ['#ffe45a', '#f2ae12'], 'face' + m);
      if (m === 'calm') { stroke('M -34 -12 Q -22 -2 -10 -12'); stroke('M 10 -12 Q 22 -2 34 -12'); } else { dot(-22, -12, 9); dot(22, -12, 9); }
      if (m === 'mad') { stroke('M -38 -36 L -10 -24'); stroke('M 38 -36 L 10 -24'); }
      if (m === 'sad') { stroke('M -36 -26 L -12 -36'); stroke('M 36 -26 L 12 -36'); dot(-30, 6, 6, '#2f6fd0'); }
      stroke(m === 'happy' ? 'M -28 18 Q 0 46 28 18' : m === 'calm' ? 'M -24 22 Q 0 36 24 22' : 'M -26 36 Q 0 12 26 36'); return true;
    }
    case 'moon': V('M 24 -66 C -50 -70 -84 10 -40 50 C -6 80 48 66 64 30 C 20 46 -22 20 -18 -18 C -16 -42 0 -60 24 -66 Z', ['#fff3cf', '#f0c860'], 'moon'); return true;
    case 'sun':
      for (let k = 0; k < 10; k++) { ctx.save(); ctx.rotate((k / 10) * Math.PI * 2); V('M -9 -50 L 0 -74 L 9 -50 Z', ['#ffb12a', '#f27a1a'], 'ray' + k); ctx.restore(); }
      V(ellipse(0, 0, 44, 44), ['#ffe45a', '#ffa51f'], 'sun'); return true;
    case 'mug':
      stroke('M 34 -22 C 76 -26 76 34 34 30', dark, 14);
      V(roundRect(-46, -46, 84, 100, 18), [light, dark], 'mug'); V(ellipse(-4, -46, 42, 12), ['#6a4030', '#3c2218'], 'tea'); return true;
    case 'map':
      V('M -70 -46 L -24 -62 L 22 -46 L 70 -62 L 70 48 L 22 64 L -24 48 L -70 64 Z', ['#fdf0cc', '#e8cf90'], 'map');
      stroke('M -24 -62 L -24 48 M 22 -46 L 22 64', 'rgba(120,80,40,0.4)', 3); ctx.setLineDash([8, 10]); stroke('M -50 30 C -20 -30 10 40 44 -20', '#d6402c', 6); ctx.setLineDash([]); dot(46, -24, 9, '#d6402c'); return true;
    case 'sock': V('M -30 -70 L 20 -70 L 20 -6 C 22 6 36 14 56 22 C 76 34 66 66 38 62 C 6 56 -30 32 -30 8 Z', [light, dark], 'sock'); stroke('M -30 -52 L 20 -52 M -30 -38 L 20 -38', '#fff', 8); return true;
    case 'ball': V(ellipse(0, 0, 64, 64), [light, dark], 'ball'); stroke('M -62 -8 C -20 18 20 18 62 -8', '#fff', 9); stroke('M -40 -48 C -10 -30 10 -30 40 -48', '#fff', 9); return true;
    case 'book': V(roundRect(-52, -66, 104, 132, 10), [light, dark], 'book'); V(roundRect(-40, -66, 10, 132, 3), ['#ffffff55', '#ffffff22'], 'spine'); V(roundRect(-14, -40, 52, 34, 6), ['#fffaf2', '#f0e4d0'], 'label'); return true;
    case 'cat':
      V('M -54 -20 L -48 -70 L -16 -44 Z', ['#ffb45a', '#e8761c'], 'earl'); V('M 54 -20 L 48 -70 L 16 -44 Z', ['#ffb45a', '#e8761c'], 'earr');
      V(ellipse(0, 4, 62, 54), ['#ffc070', '#e8761c'], 'cat'); dot(-22, -6, 9); dot(22, -6, 9); dot(0, 14, 7, '#d6486a');
      stroke('M 0 20 Q -10 32 -20 24 M 0 20 Q 10 32 20 24', ink, 4); stroke('M -34 16 L -74 8 M -34 26 L -72 32 M 34 16 L 74 8 M 34 26 L 72 32', ink, 3); return true;
    case 'hat': V(roundRect(-40, -62, 80, 96, 14), ['#7a4ac8', '#43227a'], 'crown'); V(ellipse(0, 36, 74, 18), ['#7a4ac8', '#43227a'], 'brim'); stroke('M -40 14 L 40 14', '#ffd23f', 14); return true;
    case 'bat': ctx.rotate(0.75); V('M -16 -70 C 6 -84 26 -66 18 -36 L 7 44 L -7 44 L -18 -36 C -22 -52 -24 -62 -16 -70 Z', ['#e8b070', '#a86a34'], 'bat'); V(roundRect(-9, 40, 18, 34, 6), ['#4a3a54', '#241a30'], 'grip'); V(ellipse(0, 76, 13, 7), ['#4a3a54', '#241a30'], 'knob'); return true;
    case 'mat':
      V('M -48 -30 L 70 -30 L 48 36 L -70 36 Z', ['#e0527a', '#9c2450'], 'mat'); stroke('M -36 -14 L 52 -14 L 38 20 L -50 20 Z', '#ffd9a0', 6);
      for (let k = -60; k <= 40; k += 20) stroke('M ' + k + ' 36 l -4 14', '#9c2450', 5); return true;
    case 'painting': {
      V(roundRect(-96, -74, 192, 148, 10), ['#b88050', '#7a4c28'], 'frame');
      ctx.save(); ctx.beginPath(); ctx.rect(-82, -60, 164, 120); ctx.clip();
      ctx.fillStyle = vGrad(ctx, -60, 60, ['#ffd27a', '#ff7a6a', '#7a4ab0']); ctx.fillRect(-82, -60, 164, 120);
      dot(0, 4, 28, '#fff0a0'); ctx.fillStyle = '#2f5a9a'; ctx.fillRect(-82, 22, 164, 38);
      stroke('M -60 36 q 14 -8 28 0 t 28 0 M 10 48 q 14 -8 28 0 t 28 0', '#9cd0ff', 4);
      if (item.spoiled) for (const [px, py, r] of [[-30, -18, 34], [4, -2, 26], [34, 20, 20], [-52, 10, 16], [46, -34, 12]]) dot(px, py, r, '#3a6a4a');
      ctx.restore();
      if (item.spoiled) { dot(-20, 78, 8, '#3a6a4a'); dot(6, 92, 5, '#3a6a4a'); }
      return true;
    }
    default: return false;
  }
}
