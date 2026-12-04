// Batch 2 of The Pressing: modulation and DJ/performance devices.
//
// The Web Audio versions were limited in three ways that this port removes:
//   • any feedback loop through a DelayNode is clamped to ≥ 128 samples (one render quantum), so
//     the flanger, comb and phaser feedback never sat where the knobs said (a 2000 Hz comb rang
//     at ~344 Hz); here feedback is one sample;
//   • modulated delays used linear interpolation (dull, zippery); here they use 4-point Hermite;
//   • the Stutter clock was a main-thread setInterval (jitter of several ms); here every step is
//     sample-accurate on the audio thread, and the freeze edges are click-free crossfades.
// Parameter order = the TS descriptor's `params` order (see devices.rs header).

use crate::devices::Device;
use crate::dsp::*;
use crate::dynamics::*;
use std::f64::consts::{FRAC_PI_2, PI};

struct P<const N: usize> { v: [f64; N], dirty: bool }
impl<const N: usize> P<N> {
    fn new(d: [f64; N]) -> Self { Self { v: d, dirty: true } }
    fn set(&mut self, i: usize, x: f64) { if i < N && x.is_finite() && self.v[i] != x { self.v[i] = x; self.dirty = true; } }
    fn take(&mut self) -> bool { let d = self.dirty; self.dirty = false; d }
}

/// Web Audio StereoPannerNode on a stereo input (equal-power, per the spec).
#[inline(always)]
pub(crate) fn pan_stereo(l: f64, r: f64, pan: f64) -> (f64, f64) {
    let p = pan.clamp(-1.0, 1.0);
    if p <= 0.0 {
        let x = (p + 1.0) * FRAC_PI_2;
        (l + r * x.cos(), r * x.sin())
    } else {
        let x = p * FRAC_PI_2;
        (l * x.cos(), r + l * x.sin())
    }
}

const DIVISIONS: [f64; 4] = [1.0, 2.0, 4.0, 8.0];
fn division(v: f64) -> f64 { DIVISIONS[v.round().clamp(0.0, 3.0) as usize] }

// ═══ chorus — rate, depth, delay, spread, mix ══════════════════════════════════
pub struct Chorus { sr: f64, p: P<5>, dl: [DelayLine; 2], lfo: Lfo, dry: Smooth, wet: Smooth }
impl Chorus {
    pub fn new(sr: f64) -> Self { Self { sr, p: P::new([0.8, 0.5, 0.4, 0.7, 50.0]), dl: [DelayLine::new((0.1 * sr) as usize), DelayLine::new((0.1 * sr) as usize)], lfo: Lfo::default(), dry: Smooth::new(0.7, 20.0, sr), wet: Smooth::new(0.35, 20.0, sr) } }
}
impl Device for Chorus {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let v = self.p.v; let sr = self.sr;
        if self.p.take() { let (d, w) = equal_power(v[4] / 100.0); self.dry.target = d; self.wet.target = w * 0.5; }
        let base = (0.012 + v[2].clamp(0.0, 1.0) * 0.02) * sr;
        let depth = v[1].clamp(0.0, 1.0) * 0.006 * sr;
        let rate = v[0].clamp(0.01, 40.0);
        let spread = v[3].clamp(0.0, 1.0);
        for i in 0..l.len() {
            let (xl, xr) = (l[i] as f64, r[i] as f64);
            self.dl[0].push(xl); self.dl[1].push(xr);
            let m = self.lfo.sine(rate, sr) * depth;
            let d1 = base + m; let d2 = base * 1.15 - m; // second voice 180° out
            let (a1l, a1r) = pan_stereo(self.dl[0].tap_frac(d1), self.dl[1].tap_frac(d1), -spread);
            let (a2l, a2r) = pan_stereo(self.dl[0].tap_frac(d2), self.dl[1].tap_frac(d2), spread);
            let (d, w) = (self.dry.next(), self.wet.next());
            l[i] = (xl * d + (a1l + a2l) * w) as f32; r[i] = (xr * d + (a1r + a2r) * w) as f32;
        }
    }
}

// ═══ ensemble — rate, depth, width, mix ════════════════════════════════════════
pub struct Ensemble { sr: f64, p: P<4>, dl: [DelayLine; 2], a: Lfo, b: Lfo, dry: Smooth, wet: Smooth }
impl Ensemble {
    pub fn new(sr: f64) -> Self { Self { sr, p: P::new([0.5, 0.5, 100.0, 55.0]), dl: [DelayLine::new((0.06 * sr) as usize), DelayLine::new((0.06 * sr) as usize)], a: Lfo::default(), b: Lfo { phase: 0.25 }, dry: Smooth::new(0.6, 20.0, sr), wet: Smooth::new(0.4, 20.0, sr) } }
}
impl Device for Ensemble {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let v = self.p.v; let sr = self.sr;
        if self.p.take() { let (d, w) = equal_power(v[3] / 100.0); self.dry.target = d; self.wet.target = w * 0.5; }
        let rate = v[0].clamp(0.05, 8.0);
        let depth = v[1].clamp(0.0, 1.0) * 0.004 * sr;
        let spread = (v[2] / 100.0).clamp(0.0, 1.0);
        for i in 0..l.len() {
            let (xl, xr) = (l[i] as f64, r[i] as f64);
            self.dl[0].push(xl); self.dl[1].push(xr);
            let ma = self.a.sine(rate, sr) * depth;
            let mb = self.b.tri(rate * 1.31, sr) * depth * 0.8;
            let mods = [ma, -ma, mb, -mb];
            let (mut wl, mut wr) = (0.0, 0.0);
            for (k, m) in mods.iter().enumerate() {
                let d = (0.012 + k as f64 * 0.004) * sr + m;
                let pan = ((k as f64 / 3.0) * 2.0 - 1.0) * spread;
                let (pl, pr) = pan_stereo(self.dl[0].tap_frac(d), self.dl[1].tap_frac(d), pan);
                wl += pl; wr += pr;
            }
            let (d, w) = (self.dry.next(), self.wet.next());
            l[i] = (xl * d + wl * w) as f32; r[i] = (xr * d + wr * w) as f32;
        }
    }
}

// ═══ flanger — rate, depth, center, feedback, mix ══════════════════════════════
pub struct Flanger { sr: f64, p: P<5>, dl: [DelayLine; 2], fbs: [f64; 2], lfo: Lfo, dry: Smooth, wet: Smooth }
impl Flanger {
    pub fn new(sr: f64) -> Self { Self { sr, p: P::new([0.25, 0.6, 0.35, 55.0, 50.0]), dl: [DelayLine::new((0.05 * sr) as usize), DelayLine::new((0.05 * sr) as usize)], fbs: [0.0; 2], lfo: Lfo::default(), dry: Smooth::new(0.7, 20.0, sr), wet: Smooth::new(0.7, 20.0, sr) } }
}
impl Device for Flanger {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let v = self.p.v; let sr = self.sr;
        if self.p.take() { let (d, w) = equal_power(v[4] / 100.0); self.dry.target = d; self.wet.target = w; }
        let center = 0.0015 + v[2].clamp(0.0, 1.0) * 0.008;
        let depth = v[1].clamp(0.0, 1.0) * center * 0.9;
        let fb = (v[3] / 100.0).clamp(-0.92, 0.92);
        let rate = v[0].clamp(0.01, 40.0);
        for i in 0..l.len() {
            let x = [l[i] as f64, r[i] as f64];
            let d = ((center + self.lfo.sine(rate, sr) * depth) * sr).max(1.0);
            let (dg, wg) = (self.dry.next(), self.wet.next());
            let mut y = [0.0; 2];
            for ch in 0..2 {
                // Write input + feedback; the tap is the delayed (wet) signal.
                self.dl[ch].push(x[ch] + self.fbs[ch] * fb);
                let w = self.dl[ch].tap_frac(d);
                self.fbs[ch] = (w * 0.999).clamp(-4.0, 4.0);
                y[ch] = x[ch] * dg + w * wg;
            }
            l[i] = y[0] as f32; r[i] = y[1] as f32;
        }
    }
}

// ═══ phaser — rate, depth, center, stages, feedback, mix ═══════════════════════
pub struct Phaser { sr: f64, p: P<6>, ap: [Svf; 12], lfo: Lfo, fbs: [f64; 2], tick: u32, dry: Smooth, wet: Smooth }
impl Phaser {
    pub fn new(sr: f64) -> Self { Self { sr, p: P::new([0.4, 0.6, 900.0, 4.0, 30.0, 50.0]), ap: [Svf::default(); 12], lfo: Lfo::default(), fbs: [0.0; 2], tick: 0, dry: Smooth::new(0.7, 20.0, sr), wet: Smooth::new(0.7, 20.0, sr) } }
}
impl Device for Phaser {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let v = self.p.v; let sr = self.sr;
        if self.p.take() { let (d, w) = equal_power(v[5] / 100.0); self.dry.target = d; self.wet.target = w; }
        let center = clamp_hz(v[2], sr);
        let active = v[3].round().clamp(2.0, 12.0) as usize;
        let depth = v[1].clamp(0.0, 1.0) * center * 0.8;
        let fb = (v[4] / 100.0).clamp(0.0, 0.85);
        let rate = v[0].clamp(0.01, 40.0);
        for i in 0..l.len() {
            let m = self.lfo.sine(rate, sr) * depth;
            if self.tick == 0 {
                for (k, ap) in self.ap.iter_mut().enumerate().take(active) {
                    ap.set(Mode::Allpass, (center * (1.0 + k as f64 * 0.4) + m).clamp(16.0, sr * 0.45), 0.55, 0.0, sr);
                }
            }
            self.tick = (self.tick + 1) % 8;
            let x = [l[i] as f64, r[i] as f64];
            let (dg, wg) = (self.dry.next(), self.wet.next());
            let mut y = [0.0; 2];
            for ch in 0..2 {
                let mut s = x[ch] + self.fbs[ch] * fb;
                for ap in self.ap.iter_mut().take(active) { s = ap.tick(ch, s); }
                self.fbs[ch] = s.clamp(-4.0, 4.0);
                y[ch] = x[ch] * dg + s * wg;
            }
            l[i] = y[0] as f32; r[i] = y[1] as f32;
        }
    }
}

// ═══ tremolo — rate, depth │ autopan — rate, depth │ vibrato — rate, depth ═══════
pub struct Tremolo { sr: f64, p: P<2>, lfo: Lfo, kind: u8 }
impl Tremolo {
    /// kind 0 tremolo, 1 auto-pan, 2 vibrato.
    pub fn new(sr: f64, kind: u8) -> Self {
        let d = match kind { 0 => [5.0, 0.6], 1 => [1.0, 0.8], _ => [5.0, 0.4] };
        Self { sr, p: P::new(d), lfo: Lfo::default(), kind }
    }
}
pub struct Vibrato { t: Tremolo, dl: [DelayLine; 2] }
impl Vibrato { pub fn new(sr: f64) -> Self { Self { t: Tremolo::new(sr, 2), dl: [DelayLine::new((0.05 * sr) as usize), DelayLine::new((0.05 * sr) as usize)] } } }
impl Device for Tremolo {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let v = self.p.v; let sr = self.sr;
        let rate = v[0].clamp(0.01, 40.0);
        let depth = v[1].clamp(0.0, 1.0);
        for i in 0..l.len() {
            let s = self.lfo.sine(rate, sr);
            let (xl, xr) = (l[i] as f64, r[i] as f64);
            let (yl, yr) = if self.kind == 1 { pan_stereo(xl, xr, depth * s) } else { let g = 1.0 - depth * 0.5 + depth * 0.5 * s; (xl * g, xr * g) };
            l[i] = yl as f32; r[i] = yr as f32;
        }
    }
}
impl Device for Vibrato {
    fn set_param(&mut self, i: usize, v: f64) { self.t.p.set(i, v); }
    fn latency(&self) -> u32 { (0.008 * self.t.sr) as u32 }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let v = self.t.p.v; let sr = self.t.sr;
        let rate = v[0].clamp(0.01, 40.0);
        let depth = v[1].clamp(0.0, 1.0) * 0.004 * sr;
        for i in 0..l.len() {
            let d = 0.008 * sr + self.t.lfo.sine(rate, sr) * depth;
            self.dl[0].push(l[i] as f64); self.dl[1].push(r[i] as f64);
            l[i] = self.dl[0].tap_frac(d) as f32; r[i] = self.dl[1].tap_frac(d) as f32;
        }
    }
}

// ═══ rotary — speed, depth ═════════════════════════════════════════════════════
/// Leslie-style. The horn's tremolo is a rotation (L and R in quadrature), not a mono pulse.
pub struct Rotary { sr: f64, p: P<2>, lo: Lr4, hi: Lr4, dl: [DelayLine; 2], horn: Lfo, drum: Lfo, horn_hz: f64, drum_hz: f64 }
impl Rotary {
    pub fn new(sr: f64) -> Self { Self { sr, p: P::new([0.5, 0.6]), lo: Lr4::new(false, 800.0, sr), hi: Lr4::new(true, 800.0, sr), dl: [DelayLine::new((0.05 * sr) as usize), DelayLine::new((0.05 * sr) as usize)], horn: Lfo::default(), drum: Lfo::default(), horn_hz: 3.9, drum_hz: 3.3 } }
}
impl Device for Rotary {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let v = self.p.v; let sr = self.sr;
        let speed = v[0].clamp(0.0, 1.0); let depth = v[1].clamp(0.0, 1.0);
        let target = 0.8 + speed * 6.2;
        // The rotors spin up and down instead of jumping (horn ~0.8 s, heavier drum ~2.5 s).
        let (kh, kd) = (tc_coef(0.8 / 4.6, sr), tc_coef(2.5 / 4.6, sr));
        for i in 0..l.len() {
            self.horn_hz = target + (self.horn_hz - target) * kh;
            self.drum_hz = target * 0.85 + (self.drum_hz - target * 0.85) * kd;
            let hp = self.horn.phase * 2.0 * PI;
            let _ = self.horn.sine(self.horn_hz, sr);
            let ds = self.drum.sine(self.drum_hz, sr);
            let x = [l[i] as f64, r[i] as f64];
            let d = 0.004 * sr + hp.sin() * depth * 0.0022 * sr;
            let mut y = [0.0; 2];
            for ch in 0..2 {
                let h = self.hi.tick(ch, x[ch]);
                let lo = self.lo.tick(ch, x[ch]);
                self.dl[ch].push(h);
                let rot = if ch == 0 { hp.sin() } else { hp.cos() };
                let ha = 1.0 - depth * 0.35 + depth * 0.35 * rot;
                let da = 1.0 - depth * 0.2 + depth * 0.2 * ds;
                y[ch] = self.dl[ch].tap_frac(d) * ha + lo * da;
            }
            l[i] = y[0] as f32; r[i] = y[1] as f32;
        }
    }
}

// ═══ comb — freq, feedback, mix ═══════════════════════════════════════════════
pub struct Comb { sr: f64, p: P<3>, dl: [DelayLine; 2], fbs: [f64; 2], dry: Smooth, wet: Smooth, per: Smooth }
impl Comb {
    pub fn new(sr: f64) -> Self { Self { sr, p: P::new([220.0, 70.0, 50.0]), dl: [DelayLine::new((0.05 * sr) as usize), DelayLine::new((0.05 * sr) as usize)], fbs: [0.0; 2], dry: Smooth::new(0.7, 20.0, sr), wet: Smooth::new(0.7, 20.0, sr), per: Smooth::new(sr / 220.0, 30.0, sr) } }
}
impl Device for Comb {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let v = self.p.v; let sr = self.sr;
        if self.p.take() { let (d, w) = equal_power(v[2] / 100.0); self.dry.target = d; self.wet.target = w; self.per.target = sr / v[0].clamp(25.0, 2000.0); }
        let fb = (v[1] / 100.0).clamp(-0.95, 0.95);
        for i in 0..l.len() {
            let x = [l[i] as f64, r[i] as f64];
            let d = self.per.next().max(1.0);
            let (dg, wg) = (self.dry.next(), self.wet.next());
            let mut y = [0.0; 2];
            for ch in 0..2 {
                self.dl[ch].push(x[ch] + self.fbs[ch] * fb);
                let w = self.dl[ch].tap_frac(d);
                self.fbs[ch] = w.clamp(-4.0, 4.0);
                y[ch] = x[ch] * dg + w * wg;
            }
            l[i] = y[0] as f32; r[i] = y[1] as f32;
        }
    }
}

// ═══ ringmod — freq, mix ════════════════════════════════════════════════════════
pub struct RingMod { sr: f64, p: P<2>, lfo: Lfo, dry: Smooth, wet: Smooth }
impl RingMod { pub fn new(sr: f64) -> Self { Self { sr, p: P::new([300.0, 100.0]), lfo: Lfo::default(), dry: Smooth::new(0.0, 20.0, sr), wet: Smooth::new(1.0, 20.0, sr) } } }
impl Device for RingMod {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let v = self.p.v; let sr = self.sr;
        if self.p.take() { let (d, w) = equal_power(v[1] / 100.0); self.dry.target = d; self.wet.target = w; }
        let f = v[0].clamp(1.0, 8000.0);
        for i in 0..l.len() {
            let c = self.lfo.sine(f, sr);
            let (d, w) = (self.dry.next(), self.wet.next());
            l[i] = (l[i] as f64 * (d + w * c)) as f32; r[i] = (r[i] as f64 * (d + w * c)) as f32;
        }
    }
}

// ═══ freqshift — shift, feedback, mix ══════════════════════════════════════════
/// 90° allpass pair (Niemitalo): two cascades of 4 second-order-in-z² allpasses whose outputs are
/// in quadrature across ~15 Hz – 20 kHz. Zero latency, unlike the 511-tap FIR it replaces.
#[derive(Clone, Copy, Default)]
struct Hilbert { x1: [[f64; 2]; 8], y1: [[f64; 2]; 8], d: f64 }
const HB_A: [f64; 4] = [0.479_401_717_169_590_3, 0.876_218_493_539_500_2, 0.976_598_589_884_635_9, 0.997_499_255_935_534_5];
const HB_B: [f64; 4] = [0.161_758_498_367_169_6, 0.733_028_932_341_630_7, 0.945_349_700_329_111_6, 0.990_599_156_684_758_6];
impl Hilbert {
    /// Returns (re, im).
    #[inline(always)]
    fn tick(&mut self, x: f64) -> (f64, f64) {
        let mut a = x;
        for k in 0..4 { let c = HB_A[k]; let y = c * (a + self.y1[k][1]) - self.x1[k][1]; self.x1[k][1] = self.x1[k][0]; self.x1[k][0] = a; self.y1[k][1] = self.y1[k][0]; self.y1[k][0] = y; a = y; }
        let mut b = x;
        for k in 0..4 { let c = HB_B[k]; let j = k + 4; let y = c * (b + self.y1[j][1]) - self.x1[j][1]; self.x1[j][1] = self.x1[j][0]; self.x1[j][0] = b; self.y1[j][1] = self.y1[j][0]; self.y1[j][0] = y; b = y; }
        // Path A carries a one-sample delay relative to B.
        let re = self.d; self.d = a;
        (re, b)
    }
}
pub struct FreqShift { sr: f64, p: P<3>, hb: [Hilbert; 2], fbl: [DelayLine; 2], phase: f64, dry: Smooth, wet: Smooth }
impl FreqShift {
    pub fn new(sr: f64) -> Self { Self { sr, p: P::new([100.0, 0.0, 100.0]), hb: [Hilbert::default(); 2], fbl: [DelayLine::new((0.03 * sr) as usize), DelayLine::new((0.03 * sr) as usize)], phase: 0.0, dry: Smooth::new(0.0, 20.0, sr), wet: Smooth::new(1.0, 20.0, sr) } }
}
impl Device for FreqShift {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let v = self.p.v; let sr = self.sr;
        if self.p.take() { let (d, w) = equal_power(v[2] / 100.0); self.dry.target = d; self.wet.target = w; }
        let shift = v[0].clamp(-2000.0, 2000.0);
        let fb = v[1].clamp(0.0, 0.9);
        let fbd = (0.02 * sr) as usize;
        for i in 0..l.len() {
            let th = 2.0 * PI * self.phase;
            self.phase += shift / sr; self.phase -= self.phase.floor();
            let (c, s) = (th.cos(), th.sin());
            let x = [l[i] as f64, r[i] as f64];
            let (dg, wg) = (self.dry.next(), self.wet.next());
            let mut y = [0.0; 2];
            for ch in 0..2 {
                let inp = x[ch] + self.fbl[ch].tap(fbd) * fb;
                let (re, im) = self.hb[ch].tick(inp);
                // Single-sideband: path B lags path A by 90°, so this sum keeps the upper sideband
                // (+ shift up, − down; the sign rides `shift`). Opposite sideband measures ~−49 dB.
                let w = re * c + im * s;
                self.fbl[ch].push(w.clamp(-4.0, 4.0));
                y[ch] = x[ch] * dg + w * wg;
            }
            l[i] = y[0] as f32; r[i] = y[1] as f32;
        }
    }
}

// ═══ autofilter — mode, cutoff, res, drive, rate, depth ════════════════════════
pub struct AutoFilter { sr: f64, p: P<6>, f: Svf, lfo: Lfo, tick: u32, sat: Sat, os: [Os4; 2], ad: [Adaa; 2] }
impl AutoFilter {
    pub fn new(sr: f64) -> Self { Self { sr, p: P::new([0.0, 1200.0, 2.0, 0.0, 0.5, 0.0]), f: Svf::default(), lfo: Lfo::default(), tick: 0, sat: Sat::new(SatType::Classic, 0.0, 0.1), os: [Os4::new(), Os4::new()], ad: [Adaa::default(); 2] } }
}
impl Device for AutoFilter {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn latency(&self) -> u32 { OS4_LATENCY as u32 }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let v = self.p.v; let sr = self.sr;
        let mode = v[0].round() as i32;
        let cutoff = clamp_hz(v[1], sr);
        let res = v[2].clamp(0.3, 18.0);
        let drive = v[3].clamp(0.0, 1.0);
        if self.p.take() { self.sat = Sat::new(SatType::Classic, drive * 0.7, 0.1); }
        // Web Audio's lowpass/highpass Q is in dB; bandpass Q is linear. Keep each knob's feel.
        let (m, q) = match mode { 1 => (Mode::Hp, db_to_gain(res)), 2 => (Mode::Bp, res), _ => (Mode::Lp, db_to_gain(res)) };
        let depth = v[5].clamp(0.0, 1.0) * cutoff * 0.85;
        let rate = v[4].clamp(0.01, 40.0);
        let (sat, dry_drive) = (self.sat, drive < 0.01);
        for i in 0..l.len() {
            let mo = self.lfo.sine(rate, sr) * depth;
            if self.tick == 0 { self.f.set(m, (cutoff + mo).clamp(16.0, sr * 0.45), q, 0.0, sr); }
            self.tick = (self.tick + 1) % 8;
            let [a0, a1] = &mut self.ad;
            let xl = self.os[0].run(l[i] as f64, |x| if dry_drive { x } else { a0.tick(&sat, x) });
            let xr = self.os[1].run(r[i] as f64, |x| if dry_drive { x } else { a1.tick(&sat, x) });
            l[i] = self.f.tick(0, xl) as f32; r[i] = self.f.tick(1, xr) as f32;
        }
    }
}

// ═══ gater — division, depth ══════════════════════════════════════════════════
pub struct Gater { sr: f64, p: P<2>, lfo: Lfo, bpm: f64 }
impl Gater { pub fn new(sr: f64) -> Self { Self { sr, p: P::new([2.0, 0.9]), lfo: Lfo::default(), bpm: 120.0 } } }
impl Device for Gater {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn set_tempo(&mut self, bpm: f64) { self.bpm = bpm.clamp(20.0, 400.0); }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let v = self.p.v; let sr = self.sr;
        let depth = v[1].clamp(0.0, 1.0);
        let hz = self.bpm / 60.0 * division(v[0]);
        for i in 0..l.len() {
            let sq = (self.lfo.sine(hz, sr) * 14.0).tanh(); // smoothed square: clickless edges
            let g = 1.0 - depth * 0.5 + depth * 0.5 * sq;
            l[i] = (l[i] as f64 * g) as f32; r[i] = (r[i] as f64 * g) as f32;
        }
    }
}

// ═══ beatmasher — mash, length │ stutter — on, pattern, division, gate ═════════
/// Loop-freeze engine shared by both: while frozen, the last `slice` samples repeat; otherwise
/// audio passes and keeps being recorded. Freeze edges crossfade over 3 ms (no clicks).
struct Freezer { buf: [Vec<f64>; 2], w: usize, len: usize, frozen: bool, loop_start: usize, loop_len: usize, pos: usize, x: f64, xstep: f64 }
impl Freezer {
    fn new(sr: f64, max_s: f64) -> Self {
        let len = (max_s * sr) as usize + 8;
        Self { buf: [vec![0.0; len], vec![0.0; len]], w: 0, len, frozen: false, loop_start: 0, loop_len: 1, pos: 0, x: 0.0, xstep: 1.0 / (0.003 * sr) }
    }
    fn freeze(&mut self, slice: usize) {
        if self.frozen { return; }
        self.frozen = true;
        self.loop_len = slice.clamp(32, self.len - 4);
        self.loop_start = (self.w + self.len - self.loop_len) % self.len;
        self.pos = 0;
    }
    fn release(&mut self) { self.frozen = false; }
    #[inline(always)]
    fn tick(&mut self, xl: f64, xr: f64) -> (f64, f64) {
        if !self.frozen { self.buf[0][self.w] = xl; self.buf[1][self.w] = xr; self.w = (self.w + 1) % self.len; }
        self.x = if self.frozen { (self.x + self.xstep).min(1.0) } else { (self.x - self.xstep).max(0.0) };
        if self.x <= 0.0 { return (xl, xr); }
        let j = (self.loop_start + self.pos) % self.len;
        // Short fade at the loop seam so each repeat starts and ends at zero crossing level.
        let edge = (self.pos.min(self.loop_len - 1 - self.pos) as f64 * self.xstep).min(1.0);
        let (ll, lr) = (self.buf[0][j] * edge, self.buf[1][j] * edge);
        self.pos = (self.pos + 1) % self.loop_len;
        (xl * (1.0 - self.x) + ll * self.x, xr * (1.0 - self.x) + lr * self.x)
    }
}

pub struct Beatmasher { sr: f64, p: P<2>, fz: Freezer, bpm: f64 }
impl Beatmasher { pub fn new(sr: f64) -> Self { Self { sr, p: P::new([0.0, 1.0]), fz: Freezer::new(sr, 4.2), bpm: 120.0 } } }
impl Device for Beatmasher {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn set_tempo(&mut self, bpm: f64) { self.bpm = bpm.clamp(20.0, 400.0); }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let v = self.p.v;
        let slice = ((60.0 / self.bpm) * (4.0 / division(v[1]))).clamp(0.02, 4.0);
        if v[0] > 0.5 { self.fz.freeze((slice * self.sr) as usize); } else { self.fz.release(); }
        for i in 0..l.len() { let (a, b) = self.fz.tick(l[i] as f64, r[i] as f64); l[i] = a as f32; r[i] = b as f32; }
    }
}

pub struct Stutter { sr: f64, p: P<4>, fz: Freezer, bpm: f64, n: u64, step: usize, was_on: bool }
impl Stutter { pub fn new(sr: f64) -> Self { Self { sr, p: P::new([0.0, 0.0, 2.0, 100.0]), fz: Freezer::new(sr, 1.05), bpm: 120.0, n: 0, step: 0, was_on: false } } }
impl Device for Stutter {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn set_tempo(&mut self, bpm: f64) { self.bpm = bpm.clamp(20.0, 400.0); }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let v = self.p.v;
        let on = v[0] > 0.5;
        let pattern = (v[1].round().max(0.0) as u32) & 0xFFFF;
        let step_len = ((60.0 / self.bpm) / division(v[2]) * self.sr).max(64.0) as u64;
        let gate = (v[3] / 100.0).clamp(0.1, 1.0);
        if on && !self.was_on { self.n = 0; self.step = 0; }
        self.was_on = on;
        for i in 0..l.len() {
            if on && pattern != 0 {
                if self.n % step_len == 0 {
                    // Step boundary, sample-accurate: freeze on an active step, pass on a dry one.
                    let active = (pattern >> (self.step & 15)) & 1 == 1;
                    self.fz.release();
                    if active { self.fz.freeze(((step_len as f64) * gate) as usize); }
                    self.step = (self.step + 1) & 15;
                }
                self.n += 1;
            } else { self.fz.release(); }
            let (a, b) = self.fz.tick(l[i] as f64, r[i] as f64);
            l[i] = a as f32; r[i] = b as f32;
        }
    }
}

// ═══ bitcrush — bits, rateHz, mix ═════════════════════════════════════════════
/// Real bit-depth AND sample-rate reduction (the Web Audio version could only quantise and then
/// low-pass — "rate" was a filter). The held samples then pass the same resonant low-pass.
pub struct Bitcrush { sr: f64, p: P<3>, ph: f64, hold: [f64; 2], lp: Svf, dry: Smooth, wet: Smooth }
impl Bitcrush { pub fn new(sr: f64) -> Self { Self { sr, p: P::new([8.0, 12000.0, 100.0]), ph: 1.0, hold: [0.0; 2], lp: Svf::default(), dry: Smooth::new(0.0, 20.0, sr), wet: Smooth::new(1.0, 20.0, sr) } } }
impl Device for Bitcrush {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let v = self.p.v; let sr = self.sr;
        let rate = v[1].clamp(500.0, 20000.0);
        if self.p.take() {
            let (d, w) = equal_power(v[2] / 100.0); self.dry.target = d; self.wet.target = w;
            self.lp.set(Mode::Lp, rate.min(sr * 0.45), 1.58, 0.0, sr); // Web Audio Q 4 dB
        }
        let half = 2f64.powf(v[0].round().clamp(1.0, 16.0)) * 0.5;
        let inc = rate / sr;
        for i in 0..l.len() {
            let x = [l[i] as f64, r[i] as f64];
            self.ph += inc;
            if self.ph >= 1.0 {
                self.ph -= 1.0;
                for ch in 0..2 { self.hold[ch] = (x[ch].clamp(-1.0, 1.0) * half).round() / half; }
            }
            let (d, w) = (self.dry.next(), self.wet.next());
            l[i] = (x[0] * d + self.lp.tick(0, self.hold[0]) * w) as f32;
            r[i] = (x[1] * d + self.lp.tick(1, self.hold[1]) * w) as f32;
        }
    }
}
