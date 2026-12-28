//! Keeps a channel on air: follows the rundown, opens what is next in good time, and repairs whatever breaks.
//! Order of preference at every moment: the scheduled item, the filler, a plain slate. Never a frozen output.
use crate::{engine::Engine, plan::{Plan, Show}, rundown::FOREVER};
use serde_json::{json, Value};
use std::collections::HashMap;
use windows::Win32::Foundation::HWND;

/// How far ahead the next item is opened.
const AHEAD: f64 = 8.0;
/// A clip with no new picture for this long is stuck.
const STUCK: f64 = 0.6;
const FILL: &str = "fill";

#[derive(Clone)]
struct Play { key: String, path: String, title: String, /// UTC seconds at which the clip is at `base`.
    from: f64, base: f64, to: f64, free: bool }

#[derive(Default)]
struct Try { n: u32, fails: u32, again: f64, late: u32, /// How long it took to open, when that was too long.
    took: f64 }

pub struct Screen { pub hwnd: HWND, pub w: u32, pub h: u32, pub at: (i32, i32), pub hz: f64, /// None: picture only. See sound::run.
    pub sound: Option<String>, /// Is this player the one in front? Only that one is heard.
    pub front: Option<fn() -> bool>, /// No screen at all: pictures are asked for one by one (Engine::told).
    pub told: bool }

pub struct Air {
    engine: Option<Engine>, screen: Screen, rd: Plan, tries: HashMap<String, Try>, opened: HashMap<String, (f64, f64)>,
    airing: Option<String>, taken_at: f64, last: f64, seen: (u64, f64), pub heals: u64, pub events: Vec<Value>, pub skip: fn(&str) -> bool, engine_tries: u32,
    /// Showing the right thing, and it moves. The player behind takes the front when this one is not.
    pub good: bool, /// Decoders that stopped answering. Their threads never come back, so a few mean: start a fresh process.
    pub jams: u32, sounding: (u64, f64), /// How much louder or softer each file has to be, by its path.
    pub levels: HashMap<String, f32>,
}

impl Air {
    pub fn new(screen: Screen, rd: Plan) -> Self {
        Self { engine: None, screen, rd, tries: HashMap::new(), opened: HashMap::new(), airing: None, taken_at: 0.0, last: 0.0, seen: (0, 0.0), heals: 0, events: vec![], skip: |_| false, engine_tries: 0, good: false, jams: 0, sounding: (0, 0.0), levels: HashMap::new() }
    }
    /// A changed rundown. What is on air stays, as long as the new list still has it at this time.
    pub fn set(&mut self, rd: Plan) { self.rd = rd; self.note(json!({"ev": "rundown", "items": self.rd.items.len()})); }
    fn note(&mut self, v: Value) { self.events.push(v); }
    /// Refreshes drawn: the proof of life the watchdog reads.
    pub fn pulse(&self) -> u64 { self.seen.0 }
    pub fn key(&self) -> &str { self.airing.as_deref().map_or("", |s| s.rsplit_once('#').map_or(s, |x| x.0)) }
    /// Seconds since the sound card last asked for sound.
    pub fn quiet_for(&self, steady: f64) -> f64 { if self.screen.sound.is_some() { steady - self.sounding.1 } else { 0.0 } }
    pub fn engine(&self) -> Option<&Engine> { self.engine.as_ref() }

    fn blocked(&self, key: &str, t: f64) -> bool { (self.skip)(key) || self.tries.get(key).is_some_and(|x| x.fails >= 2 && t < x.again) }
    fn id(&self, key: &str) -> String { format!("{key}#{}", self.tries.get(key).map_or(0, |x| x.n)) }
    fn play(&self, s: &Show, t: f64) -> Option<Play> {
        let to = if s.to >= FOREVER { f64::MAX } else { self.rd.time_of(s.to) as f64 / 1e6 };
        if let Some(x) = &s.item {
            let key = s.key();
            if !self.blocked(&key, t) { return Some(Play { key, path: x.path.clone(), title: x.title.clone(), from: self.rd.time_of(s.from) as f64 / 1e6, base: self.rd.secs(x.start), to, free: false }); }
        }
        self.fill(t).map(|f| Play { to, ..f })
    }
    fn fill(&self, t: f64) -> Option<Play> {
        let path = self.rd.filler.clone()?;
        (!self.blocked(FILL, t)).then(|| Play { key: FILL.into(), path, title: "Filler".into(), from: t, base: 0.0, to: f64::MAX, free: true })
    }
    fn fail(&mut self, key: &str, t: f64, why: &str) {
        let x = self.tries.entry(key.into()).or_default(); x.n += 1; x.fails += 1; x.again = t + 20.0;
        self.heals += 1; self.note(json!({"ev": "fault", "key": key, "why": why}));
    }
    /// Open a clip if it is not already open. `lead`: how long opening may take before it is due.
    fn open(&mut self, p: &Play, t: f64, lead: f64, have: &[String]) {
        let id = self.id(&p.key); if have.contains(&id) { return; }
        let start = if p.free { 0.0 } else { p.base + (t + lead - p.from).max(0.0) };
        if let Some(e) = &self.engine { e.load(&id, &p.path, p.free, start); if let Some(g) = self.levels.get(&p.path) { e.level(&id, *g); } self.opened.insert(id, (t, start)); }
    }

    /// Run often (every 20 ms or so) with UTC seconds and the same moment on the steady counter.
    /// Err: this process cannot go on, start another.
    pub fn tick(&mut self, t: f64, steady: f64) -> Result<(), &'static str> {
        self.last = steady;
        // 1. The output itself.
        if self.engine.as_ref().is_some_and(|e| e.stats(false).dead) {
            self.good = false; self.engine = None; self.opened.clear(); self.airing = None; self.heals += 1; self.note(json!({"ev": "fault", "why": "the graphics output stopped; building a new one"}));
        }
        if self.engine.is_none() {
            let s = &self.screen;
            match if s.told { Engine::told(s.w, s.h, s.at) } else { Engine::new(Some(s.hwnd), s.w, s.h, s.at, s.hz) } {
                Ok(e) => { e.slate(true); e.whole(true); if let Some(f) = s.front { let _ = e.meter.gate.set(f); } if let (Some(n), false) = (&s.sound, s.told) { e.volume(1.0); e.sound(n); } self.sounding = (0, steady); self.engine = Some(e); self.engine_tries = 0; self.seen = (0, steady); }
                Err(_) => { self.engine_tries += 1; return if self.engine_tries > 20 { Err("no graphics output") } else { Ok(()) }; }
            }
        }
        let (stats, air, loaded) = { let e = self.engine.as_ref().unwrap(); (e.stats(false), e.on_air(), e.loaded()) };
        if stats.refreshes != self.seen.0 { self.seen = (stats.refreshes, steady); } else if steady - self.seen.1 > 1.0 { return Err("the output thread is stuck"); }

        // Sound that stopped being fed for a while with a device there: only a fresh process is sure to free it.
        let beat = self.engine.as_ref().unwrap().meter.beat.load(std::sync::atomic::Ordering::Relaxed); if beat != self.sounding.0 { self.sounding = (beat, steady); }

        // 2. What is on and what should be.
        let slot = self.rd.at(self.rd.frame_at((t * 1e6) as i64));
        let want = self.play(&slot, t);
        let next = if slot.to < FOREVER { let at = self.rd.time_of(slot.to) as f64 / 1e6; (at - t < AHEAD).then(|| self.play(&self.rd.at(slot.to), t)).flatten() } else { None };
        if air != self.airing { self.changed(air.clone(), t, want.as_ref(), next.as_ref()); }
        let mut have = loaded.clone(); have.extend(air.clone());

        // 3. The clip on air: is it really playing, and at the right place?
        if let (Some(a), Some(w)) = (&air, &want) {
            let key = a.rsplit_once('#').map_or(a.as_str(), |x| x.0).to_string();
            if key == w.key && *a == self.id(&key) {
                let st = self.engine.as_ref().unwrap().with(a, |d, now| (d.clip.info().error, if d.starved_at > 0.0 { now - d.starved_at } else { 0.0 }, d.clip.finished(), d.clock.at(now)));
                if let Some((err, stuck, done, pos)) = st {
                    let want_pos = w.base + t - w.from;
                    if let Some(e) = err { self.fail(&key, t, &e); }
                    else if stuck > STUCK { self.jams += 1; self.fail(&key, t, "no new picture"); }
                    else if done && !w.free && w.to - t > 2.0 /* less than that: its last picture stays, rather than a flash of filler */ { self.fail(&key, t, "the file is shorter than its slot"); self.tries.get_mut(&key).unwrap().fails = 2; self.tries.get_mut(&key).unwrap().again = f64::MAX; }
                    else if !w.free && steady - self.taken_at > 1.0 && (pos - want_pos).abs() > 0.25 && w.to - t > 3.0 && (steady - self.taken_at > 60.0 || self.tries.get(&key).is_none_or(|x| x.n < 6)) { let x = self.tries.entry(key.clone()).or_default(); x.n += 1; self.note(json!({"ev": "reseat", "key": key, "off_ms": ((pos - want_pos) * 1e3).round()})); }
                    else if steady - self.taken_at > 5.0 { if let Some(x) = self.tries.get_mut(&key) { x.fails = 0; } }
                }
            }
        }

        // 4. Get there. Recomputed after any fault above, so filler goes up in the same pass.
        let want = self.play(&slot, t);
        let coming = next.as_ref().map(|n| self.id(&n.key));
        let right = match &want { Some(w) => air.as_ref() == Some(&self.id(&w.key)) || air.is_some() && air == coming, None => true };
        self.good = right && steady - self.seen.1 < 0.15 && air.as_ref().is_none_or(|a| self.engine.as_ref().unwrap().with(a, |d, n| d.starved_at == 0.0 || n - d.starved_at < 0.1).unwrap_or(false));
        match &want {
            Some(w) => {
                let id = self.id(&w.key);
                // The next item's take can land a moment before our own arithmetic says so.
                let early = air.is_some() && air == coming && w.to - t < 0.1;
                if air.as_ref() != Some(&id) && !early {
                    let lead = self.tries.get(&w.key).map_or(1.5, |x| (1.5 + 0.5 * x.n.min(3) as f64).max(x.took * 1.4 + 0.5));
                    self.open(w, t, lead, &have);
                    if !self.bring(w, &id, t, steady) && !w.free {
                        // Nothing good on air meanwhile: put the filler up at once rather than wait.
                        let dead_air = air.as_ref().is_none_or(|a| { let k = a.rsplit_once('#').map_or(a.as_str(), |x| x.0); k != FILL && self.engine.as_ref().unwrap().with(a, |d, n| d.clip.finished() || d.clip.info().error.is_some() || d.starved_at > 0.0 && n - d.starved_at > STUCK).unwrap_or(true) });
                        if dead_air { if let Some(f) = self.fill(t) { let fid = self.id(FILL); if air.as_ref() != Some(&fid) { self.bring(&f, &fid, t, steady); } } }
                    }
                } else if let Some(n) = &next { let nid = self.id(&n.key); if air.as_ref() != Some(&nid) && !n.free { self.open(n, t, (w.to - t).max(0.0) /* one joined on the way has to be right at its turn, not now */, &have); self.bring(n, &nid, t, steady); } else if n.free && w.to - t < 0.03 { self.engine.as_ref().unwrap().take_at(Some(&nid), steady + (w.to - t), 0.0); } }
            }
            None => if air.is_some() && !(air == coming) { self.engine.as_ref().unwrap().take_at(None, steady, 0.0); }
        }
        // 5. Filler always stands ready; whatever is no longer needed goes.
        if let Some(f) = self.fill(t) { self.open(&f, t, 0.0, &have); }
        let keep: Vec<String> = [want.map(|w| self.id(&w.key)), next.map(|n| self.id(&n.key)), Some(self.id(FILL))].into_iter().flatten().collect();
        for id in loaded.iter().filter(|i| !keep.contains(i)) { self.engine.as_ref().unwrap().unload(id); self.opened.remove(id); }
        if self.tries.len() > 500 { self.tries.retain(|_, x| t < x.again && x.again < f64::MAX); }
        // A filler that is waiting can fail too: find out now, not when it is needed.
        let fid = self.id(FILL); if air.as_ref() != Some(&fid) { if let Some(Some(e)) = self.engine.as_ref().unwrap().with(&fid, |d, _| d.clip.info().error) { self.fail(FILL, t, &e); } }
        Ok(())
    }
    /// Take it when it is due, or now if it is late. False while it cannot be shown yet.
    fn bring(&mut self, p: &Play, id: &str, t: f64, steady: f64) -> bool {
        let Some((ready, err)) = self.engine.as_ref().unwrap().with(id, |d, _| (d.clip.current.is_some(), d.clip.info().error)) else { return false };
        let (opened, start) = self.opened.get(id).copied().unwrap_or((t, 0.0));
        if let Some(e) = err { self.fail(&p.key, t, &e); return false; }
        let due = if p.free { t } else { p.from + start - p.base };
        if !ready { if t - opened > 4.0 && t > due { self.jams += 1; self.fail(&p.key, t, "took too long to open"); } return false; }
        // Jumping deep into a long file can take seconds. One that missed its moment would come in at the wrong
        // place and have to jump again on air: open it again instead, with the time it is now known to need.
        // A clip joined on the way keeps whatever it is late by until it ends, a whole film perhaps, so be strict
        // there; at its own beginning a small delay is better than filler in between.
        if t - due > if start - p.base > 0.5 { 0.05 } else { 0.2 } && self.airing.as_deref() != Some(id) && self.tries.get(&p.key).map_or(0, |x| x.late) < 3 {
            let x = self.tries.entry(p.key.clone()).or_default(); x.n += 1; x.late += 1; x.took = x.took.max(t - opened); let took = x.took;
            self.note(json!({"ev": "late", "key": p.key, "opening_ms": (took * 1e3).round(), "late_ms": ((t - due) * 1e3).round()})); return false;
        }
        self.engine.as_ref().unwrap().take_at(Some(id), steady + due - t, 0.0);
        due <= t + 0.05
    }
    fn changed(&mut self, air: Option<String>, t: f64, want: Option<&Play>, next: Option<&Play>) {
        let s = self.engine.as_ref().unwrap().stats(true); self.seen = (0, self.last);
        if let Some(a) = self.airing.take() { self.note(json!({"ev": "off", "key": a, "shown": s.shown, "skipped": s.skipped, "waited": s.starved, "refreshes": s.refreshes, "missed": s.missed})); }
        let p = air.as_ref().and_then(|a| [want, next].into_iter().flatten().find(|p| a.rsplit_once('#').is_some_and(|x| x.0 == p.key)));
        let at = air.as_ref().and_then(|a| self.opened.get(a)).map_or(0.0, |x| x.1);
        self.note(json!({"ev": "on", "key": air, "title": p.map(|p| p.title.clone()), "path": p.map(|p| p.path.clone()), "joined_at": at, "late_ms": p.filter(|p| !p.free).map(|p| ((t - (p.from + at - p.base)) * 1e3).round())}));
        self.airing = air; self.taken_at = self.last;
    }
}
