import test from 'node:test';
import assert from 'node:assert/strict';
import { installUniformArena } from '../../../playkit/render/uniformArena';

(globalThis as any).GPUBufferUsage ??= { UNIFORM: 64, COPY_DST: 8 };

/** a stand-in device: buffers are bytes, and each submit records what every bound uniform holds at that moment */
function rig(arena: boolean) {
  const seen: number[][] = [], bound: any[] = [], count = { writes: 0 };
  const queue: any = {
    writeBuffer(b: any, at: number, d: any, from = 0, size?: number) {
      count.writes++;
      const k = ArrayBuffer.isView(d) ? (d as any).BYTES_PER_ELEMENT : 1, src = ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d);
      const s = from * k, n = size === undefined ? src.length - s : size * k;
      assert.equal(at % 4, 0); assert.equal(n % 4, 0);
      b.bytes.set(src.subarray(s, s + n), at);
    },
    submit() { for (const g of bound) for (const e of g.entries) { const r = e.resource; seen.push([...r.buffer.bytes.slice(r.offset ?? 0, (r.offset ?? 0) + (r.size ?? r.buffer.bytes.length))]); } },
  };
  const device: any = { queue, limits: { minUniformBufferOffsetAlignment: 256 }, createBuffer: (d: any) => ({ bytes: new Uint8Array(d.size) }), createBindGroup: (d: any) => { bound.push(d); return d; } };
  const map = new WeakMap(), get = (o: object) => { let d = map.get(o); if (!d) map.set(o, d = {}); return d; };
  // three's own two functions, reduced to uniform buffers
  const bindingUtils: any = {
    createBindGroup(g: any, layout: unknown) {
      return device.createBindGroup({ layout, entries: g.bindings.map((b: any, i: number) => { const d = get(b); d.buffer ??= device.createBuffer({ size: b.byteLength }); return { binding: i, resource: { buffer: d.buffer } }; }) });
    },
    updateBinding(b: any) {
      const a = b.buffer, gpu = get(b).buffer;
      if (!b.updateRanges.length) device.queue.writeBuffer(gpu, 0, a, 0);
      else for (const r of b.updateRanges) device.queue.writeBuffer(gpu, r.start * a.BYTES_PER_ELEMENT, a, r.start, r.count);
    },
  };
  const renderer = { backend: { isWebGPUBackend: true, device, bindingUtils, get } };
  return { device, utils: bindingUtils, seen, count, api: arena ? installUniformArena(renderer)! : null, renderer };
}
const binding = (floats: number) => ({ isUniformBuffer: true, buffer: new Float32Array(floats), updateRanges: [] as { start: number; count: number }[], get byteLength() { return this.buffer.byteLength; } });

test('every submit sees the same bytes as with one write per buffer', () => {
  const run = (arena: boolean, toggle = false) => {
    const r = rig(arena); let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const bs = Array.from({ length: 900 }, (_, i) => binding(i % 97 === 0 ? 8192 : 4 * (1 + Math.floor(rnd() * 200))));
    for (let i = 0; i < bs.length; i += 3) r.utils.createBindGroup({ bindings: bs.slice(i, i + 3) }, null);
    for (let f = 0; f < 6; f++) {
      if (toggle && r.api) { r.api.flush(); r.api.enabled = f % 2 === 0; }
      for (const b of bs) {
        if (rnd() < 0.4) continue;
        b.updateRanges.length = 0;
        if (rnd() < 0.2) { b.updateRanges.push({ start: 0, count: 4 }); for (let i = 0; i < 4; i++) b.buffer[i] = rnd(); } else for (let i = 0; i < b.buffer.length; i++) b.buffer[i] = rnd();
        r.utils.updateBinding(b);
        if (rnd() < 0.003) r.device.queue.submit([]);                   // a nested pass (shadows) submitting in the middle
      }
      r.device.queue.submit([]);
    }
    return r;
  };
  const plain = run(false), one = run(true), mixed = run(true, true);
  assert.equal(one.seen.length, plain.seen.length);
  assert.deepEqual(one.seen, plain.seen);
  assert.deepEqual(mixed.seen, plain.seen);
  // random 40% holes in buffers of up to 3 KB: the real gaps stay apart, the rest merges
  assert.ok(one.count.writes < plain.count.writes / 5, `${one.count.writes} writes, was ${plain.count.writes}`);
});

test('slices never overlap, start on 256 bytes, and big buffers keep their own', () => {
  const r = rig(true), bs = Array.from({ length: 500 }, (_, i) => binding(4 + i * 4)), big = binding(5000), spans: [any, number, number][] = [];
  for (const b of [...bs, big]) {
    const g: any = r.utils.createBindGroup({ bindings: [b] }, null), e = g.entries[0].resource;
    if (b === big) { assert.equal(e.offset, undefined); continue; }
    assert.equal(e.offset % 256, 0); assert.equal(e.size, b.byteLength);
    for (const [buf, a, z] of spans) assert.ok(buf !== e.buffer || e.offset >= z || e.offset + e.size <= a);
    spans.push([e.buffer, e.offset, e.offset + e.size]);
  }
});

test('installs once, and not on WebGL', () => {
  const r = rig(true);
  assert.equal(installUniformArena(r.renderer), r.api);
  assert.equal(installUniformArena({ backend: { isWebGLBackend: true } }), null);
});
