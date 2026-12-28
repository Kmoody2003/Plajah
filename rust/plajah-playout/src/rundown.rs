//! What should be on air at any moment. Pure arithmetic on frames: the same rundown and the same time always
//! give the same answer, so a player that restarts, or a second machine, lands on the same picture.
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Item {
    pub id: String,
    #[serde(default)] pub title: String,
    pub path: String,
    /// First frame used, and how many.
    #[serde(default)] pub start: i64,
    pub frames: i64,
    /// Fixed start, UTC milliseconds. Cuts the item before it short, or leaves a gap that filler covers.
    #[serde(default)] pub at: Option<i64>,
    /// The ad break it belongs to.
    #[serde(default, skip_serializing_if = "Option::is_none")] pub ad: Option<String>,
    /// Its subtitle file. None: one with the film's own name beside it, if there is one.
    #[serde(default, skip_serializing_if = "Option::is_none")] pub captions: Option<String>,
}
/// Time planned for adverts, filled or not.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Break { pub id: String, pub at: i64, pub frames: i64 }
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Rundown {
    /// Frames per second as a fraction: 60000/1001 is 59.94.
    pub rate: (i64, i64),
    /// When the first item starts, UTC milliseconds.
    pub begins: i64,
    #[serde(default)] pub repeat: bool,
    #[serde(default)] pub filler: Option<String>,
    pub items: Vec<Item>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")] pub breaks: Vec<Break>,
}

/// One stretch of air. `item` None is a gap.
#[derive(Clone, Debug, PartialEq)]
pub struct Slot { pub item: Option<usize>, pub pass: i64, /// Frames since the rundown began.
    pub from: i64, pub to: i64 }
impl Slot { pub fn key(&self, r: &Rundown) -> String { match self.item { Some(i) => format!("{}@{}", r.items[i].id, self.from), None => format!("gap@{}", self.from) } } }

pub const FOREVER: i64 = i64::MAX / 4;

impl Rundown {
    pub fn check(&self) -> Result<(), String> {
        if self.rate.0 <= 0 || self.rate.1 <= 0 || self.rate.0 / self.rate.1 > 240 { return Err("frame rate is not usable".into()); }
        for (i, x) in self.items.iter().enumerate() { if x.frames <= 0 || x.start < 0 || x.frames > 1 << 40 { return Err(format!("item {} ({}) has no usable length", i + 1, x.id)); } }
        if self.items.windows(2).any(|w| matches!((w[0].at, w[1].at), (Some(a), Some(b)) if b < a)) { return Err("fixed start times are out of order".into()); }
        Ok(())
    }
    /// Whole frames since the start at this time (microseconds UTC), rounded down.
    pub fn frame_at(&self, us: i64) -> i64 { ((us as i128 - self.begins as i128 * 1000) * self.rate.0 as i128).div_euclid(self.rate.1 as i128 * 1_000_000) as i64 }
    /// When a frame starts, microseconds UTC. Counted from the start every time, so nothing adds up over a year.
    pub fn time_of(&self, frame: i64) -> i64 { let n = frame as i128 * self.rate.1 as i128 * 1_000_000; (self.begins as i128 * 1000 + (n + self.rate.0 as i128 - 1).div_euclid(self.rate.0 as i128)) as i64 }
    pub fn secs(&self, frames: i64) -> f64 { frames as f64 * self.rate.1 as f64 / self.rate.0 as f64 }
    pub fn item(&self, s: &Slot) -> Option<Item> { s.item.map(|i| self.items[i].clone()) }
    /// One pass of the list as slots, starting at frame 0.
    fn pass(&self) -> Vec<Slot> {
        let mut v: Vec<Slot> = vec![]; let mut t = 0i64;
        for (i, x) in self.items.iter().enumerate() {
            if let Some(at) = x.at {
                let f = self.frame_at(at * 1000 + 500).max(0);
                if f > t { v.push(Slot { item: None, pass: 0, from: t, to: f }); }
                while v.last().is_some_and(|s| s.to > f) { let s = v.last_mut().unwrap(); if s.from >= f { v.pop(); } else { s.to = f; } }
                t = f;
            }
            v.push(Slot { item: Some(i), pass: 0, from: t, to: t + x.frames }); t += x.frames;
        }
        v
    }
    /// The slot holding this frame.
    pub fn slot(&self, frame: i64) -> Slot {
        if frame < 0 { return Slot { item: None, pass: 0, from: -FOREVER, to: 0 }; }
        let v = self.pass(); let len = v.last().map_or(0, |s| s.to);
        // Fixed times belong to one day only, so such a list does not repeat.
        let rep = self.repeat && len > 0 && self.items.iter().all(|i| i.at.is_none());
        if frame >= len && !rep { return Slot { item: None, pass: 0, from: len, to: FOREVER }; }
        let n = frame / len; let f = frame % len; let s = v.iter().find(|s| f < s.to).unwrap();
        Slot { item: s.item, pass: n, from: s.from + n * len, to: s.to + n * len }
    }
}

/// UTC that never jumps: the computer's clock is corrected all day by the network, and a program must not
/// stutter for it. Runs on the steady counter and leans toward UTC by at most 1 part in 2000.
pub struct Wall { offset: f64, last: f64 }
impl Wall {
    pub fn new(steady: f64, utc: f64) -> Self { Self { offset: utc - steady, last: steady } }
    /// Seconds in and out. The bool says the clock was so far out that it had to jump.
    pub fn at(&mut self, steady: f64, utc: f64) -> (f64, bool) {
        let dt = (steady - self.last).max(0.0); self.last = steady;
        let err = utc - steady - self.offset;
        let jump = err.abs() > 5.0;
        self.offset += if jump { err } else { err.clamp(-dt * 5e-4, dt * 5e-4) };
        (steady + self.offset, jump)
    }
    /// The steady-counter time of a UTC time.
    pub fn steady(&self, utc: f64) -> f64 { utc - self.offset }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn it(id: &str, frames: i64, at: Option<i64>) -> Item { Item { id: id.into(), title: String::new(), path: String::new(), start: 0, frames, at, ad: None, captions: None } }
    fn rd(items: Vec<Item>, repeat: bool) -> Rundown { Rundown { rate: (60000, 1001), begins: 1_800_000_000_000, repeat, filler: None, items, breaks: vec![] } }
    #[test] fn every_frame_of_a_year_has_one_owner_and_an_exact_time() {
        let r = rd(vec![it("a", 1799, None), it("b", 3601, None)], true);
        let year = 365 * 86400 * 60000 / 1001;
        for f in [0, 1798, 1799, 5399, 5400, year, year + 1] {
            assert_eq!(r.frame_at(r.time_of(f)), f); assert_eq!(r.frame_at(r.time_of(f) - 1), f - 1);
            let s = r.slot(f); assert!(s.from <= f && f < s.to);
        }
        let mut f = year; for _ in 0..1000 { let s = r.slot(f); assert_eq!(r.slot(s.to).from, s.to); f = s.to; }
    }
    #[test] fn a_fixed_start_cuts_the_item_before_or_leaves_a_gap() {
        let r = Rundown { rate: (50, 1), ..rd(vec![it("a", 500, None), it("b", 100, Some(1_800_000_004_000)), it("c", 10, Some(1_800_000_008_000))], false) };
        assert_eq!((r.slot(199).item, r.slot(200).item, r.slot(299).item), (Some(0), Some(1), Some(1)));
        assert_eq!((r.slot(300).item, r.slot(399).item, r.slot(400).item, r.slot(410).item), (None, None, Some(2), None));
    }
    #[test] fn a_late_fixed_start_swallows_items_it_overtakes() {
        let r = Rundown { rate: (50, 1), ..rd(vec![it("a", 500, None), it("b", 100, None), it("news", 50, Some(1_800_000_009_000))], false) };
        assert_eq!((r.slot(449).item, r.slot(450).item), (Some(0), Some(2)));
    }
    #[test] fn empty_and_broken_lists_are_handled() {
        assert_eq!(rd(vec![], true).slot(5).item, None); assert!(rd(vec![it("a", 0, None)], true).check().is_err());
        assert_eq!(rd(vec![it("a", 5, None)], true).slot(-3).item, None);
    }
    #[test] fn the_clock_leans_and_never_jumps_for_a_small_correction() {
        let mut w = Wall::new(0.0, 100.0); let mut last = 100.0;
        for i in 1..=60_000 { let s = i as f64 * 0.02; let (t, j) = w.at(s, 100.0 + s + 0.4); assert!(!j && t > last && t - last < 0.0201); last = t; }
        assert!((last - (100.0 + 1200.0 + 0.4)).abs() < 1e-3);
        assert!(w.at(1200.02, 5000.0).1);
    }
}
