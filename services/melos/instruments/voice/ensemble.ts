// VOX ensemble: a few voices to a massive choir. Every singer is a full VOX voice with its own
// body (tract length), its own tuning error, its own vibrato, its own timing and its own breaths.
// A choir sounds like a choir because those differences are real, not because one voice is
// copied through a chorus effect (Ternström 1991; Sundberg, "The Science of the Singing Voice").

import { renderVoice, rng, gauss, VOICE_SR, type VNote, type VoiceParams } from './engine';

export interface Section {
  notes: VNote[];
  params: Partial<VoiceParams>;
  voices: number;
  detune?: number;        // cents sd between singers (good amateur choir ~10–15, ritual crowd ~25)
  scatter?: number;       // onset sd, seconds (~0.02 tight … 0.06 loose)
  tractSpread?: number;   // sd of formant scale (different bodies)
  pan?: number;           // stereo width 0..1
  gain?: number;
  breathStagger?: boolean; // singers sneak breaths at different moments in long notes
  octave?: number;        // whole-section transposition in cents
  panPos?: number;        // fixed position for a one-singer section, −1..1
  mix?: Partial<VoiceParams>[]; // different singers in one section: overlays dealt round-robin
}

const legato = (a: VNote, b: VNote) => a.t + a.d >= b.t - 0.03;

/** Per-singer timing: perturb note boundaries but keep legato chains joined. */
function humanize(notes: VNote[], r: () => number, scatter: number, stagger: boolean): VNote[] {
  const src = [...notes].sort((x, y) => x.t - y.t).map((n) => ({ ...n }));
  const offset = gauss(r) * scatter;
  const out: VNote[] = [];
  for (let i = 0; i < src.length; i++) {
    const n = src[i];
    const t = Math.max(0, n.t + offset + gauss(r) * scatter * 0.6);
    if (i > 0 && legato(notes[i - 1], notes[i]) && out.length) {
      const prev = out[out.length - 1];
      prev.d = Math.max(0.04, t - prev.t);
    }
    out.push({ ...n, t, d: Math.max(0.04, n.d + (src[i].t - t)) });
  }
  if (!stagger) return out;
  // staggered breathing: in notes longer than 3.5 s, this singer drops out ~0.35 s somewhere
  const res: VNote[] = [];
  for (const n of out) {
    if (n.d > 3.5 && r() < 0.8) {
      const cut = n.t + n.d * (0.3 + 0.45 * r());
      res.push({ ...n, d: cut - n.t });
      res.push({ ...n, t: cut + 0.35, d: n.t + n.d - cut - 0.35, glide: 0, orn: undefined });
    } else res.push(n);
  }
  return res;
}

/** One singer of an ensemble, ready to render on its own (a worker can take it). */
export interface VoiceJob { notes: VNote[]; params: Partial<VoiceParams>; seed: number; gl: number; gr: number }

/** Every singer in the sections with their own body, habits, timing and seat in the stereo field. */
export function ensembleJobs(sections: Section[], seed = 7): VoiceJob[] {
  const r = rng(seed);
  const jobs: VoiceJob[] = [];
  let vid = 0;
  for (const s of sections) {
    const g = (s.gain ?? 1) / Math.sqrt(Math.max(1, s.voices));
    for (let v = 0; v < s.voices; v++) {
      vid++;
      const vr = rng(seed * 7919 + vid * 104729);
      const p: Partial<VoiceParams> = { ...s.params, ...(s.mix?.length ? s.mix[v % s.mix.length] : {}) };
      const det = gauss(vr) * (s.detune ?? 12) + (s.octave ?? 0);
      p.tonicHz = (p.tonicHz ?? 130.8) * Math.pow(2, det / 1200);
      p.tract = (p.tract ?? 1) * (1 + gauss(vr) * (s.tractSpread ?? 0.04));
      p.vibRate = (p.vibRate ?? 5.4) * (1 + gauss(vr) * 0.08);
      p.vibExt = (p.vibExt ?? 20) * (0.7 + 0.6 * vr());
      p.oq = Math.min(0.9, Math.max(0.3, (p.oq ?? 0.6) + gauss(vr) * 0.04));
      p.vibDelay = (p.vibDelay ?? 0.6) * (0.7 + 0.6 * vr());
      // each singer's own habits: brightness, breathiness, nasal colour, steadiness, phrasing
      p.tiltHz = (p.tiltHz ?? 4000) * (1 + gauss(vr) * 0.12);
      p.aspiration = (p.aspiration ?? 0.12) * (0.7 + 0.6 * vr());
      p.nasality = Math.max(0, (p.nasality ?? 0) + gauss(vr) * 0.03);
      p.jitter = (p.jitter ?? 0.005) * (0.75 + 0.5 * vr());
      p.shimmer = (p.shimmer ?? 0.035) * (0.75 + 0.5 * vr());
      p.phraseArc = (p.phraseArc ?? 0.35) * (0.6 + 0.8 * vr());
      p.inhale = (p.inhale ?? 0.35) * (0.5 + 0.7 * vr());
      if (s.voices > 2 && s.params.diction === undefined) p.diction = 0.75; // choirs shorten and soften their consonants, or the s's pile up
      const notes = humanize(s.notes, vr, s.scatter ?? 0.03, s.breathStagger ?? true);
      const pan = s.voices === 1 ? (s.panPos ?? 0) : ((v / (s.voices - 1)) * 2 - 1) * (s.pan ?? 0.8) * (0.75 + 0.25 * r());
      const th = (pan + 1) * Math.PI / 4;
      jobs.push({ notes, params: p, seed: (seed * 31 + vid * 977) >>> 0, gl: Math.cos(th) * g, gr: Math.sin(th) * g });
    }
  }
  return jobs;
}

/** Mix one rendered singer into a stereo pair. */
export function mixJob(job: VoiceJob, mono: Float32Array, L: Float32Array, R: Float32Array): void {
  const n = Math.min(mono.length, L.length);
  for (let i = 0; i < n; i++) { L[i] += mono[i] * job.gl; R[i] += mono[i] * job.gr; }
}

/** Render sections into a stereo pair. */
export function renderEnsemble(sections: Section[], seconds: number, seed = 7): [Float32Array, Float32Array] {
  const N = Math.floor(seconds * VOICE_SR);
  const L = new Float32Array(N), R = new Float32Array(N);
  for (const j of ensembleJobs(sections, seed)) mixJob(j, renderVoice(j.notes, j.params, seconds, j.seed), L, R);
  return [L, R];
}
