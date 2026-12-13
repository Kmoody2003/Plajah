// Crowd twin of a Character Forge GLB: one skinned primitive, one material, ~25k triangles — the look a mob wears past
// its LOD distance (games/era-clash-3d/src/core/mobs.ts KindSpec.looks, `crowd: true`). Writes <name>.crowd.glb.
//   - rigid socket meshes (swords, axes) are dropped: the full look's own stay on at every distance;
//   - every material's colour goes into one atlas (painted maps shrunk to tiles, plain colours as swatches), roughness
//     and metalness into a matching ORM atlas; normal maps and morph targets go;
//   - hair cards are thinned (whole cards kept or dropped), then all parts are joined and simplified to the budget;
//   - the skeleton and every node name stay, so mobs.ts binds the twin's mesh to the full look's own bones.
//   setup (once, off the repo):  cd D:/plajah-tmp/gltf-tools && npm i @gltf-transform/core@4 @gltf-transform/extensions@4 @gltf-transform/functions@4 meshoptimizer sharp
//   run:  copy this file into D:/plajah-tmp/gltf-tools/ and run  node crowdGlb.mjs <src.glb> [dst.crowd.glb] [tris=25000]  there
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplify, quantize, meshopt, prune, dedup } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'node:fs';

const [,, src, dstArg, trisArg] = process.argv;
const dst = dstArg ?? src.replace(/\.glb$/, '.crowd.glb');
const BUDGET = Number(trisArg ?? 25000);
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(src);
const root = doc.getRoot();
const tris = (p) => (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3;

// ---- 1. only the skinned body stays; rigid sockets and instanced lacing belong to the full look ----------------------
const skinned = [];
for (const n of root.listNodes()) {
  const m = n.getMesh(); if (!m) continue;
  if (!n.getSkin() || n.getExtension('EXT_mesh_gpu_instancing')) { n.setMesh(null); continue; }
  skinned.push(n);
}
const host = skinned[0];
if (!host) throw new Error('no skinned mesh');
const mesh = host.getMesh();
for (const n of skinned.slice(1)) {
  if (n.getSkin() !== host.getSkin()) throw new Error(`${n.getName()}: a second skin`);
  for (const p of n.getMesh().listPrimitives()) mesh.addPrimitive(p);
  n.setMesh(null);
}
const prims = mesh.listPrimitives().filter((p) => tris(p) > 0);
for (const p of mesh.listPrimitives()) if (!prims.includes(p)) mesh.removePrimitive(p);
const before = prims.reduce((a, p) => a + tris(p), 0);

// ---- 2. the atlas: one tile per material ---------------------------------------------------------------------------
const PAD = 4;
const tileSize = (m) => {
  const t = m.getBaseColorTexture(); if (!t) return 16;
  const n = m.getName();
  return /^face/.test(n) ? 512 : /^(scalp|hairCards|skin)/.test(n) ? 256 : 128;
};
const mats = [...new Set(prims.map((p) => p.getMaterial()))];
const tiles = mats.map((m) => ({ m, s: tileSize(m) })).sort((a, b) => b.s - a.s);
// shelf packing, power-of-two square atlas
let A = 512;
const pack = (size) => {
  let x = 0, y = 0, row = 0;
  for (const t of tiles) {
    const w = t.s + 2 * PAD;
    if (x + w > size) { x = 0; y += row; row = 0; }
    if (y + w > size) return false;
    t.x = x + PAD; t.y = y + PAD; x += w; row = Math.max(row, w);
  }
  return true;
};
while (!pack(A)) A *= 2;
const color = Buffer.alloc(A * A * 4), orm = Buffer.alloc(A * A * 4);
const put = (buf, t, px, w) => {
  // the tile plus PAD pixels of its own edge repeated round it (no bleeding from the neighbours at small mips)
  for (let j = -PAD; j < t.s + PAD; j++) for (let i = -PAD; i < t.s + PAD; i++) {
    const si = Math.min(w - 1, Math.max(0, i)), sj = Math.min(w - 1, Math.max(0, j));
    const o = ((t.y + j) * A + (t.x + i)) * 4, q = (sj * w + si) * 4;
    buf[o] = px[q]; buf[o + 1] = px[q + 1]; buf[o + 2] = px[q + 2]; buf[o + 3] = px[q + 3];
  }
};
for (const t of tiles) {
  const m = t.m, f = m.getBaseColorFactor(), tex = m.getBaseColorTexture();
  let px;
  if (tex) {
    px = await sharp(Buffer.from(tex.getImage())).ensureAlpha().resize(t.s, t.s, { fit: 'fill' }).raw().toBuffer();
    // the factor tints the map
    for (let i = 0; i < px.length; i += 4) for (let k = 0; k < 4; k++) px[i + k] = Math.round(px[i + k] * f[k]);
  } else {
    // a plain colour: the factor, in sRGB like the maps
    const s = (c) => Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
    px = Buffer.alloc(t.s * t.s * 4);
    for (let i = 0; i < px.length; i += 4) { px[i] = s(f[0]); px[i + 1] = s(f[1]); px[i + 2] = s(f[2]); px[i + 3] = 255; }
  }
  put(color, t, px, t.s);
  // roughness and metalness as the material's own factors (glTF ORM: G roughness, B metal); metal reads a little rough
  const r = Math.round(255 * Math.min(1, m.getRoughnessFactor() + 0.1 * m.getMetallicFactor())), mt = Math.round(255 * m.getMetallicFactor());
  const o = Buffer.alloc(t.s * t.s * 4);
  for (let i = 0; i < o.length; i += 4) { o[i] = 255; o[i + 1] = r; o[i + 2] = mt; o[i + 3] = 255; }
  put(orm, t, o, t.s);
}
const atlasTex = doc.createTexture('crowd_color').setMimeType('image/png')
  .setImage(new Uint8Array(await sharp(color, { raw: { width: A, height: A, channels: 4 } }).png().toBuffer()));
const ormTex = doc.createTexture('crowd_orm').setMimeType('image/png')
  .setImage(new Uint8Array(await sharp(orm, { raw: { width: A, height: A, channels: 4 } }).removeAlpha().png().toBuffer()));
const crowd = doc.createMaterial('crowd').setBaseColorTexture(atlasTex).setMetallicRoughnessTexture(ormTex)
  .setMetallicFactor(1).setRoughnessFactor(1).setAlphaMode('MASK').setAlphaCutoff(0.5).setDoubleSided(true);

// ---- 3. each part onto its tile, hair cards thinned, the rest stripped to what the crowd material reads -----------------
const KEEP = new Set(['POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0']);
for (const p of prims) {
  const m = p.getMaterial(), t = tiles.find((x) => x.m === m);
  for (const tg of p.listTargets()) p.removeTarget(tg);
  const pos = p.getAttribute('POSITION'), n = pos.getCount();
  const uvIn = m.getBaseColorTexture() ? p.getAttribute(`TEXCOORD_${m.getBaseColorTextureInfo().getTexCoord()}`) : null;
  const uv = new Float32Array(n * 2), e = [0, 0];
  for (let i = 0; i < n; i++) {
    let u = 0.5, v = 0.5;
    if (uvIn) { uvIn.getElement(i, e); u = Math.min(1, Math.max(0, e[0])); v = Math.min(1, Math.max(0, e[1])); }
    uv[i * 2] = (t.x + u * t.s) / A; uv[i * 2 + 1] = (t.y + v * t.s) / A;
  }
  p.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(uv).setBuffer(pos.getBuffer()));
  for (const s of p.listSemantics()) if (!KEEP.has(s)) p.setAttribute(s, null);
  // the joints as u16 everywhere, so every part can join
  const J = p.getAttribute('JOINTS_0');
  if (J && !(J.getArray() instanceof Uint16Array)) p.setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(Uint16Array.from(J.getArray())).setBuffer(J.getBuffer()));
  const W = p.getAttribute('WEIGHTS_0');
  if (W && !(W.getArray() instanceof Float32Array)) {
    const a = W.getArray(), norm = W.getNormalized(), max = a instanceof Uint8Array ? 255 : a instanceof Uint16Array ? 65535 : 1;
    p.setAttribute('WEIGHTS_0', doc.createAccessor().setType('VEC4').setArray(Float32Array.from(a, (x) => (norm ? x / max : x))).setBuffer(W.getBuffer()));
  }
  if (/^hairCards/.test(m.getName())) thinCards(p, 0.45);
  p.setMaterial(crowd);
}

/** Keep about `keep` of the cards: each connected piece kept or dropped whole. */
function thinCards(p, keep) {
  const idx = p.getIndices(); if (!idx) return;
  const a = idx.getArray(), n = p.getAttribute('POSITION').getCount();
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  for (let i = 0; i < a.length; i += 3) { const r = find(a[i]); parent[find(a[i + 1])] = r; parent[find(a[i + 2])] = r; }
  const out = [];
  // a hash of the piece's root decides, so the same cards go on every run
  for (let i = 0; i < a.length; i += 3) { const r = find(a[i]); if (((r * 2654435761) >>> 0) / 4294967296 < keep) out.push(a[i], a[i + 1], a[i + 2]); }
  idx.setArray(new Uint32Array(out));
}

// ---- 4. one primitive, simplified to the budget --------------------------------------------------------------------
const all = mesh.listPrimitives();
const base = all[0];
for (const p of all.slice(1)) {
  // append p into base (same attribute set after step 3)
  const off = base.getAttribute('POSITION').getCount();
  for (const s of base.listSemantics()) {
    const A0 = base.getAttribute(s), A1 = p.getAttribute(s);
    const C = A0.getArray().constructor, merged = new C(A0.getArray().length + A1.getArray().length);
    merged.set(A0.getArray()); merged.set(A1.getArray(), A0.getArray().length);
    A0.setArray(merged);
  }
  const i0 = base.getIndices().getArray(), i1 = p.getIndices().getArray();
  const mi = new Uint32Array(i0.length + i1.length); mi.set(i0); for (let i = 0; i < i1.length; i++) mi[i0.length + i] = i1[i] + off;
  base.getIndices().setArray(mi);
  mesh.removePrimitive(p);
}
const joined = tris(base);
await doc.transform(
  weld(),
  simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, BUDGET / joined), error: 0.008 }),
  prune(), dedup(),
  quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 14, quantizeWeight: 10 }),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
);
// the atlases as WebP: colour lossy, the flat ORM lossless
for (const [t, lossless] of [[atlasTex, false], [ormTex, true]]) {
  t.setImage(new Uint8Array(await sharp(Buffer.from(t.getImage())).webp(lossless ? { lossless: true } : { quality: 90, alphaQuality: 100 }).toBuffer())).setMimeType('image/webp');
}
doc.createExtension(ALL_EXTENSIONS.find((E) => E.EXTENSION_NAME === 'EXT_texture_webp')).setRequired(true);
await io.write(dst, doc);
console.log(`${src}: ${before | 0} tris in ${prims.length} parts -> ${tris(mesh.listPrimitives()[0]) | 0} tris, 1 part, atlas ${A}², ${(fs.statSync(dst).size / 1e6).toFixed(2)} MB -> ${dst}`);
