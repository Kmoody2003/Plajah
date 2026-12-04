// Zero-latency partitioned convolution for The Pressing's reverbs (batch 3).
//
// Three tiers per IR channel:
//   • head   IR[0, 128)      — direct time-domain FIR, so the output has no latency at all;
//   • level A IR[128, 4096)  — uniform partitions of 128 (FFT 256), one block of lag hidden by
//                               starting at offset 128;
//   • level B IR[4096, end)  — partitions of 2048 (FFT 4096). Starting at offset 4096 gives a full
//                               2048-sample period of slack, so the long-tail multiply-adds are
//                               spread evenly over the 16 small blocks of a period (no spikes on
//                               the audio thread; only one 4096 FFT + one IFFT per period).
//
// Chrome's ConvolverNode normalises every IR (power-based, -58 dB calibration at 44.1 kHz); the
// same scale is applied here so saved mixes keep their reverb level.
//
// IRs build incrementally (`Builder`), a slice per process() call, and the new convolver takes
// over with an input crossfade while the old one rings out its tail — moving a reverb knob never
// cuts the tail and never stalls the audio thread.

use std::f64::consts::PI;

#[derive(Clone, Copy, Default)]
pub struct C { pub re: f32, pub im: f32 }
impl C {
    #[inline(always)] fn add(self, o: C) -> C { C { re: self.re + o.re, im: self.im + o.im } }
    #[inline(always)] fn sub(self, o: C) -> C { C { re: self.re - o.re, im: self.im - o.im } }
    #[inline(always)] fn mul(self, o: C) -> C { C { re: self.re * o.re - self.im * o.im, im: self.re * o.im + self.im * o.re } }
    #[inline(always)] fn conj(self) -> C { C { re: self.re, im: -self.im } }
    #[inline(always)] fn scale(self, s: f32) -> C { C { re: self.re * s, im: self.im * s } }
}

/// Complex radix-2 FFT (size m), in place.
struct CFft { m: usize, tw: Vec<C>, rev: Vec<u32> }
impl CFft {
    fn new(m: usize) -> Self {
        let bits = m.trailing_zeros();
        let rev = (0..m as u32).map(|i| if bits == 0 { 0 } else { i.reverse_bits() >> (32 - bits) }).collect();
        let tw = (0..m / 2).map(|k| { let a = -2.0 * PI * k as f64 / m as f64; C { re: a.cos() as f32, im: a.sin() as f32 } }).collect();
        Self { m, tw, rev }
    }
    fn run(&self, a: &mut [C], inverse: bool) {
        let m = self.m;
        for i in 0..m { let j = self.rev[i] as usize; if j > i { a.swap(i, j); } }
        let mut len = 2;
        while len <= m {
            let half = len / 2; let step = m / len;
            let mut i = 0;
            while i < m {
                for j in 0..half {
                    let w = self.tw[j * step]; let w = if inverse { w.conj() } else { w };
                    let u = a[i + j]; let v = a[i + j + half].mul(w);
                    a[i + j] = u.add(v); a[i + j + half] = u.sub(v);
                }
                i += len;
            }
            len <<= 1;
        }
    }
}

/// Real FFT of size n via a complex FFT of size n/2. Spectra hold n/2 + 1 bins.
pub struct RFft { n: usize, c: CFft, w: Vec<C>, z: Vec<C> }
impl RFft {
    pub fn new(n: usize) -> Self {
        let m = n / 2;
        let w = (0..=m).map(|k| { let a = -2.0 * PI * k as f64 / n as f64; C { re: a.cos() as f32, im: a.sin() as f32 } }).collect();
        Self { n, c: CFft::new(m), w, z: vec![C::default(); m] }
    }
    pub fn forward(&mut self, x: &[f32], out: &mut [C]) {
        let m = self.n / 2;
        for k in 0..m { self.z[k] = C { re: x[2 * k], im: x[2 * k + 1] }; }
        self.c.run(&mut self.z, false);
        for k in 0..=m {
            let zk = self.z[k % m]; let zmk = self.z[(m - k) % m].conj();
            let e = zk.add(zmk).scale(0.5);
            let d = zk.sub(zmk); // O = d · (−i/2)
            let o = C { re: d.im * 0.5, im: -d.re * 0.5 };
            out[k] = e.add(self.w[k].mul(o));
        }
    }
    pub fn inverse(&mut self, spec: &[C], x: &mut [f32]) {
        let m = self.n / 2;
        for k in 0..m {
            let xk = spec[k]; let xmk = spec[m - k].conj();
            let e = xk.add(xmk).scale(0.5);
            let o = xk.sub(xmk).scale(0.5).mul(self.w[k].conj());
            self.z[k] = C { re: e.re - o.im, im: e.im + o.re }; // E + i·O
        }
        self.c.run(&mut self.z, true);
        let s = 1.0 / m as f32;
        for k in 0..m { x[2 * k] = self.z[k].re * s; x[2 * k + 1] = self.z[k].im * s; }
    }
}

const HEAD: usize = 128;
const LA: usize = 128;
const A_END: usize = 4096;
const LB: usize = 2048;
const SUB: usize = LB / LA; // small blocks per big period

/// One IR channel's convolver.
pub struct PartConv {
    head: Vec<f32>, hist: Vec<f32>, hi: usize,
    a_n: usize, a_h: Vec<C>, a_fdl: Vec<C>, a_new: usize, a_in: Vec<f32>, a_out: Vec<f32>, a_acc: Vec<C>, a_tmp: Vec<f32>,
    b_n: usize, b_h: Vec<C>, b_fdl: Vec<C>, b_new: usize, b_in: Vec<f32>, b_cur: Vec<f32>, b_acc: Vec<C>, b_tmp: Vec<f32>,
    pos: usize, blk: usize,
}

const AB: usize = LA + 1; // bins per A partition (FFT 256)
const BB: usize = LB + 1; // bins per B partition (FFT 4096)

impl PartConv {
    /// Allocate for an IR of `len` samples (partitions are filled by `load`).
    pub fn alloc(len: usize) -> Self {
        let a_n = if len > HEAD { (len.min(A_END) - HEAD).div_ceil(LA) } else { 0 };
        let b_n = if len > A_END { (len - A_END).div_ceil(LB) } else { 0 };
        Self {
            head: vec![0.0; len.min(HEAD)], hist: vec![0.0; 2 * HEAD], hi: 0,
            // Partition spectra and delay lines grow one partition per load task (no big zeroing
            // pass on the audio thread when a long IR is swapped in live).
            a_n, a_h: Vec::with_capacity(a_n * AB), a_fdl: Vec::with_capacity(a_n * AB), a_new: 0,
            a_in: vec![0.0; 2 * LA], a_out: vec![0.0; LA], a_acc: vec![C::default(); AB], a_tmp: vec![0.0; 2 * LA],
            b_n, b_h: Vec::with_capacity(b_n * BB), b_fdl: Vec::with_capacity(b_n * BB), b_new: 0,
            b_in: vec![0.0; 2 * LB], b_cur: vec![0.0; LB], b_acc: vec![C::default(); BB], b_tmp: vec![0.0; 2 * LB],
            pos: 0, blk: 0,
        }
    }
    /// Number of load tasks (head + A partitions + B partitions) and their cost in "units"
    /// (one A partition FFT = 1, one B partition FFT = 16).
    pub fn tasks(&self) -> usize { 1 + self.a_n + self.b_n }
    pub fn task_cost(&self, t: usize) -> usize { if t <= self.a_n { 1 } else { 16 } }
    /// Fill task `t` from the IR (`ir(i)` returns sample i, or 0 past the end).
    pub fn load(&mut self, t: usize, ir: &dyn Fn(usize) -> f32, fa: &mut RFft, fb: &mut RFft) {
        if t == 0 { for (i, h) in self.head.iter_mut().enumerate() { *h = ir(i); } return; }
        if t <= self.a_n {
            let m = t - 1; let off = HEAD + m * LA;
            let mut buf = [0.0f32; 2 * LA];
            for i in 0..LA { buf[i] = ir(off + i); }
            debug_assert_eq!(self.a_h.len(), m * AB);
            self.a_h.resize((m + 1) * AB, C::default()); self.a_fdl.resize((m + 1) * AB, C::default());
            fa.forward(&buf, &mut self.a_h[m * AB..(m + 1) * AB]);
            return;
        }
        let m = t - 1 - self.a_n; let off = A_END + m * LB;
        let mut buf = vec![0.0f32; 2 * LB];
        for i in 0..LB { buf[i] = ir(off + i); }
        debug_assert_eq!(self.b_h.len(), m * BB);
        self.b_h.resize((m + 1) * BB, C::default()); self.b_fdl.resize((m + 1) * BB, C::default());
        fb.forward(&buf, &mut self.b_h[m * BB..(m + 1) * BB]);
    }

    #[inline(always)]
    pub fn tick(&mut self, x: f32, fa: &mut RFft, fb: &mut RFft) -> f32 {
        // Direct head (history stored newest-first, doubled so the window is contiguous).
        self.hi = (self.hi + HEAD - 1) % HEAD;
        self.hist[self.hi] = x; self.hist[self.hi + HEAD] = x;
        let win = &self.hist[self.hi..self.hi + self.head.len()];
        let mut y = 0.0f32;
        for (h, s) in self.head.iter().zip(win) { y += h * s; }
        y += self.a_out[self.pos] + self.b_cur[self.blk * LA + self.pos];
        self.a_in[LA + self.pos] = x;
        self.b_in[LB + self.blk * LA + self.pos] = x;
        self.pos += 1;
        if self.pos == LA { self.pos = 0; self.block_done(fa, fb); }
        y
    }

    fn block_done(&mut self, fa: &mut RFft, fb: &mut RFft) {
        // Level A: output for the next small block.
        if self.a_n > 0 {
            let n = self.a_n;
            self.a_new = (self.a_new + n - 1) % n;
            let slot = self.a_new * AB;
            fa.forward(&self.a_in, &mut self.a_fdl[slot..slot + AB]);
            for c in self.a_acc.iter_mut() { *c = C::default(); }
            for m in 0..n {
                let s = ((self.a_new + m) % n) * AB; let h = m * AB;
                for k in 0..AB { self.a_acc[k] = self.a_acc[k].add(self.a_fdl[s + k].mul(self.a_h[h + k])); }
            }
            fa.inverse(&self.a_acc, &mut self.a_tmp);
            self.a_out.copy_from_slice(&self.a_tmp[LA..]);
        }
        self.a_in.copy_within(LA.., 0);
        // Level B: a slice of the multiply-adds every small block; IFFT + new frame at period end.
        if self.b_n > 0 {
            let n = self.b_n; let per = n.div_ceil(SUB);
            let (from, to) = ((self.blk * per).min(n), ((self.blk + 1) * per).min(n));
            for m in from..to {
                let s = ((self.b_new + m) % n) * BB; let h = m * BB;
                let (acc, fdl, hh) = (&mut self.b_acc, &self.b_fdl[s..s + BB], &self.b_h[h..h + BB]);
                for k in 0..BB { acc[k] = acc[k].add(fdl[k].mul(hh[k])); }
            }
        }
        self.blk += 1;
        if self.blk == SUB {
            self.blk = 0;
            if self.b_n > 0 {
                let n = self.b_n;
                fb.inverse(&self.b_acc, &mut self.b_tmp);
                self.b_cur.copy_from_slice(&self.b_tmp[LB..]);
                for c in self.b_acc.iter_mut() { *c = C::default(); }
                self.b_new = (self.b_new + n - 1) % n;
                let slot = self.b_new * BB;
                fb.forward(&self.b_in, &mut self.b_fdl[slot..slot + BB]);
            }
            self.b_in.copy_within(LB.., 0);
        }
    }
}

/// Chrome's ConvolverNode normalisation (Reverb::CalculateNormalizationScale).
pub fn chrome_norm(power_sum: f64, channels: usize, len: usize, sr: f64) -> f64 {
    let mut p = (power_sum / (channels.max(1) * len.max(1)) as f64).sqrt();
    if !p.is_finite() || p < 0.000125 { p = 0.000125; }
    (1.0 / p) * 10f64.powf(-58.0 * 0.05) * (44100.0 / sr)
}

/// A ready stereo convolver: L in → IR 0, R in → IR 1 (or the one IR on both), times `gain`.
pub struct StereoConv { c: [PartConv; 2], gain: f32, len: usize }
impl StereoConv {
    #[inline(always)]
    pub fn tick(&mut self, l: f32, r: f32, f: &mut Ffts) -> (f32, f32) {
        let a = self.c[0].tick(l, &mut f.a, &mut f.b);
        let b = self.c[1].tick(r, &mut f.a, &mut f.b);
        (a * self.gain, b * self.gain)
    }
}

pub struct Ffts { pub a: RFft, pub b: RFft }
impl Ffts { pub fn new() -> Self { Self { a: RFft::new(2 * LA), b: RFft::new(2 * LB) } } }
impl Default for Ffts { fn default() -> Self { Self::new() } }

/// An IR under construction: the source samples plus the partition-load cursor.
pub struct Builder { ir: [Vec<f32>; 2], gain: f64, conv: Option<StereoConv>, task: usize, reverse: bool }
impl Builder {
    /// `ir` = one or two channels (already the final shape); `gain` = output scale.
    pub fn new(ir: [Vec<f32>; 2], gain: f64, reverse: bool) -> Self {
        let len = ir[0].len().max(1);
        let conv = StereoConv { c: [PartConv::alloc(len), PartConv::alloc(len)], gain: gain as f32, len };
        Self { ir, gain, conv: Some(conv), task: 0, reverse }
    }
    /// Run up to `budget` units of loading. Returns the convolver once complete.
    pub fn step(&mut self, budget: usize, f: &mut Ffts) -> Option<StereoConv> {
        let mut spent = 0;
        let conv = self.conv.as_mut()?;
        let total = conv.c[0].tasks();
        while self.task < 2 * total && spent < budget {
            let (ch, t) = (self.task / total, self.task % total);
            let src = &self.ir[ch];
            let n = src.len(); let rev = self.reverse;
            let get = move |i: usize| if i < n { if rev { src[n - 1 - i] } else { src[i] } } else { 0.0 };
            conv.c[ch].load(t, &get, &mut f.a, &mut f.b);
            spent += conv.c[ch].task_cost(t);
            self.task += 1;
        }
        let _ = self.gain;
        if self.task >= 2 * total { self.conv.take() } else { None }
    }
}

/// An IR that is generated in slices (`budget` ≈ samples of work per call) before it is
/// partitioned. `finish` hands over the samples as a Builder.
pub trait IrGen {
    fn step(&mut self, budget: usize) -> bool;
    fn finish(self: Box<Self>) -> Builder;
}

/// Current convolver + the previous one ringing out + an optional build in progress.
pub struct ConvEngine {
    job: Option<Box<dyn IrGen>>,
    cur: Option<Box<StereoConv>>,
    old: Option<(Box<StereoConv>, usize)>,
    build: Option<Builder>,
    xf: f32, xf_step: f32,
    pub ffts: Ffts,
}
impl ConvEngine {
    pub fn new(sr: f64) -> Self { Self { job: None, cur: None, old: None, build: None, xf: 1.0, xf_step: 1.0 / (0.03 * sr) as f32, ffts: Ffts::new() } }
    pub fn start(&mut self, b: Builder) { self.job = None; self.build = Some(b); }
    pub fn start_gen(&mut self, g: Box<dyn IrGen>) { self.build = None; self.job = Some(g); }
    pub fn building(&self) -> bool { self.build.is_some() || self.job.is_some() }
    pub fn ready(&self) -> bool { self.cur.is_some() }
    /// Advance any build. The very first IR is built synchronously (offline renders and first
    /// play must not start dry); later ones a slice per call, `frames`-proportional.
    pub fn pump(&mut self, frames: usize) {
        if let Some(g) = self.job.as_mut() {
            let budget = if self.cur.is_none() { usize::MAX } else { frames.div_ceil(128) * 12288 };
            if !g.step(budget) { return; }
            let g = self.job.take().unwrap();
            self.build = Some(g.finish());
        }
        let Some(b) = self.build.as_mut() else { return };
        let budget = if self.cur.is_none() { usize::MAX } else { (frames.div_ceil(128)) * 24 };
        if let Some(c) = b.step(budget, &mut self.ffts) {
            self.build = None;
            let c = Box::new(c);
            match self.cur.take() {
                None => { self.cur = Some(c); self.xf = 1.0; }
                Some(prev) => { let len = prev.len; self.old = Some((prev, len + 4096)); self.cur = Some(c); self.xf = 0.0; }
            }
        }
    }
    #[inline(always)]
    pub fn tick(&mut self, l: f32, r: f32) -> (f32, f32) {
        let Some(cur) = self.cur.as_mut() else { return (0.0, 0.0) };
        if self.xf < 1.0 { self.xf = (self.xf + self.xf_step).min(1.0); }
        let g = self.xf;
        let (mut yl, mut yr) = cur.tick(l * g, r * g, &mut self.ffts);
        if let Some((old, left)) = self.old.as_mut() {
            let (ol, or) = old.tick(l * (1.0 - g), r * (1.0 - g), &mut self.ffts);
            yl += ol; yr += or;
            *left -= 1;
            if *left == 0 { self.old = None; }
        }
        (yl, yr)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::dsp::Rng;

    #[test]
    fn rfft_roundtrip() {
        let mut f = RFft::new(256); let mut g = Rng(9);
        let x: Vec<f32> = (0..256).map(|_| g.next() as f32).collect();
        let mut s = vec![C::default(); 129]; let mut y = vec![0.0; 256];
        f.forward(&x, &mut s); f.inverse(&s, &mut y);
        let e = x.iter().zip(&y).fold(0.0f32, |a, (p, q)| a.max((p - q).abs()));
        assert!(e < 1e-5, "roundtrip error {e}");
    }

    #[test]
    fn partitioned_matches_direct() {
        // A 9000-tap IR crosses all three tiers; compare against brute-force convolution.
        let mut g = Rng(3);
        let ir: Vec<f32> = (0..9000).map(|i| (g.next() * (-(i as f64) / 2500.0).exp()) as f32).collect();
        let x: Vec<f32> = (0..20000).map(|_| g.next() as f32).collect();
        let mut b = Builder::new([ir.clone(), ir.clone()], 1.0, false);
        let mut ff = Ffts::new();
        let mut c = b.step(usize::MAX, &mut ff).unwrap();
        let mut err = 0.0f32; let mut peak = 0.0f32;
        for n in 0..x.len() {
            let (y, _) = c.tick(x[n], x[n], &mut ff);
            let mut d = 0.0f32;
            for k in 0..ir.len().min(n + 1) { d += ir[k] * x[n - k]; }
            err = err.max((y - d).abs()); peak = peak.max(d.abs());
        }
        assert!(err < peak * 1e-4, "max error {err} (peak {peak})");
    }
}
