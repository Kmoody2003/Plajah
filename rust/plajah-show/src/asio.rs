//! ASIO: what audio interfaces and consoles speak on Windows. The driver calls us for every buffer, so a click
//! can go to output 3 while the audience hears 1 and 2. Written against the driver's binary interface directly.
use crate::{engine::Engine, shared::*, wasapi::{done, Steady}};
use std::{ffi::c_void, sync::atomic::{AtomicBool, AtomicPtr, Ordering::*}, time::Instant};
use windows::{core::{GUID, HRESULT, HSTRING, PCWSTR, PWSTR}, Win32::{Foundation::ERROR_SUCCESS, System::{Com::*, Registry::*}, UI::WindowsAndMessaging::*}};

#[repr(C)] struct Vtbl {
    query: unsafe extern "system" fn(*mut Drv, *const GUID, *mut *mut c_void) -> HRESULT, add: unsafe extern "system" fn(*mut Drv) -> u32, release: unsafe extern "system" fn(*mut Drv) -> u32,
    init: unsafe extern "system" fn(*mut Drv, *mut c_void) -> i32, name: unsafe extern "system" fn(*mut Drv, *mut u8), version: unsafe extern "system" fn(*mut Drv) -> i32, error: unsafe extern "system" fn(*mut Drv, *mut u8),
    start: unsafe extern "system" fn(*mut Drv) -> i32, stop: unsafe extern "system" fn(*mut Drv) -> i32, channels: unsafe extern "system" fn(*mut Drv, *mut i32, *mut i32) -> i32, latencies: unsafe extern "system" fn(*mut Drv, *mut i32, *mut i32) -> i32,
    buffer: unsafe extern "system" fn(*mut Drv, *mut i32, *mut i32, *mut i32, *mut i32) -> i32, can_rate: unsafe extern "system" fn(*mut Drv, f64) -> i32, get_rate: unsafe extern "system" fn(*mut Drv, *mut f64) -> i32, set_rate: unsafe extern "system" fn(*mut Drv, f64) -> i32,
    clocks: *const c_void, set_clock: *const c_void, position: *const c_void, info: unsafe extern "system" fn(*mut Drv, *mut Info) -> i32, create: unsafe extern "system" fn(*mut Drv, *mut Buf, i32, i32, *const Calls) -> i32,
    dispose: unsafe extern "system" fn(*mut Drv) -> i32, panel: *const c_void, future: *const c_void, ready: unsafe extern "system" fn(*mut Drv) -> i32,
}
#[repr(C)] struct Drv { v: *const Vtbl }
#[repr(C, packed(4))] #[derive(Clone, Copy)] struct Info { ch: i32, input: i32, active: i32, group: i32, kind: i32, name: [u8; 32] }
#[repr(C, packed(4))] #[derive(Clone, Copy)] struct Buf { input: i32, ch: i32, p: [*mut c_void; 2] }
#[repr(C)] struct Calls { switch: extern "system" fn(i32, i32), rate: extern "system" fn(f64), message: extern "system" fn(i32, i32, *mut c_void, *mut f64) -> i32, info: extern "system" fn(*mut c_void, i32, i32) -> *mut c_void }

/// The registered drivers. Names only: asking a driver about itself can take seconds or open a window.
pub fn list() -> Vec<(String, GUID)> { unsafe {
    let mut k = HKEY::default(); if RegOpenKeyExW(HKEY_LOCAL_MACHINE, &HSTRING::from("SOFTWARE\\ASIO"), 0, KEY_READ, &mut k) != ERROR_SUCCESS { return vec![]; }
    let mut v = vec![];
    for i in 0.. {
        let mut b = [0u16; 256]; let mut n = 256; if RegEnumKeyExW(k, i, PWSTR(b.as_mut_ptr()), &mut n, None, PWSTR::null(), None, None) != ERROR_SUCCESS { break; }
        let name = String::from_utf16_lossy(&b[..n as usize]); let mut c = [0u16; 64]; let mut len = 128u32;
        if RegGetValueW(k, PCWSTR(b.as_ptr()), &HSTRING::from("CLSID"), RRF_RT_REG_SZ, None, Some(c.as_mut_ptr() as _), Some(&mut len)) == ERROR_SUCCESS { if let Ok(g) = CLSIDFromString(PCWSTR(c.as_ptr())) { v.push((name, g)); } }
    }
    let _ = RegCloseKey(k); v
} }

pub struct Asio { d: *mut Drv, bufs: Vec<Buf>, kinds: Vec<i32>, pub channels: usize, pub rate: u32, pub block: u32, pub latency: u32, pub name: String, calls: Box<Calls>, made: bool }
struct Live { e: *mut Engine, sh: &'static Shared, d: *mut Drv, bufs: Vec<Buf>, kinds: Vec<i32>, out: Vec<Vec<f32>>, block: u32, rate: u32, latency: i64, when: Steady, last: i64, hurried: bool, ready: bool }
// The driver's callbacks carry no pointer of ours, so there can be one of these at a time.
static LIVE: AtomicPtr<Live> = AtomicPtr::new(std::ptr::null_mut()); static RESET: AtomicBool = AtomicBool::new(false); static INSIDE: AtomicBool = AtomicBool::new(false);

impl Asio {
    pub fn open(want: &str, rate: u32, buffer: u32) -> Result<Self, String> { unsafe {
        // Drivers expect the classic kind of thread, with a message loop. `run` has one.
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let (name, id) = list().into_iter().find(|d| d.0.to_lowercase().contains(&want.to_lowercase())).ok_or(format!("no ASIO driver called \"{want}\""))?;
        let mut p = std::ptr::null_mut(); windows_create(&id, &mut p).ok().map_err(|e| format!("{name}: {}", e.message()))?;
        let mut a = Self { d: p as _, bufs: vec![], kinds: vec![], channels: 0, rate: 0, block: 0, latency: 0, name, calls: Box::new(Calls { switch, rate: rate_changed, message, info: switch_info }), made: false }; let v = &*(*a.d).v; let d = a.d;
        if v.init as usize == 0 || (v.init)(d, GetDesktopWindow().0) == 0 { let mut b = [0u8; 256]; (v.error)(d, b.as_mut_ptr()); return Err(format!("{}: {}", a.name, text(&b).unwrap_or("not connected".into()))); }
        let (mut i, mut o) = (0, 0); a.check((v.channels)(d, &mut i, &mut o), "channels")?; if o < 1 { return Err(format!("{} has no outputs", a.name)); }
        if (v.can_rate)(d, rate as f64) == 0 { (v.set_rate)(d, rate as f64); } let mut r = 0.0; a.check((v.get_rate)(d, &mut r), "sample rate")?; a.rate = r.round() as u32; if !(8000..=384_000).contains(&a.rate) { return Err(format!("{}: odd sample rate {r}", a.name)); }
        let (mut min, mut max, mut best, mut step) = (0, 0, 0, 0); a.check((v.buffer)(d, &mut min, &mut max, &mut best, &mut step), "buffer")?;
        a.block = if buffer == 0 || min == max { best } else { let b = (buffer as i32).clamp(min, max); if step > 0 { min + (b - min) / step * step } else if step < 0 { let mut x = min.max(1); while x * 2 <= b { x *= 2; } x } else { best } } as u32;
        a.channels = o.min(64) as usize; a.bufs = (0..a.channels).map(|c| Buf { input: 0, ch: c as i32, p: [std::ptr::null_mut(); 2] }).collect();
        for c in 0..a.channels { let mut f = Info { ch: c as i32, input: 0, active: 0, group: 0, kind: 0, name: [0; 32] }; a.check((v.info)(d, &mut f), "channel")?; let k = f.kind; if !matches!(k, 16..=20 | 24..=27) { return Err(format!("{}: sample kind {k} is not supported", a.name)); } a.kinds.push(k); }
        let made = (v.create)(d, a.bufs.as_mut_ptr(), a.channels as i32, a.block as i32, &*a.calls); a.check(made, "buffers")?; a.made = true;
        let (mut li, mut lo) = (0, 0); (v.latencies)(d, &mut li, &mut lo); a.latency = lo.max(a.block as i32) as u32; Ok(a)
    } }
    fn check(&self, r: i32, what: &str) -> Result<(), String> { if r == 0 { Ok(()) } else { Err(format!("{}: {what}: ASIO error {r}", self.name)) } }

    pub fn run(&mut self, e: &mut Engine, sh: &'static Shared) -> Result<(), String> { unsafe {
        let v = &*(*self.d).v; RESET.store(false, SeqCst);
        let live = Box::into_raw(Box::new(Live { e, sh, d: self.d, bufs: self.bufs.clone(), kinds: self.kinds.clone(), out: vec![vec![0.0; self.block as usize]; self.channels], block: self.block, rate: self.rate, latency: self.latency as i64 * freq() / self.rate as i64, when: Steady::new(self.rate), last: 0, hurried: false, ready: (v.ready)(self.d) == 0 }));
        sh.set(BEAT, ticks()); LIVE.store(live, SeqCst); let began = (v.start)(self.d);
        let r = if began != 0 { self.check(began, "start") } else { loop {
            let mut m = MSG::default(); while PeekMessageW(&mut m, None, 0, 0, PM_REMOVE).as_bool() { DispatchMessageW(&m); }
            if sh.get(STOP) == 1 { break Ok(()); } if RESET.load(SeqCst) { break Err(format!("{} asked to be opened again", self.name)); }
            if ticks().saturating_sub(sh.get(BEAT)) > 700 { break Err(format!("{} stopped", self.name)); }
            std::thread::sleep(std::time::Duration::from_millis(10));
        } };
        (v.stop)(self.d); LIVE.store(std::ptr::null_mut(), SeqCst); let t = Instant::now(); while INSIDE.load(SeqCst) && t.elapsed().as_millis() < 500 { std::thread::yield_now(); }
        // A driver still inside our code keeps its memory; better a small leak than a crash.
        if !INSIDE.load(SeqCst) { drop(Box::from_raw(live)); } else { crate::os::end(std::process::id() as u64); } r
    } }
}
impl Drop for Asio { fn drop(&mut self) { unsafe { let v = &*(*self.d).v; if self.made { (v.dispose)(self.d); } (v.release)(self.d); } } }
fn text(b: &[u8]) -> Option<String> { let n = b.iter().position(|c| *c == 0).unwrap_or(b.len()); (n > 0).then(|| String::from_utf8_lossy(&b[..n]).into_owned()) }
/// ASIO drivers answer to their own class id as interface id.
unsafe fn windows_create(id: &GUID, p: *mut *mut c_void) -> HRESULT { #[link(name = "ole32")] extern "system" { fn CoCreateInstance(c: *const GUID, o: *mut c_void, x: u32, i: *const GUID, p: *mut *mut c_void) -> HRESULT; } CoCreateInstance(id, std::ptr::null_mut(), 1, id, p) }

extern "system" fn switch(i: i32, _: i32) { unsafe {
    if INSIDE.swap(true, SeqCst) { return; }
    if let Some(l) = LIVE.load(SeqCst).as_mut() {
        if !l.hurried { l.hurried = true; crate::os::hurry(); }
        let t = Instant::now(); let q = qpc(); let span = l.block as i64 * freq() / l.rate as i64;
        // Later than the sound that was left to play: a hole somebody heard.
        if l.last != 0 && q - l.last > span * 2 + freq() / 200 { l.sh.at(GAPS).fetch_add(1, Relaxed); } l.last = q;
        let at = l.when.at(q + l.latency, l.block); l.when.slips = 0; (*l.e).process(&mut l.out, l.block as usize, at);
        for (c, b) in l.bufs.iter().enumerate() { let p = b.p[i as usize & 1]; if !p.is_null() { write(p, l.kinds[c], &l.out[c]); } }
        if l.ready { ((*(*l.d).v).ready)(l.d); } done(l.sh, t, l.block, l.rate); l.sh.set(BEAT, ticks());
    }
    INSIDE.store(false, SeqCst);
} }
extern "system" fn switch_info(t: *mut c_void, i: i32, d: i32) -> *mut c_void { switch(i, d); t }
extern "system" fn rate_changed(r: f64) { unsafe { if let Some(l) = LIVE.load(SeqCst).as_ref() { if r > 0.0 && r.round() as u32 != l.rate { RESET.store(true, SeqCst); } } } }
extern "system" fn message(what: i32, value: i32, _: *mut c_void, _: *mut f64) -> i32 { match what { 1 => matches!(value, 1 | 2 | 3 | 5 | 7) as i32, 2 => 2, 3 => { RESET.store(true, SeqCst); 1 } 5 => 1, 7 => 1, _ => 0 } }

pub unsafe fn write(p: *mut c_void, kind: i32, v: &[f32]) {
    let int = |x: f32, bits: u32| { let m = (1i64 << (bits - 1)) as f64; (x as f64 * m).round().clamp(-m, m - 1.0) as i32 };
    match kind {
        16 => for (i, x) in v.iter().enumerate() { *(p as *mut i16).add(i) = int(*x, 16) as i16; },
        17 => for (i, x) in v.iter().enumerate() { let b = int(*x, 24).to_le_bytes(); std::ptr::copy_nonoverlapping(b.as_ptr(), (p as *mut u8).add(i * 3), 3); },
        19 => std::ptr::copy_nonoverlapping(v.as_ptr(), p as *mut f32, v.len()),
        20 => for (i, x) in v.iter().enumerate() { *(p as *mut f64).add(i) = *x as f64; },
        k => { let bits = match k { 24 => 16, 25 => 18, 26 => 20, 27 => 24, _ => 32 }; for (i, x) in v.iter().enumerate() { *(p as *mut i32).add(i) = int(*x, bits); } }
    }
}
#[cfg(test)]
mod tests {
    #[test]
    fn full_scale_does_not_wrap() { unsafe {
        let v = [1.0f32, -1.0, 0.5]; let mut a = [0i32; 3]; super::write(a.as_mut_ptr() as _, 18, &v); assert_eq!(a, [i32::MAX, i32::MIN, 1 << 30]);
        let mut b = [0u8; 9]; super::write(b.as_mut_ptr() as _, 17, &v); assert_eq!(b, [0xFF, 0xFF, 0x7F, 0, 0, 0x80, 0, 0, 0x40]); let mut c = [0i16; 3]; super::write(c.as_mut_ptr() as _, 16, &v); assert_eq!(c, [32767, -32768, 16384]);
    } }
}
