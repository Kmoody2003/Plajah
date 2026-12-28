//! One clip: a decoder thread that keeps finished pictures ready ahead of time.
use crate::{sound::{Timing, Track}, Lk};
use std::collections::VecDeque;
use std::sync::{atomic::{AtomicBool, Ordering}, Arc, Condvar, Mutex};
use windows::core::{Interface, Result, HSTRING};
use windows::Win32::Graphics::{Direct3D::*, Direct3D11::*, Dxgi::{IDXGIAdapter, IDXGIDevice, IDXGIResource}};
use windows::Win32::Graphics::Dxgi::Common::*;
use windows::Win32::Foundation::{BOOL, HMODULE, RECT};
use windows::Win32::Media::MediaFoundation::*;
use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};
use windows::core::PROPVARIANT;

/// Pictures a clip owns, each a full output-size surface on the card: on air, and while it only waits.
const ON_AIR: usize = 13;
const WAITING: usize = 7;
/// Of those, how many rest after being shown: the card may still be reading them for a refresh or two.
const RESTING: usize = 3;

/// A graphics device. The output has one, and every clip decodes on one of its own (same card): opening or
/// closing a clip then holds no lock the output thread could wait on.
pub struct Gpu { pub device: ID3D11Device, pub ctx: ID3D11DeviceContext, idle: Mutex<Vec<Gpu>>, surfaces: Mutex<Vec<Surface>>,
    /// Show the whole picture with bars, instead of filling the output and losing its edges.
    pub whole: AtomicBool }
/// A picture's memory, on the decoder device and as the output sees it. Kept with the decoder device, because
/// setting aside this much memory on the card can hold up whatever else is drawing.
pub struct Surface { tex: ID3D11Texture2D, srv: ID3D11ShaderResourceView }
impl Gpu {
    pub unsafe fn on(adapter: Option<&IDXGIAdapter>) -> Result<Self> {
        let (mut dev, mut ctx) = (None, None);
        D3D11CreateDevice(adapter, if adapter.is_some() { D3D_DRIVER_TYPE_UNKNOWN } else { D3D_DRIVER_TYPE_HARDWARE }, HMODULE::default(), D3D11_CREATE_DEVICE_BGRA_SUPPORT | D3D11_CREATE_DEVICE_VIDEO_SUPPORT, Some(&[D3D_FEATURE_LEVEL_11_0]), D3D11_SDK_VERSION, Some(&mut dev), None, Some(&mut ctx))?;
        let (device, ctx) = (dev.unwrap(), ctx.unwrap());
        let mt: ID3D11Multithread = device.cast()?; let _ = mt.SetMultithreadProtected(BOOL(1));
        Ok(Self { device, ctx, idle: Mutex::new(vec![]), surfaces: Mutex::new(vec![]), whole: AtomicBool::new(false) })
    }
    /// A decoder device on this card: one a finished clip left behind, or a new one. Making and destroying them
    /// disturbs everything else on the card, so they are kept.
    unsafe fn lend(&self) -> Result<Gpu> {
        let g = self.idle.lk().pop(); if let Some(g) = g { return Ok(g); }
        self.lend_new()
    }
    /// Have decoder devices waiting before the first clip is asked for.
    pub unsafe fn stock(&self, n: usize, w: u32, h: u32) { for _ in 0..n { if let Ok(g) = self.lend_new() { for _ in 0..WAITING { if let Ok(s) = g.surface(self, w, h) { g.surfaces.lk().push(s); } } self.idle.lk().push(g); } } }
    unsafe fn surface(&self, out: &Gpu, w: u32, h: u32) -> Result<Surface> {
        if let Some(s) = self.surfaces.lk().pop() { return Ok(s); }
        let d = D3D11_TEXTURE2D_DESC { Width: w, Height: h, MipLevels: 1, ArraySize: 1, Format: DXGI_FORMAT_B8G8R8A8_UNORM, SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 }, Usage: D3D11_USAGE_DEFAULT, BindFlags: (D3D11_BIND_RENDER_TARGET.0 | D3D11_BIND_SHADER_RESOURCE.0) as u32, MiscFlags: D3D11_RESOURCE_MISC_SHARED.0 as u32, ..Default::default() };
        let mut t = None; self.device.CreateTexture2D(&d, None, Some(&mut t))?; let tex = t.unwrap();
        let shared = tex.cast::<IDXGIResource>()?.GetSharedHandle()?;
        let mut seen: Option<ID3D11Texture2D> = None; out.device.OpenSharedResource(shared, &mut seen)?;
        let mut srv = None; out.device.CreateShaderResourceView(seen.as_ref().unwrap(), None, Some(&mut srv))?;
        Ok(Surface { tex, srv: srv.unwrap() })
    }
    unsafe fn lend_new(&self) -> Result<Gpu> { Gpu::on(Some(&self.device.cast::<IDXGIDevice>()?.GetAdapter()?)) }
}
unsafe impl Send for Gpu {}
unsafe impl Sync for Gpu {}

pub struct Picture { pub srv: ID3D11ShaderResourceView, tex: ID3D11Texture2D, view: ID3D11VideoProcessorOutputView }
unsafe impl Send for Picture {}

pub struct Timed { pub pts: f64, pub pic: Picture }

#[derive(Default, Clone)]
pub struct Info { pub width: u32, pub height: u32, pub duration: f64, pub fps: f64, pub open: bool, pub error: Option<String> }

#[derive(Default)]
struct State { ready: VecDeque<Timed>, free: VecDeque<Picture>, on_air: bool, seek: Option<f64>, end: bool, info: Info, gen: u64 }

pub struct Clip { s: Arc<(Mutex<State>, Condvar)>, stop: Arc<AtomicBool>, looping: Arc<AtomicBool>, thread: Option<std::thread::JoinHandle<()>>, pub current: Option<Timed>, pub sound: Option<Arc<Track>> }

impl Clip {
    pub fn open(gpu: Arc<Gpu>, path: String, w: u32, h: u32, looping: bool, start: f64, sound: bool) -> Self {
        let s = Arc::new((Mutex::new(State::default()), Condvar::new()));
        let (stop, lp) = (Arc::new(AtomicBool::new(false)), Arc::new(AtomicBool::new(looping)));
        let tm = Arc::new(Timing::default()); let sound = sound.then(|| Track::open(path.clone(), start, lp.clone(), tm.clone()));
        let (s2, stop2, lp2) = (s.clone(), stop.clone(), lp.clone());
        let thread = std::thread::Builder::new().name("playout-decode".into()).spawn(move || {
            // A decoder that panics is a clip that failed, never a frozen output.
            let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| unsafe { decode(&gpu, &path, w, h, start, &s2, &stop2, &lp2, &tm) }));
            let e = match r { Ok(Ok(())) => return, Ok(Err(e)) => e.message().to_string(), Err(_) => "the decoder failed".into() };
            let mut g = s2.0.lk(); g.info.error = Some(if e.is_empty() { "the file could not be read".into() } else { e }); g.end = true;
        }).ok();
        Self { s, stop, looping: lp, thread, current: None, sound }
    }
    /// Going on air: from here it keeps its full reserve.
    pub fn on_air(&self) { self.s.0.lk().on_air = true; self.s.1.notify_all(); }
    pub fn info(&self) -> Info { self.s.0.lk().info.clone() }
    pub fn set_loop(&self, on: bool) { self.looping.store(on, Ordering::Relaxed); self.s.1.notify_all(); }
    pub fn seek(&mut self, t: f64) {
        if let Some(a) = &self.sound { a.seek(t); }
        let mut g = self.s.0.lk();
        while let Some(x) = g.ready.pop_front() { g.free.push_back(x.pic); }
        g.seek = Some(t); g.end = false; g.gen += 1; self.s.1.notify_all();
    }
    pub fn buffered(&self) -> usize { self.s.0.lk().ready.len() }
    /// Advance to the picture for `pos`. Returns (pictures passed over unseen, a new one was taken).
    pub fn advance(&mut self, pos: f64) -> (u32, bool) {
        let mut g = self.s.0.lk();
        let mut taken = 0u32;
        let eps = 1e-4;
        while g.ready.front().is_some_and(|f| f.pts <= pos + eps || self.current.is_none()) {
            let f = g.ready.pop_front().unwrap();
            if let Some(old) = self.current.replace(f) { g.free.push_back(old.pic); }
            taken += 1;
        }
        if taken > 0 { self.s.1.notify_all(); }
        (taken.saturating_sub(1), taken > 0)
    }
    /// The next picture is not ready though its time has come.
    pub fn starved(&self, pos: f64) -> bool {
        let g = self.s.0.lk();
        let d = if g.info.fps > 0.0 { 1.0 / g.info.fps } else { 0.04 };
        !g.end && g.ready.is_empty() && self.current.as_ref().is_some_and(|c| pos > c.pts + d * 1.01)
    }
    pub fn finished(&self) -> bool { let g = self.s.0.lk(); g.end && g.ready.is_empty() }
}
impl Drop for Clip {
    fn drop(&mut self) { if let Some(a) = &self.sound { a.close(); } self.stop.store(true, Ordering::Relaxed); self.s.1.notify_all(); if let Some(t) = self.thread.take() { let _ = t.join(); } }
}

/// Which part of the picture is used, and where on the output it goes. `par`: how wide one pixel is.
fn place(iw: u32, ih: u32, ow: u32, oh: u32, par: f64, whole: bool) -> (RECT, RECT) {
    let mid = |full: u32, part: f64| { let p = (part / 2.0).round() as i32 * 2; let p = p.min(full as i32); let a = (full as i32 - p) / 2; (a, a + p) };
    let r = |(l, x): (i32, i32), (t, b): (i32, i32)| RECT { left: l, top: t, right: x, bottom: b };
    let (ia, oa) = (iw as f64 * par / ih as f64, ow as f64 / oh as f64);
    let all = |w: u32, h: u32| r((0, w as i32), (0, h as i32));
    if (ia / oa - 1.0).abs() < 0.015 { return (all(iw, ih), all(ow, oh)); }
    if whole { return (all(iw, ih), if ia > oa { r((0, ow as i32), mid(oh, ow as f64 / ia)) } else { r(mid(ow, oh as f64 * ia), (0, oh as i32)) }); }
    (if ia > oa { r(mid(iw, ih as f64 * oa / par), (0, ih as i32)) } else { r((0, iw as i32), mid(ih, iw as f64 * par / oa)) }, all(ow, oh))
}
#[cfg(test)]
mod tests {
    use super::*;
    fn t(r: RECT) -> [i32; 4] { [r.left, r.top, r.right, r.bottom] }
    #[test] fn a_square_film_keeps_its_whole_picture_on_a_wide_channel() { let (s, d) = place(640, 480, 1920, 1080, 1.0, true); assert_eq!((t(s), t(d)), ([0, 0, 640, 480], [240, 0, 1680, 1080])); }
    #[test] fn a_very_wide_film_gets_bars_above_and_below() { let (s, d) = place(1920, 800, 1920, 1080, 1.0, true); assert_eq!((t(s), t(d)), ([0, 0, 1920, 800], [0, 140, 1920, 940])); }
    #[test] fn pixels_that_are_not_square_are_widened() { let (_, d) = place(720, 480, 1920, 1080, 8.0 / 9.0, true); assert_eq!(t(d), [240, 0, 1680, 1080]); }
    #[test] fn stage_still_fills_the_output() { let (s, d) = place(640, 480, 1920, 1080, 1.0, false); assert_eq!((t(s), t(d)), ([0, 60, 640, 420], [0, 0, 1920, 1080])); }
}

/// Converts decoder output (NV12 / P010, any size) to an output-size RGB picture on the card.
struct Converter { vctx: ID3D11VideoContext1, vproc: ID3D11VideoProcessor, venum: ID3D11VideoProcessorEnumerator, vdev: ID3D11VideoDevice }
impl Converter {
    unsafe fn new(gpu: &Gpu, iw: u32, ih: u32, ow: u32, oh: u32, par: f64, whole: bool) -> Result<Self> {
        let vdev: ID3D11VideoDevice = gpu.device.cast()?;
        let r = DXGI_RATIONAL { Numerator: 60, Denominator: 1 };
        let d = D3D11_VIDEO_PROCESSOR_CONTENT_DESC { InputFrameFormat: D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE, InputFrameRate: r, InputWidth: iw, InputHeight: ih, OutputFrameRate: r, OutputWidth: ow, OutputHeight: oh, Usage: D3D11_VIDEO_USAGE_OPTIMAL_QUALITY };
        let venum = vdev.CreateVideoProcessorEnumerator(&d)?;
        let vproc = vdev.CreateVideoProcessor(&venum, 0)?;
        let vctx: ID3D11VideoContext1 = gpu.ctx.cast()?;
        let (src, dst) = place(iw, ih, ow, oh, par, whole);
        vctx.VideoProcessorSetStreamSourceRect(&vproc, 0, BOOL(1), Some(&src));
        vctx.VideoProcessorSetStreamDestRect(&vproc, 0, BOOL(1), Some(&dst));
        let black = D3D11_VIDEO_COLOR { Anonymous: D3D11_VIDEO_COLOR_0 { RGBA: D3D11_VIDEO_COLOR_RGBA { R: 0.0, G: 0.0, B: 0.0, A: 1.0 } } };
        vctx.VideoProcessorSetOutputBackgroundColor(&vproc, BOOL(0), &black);
        vctx.VideoProcessorSetStreamFrameFormat(&vproc, 0, D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE);
        // The driver's own "enhancements" would change the picture the operator approved.
        vctx.VideoProcessorSetStreamAutoProcessingMode(&vproc, 0, BOOL(0));
        let cs = if ih < 720 { DXGI_COLOR_SPACE_YCBCR_STUDIO_G22_LEFT_P601 } else { DXGI_COLOR_SPACE_YCBCR_STUDIO_G22_LEFT_P709 };
        vctx.VideoProcessorSetStreamColorSpace1(&vproc, 0, cs);
        vctx.VideoProcessorSetOutputColorSpace1(&vproc, DXGI_COLOR_SPACE_RGB_FULL_G22_NONE_P709);
        Ok(Self { vctx, vproc, venum, vdev })
    }
    unsafe fn picture(&self, gpu: &Gpu, out: &Gpu, w: u32, h: u32) -> Result<Picture> {
        let Surface { tex, srv } = gpu.surface(out, w, h)?;
        let od = D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC { ViewDimension: D3D11_VPOV_DIMENSION_TEXTURE2D, ..Default::default() };
        let mut view = None; self.vdev.CreateVideoProcessorOutputView(&tex, &self.venum, &od, Some(&mut view))?;
        Ok(Picture { srv, tex, view: view.unwrap() })
    }
    unsafe fn run(&self, tex: &ID3D11Texture2D, slice: u32, out: &Picture) -> Result<()> {
        let mut id = D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC { FourCC: 0, ViewDimension: D3D11_VPIV_DIMENSION_TEXTURE2D, ..Default::default() };
        id.Anonymous.Texture2D = D3D11_TEX2D_VPIV { MipSlice: 0, ArraySlice: slice };
        let mut iv = None; self.vdev.CreateVideoProcessorInputView(tex, &self.venum, &id, Some(&mut iv))?;
        let mut st = D3D11_VIDEO_PROCESSOR_STREAM { Enable: BOOL(1), pInputSurface: std::mem::ManuallyDrop::new(iv), ..Default::default() };
        let r = self.vctx.VideoProcessorBlt(&self.vproc, &out.view, 0, std::slice::from_ref(&st));
        std::mem::ManuallyDrop::drop(&mut st.pInputSurface);
        r
    }
}

/// Test only: every decoder stops answering, as a failing disk or driver would.
pub static HANG: AtomicBool = AtomicBool::new(false);
const VIDEO: u32 = MF_SOURCE_READER_FIRST_VIDEO_STREAM.0 as u32;

unsafe fn decode(out: &Gpu, path: &str, w: u32, h: u32, start: f64, s: &(Mutex<State>, Condvar), stop: &AtomicBool, looping: &AtomicBool, tm: &Timing) -> Result<()> {
    let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    let gpu = out.lend()?;
    let r = decode_on(&gpu, out, path, w, h, start, s, stop, looping, tm);
    // Its pictures are free again: nothing shows a clip that has been let go (see retire in engine.rs).
    { let mut g = s.0.lk(); let g = &mut *g; let mut keep = gpu.surfaces.lk();
      for p in g.ready.drain(..).map(|t| t.pic).chain(g.free.drain(..)) { if keep.len() < WAITING { keep.push(Surface { tex: p.tex, srv: p.srv }); } } }
    // One that failed may be a device the card has reset: not worth keeping.
    if r.is_ok() { let mut idle = out.idle.lk(); if idle.len() < 4 { idle.push(gpu); } }
    r
}

unsafe fn decode_on(gpu: &Gpu, out: &Gpu, path: &str, w: u32, h: u32, start: f64, s: &(Mutex<State>, Condvar), stop: &AtomicBool, looping: &AtomicBool, tm: &Timing) -> Result<()> {
    let (mut token, mut mgr) = (0, None); MFCreateDXGIDeviceManager(&mut token, &mut mgr)?; let manager = mgr.unwrap(); manager.ResetDevice(&gpu.device, token)?;
    let mut finished = None; gpu.device.CreateQuery(&D3D11_QUERY_DESC { Query: D3D11_QUERY_EVENT, MiscFlags: 0 }, Some(&mut finished))?; let finished = finished.unwrap();
    let mut a = None; MFCreateAttributes(&mut a, 3)?; let a = a.unwrap();
    a.SetUnknown(&MF_SOURCE_READER_D3D_MANAGER, &manager)?;
    a.SetUINT32(&MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, 1)?;
    let rd = MFCreateSourceReaderFromURL(&HSTRING::from(path), &a)?;
    rd.SetStreamSelection(MF_SOURCE_READER_ALL_STREAMS.0 as u32, BOOL(0))?;
    rd.SetStreamSelection(VIDEO, BOOL(1))?;
    let native = rd.GetNativeMediaType(VIDEO, 0)?;
    let ten = native.GetGUID(&MF_MT_SUBTYPE)? == MFVideoFormat_HEVC && native.GetUINT32(&MF_MT_MPEG2_PROFILE).unwrap_or(0) == 2;
    let want = MFCreateMediaType()?;
    want.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)?;
    want.SetGUID(&MF_MT_SUBTYPE, if ten { &MFVideoFormat_P010 } else { &MFVideoFormat_NV12 })?;
    rd.SetCurrentMediaType(VIDEO, None, &want)?;
    let cur = rd.GetCurrentMediaType(VIDEO)?;
    let pair = |v: u64| ((v >> 32) as u32, v as u32);
    let (sw, sh) = pair(cur.GetUINT64(&MF_MT_FRAME_SIZE)?);
    // Decoders work in blocks (1088 lines for 1080): only the marked part is picture.
    let (mut iw, mut ih) = (sw, sh);
    let mut ap = MFVideoArea::default();
    let bytes = std::slice::from_raw_parts_mut(&mut ap as *mut _ as *mut u8, std::mem::size_of::<MFVideoArea>());
    if cur.GetBlob(&MF_MT_MINIMUM_DISPLAY_APERTURE, bytes, None).is_ok() && ap.Area.cx > 0 { iw = ap.Area.cx as u32; ih = ap.Area.cy as u32; }
    let (fnum, fden) = pair(cur.GetUINT64(&MF_MT_FRAME_RATE).unwrap_or((30u64 << 32) | 1));
    let fps = fnum as f64 / fden.max(1) as f64;
    let dv = rd.GetPresentationAttribute(MF_SOURCE_READER_MEDIASOURCE.0 as u32, &MF_PD_DURATION).ok();
    let duration = dv.and_then(|v| u64::try_from(&v).ok()).map_or(0.0, |v| v as f64 / 1e7);
    // Old films are often stored with pixels that are not square.
    let (pn, pd) = pair(cur.GetUINT64(&MF_MT_PIXEL_ASPECT_RATIO).unwrap_or((1u64 << 32) | 1));
    let par = if pn > 0 && pd > 0 { pn as f64 / pd as f64 } else { 1.0 };
    let conv = Converter::new(gpu, iw, ih, w, h, par, out.whole.load(Ordering::Relaxed))?;
    s.0.lk().info = Info { width: iw, height: ih, duration, fps, open: true, error: None };
    let (mut made, mut started, mut rested) = (0usize, false, false);
    // Each pass of a loop carries on in time from the last, so a loop is one endless clip.
    // Many files start a frame or two after zero; `first` takes that out, or every loop would hold on the join.
    let (mut pass, mut skip_to, mut end_of_pass, mut first) = (0.0f64, -1.0f64, 0.0f64, None::<f64>);
    // Where a clip really begins is only known from its first picture, so a late start reads that one first.
    // How much further into the file's own time the sound begins than the picture.
    let ahead = crate::mp4::starts(path).map_or(0.0, |(p, s)| s - p); let ahead = if ahead.abs() < 2.0 { ahead } else { 0.0 };
    if start > 0.0 { let mut ts = 0i64; let mut smp = None; let mut fl = 0u32; rd.ReadSample(VIDEO, 0, None, Some(&mut fl), Some(&mut ts), Some(&mut smp))?; let raw = ts as f64 / 1e7; first = Some(if raw < 0.5 { raw } else { 0.0 }); *tm.first.lk() = first.map(|f| f + ahead); let mut g = s.0.lk(); if g.seek.is_none() { g.seek = Some(start); } }
    while !stop.load(Ordering::Relaxed) {
        let (pic, gen) = {
            let mut g = s.0.lk();
            loop {
                // A waiting clip has its first picture up: the rest can come gently, the card is busy with the one on air.
                if !g.on_air && g.gen == 0 && started && g.seek.is_none() && !rested { rested = true; g = s.1.wait_timeout(g, std::time::Duration::from_millis(60)).unwrap_or_else(|e| e.into_inner()).0; continue; }
                // One at a time, and never while holding the lock: the output thread takes it every refresh.
                if made < if g.on_air { ON_AIR } else { WAITING } { drop(g); let p = conv.picture(gpu, out, w, h)?; made += 1; g = s.0.lk(); g.free.push_front(p); }
                if stop.load(Ordering::Relaxed) { return Ok(()); }
                if let Some(t) = g.seek.take() {
                    let t = t.max(0.0);
                    let local = if duration > 0.0 && looping.load(Ordering::Relaxed) { t % duration } else { t };
                    pass = t - local; skip_to = local;
                    drop(g);
                    rd.SetCurrentPosition(&windows::core::GUID::zeroed(), &PROPVARIANT::from(((local + first.unwrap_or(0.0)) * 1e7) as i64))?;
                    g = s.0.lk();
                    continue;
                }
                if !g.end && (g.free.len() > RESTING || made < WAITING) { break; }
                if made < if g.on_air { ON_AIR } else { WAITING } { continue; }
                g = s.1.wait(g).unwrap_or_else(|e| e.into_inner());
            }
            (g.free.pop_front().unwrap(), g.gen)
        };
        rested = false;
        while HANG.load(Ordering::Relaxed) && !stop.load(Ordering::Relaxed) { std::thread::sleep(std::time::Duration::from_millis(5)); }
        let (mut flags, mut ts, mut sample) = (0u32, 0i64, None);
        rd.ReadSample(VIDEO, 0, None, Some(&mut flags), Some(&mut ts), Some(&mut sample))?;
        let mut done = false;
        if let Some(sample) = &sample {
            let raw = ts as f64 / 1e7;
            if first.is_none() { first = Some(if raw < 0.5 { raw } else { 0.0 }); *tm.first.lk() = first.map(|f| f + ahead); }
            let pts = raw - first.unwrap();
            end_of_pass = pts + 1.0 / fps;
            if pts + 0.5 / fps >= skip_to {
                let buf: IMFDXGIBuffer = sample.GetBufferByIndex(0)?.cast()?;
                let mut tex: Option<ID3D11Texture2D> = None;
                buf.GetResource(&ID3D11Texture2D::IID, &mut tex as *mut _ as *mut _)?;
                conv.run(tex.as_ref().unwrap(), buf.GetSubresourceIndex()?, &pic)?;
                // Hand it over only once the card has finished it: the output is another device and will not wait.
                gpu.ctx.End(&finished); gpu.ctx.Flush();
                let mut ok = BOOL(0);
                for _ in 0..400 {
                    gpu.ctx.GetData(&finished, Some(&mut ok as *mut _ as *mut _), 4, 0)?;
                    if ok.as_bool() || stop.load(Ordering::Relaxed) { break; }
                    std::thread::sleep(std::time::Duration::from_micros(500));
                }
                let mut g = s.0.lk();
                if g.gen == gen { g.ready.push_back(Timed { pts: pass + pts, pic }); } else { g.free.push_front(pic); }
                skip_to = -1.0; done = true; started = true;
            } else { s.0.lk().free.push_front(pic); done = true; }
        } else { s.0.lk().free.push_front(pic); }
        if flags & MF_SOURCE_READERF_ENDOFSTREAM.0 as u32 != 0 {
            if looping.load(Ordering::Relaxed) {
                if end_of_pass <= 0.0 { return Err(windows::core::Error::from_hresult(MF_E_INVALIDMEDIATYPE)); } // no pictures at all: looping would spin
                *tm.pass.lk() = Some(end_of_pass); pass += end_of_pass; end_of_pass = 0.0; skip_to = -1.0;
                rd.SetCurrentPosition(&windows::core::GUID::zeroed(), &PROPVARIANT::from(0i64))?;
            } else { s.0.lk().end = true; }
        } else if !done && flags & MF_SOURCE_READERF_ERROR.0 as u32 != 0 { return Err(windows::core::Error::from_hresult(MF_E_INVALIDSTREAMNUMBER)); }
    }
    Ok(())
}
