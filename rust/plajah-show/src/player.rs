//! The player process: opens the device, keeps the next song loaded, answers the control page. The watchdog
//! starts it, and starts another if it dies.
use crate::{asio::Asio, engine::*, midi, os, ring::*, shared::*, show::*, wasapi::Wasapi};
use serde_json::json;
use std::{collections::HashMap, path::{Path, PathBuf}, sync::{atomic::{AtomicU32, Ordering::*}, Arc, Mutex, MutexGuard}, time::Duration};

pub fn log(dir: &Path, who: &str, mut v: serde_json::Value) {
    use std::io::Write; let p = dir.join("log.jsonl"); if std::fs::metadata(&p).is_ok_and(|m| m.len() > 5_000_000) { let _ = std::fs::rename(&p, dir.join("log.old.jsonl")); }
    v["who"] = json!(who); v["at"] = json!(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64));
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(p) { let _ = f.write_all(format!("{v}\n").as_bytes()); }
}
pub trait Lk<T> { fn lk(&self) -> MutexGuard<'_, T>; }
impl<T> Lk<T> for Mutex<T> { fn lk(&self) -> MutexGuard<'_, T> { self.lock().unwrap_or_else(|e| e.into_inner()) } }

#[derive(Clone, Default)]
pub struct Sound { pub ok: bool, pub name: String, pub why: String, pub channels: usize, pub block: u32, pub latency_ms: f64 }
pub struct Player { pub dir: PathBuf, pub show: Show, pub sh: &'static Shared, pub cmds: Mutex<Writer<Cmd>>, pub metas: Mutex<HashMap<u32, Arc<Meta>>>, pub titles: Vec<Result<String, String>>, pub bad: Mutex<HashMap<u32, String>>, pub sound: Mutex<Sound>, pub rate: AtomicU32, pub midi: Vec<midi::State>, pub want: Mutex<Option<u32>>, pub next: Mutex<Option<u32>>, spare: Mutex<Option<Box<Loaded>>> }
impl Player {
    pub fn send(&self, c: Cmd) -> bool { self.cmds.lk().push(c).is_ok() }
    fn load(&self, i: u32) -> Option<Box<Loaded>> {
        match self.show.load(&self.dir, i as usize, self.rate.load(SeqCst)) {
            Ok(l) => { for n in &l.meta.notes { log(&self.dir, "player", json!({"ev": "song", "song": i, "why": n})); } self.bad.lk().remove(&i); self.metas.lk().insert(i, l.meta.clone()); Some(l) }
            Err(e) => { log(&self.dir, "player", json!({"ev": "fault", "song": i, "why": e})); self.bad.lk().insert(i, e); None }
        }
    }
}

pub fn run(dir: &Path, sh: &'static Shared) -> i32 {
    os::die_quickly();
    let show = match Show::read(dir) { Ok(s) => s, Err(e) => { log(dir, "player", json!({"ev": "fault", "why": e})); eprintln!("{e}"); return 4; } };
    let (tx, rx) = ring(256); let (bin, mut trash) = ring::<Box<Loaded>>(16); let midi = show.midi.iter().map(|_| midi::State::default()).collect();
    let titles = show.songs.iter().map(|s| json::<Song>(&dir.join(s)).map(|s| s.title)).collect();
    let p = Arc::new(Player { dir: dir.into(), show, sh, cmds: Mutex::new(tx), metas: Mutex::default(), titles, bad: Mutex::default(), sound: Mutex::default(), rate: AtomicU32::new(0), midi, want: Mutex::default(), next: Mutex::default(), spare: Mutex::default() });
    { let p = p.clone(); std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_millis(50)); while let Some(s) = trash.pop() { drop(s); }
        if p.sh.get(STOP) == 0 && !os::alive(p.sh.get(WATCHDOG)) { crate::spawn(&p.dir, "run"); std::thread::sleep(Duration::from_secs(1)); }
        if p.rate.load(SeqCst) == 0 { continue; }
        // Standing by: have the song that is playing at hand.
        if !front(p.sh) { let i = p.sh.now().map_or(0, |n| n.song); if p.spare.lk().as_ref().map(|s| s.index) != Some(i) { p.sh.set(READY, 0); let l = p.load(i); *p.spare.lk() = l; } else if p.sound.lk().ok { p.sh.set(READY, std::process::id() as u64); } continue; }
        let Some(now) = p.sh.now() else { continue };
        let want = p.want.lk().take();
        if let Some(i) = want { if let Some(l) = p.load(i) { if now.playing { *p.next.lk() = Some(i); p.send(Cmd::Next(l)); } else { *p.next.lk() = None; p.send(Cmd::Song(l)); std::thread::sleep(Duration::from_millis(100)); } } continue; }
        // The song after this one, loaded while this one plays.
        let has = *p.next.lk(); if has.is_some_and(|n| n != now.song) { continue; }
        *p.next.lk() = None; let after = (now.song + 1..p.show.songs.len() as u32).find(|i| !p.bad.lk().contains_key(i));
        if let Some(i) = after { if let Some(l) = p.load(i) { if p.sh.now().is_some_and(|n| n.song == now.song) { *p.next.lk() = Some(i); p.send(Cmd::Next(l)); } } }
    }); }
    let q = p.clone(); let t = std::thread::Builder::new().name("show-sound".into()).spawn(move || sound(q, rx, bin)).expect("sound thread");
    t.join().unwrap_or(7)
}

enum Dev { Asio(Asio), Windows(Wasapi), Nothing }
fn open(d: &Device, rate: u32) -> Result<(Dev, u32, Sound), String> {
    let s = |name: &str, channels, block, lat: f64| Sound { ok: true, name: name.into(), why: String::new(), channels, block, latency_ms: lat };
    match d.kind.as_str() {
        "asio" => Asio::open(&d.name, rate, d.buffer).map(|a| { let i = s(&a.name, a.channels, a.block, a.latency as f64 * 1e3 / a.rate as f64); (a.rate, i, a) }).map(|(r, i, a)| (Dev::Asio(a), r, i)),
        "none" => Ok((Dev::Nothing, rate, s("No sound", 8, 256, 0.0))),
        _ => Wasapi::open(&d.name, d.buffer).map(|w| { let i = s(&w.name, w.channels, w.period, w.period as f64 * 2e3 / w.rate as f64); (w.rate, i, w) }).map(|(r, i, w)| (Dev::Windows(w), r, i)),
    }
}
/// Is this the player that is on?
fn front(sh: &Shared) -> bool { sh.get(PID) == std::process::id() as u64 }
fn sound(p: Arc<Player>, rx: Reader<Cmd>, bin: Writer<Box<Loaded>>) -> i32 {
    let (sh, mut parts, mut engine, mut said, mut held) = (p.sh, Some((rx, bin)), None::<Engine>, String::new(), None);
    let asio = p.show.device.kind == "asio";
    while !front(sh) {
        if sh.get(STOP) == 1 { return 0; }
        // An ASIO driver serves one program at a time, so that one is opened only when it is our turn.
        if asio { p.rate.store(p.show.rate, SeqCst); p.sound.lk().ok = true; while !front(sh) && sh.get(STOP) == 0 { std::thread::sleep(Duration::from_millis(1)); } continue; }
        match open(&p.show.device, p.show.rate) {
            Err(_) => std::thread::sleep(Duration::from_millis(500)),
            Ok((mut dev, rate, info)) => {
                p.rate.store(rate, SeqCst); *p.sound.lk() = info.clone(); let on = || front(sh);
                let r = match &mut dev { Dev::Windows(w) => w.idle(sh, &on), _ => { while !on() && sh.get(STOP) == 0 { std::thread::sleep(Duration::from_millis(1)); } Ok(()) } };
                if r.is_ok() { held = Some((dev, rate, info)); } else { p.sound.lk().ok = false; std::thread::sleep(Duration::from_millis(300)); }
            }
        }
    }
    { let p = p.clone(); std::thread::spawn(move || crate::link::serve(p)); }
    let mut outs = Some(p.show.midi.iter().zip(&p.midi).map(|(m, s)| midi::start(m, sh, s.clone())).collect::<Vec<_>>());
    loop {
        if sh.get(STOP) == 1 { return 0; } sh.set(PHASE, 1); sh.set(BEAT, ticks());
        // Only ever the device that was asked for. Another one could put the click on the speakers.
        match held.take().map_or_else(|| open(&p.show.device, p.show.rate), Ok) {
            Err(e) => { if e != said { log(&p.dir, "player", json!({"ev": "fault", "why": e})); } *p.sound.lk() = Sound { why: e.clone(), ..Default::default() }; said = e; std::thread::sleep(Duration::from_millis(500)); continue; }
            Ok((mut dev, rate, info)) => {
                if engine.as_ref().is_some_and(|e| e.rate() != rate) { return 20; }
                let lost: Vec<_> = p.show.buses.iter().filter(|b| b.out.iter().any(|&o| o > info.channels)).map(|b| b.name.clone()).collect();
                let mut info = info; if !lost.is_empty() { info.why = format!("{} has {} outputs, so {} cannot be heard", info.name, info.channels, lost.join(" and ")); }
                log(&p.dir, "player", json!({"ev": "sound", "device": info.name, "rate": rate, "channels": info.channels, "block": info.block, "latency_ms": info.latency_ms, "why": info.why})); let channels = info.channels; *p.sound.lk() = info; said.clear();
                if let Some((rx, bin)) = parts.take() {
                    let kept = p.rate.swap(rate, SeqCst) == rate; engine = Some(Engine::new(&p.show, rate, channels, sh, rx, bin, outs.take().unwrap_or_default()));
                    let was = sh.now(); let first = was.map_or(0, |n| n.song); let back = p.spare.lk().take().filter(|s| kept && s.index == first).or_else(|| p.load(first));
                    match (was, back) { (Some(n), Some(l)) => { p.send(Cmd::Resume(n, l)); } (_, Some(l)) => { p.send(Cmd::Song(l)); } _ => { if let Some(l) = (0..p.show.songs.len() as u32).filter(|i| *i != first).find_map(|i| p.load(i)) { p.send(Cmd::Song(l)); } } }
                }
                let e = engine.as_mut().unwrap(); e.route(&p.show, channels); sh.set(BEAT, ticks()); sh.set(PHASE, 2);
                let r = match &mut dev { Dev::Asio(a) => a.run(e, sh), Dev::Windows(w) => w.run(e, sh), Dev::Nothing => nothing(e, sh, rate) };
                if let Err(e) = r { log(&p.dir, "player", json!({"ev": "fault", "why": e})); *p.sound.lk() = Sound { why: e, ..Default::default() }; std::thread::sleep(Duration::from_millis(100)); }
            }
        }
    }
}
/// No device: the clock and the MIDI still run.
fn nothing(e: &mut Engine, sh: &Shared, rate: u32) -> Result<(), String> {
    os::hurry(); let mut out = vec![vec![0f32; 256]; 8]; let (mut n, t0) = (0i64, qpc()); let at = |n: i64| t0 + (n as i128 * freq() as i128 / rate as i128) as i64;
    while sh.get(STOP) == 0 { e.process(&mut out, 256, at(n) + freq() / 100); n += 256; sh.set(BEAT, ticks()); while qpc() < at(n) { std::thread::sleep(Duration::from_millis(1)); } } Ok(())
}
