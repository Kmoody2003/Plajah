//! The feed as a transport stream, the form cable companies, satellite uplinks and TV platforms take. Picture, sound,
//! and a line of its own for the ad breaks (see cue.rs).
use crate::cue::crc;
const PMT: u16 = 0x1000; const VIDEO: u16 = 0x100; const SOUND: u16 = 0x101; const CUE: u16 = 0x1F0;
/// Pictures and sound are shown this much after their data arrives (1/90000 s): room for a big key picture to come in.
pub const HOLD: i64 = 63_000;
/// Every line of the stream counts its packets. Kept, so a restart goes on counting.
#[derive(Clone, Debug, serde::Serialize, serde::Deserialize, PartialEq)] pub struct Mux { pub count: [u8; 5], /// How long after its data a picture is shown.
    pub hold: i64 }
impl Default for Mux { fn default() -> Self { Self { count: [0; 5], hold: HOLD } } }
impl Mux {
    fn next(&mut self, i: usize) -> u8 { let c = self.count[i]; self.count[i] = (c + 1) & 15; c }
    fn section(&mut self, i: usize, pid: u16, s: &[u8], o: &mut Vec<u8>) { let mut b = vec![0]; b.extend(s); for (k, c) in b.chunks(184).enumerate() { let n = self.next(i); o.extend([0x47, if k == 0 { 0x40 } else { 0 } | (pid >> 8) as u8, pid as u8, 0x10 | n]); o.extend(c); o.extend(std::iter::repeat_n(0xFF, 184 - c.len())); } }
    /// What is in here. Goes in front of every place where somebody may start.
    pub fn tables(&mut self, o: &mut Vec<u8>) {
        let done = |mut s: Vec<u8>| { let n = s.len() - 3 + 4; s[1] = 0xB0 | (n >> 8) as u8; s[2] = n as u8; let c = crc(&s); s.extend(c.to_be_bytes()); s }; let p = |x: u16| [0xE0 | (x >> 8) as u8, x as u8];
        let mut a = vec![0, 0, 0, 0, 1, 0xC1, 0, 0, 0, 1]; a.extend(p(PMT)); let a = done(a); self.section(0, 0, &a, o);
        let mut m = vec![2, 0, 0, 0, 1, 0xC1, 0, 0]; m.extend(p(VIDEO)); m.extend([0xF0, 6, 5, 4]); m.extend(b"CUEI"); for (kind, pid) in [(0x1B, VIDEO), (0x0F, SOUND), (0x86, CUE)] { m.push(kind); m.extend(p(pid)); m.extend([0xF0, 0]); } let m = done(m); self.section(1, PMT, &m, o);
    }
    pub fn cue(&mut self, s: &[u8], o: &mut Vec<u8>) { self.section(4, CUE, s, o); }
    fn pes(&mut self, i: usize, pid: u16, id: u8, t: i64, data: &[u8], clock: Option<(i64, bool)>, o: &mut Vec<u8>) {
        let p = (t + self.hold) as u64 & 0x1_FFFF_FFFF; let n = data.len() + 8; let n = if id == 0xE0 || n > 65535 { 0 } else { n };
        let mut b = Vec::with_capacity(data.len() + 14); b.extend([0, 0, 1, id, (n >> 8) as u8, n as u8, 0x84, 0x80, 5, 0x21 | (p >> 29) as u8 & 14, (p >> 22) as u8, (p >> 14) as u8 | 1, (p >> 7) as u8, (p << 1) as u8 | 1]); b.extend(data);
        let (mut at, mut first) = (0, true);
        while at < b.len() {
            let mut a: Vec<u8> = vec![]; if let (true, Some((c, key))) = (first, clock) { let c = c as u64 & 0x1_FFFF_FFFF; a.push(0x10 | (key as u8) << 6); a.extend([(c >> 25) as u8, (c >> 17) as u8, (c >> 9) as u8, (c >> 1) as u8, (c << 7) as u8 | 0x7E, 0]); }
            let left = b.len() - at; let mut room = 184 - if a.is_empty() { 0 } else { a.len() + 1 }; let mut field = !a.is_empty();
            // Whatever is left over is filled in front of the data, never behind it.
            if left < room { let pad = room - left; if !field { field = true; if pad > 1 { a.push(0); a.extend(std::iter::repeat_n(0xFF, pad - 2)); } } else { a.extend(std::iter::repeat_n(0xFF, pad)); } room = left; }
            let c = self.next(i); o.extend([0x47, if first { 0x40 } else { 0 } | (pid >> 8) as u8, pid as u8, if field { 0x30 } else { 0x10 } | c]); if field { o.push(a.len() as u8); o.extend(&a); } o.extend(&b[at..at + room]); at += room; first = false;
        }
    }
    /// One encoded picture, due at `t` (1/90000 s).
    pub fn picture(&mut self, t: i64, key: bool, b: &[u8], o: &mut Vec<u8>) { self.pes(2, VIDEO, 0xE0, t, b, Some((t, key)), o); }
    pub fn sound(&mut self, t: i64, b: &[u8], o: &mut Vec<u8>) { self.pes(3, SOUND, 0xC0, t, b, None, o); }
}
/// The stream made even: exactly as many packets every second, whatever is in it, the way it goes over a cable or a
/// satellite. Each packet has its own moment, and the clock inside says exactly that moment.
pub struct Even { pub mux: Mux, q: std::collections::VecDeque<[u8; 188]>, rate: i64, base: i64, at: i64, clock: i64, video: u8, what: i64, first: std::collections::VecDeque<[u8; 188]> }
impl Even {
    /// `kbps`: what the pictures take. The rest is for sound, wrapping and room to breathe.
    pub fn new(kbps: u32) -> Self { Self { mux: Mux { hold: 108_000, ..Default::default() }, q: Default::default(), rate: Self::rate(kbps), base: 0, at: 0, clock: -1 << 40, video: 0, what: -1 << 40, first: Default::default() } }
    pub fn rate(kbps: u32) -> i64 { kbps as i64 * 1150 + 400_000 }
    /// Everything that belongs to one picture, and the packets to send until the next one is due at `next`.
    pub fn go(&mut self, t: i64, next: i64, picture: Option<(bool, &[u8])>, sounds: &[(i64, &[u8])], cues: &[Vec<u8>], out: &mut Vec<u8>) {
        let cut = |b: &[u8]| b.chunks_exact(188).map(|c| <[u8; 188]>::try_from(c).unwrap()).collect::<Vec<_>>(); let mut b = vec![]; for c in cues { self.mux.cue(c, &mut b); } if let Some((k, p)) = picture { self.mux.picture(t, k, p, &mut b); } for (at, s) in sounds { self.mux.sound(*at, s, &mut b); } self.q.extend(cut(&b));
        let when = |me: &Self, at: i64| me.base as i128 * 300 + at as i128 * 1504 * 27_000_000 / me.rate as i128; if (when(self, self.at) / 300 - t as i128).abs() > 180_000 { self.base = t; self.at = 0; self.clock = -1 << 40; }
        while when(self, self.at) < next as i128 * 300 {
            let c = when(self, self.at); let (b, x) = ((c / 300) as u64 & 0x1_FFFF_FFFF, (c % 300) as u16); let pcr = [(b >> 25) as u8, (b >> 17) as u8, (b >> 9) as u8, (b >> 1) as u8, (b << 7) as u8 | 0x7E | (x >> 8) as u8, x as u8];
            // What is in here is said twelve times a second, however big the picture is that is waiting.
            if self.at - self.what >= self.rate * 80 / 1000 / 1504 { self.what = self.at; let mut b = vec![]; self.mux.tables(&mut b); self.first.extend(cut(&b)); }
            // The clock is said at least every 35 thousandths of a second.
            if self.at - self.clock >= self.rate * 35 / 1000 / 1504 { let mut p = [0xFFu8; 188]; p[..6].copy_from_slice(&[0x47, (VIDEO >> 8) as u8, VIDEO as u8, 0x20 | self.video, 183, 0x10]); p[6..12].copy_from_slice(&pcr); out.extend(p); self.clock = self.at; }
            else if let Some(p) = self.first.pop_front() { out.extend(p); } else if let Some(mut p) = self.q.pop_front() { if (p[1] as u16 & 31) << 8 | p[2] as u16 == VIDEO { self.video = p[3] & 15; if p[3] & 0x20 != 0 && p[4] >= 7 && p[5] & 0x10 != 0 { p[6..12].copy_from_slice(&pcr); self.clock = self.at; } } out.extend(p); }
            else { let mut p = [0xFFu8; 188]; p[..4].copy_from_slice(&[0x47, 0x1F, 0xFF, 0x10]); out.extend(p); }
            self.at += 1;
        }
    }
    /// How far behind the packets are (1/90000 s). More than `hold` and a picture comes too late.
    pub fn behind(&self) -> i64 { self.q.len() as i64 * 1504 * 90_000 / self.rate }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn an_even_stream_is_even_and_nothing_comes_too_late() {
        let mut e = Even::new(5000); let mut o = vec![]; let t = |n: i64| n * 3003 + 5_000_000; let per = 5_000_000 / 8 * 1001 / 30000; let mut worst = 0;
        // Key pictures six times as big as the rest, as an encoder with a steady rate makes them.
        for n in 0..1800i64 { let size = if n % 60 == 0 { per * 6 } else { (per * 60 - per * 6) / 59 }; e.go(t(n), t(n + 1), Some((n % 60 == 0, &vec![1u8; size as usize])), &[(t(n), &[2u8; 512])], &[], &mut o); worst = worst.max(e.behind()); }
        let secs = 1800.0 * 1001.0 / 30000.0; assert!((o.len() as f64 * 8.0 / secs / Even::rate(5000) as f64 - 1.0).abs() < 0.001); assert!(worst < e.mux.hold - 9000, "{worst}");
        let (mut last, mut cc) = (None::<(i64, i64)>, None::<u8>);
        for (i, p) in o.chunks(188).enumerate() { if (p[1] as u16 & 31) << 8 | p[2] as u16 != VIDEO { continue; } if p[3] & 0x10 != 0 { if let Some(c) = cc { assert_eq!((c + 1) & 15, p[3] & 15); } cc = Some(p[3] & 15); }
            if p[3] & 0x20 != 0 && p[4] >= 7 && p[5] & 0x10 != 0 { let b = (p[6] as i64) << 25 | (p[7] as i64) << 17 | (p[8] as i64) << 9 | (p[9] as i64) << 1 | (p[10] >> 7) as i64; let exact = b * 300 + ((p[10] as i64 & 1) << 8 | p[11] as i64);
                if let Some((j, was)) = last { let gap = exact - was; assert!(gap < 27_000 * 40, "clock said too rarely: {gap}"); let should = (i as i64 - j) * 1504 * 27_000_000 / Even::rate(5000); assert!((gap - should).abs() <= 1); } last = Some((i as i64, exact)); } }
    }
    #[test] fn every_packet_is_whole_and_counted() {
        let mut m = Mux::default(); let mut o = vec![]; m.tables(&mut o); m.cue(&crate::cue::splice(1, true, 0, Some(1)), &mut o);
        for n in 0..400usize { m.picture(n as i64 * 3003, n % 60 == 0, &vec![n as u8; n * 7 + 1], &mut o); m.sound(n as i64 * 3003, &vec![1; n + 1], &mut o); }
        assert_eq!(o.len() % 188, 0); let mut seen = std::collections::HashMap::<u16, u8>::new(); let mut bytes = 0;
        for p in o.chunks(188) { assert_eq!(p[0], 0x47); let pid = (p[1] as u16 & 31) << 8 | p[2] as u16; let c = p[3] & 15; if let Some(w) = seen.insert(pid, c) { assert_eq!((w + 1) & 15, c); } let a = if p[3] & 0x20 != 0 { p[4] as usize + 1 } else { 0 }; assert!(a <= 184); if pid == VIDEO { bytes += 184 - a; } }
        assert_eq!(bytes, (0..400).map(|n| n * 7 + 1 + 14).sum::<usize>()); assert_eq!(seen.len(), 5);
    }
}
