//! BRASS — trumpet, cornet, flugelhorn, trombone, bass trombone, French horn, tuba and euphonium
//! as lips buzzing on the air column of an instrument that was actually designed: mouthpiece cup
//! and backbore, leadpipe, valve tubing or slide, the bell's neck and flare, and real mutes
//! (`brass_design.rs` builds them and computes their acoustics; `brass_tables.rs` holds it).
//!
//! The lips are an outward-striking mass–spring valve (the "swinging door" pushed open by the
//! mouth pressure against the cup pressure), with a contact spring when they close on each
//! other. Air through the slit follows Bernoulli; the lips' own motion sweeps a little more. The
//! bore answers through its input impedance — every resonance of the fingering — as complex
//! modes, solved together with the flow each sample at twice the host rate. The outgoing wave
//! steepens on its way down the narrow tubing (a compression travels faster than a rarefaction:
//! the shock that makes ff brass blare); then it leaves through the bell's radiation transmission,
//! a minimum-phase filter built per fingering and mute. A plunger is real geometry too: the open
//! bore and the closed one run side by side and the hand moves between them.
//!
//! The player: the tongue holds the air back and lets it go (soft "da" to hard "ta", accents, a
//! tongue stop for staccato), breath pressure with slow drift and turbulence, lip tension that
//! seeks the slot at each attack (and can miss it — a cracked note — when told to be sloppy),
//! lip slurs through the partials, valve slurs with the half-open valve in transit, slide slurs
//! with a legato tongue or a true glissando, falls, doits, rips and shakes through the partials,
//! half-valve, growl and flutter tongue, a lip vibrato, and an ear: a slow intonation correction
//! with a learned starting habit per note.
//!
//! Everything allocates in `new`; nothing allocates on the audio path.

#![allow(dead_code)]

pub const BR_T_GRID: usize = 72;
pub fn t_grid_hz(i: usize) -> f64 {
    40.0 * (16000.0f64 / 40.0).powf(i as f64 / (BR_T_GRID - 1) as f64)
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct C64 {
    pub re: f64,
    pub im: f64,
}
impl C64 {
    pub const ZERO: C64 = C64 { re: 0.0, im: 0.0 };
    pub const J: C64 = C64 { re: 0.0, im: 1.0 };
    #[inline]
    pub const fn new(re: f64, im: f64) -> Self {
        C64 { re, im }
    }
    #[inline]
    pub fn conj(self) -> Self {
        C64 { re: self.re, im: -self.im }
    }
    #[inline]
    pub fn norm_sqr(self) -> f64 {
        self.re * self.re + self.im * self.im
    }
    #[inline]
    pub fn abs(self) -> f64 {
        self.norm_sqr().sqrt()
    }
    #[inline]
    pub fn exp(self) -> Self {
        let e = self.re.exp();
        C64 { re: e * self.im.cos(), im: e * self.im.sin() }
    }
    pub fn sin(self) -> Self {
        C64 { re: self.re.sin() * self.im.cosh(), im: self.re.cos() * self.im.sinh() }
    }
    pub fn cos(self) -> Self {
        C64 { re: self.re.cos() * self.im.cosh(), im: -self.re.sin() * self.im.sinh() }
    }
}
impl std::ops::Add for C64 {
    type Output = C64;
    #[inline]
    fn add(self, o: C64) -> C64 {
        C64 { re: self.re + o.re, im: self.im + o.im }
    }
}
impl std::ops::Sub for C64 {
    type Output = C64;
    #[inline]
    fn sub(self, o: C64) -> C64 {
        C64 { re: self.re - o.re, im: self.im - o.im }
    }
}
impl std::ops::Neg for C64 {
    type Output = C64;
    #[inline]
    fn neg(self) -> C64 {
        C64 { re: -self.re, im: -self.im }
    }
}
impl std::ops::Mul for C64 {
    type Output = C64;
    #[inline]
    fn mul(self, o: C64) -> C64 {
        C64 { re: self.re * o.re - self.im * o.im, im: self.re * o.im + self.im * o.re }
    }
}
impl std::ops::Mul<f64> for C64 {
    type Output = C64;
    #[inline]
    fn mul(self, o: f64) -> C64 {
        C64 { re: self.re * o, im: self.im * o }
    }
}
impl std::ops::Div for C64 {
    type Output = C64;
    #[inline]
    fn div(self, o: C64) -> C64 {
        let d = o.norm_sqr();
        C64 { re: (self.re * o.re + self.im * o.im) / d, im: (self.im * o.re - self.re * o.im) / d }
    }
}
impl std::ops::Div<f64> for C64 {
    type Output = C64;
    #[inline]
    fn div(self, o: f64) -> C64 {
        C64 { re: self.re / o, im: self.im / o }
    }
}

pub struct BrassBankT {
    /// Semitones of tubing below open, and that tubing's length (m).
    pub down: f32,
    pub extra_m: f32,
    pub r0: f32,
    pub modes: &'static [[f32; 4]],
    pub t_db: [f32; BR_T_GRID],
}
pub struct BrassNoteT {
    pub midi: f32,
    pub fing: u8,
    pub partial: u8,
    pub peak_hz: [f32; 6],
}
pub struct BrassInstT {
    pub zc: f32,
    pub open2_hz: f32,
    pub open_len: f32,
    pub banks: [&'static [BrassBankT]; 6],
    pub notes: &'static [BrassNoteT],
}

use crate::brass_tables::BRASS_INSTS;
use crate::osc::Rng;

/// A per-note reference blowing pressure (Pa): roughly where each horn's notes start to speak.
pub(crate) fn brass_ref_pa(inst: usize, f: f64) -> f64 {
    const BASE: [f64; 8] = [3000.0, 2800.0, 2600.0, 1800.0, 1600.0, 800.0, 1000.0, 1400.0];
    let f_ref = 2.0 * BRASS_INSTS[inst.min(7)].open2_hz as f64;
    BASE[inst.min(7)] * (f / f_ref).powf(0.9)
}

pub const BRASS_NAMES: [&str; 8] = ["Trumpet", "Cornet", "Flugelhorn", "Trombone", "Bass Trombone", "French Horn", "Tuba", "Euphonium"];
/// Mute slots (on the French horn: 1 = horn mute, 5 = stopped).
pub const MUTE_OPEN: usize = 0;
pub const MUTE_STRAIGHT: usize = 1;
pub const MUTE_CUP: usize = 2;
pub const MUTE_HARMON_STEM: usize = 3;
pub const MUTE_HARMON: usize = 4;
pub const MUTE_PLUNGER: usize = 5;

const MAXM: usize = 34;
const FIR_N: usize = 256;
const FFT_N: usize = 2048;
const HB_N: usize = 31;
const WARP_N: usize = 256;
const WARP_D: f64 = 110.0;

/// How the note is tongued and ended.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Artic {
    Normal,
    Accent,
    Staccato,
    Tenuto,
    Marcato,
    Sforzando,
    /// Legato tongue ("du"): a soft break, no new attack.
    Legato,
    /// Ghost note: barely there, swallowed.
    Ghost,
}

/// The player's controls for one note.
#[derive(Clone, Copy, Debug)]
pub struct BrassControls {
    pub inst: usize,
    pub mute: usize,
    /// 0 pp … 1 ff.
    pub dynamic: f32,
    pub artic: Artic,
    /// Tongue hardness 0 "da" … 1 "ta".
    pub tongue: f32,
    /// Breath onset 0 fast … 1 slow; release 0 short … 1 long.
    pub attack: f32,
    pub release: f32,
    /// Embouchure firmness 0 loose, dark … 1 tight, bright.
    pub lip: f32,
    pub breath: f32,
    pub growl: f32,
    pub flutter: f32,
    pub vib_depth: f32,
    pub vib_rate_hz: f32,
    pub vib_delay_s: f32,
    /// Plunger (mute slot 5) 0 open … 1 closed; live.
    pub plunger: f32,
    /// Half-valve 0 … 1; live.
    pub half_valve: f32,
    /// Slide horns: slur as a true glissando instead of with a legato tongue.
    pub gliss: bool,
    /// Slotting accuracy 0 sloppy (can crack) … 1 perfect.
    pub accuracy: f32,
    /// Scoop into the note from below (semitones of lip, 0 = none).
    pub scoop: f32,
    /// Rip up into the note through the partials (semitones, 0 = none).
    pub rip: f32,
    /// A jazz player at the horn (the 8.9 renderer, LY_BREATH_EXPR): a harder tongued kick so the
    /// note locks quickly, and an ear that trims the held note sooner. Off everywhere else.
    pub player: bool,
}

/// Player mode: semitones from a note to the neighbour whose fingering a jazz player uses for it
/// (the tube is then that fingering's, shortened or lengthened to the note): where the note's own
/// fingering answers weakly and late.
fn player_alt(inst: usize, mute: usize, midi: f64) -> f64 {
    #[cfg(test)]
    if let Some(a) = ALT_TEST.with(|c| c.get()) {
        return a;
    }
    // Chosen with `brass_player_alt_survey`, only where the note's own fingering was measurably
    // weak, late or in the wrong slot and a neighbour's speaks at once.
    match (inst, mute, midi.round() as i32) {
        // open trumpet: F#4, G4, Eb5, F#5 to A5 (G5 answered 17 dB down and late), B5, C6
        (0, MUTE_OPEN, 66) => -1.0,
        (0, MUTE_OPEN, 67) => -2.0,
        (0, MUTE_OPEN, 75) => 1.0,
        (0, MUTE_OPEN, 78) => -2.0,
        (0, MUTE_OPEN, 79) => -2.0,
        (0, MUTE_OPEN, 80) => 2.0,
        (0, MUTE_OPEN, 81) => 1.0,
        (0, MUTE_OPEN, 83) => -1.0,
        (0, MUTE_OPEN, 84) => -2.0,
        // cup section: F#4, Eb5, Ab5, A5, B5, D6
        (0, MUTE_CUP, 66) => -1.0,
        (0, MUTE_CUP, 75) => -1.0,
        (0, MUTE_CUP, 80) => 2.0,
        (0, MUTE_CUP, 81) => 1.0,
        (0, MUTE_CUP, 83) => -1.0,
        (0, MUTE_CUP, 86) => -2.0,
        // Harmon: C5, A5, C6
        (0, MUTE_HARMON, 72) => -1.0,
        (0, MUTE_HARMON, 81) => 1.0,
        (0, MUTE_HARMON, 84) => -2.0,
        // trombone: Ab4, B4
        (3, MUTE_OPEN, 68) => 2.0,
        (3, MUTE_OPEN, 71) => -1.0,
        _ => 0.0,
    }
}
#[cfg(test)]
thread_local! {
    /// Test hook: force the alternate-fingering offset, in semitones.
    pub(crate) static ALT_TEST: std::cell::Cell<Option<f64>> = const { std::cell::Cell::new(None) };
}

/// Player mode: cents of lip that put a note in its slot (settled, start-of-note extra and the
/// seconds it is held).
fn player_lip_cents(inst: usize, mute: usize, hz: f64, d: f64) -> (f64, f64, f64) {
    let t = crate::brass_mute_lip::trim_cents(inst, mute, 69.0 + 12.0 * (hz / 440.0).log2(), d);
    #[cfg(test)]
    let t = {
        let e = EARLY_TEST.with(|c| c.get()).unwrap_or((t.1, t.2));
        (LIP_TEST.with(|c| c.get()).unwrap_or(t.0), e.0, e.1)
    };
    t
}
#[cfg(test)]
thread_local! {
    /// Test hook (the mute lip learner): force the lip trim, in cents.
    pub(crate) static LIP_TEST: std::cell::Cell<Option<f64>> = const { std::cell::Cell::new(None) };
    /// Test hook (the lip learner): force the start-of-note extra (cents, seconds held).
    pub(crate) static EARLY_TEST: std::cell::Cell<Option<(f64, f64)>> = const { std::cell::Cell::new(None) };
    /// Test hook: the ear leaves the note alone.
    pub(crate) static EAR_OFF_TEST: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
#[cfg(test)]
fn ear_off_test() -> bool {
    EAR_OFF_TEST.with(|c| c.get())
}
#[cfg(not(test))]
#[inline]
fn ear_off_test() -> bool {
    false
}

/// Player mode: the attack's extra mouth pressure (× the note's) and how fast it dies away (s).
const PLAYER_KICK: f64 = 1.5;
const PLAYER_KICK_S: f64 = 0.0175;
/// Player mode: how much quicker the ear trims a settled note.
const PLAYER_EAR: f64 = 3.0;
/// Player mode: seconds over which the start-of-note lip lets go after its hold (the trumpets
/// step onto their pitch; the trombone and the tuba ease onto it as the long tube fills).
const PLAYER_EARLY_S: [f64; 8] = [0.03, 0.03, 0.03, 0.05, 0.03, 0.03, 0.09, 0.03];

impl Default for BrassControls {
    fn default() -> Self {
        BrassControls { inst: 0, mute: 0, dynamic: 0.6, artic: Artic::Normal, tongue: 0.5, attack: 0.15, release: 0.3, lip: 0.5, breath: 0.2, growl: 0.0, flutter: 0.0, vib_depth: 0.25, vib_rate_hz: 5.4, vib_delay_s: 0.4, plunger: 0.0, half_valve: 0.0, gliss: false, accuracy: 0.85, scoop: 0.0, rip: 0.0, player: false }
    }
}

/// Per-instrument lip and bore constants.
struct Lip {
    mu: f64,   // lip mass per area (kg/m²)
    w: f64,    // lip opening width (m)
    x0: f64,   // rest opening (m)
    q: f64,    // lip resonance Q
    l_nl: f64, // narrow-bore length over which the wave steepens (m)
    slide: bool,
}
const LIPS: [Lip; 8] = [
    Lip { mu: 1.5, w: 0.0100, x0: 0.000030, q: 7.0, l_nl: 0.95, slide: false },
    Lip { mu: 1.5, w: 0.0100, x0: 0.000030, q: 6.5, l_nl: 0.60, slide: false },
    Lip { mu: 1.6, w: 0.0105, x0: 0.000032, q: 6.0, l_nl: 0.30, slide: false },
    Lip { mu: 2.0, w: 0.0140, x0: 0.000045, q: 6.5, l_nl: 1.60, slide: true },
    Lip { mu: 2.3, w: 0.0160, x0: 0.000050, q: 6.0, l_nl: 1.70, slide: true },
    Lip { mu: 1.7, w: 0.0110, x0: 0.000032, q: 6.5, l_nl: 0.90, slide: false },
    Lip { mu: 2.8, w: 0.0200, x0: 0.000065, q: 5.5, l_nl: 0.80, slide: false },
    Lip { mu: 2.2, w: 0.0150, x0: 0.000045, q: 6.0, l_nl: 0.50, slide: false },
];

const RHO: f64 = 1.204;
const C0: f64 = 343.4;

#[derive(Clone, Copy)]
struct Bank {
    n: usize,
    sig: [f64; MAXM],
    om: [f64; MAXM],
    // Struct-of-arrays state so the per-sample loop is a straight run of multiply-adds.
    ar: [f64; MAXM],
    ai: [f64; MAXM],
    er: [f64; MAXM],
    ei: [f64; MAXM],
    xr: [f64; MAXM],
    xi: [f64; MAXM],
    /// Each mode's pole times dt at scale 1 (half-valve shaping included), for cheap rescaling.
    sdr: [f64; MAXM],
    sdi: [f64; MAXM],
    sd_max: f64,
    sum_ar: f64,
    /// Present half-step from `step`, folded into the next `v` instead of a second pass.
    pend: f64,
    upd: u32,
    r0: f64,
    zc: f64,
    zeff: f64,
    scale: f64,
    half: f64,
}

impl Bank {
    fn empty() -> Self {
        Bank {
            n: 0,
            sig: [0.0; MAXM],
            om: [0.0; MAXM],
            ar: [0.0; MAXM],
            ai: [0.0; MAXM],
            er: [0.0; MAXM],
            ei: [0.0; MAXM],
            xr: [0.0; MAXM],
            xi: [0.0; MAXM],
            sdr: [0.0; MAXM],
            sdi: [0.0; MAXM],
            sd_max: 0.0,
            sum_ar: 0.0,
            pend: 0.0,
            upd: 0,
            r0: 0.0,
            zc: 1.0,
            zeff: 0.0,
            scale: 0.0,
            half: -1.0,
        }
    }
    fn load(&mut self, t: &BrassBankT, zc: f64, keep_state: bool) {
        self.n = t.modes.len().min(MAXM);
        let mut sum = 0.0;
        for (i, m) in t.modes.iter().take(MAXM).enumerate() {
            self.sig[i] = m[0] as f64;
            self.om[i] = m[1] as f64;
            self.ar[i] = m[2] as f64;
            self.ai[i] = m[3] as f64;
            sum += m[2] as f64;
            if !keep_state {
                self.xr[i] = 0.0;
                self.xi[i] = 0.0;
            }
        }
        if !keep_state {
            self.pend = 0.0;
        }
        self.sum_ar = sum;
        self.r0 = t.r0 as f64;
        self.zc = zc;
        self.scale = 0.0;
    }
    /// Discretise with every resonance scaled by `scale` and smeared by a half-open valve.
    fn set_scale(&mut self, scale: f64, half: f64, dt: f64) {
        if (scale - self.scale).abs() < 1e-7 && (half - self.half).abs() < 1e-4 {
            return;
        }
        let ds = scale - self.scale;
        if (half - self.half).abs() < 1e-4 && self.scale != 0.0 && self.upd < 256 && self.sd_max * ds.abs() < 1e-3 {
            // A small pitch move (vibrato, glides): rotate each pole by exp(s·dt·Δscale) from a
            // short series (error below 1e-13) instead of a full complex exp per mode; a full
            // recompute every 256 updates keeps rounding from accumulating.
            for i in 0..self.n {
                let (zr, zi) = (self.sdr[i] * ds, self.sdi[i] * ds);
                let (z2r, z2i) = (zr * zr - zi * zi, 2.0 * zr * zi);
                let (z3r, z3i) = (z2r * zr - z2i * zi, z2r * zi + z2i * zr);
                let (pr, pi) = (1.0 + zr + 0.5 * z2r + z3r / 6.0, zi + 0.5 * z2i + z3i / 6.0);
                let (er, ei) = (self.er[i], self.ei[i]);
                self.er[i] = er * pr - ei * pi;
                self.ei[i] = er * pi + ei * pr;
            }
            self.upd += 1;
        } else {
            self.half = half;
            self.upd = 0;
            let damp = 1.0 + 7.0 * half;
            let drop = 1.0 - 0.035 * half;
            let mut mx = 0.0f64;
            for i in 0..self.n {
                // Only the bore's real resonances (sharp peaks) feel a half-open valve; the broad
                // high fitting modes come in cancelling pairs and must keep their shape (damping
                // them alone makes the bank non-passive and the lips run away).
                let sharp = self.om[i].abs() > 8.0 * self.sig[i].abs();
                self.sdr[i] = self.sig[i] * if sharp { damp } else { 1.0 } * dt;
                self.sdi[i] = self.om[i] * if sharp { drop } else { 1.0 } * dt;
                mx = mx.max(self.sdr[i].hypot(self.sdi[i]));
                let e = (C64::new(self.sdr[i], self.sdi[i]) * scale).exp();
                self.er[i] = e.re;
                self.ei[i] = e.im;
            }
            self.sd_max = mx;
        }
        self.scale = scale;
        self.zeff = (self.r0.max(0.0) + scale * dt * self.sum_ar).max(0.02) * self.zc;
    }
    /// Past-only part of the cup pressure; advances each mode by the past half-step (the state
    /// then holds e·(x + h·u_prev), and `step` adds the present half-step).
    #[inline]
    fn v(&mut self, u_prev: f64, dt: f64) -> f64 {
        let mut v = 0.0;
        let h = self.pend + 0.5 * dt * u_prev;
        self.pend = 0.0;
        let n = self.n;
        let (xr, xi) = (&mut self.xr[..n], &mut self.xi[..n]);
        let (er, ei, ar, ai) = (&self.er[..n], &self.ei[..n], &self.ar[..n], &self.ai[..n]);
        for i in 0..n {
            let r = xr[i] + h;
            let im = xi[i];
            let wr = er[i] * r - ei[i] * im;
            let wi = er[i] * im + ei[i] * r;
            xr[i] = wr;
            xi[i] = wi;
            v += ar[i] * wr - ai[i] * wi;
        }
        2.0 * v * self.scale * self.zc
    }
    #[inline]
    fn step(&mut self, u: f64, dt: f64) {
        self.pend += 0.5 * dt * u;
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Gesture {
    None,
    Fall,
    Doit,
}

pub struct BrassCore {
    sr: f64,
    dt: f64,
    ctl: BrassControls,
    /// [slot][layer]: slot = current / previous fingering (slur crossfade), layer = open / plunger-closed.
    banks: [[Bank; 2]; 2],
    cur: usize,
    cur_fing: usize,
    xfade: f64,
    xfade_inc: f64,
    plg: f64, // smoothed plunger closure
    half: f64,
    // lips
    y: f64,
    y1: f64,
    lc: (f64, f64, f64),
    lip_k: f64, // 1/(μ ω²) for the current lip frequency
    lip_f: f64,
    lip_set_f: f64,
    kdyn: f64,
    p_ref: f64,
    x_prev: f64,
    u_prev: f64,
    p_prev: f64,
    // breath
    pm: f64,
    pm_target: f64,
    pm_k: f64,
    thr: f64,
    released: bool,
    rel_k: f64,
    stop_tongue: bool,
    tongue: u32,
    overshoot: f64,
    /// Player mode: extra lip tension for a note under a mute (brass_mute_lip.rs), as a ratio.
    lip_trim: f64,
    /// Player mode: cents of extra lip while the note builds, dying away.
    lip_early: f64,
    /// Seconds the start-of-note lip is still held.
    early_t: f64,
    /// Seconds over which the attack's extra pressure dies away.
    kick_tc: f64,
    break_t: f64, // legato-tongue break remaining (s)
    wander: [f64; 3],
    wander_t: [f64; 3],
    turb: [f64; 2],
    flutter: f64,
    growl_ph: f64,
    growl_f: f64,
    flut_ph: f64,
    vib_c: f64,
    vib_s: f64,
    t: u64,
    // pitch
    target_hz: f64,
    base_scale: f64,
    slot_err: f64,
    slot_k: f64,
    lip_glide: f64,
    lip_glide_k: f64,
    slide_glide: f64,
    slide_k: f64,
    ear: f64,
    zc_lp: f64,
    zc_lp0: f64,
    ear_steady: u32,
    ear_s: f64,
    zc_last: f64,
    zc_since: f64,
    period_est: f64,
    bend: f64,
    bend_target: f64,
    partial: f64,
    // gestures
    gest: Gesture,
    gest_t: f64,
    gest_dur: f64,
    gest_depth: f64,
    shake: f64,
    shake_rate: f64,
    shake_ph: f64,
    // wave steepening
    warp_x: [f64; WARP_N],
    warp_a: [f64; WARP_N],
    warp_m: u64,
    warp_j: u64,
    warp_k: f64,
    dc: f64,
    // output
    hb: [f64; HB_N * 2],
    hb_pos: usize,
    hb_taps: [f64; HB_N],
    fir: [[[f32; FIR_N]; 2]; 2],
    fir_x: f64,
    hist: [f32; FIR_N * 2],
    hist_pos: usize,
    norm: f64,
    level: f64,
    fft_a: Vec<C64>,
    rng: Rng,
    habit: (f64, f64, f64, f64),
    pub(crate) habit_override: Option<(f64, f64, f64, f64)>,
    /// Test hook: silence the ear (the habit learner centres notes without it).
    pub(crate) ear_off: bool,
    pub(crate) dbg: (f64, f64, f64, f64),
}

impl BrassCore {
    pub fn new(sr: f32) -> Self {
        let mut s = BrassCore {
            sr: sr as f64,
            dt: 0.5 / sr as f64,
            ctl: BrassControls::default(),
            banks: [[Bank::empty(); 2]; 2],
            cur: 0,
            cur_fing: usize::MAX,
            xfade: 1.0,
            xfade_inc: 0.0,
            plg: 0.0,
            half: 0.0,
            y: 0.0,
            y1: 0.0,
            lc: (0.0, 0.0, 0.0),
            lip_k: 0.0,
            lip_f: 0.0,
            lip_set_f: 0.0,
            kdyn: 1.0,
            p_ref: 1500.0,
            x_prev: 0.0,
            u_prev: 0.0,
            p_prev: 0.0,
            pm: 0.0,
            pm_target: 0.0,
            pm_k: 0.0,
            thr: 2000.0,
            released: true,
            rel_k: 0.0,
            stop_tongue: false,
            tongue: 0,
            overshoot: 0.0,
            lip_trim: 1.0,
            lip_early: 0.0,
            early_t: 0.0,
            kick_tc: 0.035,
            break_t: 0.0,
            wander: [0.0; 3],
            wander_t: [0.0; 3],
            turb: [0.0; 2],
            flutter: 0.0,
            growl_ph: 0.0,
            growl_f: 110.0,
            flut_ph: 0.0,
            vib_c: 1.0,
            vib_s: 0.0,
            t: 0,
            target_hz: 440.0,
            base_scale: 1.0,
            slot_err: 0.0,
            slot_k: 0.0,
            lip_glide: 1.0,
            lip_glide_k: 0.0,
            slide_glide: 1.0,
            slide_k: 0.0,
            ear: 1.0,
            zc_lp: 0.0,
            zc_lp0: 0.0,
            ear_steady: 0,
            ear_s: 1.0,
            zc_last: 0.0,
            zc_since: 0.0,
            period_est: 0.0,
            bend: 1.0,
            bend_target: 1.0,
            partial: 2.0,
            gest: Gesture::None,
            gest_t: 0.0,
            gest_dur: 0.0,
            gest_depth: 0.0,
            shake: 0.0,
            shake_rate: 7.0,
            shake_ph: 0.0,
            warp_x: [0.0; WARP_N],
            warp_a: [0.0; WARP_N],
            warp_m: 0,
            warp_j: 0,
            warp_k: 0.0,
            dc: 0.0,
            hb: [0.0; HB_N * 2],
            hb_pos: 0,
            hb_taps: [0.0; HB_N],
            fir: [[[0.0; FIR_N]; 2]; 2],
            fir_x: 1.0,
            hist: [0.0; FIR_N * 2],
            hist_pos: 0,
            norm: 1.0,
            level: 0.0,
            fft_a: vec![C64::ZERO; FFT_N],
            rng: Rng(0xB2A5_0001),
            habit: (1.0, 0.75, 1500.0, 5.0),
            habit_override: None,
            ear_off: false,
            dbg: (0.0, 0.0, 0.0, 0.0),
        };
        s.set_sample_rate(sr);
        s
    }

    pub fn set_sample_rate(&mut self, sr: f32) {
        self.sr = sr as f64;
        self.dt = 0.5 / self.sr;
        let m = (HB_N - 1) as f64 / 2.0;
        let mut sum = 0.0;
        for i in 0..HB_N {
            let x = i as f64 - m;
            let sinc = if x == 0.0 { 1.0 } else { (std::f64::consts::PI * x * 0.45).sin() / (std::f64::consts::PI * x * 0.45) };
            let w = 0.42 - 0.5 * (2.0 * std::f64::consts::PI * i as f64 / (HB_N - 1) as f64).cos() + 0.08 * (4.0 * std::f64::consts::PI * i as f64 / (HB_N - 1) as f64).cos();
            self.hb_taps[i] = sinc * w;
        }
        for i in 0..HB_N / 2 {
            self.hb_taps[HB_N - 1 - i] = self.hb_taps[i];
        }
        for i in 0..HB_N {
            sum += self.hb_taps[i];
        }
        for t in self.hb_taps.iter_mut() {
            *t /= sum;
        }
    }

    pub fn is_quiet(&self) -> bool {
        self.released && self.pm < 5.0 && self.level < 2e-5
    }
    pub fn level(&self) -> f32 {
        self.level as f32
    }

    fn inst(&self) -> &'static BrassInstT {
        BRASS_INSTS[self.ctl.inst.min(BRASS_INSTS.len() - 1)]
    }

    /// The bank table for a fingering under a mute (falls back to open when the horn has no such mute).
    fn table(&self, mute: usize, fing: usize) -> &'static BrassBankT {
        let inst = self.inst();
        let b = if inst.banks[mute].is_empty() { inst.banks[0] } else { inst.banks[mute] };
        &b[fing.min(b.len() - 1)]
    }

    fn note_index(&self, midi: f64) -> usize {
        let notes = self.inst().notes;
        let lo = notes[0].midi as f64;
        ((midi - lo).round().max(0.0) as usize).min(notes.len() - 1)
    }

    /// Minimum-phase radiation filter from a tabulated magnitude (real cepstrum).
    fn build_fir(&mut self, t: &BrassBankT, slot: usize, layer: usize) {
        let nyq = 0.5 * self.sr;
        for k in 0..FFT_N {
            let kk = if k <= FFT_N / 2 { k } else { FFT_N - k };
            let f = (kk as f64 * self.sr / FFT_N as f64).max(20.0);
            let pos = ((f / 40.0).ln() / (16000.0f64 / 40.0).ln() * (BR_T_GRID - 1) as f64).clamp(0.0, (BR_T_GRID - 1) as f64);
            let i = (pos as usize).min(BR_T_GRID - 2);
            let fr = pos - i as f64;
            let mut db = t.t_db[i] as f64 * (1.0 - fr) + t.t_db[i + 1] as f64 * fr;
            // Above the table's validity the bell beams the highs forward; the mic sits a little off-axis.
            if f > 9000.0 {
                db -= 5.0 * (f / 9000.0).log2();
            }
            if f > nyq * 0.92 {
                db -= 40.0 * ((f - nyq * 0.92) / (nyq * 0.08)).min(1.0);
            }
            self.fft_a[k] = C64::new((db * std::f64::consts::LN_10 / 20.0).max(-40.0), 0.0);
        }
        fft(&mut self.fft_a, true);
        for k in 0..FFT_N {
            let w = if k == 0 || k == FFT_N / 2 { 1.0 } else if k < FFT_N / 2 { 2.0 } else { 0.0 };
            self.fft_a[k] = self.fft_a[k] * (w / FFT_N as f64);
        }
        fft(&mut self.fft_a, false);
        for k in 0..FFT_N {
            self.fft_a[k] = self.fft_a[k].exp();
        }
        fft(&mut self.fft_a, true);
        for i in 0..FIR_N {
            let fade = if i > FIR_N * 3 / 4 { 0.5 + 0.5 * (std::f64::consts::PI * (i - FIR_N * 3 / 4) as f64 / (FIR_N / 4) as f64).cos() } else { 1.0 };
            self.fir[slot][layer][i] = (self.fft_a[i].re / FFT_N as f64 * fade) as f32;
        }
    }

    /// Output normalisation: the open horn's mean transmission over 300 Hz–3 kHz.
    fn norm_for(inst: &BrassInstT) -> f64 {
        let mut s = 0.0f64;
        let mut c = 0.0f64;
        for b in inst.banks[0].iter() {
            for i in 0..BR_T_GRID {
                let f = t_grid_hz(i);
                if (300.0..3000.0).contains(&f) {
                    s += b.t_db[i] as f64;
                    c += 1.0;
                }
            }
        }
        10f64.powf(-(s / c.max(1.0)) / 20.0)
    }

    fn load_slot(&mut self, slot: usize, fing: usize, keep_state: bool) {
        let mute = self.ctl.mute;
        let zc = self.inst().zc as f64;
        let plunger = mute == MUTE_PLUNGER && !self.inst().banks[MUTE_PLUNGER].is_empty();
        let t0 = if plunger { self.table(MUTE_OPEN, fing) } else { self.table(mute, fing) };
        self.banks[slot][0].load(t0, zc, keep_state);
        self.build_fir(t0, slot, 0);
        if plunger {
            let t1 = self.table(MUTE_PLUNGER, fing);
            self.banks[slot][1].load(t1, zc, keep_state);
            self.build_fir(t1, slot, 1);
        } else {
            self.banks[slot][1].n = 0;
        }
        // Steepening: the narrow tubing (plus the fingering's extra) over which the wave travels.
        let lip = &LIPS[self.ctl.inst.min(7)];
        let l = lip.l_nl + 0.8 * t0.extra_m as f64;
        let gamma = 1.4;
        self.warp_k = (gamma + 1.0) / (2.0 * gamma) * (l / C0) / (RHO * C0 * C0) / self.dt;
    }

    fn lip_setup(&mut self, f: f64) {
        let lip = &LIPS[self.ctl.inst.min(7)];
        // Up the register the player firms and thins the lip: its resonance sharpens, which is what
        // lets the high partials (crowded together, each a weak pull) slot at all.
        // Tied to the partial number: the higher the partial, the closer its neighbours.
        let firm = 2.0 * (self.partial / 4.0).clamp(1.0, 4.0).powf(1.5);
        let q = lip.q * firm * (0.75 + 0.5 * self.ctl.lip as f64);
        let w = 2.0 * std::f64::consts::PI * f;
        let g = w / q;
        let rr = (-0.5 * g * self.dt).exp();
        let wd = (w * w - 0.25 * g * g).max(1.0).sqrt();
        let a1 = 2.0 * rr * (wd * self.dt).cos();
        let a2 = rr * rr;
        self.lc = (a1, a2, 1.0 - a1 + a2);
        // Low in the register more of the lip vibrates (more mass in the cup): its effective mass
        // rises roughly as 1/f, so its stiffness grows ~f rather than ~f².
        let f_ref = 2.0 * self.inst().open2_hz as f64;
        let mu = lip.mu * (f_ref / f.max(20.0)).powf(0.9);
        self.lip_k = 1.0 / (mu * w * w);
        self.lip_set_f = f;
    }

    pub fn trigger(&mut self, midi: f32, ctl: BrassControls, legato: bool, rng_seed: u32) {
        let inst_i = ctl.inst.min(BRASS_INSTS.len() - 1);
        let changed = inst_i != self.ctl.inst || ctl.mute != self.ctl.mute || self.banks[self.cur][0].n == 0;
        let prev_target = self.target_hz;
        let prev_fing_key = (self.ctl.inst, self.ctl.mute);
        self.ctl = ctl;
        self.ctl.inst = inst_i;
        let alt = if ctl.player { player_alt(inst_i, ctl.mute.min(5), midi as f64) } else { 0.0 };
        let ni = self.note_index(midi as f64 + alt);
        let note = &self.inst().notes[ni];
        let mute = ctl.mute.min(5);
        self.target_hz = 440.0 * 2f64.powf((midi as f64 - 69.0) / 12.0);
        let peak = note.peak_hz[mute] as f64;
        let nominal = 440.0 * 2f64.powf((note.midi as f64 - 69.0) / 12.0);
        let off = midi as f64 - note.midi as f64;
        self.habit = self.habit_override.unwrap_or_else(|| crate::brass_habits::habit(inst_i, ni));
        let base = nominal / peak * 2f64.powf(off / 12.0) * self.habit.0;
        let prev_partial = self.partial;
        self.partial = note.partial as f64;
        if self.rng.0 == 0xB2A5_0001 {
            self.rng = Rng(rng_seed | 1);
        }
        self.norm = Self::norm_for(self.inst());
        let fing = note.fing as usize;
        let can_slur = legato && !self.released && !changed && self.pm > 0.2 * self.thr && prev_fing_key == (inst_i, ctl.mute);
        let lip = &LIPS[inst_i];
        let same_fing = can_slur && self.cur_fing == fing;
        if can_slur && same_fing {
            // Lip slur: the bore stays; the lips move to the next slot.
            self.lip_glide = (prev_target / self.target_hz) * 1.0;
            self.lip_glide_k = 1.0 - (-1.0 / (0.014 * 2.0 * self.sr)).exp();
            let _ = prev_partial;
        } else if can_slur {
            let next = 1 - self.cur;
            self.load_slot(next, fing, false);
            self.cur = next;
            self.xfade = 0.0;
            if lip.slide && ctl.gliss {
                // True glissando: the slide moves, the pitch follows; the new bank takes over at once.
                self.xfade_inc = 1.0 / (0.004 * 2.0 * self.sr);
                self.slide_glide = prev_target / self.target_hz;
                let dist = (12.0 * (prev_target / self.target_hz).log2()).abs();
                let secs = 0.05 + 0.025 * dist;
                self.slide_k = 1.0 - (-1.0 / (0.35 * secs * 2.0 * self.sr)).exp();
            } else if lip.slide {
                // Legato tongue across the slide move ("du").
                self.xfade_inc = 1.0 / (0.010 * 2.0 * self.sr);
                self.break_t = 0.022;
            } else {
                // Valves: ~12 ms of travel with the valve half open in between.
                self.xfade_inc = 1.0 / (0.012 * 2.0 * self.sr);
            }
            self.fir_x = 0.0;
            self.lip_glide = prev_target / self.target_hz;
            self.lip_glide_k = 1.0 - (-1.0 / (0.012 * 2.0 * self.sr)).exp();
        } else {
            self.cur = 0;
            self.load_slot(0, fing, false);
            self.banks[1][0].n = 0;
            self.banks[1][1].n = 0;
            self.xfade = 1.0;
            self.fir_x = 1.0;
            self.ear = 1.0;
            self.ear_s = 1.0;
            self.y = 0.0;
            self.y1 = 0.0;
            self.x_prev = lip.x0;
            self.u_prev = 0.0;
            self.p_prev = 0.0;
            self.t = 0;
            self.vib_c = 1.0;
            self.vib_s = 0.0;
            self.period_est = 0.0;
            self.lip_glide = 1.0;
            self.slide_glide = 1.0;
            self.gest = Gesture::None;
            self.dc = 0.0;
            for v in self.warp_x.iter_mut() {
                *v = 0.0;
            }
            self.warp_m = 0;
            self.warp_j = 0;
            for (i, a) in self.warp_a.iter_mut().enumerate() {
                *a = i as f64 - WARP_N as f64;
            }
            // The tongue holds the air back while the breath builds (shorter for a hard attack).
            let tg = (ctl.tongue as f64).clamp(0.0, 1.0);
            let tongue_s = match ctl.artic {
                Artic::Ghost => 0.006,
                Artic::Legato => 0.004,
                _ => 0.030 - 0.018 * tg,
            };
            self.tongue = (tongue_s * 2.0 * self.sr) as u32;
            self.overshoot = match ctl.artic {
                Artic::Accent => 0.45,
                Artic::Marcato => 0.6,
                Artic::Sforzando => 0.9,
                Artic::Ghost | Artic::Legato => 0.0,
                // A jazz player's "ta": a short, hard kick of air that sets the lips buzzing in
                // their slot inside 50–100 ms; the plain attack took 150–400 ms to lock.
                _ if ctl.player => PLAYER_KICK,
                _ => 0.12 + 0.25 * tg,
            };
            self.kick_tc = if ctl.player && self.overshoot == PLAYER_KICK { PLAYER_KICK_S } else { 0.035 };
            // Lip tension seeks the slot: it starts off (a sloppy player further), and settles.
            let acc = (ctl.accuracy as f64).clamp(0.0, 1.0);
            let r = self.rng.bipolar() as f64;
            self.slot_err = (1.0 - acc) * 0.07 * r - 0.012 * (1.0 - 0.6 * acc);
            self.slot_k = 1.0 - (-1.0 / ((0.025 + 0.05 * (1.0 - acc)) * 2.0 * self.sr)).exp();
            if ctl.scoop > 0.0 {
                self.lip_glide = 2f64.powf(-(ctl.scoop as f64) / 12.0);
                self.lip_glide_k = 1.0 - (-1.0 / (0.06 * 2.0 * self.sr)).exp();
            }
            if ctl.rip > 0.0 {
                self.lip_glide = 2f64.powf(-(ctl.rip as f64) / 12.0);
                self.lip_glide_k = 1.0 - (-1.0 / (0.09 * 2.0 * self.sr)).exp();
            }
            self.growl_f = 85.0 + 70.0 * self.rng.next_f32() as f64;
            self.pm = 0.0;
        }
        self.cur_fing = fing;
        self.base_scale = base;
        self.released = false;
        self.stop_tongue = false;
        self.set_dynamic(ctl.dynamic);
        let onset = 0.003 + 0.10 * (ctl.attack as f64).powi(2);
        self.pm_k = 1.0 - (-1.0 / (onset * 2.0 * self.sr)).exp();
        let rel = 0.025 + 0.30 * (ctl.release as f64).powi(2);
        self.rel_k = 1.0 - (-1.0 / (rel * 2.0 * self.sr)).exp();
        if ctl.player {
            let (late, early, hold) = player_lip_cents(inst_i, mute, self.target_hz, ctl.dynamic as f64);
            self.lip_trim = 2f64.powf(late / 1200.0);
            self.lip_early = if can_slur { 0.0 } else { early };
            self.early_t = hold;
        } else {
            self.lip_trim = 1.0;
            self.lip_early = 0.0;
        }
        self.lip_setup(self.target_hz * self.habit.1 * self.lip_trim);
    }

    /// Blowing pressure for a dynamic: from just over the note's threshold (pp) to several times it (ff).
    pub fn set_dynamic(&mut self, d: f32) {
        let d = (d.clamp(0.0, 1.0)) as f64;
        self.ctl.dynamic = d as f32;
        let ghost = if self.ctl.artic == Artic::Ghost { 0.6 } else { 1.0 };
        self.thr = self.habit.2;
        // Bracing starts above a fixed per-note reference (the habit learner sees the same one).
        self.p_ref = brass_ref_pa(self.ctl.inst, self.target_hz);
        // pp just over the threshold, ff at the note's learned ceiling (where it still holds its slot).
        let ceil = self.habit.3.max(1.5);
        self.pm_target = self.thr * (1.1 + (ceil - 1.1) * d.powf(1.5)) * ghost;
    }

    pub fn release(&mut self) {
        self.released = true;
        self.stop_tongue = matches!(self.ctl.artic, Artic::Staccato | Artic::Marcato);
    }

    pub fn set_bend(&mut self, ratio: f32) {
        self.bend_target = ratio.clamp(0.5, 2.0) as f64;
    }
    pub fn set_plunger(&mut self, closed: f32) {
        self.ctl.plunger = closed.clamp(0.0, 1.0);
    }
    pub fn set_half_valve(&mut self, h: f32) {
        self.ctl.half_valve = h.clamp(0.0, 1.0);
    }
    /// A fall off the note: the lips loosen through the partials (valves half down), `semis` deep.
    pub fn fall(&mut self, semis: f32, secs: f32) {
        self.gest = Gesture::Fall;
        self.gest_t = 0.0;
        self.gest_dur = secs.max(0.05) as f64;
        self.gest_depth = semis.max(0.5) as f64;
    }
    /// A doit: up off the note through the partials.
    pub fn doit(&mut self, semis: f32, secs: f32) {
        self.gest = Gesture::Doit;
        self.gest_t = 0.0;
        self.gest_dur = secs.max(0.05) as f64;
        self.gest_depth = semis.max(0.5) as f64;
    }
    /// A lip shake (trill to the partial above): depth 0 off … 1 full, rate in Hz.
    pub fn set_shake(&mut self, depth: f32, rate_hz: f32) {
        self.shake = depth.clamp(0.0, 1.0) as f64;
        self.shake_rate = rate_hz.clamp(2.0, 14.0) as f64;
    }

    /// One host-rate sample.
    pub fn render(&mut self, mod_wheel: f32) -> f32 {
        let a = self.core_sample(mod_wheel);
        self.hb[self.hb_pos] = a;
        self.hb[self.hb_pos + HB_N] = a;
        self.hb_pos = if self.hb_pos + 1 == HB_N { 0 } else { self.hb_pos + 1 };
        let b = self.core_sample(mod_wheel);
        let y = self.push_hb(b) as f32;
        // History written twice so the newest FIR_N samples are always one contiguous slice.
        self.hist[self.hist_pos] = y;
        self.hist[self.hist_pos + FIR_N] = y;
        // Radiation: [slot][layer] filters, weighted by the slur crossfade and the plunger.
        let g = self.plg;
        let plunger = self.banks[self.cur][1].n > 0;
        let crossing = self.fir_x < 1.0;
        let w_lay = [1.0 - if plunger { g } else { 0.0 }, if plunger { g } else { 0.0 }];
        let w_slot = [self.fir_x, if crossing { 1.0 - self.fir_x } else { 0.0 }];
        let slots = [self.cur, 1 - self.cur];
        let mut out = 0.0;
        for si in 0..2 {
            if w_slot[si] <= 0.0 {
                continue;
            }
            for li in 0..2 {
                let w = w_slot[si] * w_lay[li];
                if w <= 1e-6 {
                    continue;
                }
                let f = &self.fir[slots[si]][li];
                // hist[pos+FIR_N] is the newest; walk back from it.
                let h = &self.hist[self.hist_pos + 1..self.hist_pos + 1 + FIR_N];
                let mut acc = [0.0f32; 4];
                for i in (0..FIR_N).step_by(4) {
                    acc[0] += f[i] * h[FIR_N - 1 - i];
                    acc[1] += f[i + 1] * h[FIR_N - 2 - i];
                    acc[2] += f[i + 2] * h[FIR_N - 3 - i];
                    acc[3] += f[i + 3] * h[FIR_N - 4 - i];
                }
                out += w * (acc[0] + acc[1] + acc[2] + acc[3]) as f64;
            }
        }
        self.hist_pos = (self.hist_pos + 1) % FIR_N;
        if crossing {
            self.fir_x = (self.fir_x + 1.0 / (0.012 * self.sr)).min(1.0);
        }
        let out = out * self.norm * 2.5e-4;
        let ao = out.abs();
        self.level = if ao > self.level { ao } else { self.level * 0.9995 };
        out as f32
    }

    #[inline]
    fn push_hb(&mut self, x: f64) -> f64 {
        // History written twice so the window is one contiguous slice (oldest first); the taps are
        // symmetric, so mirrored pairs share a multiply.
        self.hb[self.hb_pos] = x;
        self.hb[self.hb_pos + HB_N] = x;
        self.hb_pos = if self.hb_pos + 1 == HB_N { 0 } else { self.hb_pos + 1 };
        let w = &self.hb[self.hb_pos..self.hb_pos + HB_N];
        let m = HB_N / 2;
        let mut s = self.hb_taps[m] * w[m];
        for i in 0..m {
            s += self.hb_taps[i] * (w[i] + w[HB_N - 1 - i]);
        }
        s
    }

    #[inline]
    fn core_sample(&mut self, mod_wheel: f32) -> f64 {
        let dt = self.dt;
        let fs = 1.0 / dt;
        self.t += 1;
        let c = self.ctl;
        let lip = &LIPS[c.inst.min(7)];
        let tsec = self.t as f64 * dt;
        // ── gestures (falls, doits) ──
        let (mut g_lip, mut g_scale, mut g_half, mut g_pm) = (1.0, 1.0, 0.0, 1.0);
        if self.gest != Gesture::None {
            self.gest_t += dt;
            let u = (self.gest_t / self.gest_dur).min(1.0);
            let curve = u.powf(1.6);
            // Valve horns rip through the partials (mostly lip); slide horns pull the slide too.
            let smooth = if lip.slide { 0.85 } else { 0.25 };
            let sgn = if self.gest == Gesture::Fall { -1.0 } else { 1.0 };
            let semis = sgn * self.gest_depth * curve;
            g_lip = 2f64.powf(semis / 12.0);
            g_scale = 2f64.powf(semis * smooth / 12.0);
            g_half = if lip.slide { 0.0 } else { 0.45 * (u * 5.0).min(1.0) };
            g_pm = if sgn < 0.0 { 1.0 - 0.55 * curve } else { 1.0 + 0.1 * curve };
            if u >= 1.0 {
                self.released = true;
                self.rel_k = self.rel_k.max(1.0 - (-1.0 / (0.03 * fs)).exp());
            }
        }
        // ── breath ──
        let target = if self.released { 0.0 } else { self.pm_target };
        let k = if self.released { if self.stop_tongue { 1.0 - (-1.0 / (0.004 * fs)).exp() } else { self.rel_k } } else { self.pm_k };
        self.pm += (target - self.pm) * k;
        if self.t % 2048 == 0 {
            for i in 0..3 {
                self.wander_t[i] = self.rng.bipolar() as f64;
            }
        }
        let rates = [2.0, 10.0, 40.0];
        for i in 0..3 {
            self.wander[i] += (self.wander_t[i] - self.wander[i]) * rates[i] * dt;
        }
        let drift = (0.02 * self.wander[0] + 0.025 * self.wander[1] + 0.015 * self.wander[2]);
        let pitch_wander = (0.0008 * self.wander[0] + 0.0012 * self.wander[1]);
        // ── vibrato: the lip (pitch and a little breath) ──
        let vib_on = (tsec - c.vib_delay_s as f64).max(0.0);
        let bloom = (vib_on / 0.3).min(1.0);
        let depth = ((c.vib_depth as f64) + 0.7 * mod_wheel as f64).min(1.0) * bloom;
        // A rotating phasor instead of sin(): the step is tiny (< 1e-3 rad), so short series for its
        // cos/sin are exact to rounding; renormalised every sample.
        let th = 2.0 * std::f64::consts::PI * (c.vib_rate_hz as f64) * (1.0 + 0.04 * self.wander[1]) * dt;
        let th2 = th * th;
        let (cs, sn) = (1.0 - th2 * 0.5 + th2 * th2 / 24.0, th * (1.0 - th2 / 6.0 + th2 * th2 / 120.0));
        let (vc, vs) = (self.vib_c * cs - self.vib_s * sn, self.vib_s * cs + self.vib_c * sn);
        let g = 1.5 - 0.5 * (vc * vc + vs * vs);
        self.vib_c = vc * g;
        self.vib_s = vs * g;
        let vib = self.vib_s * depth;
        // ── shake: the lips trill to the partial above ──
        let mut shake_lip = 1.0;
        if self.shake > 0.0 {
            self.shake_ph += self.shake_rate * dt;
            if self.shake_ph >= 1.0 {
                self.shake_ph -= 1.0;
            }
            let sq = 0.5 + 0.5 * (3.0 * (2.0 * std::f64::consts::PI * self.shake_ph).sin()).tanh();
            shake_lip = 1.0 + self.shake * sq * (1.0 / self.partial.max(2.0));
        }
        // ── mouth pressure: tongue, overshoot, legato break, growl, flutter tongue ──
        let kf = (2.0 * std::f64::consts::PI * 60.0 * dt).min(0.5);
        self.flutter += (self.rng.bipolar() as f64 - self.flutter) * kf;
        let mut pm = self.pm * (1.0 + drift + 0.8 * self.flutter) * g_pm * (1.0 + 0.04 * vib);
        if self.tongue == 0 && self.overshoot > 0.0 {
            pm *= 1.0 + self.overshoot;
            self.overshoot *= 1.0 - dt / self.kick_tc;
            if self.overshoot < 1e-3 {
                self.overshoot = 0.0;
            }
        }
        let mut pinch = 1.0;
        if self.break_t > 0.0 {
            self.break_t -= dt;
            let b = (self.break_t / 0.022).clamp(0.0, 1.0);
            pinch = 1.0 - 0.85 * (std::f64::consts::PI * b).sin();
        }
        if c.growl > 0.0 {
            self.growl_ph += self.growl_f * (1.0 + 0.03 * self.wander[2]) * dt;
            if self.growl_ph >= 1.0 {
                self.growl_ph -= 1.0;
            }
            let ph = self.growl_ph;
            let glottal = if ph < 0.6 { (std::f64::consts::PI * ph / 0.6).sin().powi(2) } else { 0.0 };
            pm *= 1.0 + 0.6 * c.growl as f64 * (glottal - 0.35);
        }
        if c.flutter > 0.0 {
            // The tongue rolls ("frrr") at ~24 Hz, briefly closing the air off each time.
            self.flut_ph += 24.0 * (1.0 + 0.05 * self.wander[2]) * dt;
            if self.flut_ph >= 1.0 {
                self.flut_ph -= 1.0;
            }
            let shut = (1.0 - (self.flut_ph * 4.0).min(1.0)).powi(2);
            pinch *= 1.0 - 0.9 * c.flutter as f64 * shut;
        }
        // ── pitch: bore scale and lip frequency ──
        self.bend += (self.bend_target - self.bend) * (dt / 0.004).min(1.0);
        self.slot_err -= self.slot_err * self.slot_k;
        self.lip_glide += (1.0 - self.lip_glide) * self.lip_glide_k;
        self.slide_glide += (1.0 - self.slide_glide) * self.slide_k;
        self.plg += ((c.plunger as f64) - self.plg) * (dt / 0.02).min(1.0);
        let half_t = (c.half_valve as f64).max(g_half).max(if self.xfade < 1.0 && !lip.slide { 0.0 * (std::f64::consts::PI * self.xfade).sin() } else { 0.0 });
        self.half += (half_t - self.half) * (dt / 0.003).min(1.0);
        // The ear's correction reaches the embouchure smoothly (≈60 ms), not in per-period steps,
        // which would act as a jittery vibrato and smear the upper harmonics into hiss.
        self.ear_s += (self.ear - self.ear_s) * (dt / 0.06);
        let early = if self.lip_early != 0.0 {
            if self.early_t > 0.0 {
                self.early_t -= dt;
            } else {
                self.lip_early -= self.lip_early * dt / PLAYER_EARLY_S[self.ctl.inst.min(7)];
                if self.lip_early.abs() < 0.05 {
                    self.lip_early = 0.0;
                }
            }
            let e = self.lip_early * (std::f64::consts::LN_2 / 1200.0);
            1.0 + e + 0.5 * e * e
        } else {
            1.0
        };
        let scale = self.base_scale * self.lip_trim * early * self.ear_s * self.bend * self.slide_glide * g_scale * (1.0 + 0.006 * vib + pitch_wander);
        let lip_f = self.target_hz * self.habit.1 * self.lip_trim * early * self.ear_s * self.bend * self.slide_glide * g_lip * shake_lip * self.lip_glide * (1.0 + self.slot_err) * (1.0 + 0.05 * vib) * (1.0 + 0.3 * pitch_wander);
        if self.t % 32 == 0 {
            for sl in self.banks.iter_mut() {
                for b in sl.iter_mut() {
                    if b.n > 0 {
                        b.set_scale(scale, self.half, dt);
                    }
                }
            }
            if (lip_f / self.lip_set_f - 1.0).abs() > 2e-4 {
                self.lip_setup(lip_f);
            }
            // Blowing harder, the player also braces the lips (more compression in the corners),
            // so the static opening grows slower than the pressure and the lips keep closing every
            // cycle at ff instead of being blown open into a dull, sine-like buzz.
            self.kdyn = (self.p_ref / self.pm.max(1.0)).clamp(0.02, 1.0).sqrt();
        }
        self.lip_f = lip_f;
        // ── lips: outward-striking valve pushed by mouth over cup pressure ──
        let x0 = lip.x0 * (1.4 - 0.8 * c.lip as f64);
        let dp = pm - self.p_prev;
        let h_raw = self.x_prev;
        let ec = lip.x0 * CLOSE_W;
        let contact = 4.0 / self.lip_k * 0.5 * ((h_raw * h_raw + ec * ec).sqrt() - h_raw - ec);
        let (a1, a2, b) = self.lc;
        let mut y_new = a1 * self.y - a2 * self.y1 + b * (dp + contact);
        if self.tongue > 0 {
            self.tongue -= 1;
            y_new = 0.0;
        }
        self.y1 = self.y;
        self.y = y_new;
        let x = x0 + self.y * self.lip_k * self.kdyn;
        let dx = (x - self.x_prev) * fs;
        self.x_prev = x;
        // Lips meet over a little width, not at a point: a rounded closure (soft max with a width of
        // a fraction of the rest opening) instead of a hard corner, which would alias into hiss.
        let e = lip.x0 * CLOSE_W;
        let h = if self.tongue > 0 { 0.0 } else { 0.5 * (x + (x * x + e * e).sqrt()) };
        // ── flow, solved with the bore ──
        let u_lip = lip.w * 0.0015 * dx * if h > 0.0 { 1.0 } else { 0.0 };
        let (slot_c, slot_o) = (self.cur, 1 - self.cur);
        let wx = self.xfade;
        let wl = [1.0 - if self.banks[slot_c][1].n > 0 { self.plg } else { 0.0 }, if self.banks[slot_c][1].n > 0 { self.plg } else { 0.0 }];
        let mut v = 0.0;
        let mut z = 0.0;
        for li in 0..2 {
            if wl[li] > 0.0 && self.banks[slot_c][li].n > 0 {
                v += self.banks[slot_c][li].v(self.u_prev, dt) * wx * wl[li];
                z += self.banks[slot_c][li].zeff * wx * wl[li];
            }
            if wx < 1.0 && wl[li] > 0.0 && self.banks[slot_o][li].n > 0 {
                v += self.banks[slot_o][li].v(self.u_prev, dt) * (1.0 - wx) * wl[li];
                z += self.banks[slot_o][li].zeff * (1.0 - wx) * wl[li];
            }
        }
        let nz = self.rng.bipolar() as f64;
        // Breath turbulence at the lips: a soft band around 0.5–3 kHz, and far quieter than the
        // tone (the bell lifts the highs, so a bright noise here turns into hiss).
        self.turb[0] += 0.12 * (nz - self.turb[0]);
        self.turb[1] += 0.025 * (self.turb[0] - self.turb[1]);
        let turb = (self.turb[0] - self.turb[1]) * breath_k(c.breath as f64);
        let kk = lip.w * h * (2.0 / RHO).sqrt() * (1.0 + turb) * pinch;
        let d = pm - v - z * u_lip;
        let k2 = kk * kk;
        let ub = if kk <= 0.0 {
            0.0
        } else if d >= 0.0 {
            0.5 * (-k2 * z + (k2 * k2 * z * z + 4.0 * k2 * d).sqrt())
        } else {
            -0.5 * (-k2 * z + (k2 * k2 * z * z - 4.0 * k2 * d).sqrt())
        };
        let u = ub + u_lip;
        let p = v + z * u;
        for li in 0..2 {
            if self.banks[slot_c][li].n > 0 {
                self.banks[slot_c][li].step(u, dt);
            }
            if wx < 1.0 && self.banks[slot_o][li].n > 0 {
                self.banks[slot_o][li].step(u, dt);
            }
        }
        if wx < 1.0 {
            self.xfade = (wx + self.xfade_inc).min(1.0);
            if self.xfade >= 1.0 {
                self.banks[slot_o][0].n = 0;
                self.banks[slot_o][1].n = 0;
            }
        }
        self.u_prev = u;
        self.p_prev = p;
        self.dbg = (pm, x, u, p);
        self.ear_listen(p, vib);
        // ── the outgoing wave, steepened on its way down the tubing ──
        let zc = self.inst().zc as f64;
        let pplus = 0.5 * (p + zc * u);
        self.dc += (pplus - self.dc) * (2.0 * std::f64::consts::PI * 12.0 * dt);
        self.steepen(pplus - self.dc)
    }

    /// Amplitude-dependent travel time: each sample arrives D − k·p samples later (a compression
    /// sooner than a rarefaction). Where a later sample would overtake an earlier one the wave has
    /// shocked; arrivals are kept in order, which is the shock front.
    #[inline]
    fn steepen(&mut self, x: f64) -> f64 {
        let m = self.warp_m;
        let shift = (self.warp_k * x).clamp(-(WARP_D - 2.0), WARP_D - 2.0);
        let prev_a = self.warp_a[((m + WARP_N as u64 - 1) % WARP_N as u64) as usize];
        let a = (m as f64 + WARP_D - shift).max(prev_a + SHOCK_GAP);
        let idx = (m % WARP_N as u64) as usize;
        self.warp_x[idx] = x;
        self.warp_a[idx] = a;
        self.warp_m += 1;
        // Read the wave as it arrives at time n = m.
        let n = m as f64;
        let mut j = self.warp_j;
        while j + 1 < self.warp_m && self.warp_a[((j + 1) % WARP_N as u64) as usize] <= n {
            j += 1;
        }
        if self.warp_m - j >= WARP_N as u64 - 1 {
            j = self.warp_m - (WARP_N as u64 - 2);
        }
        self.warp_j = j;
        let (ia, ib) = ((j % WARP_N as u64) as usize, ((j + 1) % WARP_N as u64) as usize);
        let (aa, ab) = (self.warp_a[ia], self.warp_a[ib]);
        if j + 1 >= self.warp_m || ab <= aa {
            return self.warp_x[ia];
        }
        let fr = ((n - aa) / (ab - aa)).clamp(0.0, 1.0);
        self.warp_x[ia] + (self.warp_x[ib] - self.warp_x[ia]) * fr
    }

    #[cfg(test)]
    pub(crate) fn ear_state(&self) -> (f64, f64, f64) {
        (self.ear, self.period_est * self.dt, 1.0 / (self.target_hz * self.bend * self.slide_glide))
    }

    /// The player's ear: the period from zero crossings of the low-passed cup pressure; nudge the
    /// embouchure toward the note (slowly — a player, not an autotuner).
    #[inline]
    fn ear_listen(&mut self, p: f64, vib: f64) {
        // Two poles at the note: the cup pressure is rich in harmonics, and their zero crossings
        // would otherwise fool the ear.
        let fc = (self.target_hz * self.bend).min(2500.0);
        let k = (2.0 * std::f64::consts::PI * fc * self.dt).min(0.9);
        self.zc_lp0 += k * (p - self.zc_lp0);
        self.zc_lp += k * (self.zc_lp0 - self.zc_lp);
        self.zc_since += 1.0;
        if self.zc_last <= 0.0 && self.zc_lp > 0.0 && self.zc_since > 4.0 {
            let frac = self.zc_last / (self.zc_last - self.zc_lp);
            let period = self.zc_since - 1.0 + frac;
            self.zc_since = 1.0 - frac;
            let expect = 1.0 / (self.target_hz * self.bend * self.slide_glide * self.dt);
            if (period / expect - 1.0).abs() < 0.2 && self.gest == Gesture::None && self.shake == 0.0 {
                // A player only corrects a note once it has settled: count steady periods first, or
                // the ear chases the attack transient and overshoots.
                let steady = self.period_est > 0.0 && (period / self.period_est - 1.0).abs() < 0.008;
                self.ear_steady = if steady { self.ear_steady + 1 } else { 0 };
                self.period_est = if self.period_est == 0.0 { period } else { self.period_est + 0.2 * (period - self.period_est) };
                if !self.ear_off && !ear_off_test() && self.ear_steady >= 8 && self.t as f64 * self.dt > 0.05 && self.pm > 0.5 * self.thr && !self.released {
                    let err = (self.period_est / expect).ln() - 0.006 * vib;
                    let gain = if self.ctl.player { PLAYER_EAR } else { 1.0 } * 0.6 * self.period_est * self.dt / 0.25;
                    self.ear = (self.ear * (gain * err).exp()).clamp(0.96, 1.04);
                }
            }
        }
        self.zc_last = self.zc_lp;
    }
}

/// In-place radix-2 FFT (forward when `fwd`).
fn fft(a: &mut [C64], fwd: bool) {
    let n = a.len();
    let mut j = 0;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j |= bit;
        if i < j {
            a.swap(i, j);
        }
    }
    let mut len = 2;
    while len <= n {
        let ang = 2.0 * std::f64::consts::PI / len as f64 * if fwd { -1.0 } else { 1.0 };
        let wl = C64::new(ang.cos(), ang.sin());
        for i in (0..n).step_by(len) {
            let mut w = C64::new(1.0, 0.0);
            for k in 0..len / 2 {
                let u = a[i + k];
                let v = a[i + k + len / 2] * w;
                a[i + k] = u + v;
                a[i + k + len / 2] = u - v;
                w = w * wl;
            }
        }
        len <<= 1;
    }
}

/// Minimum spacing of arrivals at the shock front (internal samples): a real shock has a finite
/// rise time, and a zero-width step aliases into fizz.
const SHOCK_GAP: f64 = 0.6;
const BREATH_BASE: f64 = 0.01;
const BREATH_GAIN: f64 = 0.2;
#[inline]
fn breath_k(b: f64) -> f64 {
    BREATH_BASE + BREATH_GAIN * b
}
/// Rounded lip closure width, as a fraction of the rest opening.
const CLOSE_W: f64 = 0.3;

#[cfg(test)]
impl BrassCore {
    /// Timing split: (core pair only, core pair + decimator) per host sample, seconds per second.
    pub(crate) fn bench_split(&mut self, n: usize) -> (f64, f64) {
        let t0 = std::time::Instant::now();
        let mut a = 0.0;
        for _ in 0..n {
            a += self.core_sample(0.0) + self.core_sample(0.0);
        }
        let t1 = t0.elapsed().as_secs_f64();
        let t0 = std::time::Instant::now();
        for _ in 0..n {
            let x = self.core_sample(0.0);
            self.hb[self.hb_pos] = x;
            self.hb[self.hb_pos + HB_N] = x;
            self.hb_pos = if self.hb_pos + 1 == HB_N { 0 } else { self.hb_pos + 1 };
            let y = self.core_sample(0.0);
            a += self.push_hb(y);
        }
        let t2 = t0.elapsed().as_secs_f64();
        std::hint::black_box(a);
        (t1, t2)
    }
    /// Energy of the current radiation filter past each length, relative to its total (dB).
    pub(crate) fn fir_tail_db(&self, lens: &[usize]) -> Vec<f64> {
        let f = &self.fir[self.cur][0];
        let tot: f64 = f.iter().map(|v| (*v as f64).powi(2)).sum::<f64>().max(1e-30);
        lens.iter().map(|&n| 10.0 * (f[n.min(FIR_N)..].iter().map(|v| (*v as f64).powi(2)).sum::<f64>().max(1e-30) / tot).log10()).collect()
    }
}
