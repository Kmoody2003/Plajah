// playkit/world/strata/packCodec.ts
//
// PJS2: the wire form of a Strata tower. Lossless: unpacking gives back exactly the bytes the bake wrote (for the leaf clusters, the
// only ones the runtime draws), so every check in decode.ts still applies and nothing about the image changes.
//
// Why: ranged responses from a CDN are not HTTP-compressed, so the raw pack (32 bytes per vertex, float32) crossed the network at full
// size. Floats compress badly as they lie; split into planes they compress well:
//   1. the leaf clusters only, in manifest order (parents are never drawn at runtime);
//   2. each of the 8 vertex lanes (px py pz nx ny nz u v) as its own stream of float bits, delta-coded against the previous vertex;
//   3. every stream split into byte planes (all low bytes, then the next ...), so the slowly changing high bytes form long runs;
//   4. the indices, delta-coded, byte-planed the same way;
//   5. raw DEFLATE (`deflate-raw`), which every current browser decompresses natively (DecompressionStream), workers included.
// Ironport's six pilot towers: 1,264,280 bytes -> about 283 KB (4.5x).

import type { StrataManifest } from './types';

export const PJS2_ENCODING = 'pjs2-deflate-raw' as const;
const LANES = 8;

function leaves(m: StrataManifest) { return m.clusters.filter(c => !c.childCount); }

/** the uncompressed PJS2 body for one tower (compress it with raw DEFLATE to get the wire bytes) */
export function packTower(manifest: StrataManifest, binary: Uint8Array): Uint8Array {
  if (binary.length !== manifest.totalBytes) throw Error('Incorrect tower length');
  if (manifest.vertexStrideBytes < 32) throw Error('Unsupported vertex stride');
  const wide = manifest.indexFormat === 'uint32', ib = wide ? 4 : 2;
  const ls = leaves(manifest);
  const V = ls.reduce((n, c) => n + c.vertexCount, 0), I = ls.reduce((n, c) => n + c.indexCount, 0);
  const view = new DataView(binary.buffer, binary.byteOffset, binary.byteLength);
  const out = new Uint8Array(V * LANES * 4 + I * ib);
  const lane = new Uint32Array(V);
  let o = 0;
  for (let l = 0; l < LANES; l++) {
    let k = 0;
    for (const c of ls) for (let v = 0; v < c.vertexCount; v++) lane[k++] = view.getUint32(c.byteOffset + v * manifest.vertexStrideBytes + l * 4, true);
    for (let p = 0; p < 4; p++) {
      let prev = 0;
      for (let i = 0; i < V; i++) { const d = (lane[i] - prev) >>> 0; prev = lane[i]; out[o++] = (d >>> (p * 8)) & 255; }
    }
  }
  const idx = new Uint32Array(I);
  let k = 0;
  for (const c of ls) for (let i = 0; i < c.indexCount; i++) {
    const at = c.byteOffset + c.indexByteOffset + i * ib;
    idx[k++] = wide ? view.getUint32(at, true) : view.getUint16(at, true);
  }
  const mask = wide ? 0xffffffff : 0xffff;
  for (let p = 0; p < ib; p++) {
    let prev = 0;
    for (let i = 0; i < I; i++) { const d = ((idx[i] - prev) & mask) >>> 0; prev = idx[i]; out[o++] = (d >>> (p * 8)) & 255; }
  }
  return out;
}

/** back to the bake's own layout (`manifest.totalBytes` long; parent clusters left zero), ready for decodeTower */
export function unpackTower(manifest: StrataManifest, body: Uint8Array): Uint8Array {
  const wide = manifest.indexFormat === 'uint32', ib = wide ? 4 : 2, stride = manifest.vertexStrideBytes;
  const ls = leaves(manifest);
  const V = ls.reduce((n, c) => n + c.vertexCount, 0), I = ls.reduce((n, c) => n + c.indexCount, 0);
  if (body.length !== V * LANES * 4 + I * ib) throw Error('Incorrect packed tower length');
  for (const c of ls) {
    if (c.byteOffset < 0 || c.byteOffset + c.byteLength > manifest.totalBytes ||
        c.vertexCount * stride > c.byteLength || c.indexByteOffset + c.indexCount * ib > c.byteLength) throw RangeError('Cluster layout');
  }
  const binary = new Uint8Array(manifest.totalBytes);
  const view = new DataView(binary.buffer);
  const lane = new Uint32Array(V);
  let o = 0;
  for (let l = 0; l < LANES; l++) {
    lane.fill(0);
    for (let p = 0; p < 4; p++) for (let i = 0; i < V; i++) lane[i] |= body[o++] << (p * 8);
    let prev = 0, k = 0;
    for (let i = 0; i < V; i++) { prev = (prev + lane[i]) >>> 0; lane[i] = prev; }
    for (const c of ls) for (let v = 0; v < c.vertexCount; v++) view.setUint32(c.byteOffset + v * stride + l * 4, lane[k++], true);
  }
  const idx = new Uint32Array(I);
  for (let p = 0; p < ib; p++) for (let i = 0; i < I; i++) idx[i] |= body[o++] << (p * 8);
  const mask = wide ? 0xffffffff : 0xffff;
  let prev = 0, k = 0;
  for (let i = 0; i < I; i++) { prev = ((prev + idx[i]) & mask) >>> 0; idx[i] = prev; }
  for (const c of ls) for (let i = 0; i < c.indexCount; i++) {
    const at = c.byteOffset + c.indexByteOffset + i * ib;
    if (wide) view.setUint32(at, idx[k++], true); else view.setUint16(at, idx[k++], true);
  }
  return binary;
}

/** raw DEFLATE decompression with the platform's own decoder (browsers, workers, Node 18+) */
export async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') throw Error('DecompressionStream unavailable');
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** wire bytes -> the bake's layout */
export async function unpackWire(manifest: StrataManifest, wire: Uint8Array): Promise<Uint8Array> {
  return unpackTower(manifest, await inflateRaw(wire));
}
