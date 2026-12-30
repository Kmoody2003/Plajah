// IFC (open BIM, ISO 16739: 2x3, 4, 4.3) through web-ifc (MPL-2.0, its own WASM module).
// Elements keep their IFC class, name, storey and property sets, so the model stays BIM
// and not just triangles.

import type { IfcAPI } from 'web-ifc';
import { type CadModel, type CadElement, emptyModel } from './model';
import { addMesh, finish } from './mesh';
import { along, type HSeg } from './route';
import { readFacts } from './ifcFacts';

const hexOf = (c: { x: number; y: number; z: number }) => '#' + [c.x, c.y, c.z].map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
const val = (v: any): string | number | boolean | null => v == null ? null : typeof v === 'object' && 'value' in v ? v.value : typeof v === 'object' ? null : v;

/** web-ifc's own numbers for the few classes looked up by kind. */
const IFC = { RELDEFINESBYPROPERTIES: 4186316022, RELNESTS: 3268803585, ALIGNMENT: 325726236, UNITASSIGNMENT: 180925521 };
/** Road and rail centre lines (IFC 4.3), drawn from their design values as a thin ribbon: line, arc and spiral exactly. */
function alignments(api: IfcAPI, id: number, elementFor: (n: number) => CadElement, m: CadModel) {
  const ids = api.GetLineIDsWithType(id, IFC.ALIGNMENT); if (!ids.size()) return; const kids = new Map<number, number[]>(), rels = api.GetLineIDsWithType(id, IFC.RELNESTS); for (let i = 0; i < rels.size(); i++) { const r = api.GetLine(id, rels.get(i)); kids.set(r.RelatingObject.value, [...(kids.get(r.RelatingObject.value) ?? []), ...r.RelatedObjects.map((o: any) => o.value)]); }
  let scale = 1; const ua = api.GetLineIDsWithType(id, IFC.UNITASSIGNMENT); if (ua.size()) for (const u of api.GetLine(id, ua.get(0), true).Units ?? []) if (u.UnitType?.value === 'LENGTHUNIT') scale = u.ConversionFactor ? Number(u.ConversionFactor.ValueComponent?.value ?? 1) : ({ MILLI: 0.001, CENTI: 0.01, DECI: 0.1, KILO: 1000 } as Record<string, number>)[u.Prefix?.value] ?? 1;
  const N = (v: any) => Number(val(v) ?? 0), M = api.GetCoordinationMatrix(id) as number[];
  for (let a = 0; a < ids.size(); a++) {
    const h: HSeg[] = [], v: Array<{ s: number; long: number; z: number; g0: number; g1: number }> = [], el = elementFor(ids.get(a)); let s = 0; const visit = (n: number) => { for (const k of kids.get(n) ?? []) { const q = api.GetLine(id, k, true), d = q.DesignParameters; if (!d) { visit(k); continue; } if (d.StartRadiusOfCurvature !== undefined) { const c = (r: number) => (r ? 1 / (r * scale) : 0), long = N(d.SegmentLength) * scale; h.push({ type: 'CLOTHOID', s, x: N(d.StartPoint.Coordinates[0]) * scale, y: N(d.StartPoint.Coordinates[1]) * scale, dir: N(d.StartDirection), k0: c(N(d.StartRadiusOfCurvature)), k1: c(N(d.EndRadiusOfCurvature)), long }); s += long; } else if (d.StartGradient !== undefined) v.push({ s: N(d.StartDistAlong) * scale, long: N(d.HorizontalLength) * scale, z: N(d.StartHeight) * scale, g0: N(d.StartGradient), g1: N(d.EndGradient) }); } }; visit(ids.get(a)); if (!h.length || !s) continue; const v0 = v[0]?.s ?? 0;
    const high = (t: number) => { let q = v[0]; for (const k of v) if (k.long && k.s - v0 <= t + 1e-9) q = k; if (!q) return 0; const u = Math.min(Math.max(0, t + v0 - q.s), q.long || 0); return q.z + q.g0 * u + (q.long ? (q.g1 - q.g0) * u * u / (2 * q.long) : 0); };
    const pos: number[] = [], ix: number[] = [], w = 0.15; for (const g of h) { if (!g.long) continue; const n = Math.max(1, Math.ceil(g.long / (g.k0 || g.k1 ? 2 : 10))); for (let i = pos.length ? 1 : 0; i <= n; i++) { const t = g.long * i / n, p = along(g, t), z = high(g.s + t) + 0.02; for (const k of [w, -w]) { const x = p.x - Math.sin(p.dir) * k, y = z, d = -(p.y + Math.cos(p.dir) * k); pos.push(M[0] * x + M[4] * y + M[8] * d + M[12], M[1] * x + M[5] * y + M[9] * d + M[13], M[2] * x + M[6] * y + M[10] * d + M[14]); } const b = pos.length / 3 - 4; if (b >= 0) ix.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); } }
    el.props.Alignment = { 'Length (m)': +s.toFixed(3), Segments: h.filter(g => g.long).length }; const mesh = addMesh(m, { name: el.name, positions: new Float32Array(pos), indices: new Uint32Array(ix), color: '#ef4444', elementId: el.id, layer: el.cls }); el.meshIds.push(mesh.id);
  }
}

/** `api` must already be initialised (see engines.ts). */
export async function parseIfc(api: IfcAPI, bytes: Uint8Array, name = 'model.ifc', opts: { properties?: boolean } = {}): Promise<CadModel> {
  const m = emptyModel(name, 'ifc', 'web-ifc'); m.units = 'm'; // web-ifc scales geometry to metres
  const id = api.OpenModel(bytes, { COORDINATE_TO_ORIGIN: true });
  if (id < 0) { m.warnings.push('web-ifc could not open this file.'); return m; }
  try {
    m.meta.schema = String(api.GetModelSchema(id) ?? '');
    const elements = new Map<number, CadElement>();
    const elementFor = (expressID: number): CadElement => {
      let el = elements.get(expressID);
      if (!el) {
        let cls = 'IfcProduct', label = `#${expressID}`, guid = '';
        try { const line = api.GetLine(id, expressID); cls = api.GetNameFromTypeCode(line.type) || cls; label = val(line.Name) as string || val(line.LongName) as string || label; guid = String(val(line.GlobalId) ?? ''); } catch { /* keep defaults */ }
        el = { id: `ifc_${expressID}`, cls: ifcCase(cls), name: label, ...(guid ? { guid } : {}), meshIds: [], props: {} };
        elements.set(expressID, el); m.elements.push(el);
      }
      return el;
    };
    api.StreamAllMeshes(id, (flat) => {
      const el = elementFor(flat.expressID);
      const n = flat.geometries.size();
      for (let g = 0; g < n; g++) {
        const placed = flat.geometries.get(g);
        const geom = api.GetGeometry(id, placed.geometryExpressID);
        const verts = api.GetVertexArray(geom.GetVertexData(), geom.GetVertexDataSize());
        const idx = api.GetIndexArray(geom.GetIndexData(), geom.GetIndexDataSize());
        const t = placed.flatTransformation; // column-major 4x4
        const count = verts.length / 6; const pos = new Float32Array(count * 3); const nor = new Float32Array(count * 3);
        for (let v = 0; v < count; v++) {
          const x = verts[v * 6], y = verts[v * 6 + 1], z = verts[v * 6 + 2];
          pos[v * 3] = t[0] * x + t[4] * y + t[8] * z + t[12]; pos[v * 3 + 1] = t[1] * x + t[5] * y + t[9] * z + t[13]; pos[v * 3 + 2] = t[2] * x + t[6] * y + t[10] * z + t[14];
          const nx = verts[v * 6 + 3], ny = verts[v * 6 + 4], nz = verts[v * 6 + 5];
          const ox = t[0] * nx + t[4] * ny + t[8] * nz, oy = t[1] * nx + t[5] * ny + t[9] * nz, oz = t[2] * nx + t[6] * ny + t[10] * nz;
          const len = Math.hypot(ox, oy, oz) || 1; nor[v * 3] = ox / len; nor[v * 3 + 1] = oy / len; nor[v * 3 + 2] = oz / len;
        }
        const mesh = addMesh(m, { name: el.name, positions: pos, indices: new Uint32Array(idx), normals: nor, color: hexOf(placed.color), opacity: placed.color.w, elementId: el.id, layer: el.cls });
        el.meshIds.push(mesh.id);
        geom.delete();
      }
    });

    // Spatial tree (project > site > building > storey) as parent links.
    try {
      const root = await api.properties.getSpatialStructure(id, false);
      const walk = (node: any, parent?: string) => {
        const el = elementFor(node.expressID); if (parent && el.id !== parent) el.parent ??= parent;
        if (/IfcBuildingStorey/i.test(el.cls) && !el.meshIds.length) el.cls = 'IfcBuildingStorey';
        for (const c of node.children || []) walk(c, el.id);
      };
      walk(root);
    } catch { m.warnings.push('Spatial structure could not be read.'); }

    try { alignments(api, id, elementFor, m); } catch { m.warnings.push('The road or rail centre line could not be read.'); }

    if (opts.properties !== false) {
      try { readFacts(api, id, elementFor, m); } catch { m.warnings.push('Classifications and materials could not be read.'); }
      // Each property set is read once, however many things share it.
      const setsOf = new Map<number, number[]>(), read = new Map<number, any>(), rels = api.GetLineIDsWithType(id, IFC.RELDEFINESBYPROPERTIES);
      for (let i = 0; i < rels.size(); i++) { try { const r = api.GetLine(id, rels.get(i)), d = r.RelatingPropertyDefinition; for (const o of r.RelatedObjects ?? []) for (const x of Array.isArray(d) ? d : [d]) if (x?.value) { const l = setsOf.get(o.value); if (l) l.push(x.value); else setsOf.set(o.value, [x.value]); } } catch { /* a damaged link */ } }
      for (const [expressID, el] of elements) {
        // Spaces are not meshed by web-ifc, but their names and areas are what room schedules need.
        if (!el.meshIds.length && el.cls !== 'IfcSpace' && el.cls !== 'IfcZone' && el.cls !== 'IfcRoad' && el.cls !== 'IfcRailway') continue;
        try {
          const sets = (setsOf.get(expressID) ?? []).map(k => { let s = read.get(k); if (!s) read.set(k, s = api.GetLine(id, k, true)); return s; });
          for (const s of sets) {
            const setName = val(s.Name) as string || 'Properties'; const out: Record<string, string | number | boolean | null> = {};
            for (const p of s.HasProperties || s.Quantities || []) {
              const pn = val(p.Name) as string; if (!pn) continue;
              out[pn] = val(p.NominalValue) ?? val(p.LengthValue) ?? val(p.AreaValue) ?? val(p.VolumeValue) ?? val(p.CountValue) ?? val(p.WeightValue) ?? null;
            }
            if (setName === 'Plajah_Route' && typeof out.Design === 'string') { m.meta.route = out.Design; delete out.Design; } // our own road or railway, ready to edit again
            if (Object.keys(out).length) el.props[setName] = out;
          }
        } catch { /* some elements have no psets */ }
      }
    }
  } finally {
    api.CloseModel(id);
  }
  // web-ifc emits Y-up geometry, matching three.js.
  m.meta.upAxis = 'Y';
  return finish(m);
}

/** "IFCWALLSTANDARDCASE" -> "IfcWallStandardCase" using the known word list, else Ifc + Title. */
const WORDS = ['standard', 'case', 'element', 'proxy', 'building', 'storey', 'opening', 'covering', 'member', 'plate', 'railing', 'flight', 'distribution', 'flow', 'terminal', 'segment', 'fitting', 'furnishing', 'furniture', 'space', 'site', 'project', 'wall', 'slab', 'beam', 'column', 'door', 'window', 'stair', 'ramp', 'roof', 'footing', 'pile', 'curtain', 'type', 'system', 'zone', 'grid', 'annotation', 'virtual', 'alignment', 'road', 'bridge', 'rail', 'facility', 'part', 'course', 'earthworks', 'fill', 'cut', 'reinforcing', 'bar', 'mesh', 'tendon', 'fastener', 'mechanical', 'discrete', 'accessory', 'shading', 'device', 'transport', 'chimney', 'geographic', 'civil', 'controller', 'sensor', 'actuator', 'pipe', 'duct', 'cable', 'carrier', 'tray', 'valve', 'pump', 'fan', 'boiler', 'chiller', 'tank', 'light', 'fixture', 'outlet', 'sanitary', 'air', 'energy', 'conversion', 'storage', 'treatment', 'moving', 'controller'];
export function ifcCase(raw: string): string {
  if (/^Ifc[A-Z]/.test(raw)) return raw;
  let s = raw.toLowerCase().replace(/^ifc/, ''); let out = 'Ifc';
  while (s.length) {
    const w = WORDS.filter(x => s.startsWith(x)).sort((a, b) => b.length - a.length)[0];
    if (!w) { out += s[0].toUpperCase() + s.slice(1); break; }
    out += w[0].toUpperCase() + w.slice(1); s = s.slice(w.length);
  }
  return out;
}

