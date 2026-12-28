//! The channel's folder: reading what is in it, writing without ever leaving half a file, and the log.
use crate::{plan::{Edits, Plan}, rundown::Rundown};
use serde::Deserialize;
use serde_json::json;
use std::{io::Write, path::Path, time::{SystemTime, UNIX_EPOCH}};

pub fn utc() -> f64 { SystemTime::now().duration_since(UNIX_EPOCH).map_or(0.0, |d| d.as_secs_f64()) }
pub fn read<T: for<'a> Deserialize<'a>>(p: &Path) -> Result<T, String> { serde_json::from_slice(&std::fs::read(p).map_err(|e| e.to_string())?).map_err(|e| e.to_string()) }
/// Written beside and moved over, so nobody ever reads half of it.
pub fn put(p: &Path, b: &[u8]) -> std::io::Result<()> {
    let n = p.with_extension("json.new"); { let mut f = std::fs::File::create(&n)?; f.write_all(b)?; f.sync_all()?; }
    let mut r = std::fs::rename(&n, p); for _ in 0..20 { if r.is_ok() { break; } std::thread::sleep(std::time::Duration::from_millis(10)); r = std::fs::rename(&n, p); } r
}
/// One line per event, one file per day. A full or missing disk must not touch what is on air.
pub fn log(dir: &Path, who: &str, mut v: serde_json::Value) {
    let t = utc(); v["utc_ms"] = json!((t * 1e3) as i64); v["by"] = json!(who);
    let d = dir.join("asrun"); let _ = std::fs::create_dir_all(&d);
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(d.join(format!("{}.jsonl", day(t as i64)))) { let _ = f.write_all(format!("{v}\n").as_bytes()); }
}
pub fn day(s: i64) -> String { let z = s.div_euclid(86400) + 719468; let e = z.div_euclid(146097); let d = z - e * 146097; let y = (d - d / 1460 + d / 36524 - d / 146096) / 365; let n = d - (365 * y + y / 4 - y / 100); let m = (5 * n + 2) / 153; let mm = if m < 10 { m + 3 } else { m - 9 }; format!("{:04}-{:02}-{:02}", y + e * 400 + (mm <= 2) as i64, mm, n - (153 * m + 2) / 5 + 1) }

pub fn rundown(p: &Path) -> Result<Rundown, String> { read::<Rundown>(p).and_then(|r| r.check().map(|_| r)) }
/// The operator's changes. No file: there are none. A damaged one: the copy kept beside it.
pub fn edits(dir: &Path) -> Result<Edits, String> {
    let p = dir.join("edits.json"); if !p.exists() { return Ok(Edits::default()); }
    read(&p).or_else(|e| read(&dir.join("edits.last-good.json")).map_err(|_| e))
}
/// A fault in working out the edits must not take the channel with it: then the rundown runs as planned.
pub fn plan(rd: Rundown, ed: &Edits) -> (Plan, bool) {
    match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| Plan::new(rd.clone(), ed))) { Ok(p) => (p, true), Err(_) => (Plan::new(rd, &Edits::default()), false) }
}
