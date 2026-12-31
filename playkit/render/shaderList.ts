// playkit/render/shaderList.ts
// A game's shaders, known before it runs.
//
// The graphics driver needs 0.4-4 s for one of our detailed shaders, and is only asked once the thing is about to be drawn: until it answers, the road is a hole. But a game asks for
// nearly the same shaders every time, letter for letter (158 of 165 in two Apex runs, 2026-12-28). So a test run writes down every pipeline the card was asked for (ShaderList.record),
// scripts/games/recordShaders.ts packs that into a small file, and the next start hands the whole list to the driver while the game is still loading. When the game asks for one of
// them it is given the finished pipeline. three.js and the Plajah renderer both go through the device, so both are served, and neither knows.
//
// What this does not do: three still writes the text of a shader on the page's thread before it asks (backgroundCompile.ts paces that). And a list can only be right or useless, never
// wrong: a pipeline is handed over only when the text, the layouts and every setting are the same. A list from another version or another card finds no takers and is given up early.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = Record<string, any>;

/** the file: texts are stored line by line, since shaders of one game share most of their lines */
export interface ShaderListFile {
  v: 1; game: string; profile: string;
  lines: string[];
  /** each text as indexes into `lines` */
  texts: number[][];
  /** bind group layouts, as the descriptors' entries */
  layouts: unknown[];
  /** in the order the game first asked; `at`: seconds after the page opened, `where`: what the test run was doing */
  pipelines: { v: number; f: number; l: number[]; s: Any; where: string; at: number }[];
}
export interface ShaderListStats { listed: number; made: number; failed: number; /** asked for by the game */ asked: number; /** handed over finished */ ready: number; /** the driver was still at it: the game waits for that one */ joined: number; missed: number; givenUp: boolean; /** ms from opening the list to its last pipeline */ tookMs: number }

interface Entry { key: string; desc: Any; job: Promise<GPURenderPipeline> | null; done: GPURenderPipeline | null; taken: boolean }

const stable = (x: unknown): unknown => Array.isArray(x) ? x.map(stable) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().filter((k) => (x as Any)[k] !== undefined).map((k) => [k, stable((x as Any)[k])])) : x;
/** everything about a pipeline but its name, its modules and its layout */
export function pipelineState(d: Any): Any {
  const { label: _l, layout: _y, vertex, fragment, ...rest } = d, { module: _v, ...v } = vertex, { module: _f, ...f } = fragment ?? {};
  return stable({ ...rest, vertex: v, ...(fragment ? { fragment: f } : {}) }) as Any;
}

/** three names a shader's buffers by a number it counts through the whole program (NodeBuffer_3027): one more material anywhere, and every later shader reads differently though nothing in it
 *  changed. The names mean nothing outside the shader, so here they are counted within it */
export function plainNames(code: string): string {
  const seen = new Map<string, string>();
  return code.replace(/\bNodeBuffer_(\d+)/g, (_a, n: string) => { let k = seen.get(n); if (!k) seen.set(n, k = 'NodeBuffer_n' + seen.size); return k; });
}

/** WGSL texts to numbers and back, for the file */
export function packShaderList(game: string, profile: string, asked: { v: string; f: string | null; l: string[]; s: Any; where: string; at: number }[]): ShaderListFile {
  const lines = new Map<string, number>(), texts = new Map<string, number>(), layouts = new Map<string, number>(), seen = new Set<string>(), out: number[][] = [], pipelines: ShaderListFile['pipelines'] = [];
  const id = <T>(m: Map<T, number>, k: T, fresh?: () => void): number => { let n = m.get(k); if (n === undefined) { m.set(k, n = m.size); fresh?.(); } return n; };
  const text = (t: string | null): number => t === null ? -1 : id(texts, t, () => out.push(t.split('\n').map((l) => id(lines, l))));
  for (const a of asked) {
    const p = { v: text(a.v), f: text(a.f), l: a.l.map((l) => id(layouts, l)), s: a.s, where: a.where, at: a.at }, k = JSON.stringify([p.v, p.f, p.l, p.s]);
    if (!seen.has(k)) { seen.add(k); pipelines.push(p); }
  }
  return { v: 1, game, profile, lines: [...lines.keys()], texts: out, layouts: [...layouts.keys()].map((l) => JSON.parse(l) as unknown), pipelines };
}

/** the file as it came from the server: gzip, unless the server or the browser unpacked it already */
export async function readShaderList(bytes: ArrayBuffer): Promise<ShaderListFile | null> {
  const b = new Uint8Array(bytes); if (b.length < 2) return null;
  const text = b[0] === 0x1f && b[1] === 0x8b ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text() : new TextDecoder().decode(b);
  if (text[0] !== '{') return null;                                              // (a server's own "not found" page)
  const f = JSON.parse(text) as ShaderListFile; return f.v === 1 && Array.isArray(f.pipelines) ? f : null;
}

export class ShaderList {
  /** how many the driver is given at a time: 3-4 concurrent compiles drains primary pipelines during boot (>91% ready) while leaving 75%+ of cores free for JS */
  atOnce = Math.max(3, Math.min(4, (globalThis.navigator?.hardwareConcurrency ?? 4) >> 2));
  /** kept while a test run records */
  readonly asked: Parameters<typeof packShaderList>[2] = [];
  /** what the test run is doing now */
  where = 'boot';
  private readonly st: ShaderListStats = { listed: 0, made: 0, failed: 0, asked: 0, ready: 0, joined: 0, missed: 0, givenUp: false, tookMs: 0 };
  private readonly entries = new Map<string, Entry>(); private queue: Entry[] = []; private busy = 0; private from = 0; private opened: { asked: number; hits: number } | null = null;
  private readonly textOf = new WeakMap<object, number>(); private readonly textIds = new Map<string, number>(); private readonly modules = new Map<number, GPUShaderModule>();
  private readonly layoutOf = new WeakMap<object, number>(); private readonly layoutIds = new Map<string, number>(); private readonly setOf = new WeakMap<object, number[]>();
  private readonly texts: string[] = []; private readonly layoutTexts: string[] = [];
  private readonly own: { module: (d: Any) => GPUShaderModule; layout: (d: Any) => GPUBindGroupLayout; set: (d: Any) => GPUPipelineLayout; now: (d: Any) => GPURenderPipeline; later: (d: Any) => Promise<GPURenderPipeline> };

  /** `record`: keep what is asked for (a test run) */
  constructor(private readonly device: GPUDevice, readonly recording = false) {
    const d = device as unknown as Any, bind = (n: string): any => (d[n] as (...a: unknown[]) => unknown).bind(device);
    this.own = { module: bind('createShaderModule'), layout: bind('createBindGroupLayout'), set: bind('createPipelineLayout'), now: bind('createRenderPipeline'), later: bind('createRenderPipelineAsync') };
    d.createShaderModule = (desc: Any) => this.module(desc);
    d.createBindGroupLayout = (desc: Any) => { const l = this.own.layout(desc); this.layoutOf.set(l, this.layoutId(JSON.stringify(stable([...desc.entries])))); return l; };
    d.createPipelineLayout = (desc: Any) => { const s = this.own.set(desc), ids = [...desc.bindGroupLayouts].map((l: object) => (l ? this.layoutOf.get(l) ?? -1 : -1)); if (!ids.includes(-1)) this.setOf.set(s, ids); return s; };
    d.createRenderPipeline = (desc: Any) => { const e = this.look(desc); if (e?.done) { this.st.ready++; return e.done; } if (e) this.st.missed++; return this.own.now(desc); };
    d.createRenderPipelineAsync = (desc: Any) => {
      const e = this.look(desc); if (!e) return this.own.later(desc);
      if (e.done) { this.st.ready++; return Promise.resolve(e.done); }
      if (e.job) { this.st.joined++; return e.job.catch(() => this.own.later(desc)); }
      this.st.missed++; return this.own.later(desc);                              // in the list but not begun: the game asks for it now, so now it is
    };
  }

  private textId(t: string): number { let n = this.textIds.get(t); if (n === undefined) { this.textIds.set(t, n = this.texts.length); this.texts.push(t); } return n; }
  private layoutId(t: string): number { let n = this.layoutIds.get(t); if (n === undefined) { this.layoutIds.set(t, n = this.layoutTexts.length); this.layoutTexts.push(t); } return n; }
  /** one module per text: the browser reads a shader once, whoever brings it */
  private module(desc: Any): GPUShaderModule {
    if (typeof desc.code !== 'string' || desc.compilationHints) return this.own.module(desc);
    const code = plainNames(desc.code as string), id = this.textId(code); let m = this.modules.get(id);
    if (!m) { m = this.own.module({ ...desc, code }); this.modules.set(id, m); this.textOf.set(m, id); }
    return m;
  }
  private look(d: Any): Entry | null {
    const v = this.textOf.get(d.vertex?.module), f = d.fragment ? this.textOf.get(d.fragment.module) : -1, l = d.layout && typeof d.layout === 'object' ? this.setOf.get(d.layout) : undefined;
    if (v === undefined || f === undefined || !l) return null;                     // ('auto' layouts belong to their one pipeline)
    this.st.asked++;
    const s = pipelineState(d);
    if (this.recording) this.asked.push({ v: this.texts[v], f: f < 0 ? null : this.texts[f], l: l.map((i) => this.layoutTexts[i]), s, where: this.where, at: Math.round(performance.now() / 100) / 10 });
    const e = this.entries.get(JSON.stringify([v, f, l, s])) ?? null;
    if (!e) this.st.missed++; else { e.taken = true; if (!e.job) this.queue = this.queue.filter((q) => q !== e); }
    if (this.opened) { this.opened.asked++; if (e) this.opened.hits++; if (this.opened.asked === 24 && this.opened.hits < 6 && this.queue.length) { this.queue = []; this.st.givenUp = true; } }
    return e;
  }

  /** Begin making everything on the list, in the order the test run needed it */
  open(file: ShaderListFile): void {
    this.from = performance.now(); this.opened = { asked: 0, hits: 0 }; this.st.listed = file.pipelines.length;
    const texts = file.texts.map((t) => t.map((i) => file.lines[i]).join('\n')), layouts = file.layouts.map((entries) => { const k = JSON.stringify(stable(entries)); return { id: this.layoutId(k), entries, gpu: null as GPUBindGroupLayout | null }; });
    for (const p of file.pipelines) {
      const v = this.textId(texts[p.v]), f = p.f < 0 ? -1 : this.textId(texts[p.f]), l = p.l.map((i) => layouts[i].id), s = stable(p.s) as Any, key = JSON.stringify([v, f, l, s]);
      if (this.entries.has(key)) continue;
      const make = (): Any => ({ ...s, label: 'listed', layout: this.own.set({ bindGroupLayouts: p.l.map((i) => (layouts[i].gpu ??= this.own.layout({ entries: layouts[i].entries }))) }),
        vertex: { ...s.vertex, module: this.module({ code: this.texts[v], label: 'listed' }) }, ...(f < 0 ? {} : { fragment: { ...s.fragment, module: this.module({ code: this.texts[f], label: 'listed' }) } }) });
      const e: Entry = { key, desc: { make }, job: null, done: null, taken: false }; this.entries.set(key, e); this.queue.push(e);
    }
    this.next();
  }
  private next(): void {
    while (this.busy < this.atOnce && this.queue.length) {
      const e = this.queue.shift()!; this.busy++;
      this.device.pushErrorScope('validation');                                    // a list from another card must not fill the console
      try { e.job = this.own.later((e.desc.make as () => Any)()); } catch (x) { e.job = Promise.reject(x); }
      void this.device.popErrorScope().catch(() => null);
      e.desc = {};
      e.job.then((p) => { e.done = p; this.st.made++; }, () => { this.st.failed++; this.entries.delete(e.key); }).finally(() => { this.busy--; this.st.tookMs = Math.round(performance.now() - this.from); this.next(); });
    }
  }
  stats(): ShaderListStats { return { ...this.st }; }
  /** nothing left to make */
  get done(): boolean { return !this.queue.length && !this.busy; }
}
