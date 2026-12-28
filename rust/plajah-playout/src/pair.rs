//! Two machines with the same channel. The spare one does everything the main one does, and sends nothing. When the main
//! one goes quiet, or says it is unwell, the spare one goes on air by itself. It stays there until somebody hands the
//! channel back, or until it fails in turn: every change of machine is a small bump for viewers, so there is never one
//! more than needed.
//!
//! They talk over the house network. The key never travels: every question and answer is signed with it.
use crate::{feed::*, folder::*, shared::*, storage};
use serde_json::{json, Value};
use std::{io::{Read, Write}, net::{TcpListener, TcpStream, ToSocketAddrs}, path::Path, sync::{atomic::{AtomicU64, Ordering::SeqCst}, Arc}, time::Duration};

const QUIET: u64 = 8000; pub const PORT: u16 = 4798;
fn sign(key: &str, what: &[u8]) -> String { use windows::Win32::Security::Cryptography::*; let mut o = [0u8; 32]; unsafe { let _ = BCryptHash(BCRYPT_HMAC_SHA256_ALG_HANDLE, Some(key.as_bytes()), what, &mut o); } o.iter().map(|b| format!("{b:02x}")).collect() }
fn same(a: &str, b: &str) -> bool { a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0, |x, (a, b)| x | (a ^ b)) == 0 }

/// When the spare one takes over, and when it lets go.
#[derive(Default)] pub struct Spare { pub on: bool, good: Option<u64> }
impl Spare {
    /// `main`: None: no answer; else whether it says it is on air and well. `watched`: viewers are getting the channel. `back`: hand it back.
    pub fn step(&mut self, t: u64, main: Option<bool>, watched: bool, back: bool, me: bool) -> bool {
        let g = self.good.get_or_insert(t);
        if self.on { if back && main.is_some() { self.on = false; *g = t; } return self.on; }
        // No answer can also mean that only the cable between the two is out. If viewers still get it, it is on air.
        if main == Some(true) || main.is_none() && watched { *g = t; } if me && t.saturating_sub(*g) > QUIET { self.on = true; } self.on
    }
}
/// And the main one: it starts by itself, unless the spare one says it is on air.
#[derive(Default)] pub struct Main { began: Option<u64>, other: Option<u64> }
impl Main { pub fn heard(&mut self, t: u64, on: bool) { self.other = on.then_some(t); }
    pub fn hold(&mut self, t: u64) -> bool { let b = *self.began.get_or_insert(t); if let Some(o) = self.other { if t.saturating_sub(o) < QUIET { return true; } } t.saturating_sub(b) < 4000 } }

/// Something here is ready to be sent.
fn ready(sh: &Shared) -> bool { let t = ticks(); (OUT..OUT + 2).any(|k| sh.slot(k, READY).load(SeqCst) == 1 && t.saturating_sub(sh.slot(k, BEAT).load(SeqCst)) < 2500) }
fn sending(sh: &Shared) -> bool { ready(sh) && sh.get(HOLD) == 0 && ticks().saturating_sub(sh.get(SENDER_BEAT)) < 5000 }
fn text(p: &Path) -> String { std::fs::read_to_string(p).unwrap_or_default() }
fn print(s: &str) -> String { format!("{:x}", hash(s)) }

pub fn run(dir: &Path, sh: &'static Shared) -> ! {
    sh.set(PAIR_BEAT, ticks()); let load = || read::<Feed>(&dir.join("outputs.json")).or_else(|_| read(&dir.join("outputs.last-good.json"))).unwrap_or_default(); let feed = load(); let Some(p) = feed.pair.clone().filter(|p| p.on) else { sh.set(HOLD, 0); std::process::exit(0) };
    let key = unlock(&p.key).unwrap_or_default(); if key.len() < 16 { sh.set(HOLD, 0); log(dir, "pair", json!({"ev": "fault", "why": "the two machines are not paired"})); std::thread::sleep(Duration::from_secs(5)); std::process::exit(4) }
    let stay = |last: &mut u64| { sh.set(PAIR_BEAT, ticks()); if sh.get(STOP) == 1 { std::process::exit(0); } if ticks() - *last > 1000 { *last = ticks(); if load().pair != Some(p.clone()) { std::process::exit(0); } } }; let mut last = ticks();
    let note = |v: Value| { let _ = put(&dir.join("pair.json"), v.to_string().as_bytes()); };
    if !p.spare {
        let port = if p.port == 0 { PORT } else { p.port }; let Ok(l) = TcpListener::bind(("0.0.0.0", port)) else { sh.set(HOLD, 0); log(dir, "pair", json!({"ev": "fault", "why": "the other machine cannot be let in: that port is taken"})); std::thread::sleep(Duration::from_secs(10)); std::process::exit(5) };
        // Held first: is the spare one on air? A moment is enough to hear from it. Started again in the middle of the day it changes nothing.
        let fresh = !sending(sh); if fresh { sh.set(HOLD, 1); } let said = Arc::new((AtomicU64::new(0), AtomicU64::new(0))); { let (s, d, k) = (said.clone(), dir.to_path_buf(), key.clone()); std::thread::spawn(move || for c in l.incoming().flatten() { let (s, d, k) = (s.clone(), d.clone(), k.clone()); std::thread::spawn(move || { let _ = answer(c, &d, sh, &k, &s); }); }); }
        let mut m = Main { began: if fresh { None } else { Some(0) }, other: None }; let (mut seen, mut was, mut slow) = (0, 2u64, 0u64);
        loop {
            stay(&mut last); let t = ticks(); let h = said.0.load(SeqCst); if h != seen { seen = h; m.heard(t, said.1.load(SeqCst) == 1); } let hold = m.hold(t) as u64; if hold != was { if was != 2 || hold == 0 { log(dir, "pair", json!({"ev": "machine", "on": hold == 0, "spare": false})); } was = hold; } sh.set(HOLD, hold);
            if t - slow > 1000 { slow = t; note(json!({"at": utc_ms(), "spare": false, "on": hold == 0, "other": seen != 0 && t.saturating_sub(seen) < 5000, "port": port})); } std::thread::sleep(Duration::from_millis(100));
        }
    }
    // The spare one. Held until it has a reason not to be; only this helper starting again in the middle of its turn goes on.
    let mut s = Spare { on: sending(sh) && read::<Value>(&dir.join("pair.json")).is_ok_and(|v| v["spare"] == true && v["on"] == true && utc_ms() - v["at"].as_i64().unwrap_or(0) < 15_000), good: None }; if !s.on { sh.set(HOLD, 1); } let (mut rd, mut ed, mut pc) = (String::new(), String::new(), String::new()); let (mut heard, mut moved, mut list, mut slow) = (0u64, 0u64, String::new(), 0u64); let public: Option<String> = feed.pack.as_ref().filter(|x| x.on && storage::web(&x.public)).map(|x| x.public.clone()).or_else(|| feed.to.iter().find_map(|t| t.check.clone())); let mut why = String::new();
    loop {
        stay(&mut last); let t = ticks();
        let main = match ask(&p.with, &key, s.on, &[&rd, &ed, &pc]) {
            Ok(v) => { heard = t; why.clear();
                // Everything that is decided over there is known over here, whatever happens next.
                if let Some(x) = v["rundown"].as_str() { if take_rundown(dir, x) { rd = print(x); } } if let Some(x) = v["edits"].as_str() { if x.is_empty() || put(&dir.join("edits.json"), x.as_bytes()).is_ok() { if x.is_empty() { let _ = std::fs::remove_file(dir.join("edits.json")); } ed = print(x); sh.at(EDITS).fetch_add(1, SeqCst); } } if let Some(x) = v["pieces"].as_str() { if !s.on && put(&dir.join("pieces-other.json"), x.as_bytes()).is_ok() { pc = print(x); } } Some(v["good"] == true) }
            Err(e) => { why = e; None }
        };
        // Look at what viewers get only when it matters.
        if main.is_none() && !s.on && t - heard > 1500 { if let Some(u) = &public { if let Ok((200, x)) = storage::fetch(u, "") { if !list.is_empty() && x != list { moved = ticks(); } list = x; } } }
        let was = s.on; let on = s.step(ticks(), main, moved != 0 && ticks() - moved < 12_000, sh.get(HAND) == 1, ready(sh)); if main.is_some() || !on { sh.set(HAND, 0); }
        if on != was { log(dir, "pair", json!({"ev": "machine", "on": on, "spare": true, "why": if on { if main.is_none() { "the main machine does not answer" } else { "the main machine is not well" } } else { "handed back" }})); } sh.set(HOLD, !on as u64);
        if t - slow > 1000 || on != was { slow = t; note(json!({"at": utc_ms(), "spare": true, "on": on, "other": main.is_some(), "good": main, "ready": ready(sh), "why": why})); } std::thread::sleep(Duration::from_millis(400));
    }
}
fn utc_ms() -> i64 { (utc() * 1e3) as i64 }
/// The main one's list, with the films where they are on this machine.
fn take_rundown(dir: &Path, x: &str) -> bool {
    let Ok(mut v) = serde_json::from_str::<Value>(x) else { return false }; let disk = read::<Value>(&dir.join("storage.json")).ok().and_then(|s| s["disk"].as_str().map(Into::into)).unwrap_or(dir.to_path_buf()); let mine: Vec<std::path::PathBuf> = vec![disk, dir.to_path_buf()];
    let fix = |p: &mut Value| { if let Some(s) = p.as_str().map(String::from) { if !Path::new(&s).exists() { if let Some(n) = s.rsplit(['/', '\\']).next() { if let Some(f) = mine.iter().map(|d| d.join(n)).find(|f| f.exists()) { *p = json!(f.to_string_lossy()); } } } } };
    fix(&mut v["filler"]); if let Some(a) = v["items"].as_array_mut() { for i in a { fix(&mut i["path"]); } } if v["filler"].is_null() { v.as_object_mut().map(|o| o.remove("filler")); }
    if serde_json::from_value::<crate::rundown::Rundown>(v.clone()).ok().is_none_or(|r| r.check().is_err()) { return false; } let b = v.to_string(); let f = dir.join("rundown.json"); text(&f) == b || put(&f, b.as_bytes()).is_ok()
}
fn random() -> String { use windows::Win32::Security::Cryptography::*; let mut b = [0u8; 16]; unsafe { let _ = BCryptGenRandom(None, &mut b, BCRYPT_USE_SYSTEM_PREFERRED_RNG); } b.iter().map(|x| format!("{x:02x}")).collect() }
fn hear(c: &mut TcpStream, most: usize) -> std::io::Result<Vec<u8>> { let mut l = [0u8; 4]; c.read_exact(&mut l)?; let n = u32::from_be_bytes(l) as usize; if n > most { return Err(std::io::ErrorKind::InvalidData.into()); } let mut b = vec![0; n]; c.read_exact(&mut b)?; Ok(b) }
fn tell(c: &mut TcpStream, b: &[u8]) -> std::io::Result<()> { c.write_all(&(b.len() as u32).to_be_bytes())?; c.write_all(b)?; c.flush() }
fn ask(to: &str, key: &str, on: bool, have: &[&str]) -> Result<Value, String> {
    let a = to.trim().trim_start_matches("http://").trim_end_matches('/'); let a = if a.contains(':') { a.to_string() } else { format!("{a}:{PORT}") }; let far = |_| "the main machine does not answer".to_string();
    let addr = a.to_socket_addrs().ok().and_then(|mut x| x.next()).ok_or("the main machine cannot be found")?; let mut c = TcpStream::connect_timeout(&addr, Duration::from_millis(1500)).map_err(far)?; let _ = c.set_read_timeout(Some(Duration::from_secs(2))); let _ = c.set_write_timeout(Some(Duration::from_secs(2)));
    // It gives us a number nobody has used before, so an old question is worth nothing; ours does the same for its answer.
    let once = String::from_utf8(hear(&mut c, 64).map_err(far)?).map_err(|_| "the main machine does not answer".to_string())?; let n = random(); let q = json!({"n": n, "on": on, "have": have}).to_string(); tell(&mut c, sign(key, format!("ask|{once}|{q}").as_bytes()).as_bytes()).map_err(far)?; tell(&mut c, q.as_bytes()).map_err(far)?;
    let s = hear(&mut c, 64).map_err(|_| "the two machines do not have the same key".to_string())?; let b = hear(&mut c, 32 << 20).map_err(far)?; let mut w = format!("say|{n}|").into_bytes(); w.extend(&b); if !same(&sign(key, &w), &String::from_utf8_lossy(&s)) { return Err("the two machines do not have the same key".into()); } serde_json::from_slice(&b).map_err(|_| "the main machine gave a strange answer".into())
}
fn answer(mut c: TcpStream, dir: &Path, sh: &'static Shared, key: &str, said: &(AtomicU64, AtomicU64)) -> std::io::Result<()> {
    c.set_read_timeout(Some(Duration::from_secs(2)))?; c.set_write_timeout(Some(Duration::from_secs(4)))?; let once = random(); tell(&mut c, once.as_bytes())?; let s = hear(&mut c, 64)?; let q = hear(&mut c, 4096)?; let mut w = format!("ask|{once}|").into_bytes(); w.extend(&q); if !same(&sign(key, &w), &String::from_utf8_lossy(&s)) { return Ok(()); }
    let v: Value = serde_json::from_slice(&q).unwrap_or_default(); let have = |i: usize| v["have"][i].as_str().unwrap_or("").to_string(); said.1.store((v["on"] == true) as u64, SeqCst); said.0.store(ticks().max(1), SeqCst);
    let mut o = json!({"good": sending(sh)}); for (i, (k, f)) in [("rundown", "rundown.json"), ("edits", "edits.json"), ("pieces", "pieces.json")].into_iter().enumerate() { let t = text(&dir.join(f)); if print(&t) != have(i) && (k == "edits" || !t.is_empty()) { o[k] = json!(t); } }
    let b = o.to_string().into_bytes(); let mut w = format!("say|{}|", v["n"].as_str().unwrap_or("")).into_bytes(); w.extend(&b); tell(&mut c, sign(key, &w).as_bytes())?; tell(&mut c, &b)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn the_spare_one_waits_takes_over_and_stays() {
        let mut s = Spare::default(); for t in (0..60_000).step_by(500) { assert!(!s.step(t, Some(true), false, false, true)); } assert!(!s.step(67_000, None, false, false, true)); assert!(s.step(68_100, None, false, false, true));
        // The main one is back: nothing changes until somebody says so.
        assert!(s.step(90_000, Some(false), false, false, true)); assert!(!s.step(90_500, Some(false), false, true, true)); assert!(!s.step(91_000, Some(true), false, false, true));
        let mut s = Spare::default(); for t in (0..60_000).step_by(500) { assert!(!s.step(t, None, true, false, true), "only the cable between them is out"); } let mut s = Spare::default(); s.step(0, None, false, false, false); assert!(!s.step(60_000, None, false, false, false), "it has nothing to send itself");
        let mut s = Spare::default(); s.step(0, Some(false), true, false, true); assert!(s.step(9000, Some(false), true, false, true), "it answers, but is not well");
    }
    #[test] fn the_main_one_starts_alone_but_never_beside_the_spare_one() {
        let mut m = Main::default(); assert!(m.hold(0)); assert!(m.hold(3900)); assert!(!m.hold(4100)); let mut m = Main::default(); m.hold(0); m.heard(1000, true); assert!(m.hold(5000)); m.heard(6000, true); assert!(m.hold(13_900)); assert!(!m.hold(14_100), "the spare one died in turn");
        m.heard(15_000, true); assert!(m.hold(15_001)); m.heard(15_500, false); assert!(!m.hold(15_501));
    }
    #[test] fn signatures_are_the_usual_ones() { assert_eq!(sign("key", b"The quick brown fox jumps over the lazy dog"), "f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8"); }
}
