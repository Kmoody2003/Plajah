//! FULGUR — the electric guitar, as physics, into amplifiers compiled from schematics.
//!
//! **The guitar** (`FulgurVoice`, one per note):
//! - **String.** Modal synthesis of a stiff steel string, f_n = n·f0·√(1 + B·n²), two polarizations
//!   (across the fretboard and toward it) a hair apart in pitch, each mode decaying at its own rate:
//!   air and internal friction (σ rising with f², faster on flatwound or old strings) and the
//!   instrument itself draining energy where its body or neck resonates (a hollow archtop drinks
//!   from the string at its plate modes; a solid body hardly at all, bar a neck dead spot).
//! - **Pick.** The plectrum pulls the string at a point from the bridge and slips off: mode
//!   amplitudes sin(nπx)/n², rolled off above a corner set by the pick's hardness and the attack;
//!   a thumb or fingers are broader and softer. A tick of slip noise rides on the attack.
//!   Palm muting, fret-hand dead notes and pinch harmonics are what they are on the instrument:
//!   extra damping from the palm at the bridge, a fret-hand touch that kills the pitch, a thumb at
//!   a node that leaves only the harmonics with a node there.
//! - **Tension modulation.** A hard pick stretches the string: every mode starts sharp and settles.
//! - **Frets.** Where the string would pass through the frets above the fretted note, they push
//!   back — fret buzz on low action and hard playing.
//! - **Pickups.** A magnetic pickup senses the string's velocity under it: each mode weighted by
//!   its shape at the pickup (the comb that makes a bridge pickup thin and a neck pickup round),
//!   blurred over the pole piece's width (wide for the fat single coil), two coils summed for a
//!   humbucker, two pickups in parallel for the in-between positions. The field is not linear in
//!   the string's distance: a little even-order grit. The coil's inductance and the cable's
//!   capacitance resonate (a single coil peaks near 5 kHz, a humbucker near 3 kHz); the tone pot
//!   moves the peak down and damps it, the volume pot's series resistance rolls off treble.
//!
//! **The rig** (`FulgurRack`, one per instrument): a noise gate, an optional pedal and one of five
//! amplifiers — every stage the Electronics Lab's own schematic, solved per sample by the nodal DK
//! method (`fulgur_dk`) at twice the host rate — then a speaker cabinet and microphone synthesised
//! as a minimum-phase impulse response with the cone's breakup, the box's reflections and a room,
//! convolved in stereo. "Double" plays the part twice (a second take with its own small timing,
//! tuning and picking differences through a second amplifier) panned left and right.

use crate::fulgur_amp::{halfband, speaker_ir, Chain, Speaker, cab_ir, room_ir, AMP_NORM, POWER_OS};
pub use crate::fulgur_amp::{NUM_AMPS, NUM_CABS, NUM_MICS};
use crate::bodyconv::BodyConv;
use crate::fulgur_circuits::PEDALS;
use crate::params::*;
use std::f32::consts::PI;

const TAU: f32 = 2.0 * PI;
const NM: usize = 96; // string modes
const NF: usize = 3; // fret contact points

// ── small parts ──────────────────────────────────────────────────────────────────────────────────

#[derive(Clone, Copy, Default)]
struct Rng(u32);
impl Rng {
    #[inline]
    fn next(&mut self) -> u32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0
    }
    #[inline]
    fn bipolar(&mut self) -> f32 {
        (self.next() >> 8) as f32 / 8_388_608.0 - 1.0
    }
    #[inline]
    fn unit(&mut self) -> f32 {
        (self.next() >> 8) as f32 / 16_777_216.0
    }
}

/// Transposed direct-form II biquad.
#[derive(Clone, Copy)]
struct Bq {
    b0: f32,
    b1: f32,
    b2: f32,
    a1: f32,
    a2: f32,
    z1: f32,
    z2: f32,
}
impl Default for Bq {
    fn default() -> Self {
        Bq { b0: 1.0, b1: 0.0, b2: 0.0, a1: 0.0, a2: 0.0, z1: 0.0, z2: 0.0 }
    }
}
impl Bq {
    fn set(&mut self, b0: f32, b1: f32, b2: f32, a0: f32, a1: f32, a2: f32) {
        self.b0 = b0 / a0;
        self.b1 = b1 / a0;
        self.b2 = b2 / a0;
        self.a1 = a1 / a0;
        self.a2 = a2 / a0;
    }
    fn lowpass(f: f32, q: f32, sr: f32) -> Bq {
        let mut b = Bq::default();
        let w = TAU * (f / sr).min(0.49);
        let (s, c) = w.sin_cos();
        let al = s / (2.0 * q);
        b.set((1.0 - c) * 0.5, 1.0 - c, (1.0 - c) * 0.5, 1.0 + al, -2.0 * c, 1.0 - al);
        b
    }
    fn highpass(f: f32, q: f32, sr: f32) -> Bq {
        let mut b = Bq::default();
        let w = TAU * (f / sr).min(0.49);
        let (s, c) = w.sin_cos();
        let al = s / (2.0 * q);
        b.set((1.0 + c) * 0.5, -(1.0 + c), (1.0 + c) * 0.5, 1.0 + al, -2.0 * c, 1.0 - al);
        b
    }
    fn bandpass(f: f32, q: f32, sr: f32) -> Bq {
        let mut b = Bq::default();
        let w = TAU * (f / sr).min(0.49);
        let (s, c) = w.sin_cos();
        let al = s / (2.0 * q);
        b.set(al, 0.0, -al, 1.0 + al, -2.0 * c, 1.0 - al);
        b
    }
    /// Keep the state, change the coefficients (no click on a sweep).
    fn retune(&mut self, o: Bq) {
        self.b0 = o.b0;
        self.b1 = o.b1;
        self.b2 = o.b2;
        self.a1 = o.a1;
        self.a2 = o.a2;
    }
    #[inline]
    fn tick(&mut self, x: f32) -> f32 {
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        y
    }
    fn reset(&mut self) {
        self.z1 = 0.0;
        self.z2 = 0.0;
    }
    fn flush(&mut self) {
        if self.z1.abs() + self.z2.abs() < 1e-20 {
            self.reset();
        }
    }
}

#[inline]
fn p01(p: &Params, id: u32) -> f32 {
    p.get(FULGUR_BASE + id).clamp(0.0, 1.0)
}
#[inline]
fn pidx(p: &Params, id: u32, n: usize) -> usize {
    (p.get(FULGUR_BASE + id).round().max(0.0) as usize).min(n.saturating_sub(1))
}

// ── the guitar ───────────────────────────────────────────────────────────────────────────────────

/// Everything about the instrument and the hands that shapes one note.
#[derive(Clone, Copy, Debug)]
pub struct Touch {
    pub pickup: usize,
    pub coils: usize,
    pub body: usize,
    pub tone: f32,
    pub volume: f32,
    pub attack: f32,
    pub pick_pos: f32,
    pub palm: f32,
    pub pinch: f32,
    pub buzz: f32,
    pub sustain: f32,
    pub strings: f32,
    pub fingers: f32,
    pub dead: f32,
}

impl Touch {
    pub fn from_params(p: &Params) -> Touch {
        Touch {
            pickup: pidx(p, FG_PICKUP, 6),
            coils: pidx(p, FG_COILS, 4),
            body: pidx(p, FG_BODY, 4),
            tone: p01(p, FG_TONE),
            volume: p01(p, FG_VOLUME),
            attack: p01(p, FG_ATTACK),
            pick_pos: p01(p, FG_PICK_POS),
            palm: p01(p, FG_PALM),
            pinch: p01(p, FG_PINCH),
            buzz: p01(p, FG_BUZZ),
            sustain: p01(p, FG_SUSTAIN),
            strings: p01(p, FG_STRINGS),
            fingers: p01(p, FG_FINGERS),
            dead: p01(p, FG_DEAD),
        }
    }
}

impl Default for Touch {
    fn default() -> Self {
        Touch {
            pickup: 4,
            coils: 2,
            body: 1,
            tone: 1.0,
            volume: 1.0,
            attack: 0.6,
            pick_pos: 0.35,
            palm: 0.0,
            pinch: 0.0,
            buzz: 0.2,
            sustain: 0.6,
            strings: 0.75,
            fingers: 0.0,
            dead: 0.0,
        }
    }
}

/// Body/neck resonances that drain the string (Hz, Q, loss in 1/s at the peak), per body type:
/// solid bolt-on, solid set-neck, semi-hollow (centre block), hollow archtop.
const BODY_MODES: [[(f32, f32, f32); 5]; 4] = [
    [(118.0, 9.0, 0.35), (238.0, 12.0, 0.9), (412.0, 10.0, 0.4), (790.0, 8.0, 0.25), (1500.0, 6.0, 0.2)],
    [(104.0, 9.0, 0.45), (196.0, 11.0, 0.7), (370.0, 9.0, 0.55), (690.0, 7.0, 0.35), (1250.0, 6.0, 0.3)],
    [(98.0, 8.0, 1.6), (182.0, 9.0, 2.2), (310.0, 8.0, 1.4), (520.0, 7.0, 0.9), (980.0, 5.0, 0.6)],
    [(92.0, 7.0, 4.5), (168.0, 8.0, 6.0), (262.0, 7.0, 4.0), (420.0, 6.0, 2.8), (760.0, 5.0, 1.8)],
];

/// Pickup positions as a fraction of the vibrating length from the bridge: (single coil, humbucker
/// coil A, coil B). In-between selections sum two pickups in parallel.
const POS_NECK: (f32, f32, f32) = (0.255, 0.238, 0.268);
const POS_MID: (f32, f32, f32) = (0.165, 0.150, 0.180);
const POS_BRIDGE: (f32, f32, f32) = (0.072, 0.062, 0.094);

/// Coil types: (resonance Hz, Q, output, pole-piece aperture as a fraction of the length).
const COILS: [(f32, f32, f32, f32); 4] = [
    (5200.0, 2.6, 1.0, 0.011),  // single coil
    (3700.0, 2.0, 1.55, 0.024), // wide single coil
    (2900.0, 1.7, 2.1, 0.012),  // humbucker
    (2300.0, 1.35, 3.4, 0.013), // high-output humbucker
];

pub struct GuitarString {
    sr: f32,
    n_live: usize,
    hr: [f32; NM],
    hi: [f32; NM],
    vr: [f32; NM],
    vi: [f32; NM],
    w0: [f32; NM],
    dh: [f32; NM],
    dv: [f32; NM],
    ch: [f32; NM],
    sh: [f32; NM],
    cv: [f32; NM],
    sv: [f32; NM],
    /// pickup weights: velocity read-out (shape × ω) and displacement (for the field's nonlinearity)
    pu_v: [f32; NM],
    pu_d: [f32; NM],
    fret: [[f32; NF]; NM],
    gap: f32,
    k_fret: f32,
    may_touch: bool,
    energy_w: [f32; NM],
    kappa: f32,
    tm: f32,
    pitch: f32,
    tick: u32,
    released: bool,
    mute: f32,
    mute_k: f32,
    noise: f32,
    noise_k: f32,
    noise_bp: Bq,
    pickup_lp: Bq,
    vol_lp: f32,
    vol_a: f32,
    nonlin: f32,
    dc_x: f32,
    dc_y: f32,
    gain: f32,
    level: f32,
    rng: Rng,
}

impl GuitarString {
    pub fn new(sr: f32) -> GuitarString {
        GuitarString {
            sr,
            n_live: 0,
            hr: [0.0; NM],
            hi: [0.0; NM],
            vr: [0.0; NM],
            vi: [0.0; NM],
            w0: [0.0; NM],
            dh: [0.0; NM],
            dv: [0.0; NM],
            ch: [1.0; NM],
            sh: [0.0; NM],
            cv: [1.0; NM],
            sv: [0.0; NM],
            pu_v: [0.0; NM],
            pu_d: [0.0; NM],
            fret: [[0.0; NF]; NM],
            gap: 1.0,
            k_fret: 0.0,
            may_touch: false,
            energy_w: [0.0; NM],
            kappa: 0.0,
            tm: 1.0,
            pitch: 1.0,
            tick: 0,
            released: true,
            mute: 1.0,
            mute_k: 1.0,
            noise: 0.0,
            noise_k: 0.0,
            noise_bp: Bq::default(),
            pickup_lp: Bq::default(),
            vol_lp: 0.0,
            vol_a: 1.0,
            nonlin: 0.0,
            dc_x: 0.0,
            dc_y: 0.0,
            gain: 1.0,
            level: 0.0,
            rng: Rng(0x2545_f491),
        }
    }

    pub fn set_sample_rate(&mut self, sr: f32) {
        self.sr = sr;
    }

    pub fn is_quiet(&self) -> bool {
        self.n_live == 0 || (self.released && self.mute < 1e-4) || (self.released && self.level < 1e-6 && self.tick > 4096)
    }

    /// Pick `midi` at velocity `vel` (0…1). `seed` varies the small things a player never repeats.
    pub fn pluck(&mut self, midi: f32, vel: f32, t: &Touch, seed: u32) {
        let sr = self.sr;
        self.rng = Rng(seed | 1);
        let f0 = 440.0 * 2f32.powf((midi - 69.0) / 12.0);
        let v = vel.clamp(0.02, 1.0);
        let fing = t.fingers;
        // Stiffness: wound low strings are relatively flexible, the stopped high notes short and stiff.
        let b = (2.2e-5 * (f0 / 110.0).powf(1.1)).clamp(6e-6, 3.5e-4);
        // Decay. Fundamental T60 for a solid body ~9 s on the low E, shorter going up; flatwound or
        // dead strings lose the highs within a fraction of a second, fresh roundwounds ring bright.
        let hollow = [1.0, 0.92, 0.75, 0.5][t.body];
        let t1 = (9.0 * (82.4 / f0).powf(0.45)).clamp(1.6, 14.0) * (0.45 + 1.1 * t.sustain) * hollow;
        let t2k = (0.25 + 1.6 * t.strings * t.strings) * (0.6 + 0.6 * t.sustain) * [1.08, 0.94, 0.9, 0.8][t.body];
        let sig0 = 6.91 / t1;
        let sig2 = ((6.91 / t2k - sig0) / 4.0e6).max(0.0);
        // The palm at the bridge and a fret-hand touch: extra damping, heavier on the highs.
        let palm = t.palm;
        let dead = t.dead;
        let sig_palm = palm * (9.0 + 0.012 * f0) ;
        let sig_palm_f = palm * 0.006;
        let sig_dead = dead * 55.0;
        let sig_dead_f = dead * 0.02;
        // Pick point and the plectrum's corner frequency.
        let xp = (0.07 + 0.26 * t.pick_pos + 0.01 * self.rng.bipolar()).clamp(0.05, 0.4);
        let hard = t.attack * (1.0 - 0.55 * fing);
        let mut fc = (900.0 + 5200.0 * hard * hard + 2500.0 * hard) * (0.45 + 0.75 * v);
        fc *= 1.0 - 0.45 * palm;
        let width = 0.004 + 0.03 * fing; // a thumb is broad
        // Pinch harmonic: the thumb lands on a node of harmonic k; only its multiples survive.
        let pinch_k = [3usize, 4, 5, 4][(self.rng.next() % 4) as usize];
        // Two polarizations: the pick drives mostly across the board; the bridge couples some into
        // the board-ward one, which the pickup hears best.
        let across = 0.7 - 0.25 * fing;
        let toward = 0.45 + 0.35 * fing;
        let detune = 1.0 + 0.0002 + 0.0002 * self.rng.unit();
        // Pickup read-out weights.
        let (fq, q0, out0, ap) = COILS[t.coils];
        let hum = t.coils >= 2;
        let coil_pos = |pos: (f32, f32, f32)| -> [f32; 2] { if hum { [pos.1, pos.2] } else { [pos.0, pos.0] } };
        let sel: &[[f32; 2]] = &match t.pickup {
            0 => [coil_pos(POS_NECK), [0.0, 0.0]],
            1 => [coil_pos(POS_NECK), coil_pos(POS_MID)],
            2 => [coil_pos(POS_MID), [0.0, 0.0]],
            3 => [coil_pos(POS_MID), coil_pos(POS_BRIDGE)],
            4 => [coil_pos(POS_BRIDGE), [0.0, 0.0]],
            _ => [coil_pos(POS_NECK), coil_pos(POS_BRIDGE)],
        };
        let two = sel[1][0] > 0.0;
        let body = &BODY_MODES[t.body];
        let mut n = 0;
        let mut e = 0.0f32;
        let w_ref = TAU * 1000.0 / sr;
        for k in 0..NM {
            let m = (k + 1) as f32;
            let f = m * f0 * (1.0 + b * m * m).sqrt();
            if f > (sr * 0.45).min(11_000.0) {
                break;
            }
            let w = TAU * f / sr;
            self.w0[k] = w;
            let mut sig = sig0 + sig2 * f * f + sig_palm + sig_palm_f * f + sig_dead + sig_dead_f * f;
            for &(bf, bq, bl) in body.iter() {
                let d = (f - bf) / (bf / bq);
                sig += bl / (1.0 + d * d);
            }
            self.dh[k] = (-sig / sr).exp();
            self.dv[k] = (-sig * 1.35 / sr).exp();
            // pluck shape, the pick's slip and the fingers' width
            let shape = (PI * m * xp).sin() / (m * m);
            let roll = 1.0 / (1.0 + (f / fc).powi(2)).sqrt();
            let roll2 = 1.0 / (1.0 + (f / (fc * 3.0)).powi(2)); // the slip's last, fast edge
            let fw = PI * m * width;
            let wsinc = if fw > 1e-4 { fw.sin() / fw } else { 1.0 };
            let mut a = v * shape * (0.85 * roll + 0.15 * roll2) * wsinc;
            if t.pinch > 0.0 {
                let keep = if (k + 1) % pinch_k == 0 { 1.0 + 2.2 * t.pinch } else { 1.0 - 0.93 * t.pinch };
                a *= keep;
            }
            if dead > 0.0 {
                // a muted string has no clear pitch: the modes scatter
                a *= 1.0 - 0.6 * dead + 0.6 * dead * self.rng.unit();
            }
            // Released from rest: displacement at the pulled shape, a little phase spread.
            let ph = 0.15 * self.rng.bipolar();
            self.hr[k] = a * across * ph.sin();
            self.hi[k] = a * across * ph.cos();
            self.vr[k] = a * toward * ph.sin();
            self.vi[k] = a * toward * ph.cos();
            // pickup: shape at each coil, blurred over the pole piece
            let mut pw = 0.0f32;
            for (pi, pr) in sel.iter().enumerate() {
                if pi == 1 && !two {
                    break;
                }
                let s = 0.5 * ((PI * m * pr[0]).sin() + (PI * m * pr[1]).sin());
                let aw = PI * m * ap;
                let ab = if aw > 1e-4 { aw.sin() / aw } else { 1.0 };
                pw += s * ab;
            }
            if two {
                pw *= 0.5;
            }
            self.pu_d[k] = pw;
            self.pu_v[k] = pw * w / w_ref;
            for (j, xc) in [0.80f32, 0.87, 0.93].iter().enumerate() {
                self.fret[k][j] = (PI * m * xc).sin();
            }
            self.energy_w[k] = m * m;
            e += (m * a).powi(2);
            n = k + 1;
        }
        self.n_live = n;
        for k in 0..n {
            let wv = self.w0[k] * detune;
            self.ch[k] = self.w0[k].cos();
            self.sh[k] = self.w0[k].sin();
            self.cv[k] = wv.cos();
            self.sv[k] = wv.sin();
        }
        for k in n..NM {
            self.hr[k] = 0.0;
            self.hi[k] = 0.0;
            self.vr[k] = 0.0;
            self.vi[k] = 0.0;
        }
        // Tension modulation: a hard pick on a low string starts ~10 cents sharp.
        self.kappa = (0.0009 + 0.0016 * t.attack) * v * v / e.max(1e-12) * (82.4 / f0).powf(0.3);
        self.tm = 1.0;
        self.pitch = 1.0;
        self.tick = 0;
        // Frets: low action and a hard pick buzz.
        let a1 = v * (PI * xp).sin();
        self.gap = a1 * (0.06 + 2.5 * (1.0 - t.buzz).powi(2)) * (1.0 - 0.6 * palm);
        self.k_fret = 0.006 + 0.02 * t.buzz;
        self.may_touch = t.buzz > 0.02;
        self.released = false;
        self.mute = 1.0;
        self.mute_k = 1.0;
        // The pick's tick against the string (brighter for a hard pick, a duller thump for a thumb).
        self.noise = v * (0.010 + 0.022 * hard + 0.018 * dead + 0.008 * palm);
        self.noise_k = (-1.0 / ((0.0012 + 0.003 * fing + 0.004 * dead) * sr)).exp();
        self.noise_bp = Bq::bandpass((1300.0 + 2600.0 * hard - 600.0 * fing) * (1.0 - 0.45 * dead), 0.8, sr);
        // The pickup's coil and cable: one pickup or two in parallel (half the inductance: higher,
        // flatter, quieter — the in-between "quack"), the tone pot pulling the peak down.
        let (mut fr, mut q, mut out) = (fq, q0, out0);
        if two {
            fr *= 1.35;
            q *= 0.8;
            out *= 0.8;
        }
        let tone = t.tone;
        let fr_t = fr * (0.17 + 0.83 * tone.powf(0.7));
        let q_t = if tone > 0.12 { 0.72 + (q - 0.72) * tone.powi(3) } else { 0.72 + (0.12 - tone) * 6.0 };
        self.pickup_lp = Bq::lowpass(fr_t, q_t, sr);
        // Volume pot: audio taper and the treble its resistance bleeds into the cable.
        let vol = t.volume;
        let r = 500e3 * vol * (1.0 - vol) + 1e3;
        let fv = 1.0 / (TAU * r * 650e-12);
        self.vol_a = 1.0 - (-TAU * (fv / sr).min(0.45)).exp();
        let taper = if vol >= 0.999 { 1.0 } else { vol.powf(2.2) };
        self.nonlin = 0.12 + 0.08 * (t.coils as f32);
        // Volts at the jack: ~0.25 V peaks for a firm single note on a humbucker.
        self.gain = 0.8 * out * taper;
        self.level = 1.0;
    }

    pub fn release(&mut self, sr: f32) {
        if !self.released {
            self.released = true;
            // the fretting finger lifts and the hand stops the string: ~45 ms
            self.mute_k = (-1.0 / (0.045 * sr)).exp();
            self.noise = self.noise.max(0.002);
            self.noise_k = (-1.0 / (0.006 * sr)).exp();
        }
    }

    pub fn reset(&mut self) {
        self.n_live = 0;
        self.released = true;
        self.level = 0.0;
        self.noise = 0.0;
        self.pickup_lp.reset();
        self.noise_bp.reset();
        self.dc_x = 0.0;
        self.dc_y = 0.0;
        self.vol_lp = 0.0;
    }

    /// One sample of pickup voltage. `pitch` is the bend/vibrato ratio.
    #[inline]
    pub fn render(&mut self, pitch: f32) -> f32 {
        if self.n_live == 0 {
            return 0.0;
        }
        if self.tick % 32 == 0 {
            self.housekeeping(pitch);
            if self.n_live == 0 {
                return 0.0;
            }
        }
        self.tick = self.tick.wrapping_add(1);
        if self.released {
            self.mute *= self.mute_k;
        }
        let n = self.n_live;
        let damp = if self.released { 0.9975 + 0.0025 * self.mute } else { 1.0 };
        let mut yv = 0.0f32;
        let mut yd = 0.0f32;
        for k in 0..n {
            let (r, i) = (self.hr[k], self.hi[k]);
            let d = self.dh[k] * damp;
            self.hr[k] = (r * self.ch[k] - i * self.sh[k]) * d;
            self.hi[k] = (r * self.sh[k] + i * self.ch[k]) * d;
            let (r, i) = (self.vr[k], self.vi[k]);
            let d = self.dv[k] * damp;
            let nr = (r * self.cv[k] - i * self.sv[k]) * d;
            let ni = (r * self.sv[k] + i * self.cv[k]) * d;
            self.vr[k] = nr;
            self.vi[k] = ni;
            // the pickup hears the board-ward motion most, the across motion a little
            yv += self.pu_v[k] * (nr + 0.3 * self.hr[k]);
            yd += self.pu_d[k] * ni;
        }
        if self.may_touch {
            let mut yc = [0.0f32; NF];
            for k in 0..n {
                let fk = &self.fret[k];
                let vi = self.vi[k];
                yc[0] += fk[0] * vi;
                yc[1] += fk[1] * vi;
                yc[2] += fk[2] * vi;
            }
            for j in 0..NF {
                let pen = -self.gap - yc[j];
                if pen > 0.0 {
                    let f = (self.k_fret * pen * pen.sqrt() / self.gap.max(1e-6).sqrt()).min(0.5 * pen);
                    let mut norm = 0.0f32;
                    for k in 0..n {
                        norm += self.fret[k][j] * self.fret[k][j] * self.sv[k];
                    }
                    let g = f / norm.max(1e-6);
                    for k in 0..n {
                        self.vr[k] += g * self.fret[k][j];
                    }
                }
            }
        }
        // the field is stronger nearer the magnet: even-order grit
        let mut y = yv * (1.0 + self.nonlin * yd);
        if self.noise > 1e-6 {
            y += self.noise_bp.tick(self.rng.bipolar()) * self.noise * 6.0;
            self.noise *= self.noise_k;
        }
        let y = self.pickup_lp.tick(y);
        self.vol_lp += self.vol_a * (y - self.vol_lp);
        let y = self.vol_lp;
        let o = y - self.dc_x + 0.9993 * self.dc_y;
        self.dc_x = y;
        self.dc_y = o;
        let o = o * self.gain * if self.released { self.mute } else { 1.0 };
        let a = o.abs();
        self.level = if a > self.level { a } else { self.level * 0.9995 };
        o
    }

    fn housekeeping(&mut self, pitch: f32) {
        let mut e = 0.0f32;
        let mut live = 0;
        for k in 0..self.n_live {
            let a = self.hr[k] * self.hr[k] + self.hi[k] * self.hi[k] + self.vr[k] * self.vr[k] + self.vi[k] * self.vi[k];
            if a < 1e-22 {
                self.hr[k] = 0.0;
                self.hi[k] = 0.0;
                self.vr[k] = 0.0;
                self.vi[k] = 0.0;
            } else {
                live = k + 1;
                e += self.energy_w[k] * a;
            }
        }
        self.n_live = live;
        self.noise_bp.flush();
        self.pickup_lp.flush();
        for v in [&mut self.dc_x, &mut self.dc_y, &mut self.vol_lp] {
            if v.abs() < 1e-20 {
                *v = 0.0;
            }
        }
        if self.noise < 1e-6 {
            self.noise = 0.0;
        }
        if self.released && self.mute < 1e-4 {
            self.n_live = 0;
            return;
        }
        let tm = (1.0 + self.kappa * e).sqrt();
        if (tm - self.tm).abs() > 1e-5 || (pitch - self.pitch).abs() > 1e-6 {
            self.tm = tm;
            self.pitch = pitch;
            let s = tm * pitch;
            for k in 0..self.n_live {
                let w = (self.w0[k] * s).min(PI * 0.98);
                self.ch[k] = w.cos();
                self.sh[k] = w.sin();
                let wv = w * 1.0003;
                self.cv[k] = wv.cos();
                self.sv[k] = wv.sin();
            }
        }
    }
}

/// One played note: one take, or two (double-tracked) a few milliseconds and cents apart.
pub struct FulgurVoice {
    sr: f32,
    a: GuitarString,
    b: GuitarString,
    double: bool,
    delay_b: u32,
    pitch_b: f32,
    pending: Option<(f32, f32, Touch, u32)>,
    vib_ph: f32,
}

impl FulgurVoice {
    pub fn new(sr: f32) -> FulgurVoice {
        FulgurVoice { sr, a: GuitarString::new(sr), b: GuitarString::new(sr), double: false, delay_b: 0, pitch_b: 1.0, pending: None, vib_ph: 0.0 }
    }

    pub fn set_sample_rate(&mut self, sr: f32) {
        self.sr = sr;
        self.a.set_sample_rate(sr);
        self.b.set_sample_rate(sr);
    }

    pub fn trigger(&mut self, midi: f32, vel: f32, p: &Params, seed: u32) {
        let t = Touch::from_params(p);
        self.a.pluck(midi, vel, &t, seed);
        self.double = p01(p, FG_DOUBLE) > 0.5 && p01(p, FG_LIVE_ONE) <= 0.5;
        self.vib_ph = (seed % 1000) as f32 * 0.006;
        if self.double {
            // the second take: its own few milliseconds late or early, a few cents off, picked a
            // touch differently
            let mut r = Rng(seed.wrapping_mul(2_654_435_761) | 1);
            let mut tb = t;
            tb.pick_pos = (t.pick_pos + 0.08 * r.bipolar()).clamp(0.0, 1.0);
            tb.attack = (t.attack + 0.06 * r.bipolar()).clamp(0.0, 1.0);
            let vb = (vel * (1.0 + 0.08 * r.bipolar())).clamp(0.02, 1.0);
            self.delay_b = (self.sr * (0.004 + 0.012 * r.unit())) as u32;
            self.pitch_b = 2f32.powf((3.0 * r.bipolar()) / 1200.0);
            self.pending = Some((midi, vb, tb, seed ^ 0x9e37_79b9));
            self.b.reset();
        } else {
            self.pending = None;
            self.b.reset();
        }
    }

    pub fn release(&mut self) {
        self.a.release(self.sr);
        self.b.release(self.sr);
        if self.pending.is_some() {
            // let go before the second take landed: it never sounds
            self.pending = None;
        }
    }

    pub fn reset(&mut self) {
        self.a.reset();
        self.b.reset();
        self.pending = None;
    }

    pub fn is_quiet(&self) -> bool {
        self.pending.is_none() && self.a.is_quiet() && (!self.double || self.b.is_quiet())
    }

    /// (take A, take B) pickup volts. `bend` is the pitch-bend ratio, `vib` 0..1 finger vibrato.
    #[inline]
    pub fn render_sample(&mut self, bend: f32, vib: f32) -> (f32, f32) {
        let mut pitch = bend;
        if vib > 0.001 {
            self.vib_ph += 5.6 / self.sr;
            if self.vib_ph >= 1.0 {
                self.vib_ph -= 1.0;
            }
            // a finger's vibrato only pushes the string sharp (it bends), ~25 cents at full
            let s = 0.5 - 0.5 * (TAU * self.vib_ph).cos();
            pitch *= 1.0 + 0.0145 * vib * s;
        }
        let ya = self.a.render(pitch);
        if !self.double {
            return (ya, ya);
        }
        if let Some((midi, vb, tb, seed)) = self.pending {
            if self.delay_b == 0 {
                self.b.pluck(midi, vb, &tb, seed);
                self.pending = None;
            } else {
                self.delay_b -= 1;
            }
        }
        let yb = self.b.render(pitch * self.pitch_b);
        (ya, yb)
    }
}

// The 2x resampler, the amp chain and the cabinet/mic/room IRs live in fulgur_amp.rs.

// ── the rack ─────────────────────────────────────────────────────────────────────────────────────

pub struct FulgurRack {
    sr: f32,
    fs: f64,
    a: Chain,
    b: Chain,
    spk_a: Box<Speaker>,
    spk_b: Box<Speaker>,
    knob_key: [u32; 8],
    knob_tick: u32,
    low_cut: [Bq; 2],
    high_cut: [Bq; 2],
    eq_key: u32,
    /// the rig is running both takes now (see `double_now`)
    two: bool,
    /// samples the pickups have been silent
    quiet: u32,
    /// down to one take because the live host was short of time
    dropped: bool,
    /// loudest output sample of the last block (for sleeping)
    out_peak: f32,
}

impl FulgurRack {
    /// Solver work per stage of take A since the last call (tests): iterations, refactors and
    /// failures per step.
    #[cfg(test)]
    pub(crate) fn stats(&mut self) -> String {
        let mut out = String::new();
        let c = &mut self.a;
        for st in c.pedal.iter_mut().chain(c.stages.iter_mut()).chain(c.power.iter_mut()) {
            let n = st.steps.max(1) as f64;
            let (m, ns) = st.dims();
            out += &format!("{} m{m} ns{ns} it {:.2} fac {:.2} fail {} {:.0}ns | ", st.id(), st.iters as f64 / n, st.nfactor as f64 / n, st.fails, st.nanos as f64 / n);
            st.nanos = 0;
            if st.id().ends_with("power") || st.id().ends_with("tone") {
                out += &format!("\n      hist {:?}\n    ", &st.hist[..]);
            }
            st.hist = [0; 26];
            st.iters = 0;
            st.steps = 0;
            st.nfactor = 0;
            st.fails = 0;
        }
        out
    }

    pub fn new(sr: f32) -> FulgurRack {
        let h = halfband();
        let os = sr < 80_000.0;
        let fs = if os { 2.0 * sr as f64 } else { sr as f64 };
        FulgurRack {
            sr,
            fs,
            a: Chain::new(&h, os),
            b: Chain::new(&h, os),
            spk_a: Box::new(Speaker { conv: BodyConv::new(), key: u64::MAX }),
            spk_b: Box::new(Speaker { conv: BodyConv::new(), key: u64::MAX }),
            knob_key: [u32::MAX; 8],
            knob_tick: 0,
            low_cut: [Bq::default(); 2],
            high_cut: [Bq::default(); 2],
            eq_key: u32::MAX,
            two: false,
            quiet: 0,
            dropped: false,
            out_peak: 1.0,
        }
    }

    pub fn active(p: &Params) -> bool {
        p.get(FULGUR_BASE + FG_ENABLE) > 0.5
    }

    pub fn clear(&mut self) {
        for c in [&mut self.a, &mut self.b] {
            c.reset_io();
            // power the amps down and up again: back to the operating point
            c.amp = usize::MAX;
            c.pedal_kind = usize::MAX;
        }
        self.spk_a.conv.reset();
        self.spk_b.conv.reset();
        for b in self.low_cut.iter_mut().chain(self.high_cut.iter_mut()) {
            b.reset();
        }
    }

    /// Bring the rig in line with the parameters: amplifiers, pedal, knobs, speakers.
    fn configure(&mut self, p: &Params, double: bool) {
        let fs = self.fs;
        let fs_power = if POWER_OS { fs } else { self.sr as f64 };
        let amp = pidx(p, FG_AMP, NUM_AMPS + 1);
        let pedal = pidx(p, FG_PEDAL, PEDALS.len() + 1);
        for (ci, c) in [&mut self.a, &mut self.b].into_iter().enumerate() {
            if ci == 1 && !double {
                continue;
            }
            if c.amp != amp {
                c.build_amp(amp, fs, fs_power);
                c.reset_io();
                self.knob_key = [u32::MAX; 8];
            }
            if c.pedal_kind != pedal {
                c.build_pedal(pedal, fs);
                self.knob_key = [u32::MAX; 8];
            }
        }
        // knobs: refold only on a real move, at most every 64 samples (callers' block size)
        let q = |x: f32| (x * 1000.0).round() as u32;
        let keys = [
            q(p01(p, FG_GAIN)),
            q(p01(p, FG_BASS)),
            q(p01(p, FG_MID)),
            q(p01(p, FG_TREBLE)),
            q(p01(p, FG_PRESENCE)),
            q(p01(p, FG_CUT)),
            q(p01(p, FG_PEDAL_DRIVE)),
            q(p01(p, FG_PEDAL_LEVEL)),
        ];
        if keys != self.knob_key {
            self.knob_key = keys;
            let g = p01(p, FG_GAIN);
            for (ci, c) in [&mut self.a, &mut self.b].into_iter().enumerate() {
                if ci == 1 && !double {
                    continue;
                }
                c.knob("gain", g);
                c.knob("volume", g);
                c.knob("bass", p01(p, FG_BASS));
                c.knob("middle", p01(p, FG_MID));
                c.knob("treble", p01(p, FG_TREBLE));
                c.knob("presence", p01(p, FG_PRESENCE));
                c.knob("cut", p01(p, FG_CUT));
                if let Some(pd) = c.pedal.as_mut() {
                    let (dn, ln) = if c.pedal_kind == 2 { ("fuzz", "level") } else { ("drive", "level") };
                    Chain::knob_on(pd, dn, p01(p, FG_PEDAL_DRIVE));
                    Chain::knob_on(pd, ln, p01(p, FG_PEDAL_LEVEL));
                }
            }
        }
        // speakers: cabinet, mic, position, room, width (and which side each take sits)
        let cab = pidx(p, FG_CAB, NUM_CABS);
        let mic = pidx(p, FG_MIC, NUM_MICS);
        let pos = p01(p, FG_MIC_POS);
        let room = p01(p, FG_ROOM);
        let width = p01(p, FG_WIDTH);
        let key = (cab as u64) | (mic as u64) << 4 | ((pos * 100.0) as u64) << 8 | ((room * 100.0) as u64) << 16 | ((width * 100.0) as u64) << 24 | (double as u64) << 32;
        if key != self.spk_a.key {
            self.build_speakers(cab, mic, pos, room, width, double);
            self.spk_a.key = key;
            self.spk_b.key = key;
        }
        let lc = 20.0 + 280.0 * p01(p, FG_LOW_CUT).powi(2);
        let hc = 20_000.0 * (0.2f32).powf(p01(p, FG_HIGH_CUT));
        let ek = (lc as u32) << 16 | (hc as u32 / 10);
        if ek != self.eq_key {
            self.eq_key = ek;
            for c in 0..2 {
                self.low_cut[c].retune(Bq::highpass(lc, 0.71, self.sr));
                self.high_cut[c].retune(Bq::lowpass(hc.min(self.sr * 0.45), 0.71, self.sr));
            }
        }
    }

    fn build_speakers(&mut self, cab: usize, mic: usize, pos: f32, room: f32, width: f32, double: bool) {
        let sr = self.sr;
        let close = cab_ir(cab, mic, pos, sr, 0x51ab + cab as u32 * 97);
        let far = cab_ir(cab, 1, 0.85, sr, 0x77c1 + cab as u32 * 31);
        let (rl, rr) = room_ir(&far, sr, 0x3d2f + cab as u32);
        // the second take's mic sits a touch differently: the two sides don't sound identical
        let close_b = cab_ir(cab, mic, (pos + 0.12).min(1.0), sr, 0x9a01 + cab as u32 * 53);
        let mk = |close: &[f32], gl: f32, gr: f32, swap: bool| speaker_ir(close, &rl, &rr, gl, gr, swap, room, width);
        if double {
            // two takes panned apart: hard left/right at full width
            let th = PI * 0.25 * (1.0 - width);
            let (gl, gr) = (th.cos(), th.sin());
            let (l, r) = mk(&close, gl, gr, false);
            self.spk_a.conv.set_ir(&l, &r);
            let (l, r) = mk(&close_b, gr, gl, true);
            self.spk_b.conv.set_ir(&l, &r);
        } else {
            let g = std::f32::consts::FRAC_1_SQRT_2;
            let (l, r) = mk(&close, g, g, false);
            self.spk_a.conv.set_ir(&l, &r);
        }
    }

    /// Whether this block runs both takes. A double-tracked rig drops to one take at once when
    /// the live host says it is short of time (`FG_LIVE_ONE`: a second amp is half the cost of a
    /// heavy rig), and takes the second back only once the pickups have gone quiet, so the
    /// stereo picture never jumps mid-phrase.
    fn double_now(&mut self, p: &Params, out: &[[f32; crate::engine::MAX_BLOCK]; crate::spatial::MAX_CHANNELS], frames: usize, nch: usize) -> bool {
        let double = p01(p, FG_DOUBLE) > 0.5;
        let short = p01(p, FG_LIVE_ONE) > 0.5;
        let loud = (0..frames).any(|f| out[0][f].abs() > 1e-5 || (nch > 1 && out[1][f].abs() > 1e-5));
        self.quiet = if loud { 0 } else { self.quiet.saturating_add(frames as u32) };
        if !double || short {
            self.dropped = double && short;
            self.two = false;
        } else if !self.two && (!self.dropped || self.quiet as f32 > 0.25 * self.sr) {
            // (back) to two takes: the second amp starts from where it was left, filters empty
            self.b.reset_io();
            self.spk_b.conv.reset();
            self.two = true;
            self.dropped = false;
        }
        self.two
    }

    /// The voices left take A in channel 0 and take B in channel 1 (pickup volts); replace them
    /// with the rig's stereo output.
    pub fn process(&mut self, out: &mut [[f32; crate::engine::MAX_BLOCK]; crate::spatial::MAX_CHANNELS], frames: usize, nch: usize, p: &Params) {
        let nch = nch.min(crate::spatial::MAX_CHANNELS);
        if nch == 0 {
            return;
        }
        let double = self.double_now(p, out, frames, nch);
        if self.quiet as f32 > 2.0 * self.sr && self.out_peak < 1e-7 {
            // asleep: nothing played for two seconds and the rig has rung out (it makes no hiss
            // of its own), so its silence costs nothing — the amps keep their resting state and
            // wake with the next pickup signal
            for c in out.iter_mut().take(nch) {
                c[..frames].fill(0.0);
            }
            return;
        }
        self.configure(p, double);
        let take = p.get(FULGUR_BASE + FG_TAKE).round() as i32;
        let (run_a, run_b) = (take != 2, double && take != 1);
        let mut peak = 0.0f32;
        let amp = pidx(p, FG_AMP, NUM_AMPS + 1);
        // master volume ahead of the power amp: log taper, unity (the stock circuit) at 0.75,
        // −30 dB at 0, +10 dB at 1
        let master = 10f32.powf((p01(p, FG_MASTER) - 0.75) * 2.0);
        let norm = if amp < NUM_AMPS { AMP_NORM[amp] } else { 3.0 };
        // 0.7 = unity; the knob spans -28 dB .. +12 dB
        let mut level = 1.4 * 10f32.powf((p01(p, FG_OUTPUT) - 0.7) * 2.0) * p.get(P_MASTER_GAIN).max(0.0);
        if self.dropped {
            // one take standing in for two (uncorrelated, so they summed +3 dB): same loudness
            level *= std::f32::consts::SQRT_2;
        }
        let thr = {
            let g = p01(p, FG_GATE);
            if g < 0.01 { 0.0 } else { 10f32.powf((-78.0 + 50.0 * g) / 20.0) }
        };
        let sr = self.sr;
        for f in 0..frames {
            let xa = out[0][f];
            let xb = if nch > 1 { out[1][f] } else { xa };
            let xa = self.a.gate(xa, thr, sr);
            let (mut l, mut r);
            if amp < NUM_AMPS {
                (l, r) = (0.0, 0.0);
                if run_a {
                    let ya = self.a.process(xa, master);
                    (l, r) = self.spk_a.conv.tick(ya * norm);
                }
                if run_b {
                    let xb = self.b.gate(xb, thr, sr);
                    let yb = self.b.process(xb, master);
                    let (bl, br) = self.spk_b.conv.tick(yb * norm);
                    l += bl;
                    r += br;
                }
            } else {
                // direct: the pickup straight to the desk (a DI box), no amp, no speaker
                let xb = if double { self.b.gate(xb, thr, sr) } else { xa };
                l = if run_a { xa * norm } else { 0.0 };
                r = if run_b || !double { xb * norm } else { 0.0 };
            }
            l = self.high_cut[0].tick(self.low_cut[0].tick(l));
            r = self.high_cut[1].tick(self.low_cut[1].tick(r));
            if !l.is_finite() || !r.is_finite() {
                l = 0.0;
                r = 0.0;
            }
            peak = peak.max(l.abs()).max(r.abs());
            if nch >= 2 {
                out[0][f] = l * level;
                out[1][f] = r * level;
                for c in 2..nch {
                    out[c][f] = 0.0;
                }
            } else {
                out[0][f] = 0.5 * (l + r) * level;
            }
        }
        self.out_peak = peak;
        self.knob_tick = self.knob_tick.wrapping_add(1);
    }
}


#[cfg(test)]
mod tests {
    use super::*;
    use crate::fulgur_amp::*;

    /// Per-stage Newton work under a real, hard-picked guitar signal through the high-gain rig.
    #[test]
    #[ignore]
    fn rig_newton_load() {
        let sr = 48_000.0;
        let mut s = GuitarString::new(sr);
        let mut t = Touch::default();
        t.coils = 3;
        t.palm = 0.85;
        let mut di = Vec::new();
        for k in 0..6 {
            s.pluck(38.0 + if k % 3 == 2 { 7.0 } else { 0.0 }, 0.9, &t, k as u32 + 7);
            for _ in 0..6000 {
                di.push(s.render(1.0));
            }
        }
        let peak = di.iter().fold(0.0f32, |a, b| a.max(b.abs()));
        for (amp, pedal) in [(3usize, 1usize), (3, 0), (1, 0), (1, 2), (0, 0)] {
            let h = halfband();
            let mut c = Chain::new(&h, true);
            c.build_amp(amp, 96_000.0, 48_000.0);
            c.build_pedal(pedal, 96_000.0);
            c.knob("gain", 0.75);
            for st in c.stages.iter_mut().chain(c.pedal.iter_mut()).chain(c.power.iter_mut()) {
                st.iters = 0;
                st.steps = 0;
                st.fails = 0;
            }
            let t0 = std::time::Instant::now();
            let mut y = 0.0f32;
            for &x in di.iter() {
                y = y.max(c.process(x, 1.0).abs());
            }
            let rt = di.len() as f64 / sr as f64 / t0.elapsed().as_secs_f64();
            let mut line = format!("amp {amp} pedal {pedal}: {rt:.2}x rt, out peak {y:.1} (di {peak:.3}) |");
            if let Some(pd) = c.pedal.as_ref() {
                line += &format!(" pedal it {:.2} f {}", pd.iters as f64 / pd.steps.max(1) as f64, pd.fails);
            }
            for st in c.stages.iter().chain(c.power.iter()) {
                line += &format!(" | it {:.2} f {}", st.iters as f64 / st.steps.max(1) as f64, st.fails);
            }
            eprintln!("{line}");
        }
    }

    /// Time per step and per Newton iteration for each high-gain stage, replaying its real input.
    #[test]
    #[ignore]
    fn rig_stage_times() {
        let sr = 48_000.0;
        let mut s = GuitarString::new(sr);
        let mut t = Touch::default();
        t.coils = 3;
        t.palm = 0.85;
        let mut di = Vec::new();
        for k in 0..6 {
            s.pluck(38.0 + if k % 3 == 2 { 7.0 } else { 0.0 }, 0.9, &t, k as u32 + 7);
            for _ in 0..6000 {
                di.push(s.render(1.0));
            }
        }
        let h = halfband();
        let mut up = Up2::new(&h);
        let mut x: Vec<f64> = Vec::new();
        for &d in di.iter() {
            let (a, b) = up.tick(d);
            x.push(a as f64);
            x.push(b as f64);
        }
        let mut c = Chain::new(&h, true);
        c.build_amp(3, 96_000.0, 96_000.0);
        c.knob("gain", 0.75);
        for st in c.stages.iter_mut().chain(c.power.iter_mut()) {
            let mut st2 = st.clone();
            // the stage's real input: run it once to get its output for the next
            let mut y = Vec::with_capacity(x.len());
            for &u in x.iter() {
                y.push(st.step(u) - st.y_dc);
            }
            let mut dt = f64::MAX;
            let mut acc = 0.0;
            let mut st3 = st2.clone();
            for _ in 0..3 {
                st3 = st2.clone();
                st3.iters = 0;
                st3.steps = 0;
                st3.nfactor = 0;
                let t0 = std::time::Instant::now();
                for &u in x.iter() {
                    acc += st3.step(u);
                }
                dt = dt.min(t0.elapsed().as_secs_f64());
            }
            let st2 = st3;
            let ns = dt * 1e9 / x.len() as f64;
            let it = st2.iters as f64 / st2.steps as f64;
            eprintln!("{:8} {:7.1} ns/step  {:.2} it/step  {:.2} factor/step  {:6.1} ns/it  ({acc:.1})", st2.id(), ns, it, st2.nfactor as f64 / st2.steps as f64, ns / it);
            x = y;
        }
    }
}
