//! Checks and listening renders for the BRASS engine on its own (no host instrument).

use crate::brass::*;
use crate::brass_tables::BRASS_INSTS;

pub(crate) const SR: f32 = 48000.0;

pub(crate) fn render_with(core: &mut BrassCore, midi: f32, c: BrassControls, secs: f32, hold: f32, seed: u32) -> Vec<f32> {
    core.trigger(midi, c, false, seed);
    let n = (secs * SR) as usize;
    let mut out = Vec::with_capacity(n);
    for i in 0..n {
        if i == (hold * SR) as usize {
            core.release();
        }
        out.push(core.render(0.0));
    }
    out
}

pub(crate) fn render_note(inst: usize, midi: f32, dynamic: f32, secs: f32, tweak: &dyn Fn(&mut BrassControls)) -> Vec<f32> {
    let mut s = BrassCore::new(SR);
    let mut c = BrassControls { inst, dynamic, vib_depth: 0.0, accuracy: 1.0, ..Default::default() };
    tweak(&mut c);
    render_with(&mut s, midi, c, secs, secs, 77)
}

/// Fundamental by normalised autocorrelation (Hz) and its clarity.
pub(crate) fn f0(x: &[f32], sr: f32, lo: f32, hi: f32) -> (f32, f32) {
    let n = x.len();
    let (tmin, tmax) = ((sr / hi) as usize, (sr / lo) as usize);
    if n < tmax + 16 {
        return (0.0, 0.0);
    }
    let w = n - tmax - 1;
    let e0: f32 = x[..w].iter().map(|v| v * v).sum::<f32>().max(1e-12);
    let mut r = vec![0.0f32; tmax + 2];
    for t in tmin.max(1)..=tmax + 1 {
        let mut s = 0.0;
        let mut e1 = 0.0;
        for i in 0..w {
            s += x[i] * x[i + t];
            e1 += x[i + t] * x[i + t];
        }
        r[t] = s / (e0 * e1).sqrt().max(1e-12);
    }
    let gmax = r[tmin..=tmax].iter().cloned().fold(-1.0, f32::max);
    for t in tmin.max(2)..tmax {
        if r[t] > r[t - 1] && r[t] >= r[t + 1] && r[t] > 0.85 * gmax {
            let (a, b, c) = (r[t - 1], r[t], r[t + 1]);
            let off = 0.5 * (a - c) / (a - 2.0 * b + c);
            return (sr / (t as f32 + off), b);
        }
    }
    (0.0, 0.0)
}

pub(crate) fn rms(x: &[f32]) -> f32 {
    (x.iter().map(|v| v * v).sum::<f32>() / x.len().max(1) as f32).sqrt()
}

/// Magnitude spectrum (Hann, power of two ≥ len) → (bin Hz, power per bin).
pub(crate) fn spectrum(x: &[f32]) -> (f32, Vec<f32>) {
    let mut n = 1;
    while n < x.len() {
        n <<= 1;
    }
    n = n.min(1 << 15);
    let len = x.len().min(n);
    let mut re = vec![0.0f64; n];
    let mut im = vec![0.0f64; n];
    for i in 0..len {
        let w = 0.5 - 0.5 * (2.0 * std::f64::consts::PI * i as f64 / len as f64).cos();
        re[i] = x[i] as f64 * w;
    }
    // iterative radix-2
    let mut j = 0;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j |= bit;
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }
    let mut l = 2;
    while l <= n {
        let ang = -2.0 * std::f64::consts::PI / l as f64;
        for i in (0..n).step_by(l) {
            for k in 0..l / 2 {
                let (wr, wi) = ((ang * k as f64).cos(), (ang * k as f64).sin());
                let (a, b) = (i + k, i + k + l / 2);
                let tr = re[b] * wr - im[b] * wi;
                let ti = re[b] * wi + im[b] * wr;
                re[b] = re[a] - tr;
                im[b] = im[a] - ti;
                re[a] += tr;
                im[a] += ti;
            }
        }
        l <<= 1;
    }
    let p: Vec<f32> = (0..n / 2).map(|k| (re[k] * re[k] + im[k] * im[k]) as f32).collect();
    (SR / n as f32, p)
}

pub(crate) fn centroid(x: &[f32]) -> f32 {
    let (bin, p) = spectrum(x);
    let (mut a, mut b) = (0.0f64, 0.0f64);
    for (k, v) in p.iter().enumerate().skip(1) {
        let f = k as f64 * bin as f64;
        if f > 12000.0 {
            break;
        }
        a += f * *v as f64;
        b += *v as f64;
    }
    (a / b.max(1e-30)) as f32
}

/// Fraction of power in [lo, hi) Hz.
pub(crate) fn band(x: &[f32], lo: f32, hi: f32) -> f32 {
    let (bin, p) = spectrum(x);
    let (mut a, mut b) = (0.0f64, 0.0f64);
    for (k, v) in p.iter().enumerate().skip(1) {
        let f = k as f32 * bin;
        if f >= lo && f < hi {
            a += *v as f64;
        }
        b += *v as f64;
    }
    (a / b.max(1e-30)) as f32
}

pub(crate) fn midi_hz(m: f32) -> f32 {
    440.0 * 2f32.powf((m - 69.0) / 12.0)
}

#[test]
#[ignore]
fn brass_explore() {
    let inst: usize = std::env::var("BR_INST").ok().and_then(|v| v.parse().ok()).unwrap_or(0);
    let off: f32 = std::env::var("BR_NOTE").ok().and_then(|v| v.parse().ok()).unwrap_or(18.0);
    let notes = BRASS_INSTS[inst].notes;
    let midi = notes[0].midi + off;
    let target = midi_hz(midi);
    eprintln!("{} midi {midi} ({target:.1} Hz)", BRASS_NAMES[inst]);
    for &lr in &[0.85f64, 0.95, 1.05, 1.15, 1.3, 1.5] {
        let mut row = String::new();
        for &thr in &[300.0f64, 700.0, 1500.0, 3000.0, 6000.0, 12000.0] {
            let mut s = BrassCore::new(SR);
            s.habit_override = Some((1.0, lr, thr / 1.1, 5.0));
            let x = render_with(&mut s, midi, BrassControls { inst, dynamic: 0.0, vib_depth: 0.0, accuracy: 1.0, ..Default::default() }, 0.8, 0.8, 7);
            let seg = &x[(0.45 * SR) as usize..(0.78 * SR) as usize];
            let (f, cl) = f0(seg, SR, target * 0.3, target * 3.0);
            let c = if f > 0.0 { 1200.0 * (f / target).log2() } else { 9999.0 };
            row.push_str(&format!(" {:>6.0}c/{:.2}/{:.3}", c, cl, rms(seg)));
        }
        eprintln!("lip x{lr:.2}:{row}");
    }
}

#[test]
#[ignore]
fn brass_trace() {
    let inst: usize = std::env::var("BR_INST").ok().and_then(|v| v.parse().ok()).unwrap_or(0);
    let lr: f64 = std::env::var("BR_LIP").ok().and_then(|v| v.parse().ok()).unwrap_or(0.9);
    let thr: f64 = std::env::var("BR_THR").ok().and_then(|v| v.parse().ok()).unwrap_or(3000.0);
    let midi = BRASS_INSTS[inst].notes[0].midi + 18.0;
    let mut s = BrassCore::new(SR);
    s.habit_override = Some((1.0, lr, thr / 1.1, 5.0));
    s.trigger(midi, BrassControls { inst, dynamic: 0.0, vib_depth: 0.0, accuracy: 1.0, breath: 0.0, ..Default::default() }, false, 3);
    let mut mn = [f64::MAX; 4];
    let mut mx = [f64::MIN; 4];
    for i in 0..(0.5 * SR) as usize {
        s.render(0.0);
        let d = [s.dbg.0, s.dbg.1, s.dbg.2, s.dbg.3];
        for k in 0..4 {
            mn[k] = mn[k].min(d[k]);
            mx[k] = mx[k].max(d[k]);
        }
        if i % 2400 == 2399 {
            eprintln!("t {:.2}: pm {:.0}..{:.0}  x {:.2e}..{:.2e}  u {:.2e}..{:.2e}  p {:.0}..{:.0}", i as f32 / SR, mn[0], mx[0], mn[1], mx[1], mn[2], mx[2], mn[3], mx[3]);
            mn = [f64::MAX; 4];
            mx = [f64::MIN; 4];
        }
    }
}

#[test]
#[ignore]
fn brass_zcheck() {
    let fing: usize = std::env::var("BR_FING").ok().and_then(|v| v.parse().ok()).unwrap_or(0); let b = &BRASS_INSTS[0].banks[0][fing];
    let mut last = (0.0f64, 0.0f64, 0.0f64);
    for fi in 0..3000 {
        let f = 60.0 + fi as f64 * 0.5;
        let s = C64::new(0.0, 2.0 * std::f64::consts::PI * f);
        let mut z = C64::new(b.r0 as f64, 0.0);
        for m in b.modes {
            let p = C64::new(m[0] as f64, m[1] as f64);
            let a = C64::new(m[2] as f64, m[3] as f64);
            z = z + a / (s - p) + a.conj() / (s - p.conj());
        }
        let a = z.abs();
        if last.1 > last.0 && last.1 > a { eprintln!("peak {:.1} Hz |Z| {:.2}", f - 0.5, last.1); }
        last = (last.1, a, 0.0);
    }
    eprintln!("modes {:?}", &b.modes[..4]);
}

#[test]
#[ignore]
fn brass_sweep() {
    let inst: usize = std::env::var("BR_INST").ok().and_then(|v| v.parse().ok()).unwrap_or(0);
    let off: f32 = std::env::var("BR_NOTE").ok().and_then(|v| v.parse().ok()).unwrap_or(18.0);
    let midi = BRASS_INSTS[inst].notes[0].midi + off;
    let target = midi_hz(midi);
    eprintln!("{} midi {midi} ({target:.0} Hz) — cup-pressure swing (Pa) and pitch (c)", BRASS_NAMES[inst]);
    for k in 0..14 {
        let lr = 0.55 + 0.08 * k as f64;
        let mut row = String::new();
        for &thr in &[800.0f64, 2000.0, 5000.0, 12000.0] {
            let mut s = BrassCore::new(SR);
            s.habit_override = Some((1.0, lr, thr / 1.1, 5.0));
            s.trigger(midi, BrassControls { inst, dynamic: 0.0, vib_depth: 0.0, accuracy: 1.0, breath: 0.0, ..Default::default() }, false, 3);
            let mut ps = Vec::new();
            for i in 0..(0.6 * SR) as usize {
                s.render(0.0);
                if i > (0.35 * SR) as usize {
                    ps.push(s.dbg.3 as f32);
                }
            }
            let mean = ps.iter().sum::<f32>() / ps.len() as f32;
            let ac: Vec<f32> = ps.iter().map(|v| v - mean).collect();
            let (f, _) = f0(&ac, SR, target * 0.3, target * 3.0);
            let c = if f > 0.0 { 1200.0 * (f / target).log2() } else { 9999.0 };
            row.push_str(&format!(" {:>7.0}Pa {:>6.0}c", rms(&ac) * 1.414, c));
        }
        eprintln!("lip x{lr:.2}:{row}");
    }
}

/// Real-time cost of one voice at 48 kHz (fraction of one core), per horn.
#[test]
#[ignore]
fn brass_cost() {
    for inst in 0..BRASS_INSTS.len() {
        let midi = BRASS_INSTS[inst].notes[0].midi + 14.0;
        for mute in [0usize, 5] {
            let mut s = BrassCore::new(SR);
            s.habit_override = Some((1.0, 0.75, 1500.0, 5.0));
            let c = BrassControls { inst, mute, plunger: 0.5, dynamic: 0.6, ..Default::default() };
            s.trigger(midi, c, false, 1);
            // Best of three 1.5 s runs: other work on the machine only ever adds time.
            let n = (1.5 * SR) as usize;
            let mut acc = 0.0f32;
            let mut cost = f64::MAX;
            for _ in 0..3 {
                let t0 = std::time::Instant::now();
                for _ in 0..n {
                    acc += s.render(0.0);
                }
                cost = cost.min(t0.elapsed().as_secs_f64() / 1.5);
            }
            eprintln!("{} mute {mute}: {:.2}% of a core ({acc:.1})", BRASS_NAMES[inst], cost * 100.0);
        }
    }
}

#[test]
#[ignore]
fn brass_out_trace() {
    let inst: usize = std::env::var("BR_INST").ok().and_then(|v| v.parse().ok()).unwrap_or(6);
    let midi = BRASS_INSTS[inst].notes[0].midi + 14.0;
    let mut s = BrassCore::new(SR);
    s.habit_override = Some((1.0, 0.75, 1500.0, 5.0));
    s.trigger(midi, BrassControls { inst, dynamic: 0.6, ..Default::default() }, false, 1);
    for i in 0..(4.0 * SR) as usize {
        let y = s.render(0.0);
        if i % 12000 == 0 || !y.is_finite() || y.abs() > 5.0 {
            eprintln!("{i}: {y:.4} p {:.1}", s.dbg.3);
            if !y.is_finite() { break; }
        }
    }
}

/// Does the note hold its slot at this lip ratio and pressure? Pitch in cents, or None.
fn holds(inst: usize, midi: f32, lip: f64, pm: f64, pitch: f64, seed: u32) -> Option<f32> {
    let target = midi_hz(midi);
    let mut s = BrassCore::new(SR);
    // dynamic 0 → pm = thr·1.1
    s.habit_override = Some((pitch, lip, pm / 1.1, 5.0));
    s.ear_off = true;
    let c = BrassControls { inst, dynamic: 0.0, vib_depth: 0.0, accuracy: 1.0, breath: 0.1, ..Default::default() };
    let x = render_with(&mut s, midi, c, 0.62, 0.62, seed);
    let seg = &x[(0.36 * SR) as usize..(0.6 * SR) as usize];
    if !seg.iter().all(|v| v.is_finite()) || rms(seg) < 1e-4 {
        return None;
    }
    let (f, cl) = f0(seg, SR, target * 0.45, target * 2.2);
    if f <= 0.0 || cl < 0.8 {
        return None;
    }
    let cents = 1200.0 * (f / target).log2();
    if cents.abs() > 60.0 { None } else { Some(cents) }
}

/// The settled pitch (cents) of a note at mf with the ear off, as a player hears it after the attack.
fn centre_cents(inst: usize, midi: f32, habit: (f64, f64, f64, f64)) -> Option<f32> {
    let target = midi_hz(midi);
    let mut s = BrassCore::new(SR);
    s.habit_override = Some(habit);
    s.ear_off = true;
    let c = BrassControls { inst, dynamic: 0.5, vib_depth: 0.0, accuracy: 1.0, ..Default::default() };
    let x = render_with(&mut s, midi, c, 1.0, 1.0, 23);
    let seg = &x[(0.6 * SR) as usize..(0.95 * SR) as usize];
    if !seg.iter().all(|v| v.is_finite()) || rms(seg) < 1e-4 {
        return None;
    }
    let (f, cl) = f0(seg, SR, target * 0.45, target * 2.2);
    if f <= 0.0 || cl < 0.7 {
        return None;
    }
    let c = 1200.0 * (f / target).log2();
    if c.abs() > 120.0 { None } else { Some(c) }
}

/// Learn each note's habit: the lip ratio with the widest pressure window on its partial, the
/// threshold and ff ceiling there, and the pitch ratio that centres it. Writes `brass_habits.rs`.
#[test]
#[ignore]
fn brass_learn_habits() {
    use std::fmt::Write as _;
    let ladder = [0.25f64, 0.4, 0.6, 0.85, 1.2, 1.7, 2.4, 3.4, 4.8, 6.8, 9.6];
    let handles: Vec<_> = (0..BRASS_INSTS.len()).map(|inst| {
        std::thread::spawn(move || {
            let notes = BRASS_INSTS[inst].notes;
            let mut row = Vec::new();
            for (n, note) in notes.iter().enumerate() {
                let f = midi_hz(note.midi) as f64;
                let guess = crate::brass::brass_ref_pa(inst, f);
                let mut best: Option<(f64, f64, f64, f64, f64)> = None; // (score, lip, thr, ceil, pitch)
                let mut cands: Vec<(f64, f64, f64, f64, f64)> = Vec::new();
                // Coarse pass first; a note that will not slot gets a fine lip grid and a dense ladder.
                let fine_ladder: Vec<f64> = (0..23).map(|i| 0.25 * 1.18f64.powi(i)).collect();
                // Later passes retune the bore a little flat or sharp: a weak low slot the lips pull
                // 100 c off still holds once the player "lips" it into place.
                for pass in 0..5 {
                if pass >= 1 && best.is_some() { break; }
                let (lad, step, top, p0): (&[f64], f64, f64, f64) = match pass {
                    0 => (&ladder, 0.03, 0.95, 1.0),
                    1 => (&fine_ladder, 0.01, 1.0, 1.0),
                    2 => (&ladder, 0.03, 0.95, 0.94),
                    3 => (&ladder, 0.03, 0.95, 0.89),
                    _ => (&ladder, 0.03, 0.95, 1.06),
                };
                let mut lip = 0.60;
                while lip < top {
                    let ok: Vec<bool> = lad.iter().map(|k| holds(inst, note.midi, lip, guess * k, p0, 11).is_some()).collect();
                    // longest run of holding pressures
                    let (mut bs, mut bl, mut cs, mut cl) = (0usize, 0usize, 0usize, 0usize);
                    for (i, &o) in ok.iter().enumerate() {
                        if o {
                            if cl == 0 { cs = i; }
                            cl += 1;
                            if cl > bl { bl = cl; bs = cs; }
                        } else {
                            cl = 0;
                        }
                    }
                    if bl > 0 {
                        let thr = guess * lad[bs];
                        let ceil = lad[bs + bl - 1] / lad[bs];
                        let score = ceil.ln() + 0.01 * (lip - 0.75).abs().recip().min(10.0);
                        cands.push((score, lip, thr, ceil, p0));
                        if best.map_or(true, |b| score > b.0) {
                            best = Some((score, lip, thr, ceil, p0));
                        }
                    }
                    lip += step;
                }
                }
                // Try candidates best first; keep the first that centres within a lip's reach of its
                // bore (≤ 90 c of correction) and settles within 2 c. Otherwise the best one, as is.
                cands.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap());
                let mut chosen: Option<(f64, f64, f64, f64)> = None;
                let mut fallback: Option<(f64, f64, f64, f64)> = None;
                for &(_, lip, thr, ceil, p0) in cands.iter().take(8) {
                    let mut p = p0;
                    let mut last = None;
                    for _ in 0..7 {
                        last = centre_cents(inst, note.midi, (p, lip, thr, ceil.max(1.5)));
                        match last {
                            Some(c) if c.abs() > 1.0 => p *= 2f64.powf(-(c as f64) * 0.85 / 1200.0),
                            _ => break,
                        }
                    }
                    let settled = matches!(last, Some(c) if c.abs() <= 2.0);
                    if settled && fallback.is_none() {
                        fallback = Some((p, lip, thr, ceil.max(1.5)));
                    }
                    if settled && (1200.0 * p.log2()).abs() <= 90.0 {
                        chosen = Some((p, lip, thr, ceil.max(1.5)));
                        break;
                    }
                }
                let (pitch, lip, thr, ceil) = match (chosen.or(fallback), best) {
                    (Some(c), _) => c,
                    (None, Some((_, lip, thr, ceil, p0))) => (p0, lip, thr, ceil.max(1.5)),
                    (None, None) => (1.0, 0.75, guess, 3.0),
                };
                eprintln!("{} n{n:2} midi {:.0}: {} lip {lip:.2} thr {thr:.0} Pa ceil x{ceil:.1} pitch {:+.1} c", BRASS_NAMES[inst], note.midi, if chosen.is_some() { "ok  " } else if best.is_some() { "WEAK" } else { "FAIL" }, 1200.0 * pitch.log2());
                row.push((pitch, lip, thr, ceil));
            }
            row
        })
    }).collect();
    let tables: Vec<Vec<(f64, f64, f64, f64)>> = handles.into_iter().map(|h| h.join().unwrap()).collect();
    let mut out = String::from("//! Learned playing habits for the brass: per note, (pitch ratio, lip-to-note frequency ratio,
//! threshold blowing pressure Pa, ff ceiling × threshold). GENERATED — regenerate after any change
//! to the bore tables or the lips: `cargo test --release brass_learn_habits -- --ignored`.

");
    for (i, row) in tables.iter().enumerate() {
        write!(out, "static H{i}: [(f64, f64, f64, f64); {}] = [", row.len()).unwrap();
        for (p, l, t, c) in row {
            write!(out, "({p:.5}, {l:.3}, {t:.1}, {c:.2}), ").unwrap();
        }
        writeln!(out, "];").unwrap();
    }
    out.push_str("
pub fn habit(inst: usize, note: usize) -> (f64, f64, f64, f64) {
    let t: &[(f64, f64, f64, f64)] = match inst {
");
    for i in 0..tables.len() {
        writeln!(out, "        {i} => &H{i},").unwrap();
    }
    out.push_str("        _ => &H0,
    };
    t.get(note).copied().unwrap_or((1.0, 0.75, 1500.0, 4.0))
}
");
    std::fs::write(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src/brass_habits.rs"), out).unwrap();
}

// ── acceptance checks ───────────────────────────────────────────────────────────────────────

fn par<T: Send + 'static>(n: usize, f: impl Fn(usize) -> T + Send + Sync + Copy + 'static) -> Vec<T> {
    let hs: Vec<_> = (0..n).map(|i| std::thread::spawn(move || f(i))).collect();
    hs.into_iter().map(|h| h.join().unwrap()).collect()
}

/// Every note of every horn, open and at mf, settles within 5 cents.
#[test]
fn brass_pitch_in_tune_across_ranges() {
    let rows = par(BRASS_INSTS.len(), |inst| {
        let mut worst = (0.0f32, 0.0f32);
        let mut report = String::new();
        for note in BRASS_INSTS[inst].notes.iter() {
            let x = render_note(inst, note.midi, 0.5, 1.1, &|_| {});
            assert!(x.iter().all(|v| v.is_finite()), "{} {} not finite", BRASS_NAMES[inst], note.midi);
            let t = midi_hz(note.midi);
            let (f, cl) = f0(&x[(0.7 * SR) as usize..(1.05 * SR) as usize], SR, t * 0.45, t * 2.2);
            let c = if f > 0.0 { 1200.0 * (f / t).log2() } else { 9999.0 };
            report.push_str(&format!(" {:.0}:{:+.1}({:.2})", note.midi, c, cl));
            if c.abs() > worst.0.abs() {
                worst = (c, note.midi);
            }
        }
        (inst, worst, report)
    });
    let mut fails = Vec::new();
    for (inst, worst, report) in rows {
        eprintln!("{}: worst {:+.1} c at {:.0}\n {report}", BRASS_NAMES[inst], worst.0, worst.1);
        if worst.0.abs() > 5.0 {
            fails.push(format!("{} {:.0}: {:+.1} c", BRASS_NAMES[inst], worst.1, worst.0));
        }
    }
    assert!(fails.is_empty(), "out of tune: {fails:?}");
}

fn steady(inst: usize, midi: f32, d: f32, mute: usize) -> Vec<f32> {
    let x = render_note(inst, midi, d, 1.0, &|c| c.mute = mute);
    x[(0.45 * SR) as usize..(0.95 * SR) as usize].to_vec()
}

/// pp → ff spans at least 25 dB, and the sound brightens as it gets louder, on every horn.
#[test]
fn brass_dynamics_and_brightness() {
    let rows = par(BRASS_INSTS.len(), |inst| {
        let notes = BRASS_INSTS[inst].notes;
        let mut out = Vec::new();
        for frac in [0.25f32, 0.5, 0.75] {
            let midi = notes[((notes.len() - 1) as f32 * frac) as usize].midi;
            let (pp, mf, ff) = (steady(inst, midi, 0.0, 0), steady(inst, midi, 0.5, 0), steady(inst, midi, 1.0, 0));
            let db = 20.0 * (rms(&ff) / rms(&pp).max(1e-9)).log10();
            out.push((midi, db, centroid(&pp), centroid(&mf), centroid(&ff)));
        }
        (inst, out)
    });
    let mut fails = Vec::new();
    for (inst, out) in rows {
        for (midi, db, cp, cm, cf) in out {
            eprintln!("{} {midi:.0}: pp→ff {db:.1} dB, centroid {cp:.0} / {cm:.0} / {cf:.0} Hz", BRASS_NAMES[inst]);
            if db < 25.0 {
                fails.push(format!("{} {midi:.0}: {db:.1} dB", BRASS_NAMES[inst]));
            }
            if !(cf > cm && cm > cp) {
                fails.push(format!("{} {midi:.0}: brightness not rising {cp:.0}/{cm:.0}/{cf:.0}", BRASS_NAMES[inst]));
            }
        }
    }
    assert!(fails.is_empty(), "{fails:?}");
}

/// Mutes change the spectrum the way the real ones do (trumpet and trombone, mid-range, mf).
#[test]
fn brass_mute_spectra() {
    let rows = par(2, |k| {
        let inst = [0usize, 3][k];
        let notes = BRASS_INSTS[inst].notes;
        let midi = notes[notes.len() / 2].midi;
        let x: Vec<Vec<f32>> = (0..6).map(|m| {
            if m == 5 {
                let y = render_note(inst, midi, 0.6, 1.0, &|c| { c.mute = 5; c.plunger = 1.0; });
                y[(0.45 * SR) as usize..(0.95 * SR) as usize].to_vec()
            } else {
                steady(inst, midi, 0.6, m)
            }
        }).collect();
        (inst, midi, x)
    });
    let mut fails = Vec::new();
    for (inst, midi, x) in rows {
        let name = BRASS_NAMES[inst];
        let t = midi_hz(midi);
        let lo = |v: &Vec<f32>| band(v, 0.0, 1.6 * t);
        let mid = |v: &Vec<f32>| band(v, 1200.0, 2600.0);
        let hi = |v: &Vec<f32>| band(v, 3000.0, 12000.0);
        let names = ["open", "straight", "cup", "harmon-stem", "harmon", "plunger"];
        for m in 0..6 {
            eprintln!("{name} {midi:.0} {:12}: rms {:.4} centroid {:6.0} Hz  fund {:.3}  1.2–2.6k {:.3}  >3k {:.3}", names[m], rms(&x[m]), centroid(&x[m]), lo(&x[m]), mid(&x[m]), hi(&x[m]));
        }
        // Straight: thin — less fundamental, brighter, quieter.
        if !(lo(&x[1]) < lo(&x[0]) && centroid(&x[1]) > centroid(&x[0]) && rms(&x[1]) < rms(&x[0])) {
            fails.push(format!("{name}: straight mute not thin/bright/quiet"));
        }
        // Cup: darker and softer on top than the straight mute.
        if !(hi(&x[2]) < hi(&x[1]) && centroid(&x[2]) < centroid(&x[1])) {
            fails.push(format!("{name}: cup mute not darker than straight"));
        }
        // Harmon: the buzzy 1.2–2.6 kHz band dominates, and little fundamental.
        if !(mid(&x[4]) > mid(&x[0]) && lo(&x[4]) < lo(&x[0])) {
            fails.push(format!("{name}: harmon not nasal"));
        }
        // Plunger closed: darker and quieter than open.
        if !(centroid(&x[5]) < centroid(&x[0]) && rms(&x[5]) < rms(&x[0])) {
            fails.push(format!("{name}: closed plunger not dark/quiet"));
        }
    }
    assert!(fails.is_empty(), "{fails:?}");
}

/// The jazz renderer's scoops and falls: follow a large bend smoothly and keep sounding.
#[test]
fn brass_follows_big_bends() {
    for inst in [0usize, 3] {
        let notes = BRASS_INSTS[inst].notes;
        let midi = notes[notes.len() / 2].midi;
        let mut s = BrassCore::new(SR);
        s.trigger(midi, BrassControls { inst, dynamic: 0.6, vib_depth: 0.0, accuracy: 1.0, ..Default::default() }, false, 5);
        let n = (1.2 * SR) as usize;
        let mut out = Vec::with_capacity(n);
        for i in 0..n {
            if i % 256 == 0 {
                let t = i as f32 / SR;
                let c = if t < 0.12 { -150.0 * (1.0 - t / 0.12) } else if t < 0.7 { 0.0 } else { -200.0 * ((t - 0.7) / 0.4).min(1.0) };
                s.set_bend(2f32.powf(c / 1200.0));
            }
            out.push(s.render(0.0));
        }
        assert!(out.iter().all(|x| x.is_finite()));
        let t = midi_hz(midi);
        let (fm, _) = f0(&out[(0.4 * SR) as usize..(0.65 * SR) as usize], SR, t * 0.45, t * 2.2);
        let (fe, _) = f0(&out[(1.1 * SR) as usize..(1.2 * SR) as usize - 1], SR, t * 0.4, t * 2.0);
        let (cm, ce) = (1200.0 * (fm / t).log2(), 1200.0 * (fe / t).log2());
        let end_rms = rms(&out[(1.1 * SR) as usize..]);
        eprintln!("{}: held {cm:+.0} c, after bend {ce:+.0} c (want -200), rms {end_rms:.4}", BRASS_NAMES[inst]);
        assert!(cm.abs() < 25.0, "{} held note off: {cm}", BRASS_NAMES[inst]);
        assert!((ce + 200.0).abs() < 60.0 && end_rms > 1e-3, "{} bend didn't follow: {ce}", BRASS_NAMES[inst]);
    }
}

/// One voice stays under ~3 % of a core at 48 kHz (native release build; wasm adds overhead).
#[cfg(not(debug_assertions))]
#[test]
fn brass_realtime_cost() {
    let mut worst = 0.0f64;
    for inst in 0..BRASS_INSTS.len() {
        let midi = BRASS_INSTS[inst].notes[10].midi;
        let mut s = BrassCore::new(SR);
        s.trigger(midi, BrassControls { inst, dynamic: 0.7, vib_depth: 0.3, ..Default::default() }, false, 1);
        for _ in 0..4800 {
            s.render(0.0);
        }
        let n = (3.0 * SR) as usize;
        let t0 = std::time::Instant::now();
        let mut acc = 0.0f32;
        for _ in 0..n {
            acc += s.render(0.0);
        }
        let cost = t0.elapsed().as_secs_f64() / 3.0;
        assert!(acc.is_finite());
        eprintln!("{}: {:.2} % of a core", BRASS_NAMES[inst], cost * 100.0);
        worst = worst.max(cost);
    }
    assert!(worst < 0.03, "too slow: {:.2} %", worst * 100.0);
}

// ── listening renders ───────────────────────────────────────────────────────────────────────

#[derive(Clone, Copy)]
enum Fx {
    No,
    Fall(f32, f32),
    Doit(f32, f32),
    Shake(f32),
    Growl(f32),
    Flutter(f32),
    Scoop(f32),
    Rip(f32),
    Half(f32),
    /// Plunger pattern: closed fraction at the start → end of the note ("o" = 0, "+" = 1).
    Wah(f32, f32),
}

/// (beat, MIDI concert, dynamic, length in beats, articulation, effect, slurred into)
type Ev = (f32, f32, f32, f32, Artic, Fx, bool);

fn write_wav(path: &std::path::Path, l: &[f32], r: &[f32], sr: u32) {
    let n = l.len();
    let mut b = Vec::with_capacity(44 + n * 4);
    let data = (n * 4) as u32;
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
        for v in [l[i], r[i]] {
            b.extend_from_slice(&((v.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes());
        }
    }
    std::fs::write(path, b).unwrap();
}

/// A small room: four damped feedback delays, decorrelated left and right.
fn room(x: &[f32], wet: f32) -> (Vec<f32>, Vec<f32>) {
    let lens = [1557usize, 1867, 2131, 2423];
    let mut bufs: Vec<Vec<f32>> = lens.iter().map(|&n| vec![0.0; n]).collect();
    let mut pos = [0usize; 4];
    let mut lp = [0.0f32; 4];
    let (mut l, mut r) = (Vec::with_capacity(x.len()), Vec::with_capacity(x.len()));
    let pre = 960usize;
    for i in 0..x.len() {
        let inp = if i >= pre { x[i - pre] } else { 0.0 };
        let o: Vec<f32> = (0..4).map(|k| bufs[k][pos[k]]).collect();
        let s = 0.5 * (o[0] + o[1] + o[2] + o[3]);
        for k in 0..4 {
            let fb = (o[k] - s) * 0.80 + inp * 0.35;
            lp[k] += 0.45 * (fb - lp[k]);
            bufs[k][pos[k]] = lp[k];
            pos[k] = (pos[k] + 1) % lens[k];
        }
        l.push(x[i] * (1.0 - wet * 0.4) + wet * (o[0] + o[2]) * 0.5);
        r.push(x[i] * (1.0 - wet * 0.4) + wet * (o[1] + o[3]) * 0.5);
    }
    (l, r)
}

fn play(inst: usize, mute: usize, bpm: f32, evs: &[Ev], base: BrassControls) -> Vec<f32> {
    let beat = 60.0 / bpm;
    let end = evs.iter().map(|e| e.0 + e.3).fold(0.0f32, f32::max) * beat + 1.6;
    let total = (end * SR) as usize;
    let mut s = BrassCore::new(SR);
    let mut out = Vec::with_capacity(total);
    let mut k = 0usize;
    let mut off_at = usize::MAX;
    let mut cur_fx = Fx::No;
    let mut note_start = 0usize;
    let mut note_len = 1usize;
    for i in 0..total {
        while k < evs.len() && i == (evs[k].0 * beat * SR) as usize {
            let (_, m, d, len, artic, fx, slur) = evs[k];
            let mut c = BrassControls { inst, mute, dynamic: d, artic, ..base };
            c.growl = if let Fx::Growl(g) = fx { g } else { base.growl };
            c.flutter = if let Fx::Flutter(g) = fx { g } else { 0.0 };
            c.scoop = if let Fx::Scoop(g) = fx { g } else { 0.0 };
            c.rip = if let Fx::Rip(g) = fx { g } else { 0.0 };
            c.half_valve = if let Fx::Half(g) = fx { g } else { 0.0 };
            if let Fx::Wah(a, _) = fx {
                c.plunger = a;
            }
            s.trigger(m, c, slur, 0x51 + k as u32);
            s.set_shake(if let Fx::Shake(g) = fx { g } else { 0.0 }, 7.5);
            let gate = match artic {
                Artic::Staccato => 0.45,
                Artic::Tenuto | Artic::Legato => 1.0,
                _ => 0.9,
            };
            note_start = i;
            note_len = ((len * beat * gate) * SR) as usize;
            off_at = i + note_len;
            cur_fx = fx;
            match fx {
                Fx::Fall(semis, secs) => off_at = i + ((len * beat * gate - secs).max(0.05) * SR) as usize,
                Fx::Doit(semis, secs) => off_at = i + ((len * beat * gate - secs).max(0.05) * SR) as usize,
                _ => {}
            }
            let _ = semis_unused(fx);
            k += 1;
        }
        if let Fx::Wah(a, b) = cur_fx {
            if i % 64 == 0 {
                let u = ((i - note_start) as f32 / note_len.max(1) as f32).min(1.0);
                s.set_plunger(a + (b - a) * u);
            }
        }
        if i == off_at {
            match cur_fx {
                Fx::Fall(semis, secs) => s.fall(semis, secs),
                Fx::Doit(semis, secs) => s.doit(semis, secs),
                _ => {
                    // slurred into the next note? then don't release
                    let next_slur = k < evs.len() && evs[k].6 && ((evs[k].0 * beat * SR) as usize) <= i + (0.03 * SR) as usize + ((1.0 - 0.9) * beat * SR) as usize;
                    if !next_slur {
                        s.release();
                    }
                }
            }
            off_at = usize::MAX;
        }
        out.push(s.render(0.0));
    }
    out
}

fn semis_unused(_f: Fx) {}

fn save(name: &str, x: &[f32], wet: f32) {
    let dir = std::path::Path::new("D:/plajah-tmp/brass-demos-v1");
    std::fs::create_dir_all(dir).unwrap();
    let peak = x.iter().fold(0.0f32, |a, b| a.max(b.abs())).max(1e-6);
    let y: Vec<f32> = x.iter().map(|v| v * 0.7 / peak).collect();
    write_wav(&dir.join(format!("{name}-dry.wav")), &y, &y, SR as u32);
    let (l, r) = room(&y, wet);
    let pk = l.iter().chain(r.iter()).fold(0.0f32, |a, b| a.max(b.abs())).max(1e-6);
    let (l, r): (Vec<f32>, Vec<f32>) = (l.iter().map(|v| v * 0.89 / pk).collect(), r.iter().map(|v| v * 0.89 / pk).collect());
    write_wav(&dir.join(format!("{name}-room.wav")), &l, &r, SR as u32);
    eprintln!("wrote {name} ({:.1} s)", x.len() as f32 / SR);
}

use Artic::*;

/// `cargo test --release brass_demo_renders -- --ignored --nocapture` → D:/plajah-tmp/brass-demos-v1
#[test]
#[ignore]
fn brass_demo_renders() {
    let n = |b, m, d, l| -> Ev { (b, m, d, l, Normal, Fx::No, false) };
    let jazz = BrassControls { vib_depth: 0.22, vib_rate_hz: 5.6, vib_delay_s: 0.28, accuracy: 0.8, breath: 0.25, ..Default::default() };
    // Kansas City-style swing line in B♭ (trumpet, concert pitch), swung eighths at 168.
    let sw = |i: f32| -> f32 { (i / 2.0).floor() + if i % 2.0 == 1.0 { 0.66 } else { 0.0 } };
    let mut kc: Vec<Ev> = Vec::new();
    let line = [(70.0, 0.62), (72.0, 0.5), (74.0, 0.6), (77.0, 0.7), (79.0, 0.62), (77.0, 0.5), (74.0, 0.6), (72.0, 0.5), (70.0, 0.65), (67.0, 0.5), (69.0, 0.55), (70.0, 0.6)];
    for (i, (m, d)) in line.iter().enumerate() {
        let a = if i % 2 == 0 { Accent } else { Legato };
        kc.push((sw(i as f32), *m, *d, 0.62, a, Fx::No, i % 2 == 1));
    }
    kc[0].5 = Fx::Scoop(2.0);
    kc.push((6.0, 82.0, 0.85, 2.5, Accent, Fx::Shake(0.8), false));
    kc.push((9.0, 77.0, 0.7, 0.5, Staccato, Fx::No, false));
    kc.push((9.66, 79.0, 0.7, 0.5, Legato, Fx::No, true));
    kc.push((10.0, 81.0, 0.75, 0.5, Accent, Fx::No, false));
    kc.push((10.66, 82.0, 0.8, 2.0, Marcato, Fx::Fall(9.0, 0.45), false));
    save("trumpet-kc-swing", &play(0, 0, 168.0, &kc, jazz), 0.18);
    save("cornet-kc-swing", &play(1, 0, 168.0, &kc, jazz), 0.18);

    // Harmon ballad (stem out): soft, straight tone, vibrato only at the ends of long notes.
    let ballad: Vec<Ev> = vec![
        (0.0, 70.0, 0.35, 1.5, Tenuto, Fx::No, false), (1.5, 72.0, 0.35, 0.5, Legato, Fx::No, true), (2.0, 74.0, 0.4, 2.0, Tenuto, Fx::No, false),
        (4.0, 77.0, 0.42, 1.0, Legato, Fx::Scoop(1.0), false), (5.0, 75.0, 0.38, 1.0, Legato, Fx::No, true), (6.0, 74.0, 0.35, 3.0, Tenuto, Fx::No, false),
        (9.5, 69.0, 0.3, 0.5, Legato, Fx::No, false), (10.0, 70.0, 0.32, 4.0, Tenuto, Fx::No, true),
    ];
    let soft = BrassControls { vib_depth: 0.15, vib_rate_hz: 5.0, vib_delay_s: 0.9, accuracy: 0.9, breath: 0.35, tongue: 0.2, lip: 0.4, ..Default::default() };
    save("trumpet-harmon-ballad", &play(0, MUTE_HARMON, 72.0, &ballad, soft), 0.24);
    save("trumpet-harmon-stem-ballad", &play(0, MUTE_HARMON_STEM, 72.0, &ballad, soft), 0.24);
    save("trumpet-cup-ballad", &play(0, MUTE_CUP, 72.0, &ballad, soft), 0.24);
    save("trumpet-straight-ballad", &play(0, MUTE_STRAIGHT, 72.0, &ballad, soft), 0.24);
    save("flugelhorn-ballad", &play(2, 0, 72.0, &ballad, soft), 0.26);
    save("trumpet-open-ballad", &play(0, 0, 72.0, &ballad, soft), 0.24);

    // Plunger and growl, jungle style: "ya-ya-wah".
    let wah: Vec<Ev> = vec![
        (0.0, 70.0, 0.7, 1.0, Accent, Fx::Wah(1.0, 0.0), false), (1.0, 70.0, 0.7, 1.0, Accent, Fx::Wah(1.0, 0.0), false),
        (2.0, 73.0, 0.8, 2.0, Accent, Fx::Wah(1.0, 0.1), false), (4.0, 70.0, 0.75, 0.5, Normal, Fx::Wah(0.0, 1.0), false),
        (4.5, 68.0, 0.7, 0.5, Legato, Fx::Wah(1.0, 0.0), true), (5.0, 65.0, 0.8, 3.0, Accent, Fx::Growl(0.6), false),
    ];
    let mut wah_g = wah.clone();
    wah_g[5].5 = Fx::Growl(0.7);
    let growl = BrassControls { growl: 0.45, vib_depth: 0.3, vib_rate_hz: 6.0, vib_delay_s: 0.2, accuracy: 0.75, breath: 0.3, plunger: 0.0, ..Default::default() };
    save("trumpet-plunger-growl", &play(0, MUTE_PLUNGER, 120.0, &wah_g, growl), 0.2);
    let wah_tb: Vec<Ev> = wah_g.iter().map(|e| (e.0, e.1 - 12.0, e.2, e.3, e.4, e.5, e.6)).collect();
    save("trombone-plunger-growl", &play(3, MUTE_PLUNGER, 120.0, &wah_tb, growl), 0.2);

    // Articulation sampler (trumpet): staccato, accents, sfz, lip slurs up the open partials,
    // valve slurs, doit, fall, shake, flutter, half-valve smear, a rip, ghost notes.
    let mut art: Vec<Ev> = Vec::new();
    for (i, a) in [Staccato, Staccato, Staccato, Staccato, Accent, Accent, Marcato, Sforzando].iter().enumerate() {
        art.push((i as f32 * 0.5, 70.0, 0.6, 0.5, *a, Fx::No, false));
    }
    for (i, m) in [58.0f32, 65.0, 70.0, 74.0, 77.0, 82.0, 77.0, 74.0, 70.0].iter().enumerate() {
        art.push((5.0 + i as f32 * 0.5, *m, 0.6, 0.5, Legato, Fx::No, i > 0));
    }
    for (i, m) in [70.0f32, 71.0, 72.0, 73.0, 74.0, 75.0, 76.0, 77.0].iter().enumerate() {
        art.push((10.5 + i as f32 * 0.25, *m, 0.6, 0.25, Legato, Fx::No, i > 0));
    }
    art.push((13.0, 77.0, 0.7, 1.5, Accent, Fx::Doit(7.0, 0.35), false));
    art.push((15.0, 79.0, 0.75, 1.5, Accent, Fx::Fall(12.0, 0.6), false));
    art.push((17.0, 77.0, 0.75, 2.0, Accent, Fx::Shake(1.0), false));
    art.push((19.5, 74.0, 0.7, 1.5, Normal, Fx::Flutter(0.8), false));
    art.push((21.5, 72.0, 0.6, 1.5, Normal, Fx::Half(0.6), false));
    art.push((23.5, 82.0, 0.8, 1.5, Accent, Fx::Rip(14.0), false));
    for i in 0..4 {
        art.push((25.5 + i as f32 * 0.5, [72.0, 70.0, 69.0, 67.0][i], if i % 2 == 1 { 0.3 } else { 0.6 }, 0.5, if i % 2 == 1 { Ghost } else { Normal }, Fx::No, false));
    }
    save("trumpet-articulations", &play(0, 0, 112.0, &art, BrassControls { vib_depth: 0.15, accuracy: 0.9, ..Default::default() }), 0.16);

    // Trombone: tailgate glissandi, then a legato-tongued line.
    let tail: Vec<Ev> = vec![
        (0.0, 53.0, 0.7, 1.0, Accent, Fx::No, false), (1.0, 58.0, 0.75, 1.0, Legato, Fx::No, true), (2.0, 46.0, 0.8, 1.5, Accent, Fx::No, false),
        (3.5, 53.0, 0.75, 0.5, Legato, Fx::No, true), (4.0, 55.0, 0.7, 0.5, Normal, Fx::No, false), (4.5, 58.0, 0.75, 0.5, Legato, Fx::No, true),
        (5.0, 62.0, 0.8, 1.5, Accent, Fx::Fall(5.0, 0.4), false),
    ];
    save("trombone-tailgate-gliss", &play(3, 0, 132.0, &tail, BrassControls { gliss: true, vib_depth: 0.3, vib_rate_hz: 5.2, accuracy: 0.8, ..Default::default() }), 0.18);
    let tb_line: Vec<Ev> = kc.iter().map(|e| (e.0, e.1 - 12.0, e.2, e.3, e.4, e.5, e.6)).collect();
    save("trombone-kc-swing", &play(3, 0, 168.0, &tb_line, jazz), 0.18);
    save("trombone-cup-ballad", &play(3, MUTE_CUP, 72.0, &ballad.iter().map(|e| (e.0, e.1 - 12.0, e.2, e.3, e.4, e.5, e.6)).collect::<Vec<_>>(), soft), 0.24);

    // Bass trombone and tuba: a two-beat bass line; euphonium: a lyrical line.
    let bass: Vec<Ev> = (0..16).map(|i| {
        let m = [46.0, 41.0, 46.0, 41.0, 51.0, 46.0, 51.0, 46.0, 48.0, 43.0, 48.0, 43.0, 53.0, 48.0, 41.0, 46.0][i];
        (i as f32, m - 12.0, if i % 2 == 0 { 0.7 } else { 0.55 }, 0.9, if i % 2 == 0 { Accent } else { Normal }, Fx::No, false)
    }).collect();
    save("tuba-two-beat", &play(6, 0, 120.0, &bass, BrassControls { vib_depth: 0.0, accuracy: 0.85, ..Default::default() }), 0.16);
    let bbass: Vec<Ev> = bass.iter().map(|e| (e.0, e.1 + 12.0, e.2, e.3, e.4, e.5, e.6)).collect();
    save("bass-trombone-two-beat", &play(4, 0, 120.0, &bbass, BrassControls { vib_depth: 0.0, accuracy: 0.85, ..Default::default() }), 0.16);
    let lyr: Vec<Ev> = ballad.iter().map(|e| (e.0, e.1 - 12.0, e.2 + 0.15, e.3, e.4, e.5, e.6)).collect();
    save("euphonium-lyrical", &play(7, 0, 76.0, &lyr, BrassControls { vib_depth: 0.3, vib_rate_hz: 5.3, vib_delay_s: 0.3, ..Default::default() }), 0.24);

    // French horn: a lyrical call, then stopped notes and a brassy (cuivré) ff.
    let mut hr: Vec<Ev> = ballad.iter().map(|e| (e.0, e.1 - 12.0, e.2 + 0.15, e.3, e.4, e.5, e.6)).collect();
    hr.push((15.0, 65.0, 0.95, 2.0, Marcato, Fx::No, false));
    save("horn-lyrical", &play(5, 0, 76.0, &hr, BrassControls { vib_depth: 0.05, ..Default::default() }), 0.3);
    let st: Vec<Ev> = vec![n(0.0, 65.0, 0.8, 1.0), n(1.0, 67.0, 0.85, 1.0), n(2.0, 69.0, 0.9, 2.0)];
    save("horn-stopped", &play(5, MUTE_PLUNGER, 90.0, &st, BrassControls { vib_depth: 0.0, plunger: 1.0, ..Default::default() }), 0.3);
}

#[test]
#[ignore]
fn brass_holds_dbg() {
    let inst: usize = std::env::var("BR_INST").ok().and_then(|v| v.parse().ok()).unwrap_or(5);
    let midi: f32 = std::env::var("BR_MIDI").ok().and_then(|v| v.parse().ok()).unwrap_or(49.0);
    for &lip in &[0.68f64, 0.71, 0.74] {
        for &pm in &[600.0f64, 1000.0, 1600.0, 2500.0] {
            let target = midi_hz(midi);
            let mut s = BrassCore::new(SR);
            s.habit_override = Some((1.0, lip, pm / 1.1, 5.0));
            let c = BrassControls { inst, dynamic: 0.0, vib_depth: 0.0, accuracy: 1.0, breath: 0.1, ..Default::default() };
            let x = render_with(&mut s, midi, c, 0.62, 0.62, 11);
            let seg = &x[(0.36 * SR) as usize..(0.6 * SR) as usize];
            let (f, cl) = f0(seg, SR, target * 0.45, target * 2.2);
            eprintln!("lip {lip} pm {pm}: rms {:.2e} f {f:.1} ({:+.0}c) cl {cl:.2}", rms(seg), 1200.0 * (f / target).log2());
        }
    }
}

#[test]
#[ignore]
fn brass_dyn_dbg() {
    let inst: usize = std::env::var("BR_INST").ok().and_then(|v| v.parse().ok()).unwrap_or(0);
    let midi: f32 = std::env::var("BR_MIDI").ok().and_then(|v| v.parse().ok()).unwrap_or(60.0);
    for k in 0..=10 {
        let d = k as f32 / 10.0;
        let x = steady(inst, midi, d, 0);
        let t = midi_hz(midi);
        let (f, cl) = f0(&x, SR, t * 0.45, t * 2.2);
        let mut s = BrassCore::new(SR);
        s.trigger(midi, BrassControls { inst, dynamic: d, vib_depth: 0.0, accuracy: 1.0, ..Default::default() }, false, 77);
        let (mut pc, mut uc, mut closed, mut pmv) = (Vec::new(), Vec::new(), 0usize, 0.0);
        for i in 0..(0.95 * SR) as usize {
            s.render(0.0);
            if i > (0.45 * SR) as usize { pc.push(s.dbg.3 as f32); uc.push(s.dbg.2 as f32); if s.dbg.1 <= 0.0 { closed += 1; } pmv = s.dbg.0; }
        }
        let m = pc.iter().sum::<f32>() / pc.len() as f32; let pac: Vec<f32> = pc.iter().map(|v| v - m).collect();
        let mu = uc.iter().sum::<f32>() / uc.len() as f32; let uac: Vec<f32> = uc.iter().map(|v| v - mu).collect();
        eprintln!("d {d:.1}: {:6.1} dB  centroid {:5.0}  {:+6.1}c cl {cl:.2} | pm {pmv:6.0} p_ac {:6.0} cup-centroid {:5.0} u-centroid {:5.0} closed {:.2}", 20.0 * rms(&x).max(1e-9).log10(), centroid(&x), 1200.0 * (f / t).log2(), rms(&pac), centroid(&pac), centroid(&uac), closed as f32 / pc.len() as f32);
    }
}

#[test]
#[ignore]
fn brass_ear_dbg() {
    let inst: usize = std::env::var("BR_INST").ok().and_then(|v| v.parse().ok()).unwrap_or(5);
    let midi: f32 = std::env::var("BR_MIDI").ok().and_then(|v| v.parse().ok()).unwrap_or(52.0);
    let mut s = BrassCore::new(SR);
    s.trigger(midi, BrassControls { inst, dynamic: 0.5, vib_depth: 0.0, accuracy: 1.0, ..Default::default() }, false, 77);
    let mut x = Vec::new();
    for i in 0..(1.1 * SR) as usize {
        x.push(s.render(0.0));
        if i % 4800 == 0 {
            let (e, pe, ex) = s.ear_state();
            let t = midi_hz(midi);
            let seg = if x.len() > 4000 { let (f, _) = f0(&x[x.len() - 4000..], SR, t * 0.45, t * 2.2); 1200.0 * (f / t).log2() } else { 0.0 };
            eprintln!("t {:.1}: ear {:+.1}c  period_est {:+.1}c vs expect   out {:+.1}c", i as f32 / SR, 1200.0 * e.log2(), 1200.0 * (ex / pe.max(1e-9)).log2(), seg);
        }
    }
}

#[test]
#[ignore]
fn brass_slur_dbg() {
    let inst: usize = std::env::var("BR_INST").ok().and_then(|v| v.parse().ok()).unwrap_or(0);
    let soft = BrassControls { inst, dynamic: 0.35, vib_depth: 0.15, vib_rate_hz: 5.0, vib_delay_s: 0.9, accuracy: 0.9, breath: 0.35, tongue: 0.2, lip: 0.4, artic: Artic::Tenuto, ..Default::default() };
    let mut s = BrassCore::new(SR);
    s.trigger(70.0, soft, false, 0x51);
    let mut prev = 0.0f32;
    let mut base = 0.0f32;
    for i in 0..(1.2 * SR) as usize {
        if i == (0.6 * SR) as usize {
            s.trigger(72.0, BrassControls { artic: Artic::Legato, ..soft }, true, 0x52);
        }
        let y = s.render(0.0);
        if i > 12000 && i < 28000 { base = base.max(y.abs()); }
        if i > 28000 && y.abs() > 3.0 * base.max(1e-6) && (y - prev).abs() > base {
            eprintln!("spike at {:.4}s y {y:.3} (base {base:.3}) dbg pm {:.0} x {:.2e} u {:.2e} p {:.0}", i as f32 / SR, s.dbg.0, s.dbg.1, s.dbg.2, s.dbg.3);
        }
        prev = y;
    }
}

#[test]
#[ignore]
fn brass_variant_render() {
    let tag = std::env::var("BR_TAG").unwrap_or_else(|_| "x".into());
    let breath: f32 = std::env::var("BR_BREATH").ok().and_then(|v| v.parse().ok()).unwrap_or(0.25);
    let sw = |i: f32| -> f32 { (i / 2.0).floor() + if i % 2.0 == 1.0 { 0.66 } else { 0.0 } };
    let mut kc: Vec<Ev> = Vec::new();
    let line = [(70.0, 0.62), (72.0, 0.5), (74.0, 0.6), (77.0, 0.7), (79.0, 0.62), (77.0, 0.5), (74.0, 0.6), (72.0, 0.5), (70.0, 0.65), (67.0, 0.5), (69.0, 0.55), (70.0, 0.6)];
    for (i, (m, d)) in line.iter().enumerate() {
        let a = if i % 2 == 0 { Artic::Accent } else { Artic::Legato };
        kc.push((sw(i as f32), *m, *d, 0.62, a, Fx::No, i % 2 == 1));
    }
    kc.push((6.0, 82.0, 0.85, 2.5, Artic::Accent, Fx::No, false));
    let jazz = BrassControls { vib_depth: 0.22, vib_rate_hz: 5.6, vib_delay_s: 0.28, accuracy: 0.8, breath, ..Default::default() };
    let x = play(0, 0, 168.0, &kc, jazz);
    let peak = x.iter().fold(0.0f32, |a, b| a.max(b.abs())).max(1e-6);
    let y: Vec<f32> = x.iter().map(|v| v * 0.7 / peak).collect();
    let dir = std::path::Path::new("D:/plajah-tmp/brass-demos-v1/variants");
    std::fs::create_dir_all(dir).unwrap();
    write_wav(&dir.join(format!("trumpet-{tag}.wav")), &y, &y, SR as u32);
}

#[test]
#[ignore]
fn brass_held_render() {
    let tag = std::env::var("BR_TAG").unwrap_or_else(|_| "x".into());
    let breath: f32 = std::env::var("BR_BREATH").ok().and_then(|v| v.parse().ok()).unwrap_or(0.25);
    let d: f32 = std::env::var("BR_DYN").ok().and_then(|v| v.parse().ok()).unwrap_or(0.6);
    let inst: usize = std::env::var("BR_INST").ok().and_then(|v| v.parse().ok()).unwrap_or(0);
    let midi: f32 = std::env::var("BR_MIDI").ok().and_then(|v| v.parse().ok()).unwrap_or(70.0);
    let sr: f32 = std::env::var("BR_SR").ok().and_then(|v| v.parse().ok()).unwrap_or(SR);
    let mut s = BrassCore::new(sr);
    s.ear_off = std::env::var("BR_EAROFF").is_ok();
    let c = BrassControls { inst, dynamic: d, vib_depth: 0.0, accuracy: 1.0, breath, ..Default::default() };
    s.trigger(midi, c, false, 7);
    let x: Vec<f32> = (0..(2.5 * sr) as usize).map(|_| s.render(0.0)).collect();
    let dir = std::path::Path::new("D:/plajah-tmp/brass-demos-v1/variants");
    std::fs::create_dir_all(dir).unwrap();
    let pk = x.iter().fold(0.0f32, |a, b| a.max(b.abs())).max(1e-9);
    let y: Vec<f32> = x.iter().map(|v| v * 0.7 / pk).collect();
    write_wav(&dir.join(format!("held-{tag}.wav")), &y, &y, sr as u32);
}

/// LYRA's older trumpet/brass loudness vs the physical brass, per instrument (for BRASS_LEVEL).
#[test]
#[ignore]
fn brass_lyra_level_match() {
    use crate::lyra::{LyraVoice, MODEL_BRASS, MODEL_TRUMPET};
    use crate::osc::Rng;
    use crate::params::*;
    let sr = 48000.0;
    // (model, variant, brass.rs instrument)
    let rows: [(u32, u32, usize); 8] = [(MODEL_TRUMPET, 0, 0), (MODEL_TRUMPET, 4, 1), (MODEL_BRASS, 0, 2), (MODEL_BRASS, 2, 3), (MODEL_BRASS, 3, 4), (MODEL_BRASS, 1, 5), (MODEL_BRASS, 4, 6), (MODEL_BRASS, 5, 7)];
    let mut gains = Vec::new();
    for (model, variant, inst) in rows {
        let notes = BRASS_INSTS[inst].notes;
        let mut ratio = Vec::new();
        let mut mids = Vec::new();
        for frac in [0.2f32, 0.4, 0.6, 0.8] {
            let midi = notes[((notes.len() - 1) as f32 * frac) as usize].midi;
            let mut rms = [0.0f32; 2];
            for (k, classic) in [false, true].iter().enumerate() {
                let mut p = Params::new();
                p.set(LYRA_BASE + LY_ENABLE, 1.0);
                p.set(LYRA_BASE + LY_MODEL, model as f32);
                p.set(LYRA_BASE + LY_VARIANT, variant as f32);
                p.set(LYRA_BASE + LY_PHYS, 1.0);
                let mut vo = LyraVoice::new(sr);
                vo.brass_classic = *classic;
                let mut rng = Rng(99);
                vo.trigger(440.0 * 2f32.powf((midi - 69.0) / 12.0), 0.7, &p, &mut rng);
                let mut e = 0.0f64;
                for i in 0..(1.0 * sr) as usize {
                    let y = vo.render_sample(1.0, 0.0, &mut rng).0;
                    assert!(y.is_finite());
                    if i > (0.3 * sr) as usize {
                        e += (y * y) as f64;
                    }
                }
                rms[k] = (e / (0.7 * sr as f64)).sqrt() as f32;
            }
            ratio.push(rms[1] / rms[0].max(1e-9));
            mids.push(midi);
        }
        // log-gain = a + b·(midi − centre), least squares
        let centre = 0.5 * (notes[0].midi + notes[notes.len() - 1].midi);
        let xs: Vec<f32> = mids.iter().map(|m| m - centre).collect();
        let ys: Vec<f32> = ratio.iter().map(|r| r.ln()).collect();
        let (mx, my) = (xs.iter().sum::<f32>() / 4.0, ys.iter().sum::<f32>() / 4.0);
        let b = xs.iter().zip(&ys).map(|(x, y)| (x - mx) * (y - my)).sum::<f32>() / xs.iter().map(|x| (x - mx) * (x - mx)).sum::<f32>();
        let a = my - b * mx;
        let g = a.exp();
        eprintln!("{}: classic/new per note {:?} → gain {:.3} at centre {centre}, tilt {:.2} dB/semitone", BRASS_NAMES[inst], ratio, g, 20.0 * b / std::f32::consts::LN_10);
        gains.push((g, b, centre));
    }
    eprintln!("BRASS_LEVEL (gain at centre, ln-gain per semitone, centre) = {:?}", gains.iter().map(|g| ((g.0 * 1000.0).round() / 1000.0, (g.1 * 1000.0).round() / 1000.0, g.2)).collect::<Vec<_>>());
}

// ── The Blue Lantern (8.9) brass chairs, as the jazz renderer plays them ──────────────────────
// (name, floor, ceiling, LYRA params as offsets from the LYRA base: `npx tsx scripts/opus/dumpJazzParams.ts <rig>`)
#[cfg(test)]
pub(crate) const JAZZ_BRASS_CHAIRS: [(&str, f32, f32, &[(u32, f32)]); 6] = [
    ("jzCornet", 54.0, 84.0, &[(1, 4.0), (2, 4.0), (3, 0.56), (4, 0.5), (5, 0.78), (6, 0.5), (7, 0.4), (8, 0.38), (9, 0.85), (11, 0.5), (12, 0.2), (13, 0.26), (14, 0.0), (20, 0.12), (36, 0.72), (37, 0.22), (38, 0.25), (39, 1.0)]),
    ("jzTrumpet", 54.0, 86.0, &[(1, 4.0), (2, 0.0), (3, 0.66), (4, 0.5), (5, 0.74), (6, 0.5), (7, 0.4), (8, 0.38), (9, 0.85), (11, 0.5), (12, 0.3), (13, 0.3), (14, 0.0), (20, 0.08), (36, 0.72), (37, 0.22), (38, 0.25), (39, 1.0)]),
    ("jzHarmon", 54.0, 84.0, &[(1, 4.0), (2, 2.0), (3, 0.54), (4, 0.5), (5, 0.6), (6, 0.5), (7, 0.4), (8, 0.38), (9, 0.85), (11, 0.5), (12, 0.3), (13, 0.36), (14, 0.0), (20, 0.22), (36, 0.72), (37, 0.58), (38, 0.25), (39, 1.0)]),
    ("jzTrumpets", 56.0, 86.0, &[(1, 4.0), (2, 1.0), (3, 0.6), (4, 0.5), (5, 0.6), (6, 0.5), (7, 0.4), (8, 0.58), (9, 0.45), (11, 0.5), (12, 0.3), (13, 0.3), (14, 0.0), (20, 0.08), (36, 0.72), (37, 0.22), (38, 0.25), (39, 1.0)]),
    ("jzTrombone", 40.0, 72.0, &[(1, 9.0), (2, 2.0), (3, 0.6), (4, 0.5), (5, 0.6), (6, 0.5), (7, 0.4), (8, 0.48), (9, 0.85), (11, 0.5), (12, 0.3), (13, 0.3), (14, 0.0), (20, 0.18), (36, 0.72), (37, 0.22), (38, 0.25), (39, 1.0)]),
    ("jzTuba", 28.0, 55.0, &[(1, 9.0), (2, 4.0), (3, 0.64), (4, 0.5), (5, 0.6), (6, 0.5), (7, 0.4), (8, 0.7), (9, 0.85), (11, 0.5), (12, 0.3), (13, 0.3), (14, 0.52), (20, 0.1), (36, 0.72), (37, 0.22), (38, 0.25), (39, 1.0)]),
];

/// One note of a jazz brass chair as the 8.9 renderer plays it (a player at the horn, vibrato
/// left to the renderer), at engine dynamic `d`. `BRNOPLAYER=1`: as every other host plays it.
#[cfg(test)]
pub(crate) fn jazz_brass_note(chair: usize, midi: f32, d: f32, secs: f32, seed: u32) -> Vec<f32> {
    use crate::lyra::LyraVoice;
    use crate::osc::Rng;
    use crate::params::*;
    let sr = 48000.0f32;
    let (_, _, _, ps) = JAZZ_BRASS_CHAIRS[chair];
    let mut p = Params::new();
    p.set(LYRA_BASE + LY_ENABLE, 1.0);
    for &(k, v) in ps {
        p.set(LYRA_BASE + k, v);
    }
    p.set(LYRA_BASE + LY_VIB_DEPTH, 0.0);
    p.set(LYRA_BASE + LY_BREATH_EXPR, if std::env::var("BRNOPLAYER").is_ok() { 0.0 } else { 1.0 });
    let vs = p.get(LYRA_BASE + LY_VEL_SENS);
    let vel = (0.7 + (d - 0.7) / vs).clamp(0.0, 1.0);
    let mut v = LyraVoice::new(sr);
    let mut rng = Rng(seed);
    v.trigger(440.0 * 2f32.powf((midi - 69.0) / 12.0), vel, &p, &mut rng);
    (0..(secs * sr) as usize).map(|_| v.render_sample(1.0, 0.0, &mut rng).0).collect()
}

/// Probe: pitch, clarity and level through jazz brass notes in 25 ms steps. `BRN="chair,midi,d;…"`.
#[test]
#[ignore]
fn brass_jazz_trace() {
    let sr = 48000.0f32;
    let spec = std::env::var("BRN").unwrap_or_else(|_| "0,67,0.62".into());
    for one in spec.split(';') {
        let v: Vec<f32> = one.split(',').filter_map(|s| s.trim().parse().ok()).collect();
        let (ch, midi, d) = (v[0] as usize, v[1], v[2]);
        let f = midi_hz(midi);
        crate::brass::LIP_TEST.with(|c| c.set(std::env::var("BR_LIPC").ok().and_then(|v| v.parse::<f64>().ok())));
        crate::brass::ALT_TEST.with(|c| c.set(std::env::var("BR_ALT").ok().and_then(|v| v.parse::<f64>().ok())));
        if std::env::var("BR_ALT").is_ok() {
            crate::brass::EARLY_TEST.with(|c| c.set(Some((0.0, 0.0))));
        }
        let x = jazz_brass_note(ch, midi, d, 0.7, 3);
        let mut line = format!("{} {midi:.0}@{d:.2}:", JAZZ_BRASS_CHAIRS[ch].0);
        let w = ((8.0 / f).max(0.03) * sr) as usize;
        let mut t = 0.0f32;
        while ((t * sr) as usize) + w < x.len() {
            let seg = &x[(t * sr) as usize..(t * sr) as usize + w];
            let pk = seg.iter().fold(0.0f32, |a, b| a.max(b.abs()));
            let (pf, clar) = f0(seg, sr, f * 0.45, f * 2.2);
            let c = if pf > 0.0 { 1200.0 * (pf / f).log2() } else { 9999.0 };
            line.push_str(&format!(" {:.0}:{c:+.0}/{clar:.2}/{:.0}", t * 1000.0, 20.0 * pk.max(1e-6).log10()));
            t += if t < 0.3 { 0.025 } else { 0.1 };
        }
        eprintln!("{line}");
    }
}

/// Early (100–220 ms) and late (0.6–1.0 s) pitch of a jazz brass note and the late clarity.
#[cfg(test)]
pub(crate) fn jazz_brass_pitch(chair: usize, midi: f32, d: f32, seed: u32) -> (f32, f32, f32) {
    let sr = 48000.0f32;
    let f = midi_hz(midi);
    let x = jazz_brass_note(chair, midi, d, 1.05, seed);
    let cents = |a: f32, b: f32| -> (f32, f32) {
        let seg = &x[(a * sr) as usize..(b * sr) as usize];
        let (pf, clar) = f0(seg, sr, f * 0.45, f * 2.2);
        (if pf > 0.0 { 1200.0 * (pf / f).log2() } else { 9999.0 }, clar)
    };
    let e = cents(0.10, (0.22f32).max(0.10 + 8.0 / f));
    let l = cents(0.6, 1.0);
    (e.0, l.0, l.1)
}

/// The acceptance check for the jazz brass: every note of every chair at piano, mezzo-forte and
/// forte is in its slot by 100 ms (within 15 cents), settles within 5, and is a clear note.
/// `cargo test --release brass_jazz_player_check -- --ignored --nocapture` (BRNOPLAYER=1: as it was)
#[test]
#[ignore]
fn brass_jazz_player_check() {
    let rows = par(JAZZ_BRASS_CHAIRS.len(), |ci| {
        let (name, lo, hi, _) = JAZZ_BRASS_CHAIRS[ci];
        let mut line = format!("{name}:");
        let (mut bad, mut n, mut se, mut sl) = (0, 0, 0.0f32, 0.0f32);
        let mut m = lo;
        while m <= hi {
            for d in [0.36f32, 0.62, 0.87] {
                let (e, l, clar) = jazz_brass_pitch(ci, m, d, 3);
                n += 1;
                if e.abs() > 15.0 || l.abs() > 5.0 || clar < 0.9 {
                    bad += 1;
                    line.push_str(&format!(" {m:.0}@{d:.2}:{e:+.0}/{l:+.0}/{clar:.2}"));
                } else {
                    se += e.abs();
                    sl += l.abs();
                }
            }
            m += 1.0;
        }
        (line, bad, n, se, sl)
    });
    let (mut bad, mut n, mut se, mut sl) = (0, 0, 0.0f32, 0.0f32);
    for r in rows {
        eprintln!("{}", r.0);
        bad += r.1;
        n += r.2;
        se += r.3;
        sl += r.4;
    }
    eprintln!("{bad} of {n} off (early/late/clarity); the rest: mean |early| {:.1} c, mean |late| {:.1} c", se / (n - bad).max(1) as f32, sl / (n - bad).max(1) as f32);
}

/// Learns `brass_mute_lip.rs`: for each jazz brass chair, the bore-and-lip trim that puts every
/// note in its slot at piano, mezzo-forte and forte (ear off), then where the note sits off that
/// pitch while it builds, the lip that meets it there and how long it is held.
/// `cargo test --release brass_learn_player_lip -- --ignored --nocapture`
#[test]
#[ignore]
fn brass_learn_player_lip() {
    use std::fmt::Write as _;
    let sr = 48000.0f32;
    let ds = crate::brass_mute_lip::TRIM_D;
    const W0: f32 = 0.05; // first window of the start trace
    const HOP: f32 = 0.025;
    const NW: usize = 11; // windows to 325 ms
    let tables = par(JAZZ_BRASS_CHAIRS.len(), move |ch| {
        let (name, lo, hi, _) = JAZZ_BRASS_CHAIRS[ch];
        crate::brass::EAR_OFF_TEST.with(|c| c.set(true));
        // settled pitch (0.30-0.60 s) under a trim, None if it is not a clear note
        let heard = |midi: f32, d: f32, trim: f64| -> Option<f32> {
            crate::brass::LIP_TEST.with(|c| c.set(Some(trim)));
            crate::brass::EARLY_TEST.with(|c| c.set(Some((0.0, 0.0))));
            let f = midi_hz(midi);
            let x = jazz_brass_note(ch, midi, d, 0.62, 3);
            let seg = &x[(0.30 * sr) as usize..(0.60 * sr) as usize];
            let (pf, clar) = f0(seg, sr, f * 0.45, f * 2.2);
            if pf <= 0.0 || clar < 0.93 {
                return None;
            }
            Some(1200.0 * (pf / f).log2())
        };
        // pitch error in 25 ms steps through the start of the note (None: no clear note there)
        let trace = |midi: f32, d: f32, trim: f64, c: f64, h: f64| -> Vec<Option<f32>> {
            crate::brass::LIP_TEST.with(|t| t.set(Some(trim)));
            crate::brass::EARLY_TEST.with(|t| t.set(Some((c, h))));
            let f = midi_hz(midi);
            let w = (0.03f32).max(3.0 / f);
            let x = jazz_brass_note(ch, midi, d, W0 + HOP * NW as f32 + w + 0.02, 3);
            (0..NW)
                .map(|i| {
                    let a = ((W0 + HOP * i as f32) * sr) as usize;
                    let seg = &x[a..a + (w * sr) as usize];
                    let (pf, clar) = f0(seg, sr, f * 0.45, f * 2.2);
                    let e = if pf > 0.0 { 1200.0 * (pf / f).log2() } else { 9999.0 };
                    if clar < 0.8 || e.abs() > 160.0 { None } else { Some(e) }
                })
                .collect()
        };
        let cost = |t: &[Option<f32>], fin: f32| -> f32 { t.iter().map(|e| e.map_or(40.0, |e| (e - fin).abs().min(80.0))).sum::<f32>() / NW as f32 };
        let n = (hi - lo) as usize + 1;
        let mut rows = vec![[0.0f32; 9]; n];
        let mut log = String::new();
        for i in 0..n {
            let midi = lo + i as f32;
            let mut late = [None::<(f32, f64)>; 3];
            for di in [1usize, 0, 2] {
                let d = ds[di] as f32;
                let mf = late[1].map(|b| b.1);
                let mut starts: Vec<f64> = Vec::new();
                if let (Some(c), true) = (mf, di != 1) {
                    starts.push(c);
                }
                starts.extend([0.0f64, 150.0, -150.0, 300.0, -300.0]);
                let mut best: Option<(f32, f64)> = None;
                'starts: for s0 in starts {
                    let mut c = s0;
                    for _ in 0..6 {
                        match heard(midi, d, c) {
                            Some(e) => {
                                if best.map_or(true, |b| e.abs() < b.0.abs()) {
                                    best = Some((e, c));
                                }
                                if e.abs() < 2.0 {
                                    break 'starts;
                                }
                                c = (c - e as f64).clamp(-450.0, 450.0);
                            }
                            None => break,
                        }
                    }
                    if best.map_or(false, |b| b.0.abs() < 6.0) {
                        break;
                    }
                }
                late[di] = best.filter(|b| b.0.abs() < 12.0);
            }
            for di in 0..3 {
                let d = ds[di] as f32;
                let found = late[di].is_some();
                let c = late[di].or(late[1]).map_or(0.0, |b| b.1);
                rows[i][di] = c as f32;
                // the start of the note against where it settles
                let t0 = trace(midi, d, c, 0.0, 0.0);
                let tail: Vec<f32> = t0[NW - 3..].iter().flatten().copied().collect();
                let mut note = String::from("start as it is");
                if tail.len() == 3 {
                    let fin = tail.iter().sum::<f32>() / 3.0;
                    if let Some(last_off) = (0..NW - 3).rev().find(|&k| t0[k].map_or(false, |e| (e - fin).abs() > 8.0)) {
                        let mut off: Vec<f32> = t0[..=last_off].iter().flatten().map(|e| e - fin).collect();
                        if !off.is_empty() {
                            off.sort_by(|a, b| a.partial_cmp(b).unwrap());
                            let e0 = off[off.len() / 2];
                            let c0 = cost(&t0, fin);
                            let h0 = (W0 + HOP * (last_off as f32 + 1.0)) as f64;
                            let mut best = (c0, 0.0f64, 0.0f64);
                            for h in [h0 - 0.1, h0 - 0.075, h0 - 0.05, h0 - 0.025, h0] {
                                if h < 0.03 {
                                    continue;
                                }
                                for k in [1.0f64, 0.7] {
                                    let x = (-(e0 as f64) * k).clamp(-140.0, 140.0);
                                    let v = cost(&trace(midi, d, c, x, h), fin);
                                    if v < best.0 {
                                        best = (v, x, h);
                                    }
                                }
                            }
                            if best.0 < c0 - 1.5 {
                                rows[i][3 + di] = best.1 as f32;
                                rows[i][6 + di] = best.2 as f32;
                                note = format!("start {:+.0} c held {:.0} ms: {c0:.1} -> {:.1}", best.1, best.2 * 1000.0, best.0);
                            } else {
                                note = format!("start left ({c0:.1})");
                            }
                        }
                    }
                }
                writeln!(log, "{name} {midi:.0}@{d:.2}: trim {c:+.0}{}; {note}", if found { "" } else { " (not found)" }).unwrap();
            }
        }
        crate::brass::LIP_TEST.with(|c| c.set(None));
        crate::brass::EARLY_TEST.with(|c| c.set(None));
        crate::brass::EAR_OFF_TEST.with(|c| c.set(false));
        (rows, log)
    });
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src/brass_mute_lip.rs");
    let old = std::fs::read_to_string(&path).unwrap();
    let mut out = String::from(&old[..old.find("static K0").unwrap()]);
    for (k, (rows, log)) in tables.iter().enumerate() {
        eprint!("{log}");
        write!(out, "static K{k}: [[f32; 9]; {}] = [", rows.len()).unwrap();
        for r in rows {
            write!(out, "[{:.1}, {:.1}, {:.1}, {:.1}, {:.1}, {:.1}, {:.3}, {:.3}, {:.3}], ", r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7], r[8]).unwrap();
        }
        writeln!(out, "];").unwrap();
    }
    out.push_str(&old[old.find("\n/// (settled trim").unwrap()..]);
    std::fs::write(path, out).unwrap();
}

/// Survey: for every note of every jazz brass chair, how the note starts on its own fingering and
/// on its neighbours' (one and two semitones either side, the tube scaled to the note), at piano,
/// mezzo-forte and forte with no trim and the ear off. Prints the match arms for `player_alt`
/// where a neighbour's fingering clearly speaks better.
/// `cargo test --release brass_player_alt_survey -- --ignored --nocapture`
#[test]
#[ignore]
fn brass_player_alt_survey() {
    use std::fmt::Write as _;
    let sr = 48000.0f32;
    const W0: f32 = 0.05;
    const HOP: f32 = 0.025;
    const NW: usize = 12;
    let alts = [0.0f64, -1.0, 1.0, -2.0, 2.0];
    let out = par(JAZZ_BRASS_CHAIRS.len(), move |ch| {
        let (name, lo, hi, ps) = JAZZ_BRASS_CHAIRS[ch];
        crate::brass::EAR_OFF_TEST.with(|c| c.set(true));
        crate::brass::LIP_TEST.with(|c| c.set(Some(0.0)));
        crate::brass::EARLY_TEST.with(|c| c.set(Some((0.0, 0.0))));
        let variant = ps.iter().find(|p| p.0 == 2).map_or(0.0, |p| p.1) as u32;
        let model = ps.iter().find(|p| p.0 == 1).map_or(4.0, |p| p.1) as u32;
        let mut log = String::new();
        let mut arms = String::new();
        let mut midi = lo;
        while midi <= hi {
            let f = midi_hz(midi);
            let w = (0.03f32).max(3.0 / f);
            let mut cost = [0.0f32; 5];
            let mut lvl = [[0.0f32; 3]; 5];
            let mut raw = [[0.0f32; 3]; 5];
            for (ai, &a) in alts.iter().enumerate() {
                if midi + (a as f32) < lo - 2.0 || midi + (a as f32) > hi + 2.0 {
                    cost[ai] = 1e9;
                    continue;
                }
                crate::brass::ALT_TEST.with(|c| c.set(Some(a)));
                for (di, d) in [0.36f32, 0.62, 0.87].into_iter().enumerate() {
                    let x = jazz_brass_note(ch, midi, d, W0 + HOP * NW as f32 + w + 0.02, 3);
                    let tr: Vec<Option<f32>> = (0..NW)
                        .map(|i| {
                            let s = ((W0 + HOP * i as f32) * sr) as usize;
                            let seg = &x[s..s + (w * sr) as usize];
                            let (pf, clar) = f0(seg, sr, f * 0.45, f * 2.2);
                            let e = if pf > 0.0 { 1200.0 * (pf / f).log2() } else { 9999.0 };
                            if clar < 0.9 || e.abs() > 250.0 { None } else { Some(e) }
                        })
                        .collect();
                    let tail: Vec<f32> = tr[NW - 3..].iter().flatten().copied().collect();
                    let s = ((W0 + HOP * (NW - 3) as f32) * sr) as usize;
                    let pk = x[s..].iter().fold(0.0f32, |m, v| m.max(v.abs()));
                    lvl[ai][di] = 20.0 * pk.max(1e-6).log10();
                    if tail.len() < 3 {
                        raw[ai][di] = 60.0;
                        continue;
                    }
                    let fin = tail.iter().sum::<f32>() / 3.0;
                    let c = tr.iter().map(|e| e.map_or(40.0, |e| (e - fin).abs().min(80.0))).sum::<f32>() / NW as f32;
                    raw[ai][di] = c + if fin.abs() > 120.0 { 60.0 } else { 0.0 };
                }
            }
            crate::brass::ALT_TEST.with(|c| c.set(None));
            for di in 0..3 {
                let best = (0..5).filter(|&ai| cost[ai] < 1e8).map(|ai| lvl[ai][di]).fold(-200.0f32, f32::max);
                for ai in 0..5 {
                    if cost[ai] < 1e8 {
                        cost[ai] += raw[ai][di] + ((best - lvl[ai][di]) - 4.0).max(0.0) * 1.5;
                    }
                }
            }
            let bi = (0..5).min_by(|&a, &b| cost[a].partial_cmp(&cost[b]).unwrap()).unwrap();
            let pick = if bi != 0 && cost[bi] < 0.6 * cost[0] && cost[0] - cost[bi] > 12.0 { bi } else { 0 };
            writeln!(log, "{name} {midi:.0}: own {:.0} | -1 {:.0} | +1 {:.0} | -2 {:.0} | +2 {:.0}{}", cost[0], cost[1], cost[2], cost[3], cost[4], if pick != 0 { format!("  -> {:+.0}", alts[pick]) } else { String::new() }).unwrap();
            if pick != 0 {
                let (inst, mute) = super_brass_map(model, variant);
                writeln!(arms, "        ({inst}, {mute}, {midi:.0}) => {:.1}, // {name}", alts[pick]).unwrap();
            }
            midi += 1.0;
        }
        crate::brass::EAR_OFF_TEST.with(|c| c.set(false));
        crate::brass::LIP_TEST.with(|c| c.set(None));
        crate::brass::EARLY_TEST.with(|c| c.set(None));
        (log, arms)
    });
    for (log, _) in &out {
        eprint!("{log}");
    }
    eprintln!("---- arms ----");
    for (_, arms) in &out {
        eprint!("{arms}");
    }
}

/// (instrument, mute) of a LYRA brass model and variant, as lyra.rs maps them.
#[cfg(test)]
fn super_brass_map(model: u32, variant: u32) -> (usize, usize) {
    use crate::brass::*;
    if model == 4 {
        match variant {
            1 => (0, MUTE_CUP),
            2 => (0, MUTE_HARMON),
            4 => (1, MUTE_OPEN),
            _ => (0, MUTE_OPEN),
        }
    } else {
        ([2usize, 5, 3, 4, 6, 7][variant.min(5) as usize], MUTE_OPEN)
    }
}

/// Tone fingerprints for speed work: pitch, level, centroid and band balance per case. Writes
/// `BR_FP_OUT` (default D:/plajah-tmp/brass_fp.txt); with `BR_FP_CMP` set, prints the change
/// against that file and the worst deltas.
#[test]
#[ignore]
fn brass_fingerprint() {
    let mut cases: Vec<(usize, f32, f32, usize, f32, bool)> = Vec::new();
    for inst in 0..BRASS_INSTS.len() {
        let notes = BRASS_INSTS[inst].notes;
        let lo = notes[0].midi;
        let hi = notes[notes.len() - 1].midi;
        for &(off, d) in &[(0.25f32, 0.5f32), (0.5, 0.2), (0.5, 0.9), (0.75, 0.6)] {
            let m = (lo + (hi - lo) * off).round();
            cases.push((inst, m, d, 0, 0.0, false));
        }
        cases.push((inst, (lo + (hi - lo) * 0.5).round(), 0.6, 0, 0.0, true));
    }
    for &mute in &[1usize, 2, 4, 5] {
        cases.push((0, 70.0, 0.6, mute, 0.6, false));
        cases.push((3, 58.0, 0.6, mute, 0.6, false));
    }
    let cases: &'static Vec<(usize, f32, f32, usize, f32, bool)> = Box::leak(Box::new(cases));
    let rows = par(cases.len(), move |i| {
        let (inst, midi, d, mute, plunger, slur) = cases[i];
        let mut s = BrassCore::new(SR);
        let c = BrassControls { inst, dynamic: d, mute, plunger, vib_depth: 0.25, breath: 0.3, ..Default::default() };
        s.trigger(midi, c, false, 11);
        let n = (1.4 * SR) as usize;
        let mut x = Vec::with_capacity(n);
        for k in 0..n {
            if slur && k == (0.5 * SR) as usize {
                s.trigger(midi + 2.0, c, true, 11);
            }
            if k == (1.1 * SR) as usize {
                s.release();
            }
            x.push(s.render(0.0));
        }
        let m2 = if slur { midi + 2.0 } else { midi };
        let seg = &x[(0.75 * SR) as usize..(1.05 * SR) as usize];
        let t = midi_hz(m2);
        let (f, _) = f0(seg, SR, t * 0.45, t * 2.2);
        let cents = if f > 0.0 { 1200.0 * (f / t).log2() } else { 9999.0 };
        let db = 20.0 * rms(seg).max(1e-9).log10();
        let tail = 20.0 * rms(&x[(1.25 * SR) as usize..]).max(1e-9).log10();
        let att = 20.0 * rms(&x[..(0.08 * SR) as usize]).max(1e-9).log10();
        let v = [cents, db, centroid(seg), band(seg, 0.0, 500.0), band(seg, 500.0, 2000.0), band(seg, 2000.0, 6000.0), band(seg, 6000.0, 24000.0), att, tail];
        (format!("{} {} {:.0} {} {:.1} {}", BRASS_NAMES[inst].replace(' ', "_"), midi, d * 10.0, mute, plunger, slur), v)
    });
    let out = std::env::var("BR_FP_OUT").unwrap_or("D:/plajah-tmp/brass_fp.txt".into());
    let mut txt = String::new();
    for (k, v) in &rows {
        txt.push_str(&format!("{k}|{}\n", v.iter().map(|x| format!("{x:.4}")).collect::<Vec<_>>().join(" ")));
    }
    std::fs::write(&out, &txt).unwrap();
    if let Ok(cmp) = std::env::var("BR_FP_CMP") {
        let base = std::fs::read_to_string(cmp).unwrap();
        let mut worst = [0.0f32; 9];
        for (line, (k, v)) in base.lines().zip(rows.iter()) {
            let b: Vec<f32> = line.split('|').nth(1).unwrap().split(' ').map(|s| s.parse().unwrap()).collect();
            let d = [v[0] - b[0], v[1] - b[1], (v[2] / b[2] - 1.0) * 100.0, (v[3] - b[3]) * 100.0, (v[4] - b[4]) * 100.0, (v[5] - b[5]) * 100.0, (v[6] - b[6]) * 100.0, v[7] - b[7], v[8] - b[8]];
            eprintln!("{k:<34} dc {:+6.2}  ddB {:+5.2}  dcent% {:+5.2}  bands {:+5.2} {:+5.2} {:+5.2} {:+5.2}  att {:+5.2} tail {:+6.1}", d[0], d[1], d[2], d[3], d[4], d[5], d[6], d[7], d[8]);
            for i in 0..9 {
                if d[i].abs() > worst[i].abs() {
                    worst[i] = d[i];
                }
            }
        }
        eprintln!("WORST cents {:+.2}  dB {:+.2}  centroid% {:+.2}  bands(pp) {:+.2} {:+.2} {:+.2} {:+.2}  attack dB {:+.2}  tail dB {:+.1}", worst[0], worst[1], worst[2], worst[3], worst[4], worst[5], worst[6], worst[7], worst[8]);
    }
}

#[test]
#[ignore]
fn brass_fir_tails() {
    let lens = [48usize, 64, 96, 128, 160, 192];
    let mut worst = vec![-999.0f64; lens.len()];
    for inst in 0..BRASS_INSTS.len() {
        for mute in 0..6 {
            if BRASS_INSTS[inst].banks[mute].is_empty() {
                continue;
            }
            for note in BRASS_INSTS[inst].notes.iter() {
                let mut s = BrassCore::new(SR);
                s.trigger(note.midi, BrassControls { inst, mute, ..Default::default() }, false, 1);
                let t = s.fir_tail_db(&lens);
                for i in 0..lens.len() {
                    worst[i] = worst[i].max(t[i]);
                }
            }
        }
        eprintln!("{} worst tail dB after {:?}: {:?}", BRASS_NAMES[inst], lens, worst.iter().map(|v| (v * 10.0).round() / 10.0).collect::<Vec<_>>());
    }
}

#[test]
#[ignore]
fn brass_cost_split() {
    for inst in [0usize, 3] {
        let midi = BRASS_INSTS[inst].notes[0].midi + 14.0;
        let mut s = BrassCore::new(SR);
        let c = BrassControls { inst, dynamic: 0.6, ..Default::default() };
        s.trigger(midi, c, false, 1);
        let n = (1.5 * SR) as usize;
        let (mut core, mut hb, mut full) = (f64::MAX, f64::MAX, f64::MAX);
        for _ in 0..3 {
            let (a, b) = s.bench_split(n);
            core = core.min(a / 1.5);
            hb = hb.min(b / 1.5);
            let t0 = std::time::Instant::now();
            let mut acc = 0.0;
            for _ in 0..n {
                acc += s.render(0.0);
            }
            std::hint::black_box(acc);
            full = full.min(t0.elapsed().as_secs_f64() / 1.5);
        }
        eprintln!("{}: core {:.2}%  +decimator {:.2}%  full {:.2}%", BRASS_NAMES[inst], core * 100.0, hb * 100.0, full * 100.0);
    }
}

#[test]
#[ignore]
fn brass_mode_stats() {
    for inst in 0..BRASS_INSTS.len() {
        let b = &BRASS_INSTS[inst].banks[0][0];
        let n = b.modes.len();
        let mut row = String::new();
        for m in b.modes.iter() {
            let f = m[1] as f64 / (2.0 * std::f64::consts::PI);
            let peak = (m[2] as f64).hypot(m[3] as f64) / (m[0] as f64).abs().max(1e-9);
            row.push_str(&format!(" {:.0}Hz/{:.0}/{:.2e}", f, (m[1] / m[0]).abs(), peak));
        }
        eprintln!("{} open: {n} modes:{row}", BRASS_NAMES[inst]);
    }
}
