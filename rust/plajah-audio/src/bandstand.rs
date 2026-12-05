//! BANDSTAND — the jazz rhythm section and vibraphone, built as instruments, not borrowed from the
//! orchestra. One voice type, nine pieces (`BS_PIECE`):
//!
//!   0. **Bass drum** — two-headed: batter membrane modes (Bessel ratios compressed by the air load
//!      between the heads), the felt beater's thud and slap, and a pitch drop as the head relaxes.
//!      `BS_ERA` 0 is a 1920s 26–28" calfskin drum, muffled and boomy; 1 is a late-40s 18–20"
//!      bebop drum tuned up and left open so it sings under the ride.
//!   1. **Snare** — the head's modes plus the snare wires, driven by the head's own energy so the
//!      wires buzz as long as the head moves. Articulation by note: 59 brush sweep (held, a slow
//!      circular swish), 60 brush tap, 61 cross-stick, 62 stick, 63 press roll (a bouncing stick
//!      buzz for as long as the note is held).
//!   2. **Tom** — a single-headed tom (1920s "Chinese" tack tom at `BS_ERA` 0), pitch by note.
//!   3. **Hi-hat** — two cymbals pressed together: 78 foot "chick", 80 closed stick tip, 82 open
//!      (sizzles until released, then the pedal closes it).
//!   4. **Ride** — a thin 20" cymbal: dozens of inharmonic plate modes, the low ones ringing for
//!      seconds and the high ones short, so a steady ride builds its own wash; the stick's ping
//!      excites the middle and top. 70 edge, 72 bow, 74 bell. `BS_SNARES` adds rivets: a sizzle
//!      that rattles as long as the cymbal moves (the 1950s sound).
//!   5. **Crash** — 64 the 1920s choke cymbal (grabbed short), 66 crash, 68 a larger, darker crash.
//!   6. **Woodblock** — 72 high, 76 low; two stiff wooden modes and the stick's click.
//!   7. **Upright bass** — a plucked waveguide string (finger-shaped pluck at a fingerboard
//!      position, frequency-dependent loss for gut or steel strings, a pitch "bloom" as the
//!      string's tension relaxes) through the bass's body and air resonances, with the finger's
//!      thump on the fingerboard. `BS_STRIKE` is the 1920s slap: the string snapped back onto the
//!      fingerboard, a click on every note.
//!   8. **Vibraphone** — aluminium bars tuned 1 : 4 : 10 (the way vibes bars are cut), struck with
//!      yarn mallets, the tube resonators turned by the motor (`BS_SNARES` = speed, 0 = off), and the
//!      damper pedal (`BS_DAMP` > 0.5 = pedal up, a note stops when it's released).
//!
//! All buffers are allocated in `new()`; nothing allocates on the audio path.

use crate::osc::Rng;
use crate::params::*;
use std::f32::consts::PI;

const TAU: f32 = 2.0 * PI;
pub const NUM_PIECES: usize = 9;
const NMODES: usize = 36;
const STRING_MAX: usize = 4096;
/// The physical bass's output matched to the older waveguide's loudness (`upright_level_match`).
const BASS_LEVEL: f32 = 2.15;

#[inline]
fn p01(p: &Params, id: u32) -> f32 {
    p.get(BANDSTAND_BASE + id).clamp(0.0, 1.0)
}
#[inline]
fn pidx(p: &Params, id: u32, n: usize) -> usize {
    (p.get(BANDSTAND_BASE + id).round().max(0.0) as usize).min(n.saturating_sub(1))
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
    freq: f32,
}

impl Mode {
    fn init(&mut self, freq: f32, t60: f32, pan: f32, sr: f32) {
        self.set_freq(freq, sr);
        self.damp = (-6.907755 / (t60.max(0.005) * sr)).exp();
        self.pan_l = ((1.0 - pan) * 0.5).sqrt();
        self.pan_r = ((1.0 + pan) * 0.5).sqrt();
    }
    fn set_freq(&mut self, freq: f32, sr: f32) {
        let f = freq.clamp(20.0, sr * 0.45);
        self.freq = f;
        let w = TAU * f / sr;
        self.rc = w.cos();
        self.rs = w.sin();
    }
    fn clear(&mut self) {
        self.c = 0.0;
        self.s = 0.0;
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
    b0: f32,
    b2: f32,
    a1: f32,
    a2: f32,
    z1: f32,
    z2: f32,
}

impl Bp {
    fn new(f: f32, q: f32, sr: f32) -> Self {
        let w = TAU * f.clamp(20.0, sr * 0.45) / sr;
        let alpha = w.sin() / (2.0 * q.max(0.2));
        let a0 = 1.0 + alpha;
        Bp { b0: alpha / a0, b2: -alpha / a0, a1: -2.0 * w.cos() / a0, a2: (1.0 - alpha) / a0, z1: 0.0, z2: 0.0 }
    }
    fn retune(&mut self, f: f32, q: f32, sr: f32) {
        let (z1, z2) = (self.z1, self.z2);
        *self = Bp::new(f, q, sr);
        self.z1 = z1;
        self.z2 = z2;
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

/// Ideal circular membrane (Bessel zeros) — the head's modes before the air and the shell bend them.
const MEMBRANE: [f32; 12] = [1.000, 1.594, 2.136, 2.296, 2.653, 2.918, 3.156, 3.501, 3.600, 3.652, 4.060, 4.154];

/// A fixed scatter so every ride and crash has its own (repeatable) set of partials.
fn scatter(k: usize, salt: u32) -> f32 {
    let mut x = (k as u32).wrapping_mul(0x9E37_79B9) ^ salt;
    x ^= x >> 15;
    x = x.wrapping_mul(0x2C1B_3C6D);
    x ^= x >> 12;
    (x & 0xFFFF) as f32 / 65535.0
}

pub struct BandstandVoice {
    sr: f32,
    piece: usize,
    art: u32,
    vel: f32,
    released: bool,
    t: u32,

    modes: [Mode; NMODES],
    nmodes: usize,
    mode_gain: f32,
    /// Pitch drop of a struck head: frequency factor that relaxes to 1.
    glide: f32,
    glide_dec: f32,
    glide_modes: usize,
    base_freqs: [f32; 6],

    // noise parts: two band-passed noise colours with their own envelopes
    nz: [Bp; 2],
    nz_gain: [f32; 2],
    nz_env: f32,
    nz_atk: f32,
    nz_peak: f32,
    nz_dec: f32,
    nz_rel: f32,
    hp_z: f32,

    // snare wires / rivets: driven by the instrument's own motion
    wires: f32,
    wire_env: f32,
    wire_bp: Bp,

    // the stick, beater or finger's click
    click_env: f32,
    click_dec: f32,
    click_gain: f32,
    click_bp: Bp,

    // brush sweep and press roll (held articulations)
    sweep_phase: f32,
    sweep_env: f32,
    /// circles per second, colour scale, attack/release coefficients: drawn fresh for each stroke
    sweep_rate: f32,
    sweep_col: f32,
    sweep_atk: f32,
    sweep_rel: f32,
    /// the hand's pressure, wandering, and the bristles' uneven grain on the coated head
    sweep_wander: f32,
    sweep_wtarget: f32,
    sweep_grain: f32,
    buzz_phase: f32,
    buzz_rate: f32,
    buzz_amp: f32,

    // upright bass: the string
    line: Vec<f32>,
    len: f32,
    w: usize,
    lp: f32,
    loop_g: f32,
    loss: f32,
    bloom: f32,
    bloom_dec: f32,
    body: [Bp; 4],
    body_gain: [f32; 4],
    tone_lp: f32,
    tone_a: f32,
    rel_env: f32,
    rel_dec: f32,

    // vibraphone
    motor_phase: f32,
    motor_rate: f32,
    damper: bool,

    width: f32,
    level: f32,
    out_gain: f32,

    /// The upright bass as physics (src/upright.rs); `classic_bass` keeps the older waveguide.
    upright: Box<crate::upright::UprightBass>,
    pub(crate) classic_bass: bool,
}

impl BandstandVoice {
    pub fn new(sr: f32) -> Self {
        BandstandVoice {
            sr: sr.max(8000.0),
            piece: 0,
            art: 0,
            vel: 0.7,
            released: true,
            t: 0,
            modes: [Mode::default(); NMODES],
            nmodes: 0,
            mode_gain: 1.0,
            glide: 1.0,
            glide_dec: 0.999,
            glide_modes: 0,
            base_freqs: [0.0; 6],
            nz: [Bp::default(); 2],
            nz_gain: [0.0; 2],
            nz_env: 0.0,
            nz_atk: 1.0,
            nz_peak: 0.0,
            nz_dec: 0.99,
            nz_rel: 0.99,
            hp_z: 0.0,
            wires: 0.0,
            wire_env: 0.0,
            wire_bp: Bp::default(),
            click_env: 0.0,
            click_dec: 0.9,
            click_gain: 0.0,
            click_bp: Bp::default(),
            sweep_phase: 0.0,
            sweep_env: 0.0,
            sweep_rate: 0.85,
            sweep_col: 1.0,
            sweep_atk: 0.0,
            sweep_rel: 0.0,
            sweep_wander: 1.0,
            sweep_wtarget: 1.0,
            sweep_grain: 0.0,
            buzz_phase: 0.0,
            buzz_rate: 0.0,
            buzz_amp: 0.0,
            line: vec![0.0; STRING_MAX],
            len: 100.0,
            w: 0,
            lp: 0.0,
            loop_g: 0.4,
            loss: 0.999,
            bloom: 0.0,
            bloom_dec: 0.999,
            body: [Bp::default(); 4],
            body_gain: [0.0; 4],
            tone_lp: 0.0,
            tone_a: 0.5,
            rel_env: 1.0,
            rel_dec: 1.0,
            motor_phase: 0.0,
            motor_rate: 0.0,
            damper: false,
            width: 0.5,
            level: 0.0,
            out_gain: 1.0,
            upright: Box::new(crate::upright::UprightBass::new(sr.max(8000.0))),
            classic_bass: false,
        }
    }

    pub fn set_sample_rate(&mut self, sr: f32) {
        self.sr = sr.max(8000.0);
    }

    pub fn reset(&mut self) {
        for m in self.modes.iter_mut() {
            m.clear();
        }
        for b in self.nz.iter_mut() {
            b.reset();
        }
        for b in self.body.iter_mut() {
            b.reset();
        }
        self.wire_bp.reset();
        self.click_bp.reset();
        self.nz_env = 0.0;
        self.nz_peak = 0.0;
        self.wire_env = 0.0;
        self.click_env = 0.0;
        self.sweep_env = 0.0;
        self.buzz_amp = 0.0;
        self.hp_z = 0.0;
        self.lp = 0.0;
        self.tone_lp = 0.0;
        self.bloom = 0.0;
        self.rel_env = 1.0;
        self.rel_dec = 1.0;
        for x in self.line.iter_mut() {
            *x = 0.0;
        }
        self.level = 0.0;
        self.released = true;
        self.t = 0;
    }

    pub fn is_quiet(&self) -> bool {
        if !self.released && (self.art == 59 || self.art == 63) && self.piece == 1 {
            return false; // a held sweep or roll keeps the voice
        }
        self.t > (self.sr * 0.05) as u32 && self.level < 2.0e-5
    }

    pub fn trigger(&mut self, note: f32, velocity: f32, p: &Params, rng: &mut Rng) {
        self.reset();
        self.released = false;
        let sr = self.sr;
        self.piece = pidx(p, BS_PIECE, NUM_PIECES);
        self.art = note.round().max(0.0) as u32;
        let v = velocity.clamp(0.04, 1.0);
        self.vel = v;
        let era = p01(p, BS_ERA);
        let size = p01(p, BS_SIZE);
        let tune = p01(p, BS_TUNE);
        let decay = p01(p, BS_DECAY);
        let bright = p01(p, BS_BRIGHT);
        let strike = p01(p, BS_STRIKE);
        let snares = p01(p, BS_SNARES);
        let damp = p01(p, BS_DAMP);
        self.width = p01(p, BS_WIDTH);
        let body = p01(p, BS_BODY);
        self.classic_bass = p.get(BANDSTAND_BASE + BS_CLASSIC) > 0.5;
        self.nmodes = 0;
        self.glide = 1.0;
        self.glide_modes = 0;
        self.wires = 0.0;
        self.click_gain = 0.0;
        self.nz_gain = [0.0, 0.0];
        self.buzz_rate = 0.0;
        self.motor_rate = 0.0;
        self.mode_gain = 1.0;
        self.out_gain = 1.0;
        let hz = 440.0 * 2f32.powf((note - 69.0) / 12.0);

        match self.piece {
            // ── bass drum ───────────────────────────────────────────────────────────────────
            0 => {
                // 1920s: 28" calf, ~48 Hz, short and boomy; bebop: 18–20", ~78 Hz, open and singing
                let f0 = (48.0 + 34.0 * era) * (0.8 + 0.45 * tune) * (1.12 - 0.25 * size);
                let t60 = (0.28 + 0.5 * era) * (0.5 + decay) * (1.0 - 0.6 * damp);
                let air = [1.0, 1.47, 1.86, 2.18, 2.42, 2.74];
                for (k, r) in air.iter().enumerate() {
                    let pan = (scatter(k, 7) - 0.5) * 0.2;
                    self.modes[k].init(f0 * r, t60 / (1.0 + 0.9 * k as f32), pan, sr);
                    let a = v * [1.0, 0.42, 0.3, 0.2, 0.12, 0.08][k] * (1.0 - 0.4 * damp * (k > 0) as u32 as f32);
                    self.modes[k].s = a;
                    self.base_freqs[k] = f0 * r;
                }
                self.nmodes = 6;
                self.glide = 1.0 + 0.18 * v * (1.0 - 0.5 * era);
                self.glide_dec = (-1.0 / (0.03 * sr)).exp();
                self.glide_modes = 6;
                // felt beater: a soft knock and a little slap of the head
                self.click_bp = Bp::new(1400.0 + 1800.0 * bright, 0.9, sr);
                self.click_gain = 0.5 * v * (0.4 + 0.6 * strike);
                self.click_env = 1.0;
                self.click_dec = (-1.0 / (0.004 * sr)).exp();
                self.out_gain = 0.8;
            }
            // ── snare ───────────────────────────────────────────────────────────────────────
            1 => {
                let f0 = (175.0 + 70.0 * era) * (0.82 + 0.4 * tune) * (1.1 - 0.2 * size);
                let stick = self.art == 62 || self.art == 63 || self.art == 61;
                let brush = self.art == 59 || self.art == 60;
                let t60 = (0.16 + 0.14 * decay) * if era < 0.3 { 0.8 } else { 1.0 };
                let head = if brush { 0.22 } else if self.art == 61 { 0.35 } else { 1.0 };
                for k in 0..10 {
                    let r = MEMBRANE[k];
                    let pan = (scatter(k, 11) - 0.5) * 0.3;
                    self.modes[k].init(f0 * r, t60 / (1.0 + 0.35 * k as f32), pan, sr);
                    let edge = if k % 3 == 0 { 1.0 } else { 0.6 };
                    self.modes[k].s = v * head * edge / (1.0 + 0.25 * k as f32);
                }
                self.nmodes = 10;
                self.glide = 1.0 + 0.04 * v;
                self.glide_dec = (-1.0 / (0.012 * sr)).exp();
                self.glide_modes = 6;
                // the wires: calfskin heads and gut snares of the 20s are darker and looser
                self.wires = (0.25 + 0.75 * snares) * if brush { 1.1 } else { 1.0 };
                self.wire_bp = Bp::new(3200.0 + 2600.0 * bright + 900.0 * era, 0.7, sr);
                self.wire_env = v * if brush { 0.5 } else { 0.9 };
                if stick {
                    self.click_bp = Bp::new(if self.art == 61 { 1700.0 } else { 3000.0 + 2000.0 * bright }, if self.art == 61 { 3.0 } else { 0.8 }, sr);
                    self.click_gain = v * if self.art == 61 { 1.1 } else { 0.55 };
                    self.click_env = 1.0;
                    self.click_dec = (-1.0 / ((if self.art == 61 { 0.006 } else { 0.0025 }) * sr)).exp();
                    if self.art == 61 {
                        // cross-stick: the rim and the stick's wood ring, the head barely moves
                        self.modes[10].init(820.0 * (0.9 + 0.2 * tune), 0.06, 0.0, sr);
                        self.modes[10].s = v * 0.7;
                        self.modes[11].init(1290.0 * (0.9 + 0.2 * tune), 0.04, 0.1, sr);
                        self.modes[11].s = v * 0.45;
                        self.nmodes = 12;
                        self.wires *= 0.35;
                    }
                }
                if brush {
                    // a brush is a spray of wires: a bright noise pat with a soft attack
                    self.nz[0] = Bp::new(4200.0 + 2000.0 * bright, 0.6, sr);
                    self.nz[1] = Bp::new(1800.0, 0.9, sr);
                    self.nz_gain = [0.9 * v, 0.35 * v];
                    self.nz_atk = 1.0 - (-1.0 / (0.004 * sr)).exp();
                    self.nz_peak = 1.0;
                    self.nz_dec = (-1.0 / ((if self.art == 59 { 0.5 } else { 0.05 }) * sr)).exp();
                    self.nz_rel = (-1.0 / (0.12 * sr)).exp();
                    if self.art == 59 {
                        // A sweep is no pat: the brush settles onto the head and circles. Every
                        // stroke draws its own circle (start, speed, colour, how fast it lands and
                        // lifts), so no two sound alike, and the lift is slow enough to overlap
                        // the next stroke: the brush never leaves the head.
                        self.nz_peak = 0.0;
                        self.sweep_phase = rng.next_f32();
                        self.sweep_rate = 0.7 + 0.45 * rng.next_f32();
                        self.sweep_col = 0.8 + 0.4 * rng.next_f32();
                        self.sweep_atk = 1.0 - (-1.0 / ((0.07 + 0.12 * rng.next_f32()) * sr)).exp();
                        self.sweep_rel = 1.0 - (-1.0 / ((0.14 + 0.14 * rng.next_f32()) * sr)).exp();
                        self.sweep_wander = 0.85 + 0.3 * rng.next_f32();
                        self.sweep_wtarget = self.sweep_wander;
                        self.sweep_grain = 0.0;
                        // the head hardly rings under a sweep, and the wires only whisper
                        for m in self.modes.iter_mut().take(self.nmodes) {
                            m.s *= 0.12;
                        }
                        self.wire_env *= 0.3;
                    }
                }
                if self.art == 63 {
                    // press roll: the stick bouncing ~28 times a second for as long as it's held
                    self.buzz_rate = 26.0 + 6.0 * rng.next_f32();
                    self.buzz_amp = 0.55 * v;
                }
                // balanced against the brushes (measured peaks at velocity 0.8)
                self.out_gain = match self.art { 62 | 63 => 0.36, 61 => 0.6, _ => 0.9 };
            }
            // ── tom ─────────────────────────────────────────────────────────────────────────
            2 => {
                let f0 = hz.clamp(60.0, 400.0) * (0.85 + 0.3 * tune);
                let t60 = (0.25 + 0.5 * decay) * (0.6 + 0.4 * era);
                for k in 0..8 {
                    let pan = (scatter(k, 23) - 0.5) * 0.3;
                    self.modes[k].init(f0 * MEMBRANE[k], t60 / (1.0 + 0.6 * k as f32), pan, sr);
                    self.modes[k].s = v / (1.0 + 0.5 * k as f32);
                    if k < 6 {
                        self.base_freqs[k] = f0 * MEMBRANE[k];
                    }
                }
                self.nmodes = 8;
                self.glide = 1.0 + 0.08 * v;
                self.glide_dec = (-1.0 / (0.05 * sr)).exp();
                self.glide_modes = 6;
                self.click_bp = Bp::new(2600.0, 0.8, sr);
                self.click_gain = 0.35 * v;
                self.click_env = 1.0;
                self.click_dec = (-1.0 / (0.003 * sr)).exp();
                self.out_gain = 0.5;
            }
            // ── hi-hat ──────────────────────────────────────────────────────────────────────
            3 => {
                let open = self.art >= 82;
                let foot = self.art <= 78;
                let f0 = 1650.0 * (0.85 + 0.3 * tune) * (1.15 - 0.3 * size);
                let t60 = if open { 0.7 + 0.8 * decay } else if foot { 0.05 } else { 0.07 + 0.04 * decay };
                for k in 0..12 {
                    let r = 1.0 + k as f32 * (0.9 + 0.5 * scatter(k, 31));
                    let pan = (scatter(k, 37) - 0.5) * self.width;
                    self.modes[k].init(f0 * r, t60 / (1.0 + 0.12 * k as f32), pan, sr);
                    self.modes[k].s = v * (if foot { 0.25 } else { 0.5 }) / (1.0 + 0.15 * k as f32);
                }
                self.nmodes = 12;
                self.nz[0] = Bp::new(if foot { 1250.0 } else { 7500.0 + 2500.0 * bright }, if foot { 1.2 } else { 0.7 }, sr);
                self.nz[1] = Bp::new(if foot { 4200.0 } else { 11000.0 }, 0.9, sr);
                self.nz_gain = if foot { [0.7 * v, 0.35 * v] } else { [0.9 * v, 0.5 * v] };
                self.nz_atk = 1.0 - (-1.0 / ((if foot { 0.003 } else { 0.0006 }) * sr)).exp();
                self.nz_peak = 1.0;
                self.nz_dec = (-1.0 / (t60 * 0.6 * sr)).exp();
                self.nz_rel = (-1.0 / (0.04 * sr)).exp();
                if !foot {
                    self.click_bp = Bp::new(5200.0, 1.0, sr);
                    self.click_gain = 0.4 * v;
                    self.click_env = 1.0;
                    self.click_dec = (-1.0 / (0.0015 * sr)).exp();
                }
                self.out_gain = if self.art >= 82 { 0.38 } else { 0.6 };
            }
            // ── ride / crash ────────────────────────────────────────────────────────────────
            4 | 5 => {
                let ride = self.piece == 4;
                let bell = ride && self.art >= 74;
                let edge = ride && self.art <= 70;
                let choke = !ride && self.art <= 64;
                let big = !ride && self.art >= 68;
                let f0 = if bell { 760.0 } else if ride { 300.0 } else if big { 230.0 } else { 280.0 };
                let f0 = f0 * (0.85 + 0.3 * tune) * (1.2 - 0.4 * size);
                let base = if bell { 4.0 } else if ride { 5.5 + 4.0 * decay } else if choke { 0.3 } else { 2.2 + 2.5 * decay };
                let n = if bell { 14 } else { NMODES };
                let salt = if ride { 0x52 } else { 0x43 } + self.art;
                let peak = if bell { 2600.0 } else if ride && !edge { 3800.0 + 2200.0 * bright } else { 2200.0 + 1500.0 * bright };
                for k in 0..n {
                    // partials thicken as they climb (plates are dense up high)
                    let r = (1.0 + k as f32 * (0.55 + 0.35 * scatter(k, salt))).powf(1.28);
                    let f = f0 * r;
                    if f > sr * 0.44 {
                        break;
                    }
                    let t60 = base * (f0 / f).powf(0.42);
                    let pan = (scatter(k, salt ^ 0x55) - 0.5) * (0.4 + self.width);
                    self.modes[k].init(f, t60, pan, sr);
                    // the stick excites the mids and top; a crash hits everything
                    let x = f / peak;
                    let shape = if x < 1.0 { x.powf(if ride && !edge { 0.9 } else { 0.4 }) } else { x.powf(-0.7) };
                    let sign = if scatter(k, salt ^ 0x99) < 0.5 { -1.0 } else { 1.0 };
                    self.modes[k].s = sign * v * shape * (0.6 + 0.4 * scatter(k, salt ^ 0x77));
                    self.nmodes = k + 1;
                }
                self.mode_gain = if bell { 0.5 } else { 0.32 };
                // the wash: noise shaped like the cymbal's top end, decaying with it
                self.nz[0] = Bp::new(if ride { 5200.0 + 2000.0 * bright } else { 4200.0 + 2000.0 * bright }, 0.5, sr);
                self.nz[1] = Bp::new(9500.0, 0.6, sr);
                let wash = if bell { 0.05 } else if ride && !edge { 0.12 } else { 0.55 };
                self.nz_gain = [wash * v, wash * 0.6 * v];
                self.nz_atk = 1.0 - (-1.0 / ((if ride { 0.002 } else { 0.012 }) * sr)).exp();
                self.nz_peak = 1.0;
                self.nz_dec = (-1.0 / ((base * 0.25).max(0.05) * sr)).exp();
                self.nz_rel = if choke { (-1.0 / (0.03 * sr)).exp() } else { self.nz_dec };
                if ride {
                    // the stick's ping
                    self.click_bp = Bp::new(if bell { 3200.0 } else { 5600.0 }, 1.4, sr);
                    self.click_gain = v * if bell { 0.3 } else { 0.42 };
                    self.click_env = 1.0;
                    self.click_dec = (-1.0 / (0.002 * sr)).exp();
                    // rivets: a rattle for as long as the plate moves
                    self.wires = snares * 0.6;
                    self.wire_bp = Bp::new(6800.0, 0.8, sr);
                    self.wire_env = v * 0.6;
                }
                self.out_gain = if ride { 0.36 } else { 0.7 };
            }
            // ── woodblock ───────────────────────────────────────────────────────────────────
            6 => {
                let f0 = if self.art >= 76 { 620.0 } else { 920.0 } * (0.85 + 0.3 * tune);
                self.modes[0].init(f0, 0.07, -0.05, sr);
                self.modes[0].s = v;
                self.modes[1].init(f0 * 2.73, 0.035, 0.05, sr);
                self.modes[1].s = v * 0.4;
                self.modes[2].init(f0 * 5.1, 0.02, 0.0, sr);
                self.modes[2].s = v * 0.15;
                self.nmodes = 3;
                self.click_bp = Bp::new(3800.0, 1.0, sr);
                self.click_gain = 0.6 * v;
                self.click_env = 1.0;
                self.click_dec = (-1.0 / (0.0015 * sr)).exp();
                self.out_gain = 0.9;
            }
            // ── upright bass ────────────────────────────────────────────────────────────────
            7 if !self.classic_bass => {
                let midi = 69.0 + 12.0 * (hz.clamp(30.0, 600.0) / 440.0).log2();
                // BS_STRIKE up to 0.3 is the ordinary finger (its default); above that, the slap.
                let slap = ((strike - 0.3) / 0.7).max(0.0);
                let c = crate::upright::UprightControls { steel: era, bright, decay, slap, action: 0.5, body };
                self.upright.pluck(midi, v, c, self.art.wrapping_mul(2654435761) ^ (v * 1.0e4) as u32);
                self.out_gain = BASS_LEVEL;
            }
            7 => {
                let f0 = hz.clamp(30.0, 600.0);
                // the loop: delay = period − the loss filter's phase delay at f0
                let steel = era;
                self.loop_g = (0.42 - 0.22 * bright - 0.08 * steel + 0.002 * (f0 - 41.0).max(0.0) * 0.0).clamp(0.08, 0.7);
                let g = self.loop_g;
                let w = TAU * f0 / sr;
                let phase = ((g * w.sin()) / (1.0 - g * w.cos())).atan() / w; // one-pole lowpass phase delay (samples)
                self.len = (sr / f0 - phase - 1.0).clamp(4.0, (STRING_MAX - 4) as f32);
                // gut rings ~2 s on the low E and less up high; steel longer
                let t60 = (1.6 + 1.6 * steel) * (0.6 + 0.8 * decay) * (41.0 / f0).powf(0.3);
                let mag = ((1.0 - g) / (1.0 - 2.0 * g * w.cos() + g * g).sqrt()).max(0.5);
                self.loss = (10f32.powf(-3.0 / (t60 * f0)) / mag).min(0.99995);
                // the pluck: a finger-wide, rounded triangle at ~1/5 of the string
                let n = self.len as usize;
                let at = ((0.18 + 0.1 * strike) * n as f32) as usize;
                for i in 0..n {
                    let x = if i < at { i as f32 / at.max(1) as f32 } else { (n - i) as f32 / (n - at).max(1) as f32 };
                    self.line[i] = x * v;
                }
                let smooth = (3.0 + 6.0 * (1.0 - bright)) as usize;
                for _ in 0..smooth {
                    let mut prev = self.line[0];
                    for i in 1..n {
                        let cur = self.line[i];
                        self.line[i] = 0.5 * (cur + prev);
                        prev = cur;
                    }
                }
                let mean = self.line[..n].iter().sum::<f32>() / n as f32;
                for i in 0..n {
                    self.line[i] -= mean;
                    self.line[i] += 0.02 * v * rng.bipolar();
                }
                self.w = n % STRING_MAX; // the write head sits just past the pluck
                // tension bloom: the note starts a touch sharp and settles
                self.bloom = 0.006 * v * (1.0 - 0.5 * steel);
                self.bloom_dec = (-1.0 / (0.07 * sr)).exp();
                // the body: air cavity and the top's lowest wood modes
                let b = 0.85 + 0.3 * body;
                self.body = [Bp::new(58.0 * b, 6.0, sr), Bp::new(98.0 * b, 5.0, sr), Bp::new(148.0 * b, 4.0, sr), Bp::new(215.0 * b, 3.0, sr)];
                self.body_gain = [0.9, 0.7, 0.5, 0.35];
                self.tone_a = 1.0 - (-TAU * (1800.0 + 2600.0 * bright + 900.0 * steel) / sr).exp();
                // the finger's thump on the fingerboard; the slap's click
                self.click_bp = Bp::new(if strike > 0.3 { 2400.0 } else { 900.0 }, if strike > 0.3 { 1.2 } else { 0.8 }, sr);
                self.click_gain = v * (0.12 + 0.9 * strike);
                self.click_env = 1.0;
                self.click_dec = (-1.0 / ((0.004 + 0.004 * strike) * sr)).exp();
                self.rel_dec = (-1.0 / (0.12 * sr)).exp();
                self.out_gain = 1.6;
            }
            // ── vibraphone ──────────────────────────────────────────────────────────────────
            _ => {
                let f0 = hz.clamp(130.0, 2100.0);
                let ring = 3.5 + 5.0 * decay;
                let ratios = [1.0, 4.0, 10.0, 15.9];
                let hard = strike;
                let amps = [1.0, 0.28 + 0.4 * hard, 0.08 + 0.3 * hard, 0.03 + 0.15 * hard];
                for k in 0..4 {
                    let f = f0 * ratios[k];
                    if f > sr * 0.44 {
                        break;
                    }
                    let pan = (scatter(self.art as usize, 61) - 0.5) * self.width * 0.6;
                    self.modes[k].init(f, ring / (1.0 + 2.2 * k as f32 * k as f32) * (440.0 / f0).powf(0.25), pan, sr);
                    self.modes[k].s = v * amps[k];
                    self.nmodes = k + 1;
                }
                self.click_bp = Bp::new(2800.0 + 3000.0 * hard, 1.0, sr);
                self.click_gain = 0.06 * v * (0.3 + hard);
                self.click_env = 1.0;
                self.click_dec = (-1.0 / (0.0015 * sr)).exp();
                self.motor_rate = 7.0 * snares;
                self.motor_phase = scatter(self.art as usize, 3) * 0.0; // all discs share the motor's shaft
                self.damper = damp > 0.5;
                self.rel_dec = (-1.0 / (0.1 * sr)).exp();
                self.out_gain = 0.55;
            }
        }
        let _ = (era, size);
    }

    pub fn release(&mut self) {
        if self.released {
            return;
        }
        self.released = true;
        match self.piece {
            3 if self.art >= 82 => {
                // the pedal closes the open hat
                for m in self.modes.iter_mut().take(self.nmodes) {
                    m.damp = m.damp.min((-6.907755 / (0.06 * self.sr)).exp());
                }
                self.nz_dec = self.nz_rel;
            }
            5 if self.art <= 64 => {
                for m in self.modes.iter_mut().take(self.nmodes) {
                    m.damp = m.damp.min((-6.907755 / (0.08 * self.sr)).exp());
                }
                self.nz_dec = self.nz_rel;
            }
            1 => {
                self.nz_dec = self.nz_rel;
                self.buzz_rate = 0.0;
            }
            7 => {
                // the left hand lifts: the note mutes over ~0.15 s
                self.upright.release();
            }
            8 => {
                if self.damper {
                    for m in self.modes.iter_mut().take(self.nmodes) {
                        m.damp = m.damp.min((-6.907755 / (0.14 * self.sr)).exp());
                    }
                }
            }
            _ => {}
        }
    }

    pub fn render_sample(&mut self, rng: &mut Rng) -> (f32, f32) {
        self.t = self.t.wrapping_add(1);
        let sr = self.sr;

        // pitch glide of a struck head (re-tuned every 16 samples)
        if self.glide_modes > 0 && self.glide > 1.0005 {
            self.glide = 1.0 + (self.glide - 1.0) * self.glide_dec;
            if self.t % 16 == 0 {
                for k in 0..self.glide_modes.min(6) {
                    let f = self.base_freqs[k];
                    if f > 0.0 {
                        self.modes[k].set_freq(f * self.glide, sr);
                    }
                }
            }
        }

        // press roll: re-strike the head at the bounce rate
        if self.buzz_rate > 0.0 {
            self.buzz_phase += self.buzz_rate / sr;
            if self.buzz_phase >= 1.0 {
                self.buzz_phase -= 1.0;
                let a = self.buzz_amp * (0.7 + 0.3 * rng.next_f32());
                for k in 0..self.nmodes.min(6) {
                    self.modes[k].s += a * 0.35 / (1.0 + k as f32);
                }
                self.wire_env = (self.wire_env + a * 0.6).min(1.0);
                self.click_env = 0.5 * a;
            }
        }

        let mut l = 0.0f32;
        let mut r = 0.0f32;

        // modes
        let mut energy = 0.0f32;
        for k in 0..self.nmodes {
            let y = self.modes[k].tick();
            energy += y.abs();
            l += y * self.modes[k].pan_l;
            r += y * self.modes[k].pan_r;
        }
        l *= self.mode_gain;
        r *= self.mode_gain;

        // vibraphone motor: the resonator discs open and close the tubes on the fundamental
        if self.piece == 8 && self.motor_rate > 0.0 && self.nmodes > 0 {
            self.motor_phase += self.motor_rate / sr;
            if self.motor_phase >= 1.0 {
                self.motor_phase -= 1.0;
            }
            let am = 0.55 + 0.45 * (TAU * self.motor_phase).sin();
            let f = self.modes[0].c;
            l += f * self.modes[0].pan_l * (am - 1.0) * self.mode_gain;
            r += f * self.modes[0].pan_r * (am - 1.0) * self.mode_gain;
        }

        // noise parts (brush, hats, cymbal wash)
        if self.nz_gain[0] > 0.0 || self.nz_gain[1] > 0.0 {
            if self.nz_peak > 0.0 {
                self.nz_env += (self.nz_peak - self.nz_env) * self.nz_atk;
                if self.nz_env > 0.95 * self.nz_peak {
                    self.nz_peak = 0.0;
                }
            } else {
                self.nz_env *= self.nz_dec;
            }
            let mut n = rng.bipolar();
            // brush sweep: a slow circle, the colour moving with it
            if self.piece == 1 && self.art == 59 {
                let (target, k) = if self.released { (0.0, self.sweep_rel) } else { (1.0, self.sweep_atk) };
                self.sweep_env += (target - self.sweep_env) * k;
                self.sweep_phase += self.sweep_rate / sr;
                if self.sweep_phase >= 1.0 {
                    self.sweep_phase -= 1.0;
                }
                let s = (TAU * self.sweep_phase).sin();
                if self.t % 64 == 0 {
                    // the hand's pressure drifts: the circle is never drawn the same twice
                    if self.t % 2048 == 0 {
                        self.sweep_wtarget = 0.7 + 0.6 * rng.next_f32();
                    }
                    self.sweep_wander += (self.sweep_wtarget - self.sweep_wander) * 0.04;
                    let col = (3000.0 + 1500.0 * s) * self.sweep_col * (0.9 + 0.15 * self.sweep_wander);
                    self.nz[0].retune(col, 0.55, sr);
                }
                // bristle grain: the wires catch the coating unevenly (noise smoothed to ~10 Hz)
                self.sweep_grain += (rng.bipolar() - self.sweep_grain) * (60.0 / sr);
                // louder on the push, softer through the turn, never gone
                let stroke = 0.62 + 0.38 * (0.5 + 0.5 * s);
                let grain = (1.0 + 4.0 * self.sweep_grain).max(0.3);
                n *= self.sweep_env * stroke * self.sweep_wander * grain * 0.5;
                self.nz_env = self.nz_env.max(self.sweep_env * 0.6);
            }
            let a = self.nz[0].tick(n) * self.nz_gain[0] + self.nz[1].tick(n) * self.nz_gain[1];
            let a = a * self.nz_env;
            l += a;
            r += a;
        }

        // snare wires / ride rivets: driven by the motion of the head or plate
        if self.wires > 0.0 {
            self.wire_env = (self.wire_env * 0.9996).max((energy * 0.5).min(1.0) * self.wire_env.max(0.02));
            let drive = (energy * 0.35).min(1.0);
            let rattle = if self.piece == 4 { if rng.next_f32() < 0.02 { rng.bipolar() * 6.0 } else { 0.0 } } else { rng.bipolar() };
            let x = rattle * drive * self.wires;
            let hp = x - self.hp_z;
            self.hp_z += 0.2 * (x - self.hp_z);
            let w = self.wire_bp.tick(hp) * 1.6;
            l += w;
            r += w;
        }

        // the stick, beater, finger or mallet
        if self.click_env > 1.0e-4 && self.click_gain > 0.0 {
            let c = self.click_bp.tick(rng.bipolar()) * self.click_env * self.click_gain;
            self.click_env *= self.click_dec;
            l += c;
            r += c;
        }

        // the upright bass string
        if self.piece == 7 && !self.classic_bass {
            let out = self.upright.render();
            l += out;
            r += out;
        } else if self.piece == 7 {
            let n = STRING_MAX;
            self.bloom *= self.bloom_dec;
            let len = self.len * (1.0 - self.bloom);
            let rp = self.w as f32 + n as f32 - len;
            let i0 = rp.floor() as usize % n;
            let i1 = (i0 + 1) % n;
            let fr = rp - rp.floor();
            let y = self.line[i0] * (1.0 - fr) + self.line[i1] * fr;
            self.lp = (1.0 - self.loop_g) * y + self.loop_g * self.lp;
            let fb = self.lp * self.loss;
            self.line[self.w] = fb;
            self.w = (self.w + 1) % n;
            if self.released {
                self.rel_env *= self.rel_dec;
            }
            let s = y * self.rel_env;
            self.tone_lp += self.tone_a * (s - self.tone_lp);
            let mut out = self.tone_lp * 0.55;
            for k in 0..4 {
                out += self.body[k].tick(self.tone_lp) * self.body_gain[k];
            }
            l += out;
            r += out;
        }

        if self.piece == 8 && self.released && self.damper {
            self.rel_env *= self.rel_dec;
        }

        let g = self.out_gain * if self.piece == 8 && self.damper && self.released { self.rel_env.max(0.0) } else { 1.0 };
        l *= g;
        r *= g;
        let a = l.abs().max(r.abs());
        self.level = if a > self.level { a } else { self.level * 0.9995 + a * 0.0005 };
        (l, r)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn params(piece: f32) -> Params {
        let mut p = Params::new();
        p.set(BANDSTAND_BASE + BS_ENABLE, 1.0);
        p.set(BANDSTAND_BASE + BS_PIECE, piece);
        p
    }

    fn render(piece: f32, note: f32, secs: f32, release_at: f32) -> (f32, f32, f32) {
        let sr = 48000.0;
        let p = params(piece);
        let mut v = BandstandVoice::new(sr);
        let mut rng = Rng(12345);
        v.trigger(note, 0.8, &p, &mut rng);
        let n = (secs * sr) as usize;
        let mut peak = 0.0f32;
        let mut sum = 0.0f32;
        let mut tail = 0.0f32;
        for i in 0..n {
            if i == (release_at * sr) as usize {
                v.release();
            }
            let (l, r) = v.render_sample(&mut rng);
            assert!(l.is_finite() && r.is_finite());
            peak = peak.max(l.abs()).max(r.abs());
            sum += l * l;
            if i > n - 2400 {
                tail = tail.max(l.abs());
            }
        }
        (peak, (sum / n as f32).sqrt(), tail)
    }

    #[test]
    fn every_piece_sounds_and_stays_bounded() {
        for (piece, note) in [(0.0, 36.0), (1.0, 62.0), (1.0, 60.0), (1.0, 61.0), (1.0, 63.0), (1.0, 59.0), (2.0, 45.0), (3.0, 78.0), (3.0, 80.0), (3.0, 82.0), (4.0, 72.0), (4.0, 74.0), (5.0, 66.0), (5.0, 64.0), (6.0, 72.0), (7.0, 40.0), (7.0, 55.0), (8.0, 65.0)] {
            let (peak, rms, _) = render(piece, note, 1.0, 0.5);
            assert!(peak > 0.02, "piece {piece} note {note} too quiet: {peak}");
            assert!(peak < 1.5, "piece {piece} note {note} too loud: {peak}");
            assert!(rms > 1e-4, "piece {piece} note {note} rms {rms}");
        }
    }

    #[test]
    fn print_peaks() {
        for (piece, note) in [(0.0, 36.0), (1.0, 62.0), (1.0, 60.0), (1.0, 61.0), (1.0, 63.0), (1.0, 59.0), (2.0, 45.0), (2.0, 50.0), (3.0, 78.0), (3.0, 80.0), (3.0, 82.0), (4.0, 70.0), (4.0, 72.0), (4.0, 74.0), (5.0, 64.0), (5.0, 66.0), (5.0, 68.0), (6.0, 72.0), (6.0, 76.0), (7.0, 28.0), (7.0, 40.0), (7.0, 55.0), (8.0, 53.0), (8.0, 65.0), (8.0, 89.0)] {
            let (peak, rms, _) = render(piece, note, 1.0, 0.5);
            println!("PEAK piece {piece} note {note}: peak {peak:.3} rms {rms:.4}");
        }
    }

    #[test]
    fn the_bass_plays_in_tune() {
        // count zero crossings of the low-passed output over a steady second
        let sr = 48000.0;
        for note in [28.0f32, 40.0, 52.0] {
            let p = params(7.0);
            let mut v = BandstandVoice::new(sr);
            let mut rng = Rng(7);
            v.trigger(note, 0.8, &p, &mut rng);
            let mut prev = 0.0f32;
            let mut lp = 0.0f32;
            let mut crossings = 0;
            for i in 0..(sr as usize) {
                let (l, _) = v.render_sample(&mut rng);
                lp += 0.02 * (l - lp);
                if i > 4800 && i < 4800 + 24000 {
                    if prev <= 0.0 && lp > 0.0 {
                        crossings += 1;
                    }
                }
                prev = lp;
            }
            let hz = 440.0 * 2f32.powf((note - 69.0) / 12.0);
            let measured = crossings as f32 / 0.5;
            assert!((measured / hz - 1.0).abs() < 0.04, "note {note}: {measured} Hz vs {hz} Hz");
        }
    }

    #[test]
    fn the_open_hat_closes_and_the_damper_stops_the_vibes() {
        let (_, _, open_tail) = render(3.0, 82.0, 1.0, 0.2);
        assert!(open_tail < 0.002, "hat still ringing {open_tail}");
        let mut p = params(8.0);
        p.set(BANDSTAND_BASE + BS_DAMP, 1.0);
        let mut v = BandstandVoice::new(48000.0);
        let mut rng = Rng(3);
        v.trigger(65.0, 0.8, &p, &mut rng);
        for i in 0..48000 {
            if i == 9600 {
                v.release();
            }
            v.render_sample(&mut rng);
        }
        assert!(v.is_quiet(), "vibes still ringing with the pedal up");
    }
}
