//! The sound of the station: evens out what comes, in three bands so that a bass drum does not pull the singer down with
//! it, and holds the peaks. Meant to be kind; the final say before a transmitter stays with the station's own unit.
use crate::loud::Guard;
use std::f64::consts::PI;

#[derive(Clone, Copy, Default)] struct Bq { b: [f64; 3], a: [f64; 2], z: [f64; 2] }
impl Bq { fn go(&mut self, x: f64) -> f64 { let y = self.b[0] * x + self.z[0]; self.z[0] = self.b[1] * x - self.a[0] * y + self.z[1]; self.z[1] = self.b[2] * x - self.a[1] * y; y }
    fn pass(f: f64, high: bool) -> Self { let w = 2.0 * PI * f / 48_000.0; let (s, c) = w.sin_cos(); let al = s / 2f64.sqrt(); let a0 = 1.0 + al; let k = if high { (1.0 + c) / 2.0 } else { (1.0 - c) / 2.0 }; Self { b: [k / a0, if high { -2.0 * k } else { 2.0 * k } / a0, k / a0], a: [-2.0 * c / a0, (1.0 - al) / a0], z: [0.0; 2] } } }
/// Both halves of a split that add up to the whole again.
#[derive(Clone, Copy)] struct Split { l: [Bq; 2], h: [Bq; 2] }
impl Split { fn new(f: f64) -> Self { Self { l: [Bq::pass(f, false); 2], h: [Bq::pass(f, true); 2] } } fn go(&mut self, x: f64) -> (f64, f64) { let l = self.l[0].go(x); let h = self.h[0].go(x); (self.l[1].go(l), self.h[1].go(h)) } }
struct Band { env: f64, up: f64, down: f64, over: f64, ratio: f64, lift: f64 }
impl Band { fn go(&mut self, s: [f64; 2]) -> f64 { let p = (s[0] * s[0]).max(s[1] * s[1]); self.env += (p - self.env) * if p > self.env { self.up } else { self.down }; let db = 10.0 * (self.env + 1e-12).log10(); let x = db - self.over; let k = 6.0; let cut = if x <= -k / 2.0 { 0.0 } else if x >= k / 2.0 { x } else { (x + k / 2.0).powi(2) / (2.0 * k) } * (1.0 - 1.0 / self.ratio); 10f64.powf((self.lift - cut) / 20.0) } }
/// `how`: 0 only the guard, 1 gentle, 2 strong.
pub struct Chain { how: u8, one: [Split; 2], two: [Split; 2], same: [Split; 2], band: [Band; 3], ride: f64, slow: f64, make: f32, guard: Guard }
impl Chain {
    /// `make`: how much louder it goes out than it comes in, dB.
    pub fn new(how: u8, make: f64) -> Self { let (ratio, over, lift) = if how >= 2 { (4.0, -24.0, 4.0) } else { (2.0, -20.0, 1.5) }; let b = |up: f64, down: f64| Band { env: 0.0, up: 1.0 - (-1.0 / (up * 48.0)).exp(), down: 1.0 - (-1.0 / (down * 48.0)).exp(), over, ratio, lift };
        Self { how, one: [Split::new(160.0); 2], two: [Split::new(2800.0); 2], same: [Split::new(2800.0); 2], band: [b(20.0, 250.0), b(8.0, 180.0), b(3.0, 120.0)], ride: 0.0, slow: 0.0, make: 10f64.powf((make - if how > 0 { 1.5 } else { 0.0 }) / 20.0) as f32, guard: Guard::new(-1.0) } }
    pub fn louder(&mut self, db: f64) { self.make *= 10f64.powf(db / 20.0) as f32; }
    pub fn run(&mut self, b: &mut [[f32; 2]]) {
        if self.how > 0 { for s in b.iter_mut() {
            let x = [s[0] as f64, s[1] as f64]; let p = (x[0] * x[0] + x[1] * x[1]) / 2.0; self.slow += (p - self.slow) * 7e-6; let l = 10.0 * (self.slow + 1e-12).log10();
            // Rides the level by a few decibels over many seconds, and leaves pauses alone.
            if p > 1e-6 && l > -45.0 { let want = (-20.0 - l).clamp(-5.0, 5.0); self.ride += (want - self.ride) * 4e-6; } let r = 10f64.powf(self.ride / 20.0);
            let mut v = [[0.0f64; 2]; 3]; for c in 0..2 { let (l, rest) = self.one[c].go(x[c] * r); let (m, h) = self.two[c].go(rest); let (a, z) = self.same[c].go(l); v[0][c] = a + z; v[1][c] = m; v[2][c] = h; }
            let g = [self.band[0].go(v[0]), self.band[1].go(v[1]), self.band[2].go(v[2])]; for c in 0..2 { s[c] = (0..3).map(|i| v[i][c] * g[i]).sum::<f64>() as f32; }
        } }
        for s in b.iter_mut() { s[0] *= self.make; s[1] *= self.make; } self.guard.run(b);
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn level(how: u8, hz: f64, db: f64) -> f64 { let mut c = Chain::new(how, 0.0); let a = 10f64.powf(db / 20.0); let mut b: Vec<[f32; 2]> = (0..96_000).map(|i| [(a * (i as f64 * hz * std::f64::consts::TAU / 48_000.0).sin()) as f32; 2]).collect(); for x in b.chunks_mut(480) { c.run(x); } let r = b[48_000..].iter().map(|s| (s[0] as f64).powi(2)).sum::<f64>() / 48_000.0; 10.0 * r.log10() + 3.01 - db }
    #[test] fn quiet_sound_keeps_its_colour_and_loud_sound_is_held() {
        let mid = level(1, 1000.0, -40.0); for hz in [40.0, 100.0, 160.0, 500.0, 2800.0, 9000.0, 15_000.0] { assert!((level(1, hz, -40.0) - mid).abs() < 0.6, "{hz}: {} {mid}", level(1, hz, -40.0)); }
        assert!(level(1, 1000.0, -6.0) < mid - 4.0); assert!(level(2, 1000.0, -6.0) < level(2, 1000.0, -40.0) - 8.0); let mut c = Chain::new(2, 12.0); let mut b = vec![[1.0f32, -1.0]; 48_000]; for x in b.chunks_mut(480) { c.run(x); } assert!(b.iter().flatten().all(|v| v.abs() <= 0.892)); assert!((level(0, 1000.0, -20.0)).abs() < 0.05);
    }
}
