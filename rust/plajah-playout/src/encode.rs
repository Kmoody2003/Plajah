//! Pictures and sound in, H.264 and AAC out. The graphics card does the pictures; a computer whose card cannot
//! falls back to Windows' own encoder. No picture ever depends on a later one, so what goes in comes out in order.
use crate::clip::Gpu;
use std::collections::VecDeque;
use windows::core::{Interface, Result, GUID, VARIANT};
use windows::Win32::Foundation::{BOOL, E_FAIL, LUID};
use windows::Win32::Graphics::{Direct3D11::*, Dxgi::{Common::*, IDXGIDevice}};
use windows::Win32::Media::MediaFoundation::*;
use windows::Win32::System::Com::{CoCreateInstance, CoTaskMemFree, CLSCTX_ALL};

/// One picture (or one block of 1024 samples), encoded. `n` is its number since the rundown began.
pub struct Au { pub n: i64, pub key: bool, pub data: Vec<u8> }

const POOL: usize = 12;
struct Nv12 { vctx: ID3D11VideoContext1, vproc: ID3D11VideoProcessor, venum: ID3D11VideoProcessorEnumerator, vdev: ID3D11VideoDevice, pool: Vec<(ID3D11Texture2D, ID3D11VideoProcessorOutputView)>, at: usize }
impl Nv12 {
    unsafe fn new(gpu: &Gpu, (iw, ih): (u32, u32), w: u32, h: u32) -> Result<Self> {
        let vdev: ID3D11VideoDevice = gpu.device.cast()?; let r = DXGI_RATIONAL { Numerator: 60, Denominator: 1 };
        let venum = vdev.CreateVideoProcessorEnumerator(&D3D11_VIDEO_PROCESSOR_CONTENT_DESC { InputFrameFormat: D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE, InputFrameRate: r, InputWidth: iw, InputHeight: ih, OutputFrameRate: r, OutputWidth: w, OutputHeight: h, Usage: D3D11_VIDEO_USAGE_OPTIMAL_QUALITY })?;
        let vproc = vdev.CreateVideoProcessor(&venum, 0)?; let vctx: ID3D11VideoContext1 = gpu.ctx.cast()?;
        vctx.VideoProcessorSetStreamFrameFormat(&vproc, 0, D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE); vctx.VideoProcessorSetStreamAutoProcessingMode(&vproc, 0, BOOL(0));
        vctx.VideoProcessorSetStreamColorSpace1(&vproc, 0, DXGI_COLOR_SPACE_RGB_FULL_G22_NONE_P709); vctx.VideoProcessorSetOutputColorSpace1(&vproc, DXGI_COLOR_SPACE_YCBCR_STUDIO_G22_LEFT_P709);
        let mut pool = vec![];
        for _ in 0..POOL {
            let d = D3D11_TEXTURE2D_DESC { Width: w, Height: h, MipLevels: 1, ArraySize: 1, Format: DXGI_FORMAT_NV12, SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 }, Usage: D3D11_USAGE_DEFAULT, BindFlags: D3D11_BIND_RENDER_TARGET.0 as u32, ..Default::default() };
            let mut t = None; gpu.device.CreateTexture2D(&d, None, Some(&mut t))?; let t = t.unwrap(); let mut v = None;
            vdev.CreateVideoProcessorOutputView(&t, &venum, &D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC { ViewDimension: D3D11_VPOV_DIMENSION_TEXTURE2D, ..Default::default() }, Some(&mut v))?; pool.push((t, v.unwrap()));
        }
        Ok(Self { vctx, vproc, venum, vdev, pool, at: 0 })
    }
    unsafe fn run(&mut self, rgb: &ID3D11Texture2D) -> Result<ID3D11Texture2D> {
        self.at = (self.at + 1) % POOL; let (tex, view) = &self.pool[self.at]; let mut iv = None;
        self.vdev.CreateVideoProcessorInputView(rgb, &self.venum, &D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC { FourCC: 0, ViewDimension: D3D11_VPIV_DIMENSION_TEXTURE2D, ..Default::default() }, Some(&mut iv))?;
        let mut st = D3D11_VIDEO_PROCESSOR_STREAM { Enable: BOOL(1), pInputSurface: std::mem::ManuallyDrop::new(iv), ..Default::default() };
        let r = self.vctx.VideoProcessorBlt(&self.vproc, view, 0, std::slice::from_ref(&st)); std::mem::ManuallyDrop::drop(&mut st.pInputSurface); r?; Ok(tex.clone())
    }
}

pub struct Video { mft: IMFTransform, api: ICodecAPI, events: Option<IMFMediaEventGenerator>, conv: Nv12, ctx: ID3D11DeviceContext, stage: Option<ID3D11Texture2D>, inside: VecDeque<i64>, need: u32, head: Vec<u8>, first: Option<i64>, rate: (i64, i64), size: (u32, u32), _mgr: IMFDXGIDeviceManager, pub name: String }
fn pair(a: u32, b: u32) -> u64 { (a as u64) << 32 | b as u64 }
impl Video {
    /// `from`: how big the pictures are that will be handed over.
    pub unsafe fn new(gpu: &Gpu, from: (u32, u32), (w, h): (u32, u32), rate: (i64, i64), kbps: u32, gop: i64) -> Result<Self> {
        MFStartup(MF_VERSION, MFSTARTUP_LITE)?; let mut last = windows::core::Error::from_hresult(E_FAIL);
        let luid: LUID = gpu.device.cast::<IDXGIDevice>()?.GetAdapter()?.GetDesc()?.AdapterLuid; let bytes = std::slice::from_raw_parts(&luid as *const _ as *const u8, 8);
        let mut a = None; MFCreateAttributes(&mut a, 1)?; let a = a.unwrap(); a.SetBlob(&MFT_ENUM_ADAPTER_LUID, bytes)?;
        let out = MFT_REGISTER_TYPE_INFO { guidMajorType: MFMediaType_Video, guidSubtype: MFVideoFormat_H264 };
        let soft = std::env::var("PLAYOUT_SOFT").is_ok(); // tests
        for hard in [true, false] {
            if hard && soft { continue; }
            let (mut list, mut n) = (std::ptr::null_mut(), 0u32); let flags = if hard { MFT_ENUM_FLAG_HARDWARE } else { MFT_ENUM_FLAG_SYNCMFT } | MFT_ENUM_FLAG_SORTANDFILTER;
            if (if hard { MFTEnum2(MFT_CATEGORY_VIDEO_ENCODER, flags, None, Some(&out), &a, &mut list, &mut n) } else { MFTEnumEx(MFT_CATEGORY_VIDEO_ENCODER, flags, None, Some(&out), &mut list, &mut n) }).is_err() || list.is_null() { continue; }
            let found: Vec<IMFActivate> = std::slice::from_raw_parts_mut(list, n as usize).iter_mut().filter_map(|x| x.take()).collect(); CoTaskMemFree(Some(list as _));
            for f in found {
                let mut p = windows::core::PWSTR::null(); let mut l = 0; let name = if f.GetAllocatedString(&MFT_FRIENDLY_NAME_Attribute, &mut p, &mut l).is_ok() { let s = p.to_string().unwrap_or_default(); CoTaskMemFree(Some(p.0 as _)); s } else { String::new() };
                match f.ActivateObject::<IMFTransform>().and_then(|m| Self::with(m, gpu, from, w, h, rate, kbps, gop, hard, name)) { Ok(v) => return Ok(v), Err(e) => { last = e; let _ = f.ShutdownObject(); } }
            }
        }
        Err(last)
    }
    #[allow(clippy::too_many_arguments)]
    unsafe fn with(mft: IMFTransform, gpu: &Gpu, from: (u32, u32), w: u32, h: u32, rate: (i64, i64), kbps: u32, gop: i64, hard: bool, name: String) -> Result<Self> {
        let at = mft.GetAttributes()?; let wait = at.GetUINT32(&MF_TRANSFORM_ASYNC).unwrap_or(0) == 1; if wait { at.SetUINT32(&MF_TRANSFORM_ASYNC_UNLOCK, 1)?; }
        let (mut token, mut mgr) = (0, None); MFCreateDXGIDeviceManager(&mut token, &mut mgr)?; let mgr = mgr.unwrap(); mgr.ResetDevice(&gpu.device, token)?;
        if hard { mft.ProcessMessage(MFT_MESSAGE_SET_D3D_MANAGER, mgr.as_raw() as usize)?; }
        let api: ICodecAPI = mft.cast()?; let set = |k: &GUID, v: u32| api.SetValue(k, &VARIANT::from(v));
        // An even stream, whatever is in it: what a channel is carried on has a fixed width.
        let _ = set(&CODECAPI_AVEncCommonRateControlMode, eAVEncCommonRateControlMode_CBR.0 as u32); let _ = set(&CODECAPI_AVEncCommonMeanBitRate, kbps * 1000); let _ = set(&CODECAPI_AVEncCommonMaxBitRate, kbps * 1000); let _ = set(&CODECAPI_AVEncCommonBufferSize, kbps * 1000);
        let _ = set(&CODECAPI_AVEncMPVGOPSize, gop as u32); let _ = set(&CODECAPI_AVEncMPVDefaultBPictureCount, 0);
        // Windows' own encoder listens to this only before it knows the picture.
        if !hard { let _ = api.SetValue(&CODECAPI_AVLowLatencyMode, &VARIANT::from(true)); }
        let o = MFCreateMediaType()?; o.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)?; o.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_H264)?; o.SetUINT32(&MF_MT_AVG_BITRATE, kbps * 1000)?;
        o.SetUINT64(&MF_MT_FRAME_SIZE, pair(w, h))?; o.SetUINT64(&MF_MT_FRAME_RATE, pair(rate.0 as u32, rate.1 as u32))?; o.SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, pair(1, 1))?; o.SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32)?;
        o.SetUINT32(&MF_MT_MPEG2_PROFILE, if hard { eAVEncH264VProfile_High.0 } else { eAVEncH264VProfile_Main.0 } as u32)?; o.SetUINT32(&MF_MT_MAX_KEYFRAME_SPACING, gop as u32)?;
        let colour = |t: &IMFMediaType| -> Result<()> { t.SetUINT32(&MF_MT_VIDEO_PRIMARIES, MFVideoPrimaries_BT709.0 as u32)?; t.SetUINT32(&MF_MT_TRANSFER_FUNCTION, MFVideoTransFunc_709.0 as u32)?; t.SetUINT32(&MF_MT_YUV_MATRIX, MFVideoTransferMatrix_BT709.0 as u32)?; t.SetUINT32(&MF_MT_VIDEO_NOMINAL_RANGE, MFNominalRange_16_235.0 as u32) };
        colour(&o)?; mft.SetOutputType(0, &o, 0)?;
        let i = MFCreateMediaType()?; i.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)?; i.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_NV12)?; i.SetUINT64(&MF_MT_FRAME_SIZE, pair(w, h))?; i.SetUINT64(&MF_MT_FRAME_RATE, pair(rate.0 as u32, rate.1 as u32))?; i.SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, pair(1, 1))?; i.SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32)?;
        colour(&i)?; mft.SetInputType(0, &i, 0)?;
        // Some take these only once they know the picture.
        let _ = set(&CODECAPI_AVEncMPVGOPSize, gop as u32); let _ = set(&CODECAPI_AVEncMPVDefaultBPictureCount, 0); let _ = api.SetValue(&CODECAPI_AVLowLatencyMode, &VARIANT::from(true));
        let events = if wait { Some(mft.cast()?) } else { None };
        let stage = if hard { None } else { let d = D3D11_TEXTURE2D_DESC { Width: w, Height: h, MipLevels: 1, ArraySize: 1, Format: DXGI_FORMAT_NV12, SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 }, Usage: D3D11_USAGE_STAGING, CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32, ..Default::default() }; let mut t = None; gpu.device.CreateTexture2D(&d, None, Some(&mut t))?; t };
        mft.ProcessMessage(MFT_MESSAGE_NOTIFY_BEGIN_STREAMING, 0)?; mft.ProcessMessage(MFT_MESSAGE_NOTIFY_START_OF_STREAM, 0)?;
        let mut me = Self { mft, api, events, conv: Nv12::new(gpu, from, w, h)?, ctx: gpu.ctx.clone(), stage, inside: VecDeque::new(), need: 0, head: vec![], first: None, rate, size: (w, h), _mgr: mgr, name }; me.headers(); Ok(me)
    }
    unsafe fn headers(&mut self) { if let Ok(t) = self.mft.GetOutputCurrentType(0) { if let Ok(n) = t.GetBlobSize(&MF_MT_MPEG_SEQUENCE_HEADER) { let mut b = vec![0u8; n as usize]; if t.GetBlob(&MF_MT_MPEG_SEQUENCE_HEADER, &mut b, None).is_ok() { self.head = b; } } } }
    /// Hand over a picture. Anything that is finished is added to `out`.
    pub unsafe fn put(&mut self, rgb: &ID3D11Texture2D, n: i64, key: bool, out: &mut Vec<Au>) -> Result<()> {
        let from = crate::engine::now(); // A picture on the card is used again after a while, a copied one never is: Windows' own encoder may keep as many as it likes.
        let most = if self.stage.is_some() { 90 } else { POOL - 2 };
        while self.events.is_some() && self.need == 0 || self.inside.len() >= most { self.drain(out)?; if self.events.is_some() && self.need > 0 && self.inside.len() < most { break; } if crate::engine::now() - from > 1.5 { return Err(windows::core::Error::new(E_FAIL, "the encoder stopped answering")); } std::thread::sleep(std::time::Duration::from_micros(500)); }
        let tex = self.conv.run(rgb)?; if key { let _ = self.api.SetValue(&CODECAPI_AVEncVideoForceKeyFrame, &VARIANT::from(1u32)); }
        let buf = match &self.stage {
            None => { let b = MFCreateDXGISurfaceBuffer(&ID3D11Texture2D::IID, &tex, 0, BOOL(0))?; b.SetCurrentLength(b.cast::<IMF2DBuffer>()?.GetContiguousLength()?)?; b }
            Some(s) => {
                self.ctx.CopyResource(s, &tex); let (w, h) = (self.size.0 as usize, self.size.1 as usize); let b = MFCreateMemoryBuffer((w * h * 3 / 2) as u32)?; let mut p = std::ptr::null_mut(); b.Lock(&mut p, None, None)?; let mut m = D3D11_MAPPED_SUBRESOURCE::default(); self.ctx.Map(s, 0, D3D11_MAP_READ, 0, Some(&mut m))?;
                for y in 0..h * 3 / 2 { std::ptr::copy_nonoverlapping((m.pData as *const u8).add(y * m.RowPitch as usize), p.add(y * w), w); } self.ctx.Unmap(s, 0); b.Unlock()?; b.SetCurrentLength((w * h * 3 / 2) as u32)?; b
            }
        };
        let s = MFCreateSample()?; s.AddBuffer(&buf)?; let first = *self.first.get_or_insert(n); let at = |k: i64| ((k - first) as i128 * 10_000_000 * self.rate.1 as i128 / self.rate.0 as i128) as i64; s.SetSampleTime(at(n))?; s.SetSampleDuration(at(n + 1) - at(n))?;
        self.mft.ProcessInput(0, &s, 0)?; self.need = self.need.saturating_sub(1); self.inside.push_back(n); self.drain(out)
    }
    /// Collect what is finished, without waiting.
    pub unsafe fn drain(&mut self, out: &mut Vec<Au>) -> Result<()> {
        if let Some(ev) = self.events.clone() {
            loop {
                let e = match ev.GetEvent(MF_EVENT_FLAG_NO_WAIT) { Ok(e) => e, Err(e) if e.code() == MF_E_NO_EVENTS_AVAILABLE => return Ok(()), Err(e) => return Err(e) }; e.GetStatus()?.ok()?;
                match MF_EVENT_TYPE(e.GetType()? as i32) { t if t == METransformNeedInput => self.need += 1, t if t == METransformHaveOutput => { self.take(out)?; } _ => {} }
            }
        }
        while self.take(out)? {} Ok(())
    }
    unsafe fn take(&mut self, out: &mut Vec<Au>) -> Result<bool> {
        let Some(s) = pull(&self.mft)? else { self.headers(); return Ok(false) }; let Some(n) = self.inside.pop_front() else { return Ok(false) };
        let b = bytes(&s)?; let key = nals(&b).any(|t| t == 5); let mut data = Vec::with_capacity(b.len() + 64);
        // What a receiver needs to start here: where a picture begins, and with a key picture, how to read the rest.
        if !nals(&b).any(|t| t == 9) { data.extend([0, 0, 0, 1, 9, 0xF0]); }
        if key && !nals(&b).any(|t| t == 7) { data.extend(&self.head); } data.extend(b); out.push(Au { n, key, data }); Ok(true)
    }
}
impl Drop for Video { fn drop(&mut self) { unsafe { let _ = self.mft.ProcessMessage(MFT_MESSAGE_NOTIFY_END_OF_STREAM, 0); if let Ok(s) = self.mft.cast::<IMFShutdown>() { let _ = s.Shutdown(); } } } }

/// None: nothing finished yet, or the encoder changed how it describes its output.
unsafe fn pull(m: &IMFTransform) -> Result<Option<IMFSample>> {
    let i = m.GetOutputStreamInfo(0)?; let own = i.dwFlags & (MFT_OUTPUT_STREAM_PROVIDES_SAMPLES.0 | MFT_OUTPUT_STREAM_CAN_PROVIDE_SAMPLES.0) as u32 != 0;
    let s = if own { None } else { let s = MFCreateSample()?; s.AddBuffer(&MFCreateMemoryBuffer(i.cbSize.max(1 << 21))?)?; Some(s) };
    let mut b = [MFT_OUTPUT_DATA_BUFFER { dwStreamID: 0, pSample: std::mem::ManuallyDrop::new(s), dwStatus: 0, pEvents: std::mem::ManuallyDrop::new(None) }]; let mut st = 0;
    let r = m.ProcessOutput(0, &mut b, &mut st); let s = std::mem::ManuallyDrop::take(&mut b[0].pSample); std::mem::ManuallyDrop::drop(&mut b[0].pEvents);
    match r { Ok(()) => Ok(s), Err(e) if e.code() == MF_E_TRANSFORM_NEED_MORE_INPUT => Ok(None), Err(e) if e.code() == MF_E_TRANSFORM_STREAM_CHANGE => { let t = m.GetOutputAvailableType(0, 0)?; m.SetOutputType(0, &t, 0)?; Ok(None) } Err(e) => Err(e) }
}
unsafe fn bytes(s: &IMFSample) -> Result<Vec<u8>> { let b = s.ConvertToContiguousBuffer()?; let (mut p, mut n) = (std::ptr::null_mut(), 0u32); b.Lock(&mut p, None, Some(&mut n))?; let v = std::slice::from_raw_parts(p, n as usize).to_vec(); b.Unlock()?; Ok(v) }
/// The kinds of piece in one encoded picture: 5 is a key picture, 7 the header it needs, 9 the mark between pictures.
pub fn nals(b: &[u8]) -> impl Iterator<Item = u8> + '_ { b.windows(4).filter(|w| w[0] == 0 && w[1] == 0 && w[2] == 1).map(|w| w[3] & 31) }

/// The encoder takes sound in blocks of this many samples. Block `n` in is block `n` out: it adds nothing in front (measured).
pub const BLOCK: usize = 1024;
pub struct Sound { mft: IMFTransform, n: VecDeque<i64>, first: Option<i64> }
impl Sound {
    pub unsafe fn new(kbps: u32) -> Result<Self> {
        MFStartup(MF_VERSION, MFSTARTUP_LITE)?; let mft: IMFTransform = CoCreateInstance(&AACMFTEncoder, None, CLSCTX_ALL)?;
        let t = |sub: &GUID| -> Result<IMFMediaType> { let t = MFCreateMediaType()?; t.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio)?; t.SetGUID(&MF_MT_SUBTYPE, sub)?; t.SetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE, 16)?; t.SetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND, 48000)?; t.SetUINT32(&MF_MT_AUDIO_NUM_CHANNELS, 2)?; Ok(t) };
        let i = t(&MFAudioFormat_PCM)?; i.SetUINT32(&MF_MT_AUDIO_BLOCK_ALIGNMENT, 4)?; i.SetUINT32(&MF_MT_AUDIO_AVG_BYTES_PER_SECOND, 192_000)?; mft.SetInputType(0, &i, 0)?;
        let o = t(&MFAudioFormat_AAC)?; let per = [12000, 16000, 20000, 24000].into_iter().min_by_key(|x: &u32| (*x * 8).abs_diff(kbps * 1000)).unwrap(); o.SetUINT32(&MF_MT_AUDIO_AVG_BYTES_PER_SECOND, per)?; o.SetUINT32(&MF_MT_AAC_PAYLOAD_TYPE, 1)?; mft.SetOutputType(0, &o, 0)?;
        mft.ProcessMessage(MFT_MESSAGE_NOTIFY_BEGIN_STREAMING, 0)?; mft.ProcessMessage(MFT_MESSAGE_NOTIFY_START_OF_STREAM, 0)?; Ok(Self { mft, n: VecDeque::new(), first: None })
    }
    pub unsafe fn put(&mut self, b: &[[f32; 2]], n: i64, out: &mut Vec<Au>) -> Result<()> {
        let buf = MFCreateMemoryBuffer((b.len() * 4) as u32)?; let mut p = std::ptr::null_mut(); buf.Lock(&mut p, None, None)?; let q = p as *mut i16; for (i, v) in b.iter().flatten().enumerate() { q.add(i).write((v * 32767.0).round().clamp(-32768.0, 32767.0) as i16); } buf.Unlock()?; buf.SetCurrentLength((b.len() * 4) as u32)?;
        let first = *self.first.get_or_insert(n); let at = |k: i64| (k - first) * BLOCK as i64 * 10_000_000 / 48000;
        let s = MFCreateSample()?; s.AddBuffer(&buf)?; s.SetSampleTime(at(n))?; s.SetSampleDuration(at(n + 1) - at(n))?; self.mft.ProcessInput(0, &s, 0)?; self.n.push_back(n);
        while let Some(s) = pull(&self.mft)? { if let Some(n) = self.n.pop_front() { out.push(Au { n, key: true, data: bytes(&s)? }); } } Ok(())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    /// ADTS=<file> cargo test click -- --ignored: a click at sample 20480 (block 20), for measuring what the encoder adds in front.
    #[test] #[ignore] fn click() { unsafe {
        let _ = windows::Win32::System::Com::CoInitializeEx(None, windows::Win32::System::Com::COINIT_MULTITHREADED); let mut s = Sound::new(192).unwrap(); let mut out = vec![]; let mut f = vec![];
        for k in 0..60i64 { let b: Vec<[f32; 2]> = (0..BLOCK as i64).map(|i| { let t = k * BLOCK as i64 + i - 20480; [if (0..480).contains(&t) { (t as f32 * 0.4).sin() * 0.8 } else { 0.0 }; 2] }).collect(); s.put(&b, k, &mut out).unwrap(); if k < 5 { println!("after block {k}: {} out", out.len()); } }
        println!("first label {}", out[0].n); for a in &out { f.extend(&a.data); } std::fs::write(std::env::var("ADTS").unwrap(), f).unwrap();
    } }
}
