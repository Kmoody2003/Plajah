//! Our own RTMP, the way in at YouTube, Twitch, Facebook, our own live origin and nearly everybody else. ffmpeg's sends
//! every picture in crumbs of 128 bytes, which costs a whole processor core for one place and still falls behind at 1080p60.
use crate::{tls::Tls, wrap};
use std::{collections::HashMap, io::{self, Read, Write}, net::{TcpStream, ToSocketAddrs}, time::{Duration, Instant}};

const CHUNK: usize = 4096;
pub enum Amf<'a> { Null, Num(f64), Bool(bool), Str(&'a str), Obj(Vec<(&'a str, Amf<'a>)>) }
fn amf(v: &Amf, o: &mut Vec<u8>) { let key = |k: &str, o: &mut Vec<u8>| { o.extend((k.len() as u16).to_be_bytes()); o.extend(k.as_bytes()); }; match v { Amf::Null => o.push(5), Amf::Num(n) => { o.push(0); o.extend(n.to_be_bytes()); } Amf::Bool(b) => o.extend([1, *b as u8]), Amf::Str(s) => { o.push(2); key(s, o); } Amf::Obj(l) => { o.push(3); for (k, v) in l { key(k, o); amf(v, o); } o.extend([0, 0, 9]); } } }
fn all(v: &[Amf]) -> Vec<u8> { let mut o = vec![]; for x in v { amf(x, &mut o); } o }
/// The words and numbers in an answer, one after the other: all we need to know what it says.
fn words(b: &[u8]) -> (Vec<String>, Vec<f64>) {
    let (mut s, mut n, mut i, mut inside) = (vec![], vec![], 0, 0usize); let text = |i: &mut usize| -> Option<String> { let l = u16::from_be_bytes(b.get(*i..*i + 2)?.try_into().ok()?) as usize; let t = b.get(*i + 2..*i + 2 + l)?; *i += 2 + l; Some(String::from_utf8_lossy(t).into()) };
    while i < b.len() {
        if inside > 0 { if b[i..].starts_with(&[0, 0, 9]) { inside -= 1; i += 3; continue; } let Some(k) = text(&mut i) else { break }; if k == "code" || k == "description" { s.push(k); } if i >= b.len() { break; } }
        let t = b[i]; i += 1; match t { 0 => { let Some(x) = b.get(i..i + 8) else { break }; if inside == 0 { n.push(f64::from_be_bytes(x.try_into().unwrap())); } i += 8; } 1 => i += 1, 2 => { let Some(x) = text(&mut i) else { break }; s.push(x); } 3 => inside += 1, 8 => { inside += 1; i += 4; } 5 | 6 => {} _ => break }
    }
    (s, n)
}
/// One message, cut into pieces the other side has agreed to.
fn message(kind: u8, stream: u32, t: u32, body: &[u8], chunk: usize, o: &mut Vec<u8>) {
    let ch = match kind { 1..=6 => 2u8, 20 => 3, 8 => 4, 9 => 6, _ => 5 }; let far = t >= 0xFF_FFFF; o.push(ch); o.extend(&if far { 0xFF_FFFF } else { t }.to_be_bytes()[1..]); o.extend(&(body.len() as u32).to_be_bytes()[1..]); o.push(kind); o.extend(stream.to_le_bytes()); if far { o.extend(t.to_be_bytes()); }
    for (i, p) in body.chunks(chunk).enumerate() { if i > 0 { o.push(0xC0 | ch); if far { o.extend(t.to_be_bytes()); } } o.extend(p); }
}
#[derive(Default, Clone)] struct Half { t: u32, len: usize, kind: u8, far: bool, body: Vec<u8> }
#[derive(Default)] struct Reader { buf: Vec<u8>, on: HashMap<u32, Half>, chunk: usize }
impl Reader {
    /// The next whole message: its kind and what is in it.
    fn next(&mut self) -> Option<(u8, Vec<u8>)> {
        loop {
            let b = &self.buf; let (mut i, f) = (1, *b.first()?); let mut id = (f & 63) as u32; if id == 0 { id = *b.get(1)? as u32 + 64; i = 2; } else if id == 1 { id = *b.get(1)? as u32 + (*b.get(2)? as u32) * 256 + 64; i = 3; }
            let mut h = self.on.get(&id).cloned().unwrap_or_default(); let n = [11, 7, 3, 0][(f >> 6) as usize]; let x = b.get(i..i + n)?; i += n; if n >= 3 { h.t = u32::from_be_bytes([0, x[0], x[1], x[2]]); h.far = h.t == 0xFF_FFFF; } if n >= 7 { h.len = u32::from_be_bytes([0, x[3], x[4], x[5]]) as usize; h.kind = x[6]; }
            if h.far { b.get(i..i + 4)?; i += 4; } let m = (h.len - h.body.len().min(h.len)).min(self.chunk.max(128)); h.body.extend(b.get(i..i + m)?); i += m; self.buf.drain(..i);
            let done = (h.body.len() >= h.len).then(|| (h.kind, std::mem::take(&mut h.body))); self.on.insert(id, h); if let Some((k, b)) = done { if k == 1 && b.len() >= 4 { self.chunk = u32::from_be_bytes([b[0] & 127, b[1], b[2], b[3]]).max(1) as usize; } return Some((k, b)); }
        }
    }
}
/// What the picture is, for those who ask before they look.
#[derive(Clone, Copy)] pub struct About { pub w: u32, pub h: u32, pub fps: f64, pub kbps: u32 }
pub struct Rtmp { tcp: TcpStream, tls: Option<Tls>, rd: Reader, stream: u32, window: u64, got: u64, told: u64, head: Vec<u8>, first: Option<i64>, about: About }
/// Where to go: safe or not, name, port, the application and what is published in it.
fn split(url: &str, key: &str) -> Option<(bool, String, u16, String, String)> {
    let (kind, rest) = url.split_once("://")?; let safe = kind.eq_ignore_ascii_case("rtmps"); let (at, path) = rest.split_once('/').unwrap_or((rest, "")); let at = at.rsplit('@').next()?;
    let (host, port) = match at.rsplit_once(':') { Some((h, p)) if !p.contains(']') => (h, p.parse().ok()?), _ => (at, if safe { 443 } else { 1935 }) }; let path = path.trim_end_matches('/');
    let (app, name) = if key.is_empty() { let q = path.find('?').unwrap_or(path.len()); path[..q].rfind('/').map_or(("", path), |i| path.split_at(i)) } else { (path, key) }; let name = name.trim_start_matches('/'); if host.is_empty() || name.is_empty() { return None; } Some((safe, host.trim_matches(['[', ']']).into(), port, app.into(), name.into()))
}
fn why(e: io::Error) -> String { match e.kind() { io::ErrorKind::ConnectionRefused => "nobody answers at that address".into(), io::ErrorKind::TimedOut | io::ErrorKind::WouldBlock => "it does not answer".into(), io::ErrorKind::Other => e.to_string(), _ => "the connection was lost".into() } }
const WAIT: Duration = Duration::from_secs(8);
impl Rtmp {
    /// Connect and get leave to publish. `sock` is told at once, so that whoever watches can end it.
    pub fn new(url: &str, key: &str, about: About, anyone: bool, sock: impl Fn(TcpStream)) -> Result<Self, String> {
        let (safe, host, port, app, name) = split(url, key).ok_or("that address is not right")?; let to = (host.as_str(), port).to_socket_addrs().map_err(|_| "that address cannot be found")?.collect::<Vec<_>>();
        let mut last = "that address cannot be found".to_string(); let mut tcp = None; for a in to.iter().take(4) { match TcpStream::connect_timeout(a, WAIT) { Ok(t) => { tcp = Some(t); break; } Err(e) => last = why(e) } } let mut tcp = tcp.ok_or(last)?;
        let _ = tcp.set_nodelay(true); let _ = tcp.set_read_timeout(Some(WAIT)); let _ = tcp.set_write_timeout(Some(Duration::from_secs(12))); if let Ok(t) = tcp.try_clone() { sock(t); }
        let tls = if safe { Some(Tls::new(&mut tcp, &host, anyone).map_err(why)?) } else { None }; let mut me = Self { tcp, tls, rd: Reader { chunk: 128, ..Default::default() }, stream: 0, window: 2_500_000, got: 0, told: 0, head: vec![], first: None, about };
        me.start(&app, &name, &format!("{}://{host}:{port}/{app}", if safe { "rtmps" } else { "rtmp" }))?; Ok(me)
    }
    fn send(&mut self, b: &[u8]) -> io::Result<()> { match &self.tls { Some(t) => t.write(&mut self.tcp, b), None => self.tcp.write_all(b) } }
    fn hear(&mut self) -> io::Result<()> { let b = match &mut self.tls { Some(t) => t.read(&mut self.tcp)?, None => { let mut b = vec![0; 16384]; let n = self.tcp.read(&mut b)?; if n == 0 { return Err(io::ErrorKind::ConnectionReset.into()); } b.truncate(n); b } }; self.got += b.len() as u64; self.rd.buf.extend(b); Ok(()) }
    fn start(&mut self, app: &str, name: &str, whole: &str) -> Result<(), String> {
        // Hello: ours, theirs, and each other's back.
        let mut c = vec![3u8, 0, 0, 0, 0, 0, 0, 0, 0]; let mut x = std::process::id() as u64 ^ 0x9E37_79B9_7F4A_7C15; while c.len() < 1537 { x ^= x << 13; x ^= x >> 7; x ^= x << 17; c.push(x as u8); } self.send(&c).map_err(why)?;
        let by = Instant::now(); while self.rd.buf.len() < 3073 { self.hear().map_err(why)?; if by.elapsed() > WAIT { return Err("it does not answer".into()); } } if self.rd.buf[0] != 3 { return Err("whatever is at that address does not speak RTMP".into()); } let s1 = self.rd.buf[1..1537].to_vec(); self.rd.buf.drain(..3073); self.send(&s1).map_err(why)?;
        let mut o = vec![]; message(1, 0, 0, &(CHUNK as u32).to_be_bytes(), 128, &mut o); use Amf::*;
        message(20, 0, 0, &all(&[Str("connect"), Num(1.0), Obj(vec![("app", Str(app)), ("type", Str("nonprivate")), ("flashVer", Str("FMLE/3.0 (compatible; Plajah)")), ("tcUrl", Str(whole))])]), CHUNK, &mut o); self.send(&o).map_err(why)?; self.answer("_result", 1.0)?;
        let mut o = vec![]; for (n, w) in [(2.0, "releaseStream"), (3.0, "FCPublish")] { message(20, 0, 0, &all(&[Str(w), Num(n), Null, Str(name)]), CHUNK, &mut o); } message(20, 0, 0, &all(&[Str("createStream"), Num(4.0), Null]), CHUNK, &mut o); self.send(&o).map_err(why)?; self.stream = self.answer("_result", 4.0)?.get(1).copied().unwrap_or(1.0) as u32;
        let mut o = vec![]; message(20, self.stream, 0, &all(&[Str("publish"), Num(5.0), Null, Str(name), Str("live")]), CHUNK, &mut o); self.send(&o).map_err(why)?; self.answer("onStatus", -1.0)?; Ok(())
    }
    /// Wait for one answer. Whatever else arrives meanwhile is dealt with.
    fn answer(&mut self, want: &str, to: f64) -> Result<Vec<f64>, String> {
        let by = Instant::now(); loop {
            while let Some((k, b)) = self.rd.next() { if let Some((s, n)) = self.deal(k, &b).map_err(why)? {
                let no = "it refused the stream key"; if s[0] == "_error" && (to < 0.0 || n.first() == Some(&to)) || s[0] == "close" { return Err(no.into()); }
                if s[0] == want && (to < 0.0 || n.first() == Some(&to)) { if want == "onStatus" { if s.iter().any(|x| x == "NetStream.Publish.Start") { return Ok(n); } if s.iter().any(|x| x.contains("BadName") || x.contains("Denied") || x.contains("Fail") || x.contains("Reject") || x == "error") { return Err(no.into()); } } else { return Ok(n); } }
            } }
            // Turned away without a word: by far the most common reason is the key.
            if by.elapsed() > WAIT { return Err("it does not answer".into()); } self.hear().map_err(|e| if e.kind() == io::ErrorKind::ConnectionReset { "it closed the door, most likely because of the stream key".into() } else { why(e) })?;
        }
    }
    fn deal(&mut self, kind: u8, b: &[u8]) -> io::Result<Option<(Vec<String>, Vec<f64>)>> {
        let mut o = vec![]; match kind {
            4 if b.len() >= 6 && b[..2] == [0, 6] => { let mut p = b[..6].to_vec(); p[1] = 7; message(4, 0, 0, &p, CHUNK, &mut o); }
            5 if b.len() >= 4 => self.window = u32::from_be_bytes(b[..4].try_into().unwrap()).max(1000) as u64, 6 => message(5, 0, 0, &2_500_000u32.to_be_bytes(), CHUNK, &mut o),
            20 | 17 => { let w = words(if kind == 17 && !b.is_empty() { &b[1..] } else { b }); if !w.0.is_empty() { return Ok(Some(w)); } } _ => {}
        }
        if self.got - self.told >= self.window { self.told = self.got; message(3, 0, 0, &(self.got as u32).to_be_bytes(), CHUNK, &mut o); } if !o.is_empty() { self.send(&o)?; } Ok(None)
    }
    /// See what they have to say, without waiting for it.
    fn listen(&mut self) -> Result<(), String> {
        self.tcp.set_nonblocking(true).map_err(why)?; let r = loop { match self.hear() { Ok(()) => {} Err(e) if e.kind() == io::ErrorKind::WouldBlock => break Ok(()), Err(e) => break Err(e) } }; self.tcp.set_nonblocking(false).map_err(why)?; r.map_err(why)?;
        while let Some((k, b)) = self.rd.next() { if let Some((s, _)) = self.deal(k, &b).map_err(why)? { if s[0] == "close" || s[0] == "onStatus" && s.iter().any(|x| x == "error" || x.contains("Unpublish") || x.contains("BadName") || x.contains("Closed")) { return Err("they ended the connection".into()); } } } Ok(())
    }
    /// One piece of the feed, as it goes to every other place too. Gives back how much was sent.
    pub fn piece(&mut self, head: &[u8], piece: &[u8]) -> Result<usize, String> {
        self.listen()?; let mut o = Vec::with_capacity(piece.len() + 1024);
        if self.head != head {
            let c = wrap::made(head).ok_or("the picture does not say how it was made")?; if self.head.is_empty() { use Amf::*; let a = self.about; message(18, self.stream, 0, &all(&[Str("@setDataFrame"), Str("onMetaData"), Obj(vec![("width", Num(a.w as f64)), ("height", Num(a.h as f64)), ("framerate", Num(a.fps)), ("videocodecid", Num(7.0)), ("videodatarate", Num(a.kbps as f64)), ("audiocodecid", Num(10.0)), ("audiosamplerate", Num(48000.0)), ("audiosamplesize", Num(16.0)), ("stereo", Bool(true)), ("encoder", Str("Plajah"))])]), CHUNK, &mut o); }
            let t = wrap::blocks(piece).first().map_or(0, |b| b.1); let first = *self.first.get_or_insert(t); let t = (t - first).max(0) as u32; message(9, self.stream, t, &[&[0x17, 0, 0, 0, 0][..], c].concat(), CHUNK, &mut o); message(8, self.stream, t, &[0xAF, 0, 0x11, 0x90], CHUNK, &mut o); self.head = head.to_vec();
        }
        for (track, t, key, data) in wrap::blocks(piece) { let t = t - self.first.unwrap_or(t); if t < 0 { continue; } if track == 1 { message(9, self.stream, t as u32, &[&[if key { 0x17 } else { 0x27 }, 1, 0, 0, 0][..], data].concat(), CHUNK, &mut o); } else { message(8, self.stream, t as u32, &[&[0xAF, 1][..], data].concat(), CHUNK, &mut o); } }
        self.send(&o).map_err(|e| if matches!(e.kind(), io::ErrorKind::TimedOut | io::ErrorKind::WouldBlock) { "it stopped taking the feed".into() } else { why(e) })?; Ok(o.len())
    }
    pub fn bye(&mut self) { let mut o = vec![]; message(20, self.stream, 0, &all(&[Amf::Str("FCUnpublish"), Amf::Num(6.0), Amf::Null]), CHUNK, &mut o); message(20, self.stream, 0, &all(&[Amf::Str("deleteStream"), Amf::Num(7.0), Amf::Null, Amf::Num(self.stream as f64)]), CHUNK, &mut o); let _ = self.tcp.set_write_timeout(Some(Duration::from_millis(500))); let _ = self.send(&o); let _ = self.tcp.shutdown(std::net::Shutdown::Write); }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn addresses_come_apart() {
        assert_eq!(split("rtmps://a.rtmps.youtube.com/live2", "abc-1"), Some((true, "a.rtmps.youtube.com".into(), 443, "live2".into(), "abc-1".into())));
        assert_eq!(split("rtmp://10.0.0.1:1936/live/fast_x/src?user=u&pass=a/b", ""), Some((false, "10.0.0.1".into(), 1936, "live/fast_x".into(), "src?user=u&pass=a/b".into())));
        assert_eq!(split("rtmps://live-api-s.facebook.com:443/rtmp/", "FB-1?s=2&a=/x"), Some((true, "live-api-s.facebook.com".into(), 443, "rtmp".into(), "FB-1?s=2&a=/x".into()))); assert_eq!(split("rtmp://host/live", "").map(|x| x.4), Some("live".into())); assert_eq!(split("rtmp://", ""), None);
    }
    #[test] fn messages_survive_being_cut_up_and_long_running_times() {
        for (t, len) in [(5u32, 10usize), (0xFF_FFFE, 5000), (0xFF_FFFF, 9000), (1_700_000_000, 12_289)] { let body: Vec<u8> = (0..len).map(|i| i as u8).collect(); let mut o = vec![]; message(9, 1, t, &body, CHUNK, &mut o); message(8, 1, t, &[1, 2, 3], CHUNK, &mut o); let mut r = Reader { chunk: CHUNK, ..Default::default() }; let mut got = vec![]; for p in o.chunks(977) { r.buf.extend(p); while let Some(m) = r.next() { got.push(m); } } assert_eq!(got, vec![(9, body), (8, vec![1, 2, 3])]); }
    }
    #[test] fn answers_are_understood() { use Amf::*; let b = all(&[Str("onStatus"), Num(0.0), Null, Obj(vec![("level", Str("error")), ("code", Str("NetStream.Publish.BadName")), ("n", Num(3.0)), ("deep", Obj(vec![("x", Bool(true))]))])]); let (s, n) = words(&b); assert_eq!(s[0], "onStatus"); assert!(s.contains(&"error".into()) && s.contains(&"NetStream.Publish.BadName".into())); assert_eq!(n, [0.0]); words(&b[..20]); words(&[2, 255, 255, 1]); }
    /// GO=<address> cargo test --release --lib rtmp::tests::go -- --ignored --nocapture. ANYONE=1: a server of our own.
    #[test] #[ignore] fn go() {
        let k = [0, 0, 0, 1, 0x67, 100, 0, 40, 7, 0, 0, 0, 1, 0x68, 1, 0, 0, 1, 0x65, 3]; let mut pic = k.to_vec(); pic.extend((0..16_000).map(|i| (i % 200) as u8 | 1)); let h = wrap::head(&k, (1920, 1080), 1.0 / 60.0).unwrap(); let mut r = match Rtmp::new(&std::env::var("GO").unwrap(), "", About { w: 1920, h: 1080, fps: 60.0, kbps: 8000 }, std::env::var("ANYONE").is_ok(), |_| {}) { Ok(r) => r, Err(e) => { println!("said: {e}"); return; } };
        println!("they let us publish"); let (t, mut n) = (Instant::now(), 0); for i in 0..3600i64 { let mut o = vec![]; wrap::piece(i * 1500, i % 120 == 0, Some(&pic), &[], &mut o); match r.piece(&h, &o) { Ok(x) => n += x, Err(e) => { println!("after {i}: {e}"); break; } } } println!("{} MB in {:.2} s: {:.0} times real time", n >> 20, t.elapsed().as_secs_f64(), 60.0 / t.elapsed().as_secs_f64()); r.bye();
    }
}
