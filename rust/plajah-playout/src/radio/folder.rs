//! What is in a station's folder.
//!   station.json   the settings        clocks.json  what each hour is made of     list.json  what airs, hour by hour
//!   acts.json      what the desk did   sounds.json  what every file sounds like   mine.json  what people said about them
//!   music/<shelf>, ads, ids, sweeps, news, beds, emergency, carts, voice: where the files go. asrun: what aired.
use super::{plan::*, rotate::*};
use crate::folder::read;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

fn yes() -> bool { true } fn one() -> u8 { 1 } fn m16() -> f64 { -16.0 } fn ten() -> f64 { 10.0 } fn twelve() -> f64 { 12.0 } fn k128() -> u32 { 128 } fn door() -> u16 { 4840 }
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)] pub struct Place { pub id: String, pub name: String, /// icecast://host:port/mount (icecasts: safe), or rds://host:port
    pub url: String, #[serde(default)] pub user: String, #[serde(default, skip_serializing_if = "String::is_empty")] pub key: String, #[serde(default)] pub on: bool, /// rds: what to send, with {title} and {artist}.
    #[serde(default, skip_serializing_if = "String::is_empty")] pub say: String }
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)] pub struct Out { pub id: String, #[serde(default)] pub name: String }
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)] pub struct Source { pub name: String, pub from: String }
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)] pub struct Station {
    #[serde(default)] pub name: String, /// Sound cards it plays on: the transmitter, the studio.
    #[serde(default)] pub outs: Vec<Out>, #[serde(default)] pub places: Vec<Place>, #[serde(default = "k128")] pub kbps: u32,
    /// The stream as short pieces: a folder or an https address, and where listeners get it.
    #[serde(default)] pub web: Option<crate::feed::Pack>,
    /// How loud it goes out (LUFS), and how much is done to the sound: 0, 1, 2.
    #[serde(default = "m16")] pub loud: f64, #[serde(default = "one")] pub shape: u8,
    #[serde(default)] pub mic: Option<String>, #[serde(default = "twelve")] pub duck: f64, #[serde(default)] pub sources: Vec<Source>,
    /// So many seconds of nothing, and the emergency sounds begin.
    #[serde(default = "ten")] pub silence: f64, #[serde(default)] pub folders: Vec<String>, #[serde(default)] pub ffmpeg: String, #[serde(default = "door")] pub link: u16, #[serde(default)] pub origins: Vec<String>, #[serde(default = "yes")] pub fills: bool, #[serde(default)] pub lab: bool }
impl Default for Station { fn default() -> Self { serde_json::from_str("{}").unwrap() } }
impl Station {
    pub fn load(dir: &Path) -> Self { read(&dir.join("station.json")).or_else(|_| read(&dir.join("station.last-good.json"))).unwrap_or_default() }
    pub fn ffmpeg(&self) -> String { if !self.ffmpeg.is_empty() { return self.ffmpeg.clone(); } let own = std::env::current_exe().ok().and_then(|p| Some(p.parent()?.join("ffmpeg.exe"))).filter(|p| p.exists()); own.map_or("ffmpeg".into(), |p: PathBuf| p.to_string_lossy().into_owned()) }
}
pub const SHELVES: [(&str, &str); 9] = [("music", "song"), ("ads", "ad"), ("ids", "id"), ("sweeps", "sweep"), ("news", "news"), ("beds", "fill"), ("emergency", "emergency"), ("carts", "cart"), ("voice", "talk")];
pub fn list(dir: &Path) -> Result<List, String> { read(&dir.join("list.json")).or_else(|e| read(&dir.join("list.last-good.json")).map_err(|_| e)) }
pub fn acts(dir: &Path) -> Acts { read(&dir.join("acts.json")).or_else(|_| read(&dir.join("acts.last-good.json"))).unwrap_or_default() }
pub fn clocks(dir: &Path) -> Clocks { read(&dir.join("clocks.json")).or_else(|_| read(&dir.join("clocks.last-good.json"))).unwrap_or_else(|_| usual()) }
pub fn now_ms() -> i64 { (crate::folder::utc() * 1e3) as i64 }
/// How far this computer's own time of day is from UTC, at that moment.
pub fn zone(ms: i64) -> i64 { unsafe {
    use windows::Win32::{Foundation::{FILETIME, SYSTEMTIME}, System::Time::*}; let n = ((ms / 1000 * 1000 + 11_644_473_600_000) * 10_000) as u64; let f = FILETIME { dwLowDateTime: n as u32, dwHighDateTime: (n >> 32) as u32 }; let (mut s, mut l, mut o) = (SYSTEMTIME::default(), SYSTEMTIME::default(), FILETIME::default());
    if FileTimeToSystemTime(&f, &mut s).is_err() || SystemTimeToTzSpecificLocalTime(None, &s, &mut l).is_err() || SystemTimeToFileTime(&l, &mut o).is_err() { return 0; } ((((o.dwHighDateTime as u64) << 32 | o.dwLowDateTime as u64) as i64) - n as i64) / 10_000
} }
/// The hour this moment is in: when it began, which day (0: Sunday) and which hour of the day.
pub fn hour_of(ms: i64) -> (i64, usize, usize) { let l = ms + zone(ms); let h = l.div_euclid(3_600_000); (ms - l.rem_euclid(3_600_000), (h.div_euclid(24) + 4).rem_euclid(7) as usize, h.rem_euclid(24) as usize) }
#[cfg(test)] mod tests { use super::*; #[test] fn hours_begin_on_the_hour_of_the_day() { let t = now_ms(); let (a, d, h) = hour_of(t); assert!(a <= t && t - a < 3_600_000); assert_eq!((a + zone(a)) % 3_600_000, 0); assert!(d < 7 && h < 24); let (b, _, k) = hour_of(a + 3_600_000 + 1); assert!(b == a + 3_600_000 && (k == (h + 1) % 24 || k == h || k == (h + 2) % 24)); } }
