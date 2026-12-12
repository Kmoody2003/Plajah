// Batch 4 of The Pressing: the Amp Rack and the DJ colour boxes (lofi, chipmunk, radio, boost).
//
// Every nonlinearity runs 4× oversampled with first-order antiderivative anti-aliasing, and the
// curves are analytic (a WaveShaperNode clamps its input to ±1 and turns every hot peak into a
// hard corner; these keep their shape past ±1). Dry paths are aligned to the oversampler.
//
// Fixed against the Web Audio versions (each one a real defect, not a voicing change):
//   • Radio's grit curve is asymmetric and nothing after it blocked DC: a constant 0.11 was
//     subtracted instead of the curve's own value at 0, and loud passages rectified further, so the
//     output carried up to −5 dBFS of DC. The curve is now zero at zero and a coupling cap (DC
//     blocker) follows it, as in the transmitter it imitates.
//   • Chipmunk crossfaded its two grains with sin windows, which sum to 1.41 halfway through each
//     grain: a 3 dB tremolo at the grain rate. Hann (sin²) windows sum to exactly 1.
//   • Amp Rack: switching a pedal on silenced the whole amp (the repatch disconnected each pedal's
//     level → wet link and never remade it). Pedals work here.
//   • Boost's compressor ran 6 ms late (Chrome's pre-delay) without the dry path knowing, so any
//     mix under 100 % combed. Both paths are aligned here.
// Parameter order = the TS descriptor's `params` order (see devices.rs header).

use crate::devices::{comp_la, Device};
use crate::dsp::*;
use crate::dynamics::*;
use std::f64::consts::{FRAC_1_SQRT_2, PI};

struct P<const N: usize> { v: [f64; N], dirty: bool }
impl<const N: usize> P<N> {
    fn new(d: [f64; N]) -> Self { Self { v: d, dirty: true } }
    fn set(&mut self, i: usize, x: f64) { if i < N && x.is_finite() && self.v[i] != x { self.v[i] = x; self.dirty = true; } }
    fn take(&mut self) -> bool { let d = self.dirty; self.dirty = false; d }
}

/// Web Audio lowpass/highpass `Q` is a resonance in dB; this is the matching linear Q.
#[inline(always)]
pub(crate) fn qdb(db: f64) -> f64 { db_to_gain(db) }
/// Web Audio shelves ignore Q: a shelf slope of S = 1, which is Q = 1/√2.
pub(crate) const SHELF_Q: f64 = FRAC_1_SQRT_2;

#[inline(always)]
fn c01(v: f64) -> f64 { v.clamp(0.0, 1.0) }

// ── Curves with antiderivatives ───────────────────────────────────────────────
pub(crate) trait Curve { fn f(&self, x: f64) -> f64; fn big(&self, x: f64) -> f64; }

/// First-order ADAA state for any `Curve`.
#[derive(Clone, Copy, Default)]
pub(crate) struct Ad { x1: f64, f1: f64, primed: bool }
impl Ad {
    #[inline(always)]
    pub(crate) fn tick<C: Curve>(&mut self, c: &C, x: f64) -> f64 {
        let fx = c.big(x);
        // The antiderivatives are not zero at zero: prime the state on the first sample, or the
        // first difference quotient is a huge spike.
        if !self.primed { self.primed = true; self.x1 = x; self.f1 = fx; return c.f(x); }
        let dx = x - self.x1;
        let y = if dx.abs() > 1e-6 { (fx - self.f1) / dx } else { c.f(0.5 * (x + self.x1)) };
        self.x1 = x; self.f1 = fx;
        y
    }
    /// The curve changed (a new amp or pedal): re-take the held antiderivative from the new curve,
    /// or the next difference quotient mixes two curves over one tiny step — a near-full-scale
    /// click whenever a rig changes on a playing track.
    #[inline]
    pub(crate) fn rebase<C: Curve>(&mut self, c: &C) { if self.primed { self.f1 = c.big(self.x1); } }
}

/// devices.ts clipCurve / mastering.ts makeDriveCurve: normalised, DC-free biased tanh with an
/// optional hard-clip blend (fuzz-class pedals).
#[derive(Clone, Copy)]
pub(crate) struct Clip { k: f64, b: f64, tb: f64, inv: f64, t: f64, a: f64 }
impl Clip {
    pub(crate) fn tanh(k: f64, b: f64) -> Self {
        let tb = (k * b).tanh();
        let norm = (k * (1.0 + b)).tanh() - tb;
        Self { k, b, tb, inv: 1.0 / norm.max(1e-6), t: 0.0, a: 1.0 }
    }
    /// clipCurve(hardness, asym).
    fn amp(hardness: f64, asym: f64) -> Self {
        let mut c = Self::tanh(1.0 + hardness * 14.0, asym * 0.5);
        if hardness > 0.6 { c.t = (hardness - 0.6) / 0.4; c.a = 1.0 + hardness * 8.0; }
        c
    }
}
impl Curve for Clip {
    #[inline(always)]
    fn f(&self, x: f64) -> f64 {
        let s = ((self.k * (x + self.b)).tanh() - self.tb) * self.inv;
        if self.t > 0.0 { s * (1.0 - self.t) + (x * self.a).clamp(-1.0, 1.0) * self.t } else { s }
    }
    #[inline(always)]
    fn big(&self, x: f64) -> f64 {
        let s = (ln_cosh(self.k * (x + self.b)) / self.k - self.tb * x) * self.inv;
        if self.t > 0.0 {
            let a = self.a;
            let h = if (x * a).abs() <= 1.0 { 0.5 * a * x * x } else { x.abs() - 0.5 / a };
            s * (1.0 - self.t) + h * self.t
        } else { s }
    }
}

/// `scale · tanh(g·x)`.
#[derive(Clone, Copy)]
struct ScaledTanh { g: f64, s: f64 }
impl Curve for ScaledTanh {
    #[inline(always)]
    fn f(&self, x: f64) -> f64 { self.s * (self.g * x).tanh() }
    #[inline(always)]
    fn big(&self, x: f64) -> f64 { self.s * ln_cosh(self.g * x) / self.g }
}

/// Radio grit: `tanh(g·(x + 0.12)) − tanh(0.12·g)` (zero at zero).
#[derive(Clone, Copy)]
struct Grit { g: f64, t0: f64 }
impl Curve for Grit {
    #[inline(always)]
    fn f(&self, x: f64) -> f64 { (self.g * (x + 0.12)).tanh() - self.t0 }
    #[inline(always)]
    fn big(&self, x: f64) -> f64 { ln_cosh(self.g * (x + 0.12)) / self.g - self.t0 * x }
}

/// Fractional tap after push, down to 0 samples (tap_frac stops at 1).
#[inline(always)]
fn tap0(dl: &DelayLine, d: f64) -> f64 { if d < 1.0 { dl.tap(0) + (dl.tap(1) - dl.tap(0)) * d.max(0.0) } else { dl.tap_frac(d) } }

// ═══ Amp Rack model tables (ampModels.ts, same order and values) ═══════════════
#[derive(Clone, Copy)]
struct AmpModel { stages: usize, drive_scale: f64, asym: f64, coupling_hz: f64, bright_db: f64, bass_hz: f64, mid_hz: f64, mid_q: f64, scoop_db: f64, treble_hz: f64, presence_hz: f64, resonance_hz: f64, trim_db: f64 }
const AMPS: [AmpModel; 10] = [
    AmpModel { stages: 1, drive_scale: 1.6, asym: 0.08, coupling_hz: 30.0, bright_db: 1.5, bass_hz: 90.0, mid_hz: 600.0, mid_q: 0.7, scoop_db: 0.0, treble_hz: 3200.0, presence_hz: 5000.0, resonance_hz: 90.0, trim_db: 0.0 },
    AmpModel { stages: 2, drive_scale: 3.4, asym: 0.26, coupling_hz: 48.0, bright_db: 2.0, bass_hz: 100.0, mid_hz: 500.0, mid_q: 0.6, scoop_db: -1.5, treble_hz: 2600.0, presence_hz: 4200.0, resonance_hz: 100.0, trim_db: -1.0 },
    AmpModel { stages: 2, drive_scale: 2.4, asym: 0.14, coupling_hz: 38.0, bright_db: 3.5, bass_hz: 80.0, mid_hz: 420.0, mid_q: 0.8, scoop_db: -5.0, treble_hz: 3400.0, presence_hz: 5600.0, resonance_hz: 80.0, trim_db: 0.0 },
    AmpModel { stages: 2, drive_scale: 4.2, asym: 0.22, coupling_hz: 62.0, bright_db: 2.5, bass_hz: 110.0, mid_hz: 680.0, mid_q: 0.7, scoop_db: 0.0, treble_hz: 2800.0, presence_hz: 4800.0, resonance_hz: 110.0, trim_db: -1.0 },
    AmpModel { stages: 3, drive_scale: 6.0, asym: 0.2, coupling_hz: 75.0, bright_db: 1.5, bass_hz: 120.0, mid_hz: 750.0, mid_q: 0.8, scoop_db: 1.5, treble_hz: 2600.0, presence_hz: 4400.0, resonance_hz: 120.0, trim_db: -2.0 },
    AmpModel { stages: 2, drive_scale: 3.8, asym: 0.3, coupling_hz: 55.0, bright_db: 4.0, bass_hz: 95.0, mid_hz: 900.0, mid_q: 0.5, scoop_db: 2.0, treble_hz: 3800.0, presence_hz: 6200.0, resonance_hz: 95.0, trim_db: -1.0 },
    AmpModel { stages: 4, drive_scale: 8.5, asym: 0.12, coupling_hz: 95.0, bright_db: 0.5, bass_hz: 90.0, mid_hz: 620.0, mid_q: 1.0, scoop_db: -6.0, treble_hz: 3000.0, presence_hz: 4600.0, resonance_hz: 75.0, trim_db: -3.0 },
    AmpModel { stages: 1, drive_scale: 1.15, asym: 0.02, coupling_hz: 24.0, bright_db: 2.5, bass_hz: 75.0, mid_hz: 780.0, mid_q: 0.65, scoop_db: -2.0, treble_hz: 3800.0, presence_hz: 6500.0, resonance_hz: 72.0, trim_db: 1.0 },
    AmpModel { stages: 3, drive_scale: 4.8, asym: 0.34, coupling_hz: 52.0, bright_db: 3.0, bass_hz: 105.0, mid_hz: 820.0, mid_q: 0.62, scoop_db: 1.0, treble_hz: 3100.0, presence_hz: 5400.0, resonance_hz: 105.0, trim_db: -1.5 },
    AmpModel { stages: 4, drive_scale: 9.5, asym: 0.28, coupling_hz: 35.0, bright_db: 0.0, bass_hz: 78.0, mid_hz: 430.0, mid_q: 0.75, scoop_db: 2.5, treble_hz: 2300.0, presence_hz: 3900.0, resonance_hz: 68.0, trim_db: -4.0 },
];

#[derive(Clone, Copy)]
struct CabModel { direct: bool, low_cut: f64, bump_hz: f64, bump_db: f64, notch_hz: f64, notch_db: f64, notch_q: f64, presence_hz: f64, presence_db: f64, rolloff_hz: f64, rolloff_q: f64 }
const CABS: [CabModel; 8] = [
    CabModel { direct: true, low_cut: 20.0, bump_hz: 100.0, bump_db: 0.0, notch_hz: 1500.0, notch_db: 0.0, notch_q: 1.0, presence_hz: 5000.0, presence_db: 0.0, rolloff_hz: 20000.0, rolloff_q: 0.7 },
    CabModel { direct: false, low_cut: 85.0, bump_hz: 130.0, bump_db: 3.0, notch_hz: 1700.0, notch_db: -4.0, notch_q: 1.6, presence_hz: 3400.0, presence_db: 3.0, rolloff_hz: 5200.0, rolloff_q: 1.3 },
    CabModel { direct: false, low_cut: 80.0, bump_hz: 120.0, bump_db: 2.5, notch_hz: 2100.0, notch_db: -3.0, notch_q: 1.4, presence_hz: 3800.0, presence_db: 4.5, rolloff_hz: 6000.0, rolloff_q: 1.4 },
    CabModel { direct: false, low_cut: 75.0, bump_hz: 105.0, bump_db: 5.0, notch_hz: 1600.0, notch_db: -6.0, notch_q: 1.8, presence_hz: 3000.0, presence_db: 3.0, rolloff_hz: 4600.0, rolloff_q: 1.6 },
    CabModel { direct: false, low_cut: 95.0, bump_hz: 150.0, bump_db: 2.0, notch_hz: 1300.0, notch_db: -3.0, notch_q: 1.2, presence_hz: 3600.0, presence_db: 4.0, rolloff_hz: 5600.0, rolloff_q: 1.2 },
    CabModel { direct: false, low_cut: 42.0, bump_hz: 72.0, bump_db: 5.0, notch_hz: 700.0, notch_db: -2.0, notch_q: 1.1, presence_hz: 2200.0, presence_db: 1.5, rolloff_hz: 4200.0, rolloff_q: 0.9 },
    CabModel { direct: false, low_cut: 72.0, bump_hz: 95.0, bump_db: 3.0, notch_hz: 1250.0, notch_db: -4.0, notch_q: 1.5, presence_hz: 4100.0, presence_db: 5.0, rolloff_hz: 6800.0, rolloff_q: 1.2 },
    CabModel { direct: false, low_cut: 62.0, bump_hz: 88.0, bump_db: 6.0, notch_hz: 1850.0, notch_db: -7.0, notch_q: 1.6, presence_hz: 2700.0, presence_db: 2.0, rolloff_hz: 3900.0, rolloff_q: 1.8 },
];

#[derive(Clone, Copy)]
struct MicModel { tilt_db: f64, peak_hz: f64, peak_db: f64 }
const MICS: [MicModel; 5] = [
    MicModel { tilt_db: 1.5, peak_hz: 5500.0, peak_db: 4.0 },
    MicModel { tilt_db: -2.5, peak_hz: 2200.0, peak_db: 1.5 },
    MicModel { tilt_db: 0.5, peak_hz: 8000.0, peak_db: 2.5 },
    MicModel { tilt_db: 0.4, peak_hz: 3600.0, peak_db: 3.0 },
    MicModel { tilt_db: -4.0, peak_hz: 1800.0, peak_db: 1.0 },
];

#[derive(Clone, Copy)]
struct PedalModel { pre_hp: f64, mid_hz: f64, mid_db: f64, mid_q: f64, hardness: f64, asym: f64, tone_hz: f64 }
const PEDALS: [PedalModel; 8] = [
    PedalModel { pre_hp: 720.0, mid_hz: 720.0, mid_db: 6.0, mid_q: 0.8, hardness: 0.35, asym: 0.18, tone_hz: 3200.0 },
    PedalModel { pre_hp: 220.0, mid_hz: 900.0, mid_db: 1.5, mid_q: 0.5, hardness: 0.2, asym: 0.1, tone_hz: 5200.0 },
    PedalModel { pre_hp: 90.0, mid_hz: 1000.0, mid_db: -8.0, mid_q: 0.9, hardness: 0.85, asym: 0.3, tone_hz: 2600.0 },
    PedalModel { pre_hp: 40.0, mid_hz: 1200.0, mid_db: 0.0, mid_q: 0.7, hardness: 0.05, asym: 0.04, tone_hz: 12000.0 },
    PedalModel { pre_hp: 180.0, mid_hz: 1450.0, mid_db: 3.5, mid_q: 0.9, hardness: 0.72, asym: 0.12, tone_hz: 4200.0 },
    PedalModel { pre_hp: 120.0, mid_hz: 1100.0, mid_db: 2.0, mid_q: 0.7, hardness: 0.92, asym: 0.4, tone_hz: 3500.0 },
    PedalModel { pre_hp: 55.0, mid_hz: 780.0, mid_db: 2.5, mid_q: 0.65, hardness: 0.42, asym: 0.2, tone_hz: 6200.0 },
    PedalModel { pre_hp: 850.0, mid_hz: 2100.0, mid_db: 6.0, mid_q: 0.72, hardness: 0.24, asym: 0.3, tone_hz: 7600.0 },
];

#[inline(always)]
fn pick<T: Copy, const N: usize>(t: &[T; N], v: f64) -> T { t[(v.round().max(0.0) as usize).min(N - 1)] }

// ═══ amprig ═══════════════════════════════════════════════════════════════════
// amp, gain, bass, mid, treble, presence, resonance, sagAmt, master, cab, mic, micEdge, mic2,
// micBlend, pedal1On, pedal1, pedal1Drive, pedal2On, pedal2, pedal2Drive

#[derive(Clone, Copy, Default)]
struct PedalSt { on: bool, pre: Svf, mid: Svf, drive: f64, clip: Option<Clip>, ad: [Ad; 2], tone: Svf, level: f64 }

#[derive(Clone, Copy)]
struct Stage { drive: f64, clip: Clip, ad: [Ad; 2], coupling: Svf }

/// Everything in front of the tone stack, run at 4× the host rate.
struct AmpFront { pedals: [PedalSt; 2], bright: Svf, stages: [Stage; 4], n: usize }
impl AmpFront {
    #[inline(always)]
    fn tick(&mut self, ch: usize, mut x: f64) -> f64 {
        for p in self.pedals.iter_mut() {
            if !p.on { continue; }
            let Some(c) = p.clip else { continue };
            let v = p.mid.tick(ch, p.pre.tick(ch, x)) * p.drive;
            let v = p.ad[ch].tick(&c, v);
            x = p.tone.tick(ch, v) * p.level;
        }
        x = self.bright.tick(ch, x);
        for s in self.stages[..self.n].iter_mut() {
            let v = s.ad[ch].tick(&s.clip, x * s.drive);
            x = s.coupling.tick(ch, v);
        }
        x
    }
}

pub struct AmpRig {
    sr: f64, p: P<20>, os: [Os4; 2], front: AmpFront,
    bass: Svf, scoop: Svf, mid: Svf, treble: Svf,
    sag: CompCore, sag_makeup: f64,
    resonance: Svf, presence: Svf,
    direct: bool, low_cut: Svf, bump: Svf, notch: Svf, cab_presence: Svf, rolloff: Svf,
    m1_tilt: Svf, m1_peak: Svf, m2_tilt: Svf, m2_peak: Svf, blend: f64,
    master: Smooth, model: f64, duck: f64, duck_k: f64,
}
impl AmpRig {
    pub fn new(sr: f64) -> Self {
        let st = Stage { drive: 1.0, clip: Clip::amp(0.3, 0.0), ad: [Ad::default(); 2], coupling: Svf::default() };
        Self {
            sr,
            p: P::new([4.0, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.4, 0.7, 3.0, 0.0, 0.4, 1.0, 0.0, 0.0, 0.0, 0.4, 0.0, 3.0, 0.4]),
            os: [Os4::new(), Os4::new()],
            front: AmpFront { pedals: [PedalSt::default(); 2], bright: Svf::default(), stages: [st; 4], n: 1 },
            bass: Svf::default(), scoop: Svf::default(), mid: Svf::default(), treble: Svf::default(),
            sag: CompCore::new(), sag_makeup: 1.0,
            resonance: Svf::default(), presence: Svf::default(),
            direct: false, low_cut: Svf::default(), bump: Svf::default(), notch: Svf::default(), cab_presence: Svf::default(), rolloff: Svf::default(),
            m1_tilt: Svf::default(), m1_peak: Svf::default(), m2_tilt: Svf::default(), m2_peak: Svf::default(), blend: 0.0,
            master: Smooth::new(1.0, 20.0, sr), model: f64::NAN, duck: 1.0, duck_k: 1.0 - (-1.0 / (0.012 * sr)).exp(),
        }
    }
    fn update(&mut self) {
        let (sr, v) = (self.sr, self.p.v);
        let sr4 = sr * 4.0;
        let amp = pick(&AMPS, v[0]);
        let cab = pick(&CABS, v[9]);
        let gain = c01(v[1]);
        // Pedals.
        for i in 0..2 {
            let b = 14 + i * 3;
            let pd = &mut self.front.pedals[i];
            pd.on = v[b] > 0.5;
            let m = pick(&PEDALS, v[b + 1]);
            let drv = c01(v[b + 2]);
            pd.pre.set(Mode::Hp, clamp_hz(m.pre_hp, sr4), qdb(0.7), 0.0, sr4);
            pd.mid.set(Mode::Bell, clamp_hz(m.mid_hz, sr4), m.mid_q, m.mid_db, sr4);
            pd.drive = 1.0 + drv * 18.0;
            let clip = Clip::amp(m.hardness, m.asym);
            for a in pd.ad.iter_mut() { a.rebase(&clip); }
            pd.clip = Some(clip);
            pd.tone.set(Mode::Lp, clamp_hz(m.tone_hz, sr4), qdb(0.7), 0.0, sr4);
            pd.level = 1.0 / (1.0 + drv * 2.2);
        }
        // Preamp.
        self.front.bright.set(Mode::HighShelf, 2000.0, SHELF_Q, amp.bright_db * (1.0 - gain), sr4);
        let n = amp.stages.clamp(1, 4);
        self.front.n = n;
        for i in 0..n {
            let s = &mut self.front.stages[i];
            s.drive = 1.0 + gain * amp.drive_scale * (0.6 + 0.4 * (i as f64 / (n.max(2) - 1) as f64));
            s.clip = Clip::amp(0.3 + i as f64 * 0.06, amp.asym);
            let clip = s.clip;
            for a in s.ad.iter_mut() { a.rebase(&clip); }
            s.coupling.set(Mode::Hp, clamp_hz(amp.coupling_hz * (1.0 + i as f64 * 0.15), sr4), qdb(0.7), 0.0, sr4);
        }
        // Tone stack.
        let knob = |x: f64| (c01(x) - 0.5) * 2.0;
        self.bass.set(Mode::LowShelf, clamp_hz(amp.bass_hz, sr), SHELF_Q, knob(v[2]) * 12.0, sr);
        self.scoop.set(Mode::Bell, clamp_hz(amp.mid_hz * 0.8, sr), 0.8, amp.scoop_db, sr);
        self.mid.set(Mode::Bell, clamp_hz(amp.mid_hz, sr), amp.mid_q, knob(v[3]) * 12.0, sr);
        self.treble.set(Mode::HighShelf, clamp_hz(amp.treble_hz, sr), SHELF_Q, knob(v[4]) * 12.0, sr);
        // Power amp.
        let sag = c01(v[7]);
        self.sag.set(-30.0 + (1.0 - sag) * 24.0, 1.5 + sag * 4.0, 12.0, 0.004 + sag * 0.012, 0.09 + sag * 0.25, sr);
        self.sag_makeup = db_to_gain(self.sag.compat_makeup_db());
        self.presence.set(Mode::HighShelf, clamp_hz(amp.presence_hz, sr), SHELF_Q, knob(v[5]) * 9.0, sr);
        self.resonance.set(Mode::Bell, clamp_hz(amp.resonance_hz, sr), 0.9, knob(v[6]) * 9.0, sr);
        // Cab + mics.
        self.direct = cab.direct;
        let edge = c01(v[11]);
        self.low_cut.set(Mode::Hp, clamp_hz(cab.low_cut, sr), qdb(0.8), 0.0, sr);
        self.bump.set(Mode::Bell, clamp_hz(cab.bump_hz, sr), 1.1, cab.bump_db, sr);
        self.notch.set(Mode::Bell, clamp_hz(cab.notch_hz, sr), cab.notch_q, cab.notch_db, sr);
        self.cab_presence.set(Mode::Bell, clamp_hz(cab.presence_hz, sr), 1.1, cab.presence_db * (1.0 - edge) - edge * 2.0, sr);
        self.rolloff.set(Mode::Lp, clamp_hz(cab.rolloff_hz * (1.0 - edge * 0.25), sr), qdb(cab.rolloff_q), 0.0, sr);
        let m1 = pick(&MICS, v[10]);
        let m2 = pick(&MICS, v[12]);
        self.m1_tilt.set(Mode::HighShelf, 3000.0, SHELF_Q, m1.tilt_db, sr);
        self.m1_peak.set(Mode::Bell, clamp_hz(m1.peak_hz, sr), 1.2, m1.peak_db * (1.0 - edge * 0.5), sr);
        self.m2_tilt.set(Mode::HighShelf, 3000.0, SHELF_Q, m2.tilt_db, sr);
        self.m2_peak.set(Mode::Bell, clamp_hz(m2.peak_hz, sr), 1.2, m2.peak_db * (1.0 - edge * 0.5), sr);
        self.blend = c01(v[13]);
        let comp = 1.0 / (1.0 + gain * amp.drive_scale * 0.32);
        self.master.target = c01(v[8]) * 2.0 * comp * db_to_gain(amp.trim_db);
        // A new amp or pedal model (not a knob) switches like a real channel switcher: a dip to
        // silence and a ~50 ms fade back. The new circuit's asymmetric clipping shifts the bias at
        // once, and without the dip that DC step rings through the coupling and cab filters as a
        // burst up to 7× the settled level whenever a rig changes on a playing track.
        let model = v[0].round() * 1e4 + (if self.front.pedals[0].on { 1.0 + v[15].round() } else { 0.0 }) * 1e2
            + if self.front.pedals[1].on { 1.0 + v[18].round() } else { 0.0 };
        if !self.model.is_nan() && model != self.model { self.duck = 0.0; }
        self.model = model;
    }
}
impl Device for AmpRig {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn gr_db(&self) -> f64 { self.sag.gs }
    fn latency(&self) -> u32 { OS4_LATENCY as u32 }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        if self.p.take() { self.update(); }
        for i in 0..l.len() {
            let mut y = [0.0f64; 2];
            for ch in 0..2 {
                let x = (if ch == 0 { l[i] } else { r[i] }) as f64;
                let front = &mut self.front;
                let v = self.os[ch].run(x, |s| front.tick(ch, s));
                let v = self.bass.tick(ch, v);
                let v = self.scoop.tick(ch, v);
                let v = self.mid.tick(ch, v);
                y[ch] = self.treble.tick(ch, v);
            }
            let g = db_to_gain(self.sag.tick(peak_db(y[0], y[1]))) * self.sag_makeup;
            if self.duck < 1.0 { self.duck = (self.duck + self.duck_k * (1.0 - self.duck)).min(1.0); if self.duck > 0.9999 { self.duck = 1.0; } }
            let m = self.master.next() * self.duck;
            for ch in 0..2 {
                let v = self.presence.tick(ch, self.resonance.tick(ch, y[ch] * g));
                let out = if self.direct { v } else {
                    let c = self.rolloff.tick(ch, self.cab_presence.tick(ch, self.notch.tick(ch, self.bump.tick(ch, self.low_cut.tick(ch, v)))));
                    let a = self.m1_peak.tick(ch, self.m1_tilt.tick(ch, c));
                    let b = self.m2_peak.tick(ch, self.m2_tilt.tick(ch, c));
                    a * (1.0 - self.blend) + b * self.blend
                };
                y[ch] = out * m;
            }
            l[i] = y[0] as f32; r[i] = y[1] as f32;
        }
    }
}

// ═══ lofi — filter, wow, flutter, crackle, drive, mix ═══════════════════════════
pub struct Lofi {
    sr: f64, p: P<6>, bump: Svf, dl: [DelayLine; 2], wow: Lfo, flutter: Lfo, os: [Os4; 2], ad: [Ad; 2], sat: ScaledTanh,
    roll: Svf, hp: Svf, crackle_bp: Svf, rng: Rng, align: Align, dry: Smooth, wet: Smooth, crackle: Smooth,
}
impl Lofi {
    pub fn new(sr: f64) -> Self {
        let n = (0.05 * sr) as usize + 8;
        Self {
            sr, p: P::new([3500.0, 0.35, 0.25, 0.25, 0.35, 1.0]),
            bump: Svf::new(Mode::LowShelf, 90.0, SHELF_Q, 1.5, sr),
            dl: [DelayLine::new(n), DelayLine::new(n)], wow: Lfo::default(), flutter: Lfo::default(),
            os: [Os4::new(), Os4::new()], ad: [Ad::default(); 2], sat: ScaledTanh { g: 1.0, s: 0.95 },
            roll: Svf::default(), hp: Svf::new(Mode::Hp, 85.0, qdb(0.707), 0.0, sr),
            crackle_bp: Svf::new(Mode::Bp, 1800.0, 1.2, 0.0, sr), rng: Rng(0x1234_5678),
            align: Align::new(OS4_LATENCY), dry: Smooth::new(0.0, 20.0, sr), wet: Smooth::new(1.0, 20.0, sr), crackle: Smooth::new(0.0, 20.0, sr),
        }
    }
}
impl Device for Lofi {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn latency(&self) -> u32 { OS4_LATENCY as u32 }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let sr = self.sr;
        if self.p.take() {
            let v = self.p.v;
            self.roll.set(Mode::Lp, v[0].clamp(800.0, 16000.0).min(sr * 0.49), qdb(0.707), 0.0, sr);
            self.sat = ScaledTanh { g: 1.0 + c01(v[4]) * 0.7, s: 0.95 };
            self.crackle.target = c01(v[3]) * 0.025;
            let (d, w) = equal_power(v[5]);
            self.dry.target = d; self.wet.target = w;
        }
        let v = self.p.v;
        let (wow, flut) = (c01(v[1]) * 0.0018, c01(v[2]) * 0.0006);
        for i in 0..l.len() {
            let x = [l[i] as f64, r[i] as f64];
            let d = (0.008 + wow * self.wow.sine(0.75, sr) + flut * self.flutter.tri(4.5, sr)) * sr;
            // Crackle bed: low noise plus sparse clicks, band-passed, mono.
            let mut n = self.rng.next() * 0.04;
            if (self.rng.next() + 1.0) * 0.5 < 0.0008 { n += if self.rng.next() > 0.0 { 0.08 } else { -0.08 }; }
            let crackle = self.crackle_bp.tick(0, n) * self.crackle.next();
            let (dl, dr) = self.align.tick(x[0], x[1]);
            let (gd, gw) = (self.dry.next(), self.wet.next());
            let mut y = [0.0; 2];
            for ch in 0..2 {
                let s = self.bump.tick(ch, x[ch]);
                self.dl[ch].push(s);
                let s = self.dl[ch].tap_frac(d);
                let (sat, ad) = (&self.sat, &mut self.ad[ch]);
                let s = self.os[ch].run(s, |u| ad.tick(sat, u));
                let s = self.hp.tick(ch, self.roll.tick(ch, s)) * 0.92;
                y[ch] = (s + crackle) * gw;
            }
            l[i] = (dl * gd + y[0]) as f32; r[i] = (dr * gd + y[1]) as f32;
        }
    }
}

// ═══ chipmunk — shift, formant, resonance, mix ════════════════════════════════════
/// 0.95 × 1.5 dB: the Hann grains sit 1.5 dB under the old sin grains on program (measured in
/// Chrome), so saved mixes keep their level.
const CHIP_MAKEUP: f64 = 0.95 * 1.188_502_227_437_018_5;
pub struct Chipmunk {
    sr: f64, p: P<4>, dl: [DelayLine; 2], phase: f64, step: f64, window: f64,
    hp: Svf, formant: Svf, air: Svf, dry: Smooth, wet: Smooth,
}
impl Chipmunk {
    pub fn new(sr: f64) -> Self {
        let n = (0.2 * sr) as usize + 8;
        Self {
            sr, p: P::new([460.0, 3200.0, 2.4, 1.0]), dl: [DelayLine::new(n), DelayLine::new(n)], phase: 0.0, step: 0.0, window: 0.05 * sr,
            hp: Svf::new(Mode::Hp, 220.0, qdb(0.707), 0.0, sr), formant: Svf::default(), air: Svf::new(Mode::HighShelf, 6500.0, SHELF_Q, 2.5, sr),
            dry: Smooth::new(0.0, 20.0, sr), wet: Smooth::new(1.0, 20.0, sr),
        }
    }
}
impl Device for Chipmunk {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let sr = self.sr;
        if self.p.take() {
            let v = self.p.v;
            let st = 6.0 + c01((v[0].clamp(150.0, 850.0) - 150.0) / 700.0) * 8.0;
            let ratio = 2f64.powf(st / 12.0);
            let period = (0.05 / (ratio - 1.0) * sr).round().max(128.0);
            self.step = 1.0 / period;
            self.formant.set(Mode::Bell, v[1].clamp(1200.0, 6000.0).min(sr * 0.49), v[2].clamp(0.5, 6.0), 4.5, sr);
            let (d, w) = equal_power(v[3]);
            self.dry.target = d; self.wet.target = w;
        }
        for i in 0..l.len() {
            let pa = self.phase;
            let pb = (pa + 0.5).fract();
            self.phase += self.step; if self.phase >= 1.0 { self.phase -= 1.0; }
            let (ga, gb) = ((PI * pa).sin().powi(2), (PI * pb).sin().powi(2));
            let (da, db) = ((1.0 - pa) * self.window, (1.0 - pb) * self.window);
            let (gd, gw) = (self.dry.next(), self.wet.next());
            let x = [l[i] as f64, r[i] as f64];
            let mut y = [0.0; 2];
            for ch in 0..2 {
                self.dl[ch].push(x[ch]);
                let s = tap0(&self.dl[ch], da) * ga + tap0(&self.dl[ch], db) * gb;
                let s = self.air.tick(ch, self.formant.tick(ch, self.hp.tick(ch, s))) * CHIP_MAKEUP;
                y[ch] = x[ch] * gd + s * gw;
            }
            l[i] = y[0] as f32; r[i] = y[1] as f32;
        }
    }
}

// ═══ radio — bandwidth, grit, static, whistle, mix ═══════════════════════════════
pub struct Radio {
    sr: f64, p: P<5>, hp1: Svf, hp2: Svf, horn: Svf, lp1: Svf, lp2: Svf, os: [Os4; 2], ad: [Ad; 2], grit: Grit,
    dc: DcBlock, static_bp: Svf, rng: Rng, whistle_lfo: Lfo, whistle_phase: f64, align: Align,
    dry: Smooth, wet: Smooth, stat: Smooth, whistle: Smooth,
}
impl Radio {
    pub fn new(sr: f64) -> Self {
        Self {
            sr, p: P::new([3100.0, 0.35, 0.3, 0.15, 1.0]),
            hp1: Svf::new(Mode::Hp, 440.0, qdb(1.0), 0.0, sr), hp2: Svf::new(Mode::Hp, 440.0, qdb(1.0), 0.0, sr),
            horn: Svf::new(Mode::Bell, 1850.0, 2.8, 6.5, sr), lp1: Svf::default(), lp2: Svf::default(),
            os: [Os4::new(), Os4::new()], ad: [Ad::default(); 2], grit: Grit { g: 1.0, t0: 0.12f64.tanh() }, dc: DcBlock::new(12.0, sr),
            static_bp: Svf::new(Mode::Bp, 1900.0, 1.4, 0.0, sr), rng: Rng(0x2545_F491), whistle_lfo: Lfo::default(), whistle_phase: 0.0,
            align: Align::new(OS4_LATENCY), dry: Smooth::new(0.0, 20.0, sr), wet: Smooth::new(1.0, 20.0, sr), stat: Smooth::new(0.0, 20.0, sr), whistle: Smooth::new(0.0, 20.0, sr),
        }
    }
}
impl Device for Radio {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn latency(&self) -> u32 { OS4_LATENCY as u32 }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let sr = self.sr;
        if self.p.take() {
            let v = self.p.v;
            let bw = v[0].clamp(1600.0, 5000.0).min(sr * 0.49);
            self.lp1.set(Mode::Lp, bw, qdb(1.1), 0.0, sr);
            self.lp2.set(Mode::Lp, bw, qdb(1.1), 0.0, sr);
            let g = 1.0 + c01(v[1]) * 4.5;
            self.grit = Grit { g, t0: (0.12 * g).tanh() };
            self.stat.target = c01(v[2]) * 0.15;
            self.whistle.target = c01(v[3]) * 0.04;
            let (d, w) = equal_power(v[4]);
            self.dry.target = d; self.wet.target = w;
        }
        for i in 0..l.len() {
            let x = [l[i] as f64, r[i] as f64];
            let mut n = self.rng.next() * 0.18;
            if (self.rng.next() + 1.0) * 0.5 < 0.002 { n += self.rng.next() * 0.7; }
            let stat = self.static_bp.tick(0, n) * self.stat.next();
            let f = 1680.0 + 45.0 * self.whistle_lfo.sine(0.8, sr);
            let wh = (2.0 * PI * self.whistle_phase).sin() * self.whistle.next();
            self.whistle_phase += f / sr; if self.whistle_phase >= 1.0 { self.whistle_phase -= 1.0; }
            let (dl, dr) = self.align.tick(x[0], x[1]);
            let (gd, gw) = (self.dry.next(), self.wet.next());
            let mut y = [0.0; 2];
            for ch in 0..2 {
                let s = self.horn.tick(ch, self.hp2.tick(ch, self.hp1.tick(ch, x[ch])));
                let (grit, ad) = (&self.grit, &mut self.ad[ch]);
                let s = self.os[ch].run(s, |u| ad.tick(grit, u));
                let s = self.dc.tick(ch, self.lp2.tick(ch, self.lp1.tick(ch, s))) * 1.25;
                y[ch] = (s + stat + wh) * gw;
            }
            l[i] = (dl * gd + y[0]) as f32; r[i] = (dr * gd + y[1]) as f32;
        }
    }
}

// ═══ boost — punch, air, drive, ceiling, mix ═══════════════════════════════════════
pub struct Boost {
    sr: f64, p: P<5>, sub: Svf, dip: Svf, presence: Svf, air: Svf, core: CompCore, la: Align, os: [Os4; 2],
    align: Align, makeup: Smooth, ceiling: Smooth, dry: Smooth, wet: Smooth,
}
impl Boost {
    pub fn new(sr: f64) -> Self {
        let la = comp_la(sr);
        Self {
            sr, p: P::new([0.6, 0.5, 0.5, -0.3, 1.0]),
            sub: Svf::default(), dip: Svf::new(Mode::Bell, 400.0, 1.0, -1.0, sr), presence: Svf::default(), air: Svf::default(),
            core: CompCore::new(), la: Align::new(la), os: [Os4::new(), Os4::new()],
            align: Align::new(la + OS4_LATENCY), makeup: Smooth::new(1.0, 20.0, sr), ceiling: Smooth::new(1.0, 20.0, sr),
            dry: Smooth::new(0.0, 20.0, sr), wet: Smooth::new(1.0, 20.0, sr),
        }
    }
}
/// The maximizer curve. The Web Audio table was laid out over x = −2..2, but a WaveShaper maps its
/// ±1 input across the whole table, so what everyone heard was the curve at 2× the input (then a
/// hard stop at ±1 in). Same 2× drive here, without the stop.
#[inline(always)]
fn maximize(x: f64) -> f64 { let x = 2.0 * x; x / (1.0 + x.abs().powi(3)).cbrt() * 0.98 }

impl Device for Boost {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn gr_db(&self) -> f64 { self.core.gs }
    fn latency(&self) -> u32 { (comp_la(self.sr) + OS4_LATENCY) as u32 }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let sr = self.sr;
        if self.p.take() {
            let v = self.p.v;
            let (punch, air, drive) = (c01(v[0]), c01(v[1]), c01(v[2]));
            self.sub.set(Mode::LowShelf, 75.0, SHELF_Q, punch * 2.8, sr);
            self.presence.set(Mode::Bell, 2800.0, 1.2, air * 1.8, sr);
            self.air.set(Mode::HighShelf, 9500.0f64.min(sr * 0.45), SHELF_Q, air * 2.8, sr);
            self.core.set(-12.0 - drive * 8.0, 2.2, 16.0, 0.008, 0.08, sr);
            self.makeup.target = (1.05 + drive * 0.28) * db_to_gain(self.core.compat_makeup_db());
            self.ceiling.target = db_to_gain(v[3].clamp(-4.0, 0.0));
            let (d, w) = equal_power(v[4]);
            self.dry.target = d; self.wet.target = w;
        }
        for i in 0..l.len() {
            let x = [l[i] as f64, r[i] as f64];
            let mut s = [0.0; 2];
            for ch in 0..2 { s[ch] = self.air.tick(ch, self.presence.tick(ch, self.dip.tick(ch, self.sub.tick(ch, x[ch])))); }
            let g = db_to_gain(self.core.tick(peak_db(s[0], s[1]))) * self.makeup.next();
            let (a, b) = self.la.tick(s[0], s[1]);
            let (dl, dr) = self.align.tick(x[0], x[1]);
            let (gd, gw, c) = (self.dry.next(), self.wet.next(), self.ceiling.next());
            let yl = self.os[0].run(a * g, maximize) * c;
            let yr = self.os[1].run(b * g, maximize) * c;
            l[i] = (dl * gd + yl * gw) as f32; r[i] = (dr * gd + yr * gw) as f32;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(d: &mut dyn Device, inp: &[(f32, f32)]) -> Vec<(f32, f32)> {
        let mut out = Vec::with_capacity(inp.len());
        for chunk in inp.chunks(128) {
            let mut l: Vec<f32> = chunk.iter().map(|v| v.0).collect();
            let mut r: Vec<f32> = chunk.iter().map(|v| v.1).collect();
            d.process(&mut l, &mut r);
            out.extend(l.into_iter().zip(r));
        }
        out
    }
    fn sine(f: f64, amp: f64, n: usize, sr: f64) -> Vec<(f32, f32)> {
        (0..n).map(|i| { let v = (amp * (2.0 * PI * f * i as f64 / sr).sin()) as f32; (v, v) }).collect()
    }
    fn rms(v: &[(f32, f32)]) -> f64 { (v.iter().map(|s| (s.0 as f64).powi(2)).sum::<f64>() / v.len() as f64).sqrt() }
    fn mean(v: &[(f32, f32)]) -> f64 { v.iter().map(|s| s.0 as f64).sum::<f64>() / v.len() as f64 }

    #[test]
    fn clip_antiderivative_matches_curve() {
        for c in [Clip::amp(0.35, 0.18), Clip::amp(0.92, 0.4), Clip::tanh(4.0, 0.1)] {
            for k in -40..40 {
                let x = k as f64 * 0.07;
                let h = 1e-5;
                let num = (c.big(x + h) - c.big(x - h)) / (2.0 * h);
                assert!((num - c.f(x)).abs() < 1e-4, "x {x}: {num} vs {}", c.f(x));
            }
        }
    }

    #[test]
    fn amprig_every_model_is_finite_and_sounds() {
        let sr = 48000.0;
        let inp = sine(196.0, 0.4, 24000, sr);
        for amp in 0..10 {
            for cab in [0, 3, 7] {
                let mut d = AmpRig::new(sr);
                d.set_param(0, amp as f64); d.set_param(9, cab as f64); d.set_param(1, 0.8);
                d.set_param(14, 1.0); d.set_param(15, 2.0); d.set_param(16, 0.9);
                let out = run(&mut d, &inp);
                let pk = out.iter().fold(0.0f32, |m, s| m.max(s.0.abs()));
                assert!(out.iter().all(|s| s.0.is_finite()) && pk < 16.0, "amp {amp} cab {cab} peak {pk}");
                let level = rms(&out[8000..]);
                assert!(level > 0.02, "amp {amp} cab {cab} silent: {level}");
            }
        }
    }

    #[test]
    fn amprig_changes_amp_under_signal_without_a_click() {
        // switching amp and pedal while a note plays: the first blocks after the change must not
        // jump far above where the new rig settles (the ADAA state is re-taken from the new curves)
        let sr = 48000.0;
        let inp = sine(110.0, 0.02, 128 * 40, sr);
        let mut worst = 0.0f64;
        for amp in 0..10 {
            for pedal in [-1i32, 2, 7] {
                let mut d = AmpRig::new(sr);
                let mut out = run(&mut d, &inp[..128 * 20]);
                d.set_param(0, amp as f64); d.set_param(1, 0.8);
                if pedal >= 0 { d.set_param(14, 1.0); d.set_param(15, pedal as f64); d.set_param(16, 0.7); }
                out.extend(run(&mut d, &inp[128 * 20..]));
                let pk = |a: &[(f32, f32)]| a.iter().fold(0.0f64, |m, s| m.max(s.0.abs() as f64));
                let after = pk(&out[128 * 20..128 * 22]);
                let steady = pk(&out[128 * 30..]);
                worst = worst.max(after / steady.max(1e-6));
            }
        }
        assert!(worst < 2.0, "switch transient {worst:.2}x the settled peak");
    }

    #[test]
    fn radio_grit_adds_no_dc() {
        let sr = 48000.0;
        let mut d = Radio::new(sr);
        d.set_param(1, 1.0); d.set_param(2, 0.0); d.set_param(3, 0.0);
        let out = run(&mut d, &sine(1000.0, 0.5, 48000, sr));
        let m = mean(&out[24000..]);
        assert!(m.abs() < 0.002, "radio dc {m}");
    }

    #[test]
    fn chipmunk_windows_sum_flat_and_pitch_goes_up() {
        let sr = 48000.0;
        let mut d = Chipmunk::new(sr);
        d.set_param(0, 150.0); // +6 semitones
        let out = run(&mut d, &sine(400.0, 0.3, 48000, sr));
        // Count zero crossings of the wet signal over the last half second: ~ 400·2^(6/12) Hz.
        let tail = &out[24000..];
        let zc = tail.windows(2).filter(|w| (w[0].0 >= 0.0) != (w[1].0 >= 0.0)).count() as f64 / 2.0 / 0.5;
        assert!((zc - 400.0 * 2f64.powf(0.5)).abs() < 25.0, "chipmunk pitch {zc}");
        let mut t = 0.0f64; let mut g = 0.0f64;
        for k in 0..100 { let p = k as f64 / 100.0; let s = (PI * p).sin().powi(2) + (PI * ((p + 0.5).fract())).sin().powi(2); t = t.max((s - 1.0).abs()); g += s; }
        assert!(t < 1e-9 && (g / 100.0 - 1.0).abs() < 1e-9);
    }

    #[test]
    fn boost_dry_mix_is_aligned() {
        let sr = 48000.0;
        // At 50 % mix with everything flat-ish, a low sine must not comb (would dip if misaligned).
        let mut d = Boost::new(sr);
        d.set_param(0, 0.0); d.set_param(1, 0.0); d.set_param(2, 0.0); d.set_param(4, 0.5);
        let out = run(&mut d, &sine(3000.0, 0.05, 48000, sr));
        let r = rms(&out[24000..]) / (0.05 / 2f64.sqrt());
        assert!(r > 1.2, "boost 50% mix level ratio {r} (comb notch?)");
        assert!(d.gr_db() <= 0.0);
    }

    #[test]
    fn lofi_finite_with_crackle() {
        let sr = 44100.0;
        let mut d = Lofi::new(sr);
        d.set_param(3, 1.0); d.set_param(1, 1.0); d.set_param(2, 1.0);
        let out = run(&mut d, &sine(220.0, 0.8, 44100, sr));
        assert!(out.iter().all(|s| s.0.is_finite() && s.0.abs() < 2.0));
        assert!(rms(&out[22050..]) > 0.1);
    }
}
