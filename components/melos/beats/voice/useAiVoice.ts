// AI ears for the Voice panel. One mic feeds both halves:
//   • the quick YIN tracker (VoiceCapture) keeps playing the armed synth with no extra latency;
//   • the AI layer (services/melos/aiAudio) does the recording: Basic Pitch notes, Whisper lyrics
//     and GTCRN cleanup, each on the best device (NPU → GPU → CPU) in its own worker.
//
// While record is armed and the transport runs, each AI note lands on the armed track where it was
// sung (TakeClock maps the capture clock to song beats, even for notes that arrive after Stop),
// lyrics land on those notes as Whisper finishes each phrase, and the vocal itself — cleaned when
// cleanup is on — becomes an audio clip on a "Vocal take" track. One pass is one undo step.

import { useEffect, useRef, useState } from 'react';
import type { GrooveDoc } from '../../../../services/melos/beats/grooveDoc';
import { grooveUid } from '../../../../services/melos/beats/grooveDoc';
import { BeatsEngine } from '../../../../services/melos/beats/engine/BeatsEngine';
import { ingestSample } from '../../../../services/melos/beats/sampleStore';
import { audioPeaks } from '../../../../services/melos/beats/jamLink';
import { audioLengthBeats } from '../../../../services/melos/beats/clipEdit';
import { songTime } from '../../../../services/melos/beats/tempoMap';
import { encodeWavFloat } from '../../../../services/melos/beats/mixerLink/takeImport';
import type { AiAudioSession, AiRole, LyricLine, RoleStatus } from '../../../../services/melos/aiAudio/aiAudioHost';
import { AudioTakeBuffer, TakeClock, applyLyrics, writeAiNote } from '../../../../services/melos/aiAudio/choraTake';

export interface AiVoiceRoles { notes: boolean; lyrics: boolean; clean: boolean; recordAudio: boolean }

type Mutate = (fn: (d: GrooveDoc) => void, opts?: { coalesce?: string }) => void;

interface Pass {
  key: string;            // undo coalesce key
  trackId: string | null; // armed instrument track at the start of the pass
  clock: TakeClock;
  start: number;          // ctx time
  end: number | null;
  ids: Map<number, string>; // AI note id → doc note id
}

const TICK_MS = 40;
const AUDIO_SETTLE_MS = 700; // cleaned audio trails the mic by the model latency + worker queue

export function useAiVoice(o: {
  roles: AiVoiceRoles;
  doc: GrooveDoc;
  mutate: Mutate;
  isRecording: () => boolean;
  toKey: (midi: number) => number;
}) {
  const live = useRef(o);
  live.current = o;
  const [active, setActive] = useState(false);
  const [status, setStatus] = useState<Record<AiRole, RoleStatus> | null>(null);
  const [cleanDb, setCleanDb] = useState<number | null>(null);
  const [lastLine, setLastLine] = useState('');
  const [taken, setTaken] = useState({ notes: 0, words: 0, clips: 0 });
  const [error, setError] = useState('');

  const s = useRef<{
    session: AiAudioSession; stream: MediaStream; src: AudioNode; ctx: AudioContext;
    timer: ReturnType<typeof setInterval>; passes: Pass[]; audio: AudioTakeBuffer | null;
    cleanLatSec: number; vocalTrack: string | null; roles: AiVoiceRoles;
  } | null>(null);

  const engine = BeatsEngine.get();

  /** Mic → analyser lag, as VoiceCapture estimates it. */
  const inputLat = (ctx: AudioContext) => Math.min(0.06, ((ctx as unknown as { baseLatency?: number }).baseLatency ?? 0.01) + 0.01);
  /** Capture-clock seconds → the context time the sound was made. */
  const ctxOf = (sec: number) => {
    const c = s.current!;
    return c.session.originCtxTime + sec - inputLat(c.ctx) - (c.roles.clean ? c.cleanLatSec : 0);
  };
  const passAt = (t: number) => s.current?.passes.find((p) => t >= p.start - 0.05 && (p.end == null || t <= p.end + 0.05)) ?? null;

  const tick = () => {
    const c = s.current;
    if (!c) return;
    const rec = live.current.isRecording() && engine.isRunning();
    const open = c.passes.find((p) => p.end == null);
    const now = c.ctx.currentTime;
    if (rec) {
      if (!open) {
        const bpm = songTime(live.current.doc).tempo.bpmAt(Math.max(0, engine.beatAt(now))) || 120;
        c.passes.push({ key: `ai-voice:${Date.now()}`, trackId: engine.armedTrack()?.id ?? null, clock: new TakeClock(bpm / 60), start: now, end: null, ids: new Map() });
        if (c.passes.length > 4) c.passes.shift();
      }
      c.passes[c.passes.length - 1].clock.mark(now, engine.beatAt(now));
    } else if (open) {
      open.end = now;
      if (c.roles.recordAudio) { const p = open; setTimeout(() => { void cutAudio(p); }, AUDIO_SETTLE_MS); }
    }
  };

  async function cutAudio(p: Pass): Promise<void> {
    const c = s.current;
    if (!c?.audio || p.end == null || !Number.isFinite(c.session.originCtxTime)) return;
    const sr = c.ctx.sampleRate;
    const idx = (t: number) => Math.round((t - c.session.originCtxTime + inputLat(c.ctx) + (c.roles.clean ? c.cleanLatSec : 0)) * sr);
    const from = idx(p.start), to = idx(p.end);
    const pcm = c.audio.slice(from, to);
    c.audio.dropBefore(from);
    let peak = 0; for (let i = 0; i < pcm.length; i++) { const a = Math.abs(pcm[i]); if (a > peak) peak = a; }
    if (pcm.length < sr * 0.25 || peak < 1e-3) return; // nothing sung
    const name = c.roles.clean ? 'Vocal (AI clean)' : 'Vocal';
    const res = await ingestSample(new Blob([encodeWavFloat([pcm], sr)], { type: 'audio/wav' }), name, c.ctx);
    if (!res) return;
    engine.setSampleBuffer(res.ref.key, res.buffer);
    const b0 = p.clock.beatAt(p.start) ?? 0;
    const peaks = audioPeaks(res.buffer);
    live.current.mutate((d) => {
      const { tempo } = songTime(d);
      const start = Math.max(0, b0);
      const lead = b0 < 0 ? tempo.beatToSec(0) - tempo.beatToSec(b0) : 0; // count-in audio stays in the file, skipped
      const playable = res.buffer.duration - lead;
      if (playable <= 0) return;
      let track = d.arrangement.find((t) => t.id === s.current?.vocalTrack && t.kind === 'audio');
      if (!track) {
        track = { id: grooveUid(), kind: 'audio', name: 'Vocal take', color: '#FF4D8D', mute: false, solo: false, gainDb: 0, pan: 0, clips: [] };
        d.arrangement.push(track);
        if (s.current) s.current.vocalTrack = track.id;
      }
      track.clips.push({
        id: grooveUid(), startBeats: start,
        lengthBeats: Math.max(1 / 16, audioLengthBeats(d, start, playable)),
        audio: {
          sampleKey: res.ref.key, name, offsetSec: lead, gainDb: 0, durationSec: res.buffer.duration, peaks,
          origin: { how: 'recorded', input: c.roles.clean ? 'Microphone · AI cleanup' : 'Microphone', engine: c.roles.clean ? 'gtcrn' : undefined, at: Date.now() },
        },
      });
    }, { coalesce: p.key });
    setTaken((t) => ({ ...t, clips: t.clips + 1 }));
  }

  /** Opens the mic and starts the AI layer; returns the mic node for VoiceCapture to share. */
  async function start(): Promise<AudioNode> {
    if (s.current) return s.current.src;
    setError(''); setLastLine(''); setTaken({ notes: 0, words: 0, clips: 0 });
    await engine.init();
    const ctx = engine.getContext() as AudioContext | null;
    if (!ctx) throw new Error('Audio is not available');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch (e) {
      throw new Error((e as { name?: string })?.name === 'NotAllowedError' ? 'Microphone permission was denied' : 'Could not open the microphone');
    }
    const src = ctx.createMediaStreamSource(stream);
    const roles = { ...live.current.roles };
    const { startAiAudio } = await import('../../../../services/melos/aiAudio/aiAudioHost');
    const session = await startAiAudio(ctx, src, {
      roles: { notes: roles.notes, lyrics: roles.lyrics, clean: roles.clean },
      tapAudio: roles.recordAudio,
      analyzeCleaned: true,
    });
    const timer = setInterval(tick, TICK_MS);
    s.current = { session, stream, src, ctx, timer, passes: [], audio: roles.recordAudio ? new AudioTakeBuffer(ctx.sampleRate * 60 * 15) : null, cleanLatSec: 0.033, vocalTrack: null, roles };

    session.on('status', (st) => setStatus(st));
    session.on('clean', (m) => { if (s.current) s.current.cleanLatSec = m.latencyMs / 1000; setCleanDb(m.reductionDb); });
    session.on('audio', (data, n0) => { s.current?.audio?.push(data, n0); });
    session.on('line', (l: LyricLine) => setLastLine(l.text));
    session.on('note', (ev) => {
      if (ev.type !== 'off' || !s.current) return;
      const n = ev.note;
      const t0 = ctxOf(n.start), t1 = ctxOf(n.end);
      const p = passAt(t0);
      if (!p?.trackId) return;
      const b0 = p.clock.beatAt(t0), b1 = p.clock.beatAt(t1);
      if (b0 == null || b1 == null || b1 <= 0) return;
      const id = grooveUid();
      p.ids.set(n.id, id);
      const trackId = p.trackId;
      live.current.mutate((d) => { writeAiNote(d, trackId, { id, startBeats: b0, endBeats: b1, key: live.current.toKey(n.midi), vel: n.velocity }); }, { coalesce: p.key });
      setTaken((t) => ({ ...t, notes: t.notes + 1 }));
    });
    session.on('lyrics', (aligned) => {
      const c = s.current;
      if (!c) return;
      for (const p of c.passes) {
        if (!p.trackId || !p.ids.size) continue;
        const m = new Map<string, string>();
        for (const a of aligned) { const id = p.ids.get(a.noteId); if (id) m.set(id, a.text); }
        if (!m.size) continue;
        const trackId = p.trackId;
        live.current.mutate((d) => { applyLyrics(d, trackId, m); }, { coalesce: p.key });
      }
      setTaken((t) => ({ ...t, words: aligned.filter((a) => !a.melisma).length }));
    });
    setActive(true);
    return src;
  }

  async function stop(): Promise<void> {
    const c = s.current;
    if (!c) return;
    // Close an open pass and cut its audio before the tap goes away.
    const open = c.passes.find((p) => p.end == null);
    if (open) { open.end = c.ctx.currentTime; if (c.roles.recordAudio) await new Promise((r) => setTimeout(r, AUDIO_SETTLE_MS)).then(() => cutAudio(open)); }
    clearInterval(c.timer);
    setActive(false);
    try { await c.session.stop(20000); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    // Pending passes still needed the late notes/lyrics the flush delivered; now let go.
    try { c.src.disconnect(); } catch { /* */ }
    c.stream.getTracks().forEach((t) => t.stop());
    s.current = null;
  }

  useEffect(() => () => { void stop(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return { active, status, cleanDb, lastLine, taken, error, start, stop };
}
