//! Ad breaks, said the way cable companies and TV platforms listen for: SCTE 35 messages. Whoever carries the channel
//! hears "a break starts at exactly this picture and is this long", and may put adverts of its own there.
use crate::{feed::Beat, folder, plan::{Edits, Plan}, rundown::FOREVER, shared::{hash, Shared, EDITS}};
use std::{path::{Path, PathBuf}, time::SystemTime};

/// A break as it really airs, in the rundown's own frames.
#[derive(Clone, Debug, PartialEq)] pub struct Ad { pub id: String, pub from: i64, pub to: i64 }
impl Ad { /// The same break has the same number on every machine, and after every restart.
    pub fn event(&self) -> u32 { (hash(&format!("{}@{}", self.id, self.from)) & 0x3FFF_FFFF) as u32 } }
/// Shorter than this is not worth telling anybody.
const LEAST: f64 = 5.0;

/// Which break is on at this frame, if any, and until which frame that answer holds.
pub fn at(p: &Plan, frame: i64) -> (Option<Ad>, i64) {
    let one = |f: i64| -> (Option<String>, i64, i64) {
        let s = p.at(f); if let Some(i) = &s.item { return (i.ad.clone(), s.since, s.to); } if s.held || s.extra { return (None, s.since, s.to); }
        // Time set aside with no advert of our own in it: still a break, moved by whatever the channel runs late.
        let (mut from, mut to) = (s.since, s.to);
        for b in &p.rd.breaks { let a = p.rd.frame_at(b.at * 1000 + 500) + s.late; let e = a + b.frames; if f >= a && f < e { return (Some(b.id.clone()), from.max(a), to.min(e)); } if e <= f { from = from.max(e); } else if a > f { to = to.min(a); } }
        (None, from, to)
    };
    let (Some(id), mut from, mut to) = one(frame) else { let (_, _, to) = one(frame); return (None, to) };
    for _ in 0..200 { if from <= 0 { break; } let (x, f, _) = one(from - 1); if x.as_ref() != Some(&id) || f >= from { break; } from = f; }
    for _ in 0..200 { if to >= FOREVER { break; } let (x, _, t) = one(to); if x.as_ref() != Some(&id) || t <= to { break; } to = t; }
    if p.rd.secs(to - from) < LEAST { return (None, to); } (Some(Ad { id, from, to }), to)
}

/// Goes along picture by picture and says when a break begins or ends.
#[derive(Default)] pub struct Watch { pub ad: Option<Ad>, until: i64, going: bool }
impl Watch {
    /// The plan was changed: look again.
    pub fn again(&mut self) { self.until = i64::MIN; }
    /// Something changed at this frame: what was, and what is now in `ad`.
    pub fn go(&mut self, p: &Plan, f: i64) -> Option<Option<Ad>> {
        if self.going && f < self.until { return None; } let (ad, until) = at(p, f); self.until = until.max(f + 1); let first = !std::mem::replace(&mut self.going, true);
        let same = match (&ad, &self.ad) { (Some(a), Some(b)) => a.id == b.id && a.from == b.from, (None, None) => true, _ => false }; let was = std::mem::replace(&mut self.ad, ad); (!same && !first).then_some(was)
    }
}
/// Says every beginning and end of a break ahead of time, three times over, so nobody has to rely on one message.
#[derive(Default)] pub struct Teller { w: [Watch; 3] }
impl Teller {
    pub fn again(&mut self) { for w in &mut self.w { w.again(); } }
    /// The messages that go out with picture `n`. `hold`: what the stream adds to every time.
    pub fn say(&mut self, p: &Plan, b: &Beat, n: i64, hold: i64) -> Vec<Vec<u8>> {
        let step = b.den / p.rd.rate.1; let f = n * step; let mut v = vec![]; let t = |frame: i64| b.ticks((frame + step - 1).div_euclid(step)) + hold;
        for (w, lead) in self.w.iter_mut().zip([8.0, 5.0, 1.0]) { let g = f + (lead / p.rd.secs(1)).round() as i64; let Some(was) = w.go(p, g) else { continue };
            if let Some(a) = was { let end = at(p, f).0.filter(|x| x.id == a.id && x.from == a.from).map_or(f, |x| x.to); v.push(splice(a.event(), false, t(end.max(f)), None)); }
            if let Some(a) = &w.ad { if a.from >= f { v.push(splice(a.event(), true, t(a.from), Some(t(a.to) - t(a.from)))); } } }
        v
    }
}
/// The plan as it is right now, for those who only read it.
pub struct Follow { dir: PathBuf, sh: &'static Shared, turn: u64, seen: Option<SystemTime>, looked: u64, ed: Edits, pub plan: Plan }
impl Follow {
    pub fn new(dir: &Path, sh: &'static Shared) -> Option<Self> { let f = dir.join("rundown.json"); let rd = folder::rundown(&f).or_else(|_| folder::rundown(&dir.join("rundown.last-good.json"))).ok()?; let ed = folder::edits(dir).unwrap_or_default(); Some(Self { dir: dir.into(), sh, turn: sh.get(EDITS), seen: Self::stamp(&f), looked: 0, plan: folder::plan(rd, &ed).0, ed }) }
    fn stamp(f: &Path) -> Option<SystemTime> { std::fs::metadata(f).and_then(|m| m.modified()).ok() }
    /// True when it changed.
    pub fn fresh(&mut self) -> bool {
        let t = crate::shared::ticks(); let mut new = false; let mut rd = None;
        if self.sh.get(EDITS) != self.turn { self.turn = self.sh.get(EDITS); if let Ok(e) = folder::edits(&self.dir) { self.ed = e; new = true; } }
        if t > self.looked + 700 { self.looked = t; let f = self.dir.join("rundown.json"); let s = Self::stamp(&f); if s != self.seen { if let Ok(r) = folder::rundown(&f) { self.seen = s; rd = Some(r); new = true; } } }
        if new { self.plan = folder::plan(rd.unwrap_or_else(|| self.plan.rd.clone()), &self.ed).0; } new
    }
}

pub fn crc(b: &[u8]) -> u32 { b.iter().fold(!0u32, |mut c, x| { c ^= (*x as u32) << 24; for _ in 0..8 { c = if c >> 31 == 1 { c << 1 ^ 0x04C1_1DB7 } else { c << 1 }; } c }) }
/// splice_insert. `pts`: the picture it happens at, in 1/90000 s as the stream itself counts. `long`: how long the break is.
pub fn splice(event: u32, out: bool, pts: i64, long: Option<i64>) -> Vec<u8> {
    let t33 = |flags: u8, v: i64, o: &mut Vec<u8>| { let v = v as u64 & 0x1_FFFF_FFFF; o.push(flags | (v >> 32) as u8); o.extend((v as u32).to_be_bytes()); };
    let mut c = event.to_be_bytes().to_vec(); c.push(0x7F); let long = if out { long } else { None }; c.push(0x4F | (out as u8) << 7 | (long.is_some() as u8) << 5);
    t33(0xFE, pts, &mut c); if let Some(d) = long { t33(0xFE, d, &mut c); } c.extend([0, 1, 0, 0]);
    let mut s = vec![0xFC, 0, 0, 0, 0, 0, 0, 0, 0, 0]; s.extend([0xFF, 0xF0 | (c.len() >> 8) as u8, c.len() as u8, 5]); s.extend(c); s.extend([0, 0]);
    let n = s.len() - 3 + 4; s[1] = 0x30 | (n >> 8) as u8; s[2] = n as u8; let k = crc(&s); s.extend(k.to_be_bytes()); s
}
pub fn b64(b: &[u8]) -> String { const A: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"; let mut o = String::new(); for c in b.chunks(3) { let v = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32; for i in 0..4 { if i <= c.len() { o.push(A[(v >> (18 - 6 * i) & 63) as usize] as char); } else { o.push('='); } } } o }

#[cfg(test)]
mod tests {
    use super::*; use crate::{plan::*, rundown::*};
    fn unb64(s: &str) -> Vec<u8> { let f = |c: u8| b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/".iter().position(|x| *x == c); let b: Vec<u32> = s.bytes().filter_map(f).map(|x| x as u32).collect(); let mut o = vec![]; for c in b.chunks(4) { let v = c.iter().enumerate().fold(0, |a, (i, x)| a | x << (18 - 6 * i)); for i in 0..c.len() - 1 { o.push((v >> (16 - 8 * i)) as u8); } } o }
    /// The standard's own example of a break that starts (SCTE 35, 14.2), without the extra note it carries.
    #[test] fn a_break_reads_as_in_the_standard() {
        let their = unb64("/DAvAAAAAAAA///wFAVIAACPf+/+c2nALv4AUsz1AAAAAAAKAAhDVUVJAAABNWLbowo="); assert_eq!(crc(&their), 0);
        let mine = splice(0x4800_008F, true, 0x0_7369_C02E, Some(0x0052_CCF5)); assert_eq!(crc(&mine), 0); assert_eq!(mine[2] as usize + 3, mine.len());
        assert_eq!(mine[11..14], their[11..14]); assert_eq!(mine[14..14 + 16], their[14..14 + 16]); assert_eq!(unb64(&b64(&mine)), mine);
        let back = splice(7, false, 90_000, Some(5)); assert_eq!(back[19] & 0xA0, 0); assert_eq!(crc(&back), 0);
    }
    fn item(id: &str, at: i64, secs: i64, ad: Option<&str>) -> Item { Item { id: id.into(), title: id.into(), path: id.into(), start: 0, frames: secs * 60, at: Some(at * 1000), ad: ad.map(Into::into), captions: None } }
    fn list() -> Rundown { Rundown { rate: (60, 1), begins: 0, repeat: false, filler: None, items: vec![item("film", 0, 100, None), item("a/1", 100, 30, Some("a")), item("a/2", 130, 15, Some("a")), item("two", 160, 40, None), item("three", 260, 40, None)], breaks: vec![Break { id: "a".into(), at: 100_000, frames: 60 * 60 }, Break { id: "b".into(), at: 200_000, frames: 60 * 60 }] } }
    #[test] fn a_break_is_one_break_whatever_fills_it() {
        let p = Plan::new(list(), &Edits::default()); assert_eq!(at(&p, 50 * 60), (None, 100 * 60)); let a = Ad { id: "a".into(), from: 6000, to: 9600 };
        for s in [100, 131, 150, 159] { assert_eq!(at(&p, s * 60).0, Some(a.clone()), "{s}"); } assert_eq!(at(&p, 160 * 60), (None, 12000));
        // Nothing sold: the time is offered all the same.
        assert_eq!(at(&p, 210 * 60).0, Some(Ad { id: "b".into(), from: 12000, to: 15600 })); assert_eq!(at(&p, 260 * 60).0, None);
    }
    #[test] fn every_break_is_told_ahead_three_times() {
        let p = Plan::new(list(), &Edits::default()); let b = Beat::new(&p.rd, 30); let mut t = Teller::default(); let mut all: Vec<(i64, Vec<u8>)> = vec![]; for n in 0..300 * 30 { for m in t.say(&p, &b, n, 0) { all.push((n, m)); } }
        // Two breaks, a beginning and an end each, three times.
        assert_eq!(all.len(), 12); let pts = |m: &[u8]| ((m[20] & 1) as i64) << 32 | u32::from_be_bytes([m[21], m[22], m[23], m[24]]) as i64;
        let first: Vec<_> = all.iter().filter(|x| pts(&x.1) == 100 * 90_000).map(|x| x.0).collect(); assert_eq!(first, [92 * 30, 95 * 30, 99 * 30]); assert_eq!(all.iter().filter(|x| pts(&x.1) == 160 * 90_000).count(), 3); assert!(all.iter().all(|x| crc(&x.1) == 0));
    }
    #[test] fn a_channel_running_late_takes_its_breaks_along() {
        let x = item("news", 0, 20, None); let e = Edits { rev: 1, edits: vec![Edit { id: "1".into(), at: 50_000, by: String::new(), act: Act::Insert { item: Item { at: None, ..x }, after: Some("film".into()), now: false } }] };
        let p = Plan::new(list(), &e); assert_eq!(at(&p, 110 * 60).0, None); let a = at(&p, 125 * 60).0.unwrap(); assert_eq!((a.id.as_str(), a.from), ("a", 120 * 60)); assert!(a.to <= 180 * 60 && a.to >= 165 * 60);
    }
}
