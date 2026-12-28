//! Recorded sound, ready to play. Each WAV is converted once to the device's rate and kept in the show's cache
//! folder, then mapped into memory and pinned there: the audio thread never waits for a disk, and a player that
//! comes back after a crash finds its songs still loaded.
use std::{fs::File, io::Write, os::windows::io::AsRawHandle, path::Path, sync::Arc};
use windows::{core::PCWSTR, Win32::{Foundation::{CloseHandle, HANDLE}, System::{Memory::*, Threading::*}}};

const HEAD: usize = 64;
struct Map { p: *const u8, len: usize }
unsafe impl Send for Map {}
unsafe impl Sync for Map {}
impl Drop for Map { fn drop(&mut self) { unsafe { let _ = VirtualUnlock(self.p as _, self.len); let _ = UnmapViewOfFile(MEMORY_MAPPED_VIEW_ADDRESS { Value: self.p as _ }); } } }

#[derive(Clone)]
pub struct Pcm { data: Arc<dyn Hold>, p: *const u8, pub ch: usize, pub frames: u64, float: bool, pub pinned: bool }
trait Hold: Send + Sync {}
impl Hold for Map {}
impl Hold for Vec<f32> {}
unsafe impl Send for Pcm {}
unsafe impl Sync for Pcm {}

impl Pcm {
    /// Interleaved samples already in memory.
    pub fn from(v: Vec<f32>, ch: usize) -> Self { let (p, frames) = (v.as_ptr() as _, (v.len() / ch) as u64); Self { data: Arc::new(v), p, ch, frames, float: true, pinned: true } }
    #[inline(always)]
    pub fn at(&self, i: u64) -> (f32, f32) {
        debug_assert!(i < self.frames);
        let k = i as usize * self.ch; let r = k + self.ch - 1;
        unsafe {
            if self.float { let p = self.p as *const f32; (*p.add(k), *p.add(r)) }
            else { let p = self.p as *const i16; (*p.add(k) as f32 / 32768.0, *p.add(r) as f32 / 32768.0) }
        }
    }
    pub fn bytes(&self) -> usize { let _ = &self.data; self.frames as usize * self.ch * if self.float { 4 } else { 2 } }

    pub fn load(path: &Path, cache: &Path, rate: u32) -> Result<Self, String> {
        let err = |e: &dyn std::fmt::Display| format!("{}: {e}", path.display());
        let m = std::fs::metadata(path).map_err(|e| err(&e))?;
        let when = m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_nanos());
        let file = cache.join(format!("{:016x}.pcm", crate::shared::hash(&format!("{}|{}|{when}|{rate}|1", path.display(), m.len()))));
        if let Ok(p) = Self::map(&file) { return Ok(p); }
        let w = wav(&std::fs::read(path).map_err(|e| err(&e))?).map_err(|e| err(&e))?;
        std::fs::create_dir_all(cache).map_err(|e| err(&e))?;
        // 16-bit files at the right rate stay as they are; anything else becomes 32-bit float.
        let keep = w.bits16 && w.rate == rate;
        let s = if w.rate == rate { w.s } else { resample(&w.s, w.ch, w.rate, rate) };
        let mut b = vec![0u8; HEAD];
        b[..4].copy_from_slice(b"PJS1"); b[4] = w.ch as u8; b[5] = !keep as u8; b[8..16].copy_from_slice(&((s.len() / w.ch) as u64).to_le_bytes());
        for x in s { if keep { b.extend(((x * 32768.0).round().clamp(-32768.0, 32767.0) as i16).to_le_bytes()) } else { b.extend(x.to_le_bytes()) } }
        // Written aside and moved in, so a half-written file is never played.
        let tmp = file.with_extension(format!("{}.tmp", std::process::id()));
        File::create(&tmp).and_then(|mut f| f.write_all(&b)).and_then(|_| std::fs::rename(&tmp, &file)).map_err(|e| err(&e))?;
        Self::map(&file).map_err(|e| err(&e))
    }
    fn map(file: &Path) -> Result<Self, String> { unsafe {
        let f = File::open(file).map_err(|e| e.to_string())?; let len = f.metadata().map_err(|e| e.to_string())?.len() as usize;
        if len < HEAD { return Err("cache file is damaged".into()); }
        let m = CreateFileMappingW(HANDLE(f.as_raw_handle()), None, PAGE_READONLY, 0, 0, PCWSTR::null()).map_err(|e| e.to_string())?;
        let v = MapViewOfFile(m, FILE_MAP_READ, 0, 0, 0).Value as *const u8; let _ = CloseHandle(m);
        if v.is_null() { return Err("the song does not fit in memory".into()); }
        let hold = Map { p: v, len }; let h = std::slice::from_raw_parts(v, HEAD);
        let (ch, float, frames) = (h[4] as usize, h[5] == 1, u64::from_le_bytes(h[8..16].try_into().unwrap()));
        let need = (frames as usize).checked_mul(ch * if float { 4 } else { 2 }).and_then(|n| n.checked_add(HEAD));
        if &h[..4] != b"PJS1" || !(1..=2).contains(&ch) || need != Some(len) { return Err("cache file is damaged".into()); }
        let mut sum = 0u8; for i in (0..len).step_by(4096) { sum ^= std::ptr::read_volatile(v.add(i)); } std::hint::black_box(sum);
        // Ask Windows for room to keep it in memory. If it says no, the pages are at least warm.
        let (mut lo, mut hi) = (0, 0); let me = GetCurrentProcess(); let _ = GetProcessWorkingSetSize(me, &mut lo, &mut hi);
        let _ = SetProcessWorkingSetSize(me, lo + len + 65536, hi.max(lo) + len + 1_048_576);
        let pinned = VirtualLock(v as _, len).is_ok();
        Ok(Self { data: Arc::new(hold), p: v.add(HEAD), ch, frames, float, pinned })
    } }
}

struct Wav { s: Vec<f32>, ch: usize, rate: u32, bits16: bool }
fn wav(b: &[u8]) -> Result<Wav, String> {
    if b.len() < 12 || (&b[..4] != b"RIFF" && &b[..4] != b"RF64") || &b[8..12] != b"WAVE" { return Err("not a WAV file".into()); }
    let u16_ = |i: usize| u16::from_le_bytes([b[i], b[i + 1]]) as usize; let u32_ = |i: usize| u32::from_le_bytes(b[i..i + 4].try_into().unwrap()) as usize;
    let (mut at, mut f) = (12, None);
    while at + 8 <= b.len() {
        let (id, len, body) = (&b[at..at + 4], u32_(at + 4), at + 8);
        if id == b"fmt " && len >= 16 && body + len <= b.len() {
            let mut tag = u16_(body); if tag == 0xFFFE && len >= 26 { tag = u16_(body + 24); }
            f = Some((tag, u16_(body + 2), u32_(body + 4) as u32, u16_(body + 14)));
        } else if id == b"data" {
            let (tag, ch, rate, bits) = f.ok_or("no format before the sound")?;
            if !(1..=2).contains(&ch) { return Err(format!("{ch} channels; stems are mono or stereo")); }
            if !(8000..=384_000).contains(&rate) { return Err(format!("odd sample rate {rate}")); }
            // A length that runs past the end means a recorder that never finished its header: take what is there.
            let d = &b[body..body.saturating_add(len).min(b.len())];
            let mut s: Vec<f32> = match (tag, bits) {
                (1, 16) => d.chunks_exact(2).map(|x| i16::from_le_bytes([x[0], x[1]]) as f32 / 32768.0).collect(),
                (1, 24) => d.chunks_exact(3).map(|x| (i32::from_le_bytes([0, x[0], x[1], x[2]]) >> 8) as f32 / 8_388_608.0).collect(),
                (1, 32) => d.chunks_exact(4).map(|x| i32::from_le_bytes(x.try_into().unwrap()) as f32 / 2_147_483_648.0).collect(),
                (3, 32) => d.chunks_exact(4).map(|x| { let v = f32::from_le_bytes(x.try_into().unwrap()); if v.is_finite() { v } else { 0.0 } }).collect(),
                _ => return Err(format!("WAV kind {tag}, {bits} bits, is not supported")),
            };
            s.truncate(s.len() / ch * ch);
            return Ok(Wav { s, ch, rate, bits16: tag == 1 && bits == 16 });
        }
        at = body.saturating_add(len + (len & 1));
    }
    Err("no sound in the file".into())
}

/// Windowed sinc, done once while loading.
fn resample(s: &[f32], ch: usize, from: u32, to: u32) -> Vec<f32> {
    let (n, step) = (s.len() / ch, from as f64 / to as f64); let cut = (to as f64 / from as f64).min(1.0) * 0.97; let half = (32.0 / cut).ceil();
    let out = (n as f64 / step).round() as usize; let mut v = vec![0f32; out * ch]; let pi = std::f64::consts::PI;
    for i in 0..out {
        let c = i as f64 * step; let (a, b) = ((c - half).ceil().max(0.0) as usize, ((c + half).floor() as usize).min(n.saturating_sub(1)));
        let mut sum = [0f64; 2];
        for k in a..=b {
            let x = k as f64 - c; let w = 0.42 + 0.5 * (pi * x / half).cos() + 0.08 * (2.0 * pi * x / half).cos();
            let g = w * if x.abs() < 1e-9 { cut } else { (pi * x * cut).sin() / (pi * x) };
            for q in 0..ch { sum[q] += s[k * ch + q] as f64 * g; }
        }
        for q in 0..ch { v[i * ch + q] = sum[q] as f32; }
    }
    v
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn resampling_keeps_a_tone() {
        let f = |r: f64, i: usize| (i as f64 / r * 1000.0 * std::f64::consts::TAU).sin() as f32;
        let s: Vec<f32> = (0..44100).map(|i| f(44100.0, i)).collect(); let r = resample(&s, 1, 44100, 48000);
        assert_eq!(r.len(), 48000);
        let worst = (200..47800).map(|i| (r[i] - f(48000.0, i)).abs()).fold(0.0, f32::max); assert!(worst < 1e-3, "{worst}");
    }
}
