//! Keeps the playout disk stocked: brings files in from storage before they air, proves every copy, and (only when
//! storage.json says so) clears what is no longer needed. A process of its own; the channel never waits for it.
//! A file only appears under its real name once it is whole and has been read back.
use crate::{files::*, folder::*, rundown::Rundown, shared::*, storage::{self, Info}};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::{HashMap, HashSet}, io::{Read, Seek, SeekFrom, Write}, os::windows::fs::OpenOptionsExt, path::{Path, PathBuf}, time::{Duration, Instant}};
use windows::{core::HSTRING, Win32::{Security::Cryptography::*, Storage::FileSystem::GetDiskFreeSpaceExW, System::Threading::*}};

const HOUR: i64 = 3_600_000; const CHUNK: usize = 1 << 20;
/// Written through to the disk this often: after a power cut we carry on from the last such point.
const SAFE: u64 = 256 << 20;

#[derive(Clone, Deserialize)] struct Media { path: String, #[serde(default)] from: Option<String>, #[serde(default)] title: Option<String>, #[serde(default)] sha256: Option<String> }
/// coming.json: what the schedule has for the days ahead, further than the rundown reaches.
#[derive(Default, Deserialize)] struct Coming { #[serde(default)] until: i64, #[serde(default)] items: Vec<(String, i64)> }
#[derive(Serialize, Deserialize, Default, PartialEq)] struct Part { from: String, size: u64, tag: String, safe: u64, /// Fingerprint of the first `safe` bytes.
    #[serde(default)] sum: String }
#[derive(Clone, Default)] struct Miss { why: String, times: u32, again: i64 }

/// SHA-256, from Windows.
struct Sum(BCRYPT_HASH_HANDLE);
impl Sum {
    fn new() -> Option<Sum> { let mut h = BCRYPT_HASH_HANDLE::default(); unsafe { BCryptCreateHash(BCRYPT_SHA256_ALG_HANDLE, &mut h, None, None, 0) }.is_ok().then_some(Sum(h)) }
    fn add(&self, b: &[u8]) { unsafe { let _ = BCryptHashData(self.0, b, 0); } }
    /// Of what went in so far; more can follow.
    fn so_far(&self) -> String { let mut h = BCRYPT_HASH_HANDLE::default(); if unsafe { BCryptDuplicateHash(self.0, &mut h, None, 0) }.is_ok() { Sum(h).done() } else { String::new() } }
    fn done(self) -> String { let mut o = [0u8; 32]; unsafe { let _ = BCryptFinishHash(self.0, &mut o, 0); } o.iter().map(|b| format!("{b:02x}")).collect() }
}
impl Drop for Sum { fn drop(&mut self) { unsafe { let _ = BCryptDestroyHash(self.0); } } }

/// Of a whole file. Empty: it could not be read.
pub(crate) fn sum_of(p: &Path) -> String { use std::io::Read; let (Ok(mut f), Some(s)) = (std::fs::File::open(p), Sum::new()) else { return String::new() }; let mut b = vec![0u8; 1 << 16]; loop { match f.read(&mut b) { Ok(0) => return s.done(), Ok(n) => s.add(&b[..n]), Err(_) => return String::new() } } }
fn ms() -> i64 { (utc() * 1e3) as i64 }
fn beside(p: &Path, end: &str) -> PathBuf { let mut s = p.as_os_str().to_owned(); s.push(end); s.into() }
pub(crate) fn free(p: &Path) -> Option<u64> { let mut n = 0u64; unsafe { GetDiskFreeSpaceExW(&HSTRING::from(p), Some(&mut n), None, None) }.ok()?; Some(n) }
fn plain(p: &str) -> String { p.trim_start_matches(r"\\?\").replace('/', "\\").to_lowercase() }

pub struct Mover { dir: PathBuf, sh: &'static Shared, disk: HashMap<String, Kept>, misses: HashMap<String, Miss>, infos: HashMap<String, (i64, Result<Info, String>)>, rate: f64, wrote: String, /// What the copy under way has added so far.
    got: u64, told: HashSet<String>, /// Films that may not go after all, and when we found out: others go in their place.
    keepers: HashMap<String, i64> }
/// Everything read afresh for one decision.
struct Now { rules: Rules, media: HashMap<String, Media>, airs: Vec<(String, i64)>, until: i64, read_at: i64, asked: Vec<String>, here: HashSet<String>, on_air: HashSet<String>, sizes: HashMap<String, u64>, /// What still has to come of each.
    left: HashMap<String, u64>, used: u64, free: u64 }
enum End { Done, Stopped }

pub fn run(dir: &Path, sh: &'static Shared) {
    // One per channel, however it was started.
    let _one = unsafe { let m = CreateMutexW(None, true, &HSTRING::from(format!("Local\\PlajahPlayoutFiles-{:016x}", hash(&dir.to_string_lossy().to_lowercase())))); if windows::Win32::Foundation::GetLastError() == windows::Win32::Foundation::ERROR_ALREADY_EXISTS { return; } m };
    let mut m = Mover { dir: dir.into(), sh, disk: read(&dir.join("disk.json")).or_else(|_| read(&dir.join("disk.last-good.json"))).unwrap_or_default(), misses: HashMap::new(), infos: HashMap::new(), rate: 0.0, wrote: String::new(), got: 0, told: HashSet::new(), keepers: HashMap::new() };
    log(dir, "files", json!({"ev": "files"}));
    // Stopping must not wait for a slow read.
    std::thread::spawn(move || loop { if sh.get(STOP) == 1 { std::process::exit(0); } std::thread::sleep(Duration::from_millis(250)); });
    loop {
        sh.set(MOVER_BEAT, ticks());
        match m.look() {
            Ok(n) => {
                let d = m.decide(&n);
                if n.rules.clear { m.clear(&n, &d); }
                m.report(&n, &d, None);
                let t = ms(); let next = d.fetch.iter().find(|(id, _)| m.misses.get(id).is_none_or(|x| t >= x.again)).cloned();
                if let Some((id, at)) = next { m.bring(&n, &id, at); continue; }
            }
            Err(e) => m.tell(json!({"at": ms(), "broken": e})),
        }
        std::thread::sleep(Duration::from_secs(2));
    }
}

impl Mover {
    fn look(&mut self) -> Result<Now, String> {
        let t = ms(); let rules: Rules = read(&self.dir.join("storage.json")).map_err(|_| "The storage settings (storage.json) cannot be read.".to_string())?;
        let root = PathBuf::from(&rules.disk); if !root.is_absolute() || root.parent().is_none() { return Err("The storage settings (storage.json) have to name a folder of its own on the playout disk.".into()); }
        std::fs::create_dir_all(&root).map_err(|_| "the playout disk cannot be reached".to_string())?;
        let raw: HashMap<String, Value> = read(&self.dir.join("media.json"))?; let links: HashMap<String, String> = read(&self.dir.join("links.json")).unwrap_or_default(); let mut media: HashMap<String, Media> = raw.into_iter().filter_map(|(k, v)| serde_json::from_value(v).ok().map(|m| (k, m))).collect();
        // links.json: addresses that only work for some hours, made afresh by whoever writes the schedule.
        for (id, l) in links { if let Some(m) = media.get_mut(&id) { m.from = Some(l); } }
        let empty = || Rundown { rate: (60, 1), begins: 0, repeat: false, filler: None, items: vec![], breaks: vec![] };
        let rd = rundown(&self.dir.join("rundown.json")).or_else(|_| rundown(&self.dir.join("rundown.last-good.json"))).unwrap_or_else(|_| empty());
        let plan = plan(rd, &edits(&self.dir).unwrap_or_default()).0;
        let coming: Coming = read(&self.dir.join("coming.json")).unwrap_or_default(); let read_at = std::fs::metadata(self.dir.join("coming.json")).and_then(|m| m.modified()).ok().and_then(|m| m.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as i64);
        // What the rundown and the operator have, whatever the schedule says: that is what really airs.
        let mut airs: Vec<(String, i64)> = coming.items.into_iter().filter(|x| media.contains_key(&x.0)).collect(); let mut on_air = HashSet::new();
        let by: HashMap<String, &String> = media.iter().map(|(k, m)| (plain(&m.path), k)).collect(); let (mut f, end) = (plan.frame_at((t - 3 * HOUR) * 1000), plan.frame_at((t + 72 * HOUR) * 1000)); let near = (plan.frame_at((t - 60_000) * 1000), plan.frame_at((t + 60_000) * 1000));
        for _ in 0..5000 { if f >= end { break; } let s = plan.at(f); if let Some(id) = s.item.as_ref().and_then(|i| by.get(&plain(&i.path))) { let at = plan.time_of(s.since) / 1000; airs.push(((*id).clone(), at)); if s.since < near.1 && s.to > near.0 { on_air.insert((*id).clone()); } } if s.to <= f { break; } f = s.to; }
        for id in &on_air { if let Some(k) = self.disk.get_mut(id) { k.aired = t; } }
        // Shorter than we left it: damaged, bring it again. Longer: somebody put another one there, and it is no longer ours.
        let was = self.disk.len(); let size = |k: &Kept| std::fs::metadata(&k.path).map_or(0, |m| m.len()); let hurt: HashSet<String> = self.disk.iter().filter(|(_, k)| size(k) < k.size).map(|(i, _)| i.clone()).collect(); self.disk.retain(|_, k| size(k) == k.size); if self.disk.len() != was { self.save(); }
        let here: HashSet<String> = media.iter().filter(|(_, m)| Path::new(&m.path).is_file()).map(|(k, _)| k.clone()).filter(|i| !hurt.contains(i)).chain(self.disk.keys().cloned()).collect();
        let mut asks: HashMap<String, i64> = read(&self.dir.join("asked.json")).unwrap_or_default(); asks.retain(|_, at| *at > t - 24 * HOUR);
        let asked: Vec<String> = asks.into_keys().filter(|i| media.contains_key(i)).collect();
        // Sizes, only of what may have to come. Storage is asked again every ten minutes, or sooner after a failure.
        let soon = t + (rules.ahead_hours * HOUR as f64) as i64; let need: HashSet<String> = airs.iter().filter(|x| x.1 < soon && x.1 > t - 12 * HOUR).map(|x| x.0.clone()).chain(asked.clone()).chain(rules.always.clone()).filter(|i| !here.contains(i)).collect();
        let (mut sizes, mut left) = (HashMap::new(), HashMap::new()); let began = Instant::now();
        for id in need { let Some(from) = media.get(&id).and_then(|m| m.from.clone()) else { continue }; self.sh.set(MOVER_BEAT, ticks());
            let old = self.infos.get(&id).is_none_or(|x| t - x.0 > if x.1.is_ok() { 600_000 } else { 30_000 }); if old && began.elapsed() < Duration::from_secs(2) /* the rest next time: a slow storage must not hold up a copy */ { let i = storage::look(&from); self.infos.insert(id.clone(), (t, i)); }
            if let Some((_, Ok(i))) = self.infos.get(&id) { let got = std::fs::metadata(beside(Path::new(&media[&id].path), ".part")).map_or(0, |m| m.len()); left.insert(id.clone(), i.size.saturating_sub(got)); sizes.insert(id, i.size); } }
        let parts: u64 = std::fs::read_dir(&root).map(|d| d.flatten().filter(|f| f.path().extension().is_some_and(|x| x == "part")).filter_map(|f| f.metadata().ok()).map(|m| m.len()).sum()).unwrap_or(0);
        let used = self.disk.values().map(|k| k.size).sum::<u64>() + parts; let free = free(&root).ok_or("the playout disk cannot be reached")?;
        Ok(Now { rules, media, airs, until: coming.until, read_at, asked, here, on_air, sizes, left, used, free })
    }
    fn decide(&self, n: &Now) -> Decision {
        let ours: HashMap<String, Kept> = self.disk.iter().filter(|(i, _)| self.keepers.get(*i).is_none_or(|t| ms() - t > HOUR)).map(|(i, k)| (i.clone(), k.clone())).collect();
        let mut d = decide(&n.rules, &Facts { now: ms(), airs: &n.airs, known_until: n.until, read_at: n.read_at, asked: &n.asked, ours: &ours, here: &n.here, sizes: &n.left, on_air: &n.on_air, used: n.used, free: n.free });
        // Something with no place in storage, or meant for a place outside our folder, is not ours to bring.
        d.fetch.retain(|(id, _)| n.media.get(id).is_some_and(|m| m.from.is_some() && inside(&n.rules, &m.path))); d
    }

    fn bring(&mut self, n: &Now, id: &str, at: i64) {
        let (m, t) = (n.media[id].clone(), Instant::now()); let from = m.from.clone().unwrap_or_default(); self.got = 0;
        match self.copy(n, id, at, &m, &from) {
            Ok(End::Stopped) => {}
            Ok(End::Done) => { self.misses.remove(id); self.told.remove(id); log(&self.dir, "files", json!({"ev": "stocked", "id": id, "title": m.title, "size": self.disk.get(id).map(|k| k.size), "took_s": t.elapsed().as_secs()})); }
            Err(why) => {
                // A line that keeps dropping but gets further each time is worth trying again at once.
                let x = self.misses.entry(id.into()).or_default(); x.times = if self.got > 0 { 1 } else { x.times + 1 }; x.again = ms() + [5_000, 15_000, 60_000, 180_000, 300_000][(x.times as usize - 1).min(4)]; self.infos.remove(id);
                // Said once per reason, not every time it tries.
                if x.why != why { x.why = why.clone(); log(&self.dir, "files", json!({"ev": "fault", "id": id, "title": m.title, "from": storage::shown(&from), "why": format!("{} could not be brought in: {why}", m.title.as_deref().unwrap_or(id))})); }
            }
        }
    }
    fn copy(&mut self, n: &Now, id: &str, at: i64, m: &Media, from: &str) -> Result<End, String> {
        let to = PathBuf::from(&m.path); let (part, notes) = (beside(&to, ".part"), beside(&to, ".part.json")); if let Some(p) = to.parent() { std::fs::create_dir_all(p).map_err(|e| storage::said(&e))?; }
        let info = storage::look(from)?; if info.size == 0 { return Err("the file in storage is empty".into()); }
        // Carry on with what is there, if it is a piece of the very same file.
        let whose = storage::shown(from); let mut p: Part = read(&notes).unwrap_or_default(); let have = std::fs::metadata(&part).map_or(0, |m| m.len());
        if p.from != whose || p.size != info.size || p.tag != info.tag || p.safe > have { p = Part { from: whose, size: info.size, tag: info.tag.clone(), safe: 0, sum: String::new() }; }
        let mut out = std::fs::OpenOptions::new().create(true).read(true).write(true).truncate(false).open(&part).map_err(|e| storage::said(&e))?; out.set_len(p.safe).map_err(|e| storage::said(&e))?;
        let sum = Sum::new().ok_or("Windows cannot make fingerprints")?; let mut buf = vec![0u8; CHUNK]; let mut done = 0u64;
        out.seek(SeekFrom::Start(0)).map_err(|e| storage::said(&e))?; while done < p.safe { let k = out.read(&mut buf).map_err(|e| storage::said(&e))?; if k == 0 { break; } sum.add(&buf[..k]); done += k as u64; self.sh.set(MOVER_BEAT, ticks()); }
        if done != p.safe || done > 0 && sum.so_far() != p.sum { let _ = std::fs::remove_file(&notes); return Err("the unfinished copy was damaged, starting it again".into()); }
        let (mut src, now_info) = storage::open(from, done)?; if now_info != info { return Err("the file in storage changed while it was being copied".into()); }
        let _ = put(&notes, &serde_json::to_vec(&p).unwrap_or_default());
        let (start, first, mut turn, mut safe) = (Instant::now(), done, Instant::now(), done);
        // Out of the way of everything else on this PC, until it is urgent.
        let urgent = |at: i64, left: u64, rate: f64| at < i64::MAX && at - ms() < HOUR.max((left as f64 / rate.max(5e6) * 2000.0) as i64); let mut hurry = urgent(at, info.size - done, self.rate); let quiet = Quiet::new(!hurry);
        loop {
            let k = match src.read(&mut buf) { Ok(k) => k, Err(e) => { let _ = out.sync_data(); p.safe = done; p.sum = sum.so_far(); let _ = put(&notes, &serde_json::to_vec(&p).unwrap_or_default()); return Err(e); } }; if k == 0 { break; } sum.add(&buf[..k]); out.write_all(&buf[..k]).map_err(|e| storage::said(&e))?; done += k as u64; self.got += k as u64; self.sh.set(MOVER_BEAT, ticks());
            if done - safe >= SAFE { out.sync_data().map_err(|e| storage::said(&e))?; safe = done; p.safe = done; p.sum = sum.so_far(); let _ = put(&notes, &serde_json::to_vec(&p).unwrap_or_default()); }
            if n.rules.speed_mb > 0.0 && !hurry { let ahead = (done - first) as f64 / (n.rules.speed_mb * 1e6) - start.elapsed().as_secs_f64(); if ahead > 0.0 { std::thread::sleep(Duration::from_secs_f64(ahead.min(1.0))); } }
            if turn.elapsed() > Duration::from_secs(1) {
                turn = Instant::now(); self.rate = (done - first) as f64 / start.elapsed().as_secs_f64().max(0.1); let was = hurry; hurry = urgent(at, info.size - done, self.rate); if hurry != was { quiet.set(!hurry); }
                // Is this still the one that matters most?
                let Ok(x) = self.look() else { continue }; let d = self.decide(&x); self.report(&x, &d, Some((id, m, done, info.size, at)));
                let t = ms(); let first = d.fetch.iter().chain(&d.no_room).find(|(i, _)| self.misses.get(i).is_none_or(|x| t >= x.again)); // ourselves may count as "no room": our own piece fills it
                let keep = first.is_some_and(|f| f.0 == id) || d.fetch.iter().chain(&d.no_room).any(|f| f.0 == id) && (info.size - done) < 200_000_000;
                if !keep { let _ = out.sync_data(); p.safe = done; p.sum = sum.so_far(); let _ = put(&notes, &serde_json::to_vec(&p).unwrap_or_default()); return Ok(End::Stopped); }
            }
        }
        if done > info.size { let _ = std::fs::remove_file(&notes); return Err("the file in storage changed while it was being copied".into()); }
        if done < info.size { let _ = out.sync_data(); p.safe = done; p.sum = sum.so_far(); let _ = put(&notes, &serde_json::to_vec(&p).unwrap_or_default()); return Err("the connection to storage was lost".into()); }
        out.sync_all().map_err(|e| storage::said(&e))?; drop(out); let sha = sum.done();
        // Somebody saved over the original meanwhile: what we have is half of each.
        if storage::look(from).is_ok_and(|i| i != info) { let _ = std::fs::remove_file(&notes); return Err("the file in storage changed while it was being copied".into()); }
        if let Ok(x) = self.look() { let d = self.decide(&x); self.report(&x, &d, Some((id, m, done, info.size, at))); }
        // Read it back from the disk itself, not from Windows' memory of what we just wrote.
        let bad = |why: &str| { let _ = std::fs::remove_file(&part); let _ = std::fs::remove_file(&notes); Err(why.to_string()) };
        if m.sha256.as_ref().is_some_and(|s| !s.eq_ignore_ascii_case(&sha)) { return bad("the file in storage is not the one that was approved"); }
        if self.fingerprint(&part)? != sha { return bad("the copy on the playout disk is not the same as the original"); }
        std::fs::rename(&part, &to).map_err(|e| storage::said(&e))?; let _ = std::fs::remove_file(&notes);
        self.disk.insert(id.into(), Kept { path: m.path.clone(), size: info.size, sha256: sha, tag: info.tag, came: ms(), aired: 0 }); self.save(); Ok(End::Done)
    }
    fn fingerprint(&mut self, p: &Path) -> Result<String, String> {
        const NO_BUFFERING: u32 = 0x2000_0000; let mut f = std::fs::OpenOptions::new().read(true).custom_flags(NO_BUFFERING).open(p).map_err(|e| storage::said(&e))?;
        let mut b = vec![0u8; CHUNK + 4096]; let o = b.as_ptr().align_offset(4096); let b = &mut b[o..o + CHUNK]; let s = Sum::new().ok_or("Windows cannot make fingerprints")?; let mut turn = Instant::now();
        loop { let k = f.read(b).map_err(|e| storage::said(&e))?; if k == 0 { break; } s.add(&b[..k]); self.sh.set(MOVER_BEAT, ticks()); if turn.elapsed() > Duration::from_secs(5) { turn = Instant::now(); if let Ok(mut v) = serde_json::from_str::<Value>(&self.wrote) { v["at"] = json!(ms()); self.tell(v); } } } Ok(s.done())
    }
    fn save(&self) { if let Ok(b) = serde_json::to_vec_pretty(&self.disk) { if put(&self.dir.join("disk.json"), &b).is_ok() { let _ = put(&self.dir.join("disk.last-good.json"), &b); } } }

    fn clear(&mut self, n: &Now, d: &Decision) {
        for (id, why) in d.clear.iter().take(d.due) {
            let Some(k) = self.disk.get(id).cloned() else { continue }; let title = n.media.get(id).and_then(|m| m.title.clone()).unwrap_or_else(|| id.clone()); let p = Path::new(&k.path);
            // One last look, at the file itself and at the copy that has to replace it one day.
            let same = |p: &str| plain(p) == plain(&k.path); let (now, keep) = (ms(), (n.rules.keep_hours.max(1.0) * HOUR as f64) as i64);
            let needed = n.media.get("filler").is_some_and(|m| same(&m.path)) || n.airs.iter().any(|(i, at)| *at > now - 3 * HOUR && *at < now + keep && n.media.get(i).is_some_and(|m| same(&m.path)));
            let no = if needed { Some("it is still needed under another name".to_string()) } else if !inside(&n.rules, &k.path) || std::fs::symlink_metadata(p).map_or(true, |m| !m.is_file() || m.len() != k.size) { Some("it is not the file we put there".to_string()) }
                else { match n.media.get(id).and_then(|m| m.from.as_ref()) { None => Some("it has no place in storage".into()), Some(f) => match storage::look(f) { Ok(i) if i.size == k.size => None, Ok(_) => Some("the one in storage is different".into()), Err(e) => Some(e) } } };
            if let Some(no) = no { self.keepers.insert(id.clone(), ms()); if self.told.insert(format!("keep {id}")) { log(&self.dir, "files", json!({"ev": "kept", "id": id, "title": title, "why": no})); } continue; }
            if std::fs::remove_file(p).is_ok() { log(&self.dir, "files", json!({"ev": "cleared", "id": id, "title": title, "size": k.size, "why": why})); self.disk.remove(id); self.save(); }
        }
    }

    fn report(&mut self, n: &Now, d: &Decision, moving: Option<(&str, &Media, u64, u64, i64)>) {
        let t = ms(); let due = |at: i64| if at == i64::MAX { Value::Null } else { json!(at) }; let title = |id: &str| n.media.get(id).and_then(|m| m.title.clone()); let rate = if self.rate > 1e5 { self.rate } else { 50e6 };
        let mut wait = moving.as_ref().map_or(0.0, |m| (m.3 - m.2) as f64 / rate); let now = moving.as_ref().map(|m| json!({"id": m.0, "title": m.1.title, "done": m.2, "size": m.3, "airs": due(m.4), "ready": t + (wait * 1e3) as i64}));
        let queue: Vec<Value> = d.fetch.iter().filter(|q| moving.as_ref().is_none_or(|m| m.0 != q.0)).map(|(id, at)| { let s = n.sizes.get(id).copied(); let miss = self.misses.get(id); wait += n.left.get(id).copied().unwrap_or(0) as f64 / rate;
            json!({"id": id, "title": title(id), "airs": due(*at), "size": s, "ready": t + (wait * 1e3) as i64, "why": miss.map(|m| m.why.clone()).or_else(|| match self.infos.get(id) { Some((_, Err(e))) => Some(e.clone()), _ => None })}) }).collect();
        let moving_id = moving.as_ref().map(|m| m.0); let no_room: Vec<Value> = d.no_room.iter().filter(|x| Some(x.0.as_str()) != moving_id).map(|(id, at)| json!({"id": id, "title": title(id), "airs": due(*at), "size": n.sizes.get(id)})).collect();
        let clear: Vec<Value> = d.clear.iter().enumerate().map(|(i, (id, why))| json!({"id": id, "title": title(id), "size": self.disk.get(id).map(|k| k.size), "why": why, "now": i < d.due})).collect();
        let lim = if n.rules.limit_gb > 0.0 { n.rules.limit_gb * 1e9 } else { n.used as f64 + n.free as f64 - n.rules.leave_gb * 1e9 };
        self.tell(json!({"at": t, "disk": {"used": n.used, "limit": lim.max(0.0) as u64, "free": n.free, "files": self.disk.len()}, "rate": self.rate as u64, "moving": now, "queue": queue, "no_room": no_room, "clear": clear, "clearing": n.rules.clear, "hold": d.hold, "ahead_hours": n.rules.ahead_hours, "keep_hours": n.rules.keep_hours}));
    }
    fn tell(&mut self, v: Value) { let s = v.to_string(); if s != self.wrote { let _ = put(&self.dir.join("files.json"), s.as_bytes()); self.wrote = s; } }
}
/// Really in our folder: no "..", and not the folder itself.
fn inside(r: &Rules, p: &str) -> bool { let (a, b) = (plain(&r.disk), plain(p)); let a = a.trim_end_matches('\\').to_string() + "\\"; b.len() > a.len() && b.starts_with(&a) && !b.split('\\').any(|x| x == "..") }

/// This thread's reading and writing goes last on the whole PC, for as long as this lives.
struct Quiet(std::cell::Cell<bool>);
impl Quiet { fn new(on: bool) -> Quiet { let q = Quiet(false.into()); q.set(on); q } fn set(&self, on: bool) { if on != self.0.get() { unsafe { let _ = SetThreadPriority(GetCurrentThread(), if on { THREAD_MODE_BACKGROUND_BEGIN } else { THREAD_MODE_BACKGROUND_END }); } self.0.set(on); } } }
impl Drop for Quiet { fn drop(&mut self) { self.set(false); } }

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn only_our_own_folder() {
        let r: Rules = serde_json::from_str(r#"{"disk":"D:/air"}"#).unwrap();
        assert!(inside(&r, "D:\\air\\x.mp4") && inside(&r, "d:/AIR/sub/x.mp4"));
        for p in ["D:/air", "D:/air/", "D:/airs/x.mp4", "D:/air/../x.mp4", "C:/air/x.mp4", "x.mp4"] { assert!(!inside(&r, p), "{p}"); }
    }
    #[test] fn a_link_is_never_written_down() { assert_eq!(storage::shown("https://me:pw@s3.example.com/a/b.mp4?X-Amz-Signature=abc"), "https://s3.example.com/a/b.mp4"); assert_eq!(storage::shown("//nas/films/x.mp4"), "//nas/films/x.mp4"); }
    #[test] fn fingerprints_are_the_usual_ones() { let s = Sum::new().unwrap(); s.add(b"ab"); s.add(b"c"); assert_eq!(s.done(), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"); }
}
