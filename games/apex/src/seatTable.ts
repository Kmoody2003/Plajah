/**
 * A seat somewhere in the world with the Parlor and board games on its table: the train's window table (railRide/ride.ts) and the Blue Lantern booths
 * (musicVenues/booth.ts). The games are the app's own tables (/?venueTable=train|club) in a see-through layer over the live 3D view, so all of them play here exactly
 * as they do everywhere else, online matches included. This owns that layer, the seat's buttons, the line that says where you are, and looking round.
 */
export interface SeatHost {
  venue: 'train' | 'club'; canvas: HTMLElement;
  /** where the app's pages are served from ('' = this site) */
  appOrigin(): string;
  /** look round by this much (radians) */
  turn(yaw: number, pitch: number): void;
  /** say again where you are (`info`) */
  tell(): void;
  /** a button of the place's own, pressed on the table's page */
  act?(what: string): void;
}
export interface SeatButton { id: string; label: string; run: () => void; main?: boolean }

const BTN = 'font:700 13px Outfit,system-ui,sans-serif;color:#fff;background:rgba(18,6,28,.62);border:1px solid rgba(255,255,255,.2);border-radius:999px;padding:10px 16px;min-height:42px;cursor:pointer;backdrop-filter:blur(10px);white-space:nowrap';

export class SeatTable {
  frame: HTMLIFrameElement | null = null;
  /** the game is put aside to look at the view */
  aside = false;
  /** the games' page is up on the table */
  laid = false;
  /** a drag on the view is going on */
  moving = false;
  private hud: HTMLElement | null = null; private line!: HTMLElement; private fade: HTMLElement | null = null; private off: (() => void)[] = [];
  constructor(private readonly h: SeatHost) {}
  get playing(): boolean { return !!this.frame && !this.aside; }
  get dark(): boolean { return this.fade?.style.opacity === '1'; }
  black(on: boolean): void { if (this.fade) this.fade.style.opacity = on ? '1' : '0'; }

  open(game = ''): void {
    if (this.frame) { this.setAside(false); return; }
    const f = document.createElement('iframe'); f.src = `${this.h.appOrigin()}/?venueTable=${this.h.venue}${game ? `&game=${encodeURIComponent(game)}` : ''}`; f.title = 'The games on your table'; f.allow = 'autoplay; fullscreen; clipboard-write'; f.setAttribute('allowtransparency', 'true');
    f.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;background:transparent;color-scheme:normal;z-index:8990;opacity:0;transition:opacity .35s'; f.onload = () => { f.style.opacity = '1'; f.focus(); this.h.tell(); };
    document.body.appendChild(f); this.frame = f; this.aside = false; document.body.classList.add('seat-table'); if (this.hud) this.hud.style.display = 'none';
  }
  close(): void { document.body.classList.remove('seat-table'); this.frame?.remove(); this.frame = null; this.laid = false; this.aside = false; this.moving = false; if (this.hud) this.hud.style.display = 'flex'; }
  setAside(on: boolean): void { this.aside = on; this.frame?.contentWindow?.postMessage({ type: 'plajah-ride-aside', out: on }, '*'); }
  /** where you are, on the seat's own screen and on the table's; `act`: a button of the place's own to offer there */
  info(line: string, text: string, act: { id: string; label: string } | null = null): void {
    if (!this.hud) return;
    (this.line.firstElementChild as HTMLElement).textContent = line; (this.line.lastElementChild as HTMLElement).textContent = text;
    this.frame?.contentWindow?.postMessage({ type: 'plajah-ride-info', line, text, act }, '*');
  }
  /** a button's words; empty takes it off the screen */
  label(id: string, text: string): void { const b = this.hud?.querySelector<HTMLElement>(`[data-id="${id}"]`); if (b && b.textContent !== text) { b.textContent = text; b.style.display = text ? '' : 'none'; } }

  private heard = (e: MessageEvent): void => {
    if (!this.frame || e.source !== this.frame.contentWindow) return;
    const m = e.data as { type?: string; do?: string; dx?: number; dy?: number; out?: boolean } | null; if (m?.type !== 'plajah-ride') return;
    if (m.do === 'look' && Number.isFinite(m.dx) && Number.isFinite(m.dy)) { this.moving = true; this.h.turn(m.dx! * 0.0032, m.dy! * 0.0026); }
    else if (m.do === 'rest') this.moving = false; else if (m.do === 'close') this.close(); else if (m.do === 'aside') this.aside = !!m.out; else if (m.do === 'ready') { this.laid = true; this.h.tell(); } else if (m.do) this.h.act?.(m.do);
  };

  start(buttons: SeatButton[]): void {
    if (!document.getElementById('seatCss')) { const c = document.createElement('style'); c.id = 'seatCss'; c.textContent = 'body.seat-table #topActionBar, body.seat-table #apexSocialHud { display: none !important }'; document.head.append(c); }
    const h = document.createElement('div'); h.style.cssText = 'position:fixed;inset:0;z-index:8980;display:flex;flex-direction:column;justify-content:space-between;pointer-events:none;font-family:Outfit,system-ui,sans-serif;color:#fff;padding:max(16px,env(safe-area-inset-top)) 18px max(18px,env(safe-area-inset-bottom))';
    const info = document.createElement('div'); info.style.cssText = 'align-self:flex-start;padding:10px 18px;border-radius:20px;background:rgba(18,6,28,.62);border:1px solid rgba(255,255,255,.16);backdrop-filter:blur(10px)'; info.innerHTML = '<div style="font:800 15px Outfit,system-ui,sans-serif"></div><div style="font:500 13px Outfit,system-ui,sans-serif;opacity:.86;margin-top:2px;font-variant-numeric:tabular-nums"></div>';
    const row = document.createElement('div'); row.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;justify-content:center;pointer-events:auto;align-self:center';
    for (const q of buttons) { const b = document.createElement('button'); b.type = 'button'; b.dataset.id = q.id; b.textContent = q.label; b.style.cssText = BTN + (q.main ? ';background:linear-gradient(135deg,#6B0099,#D40055);border-color:transparent;padding:10px 22px' : ''); if (!q.label) b.style.display = 'none'; b.onclick = () => { b.blur(); q.run(); }; row.append(b); }
    h.append(info, row); const fade = document.createElement('div'); fade.style.cssText = 'position:fixed;inset:0;background:#050307;opacity:0;pointer-events:none;transition:opacity .28s;z-index:8970';
    document.body.append(fade, h); this.hud = h; this.line = info; this.fade = fade;
    let drag = false; const cv = this.h.canvas, down = (): void => { drag = true; }, up = (): void => { drag = false; }, move = (e: PointerEvent): void => { if (drag) this.h.turn(e.movementX * 0.0032, e.movementY * 0.0026); };
    cv.addEventListener('pointerdown', down); addEventListener('pointerup', up); addEventListener('pointermove', move); addEventListener('message', this.heard);
    this.off.push(() => cv.removeEventListener('pointerdown', down), () => removeEventListener('pointerup', up), () => removeEventListener('pointermove', move), () => removeEventListener('message', this.heard));
    document.exitPointerLock?.();
  }
  stop(): void { this.close(); this.off.forEach((f) => f()); this.off = []; this.hud?.remove(); this.fade?.remove(); this.hud = this.fade = null; }
}
