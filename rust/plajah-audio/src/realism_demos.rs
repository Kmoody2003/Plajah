//! Realism renders for the saxophones, the upright bass and the cello, dry (close-miked, no
//! reverb), through the whole engine, played as a musician would: phrases with dynamics, slurs,
//! human timing. `cargo test --release realism_demos -- --ignored --nocapture` →
//! D:/plajah-tmp/realism/<tag>/*.wav (env REALISM_DIR overrides; REALISM_TAG names the run).
//! The fingerprints are compared with real recordings by the scratch analysis script.

use crate::engine::Engine;
use crate::params::*;

type Note = (f32, f32, f32, f32); // start s, midi, velocity, length s

pub(crate) fn write_wav(path: &std::path::Path, l: &[f32], r: &[f32], sr: u32) {
    let n = l.len();
    let data = (n * 4) as u32;
    let mut b: Vec<u8> = Vec::with_capacity(44 + n * 4);
    b.extend_from_slice(b"RIFF");
    b.extend_from_slice(&(36 + data).to_le_bytes());
    b.extend_from_slice(b"WAVEfmt ");
    b.extend_from_slice(&16u32.to_le_bytes());
    b.extend_from_slice(&1u16.to_le_bytes());
    b.extend_from_slice(&2u16.to_le_bytes());
    b.extend_from_slice(&sr.to_le_bytes());
    b.extend_from_slice(&(sr * 4).to_le_bytes());
    b.extend_from_slice(&4u16.to_le_bytes());
    b.extend_from_slice(&16u16.to_le_bytes());
    b.extend_from_slice(b"data");
    b.extend_from_slice(&data.to_le_bytes());
    for i in 0..n {
        for x in [l[i], r[i]] {
            b.extend_from_slice(&((x.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes());
        }
    }
    std::fs::write(path, b).unwrap();
}

pub(crate) fn out_dir() -> std::path::PathBuf {
    let base = std::env::var("REALISM_DIR").unwrap_or_else(|_| "D:/plajah-tmp/realism".into());
    let tag = std::env::var("REALISM_TAG").unwrap_or_else(|_| "now".into());
    let d = std::path::Path::new(&base).join(tag);
    std::fs::create_dir_all(&d).unwrap();
    d
}

/// Render a phrase: absolute param ids, notes, optional CC1 curve.
pub(crate) fn play(name: &str, set: &[(u32, f32)], notes: &[Note], cc1: Option<&dyn Fn(f32) -> f32>) -> (Vec<f32>, Vec<f32>) {
    let sr = 48000.0f32;
    let mut e = Engine::new(sr);
    e.params.set(VEIL_BASE + V_MIX, 0.0);
    for &(id, v) in set {
        e.set_param(id, v);
    }
    let mut seed = 0x2468_ace1u32 ^ (name.len() as u32).wrapping_mul(7919);
    let mut rnd = move || {
        seed ^= seed << 13;
        seed ^= seed >> 17;
        seed ^= seed << 5;
        (seed >> 8) as f32 / 16777216.0 * 2.0 - 1.0
    };
    let notes: Vec<Note> = notes.iter().map(|&(t, m, v, len)| (t + rnd() * 0.006, m, (v + rnd() * 0.04).clamp(0.05, 1.0), len)).collect();
    let end = notes.iter().map(|n| n.0 + n.3).fold(0.0f32, f32::max) + 1.5;
    let total = (end * sr) as usize;
    let mut evs: Vec<(usize, bool, f32, f32, u32)> = Vec::new();
    for (i, &(t, m, v, len)) in notes.iter().enumerate() {
        evs.push(((t.max(0.0) * sr) as usize, true, m, v, i as u32 + 1));
        evs.push((((t + len) * sr) as usize, false, m, v, i as u32 + 1));
    }
    evs.sort_by_key(|x| (x.0, !x.1));
    let (mut l, mut r) = (Vec::with_capacity(total), Vec::with_capacity(total));
    let (mut k, mut pos) = (0, 0);
    let t0 = std::time::Instant::now();
    while pos < total {
        let block = 128.min(total - pos);
        while k < evs.len() && evs[k].0 < pos + block {
            let (at, on, m, v, id) = evs[k];
            if on {
                e.note_on(m, v, id, at.saturating_sub(pos) as u32);
            } else {
                e.note_off(id);
            }
            k += 1;
        }
        if let Some(f) = cc1 {
            e.set_mod_wheel(f(pos as f32 / sr));
        }
        e.render(block);
        let (pl, pr) = (e.scratch_ptr(0), e.scratch_ptr(1));
        for i in 0..block {
            // SAFETY: scratch holds at least MAX_BLOCK frames per channel; block ≤ 128.
            unsafe {
                l.push(*pl.add(i));
                r.push(*pr.add(i));
            }
        }
        pos += block;
    }
    let cost = t0.elapsed().as_secs_f32() / end;
    let peak = l.iter().chain(r.iter()).fold(0.0f32, |a, b| a.max(b.abs())).max(1e-6);
    assert!(l.iter().all(|x| x.is_finite()), "{name}: not finite");
    let g = (0.89 / peak).min(30.0);
    let (lo, ro): (Vec<f32>, Vec<f32>) = (l.iter().map(|x| x * g).collect(), r.iter().map(|x| x * g).collect());
    write_wav(&out_dir().join(format!("{name}.wav")), &lo, &ro, sr as u32);
    eprintln!("{name}: {end:.1}s, engine peak {peak:.4}, cost {:.2}x real time", cost);
    (l, r)
}

/// A line: (midi, beats) with a gap fraction; legato when gap < 0 (overlap).
pub(crate) fn line(start: f32, bpm: f32, mel: &[(f32, f32, f32)], gap: f32) -> Vec<Note> {
    let beat = 60.0 / bpm;
    let mut t = start;
    let mut n = Vec::new();
    for &(m, b, v) in mel {
        let d = b * beat;
        if m > 0.0 {
            n.push((t, m, v, (d * (1.0 - gap)).max(0.04)));
        }
        t += d;
    }
    n
}

pub(crate) fn sax_phrases() -> Vec<(&'static str, Vec<Note>, f32)> {
    // Alto (concert pitch). A ballad phrase with long notes (vibrato, swells) and a bebop line.
    let ballad = line(0.3, 66.0, &[(63.0, 1.5, 0.45), (65.0, 0.5, 0.5), (67.0, 2.0, 0.6), (70.0, 1.0, 0.65), (68.0, 0.5, 0.55), (67.0, 0.5, 0.5),
        (65.0, 3.0, 0.5), (0.0, 1.0, 0.0), (58.0, 1.0, 0.4), (63.0, 1.0, 0.5), (72.0, 2.0, 0.8), (70.0, 1.0, 0.6), (67.0, 3.0, 0.45)], -0.03);
    let bop = line(0.3, 168.0, &[(67.0, 0.5, 0.7), (69.0, 0.5, 0.55), (70.0, 0.5, 0.65), (71.0, 0.5, 0.5), (72.0, 0.5, 0.75), (74.0, 0.5, 0.55), (75.0, 0.5, 0.7), (74.0, 0.5, 0.5),
        (72.0, 0.5, 0.7), (70.0, 0.5, 0.5), (67.0, 0.5, 0.65), (63.0, 0.5, 0.5), (65.0, 1.0, 0.8), (0.0, 1.0, 0.0),
        (62.0, 0.5, 0.6), (65.0, 0.5, 0.55), (69.0, 0.5, 0.65), (72.0, 0.5, 0.6), (76.0, 1.0, 0.85), (74.0, 0.5, 0.55), (72.0, 0.5, 0.6), (70.0, 2.0, 0.7)], 0.12);
    let long: Vec<Note> = vec![(0.2, 61.0, 0.3, 2.2), (2.8, 61.0, 0.6, 2.2), (5.4, 61.0, 0.95, 2.2), (8.0, 73.0, 0.6, 2.2), (10.6, 54.0, 0.6, 2.2)];
    vec![("ballad", ballad, 0.0), ("bop", bop, 0.0), ("long", long, 0.0)]
}

pub(crate) fn walking_bass() -> Vec<Note> {
    // F blues walk, quarter notes at 140, some notes accented, a few ghosted.
    let m = [29.0, 33.0, 36.0, 38.0, 34.0, 38.0, 41.0, 40.0, 29.0, 31.0, 33.0, 36.0, 29.0, 33.0, 36.0, 35.0,
        34.0, 36.0, 38.0, 41.0, 34.0, 33.0, 31.0, 30.0, 29.0, 33.0, 36.0, 33.0, 26.0, 28.0, 29.0, 30.0,
        31.0, 34.0, 38.0, 31.0, 36.0, 40.0, 43.0, 36.0, 29.0, 33.0, 26.0, 28.0, 31.0, 36.0, 29.0, 29.0];
    let beat = 60.0 / 140.0;
    m.iter().enumerate().map(|(i, &n)| (0.2 + i as f32 * beat, n, if i % 4 == 0 { 0.85 } else if i % 2 == 1 { 0.62 } else { 0.72 }, beat * 0.92)).collect()
}

pub(crate) fn cello_phrase() -> Vec<Note> {
    line(0.3, 60.0, &[(48.0, 1.5, 0.6), (55.0, 0.75, 0.6), (57.0, 0.75, 0.6), (60.0, 2.0, 0.65), (59.0, 0.5, 0.6), (57.0, 0.5, 0.6), (55.0, 1.5, 0.6),
        (53.0, 0.5, 0.6), (52.0, 0.5, 0.6), (50.0, 1.0, 0.6), (62.0, 1.5, 0.7), (64.0, 0.5, 0.65), (65.0, 2.0, 0.7), (64.0, 0.5, 0.6), (62.0, 0.5, 0.6), (60.0, 1.0, 0.6), (48.0, 3.0, 0.5)], -0.04)
}

fn arc(t: f32, t0: f32, t1: f32, a: f32, peak: f32, at: f32, b: f32) -> f32 {
    let x = ((t - t0) / (t1 - t0)).clamp(0.0, 1.0);
    if x < at {
        let u = x / at;
        a + (peak - a) * (u * u * (3.0 - 2.0 * u))
    } else {
        let u = (x - at) / (1.0 - at);
        peak + (b - peak) * (u * u * (3.0 - 2.0 * u))
    }
}

#[test]
#[ignore]
fn realism_demos() {
    let only = std::env::var("REALISM_ONLY").unwrap_or_default();
    let want = |k: &str| only.is_empty() || only.split(',').any(|o| k.starts_with(o));
    let ly = |id: u32| LYRA_BASE + id;
    if want("sax") {
        for (vname, variant, shift) in [("alto", 0.0, 0.0), ("tenor", 1.0, -7.0)] {
            for (pname, notes, _) in sax_phrases() {
                let notes: Vec<Note> = notes.iter().map(|&(t, m, v, l)| (t, m + shift, v, l)).collect();
                play(&format!("sax_{vname}_{pname}"), &[(ly(LY_ENABLE), 1.0), (ly(LY_MODEL), 3.0), (ly(LY_VARIANT), variant), (ly(LY_VIB_DEPTH), 0.25), (ly(LY_VIB_DELAY), 0.35), (ly(LY_LEGATO), 1.0), (P_GLIDE, 0.05)], &notes, None);
            }
        }
    }
    if want("bass") {
        let b = |id: u32| BANDSTAND_BASE + id;
        play("bass_walk_steel", &[(b(BS_ENABLE), 1.0), (b(BS_PIECE), 7.0), (b(BS_ERA), 1.0)], &walking_bass(), None);
        play("bass_walk_gut", &[(b(BS_ENABLE), 1.0), (b(BS_PIECE), 7.0), (b(BS_ERA), 0.0)], &walking_bass(), None);
    }
    if want("cello") {
        let a = |id: u32| ARCO_BASE + id;
        let vc = cello_phrase();
        let e = vc.last().map(|n| n.0 + n.3).unwrap_or(10.0);
        let swell = move |t: f32| arc(t, 0.3, e, 0.35, 0.85, 0.4, 0.25);
        play("cello_solo", &[(a(AR_ENABLE), 1.0), (a(AR_INSTRUMENT), 2.0), (a(AR_DEEP), 0.5), (a(AR_MOD_DYN), 1.0)], &vc, Some(&swell));
    }
}
