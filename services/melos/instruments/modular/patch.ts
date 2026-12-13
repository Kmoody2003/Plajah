// Chora Modular — the ensemble patch model (docs/chora-modular-spec.md).
//
// An Ensemble is plain JSON: modules placed on a canvas, cables between their ports, and the
// macros its front panel shows. Everything here is pure and immutable (each edit returns a new
// ensemble) so React state, undo and the cloud doc treat it like any other value.
//
// compileEnsemble() flattens it into the blob rust/plajah-modular/src/patch.rs decodes. The same
// blob goes to plajah-audio (instrument) or plajah-fx (effect): one processor, no JS per module.

import { anySpec, EXTERNAL_BASE, kindSpec, type ModuleKindSpec } from './catalog';

export const ENSEMBLE_FORMAT = 'plajah.ensemble';
export const ENSEMBLE_VERSION = 1;
export const BLOB_MAGIC = 7341;
export const BLOB_VERSION = 1;
export const MAX_VOICES = 16;
export const MAX_MODULES = 128;
export const MAX_CABLES = 512;
export const MAX_MACROS = 16;

export type EnsembleMode = 'instrument' | 'fx';
export type VoiceMode = 'auto' | 'poly' | 'mono';
export type MacroCurve = 'lin' | 'exp' | 'step';

export interface ModuleNode {
  id: string;
  kind: number;
  /** Canvas position (px, canvas space). */
  x: number;
  y: number;
  /** Parameter values in catalog order. Missing tail values take the catalog default. */
  params: number[];
  voice?: VoiceMode;
  label?: string;
  /** Engine wrappers (kind ≥ 200): the Pressing device type, e.g. 'amprig'. */
  device?: string;
}

export interface PortRef { module: string; port: number }

export interface Cable {
  id: string;
  from: PortRef;
  to: PortRef;
  /** Scale on the way in: depth, in the input's unit (semitones for pitch and cutoff). */
  amount: number;
}

export interface MacroBinding {
  module: string;
  param: number;
  min: number;
  max: number;
  curve?: MacroCurve;
}

/** A front-panel control. One knob can move any number of parameters, each over its own range. */
export interface Macro {
  label: string;
  value: number;
  bindings: MacroBinding[];
}

export interface Ensemble {
  format: typeof ENSEMBLE_FORMAT;
  version: typeof ENSEMBLE_VERSION;
  id: string;
  name: string;
  mode: EnsembleMode;
  voices: number;
  description?: string;
  author?: string;
  tags?: string[];
  color?: string;
  modules: ModuleNode[];
  cables: Cable[];
  macros: Macro[];
}

let uidCounter = 0;
export const modUid = (prefix = 'm'): string => `${prefix}${Date.now().toString(36)}${(uidCounter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export function newEnsemble(mode: EnsembleMode, name = mode === 'fx' ? 'New FX Ensemble' : 'New Ensemble'): Ensemble {
  const io = mode === 'fx'
    ? [{ id: 'in', kind: 2, x: 40, y: 120, params: [] }, { id: 'out', kind: 0, x: 520, y: 120, params: [] }]
    : [{ id: 'keys', kind: 1, x: 40, y: 120, params: [] }, { id: 'out', kind: 0, x: 520, y: 120, params: [] }];
  const cables: Cable[] = mode === 'fx'
    ? [{ id: 'c-l', from: { module: 'in', port: 0 }, to: { module: 'out', port: 0 }, amount: 1 }, { id: 'c-r', from: { module: 'in', port: 1 }, to: { module: 'out', port: 1 }, amount: 1 }]
    : [];
  return { format: ENSEMBLE_FORMAT, version: ENSEMBLE_VERSION, id: modUid('ens'), name, mode, voices: mode === 'fx' ? 1 : 8, modules: io, cables, macros: [] };
}

// ── reading ──────────────────────────────────────────────────────────────────

export function specOf(m: ModuleNode): ModuleKindSpec | undefined { return anySpec(m.kind); }

/** Full parameter vector: stored values over catalog defaults. */
export function paramsOf(m: ModuleNode): number[] {
  const spec = specOf(m);
  const defs = spec ? spec.params.map((p) => p.default) : [];
  const out = defs.slice();
  m.params.forEach((v, i) => { if (Number.isFinite(v)) out[i] = v; });
  return out;
}

export function moduleById(e: Ensemble, id: string): ModuleNode | undefined { return e.modules.find((m) => m.id === id); }

// ── editing (pure) ───────────────────────────────────────────────────────────

export function addModule(e: Ensemble, kind: number, x: number, y: number, extra: Partial<ModuleNode> = {}): { ensemble: Ensemble; id: string } {
  if (e.modules.length >= MAX_MODULES) throw new Error(`An ensemble holds at most ${MAX_MODULES} modules`);
  if (!anySpec(kind)) throw new Error(`Unknown module kind ${kind}`);
  const id = extra.id ?? modUid();
  return { ensemble: { ...e, modules: [...e.modules, { id, kind, x, y, params: [], ...extra }] }, id };
}

export function removeModule(e: Ensemble, id: string): Ensemble {
  return {
    ...e,
    modules: e.modules.filter((m) => m.id !== id),
    cables: e.cables.filter((c) => c.from.module !== id && c.to.module !== id),
    macros: e.macros.map((mac) => ({ ...mac, bindings: mac.bindings.filter((b) => b.module !== id) })),
  };
}

export function moveModule(e: Ensemble, id: string, x: number, y: number): Ensemble {
  return { ...e, modules: e.modules.map((m) => (m.id === id ? { ...m, x, y } : m)) };
}

export function setParam(e: Ensemble, id: string, index: number, value: number): Ensemble {
  return {
    ...e,
    modules: e.modules.map((m) => {
      if (m.id !== id) return m;
      const params = paramsOf(m);
      params[index] = value;
      return { ...m, params };
    }),
  };
}

/** Patch a cable. Ports are validated; an identical cable is not added twice. */
export function connect(e: Ensemble, from: PortRef, to: PortRef, amount = 1): { ensemble: Ensemble; id: string } {
  const src = moduleById(e, from.module), dst = moduleById(e, to.module);
  if (!src || !dst) throw new Error('Cable to a missing module');
  const ss = specOf(src), ds = specOf(dst);
  if (!ss || from.port < 0 || from.port >= ss.outs.length) throw new Error(`No output ${from.port} on ${ss?.label ?? src.kind}`);
  if (!ds || to.port < 0 || to.port >= ds.ins.length) throw new Error(`No input ${to.port} on ${ds?.label ?? dst.kind}`);
  const same = e.cables.find((c) => c.from.module === from.module && c.from.port === from.port && c.to.module === to.module && c.to.port === to.port);
  if (same) return { ensemble: e, id: same.id };
  if (e.cables.length >= MAX_CABLES) throw new Error(`An ensemble holds at most ${MAX_CABLES} cables`);
  const id = modUid('c');
  return { ensemble: { ...e, cables: [...e.cables, { id, from, to, amount }] }, id };
}

export function disconnect(e: Ensemble, cableId: string): Ensemble {
  return { ...e, cables: e.cables.filter((c) => c.id !== cableId) };
}

export function setCableAmount(e: Ensemble, cableId: string, amount: number): Ensemble {
  return { ...e, cables: e.cables.map((c) => (c.id === cableId ? { ...c, amount } : c)) };
}

export function setMacroValue(e: Ensemble, index: number, value: number): Ensemble {
  return { ...e, macros: e.macros.map((m, i) => (i === index ? { ...m, value: Math.max(0, Math.min(1, value)) } : m)) };
}

/** What a binding writes for a macro value (mirrors patch.rs Binding::value). */
export function bindingValue(b: MacroBinding, v: number): number {
  const t = Math.max(0, Math.min(1, v));
  if (b.curve === 'exp' && b.min > 0 && b.max > 0) return b.min * Math.pow(b.max / b.min, t);
  if (b.curve === 'step') return Math.round(b.min + (b.max - b.min) * t);
  return b.min + (b.max - b.min) * t;
}

// ── checking ─────────────────────────────────────────────────────────────────

export interface Issue { level: 'error' | 'warning'; message: string; module?: string; cable?: string }

export function validateEnsemble(e: Ensemble): Issue[] {
  const issues: Issue[] = [];
  const ids = new Set<string>();
  for (const m of e.modules) {
    if (ids.has(m.id)) issues.push({ level: 'error', message: `Two modules share the id ${m.id}`, module: m.id });
    ids.add(m.id);
    const spec = specOf(m);
    if (!spec) issues.push({ level: 'error', message: m.kind >= EXTERNAL_BASE ? `${m.device ?? 'Engine module'} is not available here` : `Unknown module kind ${m.kind}`, module: m.id });
    else if (m.params.length > spec.params.length) issues.push({ level: 'warning', message: `${spec.label} has extra parameters`, module: m.id });
    if (m.kind === 1 && e.mode === 'fx') issues.push({ level: 'warning', message: 'Note In does nothing in an effect (no keys reach it)', module: m.id });
    if (m.kind === 2 && e.mode === 'instrument') issues.push({ level: 'warning', message: 'Audio In is silent in an instrument', module: m.id });
  }
  for (const c of e.cables) {
    const s = moduleById(e, c.from.module), d = moduleById(e, c.to.module);
    if (!s || !d) { issues.push({ level: 'error', message: 'A cable points at a missing module', cable: c.id }); continue; }
    const ss = specOf(s), ds = specOf(d);
    if (ss && (c.from.port < 0 || c.from.port >= ss.outs.length)) issues.push({ level: 'error', message: `${ss.label} has no output ${c.from.port}`, cable: c.id });
    if (ds && (c.to.port < 0 || c.to.port >= ds.ins.length)) issues.push({ level: 'error', message: `${ds.label} has no input ${c.to.port}`, cable: c.id });
    if (!Number.isFinite(c.amount)) issues.push({ level: 'error', message: 'A cable amount is not a number', cable: c.id });
  }
  for (const mac of e.macros) for (const b of mac.bindings) {
    const m = moduleById(e, b.module);
    if (!m) issues.push({ level: 'error', message: `Macro "${mac.label}" is bound to a missing module` });
    else if (b.param >= paramsOf(m).length) issues.push({ level: 'error', message: `Macro "${mac.label}" is bound to a missing parameter`, module: m.id });
  }
  if (!e.modules.some((m) => m.kind === 0)) issues.push({ level: 'error', message: 'Nothing reaches an Out module, so the ensemble is silent' });
  if (e.mode === 'instrument' && !e.modules.some((m) => m.kind === 1) && !e.modules.some((m) => m.kind === 13)) {
    issues.push({ level: 'warning', message: 'No Note In: the keys will not play anything' });
  }
  if (e.macros.length > MAX_MACROS) issues.push({ level: 'error', message: `At most ${MAX_MACROS} macros` });
  if (e.modules.length > MAX_MODULES) issues.push({ level: 'error', message: `At most ${MAX_MODULES} modules` });
  if (e.cables.length > MAX_CABLES) issues.push({ level: 'error', message: `At most ${MAX_CABLES} cables` });
  return issues;
}

export interface Analysis {
  /** Modules with one copy per voice. */
  poly: Set<string>;
  /** Cables that close a loop: they carry one control quantum (32 samples) of delay. */
  feedback: Set<string>;
  /** Processing order (module ids). */
  order: string[];
}

/** The same voicing and ordering rules as rust/plajah-modular/src/graph.rs, for the canvas. */
export function analyzeEnsemble(e: Ensemble): Analysis {
  const n = e.modules.length;
  const index = new Map(e.modules.map((m, i) => [m.id, i]));
  const cables = e.cables.filter((c) => index.has(c.from.module) && index.has(c.to.module));
  const src = cables.map((c) => index.get(c.from.module)!);
  const dst = cables.map((c) => index.get(c.to.module)!);
  const voicing = e.modules.map((m) => specOf(m)?.voicing ?? 'mono');
  const mode = e.modules.map((m) => m.voice ?? 'auto');

  const poly = new Array<boolean>(n).fill(false);
  if (e.mode === 'instrument') {
    for (let i = 0; i < n; i++) poly[i] = voicing[i] === 'source' || (voicing[i] === 'auto' && mode[i] === 'poly');
    for (let changed = true; changed;) {
      changed = false;
      for (let k = 0; k < cables.length; k++) {
        const d = dst[k];
        if (poly[src[k]] && !poly[d] && voicing[d] === 'auto' && mode[d] === 'auto') { poly[d] = true; changed = true; }
      }
    }
  }

  const adj: number[][] = Array.from({ length: n }, () => []);
  const fed = new Array<boolean>(n).fill(false);
  cables.forEach((_, k) => { adj[src[k]].push(k); fed[dst[k]] = true; });
  const color = new Array<number>(n).fill(0);
  const back = new Array<boolean>(cables.length).fill(false);
  const post: number[] = [];
  const starts = [...Array.from({ length: n }, (_, i) => i).filter((i) => !fed[i]), ...Array.from({ length: n }, (_, i) => i).filter((i) => fed[i])];
  for (const s of starts) {
    if (color[s]) continue;
    const stack: Array<[number, number]> = [[s, 0]];
    color[s] = 1;
    while (stack.length) {
      const top = stack[stack.length - 1];
      const [u, k] = top;
      if (k < adj[u].length) {
        const ci = adj[u][k];
        top[1]++;
        const v = dst[ci];
        if (color[v] === 0) { color[v] = 1; stack.push([v, 0]); } else if (color[v] === 1) back[ci] = true;
      } else {
        color[u] = 2;
        post.push(u);
        stack.pop();
      }
    }
  }
  post.reverse();
  return {
    poly: new Set(e.modules.filter((_, i) => poly[i]).map((m) => m.id)),
    feedback: new Set(cables.filter((_, k) => back[k]).map((c) => c.id)),
    order: post.map((i) => e.modules[i].id),
  };
}

// ── compiling ────────────────────────────────────────────────────────────────

/**
 * The blob rust/plajah-modular/src/patch.rs decodes. Throws on errors validateEnsemble reports,
 * so a broken patch never reaches the audio thread (the engine would keep the previous one).
 */
export function compileEnsemble(e: Ensemble): Float32Array {
  const errors = validateEnsemble(e).filter((i) => i.level === 'error' && !i.message.startsWith('Nothing reaches'));
  if (errors.length) throw new Error(`Ensemble "${e.name}": ${errors.map((x) => x.message).join('; ')}`);
  const index = new Map(e.modules.map((m, i) => [m.id, i]));
  const bindings = e.macros.slice(0, MAX_MACROS).flatMap((mac, mi) => mac.bindings.map((b) => ({ mi, b })));
  const out: number[] = [
    BLOB_MAGIC, BLOB_VERSION, e.mode === 'fx' ? 1 : 0, Math.max(1, Math.min(MAX_VOICES, Math.round(e.voices))),
    e.modules.length, e.cables.length, bindings.length, Math.min(MAX_MACROS, e.macros.length),
  ];
  for (const m of e.modules) {
    const params = paramsOf(m);
    out.push(m.kind, m.voice === 'poly' ? 1 : m.voice === 'mono' ? 2 : 0, params.length, ...params);
  }
  for (const c of e.cables) out.push(index.get(c.from.module)!, c.from.port, index.get(c.to.module)!, c.to.port, c.amount);
  for (const { mi, b } of bindings) out.push(mi, index.get(b.module)!, b.param, b.min, b.max, b.curve === 'exp' ? 1 : b.curve === 'step' ? 2 : 0);
  for (const mac of e.macros.slice(0, MAX_MACROS)) out.push(Math.max(0, Math.min(1, mac.value)));
  return Float32Array.from(out);
}

/** A parameter write the engine can take live (no recompile): [moduleIndex, paramIndex, value]. */
export function paramAddress(e: Ensemble, moduleId: string, param: number): [number, number] | null {
  const i = e.modules.findIndex((m) => m.id === moduleId);
  return i < 0 ? null : [i, param];
}

/** True when b differs from a only in parameter values / macro values / positions — the live
 *  edits that do not need a recompile. */
export function sameTopology(a: Ensemble, b: Ensemble): boolean {
  if (a.mode !== b.mode || a.voices !== b.voices || a.modules.length !== b.modules.length || a.cables.length !== b.cables.length || a.macros.length !== b.macros.length) return false;
  for (let i = 0; i < a.modules.length; i++) {
    const x = a.modules[i], y = b.modules[i];
    if (x.id !== y.id || x.kind !== y.kind || (x.voice ?? 'auto') !== (y.voice ?? 'auto')) return false;
  }
  for (let i = 0; i < a.cables.length; i++) {
    const x = a.cables[i], y = b.cables[i];
    if (x.from.module !== y.from.module || x.from.port !== y.from.port || x.to.module !== y.to.module || x.to.port !== y.to.port || x.amount !== y.amount) return false;
  }
  return JSON.stringify(a.macros.map((m) => m.bindings)) === JSON.stringify(b.macros.map((m) => m.bindings));
}

// ── saving and sharing ───────────────────────────────────────────────────────

export function serializeEnsemble(e: Ensemble): Record<string, unknown> {
  return JSON.parse(JSON.stringify(e)) as Record<string, unknown>;
}

/** Parse a stored or shared ensemble. Throws with a readable message on anything malformed. */
export function parseEnsemble(raw: unknown): Ensemble {
  const o = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Partial<Ensemble> | null;
  if (!o || typeof o !== 'object') throw new Error('Not an ensemble');
  if (o.format !== ENSEMBLE_FORMAT) throw new Error('Not a Plajah ensemble');
  if (typeof o.version !== 'number' || o.version > ENSEMBLE_VERSION) throw new Error(`Ensemble version ${String(o.version)} is newer than this app`);
  if (o.mode !== 'instrument' && o.mode !== 'fx') throw new Error('Ensemble mode must be instrument or fx');
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
  const modules: ModuleNode[] = (Array.isArray(o.modules) ? o.modules : []).map((m) => ({
    id: str(m?.id, modUid()),
    kind: num(m?.kind, -1),
    x: num(m?.x, 0),
    y: num(m?.y, 0),
    params: Array.isArray(m?.params) ? m.params.map((v) => num(v, NaN)) : [],
    ...(m?.voice === 'poly' || m?.voice === 'mono' ? { voice: m.voice } : {}),
    ...(typeof m?.label === 'string' ? { label: m.label } : {}),
    ...(typeof m?.device === 'string' ? { device: m.device } : {}),
  }));
  const cables: Cable[] = (Array.isArray(o.cables) ? o.cables : []).map((c) => ({
    id: str(c?.id, modUid('c')),
    from: { module: str(c?.from?.module, ''), port: num(c?.from?.port, -1) },
    to: { module: str(c?.to?.module, ''), port: num(c?.to?.port, -1) },
    amount: num(c?.amount, 1),
  }));
  const macros: Macro[] = (Array.isArray(o.macros) ? o.macros : []).slice(0, MAX_MACROS).map((m, i) => ({
    label: str(m?.label, `Macro ${i + 1}`),
    value: Math.max(0, Math.min(1, num(m?.value, 0.5))),
    bindings: (Array.isArray(m?.bindings) ? m.bindings : []).map((b) => ({
      module: str(b?.module, ''), param: num(b?.param, 0), min: num(b?.min, 0), max: num(b?.max, 1),
      ...(b?.curve === 'exp' || b?.curve === 'step' ? { curve: b.curve } : {}),
    })),
  }));
  const e: Ensemble = {
    format: ENSEMBLE_FORMAT, version: ENSEMBLE_VERSION,
    id: str(o.id, modUid('ens')), name: str(o.name, 'Ensemble'), mode: o.mode,
    voices: Math.max(1, Math.min(MAX_VOICES, Math.round(num(o.voices, 8)))),
    modules, cables, macros,
  };
  if (typeof o.description === 'string') e.description = o.description;
  if (typeof o.author === 'string') e.author = o.author;
  if (Array.isArray(o.tags)) e.tags = o.tags.filter((t): t is string => typeof t === 'string');
  if (typeof o.color === 'string') e.color = o.color;
  return e;
}

const SHARE_PREFIX = 'PJE1.';

/** A paste-able string for chat, posts and the preset hub. */
export function ensembleShareCode(e: Ensemble): string {
  const json = JSON.stringify(serializeEnsemble(e));
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return SHARE_PREFIX + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function parseShareCode(code: string): Ensemble {
  const s = code.trim();
  if (!s.startsWith(SHARE_PREFIX)) throw new Error('Not an ensemble share code');
  const b64 = s.slice(SHARE_PREFIX.length).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  const e = parseEnsemble(new TextDecoder().decode(bytes));
  return { ...e, id: modUid('ens') };
}

/** Engine kinds this ensemble needs that the current host has not registered. */
export function missingEngines(e: Ensemble): string[] {
  return e.modules.filter((m) => m.kind >= EXTERNAL_BASE && !anySpec(m.kind)).map((m) => m.device ?? `kind ${m.kind}`);
}

export { kindSpec };
