//! The list, what people at the desk did to it, and what that makes of every moment. Like the television side it is a
//! plain calculation: both players, the desk and a player that just started all come to the same answer.
//!
//! Unlike television, pieces follow each other: each says when the next one may come in (`out`), and only the top of the
//! hour and the news are tied to the clock.
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// Everything is counted in samples since 1970, 48 in a thousandth of a second.
pub const MS: i64 = 48; pub const SEC: i64 = 48_000; pub const FOREVER: i64 = i64::MAX / 4;
fn no(b: &bool) -> bool { !b } fn nil(x: &f64) -> bool { *x == 0.0 } fn void(s: &String) -> bool { s.is_empty() }
/// One piece. `kind`: song, talk, ad, id, news, sweep, live, fill.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Piece { pub id: String, pub kind: String, #[serde(default)] pub title: String, #[serde(default, skip_serializing_if = "void")] pub by: String, #[serde(default)] pub path: String,
    /// How much of it there is to hear, from `start` (seconds into the file).
    pub secs: f64, #[serde(default, skip_serializing_if = "nil")] pub start: f64,
    /// Seconds of music before the singing.
    #[serde(default, skip_serializing_if = "nil")] pub intro: f64,
    /// The next one begins this long after the start. None: at the end. From there this one fades for `fade` seconds; 0: it rings out.
    #[serde(default, skip_serializing_if = "Option::is_none")] pub out: Option<f64>, #[serde(default, skip_serializing_if = "nil")] pub fade: f64,
    /// Tied to the clock (ms). `hard`: whatever is on gives way.
    #[serde(default, skip_serializing_if = "Option::is_none")] pub at: Option<i64>, #[serde(default, skip_serializing_if = "no")] pub hard: bool,
    /// Comes from outside: "in:<sound input>", "loop:<sound output>", or an address. `path`, if any, runs along silently and takes over when it stops.
    #[serde(default, skip_serializing_if = "Option::is_none")] pub live: Option<String>,
    /// Something about it that a person should know.
    #[serde(default, skip_serializing_if = "void")] pub note: String, /// The library's own name for it.
    #[serde(default, skip_serializing_if = "void")] pub of: String }
impl Piece { pub fn next(&self) -> f64 { self.out.unwrap_or(self.secs).clamp(0.05, self.secs.max(0.05)) } }
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)] pub struct List { /// Goes up with every change; the desk's changes say which list they belong to.
    #[serde(default)] pub rev: u64, pub items: Vec<Piece> }

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "do", rename_all = "lowercase")]
pub enum Do {
    /// Fade what is on and start the next one, or this one.
    Go { #[serde(default)] to: Option<String> }, Insert { item: Piece, #[serde(default)] after: Option<String> }, Drop { id: String }, Move { id: String, #[serde(default)] after: Option<String> },
    /// How one piece runs into the next.
    Blend { id: String, out: f64, fade: f64 },
    /// Somebody is driving: every piece waits to be started.
    Drive { on: bool },
    Cart { key: String, path: String, secs: f64, #[serde(default)] gain: f64, #[serde(default)] again: bool }, Hush { key: String }, Mic { on: bool },
    /// Everything goes out this much later, so that a word can be stopped. The time is filled with this sound. Again: what was held back is never heard.
    Late { path: String, secs: f64, #[serde(default)] gain: f64 }, Live,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)] pub struct Act { pub id: String, pub at: i64, #[serde(default)] pub by: String, #[serde(flatten)] pub act: Do }
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)] pub struct Acts { pub rev: u64, #[serde(default)] pub of: u64, #[serde(default)] pub acts: Vec<Act> }

/// A piece with its place: from, when the next one may come, and when it is silent at last. `cut`: it was sent away, and fades from here.
#[derive(Clone, Debug, PartialEq)] pub struct Slot { pub item: Piece, pub from: i64, pub next: i64, pub to: i64, pub fade: Option<(i64, i64)>, pub cut: bool }
#[derive(Clone, Debug, Default, PartialEq)] pub struct Plan { pub slots: Vec<Slot>, /// Since when it waits for somebody. Which pieces the clock pushed out.
    pub waits: Option<i64>, pub lost: Vec<String> }

const AWAY: i64 = SEC * 8 / 10; const TOP: i64 = SEC * 2;
/// The list with the desk's changes in it, before any time.
pub fn order(l: &List, a: &Acts) -> Vec<Piece> {
    let mut v = l.items.clone(); let place = |v: &Vec<Piece>, after: &Option<String>| after.as_ref().map_or(Some(0), |x| v.iter().position(|i| i.id == *x).map(|i| i + 1));
    for x in &a.acts { match &x.act {
        Do::Insert { item, after } => if !v.iter().any(|i| i.id == item.id) { if let Some(i) = place(&v, after) { v.insert(i, item.clone()); } },
        Do::Drop { id } => v.retain(|i| i.id != *id),
        Do::Move { id, after } => if after.as_ref() != Some(id) { if let Some(i) = v.iter().position(|i| i.id == *id) { let p = v.remove(i); let j = place(&v, after).unwrap_or(i); v.insert(j, p); } },
        Do::Blend { id, out, fade } => if let Some(i) = v.iter_mut().find(|i| i.id == *id) { i.out = Some(out.clamp(0.05, i.secs)); i.fade = fade.clamp(0.0, 30.0); },
        _ => {}
    } } v
}
impl Plan {
    /// `bad`: files that do not play. They are left out unless they already began.
    pub fn new(l: &List, a: &Acts, bad: &dyn Fn(&str) -> bool) -> Self {
        let q: Vec<Piece> = order(l, a).into_iter().filter(|i| i.live.is_some() || !i.path.is_empty() && !bad(&i.path)).collect(); let mut p = Self::default(); if q.is_empty() { return p; }
        let mut gos: Vec<(i64, Option<String>)> = a.acts.iter().filter_map(|x| if let Do::Go { to } = &x.act { Some((x.at * MS, to.clone())) } else { None }).collect(); gos.sort_by_key(|x| x.0); gos.reverse();
        let mut drive: Vec<(i64, bool)> = a.acts.iter().filter_map(|x| if let Do::Drive { on } = x.act { Some((x.at * MS, on)) } else { None }).collect(); drive.sort_by_key(|x| x.0);
        let driven = |t: i64| drive.iter().rev().find(|d| d.0 <= t).is_some_and(|d| d.1); let hand_back = |t: i64| drive.iter().find(|d| d.0 > t && !d.1).map(|d| d.0);
        let tops: Vec<(usize, i64)> = q.iter().enumerate().filter_map(|(i, x)| x.at.filter(|_| x.hard).map(|a| (i, a * MS))).collect();
        let mut t = q[0].at.unwrap_or(0) * MS; let mut i = 0; while gos.last().is_some_and(|g| g.0 < t) { gos.pop(); }
        while i < q.len() {
            // The clock: something due now or in a moment is not worth starting another piece for.
            let mut from = t;
            if !driven(t) { if let Some((j, at)) = tops[tops.partition_point(|x| x.0 <= i)..].iter().take_while(|(_, at)| *at <= t + 5 * SEC).last() { for x in &q[i..*j] { p.lost.push(x.id.clone()); } i = *j; from = t.max(*at); } if let Some(at) = q[i].at { from = from.max(at * MS); } }
            let x = &q[i]; let mut next = from + (x.next() * SEC as f64).round() as i64; let mut to = from + (x.secs * SEC as f64).round() as i64; let mut fade = (x.fade > 0.0).then(|| (next, next + (x.fade * SEC as f64) as i64)); let mut cut = false; let mut jump = None;
            let top = tops[tops.partition_point(|x| x.0 <= i)..].iter().find(|(_, at)| *at > from).filter(|(_, at)| *at < next && !driven(*at)).copied(); while gos.last().is_some_and(|g| g.0 < from) { gos.pop(); }
            let go = gos.last().filter(|g| g.0 < next).cloned();
            if let Some((g, want)) = go.filter(|g| top.is_none_or(|t| g.0 < t.1)) { gos.pop(); next = g; fade = Some((g, g + AWAY)); cut = true; jump = want.and_then(|w| q.iter().position(|x| x.id == w)).filter(|j| *j > i); }
            else if let Some((j, at)) = top { next = at; fade = Some((at - TOP, at)); cut = true; jump = Some(j); }
            if let Some(f) = fade { to = to.min(f.1); } p.slots.push(Slot { item: x.clone(), from, next, to: to.max(from), fade, cut });
            let n = jump.unwrap_or(i + 1); if cut { for y in &q[(i + 1).min(n)..n] { p.lost.push(y.id.clone()); } } i = n; t = next;
            // Somebody is driving: nothing starts until they say so, or give it back.
            if !cut && driven(t) { let g = gos.last().map(|g| g.0).unwrap_or(FOREVER); let b = hand_back(t).unwrap_or(FOREVER); if g.min(b) >= FOREVER { p.waits = Some(t); break; } if g <= b { let w = gos.pop().unwrap().1; if let Some(j) = w.and_then(|w| q.iter().position(|x| x.id == w)).filter(|j| *j >= i) { for y in &q[i..j] { p.lost.push(y.id.clone()); } i = j; } } t = g.min(b); }
        }
        p
    }
    /// The one that counts as being on at this moment: the last that began.
    pub fn at(&self, t: i64) -> Option<usize> { let i = self.slots.partition_point(|s| s.from <= t); (i > 0 && t < self.slots[i - 1].to.max(self.slots[i - 1].next)).then(|| i - 1) }
    /// Everything that sounds at this moment, and how loud (0 to 1).
    pub fn heard(&self, t: i64) -> impl Iterator<Item = (&Slot, f32)> { let i = self.slots.partition_point(|s| s.from <= t); self.slots[i.saturating_sub(6)..i].iter().filter(move |s| t < s.to).map(move |s| { let g = s.fade.map_or(1.0, |(a, b)| if t <= a { 1.0 } else { let x = 1.0 - (t - a) as f32 / (b - a).max(1) as f32; x.max(0.0) * x.max(0.0) }); (s, g) }) }
}
/// What lies over the list at this moment: sounds, the microphone and the delay.
#[derive(Clone, Debug, PartialEq)] pub struct Over { pub key: String, pub path: String, pub from: i64, pub to: i64, pub secs: f64, pub gain: f64, pub again: bool }
pub fn carts(a: &Acts, t: i64, back: i64) -> Vec<Over> {
    let mut v: HashMap<&str, Over> = HashMap::new(); for x in &a.acts { let at = x.at * MS; if at > t + 10 * SEC { continue; } match &x.act {
        Do::Cart { key, path, secs, gain, again } => { v.insert(key, Over { key: format!("{key}@{}", x.id), path: path.clone(), from: at, to: if *again { FOREVER } else { at + (secs * SEC as f64) as i64 }, secs: *secs, gain: *gain, again: *again }); }
        Do::Hush { key } => if let Some(o) = v.get_mut(key.as_str()) { o.to = o.to.min(at); }, _ => {} } }
    let mut v: Vec<_> = v.into_values().filter(|o| o.to > t - back).collect(); v.sort_by(|a, b| a.key.cmp(&b.key)); v
}
pub fn mic(a: &Acts, t: i64) -> bool { a.acts.iter().rev().find_map(|x| if let Do::Mic { on } = x.act { (x.at * MS <= t).then_some(on) } else { None }).unwrap_or(false) }
/// How much later everything goes out, and the sound that fills the gap while it does.
pub fn late(a: &Acts, t: i64) -> (i64, Option<Over>) {
    match a.acts.iter().rev().find(|x| x.at * MS <= t && matches!(x.act, Do::Late { .. } | Do::Live)) { Some(Act { id, at, act: Do::Late { path, secs, gain }, .. }) => { let (f, n) = (at * MS, (secs * SEC as f64) as i64); (n, (t < f + n).then(|| Over { key: format!("late@{id}"), path: path.clone(), from: f, to: f + n, secs: *secs, gain: *gain, again: false })) } _ => (0, None) }
}
/// What no longer matters. The past is only let go of at a piece that began exactly when the clock said, with nobody driving: from there everything can be worked out again.
pub fn forget(l: &mut List, a: &mut Acts, p: &Plan, before: i64) -> bool {
    let Some(s) = p.slots.iter().rev().find(|s| s.from <= before && s.item.hard && s.item.at.is_some_and(|x| x * MS == s.from) && !a.acts.iter().rev().find_map(|x| if let Do::Drive { on } = x.act { (x.at * MS <= s.from).then_some(on) } else { None }).unwrap_or(false)) else { return false };
    let from = s.from; let id = s.item.id.clone(); let q = order(l, a); let Some(i) = q.iter().position(|x| x.id == id) else { return false }; if i == 0 { return false; } let keep: std::collections::HashSet<&str> = q[i..].iter().map(|x| x.id.as_str()).collect();
    // Changes to the order are written into the list, so they do not have to be remembered.
    let (mic_on, delay) = (mic(a, from), a.acts.iter().rev().find(|x| x.at * MS <= from && matches!(x.act, Do::Late { .. } | Do::Live)).map(|x| x.id.clone()));
    let new: Vec<Piece> = q.iter().filter(|x| keep.contains(x.id.as_str())).cloned().collect(); let last_mic = a.acts.iter().rev().find(|x| x.at * MS <= from && matches!(x.act, Do::Mic { .. })).map(|x| x.id.clone()).filter(|_| mic_on);
    a.acts.retain(|x| match &x.act { Do::Insert { .. } | Do::Drop { .. } | Do::Move { .. } | Do::Blend { .. } => false, Do::Cart { again: true, .. } | Do::Hush { .. } => x.at * MS > from - 86_400 * SEC, Do::Drive { .. } | Do::Go { .. } => x.at * MS >= from, _ => x.at * MS >= from - 3600 * SEC || Some(&x.id) == last_mic.as_ref() || Some(&x.id) == delay.as_ref() }); l.items = new; true
}
#[cfg(test)]
mod tests {
    use super::*;
    const T: i64 = 1_800_000_000_000;
    fn s(id: &str, secs: f64) -> Piece { Piece { id: id.into(), kind: "song".into(), title: id.into(), path: id.into(), secs, out: Some(secs - 4.0), ..Default::default() } }
    fn top(id: &str, at: i64) -> Piece { Piece { at: Some(T + at * 1000), hard: true, out: None, ..s(id, 10.0) } }
    fn day() -> List { List { rev: 0, items: vec![top("id1", 0), s("a", 200.0), s("b", 200.0), s("c", 200.0), top("id2", 500), s("d", 200.0), s("e", 200.0)] } }
    fn acts(v: Vec<(i64, Do)>) -> Acts { Acts { rev: 1, of: 0, acts: v.into_iter().enumerate().map(|(i, (at, act))| Act { id: format!("x{i}"), at: T + at * 1000, by: String::new(), act }).collect() } }
    fn say(p: &Plan) -> Vec<(String, i64)> { p.slots.iter().map(|s| (s.item.id.clone(), (s.from - T * MS) / SEC)).collect() }
    fn v(x: &[(&str, i64)]) -> Vec<(String, i64)> { x.iter().map(|(a, b)| (a.to_string(), *b)).collect() }
    fn go(l: &List, a: &Acts) -> Plan { Plan::new(l, a, &|_| false) }
    #[test] fn pieces_follow_each_other_and_the_hour_begins_on_time() {
        let p = go(&day(), &Acts::default()); assert_eq!(say(&p), v(&[("id1", 0), ("a", 10), ("b", 206), ("c", 402), ("id2", 500), ("d", 510), ("e", 706)]));
        let c = &p.slots[3]; assert!(c.cut); assert_eq!(c.to, (T + 500_000) * MS); let g = |t: i64| p.heard((T + t) * MS).map(|(s, g)| (s.item.id.clone(), (g * 100.0) as i32)).collect::<Vec<_>>(); assert_eq!(g(207_000), vec![("a".into(), 100), ("b".into(), 100)]); assert_eq!(g(499_000), vec![("c".into(), 25)]); assert_eq!(g(500_000), vec![("id2".into(), 100)]);
    }
    #[test] fn next_now_brings_everything_forward_until_the_next_hour() {
        let p = go(&day(), &acts(vec![(50, Do::Go { to: None })])); assert_eq!(say(&p), v(&[("id1", 0), ("a", 10), ("b", 50), ("c", 246), ("id2", 500), ("d", 510), ("e", 706)]));
        let p = go(&day(), &acts(vec![(50, Do::Go { to: Some("c".into()) })])); assert_eq!(&say(&p)[..3], &v(&[("id1", 0), ("a", 10), ("c", 50)])[..]); assert_eq!(p.lost, vec!["b"]);
    }
    #[test] fn with_somebody_driving_nothing_starts_by_itself_and_the_clock_waits_too() {
        let d = Do::Drive { on: true }; let p = go(&day(), &acts(vec![(20, d.clone())])); assert_eq!(say(&p), v(&[("id1", 0), ("a", 10)])); assert_eq!(p.waits, Some((T + 206_000) * MS));
        let p = go(&day(), &acts(vec![(20, d.clone()), (220, Do::Go { to: None })])); assert_eq!(say(&p), v(&[("id1", 0), ("a", 10), ("b", 220)])); assert_eq!(p.waits, Some((T + 416_000) * MS));
        let p = go(&day(), &acts(vec![(20, d.clone()), (220, Do::Go { to: None }), (600, Do::Drive { on: false })])); assert_eq!(say(&p), v(&[("id1", 0), ("a", 10), ("b", 220), ("id2", 600), ("d", 610), ("e", 806)])); assert_eq!(p.lost, vec!["c"]);
    }
    #[test] fn changes_to_the_order() {
        let a = acts(vec![(20, Do::Insert { item: s("x", 30.0), after: Some("a".into()) }), (21, Do::Drop { id: "b".into() }), (22, Do::Move { id: "e".into(), after: Some("id2".into()) }), (23, Do::Blend { id: "x".into(), out: 20.0, fade: 5.0 })]);
        let p = go(&day(), &a); assert_eq!(say(&p), v(&[("id1", 0), ("a", 10), ("x", 206), ("c", 226), ("id2", 500), ("e", 510), ("d", 706)])); assert_eq!(p.slots[2].to, (T + 231_000) * MS);
        let p = Plan::new(&day(), &Acts::default(), &|x| x == "a"); assert_eq!(say(&p)[1].0, "b");
    }
    #[test] fn sounds_the_microphone_and_the_delay() {
        let c = |k: &str, again| Do::Cart { key: k.into(), path: k.into(), secs: 5.0, gain: 0.0, again }; let a = acts(vec![(10, c("horn", false)), (11, c("bed", true)), (12, Do::Mic { on: true }), (13, c("horn", false)), (20, Do::Hush { key: "bed".into() }), (30, Do::Mic { on: false }), (40, Do::Late { path: "id".into(), secs: 8.0, gain: 0.0 }), (60, Do::Live)]);
        let k = |t: i64| carts(&a, (T + t * 1000) * MS, 0).iter().filter(|o| o.from <= (T + t * 1000) * MS).map(|o| o.key.clone()).collect::<Vec<_>>(); assert_eq!(k(14), vec!["bed@x1", "horn@x3"]); assert_eq!(k(19), vec!["bed@x1"]); assert!(k(21).is_empty());
        let m = |t: i64| mic(&a, (T + t * 1000) * MS); assert!(!m(5) && m(12) && !m(30)); let l = |t: i64| { let x = late(&a, (T + t * 1000) * MS); (x.0 / SEC, x.1.is_some()) }; assert_eq!([l(39), l(41), l(49), l(61)], [(0, false), (8, true), (8, false), (0, false)]);
    }
    #[test] fn forgetting_the_past_changes_nothing_that_is_still_to_come() {
        let mut l = day(); let mut a = acts(vec![(20, Do::Go { to: None }), (21, Do::Move { id: "e".into(), after: Some("id2".into()) }), (520, Do::Go { to: None }), (521, Do::Mic { on: true })]); let was = go(&l, &a); assert!(forget(&mut l, &mut a, &was, (T + 550_000) * MS)); let now = go(&l, &a);
        assert_eq!(l.items[0].id, "id2"); let from = |p: &Plan| p.slots.iter().filter(|s| s.from >= (T + 500_000) * MS).cloned().collect::<Vec<_>>(); assert_eq!(from(&was), from(&now)); assert!(mic(&a, (T + 600_000) * MS));
        // Not while somebody was driving through the hour.
        let mut l = day(); let mut a = acts(vec![(20, Do::Drive { on: true }), (600, Do::Drive { on: false })]); let was = go(&l, &a); assert!(!forget(&mut l, &mut a, &was, (T + 700_000) * MS)); assert_eq!(l, day());
    }
}
