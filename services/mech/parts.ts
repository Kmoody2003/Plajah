// Mechanical parts library: parametric generators, our own geometry. Sizes follow published
// standard dimensions (ISO metric fasteners, common ball-bearing series, NEMA 17), which are
// facts, not copied drawings. Everything is in millimetres, Z up, and released as public domain
// (CC0) like the rest of our library content.
// Threads are drawn as plain cylinders (cosmetic), the way most CAD shows them.

import { type CadModel, type CadElement, emptyModel } from '../cad/model';
import { addMesh, finish } from '../cad/mesh';
import { STANDARD_PARTS, EXTRUSIONS, extrusionOutline, hexNut, hexScrew, socketScrew, screwPoints, through, barPoints, type PartPoint } from './standard';
import { type P2, type Solid, extrude, lathe, helixTube, merge, translate, circlePts, regularPolygon, axesToX } from './geometry';

export type MechParam = { key: string; label: string; kind: 'number' | 'choice' | 'text'; default: number | string; min?: number; max?: number; choices?: string[]; unit?: string };
type Values = Record<string, number | string>;
export interface MechPart { id: string; name: string; category: 'Fasteners' | 'Bearings' | 'Motors & motion' | 'Power transmission' | 'Framing' | 'Brackets & mounts' | 'Springs' | 'Seals' | 'Make your own' | 'Lab'; standard?: string; about: string; params: MechParam[]; build: (p: Values) => Array<{ name: string; solid: Solid; color: string }>;
  /** Other words people search for. */ words?: string; /** What it is made of (see MATERIALS), for its mass. */ material?: string; /** What to call that when it is several materials at once. */ madeOf?: string; /** The maker's mass in grams, where one is published. */ grams?: (p: Values) => number;
  /** The drawing is simplified inside, so its volume would give a wrong mass. */ weightless?: boolean;
  /** Where other parts meet it, and which of those points usually goes first. */ points?: (p: Values) => PartPoint[]; main?: string;
  /** For parts that drive others: teeth, radius of the pitch circle and travel for one turn, mm. */ teeth?: (p: Values) => number; pitchRadius?: (p: Values) => number; lead?: number }

const num = (p: Record<string, number | string>, k: string) => Number(p[k]);
const SIZES = ['M3', 'M4', 'M5', 'M6', 'M8', 'M10', 'M12'];
const FINE = ['M2', 'M2.5', ...SIZES];

// Published dimensions (mm).
export const HEX: Record<string, { s: number; k: number; m: number }> = { M2: { s: 4, k: 0, m: 1.6 }, 'M2.5': { s: 5, k: 0, m: 2 }, M3: { s: 5.5, k: 2, m: 2.4 }, M4: { s: 7, k: 2.8, m: 3.2 }, M5: { s: 8, k: 3.5, m: 4.7 }, M6: { s: 10, k: 4, m: 5.2 }, M8: { s: 13, k: 5.3, m: 6.8 }, M10: { s: 16, k: 6.4, m: 8.4 }, M12: { s: 18, k: 7.5, m: 10.8 } };
export const WASHER: Record<string, { d1: number; d2: number; h: number }> = { M3: { d1: 3.2, d2: 7, h: 0.5 }, M4: { d1: 4.3, d2: 9, h: 0.8 }, M5: { d1: 5.3, d2: 10, h: 1 }, M6: { d1: 6.4, d2: 12, h: 1.6 }, M8: { d1: 8.4, d2: 16, h: 1.6 }, M10: { d1: 10.5, d2: 20, h: 2 }, M12: { d1: 13, d2: 24, h: 2.5 } };
// ISO 4762: head, head height, key and how deep the key goes in (fasten.it table for DIN EN ISO 4762).
export const SHCS: Record<string, { dk: number; k: number; key: number; t: number }> = { M2: { dk: 3.8, k: 2, key: 1.5, t: 1 }, 'M2.5': { dk: 4.5, k: 2.5, key: 2, t: 1.1 }, M3: { dk: 5.5, k: 3, key: 2.5, t: 1.3 }, M4: { dk: 7, k: 4, key: 3, t: 2 }, M5: { dk: 8.5, k: 5, key: 4, t: 2.5 }, M6: { dk: 10, k: 6, key: 5, t: 3 }, M8: { dk: 13, k: 8, key: 6, t: 4 }, M10: { dk: 16, k: 10, key: 8, t: 5 }, M12: { dk: 18, k: 12, key: 10, t: 6 } };
// ISO 15 boundary dimensions, with the mass in grams, from the SKF stainless deep groove table (W 604 to W 6206).
export const BEARINGS: Record<string, { d: number; D: number; B: number; g: number }> = { '604': { d: 4, D: 12, B: 4, g: 2 }, '605': { d: 5, D: 14, B: 5, g: 3.1 }, '625': { d: 5, D: 16, B: 5, g: 4.6 }, '606': { d: 6, D: 17, B: 6, g: 5.5 }, '607': { d: 7, D: 19, B: 6, g: 6.8 }, '608': { d: 8, D: 22, B: 7, g: 11.1 }, '609': { d: 9, D: 24, B: 7, g: 13.4 }, '6000': { d: 10, D: 26, B: 8, g: 17.6 }, '6001': { d: 12, D: 28, B: 8, g: 18.5 }, '6002': { d: 15, D: 32, B: 9, g: 27.3 }, '6003': { d: 17, D: 35, B: 10, g: 36.7 }, '6004': { d: 20, D: 42, B: 12, g: 62.1 }, '6005': { d: 25, D: 47, B: 12, g: 73.1 }, '6006': { d: 30, D: 55, B: 13, g: 108 }, '6200': { d: 10, D: 30, B: 9, g: 29.1 }, '6201': { d: 12, D: 32, B: 10, g: 34.4 }, '6202': { d: 15, D: 35, B: 11, g: 42.2 }, '6203': { d: 17, D: 40, B: 12, g: 62.2 }, '6204': { d: 20, D: 47, B: 14, g: 101.8 }, '6205': { d: 25, D: 52, B: 15, g: 124.1 }, '6206': { d: 30, D: 62, B: 16, g: 187.2 } };
const dia = (size: string) => Number(size.slice(1));

const STEEL = '#b9bec7', ZINC = '#d6dbe0', ALU = '#c9ced6', BLACK = '#3a3d44', BRASS = '#c9a24a';

/** Involute spur gear outline (module m, z teeth, pressure angle alpha), counter-clockwise. */
export function spurGearOutline(m: number, z: number, alphaDeg = 20, clearance = 0.25, samples = 8): P2[] {
  const alpha = alphaDeg * Math.PI / 180; const rp = m * z / 2, rb = rp * Math.cos(alpha), ra = rp + m, rf = Math.max(rp - (1 + clearance) * m, 0.5 * rb);
  const inv = (a: number) => Math.tan(a) - a; const pitchHalf = Math.PI / (2 * z); // half tooth thickness angle at the pitch circle
  const out: P2[] = [];
  for (let k = 0; k < z; k++) {
    const c = k / z * Math.PI * 2;
    const flank = (sign: number) => {
      const pts: P2[] = []; const r0 = Math.max(rb, rf);
      for (let i = 0; i <= samples; i++) {
        const r = r0 + (ra - r0) * i / samples; const ar = Math.acos(Math.min(1, rb / r));
        const th = pitchHalf + inv(alpha) - inv(ar); // half-angle of the tooth at radius r
        pts.push([r * Math.cos(c + sign * th), r * Math.sin(c + sign * th)]);
      }
      return pts;
    };
    const right = flank(-1), left = flank(1).reverse();
    // Root arc to this tooth, then up the right flank, across the tip, down the left flank.
    const rootA = c - pitchHalf - inv(alpha) - (Math.PI / z - 2 * pitchHalf) / 2 - 0.5 * (Math.PI / z);
    out.push([rf * Math.cos(rootA + 0.25 * Math.PI / z), rf * Math.sin(rootA + 0.25 * Math.PI / z)]);
    if (rb > rf) out.push([rf * Math.cos(c - pitchHalf - inv(alpha) - 0.02), rf * Math.sin(c - pitchHalf - inv(alpha) - 0.02)]);
    out.push(...right, ...left);
    if (rb > rf) out.push([rf * Math.cos(c + pitchHalf + inv(alpha) + 0.02), rf * Math.sin(c + pitchHalf + inv(alpha) + 0.02)]);
  }
  return out;
}

export const MECH_PARTS: MechPart[] = [
  { id: 'hex-bolt', name: 'Hex bolt', category: 'Fasteners', standard: 'ISO 4014 / 4017 dimensions', about: 'Hex head bolt; thread shown as a plain shank.',
    params: [{ key: 'size', label: 'Size', kind: 'choice', default: 'M6', choices: SIZES }, { key: 'length', label: 'Length', kind: 'number', default: 30, min: 4, max: 300, unit: 'mm' }],
    build: p => { const sz = String(p.size); const { s, k } = HEX[sz]; const d = dia(sz); const L = num(p, 'length');
      return [{ name: `Hex bolt ${sz}x${L}`, color: ZINC, solid: hexScrew(d, L, s, k) }]; },
    material: 'steel', main: 'head', words: 'screw hexagon fastener', points: p => screwPoints(dia(String(p.size)), num(p, 'length'), HEX[String(p.size)].k) },
  { id: 'socket-screw', name: 'Socket head cap screw', category: 'Fasteners', standard: 'ISO 4762 dimensions', about: 'Cylindrical head with a hex key socket.',
    params: [{ key: 'size', label: 'Size', kind: 'choice', default: 'M5', choices: FINE }, { key: 'length', label: 'Length', kind: 'number', default: 20, min: 4, max: 300, unit: 'mm' }],
    build: p => { const sz = String(p.size); const { dk, k, key, t } = SHCS[sz]; const d = dia(sz); const L = num(p, 'length');
      return [{ name: `SHCS ${sz}x${L}`, color: BLACK, solid: socketScrew(d, L, dk, k, key, t) }]; },
    material: 'steel', main: 'head', words: 'shcs allen bolt fastener cap screw', points: p => screwPoints(dia(String(p.size)), num(p, 'length'), SHCS[String(p.size)].k) },
  { id: 'hex-nut', name: 'Hex nut', category: 'Fasteners', standard: 'ISO 4032 dimensions', about: 'Regular hex nut.',
    params: [{ key: 'size', label: 'Size', kind: 'choice', default: 'M6', choices: FINE }],
    build: p => { const sz = String(p.size); const { s, m } = HEX[sz]; const d = dia(sz);
      return [{ name: `Hex nut ${sz}`, color: ZINC, solid: hexNut(d, s, m) }]; },
    material: 'steel', main: 'side-bottom', points: p => through('side', 'Side', dia(String(p.size)), 0, HEX[String(p.size)].m) },
  { id: 'washer', name: 'Flat washer', category: 'Fasteners', standard: 'ISO 7089 dimensions', about: 'Plain washer.',
    params: [{ key: 'size', label: 'Size', kind: 'choice', default: 'M6', choices: SIZES }],
    build: p => { const sz = String(p.size); const { d1, d2, h } = WASHER[sz];
      return [{ name: `Washer ${sz}`, color: ZINC, solid: lathe([[d1 / 2, 0], [d2 / 2, 0], [d2 / 2, h], [d1 / 2, h]], 64) }]; },
    material: 'steel', main: 'side-bottom', points: p => through('side', 'Side', dia(String(p.size)), 0, WASHER[String(p.size)].h) },
  { id: 'ball-bearing', name: 'Deep-groove ball bearing', category: 'Bearings', standard: 'Common 6xx / 60xx / 62xx sizes', about: 'Inner and outer rings with a visible ball set.',
    params: [{ key: 'series', label: 'Bearing', kind: 'choice', default: '608', choices: Object.keys(BEARINGS) }],
    build: p => { const { d, D, B } = BEARINGS[String(p.series)]; const t = (D - d) / 2; const ri = d / 2 + t * 0.32, ro = D / 2 - t * 0.32;
      const inner = lathe([[d / 2, 0], [ri, 0], [ri, B], [d / 2, B]], 64), outer = lathe([[ro, 0], [D / 2, 0], [D / 2, B], [ro, B]], 64);
      const br = (ro - ri) / 2 * 0.9, pc = (ro + ri) / 2; const n = Math.max(6, Math.floor(Math.PI * 2 * pc / (2.2 * br)));
      const ball = lathe(Array.from({ length: 17 }, (_, i) => { const a = -Math.PI / 2 + i / 16 * Math.PI; return [i === 0 || i === 16 ? 0 : br * Math.cos(a), br * Math.sin(a)] as P2; }), 16);
      const balls = merge(...Array.from({ length: n }, (_, i) => translate(ball, pc * Math.cos(i / n * Math.PI * 2), pc * Math.sin(i / n * Math.PI * 2), B / 2)));
      return [{ name: 'Inner ring', solid: inner, color: STEEL }, { name: 'Outer ring', solid: outer, color: STEEL }, { name: 'Balls', solid: balls, color: '#e6e9ee' }]; },
    material: 'steel', main: 'end-a', words: 'roller 608 skate ring', grams: p => BEARINGS[String(p.series)].g, points: p => { const { d, D, B } = BEARINGS[String(p.series)]; return [{ id: 'end-a', name: 'Bore, one side', kind: 'hole', p: [0, 0, 0], z: [0, 0, -1], d }, { id: 'end-b', name: 'Bore, other side', kind: 'hole', p: [0, 0, B], z: [0, 0, 1], d }, { id: 'outside', name: 'Outside, side', kind: 'shaft', p: [0, 0, 0], z: [0, 0, -1], d: D }]; } },
  { id: 'spur-gear', name: 'Spur gear (involute)', category: 'Power transmission', standard: 'Involute profile, 20° pressure angle', about: 'True involute teeth from module and tooth count; pitch diameter = module x teeth.',
    params: [{ key: 'module', label: 'Module', kind: 'number', default: 1, min: 0.3, max: 10, unit: 'mm' }, { key: 'teeth', label: 'Teeth', kind: 'number', default: 24, min: 8, max: 200 }, { key: 'width', label: 'Face width', kind: 'number', default: 6, min: 1, max: 200, unit: 'mm' }, { key: 'bore', label: 'Bore', kind: 'number', default: 5, min: 0, max: 200, unit: 'mm' }, { key: 'pressure', label: 'Pressure angle', kind: 'choice', default: '20', choices: ['14.5', '20', '25'] }],
    build: p => { const m = num(p, 'module'), z = Math.round(num(p, 'teeth')), w = num(p, 'width'), bore = num(p, 'bore');
      const outline = spurGearOutline(m, z, Number(p.pressure)); const holes = bore > 0 && bore < m * (z - 2.5) ? [circlePts(bore / 2, 40)] : [];
      return [{ name: `Spur gear m${m} z${z}`, color: BRASS, solid: extrude(outline, holes, 0, w) }]; },
    material: 'brass', main: 'bore-bottom', words: 'cog wheel pinion teeth', teeth: p => Math.round(num(p, 'teeth')), pitchRadius: p => num(p, 'module') * Math.round(num(p, 'teeth')) / 2, points: p => through('bore', 'Centre', num(p, 'bore'), 0, num(p, 'width')).map(q => ({ ...q, x: [1, 0, 0] as [number, number, number] })) },
  { id: 'extrusion-2020', name: 'T-slot extrusion, 20 series', category: 'Framing', standard: '20, 30 and 40 mm profiles, published slot, bore and weight', about: 'Aluminium framing profile with four T-slots and a centre bore.',
    params: [{ key: 'length', label: 'Length', kind: 'number', default: 200, min: 10, max: 3000, unit: 'mm' }, { key: 'size', label: 'Profile', kind: 'choice', default: '2020', choices: ['2020', '3030', '4040'] }],
    build: p => { const id = String(p.size), L = num(p, 'length'); return [{ name: `Extrusion ${p.size} x ${L}`, color: ALU, solid: extrude(extrusionOutline(id), [circlePts(EXTRUSIONS[id].bore / 2, 32)], 0, L) }]; },
    material: 'aluminium', main: 'end-a', words: 'profile t-slot 3030 4040 2020 frame rail', grams: p => EXTRUSIONS[String(p.size)].perMetre * num(p, 'length'),
    points: p => { const h = EXTRUSIONS[String(p.size)].S / 2, L = num(p, 'length'); return [{ id: 'end-a', name: 'One end', kind: 'face', p: [0, 0, 0], z: [0, 0, -1], x: [1, 0, 0] }, { id: 'end-b', name: 'Other end', kind: 'face', p: [0, 0, L], z: [0, 0, 1], x: [1, 0, 0] }, ...([[1, 0], [0, 1], [-1, 0], [0, -1]] as P2[]).map(([x, y], i): PartPoint => ({ id: `side-${i + 1}`, name: `Slot ${i + 1}, middle`, kind: 'face', p: [x * h, y * h, L / 2], z: [x, y, 0], x: [0, 0, 1] }))]; } },
  { id: 'nema17-plate', name: 'NEMA 17 motor plate', category: 'Brackets & mounts', standard: 'NEMA 17 pattern: 31 mm M3 holes, 22 mm pilot', about: 'Flat mounting plate for a NEMA 17 stepper.',
    params: [{ key: 'thickness', label: 'Thickness', kind: 'number', default: 4, min: 1, max: 20, unit: 'mm' }, { key: 'margin', label: 'Extra width', kind: 'number', default: 8, min: 0, max: 60, unit: 'mm' }],
    build: p => { const t = num(p, 'thickness'), w = 42.3 + num(p, 'margin') * 2; const h = w / 2;
      const holes = [circlePts(11.2, 48), ...[[15.5, 15.5], [-15.5, 15.5], [-15.5, -15.5], [15.5, -15.5]].map(([x, y]) => circlePts(1.7, 20, x, y))];
      return [{ name: 'NEMA 17 plate', color: ALU, solid: extrude([[-h, -h], [h, -h], [h, h], [-h, h]], holes, 0, t) }]; },
    material: 'aluminium', main: 'pilot-bottom', points: p => { const t = num(p, 'thickness'); return [...through('pilot', 'Middle', 22.4, 0, t), ...[[15.5, 15.5], [-15.5, 15.5], [-15.5, -15.5], [15.5, -15.5]].flatMap(([x, y], i) => through(`hole-${i + 1}`, `Screw hole ${i + 1}`, 3.4, 0, t, [x, y]))]; } },
  { id: 'l-bracket', name: 'L-bracket', category: 'Brackets & mounts', about: 'Right-angle bracket with a hole in each leg.',
    params: [{ key: 'leg', label: 'Leg length', kind: 'number', default: 30, min: 8, max: 300, unit: 'mm' }, { key: 'width', label: 'Width', kind: 'number', default: 20, min: 5, max: 300, unit: 'mm' }, { key: 'thickness', label: 'Thickness', kind: 'number', default: 3, min: 1, max: 30, unit: 'mm' }, { key: 'hole', label: 'Hole diameter', kind: 'number', default: 5.5, min: 0, max: 50, unit: 'mm' }],
    build: p => { const l = num(p, 'leg'), w = num(p, 'width'), t = num(p, 'thickness'), hd = num(p, 'hole');
      const hole = (cx: number) => hd > 0 && hd < Math.min(w, l - t) * 0.8 ? [circlePts(hd / 2, 28, cx, w / 2)] : [];
      // Three pieces that share their edges exactly, with the faces between them left out, so the bracket is one solid.
      const without = (s: Solid, axis: 1 | 2, at: number): Solid => { const keep: number[] = []; for (let i = 0; i < s.indices.length; i += 3) if (![0, 1, 2].every(k => s.positions[s.indices[i + k] * 3 + axis] === at)) keep.push(s.indices[i], s.indices[i + 1], s.indices[i + 2]); return { positions: s.positions, indices: keep }; };
      const holes = hole(t + (l - t) / 2), base = without(extrude([[0, 0], [t, 0], [l, 0], [l, w], [t, w], [0, w]], holes, 0, t), 2, t), top = extrude([[t, 0], [l, 0], [l, w], [t, w]], holes, 0, t), lid: Solid = { positions: top.positions, indices: [] }; for (let i = 0; i < top.indices.length; i += 3) if ([0, 1, 2].every(k => top.positions[top.indices[i + k] * 3 + 2] === t)) lid.indices.push(top.indices[i], top.indices[i + 1], top.indices[i + 2]);
      const uHole = hd > 0 && hd < Math.min(w, l - t) * 0.8 ? [circlePts(hd / 2, 28, w / 2, t + (l - t) / 2)] : [];
      const upright = axesToX(without(extrude([[0, t], [w, t], [w, l], [0, l]], uHole, 0, t), 1, t));
      return [{ name: 'L-bracket', color: ALU, solid: merge(merge(base, lid), upright) }]; },
    material: 'aluminium', main: 'bottom', points: p => { const l = num(p, 'leg'), w = num(p, 'width'), t = num(p, 'thickness'), d = num(p, 'hole'), m = t + (l - t) / 2; return [{ id: 'bottom', name: 'Hole in the foot, below', kind: 'hole', p: [m, w / 2, 0], z: [0, 0, -1], d }, { id: 'foot', name: 'Hole in the foot, above', kind: 'hole', p: [m, w / 2, t], z: [0, 0, 1], d }, { id: 'back', name: 'Hole in the upright, back', kind: 'hole', p: [0, w / 2, m], z: [-1, 0, 0], d }, { id: 'front', name: 'Hole in the upright, front', kind: 'hole', p: [t, w / 2, m], z: [1, 0, 0], d }]; } },
  { id: 'spacer', name: 'Round spacer / standoff', category: 'Brackets & mounts', about: 'Tube spacer.',
    params: [{ key: 'od', label: 'Outer diameter', kind: 'number', default: 8, min: 2, max: 200, unit: 'mm' }, { key: 'id', label: 'Inner diameter', kind: 'number', default: 3.2, min: 0.5, max: 190, unit: 'mm' }, { key: 'length', label: 'Length', kind: 'number', default: 10, min: 0.5, max: 500, unit: 'mm' }],
    build: p => { const od = num(p, 'od'), idd = Math.min(num(p, 'id'), od - 0.4), L = num(p, 'length'); return [{ name: `Spacer ${od}x${idd}x${L}`, color: BRASS, solid: lathe([[idd / 2, 0], [od / 2, 0], [od / 2, L], [idd / 2, L]], 48) }]; },
    material: 'brass', main: 'side-bottom', points: p => through('side', 'End', Math.min(num(p, 'id'), num(p, 'od') - 0.4), 0, num(p, 'length')) },
  { id: 'compression-spring', name: 'Compression spring', category: 'Springs', about: 'Helical spring from wire and coil diameters.',
    params: [{ key: 'od', label: 'Outer diameter', kind: 'number', default: 12, min: 2, max: 200, unit: 'mm' }, { key: 'wire', label: 'Wire diameter', kind: 'number', default: 1.2, min: 0.2, max: 20, unit: 'mm' }, { key: 'length', label: 'Free length', kind: 'number', default: 30, min: 3, max: 1000, unit: 'mm' }, { key: 'coils', label: 'Active coils', kind: 'number', default: 8, min: 1, max: 200 }],
    build: p => { const od = num(p, 'od'), wd = num(p, 'wire'), L = num(p, 'length'), n = Math.max(1, num(p, 'coils')); const R = (od - wd) / 2; const pitch = Math.max(wd * 1.05, (L - wd) / n);
      return [{ name: `Spring ${od}x${wd}x${L}`, color: STEEL, solid: translate(helixTube(R, wd / 2, pitch, n), 0, 0, wd / 2) }]; },
    material: 'steel', main: 'end-a', words: 'coil', points: p => barPoints(num(p, 'od') - 2 * num(p, 'wire'), num(p, 'length')).slice(0, 2).map(q => ({ ...q, kind: 'hole' as const })) },
  ...STANDARD_PARTS,
];

export const mechById = (id: string) => MECH_PARTS.find(p => p.id === id);
export const mechDefaults = (part: MechPart) => Object.fromEntries(part.params.map(p => [p.key, p.default])) as Record<string, number | string>;

/** A part as a 3D CadModel (mm, Z up), ready for the 3D view, STL export and Tela. */
export function mechModel(part: MechPart, params: Record<string, number | string>): CadModel {
  const p = { ...mechDefaults(part), ...params };
  const m = emptyModel(`${part.name}.stl`, 'stl', 'plajah-mech'); m.units = 'mm'; m.meta.upAxis = 'Z'; if (part.standard) m.meta.standard = part.standard;
  const el: CadElement = { id: 'part', cls: 'Part', name: part.name, meshIds: [], props: { Parameters: Object.fromEntries(part.params.map(d => [d.label, `${p[d.key]}${d.unit ? ' ' + d.unit : ''}`])), ...(part.standard ? { Standard: { Dimensions: part.standard } } : {}) } };
  m.elements.push(el);
  for (const b of part.build(p)) { const mesh = addMesh(m, { name: b.name, positions: new Float32Array(b.solid.positions), indices: new Uint32Array(b.solid.indices), color: b.color, elementId: el.id }); el.meshIds.push(mesh.id); }
  return finish(m);
}
