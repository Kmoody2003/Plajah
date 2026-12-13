//! CLAVIS — flagship physically-modeled Acoustic Concert Pianos, Historical Clavier,
//! Cathedral & Baroque Pipe Organs, and Classic Tonewheel & Combo Organs.
//!
//! Three first-principles physical engines sharing zero-allocation per-voice state plus a
//! unified `ClavisRack` (partitioned Sitka spruce soundboard convolution via `BodyConv`,
//! 12-pitch-class sympathetic open-string harp, 12AX7 tube stage, scanner chorus, and a
//! true physical dual-rotor Rotary Speaker Leslie 122 cabinet):
//!
//!   0. **Acoustic Pianos & Clavier** (`CL_ENGINE = 0`, 9 models):
//!      - Concert Grand D (9-ft Steinway), Bösendorfer Imperial 290, Fazioli F308,
//!        Blüthner Aliquot Grand, 1790 Viennese Fortepiano, 1840 Romantic Érard Grand,
//!        Intimate Felt Upright, Flemish Double-Manual Harpsichord, Orchestral Celesta.
//!      - Stulov hysteretic felt-hammer collision (velocity-dependent contact time + strike-point
//!        comb cancellation at β ≈ 1/7.6 suppressing harsh 7th/8th partials + keybed wood thump).
//!      - Coupled 1/2/3-string choirs (monochord bass, bicord tenor, trichord mid/treble) with
//!        4-point Lagrange fractional delays, 2-stage stiffness dispersion allpasses (authentic
//!        piano inharmonicity B with exact phase-delay compensation), frequency-dependent steel
//!        losses, Weinreich yielding-bridge coupling (two-stage prompt → aftersound decay),
//!        duplex aliquot sparkle, and smooth high-treble modal-waveguide blending.
//!
//!   1. **Cathedral & Baroque Pipe Organs** (`CL_ENGINE = 1`, 6 voicings):
//!      - 9 independent physical stops (16', 5⅓', 8', 4', 2⅔', 2', 1⅗', 1⅓', 1') with authentic
//!        open-flue Diapason, stopped-pipe Bourdon/Gedackt, Baroque break-back Mixture IV,
//!        brassy 8' Posaune/Trumpet reed rank, and Voix Céleste beating rank.
//!      - Band-limited windchest edge-tone chiff transients, pallet speech envelopes, subtle
//!        windchest sag, European C/C♯ stereo facade panning, and Swell-box shutters.
//!
//!   2. **Tonewheel (Hammond B3/C3) & Combo Organs** (`CL_ENGINE = 2`, 6 voicings):
//!      - 9 physical drawbar tonewheels with authentic 91-wheel top/bottom foldback, 9-busbar
//!        key-click contact burst, 2nd/3rd harmonic percussion, plus Vox Continental and
//!        Farfisa Compact transistor formant modes, driving `ClavisRack`'s scanner chorus,
//!        12AX7 tube drive, and dual-rotor Leslie 122 Doppler cabinet.

use crate::bodyconv::{render_cloud, BodyConv, ModeCloud};
use crate::osc::Rng;
use crate::params::*;
use std::f32::consts::PI;

const TAU: f32 = 2.0 * PI;

pub const ENGINE_PIANO: usize = 0;
pub const ENGINE_PIPE: usize = 1;
pub const ENGINE_ORGAN: usize = 2;

pub const NUM_PIANO_MODELS: usize = 9;
pub const NUM_PIPE_MODELS: usize = 6;
pub const NUM_ORGAN_MODELS: usize = 6;

const MAX_STR: usize = 3;
const STR_BUF: usize = 4096; // covers A0 (27.5 Hz) up to 96 kHz
const EXC_HIST: usize = 256; // exact β strike-point comb lag all the way down to A0
const ROT_BUF: usize = 1024;
const CHOR_BUF: usize = 1024;
// 2048 samples (~42 ms @ 48 kHz): rich Sitka spruce soundboard body at 2x faster FFT headroom!
const BOARD_IR_LEN: usize = 2048;

#[inline]
fn p01(p: &Params, id: u32) -> f32 {
    p.get(CLAVIS_BASE + id).clamp(0.0, 1.0)
}

#[inline]
fn pidx(p: &Params, id: u32, n: usize) -> usize {
    (p.get(CLAVIS_BASE + id).round().max(0.0) as usize).min(n.saturating_sub(1))
}

#[inline]
fn midi_to_hz(n: f32) -> f32 {
    440.0 * 2f32.powf((n - 69.0) / 12.0)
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

// ── Building Blocks ────────────────────────────────────────────────────────────────────────────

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
    fn bandpass(f: f32, q: f32, sr: f32) -> Self {
        let w = TAU * f.clamp(25.0, sr * 0.44) / sr;
        let alpha = w.sin() / (2.0 * q.max(0.15));
        let a0 = 1.0 + alpha;
        Bq { b0: alpha / a0, b1: 0.0, b2: -alpha / a0, a1: -2.0 * w.cos() / a0, a2: (1.0 - alpha) / a0, z1: 0.0, z2: 0.0 }
    }
    fn lowpass(f: f32, q: f32, sr: f32) -> Self {
        let w = TAU * f.clamp(60.0, sr * 0.44) / sr;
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
    fn peak(f: f32, q: f32, db: f32, sr: f32) -> Self {
        let w = TAU * f.clamp(30.0, sr * 0.44) / sr;
        let a = 10f32.powf(db / 40.0);
        let alpha = w.sin() / (2.0 * q.max(0.2));
        let c = w.cos();
        let a0 = 1.0 + alpha / a;
        Bq { b0: (1.0 + alpha * a) / a0, b1: -2.0 * c / a0, b2: (1.0 - alpha * a) / a0, a1: -2.0 * c / a0, a2: (1.0 - alpha / a) / a0, z1: 0.0, z2: 0.0 }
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
struct Allpass1 {
    a: f32,
    x1: f32,
    y1: f32,
}

impl Allpass1 {
    fn clear(&mut self) {
        self.x1 = 0.0;
        self.y1 = 0.0;
    }
    #[inline]
    fn tick(&mut self, x: f32) -> f32 {
        let y = self.a * x + self.x1 - self.a * self.y1;
        self.x1 = x;
        self.y1 = y;
        y
    }
}

/// High-precision piano string waveguide with 4-point Lagrange fractional read,
/// 2-stage steel-wire stiffness dispersion allpass, fortissimo tension pitch-glide,
/// and frequency-dependent loss filter.
struct PianoString {
    buf: Vec<f32>,
    mask: usize,
    w: usize,
    read_d: f32,
    glide_amt: f32,
    glide_env: f32,
    glide_decay: f32,
    g: f32,
    b: f32,
    lp: f32,
    ap: [Allpass1; 2],
    dc_x: f32,
    dc_y: f32,
}

impl PianoString {
    fn new() -> Self {
        PianoString {
            buf: vec![0.0; STR_BUF],
            mask: STR_BUF - 1,
            w: 0,
            read_d: 100.0,
            glide_amt: 0.0,
            glide_env: 0.0,
            glide_decay: 0.999,
            g: 0.996,
            b: 0.15,
            lp: 0.0,
            ap: [Allpass1::default(); 2],
            dc_x: 0.0,
            dc_y: 0.0,
        }
    }
    fn clear(&mut self) {
        self.buf.fill(0.0);
        self.w = 0;
        self.glide_amt = 0.0;
        self.glide_env = 0.0;
        self.lp = 0.0;
        self.ap[0].clear();
        self.ap[1].clear();
        self.dc_x = 0.0;
        self.dc_y = 0.0;
    }
    #[inline]
    fn read_lagrange(&self, d: f32) -> f32 {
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
        let h3 = t * (t - 1.0) * (t - 2.0) / 6.0;
        x0 * h0 + x1 * h1 + x2 * h2 + x3 * h3
    }
    #[inline]
    fn tick(&mut self, excite: f32, bridge_fb: f32) -> f32 {
        // Real fortissimo bass-string tension modulation: hard strikes slightly stretch the wire
        // (+4..+10 cents) and settle organically back to fundamental over ~120 ms!
        let d_now = if self.glide_env > 1e-4 {
            let d = self.read_d * (1.0 - self.glide_amt * self.glide_env);
            self.glide_env *= self.glide_decay;
            d
        } else {
            self.read_d
        };
        let raw = self.read_lagrange(d_now);
        // Frequency-dependent steel-wire loss filter + 2-stage stiffness dispersion allpass
        self.lp = (1.0 - self.b) * raw + self.b * self.lp;
        let d1 = self.ap[0].tick(self.lp);
        let d2 = self.ap[1].tick(d1);
        // Keep feedback loop pure (NO in-loop highpass phase lead on low bass notes!);
        // DC-block only the output tap leaving the bridge.
        let next = (d2 * self.g + excite - bridge_fb).clamp(-4.0, 4.0);
        self.buf[self.w] = next;
        self.w = (self.w + 1) & self.mask;
        let dc = d2 - self.dc_x + 0.9985 * self.dc_y;
        self.dc_x = d2;
        self.dc_y = dc;
        dc
    }
}

/// Damped complex sinusoid resonator (for treble singing hybrid support, duplex aliquot,
/// celesta steel plates, and keybed wood thump).
#[derive(Clone, Copy, Default)]
struct SingMode {
    c: f32,
    s: f32,
    rc: f32,
    rs: f32,
    damp: f32,
    amp: f32,
}

impl SingMode {
    fn trigger(&mut self, freq: f32, t60: f32, amp: f32, sr: f32) {
        let f = freq.clamp(20.0, sr * 0.44);
        let w = TAU * f / sr;
        self.rc = w.cos();
        self.rs = w.sin();
        self.damp = (-6.907755 / (t60.max(0.008) * sr)).exp();
        self.c = 0.0;
        self.s = amp;
        self.amp = amp;
    }
    fn set_damp_t60(&mut self, t60: f32, sr: f32) {
        self.damp = (-6.907755 / (t60.max(0.015) * sr)).exp();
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

// ── Physical Piano Model Specifications ────────────────────────────────────────────────────────

struct PianoSpec {
    /// Strike point fraction β along string (Steinway ≈ 1/7.6 = 0.132 suppresses 7th/8th partial!)
    beta: f32,
    /// Base hammer contact duration scale (1.0 = Concert Grand wool, 0.55 = leather fortepiano, 1.75 = thick felt)
    contact_scale: f32,
    /// Base stiffness dispersion B scale (grand 9-ft = 1.0, shorter upright = 1.65)
    inharm_scale: f32,
    /// Base unison detune cents (trichord)
    unison_cents: f32,
    /// Weinreich bridge coupling strength (controls prompt-to-aftersound contrast!)
    bridge_eps: f32,
    /// Base T60 scale (Concert Grand 1.0, Bösendorfer 1.12, Fortepiano 0.52, Harpsichord 0.48)
    sustain_scale: f32,
    /// Base brightness (LP cutoff & string treble loss)
    bright_bias: f32,
    /// Soundboard warmth / low-belly weight
    warmth: f32,
    /// Special flags: 0=grand/upright, 1=aliquot 4th octave string, 2=harpsichord quill, 3=celesta steel plate
    kind: u8,
}

#[rustfmt::skip]
static PIANO_SPECS: [PianoSpec; NUM_PIANO_MODELS] = [
    // 0: 1926 Concert Grand D (9-ft Steinway) — rich balanced spruce singing tone
    PianoSpec { beta: 0.131, contact_scale: 1.00, inharm_scale: 1.00, unison_cents: 0.72, bridge_eps: 0.0042, sustain_scale: 1.05, bright_bias: 0.56, warmth: 1.05, kind: 0 },
    // 1: Bösendorfer Imperial 290 — dark velvet Viennese spruce, colossal bass authority
    PianoSpec { beta: 0.138, contact_scale: 1.12, inharm_scale: 0.88, unison_cents: 0.65, bridge_eps: 0.0048, sustain_scale: 1.18, bright_bias: 0.45, warmth: 1.24, kind: 0 },
    // 2: Fazioli F308 Italian Concert Grand — crystalline clarity & shimmering singing treble
    PianoSpec { beta: 0.125, contact_scale: 0.88, inharm_scale: 0.92, unison_cents: 0.58, bridge_eps: 0.0038, sustain_scale: 1.10, bright_bias: 0.68, warmth: 0.96, kind: 0 },
    // 3: Blüthner Aliquot Salon Grand — poetic 4th-string octave sympathetic glow
    PianoSpec { beta: 0.134, contact_scale: 1.06, inharm_scale: 0.98, unison_cents: 0.82, bridge_eps: 0.0044, sustain_scale: 1.08, bright_bias: 0.52, warmth: 1.10, kind: 1 },
    // 4: 1790 Viennese Fortepiano (Anton Walter) — crisp deer-leather hammers, transparent Classical decay
    PianoSpec { beta: 0.118, contact_scale: 0.68, inharm_scale: 0.78, unison_cents: 0.95, bridge_eps: 0.0062, sustain_scale: 0.52, bright_bias: 0.64, warmth: 0.88, kind: 0 },
    // 5: 1840 Romantic Salon Grand (Érard / Pleyel) — intimate singing Chopin transparency
    PianoSpec { beta: 0.130, contact_scale: 0.96, inharm_scale: 1.05, unison_cents: 0.88, bridge_eps: 0.0046, sustain_scale: 0.92, bright_bias: 0.54, warmth: 1.04, kind: 0 },
    // 6: Intimate Felt Upright — thick muffler felt, close wooden knock, dreamy warm dust
    PianoSpec { beta: 0.145, contact_scale: 1.85, inharm_scale: 1.55, unison_cents: 1.35, bridge_eps: 0.0052, sustain_scale: 0.76, bright_bias: 0.24, warmth: 1.18, kind: 0 },
    // 7: Flemish Double-Manual Harpsichord — crow-quill plucked 8'+8'+4' Baroque brilliance
    PianoSpec { beta: 0.095, contact_scale: 0.28, inharm_scale: 0.60, unison_cents: 1.10, bridge_eps: 0.0025, sustain_scale: 0.48, bright_bias: 0.88, warmth: 0.68, kind: 2 },
    // 8: Orchestral Celesta — felt-struck steel plates over birch resonators
    PianoSpec { beta: 0.150, contact_scale: 1.05, inharm_scale: 0.20, unison_cents: 0.30, bridge_eps: 0.0000, sustain_scale: 0.80, bright_bias: 0.62, warmth: 0.85, kind: 3 },
];

/// Harmonic ratios for the 9 physical drawbars / organ footages:
/// 16', 5⅓', 8', 4', 2⅔', 2', 1⅗', 1⅓', 1'
const ORGAN_RATIOS: [f32; 9] = [0.5, 1.5, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 8.0];

// ── ClavisVoice ────────────────────────────────────────────────────────────────────────────────

pub struct ClavisVoice {
    sr: f32,
    engine: usize,
    model: usize,
    note: f32,
    f0: f32,
    vel: f32,
    released: bool,
    pedal: bool,
    t: u32,
    rel_t: u32,
    level: f32,
    pan_l: f32,
    pan_r: f32,
    /// Mono bridge-force feed into `ClavisRack`'s Sitka spruce soundboard convolver & sympathetic harp.
    pub board_out: f32,
    /// In-model mics. The voiced tone is mostly the board's own radiation, so its lows leave
    /// from the board's two ends (taps 1 bass, 2 treble, by the note); the highs — hammer knock
    /// and string brightness — leave from the hammer line (taps 0 bass end, 3 treble end).
    /// Keeping the coherent lows where the soundboard convolution also radiates stops the two
    /// copies of the tone from comb-filtering against each other as the mic moves.
    pub mic_on: bool,
    mic_lp: f32,
    pub taps: [f32; crate::micfield::NTAP],

    // ── Piano / Clavier state ──
    strings: [PianoString; MAX_STR],
    nstr: usize,
    // Pre-computed velocity-dependent Stulov felt-hammer force pulse + agraffe comb delay!
    exc_len: usize,
    exc_comb_lag: usize,
    exc_pos: usize,
    exc_vel_gain: f32,
    exc_core_gain: f32,
    exc_pow: f32,
    exc_is_pluck: bool,
    exc_hist: [f32; EXC_HIST],
    exc_hw: usize,
    // Treble singing hybrid modes + duplex aliquot + keybed thump + hammer-shank knock + felt strike burst
    sing_modes: [SingMode; 4],
    nsing: usize,
    thump: SingMode,
    knock: SingMode,
    thump_on: bool,
    felt_env: f32,
    felt_decay: f32,
    felt_gain: f32,
    felt_bp: Bq,
    key_noise_amt: f32,
    voice_lp: Bq,
    damper_active: bool,
    damper_g: f32,
    damper_b: f32,
    sustain_g: [f32; MAX_STR],
    sustain_b: [f32; MAX_STR],
    bridge_eps: f32,
    str_last: [f32; MAX_STR],
    direct_mix: f32,
    board_send: f32,

    // ── Pipe Organ & Tonewheel/Combo Organ state ──
    phases: [f32; 9],
    phase_incs: [f32; 9],
    draw_gains: [f32; 9],
    celeste_ph: f32,
    celeste_inc: f32,
    celeste_gain: f32,
    reed_ph: f32,
    reed_inc: f32,
    reed_gain: f32,
    perc_ph: f32,
    perc_inc: f32,
    perc_env: f32,
    perc_decay: f32,
    perc_gain: f32,
    org_env: f32,
    org_atk: f32,
    org_rel: f32,
    chiff_env: f32,
    chiff_decay: f32,
    chiff_gain: f32,
    chiff_bp: Bq,
    click_samples: u32,
    click_bp: Bq,
    click_gain: f32,
    wind_sag: f32,
    pipe_lp: Bq,
    is_combo_vox: bool,
    is_combo_farfisa: bool,
    farfisa_f1: Bq,
    farfisa_f2: Bq,
    pipe_drift_ph: f32,
    pipe_drift_inc: f32,
}

impl ClavisVoice {
    pub fn new(sr: f32) -> Self {
        ClavisVoice {
            sr: sr.max(8000.0),
            engine: ENGINE_PIANO,
            model: 0,
            note: 60.0,
            f0: 261.6256,
            vel: 0.75,
            released: true,
            pedal: false,
            t: 0,
            rel_t: 0,
            level: 0.0,
            pan_l: 0.707,
            pan_r: 0.707,
            board_out: 0.0,
            mic_on: false,
            mic_lp: 0.0,
            taps: [0.0; crate::micfield::NTAP],
            strings: [PianoString::new(), PianoString::new(), PianoString::new()],
            nstr: 3,
            exc_len: 0,
            exc_comb_lag: 4,
            exc_pos: 0,
            exc_vel_gain: 0.0,
            exc_core_gain: 0.0,
            exc_pow: 2.0,
            exc_is_pluck: false,
            exc_hist: [0.0; EXC_HIST],
            exc_hw: 0,
            sing_modes: [SingMode::default(); 4],
            nsing: 0,
            thump: SingMode::default(),
            knock: SingMode::default(),
            thump_on: false,
            felt_env: 0.0,
            felt_decay: 0.96,
            felt_gain: 0.0,
            felt_bp: Bq::default(),
            key_noise_amt: 0.25,
            voice_lp: Bq::default(),
            damper_active: false,
            damper_g: 0.94,
            damper_b: 0.45,
            sustain_g: [0.996; MAX_STR],
            sustain_b: [0.15; MAX_STR],
            bridge_eps: 0.004,
            str_last: [0.0; MAX_STR],
            direct_mix: 0.55,
            board_send: 0.85,
            phases: [0.0; 9],
            phase_incs: [0.0; 9],
            draw_gains: [0.0; 9],
            celeste_ph: 0.0,
            celeste_inc: 0.0,
            celeste_gain: 0.0,
            reed_ph: 0.0,
            reed_inc: 0.0,
            reed_gain: 0.0,
            perc_ph: 0.0,
            perc_inc: 0.0,
            perc_env: 0.0,
            perc_decay: 0.999,
            perc_gain: 0.0,
            org_env: 0.0,
            org_atk: 0.01,
            org_rel: 0.01,
            chiff_env: 0.0,
            chiff_decay: 0.99,
            chiff_gain: 0.0,
            chiff_bp: Bq::default(),
            click_samples: 0,
            click_bp: Bq::default(),
            click_gain: 0.0,
            wind_sag: 0.0,
            pipe_lp: Bq::default(),
            is_combo_vox: false,
            is_combo_farfisa: false,
            farfisa_f1: Bq::default(),
            farfisa_f2: Bq::default(),
            pipe_drift_ph: 0.0,
            pipe_drift_inc: 0.0,
        }
    }

    pub fn set_sample_rate(&mut self, sr: f32) {
        self.sr = sr.max(8000.0);
    }

    pub fn reset(&mut self) {
        for s in self.strings.iter_mut() {
            s.clear();
        }
        self.exc_hist = [0.0; EXC_HIST];
        self.exc_hw = 0;
        self.exc_pos = 0;
        self.exc_len = 0;
        self.nsing = 0;
        self.thump_on = false;
        self.felt_env = 0.0;
        self.felt_gain = 0.0;
        self.felt_bp.reset();
        self.str_last = [0.0; MAX_STR];
        self.voice_lp.reset();
        self.pipe_lp.reset();
        self.chiff_bp.reset();
        self.click_bp.reset();
        self.farfisa_f1.reset();
        self.farfisa_f2.reset();
        self.org_env = 0.0;
        self.perc_env = 0.0;
        self.chiff_env = 0.0;
        self.click_samples = 0;
        self.board_out = 0.0;
        self.level = 0.0;
        self.released = true;
        self.damper_active = false;
        self.t = 0;
        self.rel_t = 0;
    }

    pub fn is_quiet(&self) -> bool {
        if self.engine == ENGINE_PIANO {
            let min_t = (self.sr * 0.08) as u32;
            return self.t > min_t && self.level < 1.8e-5;
        }
        self.released && self.org_env < 1.0e-4 && self.level < 1.8e-5
    }

    pub fn trigger(&mut self, note_hz: f32, velocity: f32, p: &Params, rng: &mut Rng) {
        self.reset();
        self.released = false;
        self.t = 0;
        self.rel_t = 0;
        self.f0 = note_hz.clamp(24.0, self.sr * 0.36);
        self.note = hz_to_midi(self.f0);
        let vs = p01(p, CL_VEL_SENS);
        let v_raw = velocity.clamp(0.02, 1.0);
        self.vel = (1.0 - vs + vs * v_raw).clamp(0.05, 1.0);
        self.pedal = p01(p, CL_PEDAL) > 0.5;
        self.engine = pidx(p, CL_ENGINE, 3);

        let width = p01(p, CL_WIDTH);
        match self.engine {
            ENGINE_PIANO => {
                self.model = pidx(p, CL_MODEL, NUM_PIANO_MODELS);
                // Concert Grand stereo perspective: low bass subtly left, treble subtly right!
                let norm_key = ((self.note - 60.0) / 36.0).clamp(-1.0, 1.0);
                let pan = norm_key * 0.52 * width;
                self.pan_l = ((1.0 - pan) * 0.5).sqrt();
                self.pan_r = ((1.0 + pan) * 0.5).sqrt();
                self.trigger_piano(p, rng);
            }
            ENGINE_PIPE => {
                self.model = pidx(p, CL_MODEL, NUM_PIPE_MODELS);
                // Authentic European C-side / C#-side divided organ windchest facade!
                let midi_i = self.note.round() as i32;
                let side = if (midi_i & 1) == 0 { -1.0 } else { 1.0 };
                let spread = (0.28 + 0.35 * ((self.note - 36.0) / 48.0).clamp(0.0, 1.0)) * width;
                let pan = (side * spread).clamp(-0.75, 0.75);
                self.pan_l = ((1.0 - pan) * 0.5).sqrt();
                self.pan_r = ((1.0 + pan) * 0.5).sqrt();
                self.trigger_pipe(p, rng);
            }
            _ => {
                self.model = pidx(p, CL_MODEL, NUM_ORGAN_MODELS);
                let pan = ((self.note - 60.0) / 48.0).clamp(-1.0, 1.0) * 0.16 * width;
                self.pan_l = ((1.0 - pan) * 0.5).sqrt();
                self.pan_r = ((1.0 + pan) * 0.5).sqrt();
                self.trigger_organ(p, rng);
            }
        }
    }

    fn trigger_piano(&mut self, p: &Params, rng: &mut Rng) {
        let sr = self.sr;
        let spec = &PIANO_SPECS[self.model];
        let hammer = p01(p, CL_HAMMER);
        let bright = (0.35 * spec.bright_bias + 0.65 * p01(p, CL_BRIGHTNESS)).clamp(0.05, 0.98);
        let decay_p = p01(p, CL_DECAY);
        let unison = p01(p, CL_UNISON);
        let inharm = p01(p, CL_INHARM) * spec.inharm_scale;
        let duplex = p01(p, CL_DUPLEX);
        let key_noise = p01(p, CL_KEY_NOISE);
        self.key_noise_amt = key_noise;
        let age = p01(p, CL_AGE);
        let lid = p01(p, CL_LID);
        let v = self.vel;
        let n = self.note;

        // Subtle concert Railsback stretch tuning: ±1.8 cents at extremes, dead-on A4 (440 Hz)
        let stretch_cents = if spec.kind <= 1 {
            let x = (n - 69.0) / 36.0;
            x * x * x * 2.2 * inharm.clamp(0.0, 1.2)
        } else {
            0.0
        };
        let f_tuned = self.f0 * 2f32.powf(stretch_cents / 1200.0);

        // Celesta (kind == 3): felt-struck steel bar modes over birch box resonators!
        if spec.kind == 3 {
            self.nstr = 0;
            self.nsing = 4;
            let base_t60 = (1.6 + 2.8 * decay_p) * (60.0 / n.clamp(36.0, 96.0)).powf(0.8);
            // Steel plate modes: fundamental, octave box resonance, 2.756× free-bar 2nd mode, 5.40× 3rd mode
            self.sing_modes[0].trigger(f_tuned, base_t60, 0.42 * v, sr);
            self.sing_modes[1].trigger(f_tuned * 2.0, base_t60 * 0.45, 0.14 * v * (0.5 + 0.5 * bright), sr);
            self.sing_modes[2].trigger(f_tuned * 2.756, base_t60 * 0.12, 0.10 * v * v * (0.4 + 0.6 * hammer), sr);
            self.sing_modes[3].trigger(f_tuned * 5.404, base_t60 * 0.04, 0.04 * v * v * hammer, sr);
            self.thump.trigger(185.0 + 35.0 * rng.bipolar(), 0.012, 0.06 * key_noise * v, sr);
            self.thump_on = key_noise > 0.02;
            let lp_fc = (2400.0 + 5800.0 * bright * (0.4 + 0.6 * v)) * (0.65 + 0.35 * lid);
            self.voice_lp = Bq::lowpass(lp_fc, 0.707, sr);
            self.direct_mix = 0.85;
            self.board_send = 0.45;
            return;
        }

        // Piano / Fortepiano / Harpsichord multi-string choir configuration:
        // Monochord bass (< E2), bicord tenor (E2..D#3), trichord mid/treble (E3+)!
        self.nstr = if spec.kind == 2 {
            2 // Harpsichord: 8' + 4' double chorus (or paired 8'+8')
        } else if self.model == 4 || self.model == 6 {
            if n < 43.0 { 1 } else { 2 }
        } else if n < 40.0 {
            1
        } else if n < 52.0 {
            2
        } else {
            3
        };

        // 1. Physical Dual-Layer Stulov Felt-Hammer Contact & Strike-Point Comb Reflection!
        // Real Steinway hammer: soft outer wool cushion (~1.4–4.2 ms) + compressed hardwood-core inner felt
        // impulse that blooms golden 2nd–5th partials on mf–ff while staying velvet-round on pp!
        let reg_contact = (261.6 / f_tuned.clamp(55.0, 2200.0)).powf(0.32).clamp(0.45, 1.55);
        let vel_contact = v.powf(-0.28).clamp(0.72, 1.75);
        let felt_factor = 1.36 - 0.66 * hammer;
        let contact_sec = (0.0021 * spec.contact_scale * reg_contact * vel_contact * felt_factor).clamp(0.00042, 0.0068);
        self.exc_len = ((contact_sec * sr).round() as usize).clamp(12, 384);
        self.exc_pos = 0;
        self.exc_is_pluck = spec.kind == 2;
        self.exc_pow = if self.exc_is_pluck {
            1.15
        } else {
            (2.65 - 1.30 * v - 0.50 * hammer).clamp(1.12, 3.0)
        };
        // Exact strike-point reflection lag 2·β·T (up to 250 samples -> exact all the way down to A0!)
        let period_samples = sr / f_tuned;
        self.exc_comb_lag = ((2.0 * spec.beta * period_samples).round() as usize).clamp(2, EXC_HIST - 4);
        let comb_comp = (self.exc_len as f32 / (self.exc_comb_lag as f32 * 2.2).max(12.0)).powf(0.28).clamp(0.76, 1.75);
        let reg_gain = (261.6 / f_tuned.clamp(65.0, 1800.0)).powf(0.16).clamp(0.78, 1.38);
        self.exc_vel_gain = 0.48 * v.powf(1.22) * comb_comp * reg_gain;
        // Inner wool-core compression harmonic impulse: negligible on soft pp / felt upright, singing gold on mf–ff!
        self.exc_core_gain = if self.exc_is_pluck || self.model == 6 {
            0.0
        } else {
            self.exc_vel_gain * (0.18 + 0.56 * v.powf(1.35)) * (0.42 + 0.58 * hammer) * (0.55 + 0.45 * bright)
        };

        // 2. Tune each coupled string with exact dispersion allpass & real high-tensile music-wire losses!
        let detune_c = spec.unison_cents * (0.35 + 1.35 * unison) * (1.0 + 0.35 * age);
        let offsets: [f32; 3] = match self.nstr {
            1 => [0.0, 0.0, 0.0],
            2 => if spec.kind == 2 {
                // Harpsichord 8' + crisp octave 4' (slightly detuned for shimmering Baroque chorus!)
                [0.0, 1200.0 + detune_c * 0.7, 0.0]
            } else {
                [-detune_c * 0.55, detune_c * 0.55, 0.0]
            },
            _ => [0.0, detune_c * 0.78, -detune_c * 0.88],
        };

        // Steel-wire stiffness dispersion coefficient (authentic Steinway harmonic stretch!)
        let ap_base = (0.045 + 0.25 * inharm * (n / 88.0).clamp(0.25, 1.22)).clamp(0.0, 0.44);
        // Pitch-graded concert-grand sustain T60 (seconds): 16–20s copper bass -> 9–11s C4 -> 1.9s C6 -> 0.55s C8!
        let hi_damp = if n > 72.0 { (72.0 / n).powf(2.1) } else { 1.0 };
        let base_t60 = (3.2 + 12.0 * decay_p) * spec.sustain_scale * (261.6 / f_tuned.clamp(38.0, 2600.0)).powf(0.52) * hi_damp;
        let base_t60 = base_t60.clamp(0.38, 22.0);
        // True high-tensile steel piano wire treble damping: keeps 2nd/3rd/4th singing bell partials
        // glowing across C4–C6 while rolling off harsh digital aliasing in top octaves!
        let reg_b = (261.6 / f_tuned.clamp(65.0, 2400.0)).powf(0.24).clamp(0.52, 1.45);
        let hi_b_boost = if n > 74.0 { ((n - 74.0) / 34.0) * 0.055 } else { 0.0 };
        let b_loss = ((0.072 - 0.048 * bright + 0.036 * age - 0.014 * v) * reg_b + hi_b_boost).clamp(0.014, 0.19);
        // Copper-wound bass string tension modulation on hard strikes (authentic 9-ft Steinway bass roar!)
        let bass_frac = ((52.0 - n) / 31.0).clamp(0.0, 1.0);
        let tension_cents = if spec.kind <= 1 && bass_frac > 0.01 {
            bass_frac * (2.5 + 8.5 * v * v)
        } else {
            0.0
        };
        let glide_amt = (1.0 - 2f32.powf(-tension_cents / 1200.0)).clamp(0.0, 0.008);
        let glide_decay = (-1.0 / (0.125 * sr)).exp();

        for s in 0..self.nstr {
            let f_s = (f_tuned * 2f32.powf(offsets[s] / 1200.0)).min(sr * 0.36);
            let w = TAU * f_s / sr;
            let ap_a = (ap_base * (1.0 + 0.06 * s as f32)).clamp(0.0, 0.44);
            // Weinreich vertical vs. horizontal polarization on trichord notes:
            // string 2 carries brighter vertical prompt bloom that yields into strings 0 & 1 singing aftersound!
            let b_s = if spec.kind == 2 && s == 1 {
                (b_loss * 0.7).clamp(0.014, 0.12)
            } else if self.nstr == 3 && s == 2 {
                (b_loss * 0.80).clamp(0.012, 0.14)
            } else {
                b_loss
            };
            let t60_s = if spec.kind == 2 && s == 1 {
                base_t60 * 0.62
            } else if self.nstr == 3 && s == 2 {
                base_t60 * 0.44
            } else if self.nstr == 3 {
                base_t60 * (1.12 + 0.04 * rng.bipolar())
            } else {
                base_t60 * (1.0 + 0.04 * rng.bipolar())
            };

            // Exact loop gain g so amplitude decays by -60 dB in t60_s at fundamental w!
            let lp_mag_w = (1.0 - b_s) / (1.0 - 2.0 * b_s * w.cos() + b_s * b_s).sqrt().max(1e-4);
            let g_target = (-6.907755 / (t60_s * f_s)).exp();
            let g_s = (g_target / lp_mag_w.max(0.25)).clamp(0.90, 0.99968);

            let pd_lp = onepole_pd(b_s, w);
            let pd_ap = 2.0 * allpass_pd(ap_a, w);
            // `read_lagrange(d)` reads at delay `d + 1.0` samples (`buf[w - 1]` is 1 sample old).
            let d = (sr / f_s - 1.0 - pd_lp - pd_ap).clamp(2.0, (STR_BUF - 8) as f32);

            let st = &mut self.strings[s];
            st.read_d = d;
            st.glide_amt = glide_amt;
            st.glide_env = if glide_amt > 1e-5 { 1.0 } else { 0.0 };
            st.glide_decay = glide_decay;
            st.g = g_s;
            st.b = b_s;
            st.ap[0].a = ap_a;
            st.ap[1].a = ap_a;
            self.sustain_g[s] = g_s;
            self.sustain_b[s] = b_s;
        }

        // Pre-compute felt damper release loss (applied on note_off if pedal is up & note < F6 [89])
        let damp_t60 = if spec.kind == 2 { 0.055 } else { 0.095 + 0.12 * decay_p };
        let w0 = TAU * f_tuned / sr;
        let db = (b_loss + 0.28).min(0.76);
        let dlp_mag = (1.0 - db) / (1.0 - 2.0 * db * w0.cos() + db * db).sqrt().max(1e-4);
        self.damper_b = db;
        self.damper_g = ((-6.907755 / (damp_t60 * f_tuned)).exp() / dlp_mag.max(0.25)).clamp(0.70, 0.992);
        self.bridge_eps = spec.bridge_eps * (0.65 + 0.7 * unison);

        // 3. Organic Upper-Treble Singing Support + Inharmonic Duplex Scale Aliquot Glow!
        // Uses softly detuned paired trichord modes & real stiff-steel inharmonicity (`sqrt(1 + B*k^2)`)
        // instead of clean digital sine oscillators so C5–C8 ring like hammered steel on Sitka spruce!
        self.nsing = 0;
        let b_inharm = 0.00028 * (1.0 + 3.4 * inharm) * (n / 60.0).powi(3);
        let treble_blend = ((n - 74.0) / 26.0).clamp(0.0, 1.0);
        if treble_blend > 0.01 && spec.kind != 2 {
            let f1a = f_tuned * (1.0 - 0.00045 * (0.5 + unison));
            let f1b = f_tuned * (1.0 + 0.00052 * (0.5 + unison));
            let sing_amp = 0.044 * treble_blend * v.powf(1.25);
            self.sing_modes[0].trigger(f1a, base_t60 * 0.78, sing_amp * 0.56, sr);
            self.sing_modes[1].trigger(f1b, base_t60 * 0.62, sing_amp * 0.44, sr);
            self.nsing = 2;
        }
        // Blüthner Aliquot 4th octave string OR Steinway Duplex Scale upper shimmer (inharmonically stretched!)
        let dup_amt = duplex * if spec.kind == 1 { 1.35 } else { 0.55 };
        if dup_amt > 0.02 && n >= 45.0 && self.nsing + 2 <= 4 {
            let f_dup1 = f_tuned * 2.0 * (1.0 + 4.0 * b_inharm).sqrt();
            let f_dup2 = f_tuned * 3.0 * (1.0 + 9.0 * b_inharm).sqrt();
            let d_amp = 0.026 * dup_amt * v.powf(1.3);
            if f_dup1 < sr * 0.40 {
                self.sing_modes[self.nsing].trigger(f_dup1, base_t60 * 0.36, d_amp, sr);
                self.nsing += 1;
            }
            if f_dup2 < sr * 0.40 {
                self.sing_modes[self.nsing].trigger(f_dup2, base_t60 * 0.16, d_amp * 0.38 * bright, sr);
                self.nsing += 1;
            }
        }

        // 4. Mechanical Wooden Hammer-Shank Knock, Keybed Thump & Felt-Contact Impact Transient!
        // Real Steinway upper-octave notes have prominent woody hammer-shank & wool-felt impact acoustics
        // right alongside the short steel strings — eliminating any "MIDI / digital" sterility!
        let treble_wood = 1.0 + 1.15 * ((n - 64.0) / 36.0).clamp(0.0, 1.2);
        let mech_amt = key_noise.max(0.18);
        let thump_hz = if spec.kind == 2 { 680.0 + 180.0 * rng.bipolar() } else { 102.0 + (n - 21.0) * 1.35 + 14.0 * rng.bipolar() };
        let thump_t60 = if spec.kind == 2 { 0.006 } else { 0.020 };
        self.thump.trigger(thump_hz, thump_t60, 0.105 * mech_amt * v.powf(1.05), sr);
        let knock_hz = if spec.kind == 2 { 2200.0 + 300.0 * rng.bipolar() } else { 620.0 + (n - 21.0) * 11.5 + 110.0 * rng.bipolar() };
        self.knock.trigger(knock_hz, 0.0065, 0.072 * mech_amt * treble_wood * v.powf(1.2), sr);
        self.thump_on = true;

        // Short band-limited wool-felt hammer-to-wire acoustic impact burst (~2.2 ms)
        if spec.kind != 2 {
            let felt_fc = (780.0 + (n - 21.0) * 26.0 + 360.0 * v).clamp(620.0, 3400.0);
            self.felt_bp = Bq::bandpass(felt_fc, 1.35, sr);
            self.felt_env = 1.0;
            let felt_tau = (0.0028 - 0.0012 * ((n - 48.0) / 48.0).clamp(0.0, 1.0)).clamp(0.0011, 0.0032);
            self.felt_decay = (-1.0 / (felt_tau * sr)).exp();
            self.felt_gain = 0.068 * mech_amt * treble_wood * v.powf(1.18);
        } else {
            self.felt_gain = 0.0;
        }

        // 5. Lid-angle & velocity-responsive acoustic voicing lowpass (velvet pp, open golden Steinway ring on ff!)
        let lid_scale = 0.44 + 0.56 * lid;
        let lp_hz = if spec.kind == 2 {
            (4200.0 + 6800.0 * bright) * lid_scale
        } else {
            let base_fc = 1480.0 + 7400.0 * bright * (0.28 + 0.72 * v.powf(0.85));
            // Keep top treble woody & rounded rather than razor-sharp digital fizz!
            let reg_lift = if n > 78.0 {
                (1.18 - ((n - 78.0) / 30.0) * 0.32).clamp(0.76, 1.18)
            } else {
                1.0 + 0.30 * ((n - 60.0) / 36.0).clamp(-0.28, 0.6)
            };
            (base_fc * reg_lift * lid_scale).clamp(780.0, 11400.0)
        };
        self.voice_lp = Bq::lowpass(lp_hz, 0.707, sr);

        let body_p = p01(p, CL_BODY);
        self.direct_mix = (0.76 - 0.32 * body_p).clamp(0.32, 0.85);
        self.board_send = (0.55 + 0.75 * body_p) * spec.warmth;
    }

    fn trigger_pipe(&mut self, p: &Params, rng: &mut Rng) {
        let sr = self.sr;
        let f0 = self.f0;
        let unison = p01(p, CL_UNISON);
        let age = p01(p, CL_AGE);
        let chiff = p01(p, CL_HAMMER).max(p01(p, CL_KEY_NOISE));
        let bright = p01(p, CL_BRIGHTNESS);
        let lid = p01(p, CL_LID);
        let swell = p01(p, CL_SWELL);
        let reed = p01(p, CL_PERC);
        let decay_p = p01(p, CL_DECAY);

        let draws = [
            p01(p, CL_DRAW_16), p01(p, CL_DRAW_513), p01(p, CL_DRAW_8),
            p01(p, CL_DRAW_4), p01(p, CL_DRAW_223), p01(p, CL_DRAW_2),
            p01(p, CL_DRAW_135), p01(p, CL_DRAW_113), p01(p, CL_DRAW_1),
        ];

        // Natural pipe-to-pipe historical micro-tuning (subtle ±1..3 cents per rank)
        let pipe_det = 1.0 + rng.bipolar() * (0.0006 + 0.0022 * age);
        let mut gain_sum = 0.0f32;
        for i in 0..9 {
            let mut f = f0 * ORGAN_RATIOS[i] * pipe_det * (1.0 + rng.bipolar() * 0.0007);
            // Baroque Mixture break-back: keep upper ranks from exceeding ~8 kHz / aliasing!
            while f > 7200.0 && i >= 6 {
                f *= 0.5;
            }
            if f < sr * 0.42 && draws[i] > 0.005 {
                self.phase_incs[i] = f / sr;
                self.phases[i] = rng.next_f32();
                // Weight higher stops gracefully so cathedral tutti stays balanced & majestic
                let weight = match i {
                    0 => 0.85,
                    1 => 0.42,
                    2 => 1.00,
                    3 => 0.72,
                    4 => 0.42,
                    5 => 0.52,
                    6 => 0.30,
                    7 => 0.32,
                    _ => 0.28,
                };
                self.draw_gains[i] = draws[i] * weight;
                gain_sum += self.draw_gains[i];
            } else {
                self.draw_gains[i] = 0.0;
            }
        }
        let norm = 0.32 / gain_sum.max(0.85).powf(0.68);
        for g in self.draw_gains.iter_mut() {
            *g *= norm;
        }

        // Voix Céleste beating string-pipe rank (+3.5..9 cents sharp!)
        self.celeste_gain = if unison > 0.04 { 0.20 * unison * norm * 2.2 } else { 0.0 };
        let cel_cents = 3.5 + 6.5 * unison;
        self.celeste_inc = (f0 * 2f32.powf(cel_cents / 1200.0)).min(sr * 0.42) / sr;
        self.celeste_ph = rng.next_f32();

        // 8' Posaune / Trumpet brassy cathedral reed rank
        self.reed_gain = reed * 0.24;
        self.reed_inc = (f0 * pipe_det).min(sr * 0.40) / sr;
        self.reed_ph = rng.next_f32();

        // Authentic windchest pallet speech time (slower for big 16' bass pipes, crisper in treble!)
        let atk_ms = (14.0 + 38.0 * (261.6 / f0.clamp(40.0, 1200.0)).powf(0.45)).clamp(12.0, 75.0);
        let rel_ms = 35.0 + 180.0 * decay_p;
        self.org_atk = 1.0 / (atk_ms * 0.001 * sr);
        self.org_rel = 1.0 / (rel_ms * 0.001 * sr);
        self.org_env = 0.0;

        // Windchest edge-tone chiff transient (band-limited air jet at ~3× f0 settling in ~24 ms!)
        self.chiff_env = 1.0;
        self.chiff_decay = (-1.0 / (0.022 * sr)).exp();
        self.chiff_gain = 0.14 * chiff;
        self.chiff_bp = Bq::bandpass((f0 * 3.1).clamp(480.0, 4600.0), 2.8, sr);

        // Subtle wind sag (slight pitch dip on attack recovering as windchest bellows stabilize!)
        self.wind_sag = p01(p, CL_PERC_FAST) * 0.0025;
        self.pipe_drift_ph = rng.next_f32() * TAU;
        self.pipe_drift_inc = (0.35 + 0.45 * rng.next_f32()) * TAU / sr;

        // Swell-box wooden louver LPF
        let open = (0.25 + 0.75 * lid) * (0.25 + 0.75 * swell);
        let lp_hz = (850.0 + 8200.0 * bright * open).clamp(550.0, 11500.0);
        self.pipe_lp = Bq::lowpass(lp_hz, 0.707, sr);
        self.board_send = 0.0;
    }

    fn trigger_organ(&mut self, p: &Params, rng: &mut Rng) {
        let sr = self.sr;
        let f0 = self.f0;
        let click = p01(p, CL_HAMMER).max(p01(p, CL_KEY_NOISE));
        let bright = p01(p, CL_BRIGHTNESS);
        let swell = p01(p, CL_SWELL);
        let perc_mode = pidx(p, CL_PERC, 3); // 0=Off, 1=2nd harmonic, 2=3rd harmonic
        let perc_fast = p01(p, CL_PERC_FAST) > 0.5;

        self.is_combo_vox = self.model == 4;
        self.is_combo_farfisa = self.model == 5;

        let draws = [
            p01(p, CL_DRAW_16), p01(p, CL_DRAW_513), p01(p, CL_DRAW_8),
            p01(p, CL_DRAW_4), p01(p, CL_DRAW_223), p01(p, CL_DRAW_2),
            p01(p, CL_DRAW_135), p01(p, CL_DRAW_113), p01(p, CL_DRAW_1),
        ];

        // 91-wheel Hammond tonewheel foldback: lowest wheel ~32.7 Hz (C1), highest ~5920 Hz (F#8)
        let mut sum = 0.0f32;
        for i in 0..9 {
            let mut f = f0 * ORGAN_RATIOS[i];
            while f < 32.7 {
                f *= 2.0;
            }
            while f > 5920.0 {
                f *= 0.5;
            }
            if f < sr * 0.44 && draws[i] > 0.005 {
                self.phase_incs[i] = f / sr;
                self.phases[i] = rng.next_f32();
                self.draw_gains[i] = draws[i];
                sum += draws[i];
            } else {
                self.draw_gains[i] = 0.0;
            }
        }
        let norm = 0.34 / sum.max(0.9).powf(0.68);
        for g in self.draw_gains.iter_mut() {
            *g *= norm;
        }

        // Authentic B3 2nd or 3rd harmonic percussion decay!
        if perc_mode > 0 && !self.is_combo_vox && !self.is_combo_farfisa {
            let mut fp = f0 * if perc_mode == 1 { 2.0 } else { 3.0 };
            while fp > 5920.0 {
                fp *= 0.5;
            }
            self.perc_inc = fp / sr;
            self.perc_ph = 0.0;
            self.perc_env = 1.0;
            let tau = if perc_fast { 0.14 } else { 0.40 };
            self.perc_decay = (-1.0 / (tau * sr)).exp();
            self.perc_gain = 0.24;
        } else {
            self.perc_gain = 0.0;
        }

        // Crisp 9-busbar key-click mechanical contact pop (~4 ms)
        self.click_samples = (0.0045 * sr) as u32;
        self.click_bp = Bq::bandpass(2100.0 + 1400.0 * bright, 1.4, sr);
        self.click_gain = 0.18 * click;

        // Fast snappy organ keygate (4 ms attack, 14 ms release — never clicks!)
        self.org_atk = 1.0 / (0.004 * sr);
        self.org_rel = 1.0 / (0.014 * sr);
        self.org_env = 0.0;

        if self.is_combo_farfisa {
            self.farfisa_f1 = Bq::peak(1150.0, 2.2, 5.5, sr);
            self.farfisa_f2 = Bq::peak(2900.0, 2.4, 4.5, sr);
        }
        let lp_hz = (1800.0 + 7600.0 * bright * (0.35 + 0.65 * swell)).clamp(1200.0, 11000.0);
        self.pipe_lp = Bq::lowpass(lp_hz, 0.707, sr);
        self.board_send = 0.0;
    }

    pub fn release(&mut self) {
        if self.released {
            return;
        }
        self.released = true;
        self.rel_t = 0;
        // Real pianos drop felt dampers on note-off UNLESS the sustain pedal is held OR the key
        // is in the undamped top treble (F6 / MIDI 89 and above)!
        if self.engine == ENGINE_PIANO && !self.pedal && self.note < 89.0 {
            self.engage_damper();
        }
    }

    fn engage_damper(&mut self) {
        if self.damper_active {
            return;
        }
        self.damper_active = true;
        for s in 0..self.nstr {
            self.strings[s].g = self.damper_g;
            self.strings[s].b = self.damper_b;
        }
        let damp_t60 = if self.model == 7 { 0.055 } else { 0.11 };
        for m in 0..self.nsing {
            self.sing_modes[m].set_damp_t60(damp_t60, self.sr);
        }
        // Subtle tactile key-up wooden action & red-felt damper settle click on release!
        if self.key_noise_amt > 0.05 && self.model != 8 {
            let rel_hz = 165.0 + (self.note - 21.0) * 2.2;
            self.thump.trigger(rel_hz, 0.016, 0.028 * self.key_noise_amt * (0.4 + 0.6 * self.vel), self.sr);
            self.thump_on = true;
        }
    }

    pub fn render_sample(&mut self, p: &Params, bend: f32, mod_wheel: f32, rng: &mut Rng) -> (f32, f32) {
        let _ = bend;
        self.t = self.t.wrapping_add(1);
        if self.released {
            self.rel_t = self.rel_t.wrapping_add(1);
        }
        // Live sustain pedal check: lifting pedal drops dampers on already-released piano keys!
        let ped_now = p01(p, CL_PEDAL) > 0.5;
        if self.engine == ENGINE_PIANO {
            if !ped_now && self.released && !self.damper_active && self.note < 89.0 {
                self.engage_damper();
            } else if ped_now && self.damper_active {
                self.damper_active = false;
                for s in 0..self.nstr {
                    self.strings[s].g = self.sustain_g[s];
                    self.strings[s].b = self.sustain_b[s];
                }
            }
            self.pedal = ped_now;
        }

        let mono = match self.engine {
            ENGINE_PIANO => self.tick_piano(rng),
            ENGINE_PIPE => self.tick_pipe(mod_wheel, rng),
            _ => self.tick_organ(mod_wheel, rng),
        };

        if self.mic_on {
            let w = ((self.note - 21.0) / 87.0).clamp(0.0, 1.0);
            let m = if mono.is_finite() { mono.clamp(-3.5, 3.5) } else { 0.0 };
            let a = 1.0 - (-std::f32::consts::TAU * 1500.0 / self.sr.max(8000.0)).exp();
            self.mic_lp += a * (m - self.mic_lp);
            let (lo, hi) = (self.mic_lp, m - self.mic_lp);
            self.taps = [hi * (1.0 - w), lo * (1.0 - w), lo * w, hi * w];
        }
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
    fn tick_piano(&mut self, rng: &mut Rng) -> f32 {
        // 1. Dual-layer Stulov felt-hammer force waveform + exact β strike-point comb reflection
        let mut ex = 0.0f32;
        if self.exc_pos < self.exc_len {
            let u = (self.exc_pos as f32 + 0.5) / self.exc_len as f32;
            let raw_f = if self.exc_is_pluck {
                // Harpsichord crow-quill pluck: crisp asymmetric ramp + micro-noise snap
                let tri = if u < 0.72 { u / 0.72 } else { (1.0 - u) / 0.28 };
                (tri + 0.14 * rng.bipolar()) * self.exc_vel_gain
            } else {
                // Outer wool cushion (warm fundamental body) + inner compressed wood-felt core
                // pulse peaking near u = 0.34 (golden Steinway 2nd–5th harmonic singing bloom!)
                let skew = u.powf(0.86);
                let outer = (PI * skew).sin().max(0.0).powf(self.exc_pow) * self.exc_vel_gain;
                let core_x = (u - 0.34) * 7.2;
                let core = if core_x.abs() < 1.0 && self.exc_core_gain > 0.0 {
                    let c = 0.5 * (1.0 + (PI * core_x).cos());
                    c * c * self.exc_core_gain
                } else {
                    0.0
                };
                let felt_tex = 1.0 + 0.022 * rng.bipolar();
                (outer + core) * felt_tex
            };
            // Store into 256-sample ring for exact β strike-point reflection (0.72 reflects real finite
            // hammer-felt contact width along the wire — preserves singing C4/A4 2nd/3rd harmonics!)
            let hw = self.exc_hw;
            let lag_idx = (hw + EXC_HIST - self.exc_comb_lag) % EXC_HIST;
            let delayed = self.exc_hist[lag_idx];
            self.exc_hist[hw] = raw_f;
            self.exc_hw = (hw + 1) % EXC_HIST;
            ex = raw_f - 0.72 * delayed;
            self.exc_pos += 1;
        } else if self.exc_pos < self.exc_len + self.exc_comb_lag {
            let hw = self.exc_hw;
            let lag_idx = (hw + EXC_HIST - self.exc_comb_lag) % EXC_HIST;
            let delayed = self.exc_hist[lag_idx];
            self.exc_hist[hw] = 0.0;
            self.exc_hw = (hw + 1) % EXC_HIST;
            ex = -0.72 * delayed;
            self.exc_pos += 1;
        }

        // 2. Coupled multi-string choir with Weinreich yielding-bridge feedback!
        let mut bridge_force = 0.0f32;
        if self.nstr > 0 {
            let mut mean_prev = 0.0f32;
            for s in 0..self.nstr {
                mean_prev += self.str_last[s];
            }
            mean_prev /= self.nstr as f32;
            let fb = self.bridge_eps * mean_prev;
            let inv_sqrt = match self.nstr {
                1 => 1.0,
                2 => 0.74,
                _ => 0.62,
            };
            for s in 0..self.nstr {
                let y = self.strings[s].tick(ex, fb);
                self.str_last[s] = y;
                bridge_force += y * inv_sqrt;
            }
        }

        // 3. Treble singing hybrid + duplex scale aliquot shimmer
        let mut sing = 0.0f32;
        for m in 0..self.nsing {
            sing += self.sing_modes[m].tick();
        }

        // 4. Mechanical wooden hammer-shank knock + keybed thump + wool-felt hammer contact burst
        let thump = if self.thump_on { self.thump.tick() + self.knock.tick() } else { 0.0 };
        let felt_burst = if self.felt_env > 1e-4 && self.felt_gain > 0.0 {
            let fb = self.felt_bp.tick(rng.bipolar()) * self.felt_env * self.felt_gain;
            self.felt_env *= self.felt_decay;
            fb
        } else {
            0.0
        };

        let raw_bridge = bridge_force + sing + thump + felt_burst;
        let voiced = self.voice_lp.tick(raw_bridge);
        // Feed the Sitka spruce soundboard convolver & sympathetic open-string harp in ClavisRack!
        self.board_out = voiced * self.board_send;
        voiced * self.direct_mix
    }

    #[inline]
    fn tick_pipe(&mut self, mod_wheel: f32, rng: &mut Rng) -> f32 {
        self.board_out = 0.0;
        let target = if self.released { 0.0 } else { 1.0 };
        let rate = if self.released { self.org_rel } else { self.org_atk };
        self.org_env += (target - self.org_env).clamp(-rate, rate);

        // Subtle windchest pressure sag & gentle warm air drift
        self.wind_sag *= 0.9992;
        self.pipe_drift_ph += self.pipe_drift_inc;
        if self.pipe_drift_ph > TAU {
            self.pipe_drift_ph -= TAU;
        }
        let pitch_mul = 1.0 - self.wind_sag + 0.00045 * self.pipe_drift_ph.sin();

        let mut sum = 0.0f32;
        for i in 0..9 {
            let g = self.draw_gains[i];
            if g <= 0.0 {
                continue;
            }
            self.phases[i] += self.phase_incs[i] * pitch_mul;
            if self.phases[i] >= 1.0 {
                self.phases[i] -= 1.0;
            }
            let th = self.phases[i] * TAU;
            // Authentic flue pipe harmonic colors:
            //   16' Bourdon = stopped hollow pipe (fundamental + gentle 3rd)
            //   8' Principal = open flue Diapason (1 + 2nd + 3rd + 4th)
            //   4'/2'/Mixture = crisp bright flue chorus
            let w = match i {
                0 => th.sin() + 0.14 * (3.0 * th).sin(),
                2 => th.sin() + 0.36 * (2.0 * th).sin() + 0.18 * (3.0 * th).sin() + 0.08 * (4.0 * th).sin(),
                3 | 5 => th.sin() + 0.24 * (2.0 * th).sin() + 0.10 * (3.0 * th).sin(),
                _ => th.sin() + 0.16 * (2.0 * th).sin(),
            };
            sum += w * g;
        }

        // Voix Céleste warm beating rank
        if self.celeste_gain > 0.0 {
            self.celeste_ph += self.celeste_inc * pitch_mul;
            if self.celeste_ph >= 1.0 {
                self.celeste_ph -= 1.0;
            }
            let th = self.celeste_ph * TAU;
            sum += (th.sin() + 0.28 * (2.0 * th).sin() + 0.12 * (3.0 * th).sin()) * self.celeste_gain;
        }

        // 8' Posaune / Cathedral Trumpet Reed rank
        if self.reed_gain > 0.0 {
            self.reed_ph += self.reed_inc * pitch_mul;
            if self.reed_ph >= 1.0 {
                self.reed_ph -= 1.0;
            }
            let th = self.reed_ph * TAU;
            let raw_reed = th.sin() + 0.65 * (2.0 * th).sin() + 0.45 * (3.0 * th).sin() + 0.28 * (4.0 * th).sin() + 0.16 * (5.0 * th).sin();
            sum += (raw_reed * 0.65).tanh() * self.reed_gain;
        }

        // Windchest edge-tone chiff speech transient on key press!
        let mut chiff = 0.0f32;
        if self.chiff_env > 1e-4 && !self.released {
            chiff = self.chiff_bp.tick(rng.bipolar()) * self.chiff_env * self.chiff_gain;
            self.chiff_env *= self.chiff_decay;
        }

        let expr = 0.55 + 0.45 * (0.5 + 0.5 * mod_wheel);
        let shaped = self.pipe_lp.tick((sum + chiff) * self.org_env);
        shaped * expr * (0.72 + 0.28 * self.vel)
    }

    #[inline]
    fn tick_organ(&mut self, mod_wheel: f32, rng: &mut Rng) -> f32 {
        self.board_out = 0.0;
        let target = if self.released { 0.0 } else { 1.0 };
        let rate = if self.released { self.org_rel } else { self.org_atk };
        self.org_env += (target - self.org_env).clamp(-rate, rate);

        let mut sum = 0.0f32;
        for i in 0..9 {
            let g = self.draw_gains[i];
            if g <= 0.0 {
                continue;
            }
            self.phases[i] += self.phase_incs[i];
            if self.phases[i] >= 1.0 {
                self.phases[i] -= 1.0;
            }
            let th = self.phases[i] * TAU;
            let wave = if self.is_combo_vox {
                // Vox Continental bright warm triangular/sawtooth drawbar chime
                th.sin() + 0.34 * (2.0 * th).sin() + 0.22 * (3.0 * th).sin()
            } else if self.is_combo_farfisa {
                // Farfisa Compact reedy multi-harmonic divider pulse
                (th.sin() + 0.55 * (2.0 * th).sin() + 0.35 * (3.0 * th).sin() + 0.22 * (4.0 * th).sin()) * 0.72
            } else {
                // Genuine Hammond B3 sinusoidal phonic tonewheel + trace 3rd-harmonic transformer warmth
                th.sin() + 0.025 * (3.0 * th).sin()
            };
            sum += wave * g;
        }

        // B3 2nd/3rd Harmonic Percussion
        if self.perc_gain > 0.0 && self.perc_env > 1e-4 {
            self.perc_ph += self.perc_inc;
            if self.perc_ph >= 1.0 {
                self.perc_ph -= 1.0;
            }
            sum += (self.perc_ph * TAU).sin() * self.perc_env * self.perc_gain;
            self.perc_env *= self.perc_decay;
        }

        // 9-Busbar mechanical key-click contact transient
        let mut clk = 0.0f32;
        if self.click_samples > 0 {
            clk = self.click_bp.tick(rng.bipolar()) * self.click_gain;
            self.click_samples -= 1;
        }

        let mut y = (sum + clk) * self.org_env;
        if self.is_combo_farfisa {
            y = self.farfisa_f2.tick(self.farfisa_f1.tick(y));
        }
        let expr = 0.72 + 0.28 * mod_wheel;
        self.pipe_lp.tick(y) * expr
    }
}

// ── ClavisRack: Sitka Spruce Soundboard Convolution + 12-PC Sympathetic Harp + Rotary Leslie 122 ─

pub struct ClavisRack {
    sr: f32,
    pub piano_bus: [f32; crate::engine::MAX_BLOCK],

    // 1. Partitioned Sitka Spruce Soundboard Convolution (`BodyConv`, B=128 latency)
    conv: BodyConv,
    ir_l: Vec<f32>,
    ir_r: Vec<f32>,
    board_key: u32,
    dry_delay: [[f32; 2 * crate::bodyconv::B]; crate::spatial::MAX_CHANNELS],
    dpos: usize,
    // Dedicated Sitka spruce rim & bridge-belly resonances (84 Hz sub-bass, 195 Hz rim, 340 Hz bridge)
    belly_lo: Bq,
    belly_mid: Bq,
    belly_hi: Bq,

    // 2. 12-Pitch-Class Sympathetic Open-String Harp (excited when damper pedal lifts!)
    symp: [Bq; 12],
    symp_oct: [Bq; 12],

    // 2b. Real Mechanical Damper Pedal Rail (wooden lyre press thump + felt lift whoosh + settle thud!)
    prev_pedal: bool,
    pedal_init: bool,
    pedal_env: f32,
    pedal_decay: f32,
    pedal_gain: f32,
    pedal_wood: SingMode,
    pedal_whoosh_bp: Bq,
    pedal_rng: Rng,

    // 3. Organ Scanner Chorus / Vibrato
    chor_buf_l: Vec<f32>,
    chor_buf_r: Vec<f32>,
    chor_w: usize,
    chor_ph: f32,

    // 4. Physical Dual-Rotor Rotary Speaker (Leslie 122 — 800 Hz crossover, horn + bass drum!)
    xover_lp_l: Bq,
    xover_lp_r: Bq,
    horn_buf: Vec<f32>,
    drum_buf: Vec<f32>,
    rot_w: usize,
    horn_ph: f32,
    drum_ph: f32,
    horn_hz: f32,
    drum_hz: f32,
    rot_cab_lp_l: Bq,
    rot_cab_lp_r: Bq,
}

impl ClavisRack {
    pub fn new(sr: f32) -> Self {
        let sr = sr.max(8000.0);
        let mut symp = [Bq::default(); 12];
        let mut symp_oct = [Bq::default(); 12];
        for i in 0..12 {
            let f = midi_to_hz(48.0 + i as f32); // C3..B3
            symp[i] = Bq::bandpass(f, 76.0, sr);
            symp_oct[i] = Bq::bandpass(f * 2.0, 88.0, sr);
        }
        ClavisRack {
            sr,
            piano_bus: [0.0; crate::engine::MAX_BLOCK],
            conv: BodyConv::new(),
            ir_l: vec![0.0; BOARD_IR_LEN],
            ir_r: vec![0.0; BOARD_IR_LEN],
            board_key: u32::MAX,
            dry_delay: [[0.0; 2 * crate::bodyconv::B]; crate::spatial::MAX_CHANNELS],
            dpos: 0,
            belly_lo: Bq::bandpass(84.0, 2.0, sr),
            belly_mid: Bq::bandpass(195.0, 2.3, sr),
            belly_hi: Bq::bandpass(340.0, 2.5, sr),
            symp,
            symp_oct,
            prev_pedal: false,
            pedal_init: false,
            pedal_env: 0.0,
            pedal_decay: 0.999,
            pedal_gain: 0.0,
            pedal_wood: SingMode::default(),
            pedal_whoosh_bp: Bq::bandpass(285.0, 1.4, sr),
            pedal_rng: Rng(0x50ED_A101),
            chor_buf_l: vec![0.0; CHOR_BUF],
            chor_buf_r: vec![0.0; CHOR_BUF],
            chor_w: 0,
            chor_ph: 0.0,
            xover_lp_l: Bq::lowpass(800.0, 0.707, sr),
            xover_lp_r: Bq::lowpass(800.0, 0.707, sr),
            horn_buf: vec![0.0; ROT_BUF],
            drum_buf: vec![0.0; ROT_BUF],
            rot_w: 0,
            horn_ph: 0.0,
            drum_ph: 0.25,
            horn_hz: 0.85,
            drum_hz: 0.70,
            rot_cab_lp_l: Bq::lowpass(4600.0, 0.75, sr),
            rot_cab_lp_r: Bq::lowpass(4600.0, 0.75, sr),
        }
    }

    pub fn active(p: &Params) -> bool {
        p.get(CLAVIS_BASE + CL_ENABLE) > 0.5
    }

    pub fn clear_bus(&mut self, frames: usize) {
        for x in self.piano_bus[..frames.min(crate::engine::MAX_BLOCK)].iter_mut() {
            *x = 0.0;
        }
    }

    pub fn clear(&mut self) {
        self.piano_bus.fill(0.0);
        self.conv.reset();
        for ch in self.dry_delay.iter_mut() {
            ch.fill(0.0);
        }
        self.belly_lo.reset();
        self.belly_mid.reset();
        self.belly_hi.reset();
        for s in self.symp.iter_mut() { s.reset(); }
        for s in self.symp_oct.iter_mut() { s.reset(); }
        self.prev_pedal = false;
        self.pedal_init = false;
        self.pedal_env = 0.0;
        self.pedal_whoosh_bp.reset();
        self.chor_buf_l.fill(0.0);
        self.chor_buf_r.fill(0.0);
        self.horn_buf.fill(0.0);
        self.drum_buf.fill(0.0);
    }

    fn rebuild_soundboard(&mut self, model: usize, lid: f32, age: f32) {
        let sr = self.sr;
        // Measured Sitka Spruce Concert Soundboard modes (Steinway D / Bösendorfer Imperial / Fortepiano)
        let (f_lo, f_hi, peaks, density, eta, tilt) = match model {
            1 => (140.0, 7200.0, [(240.0, 0.65, 0.48), (1180.0, 0.42, 0.45)], 0.048, 0.024, -8.5), // Bösendorfer dark luxury
            2 => (160.0, 9600.0, [(320.0, 0.55, 0.45), (1850.0, 0.52, 0.42)], 0.042, 0.021, -6.8), // Fazioli crystal
            4 => (210.0, 7800.0, [(380.0, 0.60, 0.42), (1650.0, 0.45, 0.38)], 0.036, 0.028, -7.2), // Viennese Fortepiano
            6 => (180.0, 5200.0, [(290.0, 0.58, 0.45), (960.0, 0.36, 0.42)], 0.044, 0.030, -9.8),  // Felt Upright
            7 => (240.0, 9800.0, [(460.0, 0.55, 0.38), (2450.0, 0.58, 0.36)], 0.032, 0.022, -5.8), // Harpsichord
            _ => (150.0, 8600.0, [(275.0, 0.62, 0.48), (1480.0, 0.48, 0.45)], 0.045, 0.022, -7.6), // 1926 Steinway Concert Grand D
        };
        let cloud = ModeCloud {
            f_lo,
            f_hi: f_hi * (0.62 + 0.38 * lid),
            density,
            density_exp: 0.55,
            eta: eta * (1.0 + 0.18 * age),
            eta_slope: 0.22,
            floor: 0.16,
            peaks: &peaks,
            tilt_db: tilt - 2.2 * (1.0 - lid),
            seed: 0xC1A7 + (model as u32) * 613,
        };
        render_cloud(&cloud, sr, 0.42, &mut self.ir_l, &mut self.ir_r);
        // Normalize soundboard IR energy so wet level stays rock-solid across models!
        let mut energy = 0.0f32;
        for i in 0..BOARD_IR_LEN {
            energy += self.ir_l[i] * self.ir_l[i] + self.ir_r[i] * self.ir_r[i];
        }
        let scale = 1.15 / (energy * 0.5).sqrt().max(1e-5);
        for i in 0..BOARD_IR_LEN {
            self.ir_l[i] *= scale;
            self.ir_r[i] *= scale;
        }
        self.conv.set_ir(&self.ir_l, &self.ir_r);
        self.conv.reset();
    }

    /// The piano rack's per-block setup: pedal mechanics, soundboard rebuild. Returns
    /// (wet gain, body, sympathetic gain).
    fn piano_setup(&mut self, p: &Params) -> (f32, f32, f32) {
        let model = pidx(p, CL_MODEL, NUM_PIANO_MODELS);
        let lid = p01(p, CL_LID);
        let age = p01(p, CL_AGE);
        let body = p01(p, CL_BODY);
        let symp_amt = p01(p, CL_SYMPATHETIC);
        let key_noise = p01(p, CL_KEY_NOISE);
        let pedal = p01(p, CL_PEDAL) > 0.5;
        if !self.pedal_init {
            self.prev_pedal = pedal;
            self.pedal_init = true;
        } else if pedal != self.prev_pedal && model != 7 && model != 8 {
            // Real Steinway Damper Pedal Rail Mechanics!
            //   Press (0 -> 1): heavy wooden pedal-lyre thump (~74 Hz) + 68 felt dampers lifting off
            //                   all strings at once (warm 260 Hz felt/harp whoosh & sympathetic bloom!).
            //   Release (1 -> 0): softer muted felt-damper rail drop back onto strings (~128 Hz).
            let mech = key_noise.max(0.22);
            let sr = self.sr;
            if pedal {
                self.pedal_wood.trigger(74.0 + 9.0 * self.pedal_rng.bipolar(), 0.095, 0.068 * mech, sr);
                self.pedal_whoosh_bp = Bq::bandpass(255.0 + 35.0 * self.pedal_rng.bipolar(), 1.25, sr);
                self.pedal_env = 1.0;
                self.pedal_decay = (-1.0 / (0.058 * sr)).exp();
                self.pedal_gain = 0.042 * mech;
            } else {
                self.pedal_wood.trigger(128.0 + 14.0 * self.pedal_rng.bipolar(), 0.048, 0.044 * mech, sr);
                self.pedal_whoosh_bp = Bq::bandpass(360.0 + 40.0 * self.pedal_rng.bipolar(), 1.6, sr);
                self.pedal_env = 1.0;
                self.pedal_decay = (-1.0 / (0.026 * sr)).exp();
                self.pedal_gain = 0.028 * mech;
            }
            self.prev_pedal = pedal;
        }
        let key = (model as u32) | (((lid * 8.0) as u32) << 6) | (((age * 4.0) as u32) << 12);
        if key != self.board_key {
            self.rebuild_soundboard(model, lid, age);
            self.board_key = key;
        }
        let wet_gain = 0.68 * body;
        let symp_gain = symp_amt * if pedal { 0.125 } else { 0.028 };
        (wet_gain, body, symp_gain)
    }

    /// One sample of the soundboard: (conv L, conv R, belly, sympathetic L, R, pedal mechanics).
    #[inline]
    fn piano_board(&mut self, f: usize, body: f32, symp_gain: f32) -> (f32, f32, f32, f32, f32, f32) {
        let mut pedal_mech = 0.0f32;
        if self.pedal_env > 1e-4 {
            let whoosh = self.pedal_whoosh_bp.tick(self.pedal_rng.bipolar()) * self.pedal_env * self.pedal_gain;
            pedal_mech = self.pedal_wood.tick() + whoosh;
            self.pedal_env *= self.pedal_decay;
        }
        // Feed subtle pedal-lift impulse into the Sitka spruce soundboard & open-string harp!
        let x = self.piano_bus[f] + pedal_mech * 0.45;
        let (cl, cr) = if self.conv.active { self.conv.tick(x) } else { (0.0, 0.0) };
        // Warm Sitka spruce rim & bridge-belly acoustic foundation (84 + 195 + 340 Hz)
        let belly = (self.belly_lo.tick(x) * 0.48 + self.belly_mid.tick(x) * 0.34 + self.belly_hi.tick(x) * 0.22) * body;

        // 12-pitch-class sympathetic open-string harp resonance!
        let mut symp_l = 0.0f32;
        let mut symp_r = 0.0f32;
        if symp_gain > 0.001 {
            for k in 0..12 {
                let s = self.symp[k].tick(x) + 0.45 * self.symp_oct[k].tick(x);
                if (k & 1) == 0 { symp_l += s; } else { symp_r += s; }
            }
            symp_l *= symp_gain;
            symp_r *= symp_gain;
        }

        (cl, cr, belly, symp_l, symp_r, pedal_mech)
    }

    /// In-model mics: the voices put their hammers/strings in taps 0 (bass end) and 3 (treble
    /// end); this delays them to meet the soundboard (same latency alignment as `process`) and
    /// adds the board's two ends to taps 1 (bass side) and 2 (treble side).
    /// Which mic geometry: the piano engine only (organs have their own speakers and pipes).
    /// The felt upright and the celesta stand upright; the rest are grand-shaped.
    pub fn mic_body(p: &Params) -> (u8, f32) {
        if pidx(p, CL_ENGINE, 3) != ENGINE_PIANO {
            return (crate::micfield::BODY_NONE, 1.0);
        }
        match pidx(p, CL_MODEL, NUM_PIANO_MODELS) {
            6 | 8 => (crate::micfield::BODY_UPRIGHT_PIANO, 1.0),
            4 | 7 => (crate::micfield::BODY_PIANO, 0.8), // fortepiano, harpsichord: smaller cases
            _ => (crate::micfield::BODY_PIANO, 1.0),
        }
    }

    pub fn process_taps(&mut self, taps: &mut [[f32; crate::engine::MAX_BLOCK]; crate::micfield::NTAP], frames: usize, p: &Params) {
        if pidx(p, CL_ENGINE, 3) != ENGINE_PIANO {
            return;
        }
        let (wet_gain, body, symp_gain) = self.piano_setup(p);
        let lat = crate::bodyconv::B;
        for f in 0..frames {
            let (cl, cr, belly, symp_l, symp_r, pedal_mech) = self.piano_board(f, body, symp_gain);
            let i = self.dpos;
            let j = (self.dpos + 2 * lat - lat) % (2 * lat);
            for (c, t) in taps.iter_mut().enumerate() {
                let dry = t[f];
                self.dry_delay[c][i] = dry;
                let delayed = self.dry_delay[c][j];
                let add = match c {
                    1 => cl * wet_gain + belly * 0.44 + symp_l + pedal_mech * 0.65,
                    2 => cr * wet_gain + belly * 0.44 + symp_r + pedal_mech * 0.65,
                    _ => 0.0,
                };
                t[f] = delayed + add;
            }
            self.dpos = (self.dpos + 1) % (2 * lat);
        }
    }

    pub fn process(&mut self, out: &mut [[f32; crate::engine::MAX_BLOCK]; crate::spatial::MAX_CHANNELS], frames: usize, nch: usize, p: &Params) {
        let engine = pidx(p, CL_ENGINE, 3);
        let nch = nch.min(crate::spatial::MAX_CHANNELS);
        if nch < 2 {
            return;
        }

        if engine == ENGINE_PIANO {
            let (wet_gain, body, symp_gain) = self.piano_setup(p);
            let lat = crate::bodyconv::B;
            for f in 0..frames {
                let (cl, cr, belly, symp_l, symp_r, pedal_mech) = self.piano_board(f, body, symp_gain);
                // Latency-align dry strings to BodyConv's B-sample partition latency
                let i = self.dpos;
                let j = (self.dpos + 2 * lat - lat) % (2 * lat);
                for c in 0..nch {
                    let dry = out[c][f];
                    self.dry_delay[c][i] = dry;
                    let delayed = self.dry_delay[c][j];
                    let add = match c {
                        0 => cl * wet_gain + belly * 0.44 + symp_l + pedal_mech * 0.65,
                        1 => cr * wet_gain + belly * 0.44 + symp_r + pedal_mech * 0.65,
                        _ => 0.5 * (cl + cr) * wet_gain + belly * 0.44 + pedal_mech * 0.55,
                    };
                    out[c][f] = delayed + add;
                }
                self.dpos = (self.dpos + 1) % (2 * lat);
            }
            return;
        }

        // ── Organ & Pipe Organ Rack: Scanner Chorus -> 12AX7 Tube Drive -> Physical Dual-Rotor Leslie 122 ─
        let sr = self.sr;
        let vib = p01(p, CL_VIBRATO);
        let drive = p01(p, CL_DRIVE);
        let rot_on = p01(p, CL_ROTARY_ON) > 0.5;
        let rot_mode = pidx(p, CL_ROTARY_FAST, 3); // 0=Chorale slow, 1=Tremolo fast, 2=Brake stop
        let rot_mix = p01(p, CL_ROTARY_MIX);

        let (tgt_horn, tgt_drum) = match rot_mode {
            1 => (6.75f32, 5.85f32),
            2 => (0.0f32, 0.0f32),
            _ => (0.85f32, 0.68f32),
        };
        let horn_inertia = 1.0 - (-1.0 / (0.85 * sr)).exp();
        let drum_inertia = 1.0 - (-1.0 / (2.10 * sr)).exp();
        let chor_inc = TAU * 6.4 / sr;
        let drive_gain = 1.0 + 3.8 * drive * drive;

        for f in 0..frames {
            let mut l = out[0][f];
            let mut r = out[1][f];

            // 1. Hammond Scanner Chorus / Vibrato (delay-line stereo swirl)
            if vib > 0.01 {
                self.chor_buf_l[self.chor_w] = l;
                self.chor_buf_r[self.chor_w] = r;
                self.chor_ph += chor_inc;
                if self.chor_ph > TAU { self.chor_ph -= TAU; }
                let d_l = (0.0022 + 0.0014 * vib * self.chor_ph.sin()) * sr;
                let d_r = (0.0022 + 0.0014 * vib * self.chor_ph.cos()) * sr;
                let rl = read_ring_lin(&self.chor_buf_l, self.chor_w, d_l);
                let rr = read_ring_lin(&self.chor_buf_r, self.chor_w, d_r);
                self.chor_w = (self.chor_w + 1) & (CHOR_BUF - 1);
                let wet = 0.55 * vib;
                l = l * (1.0 - 0.35 * wet) + rl * wet;
                r = r * (1.0 - 0.35 * wet) + rr * wet;
            }

            // 2. Warm 12AX7 Tube Preamp Drive (subtle asymmetric even-harmonic saturation)
            if drive > 0.02 {
                let sl = (l * drive_gain + 0.06 * drive).tanh() - (0.06 * drive).tanh();
                let sr_v = (r * drive_gain + 0.06 * drive).tanh() - (0.06 * drive).tanh();
                let comp = 1.0 / (1.0 + 1.15 * drive);
                l = sl * comp;
                r = sr_v * comp;
            }

            // 3. Physical Dual-Rotor Rotary Speaker (Leslie 122)!
            if rot_on && rot_mix > 0.01 {
                self.horn_hz += (tgt_horn - self.horn_hz) * horn_inertia;
                self.drum_hz += (tgt_drum - self.drum_hz) * drum_inertia;
                self.horn_ph += TAU * self.horn_hz / sr;
                if self.horn_ph > TAU { self.horn_ph -= TAU; }
                self.drum_ph += TAU * self.drum_hz / sr;
                if self.drum_ph > TAU { self.drum_ph -= TAU; }

                // 800 Hz crossover: bass drum rotor + treble horn rotor
                let lo_l = self.xover_lp_l.tick(l);
                let lo_r = self.xover_lp_r.tick(r);
                let lo_m = 0.5 * (lo_l + lo_r);
                let hi_m = 0.5 * ((l - lo_l) + (r - lo_r));

                self.horn_buf[self.rot_w] = hi_m;
                self.drum_buf[self.rot_w] = lo_m;

                // Doppler pitch shift + opposing directional mic radiation lobes!
                let hs = self.horn_ph.sin();
                let hc = self.horn_ph.cos();
                let ds = self.drum_ph.sin();
                let dc = self.drum_ph.cos();

                let dh_l = (0.0028 + 0.0011 * hs) * sr;
                let dh_r = (0.0028 - 0.0011 * hs) * sr;
                let dd_l = (0.0034 + 0.0007 * ds) * sr;
                let dd_r = (0.0034 - 0.0007 * ds) * sr;

                let horn_l = read_ring_lin(&self.horn_buf, self.rot_w, dh_l) * (0.72 + 0.34 * hc);
                let horn_r = read_ring_lin(&self.horn_buf, self.rot_w, dh_r) * (0.72 - 0.34 * hc);
                let drum_l = read_ring_lin(&self.drum_buf, self.rot_w, dd_l) * (0.80 + 0.22 * dc);
                let drum_r = read_ring_lin(&self.drum_buf, self.rot_w, dd_r) * (0.80 - 0.22 * dc);

                self.rot_w = (self.rot_w + 1) & (ROT_BUF - 1);

                let cab_l = self.rot_cab_lp_l.tick(horn_l + drum_l);
                let cab_r = self.rot_cab_lp_r.tick(horn_r + drum_r);
                l = l * (1.0 - rot_mix) + cab_l * rot_mix;
                r = r * (1.0 - rot_mix) + cab_r * rot_mix;
            }

            out[0][f] = l;
            out[1][f] = r;
        }
    }
}

#[inline]
fn read_ring_lin(buf: &[f32], w: usize, delay: f32) -> f32 {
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

    fn hf_ratio(x: &[f32]) -> f32 {
        let d: f32 = x.windows(2).map(|w| (w[1] - w[0]).powi(2)).sum();
        let e: f32 = x.iter().map(|v| v * v).sum();
        (d / e.max(1e-12)).sqrt()
    }

    fn estimate_f0(x: &[f32], expect: f32) -> f32 {
        let n = x.len();
        let mag = |f: f32| -> f32 {
            let w = TAU * f / SR;
            let (mut re, mut im) = (0.0f64, 0.0f64);
            for (i, &v) in x.iter().enumerate() {
                let h = 0.5 - 0.5 * (TAU * i as f32 / n as f32).cos();
                let ph = w * i as f32;
                re += (v * h * ph.cos()) as f64;
                im += (v * h * ph.sin()) as f64;
            }
            (re * re + im * im).sqrt() as f32
        };
        let mut best = (expect, -1.0f32);
        let mut c = -40.0f32;
        while c <= 40.0 {
            let f = expect * 2f32.powf(c / 1200.0);
            let m = mag(f);
            if m > best.1 { best = (f, m); }
            c += 0.5;
        }
        best.0
    }

    #[test]
    fn clavis_concert_grand_plays_in_tune_across_keyboard() {
        let mut p = Params::new();
        p.set(CLAVIS_BASE + CL_ENABLE, 1.0);
        p.set(CLAVIS_BASE + CL_ENGINE, 0.0);
        p.set(CLAVIS_BASE + CL_MODEL, 0.0);
        p.set(CLAVIS_BASE + CL_UNISON, 0.0); // pure pitch test
        for &note in &[36.0f32, 48.0, 60.0, 69.0, 76.0, 84.0] {
            let mut v = ClavisVoice::new(SR);
            let mut rng = Rng(12345);
            v.trigger(midi_to_hz(note), 0.78, &p, &mut rng);
            let n = (0.8 * SR) as usize;
            let mut buf = Vec::with_capacity(n);
            for _ in 0..n {
                let (l, r) = v.render_sample(&p, 1.0, 0.0, &mut rng);
                buf.push(0.5 * (l + r));
            }
            assert!(buf.iter().all(|x| x.is_finite()));
            let r = rms(&buf[(0.05 * SR) as usize..(0.5 * SR) as usize]);
            assert!(r > 0.01, "note {note} too quiet: {r}");
            let f = estimate_f0(&buf[(0.08 * SR) as usize..(0.45 * SR) as usize], midi_to_hz(note));
            let cents = 1200.0 * (f / midi_to_hz(note)).log2();
            assert!(cents.abs() < 10.0, "Concert Grand note {note} off by {cents:+.1} cents");
        }
    }

    #[test]
    fn clavis_piano_models_contrast_and_damper_pedal_sustains() {
        let mut p_grand = Params::new();
        p_grand.set(CLAVIS_BASE + CL_ENABLE, 1.0);
        p_grand.set(CLAVIS_BASE + CL_MODEL, 0.0); // Steinway D

        let mut p_felt = p_grand.clone_values();
        p_felt.set(CLAVIS_BASE + CL_MODEL, 6.0); // Felt Upright
        p_felt.set(CLAVIS_BASE + CL_BRIGHTNESS, 0.22);

        let mut p_harpsi = p_grand.clone_values();
        p_harpsi.set(CLAVIS_BASE + CL_MODEL, 7.0); // Harpsichord
        p_harpsi.set(CLAVIS_BASE + CL_BRIGHTNESS, 0.85);

        let render_one = |p: &Params, pedal: bool| {
            let mut p2 = p.clone_values();
            p2.set(CLAVIS_BASE + CL_PEDAL, if pedal { 1.0 } else { 0.0 });
            let mut v = ClavisVoice::new(SR);
            let mut rng = Rng(777);
            v.trigger(midi_to_hz(60.0), 0.82, &p2, &mut rng);
            let n = (1.1 * SR) as usize;
            let mut out = Vec::with_capacity(n);
            for i in 0..n {
                if i == (0.25 * SR) as usize { v.release(); }
                let (l, r) = v.render_sample(&p2, 1.0, 0.0, &mut rng);
                out.push(0.5 * (l + r));
            }
            out
        };

        let grand_dry = render_one(&p_grand, false);
        let grand_ped = render_one(&p_grand, true);
        let felt = render_one(&p_felt, true);
        let harpsi = render_one(&p_harpsi, true);

        // Damper pedal holds lush sustain far longer than released key!
        let tail_dry = rms(&grand_dry[(0.65 * SR) as usize..]);
        let tail_ped = rms(&grand_ped[(0.65 * SR) as usize..]);
        assert!(tail_ped > tail_dry * 3.0, "damper pedal did not sustain: dry {tail_dry} ped {tail_ped}");

        // Felt piano is warmer/darker than Concert Grand, which is warmer than Harpsichord!
        let hf_felt = hf_ratio(&felt[..(0.35 * SR) as usize]);
        let hf_grand = hf_ratio(&grand_ped[..(0.35 * SR) as usize]);
        let hf_harpsi = hf_ratio(&harpsi[..(0.35 * SR) as usize]);
        assert!(hf_felt < hf_grand && hf_grand < hf_harpsi, "expected felt < grand < harpsi: {hf_felt} < {hf_grand} < {hf_harpsi}");
    }

    #[test]
    fn clavis_pipe_organ_and_tonewheel_rotary_are_audible_and_stable() {
        for (eng, model, rot) in [(ENGINE_PIPE, 0, 0.0), (ENGINE_PIPE, 3, 0.0), (ENGINE_ORGAN, 0, 1.0), (ENGINE_ORGAN, 4, 0.0), (ENGINE_ORGAN, 5, 0.0)] {
            let mut p = Params::new();
            p.set(CLAVIS_BASE + CL_ENABLE, 1.0);
            p.set(CLAVIS_BASE + CL_ENGINE, eng as f32);
            p.set(CLAVIS_BASE + CL_MODEL, model as f32);
            p.set(CLAVIS_BASE + CL_ROTARY_ON, rot);
            p.set(CLAVIS_BASE + CL_ROTARY_FAST, 1.0);
            p.set(CLAVIS_BASE + CL_PERC, 1.0);

            let mut v = ClavisVoice::new(SR);
            let mut rack = ClavisRack::new(SR);
            let mut rng = Rng(99);
            v.trigger(midi_to_hz(60.0), 0.85, &p, &mut rng);

            let mut out = Box::new([[0.0f32; crate::engine::MAX_BLOCK]; crate::spatial::MAX_CHANNELS]);
            let mut e = 0.0f32;
            for blk in 0..80 {
                if blk == 50 { v.release(); }
                rack.clear_bus(128);
                for i in 0..128 {
                    let (l, r) = v.render_sample(&p, 1.0, 0.8, &mut rng);
                    out[0][i] = l;
                    out[1][i] = r;
                    rack.piano_bus[i] = v.board_out;
                }
                rack.process(&mut out, 128, 2, &p);
                for i in 0..128 {
                    assert!(out[0][i].is_finite() && out[1][i].is_finite());
                    e += out[0][i] * out[0][i] + out[1][i] * out[1][i];
                }
            }
            assert!(e > 0.05, "clavis eng={eng} model={model} silent ({e})");
        }
    }
}

#[cfg(test)]
trait CloneParams {
    fn clone_values(&self) -> Params;
}
#[cfg(test)]
impl CloneParams for Params {
    fn clone_values(&self) -> Params {
        Params { v: self.v }
    }
}
