//! Fills an hour from its clock: which kind of thing comes when, and from the library what has rested longest, with
//! the same voice, the same song and the same mood kept apart. When the rules cannot all be kept it bends the mildest
//! first and says so; an hour is never left empty.
use super::plan::Piece;
use crate::shared::hash;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// One thing in a clock. `kind` as in the list; `from`: which shelf it comes from. `at`: minutes past the hour it is tied to.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)] pub struct Want { pub kind: String, #[serde(default)] pub from: String, /// Adverts, talk and live: how long.
    #[serde(default)] pub secs: f64, #[serde(default, skip_serializing_if = "Option::is_none")] pub at: Option<f64>, #[serde(default)] pub title: String, #[serde(default, skip_serializing_if = "Option::is_none")] pub live: Option<String> }
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)] pub struct Clock { pub id: String, pub name: String, pub wants: Vec<Want> }
fn f90() -> f64 { 90.0 } fn f240() -> f64 { 240.0 }
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)] pub struct Rules { /// Minutes before the same artist, and the same song, may come back.
    #[serde(default = "f90")] pub artist: f64, #[serde(default = "f240")] pub song: f64 }
impl Default for Rules { fn default() -> Self { Self { artist: 90.0, song: 240.0 } } }
/// clocks.json. `week`: 7 days from Sunday, 24 hours each, the name of a clock.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)] pub struct Clocks { #[serde(default)] pub clocks: Vec<Clock>, #[serde(default)] pub week: Vec<Vec<String>>, #[serde(default)] pub rules: Rules }
impl Clocks { pub fn of(&self, day: usize, hour: usize) -> Option<&Clock> { let id = self.week.get(day)?.get(hour)?; self.clocks.iter().find(|c| c.id == *id).or(self.clocks.first()) }
    pub fn check(&self) -> Result<(), String> { if self.clocks.len() > 100 || self.clocks.iter().any(|c| c.wants.len() > 200) { return Err("That is more than a station can use.".into()); } for c in &self.clocks { if c.id.is_empty() || c.name.trim().is_empty() { return Err("Every hour needs a name.".into()); } for w in &c.wants { if !["song", "talk", "ad", "id", "news", "sweep", "live"].contains(&w.kind.as_str()) { return Err("There is something in that hour this server does not know.".into()); } if w.secs < 0.0 || w.secs > 3600.0 || w.at.is_some_and(|a| !(0.0..60.0).contains(&a)) { return Err("A time in that hour is not right.".into()); } } } Ok(()) } }
/// One sound the station owns.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)] pub struct Track { pub id: String, pub path: String, pub kind: String, #[serde(default)] pub shelf: String, pub title: String, #[serde(default)] pub by: String, pub secs: f64, #[serde(default)] pub start: f64, #[serde(default)] pub intro: f64, #[serde(default)] pub out: Option<f64>, #[serde(default)] pub fade: f64,
    /// Slow, medium or fast: 1, 2, 3; 0: not known. Only between these hours of the day; only until this day (ms).
    #[serde(default)] pub pace: u8, #[serde(default)] pub hours: Option<(u8, u8)>, #[serde(default)] pub until: Option<i64>, #[serde(default)] pub off: bool, #[serde(default)] pub isrc: String, #[serde(default)] pub album: String, #[serde(default)] pub label: String }
impl Track { pub fn next(&self) -> f64 { self.out.unwrap_or(self.secs) }
    pub fn piece(&self, id: String) -> Piece { Piece { id, kind: self.kind.clone(), title: self.title.clone(), by: self.by.clone(), path: self.path.clone(), secs: self.secs, start: self.start, intro: self.intro, out: self.out, fade: self.fade, of: self.id.clone(), ..Default::default() } } }

/// What aired lately and what is already in the list: when each song and each artist was last on (ms).
#[derive(Clone, Default)] pub struct Past { pub song: HashMap<String, i64>, pub by: HashMap<String, i64>, last: Vec<(String, u8)> }
pub fn plain(s: &str) -> String { let s = s.to_lowercase(); let s = s.split(" feat").next().unwrap_or("").split(" ft.").next().unwrap_or("").trim().to_string(); s.strip_prefix("the ").map(Into::into).unwrap_or(s) }
impl Past { pub fn put(&mut self, of: &str, title: &str, by: &str, pace: u8, at: i64) { for k in [of.to_string(), format!("{}|{}", plain(title), plain(by))] { let e = self.song.entry(k).or_insert(at); *e = (*e).max(at); } if !by.is_empty() { let e = self.by.entry(plain(by)).or_insert(at); *e = (*e).max(at); } self.last.push((plain(by), pace)); if self.last.len() > 4 { self.last.remove(0); } }
    fn song(&self, t: &Track) -> i64 { [t.id.clone(), format!("{}|{}", plain(&t.title), plain(&t.by))].iter().filter_map(|k| self.song.get(k)).copied().max().unwrap_or(0) } }

/// Which one of these now. `fits`: choose the one that lasts nearest to this, among those that may. What had to give is said.
fn pick<'a>(shelf: &[&'a Track], past: &Past, r: &Rules, t: i64, hour: u8, seed: u64, fits: Option<f64>) -> Option<(&'a Track, &'static str)> {
    let ok = |x: &&Track| !x.off && x.until.is_none_or(|u| u > t) && x.hours.is_none_or(|(a, b)| if a <= b { hour >= a && hour < b } else { hour >= a || hour < b }); let all: Vec<&Track> = shelf.iter().copied().filter(ok).collect(); if all.is_empty() { return None; }
    let when: HashMap<&str, i64> = all.iter().map(|x| (x.id.as_str(), past.song(x))).collect(); let when = |x: &Track| when[x.id.as_str()]; let min = 60_000.0; let rested = |x: &Track| (t - when(x)) as f64 >= r.song * min; let voice = |x: &Track, m: f64| x.by.is_empty() || past.by.get(&plain(&x.by)).is_none_or(|a| (t - a) as f64 >= m * min); let mood = |x: &Track| x.pace == 0 || past.last.len() < 2 || past.last.iter().rev().take(2).any(|l| l.1 != x.pace); let not_last = |x: &Track| past.last.last().is_none_or(|l| l.0.is_empty() || l.0 != plain(&x.by));
    type Rule<'r> = (Box<dyn Fn(&Track) -> bool + 'r>, &'static str); let steps: Vec<Rule> = vec![(Box::new(|x| rested(x) && voice(x, r.artist) && mood(x)), ""), (Box::new(|x| rested(x) && voice(x, r.artist)), ""), (Box::new(|x| rested(x) && voice(x, r.artist / 2.0)), "The same artist was on not long ago"), (Box::new(|x| not_last(x)), "Played again sooner than your rules allow"), (Box::new(|_| true), "Nothing else on that shelf")];
    for (rule, note) in &steps { let mut v: Vec<&Track> = all.iter().copied().filter(|x| rule(x)).collect(); if v.is_empty() { continue; }
        if let Some(f) = fits { if note.is_empty() || v.len() > 3 {
            // This one alone, or with one or two others after it: whichever ends nearest.
            let mut l: Vec<f64> = v.iter().map(|x| x.next()).collect(); l.sort_by(f64::total_cmp); let few: Vec<f64> = l.iter().step_by(l.len() / 40 + 1).copied().collect(); let two = |x: f64| { let w = f - x; let i = l.partition_point(|y| *y < w); [i.wrapping_sub(1), i].into_iter().filter_map(|i| l.get(i)).map(|y| (y - w).abs()).fold(f64::MAX, f64::min) };
            let mut c: Vec<(f64, &Track)> = v.iter().map(|x| ((x.next() - f).abs().min(two(x.next())).min(few.iter().map(|y| two(x.next() + y)).fold(f64::MAX, f64::min)), *x)).collect(); c.sort_by(|a, b| (a.0.max(2.0)).total_cmp(&b.0.max(2.0)).then(when(a.1).cmp(&when(b.1)))); return Some((c[0].1, note)); } }
        // The one that rested longest, or one of the few after it: the same week must not sound the same twice.
        v.sort_by_cached_key(|x| (when(x), hash(&format!("{seed}{}", x.id)))); let most = (v.len() / 4).clamp(1, 6); return Some((v[(hash(&format!("{seed}/{t}")) as usize) % most], note)); }
    None
}
/// Tracks from the library as this hour needs them. `from`: when it begins (ms); `name`: goes into every id, so the same hour has the same names.
pub fn hour(c: &Clock, lib: &[Track], past: &mut Past, r: &Rules, from: i64, of_day: u8, name: &str) -> Vec<Piece> {
    let end = from + 3_600_000; let seed = hash(name); let mut out: Vec<Piece> = vec![]; let mut t = from as f64; let shelf = |kind: &str, s: &str| -> Vec<&Track> { lib.iter().filter(|x| x.kind == kind && (s.is_empty() || x.shelf.eq_ignore_ascii_case(s))).collect() };
    let anchors: Vec<(usize, i64)> = c.wants.iter().enumerate().filter_map(|(i, w)| w.at.map(|a| (i, from + (a * 60_000.0) as i64))).collect(); let mut n = 0; let mut id = || { n += 1; format!("{name}-{n}") }; let mut spots: HashMap<String, i64> = HashMap::new(); let mut last_shelf = String::new();
    // Room left until the next thing tied to the clock, or the end of the hour.
    let limit = |i: usize| anchors.iter().find(|(j, _)| *j > i).map_or(end, |x| x.1);
    let song = |past: &mut Past, t: &mut f64, s: &str, fits: Option<f64>, id: String| -> Option<Piece> { let own = shelf("song", s); let (x, note) = pick(&own, past, r, *t as i64, of_day, seed, fits).or_else(|| pick(&shelf("song", ""), past, r, *t as i64, of_day, seed, fits).map(|x| (x.0, "Nothing to play on that shelf")))?; past.put(&x.id, &x.title, &x.by, x.pace, *t as i64); let mut p = x.piece(id); p.note = note.into(); *t += p.next() * 1000.0; Some(p) };
    for (i, w) in c.wants.iter().enumerate() {
        let until = limit(i) as f64; if let Some(a) = w.at { t = t.max((from + (a * 60_000.0) as i64) as f64); } else if t > until - 8_000.0 { continue; } let first = out.len();
        match w.kind.as_str() {
            "song" => { last_shelf = w.from.clone(); let left = (until - t) / 1000.0; let after: f64 = c.wants[i + 1..].iter().take_while(|x| x.at.is_none()).map(|x| match x.kind.as_str() { "ad" | "live" => x.secs, "song" | "talk" => 0.0, _ => 6.0 }).sum(); let left = if left - after > 60.0 { left - after } else { left }; if left < 75.0 { continue; } if let Some(p) = song(past, &mut t, &w.from, (left < 900.0).then_some(left), id()) { out.push(p); } }
            "ad" => { let mut left = w.secs.max(10.0).min((until - t) / 1000.0); let mut by = String::new(); let own = shelf("ad", &w.from); for _ in 0..20 { let mut v: Vec<&&Track> = own.iter().filter(|x| !x.off && x.until.is_none_or(|u| u as f64 > t) && x.secs <= left + 0.6 && (x.by.is_empty() || plain(&x.by) != by)).collect(); if v.is_empty() { break; } v.sort_by_key(|x| (spots.get(&x.id).copied().unwrap_or(past.song(x)), hash(&x.id))); let x = v[0]; spots.insert(x.id.clone(), t as i64); past.song.insert(x.id.clone(), t as i64); by = plain(&x.by); left -= x.secs; let p = x.piece(id()); t += p.next() * 1000.0; out.push(p); if left < 5.0 { break; } } }
            "talk" => { // A place somebody has to record something for. Until then it takes no time.
                out.push(Piece { id: format!("{name}-talk{i}"), kind: "talk".into(), title: if w.title.is_empty() { "Voice track".into() } else { w.title.clone() }, secs: 0.0, note: "empty".into(), ..Default::default() }); }
            "live" => { let secs = w.secs.max(30.0); let under = shelf("fill", ""); out.push(Piece { id: id(), kind: "live".into(), title: w.title.clone(), secs, live: w.live.clone(), path: under.first().map(|x| x.path.clone()).unwrap_or_default(), ..Default::default() }); t += secs * 1000.0; }
            k => { let own = shelf(k, &w.from); if let Some((x, _)) = pick(&own, past, &Rules { artist: 0.0, song: 0.0 }, t as i64, of_day, seed ^ i as u64, None) { past.song.insert(x.id.clone(), t as i64); let p = x.piece(id()); t += p.next() * 1000.0; out.push(p); } }
        }
        if let (Some(a), true) = (w.at, out.len() > first) { let p = &mut out[first]; p.at = Some(from + (a * 60_000.0) as i64); p.hard = true; }
        // Short before something tied to the clock: more music from the same shelf.
        if limit(i) != end && c.wants.get(i + 1).is_some_and(|x| x.at.is_some()) || i + 1 == c.wants.len() { for _ in 0..40 { let left = (until - t) / 1000.0; if left < 45.0 { break; } let Some(p) = song(past, &mut t, &last_shelf, (left < 900.0).then_some(left), id()) else { break }; out.push(p); } }
    }
    if out.is_empty() { for _ in 0..40 { let left = (end as f64 - t) / 1000.0; if left < 45.0 { break; } let Some(p) = song(past, &mut t, "", (left < 900.0).then_some(left), id()) else { break }; out.push(p); } }
    // Whatever comes first in the hour begins it.
    if let Some(p) = out.iter_mut().find(|p| p.secs > 0.0) { p.at.get_or_insert(from); p.hard = true; } let i = out.iter().position(|p| p.secs > 0.0).unwrap_or(0); if i > 0 { let e: Vec<Piece> = out.drain(..i).collect(); for (k, x) in e.into_iter().enumerate() { out.insert(1 + k, x); } } out
}
/// An hour that suits most music stations, to start from.
pub fn usual() -> Clocks {
    let w = |kind: &str, from: &str, secs: f64| Want { kind: kind.into(), from: from.into(), secs, ..Default::default() }; let mut v = vec![Want { at: Some(0.0), ..w("id", "", 0.0) }]; for k in 0..3 { for j in 0..4 { v.push(w("song", "", 0.0)); if j == 1 { v.push(w("sweep", "", 0.0)); } } v.push(Want { title: ["Welcome", "Halfway", "What is next"][k].into(), ..w("talk", "", 30.0) }); v.push(w("ad", "", 120.0)); v.push(w("sweep", "", 0.0)); } v.push(w("song", "", 0.0));
    Clocks { clocks: vec![Clock { id: "music".into(), name: "Music hour".into(), wants: v }], week: vec![vec!["music".into(); 24]; 7], rules: Rules::default() }
}
#[cfg(test)]
mod tests {
    use super::{super::plan::*, *};
    fn lib(songs: usize, artists: usize) -> Vec<Track> { let t = |id: String, kind: &str, by: String, secs: f64| Track { path: id.clone(), title: id.clone(), id, kind: kind.into(), by, secs, out: (kind == "song").then_some(secs - 3.0), pace: 0, ..Default::default() };
        let mut v: Vec<Track> = (0..songs).map(|i| t(format!("s{i}"), "song", format!("The Artist {}", i % artists), 170.0 + (i * 37 % 110) as f64)).collect(); v.push(t("id".into(), "id", String::new(), 9.0)); for i in 0..3 { v.push(t(format!("sw{i}"), "sweep", String::new(), 5.0)); } for i in 0..9 { v.push(t(format!("ad{i}"), "ad", format!("Shop {}", i % 5), 30.0)); } v }
    const T: i64 = 1_798_434_000_000;
    fn week(lib: &[Track], hours: i64) -> List { let c = usual(); let mut p = Past::default(); let mut l = List::default(); for h in 0..hours { l.items.extend(hour(&c.clocks[0], lib, &mut p, &c.rules, T + h * 3_600_000, (h % 24) as u8, &format!("h{h}"))); } l }
    #[test] fn a_week_keeps_its_rules_and_every_hour_ends_on_time() {
        let l = week(&lib(400, 60), 168); let p = Plan::new(&l, &Acts::default(), &|_| false); let mut song: HashMap<&str, i64> = HashMap::new(); let mut by: HashMap<&str, i64> = HashMap::new(); let mut short = 0; let mut worst = 0;
        for (i, s) in p.slots.iter().enumerate() { let t = s.from / MS; if s.item.kind == "song" { if let Some(x) = song.insert(&s.item.title, t) { assert!(t - x >= 239 * 60_000, "{} after {} min", s.item.title, (t - x) / 60_000); } if let Some(x) = by.insert(&s.item.by, t) { assert!(t - x >= 88 * 60_000, "{} after {} min", s.item.by, (t - x) / 60_000); } }
            if s.item.hard { assert_eq!(t, s.item.at.unwrap()); if i > 0 { let gap = t - p.slots[i - 1].next / MS; worst = worst.max(gap); if gap > 3000 { short += 1; } let cut = &p.slots[i - 1]; if cut.cut { assert!((cut.from as f64 / 48000.0 + cut.item.next()) - s.from as f64 / 48000.0 < 60.0, "too much is lost: {:?}", p.slots[i.saturating_sub(5)..=i].iter().map(|s| (&s.item.id, &s.item.kind, s.item.next(), (s.from / MS - T) as f64 / 1000.0)).collect::<Vec<_>>()); } } } }
        assert_eq!(p.slots.iter().filter(|s| s.item.hard).count(), 168); assert!(worst < 25_000, "{worst}"); assert!(short < 60, "{short}"); assert!(l.items.iter().filter(|i| i.kind == "song").all(|i| i.note.is_empty()));
        for w in p.slots.windows(2) { if w[0].item.kind == "ad" && w[1].item.kind == "ad" { assert_ne!(w[0].item.by, w[1].item.by); } } let ads = p.slots.iter().filter(|s| s.item.kind == "ad").count(); assert!(ads > 168 * 11, "{ads}");
    }
    #[test] fn a_small_library_bends_the_rules_and_says_so_but_never_leaves_a_hole() { let l = week(&lib(9, 4), 10); let songs: Vec<_> = l.items.iter().filter(|i| i.kind == "song").collect(); assert!(songs.len() > 120); assert!(songs.iter().any(|i| !i.note.is_empty())); assert!(songs.windows(2).filter(|w| w[0].title == w[1].title).count() == 0); }
    #[test] fn the_same_hour_is_always_filled_the_same_way() { let a = lib(200, 40); assert_eq!(week(&a, 5), week(&a, 5)); }
    #[test] fn an_empty_shelf_an_end_date_and_hours_of_the_day() { let mut a = lib(50, 20); for x in a.iter_mut().take(25) { x.until = Some(T - 1); } for x in a.iter_mut().skip(25).take(10) { x.hours = Some((22, 5)); } let l = week(&a, 2); assert!(l.items.iter().filter(|i| i.kind == "song").all(|i| { let n: usize = i.title[1..].parse().unwrap(); n >= 25 })); assert!(week(&[], 1).items.iter().all(|i| i.kind == "talk")); assert!(usual().check().is_ok()); }
}
