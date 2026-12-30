// Reads the level and upright walls off a scanned plan, whether they are filled in, hatched, or two parallel lines.
// allWalls.ts adds curves and other angles. What it returns is a proposal: a person looks at it over the sheet and keeps,
// drops or fixes each wall before anything is added to the drawing.
import { areas, distance, grow, mask, open, thin, type Mask, type P } from './ground';
import { kindOf, type OpeningKind } from './openings';

export interface FoundOpening { /** Along the wall from a, to the middle. */ at: number; width: number; kind: OpeningKind; /** false when the sheet leaves room for doubt */ sure?: boolean }
export interface FoundWall { a: P; b: P; /** For a curved wall, the middle of its curve. Openings are then measured round the curve. */ via?: P; thick: number; openings: FoundOpening[] }
export interface WallSizes { /** Pixels. */ thinnest: number; thickest: number; /** The widest gap still taken for a door or window. */ gap: number }

/** Sizes to look for, from the length of one pixel in millimetres. */
export const wallSizes = (mm: number): WallSizes => ({ thinnest: Math.max(2.5, 80 / mm), thickest: 900 / mm, gap: 2000 / mm });

/** Fill hatching and the space between a wall's two faces: any shut-in white strip no wider than a wall. */
export function solidWalls(ink: Mask, s: WallSizes): Mask {
  const white = areas(ink, 0), d = distance(ink, 1), wide = new Float32Array(white.size.length), out: Mask = { ...ink, on: ink.on.slice() };
  for (let i = 0; i < d.length; i++) { const l = white.label[i]; if (l && d[i] > wide[l]) wide[l] = d[i]; }
  // A strip, not a stair tread or a letter: long for its width, or a small cell between hatch lines.
  const fill = white.size.map((n, l) => l > 0 && !white.edge[l] && wide[l] * 2 <= s.thickest && (wide[l] * 2 < s.thinnest * 0.9 || n / (4 * wide[l] * wide[l]) > 3.5));
  for (let i = 0; i < d.length; i++) if (fill[white.label[i]]) out.on[i] = 1;
  // Strips side by side make a block thicker than any wall: rafters, decking, a tiled floor. Take those back out.
  const deep = distance(out, 0), half = s.thickest / 2 * 1.1; if (deep.some((v, i) => v > half && fill[white.label[i]])) { const far = new Float32Array(white.size.length); for (let i = 0; i < d.length; i++) { const l = white.label[i]; if (fill[l] && deep[i] > far[l]) far[l] = deep[i]; } for (let i = 0; i < d.length; i++) { const l = white.label[i]; if (fill[l] && far[l] > half * 0.6) out.on[i] = 0; } }
  // Where walls are speckled, an empty shut-in strip is a window, so only the speckle counts.
  const dots = speckled(ink, s); if (dots) { let n = 0; for (let i = 0; i < d.length; i++) n += dots.on[i]; const only = n > s.thinnest * s.gap * 12; for (let i = 0; i < d.length; i++) out.on[i] = dots.on[i] || (only ? ink.on[i] : out.on[i]); } return out;
}
/** Walls shown by speckling (concrete, plaster, earth) rather than hatching: patches where small dots crowd together. */
function speckled(ink: Mask, s: WallSizes): Mask | null {
  const { w, h } = ink, a = areas(ink, 1), at: P[] = [], cell = 8, W = Math.ceil(w / cell), grid = new Map<number, number[]>(); a.size.forEach((n, l) => { const b = a.box[l]; if (!l || n > 9 || b[2] - b[0] > 3 || b[3] - b[1] > 3) return; const p: P = [(b[0] + b[2] + 1) / 2, (b[1] + b[3] + 1) / 2], k = Math.floor(p[1] / cell) * W + Math.floor(p[0] / cell), g = grid.get(k); if (g) g.push(at.length); else grid.set(k, [at.length]); at.push(p); }); if (at.length < 200) return null;
  const near = (i: number, r: number, f: (j: number, dx: number, dy: number) => void) => { const [x, y] = at[i], c = Math.ceil(r / cell), gx = Math.floor(x / cell), gy = Math.floor(y / cell); for (let v = gy - c; v <= gy + c; v++) for (let u = gx - c; u <= gx + c; u++) if (u >= 0 && u < W) for (const j of grid.get(v * W + u) ?? []) if (j !== i) { const dx = at[j][0] - x, dy = at[j][1] - y; if (dx * dx + dy * dy <= r * r) f(j, dx, dy); } };
  // A thin line that scanned badly is a row of dots, and each points at the next one along. In speckle they point every way.
  const c2 = new Float32Array(at.length), s2 = new Float32Array(at.length), has = new Uint8Array(at.length); at.forEach((_, i) => { const l: Array<[number, number, number]> = []; near(i, 8, (_j, dx, dy) => l.push([dx * dx + dy * dy, dx, dy])); l.sort((p, q) => p[0] - q[0]); for (const [d, dx, dy] of l.slice(0, 2)) { c2[i] += (dx * dx - dy * dy) / d / 2; s2[i] += 2 * dx * dy / d / 2; } has[i] = l.length > 1 ? 1 : 0; });
  const only = mask(w, h); let kept = 0; at.forEach((p, i) => { if (!has[i]) return; let c = c2[i], q = s2[i], n = 1; near(i, 12, j => { if (has[j]) { c += c2[j]; q += s2[j]; n++; } }); if (n < 8 || Math.hypot(c, q) / n > 0.42) return; only.on[Math.floor(p[1]) * w + Math.floor(p[0])] = 1; kept++; }); if (kept < 200) return null;
  // Dots no further apart than about 180 mm run together, and no further out than the last dot.
  const r = s.gap * 0.045, core = open(thin(grow(only, r), r * 0.85), s.thinnest * 0.7), wide = grow(open(core, s.thickest * 0.6), 4); for (let i = 0; i < core.on.length; i++) if (wide.on[i]) core.on[i] = 0; // lawns, paving and floors
  return core;
}
/** How long the run of ink through each pixel is, along one direction. */
function runs(m: Mask, across: boolean): Uint16Array { const { w, h, on } = m, out = new Uint16Array(w * h), N = across ? w : h, M = across ? h : w, ix = (i: number, j: number) => (across ? j * w + i : i * w + j); for (let j = 0; j < M; j++) for (let i = 0; i < N;) { if (!on[ix(i, j)]) { i++; continue; } let e = i; while (e < N && on[ix(e, j)]) e++; for (let k = i; k < e; k++) out[ix(k, j)] = Math.min(65535, e - i); i = e; } return out; }
/** Runs along one direction at least `least` long, as boxes. */
function bars(m: Mask, across: boolean, least: number, thickest: number): Array<{ from: number; to: number; lo: number; hi: number; fill: number }> {
  const { w, h, on } = m, across1 = runs(m, across), over = runs(m, !across), keep = mask(w, h), N = across ? w : h, M = across ? h : w, ix = (i: number, j: number) => (across ? j * w + i : i * w + j);
  // A pixel belongs to a wall running this way if ink reaches further this way than across; corners belong to both.
  for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) { const q = ix(i, j); if (on[q] && across1[q] >= least && (across1[q] >= over[q] * 1.5 || across1[q] > thickest * 1.15)) keep.on[q] = 1; }
  const a = areas(keep, 1); return a.box.slice(1).map((b, k) => { const [from, to, lo, hi] = across ? [b[0], b[2] + 1, b[1], b[3] + 1] : [b[1], b[3] + 1, b[0], b[2] + 1]; return { from, to, lo, hi, fill: a.size[k + 1] / ((to - from) * (hi - lo)) }; });
}

export function findWalls(ink: Mask, s: WallSizes, more: { inked?: boolean; /** the walls already filled in */ full?: Mask } = {}): FoundWall[] {
  // Plans with walls inked solid need no filling in, and filling would close their windows.
  const black = open(ink, s.thinnest / 2 - 0.5), dark = open(ink, s.thinnest * 0.72).on.reduce((a, x) => a + x, 0), inked = more.inked ?? dark > s.thinnest * s.gap * 4, full = more.full ?? (inked ? ink : solidWalls(ink, s)), body = inked && !more.full ? black : open(full, s.thinnest / 2 - 0.5), raw: Array<{ across: boolean; from: number; to: number; mid: number; thick: number }> = [];
  for (const across of [true, false]) {
    const ix = (i: number, j: number) => (across ? j * ink.w + i : i * ink.w + j);
    for (const b of bars(body, across, s.thinnest * 3, s.thickest)) {
      // The usual thickness along the bar, so a chimney or a corner does not make the whole wall fat.
      const col: number[] = [], mids: number[] = []; for (let i = b.from; i < b.to; i++) { let n = 0, sum = 0; for (let j = b.lo; j < b.hi; j++) if (body.on[ix(i, j)]) { n++; sum += j + 0.5; } if (n) { col.push(n); mids.push(sum / n); } }
      const med = (l: number[]) => [...l].sort((x, y) => x - y)[l.length >> 1], thick = med(col); if (!thick || thick > s.thickest || thick < s.thinnest * 0.95 || b.to - b.from < thick * 1.6 || b.to - b.from < s.thinnest * 3) continue;
      const close = mids.filter((_, i) => Math.abs(col[i] - thick) <= Math.max(1.5, thick * 0.25)); if (close.length < col.length * 0.45) continue; const mid = med(close);
      // A slanted or curved wall crosses these rows at a drift. Leave it for the stage that reads those.
      const n = mids.length, q = Math.max(1, n >> 2), m0 = med(mids.slice(0, q)), m1 = med(mids.slice(q, n - q)), m2 = med(mids.slice(n - q)); if (n > 12 && ((Math.abs(m2 - m0) > Math.max(2.5, thick * 0.3) && Math.abs(m2 - m0) > n * 0.75 * 0.045) || ((m0 - m1) * (m2 - m1) > 0 && Math.min(Math.abs(m0 - m1), Math.abs(m2 - m1)) > Math.max(1.6, thick * 0.12)))) continue;
      // A wall that runs on into a curve: stop where it starts to bend away.
      let i0 = 0, i1 = n - 1; const bends = (i: number) => Math.abs(mids[i] - mid) > Math.max(1.6, thick * 0.14) && col[i] < thick * 1.7; while (i0 < i1 && bends(i0)) i0++; while (i1 > i0 && bends(i1)) i1--; if (i0 < 4) i0 = 0; if (n - 1 - i1 < 4) i1 = n - 1;
      raw.push({ across, from: b.from + i0, to: b.to - (n - 1 - i1), mid, thick });
    }
  }
  // How much of a wall's thickness is filled at one step along it.
  const filled = (across: boolean, mid: number, thick: number, i: number) => { const half = thick * (inked ? 0.42 : 0.5), a = Math.max(0, Math.floor(mid - half)), b = Math.min(across ? ink.h : ink.w, Math.ceil(mid + half)); let n = 0; for (let j = a; j < b; j++) n += full.on[across ? j * ink.w + i : i * ink.w + j]; return n / Math.max(1, b - a); };
  /** The widest unfilled stretch between two places on a wall: short piers between windows still count as wall. */
  const widest = (across: boolean, mid: number, thick: number, from: number, to: number) => { let run = 0, most = 0; for (let i = Math.max(0, Math.floor(from)); i < to; i++) { run = filled(across, mid, thick, i) < 0.78 ? run + 1 : 0; if (run > most) most = run; } return most; };
  // Join pieces of one wall across doors and windows.
  const joined: typeof raw = [];
  for (const across of [true, false]) {
    const l = raw.filter(r => r.across === across).sort((a, b) => a.from - b.from), used = new Set<number>();
    l.forEach((r, i) => { if (used.has(i)) return; const cur = { ...r }; let grew = true; while (grew) { grew = false; for (let j = i + 1; j < l.length; j++) { const n = l[j]; if (used.has(j) || Math.abs(n.mid - cur.mid) > Math.max(2, Math.min(cur.thick, n.thick) * 0.4) || Math.max(n.thick, cur.thick) > Math.min(n.thick, cur.thick) * 1.7) continue; const g = n.from - cur.to; if (n.to <= cur.to || (g > s.gap && widest(across, cur.mid, Math.min(cur.thick, n.thick), cur.to, n.from) > s.gap)) continue; const a = cur.to - cur.from, b = n.to - n.from; cur.mid = (cur.mid * a + n.mid * b) / (a + b); cur.thick = (cur.thick * a + n.thick * b) / (a + b); cur.to = n.to; used.add(j); grew = true; break; } } joined.push(cur); });
  }
  // Bring ends to the middle of the wall they run into, so corners meet.
  const meet = joined.map(r => { const end = (e: number) => { let best = e, d = Infinity; for (const q of joined) { if (q.across === r.across) continue; const reach = q.thick / 2 + Math.max(3, q.thick * 0.6); if (r.mid < q.from - reach || r.mid > q.to + reach) continue; const x = Math.abs(q.mid - e); if (x <= reach + 1 && x < d) { d = x; best = q.mid; } } 
      // A door right beside the crossing wall leaves only a stub there: carry the wall on to it.
      if (d === Infinity) for (const q of joined) { if (q.across === r.across || r.mid < q.from - q.thick || r.mid > q.to + q.thick) continue; const way = q.mid > e ? 1 : -1; if ((e === r.from) !== (way < 0)) continue; const x = Math.abs(q.mid - e), stub = Math.round(q.mid - way * (q.thick / 2 + s.thinnest * 0.6)); if (x < d && x < s.gap * 1.4 + q.thick && x > q.thick && filled(r.across, r.mid, r.thick, stub) > 0.8) { d = x; best = q.mid; } }
      return best; }; return { ...r, from: end(r.from), to: end(r.to) }; });
  // Alone and short: furniture, a letter, a piece of the title.
  const touches = (r: typeof meet[0]) => meet.some(q => q.across !== r.across && r.mid >= q.from - 2 && r.mid <= q.to + 2 && q.mid >= r.from - 2 && q.mid <= r.to + 2);
  return meet.filter(r => r.to - r.from > r.thick * 1.5 && (touches(r) || r.to - r.from > s.gap * 1.2)).filter((r, _, l) => {
    // A short stub with a loose end is a chimney breast or a cupboard side.
    const held = (e: number) => l.some(q => q.across !== r.across && Math.abs(q.mid - e) < 1.5); return r.to - r.from > s.gap * 0.65 || (held(r.from) && held(r.to) && r.to - r.from > s.gap * 0.55);
  // A face or a sill drawn just outside a wall belongs to that wall.
  }).filter((r, _, l) => { const t = l.map(q => q.thick).sort((a, b) => a - b)[l.length >> 1]; /* a stair rail */ return r.thick > t * 0.45 || r.to - r.from > s.gap * 2.5; }).filter((r, _, l) => !l.some(q => q !== r && q.across === r.across && q.to - q.from > r.to - r.from && Math.abs(q.mid - r.mid) < q.thick && r.from > q.from - 2 && r.to < q.to + 2)).map(r => {
    // Doors and windows: stretches where the wall's own thickness is not filled, measured on the drawing itself.
    const holes: Array<[number, number]> = [];
    for (let i = Math.floor(r.from), from = -1; i <= r.to; i++) { const slim = i < r.to - 1 && filled(r.across, r.mid, r.thick, i) < 0.78; if (slim && from < 0) from = i; if (!slim && from >= 0) { const w = i - from; if (w > s.gap * 0.22 && w <= s.gap * 1.1 && from > r.from + r.thick * 0.4 && i < r.to - r.thick * 0.4) holes.push([from, i]); from = -1; } }
    const openings = holes.map(([x0, x1]): FoundOpening => {
      return { at: (x0 + x1) / 2 - r.from, width: x1 - x0, ...kindOf(ink, (a, o) => (r.across ? [a, r.mid + o] : [r.mid + o, a]), x0, x1, r.thick / 2) };
    }).filter(o => o.at - o.width / 2 > 0 && o.at + o.width / 2 < r.to - r.from);
    return { a: r.across ? [r.from, r.mid] : [r.mid, r.from], b: r.across ? [r.to, r.mid] : [r.mid, r.to], thick: r.thick, openings } as FoundWall;
  });
}
