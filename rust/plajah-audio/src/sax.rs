//! SAX — the four saxophones (alto, tenor, baritone, soprano) as a cane reed on the air column
//! of an instrument that was actually designed: cone, mouthpiece, tone holes, octave vents, bell
//! (`sax_design.rs` builds them and computes their acoustics; `sax_tables.rs` holds the result).
//!
//! The reed is a damped mass-spring valve (its resonance loaded by the lip) that the mouth
//! pressure pushes toward the lay; when it closes it beats against the lay, with the progressive
//! stiffening of a reed rolling onto a curved facing. Air through the slit follows Bernoulli; the
//! reed's own motion pumps a little more. The bore answers through its input impedance — every
//! resonance of the fingering, not just the note's — as complex modes, solved together with the
//! flow each sample (the closed form of Guillemain et al.), at twice the host rate. What reaches
//! the microphone is the reed's outgoing wave through the bore's radiation transmission (bell and
//! open holes), a minimum-phase filter built per note.
//!
//! The player: tongue on the reed for the attack and off it to start the note, breath pressure
//! with its slow drift and turbulence, lip pressure (dynamics and timbre), jaw vibrato that moves
//! the lip (pitch and colour together, as on a real sax), growl from the throat, slurs where the
//! fingers move the keys and the next fingering's resonances take over within ~10 ms, and an ear:
//! a slow intonation correction (the embouchure) with a learned starting habit per note.
//!
//! Everything allocates in `new`; nothing allocates on the audio path.

#![allow(dead_code)]

/// Frequencies (Hz) at which the bore's radiation transmission magnitude is tabulated.
pub const SAX_T_GRID: usize = 72;
/// Alto correction curve (Hz, dB), from `D:/plajah-tmp/sax-ref/fit.py`: reference minus model.
/// The 500–1000 Hz cut is kept shallow: deeper, it weakens upper-register fundamentals (D5
/// read as an octave up in `sax_jazz_chairs_in_tune`).
const ALTO_FIT: [(f64, f64); 12] = [
    (150.0, 0.0), (250.0, 2.5), (350.0, 2.5), (500.0, 0.0), (700.0, -2.0), (1000.0, -1.0),
    (1400.0, 1.0), (2000.0, -1.0), (2800.0, 1.5), (4000.0, 6.0), (5600.0, 8.0), (12000.0, 0.0),
];

/// Piecewise-linear in log frequency; flat outside the table.
fn fit_db(t: &[(f64, f64)], f: f64) -> f64 {
    if f <= t[0].0 {
        return t[0].1;
    }
    for w in t.windows(2) {
        if f <= w[1].0 {
            let x = (f / w[0].0).ln() / (w[1].0 / w[0].0).ln();
            return w[0].1 + (w[1].1 - w[0].1) * x;
        }
    }
    t[t.len() - 1].1
}

/// Fast breath flutter on the blowing pressure. 1.6 smeared every harmonic with ±70 Hz sidebands:
/// a held B3 came out 15–20 dB fuzzier between harmonics than a real alto (2026-12-20).
const FLUTTER: f64 = 0.4;

pub fn t_grid_hz(i: usize) -> f64 {
    40.0 * (16000.0f64 / 40.0).powf(i as f64 / (SAX_T_GRID - 1) as f64)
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
    pub fn from_polar(r: f64, th: f64) -> Self {
        C64 { re: r * th.cos(), im: r * th.sin() }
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
        // sin(a+jb) = sin a cosh b + j cos a sinh b
        C64 { re: self.re.sin() * self.im.cosh(), im: self.re.cos() * self.im.sinh() }
    }
    pub fn cos(self) -> Self {
        C64 { re: self.re.cos() * self.im.cosh(), im: -self.re.sin() * self.im.sinh() }
    }
    pub fn tan(self) -> Self {
        self.sin() / self.cos()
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

/// One note of one saxophone, as built (see `sax_design.rs`).
pub struct SaxNote {
    pub midi: f32,
    /// The impedance peak nearest the note (Hz): where the bore wants to play it.
    pub peak_hz: f32,
    pub r0: f32,
    pub modes: &'static [[f32; 4]],
    pub t_db: [f32; SAX_T_GRID],
}

use crate::osc::Rng;
use crate::sax_tables::SAX_BANKS;

pub const SAX_NAMES: [&str; 4] = ["Alto", "Tenor", "Baritone", "Soprano"];
const MAXM: usize = 24;
const FIR_N: usize = 160;
const FFT_N: usize = 1024;
const HB_N: usize = 31; // halfband decimator taps

/// The player's controls for one note (from the host instrument's parameters).
#[derive(Clone, Copy, Debug)]
pub struct SaxControls {
    pub variant: usize,
    /// Dynamic 0 (pp) … 1 (ff): blowing pressure and lip.
    pub dynamic: f32,
    /// Reed strength 0 soft … 1 hard.
    pub reed: f32,
    /// Embouchure 0 loose / lots of mouthpiece … 1 firm / little mouthpiece.
    pub embouchure: f32,
    /// Mouthpiece brightness 0 dark large chamber … 1 bright high baffle.
    pub bright: f32,
    /// Breathiness 0 … 1.
    pub breath: f32,
    /// Growl 0 … 1.
    pub growl: f32,
    /// Breath onset 0 fast … 1 slow; release 0 short … 1 long.
    pub attack: f32,
    pub release: f32,
    pub vib_depth: f32,
    pub vib_rate_hz: f32,
    pub vib_delay_s: f32,
    /// A player is at the horn (the host drives each note's breath live, `LY_BREATH_EXPR`): the
    /// air in the tone follows the dynamic (subtone when soft, clean at mezzo-forte and above, a
    /// puff at the tongue), the growl is kept for the loudest notes, and the lip is set for the
    /// dynamic before the note starts. Off = the instrument as it was (every other host).
    pub player: bool,
}

impl Default for SaxControls {
    fn default() -> Self {
        SaxControls { variant: 0, dynamic: 0.6, reed: 0.5, embouchure: 0.5, bright: 0.5, breath: 0.3, growl: 0.0, attack: 0.2, release: 0.3, vib_depth: 0.3, vib_rate_hz: 5.2, vib_delay_s: 0.35, player: false }
    }
}

/// How much air a player lets into the tone at dynamic `d` (0 pp … 1 ff): 1 in a full subtone,
/// 0 from mezzo-forte up. Measured on real horns the breath sits 35–50 dB under the harmonics at
/// mf and only comes forward in soft ballad playing.
/// The dynamic a player starts a note at: soft notes get enough air to speak in their register,
/// loud ones are not hit so hard that they jump to the octave; the written dynamic follows within
/// a tenth of a second.
#[inline]
fn speak_d(variant: usize, note: usize, d: f64) -> f64 {
    #[cfg(test)]
    let s = SPEAK_TEST.with(|c| c.get()).unwrap_or_else(|| crate::sax_speak::speak(variant, note));
    #[cfg(not(test))]
    let s = crate::sax_speak::speak(variant, note);
    d.clamp(s - SPEAK_SPAN, s + SPEAK_SPAN)
}
/// Player mode: fingerings a jazz player uses where the plain one breaks when blown hard
/// (found with `sax_jazz_player_check`); every other note keeps the horn's habit.
fn player_alt(variant: usize, note: usize) -> i32 {
    #[cfg(test)]
    if let Some((v, n, a)) = ALT_TEST.with(|c| c.get()) {
        if v == variant && n == note {
            return a;
        }
    }
    match (variant, note) {
        // Alto D5: its own fingering jumps to the octave above mezzo-forte; C#5's, lipped up, holds.
        (0, 25) => -1,
        // Baritone G3 and soprano C#5 start an octave low on their plain fingerings; these speak
        // in their own register sooner.
        (2, 19) => -1,
        (3, 17) => 2,
        _ => crate::sax_habits::alt(variant, note),
    }
}
#[cfg(test)]
thread_local! {
    pub(crate) static ALT_TEST: std::cell::Cell<Option<(usize, usize, i32)>> = const { std::cell::Cell::new(None) };
}

/// Player mode: how much of the rig's growl is heard from mezzo-forte up, below the loudest notes.
const GROWL_HINT: f64 = 0.15;
/// Player mode: seconds over which the start-of-note lip (sax_lip_early.rs) lets go after its hold.
const EARLY_S: f64 = 0.012;
/// Player mode: how much sooner the ear trims a held note (after the attack).
const PLAYER_EAR: f64 = 3.0;
fn early_for(variant: usize, note: usize, d: f64, reed: f64) -> (f64, f64) {
    #[cfg(test)]
    if let Some(c) = EARLY_TEST.with(|c| c.get()) {
        return c;
    }
    crate::sax_lip_early::early(variant, note, d, reed)
}
#[cfg(test)]
thread_local! {
    /// Test hook (the early-lip learner): force the start-of-note lip, in cents.
    pub(crate) static EARLY_TEST: std::cell::Cell<Option<(f64, f64)>> = const { std::cell::Cell::new(None) };
}

/// How far either side of a note's speaking dynamic the attack may sit.
const SPEAK_SPAN: f64 = 0.08;
#[cfg(test)]
thread_local! {
    /// Test hook (the speak learner): force the starting dynamic.
    pub(crate) static SPEAK_TEST: std::cell::Cell<Option<f64>> = const { std::cell::Cell::new(None) };
}
/// Seconds the starting breath is held after the tongue leaves the reed, and its ease into the dynamic.
const SPEAK_HOLD: f64 = 0.045;
const SPEAK_EASE: f64 = 0.040;

#[inline]
fn subtone(d: f64) -> f64 {
    ((0.62 - d) / 0.5).clamp(0.0, 1.0).powf(1.5)
}

/// The reed plays flat when blown softly (through the jazz chairs, before any correction: about
/// −27 cents at piano, −17 at mezzo-forte, −8 at forte, more or less by note). A player knows the
/// horn and sets the lip for the note and the dynamic before it sounds; `lip_for` is that
/// correction as a ratio, from the learned table (`sax_lip.rs`).
#[inline]
fn lip_for(variant: usize, note: usize, d: f64) -> f64 {
    2f64.powf(crate::sax_lip::lip_cents(variant, note, d) / 1200.0)
}

/// Per-instrument reed constants.
struct Reed {
    f: f64,   // reed resonance with the lip on it (Hz)
    q: f64,
    zeta: f64, // embouchure parameter ζ at a medium embouchure
    q_pump: f64, // reed pumping, Zc·S_r·H0/p_M (s)
    gain: f64,
}
const REEDS: [Reed; 4] = [
    Reed { f: 2300.0, q: 2.6, zeta: 0.78, q_pump: 6.0e-5, gain: 1.0 },
    Reed { f: 1850.0, q: 2.6, zeta: 0.82, q_pump: 7.0e-5, gain: 1.0 },
    Reed { f: 1450.0, q: 2.4, zeta: 0.86, q_pump: 8.5e-5, gain: 1.0 },
    Reed { f: 2900.0, q: 2.8, zeta: 0.72, q_pump: 5.0e-5, gain: 1.0 },
];

#[derive(Clone, Copy)]
struct Bank {
    n: usize,
    sig: [f64; MAXM],
    om: [f64; MAXM],
    a: [C64; MAXM],
    e: [C64; MAXM],
    x: [C64; MAXM],
    w: [C64; MAXM],      // e·(x + h0) from v(), reused by step()
    e_base: [C64; MAXM], // exact exp(s·dt·scale0)
    scale0: f64,
    a_re_sum: f64,
    r0: f64,
    zeff: f64,
    scale: f64, // the frequency scale the E's were computed for
    note: usize,
}

impl Bank {
    fn empty() -> Self {
        Bank { n: 0, sig: [0.0; MAXM], om: [0.0; MAXM], a: [C64::ZERO; MAXM], e: [C64::ZERO; MAXM], x: [C64::ZERO; MAXM], w: [C64::ZERO; MAXM], e_base: [C64::ZERO; MAXM], scale0: 0.0, a_re_sum: 0.0, r0: 0.0, zeff: 0.0, scale: 0.0, note: 0 }
    }
    fn load(&mut self, note: &SaxNote, idx: usize) {
        self.n = note.modes.len().min(MAXM);
        for (i, m) in note.modes.iter().take(MAXM).enumerate() {
            self.sig[i] = m[0] as f64;
            self.om[i] = m[1] as f64;
            self.a[i] = C64::new(m[2] as f64, m[3] as f64);
            self.x[i] = C64::ZERO;
        }
        self.r0 = note.r0 as f64;
        self.a_re_sum = (0..self.n).map(|i| self.a[i].re).sum();
        self.scale = 0.0;
        self.scale0 = 0.0;
        self.note = idx;
    }
    /// Discretise at step dt with all resonances scaled by `scale` (embouchure / bend).
    fn set_scale(&mut self, scale: f64, dt: f64) {
        if (scale - self.scale).abs() < 1e-7 {
            return;
        }
        self.scale = scale;
        // Exact exponentials only when the scale has moved far; in between, the change is a small
        // factor exp(s·dt·δ) taken to third order (relative error < 1e-10 for |δ| < 0.004), so
        // vibrato and bends cost a few multiplies per mode instead of an exp, cos and sin.
        let d = scale - self.scale0;
        if self.scale0 == 0.0 || d.abs() > 0.004 {
            self.scale0 = scale;
            for i in 0..self.n {
                let s = C64::new(self.sig[i] * scale, self.om[i] * scale);
                self.e_base[i] = (s * dt).exp();
                self.e[i] = self.e_base[i];
            }
        } else {
            let k = dt * d;
            for i in 0..self.n {
                let x = C64::new(self.sig[i] * k, self.om[i] * k);
                let x2 = x * x;
                let f = C64::new(1.0 + x.re + 0.5 * x2.re, x.im + 0.5 * x2.im) + x2 * x * (1.0 / 6.0);
                self.e[i] = self.e_base[i] * f;
            }
        }
        // Residues scale with the frequency (Z keeps its shape when every resonance moves).
        self.zeff = (self.r0.max(0.0) + scale * dt * self.a_re_sum).max(0.02);
    }
    /// Past-only part of p: p = v + zeff·u.
    #[inline]
    fn v(&mut self, u_prev: f64, dt: f64) -> f64 {
        let mut v = 0.0;
        let h = 0.5 * dt * u_prev;
        for i in 0..self.n {
            let w = self.e[i] * (self.x[i] + C64::new(h, 0.0));
            self.w[i] = w;
            v += self.a[i].re * w.re - self.a[i].im * w.im;
        }
        2.0 * self.scale * v
    }
    #[inline]
    /// Advance the modes; needs the `w` that `v()` just computed for the same `u_prev`.
    fn step(&mut self, u: f64, dt: f64) {
        let h1 = 0.5 * dt * u;
        for i in 0..self.n {
            self.x[i] = C64::new(self.w[i].re + h1, self.w[i].im);
        }
    }
}

pub struct SaxCore {
    sr: f64,
    dt: f64, // core step (twice the host rate)
    ctl: SaxControls,
    banks: [Bank; 2],
    cur: usize,
    xfade: f64,  // 0..1 weight of banks[cur] during a fingering change
    xfade_inc: f64,
    // reed
    y: f64,
    y1: f64,
    rc: (f64, f64, f64), // a1, a2, b of the reed recursion
    zeta: f64,
    q_pump: f64,
    u_prev: f64,
    p_prev: f64,
    // breath
    gamma: f64,
    gamma_target: f64,
    gamma_k: f64,
    released: bool,
    rel_k: f64,
    tongue: u32, // core samples the tongue still holds the reed shut
    wander: [f64; 3],
    wander_t: [f64; 3],
    turb: [f64; 2],
    growl_ph: f64,
    growl_f: f64,
    // vibrato
    vib_ph: f64,
    /// This sample's intended pitch wander (ratio − 1): the ear leaves it alone.
    pw: f64,
    // fast turbulent flutter of the mouth pressure (cycle-to-cycle shimmer)
    flutter: f64,
    /// Player mode: the puff of air as the tongue leaves the reed (1 at the release, gone in ~60 ms).
    chiff: f64,
    /// Player mode: cents of extra lip while the note builds (sax_lip_early.rs), dying away.
    lip_early: f64,
    /// Seconds the start-of-note lip is still held.
    early_t: f64,
    /// Player mode: the lip's correction for the dynamic (ratio), following the breath.
    lip_comp: f64,
    /// The asked note's index in the horn's table (for the lip table).
    lip_note: usize,
    /// Player mode: the attack is blown at the pressure where the note speaks, then moves to the
    /// dynamic (1 while the note is being started, 0 once it is the written dynamic's).
    speak: f64,
    speak_hold: u32,
    /// Test hooks (the lip learner): freeze the ear; force the lip correction (ratio).
    pub(crate) ear_off: bool,
    pub(crate) lip_override: Option<f64>,
    // the lips' seal on the mouthpiece: once the breath has stopped after a release they let the
    // reed go and the bore rings down freely (otherwise reed and bore can buzz on at a whisper)
    seal: f64,
    t: u64,
    // tuning
    target_hz: f64,
    base_scale: f64, // the table's peak → the note
    ear: f64,        // the player's correction (ratio)
    zc_lp: f64,
    zc_last: f64,
    zc_since: f64,
    period_est: f64,
    bend: f64,
    bend_target: f64,
    // output
    hb: [f32; 2 * HB_N],
    hb_pos: usize,
    hb_phase: bool,
    hb_taps: [f32; HB_N],
    fir: [[f64; FIR_N]; 2],
    /// the same taps reversed, in f32, for the per-sample dot product (vectorizes)
    firr: [[f32; FIR_N]; 2],
    fir_cur: usize,
    fir_x: f64, // crossfade weight for the new FIR
    hist: [f32; 2 * FIR_N],
    hist_pos: usize,
    norm: f64,
    level: f64,
    fft_a: Vec<C64>,
    fft_b: Vec<C64>,
    rng: Rng,
    /// This note's learned habit: (pitch ratio, lip ζ scale, breath γ scale, reed resonance scale).
    habit: (f64, f64, f64, f64),
    pub(crate) habit_override: (f64, f64, f64, f64),
    /// Test hook: force the fingering offset (None = the learned table).
    pub(crate) alt_override: Option<i32>,
}

impl SaxCore {
    pub fn new(sr: f32) -> Self {
        let mut s = SaxCore {
            sr: sr as f64,
            dt: 0.5 / sr as f64,
            ctl: SaxControls::default(),
            banks: [Bank::empty(), Bank::empty()],
            cur: 0,
            xfade: 1.0,
            xfade_inc: 0.0,
            y: 0.0,
            y1: 0.0,
            rc: (0.0, 0.0, 0.0),
            zeta: 0.8,
            q_pump: 6e-5,
            u_prev: 0.0,
            p_prev: 0.0,
            gamma: 0.0,
            gamma_target: 0.0,
            gamma_k: 0.0,
            released: true,
            rel_k: 0.0,
            tongue: 0,
            wander: [0.0; 3],
            wander_t: [0.0; 3],
            turb: [0.0; 2],
            growl_ph: 0.0,
            growl_f: 120.0,
            vib_ph: 0.0,
            pw: 0.0,
            flutter: 0.0,
            chiff: 0.0,
            lip_early: 0.0,
            early_t: 0.0,
            lip_comp: 1.0,
            lip_note: 0,
            speak: 0.0,
            speak_hold: 0,
            ear_off: false,
            lip_override: None,
            seal: 1.0,
            t: 0,
            target_hz: 440.0,
            base_scale: 1.0,
            ear: 1.0,
            zc_lp: 0.0,
            zc_last: 0.0,
            zc_since: 0.0,
            period_est: 0.0,
            bend: 1.0,
            bend_target: 1.0,
            hb: [0.0; 2 * HB_N],
            hb_pos: 0,
            hb_phase: false,
            hb_taps: [0.0; HB_N],
            fir: [[0.0; FIR_N]; 2],
            firr: [[0.0; FIR_N]; 2],
            fir_cur: 0,
            fir_x: 1.0,
            hist: [0.0; 2 * FIR_N],
            hist_pos: 0,
            norm: 1.0,
            level: 0.0,
            fft_a: vec![C64::ZERO; FFT_N],
            fft_b: vec![C64::ZERO; FFT_N],
            rng: Rng(0x5A55_0001),
            habit: (1.0, 1.0, 1.0, 1.0),
            habit_override: (0.0, 0.0, 0.0, 0.0),
            alt_override: None,
        };
        s.set_sample_rate(sr);
        s
    }

    pub fn set_sample_rate(&mut self, sr: f32) {
        self.sr = sr as f64;
        self.dt = 0.5 / self.sr;
        // Halfband lowpass at a quarter of the core rate: windowed sinc.
        let m = (HB_N - 1) as f64 / 2.0;
        let mut taps = [0.0f64; HB_N];
        let mut sum = 0.0;
        for i in 0..HB_N {
            let x = i as f64 - m;
            let sinc = if x == 0.0 { 1.0 } else { (std::f64::consts::PI * x * 0.45).sin() / (std::f64::consts::PI * x * 0.45) };
            let w = 0.42 - 0.5 * (2.0 * std::f64::consts::PI * i as f64 / (HB_N - 1) as f64).cos() + 0.08 * (4.0 * std::f64::consts::PI * i as f64 / (HB_N - 1) as f64).cos();
            taps[i] = sinc * w;
            sum += taps[i];
        }
        for i in 0..HB_N {
            self.hb_taps[i] = (taps[i] / sum) as f32;
        }
    }

    pub fn is_quiet(&self) -> bool {
        self.released && self.gamma < 1e-3 && self.level < 2e-5
    }
    pub fn level(&self) -> f32 {
        self.level as f32
    }

    fn note_index(&self, variant: usize, midi: f64) -> (usize, f64) {
        let bank = SAX_BANKS[variant];
        let lo = bank[0].midi as f64;
        let n0 = ((midi - lo).round().max(0.0) as usize).min(bank.len() - 1);
        // A note that won't speak on its own fingering is played on its neighbour's, lipped.
        let alt = self.alt_override.unwrap_or_else(|| if self.ctl.player { player_alt(variant, n0) } else { crate::sax_habits::alt(variant, n0) });
        let n = (n0 as i32 + alt).clamp(0, bank.len() as i32 - 1) as usize;
        (n, midi - bank[n].midi as f64)
    }

    fn reed_setup(&mut self) {
        let c = self.ctl;
        let r = &REEDS[c.variant.min(3)];
        // Harder reed: higher resonance; firmer lip: more damping and a smaller opening.
        let f = r.f * (0.85 + 0.3 * c.reed as f64) * (0.92 + 0.16 * c.embouchure as f64) * self.habit.3;
        let q = r.q * (1.25 - 0.5 * c.embouchure as f64);
        let w = 2.0 * std::f64::consts::PI * f;
        let g = w / q;
        let rr = (-0.5 * g * self.dt).exp();
        let wd = (w * w - 0.25 * g * g).max(1.0).sqrt();
        let a1 = 2.0 * rr * (wd * self.dt).cos();
        let a2 = rr * rr;
        self.rc = (a1, a2, 1.0 - a1 + a2);
        self.zeta = r.zeta * (1.15 - 0.3 * c.embouchure as f64) * (1.0 - 0.15 * c.reed as f64) * self.habit.1;
        self.q_pump = r.q_pump;
    }

    /// Minimum-phase radiation filter for a note, from its tabulated magnitude (real cepstrum).
    fn build_fir(&mut self, variant: usize, n: usize, slot: usize) {
        let note = &SAX_BANKS[variant][n];
        let nyq = 0.5 * self.sr;
        let bright = self.ctl.bright as f64;
        for k in 0..FFT_N {
            let kk = if k <= FFT_N / 2 { k } else { FFT_N - k };
            let f = (kk as f64 * self.sr / FFT_N as f64).max(20.0);
            // log-interpolate the table
            let pos = ((f / 40.0).ln() / (16000.0f64 / 40.0).ln() * (SAX_T_GRID - 1) as f64).clamp(0.0, (SAX_T_GRID - 1) as f64);
            let i = (pos as usize).min(SAX_T_GRID - 2);
            let fr = pos - i as f64;
            let mut db = note.t_db[i] as f64 * (1.0 - fr) + note.t_db[i + 1] as f64 * fr;
            // Above the table's validity the bell beams the highs forward; the mic sits off-axis.
            if f > 9000.0 {
                db -= 6.0 * (f / 9000.0).log2();
            }
            // Just above the open-hole lattice's cutoff the holes radiate strongly: the bump real
            // saxes show (alto ≈1.25 kHz), and the off-axis dip where the bell beams away (≈5×).
            let fc = [1250.0, 900.0, 640.0, 1750.0][variant];
            db += 9.0 * (-((f / fc).ln() / 0.15).powi(2)).exp();
            db -= 8.0 * (-((f / (5.0 * fc)).ln() / 0.25).powi(2)).exp();
            // The mouthpiece's baffle: a bright piece lifts 2–5 kHz.
            db += 4.0 * (bright - 0.5) * (-((f / 3200.0).ln() / 0.6).powi(2)).exp();
            // Fitted to recordings: the difference between real alto takes (B3, E4, mf, close mic)
            // and this model, per harmonic, pooled and smoothed over frequency (2026-12-20).
            if variant == 0 {
                db += fit_db(&ALTO_FIT, f);
            }
            if f > nyq * 0.92 {
                db -= 40.0 * ((f - nyq * 0.92) / (nyq * 0.08)).min(1.0);
            }
            self.fft_a[k] = C64::new((db * std::f64::consts::LN_10 / 20.0).max(-30.0), 0.0);
        }
        // cepstrum
        fft(&mut self.fft_a, &mut self.fft_b, true);
        for k in 0..FFT_N {
            let w = if k == 0 || k == FFT_N / 2 { 1.0 } else if k < FFT_N / 2 { 2.0 } else { 0.0 };
            self.fft_a[k] = self.fft_a[k] * (w / FFT_N as f64);
        }
        fft(&mut self.fft_a, &mut self.fft_b, false);
        for k in 0..FFT_N {
            self.fft_a[k] = self.fft_a[k].exp();
        }
        fft(&mut self.fft_a, &mut self.fft_b, true);
        for i in 0..FIR_N {
            let fade = if i > FIR_N * 3 / 4 { 0.5 + 0.5 * (std::f64::consts::PI * (i - FIR_N * 3 / 4) as f64 / (FIR_N / 4) as f64).cos() } else { 1.0 };
            self.fir[slot][i] = self.fft_a[i].re / FFT_N as f64 * fade;
            self.firr[slot][FIR_N - 1 - i] = self.fir[slot][i] as f32;
        }
    }

    /// Per-instrument output normalisation: the mean transmission over 400 Hz–2 kHz of all notes.
    fn norm_for(variant: usize) -> f64 {
        let mut s = 0.0f64;
        let mut c = 0.0f64;
        for note in SAX_BANKS[variant].iter() {
            for i in 0..SAX_T_GRID {
                let f = t_grid_hz(i);
                if (400.0..2000.0).contains(&f) {
                    s += note.t_db[i] as f64;
                    c += 1.0;
                }
            }
        }
        10f64.powf(-(s / c.max(1.0)) / 20.0)
    }

    pub fn trigger(&mut self, midi: f32, ctl: SaxControls, legato: bool, rng_seed: u32) {
        let variant = ctl.variant.min(3);
        let changed_variant = variant != self.ctl.variant || self.banks[self.cur].n == 0;
        self.ctl = ctl;
        self.ctl.variant = variant;
        let (n, off) = self.note_index(variant, midi as f64);
        let note = &SAX_BANKS[variant][n];
        self.target_hz = 440.0 * 2f64.powf((midi as f64 - 69.0) / 12.0);
        // The table plays its note at its impedance peak; bend the bore by the semitone offset for
        // notes outside the range (the nearest fingering, lipped).
        let peak = if note.peak_hz > 0.0 { note.peak_hz as f64 } else { 440.0 * 2f64.powf((note.midi as f64 - 69.0) / 12.0) };
        let nominal = 440.0 * 2f64.powf((note.midi as f64 - 69.0) / 12.0);
        let n_note = ((midi as f64 - SAX_BANKS[variant][0].midi as f64).round().max(0.0) as usize).min(SAX_BANKS[variant].len() - 1);
        let hab = crate::sax_habits::habit(variant, n_note);
        self.habit = if self.habit_override.0 > 0.0 { self.habit_override } else { hab };
        let base = nominal / peak * 2f64.powf(off / 12.0) * self.habit.0;
        let can_slur = legato && !self.released && !changed_variant && self.gamma > 0.05;
        if self.rng.0 == 0x5A55_0001 {
            self.rng = Rng(rng_seed | 1);
        }
        self.norm = Self::norm_for(variant) * REEDS[variant].gain;
        if can_slur {
            // Fingers move: the new fingering's resonances take over within ~10 ms; the old bore's
            // standing wave dies away inside the crossfade.
            let next = 1 - self.cur;
            self.banks[next].load(note, n);
            self.banks[next].set_scale(base * self.ear * self.bend, self.dt);
            self.cur = next;
            self.xfade = 0.0;
            self.xfade_inc = 1.0 / (0.010 * 2.0 * self.sr);
            let slot = 1 - self.fir_cur;
            self.build_fir(variant, n, slot);
            self.fir_cur = slot;
            self.fir_x = 0.0;
        } else {
            self.banks[self.cur].load(note, n);
            self.banks[1 - self.cur].n = 0;
            self.xfade = 1.0;
            self.build_fir(variant, n, self.fir_cur);
            self.fir_x = 1.0;
            self.ear = 1.0;
            self.y = -1.0; // the tongue holds the reed shut
            self.y1 = -1.0;
            self.u_prev = 0.0;
            self.p_prev = 0.0;
            self.t = 0;
            self.vib_ph = 0.0;
            self.period_est = 0.0;
            // Tongue: 10–25 ms on the reed while the breath builds (shorter for a hard attack).
            let tongue_s = 0.024 - 0.014 * ctl.dynamic as f64;
            self.tongue = (tongue_s * 2.0 * self.sr) as u32;
            self.growl_f = 95.0 + 60.0 * self.rng.next_f32() as f64;
            self.chiff = if ctl.player { 1.0 } else { 0.0 };
            (self.lip_early, self.early_t) = if ctl.player { early_for(variant, n_note, ctl.dynamic as f64, ctl.reed as f64) } else { (0.0, 0.0) };
            self.speak = if ctl.player { 1.0 } else { 0.0 };
            self.speak_hold = (SPEAK_HOLD * 2.0 * self.sr) as u32;
            self.lip_comp = if ctl.player { self.lip_override.unwrap_or_else(|| lip_for(variant, n_note, speak_d(variant, n_note, ctl.dynamic as f64))) } else { 1.0 };
        }
        self.lip_note = n_note;
        self.base_scale = base;
        self.reed_setup();
        self.released = false;
        self.seal = 1.0;
        self.set_dynamic(ctl.dynamic);
        let onset = 0.004 + 0.12 * (ctl.attack as f64).powi(2);
        self.gamma_k = 1.0 - (-1.0 / (onset * 2.0 * self.sr)).exp();
        let rel = 0.02 + 0.35 * (ctl.release as f64).powi(2);
        self.rel_k = 1.0 - (-1.0 / (rel * 2.0 * self.sr)).exp();
    }

    /// Blowing pressure for a dynamic: γ from just above threshold (pp, the reed barely swings)
    /// to well into beating (ff, the reed slams shut every cycle).
    pub fn set_dynamic(&mut self, d: f32) {
        let d = d.clamp(0.0, 1.0) as f64;
        self.ctl.dynamic = d as f32;
        self.gamma_target = (0.36 + 0.5 * d.powf(1.2)) * self.habit.2;
    }

    pub fn release(&mut self) {
        self.released = true;
    }

    pub fn set_bend(&mut self, ratio: f32) {
        // The host sends bends a block at a time; the lip and fingers glide between them.
        self.bend_target = ratio.clamp(0.5, 2.0) as f64;
    }

    /// One host-rate sample.
    pub fn render(&mut self, mod_wheel: f32) -> f32 {
        if self.is_quiet() {
            return 0.0; // rung out: nothing left to compute until the next note
        }
        let a = self.core_sample(mod_wheel);
        self.store_hb(a); // the decimator's output is only needed every other core sample
        let b = self.core_sample(mod_wheel);
        let y = self.push_hb(b);
        // radiation filter (with a crossfade after a slur); history kept twice so the
        // convolution runs over one contiguous slice, newest last
        let p = self.hist_pos;
        self.hist[p] = y as f32;
        self.hist[p + FIR_N] = y as f32;
        let win = &self.hist[p + 1..p + 1 + FIR_N];
        let crossing = self.fir_x < 1.0;
        let o_new = dot(&self.firr[self.fir_cur], win) as f64;
        let o_old = if crossing { dot(&self.firr[1 - self.fir_cur], win) as f64 } else { 0.0 };
        self.hist_pos = if p + 1 == FIR_N { 0 } else { p + 1 };
        let out = if crossing {
            self.fir_x = (self.fir_x + 1.0 / (0.012 * self.sr)).min(1.0);
            o_new * self.fir_x + o_old * (1.0 - self.fir_x)
        } else {
            o_new
        } * self.norm
            * 0.06;
        let ao = out.abs();
        self.level = if ao > self.level { ao } else { self.level * 0.9995 };
        out as f32
    }

    #[inline]
    fn store_hb(&mut self, x: f64) {
        let p = self.hb_pos;
        self.hb[p] = x as f32;
        self.hb[p + HB_N] = x as f32;
        self.hb_pos = if p + 1 == HB_N { 0 } else { p + 1 };
    }
    #[inline]
    fn push_hb(&mut self, x: f64) -> f64 {
        self.store_hb(x);
        // oldest first, as the taps were laid out
        dot(&self.hb_taps, &self.hb[self.hb_pos..self.hb_pos + HB_N]) as f64
    }

    #[inline]
    fn core_sample(&mut self, mod_wheel: f32) -> f64 {
        let dt = self.dt;
        let fs = 1.0 / dt;
        self.t += 1;
        let c = self.ctl;
        // ── breath ──
        // Player mode, while the note is being started: the breath of the dynamic it speaks at.
        let mut d_now = c.dynamic as f64;
        let mut g_target = self.gamma_target;
        if self.speak > 0.0 {
            if self.tongue == 0 {
                if self.speak_hold > 0 {
                    self.speak_hold -= 1;
                } else {
                    self.speak -= self.speak * dt / SPEAK_EASE;
                    if self.speak < 1e-3 {
                        self.speak = 0.0;
                    }
                }
            }
            d_now += (speak_d(c.variant, self.lip_note, d_now) - d_now) * self.speak;
            g_target = (0.36 + 0.5 * d_now.powf(1.2)) * self.habit.2;
        }
        let target = if self.released { 0.0 } else { g_target };
        let k = if self.released { self.rel_k } else { self.gamma_k };
        self.gamma += (target - self.gamma) * k;
        // Slow drift of breath and lip: three random walks (≈0.3, 1.5, 6 Hz).
        if self.t % 2048 == 0 {
            for i in 0..3 {
                self.wander_t[i] = self.rng.bipolar() as f64;
            }
        }
        let rates = [2.0, 10.0, 40.0];
        for i in 0..3 {
            self.wander[i] += (self.wander_t[i] - self.wander[i]) * rates[i] * dt;
        }
        let drift = 0.025 * self.wander[0] + 0.030 * self.wander[1] + 0.020 * self.wander[2];
        // The pitch wanders a few cents with the air column and lip; too fast for the ear to chase.
        let pitch_wander = 0.0012 * self.wander[0] + 0.0024 * self.wander[1] + 0.0016 * self.wander[2];
        // ── vibrato: the jaw moves the lip ──
        let vib_on = (self.t as f64 * dt - c.vib_delay_s as f64).max(0.0);
        let bloom = (vib_on / 0.35).min(1.0);
        let depth = ((c.vib_depth as f64) + 0.7 * mod_wheel as f64).min(1.0) * bloom;
        self.vib_ph += 2.0 * std::f64::consts::PI * (c.vib_rate_hz as f64) * (1.0 + 0.04 * self.wander[1]) * dt;
        if self.vib_ph > 2.0 * std::f64::consts::PI {
            self.vib_ph -= 2.0 * std::f64::consts::PI;
        }
        let vib = self.vib_ph.sin() * depth;
        // ── growl: the throat hums into the horn ──
        let kf = (2.0 * std::f64::consts::PI * 70.0 * dt).min(0.5);
        self.flutter += (self.rng.bipolar() as f64 - self.flutter) * kf;
        // Player mode: how much air is in the tone right now (see `subtone`), and the growl kept
        // for the loudest notes (a throat hum on every note reads as rasp, not as a sax).
        let (air, growl) = if c.player {
            if self.tongue == 0 && self.chiff > 0.0 {
                self.chiff -= self.chiff * dt / 0.030;
                if self.chiff < 1e-3 {
                    self.chiff = 0.0;
                }
            }
            // a trace of the throat from mezzo-forte up (a horn pushed hard is not perfectly
            // clean), the full growl only on the loudest notes
            let g = ((d_now - 0.92) / 0.08).clamp(0.0, 1.0);
            let hint = ((d_now - 0.60) / 0.32).clamp(0.0, 1.0);
            (subtone(d_now), c.growl as f64 * (GROWL_HINT * hint * hint + (1.0 - GROWL_HINT) * g * g * (3.0 - 2.0 * g)))
        } else {
            (0.0, c.growl as f64)
        };
        let flutter_k = if c.player {
            let loud = ((d_now - 0.62) / 0.38).clamp(0.0, 1.0);
            (0.11 + 0.35 * air * (0.5 + c.breath as f64)) * (1.0 - 0.4 * loud)
        } else {
            FLUTTER
        };
        let mut pm = self.gamma * (1.0 + drift + flutter_k * self.flutter);
        if growl > 0.0 {
            self.growl_ph += self.growl_f * (1.0 + 0.03 * self.wander[2]) * dt;
            if self.growl_ph >= 1.0 {
                self.growl_ph -= 1.0;
            }
            let ph = self.growl_ph;
            let glottal = if ph < 0.6 { (std::f64::consts::PI * ph / 0.6).sin().powi(2) } else { 0.0 };
            pm *= 1.0 + 0.55 * growl * (glottal - 0.35);
        }
        // ── embouchure / pitch: scale the bore's resonances ──
        self.bend += (self.bend_target - self.bend) * (dt / 0.004).min(1.0);
        self.pw = pitch_wander;
        if c.player {
            // the lip follows the breath (a swell would otherwise pull the pitch up with it)
            let want = self.lip_override.unwrap_or_else(|| lip_for(c.variant, self.lip_note, d_now));
            self.lip_comp += (want - self.lip_comp) * (dt / 0.03).min(1.0);
            if self.lip_early != 0.0 {
                if self.early_t > 0.0 {
                    self.early_t -= dt;
                } else {
                    self.lip_early -= self.lip_early * dt / EARLY_S;
                    if self.lip_early.abs() < 0.05 {
                        self.lip_early = 0.0;
                    }
                }
            }
        }
        let early = if self.lip_early != 0.0 {
            let e = self.lip_early * (std::f64::consts::LN_2 / 1200.0);
            1.0 + e + 0.5 * e * e
        } else {
            1.0
        };
        let scale = self.base_scale * self.ear * self.lip_comp * early * self.bend * (1.0 + 0.012 * vib + pitch_wander);
        if self.t % 8 == 0 {
            for b in self.banks.iter_mut() {
                if b.n > 0 {
                    b.set_scale(scale, dt);
                }
            }
        }
        // ── reed ──
        let dp_prev = pm - self.p_prev;
        let h_prev = 1.0 + self.y;
        // Curved lay: the reed rolls onto the facing, stiffening as it closes.
        let hc = 0.25;
        let contact = if h_prev < hc { 6.0 * (hc - h_prev).powi(2) / hc } else { 0.0 };
        let lip = 1.0 + 0.10 * vib; // jaw vibrato moves the reed's rest opening
        let force = -dp_prev + contact - (1.0 - lip);
        let (a1, a2, b) = self.rc;
        let mut y_new = a1 * self.y - a2 * self.y1 + b * force;
        if self.tongue > 0 {
            self.tongue -= 1;
            y_new = -1.0;
        }
        if 1.0 + y_new < 0.0 {
            y_new = -1.0; // beating: the reed lies on the lay
        }
        let dh = (y_new - self.y) * fs;
        self.y1 = self.y;
        self.y = y_new;
        let h = (1.0 + self.y).max(0.0);
        // ── flow, solved with the bore ──
        if self.released && self.gamma < 0.02 {
            self.seal *= 1.0 - dt / 0.02;
        }
        let u_r = -self.q_pump * dh * self.seal;
        let w = self.xfade;
        let (bc, bo) = (self.cur, 1 - self.cur);
        let mut v = self.banks[bc].v(self.u_prev, dt) * w;
        let mut z = self.banks[bc].zeff * w;
        if w < 1.0 && self.banks[bo].n > 0 {
            v += self.banks[bo].v(self.u_prev, dt) * (1.0 - w);
            z += self.banks[bo].zeff * (1.0 - w);
        }
        // Turbulence in the slit: breath noise riding on the flow.
        let n = self.rng.bipolar() as f64;
        self.turb[0] += 0.35 * (n - self.turb[0]);
        self.turb[1] += 0.08 * (self.turb[0] - self.turb[1]);
        let turb_k = if c.player {
            let b = c.breath as f64;
            let loud = ((d_now - 0.62) / 0.38).clamp(0.0, 1.0);
            (0.045 * (0.6 + 1.2 * b) + air * (0.10 + 0.5 * b)) * (1.0 - 0.4 * loud) + self.chiff * (0.25 + 0.5 * b)
        } else {
            0.045 + 0.36 * c.breath as f64
        };
        let turb = (self.turb[0] - self.turb[1]) * turb_k;
        let zeta = self.zeta * (1.0 + 0.4 * drift) * (1.0 - 0.25 * c.breath as f64 * (1.0 - c.dynamic as f64));
        let kk = zeta * h * (1.0 + turb) * self.seal;
        let d = pm - v - z * u_r;
        let k2 = kk * kk;
        let ub = if kk <= 0.0 {
            0.0
        } else if d >= 0.0 {
            0.5 * (-k2 * z + (k2 * k2 * z * z + 4.0 * k2 * d).sqrt())
        } else {
            -0.5 * (-k2 * z + (k2 * k2 * z * z - 4.0 * k2 * d).sqrt())
        };
        let u = ub + u_r;
        let p = v + z * u;
        self.banks[bc].step(u, dt);
        if w < 1.0 && self.banks[bo].n > 0 {
            self.banks[bo].step(u, dt);
        }
        if w < 1.0 {
            self.xfade = (w + self.xfade_inc).min(1.0);
            if self.xfade >= 1.0 {
                self.banks[bo].n = 0;
            }
        }
        self.u_prev = u;
        self.p_prev = p;
        self.ear_listen(p, vib);
        0.5 * (p + u)
    }

    /// The player's ear: measure the period from zero crossings of the low-passed bore pressure
    /// and nudge the embouchure toward the note (slowly — a player, not an autotuner).
    #[inline]
    fn ear_listen(&mut self, p: f64, vib: f64) {
        let fc = (self.target_hz * self.bend * 1.6).min(4000.0);
        let k = (2.0 * std::f64::consts::PI * fc * self.dt).min(0.9);
        self.zc_lp += k * (p - self.zc_lp);
        self.zc_since += 1.0;
        if self.zc_last <= 0.0 && self.zc_lp > 0.0 && self.zc_since > 4.0 {
            let frac = self.zc_last / (self.zc_last - self.zc_lp);
            let period = self.zc_since - 1.0 + frac;
            self.zc_since = 1.0 - frac;
            let expect = 1.0 / (self.target_hz * self.bend * self.dt);
            if (period / expect - 1.0).abs() < 0.25 {
                self.period_est = if self.period_est == 0.0 { period } else { self.period_est + 0.2 * (period - self.period_est) };
                // Player mode: the lip already sets the note where it belongs (sax_lip.rs), so
                // the ear leaves the attack alone (it used to chase it, and pulled the start of
                // low notes up to 50 cents flat) and only trims the held note.
                let wait = if self.ctl.player { 0.18 } else { 0.06 };
                if self.t as f64 * self.dt > wait && self.gamma > 0.2 && !self.ear_off {
                    // the player's own wander raises the pitch (shorter period); don't correct it away
                    let err = (self.period_est / expect).ln() - 0.012 * vib + self.pw;
                    // correct ~70 % of the error over ~0.3 s; leave the rest (players do)
                    let gain = if self.ctl.player { PLAYER_EAR } else { 1.0 } * 0.7 * self.period_est * self.dt / 0.3;
                    self.ear = (self.ear * (gain * err).exp()).clamp(0.97, 1.03);
                }
            }
        }
        self.zc_last = self.zc_lp;
    }
}

/// Dot product with eight running sums, so the compiler can use SIMD (a single running sum
/// has to be added strictly in order and can't be vectorized).
#[inline]
fn dot(a: &[f32], b: &[f32]) -> f32 {
    let n = a.len().min(b.len());
    let (a, b) = (&a[..n], &b[..n]);
    let mut acc = [0.0f32; 8];
    let mut ca = a.chunks_exact(8);
    let mut cb = b.chunks_exact(8);
    for (x, y) in (&mut ca).zip(&mut cb) {
        for k in 0..8 {
            acc[k] += x[k] * y[k];
        }
    }
    let mut s = 0.0;
    for (x, y) in ca.remainder().iter().zip(cb.remainder()) {
        s += x * y;
    }
    s + (acc[0] + acc[4]) + (acc[1] + acc[5]) + (acc[2] + acc[6]) + (acc[3] + acc[7])
}

/// In-place radix-2 FFT (forward when `fwd`), `tmp` scratch of the same length.
fn fft(a: &mut [C64], _tmp: &mut [C64], fwd: bool) {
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
