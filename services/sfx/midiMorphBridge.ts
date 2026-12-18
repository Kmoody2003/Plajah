/**
 * services/sfx/midiMorphBridge.ts — Zero-Setup Hardware MIDI Auto-Mapping Bridge for
 * Plajah Sound Studio Morph & Warp 3D.
 *
 * Connects directly to Plajah's shared low-latency WebMIDI architecture:
 *   - `services/melos/midiInput.ts` (hot-plug singleton + device detection)
 *   - `services/melos/midiMap.ts`   (Maschine, Komplete Kontrol, Maschine Jam, Launchkey,
 *                                    Akai MPK, Arturia KeyLab, Korg, Roland, M-Audio, generic)
 *   - `services/melos/midiLearn.ts` (persistent 1-click MIDI Learn)
 *
 * Pure routing helpers (`routeMidiToMorph`, `applyMorphKnobValue`) are 100% Node-testable.
 */

import {
  ensureMidi,
  midiStatus,
  subscribeMidi,
  type BeatsMidiEvent,
  type MidiDeviceInfo,
} from '../melos/midiInput';
import {
  deviceCapabilities,
  deviceLabel,
  mapMidiEvent,
  resetAutoKnobBanks,
} from '../melos/midiMap';
import {
  beginLearn,
  cancelLearn,
  getBindings,
  isLearning,
  learnedAction,
} from '../melos/midiLearn';
import type { MorphWarpConfig } from './morphWarpEngine';

export interface MorphKnobSpec {
  index: number;
  id:
    | 'morphDepth'
    | 'evolveRate'
    | 'theoryDisobey'
    | 'spatialSpeed'
    | 'spatialAzimuth'
    | 'spatialElevation'
    | 'textureDensity'
    | 'wildnessAndRoom';
  label: string;
  defaultCcLabel: string;
  accent: string;
}

export const MORPH_MIDI_KNOBS: MorphKnobSpec[] = [
  { index: 0, id: 'morphDepth',       label: 'Morph Depth',      defaultCcLabel: 'CC 14', accent: '#FF8C00' },
  { index: 1, id: 'evolveRate',       label: 'Evolve Speed',     defaultCcLabel: 'CC 15', accent: '#FF8C00' },
  { index: 2, id: 'theoryDisobey',    label: 'Theory Obey↔Wild', defaultCcLabel: 'CC 16', accent: '#D40055' },
  { index: 3, id: 'spatialSpeed',     label: '3D Orbit Speed',   defaultCcLabel: 'CC 17', accent: '#00DAF3' },
  { index: 4, id: 'spatialAzimuth',   label: '3D Azimuth',       defaultCcLabel: 'CC 18', accent: '#00DAF3' },
  { index: 5, id: 'spatialElevation', label: '3D Elevation',     defaultCcLabel: 'CC 19', accent: '#00DAF3' },
  { index: 6, id: 'textureDensity',   label: 'Spectral / Grain', defaultCcLabel: 'CC 20', accent: '#D0BCFF' },
  { index: 7, id: 'wildnessAndRoom',  label: 'Fold & 3D Space',  defaultCcLabel: 'CC 21', accent: '#06D6A0' },
];

export type MorphMidiCommand =
  | { kind: 'noteOn'; note: number; velocity: number; deviceName: string }
  | { kind: 'noteOff'; note: number; deviceName: string }
  | { kind: 'knob'; index: number; value: number; deviceName: string }
  | { kind: 'expressionSurge'; value: number; deviceName: string }
  | { kind: 'pitchBend'; value: number; deviceName: string }
  | { kind: 'latch'; on: boolean; deviceName: string }
  | { kind: 'learned'; deviceName: string }
  | null;

/**
 * Pure deterministic translator from any `BeatsMidiEvent` (Keyboard, Pad Grid,
 * Maschine, Komplete Kontrol, Akai MPK, Launchkey, KeyLab, generic USB-MIDI)
 * into a Morph & Warp 3D performance command.
 */
export function routeMidiToMorph(e: BeatsMidiEvent): MorphMidiCommand {
  const learned = learnedAction(e);
  if (learned === 'captured') {
    return { kind: 'learned', deviceName: e.deviceName };
  }
  const action = learned !== undefined ? learned : mapMidiEvent(e, true, true);
  if (!action) return null;

  switch (action.kind) {
    case 'note':
      return { kind: 'noteOn', note: action.note, velocity: action.velocity / 127, deviceName: e.deviceName };
    case 'noteOff':
      return { kind: 'noteOff', note: action.note, deviceName: e.deviceName };
    case 'pad':
      return { kind: 'noteOn', note: 48 + action.pad, velocity: action.velocity / 127, deviceName: e.deviceName };
    case 'padOff':
      return { kind: 'noteOff', note: 48 + action.pad, deviceName: e.deviceName };
    case 'macro':
      return { kind: 'knob', index: action.index, value: Math.max(0, Math.min(1, action.value)), deviceName: e.deviceName };
    case 'modWheel':
      return { kind: 'expressionSurge', value: Math.max(0, Math.min(1, action.value)), deviceName: e.deviceName };
    case 'pitchBend':
      return { kind: 'pitchBend', value: Math.max(-1, Math.min(1, action.value)), deviceName: e.deviceName };
    case 'sustain':
      return { kind: 'latch', on: action.on, deviceName: e.deviceName };
    default:
      return null;
  }
}

/** Read current normalized (0..1) value of one of the 8 auto-mapped Morph hardware knobs. */
export function readMorphKnobValue(cfg: MorphWarpConfig, index: number): number {
  switch (index) {
    case 0: return cfg.evolution.morphDepth;
    case 1: return cfg.evolution.evolveRate;
    case 2: return cfg.theory.disobey;
    case 3: return cfg.spatial.speed;
    case 4: return (((cfg.spatial.azDeg + 180) % 360) + 360) % 360 / 360;
    case 5: return (cfg.spatial.elDeg + 60) / 150;
    case 6: return cfg.evolution.textureDensity;
    case 7: return cfg.evolution.wildness;
    default: return 0.5;
  }
}

/** Apply an incoming 0..1 knob twist cleanly to `MorphWarpConfig` (immutable update). */
export function applyMorphKnobValue(cfg: MorphWarpConfig, index: number, value01: number): MorphWarpConfig {
  const v = Math.max(0, Math.min(1, value01));
  switch (index) {
    case 0:
      return { ...cfg, evolution: { ...cfg.evolution, morphDepth: v } };
    case 1:
      return { ...cfg, evolution: { ...cfg.evolution, evolveRate: v } };
    case 2:
      return { ...cfg, theory: { ...cfg.theory, disobey: v } };
    case 3:
      return { ...cfg, spatial: { ...cfg.spatial, speed: v } };
    case 4:
      return { ...cfg, spatial: { ...cfg.spatial, azDeg: Math.round(v * 360 - 180) } };
    case 5:
      return { ...cfg, spatial: { ...cfg.spatial, elDeg: Math.round(v * 150 - 60) } };
    case 6:
      return { ...cfg, evolution: { ...cfg.evolution, textureDensity: v } };
    case 7:
      return {
        ...cfg,
        evolution: { ...cfg.evolution, wildness: v },
        spatial: { ...cfg.spatial, roomWet: Math.min(0.82, 0.14 + v * 0.62) },
      };
    default:
      return cfg;
  }
}

export function subscribeMorphMidi(handler: (cmd: MorphMidiCommand, raw: BeatsMidiEvent) => void): () => void {
  ensureMidi();
  return subscribeMidi((ev) => {
    const cmd = routeMidiToMorph(ev);
    if (cmd) handler(cmd, ev);
  });
}

export function getMorphMidiHardwareSummary(): {
  supported: boolean;
  connected: Array<MidiDeviceInfo & { label: string; capabilities: string }>;
  learnedKnobCount: number;
} {
  const st = midiStatus();
  const learnedKnobCount = getBindings().filter((b) => b.target.kind === 'macro').length;
  return {
    supported: st.supported,
    connected: st.connected.map((d) => ({
      ...d,
      label: deviceLabel(d.type),
      capabilities: deviceCapabilities(d.type),
    })),
    learnedKnobCount,
  };
}

export function armMorphKnobLearn(knobIndex: number): void {
  beginLearn({ kind: 'macro', index: knobIndex });
}

export function cancelMorphMidiLearn(): void {
  cancelLearn();
}

export function getLearningMorphKnobIndex(): number | null {
  const cur = isLearning();
  return cur && cur.kind === 'macro' ? cur.index : null;
}

export { ensureMidi, resetAutoKnobBanks };
