//! What the control page and Chora talk to. This computer only, with a key, and only pages we know.
use crate::{engine::Cmd, os, player::*, shared::*, show::*};
use serde_json::{json, Value};
use std::{io::{BufRead, BufReader, Read, Write}, net::{TcpListener, TcpStream}, sync::{atomic::{AtomicUsize, Ordering::*}, Arc}, time::Duration};

pub fn serve(p: Arc<Player>) {
    let file = p.dir.join("link.json"); let old: Value = json(&file).unwrap_or_default(); let key = old["key"].as_str().filter(|k| k.len() == 48).map(String::from).unwrap_or_else(os::random);
    let last = p.sh.get(PORT) as u16; let try_ = || (last != 0).then_some(last).into_iter().chain(47810..47830).find_map(|n| TcpListener::bind(("127.0.0.1", n)).ok());
    // After a crash the old address may need a moment to come free; the page that is open expects it.
    let l = if last != 0 { (0..20).find_map(|_| TcpListener::bind(("127.0.0.1", last)).ok().or_else(|| { std::thread::sleep(Duration::from_millis(100)); None })).or_else(try_) } else { try_() };
    let Some(l) = l else { log(&p.dir, "player", json!({"ev": "fault", "why": "no free port for the controls"})); return };
    let port = l.local_addr().map_or(0, |a| a.port()); p.sh.set(PORT, port as u64); let _ = std::fs::write(&file, json!({"port": port, "key": key}).to_string());
    let busy = Arc::new(AtomicUsize::new(0));
    for c in l.incoming().flatten() {
        if busy.load(SeqCst) > 24 { continue; } busy.fetch_add(1, SeqCst); let (p, k, b) = (p.clone(), key.clone(), busy.clone());
        std::thread::spawn(move || { let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| talk(&p, &k, port, c))); b.fetch_sub(1, SeqCst); });
    }
}
fn talk(p: &Player, key: &str, port: u16, c: TcpStream) -> std::io::Result<()> {
    c.set_nodelay(true)?; c.set_read_timeout(Some(Duration::from_secs(20)))?; c.set_write_timeout(Some(Duration::from_secs(5)))?; let mut w = c.try_clone()?; let mut r = BufReader::new(c);
    loop {
        let mut line = String::new(); if (&mut r).take(8192).read_line(&mut line)? == 0 { return Ok(()); } let mut it = line.split(' '); let (verb, path) = (it.next().unwrap_or("").to_string(), it.next().unwrap_or("").to_string());
        let (mut host, mut from, mut has, mut len) = (String::new(), None, String::new(), 0usize);
        for _ in 0..100 { let mut h = String::new(); (&mut r).take(8192).read_line(&mut h)?; let h = h.trim_end(); if h.is_empty() { break; } if let Some((a, b)) = h.split_once(':') { let b = b.trim(); match a.to_ascii_lowercase().as_str() { "host" => host = b.into(), "origin" => from = Some(b.to_string()), "x-key" => has = b.into(), "content-length" => len = b.parse().unwrap_or(0), _ => {} } } }
        if len > 65536 { return Ok(()); } let mut body = vec![0; len]; r.read_exact(&mut body)?;
        let own = [format!("127.0.0.1:{port}"), format!("localhost:{port}")]; let ours = |o: &str| own.iter().any(|h| o == format!("http://{h}")) || p.show.origins.iter().any(|x| x == o);
        let cors = from.as_deref().filter(|o| ours(o)).map(|o| format!("Access-Control-Allow-Origin: {o}\r\nAccess-Control-Allow-Headers: x-key, content-type\r\nAccess-Control-Allow-Private-Network: true\r\nVary: Origin\r\n")).unwrap_or_default();
        let same = has.len() == key.len() && has.bytes().zip(key.bytes()).fold(0, |a, (x, y)| a | (x ^ y)) == 0;
        let (code, kind, out) = if !own.contains(&host) || from.as_deref().is_some_and(|o| !ours(o)) { (403, "text/plain", b"no".to_vec()) }
            else if verb == "OPTIONS" { (204, "text/plain", vec![]) }
            else if verb == "GET" && path == "/" { (200, "text/html; charset=utf-8", include_bytes!("page.html").to_vec()) }
            else if !same { (401, "text/plain", b"key".to_vec()) }
            else if verb == "GET" && path == "/state" { (200, "application/json", state(p).to_string().into_bytes()) }
            else if verb == "POST" && path == "/do" { match act(p, serde_json::from_slice(&body).unwrap_or_default()) { Ok(()) => (200, "application/json", b"{\"ok\":true}".to_vec()), Err(e) => (400, "application/json", json!({"why": e}).to_string().into_bytes()) } }
            else { (404, "text/plain", vec![]) };
        w.write_all(format!("HTTP/1.1 {code} -\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: default-src 'self' 'unsafe-inline'; frame-ancestors 'none'\r\n{cors}\r\n", out.len()).as_bytes())?; w.write_all(&out)?;
    }
}
fn act(p: &Player, v: Value) -> Result<(), String> {
    let n = |k: &str| v[k].as_u64().map(|x| x as usize); let now = p.sh.now().unwrap_or_default(); let sent = |c| if p.send(c) { Ok(()) } else { Err("the player is not answering".to_string()) };
    let section = || -> Result<usize, String> { let i = n("section").ok_or("which section?")?; if p.metas.lk().get(&now.song).is_some_and(|m| i < m.sections.len()) { Ok(i) } else { Err("no such section".into()) } };
    let flip = |word: usize, i: usize, on: bool| { if on { p.sh.at(word).fetch_or(1 << i, SeqCst); } else { p.sh.at(word).fetch_and(!(1 << i), SeqCst); } };
    match v["do"].as_str().unwrap_or("") {
        "play" => sent(Cmd::Play(if v["section"].is_null() { None } else { Some(section()?) })),
        "stop" => sent(Cmd::Stop),
        "jump" => sent(Cmd::Jump(section()?, v["when"] == "bar")),
        "stay" => sent(Cmd::Stay),
        "loop" => sent(Cmd::Loop(v["on"].as_bool().ok_or("on or off?")?)),
        "song" => { let i = n("song").filter(|i| *i < p.show.songs.len()).ok_or("no such song")?; *p.want.lk() = Some(i as u32); Ok(()) }
        "bus" => { let i = n("bus").filter(|i| *i < p.show.buses.len()).ok_or("no such bus")?; if let Some(g) = v["gainDb"].as_f64() { if !g.is_finite() { return Err("bad level".into()); } let g = if g <= -60.0 { 0.0 } else { db(g.min(6.0) as f32) }; p.sh.set(BUS_GAIN + i, g.to_bits() as u64); } if let Some(m) = v["mute"].as_bool() { flip(BUS_MUTE, i, m); } Ok(()) }
        "stem" => { let i = n("stem").filter(|i| *i < STEMS).ok_or("no such stem")?; flip(STEM_MUTE, i, v["mute"].as_bool().ok_or("mute or not?")?); Ok(()) }
        x => Err(format!("cannot \"{x}\"")),
    }
}
fn state(p: &Player) -> Value {
    let sh = p.sh; let now = sh.now().unwrap_or_default(); let m = p.metas.lk().get(&now.song).cloned(); let s = p.sound.lk().clone(); let rate = p.rate.load(SeqCst).max(1); let peaks: Vec<f32> = (0..p.show.buses.len()).map(|b| f32::from_bits(sh.get(PEAK + b) as u32)).collect();
    let bad = p.bad.lk().clone(); let g = |i| sh.get(i);
    let mut v = json!({"show": p.show.name, "playing": now.playing, "looping": now.looping, "song": now.song, "next": *p.next.lk(), "section": now.section, "queued": now.queued, "quick": now.quick != 0,
        "songs": p.titles.iter().enumerate().map(|(i, t)| json!({"title": t.as_ref().unwrap_or(&p.show.songs[i]), "why": t.as_ref().err().or(bad.get(&(i as u32)))})).collect::<Vec<_>>(),
        "buses": p.show.buses.iter().enumerate().map(|(i, b)| json!({"name": b.name, "out": b.out, "gain": sh.gain(i), "mute": g(BUS_MUTE) >> i & 1 == 1, "peak": peaks[i]})).collect::<Vec<_>>(),
        "midi": p.show.midi.iter().zip(&p.midi).map(|(d, s)| json!({"name": d.name, "device": d.device, "clock": d.clock, "state": (["missing", "open", "busy"][s.load(Relaxed).min(2) as usize])})).collect::<Vec<_>>(),
        "sound": {"ok": s.ok && g(PHASE) == 2, "name": s.name, "why": s.why, "channels": s.channels, "block": s.block, "latencyMs": s.latency_ms, "rate": rate},
        "health": {"pid": std::process::id(), "watchdog": os::alive(g(WATCHDOG)), "watchdogPid": g(WATCHDOG), "standby": g(READY) != 0 && g(READY) == g(SPARE), "restarts": g(RESTARTS), "slips": g(SLIPS), "gaps": g(GAPS), "late": g(LATE), "worstUs": g(WORST), "blocks": g(BLOCKS), "skips": g(SKIPS), "skippedMs": g(SKIPPED_MS), "aheadMs": (now.qpc - qpc()) as f64 * 1e3 / freq() as f64, "midiSent": g(MIDI_SENT), "midiLate": g(MIDI_LATE), "midiWorstUs": g(MIDI_WORST), "midiLost": g(MIDI_LOST)}});
    if let Some(m) = m {
        // What the room hears at this moment, not what was last computed.
        let ahead = if now.playing { ((now.qpc - qpc()) as i128 * rate as i128 / freq() as i128) as i64 } else { 0 }; let heard = (now.pos as i64 - if now.count == 0 { ahead } else { 0 }).max(0) as u64;
        let b = m.lines.partition_point(|&l| l <= heard).clamp(1, m.lines.len() - 1) - 1; let (a, z) = (m.lines[b], m.lines[b + 1]); let bar = m.bars[b]; let part = ((heard.max(a) - a) as f64 / (z - a) as f64).min(0.9999);
        v["bar"] = json!(b + 1); v["beat"] = json!(part * bar.num as f64); v["num"] = json!(bar.num); v["den"] = json!(bar.den); v["bpm"] = json!(m.tempo.bpm(bar.beat + part * bar.num as f64 * 4.0 / bar.den as f64)); v["countMs"] = json!(now.count * 1000 / rate as u64);
        v["secs"] = json!(heard as f64 / rate as f64); v["length"] = json!(*m.lines.last().unwrap() as f64 / rate as f64); v["title"] = json!(m.title); v["notes"] = json!(m.notes); v["mb"] = json!(m.bytes / 1_048_576);
        let mut at = 0; v["sections"] = m.sections.iter().map(|s| { let x = json!({"name": s.0, "bars": s.1, "from": at + 1}); at += s.1; x }).collect(); v["stems"] = m.stems.iter().enumerate().map(|(i, s)| json!({"name": s.0, "bus": s.1, "mute": g(STEM_MUTE) >> i & 1 == 1})).collect();
    }
    v
}
