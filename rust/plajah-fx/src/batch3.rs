// Batch 3 of The Pressing: space and repair.
//
// Reverbs run on conv.rs (zero-latency partitioned convolution with Chrome's IR normalisation).
// The modelled IRs are the same as the TS ones (the Spaces bank uses the same seeded generator, so
// a preset sounds like itself); the Reverb device's IR is seeded here instead of Math.random, so it
// is the same on every load. Library IRs come in through fx_ir_begin / fx_ir_write / fx_ir_end.
//
// Fixed against the Web Audio versions (each one a real defect, not a voicing change):
//   • De-ess and Pristine's shimmer stage ran through DynamicsCompressorNode, whose hidden
//     auto-makeup LIFTED the band they were meant to tame (de-ess at -28 dB/5:1 → +13 dB above
//     6 kHz on quiet passages). Here those bands are only ever reduced.
//   • De-ess split with non-complementary 12 dB filters (a bump/dip at the crossover); here LR4.
//   • Dehum's "off" notches used Q 0.0001, which in Chrome is a notch so wide it mutes the mids:
//     any setting under 8 harmonics hollowed the whole track. Off notches are now bypassed.
//   • Freeze summed four taps into the feedback at up to 0.99 each — a loop gain near 4 that ran
//     away. The tap sum is normalised, so Freeze at 100 % is a true near-infinite hold.
//   • Cosmos's octave rectifier fed DC into its loop; it is DC-blocked and the loop soft-limited.
//   • Pristine's punch compressor ran 6 ms late (Chrome's pre-delay) against its parallel dry
//     path — a comb filter on everything. Here both paths are aligned.
// Parameter order = the TS descriptor's `params` order (see devices.rs header).

use crate::batch2::pan_stereo;
use crate::conv::*;
use crate::devices::{Device, Imager};
use crate::dsp::*;
use crate::dynamics::*;
use std::f64::consts::PI;

struct P<const N: usize> { v: [f64; N], dirty: bool }
impl<const N: usize> P<N> {
    fn new(d: [f64; N]) -> Self { Self { v: d, dirty: true } }
    fn set(&mut self, i: usize, x: f64) { if i < N && x.is_finite() && self.v[i] != x { self.v[i] = x; self.dirty = true; } }
    fn take(&mut self) -> bool { let d = self.dirty; self.dirty = false; d }
}

/// Web Audio lowpass/highpass `Q` is a resonance in dB; this is the matching linear Q.
#[inline(always)]
fn qdb(db: f64) -> f64 { db_to_gain(db) }
const Q_DEFAULT: f64 = 1.122_018_454_301_963_3; // Web Audio's default Q of 1 (dB)

/// Pre-delay tap after push: down to 0 samples (tap_frac stops at 1).
#[inline(always)]
fn pre_tap(dl: &DelayLine, d: f64) -> f64 { if d < 1.0 { dl.tap(0) + (dl.tap(1) - dl.tap(0)) * d.max(0.0) } else { dl.tap_frac(d) } }

#[inline(always)]
fn soft(x: f64, lim: f64) -> f64 { lim * (x / lim).tanh() }

// ═══ IR generators ═════════════════════════════════════════════════════════════

/// The modelled-space bank (devices.ts REVERB_SPACES), same order and values.
#[derive(Clone, Copy)]
struct SpaceDef { rt_low: f64, rt_mid: f64, rt_high: f64, er_count: u32, er_span_ms: f64, er_gain: f64, tilt: f64, seed: u32 }
const SPACES: [SpaceDef; 12] = [
    SpaceDef { rt_low: 0.5, rt_mid: 0.45, rt_high: 0.3, er_count: 10, er_span_ms: 22.0, er_gain: 0.7, tilt: 0.1, seed: 11 },
    SpaceDef { rt_low: 1.7, rt_mid: 1.6, rt_high: 1.2, er_count: 8, er_span_ms: 18.0, er_gain: 0.5, tilt: 0.2, seed: 21 },
    SpaceDef { rt_low: 2.4, rt_mid: 2.8, rt_high: 2.6, er_count: 0, er_span_ms: 0.0, er_gain: 0.0, tilt: 0.5, seed: 31 },
    SpaceDef { rt_low: 2.0, rt_mid: 1.8, rt_high: 1.2, er_count: 14, er_span_ms: 42.0, er_gain: 0.45, tilt: 0.0, seed: 41 },
    SpaceDef { rt_low: 2.6, rt_mid: 2.2, rt_high: 1.5, er_count: 16, er_span_ms: 55.0, er_gain: 0.4, tilt: -0.1, seed: 51 },
    SpaceDef { rt_low: 3.0, rt_mid: 3.2, rt_high: 2.0, er_count: 12, er_span_ms: 38.0, er_gain: 0.55, tilt: 0.15, seed: 61 },
    SpaceDef { rt_low: 7.5, rt_mid: 6.5, rt_high: 3.4, er_count: 18, er_span_ms: 90.0, er_gain: 0.45, tilt: -0.15, seed: 71 },
    SpaceDef { rt_low: 9.0, rt_mid: 8.5, rt_high: 5.5, er_count: 9, er_span_ms: 75.0, er_gain: 0.6, tilt: 0.3, seed: 81 },
    SpaceDef { rt_low: 11.0, rt_mid: 9.5, rt_high: 4.5, er_count: 8, er_span_ms: 70.0, er_gain: 0.5, tilt: -0.2, seed: 91 },
    SpaceDef { rt_low: 12.0, rt_mid: 10.0, rt_high: 3.0, er_count: 6, er_span_ms: 60.0, er_gain: 0.4, tilt: -0.5, seed: 101 },
    SpaceDef { rt_low: 5.5, rt_mid: 5.0, rt_high: 2.5, er_count: 5, er_span_ms: 320.0, er_gain: 0.8, tilt: -0.1, seed: 111 },
    SpaceDef { rt_low: 4.0, rt_mid: 3.2, rt_high: 1.2, er_count: 22, er_span_ms: 48.0, er_gain: 0.6, tilt: -0.6, seed: 121 },
];

/// devices.ts spaceRng (mulberry32), bit-exact.
struct Mulberry(u32);
impl Mulberry {
    #[inline(always)]
    fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6D2B_79F5);
        let a = self.0;
        let mut t = (a ^ (a >> 15)).wrapping_mul(1 | a);
        t = t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t)) ^ t;
        (t ^ (t >> 14)) as f64 / 4_294_967_296.0
    }
}

/// makeSpaceIR, generated a slice at a time.
struct SpaceGen {
    sp: SpaceDef, size: f64, width: f64, reverse: bool, sr: f64,
    len: usize, k: [f64; 3], a_low: f64, a_high: f64,
    ch: usize, i: usize, rng: Mulberry, lp1: f64, lp2: f64, dec: [f64; 3],
    d: [Vec<f32>; 2], post: usize, pow: f64,
}
impl SpaceGen {
    fn new(index: f64, size: f64, damp: f64, width: f64, reverse: bool, sr: f64) -> Self {
        let sp = SPACES[index.round().clamp(0.0, 11.0) as usize];
        let rt = [sp.rt_low * size, sp.rt_mid * size, (sp.rt_high * size * (1.0 - damp * 0.75)).max(0.1)];
        let seconds = (rt[0].max(rt[1]).max(rt[2]) * 0.75 + 0.1).min(10.0);
        let len = ((seconds * sr).floor() as usize).max(64);
        Self {
            sp, size, width: width.clamp(0.0, 1.0), reverse, sr, len,
            k: [6.91 / (rt[0] * sr), 6.91 / (rt[1] * sr), 6.91 / (rt[2] * sr)],
            a_low: 1.0 - (-2.0 * PI * 250.0 / sr).exp(), a_high: 1.0 - (-2.0 * PI * 2500.0 / sr).exp(),
            ch: 0, i: 0, rng: Mulberry(sp.seed), lp1: 0.0, lp2: 0.0, dec: [1.0; 3],
            d: [Vec::with_capacity(len), Vec::with_capacity(len)], post: 0, pow: 0.0,
        }
    }
}
impl IrGen for SpaceGen {
    fn step(&mut self, mut budget: usize) -> bool {
        let (tilt_hi, tilt_lo) = (1.0 + self.sp.tilt * 0.6, 1.0 - self.sp.tilt * 0.4);
        let mul = [(-self.k[0]).exp(), (-self.k[1]).exp(), (-self.k[2]).exp()];
        while self.ch < 2 && budget > 0 {
            let end = self.i.saturating_add(budget).min(self.len);
            let d = &mut self.d[self.ch];
            for _ in self.i..end {
                let x = self.rng.next() * 2.0 - 1.0;
                self.lp1 += self.a_low * (x - self.lp1);
                self.lp2 += self.a_high * (x - self.lp2);
                let (low, mid, high) = (self.lp1, self.lp2 - self.lp1, x - self.lp2);
                d.push((low * tilt_lo * self.dec[0] + mid * self.dec[1] + high * tilt_hi * self.dec[2]) as f32);
                for b in 0..3 { self.dec[b] *= mul[b]; }
            }
            budget -= end - self.i;
            self.i = end;
            if self.i == self.len {
                // Early reflections (same rng stream, same short-circuit as the TS), then fade-in.
                let span = (((self.sp.er_span_ms / 1000.0) * self.size * self.sr).floor() as usize).max(1);
                let n = self.sp.er_count;
                for e in 0..n {
                    let at = (self.rng.next() * span as f64).floor() as usize;
                    if at < self.len {
                        let sign = if self.rng.next() > 0.5 { 1.0 } else { -1.0 };
                        let amp = self.sp.er_gain * (1.0 - e as f64 / n.max(1) as f64) * (0.5 + self.rng.next() * 0.5);
                        d[at] += (sign * amp) as f32;
                    }
                }
                let fade = ((self.sr * 0.003).floor() as usize).min(self.len);
                for i in 0..fade { d[i] *= i as f32 / fade as f32; }
                self.ch += 1; self.i = 0;
                self.rng = Mulberry(self.sp.seed.wrapping_add(7919));
                self.lp1 = 0.0; self.lp2 = 0.0; self.dec = [1.0; 3];
            }
        }
        // Width crossmix + power, also in slices.
        if self.ch >= 2 && budget > 0 && self.post < self.len {
            let w = self.width as f32;
            let end = self.post.saturating_add(budget).min(self.len);
            let [l, r] = &mut self.d;
            for i in self.post..end {
                if w < 1.0 { let m = (l[i] + r[i]) * 0.5; let s = (l[i] - r[i]) * 0.5 * w; l[i] = m + s; r[i] = m - s; }
                self.pow += (l[i] as f64).powi(2) + (r[i] as f64).powi(2);
            }
            self.post = end;
        }
        self.ch >= 2 && self.post >= self.len
    }
    fn finish(mut self: Box<Self>) -> Builder {
        // makeSpaceIR's peak normalisation cancels under Chrome's power normalisation.
        let g = chrome_norm(self.pow, 2, self.len, self.sr);
        let d = std::mem::take(&mut self.d);
        Builder::new(d, g, self.reverse)
    }
}

/// ReverbDevice.makeIR: filtered-noise tail + five early reflections, per channel.
struct HallGen { sr: f64, seconds: f64, rt60: f64, len: usize, ch: usize, i: usize, rng: Rng, last: f64, dec: f64, d: [Vec<f32>; 2], post: usize, pow: f64 }
impl HallGen {
    fn new(seconds: f64, decay: f64, sr: f64) -> Self {
        let rt60 = decay.max(0.15);
        let len = ((seconds.max(rt60 * 1.15).min(12.0) * sr).floor() as usize).max(1);
        Self { sr, seconds, rt60, len, ch: 0, i: 0, rng: Rng(0x9E37_79B9), last: 0.0, dec: 1.0, d: [Vec::with_capacity(len), Vec::with_capacity(len)], post: 0, pow: 0.0 }
    }
}
impl IrGen for HallGen {
    fn step(&mut self, mut budget: usize) -> bool {
        let mul = (-6.91 / (self.rt60 * self.sr)).exp();
        while self.ch < 2 && budget > 0 {
            let (a, b) = if self.ch == 1 { (0.31, 0.69) } else { (0.27, 0.73) };
            let end = self.i.saturating_add(budget).min(self.len);
            let d = &mut self.d[self.ch];
            for _ in self.i..end {
                self.last = self.last * a + self.rng.next() * b;
                d.push((self.last * self.dec * 0.62) as f32);
                self.dec *= mul;
            }
            budget -= end - self.i;
            self.i = end;
            if self.i == self.len {
                let spread = (self.seconds / 1.8).max(0.35) * if self.ch == 1 { 1.13 } else { 1.0 };
                for x in [0.011, 0.019, 0.031, 0.047, 0.071] {
                    let t = x * spread; let c = (t * self.sr).round() as i64;
                    for i in (c - 1).max(0)..=(c + 1) {
                        let i = i as usize;
                        if i < self.len && ((i as f64 / self.sr) - t).abs() < 1.0 / self.sr {
                            d[i] += ((1.0 - i as f64 / self.len as f64) * 0.9) as f32;
                        }
                    }
                }
                self.ch += 1; self.i = 0; self.last = 0.0; self.dec = 1.0;
                self.rng = Rng(0x85EB_CA6B);
            }
        }
        if self.ch >= 2 && budget > 0 && self.post < self.len {
            let end = self.post.saturating_add(budget).min(self.len);
            for i in self.post..end { self.pow += (self.d[0][i] as f64).powi(2) + (self.d[1][i] as f64).powi(2); }
            self.post = end;
        }
        self.ch >= 2 && self.post >= self.len
    }
    fn finish(mut self: Box<Self>) -> Builder {
        let g = chrome_norm(self.pow, 2, self.len, self.sr);
        Builder::new(std::mem::take(&mut self.d), g, false)
    }
}

/// A library IR sent by the host (fx_ir_*). Kept so a reverse toggle can rebuild without resending.
#[derive(Default)]
struct Upload { ch: [Vec<f32>; 2], channels: usize, version: u32, filling: bool }
impl Upload {
    fn begin(&mut self, frames: usize, channels: usize, sr: f64) {
        let n = frames.min((20.0 * sr) as usize);
        self.ch = [vec![0.0; n], vec![0.0; if channels >= 2 { n } else { 0 }]];
        self.channels = channels.clamp(1, 2);
        self.filling = true;
    }
    fn write(&mut self, ch: usize, off: usize, data: &[f32]) {
        if !self.filling || ch > 1 { return; }
        let dst = &mut self.ch[ch];
        if off >= dst.len() { return; }
        let n = data.len().min(dst.len() - off);
        dst[off..off + n].copy_from_slice(&data[..n]);
    }
    fn end(&mut self) -> bool { if !self.filling { return false; } self.filling = false; self.version = self.version.wrapping_add(1); true }
    fn ready(&self) -> bool { !self.filling && !self.ch[0].is_empty() }
    fn builder(&self, reverse: bool, sr: f64) -> Builder {
        let l = self.ch[0].clone();
        let r = if self.channels >= 2 { self.ch[1].clone() } else { l.clone() };
        let pow: f64 = self.ch[0].iter().chain(self.ch[1].iter()).map(|s| (*s as f64).powi(2)).sum();
        let g = chrome_norm(pow, self.channels, l.len(), sr);
        Builder::new([l, r], g, reverse)
    }
}

// ═══ reverb — size, decay, preDelay, damping, lowCut, wetGain, mix ═════════════
pub struct Reverb { sr: f64, p: P<7>, pre: [DelayLine; 2], pre_s: Smooth, hp: Svf, lp: Svf, eng: ConvEngine, key: (i64, i64), dry: Smooth, wet: Smooth }
impl Reverb {
    pub fn new(sr: f64) -> Self {
        Self { sr, p: P::new([1.8, 3.0, 20.0, 9000.0, 90.0, 3.0, 25.0]), pre: [DelayLine::new((0.25 * sr) as usize), DelayLine::new((0.25 * sr) as usize)], pre_s: Smooth::new(0.0, 60.0, sr), hp: Svf::default(), lp: Svf::default(), eng: ConvEngine::new(sr), key: (-1, -1), dry: Smooth::new(1.0, 20.0, sr), wet: Smooth::new(0.0, 20.0, sr) }
    }
}
impl Device for Reverb {
    fn conv(&mut self) -> Option<&mut ConvEngine> { Some(&mut self.eng) }
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let sr = self.sr;
        if self.p.take() {
            let v = self.p.v;
            let (size, decay) = (v[0].clamp(0.1, 6.0), v[1].clamp(0.5, 8.0));
            let key = ((size * 100.0).round() as i64, (decay * 100.0).round() as i64);
            if key != self.key { self.key = key; self.eng.start_gen(Box::new(HallGen::new(size, decay, sr))); }
            self.pre_s.target = (v[2] / 1000.0).clamp(0.0, 0.2) * sr;
            self.lp.set(Mode::Lp, clamp_hz(v[3], sr), Q_DEFAULT, 0.0, sr);
            self.hp.set(Mode::Hp, clamp_hz(v[4], sr), Q_DEFAULT, 0.0, sr);
            let (d, w) = equal_power(v[6] / 100.0);
            self.dry.target = d; self.wet.target = w * db_to_gain(v[5]);
        }
        self.eng.pump(l.len());
        for i in 0..l.len() {
            let (xl, xr) = (l[i] as f64, r[i] as f64);
            self.pre[0].push(xl); self.pre[1].push(xr);
            let pd = self.pre_s.next();
            let a = self.hp.tick(0, pre_tap(&self.pre[0], pd));
            let b = self.hp.tick(1, pre_tap(&self.pre[1], pd));
            let (cl, cr) = self.eng.tick(a as f32, b as f32);
            let (yl, yr) = (self.lp.tick(0, cl as f64), self.lp.tick(1, cr as f64));
            let (d, w) = (self.dry.next(), self.wet.next());
            l[i] = (xl * d + yl * w) as f32; r[i] = (xr * d + yr * w) as f32;
        }
    }
}

// ═══ spaces — irMode, irIndex, space, size, damp, preDelay, width, mix ═════════
pub struct Spaces { sr: f64, p: P<8>, pre: [DelayLine; 2], pre_s: Smooth, eng: ConvEngine, key: [i64; 5], up: Upload, dry: Smooth, wet: Smooth }
impl Spaces {
    pub fn new(sr: f64) -> Self {
        Self { sr, p: P::new([0.0, 0.0, 6.0, 1.0, 0.2, 15.0, 100.0, 30.0]), pre: [DelayLine::new((0.3 * sr) as usize), DelayLine::new((0.3 * sr) as usize)], pre_s: Smooth::new(0.0, 60.0, sr), eng: ConvEngine::new(sr), key: [-1; 5], up: Upload::default(), dry: Smooth::new(1.0, 20.0, sr), wet: Smooth::new(0.0, 20.0, sr) }
    }
}
/// The IR a Spaces/Cosmos setting asks for: (key, generator or library build).
fn space_ir(sr: f64, library: bool, up: &Upload, space: f64, size: f64, damp: f64, width: f64, reverse: bool) -> ([i64; 5], Result<Box<dyn IrGen>, Builder>) {
    let rv = reverse as i64;
    if library && up.ready() { return ([1, up.version as i64, rv, 0, 0], Err(up.builder(reverse, sr))); }
    // Library selected but not here yet → the TS placeholder (Wood Room, size 1, damp 0.3).
    let (sp, sz, dp, wd) = if library { (0.0, 1.0, 0.3, 1.0) } else { (space.round().clamp(0.0, 11.0), size, damp, width) };
    let key = [0, sp as i64, (sz * 100.0).round() as i64, (dp * 100.0).round() as i64 * 1000 + (wd * 100.0).round() as i64, rv];
    (key, Ok(Box::new(SpaceGen::new(sp, sz, dp, wd, reverse, sr))))
}
impl Device for Spaces {
    fn conv(&mut self) -> Option<&mut ConvEngine> { Some(&mut self.eng) }
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn ir_begin(&mut self, frames: usize, channels: usize) { self.up.begin(frames, channels, self.sr); }
    fn ir_write(&mut self, ch: usize, off: usize, data: &[f32]) { self.up.write(ch, off, data); }
    fn ir_end(&mut self) { if self.up.end() { self.p.dirty = true; } }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let sr = self.sr;
        if self.p.take() {
            let v = self.p.v;
            let (key, job) = space_ir(sr, v[0] > 0.5, &self.up, v[2], v[3].clamp(0.25, 2.0), v[4].clamp(0.0, 1.0), (v[6] / 100.0).clamp(0.0, 1.0), false);
            if key != self.key { self.key = key; match job { Ok(g) => self.eng.start_gen(g), Err(b) => self.eng.start(b) } }
            self.pre_s.target = (v[5] / 1000.0).clamp(0.0, 0.25) * sr;
            let (d, w) = equal_power(v[7] / 100.0);
            self.dry.target = d; self.wet.target = w;
        }
        self.eng.pump(l.len());
        for i in 0..l.len() {
            let (xl, xr) = (l[i] as f64, r[i] as f64);
            self.pre[0].push(xl); self.pre[1].push(xr);
            let pd = self.pre_s.next();
            let (cl, cr) = self.eng.tick(pre_tap(&self.pre[0], pd) as f32, pre_tap(&self.pre[1], pd) as f32);
            let (d, w) = (self.dry.next(), self.wet.next());
            l[i] = (xl * d + cl as f64 * w) as f32; r[i] = (xr * d + cr as f64 * w) as f32;
        }
    }
}

// ═══ cosmos — irMode, irIndex, space, size, time, feedback, shimmer, shimmerFreq,
//              diffusion, tone, preDelay, reverse, mix ═════════════════════════════
pub struct Cosmos {
    sr: f64, p: P<13>, eng: ConvEngine, key: [i64; 5], up: Upload,
    pre: [DelayLine; 2], pre_s: Smooth, fbl: [DelayLine; 2], fb_s: Smooth,
    diff: [Svf; 3], sh_bp: Svf, dc: DcBlock, tone: Svf, dry: Smooth, wet: Smooth,
}
impl Cosmos {
    pub fn new(sr: f64) -> Self {
        Self {
            sr, p: P::new([0.0, 0.0, 6.0, 1.4, 120.0, 55.0, 40.0, 1200.0, 60.0, 7000.0, 40.0, 0.0, 45.0]),
            eng: ConvEngine::new(sr), key: [-1; 5], up: Upload::default(),
            pre: [DelayLine::new((0.45 * sr) as usize), DelayLine::new((0.45 * sr) as usize)], pre_s: Smooth::new(0.0, 60.0, sr),
            fbl: [DelayLine::new(sr as usize), DelayLine::new(sr as usize)], fb_s: Smooth::new(0.0, 60.0, sr),
            diff: [Svf::default(); 3], sh_bp: Svf::default(), dc: DcBlock::new(20.0, sr), tone: Svf::default(),
            dry: Smooth::new(1.0, 20.0, sr), wet: Smooth::new(0.0, 20.0, sr),
        }
    }
}
impl Device for Cosmos {
    fn conv(&mut self) -> Option<&mut ConvEngine> { Some(&mut self.eng) }
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn ir_begin(&mut self, frames: usize, channels: usize) { self.up.begin(frames, channels, self.sr); }
    fn ir_write(&mut self, ch: usize, off: usize, data: &[f32]) { self.up.write(ch, off, data); }
    fn ir_end(&mut self) { if self.up.end() { self.p.dirty = true; } }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let sr = self.sr; let v = self.p.v;
        if self.p.take() {
            let (key, job) = space_ir(sr, v[0] > 0.5, &self.up, v[2], v[3].clamp(0.5, 2.0), 0.2, 1.0, v[11] > 0.5);
            if key != self.key { self.key = key; match job { Ok(g) => self.eng.start_gen(g), Err(b) => self.eng.start(b) } }
            self.pre_s.target = (v[10] / 1000.0).clamp(0.0, 0.4) * sr;
            self.fb_s.target = (v[4] / 1000.0).clamp(0.02, 0.9) * sr;
            let q = 1.0 + (v[8] / 100.0).clamp(0.0, 1.0) * 6.0;
            for (k, a) in self.diff.iter_mut().enumerate() { a.set(Mode::Allpass, 400.0 + k as f64 * 900.0, q, 0.0, sr); }
            self.sh_bp.set(Mode::Bp, clamp_hz(v[7], sr), 1.2, 0.0, sr);
            self.tone.set(Mode::Lp, clamp_hz(v[9], sr), Q_DEFAULT, 0.0, sr);
            let (d, w) = equal_power(v[12] / 100.0);
            self.dry.target = d; self.wet.target = w;
        }
        let fb = (v[5] / 100.0).clamp(0.0, 0.92);
        let sh = (v[6] / 100.0).clamp(0.0, 0.9);
        self.eng.pump(l.len());
        for i in 0..l.len() {
            let x = [l[i] as f64, r[i] as f64];
            let td = (self.fb_s.next() - 1.0).max(1.0);
            let pd = self.pre_s.next();
            let mut v2 = [0.0; 2];
            for ch in 0..2 {
                let fbd = self.fbl[ch].tap_frac(td);
                // Octave-up ghost: |band| — DC-blocked so the loop can't creep, then soft-limited.
                let oct = self.dc.tick(ch, self.sh_bp.tick(ch, fbd).abs());
                let inp = x[ch] + soft(fb * fbd + sh * oct, 2.0);
                self.pre[ch].push(inp);
                let mut s = pre_tap(&self.pre[ch], pd);
                for a in self.diff.iter_mut() { s = a.tick(ch, s); }
                v2[ch] = s;
            }
            let (cl, cr) = self.eng.tick(v2[0] as f32, v2[1] as f32);
            let y = [self.tone.tick(0, cl as f64), self.tone.tick(1, cr as f64)];
            self.fbl[0].push(y[0]); self.fbl[1].push(y[1]);
            let (d, w) = (self.dry.next(), self.wet.next());
            l[i] = (x[0] * d + y[0] * w) as f32; r[i] = (x[1] * d + y[1] * w) as f32;
        }
    }
}

// ═══ delay — time, feedback, tone, spread, wetGain, mix ═══════════════════════
/// Two mono lines on the L+R sum (that is what the Web Audio version's merger produced): line A
/// to the left, line B (time × (1 + spread), tone × 0.92) to the right.
pub struct Delay { sr: f64, p: P<6>, dl: [DelayLine; 2], lp: [Svf; 2], t: [Smooth; 2], fbs: [f64; 2], dry: Smooth, wet: Smooth }
impl Delay {
    pub fn new(sr: f64) -> Self {
        Self { sr, p: P::new([350.0, 35.0, 4000.0, 12.0, 0.0, 25.0]), dl: [DelayLine::new((3.1 * sr) as usize), DelayLine::new((3.1 * sr) as usize)], lp: [Svf::default(); 2], t: [Smooth::new(0.0, 80.0, sr), Smooth::new(0.0, 80.0, sr)], fbs: [0.0; 2], dry: Smooth::new(1.0, 20.0, sr), wet: Smooth::new(0.0, 20.0, sr) }
    }
}
impl Device for Delay {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let sr = self.sr; let v = self.p.v;
        if self.p.take() {
            let time = (v[0] / 1000.0).clamp(0.001, 2.0);
            let spread = (v[3] / 100.0).clamp(0.0, 0.5);
            self.t[0].target = time * sr; self.t[1].target = (time * (1.0 + spread)).min(2.0) * sr;
            self.lp[0].set(Mode::Lp, clamp_hz(v[2], sr), Q_DEFAULT, 0.0, sr);
            self.lp[1].set(Mode::Lp, clamp_hz(v[2] * 0.92, sr), Q_DEFAULT, 0.0, sr);
            let (d, w) = equal_power(v[5] / 100.0);
            self.dry.target = d; self.wet.target = w * db_to_gain(v[4]);
        }
        let fb = (v[1] / 100.0).clamp(0.0, 0.985);
        for i in 0..l.len() {
            let (xl, xr) = (l[i] as f64, r[i] as f64);
            let m = (xl + xr) * 0.5;
            let mut y = [0.0; 2];
            for k in 0..2 {
                let t = (self.t[k].next() - 1.0).max(1.0);
                y[k] = self.lp[k].tick(0, self.dl[k].tap_frac(t));
                self.dl[k].push(m + fb * self.fbs[k]);
                self.fbs[k] = y[k].clamp(-4.0, 4.0);
            }
            let (d, w) = (self.dry.next(), self.wet.next());
            l[i] = (xl * d + y[0] * w) as f32; r[i] = (xr * d + y[1] * w) as f32;
        }
    }
}

// ═══ echo — time, feedback, mode, pingpong, spread, tone, lowcut, wow, duck, width, mix ═
/// Two stereo lines with a straight/cross feedback matrix (ping-pong), per-mode colour in the loop
/// (Modern clean, Tape and Analog saturate and darken, Diffuse smears through allpasses), wow and
/// an input-keyed duck on the wet bus.
pub struct Echo {
    sr: f64, p: P<11>, dl: [[DelayLine; 2]; 2], ap: [[Svf; 2]; 2], lp: [Svf; 2], hp: [Svf; 2],
    ad: [[Adaa; 2]; 2], sat: Option<Sat>, prev: [[f64; 2]; 2], t: [Smooth; 2], wow: Lfo, env: Svf,
    dry: Smooth, wet: Smooth,
}
impl Echo {
    pub fn new(sr: f64) -> Self {
        let dl = || [DelayLine::new((4.2 * sr) as usize), DelayLine::new((4.2 * sr) as usize)];
        Self {
            sr, p: P::new([350.0, 40.0, 0.0, 0.0, 15.0, 5200.0, 120.0, 0.0, 0.0, 100.0, 30.0]),
            dl: [dl(), dl()], ap: [[Svf::default(); 2]; 2], lp: [Svf::default(); 2], hp: [Svf::default(); 2],
            ad: [[Adaa::default(); 2]; 2], sat: None, prev: [[0.0; 2]; 2], t: [Smooth::new(0.0, 80.0, sr), Smooth::new(0.0, 80.0, sr)],
            wow: Lfo::default(), env: Svf::default(), dry: Smooth::new(1.0, 20.0, sr), wet: Smooth::new(0.0, 20.0, sr),
        }
    }
}
impl Device for Echo {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let sr = self.sr; let v = self.p.v;
        let time = (v[0] / 1000.0).clamp(0.005, 3.5);
        let mode = v[2].round().clamp(0.0, 3.0) as i32;
        if self.p.take() {
            let spread = (v[4] / 100.0).clamp(0.0, 0.5);
            self.t[0].target = time * sr; self.t[1].target = (time * (1.0 + spread)).min(3.9) * sr;
            self.sat = match mode { 1 => Some(Sat::new(SatType::Classic, 0.14, 0.1)), 2 => Some(Sat::new(SatType::Classic, 0.22, 0.0)), _ => None };
            for line in self.ap.iter_mut() { line[0].set(Mode::Allpass, 900.0, 4.0, 0.0, sr); line[1].set(Mode::Allpass, 2600.0, 4.0, 0.0, sr); }
            let base = clamp_hz(v[5], sr);
            let tone = match mode { 1 => base * 0.8, 2 => base * 0.6, _ => base };
            self.lp[0].set(Mode::Lp, clamp_hz(tone, sr), Q_DEFAULT, 0.0, sr);
            self.lp[1].set(Mode::Lp, clamp_hz(tone * 0.92, sr), Q_DEFAULT, 0.0, sr);
            for h in self.hp.iter_mut() { h.set(Mode::Hp, clamp_hz(v[6], sr), Q_DEFAULT, 0.0, sr); }
            self.env.set(Mode::Lp, 12.0, Q_DEFAULT, 0.0, sr);
            let (d, w) = equal_power(v[10] / 100.0);
            self.dry.target = d; self.wet.target = w;
        }
        let fb = (v[1] / 100.0).clamp(0.0, 0.98);
        let pp = (v[3] / 100.0).clamp(0.0, 1.0);
        let (straight, cross) = (fb * (1.0 - pp), fb * pp);
        let wow_hz = if mode == 1 { 0.7 } else { 5.5 };
        let wow_depth = v[7].clamp(0.0, 1.0) * time * 0.02 * sr;
        let width = (v[9] / 100.0).clamp(0.0, 1.0);
        let duck = (v[8] / 100.0).clamp(0.0, 1.0) * 3.0;
        let diffuse = mode == 3;
        for i in 0..l.len() {
            let x = [l[i] as f64, r[i] as f64];
            let w = self.wow.sine(wow_hz, sr) * wow_depth;
            let ts = [self.t[0].next(), self.t[1].next()];
            let mut out = [[0.0; 2]; 2];
            for line in 0..2 {
                let t = (ts[line] + w - 1.0).max(1.0);
                for ch in 0..2 {
                    let mut s = self.dl[line][ch].tap_frac(t);
                    if diffuse { s = self.ap[line][0].tick(ch, s); s = self.ap[line][1].tick(ch, s); }
                    s = self.lp[line].tick(ch, s);
                    s = self.hp[line].tick(ch, s);
                    if let Some(sat) = self.sat { s = self.ad[line][ch].tick(&sat, s); }
                    out[line][ch] = s;
                }
            }
            for line in 0..2 {
                for ch in 0..2 {
                    let fbv = straight * self.prev[line][ch] + cross * self.prev[1 - line][ch];
                    self.dl[line][ch].push(x[ch] + fbv.clamp(-4.0, 4.0));
                }
            }
            self.prev = out;
            let (al, ar) = pan_stereo(out[0][0], out[0][1], -width);
            let (bl, br) = pan_stereo(out[1][0], out[1][1], width);
            let e = 0.5 * (self.env.tick(0, x[0].abs()) + self.env.tick(1, x[1].abs()));
            let g = (1.0 - duck * e).max(0.0);
            let (d, wg) = (self.dry.next(), self.wet.next() * g);
            l[i] = (x[0] * d + (al + bl) * wg) as f32; r[i] = (x[1] * d + (ar + br) * wg) as f32;
        }
    }
}

// ═══ freeze — size, spray, rate, freeze, tone, mix ════════════════════════════
const TAPS: usize = 4;
pub struct Freeze { sr: f64, p: P<6>, dl: [DelayLine; 2], lfo: [Lfo; TAPS], tone: Svf, fbs: [f64; 2], size: Smooth, dry: Smooth, wet: Smooth }
impl Freeze {
    pub fn new(sr: f64) -> Self {
        Self { sr, p: P::new([200.0, 0.3, 0.4, 0.5, 6000.0, 45.0]), dl: [DelayLine::new((3.0 * sr) as usize), DelayLine::new((3.0 * sr) as usize)], lfo: std::array::from_fn(|_| Lfo::default()), tone: Svf::default(), fbs: [0.0; 2], size: Smooth::new(0.2, 80.0, sr), dry: Smooth::new(1.0, 20.0, sr), wet: Smooth::new(0.0, 20.0, sr) }
    }
}
impl Device for Freeze {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let sr = self.sr; let v = self.p.v;
        if self.p.take() {
            self.size.target = (v[0] / 1000.0).clamp(0.02, 1.5);
            self.tone.set(Mode::Lp, clamp_hz(v[4], sr), Q_DEFAULT, 0.0, sr);
            let (d, w) = equal_power(v[5] / 100.0);
            self.dry.target = d; self.wet.target = w;
        }
        let spray = v[1].clamp(0.0, 1.0);
        let rate = v[2].clamp(0.05, 4.0);
        let fb = 0.3 + v[3].clamp(0.0, 1.0) * 0.69;
        for i in 0..l.len() {
            let x = [l[i] as f64, r[i] as f64];
            let size = self.size.next();
            let (mut wl, mut wr) = (0.0, 0.0);
            let mut sum = [0.0; 2];
            for k in 0..TAPS {
                let m = self.lfo[k].sine((rate * (0.7 + k as f64 * 0.15)).clamp(0.01, 40.0), sr);
                let d = ((size * (0.5 + k as f64 / TAPS as f64) + m * spray * size * 0.4) * sr - 1.0).max(1.0);
                let (a, b) = (self.dl[0].tap_frac(d), self.dl[1].tap_frac(d));
                sum[0] += a; sum[1] += b;
                let (pl, pr) = pan_stereo(a, b, (k as f64 / (TAPS - 1) as f64) * 2.0 - 1.0);
                wl += pl; wr += pr;
            }
            for ch in 0..2 {
                self.dl[ch].push(x[ch] + fb * self.fbs[ch]);
                // Normalised tap sum: the loop gain is `fb` at most, so 100 % holds without running away.
                self.fbs[ch] = soft(self.tone.tick(ch, sum[ch] / TAPS as f64), 3.0);
            }
            let (d, w) = (self.dry.next(), self.wet.next());
            l[i] = (x[0] * d + wl * w) as f32; r[i] = (x[1] * d + wr * w) as f32;
        }
    }
}

// ═══ vocoder — carrier, detune, breath, tightness, depth, mix ═════════════════
const VOC: usize = 20;
#[inline(always)]
fn blep(p: f64, dt: f64) -> f64 {
    if p < dt { let t = p / dt; 2.0 * t - t * t - 1.0 } else if p > 1.0 - dt { let t = (p - 1.0) / dt; t * t + 2.0 * t + 1.0 } else { 0.0 }
}
pub struct Vocoder { sr: f64, p: P<6>, modbp: [Svf; VOC], envlp: [Svf; VOC], carbp: [Svf; VOC], pa: f64, pb: f64, rng: Rng, dry: Smooth, wet: Smooth }
impl Vocoder {
    pub fn new(sr: f64) -> Self {
        let mut s = Self { sr, p: P::new([110.0, 8.0, 0.08, 4.5, 8.0, 100.0]), modbp: [Svf::default(); VOC], envlp: [Svf::default(); VOC], carbp: [Svf::default(); VOC], pa: 0.0, pb: 0.0, rng: Rng(0x2545_F491), dry: Smooth::new(0.0, 20.0, sr), wet: Smooth::new(1.0, 20.0, sr) };
        for i in 0..VOC {
            let f = 150.0 * (7000.0f64 / 150.0).powf(i as f64 / (VOC - 1) as f64);
            s.modbp[i].set(Mode::Bp, f, 4.5, 0.0, sr);
            s.envlp[i].set(Mode::Lp, 18.0, Q_DEFAULT, 0.0, sr);
        }
        s
    }
}
impl Device for Vocoder {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let sr = self.sr; let v = self.p.v;
        if self.p.take() {
            let q = v[3].clamp(2.0, 14.0);
            for i in 0..VOC { let f = 150.0 * (7000.0f64 / 150.0).powf(i as f64 / (VOC - 1) as f64); self.carbp[i].set(Mode::Bp, f, q, 0.0, sr); }
            let (d, w) = equal_power(v[5] / 100.0);
            self.dry.target = d; self.wet.target = w;
        }
        let pitch = v[0].clamp(40.0, 400.0);
        let (dta, dtb) = (pitch / sr, pitch * 2f64.powf(v[1].clamp(0.0, 40.0) / 1200.0) / sr);
        let breath = v[2].clamp(0.0, 0.5);
        let depth = v[4].clamp(1.0, 20.0);
        for i in 0..l.len() {
            let (xl, xr) = (l[i] as f64, r[i] as f64);
            let car = (2.0 * self.pa - 1.0 - blep(self.pa, dta)) + (2.0 * self.pb - 1.0 - blep(self.pb, dtb)) + breath * self.rng.next();
            self.pa += dta; if self.pa >= 1.0 { self.pa -= 1.0; }
            self.pb += dtb; if self.pb >= 1.0 { self.pb -= 1.0; }
            let mut wet = 0.0;
            for b in 0..VOC {
                let el = self.envlp[b].tick(0, self.modbp[b].tick(0, xl).abs());
                let er = self.envlp[b].tick(1, self.modbp[b].tick(1, xr).abs());
                wet += self.carbp[b].tick(0, car) * depth * 0.5 * (el + er);
            }
            let (d, w) = (self.dry.next(), self.wet.next());
            l[i] = (xl * d + wet * w) as f32; r[i] = (xr * d + wet * w) as f32;
        }
    }
}

// ═══ deess — frequency, threshold, amount ════════════════════════════════════
pub struct Deess { sr: f64, p: P<3>, lo: Lr4, hi: Lr4, core: CompCore }
impl Deess { pub fn new(sr: f64) -> Self { Self { sr, p: P::new([6000.0, -28.0, 5.0]), lo: Lr4::new(false, 6000.0, sr), hi: Lr4::new(true, 6000.0, sr), core: CompCore::new() } } }
impl Device for Deess {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn gr_db(&self) -> f64 { self.core.gs }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let sr = self.sr;
        if self.p.take() {
            let v = self.p.v; let f = clamp_hz(v[0], sr);
            self.lo.set(false, f, sr); self.hi.set(true, f, sr);
            self.core.set(v[1], v[2].max(1.0), 2.0, 0.0005, 0.04, sr);
        }
        for i in 0..l.len() {
            let (xl, xr) = (l[i] as f64, r[i] as f64);
            let (hl, hr) = (self.hi.tick(0, xl), self.hi.tick(1, xr));
            let (ll, lr) = (self.lo.tick(0, xl), self.lo.tick(1, xr));
            let g = db_to_gain(self.core.tick(peak_db(hl, hr)));
            l[i] = (ll + hl * g) as f32; r[i] = (lr + hr * g) as f32;
        }
    }
}

// ═══ dehum — fundamental, harmonics, q ═══════════════════════════════════════
pub struct Dehum { sr: f64, p: P<3>, n: [Svf; 8], active: usize }
impl Dehum { pub fn new(sr: f64) -> Self { Self { sr, p: P::new([60.0, 6.0, 30.0]), n: [Svf::default(); 8], active: 0 } } }
impl Device for Dehum {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let sr = self.sr;
        if self.p.take() {
            let v = self.p.v;
            self.active = (v[1].round().clamp(0.0, 8.0)) as usize;
            let q = v[2].max(5.0);
            for (i, n) in self.n.iter_mut().enumerate() { n.set(Mode::Notch, clamp_hz(v[0] * (i + 1) as f64, sr), q, 0.0, sr); }
        }
        let k = self.active;
        for i in 0..l.len() {
            let (mut a, mut b) = (l[i] as f64, r[i] as f64);
            for n in self.n.iter_mut().take(k) { a = n.tick(0, a); b = n.tick(1, b); }
            l[i] = a as f32; r[i] = b as f32;
        }
    }
}

// ═══ pristine — cliff, shimmer, shimmerHz, dehiss, rebuild, transients, width, monoBelow ═
/// First-order antiderivative anti-aliasing for y = x·|x| (the octave-up rebuild shaper).
#[derive(Clone, Copy, Default)]
struct SqAdaa { x1: f64, f1: f64 }
impl SqAdaa {
    #[inline(always)]
    fn tick(&mut self, x: f64) -> f64 {
        let big = x * x * x.abs() / 3.0;
        let d = x - self.x1;
        let y = if d.abs() < 1e-6 { let m = 0.5 * (x + self.x1); m * m.abs() } else { (big - self.f1) / d };
        self.x1 = x; self.f1 = big;
        y
    }
}
pub struct Pristine {
    sr: f64, p: P<8>, cliff: Svf, sh_bp: Svf, sh_rest: Svf, sh: CompCore, hiss: Svf,
    sbr_bp: Svf, sbr_sh: [SqAdaa; 2], sbr_hp: Svf, punch: CompCore, punch_mk: f64, img: Imager,
}
impl Pristine {
    pub fn new(sr: f64) -> Self {
        let mut punch = CompCore::new();
        punch.set(-34.0, 1.6, 8.0, 0.02, 0.12, sr);
        let mk = punch.compat_makeup_db();
        Self {
            sr, p: P::new([15800.0, 0.5, 6000.0, 0.3, 0.4, 0.35, 115.0, 110.0]),
            cliff: Svf::default(), sh_bp: Svf::default(), sh_rest: Svf::default(), sh: CompCore::new(), hiss: Svf::default(),
            sbr_bp: Svf::default(), sbr_sh: [SqAdaa::default(); 2], sbr_hp: Svf::default(), punch, punch_mk: mk, img: Imager::new(sr),
        }
    }
}
impl Device for Pristine {
    fn set_param(&mut self, i: usize, v: f64) { self.p.set(i, v); }
    fn gr_db(&self) -> f64 { self.sh.gs }
    fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let sr = self.sr; let v = self.p.v;
        if self.p.take() {
            let cliff = clamp_hz(v[0], sr);
            self.cliff.set(Mode::Lp, cliff, qdb(0.9), 0.0, sr);
            let s = v[1].clamp(0.0, 1.0);
            let shz = clamp_hz(v[2], sr);
            self.sh_bp.set(Mode::Bp, shz, 1.2, 0.0, sr);
            self.sh_rest.set(Mode::Notch, shz, 1.2, 0.0, sr);
            self.sh.set(-18.0 - s * 26.0, 1.0 + s * 7.0, 6.0, 0.002, 0.06, sr);
            self.hiss.set(Mode::HighShelf, 9000f64.min(sr * 0.45), std::f64::consts::FRAC_1_SQRT_2, -(v[3].clamp(0.0, 1.0) * 9.0), sr);
            self.sbr_bp.set(Mode::Bp, clamp_hz(cliff * 0.55, sr), 0.8, 0.0, sr);
            self.sbr_hp.set(Mode::Hp, clamp_hz(cliff * 0.9, sr), qdb(0.7), 0.0, sr);
            self.img.set_param(0, v[6]); self.img.set_param(1, v[7]);
        }
        let rebuild = v[4].clamp(0.0, 1.0) * 0.5;
        let punch = v[5].clamp(0.0, 1.0);
        let (pmix, body) = (punch * 0.9, 1.0 - punch * 0.25);
        for i in 0..l.len() {
            let x = [l[i] as f64, r[i] as f64];
            let c = [self.cliff.tick(0, x[0]), self.cliff.tick(1, x[1])];
            let b = [self.sh_bp.tick(0, c[0]), self.sh_bp.tick(1, c[1])];
            let gs = db_to_gain(self.sh.tick(peak_db(b[0], b[1])));
            let mut sum = [0.0; 2];
            for ch in 0..2 {
                let h = self.hiss.tick(ch, b[ch] * gs + self.sh_rest.tick(ch, c[ch]));
                let s = self.sbr_hp.tick(ch, self.sbr_sh[ch].tick(self.sbr_bp.tick(ch, h))) * rebuild;
                sum[ch] = h + s;
            }
            let gp = db_to_gain(self.punch.tick(peak_db(sum[0], sum[1])) + self.punch_mk);
            let k = body + gp * pmix;
            l[i] = (sum[0] * k) as f32; r[i] = (sum[1] * k) as f32;
        }
        self.img.process(l, r);
    }
}
