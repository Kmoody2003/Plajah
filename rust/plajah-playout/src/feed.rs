//! The live feed's settings, and the arithmetic everybody who works on it agrees on.
use crate::{rundown::Rundown, shared::hash};
use serde::{Deserialize, Serialize};

fn yes() -> bool { true } fn h1080() -> u32 { 1080 } fn f30() -> u32 { 30 } fn k5000() -> u32 { 5000 }
/// One place it goes. `kind`: "plajah" asks Plajah for a way in every time it connects; "address" is anywhere else.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Default)]
pub struct To { pub id: String, pub name: String, pub kind: String, pub url: String, /// The stream key, locked to this Windows account (see lock).
    #[serde(default, skip_serializing_if = "String::is_empty")] pub key: String, #[serde(default)] pub on: bool,
    /// Where viewers get it, to see for ourselves that it arrives.
    #[serde(default, skip_serializing_if = "Option::is_none")] pub check: Option<String> }
/// outputs.json
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Feed { #[serde(default)] pub on: bool, #[serde(default = "h1080")] pub height: u32, #[serde(default = "f30")] pub fps: u32, #[serde(default = "k5000")] pub kbps: u32,
    /// A second encoder doing the same work, ready to carry on in the middle of anything.
    #[serde(default = "yes")] pub spare: bool, #[serde(default)] pub to: Vec<To>, #[serde(default, skip_serializing_if = "Option::is_none")] pub ffmpeg: Option<String>,
    /// The same picture in smaller sizes: height and kbit/s. For whoever takes the channel as pieces (pack.rs).
    #[serde(default, skip_serializing_if = "Vec::is_empty")] pub sizes: Vec<(u32, u32)>,
    /// Everything is played equally loud, at this level (LKFS). None: as it comes.
    #[serde(default, skip_serializing_if = "Option::is_none")] pub loud: Option<f64>,
    #[serde(default = "yes")] pub captions: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")] pub pack: Option<Pack>, #[serde(default, skip_serializing_if = "Option::is_none")] pub pair: Option<Pair> }
/// The channel as a list of short pieces, the way TV platforms fetch it. `to`: a folder, or an https address that takes files.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Default)]
pub struct Pack { #[serde(default)] pub on: bool, #[serde(default)] pub to: String, #[serde(default, skip_serializing_if = "String::is_empty")] pub key: String, /// Where the platforms fetch it.
    #[serde(default)] pub public: String }
/// Two machines with the same channel. `with`: the main one's address, told only to the spare one.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Default)]
pub struct Pair { #[serde(default)] pub on: bool, #[serde(default)] pub spare: bool, #[serde(default)] pub with: String, #[serde(default)] pub port: u16, #[serde(default)] pub key: String }
pub fn sized(height: u32) -> (u32, u32) { let h = [216, 270, 360, 480, 540, 720, 1080, 1440, 2160].into_iter().min_by_key(|h: &u32| h.abs_diff(height)).unwrap(); ((h * 16 / 9 + 1) & !1, h) }
impl Default for Feed { fn default() -> Self { serde_json::from_str("{}").unwrap() } }
impl Feed {
    pub fn active(&self) -> bool { self.on && (self.to.iter().any(|t| t.on) || self.packs()) }
    pub fn packs(&self) -> bool { self.on && self.pack.as_ref().is_some_and(|p| p.on) }
    pub fn pairs(&self) -> bool { self.on && self.pair.as_ref().is_some_and(|p| p.on) }
    /// The smaller pictures that are really made: none without somebody to take them, never bigger than the feed itself.
    pub fn small(&self) -> Vec<((u32, u32), u32)> { if !self.packs() { return vec![]; } let mut v: Vec<_> = self.sizes.iter().map(|s| (sized(s.0), s.1.clamp(150, 20_000))).filter(|s| s.0 .1 < self.size().1).collect(); v.sort_by_key(|s| std::cmp::Reverse(s.0 .1)); v.dedup_by_key(|s| s.0); v.truncate(4); v }
    pub fn size(&self) -> (u32, u32) { sized(self.height.max(360)) }
    pub fn kbps(&self) -> u32 { self.kbps.clamp(500, 40_000) }
    /// Changes when the pictures themselves have to be made differently.
    pub fn config(&self) -> u64 { hash(&format!("{:?} {} {} {:?} {:?} {}", self.size(), self.fps, self.kbps(), self.small(), self.loud, self.captions)) }
}
/// Pictures of the feed, counted from the rundown's beginning. Every so many of the rundown's own.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Beat { pub begins: i64, pub num: i64, pub den: i64, pub group: i64 }
impl Beat {
    pub fn new(r: &Rundown, fps: u32) -> Self { let own = r.rate.0 as f64 / r.rate.1 as f64; let step = (own / fps.clamp(10, 60) as f64).round().max(1.0) as i64; let (num, den) = (r.rate.0, r.rate.1 * step); Self { begins: r.begins, num, den, group: (2.0 * num as f64 / den as f64).round().max(1.0) as i64 } }
    pub fn secs(&self) -> f64 { self.den as f64 / self.num as f64 }
    /// UTC seconds at which picture `n` is due.
    pub fn at(&self, n: i64) -> f64 { self.begins as f64 / 1e3 + (n as i128 * self.den as i128) as f64 / self.num as f64 }
    pub fn picture_at(&self, utc: f64) -> i64 { ((utc - self.begins as f64 / 1e3) * self.num as f64 / self.den as f64 /* a time of day is only known to a quarter of a millionth of a second */ + 1e-4).floor() as i64 }
    /// In 1/90000 s.
    pub fn ticks(&self, n: i64) -> i64 { (n as i128 * self.den as i128 * 90_000).div_euclid(self.num as i128) as i64 }
    /// The first sample (48000 a second) that belongs to picture `n`.
    pub fn sample(&self, n: i64) -> i64 { let x = n as i128 * self.den as i128 * 48_000; ((x + self.num as i128 - 1).div_euclid(self.num as i128)) as i64 }
    /// The first block of sound whose time falls in or after picture `n`.
    pub fn block(&self, n: i64) -> i64 { let t = self.ticks(n); (t + 1919).div_euclid(1920) }
}

/// Stream keys are written down locked to this Windows account.
#[cfg(windows)] pub fn lock(s: &str) -> Option<String> { crypt(s.as_bytes(), true).map(|b| b.iter().map(|x| format!("{x:02x}")).collect()) }
#[cfg(windows)] pub fn unlock(s: &str) -> Option<String> { if s.len() % 2 != 0 || !s.is_ascii() { return None; } let b: Option<Vec<u8>> = (0..s.len() / 2).map(|i| u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).ok()).collect(); String::from_utf8(crypt(&b?, false)?).ok() }
#[cfg(windows)] fn crypt(b: &[u8], close: bool) -> Option<Vec<u8>> {
    use windows::Win32::{Foundation::{LocalFree, HLOCAL}, Security::Cryptography::*}; let i = CRYPT_INTEGER_BLOB { cbData: b.len() as u32, pbData: b.as_ptr() as *mut _ }; let mut o = CRYPT_INTEGER_BLOB::default();
    unsafe { if close { CryptProtectData(&i, windows::core::w!("Plajah playout"), None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut o) } else { CryptUnprotectData(&i, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut o) }.ok()?; let v = std::slice::from_raw_parts(o.pbData, o.cbData as usize).to_vec(); let _ = LocalFree(HLOCAL(o.pbData as _)); Some(v) }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn beat(fps: u32) -> Beat { Beat::new(&Rundown { rate: (60000, 1001), begins: 1_800_000_000_000, repeat: false, filler: None, items: vec![], breaks: vec![] }, fps) }
    #[test] fn a_year_of_pictures_and_sound_stays_together() {
        for b in [beat(30), beat(60)] { let year = b.picture_at(b.at(0) + 365.0 * 86400.0); for n in [0, 1, 59, 60, year, year + 1] {
            assert_eq!(b.picture_at(b.at(n)), n); let (s, t) = (b.sample(n) as f64 / 48000.0, b.ticks(n) as f64 / 90000.0); assert!((s - t).abs() < 0.0001, "{n}: {s} {t}");
            // Every block belongs to exactly one picture.
            assert!(b.block(n + 1) >= b.block(n)); let k = b.block(n); assert!(k * 1920 >= b.ticks(n) && (k - 1) * 1920 < b.ticks(n)); } }
        assert_eq!((beat(30).group, beat(60).group), (60, 120)); assert_eq!(beat(30).ticks(1), 3003);
    }
    #[cfg(windows)] #[test] fn a_key_comes_back_only_unlocked() { let l = lock("abc-123?user=x").unwrap(); let plain: String = "abc-123".bytes().map(|b| format!("{b:02x}")).collect(); assert!(!l.contains(&plain) && !l.contains("abc-123")); assert_eq!(unlock(&l).unwrap(), "abc-123?user=x"); assert!(unlock("00").is_none()); }
}
