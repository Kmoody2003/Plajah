// Chora, Reello and Tutto as 2D canvas puppets, drawn from the character art:
//   Chora / Reello — the chibi kaiju reference sheets (serrated fin frill, white face mask with a dark V, slanted brow
//   wedges, coloured eye patches, belly plate, music book / camera).
//   Tutto — the Magnific takes of 2026-12-01 (flame-feather frill, phoenix wings, gem, black turtleneck, tablet).
// Character space: feet at y = 0, up is negative, about 300 tall. Static parts are baked once; joints are transforms.
import { canvas, ellipse, roundRect, speckle, vinyl, type Box, type Ctx } from './paintKit';
import { makeRng } from '../../../services/yearCurriculum/rng';
import type { Mood, Who } from '../../../services/kids/types';

export type Viseme = 'rest' | 'A' | 'E' | 'O' | 'M' | 'F';

export interface PuppetPose {
  mouth: Viseme;
  mood: Mood;
  blink: number;      // 0 open … 1 shut
  headTilt: number;   // radians
  armL: number;       // radians raised from hanging, screen-left arm
  armR: number;
  hop: number;        // pixels up (character space)
  squash: number;     // 1 = none
  lookX: number;      // -1 … 1
  wag: number;        // radians
  wing: number;       // radians
}

export const REST_POSE: PuppetPose = { mouth: 'rest', mood: 'happy', blink: 0, headTilt: 0, armL: 0.15, armR: 0.15, hop: 0, squash: 1, lookX: 0, wag: 0, wing: 0 };

interface Look {
  name: string; tag: string;
  frill: string[]; frillAlt: string[]; frillStyle: 'fin' | 'flame';
  cap: string[]; capSpray: string; horn: string[]; spot: string; spotLight: string;
  patch: string[]; body: string[]; bodySpray: string; belly: string[]; paw: string[]; plate: string[];
}

export const LOOKS: Record<Who, Look> = {
  chora: {
    name: 'Chora', tag: '#d63592',
    frill: ['#ff9a3d', '#f4604a', '#c81f7e'], frillAlt: ['#ffc06a', '#e0408a'], frillStyle: 'fin',
    cap: ['#5a4b94', '#8f78cc', '#a996d8'], capSpray: '#b92a86', horn: ['#14213c', '#2e3f66'], spot: '#33306f', spotLight: '#d6cdf2',
    patch: ['#5b479f', '#9b86d2'], body: ['#9a86d0', '#6f58ac'], bodySpray: '#bb2a8c', belly: ['#cf2a86', '#a81f74'], paw: ['#a9419f', '#cc2f8b'], plate: ['#e0358f', '#8f1c78'],
  },
  reello: {
    name: 'Reello', tag: '#f06f1f',
    frill: ['#ff9a3d', '#f2622f', '#bf2478'], frillAlt: ['#ffc06a', '#e8503c'], frillStyle: 'fin',
    cap: ['#1d2a52', '#33417a', '#57619a'], capSpray: '#a8247a', horn: ['#101a33', '#27385c'], spot: '#101a3c', spotLight: '#9aa6cf',
    patch: ['#f2430f', '#ff9236'], body: ['#2d3f66', '#1d2b4a'], bodySpray: '#f47a2c', belly: ['#ffffff', '#fbe3cc'], paw: ['#33426a', '#f4752f'], plate: ['#ff9a45', '#e8531f'],
  },
  tutto: {
    name: 'Tutto', tag: '#d81b4c',
    frill: ['#e0204f', '#b5145a', '#860f52'], frillAlt: ['#ffc23f', '#f4623a'], frillStyle: 'flame',
    cap: ['#8d0f45', '#c71b5c', '#e0366c'], capSpray: '#ff7a35', horn: ['#4a0a30', '#7e1242'], spot: '#6d0b3c', spotLight: '#ff9ab0',
    patch: ['#d3142f', '#ff6a2a'], body: ['#d51f55', '#97104a'], bodySpray: '#ff8a2c', belly: ['#fbe4c4', '#eec391'], paw: ['#d4204f', '#8f1260'], plate: ['#ff9a3a', '#cf1f55'],
  },
};

const BAKE = 2.4; // device pixels per character unit

interface Part { img: HTMLCanvasElement; x: number; y: number; w: number; h: number }
function bake(x: number, y: number, w: number, h: number, draw: (c: Ctx) => void): Part {
  const [img, c] = canvas(w * BAKE, h * BAKE);
  c.scale(BAKE, BAKE); c.translate(-x, -y);
  draw(c);
  return { img, x, y, w, h };
}
const put = (ctx: Ctx, p: Part) => ctx.drawImage(p.img, p.x, p.y, p.w, p.h);

const P = (d: string) => new Path2D(d);

// ── shapes ───────────────────────────────────────────────────────────────────
const HEAD = 'M 0 -268 C 52 -268 84 -240 86 -200 C 90 -160 72 -122 0 -120 C -72 -122 -90 -160 -86 -200 C -84 -240 -52 -268 0 -268 Z';
const MASK = 'M -83 -204 C -64 -216 -34 -214 -18 -204 C -9 -198 -4 -190 0 -182 C 4 -190 9 -198 18 -204 C 34 -214 64 -216 83 -204 C 88 -176 82 -148 62 -134 C 44 -122 24 -120 0 -120 C -24 -120 -44 -122 -62 -134 C -82 -148 -88 -176 -83 -204 Z';
const MASK_ROUND = 'M -80 -198 C -72 -232 -28 -236 -8 -212 L 0 -201 L 8 -212 C 28 -236 72 -232 80 -198 C 88 -162 76 -136 52 -128 C 34 -121 18 -120 0 -120 C -18 -120 -34 -121 -52 -128 C -76 -136 -88 -162 -80 -198 Z';
const BODY = 'M -34 -128 C -56 -112 -62 -78 -60 -48 C -58 -22 -38 -16 0 -16 C 38 -16 58 -22 60 -48 C 62 -78 56 -112 34 -128 Z';

function finFrill(c: Ctx, L: Look) {
  const tips: [number, number][] = [[24, 138], [50, 142], [76, 138], [102, 130], [127, 116]];
  const at = (deg: number, r: number, s: number) => { const a = (deg * Math.PI) / 180; return [s * r * Math.sin(a), -196 - r * Math.cos(a)] as const; };
  for (const s of [-1, 1]) {
    for (let i = tips.length - 1; i >= 0; i--) {
      const [deg, r] = tips[i];
      const a = at(deg - 19, 78, s), t = at(deg - 3, r, s), b = at(deg + 17, 74, s), m = at(deg - 15, r * 0.84, s);
      const p = new Path2D();
      p.moveTo(0, -190); p.lineTo(...a); p.quadraticCurveTo(m[0], m[1], t[0], t[1]); p.lineTo(...b); p.closePath();
      const box: Box = { x: Math.min(0, t[0]) - 10, y: Math.min(a[1], t[1]) - 6, w: Math.abs(t[0]) + 20, h: 110 };
      const stops = i < 2 ? [L.frill[0], L.frill[1]] : i < 3 ? [L.frill[1], L.frill[2]] : [L.frill[2], '#8c1a74'];
      vinyl(c, p, box, stops, { seed: `fin${s}${i}`, spray: L.frill[2], sprayFrom: 'bottom' });
      const hl = new Path2D(); const h0 = at(deg - 8, 86, s), h1 = at(deg - 4, r - 12, s);
      hl.moveTo(...h0); hl.lineTo(...h1);
      c.strokeStyle = 'rgba(255,226,180,0.45)'; c.lineWidth = 3; c.lineCap = 'round'; c.stroke(hl);
    }
  }
}

/** a soft flame feather: base at (x,y), pointing along `ang`, curling by `curl` */
function flame(c: Ctx, x: number, y: number, ang: number, len: number, wid: number, curl: number, stops: string[], seed: string) {
  c.save(); c.translate(x, y); c.rotate(ang);
  const p = new Path2D();
  p.moveTo(-wid, 0);
  p.bezierCurveTo(-wid * 1.15, -len * 0.42, -wid * 0.25 + curl * 0.4, -len * 0.66, curl, -len);
  p.bezierCurveTo(wid * 0.4 + curl * 0.3, -len * 0.74, wid * 1.2, -len * 0.4, wid, 0);
  p.closePath();
  vinyl(c, p, { x: -wid * 1.2, y: -len, w: wid * 2.4, h: len }, stops, { seed, light: 0.22, shade: 0.18 });
  c.restore();
}

function flameFrill(c: Ctx, L: Look) {
  for (const s of [-1, 1]) {
    // outer gold-tipped row, then a shorter magenta row over it
    [18, 45, 72, 99, 124].forEach((deg, i) => {
      const a = (deg * Math.PI) / 180;
      flame(c, s * 66 * Math.sin(a), -196 - 66 * Math.cos(a), s * a, 80 - i * 4, 22, s * 20, ['#ffd24a', '#f9772f', '#d51f55'], `o${s}${i}`);
    });
    [6, 33, 60, 87, 112, 138].forEach((deg, i) => {
      const a = (deg * Math.PI) / 180;
      flame(c, s * 62 * Math.sin(a), -194 - 62 * Math.cos(a), s * a, 52 - i * 2, 20, s * 13, [L.frill[0], L.frill[1], L.frill[2]], `i${s}${i}`);
    });
  }
}

function bakeHeadBack(who: Who, L: Look): Part {
  return bake(-170, -360, 340, 270, (c) => {
    if (L.frillStyle === 'fin') {
      finFrill(c, L);
      const crest = P('M -20 -250 Q -14 -292 0 -318 Q 14 -292 20 -250 Z');
      vinyl(c, crest, { x: -20, y: -318, w: 40, h: 70 }, ['#d3228a', '#7d1771'], { seed: 'crest' });
    } else {
      flameFrill(c, L);
      flame(c, -6, -258, -0.22, 64, 15, -16, ['#ffd24a', '#f4623a', '#c71b5c'], 'tuft1');
      flame(c, 8, -258, 0.18, 74, 16, 18, ['#ffd24a', '#f9772f', '#c71b5c'], 'tuft2');
    }
    for (const s of [-1, 1]) {
      const horn = P(`M ${s * 66} -226 C ${s * 72} -254 ${s * 66} -276 ${s * 55} -298 C ${s * 38} -282 ${s * 28} -260 ${s * 22} -240 Z`);
      vinyl(c, horn, { x: s < 0 ? -74 : 20, y: -298, w: 54, h: 74 }, [L.horn[1], L.horn[0]], { seed: `horn${s}`, light: 0.22 });
    }
  });
}

function bakeHead(who: Who, L: Look): Part {
  return bake(-100, -290, 200, 180, (c) => {
    const head = P(HEAD);
    vinyl(c, head, { x: -87, y: -268, w: 174, h: 148 }, L.cap, { seed: `${who}head`, spray: L.capSpray, sprayFrom: 'sides', light: 0.28 });
    // scale spots on the cap
    const rng = makeRng(`${who}spots`);
    c.save(); c.clip(head);
    for (let i = 0; i < 46; i++) {
      const x = -72 + rng.next() * 144, y = -264 + rng.next() * 62, s = 2 + rng.next() * 4.6;
      c.globalAlpha = 0.45 + rng.next() * 0.4;
      c.fillStyle = rng.chance(0.3) ? L.spotLight : L.spot;
      c.save(); c.translate(x, y); c.rotate(x * 0.012);
      c.fill(P(`M 0 ${-s * 1.3} Q ${s} 0 0 ${s} Q ${-s} 0 0 ${-s * 1.3} Z`)); c.restore();
    }
    c.restore();
    // face mask
    const mask = P(who === 'tutto' ? MASK_ROUND : MASK);
    vinyl(c, mask, { x: -85, y: -232, w: 170, h: 112 }, ['#ffffff', '#fbf7f8', '#ecdfe6'], { seed: `${who}mask`, light: 0.4, shade: 0.12, line: 'rgba(90,50,90,0.2)' });
    // warm bounce under the chin, as on the vinyl figures
    c.save(); c.clip(mask);
    const g = c.createRadialGradient(0, -112, 4, 0, -112, 52);
    g.addColorStop(0, 'rgba(255,150,70,0.5)'); g.addColorStop(1, 'rgba(255,150,70,0)');
    c.fillStyle = g; c.fillRect(-80, -170, 160, 60);
    c.restore();
    // eye patches
    for (const s of [-1, 1]) {
      const patch = who === 'tutto'
        ? P(`M ${s * 76} -207 C ${s * 62} -224 ${s * 22} -208 ${s * 15} -180 C ${s * 12} -156 ${s * 30} -144 ${s * 48} -148 C ${s * 72} -154 ${s * 80} -184 ${s * 76} -207 Z`)
        : P(`M ${s * 68} -205 L ${s * 9} -184 C ${s * 8} -164 ${s * 21} -153 ${s * 38} -153 C ${s * 58} -153 ${s * 72} -174 ${s * 68} -205 Z`);
      vinyl(c, patch, { x: s < 0 ? -80 : 8, y: -216, w: 72, h: 70 }, L.patch, { seed: `patch${s}`, light: 0.15, shade: 0.1, line: 'rgba(0,0,0,0.08)' });
    }
    // blush, nose
    for (const s of [-1, 1]) {
      const b = c.createRadialGradient(s * 58, -144, 1, s * 58, -144, 17);
      b.addColorStop(0, 'rgba(244,110,140,0.65)'); b.addColorStop(1, 'rgba(244,110,140,0)');
      c.fillStyle = b; c.fill(ellipse(s * 58, -144, 17, 11));
    }
    c.fillStyle = '#1a1022'; c.fill(P('M -5.5 -156 Q 0 -159 5.5 -156 Q 3 -150 0 -149 Q -3 -150 -5.5 -156 Z'));
    // forehead jewel
    if (who === 'tutto') {
      const gem = P('M 0 -254 L 13 -233 L 0 -208 L -13 -233 Z');
      vinyl(c, gem, { x: -13, y: -254, w: 26, h: 46 }, ['#b81042', '#6a0428'], { seed: 'gem', light: 0.5 });
      c.fillStyle = 'rgba(255,190,200,0.55)'; c.fill(P('M 0 -250 L -9 -234 L 0 -232 Z'));
    } else {
      const gem = P('M 0 -262 L 10 -232 L 0 -198 L -10 -232 Z');
      vinyl(c, gem, { x: -10, y: -262, w: 20, h: 64 }, [L.horn[1], L.horn[0]], { seed: 'gem', light: 0.3 });
    }
  });
}

function bakeBody(who: Who, L: Look): Part {
  return bake(-80, -150, 160, 150, (c) => {
    const body = P(BODY);
    vinyl(c, body, { x: -61, y: -128, w: 122, h: 112 }, L.body, { seed: `${who}body`, spray: L.bodySpray, sprayFrom: who === 'reello' ? 'sides' : 'bottom' });
    c.save(); c.clip(body); speckle(c, { x: -60, y: -120, w: 120, h: 100 }, makeRng(`${who}bs`), L.spot, 60, 0.8, 2.6, 0.6); c.restore();
    const belly = P('M -26 -128 C -42 -100 -42 -56 -32 -34 C -22 -16 22 -16 32 -34 C 42 -56 42 -100 26 -128 Z');
    vinyl(c, belly, { x: -38, y: -128, w: 76, h: 108 }, L.belly, { seed: `${who}belly`, light: 0.25, shade: 0.2 });
    c.save(); c.clip(belly);
    c.strokeStyle = who === 'chora' ? 'rgba(110,10,80,0.5)' : 'rgba(180,110,60,0.35)'; c.lineWidth = 1.6;
    for (let y = -108; y < -20; y += 13) { c.beginPath(); c.moveTo(-42, y - 3); c.quadraticCurveTo(0, y + 7, 42, y - 3); c.stroke(); }
    c.restore();
    if (who === 'reello') {
      const f = P('M 2 -88 C 14 -74 8 -68 16 -60 C 20 -66 20 -70 19 -74 C 30 -60 28 -36 4 -33 C -20 -34 -24 -58 -10 -70 C -11 -60 -8 -57 -3 -55 C -10 -70 -2 -78 2 -88 Z');
      vinyl(c, f, { x: -20, y: -88, w: 48, h: 56 }, ['#ff7a1f', '#f2431a'], { seed: 'flame' });
    }
    if (who === 'chora') {
      c.fillStyle = 'rgba(255,226,244,0.9)';
      c.fill(ellipse(-8, -52, 8, 6, -0.4)); c.fill(ellipse(15, -57, 8, 6, -0.4));
      c.fillRect(-2.5, -82, 3, 30); c.fillRect(20.5, -87, 3, 30); c.fill(P('M -2.5 -82 L 23.5 -88 L 23.5 -80 L -2.5 -74 Z'));
    }
    if (who === 'tutto') {
      const knit = P('M -38 -128 C -58 -110 -64 -80 -60 -46 C -36 -34 36 -34 60 -46 C 64 -80 58 -110 38 -128 Z');
      vinyl(c, knit, { x: -62, y: -130, w: 124, h: 96 }, ['#2a2430', '#0f0c14'], { seed: 'knit', light: 0.16 });
      c.save(); c.clip(knit); c.strokeStyle = 'rgba(255,255,255,0.07)'; c.lineWidth = 2;
      for (let x = -60; x <= 60; x += 8) { c.beginPath(); c.moveTo(x, -130); c.quadraticCurveTo(x * 1.12, -80, x * 1.05, -32); c.stroke(); }
      c.restore();
      for (let i = 0; i < 4; i++) vinyl(c, roundRect(-58 + i * 1.5, -52 + i * 0, 116 - i * 3, 12, 6), { x: -58, y: -52, w: 116, h: 12 }, ['#241e2a', '#120f17'], { seed: 'hem' });
      c.fillStyle = '#ffc23f'; c.fillRect(26, -96, 5, 9); c.fillRect(33, -101, 5, 14); c.fillRect(40, -106, 5, 19);
    }
    // collar
    if (who === 'tutto') {
      const collar = roundRect(-46, -136, 92, 24, 11);
      vinyl(c, collar, { x: -46, y: -136, w: 92, h: 24 }, ['#332c3a', '#120f17'], { seed: 'collar', light: 0.2 });
      c.strokeStyle = 'rgba(255,255,255,0.1)'; for (let x = -40; x <= 40; x += 7) { c.beginPath(); c.moveTo(x, -134); c.lineTo(x, -114); c.stroke(); }
    }
  });
}

function bakeLeg(who: Who, L: Look, s: number): Part {
  return bake(-40, -56, 80, 62, (c) => {
    const leg = P('M -22 -48 C -32 -30 -34 -8 -26 -2 C -14 4 18 4 28 -2 C 36 -10 30 -32 20 -48 Z');
    vinyl(c, leg, { x: -32, y: -48, w: 64, h: 52 }, who === 'tutto' ? ['#c71b5c', '#e0366c'] : [L.body[0], L.paw[1]], { seed: `leg${s}`, spray: L.paw[1] });
    c.save(); c.clip(leg); speckle(c, { x: -28, y: -44, w: 56, h: 36 }, makeRng('ls'), L.spot, 22, 0.8, 2.4, 0.7); c.restore();
    for (const x of [-18, -2, 14]) vinyl(c, P(`M ${x} 2 C ${x} -12 ${x + 10} -12 ${x + 11} 2 Q ${x + 5} 5 ${x} 2 Z`), { x, y: -10, w: 11, h: 13 }, ['#ffffff', '#e9dbe4'], { seed: 'toe', shade: 0.1 });
  });
}

/** arm pointing straight down from its shoulder at (0,0) */
function bakeArm(who: Who, L: Look): Part {
  return bake(-30, -16, 60, 100, (c) => {
    const arm = P('M -14 -6 C -4 -14 14 -10 17 4 C 20 26 22 46 19 58 C 14 74 -14 74 -19 60 C -22 44 -18 18 -14 -6 Z');
    vinyl(c, arm, { x: -22, y: -14, w: 44, h: 86 }, who === 'tutto' ? ['#2c2633', '#121017'] : [L.body[0], L.paw[0]], { seed: 'arm', spray: who === 'tutto' ? undefined : L.paw[1] });
    const paw = P('M -17 54 C -22 70 -14 80 0 80 C 14 80 22 70 18 54 C 8 48 -8 48 -17 54 Z');
    vinyl(c, paw, { x: -20, y: 50, w: 40, h: 30 }, L.paw, { seed: 'paw', light: 0.25 });
    for (const x of [-13, -4, 5]) vinyl(c, P(`M ${x} 77 q 4 12 8 0 z`), { x, y: 76, w: 8, h: 8 }, ['#ffffff', '#eaddE6'], { seed: 'claw', shade: 0.05 });
  });
}

function bakeTail(who: Who, L: Look): Part {
  return bake(0, -130, 160, 140, (c) => {
    const tail = P('M 20 -70 C 66 -70 78 -26 112 -22 C 126 -22 138 -28 146 -38 C 142 -10 118 6 90 2 C 56 -2 40 -18 14 -20 Z');
    const spikes: [number, number, number][] = [[56, -58, -0.1 + 0.5], [76, -40, 0.6], [96, -24, 0.45], [118, -20, 0.2]];
    spikes.forEach(([x, y, a], i) => {
      c.save(); c.translate(x, y); c.rotate(a);
      vinyl(c, P('M -11 6 Q -4 -18 6 -24 Q 8 -8 13 6 Z'), { x: -11, y: -24, w: 24, h: 30 }, L.plate, { seed: `sp${i}` });
      c.restore();
    });
    vinyl(c, tail, { x: 14, y: -72, w: 134, h: 78 }, L.body, { seed: `${who}tail`, spray: L.bodySpray });
    c.save(); c.clip(tail); speckle(c, { x: 20, y: -64, w: 110, h: 60 }, makeRng('ts'), L.spot, 40, 0.8, 3, 0.7); c.restore();
  });
}

function bakePlates(L: Look): Part {
  return bake(-110, -140, 220, 130, (c) => {
    for (const s of [-1, 1]) {
      [[50, -112, 0.9], [60, -86, 1.25], [62, -60, 1.55]].forEach(([x, y, a], i) => {
        c.save(); c.translate(s * x, y); c.rotate(s * a);
        vinyl(c, P('M -13 8 Q -8 -22 2 -28 Q 12 -14 13 8 Z'), { x: -13, y: -28, w: 26, h: 36 }, L.plate, { seed: `pl${s}${i}` });
        c.restore();
      });
    }
  });
}

/** one phoenix wing, root at (0,0), reaching screen-left */
function bakeWing(): Part {
  return bake(-110, -70, 120, 130, (c) => {
    ([[-1.9, 74], [-1.55, 84], [-1.2, 80], [-0.85, 66]] as const).forEach(([a, len], i) =>
      flame(c, -8, 0, a - 0.05 + i * -0.1, len, 15, -8, ['#ffd24a', '#f9772f', '#c71b5c'], `wing${i}`));
    ([[-1.75, 46], [-1.35, 50], [-0.95, 42]] as const).forEach(([a, len], i) => flame(c, -4, 2, a - 0.2, len, 14, -5, ['#ff8a2c', '#e0204f', '#a3125a'], `wing2${i}`));
  });
}

function bakeProp(who: Who): Part {
  return bake(-60, -50, 120, 100, (c) => {
    if (who === 'chora') {
      vinyl(c, P('M -52 -30 L 0 -22 L 52 -30 L 52 30 L 0 40 L -52 30 Z'), { x: -52, y: -30, w: 104, h: 70 }, ['#1d2a47', '#0c1226'], { seed: 'book' });
      vinyl(c, P('M -46 -36 Q -22 -42 0 -28 Q 22 -42 46 -36 L 46 -28 L 0 -20 L -46 -28 Z'), { x: -46, y: -40, w: 92, h: 20 }, ['#ffffff', '#e7e1ea'], { seed: 'pages' });
      for (const s of [-1, 1]) {
        const x = s * 27; c.fillStyle = s < 0 ? '#d8348c' : '#ff6a4d';
        c.fill(ellipse(x - 6, 18, 7, 5, -0.35)); c.fillRect(x - 1, -10, 3, 28); c.fill(P(`M ${x + 2} -10 q 14 4 10 18 q -1 -10 -10 -11 z`));
      }
    } else if (who === 'reello') {
      vinyl(c, roundRect(-34, -34, 28, 16, 5), { x: -34, y: -34, w: 28, h: 16 }, ['#33333c', '#17171d'], { seed: 'hump' });
      vinyl(c, roundRect(-46, -24, 92, 56, 11), { x: -46, y: -24, w: 92, h: 56 }, ['#3a3a44', '#141419'], { seed: 'cam' });
      vinyl(c, ellipse(5, 5, 24, 24), { x: -19, y: -19, w: 48, h: 48 }, ['#2b2b33', '#0b0b0f'], { seed: 'lens' });
      vinyl(c, ellipse(5, 5, 15, 15), { x: -10, y: -10, w: 30, h: 30 }, ['#4a63a8', '#0d1430'], { seed: 'glass', light: 0.7 });
      c.fillStyle = 'rgba(255,255,255,0.85)'; c.fill(ellipse(-1, -1, 4, 3, -0.6));
      c.fillStyle = '#ff5a4a'; c.fill(ellipse(34, -13, 4, 4));
    } else {
      vinyl(c, roundRect(-50, -32, 100, 66, 9), { x: -50, y: -32, w: 100, h: 66 }, ['#2b2832', '#100e16'], { seed: 'tablet' });
      c.lineCap = 'round';
      const g = c.createLinearGradient(-26, 10, 30, -14); g.addColorStop(0, '#d81b4c'); g.addColorStop(0.5, '#ff7a2c'); g.addColorStop(1, '#ffd24a');
      c.strokeStyle = g; c.lineWidth = 8; c.beginPath(); c.moveTo(-26, 14); c.bezierCurveTo(-8, -22, 6, 22, 28, -12); c.stroke();
    }
  });
}

interface Rig { back: Part; head: Part; body: Part; legL: Part; legR: Part; arm: Part; tail: Part; plates: Part; wing?: Part; prop: Part }
const rigs = new Map<Who, Rig>();
function rig(who: Who): Rig {
  let r = rigs.get(who);
  if (!r) {
    const L = LOOKS[who];
    r = {
      back: bakeHeadBack(who, L), head: bakeHead(who, L), body: bakeBody(who, L), legL: bakeLeg(who, L, -1), legR: bakeLeg(who, L, 1),
      arm: bakeArm(who, L), tail: bakeTail(who, L), plates: bakePlates(L), wing: who === 'tutto' ? bakeWing() : undefined, prop: bakeProp(who),
    };
    rigs.set(who, r);
  }
  return r;
}

// ── live face ────────────────────────────────────────────────────────────────
function eyes(c: Ctx, who: Who, p: PuppetPose) {
  const happyShut = p.mood === 'happy' && p.mouth === 'rest' && p.blink > 0.5;
  for (const s of [-1, 1]) {
    const x = s * (who === 'tutto' ? 36 : 33) + p.lookX * 3, y = -178;
    const rx = who === 'tutto' ? 14.5 : 11.5, ry = (who === 'tutto' ? 18 : 15) * (p.mood === 'wow' ? 1.1 : 1);
    const open = 1 - p.blink;
    c.fillStyle = '#150a1e';
    if (happyShut || open < 0.15) {
      c.strokeStyle = '#150a1e'; c.lineWidth = 5; c.lineCap = 'round';
      c.beginPath(); c.moveTo(x - rx, y + 4); c.quadraticCurveTo(x, y + (happyShut ? -10 : 12), x + rx, y + 4); c.stroke();
      continue;
    }
    c.fill(ellipse(x, y, rx, ry * open));
    c.fillStyle = '#fff';
    c.fill(ellipse(x - rx * 0.32, y - ry * 0.4 * open, rx * 0.33, rx * 0.36 * open));
    c.fill(ellipse(x + rx * 0.35, y + ry * 0.38 * open, rx * 0.15, rx * 0.15 * open));
  }
  // brows: Chora and Reello keep their wedges, eased for a young audience; Tutto's are soft arcs
  const lift = p.mood === 'wow' ? -9 : p.mood === 'happy' ? -3 : p.mood === 'mad' ? 5 : 0;
  const tilt = p.mood === 'think' ? 0.16 : p.mood === 'calm' ? -0.14 : p.mood === 'happy' ? -0.2 : p.mood === 'mad' ? 0.28 : p.mood === 'sad' ? -0.55 : -0.1;
  for (const s of [-1, 1]) {
    c.save();
    if (who === 'tutto') {
      c.translate(s * 38, -212 + lift + (p.mood === 'think' && s < 0 ? -6 : 0));
      c.strokeStyle = '#3d0a22'; c.lineWidth = 4.5; c.lineCap = 'round';
      // soft arcs; slanted down to the middle when cross, up to the middle when sad
      const slant = p.mood === 'mad' ? -s * 0.4 : p.mood === 'sad' ? s * 0.4 : 0;
      c.rotate(slant);
      c.beginPath(); c.moveTo(-14, 3); c.quadraticCurveTo(0, -7, 14, 3); c.stroke();
    } else {
      c.translate(s * 35, -197 + lift);
      c.rotate(s * (-0.2 - tilt));
      c.fillStyle = '#160b20';
      c.fill(P(`M ${-s * 28} -2 L ${s * 27} -5 Q ${s * 30} 0 ${s * 25} 4 L ${-s * 27} 4 Z`));
    }
    c.restore();
  }
}

function mouth(c: Ctx, p: PuppetPose) {
  const y = -139;
  c.lineCap = 'round'; c.strokeStyle = '#2a0f22'; c.fillStyle = '#4a0f28'; c.lineWidth = 3.4;
  const open = (w: number, h: number) => {
    const m = new Path2D(); m.moveTo(-w, y - 3); m.quadraticCurveTo(0, y - 7, w, y - 3); m.bezierCurveTo(w * 0.8, y + h, -w * 0.8, y + h, -w, y - 3); m.closePath();
    c.fill(m);
    c.save(); c.clip(m); c.fillStyle = '#ff7a8e'; c.fill(ellipse(0, y + h * 0.75, w * 0.7, h * 0.4)); c.restore();
    c.stroke(m);
  };
  if (p.mouth === 'A') open(14, 21);
  else if (p.mouth === 'E') open(17, 11);
  else if (p.mouth === 'O') { c.fill(ellipse(0, y + 3, 8, 10)); c.stroke(ellipse(0, y + 3, 8, 10)); }
  else if (p.mouth === 'F') { c.fillStyle = '#fff'; c.fill(roundRect(-10, y - 3, 20, 7, 3)); c.stroke(roundRect(-10, y - 3, 20, 7, 3)); }
  else if (p.mouth === 'M') { c.beginPath(); c.moveTo(-10, y); c.lineTo(10, y); c.stroke(); }
  else if (p.mood === 'wow') open(10, 13);
  else if (p.mood === 'sad' || p.mood === 'mad') { c.beginPath(); c.moveTo(-12, y + 5); c.quadraticCurveTo(0, y - 8, 12, y + 5); c.stroke(); }
  else if (p.mood === 'happy') { c.beginPath(); c.moveTo(-13, y - 4); c.quadraticCurveTo(0, y + 9, 13, y - 4); c.stroke(); }
  else if (p.mood === 'think') { c.beginPath(); c.moveTo(-8, y + 2); c.quadraticCurveTo(2, y - 3, 11, y); c.stroke(); }
  else { c.beginPath(); c.moveTo(-9, y - 1); c.quadraticCurveTo(0, y + 5, 9, y - 1); c.stroke(); }
}

/** Draw a Kith with its feet at (x, y) on the stage. `scale` maps character units to stage pixels. */
export function drawKith(ctx: Ctx, who: Who, x: number, y: number, scale: number, p: PuppetPose) {
  const r = rig(who);
  ctx.save();
  ctx.translate(x, y); ctx.scale(scale, scale);
  // contact shadow stays on the ground
  const shrink = 1 - Math.min(0.4, p.hop / 160);
  ctx.fillStyle = 'rgba(40,20,60,0.24)'; ctx.fill(ellipse(0, 2, 86 * shrink, 13 * shrink));
  ctx.translate(0, -p.hop);
  ctx.scale(2 - p.squash, p.squash);

  ctx.save(); ctx.translate(14, -34); ctx.rotate(p.wag); ctx.translate(-14, 34); put(ctx, r.tail); ctx.restore();
  if (r.wing) for (const s of [1, -1]) { ctx.save(); ctx.translate(s * -46, -96); ctx.scale(s, 1); ctx.rotate(p.wing); put(ctx, r.wing); ctx.restore(); }
  put(ctx, r.plates);
  ctx.save(); ctx.translate(-34, 0); put(ctx, r.legL); ctx.restore();
  ctx.save(); ctx.translate(34, 0); put(ctx, r.legR); ctx.restore();
  put(ctx, r.body);

  // head (frill moves with it)
  ctx.save();
  ctx.translate(0, -124); ctx.rotate(p.headTilt); ctx.translate(0, 124);
  put(ctx, r.back); put(ctx, r.head); eyes(ctx, who, p); mouth(ctx, p);
  ctx.restore();

  const arm = (s: number, raise: number) => {
    ctx.save(); ctx.translate(s * 48, -108); ctx.rotate(-s * raise); if (s < 0) ctx.scale(-1, 1); put(ctx, r.arm); ctx.restore();
  };
  const holding = p.armL < 0.5 && p.armR < 0.5;
  if (holding) {
    // upper arms behind the prop, a paw gripping each side in front of it
    arm(-1, -0.12); arm(1, -0.12);
    ctx.save(); ctx.translate(0, -60); ctx.scale(0.9, 0.9); put(ctx, r.prop); ctx.restore();
    for (const s of [-1, 1]) vinyl(ctx, ellipse(s * 45, -50, 13, 16, s * 0.3), { x: s * 45 - 13, y: -66, w: 26, h: 32 }, LOOKS[who].paw, { seed: 'grip' });
  } else {
    arm(-1, p.armL); arm(1, p.armR);
  }
  ctx.restore();
}

/** call once before the first frame so baking does not stall the show */
export function warmKith() { (['chora', 'reello', 'tutto'] as Who[]).forEach(rig); }
