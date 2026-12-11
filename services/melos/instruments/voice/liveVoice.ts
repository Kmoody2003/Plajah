// VOX live voice: the physical core played from a keyboard, block by block, with no phrase known in
// advance. A frame-by-frame controller does what buildControls does for a written phrase (pitch with
// glides and vibrato, the breath envelope, registers through the passaggi, the vowel with its lag,
// the singer's formant), and the same streaming physical core (physCore.physStream) sings it.
//
// One LiveVoice is one singer: monophonic, so a key pressed while another is held is a legato move.
// Costs about 0.09× realtime per voice, so a few live voices fit in one audio thread.

import {
  BASE_BW, BASE_BW_F, DEFAULT_VOICE, K, NASAL, VOICE_SR, VOWELS, VOWELS_F, gauss, rng,
  type Controls, type VoiceParams, type Vowel,
} from './engine';
import { areaController, fitPosture, physStream, shapePosture, throat, type AreaCtl, type PhysRun, type Throat } from './physCore';
import { ARTIC_KEYS, NASAL_TIP, POSTURE } from './articulators';
import { accentVowel } from './accents';

export type LiveOrnament = 'none' | 'scoop' | 'fall' | 'gamaka' | 'shake' | 'andolan';
export type LiveStyle = 'legato' | 'staccato' | 'marcato' | 'tenuto' | 'accent';

/** What the body is doing right now (drives the panel's body view while playing live). */
export interface LiveFrame { f0: number; amp: number; voiced: number; nasal: number; breath: number; reg: number; inhale: number; lung: number; areas: Float32Array; posture?: number[] }

const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
const lerp = (a: number, b: number, x: number) => a + (b - a) * x;
const ease = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(x, 0, 1));
const MAX_BLOCK = 4096;
const MAXF = MAX_BLOCK / K + 1;
const DT = K / VOICE_SR;

/** A slow random wander: two one-poles over white noise, scaled to `sd`. */
class Wander {
  private a: number; private y1 = 0; private y2 = 0; private g: number;
  constructor(hz: number, private sd: number, private r: () => number) {
    this.a = 1 - Math.exp(-2 * Math.PI * hz * DT);
    this.g = Math.sqrt(2 / this.a); // keeps the output sd near `sd`
  }
  next(): number { this.y1 += this.a * (gauss(this.r) - this.y1); this.y2 += this.a * (this.y1 - this.y2); return this.y2 * this.g * this.sd * 0.7; }
}

export class LiveVoice {
  readonly p: VoiceParams;
  private r: () => number;
  private run: PhysRun;
  private ctl: AreaCtl;
  private th: Throat;
  /** each vowel's fitted posture for this singer (jaw, tongue, lips + fine terms), made once */
  private vq: Partial<Record<Vowel, number[]>> = {};
  private q = new Float64Array(8); private qS = new Float64Array(8);
  private scratch: Float64Array;
  private tipS = 0;
  private n: number;
  private c: Controls;
  private AT: Float32Array;
  private nPrev = -1;
  // performance state
  private held = false;
  private noteC = 0;
  private vel = 0.8;
  private vowel: Vowel;
  private u = 0;             // seconds since the current note started
  private rt = 9;            // seconds since release
  private legatoOn = false;
  private glide = { from: 0, to: 0, t: 0, dur: 0 };
  private scoop = 0;
  private cents = 0;
  private ampS = 0; private regS: number; private brS = 0; private roughS = 0;
  private vibPh: number;
  private vt: number[]; private nas: number;
  private lung = 1;
  private readonly drift: Wander; private readonly flutter: Wander; private readonly ampWob: Wander; private readonly fWob: Wander[];
  ornament: LiveOrnament = 'none';
  style: LiveStyle = 'legato';
  /** extra cents on every note (ensemble detune lives in tonicHz; this is for transposing) */
  centsOffset = 0;

  /** an accent (accents.ts): its vowel colour, and its diphthongs closing as a note is let go */
  readonly accent?: string;
  constructor(params: Partial<VoiceParams>, seed = 3, accent?: string) {
    this.accent = accent;
    this.p = { ...DEFAULT_VOICE, ...params, phys: 1 };
    this.r = rng(seed);
    const th = throat(this.p, seed);
    this.n = th.n;
    this.vowel = this.p.vowel;
    this.vt = this.vowelF(this.vowel);
    this.nas = NASAL[this.vowel];
    this.regS = this.p.regBase;
    this.vibPh = this.r() * 6.283;
    this.drift = new Wander(0.7, this.p.drift, this.r);
    this.flutter = new Wander(4, this.p.drift * 0.25, this.r);
    this.ampWob = new Wander(1.3, 0.035, this.r);
    this.fWob = [0, 1, 2].map((k) => new Wander(2.5 + k, this.p.formantWob, this.r));
    this.th = th;
    this.scratch = new Float64Array(th.n);
    this.tipS = NASAL_TIP[this.vowel] ?? 0;
    this.ctl = areaController(th, this.vt[0], this.vt[1], this.vt[2]);
    // an articulated throat (the default singer): fit every vowel's posture now, so playing only
    // moves the articulators between postures (no fitting in the audio thread)
    if (th.artic) {
      const sex = clamp(this.p.sex, 0, 1);
      const sh = this.p.singerHz * Math.sqrt(this.p.tract) * lerp(1, 1.1, sex);
      for (const v of Object.keys(VOWELS) as Vowel[]) {
        const f = this.vowelF(v);
        const T = [f[0], f[1], lerp(f[2], sh - 300, this.p.singer)];
        this.vq[v] = fitPosture(th, T, ARTIC_KEYS.map((k) => POSTURE[v][k]), NASAL_TIP[v] ?? 0);
      }
      const q0 = this.vq[this.vowel]!;
      for (let k = 0; k < 8; k++) { this.q[k] = q0[k]; this.qS[k] = q0[k]; }
    }
    this.run = physStream(this.p, this.r, th);
    const f = () => new Float32Array(MAXF + 1);
    this.c = {
      frames: 0, f0: f(), amp: f(), asp: f(), fry: f(), F: [f(), f(), f(), f(), f()], B: [f(), f(), f(), f(), f()],
      nasal: f(), zf: f(), otHz: f(), otOn: f(), reg: f(), rough: f(), breath: f(), vg: f(), fa: f(), fc: f(), fq: f(), ha: f(), inh: f(), press: f(),
    };
    this.c.fq.fill(1); this.c.fc.fill(5000);
    this.AT = new Float32Array((MAXF + 1) * this.n);
  }

  private vowelF(v: Vowel): number[] {
    const sex = clamp(this.p.sex, 0, 1);
    const fx = accentVowel(this.accent, v).fx;
    return VOWELS[v].map((m, k) => lerp(m, VOWELS_F[v][k], sex) * this.p.tract * (fx && k < 3 ? fx[k] : 1));
  }
  /** the vowel being sung: a diphthong closes onto its second vowel once the key is let go */
  private sungVowel(): Vowel {
    if (this.held) return this.vowel;
    return accentVowel(this.accent, this.vowel).off ?? this.vowel;
  }

  /** Start (or move to) a note: cents above the voice's tonic, velocity 0..1. */
  noteOn(cents: number, vel = 0.8, vowel?: Vowel): void {
    const c = cents + this.centsOffset;
    if (vowel) this.vowel = vowel;
    const sounding = this.held && this.ampS > 0.03;
    this.legatoOn = sounding && this.style === 'legato';
    if (sounding) this.glide = { from: this.cents, to: c, t: 0, dur: this.style === 'legato' ? 0.07 : 0.025 };
    else {
      this.glide.dur = 0;
      // from silence the larynx is already roughly in place; a breath only partly fills the lungs
      this.cents = this.ampS > 0.02 ? this.cents : c;
      this.lung = Math.min(1, this.lung + clamp(this.rt / 0.6, 0, 1) * (1 - this.lung));
    }
    this.scoop = !sounding && this.ornament === 'scoop' ? 120 : 0;
    this.noteC = c; this.vel = clamp(vel, 0.05, 1); this.held = true; this.u = 0;
  }
  noteOff(): void { if (this.held) { this.held = false; this.rt = 0; } }
  setVowel(v: Vowel): void { this.vowel = v; }
  get sounding(): boolean { return this.held || this.ampS > 0.002; }

  /** One control frame into slot i. */
  private frame(i: number): void {
    const p = this.p, c = this.c, sex = clamp(p.sex, 0, 1);
    if (this.held) this.u += DT; else this.rt += DT;
    const u = this.u;
    // pitch: glide between held notes, scoop into an attack, sag and fall after release
    let target = this.noteC;
    if (this.glide.dur > 0 && this.glide.t < this.glide.dur) { this.glide.t += DT; target = lerp(this.glide.from, this.glide.to, ease(this.glide.t / this.glide.dur)); }
    if (this.scoop > 0 && this.held) target -= this.scoop * (1 - ease(u / 0.14));
    if (!this.held) {
      target -= Math.min(70, this.rt * 160);
      if (this.ornament === 'fall') target -= 260 * ease(this.rt / 0.3);
    }
    if (this.held) {
      if (this.ornament === 'gamaka') target += 60 * Math.sin(2 * Math.PI * 6 * u) * clamp((u - 0.12) / 0.15, 0, 1);
      else if (this.ornament === 'shake') target += 35 * Math.sin(2 * Math.PI * 7 * u) * clamp(u / 0.1, 0, 1);
      else if (this.ornament === 'andolan') target -= 25 * (0.5 - 0.5 * Math.cos(2 * Math.PI * 0.9 * u));
    }
    const aPitch = 1 - Math.exp(-DT / (this.glide.dur > 0 && this.glide.t < this.glide.dur ? 0.006 : 0.018));
    this.cents += aPitch * (target - this.cents);
    this.vibPh += 2 * Math.PI * p.vibRate * DT;
    const vibAmt = this.held ? clamp((u - p.vibDelay) / 0.5, 0, 1) : 0;
    const deficit = p.lungL > 0 ? clamp((0.2 - this.lung) / 0.2, 0, 1.5) * (1 - 0.65 * p.support) : 0;
    let cNow = this.cents + this.drift.next() + this.flutter.next() + p.vibExt * vibAmt * (1 + 0.25 * deficit) * Math.sin(this.vibPh);
    cNow += p.pressureCents * (this.ampS - 0.6) - 30 * deficit;
    const f0 = p.tonicHz * Math.pow(2, cNow / 1200);
    c.f0[i] = f0;

    // registers and range, from the sung pitch
    const hzN = p.tonicHz * Math.pow(2, this.cents / 1200);
    let regT = p.regBase, xRough = 0, xBreath = 0, cover = 0, strain = 0, weak = 0;
    if (p.regAuto > 0) {
      const s = 12 * Math.log2(hzN / p.pass1Hz), span = Math.max(1, 12 * Math.log2(p.pass2Hz / p.pass1Hz));
      const wdt = lerp(1, 0.12, p.breakiness);
      const x = clamp((s - span / 2) / (span * wdt) + 0.5, 0, 1);
      const above = clamp((s - span) / 5, 0, 1);
      regT = p.regBase + (p.headTop - p.regBase) * p.regAuto * (0.8 * ease(x) + 0.2 * above);
      const bump = Math.exp(-(((s - span / 2) / 1.2) ** 2)) * p.breakiness;
      xRough += 0.3 * bump; xBreath += 0.15 * bump;
      cover = p.cover * clamp((12 * Math.log2(hzN / p.pass2Hz) + 3) / 5, 0, 1);
    }
    if (p.rangeHi > 0) strain = clamp((12 * Math.log2(hzN / p.rangeHi) + 3) / 4, 0, 1.5);
    if (p.rangeLo > 0) weak = clamp((12 * Math.log2(p.rangeLo / hzN) + 2) / 4, 0, 1.2);
    xRough += 0.15 * strain + 0.25 * weak + 0.2 * deficit;
    xBreath += 0.25 * weak + 0.35 * deficit;
    c.press[i] = this.held ? Math.min(1, strain * 0.8) : 0;

    // breath pressure
    let aT = 0;
    if (this.held) {
      aT = this.vel * (1 - 0.4 * weak) * (1 - 0.4 * deficit) * (1 + 0.12 * strain);
      if (this.style === 'marcato') aT *= 1 + 0.6 * Math.exp(-u / 0.14);
      else if (this.style === 'accent') aT *= 1 + 0.3 * Math.exp(-u / 0.1);
      if (this.style === 'staccato' && u > 0.12) aT = 0;
    }
    const hard = this.style === 'marcato' || this.style === 'staccato';
    const tau = aT > this.ampS ? (this.legatoOn ? 0.03 : hard ? 0.012 : p.attack) : this.style === 'staccato' ? 0.035 : p.release;
    this.ampS += (1 - Math.exp(-DT / tau)) * (aT - this.ampS);
    c.amp[i] = this.ampS * (1 + this.ampWob.next() * (p.lungL > 0 ? 1.5 - p.support : 1));
    c.asp[i] = 0;
    c.fry[i] = !this.held ? p.fryTail * clamp(this.rt / p.release, 0, 1) : 0;
    // lungs: the note spends air, a rest lets the singer breathe
    if (this.held) this.lung -= (p.flowBase * (0.35 + 0.9 * this.ampS) * (1 + 8 * p.leak + 1.5 * this.brS) * DT) / Math.max(0.5, p.lungL || 4);
    else if (this.rt > 0.25) this.lung += (1 - this.lung) * DT * 2.5;
    this.lung = clamp(this.lung, 0.02, 1);

    // vowel with its lag, and the formants as buildControls makes them
    const sv = this.sungVowel();
    const tv = this.vowelF(sv), aVowel = 1 - Math.exp(-DT / 0.06);
    for (let k = 0; k < 5; k++) this.vt[k] += aVowel * (tv[k] - this.vt[k]);
    this.nas += aVowel * (NASAL[sv] - this.nas);
    let F1 = this.vt[0] * (1 + 0.06 * (this.ampS - 0.6)) * (1 + this.fWob[0].next());
    let F2 = this.vt[1] * (1 + this.fWob[1].next()), F3 = this.vt[2] * (1 + this.fWob[2].next());
    let F4 = this.vt[3], F5 = this.vt[4];
    if (cover > 0) { F1 *= 1 - 0.1 * cover; F2 *= 1 - 0.07 * cover; }
    F1 = Math.max(F1, f0 * p.foldRatio * 1.05);
    const sh = p.singerHz * Math.sqrt(p.tract) * lerp(1, 1.1, sex);
    F3 = lerp(F3, sh - 300, p.singer); F4 = lerp(F4, sh, p.singer); F5 = lerp(F5, sh + 400, p.singer);
    const Fs = [F1, F2, F3, F4, F5];
    const nTot = Math.max(this.nas, p.nasality);
    for (let k = 0; k < 5; k++) {
      c.F[k][i] = Math.min(Fs[k], VOICE_SR * 0.45);
      c.B[k][i] = lerp(BASE_BW[k], BASE_BW_F[k], sex) * p.bw * (1 + (k === 0 ? 0.6 : 1.3) * nTot) * (1 + 0.6 * p.whisper);
    }
    c.nasal[i] = nTot;
    c.zf[i] = 1150 * lerp(1, 1.12, sex) * p.tract;
    c.otHz[i] = 0; c.otOn[i] = 0;
    const aReg = 1 - Math.exp(-DT / 0.009), aRough = 1 - Math.exp(-DT / 0.02);
    this.regS += aReg * (regT - this.regS);
    this.roughS += aRough * ((this.held ? xRough : 0) - this.roughS);
    this.brS += aRough * ((this.held ? xBreath : 0) - this.brS);
    c.reg[i] = this.regS; c.rough[i] = this.roughS; c.breath[i] = this.brS;
    c.vg[i] = 1; c.fa[i] = 0; c.ha[i] = 0; c.inh[i] = 0;
    if (this.th.artic) {
      const vq = this.vq[sv]!;
      // high notes: the jaw drops to keep F1 above the sung pitch (what sopranos do)
      const need = (f0 * p.foldRatio * 1.05) / Math.max(100, this.vt[0]);
      const jawUp = need > 1 ? Math.min(0.5, 0.9 * Math.log(need)) : 0;
      const aM = 1 - Math.exp(-DT / 0.012);
      for (let k = 0; k < 8; k++) {
        const tgt = k === 0 ? Math.min(1, vq[0] + jawUp) : vq[k];
        this.q[k] += aVowel * (tgt - this.q[k]);
        this.qS[k] += aM * (this.q[k] - this.qS[k]);
      }
      this.tipS += aVowel * ((NASAL_TIP[sv] ?? 0) - this.tipS);
      shapePosture(this.th, this.qS, this.tipS, this.AT, i * this.n, this.scratch);
    } else this.ctl.frame(F1, F2, F3, this.AT, i * this.n);
  }

  /** Render N samples (a multiple of 16, at most 4096) at VOICE_SR into out[off..]. */
  render(out: Float32Array, off: number, N: number): void {
    const nF = N / K;
    if (this.nPrev < 0) this.frame(0);
    else {
      // the previous block's lookahead frame is this block's first
      const c = this.c, j = this.nPrev;
      for (const a of [c.f0, c.amp, c.asp, c.fry, ...c.F, ...c.B, c.nasal, c.zf, c.otHz, c.otOn, c.reg, c.rough, c.breath, c.vg, c.fa, c.fc, c.fq, c.ha, c.inh, c.press]) a[0] = a[j];
      this.AT.copyWithin(0, j * this.n, (j + 1) * this.n);
    }
    for (let i = 1; i <= nF; i++) this.frame(i);
    this.c.frames = nF + 1;
    this.nPrev = nF;
    this.run(this.c, this.AT, N, out, off);
  }

  /** The body right now (the last frame rendered). */
  snapshot(): LiveFrame {
    const j = Math.max(0, this.nPrev), c = this.c;
    return {
      f0: c.f0[j], amp: c.amp[j], voiced: this.ampS > 0.01 ? 1 : 0, nasal: c.nasal[j], breath: c.breath[j], reg: c.reg[j], inhale: 0, lung: this.lung,
      areas: this.AT.slice(j * this.n, j * this.n + this.th.nDraw),
      ...(this.th.artic ? { posture: Array.from(this.qS.subarray(0, 5)) } : {}),
    };
  }
}
