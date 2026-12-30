// Heights a floor plan cannot give: how high the walls, doors and windows are, read off an elevation or a section.
// It looks for the ground or floor line, the shut-in rectangles that are doors and windows, and the next long level line above them.
import { areas, type Mask } from './ground';
export type HeightName = 'floor' | 'sill' | 'head' | 'door' | 'top';
export interface Heights { /** millimetres above the floor line */ sill?: number; head?: number; door?: number; top?: number; marks: Array<{ what: HeightName; y: number }> }

export function readHeights(ink: Mask, mm: number): Heights | null {
  const { w, h, on } = ink, skip = Math.max(2, 60 / mm); let x0 = w, x1 = 0; for (let i = 0; i < on.length; i++) if (on[i]) { const x = i % w; if (x < x0) x0 = x; if (x > x1) x1 = x; } if (x1 - x0 < 20) return null;
  // How far a level line reaches on each row, stepping over small breaks and a little unevenness.
  const reach = new Float32Array(h); for (let y = 1; y < h - 1; y++) { let run = 0, miss = 0, best = 0; for (let x = x0; x <= x1; x++) { const q = y * w + x; if (on[q] || on[q - w] || on[q + w]) { run += 1 + miss; miss = 0; if (run > best) best = run; } else if (++miss > skip) { run = 0; miss = 0; } } reach[y] = best / (x1 - x0); }
  const lines: Array<{ y: number; reach: number }> = []; for (let y = 1; y < h - 1; y++) if (reach[y] > 0.3 && reach[y] >= reach[y - 1] && reach[y] >= reach[y + 1]) { let e = y; while (e + 1 < h && reach[e + 1] === reach[y]) e++; const mid = (y + e) / 2 + 0.5, last = lines[lines.length - 1]; if (last && mid - last.y < 90 / mm) { if (reach[y] > last.reach) { last.y = mid; last.reach = reach[y]; } } else lines.push({ y: mid, reach: reach[y] }); y = e; }
  // Panes first, then the frames they make together.
  const a = areas(ink, 0); type R = [number, number, number, number]; let boxes: R[] = []; const rings: R[] = []; for (let i = 1; i < a.size.length; i++) { if (a.edge[i]) continue; const b = a.box[i], bw = b[2] - b[0] + 1, bh = b[3] - b[1] + 1; if (bw * mm > 60 && bh * mm > 80 && bw * mm < 3200 && bh * mm < 3600 && a.size[i] > 0) (a.size[i] / (bw * bh) > 0.82 ? boxes : rings).push([b[0], b[1], b[2] + 1, b[3] + 1]); }
  // A sash is often drawn as a thin ring round its panes: the ring is the frame.
  for (const r of rings) { let held = 0; for (const b of boxes) if (b[0] >= r[0] && b[1] >= r[1] && b[2] <= r[2] && b[3] <= r[3]) held += (b[2] - b[0]) * (b[3] - b[1]); if (held > 0.5 * (r[2] - r[0]) * (r[3] - r[1])) boxes.push(r); }
  const near = 130 / mm; for (let again = true; again;) { again = false; out: for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) { const p = boxes[i], q = boxes[j], gx = Math.max(p[0], q[0]) - Math.min(p[2], q[2]), gy = Math.max(p[1], q[1]) - Math.min(p[3], q[3]), n: R = [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[2], q[2]), Math.max(p[3], q[3])]; if (gx > near || gy > near || (gx > 0 && gy > 0) || (n[2] - n[0]) * mm > 3400 || (n[3] - n[1]) * mm > 3700) continue;
    // Two panes of one window share a side; a window and the siding beside it do not.
    const sameH = Math.abs(p[1] - q[1]) < near && Math.abs(p[3] - q[3]) < near, sameW = Math.abs(p[0] - q[0]) < near && Math.abs(p[2] - q[2]) < near, inside = gx < 0 && gy < 0; if (!(sameH || sameW || inside)) continue; boxes[i] = n; boxes.splice(j, 1); again = true; break out; } }
  boxes = boxes.filter(b => { const bw = (b[2] - b[0]) * mm, bh = (b[3] - b[1]) * mm; return bw > 380 && bw < 3400 && bh > 450 && bh < 3700; });
  // The floor: a long line with the most doors standing on it, else the lowest long line under everything.
  const low = lines.filter(l => l.reach > 0.45), feet = (y: number) => boxes.filter(b => Math.abs(b[3] - y) * mm < 260 && (b[3] - b[1]) * mm > 1700).length, floor = [...low].sort((p, q) => feet(q.y) - feet(p.y) || q.y - p.y)[0]; if (!floor) return null;
  const up = (y: number) => (floor.y - y) * mm, usual = (l: number[]) => { let best = 0, at: number | undefined; for (const v of l) { const near = l.filter(x => Math.abs(x - v) < 110); if (near.length > best) { best = near.length; at = near.reduce((s, x) => s + x, 0) / near.length; } } return at; };
  const doors = boxes.filter(b => Math.abs(b[3] - floor.y) * mm < 260 && up(b[1]) > 1700 && up(b[1]) < 3700), wins = boxes.filter(b => up(b[3]) > 260 && up(b[3]) < 1700 && up(b[1]) > 1200 && up(b[1]) < 3900), door = usual(doors.map(b => up(b[1]))), sill = usual(wins.map(b => up(b[3]))), head = usual(wins.filter(b => sill === undefined || Math.abs(up(b[3]) - sill) < 220).map(b => up(b[1]))), above = Math.max(head ?? 0, door ?? 0, 1900), top = [...lines].reverse().find(l => l.reach > 0.42 && up(l.y) > above + 130 && up(l.y) < 7000);
  const r = (v?: number) => (v === undefined ? undefined : Math.round(v / 5) * 5), marks: Heights['marks'] = [{ what: 'floor', y: floor.y }]; for (const [what, v] of [['sill', sill], ['head', head], ['door', door], ['top', top && up(top.y)]] as const) if (v !== undefined) marks.push({ what, y: floor.y - v / mm });
  return marks.length > 1 ? { sill: r(sill), head: r(head), door: r(door), top: r(top && up(top.y)), marks } : null;
}
