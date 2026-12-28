//! A small block of memory the watchdog and both players see. No files, no waiting: each side reads the other's
//! numbers directly, and it goes away by itself with the last process.
use std::sync::atomic::{AtomicU64, Ordering::SeqCst};
use windows::{core::{Result, HSTRING}, Win32::{Foundation::{HANDLE, INVALID_HANDLE_VALUE}, System::{Memory::*, SystemInformation::GetTickCount64}}};

pub struct Shared { p: *const AtomicU64, _map: HANDLE }
unsafe impl Send for Shared {}
unsafe impl Sync for Shared {}
pub const STOP: usize = 0; pub const FRONT: usize = 1; pub const WATCHDOG: usize = 2; pub const RESTARTS: usize = 3;
/// Items that killed a player twice: never opened again until the channel is restarted.
pub const POISON: std::ops::Range<usize> = 4..12;
/// Goes up when the operator changed something. The link's own numbers. When somebody last looked at the picture.
pub const EDITS: usize = 12; pub const LINK: usize = 13; pub const LINK_BEAT: usize = 14; pub const WATCHED: usize = 15;
/// Whoever keeps the playout disk stocked.
pub const MOVER: usize = 100; pub const MOVER_BEAT: usize = 101;
/// The live feed: its encoders have the slots after the players', and whoever sends it out has these. SOURCE: which encoder is being sent.
pub const OUT: usize = 2; pub const SENDER: usize = 110; pub const SENDER_BEAT: usize = 111; pub const SOURCE: usize = 112;
/// Whoever makes the pieces for TV platforms, whoever listens how loud everything is, and whoever talks to the other machine.
pub const PACKER: usize = 113; pub const PACKER_BEAT: usize = 114; pub const EAR: usize = 115; pub const EAR_BEAT: usize = 116; pub const PAIR: usize = 117; pub const PAIR_BEAT: usize = 118;
/// The other machine is on air: this one is ready, and sends nothing.
pub const HOLD: usize = 119; /// Somebody wants the main machine back on air.
pub const HAND: usize = 120; /// Whoever tells Plajah how this machine is.
pub const BELL: usize = 121; pub const BELL_BEAT: usize = 122;
pub const PID: usize = 0; pub const BEAT: usize = 1; pub const PULSE: usize = 2; pub const WINDOW: usize = 3; pub const HEALS: usize = 4; pub const ITEM: usize = 5; pub const READY: usize = 6; pub const FAULT: usize = 7; pub const GOOD: usize = 8; /// Loudest sample lately, as f32 bits.
pub const PEAK: usize = 9; /// How loud it is to a person, as f32 bits: the last three seconds, and the last hour or so.
pub const LOUD: usize = 10; pub const LOUD_HOUR: usize = 11;
/// The small copy: 480 x 270, four bytes a pixel.
pub const PIC_W: u32 = 480; pub const PIC_H: u32 = 270; const PIC: usize = (PIC_W * PIC_H * 4) as usize; const PIC_HEAD: usize = 4;
impl Shared {
    pub fn open(name: &str) -> Result<Self> { unsafe {
        let m = CreateFileMappingW(INVALID_HANDLE_VALUE, None, PAGE_READWRITE, 0, 4096, &HSTRING::from(format!("Local\\PlajahPlayout-{:016x}", hash(name))))?;
        let v = MapViewOfFile(m, FILE_MAP_ALL_ACCESS, 0, 0, 4096); if v.Value.is_null() { return Err(windows::core::Error::from_win32()); }
        Ok(Self { p: v.Value as _, _map: m })
    } }
    /// A second, larger block for the small copy of what is going out: [turn, w, h, ticks] and then the pixels.
    /// `turn` is odd while it is being written.
    pub fn picture(name: &str) -> Result<Self> { unsafe {
        let size = PIC_HEAD * 8 + PIC;
        let m = CreateFileMappingW(INVALID_HANDLE_VALUE, None, PAGE_READWRITE, 0, size as u32, &HSTRING::from(format!("Local\\PlajahPlayoutPicture-{:016x}", hash(name))))?;
        let v = MapViewOfFile(m, FILE_MAP_ALL_ACCESS, 0, 0, size); if v.Value.is_null() { return Err(windows::core::Error::from_win32()); }
        Ok(Self { p: v.Value as _, _map: m })
    } }
    /// Only on a block from `picture`.
    pub fn put_picture(&self, b: &[u8]) { if b.len() != PIC { return; } self.at(0).fetch_or(1, SeqCst); unsafe { std::ptr::copy_nonoverlapping(b.as_ptr(), self.p.add(PIC_HEAD) as *mut u8, PIC); } self.set(3, ticks()); self.at(0).fetch_add(1, SeqCst); }
    pub fn get_picture(&self) -> Option<(u64, Vec<u8>)> { for _ in 0..20 { let n = self.get(0); if n & 1 == 0 && n > 0 { let mut v = vec![0u8; PIC]; unsafe { std::ptr::copy_nonoverlapping(self.p.add(PIC_HEAD) as *const u8, v.as_mut_ptr(), PIC); } if self.get(0) == n { return Some((self.get(3), v)); } } std::thread::sleep(std::time::Duration::from_millis(1)); } None }
    pub fn at(&self, i: usize) -> &AtomicU64 { assert!(i < 512); unsafe { &*self.p.add(i) } }
    pub fn slot(&self, k: usize, f: usize) -> &AtomicU64 { self.at(16 + k * 16 + f) }
    pub fn get(&self, i: usize) -> u64 { self.at(i).load(SeqCst) }
    pub fn set(&self, i: usize, v: u64) { self.at(i).store(v, SeqCst) }
}
pub fn hash(s: &str) -> u64 { s.bytes().fold(0xcbf29ce484222325, |h, b| (h ^ b as u64).wrapping_mul(0x100000001b3)).max(1) }
pub fn ticks() -> u64 { unsafe { GetTickCount64() } }
