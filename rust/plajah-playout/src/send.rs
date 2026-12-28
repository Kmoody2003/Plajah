//! Sends the live feed out. It runs three seconds behind the encoders, so before a group of pictures (two seconds)
//! starts it is all there, from one encoder or the other: an encoder can die at any moment and nothing is missing.
//!
//! Every place it goes has its own line: its own program, its own queue. One that is slow, refuses or hangs is ended
//! and tried again for as long as it takes, and the others never notice.
use crate::{engine::now, feed::*, folder::*, packets::*, rtmp::{About, Rtmp}, rundown::Wall, shared::*, storage, wrap, Lk};
use serde_json::{json, Value};
use std::{collections::{BTreeMap, VecDeque}, io::{BufRead, BufReader, Write}, net::TcpStream, os::windows::{io::AsRawHandle, process::CommandExt}, path::{Path, PathBuf}, process::{Child, Command, Stdio}, sync::{atomic::{AtomicBool, AtomicU64, Ordering::SeqCst}, Arc, Condvar, Mutex}, time::Duration};
use windows::Win32::{Foundation::HANDLE, System::{JobObjects::*, Threading::*}};

const DELAY: f64 = 3.0;
type Bytes = Arc<Vec<u8>>;

// ---- what the encoders made
#[derive(Default)]
struct Source { at: u64, pics: BTreeMap<i64, (u8, Bytes)>, snds: BTreeMap<i64, Bytes> }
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

// ---- one place it goes
#[derive(Default, Clone)]
struct Told { state: &'static str, since: i64, why: String, tries: u64, kbps: f64, seen: Option<bool> }
struct Line { to: To, q: Mutex<VecDeque<(bool, Bytes, Bytes)>>, cv: Condvar, stop: AtomicBool, told: Mutex<Told>, child: Mutex<Option<Child>>, sock: Mutex<Option<TcpStream>>, about: About, moved: AtomicU64, bytes: AtomicU64, check: Mutex<Option<String>>, most: usize }
fn ms() -> i64 { (utc() * 1e3) as i64 }
impl Line {
    fn up(&self) -> bool { self.child.lk().is_some() || self.sock.lk().is_some() }
    /// `head` goes in front of the first piece of a connection.
    fn push(&self, key: bool, head: &Bytes, b: Bytes) {
        let mut q = self.q.lk(); let on = self.up();
        // Not connected: keep what is needed to start at once, no more. Connected but not keeping up: start again from now.
        if !on && key { q.clear(); } else if q.len() > self.most { q.clear(); drop(q); let on = self.told.lk().state == "on"; self.end(if on { "the connection there is too slow for this feed" } else { "it does not answer" }); return; }
        if q.is_empty() && !key && !on { return; } q.push_back((key, head.clone(), b)); self.cv.notify_all();
    }
    fn say(&self, state: &'static str, why: &str) -> bool { let mut t = self.told.lk(); let new = t.state != state; if new { t.state = state; t.since = ms(); } if !why.is_empty() || state == "on" { t.why = why.into(); } new }
    fn end(&self, why: &str) { { let mut t = self.told.lk(); t.why = why.into(); } if let Some(c) = self.child.lk().as_mut() { let _ = c.kill(); } if let Some(s) = self.sock.lk().as_ref() { let _ = s.shutdown(std::net::Shutdown::Both); } }
    /// Ended by whoever watches when nothing has moved for a while: a connection can hang without ever saying so.
    fn watch(&self) { let on = self.up(); if on && ticks().saturating_sub(self.moved.load(SeqCst)) > 12_000 { self.moved.store(ticks(), SeqCst); self.end("it stopped taking the feed"); } }
}
/// Where to connect, and where viewers will find it.
fn way(t: &To) -> Result<(String, String, Option<String>), String> {
    let key = if t.key.is_empty() { String::new() } else { unlock(&t.key).ok_or("the stream key was saved by another Windows account, enter it again")? };
    if t.kind == "plajah" {
        let (code, text) = storage::fetch(&t.url, &format!("Authorization: Bearer {key}")).map_err(|_| "Plajah cannot be reached".to_string())?; let v: Value = serde_json::from_str(&text).unwrap_or_default();
        return match (code, v["url"].as_str()) { (200, Some(u)) => Ok((u.into(), String::new(), v["check"].as_str().map(Into::into))), (401 | 403, _) => Err("Plajah refused the channel's key".into()), (c, _) => Err(v["error"].as_str().map_or(format!("Plajah answered {c}"), |e| e.chars().take(200).collect())) };
    }
    Ok((t.url.trim().into(), key, t.check.clone()))
}
/// In words, never the program's own: those have the stream key in them.
fn plain(line: &str) -> Option<&'static str> {
    let l = line.to_lowercase(); let has = |w: &[&str]| w.iter().any(|x| l.contains(x));
    if has(&["refused", "-10061"]) { Some("nobody answers at that address") } else if has(&["resolve", "no such host", "11001"]) { Some("that address cannot be found") }
    else if has(&["401", "403", "unauthor", "forbidden", "badname", "bad name", "rejected", "publish.denied", "authentication", "server error"]) { Some("it refused the stream key") }
    else if has(&["timed out", "timeout", "-138", "10060", "connection setup failure"]) { Some("it does not answer") } else if has(&["protocol not found", "invalid argument", "missing"]) { Some("that address is not right") }
    else if has(&["broken pipe", "10053", "10054", "i/o error", "end of file", "connection does not exist", "connection was broken", "reset"]) { Some(LOST) } else { None }
}
const LOST: &str = "the connection was lost";
/// The part of ffmpeg's command that says where: the feed itself is copied as it is.
fn args(url: &str) -> Vec<String> {
    let u = url.to_ascii_lowercase(); let mut v: Vec<String> = vec![]; let mut f = |s: &[&str]| v.extend(s.iter().map(|x| x.to_string()));
    if u.starts_with("srt:") || u.starts_with("rist:") { f(&["-muxdelay", "0", "-f", "mpegts", url]); }
    else if u.starts_with("udp:") || u.starts_with("rtp:") { let full = if u.contains("pkt_size") || u.starts_with("rtp:") { url.to_string() } else { format!("{url}{}pkt_size=1316", if u.contains('?') { '&' } else { '?' }) }; f(&["-muxdelay", "0", "-f", if u.starts_with("rtp:") { "rtp_mpegts" } else { "mpegts" }, &full]); }
    else { f(&["-f", "mpegts", url]); } v
}
struct Job(HANDLE); unsafe impl Send for Job {} unsafe impl Sync for Job {}
impl Job { fn new() -> Self { unsafe { let h = CreateJobObjectW(None, None).unwrap_or_default(); let mut i = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default(); i.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE; let _ = SetInformationJobObject(h, JobObjectExtendedLimitInformation, &i as *const _ as _, std::mem::size_of_val(&i) as u32); Job(h) } } }

/// An RTMP place, which we send to ourselves.
fn ours(me: &Arc<Line>, dir: &Path, url: &str, key: &str, began: u64) -> Result<(), String> {
    let sock = Mutex::new(None); let mut r = Rtmp::new(url, key, me.about, false, |s| *sock.lk() = Some(s))?; me.bytes.store(0, SeqCst); me.moved.store(ticks(), SeqCst); *me.sock.lk() = sock.lk().take();
    let (mut going, mut sent, mut was, mut at) = (false, 0u64, 0u64, ticks());
    let gone = loop {
        if me.stop.load(SeqCst) { r.bye(); break Ok(()); }
        // The clock of this kind of address runs out after 24.8 days. A second's pause of our own choosing is better.
        if ticks() - began > 20 * 86_400_000 { r.bye(); break Err("a short planned reconnect, once every 20 days".to_string()); }
        let next = { let mut q = me.q.lk(); if q.is_empty() { q = me.cv.wait_timeout(q, Duration::from_millis(200)).unwrap_or_else(|e| e.into_inner()).0; } q.pop_front() }; let Some((key, head, b)) = next else { continue }; if !going && !key { continue; } going = true;
        match r.piece(&head, &b) { Ok(n) => sent += n as u64, Err(e) => break Err(e) }
        let t = ticks(); me.moved.store(t, SeqCst); me.bytes.store(sent, SeqCst); if t - at > 1000 { let mut s = me.told.lk(); let now = (sent - was) as f64 * 8.0 / (t - at) as f64; s.kbps = if s.kbps == 0.0 { now } else { s.kbps * 0.7 + now * 0.3 }; was = sent; at = t; }
        if me.say("on", "") { log(dir, "feed", json!({"ev": "line", "name": me.to.name, "on": true})); }
    };
    *me.sock.lk() = None; let mine = me.told.lk().why.clone(); gone.map_err(|e| if mine.is_empty() { e } else { mine })
}

fn line(me: Arc<Line>, dir: PathBuf, ffmpeg: PathBuf, job: Arc<Job>, lab: bool) {
    let mut wait = 1u64; let name = me.to.name.clone(); let mut noted = false;
    while !me.stop.load(SeqCst) {
        me.say("connecting", ""); me.told.lk().tries += 1; 
        // Nothing to send yet: do not connect first and then keep them waiting for a picture.
        while me.q.lk().is_empty() && !me.stop.load(SeqCst) { std::thread::sleep(Duration::from_millis(50)); } if me.stop.load(SeqCst) { break; }
        let began = ticks();
        let gone = (|| -> Result<(), String> {
            let (url, key, check) = way(&me.to)?; *me.check.lk() = check; if url.trim().is_empty() { return Err("it has no address yet".into()); }
            if !(["rtmp://", "rtmps://", "srt://", "rist://", "udp://", "rtp://"].iter().any(|p| url.to_ascii_lowercase().starts_with(p)) || lab) { return Err("that kind of address is not supported".into()); }
            if url.to_ascii_lowercase().starts_with("rtmp") { return ours(&me, &dir, &url, &key, began); } let url = if key.is_empty() { url } else { format!("{}/{key}", url.trim_end_matches('/')) };
            let mut c = Command::new(&ffmpeg).args(["-hide_banner", "-loglevel", "warning"])/* the same times after a restart as before it */.arg("-copyts").args([ "-probesize", "2000000", "-analyzeduration", "1000000", "-f", "matroska", "-i", "pipe:0", "-map", "0:v", "-map", "0:a", "-c", "copy", "-progress", "pipe:1", "-stats_period", "1", "-y"]).args(args(&url)).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).creation_flags(0x0800_0000).spawn().map_err(|_| "the program that sends it (ffmpeg) is missing".to_string())?;
            unsafe { let _ = AssignProcessToJobObject(job.0, HANDLE(c.as_raw_handle())); }
            let (mut to, said, err) = (c.stdin.take().unwrap(), c.stdout.take().unwrap(), c.stderr.take().unwrap()); me.moved.store(ticks(), SeqCst); me.bytes.store(0, SeqCst); *me.child.lk() = Some(c);
            let m = me.clone(); let (d, n) = (dir.clone(), name.clone());
            let r = std::thread::spawn(move || { let (mut was, mut at) = (0u64, ticks()); for l in BufReader::new(said).lines().map_while(Result::ok) { let Some(x) = l.strip_prefix("total_size=").and_then(|x| x.trim().parse::<u64>().ok()) else { continue }; if x > was {
                let t = ticks(); if t - at > 500 { let mut s = m.told.lk(); let now = (x - was) as f64 * 8.0 / (t - at) as f64; s.kbps = if s.kbps == 0.0 { now } else { s.kbps * 0.7 + now * 0.3 }; } was = x; at = t; m.moved.store(t, SeqCst); m.bytes.store(x, SeqCst);
                if m.say("on", "") { log(&d, "feed", json!({"ev": "line", "name": n, "on": true})); } } } });
            let e = std::thread::spawn(move || { let mut why = None; for l in BufReader::new(err).split(b'\n').map_while(Result::ok) { let l = String::from_utf8_lossy(&l); if lab && std::env::var("PLAYOUT_SAY").is_ok() { eprintln!("{l}"); } /* the first reason is the real one, what follows only comes of it */ if let Some(w) = plain(&l) { if why.is_none() || why == Some(LOST) { why = Some(w); } } } why });
            let mut going = false;
            loop {
                if me.stop.load(SeqCst) { break; }
                let next = { let mut q = me.q.lk(); if q.is_empty() { q = me.cv.wait_timeout(q, Duration::from_millis(200)).unwrap_or_else(|e| e.into_inner()).0; } q.pop_front() };
                if let Some((key, head, b)) = next { if !going { if !key { continue; } going = true; if to.write_all(&head).is_err() { break; } } if to.write_all(&b).is_err() { break; } } else if !matches!(me.child.lk().as_mut().map(|c| c.try_wait()), Some(Ok(None))) { break; }
            }
            drop(to); let stopped = me.stop.load(SeqCst);
            // Told to stop: let it say goodbye properly, but not for long.
            let mut c = me.child.lk().take(); if let Some(c) = &mut c { for _ in 0..if stopped { 30 } else { 5 } { if !matches!(c.try_wait(), Ok(None)) { break; } std::thread::sleep(Duration::from_millis(50)); } let _ = c.kill(); let _ = c.wait(); }
            let _ = r.join(); let why = e.join().ok().flatten(); if stopped { return Ok(()); } let mine = me.told.lk().why.clone(); Err(if !mine.is_empty() { mine } else { why.unwrap_or("the connection was lost").into() })
        })();
        let Err(why) = gone else { break }; let was_on = me.told.lk().state == "on"; { let mut t = me.told.lk(); t.kbps = 0.0; t.seen = None; } me.say("waiting", &why);
        if was_on || !noted { noted = true; log(&dir, "feed", json!({"ev": "line", "name": name, "on": false, "why": why})); }
        // A line that held for a minute earns a quick return; one that keeps failing is asked less and less often.
        if ticks() - began > 60_000 { wait = 1; } for _ in 0..wait * 10 { if me.stop.load(SeqCst) { break; } std::thread::sleep(Duration::from_millis(100)); } wait = (wait * 2).min(15); me.told.lk().why.clear();
    }
    me.say("off", "");
}
/// Look at what viewers get. A list of pieces that has stopped changing is a stream nobody can watch any more.
fn look(lines: Arc<Mutex<Vec<Arc<Line>>>>) {
    let mut last: BTreeMap<String, (String, u64)> = BTreeMap::new();
    loop {
        for l in lines.lk().clone() {
            let Some(u) = l.check.lk().clone() else { continue }; if l.told.lk().state != "on" { last.remove(&l.to.id); continue; }
            let got = storage::fetch(&u, "").ok().filter(|r| r.0 == 200 && r.1.starts_with("#EXTM3U")).map(|r| r.1); let e = last.entry(l.to.id.clone()).or_insert((String::new(), ticks()));
            if let Some(t) = got { if t != e.0 { *e = (t, ticks()); l.told.lk().seen = Some(true); continue; } }
            let still = ticks().saturating_sub(e.1); if still > 25_000 { l.told.lk().seen = Some(false); } if still > 60_000 { e.1 = ticks() + 240_000; l.end("viewers were not getting it, connecting again"); }
        }
        std::thread::sleep(Duration::from_secs(6));
    }
}

struct Standby { pictures: Vec<Bytes>, sound: Bytes }
fn standby(dir: &Path, f: &Feed) -> Option<Standby> { let v: Value = read(&dir.join(format!("standby-{:016x}.json", f.config()))).ok()?; let un = |v: &Value| -> Option<Bytes> { let s = v.as_str()?; if !s.is_ascii() || s.len() % 2 != 0 { return None; } (0..s.len() / 2).map(|i| u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).ok()).collect::<Option<Vec<u8>>>().map(Arc::new) }; Some(Standby { pictures: v["pictures"].as_array()?.iter().map(un).collect::<Option<Vec<_>>>()?, sound: un(&v["sound"])? }) }

pub fn run(dir: &Path, sh: &'static Shared, lab: bool) {
    unsafe { let _ = SetPriorityClass(GetCurrentProcess(), ABOVE_NORMAL_PRIORITY_CLASS); } sh.set(SENDER_BEAT, ticks());
    let load = || read::<Feed>(&dir.join("outputs.json")); let mut feed = load().or_else(|_| read(&dir.join("outputs.last-good.json"))).unwrap_or_default(); let config = feed.config();
    let rd = rundown(&dir.join("rundown.json")).or_else(|_| rundown(&dir.join("rundown.last-good.json"))); let Ok(rd) = rd else { log(dir, "feed", json!({"ev": "fault", "why": "the live feed waits for a rundown"})); std::thread::sleep(Duration::from_secs(2)); std::process::exit(4) }; let b = Beat::new(&rd, feed.fps);
    let name = dir.to_string_lossy().to_lowercase(); let (Ok(r0), Ok(r1)) = (Packets::open(&name, 0), Packets::open(&name, 1)) else { std::process::exit(5) }; let rings = [r0, r1];
    let here = std::env::current_exe().ok().and_then(|p| p.parent().map(|p| p.join("ffmpeg.exe"))).unwrap_or_default(); let ffmpeg = feed.ffmpeg.as_ref().map(PathBuf::from).filter(|p| p.exists()).unwrap_or(here);
    let job = Arc::new(Job::new()); let lines: Arc<Mutex<Vec<Arc<Line>>>> = Arc::default(); { let l = lines.clone(); std::thread::spawn(move || look(l)); }
    let most = (8.0 / b.secs()) as usize; let sync = |f: &Feed| { let mut all = lines.lk(); all.retain(|l| { let keep = f.to.iter().any(|t| t.on && *t == l.to); if !keep { l.stop.store(true, SeqCst); l.cv.notify_all(); } keep });
        for t in f.to.iter().filter(|t| t.on) { if !all.iter().any(|l| l.to == *t) { let l = Arc::new(Line { to: t.clone(), q: Mutex::default(), cv: Condvar::new(), stop: AtomicBool::new(false), told: Mutex::default(), child: Mutex::default(), sock: Mutex::default(), about: About { w: f.size().0, h: f.size().1, fps: 1.0 / b.secs(), kbps: f.kbps() }, moved: AtomicU64::new(0), bytes: AtomicU64::new(0), check: Mutex::default(), most }); all.push(l.clone()); let (d, p, j) = (dir.to_path_buf(), ffmpeg.clone(), job.clone()); std::thread::spawn(move || line(l, d, p, j, lab)); } } };
    let mut wall = Wall::new(now(), utc()); let mut n = b.picture_at(utc() - DELAY).div_euclid(b.group) * b.group; let mut src: [Source; 2] = Default::default(); for k in 0..2 { src[k].at = rings[k].find(n / b.group); }
    let (mut on, mut head, mut spare_file, mut slow, mut was): (Option<usize>, Bytes, Option<Standby>, u64, usize) = (None, Bytes::default(), standby(dir, &feed), 0, sh.get(SOURCE) as usize & 1); let stamp = || std::fs::metadata(dir.join("outputs.json")).and_then(|m| m.modified()).ok(); let mut seen = stamp(); let (mut lost, mut covered, mut switches, mut dark) = (0u64, 0u64, 0u64, false);
    log(dir, "feed", json!({"ev": "sender"})); sync(&feed); let (began, mut held, mut patch) = (ticks(), true, None::<i64>);
    loop {
        if sh.get(STOP) == 1 { for l in lines.lk().iter() { l.stop.store(true, SeqCst); l.cv.notify_all(); } std::thread::sleep(Duration::from_millis(900)); std::process::exit(0); } let t = ticks(); sh.set(SENDER_BEAT, t);
        for k in 0..2 { while let Some(p) = rings[k].next(&mut src[k].at) { if rings[k].word(CONFIG).load(SeqCst) != config { continue; } if p.kind == PICTURE { if p.n >= n { src[k].pics.insert(p.n, (p.flags, Arc::new(p.data))); } } else if p.n >= b.block(n) - 1 { src[k].snds.insert(p.n, Arc::new(p.data)); } } }
        let at = wall.at(now(), utc()).0 - DELAY; if at - b.at(n) > 12.0 { n = b.picture_at(at).div_euclid(b.group) * b.group; log(dir, "feed", json!({"ev": "fault", "why": "the feed fell behind, going on from now"})); }
        while at >= b.at(n) {
            let key = n % b.group == 0;
            if key {
                let g = n / b.group; let w = [src[0].worth(&b, g), src[1].worth(&b, g)]; on = choose(w, was); let blank = on.is_none(); if blank && spare_file.is_none() { spare_file = standby(dir, &feed); }
                if let Some(k) = on { if k != was { switches += 1; let why = if w[was] == 0 { "one encoder stopped, the other carried on" } else { "the other encoder was in better shape" }; log(dir, "feed", json!({"ev": "swap", "why": why, "to": k})); was = k; sh.set(SOURCE, k as u64); } }
                // Just started: give the encoders a moment, so nobody is shown plain blue first.
                held &= blank && ticks() - began < 15_000;
                if blank != dark && !held { dark = blank; log(dir, "feed", json!({"ev": if blank { "fault" } else { "feed" }, "why": if blank { "no encoder has a picture, the feed shows plain blue" } else { "the feed has its picture back" }})); }
            }
            // Both encoders gone in the middle of a group: plain blue from this very picture, not a hole.
            if key { patch = None; } if let (Some(k), None) = (on, patch) { if !src[k].pics.contains_key(&n) { if spare_file.is_none() { spare_file = standby(dir, &feed); } if spare_file.is_some() { patch = Some(n); } } }
            let stand = on.is_none() || patch.is_some(); let key = key || patch == Some(n); let blue = (n - patch.unwrap_or(n.div_euclid(b.group) * b.group)) as usize;
            let pic = if stand { spare_file.as_ref().and_then(|s| s.pictures.get(blue).cloned()) } else { on.and_then(|k| src[k].pics.get(&n)).map(|p| p.1.clone()) };
            if pic.is_none() { lost += 1; } if stand { covered += 1; } if let (true, Some(p)) = (key, &pic) { if let Some(h) = wrap::head(p, feed.size(), b.secs()) { if *head != h { head = Arc::new(h); } } }
            let mut heard = vec![];
            for k in b.block(n)..b.block(n + 1) { let s = match on { Some(i) => src[i].snds.get(&k).cloned().or_else(|| spare_file.as_ref().map(|s| s.sound.clone())), None => spare_file.as_ref().map(|s| s.sound.clone()) }; if let Some(s) = s { heard.push((k * 1920, s)); } }
            if !held && (pic.is_some() || !key && !heard.is_empty()) && !head.is_empty() { let mut o = Vec::with_capacity(pic.as_ref().map_or(0, |p| p.len()) + 4096); let s: Vec<(i64, &[u8])> = heard.iter().map(|x| (x.0, &x.1[..])).collect(); wrap::piece(b.ticks(n), key, pic.as_ref().map(|p| &p[..]), &s, &mut o); let o = Arc::new(o); for l in lines.lk().iter() { l.push(key, &head, o.clone()); } }
            n += 1; for s in &mut src { while s.pics.first_key_value().is_some_and(|x| *x.0 < n) { s.pics.pop_first(); } let k = b.block(n); while s.snds.first_key_value().is_some_and(|x| *x.0 < k) { s.snds.pop_first(); } }
        }
        if t - slow > 1000 {
            slow = t; for l in lines.lk().iter() { l.watch(); }
            if stamp() != seen { std::thread::sleep(Duration::from_millis(20)); seen = stamp(); if let Ok(f) = load() { if f.config() != config || !f.active() { for l in lines.lk().iter() { l.stop.store(true, SeqCst); l.cv.notify_all(); } std::thread::sleep(Duration::from_millis(900)); std::process::exit(0); } feed = f; sync(&feed); let _ = std::fs::copy(dir.join("outputs.json"), dir.join("outputs.last-good.json")); } }
            let to: Vec<Value> = lines.lk().iter().map(|l| { let t = l.told.lk().clone(); json!({"id": l.to.id, "state": t.state, "since": t.since, "why": t.why, "tries": t.tries, "kbps": t.kbps.round(), "seen": t.seen, "bytes": l.bytes.load(SeqCst)}) }).collect();
            let v = json!({"at": ms(), "source": on, "behind_ms": (DELAY * 1e3) as i64, "lost": lost, "covered": covered, "switches": switches, "to": to}); let f = dir.join("sending.json"); let t = dir.join("sending.new"); if std::fs::write(&t, v.to_string()).is_ok() { let _ = std::fs::rename(&t, &f); }
        }
        std::thread::sleep(Duration::from_millis(3));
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
    #[test] fn a_stream_key_never_reaches_the_screen() { let l = "[rtmp @ 0] Error opening output rtmp://x/live/SECRET: Connection refused"; let w = plain(l).unwrap(); assert!(!w.contains("SECRET")); assert_eq!(plain("frame dropped"), None); }
    #[test] fn each_kind_of_address_gets_its_own_wrapping() { assert!(args("udp://239.1.1.1:5000").last().unwrap().ends_with("?pkt_size=1316")); assert!(args("srt://h:1?mode=caller").contains(&"mpegts".into())); }
}
