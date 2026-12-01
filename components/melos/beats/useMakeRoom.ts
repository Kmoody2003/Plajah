// useMakeRoom — Chora tells Plajah Make what it knows (key, tempo, song name), so Alt+Space and "Make with
// Aria" plan in the song's key and tempo, and music Make returns lands on a new audio track.
import { useEffect, useRef } from 'react';
import { registerMakeRoom } from '../../../services/make/open';
import type { MakeOutput } from '../../../services/make/types';
import { docKey, keyLabel } from '../../../services/melos/beats/songKey';
import { grooveUid } from '../../../services/melos/beats/grooveDoc';
import { BeatsEngine } from '../../../services/melos/beats/engine/BeatsEngine';
import { ingestSample, backupToLocker } from '../../../services/melos/beats/sampleStore';
import type { GrooveDoc } from '../../../services/melos/beats/grooveDoc';

type Mutate = (fn: (d: GrooveDoc) => void) => void;

/** Put audio results on new tracks at the start of the song. Images/video are ignored here. */
export async function placeMakeAudio(outs: MakeOutput[], doc: GrooveDoc, mutate: Mutate): Promise<number> {
  const audio = outs.filter(o => o.mime.startsWith('audio'));
  if (!audio.length) return 0;
  const engine = BeatsEngine.get(); await engine.init();
  const ctx = engine.getContext(); if (!ctx) return 0;
  const spb = 60 / (doc.bpm || 120);
  let placed = 0;
  for (const [i, o] of audio.entries()) {
    const blob = await (await fetch(o.url)).blob();
    const name = `Make ${i + 1}`;
    const r = await ingestSample(blob, name, ctx); if (!r) continue;
    engine.setSampleBuffer(r.ref.key, r.buffer); void backupToLocker(r.ref);
    mutate(d => {
      d.arrangement.push({
        id: grooveUid(), kind: 'audio', name, color: '#C4B5FD', mute: false, solo: false, gainDb: 0, pan: 0,
        clips: [{ id: grooveUid(), startBeats: 0, lengthBeats: Math.max(1, Math.round((r.buffer.duration / spb) * 4) / 4), audio: { sampleKey: r.ref.key, name, offsetSec: 0, gainDb: 0, durationSec: r.buffer.duration } }],
      } as GrooveDoc['arrangement'][number]);
    });
    placed++;
  }
  return placed;
}

export function useMakeRoom(doc: GrooveDoc, mutate: Mutate) {
  const live = useRef({ doc, mutate }); live.current = { doc, mutate };
  const key = docKey(doc);
  const keyText = key ? keyLabel(key) : undefined;
  useEffect(() => {
    registerMakeRoom({
      context: { source: 'chora', label: `Chora · ${doc.name || 'Untitled song'}`, key: keyText, bpm: doc.bpm, bars: 8, placeTarget: 'a new audio track' },
      surface: 'bar',
      useLabel: 'Add to song',
      onUse: async outs => { await placeMakeAudio(outs, live.current.doc, live.current.mutate); },
    });
  }, [doc.name, doc.bpm, keyText]);
}
