//! What an encoder has made, in memory the sender can see. The encoder writes and never waits; the sender reads at
//! its own pace. The last half minute stays there, so a sender that starts again finds everything it missed.
use crate::shared::hash;
use std::sync::atomic::{AtomicU64, Ordering::SeqCst};
use windows::{core::{Result, HSTRING}, Win32::{Foundation::{HANDLE, INVALID_HANDLE_VALUE}, System::Memory::*}};

const SIZE: u64 = 32 << 20;
/// Never trust anything this close to being written over.
const EDGE: u64 = 4 << 20;
const HEAD: usize = 1024;
/// Bytes written so far. Which run of the encoder. How it encodes. Where each group of pictures starts.
const AT: usize = 0; pub const RUN: usize = 1; pub const CONFIG: usize = 2; const GROUPS: usize = 16;
pub const PICTURE: u8 = 0; pub const SOUND: u8 = 1; /// The first of the smaller sizes, the others follow.
pub const SMALL: u8 = 2;
/// This picture can be started from. The channel was showing what it should.
pub const KEY: u8 = 1; pub const FINE: u8 = 2;
pub struct Packet { pub kind: u8, pub flags: u8, pub n: i64, pub data: Vec<u8> }
pub struct Packets { p: *mut u8, _map: HANDLE }
unsafe impl Send for Packets {} unsafe impl Sync for Packets {}
impl Packets {
    pub fn open(name: &str, k: usize) -> Result<Self> { unsafe {
        let size = HEAD + SIZE as usize; let m = CreateFileMappingW(INVALID_HANDLE_VALUE, None, PAGE_READWRITE, 0, size as u32, &HSTRING::from(format!("Local\\PlajahPlayoutFeed-{:016x}-{k}", hash(name))))?;
        let v = MapViewOfFile(m, FILE_MAP_ALL_ACCESS, 0, 0, size); if v.Value.is_null() { return Err(windows::core::Error::from_win32()); } Ok(Self { p: v.Value as _, _map: m })
    } }
    pub fn word(&self, i: usize) -> &AtomicU64 { assert!(i < HEAD / 8); unsafe { &*(self.p as *const AtomicU64).add(i) } }
    fn copy_in(&self, at: u64, b: &[u8]) { let o = (at % SIZE) as usize; let n = b.len().min(SIZE as usize - o); unsafe { std::ptr::copy_nonoverlapping(b.as_ptr(), self.p.add(HEAD + o), n); std::ptr::copy_nonoverlapping(b.as_ptr().add(n), self.p.add(HEAD), b.len() - n); } }
    fn copy_out(&self, at: u64, b: &mut [u8]) { let o = (at % SIZE) as usize; let n = b.len().min(SIZE as usize - o); unsafe { std::ptr::copy_nonoverlapping(self.p.add(HEAD + o), b.as_mut_ptr(), n); std::ptr::copy_nonoverlapping(self.p.add(HEAD), b.as_mut_ptr().add(n), b.len() - n); } }
    /// One writer. `group`: this picture starts that group.
    pub fn write(&self, kind: u8, flags: u8, n: i64, data: &[u8], group: Option<i64>) {
        if data.len() as u64 > EDGE / 2 { return; } let at = self.word(AT).load(SeqCst); let mut h = [0u8; 16]; h[..4].copy_from_slice(&(data.len() as u32).to_le_bytes()); h[4] = kind; h[5] = flags; h[6] = 0x9A; h[8..].copy_from_slice(&n.to_le_bytes());
        self.copy_in(at, &h); self.copy_in(at + 16, data); if let Some(g) = group { self.word(GROUPS + g.rem_euclid(64) as usize).store(at + 1, SeqCst); }
        self.word(AT).store((at + 16 + data.len() as u64 + 7) & !7, SeqCst);
    }
    /// Where to start reading to have this group of pictures and what follows; the newest place if it is gone.
    pub fn find(&self, group: i64) -> u64 { let head = self.word(AT).load(SeqCst); (group - 1..group + 30).filter_map(|g| { let at = self.word(GROUPS + g.rem_euclid(64) as usize).load(SeqCst).checked_sub(1)?; (at < head && head - at < SIZE - EDGE).then_some(at) }).min().unwrap_or(head) }
    /// The next one, if there is one. Reading too slowly skips ahead.
    pub fn next(&self, at: &mut u64) -> Option<Packet> {
        let head = self.word(AT).load(SeqCst); if *at >= head { if *at > head { *at = head; } return None; }
        if head - *at > SIZE - EDGE { *at = head; return None; }
        let mut h = [0u8; 16]; self.copy_out(*at, &mut h); let len = u32::from_le_bytes([h[0], h[1], h[2], h[3]]) as u64; if h[6] != 0x9A || len > EDGE / 2 { *at = head; return None; }
        let mut data = vec![0u8; len as usize]; self.copy_out(*at + 16, &mut data); if self.word(AT).load(SeqCst) - *at > SIZE - EDGE / 2 { *at = self.word(AT).load(SeqCst); return None; }
        *at = (*at + 16 + len + 7) & !7; Some(Packet { kind: h[4], flags: h[5], n: i64::from_le_bytes([h[8], h[9], h[10], h[11], h[12], h[13], h[14], h[15]]), data })
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn a_reader_gets_everything_in_order_and_survives_being_overtaken() {
        let name = format!("test-{}", std::process::id()); let (w, r) = (Packets::open(&name, 0).unwrap(), Packets::open(&name, 0).unwrap()); let mut at = r.find(0); let mut want = 0;
        for n in 0..3000i64 { w.write(PICTURE, 0, n, &vec![n as u8; 20_000 + n as usize], (n % 60 == 0).then_some(n / 60)); if n % 50 == 0 { while let Some(p) = r.next(&mut at) { assert_eq!((p.n, p.data.len()), (want, 20_000 + want as usize)); assert!(p.data.iter().all(|x| *x == want as u8)); want += 1; } } }
        assert!(want > 2900); for n in 3000..5000i64 { w.write(PICTURE, 0, n, &vec![1; 30_000], (n % 60 == 0).then_some(n / 60)); } assert!(r.next(&mut at).is_none());
        let mut at = r.find(4800 / 60); let first = r.next(&mut at).unwrap().n; assert_eq!(first, 4740);
    }
}
