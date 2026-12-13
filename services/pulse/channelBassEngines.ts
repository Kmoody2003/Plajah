// Live side of the channel basses (services/fast/channelBass.ts) and the FULGUR channel guitar
// (services/fast/channelGuitar.ts): puts the upright, GRAVIS, KLASMA or FULGUR voicing on a Pulse
// stem's Instrument.
//
// GRAVIS and KLASMA are found through import.meta.glob, by the instruments' own module convention
// (instruments/<name>/patch.ts exporting new<Name>Patch(presetId) and apply<Name>Patch(inst, patch)),
// so this file builds whether or not a build carries them; without one the seat plays its fallback.
// The upright is the Blue Lantern bassist's own chair (orchestraRigs jzBass, BANDSTAND piece 7).

import type { Instrument } from '../melos/beats/engine/InstrumentHost';
import { OPUS_RIGS } from '../opus/orchestraRigs';
import type { SeatRecipe } from './styles';

type PatchModule = Record<string, unknown>;

let loaders: Record<string, () => Promise<PatchModule>> = {};
try {
  loaders = import.meta.glob<PatchModule>('../melos/instruments/{gravis,klasma,fulgur}/patch.ts');
} catch {
  // Not under Vite (Node tests, the server): no live engines here, the seat keeps its fallback.
}

type Apply = (inst: Instrument, presetId: string) => void;
const ready = new Map<string, Apply | null>();

type LoadedEngine = 'gravis' | 'klasma' | 'fulgur';
const LOADED: readonly string[] = ['gravis', 'klasma', 'fulgur'];

async function loadApply(engine: LoadedEngine): Promise<Apply | null> {
  if (ready.has(engine)) return ready.get(engine)!;
  let fn: Apply | null = null;
  const load = loaders[`../melos/instruments/${engine}/patch.ts`];
  if (load) {
    try {
      const mod = await load();
      const cap = engine[0].toUpperCase() + engine.slice(1);
      const make = mod[`new${cap}Patch`];
      const apply = mod[`apply${cap}Patch`];
      if (typeof make === 'function' && typeof apply === 'function') {
        fn = (inst, presetId) => (apply as (i: Instrument, p: unknown) => void)(inst, (make as (id: string) => unknown)(presetId));
      }
    } catch (err) {
      console.warn(`[pulse] ${engine} bass did not load:`, err);
    }
  }
  ready.set(engine, fn);
  return fn;
}

/** Can this renderer play the seat's own engine? (Loads GRAVIS/KLASMA once.) */
export async function channelBassPlayable(recipe: SeatRecipe): Promise<boolean> {
  if (recipe.engine === 'upright') return true;
  if (LOADED.includes(recipe.engine)) return (await loadApply(recipe.engine as LoadedEngine)) !== null;
  return true;
}

/**
 * Voice a stem's Instrument for a channel-bass seat. Returns false when the seat isn't one (or its
 * engine hasn't been loaded with channelBassPlayable first) — the caller then voices it as usual.
 */
export function configureChannelBass(inst: Instrument, recipe: SeatRecipe): boolean {
  if (recipe.engine === 'upright') {
    inst.setParams(OPUS_RIGS.jzBass.buildParams());
    return true;
  }
  if (LOADED.includes(recipe.engine)) {
    const apply = ready.get(recipe.engine);
    if (!apply) return false;
    apply(inst, recipe.preset);
    if (recipe.engineParams?.length) inst.setParams(recipe.engineParams);
    return true;
  }
  return false;
}
