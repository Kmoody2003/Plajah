// The Studio Collection of The Pressing: vintage console, tape and outboard, plus the microphone
// and placement simulator that sits at the head of every Chora channel strip.
//
// Kinds (permanent; lib.rs KINDS):
//   61 ferrostrip  — discrete op-amp console channel: preamp, HPF, proportional-Q 3-band EQ,
//                    output transformer.
//   62 ferrobus    — VCA bus compressor: feed-forward / feed-back, "thrust" side-chain tilt.
//   63 tapedeck    — 2-inch 24-track transport: Jiles–Atherton hysteresis at 4×, record/playback
//                    EQ (NAB / CCIR / AES at 7.5 / 15 / 30 ips), head bump, gap + spacing loss,
//                    bias, wow and flutter, hiss.
//   64 micsim      — microphone + placement: capsule pattern (A + B·cosθ), frequency-dependent
//                    off-axis loss set by diaphragm size, proximity effect from the gradient
//                    share and the distance, capsule/body EQ, tube/FET/transformer circuitry,
//                    the instrument's radiation at the chosen spot, floor bounce, wall
//                    reflections, critical-distance room pickup scaled by the pattern's
//                    random-energy efficiency, and a second (far / room) mic with its real
//                    time-of-flight delay.
//   65 fetcomp     — FET limiting amplifier: feedback detector, 4/8/12/20/all-buttons.
//   66 optocomp    — electro-optical leveler: T4-style cell with two-stage, memory-dependent release.
//   67 programeq   — passive program EQ: simultaneous low boost and attenuation, tube make-up.
//   68 wexford     — class-A transformer preamp + EQ: stepped shelves, broad mid, 18 dB/oct HPF.
//
// Parameter order = the TS descriptor's `params` order (services/melos/beats/fx/studioGear.ts).
// Every device reports a fixed latency so the host can line up parallel paths.

use crate::devices::Device;
use crate::dsp::*;
use std::f64::consts::PI;

struct P<const N: usize> { v: [f64; N], dirty: bool }
impl<const N: usize> P<N> {
    fn new(d: [f64; N]) -> Self { Self { v: d, dirty: true } }
    fn set(&mut self, i: usize, x: f64) { if i < N && x.is_finite() && self.v[i] != x { self.v[i] = x; self.dirty = true; } }
    fn take(&mut self) -> bool { let d = self.dirty; self.dirty = false; d }
}

#[inline(always)] fn c01(v: f64) -> f64 { v.clamp(0.0, 1.0) }
#[inline(always)] fn idx(v: f64, n: usize) -> usize { (v.round().max(0.0) as usize).min(n - 1) }
#[inline(always)] fn finite(x: f64) -> f64 { if x.is_finite() { x } else { 0.0 } }

/// Normalised, DC-free biased tanh: unity slope at zero, `b` adds even harmonics.
#[inline(always)]
fn sat(x: f64, drive: f64, b: f64) -> f64 {
    let d = drive.max(1e-3);
    ((d * (x + b)).tanh() - (d * b).tanh()) / (d * (1.0 - (d * b).tanh().powi(2)))
}

/// One-pole lowpass, stereo.
#[derive(Clone, Copy, Default)]
struct OnePole { a: f64, z: [f64; 2] }
impl OnePole {
    fn set(&mut self, hz: f64, sr: f64) { self.a = (-2.0 * PI * hz.max(1.0) / sr).exp(); }
    #[inline(always)] fn tick(&mut self, ch: usize, x: f64) -> f64 { self.z[ch] = x + self.a * (self.z[ch] - x); self.z[ch] }
}

/// Transformer core: the flux (low band) saturates first, so a transformer thickens and softens
/// the lows long before it touches the mids. `amt` 0 = clean iron.
#[derive(Clone, Copy, Default)]
struct Iron { lp: OnePole, amt: f64, drive: f64 }
impl Iron {
    fn set(&mut self, hz: f64, amt: f64, drive: f64, sr: f64) { self.lp.set(hz, sr); self.amt = amt; self.drive = drive.max(0.1); }
    #[inline(always)]
    fn tick(&mut self, ch: usize, x: f64) -> f64 {
        if self.amt <= 0.0 { return x; }
        let low = self.lp.tick(ch, x);
        let d = self.drive;
        x + self.amt * ((d * low).tanh() / d - low) + 0.015 * self.amt * low * low.abs()
    }
}

/// Stereo 4× oversampling pair.
#[derive(Clone, Default)]
struct Os2 { o: [Os4; 2] }

// ═══ 61 ferrostrip — input, hpf, lfFreq, lfGain, lfShelf, mfFreq, mfGain, hfFreq, hfGain, hfShelf, output
pub struct FerroStrip { sr: f64, p: P<11>, os: Os2, hp: [Svf; 3], b: [Svf; 3], iron: Iron, drive: f64, inv: f64, out: f64, hp_on: bool }
impl FerroStrip {
    pub fn new(sr: f64) -> Self {
        Self { sr, p: P::new([0.0, 16.0, 100.0, 0.0, 1.0, 1500.0, 0.0, 10000.0, 0.0, 1.0, 0.0]), os: Os2::default(), hp: [Svf::default(); 3], b: [Svf::default(); 3], iron: Iron::default(), drive: 1.0, inv: 1.0, out: 1.0, hp_on: false }
    }
    fn update(&mut self) {
        let (sr, v) = (self.sr, self.p.v);
        // The preamp: gain in, the discrete op-amp's soft rails, then trimmed back (the knob sets
        // colour; the output knob sets level), the way an engineer gain-stages a 312-class pre.
        let g = db_to_gain(v[0].clamp(-20.0, 30.0));
        self.drive = 0.35 + 1.6 * g;
        self.inv = 1.0;
        let hpf = v[1].clamp(16.0, 400.0);
        self.hp_on = hpf > 17.0;
        // 18 dB/oct: a 2-pole Butterworth plus a 1-pole (as an SVF with q = 0.5 ≈ two 1-poles).
        self.hp[0].set(Mode::Hp, hpf, 1.0, 0.0, sr);
        self.hp[1].set(Mode::Hp, hpf, 0.5, 0.0, sr);
        // Proportional Q: the more you boost or cut, the narrower the band (the 550-style rule).
        let pq = |g: f64| 0.45 + 0.17 * g.abs();
        let sq = |g: f64| 0.72 + 0.035 * g.abs(); // shelves overshoot a little at high gain
        let (lg, mg, hg) = (v[3].clamp(-12.0, 12.0), v[6].clamp(-12.0, 12.0), v[8].clamp(-12.0, 12.0));
        if v[4] > 0.5 { self.b[0].set(Mode::LowShelf, clamp_hz(v[2], sr), sq(lg), lg, sr); } else { self.b[0].set(Mode::Bell, clamp_hz(v[2], sr), pq(lg), lg, sr); }
        self.b[1].set(Mode::Bell, clamp_hz(v[5], sr), pq(mg), mg, sr);
        if v[9] > 0.5 { self.b[2].set(Mode::HighShelf, clamp_hz(v[7], sr), sq(hg), hg, sr); } else { self.b[2].set(Mode::Bell, clamp_hz(v[7], sr), pq(hg), hg, sr); }
        self.iron.set(70.0, 0.25 + 0.5 * c01((v[0] + 20.0) / 50.0), 1.2 + 2.0 * g.min(8.0) / 8.0, sr);
        self.out = db_to_gain(v[10].clamp(-24.0, 12.0));
    }
}
impl Device for FerroStrip {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn latency(&self) -> u32 { OS4_LATENCY as u32 }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        if self.p.take() { self.update(); }
        let d = self.drive;
        for ch in 0..2 {
            let buf: &mut [f32] = if ch == 0 { &mut *l } else { &mut *r };
            for s in buf.iter_mut() {
                let x = *s as f64;
                // Discrete op-amp: fast, slightly asymmetric rails (2nd + 3rd harmonics).
                let mut y = self.os.o[ch].run(x, |u| sat(u, d, 0.06));
                if self.hp_on { y = { let t = self.hp[0].tick(ch, y); self.hp[1].tick(ch, t) }; }
                for b in self.b.iter_mut() { y = b.tick(ch, y); }
                y = self.iron.tick(ch, y);
                *s = finite(y * self.inv * self.out) as f32;
            }
        }
    }
}

// ═══ 62 ferrobus — threshold, ratio, attack, release, knee, thrust, feedback, link, makeup, mix
pub struct FerroBus {
    sr: f64, p: P<10>,
    sc: [Svf; 2], thrust: bool, fb: bool,
    env: [f64; 2], gr: [f64; 2], last: [f64; 2],
    att: f64, rel: f64, det: f64,
    thr: f64, ratio: f64, knee: f64, link: f64, makeup: f64, wet: f64, dry: f64, meter: f64,
}
impl FerroBus {
    pub fn new(sr: f64) -> Self {
        Self { sr, p: P::new([-12.0, 4.0, 3.0, 300.0, 0.5, 0.0, 0.0, 1.0, 0.0, 100.0]), sc: [Svf::default(); 2], thrust: false, fb: false,
            env: [0.0; 2], gr: [0.0; 2], last: [0.0; 2], att: 0.0, rel: 0.0, det: 0.0, thr: -12.0, ratio: 4.0, knee: 5.0, link: 1.0, makeup: 1.0, wet: 1.0, dry: 0.0, meter: 0.0 }
    }
    fn update(&mut self) {
        let (sr, v) = (self.sr, self.p.v);
        self.thr = v[0].clamp(-40.0, 0.0);
        self.ratio = v[1].clamp(1.5, 10.0);
        self.att = tc_coef(v[2].clamp(0.1, 30.0) / 1000.0, sr);
        self.rel = tc_coef(v[3].clamp(50.0, 2000.0) / 1000.0, sr);
        self.det = tc_coef(0.004, sr); // RMS-ish level detector
        self.knee = 12.0 * c01(v[4]);
        // Thrust: a side-chain that rises 3 dB/oct-ish (a broad tilt), so the low end pumps less.
        self.thrust = v[5] > 0.5;
        self.sc[0].set(Mode::HighShelf, 900.0, 0.5, 9.0, sr);
        self.sc[1].set(Mode::LowShelf, 120.0, 0.6, -9.0, sr);
        self.fb = v[6] > 0.5;
        self.link = c01(v[7]);
        self.makeup = db_to_gain(v[8].clamp(0.0, 24.0));
        let (d, w) = equal_power(c01(v[9] / 100.0));
        if v[9] >= 99.9 { self.dry = 0.0; self.wet = 1.0; } else { self.dry = d; self.wet = w; }
    }
    #[inline(always)]
    fn curve(&self, x: f64) -> f64 {
        let over = x - self.thr;
        let s = 1.0 / self.ratio - 1.0;
        let k = self.knee;
        if k > 0.0 && 2.0 * over.abs() <= k { s * (over + k / 2.0).powi(2) / (2.0 * k) } else if over > 0.0 { s * over } else { 0.0 }
    }
}
impl Device for FerroBus {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn gr_db(&self) -> f64 { self.meter }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        if self.p.take() { self.update(); }
        let mut min_gr = 0.0f64;
        for i in 0..l.len() {
            let x = [l[i] as f64, r[i] as f64];
            let mut lv = [0.0; 2];
            for ch in 0..2 {
                let mut s = if self.fb { self.last[ch] } else { x[ch] };
                if self.thrust { s = { let t = self.sc[0].tick(ch, s); self.sc[1].tick(ch, t) }; }
                self.env[ch] = self.det * self.env[ch] + (1.0 - self.det) * s * s;
                lv[ch] = gain_to_db(self.env[ch].sqrt() * std::f64::consts::SQRT_2);
            }
            let mx = lv[0].max(lv[1]);
            for ch in 0..2 {
                let level = lv[ch] + (mx - lv[ch]) * self.link;
                // Feed-back mode reads the output: the same knob gives a gentler, program-dependent
                // ratio (the old-school bus sound); feed-forward is the tight modern VCA.
                let mut target = self.curve(level);
                if self.fb { target *= 1.6; }
                let c = if target < self.gr[ch] { self.att } else { self.rel };
                self.gr[ch] = c * self.gr[ch] + (1.0 - c) * target;
                let g = db_to_gain(self.gr[ch]);
                let y = x[ch] * g * self.makeup;
                self.last[ch] = x[ch] * g;
                let o = self.dry * x[ch] + self.wet * y;
                if ch == 0 { l[i] = finite(o) as f32; } else { r[i] = finite(o) as f32; }
                min_gr = min_gr.min(self.gr[ch]);
            }
        }
        self.meter = min_gr;
    }
}

// ═══ 63 tapedeck — speed, formula, eq, input, bias, bump, flutter, hiss, output, mix ═══════
/// Jiles–Atherton magnetisation, solved with RK2 at the oversampled rate (the ChowTape form).
#[derive(Clone, Copy)]
struct Ja { ms: f64, a: f64, alpha: f64, k: f64, c: f64, m: f64, h1: f64, hd1: f64, t: f64 }
impl Ja {
    fn new(t: f64) -> Self { Self { ms: 1.0, a: 0.4, alpha: 1.6e-3, k: 0.47875, c: 0.6, m: 0.0, h1: 0.0, hd1: 0.0, t } }
    fn set(&mut self, sat: f64, drive: f64, width: f64) {
        self.ms = 0.5 + 1.5 * (1.0 - sat.clamp(0.0, 1.0));
        self.a = self.ms / (0.01 + 6.0 * drive.clamp(0.0, 1.0));
        self.c = ((1.0 - width.clamp(0.0, 0.99)).sqrt() - 0.01).max(0.01);
    }
    #[inline(always)]
    fn dmdt(&self, m: f64, h: f64, hd: f64) -> f64 {
        let q = (h + self.alpha * m) / self.a;
        let (lq, lp) = if q.abs() < 1e-3 { (q / 3.0, 1.0 / 3.0) } else {
            let ct = 1.0 / q.tanh();
            (ct - 1.0 / q, 1.0 / (q * q) - ct * ct + 1.0)
        };
        let md = self.ms * lq - m;
        let delta = if hd >= 0.0 { 1.0 } else { -1.0 };
        let delta_m = if (delta > 0.0) == (md > 0.0) { 1.0 } else { 0.0 };
        let nc = 1.0 - self.c;
        let mut den = nc * delta * self.k - self.alpha * md;
        if den.abs() < 1e-6 { den = if den < 0.0 { -1e-6 } else { 1e-6 }; }
        let f1 = delta_m * nc * md / den;
        let f2 = self.c * self.ms / self.a * lp;
        let f3 = 1.0 - self.alpha * f2;
        hd * (f1 + f2) / if f3.abs() < 1e-6 { 1e-6 } else { f3 }
    }
    #[inline(always)]
    fn tick(&mut self, h: f64) -> f64 {
        let hd = (h - self.h1) / self.t;
        let k1 = self.t * self.dmdt(self.m, self.h1, self.hd1);
        let k2 = self.t * self.dmdt(self.m + 0.5 * k1, 0.5 * (h + self.h1), 0.5 * (hd + self.hd1));
        let mut m = self.m + k2;
        if !m.is_finite() { m = 0.0; }
        self.m = m.clamp(-1.5 * self.ms, 1.5 * self.ms);
        self.h1 = h; self.hd1 = hd;
        self.m
    }
}

pub struct TapeDeck {
    sr: f64, p: P<10>,
    os: Os2, ja: [Ja; 2],
    pre: [Svf; 2], post: [Svf; 2], gap: [Svf; 2], biasf: Svf, bump: [Svf; 2], hp: Svf,
    dl: [DelayLine; 2], align: Align,
    wow: Lfo, flut: Lfo, drift: f64, rng: Rng, hiss_lp: OnePole, hiss_hp: OnePole,
    hin: f64, mk: f64, out: f64, hiss: f64, wow_a: f64, flut_a: f64, drift_a: f64, wow_hz: f64, flut_hz: f64,
    wet: f64, dry: f64,
}
const TAPE_BASE: f64 = 24.0; // samples of transport delay the flutter swings around
impl TapeDeck {
    pub fn new(sr: f64) -> Self {
        let t = 1.0 / (4.0 * sr);
        Self {
            sr, p: P::new([1.0, 0.0, 0.0, 0.0, 0.0, 0.5, 0.3, 0.15, 0.0, 100.0]),
            os: Os2::default(), ja: [Ja::new(t); 2],
            pre: [Svf::default(); 2], post: [Svf::default(); 2], gap: [Svf::default(); 2], biasf: Svf::default(), bump: [Svf::default(); 2], hp: Svf::default(),
            dl: [DelayLine::new(256), DelayLine::new(256)], align: Align::new(TAPE_BASE as usize + OS4_LATENCY),
            wow: Lfo::default(), flut: Lfo { phase: 0.37 }, drift: 0.0, rng: Rng(0x7a9e_1234), hiss_lp: OnePole::default(), hiss_hp: OnePole::default(),
            hin: 1.0, mk: 1.0, out: 1.0, hiss: 0.0, wow_a: 0.0, flut_a: 0.0, drift_a: 0.0, wow_hz: 0.6, flut_hz: 7.0, wet: 1.0, dry: 0.0,
        }
    }
    fn update(&mut self) {
        let (sr, v) = (self.sr, self.p.v);
        let speed = idx(v[0], 3); // 7.5, 15, 30 ips
        let formula = idx(v[1], 3);
        let ccir = v[2] > 0.5;
        let bias = v[4].clamp(-1.0, 1.0);
        // Equalisation time constants (µs): NAB 7.5 = 50 (+3180 LF), NAB 15 = 50 (+3180 LF),
        // CCIR 7.5 = 70, CCIR 15 = 35, 30 ips = AES 17.5 either way.
        let tau = match (speed, ccir) { (2, _) => 17.5, (0, true) => 70.0, (1, true) => 35.0, _ => 50.0 };
        let fe = 1.0e6 / (2.0 * PI * tau);
        let lf_nab = !ccir && speed < 2;
        // Record pre-emphasis lifts the treble into the (nonlinear) tape; playback takes it back
        // out. The mismatch through the hysteresis is the "tape top end".
        self.pre[0].set(Mode::HighShelf, fe, 0.6, 10.0, sr);
        self.post[0].set(Mode::HighShelf, fe, 0.6, -10.0, sr);
        self.pre[1].set(Mode::LowShelf, 50.0, 0.6, if lf_nab { -6.0 } else { 0.0 }, sr);
        self.post[1].set(Mode::LowShelf, 50.0, 0.6, if lf_nab { 6.0 } else { 0.0 }, sr);
        // Formulations: (saturation, drive, hysteresis width, hiss dBFS, input headroom dB)
        //   0 modern high-output (+9 elevated level), 1 vintage standard-bias, 2 hot +12 formula.
        let (s_, d_, w_, hiss_db, head) = match formula { 1 => (0.62, 0.55, 0.6, -58.0, 0.0), 2 => (0.38, 0.4, 0.42, -66.0, 3.0), _ => (0.5, 0.48, 0.5, -62.0, 1.5) };
        // Under-bias: more drive and a wider loop (grit, lifted top). Over-bias: cleaner, duller.
        let width = (w_ - 0.25 * bias).clamp(0.05, 0.95);
        let drive = (d_ - 0.12 * bias).clamp(0.05, 1.0);
        for j in self.ja.iter_mut() { j.set(s_, drive, width); }
        self.biasf.set(Mode::HighShelf, 9000.0, 0.7, -4.5 * bias.max(0.0) + 2.0 * (-bias).max(0.0), sr);
        // Playback head: gap + spacing losses close the top in as the tape slows down.
        let (fgap, fbump, bump_db): (f64, f64, f64) = match speed { 0 => (12500.0, 42.0, 3.0), 1 => (19000.0, 58.0, 2.5), _ => (23500.0, 96.0, 2.0) };
        self.gap[0].set(Mode::Lp, fgap.min(sr * 0.45), 0.62, 0.0, sr);
        self.gap[1].set(Mode::Bell, fgap * 0.55, 1.2, -0.8, sr);
        let b = c01(v[5]);
        // Head bump: the low-frequency contour of the playback head, with its ripple above.
        self.bump[0].set(Mode::Bell, fbump, 1.1, bump_db * b * 1.4, sr);
        self.bump[1].set(Mode::Bell, fbump * 2.2, 1.4, -1.0 * b, sr);
        self.hp.set(Mode::Hp, fbump * 0.32, 0.6, 0.0, sr);
        // Input: 0 dB = elevated operating level; the meter-hot engineer pushes past it.
        self.hin = db_to_gain(v[3].clamp(-12.0, 18.0) - head) * 1.6;
        self.out = db_to_gain(v[8].clamp(-24.0, 12.0));
        // Small-signal gain of the loop, measured once: the tape plays back at the level you hit
        // it with at the operating point, and only gets louder (and fatter) as you drive it.
        self.mk = self.calibrate();
        // Transport: a well-aligned machine flutters ~0.04 %; the knob runs from perfect to tired.
        let f = c01(v[6]);
        let spd = [1.6, 1.0, 0.7][speed];
        let dev_w = 0.0012 * f * f * spd;
        let dev_f = 0.0005 * f * spd;
        self.wow_hz = 0.55; self.flut_hz = 6.5 + speed as f64;
        self.wow_a = dev_w * sr / (2.0 * PI * self.wow_hz);
        self.flut_a = dev_f * sr / (2.0 * PI * self.flut_hz);
        self.drift_a = 6.0 * f * f * spd;
        let h = c01(v[7]);
        self.hiss = if h > 0.0 { db_to_gain(hiss_db + 20.0 * h.log10().max(-4.0)) * 3.0 } else { 0.0 };
        self.hiss_lp.set(12000.0, sr); self.hiss_hp.set(400.0, sr);
        let (d, w) = equal_power(c01(v[9] / 100.0));
        if v[9] >= 99.9 { self.dry = 0.0; self.wet = 1.0; } else { self.dry = d; self.wet = w; }
    }
    /// Gain that brings a −18 dBFS 1 kHz tone back to −18 dBFS through the hysteresis.
    fn calibrate(&self) -> f64 {
        let mut ja = self.ja[0];
        ja.m = 0.0; ja.h1 = 0.0; ja.hd1 = 0.0;
        let a = db_to_gain(-18.0);
        let n = 4 * 2400usize;
        let (mut si, mut so) = (0.0, 0.0);
        let w = 2.0 * PI * 1000.0 / (4.0 * self.sr);
        for i in 0..n {
            let x = a * (w * i as f64).sin();
            let y = ja.tick(x * self.hin);
            if i > n / 2 { si += x * x; so += y * y; }
        }
        if so <= 1e-20 { 1.0 } else { (si / so).sqrt().clamp(0.05, 50.0) }
    }
}
impl Device for TapeDeck {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn latency(&self) -> u32 { (TAPE_BASE as usize + OS4_LATENCY) as u32 }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        if self.p.take() { self.update(); }
        let sr = self.sr;
        for i in 0..l.len() {
            // One transport for both tracks: wow, flutter and a slow random drift.
            self.drift += 0.0004 * (self.rng.next() - self.drift * 0.02);
            let d = TAPE_BASE + self.wow_a * self.wow.sine(self.wow_hz, sr) + self.flut_a * self.flut.sine(self.flut_hz, sr) + (self.drift_a * self.drift).clamp(-8.0, 8.0);
            let xin = [l[i] as f64, r[i] as f64];
            let (al, ar) = self.align.tick(xin[0], xin[1]);
            for ch in 0..2 {
                let x = { let t = self.pre[0].tick(ch, xin[ch]); self.pre[1].tick(ch, t) };
                let hin = self.hin;
                let ja = &mut self.ja[ch];
                let m = self.os.o[ch].run(x, |u| ja.tick(u * hin));
                let mut y = m * self.mk;
                y = { let t = self.post[0].tick(ch, y); self.post[1].tick(ch, t) };
                y = self.biasf.tick(ch, y);
                y = { let t = self.gap[0].tick(ch, y); self.gap[1].tick(ch, t) };
                y = { let t = self.bump[0].tick(ch, y); self.bump[1].tick(ch, t) };
                y = self.hp.tick(ch, y);
                if self.hiss > 0.0 {
                    let n = self.rng.next();
                    let lp = self.hiss_lp.tick(ch, n);
                    y += self.hiss * (lp - self.hiss_hp.tick(ch, lp));
                }
                self.dl[ch].push(y);
                let yd = self.dl[ch].tap_frac(d.max(2.0));
                let dry = if ch == 0 { al } else { ar };
                let o = self.dry * dry + self.wet * yd * self.out;
                if ch == 0 { l[i] = finite(o) as f32; } else { r[i] = finite(o) as f32; }
            }
        }
    }
}

// ═══ 64 micsim — microphones, patterns, placement, room ═════════════════════════════════════
// Params: source, place, dist, micA, pattern, angle, micB, distB, patternB, blend, room, align,
//         pre, preGain, lowCut, width, output
/// 17 = In model: the instrument placed the mics itself (plajah-audio micfield.rs), so this
/// device keeps only the capsule voicing, the room and the preamp.
pub const MICSIM_PARAMS: usize = 18;

/// A microphone: native pattern (omni share A of A + B·cosθ; < 0 = multi-pattern, the pattern
/// knob decides), diaphragm (cm, sets off-axis HF loss), proximity scale (variable-D designs
/// suppress it), circuit (0 FET, 1 tube, 2 dynamic, 3 ribbon), and its response as filters.
struct MicDef { omni: f64, dia: f64, prox: f64, circuit: u8, lf: f64, hf: f64, eq: [(Mode, f64, f64, f64); 4] }
const B: Mode = Mode::Bell; const LS: Mode = Mode::LowShelf; const HS: Mode = Mode::HighShelf;
const NOEQ: (Mode, f64, f64, f64) = (Mode::Bell, 1000.0, 1.0, 0.0);
/// Order = MIC_MODELS in services/melos/beats/fx/micModels.ts.
const MICS: [MicDef; 14] = [
    // 0 Tube LDC · Velvet — the warm vocal tube condenser: soft presence, round low mids.
    MicDef { omni: -1.0, dia: 2.6, prox: 1.0, circuit: 1, lf: 30.0, hf: 15000.0, eq: [(B, 4500.0, 0.8, 2.0), (B, 180.0, 0.9, 1.0), (HS, 11000.0, 0.7, -2.0), NOEQ] },
    // 1 Tube LDC · Silk — the sixties tube: open top, lean low end.
    MicDef { omni: -1.0, dia: 2.6, prox: 1.0, circuit: 1, lf: 40.0, hf: 17000.0, eq: [(B, 9500.0, 0.9, 3.0), (LS, 120.0, 0.7, -1.5), NOEQ, NOEQ] },
    // 2 FET LDC · Studio — the studio workhorse: flat, a lift at 10 kHz.
    MicDef { omni: -1.0, dia: 2.6, prox: 1.0, circuit: 0, lf: 35.0, hf: 18000.0, eq: [(B, 10000.0, 1.0, 2.5), NOEQ, NOEQ, NOEQ] },
    // 3 Tube LDC · Bright — the airy brass-capsule tube condenser.
    MicDef { omni: -1.0, dia: 2.6, prox: 1.0, circuit: 1, lf: 30.0, hf: 19000.0, eq: [(B, 12000.0, 0.8, 4.0), (B, 5000.0, 1.2, -1.0), NOEQ, NOEQ] },
    // 4 FET LDC · Multi — modern multi-pattern, mild presence.
    MicDef { omni: -1.0, dia: 2.5, prox: 1.0, circuit: 0, lf: 30.0, hf: 19000.0, eq: [(B, 7000.0, 1.0, 2.0), (B, 12000.0, 1.0, 1.5), NOEQ, NOEQ] },
    // 5 SDC · Pencil — small-diaphragm cardioid: fast, true off-axis.
    MicDef { omni: 0.5, dia: 1.3, prox: 1.0, circuit: 0, lf: 40.0, hf: 20000.0, eq: [(B, 9000.0, 1.4, 1.5), (LS, 90.0, 0.7, -1.0), NOEQ, NOEQ] },
    // 6 Dynamic · Snare/Amp — the classic instrument dynamic: presence peak, LF roll-off.
    MicDef { omni: 0.5, dia: 2.0, prox: 1.0, circuit: 2, lf: 110.0, hf: 13500.0, eq: [(B, 5800.0, 1.1, 5.0), (B, 2000.0, 1.5, -1.0), (B, 250.0, 1.0, -1.0), NOEQ] },
    // 7 Dynamic · Broadcast — smooth end-address vocal dynamic.
    MicDef { omni: 0.5, dia: 2.2, prox: 0.9, circuit: 2, lf: 60.0, hf: 15000.0, eq: [(B, 4000.0, 0.8, 2.0), (B, 300.0, 0.9, 0.8), NOEQ, NOEQ] },
    // 8 Dynamic · Tom/Guitar — large-capsule dynamic: chunk and bite.
    MicDef { omni: 0.5, dia: 3.0, prox: 1.0, circuit: 2, lf: 45.0, hf: 15000.0, eq: [(B, 4500.0, 1.0, 3.0), (B, 600.0, 1.2, -2.0), (B, 120.0, 1.0, 1.5), NOEQ] },
    // 9 Dynamic · Variable-D — the broadcast/kick dynamic that barely shows proximity effect.
    MicDef { omni: 0.42, dia: 2.6, prox: 0.25, circuit: 2, lf: 45.0, hf: 16000.0, eq: [(B, 3000.0, 0.7, 1.0), (HS, 10000.0, 0.7, -1.5), NOEQ, NOEQ] },
    // 10 Ribbon · Vintage — the big classic figure-8 ribbon: dark, huge low end close up.
    MicDef { omni: 0.0, dia: 4.0, prox: 1.2, circuit: 3, lf: 30.0, hf: 9000.0, eq: [(HS, 6000.0, 0.6, -4.0), (B, 150.0, 0.8, 1.5), NOEQ, NOEQ] },
    // 11 Ribbon · Modern — offset-ribbon figure-8: flat further up, handles guitar cabs.
    MicDef { omni: 0.0, dia: 3.0, prox: 1.1, circuit: 3, lf: 30.0, hf: 14000.0, eq: [(B, 2500.0, 1.0, -1.0), (HS, 9000.0, 0.7, -1.5), NOEQ, NOEQ] },
    // 12 Dynamic · Kick — the egg-shaped kick dynamic: bump at 100, scoop, click at 4 kHz.
    MicDef { omni: 0.4, dia: 3.0, prox: 0.9, circuit: 2, lf: 35.0, hf: 12000.0, eq: [(B, 90.0, 0.9, 4.0), (B, 420.0, 0.9, -5.0), (B, 4000.0, 1.0, 5.0), NOEQ] },
    // 13 Omni · Measurement — a true pressure omni: flat, no proximity, the reference.
    MicDef { omni: 1.0, dia: 0.7, prox: 0.0, circuit: 0, lf: 15.0, hf: 21000.0, eq: [NOEQ, NOEQ, NOEQ, NOEQ] },
];
/// Polar patterns for multi-pattern mics: omni share A (and random-energy efficiency).
const PATTERNS: [f64; 6] = [1.0, 0.7, 0.5, 0.37, 0.25, 0.0];

/// A source: its radiating size (m — how close "close" is), the far-field body balance, and
/// what each placement hears up close. Order = MIC_SOURCES in micModels.ts.
struct Src { size: f64, far: [(f64, f64, f64); 2], places: [[(f64, f64, f64); 3]; 4] }
const Z: (f64, f64, f64) = (1000.0, 1.0, 0.0);
const SOURCES: [Src; 22] = [
    // 0 Any source — neutral.
    Src { size: 0.4, far: [Z, Z], places: [[Z, Z, Z]; 4] },
    // 1 Steel-string acoustic: 12th fret, soundhole, bridge, lower bout
    Src { size: 0.45, far: [(200.0, 0.9, 1.0), (3000.0, 1.0, 1.0)], places: [
        [(2500.0, 0.9, 2.5), (6000.0, 0.8, 2.0), (180.0, 0.9, -1.5)],
        [(110.0, 1.4, 7.0), (220.0, 1.0, 3.0), (3000.0, 0.8, -2.0)],
        [(1400.0, 0.9, 2.5), (250.0, 0.9, -2.0), (8000.0, 0.8, 1.0)],
        [(160.0, 0.9, 3.5), (700.0, 1.0, 1.5), (4000.0, 0.8, -2.0)]] },
    // 2 Nylon guitar: neck join, soundhole, bridge, body
    Src { size: 0.45, far: [(220.0, 0.9, 1.5), (2500.0, 1.0, 0.5)], places: [
        [(2200.0, 0.9, 2.0), (180.0, 0.9, -1.0), Z],
        [(105.0, 1.4, 6.0), (230.0, 1.0, 2.5), (3500.0, 0.8, -2.5)],
        [(1200.0, 0.9, 2.0), (300.0, 1.0, -1.5), Z],
        [(180.0, 0.9, 3.0), (3500.0, 0.8, -2.0), Z]] },
    // 3 Grand piano: hammers, mid-strings, bend/curve, lid
    Src { size: 1.3, far: [(250.0, 0.8, 1.0), (4000.0, 0.9, -1.0)], places: [
        [(3500.0, 0.8, 4.0), (1200.0, 1.0, 2.0), (120.0, 0.8, -2.0)],
        [(400.0, 0.8, 1.5), (2500.0, 0.9, 1.0), Z],
        [(90.0, 0.9, 3.5), (250.0, 0.9, 2.0), (5000.0, 0.8, -1.5)],
        [(180.0, 0.8, 1.0), (3000.0, 0.9, 1.0), (10000.0, 0.8, -1.0)]] },
    // 4 Upright piano: open top, soundboard back, keyboard, toe board
    Src { size: 1.0, far: [(300.0, 0.8, 1.5), (3000.0, 0.9, -0.5)], places: [
        [(2500.0, 0.9, 2.5), (500.0, 1.0, 1.0), Z],
        [(120.0, 0.9, 3.5), (400.0, 0.9, 2.0), (4000.0, 0.8, -3.0)],
        [(1500.0, 1.0, 2.0), (6000.0, 0.8, 1.5), (200.0, 0.9, -1.5)],
        [(100.0, 0.9, 3.0), (700.0, 0.9, 1.0), (3000.0, 0.8, -2.5)]] },
    // 5 Violin / viola: above the bridge, f-hole, over the top (1 m), scroll side
    Src { size: 0.35, far: [(2500.0, 0.9, 1.0), (450.0, 1.0, 1.0)], places: [
        [(3200.0, 1.0, 4.0), (8000.0, 0.8, 2.0), (280.0, 1.0, -1.0)],
        [(280.0, 1.2, 4.0), (500.0, 1.0, 2.0), (3000.0, 0.9, -1.5)],
        [(2500.0, 0.8, 1.0), (6000.0, 0.8, 0.5), Z],
        [(1200.0, 1.0, 1.0), (4000.0, 0.8, -3.0), (400.0, 1.0, 1.0)]] },
    // 6 Cello: f-hole, bridge, fingerboard, endpin/floor
    Src { size: 0.6, far: [(200.0, 0.9, 1.5), (2000.0, 0.9, 0.5)], places: [
        [(100.0, 1.2, 5.0), (230.0, 1.0, 2.5), (2500.0, 0.9, -2.0)],
        [(1800.0, 1.0, 3.0), (5000.0, 0.8, 2.0), (150.0, 0.9, -1.0)],
        [(800.0, 1.0, 2.0), (3000.0, 0.9, 1.0), Z],
        [(80.0, 0.9, 3.0), (300.0, 0.9, 1.5), (3500.0, 0.8, -3.0)]] },
    // 7 Upright bass: f-hole, bridge, fingerboard (attack), body/floor
    Src { size: 0.9, far: [(90.0, 0.9, 1.0), (1000.0, 0.9, 0.5)], places: [
        [(70.0, 1.2, 6.0), (160.0, 1.0, 2.0), (1500.0, 0.9, -2.0)],
        [(900.0, 1.0, 2.0), (2500.0, 0.9, 1.5), (60.0, 0.9, -2.0)],
        [(1300.0, 1.0, 3.0), (3500.0, 0.9, 2.0), (100.0, 0.9, -1.5)],
        [(60.0, 0.9, 3.5), (250.0, 0.9, 1.5), (2000.0, 0.8, -2.5)]] },
    // 8 Kick drum: inside at the beater, inside middle, port, outside front
    Src { size: 0.55, far: [(60.0, 0.9, 1.0), (400.0, 1.0, -1.0)], places: [
        [(4000.0, 0.9, 5.0), (2500.0, 1.0, 3.0), (60.0, 0.9, -2.0)],
        [(80.0, 1.0, 3.0), (400.0, 0.9, -4.0), (3000.0, 0.9, 2.0)],
        [(55.0, 1.2, 5.0), (400.0, 0.9, -3.0), (3000.0, 0.9, -1.0)],
        [(45.0, 1.0, 5.0), (120.0, 0.9, 2.0), (2500.0, 0.8, -4.0)]] },
    // 9 Snare: top rim, top centre, bottom (wires), shell side
    Src { size: 0.36, far: [(200.0, 1.0, 1.0), (5000.0, 0.9, 1.0)], places: [
        [(200.0, 1.2, 3.0), (900.0, 1.4, 1.5), (5000.0, 0.9, 2.5)],
        [(180.0, 1.2, 2.0), (3000.0, 1.0, 3.0), (600.0, 1.0, -1.5)],
        [(7000.0, 0.8, 6.0), (200.0, 0.9, -4.0), (3000.0, 1.0, 2.0)],
        [(250.0, 1.0, 3.0), (1000.0, 1.2, 2.0), (6000.0, 0.8, -1.0)]] },
    // 10 Toms: rim, centre, under (resonant head), shell
    Src { size: 0.4, far: [(110.0, 1.0, 1.0), (4000.0, 0.9, 0.0)], places: [
        [(100.0, 1.2, 3.0), (4000.0, 1.0, 3.0), (450.0, 1.0, -2.0)],
        [(90.0, 1.2, 4.0), (500.0, 0.9, -1.5), (2500.0, 1.0, 1.0)],
        [(80.0, 1.3, 5.0), (300.0, 1.0, 1.0), (3000.0, 0.8, -3.0)],
        [(150.0, 1.0, 2.0), (900.0, 1.0, 2.0), Z]] },
    // 11 Drum kit (overheads): spaced pair, X/Y above, three-mic "over-and-side", room
    Src { size: 1.6, far: [(100.0, 0.9, 1.5), (4000.0, 0.9, -1.0)], places: [
        [(8000.0, 0.8, 2.5), (3500.0, 0.9, 1.0), (200.0, 0.9, 1.0)],
        [(6000.0, 0.8, 2.0), (400.0, 0.9, -1.5), Z],
        [(180.0, 0.9, 2.0), (4000.0, 0.9, 1.0), (60.0, 0.9, 2.0)],
        [(120.0, 0.9, 2.0), (2000.0, 0.9, -1.0), (7000.0, 0.8, -2.0)]] },
    // 12 Hand drums (conga, djembe, tabla, cajón): top rim, centre, below/port, room
    Src { size: 0.35, far: [(150.0, 1.0, 1.0), (3000.0, 0.9, 0.0)], places: [
        [(3500.0, 1.0, 4.0), (800.0, 1.0, 1.5), (120.0, 1.0, -1.0)],
        [(220.0, 1.2, 3.0), (2500.0, 1.0, 1.5), Z],
        [(80.0, 1.2, 5.0), (300.0, 1.0, 1.0), (3000.0, 0.8, -3.0)],
        [(150.0, 0.9, 1.5), (5000.0, 0.8, -1.5), Z]] },
    // 13 Trumpet / cornet / flugelhorn: on the bell axis, off-axis, above the bell, section distance
    Src { size: 0.3, far: [(1200.0, 0.9, 1.0), (5000.0, 0.9, -1.0)], places: [
        [(2500.0, 1.0, 3.0), (6000.0, 0.8, 4.0), (300.0, 0.9, -1.0)],
        [(1100.0, 0.9, 2.0), (5000.0, 0.8, -3.0), Z],
        [(900.0, 0.9, 1.5), (3500.0, 0.9, -1.0), (8000.0, 0.8, -3.0)],
        [(800.0, 0.8, 1.0), (4000.0, 0.8, -2.0), Z]] },
    // 14 Trombone / horn / tuba: bell, off-axis, behind (French horn's real sound), section
    Src { size: 0.55, far: [(250.0, 0.9, 1.5), (3000.0, 0.9, -2.0)], places: [
        [(1500.0, 1.0, 3.0), (4000.0, 0.8, 3.0), (200.0, 0.9, 1.0)],
        [(500.0, 0.9, 2.0), (3000.0, 0.8, -3.0), Z],
        [(300.0, 0.9, 2.5), (2000.0, 0.8, -4.0), (6000.0, 0.8, -4.0)],
        [(250.0, 0.8, 1.5), (2500.0, 0.8, -2.0), Z]] },
    // 15 Saxophone: bell, keys / body, above (between bell and keys), distance
    Src { size: 0.5, far: [(400.0, 0.9, 1.0), (2500.0, 0.9, 0.5)], places: [
        [(2500.0, 1.0, 4.0), (5500.0, 0.9, 2.0), (250.0, 0.9, -1.0)],
        [(350.0, 1.0, 2.5), (900.0, 1.0, 2.0), (4000.0, 0.8, -2.5)],
        [(700.0, 0.9, 1.5), (3000.0, 0.9, 1.0), Z],
        [(500.0, 0.8, 1.0), (6000.0, 0.8, -1.5), Z]] },
    // 16 Flute / clarinet / oboe / recorder: embouchure, keys (mid-body), above, distance
    Src { size: 0.4, far: [(1500.0, 0.9, 1.0), (6000.0, 0.8, -1.0)], places: [
        [(5000.0, 0.8, 4.0), (9000.0, 0.8, 3.0), (400.0, 1.0, -1.0)],
        [(800.0, 1.0, 2.0), (2000.0, 1.0, 1.5), (6000.0, 0.8, -2.0)],
        [(1500.0, 0.9, 1.5), (4000.0, 0.9, 1.0), Z],
        [(1200.0, 0.8, 1.0), (7000.0, 0.8, -2.0), Z]] },
    // 17 Lead vocal: lips (5 cm), pop distance (15 cm), 30 cm, distant
    Src { size: 0.2, far: [(2500.0, 0.9, 0.5), (200.0, 0.9, 0.0)], places: [
        [(200.0, 0.9, 2.0), (5500.0, 1.0, 2.0), (8000.0, 0.8, 2.0)],
        [(3000.0, 0.9, 1.5), (300.0, 1.0, 0.5), Z],
        [(2500.0, 0.9, 1.0), (10000.0, 0.8, 1.0), Z],
        [(1500.0, 0.8, 1.0), (7000.0, 0.8, -1.5), Z]] },
    // 18 Choir / ensemble: front row, above the section, pair at the conductor, hall
    Src { size: 3.0, far: [(250.0, 0.8, 1.0), (5000.0, 0.8, -1.5)], places: [
        [(3000.0, 0.9, 2.0), (8000.0, 0.8, 1.5), Z],
        [(2000.0, 0.9, 1.0), (300.0, 0.9, 0.5), Z],
        [(250.0, 0.8, 1.0), (4000.0, 0.8, 0.5), Z],
        [(200.0, 0.8, 1.5), (5000.0, 0.8, -2.0), Z]] },
    // 19 Guitar cab: cap (dust cap), cap edge, cone, off-axis edge
    Src { size: 0.35, far: [(150.0, 0.9, 1.5), (3000.0, 0.9, -1.0)], places: [
        [(3500.0, 1.0, 4.0), (6000.0, 0.8, 2.0), (150.0, 0.9, -1.0)],
        [(2500.0, 1.0, 2.0), (500.0, 1.0, 0.5), Z],
        [(800.0, 1.0, 2.0), (4000.0, 0.8, -3.0), (120.0, 0.9, 1.5)],
        [(400.0, 1.0, 1.5), (3000.0, 0.8, -5.0), (110.0, 0.9, 2.0)]] },
    // 20 Mallets / harp (marimba, vibes, harp, kalimba): bars, resonators, soundboard, distance
    Src { size: 1.0, far: [(400.0, 0.9, 1.0), (3000.0, 0.9, 0.0)], places: [
        [(3500.0, 0.9, 3.0), (8000.0, 0.8, 1.5), (300.0, 0.9, -1.0)],
        [(180.0, 1.1, 4.0), (500.0, 1.0, 2.0), (4000.0, 0.8, -2.0)],
        [(250.0, 1.0, 2.5), (1500.0, 0.9, 1.0), Z],
        [(300.0, 0.8, 1.0), (6000.0, 0.8, -1.5), Z]] },
    // 21 World plucked (oud, kora, sitar, koto, banjo): neck, soundhole/skin, bridge, body
    Src { size: 0.5, far: [(250.0, 0.9, 1.0), (3000.0, 0.9, 0.5)], places: [
        [(2500.0, 0.9, 2.5), (6000.0, 0.8, 2.0), (200.0, 0.9, -1.0)],
        [(130.0, 1.2, 5.0), (300.0, 1.0, 2.0), (3500.0, 0.8, -2.0)],
        [(1600.0, 1.0, 3.0), (4000.0, 0.9, 1.5), (250.0, 0.9, -1.5)],
        [(200.0, 0.9, 3.0), (800.0, 1.0, 1.0), (4000.0, 0.8, -1.5)]] },
];
const C_SOUND: f64 = 343.0;
const MAX_TOF: f64 = 0.032; // 11 m of flight

/// One microphone's tone path (the parts that depend on that mic and its distance).
#[derive(Clone, Copy, Default)]
struct MicPath { place: [Svf; 3], far: [Svf; 2], mic: [Svf; 4], lf: Svf, hf: Svf, prox: Svf, offax: Svf, air: Svf, g: f64 }
impl MicPath {
    /// `on` = this mic is in the circuit. Returns (pattern gain, random-energy efficiency).
    fn set(&mut self, src: &Src, place: usize, dist: f64, mic: &MicDef, pattern_a: f64, angle_deg: f64, sr: f64) -> f64 {
        let a = if mic.omni < 0.0 { pattern_a } else { mic.omni };
        let gshare = 1.0 - a;
        let th = angle_deg.to_radians();
        // Pattern gain on the axis to the source; at the back of a figure-8 the polarity flips.
        self.g = a + gshare * th.cos();
        // Near field: the placement's local radiation, fading to the instrument's overall balance
        // as the mic backs off past a few instrument sizes.
        let nf = c01(1.0 - (dist / src.size.max(0.05)).max(1e-3).ln() / 8f64.ln());
        for (k, f) in self.place.iter_mut().enumerate() { let (fz, q, db) = src.places[place][k]; f.set(Mode::Bell, clamp_hz(fz, sr), q, db * nf, sr); }
        for (k, f) in self.far.iter_mut().enumerate() { let (fz, q, db) = src.far[k]; f.set(Mode::Bell, clamp_hz(fz, sr), q, db * (1.0 - nf), sr); }
        for (k, f) in self.mic.iter_mut().enumerate() { let (m, fz, q, db) = mic.eq[k]; f.set(m, clamp_hz(fz, sr), q, db, sr); }
        self.lf.set(Mode::Hp, mic.lf, 0.6, 0.0, sr);
        self.hf.set(Mode::Lp, mic.hf.min(sr * 0.45), 0.6, 0.0, sr);
        // Proximity effect: the gradient share of the capsule rises 6 dB/oct below c / (2πr)
        // (corrected flat for the far field by design), capped where real mics' bass roll-off
        // and the source size stop it.
        let fp = C_SOUND / (2.0 * PI * dist.max(0.01));
        let boost = 20.0 * (1.0 + (fp / 70.0).powi(2)).sqrt().log10();
        let prox_db = (boost * gshare * th.cos().abs() * mic.prox).min(16.0);
        self.prox.set(Mode::LowShelf, fp.clamp(40.0, 700.0), 0.55, prox_db, sr);
        // Off-axis: a diaphragm becomes directional once the wavelength nears its size, so the
        // top end falls away off-axis — more for a big diaphragm (and not at all at 0°).
        let f_dia = C_SOUND / (PI * mic.dia / 100.0);
        let off = (1.0 - th.cos()) * 0.5;
        self.offax.set(Mode::HighShelf, f_dia.clamp(2000.0, 16000.0), 0.6, -14.0 * off * (if a >= 0.99 { 0.5 } else { 1.0 }), sr);
        // Air absorption: ~0.1 dB per metre at 8–10 kHz (50 % humidity, 20 °C).
        self.air.set(Mode::HighShelf, 8000.0, 0.6, -0.12 * dist, sr);
        a
    }
    /// The capsule alone: its EQ and band limits, flat placement, no proximity or off-axis.
    fn set_voicing(&mut self, mic: &MicDef, sr: f64) {
        self.g = 1.0;
        for f in self.place.iter_mut().chain(self.far.iter_mut()) { f.set(Mode::Bell, 1000.0, 1.0, 0.0, sr); }
        for (k, f) in self.mic.iter_mut().enumerate() { let (m, fz, q, db) = mic.eq[k]; f.set(m, clamp_hz(fz, sr), q, db, sr); }
        self.lf.set(Mode::Hp, mic.lf, 0.6, 0.0, sr);
        self.hf.set(Mode::Lp, mic.hf.min(sr * 0.45), 0.6, 0.0, sr);
        self.prox.set(Mode::LowShelf, 200.0, 0.55, 0.0, sr);
        self.offax.set(Mode::HighShelf, 8000.0, 0.6, 0.0, sr);
        self.air.set(Mode::HighShelf, 8000.0, 0.6, 0.0, sr);
    }
    #[inline(always)]
    fn tick(&mut self, ch: usize, x: f64) -> f64 {
        let mut y = x;
        for f in self.place.iter_mut() { y = f.tick(ch, y); }
        for f in self.far.iter_mut() { y = f.tick(ch, y); }
        y = self.prox.tick(ch, y);
        y = self.offax.tick(ch, y);
        y = self.air.tick(ch, y);
        for f in self.mic.iter_mut() { y = f.tick(ch, y); }
        y = self.hf.tick(ch, self.lf.tick(ch, y));
        y * self.g
    }
}

/// Small 4-line FDN for the diffuse room the far mics hear.
struct Room { dl: [DelayLine; 4], len: [usize; 4], g: f64, damp: [OnePole; 4], dc: DcBlock }
impl Room {
    fn new() -> Self { Self { dl: [DelayLine::new(4096), DelayLine::new(4096), DelayLine::new(4096), DelayLine::new(4096)], len: [1031, 1327, 1523, 1801], g: 0.6, damp: [OnePole::default(); 4], dc: DcBlock::new(30.0, 48000.0) } }
    fn set(&mut self, size: f64, rt60: f64, sr: f64) {
        let base = [0.0213, 0.0277, 0.0319, 0.0373];
        for k in 0..4 { self.len[k] = ((base[k] * (0.5 + size) * sr) as usize).clamp(64, 4000); self.damp[k].set(5500.0 - 2500.0 * size, sr); }
        let mean = self.len.iter().sum::<usize>() as f64 / 4.0 / sr;
        self.g = 10f64.powf(-3.0 * mean / rt60.max(0.1));
        self.dc = DcBlock::new(30.0, sr);
    }
    #[inline(always)]
    fn tick(&mut self, x: f64) -> (f64, f64) {
        let o = [self.dl[0].tap(self.len[0]), self.dl[1].tap(self.len[1]), self.dl[2].tap(self.len[2]), self.dl[3].tap(self.len[3])];
        // Householder feedback (energy-preserving), damped per line.
        let s = (o[0] + o[1] + o[2] + o[3]) * 0.5;
        for k in 0..4 {
            let fb = self.damp[k].tick(0, (o[k] - s) * self.g);
            self.dl[k].push(x + fb);
        }
        let l = self.dc.tick(0, o[0] - o[2]);
        let r = self.dc.tick(1, o[1] - o[3]);
        (l * 0.5, r * 0.5)
    }
}

pub struct MicSim {
    sr: f64, p: P<MICSIM_PARAMS>,
    a: MicPath, b: MicPath, b_on: bool,
    tof: [DelayLine; 2], tofa: [DelayLine; 2], er: DelayLine, room: Room, align_on: bool, cut_on: bool,
    d_a: f64, d_b: f64, bounce_a: (f64, f64), bounce_b: (f64, f64), walls: [(f64, f64); 2],
    dir_a: f64, rev_a: f64, dir_b: f64, rev_b: f64, ga: f64, gb: f64, width: f64,
    os: Os2, circuit_a: u8, pre: usize, pre_drive: f64, iron: Iron, cut: [Svf; 2], out: f64, in_model: bool,
}
impl MicSim {
    pub fn new(sr: f64) -> Self {
        let n = (MAX_TOF * sr) as usize + 8;
        Self {
            sr, p: P::new([0.0, 0.0, 20.0, 2.0, 2.0, 0.0, -1.0, 3.0, 0.0, 0.0, 0.35, 0.0, 0.0, 0.2, 20.0, 0.35, 0.0, 0.0]),
            a: MicPath::default(), b: MicPath::default(), b_on: false,
            tof: [DelayLine::new(n), DelayLine::new(n)], tofa: [DelayLine::new(n), DelayLine::new(n)], er: DelayLine::new(n), room: Room::new(), align_on: false, cut_on: false,
            d_a: 0.2, d_b: 3.0, bounce_a: (1.0, 0.0), bounce_b: (1.0, 0.0), walls: [(1.0, 0.0); 2],
            dir_a: 1.0, rev_a: 0.0, dir_b: 1.0, rev_b: 0.0, ga: 1.0, gb: 0.0, width: 0.35,
            os: Os2::default(), circuit_a: 0, pre: 0, pre_drive: 1.0, iron: Iron::default(), cut: [Svf::default(); 2], out: 1.0, in_model: false,
        }
    }
    fn update(&mut self) {
        let (sr, v) = (self.sr, self.p.v);
        let src = &SOURCES[idx(v[0], SOURCES.len())];
        let place = idx(v[1], 4);
        let liveness = c01(v[10]);
        // Distance A in cm (1 cm … 8 m); B in metres (0.3 … 10 m).
        self.d_a = (v[2].clamp(1.0, 800.0)) / 100.0;
        let mic_a = &MICS[idx(v[3], MICS.len())];
        let pa = PATTERNS[idx(v[4], PATTERNS.len())];
        self.in_model = v[17] > 0.5;
        let a_share = if self.in_model {
            // Placement, distance, pattern, proximity, off-axis and the far pair all happened
            // in the instrument; keep the capsule's own voicing and the room ratio.
            self.a.set_voicing(mic_a, sr);
            if mic_a.omni < 0.0 { pa } else { mic_a.omni }
        } else {
            self.a.set(src, place, self.d_a, mic_a, pa, v[5].clamp(0.0, 180.0), sr)
        };
        self.circuit_a = mic_a.circuit;
        let mb = v[6].round() as i64;
        self.b_on = !self.in_model && mb >= 0 && (mb as usize) < MICS.len();
        self.d_b = v[7].clamp(0.3, 10.0);
        let mut b_share = 1.0;
        if self.b_on {
            let mic_b = &MICS[mb as usize];
            let pb = PATTERNS[idx(v[8], PATTERNS.len())];
            b_share = self.b.set(src, 3, self.d_b, mic_b, pb, 0.0, sr);
        }
        // Critical distance: where direct and reverberant energy are equal. A live room brings it
        // in; a directional mic pushes it out by 1/√REE (REE = A² + (1−A)²/3).
        let dc_room = 0.35 + 2.6 * (1.0 - liveness);
        let ree = |a: f64| (a * a + (1.0 - a) * (1.0 - a) / 3.0).max(0.05);
        let ratio = |d: f64, a: f64| d / (dc_room / ree(a).sqrt());
        let ra = ratio(self.d_a, a_share);
        self.dir_a = 1.0 / (1.0 + ra * ra).sqrt();
        self.rev_a = ra / (1.0 + ra * ra).sqrt();
        let rb = ratio(self.d_b, b_share);
        self.dir_b = 1.0 / (1.0 + rb * rb).sqrt();
        self.rev_b = rb / (1.0 + rb * rb).sqrt();
        // Floor bounce (source and mic ~1.1 m up): the reflected path is longer by
        // √(d² + 4h²) − d, and weaker by the path ratio and a soft floor.
        let h = 1.1;
        let bounce = |d: f64| { let path = (d * d + 4.0 * h * h).sqrt(); ((path - d) / C_SOUND * sr, 0.45 * d / path) };
        self.bounce_a = if self.in_model { (1.0, 0.0) } else { bounce(self.d_a) };
        self.bounce_b = bounce(self.d_b);
        // Two side walls, set by the room size the liveness implies.
        let wall = 2.0 + 4.0 * liveness;
        self.walls = [(((2.0 * wall) / C_SOUND * sr).min(MAX_TOF * sr - 4.0), 0.3 * liveness), (((2.6 * wall) / C_SOUND * sr).min(MAX_TOF * sr - 4.0), 0.22 * liveness)];
        self.room.set(liveness, 0.25 + 1.1 * liveness, sr);
        let blend = c01(v[9]);
        let (ga, gb) = equal_power(if self.b_on { blend } else { 0.0 });
        self.ga = ga; self.gb = gb;
        // Align: shift mic A late to meet mic B (what an engineer does with a delay or by moving
        // the mic); off = the real arrival-time difference, comb filter and all.
        self.align_on = v[11] > 0.5;
        self.pre = idx(v[12], 4);
        self.pre_drive = 0.4 + 4.0 * c01(v[13]).powi(2);
        let iron_amt = match (self.pre, self.circuit_a) { (2, _) => 0.6, (_, 3) => 0.45, (_, 1) => 0.3, (3, _) => 0.2, _ => 0.1 };
        self.iron.set(80.0, iron_amt * (0.3 + c01(v[13])), 1.0 + 2.5 * c01(v[13]), sr);
        let lc = v[14].clamp(16.0, 300.0);
        self.cut_on = lc > 21.0;
        self.cut[0].set(Mode::Hp, lc, 0.71, 0.0, sr);
        self.width = c01(v[15]);
        self.out = db_to_gain(v[16].clamp(-24.0, 12.0));
    }
}
impl Device for MicSim {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn latency(&self) -> u32 { OS4_LATENCY as u32 }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        if self.p.take() { self.update(); }
        let sr = self.sr;
        let tof_a = if self.align_on && self.b_on { ((self.d_b - self.d_a).max(0.0) / C_SOUND * sr).min(MAX_TOF * sr - 4.0) } else { 0.0 };
        let tof_b = if self.align_on { 0.0 } else { ((self.d_b - self.d_a).max(0.0) / C_SOUND * sr).min(MAX_TOF * sr - 4.0) };
        let (pre, drive, circ) = (self.pre, self.pre_drive, self.circuit_a);
        for i in 0..l.len() {
            let (xl, xr) = (l[i] as f64, r[i] as f64);
            let mid = 0.5 * (xl + xr);
            let side = 0.5 * (xl - xr);
            // The sound in the air at the mic: direct + floor bounce + walls.
            self.er.push(mid);
            let air_a = mid + self.bounce_a.1 * self.er.tap_frac(self.bounce_a.0.max(1.0));
            let walls = self.walls[0].1 * self.er.tap_frac(self.walls[0].0.max(1.0)) + self.walls[1].1 * self.er.tap_frac(self.walls[1].0.max(1.0));
            let (rl, rr) = self.room.tick(mid + 0.5 * walls);
            let mut out = [0.0f64; 2];
            for ch in 0..2 {
                // Mic A: direct (with its own pickup) plus its share of the room.
                let room_c = if ch == 0 { rl } else { rr };
                let sa = self.a.tick(ch, air_a + walls * 0.5) * self.dir_a + room_c * self.rev_a * 1.4;
                let side_c = if ch == 0 { side } else { -side };
                // In model mode the instrument's own pair made the stereo: keep it whole.
                let sw = if self.in_model { 1.0 } else { self.width };
                let mut y = sa + sw * side_c * self.dir_a * self.a.g.abs();
                // Mic B (far / room): its own pickup, arriving later by the extra flight distance.
                if self.b_on {
                    let air_b = mid + self.bounce_b.1 * self.er.tap_frac(self.bounce_b.0.max(1.0)) + walls;
                    let sb = self.b.tick(ch, air_b) * self.dir_b + room_c * self.rev_b * 1.4;
                    self.tof[ch].push(sb);
                    let bd = if tof_b > 0.5 { self.tof[ch].tap_frac(tof_b) } else { sb };
                    self.tofa[ch].push(y);
                    let ad = if tof_a > 0.5 { self.tofa[ch].tap_frac(tof_a) } else { y };
                    y = self.ga * ad + self.gb * bd;
                }
                // Mic circuit + preamp: tube (even), FET (clean), dynamic (none), ribbon (iron).
                let asym = match (pre, circ) { (1, _) => 0.12, (_, 1) => 0.08, (2, _) => 0.05, _ => 0.02 };
                let o = self.os.o[ch].run(y, |u| sat(u, drive, asym));
                let mut z = self.iron.tick(ch, o);
                if self.cut_on { z = self.cut[0].tick(ch, z); }
                out[ch] = z * self.out;
            }
            l[i] = finite(out[0]) as f32; r[i] = finite(out[1]) as f32;
        }
    }
}

// ═══ 65 fetcomp — input, output, attack, release, ratio, mix ═══════════════════════════════
pub struct FetComp { sr: f64, p: P<6>, gin: f64, gout: f64, att: f64, rel: f64, ratio: f64, knee: f64, all: bool, gr: [f64; 2], last: [f64; 2], env: [f64; 2], wet: f64, dry: f64, meter: f64 }
impl FetComp {
    pub fn new(sr: f64) -> Self { Self { sr, p: P::new([18.0, -10.0, 4.0, 4.0, 0.0, 100.0]), gin: 1.0, gout: 1.0, att: 0.0, rel: 0.0, ratio: 4.0, knee: 4.0, all: false, gr: [0.0; 2], last: [0.0; 2], env: [0.0; 2], wet: 1.0, dry: 0.0, meter: 0.0 } }
    fn update(&mut self) {
        let (sr, v) = (self.sr, self.p.v);
        self.gin = db_to_gain(v[0].clamp(0.0, 48.0) - 18.0);
        self.gout = db_to_gain(v[1].clamp(-30.0, 12.0) + 8.0);
        // Knob 1 = slowest, 7 = fastest (the real face): 800 µs … 20 µs attack, 1.1 s … 50 ms release.
        let a = (v[2].clamp(1.0, 7.0) - 1.0) / 6.0;
        let r = (v[3].clamp(1.0, 7.0) - 1.0) / 6.0;
        self.att = tc_coef(800e-6 * (20e-6f64 / 800e-6).powf(a), sr);
        self.rel = tc_coef(1.1 * (0.05f64 / 1.1).powf(r), sr);
        let ri = idx(v[4], 5);
        self.all = ri == 4;
        self.ratio = [4.0, 8.0, 12.0, 20.0, 24.0][ri];
        self.knee = [8.0, 5.0, 3.0, 2.0, 1.0][ri];
        let (d, w) = equal_power(c01(v[5] / 100.0));
        if v[5] >= 99.9 { self.dry = 0.0; self.wet = 1.0; } else { self.dry = d; self.wet = w; }
    }
}
impl Device for FetComp {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn gr_db(&self) -> f64 { self.meter }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        if self.p.take() { self.update(); }
        let thr = -10.0;
        let mut m = 0.0f64;
        for ch in 0..2 {
            let buf: &mut [f32] = if ch == 0 { &mut *l } else { &mut *r };
            for s in buf.iter_mut() {
                let x = *s as f64 * self.gin;
                // Feedback detector: the FET's gate is driven from the output amplifier.
                let det = self.last[ch].abs();
                self.env[ch] = if det > self.env[ch] { det } else { self.env[ch] * 0.9995 + det * 0.0005 };
                let lv = gain_to_db(self.env[ch]);
                let over = lv - thr;
                let sl = 1.0 / self.ratio - 1.0;
                let k = self.knee;
                let mut tgt = if 2.0 * over.abs() <= k { sl * (over + k / 2.0).powi(2) / (2.0 * k) } else if over > 0.0 { sl * over } else { 0.0 };
                // All buttons in: the bias goes strange — overshoot on attacks, a flattened knee.
                if self.all { tgt *= 1.35; }
                let c = if tgt < self.gr[ch] { self.att } else { self.rel };
                self.gr[ch] = c * self.gr[ch] + (1.0 - c) * tgt;
                let g = db_to_gain(self.gr[ch]);
                let mut y = x * g;
                // The FET adds second harmonic in proportion to how hard it is working.
                let work = (-self.gr[ch] / 20.0).clamp(0.0, 1.0);
                y += (0.06 + if self.all { 0.12 } else { 0.0 }) * work * y * y.abs();
                y = sat(y, 0.9, 0.03); // class-A output stage + transformer
                self.last[ch] = y;
                *s = finite(self.dry * (*s as f64) + self.wet * y * self.gout) as f32;
                m = m.min(self.gr[ch]);
            }
        }
        self.meter = m;
    }
}

// ═══ 66 optocomp — peak, gain, mode, emphasis, mix ══════════════════════════════════════════
pub struct OptoComp { sr: f64, p: P<5>, sc: Svf, emph: bool, sens: f64, limit: bool, light: [f64; 2], cell: [f64; 2], mem: [f64; 2], la: f64, lr: f64, fast: f64, slow: f64, memc: f64, makeup: f64, wet: f64, dry: f64, meter: f64 }
impl OptoComp {
    pub fn new(sr: f64) -> Self { Self { sr, p: P::new([40.0, 6.0, 0.0, 0.0, 100.0]), sc: Svf::default(), emph: false, sens: 1.0, limit: false, light: [0.0; 2], cell: [0.0; 2], mem: [0.0; 2], la: 0.0, lr: 0.0, fast: 0.0, slow: 0.0, memc: 0.0, makeup: 1.0, wet: 1.0, dry: 0.0, meter: 0.0 } }
    fn update(&mut self) {
        let (sr, v) = (self.sr, self.p.v);
        self.sens = db_to_gain(0.42 * v[0].clamp(0.0, 100.0) - 6.0);
        self.makeup = db_to_gain(v[1].clamp(0.0, 40.0));
        self.limit = v[2] > 0.5;
        self.emph = v[3] > 0.0;
        self.sc.set(Mode::HighShelf, 2500.0, 0.6, 10.0 * c01(v[3]), sr);
        // The electroluminescent panel lights in ~10 ms; the photocell releases 50 % in ~60 ms,
        // then the rest over 0.5–5 s, slower the longer it has been lit.
        self.la = tc_coef(0.01, sr); self.lr = tc_coef(0.03, sr);
        self.fast = tc_coef(0.06, sr); self.slow = tc_coef(1.5, sr);
        self.memc = tc_coef(2.0, sr);
        let (d, w) = equal_power(c01(v[4] / 100.0));
        if v[4] >= 99.9 { self.dry = 0.0; self.wet = 1.0; } else { self.dry = d; self.wet = w; }
    }
}
impl Device for OptoComp {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn gr_db(&self) -> f64 { self.meter }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        if self.p.take() { self.update(); }
        let mut m = 0.0f64;
        for i in 0..l.len() {
            let x = [l[i] as f64, r[i] as f64];
            // The two channels of a stereo pair share one light (strapped units).
            let mut d = 0.0f64;
            for ch in 0..2 { let s = if self.emph { self.sc.tick(ch, x[ch]) } else { x[ch] }; d = d.max(s.abs()); }
            let drive = d * self.sens;
            let c = if drive > self.light[0] { self.la } else { self.lr };
            self.light[0] = c * self.light[0] + (1.0 - c) * drive;
            let lit = self.light[0];
            self.mem[0] = self.memc * self.mem[0] + (1.0 - self.memc) * lit.min(1.0);
            let target = lit;
            let rc = self.fast + (self.slow - self.fast) * self.mem[0].clamp(0.0, 1.0);
            self.cell[0] = if target > self.cell[0] { target } else { rc * self.cell[0] + (1.0 - rc) * target };
            // Gain from the cell's conductance: compress ≈ 3:1, limit ≈ 10:1 (soft, program-dependent).
            let k = if self.limit { 9.0 } else { 2.0 };
            let g = 1.0 / (1.0 + k * self.cell[0].max(0.0)).powf(0.9);
            for ch in 0..2 {
                let mut y = x[ch] * g;
                y = sat(y * 1.2, 0.8, 0.08) / 1.2; // tube make-up stage: gentle 2nd harmonic
                let o = self.dry * x[ch] + self.wet * y * self.makeup;
                if ch == 0 { l[i] = finite(o) as f32; } else { r[i] = finite(o) as f32; }
            }
            m = m.min(gain_to_db(g));
        }
        let _ = self.cell[1] + self.light[1] + self.mem[1];
        self.meter = m;
    }
}

// ═══ 67 programeq — lowFreq, lowBoost, lowAtten, highFreq, highBoost, bandwidth, highAttenFreq,
//                    highAtten, output, drive
pub struct ProgramEq { sr: f64, p: P<10>, f: [Svf; 4], os: Os2, drive: f64, out: f64 }
impl ProgramEq {
    pub fn new(sr: f64) -> Self { Self { sr, p: P::new([2.0, 0.0, 0.0, 4.0, 0.0, 5.0, 1.0, 0.0, 0.0, 0.2]), f: [Svf::default(); 4], os: Os2::default(), drive: 1.0, out: 1.0 } }
    fn update(&mut self) {
        let (sr, v) = (self.sr, self.p.v);
        let lf = [20.0, 30.0, 60.0, 100.0][idx(v[0], 4)];
        let hf = [3000.0, 4000.0, 5000.0, 8000.0, 10000.0, 12000.0, 16000.0][idx(v[3], 7)];
        let haf: f64 = [5000.0, 10000.0, 20000.0][idx(v[6], 3)];
        // Boost is a resonant shelf at the switch frequency; attenuation is a broader shelf
        // turning over higher up. Both at once: more lows AND a dip in the low mids.
        self.f[0].set(Mode::LowShelf, lf, 0.95, 1.4 * v[1].clamp(0.0, 10.0), sr);
        self.f[1].set(Mode::LowShelf, lf * 2.5, 0.5, -1.0 * v[2].clamp(0.0, 10.0), sr);
        let bw = v[5].clamp(0.0, 10.0);
        self.f[2].set(Mode::Bell, clamp_hz(hf, sr), 2.5 - 0.22 * bw, 1.8 * v[4].clamp(0.0, 10.0), sr);
        self.f[3].set(Mode::HighShelf, clamp_hz(haf.min(sr * 0.45), sr), 0.6, -2.0 * v[7].clamp(0.0, 10.0), sr);
        self.drive = 0.3 + 2.5 * c01(v[9]);
        self.out = db_to_gain(v[8].clamp(-12.0, 12.0));
    }
}
impl Device for ProgramEq {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn latency(&self) -> u32 { OS4_LATENCY as u32 }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        if self.p.take() { self.update(); }
        let d = self.drive;
        for ch in 0..2 {
            let buf: &mut [f32] = if ch == 0 { &mut *l } else { &mut *r };
            for s in buf.iter_mut() {
                let mut y = *s as f64;
                for f in self.f.iter_mut() { y = f.tick(ch, y); }
                // Passive network loss made back up by a push-pull tube stage.
                y = self.os.o[ch].run(y, |u| sat(u, d, 0.04));
                *s = finite(y * self.out) as f32;
            }
        }
    }
}

// ═══ 68 wexford — gain, hpf, lowFreq, lowGain, midFreq, midGain, highGain, output ═══════════
pub struct Wexford { sr: f64, p: P<8>, hp: [Svf; 2], hp_on: bool, f: [Svf; 3], os: Os2, iron: Iron, drive: f64, out: f64 }
impl Wexford {
    pub fn new(sr: f64) -> Self { Self { sr, p: P::new([10.0, 0.0, 2.0, 0.0, 3.0, 0.0, 0.0, 0.0]), hp: [Svf::default(); 2], hp_on: false, f: [Svf::default(); 3], os: Os2::default(), iron: Iron::default(), drive: 1.0, out: 1.0 } }
    fn update(&mut self) {
        let (sr, v) = (self.sr, self.p.v);
        let g = c01(v[0] / 30.0);
        self.drive = 0.4 + 3.2 * g * g;
        let hpi = idx(v[1], 5);
        self.hp_on = hpi > 0;
        let hpf = [20.0, 50.0, 80.0, 160.0, 300.0][hpi];
        self.hp[0].set(Mode::Hp, hpf, 1.0, 0.0, sr);
        self.hp[1].set(Mode::Hp, hpf, 0.5, 0.0, sr);
        let lfi = idx(v[2], 5);
        let lf = [35.0, 35.0, 60.0, 110.0, 220.0][lfi];
        // The inductor low shelf resonates: a bump at the corner and a dip just above on cuts.
        self.f[0].set(Mode::LowShelf, lf, 1.1, if lfi == 0 { 0.0 } else { v[3].clamp(-16.0, 16.0) }, sr);
        let mf = [360.0, 700.0, 1600.0, 3200.0, 4800.0, 7200.0][idx(v[4], 6)];
        self.f[1].set(Mode::Bell, mf, 0.7, v[5].clamp(-18.0, 18.0), sr);
        self.f[2].set(Mode::HighShelf, 12000.0f64.min(sr * 0.45), 0.6, v[6].clamp(-16.0, 16.0), sr);
        self.iron.set(60.0, 0.35 + 0.5 * g, 1.3 + 2.0 * g, sr);
        self.out = db_to_gain(v[7].clamp(-24.0, 12.0));
    }
}
impl Device for Wexford {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn latency(&self) -> u32 { OS4_LATENCY as u32 }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        if self.p.take() { self.update(); }
        let d = self.drive;
        for ch in 0..2 {
            let buf: &mut [f32] = if ch == 0 { &mut *l } else { &mut *r };
            for s in buf.iter_mut() {
                let x = self.iron.tick(ch, *s as f64); // input transformer
                // Single-ended class-A gain stages: strongly asymmetric, so 2nd harmonic leads.
                let mut y = self.os.o[ch].run(x, |u| sat(u, d, 0.15));
                if self.hp_on { y = { let t = self.hp[0].tick(ch, y); self.hp[1].tick(ch, t) }; }
                for f in self.f.iter_mut() { y = f.tick(ch, y); }
                *s = finite(y * self.out) as f32;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sine(f: f64, n: usize, a: f64) -> Vec<f32> { (0..n).map(|i| (a * (2.0 * PI * f * i as f64 / 48000.0).sin()) as f32).collect() }
    fn rms(x: &[f32]) -> f64 { (x.iter().map(|v| (*v as f64).powi(2)).sum::<f64>() / x.len() as f64).sqrt() }
    fn run(d: &mut dyn Device, f: f64, a: f64) -> (f64, f64) {
        let n = 48000;
        let mut l = sine(f, n, a); let mut r = l.clone();
        let inp = rms(&l[n / 2..]);
        for k in (0..n).step_by(128) { let e = (k + 128).min(n); let (lc, rc) = (&mut l[k..e], &mut r[k..e]); d.process(lc, rc); }
        assert!(l.iter().all(|v| v.is_finite()));
        (inp, rms(&l[n / 2..]))
    }
    #[test] fn all_finite_and_near_unity() {
        for (name, mut d) in [
            ("ferrostrip", Box::new(FerroStrip::new(48000.0)) as Box<dyn Device>),
            ("ferrobus", Box::new(FerroBus::new(48000.0))),
            ("tapedeck", Box::new(TapeDeck::new(48000.0))),
            ("micsim", Box::new(MicSim::new(48000.0))),
            ("fetcomp", Box::new(FetComp::new(48000.0))),
            ("optocomp", Box::new(OptoComp::new(48000.0))),
            ("programeq", Box::new(ProgramEq::new(48000.0))),
            ("wexford", Box::new(Wexford::new(48000.0))),
        ] {
            let (i, o) = run(d.as_mut(), 1000.0, 0.1);
            let db = 20.0 * (o / i).log10();
            eprintln!("{name}: {db:.2} dB at 1 kHz −20 dBFS");
            assert!(db.abs() < 12.0, "{name} level {db}");
        }
    }
    #[test] fn tape_unity_at_operating_level() {
        let mut t = TapeDeck::new(48000.0);
        t.set_param(7, 0.0); t.set_param(6, 0.0);
        let (i, o) = run(&mut t, 1000.0, db_to_gain(-18.0));
        let db = 20.0 * (o / i).log10();
        assert!(db.abs() < 1.5, "tape at −18: {db}");
    }
    #[test] fn proximity_lifts_lows_for_cardioid_not_omni() {
        let lows = |mic: f64, pat: f64, cm: f64| {
            let mut m = MicSim::new(48000.0);
            m.set_param(3, mic); m.set_param(4, pat); m.set_param(2, cm); m.set_param(6, -1.0); m.set_param(10, 0.0); m.set_param(13, 0.0);
            let (_, lo) = run(&mut m, 80.0, 0.05);
            let mut m2 = MicSim::new(48000.0);
            m2.set_param(3, mic); m2.set_param(4, pat); m2.set_param(2, cm); m2.set_param(6, -1.0); m2.set_param(10, 0.0); m2.set_param(13, 0.0);
            let (_, hi) = run(&mut m2, 1000.0, 0.05);
            20.0 * (lo / hi).log10()
        };
        let card_close = lows(2.0, 2.0, 3.0);
        let card_far = lows(2.0, 2.0, 200.0);
        let omni_close = lows(13.0, 0.0, 3.0);
        assert!(card_close - card_far > 6.0, "cardioid proximity {card_close} vs {card_far}");
        assert!((omni_close).abs() < 3.0, "omni has no proximity: {omni_close}");
    }
    #[test] fn fet_compresses() {
        let mut f = FetComp::new(48000.0);
        f.set_param(0, 40.0);
        run(&mut f, 1000.0, 0.5);
        assert!(f.gr_db() < -3.0);
    }
}
