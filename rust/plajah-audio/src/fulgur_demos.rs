//! FULGUR renders through the whole engine, played as a guitarist would: riffs per style with
//! palm mutes, dead-note scratches, bends and vibrato. `cargo test --release --lib fulgur_demos --
//! --ignored --nocapture` → D:/plajah-tmp/realism/<tag>/fulgur-*.wav.

use crate::engine::Engine;
use crate::params::*;
use crate::realism_demos::{out_dir, write_wav};

/// (start s, midi, velocity, length s, per-note param overrides)
pub(crate) type GNote = (f32, f32, f32, f32, &'static [(u32, f32)]);

pub(crate) struct Take {
    pub l: Vec<f32>,
    pub r: Vec<f32>,
    pub peak: f32,
    pub cost: f32,
}

/// Render notes with absolute-param settings, an optional pitch-bend curve (−1..1) and mod wheel.
pub(crate) fn play_guitar(set: &[(u32, f32)], notes: &[GNote], bend: Option<&dyn Fn(f32) -> f32>, wheel: Option<&dyn Fn(f32) -> f32>, tail: f32) -> Take {
    let sr = 48000.0f32;
    let mut e = Engine::new(sr);
    e.params.set(VEIL_BASE + V_MIX, 0.0);
    e.set_param(FULGUR_BASE + FG_ENABLE, 1.0);
    for &(id, v) in set {
        e.set_param(id, v);
    }
    let mut seed = 0x1357_9bdfu32;
    let mut rnd = move || {
        seed ^= seed << 13;
        seed ^= seed >> 17;
        seed ^= seed << 5;
        (seed >> 8) as f32 / 16777216.0 * 2.0 - 1.0
    };
    let notes: Vec<GNote> = notes.iter().map(|&(t, m, v, len, o)| (t + rnd() * 0.004, m, (v + rnd() * 0.05).clamp(0.05, 1.0), len, o)).collect();
    let end = notes.iter().map(|n| n.0 + n.3).fold(0.0f32, f32::max) + tail;
    let total = (end * sr) as usize;
    // events: (frame, on?, index)
    let mut evs: Vec<(usize, bool, usize)> = Vec::new();
    for (i, n) in notes.iter().enumerate() {
        evs.push(((n.0.max(0.0) * sr) as usize, true, i));
        evs.push((((n.0 + n.3) * sr) as usize, false, i));
    }
    evs.sort_by_key(|x| (x.0, x.1));
    let (mut l, mut r) = (Vec::with_capacity(total), Vec::with_capacity(total));
    let (mut k, mut pos) = (0, 0);
    let t0 = std::time::Instant::now();
    while pos < total {
        let block = 64.min(total - pos);
        while k < evs.len() && evs[k].0 < pos + block {
            let (at, on, i) = evs[k];
            let n = notes[i];
            if on {
                // per-note articulation: palm mute, dead note, pinch … then back to the patch
                let base: Vec<(u32, f32)> = n.4.iter().map(|&(id, _)| (id, set.iter().find(|s| s.0 == id).map(|s| s.1).unwrap_or(e.params.get(id)))).collect();
                for &(id, v) in n.4 {
                    e.params.set(id, v);
                }
                e.note_on(n.1, n.2, i as u32 + 1, at.saturating_sub(pos) as u32);
                for (id, v) in base {
                    e.params.set(id, v);
                }
            } else {
                e.note_off(i as u32 + 1);
            }
            k += 1;
        }
        let t = pos as f32 / sr;
        if let Some(b) = bend {
            e.set_global_bend(b(t));
        }
        if let Some(w) = wheel {
            e.set_mod_wheel(w(t));
        }
        e.render(block);
        let (pl, pr) = (e.scratch_ptr(0), e.scratch_ptr(1));
        for i in 0..block {
            // SAFETY: scratch holds at least MAX_BLOCK frames per channel; block ≤ 64.
            unsafe {
                l.push(*pl.add(i));
                r.push(*pr.add(i));
            }
        }
        pos += block;
    }
    let cost = end / t0.elapsed().as_secs_f32();
    if std::env::var("FULGUR_STATS").is_ok() {
        if let Some(r) = e.fulgur.as_deref_mut() {
            eprintln!("    {}", r.stats());
        }
    }
    let peak = l.iter().chain(r.iter()).fold(0.0f32, |a, b| a.max(b.abs()));
    assert!(l.iter().chain(r.iter()).all(|x| x.is_finite()), "not finite");
    Take { l, r, peak, cost }
}

pub(crate) fn save(name: &str, t: &Take) {
    let g = (0.89 / t.peak.max(1e-6)).min(30.0);
    let (lo, ro): (Vec<f32>, Vec<f32>) = (t.l.iter().map(|x| x * g).collect(), t.r.iter().map(|x| x * g).collect());
    write_wav(&out_dir().join(format!("fulgur-{name}.wav")), &lo, &ro, 48000);
}

const PM: &[(u32, f32)] = &[(FULGUR_BASE + FG_PALM, 0.85)];
const DEAD: &[(u32, f32)] = &[(FULGUR_BASE + FG_DEAD, 1.0)];
const PINCH: &[(u32, f32)] = &[(FULGUR_BASE + FG_PINCH, 0.9)];
const NONE: &[(u32, f32)] = &[];

/// A power chord: root, fifth, octave, strummed down a few ms apart.
fn power(out: &mut Vec<GNote>, t: f32, root: f32, vel: f32, len: f32, art: &'static [(u32, f32)]) {
    for (i, iv) in [0.0, 7.0, 12.0].iter().enumerate() {
        out.push((t + i as f32 * 0.006, root + iv, vel * (1.0 - 0.05 * i as f32), len, art));
    }
}

/// A full chord voicing (midi notes low→high), strummed down (or up).
fn strum(out: &mut Vec<GNote>, t: f32, notes: &[f32], vel: f32, len: f32, up: bool, art: &'static [(u32, f32)]) {
    let n = notes.len();
    for i in 0..n {
        let j = if up { n - 1 - i } else { i };
        out.push((t + i as f32 * 0.009, notes[j], vel * (1.0 - 0.04 * i as f32), len, art));
    }
}

fn f(id: u32, v: f32) -> (u32, f32) {
    (FULGUR_BASE + id, v)
}

pub(crate) struct Style {
    pub name: &'static str,
    pub set: Vec<(u32, f32)>,
    pub notes: Vec<GNote>,
    pub bend: Option<fn(f32) -> f32>,
    pub wheel: Option<fn(f32) -> f32>,
}

pub(crate) fn styles() -> Vec<Style> {
    let mut v = Vec::new();

    // Modern drop-tuned chug: palm-muted low root, open hits, double-tracked, gated.
    {
        let bpm = 100.0;
        let s = 60.0 / bpm / 4.0;
        let mut n = Vec::new();
        let pat = [1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 2, 2, 2, 2];
        for bar in 0..2 {
            let t0 = 0.2 + bar as f32 * 16.0 * s;
            for (i, &x) in pat.iter().enumerate() {
                let t = t0 + i as f32 * s;
                match x {
                    1 => n.push((t, 38.0, 0.9, s * 0.85, PM)),
                    2 if i == 12 => power(&mut n, t, if bar == 0 { 41.0 } else { 44.0 }, 0.95, s * 3.6, NONE),
                    _ => {}
                }
            }
        }
        power(&mut n, 0.2 + 32.0 * s, 38.0, 1.0, 1.6, NONE);
        v.push(Style {
            name: "modern-chug",
            set: vec![f(FG_COILS, 3.0), f(FG_PICKUP, 4.0), f(FG_BODY, 1.0), f(FG_ATTACK, 0.8), f(FG_PICK_POS, 0.2), f(FG_PEDAL, 1.0), f(FG_PEDAL_DRIVE, 0.1), f(FG_PEDAL_LEVEL, 0.9), f(FG_AMP, 3.0), f(FG_GAIN, 0.75), f(FG_BASS, 0.55), f(FG_MID, 0.4), f(FG_TREBLE, 0.6), f(FG_PRESENCE, 0.6), f(FG_MASTER, 0.75), f(FG_GATE, 0.55), f(FG_CAB, 0.0), f(FG_MIC, 3.0), f(FG_MIC_POS, 0.35), f(FG_ROOM, 0.1), f(FG_DOUBLE, 1.0), f(FG_WIDTH, 1.0), f(FG_LOW_CUT, 0.45), f(FG_HIGH_CUT, 0.2)],
            notes: n,
            bend: None,
            wheel: None,
        });
    }

    // Classic rock crunch: open power chords and a riff on the bridge humbucker.
    {
        let bpm = 126.0;
        let e8 = 60.0 / bpm / 2.0;
        let mut n = Vec::new();
        let mut t = 0.2;
        for &(root, beats, art) in [(45.0, 1.0, NONE), (45.0, 0.5, PM), (45.0, 0.5, PM), (50.0, 1.0, NONE), (48.0, 0.5, NONE), (50.0, 1.5, NONE),
            (45.0, 1.0, NONE), (45.0, 0.5, PM), (45.0, 0.5, PM), (43.0, 1.0, NONE), (41.0, 0.5, NONE), (43.0, 1.5, NONE)].iter() {
            power(&mut n, t, root, 0.85, e8 * 2.0 * beats * 0.95, art);
            t += e8 * 2.0 * beats;
        }
        power(&mut n, t, 45.0, 1.0, 1.8, NONE);
        v.push(Style {
            name: "classic-crunch",
            set: vec![f(FG_COILS, 2.0), f(FG_PICKUP, 4.0), f(FG_BODY, 1.0), f(FG_ATTACK, 0.65), f(FG_AMP, 1.0), f(FG_GAIN, 0.7), f(FG_BASS, 0.45), f(FG_MID, 0.65), f(FG_TREBLE, 0.6), f(FG_PRESENCE, 0.55), f(FG_MASTER, 0.85), f(FG_CAB, 1.0), f(FG_MIC, 0.0), f(FG_MIC_POS, 0.3), f(FG_ROOM, 0.3), f(FG_DOUBLE, 1.0), f(FG_WIDTH, 0.85)],
            notes: n,
            bend: None,
            wheel: None,
        });
    }

    // Funk rhythm: in-between single coils, sixteenth scratches on a ninth chord.
    {
        let bpm = 104.0;
        let s = 60.0 / bpm / 4.0;
        let chord = [52.0, 56.0, 62.0, 66.0]; // E9 shape (E G# D F#)
        let pat: [u8; 16] = [2, 1, 1, 2, 1, 2, 1, 1, 2, 1, 2, 1, 1, 2, 1, 2];
        let mut n = Vec::new();
        for bar in 0..2 {
            for (i, &x) in pat.iter().enumerate() {
                let t = 0.2 + (bar * 16 + i) as f32 * s;
                let up = i % 2 == 1;
                if x == 2 {
                    strum(&mut n, t, &chord, if i % 4 == 0 { 0.8 } else { 0.62 }, s * 0.7, up, NONE);
                } else {
                    strum(&mut n, t, &chord, 0.5, s * 0.4, up, DEAD);
                }
            }
        }
        v.push(Style {
            name: "funk-scratch",
            set: vec![f(FG_COILS, 0.0), f(FG_PICKUP, 3.0), f(FG_BODY, 0.0), f(FG_ATTACK, 0.6), f(FG_PICK_POS, 0.3), f(FG_AMP, 0.0), f(FG_GAIN, 0.3), f(FG_BASS, 0.45), f(FG_MID, 0.55), f(FG_TREBLE, 0.5), f(FG_CAB, 4.0), f(FG_MIC, 3.0), f(FG_MIC_POS, 0.55), f(FG_ROOM, 0.25), f(FG_DOUBLE, 0.0), f(FG_SUSTAIN, 0.4)],
            notes: n,
            bend: None,
            wheel: None,
        });
    }

    // Jazz: hollow archtop, neck humbucker, thumb, flatwounds, chord melody.
    {
        let mut n = Vec::new();
        let chords: [(&[f32], f32); 4] = [(&[50.0, 57.0, 60.0, 65.0], 0.2), (&[43.0, 53.0, 59.0, 64.0], 1.6), (&[48.0, 55.0, 59.0, 64.0], 3.0), (&[45.0, 55.0, 60.0, 64.0], 4.4)];
        for (c, t) in chords.iter() {
            strum(&mut n, *t, c, 0.55, 1.35, false, NONE);
        }
        for &(t, m, len) in [(0.9, 69.0, 0.35), (1.25, 67.0, 0.35), (2.3, 71.0, 0.6), (3.7, 72.0, 0.35), (4.05, 71.0, 0.3), (5.1, 67.0, 1.2)].iter() {
            n.push((t, m, 0.6, len, NONE));
        }
        v.push(Style {
            name: "jazz-archtop",
            set: vec![f(FG_COILS, 2.0), f(FG_PICKUP, 0.0), f(FG_BODY, 3.0), f(FG_TONE, 0.65), f(FG_ATTACK, 0.35), f(FG_FINGERS, 1.0), f(FG_STRINGS, 0.3), f(FG_PICK_POS, 0.7), f(FG_AMP, 0.0), f(FG_GAIN, 0.3), f(FG_BASS, 0.5), f(FG_MID, 0.55), f(FG_TREBLE, 0.5), f(FG_CAB, 5.0), f(FG_MIC, 3.0), f(FG_MIC_POS, 0.35), f(FG_ROOM, 0.35), f(FG_DOUBLE, 0.0), f(FG_BUZZ, 0.0)],
            notes: n,
            bend: None,
            wheel: None,
        });
    }

    // Blues lead: neck single coil into the chime amp, a bend up and vibrato on the held note.
    {
        let n: Vec<GNote> = vec![(0.2, 64.0, 0.7, 0.25, NONE), (0.45, 67.0, 0.75, 0.25, NONE), (0.7, 69.0, 0.85, 1.4, NONE), (2.3, 67.0, 0.7, 0.3, NONE), (2.6, 64.0, 0.75, 1.6, NONE)];
        v.push(Style {
            name: "blues-lead",
            set: vec![f(FG_COILS, 0.0), f(FG_PICKUP, 0.0), f(FG_BODY, 0.0), f(FG_ATTACK, 0.6), f(FG_AMP, 2.0), f(FG_GAIN, 0.65), f(FG_BASS, 0.45), f(FG_TREBLE, 0.55), f(FG_CUT, 0.4), f(FG_MASTER, 0.9), f(FG_CAB, 2.0), f(FG_MIC, 3.0), f(FG_ROOM, 0.35), f(FG_VIBRATO, 0.8), (P_BEND_RANGE, 2.0 / 24.0)],
            notes: n,
            // bend the 69 up a whole step at 0.95 s, release at 1.6 s
            bend: Some(|t| if t < 0.9 { 0.0 } else if t < 1.05 { (t - 0.9) / 0.15 } else if t < 1.6 { 1.0 } else if t < 1.75 { 1.0 - (t - 1.6) / 0.15 } else { 0.0 }),
            wheel: Some(|t| if (1.1..1.6).contains(&t) || t > 2.9 { 1.0 } else { 0.0 }),
        });
    }

    // Fuzz grunge: germanium fuzz into a clean-ish stack, loud/quiet.
    {
        let bpm = 116.0;
        let q = 60.0 / bpm;
        let mut n = Vec::new();
        for (i, &(root, beats)) in [(40.0, 1.5), (45.0, 0.5), (43.0, 1.5), (46.0, 0.5), (40.0, 1.5), (45.0, 0.5), (43.0, 2.0)].iter().enumerate() {
            let t: f32 = 0.2 + [0.0, 1.5, 2.0, 3.5, 4.0, 5.5, 6.0][i] * q;
            power(&mut n, t, root, 0.9, beats * q * 0.95, NONE);
        }
        v.push(Style {
            name: "fuzz-grunge",
            set: vec![f(FG_COILS, 2.0), f(FG_PICKUP, 4.0), f(FG_PEDAL, 2.0), f(FG_PEDAL_DRIVE, 0.85), f(FG_PEDAL_LEVEL, 0.45), f(FG_AMP, 1.0), f(FG_GAIN, 0.35), f(FG_MID, 0.45), f(FG_CAB, 1.0), f(FG_ROOM, 0.35), f(FG_DOUBLE, 1.0), f(FG_WIDTH, 0.9)],
            notes: n,
            bend: None,
            wheel: None,
        });
    }

    // High-gain lead: pinch harmonics and a screaming held bend.
    {
        let n: Vec<GNote> = vec![(0.2, 57.0, 0.9, 0.18, NONE), (0.38, 60.0, 0.9, 0.18, NONE), (0.56, 62.0, 0.95, 1.3, PINCH), (2.0, 64.0, 0.9, 0.2, NONE), (2.2, 62.0, 0.9, 1.4, NONE)];
        v.push(Style {
            name: "lead-pinch",
            set: vec![f(FG_COILS, 3.0), f(FG_PICKUP, 4.0), f(FG_PEDAL, 1.0), f(FG_PEDAL_DRIVE, 0.2), f(FG_PEDAL_LEVEL, 0.85), f(FG_AMP, 3.0), f(FG_GAIN, 0.8), f(FG_MID, 0.6), f(FG_CAB, 0.0), f(FG_MIC, 3.0), f(FG_ROOM, 0.3), f(FG_VIBRATO, 1.0), f(FG_GATE, 0.35)],
            notes: n,
            bend: None,
            wheel: Some(|t| if t > 1.0 && t < 1.85 || t > 2.6 { 1.0 } else { 0.0 }),
        });
    }

    // Clean arpeggio, chime amp, neck+middle "in-between".
    {
        let mut n = Vec::new();
        let arp = [52.0, 59.0, 64.0, 68.0, 71.0, 68.0, 64.0, 59.0, 57.0, 64.0, 69.0, 73.0, 76.0, 73.0, 69.0, 64.0];
        for (i, &m) in arp.iter().enumerate() {
            n.push((0.2 + i as f32 * 0.22, m, 0.55 + 0.1 * ((i % 4 == 0) as u8 as f32), 1.2, NONE));
        }
        v.push(Style {
            name: "clean-arp",
            set: vec![f(FG_COILS, 0.0), f(FG_PICKUP, 1.0), f(FG_BODY, 0.0), f(FG_ATTACK, 0.5), f(FG_AMP, 0.0), f(FG_GAIN, 0.3), f(FG_TREBLE, 0.6), f(FG_CAB, 2.0), f(FG_MIC, 2.0), f(FG_ROOM, 0.5), f(FG_WIDTH, 1.0)],
            notes: n,
            bend: None,
            wheel: None,
        });
    }
    v
}

#[test]
#[ignore]
fn fulgur_demos() {
    let only = std::env::var("FULGUR_ONLY").ok();
    for s in styles() {
        if let Some(o) = &only {
            if !s.name.contains(o.as_str()) {
                continue;
            }
        }
        let b = s.bend.map(|f| Box::new(f) as Box<dyn Fn(f32) -> f32>);
        let w = s.wheel.map(|f| Box::new(f) as Box<dyn Fn(f32) -> f32>);
        let t = play_guitar(&s.set, &s.notes, b.as_deref(), w.as_deref(), 1.5);
        save(s.name, &t);
        eprintln!("{:16} peak {:.4}  {:.2}x real time", s.name, t.peak, t.cost);
    }
}

/// The pickup alone (amp set to direct): level check for the DI calibration.
#[test]
#[ignore]
fn fulgur_di_levels() {
    for (coils, name) in [(0.0, "single"), (1.0, "wide"), (2.0, "hum"), (3.0, "hot")] {
        let set = vec![f(FG_AMP, 5.0), f(FG_COILS, coils), f(FG_PICKUP, 4.0), f(FG_OUTPUT, 0.5), f(FG_ROOM, 0.0), f(FG_LOW_CUT, 0.0), f(FG_HIGH_CUT, 0.0), (P_MASTER_GAIN, 1.0)];
        let notes: Vec<GNote> = vec![(0.1, 40.0, 0.8, 1.0, NONE), (1.2, 64.0, 0.8, 1.0, NONE)];
        let t = play_guitar(&set, &notes, None, None, 0.3);
        eprintln!("{name:8} out peak {:.4}", t.peak);
    }
}

/// Loudness calibration for the TS preset bank (scripts/audio/fulgurPresetLevels.ts): plays the
/// same phrase — power-chord eighths, an open chord, a single-note line — through every preset
/// and writes the OUTPUT that puts its loud passages at the shared level.
#[test]
#[ignore]
fn fulgur_preset_levels() {
    let json = std::env::var("FULGUR_JSON").unwrap_or_else(|_| "D:/plajah-tmp/fulgur-presets.json".into());
    let text = std::fs::read_to_string(&json).expect("run fulgurPresetLevels.ts export first");
    // a tiny parser for [{"id":"..","params":[[id,v],..]},..]
    let mut presets: Vec<(String, Vec<(u32, f32)>)> = Vec::new();
    for chunk in text.split("{\"id\":\"").skip(1) {
        let id = chunk[..chunk.find('"').unwrap()].to_string();
        let ps = &chunk[chunk.find("\"params\":[").unwrap() + 10..];
        let mut params = Vec::new();
        for pair in ps.split('[').skip(1) {
            let body = &pair[..pair.find(']').unwrap()];
            let mut it = body.split(',');
            let (Some(k), Some(v)) = (it.next(), it.next()) else { continue };
            params.push((k.trim().parse::<f32>().unwrap() as u32, v.trim().parse::<f32>().unwrap()));
        }
        presets.push((id, params));
    }
    const NONE: &[(u32, f32)] = &[];
    let mut notes: Vec<GNote> = Vec::new();
    let mut t = 0.0;
    for &root in &[40.0f32, 43.0, 45.0, 40.0] {
        for _ in 0..4 {
            for (j, iv) in [0.0f32, 7.0, 12.0].iter().enumerate() {
                notes.push((t + j as f32 * 0.008, root + iv, 0.85, 0.2, NONE));
            }
            t += 0.25;
        }
    }
    for (j, m) in [40.0f32, 47.0, 52.0, 56.0, 59.0, 64.0].iter().enumerate() {
        notes.push((t + j as f32 * 0.012, *m, 0.8, 1.6, NONE));
    }
    t += 1.8;
    for (j, m) in [64.0f32, 67.0, 69.0, 71.0, 74.0, 71.0, 69.0, 67.0].iter().enumerate() {
        notes.push((t + j as f32 * 0.22, *m, 0.8, 0.24, NONE));
    }
    let target_rms = 0.14f32;
    let peak_cap = 0.89f32;
    let mut out = String::from("{");
    for (i, (id, params)) in presets.iter().enumerate() {
        if let Ok(only) = std::env::var("FULGUR_ONLY") {
            if !only.split(',').any(|o| o == id) {
                continue;
            }
        }
        let mut set: Vec<(u32, f32)> = params.iter().filter(|(k, _)| *k != FULGUR_BASE + FG_OUTPUT && *k != FULGUR_BASE + FG_ENABLE).copied().collect();
        set.push((FULGUR_BASE + FG_OUTPUT, 0.7));
        let take = play_guitar(&set, &notes, None, None, 0.6);
        let w = 19200; // 400 ms
        let mut rms: Vec<f32> = take
            .l
            .chunks(w)
            .zip(take.r.chunks(w))
            .map(|(a, b)| (a.iter().chain(b.iter()).map(|x| x * x).sum::<f32>() / (a.len() + b.len()) as f32).sqrt())
            .collect();
        rms.sort_by(|a, b| a.partial_cmp(b).unwrap());
        let loud = rms[(rms.len() as f32 * 0.9) as usize].max(1e-6);
        let gain_db = (20.0 * (target_rms / loud).log10()).min(20.0 * (peak_cap / take.peak.max(1e-6)).log10());
        let output = (0.7 + gain_db / 40.0).clamp(0.05, 1.0);
        println!("{id:30} rms {loud:.4} peak {:.3} → {gain_db:+5.1} dB, OUTPUT {output:.2} | {:.2}x real time", take.peak, take.cost);
        out += &format!("{}\"{id}\":{output:.3}", if i > 0 { "," } else { "" });
    }
    out += "}";
    std::fs::write(format!("{json}.levels.json"), out).unwrap();
}

/// Every preset must fall silent after the strings stop: one note, let go, four seconds of
/// nothing — the amp must not ring, hiss or oscillate on its own.
#[test]
#[ignore]
fn fulgur_preset_tails() {
    let json = std::env::var("FULGUR_JSON").unwrap_or_else(|_| "D:/plajah-tmp/fulgur-presets.json".into());
    let text = std::fs::read_to_string(&json).expect("run fulgurPresetLevels.ts export first");
    const NONE: &[(u32, f32)] = &[];
    for chunk in text.split("{\"id\":\"").skip(1) {
        let id = &chunk[..chunk.find('"').unwrap()];
        let ps = &chunk[chunk.find("\"params\":[").unwrap() + 10..];
        let mut set = Vec::new();
        for pair in ps.split('[').skip(1) {
            let body = &pair[..pair.find(']').unwrap()];
            let mut it = body.split(',');
            let (Some(k), Some(v)) = (it.next(), it.next()) else { continue };
            set.push((k.trim().parse::<f32>().unwrap() as u32, v.trim().parse::<f32>().unwrap()));
        }
        let notes: Vec<GNote> = vec![(0.05, 52.0, 0.8, 0.8, NONE)];
        let take = play_guitar(&set, &notes, None, None, 4.2);
        let sr = 48000usize;
        let tail = |a: usize, b: usize| {
            let (l, r) = (&take.l[a.min(take.l.len())..b.min(take.l.len())], &take.r[a.min(take.r.len())..b.min(take.r.len())]);
            let p = l.iter().chain(r.iter()).fold(0.0f32, |m, x| m.max(x.abs()));
            20.0 * p.max(1e-9).log10()
        };
        println!("{id:30} peak {:6.1} dB | 1-2 s {:6.1} | 2-3 s {:6.1} | last s {:6.1} dBFS", 20.0 * take.peak.log10(), tail(sr, 2 * sr), tail(2 * sr, 3 * sr), tail(take.l.len() - sr, take.l.len()));
    }
}

/// Live one-take mode: a double-tracked high-gain rig told the host is short of time plays one
/// take at about half the cost and the same loudness, and goes back to two takes after a rest.
#[test]
#[ignore]
fn fulgur_live_one_take() {
    let f = |k: u32, v: f32| (FULGUR_BASE + k, v);
    const NONE: &[(u32, f32)] = &[];
    let base = vec![f(FG_COILS, 3.0), f(FG_PICKUP, 4.0), f(FG_PEDAL, 1.0), f(FG_PEDAL_DRIVE, 0.1), f(FG_AMP, 3.0), f(FG_GAIN, 0.75), f(FG_CAB, 0.0), f(FG_DOUBLE, 1.0), f(FG_WIDTH, 1.0)];
    let mut notes: Vec<GNote> = Vec::new();
    for i in 0..16 {
        notes.push((i as f32 * 0.125, 40.0, 0.9, 0.1, NONE));
    }
    let rms = |t: &Take| (t.l.iter().chain(t.r.iter()).map(|x| x * x).sum::<f32>() / (2 * t.l.len()) as f32).sqrt();
    let two = play_guitar(&base, &notes, None, None, 0.3);
    let mut set = base.clone();
    set.push(f(FG_LIVE_ONE, 1.0));
    let one = play_guitar(&set, &notes, None, None, 0.3);
    let db = 20.0 * (rms(&one) / rms(&two)).log10();
    println!("two takes {:.2}x real time, one take {:.2}x, level {db:+.1} dB", two.cost, one.cost);
    assert!(one.l.iter().chain(one.r.iter()).all(|x| x.is_finite()));
    assert!(db.abs() < 1.5, "one take should sit near the doubled level ({db:+.1} dB)");
    assert!(one.cost > 1.5 * two.cost, "one take should be much cheaper");
}

/// Render-ahead splits a doubled part into its two takes on two cores: take A alone plus take B
/// alone must be the doubled render, sample for sample. And a rig left silent goes to sleep.
#[test]
fn fulgur_takes_sum_to_the_double() {
    let f = |k: u32, v: f32| (FULGUR_BASE + k, v);
    const NONE: &[(u32, f32)] = &[];
    let base = vec![f(FG_COILS, 3.0), f(FG_PICKUP, 4.0), f(FG_AMP, 1.0), f(FG_GAIN, 0.6), f(FG_CAB, 1.0), f(FG_DOUBLE, 1.0), f(FG_WIDTH, 0.9), f(FG_GATE, 0.3)];
    let notes: Vec<GNote> = vec![(0.0, 40.0, 0.9, 0.3, NONE), (0.35, 47.0, 0.8, 0.3, NONE)];
    let with = |t: f32| {
        let mut s = base.clone();
        s.push(f(FG_TAKE, t));
        play_guitar(&s, &notes, None, None, 0.4)
    };
    let (all, a, b) = (with(0.0), with(1.0), with(2.0));
    let mut err = 0.0f32;
    let mut peak = 0.0f32;
    for i in 0..all.l.len() {
        let sum = |x: f32, y: f32| crate::filter::tanh_fast((x + y) * 0.85);
        err = err.max((all.l[i] - sum(a.l[i], b.l[i])).abs()).max((all.r[i] - sum(a.r[i], b.r[i])).abs());
        peak = peak.max(all.l[i].abs());
    }
    println!("split error {err:e} of peak {peak}");
    // (float summation order only: ~-76 dB under the peak)
    assert!(peak > 0.01 && err < 1e-3 * peak, "take A + take B must equal the doubled render ({err:e})");

    // asleep after two quiet seconds: a long rest renders far faster than the playing did
    let rest = play_guitar(&base, &notes[..1], None, None, 8.0);
    println!("cost with an 8 s rest: {:.1}x real time", rest.cost);
    assert!(rest.l[rest.l.len() - 1000..].iter().all(|x| *x == 0.0));
}
