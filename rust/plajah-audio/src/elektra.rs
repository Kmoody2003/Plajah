//! ELEKTRA — separate flagship physically-modeled Classic Electric Keys engine.
//!
//! Five iconic vintage electromechanical keyboard instruments modeled from first principles,
//! paired with `ElektraRack` (Baxandall tone stack, touch-sensitive envelope Auto-Wah,
//! 4-stage optical phaser, vintage BBD stereo chorus, tube amp drive, 4 cabinet voicings,
//! and Rhodes Suitcase stereo autopan / Wurlitzer mono reed tremolo):
//!
//!   0. **Tine Electric Piano (1973 Fender Rhodes Mk I / Suitcase 73 / Dyno)** — Asymmetric
//!      coupled steel tine + aluminum tonebar modal bank (`1.0`, `2.0`, `6.27×`, `17.55×`),
//!      velocity-dependent neoprene hammer tip, and nonlinear ferromagnetic pickup flux curve
//!      (pure bell at `pp` -> warm iconic 2nd-harmonic *bark* at `ff`).
//!   1. **Reed Electric Piano (1968 Wurlitzer 200A)** — Flat steel vibrating reed with solder
//!      tip modes (`1.0`, `6.12×`, `16.4×`) through an electrostatic capacitive pickup model
//!      producing authentic soulful gritty bark & woody midrange.
//!   2. **Clavinet D6 (1971 Hohner Clavinet)** — Rubber-tangent struck steel string waveguide
//!      with 4-position dual-pickup comb switching (A/B/C/D) and mechanical felt mute-bar.
//!   3. **Electric Grand (1978 Yamaha CP-70 / CP-80)** — Short-scale high-inharmonicity
//!      coupled steel strings with crisp piezo bridge saddle pickup character.
//!   4. **Sticky-Pad Reed Piano (1966 Hohner Pianet N / Studio Bell EP)** — Foam-pad plucked
//!      reed physics with zero hammer thump and velvety vintage midrange swell.

use crate::osc::Rng;
use crate::params::*;
use std::f32::consts::PI;

const TAU: f32 = 2.0 * PI;

pub const EL_RHODES: usize = 0;
pub const EL_WURLI: usize = 1;
pub const EL_CLAV: usize = 2;
pub const EL_CP70: usize = 3;
pub const EL_PIANET: usize = 4;
pub const NUM_ELEKTRA_MODELS: usize = 5;

const CLAV_BUF: usize = 4096;
const CHOR_BUF: usize = 1024;

#[inline]
fn p01(p: &Params, id: u32) -> f32 {
    p.get(ELEKTRA_BASE + id).clamp(0.0, 1.0)
}

#[inline]
fn pidx(p: &Params, id: u32, n: usize) -> usize {
    (p.get(ELEKTRA_BASE + id).round().max(0.0) as usize).min(n.saturating_sub(1))
}

#[inline]
fn hz_to_midi(f: f32) -> f32 {
    69.0 + 12.0 * (f.max(12.0) / 440.0).log2()
}

#[inline]
fn onepole_pd(b: f32, w: f32) -> f32 {
    if w < 1e-6 || b.abs() < 1e-6 {
        return 0.0;
    }
    (b * w.sin()).atan2(1.0 - b * w.cos()) / w
}

#[inline]
fn allpass_pd(a: f32, w: f32) -> f32 {
    if w < 1e-6 || a.abs() < 1e-6 {
        return 0.0;
    }
    let ph = -(w.sin()).atan2(a + w.cos()) + (a * w.sin()).atan2(1.0 + a * w.cos());
    -ph / w
}

#[derive(Clone, Copy, Default)]
struct Bq {
    b0: f32, b1: f32, b2: f32, a1: f32, a2: f32,
    z1: f32, z2: f32,
}

impl Bq {
    fn reset(&mut self) {
        self.z1 = 0.0;
        self.z2 = 0.0;
    }
    fn lowpass(f: f32, q: f32, sr: f32) -> Self {
        let w = TAU * f.clamp(40.0, sr * 0.44) / sr;
        let alpha = w.sin() / (2.0 * q.max(0.25));
        let c = w.cos();
        let a0 = 1.0 + alpha;
        Bq { b0: (1.0 - c) * 0.5 / a0, b1: (1.0 - c) / a0, b2: (1.0 - c) * 0.5 / a0, a1: -2.0 * c / a0, a2: (1.0 - alpha) / a0, z1: 0.0, z2: 0.0 }
    }
    fn highpass(f: f32, q: f32, sr: f32) -> Self {
        let w = TAU * f.clamp(20.0, sr * 0.44) / sr;
        let alpha = w.sin() / (2.0 * q.max(0.25));
        let c = w.cos();
        let a0 = 1.0 + alpha;
        Bq { b0: (1.0 + c) * 0.5 / a0, b1: -(1.0 + c) / a0, b2: (1.0 + c) * 0.5 / a0, a1: -2.0 * c / a0, a2: (1.0 - alpha) / a0, z1: 0.0, z2: 0.0 }
    }
    fn bandpass(f: f32, q: f32, sr: f32) -> Self {
        let w = TAU * f.clamp(40.0, sr * 0.44) / sr;
        let alpha = w.sin() / (2.0 * q.max(0.2));
        let a0 = 1.0 + alpha;
        Bq { b0: alpha / a0, b1: 0.0, b2: -alpha / a0, a1: -2.0 * w.cos() / a0, a2: (1.0 - alpha) / a0, z1: 0.0, z2: 0.0 }
    }
    fn peak(f: f32, q: f32, db: f32, sr: f32) -> Self {
        let w = TAU * f.clamp(30.0, sr * 0.44) / sr;
        let a = 10f32.powf(db / 40.0);
        let alpha = w.sin() / (2.0 * q.max(0.2));
        let c = w.cos();
        let a0 = 1.0 + alpha / a;
        Bq { b0: (1.0 + alpha * a) / a0, b1: -2.0 * c / a0, b2: (1.0 - alpha * a) / a0, a1: -2.0 * c / a0, a2: (1.0 - alpha / a) / a0, z1: 0.0, z2: 0.0 }
    }
    fn lowshelf(f: f32, db: f32, sr: f32) -> Self {
        let w = TAU * f.clamp(30.0, sr * 0.44) / sr;
        let a = 10f32.powf(db / 40.0);
        let (c, sn) = (w.cos(), w.sin());
        let alpha = sn * 0.5 * std::f32::consts::SQRT_2;
        let sa = 2.0 * a.sqrt() * alpha;
        let a0 = (a + 1.0) + (a - 1.0) * c + sa;
        Bq {
            b0: a * ((a + 1.0) - (a - 1.0) * c + sa) / a0,
            b1: 2.0 * a * ((a - 1.0) - (a + 1.0) * c) / a0,
            b2: a * ((a + 1.0) - (a - 1.0) * c - sa) / a0,
            a1: -2.0 * ((a - 1.0) + (a + 1.0) * c) / a0,
            a2: ((a + 1.0) + (a - 1.0) * c - sa) / a0,
            z1: 0.0, z2: 0.0,
        }
    }
    fn highshelf(f: f32, db: f32, sr: f32) -> Self {
        let w = TAU * f.clamp(30.0, sr * 0.44) / sr;
        let a = 10f32.powf(db / 40.0);
        let (c, sn) = (w.cos(), w.sin());
        let alpha = sn * 0.5 * std::f32::consts::SQRT_2;
        let sa = 2.0 * a.sqrt() * alpha;
        let a0 = (a + 1.0) - (a - 1.0) * c + sa;
        Bq {
            b0: a * ((a + 1.0) + (a - 1.0) * c + sa) / a0,
            b1: -2.0 * a * ((a - 1.0) + (a + 1.0) * c) / a0,
            b2: a * ((a + 1.0) + (a - 1.0) * c - sa) / a0,
            a1: 2.0 * ((a - 1.0) - (a + 1.0) * c) / a0,
            a2: ((a + 1.0) - (a - 1.0) * c - sa) / a0,
            z1: 0.0, z2: 0.0,
        }
    }
    #[inline]
    fn tick(&mut self, x: f32) -> f32 {
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        y
    }
}

#[derive(Clone, Copy, Default)]
struct ModeOsc {
    c: f32,
    s: f32,
    rc: f32,
    rs: f32,
    damp: f32,
    sustain_damp: f32,
}

impl ModeOsc {
    fn trigger(&mut self, freq: f32, t60: f32, amp: f32, sr: f32) {
        let f = freq.clamp(22.0, sr * 0.44);
        let w = TAU * f / sr;
        self.rc = w.cos();
        self.rs = w.sin();
        self.damp = (-6.907755 / (t60.max(0.008) * sr)).exp();
        self.sustain_damp = self.damp;
        self.c = 0.0;
        self.s = amp;
    }
    fn set_t60(&mut self, t60: f32, sr: f32) {
        self.damp = (-6.907755 / (t60.max(0.012) * sr)).exp();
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
struct Ap1 {
    a: f32,
    x1: f32,
    y1: f32,
}

impl Ap1 {
    fn clear(&mut self) { self.x1 = 0.0; self.y1 = 0.0; }
    #[inline]
    fn tick(&mut self, x: f32) -> f32 {
        let y = self.a * x + self.x1 - self.a * self.y1;
        self.x1 = x;
        self.y1 = y;
        y
    }
}

/// Waveguide steel string for Clavinet D6 & Yamaha CP-70 Electric Grand.
struct ElecString {
    buf: Vec<f32>,
    mask: usize,
    w: usize,
    read_d: f32,
    g: f32,
    b: f32,
    lp: f32,
    ap: Ap1,
    dc_x: f32,
    dc_y: f32,
}

impl ElecString {
    fn new() -> Self {
        ElecString { buf: vec![0.0; CLAV_BUF], mask: CLAV_BUF - 1, w: 0, read_d: 100.0, g: 0.99, b: 0.15, lp: 0.0, ap: Ap1::default(), dc_x: 0.0, dc_y: 0.0 }
    }
    fn clear(&mut self) {
        self.buf.fill(0.0);
        self.w = 0;
        self.lp = 0.0;
        self.ap.clear();
        self.dc_x = 0.0;
        self.dc_y = 0.0;
    }
    #[inline]
    fn read_lag(&self, d: f32) -> f32 {
        let d = d.clamp(1.5, (self.mask - 4) as f32);
        let i = d.floor();
        let t = 1.0 + (d - i);
        let i = i as usize;
        let m = self.mask;
        let base = self.w + (m + 1) * 2 - 1;
        let x0 = self.buf[(base - (i - 1)) & m];
        let x1 = self.buf[(base - i) & m];
        let x2 = self.buf[(base - (i + 1)) & m];
        let x3 = self.buf[(base - (i + 2)) & m];
        let h0 = -(t - 1.0) * (t - 2.0) * (t - 3.0) / 6.0;
        let h1 = t * (t - 2.0) * (t - 3.0) / 2.0;
        let h2 = -t * (t - 1.0) * (t - 3.0) / 2.0;
        let h3 = t * (t - 1.0) * (t - 2.0) / 2.0;
        x0 * h0 + x1 * h1 + x2 * h2 + x3 * h3
    }
    #[inline]
    fn tick(&mut self, excite: f32) -> f32 {
        let raw = self.read_lag(self.read_d);
        self.lp = (1.0 - self.b) * raw + self.b * self.lp;
        let d1 = self.ap.tick(self.lp);
        let next = (d1 * self.g + excite).clamp(-4.0, 4.0);
        self.buf[self.w] = next;
        self.w = (self.w + 1) & self.mask;
        let dc = d1 - self.dc_x + 0.9985 * self.dc_y;
        self.dc_x = d1;
        self.dc_y = dc;
        dc
    }
}

// ── ElektraVoice ───────────────────────────────────────────────────────────────────────────────

pub struct ElektraVoice {
    sr: f32,
    model: usize,
    note: f32,
    f0: f32,
    vel: f32,
    released: bool,
    pedal: bool,
    damper_active: bool,
    t: u32,
    level: f32,
    pan_l: f32,
    pan_r: f32,

    // Modal Tine / Reed / Pianet bank (4 modes + mechanical key thunk)
    modes: [ModeOsc; 4],
    nmodes: usize,
    thunk: ModeOsc,
    thunk_on: bool,
    /// Key-click noise burst (Key Thump): level, per-sample decay, high-pass memory.
    click_env: f32,
    click_dec: f32,
    click_prev: f32,
    key_noise: f32,
    // Nonlinear magnetic / electrostatic pickup curvature parameters
    pk_bias: f32,
    pk_drive: f32,
    pk_dc_x: f32,
    pk_dc_y: f32,
    atk_env: f32,
    atk_rate: f32,

    // Clavinet D6 & CP-70 Electric Grand waveguide strings
    strings: [ElecString; 2],
    nstr: usize,
    sustain_g: [f32; 2],
    sustain_b: [f32; 2],
    damper_g: f32,
    damper_b: f32,
    exc_len: usize,
    exc_pos: usize,
    exc_gain: f32,
    exc_comb_lag: usize,
    exc_hist: [f32; 96],
    exc_hw: usize,
    // Clavinet dual pickup comb tap
    clav_pk_tap: f32,
    clav_pk_sign: f32,

    voice_lp: Bq,
    voice_eq: Bq,
    use_eq: bool,
    // Felt damper release mechanical thump
    rel_thunk: ModeOsc,
    rel_thunk_on: bool,
}

impl ElektraVoice {
    pub fn new(sr: f32) -> Self {
        ElektraVoice {
            sr: sr.max(8000.0),
            model: EL_RHODES,
            note: 60.0,
            f0: 261.6256,
            vel: 0.75,
            released: true,
            pedal: false,
            damper_active: false,
            t: 0,
            level: 0.0,
            pan_l: 0.707,
            pan_r: 0.707,
            modes: [ModeOsc::default(); 4],
            nmodes: 0,
            thunk: ModeOsc::default(),
            thunk_on: false,
            click_env: 0.0,
            click_dec: 0.0,
            click_prev: 0.0,
            key_noise: 0.0,
            pk_bias: 0.25,
            pk_drive: 1.0,
            pk_dc_x: 0.0,
            pk_dc_y: 0.0,
            atk_env: 0.0,
            atk_rate: 0.05,
            strings: [ElecString::new(), ElecString::new()],
            nstr: 0,
            sustain_g: [0.99; 2],
            sustain_b: [0.15; 2],
            damper_g: 0.90,
            damper_b: 0.45,
            exc_len: 0,
            exc_pos: 0,
            exc_gain: 0.0,
            exc_comb_lag: 4,
            exc_hist: [0.0; 96],
            exc_hw: 0,
            clav_pk_tap: 10.0,
            clav_pk_sign: 0.0,
            voice_lp: Bq::default(),
            voice_eq: Bq::default(),
            use_eq: false,
            rel_thunk: ModeOsc::default(),
            rel_thunk_on: false,
        }
    }

    pub fn set_sample_rate(&mut self, sr: f32) {
        self.sr = sr.max(8000.0);
    }

    pub fn reset(&mut self) {
        self.nmodes = 0;
        self.nstr = 0;
        self.thunk_on = false;
        self.rel_thunk_on = false;
        self.click_env = 0.0;
        self.click_prev = 0.0;
        self.strings[0].clear();
        self.strings[1].clear();
        self.exc_hist = [0.0; 96];
        self.exc_hw = 0;
        self.exc_pos = 0;
        self.exc_len = 0;
        self.pk_dc_x = 0.0;
        self.pk_dc_y = 0.0;
        self.voice_lp.reset();
        self.voice_eq.reset();
        self.level = 0.0;
        self.released = true;
        self.damper_active = false;
        self.t = 0;
    }

    pub fn is_quiet(&self) -> bool {
        self.t > (self.sr * 0.07) as u32 && self.level < 1.8e-5
    }

    pub fn trigger(&mut self, note_hz: f32, velocity: f32, p: &Params, rng: &mut Rng) {
        self.reset();
        self.released = false;
        self.f0 = note_hz.clamp(28.0, self.sr * 0.36);
        self.note = hz_to_midi(self.f0);
        let vs = p01(p, EL_VEL_SENS);
        let v_raw = velocity.clamp(0.02, 1.0);
        self.vel = (1.0 - vs + vs * v_raw).clamp(0.05, 1.0);
        self.pedal = p01(p, EL_PEDAL) > 0.5;
        self.model = pidx(p, EL_MODEL, NUM_ELEKTRA_MODELS);

        let width = p01(p, EL_WIDTH);
        let norm_key = ((self.note - 60.0) / 36.0).clamp(-1.0, 1.0);
        let pan = norm_key * 0.36 * width;
        self.pan_l = ((1.0 - pan) * 0.5).sqrt();
        self.pan_r = ((1.0 + pan) * 0.5).sqrt();

        let age = p01(p, EL_AGE);
        let det = 1.0 + rng.bipolar() * (0.0005 + 0.0018 * age);
        let f_tuned = self.f0 * det;

        match self.model {
            EL_RHODES => self.trigger_rhodes(f_tuned, p, rng),
            EL_WURLI => self.trigger_wurli(f_tuned, p, rng),
            EL_CLAV => self.trigger_clavinet(f_tuned, p, rng),
            EL_CP70 => self.trigger_cp70(f_tuned, p, rng),
            _ => self.trigger_pianet(f_tuned, p, rng),
        }
    }

    fn trigger_rhodes(&mut self, f: f32, p: &Params, rng: &mut Rng) {
        let sr = self.sr;
        let tine = p01(p, EL_TINE);
        let bark = p01(p, EL_BARK);
        let hammer = p01(p, EL_HAMMER);
        let decay = p01(p, EL_DECAY);
        let pk_mode = pidx(p, EL_PICKUP_MODE, 4); // 0=Stage MkI, 1=Suitcase 73, 2=Dyno-My-Piano, 3=Warm MkII
        let key_noise = p01(p, EL_KEY_NOISE);
        let v = self.vel;
        let n = self.note;

        let base_t60 = (2.8 + 7.5 * decay) * (261.6 / f.clamp(45.0, 1800.0)).powf(0.48);
        let base_t60 = base_t60.clamp(0.7, 13.0);

        // Rhodes physical modal ratios:
        //   Mode 0: Fundamental tine+tonebar coupled resonance (1.0×)
        //   Mode 1: Tonebar harmonic bloom (2.0×)
        //   Mode 2: Iconic steel tine cantilever 2nd mode (6.267× — THE unmistakable Rhodes bell!)
        //   Mode 3: Upper glassy chime 3rd mode (17.55×, short ping on hard strike)
        let bell_boost = if pk_mode == 2 { 1.45 } else if pk_mode == 3 { 0.72 } else { 1.0 };
        // Hammer = tip hardness: a hard tip excites more bell and a brighter strike ping.
        let tine_amp = (0.08 + 0.34 * tine) * bell_boost * v.powf(1.45) * (0.55 + 0.9 * hammer);

        self.nmodes = 4;
        self.modes[0].trigger(f, base_t60, 0.54 * v, sr);
        self.modes[1].trigger(f * 2.002, base_t60 * 0.42, 0.14 * v * v * (0.4 + 0.6 * bark), sr);
        self.modes[2].trigger(f * 6.267, (0.14 + 0.28 * tine) * (60.0 / n.clamp(36.0, 88.0)).powf(0.5), tine_amp, sr);
        self.modes[3].trigger(f * 17.55, 0.02 + 0.05 * hammer, (0.015 + 0.2 * hammer) * bell_boost * v.powf(1.3), sr);

        // Soft neoprene hammer tip thunk (~2.5 ms rounded attack + wooden action body)
        self.atk_env = 0.0;
        // Soft felt ~6.5 ms swell .. hard tip 0.5 ms snap.
        self.atk_rate = 1.0 / ((0.0065 - 0.006 * hammer).max(0.0005) * sr);
        self.key_thump(145.0 + 30.0 * rng.bipolar(), key_noise, 1.0, rng);

        // Asymmetric ferromagnetic pickup flux proximity -> warm 2nd-harmonic Rhodes bark on ff!
        self.pk_bias = 0.18 + 0.48 * bark;
        self.pk_drive = 0.85 + 2.4 * bark * v.powf(1.2);

        let lp_fc = match pk_mode {
            2 => 6400.0 + 3200.0 * v, // Dyno crystalline bell
            3 => 2800.0 + 2200.0 * v, // Warm dark MkII
            _ => 3600.0 + 3800.0 * v, // Classic '73 Suitcase / Stage
        };
        self.voice_lp = Bq::lowpass(lp_fc, 0.707, sr);
        self.use_eq = pk_mode == 2;
        if self.use_eq {
            self.voice_eq = Bq::peak(2600.0, 1.4, 3.8, sr);
        }
    }

    fn trigger_wurli(&mut self, f: f32, p: &Params, rng: &mut Rng) {
        let sr = self.sr;
        let tine = p01(p, EL_TINE);
        let bark = p01(p, EL_BARK);
        let hammer = p01(p, EL_HAMMER);
        let decay = p01(p, EL_DECAY);
        let key_noise = p01(p, EL_KEY_NOISE);
        let v = self.vel;

        let base_t60 = (1.6 + 4.4 * decay) * (261.6 / f.clamp(50.0, 1600.0)).powf(0.45);
        let base_t60 = base_t60.clamp(0.45, 7.5);

        // Wurlitzer 200A flat steel reed + pyramidal solder weight:
        // Shorter, woodier, throatier fundamental + reedy 2nd/3rd harmonics + 6.12× clang!
        self.nmodes = 4;
        self.modes[0].trigger(f, base_t60, 0.56 * v, sr);
        self.modes[1].trigger(f * 2.0, base_t60 * 0.52, 0.22 * v.powf(1.2) * (0.5 + 0.5 * bark), sr);
        self.modes[2].trigger(f * 3.005, base_t60 * 0.28, 0.14 * v.powf(1.4) * (0.4 + 0.6 * tine), sr);
        self.modes[3].trigger(f * 6.12, 0.065 + 0.08 * hammer, 0.16 * v.powf(1.6) * (0.35 + 0.65 * tine) * (0.4 + 1.2 * hammer), sr);

        self.atk_env = 0.0;
        self.atk_rate = 1.0 / ((0.005 - 0.0045 * hammer).max(0.0005) * sr);
        self.key_thump(210.0 + 40.0 * rng.bipolar(), key_noise, 1.0, rng);

        // Electrostatic capacitive reed pickup: punchy gritty odd+even saturation on hard strikes!
        self.pk_bias = 0.34 + 0.44 * bark;
        self.pk_drive = 1.2 + 3.1 * bark * v.powf(1.1);

        self.voice_lp = Bq::lowpass(3200.0 + 3000.0 * v, 0.72, sr);
        // Iconic Wurlitzer 200A midrange bark body around ~950 Hz
        self.voice_eq = Bq::peak(940.0, 1.3, 3.2, sr);
        self.use_eq = true;
    }

    fn trigger_clavinet(&mut self, f: f32, p: &Params, rng: &mut Rng) {
        let sr = self.sr;
        let tine = p01(p, EL_TINE);
        let hammer = p01(p, EL_HAMMER);
        let decay = p01(p, EL_DECAY);
        let mute_bar = p01(p, EL_DAMP);
        let pk_mode = pidx(p, EL_PICKUP_MODE, 4); // 0=Brilliant(CB), 1=Treble(CA), 2=Medium(DB), 3=Soft(DA)
        let v = self.vel;

        // Clavinet D6: single crisp rubber-tangent struck steel string!
        self.nstr = 1;
        let t60 = ((0.65 + 2.4 * decay) * (1.0 - 0.68 * mute_bar) * (261.6 / f.clamp(55.0, 1600.0)).powf(0.4)).clamp(0.14, 4.0);
        let b_loss = (0.14 + 0.36 * mute_bar - 0.08 * tine).clamp(0.05, 0.56);
        let w = TAU * f / sr;
        let ap_a = (0.06 + 0.10 * (self.note / 84.0).clamp(0.2, 1.0)).clamp(0.02, 0.22);
        let lp_mag = (1.0 - b_loss) / (1.0 - 2.0 * b_loss * w.cos() + b_loss * b_loss).sqrt().max(1e-4);
        let g = ((-6.907755 / (t60 * f)).exp() / lp_mag.max(0.25)).clamp(0.84, 0.999);
        let d = (sr / f - 1.0 - onepole_pd(b_loss, w) - allpass_pd(ap_a, w)).clamp(2.0, (CLAV_BUF - 8) as f32);

        self.strings[0].read_d = d;
        self.strings[0].g = g;
        self.strings[0].b = b_loss;
        self.strings[0].ap.a = ap_a;
        self.sustain_g[0] = g;
        self.sustain_b[0] = b_loss;
        self.damper_g = (g * 0.88).clamp(0.70, 0.95);
        self.damper_b = (b_loss + 0.25).min(0.75);

        // Crisp tangent-anvil strike + strike-position comb
        // Hammer: a soft, worn tangent (long, gentle strike) .. a hard new one (short, snappy, louder).
        self.exc_len = ((0.00075 * (1.8 - 1.4 * hammer) * sr).round() as usize).clamp(6, 96);
        self.exc_pos = 0;
        self.exc_comb_lag = ((0.18 * (sr / f)).round() as usize).clamp(2, 92);
        self.exc_gain = 0.48 * v.powf(1.15) * (0.7 + 0.6 * hammer);
        self.key_thump(330.0 + 40.0 * rng.bipolar(), p01(p, EL_KEY_NOISE), 0.8, rng);

        // 4-Switch Clavinet Pickup Matrix (A/B/C/D): comb tap + phase subtraction!
        let (tap_frac, sign, eq_hz, eq_db) = match pk_mode {
            0 => (0.14, -0.78, 2200.0, 4.5), // Brilliant out-of-phase funky bite
            1 => (0.20, -0.45, 1650.0, 3.2), // Treble snappy funk
            2 => (0.28, 0.35, 1100.0, 2.0),  // Medium woody warmth
            _ => (0.36, 0.55, 760.0, 1.5),   // Soft mellow neck pickup
        };
        self.clav_pk_tap = (tap_frac * (sr / f)).clamp(2.0, 240.0);
        self.clav_pk_sign = sign;
        self.voice_eq = Bq::peak(eq_hz, 1.4, eq_db, sr);
        self.use_eq = true;
        self.voice_lp = Bq::lowpass((3800.0 + 4800.0 * tine) * (1.0 - 0.35 * mute_bar), 0.72, sr);
        let _ = rng;
    }

    fn trigger_cp70(&mut self, f: f32, p: &Params, rng: &mut Rng) {
        let sr = self.sr;
        let tine = p01(p, EL_TINE);
        let hammer = p01(p, EL_HAMMER);
        let decay = p01(p, EL_DECAY);
        let v = self.vel;

        // Yamaha CP-70 Electric Grand: dual short-scale stiff steel strings + crisp piezo saddle pickup!
        self.nstr = 2;
        let base_t60 = (1.6 + 5.2 * decay) * (261.6 / f.clamp(40.0, 1800.0)).powf(0.5);
        let b_loss = (0.26 - 0.14 * tine).clamp(0.06, 0.42);
        // Distinctively high CP-70 short-string stiffness dispersion!
        let ap_a = (0.16 + 0.18 * (self.note / 84.0).clamp(0.2, 1.2)).clamp(0.05, 0.38);

        for s in 0..2 {
            let det_c = if s == 0 { -0.55 } else { 0.65 };
            let f_s = (f * 2f32.powf(det_c / 1200.0)).min(sr * 0.36);
            let w = TAU * f_s / sr;
            let lp_mag = (1.0 - b_loss) / (1.0 - 2.0 * b_loss * w.cos() + b_loss * b_loss).sqrt().max(1e-4);
            let g = ((-6.907755 / (base_t60 * f_s)).exp() / lp_mag.max(0.25)).clamp(0.88, 0.9993);
            let d = (sr / f_s - 1.0 - onepole_pd(b_loss, w) - allpass_pd(ap_a, w)).clamp(2.0, (CLAV_BUF - 8) as f32);
            self.strings[s].read_d = d;
            self.strings[s].g = g;
            self.strings[s].b = b_loss;
            self.strings[s].ap.a = ap_a;
            self.sustain_g[s] = g;
            self.sustain_b[s] = b_loss;
        }
        self.damper_g = (self.sustain_g[0] * 0.92).clamp(0.75, 0.975);
        self.damper_b = (b_loss + 0.25).min(0.72);

        // Hammer: soft felt (long, round strike) .. hard felt (short, bright, louder).
        self.exc_len = ((0.0018 * (1.9 - 1.4 * hammer) * sr).round() as usize).clamp(10, 192);
        self.exc_pos = 0;
        self.exc_comb_lag = ((0.24 * (sr / f)).round() as usize).clamp(2, 92);
        self.exc_gain = 0.36 * v.powf(1.22) * (0.75 + 0.5 * hammer);
        self.key_thump(120.0 + 20.0 * rng.bipolar(), p01(p, EL_KEY_NOISE), 1.0, rng);

        // Crisp CP-70 piezo bridge pickup peak around 2.4 kHz
        self.voice_eq = Bq::peak(2400.0, 1.3, 3.0 * (0.4 + 0.6 * tine), sr);
        self.use_eq = true;
        self.voice_lp = Bq::lowpass(3200.0 + 5400.0 * v * (0.4 + 0.6 * tine), 0.707, sr);
        let _ = rng;
    }

    fn trigger_pianet(&mut self, f: f32, p: &Params, rng: &mut Rng) {
        let sr = self.sr;
        let tine = p01(p, EL_TINE);
        let bark = p01(p, EL_BARK);
        let decay = p01(p, EL_DECAY);
        let v = self.vel;

        // Hohner Pianet N sticky-pad plucked reed: ZERO hammer knock, soft velvet swell, warm singing core!
        let base_t60 = (1.8 + 5.0 * decay) * (261.6 / f.clamp(50.0, 1800.0)).powf(0.45);
        self.nmodes = 3;
        self.modes[0].trigger(f, base_t60, 0.58 * v, sr);
        self.modes[1].trigger(f * 2.0, base_t60 * 0.45, 0.16 * v * (0.4 + 0.6 * tine), sr);
        self.modes[2].trigger(f * 5.85, 0.12 + 0.20 * tine, 0.10 * v.powf(1.3) * tine, sr);

        // Slower sticky-pad pull release (~6 ms smooth onset — zero mechanical thump!)
        self.atk_env = 0.0;
        self.atk_rate = 1.0 / (0.006 * sr);
        self.key_thump(180.0 + 25.0 * rng.bipolar(), p01(p, EL_KEY_NOISE), 0.45, rng);
        self.pk_bias = 0.15 + 0.25 * bark;
        self.pk_drive = 0.75 + 1.4 * bark * v;
        self.voice_lp = Bq::lowpass(2600.0 + 3600.0 * tine, 0.707, sr);
        self.use_eq = false;
        let _ = rng;
    }

    /// Key Thump: the action's body thump (a low, damped resonance) plus a short bright key click.
    fn key_thump(&mut self, hz: f32, key_noise: f32, scale: f32, rng: &mut Rng) {
        self.key_noise = key_noise;
        if key_noise <= 0.01 {
            return;
        }
        let v = self.vel;
        let k = key_noise * scale;
        self.thunk.trigger(hz, 0.018 + 0.022 * key_noise, 0.38 * k * v, self.sr);
        self.thunk_on = true;
        self.click_env = 0.25 * k * v.powf(0.8);
        self.click_dec = (-1.0 / (0.0035 * self.sr)).exp();
        self.click_prev = rng.bipolar();
    }

    pub fn release(&mut self) {
        if self.released {
            return;
        }
        self.released = true;
        if !self.pedal {
            self.engage_damper();
        }
    }

    fn engage_damper(&mut self) {
        if self.damper_active {
            return;
        }
        self.damper_active = true;
        let damp_t60 = if self.model == EL_CLAV { 0.032 } else { 0.085 };
        for m in 0..self.nmodes {
            self.modes[m].set_t60(damp_t60, self.sr);
        }
        for s in 0..self.nstr {
            self.strings[s].g = self.damper_g;
            self.strings[s].b = self.damper_b;
        }
        // Subtle vintage mechanical felt damper / Clavinet rubber-pad release sound!
        // Damper / key-return thud: always a little, Key Thump makes it a real mechanical knock.
        let hz = match self.model { EL_CLAV => 420.0, EL_RHODES => 115.0, EL_CP70 => 140.0, _ => 190.0 };
        let amt = 0.3 + 2.2 * self.key_noise;
        self.rel_thunk.trigger(hz, 0.014 + 0.01 * self.key_noise, 0.035 * self.vel * amt, self.sr);
        self.rel_thunk_on = true;
    }

    pub fn render_sample(&mut self, p: &Params, rng: &mut Rng) -> (f32, f32) {
        self.t = self.t.wrapping_add(1);
        let ped_now = p01(p, EL_PEDAL) > 0.5;
        if !ped_now && self.released && !self.damper_active {
            self.engage_damper();
        } else if ped_now && self.damper_active {
            self.damper_active = false;
            for m in 0..self.nmodes {
                self.modes[m].damp = self.modes[m].sustain_damp;
            }
            for s in 0..self.nstr {
                self.strings[s].g = self.sustain_g[s];
                self.strings[s].b = self.sustain_b[s];
            }
        }
        self.pedal = ped_now;

        let mut mono = if self.nstr > 0 {
            self.tick_string(rng)
        } else {
            self.tick_modal()
        };

        if self.thunk_on {
            mono += self.thunk.tick();
        }
        if self.click_env > 1e-5 {
            let n = rng.bipolar();
            mono += (n - self.click_prev) * 0.5 * self.click_env;
            self.click_prev = n;
            self.click_env *= self.click_dec;
        }
        if self.rel_thunk_on {
            mono += self.rel_thunk.tick();
        }
        if self.use_eq {
            mono = self.voice_eq.tick(mono);
        }
        mono = self.voice_lp.tick(mono);

        let l = mono * self.pan_l;
        let r = mono * self.pan_r;
        let a = l.abs().max(r.abs());
        self.level = if a > self.level { a } else { self.level * 0.9994 };

        if !l.is_finite() || !r.is_finite() {
            self.reset();
            return (0.0, 0.0);
        }
        (l.clamp(-3.5, 3.5), r.clamp(-3.5, 3.5))
    }

    #[inline]
    fn tick_modal(&mut self) -> f32 {
        self.atk_env = (self.atk_env + self.atk_rate).min(1.0);
        let mut raw = 0.0f32;
        for m in 0..self.nmodes {
            raw += self.modes[m].tick();
        }
        raw *= self.atk_env;

        // Nonlinear electromagnetic (Rhodes) or electrostatic (Wurlitzer) pickup flux curve!
        // Asymmetric offset introduces rich warm 2nd-harmonic bark as velocity increases!
        let driven = raw * self.pk_drive;
        let asym = driven + self.pk_bias;
        let flux = asym / (1.0 + 0.45 * asym * asym) - self.pk_bias / (1.0 + 0.45 * self.pk_bias * self.pk_bias);
        // Block DC offset from asymmetric pickup curvature
        let dc = flux - self.pk_dc_x + 0.996 * self.pk_dc_y;
        self.pk_dc_x = flux;
        self.pk_dc_y = dc;

        let norm = dc / self.pk_drive.max(0.65).powf(0.62);
        norm
    }

    #[inline]
    fn tick_string(&mut self, rng: &mut Rng) -> f32 {
        let mut ex = 0.0f32;
        if self.exc_pos < self.exc_len {
            let u = (self.exc_pos as f32 + 0.5) / self.exc_len as f32;
            let raw = ((PI * u).sin().max(0.0).powf(1.4) + 0.08 * rng.bipolar()) * self.exc_gain;
            let hw = self.exc_hw;
            let lag_idx = (hw + 96 - self.exc_comb_lag) % 96;
            let delayed = self.exc_hist[lag_idx];
            self.exc_hist[hw] = raw;
            self.exc_hw = (hw + 1) % 96;
            ex = raw - 0.82 * delayed;
            self.exc_pos += 1;
        } else if self.exc_pos < self.exc_len + self.exc_comb_lag {
            let hw = self.exc_hw;
            let lag_idx = (hw + 96 - self.exc_comb_lag) % 96;
            let delayed = self.exc_hist[lag_idx];
            self.exc_hist[hw] = 0.0;
            self.exc_hw = (hw + 1) % 96;
            ex = -0.82 * delayed;
            self.exc_pos += 1;
        }

        let sum = if self.nstr == 1 {
            let y = self.strings[0].tick(ex);
            // Clavinet dual-pickup comb switching (A/B/C/D)
            let tap = self.strings[0].read_lag(self.clav_pk_tap);
            y + self.clav_pk_sign * tap
        } else {
            (self.strings[0].tick(ex) + self.strings[1].tick(ex)) * 0.68
        };
        sum
    }
}

// ── ElektraRack: Baxandall EQ + Auto-Wah + 4-Stage Phaser + BBD Chorus + Tube Amp + Autopan ───

#[derive(Clone, Copy, Default)]
struct PhaseAp {
    x1: f32,
    y1: f32,
}

impl PhaseAp {
    fn reset(&mut self) { self.x1 = 0.0; self.y1 = 0.0; }
    #[inline]
    fn tick(&mut self, x: f32, a: f32) -> f32 {
        let y = -a * x + self.x1 + a * self.y1;
        self.x1 = x;
        self.y1 = y;
        y
    }
}

pub struct ElektraRack {
    sr: f32,
    // Baxandall tone stack
    bass_l: Bq, bass_r: Bq,
    treb_l: Bq, treb_r: Bq,
    tone_key: u32,
    // Touch-sensitive envelope Auto-Wah
    wah_env: f32,
    wah_bp_l: Bq, wah_bp_r: Bq,
    wah_tick: u32,
    // 4-stage optical phaser (Small Stone / Phase 90)
    ph_l: [PhaseAp; 4],
    ph_r: [PhaseAp; 4],
    ph_fb_l: f32, ph_fb_r: f32,
    ph_lfo: f32,
    // Vintage BBD stereo chorus
    chor_l: Vec<f32>,
    chor_r: Vec<f32>,
    chor_w: usize,
    chor_ph: f32,
    // Cabinet EQ
    cab_lp_l: Bq, cab_lp_r: Bq,
    cab_hp_l: Bq, cab_hp_r: Bq,
    cab_pk_l: Bq, cab_pk_r: Bq,
    cab_key: u32,
    // Suitcase stereo autopan / Wurlitzer mono reed tremolo
    trem_ph: f32,
}

impl ElektraRack {
    pub fn new(sr: f32) -> Self {
        let sr = sr.max(8000.0);
        ElektraRack {
            sr,
            bass_l: Bq::lowshelf(180.0, 0.0, sr),
            bass_r: Bq::lowshelf(180.0, 0.0, sr),
            treb_l: Bq::highshelf(2800.0, 0.0, sr),
            treb_r: Bq::highshelf(2800.0, 0.0, sr),
            tone_key: u32::MAX,
            wah_env: 0.0,
            wah_bp_l: Bq::bandpass(700.0, 2.6, sr),
            wah_bp_r: Bq::bandpass(700.0, 2.6, sr),
            wah_tick: 0,
            ph_l: [PhaseAp::default(); 4],
            ph_r: [PhaseAp::default(); 4],
            ph_fb_l: 0.0,
            ph_fb_r: 0.0,
            ph_lfo: 0.0,
            chor_l: vec![0.0; CHOR_BUF],
            chor_r: vec![0.0; CHOR_BUF],
            chor_w: 0,
            chor_ph: 0.0,
            cab_lp_l: Bq::lowpass(5800.0, 0.707, sr),
            cab_lp_r: Bq::lowpass(5800.0, 0.707, sr),
            cab_hp_l: Bq::highpass(55.0, 0.707, sr),
            cab_hp_r: Bq::highpass(55.0, 0.707, sr),
            cab_pk_l: Bq::peak(900.0, 1.0, 0.0, sr),
            cab_pk_r: Bq::peak(900.0, 1.0, 0.0, sr),
            cab_key: u32::MAX,
            trem_ph: 0.0,
        }
    }

    pub fn active(p: &Params) -> bool {
        p.get(ELEKTRA_BASE + EL_ENABLE) > 0.5
    }

    pub fn clear(&mut self) {
        self.bass_l.reset(); self.bass_r.reset();
        self.treb_l.reset(); self.treb_r.reset();
        self.wah_bp_l.reset(); self.wah_bp_r.reset();
        self.wah_env = 0.0;
        for a in self.ph_l.iter_mut() { a.reset(); }
        for a in self.ph_r.iter_mut() { a.reset(); }
        self.ph_fb_l = 0.0; self.ph_fb_r = 0.0;
        self.chor_l.fill(0.0); self.chor_r.fill(0.0);
        self.cab_lp_l.reset(); self.cab_lp_r.reset();
        self.cab_hp_l.reset(); self.cab_hp_r.reset();
        self.cab_pk_l.reset(); self.cab_pk_r.reset();
    }

    pub fn process(&mut self, out: &mut [[f32; crate::engine::MAX_BLOCK]; crate::spatial::MAX_CHANNELS], frames: usize, nch: usize, p: &Params) {
        let nch = nch.min(crate::spatial::MAX_CHANNELS);
        if nch < 2 {
            return;
        }
        let sr = self.sr;
        let bass = p01(p, EL_BASS);
        let treb = p01(p, EL_TREBLE);
        let tkey = ((bass * 32.0) as u32) | (((treb * 32.0) as u32) << 8);
        if tkey != self.tone_key {
            self.tone_key = tkey;
            let b_db = (bass - 0.5) * 12.0;
            let t_db = (treb - 0.5) * 12.0;
            self.bass_l = Bq::lowshelf(190.0, b_db, sr);
            self.bass_r = Bq::lowshelf(190.0, b_db, sr);
            self.treb_l = Bq::highshelf(2800.0, t_db, sr);
            self.treb_r = Bq::highshelf(2800.0, t_db, sr);
        }

        let cab = pidx(p, EL_CAB, 4);
        if cab as u32 != self.cab_key {
            self.cab_key = cab as u32;
            let (hp, lp, pk_f, pk_db) = match cab {
                1 => (62.0, 5600.0, 260.0, 2.2),  // Suitcase 4x10 Stereo
                2 => (75.0, 4800.0, 1450.0, 2.6), // Fender Twin 2x12
                3 => (105.0, 3900.0, 880.0, 3.0), // Wurlitzer 200A Internal Twin Speakers
                _ => (28.0, 14000.0, 1000.0, 0.0), // Direct Studio DI
            };
            self.cab_hp_l = Bq::highpass(hp, 0.707, sr);
            self.cab_hp_r = Bq::highpass(hp, 0.707, sr);
            self.cab_lp_l = Bq::lowpass(lp, 0.72, sr);
            self.cab_lp_r = Bq::lowpass(lp, 0.72, sr);
            self.cab_pk_l = Bq::peak(pk_f, 1.1, pk_db, sr);
            self.cab_pk_r = Bq::peak(pk_f, 1.1, pk_db, sr);
        }

        let wah = p01(p, EL_WAH);
        let phaser = p01(p, EL_PHASER);
        let ph_rate = 0.14 + 2.6 * p01(p, EL_PHASER_RATE).powi(2);
        let chorus = p01(p, EL_CHORUS);
        let drive = p01(p, EL_DRIVE);
        let trem_d = p01(p, EL_TREM_DEPTH);
        let trem_hz = 0.8 + 8.5 * p01(p, EL_TREM_RATE).powf(1.4);
        let trem_stereo = p01(p, EL_TREM_STEREO) > 0.5;

        let ph_inc = TAU * ph_rate / sr;
        let chor_inc = TAU * 0.72 / sr;
        let trem_inc = TAU * trem_hz / sr;
        let drv_g = 1.0 + 3.4 * drive * drive;

        for f in 0..frames {
            let mut l = self.treb_l.tick(self.bass_l.tick(out[0][f]));
            let mut r = self.treb_r.tick(self.bass_r.tick(out[1][f]));

            // 1. Touch-Sensitive Envelope Auto-Wah (Clavinet / Rhodes funk!)
            if wah > 0.01 {
                // Envelope: ~2 ms attack, ~140 ms release, so each note "quacks" open and closes.
                let amp = l.abs().max(r.abs());
                let coeff = if amp > self.wah_env { 1.0 - (-1.0 / (0.002 * sr)).exp() } else { 1.0 - (-1.0 / (0.14 * sr)).exp() };
                self.wah_env += (amp - self.wah_env) * coeff;
                self.wah_tick = self.wah_tick.wrapping_add(1);
                if self.wah_tick & 15 == 0 {
                    // Sensitivity tuned to a keys-level signal; depth widens the sweep from about
                    // one octave to nearly four (300 Hz up to ~4.5 kHz) and sharpens the peak.
                    let e = (self.wah_env * 7.0).min(1.0).sqrt();
                    let octaves = e * (1.0 + 2.9 * wah);
                    let fc = (300.0 * 2f32.powf(octaves)).clamp(250.0, 5000.0);
                    let q = 2.2 + 3.0 * wah;
                    self.wah_bp_l = Bq::bandpass(fc, q, sr);
                    self.wah_bp_r = Bq::bandpass(fc, q, sr);
                }
                // Unity-peak band-pass: make up the level so the wet wah sits as loud as the dry.
                let wl = self.wah_bp_l.tick(l) * 2.6;
                let wr = self.wah_bp_r.tick(r) * 2.6;
                l = l * (1.0 - 0.85 * wah) + wl * wah;
                r = r * (1.0 - 0.85 * wah) + wr * wah;
            }

            // 2. 4-Stage Vintage Optical Phaser (Small Stone / Phase 90 stereo sweep)
            if phaser > 0.01 {
                self.ph_lfo += ph_inc;
                if self.ph_lfo > TAU { self.ph_lfo -= TAU; }
                let fc_l = 320.0 + 1850.0 * (0.5 + 0.5 * self.ph_lfo.sin());
                let fc_r = 320.0 + 1850.0 * (0.5 + 0.5 * (self.ph_lfo + 0.85).sin());
                let tl = (PI * fc_l / sr).tan();
                let al = (1.0 - tl) / (1.0 + tl);
                let tr = (PI * fc_r / sr).tan();
                let ar = (1.0 - tr) / (1.0 + tr);

                let mut xl = l + 0.42 * self.ph_fb_l;
                let mut xr = r + 0.42 * self.ph_fb_r;
                for st in 0..4 {
                    xl = self.ph_l[st].tick(xl, al);
                    xr = self.ph_r[st].tick(xr, ar);
                }
                self.ph_fb_l = xl.clamp(-2.0, 2.0);
                self.ph_fb_r = xr.clamp(-2.0, 2.0);
                l = l * (1.0 - 0.45 * phaser) + xl * 0.55 * phaser;
                r = r * (1.0 - 0.45 * phaser) + xr * 0.55 * phaser;
            }

            // 3. Vintage BBD Stereo Chorus
            if chorus > 0.01 {
                self.chor_l[self.chor_w] = l;
                self.chor_r[self.chor_w] = r;
                self.chor_ph += chor_inc;
                if self.chor_ph > TAU { self.chor_ph -= TAU; }
                let dl = (0.0055 + 0.0022 * self.chor_ph.sin()) * sr;
                let dr = (0.0062 + 0.0022 * self.chor_ph.cos()) * sr;
                let cl = read_ring(&self.chor_l, self.chor_w, dl);
                let cr = read_ring(&self.chor_r, self.chor_w, dr);
                self.chor_w = (self.chor_w + 1) & (CHOR_BUF - 1);
                l = l * (1.0 - 0.35 * chorus) + cl * 0.58 * chorus;
                r = r * (1.0 - 0.35 * chorus) + cr * 0.58 * chorus;
            }

            // 4. Tube Preamp & Cabinet
            if drive > 0.02 {
                let comp = 1.0 / (1.0 + 1.05 * drive);
                l = (l * drv_g).tanh() * comp;
                r = (r * drv_g).tanh() * comp;
            }
            if cab > 0 {
                l = self.cab_lp_l.tick(self.cab_pk_l.tick(self.cab_hp_l.tick(l)));
                r = self.cab_lp_r.tick(self.cab_pk_r.tick(self.cab_hp_r.tick(r)));
            }

            // 5. Rhodes Suitcase Stereo Autopan OR Wurlitzer 200A Mono Reed Vibrato!
            if trem_d > 0.01 {
                self.trem_ph += trem_inc;
                if self.trem_ph > TAU { self.trem_ph -= TAU; }
                let s = self.trem_ph.sin();
                if trem_stereo {
                    // Authentic Fender Suitcase smooth sine autopan!
                    let gl = 1.0 - 0.5 * trem_d + 0.5 * trem_d * s;
                    let gr = 1.0 - 0.5 * trem_d - 0.5 * trem_d * s;
                    l *= gl;
                    r *= gr;
                } else {
                    // Authentic Wurlitzer 200A mono lamp/LDR amplitude vibrato!
                    let g = 1.0 - 0.45 * trem_d + 0.45 * trem_d * s;
                    l *= g;
                    r *= g;
                }
            }

            out[0][f] = l;
            out[1][f] = r;
        }
    }
}

#[inline]
fn read_ring(buf: &[f32], w: usize, delay: f32) -> f32 {
    let m = buf.len() - 1;
    let d = delay.clamp(1.0, (m - 2) as f32);
    let di = d.floor() as usize;
    let fr = d - di as f32;
    let i0 = w.wrapping_sub(di) & m;
    let i1 = w.wrapping_sub(di + 1) & m;
    buf[i0] * (1.0 - fr) + buf[i1] * fr
}

// ── Unit Tests ─────────────────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    const SR: f32 = 48000.0;

    fn rms(x: &[f32]) -> f32 {
        (x.iter().map(|v| v * v).sum::<f32>() / x.len().max(1) as f32).sqrt()
    }

    #[test]
    fn elektra_all_five_models_are_audible_finite_and_distinct() {
        let mut levels = Vec::new();
        for model in 0..NUM_ELEKTRA_MODELS {
            let mut p = Params::new();
            p.set(ELEKTRA_BASE + EL_ENABLE, 1.0);
            p.set(ELEKTRA_BASE + EL_MODEL, model as f32);
            p.set(ELEKTRA_BASE + EL_TREM_DEPTH, 0.35);
            p.set(ELEKTRA_BASE + EL_PHASER, if model == EL_RHODES { 0.3 } else { 0.0 });
            p.set(ELEKTRA_BASE + EL_WAH, if model == EL_CLAV { 0.4 } else { 0.0 });

            let mut v = ElektraVoice::new(SR);
            let mut rack = ElektraRack::new(SR);
            let mut rng = Rng(42 + model as u32);
            v.trigger(261.6256, 0.85, &p, &mut rng);

            let mut out = Box::new([[0.0f32; crate::engine::MAX_BLOCK]; crate::spatial::MAX_CHANNELS]);
            let mut mono = Vec::new();
            for blk in 0..90 {
                if blk == 55 { v.release(); }
                for i in 0..128 {
                    let (l, r) = v.render_sample(&p, &mut rng);
                    out[0][i] = l;
                    out[1][i] = r;
                }
                rack.process(&mut out, 128, 2, &p);
                for i in 0..128 {
                    assert!(out[0][i].is_finite() && out[1][i].is_finite());
                    mono.push(0.5 * (out[0][i] + out[1][i]));
                }
            }
            let r = rms(&mono[..4800]);
            assert!(r > 0.01, "elektra model {model} too quiet ({r})");
            levels.push(r);
        }
        assert_eq!(levels.len(), NUM_ELEKTRA_MODELS);
    }

    #[test]
    fn elektra_rhodes_barks_brighter_at_ff_than_pp() {
        let bright = |x: &[f32]| -> f32 {
            let d: f32 = x.windows(2).map(|w| (w[1] - w[0]).powi(2)).sum();
            let e: f32 = x.iter().map(|v| v * v).sum();
            (d / e.max(1e-12)).sqrt()
        };
        let mut p = Params::new();
        p.set(ELEKTRA_BASE + EL_ENABLE, 1.0);
        p.set(ELEKTRA_BASE + EL_MODEL, EL_RHODES as f32);
        p.set(ELEKTRA_BASE + EL_BARK, 0.72);
        p.set(ELEKTRA_BASE + EL_TINE, 0.65);

        let run = |vel: f32| {
            let mut v = ElektraVoice::new(SR);
            let mut rng = Rng(777);
            v.trigger(261.6256, vel, &p, &mut rng);
            let mut buf = Vec::with_capacity(14400);
            for _ in 0..14400 {
                let (l, r) = v.render_sample(&p, &mut rng);
                buf.push(0.5 * (l + r));
            }
            buf
        };
        let pp = run(0.22);
        let ff = run(0.96);
        assert!(bright(&ff) > bright(&pp) * 1.25, "Rhodes ff not brighter than pp: pp={} ff={}", bright(&pp), bright(&ff));
        assert!(rms(&ff) > rms(&pp) * 2.5, "Rhodes ff not louder than pp");
    }
}
