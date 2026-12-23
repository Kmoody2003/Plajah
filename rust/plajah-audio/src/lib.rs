//! plajah-audio — the DSP core for Melos instruments (ONDA, KERA, VELA, BAJO, AURA).
//!
//! Compiled to `wasm32-unknown-unknown` as a bare `cdylib` and instantiated inside an
//! AudioWorklet. Deliberately no wasm-bindgen: the worklet talks to this flat `extern "C"` ABI,
//! so nothing marshals, nothing allocates and nothing garbage-collects on the audio thread.
//!
//! This file is the ABI surface only — all logic lives in the modules.

mod aura;
mod bajo;
mod diffuser;
mod engine;
mod env;
mod exciter;
mod filter;
mod lfo;
mod lyra;
#[cfg(test)]
mod lyra_demos;
#[cfg(test)]
mod orch_demos;
#[cfg(test)]
mod realism_demos;
#[cfg(test)]
mod fulgur_demos;
mod sax;
mod upright;
mod sax_habits;
mod sax_lip;
mod sax_speak;
mod sax_lip_early;
mod brass_mute_lip;
mod sax_tables;
#[cfg(test)]
mod sax_design;
#[cfg(test)]
mod sax_tests;
mod modal;
mod modmatrix;
mod osc;
mod params;
mod shaper;
mod soma;
mod tonos;
mod bodyconv;
mod arco;
mod clavis;
mod elektra;
mod klasma;
mod gravis;
#[cfg(test)]
mod gravis_demos;
mod metallon;
mod micfield;
mod bandstand;
mod chorus;
mod orch;
mod perform;
mod cornu;
mod cornu_habits;
mod aulos;
mod aulos_habits;
mod string;
mod sample;
mod spatial;
mod tables;
mod voice;
mod volta;
mod fulgur;
mod fulgur_amp;
mod fulgur_dk;
mod fulgur_circuits;
#[cfg(test)]
mod fulgur_golden;
#[cfg(test)]
mod fulgur_tests;
mod brass;
mod brass_tables;
mod brass_habits;
#[cfg(test)]
mod brass_tests;
#[cfg(test)]
mod brass_design;

use engine::Engine;
use spatial::{IamfRole, Layout, Position};

/// Bump when the ABI changes so the host can refuse a stale committed `.wasm`.
/// v2 adds absolute-frame scheduling (`pa_schedule_note_*`), which is what makes offline
/// rendering of instrument tracks possible. v3 adds sample playback (KERA). v5 adds VELA — the
/// modal body, the exciter and the Veil (param block 1000+), plus the Tide LFO shape and the
/// slow LFO range. v6 adds VELA's life controls — per-partial Anima drift, singing-bowl Beat,
/// and the exciter's breath Pulse. v7 adds Swell, Morph, and the two that matter most —
/// a Sustained bank mode (driven partials rather than excited resonators) and absolute-frequency
/// formants, which together are what let the instrument be something other than a struck body.
/// v8 adds BAJO (param block 1400+): the per-step wobble rate lane, the Throat formant bank, the
/// Ghost Gate with its reverb spill, the three Scorch stages, Space, the mono fold and the
/// Karplus-Strong string. Additive ids, but a stale .wasm would ignore them silently,
/// which is exactly what this guard exists to prevent.
/// v10 adds the Voice material (a glottal source rather than a body) and period doubling —
/// the kargyraa buzz. v9 adds CANTUS's overtone spotlight (emphasis on a single partial INDEX, which is what
/// throat singing physically is) and pitch vibrato.
/// v11 adds AURA (param block 1700+): 1960s & 1970s analogue synthesis circuitry (hard sync,
/// audio-rate cross-mod, balanced ring modulator, per-voice trimpot tolerance & thermal drift,
/// 3-phase BBD string ensemble, 6-stage analog phaser, 15 IPS tape saturation & mains floor).
/// v12 adds SOMA (param block 1800+): real-time physical-modeling acoustic percussion & chamber
/// simulator (Hunt-Crossley striker/hand contact, 16-mode 2D Bessel circular membrane, nonlinear
/// tension deflection, live pedal/talking-drum tension modulation, coupled air cavity & shell).
/// v13 adds `pa_schedule_note_on_sampled` — KERA notes queued at absolute frames, so sampler
/// tracks and pads render in the offline bounce.
/// v14 adds LYRA (param block 1900+): physical models of guitar, piano, violin, sax, trumpet and
/// a tine electric piano; MAX_PARAM_ID grows to 2000.
/// v15 adds the rest of LYRA: brass (block 1900 model 9), plucked strings (10), the violin family
/// and the electric guitar rig (LY_PICKUP..LY_ECHO_TIME, 1924–1935).
/// v17 adds TONOS (param block 2000+): world string instruments as physical strings, and the
/// TonosRack of sympathetic strings; MAX_PARAM_ID grows to 2100.
/// v19 adds the orchestra & guitar family blocks (2100–2599), ARCO orchestral strings first;
/// MAX_PARAM_ID grows to 2600, and switching a family model on allocates its voices.
/// v20 adds heritage acoustics & craft parameters (SM_HERITAGE_AGE..SM_APERTURE_HAND,
/// LY_HERITAGE_AGE..LY_SYMPATHETIC, TN_HERITAGE_AGE..TN_CRAFT_ASYMMETRY), per-voice LFOs,
/// and `pa_set_lfo_custom` for custom Curves and Steps.
/// v21 adds VOLTA circuit-modeled vintage+modern super-synth (`VOLTA_BASE = 2500`) and `pa_volta_probe`.
/// v22 adds CLAVIS (physically-modeled acoustic pianos, pipe organs & tonewheel/combo organs, `CLAVIS_BASE = 2600`)
/// and ELEKTRA (physically-modeled classic electric keys: Rhodes, Wurlitzer 200A, Clavinet D6, CP-70, Pianet N, `ELEKTRA_BASE = 2700`).
/// v26 brings FULGUR (electric guitar + amp rig, `FULGUR_BASE = 3100`) alongside them. v25 added GRAVIS (physically modeled electric bass: modal string, frets, magnetic pickups as
/// flux + RLC circuit, active preamp, amp/cab rack; `GRAVIS_BASE = 3200`), next to KLASMA (v24); MAX_PARAM_ID stays 3400
/// (3100..3199 FULGUR electric guitar and 3300..3399 are reserved for sibling engines).
/// v28 adds Chora Modular (`pa_modular_load`, `pa_modular_param`, `pa_note_off_offset`): an ensemble graph that, once
/// loaded, replaces the voice engine (docs/chora-modular-spec.md).
/// v29 adds in-model microphones (`MIC_BASE = 3400`, micfield.rs): LYRA's acoustic models publish
/// their radiating parts and the mics hear each at its own distance, angle and arrival time.
/// v30 brings in the physical brass engine from the chora integration branch (LYRA LY_PHYS 1939, brass.rs).
pub const ABI_VERSION: u32 = 30; // 30: physical brass in LYRA (LY_PHYS 1939) merged with in-model mics + Chora Modular; 29: in-model microphones (param block 3400, MAX_PARAM_ID 3500, micfield.rs); 28: Chora Modular ensembles (pa_modular_load / pa_modular_param; 27 is the chora integration branch's); 26: FULGUR electric guitar (block 3100) merged with GRAVIS + KLASMA; 25: GRAVIS electric bass (block 3200) alongside KLASMA; 24: KLASMA glitch/bass synth (block 3300) + MAX_PARAM_ID 3400; 23: METALLON orchestral metals & CHORUS SATB choir; 22: CLAVIS & ELEKTRA physical keyboard engines; 21: VOLTA; 20: Heritage acoustics; 19: orchestral ARCO/CORNU/AULOS

#[unsafe(no_mangle)]
pub extern "C" fn pa_abi_version() -> u32 {
    ABI_VERSION
}

#[unsafe(no_mangle)]
pub extern "C" fn pa_create(sample_rate: f32) -> *mut Engine {
    Box::into_raw(Box::new(Engine::new(sample_rate)))
}

/// # Safety
/// `p` must come from `pa_create` and must not be used afterwards.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_destroy(p: *mut Engine) {
    if !p.is_null() {
        drop(unsafe { Box::from_raw(p) });
    }
}

macro_rules! eng {
    ($p:expr) => {
        match unsafe { $p.as_mut() } {
            Some(e) => e,
            None => return,
        }
    };
    ($p:expr, $ret:expr) => {
        match unsafe { $p.as_mut() } {
            Some(e) => e,
            None => return $ret,
        }
    };
}

/// Pointer to one channel of the render scratch. Stable for the engine's lifetime, so the host
/// creates its `Float32Array` views once.
///
/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_out_ptr(p: *mut Engine, channel: u32) -> *mut f32 {
    let e = eng!(p, core::ptr::null_mut());
    e.scratch_ptr(channel as usize)
}

/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_render(p: *mut Engine, frames: u32) {
    let e = eng!(p);
    e.render(frames as usize);
}

/// `frame_offset` delays the note by N samples inside this block — how an asynchronous
/// `postMessage` still produces a sample-accurate note start.
///
/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_note_on(p: *mut Engine, note: f32, velocity: f32, voice_id: u32, frame_offset: u32) {
    let e = eng!(p);
    e.note_on(note, velocity, voice_id, frame_offset);
}

/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_note_off(p: *mut Engine, voice_id: u32) {
    let e = eng!(p);
    e.note_off(voice_id);
}

/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_all_notes_off(p: *mut Engine, hard: u32) {
    let e = eng!(p);
    e.all_notes_off(hard != 0);
}

/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_set_param(p: *mut Engine, id: u32, value: f32) {
    let e = eng!(p);
    e.set_param(id, value);
}

/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_set_macro(p: *mut Engine, index: u32, value: f32) {
    let e = eng!(p);
    e.set_macro(index as usize, value);
}

/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_set_route(p: *mut Engine, index: u32, source: u32, dest: u32, depth: f32, via: u32) {
    let e = eng!(p);
    e.set_route(index as usize, source, dest, depth, via);
}

/// Per-note expression (MPE): pitch bend -1..1, pressure 0..1, timbre/slide 0..1.
///
/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_set_expression(p: *mut Engine, voice_id: u32, bend: f32, pressure: f32, timbre: f32) {
    let e = eng!(p);
    e.set_expression(voice_id, bend, pressure, timbre);
}

/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_set_mod_wheel(p: *mut Engine, value: f32) {
    let e = eng!(p);
    e.set_mod_wheel(value);
}

/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_set_pitch_bend(p: *mut Engine, value: f32) {
    let e = eng!(p);
    e.set_global_bend(value);
}

/// Spatial source position, in the platform's `[x, y, z]` convention.
///
/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_set_position(p: *mut Engine, x: f32, y: f32, z: f32) {
    let e = eng!(p);
    e.position = Position { x, y, z };
}

/// Output layout: 0 stereo, 1 quad, 2 5.1, 3 7.1.4, 4 first-order ambisonic.
///
/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_set_layout(p: *mut Engine, layout: u32) {
    let e = eng!(p);
    e.layout = Layout::from_index(layout);
}

/// IAMF role: 0 = scene/bed, 1 = object.
///
/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_set_iamf_role(p: *mut Engine, role: u32) {
    let e = eng!(p);
    e.iamf_role = if role == 0 { IamfRole::Scene } else { IamfRole::Object };
}

/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_channels(p: *mut Engine) -> u32 {
    let e = eng!(p, 2);
    e.layout.channels() as u32
}

/// Tempo, so synced LFOs follow the transport.
///
/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_set_tempo(p: *mut Engine, beats_per_sec: f32) {
    let e = eng!(p);
    if beats_per_sec.is_finite() && beats_per_sec > 0.0 {
        e.beats_per_sec = beats_per_sec;
    }
}

/// Staging buffer the host writes raw wavetable frames into before `pa_commit_table`.
///
/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_upload_ptr(p: *mut Engine) -> *mut f32 {
    let e = eng!(p, core::ptr::null_mut());
    e.upload_ptr()
}

/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_upload_capacity(p: *mut Engine) -> u32 {
    let e = eng!(p, 0);
    e.upload_capacity() as u32
}

/// Build the band-limited mip pyramid for a table slot from the staged data. Expensive and
/// therefore never called from the render path — the host does this at patch-load time.
///
/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_commit_table(p: *mut Engine, slot: u32, frames: u32, frame_size: u32) {
    let e = eng!(p);
    e.commit_table(slot as usize, frames as usize, frame_size as usize);
}

/// Commit a custom LFO breakpoint curve (`stepped == 0`) or step-sequencer lane (`stepped != 0`)
/// from the first `count` floats staged in `pa_upload_ptr(p)` (bipolar `-1.0..=1.0`).
///
/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_set_lfo_custom(p: *mut Engine, index: u32, count: u32, stepped: u32) {
    let e = eng!(p);
    e.set_lfo_custom(index as usize, count as usize, stepped != 0);
}

/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_active_voices(p: *mut Engine) -> u32 {
    let e = eng!(p, 0);
    e.active_voices()
}

/// Load a sample into a slot from the upload staging buffer (channel-major layout).
/// loop_mode: 0 off, 1 forward, 2 sustain.
///
/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn pa_load_sample(
    p: *mut Engine, slot: u32, frames: u32, channels: u32, sample_rate: f32,
    root_note: f32, loop_start: u32, loop_end: u32, loop_mode: u32,
) {
    let e = eng!(p);
    e.load_sample(slot as usize, frames as usize, channels as usize, sample_rate, root_note, loop_start as usize, loop_end as usize, loop_mode);
}

/// Chunked sample upload — the path the host uses so a sample of any length loads through the
/// small staging buffer. `begin` allocates, `chunk` fills from the staging buffer at a flat
/// channel-major offset, `end` makes it playable.
///
/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn pa_sample_begin(
    p: *mut Engine, slot: u32, frames: u32, channels: u32, sample_rate: f32,
    root_note: f32, loop_start: u32, loop_end: u32, loop_mode: u32,
) {
    let e = eng!(p);
    e.sample_begin(slot as usize, frames as usize, channels as usize, sample_rate, root_note, loop_start as usize, loop_end as usize, loop_mode);
}

/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_sample_chunk(p: *mut Engine, slot: u32, offset: u32, len: u32) {
    let e = eng!(p);
    e.sample_chunk(slot as usize, offset as usize, len as usize);
}

/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_sample_end(p: *mut Engine, slot: u32) {
    let e = eng!(p);
    e.sample_end(slot as usize);
}

/// Play a note from a loaded sample slot — the KERA note-on. `detune_cents` folds in a zone's
/// tuning; `start_frame` honours a play-start offset.
///
/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_note_on_sampled(p: *mut Engine, note: f32, velocity: f32, voice_id: u32, frame_offset: u32, slot: i32, detune_cents: f32, start_frame: f64) {
    let e = eng!(p);
    e.note_on_sampled(note, velocity, voice_id, frame_offset, slot, detune_cents, start_frame);
}

/// Queue a note at an ABSOLUTE sample position. Live playback can use `pa_note_on` with a
/// block-relative offset; an offline render must post everything up front and let the engine's
/// own frame counter fire it, because rendering outruns message delivery.
///
/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_schedule_note_on(p: *mut Engine, note: f32, velocity: f32, voice_id: u32, frame: f64) {
    let e = eng!(p);
    e.schedule_note_on(note, velocity, voice_id, frame);
}

/// A sampled (KERA) note queued at an ABSOLUTE sample position — the offline twin of
/// `pa_note_on_sampled`.
///
/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn pa_schedule_note_on_sampled(p: *mut Engine, note: f32, velocity: f32, voice_id: u32, frame: f64, slot: i32, detune_cents: f32, start_frame: f64) {
    let e = eng!(p);
    e.schedule_note_on_sampled(note, velocity, voice_id, frame, slot, detune_cents, start_frame);
}

/// SOMA deep skin: a SOMA note that also plays the GPU-rendered upper membrane in `slot`.
///
/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_note_on_deep(p: *mut Engine, note: f32, velocity: f32, voice_id: u32, frame_offset: u32, slot: i32, gain: f32, top_ratio: f32) {
    let e = eng!(p);
    e.note_on_deep(note, velocity, voice_id, frame_offset, slot, gain, top_ratio);
}

/// The offline twin of `pa_note_on_deep`.
///
/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_schedule_note_on_deep(p: *mut Engine, note: f32, velocity: f32, voice_id: u32, frame: f64, slot: i32, gain: f32, top_ratio: f32) {
    let e = eng!(p);
    e.schedule_note_on_deep(note, velocity, voice_id, frame, slot, gain, top_ratio);
}

/// Record a SOMA strike on this engine's parameters: the force fed to the membrane (`frames`
/// samples) then the noise cloud's output (`frames` more). Returns a pointer to `2·frames` f32s,
/// valid until the next call.
///
/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_soma_excitation(p: *mut Engine, note: f32, velocity: f32, seed: u32, frames: u32) -> *const f32 {
    let e = eng!(p, core::ptr::null());
    e.soma_excitation(note, velocity, seed, frames.min(1 << 17) as usize).as_ptr()
}

/// TONOS deep body: a TONOS note's bridge force, its body floors' sound, then the rest of the body
/// (3·frames floats), valid until the next call.
/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_tonos_excitation(p: *mut Engine, note: f32, velocity: f32, variant: u32, frames: u32) -> *const f32 {
    let e = eng!(p, core::ptr::null());
    e.tonos_excitation(note, velocity, variant, frames.min(1 << 18) as usize).as_ptr()
}

/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_schedule_note_off(p: *mut Engine, voice_id: u32, frame: f64) {
    let e = eng!(p);
    e.schedule_note_off(voice_id, frame);
}

/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_clear_schedule(p: *mut Engine) {
    let e = eng!(p);
    e.clear_schedule();
}

/// Rewind the engine's sample clock — called once before an offline render.
///
/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_reset_transport(p: *mut Engine, frame: f64) {
    let e = eng!(p);
    e.reset_transport(frame);
}

/// Live VOLTA circuit-node telemetry (`node` 0..6 = VCO, Wavefolder, Ladder, SVF, Diode/Out, PSU Rail, Thermal Temp).
///
/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_volta_probe(p: *mut Engine, node: u32) -> f32 {
    let e = eng!(p, 0.0);
    e.volta_probe(node)
}

/// Chora Modular: compile the ensemble blob staged in the upload buffer (`pa_upload_ptr`,
/// `len` floats) into this engine's instrument. `len` 0 unloads it. Returns 1 on success; on a
/// bad blob the previous instrument keeps playing and this returns 0.
///
/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_modular_load(p: *mut Engine, len: u32) -> u32 {
    let e = eng!(p, 0);
    e.load_modular(len as usize) as u32
}

/// Chora Modular: set parameter `index` of module `module` in the loaded ensemble.
///
/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_modular_param(p: *mut Engine, module: u32, index: u32, value: f32) {
    let e = eng!(p);
    e.modular_param(module as usize, index as usize, value);
}

/// A note-off `frame_offset` frames into the next render block (sample-accurate for a modular
/// ensemble; the voice engine releases at the block start, as `pa_note_off` does).
///
/// # Safety
/// `p` must be a live engine pointer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pa_note_off_offset(p: *mut Engine, voice_id: u32, frame_offset: u32) {
    let e = eng!(p);
    e.note_off_offset(voice_id, frame_offset);
}
