// playkit/tabletop/fx.ts
//
// Draws table moments on one canvas laid over the game. Nothing runs between moments: the frame loop starts with
// the first particle and stops with the last. If frames run long it emits fewer particles instead of stuttering.
import { CANNON, MOMENTS, type MomentName } from './moments';
import { ParticleField, type Particle } from './particles';

export interface MomentOpts { text?: string; /** Particles fly here (chips to a seat, a trick to its winner). */ to?: { x: number; y: number }; /** 1 = normal. */ amount?: number; /** Element the jolt moves. */ jolt?: Element | null }
interface Callout { text: string; x: number; y: number; ink: string; age: number; /** The words, painted once: blurred text is far too dear to redraw every frame. */ art?: HTMLCanvasElement; half: number }
const CALLOUT_S = 1.15;

export class TabletopFx {
  private g: CanvasRenderingContext2D;
  private field = new ParticleField();
  private callouts: Callout[] = [];
  private flash: { color: string; age: number; art: HTMLCanvasElement } | null = null;
  private raf = 0; private last = 0; private slow = 0; private w = 0; private h = 0; private dpr = 1;
  private glows = new Map<string, HTMLCanvasElement>();

  constructor(private canvas: HTMLCanvasElement, private calm = false) { this.g = canvas.getContext('2d')!; this.resize(); this.paintCallout({ text: 'Win +0', x: 0, y: 0, ink: '#fff', age: 0, half: 0 }); /* loads the lettering before the first moment needs it */ }

  resize() {
    this.w = window.innerWidth; this.h = window.innerHeight; this.dpr = Math.min(window.devicePixelRatio || 1, this.w < 640 ? 1.5 : 2);
    this.canvas.width = Math.round(this.w * this.dpr); this.canvas.height = Math.round(this.h * this.dpr);
  }

  /** Show a moment at a point of the window. */
  show(name: MomentName, x: number, y: number, o: MomentOpts = {}) {
    const m = MOMENTS[name];
    if (o.text) this.callouts = [...this.callouts.slice(-1), { text: o.text, x: Math.max(110, Math.min(this.w - 110, x)), y: Math.max(90, y - 46), ink: m.ink ?? '#fff3d6', age: 0, half: 0 }];
    if (!this.calm) {
      const amount = (o.amount ?? 1) * (this.w < 640 ? 0.7 : 1) * (this.slow > 6 ? 0.45 : 1);
      for (const b of m.bursts ?? []) this.field.emit(x, y, b, b.n === 1 ? 1 : amount, b.kind === 'coin' || b.kind === 'spark' ? o.to : undefined);
      if (name === 'win') { this.field.emit(0, this.h, { ...CANNON, dir: -1.05 }, amount); this.field.emit(this.w, this.h, { ...CANNON, dir: -2.09 }, amount); }
      if (m.flash) this.flash = { color: m.flash, age: 0, art: this.wash(m.flash) };
      if (m.shake && o.jolt) {
        const s = m.shake;
        o.jolt.animate?.([{ translate: '0 0' }, { translate: `${-s * 0.6}px ${s}px` }, { translate: `${s * 0.5}px ${-s * 0.5}px` }, { translate: `${-s * 0.25}px ${s * 0.25}px` }, { translate: '0 0' }], { duration: 230, easing: 'ease-out' });
      }
    }
    if (!this.raf && (this.field.live.length || this.callouts.length || this.flash)) { this.last = performance.now(); this.raf = requestAnimationFrame(this.frame); }
  }

  destroy() { cancelAnimationFrame(this.raf); this.raf = 0; this.field.live.length = 0; }

  private frame = (now: number) => {
    const ms = now - this.last; this.last = now;
    this.slow = Math.max(0, Math.min(12, this.slow + (ms > 24 ? 1 : -0.25)));
    const dt = Math.min(0.034, ms / 1000);
    this.field.step(dt);
    const g = this.g;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); g.clearRect(0, 0, this.w, this.h);
    if (this.flash) this.drawFlash(dt);
    for (const p of this.field.live) this.draw(p);
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    for (const c of this.callouts) this.drawCallout(c, dt);
    this.callouts = this.callouts.filter(c => c.age < CALLOUT_S);
    if (this.field.live.length || this.callouts.length || this.flash) this.raf = requestAnimationFrame(this.frame);
    else { this.raf = 0; g.clearRect(0, 0, this.w, this.h); }
  };

  /** A soft disc, painted once per colour. */
  private soft(color: string) {
    let c = this.glows.get(color);
    if (!c) {
      c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!, r = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      r.addColorStop(0, color); r.addColorStop(1, 'transparent'); x.fillStyle = r; x.fillRect(0, 0, 64, 64); this.glows.set(color, c);
    }
    return c;
  }

  private draw(p: Particle) {
    const g = this.g, u = p.age / p.life, fade = 1 - u * u;
    g.globalAlpha = Math.max(0, fade); g.globalCompositeOperation = p.kind === 'spark' || p.kind === 'glow' || p.kind === 'ring' ? 'lighter' : 'source-over';
    switch (p.kind) {
      case 'dust': case 'glow': g.globalAlpha *= p.kind === 'dust' ? 0.55 : 0.8; g.drawImage(this.soft(p.color), p.x - p.size, p.y - p.size, p.size * 2, p.size * 2); break;
      case 'ring': g.strokeStyle = p.color; g.lineWidth = 1 + 3.5 * (1 - u); g.beginPath(); g.ellipse(p.x, p.y, p.size, p.size * 0.86, 0, 0, 6.284); g.stroke(); break;
      case 'spark': { const k = Math.min(0.045, 26 / (Math.hypot(p.vx, p.vy) + 1)); g.strokeStyle = p.color; g.lineWidth = p.size * (1 - u * 0.6); g.lineCap = 'round'; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * k, p.y - p.vy * k); g.stroke(); break; }
      default: {
        g.save(); g.translate(p.x, p.y); g.rotate(p.kind === 'coin' ? p.rot * 0.2 : p.rot); g.fillStyle = p.color;
        const flip = Math.cos(p.rot * 1.7);
        if (p.kind === 'coin') { g.scale(1, 0.25 + 0.75 * Math.abs(flip)); g.beginPath(); g.arc(0, 0, p.size, 0, 6.284); g.fill(); g.strokeStyle = 'rgba(120,70,10,.55)'; g.lineWidth = 1.4; g.beginPath(); g.arc(0, 0, p.size * 0.66, 0, 6.284); g.stroke(); }
        else if (p.kind === 'confetti') { g.scale(1, flip); g.fillRect(-p.size * 0.5, -p.size * 0.3, p.size, p.size * 0.6); }
        else { g.beginPath(); g.moveTo(-p.size * 0.5, p.size * 0.4); g.lineTo(p.size * 0.6, 0); g.lineTo(-p.size * 0.2, -p.size * 0.5); g.fill(); }
        g.restore();
      }
    }
  }

  private drawFlash(dt: number) {
    const f = this.flash!; f.age += dt; const u = f.age / 0.55;
    if (u >= 1) { this.flash = null; return; }
    this.g.globalAlpha = (1 - u) ** 1.5; this.g.drawImage(f.art, 0, 0, this.w, this.h); this.g.globalAlpha = 1;
  }

  /** The edge wash, painted once at thumbnail size and stretched. */
  private wash(color: string) {
    const key = `wash ${color}`; let c = this.glows.get(key);
    if (!c) {
      c = document.createElement('canvas'); c.width = c.height = 96; const x = c.getContext('2d')!, r = x.createRadialGradient(48, 48, 20, 48, 48, 66);
      r.addColorStop(0, 'transparent'); r.addColorStop(1, color); x.fillStyle = r; x.fillRect(0, 0, 96, 96); this.glows.set(key, c);
    }
    return c;
  }

  private drawCallout(c: Callout, dt: number) {
    c.age += dt; const g = this.g, t = c.age;
    const pop = this.calm ? 1 : t < 0.16 ? 0.55 + 3.4 * t : 1.094 - Math.min(0.094, (t - 0.16) * 0.9), out = t > 0.85 ? 1 - (t - 0.85) / (CALLOUT_S - 0.85) : 1;
    if (!c.art) this.paintCallout(c);
    const art = c.art!, w = art.width / this.dpr, h = art.height / this.dpr;
    g.save(); g.translate(Math.max(c.half, Math.min(this.w - c.half, c.x)), c.y - (this.calm ? 0 : t * 16)); g.scale(pop, pop); g.globalAlpha = Math.max(0, out);
    g.drawImage(art, -w / 2, -h / 2, w, h); g.restore();
  }

  private paintCallout(c: Callout) {
    const font = (s: number) => `900 ${s}px 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif`;
    let size = Math.min(58, Math.max(30, this.w * 0.042));
    const art = c.art = document.createElement('canvas'), g = art.getContext('2d')!;
    g.font = font(size);
    let wide = g.measureText(c.text).width; const most = this.w * 0.86;
    if (wide > most) { size *= most / wide; wide = most; }
    c.half = wide / 2 + 12;
    const w = wide + 64, h = size * 1.5 + 48;
    art.width = Math.ceil(w * this.dpr); art.height = Math.ceil(h * this.dpr); g.scale(this.dpr, this.dpr); g.translate(w / 2, h / 2);
    g.font = font(size); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.shadowColor = 'rgba(0,0,0,.75)'; g.shadowBlur = 16 * this.dpr; g.shadowOffsetY = 4 * this.dpr; g.strokeStyle = 'rgba(30,14,4,.92)'; g.lineWidth = size * 0.16; g.strokeText(c.text, 0, 0);
    g.shadowColor = 'transparent'; g.fillStyle = c.ink; g.fillText(c.text, 0, 0);
  }
}
