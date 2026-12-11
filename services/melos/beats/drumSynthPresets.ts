// Drum Synth presets — every voice of the ten era kits (drummers/eraKits.ts) as a single-pad
// preset, grouped by engine: "Boom Machine · 808", "Dust Sampler · Snare". Lets an empty pad
// become a kick, snare, hat… in one click, and the Sound panel's ◀ ▶ walk real sounds instead of
// bare models. Duplicates across kits (shared voices) are listed once. Pure.

import { ERA_KITS } from './drummers/eraKits';
import { ROLE_LABEL, type DrumRole } from './drummers/roles';
import { ENGINE_LABEL, newDrumSynth, type DrumEngine, type DrumSynthPatch } from './drumSynth';

export interface DrumSynthPreset {
  id: string;
  /** "Boom Machine · 808" */
  name: string;
  /** Short pad name: "808", "Snare", "Open Hat". */
  padName: string;
  kit: string;
  kitColor: string;
  engine: DrumEngine;
  role: DrumRole;
  patch: DrumSynthPatch;
}

export const DRUM_ENGINES: DrumEngine[] = ['kick', 'snare', 'hat', 'clap', 'tom', 'perc'];

/** Which role a preset counts as when listing by engine: a clap-engine snare still lists as a clap. */
const ROLE_ORDER: DrumRole[] = ['kick', 'sub', 'kick2', 'snare', 'snare2', 'rim', 'clap', 'chat', 'phat', 'ohat', 'ride', 'crash', 'tomHi', 'tomMid', 'tomLow', 'perc'];

function build(): DrumSynthPreset[] {
  const seen = new Set<string>();
  const out: DrumSynthPreset[] = [];
  for (const kit of ERA_KITS) {
    for (const role of ROLE_ORDER) {
      const pad = kit.pads[role];
      if (!pad) continue;
      const sig = JSON.stringify([pad.engine, pad.model, pad.params ?? {}]);
      if (seen.has(sig)) continue;
      seen.add(sig);
      const padName = pad.name ?? ROLE_LABEL[role];
      const name = `${kit.name} · ${padName}`;
      const patch = newDrumSynth(pad.engine, pad.model, { ...(pad.params ?? {}) });
      patch.from = name;
      out.push({ id: `${kit.id}:${role}`, name, padName, kit: kit.name, kitColor: kit.color, engine: pad.engine, role, patch });
    }
  }
  return out;
}

export const DRUM_SYNTH_PRESETS: DrumSynthPreset[] = build();

export function drumSynthPresetsFor(engine: DrumEngine): DrumSynthPreset[] {
  return DRUM_SYNTH_PRESETS.filter((p) => p.engine === engine);
}

export function drumSynthPresetById(id: string): DrumSynthPreset | undefined {
  return DRUM_SYNTH_PRESETS.find((p) => p.id === id);
}

/** A fresh copy of a preset's patch (presets are shared; pads must own theirs). */
export function presetPatch(p: DrumSynthPreset): DrumSynthPatch {
  return { engine: p.patch.engine, model: p.patch.model, params: { ...p.patch.params }, from: p.name };
}

/** The preset a pad's patch came from, by its `from` name. */
export function presetOfPatch(patch: DrumSynthPatch | undefined): DrumSynthPreset | undefined {
  return patch?.from ? DRUM_SYNTH_PRESETS.find((p) => p.name === patch.from) : undefined;
}

export const ENGINE_PAD_NAME: Record<DrumEngine, string> = { ...ENGINE_LABEL, perc: 'Perc' };
