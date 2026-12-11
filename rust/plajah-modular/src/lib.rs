//! Chora Modular: the patch-graph runtime behind ensembles. Spec: docs/chora-modular-spec.md.
//!
//! An ensemble is a graph of modules joined by cables. The TS side (services/melos/instruments/
//! modular) encodes it as a flat `f32` blob (see [`patch`]) and this crate compiles that blob into
//! a [`Graph`]: one processor, no per-module host nodes. The same graph runs in two hosts:
//!   • plajah-audio, as an instrument (polyphonic voices, notes in, stereo out);
//!   • plajah-fx, as an effect (audio in, usable as a track insert, a send or on the master).
//!
//! Determinism: the graph processes in segments that never cross an absolute multiple of
//! [`Q`] samples, control-rate work happens only on those boundaries (or when a voice starts),
//! and feedback cables carry exactly `Q` samples of delay. So the output depends only on the
//! absolute sample time of each event, never on how the host cut its blocks: a 128-frame
//! AudioWorklet and a 1024-frame offline bounce produce the same samples.

pub mod graph;
pub mod kinds;
pub mod modules;
pub mod patch;

pub use graph::{ExternalFactory, ExternalModule, Graph, Mode};
pub use kinds::{KindInfo, KINDS};

/// Control quantum and feedback delay, in samples.
pub const Q: usize = 32;
pub type Buf = [f32; Q];

pub const MAX_VOICES: usize = 16;
pub const MAX_MODULES: usize = 128;
pub const MAX_CABLES: usize = 512;
pub const MAX_PORTS: usize = 8;
pub const MAX_PARAMS: usize = 64;
pub const MAX_MACROS: usize = 16;
pub const MAX_BINDINGS: usize = 256;

/// Everything a module may read besides its inputs. Built once per segment.
pub struct Ctx {
    pub sr: f32,
    pub inv_sr: f32,
    pub bpm: f32,
    /// Absolute sample time (transport frame) of the first sample of this segment.
    pub time: u64,
    /// The voice being processed (NoteIn reads it). Mono modules see voice 0's neutral state.
    pub pitch: f32,
    pub gate: f32,
    pub velocity: f32,
    pub mod_wheel: f32,
    /// Pitch bend −1..1 (NoteIn scales it by its bend range).
    pub bend: f32,
    /// Host audio for this segment: L, R, side L, side R.
    pub audio: [Buf; 4],
}

impl Ctx {
    /// Transport position in beats at sample `i` of this segment.
    #[inline]
    pub fn beats_at(&self, i: usize) -> f64 {
        (self.time + i as u64) as f64 / self.sr as f64 * self.bpm as f64 / 60.0
    }
}

/// MIDI note number → Hz.
#[inline]
pub fn mtof(p: f32) -> f32 {
    440.0 * ((p - 69.0) * (1.0 / 12.0)).exp2()
}
