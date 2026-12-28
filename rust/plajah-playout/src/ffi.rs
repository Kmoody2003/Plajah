//! C interface for the Windows app. Text is UTF-8; answers are JSON written into the caller's buffer.
use crate::engine::Engine;
use std::ffi::{c_char, c_void, CStr};
use windows::core::Interface;

unsafe fn txt<'a>(p: *const c_char) -> Option<&'a str> { if p.is_null() { None } else { CStr::from_ptr(p).to_str().ok() } }
unsafe fn put(s: String, out: *mut u8, cap: i32) -> i32 { let n = s.len().min(cap.max(0) as usize); std::ptr::copy_nonoverlapping(s.as_ptr(), out, n); if n < s.len() { -1 } else { n as i32 } }
fn js(s: &str) -> String { let mut o = String::from("\""); for c in s.chars() { match c { '"' => o.push_str("\\\""), '\\' => o.push_str("\\\\"), c if (c as u32) < 32 => o.push(' '), c => o.push(c) } } o.push('"'); o }
fn lab() -> bool { std::env::var_os("PLAJAH_PLAYOUT_LAB").is_some() }
fn guard<R>(d: R, f: impl FnOnce() -> R) -> R { std::panic::catch_unwind(std::panic::AssertUnwindSafe(f)).unwrap_or(d) }

/// A new output of w x h pixels, or null when this PC cannot run one (the page then plays clips itself).
#[no_mangle] pub extern "C" fn pp_create(w: u32, h: u32, x: i32, y: i32, hz: f64) -> *mut Engine { guard(std::ptr::null_mut(), || Engine::new(None, w.max(2), h.max(2), (x, y), hz).map_or(std::ptr::null_mut(), |e| Box::into_raw(Box::new(e)))) }
/// # Safety
/// `e` came from pp_create and is not used again.
#[no_mangle] pub unsafe extern "C" fn pp_destroy(e: *mut Engine) { if !e.is_null() { guard((), || drop(Box::from_raw(e))) } }
/// The swap chain to place in the window (one reference, the caller's to release).
/// # Safety
/// `e` is live.
#[no_mangle] pub unsafe extern "C" fn pp_chain(e: *mut Engine) -> *mut c_void { (*e).chain.clone().map_or(std::ptr::null_mut(), |c| c.into_raw()) }
/// # Safety
/// `e` is live; text is UTF-8.
#[no_mangle] pub unsafe extern "C" fn pp_load(e: *mut Engine, id: *const c_char, path: *const c_char, looping: i32, start: f64) { if let (Some(i), Some(p)) = (txt(id), txt(path)) { guard((), || (*e).load(i, p, looping != 0, start)) } }
/// Put a loaded clip on air (null = black). 0 when it was never loaded.
/// # Safety
/// As pp_load.
#[no_mangle] pub unsafe extern "C" fn pp_take(e: *mut Engine, id: *const c_char, secs: f64, play: i32) -> i32 { guard(0, || (*e).take(txt(id), secs, play != 0) as i32) }
/// op: 0 pause, 1 play, 2 seek to v, 3 rate v, 4 loop v, 5 unload.
/// # Safety
/// As pp_load.
#[no_mangle] pub unsafe extern "C" fn pp_control(e: *mut Engine, id: *const c_char, op: i32, v: f64) {
    let (Some(id), e) = (txt(id), &*e) else { return };
    guard((), || match op {
        0 => { e.with(id, |d, t| d.clock.pause(t)); }
        1 => { e.with(id, |d, t| d.clock.play(t)); }
        2 => e.seek(id, v),
        3 => { e.with(id, |d, t| d.clock.set_rate(t, v.clamp(0.05, 8.0))); }
        4 => { e.with(id, |d, _| d.clip.set_loop(v != 0.0)); }
        5 => e.unload(id),
        // Lab only: damage the output on purpose.
        98 if lab() => crate::clip::HANG.store(v != 0.0, std::sync::atomic::Ordering::Relaxed),
        99 if lab() => e.break_it(),
        _ => {}
    })
}
/// # Safety
/// As pp_load; `out` holds `cap` bytes.
#[no_mangle] pub unsafe extern "C" fn pp_state(e: *mut Engine, id: *const c_char, out: *mut u8, cap: i32) -> i32 {
    let Some(id) = txt(id) else { return 0 };
    guard(0, || {
        let Some((pos, playing, ended, ready, stuck)) = (*e).with(id, |d, t| (d.clock.at(t), d.clock.playing, d.clip.finished(), d.clip.current.is_some(), if d.starved_at > 0.0 { t - d.starved_at } else { 0.0 })) else { return 0 };
        let mut i = (*e).state(id).map(|s| s.3).unwrap_or_default();
        if (*e).stats(false).dead { i.error = Some("the graphics card was reset".into()); }
        let p = if i.duration > 0.0 { if ended { pos.min(i.duration) } else { pos % i.duration } } else { pos };
        put(format!("{{\"id\":{},\"pos\":{p:.4},\"playing\":{playing},\"ended\":{ended},\"ready\":{ready},\"width\":{},\"height\":{},\"duration\":{:.4},\"fps\":{:.4},\"stuck\":{stuck:.2},\"error\":{}}}", js(id), i.width, i.height, i.duration, i.fps, i.error.as_deref().map_or("null".into(), js)), out, cap)
    })
}
/// # Safety
/// `out` holds `cap` bytes.
#[no_mangle] pub unsafe extern "C" fn pp_stats(e: *mut Engine, reset: i32, out: *mut u8, cap: i32) -> i32 {
    guard(0, || { let s = (*e).stats(reset != 0); put(format!("{{\"card\":{},\"hz\":{:.3},\"refreshes\":{},\"missed\":{},\"shown\":{},\"skipped\":{},\"starved\":{},\"presented\":{},\"displayRefreshes\":{},\"counters\":{},\"longestMs\":{:.1},\"ahead\":{},\"dead\":{}}}", js(&(*e).card), s.hz, s.refreshes, s.missed, s.shown, s.skipped, s.starved, s.presented, s.display_refreshes, s.stats_ok, s.longest_ms, s.buffered, s.dead), out, cap) })
}
