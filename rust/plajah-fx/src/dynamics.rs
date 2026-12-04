// Dynamics cores and shaping curves shared by the devices.

use crate::dsp::*;

// ── Shaping curves (analytic, evaluated per oversampled sample) ─────────────
/// The Pressing's classic drive curve: tanh with a DC-free asymmetric bias, normalised so f(±1) is
/// ±1 at the positive end. Unlike the WaveShaper table it keeps going smoothly past ±1 instead of
/// clamping into a hard corner.
#[derive(Clone, Copy)]
pub struct DriveCurve { pub g: f64, pub b: f64, pub tb: f64, pub inv: f64 }
impl DriveCurve {
    pub fn new(amount: f64, asym: f64) -> Self {
        let g = 1.0 + amount * 8.0;
        let b = asym * 0.5;
        let tb = (g * b).tanh();
        let norm = (g * (1.0 + b)).tanh() - tb;
        Self { g, b, tb, inv: 1.0 / norm.max(1e-6) }
    }
    #[inline(always)]
    pub fn f(&self, x: f64) -> f64 { ((self.g * (x + self.b)).tanh() - self.tb) * self.inv }
}

/// Saturation families (Pulse's satCurve set + the classic curve).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum SatType { Classic, Tube, Tape, Diode, Fold }

impl SatType {
    pub fn from_index(i: f64) -> Self {
        match i.round() as i32 { 1 => SatType::Tube, 2 => SatType::Tape, 3 => SatType::Diode, 4 => SatType::Fold, _ => SatType::Classic }
    }
}

/// A saturation curve with drive 0..1, normalised to unit slope-ish peak at x = 1 and zero at 0.
#[derive(Clone, Copy)]
pub struct Sat { t: SatType, d: f64, norm: f64, classic: DriveCurve }
impl Sat {
    pub fn new(t: SatType, drive: f64, asym: f64) -> Self {
        let d = drive.clamp(0.0, 1.0);
        let mut s = Self { t, d, norm: 1.0, classic: DriveCurve::new(d, asym) };
        let peak = s.raw(1.0).abs().max(s.raw(-1.0).abs()).max(1e-6);
        s.norm = 1.0 / peak;
        s
    }
    #[inline(always)]
    fn raw(&self, x: f64) -> f64 {
        let d = self.d;
        match self.t {
            SatType::Classic => self.classic.f(x),
            SatType::Tube => { let g = 1.0 + d * 4.0; if x >= 0.0 { (g * x * 1.15).tanh() / 1.15 } else { (g * x * 0.85).tanh() / 0.85 } }
            SatType::Tape => { let g = 1.0 + d * 3.0; std::f64::consts::FRAC_2_PI * (g * x * 1.4).atan() }
            SatType::Diode => { let v = (1.0 + d * 7.0) * x; if v >= 0.0 { 1.0 - (-v).exp() } else { -(1.0 - (0.7 * v).exp()) } }
            SatType::Fold => { let g = 1.0 + d * 3.2; (std::f64::consts::FRAC_PI_2 * g * x).sin() }
        }
    }
    #[inline(always)]
    pub fn f(&self, x: f64) -> f64 {
        if self.t == SatType::Classic { self.classic.f(x) } else { self.raw(x) * self.norm }
    }

    /// Antiderivative of `f` (for first-order antiderivative anti-aliasing).
    #[inline(always)]
    pub fn big_f(&self, x: f64) -> f64 {
        let d = self.d;
        match self.t {
            SatType::Classic => { let c = &self.classic; (ln_cosh(c.g * (x + c.b)) / c.g - c.tb * x) * c.inv }
            SatType::Tube => {
                let g = 1.0 + d * 4.0;
                let k = if x >= 0.0 { 1.15 } else { 0.85 };
                ln_cosh(g * x * k) / (g * k * k) * self.norm
            }
            SatType::Tape => {
                let k = (1.0 + d * 3.0) * 1.4;
                std::f64::consts::FRAC_2_PI * (x * (k * x).atan() - (k * k * x * x).ln_1p() / (2.0 * k)) * self.norm
            }
            SatType::Diode => {
                let c = 1.0 + d * 7.0;
                let y = if x >= 0.0 { x + ((-c * x).exp() - 1.0) / c } else { let c7 = 0.7 * c; ((c7 * x).exp() - 1.0) / c7 - x };
                y * self.norm
            }
            SatType::Fold => { let a = std::f64::consts::FRAC_PI_2 * (1.0 + d * 3.2); (1.0 - (a * x).cos()) / a * self.norm }
        }
    }
}

/// ln(cosh(x)) without overflow.
#[inline(always)]
pub fn ln_cosh(x: f64) -> f64 { let a = x.abs(); a - std::f64::consts::LN_2 + (-2.0 * a).exp().ln_1p() }

/// First-order antiderivative anti-aliasing state for one channel (Parker/Zavalishin/Le Bivic).
/// Run inside the oversampler: the two together push a hard-driven curve's aliases well below
/// what either does alone. Adds half a sample of delay at the oversampled rate.
#[derive(Clone, Copy, Default)]
pub struct Adaa { x1: f64, f1: f64 }
impl Adaa {
    #[inline(always)]
    pub fn tick(&mut self, sat: &Sat, x: f64) -> f64 {
        let fx = sat.big_f(x);
        let dx = x - self.x1;
        let y = if dx.abs() > 1e-6 { (fx - self.f1) / dx } else { sat.f(0.5 * (x + self.x1)) };
        self.x1 = x; self.f1 = fx;
        y
    }
}

/// Soft ceiling: unity below the knee, tanh approach to ±ceil above it (slope 1 at the knee).
#[derive(Clone, Copy)]
pub struct CeilingClip { ceil: f64, knee: f64, span: f64 }
impl CeilingClip {
    pub fn new(ceil: f64, knee_frac: f64) -> Self {
        let ceil = ceil.clamp(0.05, 2.0);
        let knee = ceil * knee_frac.clamp(0.3, 0.999);
        Self { ceil, knee, span: ceil - knee }
    }
    #[inline(always)]
    pub fn f(&self, x: f64) -> f64 {
        let a = x.abs();
        if a <= self.knee { x } else { (self.knee + self.span * ((a - self.knee) / self.span).tanh()).min(self.ceil).copysign(x) }
    }
}

// ── Compressor core ──────────────────────────────────────────────────────────
/// Feed-forward, log-domain compressor (Giannoulis/Massberg/Reiss): quadratic soft knee, decoupled
/// smooth attack/release branching. `level_db` in, smoothed gain change (dB, ≤ 0) out.
#[derive(Clone, Copy)]
pub struct CompCore {
    pub thr: f64, pub ratio: f64, pub knee: f64,
    att: f64, rel: f64,
    pub gs: f64,
    /// Program-dependent (opto-style) release: releases slow down after sustained reduction.
    pub opto: bool,
    sustain: f64, sus_coef: f64,
    rel_slow: f64,
    /// Chromium's static curve (set by `set`); None = the centred quadratic knee.
    pub chrome: Option<ChromeKnee>,
}

impl CompCore {
    pub fn new() -> Self { Self { thr: -18.0, ratio: 2.0, knee: 6.0, att: 0.0, rel: 0.0, gs: 0.0, opto: false, sustain: 0.0, sus_coef: 0.0, rel_slow: 0.0, chrome: None } }

    pub fn set(&mut self, thr: f64, ratio: f64, knee: f64, attack_s: f64, release_s: f64, sr: f64) {
        self.thr = thr; self.ratio = ratio.max(1.0); self.knee = knee.max(0.0);
        // Every Pressing compressor stands in for a DynamicsCompressorNode, and saved mixes were
        // balanced on Chrome's curve (knee from the threshold UP to threshold + knee). Our centred
        // quadratic knee compressed from knee/2 BELOW the threshold: up to 7 dB more reduction on
        // loud material, hidden by a makeup that was too high on quiet material.
        self.chrome = Some(ChromeKnee::new(self.thr, self.knee, self.ratio));
        // Attack/release are "time to get there" (as DynamicsCompressorNode defines them — time to
        // move the gain 10 dB), not one-pole time constants: a third of the time is the constant,
        // so the smoothed gain is ~95 % of the way at the stated time.
        self.att = tc_coef((attack_s / 3.0).max(1e-5), sr);
        self.rel = tc_coef((release_s / 3.0).max(1e-3), sr);
        self.rel_slow = tc_coef(release_s.max(1e-3), sr);
        self.sus_coef = tc_coef(0.4, sr);
    }

    /// Static curve: gain change (dB) for an input level (dB).
    #[inline(always)]
    pub fn curve(&self, x: f64) -> f64 {
        if let Some(c) = &self.chrome { return c.curve_db(x); }
        let over = x - self.thr;
        let slope = 1.0 / self.ratio - 1.0;
        if 2.0 * over < -self.knee { 0.0 }
        else if self.knee > 0.0 && 2.0 * over.abs() <= self.knee { slope * (over + self.knee / 2.0).powi(2) / (2.0 * self.knee) }
        else { slope * over }
    }

    /// Chromium's DynamicsCompressor auto-makeup (dB): 0.6 × the gain lost at 0 dBFS on Chrome's
    /// static curve. Every Pressing compressor used it, so saved mixes were balanced with it in.
    pub fn compat_makeup_db(&self) -> f64 {
        match &self.chrome {
            Some(c) => -0.6 * c.curve_db(0.0),
            None => -0.6 * ChromeKnee::new(self.thr, self.knee, self.ratio).curve_db(0.0),
        }
    }

    #[inline(always)]
    pub fn tick(&mut self, level_db: f64) -> f64 {
        let gc = self.curve(level_db);
        if gc < self.gs {
            self.gs = self.att * self.gs + (1.0 - self.att) * gc;
        } else {
            let rel = if self.opto { self.rel + (self.rel_slow - self.rel) * self.sustain } else { self.rel };
            self.gs = rel * self.gs + (1.0 - rel) * gc;
        }
        if self.opto {
            let deep = if self.gs < -1.5 { 1.0 } else { 0.0 };
            self.sustain = self.sus_coef * self.sustain + (1.0 - self.sus_coef) * deep;
        }
        self.gs
    }
}

impl Default for CompCore { fn default() -> Self { Self::new() } }

/// Chromium's DynamicsCompressorKernel static curve: linear up to the threshold, an exponential
/// knee from the threshold to threshold + knee whose slope lands on 1/ratio, then the ratio line.
/// (Its knee starts AT the threshold, so a wide knee compresses far less than a centred one.)
#[derive(Clone, Copy)]
pub struct ChromeKnee { lin_thr: f64, k: f64, knee_thr: f64, knee_thr_db: f64, yknee_db: f64, slope: f64 }
impl ChromeKnee {
    pub fn new(thr_db: f64, knee_db: f64, ratio: f64) -> Self {
        let lin_thr = db_to_gain(thr_db);
        let slope = 1.0 / ratio.max(1.0);
        let knee_thr_db = thr_db + knee_db.max(0.0);
        let knee_thr = db_to_gain(knee_thr_db);
        let kc = |x: f64, k: f64| if x < lin_thr { x } else { lin_thr + (1.0 - (-k * (x - lin_thr)).exp()) / k };
        let slope_at = |x: f64, k: f64| {
            if x < lin_thr { return 1.0; }
            let x2 = x * 1.001;
            (gain_to_db(kc(x2, k)) - gain_to_db(kc(x, k))) / (gain_to_db(x2) - gain_to_db(x))
        };
        let (mut lo, mut hi, mut k) = (0.1f64, 10000.0f64, 5.0f64);
        for _ in 0..15 {
            if slope_at(knee_thr, k) < slope { hi = k; } else { lo = k; }
            k = (lo * hi).sqrt();
        }
        Self { lin_thr, k, knee_thr, knee_thr_db, yknee_db: gain_to_db(kc(knee_thr, k)), slope }
    }
    #[inline(always)]
    fn sat(&self, x: f64) -> f64 {
        if x < self.knee_thr {
            if x < self.lin_thr { x } else { self.lin_thr + (1.0 - (-self.k * (x - self.lin_thr)).exp()) / self.k }
        } else { db_to_gain(self.yknee_db + self.slope * (gain_to_db(x) - self.knee_thr_db)) }
    }
    /// Gain change (dB, ≤ 0) for an input level (dB).
    #[inline(always)]
    pub fn curve_db(&self, x_db: f64) -> f64 {
        if x_db < -100.0 { return 0.0; }
        let x = db_to_gain(x_db);
        if x < self.lin_thr { 0.0 } else { (gain_to_db(self.sat(x)) - x_db).min(0.0) }
    }
}

#[inline(always)]
pub fn peak_db(l: f64, r: f64) -> f64 { gain_to_db(l.abs().max(r.abs())) }

// ── Lookahead limiter core ───────────────────────────────────────────────────
pub const LIM_MAX_LA: usize = 1024;

/// Stereo-linked lookahead gain computer. Output sample t is input t − L; the gain applied to it is
/// at or below what every sample in the window needs (sliding-min hold → box ramp → release).
pub struct LookaheadGain {
    la: usize,
    need: Vec<f64>,          // ring of needed gains, len LIM_MAX_LA+1
    dq_idx: Vec<u64>, dq_val: Vec<f64>, head: usize, tail: usize, // monotonic deque (ring)
    box_ring: Vec<f64>, box_sum: f64, box_pos: usize,
    t: u64,
    pub g: f64,
    fast_rel: f64, slow_rel: f64, sustain: f64, sus_rise: f64, sus_fall: f64,
    resum: u32,
}

impl LookaheadGain {
    pub fn new(la: usize) -> Self {
        let la = la.clamp(1, LIM_MAX_LA);
        let cap = LIM_MAX_LA + 2;
        Self {
            la, need: vec![1.0; cap], dq_idx: vec![0; cap], dq_val: vec![1.0; cap], head: 0, tail: 0,
            box_ring: vec![1.0; la], box_sum: la as f64, box_pos: 0, t: 0, g: 1.0,
            fast_rel: 0.0, slow_rel: 0.0, sustain: 0.0, sus_rise: 0.0, sus_fall: 0.0, resum: 0,
        }
    }

    pub fn lookahead(&self) -> usize { self.la }

    pub fn set_release(&mut self, fast_s: f64, slow_s: f64, sr: f64) {
        self.fast_rel = tc_coef(fast_s, sr);
        self.slow_rel = tc_coef(slow_s, sr);
        self.sus_rise = 1.0 / (0.25 * sr);
        self.sus_fall = 1.0 / (0.6 * sr);
    }

    /// Push the gain this new sample needs; returns the gain for the sample leaving the delay.
    #[inline(always)]
    pub fn tick(&mut self, need_now: f64) -> f64 {
        let cap = self.dq_idx.len();
        let t = self.t;
        // Deque: pop larger-or-equal from the back, push, drop expired from the front.
        while self.tail != self.head {
            let back = if self.tail == 0 { cap - 1 } else { self.tail - 1 };
            if self.dq_val[back] >= need_now { self.tail = back; } else { break; }
        }
        self.dq_idx[self.tail] = t; self.dq_val[self.tail] = need_now;
        self.tail = (self.tail + 1) % cap;
        while t >= self.la as u64 && self.dq_idx[self.head] < t - self.la as u64 { self.head = (self.head + 1) % cap; }
        let held = self.dq_val[self.head];
        // Box filter over the last L held values.
        self.box_sum += held - self.box_ring[self.box_pos];
        self.box_ring[self.box_pos] = held;
        self.box_pos = (self.box_pos + 1) % self.la;
        self.resum += 1;
        if self.resum >= 1 << 16 { self.resum = 0; self.box_sum = self.box_ring.iter().sum(); }
        let target = (self.box_sum / self.la as f64).min(1.0);
        // The need of the sample now leaving the delay (exact safety bound).
        let n_ring = self.need.len();
        self.need[(t as usize) % n_ring] = need_now;
        let leaving = if t >= self.la as u64 { self.need[((t - self.la as u64) as usize) % n_ring] } else { 1.0 };
        self.t += 1;
        // Program-dependent release.
        if target < 0.999 { self.sustain = (self.sustain + self.sus_rise).min(1.0); } else { self.sustain = (self.sustain - self.sus_fall).max(0.0); }
        if target <= self.g { self.g = target; } else {
            let rel = self.fast_rel + (self.slow_rel - self.fast_rel) * self.sustain;
            self.g = target + (self.g - target) * rel;
        }
        self.g.min(leaving)
    }
}
