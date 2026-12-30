// What a gap in a wall is. A window is drawn as lines running along the wall through the gap; a door has a leaf standing
// out from one side of the gap, usually with the quarter circle it swings through. A gap with neither is just a gap.
import type { Mask, P } from './ground';
export type OpeningKind = 'door' | 'window' | 'opening';
/** `at` turns a place on the wall (along, across from its middle) into a pixel, so walls at any angle and curves all work. */
export function kindOf(ink: Mask, at: (s: number, o: number) => P, s0: number, s1: number, half: number): { kind: OpeningKind; sure: boolean } {
  const { w, h, on } = ink, dot = (p: P) => { const x = Math.floor(p[0]), y = Math.floor(p[1]); return x >= 0 && y >= 0 && x < w && y < h ? on[y * w + x] : 0; }, near = (p: P) => { for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (dot([p[0] + i, p[1] + j])) return true; return false; }, L = s1 - s0;
  let lines = 0, was = false; for (let o = -half; o <= half; o += 0.5) { let n = 0, all = 0; for (let s = s0 + 0.5; s < s1; s++) { all++; n += dot(at(s, o)); } const now = n > all * 0.75; if (now && !was) lines++; was = now; }
  let arc = 0, leaf = 0; const share = (n: number, f: (t: number) => boolean) => { let k = 0; for (let i = 0; i < n; i++) if (f((i + 0.5) / n)) k++; return k / n; };
  // One leaf the width of the gap, or a pair of half that. Hinged at either jamb, on either face or in the middle.
  for (const r0 of L > 30 ? [L, L / 2] : [L]) for (const end of [0, 1]) for (const side of [-1, 1]) for (const base of [side * half, 0]) {
    const j = end ? s1 : s0, way = end ? -1 : 1; for (const f of [0.92, 1, 1.08]) { const r = r0 * f, steps = Math.max(12, Math.round(r * 0.8)); arc = Math.max(arc, share(steps, t => { const a = (0.2 + t * 1.2); return near(at(j + way * Math.cos(a) * r, base + side * Math.sin(a) * r)); }) * (r0 === L ? 1 : 0.95)); }
    for (const a of [Math.PI / 2, Math.PI / 4, Math.PI / 6, Math.PI / 3]) for (const nudge of [-1.5, 0, 1.5]) { const p = (t: number, off: number) => at(j + nudge + way * (Math.cos(a) * t - Math.sin(a) * off), base + side * (Math.sin(a) * t + Math.cos(a) * off)), reach = r0 * 0.85, from = Math.max(3, base ? 3 : half + 3) / reach, line = share(Math.max(10, Math.round(reach)), t => !!near(p((from + t * (1 - from)) * reach, 0))); if (line < 0.85) continue;
      // Not a wall or a stair standing there: paper on both sides of it, and it stops about where a leaf would.
      const clear = Math.max(5, half * 0.8), air = share(12, t => !near(p((0.3 + t * 0.6) * reach, clear)) && !near(p((0.3 + t * 0.6) * reach, -clear))), on = share(8, t => near(p(r0 * (1.25 + t * 0.5), 0))); if (air > 0.7 && on < 0.6) leaf = Math.max(leaf, line); }
  }
  if (arc > 0.72 && L > 6) return { kind: 'door', sure: arc > 0.82 || leaf > 0 }; if (lines > 1) return { kind: 'window', sure: !leaf }; if (leaf) return { kind: 'door', sure: !lines }; if (lines) return { kind: 'window', sure: false }; return { kind: 'opening', sure: false };
}
