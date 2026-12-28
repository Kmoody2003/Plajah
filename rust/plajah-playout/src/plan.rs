//! What the operator changed, laid over the rundown. The rundown says what was planned; the edits say what a
//! person did about it, each with the exact moment it takes effect. Both players work out the result from the
//! same two files, so they agree to the frame, a restart lands in the same place, and a rundown written again by
//! the schedule never loses a change.
//!
//! After a change the channel may run early or late. Early: the next fixed start is waited for, and filler covers
//! the wait. Late: items follow on in order, whole, and every gap in the plan is used to catch up. From the moment
//! an item starts at its planned time again the rundown is followed as if nothing had happened.
use crate::rundown::{Item, Rundown, Slot, FOREVER};
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(tag = "do", rename_all = "lowercase")]
pub enum Act {
    /// Leave what is on air and start this item now, from its beginning. None: whatever is next.
    Go { #[serde(default)] to: Option<String> },
    /// Play this extra item after the one named (None: after what is on air), or at once, in which case what it
    /// interrupts carries on afterwards from where it was.
    Insert { item: Item, #[serde(default)] after: Option<String>, #[serde(default)] now: bool },
    /// Take one coming item out.
    Drop { #[serde(rename = "what")] id: String },
    /// Start nothing new once the item named (None: what is on air) has ended, until this time (UTC ms). None: until told.
    Hold { #[serde(default)] after: Option<String>, #[serde(default)] until: Option<i64> },
    /// Forget any delay: straight to what the rundown has on at this moment, joined on the way.
    Rejoin,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Edit { pub id: String, /// When it takes effect, UTC milliseconds.
    pub at: i64, #[serde(default)] pub by: String, #[serde(flatten)] pub act: Act }
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Edits { #[serde(default)] pub rev: u64, #[serde(default)] pub edits: Vec<Edit> }

/// One stretch of air, complete in itself. `item` None is a gap. `from` is when the item's first frame is due,
/// which can be before `since`, when it was joined on the way.
#[derive(Clone, Debug, PartialEq)]
pub struct Show { pub item: Option<Item>, pub since: i64, pub from: i64, pub to: i64, /// Frames late (or early, below zero) against the rundown.
    pub late: i64, /// Put there by an operator.
    pub extra: bool, /// A gap somebody asked for.
    pub held: bool }
impl Show { pub fn key(&self) -> String { match &self.item { Some(i) => format!("{}@{}", i.id, self.from), None => format!("gap@{}", self.from) } } }

#[derive(Clone, Debug, PartialEq)]
enum Seg { One(Show), /// The rundown as it is, this many frames later.
    Plan { since: i64, to: i64, shift: i64 } }
impl Seg { fn to(&self) -> i64 { match self { Seg::One(s) => s.to, Seg::Plan { to, .. } => *to } } }

/// The rundown with the edits applied. Cheap to ask, whole and never changed: a new one is made instead.
#[derive(Clone, Debug)]
pub struct Plan { pub rd: Rundown, segs: Vec<Seg> }

impl std::ops::Deref for Plan { type Target = Rundown; fn deref(&self) -> &Rundown { &self.rd } }

/// What is being shown while working through the edits. `then`: where in the rundown it goes on after this.
struct Cur { show: Show, then: i64 }
struct Work<'a> { rd: &'a Rundown, queue: VecDeque<Wait>, drops: Vec<String>, after: Vec<(String, After)>, /// The first in the queue was asked for at once: nothing goes before it.
    urgent: bool, early: bool, pos: i64, then: i64 }
/// What comes before the rundown goes on: an item (put in by hand? how late?), or a hold (until when?).
enum Wait { Play(Item, bool, i64), Hold(Option<i64>) }
impl Wait { fn is(&self, id: &str) -> bool { matches!(self, Wait::Play(x, ..) if x.id == id) } }
#[derive(Clone)] enum After { Play(Item), Hold(Option<i64>) }

/// Less than this left of an interrupted item is not worth coming back to.
const SCRAP: f64 = 3.0;
/// Items worked through at most: a guard, far beyond any real list.
const LONGEST: usize = 200_000;

impl Plan {
    pub fn new(rd: Rundown, ed: &Edits) -> Self {
        let mut e: Vec<&Edit> = ed.edits.iter().collect(); e.sort_by_key(|e| e.at);
        let segs = work(&rd, &e); Self { rd, segs }
    }
    /// What is on air at this frame, and until when.
    pub fn at(&self, frame: i64) -> Show {
        let i = self.segs.partition_point(|s| s.to() <= frame).min(self.segs.len() - 1);
        match &self.segs[i] {
            Seg::One(s) => s.clone(),
            Seg::Plan { since, to, shift } => { let s = self.rd.slot(frame - shift); let mut w = plain(self.rd.item(&s), &s, *shift); w.since = w.since.max(*since); w.to = w.to.min(*to); w }
        }
    }
    /// Is the rundown followed as planned from this frame on, whatever was changed before?
    pub fn settled(&self, frame: i64) -> bool { matches!(self.segs.last(), Some(Seg::Plan { since, shift: 0, .. }) if *since <= frame) }
}
fn plain(item: Option<Item>, s: &Slot, shift: i64) -> Show { let k = |f: i64| if f.abs() >= FOREVER { f } else { f + shift }; Show { item, since: k(s.from), from: k(s.from), to: k(s.to), late: shift, extra: false, held: false } }
fn gap(from: i64, to: i64, held: bool) -> Show { Show { item: None, since: from, from, to, late: 0, extra: false, held } }

fn work(rd: &Rundown, edits: &[&Edit]) -> Vec<Seg> {
    let mut out: Vec<Seg> = vec![]; let all = Seg::Plan { since: -FOREVER, to: FOREVER, shift: 0 };
    let when = |e: &Edit| rd.frame_at(e.at.saturating_mul(1000).saturating_add(500));
    let mut i = 0; let mut shift = 0i64; let mut since = -FOREVER;
    // Following the rundown until something happens; then item by item until it is followed again.
    while i < edits.len() {
        let t = when(edits[i]);
        let s = rd.slot(t - shift); let show = plain(rd.item(&s), &s, shift);
        if show.from > since { out.push(Seg::Plan { since, to: show.from, shift }); }
        let mut show = show; show.since = show.since.max(since);
        let mut w = Work { rd, queue: VecDeque::new(), drops: vec![], after: vec![], urgent: false, early: false, pos: 0, then: s.to };
        let mut cur = Cur { show, then: s.to };
        let mut n = 0;
        loop {
            n += 1; if n > LONGEST { out.push(all); return out; }
            if i < edits.len() && when(edits[i]) < cur.show.to {
                let t = when(edits[i]).max(cur.show.since);
                if matches!(edits[i].act, Act::Rejoin) {
                    cur.show.to = t; if t > cur.show.since { out.push(Seg::One(cur.show)); }
                    shift = 0; since = t; i += 1; break;
                }
                w.apply(&edits[i].act, t, &mut cur); i += 1;
                if cur.show.to > cur.show.since { continue; }
            } else if cur.show.to >= FOREVER { out.push(Seg::One(cur.show)); return out; }
            if cur.show.to > cur.show.since { out.push(Seg::One(cur.show.clone())); }
            w.pos = cur.show.to; w.then = cur.then;
            if let Some(it) = &cur.show.item { let id = it.id.clone(); w.fire(&id); }
            match w.next() { Ok(c) => cur = c, Err(s) => { shift = s; since = w.pos; break; } }
        }
    }
    out.push(Seg::Plan { since, to: FOREVER, shift }); out
}

impl Work<'_> {
    /// Something was waiting for this item to end.
    fn fire(&mut self, id: &str) {
        // Interrupted, and coming back: it has not ended yet.
        if self.urgent && self.queue.iter().any(|q| q.is(id)) { self.urgent = false; return; }
        let (hit, rest): (Vec<_>, Vec<_>) = std::mem::take(&mut self.after).into_iter().partition(|x| x.0 == id); self.after = rest;
        // In the order asked, but a hold comes straight after the item, before whatever was waiting there already.
        let first = (std::mem::take(&mut self.urgent) as usize).min(self.queue.len()); let mut put = first;
        for (_, a) in hit { match a { After::Play(x) => { self.queue.insert(put, Wait::Play(x, true, 0)); put += 1; } After::Hold(u) => { self.queue.insert(first, Wait::Hold(u)); put = first; } } }
    }
    /// Is this item still to come, in the rundown from here?
    fn ahead(&self, id: &str) -> Option<Slot> {
        if !self.rd.items.iter().any(|x| x.id == id) { return None; }
        let mut f = self.then;
        for _ in 0..=self.rd.items.len() * 2 + 2 { if f >= FOREVER { return None; } let s = self.rd.slot(f); if s.item.is_some_and(|i| self.rd.items[i].id == id) { return Some(s); } f = s.to; }
        None
    }
    fn coming(&self, id: &str) -> bool { self.queue.iter().any(|q| q.is(id)) || self.after.iter().any(|a| matches!(&a.1, After::Play(x) if x.id == id)) || self.ahead(id).is_some() }
    fn apply(&mut self, act: &Act, t: i64, cur: &mut Cur) {
        self.then = cur.then; let on = cur.show.item.as_ref().map(|x| x.id.clone());
        let named = |w: &Self, a: &Option<String>| a.clone().filter(|a| Some(a) != on.as_ref() && w.coming(a)).or(on.clone());
        match act {
            Act::Go { to } => {
                cur.show.to = t; while matches!(self.queue.front(), Some(Wait::Hold(_))) { self.queue.pop_front(); } self.early = true; self.urgent = false;
                // Leaving an item on purpose: a hold that was waiting for its end has had its answer.
                if let Some(o) = &on { self.after.retain(|a| a.0 != *o || matches!(a.1, After::Play(_))); }
                if let Some(id) = to {
                    if let Some(k) = self.queue.iter().position(|q| q.is(id)) { self.queue.drain(..k); }
                    else if let Some(k) = self.after.iter().position(|a| matches!(&a.1, After::Play(x) if x.id == *id)) {
                        // Whatever was waiting in front of it is passed over; what waits behind it still follows.
                        let (host, a) = self.after.remove(k); let mut n = 0; self.after.retain(|a| { n += 1; n > k || a.0 != host });
                        if let After::Play(x) = a { self.queue.push_front(Wait::Play(x, true, 0)); self.urgent = true; }
                    }
                    else if let Some(s) = self.ahead(id) { self.queue.clear(); cur.then = s.from; }
                }
            }
            Act::Insert { item, after, now } => {
                if item.frames <= 0 || item.start < 0 { return; }
                match (named(self, after), *now && after.is_none()) {
                    (Some(a), false) => self.after.push((a, After::Play(item.clone()))),
                    _ => {
                        // Straight away. What was on comes back where it was; a gap simply goes on.
                        if let Some(x) = &cur.show.item { let left = cur.show.to - t; if self.rd.secs(left) > SCRAP { let mut r = x.clone(); r.start += t - cur.show.from; r.frames = left; r.at = None; self.queue.push_front(Wait::Play(r, cur.show.extra, cur.show.late)); } }
                        else if cur.show.held { self.queue.push_front(Wait::Hold(if cur.show.to >= FOREVER { None } else { Some(self.rd.time_of(cur.show.to) / 1000) })); }
                        self.queue.push_front(Wait::Play(item.clone(), true, 0)); self.urgent = true; cur.show.to = t;
                    }
                }
            }
            Act::Drop { id } => {
                if Some(id) == on.as_ref() { return; }
                let n = (self.queue.len(), self.after.len());
                self.queue.retain(|q| !q.is(id)); self.after.retain(|a| !matches!(&a.1, After::Play(x) if x.id == *id));
                if n == (self.queue.len(), self.after.len()) && self.ahead(id).is_some() { self.drops.push(id.clone()); }
            }
            Act::Hold { after, until } => match named(self, after) {
                Some(a) => self.after.push((a, After::Hold(*until))),
                None => { let u = until.map_or(FOREVER, |u| self.rd.frame_at(u * 1000 + 500)); if u > cur.show.to || cur.show.to >= FOREVER { cur.show.to = u.max(t); } cur.show.held = true; }
            },
            Act::Rejoin => {}
        }
    }
    /// What follows at `pos`. Err: the rundown is in charge again, this many frames late.
    fn next(&mut self) -> Result<Cur, i64> {
        loop {
            // Whatever was asked for by hand comes first.
            match self.queue.pop_front() {
                Some(Wait::Play(x, extra, late)) => { self.early = false; let to = self.pos + x.frames; return Ok(Cur { show: Show { item: Some(x), since: self.pos, from: self.pos, to, late, extra, held: false }, then: self.then }); }
                Some(Wait::Hold(u)) => { let u = u.map_or(FOREVER, |u| self.rd.frame_at(u * 1000 + 500)); if u > self.pos { return Ok(Cur { show: gap(self.pos, u, true), then: self.then }); } continue; }
                None => {}
            }
            if self.then >= FOREVER { return Ok(Cur { show: gap(self.pos, FOREVER, false), then: FOREVER }); }
            let s = self.rd.slot(self.then);
            let Some(k) = s.item else { self.then = s.to; continue };
            let x = &self.rd.items[k];
            if let Some(d) = self.drops.iter().position(|d| *d == x.id) { self.drops.remove(d); self.then = s.to; let id = x.id.clone(); self.fire(&id); continue; }
            let start = if x.at.is_some() && !self.early { self.pos.max(s.from) } else { self.pos };
            if start > self.pos { let to = start; return Ok(Cur { show: gap(self.pos, to, false), then: self.then }); }
            // Nothing left to do that the rundown does not already say?
            if !self.early || self.pos == s.from {
                let (d, a) = (self.drops.clone(), self.after.clone());
                self.drops = d.into_iter().filter(|d| self.ahead(d).is_some()).collect(); self.after = a.into_iter().filter(|a| self.ahead(&a.0).is_some()).collect();
                let loose = self.rd.items.iter().all(|i| i.at.is_none());
                if self.drops.is_empty() && self.after.is_empty() && (self.pos == s.from || loose) { return Err(self.pos - s.from); }
            }
            self.early = false; self.then = s.to;
            return Ok(Cur { show: Show { item: Some(x.clone()), since: self.pos, from: self.pos, to: self.pos + s.to - s.from, late: self.pos - s.from, extra: false, held: false }, then: s.to });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const T0: i64 = 1_800_000_000_000;
    fn it(id: &str, secs: i64, at: Option<i64>) -> Item { Item { id: id.into(), title: String::new(), path: id.into(), start: 0, frames: secs * 50, at: at.map(|s| T0 + s * 1000), ad: None, captions: None } }
    fn rd(items: Vec<Item>, repeat: bool) -> Rundown { Rundown { rate: (50, 1), begins: T0, repeat, filler: None, items, breaks: vec![] } }
    /// a 0-100, 20 s hole, b 120-220, c 220-320, 30 s hole, d 350-450, e 450-550
    fn day() -> Rundown { rd(vec![it("a", 100, Some(0)), it("b", 100, Some(120)), it("c", 100, Some(220)), it("d", 100, Some(350)), it("e", 100, Some(450))], false) }
    fn ed(at: i64, act: Act) -> Edit { Edit { id: format!("e{at}"), at: T0 + at * 1000, by: String::new(), act } }
    fn plan(r: Rundown, e: Vec<Edit>) -> Plan { Plan::new(r, &Edits { rev: 1, edits: e }) }
    /// The whole of it as "item from-to", in seconds.
    fn list(p: &Plan, from: i64, to: i64) -> String {
        let mut f = from * 50; let mut v = vec![];
        while f < to * 50 { let s = p.at(f); assert!(s.since <= f && f < s.to, "{s:?} at {f}"); let n = s.item.as_ref().map_or(if s.held { "hold".into() } else { "-".to_string() }, |i| if i.start > 0 { format!("{}+{}", i.id, i.start / 50) } else { i.id.clone() }); v.push(format!("{n} {}-{}", s.since.max(from * 50) / 50, if s.to >= FOREVER { "".into() } else { (s.to / 50).to_string() })); f = s.to; }
        v.join(", ")
    }
    fn go(to: Option<&str>) -> Act { Act::Go { to: to.map(Into::into) } }
    fn ins(id: &str, secs: i64, after: Option<&str>, now: bool) -> Act { Act::Insert { item: it(id, secs, None), after: after.map(Into::into), now } }
    fn hold(after: Option<&str>, until: Option<i64>) -> Act { Act::Hold { after: after.map(Into::into), until: until.map(|s| T0 + s * 1000) } }

    #[test] fn without_edits_it_is_the_rundown() {
        let (r, p) = (day(), plan(day(), vec![])); let mut f = -100;
        while f < 40_000 { let (s, w) = (r.slot(f), p.at(f)); assert_eq!((s.key(&r), s.from, s.to), (w.key(), w.from, w.to)); f += 77; }
        assert!(p.settled(0));
    }
    #[test] fn skipping_starts_the_next_one_and_filler_waits_for_the_plan() {
        let p = plan(day(), vec![ed(50, go(None))]);
        assert_eq!(list(&p, 0, 450), "a 0-50, b 50-150, - 150-220, c 220-320, - 320-350, d 350-450"); assert!(p.settled(220 * 50) && !p.settled(100 * 50));
        assert_eq!(list(&plan(day(), vec![ed(50, go(Some("d")))]), 0, 550), "a 0-50, d 50-150, - 150-450, e 450-550");
    }
    #[test] fn an_extra_item_makes_it_late_and_the_gaps_win_it_back() {
        let p = plan(day(), vec![ed(50, ins("x", 40, None, false))]);
        assert_eq!(list(&p, 0, 450), "a 0-100, x 100-140, b 140-240, c 240-340, - 340-350, d 350-450");
        assert_eq!((p.at(200 * 50).late, p.at(400 * 50).late), (20 * 50, 0)); assert!(p.settled(350 * 50));
    }
    #[test] fn breaking_in_comes_back_where_it_was() {
        assert_eq!(list(&plan(day(), vec![ed(50, ins("news", 10, None, true))]), 0, 220), "a 0-50, news 50-60, a+50 60-110, - 110-120, b 120-220");
        // Two seconds from the end there is nothing to come back to.
        assert_eq!(list(&plan(day(), vec![ed(98, ins("news", 10, None, true))]), 0, 220), "a 0-98, news 98-108, - 108-120, b 120-220");
    }
    #[test] fn a_hold_waits_and_then_runs_late() {
        assert_eq!(list(&plan(day(), vec![ed(50, hold(None, None))]), 0, 900), "a 0-100, hold 100-");
        assert_eq!(list(&plan(day(), vec![ed(50, hold(None, Some(135)))]), 0, 450), "a 0-100, hold 100-135, b 135-235, c 235-335, - 335-350, d 350-450");
        // Let go before it mattered: nothing happened.
        assert_eq!(list(&plan(day(), vec![ed(50, hold(None, Some(80)))]), 0, 450), list(&plan(day(), vec![]), 0, 450));
        assert_eq!(list(&plan(day(), vec![ed(105, hold(None, None)), ed(300, go(None))]), 0, 400), "a 0-100, hold 100-300, b 300-400");
        assert_eq!(list(&plan(day(), vec![ed(10, hold(Some("c"), None))]), 0, 900), "a 0-100, - 100-120, b 120-220, c 220-320, hold 320-");
    }
    #[test] fn something_can_play_during_a_hold() {
        let e = vec![ed(50, hold(None, None)), ed(130, ins("x", 10, None, true))];
        assert_eq!(list(&plan(day(), e.clone()), 0, 900), "a 0-100, hold 100-130, x 130-140, hold 140-");
        // Let go while it plays: it finishes first.
        let mut e = e; e[0].act = hold(None, Some(135)); assert_eq!(list(&plan(day(), e), 0, 240), "a 0-100, hold 100-130, x 130-140, b 140-240");
    }
    #[test] fn holds_and_skips_mind_what_is_already_waiting() {
        let two = || vec![ed(10, ins("x", 10, None, false)), ed(11, ins("y", 5, None, false))]; let with = |a: Act| { let mut e = two(); e.push(ed(50, a)); e };
        assert_eq!(list(&plan(day(), with(hold(None, None))), 0, 900), "a 0-100, hold 100-");
        assert_eq!(list(&plan(day(), with(hold(None, Some(130)))), 0, 220), "a 0-100, hold 100-130, x 130-140, y 140-145, b 145-245");
        assert_eq!(list(&plan(day(), with(go(None))), 0, 60), "a 0-50, x 50-60");
        assert_eq!(list(&plan(day(), with(go(Some("x")))), 0, 200), "a 0-50, x 50-60, y 60-65, - 65-120, b 120-220");
        assert_eq!(list(&plan(day(), with(go(Some("y")))), 0, 200), "a 0-50, y 50-55, - 55-120, b 120-220");
        // Held, with x still waiting: going on plays it. Asked for after a hold, an item plays before it.
        let mut e = with(hold(None, None)); e.push(ed(120, go(None))); assert_eq!(list(&plan(day(), e), 0, 135), "a 0-100, hold 100-120, x 120-130, y 130-135");
        assert_eq!(list(&plan(day(), vec![ed(10, hold(None, None)), ed(11, ins("x", 10, None, false))]), 0, 900), "a 0-100, x 100-110, hold 110-");
    }
    #[test] fn every_edit_reads_back_as_it_was_written() {
        let all = vec![go(None), go(Some("b")), ins("x", 10, Some("a"), false), ins("y", 5, None, true), Act::Drop { id: "b".into() }, hold(Some("a"), Some(5)), hold(None, None), Act::Rejoin];
        let e = Edits { rev: 3, edits: all.into_iter().enumerate().map(|(i, a)| ed(i as i64, a)).collect() };
        assert_eq!(serde_json::from_slice::<Edits>(&serde_json::to_vec_pretty(&e).unwrap()).unwrap(), e);
    }
    #[test] fn a_hold_after_an_interrupted_item_waits_for_its_real_end() {
        assert_eq!(list(&plan(day(), vec![ed(20, hold(None, None)), ed(50, ins("news", 10, None, true))]), 0, 900), "a 0-50, news 50-60, a+50 60-110, hold 110-");
        assert_eq!(list(&plan(day(), vec![ed(20, ins("y", 5, None, false)), ed(50, ins("news", 10, None, true))]), 0, 220), "a 0-50, news 50-60, a+50 60-110, y 110-115, - 115-120, b 120-220");
    }
    #[test] fn rejoining_forgets_the_delay() {
        let p = plan(day(), vec![ed(50, ins("x", 40, None, false)), ed(230, Act::Rejoin)]);
        assert_eq!(list(&p, 0, 350), "a 0-100, x 100-140, b 140-230, c 230-320, - 320-350");
        let s = p.at(231 * 50); assert_eq!((s.from, s.since, s.key()), (220 * 50, 230 * 50, "c@11000".into()));
    }
    #[test] fn taking_one_out_leaves_a_hole_or_wins_time_back() {
        assert_eq!(list(&plan(day(), vec![ed(50, Act::Drop { id: "c".into() })]), 0, 450), "a 0-100, - 100-120, b 120-220, - 220-350, d 350-450");
        assert_eq!(list(&plan(day(), vec![ed(50, ins("x", 40, None, false)), ed(60, Act::Drop { id: "b".into() })]), 0, 320), "a 0-100, x 100-140, - 140-220, c 220-320");
        assert_eq!(list(&plan(day(), vec![ed(50, ins("x", 40, None, false)), ed(60, Act::Drop { id: "x".into() })]), 0, 220), "a 0-100, - 100-120, b 120-220");
    }
    #[test] fn a_hole_can_be_filled_ahead_of_time() {
        let p = plan(day(), vec![ed(10, ins("x", 30, Some("c"), false)), ed(20, ins("y", 5, Some("a"), false)), ed(21, ins("z", 5, Some("a"), false))]);
        assert_eq!(list(&p, 0, 450), "a 0-100, y 100-105, z 105-110, - 110-120, b 120-220, c 220-320, x 320-350, d 350-450"); assert!(p.settled(350 * 50));
    }
    #[test] fn a_loop_without_times_just_moves() {
        let r = || rd(vec![it("a", 10, None), it("b", 20, None)], true);
        let p = plan(r(), vec![ed(1000, go(None))]); // a 990-1000, b 1000..: nothing to skip but the boundary itself
        assert_eq!(p.at(1000 * 50).item.unwrap().id, "a");
        let p = plan(r(), vec![ed(3605, go(None)), ed(3700, ins("x", 7, None, false))]);
        assert_eq!(list(&p, 3600, 3700), "a 3600-3605, b 3605-3625, a 3625-3635, b 3635-3655, a 3655-3665, b 3665-3685, a 3685-3695, b 3695-3715");
        assert_eq!(list(&p, 3700, 3760), "b 3700-3715, x 3715-3722, a 3722-3732, b 3732-3752, a 3752-3762"); assert!(!p.settled(FOREVER - 1));
        assert_eq!(p.at(86400 * 365 * 50).late, 2 * 50);
    }
    #[test] fn what_is_no_longer_in_the_list_does_no_harm() {
        let p = plan(day(), vec![ed(50, Act::Drop { id: "gone".into() }), ed(51, go(Some("gone"))), ed(52, ins("x", 5, Some("gone"), false)), ed(53, hold(Some("gone"), Some(60)))]);
        assert_eq!(list(&p, 0, 320), "a 0-51, b 51-151, x 151-156, - 156-220, c 220-320");
        assert_eq!(list(&plan(rd(vec![], true), vec![ed(5, go(None)), ed(6, ins("x", 5, None, true))]), 0, 20), "- 0-5, - 5-6, x 6-11, - 11-");
    }
    #[test] fn any_order_of_buttons_leaves_every_frame_with_one_owner() {
        // A cheap random operator, the same every run.
        let mut n = 7u64; let mut r = |m: u64| { n ^= n << 13; n ^= n >> 7; n ^= n << 17; n % m };
        for _ in 0..3000 {
            let ids = ["a", "b", "c", "d", "e", "x1", "zz"]; let mut t = 0i64; let mut e = vec![];
            for k in 0..r(7) { t += r(120) as i64; let id = ids[r(7) as usize]; let o = if r(2) == 0 { None } else { Some(id) };
                e.push(ed(t, match r(5) { 0 => go(o), 1 => ins(&format!("x{k}"), 1 + r(60) as i64, o, r(2) == 0), 2 => Act::Drop { id: id.into() }, 3 => hold(o, if r(3) == 0 { None } else { Some(t + r(200) as i64) }), _ => Act::Rejoin })); }
            let rep = r(3) == 0; let base = if rep { rd(vec![it("a", 30, None), it("b", 40, None), it("c", 5, None)], true) } else { day() };
            let p = plan(base, e.clone()); let mut f = -50; let mut end = f;
            while f < 700 * 50 { let s = p.at(f); assert!(s.since <= f && f < s.to && s.from <= s.since, "{e:?}\n{s:?} at {f}"); assert!(end == f || s.since == end, "{e:?}\n{s:?}"); end = s.to; f = s.to; }
            // Asked in the middle, the same answer.
            for _ in 0..5 { let f = r(700 * 50) as i64; let s = p.at(f); assert_eq!(p.at(s.since.max(-50)), s); }
        }
    }
}
