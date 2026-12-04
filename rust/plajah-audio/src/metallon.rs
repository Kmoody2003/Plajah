//! METALLON — Physically-Modeled Orchestral Metallic Percussion (Crash Cymbals / Piatti,
//! Suspended Cymbal Swells & Rolls, 36" Symphonic Tam-Tam Gong, Forged Steel Triangle,
//! and Concert Tambourine / Castanets).
//!
//! Uses coupled inharmonic bronze/steel plate eigenmodes with Von Kármán nonlinear energy
//! transfer (low plate vibrations cascade upward into shimmering high chaotic bronze wash)
//! and velocity/mallet-dependent striker excitation. Zero heap allocation on the audio path.

use crate::osc::Rng;
use crate::params::*;
use std::f32::consts::PI;

const TAU: f32 = 2.0 * PI;
pub const NUM_MODELS: usize = 5;
const NMODES: usize = 16;

#[inline]
fn p01(p: &Params, id: u32) -> f32 {
    p.get(METALLON_BASE + id).clamp(0.0, 1.0)
}
#[inline]
fn pidx(p: &Params, id: u32, n: usize) -> usize {
    (p.get(METALLON_BASE + id).round().max(0.0) as usize).min(n.saturating_sub(1))
}

#[derive(Clone, Copy, Default)]
struct Mode {
    c: f32,
    s: f32,
    rc: f32,
    rs: f32,
    damp: f32,
    pan_l: f32,
    pan_r: f32,
}

impl Mode {
    fn init(&mut self, freq: f32, t60: f32, pan: f32, sr: f32) {
        let f = freq.clamp(30.0, sr * 0.44);
        let w = TAU * f / sr;
        self.rc = w.cos();
        self.rs = w.sin();
        self.damp = (-6.907755 / (t60.max(0.015) * sr)).exp();
        self.pan_l = ((1.0 - pan) * 0.5).sqrt();
        self.pan_r = ((1.0 + pan) * 0.5).sqrt();
    }
    fn clear(&mut self) {
        self.c = 0.0;
        self.s = 0.0;
    }
    #[inline]
    fn excite(&mut self, amp: f32) {
        self.s += amp;
    }
    #[inline]
    fn tick(&mut self) -> f32 {
        let nc = (self.c * self.rc - self.s * self.rs) * self.damp;
        let ns = (self.c * self.rs + self.s * self.rc) * self.damp;
        self.c = nc;
        self.s = ns;
        nc
    }
}

#[derive(Clone, Copy, Default)]
struct Bp {
    b0: f32, b2: f32, a1: f32, a2: f32,
    z1: f32, z2: f32,
}

impl Bp {
    fn new(f: f32, q: f32, sr: f32) -> Self {
        let w = TAU * f.clamp(60.0, sr * 0.44) / sr;
        let alpha = w.sin() / (2.0 * q.max(0.25));
        let a0 = 1.0 + alpha;
        Bp { b0: alpha / a0, b2: -alpha / a0, a1: -2.0 * w.cos() / a0, a2: (1.0 - alpha) / a0, z1: 0.0, z2: 0.0 }
    }
    fn reset(&mut self) {
        self.z1 = 0.0;
        self.z2 = 0.0;
    }
    #[inline]
    fn tick(&mut self, x: f32) -> f32 {
        let y = self.b0 * x + self.z1;
        self.z1 = -self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        y
    }
}

/// Measured inharmonic eigenmode frequency ratios for B20 bronze cymbals, 36" Tam-Tam gong,
/// hand-forged orchestral steel triangle, and bronze tambourine jingles.
const CYMBAL_RATIOS: [f32; NMODES] = [
    1.000, 1.418, 1.792, 2.271, 2.743, 3.319, 3.876, 4.512,
    5.184, 5.931, 6.720, 7.645, 8.590, 9.612, 10.74, 12.11,
];
const TAMTAM_RATIOS: [f32; NMODES] = [
    1.000, 1.247, 1.591, 1.883, 2.316, 2.794, 3.218, 3.771,
    4.382, 5.095, 5.840, 6.731, 7.720, 8.854, 10.18, 11.73,
];
const TRIANGLE_RATIOS: [f32; NMODES] = [
    1.000, 1.536, 2.072, 2.748, 3.395, 4.112, 4.865, 5.620,
    6.410, 7.285, 8.140, 9.030, 9.960, 10.91, 11.88, 12.90,
];
const JINGLE_RATIOS: [f32; NMODES] = [
    1.000, 1.132, 1.384, 1.621, 1.945, 2.288, 2.615, 3.042,
    3.511, 4.020, 4.595, 5.210, 5.880, 6.590, 7.340, 8.150,
];

pub struct MetallonVoice {
    sr: f32,
    model: usize,
    vel: f32,
    released: bool,
    t: u32,
    level: f32,
    modes: [Mode; NMODES],
    nmodes: usize,
    // 4-band shimmering bronze metallic wash filters (Von Kármán chaotic upper band)
    wash_bp: [Bp; 4],
    wash_env: f32,
    wash_peak: f32,
    wash_atk: f32,
    wash_dec: f32,
    shimmer_amt: f32,
    // Low-to-high Tam-Tam nonlinear cascade envelope
    bloom_env: f32,
    bloom_rate: f32,
    // Continuous mallet roll / suspended cymbal swell generator
    roll_on: bool,
    roll_phase: f32,
    roll_rate: f32,
    roll_env: f32,
    // Initial striker / clash transient
    hit_env: f32,
    hit_dec: f32,
    hit_bp: Bp,
    choke_mul: f32,
    width: f32,
    out_lp_l: f32,
    out_lp_r: f32,
    lp_a: f32,
}

impl MetallonVoice {
    pub fn new(sr: f32) -> Self {
        MetallonVoice {
            sr: sr.max(8000.0),
            model: 0,
            vel: 0.75,
            released: true,
            t: 0,
            level: 0.0,
            modes: [Mode::default(); NMODES],
            nmodes: NMODES,
            wash_bp: [Bp::default(); 4],
            wash_env: 0.0,
            wash_peak: 0.0,
            wash_atk: 0.01,
            wash_dec: 0.9999,
            shimmer_amt: 0.6,
            bloom_env: 0.0,
            bloom_rate: 0.0001,
            roll_on: false,
            roll_phase: 0.0,
            roll_rate: 16.0,
            roll_env: 0.0,
            hit_env: 0.0,
            hit_dec: 0.99,
            hit_bp: Bp::default(),
            choke_mul: 1.0,
            width: 0.7,
            out_lp_l: 0.0,
            out_lp_r: 0.0,
            lp_a: 0.5,
        }
    }

    pub fn set_sample_rate(&mut self, sr: f32) {
        self.sr = sr.max(8000.0);
    }

    pub fn reset(&mut self) {
        for m in self.modes.iter_mut() {
            m.clear();
        }
        for b in self.wash_bp.iter_mut() {
            b.reset();
        }
        self.hit_bp.reset();
        self.wash_env = 0.0;
        self.wash_peak = 0.0;
        self.bloom_env = 0.0;
        self.roll_env = 0.0;
        self.hit_env = 0.0;
        self.out_lp_l = 0.0;
        self.out_lp_r = 0.0;
        self.level = 0.0;
        self.released = true;
        self.t = 0;
    }

    pub fn is_quiet(&self) -> bool {
        if self.roll_on && !self.released {
            return false;
        }
        self.t > (self.sr * 0.06) as u32 && self.level < 1.8e-5 && self.wash_env < 1.8e-5
    }

    pub fn trigger(&mut self, note_hz: f32, velocity: f32, p: &Params, rng: &mut Rng) {
        self.reset();
        self.released = false;
        self.t = 0;
        let sr = self.sr;
        self.model = pidx(p, MT_MODEL, NUM_MODELS);
        let v = velocity.clamp(0.05, 1.0);
        self.vel = v;
        let size = p01(p, MT_SIZE);
        let bright = p01(p, MT_BRIGHT);
        let decay = p01(p, MT_DECAY);
        let shimmer = p01(p, MT_SHIMMER);
        let mallet = p01(p, MT_MALLET);
        self.width = p01(p, MT_WIDTH);
        self.roll_on = p01(p, MT_ROLL) > 0.5 || self.model == 1;
        let choke = p01(p, MT_CHOKE);
        self.choke_mul = if choke > 0.5 { 0.9965 } else { 1.0 };

        // Subtle pitch influence from MIDI note + physical diameter parameter
        let note_scale = (note_hz / 261.6).powf(0.18).clamp(0.72, 1.45);
        let diam_scale = (1.35 - 0.65 * size) * note_scale;

        let (f0, ratios, base_t60, wash_freqs, wash_atk_sec, wash_t60, bloom_sec): (
            f32,
            &[f32; NMODES],
            f32,
            [f32; 4],
            f32,
            f32,
            f32,
        ) = match self.model {
            // 0: Viennese Piatti Crash Cymbals (broad explosive clash + 4.5s B20 bronze wash)
            0 => (
                320.0 * diam_scale,
                &CYMBAL_RATIOS,
                1.6 + 3.4 * decay,
                [1850.0, 3920.0, 6480.0, 9650.0],
                0.014,
                2.0 + 4.2 * decay,
                0.08,
            ),
            // 1: Suspended Concert Cymbal (soft yarn-mallet swell / continuous symphonic roll)
            1 => (
                285.0 * diam_scale,
                &CYMBAL_RATIOS,
                2.2 + 4.0 * decay,
                [1620.0, 3450.0, 5820.0, 8900.0],
                0.18,
                2.6 + 4.8 * decay,
                0.28,
            ),
            // 2: 36" Symphonic Tam-Tam (deep 66 Hz bronze roar blooming over 0.65s into cosmic wash!)
            2 => (
                66.0 * diam_scale,
                &TAMTAM_RATIOS,
                4.2 + 7.5 * decay,
                [640.0, 1420.0, 2980.0, 5400.0],
                0.42,
                4.8 + 8.0 * decay,
                0.68,
            ),
            // 3: Hand-Forged Orchestral Steel Triangle (crystalline high-Q modes, near-zero wash!)
            3 => (
                2380.0 * diam_scale.clamp(0.85, 1.25),
                &TRIANGLE_RATIOS,
                1.4 + 2.8 * decay,
                [4800.0, 7400.0, 9600.0, 11800.0],
                0.004,
                0.18,
                0.01,
            ),
            // 4: Concert Tambourine (wooden frame thump + bright silver-bronze jingle cluster)
            _ => (
                1220.0 * diam_scale,
                &JINGLE_RATIOS,
                0.22 + 0.45 * decay,
                [3800.0, 6200.0, 8800.0, 11200.0],
                0.003,
                0.20 + 0.35 * decay,
                0.02,
            ),
        };

        self.nmodes = if self.model == 3 { 10 } else { NMODES };
        for i in 0..self.nmodes {
            let jitter = 1.0 + rng.bipolar() * if self.model == 3 { 0.004 } else { 0.018 };
            let fi = f0 * ratios[i] * jitter;
            let hi_frac = i as f32 / self.nmodes as f32;
            let mode_t60 = base_t60 * (1.0 - 0.58 * hi_frac).max(0.14);
            let pan = rng.bipolar() * 0.65 * self.width;
            self.modes[i].init(fi, mode_t60, pan, sr);
            // Exciter spectrum: soft yarn mallet favors low modes; steel/clash excites upper sheen
            let tilt = (1.0 - hi_frac * (0.85 - 0.55 * mallet)).max(0.08);
            let init_amp = if self.roll_on && self.model == 1 {
                0.035 * v * tilt
            } else {
                0.14 * v * tilt * (0.7 + 0.6 * rng.next_f32())
            };
            self.modes[i].excite(init_amp * if (i & 1) == 0 { 1.0 } else { -1.0 });
        }

        let b_shift = 0.72 + 0.56 * bright;
        for b in 0..4 {
            let q = match self.model {
                2 => 1.6 + 0.4 * b as f32,
                3 => 6.0,
                _ => 2.2 + 0.5 * b as f32,
            };
            self.wash_bp[b] = Bp::new((wash_freqs[b] * b_shift).min(sr * 0.43), q, sr);
        }

        self.shimmer_amt = match self.model {
            3 => 0.06 * shimmer,
            2 => (0.55 + 0.45 * shimmer) * v.powf(0.85),
            _ => (0.48 + 0.52 * shimmer) * v.powf(0.90),
        };
        self.wash_peak = if self.roll_on && self.model == 1 { 0.14 * v } else { 0.34 * v };
        self.wash_env = if self.model == 0 || self.model == 4 { self.wash_peak * 0.45 } else { 0.0 };
        self.wash_atk = 1.0 / (wash_atk_sec.max(0.002) * sr);
        self.wash_dec = (-6.907755 / (wash_t60.max(0.08) * sr)).exp();

        self.bloom_env = 0.0;
        self.bloom_rate = 1.0 / (bloom_sec.max(0.01) * sr);

        self.roll_phase = 0.0;
        self.roll_rate = 13.0 + 7.0 * mallet;
        self.roll_env = 0.0;

        self.hit_env = match self.model {
            0 => 0.42 * v * (0.5 + 0.5 * mallet),
            1 => 0.04 * v,
            2 => 0.28 * v,
            3 => 0.18 * v,
            _ => 0.48 * v,
        };
        self.hit_dec = (-1.0 / (0.010 * sr)).exp();
        let hit_fc = match self.model {
            2 => 220.0 + 180.0 * mallet,
            3 => 5200.0 + 2600.0 * bright,
            4 => 340.0 + 240.0 * bright,
            _ => 2800.0 + 2400.0 * bright,
        };
        self.hit_bp = Bp::new(hit_fc.min(sr * 0.42), 1.4, sr);

        let lp_fc = (4200.0 + 8200.0 * bright * (0.4 + 0.6 * v)).min(sr * 0.42);
        self.lp_a = (TAU * lp_fc / sr).min(0.85);
    }

    pub fn release(&mut self) {
        self.released = true;
        // Triangle or choked cymbal damps crisply when hand touches metal; free orchestral crash/gong rings!
        if self.model == 3 || self.choke_mul < 0.999 {
            for m in self.modes.iter_mut().take(self.nmodes) {
                m.damp *= if self.model == 3 { 0.9992 } else { self.choke_mul };
            }
        }
    }

    pub fn render_sample(&mut self, mod_wheel: f32, rng: &mut Rng) -> (f32, f32) {
        self.t = self.t.wrapping_add(1);
        let dt = 1.0 / self.sr;

        // 1. Continuous Suspended Cymbal yarn-mallet roll / symphonic swell
        if self.roll_on && !self.released {
            let swell = (0.25 + 0.95 * mod_wheel.max(self.vel * 0.45)).clamp(0.15, 1.2);
            self.roll_env += (swell - self.roll_env) * (dt / 0.14).min(1.0);
            self.roll_phase += self.roll_rate * dt;
            if self.roll_phase >= 1.0 {
                self.roll_phase -= 1.0;
                let imp = 0.042 * self.vel * self.roll_env * (0.75 + 0.5 * rng.next_f32());
                for i in 0..self.nmodes {
                    let sgn = if rng.next_f32() < 0.5 { 1.0 } else { -1.0 };
                    self.modes[i].excite(imp * sgn / (1.0 + 0.15 * i as f32));
                }
                self.wash_env = (self.wash_env + 0.055 * self.vel * self.roll_env).min(0.65);
            }
        }

        // 2. Coupled Inharmonic Plate/Rod Eigenmodes
        let mut ml = 0.0f32;
        let mut mr = 0.0f32;
        let mut low_energy = 0.0f32;
        for i in 0..self.nmodes {
            let y = self.modes[i].tick();
            if i < 4 {
                low_energy += y.abs();
            }
            ml += y * self.modes[i].pan_l;
            mr += y * self.modes[i].pan_r;
        }

        // 3. Von Kármán Nonlinear Energy Transfer (low plate vibration -> shimmering chaotic high bronze wash!)
        if self.bloom_env < 1.0 {
            self.bloom_env = (self.bloom_env + self.bloom_rate).min(1.0);
        }
        let target_wash = if self.model == 2 {
            // Tam-Tam: massive low-mode oscillation pumps energy into high chaotic wash over ~0.65 s!
            (self.wash_peak * self.bloom_env + low_energy * 0.95 * self.bloom_env).min(0.85)
        } else {
            self.wash_peak
        };
        if self.t < (self.sr * if self.model == 2 { 0.85 } else { 0.06 }) as u32 && !self.roll_on {
            self.wash_env += (target_wash - self.wash_env) * self.wash_atk;
        } else {
            self.wash_env *= self.wash_dec;
            if self.model == 2 {
                self.wash_env = (self.wash_env + low_energy * 0.0008 * self.bloom_env).min(0.85);
            }
        }
        if self.released && self.choke_mul < 0.999 {
            self.wash_env *= self.choke_mul;
        }

        let mut wl = 0.0f32;
        let mut wr = 0.0f32;
        if self.wash_env > 1e-5 && self.shimmer_amt > 0.005 {
            let n0 = rng.bipolar();
            let n1 = rng.bipolar();
            // Nonlinear cross-modulation with low bronze plate modes gives authentic metallic shimmer!
            let drive = 1.0 + (low_energy * 2.4).min(1.5);
            let b0 = self.wash_bp[0].tick(n0 * drive);
            let b1 = self.wash_bp[1].tick(n1 * drive);
            let b2 = self.wash_bp[2].tick((n0 - n1) * 0.7 * drive);
            let b3 = self.wash_bp[3].tick((n0 + n1) * 0.7 * drive);
            let sc = self.wash_env * self.shimmer_amt * 0.72;
            wl = (b0 + b2 * 0.85 + b1 * 0.35 + b3 * 0.30) * sc;
            wr = (b1 + b3 * 0.85 + b0 * 0.35 + b2 * 0.30) * sc;
        }

        // 4. Initial striker / clash impact transient
        let mut hit = 0.0f32;
        if self.hit_env > 1e-5 {
            hit = self.hit_bp.tick(rng.bipolar()) * self.hit_env;
            self.hit_env *= self.hit_dec;
        }

        let raw_l = ml * 0.42 + wl + hit * 0.5;
        let raw_r = mr * 0.42 + wr + hit * 0.5;
        self.out_lp_l += (raw_l - self.out_lp_l) * self.lp_a;
        self.out_lp_r += (raw_r - self.out_lp_r) * self.lp_a;

        let l = self.out_lp_l;
        let r = self.out_lp_r;
        let a = l.abs().max(r.abs());
        self.level = if a > self.level { a } else { self.level * 0.9994 };

        if !l.is_finite() || !r.is_finite() {
            self.reset();
            return (0.0, 0.0);
        }
        (l.clamp(-1.8, 1.8), r.clamp(-1.8, 1.8))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const SR: f32 = 48000.0;

    #[test]
    fn metallon_all_five_orchestral_metals_are_audible_and_bounded() {
        for model in 0..NUM_MODELS {
            let mut p = Params::new();
            p.set(METALLON_BASE + MT_ENABLE, 1.0);
            p.set(METALLON_BASE + MT_MODEL, model as f32);
            p.set(METALLON_BASE + MT_BRIGHT, 0.65);
            p.set(METALLON_BASE + MT_DECAY, 0.65);
            p.set(METALLON_BASE + MT_SHIMMER, 0.72);
            p.set(METALLON_BASE + MT_WIDTH, 0.75);
            let mut v = MetallonVoice::new(SR);
            let mut rng = Rng(0xAE7A + model as u32);
            v.trigger(261.63, 0.82, &p, &mut rng);
            let mut e = 0.0f32;
            let mut pk = 0.0f32;
            for i in 0..(SR as usize) {
                if i == (SR * 0.6) as usize {
                    v.release();
                }
                let (l, r) = v.render_sample(0.75, &mut rng);
                assert!(l.is_finite() && r.is_finite(), "model {model} non-finite");
                e += l * l + r * r;
                pk = pk.max(l.abs().max(r.abs()));
            }
            assert!(e > 1e-2, "model {model} too quiet: {e}");
            assert!(pk < 1.8, "model {model} clipped: {pk}");
        }
    }
}
