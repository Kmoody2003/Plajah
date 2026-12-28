//! The channel as TV platforms fetch it (HLS): six-second pieces in every picture size, a list that says which piece
//! airs when, and every ad break marked on the exact picture, so a platform can put adverts of its own there.
//!
//! It reads what the encoders made, like the sender does, and never touches what is on air. Started again, it goes on
//! where it stopped, with the same numbers. Pieces that could not be delivered are tried until they are too old to matter.
use crate::{cue::{b64, Ad, Follow, Teller, Watch}, feed::*, folder::*, shared::*, storage, tape::{Shot, Tape}, ts::Mux, Lk};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::VecDeque, path::{Path, PathBuf}, sync::{Arc, Condvar, Mutex}, time::Duration};
use windows::Win32::System::Threading::*;

/// Seconds in a piece; pieces in the list; pieces kept after they left it, for whoever is a little behind.
const PIECE: f64 = 6.0; const LIST: usize = 15; const KEEP: usize = 15;

#[derive(Clone, Serialize, Deserialize, PartialEq, Debug)] pub struct Seg { seq: u64, at: i64, secs: f64, #[serde(default)] cut: bool, #[serde(default)] tags: Vec<String>, /// Its size in each picture size. 0: it could not be made.
    bytes: Vec<u64> }
#[derive(Clone, Serialize, Deserialize, Default)] pub struct Book { pub seq: u64, cuts: u64, next: i64, begins: i64, sizes: Vec<u32>, mux: Vec<Mux>, segs: Vec<Seg>, ad: Option<(String, i64, i64, String)> }

pub(crate) fn iso(ms: i64) -> String { let s = ms.div_euclid(1000); let d = s.rem_euclid(86400); format!("{}T{:02}:{:02}:{:02}.{:03}Z", day(s), d / 3600, d / 60 % 60, d % 60, ms.rem_euclid(1000)) }
/// The list for one picture size.
fn list(b: &Book, i: usize) -> String {
    let show = &b.segs[b.segs.len().saturating_sub(LIST)..]; let gone = b.cuts - show.iter().filter(|s| s.cut).count() as u64; let gap = show.iter().any(|s| s.bytes.get(i).is_none_or(|x| *x == 0));
    let mut o = format!("#EXTM3U\n#EXT-X-VERSION:{}\n#EXT-X-TARGETDURATION:{}\n#EXT-X-MEDIA-SEQUENCE:{}\n#EXT-X-DISCONTINUITY-SEQUENCE:{gone}\n#EXT-X-INDEPENDENT-SEGMENTS\n", if gap { 8 } else { 6 }, PIECE as u32, show.first().map_or(b.seq, |s| s.seq));
    for s in show { if s.cut { o += "#EXT-X-DISCONTINUITY\n"; } o += &format!("#EXT-X-PROGRAM-DATE-TIME:{}\n", iso(s.at)); for t in &s.tags { o += t; o.push('\n'); } if s.bytes.get(i).is_none_or(|x| *x == 0) { o += "#EXT-X-GAP\n"; } o += &format!("#EXTINF:{:.5},\n{}.ts\n", s.secs, s.seq); } o
}
/// The list of picture sizes.
fn master(sizes: &[((u32, u32), u32, String)], fps: f64, words: bool) -> String {
    let mut o = String::from("#EXTM3U\n#EXT-X-VERSION:6\n#EXT-X-INDEPENDENT-SEGMENTS\n"); if words { o += "#EXT-X-MEDIA:TYPE=CLOSED-CAPTIONS,GROUP-ID=\"cc\",NAME=\"English\",LANGUAGE=\"en\",DEFAULT=YES,AUTOSELECT=YES,INSTREAM-ID=\"CC1\"\n"; }
    for ((w, h), kbps, codec) in sizes { let k = |f: f64| ((*kbps as f64 * f + 215.0) * 1000.0) as u64; o += &format!("#EXT-X-STREAM-INF:BANDWIDTH={},AVERAGE-BANDWIDTH={},RESOLUTION={w}x{h},FRAME-RATE={fps:.3},CODECS=\"{codec},mp4a.40.2\",CLOSED-CAPTIONS={}\n{h}/list.m3u8\n", k(1.35), k(1.08), if words { "\"cc\"" } else { "NONE" }); } o
}
/// How the pictures are made, as the list has to name it.
fn codec(b: &[u8]) -> Option<String> { b.windows(7).find(|w| w[..3] == [0, 0, 1] && w[3] & 31 == 7).map(|w| format!("avc1.{:02x}{:02x}{:02x}", w[4], w[5], w[6])) }

/// What a break looks like in the list: said in all three ways platforms look for.
fn tags(ad: &Ad, at: i64, secs: f64, message: &[u8], out: bool) -> Vec<String> {
    let hex: String = message.iter().map(|b| format!("{b:02X}")).collect(); let e = ad.event();
    if out { vec![format!("#EXT-X-DATERANGE:ID=\"{e}\",START-DATE=\"{}\",PLANNED-DURATION={secs:.3},SCTE35-OUT=0x{hex}", iso(at)), format!("#EXT-OATCLS-SCTE35:{}", b64(message)), format!("#EXT-X-CUE-OUT:{secs:.3}")] }
    else { vec![format!("#EXT-X-DATERANGE:ID=\"{e}\",START-DATE=\"{}\",DURATION={secs:.3},SCTE35-IN=0x{hex}", iso(at)), "#EXT-X-CUE-IN".into()] }
}

// ---- getting it there
struct Job { name: String, data: Arc<Vec<u8>>, gone: bool }
#[derive(Default, Clone)] struct Told { ok: bool, why: String, since: i64, last: i64, dropped: u64 }
fn piece(n: &str) -> bool { n.ends_with(".ts") || n.ends_with(".aac") }
pub(crate) struct Post { q: Mutex<VecDeque<Job>>, cv: Condvar, told: Mutex<Told>, to: String, key: String }
impl Post {
    pub(crate) fn new(to: &str, key: &str) -> Self { Self { q: Mutex::default(), cv: Condvar::new(), told: Mutex::default(), to: to.into(), key: key.into() } }
    pub(crate) fn told(&self) -> (bool, String, i64, u64) { let t = self.told.lk(); (t.ok, t.why.clone(), t.last, t.dropped) }
    pub(crate) fn put(&self, name: String, data: Arc<Vec<u8>>, gone: bool) {
        let mut q = self.q.lk(); let is_list = name.ends_with(".m3u8"); if is_list { q.retain(|j| j.name != name); }
        // Whoever fetches it only wants what is new. A piece nobody can be shown any more is not worth sending.
        while q.iter().filter(|j| piece(&j.name) && !j.gone).count() > 60 { let i = q.iter().position(|j| piece(&j.name) && !j.gone).unwrap(); q.remove(i); self.told.lk().dropped += 1; }
        q.push_back(Job { name, data, gone }); self.cv.notify_all();
    }
    fn send(&self, j: &Job) -> Result<(), String> {
        if !storage::web(&self.to) {
            let p = j.name.split('/').fold(PathBuf::from(&self.to), |p, x| p.join(x)); if j.gone { let _ = std::fs::remove_file(p); return Ok(()); } if let Some(d) = p.parent() { std::fs::create_dir_all(d).map_err(|e| storage::said(&e))?; }
            let n = p.with_extension("new"); std::fs::write(&n, &j.data[..]).map_err(|e| storage::said(&e))?; let mut r = std::fs::rename(&n, &p); for _ in 0..20 { if r.is_ok() { break; } std::thread::sleep(Duration::from_millis(25)); r = std::fs::rename(&n, &p); } return r.map_err(|e| storage::said(&e));
        }
        let kind = if j.name.ends_with(".ts") { "video/mp2t" } else if j.name.ends_with(".aac") { "audio/aac" } else if j.name.ends_with(".m3u8") { "application/vnd.apple.mpegurl" } else { "application/octet-stream" }; let who = if self.key.is_empty() { String::new() } else if self.key.contains(':') { format!("\r\nAuthorization: Basic {}", b64(self.key.as_bytes())) } else { format!("\r\nAuthorization: Bearer {}", self.key) };
        let code = storage::upload(&format!("{}/{}", self.to.trim_end_matches('/'), j.name), if j.gone { "DELETE" } else { "PUT" }, &format!("Content-Type: {kind}\r\nCache-Control: {}{who}", if piece(&j.name) { "public, max-age=86400" } else { "no-cache" }), &j.data)?;
        match code { 200..=299 => Ok(()), _ if j.gone => Ok(()), 401 | 403 => Err("it refused the key".into()), 429 | 500..=599 => Err("it is busy".into()), c => Err(format!("it answered {c}")) }
    }
    pub(crate) fn work(&self, dir: &Path) {
        let mut wait = 250u64;
        loop {
            let j = { let mut q = self.q.lk(); while q.is_empty() { q = self.cv.wait(q).unwrap_or_else(|e| e.into_inner()); } q.pop_front().unwrap() };
            match self.send(&j) {
                Ok(()) => { wait = 250; let mut t = self.told.lk(); t.last = ms(); if !t.ok { t.ok = true; t.since = ms(); t.why.clear(); drop(t); log(dir, "feed", json!({"ev": "line", "name": "TV platforms", "on": true})); } }
                Err(e) => { let mut t = self.told.lk(); let new = t.ok || t.why != e; if t.ok { t.since = ms(); } t.ok = false; t.why = e.clone(); drop(t); if new { log(dir, "feed", json!({"ev": "line", "name": "TV platforms", "on": false, "why": e})); }
                    // Back to the front of the queue, unless a newer list is waiting already.
                    { let mut q = self.q.lk(); if !(j.name.ends_with(".m3u8") && q.iter().any(|x| x.name == j.name)) { q.push_front(j); } } std::thread::sleep(Duration::from_millis(wait)); wait = (wait * 2).min(4000); }
            }
        }
    }
}
fn ms() -> i64 { (utc() * 1e3) as i64 }

struct Open { n: i64, bufs: Vec<Vec<u8>>, ok: Vec<bool>, tags: Vec<String>, cut: bool }
/// Puts pictures into pieces. Knows nothing about disks or networks.
pub struct Packer { b: Beat, step: i64, pub book: Book, cur: Option<Open>, watch: Watch, tell: Teller, late: Option<Option<Ad>>, cut: bool, codecs: Vec<Option<String>>, /// Everything as it was when the piece being made was begun: where to go on after a restart.
    pub snap: Book }
pub struct Done { pub seq: u64, pub files: Vec<Vec<u8>> }
impl Packer {
    pub fn new(b: Beat, rate: (i64, i64), sizes: Vec<u32>, old: Option<Book>) -> Self {
        let k = sizes.len(); let same = old.as_ref().is_some_and(|o| o.sizes == sizes && o.begins == b.begins); let mut book = old.unwrap_or_default(); if !same { book.mux = vec![Mux::default(); k]; if book.sizes != sizes { book.segs.clear(); book.cuts = 0; } } if book.seq == 0 { book.seq = (utc() / PIECE) as u64; } book.sizes = sizes; book.begins = b.begins;
        Self { b, step: b.den / rate.1, cut: false, snap: book.clone(), book, cur: None, watch: Watch::default(), tell: Teller::default(), late: None, codecs: vec![None; k] }
    }
    pub fn next(&self) -> Option<i64> { (self.book.next > 0).then_some(self.book.next) }
    pub fn again(&mut self) { self.watch.again(); self.tell.again(); }
    fn at(&self, n: i64) -> i64 { (self.b.at(n) * 1e3).round() as i64 }
    /// One more picture. Gives back a piece when one is finished.
    pub fn put(&mut self, s: &Shot, plan: &crate::plan::Plan, jump: bool) -> Option<Done> {
        let n = s.n; let f = n * self.step; let edge = self.watch.go(plan, f); let key = s.start || s.pics[0].as_ref().is_some_and(|p| p.0); let skip = self.cur.is_none() && n != self.book.next || jump; let mut done = None;
        if let Some(was) = edge { let e = self.late.take().unwrap_or(was); self.late = Some(e); }
        if self.cur.is_none() && (!key || n < self.book.next) { return None; }
        let full = self.cur.as_ref().is_some_and(|c| n % self.b.group == 0 && (n - c.n + self.b.group) as f64 * self.b.secs() > PIECE + 0.05);
        if self.cur.is_none() || jump || key && (self.late.is_some() || full) {
            done = self.close(if jump { self.cur.as_ref().map_or(n, |_| self.book.next) } else { n }); self.snap = Book { next: n, ..self.book.clone() }; let mut tags_ = vec![]; let now = self.at(n);
            // The end of one break and the beginning of the next can be the same picture.
            let here = self.watch.ad.clone(); let step = self.step; let first = |x: i64| (x + step - 1).div_euclid(step); let t = |x: i64| self.b.ticks(first(x)) + crate::ts::HOLD;
            if self.late.take().is_some() || self.cur.is_none() && here.as_ref().map(|a| (a.id.clone(), a.from)) != self.book.ad.as_ref().map(|a| (a.0.clone(), a.1)) {
                if let Some((id, from, _, _)) = self.book.ad.take() { let a = Ad { id, from, to: f }; tags_.extend(tags(&a, self.at(first(from)), (n - first(from)) as f64 * self.b.secs(), &crate::cue::splice(a.event(), false, t(f), None), false)); }
                if let Some(a) = &here { let m = crate::cue::splice(a.event(), true, t(f), Some(t(a.to) - t(f))); tags_.extend(tags(a, now, (first(a.to) - n) as f64 * self.b.secs(), &m, true)); self.book.ad = Some((a.id.clone(), a.from, a.to, b64(&m))); }
            } else if let Some((_, from, to, m)) = &self.book.ad { tags_.push(format!("#EXT-X-CUE-OUT-CONT:ElapsedTime={:.3},Duration={:.3},SCTE35={m}", (n - first(*from)) as f64 * self.b.secs(), (first(*to) - first(*from)) as f64 * self.b.secs())); }
            let mut bufs = vec![vec![]; s.pics.len()]; for (m, b) in self.book.mux.iter_mut().zip(&mut bufs) { m.tables(b); } let cut = (skip || self.cut) && !self.book.segs.is_empty(); self.cut = false; self.cur = Some(Open { n, ok: vec![true; bufs.len()], bufs, tags: tags_, cut });
        }
        let cues = self.tell.say(plan, &self.b, n, crate::ts::HOLD); let c = self.cur.as_mut().unwrap(); let t = self.b.ticks(n);
        for (i, p) in s.pics.iter().enumerate() {
            let (m, o) = (&mut self.book.mux[i], &mut c.bufs[i]); for x in &cues { m.cue(x, o); }
            match p { Some((k, d)) => { if self.codecs[i].is_none() && *k { self.codecs[i] = codec(d); } m.picture(t, *k, d, o); } None => c.ok[i] = false } for (at, d) in &s.sounds { m.sound(*at, d, o); }
        }
        self.book.next = n + 1; done
    }
    fn close(&mut self, to: i64) -> Option<Done> {
        let c = self.cur.take()?; if to <= c.n { return None; } let seq = self.book.seq; self.book.seq += 1; if c.cut { self.book.cuts += 1; }
        self.book.segs.push(Seg { seq, at: self.at(c.n), secs: (to - c.n) as f64 * self.b.secs(), cut: c.cut, tags: c.tags, bytes: c.bufs.iter().zip(&c.ok).map(|(b, ok)| if *ok { b.len() as u64 } else { 0 }).collect() }); Some(Done { seq, files: c.bufs })
    }
}

pub fn run(dir: &Path, sh: &'static Shared) -> ! {
    unsafe { let _ = SetPriorityClass(GetCurrentProcess(), ABOVE_NORMAL_PRIORITY_CLASS); } sh.set(PACKER_BEAT, ticks());
    let load = || read::<Feed>(&dir.join("outputs.json")); let feed = load().or_else(|_| read(&dir.join("outputs.last-good.json"))).unwrap_or_default(); let mine = (feed.config(), feed.pack.clone()); let leave = |c: i32| -> ! { std::process::exit(c) };
    let Some(mut follow) = Follow::new(dir, sh) else { std::thread::sleep(Duration::from_secs(2)); leave(4) }; let sizes: Vec<((u32, u32), u32)> = [(feed.size(), feed.kbps())].into_iter().chain(feed.small()).collect(); let home = dir.join("hls"); let file = dir.join("pieces.json"); let rate = follow.plan.rd.rate; let b = Beat::new(&follow.plan.rd, feed.fps);
    // Held back for the other machine: be ready to go on with its numbers.
    let mut waited = false; while sh.get(HOLD) == 1 { waited = true; sh.set(PACKER_BEAT, ticks()); if sh.get(STOP) == 1 { leave(0); } if load().is_ok_and(|f| (f.config(), f.pack.clone()) != mine) { leave(0); } let _ = std::fs::write(dir.join("packing.json"), json!({"at": ms(), "held": true}).to_string()); std::thread::sleep(Duration::from_millis(200)); }
    let old: Option<Book> = if waited { read(&dir.join("pieces-other.json")).ok().or_else(|| read(&file).ok()) } else { read(&file).ok() }; let mut p = Packer::new(b, rate, sizes.iter().map(|s| s.0 .1).collect(), old); if waited { p.book.next = 0; p.book.seq += 2; }
    let Some(mut tape) = Tape::open(dir, sh, &feed, &follow.plan.rd, p.next(), false) else { leave(5) };
    let mut posts = vec![Arc::new(Post { q: Mutex::default(), cv: Condvar::new(), told: Mutex::default(), to: home.to_string_lossy().into_owned(), key: String::new() })]; { let q = posts[0].clone(); let d = dir.to_path_buf(); q.told.lk().ok = true; std::thread::spawn(move || q.work(&d)); }
    if let Some(k) = feed.pack.as_ref().filter(|k| !k.to.is_empty()) { let q = Arc::new(Post { q: Mutex::default(), cv: Condvar::new(), told: Mutex::default(), to: k.to.clone(), key: if k.key.is_empty() { String::new() } else { unlock(&k.key).unwrap_or_default() } }); let d = dir.to_path_buf(); let w = q.clone(); std::thread::spawn(move || w.work(&d)); posts.push(q); }
    log(dir, "feed", json!({"ev": "packer"})); let (mut slow, mut said, mut guide) = (0u64, String::new(), None);
    loop {
        let t = ticks(); sh.set(PACKER_BEAT, t); if sh.get(STOP) == 1 || sh.get(HOLD) == 1 { std::thread::sleep(Duration::from_millis(300)); leave(0); } if follow.fresh() { if Beat::new(&follow.plan.rd, feed.fps) != b { leave(0); } p.again(); }
        while let Some((s, jump)) = tape.next() {
            let Some(d) = p.put(&s, &follow.plan, jump) else { continue }; let all = |n: String, x: Vec<u8>, gone: bool| { let x = Arc::new(x); for q in &posts { q.put(n.clone(), x.clone(), gone); } };
            for (i, f) in d.files.into_iter().enumerate() { if p.book.segs.last().is_some_and(|s| s.bytes[i] > 0) { all(format!("{}/{}.ts", sizes[i].0 .1, d.seq), f, false); } }
            for i in 0..sizes.len() { all(format!("{}/list.m3u8", sizes[i].0 .1), list(&p.book, i).into_bytes(), false); }
            if p.codecs.iter().all(|c| c.is_some()) { let m = master(&sizes.iter().zip(&p.codecs).map(|(s, c)| (s.0, s.1, c.clone().unwrap())).collect::<Vec<_>>(), 1.0 / b.secs(), feed.captions); if m != said { all("channel.m3u8".into(), m.clone().into_bytes(), false); said = m; } }
            while p.book.segs.len() > LIST + KEEP { let s = p.book.segs.remove(0); for z in &sizes { all(format!("{}/{}.ts", z.0 .1, s.seq), vec![], true); } }
            // The programme guide travels with it.
            let g = dir.join("guide.xml"); let st = std::fs::metadata(&g).and_then(|m| m.modified()).ok(); if st.is_some() && st != guide { if let Ok(x) = std::fs::read(&g) { guide = st; all("guide.xml".into(), x, false); } }
            let _ = put(&file, &serde_json::to_vec(&p.snap).unwrap_or_default());
        }
        if t - slow > 1000 {
            slow = t; if let Ok(f) = load() { if (f.config(), f.pack.clone()) != mine || !f.packs() { leave(0); } } let q = posts.last().unwrap().told.lk().clone(); let away = posts.len() > 1; let show = &p.book.segs[p.book.segs.len().saturating_sub(LIST)..];
            let sizes: Vec<Value> = sizes.iter().enumerate().map(|(i, s)| { let kb = |g: &Seg| g.bytes[i] as f64 * 8.0 / 1000.0 / g.secs; json!({"height": s.0 .1, "kbps": s.1, "peak": show.iter().map(kb).fold(0.0, f64::max).round(), "gaps": show.iter().filter(|g| g.bytes[i] == 0).count()}) }).collect();
            let v = json!({"at": ms(), "seq": p.book.seq, "last": show.last().map(|s| s.at + (s.secs * 1e3) as i64), "pieces": show.len(), "ok": q.ok, "why": q.why, "since": q.since, "sent": q.last, "dropped": q.dropped, "away": away, "waiting": posts.last().unwrap().q.lk().len(), "sizes": sizes, "break": p.book.ad.as_ref().map(|a| a.0.clone()), "guide": guide.is_some()}); let n = dir.join("packing.new"); if std::fs::write(&n, v.to_string()).is_ok() { let _ = std::fs::rename(&n, dir.join("packing.json")); }
        }
        std::thread::sleep(Duration::from_millis(5));
    }
}
#[cfg(test)]
mod tests {
    use super::*; use crate::{plan::*, rundown::*};
    fn item(id: &str, at: i64, secs: i64, ad: Option<&str>) -> Item { Item { id: id.into(), title: id.into(), path: id.into(), start: 0, frames: secs * 60, at: Some(at * 1000), ad: ad.map(Into::into), captions: None } }
    /// A film, a break of 31 s that starts in the middle of a group, and the film again.
    fn plan() -> Plan { Plan::new(Rundown { rate: (60, 1), begins: 0, repeat: false, filler: None, breaks: vec![], items: vec![item("a", 0, 63, None), item("x", 63, 31, Some("x")), item("b", 94, 300, None)] }, &Edits::default()) }
    fn go(p: &mut Packer, from: i64, to: i64) -> Vec<Done> { let pl = plan(); (from..to).filter_map(|n| { let key = n % 60 == 0 || n == 63 * 30 || n == 94 * 30; let au = Arc::new(vec![0, 0, 0, 1, if key { 0x65 } else { 0x41 }, 1, 2]); p.put(&Shot { n, start: n % 60 == 0, pics: vec![Some((key, au.clone())), Some((key, au))], sounds: vec![] }, &pl, false) }).collect() }
    fn beat() -> Beat { Beat { begins: 0, num: 60, den: 2, group: 60 } }
    #[test] fn a_break_starts_a_piece_on_its_exact_picture() {
        let mut p = Packer::new(beat(), (60, 1), vec![1080, 360], None); let first = p.book.seq; go(&mut p, 0, 4000); let b = &p.book; let out: Vec<_> = b.segs.iter().filter(|s| s.tags.iter().any(|t| t.starts_with("#EXT-X-CUE-OUT:"))).collect(); assert_eq!(out.len(), 1); assert_eq!(out[0].at, 63_000); assert!(out[0].tags.contains(&"#EXT-X-CUE-OUT:31.000".to_string()));
        let back = b.segs.iter().find(|s| s.tags.iter().any(|t| t == "#EXT-X-CUE-IN")).unwrap(); assert_eq!(back.at, 94_000); assert!(b.segs.iter().all(|s| s.secs <= PIECE + 0.05 && s.secs > 0.0)); assert!(b.segs.windows(2).all(|w| w[1].seq == w[0].seq + 1 && (w[0].at as f64 + w[0].secs * 1e3 - w[1].at as f64).abs() < 1.5)); assert_eq!(b.segs[0].seq, first); assert!(b.segs.iter().all(|s| !s.cut));
        let l = list(b, 0); assert!(l.contains("#EXT-X-TARGETDURATION:6\n")); assert_eq!(l.matches("#EXTINF").count(), LIST); assert!(l.contains("#EXT-X-CUE-OUT-CONT:ElapsedTime="));
    }
    #[test] fn started_again_it_goes_on_as_if_nothing_happened() {
        let mut p = Packer::new(beat(), (60, 1), vec![1080, 360], None); go(&mut p, 0, 1000); let book: Book = serde_json::from_value(json!(p.snap)).unwrap(); let n = book.next;
        // The encoders still have the unfinished piece, so it is made again from its beginning.
        let mut q = Packer::new(beat(), (60, 1), vec![1080, 360], Some(book)); assert_eq!(q.next(), Some(n)); go(&mut q, n / 60 * 60, 2000); assert!(q.book.segs.iter().all(|s| !s.cut)); assert!(q.book.segs.windows(2).all(|w| w[1].seq == w[0].seq + 1));
        let mut r = Packer::new(beat(), (60, 1), vec![1080, 360], Some(serde_json::from_value(json!(p.snap)).unwrap())); go(&mut r, 3000, 4000); assert_eq!(r.book.segs.iter().filter(|s| s.cut).count(), 1); assert!(list(&r.book, 0).contains("#EXT-X-DISCONTINUITY\n"));
    }
    #[test] fn a_missing_size_is_a_gap_and_the_others_go_on() { let mut p = Packer::new(beat(), (60, 1), vec![1080, 360], None); let pl = plan(); let au = Arc::new(vec![0, 0, 1, 0x65, 1]); for n in 0..600 { p.put(&Shot { n, start: n % 60 == 0, pics: vec![Some((n % 60 == 0, au.clone())), if n == 200 { None } else { Some((n % 60 == 0, au.clone())) }], sounds: vec![] }, &pl, false); } assert_eq!(list(&p.book, 0).matches("GAP").count(), 0); assert_eq!(list(&p.book, 1).matches("GAP").count(), 1); assert_eq!(codec(&[0, 0, 0, 1, 0x67, 0x64, 0, 0x28, 0xAC]).unwrap(), "avc1.640028"); }
}
