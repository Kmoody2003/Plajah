//! In-model microphones (param block 3400+, ABI 29).
//!
//! A real instrument isn't one point source. A guitar's strings, top plate and soundhole air
//! radiate from different places with different directivity, a piano's bass and treble ends of
//! the soundboard are a metre apart, and a sax radiates its low notes from the open tone holes
//! and only its top end from the bell. A close mic hears those parts in a balance set by where
//! it is. That balance is what the placement changes, so the mic must sit inside the model.
//!
//! Each supported model publishes up to four radiator signals ("taps"). The voices sum them into
//! the tap bus instead of the stereo output. This stage puts each tap at its physical position
//! and hears it from mic A (mono, the spot mic) and optionally a spaced pair B (far mics). For
//! every tap × mic path it computes:
//!   - time of flight r/c (fractional delay; the closest A path is the zero, so B arrives late
//!     unless Align is on);
//!   - spherical spreading 1/r;
//!   - radiator directivity: below ka = 1 a radiator is omni, above it beams along its axis;
//!   - mic polar pattern A + (1−A)·cosθ, with the near-field gradient term (1 + c/(jωr)) that
//!     is the proximity effect, so the bass lift depends on each radiator's own distance;
//!   - diaphragm off-axis loss above c/(π·d);
//!   - a floor reflection (image source).
//! The diffuse room is not here. The strip's Mic & Placement device adds it in model mode, and
//! its long-tail convolution is the part that can move to the GPU. This stage is short
//! per-sample work and stays on the CPU (see feedback_gpu_offload_rule).

use crate::params::Params;

pub const MIC_BASE: u32 = 3400;
pub const MF_ON: u32 = 0;
pub const MF_SPOT: u32 = 1; // 0..3, same order as the placement names for the source
pub const MF_DIST_A: u32 = 2; // cm
pub const MF_MIC_A: u32 = 3; // 0..13 (fx/micModels.ts order)
pub const MF_PATTERN_A: u32 = 4; // 0..5 omni … figure-8 (multi-pattern mics only)
pub const MF_ANGLE_A: u32 = 5; // degrees the mic is turned off the spot
pub const MF_MIC_B: u32 = 6; // -1 none
pub const MF_DIST_B: u32 = 7; // m
pub const MF_PATTERN_B: u32 = 8;
pub const MF_BLEND: u32 = 9; // 0 all A … 1 all B
pub const MF_ALIGN: u32 = 10; // B time-aligned to A
pub const MF_SPACING_B: u32 = 11; // m between the pair
pub const MF_FLOOR: u32 = 12; // 0..1 floor reflection
pub const MF_COUNT: u32 = 13;

pub const NTAP: usize = 4;
const C: f32 = 343.0;
const DL: usize = 4096;
const NMIC: usize = 3; // A, B left, B right

/// (pattern A value or −1 when the mic's pattern is selectable, diaphragm cm, proximity scale).
/// Order = MIC_MODELS in services/melos/beats/fx/micModels.ts (mirrors MICS in plajah-fx studio.rs).
const MICS: [(f32, f32, f32); 14] = [
    (-1.0, 2.6, 1.0), (-1.0, 2.6, 1.0), (-1.0, 2.6, 1.0), (-1.0, 2.6, 1.0), (-1.0, 2.5, 1.0),
    (0.5, 1.3, 1.0), (0.5, 2.0, 1.0), (0.5, 2.2, 0.9), (0.5, 3.0, 1.0), (0.42, 2.6, 0.25),
    (0.0, 4.0, 1.2), (0.0, 3.0, 1.1), (0.4, 3.0, 0.9), (1.0, 0.7, 0.0),
];
const PATTERNS: [f32; 6] = [1.0, 0.7, 0.5, 0.37, 0.25, 0.0];

/// A radiating part: position (m; per-body axes), axis it faces, effective radius (m), its
/// nominal share of the instrument's output (for level normalisation only), and how hard it
/// beams: 1 for a rigid piston (a bell, a port); ~0.3 for a wooden plate, whose top end comes
/// from many small vibrating patches and so spreads far more evenly than a bell's.
#[derive(Clone, Copy)]
struct Rad { pos: [f32; 3], axis: [f32; 3], radius: f32, share: f32, beam: f32 }
const NO: Rad = Rad { pos: [0.0; 3], axis: [0.0, 0.0, 1.0], radius: 0.0, share: 0.0, beam: 1.0 };
/// A placement: the point the mic is aimed at, and the direction it comes from.
#[derive(Clone, Copy)]
struct Spot { target: [f32; 3], from: [f32; 3] }
#[derive(Clone, Copy)]
struct Body { rads: [Rad; NTAP], spots: [Spot; 4], height: f32, far: [f32; 3] }

pub const BODY_NONE: u8 = 0;
pub const BODY_GUITAR: u8 = 1;
pub const BODY_PIANO: u8 = 2;
pub const BODY_VIOLIN: u8 = 3;
pub const BODY_SAX: u8 = 4;
pub const BODY_FLUTE: u8 = 5;
pub const BODY_CLARINET: u8 = 6;
pub const BODY_TRUMPET: u8 = 7;
pub const BODY_BRASS: u8 = 8;
pub const BODY_UPRIGHT_PIANO: u8 = 9;
/// Hand drum (goblet, barrel, kettle, hourglass, taiko): positions for a head radius of 1 m,
/// scaled to the drum's real head size.
pub const BODY_DRUM: u8 = 10;
/// Frame drum: open-backed head, also scaled to the head size.
pub const BODY_FRAME_DRUM: u8 = 11;
/// Cello (scale 1) / double bass (scale ~1.55): upright body standing on its endpin.
pub const BODY_CELLO: u8 = 12;
/// French horn: the bell faces back.
pub const BODY_HORN: u8 = 13;
/// Tuba / euphonium: the bell faces up.
pub const BODY_TUBA: u8 = 14;

const fn r(pos: [f32; 3], axis: [f32; 3], radius: f32, share: f32) -> Rad { Rad { pos, axis, radius, share, beam: 1.0 } }
/// A plate / panel radiator (gentle beaming).
const fn pl(pos: [f32; 3], axis: [f32; 3], radius: f32, share: f32) -> Rad { Rad { pos, axis, radius, share, beam: 0.3 } }
const fn s(target: [f32; 3], from: [f32; 3]) -> Spot { Spot { target, from } }

/// Bodies. Axes: guitar/violin — x toward the neck/scroll, y up the body's width, z out of the
/// top. Piano — x along the keyboard (bass −), z from the keys toward the tail, y up. Winds — y
/// up the instrument, z toward the listener.
static BODIES: [Body; 15] = [
    // 0 none
    Body { rads: [NO; 4], spots: [s([0.0; 3], [0.0, 0.0, 1.0]); 4], height: 1.0, far: [0.0, 0.3, 1.0] },
    // 1 guitar: taps strings, top plate, soundhole air. Places: 12th fret, soundhole, bridge, lower bout.
    Body {
        rads: [pl([0.16, 0.0, 0.01], [0.0, 0.0, 1.0], 0.012, 0.06), pl([-0.13, 0.0, 0.0], [0.0, 0.0, 1.0], 0.16, 0.64), r([0.0, 0.0, 0.0], [0.0, 0.0, 1.0], 0.045, 0.3), NO],
        spots: [s([0.30, 0.0, 0.0], [0.15, 0.0, 1.0]), s([0.0, 0.0, 0.0], [0.0, 0.0, 1.0]), s([-0.13, 0.0, 0.0], [0.0, 0.0, 1.0]), s([-0.22, -0.08, 0.0], [-0.3, -0.3, 1.0])],
        height: 0.75, far: [0.0, 0.35, 1.0],
    },
    // 2 grand piano: hammers (bass end), soundboard bass, soundboard treble, hammers (treble end).
    // Places: hammers, mid strings, bend, lid opening.
    Body {
        rads: [r([-0.45, 0.0, 0.12], [0.0, 1.0, 0.0], 0.02, 0.1), pl([-0.35, 0.0, 1.0], [0.0, 1.0, 0.0], 0.5, 0.4), pl([0.35, 0.0, 0.5], [0.0, 1.0, 0.0], 0.33, 0.4), r([0.45, 0.0, 0.12], [0.0, 1.0, 0.0], 0.02, 0.1)],
        spots: [s([0.0, 0.0, 0.15], [0.0, 1.0, -0.15]), s([0.0, 0.0, 0.7], [0.0, 1.0, 0.0]), s([0.45, 0.0, 1.1], [0.2, 1.0, 0.1]), s([0.65, 0.25, 0.8], [1.0, 0.45, 0.0])],
        // Far pair: the pianist's perspective (bass left, treble right), up and out over the tail.
        height: 0.72, far: [0.0, 0.8, 1.0],
    },
    // 3 violin: bridge/strings, top plate, f-hole air, back plate. Places: above the bridge,
    // f-hole, over the top, scroll side.
    Body {
        rads: [r([0.0, 0.0, 0.03], [0.0, 0.0, 1.0], 0.01, 0.2), pl([-0.05, 0.0, 0.0], [0.0, 0.0, 1.0], 0.1, 0.4), r([0.0, -0.04, 0.0], [0.0, 0.0, 1.0], 0.02, 0.25), pl([-0.05, 0.0, -0.04], [0.0, 0.0, -1.0], 0.1, 0.15)],
        spots: [s([0.0, 0.0, 0.03], [0.0, 0.0, 1.0]), s([0.0, -0.04, 0.0], [0.0, -0.2, 1.0]), s([-0.03, 0.0, 0.0], [0.0, 0.5, 1.0]), s([0.3, 0.0, 0.0], [0.6, 0.0, 1.0])],
        height: 1.35, far: [0.0, 0.5, 1.0],
    },
    // 4 sax: tone holes, bell. Places: bell, keys/body, above (bell + keys), distance.
    Body {
        rads: [r([0.0, 0.12, 0.04], [0.0, 0.0, 1.0], 0.02, 0.55), r([0.06, -0.22, 0.08], [0.0, 0.5, 0.87], 0.06, 0.45), NO, NO],
        spots: [s([0.06, -0.22, 0.08], [0.0, 0.5, 0.87]), s([0.0, 0.12, 0.04], [0.0, 0.0, 1.0]), s([0.03, 0.0, 0.06], [0.0, 0.7, 0.7]), s([0.0, 0.0, 0.0], [0.0, 0.2, 1.0])],
        height: 1.05, far: [0.0, 0.3, 1.0],
    },
    // 5 flute: embouchure, open holes, foot. Places: embouchure, keys, above, distance.
    Body {
        rads: [r([-0.25, 0.0, 0.0], [0.0, 0.3, 1.0], 0.006, 0.45), r([0.08, 0.0, 0.0], [0.0, 0.3, 1.0], 0.007, 0.4), r([0.33, 0.0, 0.0], [1.0, 0.0, 0.0], 0.009, 0.15), NO],
        spots: [s([-0.25, 0.0, 0.0], [0.0, 0.2, 1.0]), s([0.08, 0.0, 0.0], [0.0, 0.0, 1.0]), s([0.0, 0.0, 0.0], [0.0, 1.0, 0.3]), s([0.0, 0.0, 0.0], [0.0, 0.2, 1.0])],
        height: 1.4, far: [0.0, 0.3, 1.0],
    },
    // 6 clarinet / double reeds: tone holes, bell (pointing down and out). Places as flute.
    Body {
        rads: [r([0.0, -0.18, 0.03], [0.0, 0.0, 1.0], 0.012, 0.6), r([0.0, -0.55, 0.12], [0.0, -0.8, 0.6], 0.035, 0.4), NO, NO],
        spots: [s([0.0, 0.05, 0.03], [0.0, 0.3, 1.0]), s([0.0, -0.18, 0.03], [0.0, 0.0, 1.0]), s([0.0, -0.2, 0.05], [0.0, 1.0, 0.5]), s([0.0, -0.2, 0.0], [0.0, 0.2, 1.0])],
        height: 1.2, far: [0.0, 0.3, 1.0],
    },
    // 7 trumpet: the bell. Places: on axis, off axis, above the bell, section distance.
    Body {
        rads: [r([0.0, 0.0, 0.0], [0.0, 0.0, 1.0], 0.062, 1.0), NO, NO, NO],
        spots: [s([0.0; 3], [0.0, 0.0, 1.0]), s([0.0; 3], [0.71, 0.0, 0.71]), s([0.0; 3], [0.0, 1.0, 0.25]), s([0.0; 3], [0.0, 0.15, 1.0])],
        height: 1.45, far: [0.0, 0.15, 1.0],
    },
    // 8 low brass / horn: a big bell. Places: bell, off axis, behind (horn), section distance.
    Body {
        rads: [r([0.0, 0.0, 0.0], [0.0, 0.0, 1.0], 0.12, 1.0), NO, NO, NO],
        spots: [s([0.0; 3], [0.0, 0.0, 1.0]), s([0.0; 3], [0.71, 0.0, 0.71]), s([0.0; 3], [0.0, 0.2, -1.0]), s([0.0; 3], [0.0, 0.15, 1.0])],
        height: 1.3, far: [0.0, 0.15, 1.0],
    },
    // 9 upright piano: hammers (bass end), board bass, board treble, hammers (treble end). The
    // board stands at the back facing away from the player. Places: open top, soundboard (back),
    // keyboard, toe board. x along the keys, y up, z toward the player.
    Body {
        // The board faces the wall, but its sound wraps round the case (over the open top, under
        // the keybed), so it beams less than a grand's open board: plate beam 0.15.
        rads: [r([-0.45, 0.35, -0.05], [0.0, 1.0, 0.0], 0.02, 0.1), Rad { pos: [-0.35, 0.25, -0.25], axis: [0.0, 0.0, -1.0], radius: 0.45, share: 0.4, beam: 0.15 }, Rad { pos: [0.35, 0.45, -0.25], axis: [0.0, 0.0, -1.0], radius: 0.33, share: 0.4, beam: 0.15 }, r([0.45, 0.35, -0.05], [0.0, 1.0, 0.0], 0.02, 0.1)],
        spots: [s([0.0, 0.7, -0.15], [0.0, 1.0, 0.1]), s([0.0, 0.3, -0.3], [0.0, 0.1, -1.0]), s([0.0, 0.0, 0.25], [0.0, 0.3, 1.0]), s([0.0, -0.45, 0.1], [0.0, -0.2, 1.0])],
        height: 0.9, far: [0.0, 0.6, 1.0],
    },
    // 10 hand drum (unit head radius): struck head, port / resonant head, shell, rattles or wires.
    // Places: top at the rim, top centre, below / port, room. y up out of the head.
    Body {
        rads: [Rad { pos: [0.0, 0.0, 0.0], axis: [0.0, 1.0, 0.0], radius: 1.0, share: 0.55, beam: 0.6 }, r([0.0, -1.6, 0.0], [0.0, -1.0, 0.0], 0.6, 0.2), pl([1.0, -0.8, 0.0], [1.0, 0.0, 0.0], 0.8, 0.15), pl([0.0, -0.05, 0.0], [0.0, 1.0, 0.0], 0.6, 0.1)],
        spots: [s([0.85, 0.0, 0.0], [0.3, 1.0, 0.2]), s([0.0, 0.0, 0.0], [0.0, 1.0, 0.0]), s([0.0, -1.6, 0.0], [0.0, -1.0, 0.4]), s([0.0, 0.0, 0.0], [0.0, 0.5, 1.0])],
        height: 0.85, far: [0.0, 0.5, 1.0],
    },
    // 11 frame drum (unit head radius): head front, head back (open frame), jingles at the rim.
    Body {
        rads: [Rad { pos: [0.0, 0.0, 0.0], axis: [0.0, 0.0, 1.0], radius: 1.0, share: 0.65, beam: 0.6 }, Rad { pos: [0.0, 0.0, -0.06], axis: [0.0, 0.0, -1.0], radius: 1.0, share: 0.25, beam: 0.6 }, NO, pl([0.95, 0.0, 0.0], [1.0, 0.0, 0.0], 0.12, 0.1)],
        spots: [s([0.85, 0.0, 0.0], [0.2, 0.0, 1.0]), s([0.0, 0.0, 0.0], [0.0, 0.0, 1.0]), s([0.0, 0.0, -0.06], [0.0, 0.0, -1.0]), s([0.0, 0.0, 0.0], [0.0, 0.4, 1.0])],
        height: 1.2, far: [0.0, 0.4, 1.0],
    },
    // 12 cello (scale 1; the double bass is ~1.55): bridge, top, f-holes, back. y up the neck, z out
    // of the top. Places: f-hole, bridge, fingerboard, floor / endpin.
    Body {
        rads: [pl([0.0, -0.05, 0.04], [0.0, 0.0, 1.0], 0.02, 0.1), pl([0.0, -0.15, 0.0], [0.0, 0.0, 1.0], 0.22, 0.45), r([0.08, -0.05, 0.0], [0.0, 0.0, 1.0], 0.03, 0.3), pl([0.0, -0.15, -0.12], [0.0, 0.0, -1.0], 0.22, 0.15)],
        spots: [s([0.08, -0.05, 0.0], [0.3, 0.0, 1.0]), s([0.0, -0.05, 0.04], [0.0, 0.2, 1.0]), s([0.0, 0.3, 0.05], [0.0, 0.2, 1.0]), s([0.0, -0.45, 0.0], [0.0, -0.5, 1.0])],
        height: 0.6, far: [0.0, 0.35, 1.0],
    },
    // 13 French horn: the bell faces back and a little down, toward the player's right. Places:
    // bell (close, at its side), off axis (in front, beside the player), behind (on the bell's
    // axis, the classic horn mic), section distance (out front: the horn is heard indirectly).
    Body {
        rads: [r([0.0, 0.0, 0.0], [0.15, -0.2, -1.0], 0.15, 1.0), NO, NO, NO],
        spots: [s([0.0; 3], [0.7, -0.1, -0.7]), s([0.0; 3], [0.71, 0.0, 0.71]), s([0.0; 3], [0.15, -0.1, -1.0]), s([0.0; 3], [0.0, 0.15, 1.0])],
        height: 1.2, far: [0.0, 0.15, 1.0],
    },
    // 14 tuba / euphonium: the bell faces up. Places: over the bell, off-axis, behind, distance.
    Body {
        rads: [r([0.0, 0.0, 0.0], [0.0, 1.0, 0.15], 0.22, 1.0), NO, NO, NO],
        spots: [s([0.0; 3], [0.0, 1.0, 0.2]), s([0.0; 3], [0.0, 0.3, 1.0]), s([0.0; 3], [0.0, 0.3, -1.0]), s([0.0; 3], [0.0, 0.15, 1.0])],
        height: 1.4, far: [0.0, 0.2, 1.0],
    },
];

/// Whether a body has a mic geometry (the instrument chooses its body; NONE = not supported).
pub fn supported(body: u8) -> bool { body != BODY_NONE && (body as usize) < BODIES.len() }

fn norm(v: [f32; 3]) -> [f32; 3] {
    let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt().max(1e-6);
    [v[0] / l, v[1] / l, v[2] / l]
}
fn sub(a: [f32; 3], b: [f32; 3]) -> [f32; 3] { [a[0] - b[0], a[1] - b[1], a[2] - b[2]] }
fn add(a: [f32; 3], b: [f32; 3], k: f32) -> [f32; 3] { [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]] }
fn dot(a: [f32; 3], b: [f32; 3]) -> f32 { a[0] * b[0] + a[1] * b[1] + a[2] * b[2] }
fn cross(a: [f32; 3], b: [f32; 3]) -> [f32; 3] { [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] }
fn len(v: [f32; 3]) -> f32 { dot(v, v).sqrt() }
/// A body at another size: positions, radii and aim points scale (and the height, for an
/// instrument that stands on the floor).
fn scaled(b: &Body, k: f32, height_too: bool) -> Body {
    let mut o = *b;
    if (k - 1.0).abs() < 1e-6 { return o; }
    for r in o.rads.iter_mut() {
        for c in r.pos.iter_mut() { *c *= k; }
        r.radius *= k;
    }
    for sp in o.spots.iter_mut() { for c in sp.target.iter_mut() { *c *= k; } }
    if height_too { o.height *= k; }
    o
}

fn one_pole(fc: f32, sr: f32) -> f32 { 1.0 - (-std::f32::consts::TAU * fc / sr).exp() }

/// One tap → one mic, direct and floor.
#[derive(Clone, Copy, Default)]
struct Path {
    on: bool,
    delay: f32,
    g: f32,
    // radiator bands: omni below ka = 1, beaming above, beaming harder above ka = 4
    ar: f32, ar2: f32, hr: f32, hr2: f32, lr: f32, lr2: f32,
    // diaphragm band split
    am: f32, hm: f32, lm: f32,
    // pattern: pressure share, gradient share × cosθ, proximity c/r × prox / sr
    pa: f32, pg: f32, kp: f32, leak: f32, integ: f32,
    // floor image
    fdelay: f32, fg: f32,
}

#[derive(Clone, Copy, PartialEq)]
struct Key { body: u8, scale: f32, v: [f32; MF_COUNT as usize] }

pub struct MicField {
    sr: f32,
    pub taps: [[f32; crate::engine::MAX_BLOCK]; NTAP],
    dl: [Box<[f32; DL]>; NTAP],
    w: usize,
    paths: [[Path; NTAP]; NMIC],
    ga: f32,
    gb: f32,
    b_on: bool,
    key: Option<Key>,
}

impl MicField {
    pub fn new(sr: f32) -> Self {
        Self {
            sr,
            taps: [[0.0; crate::engine::MAX_BLOCK]; NTAP],
            dl: [Box::new([0.0; DL]), Box::new([0.0; DL]), Box::new([0.0; DL]), Box::new([0.0; DL])],
            w: 0,
            paths: [[Path::default(); NTAP]; NMIC],
            ga: 1.0,
            gb: 0.0,
            b_on: false,
            key: None,
        }
    }

    pub fn on(p: &Params) -> bool { p.get(MIC_BASE + MF_ON) > 0.5 }

    pub fn clear(&mut self, frames: usize) {
        for t in self.taps.iter_mut() { t[..frames].fill(0.0); }
    }

    fn update(&mut self, body: u8, scale: f32, p: &Params) {
        let mut v = [0.0f32; MF_COUNT as usize];
        for (i, x) in v.iter_mut().enumerate() { *x = p.get(MIC_BASE + i as u32); }
        let scale = scale.clamp(0.02, 4.0);
        let key = Key { body, scale, v };
        if self.key == Some(key) { return; }
        self.key = Some(key);
        let sr = self.sr;
        let b = &scaled(&BODIES[(body as usize).min(BODIES.len() - 1)], scale, body == BODY_CELLO);
        let spot = b.spots[(v[MF_SPOT as usize].round().clamp(0.0, 3.0)) as usize];
        let up = [0.0, 1.0, 0.0];

        // Mic A: out from the spot along `from`, turned off-axis by Angle.
        let dir = norm(spot.from);
        let dist_a = (v[MF_DIST_A as usize] / 100.0).clamp(0.01, 8.0);
        let pos_a = add(spot.target, dir, dist_a);
        let side = if dot(dir, up).abs() > 0.9 { [1.0, 0.0, 0.0] } else { norm(cross(up, dir)) };
        let ang = v[MF_ANGLE_A as usize].clamp(0.0, 180.0).to_radians();
        let axis_a = norm(add([-dir[0] * ang.cos(), -dir[1] * ang.cos(), -dir[2] * ang.cos()], side, ang.sin()));
        let mic = |m: f32| MICS[(m.round().max(0.0) as usize).min(MICS.len() - 1)];
        let pat = |m: (f32, f32, f32), pi: f32| if m.0 < 0.0 { PATTERNS[(pi.round().clamp(0.0, 5.0)) as usize] } else { m.0 };
        let ma = mic(v[MF_MIC_A as usize]);
        let a_share = pat(ma, v[MF_PATTERN_A as usize]);

        // Mic B: a spaced pair out along the body's far direction, aimed at the instrument.
        let mb_i = v[MF_MIC_B as usize].round();
        self.b_on = mb_i >= 0.0 && (mb_i as usize) < MICS.len();
        let mb = mic(mb_i.max(0.0));
        let b_share = pat(mb, v[MF_PATTERN_B as usize]);
        let far = norm(b.far);
        let dist_b = v[MF_DIST_B as usize].clamp(0.3, 10.0);
        let centre_b = add([0.0; 3], far, dist_b);
        let lat = if dot(far, up).abs() > 0.9 { [1.0, 0.0, 0.0] } else { norm(cross(up, far)) };
        let half = 0.5 * v[MF_SPACING_B as usize].clamp(0.0, 3.0);
        let pos_bl = add(centre_b, lat, -half);
        let pos_br = add(centre_b, lat, half);

        let mics: [([f32; 3], [f32; 3], (f32, f32, f32), f32); NMIC] = [
            (pos_a, axis_a, ma, a_share),
            (pos_bl, norm(sub([0.0; 3], pos_bl)), mb, b_share),
            (pos_br, norm(sub([0.0; 3], pos_br)), mb, b_share),
        ];
        let floor_amt = v[MF_FLOOR as usize].clamp(0.0, 1.0);
        let h = b.height;
        let leak = (-std::f32::consts::TAU * 25.0 / sr).exp();
        let mut min_a = f32::MAX;
        let mut min_b = f32::MAX;
        for (mi, &(mpos, maxis, mdef, share)) in mics.iter().enumerate() {
            if mi > 0 && !self.b_on {
                for t in 0..NTAP { self.paths[mi][t].on = false; }
                continue;
            }
            let mut r_ref = f32::MAX;
            for rad in b.rads.iter().filter(|r| r.radius > 0.0) { r_ref = r_ref.min(len(sub(rad.pos, mpos))); }
            let r_ref = r_ref.max(0.03);
            let mut norm_sum = 0.0;
            for (t, rad) in b.rads.iter().enumerate() {
                let path = &mut self.paths[mi][t];
                if rad.radius <= 0.0 { *path = Path::default(); continue; }
                let vv = sub(rad.pos, mpos);
                let rr = len(vv).max(0.02);
                let u = [vv[0] / rr, vv[1] / rr, vv[2] / rr]; // mic → radiator
                let cos_th = dot(maxis, u);
                let cos_ph = dot(norm(rad.axis), [-u[0], -u[1], -u[2]]);
                let pattern = share + (1.0 - share) * cos_th;
                path.on = true;
                path.delay = rr / C * sr;
                path.g = r_ref / rr;
                // Radiator: omni below ka = 1, beaming above it, narrower again above ka = 4
                // (a piston's beam narrows as 1/ka; −8 dB at 45° for a trumpet bell at 6 kHz).
                let f1 = C / (std::f32::consts::TAU * rad.radius);
                path.ar = one_pole(f1.clamp(60.0, 0.45 * sr), sr);
                path.ar2 = one_pole((4.0 * f1).clamp(60.0, 0.45 * sr), sr);
                let dph = 0.5 * (1.0 + cos_ph);
                path.hr = dph.powf(2.0 * rad.beam).max(0.06);
                path.hr2 = dph.powf(6.0 * rad.beam).max(0.06);
                // Diaphragm off-axis loss above c / (π d).
                path.am = one_pole((C / (std::f32::consts::PI * mdef.1 / 100.0)).clamp(1500.0, 0.45 * sr), sr);
                path.hm = 0.35 + 0.65 * 0.5 * (1.0 + cos_th);
                path.pa = share;
                path.pg = (1.0 - share) * cos_th;
                path.kp = mdef.2 * C / rr / sr;
                path.leak = leak;
                // Floor: the radiator mirrored under the floor (instrument centre at height h).
                let img = [rad.pos[0], -2.0 * h - rad.pos[1], rad.pos[2]];
                let fv = sub(img, mpos);
                let fr = len(fv).max(0.02);
                let fcos = dot(maxis, [fv[0] / fr, fv[1] / fr, fv[2] / fr]);
                path.fdelay = fr / C * sr;
                path.fg = floor_amt * 0.45 * (r_ref / fr) * (share + (1.0 - share) * fcos);
                norm_sum += path.g * rad.share * pattern.abs().max(0.15);
                if mi == 0 { min_a = min_a.min(path.delay); } else { min_b = min_b.min(path.delay); }
            }
            // Level: a mic in the far field hears the instrument's usual balance (sum of shares =
            // 1); up close the nearest part dominates — keep the overall level near unity.
            let comp = (1.0 / norm_sum.max(0.05)).min(6.0);
            for t in 0..NTAP {
                let path = &mut self.paths[mi][t];
                path.g *= comp;
                path.fg *= comp;
            }
        }
        // The closest A path is time zero. B keeps its real extra flight time unless aligned.
        let shift_b = if v[MF_ALIGN as usize] > 0.5 && self.b_on { min_b - min_a } else { 0.0 };
        let max_d = (DL - 4) as f32;
        for mi in 0..NMIC {
            for t in 0..NTAP {
                let path = &mut self.paths[mi][t];
                let sh = if mi == 0 { min_a } else { min_a + shift_b };
                path.delay = (path.delay - sh).clamp(0.0, max_d);
                path.fdelay = (path.fdelay - sh).clamp(0.0, max_d);
            }
        }
        let blend = if self.b_on { v[MF_BLEND as usize].clamp(0.0, 1.0) } else { 0.0 };
        let th = blend * std::f32::consts::FRAC_PI_2;
        self.ga = th.cos();
        self.gb = th.sin();
    }

    #[inline]
    fn read(buf: &[f32; DL], w: usize, d: f32) -> f32 {
        // Hermite (4-point) fractional read, d samples back from the newest (w − 1).
        let di = d.floor();
        let f = d - di;
        let i = (w + DL * 2 - 1 - di as usize) % DL;
        let xm1 = buf[(i + 1) % DL];
        let x0 = buf[i];
        let x1 = buf[(i + DL - 1) % DL];
        let x2 = buf[(i + DL - 2) % DL];
        let c1 = 0.5 * (x1 - xm1);
        let c2 = xm1 - 2.5 * x0 + 2.0 * x1 - 0.5 * x2;
        let c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
        ((c3 * f + c2) * f + c1) * f + x0
    }

    /// Mix the tap bus into the output through the mics. `body` comes from the active engine.
    /// `scale` sizes bodies drawn at unit size (drums by head radius in m, the cello body for a bass).
    #[allow(clippy::too_many_arguments)]
    pub fn process(&mut self, out: &mut [[f32; crate::engine::MAX_BLOCK]; crate::spatial::MAX_CHANNELS], frames: usize, nch: usize, body: u8, scale: f32, p: &Params) {
        if !supported(body) { return; }
        self.update(body, scale, p);
        let (ga, gb, b_on) = (self.ga, self.gb, self.b_on);
        for f in 0..frames {
            for t in 0..NTAP {
                self.dl[t][self.w] = self.taps[t][f];
            }
            self.w = (self.w + 1) % DL;
            let mut y = [0.0f32; NMIC];
            for mi in 0..NMIC {
                if mi > 0 && !b_on { break; }
                let mut acc = 0.0;
                for t in 0..NTAP {
                    let path = &mut self.paths[mi][t];
                    if !path.on { continue; }
                    let x = Self::read(&self.dl[t], self.w, path.delay);
                    path.lr += path.ar * (x - path.lr);
                    path.lr2 += path.ar2 * (x - path.lr2);
                    let x1 = path.lr + path.hr * (path.lr2 - path.lr) + path.hr2 * (x - path.lr2);
                    path.lm += path.am * (x1 - path.lm);
                    let x2 = path.lm + path.hm * (x1 - path.lm);
                    path.integ = path.integ * path.leak + x2;
                    let picked = path.pa * x2 + path.pg * (x2 + path.kp * path.integ);
                    let fl = if path.fg != 0.0 { path.fg * Self::read(&self.dl[t], self.w, path.fdelay) } else { 0.0 };
                    acc += path.g * picked + fl;
                }
                y[mi] = acc;
            }
            let (l, r) = if b_on { (ga * y[0] + gb * y[1], ga * y[0] + gb * y[2]) } else { (y[0], y[0]) };
            let (l, r) = (if l.is_finite() { l } else { 0.0 }, if r.is_finite() { r } else { 0.0 });
            if nch >= 2 {
                out[0][f] += l;
                out[1][f] += r;
            } else if nch == 1 {
                out[0][f] += 0.5 * (l + r);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn field(body: u8, set: &[(u32, f32)]) -> (MicField, Params) {
        let mut p = Params::new();
        p.set(MIC_BASE + MF_ON, 1.0);
        for &(k, v) in set { p.set(MIC_BASE + k, v); }
        let mut m = MicField::new(48000.0);
        m.update(body, 1.0, &p);
        (m, p)
    }

    /// Render a tone on one tap; return (rms L, rms R).
    fn tone(m: &mut MicField, p: &Params, body: u8, tap: usize, hz: f32) -> (f32, f32) {
        let mut out = [[0.0f32; crate::engine::MAX_BLOCK]; crate::spatial::MAX_CHANNELS];
        let (mut el, mut er, mut n) = (0.0, 0.0, 0);
        for blk in 0..200 {
            m.clear(128);
            for f in 0..128 {
                let t = (blk * 128 + f) as f32 / 48000.0;
                m.taps[tap][f] = (std::f32::consts::TAU * hz * t).sin() * 0.25;
            }
            for c in out.iter_mut() { c.fill(0.0); }
            m.process(&mut out, 128, 2, body, 1.0, p);
            if blk > 100 {
                for f in 0..128 { el += out[0][f] * out[0][f]; er += out[1][f] * out[1][f]; n += 1; }
            }
        }
        ((el / n as f32).sqrt(), (er / n as f32).sqrt())
    }

    #[test]
    fn close_on_the_soundhole_hears_the_air_more_than_at_the_fret() {
        // Same mic, same distance: at the soundhole the air tap is nearest, at the 12th fret the strings.
        let (mut hole, ph) = field(BODY_GUITAR, &[(MF_SPOT, 1.0), (MF_DIST_A, 10.0), (MF_MIC_A, 5.0)]);
        let (mut fret, pf) = field(BODY_GUITAR, &[(MF_SPOT, 0.0), (MF_DIST_A, 10.0), (MF_MIC_A, 5.0)]);
        let air_h = tone(&mut hole, &ph, BODY_GUITAR, 2, 200.0).0;
        let str_h = tone(&mut hole, &ph, BODY_GUITAR, 0, 200.0).0;
        let air_f = tone(&mut fret, &pf, BODY_GUITAR, 2, 200.0).0;
        let str_f = tone(&mut fret, &pf, BODY_GUITAR, 0, 200.0).0;
        assert!(air_h / str_h > 1.5 * air_f / str_f, "soundhole air/string {} vs fret {}", air_h / str_h, air_f / str_f);
    }

    #[test]
    fn proximity_depends_on_the_pattern() {
        // Low/high ratio rises as a cardioid comes close; an omni stays flat.
        let ratio = |mic: f32, cm: f32| {
            let (mut m, p) = field(BODY_TRUMPET, &[(MF_SPOT, 0.0), (MF_DIST_A, cm), (MF_MIC_A, mic)]);
            let lo = tone(&mut m, &p, BODY_TRUMPET, 0, 100.0).0;
            let hi = tone(&mut m, &p, BODY_TRUMPET, 0, 1000.0).0;
            lo / hi
        };
        let card = ratio(5.0, 5.0) / ratio(5.0, 200.0);
        let omni = ratio(13.0, 5.0) / ratio(13.0, 200.0);
        assert!(card > 2.0, "cardioid proximity ×{card}");
        assert!((omni - 1.0).abs() < 0.15, "omni ×{omni}");
    }

    #[test]
    fn bell_beams_its_top_end() {
        let hf = |spot: f32| {
            let (mut m, p) = field(BODY_TRUMPET, &[(MF_SPOT, spot), (MF_DIST_A, 100.0), (MF_MIC_A, 13.0)]);
            tone(&mut m, &p, BODY_TRUMPET, 0, 6000.0).0 / tone(&mut m, &p, BODY_TRUMPET, 0, 300.0).0
        };
        assert!(hf(0.0) > 1.6 * hf(1.0), "on-axis {} off-axis {}", hf(0.0), hf(1.0));
    }

    #[test]
    fn piano_pair_images_bass_left_treble_right() {
        let (mut m, p) = field(BODY_PIANO, &[(MF_SPOT, 1.0), (MF_DIST_A, 30.0), (MF_MIC_A, 2.0), (MF_MIC_B, 13.0), (MF_DIST_B, 3.0), (MF_BLEND, 1.0), (MF_SPACING_B, 1.2)]);
        let (bl, br) = tone(&mut m, &p, BODY_PIANO, 1, 300.0);
        let (tl, tr) = tone(&mut m, &p, BODY_PIANO, 2, 300.0);
        assert!(bl > br && tr > tl, "bass {bl}/{br} treble {tl}/{tr}");
    }

    #[test]
    fn far_pair_arrives_late_unless_aligned() {
        let onset = |align: f32| {
            let (mut m, p) = field(BODY_TRUMPET, &[(MF_DIST_A, 20.0), (MF_MIC_A, 13.0), (MF_MIC_B, 13.0), (MF_DIST_B, 3.43), (MF_BLEND, 1.0), (MF_ALIGN, align), (MF_SPACING_B, 0.0)]);
            let mut out = [[0.0f32; crate::engine::MAX_BLOCK]; crate::spatial::MAX_CHANNELS];
            for blk in 0..20 {
                m.clear(128);
                if blk == 0 { m.taps[0][0] = 1.0; }
                for c in out.iter_mut() { c.fill(0.0); }
                m.process(&mut out, 128, 2, BODY_TRUMPET, 1.0, &p);
                if let Some(f) = (0..128).find(|&f| out[0][f].abs() > 0.05) { return blk * 128 + f; }
            }
            usize::MAX
        };
        let late = onset(0.0);
        let aligned = onset(1.0);
        // 3.43 m − 0.2 m ≈ 9.4 ms ≈ 452 samples later.
        assert!((430..480).contains(&late), "late {late}");
        assert!(aligned < 10, "aligned {aligned}");
    }

    #[test]
    fn finite_everywhere() {
        for body in 1..BODIES.len() as u8 {
            for spot in 0..4 {
                let (mut m, p) = field(body, &[(MF_SPOT, spot as f32), (MF_DIST_A, 2.0), (MF_MIC_A, 10.0), (MF_MIC_B, 0.0), (MF_PATTERN_B, 5.0), (MF_BLEND, 0.5), (MF_ANGLE_A, 90.0)]);
                for t in 0..NTAP {
                    let (l, r) = tone(&mut m, &p, body, t, 440.0);
                    assert!(l.is_finite() && r.is_finite() && l < 10.0 && r < 10.0, "body {body} spot {spot} tap {t}: {l} {r}");
                }
            }
        }
    }
}

/// Every engine with a geometry plays through the in-model mics: sound comes out, finite, and
/// the mic stage (not the engine's own stereo) is what makes it.
#[cfg(test)]
mod engine_tests {
    use super::*;
    use crate::engine::Engine;
    use crate::params::*;

    fn play(set: &[(u32, f32)], mic: bool, note: f32) -> (f32, usize) {
        let mut e = Engine::new(48000.0);
        for &(k, v) in set { e.set_param(k, v); }
        e.set_param(MIC_BASE + MF_ON, if mic { 1.0 } else { 0.0 });
        e.set_param(MIC_BASE + MF_DIST_A, 30.0);
        e.note_on(note, 0.85, 1, 0);
        let (mut s, mut n, mut bad) = (0.0f32, 0usize, 0usize);
        for _ in 0..300 {
            e.render(128);
            for c in 0..2 {
                for &x in &e.scratch[c][..128] {
                    if !x.is_finite() { bad += 1; } else { s += x * x; n += 1; }
                }
            }
        }
        (10.0 * ((s / n.max(1) as f32).max(1e-20)).log10(), bad)
    }

    fn check(name: &str, set: &[(u32, f32)], note: f32) {
        let (dry, b0) = play(set, false, note);
        let (wet, b1) = play(set, true, note);
        assert_eq!(b0 + b1, 0, "{name}: non-finite samples");
        assert!(dry > -70.0, "{name}: silent without mics ({dry:.1} dB)");
        assert!(wet > dry - 15.0 && wet < dry + 12.0, "{name}: in-model level off: dry {dry:.1} dB, mic {wet:.1} dB");
        eprintln!("{name}: dry {dry:.1} dB, mic {wet:.1} dB");
    }

    #[test]
    fn clavis_grand_and_upright() {
        check("grand", &[(CLAVIS_BASE + CL_ENABLE, 1.0), (CLAVIS_BASE + CL_ENGINE, 0.0), (CLAVIS_BASE + CL_MODEL, 0.0)], 48.0);
        check("upright", &[(CLAVIS_BASE + CL_ENABLE, 1.0), (CLAVIS_BASE + CL_ENGINE, 0.0), (CLAVIS_BASE + CL_MODEL, 6.0)], 60.0);
    }

    #[test]
    fn soma_drums() {
        check("goblet", &[(SOMA_BASE + SM_ENABLE, 1.0), (SOMA_BASE + SM_CAVITY_TYPE, 1.0)], 60.0);
        check("frame", &[(SOMA_BASE + SM_ENABLE, 1.0), (SOMA_BASE + SM_CAVITY_TYPE, 5.0)], 60.0);
    }

    #[test]
    fn orchestra_families() {
        check("violin", &[(ARCO_BASE + AR_ENABLE, 1.0), (ARCO_BASE + AR_INSTRUMENT, 0.0)], 67.0);
        check("cello", &[(ARCO_BASE + AR_ENABLE, 1.0), (ARCO_BASE + AR_INSTRUMENT, 2.0)], 48.0);
        check("trumpet", &[(CORNU_BASE + CN_ENABLE, 1.0), (CORNU_BASE + CN_INSTRUMENT, 0.0)], 65.0);
        check("horn", &[(CORNU_BASE + CN_ENABLE, 1.0), (CORNU_BASE + CN_INSTRUMENT, 5.0)], 55.0);
        check("tuba", &[(CORNU_BASE + CN_ENABLE, 1.0), (CORNU_BASE + CN_INSTRUMENT, 9.0)], 40.0);
        check("flute", &[(AULOS_BASE + AU_ENABLE, 1.0), (AULOS_BASE + AU_INSTRUMENT, 0.0)], 72.0);
        check("bassoon", &[(AULOS_BASE + AU_ENABLE, 1.0), (AULOS_BASE + AU_INSTRUMENT, 7.0)], 46.0);
    }

    /// Moving the mic changes the drum: under the port is darker and later than over the head.
    #[test]
    fn drum_port_differs_from_head() {
        let set = [(SOMA_BASE + SM_ENABLE, 1.0), (SOMA_BASE + SM_CAVITY_TYPE, 1.0)];
        let mut top = set.to_vec(); top.push((MIC_BASE + MF_SPOT, 1.0));
        let mut port = set.to_vec(); port.push((MIC_BASE + MF_SPOT, 2.0));
        let (a, _) = play(&top, true, 60.0);
        let (b, _) = play(&port, true, 60.0);
        assert!((a - b).abs() > 0.3, "head {a:.1} vs port {b:.1} dB: placement changed nothing");
    }
}
