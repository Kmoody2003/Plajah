import { CL, clavisDefaults } from './params';
import {
  CLAVIS_PRESETS,
  DEFAULT_CLAVIS_PRESET,
  expandClavisMacros,
  type ClavisMacro,
  type ClavisPreset,
} from './presets';
import type { Instrument } from '../../beats/engine/InstrumentHost';

export interface ClavisPatch {
  id: string;
  name: string;
  presetId?: string;
  description?: string;
  params: Record<number, number>;
  macros: Record<ClavisMacro, number>;
  version: 1;
}

export function newClavisPatch(presetOrId: string | ClavisPreset = DEFAULT_CLAVIS_PRESET.id): ClavisPatch {
  const preset =
    typeof presetOrId === 'string'
      ? CLAVIS_PRESETS.find((p) => p.id === presetOrId) ?? DEFAULT_CLAVIS_PRESET
      : presetOrId;
  return {
    id: `clavis-${Date.now().toString(36)}`,
    name: preset.name,
    presetId: preset.id,
    description: preset.description,
    params: { ...clavisDefaults(), ...preset.params },
    macros: { ...preset.macros },
    version: 1,
  };
}

export function applyClavisPreset(base: ClavisPatch, preset: ClavisPreset): ClavisPatch {
  return {
    ...base,
    name: preset.name,
    presetId: preset.id,
    description: preset.description,
    params: { ...clavisDefaults(), ...preset.params },
    macros: { ...preset.macros },
    version: 1,
  };
}

export function serializeClavisPatch(patch: ClavisPatch): Record<string, unknown> {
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

export function deserializeClavisPatch(raw: Record<string, unknown> | undefined | null): ClavisPatch {
  const base = newClavisPatch();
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
  params[CL.ENABLE] = 1;
  const rm = (raw.macros && typeof raw.macros === 'object' ? raw.macros : {}) as Record<string, unknown>;
  const m = (k: ClavisMacro, d: number) =>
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
      hammer: m('hammer', base.macros.hammer),
      brightness: m('brightness', base.macros.brightness),
      body: m('body', base.macros.body),
      character: m('character', base.macros.character),
      rotary: m('rotary', base.macros.rotary),
      space: m('space', base.macros.space),
    },
    version: 1,
  };
}

const DISABLE_CONFLICTING_ENGINES: Array<[number, number]> = [
  1000, 1800, 1900, 2000, 2100, 2200, 2300, 2500, 2700,
].map((id) => [id, 0]);

export function clavisEngineParams(patch: ClavisPatch): Array<[number, number]> {
  const expanded = expandClavisMacros(patch.params, patch.macros);
  expanded[CL.ENABLE] = 1;
  return [
    ...DISABLE_CONFLICTING_ENGINES,
    ...Object.entries(expanded).map(([k, v]) => [Number(k), v] as [number, number]),
  ];
}

export function applyClavisPatch(ins: Instrument, patch: ClavisPatch): void {
  ins.setParams(clavisEngineParams(patch));
}
