//! The upright (double) bass, pizzicato, as physics: a stiff string's modes in two polarizations,
//! plucked by a finger, colliding with the fingerboard, its tension rising with amplitude, driving
//! the bridge into the bass's body.
//!
//! - **String.** Modal synthesis of the ideal stiff string: f_n = n·f0·√(1 + B·n²) (B, the
//!   inharmonicity, from the string's bending stiffness), each mode a lossless rotation scaled by its
//!   own decay — air and internal friction make T60 fall with frequency (σ_n = σ0 + σ2·f_n²; gut loses
//!   the highs much faster than steel). Two polarizations: across the top (weakly coupled to the
//!   bridge, rings long) and into the top (drives the body, dies sooner), a hair apart in frequency so
//!   the note breathes.
//! - **Pluck.** The finger pulls the string sideways at a point ~¼ of the way from the bridge and lets
//!   it roll off: the shape's mode amplitudes are 2·sin(nπx)/(n²π²x(1−x)), shaded by the finger's
//!   width (a sinc) and the roll-off time (the flesh releases over ~1 ms). Velocity is the pull.
//! - **Tension modulation.** A big pluck stretches the string; every mode goes sharp in proportion
//!   to the string's energy and settles as it decays (the "bwow" of a hard note, Kirchhoff-Carrier).
//! - **Fingerboard.** The string's displacement toward the board is watched at points along it; where
//!   it would pass through, the board pushes back (a stiff Hertzian contact), throwing energy into the
//!   high modes — the buzz of low action, and the slap when `slap` pulls the string out and lets it
//!   snap back onto the board.
//! - **Hands.** On release the left-hand finger eases off the string: the modes damp in ~60 ms with a
//!   little contact noise; open strings ring longer than stopped notes (no finger flesh on them).
//! - **Body.** Bridge force (the into-the-top polarization, and a little of the other) drives a
//!   double bass's body: the air mode near 57 Hz, the top and back's low wood modes and a cloud of
//!   broader ones above, plus the direct sound off the strings and fingerboard.

use std::f32::consts::PI;

const TAU: f32 = 2.0 * PI;
const NM: usize = 48;
const NC: usize = 4; // fingerboard contact points
const NB: usize = 12; // body modes

#[derive(Clone, Copy, Default)]
struct Bp {
    b0: f32,
    a1: f32,
    a2: f32,
    z1: f32,
    z2: f32,
}
impl Bp {
    fn new(f: f32, q: f32, sr: f32) -> Self {
        let w = TAU * (f / sr).min(0.45);
        let al = w.sin() / (2.0 * q);
        let a0 = 1.0 + al;
        Bp { b0: al / a0, a1: -2.0 * w.cos() / a0, a2: (1.0 - al) / a0, z1: 0.0, z2: 0.0 }
    }
    #[inline]
    fn tick(&mut self, x: f32) -> f32 {
        let y = self.b0 * x + self.z1;
        self.z1 = -self.a1 * y + self.z2;
        self.z2 = -self.b0 * x - self.a2 * y;
        y
    }
}

/// The player's controls for one note.
#[derive(Clone, Copy, Debug)]
pub struct UprightControls {
    /// 0 gut (1920s–50s, thumpy, short) … 1 steel (round, long sustain).
    pub steel: f32,
    /// 0 dark … 1 bright (pluck nearer the bridge, thinner finger).
    pub bright: f32,
    /// Ring time scale 0 short … 1 long.
    pub decay: f32,
    /// Slap 0 … 1: the string pulled out and snapped onto the fingerboard.
    pub slap: f32,
    /// String height over the fingerboard 0 low (buzzy) … 1 high (clean).
    pub action: f32,
    /// Body size / resonance 0 … 1.
    pub body: f32,
}

impl Default for UprightControls {
    fn default() -> Self {
        UprightControls { steel: 1.0, bright: 0.5, decay: 0.5, slap: 0.0, action: 0.5, body: 0.5 }
    }
}

#[derive(Clone, Copy, Default)]
struct Rng(u32);
impl Rng {
    #[inline]
    fn bipolar(&mut self) -> f32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        (self.0 >> 8) as f32 / 8_388_608.0 - 1.0
    }
}

pub struct UprightBass {
    sr: f32,
    n: usize,
    // modes: state (re, im) per polarization; im is the displacement read-out
    hr: [f32; NM],
    hi: [f32; NM],
    vr: [f32; NM],
    vi: [f32; NM],
    // nominal angular step and per-sample decay per polarization
    w0: [f32; NM],
    dh: [f32; NM],
    dv: [f32; NM],
    // rotation (cos, sin) at the current tension, per polarization
    ch: [f32; NM],
    sh: [f32; NM],
    cv: [f32; NM],
    sv: [f32; NM],
    // bridge coupling (string slope at the bridge ∝ n) and fingerboard mode shapes
    slope: [f32; NM],
    shape: [[f32; NM]; NC],
    gap: f32,
    k_board: f32,
    // tension modulation
    kappa: f32,
    tm: f32,
    tick: u32,
    // hands
    released: bool,
    mute: f32,
    mute_k: f32,
    // onset: the finger's flesh leaving the string, and the click/thump on the board
    thump: f32,
    thump_k: f32,
    thump_bp: Bp,
    noise_lp: f32,
    // body
    body: [Bp; NB],
    body_g: [f32; NB],
    direct_lp: f32,
    direct_a: f32,
    dc_x: f32,
    dc_y: f32,
    rng: Rng,
    level: f32,
    gain: f32,
    // the open strings, ringing in sympathy through the bridge (persist across notes)
    sym_r: [[f32; NS]; 4],
    sym_i: [[f32; NS]; 4],
    sym_c: [[f32; NS]; 4],
    sym_s: [[f32; NS]; 4],
    sym_on: [bool; 4],
    // housekeeping: modes still sounding, and whether the string can reach the fingerboard
    n_live: usize,
    may_touch: bool,
}

/// The bass's body: air mode, top/back wood modes, then a broader cloud (Hz, Q, gain) — the shape
/// of measured double-bass bridge admittances (Askenfelt; Brooke), scaled by the body control.
const BODY: [(f32, f32, f32); NB] = [
    (57.0, 12.0, 1.0),
    (98.0, 14.0, 0.85),
    (118.0, 16.0, 0.7),
    (147.0, 12.0, 0.75),
    (182.0, 10.0, 0.6),
    (232.0, 9.0, 0.5),
    (296.0, 8.0, 0.42),
    (390.0, 6.0, 0.34),
    (520.0, 5.0, 0.3),
    (720.0, 4.0, 0.3),
    (1050.0, 3.0, 0.28),
    (1600.0, 2.5, 0.22),
];

const OPEN: [f32; 4] = [28.0, 33.0, 38.0, 43.0]; // E1 A1 D2 G2
const NS: usize = 8; // modes per sympathetic open string

impl UprightBass {
    pub fn new(sr: f32) -> Self {
        let mut b = UprightBass {
            sr,
            n: 0,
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
            slope: [0.0; NM],
            shape: [[0.0; NM]; NC],
            gap: 1.0,
            k_board: 0.0,
            kappa: 0.0,
            tm: 1.0,
            tick: 0,
            released: true,
            mute: 1.0,
            mute_k: 1.0,
            thump: 0.0,
            thump_k: 0.0,
            thump_bp: Bp::default(),
            noise_lp: 0.0,
            body: [Bp::default(); NB],
            body_g: [0.0; NB],
            direct_lp: 0.0,
            direct_a: 0.5,
            dc_x: 0.0,
            dc_y: 0.0,
            rng: Rng(0x7a3b_11c5),
            level: 0.0,
            gain: 1.0,
            sym_r: [[0.0; NS]; 4],
            sym_i: [[0.0; NS]; 4],
            sym_c: [[0.0; NS]; 4],
            sym_s: [[0.0; NS]; 4],
            sym_on: [true; 4],
            n_live: 0,
            may_touch: true,
        };
        b.tune_open_strings();
        b
    }

    fn tune_open_strings(&mut self) {
        for (s, &m) in OPEN.iter().enumerate() {
            let f0 = 440.0 * 2f32.powf((m - 69.0) / 12.0);
            for k in 0..NS {
                let n = (k + 1) as f32;
                let f = n * f0 * (1.0 + 1.2e-4 * n * n).sqrt();
                let w = TAU * f / self.sr;
                // open steel strings ring long; the highs less
                let d = (-(6.91 / (3.5 / (1.0 + 0.4 * k as f32))) / self.sr).exp();
                self.sym_c[s][k] = w.cos() * d;
                self.sym_s[s][k] = w.sin() * d;
            }
        }
    }

    pub fn set_sample_rate(&mut self, sr: f32) {
        self.sr = sr;
        self.tune_open_strings();
    }

    pub fn is_quiet(&self) -> bool {
        self.released && self.level < 2.0e-5
    }

    /// Pluck `midi` at velocity `vel` (0…1).
    pub fn pluck(&mut self, midi: f32, vel: f32, c: UprightControls, seed: u32) {
        let sr = self.sr;
        let f0 = 440.0 * 2f32.powf((midi - 69.0) / 12.0);
        let v = vel.clamp(0.0, 1.0);
        self.rng = Rng(seed | 1);
        let steel = c.steel.clamp(0.0, 1.0);
        let bright = c.bright.clamp(0.0, 1.0);
        // Inharmonicity: steel-cored strings are stiffer; higher (stopped, shorter) notes more so.
        let b = (0.6e-4 + 1.2e-4 * steel) * (f0 / 41.2).powf(0.9);
        // Decay: fundamental T60 and the high-frequency loss constant (T60 at 1 kHz).
        let open = OPEN.iter().any(|&o| (midi - o).abs() < 0.3);
        let t1 = (1.4 + 2.4 * steel) * (0.55 + 0.9 * c.decay) * (41.2 / f0).powf(0.35) * if open { 1.6 } else { 1.0 };
        let t1k = (0.22 + 0.85 * steel) * (0.6 + 0.8 * c.decay);
        let sig0 = 6.91 / t1;
        let sig2 = (6.91 / t1k - sig0).max(0.0) / 1.0e6;
        // Pluck point (fraction from the bridge), finger width and roll-off.
        // Jazz pizzicato is plucked over the end of the fingerboard with the side of the finger:
        // well up the string, a broad contact, a slow roll-off — a fat, dark fundamental.
        let xp = 0.40 - 0.16 * bright;
        let width = 0.04 - 0.02 * bright;
        let roll = 0.0013 - 0.0007 * bright + 0.0004 * (1.0 - v);
        let detune = 1.0 + 0.0009 + 0.0006 * self.rng.bipolar().abs();
        // How much of the pull is across the top vs into it; the slap is all into it.
        let into = 0.45 + 0.45 * c.slap;
        let mut n = 0;
        let mut energy = 0.0f32;
        for k in 0..NM {
            let m = (k + 1) as f32;
            let f = m * f0 * (1.0 + b * m * m).sqrt();
            // above this the modes are inaudible under the pluck's roll-off and the losses
            if f > sr * 0.45 || f > 3500.0 + 3000.0 * steel {
                break;
            }
            let w = TAU * f / sr;
            self.w0[k] = w;
            let sig = sig0 + sig2 * f * f;
            self.dh[k] = (-sig / sr).exp();
            self.dv[k] = (-sig * 1.45 / sr).exp(); // the bridge drains the vertical polarization
            let shape = 2.0 * (PI * m * xp).sin() / (m * m * PI * PI * xp * (1.0 - xp));
            let fw = PI * m * width * 0.5;
            let finger = if fw > 1e-4 { fw.sin() / fw } else { 1.0 };
            // The flesh rolls off slowly, but the last of the string slips off the fingertip fast:
            // a high-frequency floor under the soft roll-off (the snap of a pizzicato).
            let slow = 1.0 / (1.0 + (TAU * f * roll).powi(2)).sqrt();
            let fast = 1.0 / (1.0 + (TAU * f * roll / 7.0).powi(2)).sqrt();
            let soft = 0.8 * slow + (0.2 + 0.15 * bright) * fast;
            let a = v * shape * finger * soft;
            // Displacement starts at the pulled shape; the phase spread is the finger's roll.
            let ph = TAU * f * roll * 0.5;
            self.hr[k] = a * (1.0 - into) * ph.sin();
            self.hi[k] = a * (1.0 - into) * ph.cos();
            self.vr[k] = a * into * ph.sin();
            self.vi[k] = a * into * ph.cos();
            self.slope[k] = m;
            for (j, xc) in [0.45f32, 0.58, 0.72, 0.86].iter().enumerate() {
                self.shape[j][k] = (PI * m * xc).sin();
            }
            energy += (m * a).powi(2);
            n = k + 1;
            let _ = detune;
        }
        self.n = n;
        self.n_live = n;
        self.may_touch = true;
        // The note is fingered on the highest string at or below it; that string can't ring open.
        let on = OPEN.iter().rposition(|&o| midi >= o - 0.3).unwrap_or(0);
        for s in 0..4 {
            self.sym_on[s] = s != on || (midi - OPEN[s]).abs() < 0.3;
            if s == on {
                self.sym_r[s] = [0.0; NS];
                self.sym_i[s] = [0.0; NS];
            }
        }
        // the into-the-top polarization a hair sharp (the bridge's stiffness)
        for k in 0..n {
            let wv = self.w0[k] * detune;
            self.cv[k] = wv.cos();
            self.sv[k] = wv.sin();
            self.ch[k] = self.w0[k].cos();
            self.sh[k] = self.w0[k].sin();
        }
        // Tension modulation: ~+12 c for a full-velocity open E, more with a slap.
        self.kappa = (0.0035 + 0.004 * c.slap) / energy.max(1e-9) * v * v.max(0.2);
        self.tm = 1.0;
        self.tick = 0;
        // Fingerboard: the gap scales with the pluck so low action buzzes on hard notes.
        let a1 = v * 2.0 * (PI * xp).sin() / (PI * PI * xp * (1.0 - xp));
        self.gap = a1 * (0.10 + 0.6 * c.action) * (1.0 - 0.7 * c.slap);
        self.k_board = 0.004 + 0.02 * c.slap;
        self.released = false;
        self.mute = 1.0;
        self.mute_k = 1.0;
        // onset: flesh off the string, the click of the string hitting the board on a slap
        self.thump = v * (0.08 + 0.6 * c.slap);
        self.thump_k = (-1.0 / ((0.003 + 0.003 * c.slap) * sr)).exp();
        self.thump_bp = Bp::new(if c.slap > 0.3 { 2600.0 } else { 700.0 + 500.0 * bright }, 0.9, sr);
        let bs = 0.88 + 0.24 * c.body;
        for i in 0..NB {
            let (f, q, g) = BODY[i];
            self.body[i] = Bp::new(f * bs, q * (0.8 + 0.4 * c.body), sr);
            self.body_g[i] = g;
        }
        self.direct_a = 1.0 - (-TAU * (1400.0 + 3000.0 * bright + 1200.0 * steel) / sr).exp();
        self.gain = 40.0;
    }

    /// Stop everything and zero the state (the hands have stopped the strings).
    fn silence(&mut self) {
        self.n = 0;
        self.n_live = 0;
        self.hr = [0.0; NM];
        self.hi = [0.0; NM];
        self.vr = [0.0; NM];
        self.vi = [0.0; NM];
        self.sym_r = [[0.0; NS]; 4];
        self.sym_i = [[0.0; NS]; 4];
        for b in self.body.iter_mut() {
            b.z1 = 0.0;
            b.z2 = 0.0;
        }
        self.thump = 0.0;
        self.direct_lp = 0.0;
        self.dc_x = 0.0;
        self.dc_y = 0.0;
        self.level = 0.0;
        self.released = true;
    }

    pub fn release(&mut self) {
        if !self.released {
            self.released = true;
            // the left-hand finger lifts and the right hand touches the string: ~60 ms to silence
            self.mute_k = (-1.0 / (0.06 * self.sr)).exp();
            self.thump = self.thump.max(0.02);
            self.thump_k = (-1.0 / (0.012 * self.sr)).exp();
        }
    }

    #[inline]
    pub fn render(&mut self) -> f32 {
        let n = self.n;
        if n == 0 {
            return 0.0;
        }
        // Housekeeping a block at a time: the string's energy (tension modulation), modes that have
        // died away dropped from the loop, and tiny states flushed to zero — a decaying resonator
        // otherwise sinks into denormal floats, which cost ~100× per operation (wasm has no
        // flush-to-zero), so a silent tail would cost more than a played note.
        if self.tick % 64 == 0 {
            let mut e = 0.0f32;
            let mut reach = 0.0f32;
            let mut live = 0;
            for k in 0..self.n_live {
                let a = self.hr[k] * self.hr[k] + self.hi[k] * self.hi[k] + self.vr[k] * self.vr[k] + self.vi[k] * self.vi[k];
                if a < 1e-20 {
                    self.hr[k] = 0.0;
                    self.hi[k] = 0.0;
                    self.vr[k] = 0.0;
                    self.vi[k] = 0.0;
                } else {
                    live = k + 1;
                    let m = self.slope[k];
                    e += m * m * a;
                    reach += (self.vr[k] * self.vr[k] + self.vi[k] * self.vi[k]).sqrt();
                }
            }
            self.n_live = live;
            // the into-the-top displacement can't exceed the sum of its modes' amplitudes
            self.may_touch = reach > self.gap;
            for s in 0..4 {
                for k in 0..NS {
                    if self.sym_r[s][k].abs() + self.sym_i[s][k].abs() < 1e-12 {
                        self.sym_r[s][k] = 0.0;
                        self.sym_i[s][k] = 0.0;
                    }
                }
            }
            for b in self.body.iter_mut() {
                if b.z1.abs() + b.z2.abs() < 1e-15 {
                    b.z1 = 0.0;
                    b.z2 = 0.0;
                }
            }
            for v in [&mut self.direct_lp, &mut self.dc_x, &mut self.dc_y, &mut self.noise_lp] {
                if v.abs() < 1e-15 {
                    *v = 0.0;
                }
            }
            if self.thump < 1e-5 {
                self.thump = 0.0;
                self.thump_bp.z1 = 0.0;
                self.thump_bp.z2 = 0.0;
            }
            // Tension modulation: re-tune only while the stretch still moves the pitch (> 0.03 c).
            let tm = (1.0 + self.kappa * e).sqrt();
            if (tm - self.tm).abs() > 2e-5 {
                self.tm = tm;
                for k in 0..self.n_live {
                    let w = self.w0[k] * tm;
                    self.ch[k] = w.cos();
                    self.sh[k] = w.sin();
                    let wv = w * 1.0012;
                    self.cv[k] = wv.cos();
                    self.sv[k] = wv.sin();
                }
            }
            // Silent: released and muted, or rung out — the voice stops costing anything.
            if (self.released && self.mute < 1e-4) || (self.n_live == 0 && self.level < 1e-6) {
                self.silence();
                return 0.0;
            }
        }
        self.tick = self.tick.wrapping_add(1);
        if self.released {
            self.mute *= self.mute_k;
        }
        let n = self.n_live;
        let touch = self.may_touch;
        let damp = if self.released { 0.9985 + 0.0015 * self.mute } else { 1.0 };
        // advance the modes and read the bridge force
        let mut fh = 0.0f32;
        let mut fv = 0.0f32;
        let mut yc = [0.0f32; NC];
        for k in 0..n {
            let (r, i) = (self.hr[k], self.hi[k]);
            let d = self.dh[k] * damp;
            self.hr[k] = (r * self.ch[k] - i * self.sh[k]) * d;
            self.hi[k] = (r * self.sh[k] + i * self.ch[k]) * d;
            let (r, i) = (self.vr[k], self.vi[k]);
            let d = self.dv[k] * damp;
            self.vr[k] = (r * self.cv[k] - i * self.sv[k]) * d;
            self.vi[k] = (r * self.sv[k] + i * self.cv[k]) * d;
            fh += self.slope[k] * self.hi[k];
            fv += self.slope[k] * self.vi[k];
        }
        if touch {
            for k in 0..n {
                for j in 0..NC {
                    yc[j] += self.shape[j][k] * self.vi[k];
                }
            }
        }
        // the fingerboard pushes back where the string would pass into it
        let mut buzz = 0.0f32;
        for j in 0..if touch { NC } else { 0 } {
            let pen = -self.gap - yc[j];
            if pen > 0.0 {
                // Hertzian contact, bounded: it can at most stop the string at the board.
                let f = (self.k_board * pen * pen.sqrt() / self.gap.max(1e-6).sqrt()).min(0.5 * pen);
                buzz += f;
                // An upward impulse into each mode in proportion to its shape at the contact: the
                // real part rotates into the displacement (imaginary) part over the next samples.
                let mut norm = 0.0f32;
                for k in 0..n {
                    norm += self.shape[j][k] * self.shape[j][k] * self.sh[k];
                }
                let g = f / norm.max(1e-6);
                for k in 0..n {
                    self.vr[k] += g * self.shape[j][k];
                }
            }
        }
        // onset/offset noise: the finger's flesh and the string on the board
        let mut noise = 0.0;
        if self.thump > 1e-5 {
            noise = self.thump_bp.tick(self.rng.bipolar()) * self.thump;
            self.thump *= self.thump_k;
        }
        let mut bridge = fv + 0.25 * fh;
        // the open strings: driven by the bridge, and driving it back
        let mut sym = 0.0f32;
        for s in 0..4 {
            if !self.sym_on[s] {
                continue;
            }
            for k in 0..NS {
                let (r, i) = (self.sym_r[s][k], self.sym_i[s][k]);
                self.sym_r[s][k] = r * self.sym_c[s][k] - i * self.sym_s[s][k] + 0.00006 * bridge;
                self.sym_i[s][k] = r * self.sym_s[s][k] + i * self.sym_c[s][k];
                sym += self.sym_i[s][k] * (k + 1) as f32;
            }
        }
        bridge += sym;
        let mut body = 0.0;
        for i in 0..NB {
            body += self.body[i].tick(bridge) * self.body_g[i];
        }
        self.direct_lp += self.direct_a * (fh + 0.5 * fv + 3.0 * buzz - self.direct_lp);
        let y = 0.016 * (0.9 * body + 0.35 * self.direct_lp) + noise * 0.05;
        // a gentle DC block (the slap's push)
        let o = y - self.dc_x + 0.9995 * self.dc_y;
        self.dc_x = y;
        self.dc_y = o;
        let o = o * self.gain * if self.released { self.mute.max(0.0) } else { 1.0 };
        let a = o.abs();
        self.level = if a > self.level { a } else { self.level * 0.9995 };
        o
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn render(midi: f32, vel: f32, c: UprightControls, secs: f32, hold: f32) -> Vec<f32> {
        let sr = 48000.0;
        let mut b = UprightBass::new(sr);
        b.pluck(midi, vel, c, 9);
        (0..(secs * sr) as usize)
            .map(|i| {
                if i == (hold * sr) as usize {
                    b.release();
                }
                b.render()
            })
            .collect()
    }

    #[test]
    fn upright_rings_in_tune_and_stops_when_released() {
        let sr = 48000.0;
        for &midi in &[28.0f32, 33.0, 36.0, 41.0, 45.0, 50.0, 55.0] {
            let x = render(midi, 0.8, UprightControls::default(), 1.2, 0.8);
            assert!(x.iter().all(|v| v.is_finite()));
            let f = 440.0 * 2f32.powf((midi - 69.0) / 12.0);
            let seg = &x[(0.3 * sr) as usize..(0.7 * sr) as usize];
            let p = crate::sax_tests::f0(seg, sr, f * 0.6, f * 1.6).0;
            let c = 1200.0 * (p / f).log2();
            let early = x[..(0.3 * sr) as usize].iter().fold(0.0f32, |a, b| a.max(b.abs()));
            let tail = x[(1.1 * sr) as usize..].iter().fold(0.0f32, |a, b| a.max(b.abs()));
            eprintln!("upright midi {midi}: {c:+.1} c, peak {early:.3}, tail after release {tail:.5}");
            assert!(c.abs() < 15.0, "midi {midi} off by {c} c");
            assert!(early > 0.02 && early < 4.0, "level {early}");
            assert!(tail < early * 0.03, "release didn't stop the note");
        }
    }

    /// `cargo test --release upright_phrase -- --ignored --nocapture` → REALISM_DIR/REALISM_TAG.
    #[test]
    #[ignore]
    fn upright_phrase() {
        use crate::realism_demos::{out_dir, walking_bass, write_wav};
        let sr = 48000.0;
        for (name, steel) in [("steel", 1.0f32), ("gut", 0.0)] {
            let notes = walking_bass();
            let end = notes.last().map(|n| n.0 + n.3).unwrap_or(1.0) + 1.0;
            let total = (end * sr) as usize;
            // one string sounding at a time, the way a walking line is fingered
            let mut b = UprightBass::new(sr);
            let mut out = Vec::with_capacity(total);
            let mut k = 0usize;
            let mut off = usize::MAX;
            for i in 0..total {
                if k < notes.len() && i == (notes[k].0.max(0.0) * sr) as usize {
                    let (_, m, v, len) = notes[k];
                    b.pluck(m, v, UprightControls { steel, ..Default::default() }, 31 + k as u32);
                    off = ((notes[k].0 + len) * sr) as usize;
                    k += 1;
                }
                if i == off {
                    b.release();
                }
                out.push(b.render());
            }
            let peak = out.iter().fold(0.0f32, |a, b| a.max(b.abs())).max(1e-6);
            let o: Vec<f32> = out.iter().map(|x| x * 0.89 / peak).collect();
            write_wav(&out_dir().join(format!("bass_walk_{name}.wav")), &o, &o, sr as u32);
            eprintln!("bass_walk_{name}: peak {peak:.3}");
        }
    }

    /// BANDSTAND piece 7: the physical bass against the older waveguide, loudness and pitch.
    #[test]
    #[ignore]
    fn upright_level_match() {
        use crate::bandstand::BandstandVoice;
        use crate::params::*;
        let sr = 48000.0;
        for era in [0.0f32, 1.0] {
            let mut ratio = Vec::new();
            for &midi in &[28.0f32, 33.0, 38.0, 43.0, 48.0] {
                let mut rms = [0.0f32; 2];
                for (k, classic) in [false, true].iter().enumerate() {
                    let mut p = Params::new();
                    p.set(BANDSTAND_BASE + BS_ENABLE, 1.0);
                    p.set(BANDSTAND_BASE + BS_PIECE, 7.0);
                    p.set(BANDSTAND_BASE + BS_ERA, era);
                    p.set(BANDSTAND_BASE + BS_CLASSIC, if *classic { 1.0 } else { 0.0 });
                    let mut v = BandstandVoice::new(sr);
                    let mut rng = crate::osc::Rng(7);
                    v.trigger(midi, 0.75, &p, &mut rng);
                    let x: Vec<f32> = (0..(0.6 * sr) as usize).map(|_| v.render_sample(&mut rng).0).collect();
                    rms[k] = (x.iter().map(|y| y * y).sum::<f32>() / x.len() as f32).sqrt();
                    if !classic {
                        let f = 440.0 * 2f32.powf((midi - 69.0) / 12.0);
                        let pf = crate::sax_tests::f0(&x[(0.2 * sr) as usize..], sr, f * 0.6, f * 1.6).0;
                        eprintln!("era {era} midi {midi}: {:+.1} c", 1200.0 * (pf / f).log2());
                    }
                }
                ratio.push(rms[1] / rms[0].max(1e-9));
            }
            let g = (ratio.iter().map(|r| r.ln()).sum::<f32>() / ratio.len() as f32).exp();
            eprintln!("era {era}: classic/new {ratio:?} → gain {g:.3}");
        }
    }

    /// Cost per audio second (native): a walking line, then the tails after it.
    #[test]
    #[ignore]
    fn upright_cost() {
        let sr = 44100.0;
        for (name, steel) in [("steel", 1.0f32), ("gut", 0.0)] {
            let mut b = UprightBass::new(sr);
            let notes = crate::realism_demos::walking_bass();
            let walk_end = notes.last().map(|n| n.0 + n.3).unwrap();
            let total = ((walk_end + 6.0) * sr) as usize;
            let walk_n = (walk_end * sr) as usize;
            let (mut k, mut off) = (0usize, usize::MAX);
            let mut acc = 0.0f32;
            let t0 = std::time::Instant::now();
            let mut t_walk = 0.0;
            for i in 0..total {
                if k < notes.len() && i == (notes[k].0.max(0.0) * sr) as usize {
                    b.pluck(notes[k].1, notes[k].2, UprightControls { steel, ..Default::default() }, k as u32 + 1);
                    off = ((notes[k].0 + notes[k].3) * sr) as usize;
                    k += 1;
                }
                if i == off {
                    b.release();
                }
                acc += b.render();
                if i == walk_n {
                    t_walk = t0.elapsed().as_secs_f32();
                }
            }
            let t_all = t0.elapsed().as_secs_f32();
            eprintln!("upright {name}: walk {:.4} s/s, tail {:.4} s/s ({acc:.1})", t_walk / walk_end, (t_all - t_walk) / 6.0);
        }
    }
}
