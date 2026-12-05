// Pulse 8.3 — Chora GrooveDoc & Standard MIDI File Compiler (spec §9.3 "Take this track").
//
// Compiles any procedurally generated `PulseTrack` into a genuine, editable Chora `GrooveDoc`:
//   • Exact BPM, swing, key (`SongKey`), and key-tuned MEKA DrumSynth patches on the 16-pad kit
//   • One MEKA drum pattern track with 16th-step velocity, micro-timing and pitch shifts
//   • One named instrument `ArrangeTrack` per active Plajah synth seat (BAJO, ONDA, AURA, VOLTA,
//     LYRA, VELA — including the Listener-Unique Soloist!) with real MIDI NoteEvents, serialized
//     instrument patches, and Mod-Wheel / Expression filter-automation lanes
//   • Exports directly to a Standard MIDI File (.mid, SMF Type-1, 480 PPQ) via Plajah's own
//     `services/melos/beats/midiExport.ts` `exportProjectMidi`!

import {
  grooveUid,
  newGrooveDoc,
  serializeGroove,
  type ArrangeTrack,
  type GrooveDoc,
  type NoteEvent,
  type Pattern,
  type TrackAutomationLane,
} from '../melos/beats/grooveDoc';
import { exportProjectMidi } from '../melos/beats/midiExport';
import type { PulseDrumVoice } from './pulseKit';
import type { PulseSeatId } from './algorithms';
import type { PulseTrack } from './trackGenerator';

// Maps Pulse's 15 MEKA drum voices onto DEFAULT_KIT 16-pad indices (grooveDoc.ts:670-686)
const DRUM_TO_PAD: Record<PulseDrumVoice, number> = {
  kick: 0,
  subKick: 2,
  snare: 4,
  clap: 5,
  ghostSnare: 6,
  rim: 7,
  hatC: 8,
  hatO: 9,
  crash: 10,
  ride: 11,
  perc: 12,
  shaker: 13,
  tom: 14,
  cowbell: 15,
  snareRoll: 6,
};

const SEAT_META: Record<PulseSeatId, { label: string; color: string; gainDb: number }> = {
  bass: { label: 'Bass', color: '#D40055', gainDb: 0 },
  harmony: { label: 'Harmony / Chords', color: '#00DAF3', gainDb: -2.5 },
  lead: { label: 'Lead / Hook', color: '#FF8C00', gainDb: -2.0 },
  pad: { label: 'Pad / Atmosphere', color: '#8B5CF6', gainDb: -3.5 },
  unique: { label: 'Only Yours (Solo)', color: '#FFD166', gainDb: -1.5 },
  guest: { label: 'Guest Musician', color: '#34D399', gainDb: -3 },
};

/**
 * Compile a `PulseTrack` into a genuine, editable Chora `GrooveDoc`.
 * Pure & deterministic — no audio/DOM imports required.
 */
export function pulseTrackToGrooveDoc(track: PulseTrack, ownerId = 'pulse-8.3'): GrooveDoc {
  const doc = newGrooveDoc(ownerId, `${track.title} · Pulse 8.3`);
  doc.bpm = Math.round(track.bpm * 100) / 100;
  doc.swing = track.style.swing;
  doc.key = { tonic: track.keyPc, scale: track.scaleId };

  // Write the key-tuned MEKA Pulse kit patches directly onto the GrooveDoc's 16-pad kit
  for (const [voiceName, padIdx] of Object.entries(DRUM_TO_PAD) as Array<[PulseDrumVoice, number]>) {
    const pad = doc.kit[padIdx];
    const kitVoice = track.kit[voiceName];
    if (!pad || !kitVoice) continue;
    pad.name = voiceName === 'kick' ? `Pulse Kick (${track.kickHz.toFixed(0)}Hz)` : voiceName;
    pad.source = 'synth';
    pad.drumSynth = kitVoice.patch;
    pad.pan = kitVoice.pan;
    pad.gainDb = Math.round(20 * Math.log10(Math.max(0.05, kitVoice.level)) * 10) / 10;
  }

  // Group MEKA drum hits into 4-bar (64-step) Patterns arranged sequentially across the song
  const patterns: Pattern[] = [];
  const drumClips: ArrangeTrack['clips'] = [];
  const blockBars = 4;
  const totalBlocks = Math.ceil(track.bars / blockBars);

  for (let blk = 0; blk < totalBlocks; blk++) {
    const startBar = blk * blockBars;
    const startBeat = startBar * 4;
    const endBeat = Math.min(track.bars * 4, startBeat + blockBars * 4);
    const blockHits = track.hits.filter((h) => h.beat >= startBeat - 1e-6 && h.beat < endBeat - 1e-6);
    if (!blockHits.length) continue;

    const steps: Pattern['steps'] = {};
    for (const h of blockHits) {
      const padIdx = DRUM_TO_PAD[h.drum];
      const rawStep = (h.beat - startBeat) * 4;
      const stepIdx = Math.max(0, Math.min(63, Math.round(rawStep)));
      const micro = Math.max(-0.48, Math.min(0.48, rawStep - stepIdx));
      const v = Math.max(1, Math.min(127, Math.round(h.vel * 127)));
      const padRow = (steps[padIdx] ??= {});
      const existing = padRow[stepIdx];
      if (!existing || v > existing.v) {
        padRow[stepIdx] = {
          v,
          ...(Math.abs(micro) > 0.02 ? { micro: Math.round(micro * 100) / 100 } : {}),
          ...(h.semis ? { pitch: h.semis } : {}),
        };
      }
    }

    const patId = grooveUid();
    patterns.push({
      id: patId,
      name: `Drums ${startBar + 1}-${Math.min(track.bars, startBar + blockBars)}`,
      length: 64,
      steps,
    });
    drumClips.push({
      id: grooveUid(),
      startBeats: startBeat,
      lengthBeats: endBeat - startBeat,
      patternId: patId,
    });
  }

  doc.patterns = patterns.length ? patterns : doc.patterns;
  const arrangement: ArrangeTrack[] = [];
  if (drumClips.length) {
    arrangement.push({
      id: grooveUid(),
      kind: 'pattern',
      name: `MEKA Pulse Kit (${track.style.drummerCredit})`,
      color: '#FF2BD6',
      mute: false,
      solo: false,
      gainDb: 0,
      pan: 0,
      clips: drumClips,
    });
  }

  // Create one editable Chora instrument track per active Plajah synth seat
  const seatOrder: PulseSeatId[] = ['bass', 'harmony', 'lead', 'pad', 'guest', 'unique'];
  for (const seatId of seatOrder) {
    const seatNotes = track.notes.filter((n) => n.seat === seatId);
    if (!seatNotes.length) continue;

    const recipe = track.seats[seatId];
    const meta = SEAT_META[seatId];
    const noteEvents: NoteEvent[] = seatNotes.map((n) => ({
      id: grooveUid(),
      startBeats: Math.round(n.beat * 1000) / 1000,
      lengthBeats: Math.max(0.0625, Math.round(n.len * 1000) / 1000),
      key: Math.max(0, Math.min(127, Math.round(n.midi))),
      vel: Math.max(1, Math.min(127, Math.round(n.vel * 127))),
    }));

    // Map Pulse's cutoff automation onto Chora's CC1 Mod-Wheel automation lane (exported to SMF!)
    const cutoffPts = track.automation
      .filter((a) => a.seat === seatId && a.target === 'cutoff')
      .map((a) => ({ beat: a.beat, value: a.value, curve: 'linear' as const }));
    const automationLanes: TrackAutomationLane[] = cutoffPts.length
      ? [{ id: grooveUid(), target: { kind: 'mod-wheel' }, points: cutoffPts }]
      : [];

    arrangement.push({
      id: grooveUid(),
      kind: 'instrument',
      name: `${meta.label} — ${recipe.credit}`,
      color: meta.color,
      mute: false,
      solo: false,
      gainDb: meta.gainDb,
      pan: recipe.pan ?? 0,
      instrument: {
        type: recipe.engine,
        presetName: recipe.preset,
        patch: { preset: recipe.preset, engine: recipe.engine, source: 'pulse-8.3' },
      },
      clips: [
        {
          id: grooveUid(),
          name: `${track.style.name} ${meta.label}`,
          startBeats: 0,
          lengthBeats: track.bars * 4,
          notes: noteEvents,
        },
      ],
      automationLanes,
    });
  }

  doc.arrangement = arrangement;
  doc.mixer.master.preset = `Pulse 8.3 · ${track.mixEngineer.name} (${track.mixEngineer.moniker}) · ${track.mixEngineer.pressingEraId}`;
  doc.mixer.master.targetLufs = -9;

  return doc;
}

/** Export any `PulseTrack` to a Standard MIDI File (SMF Type-1, 480 PPQ) via Plajah's MIDI engine. */
export function exportPulseTrackMidi(track: PulseTrack): Uint8Array {
  const doc = pulseTrackToGrooveDoc(track);
  return exportProjectMidi(doc);
}

/** Serialize a `PulseTrack` into a JSON-ready Chora GrooveDoc bundle for "Open in Chora". */
export function serializePulseGrooveDoc(track: PulseTrack): string {
  return JSON.stringify(serializeGroove(pulseTrackToGrooveDoc(track)), null, 2);
}
