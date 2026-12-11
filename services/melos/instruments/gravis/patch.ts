import { GV, gravisDefaults } from './params';
import {
  DEFAULT_GRAVIS_PRESET,
  GRAVIS_PRESETS,
  expandGravisMacros,
  type GravisMacro,
  type GravisPreset,
} from './presets';
import type { Instrument } from '../../beats/engine/InstrumentHost';

export interface GravisPatch {
  id: string;
  name: string;
  presetId?: string;
  description?: string;
  params: Record<number, number>;
  macros: Record<GravisMacro, number>;
  version: 1;
}

export function newGravisPatch(presetOrId: string | GravisPreset = DEFAULT_GRAVIS_PRESET.id): GravisPatch {
  const preset =
    typeof presetOrId === 'string'
      ? GRAVIS_PRESETS.find((p) => p.id === presetOrId) ?? DEFAULT_GRAVIS_PRESET
      : presetOrId;
  return {
    id: `gravis-${Date.now().toString(36)}`,
    name: preset.name,
    presetId: preset.id,
    description: preset.description,
    params: { ...gravisDefaults(), ...preset.params },
    macros: { ...preset.macros },
    version: 1,
  };
}

export function applyGravisPreset(base: GravisPatch, preset: GravisPreset): GravisPatch {
  return {
    ...base,
    name: preset.name,
    presetId: preset.id,
    description: preset.description,
    params: { ...gravisDefaults(), ...preset.params },
    macros: { ...preset.macros },
    version: 1,
  };
}

export function serializeGravisPatch(patch: GravisPatch): Record<string, unknown> {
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

export function deserializeGravisPatch(raw: Record<string, unknown> | undefined | null): GravisPatch {
  const base = newGravisPatch();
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
  params[GV.ENABLE] = 1;
  const rm = (raw.macros && typeof raw.macros === 'object' ? raw.macros : {}) as Record<string, unknown>;
  const m = (k: GravisMacro, d: number) =>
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
      bite: m('bite', base.macros.bite),
      punch: m('punch', base.macros.punch),
      tone: m('tone', base.macros.tone),
      amp: m('amp', base.macros.amp),
      drive: m('drive', base.macros.drive),
      space: m('space', base.macros.space),
    },
    version: 1,
  };
}

// GRAVIS sits after every other physical engine in the voice's priority order, so all of their
// enable switches must be off for it to play.
const DISABLE_CONFLICTING_ENGINES: Array<[number, number]> = [
  1000, 1800, 1900, 2000, 2100, 2200, 2300, 2400, 2500, 2600, 2700, 2800, 2900, 3000,
  3100, 3300, // sibling engines (electric guitar, glitch) reserved next to this block
].map((id) => [id, 0]);

export function gravisEngineParams(patch: GravisPatch): Array<[number, number]> {
  const expanded = expandGravisMacros(patch.params, patch.macros);
  expanded[GV.ENABLE] = 1;
  return [
    ...DISABLE_CONFLICTING_ENGINES,
    ...Object.entries(expanded).map(([k, v]) => [Number(k), v] as [number, number]),
  ];
}

export function applyGravisPatch(ins: Instrument, patch: GravisPatch): void {
  ins.setParams(gravisEngineParams(patch));
}
