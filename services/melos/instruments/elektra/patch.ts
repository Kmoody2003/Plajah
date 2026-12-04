import { EL, elektraDefaults } from './params';
import {
  DEFAULT_ELEKTRA_PRESET,
  ELEKTRA_PRESETS,
  expandElektraMacros,
  type ElektraMacro,
  type ElektraPreset,
} from './presets';
import type { Instrument } from '../../beats/engine/InstrumentHost';

export interface ElektraPatch {
  id: string;
  name: string;
  presetId?: string;
  description?: string;
  params: Record<number, number>;
  macros: Record<ElektraMacro, number>;
  version: 1;
}

export function newElektraPatch(presetOrId: string | ElektraPreset = DEFAULT_ELEKTRA_PRESET.id): ElektraPatch {
  const preset =
    typeof presetOrId === 'string'
      ? ELEKTRA_PRESETS.find((p) => p.id === presetOrId) ?? DEFAULT_ELEKTRA_PRESET
      : presetOrId;
  return {
    id: `elektra-${Date.now().toString(36)}`,
    name: preset.name,
    presetId: preset.id,
    description: preset.description,
    params: { ...elektraDefaults(), ...preset.params },
    macros: { ...preset.macros },
    version: 1,
  };
}

export function applyElektraPreset(base: ElektraPatch, preset: ElektraPreset): ElektraPatch {
  return {
    ...base,
    name: preset.name,
    presetId: preset.id,
    description: preset.description,
    params: { ...elektraDefaults(), ...preset.params },
    macros: { ...preset.macros },
    version: 1,
  };
}

export function serializeElektraPatch(patch: ElektraPatch): Record<string, unknown> {
  const paramsObj: Record<string, number> = {};
  for (const [k, v] of Object.entries(patch.params)) {
    if (typeof v === 'number' && Number.isFinite(v)) paramsObj[k] = v;
  }
  return {
    id: patch.id,
    name: patch.name,
    presetId: patch.presetId,
    description: patch.description,
    params: paramsObj,
    macros: { ...patch.macros },
    version: 1,
  };
}

export function deserializeElektraPatch(raw: Record<string, unknown> | undefined | null): ElektraPatch {
  const base = newElektraPatch();
  if (!raw || typeof raw !== 'object') return base;
  const params: Record<number, number> = { ...base.params };
  if (raw.params && typeof raw.params === 'object') {
    for (const [k, v] of Object.entries(raw.params as Record<string, unknown>)) {
      const id = Number(k);
      if (Number.isFinite(id) && typeof v === 'number' && Number.isFinite(v)) {
        params[id] = v;
      }
    }
  }
  params[EL.ENABLE] = 1;
  const rm = (raw.macros && typeof raw.macros === 'object' ? raw.macros : {}) as Record<string, unknown>;
  const m = (k: ElektraMacro, d: number) =>
    typeof rm[k] === 'number' && Number.isFinite(rm[k] as number)
      ? Math.max(0, Math.min(1, rm[k] as number))
      : d;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : base.id,
    name: typeof raw.name === 'string' && raw.name ? raw.name : base.name,
    presetId: typeof raw.presetId === 'string' ? raw.presetId : undefined,
    description: typeof raw.description === 'string' ? raw.description : undefined,
    params,
    macros: {
      tine: m('tine', base.macros.tine),
      bark: m('bark', base.macros.bark),
      tremolo: m('tremolo', base.macros.tremolo),
      fx: m('fx', base.macros.fx),
      drive: m('drive', base.macros.drive),
      space: m('space', base.macros.space),
    },
    version: 1,
  };
}

const DISABLE_CONFLICTING_ENGINES: Array<[number, number]> = [
  1000, 1800, 1900, 2000, 2100, 2200, 2300, 2500, 2600,
].map((id) => [id, 0]);

export function elektraEngineParams(patch: ElektraPatch): Array<[number, number]> {
  const expanded = expandElektraMacros(patch.params, patch.macros);
  expanded[EL.ENABLE] = 1;
  return [
    ...DISABLE_CONFLICTING_ENGINES,
    ...Object.entries(expanded).map(([k, v]) => [Number(k), v] as [number, number]),
  ];
}

export function applyElektraPatch(ins: Instrument, patch: ElektraPatch): void {
  ins.setParams(elektraEngineParams(patch));
}
