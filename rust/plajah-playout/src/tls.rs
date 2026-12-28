//! A safe connection with Windows' own TLS. Windows checks the certificate against the name we asked for.
use std::{ffi::c_void, io::{self, Read, Write}, net::TcpStream};
use windows::{core::{w, HSTRING, PCWSTR}, Win32::Security::{Authentication::Identity::*, Credentials::SecHandle}};

pub struct Tls { cred: SecHandle, ctx: Option<SecHandle>, sizes: SecPkgContext_StreamSizes, raw: Vec<u8> }
unsafe impl Send for Tls {}
fn bad(s: &str) -> io::Error { io::Error::other(s) }
fn buf(kind: u32, p: *mut u8, n: usize) -> SecBuffer { SecBuffer { cbBuffer: n as u32, BufferType: kind, pvBuffer: p as *mut c_void } }
fn desc(b: &mut [SecBuffer]) -> SecBufferDesc { SecBufferDesc { ulVersion: SECBUFFER_VERSION, cBuffers: b.len() as u32, pBuffers: b.as_mut_ptr() } }
const NONE: *mut u8 = std::ptr::null_mut();
impl Tls {
    /// `anyone`: do not ask who it is. Only the tests do that, against a server of their own.
    pub fn new(tcp: &mut TcpStream, host: &str, anyone: bool) -> io::Result<Self> { unsafe {
        let c = SCHANNEL_CRED { dwVersion: SCHANNEL_CRED_VERSION, dwFlags: SCH_USE_STRONG_CRYPTO | SCH_CRED_NO_DEFAULT_CREDS | if anyone { SCH_CRED_MANUAL_CRED_VALIDATION } else { SCH_CRED_AUTO_CRED_VALIDATION }, ..Default::default() }; let mut cred = SecHandle::default();
        AcquireCredentialsHandleW(PCWSTR::null(), w!("Microsoft Unified Security Protocol Provider"), SECPKG_CRED_OUTBOUND, None, Some(&c as *const _ as _), None, None, &mut cred, None).map_err(|_| bad("Windows could not start a safe connection"))?;
        let mut me = Self { cred, ctx: None, sizes: Default::default(), raw: vec![] }; let name = HSTRING::from(host); let ask = ISC_REQ_SEQUENCE_DETECT | ISC_REQ_REPLAY_DETECT | ISC_REQ_CONFIDENTIALITY | ISC_REQ_ALLOCATE_MEMORY | ISC_REQ_STREAM;
        loop {
            let first = me.ctx.is_none(); let mut i = [buf(SECBUFFER_TOKEN, me.raw.as_mut_ptr(), me.raw.len()), buf(SECBUFFER_EMPTY, NONE, 0)]; let id = desc(&mut i); let mut o = [buf(SECBUFFER_TOKEN, NONE, 0)]; let mut od = desc(&mut o); let (mut new, mut got) = (SecHandle::default(), 0u32);
            let r = InitializeSecurityContextW(Some(&me.cred), me.ctx.as_ref().map(|x| x as *const _), Some(name.as_ptr()), ask, 0, 0, if first { None } else { Some(&id) }, 0, Some(&mut new), Some(&mut od), &mut got, None);
            if first && r.is_ok() { me.ctx = Some(new); }
            if !o[0].pvBuffer.is_null() { let s = std::slice::from_raw_parts(o[0].pvBuffer as *const u8, o[0].cbBuffer as usize).to_vec(); let _ = FreeContextBuffer(o[0].pvBuffer); if r.is_ok() && !s.is_empty() { tcp.write_all(&s)?; } }
            if r == windows::Win32::Foundation::SEC_E_INCOMPLETE_MESSAGE { me.more(tcp)?; continue; }
            r.ok().map_err(|_| bad("its security certificate is not right"))?;
            // What it did not use is already the next message.
            let left = if !first && i[1].BufferType == SECBUFFER_EXTRA { i[1].cbBuffer as usize } else { 0 }; let n = me.raw.len(); me.raw.drain(..n - left);
            if r == windows::Win32::Foundation::SEC_E_OK { break; } if me.raw.is_empty() { me.more(tcp)?; }
        }
        QueryContextAttributesW(me.ctx.as_ref().unwrap(), SECPKG_ATTR_STREAM_SIZES, &mut me.sizes as *mut _ as _).map_err(|_| bad("the safe connection could not be set up"))?; Ok(me)
    } }
    fn more(&mut self, tcp: &mut TcpStream) -> io::Result<()> { let mut b = [0u8; 16384]; let n = tcp.read(&mut b)?; if n == 0 { return Err(io::ErrorKind::ConnectionReset.into()); } self.raw.extend(&b[..n]); Ok(()) }
    pub fn write(&self, tcp: &mut TcpStream, data: &[u8]) -> io::Result<()> {
        let (h, t) = (self.sizes.cbHeader as usize, self.sizes.cbTrailer as usize); let mut all = Vec::with_capacity(data.len() + 512);
        for part in data.chunks(self.sizes.cbMaximumMessage as usize) {
            let mut m = vec![0u8; h + part.len() + t]; m[h..h + part.len()].copy_from_slice(part); let p = m.as_mut_ptr();
            let n = unsafe { let mut b = [buf(SECBUFFER_STREAM_HEADER, p, h), buf(SECBUFFER_DATA, p.add(h), part.len()), buf(SECBUFFER_STREAM_TRAILER, p.add(h + part.len()), t), buf(SECBUFFER_EMPTY, NONE, 0)]; let d = desc(&mut b); EncryptMessage(self.ctx.as_ref().unwrap(), 0, &d, 0).ok().map_err(|_| bad("the safe connection broke"))?; (b[0].cbBuffer + b[1].cbBuffer + b[2].cbBuffer) as usize };
            all.extend(&m[..n]);
        }
        tcp.write_all(&all)
    }
    /// What has arrived, readable. An error of the kind `WouldBlock` or `TimedOut` means nothing whole is there yet.
    pub fn read(&mut self, tcp: &mut TcpStream) -> io::Result<Vec<u8>> {
        loop {
            if !self.raw.is_empty() { unsafe {
                let mut b = [buf(SECBUFFER_DATA, self.raw.as_mut_ptr(), self.raw.len()), buf(SECBUFFER_EMPTY, NONE, 0), buf(SECBUFFER_EMPTY, NONE, 0), buf(SECBUFFER_EMPTY, NONE, 0)]; let d = desc(&mut b); let r = DecryptMessage(self.ctx.as_ref().unwrap(), &d, 0, None);
                if r == windows::Win32::Foundation::SEC_E_OK {
                    let out = b.iter().find(|x| x.BufferType == SECBUFFER_DATA).map(|x| std::slice::from_raw_parts(x.pvBuffer as *const u8, x.cbBuffer as usize).to_vec()).unwrap_or_default(); let left = b.iter().find(|x| x.BufferType == SECBUFFER_EXTRA).map_or(0, |x| x.cbBuffer as usize);
                    let n = self.raw.len(); self.raw.drain(..n - left); if out.is_empty() { continue; } return Ok(out);
                }
                if r != windows::Win32::Foundation::SEC_E_INCOMPLETE_MESSAGE { return Err(io::ErrorKind::ConnectionReset.into()); }
            } }
            self.more(tcp)?;
        }
    }
}
impl Drop for Tls { fn drop(&mut self) { unsafe { if let Some(c) = &self.ctx { let _ = DeleteSecurityContext(c); } let _ = FreeCredentialsHandle(&self.cred); } } }
