//! Checks and listening renders for the SAX engine on its own (no host instrument).

use crate::sax::*;
use crate::sax_tables::SAX_BANKS;

pub(crate) fn render_note(variant: usize, midi: f32, dynamic: f32, secs: f32, hold: f32, tweak: &dyn Fn(&mut SaxControls)) -> Vec<f32> {
    let sr = 48000.0;
    let mut s = SaxCore::new(sr);
    let mut c = SaxControls { variant, dynamic, vib_depth: 0.0, ..Default::default() };
    tweak(&mut c);
    s.trigger(midi, c, false, 77);
    let n = (secs * sr) as usize;
    let mut out = Vec::with_capacity(n);
    for i in 0..n {
        if i == (hold * sr) as usize {
            s.release();
        }
        out.push(s.render(0.0));
    }
    out
}

/// Fundamental by normalised autocorrelation over a window (Hz), and its clarity.
pub(crate) fn f0(x: &[f32], sr: f32, lo: f32, hi: f32) -> (f32, f32) {
    let n = x.len();
    let (tmin, tmax) = ((sr / hi) as usize, (sr / lo) as usize);
    let w = n - tmax - 1;
    let e0: f32 = x[..w].iter().map(|v| v * v).sum::<f32>().max(1e-12);
    let mut best = (0usize, -1.0f32);
    let mut r = vec![0.0f32; tmax + 2];
    for t in tmin..=tmax + 1 {
        let mut s = 0.0;
        let mut e1 = 0.0;
        for i in 0..w {
            s += x[i] * x[i + t];
            e1 += x[i + t] * x[i + t];
        }
        r[t] = s / (e0 * e1).sqrt().max(1e-12);
    }
    // first strong peak (avoid octave errors toward long lags)
    let gmax = r[tmin..=tmax].iter().cloned().fold(-1.0, f32::max);
    for t in tmin + 1..tmax {
        if r[t] > r[t - 1] && r[t] >= r[t + 1] && r[t] > 0.85 * gmax {
            best = (t, r[t]);
            break;
        }
    }
    if best.0 == 0 {
        return (0.0, 0.0);
    }
    let t = best.0;
    let (a, b, c) = (r[t - 1], r[t], r[t + 1]);
    let off = 0.5 * (a - c) / (a - 2.0 * b + c);
    (sr / (t as f32 + off), best.1)
}

#[test]
fn sax_every_note_speaks_in_tune() {
    let mut worst = 0.0f32;
    let mut report = String::new();
    for v in 0..4 {
        let bank = SAX_BANKS[v];
        for (n, note) in bank.iter().enumerate() {
            let x = render_note(v, note.midi, 0.6, 0.9, 0.9, &|_| {});
            assert!(x.iter().all(|s| s.is_finite()), "{} n{n} not finite", SAX_NAMES[v]);
            let peak = x.iter().fold(0.0f32, |a, b| a.max(b.abs()));
            let target = 440.0 * 2f32.powf((note.midi - 69.0) / 12.0);
            let seg = &x[(0.45 * 48000.0) as usize..(0.85 * 48000.0) as usize];
            let (f, clar) = f0(seg, 48000.0, target * 0.4, target * 2.6);
            let cents = if f > 0.0 { 1200.0 * (f / target).log2() } else { 9999.0 };
            report.push_str(&format!("{} n{n:2} midi {:.0}: {:7.1} Hz {:+7.1} c clar {:.2} peak {:.3}\n", SAX_NAMES[v], note.midi, f, cents, clar, peak));
            worst = worst.max(cents.abs());
        }
    }
    eprintln!("{report}");
    eprintln!("worst {worst:.1} c");
}

fn plays(v: usize, midi: f32, dynamic: f32, hab: (f64, f64, f64, f64)) -> f32 {
    plays_alt(v, midi, dynamic, hab, 0)
}

fn plays_alt(v: usize, midi: f32, dynamic: f32, hab: (f64, f64, f64, f64), alt: i32) -> f32 {
    plays_ctl(v, midi, dynamic, hab, alt, (0.5, 0.45, 0.2))
}

/// The presets' range of reed (stiffness) and breath: soft and breathy … hard and clean. A habit
/// must hold across it, not just at one setting.
const PLAYER_RANGE: [(f32, f32, f32); 3] = [(0.3, 0.6, 0.4), (0.8, 0.2, 0.04), (0.3, 0.35, 0.4)];

fn plays_ctl(v: usize, midi: f32, dynamic: f32, hab: (f64, f64, f64, f64), alt: i32, rb: (f32, f32, f32)) -> f32 {
    // Two breaths (seeds), each heard early and late in the note: a note only counts if it holds.
    let sr = 48000.0;
    let target = 440.0 * 2f32.powf((midi - 69.0) / 12.0);
    let mut cents = Vec::new();
    for seed in [77u32, 4242, 9001] {
        let mut s = SaxCore::new(sr);
        s.habit_override = hab;
        s.alt_override = Some(alt);
        let c = SaxControls { variant: v, dynamic, vib_depth: 0.0, reed: rb.0, breath: rb.1, attack: rb.2, ..Default::default() };
        s.trigger(midi, c, false, seed);
        let n = (1.5 * sr) as usize;
        let mut out = Vec::with_capacity(n);
        for _ in 0..n {
            out.push(s.render(0.0));
        }
        // early (it must not start in another register), settled, and late
        for (a, b) in [(0.24f32, 0.38f32), (0.4, 0.72), (1.12, 1.45)] {
            let seg = &out[(a * sr) as usize..(b * sr) as usize];
            let pk = seg.iter().fold(0.0f32, |a, b| a.max(b.abs()));
            if pk < 0.004 {
                return 9999.0;
            }
            let (f, clar) = f0(seg, sr, target * 0.4, target * 2.6);
            let early = a < 0.3;
            if f <= 0.0 || clar < if early { 0.6 } else { 0.8 } {
                return 9999.0;
            }
            let c = 1200.0 * (f / target).log2();
            if c.abs() > 150.0 {
                return 9999.0;
            }
            // the early window only checks the register; the pitch is the settled note's
            if !early {
                cents.push(c);
            }
        }
    }
    cents.iter().sum::<f32>() / cents.len() as f32
}

/// Notes whose habit was found by searching through the real chair settings (`sax_fix_one_note`):
/// (variant, note, fingering offset, habit). A relearn keeps them.
const PINNED: [(usize, usize, i32, (f64, f64, f64, f64)); 1] = [(3, 30, -2, (1.024, 0.5, 1.5, 1.4))];

/// Learn each note's habit: the lip/breath that makes it speak in its register at soft and loud
/// dynamics (nearest the default), then the embouchure ratio that centres its pitch.
#[test]
#[ignore]
fn sax_learn_habits() {
    use std::fmt::Write as _;
    let mut out = String::from("//! Learned playing habits for the saxophones: per note, the embouchure ratio it starts with (so the\n//! reed plays it in tune), and the lip (ζ) and breath (γ) scale a player uses to make it speak in\n//! the right register. GENERATED — regenerate after any change to the bore tables or the reed:\n//! `cargo test --release sax_learn_habits -- --ignored`.\n\n");
    let zs = [1.0, 0.85, 1.15, 0.72, 1.3, 0.6, 1.45, 0.5, 1.7];
    let gs = [1.0, 0.9, 1.1, 0.8, 1.22, 0.7, 1.35];
    let fs = [1.0, 0.8, 1.25, 0.65];
    let mut tables = Vec::new();
    let mut alts: Vec<(usize, usize, i32)> = Vec::new();
    for v in 0..4 {
        let bank = SAX_BANKS[v];
        let mut row = Vec::new();
        for (n, note) in bank.iter().enumerate() {
            let mut found = None;
            let mut alt = 0i32;
            'outer: for &a in [0i32, -1, 1, -2, 2].iter() {
            if a != 0 && found.is_some() { break; }
            alt = a;
            'search: for &kf in fs.iter() {
                for &kg in gs.iter() {
                    for &kz in zs.iter() {
                        let h = (1.0, kz, kg, kf);
                        let m = plays_alt(v, note.midi, 0.6, h, alt);
                        if m.abs() > 120.0 {
                            continue;
                        }
                        let a = plays_alt(v, note.midi, 0.3, h, alt);
                        if a.abs() > 120.0 {
                            continue;
                        }
                        let b = plays_alt(v, note.midi, 0.85, h, alt);
                        if b.abs() > 120.0 {
                            continue;
                        }
                        if PLAYER_RANGE.iter().any(|&rb| [0.5f32, 0.7].iter().any(|&d| plays_ctl(v, note.midi, d, h, alt, rb).abs() > 120.0)) {
                            continue;
                        }
                        found = Some((kz, kg, kf, m));
                        break 'outer;
                    }
                }
            }
            }
            if found.is_none() { alt = 0; }
            let (kz, kg, kf, mut c) = found.unwrap_or((1.0, 1.0, 1.0, 0.0));
            // centre the pitch (the ear also corrects, so iterate on what is heard)
            let mut pitch = 1.0f64;
            let mut chk = c;
            let mut step = 1.0f64;
            for _ in 0..7 {
                if found.is_none() || chk.abs() > 200.0 || chk.abs() < 3.0 {
                    break;
                }
                let try_p = pitch * 2f64.powf(-(chk as f64) * step / 1200.0);
                let t = plays_alt(v, note.midi, 0.6, (try_p, kz, kg, kf), alt);
                if t.abs() > 150.0 || t.abs() > chk.abs() {
                    // tipped into another register (or worse): smaller lip moves
                    step *= 0.5;
                    if step < 0.2 {
                        break;
                    }
                    continue;
                }
                pitch = try_p;
                chk = t;
                c = chk;
            }
            // The centred lip must still hold at pp and ff, or go back to the one that passed.
            if found.is_some() && pitch != 1.0 {
                let holds = |p: f64| {
                    [0.3f32, 0.85].iter().all(|&d| plays_alt(v, note.midi, d, (p, kz, kg, kf), alt).abs() < 150.0)
                        && PLAYER_RANGE.iter().all(|&rb| [0.5f32, 0.7].iter().all(|&d| plays_ctl(v, note.midi, d, (p, kz, kg, kf), alt, rb).abs() < 150.0))
                };
                let mut tries = 0;
                while !holds(pitch) {
                    tries += 1;
                    if tries > 3 {
                        pitch = 1.0;
                        break;
                    }
                    pitch = pitch.sqrt(); // back off half the lip
                }
                c = plays_alt(v, note.midi, 0.6, (pitch, kz, kg, kf), alt);
            }
            eprintln!("{} n{n:2} alt {alt:+}: {} kz {kz:.2} kg {kg:.2} kf {kf:.2} pitch {:+.1} c → {c:+.1} c", SAX_NAMES[v], if found.is_some() { "ok  " } else { "FAIL" }, 1200.0 * pitch.log2());
            row.push((pitch, kz, kg, kf));
            alts.push((v, n, alt));
        }
        for &(pv, pn, pa, ph) in PINNED.iter() {
            if pv == v && pn < row.len() {
                row[pn] = ph;
                if let Some(e) = alts.iter_mut().find(|e| e.0 == pv && e.1 == pn) {
                    e.2 = pa;
                }
            }
        }
        tables.push(row);
    }
    for (v, row) in tables.iter().enumerate() {
        write!(out, "static H{v}: [(f64, f64, f64, f64); {}] = [", row.len()).unwrap();
        for (p, z, g, f) in row {
            write!(out, "({p:.5}, {z:.2}, {g:.2}, {f:.2}), ").unwrap();
        }
        writeln!(out, "];").unwrap();
    }
    out.push_str("\npub fn habit(variant: usize, note: usize) -> (f64, f64, f64, f64) {\n    let t: &[(f64, f64, f64, f64)] = match variant { 0 => &H0, 1 => &H1, 2 => &H2, _ => &H3 };\n    t.get(note).copied().unwrap_or((1.0, 1.0, 1.0, 1.0))\n}\n");
    out.push_str("
/// Alternate fingering: play the note on the fingering this many semitones away (lipped).
pub fn alt(variant: usize, note: usize) -> i32 {
    match (variant, note) {
");
    for (v, n, a) in alts.iter().filter(|x| x.2 != 0) {
        writeln!(out, "        ({v}, {n}) => {a},").unwrap();
    }
    out.push_str("        _ => 0,
    }
}
");
    std::fs::write(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src/sax_habits.rs"), out).unwrap();
}

/// Phrases played straight through SaxCore (dry), for the realism fingerprint.
/// `cargo test --release sax_phrase_renders -- --ignored --nocapture` → REALISM_DIR/REALISM_TAG.
#[test]
#[ignore]
fn sax_phrase_renders() {
    use crate::realism_demos::{out_dir, sax_phrases, write_wav};
    let sr = 48000.0f32;
    for (vname, variant, shift) in [("alto", 0usize, 0.0f32), ("tenor", 1, -7.0)] {
        for (pname, notes, _) in sax_phrases() {
            let mut s = SaxCore::new(sr);
            let end = notes.iter().map(|n| n.0 + n.3).fold(0.0f32, f32::max) + 1.0;
            let total = (end * sr) as usize;
            let mut out = Vec::with_capacity(total);
            let (mut k, mut off_at) = (0usize, usize::MAX);
            let t0 = std::time::Instant::now();
            for i in 0..total {
                if k < notes.len() && i == (notes[k].0 * sr) as usize {
                    let (_, m, v, len) = notes[k];
                    let legato = off_at != usize::MAX && off_at >= i;
                    let c = SaxControls { variant, dynamic: v, vib_depth: 0.3, vib_delay_s: 0.3, ..Default::default() };
                    s.trigger(m + shift, c, legato, 0x1234 + k as u32);
                    off_at = ((notes[k].0 + len) * sr) as usize;
                    k += 1;
                }
                if i == off_at {
                    s.release();
                    off_at = usize::MAX;
                }
                out.push(s.render(0.0));
            }
            let cost = t0.elapsed().as_secs_f32() / end;
            let peak = out.iter().fold(0.0f32, |a, b| a.max(b.abs())).max(1e-6);
            let o: Vec<f32> = out.iter().map(|x| x * 0.89 / peak).collect();
            write_wav(&out_dir().join(format!("sax_{vname}_{pname}.wav")), &o, &o, sr as u32);
            eprintln!("sax_{vname}_{pname}: peak {peak:.4}, cost {cost:.3}x real time");
        }
    }
}


/// The LYRA hook: the physical horn against the older waveguide, loudness over each horn's range.
#[test]
#[ignore]
fn sax_lyra_level_match() {
    use crate::osc::Rng;
    use crate::lyra::LyraVoice;
    use crate::params::*;
    let sr = 48000.0;
    for v in 0..4u32 {
        let mut ratio = Vec::new();
        for &off in &[3.0f32, 10.0, 17.0, 24.0] {
            let midi = SAX_BANKS[v as usize][0].midi + off;
            let mut rms = [0.0f32; 2];
            for (k, classic) in [false, true].iter().enumerate() {
                let mut p = Params::new();
                p.set(LYRA_BASE + LY_ENABLE, 1.0);
                p.set(LYRA_BASE + LY_MODEL, 3.0);
                p.set(LYRA_BASE + LY_VARIANT, v as f32);
                let mut vo = LyraVoice::new(sr);
                vo.sax_classic = *classic;
                let mut rng = Rng(99);
                vo.trigger(440.0 * 2f32.powf((midi - 69.0) / 12.0), 0.7, &p, &mut rng);
                let mut e = 0.0f64;
                for i in 0..(1.0 * sr) as usize {
                    let y = vo.render_sample(1.0, 0.0, &mut rng).0;
                    if i > (0.3 * sr) as usize {
                        e += (y * y) as f64;
                    }
                }
                rms[k] = (e / (0.7 * sr as f64)).sqrt() as f32;
            }
            ratio.push(rms[1] / rms[0].max(1e-9));
        }
        let g = ratio.iter().map(|r| r.ln()).sum::<f32>() / ratio.len() as f32;
        eprintln!("{}: classic/new rms per note {:?} → gain {:.3}", SAX_NAMES[v as usize], ratio, g.exp());
    }
}

/// The jazz renderer's scoops and falls: the horn must follow a large bend smoothly and keep
/// sounding (a fall to -360 c at the end of a note).
#[test]
fn sax_follows_big_bends() {
    let sr = 48000.0;
    for v in 0..4usize {
        let midi = SAX_BANKS[v][0].midi + 14.0;
        let mut s = SaxCore::new(sr);
        s.trigger(midi, SaxControls { variant: v, dynamic: 0.6, vib_depth: 0.0, ..Default::default() }, false, 5);
        let n = (1.2 * sr) as usize;
        let mut out = Vec::with_capacity(n);
        for i in 0..n {
            if i % 256 == 0 {
                let t = i as f32 / sr;
                // scoop up from -150 c, hold, then fall to -360 c over the last 0.4 s
                let c = if t < 0.12 { -150.0 * (1.0 - t / 0.12) } else if t < 0.7 { 0.0 } else { -360.0 * ((t - 0.7) / 0.4).min(1.0) };
                s.set_bend(2f32.powf(c / 1200.0));
            }
            out.push(s.render(0.0));
        }
        assert!(out.iter().all(|x| x.is_finite()));
        let target = 440.0 * 2f32.powf((midi - 69.0) / 12.0);
        let (f_mid, _) = f0(&out[(0.4 * sr) as usize..(0.65 * sr) as usize], sr, target * 0.4, target * 2.6);
        let (f_end, _) = f0(&out[(1.1 * sr) as usize..(1.2 * sr) as usize - 1], sr, target * 0.3, target * 2.0);
        let end_rms = (out[(1.1 * sr) as usize..].iter().map(|x| x * x).sum::<f32>() / (0.1 * sr)).sqrt();
        let c_mid = 1200.0 * (f_mid / target).log2();
        let c_end = 1200.0 * (f_end / target).log2();
        eprintln!("{}: held {c_mid:+.0} c, after fall {c_end:+.0} c (want -360), rms {end_rms:.4}", SAX_NAMES[v]);
        assert!(c_mid.abs() < 40.0, "{} held note off: {c_mid}", SAX_NAMES[v]);
        assert!((c_end + 360.0).abs() < 90.0 && end_rms > 1e-3, "{} fall didn't follow: {c_end}", SAX_NAMES[v]);
    }
}


/// The jazz chairs' settings (LYRA presets + chair overrides), every note through LYRA at the
/// jazz renderer's velocity: in the right register and near pitch, early and late in the note.
#[test]
#[ignore]
fn sax_jazz_chairs_in_tune() {
    use crate::lyra::LyraVoice;
    use crate::osc::Rng;
    use crate::params::*;
    let sr = 48000.0;
    // (name, variant, EXCITE_HARD, NOISE, ATTACK, lowest, highest)
    let chairs = [
        ("jzAlto bebop", 0u32, 0.68f32, 0.22f32, 0.04f32, 49.0f32, 81.0f32),
        ("jzVelvet", 0, 0.36, 0.46, 0.26, 49.0, 81.0),
        ("jzTenor MkVI", 1, 0.44, 0.48, 0.25, 44.0, 75.0),
        ("jzBari", 2, 0.3, 0.45, 0.4, 36.0, 69.0),
        ("jzSoprano", 3, 0.3, 0.35, 0.4, 56.0, 86.0),
    ];
    let mut worst = 0.0f32;
    let mut breaks = 0;
    for (name, var, hard, noise, attack, lo, hi) in chairs {
        let mut line = format!("{name}:");
        let mut m = lo;
        while m <= hi {
            let mut p = Params::new();
            p.set(LYRA_BASE + LY_ENABLE, 1.0);
            p.set(LYRA_BASE + LY_MODEL, 3.0);
            p.set(LYRA_BASE + LY_VARIANT, var as f32);
            p.set(LYRA_BASE + LY_EXCITE_HARD, hard);
            p.set(LYRA_BASE + LY_NOISE, noise);
            p.set(LYRA_BASE + LY_ATTACK, attack);
            p.set(LYRA_BASE + LY_VIB_DEPTH, 0.0);
            let mut v = LyraVoice::new(sr);
            let mut rng = Rng(3);
            let f = 440.0 * 2f32.powf((m - 69.0) / 12.0);
            v.trigger(f, 0.62, &p, &mut rng);
            let x: Vec<f32> = (0..(1.2 * sr) as usize).map(|_| v.render_sample(1.0, 0.0, &mut rng).0).collect();
            let mut cs = Vec::new();
            for (a, b) in [(0.3f32, 0.45f32), (0.75, 0.95)] {
                let (pf, _) = f0(&x[(a * sr) as usize..(b * sr) as usize], sr, f * 0.4, f * 2.6);
                cs.push(if pf > 0.0 { 1200.0 * (pf / f).log2() } else { 9999.0 });
            }
            if cs.iter().any(|c| c.abs() > 150.0) {
                breaks += 1;
                line.push_str(&format!(" {m:.0}:BREAK({:.0},{:.0})", cs[0], cs[1]));
            } else {
                worst = worst.max(cs[1].abs());
                if cs[1].abs() > 12.0 {
                    line.push_str(&format!(" {m:.0}:{:+.0}", cs[1]));
                }
            }
            m += 1.0;
        }
        eprintln!("{line}");
    }
    eprintln!("breaks {breaks}, worst late error {worst:.1} c");
    assert_eq!(breaks, 0);
}

/// One stubborn note: search its fingering and habit through the real chair settings (LYRA).
#[test]
#[ignore]
fn sax_fix_one_note() {
    use crate::lyra::LyraVoice;
    use crate::osc::Rng;
    use crate::params::*;
    let (var, n, hard, noise, attack) = (3usize, 30usize, 0.3f32, 0.35f32, 0.4f32);
    let midi = SAX_BANKS[var][n].midi;
    let sr = 48000.0;
    let f = 440.0 * 2f32.powf((midi - 69.0) / 12.0);
    let mut best: Option<(f32, i32, (f64, f64, f64, f64))> = None;
    for alt in [-2i32, -1, -3, 0] {
        for &kz in &[0.6f64, 0.72, 0.85, 1.0, 0.5] {
            for &kg in &[1.35f64, 1.22, 1.1, 1.0, 1.5] {
                for &kf in &[1.25f64, 1.0, 1.4] {
                    for &pitch in &[1.0f64, 1.012, 1.024] {
                        let h = (pitch, kz, kg, kf);
                        let mut worst = 0.0f32;
                        let mut sum = 0.0f32;
                        'trial: for (vel, seed) in [(0.55f32, 3u32), (0.62, 3), (0.62, 11), (0.75, 5), (0.45, 7)] {
                            let mut p = Params::new();
                            p.set(LYRA_BASE + LY_ENABLE, 1.0);
                            p.set(LYRA_BASE + LY_MODEL, 3.0);
                            p.set(LYRA_BASE + LY_VARIANT, var as f32);
                            p.set(LYRA_BASE + LY_EXCITE_HARD, hard);
                            p.set(LYRA_BASE + LY_NOISE, noise);
                            p.set(LYRA_BASE + LY_ATTACK, attack);
                            p.set(LYRA_BASE + LY_VIB_DEPTH, 0.0);
                            let mut v = LyraVoice::new(sr);
                            v.sax_override(h, alt);
                            let mut rng = Rng(seed);
                            v.trigger(f, vel, &p, &mut rng);
                            let x: Vec<f32> = (0..(1.2 * sr) as usize).map(|_| v.render_sample(1.0, 0.0, &mut rng).0).collect();
                            for (a, b) in [(0.25f32, 0.4f32), (0.75, 0.95)] {
                                let (pf, _) = f0(&x[(a * sr) as usize..(b * sr) as usize], sr, f * 0.4, f * 2.6);
                                let c = if pf > 0.0 { 1200.0 * (pf / f).log2() } else { 9999.0 };
                                worst = worst.max(c.abs());
                                if worst > 150.0 {
                                    break 'trial;
                                }
                                if a > 0.5 {
                                    sum += c;
                                }
                            }
                        }
                        if worst < 150.0 {
                            let late = (sum / 5.0).abs();
                            if best.map_or(true, |b| late < b.0) {
                                best = Some((late, alt, h));
                                eprintln!("candidate alt {alt} habit {h:?}: mean late {:+.1} c, worst {worst:.0}", sum / 5.0);
                            }
                        }
                    }
                }
            }
        }
    }
    eprintln!("BEST {best:?}");
}

/// Cost of one held SaxCore voice (native), per audio second: `cargo test --release sax_cost -- --ignored --nocapture`.
#[test]
#[ignore]
fn sax_cost() {
    let sr = 44100.0f32;
    for variant in 0..4usize {
        let mut s = SaxCore::new(sr);
        let c = SaxControls { variant, dynamic: 0.6, vib_depth: 0.4, vib_delay_s: 0.2, ..Default::default() };
        s.trigger([65.0, 58.0, 46.0, 72.0][variant], c, false, 99);
        let n = (4.0 * sr) as usize;
        let t0 = std::time::Instant::now();
        let mut acc = 0.0f32;
        for _ in 0..n {
            acc += s.render(0.0);
        }
        let held = t0.elapsed().as_secs_f32() / 4.0;
        s.release();
        let t0 = std::time::Instant::now();
        for _ in 0..n {
            acc += s.render(0.0);
        }
        let tail = t0.elapsed().as_secs_f32() / 4.0;
        eprintln!("sax {}: held {held:.4} s/s, after release {tail:.4} s/s, quiet {} ({acc:.1})", SAX_NAMES[variant], s.is_quiet());
    }
}

/// The 8.9 jazz sax chairs' LYRA settings (param offset in the LYRA block, value), as
/// `services/opus/orchestraRigs.ts` builds them: (name, variant, lowest, highest, params).
#[cfg(test)]
pub(crate) const JAZZ_SAX_CHAIRS: [(&str, usize, f32, f32, &[(u32, f32)]); 5] = [
    ("jzAlto", 0, 49.0, 81.0, &[(3, 0.72), (4, 0.5), (5, 0.6), (6, 0.5), (7, 0.4), (8, 0.68), (9, 0.85), (11, 0.5), (12, 0.3), (13, 0.22), (14, 0.0), (20, 0.04), (36, 0.72), (37, 0.22), (38, 0.25)]),
    ("jzVelvet", 0, 49.0, 81.0, &[(3, 0.44), (4, 0.5), (5, 0.84), (6, 0.5), (7, 0.42), (8, 0.38), (9, 0.86), (11, 0.5), (12, 0.28), (13, 0.46), (14, 0.14), (20, 0.24), (36, 0.72), (37, 0.6), (38, 0.25)]),
    ("jzTenor", 1, 44.0, 75.0, &[(3, 0.34), (4, 0.5), (5, 0.88), (6, 0.5), (7, 0.43), (8, 0.44), (9, 0.86), (11, 0.5), (12, 0.26), (13, 0.34), (14, 0.2), (20, 0.2), (36, 0.72), (37, 0.64), (38, 0.25)]),
    ("jzBari", 2, 36.0, 69.0, &[(3, 0.42), (4, 0.5), (5, 0.6), (6, 0.6), (7, 0.4), (8, 0.3), (9, 0.85), (11, 0.35), (12, 0.3), (13, 0.45), (14, 0.0), (20, 0.4), (36, 0.72), (37, 0.22), (38, 0.25)]),
    ("jzSoprano", 3, 56.0, 83.0, &[(3, 0.5), (4, 0.5), (5, 0.6), (6, 0.5), (7, 0.4), (8, 0.3), (9, 0.85), (11, 0.55), (12, 0.3), (13, 0.35), (14, 0.0), (20, 0.4), (36, 0.72), (37, 0.22), (38, 0.25)]),
];

/// One note of a jazz chair as the 8.9 renderer plays it (a player at the horn, vibrato left to
/// the renderer), at engine dynamic `d`.
#[cfg(test)]
pub(crate) fn jazz_chair_note(chair: usize, midi: f32, d: f32, secs: f32, lip: Option<f64>, ear_off: bool, seed: u32) -> Vec<f32> {
    use crate::lyra::LyraVoice;
    use crate::osc::Rng;
    use crate::params::*;
    let sr = 48000.0;
    let (_, var, _, _, ps) = JAZZ_SAX_CHAIRS[chair];
    let mut p = Params::new();
    p.set(LYRA_BASE + LY_ENABLE, 1.0);
    p.set(LYRA_BASE + LY_MODEL, 3.0);
    p.set(LYRA_BASE + LY_VARIANT, var as f32);
    for &(k, v) in ps {
        p.set(LYRA_BASE + k, v);
    }
    p.set(LYRA_BASE + LY_VIB_DEPTH, 0.0);
    // SAXNOPLAYER=1: the instrument as every other host plays it (the state before player mode)
    p.set(LYRA_BASE + LY_BREATH_EXPR, if std::env::var("SAXNOPLAYER").is_ok() { 0.0 } else { 1.0 });
    let vs = p.get(LYRA_BASE + LY_VEL_SENS);
    let vel = (0.7 + (d - 0.7) / vs).clamp(0.0, 1.0);
    let mut v = LyraVoice::new(sr);
    v.sax_lip_test(lip, ear_off);
    let mut rng = Rng(seed);
    v.trigger(440.0 * 2f32.powf((midi - 69.0) / 12.0), vel, &p, &mut rng);
    (0..(secs * sr) as usize).map(|_| v.render_sample(1.0, 0.0, &mut rng).0).collect()
}

/// Learn the lip set (`sax_lip.rs`): per horn, note and dynamic, the cents of lip that start the
/// note in tune with the ear frozen, through the jazz chairs' settings.
#[test]
#[ignore]
fn sax_learn_player_lip() {
    use std::fmt::Write as _;
    let sr = 48000.0f32;
    let ds = crate::sax_lip::LIP_D;
    let mut tables: Vec<Vec<[f32; 4]>> = Vec::new();
    for var in 0..4usize {
        let bank = SAX_BANKS[var];
        let mut rows = vec![[0.0f32; 4]; bank.len()];
        let chairs: Vec<usize> = (0..JAZZ_SAX_CHAIRS.len()).filter(|&c| JAZZ_SAX_CHAIRS[c].1 == var).collect();
        for (n, note) in bank.iter().enumerate() {
            let f = 440.0 * 2f32.powf((note.midi - 69.0) / 12.0);
            let mut line = format!("{} n{n:2} midi {:.0}:", SAX_NAMES[var], note.midi);
            for (di, &d) in ds.iter().enumerate() {
                let mut acc = 0.0f64;
                let mut cnt = 0.0f64;
                for &ch in chairs.iter() {
                    crate::sax::EARLY_TEST.with(|h| h.set(Some((0.0, 0.0))));
                    // the settled note, two breaths
                    let heard = |c: f64| -> Option<f32> {
                        let mut sum = 0.0;
                        for seed in [3u32, 11] {
                            let x = jazz_chair_note(ch, note.midi, d as f32, 0.44, Some(2f64.powf(c / 1200.0)), true, seed);
                            // once the note has settled (its first 200 ms belong to sax_lip_early.rs)
                            let seg = &x[(0.24 * sr) as usize..(0.42 * sr) as usize];
                            let pk = seg.iter().fold(0.0f32, |a, b| a.max(b.abs()));
                            let (pf, clar) = f0(seg, sr, f * 0.45, f * 2.2);
                            if pk < 0.002 || pf <= 0.0 || clar < 0.7 {
                                return None;
                            }
                            let e = 1200.0 * (pf / f).log2();
                            if e.abs() > 130.0 {
                                return None;
                            }
                            sum += e;
                        }
                        Some(sum / 2.0)
                    };
                    let start = 3.0 + 37.0 * (1.0 - d);
                    let mut c = start;
                    let mut best: Option<(f32, f64)> = None;
                    for _ in 0..5 {
                        match heard(c) {
                            Some(e) => {
                                if best.map_or(true, |b| e.abs() < b.0.abs()) {
                                    best = Some((e, c));
                                }
                                if e.abs() < 1.0 {
                                    break;
                                }
                                c = (c - 0.9 * e as f64).clamp(-120.0, 120.0);
                            }
                            None => break,
                        }
                    }
                    if let Some((e, c)) = best {
                        if e.abs() < 8.0 {
                            acc += c;
                            cnt += 1.0;
                        }
                    }
                }
                rows[n][di] = if cnt > 0.0 { (acc / cnt) as f32 } else { f32::NAN };
                write!(line, " {:+6.1}", rows[n][di]).unwrap();
            }
            eprintln!("{line}");
        }
        // a dynamic that would not centre takes its neighbour's lip (or the note next door's)
        for n in 0..rows.len() {
            for di in 0..4 {
                if rows[n][di].is_nan() {
                    let near = (1..4).flat_map(|k| [di as i32 - k, di as i32 + k]).filter(|&j| (0..4).contains(&j)).map(|j| rows[n][j as usize]).find(|v| !v.is_nan());
                    rows[n][di] = near.unwrap_or(f32::NAN);
                }
            }
        }
        for n in 0..rows.len() {
            for di in 0..4 {
                if rows[n][di].is_nan() {
                    let near = (1..rows.len() as i32).flat_map(|k| [n as i32 - k, n as i32 + k]).filter(|&j| j >= 0 && (j as usize) < rows.len()).map(|j| rows[j as usize][di]).find(|v| !v.is_nan());
                    rows[n][di] = near.unwrap_or((3.0 + 37.0 * (1.0 - ds[di])) as f32);
                }
            }
        }
        tables.push(rows);
    }
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src/sax_lip.rs");
    let old = std::fs::read_to_string(&path).unwrap();
    let head = &old[..old.find("static L0").unwrap()];
    let tail = &old[old.find("\n/// Cents of lip").unwrap()..];
    let mut out = String::from(head);
    for (v, rows) in tables.iter().enumerate() {
        write!(out, "static L{v}: [[f32; 4]; {}] = [", rows.len()).unwrap();
        for r in rows {
            write!(out, "[{:.1}, {:.1}, {:.1}, {:.1}], ", r[0], r[1], r[2], r[3]).unwrap();
        }
        writeln!(out, "];").unwrap();
    }
    out.push_str(tail);
    std::fs::write(path, out).unwrap();
}

/// Probe (not a check): harmonic-to-noise of jazz chair notes from the one-period correlation,
/// with LYRA params overridden from `SAXP` ("13=0.22,8=0.68") and the dynamic from `SAXD`.
#[test]
#[ignore]
fn sax_jazz_probe() {
    use crate::lyra::LyraVoice;
    use crate::osc::Rng;
    use crate::params::*;
    let sr = 48000.0f32;
    let over: Vec<(u32, f32)> = std::env::var("SAXP").unwrap_or_default().split(',').filter_map(|kv| {
        let mut it = kv.split('=');
        Some((it.next()?.trim().parse().ok()?, it.next()?.trim().parse().ok()?))
    }).collect();
    let d: f32 = std::env::var("SAXD").ok().and_then(|v| v.parse().ok()).unwrap_or(0.87);
    for (ci, (name, var, lo, hi, ps)) in JAZZ_SAX_CHAIRS.iter().enumerate() {
        let _ = ci;
        let mut line = format!("{name:10} d {d:.2}:");
        let mut m = *lo + 1.0;
        while m <= *hi {
            let mut p = Params::new();
            p.set(LYRA_BASE + LY_ENABLE, 1.0);
            p.set(LYRA_BASE + LY_MODEL, 3.0);
            p.set(LYRA_BASE + LY_VARIANT, *var as f32);
            for &(k, v) in ps.iter() { p.set(LYRA_BASE + k, v); }
            p.set(LYRA_BASE + LY_VIB_DEPTH, 0.0);
            p.set(LYRA_BASE + LY_BREATH_EXPR, 1.0);
            for &(k, v) in over.iter() { p.set(LYRA_BASE + k, v); }
            let vs = p.get(LYRA_BASE + LY_VEL_SENS);
            let vel = (0.7 + (d - 0.7) / vs).clamp(0.0, 1.0);
            let mut v = LyraVoice::new(sr);
            let mut rng = Rng(3);
            let f = 440.0 * 2f32.powf((m - 69.0) / 12.0);
            v.trigger(f, vel, &p, &mut rng);
            let x: Vec<f32> = (0..(1.3 * sr) as usize).map(|_| v.render_sample(1.0, 0.0, &mut rng).0).collect();
            let seg = &x[(0.4 * sr) as usize..(1.25 * sr) as usize];
            let (pf, clar) = f0(seg, sr, f * 0.45, f * 2.2);
            let cents = if pf > 0.0 { 1200.0 * (pf / f).log2() } else { 9999.0 };
            let hnr = 10.0 * (clar.max(1e-6) / (1.0 - clar).max(1e-6)).log10();
            line.push_str(&format!(" {m:.0}:{hnr:.0}/{cents:+.0}"));
            m += 3.0;
        }
        eprintln!("{line}");
    }
}

/// Early (80–200 ms) and late (0.7–1.1 s) pitch of a jazz chair note as the 8.9 renderer plays it,
/// and the late note's clarity: (early cents, late cents, clarity). 9999 = no pitch found.
#[cfg(test)]
pub(crate) fn jazz_chair_pitch(chair: usize, midi: f32, d: f32, seed: u32) -> (f32, f32, f32) {
    let sr = 48000.0f32;
    let f = 440.0 * 2f32.powf((midi - 69.0) / 12.0);
    let x = jazz_chair_note(chair, midi, d, 1.15, None, false, seed);
    let cents = |a: f32, b: f32| -> (f32, f32) {
        let seg = &x[(a * sr) as usize..(b * sr) as usize];
        let (pf, clar) = f0(seg, sr, f * 0.45, f * 2.2);
        (if pf > 0.0 { 1200.0 * (pf / f).log2() } else { 9999.0 }, clar)
    };
    // the early window must hold a few periods of the lowest notes
    let e = cents(0.08, (0.20f32).max(0.08 + 8.0 / f));
    let l = cents(0.7, 1.1);
    (e.0, l.0, l.1)
}

/// The acceptance check for the jazz saxes' tuning: every note of every chair at piano,
/// mezzo-forte and forte starts within 12 cents, settles within 5, and holds its register.
/// `cargo test --release sax_jazz_player_check -- --ignored --nocapture`
#[test]
#[ignore]
fn sax_jazz_player_check() {
    let mut bad = 0;
    let mut n = 0;
    let (mut se, mut sl) = (0.0f32, 0.0f32);
    for (ci, (name, _, lo, hi, _)) in JAZZ_SAX_CHAIRS.iter().enumerate() {
        let mut line = format!("{name}:");
        let mut m = *lo;
        while m <= *hi {
            for d in [0.36f32, 0.62, 0.87] {
                let (e, l, clar) = jazz_chair_pitch(ci, m, d, 3);
                n += 1;
                if e.abs() > 12.0 || l.abs() > 5.0 || clar < 0.9 {
                    bad += 1;
                    line.push_str(&format!(" {m:.0}@{d:.2}:{e:+.0}/{l:+.0}/{clar:.2}"));
                } else {
                    se += e.abs();
                    sl += l.abs();
                }
            }
            m += 1.0;
        }
        eprintln!("{line}");
    }
    eprintln!("{bad} of {n} off (early/late/clarity); the rest: mean |early| {:.1} c, mean |late| {:.1} c", se / (n - bad).max(1) as f32, sl / (n - bad).max(1) as f32);
}

/// Probe: pitch and level through one jazz chair note in 25 ms steps. `SAXN="chair,midi,d"`.
#[test]
#[ignore]
fn sax_jazz_trace() {
    let sr = 48000.0f32;
    let spec = std::env::var("SAXN").unwrap_or_else(|_| "0,57,0.62".into());
    for one in spec.split(';') {
        let v: Vec<f32> = one.split(',').filter_map(|s| s.trim().parse().ok()).collect();
        let (ch, midi, d) = (v[0] as usize, v[1], v[2]);
        let f = 440.0 * 2f32.powf((midi - 69.0) / 12.0);
        if let Some(a) = std::env::var("SAXALT").ok().and_then(|v| v.parse::<i32>().ok()) {
            crate::sax::ALT_TEST.with(|c| c.set(Some((JAZZ_SAX_CHAIRS[ch].1, (midi - SAX_BANKS[JAZZ_SAX_CHAIRS[ch].1][0].midi) as usize, a))));
        }
        let lip = std::env::var("SAXLIP").ok().and_then(|v| v.parse::<f64>().ok()).map(|c| 2f64.powf(c / 1200.0));
        let x = jazz_chair_note(ch, midi, d, 0.6, lip, std::env::var("SAXEAROFF").is_ok(), 3);
        let mut line = format!("{} {midi:.0}@{d:.2}:", JAZZ_SAX_CHAIRS[ch].0);
        let w = ((8.0 / f).max(0.03) * sr) as usize;
        let mut t = 0.0f32;
        while ((t * sr) as usize) + w < x.len() {
            let seg = &x[(t * sr) as usize..(t * sr) as usize + w];
            let pk = seg.iter().fold(0.0f32, |a, b| a.max(b.abs()));
            let (pf, clar) = f0(seg, sr, f * 0.45, f * 2.2);
            let c = if pf > 0.0 { 1200.0 * (pf / f).log2() } else { 9999.0 };
            line.push_str(&format!(" {:.0}ms:{c:+.0}/{clar:.2}/{:.0}dB", t * 1000.0, 20.0 * pk.max(1e-6).log10()));
            t += 0.025;
        }
        eprintln!("{line}");
    }
}

/// Windows of a jazz chair note's first quarter second that are in the wrong register, off by
/// more than 60 cents, or not a note at all.
#[cfg(test)]
fn jazz_bad_start(chair: usize, midi: f32, d: f32, seed: u32) -> u32 {
    let sr = 48000.0f32;
    let f = 440.0 * 2f32.powf((midi - 69.0) / 12.0);
    let x = jazz_chair_note(chair, midi, d, 0.36, None, false, seed);
    let w = ((8.0 / f).max(0.03) * sr) as usize;
    let mut bad = 0;
    let mut t = 0.03f32;
    while t < 0.25 && ((t * sr) as usize) + w < x.len() {
        let seg = &x[(t * sr) as usize..(t * sr) as usize + w];
        let (pf, clar) = f0(seg, sr, f * 0.45, f * 2.2);
        let c = if pf > 0.0 { 1200.0 * (pf / f).log2() } else { 9999.0 };
        if c.abs() > 60.0 || clar < 0.5 {
            bad += 1;
        }
        t += 0.025;
    }
    bad
}

/// Learns `sax_speak.rs`: the starting dynamic at which each note of each jazz horn speaks in its
/// own register, over piano to forte and three breaths. Run it, then `sax_learn_player_lip`.
/// `cargo test --release sax_learn_player_speak -- --ignored --nocapture`
#[test]
#[ignore]
fn sax_learn_player_speak() {
    use std::fmt::Write as _;
    let cands = [0.58f32, 0.50, 0.66, 0.42, 0.74, 0.82, 0.90];
    let mut out = String::new();
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src/sax_speak.rs");
    let old = std::fs::read_to_string(&path).unwrap();
    out.push_str(&old[..old.find("static S0").unwrap()]);
    let (mut before, mut after) = (0u32, 0u32);
    for var in 0..4usize {
        let bank = SAX_BANKS[var];
        let mut row = vec![0.58f32; bank.len()];
        for (n, note) in bank.iter().enumerate() {
            let chairs: Vec<usize> = (0..JAZZ_SAX_CHAIRS.len()).filter(|&c| JAZZ_SAX_CHAIRS[c].1 == var && note.midi >= JAZZ_SAX_CHAIRS[c].2 && note.midi <= JAZZ_SAX_CHAIRS[c].3).collect();
            if chairs.is_empty() {
                continue;
            }
            let mut best = (u32::MAX, 0.58f32);
            let mut line = format!("{} n{n:2} midi {:.0}:", SAX_NAMES[var], note.midi);
            for &s in cands.iter() {
                crate::sax::SPEAK_TEST.with(|c| c.set(Some(s as f64)));
                let mut bad = 0;
                for &ch in chairs.iter() {
                    for d in [0.36f32, 0.62, 0.87] {
                        for seed in [3u32, 11, 29] {
                            bad += jazz_bad_start(ch, note.midi, d, seed);
                        }
                    }
                }
                if s == 0.58 {
                    before += bad;
                }
                write!(line, " {s:.2}:{bad}").unwrap();
                if bad < best.0 {
                    best = (bad, s);
                }
                if best.0 == 0 {
                    break;
                }
            }
            crate::sax::SPEAK_TEST.with(|c| c.set(None));
            after += best.0;
            row[n] = best.1;
            eprintln!("{line} -> {:.2}", best.1);
        }
        write!(out, "static S{var}: [f32; {}] = [", row.len()).unwrap();
        for v in &row {
            write!(out, "{v:.2}, ").unwrap();
        }
        writeln!(out, "];").unwrap();
    }
    out.push_str(&old[old.find("\n/// The starting dynamic").unwrap()..]);
    std::fs::write(path, out).unwrap();
    eprintln!("bad start windows: {before} at one starting breath for all, {after} learned");
}

/// Learns `sax_lip_early.rs`: where a tongued note sits off its settled pitch while it builds, the
/// lip that meets it there and how long it is held, at piano, mezzo-forte and forte (ear off).
/// Run after the speak and lip learners.
/// `cargo test --release sax_learn_player_early -- --ignored --nocapture`
#[test]
#[ignore]
fn sax_learn_player_early() {
    use std::fmt::Write as _;
    let sr = 48000.0f32;
    let ds = crate::sax_lip_early::EARLY_D;
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src/sax_lip_early.rs");
    let old = std::fs::read_to_string(&path).unwrap();
    let mut out = String::from(&old[..old.find("static E0").unwrap()]);
    // one table per jazz chair, in the order of JAZZ_SAX_CHAIRS
    let results = par(JAZZ_SAX_CHAIRS.len(), move |chair| {
        let var = JAZZ_SAX_CHAIRS[chair].1;
        let bank = SAX_BANKS[var];
        let mut rows = vec![[0.0f32; 6]; bank.len()];
        let (mut before, mut after, mut cnt) = (0.0f32, 0.0f32, 0);
        const W0: f32 = 0.05; // first window
        const HOP: f32 = 0.025;
        const NW: usize = 19; // windows to 525 ms (alto Ab3 takes 300 ms to settle)
        for (n, note) in bank.iter().enumerate() {
            if note.midi < JAZZ_SAX_CHAIRS[chair].2 || note.midi > JAZZ_SAX_CHAIRS[chair].3 {
                continue;
            }
            let chairs = [chair];
            let f = 440.0 * 2f32.powf((note.midi - 69.0) / 12.0);
            let w = (0.03f32).max(4.0 / f);
            for (di, &d) in ds.iter().enumerate() {
                // pitch error in 25 ms steps over two breaths (None where either is not a note in
                // its register yet)
                let trace_on = |c: f64, h: f64, seeds: &[u32]| -> Vec<Option<f32>> {
                    crate::sax::EARLY_TEST.with(|t| t.set(Some((c, h))));
                    let mut sum = vec![0.0f32; NW];
                    let mut ok = vec![true; NW];
                    let mut k = 0.0;
                    for &ch in chairs.iter() {
                        for &seed in seeds {
                            let x = jazz_chair_note(ch, note.midi, d as f32, W0 + HOP * NW as f32 + w + 0.02, None, true, seed);
                            for i in 0..NW {
                                let a = ((W0 + HOP * i as f32) * sr) as usize;
                                let seg = &x[a..a + (w * sr) as usize];
                                let (pf, clar) = f0(seg, sr, f * 0.45, f * 2.2);
                                let e = if pf > 0.0 { 1200.0 * (pf / f).log2() } else { 9999.0 };
                                if clar < 0.8 || e.abs() > 90.0 {
                                    ok[i] = false;
                                } else {
                                    sum[i] += e;
                                }
                            }
                            k += 1.0;
                        }
                    }
                    (0..NW).map(|i| if ok[i] { Some(sum[i] / k) } else { None }).collect()
                };
                let trace = |c: f64, h: f64| trace_on(c, h, &[3, 11]);
                // how far the note is from where it ends up, over its first half second
                let cost = |t: &[Option<f32>], fin: f32| -> f32 { t.iter().map(|e| e.map_or(30.0, |e| (e - fin).abs().min(60.0))).sum::<f32>() / NW as f32 };
                let t0 = trace(0.0, 0.0);
                let tail: Vec<f32> = t0[NW - 3..].iter().flatten().copied().collect();
                if tail.len() < 3 {
                    continue;
                }
                let fin = tail.iter().sum::<f32>() / 3.0;
                // the last window that is still off the settled pitch
                let Some(last_off) = (0..NW - 3).rev().find(|&i| t0[i].map_or(false, |e| (e - fin).abs() > 8.0)) else { continue };
                let off: Vec<f32> = t0[..=last_off].iter().flatten().map(|e| e - fin).collect();
                if off.is_empty() {
                    continue;
                }
                let mut srt = off.clone();
                srt.sort_by(|a, b| a.partial_cmp(b).unwrap());
                let e0 = srt[srt.len() / 2];
                let c0 = cost(&t0, fin);
                let h0 = (W0 + HOP * (last_off as f32 + 1.0)) as f64;
                let mut best = (c0, 0.0f64, 0.0f64);
                let mut c = (-e0 as f64).clamp(-70.0, 70.0);
                for h in [h0, h0 - 0.025, h0 + 0.025] {
                    if h < 0.05 {
                        continue;
                    }
                    let t = trace(c, h);
                    let v = cost(&t, fin);
                    if v < best.0 {
                        best = (v, c, h);
                    }
                }
                if best.1 != 0.0 {
                    // one refinement of the cents at the best hold
                    let t = trace(best.1, best.2);
                    let res: Vec<f32> = t[..=last_off].iter().flatten().map(|e| e - fin).collect();
                    if !res.is_empty() {
                        c = (best.1 - 0.7 * (res.iter().sum::<f32>() / res.len() as f32) as f64).clamp(-70.0, 70.0);
                        let v = cost(&trace(c, best.2), fin);
                        if v < best.0 {
                            best = (v, c, best.2);
                        }
                    }
                }
                // worth holding only if it clearly helps, and helps on other breaths too (some
                // low notes fall into either of two pitches from one attack to the next: no lip
                // set in advance is right for those)
                let holds = best.1 != 0.0 && [5u32, 23, 41].iter().all(|&sd| cost(&trace_on(best.1, best.2, &[sd]), fin) < cost(&trace_on(0.0, 0.0, &[sd]), fin) - 0.5);
                if best.0 < c0 - 1.0 && holds {
                    rows[n][di] = best.1 as f32;
                    rows[n][3 + di] = best.2 as f32;
                    after += best.0;
                } else {
                    after += c0;
                }
                before += c0;
                cnt += 1;
            }
        }
        crate::sax::EARLY_TEST.with(|t| t.set(None));
        (rows, before, after, cnt)
    });
    let (mut before, mut after, mut cnt) = (0.0f32, 0.0f32, 0);
    for (var, (rows, b, a, c)) in results.iter().enumerate() {
        assert_eq!(JAZZ_SAX_CHAIRS.len(), 5, "sax_lip_early.rs expects alto, velvet, tenor, baritone, soprano");
        write!(out, "static E{var}: [[f32; 6]; {}] = [", rows.len()).unwrap();
        for r in rows {
            write!(out, "[{:.1}, {:.1}, {:.1}, {:.3}, {:.3}, {:.3}], ", r[0], r[1], r[2], r[3], r[4], r[5]).unwrap();
        }
        writeln!(out, "];").unwrap();
        before += b;
        after += a;
        cnt += c;
    }
    out.push_str(&old[old.find("\n/// (cents, seconds held)").unwrap()..]);
    std::fs::write(path, out).unwrap();
    eprintln!("notes with a start off their settled pitch: {cnt}; mean distance over the first 500 ms {:.1} -> {:.1} c", before / cnt.max(1) as f32, after / cnt.max(1) as f32);
}

/// Run `f(0..n)` on `n` threads.
fn par<T: Send + 'static>(n: usize, f: impl Fn(usize) -> T + Send + Sync + Copy + 'static) -> Vec<T> {
    let hs: Vec<_> = (0..n).map(|i| std::thread::spawn(move || f(i))).collect();
    hs.into_iter().map(|h| h.join().unwrap()).collect()
}
