//! FULGUR tests: the real-time circuit solver against the Electronics Lab's own simulation of the
//! same schematics (fulgur_golden.rs, made by scripts/audio/genFulgurCircuits.ts --golden).

use crate::fulgur_circuits::{AMPS, PEDALS};
use crate::fulgur_dk::{Circuit, Stage};
use crate::fulgur_golden::{GOLDEN, GOLDEN_F, GOLDEN_FS, GOLDEN_T};

fn all_stages() -> Vec<&'static Circuit> {
    let mut v: Vec<&'static Circuit> = Vec::new();
    for a in AMPS {
        for (c, _) in a.stages {
            v.push(c);
        }
    }
    for (_, c) in PEDALS {
        v.push(c);
    }
    v
}

fn measure(y: &[f64], fs: f64, f: f64) -> [f64; 6] {
    let per = (fs / f).round() as usize;
    let n = per * 8;
    let tail = &y[y.len() - n..];
    let dc = tail.iter().sum::<f64>() / n as f64;
    let mut h = [0.0; 3];
    for (k, hk) in h.iter_mut().enumerate() {
        let (mut re, mut im) = (0.0, 0.0);
        for (i, &v) in tail.iter().enumerate() {
            let ph = 2.0 * std::f64::consts::PI * (k + 1) as f64 * i as f64 / per as f64;
            re += (v - dc) * ph.cos();
            im += (v - dc) * ph.sin();
        }
        *hk = 2.0 * (re * re + im * im).sqrt() / n as f64;
    }
    let mx = tail.iter().cloned().fold(f64::MIN, f64::max);
    let mn = tail.iter().cloned().fold(f64::MAX, f64::min);
    [dc, h[0], h[1], h[2], mx, mn]
}

fn run(c: &'static Circuit, level: f64) -> ([f64; 6], f64, u64) {
    run_at(c, level, GOLDEN_FS)
}

fn run_at(c: &'static Circuit, level: f64, fs: f64) -> ([f64; 6], f64, u64) {
    let mut st = Stage::new(c, fs);
    st.warm_up();
    let n = (GOLDEN_T * fs).round() as usize;
    let mut y = Vec::with_capacity(n);
    for i in 0..n {
        let t = (i + 1) as f64 / fs; // the lab's first step lands at t = dt
        y.push(st.step(level * (2.0 * std::f64::consts::PI * GOLDEN_F * t).sin()));
    }
    (measure(&y, fs, GOLDEN_F), st.iters as f64 / st.steps.max(1) as f64, st.fails)
}

/// The rack runs at twice a 48 kHz host rate: every stage still has to agree with the lab there.
#[test]
fn every_stage_matches_the_lab_at_96k() {
    let mut bad = Vec::new();
    for &(id, level, g) in GOLDEN {
        let c = all_stages().into_iter().find(|c| c.id == id).expect("stage in golden");
        let (m, _, fails) = run_at(c, level, 96_000.0);
        let dc_ok = (m[0] - g[0]).abs() <= 0.01 * g[0].abs() + 0.02;
        let h1_ok = (m[1] - g[1]).abs() <= 0.03 * g[1].abs() + 1e-6;
        let hk_ok = (2..4).all(|k| (m[k] - g[k]).abs() <= 0.2 * g[k] + 0.005 * g[1] + 1e-6);
        if !(dc_ok && h1_ok && hk_ok) || fails > 0 {
            println!("{id:16} in {level:8.4}  dc {:9.3}/{:9.3}  h1 {:9.4}/{:9.4}  h2 {:8.4}/{:8.4}  h3 {:8.4}/{:8.4} fails {fails}", m[0], g[0], m[1], g[1], m[2], g[2], m[3], g[3]);
            bad.push(id);
        }
    }
    assert!(bad.is_empty(), "stages off the lab at 96 kHz: {bad:?}");
}

#[test]
fn every_stage_matches_the_lab() {
    let mut bad = Vec::new();
    for &(id, level, g) in GOLDEN {
        let c = all_stages().into_iter().find(|c| c.id == id).expect("stage in golden");
        let (m, it, fails) = run(c, level);
        // DC operating point within 1 % (+ 20 mV); fundamental within 3 %; 2nd/3rd harmonic within
        // 15 % of themselves or 0.3 % of the fundamental (the lab steps with backward Euler).
        let dc_ok = (m[0] - g[0]).abs() <= 0.01 * g[0].abs() + 0.02;
        let h1_ok = (m[1] - g[1]).abs() <= 0.03 * g[1].abs() + 1e-6;
        let hk_ok = (2..4).all(|k| (m[k] - g[k]).abs() <= 0.15 * g[k] + 0.003 * g[1] + 1e-6);
        println!(
            "{id:16} in {level:8.4}  dc {:9.3}/{:9.3}  h1 {:9.4}/{:9.4}  h2 {:8.4}/{:8.4}  h3 {:8.4}/{:8.4}  it/step {it:.2} fails {fails} {}",
            m[0],
            g[0],
            m[1],
            g[1],
            m[2],
            g[2],
            m[3],
            g[3],
            if dc_ok && h1_ok && hk_ok { "" } else { "  <-- MISMATCH" }
        );
        if !(dc_ok && h1_ok && hk_ok) || fails > 0 {
            bad.push(id);
        }
    }
    assert!(bad.is_empty(), "stages off the lab: {bad:?}");
}

#[test]
fn every_stage_warms_up_and_stays_quiet() {
    for c in all_stages() {
        let mut st = Stage::new(c, 192_000.0);
        st.warm_up();
        let mut lo = f64::MAX;
        let mut hi = f64::MIN;
        for _ in 0..4096 {
            let y = st.step(0.0);
            lo = lo.min(y);
            hi = hi.max(y);
        }
        assert!(hi - lo < 1e-3, "{} drifts at rest: {}..{}", c.id, lo, hi);
        assert!(st.fails == 0, "{} Newton failures at rest", c.id);
    }
}

#[test]
#[ignore]
fn stage_cost() {
    for c in all_stages() {
        let mut st = Stage::new(c, 192_000.0);
        st.warm_up();
        let n = 96_000usize;
        let mut dt = f64::MAX;
        let mut acc = 0.0;
        for _ in 0..3 {
            let t0 = std::time::Instant::now();
            for i in 0..n {
                acc += st.step(0.5 * (i as f64 * 0.0157).sin());
            }
            dt = dt.min(t0.elapsed().as_secs_f64() * 2.0);
        }
        println!("{:16} n {:2} ns {:2} m {:2}  {:6.1}x realtime at 192k  it/step {:.2} ({acc:.1})", c.id, c.nodes, st.states(), st.ports(), 1.0 / dt, st.iters as f64 / st.steps as f64);
    }
}

#[test]
fn device_jacobians_match_finite_differences() {
    use crate::fulgur_dk::Dev;
    let devs = [
        (Dev::Bjt { c: 1, b: 2, e: 3, s: -1.0, is: 5e-8, bf: 110.0, br: 2.0, n: 1.15, leak: 2e-6 }, vec![-0.65, -0.252]),
        (Dev::Bjt { c: 1, b: 2, e: 3, s: -1.0, is: 5e-8, bf: 110.0, br: 2.0, n: 1.15, leak: 2e-6 }, vec![0.1, -0.29]),
        (Dev::Bjt { c: 1, b: 2, e: 3, s: 1.0, is: 1e-14, bf: 100.0, br: 1.0, n: 1.0, leak: 0.0 }, vec![3.0, 0.65]),
        (Dev::Triode { p: 1, g: 2, k: 3, mu: 100.0, ex: 1.4, kg1: 1060.0, kp: 600.0, kvb: 300.0, gk: 2e-4 }, vec![180.0, -1.2]),
        (Dev::Triode { p: 1, g: 2, k: 3, mu: 100.0, ex: 1.4, kg1: 1060.0, kp: 600.0, kvb: 300.0, gk: 2e-4 }, vec![90.0, 0.3]),
        (Dev::Pentode { p: 1, g1: 2, g2: 3, k: 4, mu: 11.0, ex: 1.35, kg1: 650.0, kg2: 4200.0, kp: 60.0, kvb: 24.0, gk: 1.2e-3 }, vec![300.0, -30.0, 440.0]),
        (Dev::Pentode { p: 1, g1: 2, g2: 3, k: 4, mu: 11.0, ex: 1.35, kg1: 650.0, kg2: 4200.0, kp: 60.0, kvb: 24.0, gk: 1.2e-3 }, vec![40.0, 2.0, 440.0]),
        (Dev::Opamp { x: 1, out: 2, vpos: 3, vneg: 4, headroom: 1.2, rout: 75.0 }, vec![4.0, 9.0, 0.0]),
        (Dev::Jfet { d: 1, g: 2, s: 3, idss: 3e-3, vp: -1.8, lambda: 0.003 }, vec![2.0, -0.6]),
        (Dev::Diode { a: 1, k: 2, is: 2.5e-9, n: 1.75 }, vec![0.55]),
    ];
    for (d, v) in devs.iter() {
        let np = v.len();
        let mut f = [0.0; 3];
        let mut j = [0.0; 9];
        d.eval_pub(v, &mut f, &mut j, np);
        for u in 0..np {
            let h = 1e-6 * v[u].abs().max(1e-3);
            let (mut vp, mut vm) = (v.clone(), v.clone());
            vp[u] += h;
            vm[u] -= h;
            let (mut fp, mut fm, mut jj) = ([0.0; 3], [0.0; 3], [0.0; 9]);
            d.eval_pub(&vp, &mut fp, &mut jj, np);
            d.eval_pub(&vm, &mut fm, &mut jj, np);
            for t in 0..np {
                let num = (fp[t] - fm[t]) / (2.0 * h);
                let an = j[t * np + u];
                assert!((num - an).abs() <= 1e-4 * num.abs().max(an.abs()) + 1e-12, "{d:?} at {v:?}: df{t}/dv{u} analytic {an:e} numeric {num:e}");
            }
        }
    }
}

#[test]
fn tube_tables_match_the_exact_laws() {
    use crate::fulgur_dk::Dev;
    let devs = [
        Dev::Triode { p: 1, g: 2, k: 3, mu: 100.0, ex: 1.4, kg1: 1060.0, kp: 600.0, kvb: 300.0, gk: 2e-4 },
        Dev::Triode { p: 1, g: 2, k: 3, mu: 21.5, ex: 1.3, kg1: 1180.0, kp: 84.0, kvb: 300.0, gk: 4e-4 },
        Dev::Pentode { p: 1, g1: 2, g2: 3, k: 4, mu: 11.0, ex: 1.35, kg1: 650.0, kg2: 4200.0, kp: 60.0, kvb: 24.0, gk: 1.2e-3 },
        Dev::Pentode { p: 1, g1: 2, g2: 3, k: 4, mu: 19.0, ex: 1.35, kg1: 600.0, kg2: 4500.0, kp: 200.0, kvb: 30.0, gk: 8e-4 },
    ];
    for d in devs.iter() {
        let t = d.tables().unwrap();
        let np = if matches!(d, Dev::Triode { .. }) { 2 } else { 3 };
        let mut worst: f64 = 0.0;
        for a in 0..60 {
            for b in 0..60 {
                let vp = 2.0 + a as f64 * 9.0;
                let vg = -40.0 + b as f64 * 0.75;
                let v = if np == 2 { vec![vp, vg] } else { vec![vp, vg, 300.0 + b as f64] };
                let (mut f0, mut j0, mut f1, mut j1) = ([0.0; 3], [0.0; 9], [0.0; 3], [0.0; 9]);
                d.eval_pub(&v, &mut f0, &mut j0, np);
                d.eval_fast(&t, &v, &mut f1, &mut j1, np);
                for k in 0..np {
                    worst = worst.max((f0[k] - f1[k]).abs() / (f0[k].abs() + 1e-7));
                }
                for k in 0..np * np {
                    worst = worst.max((j0[k] - j1[k]).abs() / (j0[k].abs() + 1e-6));
                }
            }
        }
        assert!(worst < 1e-4, "{d:?}: tables off by {worst:e}");
    }
}

#[test]
#[ignore]
fn probe_power_overdrive() {
    use crate::fulgur_circuits::*;
    for c in [&HG_POWER, &BS_POWER, &AC_POWER, &TW_POWER, &CH_POWER] {
        let mut line = format!("{:10}", c.id);
        for amp in [10.0, 20.0, 40.0, 80.0, 160.0] {
            let mut st = Stage::new(c, 96_000.0);
            st.warm_up();
            let mut pk = 0.0f64;
            for i in 0..9600 {
                let y = st.step(amp * (i as f64 * 2.0 * std::f64::consts::PI * 220.0 / 96_000.0).sin()) - st.y_dc;
                pk = pk.max(y.abs());
            }
            line += &format!(" | {amp}: it {:.2} f {} pk {:.1}", st.iters as f64 / st.steps as f64, st.fails, pk);
        }
        eprintln!("{line}");
    }
}

#[test]
#[ignore]
fn power_stages_at_48k() {
    for &(id, level, g) in GOLDEN {
        if !id.ends_with("power") {
            continue;
        }
        let c = all_stages().into_iter().find(|c| c.id == id).unwrap();
        let (m, it, fails) = run_at(c, level, 48_000.0);
        eprintln!("{id:10} in {level:6.2} dc {:8.3}/{:8.3} h1 {:8.4}/{:8.4} h2 {:7.4}/{:7.4} h3 {:7.4}/{:7.4} it {it:.2} f {fails}", m[0], g[0], m[1], g[1], m[2], g[2], m[3], g[3]);
    }
}

#[test]
#[ignore]
fn probe_power_parts() {
    use crate::fulgur_circuits::*;
    for c in [&HG_POWER, &HG_TONE, &HG_V1A, &HG_V2A] {
        let mut st = Stage::new(c, 48_000.0);
        st.warm_up();
        for i in 0..4800 {
            st.step(40.0 * (i as f64 * 2.0 * std::f64::consts::PI * 110.0 / 48_000.0).sin());
        }
        let mut p = [f64::MAX; 4];
        for _ in 0..15 {
            let q = st.bench_parts(20_000);
            for i in 0..4 {
                p[i] = p[i].min(q[i]);
            }
        }
        eprintln!("{}", st.tiny_counts());

        eprintln!("{}: eval {:.0}ns factor {:.0}ns solve {:.0}ns step(rest) {:.0}ns", c.id, p[0], p[1], p[2], p[3]);
    }
}

/// Replays recorded stage inputs (FULGUR_REC=1 on a rig probe writes them) through fresh stages.
#[test]
#[ignore]
fn probe_stage_replay() {
    use crate::fulgur_circuits::*;
    for c in [&OVERDRIVE_PEDAL, &HG_V1A, &HG_V1B, &HG_V2A, &HG_TONE, &HG_POWER] {
        let Ok(bytes) = std::fs::read(format!("D:/plajah-tmp/temp/rec_{}.bin", c.id)) else { continue };
        let u: Vec<f64> = bytes.chunks_exact(8).map(|b| f64::from_le_bytes(b.try_into().unwrap())).collect();
        let fs = if c.id.ends_with("power") { 48_000.0 } else { 96_000.0 };
        let mut best = f64::MAX;
        let mut its = 0.0;
        let mut sum = 0.0;
        for _ in 0..3 {
            let mut st = Stage::new(c, fs);
            st.warm_up();
            let t0 = std::time::Instant::now();
            let mut acc = 0.0;
            for &x in &u {
                acc += st.step_raw(x);
            }
            best = best.min(t0.elapsed().as_secs_f64() * 1e9 / u.len() as f64);
            its = st.iters as f64 / u.len() as f64;
            sum = acc;
        }
        eprintln!("{:16} {:7} samples  {:6.1} ns/step  it {:.2}  check {:.6e}", c.id, u.len(), best, its, sum);
    }
}

#[test]
#[ignore]
fn probe_stage_dims() {
    for c in all_stages() {
        let st = Stage::new(c, 96_000.0);
        let (m, ns) = st.dims();
        eprintln!("{:18} m {m:2} ns {ns:2}", c.id);
    }
}

/// Per-stage solver error on recorded inputs: the shipping tolerance against a 10⁴× tighter one.
#[test]
#[ignore]
fn probe_stage_error() {
    use crate::fulgur_circuits::*;
    for c in [&OVERDRIVE_PEDAL, &HG_V1A, &HG_V1B, &HG_V2A, &HG_TONE, &HG_POWER] {
        let Ok(bytes) = std::fs::read(format!("D:/plajah-tmp/temp/rec_{}.bin", c.id)) else { continue };
        let u: Vec<f64> = bytes.chunks_exact(8).map(|b| f64::from_le_bytes(b.try_into().unwrap())).collect();
        let fs = if c.id.ends_with("power") { 48_000.0 } else { 96_000.0 };
        let run = |scale: f64| -> (Vec<f64>, f64) {
            crate::fulgur_dk::set_tol_scale(scale);
            let mut st = Stage::new(c, fs);
            st.warm_up();
            let y: Vec<f64> = u.iter().map(|&x| st.step_raw(x) - st.y_dc).collect();
            (y, st.iters as f64 / u.len() as f64)
        };
        let (r, ir) = run(1e-4);
        let (y, iy) = run(1.0);
        crate::fulgur_dk::set_tol_scale(1.0);
        let sig = (r.iter().map(|v| v * v).sum::<f64>() / r.len() as f64).sqrt();
        let err = (r.iter().zip(&y).map(|(a, b)| (a - b) * (a - b)).sum::<f64>() / r.len() as f64).sqrt();
        let peak = r.iter().zip(&y).fold(0.0f64, |m, (a, b)| m.max((a - b).abs()));
        eprintln!("{:16} error {:6.1} dB rms, {:6.1} dB peak (re signal rms)  it {iy:.2} (ref {ir:.2})", c.id, 20.0 * (err / sig).log10(), 20.0 * (peak / sig).log10());
    }
}

#[test]
#[ignore]
fn probe_tone_trace() {
    use crate::fulgur_circuits::*;
    let power = std::env::var("FULGUR_POWER").is_ok();
    let bytes = std::fs::read(if power { "D:/plajah-tmp/temp/rec_hg-power.bin" } else { "D:/plajah-tmp/temp/rec_hg-tone.bin" }).unwrap();
    let u: Vec<f64> = bytes.chunks_exact(8).map(|b| f64::from_le_bytes(b.try_into().unwrap())).collect();
    let want: usize = std::env::var("FULGUR_N").ok().and_then(|v| v.parse().ok()).unwrap_or(3);
    let mut st = if power { Stage::new(&HG_POWER, 48_000.0) } else { Stage::new(&HG_TONE, 96_000.0) };
    st.warm_up();
    let mut shown = 0;
    let mut hist = [0u32; 8];
    for (i, &x) in u.iter().enumerate() {
        let keep = st.clone();
        let i0 = st.iters;
        st.step_raw(x);
        let n = (st.iters - i0) as usize;
        hist[n.min(7)] += 1;
        if n >= want && shown < 3 && i > 100_000 && i % 7 == 0 {
            shown += 1;
            let mut c = keep;
            eprintln!("sample {i} u {x:.3}");
            c.debug = true;
            c.step_raw(x);
        }
    }
    eprintln!("hist {hist:?}");
}
