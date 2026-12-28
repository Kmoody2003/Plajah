//! Reading a film out of storage: a folder (this PC, a server's share, a synced Drive folder) or an https address
//! (Backblaze or anything else that hands out links), or an FTP server. Always from any point, so nothing starts over.
use std::{io::{BufRead, BufReader, Read, Seek, SeekFrom, Write}, net::{TcpStream, ToSocketAddrs}, time::{Duration, UNIX_EPOCH}};
use windows::{core::{w, HSTRING, PCWSTR}, Win32::Networking::WinHttp::*};

/// How storage describes a file: its size, and something that changes when the file does.
#[derive(Clone, Debug, PartialEq)] pub struct Info { pub size: u64, pub tag: String }
pub enum Source { File(std::fs::File), Web(Web), Ftp(Ftp) }

pub fn ftp(from: &str) -> bool { from.to_ascii_lowercase().starts_with("ftp://") }
pub fn web(from: &str) -> bool { let f = from.to_ascii_lowercase(); f.starts_with("https://") || f.starts_with("http://") }
/// For the log and the screen: never the part of an address that lets somebody in.
pub fn shown(from: &str) -> String { let s = from.split(['?', '#']).next().unwrap_or(""); if web(s) || ftp(s) { let (a, b) = s.split_once("://").unwrap_or(("", s)); let (host, rest) = b.split_once('/').unwrap_or((b, "")); format!("{a}://{}/{rest}", host.rsplit('@').next().unwrap_or("")) } else { s.into() } }

/// Once more after a moment, when that may well help.
fn twice<T>(f: impl Fn() -> Result<T, String>) -> Result<T, String> { match f() { Err(e) if e == "storage is busy" || e == "the connection to storage was lost" => { std::thread::sleep(Duration::from_millis(1500)); f() } r => r } }
pub fn open(from: &str, at: u64) -> Result<(Source, Info), String> { twice(|| open_(from, at)) }
pub fn look(from: &str) -> Result<Info, String> { twice(|| look_(from)) }
fn open_(from: &str, at: u64) -> Result<(Source, Info), String> {
    if web(from) { let (w, i) = Web::get(from, at, None)?; return Ok((Source::Web(w), i)); }
    if ftp(from) { let (mut f, i) = Ftp::to(from)?; f.start(at)?; return Ok((Source::Ftp(f), i)); }
    let mut f = std::fs::File::open(from).map_err(|e| said(&e))?; let m = f.metadata().map_err(|e| said(&e))?; if !m.is_file() { return Err("it is not a file".into()); }
    if at > m.len() { return Err("the file in storage got shorter".into()); } f.seek(SeekFrom::Start(at)).map_err(|e| said(&e))?; let i = describe(&m); Ok((Source::File(f), i))
}
fn look_(from: &str) -> Result<Info, String> {
    if web(from) { return Web::get(from, 0, Some(1)).map(|x| x.1); } if ftp(from) { return Ftp::to(from).map(|x| x.1); }
    let m = std::fs::metadata(from).map_err(|e| said(&e))?; if m.is_file() { Ok(describe(&m)) } else { Err("it is not a file".into()) }
}
fn describe(m: &std::fs::Metadata) -> Info { Info { size: m.len(), tag: m.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(String::new(), |d| d.as_millis().to_string()) } }
pub fn said(e: &std::io::Error) -> String { use std::io::ErrorKind::*; match e.kind() { NotFound => "it is not in storage".into(), PermissionDenied => "storage refused access".into(), _ => match e.raw_os_error() { Some(112) | Some(39) => "the playout disk is full".into(), Some(53) | Some(67) | Some(64) | Some(59) | Some(1231) => "storage cannot be reached".into(), Some(c) => format!("storage error {c}"), None => "storage error".into() } } }
impl Source { pub fn read(&mut self, b: &mut [u8]) -> Result<usize, String> { match self { Source::File(f) => f.read(b).map_err(|e| said(&e)), Source::Web(w) => w.read(b), Source::Ftp(f) => f.data.as_mut().ok_or("the connection to storage was lost")?.read(b).map_err(|_| "the connection to storage was lost".into()) } } }

struct H(*mut core::ffi::c_void); impl Drop for H { fn drop(&mut self) { unsafe { let _ = WinHttpCloseHandle(self.0); } } }
/// Closed in this order: the request, the connection, the session.
pub struct Web { r: H, _c: H, _s: H }
impl Web {
    fn get(url: &str, at: u64, most: Option<u64>) -> Result<(Web, Info), String> { unsafe {
        let range = match most { Some(n) => format!("Range: bytes={at}-{}", at + n - 1), None => format!("Range: bytes={at}-") }; let (s, k, r, code) = Self::call(url, &range)?;
        let head = |q: u32, name: PCWSTR| Self::head(&r, q, name);
        let named = |n: &str| head(WINHTTP_QUERY_CUSTOM, PCWSTR(HSTRING::from(n).as_ptr()));
        // A sign-in page or "not found" page dressed up as an answer is not a film.
        if matches!(code, 200 | 206) && named("Content-Type").is_some_and(|t| t.to_ascii_lowercase().starts_with("text/html")) { return Err("storage sent a web page instead of the film".into()); }
        let size = match code {
            206 => named("Content-Range").and_then(|x| x.rsplit('/').next().and_then(|n| n.parse().ok())).ok_or("storage did not say how big the file is")?,
            200 if at == 0 => named("Content-Length").and_then(|n| n.parse().ok()).ok_or("storage did not say how big the file is")?,
            200 => return Err("storage cannot carry on where it stopped".into()),
            401 | 403 => return Err("storage refused access, the link may have run out".into()), 404 | 410 => return Err("it is not in storage".into()),
            416 => return Err("the file in storage got shorter".into()), 429 | 500..=599 => return Err("storage is busy".into()), c => return Err(format!("storage answered {c}")),
        };
        let tag = named("ETag").or_else(|| named("Last-Modified")).unwrap_or_default(); Ok((Web { r, _c: k, _s: s }, Info { size, tag }))
    } }
    /// Send a request and wait for the beginning of the answer.
    unsafe fn call(url: &str, header: &str) -> Result<(H, H, H, u32), String> { Self::ask(url, w!("GET"), header, &[]) }
    unsafe fn ask(url: &str, how: PCWSTR, header: &str, body: &[u8]) -> Result<(H, H, H, u32), String> {
        let e = |_| "storage cannot be reached".to_string(); let ok = |p: *mut core::ffi::c_void| if p.is_null() { Err("storage cannot be reached".to_string()) } else { Ok(H(p)) };
        let u: Vec<u16> = url.encode_utf16().collect(); let (mut host, mut path, mut extra) = ([0u16; 256], vec![0u16; 4096], vec![0u16; 8192]);
        let mut c = URL_COMPONENTS { dwStructSize: std::mem::size_of::<URL_COMPONENTS>() as u32, lpszHostName: windows::core::PWSTR(host.as_mut_ptr()), dwHostNameLength: 256, lpszUrlPath: windows::core::PWSTR(path.as_mut_ptr()), dwUrlPathLength: 4096, lpszExtraInfo: windows::core::PWSTR(extra.as_mut_ptr()), dwExtraInfoLength: 8192, ..Default::default() };
        WinHttpCrackUrl(&u, 0, &mut c).map_err(|_| "the storage address is not right".to_string())?;
        let what: Vec<u16> = path[..c.dwUrlPathLength as usize].iter().chain(&extra[..c.dwExtraInfoLength as usize]).copied().chain([0]).collect();
        let s = ok(WinHttpOpen(w!("PlajahPlayout/1"), WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, PCWSTR::null(), PCWSTR::null(), 0))?; let _ = WinHttpSetTimeouts(s.0, 10_000, 10_000, 20_000, 30_000);
        let k = ok(WinHttpConnect(s.0, PCWSTR(host.as_ptr()), c.nPort, 0))?;
        let r = ok(WinHttpOpenRequest(k.0, how, PCWSTR(what.as_ptr()), PCWSTR::null(), PCWSTR::null(), std::ptr::null(), if c.nScheme == WINHTTP_INTERNET_SCHEME_HTTPS { WINHTTP_FLAG_SECURE } else { WINHTTP_OPEN_REQUEST_FLAGS(0) }))?;
        let header: Vec<u16> = header.encode_utf16().collect(); WinHttpSendRequest(r.0, if header.is_empty() { None } else { Some(&header) }, if body.is_empty() { None } else { Some(body.as_ptr() as _) }, body.len() as u32, body.len() as u32, 0).map_err(e)?; WinHttpReceiveResponse(r.0, std::ptr::null_mut()).map_err(e)?;
        let code = Self::head(&r, WINHTTP_QUERY_STATUS_CODE, PCWSTR::null()).and_then(|x| x.parse().ok()).unwrap_or(0); Ok((s, k, r, code))
    }
    unsafe fn head(r: &H, q: u32, name: PCWSTR) -> Option<String> { let mut b = vec![0u16; 1024]; let mut n = 2048u32; WinHttpQueryHeaders(r.0, q, name, Some(b.as_mut_ptr() as _), &mut n, std::ptr::null_mut()).ok().map(|_| String::from_utf16_lossy(&b[..n as usize / 2]).trim_end_matches('\0').to_string()) }
    fn read(&mut self, b: &mut [u8]) -> Result<usize, String> { let mut n = 0u32; unsafe { WinHttpReadData(self.r.0, b.as_mut_ptr() as _, b.len() as u32, &mut n) }.map_err(|_| "the connection to storage was lost".to_string())?; Ok(n as usize) }
}

/// A small answer from the web, whatever it says: the code and the first part of the text.
pub fn fetch(url: &str, header: &str) -> Result<(u32, String), String> {
    let (s, k, r, code) = unsafe { Web::call(url, header) }?; let mut w = Web { r, _c: k, _s: s }; let mut all = vec![]; let mut b = [0u8; 8192];
    while all.len() < 262_144 { let n = w.read(&mut b)?; if n == 0 { break; } all.extend(&b[..n]); } Ok((code, String::from_utf8_lossy(&all).into_owned()))
}

/// Put a file somewhere on the web. The code it answers.
pub fn upload(url: &str, how: &str, header: &str, body: &[u8]) -> Result<u32, String> { unsafe { Web::ask(url, PCWSTR(HSTRING::from(how).as_ptr()), header, body) }.map(|x| x.3) }

/// Plain FTP, reading only. The name and password come from Windows' own password store (Credential Manager, a
/// generic credential called "Plajah playout ftp <server>"), so they never sit in the channel's folder.
pub struct Ftp { say: TcpStream, hear: BufReader<TcpStream>, host: String, path: String, data: Option<TcpStream> }
impl Ftp {
    fn to(from: &str) -> Result<(Ftp, Info), String> {
        let rest = &from[6..]; let (who, path) = rest.split_once('/').ok_or("the storage address is not right")?; let (login, host) = match who.rsplit_once('@') { Some((l, h)) => (Some(l), h), None => (None, who) };
        let path = decode(path); if path.is_empty() || path.contains(['\r', '\n', '\0']) { return Err("the storage address is not right".into()); }
        let (user, pass) = login.map(|l| l.split_once(':').unwrap_or((l, ""))).map(|(a, b)| (decode(a), decode(b))).or_else(|| known(host)).unwrap_or(("anonymous".into(), "anonymous@".into())); if (user.clone() + &pass).contains(['\r', '\n']) { return Err("the storage address is not right".into()); }
        let say = dial(&if host.contains(':') { host.to_string() } else { format!("{host}:21") })?; let hear = BufReader::new(say.try_clone().map_err(|e| said(&e))?);
        let mut f = Ftp { say, hear, host: host.split(':').next().unwrap_or(host).into(), path, data: None };
        f.hear()?; if f.ask(&format!("USER {user}"))?.0 == 331 && f.ask(&format!("PASS {pass}"))?.0 >= 400 { return Err("storage refused the name or password".into()); } f.ask("TYPE I")?;
        let (c, size) = f.ask(&format!("SIZE {}", f.path))?; let size = match c { 213 => size.trim().parse().map_err(|_| "storage did not say how big the file is")?, 530 => return Err("storage refused the name or password".into()), _ => return Err("it is not in storage".into()) };
        let (c, when) = f.ask(&format!("MDTM {}", f.path))?; Ok((f, Info { size, tag: if c == 213 { when.trim().into() } else { String::new() } }))
    }
    fn start(&mut self, at: u64) -> Result<(), String> {
        let (c, t) = self.ask("EPSV")?;
        let to = if c == 229 { let p = t.split('|').nth(3).ok_or("storage gave a strange answer")?; format!("{}:{p}", self.host) } else { let (c, t) = self.ask("PASV")?; if c != 227 { return Err("storage opens no connection for files".into()); }
            // The port, but never another machine: that trick is as old as FTP.
            let n: Vec<u16> = t.split(|c: char| !c.is_ascii_digit()).filter_map(|x| x.parse().ok()).collect(); let k = n.len(); if k < 6 { return Err("storage gave a strange answer".into()); } format!("{}:{}", self.host, n[k - 2] as u32 * 256 + n[k - 1] as u32) };
        let d = dial(&to)?; if at > 0 && self.ask(&format!("REST {at}"))?.0 != 350 { return Err("storage cannot carry on where it stopped".into()); }
        let (c, _) = self.ask(&format!("RETR {}", self.path))?; if c >= 400 { return Err("storage refused access".into()); } self.data = Some(d); Ok(())
    }
    fn ask(&mut self, s: &str) -> Result<(u16, String), String> { self.say.write_all(format!("{s}\r\n").as_bytes()).map_err(|_| "the connection to storage was lost")?; self.hear() }
    fn hear(&mut self) -> Result<(u16, String), String> {
        // An answer of several lines ends with the line that has a space after its number.
        for _ in 0..500 { let mut l = String::new(); if (&mut self.hear).take(8192).read_line(&mut l).map_err(|_| "the connection to storage was lost")? == 0 { break; } let b = l.as_bytes(); if b.len() > 3 && b[..3].iter().all(u8::is_ascii_digit) && b[3] == b' ' { return Ok((l[..3].parse().unwrap_or(0), l[4..].to_string())); } }
        Err("the connection to storage was lost".into())
    }
}
fn dial(to: &str) -> Result<TcpStream, String> {
    let e = "storage cannot be reached"; let c = to.to_socket_addrs().map_err(|_| e)?.find_map(|a| TcpStream::connect_timeout(&a, Duration::from_secs(8)).ok()).ok_or(e)?; let _ = c.set_read_timeout(Some(Duration::from_secs(30))); let _ = c.set_write_timeout(Some(Duration::from_secs(30))); Ok(c)
}
fn decode(s: &str) -> String { let b = s.as_bytes(); let mut o = vec![]; let mut i = 0; while i < b.len() { match (b[i], s.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok())) { (b'%', Some(x)) => { o.push(x); i += 3; } (x, _) => { o.push(x); i += 1; } } } String::from_utf8_lossy(&o).into_owned() }
fn known(host: &str) -> Option<(String, String)> { use windows::Win32::Security::Credentials::*; unsafe {
    let mut c: *mut CREDENTIALW = std::ptr::null_mut(); CredReadW(&HSTRING::from(format!("Plajah playout ftp {host}")), CRED_TYPE_GENERIC, 0, &mut c).ok()?;
    let user = (*c).UserName.to_string().unwrap_or_default(); let n = (*c).CredentialBlobSize as usize; let raw = if n > 0 { std::slice::from_raw_parts((*c).CredentialBlob, n).to_vec() } else { vec![] }; CredFree(c as _);
    let wide: Vec<u16> = raw.chunks_exact(2).map(|b| u16::from_le_bytes([b[0], b[1]])).collect(); Some((user, String::from_utf16_lossy(&wide)))
} }
