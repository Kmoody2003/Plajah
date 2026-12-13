// One place that knows every instrument's preset bank — factory AND user presets — and how to
// apply one to a track. The instrument panels each grew their own preset plumbing (with their
// own bugs: BAJO's apply silently no-oped when the engine instrument wasn't created yet), and
// the shared instrument window needs a single dropdown that works for all of them.

import type { GrooveDoc, InstrumentType, ArrangeTrack } from './grooveDoc';
import { applyPresetRecording, chainToSave, restoreSavedChain } from './fx/presetRecording';
import type { FxInstance } from './fx/devices';
import { isOrchestra, isSuite, syncPadWithTrack } from './instrumentFactory';
import { defaultArpPatch, type ArpPatch } from '../arp';
import type { NoteFxDevice } from './noteFx';
import { FACTORY_PRESETS } from '../instruments/onda/presets';
import { serializePatch, type PresetGateSpec } from '../instruments/onda/patch';
import { BAJO_PRESETS } from '../instruments/bajo/presets';
import {
  newBajoPatch, deserializeBajoPatch, applyBajoPreset, serializeBajoPatch,
} from '../instruments/bajo/patch';
import { VELA_PRESETS } from '../instruments/vela/presets';
import {
  deserializeVelaPatch, applyVelaPreset, serializeVelaPatch, newVelaPatch,
} from '../instruments/vela/patch';
import { presetsFor } from '../instruments/vela/suite';
import { AURA_PRESETS, AURA_CATEGORY_LABELS } from '../instruments/aura/presets';
import { SOMA_PRESETS, SOMA_CATEGORY_LABELS } from '../instruments/soma/presets';
import { LYRA_PRESETS } from '../instruments/lyra/presets';
import { LYRA_MODEL_LABELS } from '../instruments/lyra/params';
import { newLyraPatch, deserializeLyraPatch, applyLyraPreset, serializeLyraPatch } from '../instruments/lyra/patch';
import { TONOS_PRESETS } from '../instruments/tonos/presets';
import { VOX_GALLERY, galleryVoices, newVoxPatch, deserializeVoxPatch, serializeVoxPatch } from '../instruments/voice/voxStudio';
import { TONOS_INSTRUMENTS, TONOS_REGIONS } from '../instruments/tonos/catalog';
import { newTonosPatch, deserializeTonosPatch, applyTonosPreset, serializeTonosPatch } from '../instruments/tonos/patch';
import {
  newSomaPatch, deserializeSomaPatch, applySomaPreset, serializeSomaPatch,
} from '../instruments/soma/patch';
import {
  newAuraPatch, deserializeAuraPatch, applyAuraPreset, serializeAuraPatch,
} from '../instruments/aura/patch';
import { VOLTA_PRESETS, VOLTA_CATEGORY_LABELS } from '../instruments/volta/presets';
import {
  newVoltaPatch, deserializeVoltaPatch, serializeVoltaPatch,
} from '../instruments/volta/patch';
import { CLAVIS_PRESETS, CLAVIS_CATEGORY_LABELS } from '../instruments/clavis/presets';
import {
  newClavisPatch, deserializeClavisPatch, applyClavisPreset, serializeClavisPatch,
} from '../instruments/clavis/patch';
import { ELEKTRA_PRESETS, ELEKTRA_CATEGORY_LABELS } from '../instruments/elektra/presets';
import { FULGUR_PRESETS, FULGUR_CATEGORY_LABELS } from '../instruments/fulgur/presets';
import { newFulgurPatch, deserializeFulgurPatch, applyFulgurPreset, serializeFulgurPatch } from '../instruments/fulgur/patch';
import { KLASMA_PRESETS, KLASMA_CATEGORY_LABELS } from '../instruments/klasma/presets';
import { newKlasmaPatch, deserializeKlasmaPatch, applyKlasmaPreset, serializeKlasmaPatch } from '../instruments/klasma/patch';
import { GRAVIS_PRESETS, GRAVIS_CATEGORY_LABELS } from '../instruments/gravis/presets';
import { newGravisPatch, deserializeGravisPatch, applyGravisPreset, serializeGravisPatch } from '../instruments/gravis/patch';
import {
  newElektraPatch, deserializeElektraPatch, applyElektraPreset, serializeElektraPatch,
} from '../instruments/elektra/patch';
import { presetsForOrchestra } from '../instruments/orchestra/presets';
import {
  newOrchestraPatch, deserializeOrchestraPatch, applyOrchestraPreset, serializeOrchestraPatch,
} from '../instruments/orchestra/patch';

const PRESET_GATE_FX_ID = 'preset_gate';

/**
 * Syncs optional preset-owned Arpeggiator & rhythmic Gate NoteFX onto a track without clobbering
 * user-added Note FX devices. Switching from an Arp/Gated preset to a plain preset disables the
 * preset-owned arp/gate cleanly so it never lingers on the next sound.
 */
export function applyPresetNoteFx(
  track: ArrangeTrack,
  presetArp?: Partial<ArpPatch>,
  presetGate?: PresetGateSpec,
): void {
  if (!track.instrument) return;
  if (presetArp?.enabled) {
    const base = defaultArpPatch();
    const merged: ArpPatch = {
      ...base,
      ...presetArp,
      enabled: true,
      scale: { ...base.scale, ...(presetArp.scale ?? {}) },
      steps: Array.isArray(presetArp.steps) && presetArp.steps.length > 0
        ? presetArp.steps.map((s) => ({ ...base.steps[0], ...s, locks: (s.locks ?? []).map((l) => ({ ...l })) }))
        : base.steps,
    };
    track.instrument.arp = JSON.parse(JSON.stringify(merged)) as Record<string, unknown>;
  } else if (track.instrument.arp && (track.instrument.arp as { enabled?: boolean }).enabled) {
    track.instrument.arp = { ...(track.instrument.arp as Record<string, unknown>), enabled: false };
  }

  const existingFx: NoteFxDevice[] = Array.isArray(track.instrument.noteFx)
    ? track.instrument.noteFx.filter((fx) => fx.id !== PRESET_GATE_FX_ID)
    : [];
  if (presetGate) {
    existingFx.push({
      id: PRESET_GATE_FX_ID,
      kind: 'gate',
      on: true,
      params: { rate: presetGate.rate, duty: presetGate.duty, pattern: presetGate.pattern },
    });
    track.instrument.noteFx = existingFx;
  } else if (track.instrument.noteFx) {
    track.instrument.noteFx = existingFx;
  }
}

export interface PresetEntry {
  id: string;
  name: string;
  category?: string;
  description?: string;
  /** Saved by the user (deletable), vs shipped factory. */
  user?: boolean;
}

// ── User presets (localStorage — per browser, instant, no schema migration) ──

const LS_KEY = 'melos.userPresets.v1';

interface UserPreset {
  id: string; name: string;
  patch: Record<string, unknown>;
  arp?: Record<string, unknown>;
  /** KERA: the serialized program (zones + sample refs) — the actual sound. */
  kera?: Record<string, unknown>;
  /** The strip's recording chain when the preset was saved (fx/presetRecording.ts). */
  chain?: FxInstance[];
}
type UserStore = Partial<Record<InstrumentType, UserPreset[]>>;

function readStore(): UserStore {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}') as UserStore; } catch { return {}; }
}
function writeStore(s: UserStore): void {
  try { localStorage.setItem(LS_KEY, JSON.stringify(s)); } catch { /* private mode */ }
}

export function userPresets(type: InstrumentType): UserPreset[] {
  return readStore()[type] ?? [];
}

/** Snapshot the track's CURRENT patch as a named user preset. Returns the new entry. */
export function saveUserPreset(type: InstrumentType, name: string, track: ArrangeTrack): PresetEntry | null {
  if (!track.instrument?.patch) return null;
  const store = readStore();
  const list = store[type] ?? [];
  const entry: UserPreset = {
    id: `u_${Math.random().toString(36).slice(2, 10)}`,
    name: name.trim().slice(0, 40) || 'My preset',
    patch: JSON.parse(JSON.stringify(track.instrument.patch)) as Record<string, unknown>,
    arp: track.instrument.arp ? JSON.parse(JSON.stringify(track.instrument.arp)) as Record<string, unknown> : undefined,
    kera: track.instrument.kera ? JSON.parse(JSON.stringify(track.instrument.kera)) as Record<string, unknown> : undefined,
    chain: chainToSave(track),
  };
  list.push(entry);
  store[type] = list;
  writeStore(store);
  return { id: entry.id, name: entry.name, user: true };
}

export function deleteUserPreset(type: InstrumentType, id: string): void {
  const store = readStore();
  store[type] = (store[type] ?? []).filter((p) => p.id !== id);
  writeStore(store);
}

export function renameUserPreset(type: InstrumentType, id: string, name: string): void {
  const store = readStore();
  const p = (store[type] ?? []).find((x) => x.id === id);
  if (p) { p.name = name.trim().slice(0, 40) || p.name; writeStore(store); }
}

// ── Listing ──────────────────────────────────────────────────────────────────

/** Every preset the dropdown should offer for a type — factory bank first, user bank after. */
export function listPresets(type: InstrumentType): PresetEntry[] {
  let factory: PresetEntry[] = [];
  if (type === 'onda') factory = FACTORY_PRESETS.map((p) => ({ id: `f_${p.name}`, name: p.name, category: p.category }));
  else if (type === 'bajo') factory = BAJO_PRESETS.map((p) => ({ id: `f_${p.id}`, name: p.name, category: p.genre }));
  else if (type === 'soma') {
    factory = SOMA_PRESETS.map((p) => ({
      id: `f_${p.id}`,
      name: p.name,
      category: SOMA_CATEGORY_LABELS[p.category],
      description: `${p.origin} · ${p.acoustics} — ${p.description}`,
    }));
  }
  else if (type === 'lyra') {
    factory = LYRA_PRESETS.map((p) => ({ id: `f_${p.id}`, name: p.name, category: LYRA_MODEL_LABELS[p.model], description: p.description }));
  }
  else if (type === 'tonos') {
    factory = TONOS_PRESETS.map((p) => ({ id: `f_${p.id}`, name: p.name, category: TONOS_REGIONS.find((r) => r.id === TONOS_INSTRUMENTS[p.instrument].region)?.label ?? 'World strings', description: p.description }));
  }
  else if (type === 'aura') {
    factory = AURA_PRESETS.map((p) => ({
      id: `f_${p.id}`,
      name: p.name,
      category: AURA_CATEGORY_LABELS[p.category],
      description: `${p.year} · ${p.inspiration} — ${p.description}`,
    }));
  } else if (type === 'volta') {
    factory = VOLTA_PRESETS.map((p) => ({
      id: `f_${p.id}`,
      name: p.name,
      category: VOLTA_CATEGORY_LABELS[p.category],
      description: p.circuitNotes,
    }));
  } else if (type === 'clavis') {
    factory = CLAVIS_PRESETS.map((p) => ({
      id: `f_${p.id}`,
      name: p.name,
      category: CLAVIS_CATEGORY_LABELS[p.category],
      description: p.description,
    }));
  } else if (type === 'klasma') {
    factory = KLASMA_PRESETS.map((p) => ({
      id: `f_${p.id}`,
      name: p.name,
      category: KLASMA_CATEGORY_LABELS[p.category],
      description: p.description,
    }));
  } else if (type === 'elektra') {
    factory = ELEKTRA_PRESETS.map((p) => ({
      id: `f_${p.id}`,
      name: p.name,
      category: ELEKTRA_CATEGORY_LABELS[p.category],
      description: p.description,
    }));
  } else if (type === 'fulgur') {
    factory = FULGUR_PRESETS.map((p) => ({
      id: `f_${p.id}`,
      name: p.name,
      category: FULGUR_CATEGORY_LABELS[p.category],
      description: p.description,
    }));
  } else if (type === 'gravis') {
    factory = GRAVIS_PRESETS.map((p) => ({
      id: `f_${p.id}`,
      name: p.name,
      category: GRAVIS_CATEGORY_LABELS[p.category],
      description: p.description,
    }));
  } else if (isSuite(type)) {
    const bank = type === 'vela' ? VELA_PRESETS : presetsFor(type);
    factory = bank.map((p) => ({
      id: `f_${p.id}`,
      name: p.name,
      category: p.family,
      description: p.description || p.blurb,
    }));
  } else if (type === 'vox') {
    factory = VOX_GALLERY.map((p) => ({ id: `f_${p.id}`, name: p.name, category: galleryVoices(p) > 1 ? 'VOX groups' : 'VOX voices', description: p.blurb }));
  } else if (isOrchestra(type)) {
    const label = type === 'arco' ? 'ARCO Strings' : type === 'cornu' ? 'CORNU Brass' : 'AULOS Woodwinds';
    factory = presetsForOrchestra(type).map((p) => ({
      id: `f_${p.id}`,
      name: p.name,
      category: label,
      description: p.description,
    }));
  }
  // KERA plays loaded programs, not patches — only user snapshots apply.
  const user = userPresets(type).map((p) => ({ id: p.id, name: p.name, user: true as const }));
  return [...factory, ...user];
}

// ── Applying ─────────────────────────────────────────────────────────────────

/**
 * Apply a preset to a track INSIDE a doc mutation (call from onMutate). Writes the serialized
 * patch, preset name, track name, and keeps the owning pad's label in step. Returns true when
 * something changed. Push it to the live engine afterwards with `pushTrackPatch`.
 */
export function applyPresetToDoc(d: GrooveDoc, trackId: string, presetId: string): boolean {
  const t = d.arrangement.find((x) => x.id === trackId && x.kind === 'instrument');
  if (!t?.instrument) return false;
  const type = t.instrument.type;

  if (presetId.startsWith('u_')) {
    const stored = userPresets(type).find((p) => p.id === presetId);
    if (!stored) return false;
    t.instrument.patch = JSON.parse(JSON.stringify(stored.patch)) as Record<string, unknown>;
    if (stored.arp) t.instrument.arp = JSON.parse(JSON.stringify(stored.arp)) as Record<string, unknown>;
    if (stored.kera) t.instrument.kera = JSON.parse(JSON.stringify(stored.kera)) as Record<string, unknown>;
    t.instrument.presetName = stored.name;
    t.name = stored.name;
    restoreSavedChain(t, stored.chain);
    syncPadWithTrack(d, trackId);
    return true;
  }

  const fid = presetId.replace(/^f_/, '');
  if (type === 'onda') {
    const preset = FACTORY_PRESETS.find((p) => p.name === fid);
    if (!preset) return false;
    t.instrument.patch = serializePatch(preset);
    applyPresetNoteFx(t, preset.arp, preset.gate);
    t.instrument.presetName = preset.name;
    t.name = preset.name;
  } else if (type === 'bajo') {
    const preset = BAJO_PRESETS.find((p) => p.id === fid);
    if (!preset) return false;
    const current = deserializeBajoPatch(t.instrument.patch);
    const next = current ? applyBajoPreset(current, preset) : newBajoPatch(preset);
    t.instrument.patch = serializeBajoPatch(next) as Record<string, unknown>;
    applyPresetNoteFx(t, preset.arp);
    t.instrument.presetName = preset.name;
    t.name = preset.name;
  } else if (type === 'aura') {
    const preset = AURA_PRESETS.find((p) => p.id === fid);
    if (!preset) return false;
    const current = deserializeAuraPatch(t.instrument.patch);
    const next = current ? applyAuraPreset(current, preset) : newAuraPatch(preset);
    t.instrument.patch = serializeAuraPatch(next) as Record<string, unknown>;
    t.instrument.presetName = preset.name;
    t.name = preset.name;
  } else if (type === 'volta') {
    const preset = VOLTA_PRESETS.find((p) => p.id === fid);
    if (!preset) return false;
    const next = newVoltaPatch(preset);
    t.instrument.patch = serializeVoltaPatch(next) as Record<string, unknown>;
    applyPresetNoteFx(t, preset.arp, preset.gate);
    t.instrument.presetName = preset.name;
    t.name = preset.name;
  } else if (type === 'clavis') {
    const preset = CLAVIS_PRESETS.find((p) => p.id === fid);
    if (!preset) return false;
    const current = deserializeClavisPatch(t.instrument.patch);
    const next = current ? applyClavisPreset(current, preset) : newClavisPatch(preset);
    t.instrument.patch = serializeClavisPatch(next) as Record<string, unknown>;
    t.instrument.presetName = preset.name;
    t.name = preset.name;
  } else if (type === 'klasma') {
    const preset = KLASMA_PRESETS.find((p) => p.id === fid);
    if (!preset) return false;
    const next = t.instrument.patch ? applyKlasmaPreset(deserializeKlasmaPatch(t.instrument.patch), preset) : newKlasmaPatch(preset);
    t.instrument.patch = serializeKlasmaPatch(next) as Record<string, unknown>;
    t.instrument.presetName = preset.name;
    t.name = preset.name;
  } else if (type === 'elektra') {
    const preset = ELEKTRA_PRESETS.find((p) => p.id === fid);
    if (!preset) return false;
    const current = deserializeElektraPatch(t.instrument.patch);
    const next = current ? applyElektraPreset(current, preset) : newElektraPatch(preset);
    t.instrument.patch = serializeElektraPatch(next) as Record<string, unknown>;
    t.instrument.presetName = preset.name;
    t.name = preset.name;
  } else if (type === 'fulgur') {
    const preset = FULGUR_PRESETS.find((p) => p.id === fid);
    if (!preset) return false;
    const current = deserializeFulgurPatch(t.instrument.patch);
    const next = current ? applyFulgurPreset(current, preset) : newFulgurPatch(preset);
    t.instrument.patch = serializeFulgurPatch(next) as Record<string, unknown>;
    t.instrument.presetName = preset.name;
    t.name = preset.name;
  } else if (type === 'gravis') {
    const preset = GRAVIS_PRESETS.find((p) => p.id === fid);
    if (!preset) return false;
    const current = deserializeGravisPatch(t.instrument.patch);
    const next = current ? applyGravisPreset(current, preset) : newGravisPatch(preset);
    t.instrument.patch = serializeGravisPatch(next) as Record<string, unknown>;
    t.instrument.presetName = preset.name;
    t.name = preset.name;
  } else if (type === 'soma') {
    const preset = SOMA_PRESETS.find((p) => p.id === fid);
    if (!preset) return false;
    const current = deserializeSomaPatch(t.instrument.patch);
    const next = current ? applySomaPreset(current, preset) : newSomaPatch(preset);
    t.instrument.patch = serializeSomaPatch(next) as Record<string, unknown>;
    t.instrument.presetName = preset.name;
    t.name = preset.name;
  } else if (type === 'lyra') {
    const preset = LYRA_PRESETS.find((p) => p.id === fid);
    if (!preset) return false;
    const current = deserializeLyraPatch(t.instrument.patch);
    const next = current ? applyLyraPreset(current, preset) : newLyraPatch(preset);
    t.instrument.patch = serializeLyraPatch(next) as Record<string, unknown>;
    t.instrument.presetName = preset.name;
    t.name = preset.name;
  } else if (type === 'tonos') {
    const preset = TONOS_PRESETS.find((p) => p.id === fid);
    if (!preset) return false;
    const current = deserializeTonosPatch(t.instrument.patch);
    const next = current ? applyTonosPreset(current, preset) : newTonosPatch(preset);
    t.instrument.patch = serializeTonosPatch(next) as Record<string, unknown>;
    t.instrument.presetName = preset.name;
    t.name = preset.name;
  } else if (type === 'vox') {
    const preset = VOX_GALLERY.find((p) => p.id === fid);
    if (!preset) return false;
    const current = deserializeVoxPatch(t.instrument.patch) ?? newVoxPatch();
    t.instrument.patch = serializeVoxPatch({ ...current, presetId: preset.id, name: preset.name }) as Record<string, unknown>;
    t.instrument.presetName = preset.name;
    t.name = preset.name;
  } else if (isSuite(type)) {
    const bank = type === 'vela' ? VELA_PRESETS : presetsFor(type);
    const preset = bank.find((p) => p.id === fid);
    if (!preset) return false;
    const current = deserializeVelaPatch(t.instrument.patch);
    const next = current ? applyVelaPreset(current, preset) : newVelaPatch(preset);
    t.instrument.patch = serializeVelaPatch(next) as Record<string, unknown>;
    applyPresetNoteFx(t, preset.arp, preset.gate);
    t.instrument.presetName = preset.name;
    t.name = preset.name;
  } else if (isOrchestra(type)) {
    const preset = presetsForOrchestra(type).find((p) => p.id === fid);
    if (!preset) return false;
    const current = deserializeOrchestraPatch(type, t.instrument.patch);
    const next = current ? applyOrchestraPreset(current, preset) : newOrchestraPatch(type, preset);
    t.instrument.patch = serializeOrchestraPatch(next) as Record<string, unknown>;
    t.instrument.presetName = preset.name;
    t.name = preset.name;
  } else {
    return false; // KERA factory presets don't exist
  }
  // The preset's recording chain (an acoustic instrument gets the mic setup that suits it).
  applyPresetRecording(t, presetWords(t.instrument.type, fid, t.instrument.presetName));
  syncPadWithTrack(d, trackId);
  return true;
}

/** A factory preset's own words (name, category, description), to pick its recording chain from. */
function presetWords(type: InstrumentType, fid: string, name?: string): (string | undefined)[] {
  const bank: ReadonlyArray<{ id?: string; name?: string; category?: string; description?: string; tags?: readonly string[] }> =
    type === 'clavis' ? CLAVIS_PRESETS : type === 'soma' ? SOMA_PRESETS : type === 'lyra' ? LYRA_PRESETS : type === 'tonos' ? TONOS_PRESETS
      : type === 'fulgur' ? FULGUR_PRESETS : isOrchestra(type) ? presetsForOrchestra(type) : [];
  const p = bank.find((x) => x.id === fid);
  return [name, p?.category, p?.tags?.join(' '), p?.description];
}

/**
 * Push a track's saved patch into its LIVE engine instrument — creating the instrument first if
 * it doesn't exist yet. This is the fix for "the preset changed on screen but not in my ears":
 * the old panels wrote the doc and then poked an instrument that was often not there.
 */
export function pushTrackPatch(trackId: string): void {
  void import('./engine/BeatsEngine').then(({ BeatsEngine }) => {
    const engine = BeatsEngine.get();
    const track = engine.getDoc().arrangement.find((x) => x.id === trackId);
    if (track) void engine.reloadPatch(track);
  });
}
