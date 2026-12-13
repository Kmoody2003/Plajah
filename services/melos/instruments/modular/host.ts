// Chora Modular on an instrument track: the track's patch is { ensemble }, applied to the
// track's plajah-audio engine as one compiled graph (pa_modular_load). Knob and macro moves that
// leave the wiring alone go across as single parameter writes, so a sounding note never cuts.

import type { Instrument } from '../../beats/engine/InstrumentHost';
import { INSTRUMENT_ENSEMBLES, starterEnsemble } from './ensembles';
import { compileEnsemble, paramsOf, parseEnsemble, sameTopology, serializeEnsemble, type Ensemble } from './patch';

export interface ModularPatch {
  ensemble: Ensemble;
}

export const DEFAULT_INSTRUMENT_ENSEMBLE = INSTRUMENT_ENSEMBLES[0].id;

export function newModularPatch(ensembleId: string = DEFAULT_INSTRUMENT_ENSEMBLE): ModularPatch {
  return { ensemble: starterEnsemble(ensembleId) ?? starterEnsemble(DEFAULT_INSTRUMENT_ENSEMBLE)! };
}

export function serializeModularPatch(p: ModularPatch): Record<string, unknown> {
  return { ensemble: serializeEnsemble(p.ensemble), name: p.ensemble.name };
}

export function deserializeModularPatch(raw: unknown): ModularPatch | null {
  try {
    const o = raw as { ensemble?: unknown } | null;
    return o?.ensemble ? { ensemble: parseEnsemble(o.ensemble) } : null;
  } catch (err) {
    console.warn('[modular] unreadable ensemble', err);
    return null;
  }
}

/** What each live instrument is running, so an edit can be sent as a diff. */
const applied = new WeakMap<Instrument, Ensemble>();

export type ApplyResult = 'loaded' | 'updated' | 'unchanged' | 'error';

export function applyModularPatch(inst: Instrument, patch: ModularPatch): ApplyResult {
  const e = patch.ensemble;
  const prev = applied.get(inst);
  if (prev && sameTopology(prev, e)) {
    let n = 0;
    e.modules.forEach((m, i) => {
      const a = paramsOf(prev.modules[i]), b = paramsOf(m);
      b.forEach((v, j) => { if (v !== a[j]) { inst.setModularParam(i, j, v); n++; } });
    });
    e.macros.forEach((mac, i) => { if (mac.value !== prev.macros[i]?.value) { inst.setMacro(i, mac.value); n++; } });
    applied.set(inst, e);
    return n ? 'updated' : 'unchanged';
  }
  let blob: Float32Array;
  try {
    blob = compileEnsemble(e);
  } catch (err) {
    console.warn('[modular]', err);
    return 'error';
  }
  inst.loadModular(blob);
  applied.set(inst, e);
  return 'loaded';
}
