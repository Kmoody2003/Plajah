//! GRAVIS demo phrases, one per preset family (mirrors services/melos/instruments/gravis/presets.ts),
//! dry through the whole engine. `cargo test --release gravis_demos -- --ignored --nocapture` →
//! D:/plajah-tmp/realism/<REALISM_TAG>/gravis_*.wav.

use crate::params::*;
use crate::realism_demos::play;

type Note = (f32, f32, f32, f32);

/// (name, GRAVIS offsets → values) — the factory presets, by sound and era.
pub(crate) fn presets() -> Vec<(&'static str, Vec<(u32, f32)>)> {
    vec![
        ("soul_flats", vec![
            (GV_PICKUP, 0.0), (GV_STRINGS, 0.0), (GV_STRING_AGE, 0.6), (GV_TONE, 0.45), (GV_TECHNIQUE, 0.0), (GV_PLUCK_POS, 0.7),
            (GV_FINGER, 0.8), (GV_MUTE, 0.2), (GV_SUSTAIN, 0.35), (GV_COMP, 0.3), (GV_AMP_TYPE, 0.0), (GV_AMP_GAIN, 0.3),
            (GV_CAB, 0.0), (GV_BLEND, 0.35), (GV_AMP_TONE, 0.15), (GV_GHOST, 0.3),
        ]),
        ("funk_slap", vec![
            (GV_PICKUP, 1.0), (GV_PICKUP_BLEND, 0.5), (GV_STRINGS, 1.0), (GV_STRING_AGE, 0.0), (GV_TECHNIQUE, 2.0), (GV_ACTION, 0.25),
            (GV_PREAMP, 2.0), (GV_EQ_BASS, 0.66), (GV_EQ_MID, 0.34), (GV_EQ_MID_FREQ, 0.35), (GV_EQ_TREBLE, 0.68), (GV_COMP, 0.6),
            (GV_AMP_TYPE, 1.0), (GV_AMP_GAIN, 0.25), (GV_CAB, 1.0), (GV_BLEND, 0.25), (GV_AMP_TONE, 0.7), (GV_GHOST, 0.45), (GV_NOISE, 0.5),
        ]),
        ("fusion_fretless", vec![
            (GV_PICKUP, 1.0), (GV_PICKUP_BLEND, 0.72), (GV_FRETLESS, 1.0), (GV_STRINGS, 1.0), (GV_STRING_AGE, 0.2), (GV_PLUCK_POS, 0.25),
            (GV_FINGER, 0.45), (GV_ACTION, 0.15), (GV_PREAMP, 1.0), (GV_EQ_BASS, 0.55), (GV_EQ_TREBLE, 0.6), (GV_COMP, 0.45),
            (GV_LEGATO, 1.0), (GV_SLIDE, 0.3), (GV_SUSTAIN, 0.7), (GV_BLEND, 0.2), (GV_AMP_TYPE, 1.0), (GV_CAB, 1.0),
        ]),
        ("punk_pick", vec![
            (GV_PICKUP, 0.0), (GV_STRINGS, 1.0), (GV_STRING_AGE, 0.15), (GV_TECHNIQUE, 1.0), (GV_PLUCK_POS, 0.35), (GV_ACTION, 0.35),
            (GV_DRIVE, 0.45), (GV_AMP_TYPE, 0.0), (GV_AMP_GAIN, 0.6), (GV_CAB, 2.0), (GV_BLEND, 0.7), (GV_AMP_TONE, 0.6), (GV_COMP, 0.4),
        ]),
        ("classic_rock", vec![
            (GV_PICKUP, 0.0), (GV_STRINGS, 1.0), (GV_STRING_AGE, 0.45), (GV_TECHNIQUE, 0.0), (GV_PLUCK_POS, 0.4), (GV_FINGER, 0.45),
            (GV_AMP_TYPE, 0.0), (GV_AMP_GAIN, 0.55), (GV_CAB, 2.0), (GV_BLEND, 0.6), (GV_AMP_TONE, 0.3), (GV_COMP, 0.35), (GV_TONE, 0.7),
        ]),
        ("nu_metal_drop", vec![
            (GV_PICKUP, 2.0), (GV_TUNING, 4.0), (GV_STRINGS, 1.0), (GV_STRING_AGE, 0.0), (GV_TECHNIQUE, 1.0), (GV_PLUCK_POS, 0.15),
            (GV_ACTION, 0.12), (GV_PICKUP_HEIGHT, 0.75), (GV_PREAMP, 2.0), (GV_EQ_BASS, 0.66), (GV_EQ_MID, 0.3), (GV_EQ_MID_FREQ, 0.3),
            (GV_EQ_TREBLE, 0.75), (GV_DRIVE, 0.35), (GV_AMP_TYPE, 1.0), (GV_AMP_GAIN, 0.5), (GV_CAB, 1.0), (GV_BLEND, 0.5),
            (GV_AMP_TONE, 0.85), (GV_COMP, 0.55), (GV_NOISE, 0.6),
        ]),
        ("neo_soul", vec![
            (GV_PICKUP, 1.0), (GV_PICKUP_BLEND, 0.15), (GV_STRINGS, 1.0), (GV_STRING_AGE, 0.5), (GV_TECHNIQUE, 0.0), (GV_PLUCK_POS, 0.75),
            (GV_FINGER, 0.85), (GV_TONE, 0.6), (GV_LEGATO, 1.0), (GV_SLIDE, 0.15), (GV_COMP, 0.45), (GV_AMP_TYPE, 0.0),
            (GV_AMP_GAIN, 0.25), (GV_CAB, 0.0), (GV_BLEND, 0.35), (GV_GHOST, 0.5), (GV_AMP_TONE, 0.2),
        ]),
        ("reggae_dub", vec![
            (GV_PICKUP, 0.0), (GV_STRINGS, 0.0), (GV_STRING_AGE, 0.7), (GV_TONE, 0.15), (GV_TECHNIQUE, 0.0), (GV_PLUCK_POS, 1.0),
            (GV_FINGER, 1.0), (GV_MUTE, 0.12), (GV_SUSTAIN, 0.4), (GV_COMP, 0.5), (GV_AMP_TYPE, 0.0), (GV_AMP_GAIN, 0.3),
            (GV_CAB, 0.0), (GV_BLEND, 0.5), (GV_AMP_TONE, 0.0), (GV_EQ_BASS, 0.6),
        ]),
    ]
}

/// A line from (midi, beats, velocity); midi 0 = rest; `gap` is the fraction of each note left
/// silent (negative overlaps: legato).
fn line(bpm: f32, mel: &[(f32, f32, f32)], gap: f32) -> Vec<Note> {
    let beat = 60.0 / bpm;
    let mut t = 0.2;
    let mut out = Vec::new();
    for &(m, b, v) in mel {
        if m > 0.0 {
            out.push((t, m, v, (b * beat * (1.0 - gap)).max(0.03)));
        }
        t += b * beat;
    }
    out
}

fn phrase(name: &str) -> Vec<Note> {
    match name {
        // a Detroit-style 8th-note line in F, chromatic approach notes, a ghost or two
        "soul_flats" => line(104.0, &[
            (29.0, 0.5, 0.85), (29.0, 0.5, 0.6), (41.0, 0.5, 0.7), (40.0, 0.5, 0.55), (38.0, 0.5, 0.7), (36.0, 0.5, 0.6), (33.0, 0.5, 0.65), (35.0, 0.5, 0.6),
            (34.0, 0.5, 0.85), (34.0, 0.5, 0.06), (38.0, 0.5, 0.7), (41.0, 0.5, 0.65), (46.0, 0.5, 0.75), (45.0, 0.5, 0.6), (43.0, 0.5, 0.6), (42.0, 0.5, 0.55),
            (41.0, 1.0, 0.8), (36.0, 0.5, 0.6), (38.0, 0.5, 0.6), (40.0, 1.0, 0.7), (29.0, 1.0, 0.85),
        ], 0.12),
        // E minor 16ths: thumb on the low strings, pops on the octaves, ghosted dead notes
        "funk_slap" => line(100.0, &[
            (28.0, 0.25, 0.95), (28.0, 0.25, 0.08), (40.0, 0.25, 0.9), (28.0, 0.25, 0.08), (31.0, 0.25, 0.85), (33.0, 0.25, 0.8), (45.0, 0.25, 0.9), (28.0, 0.25, 0.08),
            (28.0, 0.25, 0.95), (40.0, 0.25, 0.85), (28.0, 0.25, 0.08), (38.0, 0.25, 0.8), (40.0, 0.25, 0.9), (28.0, 0.25, 0.08), (35.0, 0.25, 0.8), (33.0, 0.25, 0.8),
            (28.0, 0.25, 0.95), (28.0, 0.25, 0.08), (40.0, 0.25, 0.9), (28.0, 0.25, 0.08), (31.0, 0.25, 0.85), (33.0, 0.25, 0.8), (45.0, 0.25, 0.9), (43.0, 0.25, 0.85),
            (40.0, 0.5, 0.9), (38.0, 0.25, 0.8), (40.0, 0.25, 0.85), (28.0, 1.0, 1.0),
        ], 0.25),
        // a singing fretless melody, slurred, with slides
        "fusion_fretless" => line(84.0, &[
            (40.0, 1.0, 0.75), (43.0, 0.5, 0.7), (45.0, 0.5, 0.7), (47.0, 1.5, 0.8), (45.0, 0.5, 0.65), (50.0, 1.0, 0.8), (48.0, 0.5, 0.7),
            (47.0, 0.5, 0.7), (45.0, 1.0, 0.75), (43.0, 0.5, 0.7), (40.0, 2.5, 0.8),
        ], -0.08),
        // driving 8ths at 180, root motion E C G D
        "punk_pick" => {
            let mut m = Vec::new();
            for &r in &[40.0f32, 36.0, 43.0, 38.0] {
                for i in 0..8 {
                    m.push((r, 0.5, if i % 2 == 0 { 0.92 } else { 0.8 }));
                }
            }
            line(180.0, &m, 0.1)
        }
        // A blues-rock 8ths with a fill
        "classic_rock" => line(118.0, &[
            (33.0, 0.5, 0.9), (33.0, 0.5, 0.7), (45.0, 0.5, 0.75), (33.0, 0.5, 0.7), (36.0, 0.5, 0.8), (37.0, 0.5, 0.7), (40.0, 0.5, 0.8), (43.0, 0.5, 0.7),
            (38.0, 0.5, 0.9), (38.0, 0.5, 0.7), (50.0, 0.5, 0.75), (38.0, 0.5, 0.7), (40.0, 0.5, 0.85), (43.0, 0.5, 0.75), (44.0, 0.5, 0.8), (45.0, 1.5, 0.9),
        ], 0.1),
        // drop-A chugs, syncopated, clanky
        "nu_metal_drop" => line(100.0, &[
            (21.0, 0.25, 0.95), (21.0, 0.25, 0.8), (0.0, 0.25, 0.0), (21.0, 0.25, 0.9), (21.0, 0.25, 0.8), (0.0, 0.25, 0.0), (24.0, 0.5, 0.95),
            (21.0, 0.25, 0.95), (21.0, 0.25, 0.8), (0.0, 0.25, 0.0), (21.0, 0.25, 0.9), (27.0, 0.5, 0.95), (26.0, 0.5, 0.9),
            (21.0, 0.25, 0.95), (21.0, 0.25, 0.8), (0.0, 0.25, 0.0), (21.0, 0.25, 0.9), (21.0, 0.25, 0.8), (0.0, 0.25, 0.0), (24.0, 0.5, 0.95),
            (28.0, 0.5, 0.95), (27.0, 0.5, 0.9), (24.0, 0.5, 0.9), (21.0, 1.0, 1.0),
        ], 0.08),
        // laid back in Eb, a slide up into the 5th, ghosted pickups
        "neo_soul" => line(76.0, &[
            (27.0, 1.0, 0.8), (0.0, 0.25, 0.0), (39.0, 0.25, 0.1), (34.0, 0.5, 0.7), (37.0, 0.5, 0.65), (39.0, 0.75, 0.75), (41.0, 0.25, 0.6),
            (32.0, 1.0, 0.8), (36.0, 0.5, 0.65), (39.0, 0.5, 0.6), (43.0, 0.5, 0.7), (44.0, 0.5, 0.65), (46.0, 1.5, 0.75),
            (27.0, 1.5, 0.85),
        ], -0.05),
        // one drop: deep roots with space
        "reggae_dub" => line(74.0, &[
            (0.0, 0.5, 0.0), (31.0, 0.75, 0.85), (31.0, 0.25, 0.6), (0.0, 0.5, 0.0), (38.0, 0.5, 0.7), (36.0, 0.5, 0.75), (34.0, 0.5, 0.65),
            (0.0, 0.5, 0.0), (31.0, 1.0, 0.9), (29.0, 0.5, 0.7), (31.0, 1.5, 0.85), (26.0, 1.0, 0.8),
        ], 0.15),
        _ => Vec::new(),
    }
}

#[test]
#[ignore]
fn gravis_demos() {
    for (name, set) in presets() {
        let mut p: Vec<(u32, f32)> = vec![(GRAVIS_BASE + GV_ENABLE, 1.0)];
        p.extend(set.iter().map(|&(o, v)| (GRAVIS_BASE + o, v)));
        let notes = phrase(name);
        assert!(!notes.is_empty(), "{name}");
        let (l, _) = play(&format!("gravis_{name}"), &p, &notes, None);
        assert!(l.iter().all(|x| x.is_finite()));
    }
    // single notes for analysis: E1, A1, D2, G2, C3 fingerstyle, per pickup, DI
    for (pk, label) in [(0.0f32, "split"), (1.0, "dual"), (2.0, "hum")] {
        let p = vec![(GRAVIS_BASE + GV_ENABLE, 1.0), (GRAVIS_BASE + GV_PICKUP, pk), (GRAVIS_BASE + GV_BLEND, 0.0), (GRAVIS_BASE + GV_COMP, 0.0)];
        let notes: Vec<Note> = [28.0f32, 33.0, 38.0, 43.0, 48.0].iter().enumerate().map(|(i, &m)| (0.2 + i as f32 * 2.0, m, 0.75, 1.7)).collect();
        play(&format!("gravis_notes_{label}"), &p, &notes, None);
    }
}
