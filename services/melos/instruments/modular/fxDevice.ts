// Chora Modular as an FX device: the "Modular" entry in the device browser, usable as a track
// insert, on a send return or on the master like any Pressing device (docs/chora-modular-spec.md).
//
// It runs as Pressing kind 60 (rust/plajah-fx/src/modular.rs). The ensemble blob goes across the
// IR upload path; knob moves on the canvas that keep the wiring go across as single parameter
// writes (index PARAM_BASE + module·64 + param), so a reverb tail survives a tweak.
//
// Which ensemble plays: the instance's `data.ensemble` when the user has built or edited one,
// otherwise the starter picked by the Ensemble knob.

import type { FxDescriptor, FxNode, FxParamSpec } from '../../beats/fx/devices';
import { RustFxNode, getPressingEngine } from '../../beats/fx/rustFx';
import { EXTERNAL_BASE, registerExternal, type ExternalSpec } from './catalog';
import { FX_ENSEMBLES, FX_MACROS as MODULAR_MACROS } from './ensembles';
import { compileEnsemble, parseEnsemble, sameTopology, paramsOf, type Ensemble } from './patch';

export const MODULAR_FX_KIND = 60;
export const MODULAR_PARAM_BASE = 16;
export const MODULAR_MAX_PARAMS = 64;
export { MODULAR_MACROS };

const pct = (v: number) => `${Math.round(v * 100)}%`;

export const MODULAR_FX_PARAMS: FxParamSpec[] = [
  { key: 'ensemble', label: 'Ensemble', min: 0, max: FX_ENSEMBLES.length - 1, default: 0, step: 1, format: (v) => FX_ENSEMBLES[Math.round(v)]?.name ?? 'Custom' },
  { key: 'mix', label: 'Mix', min: 0, max: 1, default: 1, format: pct },
  { key: 'output', label: 'Output', min: -24, max: 12, default: 0, unit: 'dB' },
  ...Array.from({ length: MODULAR_MACROS }, (_, i): FxParamSpec => ({ key: `m${i + 1}`, label: `Macro ${i + 1}`, min: 0, max: 1, default: 0.5, format: pct })),
];

/** The ensemble an FX instance plays. */
export function fxEnsembleFor(params: Record<string, number>, data?: unknown): Ensemble {
  const custom = (data as { ensemble?: unknown } | undefined)?.ensemble;
  if (custom) {
    try { return parseEnsemble(custom); } catch { /* fall back to the starter */ }
  }
  return FX_ENSEMBLES[Math.max(0, Math.min(FX_ENSEMBLES.length - 1, Math.round(params.ensemble ?? 0)))];
}


class PassThrough implements FxNode {
  readonly input: GainNode;
  readonly output: GainNode;
  constructor(ctx: BaseAudioContext) {
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.input.connect(this.output);
  }
  setParams(): void { /* nothing */ }
  dispose(): void { try { this.input.disconnect(); } catch { /* */ } }
}

/** The live device. `setData` is how FxChainHost hands over an edited ensemble. */
export class ModularFxNode implements FxNode {
  private readonly rust: RustFxNode | null;
  private readonly inner: FxNode;
  private params: Record<string, number> = {};
  private data: unknown;
  private running: Ensemble | null = null;
  private runningKey = '';

  constructor(ctx: BaseAudioContext, desc: FxDescriptor) {
    const canRust = getPressingEngine() === 'rust' && typeof AudioWorkletNode !== 'undefined' && !!ctx.audioWorklet;
    this.rust = canRust ? new RustFxNode(ctx, desc, MODULAR_FX_KIND, () => new PassThrough(ctx)) : null;
    this.inner = this.rust ?? new PassThrough(ctx);
  }

  get input(): AudioNode { return this.inner.input; }
  get output(): AudioNode { return this.inner.output; }
  get pre(): AnalyserNode | undefined { return this.inner.pre; }
  get post(): AnalyserNode | undefined { return this.inner.post; }

  setParams(p: Record<string, number>): void {
    this.params = { ...p };
    this.inner.setParams(p);
    this.sync();
  }

  setData(data: unknown): void {
    this.data = data;
    this.sync();
  }

  private sync(): void {
    if (!this.rust) return;
    const e = fxEnsembleFor(this.params, this.data);
    const key = this.data ? `custom:${e.id}` : `starter:${e.id}`;
    const prev = this.running;
    if (prev && key === this.runningKey && sameTopology(prev, e)) {
      // Same wiring: send only the parameters that moved.
      e.modules.forEach((m, i) => {
        const a = paramsOf(prev.modules[i]), b = paramsOf(m);
        b.forEach((v, j) => { if (v !== a[j]) this.rust!.setRawParam(MODULAR_PARAM_BASE + i * MODULAR_MAX_PARAMS + j, v); });
      });
      this.running = e;
      return;
    }
    let blob: Float32Array;
    try { blob = compileEnsemble(e); } catch (err) { console.warn('[modular fx]', err); return; }
    this.rust.upload([blob]);
    this.running = e;
    this.runningKey = key;
  }

  gr(): number { return 0; }
  setTempo(bpm: number): void { this.inner.setTempo?.(bpm); }
  ready(): Promise<void> { return this.inner.ready?.() ?? Promise.resolve(); }
  dispose(): void { this.inner.dispose(); }
}

export const MODULAR_FX: FxDescriptor = {
  type: 'modular',
  label: 'Modular',
  category: 'modular',
  blurb: 'Build your own effect from modules — filters, delays, reverbs, dynamics, LFOs, followers and whole Pressing devices — patched with cables. Five starters; open the canvas to rewire.',
  color: '#14B8A6',
  params: MODULAR_FX_PARAMS,
  create(ctx: BaseAudioContext): FxNode { return new ModularFxNode(ctx, MODULAR_FX); },
};

/** Every Pressing device becomes an ensemble module (kind 200 + its Pressing kind). */
export function registerPressingModules(devices: FxDescriptor[], rustKinds: Readonly<Record<string, number>>): void {
  for (const d of devices) {
    const k = rustKinds[d.type];
    if (k === undefined || d.type === 'modular') continue;
    const spec: ExternalSpec = {
      kind: EXTERNAL_BASE + k,
      name: `pressing.${d.type}`,
      label: d.label,
      blurb: d.blurb,
      category: 'engine',
      voicing: 'mono',
      device: d.type,
      ins: [{ key: 'l', label: 'L', signal: 'audio', def: 0 }, { key: 'r', label: 'R', signal: 'audio', def: { norm: 0 } }],
      outs: [{ key: 'l', label: 'L', signal: 'audio' }, { key: 'r', label: 'R', signal: 'audio' }],
      params: d.params.map((p) => ({ key: p.key, label: p.label, min: p.min, max: p.max, default: p.default, ...(p.step ? { step: p.step } : {}), ...(p.unit ? { unit: p.unit } : {}), ...(p.curve === 'log' ? { curve: 'exp' as const } : {}) })),
    };
    registerExternal(spec);
  }
}
