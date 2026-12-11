import { FG, fulgurDefaults } from './params';
import {
  DEFAULT_FULGUR_PRESET,
  FULGUR_PRESETS,
  expandFulgurMacros,
  type FulgurMacro,
  type FulgurPreset,
} from './presets';
import type { Instrument } from '../../beats/engine/InstrumentHost';

export interface FulgurPatch {
  id: string;
  name: string;
  presetId?: string;
  description?: string;
  params: Record<number, number>;
  macros: Record<FulgurMacro, number>;
  version: 1;
}

export function newFulgurPatch(presetOrId: string | FulgurPreset = DEFAULT_FULGUR_PRESET.id): FulgurPatch {
  const preset =
    typeof presetOrId === 'string'
      ? FULGUR_PRESETS.find((p) => p.id === presetOrId) ?? DEFAULT_FULGUR_PRESET
      : presetOrId;
  return {
    id: `fulgur-${Date.now().toString(36)}`,
    name: preset.name,
    presetId: preset.id,
    description: preset.description,
    params: { ...fulgurDefaults(), ...preset.params },
    macros: { ...preset.macros },
    version: 1,
  };
}

export function applyFulgurPreset(base: FulgurPatch, preset: FulgurPreset): FulgurPatch {
  return {
    ...base,
    name: preset.name,
    presetId: preset.id,
    description: preset.description,
    params: { ...fulgurDefaults(), ...preset.params },
    macros: { ...preset.macros },
    version: 1,
  };
}

export function serializeFulgurPatch(patch: FulgurPatch): Record<string, unknown> {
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

export function deserializeFulgurPatch(raw: Record<string, unknown> | undefined | null): FulgurPatch {
  const base = newFulgurPatch();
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
  params[FG.ENABLE] = 1;
  const rm = (raw.macros && typeof raw.macros === 'object' ? raw.macros : {}) as Record<string, unknown>;
  const m = (k: FulgurMacro, d: number) =>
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
      gain: m('gain', base.macros.gain),
      tone: m('tone', base.macros.tone),
      pick: m('pick', base.macros.pick),
      mute: m('mute', base.macros.mute),
      width: m('width', base.macros.width),
      room: m('room', base.macros.room),
    },
    version: 1,
  };
}

// The voice picks the first enabled physical engine, so every other engine's enable switch is
// turned off for FULGUR to play.
const DISABLE_CONFLICTING_ENGINES: Array<[number, number]> = [
  1000, 1800, 1900, 2000, 2100, 2200, 2300, 2400, 2500, 2600, 2700, 2800, 2900, 3000,
  3200, 3300, // sibling engines (electric bass, glitch) reserved next to this block
].map((id) => [id, 0]);

export function fulgurEngineParams(patch: FulgurPatch): Array<[number, number]> {
  const expanded = expandFulgurMacros(patch.params, patch.macros);
  expanded[FG.ENABLE] = 1;
  return [
    ...DISABLE_CONFLICTING_ENGINES,
    ...Object.entries(expanded).map(([k, v]) => [Number(k), v] as [number, number]),
  ];
}

export function applyFulgurPatch(ins: Instrument, patch: FulgurPatch): void {
  ins.setParams(fulgurEngineParams(patch));
}
