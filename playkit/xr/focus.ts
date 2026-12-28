/**
 * Focus field: detail follows where the player looks.
 *
 * Fixed foveation (renderer.xr.setFoveation) already softens the PIXELS at the lens edge. It saves no draws, triangles or
 * streaming. This is the other half: it tells a game how much DETAIL each object deserves right now, from the angle between
 * the object and the player's gaze. Games multiply their draw distance / LOD distance by the answer.
 *
 * Gaze: the head's forward direction, led a little by how fast the head is turning, so detail is already there when the view
 * arrives. Pass a real gaze direction to `update` on a device that shares eye tracking with the page (a Quest 3S cannot).
 *
 * Comfort rules, on purpose:
 *  - Detail comes up at once and goes down late (`holdMs`), so a glance back never shows a coarse object.
 *  - The first level below full only starts outside the lens' sharp area, and everything near is always full.
 *  - It only ever answers "how much detail". It never says "hide": culling stays with the game's own culler, which must keep
 *    a margin beyond the view.
 *
 * No game imports, no allocation per call, no three.js dependency.
 */

export interface Vec3Like { x: number; y: number; z: number }

export interface XrFocusOptions {
  /** Half angle that always gets full detail (degrees). */
  sharpDeg?: number;
  /** Half angle at which detail has fallen to `edgeDetail` (degrees); about where a headset's lenses end. */
  edgeDeg?: number;
  /** Detail at `edgeDeg` (0..1). */
  edgeDetail?: number;
  /** Detail behind the player (0..1). Kept above 0 so shadows, mirrors and quick turns still have something to show. */
  behindDetail?: number;
  /** Anything closer than this is always full: the cockpit, hands, the table (metres). */
  nearM?: number;
  /** How far ahead of a turning head the focus leads (seconds). */
  leadSec?: number;
  /** Largest lead (degrees), so a snap turn does not throw the focus past the view. */
  maxLeadDeg?: number;
  /** How long an object keeps its detail after focus has left it (milliseconds). */
  holdMs?: number;
}

export const XR_FOCUS_DEFAULTS: Required<XrFocusOptions> = {
  sharpDeg: 22, edgeDeg: 52, edgeDetail: 0.5, behindDetail: 0.3, nearM: 8, leadSec: 0.09, maxLeadDeg: 25, holdMs: 700,
};

const DEG = Math.PI / 180;
const smooth = (t: number): number => { const u = t < 0 ? 0 : t > 1 ? 1 : t; return u * u * (3 - 2 * u); };

/** Detail (0..1) for an angle from the gaze, in radians. */
export function focusDetailAt(angleRad: number, o: Required<XrFocusOptions> = XR_FOCUS_DEFAULTS): number {
  const sharp = o.sharpDeg * DEG, edge = o.edgeDeg * DEG;
  if (angleRad <= sharp) return 1;
  if (angleRad <= edge) return 1 + (o.edgeDetail - 1) * smooth((angleRad - sharp) / Math.max(1e-6, edge - sharp));
  return o.edgeDetail + (o.behindDetail - o.edgeDetail) * smooth((angleRad - edge) / Math.max(1e-6, Math.PI * 0.75 - edge));
}

interface Held { detail: number; until: number }

export class XrFocusField {
  readonly options: Required<XrFocusOptions>;
  /** Off = every object gets full detail (flat screens, menus, photo mode). */
  enabled = true;
  /** 0 = off .. 1 = as configured. A performance governor may move this; it never goes past the configured curve. */
  strength = 1;
  private px = 0; private py = 0; private pz = 0;
  private gx = 0; private gy = 0; private gz = -1;
  private hx = 0; private hy = 0; private hz = -1;
  private now = 0;
  private started = false;
  private readonly held = new Map<string | number, Held>();
  private sweepAt = 0;

  constructor(options: XrFocusOptions = {}) { this.options = { ...XR_FOCUS_DEFAULTS, ...options }; }

  /** Once a frame, before culling. `forward` is the head's (or the eyes') world direction. */
  update(eye: Vec3Like, forward: Vec3Like, nowMs: number): void {
    const len = Math.hypot(forward.x, forward.y, forward.z);
    if (!(len > 1e-6) || !Number.isFinite(eye.x + eye.y + eye.z + nowMs)) return;        // a lost pose keeps the last good focus
    const fx = forward.x / len, fy = forward.y / len, fz = forward.z / len;
    this.px = eye.x; this.py = eye.y; this.pz = eye.z;
    const dt = (nowMs - this.now) / 1000;
    this.now = nowMs;
    let lx = fx, ly = fy, lz = fz;
    if (this.started && dt > 0.001 && dt < 0.25) {
      // the turn since the last frame, carried on for leadSec along the same arc
      const dot = Math.min(1, Math.max(-1, this.hx * fx + this.hy * fy + this.hz * fz));
      const turned = Math.acos(dot);
      const lead = Math.min(this.options.maxLeadDeg * DEG, turned / dt * this.options.leadSec);
      if (turned > 1e-4 && lead > 1e-4) {
        // unit tangent of the arc at the new direction, pointing the way the head is going
        let tx = fx * dot - this.hx, ty = fy * dot - this.hy, tz = fz * dot - this.hz;
        const tl = Math.hypot(tx, ty, tz);
        if (tl > 1e-6) {
          tx /= tl; ty /= tl; tz /= tl;
          const c = Math.cos(lead), s = Math.sin(lead);
          lx = fx * c + tx * s; ly = fy * c + ty * s; lz = fz * c + tz * s;
        }
      }
    }
    this.hx = fx; this.hy = fy; this.hz = fz;
    this.gx = lx; this.gy = ly; this.gz = lz;
    this.started = true;
    if (nowMs > this.sweepAt) {                                                        // forget objects nobody has asked about
      this.sweepAt = nowMs + 5000;
      for (const [k, h] of this.held) if (h.until < nowMs) this.held.delete(k);
    }
  }

  /** Detail (0..1) an object of `radius` deserves this moment, with no memory. The angle is to its NEAREST edge, so a big building counts as soon as part of it is in focus. */
  detailNow(x: number, y: number, z: number, radius = 0): number {
    if (!this.enabled || !this.started || this.strength <= 0) return 1;
    const dx = x - this.px, dy = y - this.py, dz = z - this.pz;
    const d = Math.hypot(dx, dy, dz);
    if (d - radius <= this.options.nearM) return 1;
    const c = Math.min(1, Math.max(-1, (dx * this.gx + dy * this.gy + dz * this.gz) / d));
    const ang = Math.max(0, Math.acos(c) - Math.asin(Math.min(1, radius / d)));
    return 1 + (focusDetailAt(ang, this.options) - 1) * Math.min(1, this.strength);
  }

  /** The same with memory: up at once, down only after `holdMs` out of focus. `key` names the object (its id). */
  detail(key: string | number, x: number, y: number, z: number, radius = 0): number {
    const want = this.detailNow(x, y, z, radius);
    const h = this.held.get(key);
    if (!h) { this.held.set(key, { detail: want, until: this.now + this.options.holdMs }); return want; }
    if (want >= h.detail || this.now >= h.until) { h.detail = want; h.until = this.now + this.options.holdMs; }
    return h.detail;
  }

  /** After a teleport, a cut or a recentre: nothing on screen is remembered from the old place. */
  reset(): void { this.held.clear(); this.started = false; }
}
