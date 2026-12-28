//! Sends the live feed out. It runs three seconds behind the encoders, so before a group of pictures (two seconds)
//! starts it is all there, from one encoder or the other: an encoder can die at any moment and nothing is missing.
//!
//! Every place it goes has its own line: its own program, its own queue. One that is slow, refuses or hangs is ended
//! and tried again for as long as it takes, and the others never notice.
use crate::{cue::{Follow, Teller}, feed::*, folder::*, rtmp::{About, Rtmp}, shared::*, storage, tape::{Bytes, Tape, DELAY}, ts::Even, wrap, Lk};
use serde_json::{json, Value};
use std::{collections::{BTreeMap, VecDeque}, io::{BufRead, BufReader, Write}, net::{Ipv4Addr, TcpStream, UdpSocket}, os::windows::{io::AsRawHandle, process::CommandExt}, path::{Path, PathBuf}, process::{Child, Command, Stdio}, sync::{atomic::{AtomicBool, AtomicU64, Ordering::SeqCst}, Arc, Condvar, Mutex}, time::Duration};
use windows::Win32::{Foundation::HANDLE, System::{JobObjects::*, Threading::*}};

// ---- one place it goes
#[derive(Default, Clone)]
struct Told { state: &'static str, since: i64, why: String, tries: u64, kbps: f64, seen: Option<bool> }
struct Line { to: To, q: Mutex<VecDeque<(bool, Bytes, Bytes)>>, cv: Condvar, stop: AtomicBool, told: Mutex<Told>, child: Mutex<Option<Child>>, sock: Mutex<Option<TcpStream>>, about: About, moved: AtomicU64, bytes: AtomicU64, check: Mutex<Option<String>>, most: usize, period: f64, /// Sent to without anybody answering.
    open: AtomicBool }
fn ms() -> i64 { (utc() * 1e3) as i64 }
impl Line {
    fn up(&self) -> bool { self.open.load(SeqCst) || self.child.lk().is_some() || self.sock.lk().is_some() }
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
/// Kinds of address that take the channel as one even transport stream, with the ad breaks marked in it (ts.rs).
fn even(url: &str) -> bool { let u = url.trim().to_ascii_lowercase(); ["srt:", "rist:", "udp:", "rtp:"].iter().any(|p| u.starts_with(p)) }
/// "udp://239.1.1.1:5000?ttl=4&localaddr=10.0.0.5": where to, how far it may travel, which network card.
fn spot(url: &str) -> Option<(String, u32, Ipv4Addr)> { let r = url.trim().split_once("://")?.1.trim_start_matches('@'); let (to, q) = r.split_once('?').unwrap_or((r, "")); let get = |k: &str| q.split('&').find_map(|x| x.strip_prefix(k)?.strip_prefix('=')); let to = to.trim_end_matches('/'); to.rsplit_once(':')?.1.parse::<u16>().ok()?; Some((to.into(), get("ttl").and_then(|x| x.parse().ok()).unwrap_or(16), get("localaddr").and_then(|x| x.parse().ok()).unwrap_or(Ipv4Addr::UNSPECIFIED))) }
/// A place on the network that is simply sent to, packet by packet, evenly: cable headends, multiplexers, TVs on the house network.
fn network(me: &Arc<Line>, dir: &Path, url: &str) -> Result<(), String> {
    use std::net::{SocketAddr, ToSocketAddrs}; let (to, ttl, from) = spot(url).ok_or("that address is not right")?; let to: SocketAddr = to.to_socket_addrs().ok().and_then(|mut a| a.find(|a| a.is_ipv4())).ok_or("that address cannot be found")?; let s = UdpSocket::bind((from, 0)).map_err(|_| "this computer has no such network card")?; if to.ip().is_multicast() { let _ = s.set_multicast_ttl_v4(ttl); } else { let _ = s.set_ttl(ttl.max(64)); }
    let rtp = url.trim().to_ascii_lowercase().starts_with("rtp"); let mut seq = ticks() as u16; let ssrc = (hash(&me.to.id) as u32).to_be_bytes(); let (mut going, mut sent, mut was, mut at, mut due, mut stamp) = (false, 0u64, 0u64, ticks(), 0.0f64, 0u32); me.moved.store(ticks(), SeqCst); let mut bad = 0u32;
    loop {
        if me.stop.load(SeqCst) { return Ok(()); }
        let next = { let mut q = me.q.lk(); if q.is_empty() { q = me.cv.wait_timeout(q, Duration::from_millis(200)).unwrap_or_else(|e| e.into_inner()).0; } q.pop_front() }; let Some((key, _, b)) = next else { continue }; if !going && !key { continue; } going = true;
        let t = crate::engine::now(); if (due - t).abs() > 1.0 { due = t; } let n = b.len().div_ceil(1316).max(1);
        for (i, c) in b.chunks(1316).enumerate() {
            let w = due + me.period * i as f64 / n as f64 - crate::engine::now(); if w > 0.0015 { std::thread::sleep(Duration::from_secs_f64(w)); }
            let r = if rtp { let mut p = Vec::with_capacity(1328); p.extend([0x80, 33]); p.extend(seq.to_be_bytes()); p.extend(stamp.wrapping_add((me.period * 90_000.0 * i as f64 / n as f64) as u32).to_be_bytes()); p.extend(ssrc); p.extend(c); seq = seq.wrapping_add(1); s.send_to(&p, to) } else { s.send_to(c, to) };
            // Nobody listening there yet comes back as an error on the next packet. That is their business.
            match r { Ok(_) => { bad = 0; sent += c.len() as u64; } Err(e) if e.kind() == std::io::ErrorKind::ConnectionReset => {} Err(_) => { bad += 1; if bad > 200 { return Err("this computer's network does not carry it".into()); } } }
        }
        due += me.period; stamp = stamp.wrapping_add((me.period * 90_000.0).round() as u32); let t = ticks(); me.moved.store(t, SeqCst); me.bytes.store(sent, SeqCst); if t - at > 1000 { let mut s = me.told.lk(); let now = (sent - was) as f64 * 8.0 / (t - at) as f64; s.kbps = if s.kbps == 0.0 { now } else { s.kbps * 0.7 + now * 0.3 }; was = sent; at = t; }
        if me.say("on", "") { log(dir, "feed", json!({"ev": "line", "name": me.to.name, "on": true})); }
    }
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
            if url.to_ascii_lowercase().starts_with("rtmp") { return ours(&me, &dir, &url, &key, began); } if url.to_ascii_lowercase().starts_with("udp:") || url.to_ascii_lowercase().starts_with("rtp:") { me.open.store(true, SeqCst); let r = network(&me, &dir, &url); me.open.store(false, SeqCst); return r; } let url = if key.is_empty() { url } else { format!("{}/{key}", url.trim_end_matches('/')) };
            let mut c = Command::new(&ffmpeg).args(["-hide_banner", "-loglevel", "warning"])/* It only carries the bytes: the stream is finished, and has things in it that ffmpeg would leave out. */.args(["-f", "data", "-raw_packet_size", "1316", "-i", "pipe:0", "-map", "0", "-c", "copy", "-progress", "pipe:1", "-stats_period", "1", "-flush_packets", "0", "-f", "data", "-y", &url]).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).creation_flags(0x0800_0000).spawn().map_err(|_| "the program that sends it (ffmpeg) is missing".to_string())?;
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
                if let Some((key, head, b)) = next { if !going { if !key { continue; } going = true; if !even(&url) && to.write_all(&head).is_err() { break; } } if to.write_all(&b).is_err() { break; } } else if !matches!(me.child.lk().as_mut().map(|c| c.try_wait()), Some(Ok(None))) { break; }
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

pub fn run(dir: &Path, sh: &'static Shared, lab: bool) {
    unsafe { let _ = SetPriorityClass(GetCurrentProcess(), ABOVE_NORMAL_PRIORITY_CLASS); } sh.set(SENDER_BEAT, ticks());
    let load = || read::<Feed>(&dir.join("outputs.json")); let mut feed = load().or_else(|_| read(&dir.join("outputs.last-good.json"))).unwrap_or_default(); let config = feed.config();
    let rd = rundown(&dir.join("rundown.json")).or_else(|_| rundown(&dir.join("rundown.last-good.json"))); let Ok(rd) = rd else { log(dir, "feed", json!({"ev": "fault", "why": "the live feed waits for a rundown"})); std::thread::sleep(Duration::from_secs(2)); std::process::exit(4) }; 
    let Some(mut tape) = Tape::open(dir, sh, &feed, &rd, None, true) else { std::process::exit(5) }; let b = tape.b; let Some(mut follow) = Follow::new(dir, sh) else { std::process::exit(4) }; let (mut even_, mut teller) = (Even::new(feed.kbps()), Teller::default());
    let here = std::env::current_exe().ok().and_then(|p| p.parent().map(|p| p.join("ffmpeg.exe"))).unwrap_or_default(); let ffmpeg = feed.ffmpeg.as_ref().map(PathBuf::from).filter(|p| p.exists()).unwrap_or(here);
    let job = Arc::new(Job::new()); let lines: Arc<Mutex<Vec<Arc<Line>>>> = Arc::default(); { let l = lines.clone(); std::thread::spawn(move || look(l)); }
    let most = (8.0 / b.secs()) as usize; let sync = |f: &Feed| { let mut all = lines.lk(); all.retain(|l| { let keep = f.to.iter().any(|t| t.on && *t == l.to); if !keep { l.stop.store(true, SeqCst); l.cv.notify_all(); } keep });
        for t in f.to.iter().filter(|t| t.on) { if !all.iter().any(|l| l.to == *t) { let l = Arc::new(Line { to: t.clone(), q: Mutex::default(), cv: Condvar::new(), stop: AtomicBool::new(false), told: Mutex::default(), child: Mutex::default(), sock: Mutex::default(), about: About { w: f.size().0, h: f.size().1, fps: 1.0 / b.secs(), kbps: f.kbps() }, moved: AtomicU64::new(0), bytes: AtomicU64::new(0), check: Mutex::default(), most, period: b.secs(), open: AtomicBool::new(false) }); all.push(l.clone()); let (d, p, j) = (dir.to_path_buf(), ffmpeg.clone(), job.clone()); std::thread::spawn(move || line(l, d, p, j, lab)); } } };
    let mut head = Bytes::default(); let mut slow = 0u64; let stamp = || std::fs::metadata(dir.join("outputs.json")).and_then(|m| m.modified()).ok(); let mut seen = stamp(); let none = |f: &Feed| Feed { to: vec![], ..f.clone() }; let mut held = sh.get(HOLD) == 1;
    log(dir, "feed", json!({"ev": "sender"})); sync(&if held { none(&feed) } else { feed.clone() });
    loop {
        if sh.get(STOP) == 1 { for l in lines.lk().iter() { l.stop.store(true, SeqCst); l.cv.notify_all(); } std::thread::sleep(Duration::from_millis(900)); std::process::exit(0); } let t = ticks(); sh.set(SENDER_BEAT, t); if follow.fresh() { teller.again(); }
        // The other machine is on air: everything here runs, and nothing leaves.
        if (sh.get(HOLD) == 1) != held { held = !held; sync(&if held { none(&feed) } else { feed.clone() }); }
        while let Some((s, _)) = tape.next() {
            let n = s.n; let pic = s.pics[0].as_ref(); let key = s.start || pic.is_some_and(|p| p.0); if let (true, Some(p)) = (key, pic) { if let Some(h) = wrap::head(&p.1, feed.size(), b.secs()) { if *head != h { head = Arc::new(h); } } }
            let heard: Vec<(i64, &[u8])> = s.sounds.iter().map(|x| (x.0, &x.1[..])).collect(); let cues = teller.say(&follow.plan, &b, n, even_.mux.hold);
            let mut flat = Vec::with_capacity(65_536); even_.go(b.ticks(n), b.ticks(n + 1), pic.map(|p| (p.0, &p.1[..])), &heard, &cues, &mut flat); let flat = Arc::new(flat);
            let o = if (pic.is_some() || !key && !heard.is_empty()) && !head.is_empty() { let mut o = Vec::with_capacity(pic.map_or(0, |p| p.1.len()) + 4096); wrap::piece(b.ticks(n), key, pic.map(|p| &p.1[..]), &heard, &mut o); Some(Arc::new(o)) } else { None };
            for l in lines.lk().iter() { if l.to.kind != "plajah" && even(&l.to.url) { l.push(key, &head, flat.clone()); } else if let Some(o) = &o { l.push(key, &head, o.clone()); } }
        }
        if t - slow > 1000 {
            slow = t; for l in lines.lk().iter() { l.watch(); }
            if stamp() != seen { std::thread::sleep(Duration::from_millis(20)); seen = stamp(); if let Ok(f) = load() { if f.config() != config || !f.active() { for l in lines.lk().iter() { l.stop.store(true, SeqCst); l.cv.notify_all(); } std::thread::sleep(Duration::from_millis(900)); std::process::exit(0); } feed = f; sync(&if held { none(&feed) } else { feed.clone() }); let _ = std::fs::copy(dir.join("outputs.json"), dir.join("outputs.last-good.json")); } }
            let to: Vec<Value> = lines.lk().iter().map(|l| { let t = l.told.lk().clone(); json!({"id": l.to.id, "state": t.state, "since": t.since, "why": t.why, "tries": t.tries, "kbps": t.kbps.round(), "seen": t.seen, "bytes": l.bytes.load(SeqCst)}) }).collect();
            let v = json!({"at": ms(), "source": tape.on, "held": held, "behind_ms": (DELAY * 1e3) as i64, "lost": tape.lost, "covered": tape.covered, "switches": tape.switches, "to": to}); let f = dir.join("sending.json"); let t = dir.join("sending.new"); if std::fs::write(&t, v.to_string()).is_ok() { let _ = std::fs::rename(&t, &f); }
        }
        std::thread::sleep(Duration::from_millis(3));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn a_stream_key_never_reaches_the_screen() { let l = "[rtmp @ 0] Error opening output rtmp://x/live/SECRET: Connection refused"; let w = plain(l).unwrap(); assert!(!w.contains("SECRET")); assert_eq!(plain("frame dropped"), None); }
    #[test] fn each_kind_of_address_is_read() { assert!(even("srt://h:1?mode=caller") && even("UDP://1.2.3.4:5") && !even("rtmps://x/y")); assert_eq!(spot("udp://@239.1.1.1:5000?ttl=4&localaddr=10.0.0.5&pkt_size=1316").unwrap(), ("239.1.1.1:5000".into(), 4, "10.0.0.5".parse().unwrap())); assert_eq!(spot("rtp://h:7/").unwrap().0, "h:7"); assert!(spot("udp://h").is_none()); }
}
