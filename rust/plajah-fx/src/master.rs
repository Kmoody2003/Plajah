// The master-bus devices: the Melos mastering chain (fx/mastering.ts MasteringChain) and the
// Spectra EQ (fx/spectraEq.ts SpectraEQ). Neither is in the devices.ts catalog; the TS classes keep
// their public APIs and map their state onto these flat parameter lists (rustFx.ts).
//
// Fixed against the Web Audio versions:
//   • Mastering's drive ran a WaveShaper clamped to ±1 — every peak over 0 dBFS into the tape stage
//     hit a hard corner. The curve here is analytic and anti-aliased.
//   • Spectra's dynamic bands were driven from the panel's requestAnimationFrame, so they only moved
//     while the panel was open, at 60 Hz, and never in a bounce. Here they are sample-accurate and
//     print in renders.

use crate::batch4::{qdb, Ad, Clip, SHELF_Q};
use crate::devices::Device;
use crate::dsp::*;
use std::f64::consts::PI;

#[inline(always)]
fn hz(v: f64, lo: f64, hi: f64, sr: f64) -> f64 { v.clamp(lo, hi).min(sr * 0.497) }

// ═══ mastering ════════════════════════════════════════════════════════════════════
// on, hpHz, lpHz, tiltDb, headBumpHz, headBumpDb, drive, driveAsym, width, monoBelowHz,
// noiseType (0 none / 1 hiss / 2 crackle), noiseDb, wowPct
pub const MASTERING_PARAMS: usize = 13;

/// One channel of the medium's noise bed (makeNoiseBuffer, generated live instead of a 4 s loop).
#[derive(Clone, Copy)]
struct Bed { rng: Rng, y: f64, tick_amp: f64, tick_i: u32, tick_len: u32 }
impl Bed {
    fn new(seed: u32) -> Self { Self { rng: Rng(seed), y: 0.0, tick_amp: 0.0, tick_i: 0, tick_len: 0 } }
    #[inline(always)]
    fn next(&mut self, kind: u8, tick_p: f64) -> f64 {
        self.y += 0.22 * (self.rng.next() - self.y);
        let mut v = self.y * if kind == 1 { 1.0 } else { 0.25 };
        if kind == 2 {
            if self.tick_i >= self.tick_len && (self.rng.next() + 1.0) * 0.5 < tick_p {
                let a = (self.rng.next() + 1.0) * 0.5 * 0.9 + 0.1;
                self.tick_amp = if self.rng.next() < 0.0 { -a } else { a };
                self.tick_len = 30 + ((self.rng.next() + 1.0) * 0.5 * 110.0) as u32;
                self.tick_i = 0;
            }
            if self.tick_i < self.tick_len {
                let i = self.tick_i;
                v += self.tick_amp * (-(i as f64) / (self.tick_len as f64 / 5.0)).exp() * (1.0 - (2 * (i % 2)) as f64 * 0.3);
                self.tick_i += 1;
            }
        }
        v
    }
}

pub struct Mastering {
    sr: f64, v: [f64; MASTERING_PARAMS], dirty: bool,
    on: bool, wow_on: bool, wow_depth: f64, flutter_depth: f64, wow: Lfo, flutter: Lfo, dl: [DelayLine; 2],
    noise_kind: u8, noise: Smooth, bed: [Bed; 2], tick_p: f64,
    hp: Svf, lp: Svf, tilt_lo: Svf, tilt_hi: Svf, bump: Svf,
    drive: Option<Clip>, ad: [Ad; 2], os: [Os4; 2], thru: Align,
    dc: Svf, side_hp: Svf, width: Smooth, bypass: Align,
}
impl Mastering {
    pub fn new(sr: f64) -> Self {
        let n = (0.05 * sr) as usize + 8;
        Self {
            sr, v: [1.0, 20.0, 20000.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, -100.0, 0.0], dirty: true,
            on: true, wow_on: false, wow_depth: 0.0, flutter_depth: 0.0, wow: Lfo::default(), flutter: Lfo::default(), dl: [DelayLine::new(n), DelayLine::new(n)],
            noise_kind: 0, noise: Smooth::new(0.0, 20.0, sr), bed: [Bed::new(0x9E37_79B9), Bed::new(0x85EB_CA6B)], tick_p: 28.0 / sr,
            hp: Svf::default(), lp: Svf::default(), tilt_lo: Svf::default(), tilt_hi: Svf::default(), bump: Svf::default(),
            drive: None, ad: [Ad::default(); 2], os: [Os4::new(), Os4::new()], thru: Align::new(OS4_LATENCY),
            dc: Svf::new(Mode::Hp, 5.0, qdb(0.5), 0.0, sr), side_hp: Svf::default(), width: Smooth::new(1.0, 20.0, sr), bypass: Align::new(OS4_LATENCY),
        }
    }
    fn update(&mut self) {
        let (sr, v) = (self.sr, self.v);
        self.on = v[0] > 0.5;
        let wow = v[12].clamp(0.0, 1.5);
        self.wow_on = wow > 0.001;
        self.wow_depth = (wow / 100.0) / (2.0 * PI * 0.9);
        self.flutter_depth = (0.3 * (wow / 100.0)) / (2.0 * PI * 6.7);
        self.noise_kind = if v[11] > -95.0 { v[10].round().clamp(0.0, 2.0) as u8 } else { 0 };
        self.noise.target = if self.noise_kind > 0 { db_to_gain(v[11]) } else { 0.0 };
        self.hp.set(Mode::Hp, hz(v[1], 16.0, 20000.0, sr), qdb(0.71), 0.0, sr);
        self.lp.set(Mode::Lp, hz(v[2], 16.0, 20000.0, sr), qdb(0.71), 0.0, sr);
        self.tilt_lo.set(Mode::LowShelf, 250.0, SHELF_Q, -v[3] / 2.0, sr);
        self.tilt_hi.set(Mode::HighShelf, 8000.0f64.min(sr * 0.45), SHELF_Q, v[3] / 2.0, sr);
        let bump = if v[4] > 0.0 && v[5].abs() > 0.05 { v[5] } else { 0.0 };
        self.bump.set(Mode::Bell, hz(v[4].max(16.0), 16.0, 20000.0, sr), 1.1, bump, sr);
        self.drive = if v[6] < 0.005 { None } else { Some(Clip::tanh(1.0 + v[6].min(1.0) * 6.0, v[7] * 0.5)) };
        self.width.target = v[8].clamp(0.0, 2.0);
        self.side_hp.set(Mode::Hp, if v[9] > 0.0 { hz(v[9], 16.0, 20000.0, sr) } else { 16.0 }, qdb(0.5), 0.0, sr);
    }
}
impl Device for Mastering {
    fn set_param(&mut self, i: usize, x: f64) { if i < MASTERING_PARAMS && x.is_finite() && self.v[i] != x { self.v[i] = x; self.dirty = true; } }
    fn latency(&self) -> u32 { OS4_LATENCY as u32 }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        if self.dirty { self.dirty = false; self.update(); }
        let sr = self.sr;
        if !self.on {
            for i in 0..l.len() { let (a, b) = self.bypass.tick(l[i] as f64, r[i] as f64); l[i] = a as f32; r[i] = b as f32; }
            return;
        }
        for i in 0..l.len() {
            let mut x = [l[i] as f64, r[i] as f64];
            if self.wow_on {
                let d = (0.003 + self.wow_depth * self.wow.sine(0.9, sr) + self.flutter_depth * self.flutter.sine(6.7, sr)) * sr;
                for ch in 0..2 { self.dl[ch].push(x[ch]); x[ch] = self.dl[ch].tap_frac(d); }
            }
            let ng = self.noise.next();
            if self.noise_kind > 0 || ng > 1e-7 {
                let k = self.noise_kind.max(1);
                for ch in 0..2 { x[ch] += self.bed[ch].next(k, self.tick_p) * ng; }
            }
            let mut y = [0.0; 2];
            for ch in 0..2 {
                let s = self.bump.tick(ch, self.tilt_hi.tick(ch, self.tilt_lo.tick(ch, self.lp.tick(ch, self.hp.tick(ch, x[ch])))));
                y[ch] = s;
            }
            let (a, b) = match self.drive {
                Some(c) => {
                    let (ad0, ad1) = self.ad.split_at_mut(1);
                    let a = self.os[0].run(y[0] * 0.9, |u| ad0[0].tick(&c, u));
                    let b = self.os[1].run(y[1] * 0.9, |u| ad1[0].tick(&c, u));
                    (a, b)
                }
                None => self.thru.tick(y[0], y[1]),
            };
            let (a, b) = (self.dc.tick(0, a), self.dc.tick(1, b));
            let m = 0.5 * (a + b);
            let s = self.side_hp.tick(0, 0.5 * (a - b)) * self.width.next();
            l[i] = (m + s) as f32; r[i] = (m - s) as f32;
        }
    }
}

// ═══ spectra ══════════════════════════════════════════════════════════════════════
// on, solo (band slot, −1 = none), then per band slot (SPECTRA_BANDS of them):
//   on, type (0 bell, 1 lowshelf, 2 highshelf, 3 highpass, 4 lowpass, 5 notch), freq, gain, q,
//   dynOn, threshold (dB), range (dB)
pub const SPECTRA_BANDS: usize = 48;
pub const SPECTRA_STRIDE: usize = 8;
pub const SPECTRA_PARAMS: usize = 2 + SPECTRA_BANDS * SPECTRA_STRIDE;

#[derive(Clone, Copy)]
struct Band {
    on: bool, mode: Mode, freq: f64, gain: f64, q: f64, f: Svf,
    dyn_on: bool, thr: f64, range: f64, det: Svf, ms: f64, cur: f64, applied: f64,
}
impl Default for Band {
    fn default() -> Self { Self { on: false, mode: Mode::Bell, freq: 1000.0, gain: 0.0, q: 1.0, f: Svf::default(), dyn_on: false, thr: -24.0, range: -6.0, det: Svf::default(), ms: 0.0, cur: 0.0, applied: 0.0 } }
}

pub struct Spectra {
    sr: f64, v: Vec<f64>, dirty: bool, on: bool, solo: Option<Svf>,
    bands: Vec<Band>, order: Vec<usize>, any_dyn: bool,
    det_coef: f64, gain_coef: f64,
}
impl Spectra {
    pub fn new(sr: f64) -> Self {
        let mut v = vec![0.0; SPECTRA_PARAMS];
        v[0] = 1.0; v[1] = -1.0;
        for k in 0..SPECTRA_BANDS { let b = 2 + k * SPECTRA_STRIDE; v[b + 2] = 1000.0; v[b + 4] = 1.0; v[b + 6] = -24.0; v[b + 7] = -6.0; }
        Self {
            sr, v, dirty: true, on: true, solo: None, bands: vec![Band::default(); SPECTRA_BANDS], order: Vec::with_capacity(SPECTRA_BANDS), any_dyn: false,
            // The Web Audio detector was a 1024-sample RMS read at 60 Hz and smoothed 25 % per frame
            // plus a 20 ms glide: ~10 ms level window, ~60 ms gain motion.
            det_coef: tc_coef(0.010, sr), gain_coef: tc_coef(0.060, sr),
        }
    }
    fn mode_of(t: f64) -> Mode {
        match t.round() as i32 { 1 => Mode::LowShelf, 2 => Mode::HighShelf, 3 => Mode::Hp, 4 => Mode::Lp, 5 => Mode::Notch, _ => Mode::Bell }
    }
    /// Web Audio semantics: hp/lp Q is dB, shelves ignore Q, bell/notch Q is linear.
    fn design(sr: f64, mode: Mode, freq: f64, q: f64, gain: f64, f: &mut Svf) {
        let q = q.clamp(0.1, 18.0);
        let fq = match mode { Mode::Hp | Mode::Lp => qdb(q), Mode::LowShelf | Mode::HighShelf => SHELF_Q, _ => q };
        f.set(mode, hz(freq, 20.0, 20000.0, sr), fq, gain, sr);
    }
    fn update(&mut self) {
        let sr = self.sr;
        self.on = self.v[0] > 0.5;
        let solo = self.v[1].round();
        self.solo = None;
        if solo >= 0.0 && (solo as usize) < SPECTRA_BANDS {
            let b = 2 + solo as usize * SPECTRA_STRIDE;
            let q = if self.v[b + 4] > 0.0 { self.v[b + 4] } else { 1.0 };
            let mut f = Svf::default();
            f.set(Mode::Bp, hz(self.v[b + 2], 20.0, 20000.0, sr), (q * 4.0).clamp(2.0, 18.0), 0.0, sr);
            self.solo = Some(f);
        }
        self.order.clear();
        self.any_dyn = false;
        for k in 0..SPECTRA_BANDS {
            let b = 2 + k * SPECTRA_STRIDE;
            let p = &self.v[b..b + SPECTRA_STRIDE];
            let band = &mut self.bands[k];
            let was_on = band.on;
            band.on = p[0] > 0.5;
            if !band.on { continue; }
            if !was_on { band.f.reset(); band.ms = 0.0; band.cur = p[3]; }
            band.mode = Self::mode_of(p[1]);
            band.freq = p[2]; band.gain = p[3]; band.q = p[4];
            let dyn_on = p[5] > 0.5;
            if dyn_on && !band.dyn_on { band.cur = band.gain; band.ms = 0.0; band.det.reset(); }
            band.dyn_on = dyn_on;
            band.thr = p[6]; band.range = p[7];
            if dyn_on {
                band.det.set(Mode::Bp, hz(band.freq, 20.0, 20000.0, sr), band.q.max(1.0), 0.0, sr);
                self.any_dyn = true;
            } else { band.cur = band.gain; }
            band.applied = band.cur;
            Self::design(sr, band.mode, band.freq, band.q, band.cur, &mut band.f);
            self.order.push(k);
        }
    }
}
impl Device for Spectra {
    fn set_param(&mut self, i: usize, x: f64) { if i < SPECTRA_PARAMS && x.is_finite() && self.v[i] != x { self.v[i] = x; self.dirty = true; } }
    fn meter(&self, i: usize) -> f64 { self.bands.get(i).map(|b| if b.on && b.dyn_on { b.cur - b.gain } else { 0.0 }).unwrap_or(0.0) }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        if self.dirty { self.dirty = false; self.update(); }
        if !self.on { return; }
        if let Some(f) = self.solo.as_mut() {
            for i in 0..l.len() { l[i] = f.tick(0, l[i] as f64) as f32; r[i] = f.tick(1, r[i] as f64) as f32; }
            return;
        }
        let sr = self.sr;
        let n = l.len();
        // Dynamic bands: detectors read the input (pre-EQ), as the Web Audio taps did; gains move per
        // sample and the coefficients follow every 16 samples.
        let mut i0 = 0;
        while i0 < n {
            let i1 = (i0 + 16).min(n);
            if self.any_dyn {
                for &k in &self.order {
                    let b = &mut self.bands[k];
                    if !b.dyn_on { continue; }
                    for i in i0..i1 {
                        let m = 0.5 * (l[i] as f64 + r[i] as f64);
                        let d = b.det.tick(0, m);
                        b.ms = self.det_coef * b.ms + (1.0 - self.det_coef) * d * d;
                        let db = if b.ms > 1e-12 { 10.0 * b.ms.log10() } else { -120.0 };
                        let target = if db > b.thr { b.gain + b.range } else { b.gain };
                        b.cur = target + (b.cur - target) * self.gain_coef;
                    }
                    if (b.cur - b.applied).abs() > 0.01 {
                        b.applied = b.cur;
                        Self::design(sr, b.mode, b.freq, b.q, b.cur, &mut b.f);
                    }
                }
            }
            for &k in &self.order {
                let f = &mut self.bands[k].f;
                for i in i0..i1 { l[i] = f.tick(0, l[i] as f64) as f32; r[i] = f.tick(1, r[i] as f64) as f32; }
            }
            i0 = i1;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tone(d: &mut dyn Device, f: f64, amp: f64, sr: f64, n: usize) -> f64 {
        let mut e = 0.0; let mut cnt = 0;
        let mut t = 0usize;
        while t < n {
            let mut l: Vec<f32> = (0..128).map(|k| (amp * (2.0 * PI * f * (t + k) as f64 / sr).sin()) as f32).collect();
            let mut r = l.clone();
            d.process(&mut l, &mut r);
            if t >= n / 2 { for v in &l { e += (*v as f64).powi(2); cnt += 1; } }
            t += 128;
        }
        (e / cnt as f64).sqrt() / (amp / 2f64.sqrt())
    }

    #[test]
    fn mastering_flat_is_transparent_and_off_bypasses() {
        let sr = 48000.0;
        let mut m = Mastering::new(sr);
        let g = tone(&mut m, 1000.0, 0.3, sr, 24000);
        assert!(gain_to_db(g).abs() < 0.1, "flat mastering {} dB", gain_to_db(g));
        let mut m = Mastering::new(sr);
        m.set_param(0, 0.0); m.set_param(6, 1.0);
        let g = tone(&mut m, 1000.0, 0.3, sr, 24000);
        assert!(gain_to_db(g).abs() < 0.01);
    }

    #[test]
    fn mastering_era_settings_stay_finite() {
        let sr = 44100.0;
        let mut m = Mastering::new(sr);
        for (i, v) in [(1, 100.0), (2, 5000.0), (3, -2.0), (6, 0.55), (7, 0.3), (8, 0.0), (10, 2.0), (11, -28.0), (12, 0.5)] { m.set_param(i, v); }
        let g = tone(&mut m, 440.0, 0.9, sr, 44100);
        // The drive curve is normalised on its positive side only, so a hot negative half comes out
        // up to ~3.6× (the Web Audio curve does the same); the DC blocker recentres it.
        assert!(g.is_finite() && g > 0.3 && g < 4.5, "1928 pressing gain {g}");
    }

    #[test]
    fn spectra_bell_and_web_audio_q_semantics() {
        let sr = 48000.0;
        let mut s = Spectra::new(sr);
        // band 0: +6 dB bell at 1 kHz
        for (i, v) in [(2, 1.0), (3, 0.0), (4, 1000.0), (5, 6.0), (6, 1.0)] { s.set_param(i, v); }
        let g = tone(&mut s, 1000.0, 0.1, sr, 24000);
        assert!((gain_to_db(g) - 6.0).abs() < 0.1, "bell {}", gain_to_db(g));
        // band 0 as highpass at 1 kHz, Q 1 (dB): at the corner Web Audio gives +1 dB (Q 1.122).
        let mut s = Spectra::new(sr);
        for (i, v) in [(2, 1.0), (3, 3.0), (4, 1000.0), (6, 1.0)] { s.set_param(i, v); }
        let g = tone(&mut s, 1000.0, 0.1, sr, 24000);
        assert!((gain_to_db(g) - 1.0).abs() < 0.1, "hp corner {}", gain_to_db(g));
    }

    #[test]
    fn spectra_dynamic_band_cuts_loud_and_meters() {
        let sr = 48000.0;
        let mut s = Spectra::new(sr);
        for (i, v) in [(2, 1.0), (3, 0.0), (4, 1000.0), (5, 0.0), (6, 2.0), (7, 1.0), (8, -30.0), (9, -6.0)] { s.set_param(i, v); }
        let g = tone(&mut s, 1000.0, 0.5, sr, 48000);
        assert!((gain_to_db(g) + 6.0).abs() < 0.3, "dynamic cut {}", gain_to_db(g));
        assert!((s.meter(0) + 6.0).abs() < 0.3, "meter {}", s.meter(0));
        let mut s2 = Spectra::new(sr);
        for (i, v) in [(2, 1.0), (3, 0.0), (4, 1000.0), (5, 0.0), (6, 2.0), (7, 1.0), (8, -30.0), (9, -6.0)] { s2.set_param(i, v); }
        let g = tone(&mut s2, 1000.0, 0.005, sr, 48000);
        assert!(gain_to_db(g).abs() < 0.1, "quiet stays flat {}", gain_to_db(g));
    }
}
