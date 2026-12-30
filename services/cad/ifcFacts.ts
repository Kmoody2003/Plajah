// What an IFC file says about each thing beyond its shape and property sets: its classification codes, its materials,
// its type, its plain attributes, and what it is part of. The requirement checks need these.
import type { IfcAPI } from 'web-ifc';
import type { CadElement, CadModel } from './model';

export interface ElementFacts { attrs: Record<string, string | number | boolean>; /** PredefinedType, or ObjectType when the file says its own. */ type?: string; classes: Array<{ system: string; codes: string[] }>; materials: string[]; /** Straight up, one step. */ within: Array<{ rel: string; id: string }> }
const R = { CLASSIFICATION: 919958153, MATERIAL: 2655215786, TYPE: 781010003, AGGREGATES: 160246688, CONTAINED: 3242617779, GROUP: 1307041759, VOIDS: 1401173127, FILLS: 3940055652, NESTS: 3268803585 };
const v = (x: any): any => (x && typeof x === 'object' && 'value' in x ? x.value : null), many = (x: any): any[] => (Array.isArray(x) ? x : x ? [x] : []);

export function readFacts(api: IfcAPI, id: number, elementFor: (n: number) => CadElement, m: CadModel) {
  const line = new Map<number, any>(), get = (n: number) => { let l = line.get(n); if (l === undefined) { try { l = api.GetLine(id, n); } catch { l = null; } line.set(n, l); } return l; }, each = (type: number, f: (r: any) => void) => { const l = api.GetLineIDsWithType(id, type); for (let i = 0; i < l.size(); i++) { try { f(api.GetLine(id, l.get(i))); } catch { /* a damaged link */ } } };
  const typeOf = new Map<number, number>(), classes = new Map<number, ElementFacts['classes']>(), materials = new Map<number, string[]>(), up = new Map<number, Array<{ rel: string; to: number }>>();
  const rel = (name: string, type: number, whole: string, parts: string) => each(type, r => { const to = v(r[whole]); if (typeof to !== 'number') return; for (const p of many(r[parts])) { const n = v(p); if (typeof n === 'number') up.set(n, [...(up.get(n) ?? []), { rel: name, to }]); } });
  rel('IFCRELAGGREGATES', R.AGGREGATES, 'RelatingObject', 'RelatedObjects'); rel('IFCRELNESTS', R.NESTS, 'RelatingObject', 'RelatedObjects'); rel('IFCRELCONTAINEDINSPATIALSTRUCTURE', R.CONTAINED, 'RelatingStructure', 'RelatedElements'); rel('IFCRELASSIGNSTOGROUP', R.GROUP, 'RelatingGroup', 'RelatedObjects'); rel('IFCRELVOIDSELEMENT IFCRELFILLSELEMENT', R.VOIDS, 'RelatingBuildingElement', 'RelatedOpeningElement'); rel('IFCRELVOIDSELEMENT IFCRELFILLSELEMENT', R.FILLS, 'RelatingOpeningElement', 'RelatedBuildingElement');
  each(R.TYPE, r => { const t = v(r.RelatingType); if (typeof t === 'number') for (const o of many(r.RelatedObjects)) typeOf.set(v(o), t); });
  // A code belongs to its own reference and to every broader one above it.
  each(R.CLASSIFICATION, r => { let c = get(v(r.RelatingClassification)), system = '', codes: string[] = []; for (let i = 0; c && i < 20; i++) { const code = v(c.Identification) ?? v(c.ItemReference); if ('ReferencedSource' in c) { if (code) codes.push(String(code)); const next = v(c.ReferencedSource); c = typeof next === 'number' ? get(next) : null; } else { system = String(v(c.Name) ?? ''); c = null; } } for (const o of many(r.RelatedObjects)) { const n = v(o); classes.set(n, [...(classes.get(n) ?? []), { system, codes }]); } });
  const names = (n: any, depth = 0): string[] => { const x = typeof n === 'number' ? get(n) : null; if (!x || depth > 6) return []; const own = [v(x.Name), v(x.Category), v(x.LayerSetName)].filter((s): s is string => typeof s === 'string' && s !== ''); return [...own, ...['Material', 'Materials', 'MaterialLayers', 'MaterialConstituents', 'MaterialProfiles', 'ForLayerSet', 'ForProfileSet'].flatMap(k => many(x[k]).flatMap(q => names(v(q), depth + 1)))]; };
  each(R.MATERIAL, r => { const l = names(v(r.RelatingMaterial)); for (const o of many(r.RelatedObjects)) { const n = v(o); materials.set(n, [...new Set([...(materials.get(n) ?? []), ...l])]); } });
  for (const e of [...m.elements]) {
    const n = Number(e.id.slice(4)), x = get(n), t = typeOf.get(n), kind = t ? get(t) : null; if (!x) continue; const attrs: ElementFacts['attrs'] = {}; for (const [k, a] of Object.entries(x)) { const q = v(a); if (/^[A-Z]/.test(k) && q !== null && q !== '' && (a as any).type !== 5) attrs[k] = q; }
    const own = (q: any, other: string) => { const p = v(q?.PredefinedType); return !p || p === 'NOTDEFINED' ? undefined : p === 'USERDEFINED' ? String(v(q[other]) ?? '') || undefined : String(p); };
    const c = classes.get(n) ?? [], mine = new Set(c.map(q => q.system)), facts: ElementFacts = { attrs, type: own(kind, 'ElementType') ?? own(x, 'ObjectType'), classes: [...c, ...(t ? classes.get(t) ?? [] : []).filter(q => !mine.has(q.system))], materials: materials.get(n) ?? (t ? materials.get(t) : undefined) ?? [], within: [] }; e.facts = facts;
  }
  // The chain upwards, with each step a thing of its own even when it has no shape.
  const walk = (n: number, depth: number) => { const e = elementFor(n); if (!e.facts) { const x = get(n); e.facts = { attrs: {}, type: x ? String(v(x.PredefinedType) ?? '') || undefined : undefined, classes: classes.get(n) ?? [], materials: materials.get(n) ?? [], within: [] }; } if (e.facts.within.length || depth > 12) return; for (const q of up.get(n) ?? []) { e.facts.within.push({ rel: q.rel, id: elementFor(q.to).id }); walk(q.to, depth + 1); } };
  for (const e of [...m.elements]) walk(Number(e.id.slice(4)), 0);
}
