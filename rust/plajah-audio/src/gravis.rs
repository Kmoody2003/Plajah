//! GRAVIS — the electric bass, as physics and circuit.
//!
//! - **String.** Modal synthesis of a stiff steel string, f_n = n·f0·√(1 + B·n²), each mode a
//!   rotation scaled by its own loss (σ_n = σ0 + σ2·f_n²). Roundwound strings keep their highs for
//!   seconds; flatwounds (and old strings) lose them in a fraction of one. Two polarizations: across
//!   the board and toward it, a hair apart in pitch. A solid body takes almost nothing from the
//!   string, so notes sustain for many seconds — except where the neck itself resonates (the "dead
//!   spot"), which drains the mode sitting on it.
//! - **Hands.** Fingerstyle pulls the string sideways at the pluck point with a finger of some width
//!   and flesh (a triangle's modes shaded by a sinc and a roll-off); a pick is narrow and fast; the
//!   thumb slap is a strike (a velocity, not a shape) driven into the frets at the end of the neck;
//!   a pop pulls the string away from the board and lets it slip off the fingertip so it snaps back
//!   onto the frets. Ghost notes and palm muting are extra losses. Releasing a note is the fretting
//!   hand lifting and damping the string; a new note on the same string chokes the old one.
//! - **Frets.** The string sits above the frets between the fretting finger and the bridge at a
//!   height that grows toward the bridge (the action). Where its displacement toward the board would
//!   pass a fret, the fret pushes back (stiff Hertzian contact): the buzz of low action and the clack
//!   of a slap. Fretless: a wooden board grazed close to the stopping finger (the "mwah").
//! - **Legato.** A hammer-on, pull-off or slide retunes the sounding string: the modes keep their
//!   energy while the vibrating length changes (a fretted slide steps fret by fret, fretless glides).
//! - **Pickups.** Each coil sits at a fixed distance from the bridge, so as the vibrating length
//!   shortens its relative position moves — the comb changes up the neck. A coil senses the string
//!   over an aperture (a sinc), and its flux falls with distance from the pole, 1/r², so a close
//!   pickup and a hard note add harmonics (and the across-the-board motion enters squared). The EMF
//!   is the flux's rate of change. Split single coil (two halves, staggered per string pair), two
//!   single coils with a blend, or a humbucker of two coils in series.
//! - **Circuit (in the rack).** Coil resistance and inductance in series, coil + cable capacitance,
//!   volume pot and amp input as the load, and the tone pot with its capacitor: a real RLC network
//!   integrated by the trapezoidal rule. Optional active preamp (2 or 3 bands) after it.
//! - **Rack.** Compressor → DI, and compressor → overdrive → bass amp (tube or solid state) →
//!   cabinet (1×15, 4×10, 8×10 styles), blended DI/amp the way a studio records a bass.

use crate::params::*;
use std::f32::consts::PI;

const TAU: f32 = 2.0 * PI;
const NM: usize = 96; // modes per polarization
const NC: usize = 5; // fret / board contact points
const NP: usize = 2; // pickup coils read per voice

#[inline]
fn midi_hz(m: f32) -> f32 {
    440.0 * 2f32.powf((m - 69.0) / 12.0)
}

#[inline]
fn sinc(x: f32) -> f32 {
    if x.abs() < 1e-4 { 1.0 } else { x.sin() / x }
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

/// Open-string MIDI notes per tuning (low to high).
pub(crate) fn tuning(t: f32) -> &'static [f32] {
    match t.round() as i32 {
        1 => &[23.0, 28.0, 33.0, 38.0, 43.0], // 5-string B E A D G
        2 => &[26.0, 33.0, 38.0, 43.0],       // drop D
        3 => &[23.0, 28.0, 33.0, 38.0],       // B standard 4-string (B E A D)
        4 => &[21.0, 28.0, 33.0, 38.0, 43.0], // 5-string drop A
        _ => &[28.0, 33.0, 38.0, 43.0],       // E A D G
    }
}

/// The string a bass player would finger `note` on: the highest string where it lies at or above
/// the hand's position (GV_POSITION moves the hand up the neck), else the lowest string.
pub(crate) fn string_for(note: f32, p: &Params) -> usize {
    let opens = tuning(p.get(GRAVIS_BASE + GV_TUNING));
    let min_fret = (p.get(GRAVIS_BASE + GV_POSITION).clamp(0.0, 1.0) * 9.0).round();
    for s in (0..opens.len()).rev() {
        if note - opens[s] >= min_fret - 0.01 {
            return s;
        }
    }
    0
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Kind {
    Finger,
    Pick,
    Thumb,
    Pop,
}

/// Everything the voice reads from the patch at the pluck.
#[derive(Clone, Copy, Debug)]
struct Ctl {
    pickup: u32,
    blend: f32,
    height: f32,
    aperture: f32,
    round: f32,
    age: f32,
    tech: u32,
    pluck_pos: f32,
    finger: f32,
    action: f32,
    fretless: bool,
    sustain: f32,
    mute: f32,
    ghost: f32,
    slide: f32,
    deadspot: f32,
    noise: f32,
    vel_sens: f32,
}

impl Ctl {
    fn read(p: &Params) -> Self {
        let g = |o: u32| p.get(GRAVIS_BASE + o);
        let u = |o: u32| g(o).clamp(0.0, 1.0);
        Ctl {
            pickup: g(GV_PICKUP).round().clamp(0.0, 2.0) as u32,
            blend: u(GV_PICKUP_BLEND),
            height: u(GV_PICKUP_HEIGHT),
            aperture: u(GV_APERTURE),
            round: u(GV_STRINGS),
            age: u(GV_STRING_AGE),
            tech: g(GV_TECHNIQUE).round().clamp(0.0, 3.0) as u32,
            pluck_pos: u(GV_PLUCK_POS),
            finger: u(GV_FINGER),
            action: u(GV_ACTION),
            fretless: g(GV_FRETLESS) > 0.5,
            sustain: u(GV_SUSTAIN),
            mute: u(GV_MUTE),
            ghost: u(GV_GHOST),
            slide: u(GV_SLIDE),
            deadspot: u(GV_DEADSPOT),
            noise: u(GV_NOISE),
            vel_sens: u(GV_VEL_SENS),
        }
    }
}

/// Neck resonances (Hz, half-bandwidth Hz, weight): a bolt-on maple neck's first bending modes,
/// where a string's fundamental loses its energy into the neck (the classic dead spot near the
/// G string's 5th–7th fret).
const NECK: [(f32, f32, f32); 3] = [(196.0, 9.0, 1.0), (330.0, 16.0, 0.55), (565.0, 28.0, 0.35)];

/// Pickup coil centres, as a fraction of the open scale length from the bridge.
fn coils(pickup: u32, string: usize, nstr: usize) -> ([f32; NP], [f32; NP], f32) {
    // (positions, weights before blend, humbucker half-spacing)
    match pickup {
        // split single coil: the low pair's half sits nearer the neck
        0 => {
            let low = string < nstr.saturating_sub(2);
            ([if low { 0.205 } else { 0.178 }, 0.0], [1.0, 0.0], 0.0)
        }
        // two single coils: neck and bridge
        1 => ([0.172, 0.086], [1.0, 1.0], 0.0),
        // humbucker: two coils side by side along the string, in series
        _ => ([0.128, 0.0], [1.0, 0.0], 0.0125),
    }
}

pub struct GravisVoice {
    sr: f32,
    n: usize,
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
    m2: [f32; NM],
    // pickup read-out shapes (vertical and horizontal share the shape)
    pk: [[f32; NM]; NP],
    pk_on: [bool; NP],
    pk_g: [f32; NP],
    pk_hb: bool,
    pk2: [[f32; NM]; NP], // humbucker second coil
    flux_prev: [f32; NP * 2],
    pole: f32,
    // contacts
    cshape: [[f32; NM]; NC],
    cgap: [f32; NC],
    cpen: [f32; NC],
    nc: usize,
    k_contact: f32,
    board_loss: f32,
    min_gap: f32,
    may_touch: bool,
    // excitation noise injected into the string at the pluck point
    xshape: [f32; NM],
    thump: f32,
    thump_k: f32,
    nz_a: f32,
    nz_lp: f32,
    nz_hp: f32,
    // tension modulation
    kappa: f32,
    tm: f32,
    tick: u32,
    // hands
    released: bool,
    rel_d: f32,
    choked: bool,
    // geometry
    c: Ctl,
    string: usize,
    nstr: usize,
    open: f32,
    pitch: f32,
    target: f32,
    finger: f32,
    slide_rate: f32,
    b_open: f32,
    extra_sig: f32,
    extra_sig2: f32,
    held_samples: u32,
    rng: Rng,
    gain: f32,
}

impl GravisVoice {
    pub fn new(sr: f32) -> Self {
        GravisVoice {
            sr: sr.max(8000.0),
            n: 0,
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
            m2: [0.0; NM],
            pk: [[0.0; NM]; NP],
            pk_on: [false; NP],
            pk_g: [0.0; NP],
            pk_hb: false,
            pk2: [[0.0; NM]; NP],
            flux_prev: [0.0; NP * 2],
            pole: 2.0,
            cshape: [[0.0; NM]; NC],
            cgap: [1.0; NC],
            cpen: [0.0; NC],
            nc: 0,
            k_contact: 0.5,
            board_loss: 0.0,
            min_gap: 1.0,
            may_touch: false,
            xshape: [0.0; NM],
            thump: 0.0,
            thump_k: 0.0,
            nz_a: 0.5,
            nz_lp: 0.0,
            nz_hp: 0.0,
            kappa: 0.0,
            tm: 1.0,
            tick: 0,
            released: true,
            rel_d: 1.0,
            choked: false,
            c: Ctl::read(&Params::new()),
            string: 0,
            nstr: 4,
            open: 28.0,
            pitch: 28.0,
            target: 28.0,
            finger: 28.0,
            slide_rate: 0.0,
            b_open: 1.6e-4,
            extra_sig: 0.0,
            extra_sig2: 1.0,
            held_samples: 0,
            rng: Rng(0x6a09_e667),
            gain: 1.0,
        }
    }

    pub fn set_sample_rate(&mut self, sr: f32) {
        self.sr = sr.max(8000.0);
    }

    pub fn reset(&mut self) {
        self.silence();
    }

    fn silence(&mut self) {
        self.n = 0;
        self.n_live = 0;
        self.hr = [0.0; NM];
        self.hi = [0.0; NM];
        self.vr = [0.0; NM];
        self.vi = [0.0; NM];
        self.thump = 0.0;
        self.nz_lp = 0.0;
        self.nz_hp = 0.0;
        self.released = true;
    }

    pub fn is_quiet(&self) -> bool {
        self.n_live == 0 && self.thump < 1e-6
    }

    /// The string this voice is sounding on (while it sounds).
    pub fn string(&self) -> Option<usize> {
        if self.n_live > 0 { Some(self.string) } else { None }
    }

    /// Held (not released) for this many samples.
    pub fn held(&self) -> Option<u32> {
        if !self.released && self.n_live > 0 { Some(self.held_samples) } else { None }
    }

    /// A new note on the same string: the finger landing on it stops the old vibration (~8 ms).
    pub fn choke(&mut self) {
        self.released = true;
        self.choked = true;
        self.rel_d = (-6.91 / (0.008 * self.sr)).exp();
    }

    pub fn release(&mut self) {
        if !self.released {
            self.released = true;
            // the fretting finger lifts and the hands lie on the string: ~70 ms to silence
            // (an open string is muted by the plucking hand, a touch slower)
            let open = (self.pitch - self.open).abs() < 0.3 && !self.c.fretless;
            let t = if open { 0.11 } else { 0.07 };
            self.rel_d = (-6.91 / (t * self.sr)).exp();
            // the finger leaving the string: a whisper of string noise
            self.thump = self.thump.max(0.004 * (0.3 + self.c.noise));
            self.thump_k = (-1.0 / (0.010 * self.sr)).exp();
        }
    }

    /// Everything that depends on the sounding length: mode frequencies and losses, the pickups'
    /// relative positions, the frets between the finger and the bridge.
    fn geometry(&mut self) {
        let c = self.c;
        let sr = self.sr;
        let f0 = midi_hz(self.pitch);
        let fret = (self.pitch - self.open).max(0.0);
        let lr = 2f32.powf(-fret / 12.0); // vibrating length / scale length
        let b = self.b_open / (lr * lr);
        let norm = (1.0 + b).sqrt();
        let fl = (0.45 * sr).min(7000.0 + 5000.0 * c.round);
        // Losses: fundamental T60 and the high-frequency loss (T60 at 1 kHz).
        let open = fret < 0.3 && !c.fretless;
        let t1 = (3.0 + 10.0 * c.sustain) * (41.2 / f0).powf(0.3) * if open { 1.5 } else { 1.0 } * if c.fretless { 0.8 } else { 1.0 };
        let bright = c.round * (1.0 - 0.75 * c.age) + 0.12;
        let t1k = (0.3 + 2.6 * bright) * (0.6 + 0.8 * c.sustain);
        let sig0 = 6.91 / t1 + self.extra_sig;
        let sig2 = (6.91 / t1k - 6.91 / t1).max(0.0) / 1.0e6 * self.extra_sig2;
        // pickups
        let (pos, wts, hb) = coils(c.pickup, self.string, self.nstr);
        let ap = 0.010 + 0.022 * c.aperture; // magnetic window, fraction of scale
        let gb = if c.pickup == 1 { [(2.0 * (1.0 - c.blend)).min(1.0), (2.0 * c.blend).min(1.0)] } else { [1.0, 0.0] };
        for j in 0..NP {
            self.pk_g[j] = wts[j] * gb[j];
            self.pk_on[j] = self.pk_g[j] > 1e-3;
        }
        self.pk_hb = hb > 0.0;
        // frets (or the board) between the finger and the bridge
        let mut cx = [0.0f32; NC];
        let mut nc = 0;
        if c.fretless {
            let h = 0.15 + 1.2 * c.action;
            for &x in &[0.985f32, 0.96, 0.92, 0.85, 0.74] {
                cx[nc] = x;
                self.cgap[nc] = h * (1.0 - x);
                nc += 1;
            }
            self.k_contact = 0.18;
            self.board_loss = 0.0005;
        } else {
            let h = 0.25 + 2.2 * c.action;
            let fi = fret.round();
            for &j in &[1.0f32, 2.0, 4.0, 7.0, 12.0] {
                if fi + j <= 21.0 {
                    let x = 2f32.powf(-j / 12.0);
                    cx[nc] = x;
                    // a little neck relief: the frets mid-neck sit a touch lower
                    self.cgap[nc] = h * (1.0 - x) + 0.02 * (PI * (1.0 - x)).sin();
                    nc += 1;
                }
            }
            self.k_contact = 0.5;
            self.board_loss = 0.0;
        }
        self.nc = nc;
        self.min_gap = self.cgap[..nc].iter().cloned().fold(f32::MAX, f32::min);
        // the polarizations sit a hair either side of the nominal pitch
        let (dn_h, dn_v) = (0.9996f32, 1.0004f32);
        for k in 0..self.n {
            let m = (k + 1) as f32;
            let f = m * f0 * (1.0 + b * m * m).sqrt() / norm;
            if f > fl {
                self.w0[k] = 0.0;
                self.dh[k] = 0.0;
                self.dv[k] = 0.0;
                self.hr[k] = 0.0;
                self.hi[k] = 0.0;
                self.vr[k] = 0.0;
                self.vi[k] = 0.0;
                continue;
            }
            let w = TAU * f / sr;
            self.w0[k] = w;
            let mut dead = 0.0;
            for &(fc, bw, g) in NECK.iter() {
                let d = (f - fc) / bw;
                dead += g / (1.0 + d * d);
            }
            let sig = sig0 + sig2 * f * f + c.deadspot * 5.0 * dead;
            self.dh[k] = (-sig / sr).exp();
            self.dv[k] = (-sig * 1.25 / sr).exp();
            let wt = w * self.tm;
            self.ch[k] = (wt * dn_h).cos();
            self.sh[k] = (wt * dn_h).sin();
            self.cv[k] = (wt * dn_v).cos();
            self.sv[k] = (wt * dn_v).sin();
            self.m2[k] = m * m;
            for j in 0..NP {
                if !self.pk_on[j] {
                    continue;
                }
                let x = pos[j] / lr;
                let win = sinc(PI * m * ap / lr * 0.5);
                if self.pk_hb {
                    let d = hb / lr;
                    self.pk[j][k] = (PI * m * (x - d)).sin() * win;
                    self.pk2[j][k] = (PI * m * (x + d)).sin() * win;
                } else {
                    self.pk[j][k] = (PI * m * x).sin() * win;
                }
            }
            for (j, &x) in cx[..nc].iter().enumerate() {
                self.cshape[j][k] = (PI * m * x).sin();
            }
        }
    }

    /// Pluck (or slap, or pop) `midi` at `velocity` 0…1.
    pub fn trigger(&mut self, midi: f32, velocity: f32, p: &Params, seed: u32) {
        let c = Ctl::read(p);
        self.c = c;
        self.rng = Rng(seed | 1);
        let opens = tuning(p.get(GRAVIS_BASE + GV_TUNING));
        self.nstr = opens.len();
        self.string = string_for(midi, p);
        self.open = opens[self.string];
        // fretless intonation: the finger lands within a few cents
        let into = if c.fretless { 0.04 * self.rng.bipolar() } else { 0.0 };
        self.pitch = midi + into;
        self.target = self.pitch;
        self.finger = self.pitch;
        self.slide_rate = 0.0;
        // Inharmonicity of the open string: the thick low strings are stiffest; flatwounds stiffer.
        let fo = midi_hz(self.open);
        self.b_open = 1.6e-4 * (41.2 / fo).powf(0.8) * (1.0 + 0.25 * (1.0 - c.round));
        let vs = c.vel_sens;
        let v = ((1.0 - vs) * 0.72 + vs * velocity.clamp(0.0, 1.0)).clamp(0.02, 1.0);
        let kind = match c.tech {
            1 => Kind::Pick,
            2 => {
                if self.string + 2 >= self.nstr { Kind::Pop } else { Kind::Thumb }
            }
            3 => Kind::Thumb,
            _ => Kind::Finger,
        };
        // ghost (dead) notes and palm mute are extra losses on the string
        let ghost = velocity < c.ghost * 0.32;
        self.extra_sig = 16.0 * c.mute + if ghost { 55.0 } else { 0.0 };
        self.extra_sig2 = 1.0 + 7.0 * c.mute + if ghost { 6.0 } else { 0.0 };
        self.tm = 1.0;
        self.tick = 0;
        self.n = NM;
        self.hr = [0.0; NM];
        self.hi = [0.0; NM];
        self.vr = [0.0; NM];
        self.vi = [0.0; NM];
        self.geometry();
        self.pole = 3.2 - 2.1 * c.height;
        self.flux_prev = [0.0; NP * 2];
        let fret = (self.pitch - self.open).max(0.0);
        let lr = 2f32.powf(-fret / 12.0);
        let f0 = midi_hz(self.pitch);
        // where and how the string is set going
        let (x_abs, width, roll, gain, vert, sign) = match kind {
            Kind::Finger => {
                let x = 0.075 + 0.20 * c.pluck_pos;
                (x, 0.012 + 0.03 * c.finger, 0.0003 + 0.0012 * c.finger + 0.0008 * c.mute, 1.0, 0.38, -1.0)
            }
            Kind::Pick => (0.06 + 0.18 * c.pluck_pos, 0.003, 0.00008 + 0.0002 * c.finger + 0.0005 * c.mute, 0.45, 0.3, -1.0),
            // the thumb comes down over the end of the fingerboard
            Kind::Thumb => (0.30, 0.03, 0.00022, 0.62, 0.85, -1.0),
            // the popping finger hooks the string near the end of the board and pulls it up
            Kind::Pop => (0.29, 0.012, 0.00006, 0.7, 0.88, 1.0),
        };
        let xp = (x_abs / lr).clamp(0.02, 0.5);
        let amp = v * gain * if ghost { 0.45 } else { 1.0 };
        let mut energy = 0.0f32;
        let mut n = 0;
        for k in 0..self.n {
            if self.w0[k] <= 0.0 {
                continue;
            }
            let m = (k + 1) as f32;
            let f = self.w0[k] * self.sr / TAU;
            let fw = PI * m * width / lr * 0.5;
            let fing = sinc(fw);
            let slow = 1.0 / (1.0 + (TAU * f * roll).powi(2)).sqrt();
            let fast = 1.0 / (1.0 + (TAU * f * roll / 6.0).powi(2)).sqrt();
            let soft = 0.78 * slow + 0.22 * fast;
            self.xshape[k] = (PI * m * xp).sin() / m;
            if kind == Kind::Thumb {
                // a strike: the string starts straight, moving toward the board
                let a = amp * 1.1 * (PI * m * xp).sin() / (m * PI) * 2.0 * fing * soft;
                self.vr[k] = sign * vert * a;
                self.hr[k] = (1.0 - vert) * a * if (k & 1) == 0 { 1.0 } else { -1.0 } * 0.5;
                energy += (m * a).powi(2);
            } else {
                let shape = 2.0 * (PI * m * xp).sin() / (m * m * PI * PI * xp * (1.0 - xp));
                let a = amp * shape * fing * soft;
                let ph = TAU * f * roll * 0.5;
                self.hr[k] = a * (1.0 - vert) * ph.sin();
                self.hi[k] = a * (1.0 - vert) * ph.cos();
                self.vr[k] = sign * a * vert * ph.sin();
                self.vi[k] = sign * a * vert * ph.cos();
                energy += (m * a).powi(2);
            }
            n = k + 1;
        }
        self.n = n;
        self.n_live = n;
        self.may_touch = true;
        self.prime_flux();
        // tension modulation: a hard slap or pop goes audibly sharp and settles
        let tmod = match kind {
            Kind::Thumb | Kind::Pop => 0.016,
            Kind::Pick => 0.006,
            Kind::Finger => 0.004,
        };
        self.kappa = tmod / energy.max(1e-9) * v * v;
        // the attack's grit (flesh, pick edge, thumb on the string) is a force into the string
        let (nz, t_nz, fc) = match kind {
            Kind::Finger => (0.010, 0.004, 900.0 + 1200.0 * (1.0 - c.finger)),
            Kind::Pick => (0.05, 0.003, 4200.0),
            Kind::Thumb => (0.06, 0.006, 2500.0),
            Kind::Pop => (0.05, 0.003, 3800.0),
        };
        self.thump = nz * v * (0.4 + 1.2 * c.noise) * if ghost { 2.0 } else { 1.0 };
        self.thump_k = (-1.0 / (t_nz * self.sr)).exp();
        self.nz_a = 1.0 - (-TAU * fc / self.sr).exp();
        self.released = false;
        self.choked = false;
        self.rel_d = 1.0;
        self.held_samples = 0;
        let _ = f0;
        self.gain = 1.0;
    }

    /// Hammer-on, pull-off or slide to `midi` on the sounding string.
    /// False when the note can't be reached on this string (below its open pitch).
    pub fn slur(&mut self, midi: f32, velocity: f32) -> bool {
        if self.n_live == 0 || midi < self.open - 0.01 {
            return false;
        }
        let up = midi > self.pitch;
        self.target = midi;
        self.released = false;
        self.rel_d = 1.0;
        self.held_samples = 0;
        let v = velocity.clamp(0.0, 1.0);
        if self.c.slide < 0.04 {
            self.pitch = midi;
            self.slide_rate = 0.0;
            self.geometry();
            self.prime_flux();
            // hammer: the finger strikes the string onto the new fret; pull: it plucks as it leaves
            let fret = (self.pitch - self.open).max(0.0);
            let lr = 2f32.powf(-fret / 12.0);
            let x = (0.05 / lr).min(0.2);
            for k in 0..self.n_live {
                if self.w0[k] <= 0.0 {
                    continue;
                }
                let m = (k + 1) as f32;
                let s = (PI * m * (1.0 - x)).sin() / m;
                if up {
                    self.vr[k] -= 0.06 * v * s;
                } else {
                    self.vi[k] -= 0.10 * v * s / m;
                    self.hi[k] += 0.12 * v * s / m;
                }
            }
            self.thump = self.thump.max(0.012 * v * (0.4 + self.c.noise));
            self.thump_k = (-1.0 / (0.003 * self.sr)).exp();
        } else {
            // semitones per sample
            let t = 0.03 + 0.3 * self.c.slide;
            self.finger = self.pitch;
            self.slide_rate = (midi - self.pitch).abs() / (t * self.sr);
        }
        true
    }

    /// Set each coil's flux memory from where the string is now, so a pluck (the string pulled
    /// slowly, then let go) or a change of vibrating length doesn't read as a jump in flux.
    fn prime_flux(&mut self) {
        for j in 0..NP {
            if !self.pk_on[j] {
                continue;
            }
            let (mut yv, mut yh, mut yv2, mut yh2) = (0.0f32, 0.0f32, 0.0f32, 0.0f32);
            for k in 0..self.n {
                yv += self.pk[j][k] * self.vi[k];
                yh += self.pk[j][k] * self.hi[k];
                if self.pk_hb {
                    yv2 += self.pk2[j][k] * self.vi[k];
                    yh2 += self.pk2[j][k] * self.hi[k];
                }
            }
            self.flux_prev[2 * j] = self.flux(yv, yh);
            self.flux_prev[2 * j + 1] = self.flux(yv2, yh2);
        }
    }

    #[inline]
    fn flux(&self, yv: f32, yh: f32) -> f32 {
        // the string's steel in the pole's field: 1/r², r from the pole to the string
        let d = self.pole;
        let r = (d + yv).max(0.25 * d);
        let r2 = r * r + 0.35 * yh * yh;
        d * d / r2 - 1.0
    }

    /// One sample of pickup EMF (before the circuit).
    #[inline]
    pub fn render(&mut self) -> f32 {
        if self.n == 0 {
            return 0.0;
        }
        if self.tick % 64 == 0 {
            if self.housekeeping() {
                return 0.0;
            }
        }
        self.tick = self.tick.wrapping_add(1);
        self.held_samples = self.held_samples.saturating_add(1);
        let n = self.n_live;
        let damp = if self.released { self.rel_d } else { 1.0 };
        let mut yv = [0.0f32; NP];
        let mut yh = [0.0f32; NP];
        let mut yv2 = [0.0f32; NP];
        let mut yh2 = [0.0f32; NP];
        // attack grit: filtered noise pushed into the string at the pluck point
        let mut nz = 0.0f32;
        if self.thump > 1e-6 {
            let w = self.rng.bipolar();
            self.nz_lp += self.nz_a * (w - self.nz_lp);
            let hp = self.nz_lp - self.nz_hp;
            self.nz_hp += 0.05 * hp;
            nz = hp * self.thump;
            self.thump *= self.thump_k;
        }
        let hb = self.pk_hb;
        let (p0, p1) = (self.pk_on[0], self.pk_on[1]);
        for k in 0..n {
            let (r, i) = (self.hr[k], self.hi[k]);
            let d = self.dh[k] * damp;
            let nh = (r * self.sh[k] + i * self.ch[k]) * d;
            self.hr[k] = (r * self.ch[k] - i * self.sh[k]) * d;
            self.hi[k] = nh;
            let (r, i) = (self.vr[k], self.vi[k]);
            let d = self.dv[k] * damp;
            let nv = (r * self.sv[k] + i * self.cv[k]) * d;
            self.vr[k] = (r * self.cv[k] - i * self.sv[k]) * d;
            self.vi[k] = nv;
            if p0 {
                yv[0] += self.pk[0][k] * nv;
                yh[0] += self.pk[0][k] * nh;
                if hb {
                    yv2[0] += self.pk2[0][k] * nv;
                    yh2[0] += self.pk2[0][k] * nh;
                }
            }
            if p1 {
                yv[1] += self.pk[1][k] * nv;
                yh[1] += self.pk[1][k] * nh;
            }
        }
        if nz != 0.0 {
            for k in 0..n {
                self.vr[k] += nz * self.xshape[k];
                self.hr[k] += 0.5 * nz * self.xshape[k];
            }
        }
        // the frets push back where the string would pass into them
        if self.may_touch && self.nc > 0 {
            let mut yc = [0.0f32; NC];
            let nc = self.nc;
            for k in 0..n {
                let v = self.vi[k];
                for j in 0..nc {
                    yc[j] += self.cshape[j][k] * v;
                }
            }
            // frets in contact share the correction (their pushes overlap in the low modes)
            let touching = (0..nc).filter(|&j| -self.cgap[j] - yc[j] > 0.0).count().max(1) as f32;
            for j in 0..nc {
                let gap = self.cgap[j];
                let pen = -gap - yc[j];
                let prev = self.cpen[j];
                self.cpen[j] = pen;
                if pen > 0.0 {
                    // Hunt–Crossley: the fret pushes hard while the string drives into it and
                    // gives little back as it leaves — the contact loses energy, it never adds it
                    let back = if pen >= prev { 1.0 } else { 0.35 };
                    let f = back * (self.k_contact * pen * (pen / gap.max(1e-4)).sqrt()).min(0.5 * pen);
                    let mut norm = 0.0f32;
                    for k in 0..n {
                        norm += self.cshape[j][k] * self.cshape[j][k] * self.sv[k];
                    }
                    let g = f / (norm.max(1e-6) * touching);
                    let loss = 1.0 - self.board_loss;
                    for k in 0..n {
                        self.vr[k] = (self.vr[k] + g * self.cshape[j][k]) * loss;
                    }
                }
            }
        }
        // flux at each coil → EMF
        let mut emf = 0.0f32;
        for j in 0..NP {
            if !self.pk_on[j] {
                continue;
            }
            let phi = self.flux(yv[j], yh[j]);
            emf += self.pk_g[j] * (phi - self.flux_prev[2 * j]);
            self.flux_prev[2 * j] = phi;
            if hb {
                let phi2 = self.flux(yv2[j], yh2[j]);
                emf += self.pk_g[j] * (phi2 - self.flux_prev[2 * j + 1]);
                self.flux_prev[2 * j + 1] = phi2;
            }
        }
        // coils in parallel: the Thévenin source is their weighted mean
        emf * self.gain / (self.pk_g[0] + self.pk_g[1]).max(1e-3)
    }

    /// Block housekeeping; true when the voice has gone silent.
    fn housekeeping(&mut self) -> bool {
        let mut e = 0.0f32;
        let mut reach = 0.0f32;
        let mut live = 0;
        for k in 0..self.n_live {
            let a = self.hr[k] * self.hr[k] + self.hi[k] * self.hi[k] + self.vr[k] * self.vr[k] + self.vi[k] * self.vi[k];
            if a < 1e-18 {
                self.hr[k] = 0.0;
                self.hi[k] = 0.0;
                self.vr[k] = 0.0;
                self.vi[k] = 0.0;
            } else {
                live = k + 1;
                e += self.m2[k] * a;
                reach += (self.vr[k] * self.vr[k] + self.vi[k] * self.vi[k]).sqrt();
            }
        }
        self.n_live = live;
        self.may_touch = reach > self.min_gap;
        for v in [&mut self.nz_lp, &mut self.nz_hp] {
            if v.abs() < 1e-15 {
                *v = 0.0;
            }
        }
        if self.thump < 1e-6 {
            self.thump = 0.0;
        }
        if live == 0 && self.thump == 0.0 {
            self.silence();
            return true;
        }
        // a slide moves the finger: fretted, the string stops on the fret just past the finger, so
        // the pitch steps fret by fret; fretless, it glides with the finger
        let mut retune = false;
        if self.slide_rate > 0.0 {
            let step = self.slide_rate * 64.0;
            let d = self.target - self.finger;
            self.finger = if d.abs() <= step { self.target } else { self.finger + step * d.signum() };
            let done = (self.finger - self.target).abs() < 1e-5;
            let sounding = if done || self.c.fretless { self.finger } else { self.open + (self.finger - self.open - 1e-3).ceil() };
            if (sounding - self.pitch).abs() > 1e-4 {
                if !self.c.fretless {
                    // crossing a fret: a tiny click of the string over the wire
                    self.thump = self.thump.max(0.003 * (0.3 + self.c.noise));
                    self.thump_k = (-1.0 / (0.002 * self.sr)).exp();
                }
                self.pitch = sounding;
                retune = true;
            }
            if done {
                self.slide_rate = 0.0;
            }
        }
        // tension modulation: re-tune only while the stretch still moves the pitch
        let tm = (1.0 + self.kappa * e).sqrt();
        if retune {
            self.tm = tm;
            self.geometry();
            self.prime_flux();
        } else if (tm - self.tm).abs() > 2e-5 {
            self.tm = tm;
            for k in 0..self.n_live {
                let w = self.w0[k] * tm;
                self.ch[k] = (w * 0.9996).cos();
                self.sh[k] = (w * 0.9996).sin();
                self.cv[k] = (w * 1.0004).cos();
                self.sv[k] = (w * 1.0004).sin();
            }
        }
        false
    }
}

// ── the rack: circuit, preamp, compressor, drive, amp, cabinet ─────────────────────────────────

#[derive(Clone, Copy, Default)]
struct Bq {
    b0: f32,
    b1: f32,
    b2: f32,
    a1: f32,
    a2: f32,
    z1: f32,
    z2: f32,
}

impl Bq {
    fn from(b0: f32, b1: f32, b2: f32, a0: f32, a1: f32, a2: f32) -> Self {
        Bq { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0, z1: 0.0, z2: 0.0 }
    }
    fn lowpass(f: f32, q: f32, sr: f32) -> Self {
        let w = TAU * (f / sr).min(0.49);
        let (s, c) = w.sin_cos();
        let al = s / (2.0 * q);
        Self::from((1.0 - c) / 2.0, 1.0 - c, (1.0 - c) / 2.0, 1.0 + al, -2.0 * c, 1.0 - al)
    }
    fn highpass(f: f32, q: f32, sr: f32) -> Self {
        let w = TAU * (f / sr).min(0.49);
        let (s, c) = w.sin_cos();
        let al = s / (2.0 * q);
        Self::from((1.0 + c) / 2.0, -(1.0 + c), (1.0 + c) / 2.0, 1.0 + al, -2.0 * c, 1.0 - al)
    }
    fn peak(f: f32, q: f32, db: f32, sr: f32) -> Self {
        let a = 10f32.powf(db / 40.0);
        let w = TAU * (f / sr).min(0.49);
        let (s, c) = w.sin_cos();
        let al = s / (2.0 * q);
        Self::from(1.0 + al * a, -2.0 * c, 1.0 - al * a, 1.0 + al / a, -2.0 * c, 1.0 - al / a)
    }
    fn shelf(f: f32, db: f32, high: bool, sr: f32) -> Self {
        let a = 10f32.powf(db / 40.0);
        let w = TAU * (f / sr).min(0.49);
        let (s, c) = w.sin_cos();
        let al = s / 2.0 * 2f32.sqrt();
        let sa = 2.0 * a.sqrt() * al;
        if high {
            Self::from(
                a * ((a + 1.0) + (a - 1.0) * c + sa),
                -2.0 * a * ((a - 1.0) + (a + 1.0) * c),
                a * ((a + 1.0) + (a - 1.0) * c - sa),
                (a + 1.0) - (a - 1.0) * c + sa,
                2.0 * ((a - 1.0) - (a + 1.0) * c),
                (a + 1.0) - (a - 1.0) * c - sa,
            )
        } else {
            Self::from(
                a * ((a + 1.0) - (a - 1.0) * c + sa),
                2.0 * a * ((a - 1.0) - (a + 1.0) * c),
                a * ((a + 1.0) - (a - 1.0) * c - sa),
                (a + 1.0) + (a - 1.0) * c + sa,
                -2.0 * ((a - 1.0) + (a + 1.0) * c),
                (a + 1.0) + (a - 1.0) * c - sa,
            )
        }
    }
    /// Keep the state, take new coefficients.
    fn set(&mut self, o: Bq) {
        let (z1, z2) = (self.z1, self.z2);
        *self = o;
        self.z1 = z1;
        self.z2 = z2;
    }
    #[inline]
    fn tick(&mut self, x: f32) -> f32 {
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        y
    }
    fn flush(&mut self) {
        if self.z1.abs() < 1e-20 {
            self.z1 = 0.0;
        }
        if self.z2.abs() < 1e-20 {
            self.z2 = 0.0;
        }
    }
    fn reset(&mut self) {
        self.z1 = 0.0;
        self.z2 = 0.0;
    }
}

/// tanh with first-order antiderivative anti-aliasing (the waveshaper's own aliasing, cut ~20 dB).
#[derive(Clone, Copy, Default)]
struct Adaa {
    x1: f64,
    f1: f64,
}
impl Adaa {
    #[inline]
    fn lcosh(x: f64) -> f64 {
        let a = x.abs();
        a + (-2.0 * a).exp().ln_1p() - std::f64::consts::LN_2
    }
    #[inline]
    fn tick(&mut self, x: f32) -> f32 {
        let x = x as f64;
        let f = Self::lcosh(x);
        let d = x - self.x1;
        let y = if d.abs() < 1e-5 { (0.5 * (x + self.x1)).tanh() } else { (f - self.f1) / d };
        self.x1 = x;
        self.f1 = f;
        y as f32
    }
}

/// The pickup coil and its load as a state-space RLC network (trapezoidal rule, f64):
/// e → R_coil → L → node v; at v: C (coil + cable), R_load (volume pot ∥ amp input), and the tone
/// pot R_t in series with C_t.
#[derive(Clone, Copy, Default)]
struct Circuit {
    m: [[f64; 3]; 3],
    nb: [f64; 3],
    x: [f64; 3],
    e1: f64,
}

impl Circuit {
    fn design(r: f64, l: f64, c: f64, rl: f64, rt: f64, ct: f64, sr: f64) -> Self {
        let gl = 1.0 / rl;
        let gt = if rt.is_finite() { 1.0 / rt } else { 0.0 };
        let a = [[-r / l, -1.0 / l, 0.0], [1.0 / c, -(gl + gt) / c, gt / c], [0.0, gt / ct, -gt / ct]];
        let b = [1.0 / l, 0.0, 0.0];
        let h = 1.0 / sr;
        let mut lhs = [[0.0f64; 3]; 3];
        let mut rhs = [[0.0f64; 3]; 3];
        for i in 0..3 {
            for j in 0..3 {
                let id = if i == j { 1.0 } else { 0.0 };
                lhs[i][j] = id - 0.5 * h * a[i][j];
                rhs[i][j] = id + 0.5 * h * a[i][j];
            }
        }
        let inv = inv3(lhs);
        let mut m = [[0.0; 3]; 3];
        let mut nb = [0.0; 3];
        for i in 0..3 {
            for j in 0..3 {
                for k in 0..3 {
                    m[i][j] += inv[i][k] * rhs[k][j];
                }
            }
            for k in 0..3 {
                nb[i] += inv[i][k] * b[k] * 0.5 * h;
            }
        }
        Circuit { m, nb, x: [0.0; 3], e1: 0.0 }
    }
    fn set(&mut self, o: Circuit) {
        self.m = o.m;
        self.nb = o.nb;
    }
    #[inline]
    fn tick(&mut self, e: f32) -> f32 {
        let e = e as f64;
        let s = e + self.e1;
        self.e1 = e;
        let x = self.x;
        let m = &self.m;
        self.x = [
            m[0][0] * x[0] + m[0][1] * x[1] + m[0][2] * x[2] + self.nb[0] * s,
            m[1][0] * x[0] + m[1][1] * x[1] + m[1][2] * x[2] + self.nb[1] * s,
            m[2][0] * x[0] + m[2][1] * x[1] + m[2][2] * x[2] + self.nb[2] * s,
        ];
        self.x[1] as f32
    }
    fn flush(&mut self) {
        for v in self.x.iter_mut() {
            if v.abs() < 1e-30 {
                *v = 0.0;
            }
        }
        if self.e1.abs() < 1e-30 {
            self.e1 = 0.0;
        }
    }
    fn reset(&mut self) {
        self.x = [0.0; 3];
        self.e1 = 0.0;
    }
}

fn inv3(a: [[f64; 3]; 3]) -> [[f64; 3]; 3] {
    let det = a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0])
        + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);
    let d = 1.0 / det;
    [
        [
            (a[1][1] * a[2][2] - a[1][2] * a[2][1]) * d,
            (a[0][2] * a[2][1] - a[0][1] * a[2][2]) * d,
            (a[0][1] * a[1][2] - a[0][2] * a[1][1]) * d,
        ],
        [
            (a[1][2] * a[2][0] - a[1][0] * a[2][2]) * d,
            (a[0][0] * a[2][2] - a[0][2] * a[2][0]) * d,
            (a[0][2] * a[1][0] - a[0][0] * a[1][2]) * d,
        ],
        [
            (a[1][0] * a[2][1] - a[1][1] * a[2][0]) * d,
            (a[0][1] * a[2][0] - a[0][0] * a[2][1]) * d,
            (a[0][0] * a[1][1] - a[0][1] * a[1][0]) * d,
        ],
    ]
}

/// The circuit's component values for a pickup choice, tone pot and preamp.
fn circuit_for(pickup: u32, blend: f32, tone: f32, active: bool, sr: f32) -> Circuit {
    // (R_coil Ω, L H): split single coil; one single coil; humbucker (two coils in series)
    let (mut r, mut l) = match pickup {
        0 => (10_500.0f64, 6.2f64),
        1 => (7_600.0, 3.4),
        _ => (12_800.0, 7.6),
    };
    if pickup == 1 {
        // both coils up: in parallel the coil impedance halves
        let both = 1.0 - (2.0 * (blend as f64 - 0.5)).abs();
        let k = 1.0 - 0.5 * both;
        r *= k;
        l *= k;
    }
    let (c, rl, rt, ct) = if active {
        // onboard preamp: short wire, megohm input, tone done in the preamp
        (180e-12, 1.0e6, f64::INFINITY, 47e-9)
    } else {
        // 250k volume pot ∥ 1M amp input, 600 pF of cable; audio-taper tone pot into 47 nF
        let t = tone.clamp(0.0, 1.0) as f64;
        (720e-12, 200e3, 250e3 * t * t + 400.0, 47e-9)
    };
    Circuit::design(r, l, c, rl, rt, ct, sr as f64)
}

pub struct GravisRack {
    sr: f32,
    key: u64,
    circuit: Circuit,
    pre_lo: Bq,
    pre_mid: Bq,
    pre_hi: Bq,
    pre_gain: f32,
    eq_on: bool,
    comp_env: f32,
    comp_gr: f32,
    drv_split: Bq,
    drv_lo: Bq,
    drv_post: Bq,
    drv_pre: Bq,
    drv_sat: Adaa,
    amp_in: Bq,
    amp_sat: Adaa,
    amp_lo: Bq,
    amp_mid: Bq,
    amp_hi: Bq,
    sag: f32,
    cab: [Bq; 5],
    dc: Bq,
}

impl GravisRack {
    pub fn new(sr: f32) -> Self {
        let sr = sr.max(8000.0);
        GravisRack {
            sr,
            key: u64::MAX,
            circuit: Circuit::default(),
            pre_lo: Bq::default(),
            pre_mid: Bq::default(),
            pre_hi: Bq::default(),
            pre_gain: 1.0,
            eq_on: false,
            comp_env: 0.0,
            comp_gr: 1.0,
            drv_split: Bq::default(),
            drv_lo: Bq::default(),
            drv_post: Bq::default(),
            drv_pre: Bq::default(),
            drv_sat: Adaa::default(),
            amp_in: Bq::default(),
            amp_sat: Adaa::default(),
            amp_lo: Bq::default(),
            amp_mid: Bq::default(),
            amp_hi: Bq::default(),
            sag: 0.0,
            cab: [Bq::default(); 5],
            dc: Bq::default(),
        }
    }

    pub fn active(p: &Params) -> bool {
        p.get(GRAVIS_BASE + GV_ENABLE) > 0.5
    }

    pub fn clear(&mut self) {
        self.circuit.reset();
        for b in self.all_bq() {
            b.reset();
        }
        self.comp_env = 0.0;
        self.comp_gr = 1.0;
        self.drv_sat = Adaa::default();
        self.amp_sat = Adaa::default();
        self.sag = 0.0;
    }

    fn all_bq(&mut self) -> [&mut Bq; 17] {
        let [c0, c1, c2, c3, c4] = &mut self.cab;
        [
            &mut self.pre_lo,
            &mut self.pre_mid,
            &mut self.pre_hi,
            &mut self.drv_split,
            &mut self.drv_lo,
            &mut self.drv_post,
            &mut self.drv_pre,
            &mut self.amp_in,
            &mut self.amp_lo,
            &mut self.amp_mid,
            &mut self.amp_hi,
            &mut self.dc,
            c0,
            c1,
            c2,
            c3,
            c4,
        ]
    }

    fn design(&mut self, p: &Params) {
        let g = |o: u32| p.get(GRAVIS_BASE + o);
        let u = |o: u32| g(o).clamp(0.0, 1.0);
        // FNV-1a over every parameter the design reads (quantized to 1/256), so no change is lost
        // to a packed key running out of bits — the cabinet and amp type used to fall off the end.
        let mut key: u64 = 0xcbf2_9ce4_8422_2325;
        for o in [GV_PICKUP, GV_PICKUP_BLEND, GV_TONE, GV_PREAMP, GV_EQ_BASS, GV_EQ_MID, GV_EQ_MID_FREQ, GV_EQ_TREBLE, GV_AMP_TONE, GV_CAB, GV_AMP_TYPE] {
            key = (key ^ (g(o) * 256.0).round() as i64 as u64).wrapping_mul(0x0000_0100_0000_01b3);
        }
        if key == self.key {
            return;
        }
        self.key = key;
        let sr = self.sr;
        let pickup = g(GV_PICKUP).round().clamp(0.0, 2.0) as u32;
        let pre = g(GV_PREAMP).round().clamp(0.0, 2.0) as u32;
        // the humbucker style is always active
        let active = pre > 0 || pickup == 2;
        let c = circuit_for(pickup, u(GV_PICKUP_BLEND), u(GV_TONE), active, sr);
        self.circuit.set(c);
        self.eq_on = active;
        let db = |v: f32, r: f32| (v - 0.5) * 2.0 * r;
        self.pre_lo.set(Bq::shelf(45.0, db(u(GV_EQ_BASS), 15.0), false, sr));
        self.pre_hi.set(Bq::shelf(if pre == 1 { 4200.0 } else { 5500.0 }, db(u(GV_EQ_TREBLE), 15.0), true, sr));
        let mf = 220.0 * 2f32.powf(u(GV_EQ_MID_FREQ) * 3.2); // 220 Hz … 2 kHz
        let mid_db = if pre == 2 || (pickup == 2 && pre != 1) { db(u(GV_EQ_MID), 12.0) } else { 0.0 };
        self.pre_mid.set(Bq::peak(mf, 0.9, mid_db, sr));
        // output trims so the three pickup styles land within a few dB (as real basses do)
        let trim = match pickup {
            0 => 2.0,
            1 => 1.25,
            _ => 0.5,
        };
        self.pre_gain = trim * if active { 1.6 } else { 1.0 };
        // drive pedal: a band split so the lows stay clean
        self.drv_split.set(Bq::highpass(180.0, 0.6, sr));
        self.drv_lo.set(Bq::lowpass(180.0, 0.6, sr));
        self.drv_pre.set(Bq::peak(900.0, 0.7, 6.0, sr));
        self.drv_post.set(Bq::lowpass(3600.0, 0.7, sr));
        // amp: tone stack after the preamp tube (or op-amp)
        let tone = u(GV_AMP_TONE);
        let tube = g(GV_AMP_TYPE) < 0.5;
        self.amp_in.set(Bq::highpass(if tube { 30.0 } else { 25.0 }, 0.707, sr));
        self.amp_lo.set(Bq::shelf(90.0, 2.0 + 3.0 * (1.0 - tone), false, sr));
        // vintage: a warm mid hump; modern: a scoop with growl up top
        self.amp_mid.set(if tone < 0.5 { Bq::peak(650.0, 0.8, 3.0 * (1.0 - 2.0 * tone), sr) } else { Bq::peak(500.0, 0.9, -5.0 * (2.0 * tone - 1.0), sr) });
        self.amp_hi.set(Bq::shelf(2200.0, -4.0 + 8.0 * tone, true, sr));
        // cabinets
        let cab = g(GV_CAB).round().clamp(0.0, 2.0) as u32;
        let spec: [Bq; 5] = match cab {
            // 1×15: deep, round, no real top end
            0 => [
                Bq::highpass(42.0, 1.1, sr),
                Bq::peak(110.0, 1.0, 3.0, sr),
                Bq::peak(850.0, 1.2, -3.0, sr),
                Bq::lowpass(2300.0, 0.8, sr),
                Bq::lowpass(3800.0, 0.7, sr),
            ],
            // 4×10: punchy, tighter low end, presence
            1 => [
                Bq::highpass(55.0, 1.0, sr),
                Bq::peak(95.0, 1.2, 2.0, sr),
                Bq::peak(2600.0, 1.4, 3.5, sr),
                Bq::lowpass(4800.0, 0.8, sr),
                Bq::lowpass(6500.0, 0.7, sr),
            ],
            // 8×10: a fridge of low mids
            _ => [
                Bq::highpass(48.0, 1.3, sr),
                Bq::peak(240.0, 0.9, 3.5, sr),
                Bq::peak(1600.0, 1.3, 2.0, sr),
                Bq::lowpass(4000.0, 0.8, sr),
                Bq::lowpass(5500.0, 0.7, sr),
            ],
        };
        for (b, s) in self.cab.iter_mut().zip(spec.iter()) {
            b.set(*s);
        }
        self.dc.set(Bq::highpass(18.0, 0.707, sr));
    }

    pub fn process(&mut self, out: &mut [[f32; crate::engine::MAX_BLOCK]; crate::spatial::MAX_CHANNELS], frames: usize, nch: usize, p: &Params) {
        let nch = nch.min(crate::spatial::MAX_CHANNELS);
        if nch == 0 {
            return;
        }
        self.design(p);
        let g = |o: u32| p.get(GRAVIS_BASE + o);
        let u = |o: u32| g(o).clamp(0.0, 1.0);
        let sr = self.sr;
        let comp = u(GV_COMP);
        let drive = u(GV_DRIVE);
        let blend = u(GV_BLEND);
        let amp_gain = u(GV_AMP_GAIN);
        let tube = g(GV_AMP_TYPE) < 0.5;
        // compressor: optical-flavoured, faster attack the harder it works
        let thr = 10f32.powf((-6.0 - 24.0 * comp) / 20.0) * 0.5;
        let ratio = 1.0 + 7.0 * comp;
        let att = (-1.0 / (0.004 * sr)).exp();
        let rel = (-1.0 / ((0.08 + 0.25 * comp) * sr)).exp();
        let makeup = 1.0 + 1.4 * comp;
        let dpre = 1.0 + 40.0 * drive * drive;
        let dmix = (drive * 3.0).min(1.0);
        let apre = if tube { 1.5 + 14.0 * amp_gain * amp_gain } else { 1.2 + 9.0 * amp_gain * amp_gain };
        let anorm = 1.0 / apre.powf(0.75);
        let bias: f32 = if tube { 0.18 } else { 0.0 };
        let bias_y = bias.tanh();
        let sag_k = 1.0 - (-1.0 / (0.12 * sr)).exp();
        let do_amp = blend > 0.001;
        for f in 0..frames {
            let x = if nch >= 2 { 0.5 * (out[0][f] + out[1][f]) } else { out[0][f] };
            // the pickup into its load
            let mut y = self.circuit.tick(x * 40.0);
            if self.eq_on {
                y = self.pre_hi.tick(self.pre_mid.tick(self.pre_lo.tick(y)));
            }
            y *= self.pre_gain;
            // compressor
            if comp > 0.001 {
                let a = y.abs();
                self.comp_env = if a > self.comp_env { a + (self.comp_env - a) * att } else { a + (self.comp_env - a) * rel };
                let over = self.comp_env / thr;
                let target = if over > 1.0 { over.powf(1.0 / ratio - 1.0) } else { 1.0 };
                self.comp_gr += (target - self.comp_gr) * 0.02;
                y *= self.comp_gr * makeup;
            }
            let di = y;
            let mut wet = 0.0;
            if do_amp {
                let mut a = y;
                if drive > 0.001 {
                    let hi = self.drv_split.tick(a);
                    let lo = self.drv_lo.tick(a);
                    let d = self.drv_post.tick(self.drv_sat.tick(self.drv_pre.tick(hi) * dpre)) * (0.6 / dpre.powf(0.35));
                    a = lo + (1.0 - dmix) * hi + dmix * d * 1.6;
                }
                // the preamp stage (tube: biased, asymmetric, power-supply sag; solid state: clean
                // headroom then a firmer knee)
                let xin = self.amp_in.tick(a) * apre * (1.0 - 0.25 * self.sag);
                let s = self.amp_sat.tick(xin + bias) - bias_y;
                if tube {
                    self.sag += sag_k * (s.abs() - self.sag);
                }
                let s = s * anorm;
                let s = self.amp_hi.tick(self.amp_mid.tick(self.amp_lo.tick(s)));
                let mut c = s;
                for b in self.cab.iter_mut() {
                    c = b.tick(c);
                }
                wet = c * 1.25;
            }
            let o = self.dc.tick((1.0 - blend) * di + blend * wet);
            if nch >= 2 {
                out[0][f] = o;
                out[1][f] = o;
            } else {
                out[0][f] = o;
            }
        }
        self.circuit.flush();
        for b in self.all_bq() {
            b.flush();
        }
        self.dc.flush();
        if self.comp_env < 1e-20 {
            self.comp_env = 0.0;
        }
        if self.sag < 1e-20 {
            self.sag = 0.0;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::Engine;

    pub(crate) fn engine(set: &[(u32, f32)]) -> Engine {
        let mut e = Engine::new(48000.0);
        e.params.set(VEIL_BASE + V_MIX, 0.0);
        e.set_param(GRAVIS_BASE + GV_ENABLE, 1.0);
        for &(o, v) in set {
            e.set_param(GRAVIS_BASE + o, v);
        }
        e
    }

    fn run(e: &mut Engine, secs: f32) -> Vec<f32> {
        let n = (secs * 48000.0) as usize;
        let mut out = Vec::with_capacity(n);
        let mut pos = 0;
        while pos < n {
            let b = 128.min(n - pos);
            e.render(b);
            let pl = e.scratch_ptr(0);
            for i in 0..b {
                // SAFETY: scratch holds MAX_BLOCK frames; b ≤ 128
                out.push(unsafe { *pl.add(i) });
            }
            pos += b;
        }
        out
    }

    /// Every rack setting must reach the sound when it changes on a running rack — the old packed
    /// design key dropped the cabinet and amp type, so switching them (or a preset that differed only
    /// there) did nothing. Same input, state cleared between passes, so the test is deterministic.
    #[test]
    fn gravis_rack_redesigns_on_every_setting() {
        use crate::engine::MAX_BLOCK;
        use crate::spatial::MAX_CHANNELS;
        let pass = |rack: &mut GravisRack, p: &Params| -> Vec<f32> {
            rack.clear();
            let mut rng = Rng(12345);
            let mut ph = 0.0f32;
            let mut out = Vec::new();
            for _ in 0..40 {
                let mut buf = [[0.0f32; MAX_BLOCK]; MAX_CHANNELS];
                for i in 0..128 {
                    ph = (ph + 55.0 / 48000.0).fract();
                    let x = 0.05 * (2.0 * ph - 1.0) + 0.01 * rng.bipolar();
                    buf[0][i] = x;
                    buf[1][i] = x;
                }
                rack.process(&mut buf, 128, 2, p);
                out.extend_from_slice(&buf[0][..128]);
            }
            out
        };
        let rel = |a: &[f32], b: &[f32]| a.iter().zip(b).map(|(x, y)| (x - y).abs()).sum::<f32>() / a.iter().map(|x| x.abs()).sum::<f32>().max(1e-9);
        let mut p = Params::new();
        for (o, v) in [(GV_ENABLE, 1.0f32), (GV_BLEND, 1.0), (GV_CAB, 2.0), (GV_AMP_TYPE, 0.0), (GV_AMP_GAIN, 0.5)] {
            p.set(GRAVIS_BASE + o, v);
        }
        for (o, v) in [(GV_CAB, 0.0f32), (GV_CAB, 1.0), (GV_AMP_TYPE, 1.0), (GV_AMP_TONE, 0.9), (GV_PREAMP, 2.0), (GV_PICKUP, 2.0), (GV_TONE, 0.1)] {
            let mut rack = GravisRack::new(48000.0);
            let a = pass(&mut rack, &p);
            assert_eq!(rel(&a, &pass(&mut rack, &p)), 0.0, "rack is not deterministic");
            let was = p.get(GRAVIS_BASE + o);
            p.set(GRAVIS_BASE + o, v);
            let changed = rel(&a, &pass(&mut rack, &p));
            p.set(GRAVIS_BASE + o, was);
            assert!(changed > 0.02, "param {o} -> {v} did not change the rack output ({changed:.4})");
        }
    }

    #[test]
    fn gravis_in_tune_across_the_range_and_release_stops() {
        let sr = 48000.0;
        for (tun, notes) in [(0.0f32, &[28.0f32, 33.0, 38.0, 43.0, 47.0, 52.0, 57.0, 64.0][..]), (1.0, &[23.0, 26.0][..]), (2.0, &[26.0][..])] {
            for &pick in &[0.0f32, 1.0, 2.0] {
                for &midi in notes {
                    let mut e = engine(&[(GV_TUNING, tun), (GV_PICKUP, pick), (GV_BLEND, 0.0)]);
                    e.note_on(midi, 0.8, 1, 0);
                    let mut x = run(&mut e, 0.9);
                    e.note_off(1);
                    x.extend(run(&mut e, 0.5));
                    assert!(x.iter().all(|v| v.is_finite()), "midi {midi} not finite");
                    let f = midi_hz(midi);
                    let seg = &x[(0.25 * sr) as usize..(0.8 * sr) as usize];
                    let pf = crate::sax_tests::f0(seg, sr, f * 0.6, f * 1.6).0;
                    let cents = 1200.0 * (pf / f).log2();
                    let peak = x[..(0.9 * sr) as usize].iter().fold(0.0f32, |a, b| a.max(b.abs()));
                    let tail = x[(1.25 * sr) as usize..].iter().fold(0.0f32, |a, b| a.max(b.abs()));
                    eprintln!("tuning {tun} pickup {pick} midi {midi}: {cents:+.1} c, peak {peak:.3}, tail {tail:.5}");
                    assert!(cents.abs() < 10.0, "midi {midi} off by {cents} c");
                    assert!(peak > 0.02 && peak < 1.2, "level {peak}");
                    assert!(tail < peak * 0.01, "release didn't stop midi {midi}");
                }
            }
        }
    }

    #[test]
    fn gravis_techniques_and_rack_stay_finite() {
        for tech in 0..4 {
            for &(fretless, blend, drive, comp, cab, amp) in &[(0.0f32, 0.0f32, 0.0f32, 0.0f32, 0.0f32, 0.0f32), (1.0, 0.6, 0.5, 0.7, 1.0, 1.0), (0.0, 1.0, 1.0, 1.0, 2.0, 0.0)] {
                let mut e = engine(&[
                    (GV_TECHNIQUE, tech as f32),
                    (GV_FRETLESS, fretless),
                    (GV_BLEND, blend),
                    (GV_DRIVE, drive),
                    (GV_COMP, comp),
                    (GV_CAB, cab),
                    (GV_AMP_TYPE, amp),
                    (GV_ACTION, 0.0),
                    (GV_LEGATO, 1.0),
                    (GV_PREAMP, 2.0),
                ]);
                e.note_on(28.0, 1.0, 1, 0);
                let mut x = run(&mut e, 0.3);
                e.note_on(40.0, 1.0, 2, 0); // same string? no: D string; then a slur
                x.extend(run(&mut e, 0.3));
                e.note_on(42.0, 0.9, 3, 0);
                x.extend(run(&mut e, 0.3));
                e.all_notes_off(false);
                x.extend(run(&mut e, 1.0));
                assert!(x.iter().all(|v| v.is_finite()), "tech {tech} not finite");
                let peak = x.iter().fold(0.0f32, |a, b| a.max(b.abs()));
                let tail = x[x.len() - 4800..].iter().fold(0.0f32, |a, b| a.max(b.abs()));
                eprintln!("tech {tech} fretless {fretless} blend {blend}: peak {peak:.3} tail {tail:.6}");
                assert!(peak > 0.01 && peak <= 1.001);
                assert!(tail < 0.01 * peak.max(1e-3));
            }
        }
    }

    #[test]
    fn gravis_same_string_chokes_and_slides_land_in_tune() {
        let sr = 48000.0;
        // two notes on the E string: the second chokes the first
        let mut e = engine(&[(GV_BLEND, 0.0)]);
        e.note_on(28.0, 0.8, 1, 0);
        run(&mut e, 0.3);
        e.note_on(31.0, 0.8, 2, 0);
        run(&mut e, 0.1);
        assert_eq!(e.active_voices(), 1, "same-string note didn't choke");
        // a legato slide from A1 to C2 ends on C2
        let mut e = engine(&[(GV_BLEND, 0.0), (GV_LEGATO, 1.0), (GV_SLIDE, 0.3)]);
        e.note_on(33.0, 0.8, 1, 0);
        run(&mut e, 0.3);
        e.note_on(36.0, 0.8, 2, 0);
        e.note_off(1);
        let x = run(&mut e, 0.8);
        let f = midi_hz(36.0);
        let pf = crate::sax_tests::f0(&x[(0.35 * sr) as usize..], sr, f * 0.6, f * 1.6).0;
        let cents = 1200.0 * (pf / f).log2();
        eprintln!("slide A1→C2 lands {cents:+.1} c, voices {}", e.active_voices());
        assert!(cents.abs() < 10.0);
        assert_eq!(e.active_voices(), 1);
    }

    /// `cargo test --release gravis_cost -- --ignored --nocapture`: a fingerstyle line natively.
    #[test]
    #[ignore]
    fn gravis_cost() {
        let notes = crate::realism_demos::walking_bass();
        for (name, set) in [
            ("finger DI", vec![(GV_BLEND, 0.0)]),
            ("finger amp+comp+drive", vec![(GV_BLEND, 0.6), (GV_COMP, 0.6), (GV_DRIVE, 0.4)]),
            ("slap", vec![(GV_TECHNIQUE, 2.0), (GV_ACTION, 0.2), (GV_COMP, 0.6)]),
        ] {
            let mut e = engine(&set);
            let end = notes.last().map(|n| n.0 + n.3).unwrap() + 2.0;
            let total = (end * 48000.0) as usize;
            let mut evs: Vec<(usize, bool, f32, f32, u32)> = Vec::new();
            for (i, &(t, m, v, len)) in notes.iter().enumerate() {
                evs.push(((t * 48000.0) as usize, true, m, v, i as u32 + 1));
                evs.push((((t + len) * 48000.0) as usize, false, m, v, i as u32 + 1));
            }
            evs.sort_by_key(|x| (x.0, !x.1));
            let (mut k, mut pos) = (0, 0);
            let mut acc = 0.0f32;
            let t0 = std::time::Instant::now();
            while pos < total {
                let b = 128.min(total - pos);
                while k < evs.len() && evs[k].0 < pos + b {
                    let (at, on, m, v, id) = evs[k];
                    if on { e.note_on(m, v, id, (at - pos) as u32) } else { e.note_off(id) }
                    k += 1;
                }
                e.render(b);
                acc += unsafe { *e.scratch_ptr(0) };
                pos += b;
            }
            let t = t0.elapsed().as_secs_f32();
            eprintln!("gravis {name}: {:.4} s per audio second ({:.0}× faster than real time) [{acc:.2}]", t / end, end / t);
        }
    }
}

#[cfg(test)]
mod probe {
    use super::*;

    /// `cargo test --release gravis_probe -- --ignored --nocapture`: crest factor per variant.
    #[test]
    #[ignore]
    fn gravis_probe() {
        let cases: Vec<(&str, Vec<(u32, f32)>, bool)> = vec![
            ("fretted finger", vec![], false),
            ("fretless finger", vec![(GV_FRETLESS, 1.0)], false),
            ("fretless low action", vec![(GV_FRETLESS, 1.0), (GV_ACTION, 0.15)], false),
            ("fretless slide", vec![(GV_FRETLESS, 1.0), (GV_LEGATO, 1.0), (GV_SLIDE, 0.3)], true),
            ("fretted slide", vec![(GV_LEGATO, 1.0), (GV_SLIDE, 0.3)], true),
            ("hammer", vec![(GV_LEGATO, 1.0)], true),
            ("slap", vec![(GV_TECHNIQUE, 2.0), (GV_ACTION, 0.25)], false),
            ("pick", vec![(GV_TECHNIQUE, 1.0)], false),
            ("pop high action", vec![(GV_TECHNIQUE, 2.0), (GV_ACTION, 1.0)], false),
            ("thumb E2 low action", vec![(GV_TECHNIQUE, 3.0), (GV_ACTION, 0.25)], false),
            ("pop no comp-trim", vec![(GV_TECHNIQUE, 2.0), (GV_ACTION, 0.25), (GV_PICKUP_HEIGHT, 0.0)], false),
        ];
        for (name, set, legato) in cases {
            let mut e = super::tests::engine(&set);
            e.params.set(GRAVIS_BASE + GV_BLEND, 0.0);
            e.params.set(GRAVIS_BASE + GV_COMP, 0.0);
            e.note_on(40.0, 0.85, 1, 0);
            let mut x = Vec::new();
            for _ in 0..(0.4 * 48000.0 / 128.0) as usize {
                e.render(128);
                for i in 0..128 {
                    x.push(unsafe { *e.scratch_ptr(0).add(i) });
                }
            }
            if legato {
                e.note_on(45.0, 0.8, 2, 0);
                e.note_off(1);
            }
            for _ in 0..(0.8 * 48000.0 / 128.0) as usize {
                e.render(128);
                for i in 0..128 {
                    x.push(unsafe { *e.scratch_ptr(0).add(i) });
                }
            }
            let rms = (x.iter().map(|v| v * v).sum::<f32>() / x.len() as f32).sqrt();
            let (pi, peak) = x.iter().enumerate().fold((0, 0.0f32), |a, (i, v)| if v.abs() > a.1 { (i, v.abs()) } else { a });
            // biggest sample-to-sample jump (clicks)
            let jump = x.windows(2).map(|w| (w[1] - w[0]).abs()).fold(0.0f32, f32::max);
            eprintln!("{name:22} peak {peak:.3} at {:.3}s, crest {:.1} dB, max step {jump:.3}", pi as f32 / 48000.0, 20.0 * (peak / rms).log10());
        }
    }
}
