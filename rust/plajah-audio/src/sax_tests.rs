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
