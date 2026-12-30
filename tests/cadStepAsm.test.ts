// Whole assemblies as STEP: the tree, names, colours, places and one copy of each repeated part.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { EXAMPLES } from '../services/cad/asm/examples';
import { bodiesOf, defOf, reach, toModel } from '../services/cad/asm/assembly';
import { assemblyStep, modelAsm } from '../services/cad/asm/toStep';
import { parseStep } from '../services/cad/step';

type Node = { name: string; meshes: number[]; children: Node[] };
const kernel = createRequire(import.meta.url)('occt-import-js')() as Promise<{ ReadStepFile: (b: Uint8Array, p: unknown) => { success: boolean; root: Node; meshes: Array<{ name: string; color?: number[]; attributes: { position: { array: number[] } } }> } }>;
for (const e of EXAMPLES) test(`${e.name} reads back with every part in its place`, async () => {
  const a = e.make(), w = assemblyStep(a), text = new TextDecoder().decode(w.bytes), used = new Set(a.items.map(i => i.def));
  assert.equal(text.match(/=PRODUCT\(/g)!.length, used.size + 1, 'one product for each kind of part, and the assembly'); assert.equal(text.match(/NEXT_ASSEMBLY_USAGE_OCCURRENCE/g)!.length, a.items.length); const solids = [...text.matchAll(/#(\d+)=(?:MANIFOLD_SOLID_BREP|BREP_WITH_VOIDS)/g)].map(x => x[1]), dyed = new Set([...text.matchAll(/STYLED_ITEM\('color',\(#\d+\),#(\d+)\)/g)].map(x => x[1])); assert.ok(solids.length === w.solids && solids.every(x => dyed.has(x)), 'every solid has a colour'); assert.match(text, /SI_UNIT\(\.MILLI\.,\.METRE\.\)/);
  const r = (await kernel).ReadStepFile(w.bytes, { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.002, angularDeflection: 0.4 }); assert.ok(r.success);
  const top = r.root.children[0]; assert.equal(top.name, a.name); assert.equal(top.children.length, a.items.length);
  const all = (n: Node): number[] => [...n.meshes, ...n.children.flatMap(all)], lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  a.items.forEach((it, i) => { const m = all(top.children[i]).map(k => r.meshes[k]), l = [1e9, 1e9, 1e9], h = [-1e9, -1e9, -1e9]; for (const x of m) x.attributes.position.array.forEach((v, k) => { l[k % 3] = Math.min(l[k % 3], v); h[k % 3] = Math.max(h[k % 3], v); lo[k % 3] = Math.min(lo[k % 3], v); hi[k % 3] = Math.max(hi[k % 3], v); });
    const [p, q] = reach(a, x => x.id === it.id), size = Math.hypot(...q.map((v, d) => v - p[d])); // boxes of turned parts are loose, so check they hold the part
    for (let d = 0; d < 3; d++) { assert.ok(l[d] > p[d] - size * 0.01 && h[d] < q[d] + size * 0.01, `${it.name} is where it should be`); }
    if (m.length > 1) return; const want = bodiesOf(defOf(a, it.id)!.shape)[0].color, got = m[0].color!; /* this reader gives no colours for a part of several solids */ /* the reader hands back linear light */ [1, 3, 5].forEach((c, k) => assert.ok(Math.abs(((parseInt(want.slice(c, c + 2), 16) / 255 + 0.055) / 1.055) ** 2.4 - got[k]) < 0.01, `${it.name} keeps its colour: ${want} ${got}`)); });
  const m = toModel(a), L = [1e9, 1e9, 1e9], H = [-1e9, -1e9, -1e9]; for (const x of m.meshes) x.positions.forEach((v, k) => { L[k % 3] = Math.min(L[k % 3], v); H[k % 3] = Math.max(H[k % 3], v); }); for (let d = 0; d < 3; d++) assert.ok(Math.abs(L[d] - lo[d]) < 0.3 && Math.abs(H[d] - hi[d]) < 0.3, `outside ${d}: ${L[d]} ${lo[d]} ${H[d]} ${hi[d]}`);
});
test('the CAD room opens our own file and keeps the names', async () => {
  const a = EXAMPLES[0].make(), m = parseStep(await kernel as never, assemblyStep(a).bytes, 'four.step'); assert.equal(m.units, 'mm'); for (const d of a.defs) assert.equal(m.elements.filter(e => e.name === d.name).length, a.items.filter(i => i.def === d.id).length, d.name);
  assert.equal(m.meshes[0].color, '#c9ced6'); const back = assemblyStep(modelAsm(m)); assert.equal(back.open.length, 0); assert.ok(back.faces.cylinder >= 12, 'read, written and still round');
});
