//! KLASMA — Chora's glitch / bass-music synth (`KLASMA_BASE = 3300`).
//!
//! The note-played half of KLASMA (the audio-file slicer is `plajah-fx/src/slicer.rs`):
//! * **Oscillators** — six banks of 8-frame morphing wavetables (Analog, Growl window-sync formant,
//!   Metal hard-sync, Digital PWM+bits, Vocal formant spectra, Harsh fold), band-limited per octave
//!   from one FFT each (built once, shared by every voice), phase-modulated by a sine modulator with
//!   feedback (the FM engine), with up to 7-voice unison × 5-note chord stacks, drift and width.
//! * **Engines** — Wavetable, FM, Reese (detuned stack + moving phaser + drift), Neuro (tuned comb +
//!   fold), Vowel (3-formant talking bank), Stab (chord stacks), Ear-candy FX (risers, downlifters,
//!   impacts, sweeps, lasers, reverse swells, drops, sirens) and Sub/808 (sine + pitch drop).
//! * **Wobble** — tempo-synced or free LFO (sine, tri, saws, square, S&H, smooth random, 8-step
//!   sequence, sharp "wub"), retriggered or locked to the song clock, routed to cutoff, wavetable
//!   position, FM index, vowel, fold, amp, pitch and comb pitch.
//! * **Rack** (per instrument, after the voices) — 3-band upward + downward compression ("OTT"
//!   style), Haas / mid-side / dimension width, mono-below-X bass, bus drive and a soft clipper.

use core::f32::consts::{PI, TAU};
use crate::engine::MAX_BLOCK;
use crate::filter::tanh_fast;
use crate::params::*;
use crate::spatial::MAX_CHANNELS;

// ═══ Wavetables ════════════════════════════════════════════════════════════════
const TSIZE: usize = 1024;
const TLEN: usize = TSIZE + 1; // guard point
const FRAMES: usize = 8;
pub const BANKS: usize = 6;
const MIPS: usize = 8; // mip m keeps harmonics ≤ 512 >> m

static mut TABLES: Vec<f32> = Vec::new();

fn fft(re: &mut [f64], im: &mut [f64], inverse: bool) {
    let n = re.len();
    let mut j = 0;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 { j ^= bit; bit >>= 1; }
        j |= bit;
        if i < j { re.swap(i, j); im.swap(i, j); }
    }
    let mut len = 2;
    while len <= n {
        let ang = 2.0 * std::f64::consts::PI / len as f64 * if inverse { 1.0 } else { -1.0 };
        let (wr, wi) = (ang.cos(), ang.sin());
        let mut i = 0;
        while i < n {
            let (mut cr, mut ci) = (1.0, 0.0);
            for k in 0..len / 2 {
                let (ar, ai) = (re[i + k], im[i + k]);
                let (br, bi) = (re[i + k + len / 2], im[i + k + len / 2]);
                let (tr, ti) = (br * cr - bi * ci, br * ci + bi * cr);
                re[i + k] = ar + tr; im[i + k] = ai + ti;
                re[i + k + len / 2] = ar - tr; im[i + k + len / 2] = ai - ti;
                let ncr = cr * wr - ci * wi;
                ci = cr * wi + ci * wr;
                cr = ncr;
            }
            i += len;
        }
        len <<= 1;
    }
}

/// Vowel formants (F1, F2, F3 Hz; gains) for A, E, I, O, U.
const VOWELS: [[f32; 6]; 5] = [
    [800.0, 1150.0, 2900.0, 1.0, 0.5, 0.12],
    [400.0, 1700.0, 2600.0, 1.0, 0.35, 0.12],
    [300.0, 2250.0, 3000.0, 1.0, 0.25, 0.1],
    [450.0, 800.0, 2830.0, 1.0, 0.6, 0.06],
    [325.0, 700.0, 2530.0, 1.0, 0.3, 0.04],
];

fn vowel_at(x: f32) -> [f32; 6] {
    let f = (x.clamp(0.0, 1.0) * 4.0).min(3.9999);
    let i = f as usize;
    let t = f - i as f32;
    let (a, b) = (VOWELS[i], VOWELS[i + 1]);
    core::array::from_fn(|k| a[k] + (b[k] - a[k]) * t)
}

fn cycle(bank: usize, x: f64, t: f64) -> f64 {
    let tp = 2.0 * std::f64::consts::PI;
    let saw = |t: f64| { let u = (t + 0.5).fract(); 2.0 * u - 1.0 };
    match bank {
        0 => {
            let sine = (tp * t).sin();
            let tri = 2.0 / std::f64::consts::PI * (tp * t).sin().asin();
            let sq = if t < 0.5 { 1.0 } else { -1.0 };
            let s = x * 3.0;
            if s < 1.0 { sine + (tri - sine) * s } else if s < 2.0 { tri + (saw(t) - tri) * (s - 1.0) } else { saw(t) + (sq - saw(t)) * (s - 2.0) }
        }
        1 => { let r = 1.0 + 11.0 * x; (tp * r * t).sin() * (1.0 - t).powf(1.2) + 0.25 * saw(t) }
        2 => { let r = 1.0 + 7.0 * x; ((r * t).fract() * 2.0 - 1.0) * 0.8 + 0.2 * saw(t) }
        3 => {
            let pw = 0.5 - 0.45 * x;
            let p = if t < pw { 1.0 } else { -1.0 } * 0.6 + 0.4 * saw(t);
            let levels = 2f64.powf(6.0 - 4.0 * x);
            (p * levels).round() / levels
        }
        5 => { let g = 1.0 + 7.0 * x; (std::f64::consts::FRAC_PI_2 * g * saw(t)).sin() }
        _ => 0.0,
    }
}

fn build_tables() -> Vec<f32> {
    let mut out = vec![0.0f32; BANKS * FRAMES * MIPS * TLEN];
    let mut re = vec![0.0f64; TSIZE];
    let mut im = vec![0.0f64; TSIZE];
    for bank in 0..BANKS {
        for fr in 0..FRAMES {
            let x = fr as f64 / (FRAMES - 1) as f64;
            let mut spec_re = vec![0.0f64; TSIZE];
            let mut spec_im = vec![0.0f64; TSIZE];
            if bank == 4 {
                // Vocal: harmonics of a 110 Hz reference shaped by the vowel formants.
                let v = vowel_at(x as f32);
                for k in 1..TSIZE / 2 {
                    let f = k as f64 * 110.0;
                    let mut a = 0.015 / k as f64;
                    for i in 0..3 {
                        let bw = 70.0 + 0.06 * v[i] as f64;
                        a += v[3 + i] as f64 * (-((f - v[i] as f64) / bw).powi(2)).exp();
                    }
                    spec_im[k] = -a * 0.5; // sine phase
                }
            } else {
                for i in 0..TSIZE { re[i] = cycle(bank, x, i as f64 / TSIZE as f64); im[i] = 0.0; }
                fft(&mut re, &mut im, false);
                spec_re.copy_from_slice(&re);
                spec_im.copy_from_slice(&im);
            }
            spec_re[0] = 0.0; spec_im[0] = 0.0;
            let mut norm = 0.0f64;
            for m in 0..MIPS {
                let maxh = (TSIZE / 2) >> m;
                for k in 0..TSIZE {
                    let h = if k <= TSIZE / 2 { k } else { TSIZE - k };
                    let keep = h >= 1 && h < maxh;
                    re[k] = if keep { spec_re[k] } else { 0.0 };
                    im[k] = if keep { spec_im[k] } else { 0.0 };
                }
                if bank == 4 { for k in 1..TSIZE / 2 { re[TSIZE - k] = re[k]; im[TSIZE - k] = -im[k]; } }
                fft(&mut re, &mut im, true);
                if m == 0 { norm = re.iter().fold(0.0f64, |a, v| a.max(v.abs())).max(1e-9); }
                let base = ((bank * FRAMES + fr) * MIPS + m) * TLEN;
                for i in 0..TSIZE { out[base + i] = (re[i] / norm) as f32; }
                out[base + TSIZE] = out[base];
            }
        }
    }
    out
}

fn tables() -> &'static [f32] {
    unsafe {
        let t = &mut *(&raw mut TABLES);
        if t.is_empty() { *t = build_tables(); }
        t.as_slice()
    }
}

#[inline(always)]
fn wt_frame(t: &[f32], base: usize, ph: f32) -> f32 {
    let x = ph * TSIZE as f32;
    let i = x as usize & (TSIZE - 1);
    let f = x - x.floor();
    let a = t[base + i];
    a + (t[base + i + 1] - a) * f
}

/// Mip for a fundamental `hz`: the first whose top harmonic stays under Nyquist.
#[inline]
fn mip_for(hz: f32, sr: f32) -> usize {
    let top = 512.0 * hz.abs().max(1.0) / (0.5 * sr);
    if top <= 1.0 { 0 } else { (top.log2().ceil() as usize).min(MIPS - 1) }
}

// ═══ Small DSP pieces ══════════════════════════════════════════════════════════
#[derive(Clone, Copy, Default)]
struct Zdf { ic1: f32, ic2: f32 }
impl Zdf {
    #[inline(always)]
    fn run(&mut self, x: f32, g: f32, k: f32) -> (f32, f32, f32) {
        let a1 = 1.0 / (1.0 + g * (g + k));
        let v3 = x - self.ic2;
        let v1 = a1 * self.ic1 + g * a1 * v3;
        let v2 = self.ic2 + g * v1;
        self.ic1 = 2.0 * v1 - self.ic1;
        self.ic2 = 2.0 * v2 - self.ic2;
        (v2, v1, x - k * v1 - v2)
    }
}

/// The frequency to pick a wavetable mip for under phase modulation. PM deviates harmonic n by n × the
/// index, so its peak instantaneous frequency is n·f0·(1 + index·ratio): size the table for that peak.
#[inline]
fn fm_hz_eff(f0: f32, idx: f32, ratio: f32, fb: f32, _sr: f32) -> f32 {
    f0 * (1.0 + idx * ratio * (1.0 + fb))
}

/// 2:1 half-band decimator (15 taps) for the oversampled shaper.
#[derive(Clone, Copy, Default)]
struct HalfBand { z: [f32; 16], i: usize }
impl HalfBand {
    const H: [f32; 4] = [0.3150, -0.0898, 0.0349, -0.0101];
    /// Push two oversampled values (even, odd); returns one output sample.
    #[inline(always)]
    fn push(&mut self, a: f32, b: f32) -> f32 {
        self.z[self.i] = a; self.z[(self.i + 1) & 15] = b;
        self.i = (self.i + 2) & 15;
        // newest at i-1; centre tap 7 samples back from the newest.
        let at = |k: usize, z: &[f32; 16], i: usize| z[(i + 16 - 1 - k) & 15];
        let c = 7;
        let mut y = 0.5 * at(c, &self.z, self.i);
        for (j, h) in Self::H.iter().enumerate() {
            let o = 2 * j + 1;
            y += h * (at(c - o, &self.z, self.i) + at(c + o, &self.z, self.i));
        }
        y
    }
}

/// log(cosh(x)), stable for large |x| — the antiderivative of tanh.
#[inline(always)]
fn logcosh(x: f32) -> f32 { let a = x.abs(); a + (-2.0 * a).exp().ln_1p() - core::f32::consts::LN_2 }

#[inline(always)]
fn shaper(t: u32, u: f32, b: f32) -> f32 {
    match t {
        1 => u.clamp(-1.0, 1.0),
        2 => (u * PI * 0.5).sin(),
        4 => u.abs().tanh() * 1.2 - 0.3,
        5 => (u + b).tanh() - b.tanh(),
        _ => u.tanh(),
    }
}

#[inline(always)]
fn shaper_ad(t: u32, u: f32, b: f32) -> f32 {
    match t {
        1 => { let a = u.abs(); if a <= 1.0 { 0.5 * u * u } else { a - 0.5 } }
        2 => -(u * PI * 0.5).cos() * (2.0 / PI),
        4 => 1.2 * u.signum() * logcosh(u) - 0.3 * u,
        5 => logcosh(u + b) - b.tanh() * u,
        _ => logcosh(u),
    }
}

/// First-order antiderivative anti-aliasing: the shaper averaged over the step between samples,
/// which removes most of the fold-back a waveshaper makes at 48 kHz without oversampling.
#[inline(always)]
fn adaa1(t: u32, u: f32, prev: f32, b: f32) -> f32 {
    let dx = u - prev;
    if dx.abs() < 1e-3 { shaper(t, 0.5 * (u + prev), b) } else { (shaper_ad(t, u, b) - shaper_ad(t, prev, b)) / dx }
}

#[inline]
fn g_of(fc: f32, sr: f32) -> f32 { (PI * fc.clamp(10.0, sr * 0.45) / sr).tan() }

#[derive(Clone, Copy, Default)]
struct Adsr { stage: u8, v: f32 }
impl Adsr {
    fn gate(&mut self, on: bool) { if on { self.stage = 1; } else if self.stage != 0 { self.stage = 4; } }
    #[inline(always)]
    fn tick(&mut self, a_inc: f32, d_coef: f32, s: f32, r_coef: f32) -> f32 {
        match self.stage {
            1 => { self.v += a_inc; if self.v >= 1.0 { self.v = 1.0; self.stage = 2; } }
            2 => { self.v = s + (self.v - s) * d_coef; if (self.v - s).abs() < 1e-4 { self.stage = 3; } }
            3 => self.v = s,
            4 => { self.v *= r_coef; if self.v < 1e-5 { self.v = 0.0; self.stage = 0; } }
            _ => self.v = 0.0,
        }
        self.v
    }
}

#[inline]
fn coef(sec: f32, sr: f32) -> f32 { (-1.0 / (sec.max(0.0005) * sr * 0.25)).exp() }

#[derive(Clone, Copy)]
struct Rng(u32);
impl Rng {
    #[inline(always)]
    fn uni(&mut self) -> f32 { let mut x = self.0; x ^= x << 13; x ^= x >> 17; x ^= x << 5; self.0 = x; (x >> 8) as f32 / 16_777_216.0 }
    #[inline(always)]
    fn bi(&mut self) -> f32 { self.uni() * 2.0 - 1.0 }
}

const CHORDS: [&[f32]; 8] = [&[0.0], &[0.0, 12.0], &[0.0, 7.0], &[0.0, 3.0, 7.0], &[0.0, 4.0, 7.0], &[0.0, 3.0, 7.0, 10.0], &[0.0, 5.0, 7.0], &[0.0, 3.0, 7.0, 10.0, 14.0]];
const MAX_OSC: usize = 21;

/// Block-cached parameters.
#[derive(Clone, Copy, Default)]
struct K {
    engine: u32, bank: usize, pos: f32, ratio: f32, index: f32, fb: f32, detune: f32, unison: usize, width: f32,
    vowel: f32, fold: f32, sub: f32, sub_div: f32, noise: f32, ftype: u32, cutoff: f32, res: f32, fdrive: f32, fenv: f32,
    penv_amt: f32, penv_time: f32, wob_rate: f32, wob_sync: bool, wob_shape: u32, wob_depth: f32, wob_dest: u32,
    steps: [f32; 8], nsteps: usize, smooth: f32, dist_type: u32, dist_drive: f32, dist_mix: f32, glide: f32, level: f32,
    fx_mode: u32, fx_time: f32, phaser: f32, drift: f32, comb: f32, comb_ratio: f32, chord: usize, vel_sens: f32, retrig: bool,
    arp_rate: f32, arp_mode: u32, arp_oct: usize, arp_gate: f32,
}

impl K {
    fn read(p: &Params) -> Self {
        let g = |i: u32| p.get(KLASMA_BASE + i);
        K {
            engine: g(KL_ENGINE).round().clamp(0.0, 7.0) as u32,
            bank: g(KL_WT_BANK).round().clamp(0.0, (BANKS - 1) as f32) as usize,
            pos: g(KL_WT_POS).clamp(0.0, 1.0),
            ratio: g(KL_FM_RATIO).clamp(0.25, 16.0),
            index: g(KL_FM_INDEX).clamp(0.0, 1.0) * 10.0,
            fb: g(KL_FM_FEEDBACK).clamp(0.0, 1.0),
            detune: g(KL_DETUNE).clamp(0.0, 1.0) * 60.0,
            unison: g(KL_UNISON).round().clamp(1.0, 7.0) as usize,
            width: g(KL_WIDTH).clamp(0.0, 1.0),
            vowel: g(KL_VOWEL).clamp(0.0, 1.0),
            fold: g(KL_FOLD).clamp(0.0, 1.0),
            sub: g(KL_SUB).clamp(0.0, 1.0),
            sub_div: if g(KL_SUB_OCT) > 0.5 { 0.25 } else { 0.5 },
            noise: g(KL_NOISE).clamp(0.0, 1.0),
            ftype: g(KL_FILTER_TYPE).round().clamp(0.0, 5.0) as u32,
            cutoff: g(KL_CUTOFF).clamp(0.0, 1.0),
            res: g(KL_RES).clamp(0.0, 1.0),
            fdrive: g(KL_FILTER_DRIVE).clamp(0.0, 1.0),
            fenv: g(KL_FENV_AMT).clamp(-1.0, 1.0),
            penv_amt: g(KL_PENV_AMT).clamp(-48.0, 48.0),
            penv_time: g(KL_PENV_TIME).clamp(0.001, 4.0),
            wob_rate: g(KL_WOB_RATE).clamp(0.01, 40.0),
            wob_sync: g(KL_WOB_SYNC) > 0.5,
            wob_shape: g(KL_WOB_SHAPE).round().clamp(0.0, 8.0) as u32,
            wob_depth: g(KL_WOB_DEPTH).clamp(0.0, 1.0),
            wob_dest: g(KL_WOB_DEST).max(0.0) as u32,
            steps: core::array::from_fn(|i| g(KL_WOB_STEP0 + i as u32).clamp(0.0, 1.0)),
            nsteps: g(KL_WOB_STEPS).round().clamp(1.0, 8.0) as usize,
            smooth: g(KL_WOB_SMOOTH).clamp(0.0, 1.0),
            dist_type: g(KL_DIST_TYPE).round().clamp(0.0, 5.0) as u32,
            dist_drive: g(KL_DIST_DRIVE).clamp(0.0, 1.0),
            dist_mix: g(KL_DIST_MIX).clamp(0.0, 1.0),
            glide: g(KL_GLIDE).clamp(0.0, 4.0),
            level: g(KL_LEVEL).clamp(0.0, 1.5),
            fx_mode: g(KL_FX_MODE).round().clamp(0.0, 11.0) as u32,
            fx_time: g(KL_FX_TIME).clamp(0.1, 16.0),
            phaser: g(KL_PHASER).clamp(0.0, 1.0),
            drift: g(KL_DRIFT).clamp(0.0, 1.0),
            comb: g(KL_COMB).clamp(0.0, 1.0),
            comb_ratio: g(KL_COMB_RATIO).clamp(0.25, 8.0),
            chord: g(KL_CHORD).round().clamp(0.0, 7.0) as usize,
            vel_sens: g(KL_VEL_SENS).clamp(0.0, 1.0),
            retrig: g(KL_WOB_RETRIG) > 0.5,
            arp_rate: g(KL_ARP_RATE).clamp(0.0, 16.0),
            arp_mode: g(KL_ARP_MODE).round().clamp(0.0, 3.0) as u32,
            arp_oct: g(KL_ARP_OCT).round().clamp(1.0, 4.0) as usize,
            arp_gate: g(KL_ARP_GATE).clamp(0.05, 1.0),
        }
    }
}

/// Defaults (mirrored by services/melos/instruments/klasma/params.ts).
#[cfg_attr(not(test), allow(dead_code))]
pub fn klasma_defaults(p: &mut Params) {
    let d: &[(u32, f32)] = &[
        (KL_ENGINE, 0.0), (KL_WT_POS, 0.66), (KL_WT_BANK, 0.0), (KL_FM_RATIO, 1.0), (KL_FM_INDEX, 0.0), (KL_FM_FEEDBACK, 0.0),
        (KL_DETUNE, 0.2), (KL_UNISON, 1.0), (KL_WIDTH, 0.5), (KL_VOWEL, 0.0), (KL_FOLD, 0.0), (KL_SUB, 0.4), (KL_SUB_OCT, 0.0),
        (KL_NOISE, 0.0), (KL_FILTER_TYPE, 0.0), (KL_CUTOFF, 0.75), (KL_RES, 0.2), (KL_FILTER_DRIVE, 0.2), (KL_FENV_AMT, 0.0),
        (KL_AMP_A, 0.003), (KL_AMP_D, 0.3), (KL_AMP_S, 1.0), (KL_AMP_R, 0.12), (KL_FENV_A, 0.003), (KL_FENV_D, 0.25), (KL_FENV_S, 0.0), (KL_FENV_R, 0.2),
        (KL_PENV_AMT, 0.0), (KL_PENV_TIME, 0.05), (KL_WOB_RATE, 2.0), (KL_WOB_SYNC, 1.0), (KL_WOB_SHAPE, 0.0), (KL_WOB_DEPTH, 0.0), (KL_WOB_DEST, 1.0),
        (KL_WOB_STEPS, 8.0), (KL_WOB_SMOOTH, 0.1), (KL_DIST_TYPE, 0.0), (KL_DIST_DRIVE, 0.0), (KL_DIST_MIX, 1.0), (KL_GLIDE, 0.0), (KL_MONO, 0.0),
        (KL_LEVEL, 0.8), (KL_FX_MODE, 0.0), (KL_FX_TIME, 2.0), (KL_PHASER, 0.0), (KL_DRIFT, 0.0), (KL_COMB, 0.0), (KL_COMB_RATIO, 1.0), (KL_CHORD, 0.0),
        (KL_VEL_SENS, 0.3), (KL_WOB_RETRIG, 1.0), (KL_OTT_DEPTH, 0.0), (KL_OTT_TIME, 0.5), (KL_OTT_UP, 1.0), (KL_OTT_DOWN, 1.0), (KL_OTT_GAIN, 0.0),
        (KL_OTT_XLO, 120.0), (KL_OTT_XHI, 2500.0), (KL_STEREO_MODE, 0.0), (KL_STEREO_AMT, 0.0), (KL_BASS_MONO, 120.0), (KL_BUS_DRIVE, 0.0), (KL_BUS_CLIP, 1.0),
        (KL_ARP_RATE, 0.0), (KL_ARP_MODE, 0.0), (KL_ARP_OCT, 1.0), (KL_ARP_GATE, 0.5), (KL_AIR, 0.0), (KL_SHIMMER, 0.0), (KL_GLITCH, 0.0), (KL_GLITCH_RATE, 4.0),
    ];
    for &(i, v) in d { p.set(KLASMA_BASE + i, v); }
    for i in 0..8 { p.set(KLASMA_BASE + KL_WOB_STEP0 + i, [1.0, 0.2, 0.7, 0.0, 1.0, 0.5, 0.3, 0.8][i as usize]); }
}

// ═══ Voice ═════════════════════════════════════════════════════════════════════
pub struct KlasmaVoice {
    sr: f32,
    pub note: f32,
    target: f32,
    vel: f32,
    amp: Adsr,
    fenv: Adsr,
    t: f32,
    penv: f32,
    ph: [f32; MAX_OSC],
    mph: [f32; MAX_OSC],
    mprev: [f32; MAX_OSC],
    drift_ph: [f32; MAX_OSC],
    sub_ph: f32,
    wob_ph: f64,
    wob_hold: f32,
    wob_prev: f32,
    wob_next: f32,
    wob_out: f32,
    flt: [[Zdf; 2]; 2],
    fmt: [[Zdf; 3]; 2],
    comb: [Vec<f32>; 2],
    comb_w: usize,
    ap: [[f32; 4]; 2],
    ap_fb: [f32; 2],
    phaser_ph: f32,
    fxf: [Zdf; 2],
    fx_ph: [f32; 3],
    crush_hold: [f32; 2],
    crush_n: u32,
    dc: [[f32; 2]; 2],
    rng: Rng,
    pub song_beats: f64,
    done: bool,
    arp_ph: f64,
    arp_step: i64,
    arp_base: i64,
    arp_semi: f32,
    arp_amp: f32,
    arp_count: u32,
    /// Previous shaper inputs for the anti-aliased (ADAA) distortion and folder.
    adaa: [f32; 2],
    fold_x: [f32; 2],
    os: [HalfBand; 2],
    fx_hz: [f32; 2],
    fx_env: [f32; 2],
    fx_pan: [f32; 2],
    fx_slot: usize,
}

impl KlasmaVoice {
    pub fn new(sr: f32) -> Self {
        let _ = tables();
        Self {
            sr, note: 60.0, target: 60.0, vel: 1.0, amp: Adsr::default(), fenv: Adsr::default(), t: 0.0, penv: 0.0,
            ph: [0.0; MAX_OSC], mph: [0.0; MAX_OSC], mprev: [0.0; MAX_OSC], drift_ph: [0.0; MAX_OSC], sub_ph: 0.0,
            wob_ph: 0.0, wob_hold: 0.0, wob_prev: 0.0, wob_next: 0.0, wob_out: 0.0,
            flt: [[Zdf::default(); 2]; 2], fmt: [[Zdf::default(); 3]; 2],
            comb: [vec![0.0; 8192], vec![0.0; 8192]], comb_w: 0,
            ap: [[0.0; 4]; 2], ap_fb: [0.0; 2], phaser_ph: 0.0,
            fxf: [Zdf::default(); 2], fx_ph: [0.0; 3], crush_hold: [0.0; 2], crush_n: 0, dc: [[0.0; 2]; 2],
            rng: Rng(0x4B4C_4153), song_beats: 0.0, done: true,
            arp_ph: 0.0, arp_step: i64::MIN, arp_base: 0, arp_semi: 0.0, arp_amp: 1.0, arp_count: 0,
            adaa: [0.0; 2], fold_x: [0.0; 2], os: [HalfBand::default(); 2], fx_hz: [0.0; 2], fx_env: [0.0; 2], fx_pan: [0.0; 2], fx_slot: 0,
        }
    }

    pub fn set_sample_rate(&mut self, sr: f32) { self.sr = sr.max(8000.0); }

    pub fn trigger(&mut self, note: f32, vel: f32, p: &Params, glide_from: Option<f32>, seed: u32) {
        let k = K::read(p);
        self.rng = Rng(seed | 1);
        self.target = note;
        self.note = match glide_from { Some(f) if k.glide > 0.0005 => f, _ => note };
        self.vel = vel.clamp(0.0, 1.0);
        self.amp = Adsr::default();
        self.fenv = Adsr::default();
        self.amp.gate(true);
        self.fenv.gate(true);
        self.t = 0.0;
        self.penv = k.penv_amt;
        let n = (k.unison * CHORDS[k.chord].len()).min(MAX_OSC);
        for i in 0..MAX_OSC {
            self.ph[i] = if n > 1 { self.rng.uni() } else { 0.0 };
            self.mph[i] = 0.0;
            self.mprev[i] = 0.0;
            self.drift_ph[i] = self.rng.uni();
        }
        self.sub_ph = 0.0;
        if k.retrig { self.wob_ph = 0.0; }
        self.wob_hold = self.rng.uni();
        self.wob_prev = self.wob_hold;
        self.wob_next = self.rng.uni();
        self.flt = [[Zdf::default(); 2]; 2];
        self.fmt = [[Zdf::default(); 3]; 2];
        for c in self.comb.iter_mut() { c.iter_mut().for_each(|v| *v = 0.0); }
        self.ap = [[0.0; 4]; 2];
        self.ap_fb = [0.0; 2];
        self.fxf = [Zdf::default(); 2];
        self.fx_ph = [0.0; 3];
        self.dc = [[0.0; 2]; 2];
        self.arp_step = i64::MIN;
        self.arp_count = 0;
        self.arp_amp = 1.0;
        self.arp_semi = 0.0;
        self.adaa = [0.0; 2];
        self.fold_x = [0.0; 2];
        self.os = [HalfBand::default(); 2];
        self.fx_env = [0.0; 2];
        self.fx_hz = [0.0; 2];
        self.done = false;
    }

    /// Mono legato: slide to the new note without restarting envelopes or the wobble.
    pub fn slur(&mut self, note: f32, vel: f32) { self.target = note; self.vel = vel.clamp(0.0, 1.0); if self.amp.stage == 4 { self.amp.gate(true); self.fenv.gate(true); } }

    pub fn release(&mut self) { self.amp.gate(false); self.fenv.gate(false); }
    pub fn reset(&mut self) { self.amp = Adsr::default(); self.done = true; }
    pub fn is_quiet(&self) -> bool { self.done }

    fn wobble(&mut self, k: &K, bps: f32) -> f32 {
        let hz = if k.wob_sync { bps * k.wob_rate } else { k.wob_rate };
        let prev = self.wob_ph;
        self.wob_ph += (hz / self.sr) as f64;
        let wrapped = self.wob_ph.floor() > prev.floor();
        let p = self.wob_ph.fract() as f32;
        if wrapped { self.wob_prev = self.wob_next; self.wob_next = self.rng.uni(); self.wob_hold = self.wob_next; }
        let raw = match k.wob_shape {
            1 => 1.0 - (1.0 - 2.0 * p).abs(),
            2 => 1.0 - p,
            3 => p,
            4 => if p < 0.5 { 1.0 } else { 0.0 },
            5 => self.wob_hold,
            6 => { let s = 0.5 - 0.5 * (PI * p).cos(); self.wob_prev + (self.wob_next - self.wob_prev) * s }
            7 => k.steps[((p * k.nsteps as f32) as usize).min(k.nsteps - 1)],
            8 => { let s = 0.5 - 0.5 * (TAU * p).cos(); s * s * s }
            _ => 0.5 - 0.5 * (TAU * p).cos(),
        };
        let stepped = matches!(k.wob_shape, 4 | 5 | 7);
        if stepped && k.smooth > 0.0 {
            let c = (-1.0 / (k.smooth * 0.03 * self.sr).max(1.0)).exp();
            self.wob_out = raw + (self.wob_out - raw) * c;
        } else { self.wob_out = raw; }
        self.wob_out
    }

    /// Ear-candy generator (engine 6). Returns stereo and whether it has finished.
    fn fx_sample(&mut self, k: &K, f0: f32, bps: f32) -> (f32, f32) {
        let sr = self.sr;
        let t = self.t;
        let tt = k.fx_time;
        let u = (t / tt).clamp(0.0, 1.0);
        let tab = tables();
        let saw_base = ((0 * FRAMES + 5) * MIPS) * TLEN;
        let (nl, nr) = (self.rng.bi(), self.rng.bi());
        let osc = |ph: &mut f32, hz: f32| -> f32 { *ph = (*ph + hz / sr).fract(); wt_frame(tab, saw_base + mip_for(hz, sr) * TLEN, *ph) };
        let (l, r) = match k.fx_mode {
            0 => {
                let fc = 300.0 * 40f32.powf(u);
                let g = g_of(fc, sr);
                let a = self.fxf[0].run(nl, g, 0.5).1;
                let b = self.fxf[1].run(nr, g, 0.5).1;
                let s = osc(&mut self.fx_ph[0], f0 * 2f32.powf(u)) * 0.35;
                let amp = u.powf(1.5);
                ((a * 0.9 + s) * amp, (b * 0.9 + s) * amp)
            }
            1 => {
                let fc = 8000.0 * (60.0f32 / 8000.0).powf(u);
                let g = g_of(fc, sr);
                let a = self.fxf[0].run(nl, g, 1.0).2;
                let b = self.fxf[1].run(nr, g, 1.0).2;
                let s = osc(&mut self.fx_ph[0], f0 * 2f32.powf((24.0 - 36.0 * u) / 12.0)) * 0.35;
                let amp = (1.0 - u).powf(1.2);
                if u >= 1.0 { self.done = true; }
                ((a * 0.6 + s) * amp, (b * 0.6 + s) * amp)
            }
            2 => {
                let hz = f0 * 2f32.powf(24.0 * (-t / 0.04).exp() / 12.0);
                self.fx_ph[0] = (self.fx_ph[0] + hz / sr).fract();
                let sub = (TAU * self.fx_ph[0]).sin() * (-t / (tt * 0.45)).exp();
                let g = g_of(3000.0, sr);
                let burst = (-t / 0.06).exp();
                let a = self.fxf[0].run(nl, g, 1.2).0 * burst;
                let b = self.fxf[1].run(nr, g, 1.2).0 * burst;
                let click = if t < 0.002 { 1.0 - t / 0.002 } else { 0.0 };
                if t > tt * 3.0 { self.done = true; }
                (tanh_fast(1.6 * sub) + a + click * 0.5, tanh_fast(1.6 * sub) + b + click * 0.5)
            }
            3 => {
                let s = (PI * u).sin();
                let g = g_of(200.0 * 60f32.powf(s), sr);
                let a = self.fxf[0].run(nl, g, 0.18).1;
                let b = self.fxf[1].run(nr, g, 0.18).1;
                if u >= 1.0 { self.done = true; }
                (a * s.sqrt() * 0.8, b * s.sqrt() * 0.8)
            }
            4 => {
                let semis = 36.0 * (-t / (tt * 0.15)).exp() - 12.0 * u;
                let hz = f0 * 2f32.powf(semis / 12.0);
                self.fx_ph[1] = (self.fx_ph[1] + 2.0 * hz / sr).fract();
                self.fx_ph[0] = (self.fx_ph[0] + hz / sr).fract();
                let y = (TAU * self.fx_ph[0] + 2.0 * (TAU * self.fx_ph[1]).sin()).sin() * (-t / tt).exp();
                if t > tt * 4.0 { self.done = true; }
                (y, y)
            }
            5 => {
                let g = g_of(3000.0, sr);
                let a = self.fxf[0].run(nl, g, 0.9).2;
                let b = self.fxf[1].run(nr, g, 0.9).2;
                self.fx_ph[0] = (self.fx_ph[0] + 3170.0 / sr).fract();
                self.fx_ph[1] = (self.fx_ph[1] + 4730.0 / sr).fract();
                let ring = (TAU * self.fx_ph[0]).sin() * (TAU * self.fx_ph[1]).sin() * 0.25;
                let amp = if u >= 1.0 { self.done = true; 0.0 } else { u * u * u };
                ((a + ring) * amp, (b + ring) * amp)
            }
            6 => {
                let hz = f0 * (1.0 - u).max(0.0).powf(1.5);
                let s = osc(&mut self.fx_ph[0], hz) * (1.0 - u).powf(0.3);
                if u >= 1.0 { self.done = true; }
                (s, s)
            }
            8 => {
                // Chirp: a bright FM blip that shoots up four octaves and dies away.
                let up = 4.0 * (1.0 - (-t / (tt * 0.12)).exp());
                let hz = f0 * 2f32.powf(up);
                self.fx_ph[0] = (self.fx_ph[0] + hz / sr).fract();
                self.fx_ph[1] = (self.fx_ph[1] + 2.0 * hz / sr).fract();
                let env = (-t / (tt * 0.18)).exp() * (t / 0.0015).min(1.0);
                let y = (TAU * self.fx_ph[0] + 1.2 * env * (TAU * self.fx_ph[1]).sin()).sin() * env;
                if t > tt * 1.5 { self.done = true; }
                (y, y)
            }
            9 => {
                // Data bleeps: the computer talking — random square-wave tones on a tempo grid, some steps silent.
                let rate = bps.max(0.5) * (16.0 / tt).clamp(2.0, 32.0);
                self.fx_ph[2] += rate / sr;
                if self.fx_ph[2] >= 1.0 || t == 0.0 {
                    self.fx_ph[2] = self.fx_ph[2].fract();
                    let mult = [1.0f32, 1.5, 2.0, 3.0, 4.0, 6.0, 8.0, 12.0][(self.rng.uni() * 8.0) as usize & 7];
                    self.fx_hz[0] = f0 * mult;
                    self.fx_env[0] = if self.rng.uni() < 0.72 { 1.0 } else { 0.0 };
                    self.fx_pan[0] = self.rng.bi() * 0.7;
                }
                let hz = self.fx_hz[0];
                self.fx_ph[0] = (self.fx_ph[0] + hz / sr).fract();
                let base = saw_base + mip_for(hz, sr) * TLEN;
                let sq = wt_frame(tab, base, self.fx_ph[0]) - wt_frame(tab, base, (self.fx_ph[0] + 0.5).fract());
                let fr = self.fx_ph[2];
                let step_n = sr / rate;
                let env = self.fx_env[0] * (-fr * 3.5).exp() * (fr * step_n / 48.0).min(1.0) * ((1.0 - fr) * step_n / 48.0).min(1.0);
                let y = sq * 0.45 * env;
                (y * (1.0 - self.fx_pan[0]), y * (1.0 + self.fx_pan[0]))
            }
            10 => {
                // Zap: a short FM laser hit with a click — a fraction of a second.
                let kk = (-t / (tt * 0.03)).exp();
                let hz = f0 * (1.0 + 15.0 * kk);
                self.fx_ph[0] = (self.fx_ph[0] + hz / sr).fract();
                self.fx_ph[1] = (self.fx_ph[1] + 1.5 * hz / sr).fract();
                let env = (-t / (tt * 0.07)).exp();
                let click = if t < 0.002 { (1.0 - t / 0.002) * 0.4 } else { 0.0 };
                let y = (TAU * self.fx_ph[0] + 4.0 * kk * (TAU * self.fx_ph[1]).sin()).sin() * env;
                if t > tt * 0.6 { self.done = true; }
                (y + click * nl, y + click * nr)
            }
            11 => {
                // Glitter: bright random pings on the note's upper harmonics, scattered across the stereo field.
                let per_sec = (12.0 / tt).clamp(2.0, 60.0);
                if self.rng.uni() < per_sec / sr {
                    let s = self.fx_slot ^ 1;
                    self.fx_slot = s;
                    self.fx_hz[s] = f0 * [4.0f32, 6.0, 8.0, 10.0, 12.0, 16.0, 20.0, 24.0][(self.rng.uni() * 8.0) as usize & 7];
                    while self.fx_hz[s] > 9000.0 { self.fx_hz[s] *= 0.5; }
                    self.fx_env[s] = 1.0;
                    self.fx_pan[s] = self.rng.bi() * 0.9;
                    self.fx_ph[s] = 0.0;
                }
                let dec = (-1.0 / (0.07 * sr)).exp();
                let (mut a, mut b) = (0.0, 0.0);
                for s in 0..2 {
                    if self.fx_env[s] < 1e-4 { continue; }
                    self.fx_ph[s] = (self.fx_ph[s] + self.fx_hz[s] / sr).fract();
                    let y = (TAU * self.fx_ph[s]).sin() * self.fx_env[s] * 0.5;
                    self.fx_env[s] *= dec;
                    a += y * (1.0 - self.fx_pan[s]);
                    b += y * (1.0 + self.fx_pan[s]);
                }
                (a, b)
            }
            _ => {
                self.fx_ph[2] = (self.fx_ph[2] + (2.0 + 4.0 * u) / sr).fract();
                let hz = f0 * 2f32.powf(7.0 * (TAU * self.fx_ph[2]).sin() / 12.0);
                let s = osc(&mut self.fx_ph[0], hz) * 0.8;
                (s, s)
            }
        };
        (l, r)
    }

    /// Render `frames` into l/r (overwrites). `start_delay` counts down silent frames first.
    pub fn render(&mut self, l: &mut [f32], r: &mut [f32], frames: usize, p: &Params, bps: f32, start_delay: &mut u32) {
        l[..frames].fill(0.0);
        r[..frames].fill(0.0);
        if self.done { return; }
        let k = K::read(p);
        let sr = self.sr;
        let tab = tables();
        let g = |i: u32| p.get(KLASMA_BASE + i);
        let a_inc = 1.0 / (g(KL_AMP_A).max(0.0005) * sr);
        let (d_c, s_v, r_c) = (coef(g(KL_AMP_D), sr), g(KL_AMP_S).clamp(0.0, 1.0), coef(g(KL_AMP_R).max(0.003), sr));
        let fa_inc = 1.0 / (g(KL_FENV_A).max(0.0005) * sr);
        let (fd_c, fs_v, fr_c) = (coef(g(KL_FENV_D), sr), g(KL_FENV_S).clamp(0.0, 1.0), coef(g(KL_FENV_R), sr));
        let p_dec = (-1.0 / (k.penv_time * sr)).exp();
        let glide_c = if k.glide > 0.0005 { (-1.0 / (k.glide * 0.25 * sr)).exp() } else { 0.0 };
        // Arpeggiator: the chord's notes over N octaves, one per step on the song grid, instead of stacked.
        let arp_on = k.arp_rate > 0.0 && k.engine != 6;
        let chord: &[f32] = if arp_on { CHORDS[0] } else { CHORDS[k.chord] };
        let mut seq = [0.0f32; 48];
        let mut nseq = 0usize;
        if arp_on {
            for o in 0..k.arp_oct { for &c in CHORDS[k.chord] { seq[nseq] = c + 12.0 * o as f32; nseq += 1; } }
            if k.arp_mode == 2 && nseq > 2 { for j in (1..nseq - 1).rev() { seq[nseq + (nseq - 2 - j)] = seq[j]; } nseq += nseq - 2; }
            self.arp_ph = self.song_beats * k.arp_rate as f64;
        }
        let arp_inc = (bps.max(0.01) * k.arp_rate / sr) as f64;
        let arp_slew = 1.0 - (-1.0 / (0.0012 * sr)).exp();
        let uni = k.unison.min(MAX_OSC / chord.len()).max(1);
        let nosc = uni * chord.len();
        // Unison spread (cents) and pans.
        let mut cents = [0.0f32; MAX_OSC];
        let mut pan_l = [0.0f32; MAX_OSC];
        let mut pan_r = [0.0f32; MAX_OSC];
        let mut ratio = [1.0f32; MAX_OSC];
        for c in 0..chord.len() {
            for u in 0..uni {
                let i = c * uni + u;
                let x = if uni > 1 { u as f32 / (uni - 1) as f32 * 2.0 - 1.0 } else { 0.0 };
                cents[i] = k.detune * x * (0.6 + 0.4 * x.abs());
                let pan = (x * k.width + if chord.len() > 1 { (c as f32 / (chord.len() - 1).max(1) as f32 - 0.5) * 0.3 } else { 0.0 }).clamp(-1.0, 1.0);
                let a = (pan + 1.0) * PI * 0.25;
                pan_l[i] = a.cos() * core::f32::consts::SQRT_2;
                pan_r[i] = a.sin() * core::f32::consts::SQRT_2;
                ratio[i] = 2f32.powf(chord[c] / 12.0);
            }
        }
        let norm = 1.0 / (nosc as f32).sqrt();
        let vel_gain = 1.0 - k.vel_sens * (1.0 - self.vel);
        let res_k = 2.0 - 1.96 * k.res;
        let fdrive = 1.0 + k.fdrive * 6.0;
        let fdrive_c = 1.0 / tanh_fast(fdrive).max(0.3);
        let dist_g = 1.0 + k.dist_drive * 24.0;
        let engine = k.engine;
        let use_fm = engine == 1 || engine == 3 || k.index > 0.0;
        let pm_index = if engine == 1 && k.index <= 0.0 { 2.0 } else { k.index };
        let base_wt = |bank: usize, fr: usize, m: usize| ((bank * FRAMES + fr) * MIPS + m) * TLEN;
        let mut mip = mip_for(440.0 * 2f32.powf((self.note - 69.0) / 12.0), sr);
        let mut fco = 0.0f32;
        let mut gfil = 0.0f32;
        let mut fmt_g = [0.0f32; 3];
        let mut vw = [0.0f32; 6];
        let mut ph_coef = 0.0f32;
        let mut comb_delay = 100.0f32;
        let mut wob = 0.0f32;
        let mut cur_f0 = 100.0f32;
        let start = (*start_delay as usize).min(frames);
        *start_delay -= start as u32;
        // Song-clock wobble: phase comes from the transport at the block start.
        if !k.retrig && k.wob_sync { self.wob_ph = self.song_beats * k.wob_rate as f64; }
        for i in start..frames {
            // Control rate: every 16 samples.
            let ctrl = (i - start) % 16 == 0;
            if glide_c > 0.0 { self.note = self.target + (self.note - self.target) * glide_c; } else { self.note = self.target; }
            self.penv *= p_dec;
            wob = self.wobble(&k, bps) * k.wob_depth;
            let wd = k.wob_dest;
            if arp_on {
                self.arp_ph += arp_inc;
                let st = self.arp_ph.floor() as i64;
                if st != self.arp_step {
                    if self.arp_step == i64::MIN { self.arp_base = st; }
                    self.arp_step = st;
                    let n = (st - self.arp_base).max(0) as usize;
                    let idx = match k.arp_mode { 1 => nseq - 1 - n % nseq, 3 => ((self.rng.uni() * nseq as f32) as usize).min(nseq - 1), _ => n % nseq };
                    self.arp_semi = seq[idx];
                    if self.arp_count > 0 { self.fenv.v = 0.0; self.fenv.gate(true); }
                    self.arp_count += 1;
                }
                let on = self.arp_count <= 1 || (self.arp_ph.fract() as f32) < k.arp_gate;
                self.arp_amp += (if on { 1.0 } else { 0.0 } - self.arp_amp) * arp_slew;
            }
            let semis = self.note + self.penv + if arp_on { self.arp_semi } else { 0.0 } + if wd & 64 != 0 { wob * 12.0 } else { 0.0 };
            let f0 = 440.0 * 2f32.powf((semis - 69.0) / 12.0);
            cur_f0 = f0;
            let amp_e = self.amp.tick(a_inc, d_c, s_v, r_c);
            let fenv_e = self.fenv.tick(fa_inc, fd_c, fs_v, fr_c);
            if self.amp.stage == 0 { self.done = true; for j in i..frames { l[j] = 0.0; r[j] = 0.0; } break; }
            if ctrl {
                let idx_now = pm_index * (1.0 + if wd & 4 != 0 { wob * 2.0 } else { 0.0 });
                mip = (mip_for(if use_fm { fm_hz_eff(f0, idx_now, k.ratio, k.fb, sr) } else { f0 }, sr) + if k.fold > 0.0 || wd & 16 != 0 { 1 } else { 0 }).min(MIPS - 1);
                let cn = (k.cutoff + k.fenv * fenv_e + if wd & 1 != 0 { wob * 0.55 } else { 0.0 }).clamp(0.0, 1.0);
                fco = 20.0 * 1000f32.powf(cn);
                gfil = g_of(fco, sr);
                if engine == 4 {
                    vw = vowel_at(k.vowel + if wd & 8 != 0 { wob } else { 0.0 });
                    for b in 0..3 { fmt_g[b] = g_of(vw[b], sr); }
                }
                if engine == 2 || k.phaser > 0.0 {
                    self.phaser_ph = (self.phaser_ph + 16.0 * 0.23 / sr).fract();
                    let fc = 300.0 * 5f32.powf(0.5 - 0.5 * (TAU * self.phaser_ph).cos());
                    let t = (PI * fc / sr).tan();
                    ph_coef = (t - 1.0) / (t + 1.0);
                }
                if engine == 3 || k.comb > 0.0 {
                    let cr = k.comb_ratio * if wd & 128 != 0 { 2f32.powf(wob * 2.0 - 1.0) } else { 1.0 };
                    comb_delay = (sr / (f0 * cr).max(20.0)).clamp(2.0, 8000.0);
                }
            }
            let (mut sl, mut sr_) = (0.0f32, 0.0f32);
            if engine == 6 {
                let (a, b) = self.fx_sample(&k, f0, bps);
                sl = a; sr_ = b;
            } else {
                let pos = (k.pos + if wd & 2 != 0 { wob } else { 0.0 }).clamp(0.0, 1.0);
                let (bank, pos) = if engine == 7 { (0, 0.0) } else { (k.bank, pos) };
                let fpos = pos * (FRAMES - 1) as f32;
                let fr0 = (fpos as usize).min(FRAMES - 2);
                let ft = fpos - fr0 as f32;
                let (b0, b1) = (base_wt(bank, fr0, mip), base_wt(bank, fr0 + 1, mip));
                let idx = if use_fm { pm_index * (1.0 + if wd & 4 != 0 { wob * 2.0 } else { 0.0 }) } else { 0.0 };
                let drift_rate = 0.11 / sr;
                let sine = base_wt(0, 0, MIPS - 1); // bank 0 frame 0, top mip = a pure sine cycle
                for o in 0..nosc {
                    let mut c = cents[o];
                    if k.drift > 0.0 {
                        self.drift_ph[o] = (self.drift_ph[o] + drift_rate * (1.0 + o as f32 * 0.37)).fract();
                        c += k.drift * 9.0 * wt_frame(tab, sine, self.drift_ph[o]);
                    }
                    let hz = f0 * ratio[o] * (1.0 + c * 0.000_577_8);
                    self.ph[o] = (self.ph[o] + hz / sr).fract();
                    let mut ph = self.ph[o];
                    if idx > 0.0 {
                        self.mph[o] = (self.mph[o] + hz * k.ratio / sr).fract();
                        let mp = self.mph[o] + k.fb * 0.4 * self.mprev[o];
                        let m = wt_frame(tab, sine, mp - mp.floor());
                        self.mprev[o] = m;
                        let q = ph + idx * m * (1.0 / TAU);
                        ph = q - q.floor();
                    }
                    let a = wt_frame(tab, b0, ph);
                    let v = a + (wt_frame(tab, b1, ph) - a) * ft;
                    sl += v * pan_l[o];
                    sr_ += v * pan_r[o];
                }
                sl *= norm;
                sr_ *= norm;
                if k.sub > 0.0 || engine == 7 {
                    self.sub_ph = (self.sub_ph + f0 * if engine == 7 { 1.0 } else { k.sub_div } / sr).fract();
                    let s = (TAU * self.sub_ph).sin() * if engine == 7 { 1.0 } else { k.sub };
                    sl += s; sr_ += s;
                }
                if k.noise > 0.0 { sl += self.rng.bi() * k.noise * 0.5; sr_ += self.rng.bi() * k.noise * 0.5; }
                let fold = (k.fold + if wd & 16 != 0 { wob } else { 0.0 }).clamp(0.0, 1.0);
                if fold > 0.0 {
                    let gf = 1.0 + 7.0 * fold;
                    let (ul, ur) = (sl * gf, sr_ * gf);
                    sl = adaa1(2, ul, self.fold_x[0], 0.0);
                    sr_ = adaa1(2, ur, self.fold_x[1], 0.0);
                    self.fold_x = [ul, ur];
                }
                if engine == 4 {
                    let (mut ol, mut or) = (0.0, 0.0);
                    for b in 0..3 {
                        let q = (vw[b] / (60.0 + 0.07 * vw[b])).max(2.0);
                        let kk = 1.0 / q;
                        ol += self.fmt[0][b].run(sl, fmt_g[b], kk).1 * vw[3 + b];
                        or += self.fmt[1][b].run(sr_, fmt_g[b], kk).1 * vw[3 + b];
                    }
                    sl = ol * 2.2 + sl * 0.15;
                    sr_ = or * 2.2 + sr_ * 0.15;
                }
                if engine == 3 || k.comb > 0.0 {
                    let amt = if engine == 3 { 0.35 + 0.6 * k.comb } else { k.comb };
                    let fb = 0.3 + 0.65 * amt;
                    let w = self.comb_w;
                    let rd = w as f32 - comb_delay;
                    let rdf = rd.floor();
                    let fr = rd - rdf;
                    for (ch, x) in [&mut sl, &mut sr_].into_iter().enumerate() {
                        let buf = &mut self.comb[ch];
                        let i0 = (rdf as isize).rem_euclid(8192) as usize;
                        let i1 = (i0 + 1) & 8191;
                        let d = buf[i0] + (buf[i1] - buf[i0]) * fr;
                        let y = *x + fb * tanh_fast(d);
                        buf[w] = y;
                        *x = *x * (1.0 - amt * 0.5) + y * amt * 0.5 * (1.0 - fb * 0.5);
                    }
                    self.comb_w = (w + 1) & 8191;
                }
                if engine == 2 || k.phaser > 0.0 {
                    let amt = if engine == 2 { 0.35 + 0.65 * k.phaser } else { k.phaser };
                    for (ch, x) in [&mut sl, &mut sr_].into_iter().enumerate() {
                        let c = if ch == 0 { ph_coef } else { (ph_coef * 0.93).clamp(-0.999, 0.999) };
                        let mut y = *x + self.ap_fb[ch] * 0.3;
                        for s in 0..4 {
                            let z = self.ap[ch][s];
                            let out = c * y + z;
                            self.ap[ch][s] = y - c * out;
                            y = out;
                        }
                        self.ap_fb[ch] = y;
                        *x = *x * (1.0 - 0.5 * amt) + y * 0.5 * amt;
                    }
                }
            }
            // Filter.
            if k.ftype < 5 {
                for (ch, x) in [&mut sl, &mut sr_].into_iter().enumerate() {
                    let xin = tanh_fast(*x * fdrive) * fdrive_c;
                    let (lp, bp, hp) = self.flt[ch][0].run(xin, gfil, res_k);
                    *x = match k.ftype {
                        0 => self.flt[ch][1].run(lp, gfil, 1.414).0,
                        1 => lp,
                        2 => bp * 1.5,
                        3 => hp,
                        _ => lp + hp,
                    };
                }
            }
            // Distortion.
            if k.dist_drive > 0.0 {
                for (ch, x) in [&mut sl, &mut sr_].into_iter().enumerate() {
                    let d = *x;
                    let u = d * dist_g;
                    let pu = self.adaa[ch];
                    self.adaa[ch] = u;
                    let y = match k.dist_type {
                        t if t != 3 => {
                            // 2× oversampled ADAA: shape at the midpoint and the sample, then half-band decimate.
                            let mid = 0.5 * (u + pu);
                            let b = 0.3 * k.dist_drive;
                            let z0 = adaa1(t, mid, pu, b);
                            let z1 = adaa1(t, u, mid, b);
                            self.os[ch].push(z0, z1)
                        }
                        3 => {
                            let rate = 1 + (k.dist_drive * 15.0) as u32;
                            if ch == 0 { self.crush_n += 1; }
                            if self.crush_n % rate == 0 || ch == 1 && self.crush_n % rate == 0 {
                                let lv = 2f32.powf(12.0 - k.dist_drive * 10.0);
                                self.crush_hold[ch] = (d.clamp(-1.0, 1.0) * lv).round() / lv;
                            }
                            self.crush_hold[ch]
                        }
                        _ => 0.0,
                    };
                    let y = y * (1.0 / (1.0 + k.dist_drive * 0.6));
                    *x = d + (y - d) * k.dist_mix;
                }
            }
            // DC block, amp, level.
            let ampw = if k.wob_dest & 32 != 0 { 1.0 - k.wob_depth + wob } else { 1.0 };
            let gain = amp_e * vel_gain * ampw * k.level * if arp_on { self.arp_amp } else { 1.0 };
            for (ch, x) in [&mut sl, &mut sr_].into_iter().enumerate() {
                let y = *x - self.dc[ch][0] + 0.9985 * self.dc[ch][1];
                self.dc[ch][0] = *x;
                self.dc[ch][1] = y;
                *x = y * gain;
            }
            l[i] = if sl.is_finite() { sl } else { 0.0 };
            r[i] = if sr_.is_finite() { sr_ } else { 0.0 };
            self.t += 1.0 / sr;
        }
        let _ = (fco, cur_f0, wob);
    }
}

// ═══ Rack (per instrument, after the voices) ════════════════════════════════════
#[derive(Clone, Copy, Default)]
struct Lr4 { a: Zdf, b: Zdf }
impl Lr4 {
    #[inline(always)]
    fn lp(&mut self, x: f32, g: f32) -> f32 { let y = self.a.run(x, g, 1.414_213_6).0; self.b.run(y, g, 1.414_213_6).0 }
    #[inline(always)]
    fn hp(&mut self, x: f32, g: f32) -> f32 { let y = self.a.run(x, g, 1.414_213_6).2; self.b.run(y, g, 1.414_213_6).2 }
}

pub struct KlasmaRack {
    sr: f32,
    lo_lp: [Lr4; 2],
    lo_hp: [Lr4; 2],
    hi_lp: [Lr4; 2],
    hi_hp: [Lr4; 2],
    env: [f32; 3],
    gain: [f32; 3],
    gain_tgt: [f32; 3],
    n: u32,
    dly: [Vec<f32>; 2],
    w: usize,
    mod_ph: f32,
    side_hp: Zdf,
    side_hp2: Zdf,
    // Air: high-band exciter.
    air_hp: [Zdf; 2],
    air_hp2: [Zdf; 2],
    // Shimmer: octave-up pitch shifter feeding a diffused, damped feedback delay.
    ps: Vec<f32>,
    ps_w: usize,
    ps_ph: f32,
    sh_ap: [[Vec<f32>; 3]; 2],
    sh_ap_i: [[usize; 3]; 2],
    sh_dl: [Vec<f32>; 2],
    sh_w: usize,
    sh_lp: [f32; 2],
    sh_fb: f32,
    sh_dc_x: f32,
    sh_dc_y: f32,
    // Glitch: tempo-synced beat repeat / reverse / crush / gate on the last bar of audio.
    gb: [Vec<f32>; 2],
    gw: usize,
    g_step: i64,
    g_act: u8,
    g_start: usize,
    g_len: usize,
    g_pos: usize,
    g_rpos: f32,
    g_mix: f32,
    g_rng: u32,
    g_hold: [f32; 2],
}

const SH_AP: [[usize; 3]; 2] = [[347, 557, 911], [383, 613, 967]];
const SH_DL: [usize; 2] = [4799, 5381];
const GB: usize = 1 << 17;

impl KlasmaRack {
    pub fn new(sr: f32) -> Self {
        Self {
            sr, lo_lp: [Lr4::default(); 2], lo_hp: [Lr4::default(); 2], hi_lp: [Lr4::default(); 2], hi_hp: [Lr4::default(); 2], env: [0.0; 3], gain: [1.0; 3], gain_tgt: [1.0; 3], n: 0, dly: [vec![0.0; 4096], vec![0.0; 4096]], w: 0, mod_ph: 0.0, side_hp: Zdf::default(), side_hp2: Zdf::default(),
            air_hp: [Zdf::default(); 2], air_hp2: [Zdf::default(); 2],
            ps: vec![0.0; 8192], ps_w: 0, ps_ph: 0.0,
            sh_ap: core::array::from_fn(|c| core::array::from_fn(|j| vec![0.0; SH_AP[c][j]])), sh_ap_i: [[0; 3]; 2],
            sh_dl: [vec![0.0; 8192], vec![0.0; 8192]], sh_w: 0, sh_lp: [0.0; 2], sh_fb: 0.0, sh_dc_x: 0.0, sh_dc_y: 0.0,
            gb: [vec![0.0; GB], vec![0.0; GB]], gw: 0, g_step: i64::MIN, g_act: 0, g_start: 0, g_len: 1, g_pos: 0, g_rpos: 0.0, g_mix: 0.0, g_rng: 0x6C17_C4ED, g_hold: [0.0; 2],
        }
    }

    #[inline(always)]
    fn g_uni(&mut self) -> f32 { let mut x = self.g_rng; x ^= x << 13; x ^= x >> 17; x ^= x << 5; self.g_rng = x; (x >> 8) as f32 / 16_777_216.0 }

    pub fn active(p: &Params) -> bool { p.get(KLASMA_BASE + KL_ENABLE) > 0.5 }

    pub fn clear(&mut self) {
        let sr = self.sr;
        *self = Self::new(sr);
    }

    pub fn process(&mut self, scratch: &mut [[f32; MAX_BLOCK]; MAX_CHANNELS], frames: usize, nch: usize, p: &Params, bps: f32, beats: f64) {
        if nch < 2 { return; }
        let g = |i: u32| p.get(KLASMA_BASE + i);
        let sr = self.sr;
        let depth = g(KL_OTT_DEPTH).clamp(0.0, 1.0);
        let up = g(KL_OTT_UP).clamp(0.0, 1.0);
        let down = g(KL_OTT_DOWN).clamp(0.0, 1.0);
        let tscale = 4f32.powf(2.0 * g(KL_OTT_TIME).clamp(0.0, 1.0) - 1.0);
        let out_gain = 10f32.powf(g(KL_OTT_GAIN).clamp(-12.0, 12.0) / 20.0);
        let glo = g_of(g(KL_OTT_XLO).clamp(40.0, 600.0), sr);
        let ghi = g_of(g(KL_OTT_XHI).clamp(800.0, 9000.0), sr);
        let att = [0.047f32, 0.0224, 0.0135].map(|s| (-1.0 / (s * tscale * sr)).exp());
        let rel = [0.282f32, 0.282, 0.132].map(|s| (-1.0 / (s * tscale * sr)).exp());
        let thr_d = [-33.0f32, -30.0, -36.0];
        let thr_u = [-38.0f32, -36.0, -36.0];
        let mode = g(KL_STEREO_MODE).round() as u32;
        let samt = g(KL_STEREO_AMT).clamp(0.0, 1.0);
        let mono_hz = g(KL_BASS_MONO);
        let gmono = if mono_hz > 10.0 { g_of(mono_hz, sr) } else { 0.0 };
        let drive = g(KL_BUS_DRIVE).clamp(0.0, 1.0);
        let dg = 1.0 + drive * 6.0;
        let dnorm = 1.0 / tanh_fast(dg).max(0.2);
        let clip = g(KL_BUS_CLIP) > 0.5;
        let ott = depth > 0.001;
        let air = g(KL_AIR).clamp(0.0, 1.0);
        let g_air = g_of(3000.0, sr);
        let g_air2 = g_of(6000.0, sr);
        let shim = g(KL_SHIMMER).clamp(0.0, 1.0);
        // Loop gain = sh_g (shifter, allpasses, delay and damping are all ≤ 1): keep it well under 1.
        let sh_g = 0.35 + 0.25 * shim;
        let glitch = g(KL_GLITCH).clamp(0.0, 1.0);
        let g_rate = g(KL_GLITCH_RATE).clamp(1.0, 16.0);
        let step_n = (sr / (bps.max(0.25) * g_rate)) as usize;
        let mut gph = beats * g_rate as f64;
        let g_inc = (bps.max(0.0) * g_rate / sr) as f64;
        let g_slew = 1.0 - (-1.0 / (0.0015 * sr)).exp();
        for i in 0..frames {
            let (mut l, mut r) = (scratch[0][i], scratch[1][i]);
            // Glitch: decide on each grid step, then play the chosen move from the recent-audio buffer.
            if glitch > 0.0 || self.g_act != 0 {
                let w = self.gw;
                self.gb[0][w] = l; self.gb[1][w] = r;
                self.gw = (w + 1) & (GB - 1);
                let st = gph.floor() as i64;
                gph += g_inc;
                if st != self.g_step {
                    self.g_step = st;
                    self.g_act = if glitch > 0.0 && self.g_uni() < glitch { 1 + (self.g_uni() * 6.0) as u8 % 6 } else { 0 };
                    self.g_pos = 0;
                    self.g_rpos = 0.0;
                    self.g_len = match self.g_act { 1 => step_n / 2, 2 => step_n / 4, 6 => step_n / 8, _ => step_n }.max(64);
                    self.g_start = (w + GB - self.g_len) & (GB - 1);
                }
                if self.g_act != 0 {
                    let len = self.g_len;
                    let pos = self.g_pos;
                    let (wl, wr) = match self.g_act {
                        1 | 6 => { // repeat the last 1/32 (or 1/128 — the "machine gun" buzz)
                            let ph = pos % len;
                            let e = ((ph as f32 / 24.0).min(1.0)) * (((len - ph) as f32 / 24.0).min(1.0));
                            let j = (self.g_start + ph) & (GB - 1);
                            (self.gb[0][j] * e, self.gb[1][j] * e)
                        }
                        2 => { // pitch-up repeat: the last 1/64 read at double speed
                            let ph = (pos * 2) % len;
                            let e = ((ph as f32 / 24.0).min(1.0)) * (((len - ph) as f32 / 24.0).min(1.0));
                            let j = (self.g_start + ph) & (GB - 1);
                            (self.gb[0][j] * e, self.gb[1][j] * e)
                        }
                        3 => { // reverse the previous step
                            let j = (w + GB - 1 - (2 * pos).min(GB - 2)) & (GB - 1);
                            let e = ((pos as f32 / 32.0).min(1.0)) * (((step_n.saturating_sub(pos)) as f32 / 32.0).min(1.0));
                            (self.gb[0][j] * e, self.gb[1][j] * e)
                        }
                        4 => { // computer crush: sample-rate and bit reduction
                            if pos % 7 == 0 { self.g_hold = [(l * 24.0).round() / 24.0, (r * 24.0).round() / 24.0]; }
                            (self.g_hold[0], self.g_hold[1])
                        }
                        _ => { // 1/64 gate stutter
                            let on = (pos * 16 / step_n.max(1)) % 2 == 0;
                            let x = if on { 1.0 } else { 0.0 };
                            (l * x, r * x)
                        }
                    };
                    self.g_pos += 1;
                    self.g_mix += (1.0 - self.g_mix) * g_slew;
                    l += (wl - l) * self.g_mix;
                    r += (wr - r) * self.g_mix;
                } else if self.g_mix > 1e-4 {
                    self.g_mix *= 1.0 - g_slew;
                }
            }
            if ott {
                let mut bands = [[0.0f32; 2]; 3];
                for (ch, x) in [l, r].into_iter().enumerate() {
                    let lo = self.lo_lp[ch].lp(x, glo);
                    let rest = self.lo_hp[ch].hp(x, glo);
                    let mid = self.hi_lp[ch].lp(rest, ghi);
                    let hi = self.hi_hp[ch].hp(rest, ghi);
                    bands[0][ch] = lo; bands[1][ch] = mid; bands[2][ch] = hi;
                }
                if self.n % 16 == 0 {
                    for b in 0..3 {
                        let lv = 20.0 * self.env[b].max(1e-6).log10();
                        let mut gdb = 0.0;
                        if lv > thr_d[b] { gdb -= (lv - thr_d[b]) * 0.985 * down; }
                        if lv < thr_u[b] && lv > -80.0 {
                            let fade = ((lv + 80.0) / 20.0).clamp(0.0, 1.0); // never lift the noise floor
                            gdb += ((thr_u[b] - lv) * 0.9).min(30.0) * up * fade;
                        }
                        self.gain_tgt[b] = 10f32.powf(gdb / 20.0);
                    }
                }
                self.n = self.n.wrapping_add(1);
                let (mut wl, mut wr, mut dl, mut dr) = (0.0, 0.0, 0.0, 0.0);
                for b in 0..3 {
                    let pk = bands[b][0].abs().max(bands[b][1].abs());
                    let c = if pk > self.env[b] { att[b] } else { rel[b] };
                    self.env[b] = pk + (self.env[b] - pk) * c;
                    self.gain[b] += (self.gain_tgt[b] - self.gain[b]) * 0.0625;
                    wl += bands[b][0] * self.gain[b]; wr += bands[b][1] * self.gain[b];
                    dl += bands[b][0]; dr += bands[b][1];
                }
                l = (dl + (wl - dl) * depth) * out_gain;
                r = (dr + (wr - dr) * depth) * out_gain;
            }
            // Width.
            if mode > 0 && samt > 0.0 {
                let w = self.w;
                self.dly[0][w] = l; self.dly[1][w] = r;
                match mode {
                    1 => {
                        let d = (samt * 0.018 * sr) as usize + 1;
                        r = r * 0.4 + self.dly[1][(w + 4096 - d) & 4095] * 0.6;
                    }
                    2 => { let m = 0.5 * (l + r); let s = 0.5 * (l - r) * (1.0 + 2.0 * samt); l = m + s; r = m - s; }
                    _ => {
                        self.mod_ph = (self.mod_ph + 0.31 / sr).fract();
                        let md = (TAU * self.mod_ph).sin() * 0.0015 * sr;
                        let m = |buf: &Vec<f32>, d: f32| { let p = w as f32 - d; let f = p.floor(); let fr = p - f; let i0 = (f as isize).rem_euclid(4096) as usize; buf[i0] + (buf[(i0 + 1) & 4095] - buf[i0]) * fr };
                        let a = m(&self.dly[0], 0.013 * sr + md);
                        let b = m(&self.dly[1], 0.019 * sr - md);
                        let s = (a - b) * 0.5 * samt;
                        l += s; r -= s;
                    }
                }
                self.w = (w + 1) & 4095;
            }
            // Mono below the bass crossover: high-pass the side only.
            if gmono > 0.0 {
                let m = 0.5 * (l + r);
                let s = 0.5 * (l - r);
                let s1 = self.side_hp.run(s, gmono, 1.414).2;
                let s2 = self.side_hp2.run(s1, gmono, 1.414).2;
                l = m + s2; r = m - s2;
            }
            // Air: the modern bright sheen. The 3 kHz+ band is lifted, and rectifying it makes new
            // octave-up overtones (at any level) which a 6 kHz high-pass keeps as pure top-end sparkle.
            if air > 0.0 {
                let bl = self.air_hp[0].run(l, g_air, 1.0).2;
                let br = self.air_hp[1].run(r, g_air, 1.0).2;
                let gl = self.air_hp2[0].run(bl.abs(), g_air2, 0.9).2;
                let gr = self.air_hp2[1].run(br.abs(), g_air2, 0.9).2;
                l += air * (0.55 * bl + 2.2 * gl);
                r += air * (0.55 * br + 2.2 * gr);
            }
            // Shimmer: an octave up, diffused, fed back so each repeat climbs another octave and fades.
            if shim > 0.0 {
                let pw = self.ps_w;
                // The feedback is soft-limited so no input can push the loop past unity.
                self.ps[pw] = 0.5 * (l + r) * 0.5 + tanh_fast(self.sh_fb * sh_g);
                self.ps_w = (pw + 1) & 8191;
                const PW: f32 = 2048.0;
                self.ps_ph = (self.ps_ph + 1.0 / PW).fract();
                let tap = |buf: &Vec<f32>, ph: f32| { let d = 4.0 + PW * (1.0 - ph); let rp = pw as f32 - d; let f = rp.floor(); let fr = rp - f; let i0 = (f as isize).rem_euclid(8192) as usize; let a = buf[i0]; a + (buf[(i0 + 1) & 8191] - a) * fr };
                let p2 = (self.ps_ph + 0.5).fract();
                let w1 = (PI * self.ps_ph).sin(); let w2 = (PI * p2).sin();
                let up = tap(&self.ps, self.ps_ph) * w1 * w1 + tap(&self.ps, p2) * w2 * w2;
                let sw = self.sh_w;
                let mut outs = [0.0f32; 2];
                for c in 0..2 {
                    let mut x = up;
                    for j in 0..3 {
                        let n = SH_AP[c][j];
                        let ii = self.sh_ap_i[c][j];
                        let z = self.sh_ap[c][j][ii];
                        let y = -0.6 * x + z;
                        self.sh_ap[c][j][ii] = x + 0.6 * y;
                        self.sh_ap_i[c][j] = (ii + 1) % n;
                        x = y;
                    }
                    let d = self.sh_dl[c][(sw + 8192 - SH_DL[c]) & 8191];
                    self.sh_lp[c] += (d - self.sh_lp[c]) * 0.45;
                    self.sh_dl[c][sw] = x;
                    outs[c] = self.sh_lp[c];
                }
                self.sh_w = (sw + 1) & 8191;
                // DC-free, and flushed to zero once it is inaudible.
                let fb = 0.5 * (outs[0] + outs[1]);
                let fbh = fb - self.sh_dc_x + 0.995 * self.sh_dc_y;
                self.sh_dc_x = fb; self.sh_dc_y = fbh;
                self.sh_fb = if fbh.abs() < 1e-9 { 0.0 } else { fbh };
                l += shim * 0.9 * outs[0];
                r += shim * 0.9 * outs[1];
            }
            if drive > 0.0 { l = tanh_fast(l * dg) * dnorm; r = tanh_fast(r * dg) * dnorm; }
            if clip {
                let c = |x: f32| { let a = x.abs(); if a <= 0.8 { x } else { x.signum() * (0.8 + 0.166 * tanh_fast((a - 0.8) / 0.166)) } };
                l = c(l); r = c(r);
            }
            scratch[0][i] = l;
            scratch[1][i] = r;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::Engine;

    const SR: f32 = 48000.0;

    fn engine(set: &[(u32, f32)]) -> Engine {
        let mut e = Engine::new(SR);
        klasma_defaults(&mut e.params);
        for &(i, v) in set { e.set_param(KLASMA_BASE + i, v); }
        e.set_param(KLASMA_BASE + KL_ENABLE, 1.0);
        e.beats_per_sec = 140.0 / 60.0;
        e
    }

    fn render(e: &mut Engine, notes: &[f32], secs: f32, release_at: f32) -> (Vec<f32>, Vec<f32>) {
        for (i, &n) in notes.iter().enumerate() { e.note_on(n, 0.9, i as u32 + 1, 0); }
        let total = (secs * SR) as usize;
        let rel = (release_at * SR) as usize;
        let (mut l, mut r) = (Vec::with_capacity(total), Vec::with_capacity(total));
        let mut done = 0;
        while done < total {
            if done >= rel && done < rel + 256 { for i in 0..notes.len() { e.note_off(i as u32 + 1); } }
            let n = 256.min(total - done);
            e.render(n);
            let (a, b) = unsafe { (core::slice::from_raw_parts(e.scratch_ptr(0), n), core::slice::from_raw_parts(e.scratch_ptr(1), n)) };
            l.extend_from_slice(a); r.extend_from_slice(b);
            done += n;
        }
        (l, r)
    }

    fn rms(x: &[f32]) -> f32 { (x.iter().map(|v| v * v).sum::<f32>() / x.len().max(1) as f32).sqrt() }

    #[test]
    fn tables_are_band_limited_and_normalised() {
        let t = tables();
        for bank in 0..BANKS {
            for fr in 0..FRAMES {
                let base = ((bank * FRAMES + fr) * MIPS) * TLEN;
                let pk = t[base..base + TSIZE].iter().fold(0.0f32, |a, v| a.max(v.abs()));
                assert!((pk - 1.0).abs() < 0.02, "bank {bank} frame {fr} peak {pk}");
                // Top mip (≤ 4 harmonics) is smooth: tiny sample-to-sample steps.
                let top = base + (MIPS - 1) * TLEN;
                let step = (0..TSIZE).map(|i| (t[top + i + 1] - t[top + i]).abs()).fold(0.0f32, f32::max);
                assert!(step < 0.05, "bank {bank} frame {fr}: top mip not band-limited ({step})");
            }
        }
    }

    #[test]
    fn every_engine_and_fx_mode_is_finite_and_audible() {
        for engine_id in 0..8 {
            for fx in 0..if engine_id == 6 { 12 } else { 1 } {
                let mut e = engine(&[(KL_ENGINE, engine_id as f32), (KL_FX_MODE, fx as f32), (KL_FX_TIME, 0.5), (KL_UNISON, 5.0), (KL_DIST_DRIVE, 0.5), (KL_WOB_DEPTH, 0.8), (KL_WOB_DEST, 255.0), (KL_OTT_DEPTH, 0.6), (KL_STEREO_MODE, 3.0), (KL_STEREO_AMT, 0.7)]);
                let (l, r) = render(&mut e, &[36.0, 43.0], 1.0, 0.6);
                assert!(l.iter().chain(r.iter()).all(|v| v.is_finite() && v.abs() < 4.0), "engine {engine_id} fx {fx} not bounded");
                assert!(rms(&l[2400..24000]) > 1e-3, "engine {engine_id} fx {fx} silent");
            }
        }
    }

    #[test]
    fn synced_wobble_moves_at_the_tempo() {
        // 1/8 wobble (2 cycles per beat) at 140 BPM = 4.667 Hz on the filter: the output envelope
        // must pulse at that rate.
        let mut e = engine(&[(KL_CUTOFF, 0.25), (KL_WOB_RATE, 2.0), (KL_WOB_DEPTH, 1.0), (KL_WOB_DEST, 1.0), (KL_SUB, 0.0), (KL_BASS_MONO, 0.0)]);
        let (l, _) = render(&mut e, &[36.0], 3.0, 10.0);
        let env: Vec<f32> = l.chunks(240).map(|c| rms(c)).collect(); // 200 Hz envelope
        let m = env.iter().sum::<f32>() / env.len() as f32;
        let ac: Vec<f32> = env.iter().map(|v| v - m).collect();
        let mag = |f: f32| { let (mut re, mut im) = (0.0f32, 0.0f32); for (i, v) in ac.iter().enumerate() { let a = TAU * f * i as f32 / 200.0; re += v * a.cos(); im += v * a.sin(); } (re * re + im * im).sqrt() };
        let at = mag(140.0 / 60.0 * 2.0);
        assert!(at > mag(3.0) * 3.0 && at > mag(7.0) * 3.0, "no 4.67 Hz wobble ({at} vs {} / {})", mag(3.0), mag(7.0));
    }

    #[test]
    fn ott_lifts_quiet_and_tames_loud() {
        let run = |level: f32, depth: f32| {
            let mut e = engine(&[(KL_LEVEL, level), (KL_OTT_DEPTH, depth), (KL_SUB, 0.0), (KL_BUS_CLIP, 0.0), (KL_BASS_MONO, 0.0)]);
            let (l, _) = render(&mut e, &[48.0], 1.5, 10.0);
            rms(&l[24000..])
        };
        let (q0, q1) = (run(0.01, 0.0), run(0.01, 1.0));
        let (l0, l1) = (run(1.0, 0.0), run(1.0, 1.0));
        let up = 20.0 * (q1 / q0).log10();
        let down = 20.0 * (l1 / l0).log10();
        assert!(up > 6.0, "quiet input only lifted {up:.1} dB");
        assert!(down < -3.0, "loud input only moved {down:.1} dB");
    }

    #[test]
    fn reese_is_wide_and_bass_mono_keeps_lows_centred() {
        let mut e = engine(&[(KL_ENGINE, 2.0), (KL_UNISON, 4.0), (KL_DETUNE, 0.5), (KL_WIDTH, 1.0), (KL_BASS_MONO, 0.0), (KL_SUB, 0.0)]);
        let (l, r) = render(&mut e, &[40.0], 1.0, 10.0);
        let side = rms(&l.iter().zip(&r).map(|(a, b)| a - b).collect::<Vec<_>>()[4800..]);
        assert!(side > 0.02, "reese not wide ({side})");
        let mut e = engine(&[(KL_ENGINE, 7.0), (KL_PENV_AMT, 0.0), (KL_UNISON, 4.0), (KL_WIDTH, 1.0), (KL_STEREO_MODE, 1.0), (KL_STEREO_AMT, 1.0), (KL_BASS_MONO, 150.0)]);
        let (l, r) = render(&mut e, &[33.0], 1.0, 10.0);
        let side: Vec<f32> = l.iter().zip(&r).map(|(a, b)| a - b).collect();
        let mid: Vec<f32> = l.iter().zip(&r).map(|(a, b)| a + b).collect();
        // At the fundamental (the filter drive's 3rd harmonic at 165 Hz is above the crossover and may stay wide).
        let g = |x: &[f32], f: f32| { let (mut re, mut im) = (0.0f32, 0.0f32); for (i, v) in x.iter().enumerate() { let a = TAU * f * i as f32 / SR; re += v * a.cos(); im += v * a.sin(); } (re * re + im * im).sqrt() / x.len() as f32 };
        let (s55, m55) = (g(&side[9600..], 55.0), g(&mid[9600..], 55.0));
        assert!(s55 < m55 * 0.01, "55 Hz sub not mono: side {s55} mid {m55}");
    }

    #[test]
    fn mono_legato_slides_without_retrigger() {
        let mut e = engine(&[(KL_MONO, 1.0), (KL_GLIDE, 0.08), (KL_SUB, 0.0)]);
        e.note_on(36.0, 0.9, 1, 0);
        e.render(256);
        e.note_on(43.0, 0.9, 2, 0);
        let active = e.voices.iter().filter(|v| v.active).count();
        assert_eq!(active, 1, "legato opened a second voice");
    }

    fn rising_crossings(x: &[f32]) -> usize { x.windows(2).filter(|w| w[0] <= 0.0 && w[1] > 0.0).count() }

    #[test]
    fn arp_steps_through_the_chord_on_the_grid() {
        // Major chord, one octave, 1/16 at 140 BPM: steps of 0.107 s cycling root, third, fifth.
        let mut e = engine(&[(KL_ENGINE, 0.0), (KL_WT_POS, 0.0), (KL_CUTOFF, 0.45), (KL_SUB, 0.0), (KL_CHORD, 4.0), (KL_ARP_RATE, 4.0), (KL_ARP_GATE, 1.0), (KL_BUS_CLIP, 0.0), (KL_BASS_MONO, 0.0)]);
        let (l, _) = render(&mut e, &[60.0], 0.75, 0.75);
        let step = 60.0 / 140.0 / 4.0;
        let hz = |n: usize| { let a = ((n as f32 * step + 0.015) * SR) as usize; let b = ((n as f32 * step + 0.095) * SR) as usize; rising_crossings(&l[a..b]) as f32 / 0.08 };
        let f: Vec<f32> = (0..6).map(hz).collect();
        assert!((f[1] / f[0] - 1.26).abs() < 0.08, "third step ratio {:?}", f);
        assert!((f[2] / f[0] - 1.50).abs() < 0.08, "fifth step ratio {:?}", f);
        assert!((f[3] / f[0] - 1.0).abs() < 0.06, "arp did not cycle back to the root {:?}", f);
    }

    #[test]
    fn short_arp_gate_plucks_each_step() {
        let mut e = engine(&[(KL_CHORD, 3.0), (KL_ARP_RATE, 4.0), (KL_ARP_GATE, 0.3), (KL_BUS_CLIP, 0.0)]);
        let (l, _) = render(&mut e, &[60.0], 0.65, 0.65);
        let step = (60.0 / 140.0 / 4.0 * SR) as usize;
        // Step 2: open in its first 30 %, near-silent in its last 40 %.
        let open = rms(&l[2 * step + step / 20..2 * step + step / 4]);
        let shut = rms(&l[2 * step + step * 6 / 10..3 * step - 10]);
        assert!(open > 20.0 * shut.max(1e-6), "gate open {open} shut {shut}");
    }

    #[test]
    fn sheen_and_glitch_change_the_sound_and_stay_bounded() {
        let base = [(KL_ENGINE, 0.0), (KL_UNISON, 3.0), (KL_CUTOFF, 0.8), (KL_BUS_CLIP, 0.0)];
        let run = |extra: &[(u32, f32)]| { let mut v = base.to_vec(); v.extend_from_slice(extra); let mut e = engine(&v); render(&mut e, &[48.0, 55.0], 2.0, 1.2) };
        let (dry, _) = run(&[]);
        let hf = |x: &[f32]| rms(&x.windows(2).map(|w| w[1] - w[0]).collect::<Vec<_>>());
        let (air, _) = run(&[(KL_AIR, 1.0)]);
        assert!(hf(&air) > 1.4 * hf(&dry), "air should brighten: {} vs {}", hf(&air), hf(&dry));
        let (sh, _) = run(&[(KL_SHIMMER, 1.0), (KL_AMP_R, 0.05)]);
        let tail = |x: &[f32]| rms(&x[(1.45 * SR) as usize..(1.9 * SR) as usize]);
        assert!(tail(&sh) > 5.0 * tail(&dry).max(1e-6), "shimmer should ring after release: {} vs {}", tail(&sh), tail(&dry));
        let (gl, gr) = run(&[(KL_GLITCH, 1.0), (KL_GLITCH_RATE, 8.0)]);
        let diff = rms(&gl.iter().zip(dry.iter()).map(|(a, b)| a - b).collect::<Vec<_>>());
        assert!(diff > 0.2 * rms(&dry), "glitch should change the audio ({diff})");
        for x in [&air, &sh, &gl, &gr] { assert!(x.iter().all(|v| v.is_finite() && v.abs() < 4.0)); }
    }

    #[test]
    fn hard_clip_is_anti_aliased() {
        // A single 1.1 kHz saw through hard clipping: energy between the harmonics (fold-back) must
        // stay far below the harmonics. Goertzel at the harmonics vs. at the half-way bins.
        let mut e = engine(&[(KL_ENGINE, 0.0), (KL_WT_POS, 1.0), (KL_SUB, 0.0), (KL_FILTER_TYPE, 5.0), (KL_DIST_TYPE, 1.0), (KL_DIST_DRIVE, 0.8), (KL_BUS_CLIP, 0.0), (KL_BASS_MONO, 0.0), (KL_VEL_SENS, 0.0)]);
        let (l, _) = render(&mut e, &[85.0], 0.6, 0.6);
        let x = &l[(0.1 * SR) as usize..(0.6 * SR) as usize];
        let f0 = 440.0 * 2f32.powf((85.0 - 69.0) / 12.0);
        let pw = |f: f32| { let w = TAU * f / SR; let (mut re, mut im) = (0.0f64, 0.0f64); for (i, v) in x.iter().enumerate().step_by(1) { let h = 0.5 - 0.5 * (TAU * i as f32 / x.len() as f32).cos(); re += (v * h * (w * i as f32).cos()) as f64; im += (v * h * (w * i as f32).sin()) as f64; } re * re + im * im };
        // Scan 100 Hz..20 kHz every 6 Hz; bins within 12 Hz of a harmonic count as signal, the rest as fold-back.
        let (mut harm, mut between) = (0.0, 0.0);
        let mut f = 100.0f32;
        while f < 20000.0 {
            let h = f / f0;
            let p = pw(f);
            if (h - h.round()).abs() * f0 < 12.0 { harm += p; } else { between += p; }
            f += 6.0;
        }
        let db = 10.0 * (between / harm).log10();
        println!("[klasma] hard-clip fold-back between harmonics: {db:.1} dB");
        assert!(db < -40.0, "fold-back {db:.1} dB");
    }

    #[test]
    fn renders_far_faster_than_real_time() {
        // Worst realistic case: 8 notes × 7-voice unison FM growl with wobble, fold, comb,
        // distortion and the full rack.
        let mut e = engine(&[(KL_ENGINE, 3.0), (KL_UNISON, 7.0), (KL_FM_INDEX, 0.4), (KL_FOLD, 0.3), (KL_DIST_DRIVE, 0.5), (KL_DIST_TYPE, 1.0), (KL_WOB_DEPTH, 0.8), (KL_WOB_DEST, 23.0), (KL_OTT_DEPTH, 0.7), (KL_STEREO_MODE, 3.0), (KL_STEREO_AMT, 0.5), (KL_BUS_DRIVE, 0.3), (KL_AIR, 0.5), (KL_SHIMMER, 0.4), (KL_GLITCH, 0.3)]);
        let t = std::time::Instant::now();
        let secs = 20.0;
        let _ = render(&mut e, &[36.0, 43.0, 48.0, 51.0, 55.0, 60.0, 63.0, 67.0], secs, secs);
        let el = t.elapsed().as_secs_f32();
        let xrt = secs / el;
        println!("[klasma synth] 8 notes × 7 unison neuro-FM + rack: {secs} s in {:.0} ms → {xrt:.1}× real time", el * 1000.0);
        let mut e = engine(&[(KL_ENGINE, 1.0), (KL_FM_INDEX, 0.5), (KL_WOB_DEPTH, 0.8), (KL_OTT_DEPTH, 0.7)]);
        let t = std::time::Instant::now();
        let _ = render(&mut e, &[36.0], secs, secs);
        let one = secs / t.elapsed().as_secs_f32();
        println!("[klasma synth] one mono FM growl + rack: {one:.0}× real time");
        assert!(xrt > if cfg!(debug_assertions) { 0.3 } else { 4.0 }, "only {xrt:.1}× real time");
    }
}
