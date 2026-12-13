// Batch 1 of The Pressing: EQ, dynamics, saturation, stereo, utility.
//
// Each device takes its parameters BY INDEX IN THE TS DESCRIPTOR'S `params` ORDER
// (services/melos/beats/fx/devices.ts → DEVICES), in the same units JS setParams reads. The order
// is written above every device; rust/plajah-fx/test/wasm.test.mjs checks the counts against the
// TS catalog. Parameters are stored on set and folded into coefficients once per block.

use crate::dsp::*;
use crate::dynamics::*;

pub trait Device {
    fn set_param(&mut self, i: usize, v: f64);
    fn process(&mut self, l: &mut [f32], r: &mut [f32]);
    /// Current gain reduction (dB, ≤ 0), like DynamicsCompressorNode.reduction.
    fn gr_db(&self) -> f64 { 0.0 }
    /// Fixed latency in samples.
    fn latency(&self) -> u32 { 0 }
    /// Host tempo (BPM) for tempo-synced devices.
    fn set_tempo(&mut self, _bpm: f64) {}
    /// Library impulse response upload (convolution devices): begin, write slices, end.
    fn ir_begin(&mut self, _frames: usize, _channels: usize) {}
    fn ir_write(&mut self, _ch: usize, _offset: usize, _data: &[f32]) {}
    fn ir_end(&mut self) {}
    /// Device-specific meters (Spectra: per-band dynamic gain offsets, dB).
    fn meter(&self, _i: usize) -> f64 { 0.0 }
    /// The convolution engine of a reverb (reverb, spaces, cosmos), for an external (GPU) tail.
    fn conv(&mut self) -> Option<&mut crate::conv::ConvEngine> { None }
}

/// Detector lookahead of the compressors. Chromium's DynamicsCompressorNode has a fixed 6 ms
/// pre-delay, so every Pressing mix was balanced with the gain already down when a transient
/// lands; without it the compat makeup lifts every kick and snare attack by the full makeup.
const COMP_LA_S: f64 = 0.006;
pub(crate) fn comp_la(sr: f64) -> usize { (COMP_LA_S * sr).round() as usize }

/// Parameter store with a dirty flag.
struct P<const N: usize> { v: [f64; N], dirty: bool }
impl<const N: usize> P<N> {
    fn new(defaults: [f64; N]) -> Self { Self { v: defaults, dirty: true } }
    fn set(&mut self, i: usize, x: f64) { if i < N && x.is_finite() && self.v[i] != x { self.v[i] = x; self.dirty = true; } }
    fn take(&mut self) -> bool { let d = self.dirty; self.dirty = false; d }
}

// ═══ eq — hp, f1, g1, f2, g2, q2, f3, g3, q3, f4, g4, lp ═══════════════════
pub struct Eq { sr: f64, p: P<12>, hp: [Svf; 2], b: [Svf; 4], lp: [Svf; 2], hp_on: bool, lp_on: bool }
impl Eq {
    pub fn new(sr: f64) -> Self {
        Self { sr, p: P::new([20.0, 120.0, 0.0, 500.0, 0.0, 1.0, 3000.0, 0.0, 1.0, 12000.0, 0.0, 20000.0]), hp: [Svf::default(); 2], b: [Svf::default(); 4], lp: [Svf::default(); 2], hp_on: true, lp_on: true }
    }
    fn update(&mut self) {
        let sr = self.sr; let v = self.p.v;
        // HP/LP: 12 dB/oct Butterworth — the shape the analytic curve draws.
        let hpf = clamp_hz(v[0], sr);
        self.hp_on = hpf > 17.0;
        self.hp[0].set(Mode::Hp, hpf, std::f64::consts::FRAC_1_SQRT_2, 0.0, sr);
        let lpf = clamp_hz(v[11], sr);
        self.lp_on = lpf < 21900.0 && lpf < sr * 0.48;
        self.lp[0].set(Mode::Lp, lpf, std::f64::consts::FRAC_1_SQRT_2, 0.0, sr);
        self.b[0].set(Mode::LowShelf, clamp_hz(v[1], sr), std::f64::consts::FRAC_1_SQRT_2, v[2].clamp(-24.0, 24.0), sr);
        self.b[1].set(Mode::Bell, clamp_hz(v[3], sr), v[5].max(0.1), v[4].clamp(-24.0, 24.0), sr);
        self.b[2].set(Mode::Bell, clamp_hz(v[6], sr), v[8].max(0.1), v[7].clamp(-24.0, 24.0), sr);
        self.b[3].set(Mode::HighShelf, clamp_hz(v[9], sr), std::f64::consts::FRAC_1_SQRT_2, v[10].clamp(-24.0, 24.0), sr);
    }
}
impl Device for Eq {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        if self.p.take() { self.update(); }
        for (ch, buf) in [l, r].into_iter().enumerate() {
            for s in buf.iter_mut() {
                let mut x = *s as f64;
                if self.hp_on { x = self.hp[0].tick(ch, x); }
                for b in self.b.iter_mut() { x = b.tick(ch, x); }
                if self.lp_on { x = self.lp[0].tick(ch, x); }
                *s = x as f32;
            }
        }
    }
}

// ═══ consoleeq — lowFreq, lowBoost, lowCut, lowMidFreq, lowMid, highMidFreq, highMid, highFreq, high, drive, output
pub struct ConsoleEq { sr: f64, p: P<11>, f: [Svf; 5], color: Sat, os: [Os4; 2], out: Smooth }
impl ConsoleEq {
    pub fn new(sr: f64) -> Self {
        Self { sr, p: P::new([90.0, 0.0, 0.0, 500.0, 0.0, 3000.0, 0.0, 12000.0, 0.0, 0.2, 0.0]), f: [Svf::default(); 5], color: Sat::new(SatType::Classic, 0.12, 0.08), os: [Os4::new(), Os4::new()], out: Smooth::new(1.0, 20.0, sr) }
    }
    fn update(&mut self) {
        let sr = self.sr; let v = self.p.v;
        let cl = |x: f64| x.clamp(-15.0, 15.0);
        self.f[0].set(Mode::LowShelf, clamp_hz(v[0], sr), std::f64::consts::FRAC_1_SQRT_2, cl(v[1]), sr);
        self.f[1].set(Mode::Bell, clamp_hz(v[0] * 2.6, sr), 1.2, -v[2].clamp(0.0, 15.0), sr);
        self.f[2].set(Mode::Bell, clamp_hz(v[3], sr), 0.8, cl(v[4]), sr);
        self.f[3].set(Mode::Bell, clamp_hz(v[5], sr), 0.7, cl(v[6]), sr);
        self.f[4].set(Mode::HighShelf, clamp_hz(v[7], sr), std::f64::consts::FRAC_1_SQRT_2, cl(v[8]), sr);
        // Transformer colour: same curve family as before (driveCurve(0.04 + drive·0.4, 0.08)).
        self.color = Sat::new(SatType::Classic, 0.04 + v[9].clamp(0.0, 1.0) * 0.4, 0.08);
        self.out.target = db_to_gain(v[10].clamp(-12.0, 12.0));
    }
}
impl Device for ConsoleEq {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn latency(&self) -> u32 { OS4_LATENCY as u32 }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        if self.p.take() { self.update(); }
        let color = self.color;
        for i in 0..l.len() {
            let g = self.out.next();
            for (ch, s) in [&mut l[i], &mut r[i]].into_iter().enumerate() {
                let mut x = *s as f64;
                for f in self.f.iter_mut() { x = f.tick(ch, x); }
                x = self.os[ch].run(x, |v| color.f(v));
                *s = (x * g) as f32;
            }
        }
    }
}

// ═══ comp — threshold, ratio, attack, release, knee, makeup, character ═══════
pub struct Comp { sr: f64, p: P<7>, core: CompCore, color: Option<Sat>, os: [Os4; 2], makeup: Smooth, la: Align }
impl Comp {
    pub fn new(sr: f64) -> Self {
        Self { sr, p: P::new([-18.0, 2.0, 10.0, 180.0, 12.0, 0.0, 0.0]), core: CompCore::new(), color: None, os: [Os4::new(), Os4::new()], makeup: Smooth::new(1.0, 20.0, sr), la: Align::new(comp_la(sr)) }
    }
    fn update(&mut self) {
        let v = self.p.v;
        let character = v[6].round() as i32;
        let mut attack = (v[2] / 1000.0).max(0.0);
        let mut release = (v[3] / 1000.0).max(0.001);
        let mut knee = v[4];
        self.core.opto = false;
        self.color = None;
        if character == 1 { attack *= 0.6; knee = knee.min(3.0); self.color = Some(Sat::new(SatType::Classic, 0.10, 0.12)); }
        else if character == 2 { release *= 1.6; knee = knee.max(18.0); self.core.opto = true; self.color = Some(Sat::new(SatType::Classic, 0.06, 0.0)); }
        self.core.set(v[0], v[1].max(1.0), knee, attack.max(0.0001), release, self.sr);
        self.makeup.target = db_to_gain(v[5] + self.core.compat_makeup_db());
    }
}
impl Device for Comp {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn gr_db(&self) -> f64 { self.core.gs }
    fn latency(&self) -> u32 { (comp_la(self.sr) + if self.color.is_some() { OS4_LATENCY } else { 0 }) as u32 }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        if self.p.take() { self.update(); }
        for i in 0..l.len() {
            let g = db_to_gain(self.core.tick(peak_db(l[i] as f64, r[i] as f64))) * self.makeup.next();
            let (xl, xr) = self.la.tick(l[i] as f64, r[i] as f64);
            let (mut yl, mut yr) = (xl * g, xr * g);
            if let Some(c) = self.color {
                yl = self.os[0].run(yl, |v| c.f(v));
                yr = self.os[1].run(yr, |v| c.f(v));
            }
            l[i] = yl as f32; r[i] = yr as f32;
        }
    }
}

// ═══ gate — threshold, range, attack, release ═════════════════════════════════
pub struct Gate { sr: f64, p: P<4>, ms: f64, det_coef: f64, g: f64, att: f64, rel: f64, upward: bool, fresh: bool }
impl Gate {
    pub fn new(sr: f64, upward: bool) -> Self {
        let d = if upward { [-40.0, 6.0, 10.0, 150.0] } else { [-50.0, 40.0, 1.0, 120.0] };
        Self { sr, p: P::new(d), ms: 0.0, det_coef: tc_coef(0.0027, sr), g: 1.0, att: 0.0, rel: 0.0, upward, fresh: true }
    }
}
impl Device for Gate {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn gr_db(&self) -> f64 { gain_to_db(self.g).min(0.0) }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        if self.p.take() {
            let v = self.p.v;
            let (amin, rmin) = if self.upward { (0.001, 0.02) } else { (0.0002, 0.01) };
            self.att = tc_coef((v[2] / 1000.0).max(amin), self.sr);
            self.rel = tc_coef((v[3] / 1000.0).max(rmin), self.sr);
        }
        let v = self.p.v;
        if self.fresh {
            // Start where silence would have left it (a downward gate shut), so a render that
            // starts cold (offline) and one that idled first (live) open on the same first note.
            self.fresh = false;
            if !self.upward { self.g = db_to_gain(-v[1].clamp(0.0, 80.0)); }
        }
        for i in 0..l.len() {
            let (xl, xr) = (l[i] as f64, r[i] as f64);
            self.ms = self.det_coef * self.ms + (1.0 - self.det_coef) * 0.5 * (xl * xl + xr * xr);
            let db = if self.ms > 1e-14 { 10.0 * self.ms.log10() } else { -140.0 };
            let target = if self.upward {
                let thr = v[0].clamp(-70.0, 0.0); let amt = v[1].clamp(0.0, 18.0);
                let boost = if db < thr && db > -70.0 { amt.min((thr - db) * (amt / 24.0)) } else { 0.0 };
                db_to_gain(boost)
            } else {
                let thr = v[0].clamp(-80.0, 0.0); let range = v[1].clamp(0.0, 80.0);
                if db >= thr { 1.0 } else { db_to_gain(-range * ((thr - db) / 18.0).min(1.0)) }
            };
            let c = if target > self.g { self.att } else { self.rel };
            // Gate opens on attack (gain rising); the upward expander rises when boosting.
            self.g = target + (self.g - target) * c;
            l[i] = (xl * self.g) as f32; r[i] = (xr * self.g) as f32;
        }
    }
}

// ═══ gluecomp — threshold, ratio, attack, release, makeup, mix ═══════════════
pub struct Glue { sr: f64, p: P<6>, core: CompCore, makeup: Smooth, wet: Smooth, dry: Smooth, la: Align }
impl Glue {
    pub fn new(sr: f64) -> Self {
        Self { sr, p: P::new([-20.0, 4.0, 10.0, 300.0, 0.0, 100.0]), core: CompCore::new(), makeup: Smooth::new(1.0, 20.0, sr), wet: Smooth::new(1.0, 20.0, sr), dry: Smooth::new(0.0, 20.0, sr), la: Align::new(comp_la(sr)) }
    }
}
impl Device for Glue {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn gr_db(&self) -> f64 { self.core.gs }
    fn latency(&self) -> u32 { comp_la(self.sr) as u32 }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        if self.p.take() {
            let v = self.p.v;
            self.core.opto = true; // SSL-style program-dependent release: slower after long reduction
            self.core.set(v[0].clamp(-60.0, 0.0), v[1].max(1.5), 6.0, (v[2] / 1000.0).max(0.0001), (v[3] / 1000.0).max(0.05), self.sr);
            self.makeup.target = db_to_gain(v[4] + self.core.compat_makeup_db());
            let mix = (v[5] / 100.0).clamp(0.0, 1.0);
            self.wet.target = mix; self.dry.target = 1.0 - mix;
        }
        for i in 0..l.len() {
            let g = db_to_gain(self.core.tick(peak_db(l[i] as f64, r[i] as f64))) * self.makeup.next();
            let (xl, xr) = self.la.tick(l[i] as f64, r[i] as f64);
            let (w, d) = (self.wet.next(), self.dry.next());
            l[i] = (xl * (d + w * g)) as f32; r[i] = (xr * (d + w * g)) as f32;
        }
    }
}

// ═══ multiband — crossLow, crossHigh, loThresh, midThresh, hiThresh, ratio, attack, release
pub struct Multiband { sr: f64, p: P<8>, lo_lp: Lr4, mid_hp: Lr4, mid_lp: Lr4, hi_hp: Lr4, lo_ap: Svf, c: [CompCore; 3], mk: [f64; 3], la: [Align; 3] }
impl Multiband {
    pub fn new(sr: f64) -> Self {
        Self { sr, p: P::new([200.0, 2500.0, -24.0, -22.0, -20.0, 3.0, 15.0, 200.0]), lo_lp: Lr4::default(), mid_hp: Lr4::default(), mid_lp: Lr4::default(), hi_hp: Lr4::default(), lo_ap: Svf::default(), c: [CompCore::new(); 3], mk: [1.0; 3], la: [Align::new(comp_la(sr)), Align::new(comp_la(sr)), Align::new(comp_la(sr))] }
    }
}
impl Device for Multiband {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn gr_db(&self) -> f64 { self.c.iter().map(|c| c.gs).fold(0.0, f64::min) }
    fn latency(&self) -> u32 { comp_la(self.sr) as u32 }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        if self.p.take() {
            let v = self.p.v; let sr = self.sr;
            let xl = v[0].clamp(40.0, 1000.0); let xh = v[1].clamp(1000.0, 14000.0).min(sr * 0.45);
            self.lo_lp.set(false, xl, sr); self.mid_hp.set(true, xl, sr);
            self.mid_lp.set(false, xh, sr); self.hi_hp.set(true, xh, sr);
            // The low band gets the high split's phase (LR4 LP+HP = this allpass) → bands sum flat.
            self.lo_ap.set(Mode::Allpass, xh, std::f64::consts::FRAC_1_SQRT_2, 0.0, sr);
            let (ratio, atk, rel) = (v[5].max(1.0), (v[6] / 1000.0).max(0.0001), (v[7] / 1000.0).max(0.02));
            for (k, thr) in [v[2], v[3], v[4]].into_iter().enumerate() {
                self.c[k].set(thr.clamp(-60.0, 0.0), ratio, 6.0, atk, rel, sr);
                self.mk[k] = db_to_gain(self.c[k].compat_makeup_db());
            }
        }
        for i in 0..l.len() {
            let x = [l[i] as f64, r[i] as f64];
            let mut bands = [[0.0f64; 2]; 3];
            for ch in 0..2 {
                bands[0][ch] = self.lo_ap.tick(ch, self.lo_lp.tick(ch, x[ch]));
                let up = self.mid_hp.tick(ch, x[ch]);
                bands[1][ch] = self.mid_lp.tick(ch, up);
                bands[2][ch] = self.hi_hp.tick(ch, up);
            }
            let mut y = [0.0f64; 2];
            for k in 0..3 {
                let g = db_to_gain(self.c[k].tick(peak_db(bands[k][0], bands[k][1]))) * self.mk[k];
                let (bl, br) = self.la[k].tick(bands[k][0], bands[k][1]);
                y[0] += bl * g; y[1] += br * g;
            }
            l[i] = y[0] as f32; r[i] = y[1] as f32;
        }
    }
}

// ═══ saturator — drive, warmth, mix, output, mode ═════════════════════════════
// mode (new, appended): 0 Classic, 1 Tube, 2 Tape, 3 Diode, 4 Fold.
pub struct Saturator { sr: f64, p: P<5>, sat: Sat, bypass_curve: bool, os: [Os4; 2], adaa: [Adaa; 2], dc: DcBlock, align: Align, pre: Smooth, dry: Smooth, wet: Smooth }
impl Saturator {
    pub fn new(sr: f64) -> Self {
        Self { sr, p: P::new([0.3, 0.15, 0.5, 0.0, 0.0]), sat: Sat::new(SatType::Classic, 0.3, 0.15), bypass_curve: false, os: [Os4::new(), Os4::new()], adaa: [Adaa::default(); 2], dc: DcBlock::new(5.0, sr), align: Align::new(OS4_LATENCY), pre: Smooth::new(1.0, 20.0, sr), dry: Smooth::new(0.7, 20.0, sr), wet: Smooth::new(0.7, 20.0, sr) }
    }
}
impl Device for Saturator {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn latency(&self) -> u32 { OS4_LATENCY as u32 }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        if self.p.take() {
            let v = self.p.v;
            let drive = v[0].clamp(0.0, 1.0); let asym = v[1].clamp(0.0, 0.4);
            let mode = SatType::from_index(v[4]);
            self.bypass_curve = mode == SatType::Classic && drive < 0.005;
            self.sat = Sat::new(mode, drive, asym);
            // Drive pushes level into the curve (24 dB at full); the output trims the gain back.
            // A wavefolder multiplies folds with level, so it gets a gentler push.
            self.pre.target = db_to_gain(drive * if mode == SatType::Fold { 9.0 } else { 24.0 });
            let (d, w) = equal_power(v[2]);
            self.dry.target = d;
            self.wet.target = w * db_to_gain(v[3] - drive * 9.0);
            let _ = self.sr;
        }
        let sat = self.sat; let byp = self.bypass_curve;
        for i in 0..l.len() {
            let (xl, xr) = (l[i] as f64, r[i] as f64);
            let pre = self.pre.next();
            let [a0, a1] = &mut self.adaa;
            let wl = self.os[0].run(xl * pre, |v| if byp { v } else { a0.tick(&sat, v) });
            let wr = self.os[1].run(xr * pre, |v| if byp { v } else { a1.tick(&sat, v) });
            let (wl, wr) = (self.dc.tick(0, wl), self.dc.tick(1, wr));
            let (dl, dr) = self.align.tick(xl, xr);
            let (d, w) = (self.dry.next(), self.wet.next());
            l[i] = (dl * d + wl * w) as f32; r[i] = (dr * d + wr * w) as f32;
        }
    }
}

// ═══ tape — drive, bias, bump, bumpFreq, wow, flutter, tone, hiss, output, mix ═
const TAPE_BASE_S: f64 = 0.0022;
pub struct Tape {
    sr: f64, p: P<10>, bump: Svf, roll: Svf, hiss_lp: Svf, sat: Sat,
    dl: [DelayLine; 2], wow: Lfo, flutter: Lfo, os: [Os4; 2], rng: Rng,
    align: Align, base: usize,
    wow_d: f64, flut_d: f64, hiss: f64, makeup: Smooth, dry: Smooth, wet: Smooth,
}
impl Tape {
    pub fn new(sr: f64) -> Self {
        let base = (TAPE_BASE_S * sr).round() as usize;
        let mut t = Self {
            sr, p: P::new([0.3, 0.1, 3.0, 90.0, 0.3, 0.2, 12000.0, 0.0, 0.0, 100.0]),
            bump: Svf::default(), roll: Svf::default(), hiss_lp: Svf::new(Mode::Lp, 13000.0f64.min(sr * 0.45), 0.7071, 0.0, sr), sat: Sat::new(SatType::Classic, 0.26, 0.03),
            dl: [DelayLine::new(base * 2 + 8), DelayLine::new(base * 2 + 8)], wow: Lfo::default(), flutter: Lfo { phase: 0.31 }, os: [Os4::new(), Os4::new()], rng: Rng(0x9e3779b9),
            align: Align::new(base + OS4_LATENCY), base,
            wow_d: 0.0, flut_d: 0.0, hiss: 0.0, makeup: Smooth::new(1.0, 20.0, sr), dry: Smooth::new(0.0, 20.0, sr), wet: Smooth::new(1.0, 20.0, sr),
        };
        t.wow.phase = 0.0;
        t
    }
}
impl Device for Tape {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn latency(&self) -> u32 { (self.base + OS4_LATENCY) as u32 }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let sr = self.sr;
        if self.p.take() {
            let v = self.p.v;
            let drive = v[0].clamp(0.0, 1.0); let bias = v[1].clamp(0.0, 1.0);
            self.sat = Sat::new(SatType::Classic, 0.08 + drive * 0.6, bias * 0.3);
            self.bump.set(Mode::LowShelf, clamp_hz(v[3], sr), std::f64::consts::FRAC_1_SQRT_2, v[2].clamp(0.0, 9.0), sr);
            self.wow_d = v[4].clamp(0.0, 1.0) * 0.0016 * sr;
            self.flut_d = v[5].clamp(0.0, 1.0) * 0.0004 * sr;
            self.roll.set(Mode::Lp, clamp_hz(v[6], sr), 0.75, 0.0, sr);
            self.hiss = v[7].clamp(0.0, 1.0) * 0.02;
            self.makeup.target = db_to_gain(v[8].clamp(-6.0, 12.0));
            let (d, w) = equal_power(v[9] / 100.0);
            self.dry.target = d; self.wet.target = w;
        }
        let sat = self.sat;
        let base = self.base as f64;
        for i in 0..l.len() {
            let x = [l[i] as f64, r[i] as f64];
            let m = self.wow.sine(0.7, sr) * self.wow_d + self.flutter.tri(8.5, sr) * self.flut_d;
            let d = (base + m).max(1.0);
            let mk = self.makeup.next();
            let hiss = if self.hiss > 0.0 { self.hiss_lp.tick(0, self.rng.next()) * self.hiss } else { 0.0 };
            let (dl, dr) = self.align.tick(x[0], x[1]);
            let (dg, wg) = (self.dry.next(), self.wet.next());
            let dry = [dl, dr];
            let mut out = [0.0; 2];
            for ch in 0..2 {
                let b = self.bump.tick(ch, x[ch]);
                self.dl[ch].push(b);
                let w = self.dl[ch].tap_frac(d);
                let s = self.os[ch].run(w, |v| sat.f(v));
                let y = self.roll.tick(ch, s) * mk;
                out[ch] = dry[ch] * dg + y * wg + hiss;
            }
            l[i] = out[0] as f32; r[i] = out[1] as f32;
        }
    }
}

// ═══ exciter — freq, amount, blend, tone, character ═══════════════════════════
pub struct Exciter { sr: f64, p: P<5>, hp: Svf, hp2: Svf, tone: Svf, sat: Sat, linear: bool, os: [Os4; 2], align: Align, blend: Smooth }
impl Exciter {
    pub fn new(sr: f64) -> Self {
        Self { sr, p: P::new([3500.0, 0.4, 0.3, 8000.0, 0.0]), hp: Svf::default(), hp2: Svf::default(), tone: Svf::default(), sat: Sat::new(SatType::Classic, 0.56, 0.45), linear: false, os: [Os4::new(), Os4::new()], align: Align::new(OS4_LATENCY), blend: Smooth::new(0.0, 20.0, sr) }
    }
}
impl Device for Exciter {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn latency(&self) -> u32 { OS4_LATENCY as u32 }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let sr = self.sr;
        if self.p.take() {
            let v = self.p.v;
            let f = clamp_hz(v[0], sr);
            self.hp.set(Mode::Hp, f, std::f64::consts::FRAC_1_SQRT_2, 0.0, sr);
            self.hp2.set(Mode::Hp, f, std::f64::consts::FRAC_1_SQRT_2, 0.0, sr);
            let amount = v[1].clamp(0.0, 1.0);
            self.linear = amount < 0.01;
            self.sat = Sat::new(SatType::Classic, 0.2 + amount * 0.9, 0.45);
            self.tone.set(Mode::HighShelf, clamp_hz(v[3], sr), std::f64::consts::FRAC_1_SQRT_2, v[4].clamp(-6.0, 9.0), sr);
            self.blend.target = v[2].clamp(0.0, 1.0) * 2.2;
        }
        let sat = self.sat; let lin = self.linear;
        for i in 0..l.len() {
            let x = [l[i] as f64, r[i] as f64];
            let (dl, dr) = self.align.tick(x[0], x[1]);
            let b = self.blend.next();
            let mut y = [0.0; 2];
            for ch in 0..2 {
                let h = self.hp.tick(ch, x[ch]);
                let s = self.os[ch].run(h, |v| if lin { v } else { sat.f(v) });
                y[ch] = self.tone.tick(ch, self.hp2.tick(ch, s)) * b;
            }
            l[i] = (dl + y[0]) as f32; r[i] = (dr + y[1]) as f32;
        }
    }
}

// ═══ imager — width, monoBelow ════════════════════════════════════════════════
pub struct Imager { sr: f64, p: P<2>, side_hp: Svf, width: Smooth }
impl Imager {
    pub fn new(sr: f64) -> Self { Self { sr, p: P::new([100.0, 0.0]), side_hp: Svf::default(), width: Smooth::new(1.0, 20.0, sr) } }
}
impl Device for Imager {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        if self.p.take() {
            let v = self.p.v;
            self.width.target = (v[0] / 100.0).clamp(0.0, 2.0);
            // Mono-maker: a 2nd-order HP on the side channel (Q 0.5 — no bump at the corner).
            let f = if v[1] > 20.0 { clamp_hz(v[1], self.sr) } else { 16.0 };
            self.side_hp.set(Mode::Hp, f, 0.5, 0.0, self.sr);
        }
        for i in 0..l.len() {
            let (xl, xr) = (l[i] as f64, r[i] as f64);
            let m = 0.5 * (xl + xr);
            let s = self.side_hp.tick(0, 0.5 * (xl - xr)) * self.width.next();
            l[i] = (m + s) as f32; r[i] = (m - s) as f32;
        }
    }
}

// ═══ limiter — gain, ceiling, release, character ═════════════════════════════
/// Lookahead true-peak limiter. Peaks are measured on the 4× upsampled signal (inter-sample overs
/// included), the gain is held/ramped ahead of them, and a last sample-domain guard pins the
/// ceiling. "Loud" first drives an oversampled soft clipper ("clip into the limiter").
pub struct Limiter {
    sr: f64, p: P<4>, la: LookaheadGain, dl: [DelayLine; 2],
    clip: CeilingClip, loud: bool, clip_os: [Os4; 2], det: [Os4; 2], prev_pk: f64,
    drive: Smooth, target: f64, ceil: f64, gr: f64,
}
const LIM_LA_S: f64 = 0.0015;
/// Delay of the true-peak detector's upsampling path (base samples, rounded up).
const TP_DELAY: usize = 20;
impl Limiter {
    pub fn new(sr: f64) -> Self {
        let la = ((LIM_LA_S * sr).round() as usize).max(1);
        Self {
            sr, p: P::new([0.0, -0.3, 80.0, 0.0]), la: LookaheadGain::new(la), dl: [DelayLine::new(la + TP_DELAY + 4), DelayLine::new(la + TP_DELAY + 4)],
            clip: CeilingClip::new(1.0, 0.86), loud: false, clip_os: [Os4::new(), Os4::new()], det: [Os4::new(), Os4::new()], prev_pk: 0.0,
            drive: Smooth::new(1.0, 20.0, sr), target: 0.94, ceil: 0.966, gr: 0.0,
        }
    }
}
impl Device for Limiter {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn gr_db(&self) -> f64 { self.gr }
    fn latency(&self) -> u32 { (OS4_LATENCY + self.la.lookahead() + TP_DELAY) as u32 }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        if self.p.take() {
            let v = self.p.v;
            self.ceil = db_to_gain(v[1].clamp(-12.0, 0.0));
            let character = v[3].round() as i32;
            let mut rel = (v[2] / 1000.0).max(0.01);
            if character == 1 { rel *= 1.8 } else if character == 2 { rel *= 0.4 }
            self.la.set_release(rel, rel * 4.0, self.sr);
            self.loud = character == 2;
            self.clip = CeilingClip::new(self.ceil * 1.12, 0.86);
            self.target = self.ceil * db_to_gain(-0.05);
            self.drive.target = db_to_gain(v[0].max(0.0));
        }
        let tap = self.la.lookahead() + TP_DELAY;
        let clip = self.clip; let loud = self.loud;
        let ceil = self.ceil as f32;
        let mut min_g: f64 = 1.0;
        for i in 0..l.len() {
            let d = self.drive.next();
            // Fixed-latency pre-stage (the Loud clipper; identity otherwise).
            let xl = self.clip_os[0].run(l[i] as f64 * d, |v| if loud { clip.f(v) } else { v });
            let xr = self.clip_os[1].run(r[i] as f64 * d, |v| if loud { clip.f(v) } else { v });
            // True peak of this sample period on the 4× grid (both channels).
            let mut pk = 0.0f64;
            self.det[0].run(xl, |v| { pk = pk.max(v.abs()); v });
            self.det[1].run(xr, |v| { pk = pk.max(v.abs()); v });
            let pk2 = pk.max(self.prev_pk); // cover the sample-boundary of the detector delay
            self.prev_pk = pk;
            let need = if pk2 > self.target { self.target / pk2 } else { 1.0 };
            let g = self.la.tick(need);
            min_g = min_g.min(g);
            self.dl[0].push(xl); self.dl[1].push(xr);
            let yl = (self.dl[0].tap(tap) * g) as f32; let yr = (self.dl[1].tap(tap) * g) as f32;
            l[i] = yl.clamp(-ceil, ceil); r[i] = yr.clamp(-ceil, ceil);
        }
        self.gr = gain_to_db(min_g);
    }
}

// ═══ transient — attack, sustain ═════════════════════════════════════════════
/// Envelope-differential transient designer (SPL-style): attack = fast vs slow-attack envelope,
/// sustain = slow vs fast-release envelope. Level-independent, so it works on any source level.
pub struct Transient { sr: f64, p: P<2>, ef: f64, es: f64, ef2: f64, es2: f64, c: [f64; 6], g: f64, gc: f64 }
impl Transient {
    pub fn new(sr: f64) -> Self {
        let c = [tc_coef(0.0005, sr), tc_coef(0.06, sr), tc_coef(0.025, sr), tc_coef(0.06, sr), tc_coef(0.03, sr), tc_coef(0.25, sr)];
        Self { sr, p: P::new([0.4, 0.0]), ef: 0.0, es: 0.0, ef2: 0.0, es2: 0.0, c, g: 1.0, gc: tc_coef(0.0008, sr) }
    }
}
#[inline(always)]
fn follow(e: f64, x: f64, att: f64, rel: f64) -> f64 { let c = if x > e { att } else { rel }; x + (e - x) * c }
impl Device for Transient {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn gr_db(&self) -> f64 { gain_to_db(self.g).min(0.0) }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let _ = self.sr;
        let attack = self.p.v[0].clamp(-1.0, 1.0);
        let sustain = self.p.v[1].clamp(-1.0, 1.0);
        let c = self.c;
        for i in 0..l.len() {
            let (xl, xr) = (l[i] as f64, r[i] as f64);
            let a = xl.abs().max(xr.abs());
            self.ef = follow(self.ef, a, c[0], c[1]);   // fast attack
            self.es = follow(self.es, a, c[2], c[3]);   // slow attack
            self.ef2 = follow(self.ef2, a, c[0], c[4]); // fast release
            self.es2 = follow(self.es2, a, c[0], c[5]); // slow release
            let att_db = (gain_to_db(self.ef + 1e-9) - gain_to_db(self.es + 1e-9)).clamp(0.0, 24.0);
            let sus_db = (gain_to_db(self.es2 + 1e-9) - gain_to_db(self.ef2 + 1e-9)).clamp(0.0, 24.0);
            let gdb = (attack * att_db * 0.75 + sustain * sus_db * 0.6).clamp(-18.0, 15.0);
            let target = db_to_gain(gdb);
            self.g = target + (self.g - target) * self.gc;
            l[i] = (xl * self.g) as f32; r[i] = (xr * self.g) as f32;
        }
    }
}

// ═══ trim — gain ══════════════════════════════════════════════════════════════
pub struct Trim { p: P<1>, g: Smooth }
impl Trim { pub fn new(sr: f64) -> Self { Self { p: P::new([0.0]), g: Smooth::new(1.0, 20.0, sr) } } }
impl Device for Trim {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        if self.p.take() { self.g.target = db_to_gain(self.p.v[0].clamp(-24.0, 24.0)); }
        for i in 0..l.len() { let g = self.g.next(); l[i] = (l[i] as f64 * g) as f32; r[i] = (r[i] as f64 * g) as f32; }
    }
}
