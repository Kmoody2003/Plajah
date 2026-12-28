//! Sound from outside, as it happens: a microphone, whatever another program plays (DJ decks, a Chora project, a call),
//! or a stream from somewhere else. It comes at its own pace; here it is made to fit ours without anybody hearing it.
use crate::Lk;
use std::{collections::VecDeque, io::Read, os::windows::process::CommandExt, process::{Command, Stdio}, sync::{atomic::{AtomicBool, AtomicU64, Ordering::SeqCst}, Arc, Mutex}, time::Duration};
use windows::{core::{Result, HSTRING}, Win32::{Foundation::{CloseHandle, BOOL}, Media::Audio::*, System::{Com::*, Threading::*}}};

#[derive(Default)] struct Pipe { q: Mutex<VecDeque<[f32; 2]>>, stop: AtomicBool, last: AtomicU64 }
pub struct Input { p: Arc<Pipe>, want: f64, at: f64, going: bool }
impl Input {
    /// "in:<device>", "loop:<device>" (empty: the usual one) or an address. `ffmpeg` reads addresses.
    pub fn open(what: &str, ffmpeg: &str) -> Self {
        let p = Arc::new(Pipe::default()); let (q, w, f) = (p.clone(), what.to_string(), ffmpeg.to_string()); let far = !(w.starts_with("in:") || w.starts_with("loop:"));
        let _ = std::thread::Builder::new().name("radio-input".into()).spawn(move || while !q.stop.load(SeqCst) { let _ = if let Some(d) = w.strip_prefix("in:") { unsafe { device(&q, d, false) }.is_ok() } else if let Some(d) = w.strip_prefix("loop:") { unsafe { device(&q, d, true) }.is_ok() } else { address(&q, &w, &f) }; for _ in 0..50 { if q.stop.load(SeqCst) { return; } std::thread::sleep(Duration::from_millis(20)); } });
        Self { p, want: if far { 24_000.0 } else { 2400.0 }, at: 0.0, going: false }
    }
    /// The next stretch of it, added to `out`. False: nothing has come for a while.
    pub fn add(&mut self, out: &mut [[f32; 2]], gain: [f32; 2]) -> bool {
        let live = crate::shared::ticks().saturating_sub(self.p.last.load(SeqCst)) < 1500; let mut q = self.p.q.lk(); if !self.going { if (q.len() as f64) < self.want { return live && !q.is_empty(); } self.going = true; }
        if q.len() as f64 > self.want * 3.0 + 9600.0 { let n = q.len() - self.want as usize; q.drain(..n); } let rate = 1.0 + ((q.len() as f64 - self.want) / 48_000.0 * 0.5).clamp(-0.004, 0.004); let n = out.len() as f32;
        for (i, o) in out.iter_mut().enumerate() { let k = self.at as usize; if k + 3 >= q.len() { self.going = false; break; } let f = (self.at - k as f64) as f32; let g = gain[0] + (gain[1] - gain[0]) * i as f32 / n; for c in 0..2 { let (p, a, b, d) = (q[k][c], q[k + 1][c], q[k + 2][c], q[k + 3][c]); o[c] += (a + 0.5 * f * (b - p + f * (2.0 * p - 5.0 * a + 4.0 * b - d + f * (3.0 * (a - b) + d - p)))) * g; } self.at += rate; }
        let used = (self.at as usize).min(q.len()); q.drain(..used); self.at -= used as f64; live
    }
}
impl Drop for Input { fn drop(&mut self) { self.p.stop.store(true, SeqCst); } }
impl Pipe { fn put(&self, b: &[[f32; 2]]) { let mut q = self.q.lk(); q.extend(b); let n = q.len().saturating_sub(48_000 * 4); if n > 0 { q.drain(..n); } drop(q); if b.iter().flatten().any(|v| v.abs() > 1e-5) { self.last.store(crate::shared::ticks(), SeqCst); } } }
unsafe fn device(p: &Pipe, id: &str, back: bool) -> Result<()> {
    let _ = CoInitializeEx(None, COINIT_MULTITHREADED); let mut ix = 0; let _ = AvSetMmThreadCharacteristicsW(windows::core::w!("Pro Audio"), &mut ix); let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
    let d = if id.is_empty() { en.GetDefaultAudioEndpoint(if back { eRender } else { eCapture }, eConsole)? } else { en.GetDevice(&HSTRING::from(id))? }; let c: IAudioClient = d.Activate(CLSCTX_ALL, None)?;
    let f = WAVEFORMATEX { wFormatTag: 3, nChannels: 2, nSamplesPerSec: 48_000, nAvgBytesPerSec: 384_000, nBlockAlign: 8, wBitsPerSample: 32, cbSize: 0 };
    c.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY | if back { AUDCLNT_STREAMFLAGS_LOOPBACK } else { 0 }, 1_000_000, 0, &f, None)?; let cap: IAudioCaptureClient = c.GetService()?; c.Start()?;
    let r = (|| -> Result<()> { while !p.stop.load(SeqCst) { let mut any = false; while cap.GetNextPacketSize()? > 0 { let (mut b, mut n, mut fl) = (std::ptr::null_mut(), 0u32, 0u32); cap.GetBuffer(&mut b, &mut n, &mut fl, None, None)?; if fl & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0 { p.put(&vec![[0.0; 2]; n as usize]); } else { p.put(std::slice::from_raw_parts(b as *const [f32; 2], n as usize)); } cap.ReleaseBuffer(n)?; any = true; } if !any { std::thread::sleep(Duration::from_millis(4)); } } Ok(()) })(); let _ = c.Stop(); r
}
fn address(p: &Pipe, url: &str, ffmpeg: &str) -> bool {
    let u = url.to_ascii_lowercase(); if !["https://", "http://", "rtmp://", "rtmps://", "srt://", "rtsp://", "rtp://", "udp://"].iter().any(|x| u.starts_with(x)) { return false; }
    let mut a = vec!["-hide_banner", "-loglevel", "error", "-nostdin"]; if u.starts_with("http") { a.extend(["-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "4"]); } a.extend(["-i", url, "-vn", "-f", "f32le", "-ac", "2", "-ar", "48000", "pipe:1"]);
    let Ok(mut c) = Command::new(ffmpeg).args(a).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).creation_flags(0x0800_0000).spawn() else { return false }; let mut o = c.stdout.take().unwrap(); let mut b = [0u8; 7680]; let mut have = 0;
    while !p.stop.load(SeqCst) { match o.read(&mut b[have..]) { Ok(0) | Err(_) => break, Ok(n) => { have += n; let k = have / 8; let v: Vec<[f32; 2]> = b[..k * 8].chunks_exact(8).map(|x| [f32::from_le_bytes([x[0], x[1], x[2], x[3]]), f32::from_le_bytes([x[4], x[5], x[6], x[7]])]).collect(); b.copy_within(k * 8..have, 0); have -= k * 8;
        // A file read from the web comes faster than it is played.
        p.put(&v); while p.q.lk().len() > 48_000 * 3 && !p.stop.load(SeqCst) { std::thread::sleep(Duration::from_millis(20)); } } } } let _ = c.kill(); let _ = c.wait(); true
}
/// Every sound input and output of this computer: id, name, and whether it is an input.
pub fn devices() -> Vec<(String, String, bool)> { unsafe {
    use windows::Win32::{Devices::FunctionDiscovery::PKEY_Device_FriendlyName, System::Com::StructuredStorage::PropVariantToStringAlloc}; let _ = CoInitializeEx(None, COINIT_MULTITHREADED); let Ok(en) = CoCreateInstance::<_, IMMDeviceEnumerator>(&MMDeviceEnumerator, None, CLSCTX_ALL) else { return vec![] }; let mut v = vec![];
    for (flow, input) in [(eCapture, true), (eRender, false)] { let Ok(c) = en.EnumAudioEndpoints(flow, DEVICE_STATE_ACTIVE) else { continue }; for i in 0..c.GetCount().unwrap_or(0) { let _ = (|| -> Result<()> { let d = c.Item(i)?; let id = d.GetId()?; let p = d.OpenPropertyStore(STGM_READ)?.GetValue(&PKEY_Device_FriendlyName)?; let n = PropVariantToStringAlloc(&p)?; v.push((id.to_string().unwrap_or_default(), n.to_string().unwrap_or_default(), input)); CoTaskMemFree(Some(id.0 as _)); CoTaskMemFree(Some(n.0 as _)); Ok(()) })(); } } v
} }
#[allow(unused)] fn _k(h: windows::Win32::Foundation::HANDLE) { unsafe { let _ = CloseHandle(h); } let _ = BOOL(0); }
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn a_faster_clock_on_the_other_side_is_not_heard() {
        let p = Arc::new(Pipe::default()); let mut i = Input { p: p.clone(), want: 2400.0, at: 0.0, going: false }; let mut n = 0i64; let mut all = vec![]; let tone = |n: i64| [(n as f64 * 440.0 * std::f64::consts::TAU / 48_000.0).sin() as f32 * 0.5; 2];
        for k in 0..3000 { let m = 480 + (k % 10 == 0) as i64; p.put(&(n..n + m).map(tone).collect::<Vec<_>>()); n += m; let mut b = [[0.0f32; 2]; 480]; assert!(i.add(&mut b, [1.0; 2])); if k > 20 { all.extend(b); } }
        let jump = all.windows(2).map(|w| (w[1][0] - w[0][0]).abs()).fold(0.0f32, f32::max); assert!(jump < 0.032, "{jump}"); assert!(all.iter().rev().take(4800).any(|s| s[0] > 0.45)); assert!(p.q.lk().len() < 6000);
    }
}
