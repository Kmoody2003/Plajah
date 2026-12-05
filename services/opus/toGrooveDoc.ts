// Opus 8.4 — Export any OpusScore (Masterwork, Device Symphony, or User Symphony)
// directly to a Chora `GrooveDoc` or Standard MIDI File (SMF Type-1 `.mid`).

import {
  grooveUid,
  newGrooveDoc,
  serializeGroove,
  type ArrangeTrack,
  type GrooveDoc,
  type InstrumentType,
  type NoteEvent,
} from '../melos/beats/grooveDoc';
import { exportProjectMidi } from '../melos/beats/midiExport';
import { OPUS_RIGS } from './orchestraRigs';
import type { OpusRigId, OpusScore } from './types';

function rigToGrooveInstrument(rigId: OpusRigId): InstrumentType {
  const eng = OPUS_RIGS[rigId].engine;
  if (eng === 'arco' || eng === 'aulos' || eng === 'cornu' || eng === 'clavis' || eng === 'lyra' || eng === 'tonos' || eng === 'soma') {
    return eng;
  }
  if (eng === 'metallon' || eng === 'bandstand') return 'soma';
  if (eng === 'chorus') return 'vela';
  return 'clavis';
}

const SECTION_COLORS: Record<string, string> = {
  strings: '#D4A857',
  woodwinds: '#5BB5A2',
  brass: '#E07A5F',
  keyboard: '#C5B4E3',
  plucked: '#E8C58E',
  percussion: '#C85A53',
};

/**
 * Compile any `OpusScore` into a full multi-track Chora `GrooveDoc` so a listener can open
 * their Device Symphony, User Symphony, or Masterwork directly inside Chora Studio.
 */
export function opusScoreToGrooveDoc(score: OpusScore, ownerId = 'opus-8.4'): GrooveDoc {
  const title = score.catalogue ? `${score.title} (${score.catalogue})` : score.title;
  const doc = newGrooveDoc(ownerId, `${title} · Opus 8.4`);
  const baseBpm = Math.max(40, Math.min(200, Math.round(score.movements[0]?.bpm ?? 96)));
  const spb = 60 / baseBpm;
  doc.bpm = baseBpm;
  doc.swing = 0;
  doc.key = { tonic: score.keyPc, scale: score.mode === 'minor' ? 'minor' : 'major' };
  const [num, den] = score.movements[0]?.timeSignature ?? [4, 4];
  if (num !== 4 || den !== 4) {
    doc.meter = [{ bar: 0, num, den }];
  }

  // Group events by orchestral chair
  const byRig = new Map<OpusRigId, NoteEvent[]>();
  for (const ev of score.events) {
    let list = byRig.get(ev.rig);
    if (!list) {
      list = [];
      byRig.set(ev.rig, list);
    }
    list.push({
      id: grooveUid(),
      startBeats: Math.max(0, Math.round((ev.at / spb) * 1000) / 1000),
      lengthBeats: Math.max(0.08, Math.round((ev.holdSec / spb) * 1000) / 1000),
      key: Math.max(0, Math.min(127, Math.round(ev.note))),
      vel: Math.max(1, Math.min(127, Math.round(ev.velocity * 127))),
    });
  }

  const totalBeats = Math.max(16, Math.ceil(score.durationSec / spb / 4) * 4);
  const arrangement: ArrangeTrack[] = [];

  for (const [rigId, notes] of byRig.entries()) {
    const spec = OPUS_RIGS[rigId];
    const engine = rigToGrooveInstrument(rigId);
    const gainDb = Math.round(20 * Math.log10(Math.max(0.05, spec.gain * 0.85)) * 10) / 10;
    arrangement.push({
      id: grooveUid(),
      name: spec.name,
      kind: 'instrument',
      color: SECTION_COLORS[spec.section] ?? '#D4A857',
      instrument: {
        type: engine,
        presetName: spec.name,
        patch: {
          preset: spec.name,
          engine,
          rigId,
          source: 'opus-8.4',
        },
      },
      gainDb,
      pan: Math.max(-1, Math.min(1, spec.stageX * 0.7)),
      mute: false,
      solo: false,
      position: [spec.stageX * 6, 1.2, spec.stageDepth * 10],
      clips: [
        {
          id: grooveUid(),
          startBeats: 0,
          lengthBeats: totalBeats,
          name: `${spec.name} · ${score.title}`,
          notes,
        },
      ],
    });
  }

  doc.arrangement = arrangement;
  doc.mixer.master.preset = `Opus 8.4 · ${score.venue}`;
  doc.mixer.master.targetLufs = -16;
  return doc;
}

/** Export any `OpusScore` to Standard MIDI File (SMF Type-1 `.mid`) bytes. */
export function exportOpusScoreMidi(score: OpusScore): Uint8Array {
  return exportProjectMidi(opusScoreToGrooveDoc(score));
}

/** Serialize an `OpusScore` into a JSON-ready Chora GrooveDoc bundle for "Open in Chora". */
export function serializeOpusGrooveDoc(score: OpusScore): string {
  return JSON.stringify(serializeGroove(opusScoreToGrooveDoc(score)), null, 2);
}
