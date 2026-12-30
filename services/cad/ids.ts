// Information Delivery Specification 1.0 (buildingSMART): a client's list of what a model must say about itself.
// Checks IFC class and type, attributes, property sets, classification, material and what a thing is part of. A model
// that did not come from an IFC file cannot answer all of those: they are reported as not checked, never as passed.
import type { CadElement, CadModel } from './model';
import { kid, kids, readXml, textOf, type Xml } from './xml';

type Value = { any: true } | { is: string } | { oneOf: string[] } | { like: RegExp } | { min?: number; max?: number; minOpen?: boolean; maxOpen?: boolean } | { unknown: true };
interface Facet { /** Which link, for "part of". */ rel?: string; kind: string; how: 'required' | 'prohibited' | 'optional'; name: Value; set?: Value; value: Value; says: string }
export interface IdsSpec { name: string; applies: Facet[]; needs: Facet[]; must: 'some' | 'none' | 'any' }
export interface IdsResult { name: string; applies: number; passed: number; fails: Array<{ element: CadElement; why: string }>; notChecked: string[]; verdict: 'pass' | 'fail' | 'not checked' | 'nothing to check' }

function value(x: Xml | undefined): Value {
  if (!x) return { any: true }; const s = kid(x, 'simpleValue'); if (s) return { is: s.text.trim() }; const r = kid(x, 'restriction'); if (!r) return { any: true };
  const list = kids(r, 'enumeration').map(e => e.attrs.value ?? ''); if (list.length) return { oneOf: list };
  const p = kid(r, 'pattern')?.attrs.value; if (p !== undefined) { if (p.length > 200 || /\([^)]*[+*][^)]*\)[+*{]/.test(p)) return { unknown: true }; try { return { like: new RegExp(`^(?:${p})$`, 'u') }; } catch { return { unknown: true }; } }
  const b = (k: string) => { const v = Number(kid(r, k)?.attrs.value ?? NaN); return Number.isFinite(v) ? v : undefined; }, min = b('minInclusive') ?? b('minExclusive'), max = b('maxInclusive') ?? b('maxExclusive');
  return min !== undefined || max !== undefined ? { min, max, minOpen: b('minExclusive') !== undefined, maxOpen: b('maxExclusive') !== undefined } : { unknown: true };
}
const say = (v: Value): string => ('is' in v ? `“${v.is}”` : 'oneOf' in v ? `one of ${v.oneOf.join(', ')}` : 'like' in v ? `matching ${v.like.source.slice(4, -2)}` : 'min' in v || 'max' in v ? [v.min !== undefined && `${v.minOpen ? 'more than' : 'at least'} ${v.min}`, v.max !== undefined && `${v.maxOpen ? 'less than' : 'at most'} ${v.max}`].filter(Boolean).join(' and ') : 'a value');
function match(v: Value, x: unknown, loose = false): boolean {
  if (x === null || x === undefined || x === '') return false; if ('any' in v) return true; const s = String(x), eq = (a: string) => (loose ? a.toLowerCase() === s.toLowerCase() : a === s || (a.trim() !== '' && Number.isFinite(+a) && typeof x === 'number' && Math.abs(+a - x) <= 1e-6 * Math.max(1, Math.abs(+a))) || (typeof x === 'boolean' && a.toLowerCase() === s));
  if ('is' in v) return eq(v.is); if ('oneOf' in v) return v.oneOf.some(eq); if ('like' in v) return v.like.test(loose ? s.toUpperCase() : s); if ('unknown' in v) return false;
  const n = typeof x === 'number' ? x : parseFloat(s); return Number.isFinite(n) && (v.min === undefined || (v.minOpen ? n > v.min : n >= v.min)) && (v.max === undefined || (v.maxOpen ? n < v.max : n <= v.max));
}
const facet = (f: Xml): Facet => { const how = (f.attrs.cardinality ?? 'required') as Facet['how'], base = { kind: f.name, how }; switch (f.name) {
  case 'entity': return { ...base, name: value(kid(f, 'name')), value: value(kid(f, 'predefinedType')), says: `is ${say(value(kid(f, 'name')))}${kid(f, 'predefinedType') ? ` of type ${say(value(kid(f, 'predefinedType')))}` : ''}` };
  case 'attribute': return { ...base, name: value(kid(f, 'name')), value: value(kid(f, 'value')), says: `${textOf(kid(f, 'name'), 'simpleValue') || 'attribute'} is ${say(value(kid(f, 'value')))}` };
  case 'property': return { ...base, set: value(kid(f, 'propertySet')), name: value(kid(f, 'baseName')), value: value(kid(f, 'value')), says: `${textOf(kid(f, 'baseName'), 'simpleValue') || 'property'} in ${textOf(kid(f, 'propertySet'), 'simpleValue') || 'its property sets'} is ${say(value(kid(f, 'value')))}` };
  case 'classification': return { ...base, set: value(kid(f, 'system')), name: { any: true }, value: value(kid(f, 'value')), says: `classification${kid(f, 'system') ? ` in ${say(value(kid(f, 'system')))}` : ''} is ${say(value(kid(f, 'value')))}` };
  case 'material': return { ...base, name: { any: true }, value: value(kid(f, 'value')), says: `material is ${say(value(kid(f, 'value')))}` };
  case 'partOf': { const e = kid(f, 'entity'); return { ...base, rel: f.attrs.relation || undefined, name: value(kid(e, 'name')), value: value(kid(e, 'predefinedType')), says: `is part of ${say(value(kid(e, 'name')))}${kid(e, 'predefinedType') ? ` of type ${say(value(kid(e, 'predefinedType')))}` : ''}` }; }
  default: return { ...base, name: { unknown: true }, value: { any: true }, says: f.name }; } };
export function readIds(text: string): { title: string; specs: IdsSpec[] } {
  const root = readXml(text.replace(/^\uFEFF/, '')); if (root.name !== 'ids') throw new Error('This is not an IDS file.');
  const specs = kids(kid(root, 'specifications'), 'specification').map(s => { const a = kid(s, 'applicability'), min = a?.attrs.minOccurs ?? '0', max = a?.attrs.maxOccurs ?? 'unbounded'; return { name: s.attrs.name || 'Unnamed rule', applies: (a?.kids ?? []).map(facet), needs: (kid(s, 'requirements')?.kids ?? []).map(facet), must: max === '0' ? 'none' as const : min !== '0' ? 'some' as const : 'any' as const }; });
  if (!specs.length) throw new Error('There are no rules in this IDS file.'); return { title: textOf(kid(root, 'info'), 'title') || 'Rules', specs };
}
/** true, false, or null when we cannot tell. */
function holds(f: Facet, e: CadElement, all: Map<string, CadElement>): boolean | null {
  if ([f.name, f.value, f.set].some(v => v && 'unknown' in v)) return null;
  if (f.kind === 'entity') { const is = match(f.name, e.cls, true); return !is || 'any' in f.value ? is : e.facts ? match(f.value, e.facts.type, true) : null; }
  if (f.kind === 'attribute') { if (e.facts) return Object.entries(e.facts.attrs).some(([k, v]) => match(f.name, k) && match(f.value, v)); const at: Record<string, unknown> = { Name: e.name, GlobalId: e.guid }; if (!('is' in f.name) || !(f.name.is in at)) return null; return match(f.value, at[f.name.is]); }
  if (f.kind === 'classification') return e.facts ? e.facts.classes.some(c => (!f.set || 'any' in f.set || match(f.set, c.system)) && ('any' in f.value || c.codes.some(k => match(f.value, k)))) : null;
  if (f.kind === 'material') return e.facts ? ('any' in f.value ? e.facts.materials.length > 0 : e.facts.materials.some(k => match(f.value, k))) : null;
  if (f.kind === 'partOf') { if (!e.facts) return null; const seen = new Set<string>(), up = (x: CadElement): boolean => (x.facts?.within ?? []).some(w => { if ((f.rel && w.rel !== f.rel) || seen.has(w.id)) return false; seen.add(w.id); const to = all.get(w.id); return !!to && ((match(f.name, to.cls, true) && ('any' in f.value || match(f.value, to.facts?.type, true))) || up(to)); }); return up(e); }
  if (f.kind === 'property') return Object.entries(e.props).some(([set, props]) => (!f.set || match(f.set, set)) && Object.entries(props).some(([k, v]) => match(f.name, k) && match(f.value, v)));
  return null;
}
/** A property that is present at all, whatever it says. */
const present = (f: Facet, e: CadElement, all: Map<string, CadElement>) => (f.kind === 'entity' ? holds(f, e, all) : holds({ ...f, value: { any: true } }, e, all));
export function checkIds(m: CadModel, specs: IdsSpec[]): IdsResult[] {
  const all = new Map(m.elements.map(e => [e.id, e]));
  return specs.map(s => {
    const skip = new Set<string>(); for (const f of s.applies) if (m.elements.length && m.elements.some(e => holds(f, e, all) === null) && !m.elements.some(e => holds(f, e, all) === true)) skip.add(f.says);
    const base = { name: s.name, passed: 0, fails: [] as IdsResult['fails'], notChecked: [...skip] }; if (skip.size) return { ...base, applies: 0, verdict: 'not checked' as const };
    const on = m.elements.filter(e => s.applies.length > 0 && s.applies.every(f => holds(f, e, all) === true)), open = new Set<string>();
    if (s.must === 'none') return { ...base, applies: on.length, fails: on.map(element => ({ element, why: 'should not be in the model' })), verdict: on.length ? 'fail' : 'pass' };
    for (const e of on) { const why: string[] = []; for (const f of s.needs) { const r = holds(f, e, all); if (r === null) { open.add(f.says); continue; } if (f.how === 'required' ? !r : f.how === 'prohibited' ? r : present(f, e, all) && !r) why.push(f.how === 'prohibited' ? `must not say that ${f.says}` : `needs: ${f.says}`); } if (why.length) base.fails.push({ element: e, why: why.join('; ') }); else base.passed++; }
    return { ...base, notChecked: [...open], applies: on.length, verdict: base.fails.length || (!on.length && s.must === 'some') ? 'fail' : open.size ? 'not checked' : on.length ? 'pass' : 'nothing to check' };
  });
}
