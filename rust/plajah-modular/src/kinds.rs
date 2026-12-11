//! The module catalog. Kind numbers are permanent (patches store them): append only.
//!
//! services/melos/instruments/modular/catalog.ts mirrors this table with labels, ranges and units
//! for the UI. Both sides check themselves against rust/plajah-modular/catalog.sig (the Rust test
//! `catalog_signature_matches_file` and the TS test in modular.test.ts), so they cannot drift.

/// What an unconnected input reads.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum InDefault {
    /// A constant.
    Val(f32),
    /// "Normalled" to an earlier input of the same module (R follows L until R is patched).
    Norm(usize),
}

/// How a module behaves in an instrument's voice section.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Voicing {
    /// Polyphonic when fed (directly or not) by a NoteIn; otherwise one shared copy.
    Auto,
    /// Always one shared copy; polyphonic inputs are summed across voices (Out, effects).
    Mono,
    /// The voice source (NoteIn): polyphonic in an instrument.
    Source,
}

#[derive(Clone, Copy, Debug)]
pub struct KindInfo {
    pub id: u32,
    pub name: &'static str,
    pub ins: &'static [(&'static str, InDefault)],
    pub outs: &'static [&'static str],
    /// (name, default)
    pub params: &'static [(&'static str, f32)],
    pub voicing: Voicing,
}

use InDefault::{Norm, Val};
use Voicing::{Auto, Mono, Source};

pub const OUT: u32 = 0;
pub const NOTE_IN: u32 = 1;
pub const AUDIO_IN: u32 = 2;
pub const OSC: u32 = 3;
pub const FM_OP: u32 = 4;
pub const NOISE: u32 = 5;
pub const FILTER: u32 = 6;
pub const ENV: u32 = 7;
pub const LFO: u32 = 8;
pub const AMP: u32 = 9;
pub const MIXER: u32 = 10;
pub const MATH: u32 = 11;
pub const CONST: u32 = 12;
pub const STEP_SEQ: u32 = 13;
pub const SHAPER: u32 = 14;
pub const DELAY: u32 = 15;
pub const REVERB: u32 = 16;
pub const COMP: u32 = 17;
pub const FOLLOWER: u32 = 18;
pub const SLEW: u32 = 19;
pub const PAN: u32 = 20;

/// First kind number handed to a host's [`crate::ExternalFactory`] (engine wrappers: VOLTA,
/// LYRA, FULGUR, Pressing devices, the amp/cab block…).
pub const EXTERNAL_BASE: u32 = 200;

const SEQ_PARAMS: [(&str, f32); 38] = [
    ("rate", 0.25), ("length", 16.0), ("gateLen", 0.5), ("root", 48.0), ("swing", 0.0), ("clockMode", 0.0),
    ("n0", 0.0), ("n1", 0.0), ("n2", 0.0), ("n3", 0.0), ("n4", 0.0), ("n5", 0.0), ("n6", 0.0), ("n7", 0.0),
    ("n8", 0.0), ("n9", 0.0), ("n10", 0.0), ("n11", 0.0), ("n12", 0.0), ("n13", 0.0), ("n14", 0.0), ("n15", 0.0),
    ("g0", 1.0), ("g1", 1.0), ("g2", 1.0), ("g3", 1.0), ("g4", 1.0), ("g5", 1.0), ("g6", 1.0), ("g7", 1.0),
    ("g8", 1.0), ("g9", 1.0), ("g10", 1.0), ("g11", 1.0), ("g12", 1.0), ("g13", 1.0), ("g14", 1.0), ("g15", 1.0),
];

pub const KINDS: &[KindInfo] = &[
    KindInfo { id: OUT, name: "out", ins: &[("l", Val(0.0)), ("r", Norm(0))], outs: &[], params: &[("gain", 0.8)], voicing: Mono },
    KindInfo { id: NOTE_IN, name: "noteIn", ins: &[], outs: &["pitch", "gate", "velocity", "mod"], params: &[("bendRange", 2.0)], voicing: Source },
    KindInfo { id: AUDIO_IN, name: "audioIn", ins: &[], outs: &["l", "r", "sideL", "sideR"], params: &[("gain", 1.0)], voicing: Mono },
    KindInfo {
        id: OSC, name: "osc",
        ins: &[("pitch", Val(60.0)), ("pitchMod", Val(0.0)), ("pm", Val(0.0)), ("pwMod", Val(0.0))],
        outs: &["out"],
        params: &[("wave", 0.0), ("tune", 0.0), ("fine", 0.0), ("pw", 0.5), ("level", 1.0)],
        voicing: Auto,
    },
    KindInfo {
        id: FM_OP, name: "fmOp",
        ins: &[("pitch", Val(60.0)), ("pm", Val(0.0)), ("amp", Val(1.0))],
        outs: &["out"],
        params: &[("ratio", 1.0), ("detune", 0.0), ("feedback", 0.0), ("level", 1.0)],
        voicing: Auto,
    },
    KindInfo { id: NOISE, name: "noise", ins: &[], outs: &["white", "pink"], params: &[("level", 1.0)], voicing: Auto },
    KindInfo {
        id: FILTER, name: "filter",
        ins: &[("in", Val(0.0)), ("cutMod", Val(0.0)), ("resMod", Val(0.0))],
        outs: &["out", "lp", "bp", "hp"],
        params: &[("cutoff", 84.0), ("res", 0.2), ("mode", 0.0), ("drive", 0.0), ("slope", 0.0)],
        voicing: Auto,
    },
    KindInfo {
        id: ENV, name: "env",
        ins: &[("gate", Val(0.0)), ("velocity", Val(1.0))],
        outs: &["env"],
        params: &[("attack", 0.005), ("decay", 0.3), ("sustain", 0.7), ("release", 0.4), ("velAmt", 0.0)],
        voicing: Auto,
    },
    KindInfo {
        id: LFO, name: "lfo",
        ins: &[("rateMod", Val(0.0)), ("reset", Val(0.0))],
        outs: &["out", "uni"],
        params: &[("rate", 2.0), ("shape", 0.0), ("sync", 0.0), ("phase", 0.0)],
        voicing: Auto,
    },
    KindInfo { id: AMP, name: "amp", ins: &[("in", Val(0.0)), ("cv", Val(1.0))], outs: &["out"], params: &[("level", 1.0)], voicing: Auto },
    KindInfo {
        id: MIXER, name: "mixer",
        ins: &[("a", Val(0.0)), ("b", Val(0.0)), ("c", Val(0.0)), ("d", Val(0.0))],
        outs: &["out"],
        params: &[("ga", 1.0), ("gb", 1.0), ("gc", 1.0), ("gd", 1.0), ("master", 1.0)],
        voicing: Auto,
    },
    KindInfo { id: MATH, name: "math", ins: &[("a", Val(0.0)), ("b", Val(0.0))], outs: &["out"], params: &[("op", 0.0), ("scale", 1.0), ("offset", 0.0)], voicing: Auto },
    KindInfo { id: CONST, name: "const", ins: &[], outs: &["out"], params: &[("value", 0.0)], voicing: Auto },
    KindInfo {
        id: STEP_SEQ, name: "stepSeq",
        ins: &[("clock", Val(0.0)), ("reset", Val(0.0)), ("transpose", Val(0.0))],
        outs: &["pitch", "gate", "velocity"],
        params: &SEQ_PARAMS,
        voicing: Auto,
    },
    KindInfo {
        id: SHAPER, name: "shaper",
        ins: &[("in", Val(0.0)), ("driveMod", Val(0.0))],
        outs: &["out"],
        params: &[("type", 0.0), ("drive", 0.0), ("bits", 8.0), ("mix", 1.0), ("level", 1.0)],
        voicing: Auto,
    },
    KindInfo {
        id: DELAY, name: "delay",
        ins: &[("l", Val(0.0)), ("r", Norm(0)), ("timeMod", Val(0.0)), ("fbMod", Val(0.0))],
        outs: &["l", "r"],
        params: &[("time", 350.0), ("sync", 0.0), ("feedback", 0.35), ("mix", 0.35), ("pingpong", 0.0), ("tone", 120.0)],
        voicing: Mono,
    },
    KindInfo {
        id: REVERB, name: "reverb",
        ins: &[("l", Val(0.0)), ("r", Norm(0))],
        outs: &["l", "r"],
        params: &[("size", 0.6), ("decay", 2.5), ("damp", 0.5), ("predelay", 10.0), ("mix", 0.3), ("width", 1.0)],
        voicing: Mono,
    },
    KindInfo {
        id: COMP, name: "comp",
        ins: &[("l", Val(0.0)), ("r", Norm(0)), ("key", Val(0.0))],
        outs: &["l", "r", "duck"],
        params: &[("threshold", -18.0), ("ratio", 4.0), ("attack", 10.0), ("release", 120.0), ("makeup", 0.0), ("mix", 1.0)],
        voicing: Mono,
    },
    KindInfo { id: FOLLOWER, name: "follower", ins: &[("in", Val(0.0))], outs: &["env"], params: &[("attack", 5.0), ("release", 150.0), ("gain", 1.0)], voicing: Auto },
    KindInfo { id: SLEW, name: "slew", ins: &[("in", Val(0.0))], outs: &["out"], params: &[("rise", 50.0), ("fall", 50.0)], voicing: Auto },
    KindInfo { id: PAN, name: "pan", ins: &[("in", Val(0.0)), ("panMod", Val(0.0))], outs: &["l", "r"], params: &[("pan", 0.0), ("level", 1.0)], voicing: Auto },
];

pub fn kind(id: u32) -> Option<&'static KindInfo> {
    KINDS.get(id as usize).filter(|k| k.id == id)
}

/// One line per kind: `id name ins outs param=default,…`. Written to catalog.sig; the TS
/// catalog renders the same string from its own table.
pub fn signature() -> String {
    let mut s = String::new();
    for k in KINDS {
        let ins: Vec<String> = k.ins.iter().map(|(n, d)| match d {
            Val(v) => format!("{n}={}", fmt(*v)),
            Norm(i) => format!("{n}=>{i}"),
        }).collect();
        let params: Vec<String> = k.params.iter().map(|(n, v)| format!("{n}={}", fmt(*v))).collect();
        let voicing = match k.voicing { Auto => "auto", Mono => "mono", Source => "source" };
        s.push_str(&format!("{} {} {} [{}] [{}] [{}]\n", k.id, k.name, voicing, ins.join(","), k.outs.join(","), params.join(",")));
    }
    s
}

fn fmt(v: f32) -> String {
    // Shortest round-trip form, the same as JS Number#toString for these values.
    let s = format!("{v}");
    if s.ends_with(".0") { s[..s.len() - 2].to_string() } else { s }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_are_positions() {
        for (i, k) in KINDS.iter().enumerate() {
            assert_eq!(k.id as usize, i, "{}", k.name);
            assert!(k.ins.len() <= crate::MAX_PORTS && k.outs.len() <= crate::MAX_PORTS);
            assert!(k.params.len() <= crate::MAX_PARAMS);
            for (p, (_, d)) in k.ins.iter().enumerate() {
                if let Norm(j) = d { assert!(*j < p, "{} normals to a later port", k.name); }
            }
        }
    }

    #[test]
    fn catalog_signature_matches_file() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/catalog.sig");
        let sig = signature();
        if std::env::var("MODULAR_WRITE_SIG").is_ok() {
            std::fs::write(path, &sig).unwrap();
        }
        let file = std::fs::read_to_string(path).expect("catalog.sig missing: run with MODULAR_WRITE_SIG=1");
        assert_eq!(file.replace("\r\n", "\n"), sig, "kinds.rs changed: regenerate catalog.sig (MODULAR_WRITE_SIG=1) and update catalog.ts");
    }
}
