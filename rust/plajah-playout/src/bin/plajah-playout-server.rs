//! The Plajah playout server.
//!   plajah-playout-server run <folder>      keep the channel in this folder on air until told to stop
//!   plajah-playout-server stop|status <folder>
//!   plajah-playout-server link <folder>     the control room's end (the watchdog starts it)
//!   plajah-playout-server files <folder>    keeps the playout disk stocked, when there is a storage.json (the watchdog starts it)
//!   plajah-playout-server feed <folder> <0|1>, send <folder>    the live feed's encoders and whoever sends it, when outputs.json asks for one (the watchdog starts them)
//!   plajah-playout-server pack|ear|pair <folder>    pieces for TV platforms, how loud every film is, the other machine (the watchdog starts them)
//!   plajah-playout-server skim <folder>     record what viewers really receive, and judge it (skimmer.json)
//!   plajah-playout-server radio <folder>    keep the radio station in this folder on air (station.json)
//!   plajah-playout-server when <folder> <utc ms>...    what the rundown puts on air at these times
//! The folder holds output.json (where it shows), rundown.json (what it shows; edited while on air) and asrun/.
//!
//! Three processes. Two players follow the same rundown, one window behind the other, so when the front one
//! dies the next picture is already there. The watchdog replaces a player that dies or stops moving; the
//! players bring back a watchdog that dies.
#![windows_subsystem = "windows"]
#[cfg(not(windows))] fn main() {}
#[cfg(windows)] fn main() { app::main() }
#[cfg(windows)]
mod app {
    use plajah_playout::{air::{Air, Screen}, engine::now, feed::Feed, folder::*, link, measure, out, pack, pair, proc::*, send, rundown::{Rundown, Wall}, shared::*};
    use serde::Deserialize;
    use serde_json::json;
    use std::{io::Write, path::{Path, PathBuf}, sync::{atomic::{AtomicU64, Ordering::SeqCst}, OnceLock}, time::Duration};
    use windows::{core::{w, HSTRING}, Win32::{Foundation::*, System::{Diagnostics::Debug::*, ErrorReporting::*, LibraryLoader::GetModuleHandleW, Power::*, Threading::*}, UI::{HiDpi::*, WindowsAndMessaging::*}}};

    #[derive(Deserialize)]
    struct Output { x: i32, y: i32, w: u32, h: u32, #[serde(default)] hz: f64, #[serde(default)] name: String,
        /// Absent: no sound. "": the default output. Otherwise a device id.
        #[serde(default)] sound: Option<String>,
        /// false: this channel has no screen here, only its live feed.
        #[serde(default = "yes")] screen: bool,
        /// Test channels only: lets `break` damage a player on purpose.
        #[serde(default)] lab: bool,
        /// Where the control room reaches this channel, on this computer only (the next free one from here). 0: no control room.
        #[serde(default = "door")] link: u16,
        /// Other pages allowed to be the control room, besides plajah.com and this computer's own.
        #[serde(default)] origins: Vec<String> }
    fn door() -> u16 { 4780 } fn yes() -> bool { true }
    fn poisoned(key: &str) -> bool { let h = hash(key); SH.get().is_some_and(|s| { POISON }.any(|p| s.get(p) == h)) }
    static SH: OnceLock<Shared> = OnceLock::new();
    static UI: AtomicU64 = AtomicU64::new(0); static ME: AtomicU64 = AtomicU64::new(9); static SHOWN: AtomicU64 = AtomicU64::new(0);

    pub fn main() {
        let a: Vec<String> = std::env::args().collect();
        let (Some(cmd), Some(dir)) = (a.get(1), a.get(2)) else { std::process::exit(2) };
        let dir = std::fs::canonicalize(dir).unwrap_or_else(|_| PathBuf::from(dir));
        let Ok(s) = Shared::open(&dir.to_string_lossy().to_lowercase()) else { std::process::exit(2) }; let sh = SH.get_or_init(|| s);
        // Windows' own long way of writing a path is not understood by its media reader.
        let dir = if cmd.starts_with("radio") || cmd.starts_with("skim") { let s = dir.to_string_lossy(); match (s.strip_prefix(r"\\?\UNC\"), s.strip_prefix(r"\\?\")) { (Some(u), _) => PathBuf::from(format!(r"\\{u}")), (_, Some(p)) => PathBuf::from(p), _ => dir.clone() } } else { dir };
        match cmd.as_str() {
            "run" => watchdog(&dir, sh),
            "player" => player(&dir, sh, if a.get(3).is_some_and(|x| x == "1") { 1 } else { 0 }),
            "feed" | "send" => { let Ok(o) = read::<Output>(&dir.join("output.json")) else { std::process::exit(4) }; unsafe { SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX); SetUnhandledExceptionFilter(Some(leave)); SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED); }
                if cmd == "send" { send::run(&dir, sh, o.lab) } else { out::run(&dir, sh, if a.get(3).is_some_and(|x| x == "1") { 1 } else { 0 }, out::Where { at: (o.x + o.w as i32 / 2, o.y + o.h as i32 / 2), alone: !o.screen, lab: o.lab, skip: poisoned }) } }
            "link" => { let Ok(o) = read::<Output>(&dir.join("output.json")) else { std::process::exit(4) }; unsafe { SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX); let _ = SetPriorityClass(GetCurrentProcess(), BELOW_NORMAL_PRIORITY_CLASS); }
                link::run(&dir, sh, link::Settings { port: o.link, name: o.name, hz: o.hz, at: (o.x + o.w as i32 / 2, o.y + o.h as i32 / 2), origins: o.origins, sound: o.sound.is_some() || !o.screen, screen: o.screen }) }
            "bell" | "pack" | "ear" | "pair" => { unsafe { SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX); SetUnhandledExceptionFilter(Some(leave)); } match cmd.as_str() { "bell" => plajah_playout::bell::run(&dir, sh), "pack" => pack::run(&dir, sh), "ear" => measure::run(&dir, sh), _ => pair::run(&dir, sh) } }
            // The skimmer: records what viewers really get. "skim" keeps it going, the others are its parts.
            "skim" => plajah_playout::skim::keep(&dir, sh),
            "skim-take" | "skim-judge" | "skim-desk" => { unsafe { SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX); SetUnhandledExceptionFilter(Some(leave)); let _ = SetPriorityClass(GetCurrentProcess(), BELOW_NORMAL_PRIORITY_CLASS); }
                { let d = dir.clone(); std::thread::spawn(move || loop { std::thread::sleep(Duration::from_secs(3)); if !alive(sh.get(WATCHDOG)) && sh.get(STOP) == 0 { let _ = spawn(&d, &["skim"]); } }); }
                use plajah_playout::skim; match cmd.as_str() { "skim-take" => skim::take::run(&dir, sh, a.get(3).map_or("", |x| x), a.get(4).and_then(|x| x.parse().ok()).unwrap_or(0).min(skim::MOST - 1)), "skim-judge" => skim::judge::run(&dir, sh), _ => skim::desk::run(&dir, sh) } }
            // A radio station: "radio" keeps it on air, the others are its parts.
            "radio" => radio(&dir, sh),
            "radio-play" | "radio-cast" | "radio-ear" | "radio-desk" => { unsafe { SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX); SetUnhandledExceptionFilter(Some(leave)); let _ = WerSetFlags(WER_FAULT_REPORTING_FLAG_NOHEAP | WER_FAULT_REPORTING_FLAG_QUEUE | WER_FAULT_REPORTING(WER_FAULT_REPORTING_NO_UI as _)); } use plajah_playout::radio; match cmd.as_str() { "radio-play" => radio::player::run(&dir, sh, a.get(3).is_some_and(|x| x == "1") as usize), "radio-cast" => radio::cast::run(&dir, sh), "radio-ear" => radio::library::run(&dir, sh), _ => radio::desk::run(&dir, sh) } }
            "files" => { unsafe { SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX); let _ = SetPriorityClass(GetCurrentProcess(), BELOW_NORMAL_PRIORITY_CLASS); } plajah_playout::mover::run(&dir, sh) }
            "stop" => sh.set(STOP, 1),
            // break <folder> <0|1|front> <fault>
            "break" => if read::<Output>(&dir.join("output.json")).is_ok_and(|o| o.lab) || dir.join("station.json").exists() && plajah_playout::radio::folder::Station::load(&dir).lab { let k = match a.get(3).map(|x| x.as_str()) { Some("feed") => OUT + (sh.get(SOURCE) as usize & 1), Some(x) => x.parse().unwrap_or(sh.get(FRONT) as usize) & 3, None => sh.get(FRONT) as usize & 1 }; sh.slot(k, FAULT).store(a.get(4).and_then(|x| x.parse().ok()).unwrap_or(0), SeqCst) },
            "when" => match rundown(&dir.join("rundown.json")).map(|r| plan(r, &edits(&dir).unwrap_or_default()).0) {
                Ok(r) => for t in a[3..].iter().filter_map(|x| x.parse::<i64>().ok()) { let f = r.frame_at(t * 1000); let s = r.at(f); let _ = writeln!(std::io::stdout(), "{}", json!({"at": t, "id": s.item.as_ref().map(|i| &i.id), "path": s.item.as_ref().map(|i| &i.path), "file_frame": s.item.as_ref().map(|i| i.start + f - s.from)})); },
                Err(e) => { let _ = writeln!(std::io::stdout(), "{}", json!({"error": e})); std::process::exit(3) }
            },
            "status" => { let p = |k| json!({"pid": sh.slot(k, PID).load(SeqCst), "ready": sh.slot(k, READY).load(SeqCst) == 1, "beat_ms": ticks().saturating_sub(sh.slot(k, BEAT).load(SeqCst)), "refreshes": sh.slot(k, PULSE).load(SeqCst), "heals": sh.slot(k, HEALS).load(SeqCst)});
                let _ = std::io::stdout().write_all(json!({"front": sh.get(FRONT), "watchdog": sh.get(WATCHDOG), "link": sh.get(LINK), "files": sh.get(MOVER), "restarts": sh.get(RESTARTS), "players": [p(0), p(1)], "feeds": [p(2), p(3)], "sender": sh.get(SENDER), "source": sh.get(SOURCE)}).to_string().as_bytes()); }
            _ => std::process::exit(2),
        }
    }
    /// A player we can ask how it ended: only a held handle still knows after it is gone.
    struct Held { pid: u64, h: HANDLE }
    impl Held {
        fn hold(&mut self, pid: u64) { if pid == self.pid { return; } unsafe { if !self.h.is_invalid() { let _ = CloseHandle(self.h); } self.h = OpenProcess(PROCESS_SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION, false, pid as u32).unwrap_or_default(); } self.pid = pid; }
        /// It broke by itself: a Windows fault code, or our own "player panicked".
        fn crashed(&self) -> (bool, u32) { let mut c = 0u32; let ok = unsafe { GetExitCodeProcess(self.h, &mut c).is_ok() }; (ok && (c >= 0x8000_0000 || c == 7), c) }
    }
    /// The radio station's watchdog. Two players, and three helpers that nothing on air waits for.
    fn radio(dir: &Path, sh: &'static Shared) {
        let _one = unsafe { let m = CreateMutexW(None, true, &HSTRING::from(format!("Local\\PlajahPlayoutWatch-{:016x}", hash(&dir.to_string_lossy().to_lowercase())))); if GetLastError() == ERROR_ALREADY_EXISTS { return; } m };
        unsafe { SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED); } sh.set(STOP, 0); sh.set(WATCHDOG, std::process::id() as u64); log(dir, "watchdog", json!({"ev": "watchdog"})); let (mut born, mut quick, mut wait) = ([ticks(); 2], [0u32; 2], [0u64; 2]); let mut held = std::array::from_fn::<_, 2, _>(|_| Held { pid: 0, h: HANDLE::default() }); let mut last: Option<(u64, u64)> = None; let mut help = [0u64; 3]; let mut bell = 0;
        loop {
            if sh.get(STOP) == 1 { std::thread::sleep(Duration::from_millis(1200)); for p in [sh.slot(0, PID).load(SeqCst), sh.slot(1, PID).load(SeqCst), sh.get(SENDER), sh.get(EAR), sh.get(LINK)] { if alive(p) { end(p); } } sh.set(WATCHDOG, 0); log(dir, "watchdog", json!({"ev": "stopped"})); return; }
            for k in 0..2 {
                let pid = sh.slot(k, PID).load(SeqCst); let t = ticks(); let ready = sh.slot(k, READY).load(SeqCst) == 1; if pid != 0 { held[k].hold(pid); } let mut up = alive(pid);
                if up { let still = t.saturating_sub(sh.slot(k, BEAT).load(SeqCst)); if still > if ready { 1000 } else { 15_000 } { log(dir, "watchdog", json!({"ev": "fault", "player": k, "why": "stopped answering", "for_ms": still})); end(pid); up = false; } else if t - born[k] > 60_000 { quick[k] = 0; } } if up { continue; }
                if pid != 0 { let o = 1 - k; if sh.get(FRONT) as usize & 1 == k && sh.slot(o, READY).load(SeqCst) == 1 && alive(sh.slot(o, PID).load(SeqCst)) { sh.set(FRONT, o as u64); } let item = sh.slot(k, ITEM).load(SeqCst); for f in [PID, READY, GOOD] { sh.slot(k, f).store(0, SeqCst); } let (broke, code) = held[k].crashed(); log(dir, "watchdog", json!({"ev": "fault", "player": k, "why": "player gone", "code": format!("{code:#x}"), "front": sh.get(FRONT)}));
                    if broke && item != 0 { if last.is_some_and(|(i, at)| i == item && t - at < 10_000) && !{ POISON }.any(|p| sh.get(p) == item) { if let Some(p) = POISON.into_iter().find(|&p| sh.get(p) == 0) { sh.set(p, item); log(dir, "watchdog", json!({"ev": "skip", "why": "this piece brought down two players"})); } } last = Some((item, t)); } quick[k] = if t - born[k] < 20_000 { quick[k] + 1 } else { 0 }; wait[k] = t + [0, 0, 1000, 2000, 5000][quick[k].min(4) as usize]; sh.at(RESTARTS).fetch_add(1, SeqCst); }
                if t < wait[k] { continue; } born[k] = t; sh.slot(k, BEAT).store(t, SeqCst); sh.slot(k, FAULT).store(0, SeqCst); match spawn(dir, &["radio-play", &k.to_string()]) { Some(p) => sh.slot(k, PID).store(p as u64, SeqCst), None => wait[k] = t + 1000 }
            }
            for (i, (cmd, pid, beat, most, what)) in [("radio-cast", SENDER, SENDER_BEAT, 3000, "sending the station on"), ("radio-desk", LINK, LINK_BEAT, 15_000, "the desk"), ("radio-ear", EAR, EAR_BEAT, 60_000, "listening to the library")].into_iter().enumerate() {
                if ticks() < help[i] { continue; } help[i] = ticks() + 250; let p = sh.get(pid); let mut up = alive(p); if up && ticks().saturating_sub(sh.get(beat)) > most { end(p); up = false; log(dir, "watchdog", json!({"ev": "fault", "why": format!("{what} got stuck, starting it again")})); } if !up { if p != 0 { log(dir, "watchdog", json!({"ev": "fault", "why": format!("{what} stopped, starting it again")})); } sh.set(beat, ticks()); if let Some(p) = spawn(dir, &[cmd]) { sh.set(pid, p as u64); } help[i] = ticks() + 1500; }
            }
            plajah_playout::bell::keep(dir, sh, &mut bell); std::thread::sleep(Duration::from_millis(25));
        }
    }
    fn watchdog(dir: &Path, sh: &'static Shared) {
        // One per channel, however it was started.
        let _one = unsafe { let m = CreateMutexW(None, true, &HSTRING::from(format!("Local\\PlajahPlayoutWatch-{:016x}", hash(&dir.to_string_lossy().to_lowercase())))); if GetLastError() == ERROR_ALREADY_EXISTS { return; } m };
        sh.set(STOP, 0); sh.set(WATCHDOG, std::process::id() as u64); log(dir, "watchdog", json!({"ev": "watchdog"}));
        let (mut born, mut quick, mut wait) = ([ticks(); 4], [0u32; 4], [0u64; 4]); let mut last: Option<(u64, u64)> = None; let mut held = std::array::from_fn::<_, 4, _>(|_| Held { pid: 0, h: HANDLE::default() });
        let screen = read::<Output>(&dir.join("output.json")).map_or(true, |o| o.screen); let (mut feed, mut feed_seen, mut feed_look, mut send_wait) = (Feed::default(), None, 0u64, 0u64);
        let door = read::<Output>(&dir.join("output.json")).map_or(0, |o| o.link); let (mut link_wait, mut files_wait) = (0u64, 0u64); let mut help_wait = [0u64; 3]; let mut bell = 0;
        // With a second machine: nothing is sent until the two have spoken.
        if !read::<Feed>(&dir.join("outputs.json")).is_ok_and(|f| f.pairs()) { sh.set(HOLD, 0); } else if !alive(sh.get(PAIR)) { sh.set(HOLD, 1); }
        loop {
            if sh.get(STOP) == 1 { std::thread::sleep(Duration::from_millis(1500)); for k in 0..4 { let p = sh.slot(k, PID).load(SeqCst); if alive(p) { end(p); } } for k in [SENDER, PACKER, EAR, PAIR] { let p = sh.get(k); if alive(p) { end(p); } } sh.set(WATCHDOG, 0); log(dir, "watchdog", json!({"ev": "stopped"})); return; }
            // The live feed's settings. A different picture means different encoders; a different place is the sender's own business.
            if ticks() >= feed_look { feed_look = ticks() + 500; let f = dir.join("outputs.json"); let st = std::fs::metadata(&f).and_then(|m| m.modified()).ok(); if st != feed_seen { if let Ok(x) = read::<Feed>(&f).or_else(|e| if feed_seen.is_none() { read(&dir.join("outputs.last-good.json")) } else { Err(e) }) { if x.config() != feed.config() { for k in OUT..OUT + 2 { let p = sh.slot(k, PID).load(SeqCst); if alive(p) { end(p); } sh.slot(k, PID).store(0, SeqCst); sh.slot(k, READY).store(0, SeqCst); } } feed_seen = st; feed = x; } else if st.is_none() { feed_seen = None; feed = Feed::default(); } } }
            let wanted = [screen, screen, feed.active(), feed.active() && feed.spare];
            for k in 0..4 {
                if !wanted[k] { let p = sh.slot(k, PID).load(SeqCst); if p != 0 { if alive(p) { end(p); } sh.slot(k, PID).store(0, SeqCst); for f in [READY, GOOD, ITEM] { sh.slot(k, f).store(0, SeqCst); } } continue; }
                let pid = sh.slot(k, PID).load(SeqCst); let t = ticks(); let ready = sh.slot(k, READY).load(SeqCst) == 1; let other = k ^ 1; let screens = k < OUT;
                if pid != 0 { held[k].hold(pid); }
                let mut up = alive(pid);
                if up {
                    let still = t.saturating_sub(sh.slot(k, BEAT).load(SeqCst));
                    // With nobody behind it, ending a player is a sure hole of over a second: give it longer to catch up.
                    let backed = sh.slot(other, READY).load(SeqCst) == 1 && t.saturating_sub(sh.slot(other, BEAT).load(SeqCst)) < 300;
                    if still > if !ready { 15_000 } else if !screens { 2500 } else if backed { 700 } else { 3000 } { log(dir, "watchdog", json!({"ev": "fault", "player": k, "why": if screens { "stopped answering" } else { "an encoder of the live feed stopped answering" }, "for_ms": still})); end(pid); up = false; }
                    else if t - born[k] > 60_000 { quick[k] = 0; }
                }
                if up { continue; }
                if pid != 0 {
                    // It died. The other one is already on screen; make that official and replace it.
                    if screens && sh.slot(other, READY).load(SeqCst) == 1 && alive(sh.slot(other, PID).load(SeqCst)) { sh.set(FRONT, other as u64); }
                    let item = sh.slot(k, ITEM).load(SeqCst); sh.slot(k, PID).store(0, SeqCst); sh.slot(k, READY).store(0, SeqCst); sh.slot(k, GOOD).store(0, SeqCst);
                    log(dir, "watchdog", json!({"ev": "fault", "player": k, "why": if screens { "player gone" } else { "an encoder of the live feed was replaced" }, "code": format!("{:#x}", held[k].crashed().1), "front": sh.get(FRONT)}));
                    // Two deaths on one item, close together, with nobody else to blame: that item is the cause.
                    let crash = held[k].crashed().0 && item != 0 && item != hash("fill");
                    if crash && last.is_some_and(|(i, at)| i == item && t - at < 10_000) && !{ POISON }.any(|p| sh.get(p) == item) { if let Some(p) = POISON.into_iter().find(|&p| sh.get(p) == 0) { sh.set(p, item); log(dir, "watchdog", json!({"ev": "skip", "why": "this item brought down two players"})); } }
                    if crash { last = Some((item, t)); } quick[k] = if t - born[k] < 20_000 { quick[k] + 1 } else { 0 };
                    wait[k] = t + [0, 0, 1000, 2000, 5000][quick[k].min(4) as usize]; sh.at(RESTARTS).fetch_add(1, SeqCst);
                }
                if t < wait[k] { continue; }
                born[k] = t; sh.slot(k, BEAT).store(t, SeqCst); sh.slot(k, FAULT).store(0, SeqCst);
                match if screens { spawn(dir, &["player", &k.to_string()]) } else { spawn(dir, &["feed", &(k - OUT).to_string()]) } { Some(p) => sh.slot(k, PID).store(p as u64, SeqCst), None => wait[k] = t + 1000 }
            }
            // Whoever sends the live feed out. What it missed while it was away is still in the encoders' memory.
            let p = sh.get(SENDER); if feed.active() { if ticks() >= send_wait {
                let mut up = alive(p); if up && ticks().saturating_sub(sh.get(SENDER_BEAT)) > 5000 { end(p); up = false; log(dir, "watchdog", json!({"ev": "fault", "why": "the live feed's sender got stuck, starting it again"})); }
                if !up { sh.set(SENDER_BEAT, ticks()); if let Some(p) = spawn(dir, &["send"]) { sh.set(SENDER, p as u64); } send_wait = ticks() + 1000; }
            } } else if p != 0 { if !alive(p) || ticks().saturating_sub(sh.get(SENDER_BEAT)) > 5000 { end(p); sh.set(SENDER, 0); let _ = std::fs::remove_file(dir.join("sending.json")); } }
            // Those who help the live feed. None of them can stop it: the worst one of them can do is be started again.
            for (i, (cmd, pid, beat, on, most, what)) in [("pair", PAIR, PAIR_BEAT, feed.pairs(), 15_000, "the link to the other machine"), ("pack", PACKER, PACKER_BEAT, feed.packs(), 6000, "making pieces for TV platforms"), ("ear", EAR, EAR_BEAT, feed.active() && feed.loud.is_some(), 60_000, "listening to the films")].into_iter().enumerate() {
                if ticks() < help_wait[i] { continue; } help_wait[i] = ticks() + 500; let p = sh.get(pid); let mut up = alive(p); if up && ticks().saturating_sub(sh.get(beat)) > most { end(p); up = false; if on { log(dir, "watchdog", json!({"ev": "fault", "why": format!("{what} got stuck, starting it again")})); } }
                if on && !up { sh.set(beat, ticks()); if let Some(p) = spawn(dir, &[cmd]) { sh.set(pid, p as u64); } help_wait[i] = ticks() + 1500; } if !on { if cmd == "pair" { sh.set(HOLD, 0); } if p != 0 { if up { end(p); } sh.set(pid, 0); let _ = std::fs::remove_file(dir.join(match cmd { "pair" => "pair.json", "pack" => "packing.json", _ => "listen.now" })); } }
            }
            plajah_playout::bell::keep(dir, sh, &mut bell);
            // The control room's end of things. Never more than a convenience: players first.
            if door != 0 && ticks() >= link_wait {
                link_wait = ticks() + 1000; let p = sh.get(LINK); let mut up = alive(p);
                if up && ticks().saturating_sub(sh.get(LINK_BEAT)) > 15_000 { end(p); up = false; log(dir, "watchdog", json!({"ev": "fault", "why": "the control link stopped answering, starting another"})); }
                if !up { sh.set(LINK_BEAT, ticks()); if let Some(p) = spawn(dir, &["link"]) { sh.set(LINK, p as u64); } link_wait = ticks() + 3000; }
            }
            // Whoever keeps the disk stocked. A copy it was in the middle of carries on where it was.
            if ticks() >= files_wait {
                files_wait = ticks() + 1000; let p = sh.get(MOVER); let mut up = alive(p);
                if up && ticks().saturating_sub(sh.get(MOVER_BEAT)) > 120_000 { end(p); up = false; log(dir, "watchdog", json!({"ev": "fault", "why": "fetching files got stuck, starting it again"})); }
                if !up && dir.join("storage.json").exists() { sh.set(MOVER_BEAT, ticks()); if let Some(p) = spawn(dir, &["files"]) { sh.set(MOVER, p as u64); } files_wait = ticks() + 3000; }
            }
            std::thread::sleep(Duration::from_millis(25));
        }
    }

    unsafe extern "system" fn proc_(h: HWND, m: u32, w: WPARAM, l: LPARAM) -> LRESULT { match m { WM_CLOSE => LRESULT(0), WM_SETCURSOR => { SetCursor(None); LRESULT(1) } _ => DefWindowProcW(h, m, w, l) } }
    /// Windows keeps a crashed program on screen for up to three seconds while it writes a report. Leave at once
    /// instead: the player behind is already showing the same picture, and the watchdog logs the code.
    unsafe extern "system" fn leave(p: *const EXCEPTION_POINTERS) -> i32 { let c = p.as_ref().and_then(|p| p.ExceptionRecord.as_ref()).map_or(0xC000_0005, |r| r.ExceptionCode.0 as u32); let _ = TerminateProcess(GetCurrentProcess(), c); 1 }
    fn player(dir: &Path, sh: &'static Shared, k: usize) { unsafe {
        SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX); SetUnhandledExceptionFilter(Some(leave));
        // The few kinds of crash that go straight to Windows: keep its report as small and quick as it can be.
        let _ = WerSetFlags(WER_FAULT_REPORTING_FLAG_NOHEAP | WER_FAULT_REPORTING_FLAG_DISABLE_THREAD_SUSPENSION | WER_FAULT_REPORTING_FLAG_QUEUE | WER_FAULT_REPORTING(WER_FAULT_REPORTING_NO_UI as _) | WER_FAULT_REPORTING(128 | 256) /* no snapshot */);
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        let _ = SetPriorityClass(GetCurrentProcess(), HIGH_PRIORITY_CLASS);
        let o: Output = match read(&dir.join("output.json")) { Ok(o) => o, Err(e) => { log(dir, "player", json!({"ev": "fault", "why": format!("output.json: {e}")})); std::process::exit(4) } };
        let inst: HINSTANCE = GetModuleHandleW(None).map(Into::into).unwrap_or_default();
        RegisterClassW(&WNDCLASSW { lpfnWndProc: Some(proc_), hInstance: inst, lpszClassName: w!("PlajahPlayout"), ..Default::default() });
        let title = HSTRING::from(if o.name.is_empty() { "Plajah playout" } else { &o.name });
        // Hidden until it has a picture: a new player must never cover the one on air with an empty window.
        let Ok(hw) = CreateWindowExW(WS_EX_NOACTIVATE | WS_EX_TOPMOST | WS_EX_TOOLWINDOW, w!("PlajahPlayout"), &title, WS_POPUP, o.x, o.y, o.w as i32, o.h as i32, None, None, inst, None) else { std::process::exit(5) };
        sh.slot(k, WINDOW).store(hw.0 as u64, SeqCst); UI.store(ticks(), SeqCst); SetTimer(hw, 1, 100, None);
        let (d, h) = (dir.to_path_buf(), hw.0 as usize); std::thread::spawn(move || control(&d, sh, k, o, HWND(h as _)));
        let mut m = MSG::default(); while GetMessageW(&mut m, None, 0, 0).as_bool() { UI.store(ticks(), SeqCst); DispatchMessageW(&m); }
    } }

    fn control(dir: &Path, sh: &'static Shared, k: usize, o: Output, hw: HWND) {
        let who = format!("player{k}:{}", std::process::id()); let file = dir.join("rundown.json"); let copy = dir.join("rundown.last-good.json");
        let stamp = || std::fs::metadata(&file).and_then(|m| m.modified()).ok();
        let good = |p: &Path| rundown(p);
        let mut seen = stamp();
        // A damaged list at start: use the last one that worked, and if there is none, filler and slate still go out.
        let rd = good(&file).or_else(|e| { log(dir, &who, json!({"ev": "fault", "why": format!("rundown: {e}")})); good(&copy) }).unwrap_or(Rundown { rate: (60, 1), begins: 0, repeat: false, filler: None, items: vec![], breaks: vec![] });
        // Damaged changes at start: the rundown runs as planned, and the log says so.
        let mut ed = edits(dir).unwrap_or_else(|e| { log(dir, &who, json!({"ev": "fault", "why": format!("operator changes could not be read: {e}")})); Default::default() }); let mut turn = sh.get(EDITS); let mut rd = rd;
        let picture = Shared::picture(&dir.to_string_lossy().to_lowercase()).ok(); let (mut peak, mut heard) = (0f32, ticks());
        let mut air = Air::new(Screen { hwnd: hw, w: o.w, h: o.h, at: (o.x + o.w as i32 / 2, o.y + o.h as i32 / 2), hz: o.hz, sound: o.sound.as_ref().map(|s| if o.lab { s.replace("{player}", &format!("{k}-{}", std::process::id())) } else { s.clone() }), front: Some(|| SH.get().is_some_and(|s| s.get(FRONT) == ME.load(SeqCst) && SHOWN.load(SeqCst) == 1)), told: false }, plan(rd.clone(), &ed).0); ME.store(k as u64, SeqCst);
        air.skip = poisoned;
        unsafe { SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED); }
        let mut wall = Wall::new(now(), utc()); let (mut slow, mut shown) = (0u64, false); let began = ticks(); let (mut bad, mut was, mut mute) = (0u64, 2usize, false);
        loop {
            if sh.get(STOP) == 1 { std::process::exit(0); }
            let s = now(); let (t, jumped) = wall.at(s, utc()); let ms = ticks();
            if jumped { log(dir, &who, json!({"ev": "clock", "why": "this computer's clock was more than 5 s out"})); }
            let front = sh.get(FRONT) as usize == k;
            // The operator changed something: both players see it within a few milliseconds of each other.
            if sh.get(EDITS) != turn { turn = sh.get(EDITS); match edits(dir) { Ok(e) => { ed = e; let (p, ok) = plan(rd.clone(), &ed); if !ok { log(dir, &who, json!({"ev": "fault", "why": "operator changes could not be worked out, following the rundown"})); } air.set(p); } Err(e) => log(dir, &who, json!({"ev": "fault", "why": format!("operator changes refused, keeping the earlier ones: {e}")})) } }
            // A panic in here is a bug, and a fresh process is the cure; the player behind covers the gap.
            match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| air.tick(t, s))) { Ok(Ok(())) => {} Ok(Err(e)) => { log(dir, &who, json!({"ev": "fault", "why": e})); std::process::exit(6) } Err(_) => { log(dir, &who, json!({"ev": "fault", "why": "player panicked"})); std::process::exit(7) } }
            // Unwell for a moment while the player behind is fine: let it through at once, repair out of sight.
            let other = sh.slot(1 - k, GOOD).load(SeqCst) == 1 && sh.slot(1 - k, READY).load(SeqCst) == 1 && ms.saturating_sub(sh.slot(1 - k, BEAT).load(SeqCst)) < 300;
            sh.slot(k, GOOD).store(air.good as u64, SeqCst); if air.good { bad = 0; } else if bad == 0 { bad = ms; }
            if shown && front && other && !air.good && (air.engine().is_none() || ms - bad > 100) { sh.set(FRONT, 1 - k as u64); log(dir, &who, json!({"ev": "handover", "why": "the other player is in better shape"})); }
            // And the other way round: the front one has gone quiet. Windows can hold a crashed program on screen for
            // a second or more, so do not wait for it to be gone. At worst this swaps two equal pictures.
            // Not at our best ourselves? Still better than a frozen picture, a moment later.
            let quiet = ms.saturating_sub(sh.slot(1 - k, BEAT).load(SeqCst));
            if shown && !front && (air.good && quiet > 150 || air.engine().is_some() && quiet > 250) { sh.set(FRONT, k as u64); log(dir, &who, json!({"ev": "handover", "why": "the front player went quiet"})); }
            SHOWN.store(shown as u64, SeqCst);
            if let Some(e) = air.engine() {
                e.tap.on.store(front && shown && ms.saturating_sub(sh.get(WATCHED)) < 2000, SeqCst);
                if e.tap.fresh.swap(false, SeqCst) { if let (Some(p), Ok(b)) = (&picture, e.tap.pic.try_lock()) { p.put_picture(&b); } }
                if ms - heard >= 50 { heard = ms; peak = (peak * 0.82).max(f32::from_bits(e.meter.peak.swap(0, SeqCst))); sh.slot(k, PEAK).store(peak.to_bits() as u64, SeqCst); }
            }
            let f = sh.get(FRONT) as usize; if shown && f != was { behind(sh, k, hw, false); was = f; }
            if air.jams >= 2 && f != k && other { log(dir, &who, json!({"ev": "fault", "why": "decoders stopped answering, starting afresh"})); std::process::exit(8) }
            for mut e in air.events.drain(..) { e["front"] = json!(front); log(dir, &who, e); }
            sh.slot(k, ITEM).store(if air.key().is_empty() { 0 } else { hash(air.key()) }, SeqCst); sh.slot(k, PULSE).store(air.pulse(), SeqCst); sh.slot(k, HEALS).store(air.heals, SeqCst);
            // Alive means the picture moves and the window answers, not merely that this loop runs.
            if ms.saturating_sub(UI.load(SeqCst)) < 2000 { sh.slot(k, BEAT).store(ms, SeqCst); }
            if !shown && (!air.key().is_empty() || ms - began > 4000) { std::thread::sleep(Duration::from_millis(60)); behind(sh, k, hw, true); shown = true; sh.slot(k, READY).store(1, SeqCst); log(dir, &who, json!({"ev": "ready"})); }
            if ms - slow > 1000 {
                slow = ms;
                if shown { behind(sh, k, hw, false); }
                // No sound card, or it stopped asking. The engine keeps trying to open one; the log says since when.
                let q = air.quiet_for(s) > 3.0; if q != mute { mute = q; log(dir, &who, json!({"ev": if q { "fault" } else { "sound" }, "why": if q { "no sound output" } else { "sound is back" }})); }
                if stamp() != seen { std::thread::sleep(Duration::from_millis(30)); seen = stamp(); match good(&file) { Ok(r) => { rd = r; air.set(plan(rd.clone(), &ed).0); if front { let _ = std::fs::copy(&file, &copy); } } Err(e) => log(dir, &who, json!({"ev": "fault", "why": format!("new rundown refused, keeping the old one: {e}")})) } }
                if shown && !alive(sh.get(WATCHDOG)) && sh.get(STOP) == 0 && (front || !alive(sh.slot(1 - k, PID).load(SeqCst))) { log(dir, &who, json!({"ev": "fault", "why": "watchdog gone, starting another"})); let _ = spawn(dir, &["run"]); }
            }
            if o.lab { match sh.slot(k, FAULT).swap(0, SeqCst) { 1 => plajah_playout::clip::HANG.store(true, SeqCst), 2 => { if let Some(e) = air.engine() { e.break_it() } } 3 => std::process::abort(), 6 => unsafe { std::ptr::null_mut::<u32>().write_volatile(1) }, 4 => std::thread::sleep(Duration::from_secs(60)), 5 => plajah_playout::clip::HANG.store(false, SeqCst), _ => {} } }
            std::thread::sleep(Duration::from_millis(15));
        }
    }
    /// The player that is not in front keeps its window right behind the one that is.
    fn behind(sh: &Shared, k: usize, hw: HWND, show: bool) { unsafe {
        let front = sh.get(FRONT) as usize; let f = SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_ASYNCWINDOWPOS | if show { SWP_SHOWWINDOW } else { SET_WINDOW_POS_FLAGS(0) };
        let other = HWND(sh.slot(1 - k, WINDOW).load(SeqCst) as _);
        if front != k && sh.slot(1 - k, READY).load(SeqCst) == 1 && IsWindow(other).as_bool() { let _ = SetWindowPos(hw, other, 0, 0, 0, 0, f); } else { if show { sh.set(FRONT, k as u64); } let _ = SetWindowPos(hw, HWND_TOPMOST, 0, 0, 0, 0, f); }
    } }
}
