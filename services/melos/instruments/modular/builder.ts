// Chora Modular — the keyed patch builder the preset library is written with.
//
//   new P()
//     .mod('keys', 'noteIn')
//     .mod('vcf', 'filter', { cutoff: 70, res: 0.4 })
//     .mod('rig', 'fx:amprig', { amp: 6, gain: 0.8 })       // a Pressing device as a module
//     .wire('keys.pitch', 'osc.pitch')                       // ports by name
//     .wire('env.env', 'vcf.cutMod', 30)                     // with an amount
//     .stereo('rig', 'room')                                 // l,r → l,r
//     .macro('Cutoff', 0.5, ['vcf.cutoff', 40, 110], ['vcf.res', 0.6, 0.1])
//     .build({ id, name, mode, voices, description, color, tags })
//
// Every parameter is written out (catalog or device defaults where not given), and modules are laid
// out left-to-right by signal depth, so a preset opens tidy on the canvas.

import { EXTERNAL_BASE, kindByName, type ModuleKindSpec, type PortSpec } from './catalog';
import { bindingValue, ENSEMBLE_FORMAT, ENSEMBLE_VERSION, type Cable, type Ensemble, type EnsembleMode, type Macro, type MacroCurve, type ModuleNode, type VoiceMode } from './patch';
import { PRESSING_DEFAULTS } from './pressingDefaults';

/** Ports of a Pressing device module (registerPressingModules builds the same). */
const DEVICE_PORTS: { ins: PortSpec[]; outs: PortSpec[] } = {
  ins: [{ key: 'l', label: 'L', signal: 'audio' }, { key: 'r', label: 'R', signal: 'audio' }],
  outs: [{ key: 'l', label: 'L', signal: 'audio' }, { key: 'r', label: 'R', signal: 'audio' }],
};

interface Placed {
  node: ModuleNode;
  keys: string[];
  ins: PortSpec[];
  outs: PortSpec[];
}

export interface PresetMeta {
  id: string;
  name: string;
  mode: EnsembleMode;
  voices?: number;
  description: string;
  color: string;
  tags: string[];
}

export type MacroTarget = [string, number, number, MacroCurve?];

export class P {
  private mods = new Map<string, Placed>();
  private order: string[] = [];
  private cables: Cable[] = [];
  private macros: Macro[] = [];

  /** `kind` is a core module name ('osc', 'filter', …) or 'fx:<pressing type>'. */
  mod(id: string, kind: string, params: Record<string, number> = {}, opts: { voice?: VoiceMode; label?: string } = {}): this {
    if (this.mods.has(id)) throw new Error(`duplicate module ${id}`);
    let node: ModuleNode, keys: string[], ins: PortSpec[], outs: PortSpec[];
    if (kind.startsWith('fx:')) {
      const type = kind.slice(3);
      const d = PRESSING_DEFAULTS[type];
      if (!d) throw new Error(`unknown Pressing device ${type}`);
      keys = d.keys;
      const values = d.defaults.slice();
      for (const [k, v] of Object.entries(params)) {
        const i = keys.indexOf(k);
        if (i < 0) throw new Error(`${type} has no param ${k}`);
        values[i] = v;
      }
      node = { id, kind: EXTERNAL_BASE + d.kind, x: 0, y: 0, params: values, device: type, ...opts };
      ({ ins, outs } = DEVICE_PORTS);
    } else {
      const spec: ModuleKindSpec | undefined = kindByName(kind);
      if (!spec) throw new Error(`unknown module kind ${kind}`);
      keys = spec.params.map((p) => p.key);
      const values = spec.params.map((p) => p.default);
      for (const [k, v] of Object.entries(params)) {
        const i = keys.indexOf(k);
        if (i < 0) throw new Error(`${kind} has no param ${k}`);
        values[i] = v;
      }
      node = { id, kind: spec.kind, x: 0, y: 0, params: values, ...opts };
      ins = spec.ins; outs = spec.outs;
    }
    this.mods.set(id, { node, keys, ins, outs });
    this.order.push(id);
    return this;
  }

  has(id: string): boolean { return this.mods.has(id); }

  private port(ref: string, dir: 'in' | 'out'): { module: string; port: number } {
    const dot = ref.indexOf('.');
    const id = dot < 0 ? ref : ref.slice(0, dot);
    const m = this.mods.get(id);
    if (!m) throw new Error(`no module ${id}`);
    const list = dir === 'out' ? m.outs : m.ins;
    if (dot < 0) return { module: id, port: 0 };
    const key = ref.slice(dot + 1);
    const i = list.findIndex((p) => p.key === key);
    if (i < 0) throw new Error(`${id} has no ${dir}put ${key}`);
    return { module: id, port: i };
  }

  wire(from: string, to: string, amount = 1): this {
    const f = this.port(from, 'out'), t = this.port(to, 'in');
    this.cables.push({ id: `${f.module}.${f.port}-${t.module}.${t.port}`, from: f, to: t, amount });
    return this;
  }

  /** Stereo pair: a's first two outputs into b's first two inputs (or named pairs). */
  stereo(a: string, b: string, aPorts: [string, string] = ['l', 'r'], bPorts: [string, string] = ['l', 'r']): this {
    const ma = this.mods.get(a);
    const outs = ma && ma.outs.some((p) => p.key === aPorts[0]) ? aPorts : [ma!.outs[0].key, ma!.outs[1].key];
    return this.wire(`${a}.${outs[0]}`, `${b}.${bPorts[0]}`).wire(`${a}.${outs[1]}`, `${b}.${bPorts[1]}`);
  }

  /** A chain of stereo modules: in → a → b → … */
  chain(...ids: string[]): this {
    for (let i = 1; i < ids.length; i++) this.stereo(ids[i - 1], ids[i]);
    return this;
  }

  /** Front-panel knob. Targets: ['module.param', min, max, curve?]. */
  macro(label: string, value: number, ...targets: MacroTarget[]): this {
    this.macros.push({
      label, value,
      bindings: targets.map(([ref, min, max, curve]) => {
        const [id, key] = ref.split('.');
        const m = this.mods.get(id);
        if (!m) throw new Error(`macro ${label}: no module ${id}`);
        const param = m.keys.indexOf(key);
        if (param < 0) throw new Error(`macro ${label}: ${id} has no param ${key}`);
        return { module: id, param, min, max, ...(curve ? { curve } : {}) };
      }),
    });
    return this;
  }

  /** A macro whose knob starts where the patch already is (its first target's current value),
   *  so loading the preset never jumps a parameter. */
  knob(label: string, ...targets: MacroTarget[]): this {
    const [ref, min, max, curve] = targets[0];
    const v = this.get(ref);
    let t: number;
    if (curve === 'exp' && min > 0 && max > 0) t = Math.log(Math.max(Math.min(min, max), Math.min(Math.max(min, max), v)) / min) / Math.log(max / min);
    else t = (v - min) / (max - min || 1);
    if (!Number.isFinite(t)) t = 0.5;
    t = Math.max(0, Math.min(1, t));
    // re-aim every target at the value it takes at t (steps round, out-of-range values clamp), so they agree
    for (const [r, lo, hi, c] of targets) {
      this.set(r, bindingValue({ module: '', param: 0, min: lo, max: hi, ...(c ? { curve: c } : {}) }, t));
    }
    return this.macro(label, t, ...targets);
  }

  macroCount(): number { return this.macros.length; }

  /** Read back a parameter (for variations). */
  get(ref: string): number {
    const [id, key] = ref.split('.');
    const m = this.mods.get(id)!;
    return m.node.params[m.keys.indexOf(key)];
  }

  set(ref: string, v: number): this {
    const [id, key] = ref.split('.');
    const m = this.mods.get(id);
    if (!m) throw new Error(`no module ${id}`);
    const i = m.keys.indexOf(key);
    if (i < 0) throw new Error(`${id} has no param ${key}`);
    m.node.params[i] = v;
    return this;
  }

  build(meta: PresetMeta): Ensemble {
    // depth = longest path from a source, ignoring loops (bounded relaxation)
    const depth = new Map(this.order.map((id) => [id, 0]));
    for (let pass = 0; pass < this.order.length; pass++) {
      let changed = false;
      for (const c of this.cables) {
        if (c.from.module === c.to.module) continue;
        const d = depth.get(c.from.module)! + 1;
        if (d > depth.get(c.to.module)! && d < this.order.length) { depth.set(c.to.module, d); changed = true; }
      }
      if (!changed) break;
    }
    // the out module always sits last
    const maxD = Math.max(0, ...depth.values());
    for (const id of this.order) if (this.mods.get(id)!.node.kind === 0) depth.set(id, maxD + 1);
    const colY = new Map<number, number>();
    const modules = this.order.map((id) => {
      const m = this.mods.get(id)!;
      const d = depth.get(id)!;
      const y = colY.get(d) ?? 30;
      colY.set(d, y + 34 + Math.max(m.ins.length, m.outs.length, 1) * 17 + 24);
      return { ...m.node, x: 30 + d * 190, y, params: m.node.params.map((v) => v + 0) }; // + 0: no -0 in documents
    });
    return {
      format: ENSEMBLE_FORMAT, version: ENSEMBLE_VERSION,
      id: meta.id, name: meta.name, mode: meta.mode, voices: meta.mode === 'fx' ? 1 : meta.voices ?? 8,
      description: meta.description, color: meta.color, tags: meta.tags, author: 'Plajah',
      modules, cables: this.cables.slice(), macros: this.macros.map((m) => ({ ...m, bindings: m.bindings.slice() })),
    };
  }
}

/** Semitone (the filter's cutoff unit, MIDI-style: 69 = 440 Hz) for a frequency. */
export const st = (hz: number): number => 69 + 12 * Math.log2(hz / 440);
