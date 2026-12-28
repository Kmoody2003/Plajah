/**
 * A game's own menus, hanging in the air around the player in a VR session. Nothing has to be made twice: every part of the page that is showing (a card, a
 * wallet, a briefing, the settings) becomes a panel of its own, placed round the player where it sits on the page, sharp because the headset draws it
 * itself, and pressed by pointing a controller at it. What a press does is what a click on the page does.
 */
import * as THREE from 'three';
import { clear, paintPage, setOnPicture } from './pagePainter';

type Quad = XRLayer & { transform: XRRigidTransform; destroy(): void; needsRedraw?: boolean };
type Binding = { createQuadLayer(init: object): Quad; getSubImage(layer: XRLayer, frame: XRFrame): { colorTexture: WebGLTexture; viewport: XRViewport } };
interface Panel { el: HTMLElement; key: string; layer: Quad; canvas: HTMLCanvasElement; box: DOMRect; at: THREE.Vector3; q: THREE.Quaternion; /** where it hangs before the menu follows the head */ yaw: number; pitch: number; far: number; w: number; h: number; dirty: boolean; live: boolean; paintedAt: number; until: number }
export interface Pointer { hand: string; from: THREE.Vector3; to: THREE.Vector3; pressed: boolean; scroll: number }

export interface FloatingPageOptions {
  /** never shown (the game's own picture, vignettes) */
  skip?: (e: HTMLElement) => boolean;
  /** while this returns elements, only they show (a loading picture: what waits behind it stays away) */
  only?: () => HTMLElement[] | null;
  /** while this returns elements, they hang together as one glass ahead (a racing HUD) and nothing else shows */
  glass?: () => HTMLElement[] | null;
  /** degrees the page's width and height are spread over */
  wide?: number; high?: number;
}

const PRESS = 'button, a[href], input, select, textarea, label, summary, [role="button"], [tabindex]';
const shows = (e: HTMLElement, s: CSSStyleDeclaration, b: DOMRect): boolean => s.display !== 'none' && s.visibility !== 'hidden' && +s.opacity >= 0.05 && b.width >= 3 && b.height >= 3 && b.right > 0 && b.bottom > 0 && b.left < innerWidth && b.top < innerHeight;
const paints = (e: HTMLElement, s: CSSStyleDeclaration): boolean => !clear(s.backgroundColor) || s.backgroundImage !== 'none' || parseFloat(s.borderTopWidth) > 0 || /^(canvas|img|svg|video)$/i.test(e.tagName) || [...e.childNodes].some((n) => n.nodeType === 3 && !!n.textContent!.trim());

/** the separate things on a page: down through what only holds other things, stopping at what is seen */
export function pageItems(root: HTMLElement, skip: (e: HTMLElement) => boolean): HTMLElement[] {
  const out: HTMLElement[] = [], room = innerWidth * innerHeight;
  const go = (e: HTMLElement): void => {
    if (skip(e)) return; const s = getComputedStyle(e), b = e.getBoundingClientRect();
    if (!shows(e, s, b)) { if (s.display !== 'none' && s.visibility !== 'hidden' && +s.opacity >= 0.05 && (b.width < 3 || b.height < 3)) for (const c of e.children) if (c instanceof HTMLElement) go(c); return; }
    const sheet = b.width * b.height > room * 0.85 && e.children.length > 0;                       // a tint behind a menu: the menu hangs in the air, the tint does not
    if (sheet || (!paints(e, s) && b.width * b.height > room * 0.1)) { for (const c of e.children) if (c instanceof HTMLElement) go(c); return; }
    if (s.pointerEvents === 'none' && b.width * b.height > room * 0.6 && !e.textContent!.trim()) return;                 // rain on the glass, a tint, a vignette: made to lie over a picture, not to hang in the air
    out.push(e);
  };
  for (const c of root.children) if (c instanceof HTMLElement && !/^(script|style|link)$/i.test(c.tagName)) go(c);
  return out;
}

/** how far a menu's panels reach to each side and up and down, radians */
export function menuSpan(panels: readonly { yaw: number; pitch: number; far: number; w: number; h: number }[]): { left: number; right: number; low: number; high: number } {
  const o = { left: -Infinity, right: Infinity, low: Infinity, high: -Infinity };
  for (const p of panels) { const w = p.w / 2 / p.far, h = p.h / 2 / p.far; o.left = Math.max(o.left, p.yaw + w); o.right = Math.min(o.right, p.yaw - w); o.low = Math.min(o.low, p.pitch - h); o.high = Math.max(o.high, p.pitch + h); }
  return o;
}
const DEG = Math.PI / 180;
/** where a menu that stays in view turns to next (yaw grows to the left) */
export function menuTurn(gaze: { yaw: number; pitch: number }, menu: { yaw: number; pitch: number }, span: ReturnType<typeof menuSpan>, going: boolean, ease: number, snap = false): { yaw: number; pitch: number; going: boolean } {
  const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a)), mid = (span.left + span.right) / 2, off = wrap(gaze.yaw - menu.yaw), past = off > span.left + 6 * DEG || off < span.right - 6 * DEG;
  const go = snap || past || (going && Math.abs(off - mid) > 2 * DEG);
  const want = Math.max(gaze.pitch - 8 * DEG - span.high, Math.min(gaze.pitch + 8 * DEG - span.low, 0));
  return { yaw: go ? menu.yaw + wrap(off - mid) * ease : menu.yaw, pitch: menu.pitch + (want - menu.pitch) * ease, going: go };
}

export class FloatingPage {
  private panels: Panel[] = [];
  private binding: Binding | null = null; private space: XRReferenceSpace | null = null;
  private readonly seen: MutationObserver;
  private scanAt = 0; private wasGlass = false;
  /** which way the whole menu has turned to stay in front of the player, and the point it hangs round */
  private yaw = 0; private pitch = 0; private readonly pivot = new THREE.Vector3(); private going = false; private snap = true; private last = 0;
  private hot: HTMLElement | null = null; private hotPanel: Panel | null = null; private readonly down = new Map<string, { el: HTMLElement; slide: HTMLInputElement | null }>();
  private readonly onScroll = (e: Event): void => this.touch(e.target as Node);
  /** where each hand's pointer meets a panel, for drawing a dot */
  readonly dots = new Map<string, THREE.Vector3>();
  /** the set of panels changed: the session's layers have to be handed over again */
  changed = false;
  error = '';

  constructor(private readonly gl: WebGL2RenderingContext, private readonly o: FloatingPageOptions, private readonly max = 12) {
    this.seen = new MutationObserver((list) => { for (const m of list) this.touch(m.target); });
    setOnPicture(() => { for (const p of this.panels) p.dirty = true; });
  }
  get layers(): XRLayer[] { return this.panels.map((p) => p.layer); }
  get count(): number { return this.panels.length; }

  open(session: XRSession, space: XRReferenceSpace): void {
    this.binding = new XRWebGLBinding(session, this.gl) as unknown as Binding; this.space = space; this.scanAt = 0;
    this.seen.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true, attributeFilter: ['style', 'class', 'src', 'value', 'hidden'] });
    addEventListener('scroll', this.onScroll, { capture: true, passive: true });
  }
  close(): void { this.seen.disconnect(); removeEventListener('scroll', this.onScroll, { capture: true }); this.panels = []; this.binding = null; this.dots.clear(); this.down.clear(); this.leave(); }
  /** hang everything afresh (the player turned round and asked for the view to be centred) */
  again(): void { this.scanAt = 0; for (const p of this.panels) this.drop(p); this.panels = []; this.changed = true; this.yaw = this.pitch = 0; this.pivot.set(0, 0, 0); this.going = false; this.snap = true; }

  private touch(n: Node): void { const now = performance.now(); for (const p of this.panels) if (p.el.contains(n) || n.contains(p.el)) { p.dirty = true; p.until = now + 450; } }     // and a little longer, for what eases into place
  private drop(p: Panel): void { try { p.layer.destroy(); } catch { /* gone with its session */ } }

  /** page place to a place round the player: `seat` is the head's place at the last centring, looking along -z */
  private hang(p: Panel, seat: THREE.Matrix4): void {
    const b = p.box, big = b.width * b.height > innerWidth * innerHeight * 0.16, d = this.wasGlass ? 2.1 : big ? 1.45 : 1.75;
    const k = Math.min((this.o.wide ?? 90) / innerWidth, (this.o.high ?? 56) / innerHeight) * (this.wasGlass ? 0.74 : 1) * Math.PI / 180;
    const yaw = -(b.left + b.width / 2 - innerWidth / 2) * k, pitch = -(b.top + b.height / 2 - innerHeight / 2) * k + (this.wasGlass ? 0 : 0.03);
    p.yaw = yaw; p.pitch = pitch; p.far = d; p.w = b.width * k * d; p.h = b.height * k * d; this.put(p, seat);
    (p.layer as unknown as { width: number; height: number }).width = p.w / 2; (p.layer as unknown as { height: number }).height = p.h / 2;    // WebXR takes half sizes
  }
  private put(p: Panel, seat: THREE.Matrix4): void {
    const yaw = p.yaw + this.yaw, pitch = p.pitch + this.pitch, d = p.far;
    p.at.set(-Math.sin(yaw) * Math.cos(pitch) * d, Math.sin(pitch) * d, -Math.cos(yaw) * Math.cos(pitch) * d).add(this.pivot);
    p.q.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
    const at = p.at.clone().applyMatrix4(seat), q = new THREE.Quaternion().setFromRotationMatrix(seat).multiply(p.q);
    p.layer.transform = new XRRigidTransform({ x: at.x, y: at.y, z: at.z }, { x: q.x, y: q.y, z: q.z, w: q.w });
  }

  /**
   * A menu never gets lost behind the player. Looking about inside it leaves it where it is; looking past its edge brings all of it round to the front.
   * Up and down it only trails: looking at the map on the floor, the menu waits at the top of the view.
   */
  private follow(seat: THREE.Matrix4, head: THREE.Matrix4, now: number): void {
    const dt = Math.min(0.1, (now - this.last) / 1000); this.last = now;
    if (!this.panels.length) return;
    let { yaw, pitch } = this; const at = new THREE.Vector3().setFromMatrixPosition(head), pivot = this.pivot.clone();
    if (this.wasGlass) { yaw = pitch = 0; pivot.set(0, 0, 0); this.snap = true; this.going = false; } else {
      const f = new THREE.Vector3(0, 0, -1).transformDirection(head), turned = menuTurn({ yaw: Math.atan2(-f.x, -f.z), pitch: Math.asin(Math.max(-1, Math.min(1, f.y))) }, { yaw, pitch }, menuSpan(this.panels), this.going, this.snap ? 1 : 1 - Math.exp(-dt * 7), this.snap);
      ({ yaw, pitch } = turned); this.going = turned.going;
      if (this.snap || pivot.distanceTo(at) > 0.25) pivot.lerp(at, this.snap ? 1 : 1 - Math.exp(-dt * 4));
      this.snap = false;
    }
    if (Math.abs(yaw - this.yaw) < 1e-4 && Math.abs(pitch - this.pitch) < 1e-4 && pivot.distanceToSquared(this.pivot) < 1e-7) return;
    this.yaw = yaw; this.pitch = pitch; this.pivot.copy(pivot); for (const p of this.panels) this.put(p, seat);
  }

  private scan(seat: THREE.Matrix4): void {
    const glass = this.o.glass?.() ?? null, isGlass = !!glass;
    if (isGlass !== this.wasGlass) { for (const p of this.panels) this.drop(p); this.panels = []; this.wasGlass = isGlass; this.changed = true; this.leave(); }
    let items = isGlass ? [document.body] : this.o.only?.() ?? pageItems(document.body, (e) => e.dataset.xr === 'skip' || !!this.o.skip?.(e));
    if (items.length > this.max) items = items.map((e, i) => ({ e, i, a: e.offsetWidth * e.offsetHeight })).sort((x, y) => y.a - x.a).slice(0, this.max).sort((x, y) => x.i - y.i).map((x) => x.e);
    const keep: Panel[] = [];
    for (const el of items) {
      const full = isGlass ? new DOMRect(0, 0, innerWidth, innerHeight) : el.getBoundingClientRect(), m = isGlass ? 0 : 10;
      const box = new DOMRect(full.left - m, full.top - m, full.width + 2 * m, full.height + 2 * m), z = Math.min(1.6, 1400 / Math.max(box.width, box.height)), W = Math.ceil(box.width * z / 8) * 8, H = Math.ceil(box.height * z / 8) * 8, key = W + 'x' + H;
      let p = this.panels.find((q) => q.el === el && !keep.includes(q));
      if (p && p.key !== key) { this.drop(p); this.panels.splice(this.panels.indexOf(p), 1); p = undefined; }
      if (!p) {
        try {
          const layer = this.binding!.createQuadLayer({ space: this.space, transform: new XRRigidTransform({ x: 0, y: 0, z: -2 }), width: 0.5, height: 0.5, viewPixelWidth: W, viewPixelHeight: H, layout: 'mono' });
          (layer as unknown as { blendTextureSourceAlpha: boolean }).blendTextureSourceAlpha = true;
          const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
          p = { el, key, layer, canvas, box, at: new THREE.Vector3(), q: new THREE.Quaternion(), yaw: 0, pitch: 0, far: 0, w: 1, h: 1, dirty: true, live: isGlass || !!el.querySelector('canvas, video') || /^(canvas|video)$/i.test(el.tagName), paintedAt: 0, until: 0 };
        } catch (e) { this.error = String(e); continue; }
        this.changed = true;
      }
      if (p.box.left !== box.left || p.box.top !== box.top || p.far === 0) { p.box = box; p.dirty = true; this.hang(p, seat); }
      keep.push(p);
    }
    for (const p of this.panels) if (!keep.includes(p)) { this.drop(p); this.changed = true; if (p === this.hotPanel) this.leave(); }
    if (keep.some((p, i) => p !== this.panels[i])) this.changed = true;
    this.panels = keep;
  }

  /** Once a session frame. Paints one panel at most, so a busy page never holds up a frame for long. */
  frame(f: XRFrame, seat: THREE.Matrix4, head: THREE.Matrix4, now = performance.now()): void {
    if (!this.binding) return;
    if (now >= this.scanAt) { this.scanAt = now + (this.wasGlass ? 500 : 160); this.scan(seat); }
    this.follow(seat, head, now);
    let due: Panel | null = null;
    for (const p of this.panels) { if (now < p.until || (p.live && now - p.paintedAt > (this.wasGlass ? 110 : 200))) p.dirty = true; if (p.dirty && now - p.paintedAt > 60 && (!due || p.paintedAt < due.paintedAt)) due = p; }
    if (due) this.paint(due, f, now);
  }

  private paint(p: Panel, f: XRFrame, now: number): void {
    const c = p.canvas.getContext('2d')!, z = p.canvas.width / p.box.width;
    p.dirty = false; p.paintedAt = now;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, p.canvas.width, p.canvas.height); c.setTransform(z, 0, 0, p.canvas.height / p.box.height, -p.box.left * z, -p.box.top * p.canvas.height / p.box.height);
    if (this.wasGlass) for (const e of this.o.glass?.() ?? []) paintPage(c, e); else paintPage(c, p.el, p === this.hotPanel && this.hot && (this.hot.matches(PRESS) || typeof this.hot.onclick === 'function') ? this.hot : null);
    c.globalAlpha = 1;
    const gl = this.gl, sub = this.binding!.getSubImage(p.layer, f), unit = gl.getParameter(gl.ACTIVE_TEXTURE), tex = gl.getParameter(gl.TEXTURE_BINDING_2D), flip = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL), pre = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL);
    gl.bindTexture(gl.TEXTURE_2D, sub.colorTexture); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    try { gl.texSubImage2D(gl.TEXTURE_2D, 0, sub.viewport.x, sub.viewport.y, gl.RGBA, gl.UNSIGNED_BYTE, p.canvas); } catch (e) { this.error = String(e); }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, pre); gl.activeTexture(unit); gl.bindTexture(gl.TEXTURE_2D, tex);
  }

  // ---------- pointing ----------
  private hit(ray: Pointer): { p: Panel; x: number; y: number; at: THREE.Vector3 } | null {
    let best: { p: Panel; x: number; y: number; at: THREE.Vector3 } | null = null, near = 6; const n = new THREE.Vector3(), v = new THREE.Vector3();
    for (const p of this.panels) {
      n.set(0, 0, 1).applyQuaternion(p.q); const down = ray.to.dot(n); if (down > -1e-3) continue;
      const t = v.copy(p.at).sub(ray.from).dot(n) / down; if (t <= 0 || t >= near) continue;
      const at = ray.from.clone().addScaledVector(ray.to, t), l = at.clone().sub(p.at).applyQuaternion(p.q.clone().invert());
      if (Math.abs(l.x) > p.w / 2 || Math.abs(l.y) > p.h / 2) continue;
      near = t; best = { p, x: p.box.left + (l.x / p.w + 0.5) * p.box.width, y: p.box.top + (0.5 - l.y / p.h) * p.box.height, at };
    }
    return best;
  }
  private send(e: Element, type: string, x: number, y: number, bubbles = true): void { const C = type.startsWith('pointer') ? PointerEvent : MouseEvent; e.dispatchEvent(new C(type, { bubbles, cancelable: true, view: window, clientX: x, clientY: y, button: 0, buttons: /down|move/.test(type) ? 1 : 0, ...(C === PointerEvent ? { pointerId: 77, pointerType: 'mouse', isPrimary: true } : {}) } as PointerEventInit)); }
  private leave(next: HTMLElement | null = null, x = 0, y = 0): void {
    const was = this.hot; if (was === next) return; this.hot = next;
    const up = (e: HTMLElement | null): HTMLElement[] => { const a: HTMLElement[] = []; for (let n = e; n; n = n.parentElement) a.push(n); return a; }, from = up(was), to = up(next);
    if (was) { this.send(was, 'pointerout', x, y); this.send(was, 'mouseout', x, y); for (const e of from) if (!to.includes(e)) { this.send(e, 'pointerleave', x, y, false); this.send(e, 'mouseleave', x, y, false); } }
    if (next) { this.send(next, 'pointerover', x, y); this.send(next, 'mouseover', x, y); for (const e of to.reverse()) if (!from.includes(e)) { this.send(e, 'pointerenter', x, y, false); this.send(e, 'mouseenter', x, y, false); } }
    if (this.hotPanel) this.hotPanel.dirty = true;
  }

  /** The controllers, in the seat's own space. Returns true when one of them is on a panel, so its sticks and trigger belong to the menu. */
  point(rays: readonly Pointer[]): boolean {
    if (this.wasGlass || !this.binding) { this.dots.clear(); return false; }
    let on = false, lead: { ray: Pointer; h: NonNullable<ReturnType<FloatingPage['hit']>>; el: HTMLElement } | null = null;
    for (const ray of rays) {
      const h = this.hit(ray), held = this.down.get(ray.hand);
      if (!h) { this.dots.delete(ray.hand); if (held && !ray.pressed) this.down.delete(ray.hand); continue; }
      on = true; this.dots.set(ray.hand, h.at);
      const under = document.elementsFromPoint(h.x, h.y).find((e) => h.p.el.contains(e)) as HTMLElement | undefined;
      let el = (under?.closest<HTMLElement>(PRESS) ?? under ?? h.p.el); if (!h.p.el.contains(el)) el = under ?? h.p.el;
      if (el === under && !el.matches(PRESS)) for (let n: HTMLElement | null = el; n && h.p.el.contains(n); n = n.parentElement) if (typeof n.onclick === 'function') { el = n; break; }     // a card that is pressed as a whole
      if (!lead || ray.pressed || ray.hand === 'right') lead = { ray, h, el };
      if (Math.abs(ray.scroll) > 0.2) for (let n: HTMLElement | null = el; n; n = n.parentElement) if (n.scrollHeight > n.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(n).overflowY)) { n.scrollTop += ray.scroll * 14; break; }
      if (ray.pressed && !held) {
        const slide = el instanceof HTMLInputElement && el.type === 'range' ? el : null; this.down.set(ray.hand, { el, slide });
        if (!slide) { this.send(el, 'pointerdown', h.x, h.y); this.send(el, 'mousedown', h.x, h.y); }
      } else if (!ray.pressed && held) {
        this.down.delete(ray.hand);
        if (held.slide) held.slide.dispatchEvent(new Event('change', { bubbles: true }));
        else { this.send(held.el, 'pointerup', h.x, h.y); this.send(held.el, 'mouseup', h.x, h.y); if (held.el === el) this.press(el); }
      }
      const slide = this.down.get(ray.hand)?.slide;
      if (slide) { const b = slide.getBoundingClientRect(), lo = +(slide.min || 0), hi = +(slide.max || 100); const v = String(lo + Math.max(0, Math.min(1, (h.x - b.left - 8) / (b.width - 16))) * (hi - lo)); if (slide.value !== v) { slide.value = v; slide.dispatchEvent(new Event('input', { bubbles: true })); this.touch(slide); } }
    }
    if (lead) { if (this.hotPanel !== lead.h.p) { if (this.hotPanel) this.hotPanel.dirty = true; this.hotPanel = lead.h.p; } this.leave(lead.el, lead.h.x, lead.h.y); this.send(lead.el, 'pointermove', lead.h.x, lead.h.y); } else this.leave();
    return on;
  }
  private press(e: HTMLElement): void {
    if (e instanceof HTMLSelectElement) { if (e.options.length) { e.selectedIndex = (e.selectedIndex + 1) % e.options.length; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); this.touch(e); } return; }   // its list can't open here: a press takes the next one
    if (e instanceof HTMLInputElement && /^(text|search|email|number|)$/.test(e.type)) e.focus();        // the headset brings up its own keyboard
    e.click(); this.touch(e);
  }
}
