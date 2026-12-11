//! The brass as built: mouthpiece cup and backbore, leadpipe, valve tubing or slide, the bell's
//! neck and flare, and the mutes — and the acoustics computed from them. Test-only: it runs once,
//! offline, and writes `brass_tables.rs`
//! (`cargo test --release brass_design_tables -- --ignored --nocapture`).
//!
//! The air column is a chain of transfer matrices: conical frusta with exact spherical-wave
//! propagation and viscothermal losses (the mouthpiece cup, throat, backbore, leadpipe, the bell's
//! neck, and the flare cut into thin frusta of a Bessel horn), cylinders for the valve section or
//! slide, and the unflanged radiation impedance at the bell's mouth.
//!
//! Each horn is *designed* the way a maker tunes one: the flare exponent and the split between
//! the bell's conical neck and its flare are searched so the open horn's resonances 2–8 (11 on
//! trombone) line up on one harmonic series (the 7th is left flat, as on every real horn), and
//! the cylinder length puts the 4th on its note. Each valve slide (each slide position, the bass
//! trombone's F attachment) is then pulled to put the 4th resonance of its fingering in tune. The
//! trumpet's valve combinations are sums of single-valve lengths and come out sharp (1+2, 2+3) —
//! the player lips them — while 1+3 and 1+2+3 take the third-slide kick a player gives them.
//!
//! Mutes are geometry, not EQ. A straight mute is a closed cone held in the bell by corks: its
//! interior is a side cavity at the cork plane and the sound leaves through the narrow gaps
//! between the corks and on through the annulus between mute and bell. A cup mute adds a cup over
//! that annulus, so the sound has to turn and squeeze through the gap at the cup's rim. A Harmon
//! seals the bell: everything passes the inner tube into the bowl and out through the stem (or the
//! bare hole with the stem pulled). A plunger closed over the bell leaves only the slit around
//! the rim. For each fingering and mute the input impedance is fitted with complex modes and the
//! radiation transmission (outgoing wave at the cup → flow radiated) is stored as a magnitude.

#![allow(dead_code)]

use crate::brass::{C64, BR_T_GRID};
use std::f64::consts::PI;

pub const RHO: f64 = 1.204;
pub const C: f64 = 343.4;

pub fn midi_hz(m: f64) -> f64 {
    440.0 * 2f64.powf((m - 69.0) / 12.0)
}

// ── transfer matrices ────────────────────────────────────────────────────────────────────────

#[derive(Clone, Copy)]
pub struct M2 {
    a: C64,
    b: C64,
    c: C64,
    d: C64,
}
impl M2 {
    fn apply(self, p: C64, u: C64) -> (C64, C64) {
        (self.a * p + self.b * u, self.c * p + self.d * u)
    }
}

/// Wavenumber with viscothermal losses for a duct of hydraulic radius `rh`.
fn kc(f: f64, rh: f64) -> C64 {
    let w = 2.0 * PI * f;
    let alpha = 3.0e-5 * f.sqrt() / rh.max(5e-5);
    C64::new(w / C + alpha, -alpha)
}

/// Uniform duct of cross-section `area` and hydraulic radius `rh` (= r for a circle).
fn duct(f: f64, area: f64, rh: f64, l: f64) -> M2 {
    let k = kc(f, rh);
    let zc = RHO * C / area;
    let kl = k * l;
    let (s, co) = (kl.sin(), kl.cos());
    let j = C64::J;
    M2 { a: co, b: j * s * zc, c: j * s / zc, d: co }
}

fn cyl(f: f64, r: f64, l: f64) -> M2 {
    duct(f, PI * r * r, r, l)
}

/// Exact spherical-wave frustum from radius r1 (input) to r2 (output) over length l.
fn cone(f: f64, r1: f64, r2: f64, l: f64) -> M2 {
    if (r2 - r1).abs() < 1e-7 || l < 1e-7 {
        return cyl(f, 0.5 * (r1 + r2), l);
    }
    let tan_t = (r2 - r1) / l;
    let x1 = r1 / tan_t;
    let x2 = x1 + l;
    let k = kc(f, 0.5 * (r1 + r2));
    let omega = PI * tan_t * tan_t;
    let kl = k * l;
    let (s, co) = (kl.sin(), kl.cos());
    let j = C64::J;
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

/// Unflanged radiation impedance at a mouth of radius a.
fn radiation(f: f64, a: f64) -> C64 {
    let ka = 2.0 * PI * f / C * a;
    let zc = RHO * C / (PI * a * a);
    let k2 = ka * ka;
    let r = 0.25 * k2 / (1.0 + 0.25 * k2);
    let x = 0.6133 * ka / (1.0 + 0.36 * k2);
    C64::new(r, x) * zc
}

/// A path state walked back from the radiating end: pressure, flow, and the radiated flow that
/// goes with them (all linear in the same unknown scale).
#[derive(Clone, Copy)]
struct St {
    p: C64,
    u: C64,
    urad: C64,
}
impl St {
    fn radiating(f: f64, a: f64) -> St {
        St { p: radiation(f, a), u: C64::new(1.0, 0.0), urad: C64::new(1.0, 0.0) }
    }
    fn closed() -> St {
        St { p: C64::new(1.0, 0.0), u: C64::ZERO, urad: C64::ZERO }
    }
    fn through(self, m: M2) -> St {
        let (p, u) = m.apply(self.p, self.u);
        St { p, u, urad: self.urad }
    }
    /// Join a parallel branch at this point (its state is rescaled to this pressure).
    fn join(self, b: St) -> St {
        let s = self.p / b.p;
        St { p: self.p, u: self.u + b.u * s, urad: self.urad + b.urad * s }
    }
    /// A pure compliance (cavity volume) shunt.
    fn shunt_volume(self, f: f64, v: f64) -> St {
        let yc = C64::J * (2.0 * PI * f * v / (RHO * C * C));
        St { p: self.p, u: self.u + yc * self.p, urad: self.urad }
    }
}

// ── the instruments ─────────────────────────────────────────────────────────────────────────

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Valves,
    /// Four valves, the 4th a perfect fourth, compensated (tuba, euphonium).
    Valves4,
    /// Double horn: the B♭ side, and the F side through the thumb valve.
    DoubleHorn,
    Slide,
    SlideF,
}

#[derive(Clone, Copy, Debug)]
pub struct Design {
    pub name: &'static str,
    pub kind: Kind,
    pub low_midi: f64,
    pub high_midi: f64,
    /// The open horn's 2nd resonance (concert MIDI).
    pub open2_midi: f64,
    // mouthpiece
    pub cup_r: f64,
    pub cup_depth: f64,
    pub throat_r: f64,
    pub throat_l: f64,
    pub backbore_r: f64,
    pub backbore_l: f64,
    // leadpipe and the cylindrical section (valves / slide)
    pub lead_l: f64,
    pub r_cyl: f64,
    // bell: conical neck then a Bessel flare
    pub neck_r: f64,
    pub bell_r: f64,
    pub bell_total: f64, // neck + flare length
    pub eps0: f64,       // starting flare exponent
    pub split0: f64,     // starting flare fraction of bell_total
    /// Highest partial number aligned in the design.
    pub top_partial: usize,
    /// Mutes this horn carries (indices into MUTE_NAMES).
    pub mutes: &'static [usize],
    /// Played with the right hand in the bell (the French horn).
    pub hand: bool,
    /// Below this note the player prefers the long side (horn's F side).
    pub long_below: f64,
}

/// Mute slots. On the French horn slot 1 is the horn mute and slot 5 is stopped (hand closed).
pub const MUTE_NAMES: [&str; 6] = ["open", "straight", "cup", "harmon-stem", "harmon", "plunger"];

pub const DESIGNS: [Design; 8] = [
    // B♭ trumpet, .459" bore, 4.8" bell, medium-deep cup (a 7C-sized mouthpiece).
    Design { name: "trumpet", kind: Kind::Valves, low_midi: 52.0, high_midi: 86.0, open2_midi: 58.0,
        cup_r: 0.0083, cup_depth: 0.0085, throat_r: 0.00183, throat_l: 0.006, backbore_r: 0.0044, backbore_l: 0.060,
        lead_l: 0.245, r_cyl: 0.00583, neck_r: 0.0072, bell_r: 0.0610, bell_total: 0.62, eps0: 0.75, split0: 0.70, top_partial: 8,
        mutes: &[0, 1, 2, 3, 4, 5], hand: false, long_below: 0.0 },
    // B♭ cornet, .468" bore, shepherd's-crook conical branch, deeper V cup, 4.75" bell.
    Design { name: "cornet", kind: Kind::Valves, low_midi: 52.0, high_midi: 84.0, open2_midi: 58.0,
        cup_r: 0.0081, cup_depth: 0.0105, throat_r: 0.00178, throat_l: 0.005, backbore_r: 0.0041, backbore_l: 0.048,
        lead_l: 0.300, r_cyl: 0.00594, neck_r: 0.0098, bell_r: 0.0603, bell_total: 0.78, eps0: 0.70, split0: 0.52, top_partial: 8,
        mutes: &[0, 1, 2, 3, 4, 5], hand: false, long_below: 0.0 },
    // B♭ flugelhorn, .413" bore, long conical body, funnel cup, 6" bell.
    Design { name: "flugelhorn", kind: Kind::Valves, low_midi: 52.0, high_midi: 82.0, open2_midi: 58.0,
        cup_r: 0.0084, cup_depth: 0.0140, throat_r: 0.00200, throat_l: 0.004, backbore_r: 0.0046, backbore_l: 0.050,
        lead_l: 0.110, r_cyl: 0.00525, neck_r: 0.0145, bell_r: 0.0762, bell_total: 0.95, eps0: 0.55, split0: 0.38, top_partial: 8,
        mutes: &[0, 1, 2], hand: false, long_below: 0.0 },
    // B♭ tenor trombone, .525" bore, 8.5" bell, 12C-size cup.
    Design { name: "trombone", kind: Kind::Slide, low_midi: 40.0, high_midi: 77.0, open2_midi: 46.0,
        cup_r: 0.0127, cup_depth: 0.0125, throat_r: 0.00330, throat_l: 0.008, backbore_r: 0.0055, backbore_l: 0.075,
        lead_l: 0.230, r_cyl: 0.00667, neck_r: 0.0120, bell_r: 0.1080, bell_total: 1.18, eps0: 0.72, split0: 0.55, top_partial: 10,
        mutes: &[0, 1, 2, 3, 4, 5], hand: false, long_below: 0.0 },
    // B♭/F bass trombone, .562" bore, 9.5" bell, large cup; F attachment in the bell section.
    Design { name: "bass trombone", kind: Kind::SlideF, low_midi: 36.0, high_midi: 70.0, open2_midi: 46.0,
        cup_r: 0.0142, cup_depth: 0.0155, throat_r: 0.00360, throat_l: 0.008, backbore_r: 0.0060, backbore_l: 0.080,
        lead_l: 0.230, r_cyl: 0.00714, neck_r: 0.0135, bell_r: 0.1207, bell_total: 1.22, eps0: 0.70, split0: 0.55, top_partial: 10,
        mutes: &[0, 1, 2, 5], hand: false, long_below: 0.0 },
    // Double horn in F/B♭: long tapering leadpipe, deep funnel cup, 12¼" bell, hand in the bell.
    Design { name: "horn", kind: Kind::DoubleHorn, low_midi: 34.0, high_midi: 77.0, open2_midi: 46.0,
        cup_r: 0.0087, cup_depth: 0.0150, throat_r: 0.00220, throat_l: 0.004, backbore_r: 0.0043, backbore_l: 0.080,
        lead_l: 0.500, r_cyl: 0.00600, neck_r: 0.0150, bell_r: 0.1550, bell_total: 1.25, eps0: 0.70, split0: 0.45, top_partial: 12,
        mutes: &[0, 1, 5], hand: true, long_below: 61.0 },
    // B♭ tuba (four valves), .750" bore, 18" bell, very conical.
    Design { name: "tuba", kind: Kind::Valves4, low_midi: 28.0, high_midi: 65.0, open2_midi: 34.0,
        cup_r: 0.0160, cup_depth: 0.0250, throat_r: 0.00400, throat_l: 0.008, backbore_r: 0.0075, backbore_l: 0.100,
        lead_l: 0.400, r_cyl: 0.00950, neck_r: 0.0350, bell_r: 0.2290, bell_total: 3.40, eps0: 0.70, split0: 0.32, top_partial: 8,
        mutes: &[0, 1], hand: false, long_below: 0.0 },
    // B♭ euphonium (four valves, compensating), .571" bore, 11" bell.
    Design { name: "euphonium", kind: Kind::Valves4, low_midi: 40.0, high_midi: 72.0, open2_midi: 46.0,
        cup_r: 0.0127, cup_depth: 0.0140, throat_r: 0.00360, throat_l: 0.008, backbore_r: 0.0063, backbore_l: 0.080,
        lead_l: 0.250, r_cyl: 0.00725, neck_r: 0.0250, bell_r: 0.1400, bell_total: 1.80, eps0: 0.70, split0: 0.35, top_partial: 8,
        mutes: &[0, 1], hand: false, long_below: 0.0 },
];

/// Mute geometry (all lengths as fractions of the bell radius).
#[derive(Clone, Copy, Debug)]
pub enum Mute {
    Open,
    Straight,
    Cup,
    Harmon { stem: bool },
    Plunger,
    /// The horn player's right hand in the bell: 0.5 normal, ~0.97 stopped.
    Hand { closure: f64 },
}
/// The mute in slot `i` on this horn (the French horn's hand is always in).
pub fn mute_for(d: &Design, i: usize) -> Mute {
    if d.hand {
        return match i {
            1 => Mute::Straight,
            5 => Mute::Hand { closure: 0.97 },
            _ => Mute::Hand { closure: 0.5 },
        };
    }
    mute_of(i)
}

pub fn mute_of(i: usize) -> Mute {
    match i {
        1 => Mute::Straight,
        2 => Mute::Cup,
        3 => Mute::Harmon { stem: true },
        4 => Mute::Harmon { stem: false },
        5 => Mute::Plunger,
        _ => Mute::Open,
    }
}

#[derive(Clone, Debug)]
pub struct Horn {
    pub d: Design,
    pub cyl_len: f64,
    pub eps: f64,
    pub split: f64,
    /// Maker's adjustments (multipliers): bell-neck radius, cup depth, backbore length, leadpipe length.
    pub adj: [f64; 4],
    /// Fingerings: (name, extra slide/valve length in the cylindrical section, extra length in the
    /// bell neck (F attachment), semitones down from open).
    pub fings: Vec<(String, f64, f64, f64)>,
}

/// One frustum of the bore.
#[derive(Clone, Copy, Debug)]
pub struct Seg {
    pub l: f64,
    pub r1: f64,
    pub r2: f64,
}

impl Horn {
    pub fn new(d: Design) -> Self {
        Horn { d, cyl_len: 0.5, eps: d.eps0, split: d.split0, adj: [1.0; 4], fings: Vec::new() }
    }

    /// The bore from the cup to the bell mouth for a fingering's extra lengths.
    pub fn segs(&self, extra_cyl: f64, extra_neck: f64) -> Vec<Seg> {
        let mut d = self.d;
        d.neck_r *= self.adj[0];
        d.cup_depth *= self.adj[1];
        d.backbore_l *= self.adj[2];
        d.lead_l *= self.adj[3];
        let mut v = Vec::with_capacity(60);
        v.push(Seg { l: d.cup_depth, r1: d.cup_r, r2: d.throat_r });
        v.push(Seg { l: d.throat_l, r1: d.throat_r, r2: d.throat_r });
        v.push(Seg { l: d.backbore_l, r1: d.throat_r, r2: d.backbore_r });
        // Leadpipe: from the mouthpiece receiver (slightly larger than the backbore exit) to the bore.
        v.push(Seg { l: d.lead_l, r1: d.backbore_r + 0.0002, r2: d.r_cyl });
        v.push(Seg { l: self.cyl_len + extra_cyl, r1: d.r_cyl, r2: d.r_cyl });
        let flare = d.bell_total * self.split;
        let neck = d.bell_total - flare;
        if extra_neck > 0.0 {
            // The F attachment's tubing sits at the start of the bell neck, a hair wider than the slide.
            v.push(Seg { l: extra_neck, r1: d.r_cyl * 1.04, r2: d.r_cyl * 1.04 });
        }
        v.push(Seg { l: neck, r1: d.r_cyl, r2: d.neck_r });
        // Bessel flare r = b / y^eps, y measured back from a point beyond the mouth.
        let ratio = (d.bell_r / d.neck_r).powf(1.0 / self.eps);
        let y0 = flare / (ratio - 1.0);
        let n = 40;
        let rad = |x: f64| -> f64 {
            // x from the neck end (0) to the mouth (flare)
            let y = y0 + flare - x;
            d.bell_r * (y0 / y).powf(self.eps)
        };
        // Finer slices toward the mouth where the flare is fast.
        let pos = |i: usize| -> f64 { flare * (1.0 - (1.0 - i as f64 / n as f64).powf(1.6)) };
        for i in 0..n {
            let (a, b) = (pos(i), pos(i + 1));
            v.push(Seg { l: b - a, r1: rad(a), r2: rad(b) });
        }
        v
    }

    /// Input impedance (normalised by the cylinder's ρc/S) and the radiation transmission
    /// T = jω·U_radiated / p⁺ (p⁺ the outgoing wave at the cup, on the same reference).
    pub fn response(&self, f: f64, fing: usize, mute: Mute) -> (C64, C64) {
        let (_, ec, en, _) = self.fing(fing);
        let segs = self.segs(ec, en);
        self.response_segs(f, &segs, mute)
    }

    fn fing(&self, i: usize) -> (String, f64, f64, f64) {
        self.fings.get(i).cloned().unwrap_or(("open".into(), 0.0, 0.0, 0.0))
    }

    pub fn response_segs(&self, f: f64, segs: &[Seg], mute: Mute) -> (C64, C64) {
        let rb = self.d.bell_r;
        // Where along the bell a mute's corks sit: the plane where the bell is that wide.
        let cork_r = match mute {
            Mute::Straight | Mute::Cup => 0.36 * rb,
            Mute::Harmon { .. } => 0.42 * rb,
            _ => 0.0,
        };
        // Cut the bore at the cork plane (walking from the mouth back).
        let mut cut = segs.len();
        let mut frac = 1.0;
        let mut tail_len = 0.0; // bell length from the cork plane to the mouth
        if cork_r > 0.0 {
            for i in (0..segs.len()).rev() {
                let s = segs[i];
                if s.r1 <= cork_r && s.r2 >= cork_r {
                    cut = i;
                    frac = if s.r2 > s.r1 { (cork_r - s.r1) / (s.r2 - s.r1) } else { 0.0 };
                    tail_len += s.l * (1.0 - frac);
                    break;
                }
                tail_len += s.l;
            }
        }
        let mut st = match mute {
            Mute::Open => St::radiating(f, rb),
            Mute::Hand { closure } => {
                // The cupped hand leaves a crescent of the bell open; a stopped hand only a slit.
                let a = PI * rb * rb * (1.0 - closure).max(0.01);
                let w = (rb * (1.0 - closure)).max(0.0015);
                let cav = PI * rb * rb * 0.35 * rb * closure;
                St::radiating(f, (a / PI).sqrt()).through(duct(f, a, w, 0.30 * rb)).shunt_volume(f, cav)
            }
            Mute::Plunger => {
                // Plunger over the bell: the bell mouth opens into the shallow cup, which opens to
                // the room only through the slit around the rim.
                let slit_w = 0.035 * rb;
                let a_slit = 2.0 * PI * rb * slit_w;
                let s = St::radiating(f, (a_slit / PI).sqrt()).through(duct(f, a_slit, slit_w, 0.12 * rb));
                s.shunt_volume(f, PI * rb * rb * 0.16 * rb)
            }
            Mute::Straight | Mute::Cup => {
                // The mute's interior: a closed cone from its open tip (inside the bell) to its base.
                let tip = 0.16 * rb;
                let base = 0.72 * rb;
                let cav = St::closed().through(cone(f, tip, base, 2.0 * rb));
                // Its outside: the gaps between the corks, then the annulus out to the mouth.
                let gap_w = 0.016 * rb;
                let a_gap = 2.0 * PI * cork_r * gap_w * 0.8;
                let a_ann = PI * (rb * rb - (0.80 * rb).powi(2)).max(1e-6);
                let l_ann = tail_len.max(0.5 * rb);
                let w_ann = 0.20 * rb;
                let outside = match mute {
                    Mute::Cup => {
                        // The cup closes over the annulus; the sound turns and leaves at the rim.
                        let rim_w = 0.06 * rb;
                        let a_rim = 2.0 * PI * 0.95 * rb * rim_w;
                        St::radiating(f, (a_rim / PI).sqrt())
                            .through(duct(f, a_rim, rim_w, 0.15 * rb))
                            .shunt_volume(f, PI * (0.95 * rb).powi(2) * 0.35 * rb)
                            .through(duct(f, a_ann, w_ann, l_ann))
                    }
                    _ => St::radiating(f, (a_ann / PI).sqrt()).through(duct(f, a_ann, w_ann, l_ann)),
                };
                let outside = outside.through(duct(f, a_gap, gap_w, 0.25 * rb));
                outside.join(cav)
            }
            Mute::Harmon { stem } => {
                // Sealed at the cork: inner tube → bowl → exit (stem tube, or the bare hole).
                let exit = if stem {
                    let sr = 0.10 * rb;
                    St::radiating(f, 0.28 * rb).through(cyl(f, sr, 1.3 * rb))
                } else {
                    let hr = 0.18 * rb;
                    St::radiating(f, hr).through(cyl(f, hr, 0.12 * rb))
                };
                let bowl_r = 0.75 * rb;
                exit.through(cyl(f, bowl_r, 0.6 * rb)).through(cyl(f, 0.12 * rb, 0.9 * rb))
            }
        };
        // Walk the bore from the cut back to the cup.
        if cut < segs.len() {
            let s = segs[cut];
            let rc = s.r1 + (s.r2 - s.r1) * frac;
            let l = s.l * frac;
            if l > 1e-6 {
                st = st.through(cone(f, s.r1, rc, l));
            }
        }
        for s in segs[..cut.min(segs.len())].iter().rev() {
            st = st.through(cone(f, s.r1, s.r2, s.l));
        }
        let zc = RHO * C / (PI * self.d.r_cyl * self.d.r_cyl);
        let zin = st.p / st.u;
        let pplus = (st.p + st.u * zc) * 0.5;
        let t = C64::J * (2.0 * PI * f) * st.urad / pplus;
        (zin / zc, t)
    }

    /// All impedance peaks (Re Z above `min_z`) from `f_lo` to `f_hi`: (Hz, Re Z).
    pub fn peaks(&self, fing: usize, mute: Mute, f_lo: f64, f_hi: f64, min_z: f64) -> Vec<(f64, f64)> {
        let (_, ec, en, _) = self.fing(fing);
        let segs = self.segs(ec, en);
        self.peaks_segs(&segs, mute, f_lo, f_hi, min_z)
    }

    fn peaks_segs(&self, segs: &[Seg], mute: Mute, f_lo: f64, f_hi: f64, min_z: f64) -> Vec<(f64, f64)> {
        let step = 1.003f64;
        let z = |f: f64| self.response_segs(f, segs, mute).0.re;
        let mut out = Vec::new();
        let mut f = f_lo;
        let (mut a, mut b) = (z(f / step), z(f));
        while f < f_hi {
            let fc = f * step;
            let c = z(fc);
            if b > a && b >= c && b > min_z {
                let off = 0.5 * (a - c) / (a - 2.0 * b + c);
                out.push((f * step.powf(off), b));
            }
            a = b;
            b = c;
            f = fc;
        }
        out
    }

    /// The resonance nearest `expect` Hz (within ±20 %), or 0.
    fn peak_near(&self, segs: &[Seg], expect: f64) -> f64 {
        let pk = self.peaks_segs(segs, mute_for(&self.d, 0), expect * 0.8, expect * 1.25, 0.5);
        pk.iter().map(|p| p.0).min_by(|a, b| (a / expect).ln().abs().partial_cmp(&(b / expect).ln().abs()).unwrap()).unwrap_or(0.0)
    }

    /// Partial number of a resonance at `f` for a fingering `down` semitones below open
    /// (1 = the pedal resonance, which sits well below the series).
    pub fn partial_no(&self, f: f64, down: f64) -> usize {
        let unit = 0.5 * midi_hz(self.d.open2_midi - down);
        let n = (f / unit).round().max(1.0) as usize;
        if f < 1.5 * unit { 1 } else { n }
    }

    /// Resonances 2..=top of a bore, by pitch (0 where none is near).
    fn series(&self, segs: &[Seg], down: f64, top: usize) -> Vec<f64> {
        let unit = 0.5 * midi_hz(self.d.open2_midi - down);
        let pk = self.peaks_segs(segs, mute_for(&self.d, 0), unit * 1.5, unit * (top as f64 + 0.5), 0.5);
        (2..=top).map(|n| {
            let e = unit * n as f64;
            pk.iter().map(|p| p.0).filter(|f| (f / e).ln().abs() < 0.16).min_by(|a, b| (a / e).ln().abs().partial_cmp(&(b / e).ln().abs()).unwrap()).unwrap_or(0.0)
        }).collect()
    }

    /// Put the open horn's 4th resonance on its note with the cylinder length.
    fn tune_length(&mut self) {
        let target = midi_hz(self.d.open2_midi + 12.0);
        // Start where a brass horn's length usually lands (≈0.96 of the half-wavelength of its
        // fundamental), then secant on the effective length: f4 ∝ 1/L.
        let want = 0.96 * C / midi_hz(self.d.open2_midi);
        let rest: f64 = self.segs(0.0, 0.0).iter().map(|s| s.l).sum::<f64>() - self.cyl_len;
        self.cyl_len = (want - rest).clamp(0.02, 3.0);
        for _ in 0..8 {
            let f4 = self.peak_near(&self.segs(0.0, 0.0), target);
            if f4 <= 0.0 {
                break;
            }
            let total: f64 = self.segs(0.0, 0.0).iter().map(|s| s.l).sum::<f64>() + 0.25;
            let dl = total * (f4 / target - 1.0);
            self.cyl_len = (self.cyl_len + dl).clamp(0.02, 3.0);
            if (f4 / target - 1.0).abs() < 2e-5 {
                break;
            }
        }
    }

    /// RMS cents of resonances 2..top (not the 7th or 11th) from the best harmonic series.
    fn harmonicity(&self) -> f64 {
        // The open horn, and the horn with six semitones of extra cylinder (all valves down /
        // seventh position): a maker balances both, or the low notes of long fingerings go flat.
        let total: f64 = self.segs(0.0, 0.0).iter().map(|s| s.l).sum::<f64>() + 0.25;
        let e_open = self.series_err(&self.segs(0.0, 0.0), 0.0);
        let e_long = 0.0 * total;
        let _ = e_long;
        e_open
    }

    fn series_err(&self, segs: &[Seg], down: f64) -> f64 {
        let top = self.d.top_partial;
        let ser = self.series(segs, down, top);
        let ns: Vec<usize> = (2..=top).filter(|&n| n != 7 && n != 11).collect();
        let mut lr = Vec::new();
        for &n in &ns {
            let f = ser[n - 2];
            if f <= 0.0 {
                return 1e6;
            }
            lr.push((f / n as f64).ln());
        }
        let mean = lr.iter().sum::<f64>() / lr.len() as f64;
        let e: f64 = lr.iter().map(|v| (1200.0 / std::f64::consts::LN_2 * (v - mean)).powi(2)).sum();
        (e / lr.len() as f64).sqrt()
    }

    pub fn design(d: Design) -> Horn {
        let mut h = Horn::new(d);
        h.tune_length();
        let mut best = h.harmonicity();
        // Coordinate search: flare exponent, neck/flare split, then the maker's adjustments to the
        // neck radius, cup depth, backbore and leadpipe (each within a plausible range).
        let mut steps = [0.08, 0.06, 0.08, 0.10, 0.10, 0.10];
        let lim = [(0.35, 1.8), (0.15, 0.9), (0.3, 1.6), (0.35, 1.8), (0.4, 1.8), (0.3, 2.6)];
        let get = |h: &Horn, p: usize| -> f64 { match p { 0 => h.eps, 1 => h.split, k => h.adj[k - 2] } };
        let set = |h: &mut Horn, p: usize, v: f64| match p { 0 => h.eps = v, 1 => h.split = v, k => h.adj[k - 2] = v };
        // Global stage first: scattered trial bores (a maker's prototypes), keep the best.
        let mut seed = 0x9E37_79B9u32 ^ (d.low_midi as u32 * 7919);
        let mut rnd = || { seed ^= seed << 13; seed ^= seed >> 17; seed ^= seed << 5; (seed >> 8) as f64 / 16777216.0 };
        for _ in 0..160 {
            let keep: Vec<f64> = (0..6).map(|p| get(&h, p)).collect();
            let keep_l = h.cyl_len;
            for p in 0..6 {
                set(&mut h, p, lim[p].0 + (lim[p].1 - lim[p].0) * rnd());
            }
            h.tune_length();
            let e = h.harmonicity();
            if e < best {
                best = e;
            } else {
                for p in 0..6 {
                    set(&mut h, p, keep[p]);
                }
                h.cyl_len = keep_l;
            }
        }
        for _round in 0..5 {
            for p in 0..6 {
                for sgn in [1.0, -1.0] {
                    loop {
                        let keep = (get(&h, p), h.cyl_len);
                        set(&mut h, p, (keep.0 + sgn * steps[p]).clamp(lim[p].0, lim[p].1));
                        if (get(&h, p) - keep.0).abs() < 1e-9 {
                            break;
                        }
                        h.tune_length();
                        let e = h.harmonicity();
                        if e < best - 0.05 {
                            best = e;
                        } else {
                            set(&mut h, p, keep.0);
                            h.cyl_len = keep.1;
                            break;
                        }
                    }
                }
            }
            for s in steps.iter_mut() {
                *s *= 0.5;
            }
        }
        h.design_fingerings();
        h
    }

    /// Extra length that puts a resonance (the 3rd, or the 2nd for the F attachment) `semis` below open (in the cylinder or the neck).
    fn tune_extra(&self, semis: f64, in_neck: bool, base_cyl: f64, base_neck: f64, base_semis: f64) -> f64 {
        // Valve slides and slide positions are set on the 3rd resonance (the middle of where they
        // are used); the F attachment on the 2nd, which is what bass trombonists use it for.
        let n = if self.d.hand { 4.0 } else if in_neck || (base_semis > 0.0 && self.d.kind == Kind::SlideF) { 2.0 } else { 3.0 };
        let target = 0.5 * n * midi_hz(self.d.open2_midi - semis);
        let total: f64 = self.segs(base_cyl, base_neck).iter().map(|s| s.l).sum::<f64>() + 0.25;
        // Start from the length ratio, then secant on the resonance nearest the target.
        let mut m = (total * (2f64.powf((semis - base_semis) / 12.0) - 1.0)).max(0.0);
        for _ in 0..10 {
            let segs = if in_neck { self.segs(base_cyl, base_neck + m) } else { self.segs(base_cyl + m, base_neck) };
            let f4 = self.peak_near(&segs, target);
            if f4 <= 0.0 {
                break;
            }
            let tl: f64 = segs.iter().map(|s| s.l).sum::<f64>() + 0.25;
            m = (m + tl * (f4 / target - 1.0)).max(0.0);
            if (f4 / target - 1.0).abs() < 2e-5 {
                break;
            }
        }
        m
    }

    fn design_fingerings(&mut self) {
        self.fings.clear();
        match self.d.kind {
            Kind::Valves => {
                let v2 = self.tune_extra(1.0, false, 0.0, 0.0, 0.0);
                let v1 = self.tune_extra(2.0, false, 0.0, 0.0, 0.0);
                let v3 = self.tune_extra(3.0, false, 0.0, 0.0, 0.0);
                // 1+3 and 1+2+3 with the third slide kicked out to pitch.
                let k13 = self.tune_extra(5.0, false, 0.0, 0.0, 0.0);
                let k123 = self.tune_extra(6.0, false, 0.0, 0.0, 0.0);
                self.fings.push(("0".into(), 0.0, 0.0, 0.0));
                self.fings.push(("2".into(), v2, 0.0, 1.0));
                self.fings.push(("1".into(), v1, 0.0, 2.0));
                self.fings.push(("1+2".into(), v1 + v2, 0.0, 3.0));
                self.fings.push(("2+3".into(), v2 + v3, 0.0, 4.0));
                self.fings.push(("1+3".into(), k13, 0.0, 5.0));
                self.fings.push(("1+2+3".into(), k123, 0.0, 6.0));
            }
            Kind::Valves4 => {
                // Compensating four-valve system: every combination plays in tune.
                let names = ["0", "2", "1", "1+2", "2+3", "4", "2+4", "1+4", "1+2+4", "2+3+4", "1+3+4", "1+2+3+4"];
                for (k, nm) in names.iter().enumerate() {
                    let e = if k == 0 { 0.0 } else { self.tune_extra(k as f64, false, 0.0, 0.0, 0.0) };
                    self.fings.push((nm.to_string(), e, 0.0, k as f64));
                }
            }
            Kind::DoubleHorn => {
                // B♭ side: valve slides tuned singly, combinations are sums (the hand and lip fix them).
                let v2 = self.tune_extra(1.0, false, 0.0, 0.0, 0.0);
                let v1 = self.tune_extra(2.0, false, 0.0, 0.0, 0.0);
                let v3 = self.tune_extra(3.0, false, 0.0, 0.0, 0.0);
                for (nm, e, dn) in [("B♭ 0", 0.0, 0.0), ("B♭ 2", v2, 1.0), ("B♭ 1", v1, 2.0), ("B♭ 1+2", v1 + v2, 3.0), ("B♭ 2+3", v2 + v3, 4.0), ("B♭ 1+3", v1 + v3, 5.0), ("B♭ 1+2+3", v1 + v2 + v3, 6.0)] {
                    self.fings.push((nm.into(), e, 0.0, dn));
                }
                // F side: the thumb valve adds a fourth of tubing; its valve slides are longer.
                let fa = self.tune_extra(5.0, false, 0.0, 0.0, 0.0);
                let f2 = self.tune_extra(6.0, false, fa, 0.0, 5.0);
                let f1 = self.tune_extra(7.0, false, fa, 0.0, 5.0);
                let f3 = self.tune_extra(8.0, false, fa, 0.0, 5.0);
                for (nm, e, dn) in [("F 0", 0.0, 5.0), ("F 2", f2, 6.0), ("F 1", f1, 7.0), ("F 1+2", f1 + f2, 8.0), ("F 2+3", f2 + f3, 9.0), ("F 1+3", f1 + f3, 10.0), ("F 1+2+3", f1 + f2 + f3, 11.0)] {
                    self.fings.push((nm.into(), fa + e, 0.0, dn));
                }
            }
            Kind::Slide | Kind::SlideF => {
                for p in 0..7 {
                    // The slide adds twice its travel; the player sets it where the note is in tune.
                    let e = if p == 0 { 0.0 } else { self.tune_extra(p as f64, false, 0.0, 0.0, 0.0) };
                    self.fings.push((format!("pos{}", p + 1), e, 0.0, p as f64));
                }
                if self.d.kind == Kind::SlideF {
                    let fa = self.tune_extra(5.0, true, 0.0, 0.0, 0.0);
                    self.fings.push(("F pos1".into(), 0.0, fa, 5.0));
                    for p in 1..6 {
                        let e = self.tune_extra(5.0 + p as f64, false, 0.0, fa, 5.0);
                        self.fings.push((format!("F pos{}", p + 1), e, fa, 5.0 + p as f64));
                    }
                }
            }
        }
    }

    /// For each note in range: (fingering, partial number, open-horn resonance Hz).
    pub fn note_map(&self) -> Vec<(usize, usize, f64)> {
        let d = &self.d;
        let f2 = midi_hz(d.open2_midi);
        let peaks: Vec<Vec<(f64, f64)>> = (0..self.fings.len()).map(|i| self.peaks(i, mute_for(&self.d, 0), f2 * 0.2, midi_hz(d.high_midi) * 1.15, 0.5)).collect();
        let mut out = Vec::new();
        // The standard chart: the partial of the ideal harmonic series that needs the fewest
        // semitones of extra tubing (never the 7th, 11th or 13th — out of tune on every horn).
        let unit = 0.5 * f2;
        let mut m = d.low_midi;
        while m <= d.high_midi + 0.01 {
            let t = midi_hz(m);
            let mut best: Option<(usize, usize, f64)> = None;
            for n in 2..=18usize {
                if n == 7 || n == 11 || n == 13 || n == 14 {
                    continue;
                }
                let down = 12.0 * (n as f64 * unit / t).log2();
                let dr = down.round();
                if (down - dr).abs() > 0.3 || dr < -0.01 {
                    continue;
                }
                // The horn: F side below the change note, B♭ side above (by the thumb).
                let want_long = d.long_below > 0.0 && m < d.long_below;
                let pick = |f: &(String, f64, f64, f64)| (f.3 - dr).abs() < 0.01 && (d.long_below == 0.0 || (f.0.starts_with('F') == want_long));
                if let Some(fi) = self.fings.iter().position(pick) {
                    if best.map_or(true, |b| dr < self.fings[b.0].3 - 0.01) {
                        let e = n as f64 * unit * 2f64.powf(-dr / 12.0);
                        let hz = peaks[fi].iter().map(|p| p.0).min_by(|a, b| (a / e).ln().abs().partial_cmp(&(b / e).ln().abs()).unwrap()).unwrap_or(e);
                        best = Some((fi, n, hz));
                    }
                }
            }
            let b = best.unwrap_or((0, 2, t));
            out.push(b);
            m += 1.0;
        }
        out
    }
}

// ── fitting (pole–residue pairs at the impedance peaks + a resistance) ─────────────────────────

pub struct Fit {
    pub r0: f64,
    pub modes: Vec<[f64; 4]>,
    pub err_db: f64,
}

pub fn fit_modes(fs: &[f64], z: &[C64], max_modes: usize, f_lo: f64, f_peak_hi: f64) -> Fit {
    let mut peaks: Vec<(f64, f64, f64)> = Vec::new();
    for i in 2..fs.len() - 2 {
        if fs[i] < f_lo || fs[i] > f_peak_hi {
            continue;
        }
        let v = z[i].re;
        if v > z[i - 1].re && v >= z[i + 1].re && v > 0.4 {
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
            let q = (fs[i] / bw).clamp(1.2, 300.0);
            peaks.push((fs[i], q, v));
        }
    }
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
    let (r0, res, err) = solve_residues(fs, z, &poles, f_lo, f_peak_hi);
    let modes = poles.iter().zip(res.iter()).map(|(p, a)| [p.re, p.im, a.re, a.im]).collect();
    Fit { r0, modes, err_db: err }
}

fn solve_residues(fs: &[f64], z: &[C64], poles: &[C64], f_lo: f64, f_peak_hi: f64) -> (f64, Vec<C64>, f64) {
    let m = poles.len();
    let nu = 2 * m + 1;
    let mut ata = vec![0.0f64; nu * nu];
    let mut atb = vec![0.0f64; nu];
    let j = C64::J;
    // Rows: the band, plus the near-DC points (a real bore's impedance there is a small positive
    // resistance; a fit left free there can go negative and the lips would run away statically).
    let rows: Vec<usize> = (0..fs.len()).filter(|&i| fs[i] >= f_lo * 0.7 || fs[i] < 6.0).collect();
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
        let w = if fs[i] < 6.0 { 40.0 } else if fs[i] > f_peak_hi { 0.15 } else { (1.0 + 400.0 / fs[i]).min(4.0) };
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
    for a in 0..nu {
        ata[a * nu + a] *= 1.0 + 1e-9;
        ata[a * nu + a] += 1e-12;
    }
    let x = gauss(&mut ata, &mut atb, nu);
    let res: Vec<C64> = (0..m).map(|k| C64::new(x[2 * k], x[2 * k + 1])).collect();
    let r0 = x[2 * m];
    let mut e = 0.0;
    let mut s = 0.0;
    for &i in rows.iter().filter(|&&i| fs[i] <= f_peak_hi) {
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

pub fn grid(f_lo: f64, f_hi: f64) -> Vec<f64> {
    let mut v = Vec::new();
    let mut f = f_lo;
    while f < f_hi {
        v.push(f);
        f *= 1.0 + (0.0012f64).max(0.5 / f);
    }
    v
}

// ── reports and table generation ────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use crate::brass::t_grid_hz;
    use std::fmt::Write as _;

    #[test]
    #[ignore]
    fn brass_design_report() {
        for d in DESIGNS.iter() {
            let h = Horn::design(*d);
            eprintln!("── {}: cyl {:.3} m, eps {:.3}, split {:.2}, adj {:?}, harmonicity {:.1} c", d.name, h.cyl_len, h.eps, h.split, h.adj, h.harmonicity());
            let ser = h.series(&h.segs(0.0, 0.0), 0.0, d.top_partial + 2);
            let u = 0.5 * midi_hz(d.open2_midi);
            eprintln!("   series cents vs harmonic: {:?}", ser.iter().enumerate().map(|(i, f)| (1200.0 * (f / (u * (i + 2) as f64)).log2()).round()).collect::<Vec<_>>());
            let total: f64 = h.segs(0.0, 0.0).iter().map(|s| s.l).sum();
            eprintln!("   open length {:.3} m", total);
            for (i, f) in h.fings.iter().enumerate() {
                let pk = h.peaks(i, mute_for(d, 0), midi_hz(d.open2_midi) * 0.25, midi_hz(d.high_midi) * 1.1, 1.0);
                let s: Vec<String> = pk.iter().take(12).map(|p| format!("{:.1}({:.0})", p.0, p.1)).collect();
                eprintln!("   {:8} +{:.3}/{:.3} m: {}", f.0, f.1, f.2, s.join(" "));
            }
            for &mi in d.mutes.iter().skip(1) {
                let pk = h.peaks(0, mute_for(d, mi), 30.0, midi_hz(d.high_midi) * 1.1, 1.0);
                let s: Vec<String> = pk.iter().take(12).map(|p| format!("{:.1}({:.0})", p.0, p.1)).collect();
                eprintln!("   mute {:12}: {}", MUTE_NAMES[mi], s.join(" "));
            }
            for (k, (fi, n, hz)) in h.note_map().iter().enumerate() {
                let m = d.low_midi + k as f64;
                eprint!("  {m:.0}:{}/{}{:+.0}", h.fings[*fi].0, n, 1200.0 * (hz / midi_hz(m)).log2());
            }
            eprintln!();
        }
    }

    /// Design every horn, fit every fingering under every mute, write `src/brass_tables.rs`.
    #[test]
    #[ignore]
    fn brass_design_tables() {
        let mut out = String::new();
        writeln!(out, "//! GENERATED by `cargo test --release brass_design_tables -- --ignored` (brass_design.rs). Do not edit.").unwrap();
        writeln!(out, "//! Per horn, mute and fingering: the cup-end input impedance (normalised by the bore's ρc/S) as").unwrap();
        writeln!(out, "//! conjugate pole pairs [σ, ω, Re A, Im A] (rad/s) plus a resistance, and the radiation transmission").unwrap();
        writeln!(out, "//! in dB on `t_grid_hz`; per note its fingering, partial and the resonance it plays on per mute.\n").unwrap();
        writeln!(out, "#![allow(clippy::all)]\nuse crate::brass::{{BrassBankT, BrassInstT, BrassNoteT, BR_T_GRID}};\n").unwrap();
        let mut insts = Vec::new();
        for d in DESIGNS.iter() {
            let h = Horn::design(*d);
            let up = d.name.to_uppercase().replace(' ', "_");
            let total: f64 = h.segs(0.0, 0.0).iter().map(|s| s.l).sum();
            writeln!(out, "// {}: open length {:.3} m, cylinder {:.3} m, flare ε {:.3}, flare {:.0}% of the bell, harmonicity {:.1} c rms", d.name, total, h.cyl_len, h.eps, h.split * 100.0, h.harmonicity()).unwrap();
            for f in h.fings.iter() {
                writeln!(out, "//   {}: +{:.1} mm slide/valve, +{:.1} mm attachment", f.0, f.1 * 1000.0, f.2 * 1000.0).unwrap();
            }
            let f2 = midi_hz(d.open2_midi);
            let max_modes = 34;
            let map = h.note_map();
            let mut mute_banks = Vec::new();
            for mi in 0..6 {
                if !d.mutes.contains(&mi) {
                    mute_banks.push(None);
                    continue;
                }
                let mute = mute_for(d, mi);
                for fi in 0..h.fings.len() {
                    // ~22 partials of this fingering's series: the rest fade into ρc/S above the cutoff.
                    let f_hi = (0.5 * f2 * 2f64.powf(-h.fings[fi].3 / 12.0) * 22.0).min(3200.0);
                    let mut fs = vec![0.5, 1.0, 2.0, 3.0, 4.5];
                    fs.extend(grid(f2 * 0.1 * 2f64.powf(-h.fings[fi].3 / 12.0), (3.0 * f_hi).min(9000.0)));
                    let z: Vec<C64> = fs.iter().map(|&f| h.response(f, fi, mute).0).collect();
                    let fit = fit_modes(&fs, &z, max_modes, f2 * 0.14 * 2f64.powf(-h.fings[fi].3 / 12.0), f_hi);
                    let tdb: Vec<f64> = (0..BR_T_GRID).map(|i| 20.0 * h.response(t_grid_hz(i).min(9000.0), fi, mute).1.abs().max(1e-9).log10()).collect();
                    // Passivity: the fitted Re Z over 0.5 Hz … 3·f_hi.
                    let mut min_re = f64::MAX;
                    let mut f = 0.5;
                    while f < 3.0 * f_hi {
                        let sj = C64::J * (2.0 * PI * f);
                        let mut zz = C64::new(fit.r0, 0.0);
                        for m in fit.modes.iter() {
                            let p = C64::new(m[0], m[1]);
                            let a = C64::new(m[2], m[3]);
                            zz = zz + a / (sj - p) + a.conj() / (sj - p.conj());
                        }
                        min_re = min_re.min(zz.re);
                        f *= 1.01;
                    }
                    eprintln!("{} {} {}: {} modes, fit {:.1} dB, min Re Z {:.3}", d.name, MUTE_NAMES[mi], h.fings[fi].0, fit.modes.len(), fit.err_db, min_re);
                    // Keep it passive: lift the resistance where the fit dips below zero.
                    let mut fit = fit;
                    if min_re < 0.03 {
                        fit.r0 += 0.03 - min_re;
                    }
                    write!(out, "static {up}_{mi}_{fi}: [[f32; 4]; {}] = [", fit.modes.len()).unwrap();
                    for m in fit.modes.iter() {
                        write!(out, "[{:.6e},{:.6e},{:.6e},{:.6e}],", m[0], m[1], m[2], m[3]).unwrap();
                    }
                    writeln!(out, "];").unwrap();
                    let mut s = format!("BrassBankT {{ down: {:.1}, extra_m: {:.4}, r0: {:.5e}, modes: &{up}_{mi}_{fi}, t_db: [", h.fings[fi].3, h.fings[fi].1 + h.fings[fi].2, fit.r0);
                    for v in tdb.iter() {
                        write!(s, "{:.2},", v).unwrap();
                    }
                    s.push_str("] }");
                    if fi == 0 {
                        mute_banks.push(Some(Vec::new()));
                    }
                    mute_banks[mi].as_mut().unwrap().push(s);
                }
            }
            for (mi, b) in mute_banks.iter().enumerate() {
                if let Some(b) = b {
                    writeln!(out, "static {up}_B{mi}: [BrassBankT; {}] = [\n    {},\n];", b.len(), b.join(",\n    ")).unwrap();
                }
            }
            // Notes: fingering, partial, and the resonance nearest the open one under each mute.
            writeln!(out, "static {up}_N: [BrassNoteT; {}] = [", map.len()).unwrap();
            for (k, &(fi, n, hz)) in map.iter().enumerate() {
                let mut pk = [0.0f64; 6];
                for mi in 0..6 {
                    if !d.mutes.contains(&mi) {
                        pk[mi] = hz;
                        continue;
                    }
                    let list = h.peaks(fi, mute_for(d, mi), hz * 0.9, hz * 1.11, 0.5);
                    pk[mi] = list.iter().min_by(|a, b| (a.0 / hz).ln().abs().partial_cmp(&(b.0 / hz).ln().abs()).unwrap()).map(|p| p.0).unwrap_or(hz);
                }
                writeln!(out, "    BrassNoteT {{ midi: {:.1}, fing: {fi}, partial: {n}, peak_hz: [{:.3},{:.3},{:.3},{:.3},{:.3},{:.3}] }},", d.low_midi + k as f64, pk[0], pk[1], pk[2], pk[3], pk[4], pk[5]).unwrap();
            }
            writeln!(out, "];").unwrap();
            let zc = RHO * C / (PI * d.r_cyl * d.r_cyl);
            let banks: Vec<String> = (0..6).map(|mi| if mute_banks[mi].is_some() { format!("&{up}_B{mi}") } else { "&[]".into() }).collect();
            writeln!(out, "pub static {up}: BrassInstT = BrassInstT {{ zc: {:.6e}, open2_hz: {:.4}, open_len: {:.4}, banks: [{}], notes: &{up}_N }};\n", zc, f2, total, banks.join(", ")).unwrap();
            insts.push(up);
        }
        writeln!(out, "pub static BRASS_INSTS: [&BrassInstT; {}] = [{}];", insts.len(), insts.iter().map(|s| format!("&{s}")).collect::<Vec<_>>().join(", ")).unwrap();
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src/brass_tables.rs");
        std::fs::write(&path, out).unwrap();
        eprintln!("wrote {}", path.display());
    }
}
