//! The saxophones as built: bore, mouthpiece, tone holes, octave vents and bell, and the
//! acoustics computed from them. Test-only — it runs once, offline, and writes `sax_tables.rs`
//! (`cargo test --release sax_design_tables -- --ignored --nocapture`).
//!
//! The air column is a chain of transfer matrices (plane/spherical waves with viscothermal
//! losses): the mouthpiece as the cylinder whose volume replaces the cone's missing apex
//! (Benade), the conical body as exact spherical-wave frusta between tone holes, each tone hole a
//! shunt + series pair (Keefe 1990; inner end correction after Dalmont et al. 2002; a key pad
//! hovering over each open hole lengthens its outer correction), the octave vents as small
//! holes, a flaring bell, and the unflanged-pipe radiation impedance at its mouth (Levine &
//! Schwinger, in Silva et al.'s closed forms).
//!
//! The instrument is *designed* the way an instrument maker tunes one: the body length gives the
//! lowest note with every key closed; then each tone hole, from the bell up, is slid along the
//! cone until — with it and all the holes below it open — the first impedance peak sits on its
//! note. Hole diameters follow the bore (a sax's holes are nearly as wide as the bore). The upper
//! register is the same fingerings with an octave vent open; the palm-key notes are holes further
//! up the body, played in the second register.
//!
//! For each note's fingering the input impedance Z(ω) is fitted with complex modes (pole-residue
//! pairs, the representation of Silva, Guillemain, Kergomard et al. for real-time reed synthesis)
//! plus a resistive term; the bore's transmission from the reed's outgoing wave to the sound
//! radiated by the bell and the open holes is stored as a magnitude curve. Both go to the tables.

#![allow(dead_code)]

use crate::sax::{C64, SAX_T_GRID};
use std::f64::consts::PI;

const RHO: f64 = 1.204;
const C: f64 = 343.4;

#[derive(Clone, Copy, Debug)]
pub struct Design {
    pub name: &'static str,
    pub low_midi: f64,   // concert pitch of the lowest note
    pub notes: usize,    // chromatic notes from the lowest
    pub r_in: f64,       // bore radius at the neck tenon (m)
    pub tan_t: f64,      // cone half-angle tangent
    pub r_bell: f64,     // bell mouth radius
    pub bell_len: f64,   // flare length
    pub mp_r: f64,       // mouthpiece chamber radius
    pub hole_ratio: f64, // hole radius / bore radius
    pub hole_ratio_top: f64,
    pub chimney: f64,    // tone-hole chimney height
    pub vent_r: f64,     // octave vent radius
    pub n_low: usize,    // first-register notes (lowest .. written C#5)
}

pub const DESIGNS: [Design; 4] = [
    // Alto in E♭: concert D♭3 .. A5.
    Design { name: "alto", low_midi: 49.0, notes: 33, r_in: 0.0060, tan_t: 0.0290, r_bell: 0.063, bell_len: 0.16, mp_r: 0.0082, hole_ratio: 0.78, hole_ratio_top: 0.62, chimney: 0.0045, vent_r: 0.0013, n_low: 16 },
    // Tenor in B♭: concert A♭2 .. E5.
    Design { name: "tenor", low_midi: 44.0, notes: 33, r_in: 0.0074, tan_t: 0.0272, r_bell: 0.075, bell_len: 0.20, mp_r: 0.0100, hole_ratio: 0.78, hole_ratio_top: 0.62, chimney: 0.0050, vent_r: 0.0015, n_low: 16 },
    // Baritone in E♭ (low A): concert C2 .. A4.
    Design { name: "baritone", low_midi: 36.0, notes: 34, r_in: 0.0095, tan_t: 0.0285, r_bell: 0.092, bell_len: 0.26, mp_r: 0.0128, hole_ratio: 0.76, hole_ratio_top: 0.60, chimney: 0.0060, vent_r: 0.0018, n_low: 17 },
    // Soprano in B♭: concert A♭3 .. D6.
    Design { name: "soprano", low_midi: 56.0, notes: 31, r_in: 0.0051, tan_t: 0.0305, r_bell: 0.046, bell_len: 0.10, mp_r: 0.0068, hole_ratio: 0.78, hole_ratio_top: 0.64, chimney: 0.0038, vent_r: 0.0011, n_low: 16 },
];

pub fn midi_hz(m: f64) -> f64 {
    440.0 * 2f64.powf((m - 69.0) / 12.0)
}

// ── transfer matrices ────────────────────────────────────────────────────────────────────────

#[derive(Clone, Copy)]
struct M2 {
    a: C64,
    b: C64,
    c: C64,
    d: C64,
}
impl M2 {
    fn id() -> Self {
        M2 { a: C64::new(1.0, 0.0), b: C64::ZERO, c: C64::ZERO, d: C64::new(1.0, 0.0) }
    }
    fn mul(self, o: M2) -> M2 {
        M2 { a: self.a * o.a + self.b * o.c, b: self.a * o.b + self.b * o.d, c: self.c * o.a + self.d * o.c, d: self.c * o.b + self.d * o.d }
    }
    fn apply(self, p: C64, u: C64) -> (C64, C64) {
        (self.a * p + self.b * u, self.c * p + self.d * u)
    }
}

fn kc(f: f64, r: f64) -> C64 {
    // Viscothermal losses: α ≈ 3e-5 √f / r Np/m, with the matching phase-velocity drop.
    let w = 2.0 * PI * f;
    let alpha = 3.0e-5 * f.sqrt() / r.max(1e-4);
    C64::new(w / C + alpha, -alpha)
}

fn cyl(f: f64, r: f64, l: f64) -> M2 {
    let k = kc(f, r);
    let zc = RHO * C / (PI * r * r);
    let kl = k * l;
    let (s, co) = (kl.sin(), kl.cos());
    let j = C64::J;
    M2 { a: co, b: j * s * zc, c: j * s / zc, d: co }
}

/// Exact spherical-wave frustum between radii r1, r2 over length l (r2 may equal r1: cylinder).
fn cone(f: f64, r1: f64, r2: f64, l: f64) -> M2 {
    if (r2 - r1).abs() < 1e-7 {
        return cyl(f, r1, l);
    }
    let tan_t = (r2 - r1) / l;
    let x1 = r1 / tan_t; // signed distance from the apex (negative for a converging frustum)
    let x2 = x1 + l;
    let rm = 0.5 * (r1 + r2);
    let k = kc(f, rm);
    let omega = PI * tan_t * tan_t; // S = Ω x²
    let kl = k * l;
    let (s, co) = (kl.sin(), kl.cos());
    let j = C64::J;
    // Columns of the matrix: response to (p2,U2) = (1,0) and (0,1).
    let col = |p2: C64, u2: C64| -> (C64, C64) {
        let f2 = p2 * x2;
        let g2 = u2 * (RHO * C / (omega * x2)) - p2 / (j * k);
        let f1 = f2 * co + j * g2 * s;
        let g1 = g2 * co + j * f2 * s;
        let p1 = f1 / x1;
        let u1 = (g1 * x1 + f1 / (j * k)) * (omega / (RHO * C));
        (p1, u1)
    };
    let (a, c) = col(C64::new(1.0, 0.0), C64::ZERO);
    let (b, d) = col(C64::ZERO, C64::new(1.0, 0.0));
    M2 { a, b, c, d }
}

/// Unflanged radiation impedance at a mouth of radius a: R → (ka)²/4 and X → 0.6133 ka at low
/// frequency, R → 1 and X → 0 once the mouth is large against the wavelength.
fn radiation(f: f64, a: f64) -> C64 {
    let ka = 2.0 * PI * f / C * a;
    let zc = RHO * C / (PI * a * a);
    let k2 = ka * ka;
    let r = 0.25 * k2 / (1.0 + 0.25 * k2);
    let x = 0.6133 * ka / (1.0 + 0.36 * k2);
    C64::new(r, x) * zc
}

#[derive(Clone, Copy, Debug)]
pub struct Hole {
    pub z: f64, // position from the mouthpiece/neck junction along the body (m)
    pub r: f64, // hole radius
    pub t: f64, // chimney height
    pub pad: f64, // pad height when open
}

/// Shunt and series impedances of a tone hole on a bore of radius a.
fn hole_z(f: f64, a: f64, h: &Hole, open: bool) -> (C64, C64) {
    let b = h.r;
    let d = (b / a).min(1.0);
    let k = kc(f, b);
    let zh = RHO * C / (PI * b * b);
    let j = C64::J;
    let ti = b * (0.82 - 0.193 * d - 1.09 * d * d + 1.27 * d * d * d - 0.71 * d * d * d * d);
    let kb = (2.0 * PI * f / C) * b;
    if open {
        let to = b * (0.61 + 0.30 * (b / h.pad.max(1e-4)).sqrt().min(2.0));
        let te = h.t + ti + to;
        let zs = (j * (k * te).tan() + C64::new(0.25 * kb * kb, 0.0)) * zh;
        let ta = 0.47 * b * d.powi(4) / ((1.84 * h.t / b).tanh() + 0.62 * d * d + 0.64 * d);
        let za = j * k * (-ta) * zh;
        (zs, za)
    } else {
        let tc = h.t + ti * 0.5;
        let zs = -j * zh / (k * tc).tan();
        let ta = 0.47 * b * d.powi(4) / (1.0 / (1.84 * h.t / b).tanh() + 0.62 * d * d + 0.64 * d);
        let za = j * k * (-ta) * zh;
        (zs, za)
    }
}

fn hole_m(zs: C64, za: C64) -> M2 {
    let one = C64::new(1.0, 0.0);
    let half = M2 { a: one, b: za * 0.5, c: C64::ZERO, d: one };
    let sh = M2 { a: one, b: C64::ZERO, c: one / zs, d: one };
    half.mul(sh).mul(half)
}

/// One instrument as built.
#[derive(Clone, Debug)]
pub struct Horn {
    pub d: Design,
    pub x0: f64,    // missing apex (m): the cone's apex lies x0 before the neck tenon
    pub mp_len: f64,
    pub body: f64,  // conical body length (neck tenon → bell throat)
    pub holes: Vec<Hole>,
    pub vents: [Hole; 2],
    pub vent_for: Vec<usize>,
    /// Second-register fingerings: (holes open, vent) per note from the lowest vented one.
    pub fing_for: Vec<(usize, usize)>,
}

impl Horn {
    fn new(d: Design) -> Self {
        let x0 = d.r_in / d.tan_t;
        // The mouthpiece's volume is the missing apex's (Benade's equivalence), as a cylinder.
        let v = PI * d.r_in * d.r_in * x0 / 3.0;
        let mp_len = v / (PI * d.mp_r * d.mp_r);
        let blank = Hole { z: 0.0, r: 0.001, t: 0.003, pad: 0.002 };
        Horn { d, x0, mp_len, body: 1.0, holes: Vec::new(), vents: [blank, blank], vent_for: Vec::new(), fing_for: Vec::new() }
    }
    pub fn bore_r(&self, z: f64) -> f64 {
        if z <= self.body {
            self.d.r_in + self.d.tan_t * z.max(0.0)
        } else {
            let r_th = self.d.r_in + self.d.tan_t * self.body;
            let x = ((z - self.body) / self.d.bell_len).clamp(0.0, 1.0);
            r_th + (self.d.r_bell - r_th) * x.powf(2.2)
        }
    }
    pub fn mp_zc(&self) -> f64 {
        RHO * C / (PI * self.d.r_in * self.d.r_in)
    }

    /// Input impedance at the reed, and the radiation transmission T = jω·ΣU_radiated / p⁺_in.
    /// `open[i]`: tone hole i open; `vent`: which octave vent is open (0 none, 1 body, 2 neck).
    pub fn response(&self, f: f64, open: &[bool], vent: usize) -> (C64, C64) {
        // Walk from the bell mouth back to the reed, carrying (p, U) and the radiated flow.
        let z_end = self.body + self.d.bell_len;
        let mut p = radiation(f, self.d.r_bell);
        let mut u = C64::new(1.0, 0.0);
        let mut urad = u; // the bell's own radiated flow
        // Break points: the flare's subdivisions, every hole and vent.
        let nb = 6;
        let mut items: Vec<(f64, Option<(Hole, bool)>)> = (0..nb).map(|i| (self.body + self.d.bell_len * i as f64 / nb as f64, None)).collect();
        for (i, h) in self.holes.iter().enumerate() {
            items.push((h.z, Some((*h, open.get(i).copied().unwrap_or(false)))));
        }
        for (k, v) in self.vents.iter().enumerate() {
            items.push((v.z, Some((*v, vent == k + 1))));
        }
        items.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap());
        let mut z_at = z_end;
        for (z, hole) in items.iter() {
            let z = z.clamp(0.0, z_end);
            if z_at - z > 1e-6 {
                let m = cone(f, self.bore_r(z), self.bore_r(z_at), z_at - z);
                let (np, nu) = m.apply(p, u);
                p = np;
                u = nu;
            }
            z_at = z;
            if let Some((h, o)) = hole {
                let (zs, za) = hole_z(f, self.bore_r(z), h, *o);
                let (np, nu) = hole_m(zs, za).apply(p, u);
                if *o {
                    urad = urad + (p + za * 0.5 * u) / zs; // flow out of the hole
                }
                p = np;
                u = nu;
            }
        }
        if z_at > 1e-6 {
            let m = cone(f, self.d.r_in, self.bore_r(z_at), z_at);
            let (np, nu) = m.apply(p, u);
            p = np;
            u = nu;
        }
        // Mouthpiece chamber.
        let m = cyl(f, self.d.mp_r, self.mp_len);
        let (np, nu) = m.apply(p, u);
        p = np;
        u = nu;
        let zin = p / u;
        let zc = self.mp_zc();
        let pplus = (p + u * zc) * 0.5;
        let w = 2.0 * PI * f;
        let t = C64::J * w * urad / pplus;
        (zin / zc, t)
    }

    /// Octave error (cents) of the bare cone at several lengths: how far the second resonance
    /// sits from twice the first. The mouthpiece volume sets it — the reason players push the
    /// mouthpiece in or pull it out to put the octaves in tune.
    fn octave_err(&self) -> f64 {
        let mut e = 0.0;
        for frac in [1.0, 0.75, 0.55, 0.42] {
            let mut t = self.clone();
            t.body = self.body * frac;
            t.holes.clear();
            let f1 = t.lowest_peak(30.0, &[], 0, 1.0).0;
            let f2 = t.lowest_peak(f1 * 1.5, &[], 0, 1.0).0;
            let c = 1200.0 * (f2 / (2.0 * f1)).log2();
            e += c * c;
        }
        (e / 4.0).sqrt()
    }

    /// The lowest impedance peak (Re Z > `min_z`) at or above `f_floor` Hz, refined; (Hz, Re Z).
    pub fn lowest_peak(&self, f_floor: f64, open: &[bool], vent: usize, min_z: f64) -> (f64, f64) {
        let step = 1.004f64;
        let mut f = f_floor;
        let z = |f: f64| self.response(f, open, vent).0.re;
        let (mut a, mut b) = (z(f / step), z(f));
        while f < f_floor * 16.0 {
            let fc = f * step;
            let c = z(fc);
            if b > a && b >= c && b > min_z {
                let off = 0.5 * (a - c) / (a - 2.0 * b + c);
                return (f * step.powf(off), b);
            }
            a = b;
            b = c;
            f = fc;
        }
        (0.0, 0.0)
    }

    /// The impedance peak nearest `target` (within ±`span` semitones); (Hz, Re Z) or (0, 0).
    pub fn first_peak(&self, target: f64, open: &[bool], vent: usize, span: f64) -> (f64, f64) {
        let lo = target * 2f64.powf(-span / 12.0);
        let mut f = lo;
        let mut best = (0.0, 0.0);
        while f < target * 2f64.powf(span / 12.0) {
            let (fp, zp) = self.lowest_peak(f, open, vent, 0.3);
            if fp <= 0.0 || fp > target * 2f64.powf(span / 12.0) {
                break;
            }
            if best.0 == 0.0 || (fp / target).ln().abs() < (best.0 / target).ln().abs() {
                best = (fp, zp);
            }
            f = fp * 1.01;
        }
        best
    }

    /// Largest Re Z over [f_a, f_b].
    pub fn max_re_z(&self, f_a: f64, f_b: f64, open: &[bool], vent: usize) -> f64 {
        let mut f = f_a;
        let mut m = 0.0f64;
        while f < f_b {
            m = m.max(self.response(f, open, vent).0.re);
            f *= 1.006;
        }
        m
    }

    /// Fingering for chromatic note `n` (0 = lowest): open holes and octave vent.
    pub fn fingering(&self, n: usize) -> (Vec<bool>, usize) {
        let nh = self.holes.len();
        let nl = self.d.n_low;
        let (k, vent) = if n < nl { (n, 0) } else { self.fing_for.get(n - nl).copied().unwrap_or((n - 12, 2)) };
        let open = (0..nh).map(|i| i < k).collect();
        (open, vent)
    }

    fn hole_at(&self, z: f64) -> Hole {
        let d = self.d;
        let frac = (z / self.body).clamp(0.0, 1.0);
        let ratio = d.hole_ratio_top + (d.hole_ratio - d.hole_ratio_top) * frac;
        let r = (self.bore_r(z) * ratio).max(0.0012);
        Hole { z, r, t: d.chimney * (0.7 + 0.6 * frac), pad: (r * 0.85).max(0.0015) }
    }

    /// Design: body length, then each hole from the bell up — repeated, because every hole
    /// added above a note (closed) flattens it a little — then the octave vents.
    pub fn design(d: Design) -> Horn {
        let mut h = Horn::new(d);
        let f_low = midi_hz(d.low_midi);
        let n_holes = (d.notes - 13).max(d.n_low - 1);
        // Mouthpiece position: the volume that puts the octaves in tune (golden section).
        let base = h.mp_len;
        let (mut a, mut b) = (0.5, 2.2);
        h.body = 0.9 * (C / (2.0 * f_low) - h.x0);
        for _ in 0..22 {
            let m1 = b - 0.618 * (b - a);
            let m2 = a + 0.618 * (b - a);
            h.mp_len = base * m1;
            let e1 = h.octave_err();
            h.mp_len = base * m2;
            let e2 = h.octave_err();
            if e1 < e2 {
                b = m2;
            } else {
                a = m1;
            }
        }
        h.mp_len = base * 0.5 * (a + b);
        for pass in 0..4 {
            let (mut lo, mut hi) = (0.3, 3.0);
            for _ in 0..40 {
                h.body = 0.5 * (lo + hi);
                let f = h.lowest_peak(f_low * 0.4, &[], 0, 1.0).0;
                if f > f_low {
                    lo = h.body;
                } else {
                    hi = h.body;
                }
            }
            for k in 1..=n_holes {
                let palm = k >= d.n_low - 0 && pass > 0;
                let target = midi_hz(d.low_midi + k as f64 + if palm { 12.0 } else { 0.0 });
                let upper = if pass == 0 || k == 1 { h.body + 0.55 * d.bell_len } else { h.holes[k - 2].z - 0.003 };
                let lower = if pass == 0 || k == n_holes { 0.004 } else { h.holes[k].z + 0.003 };
                let (mut zlo, mut zhi) = (lower, upper.max(lower + 0.001));
                for _ in 0..34 {
                    let z = 0.5 * (zlo + zhi);
                    let hole = h.hole_at(z);
                    if h.holes.len() < k {
                        h.holes.push(hole);
                    } else {
                        h.holes[k - 1] = hole;
                    }
                    let open: Vec<bool> = (0..h.holes.len()).map(|i| i < k).collect();
                    let f = if palm { h.first_peak(target, &open, 2, 3.0).0 } else { h.lowest_peak(target * 0.6, &open, 0, 1.0).0 };
                    let f = if f <= 0.0 { target * 1.5 } else { f };
                    if f > target {
                        zlo = z; // too high: move the hole down toward the bell
                    } else {
                        zhi = z;
                    }
                }
            }
        }
        h.design_vents();
        h
    }

    /// Squared cents error of every second-register note for the current vents, choosing per note
    /// the vent that plays it best (as a sax's automatic octave mechanism is set up to), with a
    /// penalty when the vent leaves the note's first mode strong (it would fall an octave).
    fn vent_errors(&mut self) -> f64 {
        let d = self.d;
        let mut cost = 0.0;
        self.vent_for.clear();
        self.fing_for.clear();
        for n in d.n_low..d.notes {
            let target = midi_hz(d.low_midi + n as f64);
            let mut best = (1e9, 2usize, n - 12);
            for alt in 0..3usize {
            if alt > 0 && n - 12 < alt + 1 { continue; }
            let kk = n - 12 - alt;
            let open: Vec<bool> = (0..self.holes.len()).map(|i| i < kk).collect();
            for v in 1..=2 {
                let (f2, z2) = self.first_peak(target, &open, v, 2.5);
                // The strongest resonance anywhere in the octave below: the vent has to beat it
                // down, not just move it, or the reed falls into it.
                let z1 = self.max_re_z(target * 0.36, target * 0.8, &open, v);
                let c = if f2 > 0.0 { 1200.0 * (f2 / target).log2() } else { 300.0 };
                let pen = if z2 > 0.0 { (z1 / z2 - 0.30).max(0.0) * 400.0 } else { 300.0 };
                // alternate fingerings cost a little (a player prefers the standard one)
                let e = c * c + pen * pen + (alt as f64 * 12.0).powi(2);
                if e < best.0 {
                    best = (e, v, kk);
                }
            }
            }
            cost += best.0;
            self.vent_for.push(best.1);
            self.fing_for.push((best.2, best.1));
        }
        cost
    }

    fn design_vents(&mut self) {
        let d = self.d;
        // A cone's second-mode node sits halfway from the apex to the effective open end.
        let node = |h: &Horn, n: usize| -> f64 {
            let k = n - 12;
            let z_open = if k == 0 { h.body } else { h.holes[k - 1].z };
            (0.5 * (h.x0 + z_open) - h.x0).max(0.01)
        };
        let nl = d.n_low;
        self.vents[0] = Hole { z: 0.5 * (node(self, nl) + node(self, nl + 5)), r: d.vent_r, t: 0.004, pad: 0.002 };
        self.vents[1] = Hole { z: 0.5 * (node(self, nl + 6) + node(self, d.notes - 1)), r: d.vent_r * 0.9, t: 0.004, pad: 0.002 };
        // Coordinate search on (z, r) of each vent.
        let mut best = self.vent_errors();
        for _round in 0..4 {
            for v in 0..2 {
                for &(dz, dr) in &[(0.012, 0.0), (-0.012, 0.0), (0.004, 0.0), (-0.004, 0.0), (0.0, 0.0004), (0.0, -0.0004), (0.0, 0.00015), (0.0, -0.00015), (0.0, 0.00005), (0.0, -0.00005)] {
                    loop {
                        let keep = self.vents[v];
                        self.vents[v].z = (keep.z + dz).clamp(0.006, self.body * 0.6);
                        self.vents[v].r = (keep.r + dr).clamp(0.0005, 0.0040);
                        let e = self.vent_errors();
                        if e < best {
                            best = e;
                        } else {
                            self.vents[v] = keep;
                            break;
                        }
                    }
                }
            }
        }
        self.vent_errors();
    }
}

// ── fitting ─────────────────────────────────────────────────────────────────────────────────

pub struct Fit {
    pub r0: f64,
    pub modes: Vec<[f64; 4]>, // sigma (1/s, negative), omega (rad/s), a_re, a_im
    pub err_db: f64,
}

/// Fit Z̃(f) with conjugate pole pairs at its peaks plus a resistance, by linear least squares on
/// the residues (poles from the peaks and their half-power widths), then a few rounds of moving
/// each pole to where the fitted response peaks.
pub fn fit_modes(fs: &[f64], z: &[C64], max_modes: usize, f_lo: f64) -> Fit {
    // Peaks of Re Z.
    let mut peaks: Vec<(f64, f64, f64)> = Vec::new(); // f, Q, height
    for i in 2..fs.len() - 2 {
        if fs[i] < f_lo {
            continue;
        }
        let v = z[i].re;
        if v > z[i - 1].re && v >= z[i + 1].re && v > 0.6 {
            // half-power width
            let half = 0.5 * v;
            let mut a = i;
            while a > 0 && z[a].re > half {
                a -= 1;
            }
            let mut b = i;
            while b + 1 < fs.len() && z[b].re > half {
                b += 1;
            }
            let bw = (fs[b] - fs[a]).max(fs[i] * 0.004);
            let q = (fs[i] / bw).clamp(1.5, 200.0);
            peaks.push((fs[i], q, v));
        }
    }
    // Keep the strongest, but always the low ones (they set the pitch).
    peaks.sort_by(|a, b| b.2.partial_cmp(&a.2).unwrap());
    peaks.truncate(max_modes);
    peaks.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap());
    let poles: Vec<C64> = peaks
        .iter()
        .map(|&(f, q, _)| {
            let w = 2.0 * PI * f;
            C64::new(-w / (2.0 * q), w * (1.0 - 1.0 / (4.0 * q * q)).max(0.1).sqrt())
        })
        .collect();
    let (r0, res, err) = solve_residues(fs, z, &poles, f_lo);
    let modes = poles.iter().zip(res.iter()).map(|(p, a)| [p.re, p.im, a.re, a.im]).collect();
    Fit { r0, modes, err_db: err }
}

fn solve_residues(fs: &[f64], z: &[C64], poles: &[C64], f_lo: f64) -> (f64, Vec<C64>, f64) {
    let m = poles.len();
    let nu = 2 * m + 1;
    let mut ata = vec![0.0f64; nu * nu];
    let mut atb = vec![0.0f64; nu];
    let j = C64::J;
    let rows: Vec<usize> = (0..fs.len()).filter(|&i| fs[i] >= f_lo * 0.7).collect();
    let basis = |i: usize| -> Vec<C64> {
        let s = j * (2.0 * PI * fs[i]);
        let mut g = Vec::with_capacity(nu);
        for p in poles {
            let a = C64::new(1.0, 0.0) / (s - *p);
            let b = C64::new(1.0, 0.0) / (s - p.conj());
            g.push(a + b);
            g.push(j * a - j * b);
        }
        g.push(C64::new(1.0, 0.0));
        g
    };
    for &i in rows.iter() {
        let g = basis(i);
        // weight: emphasise the low peaks a little (they decide the note)
        let w = (1.0 + 400.0 / fs[i]).min(4.0);
        for comp in 0..2 {
            let row: Vec<f64> = g.iter().map(|c| if comp == 0 { c.re } else { c.im }).collect();
            let y = if comp == 0 { z[i].re } else { z[i].im };
            for a in 0..nu {
                atb[a] += w * row[a] * y;
                for b in 0..nu {
                    ata[a * nu + b] += w * row[a] * row[b];
                }
            }
        }
    }
    // tiny ridge for conditioning
    for a in 0..nu {
        ata[a * nu + a] *= 1.0 + 1e-9;
        ata[a * nu + a] += 1e-12;
    }
    let x = gauss(&mut ata, &mut atb, nu);
    let res: Vec<C64> = (0..m).map(|k| C64::new(x[2 * k], x[2 * k + 1])).collect();
    let r0 = x[2 * m];
    // error
    let mut e = 0.0;
    let mut s = 0.0;
    for &i in rows.iter() {
        let g = basis(i);
        let mut zf = C64::ZERO;
        for (k, gk) in g.iter().enumerate() {
            zf = zf + *gk * x[k];
        }
        e += (zf - z[i]).norm_sqr();
        s += z[i].norm_sqr();
    }
    (r0, res, 10.0 * (e / s).log10())
}

fn gauss(a: &mut [f64], b: &mut [f64], n: usize) -> Vec<f64> {
    for c in 0..n {
        let mut p = c;
        for r in c + 1..n {
            if a[r * n + c].abs() > a[p * n + c].abs() {
                p = r;
            }
        }
        if p != c {
            for k in 0..n {
                a.swap(c * n + k, p * n + k);
            }
            b.swap(c, p);
        }
        let d = a[c * n + c];
        if d.abs() < 1e-300 {
            continue;
        }
        for r in c + 1..n {
            let f = a[r * n + c] / d;
            if f != 0.0 {
                for k in c..n {
                    a[r * n + k] -= f * a[c * n + k];
                }
                b[r] -= f * b[c];
            }
        }
    }
    let mut x = vec![0.0; n];
    for c in (0..n).rev() {
        let mut s = b[c];
        for k in c + 1..n {
            s -= a[c * n + k] * x[k];
        }
        x[c] = if a[c * n + c].abs() > 1e-300 { s / a[c * n + c] } else { 0.0 };
    }
    x
}

/// Frequency grid for fitting: dense where the low, sharp peaks are.
pub fn grid(f_lo: f64, f_hi: f64) -> Vec<f64> {
    let mut v = Vec::new();
    let mut f = f_lo;
    while f < f_hi {
        v.push(f);
        f *= 1.0 + (0.0012f64).max(0.6 / f);
        f += 0.0;
    }
    v
}

// ── table generation ───────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore]
    fn sax_design_report() {
        for d in DESIGNS.iter() {
            let h = Horn::design(*d);
            eprintln!("vents {:?} use {:?} mp_len {:.4} octave err {:.1} c", h.vents, h.vent_for, h.mp_len, h.octave_err());
            eprintln!("── {} x0={:.3} mp_len={:.4} body={:.3} holes={} vents z={:.3}/{:.3}", d.name, h.x0, h.mp_len, h.body, h.holes.len(), h.vents[0].z, h.vents[1].z);
            for (i, ho) in h.holes.iter().enumerate() {
                eprint!("  [{i:2}] z={:.3} r={:.4}", ho.z, ho.r);
                if i % 4 == 3 {
                    eprintln!();
                }
            }
            eprintln!();
            for n in 0..d.notes {
                let (open, vent) = h.fingering(n);
                let target = midi_hz(d.low_midi + n as f64);
                let (f1, z1) = h.first_peak(target, &open, vent, 1.5);
                // the regime competitor: the peak an octave below (vent should kill it)
                let (fb, zb) = if vent > 0 { h.first_peak(target * 0.5, &open, vent, 1.5) } else { (0.0, 0.0) };
                eprintln!("  n{n:2} midi {:.0} vent {vent} peak {:7.2} Hz ({:+5.1} c) Z={z1:5.1}  low-mode Z={zb:5.1} at {fb:6.1}", d.low_midi + n as f64, f1, 1200.0 * (f1 / target).log2());
            }
        }
    }
}

#[cfg(test)]
mod debug {
    use super::*;
    #[test]
    fn sax_tmm_sanity() {
        // Cylinder 0.5 m, r 7 mm, open far end: closed-open peaks at (2n-1)c/4L ≈ 171, 514 Hz (minus end corr).
        let peaks = |f: &dyn Fn(f64) -> C64| {
            let mut out = Vec::new();
            let mut prev = (0.0, 0.0, 0.0);
            let mut fr = 30.0;
            while fr < 1500.0 {
                let z = f(fr).re;
                if prev.1 > prev.0 && prev.1 >= z && prev.1 > 1.0 { out.push((prev.2, prev.1)); }
                prev = (prev.1, z, fr);
                fr += 0.5;
            }
            out
        };
        let zc = RHO * C / (PI * 0.007f64.powi(2));
        let cylz = |f: f64| { let m = cyl(f, 0.007, 0.5); let (p, u) = m.apply(radiation(f, 0.007), C64::new(1.0, 0.0)); p / u / zc };
        eprintln!("cyl peaks {:?}", peaks(&cylz));
        // Cone apex-truncated 6 mm → 40 mm over 1.0 m: peaks near n·c/2(L+x0)
        let conez = |f: f64| { let m = cone(f, 0.006, 0.040, 1.0); let (p, u) = m.apply(radiation(f, 0.040), C64::new(1.0, 0.0)); p / u / (RHO * C / (PI * 0.006f64.powi(2))) };
        eprintln!("cone peaks {:?}  x0={:.3}", peaks(&conez), 0.006 / (0.034 / 1.0));
        let h = Horn::new(DESIGNS[0]);
        for body in [0.8, 0.9, 1.0, 1.1] { let mut h2 = h.clone(); h2.body = body; let zz = |f: f64| h2.response(f, &[], 0).0; eprintln!("body {body} peaks {:?}", &peaks(&zz)[..3.min(peaks(&zz).len())]); }
        eprintln!("rad z(100)={:?} z(1000)={:?}", radiation(100.0, 0.04) / (RHO * C / (PI * 0.0016)), radiation(1000.0, 0.04) / (RHO * C / (PI * 0.0016)));
    }
}

#[cfg(test)]
mod table_gen {
    use super::*;
    use crate::sax::t_grid_hz;
    use std::fmt::Write as _;

    /// Design all four saxophones, fit every note, write `src/sax_tables.rs`.
    #[test]
    #[ignore]
    fn sax_design_tables() {
        let mut out = String::new();
        writeln!(out, "//! GENERATED by `cargo test --release sax_design_tables -- --ignored` (sax_design.rs). Do not edit.").unwrap();
        writeln!(out, "//! Per saxophone and note: the reed-end input impedance (normalised by the neck's ρc/S) as conjugate").unwrap();
        writeln!(out, "//! pole pairs [σ, ω, Re A, Im A] (rad/s) plus a resistance, and the radiation transmission in dB on").unwrap();
        writeln!(out, "//! `t_grid_hz`. Geometry per instrument in the header comments.\n").unwrap();
        writeln!(out, "use crate::sax::{{SaxNote, SAX_T_GRID}};\n").unwrap();
        let mut variants = Vec::new();
        for (vi, d) in DESIGNS.iter().enumerate() {
            let h = Horn::design(*d);
            writeln!(out, "// {}: x0 {:.3} m, mouthpiece {:.1} mm long, body {:.3} m, bell {:.2} m, {} holes, vents at {:.3}/{:.3} m (r {:.2}/{:.2} mm)",
                d.name, h.x0, h.mp_len * 1000.0, h.body, d.bell_len, h.holes.len(), h.vents[0].z, h.vents[1].z, h.vents[0].r * 1000.0, h.vents[1].r * 1000.0).unwrap();
            let f_low = midi_hz(d.low_midi);
            let fs = grid(f_low * 0.45, 5200.0);
            let mut notes = Vec::new();
            for n in 0..d.notes {
                let (open, vent) = h.fingering(n);
                let z: Vec<C64> = fs.iter().map(|&f| h.response(f, &open, vent).0).collect();
                let fit = fit_modes(&fs, &z, 22, f_low * 0.6);
                let tdb: Vec<f64> = (0..SAX_T_GRID).map(|i| {
                    let f = t_grid_hz(i).min(9000.0);
                    20.0 * h.response(f, &open, vent).1.abs().max(1e-9).log10()
                }).collect();
                let target = midi_hz(d.low_midi + n as f64);
                let pk = h.first_peak(target, &open, vent, 2.5).0;
                eprintln!("{} n{n:2}: {} modes, fit {:.1} dB, peak {:+.0} c", d.name, fit.modes.len(), fit.err_db, if pk > 0.0 { 1200.0 * (pk / target).log2() } else { 999.0 });
                notes.push((fit, tdb, pk));
            }
            let name = d.name.to_uppercase();
            for (n, (fit, _, _)) in notes.iter().enumerate() {
                write!(out, "static {name}_M{n}: [[f32; 4]; {}] = [", fit.modes.len()).unwrap();
                for m in fit.modes.iter() {
                    write!(out, "[{:.6e}, {:.6e}, {:.6e}, {:.6e}],", m[0], m[1], m[2], m[3]).unwrap();
                }
                writeln!(out, "];").unwrap();
            }
            writeln!(out, "pub static {name}: [SaxNote; {}] = [", d.notes).unwrap();
            for (n, (fit, tdb, pk)) in notes.iter().enumerate() {
                write!(out, "    SaxNote {{ midi: {:.1}, peak_hz: {:.3}, r0: {:.6e}, modes: &{name}_M{n}, t_db: [", d.low_midi + n as f64, pk, fit.r0).unwrap();
                for v in tdb.iter() {
                    write!(out, "{:.2},", v).unwrap();
                }
                writeln!(out, "] }},").unwrap();
            }
            writeln!(out, "];\n").unwrap();
            variants.push((vi, name));
        }
        writeln!(out, "pub static SAX_BANKS: [&[SaxNote]; 4] = [&ALTO, &TENOR, &BARITONE, &SOPRANO];").unwrap();
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src/sax_tables.rs");
        std::fs::write(&path, out).unwrap();
        eprintln!("wrote {}", path.display());
    }
}
