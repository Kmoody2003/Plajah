//! What both encoders made, put together again: three seconds behind them, picture by picture, always from the encoder
//! that is in better shape. Whoever sends the channel somewhere reads it here (send.rs, pack.rs).
use crate::{engine::now, feed::*, folder::*, packets::*, rundown::{Rundown, Wall}, shared::*};
use serde_json::{json, Value};
use std::{collections::BTreeMap, path::{Path, PathBuf}, sync::Arc};

pub const DELAY: f64 = 3.0;
pub type Bytes = Arc<Vec<u8>>;
#[derive(Default)]
struct Source { at: u64, pics: BTreeMap<i64, (u8, Bytes)>, snds: BTreeMap<i64, Bytes>, small: Vec<BTreeMap<i64, (u8, Bytes)>> }
impl Source {
    /// How good group `g` from this encoder is: 0 nothing to start with, up to 3 whole and showing the right thing.
    fn worth(&self, b: &Beat, g: i64) -> u8 {
        let n = g * b.group; if self.pics.get(&n).is_none_or(|p| p.0 & KEY == 0) { return 0; }
        let have = (n..n + b.group).filter_map(|i| self.pics.get(&i)).collect::<Vec<_>>(); let heard = (b.block(n)..b.block(n + b.group)).all(|k| self.snds.contains_key(&k));
        if (have.len() as i64) < b.group || !heard { 1 } else if have.iter().all(|p| p.0 & FINE != 0) { 3 } else { 2 }
    }
}
/// Stay with the one we have unless the other is really better.
fn choose(worth: [u8; 2], on: usize) -> Option<usize> { let o = on & 1; if worth == [0, 0] { None } else if worth[1 - o] > worth[o] { Some(1 - o) } else { Some(o) } }

struct Standby { pictures: Vec<Bytes>, sound: Bytes, small: Vec<Vec<Bytes>> }
fn standby(dir: &Path, f: &Feed) -> Option<Standby> {
    let v: Value = read(&dir.join(format!("standby-{:016x}.json", f.config()))).ok()?; let un = |v: &Value| -> Option<Bytes> { let s = v.as_str()?; if !s.is_ascii() || s.len() % 2 != 0 { return None; } (0..s.len() / 2).map(|i| u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).ok()).collect::<Option<Vec<u8>>>().map(Arc::new) };
    let all = |v: &Value| v.as_array()?.iter().map(un).collect::<Option<Vec<_>>>(); Some(Standby { pictures: all(&v["pictures"])?, sound: un(&v["sound"])?, small: v["small"].as_array().map(|a| a.iter().filter_map(all).collect()).unwrap_or_default() })
}
/// One picture, in every size it is made in, and the sound that belongs to it. `start`: somebody may begin here.
pub struct Shot { pub n: i64, pub start: bool, pub pics: Vec<Option<(bool, Bytes)>>, pub sounds: Vec<(i64, Bytes)> }
pub struct Tape {
    pub b: Beat, pub n: i64, pub on: Option<usize>, pub lost: u64, pub covered: u64, pub switches: u64,
    /// This one decides which encoder is called the one on air, and writes the log. The others just read.
    lead: bool, dir: PathBuf, sh: &'static Shared, feed: Feed, config: u64, rings: [Packets; 2], src: [Source; 2], wall: Wall, was: usize, spare: Option<Standby>, held: bool, dark: bool, began: u64, patch: Option<i64>, sizes: usize,
}
impl Tape {
    /// `from`: go on at this picture, if the encoders still have it.
    pub fn open(dir: &Path, sh: &'static Shared, feed: &Feed, rd: &Rundown, from: Option<i64>, lead: bool) -> Option<Self> {
        let b = Beat::new(rd, feed.fps); let name = dir.to_string_lossy().to_lowercase(); let rings = [Packets::open(&name, 0).ok()?, Packets::open(&name, 1).ok()?]; let sizes = feed.small().len(); let here = b.picture_at(utc() - DELAY).div_euclid(b.group) * b.group;
        let n = from.filter(|n| *n <= here && b.at(*n) > b.at(here) - 14.0).map_or(here, |n| n.div_euclid(b.group) * b.group); let src = std::array::from_fn(|k| Source { at: rings[k].find(n / b.group), small: vec![BTreeMap::new(); sizes], ..Default::default() });
        Some(Self { b, n, on: None, lost: 0, covered: 0, switches: 0, lead, dir: dir.into(), sh, feed: feed.clone(), config: feed.config(), rings, src, wall: Wall::new(now(), utc()), was: sh.get(SOURCE) as usize & 1, spare: standby(dir, feed), held: true, dark: false, began: ticks(), patch: None, sizes })
    }
    fn say(&self, v: Value) { if self.lead { log(&self.dir, "feed", v); } }
    fn blue(&mut self) { if self.spare.is_none() { self.spare = standby(&self.dir, &self.feed); } }
    fn collect(&mut self) { for k in 0..2 { let s = &mut self.src[k]; while let Some(p) = self.rings[k].next(&mut s.at) {
        if self.rings[k].word(CONFIG).load(std::sync::atomic::Ordering::SeqCst) != self.config { continue; }
        match p.kind { PICTURE => if p.n >= self.n { s.pics.insert(p.n, (p.flags, Arc::new(p.data))); }, SOUND => if p.n >= self.b.block(self.n) - 1 { s.snds.insert(p.n, Arc::new(p.data)); }, x => if let (Some(m), true) = (s.small.get_mut((x - SMALL) as usize), p.n >= self.n) { m.insert(p.n, (p.flags, Arc::new(p.data))); } }
    } } }
    /// The next picture, once it is time. None: not yet. The bool: some time was left out before it.
    pub fn next(&mut self) -> Option<(Shot, bool)> {
        self.collect(); let b = self.b; let at = self.wall.at(now(), utc()).0 - DELAY; let mut jump = false;
        // Whoever reads for the platforms may be a few seconds back after a restart: it catches up, it does not skip.
        if at - b.at(self.n) > 15.0 { self.n = b.picture_at(at).div_euclid(b.group) * b.group; jump = true; self.say(json!({"ev": "fault", "why": "the feed fell behind, going on from now"})); }
        loop {
            let n = self.n; if at < b.at(n) { return None; } let start = n % b.group == 0;
            if start {
                let g = n / b.group; let w = [self.src[0].worth(&b, g), self.src[1].worth(&b, g)]; self.on = choose(w, self.was); let blank = self.on.is_none(); if blank { self.blue(); }
                if let Some(k) = self.on { if k != self.was { self.switches += 1; let why = if w[self.was] == 0 { "one encoder stopped, the other carried on" } else { "the other encoder was in better shape" }; self.say(json!({"ev": "swap", "why": why, "to": k})); self.was = k; if self.lead { self.sh.set(SOURCE, k as u64); } } }
                // Just started: give the encoders a moment, so nobody is shown plain blue first.
                self.held &= blank && ticks() - self.began < 15_000;
                if blank != self.dark && !self.held { self.dark = blank; self.say(json!({"ev": if blank { "fault" } else { "feed" }, "why": if blank { "no encoder has a picture, the feed shows plain blue" } else { "the feed has its picture back" }})); }
                self.patch = None;
            }
            // Both encoders gone in the middle of a group: plain blue from this very picture, not a hole.
            if let (Some(k), None) = (self.on, self.patch) { if !self.src[k].pics.contains_key(&n) { self.blue(); if self.spare.is_some() { self.patch = Some(n); } } }
            let stand = self.on.is_none() || self.patch.is_some(); let start = start || self.patch == Some(n); let blue = (n - self.patch.unwrap_or(n.div_euclid(b.group) * b.group)) as usize; let sp = self.spare.as_ref();
            let pics: Vec<Option<(bool, Bytes)>> = (0..=self.sizes).map(|i| if stand { sp.and_then(|s| if i == 0 { s.pictures.get(blue) } else { s.small.get(i - 1)?.get(blue) }).map(|p| (blue == 0, p.clone())) } else { self.on.and_then(|k| if i == 0 { self.src[k].pics.get(&n) } else { self.src[k].small[i - 1].get(&n) }).map(|p| (p.0 & KEY != 0, p.1.clone())) }).collect();
            if !self.held { if pics[0].is_none() { self.lost += 1; } if stand { self.covered += 1; } }
            let sounds = (b.block(n)..b.block(n + 1)).filter_map(|k| self.on.and_then(|i| self.src[i].snds.get(&k)).or(sp.map(|s| &s.sound)).map(|s| (k * 1920, s.clone()))).collect::<Vec<_>>();
            self.n += 1; let (n1, k1) = (self.n, b.block(self.n)); for s in &mut self.src { for m in s.small.iter_mut().chain([&mut s.pics]) { while m.first_key_value().is_some_and(|x| *x.0 < n1) { m.pop_first(); } } while s.snds.first_key_value().is_some_and(|x| *x.0 < k1) { s.snds.pop_first(); } }
            if self.held { continue; } return Some((Shot { n, start, pics, sounds }, jump));
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn beat() -> Beat { Beat { begins: 0, num: 30000, den: 1001, group: 60 } }
    fn source(from: i64, to: i64, fine: bool) -> Source { let b = beat(); let mut s = Source::default(); for n in from..to { s.pics.insert(n, (if n % 60 == 0 { KEY } else { 0 } | if fine { FINE } else { 0 }, Arc::new(vec![]))); } for k in b.block(from)..b.block(to) { s.snds.insert(k, Arc::new(vec![])); } s }
    #[test] fn a_whole_group_beats_a_broken_one_and_filler_never_beats_the_programme() {
        let b = beat(); assert_eq!([source(0, 60, true).worth(&b, 0), source(0, 60, false).worth(&b, 0), source(0, 40, true).worth(&b, 0), source(20, 60, true).worth(&b, 0)], [3, 2, 1, 0]);
        assert_eq!(choose([3, 3], 1), Some(1)); assert_eq!(choose([3, 3], 0), Some(0)); assert_eq!(choose([1, 3], 0), Some(1)); assert_eq!(choose([2, 3], 0), Some(1)); assert_eq!(choose([0, 0], 1), None); assert_eq!(choose([1, 0], 1), Some(0));
    }
}
