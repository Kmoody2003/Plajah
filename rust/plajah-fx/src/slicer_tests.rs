// KLASMA slicer: sample accuracy, slicing, stretch quality, and cost.
//   cargo test --release -p plajah-fx slicer -- --nocapture   (prints the speed numbers)

use crate::dsp::Rng;
use crate::slicer::*;

const SR: f64 = 48000.0;

fn goertzel(x: &[f32], f: f64) -> f64 {
    let n = x.len() as f64;
    let w = 2.0 * std::f64::consts::PI * f / SR;
    let (mut re, mut im) = (0.0, 0.0);
    for (i, s) in x.iter().enumerate() {
        let h = 0.5 - 0.5 * (2.0 * std::f64::consts::PI * i as f64 / n).cos();
        re += *s as f64 * h * (w * i as f64).cos();
        im += *s as f64 * h * (w * i as f64).sin();
    }
    (re * re + im * im).sqrt() / n
}

/// Strongest frequency in `x` between lo and hi Hz (1 Hz steps around a coarse 5 Hz scan).
fn peak_hz(x: &[f32], lo: f64, hi: f64) -> f64 {
    let mut best = (lo, 0.0);
    let mut f = lo;
    while f <= hi { let m = goertzel(x, f); if m > best.1 { best = (f, m); } f += 5.0; }
    let c = best.0;
    let mut f = c - 5.0;
    while f <= c + 5.0 { let m = goertzel(x, f); if m > best.1 { best = (f, m); } f += 0.5; }
    best.0
}

fn sine(f: f64, secs: f64) -> Vec<f32> { (0..(secs * SR) as usize).map(|i| (0.5 * (2.0 * std::f64::consts::PI * f * i as f64 / SR).sin()) as f32).collect() }

/// A synthetic 2-bar break at 120 BPM: kicks (decaying 55 Hz), snares and hats (decaying noise),
/// at known sample positions.
fn break_loop() -> (Vec<f32>, Vec<usize>) {
    let bar = (4.0 * 60.0 / 120.0 * SR) as usize;
    let n = 2 * bar;
    let mut x = vec![0.0f32; n];
    let mut g = Rng(77);
    let s16 = bar / 16;
    let hits: Vec<(usize, u8)> = vec![(0, 0), (4, 2), (6, 2), (8, 1), (10, 0), (12, 2), (16, 0), (19, 0), (22, 2), (24, 1), (27, 2), (30, 1)];
    let mut pos = Vec::new();
    for &(st, kind) in &hits {
        let at = st * s16 + 37; // off-grid by a few samples, as real breaks are
        pos.push(at);
        let len = (0.18 * SR) as usize;
        for i in 0..len.min(n - at) {
            let t = i as f64 / SR;
            let v = match kind {
                0 => 0.9 * (2.0 * std::f64::consts::PI * (55.0 + 90.0 * (-t * 40.0).exp()) * t).sin() * (-t * 14.0).exp(),
                1 => 0.7 * g.next() * (-t * 22.0).exp() + 0.3 * (2.0 * std::f64::consts::PI * 190.0 * t).sin() * (-t * 30.0).exp(),
                _ => 0.35 * g.next() * (-t * 70.0).exp(),
            };
            let fade = ((len - i) as f64 / (0.01 * SR)).min(1.0); // no truncation click
            x[at + i] += (v * fade) as f32;
        }
    }
    (x, pos)
}

#[test]
fn slicer_finds_every_hit_to_the_millisecond() {
    let (x, truth) = break_loop();
    let mut s = Slicer::new(SR);
    s.set_global(G_SENS, 0.6);
    s.load(&x, &x);
    let found = s.slices.clone();
    for &t in &truth {
        let d = found.iter().map(|&f| (f as i64 - t as i64).abs()).min().unwrap();
        assert!(d as f64 <= 0.0015 * SR, "hit at {t} missed (nearest slice {d} samples away); slices {found:?}");
    }
    assert!(found.len() <= truth.len() + 2, "{} slices for {} hits: {found:?}", found.len(), truth.len());
    assert!((s.src_bpm() - 120.0).abs() < 0.01, "auto tempo {}", s.src_bpm());
}

#[test]
fn repeats_land_on_exact_samples() {
    // One grid slice; an impulse 200 samples in. 16 per beat (1/64 notes) at 120 BPM = 1500 samples.
    let mut x = vec![0.0f32; 96000];
    x[200] = 1.0;
    let mut s = Slicer::new(SR);
    s.set_global(G_SLICE_MODE, 1.0); s.set_global(G_GRID, 1.0); s.set_global(G_WARP, 0.0);
    s.set_global(G_SRC_BPM, 120.0); s.set_global(G_LEN, 4.0);
    s.load(&x, &x);
    s.set_step(0, S_ACT, A_REPEAT as f64); s.set_step(0, S_DIV_FROM, 16.0); s.set_step(0, S_DIV_TO, 16.0);
    let out = s.bounce(1, 0.0);
    let peaks: Vec<usize> = out[0].iter().enumerate().filter(|(_, v)| v.abs() > 0.5).map(|(i, _)| i).collect();
    let want: Vec<usize> = (0..16).map(|j| 200 + j * 1500).filter(|&p| p < 6000).collect();
    assert_eq!(peaks, want, "repeat positions");
}

#[test]
fn ramp_tightens_the_repeats() {
    let mut x = vec![0.0f32; 96000];
    x[100] = 1.0;
    let mut s = Slicer::new(SR);
    s.set_global(G_SLICE_MODE, 1.0); s.set_global(G_GRID, 1.0); s.set_global(G_WARP, 0.0); s.set_global(G_SRC_BPM, 120.0);
    s.load(&x, &x);
    s.set_step(0, S_ACT, A_REPEAT as f64); s.set_step(0, S_DIV_FROM, 4.0); s.set_step(0, S_DIV_TO, 64.0); s.set_step(0, S_SPAN, 8.0);
    for k in 1..8 { s.set_step(k, S_ACT, A_TIE as f64); }
    let out = s.bounce(8, 0.0);
    let peaks: Vec<usize> = out[0].iter().enumerate().filter(|(_, v)| v.abs() > 0.5).map(|(i, _)| i).collect();
    assert!(peaks.len() > 12, "only {} repeats", peaks.len());
    let gaps: Vec<usize> = peaks.windows(2).map(|w| w[1] - w[0]).collect();
    assert!(gaps.windows(2).all(|g| g[1] <= g[0]), "gaps not tightening: {gaps:?}");
    assert!(gaps[0] >= 5000 && *gaps.last().unwrap() <= 400, "ramp ends {:?}", (gaps[0], gaps.last()));
}

#[test]
fn stretch_keeps_pitch_and_tape_does_not() {
    // Source at 120 BPM played at 90: stretch keeps 440 Hz, tape drops it to 330.
    let x = sine(440.0, 4.0);
    for (warp, want) in [(1.0, 440.0), (0.0, 330.0)] {
        let mut s = Slicer::new(SR);
        s.set_global(G_SLICE_MODE, 1.0); s.set_global(G_GRID, 1.0); s.set_global(G_SRC_BPM, 120.0); s.set_global(G_BPM, 90.0); s.set_global(G_WARP, warp);
        s.load(&x, &x);
        s.set_step(0, S_SPAN, 8.0);
        for k in 1..16 { s.set_step(k, S_ACT, A_TIE as f64); }
        let out = s.bounce(8, 0.0);
        let f = peak_hz(&out[0][4800..out[0].len() - 4800], 200.0, 700.0);
        assert!((f - want).abs() < 2.0, "warp {warp}: {f} Hz, want {want}");
    }
}

#[test]
fn pitch_shift_keeps_the_length() {
    let x = sine(300.0, 4.0);
    let mut s = Slicer::new(SR);
    s.set_global(G_SLICE_MODE, 1.0); s.set_global(G_GRID, 1.0); s.set_global(G_SRC_BPM, 120.0); s.set_global(G_WARP, 1.0);
    s.load(&x, &x);
    s.set_step(0, S_PITCH, 7.0); s.set_step(0, S_SPAN, 4.0);
    for k in 1..4 { s.set_step(k, S_ACT, A_TIE as f64); }
    let out = s.bounce(4, 0.0);
    assert_eq!(out[0].len(), 24000);
    let f = peak_hz(&out[0][2400..21600], 200.0, 700.0);
    let want = 300.0 * 2f64.powf(7.0 / 12.0);
    assert!((f - want).abs() < 2.5, "+7 st: {f} Hz, want {want:.1}");
    // Continuity: WSOLA must not leave holes (RMS within 2 dB across the event).
    let r = |a: &[f32]| (a.iter().map(|v| (*v as f64).powi(2)).sum::<f64>() / a.len() as f64).sqrt();
    let (a, b) = (r(&out[0][2400..12000]), r(&out[0][12000..21600]));
    assert!((20.0 * (a / b).log10()).abs() < 2.0, "level wobble {a} vs {b}");
}

#[test]
fn tape_stop_falls_in_pitch() {
    let x = sine(800.0, 4.0);
    let mut s = Slicer::new(SR);
    s.set_global(G_SLICE_MODE, 1.0); s.set_global(G_GRID, 1.0); s.set_global(G_SRC_BPM, 120.0); s.set_global(G_WARP, 0.0);
    s.load(&x, &x);
    s.set_step(0, S_ACT, A_TAPE_STOP as f64); s.set_step(0, S_SPAN, 8.0);
    for k in 1..8 { s.set_step(k, S_ACT, A_TIE as f64); }
    let out = s.bounce(8, 0.0);
    let early = peak_hz(&out[0][0..4800], 400.0, 1000.0);
    let late = peak_hz(&out[0][30000..34800], 50.0, 1000.0);
    assert!(early > 700.0 && late < 500.0, "tape stop {early} → {late} Hz");
}

#[test]
fn reverse_puts_the_attack_at_the_end() {
    let mut x = vec![0.0f32; 48000];
    for i in 0..2000 { x[100 + i] = (1.0 - i as f32 / 2000.0) * if i % 2 == 0 { 0.8 } else { -0.8 }; }
    let mut s = Slicer::new(SR);
    s.set_global(G_SLICE_MODE, 1.0); s.set_global(G_GRID, 1.0); s.set_global(G_WARP, 0.0); s.set_global(G_SRC_BPM, 120.0);
    s.load(&x, &x);
    s.set_step(0, S_ACT, A_REVERSE as f64);
    let out = s.bounce(1, 0.0);
    let (at, _) = out[0].iter().enumerate().fold((0, 0.0f32), |a, (i, v)| if v.abs() > a.1 { (i, v.abs()) } else { a });
    assert!(at > 5800 - 200 && at < 6000, "reverse peak at {at}");
}

#[test]
fn fx_lane_only_touches_its_steps() {
    let (x, _) = break_loop();
    let run = |with_fx: bool| {
        let mut s = Slicer::new(SR);
        s.set_global(G_SRC_BPM, 120.0); s.set_global(G_WARP, 0.0);
        s.load(&x, &x);
        if with_fx {
            s.set_fx(0, 29, false); // bitcrush
            s.set_fx_param(0, 0, 3.0); s.set_fx_param(0, 1, 2000.0);
            s.set_step(4, S_FX, 1.0);
        }
        s.bounce(8, 0.0)
    };
    let (a, b) = (run(false), run(true));
    let step = 6000;
    let diff = |r: std::ops::Range<usize>| r.map(|i| (a[0][i] - b[0][i]).abs()).fold(0.0f32, f32::max);
    assert!(diff(0..4 * step) < 1e-4, "fx leaked before its step");
    assert!(diff(4 * step + 400..5 * step) > 0.05, "fx did nothing on its step");
    assert!(diff(5 * step + 600..8 * step) < 1e-3, "fx leaked after its step");
}

#[test]
fn resample_rechops_the_bounce() {
    let (x, _) = break_loop();
    let mut s = Slicer::new(SR);
    s.set_global(G_SRC_BPM, 120.0); s.set_global(G_BPM, 140.0); s.set_global(G_WARP, 0.0);
    s.load(&x, &x);
    for k in (0..16).step_by(4) { s.set_step(k + 2, S_ACT, A_REPEAT as f64); s.set_step(k + 2, S_DIV_FROM, 8.0); s.set_step(k + 2, S_DIV_TO, 8.0); }
    let n = s.resample(16);
    assert_eq!(n as u64, s.frames_for(16));
    assert_eq!(s.src_bpm(), 140.0);
    assert!(s.slices.len() >= 6, "re-chop found {} slices", s.slices.len());
}

#[test]
fn random_programs_stay_finite_and_bounded() {
    let (x, _) = break_loop();
    let mut g = Rng(1234);
    let mut u = move || g.next() * 0.5 + 0.5;
    for trial in 0..60 {
        let mut s = Slicer::new(SR);
        s.set_global(G_WARP, (trial % 2) as f64);
        s.set_global(G_TIME_MODE, (trial % 3) as f64);
        s.set_global(G_SWING, u() * 0.3);
        s.set_global(G_SPB, [4.0, 3.0, 6.0, 8.0][trial % 4]);
        s.load(&x, &x);
        s.set_fx(0, [24, 28, 29, 32][trial % 4], trial % 3 == 0);
        for k in 0..16 {
            s.set_step(k, S_ACT, (u() * 10.0).floor());
            s.set_step(k, S_SLICE, (u() * 14.0).floor() - 1.0);
            s.set_step(k, S_DIV_FROM, [1.0, 2.0, 3.0, 4.0, 6.0, 8.0, 16.0][(u() * 7.0) as usize % 7]);
            s.set_step(k, S_DIV_TO, [4.0, 8.0, 16.0, 32.0, 64.0][(u() * 5.0) as usize % 5]);
            s.set_step(k, S_PITCH, u() * 24.0 - 12.0);
            s.set_step(k, S_GLIDE, u() * 24.0 - 12.0);
            s.set_step(k, S_GATE, (u() * 15.0).floor());
            s.set_step(k, S_SPAN, 1.0 + (u() * 3.0).floor());
            s.set_step(k, S_FILTER, u() * 2.0 - 1.0);
            s.set_step(k, S_FX, (u() * 2.0).floor());
            s.set_step(k, S_PROB, 0.5 + u() * 0.5);
        }
        let out = s.bounce(32, 200.0);
        for v in out[0].iter().chain(out[1].iter()) { assert!(v.is_finite() && v.abs() < 6.0, "trial {trial}: {v}"); }
    }
}

#[test]
fn renders_far_faster_than_real_time() {
    // A busy program: stretch on, ramps, glides, freeze, two effect lanes.
    let (x, _) = break_loop();
    let mut s = Slicer::new(SR);
    s.set_global(G_WARP, 1.0); s.set_global(G_BPM, 174.0); s.set_global(G_SRC_BPM, 120.0);
    s.load(&x, &x);
    s.set_fx(0, 29, false); s.set_fx(1, 32, true);
    for k in 0..16 {
        let a = [A_PLAY, A_REPEAT, A_PLAY, A_GLIDE, A_PLAY, A_FREEZE, A_REVERSE, A_REPEAT][k % 8];
        s.set_step(k, S_ACT, a as f64);
        s.set_step(k, S_PITCH, ((k * 5) % 13) as f64 - 6.0);
        s.set_step(k, S_DIV_FROM, 4.0); s.set_step(k, S_DIV_TO, 32.0);
        s.set_step(k, S_FX, (k % 4) as f64);
    }
    let secs = 60.0;
    let steps = (secs * 174.0 / 60.0 * 4.0) as u64;
    let t = std::time::Instant::now();
    let out = s.bounce(steps, 0.0);
    let el = t.elapsed().as_secs_f64();
    let audio = out[0].len() as f64 / SR;
    let xrt = audio / el;
    println!("[klasma slicer] {audio:.1} s of busy stretch program in {:.1} ms → {xrt:.0}× real time", el * 1000.0);
    assert!(xrt > if cfg!(debug_assertions) { 1.0 } else { 20.0 }, "only {xrt:.1}× real time");
}
