//! The core modules. Each one is small on purpose: an ensemble gets its character from how
//! modules are patched, not from any one of them.
//!
//! Contract (see graph.rs): `update` runs at control rate (every absolute multiple of Q samples,
//! and when a voice starts) with the module's parameters; `process` runs on a segment of
//! `n ≤ Q` samples. Inputs arrive already summed (cables × amount, or the port default).
//! Signal conventions: audio ±1; pitch in MIDI semitones (60 = C4); gates 0/1; envelopes 0..1;
//! LFOs −1..1. Modulation inputs are in the unit of the parameter they offset (semitones for
//! pitch and cutoff, dB for drive, ms for delay time).

use crate::kinds::*;
use crate::{mtof, Buf, Ctx, Q};
use core::f32::consts::{PI, TAU};

pub trait Module {
    fn update(&mut self, _x: &Ctx, _p: &[f32]) {}
    fn process(&mut self, x: &Ctx, ins: &[Buf], outs: &mut [Buf], n: usize);
    /// A voice (re)starts: clear state.
    fn reset(&mut self) {}
    /// False while the module still sounds after its gate closed (envelope release).
    fn idle(&self) -> bool { true }
    /// Bit i set = input i has a cable.
    fn set_connected(&mut self, _mask: u32) {}
}

pub fn create(kind: u32, sr: f32, seed: u32) -> Option<Box<dyn Module>> {
    Some(match kind {
        OUT => Box::new(Nothing),
        NOTE_IN => Box::new(NoteIn::default()),
        AUDIO_IN => Box::new(AudioIn::default()),
        OSC => Box::new(Osc::default()),
        FM_OP => Box::new(FmOp::default()),
        NOISE => Box::new(Noise::new(seed)),
        FILTER => Box::new(Filter::default()),
        ENV => Box::new(Env::default()),
        LFO => Box::new(Lfo::new(seed)),
        AMP => Box::new(Amp::default()),
        MIXER => Box::new(Mixer::default()),
        MATH => Box::new(Math::default()),
        CONST => Box::new(Const::default()),
        STEP_SEQ => Box::new(StepSeq::default()),
        SHAPER => Box::new(Shaper::default()),
        DELAY => Box::new(Delay::new(sr)),
        REVERB => Box::new(Reverb::new(sr)),
        COMP => Box::new(Comp::default()),
        FOLLOWER => Box::new(Follower::default()),
        SLEW => Box::new(Slew::default()),
        PAN => Box::new(Pan::default()),
        _ => return None,
    })
}

#[inline]
fn flush(x: f32) -> f32 {
    if x.abs() < 1e-20 { 0.0 } else { x }
}

/// One-pole coefficient for a time constant in milliseconds.
#[inline]
fn coef_ms(ms: f32, sr: f32) -> f32 {
    let n = (ms.max(0.01) * 0.001 * sr).max(1.0);
    (-1.0 / n).exp()
}

#[inline]
fn db(x: f32) -> f32 {
    (x * (core::f32::consts::LN_10 / 20.0)).exp()
}

/// xorshift32 → −1..1
#[inline]
fn rnd(s: &mut u32) -> f32 {
    *s ^= *s << 13;
    *s ^= *s >> 17;
    *s ^= *s << 5;
    (*s as f32 / u32::MAX as f32) * 2.0 - 1.0
}

struct Nothing;
impl Module for Nothing {
    fn process(&mut self, _: &Ctx, _: &[Buf], _: &mut [Buf], _: usize) {}
}

// ── sources ─────────────────────────────────────────────────────────────────

#[derive(Default)]
struct NoteIn { bend_range: f32 }
impl Module for NoteIn {
    fn update(&mut self, _: &Ctx, p: &[f32]) { self.bend_range = p[0]; }
    fn process(&mut self, x: &Ctx, _: &[Buf], o: &mut [Buf], n: usize) {
        let pitch = x.pitch + x.bend * self.bend_range;
        o[0][..n].fill(pitch);
        o[1][..n].fill(x.gate);
        o[2][..n].fill(x.velocity);
        o[3][..n].fill(x.mod_wheel);
    }
}

#[derive(Default)]
struct AudioIn { gain: f32 }
impl Module for AudioIn {
    fn update(&mut self, _: &Ctx, p: &[f32]) { self.gain = p[0]; }
    fn process(&mut self, x: &Ctx, _: &[Buf], o: &mut [Buf], n: usize) {
        for c in 0..4 {
            for i in 0..n { o[c][i] = x.audio[c][i] * self.gain; }
        }
    }
}

#[inline]
fn poly_blep(t: f32, dt: f32) -> f32 {
    if t < dt {
        let t = t / dt;
        t + t - t * t - 1.0
    } else if t > 1.0 - dt {
        let t = (t - 1.0) / dt;
        t * t + t + t + 1.0
    } else {
        0.0
    }
}

#[derive(Default)]
struct Osc { phase: f32, tri: f32, wave: u32, offset: f32, pw: f32, level: f32 }
impl Module for Osc {
    fn update(&mut self, _: &Ctx, p: &[f32]) {
        self.wave = p[0].round().clamp(0.0, 3.0) as u32;
        self.offset = p[1] + p[2] * 0.01;
        self.pw = p[3];
        self.level = p[4];
    }
    fn reset(&mut self) { self.phase = 0.0; self.tri = 0.0; }
    fn process(&mut self, x: &Ctx, ins: &[Buf], o: &mut [Buf], n: usize) {
        let nyq = 0.45;
        for i in 0..n {
            let f = mtof(ins[0][i] + ins[1][i] + self.offset);
            let dt = (f * x.inv_sr).clamp(0.0, nyq);
            let t = (self.phase + ins[2][i]).rem_euclid(1.0);
            let v = match self.wave {
                0 => 2.0 * t - 1.0 - poly_blep(t, dt),
                1 | 2 => {
                    let pw = (self.pw + ins[3][i]).clamp(0.02, 0.98);
                    let mut s = if t < pw { 1.0 } else { -1.0 };
                    s += poly_blep(t, dt);
                    s -= poly_blep((t - pw).rem_euclid(1.0), dt);
                    if self.wave == 1 {
                        s
                    } else {
                        // Triangle: leaky-integrated band-limited square.
                        self.tri = flush(self.tri * 0.9995 + s * 4.0 * dt);
                        self.tri
                    }
                }
                _ => (TAU * t).sin(),
            };
            o[0][i] = v * self.level;
            self.phase += dt;
            if self.phase >= 1.0 { self.phase -= 1.0; }
        }
    }
}

#[derive(Default)]
struct FmOp { phase: f32, y1: f32, y2: f32, ratio: f32, detune: f32, fb: f32, level: f32 }
impl Module for FmOp {
    fn update(&mut self, _: &Ctx, p: &[f32]) {
        self.ratio = p[0].max(0.0);
        self.detune = p[1] * 0.01;
        self.fb = p[2].clamp(0.0, 1.0);
        self.level = p[3];
    }
    fn reset(&mut self) { self.phase = 0.0; self.y1 = 0.0; self.y2 = 0.0; }
    fn process(&mut self, x: &Ctx, ins: &[Buf], o: &mut [Buf], n: usize) {
        for i in 0..n {
            let f = mtof(ins[0][i] + self.detune) * self.ratio;
            let fb = self.fb * 0.5 * (self.y1 + self.y2);
            let y = (TAU * (self.phase + ins[1][i] + fb * 0.25)).sin();
            self.y2 = self.y1;
            self.y1 = y;
            o[0][i] = y * ins[2][i] * self.level;
            self.phase = (self.phase + f * x.inv_sr).fract();
        }
    }
}

struct Noise { s: u32, seed: u32, b: [f32; 3], level: f32 }
impl Noise {
    fn new(seed: u32) -> Self { let s = seed.wrapping_mul(2654435761) | 1; Self { s, seed: s, b: [0.0; 3], level: 1.0 } }
}
impl Module for Noise {
    fn update(&mut self, _: &Ctx, p: &[f32]) { self.level = p[0]; }
    fn reset(&mut self) { self.s = self.seed; self.b = [0.0; 3]; }
    fn process(&mut self, _: &Ctx, _: &[Buf], o: &mut [Buf], n: usize) {
        for i in 0..n {
            let w = rnd(&mut self.s);
            // Paul Kellet's economy pink filter.
            self.b[0] = 0.99765 * self.b[0] + w * 0.0990460;
            self.b[1] = 0.96300 * self.b[1] + w * 0.2965164;
            self.b[2] = 0.57000 * self.b[2] + w * 1.0526913;
            let pink = (self.b[0] + self.b[1] + self.b[2] + w * 0.1848) * 0.18;
            o[0][i] = w * self.level;
            o[1][i] = pink * self.level;
        }
    }
}

// ── filters, envelopes, modulators ─────────────────────────────────────────

#[derive(Default, Clone, Copy)]
struct Svf { ic1: f32, ic2: f32 }
impl Svf {
    /// Simper's trapezoidal SVF. Returns (lp, bp, hp).
    #[inline]
    fn tick(&mut self, v0: f32, g: f32, k: f32) -> (f32, f32, f32) {
        let a1 = 1.0 / (1.0 + g * (g + k));
        let a2 = g * a1;
        let a3 = g * a2;
        let v3 = v0 - self.ic2;
        let v1 = a1 * self.ic1 + a2 * v3;
        let v2 = self.ic2 + a2 * self.ic1 + a3 * v3;
        self.ic1 = flush(2.0 * v1 - self.ic1);
        self.ic2 = flush(2.0 * v2 - self.ic2);
        (v2, v1, v0 - k * v1 - v2)
    }
}

#[derive(Default)]
struct Filter { s1: Svf, s2: Svf, cutoff: f32, res: f32, mode: u32, drive: f32, slope: bool }
impl Module for Filter {
    fn update(&mut self, _: &Ctx, p: &[f32]) {
        self.cutoff = p[0];
        self.res = p[1];
        self.mode = p[2].round().clamp(0.0, 3.0) as u32;
        self.drive = p[3].max(0.0);
        self.slope = p[4] > 0.5;
    }
    fn reset(&mut self) { self.s1 = Svf::default(); self.s2 = Svf::default(); }
    fn process(&mut self, x: &Ctx, ins: &[Buf], o: &mut [Buf], n: usize) {
        let pick = |m: u32, lp: f32, bp: f32, hp: f32| match m { 0 => lp, 1 => bp, 2 => hp, _ => lp + hp };
        for i in 0..n {
            let cut = (self.cutoff + ins[1][i]).clamp(0.0, 135.0);
            let f = mtof(cut).min(x.sr * 0.45);
            let g = (PI * f * x.inv_sr).tan();
            let res = (self.res + ins[2][i]).clamp(0.0, 1.0);
            let k = 2.0 - 1.96 * res;
            let mut v = ins[0][i];
            if self.drive > 0.0 { let d = 1.0 + 4.0 * self.drive; v = (v * d).tanh() / d.sqrt(); }
            let (lp, bp, hp) = self.s1.tick(v, g, k);
            let mut out = pick(self.mode, lp, bp, hp);
            if self.slope {
                let (l2, b2, h2) = self.s2.tick(out, g, k);
                out = pick(self.mode, l2, b2, h2);
            }
            o[0][i] = out;
            o[1][i] = lp;
            o[2][i] = bp;
            o[3][i] = hp;
        }
    }
}

#[derive(Default, PartialEq, Clone, Copy)]
enum Stage { #[default] Off, Attack, Decay, Release }

#[derive(Default)]
struct Env { stage: Stage, level: f32, gate: bool, att: f32, dec: f32, sus: f32, rel: f32, vel_amt: f32 }
impl Module for Env {
    fn update(&mut self, x: &Ctx, p: &[f32]) {
        let n = |s: f32| (s.max(0.0005) * x.sr).max(1.0);
        self.att = 1.0 / n(p[0]);
        // Exponential segments reach −80 dB in the set time.
        self.dec = (-9.21 / n(p[1])).exp();
        self.sus = p[2].clamp(0.0, 1.0);
        self.rel = (-9.21 / n(p[3])).exp();
        self.vel_amt = p[4].clamp(0.0, 1.0);
    }
    fn reset(&mut self) { self.stage = Stage::Off; self.level = 0.0; self.gate = false; }
    fn idle(&self) -> bool { self.stage == Stage::Off }
    fn process(&mut self, _: &Ctx, ins: &[Buf], o: &mut [Buf], n: usize) {
        for i in 0..n {
            let g = ins[0][i] > 0.5;
            if g && !self.gate { self.stage = Stage::Attack; }
            if !g && self.gate && self.stage != Stage::Off { self.stage = Stage::Release; }
            self.gate = g;
            match self.stage {
                Stage::Off => self.level = 0.0,
                Stage::Attack => {
                    self.level += self.att;
                    if self.level >= 1.0 { self.level = 1.0; self.stage = Stage::Decay; }
                }
                Stage::Decay => self.level = self.sus + (self.level - self.sus) * self.dec,
                Stage::Release => {
                    self.level *= self.rel;
                    if self.level < 1e-4 { self.level = 0.0; self.stage = Stage::Off; }
                }
            }
            let v = ins[1][i];
            o[0][i] = self.level * (1.0 - self.vel_amt + self.vel_amt * v);
        }
    }
}

struct Lfo { phase: f32, s: u32, seed: u32, held: f32, last_reset: bool, rate: f32, shape: u32, sync: f32, offset: f32 }
impl Lfo {
    fn new(seed: u32) -> Self {
        let s = seed.wrapping_mul(747796405) | 1;
        Self { phase: 0.0, s, seed: s, held: 0.0, last_reset: false, rate: 2.0, shape: 0, sync: 0.0, offset: 0.0 }
    }
}
impl Module for Lfo {
    fn update(&mut self, _: &Ctx, p: &[f32]) {
        self.rate = p[0].max(0.0);
        self.shape = p[1].round().clamp(0.0, 4.0) as u32;
        self.sync = p[2].max(0.0);
        self.offset = p[3];
    }
    fn reset(&mut self) { self.phase = 0.0; self.s = self.seed; self.held = 0.0; self.last_reset = false; }
    fn process(&mut self, x: &Ctx, ins: &[Buf], o: &mut [Buf], n: usize) {
        for i in 0..n {
            let r = ins[1][i] > 0.5;
            if r && !self.last_reset { self.phase = 0.0; }
            self.last_reset = r;
            let prev = self.phase;
            if self.sync > 0.0 {
                // Locked to the transport: the same phase at the same song position, every time.
                self.phase = (x.beats_at(i) / self.sync as f64).fract() as f32;
            } else {
                let hz = self.rate * ins[0][i].exp2();
                self.phase = (self.phase + hz * x.inv_sr).fract();
            }
            if self.phase < prev { self.held = rnd(&mut self.s); }
            let t = (self.phase + self.offset).rem_euclid(1.0);
            let v = match self.shape {
                0 => (TAU * t).sin(),
                1 => 1.0 - 4.0 * (t - 0.5).abs(),
                2 => 2.0 * t - 1.0,
                3 => if t < 0.5 { 1.0 } else { -1.0 },
                _ => self.held,
            };
            o[0][i] = v;
            o[1][i] = 0.5 * v + 0.5;
        }
    }
}

#[derive(Default)]
struct Amp { level: f32, smooth: f32, primed: bool }
impl Module for Amp {
    fn update(&mut self, _: &Ctx, p: &[f32]) {
        self.level = p[0];
        if !self.primed { self.smooth = self.level; self.primed = true; }
    }
    fn process(&mut self, _: &Ctx, ins: &[Buf], o: &mut [Buf], n: usize) {
        for i in 0..n {
            self.smooth += (self.level - self.smooth) * 0.005;
            o[0][i] = ins[0][i] * ins[1][i] * self.smooth;
        }
    }
}

#[derive(Default)]
struct Mixer { g: [f32; 5] }
impl Module for Mixer {
    fn update(&mut self, _: &Ctx, p: &[f32]) { self.g.copy_from_slice(&p[..5]); }
    fn process(&mut self, _: &Ctx, ins: &[Buf], o: &mut [Buf], n: usize) {
        let g = self.g;
        for i in 0..n {
            o[0][i] = (ins[0][i] * g[0] + ins[1][i] * g[1] + ins[2][i] * g[2] + ins[3][i] * g[3]) * g[4];
        }
    }
}

#[derive(Default)]
struct Math { op: u32, scale: f32, offset: f32, held: f32, last_b: bool }
impl Module for Math {
    fn update(&mut self, _: &Ctx, p: &[f32]) {
        self.op = p[0].round().clamp(0.0, 8.0) as u32;
        self.scale = p[1];
        self.offset = p[2];
    }
    fn reset(&mut self) { self.held = 0.0; self.last_b = false; }
    fn process(&mut self, _: &Ctx, ins: &[Buf], o: &mut [Buf], n: usize) {
        for i in 0..n {
            let (a, b) = (ins[0][i], ins[1][i]);
            let v = match self.op {
                0 => a + b,
                1 => a - b,
                2 => a * b,
                3 => a.min(b),
                4 => a.max(b),
                5 => if a > b { 1.0 } else { 0.0 },
                6 => a.abs(),
                7 => a.round(),
                _ => {
                    let edge = b > 0.5;
                    if edge && !self.last_b { self.held = a; }
                    self.last_b = edge;
                    self.held
                }
            };
            o[0][i] = v * self.scale + self.offset;
        }
    }
}

#[derive(Default)]
struct Const { v: f32 }
impl Module for Const {
    fn update(&mut self, _: &Ctx, p: &[f32]) { self.v = p[0]; }
    fn process(&mut self, _: &Ctx, _: &[Buf], o: &mut [Buf], n: usize) { o[0][..n].fill(self.v); }
}

#[derive(Default)]
struct StepSeq { p: Vec<f32>, step: i32, last_clock: bool, last_reset: bool, ext_phase: u32 }
impl Module for StepSeq {
    fn update(&mut self, _: &Ctx, p: &[f32]) {
        self.p.clear();
        self.p.extend_from_slice(p);
    }
    fn reset(&mut self) { self.step = -1; self.last_clock = false; self.last_reset = false; self.ext_phase = 0; }
    fn process(&mut self, x: &Ctx, ins: &[Buf], o: &mut [Buf], n: usize) {
        let p = &self.p;
        let rate = p[0].max(1.0 / 64.0) as f64;
        let len = p[1].round().clamp(1.0, 16.0) as i32;
        let gate_len = p[2].clamp(0.01, 1.0) as f64;
        let root = p[3];
        let swing = p[4].clamp(0.0, 0.75) as f64;
        let external = p[5] > 0.5;
        for i in 0..n {
            let (idx, on) = if external {
                let c = ins[0][i] > 0.5;
                let r = ins[1][i] > 0.5;
                if r && !self.last_reset { self.step = -1; }
                if c && !self.last_clock { self.step = (self.step + 1).rem_euclid(len); }
                self.last_clock = c;
                self.last_reset = r;
                (self.step.max(0), c)
            } else {
                // Stateless against the transport: the same step at the same song position.
                // Swing lengthens each even step and shortens the odd one after it.
                let pos = x.beats_at(i) / rate;
                let pair = (pos * 0.5).floor();
                let t = pos - pair * 2.0;
                let split = 1.0 + swing;
                let (k, frac) = if t < split {
                    (pair as i64 * 2, t / split)
                } else {
                    (pair as i64 * 2 + 1, (t - split) / (1.0 - swing))
                };
                (k.rem_euclid(len as i64) as i32, frac < gate_len)
            };
            let g = p[22 + idx as usize];
            o[0][i] = root + p[6 + idx as usize] + ins[2][i];
            o[1][i] = if on && g > 0.0 { 1.0 } else { 0.0 };
            o[2][i] = g.clamp(0.0, 1.0);
        }
    }
}

#[derive(Default)]
struct Shaper { ty: u32, drive: f32, bits: f32, mix: f32, level: f32 }
impl Module for Shaper {
    fn update(&mut self, _: &Ctx, p: &[f32]) {
        self.ty = p[0].round().clamp(0.0, 4.0) as u32;
        self.drive = p[1];
        self.bits = p[2].clamp(1.0, 16.0);
        self.mix = p[3].clamp(0.0, 1.0);
        self.level = p[4];
    }
    fn process(&mut self, _: &Ctx, ins: &[Buf], o: &mut [Buf], n: usize) {
        let steps = (2.0f32).powf(self.bits - 1.0);
        for i in 0..n {
            let x = ins[0][i];
            let d = db(self.drive + ins[1][i]);
            let v = x * d;
            let y = match self.ty {
                0 => v.tanh(),
                1 => {
                    // Triangle fold: bounces between ±1.
                    let t = (v + 1.0) * 0.25;
                    4.0 * (t - (t + 0.5).floor()).abs() - 1.0
                }
                2 => v.clamp(-1.0, 1.0),
                3 => (v * steps).round() / steps,
                _ => v.abs(),
            };
            o[0][i] = (x + (y - x) * self.mix) * self.level;
        }
    }
}

// ── effects ─────────────────────────────────────────────────────────────────

struct Delay {
    sr: f32,
    l: Vec<f32>,
    r: Vec<f32>,
    w: usize,
    time: f32,
    smooth_ms: f32,
    primed: bool,
    sync: f32,
    fb: f32,
    mix: f32,
    pingpong: bool,
    lp: f32,
    zl: f32,
    zr: f32,
}
impl Delay {
    fn new(sr: f32) -> Self {
        let n = (sr * 2.6) as usize + 4;
        Self { sr, l: vec![0.0; n], r: vec![0.0; n], w: 0, time: 350.0, smooth_ms: 350.0, primed: false, sync: 0.0, fb: 0.35, mix: 0.35, pingpong: false, lp: 1.0, zl: 0.0, zr: 0.0 }
    }
    #[inline]
    fn read(buf: &[f32], w: usize, d: f32) -> f32 {
        let n = buf.len();
        let d = d.clamp(1.0, (n - 2) as f32);
        let i = d.floor();
        let f = d - i;
        let a = buf[(w + n - i as usize) % n];
        let b = buf[(w + n - i as usize - 1) % n];
        a + (b - a) * f
    }
}
impl Module for Delay {
    fn update(&mut self, x: &Ctx, p: &[f32]) {
        self.sync = p[1].max(0.0);
        self.time = if self.sync > 0.0 && x.bpm > 0.0 { self.sync * 60_000.0 / x.bpm } else { p[0] };
        self.time = self.time.clamp(1.0, 2500.0);
        if !self.primed { self.smooth_ms = self.time; self.primed = true; }
        self.fb = p[2].clamp(0.0, 0.98);
        self.mix = p[3].clamp(0.0, 1.0);
        self.pingpong = p[4] > 0.5;
        let fc = mtof(p[5].clamp(20.0, 135.0)).min(self.sr * 0.45);
        self.lp = 1.0 - (-TAU * fc / self.sr).exp();
    }
    fn reset(&mut self) { self.l.fill(0.0); self.r.fill(0.0); self.zl = 0.0; self.zr = 0.0; }
    fn process(&mut self, _: &Ctx, ins: &[Buf], o: &mut [Buf], n: usize) {
        let ms_to_s = self.sr * 0.001;
        for i in 0..n {
            self.smooth_ms += (self.time - self.smooth_ms) * 0.0008;
            let d = (self.smooth_ms + ins[2][i]) * ms_to_s;
            let fb = (self.fb + ins[3][i]).clamp(0.0, 0.98);
            let (xl, xr) = (ins[0][i], ins[1][i]);
            let yl = Self::read(&self.l, self.w, d);
            let yr = Self::read(&self.r, self.w, d);
            self.zl = flush(self.zl + (yl - self.zl) * self.lp);
            self.zr = flush(self.zr + (yr - self.zr) * self.lp);
            let len = self.l.len();
            if self.pingpong {
                self.l[self.w] = 0.5 * (xl + xr) + self.zr * fb;
                self.r[self.w] = self.zl * fb;
            } else {
                self.l[self.w] = xl + self.zl * fb;
                self.r[self.w] = xr + self.zr * fb;
            }
            self.w = (self.w + 1) % len;
            o[0][i] = xl + (yl - xl) * self.mix;
            o[1][i] = xr + (yr - xr) * self.mix;
        }
    }
}

const FDN: usize = 8;
const FDN_BASE: [f32; FDN] = [1031.0, 1327.0, 1523.0, 1871.0, 2053.0, 2381.0, 2713.0, 3049.0];
const DIFF: [f32; 4] = [142.0, 107.0, 379.0, 277.0];

struct Reverb {
    sr: f32,
    pre: Vec<f32>,
    pw: usize,
    ap: [Vec<f32>; 4],
    apw: [usize; 4],
    lines: [Vec<f32>; FDN],
    lw: [usize; FDN],
    len: [usize; FDN],
    g: [f32; FDN],
    z: [f32; FDN],
    pre_n: usize,
    damp: f32,
    mix: f32,
    width: f32,
}
impl Reverb {
    fn new(sr: f32) -> Self {
        let scale = sr / 48_000.0;
        let cap = |b: f32| ((b * scale * 2.0) as usize) + 8;
        Self {
            sr,
            pre: vec![0.0; (sr * 0.25) as usize + 4],
            pw: 0,
            ap: core::array::from_fn(|i| vec![0.0; (DIFF[i] * scale) as usize + 1]),
            apw: [0; 4],
            lines: core::array::from_fn(|i| vec![0.0; cap(FDN_BASE[i])]),
            lw: [0; FDN],
            len: core::array::from_fn(|i| (FDN_BASE[i] * scale) as usize),
            g: [0.0; FDN],
            z: [0.0; FDN],
            pre_n: 1,
            damp: 0.5,
            mix: 0.3,
            width: 1.0,
        }
    }
}
impl Module for Reverb {
    fn update(&mut self, _: &Ctx, p: &[f32]) {
        let size = p[0].clamp(0.05, 1.0);
        let decay = p[1].clamp(0.1, 30.0);
        let scale = self.sr / 48_000.0 * (0.35 + 1.65 * size);
        for k in 0..FDN {
            let l = ((FDN_BASE[k] * scale) as usize).clamp(8, self.lines[k].len() - 1);
            self.len[k] = l;
            self.g[k] = (10.0f32).powf(-3.0 * l as f32 / (decay * self.sr));
        }
        self.damp = p[2].clamp(0.0, 0.99);
        self.pre_n = ((p[3].clamp(0.0, 240.0) * 0.001 * self.sr) as usize).clamp(1, self.pre.len() - 1);
        self.mix = p[4].clamp(0.0, 1.0);
        self.width = p[5].clamp(0.0, 1.0);
    }
    fn reset(&mut self) {
        self.pre.fill(0.0);
        for a in self.ap.iter_mut() { a.fill(0.0); }
        for l in self.lines.iter_mut() { l.fill(0.0); }
        self.z = [0.0; FDN];
    }
    fn process(&mut self, _: &Ctx, ins: &[Buf], o: &mut [Buf], n: usize) {
        for i in 0..n {
            let (xl, xr) = (ins[0][i], ins[1][i]);
            let pn = self.pre.len();
            self.pre[self.pw] = 0.5 * (xl + xr);
            let mut s = self.pre[(self.pw + pn - self.pre_n) % pn];
            self.pw = (self.pw + 1) % pn;
            for (a, ap) in self.ap.iter_mut().enumerate() {
                let w = self.apw[a];
                let d = ap[w];
                let v = s + 0.6 * d;
                ap[w] = flush(v);
                s = d - 0.6 * v;
                self.apw[a] = (w + 1) % ap.len();
            }
            let mut y = [0.0f32; FDN];
            for k in 0..FDN {
                let cap = self.lines[k].len();
                y[k] = self.lines[k][(self.lw[k] + cap - self.len[k]) % cap];
            }
            // Fast Walsh–Hadamard mixing, normalised.
            let mut h = y;
            let mut span = 1;
            while span < FDN {
                for b in (0..FDN).step_by(span * 2) {
                    for j in b..b + span {
                        let (u, v) = (h[j], h[j + span]);
                        h[j] = u + v;
                        h[j + span] = u - v;
                    }
                }
                span *= 2;
            }
            let norm = 1.0 / (FDN as f32).sqrt();
            for k in 0..FDN {
                self.z[k] = flush(h[k] * norm * self.g[k] * (1.0 - self.damp) + self.z[k] * self.damp);
                let cap = self.lines[k].len();
                let w = self.lw[k];
                self.lines[k][w] = self.z[k] + if k % 2 == 0 { s } else { -s } * 0.5;
                self.lw[k] = (w + 1) % cap;
            }
            let wl = (y[0] + y[2] + y[4] + y[6]) * 0.5;
            let wr = (y[1] + y[3] + y[5] + y[7]) * 0.5;
            let mid = 0.5 * (wl + wr);
            let (wl, wr) = (mid + (wl - mid) * self.width, mid + (wr - mid) * self.width);
            o[0][i] = xl + (wl - xl) * self.mix;
            o[1][i] = xr + (wr - xr) * self.mix;
        }
    }
}

#[derive(Default)]
struct Comp { env: f32, thr: f32, ratio: f32, att: f32, rel: f32, makeup: f32, mix: f32, keyed: bool }
impl Module for Comp {
    fn update(&mut self, x: &Ctx, p: &[f32]) {
        self.thr = p[0];
        self.ratio = p[1].max(1.0);
        self.att = coef_ms(p[2], x.sr);
        self.rel = coef_ms(p[3], x.sr);
        self.makeup = db(p[4]);
        self.mix = p[5].clamp(0.0, 1.0);
    }
    fn set_connected(&mut self, mask: u32) { self.keyed = mask & 0b100 != 0; }
    fn reset(&mut self) { self.env = 0.0; }
    fn process(&mut self, _: &Ctx, ins: &[Buf], o: &mut [Buf], n: usize) {
        let slope = 1.0 - 1.0 / self.ratio;
        for i in 0..n {
            let (l, r) = (ins[0][i], ins[1][i]);
            let det = if self.keyed { ins[2][i].abs() } else { l.abs().max(r.abs()) };
            let c = if det > self.env { self.att } else { self.rel };
            self.env = flush(det + (self.env - det) * c);
            let lvl = 20.0 * self.env.max(1e-6).log10();
            let over = (lvl - self.thr).max(0.0);
            let gain = db(-over * slope);
            let wet = gain * self.makeup;
            let m = 1.0 - self.mix + self.mix * wet;
            o[0][i] = l * m;
            o[1][i] = r * m;
            o[2][i] = 1.0 - gain;
        }
    }
}

#[derive(Default)]
struct Follower { env: f32, att: f32, rel: f32, gain: f32 }
impl Module for Follower {
    fn update(&mut self, x: &Ctx, p: &[f32]) {
        self.att = coef_ms(p[0], x.sr);
        self.rel = coef_ms(p[1], x.sr);
        self.gain = p[2];
    }
    fn reset(&mut self) { self.env = 0.0; }
    fn process(&mut self, _: &Ctx, ins: &[Buf], o: &mut [Buf], n: usize) {
        for i in 0..n {
            let a = ins[0][i].abs();
            let c = if a > self.env { self.att } else { self.rel };
            self.env = flush(a + (self.env - a) * c);
            o[0][i] = self.env * self.gain;
        }
    }
}

#[derive(Default)]
struct Slew { y: f32, primed: bool, rise: f32, fall: f32 }
impl Module for Slew {
    fn update(&mut self, x: &Ctx, p: &[f32]) {
        self.rise = coef_ms(p[0], x.sr);
        self.fall = coef_ms(p[1], x.sr);
    }
    fn reset(&mut self) { self.primed = false; }
    fn process(&mut self, _: &Ctx, ins: &[Buf], o: &mut [Buf], n: usize) {
        for i in 0..n {
            let v = ins[0][i];
            if !self.primed { self.y = v; self.primed = true; }
            let c = if v > self.y { self.rise } else { self.fall };
            self.y = v + (self.y - v) * c;
            o[0][i] = self.y;
        }
    }
}

#[derive(Default)]
struct Pan { pan: f32, level: f32 }
impl Module for Pan {
    fn update(&mut self, _: &Ctx, p: &[f32]) { self.pan = p[0]; self.level = p[1]; }
    fn process(&mut self, _: &Ctx, ins: &[Buf], o: &mut [Buf], n: usize) {
        for i in 0..n {
            let p = (self.pan + ins[1][i]).clamp(-1.0, 1.0);
            let a = (p + 1.0) * (PI * 0.25);
            let v = ins[0][i] * self.level;
            o[0][i] = v * a.cos();
            o[1][i] = v * a.sin();
        }
    }
}

const _: () = assert!(Q >= 16);
