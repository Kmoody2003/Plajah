// KLASMA Slicer — the audio-file half of KLASMA, Chora's glitch / bass-music instrument.
//
// Load any stereo buffer (a break, a vocal, a bounce of a bass line), slice it at its transients or
// on a grid, then play a step program over it: retrigger/stutter with division ramps (1/4 → 1/64,
// triplets), reverse, tape stop/start, pitch glides, granular freeze, buffer shuffle, per-step gate
// patterns, half/double time, and transient-locked time-stretch + pitch-shift. A per-step effect
// sequencer drives up to four Pressing devices (this crate's `create(kind)`) as inserts or as
// "throws" (sends that keep ringing after the step). Resample bounces the program and re-chops it.
//
// Why it lives in plajah-fx and not plajah-audio: it processes an audio stream/buffer like the
// Pressing devices do, and its effect lanes ARE Pressing devices — same crate, no second copy of 47
// effects in the instrument engine, one wasm for offline chops on the main thread and live in the
// Pressing worklet. The note-played half of KLASMA (growls, reese, stabs) is in plajah-audio.
//
// Sample accuracy: every step boundary is computed from the pattern origin as round(k · L) (plus
// swing) in f64, so nothing drifts over a long render, and processing splits blocks at boundaries.
// Each step renders its whole event (span steps + a 3 ms tail) when it starts; cuts crossfade.

use crate::devices::Device;
use crate::dsp::*;

pub const MAX_STEPS: usize = 64;
pub const FX_SLOTS: usize = 4;

// ── Step actions ────────────────────────────────────────────────────────────
pub const A_PLAY: u8 = 0;
pub const A_REPEAT: u8 = 1;
pub const A_REVERSE: u8 = 2;
pub const A_TAPE_STOP: u8 = 3;
pub const A_TAPE_START: u8 = 4;
pub const A_GLIDE: u8 = 5;
pub const A_FREEZE: u8 = 6;
pub const A_SHUFFLE: u8 = 7;
pub const A_REST: u8 = 8;
pub const A_TIE: u8 = 9;

// ── Step fields (sl_step) ───────────────────────────────────────────────────
pub const S_ACT: u32 = 0;
pub const S_SLICE: u32 = 1; //    -1 = follow the grid (the loop as written), ≥ 0 = slice index
pub const S_DIV_FROM: u32 = 2; // repeat length as notes per beat: 1 = 1/4, 2 = 1/8, 4 = 1/16, 16 = 1/64, 3 = 1/8T, 6 = 1/16T
pub const S_DIV_TO: u32 = 3; //   ramp target across the event (log-interpolated)
pub const S_PITCH: u32 = 4; //    semitones
pub const S_GLIDE: u32 = 5; //    semitones travelled across the event (repeat: per-repeat rise)
pub const S_GAIN: u32 = 6;
pub const S_PAN: u32 = 7;
pub const S_REVERSE: u32 = 8;
pub const S_GATE: u32 = 9; //     sub-step on/off bits (0 = open)
pub const S_GATE_DIV: u32 = 10; // sub-steps per step
pub const S_SPEED: u32 = 11; //   time factor (0.5 = half-time, 2 = double-time)
pub const S_PROB: u32 = 12; //    chance the step fires (else it ties)
pub const S_FX: u32 = 13; //      bit per FX slot
pub const S_SHAPE: u32 = 14; //   repeat volume ramp −1 (fade out) … +1 (fade in)
pub const S_OFFSET: u32 = 15; //  start offset as a fraction of the slice
pub const S_FILTER: u32 = 16; //  −1 … 0: low-pass closes across the event; 0 … 1: high-pass opens
pub const S_SPAN: u32 = 17; //    steps the event lasts
pub const S_GRAIN: u32 = 18; //   freeze grain (ms)
pub const S_SPRAY: u32 = 19; //   freeze position spray (0 … 1 → ±120 ms)
pub const S_SCAN: u32 = 20; //    freeze scan speed (0 = frozen, 1 = real time)
pub const STEP_FIELDS: u32 = 21;

// ── Globals (sl_set) ────────────────────────────────────────────────────────
pub const G_BPM: usize = 0;
pub const G_SRC_BPM: usize = 1; //    0 = auto (from loop length)
pub const G_SPB: usize = 2; //        steps per beat: 4 = 16ths, 3 = 8th triplets, 6 = 16th triplets, 8 = 32nds
pub const G_LEN: usize = 3; //        pattern length in steps (1 … 64)
pub const G_WARP: usize = 4; //       0 = tape (speed = pitch), 1 = stretch (pitch kept)
pub const G_TIME_MODE: usize = 5; //  0 normal, 1 half-time, 2 double-time
pub const G_SWING: usize = 6; //      0 … 0.5 of a step on odd steps
pub const G_GAIN: usize = 7;
pub const G_SLICE_MODE: usize = 8; // 0 transients, 1 grid
pub const G_SENS: usize = 9; //       transient sensitivity 0 … 1
pub const G_GRID: usize = 10; //      grid slices across the loop
pub const G_MIN_SLICE_MS: usize = 11;
pub const G_SEED: usize = 12;
pub const G_GRAIN_MS: usize = 13; //  stretch grain (ms)
pub const G_WIDTH: usize = 14; //     M/S width 0 … 2
pub const G_LOOP_BARS: usize = 15; // source bars (0 = guess) for the auto tempo
pub const GLOBALS: usize = 16;

const DEFAULT_G: [f64; GLOBALS] = [120.0, 0.0, 4.0, 16.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.5, 16.0, 45.0, 1.0, 40.0, 1.0, 0.0];

#[derive(Clone, Copy, Debug)]
pub struct Step {
    pub act: u8,
    pub slice: i32,
    pub div_from: f64,
    pub div_to: f64,
    pub pitch: f64,
    pub glide: f64,
    pub gain: f64,
    pub pan: f64,
    pub reverse: bool,
    pub gate: u32,
    pub gate_div: u32,
    pub speed: f64,
    pub prob: f64,
    pub fx: u32,
    pub shape: f64,
    pub offset: f64,
    pub filter: f64,
    pub span: u32,
    pub grain: f64,
    pub spray: f64,
    pub scan: f64,
}

impl Default for Step {
    fn default() -> Self {
        Self { act: A_PLAY, slice: -1, div_from: 4.0, div_to: 4.0, pitch: 0.0, glide: 0.0, gain: 1.0, pan: 0.0, reverse: false, gate: 0, gate_div: 4, speed: 1.0, prob: 1.0, fx: 0, shape: 0.0, offset: 0.0, filter: 0.0, span: 1, grain: 60.0, spray: 0.15, scan: 0.0 }
    }
}

impl Step {
    pub fn set(&mut self, f: u32, v: f64) {
        if !v.is_finite() { return; }
        match f {
            S_ACT => self.act = v.round().clamp(0.0, A_TIE as f64) as u8,
            S_SLICE => self.slice = v.round().clamp(-1.0, 4095.0) as i32,
            S_DIV_FROM => self.div_from = v.clamp(0.25, 64.0),
            S_DIV_TO => self.div_to = v.clamp(0.25, 64.0),
            S_PITCH => self.pitch = v.clamp(-48.0, 48.0),
            S_GLIDE => self.glide = v.clamp(-48.0, 48.0),
            S_GAIN => self.gain = v.clamp(0.0, 4.0),
            S_PAN => self.pan = v.clamp(-1.0, 1.0),
            S_REVERSE => self.reverse = v > 0.5,
            S_GATE => self.gate = v.max(0.0) as u32,
            S_GATE_DIV => self.gate_div = v.round().clamp(1.0, 16.0) as u32,
            S_SPEED => self.speed = v.clamp(0.125, 8.0),
            S_PROB => self.prob = v.clamp(0.0, 1.0),
            S_FX => self.fx = v.max(0.0) as u32 & 0xF,
            S_SHAPE => self.shape = v.clamp(-1.0, 1.0),
            S_OFFSET => self.offset = v.clamp(0.0, 0.99),
            S_FILTER => self.filter = v.clamp(-1.0, 1.0),
            S_SPAN => self.span = v.round().clamp(1.0, MAX_STEPS as f64) as u32,
            S_GRAIN => self.grain = v.clamp(5.0, 400.0),
            S_SPRAY => self.spray = v.clamp(0.0, 1.0),
            S_SCAN => self.scan = v.clamp(-2.0, 2.0),
            _ => {}
        }
    }
}

/// One effect lane: a Pressing device, switched per step as an insert (crossfaded) or as a throw
/// (its INPUT is gated per step and its output always added, so delays/reverbs ring past the step).
pub struct FxSlot {
    pub kind: i32,
    dev: Option<Box<dyn Device>>,
    pub send: bool,
    pub lane_param: i32,
    pub lane: [f64; MAX_STEPS],
    w: f64,
    w_coef: f64,
}

impl FxSlot {
    fn new(sr: f64) -> Self { Self { kind: -1, dev: None, send: false, lane_param: -1, lane: [f64::NAN; MAX_STEPS], w: 0.0, w_coef: tc_coef(0.004 / 4.6, sr) } }
}

#[derive(Clone, Copy)]
struct Cont { pos: f64, step: Step }

pub struct Slicer {
    sr: f64,
    pub src: [Vec<f32>; 2],
    mono: Vec<f32>,
    pub slices: Vec<usize>,
    pub g: [f64; GLOBALS],
    pub steps: [Step; MAX_STEPS],
    pub fx: Vec<FxSlot>,
    auto_bpm: f64,
    // transport
    n: u64,
    k: u64,
    base_n: u64,
    base_k: u64,
    step_start: u64,
    next_b: u64,
    cur: Step,
    cur_fx: u32,
    ev: [Vec<f32>; 2],
    ev_len: usize,
    ev_pos: usize,
    tail: [Vec<f32>; 2],
    tail_pos: usize,
    tail_len: usize,
    cont: Option<Cont>,
    gate_env: f64,
    rng: Rng,
    tmp: [Vec<f32>; 2],
    fxl: Vec<f32>,
    fxr: Vec<f32>,
    rebase: bool,
}

#[inline(always)]
fn hermite(x: &[f32], pos: f64) -> f32 {
    let i = pos.floor();
    let f = (pos - i) as f32;
    let i = i as i64;
    let n = x.len() as i64;
    let g = |j: i64| if j >= 0 && j < n { x[j as usize] } else { 0.0 };
    let (xm, x0, x1, x2) = (g(i - 1), g(i), g(i + 1), g(i + 2));
    let c1 = 0.5 * (x1 - xm);
    let c2 = xm - 2.5 * x0 + 2.0 * x1 - 0.5 * x2;
    let c3 = 0.5 * (x2 - xm) + 1.5 * (x0 - x1);
    ((c3 * f + c2) * f + c1) * f + x0
}

#[inline(always)]
fn lin(x: &[f32], pos: f64) -> f32 {
    let i = pos.floor();
    let f = (pos - i) as f32;
    let i = i as i64;
    if i < 0 || i + 1 >= x.len() as i64 { return 0.0; }
    let a = x[i as usize];
    a + (x[i as usize + 1] - a) * f
}

/// Tape-style read: position integrates a rate curve (speed and pitch move together).
fn tape(src: &[Vec<f32>; 2], start: f64, out: &mut [Vec<f32>; 2], m: usize, rate: impl Fn(f64) -> f64) -> f64 {
    let mut pos = start;
    let inv = 1.0 / m.max(1) as f64;
    for i in 0..m {
        out[0][i] = hermite(&src[0], pos);
        out[1][i] = hermite(&src[1], pos);
        pos += rate(i as f64 * inv);
    }
    pos
}

/// Transient-locked WSOLA: time and pitch independent. Grains (Hann, 50 % overlap) are read at the
/// pitch ratio; each grain's source position is the nominal (time-rate) position nudged within
/// ±tol to the offset whose waveform best continues the previous grain (normalised cross-
/// correlation, coarse-to-fine). The first grain starts flat — no fade-in — so the slice's attack
/// (which IS the transient: slices start on onsets) comes through untouched.
#[allow(clippy::too_many_arguments)]
fn stretch(src: &[Vec<f32>; 2], mono: &[f32], start: f64, out: &mut [Vec<f32>; 2], m: usize, time_rate: f64, pitch: impl Fn(f64) -> f64, grain: usize) -> f64 {
    let p0 = pitch(0.0);
    let p1 = pitch(1.0);
    if (time_rate - p0).abs() < 1e-9 && (p1 - p0).abs() < 1e-9 {
        return tape(src, start, out, m, |_| p0);
    }
    let l = (grain.max(64) / 2) * 2;
    let h = l / 2;
    for ch in 0..2 { for s in out[ch][..m].iter_mut() { *s = 0.0; } }
    let tol = (l / 4) as i64;
    let mut prev_p = start;
    let mut prev_pr = p0;
    let mut j = 0usize;
    let two_pi = 2.0 * std::f64::consts::PI;
    let mut cbuf: Vec<f64> = Vec::with_capacity(h / 4 + 1);
    loop {
        let o = j * h;
        if o >= m { break; }
        let pr = pitch(o as f64 / m.max(1) as f64);
        let nominal = start + o as f64 * time_rate;
        let p = if j == 0 { start } else {
            let cont = prev_p + h as f64 * prev_pr;
            // The continuation is the same for every candidate: read it once (every 4th sample).
            cbuf.clear();
            let mut yy = 1e-12f64;
            let mut i = 0;
            while i < h { let b = lin(mono, cont + i as f64 * pr) as f64; yy += b * b; cbuf.push(b); i += 4; }
            let ncc = |d: i64| -> f64 {
                let a0 = nominal + d as f64;
                let (mut xy, mut xx) = (0.0f64, 1e-12f64);
                for (q, b) in cbuf.iter().enumerate() {
                    let a = lin(mono, a0 + (q * 4) as f64 * pr) as f64;
                    xy += a * b; xx += a * a;
                }
                xy / (xx * yy).sqrt()
            };
            let mut best = (0i64, f64::MIN);
            let mut d = -tol;
            while d <= tol { let c = ncc(d); if c > best.1 { best = (d, c); } d += 8; }
            let c0 = best.0;
            for d in (c0 - 7)..=(c0 + 7) { if d != c0 { let c = ncc(d); if c > best.1 { best = (d, c); } } }
            (nominal + best.0 as f64).max(0.0)
        };
        let end = (o + l).min(m);
        for i in 0..(end - o) {
            let w = if j == 0 && i < h { 1.0 } else { 0.5 - 0.5 * (two_pi * i as f64 / l as f64).cos() } as f32;
            let s = p + i as f64 * pr;
            out[0][o + i] += hermite(&src[0], s) * w;
            out[1][o + i] += hermite(&src[1], s) * w;
        }
        prev_p = p;
        prev_pr = pr;
        j += 1;
    }
    start + m as f64 * time_rate
}

/// Granular freeze/scan: Hann grains at 4× overlap around a moving centre, sprayed in position,
/// alternately panned for width.
#[allow(clippy::too_many_arguments)]
fn granular(src: &[Vec<f32>; 2], center: f64, out: &mut [Vec<f32>; 2], m: usize, grain: usize, spray: f64, scan: f64, pitch: f64, rng: &mut Rng) {
    for ch in 0..2 { for s in out[ch][..m].iter_mut() { *s = 0.0; } }
    let l = grain.max(32);
    let hop = (l / 4).max(1);
    let norm = 0.5f32; // Hann at 4× overlap sums to 2
    let two_pi = 2.0 * std::f64::consts::PI;
    let mut j: i64 = -3; // grains already running at t = 0, so the freeze starts full
    loop {
        let o = j * hop as i64;
        if o >= m as i64 { break; }
        let c = center + o.max(0) as f64 * scan + rng.next() * spray;
        // Alternate grains lean left / right; the pair averages back to unity.
        let (gl, gr) = if j & 1 == 0 { (1.25f32, 0.75f32) } else { (0.75f32, 1.25f32) };
        for i in 0..l {
            let t = o + i as i64;
            if t < 0 { continue; }
            if t >= m as i64 { break; }
            let w = (0.5 - 0.5 * (two_pi * i as f64 / l as f64).cos()) as f32 * norm;
            let s = c.max(0.0) + i as f64 * pitch;
            out[0][t as usize] += hermite(&src[0], s) * w * gl;
            out[1][t as usize] += hermite(&src[1], s) * w * gr;
        }
        j += 1;
    }
}

impl Slicer {
    pub fn new(sr: f64) -> Self {
        let sr = sr.max(8000.0);
        Self {
            sr,
            src: [Vec::new(), Vec::new()],
            mono: Vec::new(),
            slices: vec![0],
            g: DEFAULT_G,
            steps: [Step::default(); MAX_STEPS],
            fx: (0..FX_SLOTS).map(|_| FxSlot::new(sr)).collect(),
            auto_bpm: 120.0,
            n: 0, k: 0, base_n: 0, base_k: 0, step_start: 0, next_b: 0,
            cur: Step::default(), cur_fx: 0,
            ev: [Vec::new(), Vec::new()], ev_len: 0, ev_pos: 0,
            tail: [Vec::new(), Vec::new()], tail_pos: 0, tail_len: 0,
            cont: None, gate_env: 1.0, rng: Rng(0x9E37_79B9),
            tmp: [Vec::new(), Vec::new()],
            fxl: vec![0.0; 1024], fxr: vec![0.0; 1024],
            rebase: false,
        }
    }

    pub fn sample_rate(&self) -> f64 { self.sr }
    pub fn len(&self) -> usize { self.src[0].len() }
    pub fn is_empty(&self) -> bool { self.src[0].is_empty() }

    // ── Loading & analysis ──────────────────────────────────────────────────
    pub fn load(&mut self, l: &[f32], r: &[f32]) {
        self.src = [l.to_vec(), r.to_vec()];
        self.analyze();
        self.reset();
    }

    pub fn load_begin(&mut self, frames: usize, channels: usize) {
        self.src = [vec![0.0; frames], vec![0.0; frames]];
        let _ = channels;
    }

    pub fn load_write(&mut self, ch: usize, offset: usize, data: &[f32]) {
        let n = self.src[0].len();
        if offset >= n { return; }
        let m = data.len().min(n - offset);
        if ch == 0 || ch == 2 { self.src[0][offset..offset + m].copy_from_slice(&data[..m]); }
        if ch == 1 || ch == 2 { self.src[1][offset..offset + m].copy_from_slice(&data[..m]); }
    }

    /// Mono files arrive as channel 0 only: copy it across when the right side never got written.
    pub fn load_end(&mut self, channels: usize) {
        if channels < 2 { self.src[1] = self.src[0].clone(); }
        self.analyze();
        self.reset();
    }

    /// Tempo of the source: the set one, else the bar count that lands between 88 and 180 BPM.
    pub fn src_bpm(&self) -> f64 { if self.g[G_SRC_BPM] > 1.0 { self.g[G_SRC_BPM] } else { self.auto_bpm } }

    fn guess_bpm(&self) -> f64 {
        let secs = self.len() as f64 / self.sr;
        if secs <= 0.05 { return self.g[G_BPM]; }
        if self.g[G_LOOP_BARS] > 0.0 { return self.g[G_LOOP_BARS] * 240.0 / secs; }
        for bars in [1.0, 2.0, 4.0, 8.0, 16.0, 0.5, 0.25] {
            let bpm = bars * 240.0 / secs;
            if (88.0..180.0).contains(&bpm) { return bpm; }
        }
        self.g[G_BPM]
    }

    pub fn analyze(&mut self) {
        let n = self.len();
        self.mono = (0..n).map(|i| 0.5 * (self.src[0][i] + self.src[1][i])).collect();
        self.auto_bpm = self.guess_bpm();
        self.slices = if self.g[G_SLICE_MODE] > 0.5 {
            let grid = self.g[G_GRID].round().clamp(1.0, 256.0) as usize;
            (0..grid).map(|i| i * n / grid).collect()
        } else {
            self.detect()
        };
        if self.slices.is_empty() || self.slices[0] != 0 { self.slices.insert(0, 0); }
    }

    /// Multi-band log-energy flux onset detector with an adaptive threshold, refined to the sample:
    /// the attack is where the waveform first reaches 15 % of the hit's local peak, backed off to
    /// the preceding zero crossing (≤ 1 ms) so a slice never starts mid-cycle.
    fn detect(&self) -> Vec<usize> {
        let x = &self.mono;
        let n = x.len();
        let sr = self.sr;
        let hop = ((sr / 375.0).round() as usize).max(32);
        let frames = n / hop;
        if frames < 3 { return vec![0]; }
        let a_lo = 1.0 - (-2.0 * std::f64::consts::PI * 180.0 / sr).exp();
        let a_hi = 1.0 - (-2.0 * std::f64::consts::PI * 2500.0 / sr).exp();
        // Band power followers (squared, one-pole), sampled once per hop. Per-hop raw energy of a
        // low sine swings with its phase (a 55 Hz cycle spans seven hops), which reads as onsets
        // inside every kick tail; the followers' time constants are about a cycle of each band.
        let k_lo = 1.0 - (-1.0 / (0.012 * sr)).exp();
        let k_mid = 1.0 - (-1.0 / (0.004 * sr)).exp();
        let k_hi = 1.0 - (-1.0 / (0.0015 * sr)).exp();
        let (mut lo, mut hi_lp) = (0.0f64, 0.0f64);
        let mut env = [0.0f64; 3];
        let mut e = vec![[0.0f64; 3]; frames];
        for (f, ef) in e.iter_mut().enumerate() {
            for i in f * hop..(f + 1) * hop {
                let s = x[i] as f64;
                lo += a_lo * (s - lo);
                hi_lp += a_hi * (s - hi_lp);
                let hi = s - hi_lp;
                let mid = hi_lp - lo;
                env[0] += k_lo * (lo * lo - env[0]);
                env[1] += k_mid * (mid * mid - env[1]);
                env[2] += k_hi * (hi * hi - env[2]);
            }
            *ef = [env[0] * hop as f64, env[1] * hop as f64, env[2] * hop as f64];
        }
        let floor = 1e-7 * hop as f64;
        let w = [1.0, 0.8, 1.3];
        let le: Vec<[f64; 3]> = e.iter().map(|b| [0, 1, 2].map(|k| 10.0 * (b[k] + floor).log10())).collect();
        let mut odf = vec![0.0f64; frames];
        for f in 1..frames {
            let mut s = 0.0;
            for k in 0..3 {
                let prev = if f >= 2 { le[f - 1][k].max(le[f - 2][k] - 1.5) } else { le[f - 1][k] };
                s += w[k] * (le[f][k] - prev).max(0.0);
            }
            odf[f] = s;
        }
        let sens = self.g[G_SENS].clamp(0.0, 1.0);
        let delta = 14.0 - 11.0 * sens; // dB of summed flux above the local mean
        let min_gap = ((self.g[G_MIN_SLICE_MS].clamp(10.0, 2000.0) / 1000.0) * sr) as usize;
        let mut out: Vec<usize> = vec![0];
        let peak_all = x.iter().fold(0.0f32, |a, s| a.max(s.abs())).max(1e-6);
        for f in 2..frames.saturating_sub(1) {
            let lo_i = f.saturating_sub(10);
            let hi_i = (f + 4).min(frames - 1);
            let mean = odf[lo_i..=hi_i].iter().sum::<f64>() / (hi_i - lo_i + 1) as f64;
            let v = odf[f];
            if v < mean * 1.5 + delta * 0.5 || v < delta { continue; }
            if v < odf[f - 1] || v < odf[f + 1] || (f >= 2 && v < odf[f - 2]) { continue; }
            // Refine to the sample.
            let s0 = (f * hop).saturating_sub(2 * hop);
            let s1 = ((f + 3) * hop).min(n);
            let pk = x[s0..s1].iter().fold(0.0f32, |a, s| a.max(s.abs()));
            if pk < peak_all * 0.02 { continue; }
            let thr = pk * 0.15;
            let mut at = match x[s0..s1].iter().position(|s| s.abs() >= thr) { Some(p) => s0 + p, None => continue };
            let lim = at.saturating_sub((0.001 * sr) as usize);
            while at > lim && at > 0 && (x[at - 1] * x[at] > 0.0) && x[at - 1].abs() > 1e-6 { at -= 1; }
            if at < *out.last().unwrap() + min_gap { continue; }
            out.push(at);
        }
        out
    }

    /// Replace the slice points (manual mode); they're sorted and clipped to the buffer.
    pub fn set_slices(&mut self, pts: &[usize]) {
        let n = self.len();
        let mut v: Vec<usize> = pts.iter().copied().filter(|&p| p < n.max(1)).collect();
        v.sort_unstable();
        v.dedup();
        if v.first() != Some(&0) { v.insert(0, 0); }
        self.slices = v;
    }

    // ── Program ─────────────────────────────────────────────────────────────
    pub fn set_global(&mut self, i: usize, v: f64) {
        if i >= GLOBALS || !v.is_finite() { return; }
        let v = match i {
            G_BPM => v.clamp(20.0, 400.0),
            G_SRC_BPM => v.clamp(0.0, 400.0),
            G_SPB => v.round().clamp(1.0, 16.0),
            G_LEN => v.round().clamp(1.0, MAX_STEPS as f64),
            G_SWING => v.clamp(0.0, 0.5),
            G_GAIN => v.clamp(0.0, 4.0),
            G_WIDTH => v.clamp(0.0, 2.0),
            G_GRAIN_MS => v.clamp(10.0, 200.0),
            _ => v,
        };
        if (i == G_BPM || i == G_SPB) && self.g[i] != v { self.rebase = true; }
        self.g[i] = v;
        if i == G_SEED { self.rng = Rng((v as u32).wrapping_mul(2_654_435_761).max(1)); }
        if i == G_BPM { for s in self.fx.iter_mut() { if let Some(d) = s.dev.as_mut() { d.set_tempo(v); } } }
        if i == G_LOOP_BARS { self.auto_bpm = self.guess_bpm(); }
    }

    pub fn set_step(&mut self, step: usize, field: u32, v: f64) {
        if step < MAX_STEPS { self.steps[step].set(field, v); }
    }

    pub fn clear_program(&mut self) {
        self.steps = [Step::default(); MAX_STEPS];
        for s in self.fx.iter_mut() { s.lane = [f64::NAN; MAX_STEPS]; }
    }

    pub fn set_fx(&mut self, slot: usize, kind: i32, send: bool) {
        let Some(s) = self.fx.get_mut(slot) else { return };
        s.send = send;
        if s.kind == kind && s.dev.is_some() { return; }
        s.kind = kind;
        s.dev = if kind >= 0 { crate::create(kind as u32, self.sr) } else { None };
        if let Some(d) = s.dev.as_mut() { d.set_tempo(self.g[G_BPM]); }
        s.lane_param = -1;
    }

    pub fn set_fx_param(&mut self, slot: usize, idx: usize, v: f64) {
        if let Some(d) = self.fx.get_mut(slot).and_then(|s| s.dev.as_mut()) { d.set_param(idx, v); }
    }

    pub fn set_fx_lane(&mut self, slot: usize, param: i32, step: usize, v: f64) {
        if let Some(s) = self.fx.get_mut(slot) {
            s.lane_param = param;
            if step < MAX_STEPS { s.lane[step] = v; }
        }
    }

    // ── Transport ───────────────────────────────────────────────────────────
    fn step_len_f(&self) -> f64 { 60.0 / self.g[G_BPM] / self.g[G_SPB] * self.sr }

    fn boundary(&self, k: u64) -> u64 {
        let l = self.step_len_f();
        let rel = (k - self.base_k) as f64;
        let swing = if k & 1 == 1 { (self.g[G_SWING] * l).round() as u64 } else { 0 };
        self.base_n + (rel * l).round() as u64 + swing
    }

    pub fn reset(&mut self) {
        self.n = 0; self.k = 0; self.base_n = 0; self.base_k = 0; self.next_b = 0; self.step_start = 0;
        self.ev_len = 0; self.ev_pos = 0; self.tail_len = 0; self.tail_pos = 0; self.cont = None;
        self.gate_env = 1.0; self.cur = Step::default(); self.cur_fx = 0; self.rebase = false;
        self.rng = Rng((self.g[G_SEED] as u32).wrapping_mul(2_654_435_761).max(1));
        for s in self.fx.iter_mut() { s.w = 0.0; if s.kind >= 0 { s.dev = crate::create(s.kind as u32, self.sr); if let Some(d) = s.dev.as_mut() { d.set_tempo(self.g[G_BPM]); } } }
    }

    /// Frames from the pattern origin to the start of step `steps` (the length of a bounce).
    pub fn frames_for(&self, steps: u64) -> u64 { (steps as f64 * self.step_len_f()).round() as u64 }

    fn xf(&self) -> usize { (0.003 * self.sr) as usize }

    fn src_step(&self) -> f64 { 60.0 / self.src_bpm() / self.g[G_SPB] * self.sr }

    fn time_factor(&self, st: &Step) -> f64 {
        let tempo = self.g[G_BPM] / self.src_bpm();
        let tm = match self.g[G_TIME_MODE].round() as i32 { 1 => 0.5, 2 => 2.0, _ => 1.0 };
        tempo * st.speed * tm
    }

    fn pick_slice(&mut self, st: &Step, idx: usize, shuffle: bool) -> (f64, f64) {
        let n = self.len();
        let cnt = self.slices.len().max(1);
        let slice_len = |i: usize, s: &Vec<usize>| -> f64 { let a = s[i]; let b = if i + 1 < s.len() { s[i + 1] } else { n }; (b - a) as f64 };
        let (i, start) = if shuffle {
            let i = ((self.rng.next() * 0.5 + 0.5) * cnt as f64) as usize % cnt;
            (i, self.slices[i] as f64)
        } else if st.slice >= 0 {
            let i = st.slice as usize % cnt;
            (i, self.slices[i] as f64)
        } else {
            // Follow the grid: where this step falls in the source, snapped to a transient within 25 ms.
            let pos = (idx as f64 * self.src_step()) % (n.max(1) as f64);
            let snap = 0.025 * self.sr;
            let (bi, bd) = self.slices.iter().enumerate().map(|(i, &s)| (i, (s as f64 - pos).abs())).fold((0, f64::MAX), |a, b| if b.1 < a.1 { b } else { a });
            if bd <= snap { (bi, self.slices[bi] as f64) } else {
                let i = self.slices.iter().rposition(|&s| (s as f64) <= pos).unwrap_or(0);
                return (pos, slice_len(i, &self.slices) - (pos - self.slices[i] as f64));
            }
        };
        let sl = slice_len(i, &self.slices);
        (start + st.offset * sl, sl * (1.0 - st.offset))
    }

    fn ensure(buf: &mut [Vec<f32>; 2], m: usize) {
        for b in buf.iter_mut() { if b.len() < m { b.resize(m, 0.0); } }
    }

    /// Render a whole event (m output frames) for one step into `self.ev`.
    fn render_event(&mut self, st: Step, idx: usize, m: usize, cont_from: Option<f64>) {
        Self::ensure(&mut self.ev, m);
        Self::ensure(&mut self.tmp, m);
        let sr = self.sr;
        let tf = self.time_factor(&st);
        let stretch_mode = self.g[G_WARP] > 0.5;
        let grain = (self.g[G_GRAIN_MS] / 1000.0 * sr) as usize;
        let (start, _slen) = match cont_from { Some(p) => (p, 0.0), None => self.pick_slice(&st, idx, st.act == A_SHUFFLE) };
        let pr0 = st.pitch;
        let gl = st.glide;
        let mut end_pos = None;
        let src = &self.src;
        let mono = &self.mono;
        let out = &mut self.ev;
        match st.act {
            A_REPEAT => {
                let beat = 60.0 / self.g[G_BPM] * sr;
                let (lf, lt) = (st.div_from.ln(), st.div_to.ln());
                let fade = ((0.0012 * sr) as usize).max(8);
                let mut t0 = 0usize;
                let mut rep = 0usize;
                while t0 < m {
                    let frac = t0 as f64 / m as f64;
                    let div = (lf + (lt - lf) * frac).exp();
                    let seg = ((beat / div).round() as usize).max(16).min(m - t0);
                    let semis = pr0 + gl * frac;
                    let pr = 2f64.powf(semis / 12.0);
                    let mut o2 = [std::mem::take(&mut self.tmp[0]), std::mem::take(&mut self.tmp[1])];
                    if stretch_mode { stretch(src, mono, start, &mut o2, seg, tf, |_| pr, grain); } else { tape(src, start, &mut o2, seg, |_| tf * pr); }
                    if st.reverse { o2[0][..seg].reverse(); o2[1][..seg].reverse(); }
                    let amp = (1.0 + st.shape * (2.0 * frac - 1.0)).clamp(0.0, 2.0) as f32;
                    for i in 0..seg {
                        let fi = if rep == 0 && i < fade { 1.0 } else if i < fade { (i + 1) as f32 / fade as f32 } else { 1.0 };
                        let fo = if seg - i <= fade { (seg - i) as f32 / fade as f32 } else { 1.0 };
                        let gfade = fi.min(fo) * amp;
                        out[0][t0 + i] = o2[0][i] * gfade;
                        out[1][t0 + i] = o2[1][i] * gfade;
                    }
                    self.tmp = o2;
                    t0 += seg;
                    rep += 1;
                }
            }
            A_TAPE_STOP | A_TAPE_START => {
                let stop = st.act == A_TAPE_STOP;
                let base = tf * 2f64.powf(pr0 / 12.0);
                tape(src, start, out, m, |t| if stop { base * (1.0 - t).max(0.0).powf(1.6) } else { base * t.powf(1.6) });
                let fl = (m / 10).max(1);
                for i in 0..m {
                    let g = if stop { if m - i <= fl { (m - i) as f32 / fl as f32 } else { 1.0 } } else if i < fl / 2 { i as f32 / (fl / 2).max(1) as f32 } else { 1.0 };
                    out[0][i] *= g; out[1][i] *= g;
                }
            }
            A_GLIDE => {
                end_pos = Some(tape(src, start, out, m, |t| tf * 2f64.powf((pr0 + gl * t) / 12.0)));
            }
            A_FREEZE => {
                let g = (st.grain / 1000.0 * sr) as usize;
                granular(src, start, out, m, g, st.spray * 0.12 * sr, st.scan * tf, 2f64.powf(pr0 / 12.0), &mut self.rng);
            }
            A_REST => { for ch in 0..2 { for s in out[ch][..m].iter_mut() { *s = 0.0; } } }
            _ => {
                // PLAY, SHUFFLE, REVERSE (and ties continuing a play).
                let e = if stretch_mode {
                    stretch(src, mono, start, out, m, tf, |t| 2f64.powf((pr0 + gl * t) / 12.0), grain)
                } else {
                    tape(src, start, out, m, |t| tf * 2f64.powf((pr0 + gl * t) / 12.0))
                };
                if st.reverse || st.act == A_REVERSE { out[0][..m].reverse(); out[1][..m].reverse(); } else { end_pos = Some(e); }
            }
        }
        // Filter sweep across the event.
        if st.filter.abs() > 0.01 {
            let mut f = Svf::default();
            let lp = st.filter < 0.0;
            let amt = st.filter.abs();
            let mut i = 0;
            while i < m {
                let t = i as f64 / m as f64;
                let fc = if lp { 18000.0 * (120.0f64 / 18000.0).powf(amt * t) } else { 20.0 * (8000.0f64 / 20.0).powf(amt * t) };
                f.set(if lp { Mode::Lp } else { Mode::Hp }, fc, 1.1, 0.0, sr);
                let e = (i + 32).min(m);
                for j in i..e {
                    out[0][j] = f.tick(0, out[0][j] as f64) as f32;
                    out[1][j] = f.tick(1, out[1][j] as f64) as f32;
                }
                i = e;
            }
        }
        // Gain, pan (equal-power balance), and a 1 ms fade-in unless this continues a tie.
        let (pl, prr) = { let x = (st.pan.clamp(-1.0, 1.0) + 1.0) * std::f64::consts::FRAC_PI_4; ((x.cos() * std::f64::consts::SQRT_2) as f32, (x.sin() * std::f64::consts::SQRT_2) as f32) };
        let g = st.gain as f32;
        let fin = if cont_from.is_some() || st.act == A_TAPE_START || st.act == A_REPEAT { 0 } else { ((0.001 * sr) as usize).max(1) };
        for i in 0..m {
            let f = if i < fin { (i + 1) as f32 / fin as f32 } else { 1.0 };
            out[0][i] *= g * pl.min(1.0) * f;
            out[1][i] *= g * prr.min(1.0) * f;
        }
        self.ev_len = m;
        self.ev_pos = 0;
        let xf = self.xf();
        self.cont = end_pos.map(|e| Cont { pos: e - xf as f64 * tf * 2f64.powf((pr0 + gl) / 12.0), step: Step { act: A_PLAY, glide: 0.0, pitch: pr0 + gl, ..st } });
    }

    /// Move what's left of the playing event (≤ 3 ms) into the tail with a fade-out.
    fn cut_to_tail(&mut self) {
        let xf = self.xf();
        let left = self.ev_len.saturating_sub(self.ev_pos).min(xf);
        Self::ensure(&mut self.tail, xf.max(1));
        for i in 0..left {
            let g = 1.0 - i as f32 / left as f32;
            self.tail[0][i] = self.ev[0][self.ev_pos + i] * g;
            self.tail[1][i] = self.ev[1][self.ev_pos + i] * g;
        }
        self.tail_len = left;
        self.tail_pos = 0;
        self.ev_len = 0;
        self.ev_pos = 0;
    }

    fn begin_step(&mut self) {
        if self.rebase { self.base_n = self.n; self.base_k = self.k; self.rebase = false; }
        let len = self.g[G_LEN].round().clamp(1.0, MAX_STEPS as f64) as u64;
        let idx = (self.k % len) as usize;
        let st = self.steps[idx];
        let b0 = self.boundary(self.k);
        let b1 = self.boundary(self.k + 1);
        self.step_start = self.n;
        self.next_b = self.n + (b1 - b0).max(1);
        let fires = st.prob >= 1.0 || (self.rng.next() * 0.5 + 0.5) < st.prob;
        for s in self.fx.iter_mut() {
            let v = s.lane[idx];
            if v.is_finite() && s.lane_param >= 0 { if let Some(d) = s.dev.as_mut() { d.set_param(s.lane_param as usize, v); } }
        }
        self.cur_fx = st.fx;
        let xf = self.xf();
        if !fires || st.act == A_TIE {
            if self.ev_pos + xf < self.ev_len { /* the event keeps playing */ }
            else if let Some(c) = self.cont {
                let m = (b1 - b0) as usize + xf;
                self.render_event(c.step, idx, m, Some(c.pos));
            } else {
                self.cut_to_tail();
            }
        } else {
            self.cut_to_tail();
            self.cur = st;
            if st.act != A_REST {
                let span = st.span.max(1) as u64;
                let m = (self.boundary(self.k + span) - b0) as usize + xf;
                self.render_event(st, idx, m, None);
            } else {
                self.cont = None;
            }
        }
        self.k += 1;
    }

    /// Render `frames` of the program into l/r (overwrites).
    pub fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let frames = l.len().min(r.len());
        if self.is_empty() { l.fill(0.0); r.fill(0.0); return; }
        let gate_coef = tc_coef(0.0007, self.sr);
        let gain = self.g[G_GAIN] as f32;
        let width = self.g[G_WIDTH] as f32;
        let mut i = 0;
        while i < frames {
            if self.n >= self.next_b { self.begin_step(); }
            let seg = ((self.next_b - self.n) as usize).min(frames - i);
            let step_len = (self.next_b - self.step_start).max(1) as f64;
            let gd = self.cur.gate_div.max(1) as f64;
            let gate = self.cur.gate;
            for j in 0..seg {
                let (mut a, mut b) = (0.0f32, 0.0f32);
                if self.ev_pos < self.ev_len { a = self.ev[0][self.ev_pos]; b = self.ev[1][self.ev_pos]; self.ev_pos += 1; }
                if self.tail_pos < self.tail_len { a += self.tail[0][self.tail_pos]; b += self.tail[1][self.tail_pos]; self.tail_pos += 1; }
                let target = if gate == 0 { 1.0 } else {
                    let sub = (((self.n + j as u64 - self.step_start) as f64 / step_len) * gd) as u32;
                    if (gate >> sub.min(31)) & 1 == 1 { 1.0 } else { 0.0 }
                };
                self.gate_env = target + (self.gate_env - target) * gate_coef;
                let ge = self.gate_env as f32;
                let (a, b) = (a * ge, b * ge);
                let mid = 0.5 * (a + b);
                let side = 0.5 * (a - b) * width;
                l[i + j] = (mid + side) * gain;
                r[i + j] = (mid - side) * gain;
            }
            // Effect lanes over this segment (segments never straddle a step boundary).
            let mut o = 0;
            while o < seg {
                let n = (seg - o).min(self.fxl.len());
                for (si, s) in self.fx.iter_mut().enumerate() {
                    let Some(d) = s.dev.as_mut() else { continue };
                    let on = (self.cur_fx >> si) & 1 == 1;
                    let target = if on { 1.0 } else { 0.0 };
                    let (dl, dr) = (&mut l[i + o..i + o + n], &mut r[i + o..i + o + n]);
                    if s.send {
                        let mut w = s.w;
                        for t in 0..n { w = target + (w - target) * s.w_coef; self.fxl[t] = dl[t] * w as f32; self.fxr[t] = dr[t] * w as f32; }
                        s.w = w;
                        d.process(&mut self.fxl[..n], &mut self.fxr[..n]);
                        for t in 0..n { dl[t] += self.fxl[t]; dr[t] += self.fxr[t]; }
                    } else {
                        self.fxl[..n].copy_from_slice(dl);
                        self.fxr[..n].copy_from_slice(dr);
                        d.process(&mut self.fxl[..n], &mut self.fxr[..n]);
                        let mut w = s.w;
                        for t in 0..n {
                            w = target + (w - target) * s.w_coef;
                            let wf = w as f32;
                            dl[t] += (self.fxl[t] - dl[t]) * wf;
                            dr[t] += (self.fxr[t] - dr[t]) * wf;
                        }
                        s.w = w;
                    }
                }
                o += n;
            }
            for s in l[i..i + seg].iter_mut().chain(r[i..i + seg].iter_mut()) { if !s.is_finite() { *s = 0.0; } }
            self.n += seg as u64;
            i += seg;
        }
    }

    /// Render `steps` steps from the top (plus a tail for ringing throws) into new buffers.
    pub fn bounce(&mut self, steps: u64, tail_ms: f64) -> [Vec<f32>; 2] {
        self.reset();
        let total = (self.frames_for(steps) + (tail_ms.max(0.0) / 1000.0 * self.sr) as u64) as usize;
        let mut out = [vec![0.0f32; total], vec![0.0f32; total]];
        let mut o = 0;
        while o < total {
            let n = (total - o).min(1024);
            let (a, b) = out.split_at_mut(1);
            self.process(&mut a[0][o..o + n], &mut b[0][o..o + n]);
            o += n;
        }
        self.reset();
        out
    }

    /// Resample: bounce the program, make the bounce the new source (at the host tempo), re-chop it.
    pub fn resample(&mut self, steps: u64) -> usize {
        let out = self.bounce(steps, 0.0);
        let n = out[0].len();
        self.src = out;
        self.g[G_SRC_BPM] = self.g[G_BPM];
        self.analyze();
        self.reset();
        n
    }
}

// ═══ Flat ABI ══════════════════════════════════════════════════════════════════
// Slicers live in their own table, next to the device table, and share its fx_buf channel buffers.

static mut SLICERS: Vec<Option<Box<Slicer>>> = Vec::new();

fn slicers() -> &'static mut Vec<Option<Box<Slicer>>> { unsafe { &mut *(&raw mut SLICERS) } }

fn sl(h: u32) -> Option<&'static mut Box<Slicer>> { slicers().get_mut((h as usize).wrapping_sub(1)).and_then(|s| s.as_mut()) }

#[unsafe(no_mangle)]
pub extern "C" fn sl_create(sample_rate: f32) -> u32 {
    let s = Box::new(Slicer::new(sample_rate as f64));
    let t = slicers();
    if let Some(i) = t.iter().position(|d| d.is_none()) { t[i] = Some(s); return i as u32 + 1; }
    t.push(Some(s));
    t.len() as u32
}

#[unsafe(no_mangle)]
pub extern "C" fn sl_destroy(h: u32) { if let Some(slot) = slicers().get_mut((h as usize).wrapping_sub(1)) { *slot = None; } }

/// Source upload: begin with frames/channels, write channel slices through fx_buf(0) (≤ fx_max_block
/// each; channel 2 = both), then end — that runs the analysis.
#[unsafe(no_mangle)]
pub extern "C" fn sl_load_begin(h: u32, frames: u32, channels: u32) { if let Some(s) = sl(h) { s.load_begin(frames as usize, channels as usize); } }

#[unsafe(no_mangle)]
pub extern "C" fn sl_load_write(h: u32, ch: u32, offset: u32, n: u32) {
    let n = (n as usize).min(crate::MAX_BLOCK);
    let buf = unsafe { std::slice::from_raw_parts(crate::fx_buf(0), n) };
    if let Some(s) = sl(h) { s.load_write(ch as usize, offset as usize, buf); }
}

#[unsafe(no_mangle)]
pub extern "C" fn sl_load_end(h: u32, channels: u32) { if let Some(s) = sl(h) { s.load_end(channels as usize); } }

#[unsafe(no_mangle)]
pub extern "C" fn sl_set(h: u32, i: u32, v: f32) { if let Some(s) = sl(h) { s.set_global(i as usize, v as f64); } }

#[unsafe(no_mangle)]
pub extern "C" fn sl_step(h: u32, step: u32, field: u32, v: f32) { if let Some(s) = sl(h) { s.set_step(step as usize, field, v as f64); } }

#[unsafe(no_mangle)]
pub extern "C" fn sl_clear(h: u32) { if let Some(s) = sl(h) { s.clear_program(); } }

#[unsafe(no_mangle)]
pub extern "C" fn sl_fx(h: u32, slot: u32, kind: i32, send: u32) { if let Some(s) = sl(h) { s.set_fx(slot as usize, kind, send != 0); } }

#[unsafe(no_mangle)]
pub extern "C" fn sl_fx_param(h: u32, slot: u32, idx: u32, v: f32) { if let Some(s) = sl(h) { s.set_fx_param(slot as usize, idx as usize, v as f64); } }

#[unsafe(no_mangle)]
pub extern "C" fn sl_fx_lane(h: u32, slot: u32, param: i32, step: u32, v: f32) { if let Some(s) = sl(h) { s.set_fx_lane(slot as usize, param, step as usize, v as f64); } }

#[unsafe(no_mangle)]
pub extern "C" fn sl_analyze(h: u32) { if let Some(s) = sl(h) { s.analyze(); s.reset(); } }

#[unsafe(no_mangle)]
pub extern "C" fn sl_reset(h: u32) { if let Some(s) = sl(h) { s.reset(); } }

#[unsafe(no_mangle)]
pub extern "C" fn sl_slice_count(h: u32) -> u32 { sl(h).map(|s| s.slices.len() as u32).unwrap_or(0) }

#[unsafe(no_mangle)]
pub extern "C" fn sl_slice_pos(h: u32, i: u32) -> u32 { sl(h).and_then(|s| s.slices.get(i as usize).copied()).unwrap_or(0) as u32 }

/// Manual slice points: pass `count` frame positions through fx_buf(0) as f32.
#[unsafe(no_mangle)]
pub extern "C" fn sl_set_slices(h: u32, count: u32) {
    let n = (count as usize).min(crate::MAX_BLOCK);
    let buf = unsafe { std::slice::from_raw_parts(crate::fx_buf(0), n) };
    let pts: Vec<usize> = buf.iter().map(|v| v.max(0.0) as usize).collect();
    if let Some(s) = sl(h) { s.set_slices(&pts); }
}

#[unsafe(no_mangle)]
pub extern "C" fn sl_src_bpm(h: u32) -> f32 { sl(h).map(|s| s.src_bpm() as f32).unwrap_or(0.0) }

#[unsafe(no_mangle)]
pub extern "C" fn sl_frames_for(h: u32, steps: u32) -> u32 { sl(h).map(|s| s.frames_for(steps as u64) as u32).unwrap_or(0) }

/// Render `frames` (≤ fx_max_block) of the program into fx_buf(0/1).
#[unsafe(no_mangle)]
pub extern "C" fn sl_process(h: u32, frames: u32) {
    let n = (frames as usize).min(crate::MAX_BLOCK);
    let (l, r) = unsafe { (std::slice::from_raw_parts_mut(crate::fx_buf(0), n), std::slice::from_raw_parts_mut(crate::fx_buf(1), n)) };
    match sl(h) { Some(s) => s.process(l, r), None => { l.fill(0.0); r.fill(0.0); } }
}

/// Bounce `steps` and re-chop the result as the new source; returns its length in frames.
#[unsafe(no_mangle)]
pub extern "C" fn sl_resample(h: u32, steps: u32) -> u32 { sl(h).map(|s| s.resample(steps as u64) as u32).unwrap_or(0) }

#[unsafe(no_mangle)]
pub extern "C" fn sl_len(h: u32) -> u32 { sl(h).map(|s| s.len() as u32).unwrap_or(0) }
