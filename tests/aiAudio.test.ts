// Plajah AI audio — resampler, STFT cleanup, sung-note tracker, lyric alignment, MIDI export,
// plus the real models through onnxruntime-node (skipped if the model files are missing).
// Run: npx tsx --test tests/aiAudio.test.ts
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { StreamResampler } from '../services/melos/aiAudio/resample';
import { CleanCore } from '../services/melos/aiAudio/cleanCore';
import { SungNoteTracker, frameTime } from '../services/melos/aiAudio/noteTracker';
import { alignLyrics } from '../services/melos/aiAudio/lyricAlign';
import { sungNotesToClip, clipToMidi } from '../services/melos/aiAudio/aiAudioHost';
import { BP } from '../services/melos/aiAudio/models';
import { NoteStream } from '../services/melos/aiAudio/noteStream';

const sine = (n: number, sr: number, hz: number, amp = 0.5, from = 0) => { const x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = amp * Math.sin((2 * Math.PI * hz * (i + from)) / sr); return x; };
const rms = (x: Float32Array, a = 0, b = x.length) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, b - a)); };
const pushChunked = async (core: CleanCore, x: Float32Array, block = 480) => { const parts: Float32Array[] = []; for (let i = 0; i < x.length; i += block) parts.push(await core.push(x.subarray(i, i + block))); const n = parts.reduce((a, p) => a + p.length, 0); const o = new Float32Array(n); let p = 0; for (const q of parts) { o.set(q, p); p += q.length; } return o; };

describe('StreamResampler', () => {
  test('48k → 16k keeps phase: output j equals the input at time 3j', () => {
    const x = sine(48000, 48000, 440);
    const r = new StreamResampler(48000, 16000);
    let y = new Float32Array(0);
    for (let i = 0; i < x.length; i += 480) { const p = r.push(x.subarray(i, i + 480)); const z = new Float32Array(y.length + p.length); z.set(y); z.set(p, y.length); y = z; }
    assert.ok(y.length > 15800 && y.length <= 16000, `len ${y.length}`);
    let err = 0; for (let j = 100; j < y.length - 100; j++) err = Math.max(err, Math.abs(y[j] - 0.5 * Math.sin((2 * Math.PI * 440 * j) / 16000)));
    assert.ok(err < 0.01, `max err ${err}`);
  });
  test('decimation rejects content above the new Nyquist', () => {
    const r = new StreamResampler(48000, 16000);
    const y = r.push(sine(48000, 48000, 12000));
    assert.ok(rms(y, 200, y.length - 200) < 0.03, `alias rms ${rms(y)}`);
  });
  test('48k → 22.05k (non-integer) tracks a tone', () => {
    const r = new StreamResampler(48000, 22050);
    const y = r.push(sine(48000, 48000, 220));
    let err = 0; for (let j = 100; j < y.length - 100; j++) err = Math.max(err, Math.abs(y[j] - 0.5 * Math.sin((2 * Math.PI * 220 * j) / 22050)));
    assert.ok(err < 0.01, `max err ${err}`);
  });
});

describe('CleanCore', () => {
  test('bypass reconstructs the input exactly, delayed by the reported latency (full band 48k)', async () => {
    const core = new CleanCore(48000, async () => { throw new Error('model must not run in bypass'); });
    core.opts.bypass = true;
    assert.equal(core.fullband, true);
    const x = new Float32Array(48000); for (let i = 0; i < x.length; i++) x[i] = Math.sin(i * 0.031) * 0.4 + Math.sin(i * 0.47) * 0.2;
    const y = await pushChunked(core, x);
    // Output sample n corresponds to input sample n (frame-aligned), emitted `latency` later.
    let err = 0; for (let n = 2000; n < y.length - 10; n++) err = Math.max(err, Math.abs(y[n] - x[n]));
    assert.ok(err < 1e-4, `max err ${err}`);
    assert.ok(x.length - y.length <= core.latency + 768, `lag ${x.length - y.length} vs latency ${core.latency}`);
  });
  test('an all-zero mask silences the full band (above 8 kHz too)', async () => {
    const core = new CleanCore(48000, async () => new Float32Array(514));
    core.opts.floorDb = -80;
    const y = await pushChunked(core, sine(48000, 48000, 12000, 0.5));
    assert.ok(rms(y, 3000) < 0.001, `rms ${rms(y, 3000)}`);
  });
  test('44.1 kHz falls back to the 16 kHz path and still passes audio', async () => {
    const core = new CleanCore(44100, async (mix) => mix.slice());
    assert.equal(core.fullband, false);
    const y = await pushChunked(core, sine(44100, 44100, 300, 0.5), 441);
    assert.ok(rms(y, 4000) > 0.3, `rms ${rms(y, 4000)}`);
  });
});

/** A posteriorgram frame with one active pitch. */
function frame(midi: number | null, onset = 0, p = 0.8) {
  const note = new Float32Array(88), on = new Float32Array(88), contour = new Float32Array(264);
  if (midi != null) { note[midi - 21] = p; on[midi - 21] = onset; contour[(midi - 21) * 3 + 1] = p; }
  return { note, on, contour };
}

describe('SungNoteTracker', () => {
  test('tracks a three-note melody with a rest, drops a blip', () => {
    const t = new SungNoteTracker();
    const plan: (number | null)[] = [];
    const seg = (m: number | null, n: number) => { for (let i = 0; i < n; i++) plan.push(m); };
    seg(null, 5); seg(60, 40); seg(62, 40); seg(null, 20); seg(64, 2); seg(null, 10); seg(67, 30); seg(null, 10);
    const events: any[] = [];
    plan.forEach((m, f) => { const prev = f ? plan[f - 1] : null; const fr = frame(m, m != null && prev !== m ? 0.9 : 0.1); events.push(...t.frame(f, fr.note, fr.on, fr.contour).events); });
    const offs = events.filter((e) => e.type === 'off').map((e) => e.note);
    assert.deepEqual(offs.map((n: any) => n.midi), [60, 62, 67]);
    assert.ok(Math.abs(offs[0].start - frameTime(5)) < 0.02);
    assert.ok(Math.abs(offs[1].start - frameTime(45)) < 0.02);
    assert.ok(offs.every((n: any) => n.end > n.start && n.velocity > 0));
  });
  test('a re-articulated syllable on the same pitch splits the note', () => {
    const t = new SungNoteTracker();
    const evs: any[] = [];
    for (let f = 0; f < 60; f++) { const fr = frame(65, f === 0 || f === 30 ? 0.95 : 0.1); evs.push(...t.frame(f, fr.note, fr.on, fr.contour).events); }
    evs.push(...t.flush(frameTime(60)));
    assert.equal(evs.filter((e) => e.type === 'off').length, 2);
  });
});

describe('alignLyrics', () => {
  test('first note of a word carries it, later notes are melisma', () => {
    const notes = [
      { id: 1, midi: 60, start: 0.0, end: 0.4, velocity: 90, cents: 0 },
      { id: 2, midi: 62, start: 0.45, end: 0.9, velocity: 90, cents: 0 },
      { id: 3, midi: 64, start: 0.95, end: 1.4, velocity: 90, cents: 0 },
      { id: 4, midi: 65, start: 1.5, end: 2.0, velocity: 90, cents: 0 },
    ];
    const words = [{ text: ' Amazing', start: 0.0, end: 0.95 }, { text: ' grace', start: 1.0, end: 2.0 }];
    const a = alignLyrics(notes, words);
    assert.deepEqual(a.map((x) => x.text), ['Amazing', '_', 'grace', '_']);
  });
});

describe('MIDI export', () => {
  test('writes a valid SMF with lyric events', () => {
    const notes = [{ id: 1, midi: 60, start: 0, end: 0.5, velocity: 100, cents: 0 }, { id: 2, midi: 64, start: 0.5, end: 1, velocity: 80, cents: 0 }];
    const clip = sungNotesToClip(notes, [{ noteId: 1, text: 'Hal', wordIndex: 0, melisma: false }, { noteId: 2, text: '_', wordIndex: 0, melisma: true }], 120);
    assert.equal(clip[1].startBeat, 1);
    const mid = clipToMidi(clip, 120);
    assert.equal(String.fromCharCode(...mid.slice(0, 4)), 'MThd');
    assert.equal(String.fromCharCode(...mid.slice(14, 18)), 'MTrk');
    const trackLen = (mid[18] << 24) | (mid[19] << 16) | (mid[20] << 8) | mid[21];
    assert.equal(trackLen, mid.length - 22);
    assert.ok(Buffer.from(mid).includes(Buffer.from('Hal ')));
  });
});

// ── real models (onnxruntime-node) ───────────────────────────────────────────
const BP_FILE = 'public/models/ai-audio/basic-pitch-nmp.onnx';
const GT_FILE = 'public/models/ai-audio/gtcrn_simple.onnx';
let ortNode: any = null;
try { ortNode = await import('onnxruntime-node'); } catch { /* not installed */ }

describe('real models', { skip: !ortNode || !fs.existsSync(BP_FILE) || !fs.existsSync(GT_FILE) ? 'onnxruntime-node or model files missing' : false }, () => {
  test('Basic Pitch + tracker hear a sung-like melody (C4 D4 E4)', async () => {
    const ort = ortNode.default || ortNode;
    const s = await ort.InferenceSession.create(BP_FILE);
    const sr = 22050, x = new Float32Array(BP.WINDOW);
    const mel = [[0.1, 0.6, 60], [0.65, 1.15, 62], [1.2, 1.75, 64]];
    let ph = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / sr, seg = mel.find(([a, b]) => t >= a && t < b);
      if (!seg) continue;
      const hz = 440 * Math.pow(2, (seg[2] - 69) / 12) * (1 + 0.004 * Math.sin(2 * Math.PI * 5.5 * t)); // vibrato
      ph += (2 * Math.PI * hz) / sr;
      for (let h = 1; h <= 6; h++) x[i] += (0.25 / h) * Math.sin(h * ph); // voiced, harmonic-rich
    }
    const o = await s.run({ [BP.INPUT]: new ort.Tensor('float32', x, [1, BP.WINDOW, 1]) });
    const note = o[BP.NOTE].data as Float32Array, onset = o[BP.ONSET].data as Float32Array, contour = o[BP.CONTOUR].data as Float32Array;
    const tr = new SungNoteTracker();
    const evs: any[] = [];
    for (let f = 0; f < BP.FRAMES; f++) evs.push(...tr.frame(f, note.subarray(f * 88, f * 88 + 88), onset.subarray(f * 88, f * 88 + 88), contour.subarray(f * 264, f * 264 + 264)).events);
    evs.push(...tr.flush(2));
    const got = evs.filter((e) => e.type === 'off').map((e) => e.note.midi);
    assert.deepEqual(got, [60, 62, 64]);
  });

  test('live path: 48 kHz blocks → resampler → NoteStream windows → Basic Pitch → notes in order, on time', async () => {
    const ort = ortNode.default || ortNode;
    const s = await ort.InferenceSession.create(BP_FILE);
    const sr = 48000, mel: [number, number, number][] = [[0.5, 1.0, 55], [1.05, 1.9, 60], [1.95, 2.4, 64], [2.45, 3.2, 62], [3.6, 4.6, 67]];
    const n = sr * 5.5, x = new Float32Array(n);
    let ph = 0, seed = 7; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32 - 0.5);
    for (let i = 0; i < n; i++) {
      const t = i / sr, seg = mel.find(([a, b]) => t >= a && t < b);
      x[i] = rnd() * 0.004; // a little room noise
      if (!seg) continue;
      ph += (2 * Math.PI * 440 * Math.pow(2, (seg[2] - 69) / 12) * (1 + 0.004 * Math.sin(2 * Math.PI * 5.5 * t))) / sr;
      for (let h = 1; h <= 6; h++) x[i] += (0.25 / h) * Math.sin(h * ph);
    }
    const rs = new StreamResampler(sr, 22050), stream = new NoteStream();
    const notes: any[] = [];
    let windows = 0;
    for (let i = 0; i < n; i += 480) {
      stream.push(rs.push(x.subarray(i, i + 480)));
      for (let w = stream.takeWindow(); w; w = stream.takeWindow()) {
        windows++;
        const o = await s.run({ [BP.INPUT]: new ort.Tensor('float32', w.win, [1, BP.WINDOW, 1]) });
        for (const e of stream.consume(w.startFrame, o[BP.NOTE].data, o[BP.ONSET].data, o[BP.CONTOUR].data).events) if (e.type === 'off') notes.push(e.note);
      }
    }
    for (const e of stream.flush()) if (e.type === 'off') notes.push(e.note);
    assert.deepEqual(notes.map((q) => q.midi), mel.map((m) => m[2]));
    notes.forEach((q, k) => assert.ok(Math.abs(q.start - mel[k][0]) < 0.06, `note ${k} starts ${q.start.toFixed(3)} vs ${mel[k][0]}`));
    assert.ok(windows >= 20, `windows ${windows}`);
  });

  test('GTCRN cleanup lowers broadband noise while keeping speech (Ambo self-check clip)', async () => {
    const ort = ortNode.default || ortNode;
    const s = await ort.InferenceSession.create(GT_FILE);
    let conv = new Float32Array(2 * 16 * 16 * 33), tra = new Float32Array(2 * 3 * 16), inter = new Float32Array(2 * 33 * 16);
    const core = new CleanCore(48000, async (mix) => {
      const o = await s.run({ mix: new ort.Tensor('float32', mix, [1, 257, 1, 2]), conv_cache: new ort.Tensor('float32', conv, [2, 1, 16, 16, 33]), tra_cache: new ort.Tensor('float32', tra, [2, 3, 1, 1, 16]), inter_cache: new ort.Tensor('float32', inter, [2, 1, 33, 16]) });
      conv = o.conv_cache_out.data; tra = o.tra_cache_out.data; inter = o.inter_cache_out.data;
      return o.enh.data as Float32Array;
    });
    // 16 kHz speech → 48 kHz, after 1 s of noise only; white noise throughout.
    const wav = fs.readFileSync('public/models/asr-selfcheck.wav');
    const dataAt = wav.indexOf('data') + 8, n16 = (wav.length - dataAt) >> 1;
    const sp16 = new Float32Array(n16); for (let i = 0; i < n16; i++) sp16[i] = wav.readInt16LE(dataAt + 2 * i) / 32768;
    const sp48 = new StreamResampler(16000, 48000).push(sp16);
    const sr = 48000, n = sr + sp48.length, x = new Float32Array(n), clean = new Float32Array(n);
    let seed = 1; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32 - 0.5);
    const speechRms = rms(sp48);
    for (let i = 0; i < n; i++) { clean[i] = i >= sr ? sp48[i - sr] : 0; x[i] = clean[i] + rnd() * speechRms * 0.7; }
    const y = await pushChunked(core, x);
    const m = Math.min(y.length, n);
    const noiseIn = rms(x, sr * 0.5, sr * 0.95), noiseOut = rms(y, sr * 0.5, sr * 0.95);
    // Error to the clean speech over the speech part: SNR in vs out.
    let eIn = 0, eOut = 0, sPow = 0;
    for (let i = sr; i < m; i++) { sPow += clean[i] ** 2; eIn += (x[i] - clean[i]) ** 2; eOut += (y[i] - clean[i]) ** 2; }
    const snrIn = 10 * Math.log10(sPow / eIn), snrOut = 10 * Math.log10(sPow / eOut);
    const nr = 20 * Math.log10(noiseOut / noiseIn);
    console.log(`noise-only ${nr.toFixed(1)} dB · SNR ${snrIn.toFixed(1)} → ${snrOut.toFixed(1)} dB`);
    assert.ok(nr < -10, `noise only reduced ${nr.toFixed(1)} dB`);
    assert.ok(snrOut > snrIn + 3, `SNR ${snrIn.toFixed(1)} → ${snrOut.toFixed(1)} dB`);
  });
});

// ── Chora take: AI notes, lyrics and the vocal onto the timeline ────────────
import { TakeClock, AudioTakeBuffer, writeAiNote, applyLyrics } from '../services/melos/aiAudio/choraTake';
import { newGrooveDoc } from '../services/melos/beats/grooveDoc';

describe('Chora take', () => {
  test('TakeClock maps context time to beats, through a loop wrap and after the pass', () => {
    const c = new TakeClock(2);
    // 120 bpm = 2 beats/s, from beat 4 at t=10; loop wraps 8 → 4 at t=12.
    for (let t = 10; t < 12; t += 0.04) c.mark(t, 4 + (t - 10) * 2);
    for (let t = 12; t <= 13; t += 0.04) c.mark(t, 4 + (t - 12) * 2);
    assert.ok(Math.abs(c.beatAt(10.5)! - 5) < 1e-6);
    assert.ok(Math.abs(c.beatAt(11.98)! - 7.96) < 0.01);      // just before the wrap
    assert.ok(Math.abs(c.beatAt(12.5)! - 5) < 0.01);          // after it
    assert.ok(Math.abs(c.beatAt(14)! - 8) < 0.05);            // past the last mark: same tempo
    assert.ok(Math.abs(c.beatAt(9.5)! - 3) < 0.01);           // a note that began just before
  });

  test('AudioTakeBuffer cuts sample-exact and fills gaps with silence', () => {
    const b = new AudioTakeBuffer();
    b.push(Float32Array.from([1, 2, 3, 4]), 100);
    b.push(Float32Array.from([7, 8]), 106);                    // 104–105 never arrived
    assert.deepEqual([...b.slice(102, 108)], [3, 4, 0, 0, 7, 8]);
    b.dropBefore(105);
    assert.deepEqual([...b.slice(100, 108)], [0, 0, 0, 0, 0, 0, 7, 8]);
  });

  test('writeAiNote lands on the armed track and lyrics follow by id', () => {
    const d = newGrooveDoc('t');
    d.arrangement.push({ id: 'vox', kind: 'instrument', name: 'Lead', clips: [] } as any);
    assert.ok(writeAiNote(d, 'vox', { id: 'n1', startBeats: 5.5, endBeats: 6.5, key: 60, vel: 90 }));
    assert.ok(writeAiNote(d, 'vox', { id: 'n2', startBeats: 6.5, endBeats: 7, key: 62, vel: 140 }));
    assert.ok(!writeAiNote(d, 'vox', { id: 'n2', startBeats: 6.5, endBeats: 7, key: 62, vel: 90 })); // no duplicates
    const clip = (d.arrangement.find((t) => t.id === 'vox') as any).clips[0];
    assert.equal(clip.startBeats, 4);                          // bar-aligned in 4/4
    assert.deepEqual(clip.notes.map((n: any) => [n.startBeats, n.key, n.vel]), [[1.5, 60, 90], [2.5, 62, 127]]);
    assert.equal(applyLyrics(d, 'vox', new Map([['n1', 'Lord'], ['n2', '_']])), 2);
    assert.deepEqual(clip.notes.map((n: any) => n.lyric), ['Lord', '_']);
    assert.equal(applyLyrics(d, 'vox', new Map([['n1', 'Lord']])), 0); // unchanged
  });
});
