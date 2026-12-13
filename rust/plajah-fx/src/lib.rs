// The Pressing — Plajah's effect suite in Rust (docs/chora/pressing-rust-port.md).
//
// Flat extern "C" ABI, no wasm-bindgen. One module instance can hold many devices (handles):
//   • live, the AudioWorklet (pressing.worklet.js) instantiates one module per insert and makes
//     one device in it;
//   • offline (Pulse, bounces on the main thread), one instance runs a whole chain on buffers.
// Audio goes through two shared channel buffers (fx_buf), processed in place, ≤ MAX_BLOCK frames.

pub mod batch2;
pub mod batch3;
pub mod batch4;
pub mod conv;
pub mod devices;
pub mod dsp;
pub mod dynamics;
pub mod master;
pub mod modular;
pub mod slicer;
pub mod studio;
pub mod tube_amp;
pub mod pitch;

// The FULGUR amplifier rig, compiled in from the instrument's own sources so the Tube Amp insert
// and the instrument run the same circuits (see tube_amp.rs). These files name only each other.
#[allow(dead_code, unused_imports, clippy::all)]
#[path = "../../plajah-audio/src/fulgur_dk.rs"]
pub mod fulgur_dk;
#[allow(dead_code, unused_imports, clippy::all)]
#[path = "../../plajah-audio/src/fulgur_circuits.rs"]
pub mod fulgur_circuits;
#[allow(dead_code, unused_imports, clippy::all)]
#[path = "../../plajah-audio/src/bodyconv.rs"]
pub mod bodyconv;
#[allow(dead_code, unused_imports, clippy::all)]
#[path = "../../plajah-audio/src/fulgur_amp.rs"]
pub mod fulgur_amp;
#[cfg(test)]
mod slicer_tests;

use batch2::*;
use batch3::*;
use batch4::*;
use master::*;
use devices::*;
use tube_amp::*;
use pitch::*;
use modular::{ModularFx, MODULAR_PARAMS};

/// Bump when exported functions, the kind table or any device's parameter order change.
pub const ABI_VERSION: u32 = 10; // 10: micsim In model (param 17) for instruments that place their own mics; 9: Studio Collection (kinds 61–68: console, bus comp, tape, mic sim, FET, opto, program EQ, class-A pre); 5: KLASMA slicer (sl_*); 6: external reverb tail (fx_conv_*); 7: tubeamp (47, the FULGUR rig as an insert), pitch (48); 8: Chora Modular ensembles (kind 60)
pub const MAX_BLOCK: usize = 1024;

/// (kind, TS type, param count). Kind numbers are permanent; append only.
pub const KINDS: &[(u32, &str, u32)] = &[
    (0, "eq", 12),
    (1, "consoleeq", 11),
    (2, "comp", 7),
    (3, "gate", 4),
    (4, "gluecomp", 6),
    (5, "multiband", 8),
    (6, "upexp", 4),
    (7, "saturator", 5),
    (8, "tape", 10),
    (9, "exciter", 5),
    (10, "imager", 2),
    (11, "limiter", 4),
    (12, "transient", 2),
    (13, "trim", 1),
    (14, "chorus", 5),
    (15, "ensemble", 4),
    (16, "flanger", 5),
    (17, "phaser", 6),
    (18, "tremolo", 2),
    (19, "autopan", 2),
    (20, "vibrato", 2),
    (21, "rotary", 2),
    (22, "comb", 3),
    (23, "ringmod", 2),
    (24, "freqshift", 3),
    (25, "autofilter", 6),
    (26, "gater", 2),
    (27, "beatmasher", 2),
    (28, "stutter", 4),
    (29, "bitcrush", 3),
    (30, "reverb", 7),
    (31, "spaces", 8),
    (32, "delay", 6),
    (33, "echo", 11),
    (34, "cosmos", 13),
    (35, "freeze", 6),
    (36, "vocoder", 6),
    (37, "deess", 3),
    (38, "dehum", 3),
    (39, "pristine", 8),
    (40, "amprig", 20),
    (41, "lofi", 6),
    (42, "chipmunk", 4),
    (43, "radio", 5),
    (44, "boost", 5),
    // Master-bus devices outside the devices.ts catalog (fx/mastering.ts, fx/spectraEq.ts).
    (45, "mastering", MASTERING_PARAMS as u32),
    (46, "spectra", SPECTRA_PARAMS as u32),
    // The FULGUR amp rig as an insert (tube_amp.rs).
    (47, "tubeamp", TUBEAMP_PARAMS as u32),
    // Harmonizer pitch shifter for the rig rack (pitch.rs).
    (48, "pitch", PITCH_PARAMS as u32),
    // Chora Modular (modular.rs): an FX ensemble; its patch arrives through the IR upload path.
    // 49..59 are left for sibling devices.
    (60, "modular", MODULAR_PARAMS as u32),
    // The Studio Collection (studio.rs): vintage console, tape, outboard and the mic simulator.
    (61, "ferrostrip", 11),
    (62, "ferrobus", 10),
    (63, "tapedeck", 10),
    (64, "micsim", crate::studio::MICSIM_PARAMS as u32),
    (65, "fetcomp", 6),
    (66, "optocomp", 5),
    (67, "programeq", 10),
    (68, "wexford", 8),
];

pub fn create(kind: u32, sr: f64) -> Option<Box<dyn Device>> {
    Some(match kind {
        0 => Box::new(Eq::new(sr)),
        1 => Box::new(ConsoleEq::new(sr)),
        2 => Box::new(Comp::new(sr)),
        3 => Box::new(Gate::new(sr, false)),
        4 => Box::new(Glue::new(sr)),
        5 => Box::new(Multiband::new(sr)),
        6 => Box::new(Gate::new(sr, true)),
        7 => Box::new(Saturator::new(sr)),
        8 => Box::new(Tape::new(sr)),
        9 => Box::new(Exciter::new(sr)),
        10 => Box::new(Imager::new(sr)),
        11 => Box::new(Limiter::new(sr)),
        12 => Box::new(Transient::new(sr)),
        13 => Box::new(Trim::new(sr)),
        14 => Box::new(Chorus::new(sr)),
        15 => Box::new(Ensemble::new(sr)),
        16 => Box::new(Flanger::new(sr)),
        17 => Box::new(Phaser::new(sr)),
        18 => Box::new(Tremolo::new(sr, 0)),
        19 => Box::new(Tremolo::new(sr, 1)),
        20 => Box::new(Vibrato::new(sr)),
        21 => Box::new(Rotary::new(sr)),
        22 => Box::new(Comb::new(sr)),
        23 => Box::new(RingMod::new(sr)),
        24 => Box::new(FreqShift::new(sr)),
        25 => Box::new(AutoFilter::new(sr)),
        26 => Box::new(Gater::new(sr)),
        27 => Box::new(Beatmasher::new(sr)),
        28 => Box::new(Stutter::new(sr)),
        29 => Box::new(Bitcrush::new(sr)),
        30 => Box::new(Reverb::new(sr)),
        31 => Box::new(Spaces::new(sr)),
        32 => Box::new(Delay::new(sr)),
        33 => Box::new(Echo::new(sr)),
        34 => Box::new(Cosmos::new(sr)),
        35 => Box::new(Freeze::new(sr)),
        36 => Box::new(Vocoder::new(sr)),
        37 => Box::new(Deess::new(sr)),
        38 => Box::new(Dehum::new(sr)),
        39 => Box::new(Pristine::new(sr)),
        40 => Box::new(AmpRig::new(sr)),
        41 => Box::new(Lofi::new(sr)),
        42 => Box::new(Chipmunk::new(sr)),
        43 => Box::new(Radio::new(sr)),
        44 => Box::new(Boost::new(sr)),
        45 => Box::new(Mastering::new(sr)),
        46 => Box::new(Spectra::new(sr)),
        47 => Box::new(TubeAmp::new(sr)),
        48 => Box::new(Pitch::new(sr)),
        60 => Box::new(ModularFx::new(sr)),
        61 => Box::new(crate::studio::FerroStrip::new(sr)),
        62 => Box::new(crate::studio::FerroBus::new(sr)),
        63 => Box::new(crate::studio::TapeDeck::new(sr)),
        64 => Box::new(crate::studio::MicSim::new(sr)),
        65 => Box::new(crate::studio::FetComp::new(sr)),
        66 => Box::new(crate::studio::OptoComp::new(sr)),
        67 => Box::new(crate::studio::ProgramEq::new(sr)),
        68 => Box::new(crate::studio::Wexford::new(sr)),
        _ => return None,
    })
}

struct Host {
    devs: Vec<Option<Box<dyn Device>>>,
    /// Per handle: signal has reached the device since it was made. Until it does, the device
    /// isn't run (its input is silence and it has no tail, so its output is silence either way).
    /// So its free-running state — LFO phases, tape wow, a pitch shifter's heads — starts at the
    /// first note, whether the host idled for seconds first (live) or not at all (an offline
    /// bounce): the two renders agree.
    heard: Vec<bool>,
    l: [f32; MAX_BLOCK],
    r: [f32; MAX_BLOCK],
}

static mut HOST: Host = Host { devs: Vec::new(), heard: Vec::new(), l: [0.0; MAX_BLOCK], r: [0.0; MAX_BLOCK] };

#[inline(always)]
fn host() -> &'static mut Host {
    // Single-threaded by construction: one wasm instance per worklet processor / main thread.
    unsafe { &mut *(&raw mut HOST) }
}

fn dev(h: u32) -> Option<&'static mut Box<dyn Device>> {
    host().devs.get_mut((h as usize).wrapping_sub(1)).and_then(|d| d.as_mut())
}

#[unsafe(no_mangle)]
pub extern "C" fn fx_abi_version() -> u32 { ABI_VERSION }

#[unsafe(no_mangle)]
pub extern "C" fn fx_kind_count() -> u32 { KINDS.len() as u32 }

/// Parameter count of a kind (0 if unknown).
#[unsafe(no_mangle)]
pub extern "C" fn fx_param_count(kind: u32) -> u32 { KINDS.iter().find(|k| k.0 == kind).map(|k| k.2).unwrap_or(0) }

/// Create a device. Returns a handle (≥ 1), or 0 for an unknown kind.
#[unsafe(no_mangle)]
pub extern "C" fn fx_create(kind: u32, sample_rate: f32) -> u32 {
    let Some(d) = create(kind, sample_rate.max(8000.0) as f64) else { return 0 };
    let h = host();
    if let Some(i) = h.devs.iter().position(|d| d.is_none()) { h.devs[i] = Some(d); h.heard[i] = false; return i as u32 + 1; }
    h.devs.push(Some(d));
    h.heard.push(false);
    h.devs.len() as u32
}

#[unsafe(no_mangle)]
pub extern "C" fn fx_destroy(handle: u32) {
    if let Some(slot) = host().devs.get_mut((handle as usize).wrapping_sub(1)) { *slot = None; }
}

#[unsafe(no_mangle)]
pub extern "C" fn fx_set_param(handle: u32, index: u32, value: f32) {
    if let Some(d) = dev(handle) { d.set_param(index as usize, value as f64); }
}

/// Shared channel buffer (0 = L, 1 = R). Valid until the next fx_create (memory may grow).
#[unsafe(no_mangle)]
pub extern "C" fn fx_buf(channel: u32) -> *mut f32 {
    let h = host();
    if channel == 0 { h.l.as_mut_ptr() } else { h.r.as_mut_ptr() }
}

#[unsafe(no_mangle)]
pub extern "C" fn fx_max_block() -> u32 { MAX_BLOCK as u32 }

/// Process `frames` samples in place in the channel buffers through one device.
#[unsafe(no_mangle)]
pub extern "C" fn fx_process(handle: u32, frames: u32) {
    let h = host();
    let n = (frames as usize).min(MAX_BLOCK);
    let i = (handle as usize).wrapping_sub(1);
    let Some(Some(d)) = h.devs.get_mut(i) else { return };
    if !h.heard[i] {
        if h.l[..n].iter().chain(h.r[..n].iter()).all(|s| *s == 0.0) { return; }
        h.heard[i] = true;
    }
    d.process(&mut h.l[..n], &mut h.r[..n]);
    // Never hand NaN/inf to the graph: one bad sample latches downstream biquads into silence.
    for s in h.l[..n].iter_mut().chain(h.r[..n].iter_mut()) { if !s.is_finite() { *s = 0.0; } }
}

/// Gain reduction in dB (≤ 0) — what the rack meter shows.
#[unsafe(no_mangle)]
pub extern "C" fn fx_gr(handle: u32) -> f32 { dev(handle).map(|d| d.gr_db() as f32).unwrap_or(0.0) }

/// Device meter `i` (Spectra: band slot i's dynamic gain offset, dB); 0 for devices without one.
#[unsafe(no_mangle)]
pub extern "C" fn fx_meter(handle: u32, i: u32) -> f32 { dev(handle).map(|d| d.meter(i as usize) as f32).unwrap_or(0.0) }

/// Host tempo for tempo-synced devices (gater, beatmasher, stutter); a no-op for the rest.
#[unsafe(no_mangle)]
pub extern "C" fn fx_set_tempo(handle: u32, bpm: f32) {
    if let Some(d) = dev(handle) { d.set_tempo(bpm as f64); }
}

/// Library IR upload for convolution devices (spaces, cosmos): begin with the frame and channel
/// count, write each channel in slices through fx_buf(0) (`n` ≤ fx_max_block), then end — the device
/// builds the new IR in the background and crossfades to it.
#[unsafe(no_mangle)]
pub extern "C" fn fx_ir_begin(handle: u32, frames: u32, channels: u32) {
    if let Some(d) = dev(handle) { d.ir_begin(frames as usize, channels as usize); }
}

#[unsafe(no_mangle)]
pub extern "C" fn fx_ir_write(handle: u32, channel: u32, offset: u32, n: u32) {
    let h = host();
    let n = (n as usize).min(MAX_BLOCK);
    let Some(Some(d)) = h.devs.get_mut((handle as usize).wrapping_sub(1)) else { return };
    d.ir_write(channel as usize, offset as usize, &h.l[..n]);
}

#[unsafe(no_mangle)]
pub extern "C" fn fx_ir_end(handle: u32) {
    if let Some(d) = dev(handle) { d.ir_end(); }
}

#[unsafe(no_mangle)]
pub extern "C" fn fx_latency(handle: u32) -> u32 { dev(handle).map(|d| d.latency()).unwrap_or(0) }

// ── External reverb tail (GPU): see conv.rs. Reverb, spaces and cosmos only; 0 / null elsewhere. ──

/// Version of the current (`which` 0) or ringing-out (1) convolver; 0 if none.
#[unsafe(no_mangle)]
pub extern "C" fn fx_conv_version(handle: u32, which: u32) -> u32 {
    dev(handle).and_then(|d| d.conv()).map_or(0, |c| c.version(which))
}

/// The tap/tail buffers: 8 × fx_max_block floats — tap slot 0 L, R, tap slot 1 L, R, then tail
/// slot 0 L, R, tail slot 1 L, R (slot = version & 1). The device writes taps during fx_process;
/// the host fills the tails for the frames of the next fx_process.
#[unsafe(no_mangle)]
pub extern "C" fn fx_conv_io(handle: u32) -> *mut f32 {
    dev(handle).and_then(|d| d.conv()).map_or(std::ptr::null_mut(), |c| c.io_ptr())
}

/// Frames per channel of convolver `version`'s tail IR (0 = no tail to move).
#[unsafe(no_mangle)]
pub extern "C" fn fx_conv_tail_len(handle: u32, version: u32) -> u32 {
    dev(handle).and_then(|d| d.conv()).and_then(|c| c.tail_ir(version)).map_or(0, |t| t.1 as u32)
}

/// Pointer to that tail IR: L then R, gain and reverse applied, starting 4096 frames in.
#[unsafe(no_mangle)]
pub extern "C" fn fx_conv_tail_ir(handle: u32, version: u32) -> *const f32 {
    dev(handle).and_then(|d| d.conv()).and_then(|c| c.tail_ir(version)).map_or(std::ptr::null(), |t| t.0)
}

/// Convolver `version` takes its tail from the host (on = 1) or computes it again (0).
#[unsafe(no_mangle)]
pub extern "C" fn fx_conv_ext(handle: u32, version: u32, on: u32) {
    if let Some(c) = dev(handle).and_then(|d| d.conv()) { c.set_ext(version, on != 0); }
}

/// How far convolver `version` has moved to the host's tail (0 … 1), −1 if unknown.
#[unsafe(no_mangle)]
pub extern "C" fn fx_conv_ext_gain(handle: u32, version: u32) -> f32 {
    dev(handle).and_then(|d| d.conv()).map_or(-1.0, |c| c.ext_gain(version))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::dsp::*;

    fn run(kind: u32, params: &[(usize, f64)], l: &mut [f32], r: &mut [f32]) -> Box<dyn Device> {
        let mut d = create(kind, 48000.0).unwrap();
        for &(i, v) in params { d.set_param(i, v); }
        for (cl, cr) in l.chunks_mut(128).zip(r.chunks_mut(128)) { d.process(cl, cr); }
        d
    }

    fn noise(n: usize, amp: f64, seed: u32) -> Vec<f32> { let mut g = Rng(seed); (0..n).map(|_| (g.next() * amp) as f32).collect() }

    #[test]
    fn every_kind_is_finite_at_defaults() {
        for &(k, name, _) in KINDS {
            let mut l = noise(48000, 0.5, 1); let mut r = noise(48000, 0.5, 2);
            run(k, &[], &mut l, &mut r);
            assert!(l.iter().chain(r.iter()).all(|s| s.is_finite() && s.abs() < 8.0), "{name} not finite/bounded");
        }
    }

    #[test]
    fn limiter_holds_the_ceiling() {
        let mut l = noise(96000, 2.5, 3); let mut r = noise(96000, 2.5, 4);
        run(11, &[(0, 6.0), (1, -1.0)], &mut l, &mut r);
        let ceil = db_to_gain(-1.0) as f32;
        let peak = l.iter().chain(r.iter()).fold(0.0f32, |a, s| a.max(s.abs()));
        assert!(peak <= ceil * 1.001, "peak {peak} over ceiling {ceil}");
        // The guard should be a guard, not the limiter: almost nothing may sit pinned at the ceiling.
        let pinned = l.iter().filter(|s| s.abs() >= ceil * 0.9999).count();
        assert!(pinned < l.len() / 500, "{pinned} samples pinned at the ceiling");
    }

    #[test]
    fn multiband_at_unity_is_transparent_in_level() {
        // Thresholds at 0 dB on −20 dB noise → no compression: the bands must sum back to the input level.
        let mut l = noise(48000, 0.1, 5); let mut r = noise(48000, 0.1, 6);
        let e0: f64 = l.iter().map(|s| (*s as f64).powi(2)).sum();
        run(5, &[(2, 0.0), (3, 0.0), (4, 0.0), (5, 1.0)], &mut l, &mut r);
        let e1: f64 = l.iter().map(|s| (*s as f64).powi(2)).sum();
        assert!((10.0 * (e1 / e0).log10()).abs() < 0.1, "level moved {} dB", 10.0 * (e1 / e0).log10());
    }

    /// Magnitude of `f` Hz in `x` (Goertzel, Hann-windowed).
    fn tone(x: &[f32], f: f64, sr: f64) -> f64 {
        let n = x.len() as f64;
        let w = 2.0 * std::f64::consts::PI * f / sr;
        let (mut re, mut im) = (0.0, 0.0);
        for (i, s) in x.iter().enumerate() {
            let h = 0.5 - 0.5 * (2.0 * std::f64::consts::PI * i as f64 / n).cos();
            re += *s as f64 * h * (w * i as f64).cos(); im += *s as f64 * h * (w * i as f64).sin();
        }
        (re * re + im * im).sqrt() / n
    }

    #[test]
    fn comb_rings_at_its_set_frequency() {
        // Web Audio clamped the feedback loop to ≥ 128 samples, so a 2 kHz comb rang at ~375 Hz.
        let mut l = vec![0.0f32; 9600]; l[0] = 1.0; let mut r = l.clone();
        run(22, &[(0, 2000.0), (1, 90.0), (2, 100.0)], &mut l, &mut r);
        let at = tone(&l, 2000.0, 48000.0); let off = tone(&l, 2000.0 * 1.5, 48000.0);
        assert!(at > off * 10.0, "2 kHz comb: on-pitch {at}, off-pitch {off}");
    }

    #[test]
    fn freqshift_moves_one_sideband() {
        let mut l: Vec<f32> = (0..48000).map(|i| (0.5 * (2.0 * std::f64::consts::PI * 1000.0 * i as f64 / 48000.0).sin()) as f32).collect();
        let mut r = l.clone();
        run(24, &[(0, 200.0), (1, 0.0), (2, 100.0)], &mut l, &mut r);
        let up = tone(&l, 1200.0, 48000.0); let image = tone(&l, 800.0, 48000.0); let orig = tone(&l, 1000.0, 48000.0);
        let db = 20.0 * (image.max(1e-12) / up).log10();
        assert!(db < -35.0 && orig < up * 0.02, "shift +200 Hz: image {db:.1} dB, carrier {orig}");
    }

    #[test]
    fn gater_follows_tempo() {
        // Division index 1 = 2 per beat: 120 BPM → 4 Hz gating, 90 BPM → 3 Hz.
        for (bpm, hz) in [(120.0, 4.0), (90.0, 3.0)] {
            let mut d = create(26, 48000.0).unwrap();
            d.set_param(0, 1.0); d.set_param(1, 1.0); d.set_tempo(bpm);
            let mut l = vec![0.5f32; 96000]; let mut r = l.clone();
            for (cl, cr) in l.chunks_mut(128).zip(r.chunks_mut(128)) { d.process(cl, cr); }
            let m = l.iter().sum::<f32>() / l.len() as f32;
            let ac: Vec<f32> = l.iter().map(|s| s - m).collect();
            assert!(tone(&ac, hz, 48000.0) > tone(&ac, hz * 1.5, 48000.0) * 10.0, "{bpm} BPM not gating at {hz} Hz");
        }
    }

    #[test]
    fn bitcrush_reduces_the_rate() {
        // 3 kHz tone, held at 4 kHz: the alias at 1 kHz must appear (a filter can't make it).
        let mut l: Vec<f32> = (0..48000).map(|i| (0.5 * (2.0 * std::f64::consts::PI * 3000.0 * i as f64 / 48000.0).sin()) as f32).collect();
        let mut r = l.clone();
        run(29, &[(0, 16.0), (1, 4000.0), (2, 100.0)], &mut l, &mut r);
        assert!(tone(&l, 1000.0, 48000.0) > 0.01, "no 1 kHz alias from 4 kHz sample-and-hold");
    }

    fn sine(f: f64, n: usize, amp: f64) -> Vec<f32> { (0..n).map(|i| (amp * (2.0 * std::f64::consts::PI * f * i as f64 / 48000.0).sin()) as f32).collect() }
    fn rms(x: &[f32]) -> f64 { (x.iter().map(|s| (*s as f64).powi(2)).sum::<f64>() / x.len().max(1) as f64).sqrt() }

    #[test]
    fn library_ir_upload_convolves_exactly() {
        // A single tap at 4800 samples: the wet output must be the input 4800 samples late, at
        // Chrome's normalised gain, with nothing else — through all three convolution tiers.
        let mut d = create(31, 48000.0).unwrap();
        for (i, v) in [(0, 1.0), (5, 0.0), (7, 100.0)] { d.set_param(i, v); }
        let mut ir = vec![0.0f32; 9000]; ir[4800] = 1.0;
        d.ir_begin(ir.len(), 1);
        for (k, c) in ir.chunks(1024).enumerate() { d.ir_write(0, k * 1024, c); }
        d.ir_end();
        let mut l = vec![0.0f32; 12000]; l[100] = 1.0; let mut r = l.clone();
        for (cl, cr) in l.chunks_mut(128).zip(r.chunks_mut(128)) { d.process(cl, cr); }
        let (at, peak) = l.iter().enumerate().fold((0, 0.0f32), |a, (i, s)| if s.abs() > a.1 { (i, s.abs()) } else { a });
        assert_eq!(at, 4900, "tap landed at {at}");
        let g = crate::conv::chrome_norm(1.0, 1, 9000, 48000.0) as f32;
        assert!((peak - g).abs() < g * 1e-3, "gain {peak} vs Chrome {g}");
        let stray = l.iter().enumerate().filter(|(i, _)| *i != 4900).fold(0.0f32, |a, (_, s)| a.max(s.abs()));
        assert!(stray < g * 1e-3, "stray energy {stray}");
    }

    #[test]
    fn reverb_rebuild_keeps_the_tail_and_stays_finite() {
        let mut d = create(30, 48000.0).unwrap();
        d.set_param(6, 100.0);
        let mut g = Rng(5);
        let mut tail = Vec::new();
        for blk in 0..1500 {
            if blk == 300 { d.set_param(0, 4.0); d.set_param(1, 6.0); } // rebuild mid-stream
            let mut l: Vec<f32> = (0..128).map(|_| if blk < 300 { (g.next() * 0.3) as f32 } else { 0.0 }).collect();
            let mut r = l.clone();
            d.process(&mut l, &mut r);
            assert!(l.iter().all(|s| s.is_finite() && s.abs() < 8.0));
            if (300..340).contains(&blk) { tail.extend_from_slice(&l); }
        }
        // The old IR rings out after the swap instead of being cut.
        assert!(rms(&tail) > 1e-3, "tail cut on rebuild (rms {})", rms(&tail));
    }

    #[test]
    fn dehum_off_notches_do_not_hollow_the_track() {
        // Web Audio's "off" notches (Q 0.0001) muted the mids; 2 harmonics must leave 1 kHz alone.
        let mut l = sine(1000.0, 48000, 0.5); let mut r = l.clone();
        run(38, &[(1, 2.0)], &mut l, &mut r);
        assert!((rms(&l[4800..]) / (0.5 / 2f64.sqrt()) - 1.0).abs() < 0.02);
        let mut h = sine(60.0, 48000, 0.5); let mut hr = h.clone();
        run(38, &[(1, 2.0)], &mut h, &mut hr);
        assert!(rms(&h[24000..]) < 0.01, "60 Hz not notched");
    }

    #[test]
    fn deess_never_lifts_quiet_highs() {
        // DynamicsCompressorNode's auto-makeup boosted the band above the split by ~13 dB.
        let mut l = sine(9000.0, 48000, 0.01); let mut r = l.clone();
        run(37, &[], &mut l, &mut r);
        let db = 20.0 * (rms(&l[9600..]) / (0.01 / 2f64.sqrt())).log10();
        assert!(db.abs() < 0.3, "quiet 9 kHz moved {db:.2} dB");
    }

    #[test]
    fn freeze_at_full_holds_without_running_away() {
        let mut d = create(35, 48000.0).unwrap();
        d.set_param(3, 1.0); d.set_param(5, 100.0);
        let mut g = Rng(8); let mut last = 0.0;
        for blk in 0..3750 { // 10 s
            let mut l: Vec<f32> = (0..128).map(|_| if blk < 100 { (g.next() * 0.5) as f32 } else { 0.0 }).collect();
            let mut r = l.clone();
            d.process(&mut l, &mut r);
            assert!(l.iter().all(|s| s.abs() < 4.0), "freeze ran away");
            last = rms(&l);
        }
        assert!(last > 1e-3, "freeze didn't hold (rms {last})");
    }

    #[test]
    fn eq_flat_is_transparent() {
        let mut l = noise(4800, 0.3, 7); let mut r = l.clone();
        let x = l.clone();
        run(0, &[(0, 16.0), (11, 22000.0)], &mut l, &mut r);
        let err = l.iter().zip(&x).fold(0.0f32, |a, (y, x)| a.max((y - x).abs()));
        assert!(err < 1e-5, "flat EQ changed the signal by {err}");
    }
}
