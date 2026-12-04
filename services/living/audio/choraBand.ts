// The books' music and tapped notes played on Plajah Chora instruments (the same WASM engine as the studio). Each book
// instrument name maps to a Chora factory preset. Anything unmapped, still loading or unable to load is left to the small
// synth in instruments.ts, so a page is never silent while waiting.

import type { Instrument as ChoraInstrument } from '../../melos/beats/engine/InstrumentHost';
import type { InstrumentType } from '../../melos/beats/grooveDoc';

export interface ChoraVoice { engine: InstrumentType; preset: string; level: number }

/** book instrument -> Chora preset; `level` trims it to sit with the other book sounds */
export const CHORA_VOICES: Record<string, ChoraVoice> = {
  musicbox: { engine: 'clavis', preset: 'Parisian Orchestral Celesta', level: 2 },
  harp: { engine: 'lyra', preset: 'Concert Harp', level: 1.9 },
  'felt-piano': { engine: 'lyra', preset: 'Felt Piano', level: 2 },
  pluck: { engine: 'lyra', preset: 'Nylon Classical', level: 2.3 },
  bass: { engine: 'lyra', preset: 'Pizzicato Strings', level: 1.6 },
  flute: { engine: 'aulos', preset: 'Concert Flute', level: 4 },
  pad: { engine: 'arco', preset: 'Sul Tasto Film Strings', level: 4 },
};

export interface ChoraBand {
  /** load the instruments these names need (once each) */
  prepare(ids: Iterable<string>): void;
  /** false if this name is not ready on Chora: the caller plays it instead */
  play(id: string, midi: number, time: number, durSec: number, velocity: number, gain: number): boolean;
  /** silence everything, sounding or scheduled */
  stop(): void;
  dispose(): void;
}

interface Slot { instrument: ChoraInstrument | null; trim: GainNode | null }

async function load(ctx: BaseAudioContext, voice: ChoraVoice): Promise<ChoraInstrument> {
  const [{ Instrument }, { getAuditionCatalog, buildAuditionTrack }] = await Promise.all([
    import('../../melos/beats/engine/InstrumentHost'),
    import('../../melos/beats/presetAuditionCatalog'),
  ]);
  const item = getAuditionCatalog().find((p) => p.engine === voice.engine && p.name === voice.preset);
  if (!item) throw new Error(`no Chora preset "${voice.preset}" on ${voice.engine}`);
  const patch = buildAuditionTrack(item).instrument?.patch;
  if (!patch) throw new Error(`Chora preset "${voice.preset}" has no patch`);
  const instrument = await Instrument.create(ctx);
  if (voice.engine === 'lyra') {
    const m = await import('../../melos/instruments/lyra/patch');
    const p = m.deserializeLyraPatch(patch); if (p) m.applyLyraPatch(instrument, p);
  } else if (voice.engine === 'clavis') {
    const m = await import('../../melos/instruments/clavis/patch');
    const p = m.deserializeClavisPatch(patch); if (p) m.applyClavisPatch(instrument, p);
  } else if (voice.engine === 'arco' || voice.engine === 'aulos') {
    const m = await import('../../melos/instruments/orchestra/patch');
    const p = m.deserializeOrchestraPatch(voice.engine, patch); if (p) m.applyOrchestraPatch(instrument, p);
  } else throw new Error(`no patch loader for ${voice.engine}`);
  await instrument.flush();
  return instrument;
}

export function createChoraBand(ctx: AudioContext, destinations: AudioNode[]): ChoraBand {
  const slots = new Map<string, Slot>();
  let disposed = false;
  return {
    prepare(ids) {
      if (disposed || !ctx.audioWorklet) return;
      for (const id of ids) {
        const voice = CHORA_VOICES[id];
        if (!voice || slots.has(id)) continue;
        const slot: Slot = { instrument: null, trim: null };
        slots.set(id, slot);
        void load(ctx, voice).then((instrument) => {
          if (disposed) { instrument.dispose(); return; }
          slot.trim = ctx.createGain();
          instrument.output.connect(slot.trim);
          for (const d of destinations) slot.trim.connect(d);
          slot.instrument = instrument;
        }).catch((e) => console.warn(`[living-audio] Chora ${id} unavailable, using the built-in sound`, e));
      }
    },
    play(id, midi, time, durSec, velocity, gain) {
      const slot = slots.get(id);
      if (!slot?.instrument || !slot.trim) return false;
      const t = Math.max(ctx.currentTime, time);
      // loudness of a part is set on the instrument's output; the touch (velocity) shapes the tone
      slot.trim.gain.setValueAtTime(CHORA_VOICES[id].level * gain, t);
      const voiceId = slot.instrument.noteOn(midi, Math.max(0.05, Math.min(1, velocity)), t, ctx.currentTime, ctx.sampleRate);
      slot.instrument.noteOffAt(voiceId, t + Math.max(0.05, durSec));
      return true;
    },
    stop() { for (const s of slots.values()) s.instrument?.allNotesOff(true); },
    dispose() {
      disposed = true;
      for (const s of slots.values()) { s.instrument?.dispose(); try { s.trim?.disconnect(); } catch { /* gone */ } }
      slots.clear();
    },
  };
}
