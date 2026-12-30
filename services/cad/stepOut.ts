// Writes STEP files (ISO 10303-21, application protocol 214), the format other CAD programs open as real solids. Round
// things are written as true cylinders, cones, balls and rings, and a part used many times is written once.

import { type V3, across, dot, unit } from './asm/math';
import { findFaces, type BShell } from './brep';

export interface StepBody { name: string; color?: string; positions: ArrayLike<number>; indices: ArrayLike<number> }
export interface StepPart { id: string; name: string; bodies: StepBody[]; note?: string }
/** Where a part goes: its corner, its z and its x. */
export interface StepPlace { part: string; name: string; o: V3; z: V3; x: V3 }
export interface StepReport { bytes: Uint8Array; faces: Record<'plane' | 'cylinder' | 'cone' | 'sphere' | 'torus', number>; /** Parts with rounded surfaces that had to be written as small flat faces. */ flat: string[]; /** Parts that are not closed, written as surfaces and not solids. */ open: string[]; solids: number }

/** Text the way STEP wants it: quotes doubled, anything beyond plain letters as hex. */
export const stepText = (s: string) => `'${[...s.replace(/[\u0000-\u001f]/g, ' ')].map(c => { const u = c.codePointAt(0)!; return c === "'" ? "''" : c === '\\' ? '\\\\' : u < 127 ? c : u <= 0xffff ? `\\X2\\${u.toString(16).toUpperCase().padStart(4, '0')}\\X0\\` : `\\X4\\${u.toString(16).toUpperCase().padStart(8, '0')}\\X0\\`; }).join('')}'`;
const num = (v: number) => { if (Math.abs(v) < 1e-12) return '0.'; const s = String(Number(v.toPrecision(15))).toUpperCase(); return s.includes('.') ? s : s.includes('E') ? s.replace('E', '.E') : `${s}.`; };

export function writeStep(name: string, parts: StepPart[], places: StepPlace[], opt: { date?: Date; tell?: (share: number) => void } = {}): StepReport {
  const out: string[] = [], put = (s: string) => out.push(`#${out.length + 1}=${s};`) && out.length, r = (i: number) => `#${i}`, list = (l: number[]) => `(${l.map(r).join(',')})`, faces = { plane: 0, cylinder: 0, cone: 0, sphere: 0, torus: 0 }, flat: string[] = [], open: string[] = []; let solids = 0;
  const dirs = new Map<string, number>(), pt = (p: V3) => put(`CARTESIAN_POINT('',(${p.map(num).join(',')}))`), dir = (z: V3) => { const k = z.map(v => num(Math.abs(v) < 1e-15 ? 0 : v)).join(','); let i = dirs.get(k); if (!i) dirs.set(k, i = put(`DIRECTION('',(${k}))`)); return i; }, axes = (o: V3, z: V3, x = across(z)) => put(`AXIS2_PLACEMENT_3D('',${r(pt(o))},${r(dir(z))},${r(dir(x))})`);
  const app = put(`APPLICATION_CONTEXT('core data for automotive mechanical design processes')`); put(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,${r(app)})`);
  const pc = put(`PRODUCT_CONTEXT('',${r(app)},'mechanical')`), dc = put(`PRODUCT_DEFINITION_CONTEXT('part definition',${r(app)},'design')`);
  const mm = put('(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MILLI.,.METRE.))'), rad = put('(NAMED_UNIT(*) PLANE_ANGLE_UNIT() SI_UNIT($,.RADIAN.))'), sr = put('(NAMED_UNIT(*) SI_UNIT($,.STERADIAN.) SOLID_ANGLE_UNIT())'), close = put(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-5),${r(mm)},'distance_accuracy_value','')`);
  const ctx = put(`(GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${r(close)})) GLOBAL_UNIT_ASSIGNED_CONTEXT(${list([mm, rad, sr])}) REPRESENTATION_CONTEXT('',''))`), origin = axes([0, 0, 0], [0, 0, 1], [1, 0, 0]), looks = new Map<string, number>(), styled: number[] = [];
  const paint = (item: number, color?: string) => { const c = /^#[0-9a-f]{6}$/i.test(color ?? '') ? color!.toLowerCase() : '#c9ced6'; let s = looks.get(c); if (!s) { const rgb = put(`COLOUR_RGB('',${[1, 3, 5].map(k => num(parseInt(c.slice(k, k + 2), 16) / 255)).join(',')})`), fill = put(`FILL_AREA_STYLE_COLOUR('',${r(rgb)})`), area = put(`FILL_AREA_STYLE('',(${r(fill)}))`), sf = put(`SURFACE_STYLE_FILL_AREA(${r(area)})`), side = put(`SURFACE_SIDE_STYLE('',(${r(sf)}))`), use = put(`SURFACE_STYLE_USAGE(.BOTH.,${r(side)})`); looks.set(c, s = put(`PRESENTATION_STYLE_ASSIGNMENT((${r(use)}))`)); } styled.push(put(`STYLED_ITEM('color',(${r(s)}),${r(item)})`)); };
  const shell = (b: BShell, kind: 'CLOSED_SHELL' | 'OPEN_SHELL') => {
    const vp = b.v.map(() => 0), ver = b.v.map(() => 0), vtx = (i: number) => (ver[i] ||= put(`VERTEX_POINT('',${r(vp[i] ||= pt(b.v[i]))})`)), made = b.edges.map(() => 0);
    const edge = (i: number) => { if (made[i]) return made[i]; const e = b.edges[i], c = e.c, A = b.v[e.a], B = b.v[e.b]; let g: number; if (c.k === 'line') { const d: V3 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = put(`VECTOR('',${r(dir(unit(d)))},1.)`); vtx(e.a); g = put(`LINE('',${r(vp[e.a])},${r(v)})`); } else { const x = unit([A[0] - c.o[0], A[1] - c.o[1], A[2] - c.o[2]]); g = put(`CIRCLE('',${r(axes(c.o, c.z, unit([0, 1, 2].map(k => x[k] - c.z[k] * dot(x, c.z)) as V3)))},${num(c.r)})`); } return (made[i] = put(`EDGE_CURVE('',${r(vtx(e.a))},${r(vtx(e.b))},${r(g)},.T.)`)); };
    const fs = b.faces.map(f => {
      const s = f.s; faces[s.k]++; let geo: number;
      if (s.k === 'plane') { const e = f.loops[f.outer]?.[0], q = e && b.edges[e[0]], x = q && q.a !== q.b ? unit([0, 1, 2].map(k => b.v[q.b][k] - b.v[q.a][k]) as V3) : across(s.z), y = unit([0, 1, 2].map(k => x[k] - s.z[k] * dot(x, s.z)) as V3); geo = put(`PLANE('',${r(axes(s.o, s.z, y))})`); }
      else if (s.k === 'cylinder') geo = put(`CYLINDRICAL_SURFACE('',${r(axes(s.o, s.z))},${num(s.r)})`);
      else if (s.k === 'cone') { let h = 0; for (const l of f.loops) for (const [e] of l) for (const i of [b.edges[e].a, b.edges[e].b]) h = Math.max(h, dot([b.v[i][0] - s.o[0], b.v[i][1] - s.o[1], b.v[i][2] - s.o[2]], s.z)); geo = put(`CONICAL_SURFACE('',${r(axes([s.o[0] + s.z[0] * h, s.o[1] + s.z[1] * h, s.o[2] + s.z[2] * h], s.z))},${num(h * Math.tan(s.half))},${num(s.half)})`); }
      else if (s.k === 'sphere') geo = put(`SPHERICAL_SURFACE('',${r(axes(s.o, s.z))},${num(s.r)})`); else geo = put(`TOROIDAL_SURFACE('',${r(axes(s.o, s.z))},${num(s.R)},${num(s.r)})`);
      const bounds = f.loops.map((l, i) => { const o = l.map(([e, w]) => put(`ORIENTED_EDGE('',*,*,${r(edge(e))},${w ? '.T.' : '.F.'})`)), loop = put(`EDGE_LOOP('',${list(o)})`); return put(`${i === f.outer ? 'FACE_OUTER_BOUND' : 'FACE_BOUND'}('',${r(loop)},.T.)`); }); return put(`ADVANCED_FACE('',${list(bounds)},${r(geo)},${f.out ? '.T.' : '.F.'})`);
    }); return put(`${kind}('',${list(fs)})`);
  };
  const product = (id: string, label: string, note = '') => { const t = stepText(label), p = put(`PRODUCT(${stepText(id)},${t},${stepText(note)},(${r(pc)}))`), f = put(`PRODUCT_DEFINITION_FORMATION('','',${r(p)})`), d = put(`PRODUCT_DEFINITION('design','',${r(f)},${r(dc)})`), s = put(`PRODUCT_DEFINITION_SHAPE('','',${r(d)})`); put(`PRODUCT_RELATED_PRODUCT_CATEGORY('part',$,(${r(p)}))`); return { d, s }; };
  const made = new Map<string, { d: number; rep: number }>(), wanted = new Set(places.map(p => p.part)), taken = new Map<string, number>(), only = parts.filter(p => wanted.has(p.id)), single = places.length === 1 && only.length === 1 && Math.abs(places[0].o[0]) + Math.abs(places[0].o[1]) + Math.abs(places[0].o[2]) < 1e-12 && places[0].z[2] > 1 - 1e-12 && places[0].x[0] > 1 - 1e-12;
  only.forEach((p, k) => {
    const hard: number[] = [], loose: number[] = []; let rough = false;
    for (const b of p.bodies) {
      const all = findFaces(b.positions, b.indices), label = stepText(b.name), whole = all.filter(s => s.closed && s.volume > 0), holes = all.filter(s => s.closed && s.volume < 0), rest = all.filter(s => !s.closed); rough ||= all.some(s => s.faces.some(f => f.rough));
      // A closed skin that faces inwards is a hollow in the solid round it.
      const inside = new Map<BShell, BShell[]>(); for (const h of holes) { const host = whole.filter(s => [0, 1, 2].every(d => s.lo[d] <= h.lo[d] && s.hi[d] >= h.hi[d])).sort((a, c) => a.volume - c.volume)[0]; if (host) (inside.get(host) ?? inside.set(host, []).get(host)!).push(h); else rest.push(h); }
      for (const s of whole) { solids++; const main = shell(s, 'CLOSED_SHELL'), v = (inside.get(s) ?? []).map(h => put(`ORIENTED_CLOSED_SHELL('',*,${r(shell(h, 'CLOSED_SHELL'))},.T.)`)), solid = put(v.length ? `BREP_WITH_VOIDS(${label},${r(main)},${list(v)})` : `MANIFOLD_SOLID_BREP(${label},${r(main)})`); paint(solid, b.color); hard.push(solid); }
      if (rest.length) { const m = put(`SHELL_BASED_SURFACE_MODEL(${label},${list(rest.map(s => shell(s, 'OPEN_SHELL')))})`); paint(m, b.color); loose.push(m); }
    }
    if (rough) flat.push(p.name); if (loose.length) open.push(p.name); const count = (taken.get(p.name) ?? 0) + 1; taken.set(p.name, count); const label = single ? name : count > 1 ? `${p.name} (${count})` : p.name, { d, s } = product(label, label, p.note), items = list([origin, ...hard, ...loose]);
    const rep = put(`${loose.length ? hard.length ? 'SHAPE_REPRESENTATION' : 'MANIFOLD_SURFACE_SHAPE_REPRESENTATION' : 'ADVANCED_BREP_SHAPE_REPRESENTATION'}('',${items},${r(ctx)})`); put(`SHAPE_DEFINITION_REPRESENTATION(${r(s)},${r(rep)})`); made.set(p.id, { d, rep }); opt.tell?.((k + 1) / only.length);
  });
  if (!single) {
    const top = product(name, name), seats = places.map(p => axes(p.o, p.z, p.x)), rep = put(`SHAPE_REPRESENTATION('',${list([origin, ...seats])},${r(ctx)})`); put(`SHAPE_DEFINITION_REPRESENTATION(${r(top.s)},${r(rep)})`);
    places.forEach((p, i) => { const m = made.get(p.part); if (!m) return; const use = put(`NEXT_ASSEMBLY_USAGE_OCCURRENCE('${i + 1}',${stepText(p.name)},'',${r(top.d)},${r(m.d)},$)`), s = put(`PRODUCT_DEFINITION_SHAPE('Placement','',${r(use)})`), move = put(`ITEM_DEFINED_TRANSFORMATION('','',${r(origin)},${r(seats[i])})`), rel = put(`(REPRESENTATION_RELATIONSHIP('','',${r(m.rep)},${r(rep)}) REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION(${r(move)}) SHAPE_REPRESENTATION_RELATIONSHIP())`); put(`CONTEXT_DEPENDENT_SHAPE_REPRESENTATION(${r(rel)},${r(s)})`); });
  }
  if (styled.length) put(`MECHANICAL_DESIGN_GEOMETRIC_PRESENTATION_REPRESENTATION('',${list(styled)},${r(ctx)})`);
  const when = (opt.date ?? new Date()).toISOString().slice(0, 19), text = `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((${stepText(name)}),'2;1');\nFILE_NAME(${stepText(`${name}.step`)},'${when}',(''),(''),'Plajah Build','Plajah Build','');\nFILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));\nENDSEC;\nDATA;\n${out.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
  return { bytes: new TextEncoder().encode(text), faces, flat, open, solids };
}
