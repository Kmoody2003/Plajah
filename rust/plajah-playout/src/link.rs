//! The control link: what the control room talks to. A process of its own, at low priority, that only reads the
//! players' numbers and writes the operator's changes to a file. It can hang, crash or be ended and nothing on
//! air notices; the watchdog starts another.
//!
//! It listens on this computer only. Every request needs the key in link.json, and web pages other than ours are
//! turned away.
use crate::{clip::{Clip, Gpu}, engine::card_at, feed::{lock, Feed, To}, folder::*, plan::{Act, Edit, Edits, Plan, Show}, rundown::{Item, Rundown, FOREVER}, shared::*, Lk};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{collections::HashMap, io::{Read, Seek, Write}, net::{TcpListener, TcpStream}, path::{Path, PathBuf}, sync::{atomic::{AtomicUsize, Ordering::SeqCst}, Arc, Mutex}, time::{Duration, SystemTime}};

/// An act on what is on air waits this long: both players have the next picture up by then, and it can still be called off.
const LEAD_MS: i64 = 3000;
const SOON_MS: i64 = 400;
const H: i64 = 3_600_000;

#[derive(Clone, Default)]
struct Check { stamp: Option<(SystemTime, u64)>, why: Option<&'static str>, seconds: f64, thumb: Option<Arc<Vec<u8>>>, at: u64 }
#[derive(Clone, Deserialize)]
struct Media { path: String, #[serde(default)] seconds: Option<f64>, #[serde(default)] title: Option<String>, /// It can be brought in from storage: an address, or a name in our own object storage.
    #[serde(default)] from: Option<String>, #[serde(default)] key: Option<String> }
impl Media { fn stored(&self) -> bool { self.from.is_some() || self.key.is_some() } }
#[derive(Clone, serde::Serialize, Deserialize)]
struct Before { edits: Vec<Edit>, #[serde(rename = "do")] act: String, #[serde(default)] title: String, at: i64 }
struct Desk { plan: Arc<Plan>, edits: Edits, undo: Vec<Before>, seen: (Option<SystemTime>, Option<SystemTime>), broken: Option<String> }

struct Link { dir: PathBuf, sh: &'static Shared, name: String, hz: f64, at: (i32, i32), key: String, origins: Vec<String>, desk: Mutex<Desk>, checks: Mutex<HashMap<String, Check>>, pic: Option<Shared>, busy: AtomicUsize, sound: bool, screen: bool }

#[derive(Deserialize)]
struct Ask { #[serde(rename = "do")] what: String, #[serde(default)] to: Option<String>, /// One file, or several to follow each other.
    #[serde(default)] media: Vec<String>, #[serde(default)] after: Option<String>, #[serde(default)] now: bool, #[serde(default)] ids: Vec<String>, #[serde(default)] rev: Option<u64>, #[serde(default)] dry: bool, #[serde(default)] by: String }

fn stamp(p: &Path) -> Option<SystemTime> { std::fs::metadata(p).and_then(|m| m.modified()).ok() }
fn ms(p: &Plan, f: i64) -> Option<i64> { (f.abs() < FOREVER).then(|| p.time_of(f) / 1000) }
fn name_of(id: &str) -> String { let mut s = String::new(); let mut up = true; for c in id.chars() { if c == '_' || c == '-' { s.push(' '); up = true; } else { if up { s.extend(c.to_uppercase()); } else { s.push(c); } up = false; } } s }

pub struct Settings { pub port: u16, pub name: String, pub hz: f64, pub at: (i32, i32), pub origins: Vec<String>, pub sound: bool, pub screen: bool }
pub fn run(dir: &Path, sh: &'static Shared, o: Settings) {
    // The key stays the same through restarts, so an open control room carries on.
    let old: Value = read(&dir.join("link.json")).unwrap_or_default();
    let key = old["key"].as_str().filter(|k| k.len() == 48).map(Into::into).unwrap_or_else(|| { let mut b = [0u8; 24]; random(&mut b); b.iter().map(|x| format!("{x:02x}")).collect::<String>() });
    let Some(l) = (o.port..o.port.saturating_add(20)).find_map(|p| TcpListener::bind(("127.0.0.1", p)).ok()) else { log(dir, "link", json!({"ev": "fault", "why": "no free port for the control room"})); std::process::exit(9) };
    let port = l.local_addr().map_or(0, |a| a.port());
    let _ = put(&dir.join("link.json"), json!({"port": port, "key": key}).to_string().as_bytes());
    let rd = rundown(&dir.join("rundown.json")).or_else(|_| rundown(&dir.join("rundown.last-good.json"))).unwrap_or(Rundown { rate: (60, 1), begins: 0, repeat: false, filler: None, items: vec![], breaks: vec![] });
    let me = Arc::new(Link { dir: dir.into(), sh, name: o.name, hz: o.hz, at: o.at, key, origins: o.origins, desk: Mutex::new(Desk { plan: Arc::new(Plan::new(rd, &Edits::default())), edits: Edits::default(), undo: read(&dir.join("undo.json")).unwrap_or_default(), seen: (None, None), broken: None }), checks: Mutex::default(), pic: Shared::picture(&dir.to_string_lossy().to_lowercase()).ok(), busy: AtomicUsize::new(0), sound: o.sound, screen: o.screen });
    sh.set(LINK_BEAT, ticks()); log(dir, "link", json!({"ev": "link", "port": port}));
    { let m = me.clone(); std::thread::spawn(move || m.check_files()); }
    { let m = me.clone(); std::thread::spawn(move || loop { if m.sh.get(STOP) == 1 { std::process::exit(0); } m.keep(); m.sh.set(LINK_BEAT, ticks()); std::thread::sleep(Duration::from_millis(250)); }); }
    for c in l.incoming().flatten() {
        if me.busy.fetch_add(1, SeqCst) > 32 { me.busy.fetch_sub(1, SeqCst); continue; }
        let m = me.clone(); std::thread::spawn(move || { let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| { let _ = m.serve(c); })); m.busy.fetch_sub(1, SeqCst); });
    }
}
pub(crate) fn random(b: &mut [u8]) { use windows::Win32::Security::Cryptography::*; unsafe { let _ = BCryptGenRandom(None, b, BCRYPT_USE_SYSTEM_PREFERRED_RNG); } }

impl Link {
    fn now(&self) -> i64 { (utc() * 1e3) as i64 }
    /// Pick up a changed rundown or changes from elsewhere, and let go of changes that no longer matter.
    fn keep(&self) {
        let mut d = self.desk.lk(); let (r, e) = (self.dir.join("rundown.json"), self.dir.join("edits.json")); let s = (stamp(&r), stamp(&e));
        if s != d.seen {
            d.seen = s; let ed = edits(&self.dir).unwrap_or_else(|_| d.edits.clone());
            d.broken = None; let rd = match rundown(&r) { Ok(x) => x, Err(e) => { d.broken = Some(e); d.plan.rd.clone() } };
            d.plan = Arc::new(plan(rd, &ed).0); d.edits = ed;
        }
        let t = self.now(); let f = d.plan.frame_at(t * 1000);
        if !d.edits.edits.is_empty() && d.edits.edits.iter().all(|e| e.at < t - 60_000) && d.plan.settled(f - 1) {
            let rd = d.plan.rd.clone(); let ed = Edits { rev: d.edits.rev + 1, edits: vec![] }; if self.save(&ed) { d.plan = Arc::new(Plan::new(rd, &ed)); d.edits = ed; d.undo.clear(); let _ = put(&self.dir.join("undo.json"), b"[]"); }
        }
    }
    fn save(&self, e: &Edits) -> bool {
        let Ok(b) = serde_json::to_vec_pretty(e) else { return false };
        // The players must be able to read it. If they could not, say so now, and change nothing.
        if serde_json::from_slice::<Edits>(&b).ok().as_ref() != Some(e) { return false; } if put(&self.dir.join("edits.json"), &b).is_err() { return false; }
        let _ = put(&self.dir.join("edits.last-good.json"), &b); self.sh.at(EDITS).fetch_add(1, SeqCst); true
    }

    // ---- what is coming, and whether it can be played
    fn media(&self) -> HashMap<String, Media> { let v: HashMap<String, Value> = read(&self.dir.join("media.json")).unwrap_or_default(); v.into_iter().filter_map(|(k, v)| serde_json::from_value(v).ok().map(|m| (k, m))).collect() }
    fn check_files(&self) {
        use windows::Win32::System::Com::*; unsafe { let _ = CoInitializeEx(None, COINIT_MULTITHREADED); let _ = windows::Win32::Media::MediaFoundation::MFStartup(windows::Win32::Media::MediaFoundation::MF_VERSION, 1); }
        // The file being opened when the last one of us died is most likely why.
        let note = self.dir.join("check.now"); if let Ok(p) = std::fs::read_to_string(&note) { let st = self.stamp_of(&p); self.checks.lk().insert(p, Check { stamp: st, why: Some("broken"), at: ticks(), ..Default::default() }); let _ = std::fs::remove_file(&note); }
        self.remember(); let mut gpu: Option<Arc<Gpu>> = None;
        loop {
            // Soonest first; then the filler; then the library, for whoever wants to insert something.
            let (p, t) = (self.desk.lk().plan.clone(), self.now()); let mut want: Vec<(String, f64)> = vec![];
            if let Some(f) = &p.filler { want.push((f.clone(), 0.0)); }
            want.extend(self.walk(&p, t, t + 30 * H, 400).into_iter().filter_map(|s| s.item).map(|i| { let a = p.secs(i.start); (i.path, a) })); let soon = want.len();
            let mut lib: Vec<_> = self.media().into_iter().collect(); lib.sort_by(|a, b| a.0.cmp(&b.0)); want.extend(lib.into_iter().map(|m| (m.1.path, 0.0)));
            let next = want.into_iter().enumerate().find(|(_, (p, _))| { let st = self.stamp_of(p); let c = self.checks.lk(); match c.get(p) { None => true, Some(c) => c.stamp != st || c.why.is_some() && st.is_some() && ticks() - c.at > 300_000 } });
            let Some((n, (path, start))) = next else { std::thread::sleep(Duration::from_secs(3)); continue };
            let st = self.stamp_of(&path);
            let c = if st.is_none() { Check { why: Some("missing"), ..Default::default() } } else {
                let _ = std::fs::write(&note, &path);
                if gpu.is_none() { gpu = unsafe { Gpu::on(card_at(self.at).as_ref()).ok().map(Arc::new) }; if let Some(g) = &gpu { use windows::core::Interface; unsafe { if let Ok(d) = g.device.cast::<windows::Win32::Graphics::Dxgi::IDXGIDevice>() { let _ = d.SetGPUThreadPriority(-7); } } } }
                let c = gpu.as_ref().and_then(|g| look(g, &path, start)); let _ = std::fs::remove_file(&note);
                match c { Some(c) => c, None => { gpu = None; std::thread::sleep(Duration::from_secs(5)); continue } }
            };
            // What goes on air matters now; the rest of the library can take its time, so it never competes with the picture.
            let c = Check { stamp: st, at: ticks(), ..c }; self.note_down(&path, &c); self.checks.lk().insert(path, c); std::thread::sleep(Duration::from_millis(if n < soon { 250 } else { 2500 }));
        }
    }
    /// Files that were fine stay known through a restart, for as long as they are not touched.
    fn note_down(&self, path: &str, c: &Check) {
        let (Some((when, len)), None) = (c.stamp, c.why) else { return }; let d = self.dir.join("checks"); let _ = std::fs::create_dir_all(&d); let n = format!("{:016x}", hash(path));
        if let Some(t) = &c.thumb { if put(&d.join(format!("{n}.bmp")), t).is_err() { return; } }
        let ns = when.duration_since(SystemTime::UNIX_EPOCH).map_or(0, |d| d.as_nanos() as u64);
        let _ = put(&d.join(format!("{n}.json")), json!({"path": path, "ns": ns, "len": len, "seconds": c.seconds, "thumb": c.thumb.is_some()}).to_string().as_bytes());
    }
    fn remember(&self) {
        let Ok(all) = std::fs::read_dir(self.dir.join("checks")) else { return };
        for f in all.flatten().map(|f| f.path()).filter(|p| p.extension().is_some_and(|x| x == "json")) {
            let known = read::<Value>(&f).ok().and_then(|v| {
                let path = v["path"].as_str()?.to_string(); let st = self.stamp_of(&path)?; if st != (SystemTime::UNIX_EPOCH + Duration::from_nanos(v["ns"].as_u64()?), v["len"].as_u64()?) { return None; }
                let thumb = if v["thumb"] == true { Some(Arc::new(std::fs::read(f.with_extension("bmp")).ok().filter(|b| b.starts_with(b"BM"))?)) } else { None };
                Some((path, Check { stamp: Some(st), seconds: v["seconds"].as_f64()?, thumb, at: ticks(), why: None }))
            });
            match known { Some((p, c)) => { self.checks.lk().insert(p, c); } None => { let _ = std::fs::remove_file(&f); let _ = std::fs::remove_file(f.with_extension("bmp")); } }
        }
    }
    fn stamp_of(&self, p: &str) -> Option<(SystemTime, u64)> { std::fs::metadata(p).ok().filter(|m| m.is_file()).and_then(|m| Some((m.modified().ok()?, m.len()))) }
    fn walk(&self, p: &Plan, from: i64, to: i64, most: usize) -> Vec<Show> {
        let (mut f, e) = (p.frame_at(from * 1000), p.frame_at(to * 1000)); let mut v = vec![];
        while f < e && v.len() < most { let s = p.at(f); if s.to <= f { break; } f = s.to; v.push(s); } v
    }
    fn trouble(&self, p: &Plan, i: &Item) -> (Option<&'static str>, Option<f64>, bool) {
        let c = self.checks.lk(); let Some(c) = c.get(&i.path) else { return (None, None, false) };
        let short = p.secs(i.start + i.frames) - c.seconds;
        if c.why.is_some() { (c.why, None, true) } else if short > 2.0 { (Some("short"), Some(short), true) } else { (None, None, true) }
    }
    fn show(&self, p: &Plan, s: &Show) -> Value {
        let mut v = json!({"key": s.key(), "since": ms(p, s.since), "from": ms(p, s.from), "to": ms(p, s.to), "late": (p.secs(s.late) * 1e3).round() as i64});
        if s.extra { v["extra"] = json!(true); } if s.held { v["held"] = json!(true); }
        if let Some(i) = &s.item { let (why, short, done) = self.trouble(p, i); v["id"] = json!(i.id); v["title"] = json!(if i.title.is_empty() { name_of(&i.id) } else { i.title.clone() }); v["start"] = json!(p.secs(i.start)); v["check"] = json!(match (why, done) { (Some(w), _) => w, (None, true) => "ok", _ => "waiting" }); if let Some(s) = short { v["short"] = json!(s.round()); } v["thumb"] = json!(self.thumb_id(&i.path)); }
        v
    }
    fn thumb_id(&self, path: &str) -> Option<String> { self.checks.lk().get(path).and_then(|c| c.thumb.as_ref()).map(|_| format!("{:016x}", hash(path))) }

    fn state(&self) -> Value {
        let (p, rev, eds, undo, broken) = { let d = self.desk.lk(); (d.plan.clone(), d.edits.rev, d.edits.edits.clone(), d.undo.last().map(|u| json!({"do": u.act, "title": u.title, "at": u.at})), d.broken.clone()) };
        let t = self.now(); let sh = self.sh; let tk = ticks();
        // Without a screen, what is sent out is what is on.
        let first = if self.screen { 0 } else { OUT }; let front = sh.get(if self.screen { FRONT } else { SOURCE }) as usize & 1;
        let seen = self.walk(&p, t - 2 * H, t + 14 * H, 260);
        let stored: std::collections::HashSet<String> = if self.dir.join("storage.json").exists() { self.media().into_values().filter(|m| m.stored()).map(|m| m.path).collect() } else { Default::default() };
        let files: Value = if stored.is_empty() { Value::Null } else { read(&self.dir.join("files.json")).unwrap_or_default() };
        // Why the plan has a hole here, as whoever wrote the rundown put it.
        let holes: Vec<Value> = read(&self.dir.join("alarms.json")).unwrap_or_default();
        let list: Vec<Value> = seen.iter().map(|s| { let mut v = self.show(&p, s); if v["check"] == "missing" && s.item.as_ref().is_some_and(|i| stored.contains(&i.path)) { v["check"] = json!("coming"); } if s.item.is_none() && !s.held { let (a, b) = (ms(&p, s.since).unwrap_or(i64::MIN), ms(&p, s.to).unwrap_or(i64::MAX)); let mut w: Vec<&Value> = holes.iter().filter(|h| { let x = h["atMs"].as_f64().unwrap_or(0.0) as i64; x + (h["seconds"].as_f64().unwrap_or(0.0) * 1e3) as i64 > a + 500 && x < b - 500 }).collect(); w.sort_by_key(|h| (h["why"] == "break") as u8); if let Some(h) = w.first() { v["why"] = h["why"].clone(); v["planned"] = h["title"].clone(); } } v }).collect();
        // What the front player says it shows, not what it should show.
        let on = sh.slot(first + front, ITEM).load(SeqCst); let should = p.at(p.frame_at(t * 1000));
        let showing = if on == 0 { "slate" } else if on == hash("fill") { "filler" } else if on == hash(&should.key()) { "item" } else { "changing" };
        let player = |k: usize| { let pid = sh.slot(k, PID).load(SeqCst); let still = tk.saturating_sub(sh.slot(k, BEAT).load(SeqCst)); json!({"up": pid != 0 && still < 1500, "ready": sh.slot(k, READY).load(SeqCst) == 1, "good": sh.slot(k, GOOD).load(SeqCst) == 1, "beat": still, "heals": sh.slot(k, HEALS).load(SeqCst)}) };
        let filler = p.filler.as_ref().map(|f| { let c = self.checks.lk(); match c.get(f) { Some(c) => c.why.unwrap_or("ok"), None => "waiting" } }).unwrap_or("none");
        json!({"files": files, "now": t, "name": self.name, "rev": rev, "hz": self.hz, "showing": showing, "front": front, "screen": self.screen, "feed": self.feed(), "players": [player(first), player(first + 1)], "watchdog": sh.get(WATCHDOG) != 0, "restarts": sh.get(RESTARTS), "sound": self.sound, "peak": f32::from_bits(sh.slot(first + front, PEAK).load(SeqCst) as u32), "list": list, "edits": eds, "undo": undo, "settled": p.settled(p.frame_at(t * 1000)), "filler": filler, "broken": broken, "ends": p.items.last().filter(|_| !p.repeat).and_then(|_| { let s = p.slot(p.frame_at((t + 30 * 24 * H) * 1000)); (s.item.is_none()).then(|| ms(&p, s.from)).flatten() }), "bell": crate::bell::told(&self.dir), "log": self.tail()})
    }
    fn feeds(&self) -> Feed { read(&self.dir.join("outputs.json")).or_else(|_| read(&self.dir.join("outputs.last-good.json"))).unwrap_or_default() }
    /// The live feed: what was asked for, and what really happens. Stream keys stay here.
    fn feed(&self) -> Value {
        let f = self.feeds(); let s: Value = read(&self.dir.join("sending.json")).unwrap_or_default(); let fresh = f.active() && self.now() - s["at"].as_i64().unwrap_or(0) < 5000; let sh = self.sh; let tk = ticks();
        let up = |k: usize| sh.slot(OUT + k, READY).load(SeqCst) == 1 && tk.saturating_sub(sh.slot(OUT + k, BEAT).load(SeqCst)) < 2500;
        let to: Vec<Value> = f.to.iter().map(|t| { let mut v = json!({"id": t.id, "name": t.name, "kind": t.kind, "url": t.url, "key": !t.key.is_empty(), "on": t.on, "check": t.check, "state": if t.on && f.on { "connecting" } else { "off" }}); if fresh { if let Some(x) = s["to"].as_array().and_then(|a| a.iter().find(|x| x["id"] == json!(t.id))) { for k in ["state", "since", "why", "kbps", "seen", "tries"] { v[k] = x[k].clone(); } } } v }).collect();
        json!({"on": f.on, "height": f.size().1, "fps": f.fps, "kbps": f.kbps(), "spare": f.spare, "encoders": [up(0), up(1)], "blank": fresh && s["source"].is_null(), "behind_ms": s["behind_ms"], "to": to, "loud": f.loud, "captions": f.captions, "sizes": f.sizes, "computer": std::env::var("COMPUTERNAME").unwrap_or_default(),
            "level": self.level(&s), "pack": f.pack.as_ref().map(|p| json!({"on": p.on, "to": p.to, "public": p.public, "key": !p.key.is_empty(), "now": self.word("packing.json").filter(|_| f.packs())})), "pair": f.pair.as_ref().map(|p| json!({"on": p.on, "spare": p.spare, "with": p.with, "key": !p.key.is_empty(), "now": self.word("pair.json").filter(|_| f.pairs())}))})
    }
    /// What a helper last wrote about itself, if that was just now.
    fn word(&self, name: &str) -> Option<Value> { read::<Value>(&self.dir.join(name)).ok().filter(|v| self.now() - v["at"].as_i64().unwrap_or(0) < 8000) }
    /// How loud the channel has been over this hour (LKFS).
    fn level(&self, s: &Value) -> Option<f64> { let k = s["source"].as_u64().filter(|k| *k < 2)? as usize; let v = f32::from_bits(self.sh.slot(OUT + k, LOUD_HOUR).load(SeqCst) as u32) as f64; (v < -3.0 && v > -70.0).then(|| (v * 10.0).round() / 10.0) }
    /// Change the feed. Anything left out stays as it is; a stream key is only ever written, never read back.
    fn set_feed(&self, v: Value) -> Result<(), (u16, String)> {
        let bad = |s: &str| (400u16, s.to_string()); let _one = self.desk.lk(); let mut f = self.feeds(); let was = f.clone(); let who = v["by"].as_str().unwrap_or("").chars().take(60).collect::<String>();
        if let Some(x) = v["on"].as_bool() { f.on = x; } if let Some(x) = v["spare"].as_bool() { f.spare = x; } if let Some(x) = v["height"].as_u64() { f.height = x as u32; } if let Some(x) = v["fps"].as_u64() { f.fps = if x > 30 { 60 } else { 30 }; } if let Some(x) = v["kbps"].as_u64() { f.kbps = (x as u32).clamp(500, 40_000); }
        if let Some(x) = v.get("loud") { f.loud = x.as_f64().map(|x| x.clamp(-40.0, -10.0)); } if let Some(x) = v["captions"].as_bool() { f.captions = x; }
        if let Some(a) = v["sizes"].as_array() { f.sizes = a.iter().filter_map(|x| Some((x[0].as_u64()?.clamp(200, 2160) as u32, x[1].as_u64()?.clamp(150, 20_000) as u32))).take(4).collect(); }
        let word = |p: &Value, k: &str| p[k].as_str().map(|s| s.trim().chars().take(2000).collect::<String>()); let shut = |k: &str| lock(k).ok_or((500u16, "Windows could not store that key.".to_string()));
        if let Some(p) = v.get("pack") {
            let mut x = f.pack.take().unwrap_or_default(); let to = word(p, "to").unwrap_or(x.to.clone()); if to != x.to { x.key.clear(); } x.to = to; if let Some(u) = word(p, "public") { x.public = u; } if let Some(b) = p["on"].as_bool() { x.on = b; }
            match word(p, "key") { Some(k) if !k.is_empty() => x.key = shut(&k)?, Some(_) => x.key.clear(), None => {} } let u = x.to.to_ascii_lowercase();
            let fine = u.is_empty() || u.starts_with("https://") || u.starts_with("http://127.0.0.1") || u.starts_with("http://localhost") || Path::new(&x.to).is_absolute(); if !fine { return Err(bad("The pieces go to a folder on this computer or network, or to an https address.")); }
            if !x.public.is_empty() && !x.public.starts_with("https://") && !x.public.starts_with("http://127.0.0.1") { return Err(bad("TV platforms only fetch from an https address.")); } f.pack = Some(x);
        }
        if let Some(p) = v.get("pair") { if p.is_null() { f.pair = None; } else {
            let mut x = f.pair.take().unwrap_or_default(); if let Some(b) = p["spare"].as_bool() { x.spare = b; } if let Some(b) = p["on"].as_bool() { x.on = b; } if let Some(w) = word(p, "with") { x.with = w; } if let Some(n) = p["port"].as_u64() { x.port = n as u16; }
            if let Some(k) = word(p, "key").filter(|k| !k.is_empty()) { if k.len() < 16 { return Err(bad("That pairing code is not complete.")); } x.key = shut(&k)?; } if x.on && x.key.is_empty() { return Err(bad("Put in the pairing code first.")); } if x.on && x.spare && x.with.is_empty() { return Err(bad("Put in the name of the main computer.")); } f.pair = Some(x);
        } }
        if v["hand"] == true { if !f.pair.as_ref().is_some_and(|p| p.on && p.spare) || self.sh.get(HOLD) == 1 { return Err(bad("The main computer is on air already.")); } if self.word("pair.json").is_none_or(|w| w["other"] != true) { return Err(bad("The main computer does not answer, so it cannot take the channel back yet.")); } self.sh.set(HAND, 1); }
        if let Some(id) = v["remove"].as_str() { f.to.retain(|t| t.id != id); }
        if let Some(p) = v.get("place") {
            let word = |k: &str| p[k].as_str().map(|s| s.trim().chars().take(2000).collect::<String>()); let id = word("id").filter(|s| !s.is_empty()).unwrap_or_else(|| { let mut b = [0u8; 6]; random(&mut b); b.iter().map(|x| format!("{x:02x}")).collect() });
            if f.to.len() >= 12 && !f.to.iter().any(|t| t.id == id) { return Err(bad("Twelve places is the most one channel can send to.")); }
            let i = f.to.iter().position(|t| t.id == id).unwrap_or_else(|| { f.to.push(To { id: id.clone(), kind: "address".into(), ..Default::default() }); f.to.len() - 1 }); let t = &mut f.to[i];
            if let Some(x) = word("name") { t.name = x.chars().take(80).collect(); } if let Some(x) = word("kind").filter(|k| k == "plajah" || k == "address") { t.kind = x; } if let Some(x) = word("check") { t.check = Some(x).filter(|x| x.starts_with("https://")); }
            let moved = word("url").is_some_and(|u| u != t.url); if let Some(x) = word("url") { t.url = x; }
            // A key belongs to the address it was given for: it is never sent anywhere else.
            match word("key") { Some(k) if !k.is_empty() => t.key = lock(&k).ok_or((500, "Windows could not store the stream key.".to_string()))?, Some(_) => t.key.clear(), None if moved => t.key.clear(), _ => {} } if let Some(x) = p["on"].as_bool() { t.on = x; }
            let u = t.url.to_ascii_lowercase(); let fine = if t.kind == "plajah" { u.starts_with("https://") || u.starts_with("http://127.0.0.1") || u.starts_with("http://localhost") } else { ["rtmp://", "rtmps://", "srt://", "rist://", "udp://", "rtp://"].iter().any(|p| u.starts_with(p)) };
            if t.name.is_empty() { return Err(bad("Give it a name first.")); } if !fine || t.url.contains(char::is_whitespace) { return Err(bad("That address is not one this server can send to. It takes RTMP, SRT, RIST, UDP and RTP.")); }
        }
        if f == was { return Ok(()); } let Ok(b) = serde_json::to_vec_pretty(&f) else { return Err(bad("That could not be saved.")) }; if put(&self.dir.join("outputs.json"), &b).is_err() { return Err((500, "The change could not be written to the playout disk, so nothing was changed.".into())); }
        let _ = put(&self.dir.join("outputs.last-good.json"), &b); let names = |f: &Feed| f.to.iter().filter(|t| t.on && f.on).map(|t| t.name.clone()).collect::<Vec<_>>(); let (a, b) = (names(&was), names(&f));
        let title = if a != b { if b.is_empty() { "nowhere".to_string() } else { b.join(", ") } } else { "new settings".into() }; log(&self.dir, "link", json!({"ev": "operator", "do": "feed", "title": title, "who": who})); Ok(())
    }
    fn tail(&self) -> Vec<Value> {
        let now = self.now() / 1000; let mut v: Vec<Value> = vec![];
        for d in [day(now), day(now - 86400)] {
            let Ok(mut f) = std::fs::File::open(self.dir.join("asrun").join(format!("{d}.jsonl"))) else { continue }; let n = f.metadata().map_or(0, |m| m.len());
            let _ = f.seek(std::io::SeekFrom::Start(n.saturating_sub(96 * 1024))); let mut b = vec![]; let _ = f.read_to_end(&mut b);
            // Both players log everything; the desk wants it once.
            for l in String::from_utf8_lossy(&b).lines().rev() { let Ok(x) = serde_json::from_str::<Value>(l) else { continue }; if x["front"] == false || matches!(x["ev"].as_str(), Some("off" | "rundown" | "ready" | "reseat")) { continue; } v.push(x); if v.len() >= 80 { return v; } }
        }
        v
    }

    // ---- what the operator asks for
    fn ask(&self, a: Ask) -> Result<Value, (u16, String)> {
        let bad = |s: &str| (400u16, s.to_string()); let mut d = self.desk.lk(); let t = self.now();
        if a.rev.is_some_and(|r| r != d.edits.rev) { return Err((409, "Somebody else changed the rundown a moment ago. Look again, then decide.".into())); }
        let old = d.plan.clone(); let on = old.at(old.frame_at(t * 1000)); let mut e = d.edits.edits.clone(); let had = e.clone(); let rev = d.edits.rev + 1; let mut title = String::new(); let (mut at, mut undone) = (t + LEAD_MS, false);
        let label = |id: &str| self.walk(&old, t - H, t + 36 * H, 2000).into_iter().filter_map(|s| s.item).find(|i| i.id == id).map(|i| if i.title.is_empty() { name_of(&i.id) } else { i.title }).unwrap_or_default();
        let known = |id: &Option<String>| id.as_ref().is_none_or(|x| self.walk(&old, t, t + 48 * H, 3000).iter().any(|s| s.item.as_ref().is_some_and(|i| i.id == *x)) || had.iter().any(|e| matches!(&e.act, Act::Insert { item, .. } if item.id == *x)));
        let by = a.by.chars().take(60).collect::<String>(); let mut add = |at: i64, act: Act| { e.push(Edit { id: format!("e{rev}"), at, by: by.clone(), act }); };
        match a.what.as_str() {
            "go" => { if !known(&a.to) { return Err(bad("That item is no longer in the rundown.")); } if let Some(x) = &a.to { if on.item.as_ref().is_some_and(|i| i.id == *x) { return Err(bad("That one is on air already.")); } title = label(x); } add(at, Act::Go { to: a.to.clone() }); }
            "insert" => {
                if a.media.is_empty() || a.media.len() > 60 { return Err(bad("Choose something to put in first.")); }
                if !known(&a.after) { return Err(bad("The item it should follow is no longer in the rundown.")); }
                let mut lib = self.media(); if !a.now { at = t + SOON_MS; } let mut lead: Option<String> = None;
                for (n, id) in a.media.iter().enumerate() {
                let m = lib.remove(id).ok_or_else(|| bad("That file is not in this channel's library, or is in there twice."))?;
                let c = self.checks.lk().get(&m.path).cloned(); let away = self.stamp_of(&m.path).is_none(); if away && !m.stored() { return Err(bad("That file is missing from the playout disk.")); } if away && a.now { return Err(bad("That one is still in storage. Bring it in first, or let it follow something.")); } if !away && c.as_ref().is_some_and(|c| c.why.is_some()) { return Err(bad("That file does not play. Choose another.")); }
                let secs = c.map(|c| c.seconds).filter(|s| *s > 0.0).or(m.seconds).filter(|s| *s > 0.5).ok_or_else(|| bad("How long that file is has not been checked yet. Try again in a moment."))?;
                let name = m.title.unwrap_or_else(|| name_of(id)); if n == 0 { title = name.clone(); }
                let frames = (secs * old.rate.0 as f64 / old.rate.1 as f64).floor() as i64;
                let me = format!("op{rev}-{id}");
                // Right now: only the first breaks in, the others follow it.
                let (after, now) = if a.now && n > 0 { (lead.clone(), false) } else { (a.after.clone(), a.now) }; lead.get_or_insert(me.clone());
                add(at, Act::Insert { item: Item { id: me, title: name, path: m.path, start: 0, frames, at: None, ad: None, captions: None }, after, now });
                }
                if a.media.len() > 1 { title = format!("{title} and {} more", a.media.len() - 1); }
            }
            "drop" => {
                // A film with breaks is several items: they go together, and come back together.
                if a.ids.is_empty() || a.ids.len() > 200 { return Err(bad("Which item?")); } at = t + SOON_MS; title = label(&a.ids[0]);
                for id in &a.ids { if !known(&Some(id.clone())) { return Err(bad("That item is no longer in the rundown.")); } if on.item.as_ref().is_some_and(|i| i.id == *id) { return Err(bad("That one is on air. Skip it instead.")); } add(at, Act::Drop { id: id.clone() }); }
            }
            "hold" => { if !known(&a.after) { return Err(bad("That item is no longer in the rundown.")); } at = t + SOON_MS; title = a.after.as_deref().map(label).unwrap_or_default(); add(at, Act::Hold { after: a.after.clone(), until: None }); }
            "release" => {
                if !had.iter().any(|e| matches!(e.act, Act::Hold { until: None, .. })) { return Err(bad("Nothing is being held.")); }
                // Every open hold, or an older one would stop the channel again.
                for x in e.iter_mut() { if let Act::Hold { until, .. } = &mut x.act { if until.is_none() { *until = Some(t + LEAD_MS); } } }
            }
            "rejoin" => add(at, Act::Rejoin),
            "undo" => { let u = d.undo.last().ok_or_else(|| bad("There is nothing to undo."))?; e = u.edits.clone(); title = u.title.clone(); at = t; undone = true; }
            _ => return Err(bad("The playout server does not know that request.")),
        }
        let ed = Edits { rev, edits: e }; let (new, ok) = plan(old.rd.clone(), &ed); if !ok { return Err((500, "That could not be worked out, so nothing was changed.".into())); }
        let r = self.effect(&old, &new, t, at, &a.what, &title, rev);
        if title.is_empty() { title = match a.what.as_str() { "go" => r["then"]["title"].as_str().unwrap_or("").into(), "hold" => on.item.as_ref().map(|i| i.title.clone()).unwrap_or_default(), _ => title }; }
        if a.dry { return Ok(r); }
        if !self.save(&ed) { return Err((500, "The change could not be written to the playout disk, so nothing was changed.".into())); }
        if undone { d.undo.pop(); } else { let b = Before { edits: d.edits.edits.clone(), act: a.what.clone(), title: title.clone(), at }; d.undo.push(b); let n = d.undo.len(); if n > 40 { d.undo.drain(..n - 40); } }
        let _ = put(&self.dir.join("undo.json"), &serde_json::to_vec(&d.undo).unwrap_or_default());
        d.plan = Arc::new(new); d.edits = ed; d.seen.1 = stamp(&self.dir.join("edits.json"));
        log(&self.dir, "link", json!({"ev": "operator", "do": a.what, "title": title, "who": a.by.chars().take(60).collect::<String>(), "takes_effect": at}));
        Ok(r)
    }
    /// What a change does, before anybody presses anything for real.
    fn effect(&self, old: &Plan, new: &Plan, t: i64, at: i64, what: &str, title: &str, rev: u64) -> Value {
        let (a, b) = (self.walk(old, t, t + 14 * H, 400), self.walk(new, t, t + 14 * H, 400));
        let most = b.iter().filter(|s| s.item.is_some() && !s.extra).map(|s| s.late).fold((0, 0), |m, l| (m.0.max(l), m.1.min(l)));
        let after = b.iter().find(|s| ms(new, s.since).is_none_or(|x| x >= at - 50)); let back = (0..).map(|k| t + k * 60_000).take(14 * 60).find(|x| new.settled(new.frame_at(x * 1000)));
        let gone: Vec<Value> = a.iter().filter(|s| s.since > new.frame_at(t * 1000)).filter_map(|s| s.item.as_ref()).filter(|i| !b.iter().any(|s| s.item.as_ref().is_some_and(|x| x.id == i.id))).map(|i| json!({"id": i.id, "title": i.title})).collect();
        // Filler that was not there before.
        let fresh: Vec<Value> = b.iter().filter(|s| s.item.is_none() && new.secs(s.to - s.since) > 1.0 && !a.iter().any(|o| o.item.is_none() && o.held == s.held && o.since <= s.since && o.to >= s.to)).take(4).map(|s| json!({"since": ms(new, s.since), "to": ms(new, s.to), "held": s.held})).collect();
        let first = b.iter().find(|s| ms(new, s.since).is_some_and(|x| x > t) && s.item.is_some()).map(|s| self.show(new, s));
        json!({"do": what, "title": title, "rev": rev, "at": at, "then": after.map(|s| self.show(new, s)), "next": first, "late": (new.secs(most.0) * 1e3).round() as i64, "early": (new.secs(-most.1) * 1e3).round() as i64, "back": back, "gone": gone, "filler": fresh})
    }

    // ---- the wire
    fn serve(&self, mut c: TcpStream) -> std::io::Result<()> {
        c.set_read_timeout(Some(Duration::from_secs(5)))?; c.set_write_timeout(Some(Duration::from_secs(5)))?; let _ = c.set_nodelay(true);
        let mut b: Vec<u8> = vec![]; let mut k = [0u8; 4096];
        let end = loop { if let Some(i) = b.windows(4).position(|w| w == b"\r\n\r\n") { break i; } if b.len() > 16_384 { return Ok(()); } let n = c.read(&mut k)?; if n == 0 { return Ok(()); } b.extend(&k[..n]); };
        let head = String::from_utf8_lossy(&b[..end]).into_owned(); let mut ls = head.lines(); let mut first = ls.next().unwrap_or("").split(' '); let (method, target) = (first.next().unwrap_or("").to_string(), first.next().unwrap_or("").to_string());
        let hs: HashMap<String, String> = ls.filter_map(|l| l.split_once(':')).map(|(a, b)| (a.trim().to_lowercase(), b.trim().to_string())).collect(); let h = |n: &str| hs.get(n).map_or("", |s| s.as_str());
        let origin = h("origin").to_string(); let host = h("host").rsplit_once(':').map_or(h("host"), |x| x.0).to_string();
        // A page that points its own name at this computer still sends its own name.
        let local = |o: &str| ["http://localhost", "http://127.0.0.1"].iter().any(|p| o.strip_prefix(p).is_some_and(|r| r.is_empty() || r.starts_with(':') && r[1..].bytes().all(|b| b.is_ascii_digit())));
        let ours = origin.is_empty() || local(&origin) || ["https://plajah.com", "https://www.plajah.com"].contains(&origin.as_str()) || self.origins.contains(&origin);
        if !ours || !matches!(host.as_str(), "127.0.0.1" | "localhost") { return self.send(&mut c, 403, "", "application/json", b"{}"); }
        if method == "OPTIONS" { return self.send(&mut c, 204, &origin, "text/plain", b""); }
        let given = h("authorization").strip_prefix("Bearer ").unwrap_or(""); let same = given.len() == self.key.len() && given.bytes().zip(self.key.bytes()).fold(0u8, |a, (x, y)| a | (x ^ y)) == 0;
        if !same { return self.send(&mut c, 401, &origin, "application/json", b"{\"error\":\"This control room is not paired with the server.\"}"); }
        let (path, _) = target.split_once('?').unwrap_or((&target, ""));
        match (method.as_str(), path) {
            ("GET", "/state") => { let v = self.state().to_string(); self.send(&mut c, 200, &origin, "application/json", v.as_bytes()) }
            ("GET", "/media") => {
                let mut v: Vec<Value> = self.media().into_iter().filter(|(k, _)| k != "filler").map(|(id, m)| { let c = self.checks.lk().get(&m.path).cloned(); json!({"id": id, "title": m.title.clone().unwrap_or_else(|| name_of(&id)), "seconds": c.as_ref().map(|c| c.seconds).filter(|s| *s > 0.0).or(m.seconds), "check": if m.stored() && c.as_ref().is_none_or(|c| c.why == Some("missing")) && self.stamp_of(&m.path).is_none() { "stored" } else { c.as_ref().map_or("waiting", |c| c.why.unwrap_or("ok")) }, "thumb": self.thumb_id(&m.path)}) }).collect();
                v.sort_by(|a, b| a["title"].as_str().cmp(&b["title"].as_str())); self.send(&mut c, 200, &origin, "application/json", json!(v).to_string().as_bytes())
            }
            ("GET", "/picture") => {
                self.sh.set(WATCHED, ticks());
                match self.pic.as_ref().and_then(|p| p.get_picture()).filter(|p| ticks().saturating_sub(p.0) < 2000) { Some((_, p)) => self.send(&mut c, 200, &origin, "application/octet-stream", &p), None => self.send(&mut c, 204, &origin, "text/plain", b"") }
            }
            ("GET", p) if p.starts_with("/thumb/") => {
                let id = &p[7..]; let t = self.checks.lk().iter().find(|(k, c)| c.thumb.is_some() && format!("{:016x}", hash(k)) == id).and_then(|(_, c)| c.thumb.clone());
                match t { Some(t) => self.send(&mut c, 200, &origin, "image/bmp", &t), None => self.send(&mut c, 404, &origin, "application/json", b"{}") }
            }
            // One day (UTC) of what went out, as it was written down.
            ("GET", p) if p.starts_with("/asrun/") => {
                let d = &p[7..]; let good = d.len() == 10 && d.bytes().enumerate().all(|(i, b)| if i == 4 || i == 7 { b == b'-' } else { b.is_ascii_digit() });
                if !good { return self.send(&mut c, 404, &origin, "application/json", b"{}"); }
                let v = std::fs::read(self.dir.join("asrun").join(format!("{d}.jsonl"))).unwrap_or_default(); self.send(&mut c, 200, &origin, "text/plain; charset=utf-8", &v)
            }
            // Bring these in from storage, whether or not they are in the schedule.
            ("POST", "/fetch") => {
                let len: usize = h("content-length").parse().unwrap_or(0).min(65_536); let mut body = b[end + 4..].to_vec(); while body.len() < len { let n = c.read(&mut k)?; if n == 0 { return Ok(()); } body.extend(&k[..n]); }
                let ids: Vec<String> = serde_json::from_slice::<Ask>(&body).map(|a| a.media).unwrap_or_default(); let lib = self.media(); let _one = self.desk.lk(); let f = self.dir.join("asked.json");
                let mut all: HashMap<String, i64> = read(&f).unwrap_or_default(); all.retain(|_, at| *at > self.now() - 24 * H); let n = all.len(); all.extend(ids.into_iter().filter(|i| lib.get(i).is_some_and(|m| m.stored())).take(200).map(|i| (i, self.now())));
                let ok = all.len() > n && put(&f, json!(all).to_string().as_bytes()).is_ok(); drop(_one); self.send(&mut c, if ok { 200 } else { 400 }, &origin, "application/json", if ok { b"{}" } else { b"{\"error\":\"There is nothing to bring in, or it is on its way already.\"}" })
            }
            // Alerts on phones.
            ("POST", "/bell") => {
                let len: usize = h("content-length").parse().unwrap_or(0).min(65_536); let mut body = b[end + 4..].to_vec(); while body.len() < len { let n = c.read(&mut k)?; if n == 0 { return Ok(()); } body.extend(&k[..n]); }
                match serde_json::from_slice::<Value>(&body).map_err(|_| (400, "The playout server could not read that request.".to_string())).and_then(|v| crate::bell::set(&self.dir, &v)) { Ok(()) => self.send(&mut c, 200, &origin, "application/json", b"{}"), Err((n, e)) => self.send(&mut c, n, &origin, "application/json", json!({"error": e}).to_string().as_bytes()) }
            }
            ("POST", "/feed") => {
                let len: usize = h("content-length").parse().unwrap_or(0).min(65_536); let mut body = b[end + 4..].to_vec(); while body.len() < len { let n = c.read(&mut k)?; if n == 0 { return Ok(()); } body.extend(&k[..n]); }
                match serde_json::from_slice::<Value>(&body).map_err(|_| (400, "The playout server could not read that request.".to_string())).and_then(|v| self.set_feed(v)) { Ok(()) => self.send(&mut c, 200, &origin, "application/json", b"{}"), Err((n, e)) => self.send(&mut c, n, &origin, "application/json", json!({"error": e}).to_string().as_bytes()) }
            }
            ("POST", "/do") => {
                let len: usize = h("content-length").parse().unwrap_or(0); if len > 65_536 { return self.send(&mut c, 413, &origin, "application/json", b"{}"); }
                let mut body = b[end + 4..].to_vec(); while body.len() < len { let n = c.read(&mut k)?; if n == 0 { return Ok(()); } body.extend(&k[..n]); }
                let r = serde_json::from_slice::<Ask>(&body).map_err(|_| (400, "The playout server could not read that request.".to_string())).and_then(|a| self.ask(a));
                match r { Ok(v) => self.send(&mut c, 200, &origin, "application/json", v.to_string().as_bytes()), Err((n, e)) => self.send(&mut c, n, &origin, "application/json", json!({"error": e}).to_string().as_bytes()) }
            }
            _ => self.send(&mut c, 404, &origin, "application/json", b"{}"),
        }
    }
    fn send(&self, c: &mut TcpStream, code: u16, origin: &str, kind: &str, body: &[u8]) -> std::io::Result<()> {
        let cors = if origin.is_empty() { String::new() } else { format!("Access-Control-Allow-Origin: {origin}\r\nVary: Origin\r\nAccess-Control-Allow-Headers: authorization, content-type\r\nAccess-Control-Allow-Methods: GET, POST\r\nAccess-Control-Allow-Private-Network: true\r\nAccess-Control-Max-Age: 600\r\n") };
        c.write_all(format!("HTTP/1.1 {code} X\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n{cors}\r\n", body.len()).as_bytes())?; c.write_all(body)?; c.flush()
    }
}

/// Open a file the way the players do, and keep one small picture of it. None: the card itself is the trouble.
fn look(g: &Arc<Gpu>, path: &str, start: f64) -> Option<Check> {
    const W: u32 = 320; const HH: u32 = 180;
    let wait = |c: &mut Clip, secs: f64, pos: f64| { let t = ticks(); while (ticks() - t) as f64 <= secs * 1e3 { c.advance(pos); if c.current.is_some() || c.info().error.is_some() { return c.current.is_some(); } std::thread::sleep(Duration::from_millis(10)); } false };
    let mut c = Clip::open(g.clone(), path.into(), W, HH, false, start, false);
    if !wait(&mut c, 20.0, start) { unsafe { if g.device.GetDeviceRemovedReason().is_err() { return None; } } return Some(Check { why: Some("broken"), ..Default::default() }); }
    let i = c.info(); let mut best: Option<(u64, Vec<u8>)> = None;
    // Films open on black and on titles: look a little further in for the picture.
    for part in [0.12, 0.35, 0.6] {
        let at = (start + 1.0).max(start + (i.duration - start) * part).min(i.duration - 1.0).max(0.0); let mut d = Clip::open(g.clone(), path.into(), W, HH, false, at, false);
        if wait(&mut d, 15.0, at) { if let Some(p) = d.current.as_ref().and_then(|t| unsafe { pixels(g, &t.pic.srv, W, HH).ok() }) { let l = p.iter().map(|x| *x as u64).sum::<u64>() / p.len() as u64; if best.as_ref().is_none_or(|b| l > b.0) { best = Some((l, p)); } } }
        if best.as_ref().is_some_and(|b| b.0 > 28) { break; }
    }
    Some(Check { seconds: i.duration, thumb: best.map(|b| Arc::new(bmp(&b.1, W, HH))), ..Default::default() })
}
unsafe fn pixels(g: &Gpu, srv: &windows::Win32::Graphics::Direct3D11::ID3D11ShaderResourceView, w: u32, h: u32) -> windows::core::Result<Vec<u8>> {
    use windows::{core::Interface, Win32::Graphics::Direct3D11::*}; let t: ID3D11Texture2D = srv.GetResource()?.cast()?; let mut d = D3D11_TEXTURE2D_DESC::default(); t.GetDesc(&mut d);
    let mut s = None; g.device.CreateTexture2D(&D3D11_TEXTURE2D_DESC { Usage: D3D11_USAGE_STAGING, BindFlags: 0, MiscFlags: 0, CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32, ..d }, None, Some(&mut s))?; let s = s.unwrap(); g.ctx.CopyResource(&s, &t);
    let mut m = D3D11_MAPPED_SUBRESOURCE::default(); g.ctx.Map(&s, 0, D3D11_MAP_READ, 0, Some(&mut m))?; let mut v = Vec::with_capacity((w * h * 3) as usize);
    for y in 0..h as usize { let r = std::slice::from_raw_parts((m.pData as *const u8).add(y * m.RowPitch as usize), w as usize * 4); for p in r.chunks_exact(4) { v.extend(&p[..3]); } } g.ctx.Unmap(&s, 0); Ok(v)
}
/// Blue, green, red, top row first, as a plain picture file (rows of 320 x 3 need no padding).
fn bmp(p: &[u8], w: u32, h: u32) -> Vec<u8> {
    let mut v = b"BM".to_vec(); for x in [54 + p.len() as u32, 0, 54, 40, w] { v.extend(x.to_le_bytes()); } v.extend((-(h as i32)).to_le_bytes()); v.extend(1u16.to_le_bytes()); v.extend(24u16.to_le_bytes()); for x in [0, p.len() as u32, 2835, 2835, 0, 0] { v.extend(x.to_le_bytes()); } v.extend(p); v
}
