// Pack a game GLB for the browser: meshopt geometry (quantized, morph targets included) + WebP textures.
// Keeps every node (marker empties such as katana_base/tip), named material, skin and extras, so game code
// that looks things up by name still works. Writes a <name>.web.glb twin next to the source; the loader
// (e.g. games/era-clash-3d/src/core/character.ts WEB_PACKED) reads the twin and falls back to the source.
//   setup (once, off the repo):  cd D:/plajah-tmp/gltf-tools && npm i @gltf-transform/core@4 @gltf-transform/extensions@4 @gltf-transform/functions@4 meshoptimizer sharp
//   run:  copy this file into D:/plajah-tmp/gltf-tools/ and run  node packGlb.mjs <src.glb> <dst.web.glb>  there
//         (ESM resolves packages from the script's own folder; the tools stay out of the app's package.json)
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, quantize, reorder, meshopt, textureCompress } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
const [,, src, dst] = process.argv;
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(src);
// empty primitives (a builder's piece with nothing in it) carry no POSITION and stop quantize: drop them first
for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) if (!p.getAttribute('POSITION')?.getCount() || p.getIndices()?.getCount() === 0) { m.removePrimitive(p); p.dispose(); }
for (const n of doc.getRoot().listNodes()) if (n.getMesh() && !n.getMesh().listPrimitives().length) { const m = n.getMesh(); n.setMesh(null); if (!m.listParents().some((x) => x.propertyType === 'Node')) m.dispose(); }
for (const m of doc.getRoot().listMeshes()) if (!m.listPrimitives().length) m.dispose();
const colorSlots = /baseColor|emissive|sheenColor|specularColor/;
await doc.transform(
  dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.TEXTURE] }),
  reorder({ encoder: MeshoptEncoder }),
  quantize({ quantizePosition: 16, quantizeNormal: 12, quantizeTexcoord: 16, quantizeColor: 12, quantizeWeight: 12, quantizeGeneric: 16 }),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  // colour textures: visually lossless WebP; data maps (normal, ORM, clearcoat…): lossless WebP
  textureCompress({ encoder: sharp, targetFormat: 'webp', slots: colorSlots, quality: 92 }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', slots: /^(?!.*(baseColor|emissive|sheenColor|specularColor)).*$/, lossless: true }),
);
await io.write(dst, doc);
const fs = await import('node:fs');
console.log(src, (fs.statSync(src).size/1e6).toFixed(1), 'MB ->', dst, (fs.statSync(dst).size/1e6).toFixed(1), 'MB');
