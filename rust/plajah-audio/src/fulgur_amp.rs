//! The FULGUR amplifier rig as a reusable block: 2x resampling, the DK-solved amp chain (pedal,
//! preamp, power amp, noise gate), and the speaker cabinet + microphone + room impulse responses.
//!
//! Lifted out of `fulgur.rs` so the same circuits run in two places: inside the FULGUR instrument
//! (one chain per take), and as the standalone "Tube Amp" insert in The Pressing
//! (rust/plajah-fx/src/tube_amp.rs, which compiles this file, fulgur_dk.rs, fulgur_circuits.rs and
//! bodyconv.rs in by path). Keep this file free of `crate::params` / `crate::engine` so it stays
//! portable: the only crate paths it may name are those four modules.

use crate::bodyconv::BodyConv;
use crate::fulgur_circuits::{AmpDef, AMPS, PEDALS};
use crate::fulgur_dk::Stage;
use std::f32::consts::PI;

const TAU: f32 = 2.0 * PI;

#[derive(Clone, Copy, Default)]
pub struct Rng(pub u32);
impl Rng {
    #[inline]
    pub fn next(&mut self) -> u32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0
    }
    #[inline]
    pub fn bipolar(&mut self) -> f32 {
        (self.next() >> 8) as f32 / 8_388_608.0 - 1.0
    }
    #[inline]
    pub fn unit(&mut self) -> f32 {
        (self.next() >> 8) as f32 / 16_777_216.0
    }
}

// ── 2× resampling ────────────────────────────────────────────────────────────────────────────────

pub const HB_K: usize = 34; // half-length (even): 69 taps, ~85 dB stopband, flat to 20 kHz at 48 kHz
pub const HB_N: usize = 2 * HB_K + 1;

pub fn bessel_i0(x: f64) -> f64 {
    let mut s = 1.0;
    let mut t = 1.0;
    for k in 1..40 {
        t *= (x / (2.0 * k as f64)).powi(2);
        s += t;
        if t < 1e-14 * s {
            break;
        }
    }
    s
}

pub fn halfband() -> [f32; HB_N] {
    let beta = 8.6;
    let mut h = [0.0f32; HB_N];
    let c = HB_K as f64;
    for (t, ht) in h.iter_mut().enumerate() {
        let x = t as f64 - c;
        let sinc = if x == 0.0 { 1.0 } else { (std::f64::consts::PI * x / 2.0).sin() / (std::f64::consts::PI * x / 2.0) };
        let r = x / c;
        let w = bessel_i0(beta * (1.0 - r * r).max(0.0).sqrt()) / bessel_i0(beta);
        *ht = (0.5 * sinc * w) as f32;
    }
    h
}

/// 2× interpolator: one input sample in, two out.
pub struct Up2 {
    odd: [f32; HB_K],
    buf: [f32; HB_K * 2],
    pos: usize,
}
impl Up2 {
    pub fn new(h: &[f32; HB_N]) -> Up2 {
        let mut odd = [0.0; HB_K];
        for (j, o) in odd.iter_mut().enumerate() {
            *o = 2.0 * h[2 * j + 1];
        }
        Up2 { odd, buf: [0.0; HB_K * 2], pos: 0 }
    }
    #[inline]
    pub fn tick(&mut self, x: f32) -> (f32, f32) {
        // history x[n], x[n-1], … x[n-K+1] (doubled ring so the window is contiguous)
        self.pos = if self.pos == 0 { HB_K - 1 } else { self.pos - 1 };
        self.buf[self.pos] = x;
        self.buf[self.pos + HB_K] = x;
        let w = &self.buf[self.pos..self.pos + HB_K];
        // even output: the centre tap → x[n − K/2]; odd output: the odd taps
        let y0 = w[HB_K / 2];
        let mut y1 = 0.0f32;
        for j in 0..HB_K {
            y1 += self.odd[j] * w[j];
        }
        (y0, y1)
    }
    pub fn reset(&mut self) {
        self.buf = [0.0; HB_K * 2];
    }
}

/// 2× decimator: two input samples in, one out.
pub struct Down2 {
    odd: [f32; HB_K],
    ev: [f32; HB_K * 2],
    od: [f32; HB_K * 2],
    pos: usize,
}
impl Down2 {
    pub fn new(h: &[f32; HB_N]) -> Down2 {
        let mut odd = [0.0; HB_K];
        for (j, o) in odd.iter_mut().enumerate() {
            *o = h[2 * j + 1];
        }
        Down2 { odd, ev: [0.0; HB_K * 2], od: [0.0; HB_K * 2], pos: 0 }
    }
    #[inline]
    pub fn tick(&mut self, x0: f32, x1: f32) -> f32 {
        // y[n] = ½·w[2n − K] + Σ_j h[2j+1]·w[2n − 2j − 1] (w at the high rate, x1 the newer sample)
        self.pos = if self.pos == 0 { HB_K - 1 } else { self.pos - 1 };
        self.ev[self.pos] = x1;
        self.ev[self.pos + HB_K] = x1;
        self.od[self.pos] = x0;
        self.od[self.pos + HB_K] = x0;
        let e = &self.ev[self.pos..self.pos + HB_K];
        let o = &self.od[self.pos..self.pos + HB_K];
        let mut y = 0.5 * e[HB_K / 2];
        for j in 0..HB_K {
            y += self.odd[j] * o[j];
        }
        y
    }
    pub fn reset(&mut self) {
        self.ev = [0.0; HB_K * 2];
        self.od = [0.0; HB_K * 2];
    }
}

// ── the amplifier chain ──────────────────────────────────────────────────────────────────────────

pub const NUM_AMPS: usize = 5;
pub const AMP_DIRECT: usize = 5;

/// Output normalisation per amplifier (speaker volts → full scale), measured at the default knobs.
/// Run the power amp oversampled with the preamp (true) or at the host rate (false).
pub const POWER_OS: bool = false;
pub const AMP_NORM: [f32; NUM_AMPS] = [0.126, 0.0062, 0.0088, 0.0075, 0.08];

pub struct Chain {
    pub amp: usize,
    /// the preamp, oversampled (its clipping is where the aliasing would come from)
    pub stages: Vec<Stage>,
    /// the phase inverter and power amp, at the host rate (it agrees with the lab there, and it
    /// is the costliest circuit by far); the master volume feeds it
    pub power: Option<Stage>,
    pub pedal: Option<Stage>,
    pub pedal_kind: usize,
    pub up: Up2,
    pub down: Down2,
    pub os: bool,
    pub gate_env: f32,
    pub gate_g: f32,
    pub gate_open: bool,
    pub idle: u32,
    pub dc_x: f32,
    pub dc_y: f32,
}

impl Chain {
    pub fn new(h: &[f32; HB_N], os: bool) -> Chain {
        Chain {
            amp: usize::MAX,
            stages: Vec::new(),
            power: None,
            pedal: None,
            pedal_kind: 0,
            up: Up2::new(h),
            down: Down2::new(h),
            os,
            gate_env: 0.0,
            gate_g: 1.0,
            gate_open: true,
            idle: 0,
            dc_x: 0.0,
            dc_y: 0.0,
        }
    }

    pub fn build_amp(&mut self, amp: usize, fs_pre: f64, fs_power: f64) {
        self.amp = amp;
        self.stages.clear();
        self.power = None;
        if amp >= NUM_AMPS {
            return;
        }
        let def: &AmpDef = &AMPS[amp];
        let last = def.stages.len() - 1;
        for (i, &(c, _)) in def.stages.iter().enumerate() {
            let mut st = Stage::new(c, if i == last { fs_power } else { fs_pre });
            st.warm_up();
            if i == last {
                self.power = Some(st);
            } else {
                self.stages.push(st);
            }
        }
        self.idle = 0;
    }

    pub fn build_pedal(&mut self, kind: usize, fs: f64) {
        self.pedal_kind = kind;
        self.pedal = if kind >= 1 && kind <= PEDALS.len() {
            let mut st = Stage::new(PEDALS[kind - 1].1, fs);
            st.warm_up();
            Some(st)
        } else {
            None
        };
    }

    /// Set every knob called `name` on the amplifier's stages; the refold happens here.
    pub fn knob(&mut self, name: &str, v: f32) {
        for st in self.stages.iter_mut().chain(self.power.iter_mut()) {
            Self::knob_on(st, name, v);
        }
    }
    pub fn knob_on(st: &mut Stage, name: &str, v: f32) {
        let mut moved = false;
        for i in 0..st.knob_count() {
            if st.knob_name(i) == name {
                moved |= st.set_knob_deferred(i, v);
            }
        }
        if moved {
            st.fold();
        }
    }

    #[inline]
    pub fn gate(&mut self, x: f32, thr: f32, sr: f32) -> f32 {
        if thr <= 0.0 {
            return x;
        }
        let a = x.abs();
        let k_rel = 1.0 - (-1.0 / (0.05 * sr)).exp();
        self.gate_env = if a > self.gate_env { a } else { self.gate_env + k_rel * (a - self.gate_env) };
        if self.gate_open && self.gate_env < thr * 0.5 {
            self.gate_open = false;
        } else if !self.gate_open && self.gate_env > thr {
            self.gate_open = true;
        }
        let target = if self.gate_open { 1.0 } else { 0.0 };
        let k = if self.gate_open { 1.0 - (-1.0 / (0.0005 * sr)).exp() } else { 1.0 - (-1.0 / (0.04 * sr)).exp() };
        self.gate_g += k * (target - self.gate_g);
        x * self.gate_g
    }

    /// One sample of pedal and preamp at the oversampled rate.
    #[inline]
    pub fn run_pre(&mut self, x: f32) -> f32 {
        let mut u = x as f64;
        if let Some(pd) = self.pedal.as_mut() {
            u = pd.step(u) - pd.y_dc;
        }
        for st in self.stages.iter_mut() {
            u = st.step(u) - st.y_dc;
        }
        u as f32
    }

    #[inline]
    pub fn run_power(&mut self, pre: f32, master: f32) -> f32 {
        match self.power.as_mut() {
            Some(pw) => (pw.step((pre * master) as f64) - pw.y_dc) as f32,
            None => pre,
        }
    }

    /// One host-rate sample of DI in, speaker volts out.
    #[inline]
    pub fn process(&mut self, x: f32, master: f32) -> f32 {
        // At rest for a while: the circuit sits at its operating point, nothing to compute.
        if x == 0.0 {
            self.idle = self.idle.saturating_add(1);
        } else {
            self.idle = 0;
        }
        if self.idle > 48_000 {
            return 0.0;
        }
        let y = if self.os && POWER_OS {
            // the whole amp oversampled: under hard drive the power stage converges in a step or
            // two at 2× where at the host rate it needs five and refactors three times
            let (a, b) = self.up.tick(x);
            let pa = self.run_pre(a);
            let ya = self.run_power(pa, master);
            let pb = self.run_pre(b);
            let yb = self.run_power(pb, master);
            self.down.tick(ya, yb)
        } else {
            let pre = if self.os {
                let (a, b) = self.up.tick(x);
                let ya = self.run_pre(a);
                let yb = self.run_pre(b);
                self.down.tick(ya, yb)
            } else {
                self.run_pre(x)
            };
            self.run_power(pre, master)
        };
        let o = y - self.dc_x + 0.9995 * self.dc_y;
        self.dc_x = y;
        self.dc_y = o;
        o
    }

    pub fn reset_io(&mut self) {
        self.up.reset();
        self.down.reset();
        self.dc_x = 0.0;
        self.dc_y = 0.0;
        self.gate_env = 0.0;
        self.gate_g = 1.0;
        self.gate_open = true;
    }
}

// ── cabinets, microphones, room ──────────────────────────────────────────────────────────────────

/// In-place radix-2 complex FFT (`inv` for the inverse, unscaled).
pub fn fft(re: &mut [f64], im: &mut [f64], inv: bool) {
    let n = re.len();
    let mut j = 0;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j |= bit;
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }
    let mut len = 2;
    while len <= n {
        let ang = 2.0 * std::f64::consts::PI / len as f64 * if inv { 1.0 } else { -1.0 };
        let (wr, wi) = (ang.cos(), ang.sin());
        let mut i = 0;
        while i < n {
            let (mut cr, mut ci) = (1.0, 0.0);
            for k in 0..len / 2 {
                let (ar, ai) = (re[i + k], im[i + k]);
                let (br, bi) = (re[i + k + len / 2], im[i + k + len / 2]);
                let (tr, ti) = (br * cr - bi * ci, br * ci + bi * cr);
                re[i + k] = ar + tr;
                im[i + k] = ai + ti;
                re[i + k + len / 2] = ar - tr;
                im[i + k + len / 2] = ai - ti;
                let nc = cr * wr - ci * wi;
                ci = cr * wi + ci * wr;
                cr = nc;
            }
            i += len;
        }
        len <<= 1;
    }
}

/// A cabinet: low-end (corner Hz, Q, closed back?), speaker voicing bumps (Hz, dB, Q), the cone's
/// top-end corner, breakup roughness (dB), and box reflections (ms, gain).
pub struct CabDef {
    pub lo: (f32, f32),
    pub closed: bool,
    pub bumps: [(f32, f32, f32); 5],
    pub hi: f32,
    pub rough: f32,
    pub refl: [(f32, f32); 3],
}

pub const NUM_CABS: usize = 6;
pub const CABS: [CabDef; NUM_CABS] = [
    // 4×12 closed, modern ceramic speakers: tight thump, aggressive upper mids
    CabDef { lo: (88.0, 1.25), closed: true, bumps: [(120.0, 2.5, 1.6), (480.0, -2.5, 1.2), (1500.0, 2.0, 1.4), (2600.0, 5.0, 2.2), (4200.0, 4.0, 3.0)], hi: 5600.0, rough: 3.5, refl: [(1.15, -0.18), (2.4, 0.1), (3.6, -0.06)] },
    // 4×12 closed, vintage low-wattage ceramic speakers: woody, softer top
    CabDef { lo: (80.0, 1.15), closed: true, bumps: [(110.0, 2.0, 1.4), (700.0, 1.5, 1.0), (1900.0, 3.5, 1.6), (3100.0, 2.0, 2.5), (4800.0, -3.0, 2.0)], hi: 5000.0, rough: 3.0, refl: [(1.2, -0.16), (2.5, 0.09), (3.8, -0.05)] },
    // 2×12 open back, alnico speakers: chime, airy lows
    CabDef { lo: (95.0, 0.75), closed: false, bumps: [(140.0, 1.0, 1.0), (900.0, 1.0, 0.9), (2300.0, 3.0, 1.8), (3600.0, 4.5, 2.4), (5600.0, 2.0, 3.0)], hi: 6600.0, rough: 2.5, refl: [(3.8, -0.28), (5.2, 0.12), (7.1, -0.06)] },
    // 1×12 open back combo: honest, a touch boxy
    CabDef { lo: (100.0, 0.8), closed: false, bumps: [(160.0, 1.5, 1.2), (550.0, 2.0, 1.3), (2000.0, 3.0, 1.5), (3300.0, 2.5, 2.4), (5000.0, -2.0, 2.0)], hi: 5800.0, rough: 2.8, refl: [(3.2, -0.25), (4.6, 0.12), (6.4, -0.05)] },
    // 4×10 open back: tight lows, bright and wide upper mids
    CabDef { lo: (110.0, 0.85), closed: false, bumps: [(180.0, 1.5, 1.2), (800.0, 1.0, 1.0), (2400.0, 4.0, 1.6), (3800.0, 3.5, 2.5), (5800.0, 1.5, 3.0)], hi: 6400.0, rough: 2.6, refl: [(2.9, -0.22), (4.1, 0.1), (5.8, -0.05)] },
    // 1×15 closed jazz cabinet: deep, round, no fizz
    CabDef { lo: (65.0, 1.0), closed: true, bumps: [(95.0, 2.0, 1.2), (400.0, 1.5, 1.0), (1300.0, 1.5, 1.2), (2500.0, 1.5, 2.0), (3800.0, -2.0, 1.5)], hi: 4600.0, rough: 1.6, refl: [(1.6, -0.15), (3.1, 0.08), (4.4, -0.04)] },
];

pub const NUM_MICS: usize = 4;

pub fn peak_db(f: f32, f0: f32, db: f32, q: f32) -> f32 {
    // a resonance on a log-frequency axis (a smooth bell, near enough to a peaking EQ)
    let x = (f / f0).ln() * q * 1.4;
    db / (1.0 + x * x)
}
pub fn shelf_db(f: f32, f0: f32, db: f32, high: bool) -> f32 {
    let x = (f / f0).ln() * 2.0;
    let s = 0.5 + 0.5 * (x / (1.0 + x.abs()));
    if high { db * s } else { db * (1.0 - s) }
}

/// The cabinet and mic's magnitude response in dB at `f`.
pub fn cab_db(cab: &CabDef, mic: usize, pos: f32, f: f32, rough: &[f32]) -> f32 {
    let f = f.max(1.0);
    let mut db = 0.0;
    // low end: closed boxes are a 2nd-order high-pass with a resonance; open backs cancel lower
    let r = cab.lo.0 / f;
    let q = cab.lo.1;
    let hp = 1.0 / ((1.0 - r * r).powi(2) + (r / q).powi(2)).sqrt() * 1.0; // |H| of 2nd-order HP
    db += 20.0 * hp.max(1e-6).log10();
    if !cab.closed {
        db += 20.0 * (1.0 / (1.0 + (cab.lo.0 * 0.8 / f).powi(2))).log10(); // the back's cancellation
    }
    for &(bf, bd, bq) in cab.bumps.iter() {
        db += peak_db(f, bf, bd, bq);
    }
    // the cone stops pistoning: steep top-end fall
    let x = f / cab.hi;
    db -= 10.0 * (1.0 + x.powi(12)).log10();
    db -= 8.0 * (1.0 + (f / 8500.0).powi(4)).log10();
    // breakup roughness, 0.7–8 kHz, deterministic per cabinet
    if f > 500.0 {
        let o = (f / 500.0).log2() * 12.0; // twelfth-octave grid
        let i = o.floor() as usize;
        let t = o - i as f32;
        if i + 1 < rough.len() {
            let w = ((f - 500.0) / 900.0).clamp(0.0, 1.0) * (1.0 - ((f - 6500.0) / 4000.0).clamp(0.0, 1.0));
            let v = rough[i] + (rough[i + 1] - rough[i]) * (3.0 * t * t - 2.0 * t * t * t);
            db += cab.rough * v * w;
        }
    }
    // microphone
    match mic {
        0 => {
            // dynamic, close: presence peak and proximity lows
            db += peak_db(f, 5200.0, 4.0, 1.1) + shelf_db(f, 180.0, 2.5, false) - 10.0 * (1.0 + (f / 13000.0).powi(4)).log10();
        }
        1 => {
            // ribbon: dark and round, a bigger bottom
            db += shelf_db(f, 2500.0, -6.5, true) + shelf_db(f, 160.0, 3.0, false) + peak_db(f, 900.0, 1.0, 0.8);
        }
        2 => {
            // condenser a little back: flatter, more air and body
            db += peak_db(f, 9000.0, 2.5, 0.8) + shelf_db(f, 250.0, 1.0, false);
        }
        _ => {
            // dynamic + ribbon blend
            db += 0.5 * (peak_db(f, 5200.0, 4.0, 1.1) + shelf_db(f, 2500.0, -6.5, true)) + shelf_db(f, 170.0, 2.8, false);
        }
    }
    // position on the cone: at the cap bright and fizzy, toward the edge dark and thick
    let c = 1.0 - 2.0 * pos;
    db += shelf_db(f, 2200.0, 4.5 * c, true) + peak_db(f, 3800.0, 2.0 * c.max(0.0), 1.5) + shelf_db(f, 300.0, -1.5 * c, false);
    db
}

pub const IR_N: usize = 4096; // the cabinet's design length (85 ms at 48 kHz)
pub const ROOM_N: usize = 8192;

/// Minimum-phase cabinet + mic impulse response, plus the box's own reflections.
pub fn cab_ir(cab_i: usize, mic: usize, pos: f32, sr: f32, seed: u32) -> Vec<f32> {
    let cab = &CABS[cab_i];
    let mut r = Rng(seed | 1);
    let rough: Vec<f32> = (0..72).map(|_| r.bipolar()).collect();
    // smooth the roughness over neighbours so it reads as cone resonances, not noise
    let rough: Vec<f32> = (0..rough.len()).map(|i| {
        let a = rough[i.saturating_sub(1)];
        let b = rough[i];
        let c = rough[(i + 1).min(rough.len() - 1)];
        (0.25 * a + 0.5 * b + 0.25 * c) * 1.6
    }).collect();
    let n = IR_N;
    let mut re = vec![0.0f64; n];
    let mut im = vec![0.0f64; n];
    for k in 0..=n / 2 {
        let f = k as f32 * sr / n as f32;
        let db = cab_db(cab, mic, pos, f, &rough).max(-120.0);
        // natural log of the magnitude
        re[k] = db as f64 / 20.0 * std::f64::consts::LN_10;
        if k > 0 && k < n / 2 {
            re[n - k] = re[k];
        }
    }
    // real cepstrum → fold to minimum phase → back
    fft(&mut re, &mut im, true);
    for x in re.iter_mut() {
        *x /= n as f64;
    }
    for x in im.iter_mut() {
        *x = 0.0;
    }
    for k in 1..n / 2 {
        re[k] *= 2.0;
    }
    for k in n / 2 + 1..n {
        re[k] = 0.0;
    }
    fft(&mut re, &mut im, false);
    for k in 0..n {
        let m = re[k].exp();
        let (s, c) = im[k].sin_cos();
        re[k] = m * c;
        im[k] = m * s;
    }
    fft(&mut re, &mut im, true);
    let mut h: Vec<f32> = re.iter().map(|x| (*x / n as f64) as f32).collect();
    // the box: reflections off the back panel (closed) or the wall behind an open back
    let base = h.clone();
    for &(ms, g) in cab.refl.iter() {
        let d = (ms * 0.001 * sr) as usize;
        if d < n {
            // reflections lose the top end
            let mut lp = 0.0f32;
            let a = 1.0 - (-TAU * 3500.0 / sr).exp();
            for i in 0..n - d {
                lp += a * (base[i] - lp);
                h[i + d] += g * lp;
            }
        }
    }
    // fade the tail
    let fade = n / 4;
    for i in 0..fade {
        let w = 0.5 + 0.5 * (PI * i as f32 / fade as f32).cos();
        h[n - fade + i] *= w;
    }
    // unity power gain over the guitar's band
    let mut re = vec![0.0f64; n];
    let mut im = vec![0.0f64; n];
    for i in 0..n {
        re[i] = h[i] as f64;
    }
    fft(&mut re, &mut im, false);
    let (mut acc, mut cnt) = (0.0, 0);
    for k in 1..n / 2 {
        let f = k as f32 * sr / n as f32;
        if (150.0..4000.0).contains(&f) {
            acc += re[k] * re[k] + im[k] * im[k];
            cnt += 1;
        }
    }
    let g = 1.0 / (acc / cnt.max(1) as f64).sqrt().max(1e-9) as f32;
    for x in h.iter_mut() {
        *x *= g;
    }
    h
}

/// A small studio room around the cabinet, in stereo: early reflections then a short diffuse
/// tail, each the cabinet heard off-axis and further away (darker).
pub fn room_ir(far: &[f32], sr: f32, seed: u32) -> (Vec<f32>, Vec<f32>) {
    let mut l = vec![0.0f32; ROOM_N];
    let mut r = vec![0.0f32; ROOM_N];
    let mut g = Rng(seed | 1);
    // sparse early reflections, 3–28 ms, then a dense exponential tail (RT60 ~0.35 s, cut at 170 ms)
    let mut taps: Vec<(usize, f32, usize, f32)> = Vec::new();
    for i in 0..14 {
        let ms = 3.0 + 25.0 * (i as f32 / 13.0).powf(1.3) + 1.2 * g.bipolar();
        let gain = 0.32 * (1.0 - 0.6 * i as f32 / 13.0) * if g.next() & 1 == 0 { 1.0 } else { -0.7 };
        let dl = (ms * 0.001 * sr) as usize;
        let dr = ((ms + 0.6 * g.bipolar()) * 0.001 * sr) as usize;
        taps.push((dl, gain * (0.6 + 0.4 * g.unit()), dr, gain * (0.6 + 0.4 * g.unit())));
    }
    for &(dl, gl, dr, gr) in taps.iter() {
        for (i, &x) in far.iter().enumerate() {
            if dl + i < ROOM_N {
                l[dl + i] += gl * x;
            }
            if dr + i < ROOM_N {
                r[dr + i] += gr * x;
            }
        }
    }
    // the diffuse tail: decaying noise, heard through the cabinet (convolved with the far IR)
    let start = (0.02 * sr) as usize;
    let k = 6.91 / (0.35 * sr);
    let nfft = 2 * ROOM_N;
    let (mut far_r, mut far_i) = (vec![0.0f64; nfft], vec![0.0f64; nfft]);
    for (i, &x) in far.iter().enumerate().take(ROOM_N) {
        far_r[i] = x as f64;
    }
    fft(&mut far_r, &mut far_i, false);
    for (ch, out) in [&mut l, &mut r].into_iter().enumerate() {
        let (mut nr, mut ni) = (vec![0.0f64; nfft], vec![0.0f64; nfft]);
        let mut lp = 0.0f32;
        for i in start..ROOM_N {
            let t = (i - start) as f32;
            let env = (-k * t).exp() * (t / (0.01 * sr)).min(1.0) * 0.05;
            // the air takes the top off as the tail goes on
            let a = 1.0 - (-TAU * (9000.0 - 6000.0 * (t / ROOM_N as f32)) / sr).exp();
            lp += a * (g.bipolar() - lp);
            nr[i] = (env * lp) as f64;
        }
        let _ = ch;
        fft(&mut nr, &mut ni, false);
        for q in 0..nfft {
            let (a, b) = (nr[q], ni[q]);
            nr[q] = a * far_r[q] - b * far_i[q];
            ni[q] = a * far_i[q] + b * far_r[q];
        }
        fft(&mut nr, &mut ni, true);
        for i in 0..ROOM_N {
            out[i] += (nr[i] / nfft as f64) as f32 * 1.8;
        }
    }
    // fade the end
    let fade = ROOM_N / 8;
    for i in 0..fade {
        let w = 0.5 + 0.5 * (PI * i as f32 / fade as f32).cos();
        l[ROOM_N - fade + i] *= w;
        r[ROOM_N - fade + i] *= w;
    }
    (l, r)
}

/// The convolvers for one take, and the settings they were built for.
pub struct Speaker {
    pub conv: BodyConv,
    pub key: u64,
}

/// One take's stereo speaker IR: the close mic at gains (gl, gr) plus the room (its mid always,
/// its sides by `width`), the room's sides swapped for the second take of a double.
#[allow(clippy::too_many_arguments)]
pub fn speaker_ir(close: &[f32], rl: &[f32], rr: &[f32], gl: f32, gr: f32, swap: bool, room: f32, width: f32) -> (Vec<f32>, Vec<f32>) {
    let rm = 0.9 * room;
    let mut l = vec![0.0f32; ROOM_N];
    let mut r = vec![0.0f32; ROOM_N];
    for i in 0..ROOM_N {
        let c = if i < close.len() { close[i] } else { 0.0 };
        let (a, b) = if swap { (rr[i], rl[i]) } else { (rl[i], rr[i]) };
        let m = 0.5 * (a + b);
        let s = 0.5 * (a - b) * (0.3 + 0.7 * width);
        l[i] = gl * c + rm * (m + s);
        r[i] = gr * c + rm * (m - s);
    }
    (l, r)
}

/// The stereo speaker IR of a single-take rig: cabinet `cab` (< NUM_CABS), mic `mic`
/// (< NUM_MICS) at `pos` (0 cap .. 1 edge), with `room` and `width` in 0..1. Same seeds as FULGUR,
/// so the Tube Amp insert and the instrument sound the same cabinet.
pub fn single_speaker_ir(cab: usize, mic: usize, pos: f32, room: f32, width: f32, sr: f32) -> (Vec<f32>, Vec<f32>) {
    let cab = cab.min(NUM_CABS - 1);
    let mic = mic.min(NUM_MICS - 1);
    let close = cab_ir(cab, mic, pos, sr, 0x51ab + cab as u32 * 97);
    let far = cab_ir(cab, 1, 0.85, sr, 0x77c1 + cab as u32 * 31);
    let (rl, rr) = room_ir(&far, sr, 0x3d2f + cab as u32);
    let g = std::f32::consts::FRAC_1_SQRT_2;
    speaker_ir(&close, &rl, &rr, g, g, false, room, width)
}
