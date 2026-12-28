//! One of the two players. It makes the station's sound a tenth of a second ahead of the clock: from the list, what the
//! desk did and the live inputs. Then it plays it on the sound cards, if it is the one in front, and encodes it for
//! whoever sends it on. Both do the same work all the time, so the other one can take over between two samples.
use super::{chain::Chain, folder::*, input::Input, plan::*};
use crate::{encode, engine::now, folder::{log, utc}, loud, packets::*, proc::*, rundown::Wall, shared::*, sound::{self, Timing, Track, Want}, Lk};
use serde_json::json;
use std::{collections::{HashMap, VecDeque}, path::Path, sync::{atomic::{AtomicBool, AtomicU64, Ordering::SeqCst}, Arc, Mutex}, time::Duration};
use windows::Win32::System::Threading::*;

/// More numbers a player keeps for the others: what will not play, whether it is quiet, and whether the emergency sounds are on.
pub const TROUBLE: usize = 12; pub const QUIET: usize = 13; pub const RESCUE: usize = 14;
pub const BLOCK: usize = 512; /// How far ahead of the clock it works, and how much later the sound cards play it.
pub const AHEAD: f64 = 0.10; const CARD: f64 = 0.04; const EVEN: f64 = -20.0;
static ME: AtomicU64 = AtomicU64::new(9); static SH: std::sync::OnceLock<&'static Shared> = std::sync::OnceLock::new();
/// May this one be heard on the sound card? The one in front, unless it has stopped: then the other, at once, without waiting for anybody to say so.
fn heard() -> bool { let Some(s) = SH.get() else { return false }; let me = ME.load(SeqCst) as usize & 1; let fresh = |k: usize| ticks().saturating_sub(s.slot(k, BEAT).load(SeqCst)) < 50 && s.slot(k, READY).load(SeqCst) == 1; let f = s.get(FRONT) as usize & 1; if f == me { fresh(me) || !fresh(1 - me) } else { fresh(me) && !fresh(f) } }
fn front() -> bool { SH.get().is_some_and(|s| s.get(FRONT) == ME.load(SeqCst)) }

struct File { t: Arc<Track>, seen: i64 }
/// Files being read, by who asked for them. Opened early, closed when nobody has asked for a while.
#[derive(Default)] struct Files { m: HashMap<String, File> }
impl Files {
    fn get(&mut self, key: &str, path: &str, pos: f64, again: Option<f64>, t: i64) -> Arc<Track> { self.m.entry(key.into()).and_modify(|f| f.seen = t).or_insert_with(|| { let tm = Arc::new(Timing::default()); *tm.first.lk() = Some(0.0); *tm.pass.lk() = again; File { t: Track::open(path.into(), pos.max(0.0), Arc::new(AtomicBool::new(again.is_some())), tm), seen: t } }).t.clone() }
    fn tidy(&mut self, t: i64) { self.m.retain(|_, f| { let keep = t - f.seen < 2 * SEC; if !keep { f.t.close(); } keep }); }
}
struct Live { i: Input, g: f32, seen: i64, good: i64 }
pub struct Player { pub plan: Plan, acts: Acts, st: Station, levels: HashMap<String, f64>, rescue: Vec<(String, f64)>, files: Files, mix: sound::Mixer, live: HashMap<String, Live>, mic: Option<Input>, mic_on: bool, mic_g: f32, duck: f32, under: f32,
    chain: Chain, trim: f64, meter: loud::Meter, ring: VecDeque<[f32; 2]>, late_fill: sound::Mixer, quiet: i64, sound: i64, pub saved: bool, rg: f32, pub trouble: Option<(String, String)>, pub filled: bool }
fn peak(b: &[[f32; 2]]) -> f32 { b.iter().flatten().fold(0.0, |a, v| a.max(v.abs())) }
impl Player {
    pub fn new(st: Station) -> Self { unsafe { let _ = windows::Win32::Media::MediaFoundation::MFStartup(windows::Win32::Media::MediaFoundation::MF_VERSION, 1); } Self { plan: Plan::default(), acts: Acts::default(), chain: Chain::new(st.shape, st.loud - EVEN), st, levels: HashMap::new(), rescue: vec![], files: Files::default(), mix: Default::default(), live: HashMap::new(), mic: None, mic_on: false, mic_g: 0.0, duck: 1.0, under: 1.0, trim: 0.0, meter: Default::default(), ring: VecDeque::new(), late_fill: Default::default(), quiet: 0, sound: 0, saved: false, rg: 0.0, trouble: None, filled: true } }
    pub fn list(&mut self, l: &List, a: Acts) { self.plan = Plan::new(l, &a, &|_| false); self.acts = a; }
    pub fn station(&mut self, s: Station) { if (s.shape, s.loud) != (self.st.shape, self.st.loud) { self.chain = Chain::new(s.shape, s.loud - EVEN + self.trim); } if s.mic != self.st.mic { self.mic = None; } self.st = s; }
    /// How loud every file is, and what to play when there is nothing else.
    pub fn library(&mut self, levels: HashMap<String, f64>, rescue: Vec<(String, f64)>) { self.levels = levels; self.rescue = rescue; }
    fn even(&self, path: &str) -> f32 { self.levels.get(path).map_or(1.0, |l| loud::gain(*l, EVEN)) }
    /// The next stretch of the station's sound, from this sample on.
    pub fn go(&mut self, t: i64, out: &mut [[f32; 2]; BLOCK]) {
        let end = t + BLOCK as i64; let db = |x: f64| 10f64.powf(x / 20.0) as f32; let mut want: Vec<Want> = vec![]; self.trouble = None;
        // The microphone is opened early and stays open: what matters is when it is heard.
        if self.st.mic.is_some() && self.mic.is_none() { self.mic = self.st.mic.clone().map(|m| Input::open(&format!("in:{m}"), "")); } self.mic_on = mic(&self.acts, t); let goal = if self.mic_on { db(-self.st.duck) } else { 1.0 }; let was = self.duck; self.duck += (goal - self.duck) * if goal < self.duck { 0.09 } else { 0.03 }; let _ = was;
        let slots: Vec<(Slot, f32)> = self.plan.heard(end - 1).map(|(s, g)| (s.clone(), g)).collect(); let mut lives: Vec<(String, f32, String, f64, f64)> = vec![];
        // Somebody recorded talking over the beginning of a song: it dips as it would live.
        let talk = slots.len() > 1 && slots.iter().any(|(s, _)| s.item.kind == "talk" && t < s.from + (s.item.secs * 48_000.0) as i64); let goal = if talk { db(-self.st.duck) } else { 1.0 }; self.under += (goal - self.under) * if goal < self.under { 0.09 } else { 0.03 };
        for (s, g) in &slots { let i = &s.item; let pos = i.start + (t - s.from) as f64 / 48_000.0; if let Some(l) = &i.live { lives.push((l.clone(), *g, i.path.clone(), pos, i.secs)); if i.path.is_empty() { continue; } }
            let k = format!("{}{}", i.id, i.path); let again = i.live.is_some().then_some(self.rescue.iter().find(|r| r.0 == i.path).map_or(180.0, |r| r.1)); let tr = self.files.get(&k, &i.path, pos, again, t); if let (Some(e), true) = (tr.error(), i.live.is_none()) { self.trouble = Some((i.id.clone(), e)); }
            let under = if i.live.is_some() { 1.0 - self.live.get(i.live.as_ref().unwrap()).map_or(0.0, |l| l.g) } else { 1.0 }; want.push(Want { track: tr, pos, rate: 1.0, gain: g * self.even(&i.path) * self.duck * under * if i.kind == "talk" { 1.0 } else { self.under } }); }
        // What comes next is opened well before it is needed, and has to answer by then.
        let k = self.plan.slots.partition_point(|s| s.from <= t); for s in self.plan.slots[k..].iter().take(3).filter(|s| s.from - t < 12 * SEC) { let i = s.item.clone(); if let Some(l) = &i.live { let f = self.st.ffmpeg(); self.live.entry(l.clone()).or_insert_with(|| Live { i: Input::open(l, &f), g: 0.0, seen: t, good: 0 }).seen = t; if i.path.is_empty() { continue; } } let tr = self.files.get(&format!("{}{}", i.id, i.path), &i.path, i.start, i.live.is_some().then_some(self.rescue.iter().find(|r| r.0 == i.path).map_or(180.0, |r| r.1)), t); if i.live.is_none() && self.trouble.is_none() { if let Some(e) = tr.error() { self.trouble = Some((i.id.clone(), e)); } } }
        for o in carts(&self.acts, t, SEC) { if o.from - t > 2 * SEC { continue; } let pos = (t - o.from) as f64 / 48_000.0; let tr = self.files.get(&o.key, &o.path, pos, o.again.then_some(o.secs), t); if end > o.from { let g = if t >= o.to { 0.0 } else if o.to < FOREVER && o.again { ((o.to - t) as f32 / (SEC / 2) as f32).min(1.0) } else { 1.0 }; if t < o.to { want.push(Want { track: tr, pos, rate: 1.0, gain: g * db(o.gain) * self.even(&o.path) * if o.again { self.duck } else { 1.0 } }); } } }
        self.mix.mix(want, 1.0, out);
        for (l, g, _, _, _) in &lives { let f = self.st.ffmpeg(); let e = self.live.entry(l.clone()).or_insert_with(|| Live { i: Input::open(l, &f), g: 0.0, seen: t, good: 0 }); e.seen = t; let mut b = [[0.0f32; 2]; BLOCK]; let ok = e.i.add(&mut b, [1.0, 1.0]); if ok { e.good += 1; } else { e.good = 0; } let a = e.g; e.g += ((if e.good > 20 { 1.0 } else { 0.0 }) - e.g).clamp(-0.03, 0.03); for (n, (o, x)) in out.iter_mut().zip(b).enumerate() { let k = (a + (e.g - a) * n as f32 / BLOCK as f32) * g * self.duck; for c in 0..2 { o[c] += x[c] * k; } } }
        if let Some(m) = &mut self.mic { let a = self.mic_g; self.mic_g += ((if self.mic_on { 1.0 } else { 0.0 }) - self.mic_g).clamp(-0.12, 0.25); m.add(out, [a, self.mic_g]); }
        self.live.retain(|_, l| t - l.seen < 3 * SEC);
        // Nothing to hear for too long, whatever the reason: the emergency sounds, until there is something again.
        if peak(out) > 0.003 { self.sound += BLOCK as i64; if self.sound > SEC { self.quiet = t; } } else { self.sound = 0; } if self.quiet == 0 || self.quiet > t { self.quiet = t; } let nothing = self.plan.at(t).is_none() && self.plan.waits.is_none_or(|w| w > t);
        self.saved = !self.mic_on && (t - self.quiet > (self.st.silence.max(2.0) * SEC as f64) as i64 || nothing && t - self.quiet > SEC); let a = self.rg; self.rg += ((if self.saved { 1.0 } else { 0.0 }) - self.rg).clamp(-0.02, 0.02);
        if (self.rg > 0.0 || a > 0.0) && !self.rescue.is_empty() { let mut b = [[0.0f32; 2]; BLOCK]; let mut w = vec![]; let all: f64 = self.rescue.iter().map(|r| r.1).sum(); let mut p = (t as f64 / 48_000.0).rem_euclid(all); let round = (t as f64 / 48_000.0).div_euclid(all) as i64; let mut k = 0; while k + 1 < self.rescue.len() && p >= self.rescue[k].1 { p -= self.rescue[k].1; k += 1; }
            let (path, len) = self.rescue[k].clone(); let tr = self.files.get(&format!("rescue{round}-{k}"), &path, p, None, t); w.push(Want { track: tr, pos: p, rate: 1.0, gain: self.even(&path) }); if len - p < 6.0 { let n = (k + 1) % self.rescue.len(); let r = if n == 0 { round + 1 } else { round }; let path = self.rescue[n].0.clone(); self.files.get(&format!("rescue{r}-{n}"), &path, 0.0, None, t); }
            self.late_fill.mix(w, 1.0, &mut b); for (n, (o, x)) in out.iter_mut().zip(b).enumerate() { let g = a + (self.rg - a) * n as f32 / BLOCK as f32; for c in 0..2 { o[c] += x[c] * g; } } }
        self.files.tidy(t);
        // Holding everything back, so that a word can be stopped.
        self.ring.extend(out.iter()); while self.ring.len() > 65 * SEC as usize { self.ring.pop_front(); } for x in self.acts.acts.iter().rev().take(20) { if let Do::Late { path, .. } = &x.act { if x.at * MS > t && x.at * MS - t < 2 * SEC { self.files.get(&format!("late@{}", x.id), path, 0.0, None, t); } } } let (back, fill) = late(&self.acts, t); self.filled = back == 0 || fill.is_some() || self.ring.len() >= back as usize + BLOCK;
        if back > 0 { if let Some(o) = fill { let pos = (t - o.from) as f64 / 48_000.0; let tr = self.files.get(&o.key, &o.path, pos, None, t); let g = db(o.gain) * self.even(&o.path); out.fill([0.0; 2]); self.hold(tr, pos, g, out); } else { let n = self.ring.len(); for (k, o) in out.iter_mut().enumerate() { *o = (n + k).checked_sub(BLOCK + back as usize).and_then(|i| self.ring.get(i)).copied().unwrap_or([0.0; 2]); } } }
        self.chain.run(out); self.meter.put(out);
        if t.rem_euclid(SEC) < BLOCK as i64 { let l = self.meter.lately(); if l > -40.0 { let was = self.trim; self.trim = (self.trim + (self.st.loud - l) * 0.012).clamp(-8.0, 8.0); self.chain.louder(self.trim - was); } }
    }
    fn hold(&mut self, track: Arc<Track>, pos: f64, gain: f32, out: &mut [[f32; 2]]) { self.late_fill.mix(vec![Want { track, pos, rate: 1.0, gain }], 1.0, out); }
    /// Everything it needs right now is open and has something to give.
    fn settled(&self) -> bool { self.files.m.values().all(|f| f.t.ready()) }
    pub fn lately(&self) -> f64 { self.meter.lately() }
    pub fn whole(&self) -> Option<f64> { self.meter.whole() }
}
pub fn run(dir: &Path, sh: &'static Shared, k: usize) -> ! {
    let _ = SH.set(sh); ME.store(k as u64, SeqCst); let who = format!("player{k}"); unsafe { let _ = SetPriorityClass(GetCurrentProcess(), HIGH_PRIORITY_CLASS); let _ = windows::Win32::System::Com::CoInitializeEx(None, windows::Win32::System::Com::COINIT_MULTITHREADED); let _ = windows::Win32::Media::timeBeginPeriod(1); let mut ix = 0; let _ = AvSetMmThreadCharacteristicsW(windows::core::w!("Pro Audio"), &mut ix); let _ = windows::Win32::System::Power::SetThreadExecutionState(windows::Win32::System::Power::ES_CONTINUOUS | windows::Win32::System::Power::ES_SYSTEM_REQUIRED); }
    let mut st = Station::load(dir); let mut p = Player::new(st.clone()); let stamp = |n: &str| std::fs::metadata(dir.join(n)).and_then(|m| m.modified()).ok(); let mut seen = [None; 4]; let mut turn = u64::MAX; let mut look = 0;
    let ring = Packets::open(&dir.to_string_lossy().to_lowercase(), k).ok(); let mut enc = unsafe { encode::Sound::new(st.kbps) }.ok(); let mut half: Vec<[f32; 2]> = vec![]; let mut aus = vec![]; if let Some(r) = &ring { r.word(CONFIG).store(st.kbps as u64, SeqCst); r.word(RUN).fetch_add(1, SeqCst); }
    // The sound cards each have their own clock: they are fed from a track that runs on ours.
    let base = ((utc() * 48_000.0) as i64).div_euclid(1024) * 1024; let mut cards: Vec<(String, Arc<Track>, Arc<AtomicBool>, Arc<sound::Meter>)> = vec![]; let wall = Arc::new(Mutex::new(Wall::new(now(), utc())));
    let mut t = base; let born = ticks(); let mut on: Option<String> = None; let mut gone = (0i64, false); let mut last_l: Option<List> = None; let mut apart = 0u64; let mut told = String::new(); let mut slow = 0u64; let mut rescued = false;
    loop {
        if sh.get(STOP) == 1 { std::process::exit(0); } sh.slot(k, BEAT).store(ticks(), SeqCst);
        if st.lab { match sh.slot(k, FAULT).swap(0, SeqCst) { 1 => std::process::abort(), 2 => std::thread::sleep(Duration::from_secs(60)), _ => {} } }
        if ticks() >= look || sh.get(EDITS) != turn { look = ticks() + 500; let n = sh.get(EDITS);
            for (i, f) in ["list.json", "acts.json", "station.json", "sounds.json"].iter().enumerate() { let s = stamp(f); if s == seen[i] && s.is_some() { continue; }
                match i { 0 => match list(dir) { Ok(l) => { last_l = Some(l); seen[0] = s; } Err(e) => if told != e { log(dir, &who, json!({"ev": "fault", "why": format!("the list could not be read, keeping the earlier one: {e}")})); told = e; } }, 1 => seen[1] = s,
                    2 => { seen[2] = s; let x = Station::load(dir); if x.kbps != st.kbps { std::process::exit(0); } if x.outs != st.outs { for c in cards.drain(..) { c.2.store(true, SeqCst); } } st = x; p.station(st.clone()); }
                    _ => { seen[3] = s; let (l, r) = super::library::levels(dir); p.library(l, r); } }
                if i < 2 { if let Some(l) = &last_l { let a = acts(dir); if a.of != l.rev { if apart == 0 { apart = ticks(); } if ticks() - apart < 2000 { seen[0] = None; look = ticks() + 5; continue; } } apart = 0; if std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| p.list(l, a))).is_err() { log(dir, &who, json!({"ev": "fault", "why": "the list could not be worked out"})); std::process::exit(7); } } } }
            turn = n;
            if cards.is_empty() && !st.outs.is_empty() { for o in &st.outs { let (tr, stop, m) = (Track::fed(), Arc::new(AtomicBool::new(false)), Arc::new(sound::Meter::default())); let _ = m.gate.set(heard); m.volume.store(1f32.to_bits(), SeqCst); let (a, s, m2, w, id) = (tr.clone(), stop.clone(), m.clone(), wall.clone(), o.id.replace("{player}", &format!("{k}-{}", std::process::id()))); let _ = std::thread::Builder::new().name("radio-card".into()).spawn(move || sound::run(id, s, m2, move |heard| { let x = w.lk().at(now(), utc()).0 + heard - now() - CARD; vec![Want { track: a.clone(), pos: x - base as f64 / 48_000.0, rate: 1.0, gain: 1.0 }] })); cards.push((o.id.clone(), tr, stop, m)); } }
        }
        let (w, jumped) = wall.lk().at(now(), utc()); let clock = (w * 48_000.0) as i64; let ahead = (AHEAD * 48_000.0) as i64;
        if jumped || clock - t > SEC || t - clock > 2 * SEC { if t != base { log(dir, &who, json!({"ev": "clock", "why": "went on from the right time after a pause"})); } t = clock.div_euclid(1024) * 1024; half.clear(); }
        if t >= clock + ahead { std::thread::sleep(Duration::from_millis(2)); } else {
            let mut b = [[0.0f32; 2]; BLOCK]; let s0 = now(); if std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| p.go(t, &mut b))).is_err() { log(dir, &who, json!({"ev": "fault", "why": "player panicked"})); std::process::exit(7); } if now() - s0 > 0.02 { slow += 1; sh.slot(k, HEALS).store(slow, SeqCst); }
            for c in &cards { c.1.feed(t - base, &b); } half.extend(b); if half.len() == 1024 { let n = t.div_euclid(1024); if let (Some(e), Some(r)) = (&mut enc, &ring) { aus.clear(); if unsafe { e.put(&half, n, &mut aus) }.is_err() { log(dir, &who, json!({"ev": "fault", "why": "the encoder stopped"})); std::process::exit(8); } for a in &aus { r.write(SOUND, KEY | if p.saved { 0 } else { FINE }, a.n, &a.data, (a.n % 47 == 0).then_some(a.n / 47)); } } half.clear(); }
            let i = p.plan.at(t).map(|i| p.plan.slots[i].clone()); let id = i.as_ref().map(|s| s.item.id.clone()); sh.slot(k, ITEM).store(id.as_deref().map_or(0, hash), SeqCst); sh.slot(k, TROUBLE).store(p.trouble.as_ref().map_or(0, |x| hash(&x.0)), SeqCst); sh.slot(k, RESCUE).store(p.saved as u64, SeqCst); sh.slot(k, QUIET).store(((t - p.quiet) / MS).max(0) as u64, SeqCst); sh.slot(k, PULSE).fetch_add(1, SeqCst);
            let pk = f32::from_bits(sh.slot(k, PEAK).load(SeqCst) as u32); sh.slot(k, PEAK).store((peak(&b).max(pk * 0.93)).to_bits() as u64, SeqCst); if t.rem_euclid(SEC / 2) < BLOCK as i64 { sh.slot(k, LOUD).store((p.lately() as f32).to_bits() as u64, SeqCst); sh.slot(k, LOUD_HOUR).store((p.whole().unwrap_or(-200.0) as f32).to_bits() as u64, SeqCst); }
            // What went out, written by the one in front only, at the moment it is heard.
            if front() { let (back, _) = late(&p.acts, t); if id != on { let at = t / MS + back / MS; if let Some(x) = on.take().filter(|_| gone.1) { log(dir, "radio", json!({"ev": "off", "id": x, "at": at, "ms": (t - gone.0) / MS})); } if let Some(s) = &i { let whole = t - s.from < SEC; log(dir, "radio", json!({"ev": "on", "id": s.item.id, "at": at, "kind": s.item.kind, "title": s.item.title, "artist": s.item.by, "of": s.item.of, "secs": s.item.secs, "start": whole})); gone = (s.from, true); } on = id; } if p.saved != rescued { rescued = p.saved; log(dir, "radio", json!({"ev": if rescued { "fault" } else { "fine" }, "why": if rescued { "nothing could be heard, the emergency sounds came on" } else { "the station has its sound back" }})); } } else { on = id; gone.1 = false; rescued = p.saved; }
            t += BLOCK as i64;
        }
        // Ready once everything it needs is open; a held-back station only once it knows what is being held back.
        if sh.slot(k, READY).load(SeqCst) == 0 && ticks() - born > 300 && (p.settled() || ticks() - born > 1500) && (p.filled || ticks() - born > 60_000) { sh.slot(k, READY).store(1, SeqCst); }
        let card = cards.iter().all(|c| c.3.beat.load(SeqCst) > 0) || ticks() - born < 5000; let ok = |s: usize| sh.slot(s, READY).load(SeqCst) == 1 && ticks().saturating_sub(sh.slot(s, BEAT).load(SeqCst)) < 120; let good = card && p.filled; sh.slot(k, GOOD).store(good as u64, SeqCst);
        if !front() && ok(k) && !ok(1 - k) && ticks().saturating_sub(sh.slot(1 - k, BEAT).load(SeqCst)) > 120 { sh.set(FRONT, k as u64); log(dir, &who, json!({"ev": "handover", "why": "the player in front stopped, this one went on"})); }
        if ticks() - born > 3000 && !alive(sh.get(WATCHDOG)) && sh.get(STOP) == 0 && (front() || !alive(sh.slot(1 - k, PID).load(SeqCst))) { log(dir, &who, json!({"ev": "fault", "why": "watchdog gone, starting another"})); let _ = spawn(dir, &["radio"]); std::thread::sleep(Duration::from_millis(50)); }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    const T: i64 = 1_800_000_000_000;
    /// A second of tone per hundred milliseconds of thought is not needed: files are read as they come, so give them time.
    fn play(p: &mut Player, from: i64, ms: i64) -> Vec<[f32; 2]> { let mut v = vec![]; let mut t = (T + from) * MS; while t < (T + from + ms) * MS { let mut b = [[0.0; 2]; BLOCK]; p.go(t, &mut b); v.extend(b); t += BLOCK as i64; for _ in 0..2000 { if p.files.m.values().all(|f| f.t.ready()) { break; } std::thread::sleep(Duration::from_millis(1)); } } v }
    fn wav(name: &str, hz: f64, secs: usize) -> String { let p = std::env::temp_dir().join(format!("plajah-{}-{name}.wav", std::process::id())); let mut d = vec![]; let n = secs * 48_000; d.extend(b"RIFF"); d.extend(((36 + n * 4) as u32).to_le_bytes()); d.extend(b"WAVEfmt \x10\0\0\0\x01\0\x02\0"); d.extend(48_000u32.to_le_bytes()); d.extend(192_000u32.to_le_bytes()); d.extend([4, 0, 16, 0]); d.extend(b"data"); d.extend(((n * 4) as u32).to_le_bytes()); for i in 0..n { let v = ((i as f64 * hz * std::f64::consts::TAU / 48_000.0).sin() * 3276.0) as i16; d.extend(v.to_le_bytes()); d.extend(v.to_le_bytes()); } std::fs::write(&p, d).unwrap(); p.to_string_lossy().into_owned() }
    /// How much of this tone there is.
    fn tone(b: &[[f32; 2]], hz: f64) -> f64 { let (mut a, mut c) = (0.0, 0.0); for (i, s) in b.iter().enumerate() { let w = i as f64 * hz * std::f64::consts::TAU / 48_000.0; a += s[0] as f64 * w.sin(); c += s[0] as f64 * w.cos(); } (a * a + c * c).sqrt() * 2.0 / b.len() as f64 }
    fn flat() -> Player { Player::new(Station { shape: 0, loud: EVEN, silence: 3.0, ..Default::default() }) }
    fn at(ms: i64) -> std::ops::Range<usize> { let a = (ms * MS) as usize; a..a + 9600 }
    #[test] fn songs_blend_sounds_lie_on_top_and_both_players_agree() {
        let (a, b, c) = (wav("a", 400.0, 9), wav("b", 700.0, 9), wav("c", 1100.0, 2)); let s = |id: &str, p: &str| Piece { id: id.into(), kind: "song".into(), path: p.into(), secs: 9.0, out: Some(4.0), fade: 2.0, ..Default::default() }; let l = List { rev: 0, items: vec![Piece { at: Some(T), hard: true, ..s("a", &a) }, s("b", &b)] };
        let acts = Acts { rev: 1, of: 0, acts: vec![Act { id: "x".into(), at: T + 1000, by: String::new(), act: Do::Cart { key: "c".into(), path: c.clone(), secs: 2.0, gain: 0.0, again: false } }] }; let (mut p, mut q) = (flat(), flat()); p.list(&l, acts.clone()); q.list(&l, acts); for x in [&mut p, &mut q] { play(x, -512, 512); }
        let (x, y) = (play(&mut p, 0, 7000), play(&mut q, 0, 7000)); assert!(x == y, "the players differ"); let v = |ms: i64, hz: f64| tone(&x[at(ms)], hz); assert!((v(500, 400.0) - 0.1).abs() < 0.01 && v(500, 1100.0) < 0.002, "{} {}", v(500, 400.0), v(500, 1100.0)); assert!(v(1500, 400.0) > 0.09 && v(1500, 1100.0) > 0.09); assert!(v(3300, 1100.0) < 0.002);
        assert!(v(4100, 700.0) > 0.09 && v(4100, 400.0) > 0.05); assert!(v(6300, 400.0) < 0.002 && v(6300, 700.0) > 0.09);
    }
    #[test] fn silence_brings_the_emergency_sounds_and_a_missing_file_is_named() {
        let (e, a) = (wav("e", 300.0, 20), wav("d", 900.0, 12)); let mut p = flat(); p.library(HashMap::new(), vec![(e, 20.0)]); let s = |id: &str, p: &str, secs: f64| Piece { id: id.into(), path: p.into(), secs, ..Default::default() }; p.list(&List { rev: 0, items: vec![Piece { at: Some(T), hard: true, ..s("gone", "C:/none/nothing.mp3", 8.0) }, s("a", &a, 12.0)] }, Acts::default());
        play(&mut p, -512, 512); let x = play(&mut p, 0, 12_000); assert_eq!(p.trouble, None); assert!(tone(&x[at(1000)], 300.0) < 0.001); assert!(tone(&x[at(6000)], 300.0) > 0.08); assert!(tone(&x[at(11_500)], 300.0) < 0.01 && tone(&x[at(11_500)], 900.0) > 0.09); let mut p = flat(); p.list(&List { rev: 0, items: vec![Piece { at: Some(T), hard: true, ..s("gone", "C:/none/nothing.mp3", 8.0) }] }, Acts::default()); play(&mut p, 0, 500); assert_eq!(p.trouble.unwrap().0, "gone");
    }
    #[test] fn a_word_that_was_held_back_is_never_heard() {
        let (a, f, c) = (wav("f", 400.0, 30), wav("g", 700.0, 4), wav("h", 1500.0, 1)); let act = |id: &str, ms: i64, act| Act { id: id.into(), at: T + ms, by: String::new(), act }; let mut p = flat(); p.list(&List { rev: 0, items: vec![Piece { id: "a".into(), at: Some(T), hard: true, path: a, secs: 30.0, ..Default::default() }] }, Acts { rev: 1, of: 0, acts: vec![act("l", 2000, Do::Late { path: f, secs: 3.0, gain: 0.0 }), act("w", 7000, Do::Cart { key: "word".into(), path: c, secs: 1.0, gain: 0.0, again: false }), act("d", 8500, Do::Live)] });
        play(&mut p, -512, 512); let x = play(&mut p, 0, 11_000); assert!(tone(&x[at(3000)], 700.0) > 0.08 && tone(&x[at(3000)], 400.0) < 0.01); assert!(tone(&x[at(6000)], 400.0) > 0.08); for ms in (0..10_700).step_by(200) { assert!(tone(&x[at(ms)], 1500.0) < 0.01, "heard at {ms}"); } assert!(tone(&x[at(9500)], 400.0) > 0.08);
    }
}
