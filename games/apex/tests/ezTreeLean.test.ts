// Apex builds @dgreenheck/ez-tree from source with its textures stubbed (vite.config.mjs `apex-ez-tree-lean`). The trees it grows
// must be the same as the prebuilt package's, vertex for vertex, and the bundle must carry no images.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { build, type Plugin } from 'esbuild';

const root = process.cwd();
const LIB = path.resolve(root, 'node_modules/@dgreenheck/ez-tree/src/lib');
const entry = `
import { Tree, TreePreset } from '@dgreenheck/ez-tree';
export function grow(name, seed) {
  const t = new Tree();
  t.loadPreset(name);
  t.options.seed = seed;
  t.generate();
  const pick = g => ({ p: Array.from(g.attributes.position.array), u: Array.from(g.attributes.uv?.array ?? []), i: Array.from(g.index?.array ?? []) });
  return { bark: pick(t.branchesMesh.geometry), leaves: pick(t.leavesMesh.geometry) };
}
export const presets = Object.keys(TreePreset);
`;
// the same resolution the Apex Vite plugin does
const lean: Plugin = {
  name: 'lean',
  setup(b) {
    b.onResolve({ filter: /^@dgreenheck\/ez-tree$/ }, () => ({ path: path.join(LIB, 'index.js') }));
    b.onResolve({ filter: /^\.\/textures(\.js)?$/ }, a => a.importer.startsWith(LIB) ? { path: path.resolve(root, 'games/apex/src/ezTreeNoTextures.ts') } : undefined);
  },
};
async function bundle(plugins: Plugin[]) {
  const out = await build({ stdin: { contents: entry, resolveDir: root, loader: 'js' }, bundle: true, write: false, format: 'esm', platform: 'node', plugins, logLevel: 'silent' });
  return out.outputFiles[0].text;
}
async function load(code: string) {
  return import('data:text/javascript;base64,' + Buffer.from(code).toString('base64')) as Promise<{ grow: (n: string, s: number) => { bark: Record<string, number[]>; leaves: Record<string, number[]> }; presets: string[] }>;
}

test('the lean build grows exactly the trees the prebuilt package grows, with no images in it', async () => {
  // the prebuilt file loads its images on import: give it a do-nothing <img>
  const g = globalThis as unknown as { document?: unknown };
  g.document ??= { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_v: string) {} }) };
  const prebuiltCode = await bundle([]), leanCode = await bundle([lean]);
  assert.ok(prebuiltCode.includes('data:image/jpeg;base64'));
  assert.equal(leanCode.includes('data:image'), false);
  // both bundles carry three.js; the difference is the inlined images
  assert.ok(prebuiltCode.length - leanCode.length > 3_500_000, `lean ${leanCode.length} vs prebuilt ${prebuiltCode.length}`);
  const [a, b] = [await load(prebuiltCode), await load(leanCode)];
  assert.deepEqual(b.presets, a.presets);
  let checked = 0;
  for (const name of a.presets) for (const seed of [1, 4242, 90210]) {
    const x = a.grow(name, seed), y = b.grow(name, seed);
    assert.deepEqual(y, x, `${name} seed ${seed}`);
    checked++;
  }
  assert.ok(checked >= 30);
});
