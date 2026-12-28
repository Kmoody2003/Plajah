//! Takes in one place: keeps a small recording, and writes down what it sounds and looks like. When the stream breaks
//! off it starts again, and says so.
use super::{print::*, *};
use crate::{shared::*, Lk};
use serde_json::json;
use std::{collections::VecDeque, fs::{File, OpenOptions}, io::{BufRead, BufReader, Read, Write}, net::TcpListener, os::windows::process::CommandExt, process::{Child, Command, Stdio}, sync::{atomic::{AtomicI64, AtomicU64, Ordering::SeqCst}, Arc, Mutex}, time::Duration};

/// How far the arrival of the stream may move against its own clock before it counts as a new stretch.
const SLIP: i64 = 3000; pub const PIECE: i64 = 60_000;
/// The first encoder that works here. What Windows brings along comes first.
pub fn coder(dir: &Path, ffmpeg: &str) -> String {
    if let Ok(c) = read::<String>(&dir.join("coder.json")) { return c; } for c in ["h264_mf", "libopenh264", "h264_nvenc", "h264_qsv", "h264_amf", "libx264"] { let ok = Command::new(ffmpeg).args(["-hide_banner", "-loglevel", "error", "-nostdin", "-f", "lavfi", "-i", "color=s=480x270:r=15:d=1", "-pix_fmt", "yuv420p", "-c:v", c, "-f", "null", "-"]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).creation_flags(0x0800_0000).status().is_ok_and(|s| s.success()); if ok { let _ = put(&dir.join("coder.json"), json!(c).to_string().as_bytes()); return c.into(); } } "mpeg4".into()
}
/// Raw pictures and sound out of anything ffmpeg opens: pictures on its output, sound on a local connection.
pub fn chain(sound: bool, rec: bool) -> String {
    let a = "[0:a:0]aresample=async=1:first_pts=0"; let s = "aresample=8000,aformat=sample_fmts=s16:channel_layouts=mono[hear]";
    let v = "fps=5,scale=64:36:flags=area,format=gray[see]"; match (sound, rec) {
        (true, false) => format!("{a},{s}"), (true, true) => format!("{a},asplit[k][l];[k]{s};[l]aresample=48000,aformat=channel_layouts=stereo[ar]"),
        (false, false) => format!("{a},{s};[0:v:0]{v}"), (false, true) => format!("{a},asplit[k][l];[k]{s};[l]aresample=48000,aformat=channel_layouts=stereo[ar];[0:v:0]split=3[x][y][z];[x]fps=15,scale=480:270:force_original_aspect_ratio=decrease,pad=480:270:-1:-1,setsar=1,format=yuv420p[rv];[y]{v};[z]fps=1,showinfo=checksum=0,scale=480:270:force_original_aspect_ratio=decrease[still]") }
}
struct Taken { hops: AtomicI64, pics: AtomicI64, off: AtomicI64, last: AtomicU64, caps: AtomicU64, why: Mutex<String> }
fn status(dir: &Path, p: &Place, ok: bool, why: &str, run: i64, t: Option<&Taken>) { let _ = put(&dir.join("live").join(format!("{}.json", p.id)), json!({"ok": ok, "why": why, "run": run, "at": now_ms(), "hops": t.map(|t| t.hops.load(SeqCst)), "caps": t.map(|t| t.caps.load(SeqCst)).filter(|x| *x > 0).map(|x| now_ms() - (ticks() - x) as i64)}).to_string().as_bytes()); }

pub fn run(dir: &Path, sh: &'static Shared, id: &str, slot: usize) -> ! {
    let beat = TAKERS + slot * 3 + 2; let mut wait = 1u64;
    loop {
        let sk = Skim::load(dir); let Some(p) = sk.places.iter().find(|p| p.id == id && p.on).cloned() else { std::process::exit(0) }; let _ = std::fs::create_dir_all(dir.join("live")); let _ = std::fs::create_dir_all(dir.join("rec").join(id)); let _ = std::fs::create_dir_all(dir.join("runs").join(id)); let t = ticks();
        let why = match one(dir, sh, &sk, &p, beat) { Ok(w) => w, Err(e) => e }; if sh.get(STOP) == 1 { std::process::exit(0); } wait = if ticks() - t > 60_000 { 1 } else { (wait * 2).min(20) }; log(dir, "skim", json!({"ev": "broke", "place": id, "why": why})); status(dir, &p, false, &why, 0, None);
        for _ in 0..wait * 10 { sh.set(beat, ticks()); if sh.get(STOP) == 1 { std::process::exit(0); } std::thread::sleep(Duration::from_millis(100)); }
    }
}
struct Kill(Child); impl Drop for Kill { fn drop(&mut self) { let _ = self.0.kill(); let _ = self.0.wait(); } }
fn one(dir: &Path, sh: &'static Shared, sk: &Skim, p: &Place, beat: usize) -> Result<String, String> {
    let url = secret(p); if !allowed(&url, sk.lab) { return Err("the address is not one that can be recorded".into()); } let ff = sk.ffmpeg(); sh.set(beat, ticks()); let code = if p.sound { String::new() } else { coder(dir, &ff) }; sh.set(beat, ticks());
    let l = TcpListener::bind(("127.0.0.1", 0)).map_err(|e| e.to_string())?; let port = l.local_addr().map_err(|e| e.to_string())?.port(); let run = now_ms(); let low = url.to_ascii_lowercase(); let path = |x: std::path::PathBuf| x.to_string_lossy().into_owned();
    let mut a: Vec<String> = ["-hide_banner", "-loglevel", "info", "-nostats", "-nostdin", "-y"].map(String::from).into(); let mut add = |v: &[&str]| a.extend(v.iter().map(|x| x.to_string()));
    if low.starts_with("http") { add(&["-protocol_whitelist", "http,https,tcp,tls,crypto"]); } let lab = sk.lab && Path::new(&url).is_file(); if lab { add(&["-re"]); } if low.starts_with("dshow:") { add(&["-f", "dshow", "-i", &url[6..]]); } else { add(&["-i", &url]); }
    add(&["-filter_complex", &chain(p.sound, true)]); add(&["-map", "[hear]", "-c:a", "pcm_s16le", "-f", "s16le", &format!("tcp://127.0.0.1:{port}")]);
    if !p.sound { add(&["-map", "[rv]"]); } add(&["-map", "[ar]"]); if !p.sound { add(&["-c:v", &code, "-b:v", "350k", "-g", "30", "-bf", "0", "-force_key_frames", "expr:gte(t,n_forced*2)"]); if code == "libx264" { add(&["-preset", "veryfast", "-threads", "2"]); } }
    add(&["-c:a", "aac", "-b:a", "64k", "-max_muxing_queue_size", "4096", "-f", "segment", "-segment_time", "60", "-segment_format", "mp4", "-segment_format_options", "movflags=frag_keyframe+empty_moov+default_base_moof", "-reset_timestamps", "1", &path(dir.join("rec").join(&p.id).join(format!("{run}-%05d.mp4")))]);
    if !p.sound { add(&["-map", "[see]", "-c:v", "rawvideo", "-f", "rawvideo", "pipe:1"]); add(&["-map", "[still]", "-c:v", "mjpeg", "-q:v", "6", "-f", "image2", "-update", "1", "-atomic_writing", "1", &path(dir.join("live").join(format!("{}.jpg", p.id)))]); }
    let mut c = Kill(Command::new(&ff).args(&a).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).creation_flags(0x0800_4000).spawn().map_err(|_| "the recorder (ffmpeg) is missing".to_string())?);
    let t = Arc::new(Taken { hops: AtomicI64::new(0), pics: AtomicI64::new(0), off: AtomicI64::new(i64::MAX), last: AtomicU64::new(ticks()), caps: AtomicU64::new(0), why: Mutex::default() });
    // What it says: the last complaint, and whether there are captions in the picture.
    { let (e, t) = (c.0.stderr.take().unwrap(), t.clone()); std::thread::spawn(move || for l in BufReader::new(e).split(b'\n').map_while(|x| x.ok()) { let l = String::from_utf8_lossy(&l); if l.contains("Closed Captions") { t.caps.store(ticks(), SeqCst); } else if ["rror", "not found", "refused", "matches no streams", "Invalid", "timed out", "403", "404", "401"].iter().any(|x| l.contains(x)) && !l.contains("showinfo") { *t.why.lk() = l.trim().chars().take(300).collect(); } }); }
    if !p.sound { let (mut o, t, f) = (c.0.stdout.take().unwrap(), t.clone(), OpenOptions::new().create(true).append(true).open(file(dir, &p.id, run, "pic")).map_err(|_| "the disk cannot be written to".to_string())?); std::thread::spawn(move || { let mut f = f; let mut b = vec![0u8; W * H]; let mut old: Option<Vec<u8>> = None; while o.read_exact(&mut b).is_ok() { let r = look(&b, old.as_deref()); old = Some(b.clone()); if f.write_all(&r).is_err() { break; } t.pics.fetch_add(1, SeqCst); } }); }
    l.set_nonblocking(true).ok(); let born = ticks(); let mut s = loop { if let Ok((s, _)) = l.accept() { break s; } sh.set(beat, ticks()); if sh.get(STOP) == 1 { return Ok("stopped".into()); } if let Ok(Some(_)) = c.0.try_wait() { std::thread::sleep(Duration::from_millis(50)); return Err(plain(&t.why.lk())); } if ticks() - born > 30_000 { return Err("it does not answer".into()); } std::thread::sleep(Duration::from_millis(20)); };
    s.set_nonblocking(false).ok(); s.set_read_timeout(Some(Duration::from_millis(500))).ok(); let mut f = OpenOptions::new().create(true).append(true).open(file(dir, &p.id, run, "snd")).map_err(|_| "the disk cannot be written to".to_string())?; let mut ear = Ear::default(); let mut got = 0i64; let mut b = [0u8; 8192]; let mut odd: Vec<u8> = vec![];
    // The stream's own clock against ours: the earliest any of it has come, lately. A stream begins with a burst.
    let mut mins: VecDeque<(u64, i64)> = VecDeque::new(); let mut told = 0u64; let mut start = i64::MAX;
    loop {
        sh.set(beat, ticks()); if sh.get(STOP) == 1 { return Ok("stopped".into()); }
        match s.read(&mut b) { Ok(0) => { std::thread::sleep(Duration::from_millis(60)); let w = plain(&t.why.lk()); return Err(if lab { "the file has ended".into() } else if w == "it does not answer" { "the stream ended".into() } else { w }); }
            Ok(n) => { t.last.store(ticks(), SeqCst); odd.extend(&b[..n]); let k = odd.len() / 2 * 2; let v: Vec<i16> = odd[..k].chunks_exact(2).map(|x| i16::from_le_bytes([x[0], x[1]])).collect(); odd.drain(..k); got += v.len() as i64; let mut o = vec![]; ear.put(&v, &mut o); if !o.is_empty() { let mut w = Vec::with_capacity(o.len() * SND); for (p, l) in &o { w.extend(p.to_le_bytes()); w.push(*l); } f.write_all(&w).map_err(|_| "the disk is full or cannot be written to".to_string())?; t.hops.fetch_add(o.len() as i64, SeqCst); }
                let m = now_ms() - got / 8; let sec = ticks() / 1000; match mins.back_mut() { Some(x) if x.0 == sec => x.1 = x.1.min(m), _ => mins.push_back((sec, m)) } while mins.len() > 90 { mins.pop_front(); } }
            Err(e) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => if ticks() - t.last.load(SeqCst) > 15_000 { return Err("nothing comes any more".into()); }, Err(_) => return Err("the recorder stopped".into()) }
        let m = mins.iter().map(|x| x.1).min().unwrap_or(i64::MAX); if start == i64::MAX { if ticks() - born > 3000 && m != i64::MAX { start = m; } } else if m < start - 40 && ticks() - born < 60_000 { start = m; } else if (m - start).abs() > SLIP && mins.len() > 60 { return Err("the stream slipped, a new stretch begins".into()); } t.off.store(start, SeqCst);
        if ticks() - told >= 1000 { told = ticks(); if start != i64::MAX { let _ = put(&file(dir, &p.id, run, "json"), json!(Run { id: run, start, hops: t.hops.load(SeqCst), pics: t.pics.load(SeqCst) }).to_string().as_bytes()); } let late = ticks() - t.last.load(SeqCst) > 9000; status(dir, p, !late, if late { "nothing comes any more" } else { "" }, run, Some(&t)); }
    }
}
/// What ffmpeg complains about, in words for people.
fn plain(w: &str) -> String { let l = w.to_ascii_lowercase(); for (k, v) in [("401", "it wants a password, or refused ours"), ("403", "it refused us"), ("404", "there is nothing at that address"), ("matches no streams", "it has no sound, or no picture"), ("refused", "it does not answer"), ("timed out", "it does not answer"), ("i/o error", "it does not answer"), ("resolve", "that address does not exist"), ("no space", "the disk is full"), ("invalid data", "what comes is not a stream that can be read"), ("could not find", "that device is not there")] { if l.contains(k) { return v.into(); } } if w.is_empty() { "it does not answer".into() } else { "the stream cannot be read".into() } }

/// What an advert should look and sound like, from its own file. Kept, so that each is listened to once.
pub fn known(dir: &Path, sk: &Skim, path: &str, sound: bool) -> Option<(Vec<(u32, u8)>, Vec<Vec<u8>>)> {
    let m = std::fs::metadata(path).ok()?; let n = format!("{:016x}", hash(&format!("{path}|{}|{:?}|{sound}", m.len(), m.modified().ok()?))); let d = dir.join("known"); let _ = std::fs::create_dir_all(&d); let (fs, fp) = (d.join(format!("{n}.snd")), d.join(format!("{n}.pic")));
    if !fs.exists() {
        let l = TcpListener::bind(("127.0.0.1", 0)).ok()?; let port = l.local_addr().ok()?.port(); let mut a: Vec<String> = ["-hide_banner", "-loglevel", "error", "-nostdin", "-i", path, "-t", "900", "-filter_complex", &chain(sound, false), "-map", "[hear]", "-c:a", "pcm_s16le", "-f", "s16le"].map(String::from).into(); a.push(format!("tcp://127.0.0.1:{port}")); if !sound { a.extend(["-map", "[see]", "-c:v", "rawvideo", "-f", "rawvideo", "pipe:1"].map(String::from)); }
        let mut c = Kill(Command::new(sk.ffmpeg()).args(&a).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).creation_flags(0x0800_4000).spawn().ok()?); let mut o = c.0.stdout.take()?; let see = std::thread::spawn(move || { let mut v: Vec<u8> = vec![]; let mut b = vec![0u8; W * H]; let mut old: Option<Vec<u8>> = None; while o.read_exact(&mut b).is_ok() { v.extend(look(&b, old.as_deref())); old = Some(b.clone()); } v });
        l.set_nonblocking(true).ok()?; let t = ticks(); let mut s = loop { if let Ok((s, _)) = l.accept() { break s; } if c.0.try_wait().ok()?.is_some() || ticks() - t > 20_000 { return None; } std::thread::sleep(Duration::from_millis(10)); }; s.set_nonblocking(false).ok()?; s.set_read_timeout(Some(Duration::from_secs(30))).ok()?; let mut b = vec![]; s.read_to_end(&mut b).ok()?;
        let mut o = vec![]; Ear::default().put(&b.chunks_exact(2).map(|x| i16::from_le_bytes([x[0], x[1]])).collect::<Vec<_>>(), &mut o); let mut w = vec![]; for (p, l) in o { w.extend(p.to_le_bytes()); w.push(l); } let p = see.join().ok()?; if w.is_empty() && p.is_empty() { return None; } put(&fp, &p).ok()?; put(&fs, &w).ok()?;
    }
    let _ = File::open(&fs).and_then(|f| f.set_modified(std::time::SystemTime::now())); Some((sounds(&fs, 0, usize::MAX / 64), pictures(&fp, 0, usize::MAX / 1024)))
}
