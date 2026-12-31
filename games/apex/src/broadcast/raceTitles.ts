// The race-day titles: what is on screen from the moment START is pressed until the broadcast's first shot can run smoothly. Everything that moves here is a CSS animation of
// transform or opacity, which the browser's compositor plays by itself: it keeps its 60 frames a second however long the game thread is busy loading behind it.
import { carSchematicFile } from '../carSchematics';
import type { SchematicData } from '../../../../playkit/render/schematicData';

export interface TitleCarStats {
  manufacturer: string;
  classLabel: string;
  engine: string;
  drivetrain: string;
  hp: number;
  torqueNm: number;
  topMph: number;
  weightKg: number;
  gripPct: number;
  aeroPct: number;
}
export interface TitleFacts { circuit: string; tag: string; lines: string[]; car: string; carId: string; paint: string; number?: number; route: { x: number; z: number }[]; stats?: TitleCarStats }
const esc = (t: string): string => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const ICE = '#59c6ff', EASE = 'cubic-bezier(.2,0,0,1)';
type View = 'side' | 'plan' | 'front';

function drawCar(d: SchematicData, view: View, w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas'), r = Math.min(2, devicePixelRatio || 1); c.width = w * r; c.height = h * r; c.style.cssText = `width:${w}px;height:${h}px;display:block`;
  const g = c.getContext('2d', { willReadFrequently: true })!, L = d.lines, px = (o: number): [number, number] => (view === 'side' ? [L[o + 2], L[o + 1]] : view === 'plan' ? [L[o + 2], L[o]] : [L[o], L[o + 1]]);
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let i = 0; i < L.length; i += 3) { const [x, y] = px(i); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const s = Math.min((w - 24) / (x1 - x0), (h - 24) / (y1 - y0)); g.scale(r, r); g.translate(w / 2 - (x0 + x1) / 2 * s, h / 2 + (y0 + y1) / 2 * s);
  g.beginPath(); for (let i = 0; i < L.length; i += 6) { const [ax, ay] = px(i), [bx, by] = px(i + 3); g.moveTo(ax * s, -ay * s); g.lineTo(bx * s, -by * s); }
  g.strokeStyle = 'rgba(70,170,255,.16)'; g.lineWidth = 4; g.stroke(); g.strokeStyle = 'rgba(150,215,255,.5)'; g.lineWidth = 0.9; g.stroke();
  return c;
}
function drawRoute(route: { x: number; z: number }[], w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas'), r = Math.min(2, devicePixelRatio || 1); c.width = w * r; c.height = h * r; c.style.cssText = `width:${w}px;height:${h}px;display:block`;
  const xs = route.map((p) => p.x), zs = route.map((p) => p.z), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs), s = Math.min((w - 20) / Math.max(1, x1 - x0), (h - 20) / Math.max(1, z1 - z0)), g = c.getContext('2d', { willReadFrequently: true })!;
  g.scale(r, r); g.translate(w / 2 - (x0 + x1) / 2 * s, h / 2 - (z0 + z1) / 2 * s); g.lineJoin = 'round'; g.beginPath(); route.forEach((p, i) => (i ? g.lineTo(p.x * s, p.z * s) : g.moveTo(p.x * s, p.z * s)));
  g.strokeStyle = 'rgba(255,140,0,.22)'; g.lineWidth = 8; g.stroke(); g.strokeStyle = '#ffb45e'; g.lineWidth = 2; g.stroke(); return c;
}

export class RaceTitles {
  readonly root = document.createElement('div');
  readonly from = performance.now();
  private gone = false;
  constructor(f: TitleFacts) {
    const W = Math.min(innerWidth * 0.62, 1040), H = W * 0.32;
    this.root.setAttribute('data-testid', 'race-titles');
    this.root.style.cssText = 'position:fixed;inset:0;z-index:45;overflow:hidden;color:#fff;font-family:Outfit,Inter,sans-serif;background:radial-gradient(120% 90% at 62% 46%,#0b1c33 0%,#060d1b 48%,#03060d 100%)';
    this.root.innerHTML = `<style>
@keyframes rtIn{from{opacity:0;transform:translate3d(-28px,0,0)}to{opacity:1;transform:none}}
@keyframes rtGrid{to{transform:translate3d(-60px,-60px,0)}}
@keyframes rtOpen{from{transform:translate3d(-101%,0,0)}to{transform:none}}
@keyframes rtHold{from{transform:translate3d(101%,0,0)}to{transform:none}}
@keyframes rtPen{0%{transform:translate3d(0,0,0);opacity:0}4%{opacity:1}96%{opacity:1}100%{transform:translate3d(var(--w),0,0);opacity:0}}
@keyframes rtScan{0%,12%{transform:translate3d(-12%,0,0);opacity:0}20%{opacity:.9}80%{opacity:.9}92%,100%{transform:translate3d(var(--w),0,0);opacity:0}}
@keyframes rtFact{0%{opacity:0;transform:translate3d(0,10px,0)}6%,30%{opacity:1;transform:none}36%,100%{opacity:0;transform:translate3d(0,-10px,0)}}
@keyframes rtDot{50%{opacity:.25}}
.rtWipe{overflow:hidden;position:relative}.rtWipe>div{overflow:hidden}
</style>
<div style="position:absolute;inset:-60px;will-change:transform;background-image:linear-gradient(rgba(89,198,255,.075) 1px,transparent 1px),linear-gradient(90deg,rgba(89,198,255,.075) 1px,transparent 1px);background-size:60px 60px;animation:rtGrid 7s linear infinite"></div>
<div style="position:absolute;left:4.4vw;top:6.4vh;display:flex;align-items:center;gap:12px;font:800 14px Outfit,sans-serif;letter-spacing:.24em;animation:rtIn .5s ${EASE} both"><span style="display:inline-flex;align-items:center;gap:8px;padding:6px 11px;background:#e8283c;border-radius:3px"><i style="width:8px;height:8px;border-radius:50%;background:#fff;animation:rtDot 1.2s infinite"></i>LIVE</span>APEX RACE DAY</div>
<div style="position:absolute;left:4.4vw;bottom:8vh;max-width:44vw"><div style="font:700 12px Outfit,sans-serif;letter-spacing:.32em;color:#ffb45e;animation:rtIn .6s .1s ${EASE} both">${esc(f.tag)}</div><div style="font:800 clamp(34px,4.4vw,74px) Outfit,sans-serif;line-height:1;margin:8px 0 14px;animation:rtIn .7s .18s ${EASE} both">${esc(f.circuit)}</div><div style="position:relative;height:28px">${f.lines.slice(0, 3).map((l, i) => `<div style="position:absolute;white-space:nowrap;font:500 17px Inter,sans-serif;color:rgba(255,255,255,.8);opacity:0;animation:rtFact 12s ${0.6 + i * 4}s infinite both">${esc(l)}</div>`).join('')}</div></div>
<div data-route style="position:absolute;right:4.4vw;bottom:8vh;animation:rtIn .9s .35s ${EASE} both"></div>
<div data-cars style="position:absolute;right:4.4vw;top:12vh;width:${W}px"></div>`;
    document.body.appendChild(this.root);
    if (f.route.length > 2) this.root.querySelector('[data-route]')!.appendChild(drawRoute(f.route, Math.min(300, innerWidth * 0.2), Math.min(210, innerHeight * 0.24)));
    void carSchematicFile(f.carId).then((d) => {
      if (!d || this.gone) return;
      const box = this.root.querySelector('[data-cars]') as HTMLElement;
      /** a drawing opened by its pen: the window slides one way, its contents the other, so the picture stands still while its edge moves */
      const pane = (v: View, w: number, h: number, delay: number, sec: number): string => { const id = `rt-${v}`; setTimeout(() => this.root.querySelector(`#${id}`)?.appendChild(drawCar(d, v, w, h)), 0);
        return `<div style="position:relative;width:${w}px;height:${h}px;--w:${w}px"><div style="overflow:hidden;width:100%;height:100%;will-change:transform;animation:rtOpen ${sec}s ${delay}s linear both"><div id="${id}" style="will-change:transform;animation:rtHold ${sec}s ${delay}s linear both"></div></div>
<div style="position:absolute;left:0;top:0;width:3px;height:100%;background:#fff;box-shadow:0 0 18px 5px ${ICE};will-change:transform;opacity:0;animation:rtPen ${sec}s ${delay}s linear both"></div>
<div style="position:absolute;left:0;top:0;width:12%;height:100%;background:linear-gradient(90deg,transparent,rgba(120,210,255,.22),transparent);will-change:transform;opacity:0;animation:rtScan 3.4s ${delay + sec}s linear infinite both"></div></div>`; };
      const st = f.stats;
      const bar = (label: string, pct: number, val: string): string => {
        const clamped = Math.max(8, Math.min(100, Math.round(pct)));
        return `<div style="display:flex;align-items:center;gap:10px;font:700 10px Outfit,sans-serif;letter-spacing:.18em;color:rgba(180,228,255,.88)"><span style="width:68px">${label}</span><div style="flex:1;height:5px;border-radius:3px;background:rgba(89,198,255,.16);overflow:hidden"><div style="width:${clamped}%;height:100%;background:linear-gradient(90deg,#2da4ff,#8be4ff);box-shadow:0 0 10px rgba(89,198,255,.75)"></div></div><span style="width:64px;text-align:right;color:#fff;letter-spacing:.1em">${val}</span></div>`;
      };
      const specsHtml = st ? `<div style="margin-top:12px;padding:12px 14px;border-radius:6px;background:rgba(7,19,38,.78);border:1px solid rgba(89,198,255,.32);box-shadow:0 10px 28px rgba(0,0,0,.35);animation:rtIn .65s 1.05s ${EASE} both">
<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:8px;font:700 11px Outfit,sans-serif;letter-spacing:.2em;color:#ffd166"><span>${esc(st.engine.toUpperCase())}</span><span>${esc(st.drivetrain)} · ${esc(st.classLabel)}</span></div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:7px 22px">
${bar('POWER', (st.hp / 1050) * 100, `${Math.round(st.hp)} HP`)}
${bar('TOP SPEED', (st.topMph / 245) * 100, `${Math.round(st.topMph)} MPH`)}
${bar('GRIP', st.gripPct, `${Math.round(st.gripPct)} / 100`)}
${bar('AERO', st.aeroPct, `${Math.round(st.weightKg)} KG`)}
</div></div>` : '';
      box.innerHTML = `${pane('side', W, H, 0.1, 1.5)}<div style="display:flex;gap:${W * 0.04}px;margin-top:10px">${pane('plan', W * 0.6, W * 0.29, 0.7, 1.4)}${pane('front', W * 0.36, W * 0.29, 1.3, 1.0)}</div>
<div style="display:flex;justify-content:space-between;margin-top:12px;font:700 12px Outfit,sans-serif;letter-spacing:.26em;color:${ICE};animation:rtIn .6s .9s ${EASE} both"><span>${esc(f.car.toUpperCase())}</span><span style="opacity:.7">${f.number ? `CAR ${f.number}` : ''}</span></div>${specsHtml}`;
    });
  }
  get seconds(): number { return (performance.now() - this.from) / 1000; }
  /** cut to the show */
  lift(): void { if (this.gone) return; this.gone = true; this.root.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(1.04)' }], { duration: 420, easing: 'ease-in', fill: 'forwards' }).onfinish = () => this.root.remove(); setTimeout(() => this.root.remove(), 1500); }
  drop(): void { this.gone = true; this.root.remove(); }
}
