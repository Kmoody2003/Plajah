// The symbols the circuit reader looks for: Plajah's own, plus the other ways the same parts are drawn in books and
// magazines. Each is split into its body (what is looked for) and its leads (which may be any length).
import { compByKind, rotPt, type Pt, type Stroke } from '../components';

export interface ShapePin { name: string; /** Where the lead meets the body. */ at: Pt; /** Which way the lead leaves. */ out: Pt; /** The far end of a lead drawn at a slant. */ tip?: Pt; /** Often left out of a drawing. */ spare: boolean }
export interface Shape { kind: string; rot: number; flip: boolean; /** Each stroke of the body as a run of points, in units. */ strokes: Pt[][]; closed: boolean[]; filled: boolean[]; dots: Pt[]; owner: number[]; length: number; pins: ShapePin[]; /** Places that must be empty. */ blank: Pt[]; box: [number, number, number, number] }

const L = (a: Pt, b: Pt): Stroke => ({ kind: 'line', a, b }), poly = (pts: Pt[], closed = false, fill = false): Stroke => ({ kind: 'poly', pts, closed, fill });
const zig = (n: number): Stroke => { const w = 2 / (n * 2); return poly([[-1, 0], ...Array.from({ length: n * 2 }, (_, i): Pt => [-1 + w * (i + 0.5), i % 2 ? 0.4 : -0.4]), [1, 0]]); };
const ends = [L([-2, 0], [-1, 0]), L([1, 0], [2, 0])], TRI: Stroke[] = [L([-2, 0], [-0.6, 0]), poly([[-0.6, -0.7], [-0.6, 0.7], [0.6, 0]], true), L([0.6, -0.7], [0.6, 0.7]), L([0.6, 0], [2, 0])];
/** Other ways of drawing a part. */
const ALSO: Array<[string, Stroke[]]> = [
  ['resistor', [...ends, zig(3)]], ['resistor', [...ends, zig(4)]], ['potentiometer', [...ends, zig(3), L([0, -2], [0, -0.75]), poly([[-0.25, -0.8], [0.25, -0.8], [0, -0.4]], true, true)]],
  ['battery', [L([0, -2], [0, -0.18]), L([-0.9, -0.18], [0.9, -0.18]), L([-0.45, 0.18], [0.45, 0.18]), L([0, 0.18], [0, 2])]],
  ['ground', [L([0, -1], [0, 0]), poly([[-0.6, 0], [0.6, 0], [0, 0.7]], true)]],
  ['switch', [L([-2, 0], [-0.8, 0]), L([-0.8, 0], [0.65, -0.7]), L([0.8, 0], [2, 0])]],
  ['mains', [L([0, -2], [0, -1.1]), L([0, 1.1], [0, 2]), { kind: 'circle', c: [0, 0], r: 1.1 }, { kind: 'arc', c: [-0.35, 0], r: 0.35, start: 180, end: 360 }, { kind: 'arc', c: [0.35, 0], r: 0.35, start: 0, end: 180 }]],
];
/** Drawn without the ring round them just as often. */
const BARE = ['npn', 'pnp', 'nmos', 'njfet'];
const KINDS = ['resistor', 'capacitor', 'electrolytic', 'inductor', 'potentiometer', 'led', 'diode', 'npn', 'pnp', 'nmos', 'njfet', 'battery', 'coincell', 'usb5v', 'dcsupply', 'ground', 'switch', 'fuse', 'speaker', 'ne555', 'reg7805', 'opamp', 'triode', 'pentode', 'transformer', 'signal', 'jack', 'pickup'];
const SPARE: Record<string, string[]> = { opamp: ['V+', 'V-'], transformer: ['CT'], ne555: ['CTRL', 'RESET'] };

const near = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.02;
const run = (s: Stroke): Pt[] => { const line = (l: Pt[]) => { const o: Pt[] = []; for (let i = 0; i + 1 < l.length; i++) { const n = Math.max(1, Math.ceil(Math.hypot(l[i + 1][0] - l[i][0], l[i + 1][1] - l[i][1]) / 0.1)); for (let k = i ? 1 : 0; k <= n; k++) o.push([l[i][0] + (l[i + 1][0] - l[i][0]) * k / n, l[i][1] + (l[i + 1][1] - l[i][1]) * k / n]); } return o; };
  if (s.kind === 'line') return line([s.a, s.b]); if (s.kind === 'poly') return line(s.closed ? [...s.pts, s.pts[0]] : s.pts); if (s.kind === 'text') return [];
  const from = s.kind === 'arc' ? s.start : 0, to = s.kind === 'arc' ? s.end : 360, n = Math.max(6, Math.ceil(s.r * (to - from) * Math.PI / 180 / 0.1)); return Array.from({ length: n + 1 }, (_, i): Pt => { const t = (from + (to - from) * i / n) * Math.PI / 180; return [s.c[0] + s.r * Math.cos(t), s.c[1] + s.r * Math.sin(t)]; }); };
const long = (l: Pt[]) => l.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - l[i][0], p[1] - l[i][1]), 0);

function shape(kind: string, symbol: Stroke[], rot: number, flip: boolean): Shape {
  const def = compByKind(kind)!, body: Stroke[] = [], leads = new Map<string, [Pt, Pt]>();
  for (const s of symbol) { if (s.kind === 'text') continue; if (s.kind === 'line') { const pin = def.pins.find(p => near(p.at, s.a) || near(p.at, s.b)); if (pin && !leads.has(pin.name)) { leads.set(pin.name, near(pin.at, s.a) ? [s.a, s.b] : [s.b, s.a]); continue; } } body.push(s); }
  const flat = body.map(run), pins = def.pins.map((p): ShapePin => { const [a, b] = leads.get(p.name) ?? [p.at, p.at], l = Math.hypot(b[0] - a[0], b[1] - a[1]), out: Pt = l ? [(a[0] - b[0]) / l, (a[1] - b[1]) / l] : [Math.sign(p.at[0]), Math.sign(p.at[1])]; let at = b;
    // The body starts at the first of its strokes the lead comes to, such as the ring round a transistor.
    for (let k = 0; k <= l; k += 0.05) { const q: Pt = [a[0] - out[0] * k, a[1] - out[1] * k]; if (flat.some(s => s.some(r => Math.hypot(r[0] - q[0], r[1] - q[1]) < 0.07))) { at = q; break; } }
    return { name: p.name, at, out, ...(Math.abs(out[0] * out[1]) > 0.03 ? { tip: a } : {}), spare: !!SPARE[kind]?.includes(p.name) }; });
  // What is left of a lead inside the body is part of what to look for.
  for (const [name, [, b]] of leads) { const p = pins.find(q => q.name === name)!; if (Math.hypot(p.at[0] - b[0], p.at[1] - b[1]) > 0.15) { body.push(L(p.at, b)); flat.push(run(L(p.at, b))); } }
  const turn = (p: Pt) => rotPt(p, rot, flip), strokes = flat.map(l => l.map(turn)), all = strokes.flat(), xs = all.map(p => p[0]), ys = all.map(p => p[1]);
  return { kind, rot, flip, strokes, closed: body.map(s => (s.kind === 'poly' && !!s.closed) || s.kind === 'circle'), filled: body.map(s => (s.kind === 'poly' || s.kind === 'circle') && !!s.fill), dots: all, owner: strokes.flatMap((l, i) => l.map(() => i)), length: strokes.reduce((s, l) => s + long(l), 0), pins: pins.map(p => ({ ...p, at: turn(p.at), out: turn(p.out), ...(p.tip ? { tip: turn(p.tip) } : {}) })), blank: kind === 'switch' && body.every(b => b.kind === 'circle') ? ([[-0.8, 0.45], [-0.8, -0.45], [0.8, 0.45], [0.8, -0.45], [0, 0], [-0.4, 0], [0.4, 0]] as Pt[]).map(turn) : [], box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
}

let made: Shape[] | null = null;
export function shapes(): Shape[] {
  if (made) return made; const out: Shape[] = [], seen = new Set<string>(), base: Array<[string, Stroke[]]> = [...KINDS.flatMap((k): Array<[string, Stroke[]]> => { const d = compByKind(k); return d ? [[k, d.symbol]] : []; }), ...BARE.map((k): [string, Stroke[]] => [k, compByKind(k)!.symbol.filter(s => s.kind !== 'circle')]), ...ALSO];
  for (const [kind, sym] of base) for (const flip of [false, true]) for (let rot = 0; rot < 4; rot++) { if (flip && !BARE.includes(kind) && !['opamp', 'potentiometer', 'triode'].includes(kind)) continue; const s = shape(kind, sym, rot, flip);
    // A resistor turned half way round looks the same. One of the two is enough.
    const sig = kind + [...new Set(s.dots.map(p => `${Math.round(p[0] * 9)},${Math.round(p[1] * 9)}`))].sort().join(';') + (kind === 'ne555' || kind === 'usb5v' ? s.pins.map(p => `${p.name}${Math.round(p.at[0])},${Math.round(p.at[1])}`).join() : ''); if (seen.has(sig)) continue; seen.add(sig); out.push(s); }
  return (made = out);
}
