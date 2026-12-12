// Chora Modular — the voice architecture the instrument library is built from.
//
// One flexible patch: up to six sources (analog oscillators, FM pairs, noise) → drive → filter with
// its own envelope → amp envelope → stereo spread → chorus → delay → reverb → tempo pump. Any number
// of LFOs can reach pitch, cutoff, resonance, pulse width, pan, drive or level; running several at
// unrelated slow rates is what keeps a pad or a soundscape from ever repeating. A step sequencer can
// replace the keys as the pitch source (hold a key, a pattern runs from it).
//
// Every preset is a real ensemble: open it on the canvas and every one of these is a module.

import { P, type MacroTarget } from '../builder';
import type { Ensemble } from '../patch';

export type Wave = 'saw' | 'pulse' | 'tri' | 'sine';
const WAVE: Record<Wave, number> = { saw: 0, pulse: 1, tri: 2, sine: 3 };

export interface Src {
  w: Wave | 'fm' | 'noise';
  tune?: number; fine?: number; pw?: number; lvl?: number;
  /** FM pair: carrier ratio, modulator ratio, index, its decay/sustain, feedback. */
  ratio?: number; mratio?: number; index?: number; mdecay?: number; msus?: number; fb?: number; mfb?: number; mattack?: number;
}

export interface Lfo {
  rate?: number; shape?: 0 | 1 | 2 | 3 | 4; sync?: number; phase?: number;
  /** Depths: semitones for pitch and cutoff; 0..1 for the others. */
  cut?: number; pitch?: number; pw?: number; pan?: number; amp?: number; drive?: number; res?: number;
  /** Scale this LFO's pitch depth by the mod wheel (vibrato). */
  wheel?: boolean;
}

export interface Voice {
  id: string; name: string; desc: string; tags: string[]; color: string;
  voices?: number;
  src: Src[];
  glide?: number;
  filter?: { cut: number; res?: number; mode?: 0 | 1 | 2 | 3; slope?: 0 | 1; drive?: number; key?: number };
  fenv?: { a: number; d: number; s: number; r: number; amt: number };
  aenv: [number, number, number, number, number?];
  lfos?: Lfo[];
  penv?: { amt: number; d: number };
  shaper?: { type: 0 | 1 | 2 | 3 | 4; drive: number; mix?: number; bits?: number; post?: boolean };
  chorus?: { mix: number; ms?: number; depth?: number; rate?: number };
  delay?: { sync?: number; ms?: number; fb: number; mix: number; pp?: boolean; tone?: number };
  reverb?: { size: number; decay: number; damp?: number; pre?: number; mix: number };
  pump?: { sync: number; depth: number };
  seq?: { rate: number; len: number; gate: number; steps: number[]; gates?: number[]; swing?: number; root?: number };
  spread?: number;
  level?: number;
  /** Per-voice VCA level (0–2, default 0.8): headroom for quiet, filtered patches. */
  vca?: number;
  /** Extra front-panel knobs after the automatic ones. */
  knobs?: Array<[string, ...MacroTarget[]]>;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function voice(v: Voice): Ensemble {
  const p = new P().mod('keys', 'noteIn');
  let pitchOut = 'keys.pitch', gateOut = 'keys.gate', velOut = 'keys.velocity';

  if (v.seq) {
    const s = v.seq;
    const params: Record<string, number> = { rate: s.rate, length: s.len, gateLen: s.gate, root: s.root ?? 60, swing: s.swing ?? 0 };
    for (let i = 0; i < 16; i++) {
      params[`n${i}`] = s.steps[i % s.steps.length] ?? 0;
      params[`g${i}`] = s.gates ? s.gates[i % s.gates.length] ?? 1 : 1;
    }
    p.mod('xpose', 'math', { op: 0, offset: -60 }).mod('seq', 'stepSeq', params).mod('hold', 'math', { op: 2 })
      .wire('keys.pitch', 'xpose.a').wire('xpose.out', 'seq.transpose')
      .wire('seq.gate', 'hold.a').wire('keys.gate', 'hold.b');
    pitchOut = 'seq.pitch'; gateOut = 'hold.out'; velOut = 'seq.velocity';
  }
  if (v.glide) {
    p.mod('glide', 'slew', { rise: v.glide, fall: v.glide }).wire(pitchOut, 'glide.in');
    pitchOut = 'glide.out';
  }
  const lfos = v.lfos ?? [];
  const needBus = !!v.penv || lfos.some((l) => l.pitch);
  if (needBus) {
    p.mod('pb', 'math', { op: 0 }).wire(pitchOut, 'pb.a');
    pitchOut = 'pb.out';
  }

  // sources
  const outs: string[] = [];
  const pulses: string[] = [];
  v.src.forEach((s, i) => {
    if (s.w === 'noise') {
      p.mod(`nz${i}`, 'noise', { level: s.lvl ?? 0.3 });
      outs.push(`nz${i}.pink`);
    } else if (s.w === 'fm') {
      p.mod(`me${i}`, 'env', { attack: s.mattack ?? 0.001, decay: s.mdecay ?? 0.6, sustain: s.msus ?? 0.2, release: Math.max(0.05, (s.mdecay ?? 0.6) * 0.8), velAmt: 0.6 })
        .mod(`m${i}`, 'fmOp', { ratio: s.mratio ?? 1, feedback: s.mfb ?? 0, level: s.index ?? 1 })
        .mod(`c${i}`, 'fmOp', { ratio: s.ratio ?? 1, detune: s.fine ?? 0, feedback: s.fb ?? 0, level: s.lvl ?? 0.8 })
        .wire(gateOut, `me${i}.gate`).wire(velOut, `me${i}.velocity`)
        .wire(`me${i}.env`, `m${i}.amp`).wire(pitchOut, `m${i}.pitch`).wire(pitchOut, `c${i}.pitch`)
        .wire(`m${i}.out`, `c${i}.pm`);
      outs.push(`c${i}.out`);
    } else {
      p.mod(`o${i}`, 'osc', { wave: WAVE[s.w], tune: s.tune ?? 0, fine: s.fine ?? 0, pw: s.pw ?? 0.5, level: s.lvl ?? 0.7 })
        .wire(pitchOut, `o${i}.pitch`);
      if (s.w === 'pulse') pulses.push(`o${i}`);
      outs.push(`o${i}.out`);
    }
  });
  let sig: string;
  if (outs.length === 1) sig = outs[0];
  else {
    p.mod('mixA', 'mixer', { master: 1 / Math.sqrt(Math.min(4, outs.length)) });
    outs.slice(0, 4).forEach((o, i) => p.wire(o, `mixA.${'abcd'[i]}`));
    sig = 'mixA.out';
    if (outs.length > 4) {
      p.mod('mixB', 'mixer').wire('mixA.out', 'mixB.a');
      outs.slice(4, 7).forEach((o, i) => p.wire(o, `mixB.${'bcd'[i]}`));
      sig = 'mixB.out';
    }
  }

  if (v.shaper && !v.shaper.post) {
    p.mod('sh', 'shaper', { type: v.shaper.type, drive: v.shaper.drive, mix: v.shaper.mix ?? 1, bits: v.shaper.bits ?? 8 }).wire(sig, 'sh.in');
    sig = 'sh.out';
  }
  if (v.filter) {
    const f = v.filter;
    const key = f.key ?? 0;
    p.mod('vcf', 'filter', { cutoff: clamp(f.cut - key * 60, 0, 135), res: f.res ?? 0.2, mode: f.mode ?? 0, drive: f.drive ?? 0, slope: f.slope ?? 1 })
      .wire(sig, 'vcf.in');
    if (key) p.wire(pitchOut, 'vcf.cutMod', key);
    if (v.fenv) {
      const e = v.fenv;
      p.mod('fe', 'env', { attack: e.a, decay: e.d, sustain: e.s, release: e.r, velAmt: 0.4 }).mod('fea', 'amp', { level: e.amt })
        .wire(gateOut, 'fe.gate').wire(velOut, 'fe.velocity').wire('fe.env', 'fea.in').wire('fea.out', 'vcf.cutMod');
    }
    sig = 'vcf.out';
  }
  const [a, d, s, r, vel] = v.aenv;
  p.mod('ae', 'env', { attack: a, decay: d, sustain: s, release: r, velAmt: vel ?? 0.5 }).mod('vca', 'amp', { level: v.vca ?? 0.8 })
    .wire(gateOut, 'ae.gate').wire(velOut, 'ae.velocity').wire(sig, 'vca.in').wire('ae.env', 'vca.cv');
  sig = 'vca.out';
  if (v.shaper?.post) {
    p.mod('sh', 'shaper', { type: v.shaper.type, drive: v.shaper.drive, mix: v.shaper.mix ?? 1, bits: v.shaper.bits ?? 8 }).wire(sig, 'sh.in');
    sig = 'sh.out';
  }
  if (lfos.some((l) => l.amp)) {
    p.mod('trem', 'amp').wire(sig, 'trem.in');
    sig = 'trem.out';
  }
  const spread = v.spread ?? 0;
  p.mod('pan', 'pan', { pan: -60 * spread * 0.02 }).wire(sig, 'pan.in');
  if (spread) p.wire(pitchOut, 'pan.panMod', spread * 0.02);

  if (v.penv) p.mod('pe', 'env', { attack: 0.0005, decay: v.penv.d, sustain: 0, release: v.penv.d }).wire(gateOut, 'pe.gate').wire('pe.env', 'pb.b', v.penv.amt);

  lfos.forEach((l, i) => {
    const id = `l${i}`;
    p.mod(id, 'lfo', { rate: l.rate ?? 1, shape: l.shape ?? 0, sync: l.sync ?? 0, phase: l.phase ?? 0 });
    if (l.cut && p.has('vcf')) p.wire(`${id}.out`, 'vcf.cutMod', l.cut);
    if (l.res && p.has('vcf')) p.wire(`${id}.uni`, 'vcf.resMod', l.res);
    if (l.pitch) {
      if (l.wheel) {
        p.mod(`${id}w`, 'math', { op: 2, scale: l.pitch }).wire(`${id}.out`, `${id}w.a`).wire('keys.mod', `${id}w.b`).wire(`${id}w.out`, 'pb.b');
      } else p.wire(`${id}.out`, 'pb.b', l.pitch);
    }
    if (l.pw) for (const o of pulses) p.wire(`${id}.out`, `${o}.pwMod`, l.pw);
    if (l.pan) p.wire(`${id}.out`, 'pan.panMod', l.pan);
    if (l.drive && p.has('sh')) p.wire(`${id}.uni`, 'sh.driveMod', l.drive);
    if (l.amp) p.mod(`${id}t`, 'math', { op: 0, scale: -l.amp, offset: 1 }).wire(`${id}.uni`, `${id}t.a`).wire(`${id}t.out`, 'trem.cv');
  });

  // shared (mono) tail
  let tail = 'pan';
  if (v.chorus) {
    const c = v.chorus;
    p.mod('chl', 'lfo', { rate: c.rate ?? 0.6, shape: 1 }).mod('ch', 'delay', { time: c.ms ?? 12, feedback: 0.12, mix: c.mix, tone: 128 })
      .stereo(tail, 'ch').wire('chl.out', 'ch.timeMod', c.depth ?? 3);
    tail = 'ch';
  }
  if (v.delay) {
    const dl = v.delay;
    p.mod('dl', 'delay', { time: dl.ms ?? 375, sync: dl.sync ?? 0, feedback: dl.fb, mix: dl.mix, pingpong: dl.pp ? 1 : 0, tone: dl.tone ?? 110 }).stereo(tail, 'dl');
    tail = 'dl';
  }
  if (v.reverb) {
    const rv = v.reverb;
    p.mod('rv', 'reverb', { size: rv.size, decay: rv.decay, damp: rv.damp ?? 0.45, predelay: rv.pre ?? 15, mix: rv.mix }).stereo(tail, 'rv');
    tail = 'rv';
  }
  if (v.pump) {
    p.mod('pl', 'lfo', { shape: 2, sync: v.pump.sync }).mod('pc', 'shaper', { type: 0, drive: 6 })
      .mod('pd', 'math', { op: 0, scale: v.pump.depth, offset: 1 - v.pump.depth })
      .mod('pL', 'amp').mod('pR', 'amp')
      .wire('pl.uni', 'pc.in').wire('pc.out', 'pd.a').wire('pd.out', 'pL.cv').wire('pd.out', 'pR.cv');
    const [l, rr] = tail === 'pan' ? ['l', 'r'] : ['l', 'r'];
    p.wire(`${tail}.${l}`, 'pL.in').wire(`${tail}.${rr}`, 'pR.in');
    p.mod('out', 'out', { gain: v.level ?? 0.5 }).wire('pL.out', 'out.l').wire('pR.out', 'out.r');
  } else {
    p.mod('out', 'out', { gain: v.level ?? 0.5 }).stereo(tail, 'out');
  }

  // front panel: the knobs that matter most for this kind of sound, in order, up to 8
  const knobs: Array<() => void> = [];
  if (v.filter) {
    const cut = p.get('vcf.cutoff');
    knobs.push(() => p.knob('Cutoff', ['vcf.cutoff', clamp(cut - 36, 0, 135), clamp(cut + 30, 0, 135)]));
    knobs.push(() => p.knob('Resonance', ['vcf.res', 0, 0.97]));
  }
  const fm = v.src.findIndex((s) => s.w === 'fm');
  if (fm >= 0) knobs.push(() => p.knob('Index', [`m${fm}.level`, 0, Math.max(2, (v.src[fm].index ?? 1) * 2)]));
  if (v.fenv) knobs.push(() => p.knob('Env Amount', ['fea.level', 0, Math.max(12, v.fenv!.amt * 2)]));
  if (v.shaper) knobs.push(() => p.knob('Drive', ['sh.drive', 0, Math.max(24, v.shaper!.drive * 1.6)]));
  if (lfos.length) knobs.push(() => p.knob('Motion', ['l0.rate', Math.max(0.01, (lfos[0].rate ?? 1) / 6), Math.min(50, (lfos[0].rate ?? 1) * 6), 'exp']));
  knobs.push(() => p.knob('Attack', ['ae.attack', 0.0005, Math.max(4, a * 3), 'exp']));
  knobs.push(() => p.knob('Release', ['ae.release', 0.01, Math.max(6, r * 3), 'exp']));
  if (v.glide) knobs.push(() => p.knob('Glide', ['glide.rise', 1, 800, 'exp'], ['glide.fall', 1, 800, 'exp']));
  if (v.seq) knobs.push(() => p.knob('Gate', ['seq.gateLen', 0.05, 1]));
  if (v.reverb) knobs.push(() => p.knob('Space', ['rv.mix', 0, 0.9]));
  else if (v.delay) knobs.push(() => p.knob('Echo', ['dl.mix', 0, 0.8]));
  if (v.pump) knobs.push(() => p.knob('Pump', ['pd.scale', 0, 0.95], ['pd.offset', 1, 0.05]));
  for (const k of v.knobs ?? []) { const [label, ...t] = k; knobs.push(() => p.knob(label, ...t)); }
  knobs.slice(0, 12).forEach((f) => f());

  return p.build({ id: v.id, name: v.name, mode: 'instrument', voices: v.voices ?? 8, description: v.desc, color: v.color, tags: v.tags });
}
