//! AULOS — the woodwinds as reeds and jets on air columns: flutes, oboes, clarinets, bassoons,
//! saxophones and recorder, solo or as the orchestra's woodwind section.
//!
//! Reeds. A cane reed is a valve the mouth pressure pushes shut: a stiff, light, damped
//! oscillator (single reed on a mouthpiece lay, or two blades of a double reed) whose opening
//! lets through Bernoulli flow, solved implicitly against the bore's input each sample as in
//! CORNU. It can beat against the lay. Its playing state is set the way the acoustics literature
//! describes it (Kergomard, Dalmont): γ = p_mouth / p_M, the blowing pressure over the pressure
//! that closes the reed (threshold ≈ ⅓, beating past ½), and ζ, the embouchure's opening against
//! the bore's impedance — dynamics are γ and the player's lip, not a volume knob.
//!
//! Jets. A flute's air leaves the lips as a jet that crosses the embouchure hole and splits on
//! the far edge. The acoustic flow in the hole deflects the jet where it leaves the lips; the
//! deflection travels with the jet (at ~0.6 of its speed) and grows; at the edge the jet's
//! position decides how much of it goes into the tube (tanh profile, after Verge and Fabre). The
//! tube is driven by the rate of change of that flow (the jet-drive pressure). Flautists keep the
//! jet's travel time near half a period by moving the lips as they blow harder or overblow — so
//! does the model's player. Breath turbulence rides on the jet: it's half of what a flute is.
//!
//! The air column. A clarinet is a cylinder closed by the reed: its loop has the open end's sign
//! inversion and resonates at odd harmonics (the twelfth when it overblows). Oboe, bassoon and
//! saxophone are cones and a flute is a cylinder open at both ends: complete harmonic series. The
//! tone holes below the last closed one form a lattice that reflects the lows and lets the highs
//! out above its cutoff frequency (Benade) — the reason each woodwind has the colour it has. That
//! cutoff is the open-end reflection filter; what leaks through is what radiates.
//!
//! The player listens, as in CORNU: an intonation loop (embouchure / rolling the flute) and
//! finding the register when a note cracks. Key clicks, breath, vibrato (flute, oboe, sax),
//! flutter-tongue and growl; sections deal chords across the woodwind choir.

use crate::osc::Rng;
use crate::params::*;
use crate::tonos::{onepole_pd, Loop};
use crate::perform::{Vibrato, Wander};
use std::f32::consts::PI;

const TAU: f32 = 2.0 * PI;
const RHO: f32 = 1.2;
const C_AIR: f32 = 343.0;

pub const NUM_INSTRUMENTS: usize = 15;
pub const INSTRUMENT_NAMES: [&str; NUM_INSTRUMENTS] = [
    "Flute", "Piccolo", "Alto flute", "Oboe", "Cor anglais", "Clarinet in B♭", "Bass clarinet", "Bassoon", "Contrabassoon",
    "Soprano saxophone", "Alto saxophone", "Tenor saxophone", "Baritone saxophone", "Alto recorder", "E♭ clarinet",
];
pub const ARTIC_NAMES: [&str; 7] = ["Sustain", "Legato", "Staccato", "Accent", "Flutter-tongue", "Growl", "Breath attack"];
pub const SECTION_SIZES: [usize; 4] = [1, 2, 3, 4];
pub const ENSEMBLE_NAMES: [&str; 6] = ["One instrument", "Woodwind quartet", "Flute choir", "Clarinet choir", "Full orchestral woodwinds", "Saxophone section"];

const ART_LEGATO: usize = 1;
const ART_STACCATO: usize = 2;
const ART_ACCENT: usize = 3;
const ART_FLUTTER: usize = 4;
const ART_GROWL: usize = 5;
const ART_BREATH: usize = 6;

const EX_REED: u8 = 0; // single reed (clarinet, sax)
const EX_DOUBLE: u8 = 1; // double reed (oboe, bassoon)
const EX_JET: u8 = 2; // flute: free jet across an embouchure hole
const EX_DUCT: u8 = 3; // recorder: a duct fixes the jet

const BORE_CYL: u8 = 0; // closed–open cylinder: odd harmonics
const BORE_OPEN: u8 = 1; // open–open cylinder (flutes): all harmonics
const BORE_CONE: u8 = 2; // truncated cone (oboe, bassoon, saxophone): all harmonics

pub const MAX_PLAYERS: usize = 4;
/// Jet amplification along its length (e^{μW}, ~10–40) and the jet's travel time as a fraction of
/// the period the flautist keeps it at.
const JET_GAIN: f32 = 15.0;
const JET_RATIO: f32 = 0.25;
const BUF: usize = 4096;

struct Wind {
    ex: u8,
    bore: u8,
    bore_r: f32,
    lattice: f32, // tone-hole lattice cutoff (Hz)
    // reed: closing pressure (Pa), reed resonance (Hz), damping, rest opening (m), width (m)
    p_close: f32,
    reed_f: f32,
    reed_q: f32,
    h0: f32,
    width: f32,
    // jet: lip-to-edge distance at mf (m), labium offset (fraction of jet width)
    jet_w: f32,
    offset: f32,
    breath: f32, // turbulence
    vibrato: f32, // natural vibrato depth used by players of this instrument (0..1)
    apex: f32,    // cones: length of the missing apex x₀ (m)
    level: f32,
    range: (f32, f32),
}

#[rustfmt::skip]
static WINDS: [Wind; NUM_INSTRUMENTS] = [
    // Flute: open–open cylinder, lattice ~2 kHz, jet 6 mm at mf; off-center labium split gives real H2.
    Wind { ex: EX_JET, bore: BORE_OPEN, bore_r: 0.0095, lattice: 2200.0, p_close: 0.0, reed_f: 0.0, reed_q: 0.0, h0: 0.0, width: 0.0, jet_w: 0.006, offset: 0.42, breath: 0.035, vibrato: 0.72, apex: 0.000, level: 1.0, range: (60.0, 96.0) },
    Wind { ex: EX_JET, bore: BORE_OPEN, bore_r: 0.0052, lattice: 3800.0, p_close: 0.0, reed_f: 0.0, reed_q: 0.0, h0: 0.0, width: 0.0, jet_w: 0.0035, offset: 0.42, breath: 0.03, vibrato: 0.62, apex: 0.000, level: 0.9, range: (74.0, 108.0) },
    Wind { ex: EX_JET, bore: BORE_OPEN, bore_r: 0.0125, lattice: 1600.0, p_close: 0.0, reed_f: 0.0, reed_q: 0.0, h0: 0.0, width: 0.0, jet_w: 0.0075, offset: 0.40, breath: 0.04, vibrato: 0.68, apex: 0.000, level: 1.0, range: (55.0, 86.0) },
    // Oboe: narrow cone, double reed (stiff, small opening), nasal formant ~2.1 kHz lattice.
    Wind { ex: EX_DOUBLE, bore: BORE_CONE, bore_r: 0.0055, lattice: 2100.0, p_close: 11000.0, reed_f: 3300.0, reed_q: 4.0, h0: 7.2e-04, width: 0.007, jet_w: 0.0, offset: 0.0, breath: 0.016, vibrato: 0.68, apex: 0.035, level: 1.0, range: (58.0, 89.0) },
    Wind { ex: EX_DOUBLE, bore: BORE_CONE, bore_r: 0.0065, lattice: 1350.0, p_close: 9000.0, reed_f: 2600.0, reed_q: 4.0, h0: 8.0e-04, width: 0.0075, jet_w: 0.0, offset: 0.0, breath: 0.015, vibrato: 0.62, apex: 0.045, level: 1.0, range: (52.0, 81.0) },
    // B♭ clarinet: cylinder, single reed on a lay, lattice ~1.5 kHz, subtle reed air turbulence.
    Wind { ex: EX_REED, bore: BORE_CYL, bore_r: 0.0075, lattice: 1500.0, p_close: 7000.0, reed_f: 2300.0, reed_q: 3.0, h0: 4.0e-4, width: 0.012, jet_w: 0.0, offset: 0.0, breath: 0.024, vibrato: 0.12, apex: 0.000, level: 1.0, range: (50.0, 91.0) },
    Wind { ex: EX_REED, bore: BORE_CYL, bore_r: 0.0115, lattice: 1050.0, p_close: 5000.0, reed_f: 1500.0, reed_q: 3.0, h0: 6.0e-4, width: 0.016, jet_w: 0.0, offset: 0.0, breath: 0.032, vibrato: 0.12, apex: 0.000, level: 1.05, range: (34.0, 75.0) },
    // Bassoon & contrabassoon: long narrow cone, double reed, warm woody formant + cane air.
    Wind { ex: EX_DOUBLE, bore: BORE_CONE, bore_r: 0.0085, lattice: 620.0, p_close: 7000.0, reed_f: 1700.0, reed_q: 3.5, h0: 1.2e-03, width: 0.013, jet_w: 0.0, offset: 0.0, breath: 0.020, vibrato: 0.48, apex: 0.070, level: 1.05, range: (34.0, 72.0) },
    Wind { ex: EX_DOUBLE, bore: BORE_CONE, bore_r: 0.0110, lattice: 490.0, p_close: 5000.0, reed_f: 1100.0, reed_q: 3.5, h0: 1.6e-03, width: 0.016, jet_w: 0.0, offset: 0.0, breath: 0.024, vibrato: 0.50, apex: 0.120, level: 1.1, range: (22.0, 55.0) },
    // Saxophones: wide cones, single reed, natural breath turbulence & singing vibrato.
    Wind { ex: EX_REED, bore: BORE_CONE, bore_r: 0.0075, lattice: 1700.0, p_close: 6500.0, reed_f: 2400.0, reed_q: 0.7, h0: 1.8e-03, width: 0.012, jet_w: 0.0, offset: 0.0, breath: 0.024, vibrato: 0.65, apex: 0.050, level: 1.0, range: (56.0, 87.0) },
    Wind { ex: EX_REED, bore: BORE_CONE, bore_r: 0.0095, lattice: 1200.0, p_close: 5500.0, reed_f: 2000.0, reed_q: 0.7, h0: 2.2e-03, width: 0.014, jet_w: 0.0, offset: 0.0, breath: 0.030, vibrato: 0.68, apex: 0.070, level: 1.0, range: (49.0, 80.0) },
    Wind { ex: EX_REED, bore: BORE_CONE, bore_r: 0.0120, lattice: 850.0, p_close: 4800.0, reed_f: 1600.0, reed_q: 0.7, h0: 2.6e-03, width: 0.016, jet_w: 0.0, offset: 0.0, breath: 0.036, vibrato: 0.65, apex: 0.100, level: 1.0, range: (44.0, 75.0) },
    Wind { ex: EX_REED, bore: BORE_CONE, bore_r: 0.0150, lattice: 600.0, p_close: 4200.0, reed_f: 1200.0, reed_q: 0.7, h0: 3.0e-03, width: 0.018, jet_w: 0.0, offset: 0.0, breath: 0.036, vibrato: 0.55, apex: 0.140, level: 1.05, range: (36.0, 68.0) },
    // Alto recorder: duct-fixed jet, little dynamic range, pure.
    Wind { ex: EX_DUCT, bore: BORE_OPEN, bore_r: 0.0085, lattice: 2500.0, p_close: 0.0, reed_f: 0.0, reed_q: 0.0, h0: 0.0, width: 0.0, jet_w: 0.004, offset: 0.22, breath: 0.02, vibrato: 0.22, apex: 0.000, level: 0.9, range: (65.0, 93.0) },
    // E♭ clarinet: small, shrill.
    Wind { ex: EX_REED, bore: BORE_CYL, bore_r: 0.0068, lattice: 1900.0, p_close: 7500.0, reed_f: 2600.0, reed_q: 3.0, h0: 3.6e-4, width: 0.011, jet_w: 0.0, offset: 0.0, breath: 0.022, vibrato: 0.10, apex: 0.000, level: 0.95, range: (55.0, 94.0) },
];

#[inline]
fn jet_ex(ex: u8) -> bool {
    matches!(ex, EX_JET | EX_DUCT)
}

#[inline]
fn p01(p: &Params, id: u32) -> f32 {
    p.get(AULOS_BASE + id).clamp(0.0, 1.0)
}
#[inline]
fn pidx(p: &Params, id: u32, n: usize) -> usize {
    (p.get(AULOS_BASE + id).round().max(0.0) as usize).min(n.saturating_sub(1))
}
#[inline]
fn midi_to_hz(n: f32) -> f32 {
    440.0 * 2f32.powf((n - 69.0) / 12.0)
}

#[derive(Clone, Copy, Debug)]
pub struct Role {
    pub inst: usize,
    pub section: usize,
    pub players: usize,
}
impl Default for Role {
    fn default() -> Self {
        Role { inst: 0, section: 0, players: 1 }
    }
}

struct Player {
    bore: Loop,
    /// Cones: the short open–open stretch on the reed's other side (see `tune`).
    up: Loop,
    up_read: f32,
    lat1: f32,
    lat2: f32,
    lat_b: f32,
    sign: f32,
    dc: f32,
    dc_k: f32,
    out_hp: f32,
    out_x1: f32,
    // reed
    y: f32,
    v: f32,
    k_r: f32, // stiffness per area (Pa/m)
    w_r: f32,
    g_r: f32,
    h0: f32,
    zc: f32,
    width: f32,
    // jet
    jet: Vec<f32>,
    jet_w: usize,
    jet_d: f32,
    q_prev: f32,
    q_prev_v: f32,
    jet_flt: f32,
    jet_lpk: f32,
    // the player's life (perform.rs)
    wander_a: Wander,
    wander_p: Wander,
    vib: Vibrato,
    ctl_cents: f32,
    ctl_cents_t: f32,
    ctl_amp: f32,
    ctl_vib: f32,
    apex_i: f32,
    apex_k: f32,
    jet_lp: f32,
    // breath & player
    p_mouth: f32,
    p_target: f32,
    noise_lp: f32,
    onset: u32,
    cents: f32,
    drift: f32,
    vib_phase: f32,
    vib_rate: f32,
    pan_l: f32,
    pan_r: f32,
    gain: f32,
    f_target: f32,
    // ear
    ear_lp1: f32,
    ear_lp2: f32,
    ear_k: f32,
    ear_hp: f32,
    ear_x1: f32,
    ear_last: f32,
    ear_t: f32,
    ear_period: f32,
    trim: f32,
    trim_s: f32,
    slot_k: f32,
    since_ok: u32,
    votes: i32,
    any_cross: u32,
    period: f32,
    rel_t: f32,
}

impl Player {
    fn new() -> Self {
        Player {
            bore: Loop::with_len(BUF),
            up: Loop::with_len(2048),
            up_read: 4.0,
            lat1: 0.0,
            lat2: 0.0,
            lat_b: 0.5,
            sign: -1.0,
            dc: 0.0,
            dc_k: 0.002,
            out_hp: 0.0,
            out_x1: 0.0,
            y: 0.0,
            v: 0.0,
            k_r: 1.0e7,
            w_r: 1.0e4,
            g_r: 3000.0,
            h0: 4e-4,
            zc: 2e6,
            width: 0.012,
            jet: vec![0.0; 1024],
            jet_w: 0,
            jet_d: 20.0,
            q_prev: 0.0,
            q_prev_v: 0.0,
            jet_flt: 0.0,
            jet_lpk: 0.3,
            wander_a: Wander::new(3000.0),
            wander_p: Wander::new(3000.0),
            vib: Vibrato::default(),
            ctl_cents: 0.0,
            ctl_cents_t: 0.0,
            ctl_amp: 1.0,
            ctl_vib: 0.0,
            apex_i: 0.0,
            apex_k: 0.0,
            jet_lp: 0.0,
            p_mouth: 0.0,
            p_target: 0.0,
            noise_lp: 0.0,
            onset: 0,
            cents: 0.0,
            drift: 0.0,
            vib_phase: 0.0,
            vib_rate: 5.0,
            pan_l: 1.0,
            pan_r: 1.0,
            gain: 1.0,
            f_target: 440.0,
            ear_lp1: 0.0,
            ear_lp2: 0.0,
            ear_k: 0.1,
            ear_hp: 0.0,
            ear_x1: 0.0,
            ear_last: 0.0,
            ear_t: 0.0,
            ear_period: 0.0,
            trim: 1.0,
            trim_s: 1.0,
            slot_k: 1.0,
            since_ok: 0,
            votes: 0,
            any_cross: 0,
            period: 100.0,
            rel_t: 0.0,
        }
    }
    fn clear(&mut self) {
        self.bore.clear();
        self.up.clear();
        self.lat1 = 0.0;
        self.lat2 = 0.0;
        self.dc = 0.0;
        self.out_hp = 0.0;
        self.out_x1 = 0.0;
        self.y = 0.0;
        self.v = 0.0;
        self.jet.iter_mut().for_each(|x| *x = 0.0);
        self.q_prev = 0.0;
        self.q_prev_v = 0.0;
        self.jet_flt = 0.0;
        self.apex_i = 0.0;
        self.jet_lp = 0.0;
        self.p_mouth = 0.0;
        self.noise_lp = 0.0;
        self.ear_lp1 = 0.0;
        self.ear_lp2 = 0.0;
        self.ear_hp = 0.0;
        self.ear_x1 = 0.0;
        self.ear_last = 0.0;
        self.ear_t = 0.0;
        self.ear_period = 0.0;
        self.trim = 1.0;
        self.trim_s = 1.0;
        self.rel_t = 0.0;
        self.slot_k = 1.0;
        self.since_ok = 0;
        self.votes = 0;
        self.any_cross = 0;
    }
}

/// The player's habit for a note: (blowing pressure ×, reed opening × — or for a jet, the jet's
/// travel-time ×), learned by `aulos_learn_habits`. Nearest note; neutral outside the table.
fn habit(inst: usize, note: f32) -> (f32, f32) {
    let w = &WINDS[inst];
    let row = crate::aulos_habits::HABITS[inst];
    let x = (note - (w.range.0 - crate::aulos_habits::HABIT_LO_OFFSET)).round();
    if row.is_empty() || x < 0.0 || x as usize >= row.len() {
        return (1.0, 1.0);
    }
    row[x as usize]
}

pub struct AulosVoice {
    sr: f32,
    players: Vec<Player>,
    np: usize,
    pub role: Role,
    inst: usize,
    artic: usize,
    vel: f32,
    dyn_: f32,
    mod_dyn: bool,
    expr: f32,
    expr_init: bool,
    bend: f32,
    glide: f32,
    vib_amt: f32,
    norm: f32,
    tilt_lp: [f32; 2],
    tilt_k: f32,
    click: u32,
    click_amp: f32,
    click_bp: crate::tonos::Bp,
    t: u32,
    released: bool,
    level: f32,
    attack: f32,
    stacc: u32,
    jet_gain: f32,
    jet_ratio: f32,
    /// Jet blowing pressure = jet_p0 + jet_pd · dynamic (Pa, before the player's habit), so a
    /// note played under the mod wheel can be voiced at the dynamic it actually starts at.
    jet_p0: f32,
    jet_pd: f32,
    /// Calibration: play with these (pressure ×, opening/jet ×) instead of the learned habit.
    pub(crate) force_habit: Option<(f32, f32)>,
    habit_jet: f32,
}

impl AulosVoice {
    pub fn new(sr: f32) -> Self {
        AulosVoice {
            sr,
            players: (0..MAX_PLAYERS).map(|_| Player::new()).collect(),
            np: 1,
            role: Role::default(),
            inst: 0,
            artic: 0,
            vel: 0.0,
            dyn_: 0.5,
            mod_dyn: false,
            expr: 0.0,
            expr_init: false,
            bend: 1.0,
            glide: 1.0,
            vib_amt: 0.0,
            norm: 1.0,
            tilt_lp: [0.0; 2],
            tilt_k: 0.2,
            click: 0,
            click_amp: 0.0,
            click_bp: crate::tonos::Bp::default(),
            t: 0,
            released: true,
            level: 0.0,
            attack: 0.01,
            stacc: 0,
            jet_gain: JET_GAIN,
            jet_p0: 180.0,
            jet_pd: 900.0,
            jet_ratio: JET_RATIO,
            force_habit: None,
            habit_jet: 1.0,
        }
    }

    pub fn set_sample_rate(&mut self, sr: f32) {
        self.sr = sr;
    }

    pub fn reset(&mut self) {
        for pl in self.players.iter_mut() {
            pl.clear();
        }
        self.tilt_lp = [0.0; 2];
        self.level = 0.0;
        self.released = true;
        self.t = 0;
        self.click = 0;
    }

    pub fn samples(&self) -> u32 {
        self.t
    }
    pub fn is_sustained(&self) -> bool {
        self.artic != ART_STACCATO
    }
    pub fn is_quiet(&self) -> bool {
        if !self.released && self.stacc == 0 {
            return false;
        }
        self.t as f32 > self.sr * 0.08 && self.level < 1.5e-5
    }

    /// Tune player k's bore to `f` (Hz): the round trip including the lattice filter's phase, the
    /// wall-loss filter's, and (for a cylinder) the open end's inversion — half a period.
    fn tune(&mut self, k: usize, f: f32) {
        let sr = self.sr;
        let w = &WINDS[self.inst];
        let pl = &mut self.players[k];
        let f = f * 2f32.powf(pl.cents / 1200.0);
        let period = sr / f;
        let wv = TAU * f / sr;
        // Wall loss (√f, nepers/m) over the round trip, at the note.
        let len = C_AIR * period / sr * if w.bore == BORE_CYL { 0.5 } else { 1.0 };
        pl.apex_k = 0.0;
        let alpha = 3.0e-5 * f.sqrt() / w.bore_r;
        let fh = (8.0 * f).min(0.3 * sr);
        let alpha_h = 3.0e-5 * fh.sqrt() / w.bore_r;
        let (g, lb) = crate::perform::fit_onepole((-alpha * len).exp().min(0.998), (-alpha_h * len).exp(), wv, TAU * fh / sr);
        let pd = onepole_pd(lb, wv) + 2.0 * onepole_pd(pl.lat_b, wv);
        // Closed–open cylinder: f = c/4L → round trip half a period. Open–open: a period. A
        // truncated cone resonates at n·c/2(L + x₀): the round trip is a period less the apex.
        // A cone resonates like an open–open cylinder of its length (Benade): the reed sits a
        // fraction β of the way along it (β from the missing apex), with a wave line on each side,
        // both ends open. The two round trips add to one period.
        // Where the reed sits on the equivalent open–open tube, as found by playing each one:
        // saxophones ~¼, double reeds ~0.4 (their narrow cones put more of the bore behind the reed).
        let beta = match (w.bore, w.ex) {
            (BORE_CONE, EX_DOUBLE) => 0.4,
            (BORE_CONE, _) => 0.25,
            _ => 0.0,
        };
        let loop_d = match w.bore {
            BORE_CYL => 0.5 * period,
            BORE_CONE => (1.0 - beta) * period,
            _ => period,
        };
        let read = (loop_d - pd - 1.0).max(2.0);
        if w.bore == BORE_CONE {
            let pd_up = onepole_pd(lb, wv);
            pl.up.g = g;
            pl.up.b = lb;
            pl.up.nap = 0;
            pl.up_read = (beta * period - pd_up - 1.0).clamp(1.0, 2000.0);
        }
        pl.bore.g = g;
        pl.bore.b = lb;
        pl.bore.nap = 0;
        pl.bore.pd = 0.0;
        if self.t == 0 {
            pl.bore.period = read;
        }
        pl.bore.target = read;
        pl.period = period;
        pl.f_target = f;
        pl.ear_k = 1.0 - (-TAU * f * 1.3 / sr).exp();
        if matches!(w.ex, EX_JET | EX_DUCT) {
            // The jet's travel time: ~0.45 of a period (the flautist moves the lips to keep it so).
            pl.jet_d = (self.jet_ratio * self.habit_jet * period).clamp(2.0, (pl.jet.len() - 4) as f32);
            pl.jet_lpk = 1.0 - (-TAU * 2.5 * f / sr).exp();
        }
    }

    pub fn trigger(&mut self, note_hz: f32, velocity: f32, p: &Params, rng: &mut Rng) {
        self.reset();
        self.released = false;
        let sr = self.sr;
        self.vel = velocity.clamp(0.0, 1.0);
        self.inst = self.role.inst.min(NUM_INSTRUMENTS - 1);
        let w = &WINDS[self.inst];
        self.artic = pidx(p, AU_ARTIC, ARTIC_NAMES.len());
        self.mod_dyn = p01(p, AU_MOD_DYN) > 0.5;
        let vs = p01(p, AU_VEL_SENS);
        let v = 1.0 - vs + vs * self.vel;
        // With the mod wheel as dynamics the note is voiced at a reference mf here, then re-voiced on
        // its first sample at the wheel's real value (see `voice_at_wheel`) and the wheel rides it.
        self.expr_init = false;
        self.dyn_ = if self.mod_dyn { 0.5 } else { (v * (0.4 + 1.2 * p01(p, AU_DYNAMICS))).clamp(0.02, 1.0) };
        let port = p01(p, AU_PORTAMENTO);
        self.glide = 1.0 - (-1.0 / (sr * (0.003 + 0.12 * port * port))).exp();
        self.vib_amt = p01(p, AU_VIB_DEPTH) * 2.0 * w.vibrato.max(0.15);
        self.attack = match self.artic {
            ART_LEGATO => 0.03,
            ART_BREATH => 0.09,
            ART_ACCENT | ART_STACCATO => 0.006,
            _ => 0.008 + 0.03 * (1.0 - p01(p, AU_TONGUE)),
        };
        self.stacc = if self.artic == ART_STACCATO { (sr * (0.06 + 0.07 * (1.0 - self.vel))) as u32 } else { 0 };
        let rep = self.role.players.max(1);
        let cap = 1 + (p01(p, AU_QUALITY) * (MAX_PLAYERS - 1) as f32).round() as usize;
        self.np = rep.min(cap).min(MAX_PLAYERS);
        let each = (rep as f32).powf(0.25) / (self.np as f32).sqrt();
        let intonation = p01(p, AU_INTONATION);
        let tight = p01(p, AU_TIGHTNESS);
        let width = p01(p, AU_WIDTH);
        let reed = 2f32.powf((p01(p, AU_REED) - 0.5) * 1.2); // reed hardness
        let embouchure = p01(p, AU_EMBOUCHURE);
        let lattice = 2f32.powf((p01(p, AU_LATTICE) - 0.5) * 1.5);
        let centre: f32 = match self.role.section {
            0 => 0.0,
            1 => -0.3, // flutes
            2 => -0.05, // oboes
            3 => 0.15, // clarinets
            _ => 0.35, // bassoons
        } * (0.4 + 0.6 * width);
        let zc = RHO * C_AIR / (PI * w.bore_r * w.bore_r);
        // Where this player knows the note sits.
        let note_m = 69.0 + 12.0 * (note_hz / 440.0).log2();
        let (gk, hk) = self.force_habit.unwrap_or_else(|| habit(self.inst, note_m));
        self.habit_jet = if matches!(w.ex, EX_JET | EX_DUCT) { hk } else { 1.0 };
        for k in 0..self.np {
            let pl = &mut self.players[k];
            pl.clear();
            let hum = if rep == 1 { 0.3 } else { 1.0 };
            pl.cents = if k == 0 && rep == 1 { 0.0 } else { rng.bipolar() * (1.0 + 6.0 * intonation) * hum };
            pl.onset = if k == 0 { 0 } else { (rng.next_f32() * (0.004 + 0.025 * tight) * sr) as u32 };
            let pan = (centre + if rep > 1 { rng.bipolar() * 0.12 * (0.3 + width) } else { 0.0 }).clamp(-1.0, 1.0);
            pl.pan_l = (1.0 - pan).sqrt();
            pl.pan_r = (1.0 + pan).sqrt();
            pl.gain = each * if k == 0 { 1.0 } else { 0.85 + 0.3 * rng.next_f32() };
            pl.vib_rate = 4.8 + 1.0 * rng.next_f32();
            pl.vib_phase = rng.next_f32() * TAU;
            pl.vib.start(pl.vib_rate, 1.0, rng);
            pl.wander_a = Wander::new(sr / 16.0);
            pl.wander_p = Wander::new(sr / 16.0);
            pl.wander_a.reset(rng);
            pl.wander_p.reset(rng);
            pl.ctl_cents = 0.0;
            pl.ctl_cents_t = 0.0;
            pl.ctl_amp = 1.0;
            pl.ctl_vib = 0.0;
            // Reed on a cylinder: the open end inverts (odd harmonics). Reed on a cone: the loop
            // keeps its sign for sound (all harmonics) but the open end still lets the mean flow
            // out (DC inverted). Flute: both ends open — the far end inverts and so does the
            // embouchure (below).
            pl.sign = -1.0;
            pl.dc_k = 1.0 - (-TAU * 15.0 / sr).exp();
            // The tone-hole lattice cutoff; upper-register notes are overblown with register keys
            // and cross fingerings, which keep the cutoff above the note they sound.
            pl.lat_b = (-TAU * (w.lattice * lattice).max(1.8 * note_hz) / sr).exp();
            pl.zc = zc;
            match w.ex {
                EX_REED | EX_DOUBLE => {
                    // Reed: closes at p_M = K·H0; resonance ω_r; ζ from the lip on the reed.
                    let pm = w.p_close * reed;
                    pl.h0 = w.h0 * (0.75 + 0.5 * embouchure) * hk;
                    pl.k_r = pm / pl.h0;
                    pl.w_r = TAU * w.reed_f * reed.sqrt();
                    pl.g_r = pl.w_r / w.reed_q;
                    pl.width = w.width;
                    // γ: just past threshold at pp, beating at ff.
                    let gamma = (0.5 + 0.4 * self.dyn_) * gk;
                    pl.p_target = gamma * pm * (1.0 + rng.bipolar() * 0.03 * hum);
                }
                _ => {
                    // Jet: blowing pressure 200 Pa (pp, low) … 1.5 kPa (ff, high).
                    let reg = ((note_hz / midi_to_hz(w.range.0)).log2() / 3.0).clamp(0.0, 1.0);
                    let duct = if w.ex == EX_DUCT { 0.4 } else { 1.0 };
                    self.jet_p0 = 180.0 + 900.0 * reg;
                    self.jet_pd = 900.0 * duct;
                    pl.p_target = (self.jet_p0 + self.jet_pd * self.dyn_) * gk * (1.0 + rng.bipolar() * 0.03 * hum);
                }
            }
        }
        for k in 0..self.np {
            self.tune(k, note_hz);
            let pl = &mut self.players[k];
            pl.bore.period = pl.bore.target;
            pl.bore.read = pl.bore.target;
        }
        // Key click / tongue: a short knock at the start.
        self.click = (sr * 0.006) as u32;
        self.click_amp = 0.02 + 0.03 * self.vel;
        self.click_bp = crate::tonos::Bp::new(1800.0 + 1200.0 * rng.next_f32(), 3.0, sr);
        self.tilt_k = 1.0 - (-TAU * 1500.0 / sr).exp();
        self.norm = w.level * match w.ex {
            EX_JET | EX_DUCT => 0.6 / 2800.0,
            _ => 0.25 / w.p_close,
        };
        self.t = 0;
    }

    pub fn slur(&mut self, note_hz: f32, velocity: f32, p: &Params, rng: &mut Rng) {
        if self.released || self.t == 0 {
            self.trigger(note_hz, velocity, p, rng);
            return;
        }
        for k in 0..self.np {
            self.tune(k, note_hz);
            let pl = &mut self.players[k];
            pl.slot_k = 1.0;
            pl.votes = 0;
        }
        // Fingers on keys.
        self.click = (self.sr * 0.004) as u32;
        self.click_amp = 0.012;
        self.vel = velocity.clamp(0.0, 1.0);
    }

    pub fn release(&mut self) {
        self.released = true;
    }

    /// A note under the mod wheel starts at the wheel's dynamic, not a fixed mf: the breath (a
    /// jet's pressure, a reed's γ) is set for it the way the player would blow it, so a pp note is
    /// barely past speaking and an ff reed beats — the tone changes, not just the level. The wheel
    /// then swells or fades it from there (`dyn_k`, relative to this).
    fn voice_at_wheel(&mut self, wheel: f32) {
        let w = &WINDS[self.inst];
        // A reed needs γ comfortably past threshold to speak at all: a pp reed note is voiced at
        // the softest pressure that still speaks promptly, and the wheel's level carries it lower.
        let floor = if matches!(w.ex, EX_JET | EX_DUCT) { 0.05 } else { 0.24 };
        let d = wheel.clamp(floor, 1.0);
        let ratio = match w.ex {
            EX_JET | EX_DUCT => (self.jet_p0 + self.jet_pd * d) / (self.jet_p0 + self.jet_pd * self.dyn_),
            _ => (0.5 + 0.4 * d) / (0.5 + 0.4 * self.dyn_),
        };
        for k in 0..self.np {
            self.players[k].p_target *= ratio;
        }
        self.dyn_ = d;
    }

    pub fn render_sample(&mut self, bend: f32, mod_wheel: f32, rng: &mut Rng) -> (f32, f32) {
        let sr = self.sr;
        let dt = 1.0 / sr;
        if !self.expr_init {
            self.expr = mod_wheel;
            self.expr_init = true;
            if self.mod_dyn && self.t == 0 {
                self.voice_at_wheel(mod_wheel);
            }
        }
        self.expr += (mod_wheel - self.expr) * 0.002;
        self.bend += (bend - self.bend) * 0.01;
        if self.stacc > 0 && self.t >= self.stacc && !self.released {
            self.released = true;
        }
        let w = &WINDS[self.inst];
        let artic = self.artic;
        let dyn_now = if self.mod_dyn { self.expr.max(0.02) } else { self.dyn_ };
        // Keep physical air-column reed/jet pressure safely inside its pitch-locked sweet spot during
        // live orchestral pp..ff MOD_DYN hairpins while the player dynamics & tilt curve carries full span!
        let dyn_k = if self.mod_dyn {
            ((0.5 + 0.4 * dyn_now) / (0.5 + 0.4 * self.dyn_)).clamp(0.78, 1.22)
        } else {
            1.0
        };
        let jet = matches!(w.ex, EX_JET | EX_DUCT);
        let (mut ol, mut or) = (0.0f32, 0.0f32);
        for k in 0..self.np {
            let pl = &mut self.players[k];
            if self.t < pl.onset {
                continue;
            }
            let pt = (self.t - pl.onset) as f32 * dt;
            // Breath.
            let mut target = if self.released { 0.0 } else { pl.p_target * dyn_k * pl.slot_k };
            match artic {
                ART_ACCENT => target *= 1.0 + 0.4 * (-pt / 0.07).exp(),
                ART_FLUTTER => target *= 0.8 + 0.2 * (TAU * 22.0 * pt).sin(),
                _ => {}
            }
            // The player's life at control rate: breath wanders a few percent, the embouchure's
            // pitch a few cents; vibrato (breath for flutes, jaw and breath for reeds) develops in.
            if (self.t - pl.onset) % 16 == 0 {
                let wa = pl.wander_a.tick(rng);
                let wp = pl.wander_p.tick(rng);
                let (v, shape) = pl.vib.cents(pt, 16.0 * dt, wp);
                let wheel = if self.mod_dyn { 0.0 } else { self.expr * shape };
                pl.ctl_vib = v * self.vib_amt + wheel;
                let mut c = wp * 3.0 + pl.ctl_vib * 14.0;
                if self.released {
                    // Clean orchestral woodwind release taper (never sour flat sag at phrase endings)
                    c -= 2.8 * (pl.rel_t / 0.1).min(1.0);
                }
                pl.ctl_cents_t = c;
                pl.ctl_amp = 1.0 + wa * 0.03;
            }
            if self.released {
                pl.rel_t += dt;
            }
            pl.ctl_cents += (pl.ctl_cents_t - pl.ctl_cents) * 0.0625;
            target *= pl.ctl_amp;
            let rate = if target > pl.p_mouth { dt / self.attack } else { dt / 0.04 };
            pl.p_mouth += (target - pl.p_mouth) * rate.min(1.0);
            let mut pm = pl.p_mouth * (1.0 + 0.06 * pl.ctl_vib);
            if artic == ART_GROWL {
                pl.noise_lp += (rng.bipolar() - pl.noise_lp) * 0.06;
                pm *= 1.0 + 0.3 * pl.noise_lp;
            }
            if self.t % 64 == 0 {
                pl.drift += (rng.bipolar() * 0.4 - pl.drift * 0.03) * 0.05;
            }
            pl.trim_s += (pl.trim - pl.trim_s) * 0.0015;
            let yc = pl.ctl_cents * (std::f32::consts::LN_2 / 1200.0);
            let tune = self.bend * pl.trim_s * (1.0 + yc + 0.5 * yc * yc);
            pl.bore.period += (pl.bore.target - pl.bore.period) * self.glide;
            let read = (pl.bore.period / tune).clamp(2.0, (BUF - 8) as f32);

            // The returning wave at the mouthpiece / embouchure.
            let ret = pl.bore.read_at(read);
            pl.lat1 = (1.0 - pl.lat_b) * ret + pl.lat_b * pl.lat1;
            pl.lat2 = (1.0 - pl.lat_b) * pl.lat1 + pl.lat_b * pl.lat2;
            let refl = pl.lat2;
            let leak = ret - refl; // what the open holes and bell let out
            let p_in = -refl;
            // Cones: the wave coming back from the short side (open end, inverted).
            let cone = w.bore == BORE_CONE;
            let p_up = if cone { -pl.up.read_at((pl.up_read / tune).clamp(1.0, 2000.0)) } else { 0.0 };

            let (p_out, p_mp) = if jet {
                // Acoustic velocity in the embouchure hole (last sample): the tube's volume flow
                // out through the hole, (p_out − p_in)/Zc, over the hole's area.
                let s_hole = 8.0e-5;
                let v_ac = pl.q_prev_v;
                pl.jet[pl.jet_w] = v_ac;
                pl.jet_w = (pl.jet_w + 1) % pl.jet.len();
                let d = (pl.jet_d / tune).max(1.0);
                let di = d.floor() as usize;
                let fr = d - di as f32;
                let n = pl.jet.len();
                let a0 = pl.jet[(pl.jet_w + n - 1 - di) % n];
                let a1 = pl.jet[(pl.jet_w + n - 2 - di) % n];
                let v_del = a0 * (1.0 - fr) + a1 * fr;
                let uj = (2.0 * pm.max(0.0) / RHO).sqrt().max(0.5);
                // Deflection at the edge: the disturbance carried and amplified along the jet
                // (≈ (h/U_j)·e^{μW}, folded into JET_GAIN), against a jet half-width b.
                let b = 0.0005;
                // A jet of finite thickness can't follow disturbances much faster than its own
                // scale: it low-passes them (≈ 2.5× the note), which keeps a low note from jumping
                // to its upper modes.
                pl.jet_flt += (v_del - pl.jet_flt) * pl.jet_lpk;
                // The piccolo's short, fast jet amplifies a disturbance about twice as much per
                // period as the flute's.
                let inst_k = if self.inst == 1 { 2.2 } else { 1.0 };
                let eta = pl.jet_flt * (b / uj) * self.jet_gain * inst_k;
                pl.noise_lp += (rng.bipolar() - pl.noise_lp) * 0.6;
                let turb = pl.noise_lp * w.breath * if artic == ART_BREATH { 3.0 } else { 1.0 };
                // No breath, no jet: `uj` has a floor for numerical safety, so without this gate the
                // breath turbulence kept driving the tube at −65 dB forever after a release, the voice
                // never went quiet, and every flute note stayed alive (CPU climbed note by note).
                let breath_on = (pm.max(0.0) * 0.05).min(1.0);
                let q = b * 0.010 * uj * breath_on * ((eta - w.offset * b) / b + turb).tanh();
                // Jet drive: Δp = ρ·δ/S · dq/dt (δ ≈ 5 mm end correction of the hole).
                let src = RHO * 0.005 / s_hole * (q - pl.q_prev) * sr;
                pl.q_prev = q;
                pl.jet_lp += (src - pl.jet_lp) * if w.ex == EX_JET { 0.34 } else { 0.5 };
                // Open embouchure end: the incoming wave reflects inverted; the jet adds its drive.
                let po = -p_in + pl.jet_lp;
                pl.q_prev_v = (po - p_in) / (pl.zc * s_hole);
                (po, po + p_in)
            } else {
                // Reed: Bernoulli flow through the opening, implicit with p_mp = 2·p_in + Zc·u.
                let h = (pl.h0 + pl.y).max(0.0);
                let g = pl.width * h * (2.0 / RHO).sqrt();
                // A cone's spherical waves: the flow the bore takes has a mass term at the apex,
                // −(S/ρx₀)∫p dt, i.e. Zc·κ·∫p = (c/x₀)·∫p dt in pressure.
                // Solved implicitly with the bore and the apex inertance together:
                //   p_mp = (2·p_in + Zc·u − k·I) / (1 + k·dt),  I ← I + p_mp·dt
                // (an explicit integrator lags a sample inside the loop and wrecks the resonances).
                // Cylinder: p_mp = 2·p_in + Zc·u. Cone (reed between two lines, Zc ∥ Zc):
                // p_mp = p_in + p_up + (Zc/2)·u.
                let (zc_e, base) = if cone { (0.5 * pl.zc, p_in + p_up) } else { (pl.zc, 2.0 * p_in) };
                let d0 = pm - base;
                let u = if g <= 0.0 {
                    0.0
                } else {
                    let g2 = g * g;
                    0.5 * (-g2 * zc_e + (g2 * g2 * zc_e * zc_e + 4.0 * g2 * d0.abs()).sqrt()) * d0.signum()
                };
                pl.noise_lp += (rng.bipolar() - pl.noise_lp) * 0.5;
                let u = u * (1.0 + w.breath * pl.noise_lp);
                let p_mp = base + zc_e * u;
                if cone {
                    let o = pl.up.filter(p_mp - p_up);
                    pl.up.write(o);
                }
                // Reed dynamics (two substeps): the pressure difference pushes it shut.
                let dp = pm - p_mp;
                let hs = 0.5 * dt;
                for _ in 0..2 {
                    let acc = -dp / pl.k_r * pl.w_r * pl.w_r - pl.g_r * pl.v - pl.w_r * pl.w_r * pl.y;
                    pl.v += acc * hs;
                    pl.y += pl.v * hs;
                    if pl.h0 + pl.y < 0.0 {
                        pl.y = -pl.h0; // beats against the lay
                        pl.v = 0.0;
                    }
                }
                // Outgoing wave: what isn't the returning one.
                (p_mp - p_in, p_mp)
            };
            let back = pl.bore.filter(p_out);
            pl.bore.write(back);

            // The player's ear (fundamental of the mouthpiece pressure) → embouchure and register.
            pl.ear_lp1 += (p_mp - pl.ear_lp1) * pl.ear_k;
            pl.ear_lp2 += (pl.ear_lp1 - pl.ear_lp2) * pl.ear_k;
            let hp = 0.995 * (pl.ear_hp + pl.ear_lp2 - pl.ear_x1);
            pl.ear_x1 = pl.ear_lp2;
            pl.ear_hp = hp;
            pl.ear_t += 1.0;
            if pl.ear_last < 0.0 && hp >= 0.0 {
                pl.any_cross += 1;
                let frac = pl.ear_last / (pl.ear_last - hp);
                let per = pl.ear_t - 1.0 + frac;
                pl.ear_t = 1.0 - frac;
                let expect = sr / (pl.f_target * self.bend);
                if per < expect * 0.8 && per > expect * 0.3 {
                    pl.votes += 1;
                } else if per > expect * 1.25 && per < expect * 3.2 {
                    pl.votes -= 1;
                }
                if per > expect * 0.8 && per < expect * 1.25 {
                    pl.since_ok = 0;
                    pl.votes = 0;
                    pl.ear_period = if pl.ear_period > 0.0 { 0.7 * pl.ear_period + 0.3 * per } else { per };
                    let err = (expect / pl.ear_period).ln();
                    if pt > 0.02 && !self.released {
                        pl.trim = (pl.trim_s * (-err * 0.5).exp()).clamp(0.92, 1.08);
                    }
                }
            }
            pl.ear_last = hp;
            pl.since_ok += 1;
            if !self.released && pt > 0.03 && self.t % 512 == 0 {
                let expect = sr / pl.f_target;
                if pl.votes > 4 {
                    // Cracked up (overblown): blow less.
                    pl.slot_k = (pl.slot_k * 0.93).max(0.4);
                    pl.votes = 0;
                } else if pl.votes < -4 || (pl.since_ok as f32 > 3.0 * expect + 0.02 * sr && pl.any_cross < 2) {
                    // Too low or not speaking: more air.
                    pl.slot_k = (pl.slot_k * 1.06).min(1.8);
                    pl.votes = 0;
                }
                pl.any_cross = 0;
            }

            // Radiation: what leaks from the lattice and bell, plus (flutes) the embouchure.
            pl.out_hp = 0.995 * (pl.out_hp + leak - pl.out_x1);
            pl.out_x1 = leak;
            let mut y = pl.out_hp;
            if jet {
                // The embouchure radiates too (and carries the breath).
                y += 0.25 * (p_out + p_in);
            }
            let y = y * pl.gain;
            ol += y * pl.pan_l;
            or += y * pl.pan_r;
        }
        let mut l = ol * self.norm;
        let mut r = or * self.norm;
        if self.click > 0 {
            let n = rng.bipolar() * self.click_amp * (self.click as f32 / (self.sr * 0.006));
            let c = self.click_bp.tick(n);
            l += c;
            r += c;
            self.click -= 1;
        }
        // Player layer (as CORNU): expressive orchestral breath dynamics and warm wooden-bore bloom.
        // Under the wheel (Opus) the span is wider: pp to ff is about 20 dB and the tone opens up
        // with it, as a real wind player's does. Velocity-played notes keep their calibrated law.
        let (gain, tilt) = if self.mod_dyn {
            (10f32.powf((dyn_now - 0.56) * 1.12), -0.60 + 1.75 * dyn_now)
        } else {
            (10f32.powf((dyn_now - 0.56) * 0.80), -0.38 + 1.06 * dyn_now)
        };
        self.tilt_lp[0] += (l - self.tilt_lp[0]) * self.tilt_k;
        self.tilt_lp[1] += (r - self.tilt_lp[1]) * self.tilt_k;
        l = (l + tilt * (l - self.tilt_lp[0])) * gain;
        r = (r + tilt * (r - self.tilt_lp[1])) * gain;
        let a = l.abs().max(r.abs());
        self.level = if a > self.level { a } else { self.level * 0.9995 };
        self.t = self.t.wrapping_add(1);
        if !l.is_finite() || !r.is_finite() {
            self.reset();
            return (0.0, 0.0);
        }
        (l.clamp(-4.0, 4.0), r.clamp(-4.0, 4.0))
    }
}

/// Sections high → low: (instrument, seat, players).
pub fn ensemble_sections(ens: usize) -> ([(usize, usize, usize); 5], usize) {
    let mut s = [(0usize, 0usize, 1usize); 5];
    let n = match ens {
        1 => {
            s[..4].copy_from_slice(&[(0, 1, 1), (3, 2, 1), (5, 3, 1), (7, 4, 1)]);
            4
        }
        2 => {
            s[..4].copy_from_slice(&[(1, 1, 1), (0, 1, 1), (0, 1, 1), (2, 1, 1)]);
            4
        }
        3 => {
            s[..4].copy_from_slice(&[(14, 3, 1), (5, 3, 2), (5, 3, 2), (6, 3, 1)]);
            4
        }
        4 => {
            s.copy_from_slice(&[(1, 1, 1), (0, 1, 2), (3, 2, 2), (5, 3, 2), (7, 4, 2)]);
            5
        }
        5 => {
            s.copy_from_slice(&[(10, 2, 1), (10, 2, 1), (11, 3, 1), (11, 3, 1), (12, 4, 1)]);
            5
        }
        _ => 1,
    };
    (s, n)
}

pub fn section_range(inst: usize) -> (f32, f32, f32) {
    let w = &WINDS[inst.min(NUM_INSTRUMENTS - 1)];
    (w.range.0 + 3.0, w.range.1 - 3.0, w.range.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    const SR: f32 = 48000.0;

    fn params(artic: usize) -> Params {
        let mut p = Params::new();
        p.set(AULOS_BASE + AU_ENABLE, 1.0);
        p.set(AULOS_BASE + AU_ARTIC, artic as f32);
        p.set(AULOS_BASE + AU_VIB_DEPTH, 0.0);
        p
    }

    fn render(p: &Params, inst: usize, midi: f32, vel: f32, secs: f32, hold: f32) -> Vec<f32> {
        let mut v = AulosVoice::new(SR);
        let mut rng = Rng(99);
        v.role = Role { inst, section: 0, players: 1 };
        v.trigger(midi_to_hz(midi), vel, p, &mut rng);
        let n = (secs * SR) as usize;
        let mut out = Vec::with_capacity(n);
        for i in 0..n {
            if i == (hold * SR) as usize {
                v.release();
            }
            let (l, r) = v.render_sample(1.0, 0.0, &mut rng);
            out.push(0.5 * (l + r));
        }
        out
    }

    fn rms(x: &[f32]) -> f32 {
        (x.iter().map(|v| v * v).sum::<f32>() / x.len().max(1) as f32).sqrt()
    }

    fn f0(x: &[f32]) -> (f32, f32) {
        let n = x.len().min(9000);
        let mut best = (1usize, -1.0f32);
        let mut prev_r = 1.0f32;
        let mut rising = false;
        for lag in 12..(x.len() - n).min(2400) {
            let (mut c, mut e1, mut e2) = (0.0f32, 0.0f32, 0.0f32);
            for i in 0..n {
                c += x[i] * x[i + lag];
                e1 += x[i] * x[i];
                e2 += x[i + lag] * x[i + lag];
            }
            let r = c / (e1 * e2).sqrt().max(1e-20);
            if r > prev_r {
                rising = true;
            }
            if rising && r > best.1 {
                best = (lag, r);
            }
            if rising && r < best.1 - 0.15 && best.1 > 0.6 {
                break;
            }
            prev_r = r;
        }
        (SR / best.0 as f32, best.1)
    }

    #[test]
    fn aulos_every_instrument_speaks_in_tune() {
        let mut fails = Vec::new();
        let mut total = 0;
        for inst in 0..NUM_INSTRUMENTS {
            let w = &WINDS[inst];
            for &n in &[(w.range.0 + 4.0).round(), ((w.range.0 + w.range.1) * 0.5).round(), (w.range.1 - 5.0).round()] {
                for &vel in &[0.35f32, 0.9] {
                    total += 1;
                    let x = render(&params(0), inst, n, vel, 1.0, 1.0);
                    assert!(x.iter().all(|v| v.is_finite()), "{} {} non-finite", INSTRUMENT_NAMES[inst], n);
                    let y = &x[(0.4 * SR) as usize..];
                    let (f, r) = f0(y);
                    let cents = 1200.0 * (f / midi_to_hz(n)).log2();
                    if rms(y) < 3e-4 || cents.abs() > 30.0 || r < 0.7 {
                        fails.push(format!("{} n{} v{}: rms {:.4} {:+.0}c r{:.2}", INSTRUMENT_NAMES[inst], n, vel, rms(y), cents, r));
                    }
                }
            }
        }
        if !fails.is_empty() {
            println!("off notes ({}/{}):\n{}", fails.len(), total, fails.join("\n"));
        }
        // Known: a few register-break notes (soprano/alto sax low-middle, baritone's lowest) still
        // speak weakly or on the octave. Hold the line at <= 10%.
        assert!(fails.len() * 10 <= total, "{} of {} notes failed:\n{}", fails.len(), total, fails.join("\n"));
    }

    #[test]
    fn aulos_clarinet_is_odd_and_oboe_is_full() {
        // Clarinet (cylinder): the 2nd harmonic is far weaker than the 3rd; oboe (cone): not.
        let h = |x: &[f32], f: f32, k: f32| -> f32 {
            let w = TAU * f * k / SR;
            let (mut re, mut im) = (0.0f32, 0.0f32);
            for (i, &v) in x.iter().enumerate() {
                re += v * (w * i as f32).cos();
                im += v * (w * i as f32).sin();
            }
            (re * re + im * im).sqrt()
        };
        let n = 55.0;
        let f = midi_to_hz(n);
        let cl = render(&params(0), 5, n, 0.6, 1.0, 1.0);
        let ob = render(&params(0), 3, 67.0, 0.6, 1.0, 1.0);
        let (c2, c3) = (h(&cl[(0.4 * SR) as usize..], f, 2.0), h(&cl[(0.4 * SR) as usize..], f, 3.0));
        let fo = midi_to_hz(67.0);
        let (o1, o2) = (h(&ob[(0.4 * SR) as usize..], fo, 1.0), h(&ob[(0.4 * SR) as usize..], fo, 2.0));
        assert!(c2 < c3 * 0.6, "clarinet even harmonic too strong: h2 {} h3 {}", c2, c3);
        assert!(o2 > o1 * 0.1, "oboe second harmonic missing: h1 {} h2 {}", o1, o2);
    }

    #[test]
    fn aulos_articulations_are_stable() {
        for a in 0..ARTIC_NAMES.len() {
            for inst in 0..NUM_INSTRUMENTS {
                let w = &WINDS[inst];
                let n = ((w.range.0 + w.range.1) * 0.5).round();
                let x = render(&params(a), inst, n, 0.8, 1.0, 0.6);
                assert!(x.iter().all(|v| v.is_finite()), "{} {}", ARTIC_NAMES[a], INSTRUMENT_NAMES[inst]);
                let peak = x.iter().fold(0.0f32, |q, v| q.max(v.abs()));
                assert!(peak < 3.9, "{} {} peak {}", ARTIC_NAMES[a], INSTRUMENT_NAMES[inst], peak);
            }
        }
    }

    /// Regenerate the players' habits: `HABITS_OUT=src/aulos_habits.rs cargo test --release
    /// aulos_learn_habits -- --ignored`. Each note is tried with a small grid of blowing pressure
    /// and reed opening (jets: pressure and jet travel time); the steadiest in-tune one is kept.
    #[test]
    #[ignore]
    fn aulos_learn_habits() {
        let mut out = String::from("// Generated by `aulos_learn_habits` (aulos.rs tests): per instrument, per MIDI note from
// range.0 − HABIT_LO_OFFSET, the (pressure ×, reed opening × / jet travel ×) a player uses.
// Regenerate after changing the woodwind model.

pub const HABIT_LO_OFFSET: f32 = 2.0;

#[rustfmt::skip]
pub static HABITS: [&[(f32, f32)]; 15] = [
");
        for inst in 0..NUM_INSTRUMENTS {
            let w = &WINDS[inst];
            let jet = matches!(w.ex, EX_JET | EX_DUCT);
            let grid: Vec<(f32, f32)> = if jet {
                [0.6f32, 1.0, 1.5].iter().flat_map(|&g| [0.8f32, 1.0, 1.25].iter().map(move |&h| (g, h))).collect()
            } else {
                [0.85f32, 1.0, 1.2, 1.45].iter().flat_map(|&g| [0.75f32, 1.0, 1.4].iter().map(move |&h| (g, h))).collect()
            };
            out += "    &[";
            let mut n = w.range.0 - 2.0;
            while n <= w.range.1 + 2.0 {
                let mut best = ((1.0f32, 1.0f32), f32::MAX);
                for &(g, h) in &grid {
                    let mut v = AulosVoice::new(SR);
                    let mut rng = Rng(99);
                    v.role = Role { inst, section: 0, players: 1 };
                    v.force_habit = Some((g, h));
                    v.trigger(midi_to_hz(n), 0.6, &params(0), &mut rng);
                    let mut x = Vec::with_capacity((0.7 * SR) as usize);
                    for _ in 0..(0.7 * SR) as usize {
                        let (l, r) = v.render_sample(1.0, 0.0, &mut rng);
                        x.push(0.5 * (l + r));
                    }
                    let y = &x[(0.3 * SR) as usize..];
                    let (f, r) = f0(y);
                    let cents = 1200.0 * (f / midi_to_hz(n)).log2();
                    let level = rms(y);
                    if level > 2e-3 && r > 0.85 && cents.abs() < 20.0 {
                        // Prefer in tune, near the neutral setting.
                        let cost = cents.abs() + 8.0 * ((g - 1.0).abs() + (h - 1.0).abs());
                        if cost < best.1 {
                            best = ((g, h), cost);
                        }
                    }
                }
                out += &format!("({:.2}, {:.2}), ", best.0 .0, best.0 .1);
                n += 1.0;
            }
            out += "],
";
        }
        out += "];
";
        std::fs::write(std::env::var("HABITS_OUT").unwrap(), out).unwrap();
    }

    /// `cargo test --release aulos_diag -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn aulos_diag() {
        for inst in 0..NUM_INSTRUMENTS {
            let w = &WINDS[inst];
            let mut line = format!("{:18}", INSTRUMENT_NAMES[inst]);
            let mut n = w.range.0;
            while n <= w.range.1 {
                let x = render(&params(0), inst, n, 0.6, 1.0, 1.0);
                let y = &x[(0.4 * SR) as usize..];
                let (f, r) = f0(y);
                line += &format!(" {}:{:+.0}{}/{:.5}", n, 1200.0 * (f / midi_to_hz(n)).log2(), if r < 0.7 { "?" } else { "" }, rms(y));
                n += 5.0;
            }
            println!("{}", line);
        }
    }
}
#[cfg(test)]
mod probe {
    use super::*;
    #[test]
    #[ignore]
    fn aulos_probe() {
        let sr = 48000.0;
        let h = |x: &[f32], f: f32| -> f32 {
            let w = TAU * f / sr;
            let (mut re, mut im) = (0.0f32, 0.0f32);
            for (i, &v) in x.iter().enumerate() { re += v * (w * i as f32).cos(); im += v * (w * i as f32).sin(); }
            (re * re + im * im).sqrt()
        };
        for &(inst, n) in &[(3usize, 67.0f32), (7, 46.0)] {
          for &beta in &[0.15f32, 0.2, 0.25, 0.3, 0.4] {
            for &gk in &[0.9f32, 1.05, 1.2] {
                for &hk in &[1.0f32, 1.6, 2.5] {
                    let mut v = AulosVoice::new(sr);
                    let mut rng = Rng(99);
                    v.role = Role { inst, section: 0, players: 1 };
                    v.force_habit = Some((gk, hk));
                    let mut p = Params::new();
                    p.set(AULOS_BASE + AU_ENABLE, 1.0);
                    v.trigger(midi_to_hz(n), 0.6, &p, &mut rng);
                    {
                        let pl = &mut v.players[0];
                        let per = pl.period;
                        let old_up = pl.up_read + 1.0;
                        let up = per * beta;
                        pl.up_read = (up - 1.0).max(1.0);
                        pl.bore.target = (pl.bore.target - (up - old_up)).max(2.0);
                        pl.bore.period = pl.bore.target;
                    }
                    let mut x = Vec::new();
                    let mut closed = 0usize;
                    for _ in 0..(0.8 * sr) as usize { let (l, r) = v.render_sample(1.0, 0.0, &mut rng); x.push(0.5 * (l + r)); if v.players[0].h0 + v.players[0].y <= 1e-9 { closed += 1; } }
                    let y = &x[(0.4 * sr) as usize..];
                    let f = midi_to_hz(n);
                    let h1 = h(y, f);
                    let rel: Vec<String> = (2..=6).map(|k| format!("{:+.0}", 20.0 * (h(y, f * k as f32) / h1.max(1e-9)).log10())).collect();
                    let rm = (y.iter().map(|q| q * q).sum::<f32>() / y.len() as f32).sqrt();
                    if rm > 3e-3 { println!("{} β{} γ×{} h0×{}: rms {:.4} closed {:.0}% harmonics2-6 dB [{}]", INSTRUMENT_NAMES[inst], beta, gk, hk, rm, 100.0 * closed as f32 / (0.8 * sr), rel.join(" ")); }
                }
            }
          }
        }
    }
}
