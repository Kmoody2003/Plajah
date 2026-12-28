//! bench <clip> [seconds] [w] [h] [second clip to dissolve to]: plays in a small window that never takes focus.
#[cfg(windows)]
fn main() { unsafe {
    use plajah_playout::engine::*; use windows::{core::*, Win32::{Foundation::*, UI::WindowsAndMessaging::*, System::LibraryLoader::GetModuleHandleW}};
    unsafe extern "system" fn p(h: HWND, m: u32, w: WPARAM, l: LPARAM) -> LRESULT { DefWindowProcW(h, m, w, l) }
    let a: Vec<String> = std::env::args().collect(); let num = |i: usize, d: u32| a.get(i).and_then(|v| v.parse().ok()).unwrap_or(d);
    let (secs, w, h) = (num(2, 8), num(3, 1280), num(4, 720)); let inst: HINSTANCE = GetModuleHandleW(None).unwrap().into();
    RegisterClassW(&WNDCLASSW { lpfnWndProc: Some(p), hInstance: inst, lpszClassName: w!("PlayoutBench"), ..Default::default() });
    let hw = CreateWindowExW(WS_EX_NOACTIVATE | WS_EX_TOPMOST, w!("PlayoutBench"), w!("PlayoutBench"), WS_POPUP, 40, 40, (w.min(1280)) as i32, (h.min(720)) as i32, None, None, inst, None).unwrap();
    let _ = ShowWindow(hw, SW_SHOWNOACTIVATE);
    let pump = |s: f64| { let t = now(); while now() - t < s { let mut m = MSG::default(); while PeekMessageW(&mut m, None, 0, 0, PM_REMOVE).as_bool() { DispatchMessageW(&m); } std::thread::sleep(std::time::Duration::from_millis(5)); } };
    let e = Engine::new(Some(hw), w, h, (100, 100), 0.0).expect("engine"); pump(1.0); let t0 = now();
    e.load("a", &a[1], true, 0.0);
    while !e.with("a", |d, _| d.clip.current.is_some() || d.clip.info().error.is_some()).unwrap_or(true) { pump(0.005); }
    let i = e.state("a").unwrap().3; if let Some(x) = i.error { println!("ERROR {x}"); return; }
    println!("[{}] {}x{} {:.3} fps {:.2}s, first picture ready after {:.0} ms", e.card, i.width, i.height, i.fps, i.duration, (now() - t0) * 1e3);
    if let Some(c) = a.get(5) { e.load("b", c, true, 0.0); }
    pump(0.4); e.take(Some("a"), 0.0, true); pump(0.5); e.stats(true); let s0 = now(); let p0 = e.state("a").unwrap().0;
    if std::env::var("LOADS").is_ok() {
        // What a service does all the time: open and drop other clips while one is on air.
        for n in 0..secs { let id = format!("x{n}"); let t = now(); e.load(&id, a.get(5).unwrap_or(&a[1]), true, 0.0); while !e.with(&id, |d, _| d.clip.current.is_some()).unwrap_or(true) { pump(0.004); } print!("{:.0} ", (now() - t) * 1e3); pump(0.4); e.unload(&id); pump(0.2); }
        let s = e.stats(false); println!("ms to ready | with {} loads: {} skipped, {} late-decode, {} refreshes missed of {}, longest gap {:.1} ms, worst wait/lock/draw/present {:.1?}", secs, s.skipped, s.starved, s.missed, s.refreshes, s.longest_ms, s.worst); return;
    }
    if a.get(5).is_some() { pump(secs as f64 / 2.0); e.take(Some("b"), 1.0, true); pump(secs as f64 / 2.0); } else { pump(secs as f64); }
    let s = e.stats(false); let d = now() - s0; let pos = e.state(if a.get(5).is_some() { "b" } else { "a" }).map(|x| x.0).unwrap_or(0.0);
    println!("{:.1} pictures/s | skipped {} late-decode {} | output woke for {} refreshes, slept through {}, longest gap {:.1} ms | display {:.2} Hz: {} presents over {} refreshes (counters {}) | clip moved {:.3}s in {:.3}s | ready ahead {}", s.shown as f64 / d, s.skipped, s.starved, s.refreshes, s.missed, s.longest_ms, s.hz, s.presented, s.display_refreshes, s.stats_ok, pos - p0, d, s.buffered);
} }
#[cfg(not(windows))] fn main() {}
