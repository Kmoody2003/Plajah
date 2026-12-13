import { KL, klasmaDefaults } from './params';
import {
  DEFAULT_KLASMA_PRESET,
  KLASMA_MACRO_ORDER,
  KLASMA_PRESETS,
  expandKlasmaMacros,
  type KlasmaMacro,
  type KlasmaPreset,
} from './presets';
import type { Instrument } from '../../beats/engine/InstrumentHost';

export interface KlasmaPatch {
  id: string;
  name: string;
  presetId?: string;
  description?: string;
  params: Record<number, number>;
  macros: Record<KlasmaMacro, number>;
  version: 1;
}

export function newKlasmaPatch(presetOrId: string | KlasmaPreset = DEFAULT_KLASMA_PRESET.id): KlasmaPatch {
  const preset = typeof presetOrId === 'string' ? KLASMA_PRESETS.find((p) => p.id === presetOrId) ?? DEFAULT_KLASMA_PRESET : presetOrId;
  return {
    id: `klasma-${Date.now().toString(36)}`,
    name: preset.name,
    presetId: preset.id,
    description: preset.description,
    params: { ...klasmaDefaults(), ...preset.params },
    macros: { ...preset.macros },
    version: 1,
  };
}

export function applyKlasmaPreset(base: KlasmaPatch, preset: KlasmaPreset): KlasmaPatch {
  return { ...base, name: preset.name, presetId: preset.id, description: preset.description, params: { ...klasmaDefaults(), ...preset.params }, macros: { ...preset.macros }, version: 1 };
}

export function serializeKlasmaPatch(patch: KlasmaPatch): Record<string, unknown> {
  const params: Record<string, number> = {};
  for (const [k, v] of Object.entries(patch.params)) if (typeof v === 'number' && Number.isFinite(v)) params[k] = v;
  return { id: patch.id, name: patch.name, presetId: patch.presetId, description: patch.description, params, macros: { ...patch.macros }, version: 1 };
}

export function deserializeKlasmaPatch(raw: Record<string, unknown> | undefined | null): KlasmaPatch {
  const base = newKlasmaPatch();
  if (!raw || typeof raw !== 'object') return base;
  const params: Record<number, number> = { ...base.params };
  if (raw.params && typeof raw.params === 'object') {
    for (const [k, v] of Object.entries(raw.params as Record<string, unknown>)) {
      const id = Number(k);
      if (Number.isFinite(id) && typeof v === 'number' && Number.isFinite(v)) params[id] = v;
    }
  }
  params[KL.ENABLE] = 1;
  const rm = (raw.macros && typeof raw.macros === 'object' ? raw.macros : {}) as Record<string, unknown>;
  const macros = Object.fromEntries(KLASMA_MACRO_ORDER.map((k) => {
    const v = rm[k];
    return [k, typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : base.macros[k]];
  })) as Record<KlasmaMacro, number>;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : base.id,
    name: typeof raw.name === 'string' && raw.name ? raw.name : base.name,
    presetId: typeof raw.presetId === 'string' ? raw.presetId : undefined,
    description: typeof raw.description === 'string' ? raw.description : undefined,
    params,
    macros,
    version: 1,
  };
}

/** Every other engine block's ENABLE, switched off so a reused instrument never plays two engines. */
const DISABLE_CONFLICTING_ENGINES: Array<[number, number]> = [
  1000, 1800, 1900, 2000, 2100, 2200, 2300, 2500, 2600, 2700, 2800, 2900, 3000,
].map((id) => [id, 0]);

export function klasmaEngineParams(patch: KlasmaPatch): Array<[number, number]> {
  const expanded = expandKlasmaMacros(patch.params, patch.macros);
  expanded[KL.ENABLE] = 1;
  return [...DISABLE_CONFLICTING_ENGINES, ...Object.entries(expanded).map(([k, v]) => [Number(k), v] as [number, number])];
}

export function applyKlasmaPatch(ins: Instrument, patch: KlasmaPatch): void {
  ins.setParams(klasmaEngineParams(patch));
}
