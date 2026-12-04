//! CHORUS — Physically-Modeled Symphonic SATB Concert Choir (Sopranos, Altos, Tenors, Basses).
//!
//! Models a living multi-singer Philharmonic choir section:
//!   • Rosenberg-LF band-limited glottal vocal-fold source (soft airy open quotient on pp,
//!     resonant chest-voice harmonic bloom + 2.9 kHz Singer's Formant ring on ff!).
//!   • 5-formant parallel vocal tract filter bank (F1..F5) with continuous vowel morphing across
//!     Oo → Oh → Ah → Eh → Mm (bocca chiusa) and pitch-adaptive SATB vocal-tract length scaling.
//!   • 4 independent singers per voice with staggered breath onsets, organic choral intonation
//!     shimmer, independent developing vibrato & slow wander (`perform.rs`), aspiration breath
//!     air, true choral legato pitch glide (`slur()`), and live `CC1` (`mod_wheel`) dynamic swells.

use crate::osc::Rng;
use crate::params::*;
use crate::perform::{Vibrato, Wander};
use std::f32::consts::PI;

const TAU: f32 = 2.0 * PI;
const NSINGERS: usize = 3;

#[inline]
fn p01(p: &Params, id: u32) -> f32 {
    p.get(CHORUS_BASE + id).clamp(0.0, 1.0)
}
#[inline]
fn pidx(p: &Params, id: u32, n: usize) -> usize {
    (p.get(CHORUS_BASE + id).round().max(0.0) as usize).min(n.saturating_sub(1))
}

#[derive(Clone, Copy, Default)]
struct Bp {
    b0: f32, b2: f32, a1: f32, a2: f32,
    z1: f32, z2: f32,
}

impl Bp {
    fn set(&mut self, f: f32, bw: f32, sr: f32) {
        let f = f.clamp(90.0, sr * 0.42);
        let q = (f / bw.max(30.0)).clamp(1.2, 32.0);
        let w = TAU * f / sr;
        let alpha = w.sin() / (2.0 * q);
        let a0 = 1.0 + alpha;
        self.b0 = alpha / a0;
        self.b2 = -alpha / a0;
        self.a1 = -2.0 * w.cos() / a0;
        self.a2 = (1.0 - alpha) / a0;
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

/// 5 classical choral vowels (Oo, Oh, Ah, Eh, Mm): (freq Hz, bandwidth Hz, gain) × 5 formants.
/// Formant 4 (~2850–3100 Hz) carries the authentic classical Singer's Formant ring!
const VOWELS: [[(f32, f32, f32); 5]; 5] = [
    // 0: Oo (Debussy / Mahler pp ethereal glow)
    [(325.0, 62.0, 1.00), (740.0, 88.0, 0.42), (2280.0, 145.0, 0.14), (2920.0, 190.0, 0.14), (3950.0, 260.0, 0.06)],
    // 1: Oh (Mozart / Brahms noble sacred warmth)
    [(460.0, 72.0, 1.00), (840.0, 96.0, 0.56), (2420.0, 155.0, 0.18), (2980.0, 195.0, 0.18), (4050.0, 270.0, 0.08)],
    // 2: Ah (Beethoven 9th / Verdi Requiem open grandeur)
    [(710.0, 88.0, 1.00), (1120.0, 115.0, 0.72), (2480.0, 165.0, 0.24), (3040.0, 200.0, 0.24), (4150.0, 280.0, 0.10)],
    // 3: Eh (luminous liturgical Latin clarity)
    [(520.0, 78.0, 1.00), (1780.0, 130.0, 0.62), (2540.0, 170.0, 0.24), (3120.0, 210.0, 0.22), (4200.0, 290.0, 0.09)],
    // 4: Mm (velvety bocca chiusa humming)
    [(270.0, 68.0, 1.00), (960.0, 120.0, 0.22), (2180.0, 180.0, 0.08), (2820.0, 220.0, 0.06), (3700.0, 300.0, 0.03)],
];

struct Singer {
    ph: f32,
    f_cur: f32,
    f_tgt: f32,
    glide: f32,
    cents: f32,
    onset: u32,
    env: f32,
    atk_rate: f32,
    rel_rate: f32,
    tract_scale: f32,
    formants: [Bp; 5],
    fgains: [f32; 5],
    vib: Vibrato,
    wander_p: Wander,
    wander_a: Wander,
    ctl_cents: f32,
    ctl_cents_t: f32,
    ctl_amp: f32,
    breath_lp: f32,
    glottal_lp: f32,
    pan_l: f32,
    pan_r: f32,
    gain: f32,
}

impl Singer {
    fn new() -> Self {
        Singer {
            ph: 0.0,
            f_cur: 261.63,
            f_tgt: 261.63,
            glide: 0.004,
            cents: 0.0,
            onset: 0,
            env: 0.0,
            atk_rate: 0.0005,
            rel_rate: 0.0004,
            tract_scale: 1.0,
            formants: [Bp::default(); 5],
            fgains: [1.0, 0.6, 0.2, 0.2, 0.08],
            vib: Vibrato::default(),
            wander_p: Wander::new(3000.0),
            wander_a: Wander::new(3000.0),
            ctl_cents: 0.0,
            ctl_cents_t: 0.0,
            ctl_amp: 1.0,
            breath_lp: 0.0,
            glottal_lp: 0.0,
            pan_l: 0.707,
            pan_r: 0.707,
            gain: 0.5,
        }
    }
    fn clear(&mut self) {
        self.env = 0.0;
        self.ctl_cents = 0.0;
        self.ctl_cents_t = 0.0;
        self.ctl_amp = 1.0;
        self.breath_lp = 0.0;
        self.glottal_lp = 0.0;
        for f in self.formants.iter_mut() {
            f.reset();
        }
    }
}

pub struct ChorusVoice {
    sr: f32,
    singers: [Singer; NSINGERS],
    ns: usize,
    vel: f32,
    dyn_: f32,
    mod_dyn: bool,
    expr: f32,
    expr_init: bool,
    vowel: f32,
    breath: f32,
    vib_amt: f32,
    bright: f32,
    released: bool,
    t: u32,
    level: f32,
    out_lp_l: f32,
    out_lp_r: f32,
}

impl ChorusVoice {
    pub fn new(sr: f32) -> Self {
        ChorusVoice {
            sr: sr.max(8000.0),
            singers: [Singer::new(), Singer::new(), Singer::new()],
            ns: NSINGERS,
            vel: 0.72,
            dyn_: 0.6,
            mod_dyn: true,
            expr: 0.6,
            expr_init: false,
            vowel: 0.5,
            breath: 0.22,
            vib_amt: 0.42,
            bright: 0.55,
            released: true,
            t: 0,
            level: 0.0,
            out_lp_l: 0.0,
            out_lp_r: 0.0,
        }
    }

    pub fn set_sample_rate(&mut self, sr: f32) {
        self.sr = sr.max(8000.0);
    }

    pub fn reset(&mut self) {
        for s in self.singers.iter_mut() {
            s.clear();
        }
        self.out_lp_l = 0.0;
        self.out_lp_r = 0.0;
        self.level = 0.0;
        self.released = true;
        self.t = 0;
    }

    pub fn is_quiet(&self) -> bool {
        self.released && self.t > (self.sr * 0.06) as u32 && self.level < 1.8e-5
    }

    pub fn is_held(&self) -> Option<u32> {
        if !self.released && self.t > 0 { Some(self.t) } else { None }
    }

    fn voice_section_for(&self, p: &Params, note_hz: f32) -> (f32, f32) {
        // Returns (vocal-tract length scale, stage center pan) for SATB sections
        let sec = pidx(p, CH_SECTION, 5);
        let midi = 69.0 + 12.0 * (note_hz.max(40.0) / 440.0).log2();
        let effective = if sec == 0 {
            if midi >= 64.0 { 1 }      // Soprano
            else if midi >= 57.0 { 2 } // Alto
            else if midi >= 48.0 { 3 } // Tenor
            else { 4 }                 // Bass
        } else {
            sec
        };
        match effective {
            1 => (1.14, -0.32), // Soprano: shorter vocal tract, stage left
            2 => (1.06, -0.10), // Alto: warm mezzo tract, center-left
            3 => (0.95, 0.12),  // Tenor: noble baritenor tract, center-right
            _ => (0.86, 0.24),  // Bass: deep chest vocal tract, right-center loft
        }
    }

    fn update_formants(&mut self, vowel_pos: f32, dyn_now: f32) {
        let sr = self.sr;
        let v = vowel_pos.clamp(0.0, 1.0) * 4.0;
        let i0 = (v.floor() as usize).min(3);
        let i1 = i0 + 1;
        let fr = v - i0 as f32;
        let sf_boost = (0.55 + 0.95 * dyn_now * self.bright).clamp(0.4, 1.6);

        for s in 0..self.ns {
            let sg = &mut self.singers[s];
            let ts = sg.tract_scale;
            for m in 0..5 {
                let (f0, bw0, g0) = VOWELS[i0][m];
                let (f1, bw1, g1) = VOWELS[i1][m];
                // Singer's Formant (m==3) stays centered near 2.85–3.1 kHz across male/female sections!
                let sc = if m == 3 { 0.5 + 0.5 * ts } else { ts };
                let fm = (f0 + (f1 - f0) * fr) * sc;
                let bw = (bw0 + (bw1 - bw0) * fr) * (1.0 + 0.15 * (1.0 - dyn_now));
                let gm = (g0 + (g1 - g0) * fr) * if m == 3 { sf_boost } else { 1.0 };
                sg.formants[m].set(fm, bw, sr);
                sg.fgains[m] = gm;
            }
        }
    }

    pub fn trigger(&mut self, note_hz: f32, velocity: f32, p: &Params, rng: &mut Rng) {
        self.reset();
        self.released = false;
        self.t = 0;
        let sr = self.sr;
        self.vel = velocity.clamp(0.05, 1.0);
        self.mod_dyn = p01(p, CH_MOD_DYN) > 0.5;
        self.expr_init = false;
        self.dyn_ = self.vel;
        self.vowel = p01(p, CH_VOWEL);
        self.breath = p01(p, CH_BREATH);
        self.vib_amt = p01(p, CH_VIBRATO);
        self.bright = p01(p, CH_BRIGHT);
        let size = p01(p, CH_SIZE);
        let width = p01(p, CH_WIDTH);
        let atk_sec = 0.045 + 0.24 * p01(p, CH_ATTACK);
        let rel_sec = 0.12 + 0.48 * p01(p, CH_RELEASE);
        let (base_tract, center_pan) = self.voice_section_for(p, note_hz);

        self.ns = if size < 0.2 { 2 } else { NSINGERS };
        let detune_span = 4.5 + 9.5 * size;
        let inv_sqrt = 1.0 / (self.ns as f32).sqrt();

        for s in 0..self.ns {
            let sg = &mut self.singers[s];
            sg.clear();
            sg.ph = rng.next_f32();
            sg.cents = rng.bipolar() * detune_span;
            let fs = note_hz.clamp(55.0, 1400.0) * 2f32.powf(sg.cents / 1200.0);
            sg.f_cur = fs;
            sg.f_tgt = fs;
            sg.glide = 1.0 - (-1.0 / (sr * (0.025 + 0.045 * rng.next_f32()))).exp();
            sg.onset = if s == 0 { 0 } else { (rng.next_f32() * (0.012 + 0.038 * size) * sr) as u32 };
            sg.atk_rate = 1.0 / (atk_sec * (0.85 + 0.30 * rng.next_f32()) * sr);
            sg.rel_rate = 1.0 / (rel_sec * (0.85 + 0.30 * rng.next_f32()) * sr);
            sg.tract_scale = base_tract * (1.0 + rng.bipolar() * 0.045);
            sg.vib.start(5.1 + 1.1 * rng.next_f32(), 1.0, rng);
            sg.wander_p = Wander::new(sr / 16.0);
            sg.wander_a = Wander::new(sr / 16.0);
            sg.wander_p.reset(rng);
            sg.wander_a.reset(rng);
            let pan = (center_pan * width + rng.bipolar() * (0.22 + 0.25 * size) * width).clamp(-0.92, 0.92);
            sg.pan_l = ((1.0 - pan) * 0.5).sqrt();
            sg.pan_r = ((1.0 + pan) * 0.5).sqrt();
            sg.gain = inv_sqrt * (0.86 + 0.28 * rng.next_f32());
        }
        self.update_formants(self.vowel, self.dyn_);
    }

    /// True choral legato: singers glide smoothly onto the new vowel pitch on one unbroken breath!
    pub fn slur(&mut self, note_hz: f32, velocity: f32, p: &Params, rng: &mut Rng) {
        if self.released || self.t == 0 {
            self.trigger(note_hz, velocity, p, rng);
            return;
        }
        self.vel = velocity.clamp(0.05, 1.0);
        self.dyn_ = 0.5 * self.dyn_ + 0.5 * self.vel;
        self.vowel = p01(p, CH_VOWEL);
        let (base_tract, _) = self.voice_section_for(p, note_hz);
        for s in 0..self.ns {
            let sg = &mut self.singers[s];
            sg.f_tgt = note_hz.clamp(55.0, 1400.0) * 2f32.powf(sg.cents / 1200.0);
            sg.tract_scale = base_tract * (1.0 + rng.bipolar() * 0.045);
        }
        self.update_formants(self.vowel, self.dyn_);
    }

    pub fn release(&mut self) {
        self.released = true;
    }

    pub fn render_sample(&mut self, p: &Params, bend: f32, mod_wheel: f32, rng: &mut Rng) -> (f32, f32) {
        let sr = self.sr;
        let dt = 1.0 / sr;
        if !self.expr_init {
            self.expr = mod_wheel;
            self.expr_init = true;
        }
        self.expr += (mod_wheel - self.expr) * 0.002;
        let dyn_now = if self.mod_dyn {
            (0.20 + 0.80 * self.expr).clamp(0.15, 1.0)
        } else {
            self.dyn_
        };

        // Periodically track live vowel morph & dynamic formant bloom (every 64 samples ~ 1.3 ms)
        if self.t & 63 == 0 {
            let v_p = p01(p, CH_VOWEL);
            self.vowel += (v_p - self.vowel) * 0.15;
            self.update_formants(self.vowel, dyn_now);
        }

        let vib_c = 16.0 + 26.0 * self.vib_amt * (0.45 + 0.55 * dyn_now);
        // Glottal warmth filter: soft open quotient on pp (dark velvet), richer harmonics on ff!
        let glot_fc = 650.0 + 2400.0 * dyn_now * (0.45 + 0.55 * self.bright);
        let glot_a = (TAU * glot_fc / sr).min(0.75);
        let breath_k = (0.04 + 0.14 * self.breath) * (1.15 - 0.35 * dyn_now);

        let mut ol = 0.0f32;
        let mut or = 0.0f32;
        for s in 0..self.ns {
            let sg = &mut self.singers[s];
            if self.t < sg.onset {
                continue;
            }
            let pt = (self.t - sg.onset) as f32 * dt;
            if (self.t - sg.onset) % 16 == 0 {
                let wa = sg.wander_a.tick(rng);
                let wp = sg.wander_p.tick(rng);
                let (v, _) = sg.vib.cents(pt, 16.0 * dt, wp);
                sg.ctl_cents_t = v * vib_c + wp * 3.8;
                sg.ctl_amp = 1.0 + wa * 0.045;
            }
            sg.ctl_cents += (sg.ctl_cents_t - sg.ctl_cents) * 0.0625;
            sg.f_cur += (sg.f_tgt - sg.f_cur) * sg.glide;

            let target = if self.released { 0.0 } else { 1.0 };
            let rate = if self.released { sg.rel_rate } else { sg.atk_rate };
            sg.env += (target - sg.env).clamp(-rate, rate);
            if sg.env <= 1e-6 && self.released {
                continue;
            }

            let yc = sg.ctl_cents * (std::f32::consts::LN_2 / 1200.0);
            let f_inst = sg.f_cur * bend * (1.0 + yc + 0.5 * yc * yc);
            sg.ph += f_inst * dt;
            if sg.ph >= 1.0 {
                sg.ph -= 1.0;
            }

            // Smooth Rosenberg-LF glottal derivative pulse (rounded opening, crisp closure — zero digital buzz!)
            let oq = 0.68 - 0.18 * dyn_now; // open quotient shrinks at ff -> brighter singing overtones
            let raw_g = if sg.ph < oq {
                let x = sg.ph / oq;
                let pulse = (PI * x).sin();
                pulse * pulse * (1.0 - 0.35 * x) - 0.28
            } else {
                -0.28
            };
            sg.glottal_lp += (raw_g - sg.glottal_lp) * glot_a;

            // Band-limited natural vocal breath aspiration
            sg.breath_lp += (rng.bipolar() - sg.breath_lp) * 0.28;
            let src = sg.glottal_lp + sg.breath_lp * breath_k;

            // 5-Formant vocal tract acoustic resonator bank + subtle chest-voice fundamental warmth
            let mut y = sg.glottal_lp * 0.24;
            for m in 0..5 {
                y += sg.formants[m].tick(src) * sg.fgains[m];
            }
            let amp = sg.env * sg.ctl_amp * sg.gain * (0.28 + 0.92 * dyn_now.powf(1.15));
            let sig = y * amp;
            ol += sig * sg.pan_l;
            or += sig * sg.pan_r;
        }

        // Gentle velvet concert-hall vocal polish LP (~6.5 kHz)
        let lp_a = (TAU * (4600.0 + 3400.0 * dyn_now) / sr).min(0.75);
        self.out_lp_l += (ol - self.out_lp_l) * lp_a;
        self.out_lp_r += (or - self.out_lp_r) * lp_a;

        let l = (self.out_lp_l * 2.65).tanh();
        let r = (self.out_lp_r * 2.65).tanh();
        let a = l.abs().max(r.abs());
        self.level = if a > self.level { a } else { self.level * 0.9994 };
        self.t = self.t.wrapping_add(1);

        if !l.is_finite() || !r.is_finite() {
            self.reset();
            return (0.0, 0.0);
        }
        (l.clamp(-2.0, 2.0), r.clamp(-2.0, 2.0))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const SR: f32 = 48000.0;

    #[test]
    fn chorus_satb_vowels_legato_and_release_work_cleanly() {
        let mut p = Params::new();
        p.set(CHORUS_BASE + CH_ENABLE, 1.0);
        p.set(CHORUS_BASE + CH_SECTION, 0.0); // SATB Auto
        p.set(CHORUS_BASE + CH_VOWEL, 0.5);   // Ah
        p.set(CHORUS_BASE + CH_SIZE, 0.8);
        p.set(CHORUS_BASE + CH_BREATH, 0.25);
        p.set(CHORUS_BASE + CH_VIBRATO, 0.45);
        p.set(CHORUS_BASE + CH_BRIGHT, 0.60);
        p.set(CHORUS_BASE + CH_ATTACK, 0.25);
        p.set(CHORUS_BASE + CH_RELEASE, 0.25);
        p.set(CHORUS_BASE + CH_LEGATO, 1.0);
        p.set(CHORUS_BASE + CH_MOD_DYN, 1.0);
        p.set(CHORUS_BASE + CH_WIDTH, 0.8);

        let mut v = ChorusVoice::new(SR);
        let mut rng = Rng(0xC005);
        v.trigger(293.66, 0.78, &p, &mut rng); // D4
        let mut e = 0.0f32;
        for i in 0..(SR as usize) {
            if i == (SR * 0.45) as usize {
                v.slur(329.63, 0.82, &p, &mut rng); // E4 choral slur
            }
            let (l, r) = v.render_sample(&p, 1.0, 0.78, &mut rng);
            assert!(l.is_finite() && r.is_finite());
            e += l * l + r * r;
        }
        assert!(e > 1e-2, "chorus silent: {e}");
        v.release();
        for _ in 0..(SR as usize * 2) {
            let _ = v.render_sample(&p, 1.0, 0.5, &mut rng);
        }
        assert!(v.is_quiet(), "chorus should settle quietly after release");
    }
}
