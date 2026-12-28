//! Everything the station owns: finds the files, listens to each once, and works out where it really begins, where the
//! next one may come in, and how loud it is. What people say about a file is kept apart and always wins.
use super::{folder::*, rotate::Track};
use crate::{folder::*, loud::Meter, measure, proc::alive, shared::*};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::{BTreeMap, HashMap}, path::{Path, PathBuf}, time::Duration};
use windows::{core::{GUID, HSTRING}, Win32::{System::{Com::StructuredStorage::PropVariantToStringAlloc, Com::CoTaskMemFree, Threading::*}, UI::Shell::PropertiesSystem::*}};

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)] pub struct Sound { pub path: String, len: u64, ns: u64, pub kind: String, pub shelf: String, pub title: String, #[serde(default)] pub by: String, #[serde(default)] pub album: String, pub secs: f64, #[serde(default)] pub start: f64, #[serde(default)] pub out: Option<f64>, #[serde(default)] pub lufs: Option<f64>, /// Its shape: 0 to 9, a character each.
    #[serde(default)] pub shape: String, #[serde(default)] pub whole: f64, #[serde(default)] pub bad: String }
pub type Book = BTreeMap<String, Sound>;
pub fn book(dir: &Path) -> Book { read(&dir.join("sounds.json")).unwrap_or_default() }
pub fn mine(dir: &Path) -> BTreeMap<String, Value> { read(&dir.join("mine.json")).or_else(|_| read(&dir.join("mine.last-good.json"))).unwrap_or_default() }
/// How loud each file is, and what the emergency sounds are: those on that shelf, or else some of the music.
pub fn levels(dir: &Path) -> (HashMap<String, f64>, Vec<(String, f64)>) {
    let b = book(dir); let own = |k: &str, most: usize| b.values().filter(|s| s.kind == k && s.bad.is_empty() && s.whole > 5.0).take(most).map(|s| (s.path.clone(), s.whole)).collect::<Vec<_>>(); let mut r = own("emergency", 50); if r.is_empty() { r = own("song", 12); } (b.values().filter_map(|s| Some((s.path.clone(), s.lufs?))).collect(), r)
}
/// The library as the hours are filled from it.
pub fn tracks(b: &Book, m: &BTreeMap<String, Value>) -> Vec<Track> { b.iter().filter(|(_, s)| s.bad.is_empty() && s.secs > 0.3).filter_map(|(id, s)| { let mut v = json!(Track { id: id.clone(), path: s.path.clone(), kind: s.kind.clone(), shelf: s.shelf.clone(), title: s.title.clone(), by: s.by.clone(), album: s.album.clone(), secs: s.secs, start: s.start, out: s.out, ..Default::default() }); if let Some(Value::Object(o)) = m.get(id) { for (k, x) in o { if !["id", "path"].contains(&k.as_str()) { v[k] = x.clone(); } } } let mut t: Track = serde_json::from_value(v).ok()?; t.start = t.start.clamp(0.0, (s.whole - 0.3).max(0.0)); t.secs = t.secs.clamp(0.3, (s.whole - t.start).max(0.3)); t.out = t.out.map(|o| o.clamp(0.05, t.secs)); Some(t) }).collect() }

/// From how loud it is every tenth of a second: where it begins, how long it lasts, and when the next one may come in.
pub fn marks(h: &[f32], lufs: f64, song: bool) -> (f64, f64, Option<f64>) {
    let db = |x: f32| 20.0 * (x as f64 + 1e-9).log10(); let first = h.iter().position(|x| db(*x) > (lufs - 28.0).max(-60.0)).unwrap_or(0); let last = h.iter().rposition(|x| db(*x) > (lufs - 32.0).max(-62.0)).unwrap_or(h.len().saturating_sub(1)); let start = (first as f64 * 0.1 - 0.05).max(0.0); let secs = ((last + 1) as f64 * 0.1 + 0.1 - start).min(h.len() as f64 * 0.1 - start).max(0.1);
    if !song { return (start, secs, None); } let avg = |i: usize| (h[i.saturating_sub(4)..=i].iter().map(|x| x * x).sum::<f32>() / 5.0).sqrt(); let full = (first..=last).rev().find(|i| db(avg(*i)) > lufs - 11.0).unwrap_or(last); let out = (full as f64 * 0.1 + 0.2 - start).max(secs - 14.0).min(secs); (start, secs, (secs - out > 0.25).then_some((out * 100.0).round() / 100.0))
}
fn said(p: &Path) -> (String, String, String) { unsafe {
    let f = GUID::from_u128(0x56A3372E_CE9C_11D2_9F0E_006097C686F6); let s = SHGetPropertyStoreFromParsingName::<_, _, IPropertyStore>(&HSTRING::from(p.as_os_str()), None, GPS_DEFAULT).ok(); let get = |fmtid: GUID, pid: u32| s.as_ref().and_then(|s| { let v = s.GetValue(&PROPERTYKEY { fmtid, pid }).ok()?; if v.is_empty() { return None; } let t = PropVariantToStringAlloc(&v).ok()?; let r = t.to_string().ok(); CoTaskMemFree(Some(t.0 as _)); r }).map(|x| x.trim().to_string()).unwrap_or_default();
    let (mut t, mut a, al) = (get(GUID::from_u128(0xF29F85E0_4FF9_1068_AB91_08002B27B3D9), 2), get(f, 2), get(f, 4)); let stem = p.file_stem().map(|s| s.to_string_lossy().replace('_', " ")).unwrap_or_default();
    if t.is_empty() { if let (Some((x, y)), true) = (stem.split_once(" - "), a.is_empty()) { a = x.trim().into(); t = y.trim().into(); } else { t = stem.trim().into(); } } (t, a, al)
} }
const EXT: [&str; 10] = ["mp3", "m4a", "aac", "wav", "flac", "wma", "mp4", "mov", "aif", "aiff"];
pub fn playable(p: &Path) -> bool { p.extension().is_some_and(|e| EXT.contains(&e.to_string_lossy().to_lowercase().as_str())) }
fn walk(d: &Path, deep: u32, out: &mut Vec<PathBuf>) { if deep > 6 || out.len() > 100_000 { return; } let Ok(r) = std::fs::read_dir(d) else { return }; for e in r.flatten() { let p = e.path(); if p.is_dir() { walk(&p, deep + 1, out); } else if playable(&p) && !e.file_name().to_string_lossy().starts_with('.') { out.push(p); } } }
/// Every file with its kind and shelf.
fn find(dir: &Path, st: &Station) -> Vec<(String, PathBuf, String, String)> {
    let mut v = vec![]; for (d, kind) in SHELVES { let root = dir.join(d); let _ = std::fs::create_dir_all(&root); let mut f = vec![]; walk(&root, 0, &mut f); for p in f { let rel = p.strip_prefix(&root).unwrap_or(&p); let shelf = if rel.components().count() > 1 { rel.components().next().unwrap().as_os_str().to_string_lossy().into_owned() } else { String::new() }; v.push((p, kind.to_string(), shelf)); } }
    for r in &st.folders { let root = PathBuf::from(r); let mut f = vec![]; walk(&root, 0, &mut f); for p in f { let rel = p.strip_prefix(&root).unwrap_or(&p); let shelf = if rel.components().count() > 1 { rel.components().next().unwrap().as_os_str().to_string_lossy().into_owned() } else { root.file_name().map(|x| x.to_string_lossy().into_owned()).unwrap_or_default() }; v.push((p, "song".into(), shelf)); } }
    v.into_iter().map(|(p, k, s)| { let n = p.strip_prefix(dir).unwrap_or(&p).to_string_lossy().to_lowercase(); (format!("{:016x}", hash(&n)), p, k, s) }).collect()
}
pub fn hear(p: &Path, kind: &str, go: &mut dyn FnMut() -> bool) -> Option<Sound> {
    let path = p.to_string_lossy().into_owned(); let (title, by, album) = said(p); let mut m = Meter::default(); let mut h: Vec<f32> = vec![]; let (mut s, mut n, mut k, mut all) = (0.0f64, 0usize, 0u32, 0usize);
    let r = measure::decode(&path, |b| { m.put(b); all += b.len(); for x in b { s += ((x[0] * x[0] + x[1] * x[1]) / 2.0) as f64; n += 1; if n == 4800 { h.push((s / 4800.0).sqrt() as f32); s = 0.0; n = 0; } } k += 1; k % 64 != 0 || go() }); if matches!(r, Ok(false)) { return None; }
    let whole = all as f64 / 48_000.0; let lufs = m.whole(); let bad = match (&r, lufs) { (Err(_), _) => "it cannot be played", _ if all == 0 => "there is no sound in it", (_, None) => "it is silent", _ => "" }; if h.is_empty() { h.push(0.0); } let (start, secs, out) = marks(&h, lufs.unwrap_or(-60.0), kind == "song"); let top = h.iter().cloned().fold(1e-6f32, f32::max);
    let shape = (0..120).map(|i| { let (a, b) = (i * h.len() / 120, ((i + 1) * h.len() / 120).max(i * h.len() / 120 + 1).min(h.len())); let v = h[a.min(h.len() - 1)..b].iter().cloned().fold(0.0f32, f32::max) / top; char::from(b'0' + (v * 9.0).round() as u8) }).collect(); Some(Sound { path, kind: kind.into(), title, by, album, secs: secs.min(whole.max(0.1)), start, out, lufs, shape, whole, bad: bad.into(), ..Default::default() })
}
pub fn run(dir: &Path, sh: &'static Shared) -> ! {
    unsafe { let _ = SetPriorityClass(GetCurrentProcess(), IDLE_PRIORITY_CLASS); let _ = windows::Win32::System::Com::CoInitializeEx(None, windows::Win32::System::Com::COINIT_MULTITHREADED); } let f = dir.join("sounds.json"); let note = dir.join("listen.now"); let mut b = book(dir); let stamp = |p: &Path| { let m = std::fs::metadata(p).ok()?; Some((m.len(), m.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_nanos() as u64)) };
    // The file being listened to when the last one of us died is most likely why.
    if let Ok(p) = std::fs::read_to_string(&note) { if let Some((len, ns)) = stamp(Path::new(&p)) { let id = format!("{:016x}", hash(&Path::new(&p).strip_prefix(dir).unwrap_or(Path::new(&p)).to_string_lossy().to_lowercase())); b.insert(id, Sound { path: p, len, ns, bad: "it cannot be played".into(), ..Default::default() }); let _ = put(&f, json!(b).to_string().as_bytes()); } let _ = std::fs::remove_file(&note); }
    loop {
        let mut go = || { sh.set(EAR_BEAT, ticks()); if sh.get(STOP) == 1 || !alive(sh.get(WATCHDOG)) && ticks() > 60_000 && sh.get(WATCHDOG) == 0 { let _ = std::fs::remove_file(dir.join("listen.now")); std::process::exit(0); } true }; go();
        let st = Station::load(dir); let all = find(dir, &st); let mut dirty = false; let n = b.len(); let ids: std::collections::HashSet<&String> = all.iter().map(|x| &x.0).collect();
        // A drive that is away for a moment must not empty the library.
        let away: Vec<&String> = st.folders.iter().filter(|r| !Path::new(r).is_dir()).collect(); b.retain(|id, s| ids.contains(id) || away.iter().any(|r| s.path.to_lowercase().starts_with(&r.to_lowercase()))); dirty |= b.len() != n;
        let mut want: Vec<_> = all.iter().filter_map(|(id, p, k, s)| { let t = stamp(p)?; b.get(id).is_none_or(|x| (x.len, x.ns) != t || x.kind != *k && !x.kind.is_empty()).then_some((id, p, k, s, t)) }).collect(); want.sort_by_key(|x| match x.2.as_str() { "emergency" => 0, "talk" | "cart" | "id" => 1, "ad" => 2, _ => 3 }); let left = want.len(); let _ = put(&dir.join("scan.json"), json!({"left": left, "all": all.len()}).to_string().as_bytes()); let mut last = ticks();
        for (i, (id, p, k, s, (len, ns))) in want.into_iter().enumerate() {
            // Still being copied in: next time round.
            if p.metadata().and_then(|m| m.modified()).ok().and_then(|m| m.elapsed().ok()).is_some_and(|e| e < Duration::from_millis(1500)) { continue; }
            let _ = std::fs::write(&note, p.to_string_lossy().as_bytes()); if let Some(x) = hear(p, k, &mut go) { b.insert(id.clone(), Sound { len, ns, shelf: s.clone(), ..x }); dirty = true; } let _ = std::fs::remove_file(&note); if ticks() - last > 2000 { last = ticks(); let _ = put(&f, json!(b).to_string().as_bytes()); let _ = put(&dir.join("scan.json"), json!({"left": left - i - 1, "all": all.len()}).to_string().as_bytes()); dirty = false; }
        }
        if dirty || !f.exists() { let _ = put(&f, json!(b).to_string().as_bytes()); } if left > 0 { let _ = put(&dir.join("scan.json"), json!({"left": 0, "all": all.len()}).to_string().as_bytes()); } for _ in 0..12 { go(); std::thread::sleep(Duration::from_millis(250)); }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn silence_is_left_out_and_the_next_one_comes_in_as_a_song_dies_away() {
        let mut h = vec![0.0f32; 8]; h.extend(vec![0.2; 1000]); h.extend((0..80).map(|i| 0.2 * (1.0 - i as f32 / 80.0))); h.extend(vec![0.0; 30]); let (s, n, o) = marks(&h, -14.0, true); assert!((s - 0.75).abs() < 0.06, "{s}"); assert!((n - 107.9).abs() < 0.6, "{n}"); let o = o.unwrap(); assert!(o > 103.0 && o < 107.0, "{o}");
        let mut h = vec![0.2f32; 500]; h.extend(vec![0.0; 10]); let (s, n, o) = marks(&h, -14.0, true); assert_eq!((s, o), (0.0, None)); assert!((n - 50.1).abs() < 0.11); assert_eq!(marks(&h, -14.0, false).2, None);
    }
    #[test] fn what_people_say_wins() { let mut b = Book::new(); b.insert("a".into(), Sound { path: "x".into(), kind: "song".into(), title: "raw".into(), secs: 100.0, whole: 103.0, ..Default::default() }); let mut m = BTreeMap::new(); m.insert("a".to_string(), json!({"title": "Real", "intro": 12.5, "pace": 3, "path": "evil", "secs": 900.0})); let t = &tracks(&b, &m)[0]; assert_eq!((t.title.as_str(), t.intro, t.pace, t.path.as_str(), t.secs), ("Real", 12.5, 3, "x", 103.0)); }
}
