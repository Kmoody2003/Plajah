// Shared DSP building blocks for The Pressing. Everything runs in f64 internally: the suite sits on
// mix buses and masters, where an f32 filter state's noise floor and coefficient error are audible
// once a few devices are chained.

use std::f64::consts::PI;

#[inline(always)]
pub fn db_to_gain(db: f64) -> f64 { (db * (std::f64::consts::LN_10 / 20.0)).exp() }
#[inline(always)]
pub fn gain_to_db(g: f64) -> f64 { 20.0 * g.max(1e-12).log10() }
#[inline(always)]
pub fn clamp_hz(v: f64, sr: f64) -> f64 { v.max(16.0).min(22000.0).min(sr * 0.49) }
/// Time constant (s) → one-pole coefficient.
#[inline(always)]
pub fn tc_coef(sec: f64, sr: f64) -> f64 { if sec <= 0.0 { 0.0 } else { (-1.0 / (sec * sr)).exp() } }

// ── Cytomic / Simper trapezoidal SVF ────────────────────────────────────────
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Mode { Lp, Hp, Bp, Bell, LowShelf, HighShelf, Allpass, Notch }

/// One SVF with its own coefficients and a state per channel (stereo).
#[derive(Clone, Copy)]
pub struct Svf {
    a1: f64, a2: f64, a3: f64,
    m0: f64, m1: f64, m2: f64,
    s1: [f64; 2], s2: [f64; 2],
    /// Pass-through (unity, no state) — a 0 dB bell/shelf costs nothing.
    pub thru: bool,
}

impl Default for Svf {
    fn default() -> Self { Self { a1: 0.0, a2: 0.0, a3: 0.0, m0: 1.0, m1: 0.0, m2: 0.0, s1: [0.0; 2], s2: [0.0; 2], thru: true } }
}

impl Svf {
    pub fn new(mode: Mode, fc: f64, q: f64, db: f64, sr: f64) -> Self { let mut s = Self::default(); s.set(mode, fc, q, db, sr); s }

    /// RBJ-equivalent responses (Simper, "SVF linear trap optimised 2"). `q` is linear.
    pub fn set(&mut self, mode: Mode, fc: f64, q: f64, db: f64, sr: f64) {
        let fc = fc.max(5.0).min(sr * 0.497);
        let q = q.max(0.025);
        let a = 10f64.powf(db / 40.0);
        let mut g = (PI * fc / sr).tan();
        let mut k = 1.0 / q;
        let (m0, m1, m2);
        match mode {
            Mode::Lp => { m0 = 0.0; m1 = 0.0; m2 = 1.0; }
            Mode::Hp => { m0 = 1.0; m1 = -k; m2 = -1.0; }
            // Constant 0 dB peak, like Web Audio / RBJ "BPF (constant 0 dB peak gain)".
            Mode::Bp => { m0 = 0.0; m1 = k; m2 = 0.0; }
            Mode::Notch => { m0 = 1.0; m1 = -k; m2 = 0.0; }
            Mode::Allpass => { m0 = 1.0; m1 = -2.0 * k; m2 = 0.0; }
            Mode::Bell => { k = 1.0 / (q * a); m0 = 1.0; m1 = k * (a * a - 1.0); m2 = 0.0; }
            Mode::LowShelf => { g /= a.sqrt(); m0 = 1.0; m1 = k * (a - 1.0); m2 = a * a - 1.0; }
            Mode::HighShelf => { g *= a.sqrt(); m0 = a * a; m1 = k * (1.0 - a) * a; m2 = 1.0 - a * a; }
        }
        self.a1 = 1.0 / (1.0 + g * (g + k));
        self.a2 = g * self.a1;
        self.a3 = g * self.a2;
        self.m0 = m0; self.m1 = m1; self.m2 = m2;
        let flat = matches!(mode, Mode::Bell | Mode::LowShelf | Mode::HighShelf) && db.abs() < 1e-4;
        if flat && !self.thru { self.s1 = [0.0; 2]; self.s2 = [0.0; 2]; }
        self.thru = flat;
    }

    #[inline(always)]
    pub fn tick(&mut self, ch: usize, v0: f64) -> f64 {
        if self.thru { return v0; }
        let ic1 = self.s1[ch];
        let ic2 = self.s2[ch];
        let v3 = v0 - ic2;
        let v1 = self.a1 * ic1 + self.a2 * v3;
        let v2 = ic2 + self.a2 * ic1 + self.a3 * v3;
        self.s1[ch] = 2.0 * v1 - ic1;
        self.s2[ch] = 2.0 * v2 - ic2;
        self.m0 * v0 + self.m1 * v1 + self.m2 * v2
    }

    pub fn reset(&mut self) { self.s1 = [0.0; 2]; self.s2 = [0.0; 2]; }
}

/// Fourth-order Linkwitz-Riley section: two cascaded Butterworth (Q = 1/√2) SVFs.
#[derive(Clone, Copy, Default)]
pub struct Lr4 { a: Svf, b: Svf }
impl Lr4 {
    pub fn new(hp: bool, fc: f64, sr: f64) -> Self {
        let m = if hp { Mode::Hp } else { Mode::Lp };
        Self { a: Svf::new(m, fc, std::f64::consts::FRAC_1_SQRT_2, 0.0, sr), b: Svf::new(m, fc, std::f64::consts::FRAC_1_SQRT_2, 0.0, sr) }
    }
    pub fn set(&mut self, hp: bool, fc: f64, sr: f64) {
        let m = if hp { Mode::Hp } else { Mode::Lp };
        self.a.set(m, fc, std::f64::consts::FRAC_1_SQRT_2, 0.0, sr);
        self.b.set(m, fc, std::f64::consts::FRAC_1_SQRT_2, 0.0, sr);
    }
    #[inline(always)]
    pub fn tick(&mut self, ch: usize, x: f64) -> f64 { let y = self.a.tick(ch, x); self.b.tick(ch, y) }
}

// ── One-pole helpers ─────────────────────────────────────────────────────────
/// Parameter smoother (one-pole, ~`ms` to settle) — removes zipper noise from gain/mix moves.
#[derive(Clone, Copy)]
pub struct Smooth { pub cur: f64, pub target: f64, coef: f64 }
impl Smooth {
    /// Starts unset: the first value read snaps to the target, so a fresh device (and every offline
    /// bounce) starts at its settings instead of gliding in from the default.
    pub fn new(v: f64, ms: f64, sr: f64) -> Self { Self { cur: f64::NAN, target: v, coef: tc_coef(ms / 1000.0 / 4.6, sr) } }
    #[inline(always)]
    pub fn next(&mut self) -> f64 {
        if self.cur.is_nan() { self.cur = self.target; }
        self.cur = self.target + (self.cur - self.target) * self.coef; self.cur
    }
    pub fn snap(&mut self) { self.cur = self.target; }
}

/// DC blocker (one-pole HP at ~5 Hz).
#[derive(Clone, Copy, Default)]
pub struct DcBlock { x1: [f64; 2], y1: [f64; 2], r: f64 }
impl DcBlock {
    pub fn new(hz: f64, sr: f64) -> Self { Self { x1: [0.0; 2], y1: [0.0; 2], r: (-2.0 * PI * hz / sr).exp() } }
    #[inline(always)]
    pub fn tick(&mut self, ch: usize, x: f64) -> f64 { let y = x - self.x1[ch] + self.r * self.y1[ch]; self.x1[ch] = x; self.y1[ch] = y; y }
}

// ── Oversampling ─────────────────────────────────────────────────────────────
fn bessel_i0(x: f64) -> f64 {
    let mut sum = 1.0; let mut term = 1.0; let y = x * x / 4.0;
    for k in 1..60 { term *= y / ((k * k) as f64); sum += term; if term < 1e-14 * sum { break; } }
    sum
}

/// Kaiser-windowed halfband lowpass (cutoff fs/4), `n` taps (odd), unity DC gain.
pub fn halfband(n: usize, beta: f64) -> Vec<f64> {
    let c = (n - 1) as f64 / 2.0;
    let mut h = vec![0.0; n];
    let i0b = bessel_i0(beta);
    for (i, v) in h.iter_mut().enumerate() {
        let m = i as f64 - c;
        let sinc = if m.abs() < 1e-12 { 1.0 } else { (PI * m / 2.0).sin() / (PI * m / 2.0) };
        let r = m / c;
        let w = bessel_i0(beta * (1.0 - r * r).max(0.0).sqrt()) / i0b;
        *v = 0.5 * sinc * w;
    }
    let s: f64 = h.iter().sum();
    for v in h.iter_mut() { *v /= s; }
    h
}

/// 2× polyphase interpolator + decimator pair sharing one halfband. Latency (round trip) = n − 1
/// samples at the high rate.
#[derive(Clone)]
struct Stage2 {
    p0: Vec<f64>, // even taps, ×2 (interpolation gain)
    p1: Vec<f64>, // odd taps, ×2
    h: Vec<f64>,
    up_hist: Vec<f64>, up_pos: usize, // ring (doubled) of base-rate input
    dn_hist: Vec<f64>, dn_pos: usize, // ring (doubled) of high-rate input
}

impl Stage2 {
    fn new(n: usize, beta: f64) -> Self {
        let h = halfband(n, beta);
        let p0: Vec<f64> = h.iter().step_by(2).map(|v| v * 2.0).collect();
        let p1: Vec<f64> = h.iter().skip(1).step_by(2).map(|v| v * 2.0).collect();
        let up_len = p0.len().max(p1.len());
        Self { p0, p1, up_hist: vec![0.0; up_len * 2], up_pos: 0, dn_hist: vec![0.0; n * 2], dn_pos: 0, h }
    }

    #[inline(always)]
    fn up(&mut self, x: f64) -> (f64, f64) {
        let len = self.up_hist.len() / 2;
        self.up_pos = if self.up_pos == 0 { len - 1 } else { self.up_pos - 1 };
        self.up_hist[self.up_pos] = x;
        self.up_hist[self.up_pos + len] = x;
        let w = &self.up_hist[self.up_pos..self.up_pos + len];
        let mut a = 0.0; for (c, v) in self.p0.iter().zip(w) { a += c * v; }
        let mut b = 0.0; for (c, v) in self.p1.iter().zip(w) { b += c * v; }
        (a, b)
    }

    #[inline(always)]
    fn down(&mut self, x0: f64, x1: f64) -> f64 {
        // Decimate on the even phase (output aligned to x0): with odd-length filters this keeps the
        // round trip a whole number of high-rate pairs, so OS4_LATENCY is an integer.
        let len = self.h.len();
        self.push_dn(x0);
        let w = &self.dn_hist[self.dn_pos..self.dn_pos + len];
        let mut acc = 0.0; for (c, v) in self.h.iter().zip(w) { acc += c * v; }
        self.push_dn(x1);
        acc
    }

    #[inline(always)]
    fn push_dn(&mut self, x: f64) {
        let len = self.h.len();
        self.dn_pos = if self.dn_pos == 0 { len - 1 } else { self.dn_pos - 1 };
        self.dn_hist[self.dn_pos] = x;
        self.dn_hist[self.dn_pos + len] = x;
    }
}

/// 4× oversampler for one channel: 71-tap stage (passband to 20 kHz at 48 k, ~90 dB) then a 19-tap
/// stage, with a 2-sample pad at 4× so the round trip is a whole number of base samples.
#[derive(Clone)]
pub struct Os4 { a: Stage2, b: Stage2, pad: [f64; 2] }

/// Round-trip latency of `Os4` in base-rate samples.
pub const OS4_LATENCY: usize = 40; // (71−1)/2 + (19−1+2)/4

impl Default for Os4 { fn default() -> Self { Self::new() } }

impl Os4 {
    pub fn new() -> Self { Self { a: Stage2::new(71, 9.0), b: Stage2::new(19, 7.0), pad: [0.0; 2] } }

    /// Upsample `x`, run `f` on each of the four high-rate samples, decimate back.
    #[inline(always)]
    pub fn run(&mut self, x: f64, mut f: impl FnMut(f64) -> f64) -> f64 {
        let (u0, u1) = self.a.up(x);
        let (v0, v1) = self.b.up(u0);
        let (v2, v3) = self.b.up(u1);
        let y = [f(v0), f(v1), f(v2), f(v3)];
        // 2-sample pad at 4×: emit [pad0, pad1, y0, y1] and keep [y2, y3] for next time.
        let o = [self.pad[0], self.pad[1], y[0], y[1]];
        self.pad = [y[2], y[3]];
        let d0 = self.b.down(o[0], o[1]);
        let d1 = self.b.down(o[2], o[3]);
        self.a.down(d0, d1)
    }
}

// ── Delay line with Hermite interpolation ───────────────────────────────────
#[derive(Clone)]
pub struct DelayLine { buf: Vec<f64>, mask: usize, w: usize }
impl DelayLine {
    pub fn new(max_samples: usize) -> Self {
        let n = (max_samples + 4).next_power_of_two();
        Self { buf: vec![0.0; n], mask: n - 1, w: 0 }
    }
    #[inline(always)]
    pub fn push(&mut self, x: f64) { self.w = (self.w + 1) & self.mask; self.buf[self.w] = x; }
    /// Sample `d` samples ago (integer).
    #[inline(always)]
    pub fn tap(&self, d: usize) -> f64 { self.buf[(self.w.wrapping_sub(d)) & self.mask] }
    /// Fractional tap, 4-point Hermite. `d` ≥ 1.
    #[inline(always)]
    pub fn tap_frac(&self, d: f64) -> f64 {
        let d = d.max(1.0);
        let i = d.floor() as usize;
        let t = d - i as f64;
        let xm1 = self.tap(i - 1);
        let x0 = self.tap(i);
        let x1 = self.tap(i + 1);
        let x2 = self.tap(i + 2);
        let c0 = x0;
        let c1 = 0.5 * (x1 - xm1);
        let c2 = xm1 - 2.5 * x0 + 2.0 * x1 - 0.5 * x2;
        let c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
        ((c3 * t + c2) * t + c1) * t + c0
    }
}

/// Fixed integer delay for a stereo pair (dry-path alignment).
#[derive(Clone)]
pub struct Align { l: DelayLine, r: DelayLine, d: usize }
impl Align {
    pub fn new(d: usize) -> Self { Self { l: DelayLine::new(d + 1), r: DelayLine::new(d + 1), d } }
    #[inline(always)]
    pub fn tick(&mut self, l: f64, r: f64) -> (f64, f64) {
        self.l.push(l); self.r.push(r);
        (self.l.tap(self.d), self.r.tap(self.d))
    }
}

// ── LFO / noise ──────────────────────────────────────────────────────────────
#[derive(Clone, Copy, Default)]
pub struct Lfo { pub phase: f64 }
impl Lfo {
    #[inline(always)]
    pub fn sine(&mut self, hz: f64, sr: f64) -> f64 { let v = (2.0 * PI * self.phase).sin(); self.adv(hz, sr); v }
    #[inline(always)]
    pub fn tri(&mut self, hz: f64, sr: f64) -> f64 { let p = self.phase; let v = 1.0 - 4.0 * (p - 0.5).abs(); self.adv(hz, sr); v }
    #[inline(always)]
    fn adv(&mut self, hz: f64, sr: f64) { self.phase += hz / sr; if self.phase >= 1.0 { self.phase -= self.phase.floor(); } }
}

#[derive(Clone, Copy)]
pub struct Rng(pub u32);
impl Rng {
    #[inline(always)]
    pub fn next(&mut self) -> f64 {
        let mut x = self.0; x ^= x << 13; x ^= x >> 17; x ^= x << 5; self.0 = x;
        (x as f64 / u32::MAX as f64) * 2.0 - 1.0
    }
}

// ── Equal-power mix ─────────────────────────────────────────────────────────
#[inline(always)]
pub fn equal_power(mix: f64) -> (f64, f64) {
    let x = mix.clamp(0.0, 1.0);
    ((x * PI * 0.5).cos(), (x * PI * 0.5).sin())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tone_gain(f: f64, sr: f64, mut sys: impl FnMut(f64) -> f64, lat: usize) -> f64 {
        let n = 16384;
        let mut ein = 0.0; let mut eout = 0.0;
        for i in 0..n + lat {
            let x = if i < n { (2.0 * PI * f * i as f64 / sr).sin() } else { 0.0 };
            let y = sys(x);
            if i >= 4096 && i < n { ein += x * x; }
            if i >= 4096 + lat && i < n + lat { eout += y * y; }
        }
        (eout / ein).sqrt()
    }

    #[test]
    fn os4_passband_flat_and_aligned() {
        let sr = 48000.0;
        for f in [100.0, 1000.0, 10000.0, 18000.0] {
            let mut os = Os4::new();
            let g = tone_gain(f, sr, |x| os.run(x, |v| v), OS4_LATENCY);
            assert!((gain_to_db(g)).abs() < 0.05, "os4 {f} Hz: {} dB", gain_to_db(g));
        }
        // Latency is exactly OS4_LATENCY: an impulse comes back peaked there.
        let mut os = Os4::new();
        let mut best = (0, 0.0);
        for i in 0..200 { let y = os.run(if i == 0 { 1.0 } else { 0.0 }, |v| v); if y.abs() > best.1 { best = (i, y.abs()); } }
        assert_eq!(best.0, OS4_LATENCY);
    }

    #[test]
    fn svf_bell_hits_gain_at_f0() {
        let sr = 48000.0;
        let mut f = Svf::new(Mode::Bell, 1000.0, 1.0, 6.0, sr);
        let g = tone_gain(1000.0, sr, |x| f.tick(0, x), 0);
        assert!((gain_to_db(g) - 6.0).abs() < 0.05);
    }

    #[test]
    fn lr4_with_allpass_sums_flat() {
        let sr = 48000.0;
        for f in [60.0, 200.0, 800.0, 2500.0, 9000.0] {
            let mut lo = Lr4::new(false, 200.0, sr); let mut hi1 = Lr4::new(true, 200.0, sr);
            let mut ap = Svf::new(Mode::Allpass, 2500.0, std::f64::consts::FRAC_1_SQRT_2, 0.0, sr);
            let mut mlo = Lr4::new(false, 2500.0, sr); let mut mhi = Lr4::new(true, 2500.0, sr);
            let g = tone_gain(f, sr, |x| {
                let l = ap.tick(0, lo.tick(0, x));
                let h = hi1.tick(0, x);
                l + mlo.tick(0, h) + mhi.tick(0, h)
            }, 0);
            assert!(gain_to_db(g).abs() < 0.05, "lr4 sum {f} Hz: {}", gain_to_db(g));
        }
    }
}
