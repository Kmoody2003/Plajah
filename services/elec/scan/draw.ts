// Draws a read circuit again on Plajah's own grid: each part near where it was, and wires found again so that exactly the
// same pins are joined. The result is always checked against what was read before anyone sees it.
import { compByKind, compDefaults, parseSi, rotPt, type Pt } from '../components';
import { netlist, nextRef, pinPos, type Circuit, type CPart, type CWire } from '../circuit';
import type { Scan, ScanPart } from './read';

const MAIN: Record<string, string> = { resistor: 'R', potentiometer: 'R', capacitor: 'C', electrolytic: 'C', inductor: 'L', battery: 'V', dcsupply: 'V', coincell: 'V' };
export function drawCircuit(scan: Scan, parts: ScanPart[], name: string): { circuit: Circuit; exact: boolean; open: string[] } {
  let best: { circuit: Circuit; exact: boolean; open: string[] } | null = null;
  for (const room of [1, 1.15, 1.35, 1.7, 2.2, 3]) { const first: number[] = []; for (let go = 0; go < 14; go++) { const r = attempt(scan, parts, name, room, first); if (r?.exact) return r; if (!best && r) best = r;  if (!r?.stuck || first[0] === r.stuck) break; const i = first.indexOf(r.stuck); if (i >= 0) first.splice(i, 1); first.unshift(r.stuck); } }
  if (!best) throw new Error('The parts could not be laid out. Try a clearer scan.'); return best;
}
function attempt(scan: Scan, read: ScanPart[], name: string, room: number, first: number[]): { circuit: Circuit; exact: boolean; open: string[]; stuck?: number } | null {
  const c: Circuit = { name, parts: [], wires: [], about: 'Read from a scanned diagram. Check it against the original.' }, k = room / scan.unit, open: string[] = [], pins: Array<{ part: CPart; name: string; at: Pt; net: number }> = [];
  for (const p of read) { const def = compByKind(p.kind); if (!def) continue; const params = compDefaults(def), key = MAIN[p.kind]; if (key && p.value) { const v = p.value.replace(/^(\d+)([RkKM])(\d+)$/, (_, a, u, b) => `${a}.${b}${u === 'R' ? '' : u}`).replace(/[FHVΩ]$/, '').replace('K', 'k').replace('µ', 'u'); if (parseSi(v) > 0) params[key] = key === 'V' ? parseSi(v) : v; }
    const at = rotPt([0, 0], 0), part: CPart = { id: `p${p.id}`, kind: p.kind, ref: '', x: Math.round(p.c[0] * k) + at[0], y: Math.round(p.c[1] * k) + at[1], rot: p.rot, params }; if (p.flip && !p.pins.some(q => q.out[0])) part.rot = (p.rot + 2) % 4;
    // Two parts never sit on the same spot.
    const spots = () => def.pins.map(q => pinPos(part, q.at)); for (let n = 0; n < 8 && (c.parts.some(o => o.x === part.x && o.y === part.y) || spots().some((s, i) => pins.some(q => q.at[0] === s[0] && q.at[1] === s[1] && q.net !== (p.pins.find(z => z.name === def.pins[i].name)?.net ?? -9)))); n++) { part.x += [1, -1, -1, 1][n % 4]; part.y += [0, 1, -1, -1][n % 4]; }
    part.ref = p.ref && !c.parts.some(o => o.ref === p.ref) ? p.ref : ''; c.parts.push(part); for (const q of def.pins) { const net = p.pins.find(z => z.name === q.name)?.net ?? -1; pins.push({ part, name: q.name, at: pinPos(part, q.at), net }); } }
  for (const p of c.parts) if (!p.ref) p.ref = nextRef(c, compByKind(p.kind)!.prefix);
  const groups = new Map<number, typeof pins>(); for (const p of pins) if (p.net > 0) groups.set(p.net, [...(groups.get(p.net) ?? []), p]); for (const p of pins) if (p.part.kind !== 'ground' && (p.net < 0 || groups.get(p.net)!.length < 2)) open.push(`${p.part.ref} ${p.name}`);
  const xs = pins.map(p => p.at[0]), ys = pins.map(p => p.at[1]); if (!xs.length) return null; const x0 = Math.min(...xs) - 6, y0 = Math.min(...ys) - 6, W = Math.max(...xs) - x0 + 7, H = Math.max(...ys) - y0 + 7, id = (p: Pt) => (p[1] - y0) * W + p[0] - x0;
  // Who is on each crossing point: a corner, end or pin (4), a level wire (1) or an upright one (2).
  const at: Array<Map<number, number>> = Array.from({ length: W * H }, () => new Map()), mark = (i: number, net: number, how: number) => at[i].set(net, (at[i].get(net) ?? 0) | how); pins.forEach((p, i) => mark(id(p.at), p.net > 0 ? p.net : -1000 - i, 4));
  const body = new Uint8Array(W * H); for (const p of c.parts) { const d = compByKind(p.kind)!, q = d.pins.map(z => pinPos(p, z.at)), a = Math.min(...q.map(z => z[0]), p.x), b = Math.max(...q.map(z => z[0]), p.x), e = Math.min(...q.map(z => z[1]), p.y), f = Math.max(...q.map(z => z[1]), p.y); for (let y = e; y <= f; y++) for (let x = a; x <= b; x++) body[id([x, y])] = 1; }
  // Wires like to run where they ran on the sheet.
  const like = new Map<number, Uint8Array>(); for (const s of scan.wires) { let m = like.get(s.net); if (!m) like.set(s.net, (m = new Uint8Array(W * H))); const a: Pt = [Math.round(s.a[0] * k), Math.round(s.a[1] * k)], b: Pt = [Math.round(s.b[0] * k), Math.round(s.b[1] * k)]; for (let y = a[1]; y <= b[1]; y++) for (let x = a[0]; x <= b[0]; x++) if (x >= x0 && y >= y0 && x < x0 + W && y < y0 + H) m[id([x, y])] = 1; }
  const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1]; let n = 0;
  const near = [...groups].map(([net, l]) => ({ net, l, size: Math.max(...l.map(p => p.at[0])) - Math.min(...l.map(p => p.at[0])) + Math.max(...l.map(p => p.at[1])) - Math.min(...l.map(p => p.at[1])) })).filter(g => g.l.length > 1).sort((a, b) => a.size - b.size); // a wire that got boxed in last time goes first
  near.sort((a, b) => (first.includes(a.net) ? first.indexOf(a.net) : 999) - (first.includes(b.net) ? first.indexOf(b.net) : 999));
  for (const { net, l } of near) { const tree = new Set([id(l[0].at)]), todo = new Set(l.slice(1).map(p => id(p.at)).filter(i => !tree.has(i))), mine = like.get(net);
    while (todo.size) { const path = route(tree, todo, net); if (!path) return { circuit: c, exact: false, open, stuck: net }; const pts = path.map((i): Pt => [i % W + x0, Math.floor(i / W) + y0]), bends = pts.filter((p, i) => !i || i === pts.length - 1 || (pts[i - 1][0] - p[0]) * (pts[i + 1][1] - p[1]) !== (pts[i - 1][1] - p[1]) * (pts[i + 1][0] - p[0])); c.wires.push({ id: `w${++n}`, pts: bends } as CWire);
      path.forEach((i, j) => { tree.add(i); todo.delete(i); const p = pts[j], a = pts[j - 1], b = pts[j + 1]; mark(i, net, !a || !b || (a[0] !== b[0] && a[1] !== b[1]) ? 4 : a[0] !== p[0] ? 1 : 2); }); }
    function route(from: Set<number>, to: Set<number>, net: number): number[] | null {
      const N = W * H, best = new Float64Array(N * 4).fill(Infinity), prev = new Int32Array(N * 4).fill(-1), heap: Array<[number, number]> = [], push = (v: number, s: number) => { heap.push([v, s]); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } }, pop = () => { const t = heap[0], e = heap.pop()!; if (heap.length) { heap[0] = e; let i = 0; for (;;) { let m = i; for (const q of [i * 2 + 1, i * 2 + 2]) if (q < heap.length && heap[q][0] < heap[m][0]) m = q; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return t; };
      // May this wire be at a point, going this way through it or stopping or turning there?
      const free = (i: number, how: number) => { for (const [o, v] of at[i]) if (o !== net && (v & 4 || how === 4 || v & how)) return false; return true; };
      for (const i of from) { if (!free(i, 4)) continue; for (let d = 0; d < 4; d++) { best[i * 4 + d] = 0; push(0, i * 4 + d); } }
      while (heap.length) { const [v, s] = pop(); if (v > best[s]) continue; const i = s >> 2, d = s & 3; if (to.has(i)) { const out: number[] = []; for (let q = s; q >= 0; q = prev[q]) if (out[out.length - 1] !== q >> 2) out.push(q >> 2); return out.reverse(); }
        const x = i % W, y = (i - x) / W, start = from.has(i); for (let e = 0; e < 4; e++) { if (e === (d + 2) % 4 && !start) continue; const nx = x + DX[e], ny = y + DY[e]; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; if (!start && e !== d && !free(i, 4)) continue; const j = ny * W + nx; if (from.has(j)) continue; if (!free(j, to.has(j) ? 4 : e % 2 ? 2 : 1)) continue; const crowd = [...at[j].keys()].some(o => o !== net); const c2 = v + (mine?.[j] ? 1 : 2.2) + (body[j] && !to.has(j) ? 9 : 0) + (crowd ? 1.5 : 0) + (e !== d && !start ? 1.6 : 0); if (c2 < best[j * 4 + e]) { best[j * 4 + e] = c2; prev[j * 4 + e] = s; push(c2, j * 4 + e); } } }
      return null;
    } }
  return { circuit: c, exact: sameNets(c, pins.map(p => ({ part: p.part.id, pin: p.name, net: p.net, ground: p.part.kind === 'ground' }))), open };
}
/** Does the drawn circuit join exactly the pins that were read as joined? */
function sameNets(c: Circuit, want: Array<{ part: string; pin: string; net: number; ground: boolean }>): boolean {
  const g = new Set(want.filter(w => w.ground && w.net > 0).map(w => w.net)), got = netlist(c).pinNet, a = new Map<string, string>(), b = new Map<string, string>();
  for (const w of want) { if (w.ground) continue; const p = w.net < 0 ? `${w.part}.${w.pin}` : g.has(w.net) ? 'gnd' : String(w.net), q = String(got[w.part]?.[w.pin]); if ((a.has(p) && a.get(p) !== q) || (b.has(q) && b.get(q) !== p)) return false; a.set(p, q); b.set(q, p); } return true;
}
