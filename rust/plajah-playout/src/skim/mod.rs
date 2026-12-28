//! The skimmer: records what people really receive, compares it with what we sent, and keeps the proof that adverts
//! came through. It has nothing to do with the playout server but reading its log, and is best on another machine:
//! a fault there must not hide itself.
//!
//! One process takes in each place (skim-take), one judges (skim-judge), one talks to the control room (skim-desk).
pub mod print; pub mod take; pub mod judge; pub mod desk;
use crate::folder::*;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

/// Where the takers' numbers begin in the shared block: for each a name, a process and a sign of life.
pub const TAKERS: usize = 200; pub const MOST: usize = 16; pub const JUDGE: usize = 260; pub const JUDGE_BEAT: usize = 261;

#[derive(Clone, Default, Serialize, Deserialize, PartialEq)] #[serde(default)]
pub struct Place { pub id: String, pub name: String, /// Our own output, before anybody else touches it. Otherwise: what a carrier gives its viewers.
    pub own: bool, /// Address, locked: it may hold a password.
    pub url: String, /// Only sound: a radio station.
    pub sound: bool, pub on: bool }
#[derive(Clone, Serialize, Deserialize)] #[serde(default)]
pub struct Skim { pub name: String, pub link: u16, pub origins: Vec<String>, pub ffmpeg: String, pub places: Vec<Place>, /// Playout folders whose log says what aired.
    pub logs: Vec<String>, /// On another machine the same files have another path: from, to.
    pub paths: Vec<(String, String)>, pub keep: u32, pub proof: u32, /// Seconds before each of these is an alarm.
    pub black: f64, pub frozen: f64, pub silent: f64, pub other: f64, /// How far behind us a carrier may be, in minutes.
    pub behind: f64, pub lab: bool }
impl Default for Skim { fn default() -> Self { Self { name: String::new(), link: 4880, origins: vec![], ffmpeg: String::new(), places: vec![], logs: vec![], paths: vec![], keep: 14, proof: 730, black: 5.0, frozen: 15.0, silent: 12.0, other: 20.0, behind: 15.0, lab: false } } }
impl Skim {
    pub fn load(dir: &Path) -> Self { read(&dir.join("skimmer.json")).or_else(|_| read(&dir.join("skimmer.last-good.json"))).unwrap_or_default() }
    pub fn ffmpeg(&self) -> String { crate::radio::folder::Station { ffmpeg: self.ffmpeg.clone(), ..Default::default() }.ffmpeg() }
    pub fn here(&self, p: &str) -> String { for (a, b) in &self.paths { if !a.is_empty() && p.len() >= a.len() && p.is_char_boundary(a.len()) && p[..a.len()].replace('\\', "/").eq_ignore_ascii_case(&a.replace('\\', "/")) { return format!("{b}{}", &p[a.len()..]); } } p.into() }
}
/// What may be opened. A file only on a practice skimmer.
pub fn allowed(u: &str, lab: bool) -> bool { let l = u.to_ascii_lowercase(); u.len() < 2000 && !u.chars().any(|c| c.is_control()) && (["https://", "http://", "rtmp://", "rtmps://", "srt://", "rtsp://", "rtp://", "udp://", "dshow:"].iter().any(|x| l.starts_with(x) && l.len() > x.len()) || lab && Path::new(u).is_file()) }
/// An address without what may be secret in it.
pub fn masked(u: &str) -> String { let u = u.split(['?', '#']).next().unwrap_or(""); match u.split_once("://") { Some((a, r)) => { let (host, path) = r.split_at(r.find('/').unwrap_or(r.len())); let host = host.rsplit('@').next().unwrap_or(""); if a.starts_with("rtmp") { format!("{a}://{host}/…") } else { format!("{a}://{host}{path}") } } None => u.into() } }
pub fn secret(p: &Place) -> String { crate::feed::unlock(&p.url).unwrap_or_default() }
pub fn now_ms() -> i64 { (utc() * 1e3) as i64 }

/// One uninterrupted stretch of a place. Its parts share one clock: piece `n` of the recording begins `n` minutes after `start`.
#[derive(Clone, Default, Serialize, Deserialize, Debug)] pub struct Run { pub id: i64, pub start: i64, pub hops: i64, pub pics: i64 }
pub fn runs(dir: &Path, place: &str) -> Vec<Run> { let mut v: Vec<Run> = std::fs::read_dir(dir.join("runs").join(place)).into_iter().flatten().flatten().filter(|f| f.path().extension().is_some_and(|x| x == "json")).filter_map(|f| read(&f.path()).ok()).collect(); v.sort_by_key(|r| r.start); v }
pub fn file(dir: &Path, place: &str, run: i64, end: &str) -> PathBuf { dir.join("runs").join(place).join(format!("{run}.{end}")) }
/// The skimmer's watchdog: starts a taker for each place, and brings back whatever stops or hangs.
pub fn keep(dir: &Path, sh: &'static crate::shared::Shared) {
    use crate::{proc::*, shared::*}; use serde_json::json; use std::{collections::HashMap, time::Duration}; use windows::{core::HSTRING, Win32::{Foundation::*, System::{Power::*, Threading::*}}};
    let _one = unsafe { let m = CreateMutexW(None, true, &HSTRING::from(format!("Local\\PlajahPlayoutWatch-{:016x}", hash(&dir.to_string_lossy().to_lowercase())))); if GetLastError() == ERROR_ALREADY_EXISTS { return; } m }; unsafe { SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED); }
    sh.set(STOP, 0); sh.set(WATCHDOG, std::process::id() as u64); log(dir, "watchdog", json!({"ev": "watchdog"})); let mut wait: HashMap<usize, u64> = HashMap::new(); let mut sk = Skim::load(dir); let mut seen = None; let mut bell = 0;
    loop {
        if sh.get(STOP) == 1 { std::thread::sleep(Duration::from_millis(1500)); for k in 0..MOST { let p = sh.get(TAKERS + k * 3 + 1); if alive(p) { end(p); } sh.set(TAKERS + k * 3, 0); sh.set(TAKERS + k * 3 + 1, 0); } for k in [JUDGE, LINK] { let p = sh.get(k); if alive(p) { end(p); } sh.set(k, 0); } sh.set(WATCHDOG, 0); log(dir, "watchdog", json!({"ev": "stopped"})); return; }
        let st = std::fs::metadata(dir.join("skimmer.json")).and_then(|m| m.modified()).ok(); let changed = st != seen; if changed { let new = Skim::load(dir); for k in 0..MOST { let h = sh.get(TAKERS + k * 3); if h == 0 { continue; } let was = sk.places.iter().find(|p| hash(&p.id) == h); let is = new.places.iter().find(|p| hash(&p.id) == h); if is.is_none_or(|p| !p.on) || was.zip(is).is_some_and(|(a, b)| a.url != b.url || a.sound != b.sound) { end(sh.get(TAKERS + k * 3 + 1)); sh.set(TAKERS + k * 3 + 1, 0); if is.is_none_or(|p| !p.on) { sh.set(TAKERS + k * 3, 0); } wait.remove(&k); } } sk = new; seen = st; }
        for p in sk.places.iter().filter(|p| p.on) { let h = hash(&p.id); let Some(k) = (0..MOST).find(|k| sh.get(TAKERS + k * 3) == h).or_else(|| (0..MOST).find(|k| sh.get(TAKERS + k * 3) == 0)) else { continue }; sh.set(TAKERS + k * 3, h); let (pid, beat) = (TAKERS + k * 3 + 1, TAKERS + k * 3 + 2); if tend(dir, sh, pid, beat, 45_000, &p.name, wait.get(&k).copied().unwrap_or(0), &["skim-take", &p.id, &k.to_string()]) { wait.insert(k, ticks() + 2000); } }
        if tend(dir, sh, JUDGE, JUDGE_BEAT, 180_000, "judging", wait.get(&90).copied().unwrap_or(0), &["skim-judge"]) { wait.insert(90, ticks() + 2000); } if tend(dir, sh, LINK, LINK_BEAT, 15_000, "the desk", wait.get(&91).copied().unwrap_or(0), &["skim-desk"]) { wait.insert(91, ticks() + 2000); }
        crate::bell::keep(dir, sh, &mut bell); std::thread::sleep(Duration::from_millis(200));
    }
}
#[allow(clippy::too_many_arguments)]
fn tend(dir: &Path, sh: &'static crate::shared::Shared, pid: usize, beat: usize, most: u64, what: &str, wait: u64, cmd: &[&str]) -> bool {
    use crate::{proc::*, shared::*}; use serde_json::json; let p = sh.get(pid); let mut up = alive(p); if up && ticks().saturating_sub(sh.get(beat)) > most { end(p); up = false; log(dir, "watchdog", json!({"ev": "fault", "why": format!("{what} got stuck, starting it again")})); sh.set(pid, 0); } else if !up && p != 0 { log(dir, "watchdog", json!({"ev": "fault", "why": format!("{what} stopped, starting it again")})); sh.set(pid, 0); }
    if up || ticks() < wait { return false; } sh.set(beat, ticks()); if let Some(p) = spawn(dir, cmd) { sh.set(pid, p as u64); } true
}
#[cfg(test)] mod tests { use super::*;
    #[test] fn secrets_do_not_show() { assert_eq!(masked("https://u:pw@tv.example/a/live.m3u8?token=1"), "https://tv.example/a/live.m3u8"); assert_eq!(masked("rtmp://a.example/live/abcd-key"), "rtmp://a.example/…"); assert!(!allowed("file:///c:/x", false)); assert!(!allowed("C:/x.mp4", false)); assert!(allowed("srt://10.0.0.1:9000", false)); }
    #[test] fn paths_of_another_machine() { let s = Skim { paths: vec![("D:/media".into(), r"\\playout\media".into())], ..Default::default() }; assert_eq!(s.here(r"d:\media\ads\a.mp4"), r"\\playout\media\ads\a.mp4"); assert_eq!(s.here("E:/x"), "E:/x"); }
}
