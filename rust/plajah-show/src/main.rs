//! plajah-show: plays a live set.
//!
//!   plajah-show run <folder>      start the show in this folder (show.json) and keep it running
//!   plajah-show open <folder>     the address of its control page
//!   plajah-show stop <folder>     end it
//!   plajah-show check <folder>    load every song and say what is wrong
//!   plajah-show devices           sound and MIDI outputs on this computer
//!   plajah-show tap <seconds> <file.wav> [device]    record what a Windows output is playing
use plajah_show::{asio, midi, os, player::{self, log}, shared::*, show::*, spawn, wasapi};
use serde_json::json;
use std::{path::{Path, PathBuf}, time::Duration};

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect(); let s: Vec<&str> = a.iter().map(String::as_str).collect();
    let folder = |d: &str| -> PathBuf { std::fs::canonicalize(d).unwrap_or_else(|e| { eprintln!("{d}: {e}"); std::process::exit(2) }) };
    let mem = |d: &Path| Shared::open(&d.to_string_lossy().to_lowercase()).expect("shared memory");
    let code = match s[..] {
        ["run", d] => { let d = folder(d); let sh = mem(&d); watchdog(&d, sh); 0 }
        ["play", d] => { let d = folder(d); let sh = mem(&d); player::run(&d, sh) }
        ["open", d] => { let v: serde_json::Value = json(&folder(d).join("link.json")).unwrap_or_default(); println!("http://127.0.0.1:{}/#{}", v["port"], v["key"].as_str().unwrap_or("")); 0 }
        ["stop", d] => { let d = folder(d); let sh = mem(&d); let up = |s: &Shared| os::alive(s.get(WATCHDOG)) || os::alive(s.get(PID)); if up(sh) { sh.set(STOP, 1); for _ in 0..60 { if !up(sh) { break; } std::thread::sleep(Duration::from_millis(50)); } } up(sh) as i32 }
        ["check", d] => { let d = folder(d); match Show::read(&d) { Err(e) => { println!("{e}"); 1 } Ok(s) => { let mut bad = 0; for i in 0..s.songs.len() { match s.load(&d, i, s.rate) { Ok(l) => { println!("{}. {}: {} sections, {} bars, {} stems, {} MB, {}", i + 1, l.meta.title, l.sections.len(), l.lines.len() - 1, l.stems.len(), l.meta.bytes / 1_048_576, if l.meta.notes.is_empty() { "ready" } else { "check this:" }); for n in &l.meta.notes { bad = 1; println!("   {n}"); } } Err(e) => { bad = 1; println!("{}. {e}", i + 1); } } } bad } } }
        ["devices"] => { println!("ASIO drivers (installed, not necessarily connected):"); for d in asio::list() { println!("  {}", d.0); } println!("Windows outputs:"); for d in wasapi::list() { println!("  {}", d.0); } println!("MIDI outputs:"); for d in midi::list() { println!("  {d}"); } 0 }
        ["tap", secs, to] | ["tap", secs, to, _] => { match wasapi::tap(s.get(3).copied().unwrap_or(""), secs.parse().unwrap_or(5.0), Path::new(to)) { Ok(()) => 0, Err(e) => { eprintln!("{e}"); 1 } } }
        _ => { eprintln!("plajah-show run | open | stop | check <folder>, or devices"); 2 }
    };
    std::process::exit(code);
}

fn watchdog(dir: &Path, sh: &'static Shared) {
    if !os::only(&format!("Local\\PlajahShowWatch-{:016x}", hash(&dir.to_string_lossy().to_lowercase()))) { return; }
    sh.set(STOP, 0); sh.set(WATCHDOG, std::process::id() as u64); log(dir, "watchdog", json!({"ev": "watchdog"})); let (mut born, mut quick, mut wait) = (ticks(), 0usize, 0);
    let mut spared = 0; let mut last = ticks();
    loop {
        std::thread::sleep(Duration::from_millis(3)); let t = ticks(); let pid = sh.get(PID); let mut up = os::alive(pid); let spare = sh.get(SPARE); let standing = os::alive(spare);
        if sh.get(STOP) == 1 { for _ in 0..100 { if !os::alive(pid) && !os::alive(spare) { break; } std::thread::sleep(Duration::from_millis(10)); } for p in [pid, spare] { if os::alive(p) { os::end(p); } } for w in [PID, SPARE, READY, WATCHDOG] { sh.set(w, 0); } log(dir, "watchdog", json!({"ev": "stopped"})); return; }
        let ready = standing && sh.get(READY) == spare; let still = t.saturating_sub(sh.get(BEAT));
        // If this loop was held up as well, the whole computer was: that is nobody's fault.
        let held = t - last > 100; last = t;
        // Opening a driver may take a while. Once sound runs, being silent this long is a hang.
        if up && !held && still > if sh.get(PHASE) != 2 { 20_000 } else if ready { 300 } else { 1000 } { log(dir, "watchdog", json!({"ev": "fault", "why": "the player stopped answering", "for_ms": still})); os::end(pid); up = false; }
        if up {
            if t - born > 30_000 { quick = 0; }
            if !standing && t >= spared { sh.set(READY, 0); if let Some(p) = spawn(dir, "play") { sh.set(SPARE, p as u64); } spared = t + 3000; }
            continue;
        }
        if pid != 0 { sh.at(RESTARTS).fetch_add(1, std::sync::atomic::Ordering::SeqCst); quick = if t - born < 10_000 { quick + 1 } else { 0 }; wait = t + [0, 0, 250, 1000, 3000][quick.min(4)]; }
        // Somebody is ready: no waiting, however often this happens.
        if standing && (ready || t >= wait) { born = t; sh.set(BEAT, t); sh.set(PHASE, 1); sh.set(SPARE, 0); sh.set(PID, spare); spared = t + 500; log(dir, "watchdog", json!({"ev": "fault", "why": "the player is gone, the one standing by took over", "ready": ready})); continue; }
        if pid != 0 { sh.set(PID, 0); log(dir, "watchdog", json!({"ev": "fault", "why": "the player is gone, starting another"})); }
        if t < wait { continue; }
        born = t; sh.set(BEAT, t); sh.set(PHASE, 1); match spawn(dir, "play") { Some(p) => sh.set(PID, p as u64), None => wait = t + 1000 }
    }
}
