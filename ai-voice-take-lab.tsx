// Chora voice take lab — the real Voice panel (AI ears on) recording into a real GrooveDoc, with the
// real piano roll showing the notes and their lyrics. Served by ai-audio-lab.vite.config.mjs:
//   http://127.0.0.1:3313/ai-voice-take-lab.html          (your microphone)
//   http://127.0.0.1:3313/ai-voice-take-lab.html?test=1       (a test singer: the Ambo verse clip + room noise
//                                                              stands in for the mic; Record plays it)
//   http://127.0.0.1:3313/ai-voice-take-lab.html?test=melody  (a synth vowel sings G3 C4 E4 G4 E4 C4 at known
//                                                              times: notes vs audio onsets checks alignment)
import '/index.css';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { newGrooveDoc, type GrooveDoc } from './services/melos/beats/grooveDoc';
import { BeatsEngine } from './services/melos/beats/engine/BeatsEngine';
import { VoicePanel } from './components/melos/beats/voice/VoicePanel';
import { PianoRoll } from './components/melos/beats/timeline/PianoRoll';

const TEST = new URLSearchParams(location.search).has('test');
const MELODY = new URLSearchParams(location.search).get('test') === 'melody';
const MELODY_NOTES = [55, 60, 64, 67, 64, 60];

// ── test singer: a fake microphone on the engine's context ──────────────────
let playTestClip: (() => Promise<number>) | null = null;
if (TEST) {
  const engine = BeatsEngine.get();
  navigator.mediaDevices.getUserMedia = async () => {
    await engine.init();
    const ctx = engine.getContext() as AudioContext;
    const dest = ctx.createMediaStreamDestination();
    // Pink-ish room noise, always on (what cleanup should take out).
    const n = ctx.sampleRate * 2, buf = ctx.createBuffer(1, n, ctx.sampleRate), x = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; b0 = 0.997 * b0 + 0.03 * w; b1 = 0.985 * b1 + 0.03 * w; b2 = 0.95 * b2 + 0.03 * w; x[i] = (b0 + b1 + b2 + w * 0.05) * 0.25; }
    const noise = ctx.createBufferSource(); noise.buffer = buf; noise.loop = true;
    const ng = ctx.createGain(); ng.gain.value = 0.05;
    noise.connect(ng).connect(dest); noise.start();
    const clip = await ctx.decodeAudioData(await (await fetch('/models/asr-selfcheck.wav')).arrayBuffer());
    if (MELODY) {
      playTestClip = async () => {
        // Sawtooth through two vowel formants ("ah"), with a soft attack: a crude but pitched singer.
        const t0 = ctx.currentTime + 0.3, f1 = ctx.createBiquadFilter(), f2 = ctx.createBiquadFilter(), g = ctx.createGain(), o = ctx.createOscillator();
        f1.type = 'bandpass'; f1.frequency.value = 800; f1.Q.value = 4; f2.type = 'bandpass'; f2.frequency.value = 1200; f2.Q.value = 5;
        o.type = 'sawtooth'; o.connect(f1); o.connect(f2); f1.connect(g); f2.connect(g); g.connect(dest); g.gain.value = 0;
        MELODY_NOTES.forEach((m, i) => {
          const a = t0 + i * 0.6;
          o.frequency.setValueAtTime(440 * 2 ** ((m - 69) / 12), a);
          g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(0.5, a + 0.02); g.gain.setValueAtTime(0.5, a + 0.48); g.gain.linearRampToValueAtTime(0, a + 0.5);
        });
        o.start(t0); o.stop(t0 + MELODY_NOTES.length * 0.6 + 0.1);
        (window as any).__melodyStartCtx = t0;
        return 0.3 + MELODY_NOTES.length * 0.6 + 0.5;
      };
      return dest.stream;
    }
    playTestClip = async () => {
      const t = ctx.currentTime + 0.3;
      for (let k = 0; k < 2; k++) { const s = ctx.createBufferSource(); s.buffer = clip; s.connect(dest); s.start(t + k * (clip.duration + 1.5)); }
      return 0.3 + 2 * clip.duration + 1.5;
    };
    return dest.stream;
  };
}

function Lab() {
  const [doc, setDoc] = useState<GrooveDoc>(() => {
    const d = newGrooveDoc('lab', 'Voice take lab');
    d.bpm = 100;
    d.arrangement.push({ id: 'lead', kind: 'instrument', name: 'Lead vocal', color: '#B84DFF', mute: true, solo: false, gainDb: 0, pan: 0, clips: [], armed: true });
    return d;
  });
  const docRef = useRef(doc);
  docRef.current = doc;
  const recording = useRef(false);
  const [rec, setRec] = useState(false);
  const [beat, setBeat] = useState(0);
  const engine = BeatsEngine.get();

  useEffect(() => { engine.loadDoc(doc); }, [doc]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setInterval(() => setBeat(engine.isRunning() ? engine.posBeats() : 0), 100); return () => clearInterval(t); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { (window as any).__take = { get doc() { return docRef.current; }, engine }; }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const mutate = useCallback((fn: (d: GrooveDoc) => void) => {
    setDoc((prev) => { const d: GrooveDoc = JSON.parse(JSON.stringify(prev)); fn(d); return d; });
  }, []);

  const stop = () => { engine.stop(); recording.current = false; setRec(false); };
  const record = async () => {
    await engine.init();
    recording.current = true; setRec(true);
    await engine.prepareInstruments();
    engine.play('song', { fromBeats: 0 });
    if (playTestClip) {
      const sec = await playTestClip();
      const t0 = (window as any).__melodyStartCtx;
      // Where each sung note really starts on the song grid (what the AI notes should match).
      if (MELODY && typeof t0 === 'number') (window as any).__melodyBeats = MELODY_NOTES.map((m, i) => [m, +engine.beatAt(t0 + i * 0.6).toFixed(3)]);
      setTimeout(stop, (sec + 1) * 1000);
    }
  };

  const lead = doc.arrangement.find((t) => t.id === 'lead')!;
  const clip = lead.clips[0];
  const vocal = doc.arrangement.find((t) => t.kind === 'audio');
  const notes = lead.clips.flatMap((c) => (c.notes ?? []).map((n) => ({ ...n, at: c.startBeats + n.startBeats })));

  return (
    <div className="p-6 flex flex-col gap-4 max-w-[1100px]">
      <div>
        <h1 className="text-xl font-black">Chora · AI voice take</h1>
        <p className="text-[12px] text-white/50">Start listening in the Voice panel (AI ears on), then Record. Notes land on “Lead vocal”, lyrics on the notes, the cleaned vocal on “Vocal take”.{TEST ? ' Test singer: the verse clip twice, over room noise.' : ''}</p>
      </div>
      <div className="flex items-center gap-3">
        {!rec
          ? <button onClick={() => { void record(); }} className="h-9 px-4 rounded-lg bg-[#D40055] font-bold text-[13px]">● Record</button>
          : <button onClick={stop} className="h-9 px-4 rounded-lg bg-white/15 font-bold text-[13px]">■ Stop</button>}
        <span className="font-mono text-[12px] text-white/60">beat {beat.toFixed(2)} · {doc.bpm} bpm</span>
        <button onClick={() => mutate((d) => { for (const t of d.arrangement) t.clips = []; d.arrangement = d.arrangement.filter((t) => t.id === 'lead'); })} className="h-8 px-3 rounded-lg border border-white/15 text-[12px] text-white/60">Clear</button>
      </div>

      <div className="grid grid-cols-2 gap-4 text-[12px]">
        <div className="rounded-xl border border-white/10 p-3">
          <div className="text-white/40 uppercase tracking-widest text-[10px] mb-2">Lead vocal · {notes.length} notes</div>
          <div data-testid="notes" className="font-mono text-[11px] leading-5 max-h-48 overflow-auto">
            {notes.map((n) => <div key={n.id}>beat {n.at.toFixed(2)} · len {n.lengthBeats.toFixed(2)} · midi {n.key} · vel {n.vel}{n.lyric ? ` · “${n.lyric}”` : ''}</div>)}
          </div>
        </div>
        <div className="rounded-xl border border-white/10 p-3">
          <div className="text-white/40 uppercase tracking-widest text-[10px] mb-2">{vocal ? vocal.name : 'Vocal take'} · {vocal?.clips.length ?? 0} clips</div>
          <div data-testid="audio" className="font-mono text-[11px] leading-5">
            {vocal?.clips.map((c) => <div key={c.id}>beat {c.startBeats.toFixed(2)} · {c.audio?.durationSec.toFixed(2)} s · {c.audio?.name} · {c.audio?.origin?.input}</div>)}
          </div>
        </div>
      </div>

      {clip && (
        <div className="relative h-[640px] rounded-xl overflow-hidden border border-white/10">
          <PianoRoll doc={doc} trackId="lead" clip={clip} beats={beat} running={rec} playMode="song" onMutate={mutate} onClose={() => {}} />
        </div>
      )}

      <VoicePanel doc={doc} mutate={mutate} isRecording={() => recording.current} onClose={() => {}} />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Lab />);
