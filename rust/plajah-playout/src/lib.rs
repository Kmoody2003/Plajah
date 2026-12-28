//! Plajah playout engine. See clock.rs for timing, clip.rs for decoding, engine.rs for the output,
//! ffi.rs for the C interface the Windows app calls.
pub mod clock;
pub mod rundown;
pub mod plan;
pub mod files;
pub mod folder;
#[cfg(windows)] pub mod air;
#[cfg(windows)] pub mod shared;
#[cfg(windows)] pub mod proc;
#[cfg(windows)] pub mod sound;

/// Lock that survives a panic elsewhere. The data is a playlist and counters, always whole between statements;
/// refusing to touch it again would turn one bad clip into a dead channel.
pub trait Lk<T> { fn lk(&self) -> std::sync::MutexGuard<'_, T>; }
impl<T> Lk<T> for std::sync::Mutex<T> { fn lk(&self) -> std::sync::MutexGuard<'_, T> { self.lock().unwrap_or_else(|e| e.into_inner()) } }
#[cfg(windows)] pub mod clip;
#[cfg(windows)] pub mod engine;
#[cfg(windows)] pub mod ffi;
#[cfg(windows)] pub mod link;
#[cfg(windows)] pub mod mover;
pub mod wrap;
pub mod mp4;
pub mod feed;
#[cfg(windows)] pub mod cue;
#[cfg(windows)] pub mod ts;
pub mod cc;
pub mod loud;
#[cfg(windows)] pub mod tape;
#[cfg(windows)] pub mod pack;
#[cfg(windows)] pub mod measure;
#[cfg(windows)] pub mod bell; #[cfg(windows)] pub mod pair;
#[cfg(windows)] pub mod radio;
#[cfg(windows)] pub mod skim;
#[cfg(windows)] pub mod out;
#[cfg(windows)] pub mod send;
#[cfg(windows)] pub mod rtmp;
#[cfg(windows)] pub(crate) mod tls;
#[cfg(windows)] pub mod encode;
#[cfg(windows)] pub mod packets;
#[cfg(windows)] pub mod storage;
