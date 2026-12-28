//! Sound. Each clip has its own reader that keeps about a second ready; one thread feeds the sound card and
//! asks, for every sample, where the picture will be when that sample is heard. The picture's clock leads.
use crate::Lk;
use std::collections::VecDeque;
use std::sync::{atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering::Relaxed}, Arc, Condvar, Mutex};
use windows::core::{Interface, Result, HSTRING, PROPVARIANT};
use windows::Win32::Foundation::{CloseHandle, BOOL};
use windows::Win32::Media::{Audio::*, MediaFoundation::*};
use windows::Win32::System::{Com::*, Threading::*};

pub const RATE: f64 = 48000.0;
const KEEP: usize = 48000;
const AUDIO: u32 = MF_SOURCE_READER_FIRST_AUDIO_STREAM.0 as u32;

/// What the picture side of the clip knows and the sound needs: where the file's own time starts, and how long one pass is.
#[derive(Default)]
pub struct Timing { pub first: Mutex<Option<f64>>, pub pass: Mutex<Option<f64>> }

#[derive(Default)]
struct Ring { /// Clip time of buf[0], in samples.
    at: i64, buf: VecDeque<[f32; 2]>, seek: Option<f64>, end: bool, error: Option<String> }
pub struct Track { r: Mutex<Ring>, cv: Condvar, stop: AtomicBool }
impl Track {
    pub fn open(path: String, start: f64, looping: Arc<AtomicBool>, tm: Arc<Timing>) -> Arc<Self> {
        let t = Arc::new(Self { r: Mutex::new(Ring { seek: Some(start), ..Default::default() }), cv: Condvar::new(), stop: AtomicBool::new(false) }); let t2 = t.clone();
        let _ = std::thread::Builder::new().name("playout-sound-read".into()).spawn(move || {
            let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| unsafe { read(&t2, &path, &looping, &tm) }));
            let mut g = t2.r.lk(); g.end = true; match r { Ok(Ok(())) => {} Ok(Err(e)) => g.error = Some(e.message().to_string()), Err(_) => g.error = Some("the sound reader failed".into()) }
        });
        t
    }
    /// One that is given its sound instead of reading it, for as long as somebody listens. A couple of seconds stay.
    pub fn fed() -> Arc<Self> { Arc::new(Self { r: Mutex::new(Ring { end: true, ..Default::default() }), cv: Condvar::new(), stop: AtomicBool::new(false) }) }
    pub fn feed(&self, at: i64, b: &[[f32; 2]]) { let mut g = self.r.lk(); if at != g.at + g.buf.len() as i64 { g.buf.clear(); g.at = at; } g.buf.extend(b); let n = g.buf.len().saturating_sub(KEEP * 2); if n > 0 { g.buf.drain(..n); g.at += n as i64; } }
    pub fn seek(&self, t: f64) { let mut g = self.r.lk(); g.seek = Some(t); g.end = false; g.buf.clear(); self.cv.notify_all(); }
    pub fn close(&self) { self.stop.store(true, Relaxed); self.cv.notify_all(); }
    pub fn error(&self) -> Option<String> { self.r.lk().error.clone() }
    /// It has something to give, or never will.
    pub fn ready(&self) -> bool { let g = self.r.lk(); g.buf.len() > 9600 || g.end || g.error.is_some() }
    pub fn seconds_ready(&self) -> f64 { self.r.lk().buf.len() as f64 / RATE }
}

unsafe fn read(me: &Track, path: &str, looping: &AtomicBool, tm: &Timing) -> Result<()> {
    let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    let rd = MFCreateSourceReaderFromURL(&HSTRING::from(path), None)?;
    rd.SetStreamSelection(MF_SOURCE_READER_ALL_STREAMS.0 as u32, BOOL(0))?;
    if rd.SetStreamSelection(AUDIO, BOOL(1)).is_err() { return Ok(()); } // a silent clip is not a fault
    let want = MFCreateMediaType()?;
    want.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio)?; want.SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_Float)?;
    want.SetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND, RATE as u32)?; want.SetUINT32(&MF_MT_AUDIO_NUM_CHANNELS, 2)?;
    want.SetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE, 32)?; want.SetUINT32(&MF_MT_AUDIO_BLOCK_ALIGNMENT, 8)?; want.SetUINT32(&MF_MT_AUDIO_AVG_BYTES_PER_SECOND, RATE as u32 * 8)?;
    rd.SetCurrentMediaType(AUDIO, None, &want)?;
    let known = |m: &Mutex<Option<f64>>| loop { if let Some(v) = *m.lk() { return Some(v); } if me.stop.load(Relaxed) { return None; } std::thread::sleep(std::time::Duration::from_millis(4)); };
    let Some(first) = known(&tm.first) else { return Ok(()) };
    let mut pass = 0.0f64; let mut next: Option<i64> = None; // clip time, in samples, of the next sample to append
    while !me.stop.load(Relaxed) {
        let sought = {
            let mut g = me.r.lk();
            while g.seek.is_none() && (g.end || g.buf.len() > KEEP) && !me.stop.load(Relaxed) { g = me.cv.wait_timeout(g, std::time::Duration::from_millis(200)).unwrap_or_else(|e| e.into_inner()).0; }
            g.seek.take()
        };
        if let Some(t) = sought {
            let t = t.max(0.0); let len = if looping.load(Relaxed) && t > 0.0 { let l = *tm.pass.lk(); l.filter(|l| t >= *l) } else { None };
            let local = len.map_or(t, |l| t % l); pass = t - local;
            rd.SetCurrentPosition(&windows::core::GUID::zeroed(), &PROPVARIANT::from(((local + first).max(0.0) * 1e7) as i64))?;
            let mut g = me.r.lk(); if g.seek.is_some() { continue; } g.buf.clear(); g.at = (t * RATE).round() as i64; next = Some(g.at);
        }
        let (mut fl, mut ts, mut smp) = (0u32, 0i64, None);
        rd.ReadSample(AUDIO, 0, None, Some(&mut fl), Some(&mut ts), Some(&mut smp))?;
        // One pass is as long as its pictures: sound that runs past them is cut, and a gap stays silent.
        let limit = if looping.load(Relaxed) { tm.pass.lk().map(|l| ((pass + l) * RATE).round() as i64) } else { None };
        if let Some(smp) = smp {
            let b = smp.ConvertToContiguousBuffer()?; let (mut p, mut n) = (std::ptr::null_mut(), 0u32); b.Lock(&mut p, None, Some(&mut n))?;
            let s = std::slice::from_raw_parts(p as *const [f32; 2], n as usize / 8);
            let at = ((pass + ts as f64 / 1e7 - first) * RATE).round() as i64;
            let mut g = me.r.lk();
            if g.seek.is_none() { if let Some(nx) = &mut next {
                // The file's time stamps are rounded; only a real gap or overlap (over 2 ms) moves anything.
                let at = if (at - *nx).abs() < 96 { *nx } else { at };
                for _ in *nx..at.min(*nx + 48000 * 5) { g.buf.push_back([0.0; 2]); *nx += 1; }
                let skip = (*nx - at).max(0) as usize;
                for v in s.iter().skip(skip) { if limit.is_some_and(|l| *nx >= l) { break; } g.buf.push_back(*v); *nx += 1; }
            } }
            drop(g); b.Unlock()?;
        }
        if fl & MF_SOURCE_READERF_ENDOFSTREAM.0 as u32 != 0 {
            if looping.load(Relaxed) {
                let Some(l) = known(&tm.pass) else { return Ok(()) }; pass += l;
                let mut g = me.r.lk(); if g.seek.is_none() { if let Some(nx) = &mut next { let e = (pass * RATE).round() as i64; while *nx < e { g.buf.push_back([0.0; 2]); *nx += 1; } while *nx > e && g.buf.pop_back().is_some() { *nx -= 1; } } }
                drop(g); rd.SetCurrentPosition(&windows::core::GUID::zeroed(), &PROPVARIANT::from((first.max(0.0) * 1e7) as i64))?;
            } else { me.r.lk().end = true; }
        } else if fl & MF_SOURCE_READERF_ERROR.0 as u32 != 0 { return Err(windows::core::Error::from_hresult(MF_E_INVALIDSTREAMNUMBER)); }
    }
    Ok(())
}

/// What should be heard now: a clip, the time it is at, how fast it runs, and how loud.
pub struct Want { pub track: Arc<Track>, pub pos: f64, pub rate: f64, pub gain: f32 }
struct Voice { track: Arc<Track>, cur: f64, gain: f32, rate: f64, lean: bool }
#[derive(Default)]
pub struct Mixer { voices: Vec<Voice>, master: f32, /// Samples a playing clip did not have ready.
    pub gaps: u64, /// Times a voice had to jump to stay with the picture.
    pub jumps: u64 }
impl Mixer {
    pub fn mix(&mut self, want: Vec<Want>, master: f32, out: &mut [[f32; 2]]) {
        out.fill([0.0; 2]); let n = out.len() as f64;
        for w in &want {
            let target = w.pos * RATE;
            match self.voices.iter_mut().find(|v| Arc::ptr_eq(&v.track, &w.track)) {
                Some(v) => {
                    let err = target - v.cur;
                    if err.abs() > 0.04 * RATE { v.cur = target.round(); v.gain = 0.0; v.lean = false; self.jumps += 1; }
                    // Two clocks never quite agree. Lean until they do, then run sample for sample again.
                    if err.abs() > 0.003 * RATE { v.lean = true; } else if err.abs() < 0.0003 * RATE && v.lean { v.lean = false; v.cur = v.cur.round(); }
                    v.rate = w.rate * if v.lean { 1.0 + (err / RATE * 0.5).clamp(-0.002, 0.002) } else { 1.0 };
                }
                None => self.voices.push(Voice { track: w.track.clone(), cur: target.round(), gain: 0.0, rate: w.rate, lean: false }),
            }
        }
        for v in &mut self.voices {
            let goal = want.iter().find(|w| Arc::ptr_eq(&w.track, &v.track)).map_or(0.0, |w| w.gain);
            let mut g = v.track.r.lk(); let ramp = 1.0 / 240.0f32; // 5 ms: a cut without a click
            for o in out.iter_mut() {
                v.gain += (goal - v.gain).clamp(-ramp, ramp);
                let i = v.cur.floor(); let f = (v.cur - i) as f32; let k = i as i64 - g.at;
                let at = |j: i64| if j < 0 { None } else { g.buf.get(j as usize).copied() };
                match (at(k), f == 0.0) {
                    (Some(s), true) => for c in 0..2 { o[c] += s[c] * v.gain; },
                    (Some(b), false) => { let (a, c1, d) = (at(k - 1).unwrap_or(b), at(k + 1).unwrap_or(b), at(k + 2).unwrap_or(b));
                        for c in 0..2 { let (p, q, r, s) = (a[c], b[c], c1[c], d[c]); o[c] += (q + 0.5 * f * (r - p + f * (2.0 * p - 5.0 * q + 4.0 * r - s + f * (3.0 * (q - r) + s - p)))) * v.gain; } }
                    (None, _) => if goal > 0.0 && !g.end && g.error.is_none() { self.gaps += 1; },
                }
                v.cur += v.rate;
            }
            let used = (v.cur as i64 - g.at - 4).clamp(0, g.buf.len() as i64) as usize; if used > 0 { g.buf.drain(..used); g.at += used as i64; v.track.cv.notify_all(); }
        }
        self.voices.retain(|v| v.gain > 0.0 || want.iter().any(|w| Arc::ptr_eq(&w.track, &v.track)));
        let step = (master - self.master) / n as f32; for o in out.iter_mut() { self.master += step; for c in 0..2 { o[c] = (o[c] * self.master).clamp(-1.0, 1.0); } } self.master = master;
    }
}

#[derive(Default)]
pub struct Meter { pub on: AtomicBool, pub volume: AtomicU32, pub peak: AtomicU32, pub gaps: AtomicU64, pub jumps: AtomicU64, pub reopened: AtomicU64, pub beat: AtomicU64,
    /// Asked by the sound thread itself before every block: may this be heard? The rest of the program can be stuck.
    pub gate: std::sync::OnceLock<fn() -> bool> }
impl Meter { fn loud(&self) -> f32 { if self.gate.get().is_none_or(|g| g()) { f32::from_bits(self.volume.load(Relaxed)) } else { 0.0 } }
    fn note(&self, m: &Mixer, b: &[[f32; 2]]) { let p = b.iter().flatten().fold(0.0f32, |a, v| a.max(v.abs())); self.peak.store(f32::from_bits(self.peak.load(Relaxed)).max(p).to_bits(), Relaxed); self.gaps.store(m.gaps, Relaxed); self.jumps.store(m.jumps, Relaxed); self.beat.fetch_add(1, Relaxed); } }

/// Runs until told to stop. `sink`: "" = the default sound output, a device id, or "file:<path>" to write raw
/// 48 kHz stereo floats instead (tests; nothing is heard). A device that goes away is opened again by itself.
pub fn run(sink: String, stop: Arc<AtomicBool>, meter: Arc<Meter>, ask: impl Fn(f64) -> Vec<Want>) {
    unsafe { let _ = CoInitializeEx(None, COINIT_MULTITHREADED); let mut ix = 0; let _ = AvSetMmThreadCharacteristicsW(windows::core::w!("Pro Audio"), &mut ix); }
    let mut m = Mixer::default(); let vol = || meter.loud();
    if let Some(p) = sink.strip_prefix("file:") {
        use std::io::Write; let Some(f) = (0..100).find_map(|n| std::fs::File::create_new(if n == 0 { p.to_string() } else { p.replace(".raw", &format!("-{n}.raw")) }).ok()) else { return }; let mut f = std::io::BufWriter::new(f); let t0 = crate::engine::now(); let mut i = 0u64;
        // The file starts with the time of its first sample, so two recordings can be laid side by side.
        let _ = f.write_all(&t0.to_le_bytes()); let mut b = [[0.0f32; 2]; 480];
        while !stop.load(Relaxed) { let t = t0 + i as f64 * 0.01; m.mix(ask(t), vol(), &mut b); meter.note(&m, &b); for v in b.iter().flatten() { let _ = f.write_all(&v.to_le_bytes()); } if i % 5 == 0 { let _ = f.flush(); } i += 1; let left = t - 0.02 - crate::engine::now(); if left > 0.0 { std::thread::sleep(std::time::Duration::from_secs_f64(left)); } }
        return;
    }
    while !stop.load(Relaxed) {
        if unsafe { device(&sink, &stop, &meter, &mut m, &ask) }.is_err() { meter.reopened.fetch_add(1, Relaxed); }
        for _ in 0..50 { if stop.load(Relaxed) { return; } std::thread::sleep(std::time::Duration::from_millis(10)); }
    }
}
unsafe fn device(sink: &str, stop: &AtomicBool, meter: &Meter, m: &mut Mixer, ask: &impl Fn(f64) -> Vec<Want>) -> Result<()> {
    let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
    let pick = || if sink.is_empty() { en.GetDefaultAudioEndpoint(eRender, eConsole) } else { en.GetDevice(&HSTRING::from(sink)) };
    let name = |d: &IMMDevice| d.GetId().ok().map(|p| { let s = p.to_string().unwrap_or_default(); CoTaskMemFree(Some(p.0 as _)); s });
    let dev = pick()?; let id = name(&dev); let cl: IAudioClient = dev.Activate(CLSCTX_ALL, None)?;
    let f = WAVEFORMATEX { wFormatTag: 3, nChannels: 2, nSamplesPerSec: RATE as u32, nAvgBytesPerSec: RATE as u32 * 8, nBlockAlign: 8, wBitsPerSample: 32, cbSize: 0 };
    cl.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_EVENTCALLBACK | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY, 500_000, 0, &f, None)?;
    struct Ev(windows::Win32::Foundation::HANDLE); impl Drop for Ev { fn drop(&mut self) { unsafe { let _ = CloseHandle(self.0); } } }
    let ev = Ev(CreateEventW(None, BOOL(0), BOOL(0), None)?); cl.SetEventHandle(ev.0)?;
    let size = cl.GetBufferSize()?; let out: IAudioRenderClient = cl.GetService()?; let clock: IAudioClock = cl.GetService()?; let freq = clock.GetFrequency()? as f64;
    let (mut wrote, mut lag, mut checked, mut going) = (0u64, None::<f64>, crate::engine::now(), false);
    let r = (|| -> Result<()> { while !stop.load(Relaxed) {
        if going && WaitForSingleObject(ev.0, 500).0 != 0 { return Err(windows::core::Error::from_hresult(AUDCLNT_E_DEVICE_INVALIDATED)); }
        let n = size - cl.GetCurrentPadding()?; if n == 0 { continue; }
        // When will the first of these be heard? From the card's own position; smoothed, it is read a little unevenly.
        let (mut p, mut q) = (0u64, 0u64); let nowt = crate::engine::now();
        let seen = if going && clock.GetPosition(&mut p, Some(&mut q)).is_ok() && p > 0 { q as f64 / 1e7 - p as f64 / freq } else { nowt + 0.03 - wrote as f64 / RATE };
        let l = match lag { Some(l) if (seen - l).abs() < 0.02 => l + (seen - l) * 0.05, _ => seen }; lag = Some(l);
        let b = std::slice::from_raw_parts_mut(out.GetBuffer(n)? as *mut [f32; 2], n as usize);
        m.mix(ask(l + wrote as f64 / RATE), meter.loud(), b); meter.note(m, b);
        out.ReleaseBuffer(n, 0)?; wrote += n as u64;
        if !going { cl.Start()?; going = true; }
        // Somebody chose another output in Windows: follow it.
        if nowt - checked > 2.0 { checked = nowt; if sink.is_empty() && pick().ok().and_then(|d| name(&d)) != id { return Err(windows::core::Error::from_hresult(AUDCLNT_E_DEVICE_INVALIDATED)); } }
    } Ok(()) })();
    let _ = cl.Stop(); r
}
#[allow(unused)] fn _i<T: Interface>() {}

#[cfg(test)]
mod tests {
    use super::*;
    fn track(f: impl Fn(i64) -> f32, n: i64) -> Arc<Track> { Arc::new(Track { r: Mutex::new(Ring { buf: (0..n).map(|i| [f(i); 2]).collect(), ..Default::default() }), cv: Condvar::new(), stop: AtomicBool::new(false) }) }
    #[test] fn in_step_it_is_sample_for_sample() {
        let t = track(|i| ((i * 7919) % 1000) as f32 / 1000.0, 20000); let mut m = Mixer::default(); let mut all = vec![];
        for k in 0..30 { let mut b = [[0.0; 2]; 480]; m.mix(vec![Want { track: t.clone(), pos: k as f64 * 0.01, rate: 1.0, gain: 1.0 }], 1.0, &mut b); all.extend(b); }
        for (i, v) in all.iter().enumerate().skip(1000) { assert_eq!(v[0], ((i as i64 * 7919) % 1000) as f32 / 1000.0); }
        assert_eq!((m.gaps, m.jumps), (0, 0));
    }
    #[test] fn a_drifting_sound_card_is_followed_without_a_jump() {
        let t = track(|i| (i as f64 * 0.05).sin() as f32, 48000 * 130); let mut m = Mixer::default(); let mut worst = 0.0f64;
        // The card runs 100 parts in a million fast for two minutes: 12 ms if nobody looked.
        for k in 0..12000 { let mut b = [[0.0; 2]; 480]; let pos = k as f64 * 0.01 * 0.9999; m.mix(vec![Want { track: t.clone(), pos, rate: 1.0, gain: 1.0 }], 1.0, &mut b); if let Some(v) = m.voices.first() { worst = worst.max((v.cur / RATE - pos - 0.01).abs()); } }
        assert_eq!(m.jumps, 0); assert!(worst < 0.0045, "{worst}");
    }
    #[test] fn a_cut_has_no_click() {
        let (a, c) = (track(|_| 0.5, 9000), track(|_| -0.5, 9000)); let mut m = Mixer::default(); let mut all = vec![];
        for k in 0..12 { let mut b = [[0.0; 2]; 480]; m.mix(vec![Want { track: if k < 6 { a.clone() } else { c.clone() }, pos: k as f64 * 0.01, rate: 1.0, gain: 1.0 }], 1.0, &mut b); all.extend(b); }
        assert!(all.windows(2).all(|w| (w[1][0] - w[0][0]).abs() < 0.01)); assert_eq!(m.voices.len(), 1);
    }
}
#[cfg(test)]
mod probe {
    use super::*;
    /// PROBE=<file;file> cargo test probe -- --ignored --nocapture: what Windows says about where picture and sound begin.
    #[test] #[ignore] fn probe() { unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED); MFStartup(MF_VERSION, MFSTARTUP_LITE).unwrap();
        for p in std::env::var("PROBE").unwrap().split(';') {
            let rd = MFCreateSourceReaderFromURL(&HSTRING::from(p), None).unwrap(); let (mut fl, mut ts, mut s) = (0u32, 0i64, None); let mut v = vec![];
            for _ in 0..4 { rd.ReadSample(MF_SOURCE_READER_FIRST_VIDEO_STREAM.0 as u32, 0, None, Some(&mut fl), Some(&mut ts), Some(&mut s)).unwrap(); v.push(ts as f64 / 1e4); }
            let want = MFCreateMediaType().unwrap(); want.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio).unwrap(); want.SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_Float).unwrap(); want.SetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND, 48000).unwrap(); want.SetUINT32(&MF_MT_AUDIO_NUM_CHANNELS, 2).unwrap(); rd.SetCurrentMediaType(AUDIO, None, &want).unwrap();
            let (mut a, mut beep) = (vec![], None);
            for i in 0..200 { s = None; rd.ReadSample(AUDIO, 0, None, Some(&mut fl), Some(&mut ts), Some(&mut s)).unwrap(); if i < 3 { a.push(ts as f64 / 1e4); } let Some(x) = &s else { continue }; let b = x.ConvertToContiguousBuffer().unwrap(); let (mut q, mut n) = (std::ptr::null_mut(), 0u32); b.Lock(&mut q, None, Some(&mut n)).unwrap(); let d = std::slice::from_raw_parts(q as *const [f32; 2], n as usize / 8); let t = ts as f64 / 1e7;
                if t > 0.5 && beep.is_none() { beep = d.iter().position(|v| v[0].abs() > 0.1).map(|k| (t + k as f64 / 48000.0) * 1e3); } b.Unlock().unwrap(); }
            println!("{p}\n  pictures at {v:?} ms, sound at {a:?} ms, the beep of second 1 at {beep:?} ms");
        }
    } }
}
