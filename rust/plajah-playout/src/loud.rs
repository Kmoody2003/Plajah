//! How loud something is to people, measured as broadcasters must (ITU-R BS.1770), and the guard on the way out.
use std::collections::VecDeque;
#[derive(Clone, Copy, Default)] struct Bq { b: [f64; 3], a: [f64; 2], z: [f64; 2] }
impl Bq { fn go(&mut self, x: f64) -> f64 { let y = self.b[0] * x + self.z[0]; self.z[0] = self.b[1] * x - self.a[0] * y + self.z[1]; self.z[1] = self.b[2] * x - self.a[1] * y; y } }
/// The standard's own numbers for 48000 a second: how a head hears, and what the ear ignores.
const SHELF: Bq = Bq { b: [1.53512485958697, -2.69169618940638, 1.19839281085285], a: [-1.69065929318241, 0.73248077421585], z: [0.0; 2] };
const LOW: Bq = Bq { b: [1.0, -2.0, 1.0], a: [-1.99004745483398, 0.99007225036621], z: [0.0; 2] };
const HOP: usize = 4800;
fn lufs(p: f64) -> f64 { if p > 0.0 { -0.691 + 10.0 * p.log10() } else { -200.0 } }
/// Blocks are counted by loudness, a tenth of a decibel each, so a day takes no more memory than a minute.
pub struct Meter { f: [[Bq; 2]; 2], sum: f64, n: usize, hops: VecDeque<f64>, bins: Vec<(u64, f64)>, pub peak: f32 }
impl Default for Meter { fn default() -> Self { Self { f: [[SHELF, LOW]; 2], sum: 0.0, n: 0, hops: VecDeque::new(), bins: vec![(0, 0.0); 900], peak: 0.0 } } }
impl Meter {
    pub fn put(&mut self, b: &[[f32; 2]]) {
        for s in b { for c in 0..2 { self.peak = self.peak.max(s[c].abs()); let x = self.f[c][0].go(s[c] as f64); let y = self.f[c][1].go(x); self.sum += y * y; } self.n += 1;
            if self.n == HOP { self.hops.push_back(self.sum / HOP as f64); self.sum = 0.0; self.n = 0; if self.hops.len() > 30 { self.hops.pop_front(); } if self.hops.len() >= 4 { let p = self.hops.iter().rev().take(4).sum::<f64>() / 4.0; let l = lufs(p); if l > -70.0 { let x = &mut self.bins[(((l + 70.0) * 10.0) as usize).min(899)]; x.0 += 1; x.1 += p; } } } }
    }
    /// The whole of it, silence left out. None: there was nothing to hear.
    pub fn whole(&self) -> Option<f64> { let mean = |from: f64| { let k = (((from + 70.0) * 10.0).round().max(0.0)) as usize; let (n, p) = self.bins[k.min(899)..].iter().fold((0, 0.0), |a, x| (a.0 + x.0, a.1 + x.1)); (n > 0).then(|| lufs(p / n as f64)) }; mean(mean(-70.0)? - 10.0) }
    /// The last three seconds.
    pub fn lately(&self) -> f64 { if self.hops.is_empty() { -200.0 } else { lufs(self.hops.iter().sum::<f64>() / self.hops.len() as f64) } }
}
/// How much louder or softer a film has to be played. Quiet ones are not lifted without end: that is mostly noise.
pub fn gain(lufs: f64, target: f64) -> f32 { 10f64.powf((target - lufs).clamp(-30.0, 12.0) / 20.0) as f32 }

/// Nothing gets past this level, and nothing clicks: it sees peaks five thousandths of a second before they go out.
pub struct Guard { buf: VecDeque<[f32; 2]>, need: VecDeque<(u64, f32)>, n: u64, g: f32, pub top: f32 }
const AHEAD: usize = 240;
impl Guard { pub fn new(db: f32) -> Self { Self { buf: std::iter::repeat_n([0.0; 2], AHEAD).collect(), need: VecDeque::new(), n: 0, g: 1.0, top: 10f32.powf(db / 20.0) } }
    pub fn run(&mut self, b: &mut [[f32; 2]]) { for s in b {
        let p = s[0].abs().max(s[1].abs()); let want = if p > self.top { self.top / p } else { 1.0 }; while self.need.back().is_some_and(|x| x.1 >= want) { self.need.pop_back(); } self.need.push_back((self.n, want)); while self.need.front().is_some_and(|x| x.0 + (AHEAD as u64) < self.n) { self.need.pop_front(); }
        let w = self.need.front().map_or(1.0, |x| x.1); if w < self.g { self.g += (w - self.g) * 0.03; } else { self.g += (w - self.g) * 0.0002; } self.n += 1;
        self.buf.push_back(*s); let o = self.buf.pop_front().unwrap(); for c in 0..2 { s[c] = (o[c] * self.g).clamp(-self.top, self.top); }
    } } }
#[cfg(test)]
mod tests {
    use super::*;
    fn tone(db: f64, hz: f64, secs: usize) -> Vec<[f32; 2]> { let a = 10f64.powf(db / 20.0); (0..secs * 48000).map(|i| [(a * (i as f64 * hz * std::f64::consts::TAU / 48000.0).sin()) as f32; 2]).collect() }
    /// The checks from the standard's own test list (EBU Tech 3341, cases 1, 3 and 4 in stereo).
    #[test] fn it_measures_as_the_standard_does() {
        let m = |p: &[(f64, usize)]| { let mut m = Meter::default(); for (db, s) in p { m.put(&tone(*db, 1000.0, *s)); } m.whole().unwrap() };
        assert!((m(&[(-23.0, 20)]) + 23.0).abs() < 0.1); assert!((m(&[(-33.0, 20)]) + 33.0).abs() < 0.1); assert!((m(&[(-36.0, 10), (-23.0, 60), (-36.0, 10)]) + 23.0).abs() < 0.1); assert!((m(&[(-72.0, 10), (-36.0, 10), (-23.0, 60), (-36.0, 10), (-72.0, 10)]) + 23.0).abs() < 0.1);
        assert!(Meter::default().whole().is_none()); assert!((gain(-18.0, -24.0) - 0.501).abs() < 0.002); assert!((gain(-60.0, -24.0) - 3.98).abs() < 0.01);
    }
    #[test] fn the_guard_holds_and_leaves_the_rest_alone() {
        let mut g = Guard::new(-2.0); let q = tone(-20.0, 440.0, 1); let mut b = q.clone(); g.run(&mut b); assert!(b[AHEAD..].iter().zip(&q).all(|(a, b)| (a[0] - b[0]).abs() < 1e-6));
        let mut l = tone(3.0, 440.0, 2); g.run(&mut l); assert!(l.iter().all(|s| s[0].abs() <= g.top + 1e-6)); let clipped = l[48000..].iter().filter(|s| s[0].abs() >= g.top - 1e-6).count(); assert!(clipped < 480, "{clipped}");
    }
}
