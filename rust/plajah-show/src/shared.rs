//! What outlives a crash. A small block of memory held by the watchdog and the player: where the song is, what
//! is muted, how loud each bus is. A new player reads it and carries on where the band is by then.
use std::sync::atomic::{AtomicU64, Ordering::*};
use windows::{core::{Result, HSTRING}, Win32::{Foundation::INVALID_HANDLE_VALUE, System::{Memory::*, Performance::*, SystemInformation::GetTickCount64}}};

pub struct Shared(*const AtomicU64);
unsafe impl Send for Shared {}
unsafe impl Sync for Shared {}
pub const STOP: usize = 0; pub const WATCHDOG: usize = 1; pub const PID: usize = 2; pub const BEAT: usize = 3;
/// 1 while a device is being opened (drivers may take seconds), 2 while sound runs.
pub const PHASE: usize = 4; pub const RESTARTS: usize = 5; pub const STEM_MUTE: usize = 6; pub const BUS_MUTE: usize = 7;
pub const BUS_GAIN: usize = 8; pub const INIT: usize = 17;
pub const BLOCKS: usize = 18; /// Times the device ran out of sound. Blocks that took longer than they last. The longest one, in µs.
pub const GAPS: usize = 19; pub const LATE: usize = 20; pub const WORST: usize = 21; pub const PORT: usize = 22;
const TURN: usize = 23; /// Times the song had to be moved to where the band is, and by how much in all (ms).
pub const SKIPS: usize = 24; pub const SKIPPED_MS: usize = 25;
pub const MIDI_SENT: usize = 26; pub const MIDI_WORST: usize = 27; pub const MIDI_LATE: usize = 28; pub const MIDI_LOST: usize = 29;
/// The player standing by, and whether it could take over this moment.
pub const SPARE: usize = 30; pub const READY: usize = 31;
/// Times the device's own clock jumped: sound lost below us, in Windows or the driver.
pub const SLIPS: usize = 40; /// The shortest way to the speaker any player has seen (in clock ticks), and on which device.
pub const WAY: usize = 41; pub const WAY_OF: usize = 42; pub const PEAK: usize = 32; const SLOTS: usize = 64;

/// Where the song is. `pos` is heard at `qpc`.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Now { pub song: u32, pub pos: u64, pub count: u64, pub section: u32, pub queued: Option<u32>, pub quick: u64, pub playing: bool, pub looping: bool, pub rate: u32, pub qpc: i64 }

impl Shared {
    pub fn open(name: &str) -> Result<&'static Self> { unsafe {
        // The handle is kept for the life of the process on purpose.
        let m = CreateFileMappingW(INVALID_HANDLE_VALUE, None, PAGE_READWRITE, 0, 4096, &HSTRING::from(format!("Local\\PlajahShow-{:016x}", hash(name))))?;
        let v = MapViewOfFile(m, FILE_MAP_ALL_ACCESS, 0, 0, 4096);
        if v.Value.is_null() { return Err(windows::core::Error::from_win32()); }
        Ok(Box::leak(Box::new(Self(v.Value as _))))
    } }
    /// The same numbers without the sharing, for tests.
    pub fn private() -> &'static Self { Box::leak(Box::new(Self(Box::leak((0..512).map(|_| AtomicU64::new(0)).collect::<Vec<_>>().into_boxed_slice()).as_ptr()))) }
    pub fn at(&self, i: usize) -> &AtomicU64 { assert!(i < 512); unsafe { &*self.0.add(i) } }
    pub fn get(&self, i: usize) -> u64 { self.at(i).load(SeqCst) }
    pub fn set(&self, i: usize, v: u64) { self.at(i).store(v, SeqCst) }
    pub fn max(&self, i: usize, v: u64) { self.at(i).fetch_max(v, Relaxed); }
    pub fn gain(&self, bus: usize) -> f32 { f32::from_bits(self.at(BUS_GAIN + bus).load(Relaxed) as u32) }

    /// Two copies, written in turn: dying halfway through one leaves the other whole.
    pub fn put(&self, n: &Now) {
        let t = self.get(TURN) + 1; let s = SLOTS + (t as usize & 1) * 16;
        let q = n.queued.map_or(0, |q| q as u64 + 1);
        for (i, v) in [n.song as u64, n.pos, n.count, n.section as u64, q, n.quick, n.playing as u64 | (n.looping as u64) << 1, n.rate as u64, n.qpc as u64].into_iter().enumerate() { self.at(s + i).store(v, Release); }
        self.set(TURN, t);
    }
    pub fn now(&self) -> Option<Now> {
        for _ in 0..50 {
            let t = self.get(TURN); if t == 0 { return None; }
            let g = |i: usize| self.at(SLOTS + (t as usize & 1) * 16 + i).load(Acquire);
            let n = Now { song: g(0) as u32, pos: g(1), count: g(2), section: g(3) as u32, queued: g(4).checked_sub(1).map(|q| q as u32), quick: g(5), playing: g(6) & 1 == 1, looping: g(6) & 2 == 2, rate: g(7) as u32, qpc: g(8) as i64 };
            if self.get(TURN).wrapping_sub(t) < 2 && self.get(TURN) == t { return Some(n); }
        }
        None
    }
}
pub fn hash(s: &str) -> u64 { s.bytes().fold(0xcbf29ce484222325, |h, b| (h ^ b as u64).wrapping_mul(0x100000001b3)).max(1) }
pub fn ticks() -> u64 { unsafe { GetTickCount64() } }
pub fn qpc() -> i64 { let mut t = 0; unsafe { let _ = QueryPerformanceCounter(&mut t); } t }
pub fn freq() -> i64 { static F: std::sync::OnceLock<i64> = std::sync::OnceLock::new(); *F.get_or_init(|| { let mut f = 0; unsafe { let _ = QueryPerformanceFrequency(&mut f); } f.max(1) }) }
