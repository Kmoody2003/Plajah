// playkit/render/uniformArena.ts
//
// One upload for thousands of per-object uniform buffers (three r184, WebGPU backend).
//
// three gives every object's uniform group its own GPUBuffer and updates each with its own queue.writeBuffer. Every call crosses to the browser's GPU
// process. Apex measured on 2026-12-22 (Ironport, high tier demoted to low, camera moving): 6,700 writeBuffer calls a frame for 1,950 draws.
//
// Here small uniform buffers are slices of shared pages. An update writes to the page's CPU copy; what changed goes up in a few large writes just
// before the next queue.submit. A writeBuffer always takes effect before the submits that follow it, and several to the same place leave the last
// value, so each submit sees exactly the bytes it saw before.
type AnyObj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const ON = '__playkitUniformArena';
/** WebGPU's default minUniformBufferOffsetAlignment: the finest a slice may start */
const BLOCK = 256;
const PAGE_BYTES = 1 << 20, PAGE_BLOCKS = PAGE_BYTES / BLOCK;
/** larger buffers (bone palettes, big arrays) keep their own GPUBuffer */
const MAX_SLICE = 16384;
/** dirty runs this many blocks apart or less go up as one write; the bytes between are current in the CPU copy */
const MERGE_GAP = 16;

interface Page { gpu: GPUBuffer; bytes: Uint8Array; f32: Float32Array; dirty: Uint8Array; lo: number; hi: number }
/** stands in for the GPUBuffer in three's binding data; swapped for {buffer, offset, size} when a bind group is made */
class Slice { constructor(readonly page: Page, readonly offset: number, readonly size: number) {} }

export interface UniformArena {
  /** false: each update goes up on its own again (the A/B; slices stay where they are) */
  enabled: boolean;
  /** upload what is waiting now (submit does it by itself) */
  flush(): void;
  stats(): { pages: number; slices: number; updates: number; writes: number; bytes: number };
}

/** patch the renderer once, after init(); null on the WebGL backend or a three without the hooks */
export function installUniformArena(rendererIn: object): UniformArena | null {
  const renderer = rendererIn as AnyObj;
  if (renderer[ON]) return renderer[ON];
  const backend = renderer.backend as AnyObj | undefined, utils = backend?.bindingUtils as AnyObj | undefined, device = backend?.device as GPUDevice | undefined;
  if (!backend?.isWebGPUBackend || !device || typeof utils?.createBindGroup !== 'function' || typeof utils.updateBinding !== 'function') return null;
  if ((device.limits?.minUniformBufferOffsetAlignment ?? BLOCK) > BLOCK) return null;

  const queue = device.queue, writeBuffer = queue.writeBuffer.bind(queue), submit = queue.submit.bind(queue);
  const createBindGroupGpu = device.createBindGroup.bind(device);
  const createBindGroup = utils.createBindGroup as (g: AnyObj, layout: unknown) => GPUBindGroup, updateBinding = utils.updateBinding as (b: AnyObj) => void;
  const pages: Page[] = [], dirtyPages: Page[] = [], free = new Map<number, { page: Page; offset: number }[]>();
  let bump = PAGE_BLOCKS;
  const st = { slices: 0, updates: 0, writes: 0, bytes: 0 };

  // three never frees a uniform buffer itself: it drops the binding and lets the GPUBuffer be collected. A slice goes back the same way.
  const returned = new FinalizationRegistry<{ page: Page; offset: number; blocks: number }>((s) => {
    let l = free.get(s.blocks);
    if (!l) free.set(s.blocks, l = []);
    l.push(s); st.slices--;
  });

  const mark = (p: Page, from: number, to: number): void => {
    const a = Math.floor(from / BLOCK), b = Math.ceil(to / BLOCK);
    if (p.lo > p.hi) dirtyPages.push(p);
    for (let i = a; i < b; i++) p.dirty[i] = 1;
    if (a < p.lo) p.lo = a;
    if (b - 1 > p.hi) p.hi = b - 1;
  };

  const allocate = (size: number): Slice => {
    const blocks = Math.ceil(size / BLOCK), used = free.get(blocks)?.pop();
    let page: Page, offset: number;
    if (used) {
      ({ page, offset } = used);
      page.bytes.fill(0, offset, offset + blocks * BLOCK);              // a new GPUBuffer starts zeroed
      mark(page, offset, offset + blocks * BLOCK);
    } else {
      if (bump + blocks > PAGE_BLOCKS) {
        const bytes = new Uint8Array(PAGE_BYTES);
        pages.push({ gpu: device.createBuffer({ label: 'playkit-uniform-page', size: PAGE_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
          bytes, f32: new Float32Array(bytes.buffer), dirty: new Uint8Array(PAGE_BLOCKS), lo: PAGE_BLOCKS, hi: -1 });
        bump = 0;
      }
      page = pages[pages.length - 1]; offset = bump * BLOCK; bump += blocks;
    }
    const s = new Slice(page, offset, size);
    returned.register(s, { page, offset, blocks });
    st.slices++;
    return s;
  };

  const flush = (): void => {
    for (const p of dirtyPages) {
      for (let i = p.lo; i <= p.hi;) {
        if (!p.dirty[i]) { i++; continue; }
        let end = i;                                                    // last dirty block of this run
        for (let j = i; j <= p.hi && j - end <= MERGE_GAP; j++) if (p.dirty[j]) end = j;
        const at = i * BLOCK, size = (end + 1 - i) * BLOCK;
        writeBuffer(p.gpu, at, p.bytes as Uint8Array<ArrayBuffer>, at, size);
        st.writes++; st.bytes += size;
        i = end + 1;
      }
      p.dirty.fill(0, p.lo, p.hi + 1);
      p.lo = PAGE_BLOCKS; p.hi = -1;
    }
    dirtyPages.length = 0;
  };

  const api: UniformArena = { enabled: true, flush, stats: () => ({ pages: pages.length, ...st }) };

  utils.createBindGroup = function (this: AnyObj, group: AnyObj, layout: unknown): GPUBindGroup {
    for (const b of group.bindings as AnyObj[]) {
      if (!b.isUniformBuffer) continue;
      const data = backend.get(b) as AnyObj;
      if (data.buffer === undefined && b.byteLength <= MAX_SLICE) data.buffer = allocate(b.byteLength);
    }
    return createBindGroup.call(this, group, layout);
  };

  device.createBindGroup = (d: GPUBindGroupDescriptor): GPUBindGroup => {
    for (const e of d.entries as GPUBindGroupEntry[]) {
      const s = (e.resource as unknown as AnyObj).buffer as unknown;
      if (s instanceof Slice) e.resource = { buffer: s.page.gpu, offset: s.offset, size: s.size };
    }
    return createBindGroupGpu(d);
  };

  utils.updateBinding = function (this: AnyObj, binding: AnyObj): void {
    const s = (backend.get(binding) as AnyObj).buffer as unknown;
    if (!(s instanceof Slice)) { updateBinding.call(this, binding); return; }
    const p = s.page, a = binding.buffer as ArrayBufferView | ArrayBuffer, view = ArrayBuffer.isView(a), ranges = binding.updateRanges as { start: number; count: number }[];
    st.updates++;
    const put = (from: number, size: number): void => {
      // the common case, a whole Float32Array group, avoids making a view
      if (size === a.byteLength && a instanceof Float32Array) p.f32.set(a, s.offset >> 2);
      else p.bytes.set(new Uint8Array(view ? a.buffer as ArrayBuffer : a as ArrayBuffer, (view ? a.byteOffset : 0) + from, size), s.offset + from);
      if (api.enabled) mark(p, s.offset + from, s.offset + from + size);
      else { const n = (size + 3) & ~3; writeBuffer(p.gpu, s.offset + from, p.bytes as Uint8Array<ArrayBuffer>, s.offset + from, n); st.writes++; st.bytes += n; }
    };
    if (ranges.length === 0) put(0, a.byteLength);
    else { const k = view ? (a as Float32Array).BYTES_PER_ELEMENT : 1; for (const r of ranges) put(r.start * k, r.count * k); }
  };

  queue.submit = (buffers: Iterable<GPUCommandBuffer>): undefined => { if (dirtyPages.length) flush(); submit(buffers); };

  renderer[ON] = api;
  return api;
}
