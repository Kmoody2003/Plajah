//! Listens to every film before it airs, once, and writes down how loud it is. So a quiet film and a loud advert can be
//! played equally loud, without changing anything inside either of them. At the lowest priority there is.
use crate::{folder::*, loud::Meter, rundown::Rundown, shared::*};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::BTreeMap, path::Path, time::Duration};
use windows::{core::HSTRING, Win32::{Foundation::BOOL, Media::MediaFoundation::*, System::{Com::*, Threading::*}}};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)] struct Heard { len: u64, ns: u64, /// None: there is no sound in it, or none that can be read.
    lufs: Option<f64>, #[serde(default)] peak: f32 }
type Book = BTreeMap<String, Heard>;
fn stamp(p: &str) -> Option<(u64, u64)> { let m = std::fs::metadata(p).ok().filter(|m| m.is_file())?; Some((m.len(), m.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_nanos() as u64)) }
/// How loud each film is, by its path.
pub fn levels(f: &Path) -> Vec<(String, f64)> { read::<Book>(f).unwrap_or_default().into_iter().filter_map(|(p, h)| Some((p, h.lufs?))).collect() }

/// The whole of a file's sound, as loud as it is to a person. `go`: called now and then, false stops it.
pub fn listen(path: &str, mut go: impl FnMut() -> bool) -> windows::core::Result<Option<(Option<f64>, f32)>> { let mut m = Meter::default(); let mut n = 0u32; Ok(decode(path, |b| { m.put(b); n += 1; n % 64 != 0 || go() })?.then(|| (m.whole(), m.peak))) }
/// All of a file's sound, stretch by stretch. False: it was told to stop. A file without sound gives nothing.
pub fn decode(path: &str, mut each: impl FnMut(&[[f32; 2]]) -> bool) -> windows::core::Result<bool> { unsafe {
    let _ = CoInitializeEx(None, COINIT_MULTITHREADED); MFStartup(MF_VERSION, MFSTARTUP_LITE)?; let rd = MFCreateSourceReaderFromURL(&HSTRING::from(path), None)?; let a = MF_SOURCE_READER_FIRST_AUDIO_STREAM.0 as u32; rd.SetStreamSelection(MF_SOURCE_READER_ALL_STREAMS.0 as u32, BOOL(0))?; if rd.SetStreamSelection(a, BOOL(1)).is_err() { return Ok(true); }
    let t = MFCreateMediaType()?; t.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio)?; t.SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_Float)?; for (k, v) in [(&MF_MT_AUDIO_SAMPLES_PER_SECOND, 48000), (&MF_MT_AUDIO_NUM_CHANNELS, 2), (&MF_MT_AUDIO_BITS_PER_SAMPLE, 32), (&MF_MT_AUDIO_BLOCK_ALIGNMENT, 8), (&MF_MT_AUDIO_AVG_BYTES_PER_SECOND, 384_000)] { t.SetUINT32(k, v)?; } rd.SetCurrentMediaType(a, None, &t)?;
    loop {
        let (mut fl, mut s) = (0u32, None); rd.ReadSample(a, 0, None, Some(&mut fl), None, Some(&mut s))?;
        if let Some(s) = s { let b = s.ConvertToContiguousBuffer()?; let (mut p, mut k) = (std::ptr::null_mut(), 0u32); b.Lock(&mut p, None, Some(&mut k))?; let on = each(std::slice::from_raw_parts(p as *const [f32; 2], k as usize / 8)); b.Unlock()?; if !on { return Ok(false); } }
        if fl & (MF_SOURCE_READERF_ENDOFSTREAM.0 | MF_SOURCE_READERF_ERROR.0) as u32 != 0 { return Ok(true); }
    }
} }
pub fn run(dir: &Path, sh: &'static Shared) -> ! {
    unsafe { let _ = SetPriorityClass(GetCurrentProcess(), IDLE_PRIORITY_CLASS); } let f = dir.join("loudness.json"); let note = dir.join("listen.now"); let mut book: Book = read(&f).unwrap_or_default(); sh.set(EAR_BEAT, ticks());
    // The file being listened to when the last one of us died is most likely why: leave it as it is.
    if let Ok(p) = std::fs::read_to_string(&note) { if let Some((len, ns)) = stamp(&p) { book.insert(p, Heard { len, ns, lufs: None, peak: 0.0 }); let _ = put(&f, json!(book).to_string().as_bytes()); } let _ = std::fs::remove_file(&note); }
    loop {
        let go = || { sh.set(EAR_BEAT, ticks()); if sh.get(STOP) == 1 { let _ = std::fs::remove_file(dir.join("listen.now")); std::process::exit(0); } true }; go();
        // Soonest first, then the filler and the rest of the library.
        let rd: Option<Rundown> = rundown(&dir.join("rundown.json")).ok(); let now = (utc() * 1e3) as i64; let lib: BTreeMap<String, Value> = read(&dir.join("media.json")).unwrap_or_default(); let mut want: Vec<String> = vec![];
        if let Some(r) = &rd { let mut c: Vec<_> = r.items.iter().filter(|i| i.at.is_none_or(|a| a + (r.secs(i.frames) * 1e3) as i64 > now)).collect(); c.sort_by_key(|i| i.at.unwrap_or(0)); want.extend(c.into_iter().map(|i| i.path.clone())); want.extend(r.filler.clone()); } want.extend(lib.values().filter_map(|m| m["path"].as_str().map(Into::into)));
        let next = want.iter().find_map(|p| { let s = stamp(p)?; book.get(p).is_none_or(|h| (h.len, h.ns) != s).then(|| (p.clone(), s)) });
        let Some((p, (len, ns))) = next else { for _ in 0..20 { go(); std::thread::sleep(Duration::from_millis(500)); } continue };
        let _ = std::fs::write(&note, &p); let r = listen(&p, go); let _ = std::fs::remove_file(&note); let (lufs, peak) = match r { Ok(Some(x)) => x, _ => (None, 0.0) };
        book.retain(|k, _| want.contains(k)); book.insert(p, Heard { len, ns, lufs, peak }); let _ = put(&f, json!(book).to_string().as_bytes()); std::thread::sleep(Duration::from_millis(200));
    }
}
