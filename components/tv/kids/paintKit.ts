// The "painted vinyl" look: airbrushed volume + spray speckle on characters, gouache dabs on sets, paper grain over
// everything. All canvas 2D, no image assets. Randomness is seeded so a layer bakes the same every time.
import { makeRng, type Rng } from '../../../services/yearCurriculum/rng';

export type Ctx = CanvasRenderingContext2D;
export interface Box { x: number; y: number; w: number; h: number }

export function canvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w); c.height = Math.ceil(h);
  return [c, c.getContext('2d')!];
}

export function vGrad(ctx: Ctx, y0: number, y1: number, stops: string[]): CanvasGradient {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  stops.forEach((s, i) => g.addColorStop(stops.length === 1 ? 0 : i / (stops.length - 1), s));
  return g;
}

export function speckle(ctx: Ctx, box: Box, rng: Rng, color: string, count: number, r0: number, r1: number, alpha = 0.5) {
  ctx.save();
  ctx.fillStyle = color;
  for (let i = 0; i < count; i++) {
    ctx.globalAlpha = alpha * (0.35 + rng.next() * 0.65);
    ctx.beginPath();
    ctx.arc(box.x + rng.next() * box.w, box.y + rng.next() * box.h, r0 + rng.next() * (r1 - r0), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export interface VinylOpts { spray?: string; sprayFrom?: 'bottom' | 'top' | 'sides'; light?: number; shade?: number; seed?: string; line?: string }

/** Fill a shape as soft matte vinyl: base gradient, sprayed second colour, top-left light, lower shade, warm rim. */
export function vinyl(ctx: Ctx, path: Path2D, box: Box, stops: string[], o: VinylOpts = {}) {
  const rng = makeRng(o.seed ?? `${box.x},${box.y},${box.w}`);
  ctx.save();
  ctx.fillStyle = vGrad(ctx, box.y, box.y + box.h, stops);
  ctx.fill(path);
  ctx.clip(path);
  if (o.spray) {
    const from = o.sprayFrom ?? 'bottom';
    for (let i = 0; i < 620; i++) {
      const u = rng.next(), v = Math.pow(rng.next(), 2.2);
      const x = from === 'sides' ? box.x + (i % 2 ? v * 0.45 : 1 - v * 0.45) * box.w : box.x + u * box.w;
      const y = from === 'bottom' ? box.y + box.h * (1 - v * 0.75) : from === 'top' ? box.y + box.h * v * 0.75 : box.y + u * box.h;
      ctx.globalAlpha = 0.34 * rng.next();
      ctx.fillStyle = o.spray;
      ctx.beginPath(); ctx.arc(x, y, 0.6 + rng.next() * Math.max(2, box.w * 0.035), 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  const lit = ctx.createRadialGradient(box.x + box.w * 0.34, box.y + box.h * 0.2, 0, box.x + box.w * 0.34, box.y + box.h * 0.2, Math.max(box.w, box.h) * 0.7);
  lit.addColorStop(0, `rgba(255,244,230,${o.light ?? 0.3})`); lit.addColorStop(1, 'rgba(255,244,230,0)');
  ctx.fillStyle = lit; ctx.fillRect(box.x - 4, box.y - 4, box.w + 8, box.h + 8);
  const shade = ctx.createLinearGradient(box.x + box.w * 0.25, box.y + box.h * 0.35, box.x + box.w, box.y + box.h);
  shade.addColorStop(0, 'rgba(24,8,50,0)'); shade.addColorStop(1, `rgba(24,8,50,${o.shade ?? 0.34})`);
  ctx.fillStyle = shade; ctx.fillRect(box.x - 4, box.y - 4, box.w + 8, box.h + 8);
  ctx.lineWidth = Math.max(2, box.w * 0.05); ctx.strokeStyle = 'rgba(255,190,150,0.22)';
  ctx.translate(1.5, 2); ctx.stroke(path);
  ctx.restore();
  ctx.save();
  ctx.lineWidth = 1.1; ctx.strokeStyle = o.line ?? 'rgba(40,18,52,0.35)'; ctx.stroke(path);
  ctx.restore();
}

/** Gouache: many short, slightly rotated strokes of near-by colours inside a shape. */
export function gouache(ctx: Ctx, path: Path2D, box: Box, base: string, dabs: string[], count: number, seed: string, size = 46) {
  const rng = makeRng(seed);
  ctx.save();
  ctx.fillStyle = base; ctx.fill(path); ctx.clip(path);
  for (let i = 0; i < count; i++) {
    const x = box.x + rng.next() * box.w, y = box.y + rng.next() * box.h;
    ctx.save(); ctx.translate(x, y); ctx.rotate(-0.35 + rng.next() * 0.5);
    ctx.globalAlpha = 0.07 + rng.next() * 0.22;
    ctx.fillStyle = rng.pick(dabs);
    const w = size * (0.5 + rng.next()), h = size * (0.12 + rng.next() * 0.18);
    ctx.beginPath(); ctx.ellipse(0, 0, w, h, 0, 0, Math.PI * 2); ctx.fill();
    // dry-brush streaks
    ctx.globalAlpha *= 0.7;
    for (let s = 0; s < 3; s++) ctx.fillRect(-w * rng.next(), -h + (s / 2) * h * 1.6, w * 1.2, 1.4);
    ctx.restore();
  }
  ctx.restore();
}

export function paperGrain(size = 512): HTMLCanvasElement {
  const [c, ctx] = canvas(size, size);
  const img = ctx.createImageData(size, size);
  const rng = makeRng('paper');
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 128 + (rng.next() - 0.5) * 120;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  speckle(ctx, { x: 0, y: 0, w: size, h: size }, rng, '#555', 900, 0.6, 2.4, 0.5);
  return c;
}

export function roundRect(x: number, y: number, w: number, h: number, r: number): Path2D {
  const p = new Path2D();
  p.moveTo(x + r, y); p.arcTo(x + w, y, x + w, y + h, r); p.arcTo(x + w, y + h, x, y + h, r);
  p.arcTo(x, y + h, x, y, r); p.arcTo(x, y, x + w, y, r); p.closePath();
  return p;
}

export function ellipse(x: number, y: number, rx: number, ry: number, rot = 0): Path2D {
  const p = new Path2D(); p.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); return p;
}
