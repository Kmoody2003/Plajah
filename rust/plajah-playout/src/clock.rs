//! Time, free of any graphics: when the next refresh is, and which picture belongs on it.

/// A steady estimate of refresh times from noisy wake-ups.
pub struct Refresh { pub period: f64, est: f64, started: bool, pub missed: u64 }
impl Refresh {
    pub fn new(period: f64) -> Self { Self { period, est: 0.0, started: false, missed: 0 } }
    /// Call once per refresh with the time we woke; returns the smoothed time of this refresh.
    pub fn tick(&mut self, now: f64) -> f64 {
        if !self.started { self.started = true; self.est = now; return now; }
        self.est += self.period;
        let err = now - self.est;
        if err > self.period * 0.75 {
            let n = (err / self.period).round().max(1.0);
            self.missed += n as u64;
            self.est += n * self.period;
        }
        self.est += (now - self.est) * 0.05;
        self.est
    }
}

/// Where a clip is. Runs on refresh times, never on when a thread happened to run.
pub struct MediaClock { pos: f64, at: f64, pub rate: f64, pub playing: bool, phase: f64, /// Pictures are asked for one by one: always the one nearest to the moment, without easing.
    pub exact: bool }
impl MediaClock {
    pub fn new(pos: f64) -> Self { Self { pos, at: 0.0, rate: 1.0, playing: false, phase: 0.0, exact: false } }
    pub fn at(&self, t: f64) -> f64 { if self.playing { self.pos + (t - self.at) * self.rate } else { self.pos } }
    fn anchor(&mut self, t: f64) { self.pos = self.at(t); self.at = t; }
    pub fn play(&mut self, t: f64) { if !self.playing { self.at = t; self.playing = true; } }
    pub fn pause(&mut self, t: f64) { self.anchor(t); self.playing = false; }
    pub fn set_rate(&mut self, t: f64, r: f64) { self.anchor(t); self.rate = r; }
    pub fn jump(&mut self, t: f64, pos: f64) { self.pos = pos; self.at = t; self.phase = 0.0; }
    /// The position to pick a picture for. When the clip's frame lasts a whole number of refreshes, the
    /// sample point is eased to the middle of a frame (at most half a frame away), so rounding can never
    /// show one picture twice and drop the next.
    pub fn sample(&mut self, t: f64, frame: f64, period: f64) -> f64 {
        let p = self.at(t);
        if self.exact { return if self.playing { p + period * self.rate * 0.5 } else { p }; }
        let n = frame / (period * self.rate.max(0.01));
        if self.playing && frame > 0.0 && (n - n.round()).abs() < 0.02 && n >= 0.98 {
            let within = ((p + self.phase) / frame).rem_euclid(1.0);
            self.phase += (0.5 - within) * frame * 0.02;
            self.phase = self.phase.clamp(-0.5 * frame, 0.5 * frame);
        }
        p + self.phase
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn run(fps: f64, hz: f64, jitter: f64) -> Vec<i64> {
        let (mut r, mut c) = (Refresh::new(1.0 / hz), MediaClock::new(0.0));
        c.play(0.0);
        let mut seed = 7u32;
        (0..1200).map(|i| {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            let j = (seed >> 16) as f64 / 65535.0 * jitter;
            let t = r.tick(i as f64 / hz + j);
            (c.sample(t, 1.0 / fps, 1.0 / hz) * fps + 1e-6).floor() as i64
        }).collect()
    }
    fn holds(v: &[i64]) -> (Vec<usize>, i64) {
        let (mut h, mut n, mut skip) = (vec![], 1, 0);
        for w in v[300..].windows(2) { if w[1] == w[0] { n += 1 } else { h.push(n); n = 1; skip += w[1] - w[0] - 1; } }
        (h[1..].to_vec(), skip)
    }
    #[test] fn sixty_on_sixty_shows_every_frame_once() { let (h, s) = holds(&run(60.0, 60.0, 0.004)); assert_eq!(s, 0); assert!(h.iter().all(|&n| n == 1)); }
    #[test] fn thirty_on_sixty_shows_every_frame_twice() { let (h, s) = holds(&run(30.0, 60.0, 0.004)); assert_eq!(s, 0); assert!(h.iter().all(|&n| n == 2)); }
    #[test] fn film_on_sixty_is_an_even_three_two() { let (h, s) = holds(&run(24.0, 60.0, 0.004)); assert_eq!(s, 0); assert!(h.windows(2).all(|w| w[0] + w[1] == 5), "{h:?}"); }
    #[test] fn a_missed_refresh_is_counted_and_time_carries_on() {
        let mut r = Refresh::new(0.01);
        for i in 0..100 { r.tick(i as f64 * 0.01); }
        let t = r.tick(1.03);
        assert_eq!(r.missed, 3); assert!((t - 1.03).abs() < 0.002);
    }
}
