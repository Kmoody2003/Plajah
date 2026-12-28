//! Looks at what was taken in: is it there, is it black, frozen or silent, is it our programme; and for every advert,
//! did it come through whole. The proof is what the carrier's viewers got, not what we sent.
use super::{print::*, take, *};
use crate::shared::*;
use serde_json::{json, Value};
use std::{collections::{BTreeMap, HashMap, HashSet}, os::windows::process::CommandExt, process::{Command, Stdio}, time::Duration};

/// One look at a second or more of a place.
fn hops(dir: &Path, place: &str, rs: &[Run], from: i64, to: i64) -> Vec<(u32, u8)> { let Some(r) = rs.iter().rev().find(|r| r.start <= from) else { return vec![] }; let a = ((from - r.start) as f64 / HOP_MS).round() as i64; sounds(&file(dir, place, r.id, "snd"), a, ((to - from).max(0) as f64 / HOP_MS).round() as usize) }
fn pics(dir: &Path, place: &str, rs: &[Run], from: i64, to: i64) -> Vec<Vec<u8>> { let Some(r) = rs.iter().rev().find(|r| r.start <= from) else { return vec![] }; let a = ((from - r.start) as f64 / PIC_MS).round() as i64; pictures(&file(dir, place, r.id, "pic"), a, ((to - from).max(0) as f64 / PIC_MS).round() as usize) }
/// The end of what a place has, on its own clock.
fn upto(r: &Run) -> i64 { r.start + (r.hops as f64 * HOP_MS) as i64 }

/// How long up to now it has been like that, in ms. Never more than was looked at.
fn quiet(v: &[(u32, u8)]) -> i64 { (v.iter().rev().take_while(|x| x.1 >= 58).count() as f64 * HOP_MS) as i64 }
fn dark(v: &[Vec<u8>]) -> i64 { (v.iter().rev().take_while(|x| black(x)).count() as f64 * PIC_MS) as i64 }
fn still(v: &[Vec<u8>]) -> i64 { (v.iter().rev().take_while(|x| x[1] <= 1).count() as f64 * PIC_MS) as i64 }

#[derive(Clone, Default)] pub struct Line { /// How far behind our own output, ms. None: not found yet.
    pub behind: Option<i64>, same: i64, other: i64, covered: i64, looked: i64, caps: bool, alarms: BTreeMap<&'static str, i64>, good: HashMap<&'static str, i64>, level: Option<u8> }
#[derive(Clone, PartialEq, Debug)] pub struct Ad { pub key: String, pub title: String, pub by: String, pub at: i64, pub path: String, pub sound: bool }
#[derive(Clone, Debug, PartialEq)] pub struct Seen { pub from: i64, pub secs: usize, pub heard: usize, pub shown: usize, pub lost: usize, pub marks: String }

pub fn alarm_text(k: &str) -> &'static str { match k { "gone" => "Nothing comes from it", "black" => "The picture is black", "frozen" => "The picture stands still", "silent" => "There is no sound", "other" => "It is showing something else", "picture" => "Something covers our picture", "sound" => "The sound is not ours", "captions" => "The captions are gone", _ => "Something is wrong" } }

pub fn run(dir: &Path, sh: &'static Shared) -> ! {
    let mut lines: HashMap<String, Line> = HashMap::new(); let mut ads = Book::load(dir); let (mut clean, mut look, mut full) = (0u64, 0u64, false); let born = now_ms();
    loop {
        if sh.get(STOP) == 1 { std::process::exit(0); } sh.set(JUDGE_BEAT, ticks()); let sk = Skim::load(dir); let now = now_ms(); lines.retain(|k, _| sk.places.iter().any(|p| &p.id == k && p.on));
        let own = sk.places.iter().find(|p| p.own && p.on).cloned(); let mut all: Vec<_> = sk.places.iter().filter(|p| p.on).cloned().collect(); all.sort_by_key(|p| !p.own); let mut out = vec![]; let ownr = own.as_ref().map(|o| runs(dir, &o.id));
        for p in &all { let rs = runs(dir, &p.id); let l = lines.entry(p.id.clone()).or_default(); let st: Value = read(&dir.join("live").join(format!("{}.json", p.id))).unwrap_or_default(); let o = own.as_ref().filter(|o| !p.own && o.id != p.id).zip(ownr.as_ref()); weigh(dir, &sk, p, &rs, &st, o, l, now, now - born); out.push(json!({"id": p.id, "ok": !l.alarms.contains_key("gone") && st["ok"] == true, "why": st["why"], "behind": l.behind, "level": l.level, "caps": l.caps, "since": rs.last().map(|r| r.start), "alarms": l.alarms.iter().map(|(k, at)| json!({"what": k, "at": at, "text": alarm_text(k)})).collect::<Vec<_>>()})); sh.set(JUDGE_BEAT, ticks()); }
        if ticks() > look { look = ticks() + 5000; ads.read(dir, &sk, now); ads.work(dir, &sk, &all, &lines, now, sh); }
        if ticks() > clean { clean = ticks() + 600_000; full = tidy(dir, &sk, now); }
        let _ = put(&dir.join("judge.json"), json!({"at": now, "places": out, "waiting": ads.wait.len(), "full": full}).to_string().as_bytes()); std::thread::sleep(Duration::from_millis(1500));
    }
}
#[allow(clippy::too_many_arguments)]
fn weigh(dir: &Path, sk: &Skim, p: &Place, rs: &[Run], st: &Value, own: Option<(&Place, &Vec<Run>)>, l: &mut Line, now: i64, up: i64) {
    let mut bad: Vec<&'static str> = vec![]; let fresh = st["ok"] == true && now - st["at"].as_i64().unwrap_or(0) < 8000; let r = rs.last();
    let end = r.map_or(0, upto); if !fresh { if up > 12_000 { bad.push("gone"); } } else if let Some(r) = r {
        let most = (sk.black.max(sk.frozen).max(sk.silent) * 1000.0) as i64 + 2000; let a = (end - most).max(r.start); let (s, v) = (hops(dir, &p.id, rs, a, end), if p.sound { vec![] } else { pics(dir, &p.id, rs, a, end) }); l.level = s.last().map(|x| x.1);
        // What we send ourselves, at the same point of the programme, is not the carrier's fault.
        let ours = l.behind.zip(own).map(|(b, (o, or))| { let (a, e) = (a - b, end - b); (hops(dir, &o.id, or, a, e), if p.sound || o.sound { vec![] } else { pics(dir, &o.id, or, a, e) }) }); let mine = |f: &dyn Fn(&(Vec<(u32, u8)>, Vec<Vec<u8>>)) -> i64, lim: i64| ours.as_ref().is_some_and(|o| f(o) > lim / 2); let ms = |x: f64| (x * 1000.0) as i64;
        if quiet(&s) >= ms(sk.silent) && !mine(&|o| quiet(&o.0), ms(sk.silent)) { bad.push("silent"); } if !p.sound { if dark(&v) >= ms(sk.black) { if !mine(&|o| dark(&o.1), ms(sk.black)) { bad.push("black"); } } else if still(&v) >= ms(sk.frozen) && !mine(&|o| still(&o.1), ms(sk.frozen)) { bad.push("frozen"); } }
        let caps = st["caps"].as_i64().is_some_and(|c| now - c < 60_000); if caps { l.caps = true; } let ownc = own.is_some_and(|(o, _)| read::<Value>(&dir.join("live").join(format!("{}.json", o.id))).ok().and_then(|v| v["caps"].as_i64()).is_some_and(|c| now - c < 15_000)); if !p.sound && !caps && ownc && l.behind.is_some() && now - r.start > 90_000 { bad.push("captions"); }
        if let Some((o, or)) = own { compare(dir, sk, p, rs, o, or, l, end); let lim = ms(sk.other); let plain = !bad.iter().any(|b| ["silent", "black", "frozen"].contains(b)); if plain { match (l.other >= lim, l.covered >= lim) { (true, true) => bad.push("other"), (true, false) => bad.push(if p.sound || o.sound { "other" } else { "sound" }), (false, true) => bad.push("picture"), _ => {} } } }
    }
    // It has to be well again for a moment before an alarm ends, and an end is news as well.
    for b in &bad { l.good.remove(b); if !l.alarms.contains_key(b) { l.alarms.insert(b, now); log(dir, "skim", json!({"ev": "alarm", "place": p.id, "name": p.name, "what": b, "text": alarm_text(b)})); } }
    let done: Vec<_> = l.alarms.keys().copied().filter(|k| !bad.contains(k)).filter(|k| now - *l.good.entry(k).or_insert(now) >= 4000).collect(); for k in done { let at = l.alarms.remove(k).unwrap_or(now); l.good.remove(k); log(dir, "skim", json!({"ev": "fine", "place": p.id, "name": p.name, "what": k, "secs": (now - at) / 1000, "text": alarm_text(k)})); }
}
const Q: i64 = 8192;
#[allow(clippy::too_many_arguments)]
fn compare(dir: &Path, sk: &Skim, p: &Place, rs: &[Run], o: &Place, or: &[Run], l: &mut Line, end: i64) {
    let from = end - Q; if from - l.looked < 0 || rs.last().is_none_or(|r| r.start > from) { return; } let step = (end - l.looked).min(Q); let q = hops(dir, &p.id, rs, from, end); if q.len() < 250 { return; } let first = l.looked == 0; l.looked = end; let add = if first { 0 } else { step };
    let most = (sk.behind * 60_000.0) as i64; let near = |b: i64, w: i64| { let v = hops(dir, &o.id, or, from - b - w, end - b + w); find(&q, &v, Some((w as f64 / HOP_MS) as i64)).map(|(i, d)| (b + w - (i as f64 * HOP_MS) as i64, d)) };
    let mut hit = l.behind.and_then(|b| near(b, 1500)).filter(|x| x.1 < SAME);
    // Lost it, or never had it: look through everything we sent lately.
    if hit.is_none() && telling(&q) { for r in or.iter().rev() { let (a, z) = ((from - most).max(r.start), (end + 2000).min(upto(r))); if z - a < Q { continue; } let v = sounds(&file(dir, &o.id, r.id, "snd"), ((a - r.start) as f64 / HOP_MS) as i64, ((z - a) as f64 / HOP_MS) as usize); let want = l.behind.map(|b| ((from - b - a) as f64 / HOP_MS) as i64); if let Some((i, d)) = find(&q, &v, want).filter(|x| x.1 < SAME - 0.03) { let b = from - a - (i as f64 * HOP_MS) as i64; if b > -4000 { hit = Some((b, d)); break; } } if a > r.start { break; } } }
    match hit { Some((b, _)) => { if l.behind.is_some_and(|x| (x - b).abs() > 2500) { log(dir, "skim", json!({"ev": "moved", "place": p.id, "name": p.name, "from": l.behind, "to": b})); } l.behind = Some(b); l.same = end; l.other = 0; }
        None => { let ours = l.behind.map(|b| hops(dir, &o.id, or, from - b, end - b)); if telling(&q) && ours.as_ref().is_none_or(|v| telling(v)) && (ours.is_some() || or.last().is_some_and(|r| end - r.start > most.min(180_000))) { l.other += add; } } }
    if p.sound || o.sound { return; } let Some(b) = l.behind else { l.covered = l.other; return };
    let (x, y) = (pics(dir, &p.id, rs, from, end), pics(dir, &o.id, or, from - b - 600, end - b + 600)); let v = same_pictures(&x, &y, 3); let (n, good) = (v.iter().filter(|s| s.is_some()).count(), v.iter().filter(|s| s.is_some_and(|s| s)).count()); if n >= 4 { if good * 2 >= n { l.covered = 0; } else { l.covered += add; } }
}
/// Once a second: is it the same picture? `y` starts `slack` pictures earlier.
fn same_pictures(x: &[Vec<u8>], y: &[Vec<u8>], slack: usize) -> Vec<Option<bool>> { x.iter().enumerate().step_by(5).map(|(i, a)| { let s: Vec<f64> = (i..=i + slack * 2).filter_map(|k| y.get(k).and_then(|b| alike(a, b))).collect(); (!s.is_empty()).then(|| s.iter().cloned().fold(-1.0, f64::max) > 0.55) }).collect() }

// ---- adverts
#[derive(Default)] pub struct Book { pub wait: Vec<Ad>, known: HashSet<String>, at: HashMap<String, u64>, tried: HashMap<String, i64>, late: HashMap<String, i64> }
impl Book {
    fn load(dir: &Path) -> Self { let v: Value = read(&dir.join("judged.json")).unwrap_or_default(); let mut b = Self::default(); for (k, n) in v["at"].as_object().into_iter().flatten() { b.at.insert(k.clone(), n.as_u64().unwrap_or(0)); } for a in v["wait"].as_array().into_iter().flatten() { if let Some(a) = Self::ad(a) { b.known.insert(a.key.clone()); b.wait.push(a); } } for (k, n) in v["late"].as_object().into_iter().flatten() { b.late.insert(k.clone(), n.as_i64().unwrap_or(0)); } b }
    fn ad(v: &Value) -> Option<Ad> { Some(Ad { key: v["key"].as_str()?.into(), title: v["title"].as_str()?.into(), by: v["by"].as_str().unwrap_or("").into(), at: v["at"].as_i64()?, path: v["path"].as_str()?.into(), sound: v["sound"] == true }) }
    fn save(&self, dir: &Path) { let _ = put(&dir.join("judged.json"), json!({"at": self.at, "late": self.late, "wait": self.wait.iter().map(|a| json!({"key": a.key, "title": a.title, "by": a.by, "at": a.at, "path": a.path, "sound": a.sound})).collect::<Vec<_>>()}).to_string().as_bytes()); }
    /// New lines in the station's own log. Only from when this skimmer began: before that there is nothing to prove with.
    fn read(&mut self, dir: &Path, sk: &Skim, now: i64) {
        use std::io::{Read, Seek, SeekFrom}; let mut any = false;
        for l in &sk.logs { let radio: Option<Value> = read(&Path::new(l).join("sounds.json")).ok(); for d in [now / 1000 - 86_400, now / 1000] { let n = format!("{}.jsonl", day(d)); let f = Path::new(l).join("asrun").join(&n); let id = format!("{l}|{n}"); let Ok(m) = std::fs::metadata(&f) else { continue }; let at = match self.at.get(&id) { Some(x) => *x, None => { any = true; let x = m.len().saturating_sub(200_000); self.at.insert(id.clone(), x); x } }; if m.len() <= at { continue; }
            let mut b = vec![]; if std::fs::File::open(&f).and_then(|mut h| { h.seek(SeekFrom::Start(at))?; h.take(8 << 20).read_to_end(&mut b) }).is_err() { continue; } let Some(z) = b.iter().rposition(|x| *x == b'\n') else { continue }; self.at.insert(id, at + z as u64 + 1); any = true;
            for a in b[..z].split(|x| *x == b'\n').filter_map(|x| serde_json::from_slice::<Value>(x).ok()).filter_map(|v| aired(&v, radio.as_ref())) { let key = format!("{:08x}-{}", hash(l) as u32, a.key); if now - a.at > 2 * 3_600_000 || !self.known.insert(key.clone()) { continue; } self.wait.push(Ad { key, path: sk.here(&a.path), ..a }); } } }
        if self.at.len() > 40 { let old: Vec<String> = self.at.keys().filter(|k| k.rsplit('|').next().is_some_and(|n| n < format!("{}.jsonl", day(now / 1000 - 3 * 86_400)).as_str())).cloned().collect(); for k in old { self.at.remove(&k); } } if any { self.save(dir); }
    }
    fn work(&mut self, dir: &Path, sk: &Skim, all: &[Place], lines: &HashMap<String, Line>, now: i64, sh: &'static Shared) {
        let most = (sk.behind * 60_000.0) as i64; let mut gone = vec![]; let mut busy = 0;
        for (n, a) in self.wait.iter().enumerate() {
            if busy >= 3 { break; } if a.at > now - 5000 || self.tried.get(&a.key).is_some_and(|t| now - t < 20_000) { continue; }
            let Some((s, v)) = take::known(dir, sk, &a.path, a.sound) else { if now - a.at > 600_000 { for p in all { note(dir, a, p, None, "the advert's own file cannot be read from here", None, 0); } gone.push(n); } self.tried.insert(a.key.clone(), now + 40_000); continue }; sh.set(JUDGE_BEAT, ticks()); let secs = ((s.len() as f64 * HOP_MS / 1000.0) as usize).max(v.len() / 5); if now < a.at + secs as i64 * 1000 + 4000 { continue; } busy += 1; self.tried.insert(a.key.clone(), now); let mut open = false;
            for p in all { if p.sound != a.sound && a.sound { continue; } if result(dir, a, p).exists() { continue; } sh.set(JUDGE_BEAT, ticks()); let rs = runs(dir, &p.id); let guess = self.late.get(&p.id).copied().or(lines.get(&p.id).and_then(|l| l.behind)).unwrap_or(0); let last = now - a.at > most + secs as i64 * 1000 + 10_000;
                match hunt(dir, p, &rs, a, &s, &v, guess, most) {
                    Some(x) if x.from + (x.secs as i64 + 3) * 1000 < rs.last().map_or(0, upto) || last => { self.late.insert(p.id.clone(), x.from - a.at); let clip = cut(dir, sk, a, p, &rs, &x); note(dir, a, p, Some(&x), "", clip, x.from - a.at); }
                    // Known to be about this far behind, and it is well past: no need to wait any longer.
                    None if last || self.late.get(&p.id).is_some_and(|d| rs.last().map_or(0, upto) > a.at + d + secs as i64 * 1000 + 90_000) => { let g = self.late.get(&p.id).copied().unwrap_or(guess); let there = rs.iter().any(|r| r.start <= a.at + g && upto(r) >= a.at + g + secs as i64 * 1000); let clip = if there { cut(dir, sk, a, p, &rs, &Seen { from: a.at + g, secs, heard: 0, shown: 0, lost: 0, marks: String::new() }) } else { None }; note(dir, a, p, None, if there { "it was not there" } else { "nothing was recorded at that time" }, clip, g); }
                    _ => open = true } }
            if !open { gone.push(n); }
        }
        if !gone.is_empty() { for n in gone.into_iter().rev() { let a = self.wait.remove(n); self.tried.remove(&a.key); } self.save(dir); }
    }
}
/// A line of the log that says an advert went on air.
fn aired(v: &Value, radio: Option<&Value>) -> Option<Ad> {
    if v["ev"] != "on" { return None; } let s = |k: &str| v[k].as_str().unwrap_or("").to_string();
    if v["by"] == "radio" { if v["kind"] != "ad" { return None; } let at = v["at"].as_i64()?; return Some(Ad { key: format!("{}-{at}", s("id")), title: s("title"), by: s("artist"), at, path: radio?[v["of"].as_str()?]["path"].as_str()?.into(), sound: true }); }
    if v["front"] == false { return None; } let k = s("key"); let k = k.strip_prefix("ad-")?; let at = v["utc_ms"].as_i64()? - (v["joined_at"].as_f64().unwrap_or(0.0) * 1000.0) as i64; Some(Ad { key: format!("{}-{}", k.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '_' }).collect::<String>(), at / 600_000), title: s("title"), by: String::new(), at, path: s("path"), sound: false })
}
/// Look for it from just before it went out to as late as a carrier may be, and say second by second how much is there.
#[allow(clippy::too_many_arguments)]
pub fn hunt(dir: &Path, p: &Place, rs: &[Run], a: &Ad, s: &[(u32, u8)], v: &[Vec<u8>], guess: i64, most: i64) -> Option<Seen> {
    const N: usize = 94; let secs = ((s.len() as f64 * HOP_MS / 1000.0) as usize).max(v.len() / 5); let mut votes: Vec<(i64, f64)> = vec![]; let from = a.at - 5000; let to = a.at + most + secs as i64 * 1000;
    let few = s.chunks(N).filter(|q| q.len() == N && telling(q)).count() < 3; let mut eyes: Vec<i64> = vec![];
    for r in rs.iter().filter(|r| r.start < to && upto(r) > from) { let st = from.max(r.start); let i0 = ((st - r.start) as f64 / HOP_MS) as i64; let b = sounds(&file(dir, &p.id, r.id, "snd"), i0, ((to - st) as f64 / HOP_MS) as usize); let base = r.start + (i0 as f64 * HOP_MS) as i64;
        for k in (0..s.len().saturating_sub(N - 1)).step_by(N) { let q = &s[k..k + N]; if !telling(q) { continue; } if let Some((i, d)) = find(q, &b, Some(((a.at + guess - base) as f64 / HOP_MS) as i64 + k as i64)).filter(|x| x.1 < 0.33) { votes.push((base + ((i as f64 - k as f64) * HOP_MS) as i64, d)); } }
        // Little to hear in it: go by the picture too.
        if few && !p.sound && v.len() >= 10 { let p0 = ((st - r.start) as f64 / PIC_MS) as i64; let w = pictures(&file(dir, &p.id, r.id, "pic"), p0, ((to - st) as f64 / PIC_MS) as usize); let mut best = (0.75, 0usize); for o in 0..w.len().saturating_sub(v.len().min(w.len()) / 2) { let (mut t, mut n) = (0.0, 0); for i in (0..v.len()).step_by(5) { if let Some(x) = w.get(o + i).and_then(|y| alike(&v[i], y)) { t += x; n += 1; } } if n >= 4 && t / n as f64 > best.0 { best = (t / n as f64, o); } } if best.0 > 0.75 { eyes.push(r.start + ((p0 + best.1 as i64) as f64 * PIC_MS) as i64); } } }
    for e in &eyes { votes.push((*e, 0.0)); }
    let at = votes.iter().map(|x| x.0).max_by_key(|t| (votes.iter().filter(|y| (y.0 - t).abs() < 400).count(), -(t - a.at - guess).abs()))?; let mut near: Vec<i64> = votes.iter().map(|x| x.0).filter(|x| (x - at).abs() < 400).collect(); near.sort(); let at = near[near.len() / 2];
    // One stretch of three seconds alone could be a jingle that others use too.
    if near.len() < 2 && secs > 9 && !eyes.iter().any(|e| (e - at).abs() < 400) { return None; }
    let w = pics(dir, &p.id, rs, at - 600, at + secs as i64 * 1000 + 600); let mut x = Seen { from: at, secs, heard: 0, shown: 0, lost: 0, marks: String::new() };
    for k in 0..secs { let t = at + k as i64 * 1000; if !rs.iter().any(|r| r.start <= t && upto(r) >= t + 1000) { x.lost += 1; x.marks.push('?'); continue; } let i = (k as f64 * 1000.0 / HOP_MS) as usize; let (i0, i1) = (i.saturating_sub(16).min(s.len()), (i + 47).min(s.len())); let q = &s[i0..i1]; let c = hops(dir, &p.id, rs, at + (i0 as f64 * HOP_MS) as i64 - 32, at + (i1 as f64 * HOP_MS) as i64 + 32);
        let h = q.len() < 20 || !telling(q) && c.iter().filter(|x| x.1 < 45).count() * 4 < c.len().max(1) || find(q, &c, None).is_some_and(|x| x.1 < 0.40); let j = k * 5; let u = p.sound || v.is_empty() || (0..5).filter_map(|n| v.get(j + n).map(|a| (n, a))).filter_map(|(n, a)| { let s: Vec<f64> = (0..=6).filter_map(|e| w.get(j + n + e).and_then(|b| alike(a, b))).collect(); (!s.is_empty()).then(|| s.into_iter().fold(-1.0, f64::max) > 0.55) }).fold((0, 0), |z, g| (z.0 + g as i32, z.1 + 1)).pipe(|(g, n)| n == 0 || g * 2 >= n);
        x.heard += h as usize; x.shown += u as usize; x.marks.push(match (h, u) { (true, true) => '1', (true, false) => 's', (false, true) => 'v', _ => '0' }); }
    Some(x)
}
trait Pipe: Sized { fn pipe<R>(self, f: impl FnOnce(Self) -> R) -> R { f(self) } } impl<T> Pipe for T {}
pub fn verdict(x: &Seen, sound: bool) -> &'static str { let n = (x.secs - x.lost).max(1) as f64; let (h, v) = (x.heard as f64 / n, if sound { 1.0 } else { x.shown as f64 / n }); if x.lost * 5 > x.secs { "unknown" } else if h >= 0.93 && v >= 0.93 { "whole" } else { "part" } }
fn name(a: &Ad, p: &Place) -> String { format!("{}-{}", a.key, p.id) }
fn result(dir: &Path, a: &Ad, p: &Place) -> PathBuf { dir.join("proof").join(day(a.at / 1000)).join(format!("{}.json", name(a, p))) }
#[allow(clippy::too_many_arguments)]
fn note(dir: &Path, a: &Ad, p: &Place, x: Option<&Seen>, why: &str, clip: Option<Value>, behind: i64) {
    let v = match x { Some(x) => verdict(x, p.sound), None if why == "it was not there" => "missing", None => "unknown" }; let r = json!({"key": name(a, p), "ad": a.key, "title": a.title, "by": a.by, "sent": a.at, "place": p.id, "name": p.name, "own": p.own, "result": v, "why": why, "at": x.map(|x| x.from), "behind": behind, "secs": x.map(|x| x.secs), "heard": x.map(|x| x.heard), "shown": x.filter(|_| !p.sound).map(|x| x.shown), "lost": x.map(|x| x.lost), "marks": x.map(|x| &x.marks), "clip": clip});
    let f = result(dir, a, p); if let Some(d) = f.parent() { let _ = std::fs::create_dir_all(d); } let _ = put(&f, r.to_string().as_bytes()); if v != "whole" { log(dir, "skim", json!({"ev": "advert", "place": p.id, "name": p.name, "own": p.own, "title": a.title, "at": a.at, "result": v, "why": why})); }
}
/// The recording of it, and three stills. A sum over the clip shows that nobody changed it since.
fn cut(dir: &Path, sk: &Skim, a: &Ad, p: &Place, rs: &[Run], x: &Seen) -> Option<Value> {
    let (from, to) = (x.from - 1000, x.from + x.secs as i64 * 1000 + 1000); let r = rs.iter().rev().find(|r| r.start <= from + 1500)?; let (i, j) = ((from - r.start).max(0) / take::PIECE, (to - r.start) / take::PIECE); let d = dir.join("proof").join(day(a.at / 1000)); std::fs::create_dir_all(&d).ok()?; let n = name(a, p); let f = |k: i64| dir.join("rec").join(&p.id).join(format!("{}-{k:05}.mp4", r.id));
    let own: Vec<PathBuf> = (i..=j).map(f).filter(|f| f.is_file()).collect(); if own.is_empty() || !f(i).is_file() { return None; } let list = d.join(format!("{n}.txt")); let t = |p: &Path| p.to_string_lossy().replace('\\', "/"); std::fs::write(&list, own.iter().map(|f| format!("file '{}'\n", t(f).replace('\'', "'\\''"))).collect::<String>()).ok()?;
    let go = |v: &[&str]| Command::new(sk.ffmpeg()).args(["-hide_banner", "-loglevel", "error", "-nostdin", "-y"]).args(v).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).creation_flags(0x0800_4000).status().is_ok_and(|s| s.success()); let mp4 = d.join(format!("{n}.mp4")); let ss = format!("{:.3}", ((from - r.start).max(0) - i * take::PIECE) as f64 / 1000.0); let len = format!("{:.3}", (to - from) as f64 / 1000.0);
    // Decoded and cut to the picture: jumping into the pieces lands wherever it likes.
    let code = if p.sound { String::new() } else { take::coder(dir, &sk.ffmpeg()) }; let mut v = vec!["-f", "concat", "-safe", "0", "-i"]; let l = t(&list); let out = t(&mp4); v.extend([l.as_str(), "-ss", &ss, "-t", &len]); if !p.sound { v.extend(["-c:v", &code, "-b:v", "700k", "-pix_fmt", "yuv420p"]); } v.extend(["-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", &out]); let ok = go(&v); let _ = std::fs::remove_file(&list); if !ok || !mp4.is_file() { return None; }
    let mut stills = 0; if !p.sound { for (k, q) in [0.15, 0.5, 0.85].into_iter().enumerate() { if go(&["-ss", &format!("{:.2}", 1.0 + x.secs as f64 * q), "-i", &t(&mp4), "-frames:v", "1", "-update", "1", "-q:v", "4", &t(&d.join(format!("{n}-{k}.jpg")))]) { stills += 1; } } }
    Some(json!({"day": day(a.at / 1000), "file": format!("{n}.mp4"), "stills": stills, "sha256": crate::mover::sum_of(&mp4)}))
}
/// Throw away what is older than was asked, and if the disk still runs full the oldest recordings. Only files this skimmer made.
fn tidy(dir: &Path, sk: &Skim, now: i64) -> bool {
    let age = |f: &Path| std::fs::metadata(f).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(now, |d| d.as_millis() as i64); let files = |d: PathBuf| std::fs::read_dir(d).into_iter().flatten().flatten().map(|f| f.path()).collect::<Vec<_>>(); let limit = now - sk.keep.max(1) as i64 * 86_400_000; let mut rec: Vec<(i64, PathBuf)> = vec![];
    for k in ["rec", "runs"] { for d in files(dir.join(k)) { for f in files(d) { let t = age(&f); if t < limit { let _ = std::fs::remove_file(&f); } else if k == "rec" && f.extension().is_some_and(|x| x == "mp4") { rec.push((t, f)); } } } }
    for f in files(dir.join("known")) { if age(&f) < now - 60 * 86_400_000 { let _ = std::fs::remove_file(&f); } } let old = day(now / 1000 - sk.proof.max(1) as i64 * 86_400); for d in files(dir.join("proof")) { let n = d.file_name().map(|x| x.to_string_lossy().into_owned()).unwrap_or_default(); if n.len() == 10 && n.as_bytes()[4] == b'-' && n < old { let _ = std::fs::remove_dir_all(&d); } }
    let low = 5u64 << 30; let mut full = false; if crate::mover::free(dir).is_some_and(|f| f < low) { full = true; rec.sort(); let mut need = low + (1 << 30) - crate::mover::free(dir).unwrap_or(low); let mut n = 0; for (t, f) in rec { if need == 0 || t > now - 3_600_000 { break; } let s = std::fs::metadata(&f).map_or(0, |m| m.len()); if std::fs::remove_file(&f).is_ok() { need = need.saturating_sub(s); n += 1; } } log(dir, "skim", json!({"ev": "fault", "why": "the disk is nearly full, the oldest recordings were removed", "files": n})); } full
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn only_adverts_that_really_went_out() {
        let tv = json!({"ev": "on", "front": true, "key": "ad-7#0", "path": "x.mp4", "title": "Sofas", "utc_ms": 1_800_000, "joined_at": 0.0}); assert_eq!(aired(&tv, None).unwrap().at, 1_800_000); let mut b = tv.clone(); b["front"] = json!(false); assert!(aired(&b, None).is_none()); let mut f = tv; f["key"] = json!("film#0"); assert!(aired(&f, None).is_none());
        let r = json!({"ev": "on", "by": "radio", "kind": "ad", "id": "1", "at": 5, "of": "q", "title": "Shop", "artist": "B"}); assert_eq!(aired(&r, Some(&json!({"q": {"path": "s.wav"}}))).unwrap().path, "s.wav"); assert!(aired(&r, None).is_none());
    }
    #[test] fn verdicts() { let s = |heard, shown, lost| Seen { from: 0, secs: 30, heard, shown, lost, marks: String::new() }; assert_eq!(verdict(&s(30, 29, 0), false), "whole"); assert_eq!(verdict(&s(30, 12, 0), false), "part"); assert_eq!(verdict(&s(30, 0, 0), true), "whole"); assert_eq!(verdict(&s(20, 20, 10), false), "unknown"); }
}
