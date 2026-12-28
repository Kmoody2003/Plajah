//! Windows' own sound, for anything without an ASIO driver. Also `tap`: records what a device is really playing.
use crate::{engine::Engine, shared::*};
use std::time::{Duration, Instant};
use windows::{core::Result, Win32::{Devices::FunctionDiscovery::PKEY_Device_FriendlyName, Foundation::*, Media::Audio::*, System::{Com::*, Threading::*}}};

pub fn list() -> Vec<(String, IMMDevice)> { unsafe {
    let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    let go = || -> Result<Vec<_>> {
        let e: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?; let c = e.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)?;
        Ok((0..c.GetCount()?).filter_map(|i| { let d = c.Item(i).ok()?; Some((name(&d), d)) }).collect())
    };
    go().unwrap_or_default()
} }
unsafe fn name(d: &IMMDevice) -> String { d.OpenPropertyStore(STGM_READ).and_then(|p| p.GetValue(&PKEY_Device_FriendlyName)).map(|v| v.to_string()).unwrap_or_default() }
fn find(want: &str) -> std::result::Result<IMMDevice, String> { unsafe {
    let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    if want.is_empty() { let e: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|e| e.message())?; return e.GetDefaultAudioEndpoint(eRender, eConsole).map_err(|_| "this computer has no sound output".into()); }
    list().into_iter().find(|d| d.0.to_lowercase().contains(&want.to_lowercase())).map(|d| d.1).ok_or(format!("\"{want}\" is not connected"))
} }

pub struct Wasapi { client: IAudioClient3, render: IAudioRenderClient, clock: IAudioClock, event: HANDLE, size: u32, pub channels: usize, pub rate: u32, pub period: u32, pub name: String, when: Steady, written: u64, going: bool, way: i64 }
impl Wasapi {
    pub fn open(want: &str, buffer: u32) -> std::result::Result<Self, String> { let d = find(want)?; unsafe { Self::on(d, buffer) }.map_err(|e| format!("Windows sound: {}", e.message())) }
    unsafe fn on(d: IMMDevice, buffer: u32) -> Result<Self> {
        let client: IAudioClient3 = d.Activate(CLSCTX_ALL, None)?; let f = client.GetMixFormat()?; let (bits, channels, rate) = ((*f).wBitsPerSample, (*f).nChannels as usize, (*f).nSamplesPerSec);
        if bits != 32 { CoTaskMemFree(Some(f as _)); return Err(windows::core::Error::new(E_FAIL, "the mix is not 32-bit float")); }
        let (mut def, mut step, mut min, mut max) = (0, 0, 0, 0); client.GetSharedModeEnginePeriod(f, &mut def, &mut step, &mut min, &mut max)?;
        let period = if buffer == 0 { def } else { (buffer.div_ceil(step.max(1)) * step).clamp(min, max) };
        let r = client.InitializeSharedAudioStream(AUDCLNT_STREAMFLAGS_EVENTCALLBACK, period, f, None); CoTaskMemFree(Some(f as _)); r?;
        let event = CreateEventW(None, false, false, None)?; client.SetEventHandle(event)?;
        Ok(Self { size: client.GetBufferSize()?, render: client.GetService()?, clock: client.GetService()?, name: name(&d), when: Steady::new(rate), written: 0, going: false, way: i64::MAX, client, event, channels, rate, period })
    }
    /// Plays until told to stop or the device goes away.
    pub fn run(&mut self, e: &mut Engine, sh: &Shared) -> std::result::Result<(), String> { unsafe { self.play(Some(e), sh, &|| false) }.map_err(|e| format!("{} went away ({})", self.name, e.message())) }
    /// Standing by: the stream is open and running, and silent, until `enough`.
    pub fn idle(&mut self, sh: &Shared, enough: &dyn Fn() -> bool) -> std::result::Result<(), String> { unsafe { self.play(None, sh, enough) }.map_err(|e| format!("{} went away ({})", self.name, e.message())) }
    unsafe fn play(&mut self, mut e: Option<&mut Engine>, sh: &Shared, enough: &dyn Fn() -> bool) -> Result<()> {
        crate::os::hurry(); let mut out = vec![vec![0f32; self.size as usize]; self.channels]; let live = e.is_some(); let of = hash(&format!("{}|{}|{}", self.name, self.rate, self.period)); if sh.get(WAY_OF) != of { sh.set(WAY, u64::MAX); sh.set(WAY_OF, of); } let gap = || { if live { sh.at(GAPS).fetch_add(1, std::sync::atomic::Ordering::Relaxed); } }; let hz = self.clock.GetFrequency()?.max(1);
        loop {
            if enough() { return Ok(()); } let first = !self.going;
            if sh.get(STOP) == 1 { let _ = self.client.Stop(); return Ok(()); }
            if !first && WaitForSingleObject(self.event, 300) != WAIT_OBJECT_0 { self.client.GetCurrentPadding()?; gap(); }
            let pad = self.client.GetCurrentPadding()?; if !first && pad == 0 { gap(); }
            let n = self.size - pad; if n == 0 { continue; }
            let q0 = qpc();
            // Where the device is right now, and so when the next frame we write will be heard.
            let (mut p, mut q) = (0u64, 0u64); let known = self.clock.GetPosition(&mut p, Some(&mut q)).is_ok() && p > 0;
            let heard = if known { let done = (p as u128 * self.rate as u128 / hz as u128) as i64; (q as i128 * freq() as i128 / 10_000_000) as i64 + ((self.written as i64 - done) as i128 * freq() as i128 / self.rate as i128) as i64 } else { qpc() + pad as i64 * freq() / self.rate as i64 };
            // A period Windows drops is missing from the device's count for good, though the way to the speaker is
            // no longer than before. The shortest way any of our players has seen is the true one.
            let mut heard = heard; if known { let k = heard - q0 - pad as i64 * freq() / self.rate as i64; if k > 0 { sh.at(WAY).fetch_min(k as u64, std::sync::atomic::Ordering::Relaxed); } self.way = sh.get(WAY).min(i64::MAX as u64) as i64; if k - self.way > freq() / 500 { heard -= k - self.way; } }
            // The song waits until the device says where it is: guessing would put it a few milliseconds off.
            if known { let at = self.when.at(heard, n); if let Some(e) = &mut e { let t = Instant::now(); let s = std::mem::take(&mut self.when.slips); if s > 0 { sh.at(SLIPS).fetch_add(s, std::sync::atomic::Ordering::Relaxed); } e.process(&mut out, n as usize, at); done(sh, t, n, self.rate); } }
            let b = std::slice::from_raw_parts_mut(self.render.GetBuffer(n)? as *mut f32, n as usize * self.channels);
            for (i, f) in b.chunks_exact_mut(self.channels).enumerate() { for (c, x) in f.iter_mut().enumerate() { *x = out[c][i]; } }
            self.render.ReleaseBuffer(n, 0)?; self.written += n as u64; if live { sh.set(BEAT, ticks()); }
            if first { self.going = true; self.client.Start()?; }
        }
    }
}
impl Drop for Wasapi { fn drop(&mut self) { unsafe { let _ = self.client.Stop(); let _ = CloseHandle(self.event); } } }

pub fn done(sh: &Shared, t: Instant, n: u32, rate: u32) { use std::sync::atomic::Ordering::Relaxed; let us = t.elapsed().as_micros() as u64; sh.max(WORST, us); if us > n as u64 * 1_000_000 / rate as u64 { sh.at(LATE).fetch_add(1, Relaxed); } }

/// Turns the jittery times drivers give into an even clock, without hiding a real jump.
pub struct Steady { next: f64, rate: f64, seen: u32, pub slips: u64 }
impl Steady {
    pub fn new(rate: u32) -> Self { Self { next: 0.0, rate: rate as f64, seen: 0, slips: 0 } }
    pub fn at(&mut self, seen: i64, n: u32) -> i64 {
        let off = seen as f64 - self.next; // A driver may misreport once; a real jump stays.
        self.seen = if off.abs() > freq() as f64 * 0.0015 { self.seen + 1 } else { 0 };
        if self.next != 0.0 && self.seen >= 8 { self.seen = 0; self.slips += 1; self.next = seen as f64; } else if self.next == 0.0 || off.abs() > freq() as f64 / 50.0 { self.next = seen as f64; } else { self.next += off * 0.02; }
        let v = self.next; self.next += n as f64 * freq() as f64 / self.rate; v as i64
    }
}

/// Record what goes out of a device: (rate, channels, samples).
pub fn tap(want: &str, secs: f64, to: &std::path::Path) -> std::result::Result<(), String> { unsafe {
    let go = || -> Result<(u32, usize, Vec<f32>)> {
        let d = find(want).map_err(|e| windows::core::Error::new(E_FAIL, e))?; let c: IAudioClient = d.Activate(CLSCTX_ALL, None)?; let f = c.GetMixFormat()?; let (rate, ch) = ((*f).nSamplesPerSec, (*f).nChannels as usize);
        c.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, 10_000_000, 0, f, None)?; let cap: IAudioCaptureClient = c.GetService()?; c.Start()?; let t = Instant::now(); let mut v = vec![]; let mut first: Option<u64> = None; let mut base: Option<f64> = None;
        while t.elapsed().as_secs_f64() < secs {
            std::thread::sleep(Duration::from_millis(5));
            while cap.GetNextPacketSize()? > 0 {
                let (mut p, mut n, mut fl, mut pos, mut q) = (std::ptr::null_mut(), 0, 0, 0u64, 0u64); cap.GetBuffer(&mut p, &mut n, &mut fl, Some(&mut pos), Some(&mut q))?;
                // Is the recording itself still in step with the clock? If not, say so: it is not the show's doing.
                let off = q as f64 / 1e4 - pos as f64 * 1e3 / rate as f64; let b = *base.get_or_insert(off); let broke = fl & AUDCLNT_BUFFERFLAGS_DATA_DISCONTINUITY.0 as u32 != 0;
                if first.is_some() && (broke || (off - b).abs() > 1.5) { println!("  recorder at {:.3} s: {}clock moved {:+.2} ms", v.len() as f64 / ch as f64 / rate as f64, if broke { "sound missing, " } else { "" }, off - b); base = Some(off); }
                // A silent device sends nothing: keep the time it was silent.
                let at = (pos - *first.get_or_insert(pos)) as usize * ch; if at > v.len() { v.resize(at, 0.0); }
                if fl & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0 { v.resize(v.len() + n as usize * ch, 0.0); } else { v.extend_from_slice(std::slice::from_raw_parts(p as *const f32, n as usize * ch)); } cap.ReleaseBuffer(n)?;
            }
        }
        Ok((rate, ch, v))
    };
    let (rate, ch, v) = go().map_err(|e| e.message())?; std::fs::write(to, wav(&v, ch as u16, rate)).map_err(|e| e.to_string())
} }
pub fn wav(v: &[f32], ch: u16, rate: u32) -> Vec<u8> {
    let n = (v.len() * 4) as u32; let mut b = Vec::with_capacity(v.len() * 4 + 44); b.extend(b"RIFF"); b.extend((n + 36).to_le_bytes()); b.extend(b"WAVEfmt "); b.extend(16u32.to_le_bytes()); b.extend(3u16.to_le_bytes()); b.extend(ch.to_le_bytes());
    b.extend(rate.to_le_bytes()); b.extend((rate * ch as u32 * 4).to_le_bytes()); b.extend((ch * 4).to_le_bytes()); b.extend(32u16.to_le_bytes()); b.extend(b"data"); b.extend(n.to_le_bytes()); for x in v { b.extend(x.to_le_bytes()); } b
}
