//! The output: one thread that wakes on every refresh of the display and puts up the right picture.
use crate::{shared::{PIC_H, PIC_W}, sound::{self, Meter, Want}, Lk, clip::{Clip, Gpu, Info}, clock::{MediaClock, Refresh}};
use std::sync::{atomic::{AtomicBool, Ordering}, Arc, Mutex};
use windows::core::{s, Interface, Result, PCSTR};
use windows::Win32::Foundation::{CloseHandle, BOOL, HANDLE, HWND};
use windows::Win32::Graphics::{Direct3D::{Fxc::D3DCompile, *}, Direct3D11::*, Dwm::*, Dxgi::{Common::*, *}};
use windows::Win32::Media::MediaFoundation::*;
use windows::Win32::System::{Com::{CoInitializeEx, COINIT_MULTITHREADED}, Performance::*, Threading::*};

const SHADER: &str = "Texture2D a:register(t0); Texture2D b:register(t1); cbuffer C:register(b0){float ka;float kb;float slate;float pad;};
struct V{float4 p:SV_Position;}; V vs(uint i:SV_VertexID){V o;o.p=float4(i==1?3:-1,i==2?-3:1,0,1);return o;}
float4 ps(V v):SV_Target{int3 c=int3(v.p.xy,0);return float4(a.Load(c).rgb*ka+b.Load(c).rgb*kb+float3(.02,.05,.16)*slate,1);}
float4 mini(V v):SV_Target{uint w,h,x,y;a.GetDimensions(w,h);b.GetDimensions(x,y);float2 k=float2(max(w,x),max(h,y))/float2(480,270);float3 s=0;[loop]for(uint i=0;i<16;i++){int3 c=int3((floor(v.p.xy)+(float2(i%4,i/4)+.5)/4)*k,0);s+=a.Load(c).rgb*ka+b.Load(c).rgb*kb;}return float4(s/16+float3(.02,.05,.16)*slate,1);}";

/// A small copy of what goes out, for whoever is watching the channel from a desk. Off unless asked for, made by
/// the card, and fetched a refresh or more later: the output never waits for it.
#[derive(Default)]
pub struct Tap { pub on: AtomicBool, pub fresh: AtomicBool, pub pic: Mutex<Vec<u8>> }
const TAP_EVERY: f64 = 1.0 / 15.0;
struct Mini { ps: ID3D11PixelShader, tex: ID3D11Texture2D, rtv: ID3D11RenderTargetView, out: ID3D11Texture2D, asked: bool, last: f64 }
impl Mini {
    unsafe fn new(dev: &ID3D11Device) -> Result<Self> {
        let mut ps = None; dev.CreatePixelShader(&compile(s!("mini"), s!("ps_5_0"))?, None, Some(&mut ps))?;
        let d = D3D11_TEXTURE2D_DESC { Width: PIC_W, Height: PIC_H, MipLevels: 1, ArraySize: 1, Format: DXGI_FORMAT_R8G8B8A8_UNORM, SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 }, Usage: D3D11_USAGE_DEFAULT, BindFlags: D3D11_BIND_RENDER_TARGET.0 as u32, ..Default::default() };
        let (mut tex, mut out, mut rtv) = (None, None, None); dev.CreateTexture2D(&d, None, Some(&mut tex))?;
        dev.CreateTexture2D(&D3D11_TEXTURE2D_DESC { Usage: D3D11_USAGE_STAGING, BindFlags: 0, CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32, ..d }, None, Some(&mut out))?;
        dev.CreateRenderTargetView(tex.as_ref().unwrap(), None, Some(&mut rtv))?;
        Ok(Self { ps: ps.unwrap(), tex: tex.unwrap(), rtv: rtv.unwrap(), out: out.unwrap(), asked: false, last: 0.0 })
    }
    /// Fetch the last one if the card has finished it.
    unsafe fn fetch(&mut self, ctx: &ID3D11DeviceContext, tap: &Tap) {
        let mut m = D3D11_MAPPED_SUBRESOURCE::default();
        if !self.asked || ctx.Map(&self.out, 0, D3D11_MAP_READ, D3D11_MAP_FLAG_DO_NOT_WAIT.0 as u32, Some(&mut m)).is_err() { return; }
        if let Ok(mut p) = tap.pic.try_lock() { let row = PIC_W as usize * 4; p.resize(row * PIC_H as usize, 0); for y in 0..PIC_H as usize { std::ptr::copy_nonoverlapping((m.pData as *const u8).add(y * m.RowPitch as usize), p.as_mut_ptr().add(y * row), row); } tap.fresh.store(true, Ordering::Release); }
        ctx.Unmap(&self.out, 0); self.asked = false;
    }
}

pub fn now() -> f64 { unsafe { let (mut c, mut f) = (0, 0); let _ = QueryPerformanceCounter(&mut c); let _ = QueryPerformanceFrequency(&mut f); c as f64 / f as f64 } }

#[derive(Default, Clone, Debug)]
pub struct Stats {
    /// Refreshes the engine drew for, and refreshes it slept through.
    pub refreshes: u64, pub missed: u64,
    /// Pictures of the clip put up, passed over unseen, and moments the next one was not decoded yet.
    pub shown: u64, pub skipped: u64, pub starved: u64,
    /// From the display itself: presents that reached a refresh, and refreshes that passed between them.
    pub presented: u64, pub display_refreshes: u64, pub stats_ok: bool,
    /// The card was reset or unplugged: nothing more will be drawn, and the page has to take over.
    pub dead: bool,
    pub hz: f64, pub longest_ms: f64,
    /// Longest each part of one refresh took: waiting for the display, for the board, drawing, presenting (ms).
    pub worst: [f64; 4], pub buffered: usize,
}

pub struct Deck { pub id: String, pub clip: Clip, pub clock: MediaClock, pub cue: bool, /// How loud its sound is played.
    pub level: f32, pub path: String, /// Since when it has had no next picture (0 = it has).
    pub starved_at: f64 }
struct Takes { id: Option<String>, at: f64, secs: f64 }
struct Fade { from: Option<Deck>, start: f64, secs: f64 }
#[derive(Default)]
struct Board { decks: Vec<Deck>, air: Option<Deck>, fade: Option<Fade>, stats: Stats, retired: Vec<Deck>, last_t: f64, takes: Option<Takes>, slate: bool, /// Time is whatever the last picture was drawn for (the feed), not the clock on the wall (a screen).
    told: bool }
impl Board {
    fn t(&self) -> f64 { if self.told { self.last_t } else { self.last_t.max(now() - 0.1) } }
    /// Bring everything to the moment `t`. Returns how much of the clip on air shows: less than 1 in a dissolve.
    fn to(&mut self, t: f64, period: f64, old: &mut Vec<Deck>) -> f32 {
        self.last_t = t;
        if self.takes.as_ref().is_some_and(|k| t >= k.at - period * 0.5) {
            let k = self.takes.take().unwrap(); let i = self.decks.iter().position(|d| Some(&d.id) == k.id.as_ref());
            if i.is_some() || k.id.is_none() {
                let mut next = i.map(|i| self.decks.remove(i)); if let Some(d) = &mut next { d.clip.on_air(); /* two encoders that joined at different moments must still agree on every picture */ d.clock.exact = self.told; d.clock.play(if self.told { k.at } else { t }); }
                let prev = std::mem::replace(&mut self.air, next);
                if let Some(f) = self.fade.take().and_then(|f| f.from) { old.push(f); }
                if k.secs > 0.0 { self.fade = Some(Fade { from: prev, start: t, secs: k.secs }); } else if let Some(p) = prev { old.push(p); }
            }
        }
        for d in self.decks.iter_mut().filter(|d| d.clip.current.is_none()) { d.clip.advance(d.clock.at(t)); }
        if let Some(f) = self.fade.as_mut().and_then(|f| f.from.as_mut()) { step(f, t, period, None); }
        if let Some(a) = self.air.as_mut() { step(a, t, period, Some(&mut self.stats)); self.stats.buffered = a.clip.buffered(); }
        let mut k = 1.0f32;
        if let Some(f) = &self.fade { let x = ((t - f.start) / f.secs).clamp(0.0, 1.0) as f32; k = x; if x >= 1.0 { if let Some(d) = self.fade.take().unwrap().from { old.push(d); } } }
        k
    }
    /// The clips to be heard at `t`, and how loud.
    fn heard(&self, t: f64) -> Vec<Want> {
        let k = self.fade.as_ref().map_or(1.0, |f| ((t - f.start) / f.secs).clamp(0.0, 1.0)) as f32 * std::f32::consts::FRAC_PI_2;
        let on = |d: &Deck, g: f32| d.clip.sound.as_ref().map(|a| Want { track: a.clone(), pos: d.clock.at(t), rate: d.clock.rate, gain: if d.clock.playing && !d.cue && d.clock.at(t) >= 0.0 { g * d.level } else { 0.0 } });
        [self.air.as_ref().and_then(|d| on(d, k.sin())), self.fade.as_ref().and_then(|f| f.from.as_ref()).and_then(|d| on(d, k.cos()))].into_iter().flatten().collect()
    }
}

pub struct Engine { pub gpu: Arc<Gpu>, pub chain: Option<IDXGISwapChain2>, board: Arc<Mutex<Board>>, still: Option<Mutex<Still>>, stop: Arc<AtomicBool>, thread: Option<std::thread::JoinHandle<()>>, w: u32, h: u32, pub card: String, pub meter: Arc<Meter>, pub tap: Arc<Tap>, voice: Mutex<Option<std::thread::JoinHandle<()>>> }
unsafe impl Send for Engine {}
unsafe impl Sync for Engine {}
unsafe impl Send for Board {}

/// Where a screenless output draws.
struct Still { draw: Draw, tex: ID3D11Texture2D, rtv: ID3D11RenderTargetView, mini: Option<Mini> }
unsafe impl Send for Still {}
struct Draw { vs: ID3D11VertexShader, ps: ID3D11PixelShader, cb: ID3D11Buffer }

impl Engine {
    /// `hwnd` null: a surface for a composition tree. Otherwise it draws straight into that window.
    /// `at`: a desktop point on the display it will be shown on. `hz`: that display's refresh, 0 = ask Windows.
    pub fn new(hwnd: Option<HWND>, w: u32, h: u32, at: (i32, i32), hz: f64) -> Result<Self> { unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        MFStartup(MF_VERSION, MFSTARTUP_LITE)?;
        // The card that drives the display, unless one is named for testing: another would have to copy
        // every frame across.
        let named = std::env::var("PLAYOUT_ADAPTER").ok().and_then(|v| v.parse::<u32>().ok()).and_then(|i| CreateDXGIFactory1::<IDXGIFactory1>().ok()?.EnumAdapters1(i).ok()?.cast::<IDXGIAdapter>().ok()).or_else(|| card_at(at));
        let gpu = Arc::new(Gpu::on(named.as_ref())?); let device = gpu.device.clone();
        let dx: IDXGIDevice = device.cast()?; let _ = dx.SetGPUThreadPriority(7);
        let adapter = dx.GetAdapter()?; let name = adapter.GetDesc()?.Description; let card = String::from_utf16_lossy(&name[..name.iter().position(|&c| c == 0).unwrap_or(name.len())]);
        let factory: IDXGIFactory2 = adapter.GetParent()?;
        let d = DXGI_SWAP_CHAIN_DESC1 { Width: w, Height: h, Format: DXGI_FORMAT_B8G8R8A8_UNORM, SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 }, BufferUsage: DXGI_USAGE_RENDER_TARGET_OUTPUT, BufferCount: 3, Scaling: DXGI_SCALING_STRETCH, SwapEffect: DXGI_SWAP_EFFECT_FLIP_DISCARD, AlphaMode: DXGI_ALPHA_MODE_IGNORE, Flags: DXGI_SWAP_CHAIN_FLAG_FRAME_LATENCY_WAITABLE_OBJECT.0 as u32, ..Default::default() };
        let c1 = match hwnd { Some(hw) => factory.CreateSwapChainForHwnd(&device, hw, &d, None, None)?, None => factory.CreateSwapChainForComposition(&device, &d, None)? };
        let chain: IDXGISwapChain2 = c1.cast()?;
        // Two pictures in hand: with one, a single slow conversion on the card cost a refresh (4K60: 50 a second, not 60).
        chain.SetMaximumFrameLatency(std::env::var("PLAYOUT_QUEUE").ok().and_then(|v| v.parse().ok()).unwrap_or(2))?;
        let draw = Draw::new(&device)?;
        let tap = Arc::new(Tap::default()); let (board, stop) = (Arc::new(Mutex::new(Board::default())), Arc::new(AtomicBool::new(false)));
        let watch = board.clone(); let run = Loop { gpu: gpu.clone(), chain: chain.clone(), board: board.clone(), stop: stop.clone(), draw, tap: tap.clone(), mini: std::cell::RefCell::new(Mini::new(&device).ok()), w, h, period: if hz > 10.0 { 1.0 / hz } else { Loop::period() } };
        { let g = gpu.clone(); std::thread::spawn(move || g.stock(3, w, h)); }
        let thread = std::thread::Builder::new().name("playout-output".into()).spawn(move || {
            let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| run.run()));
            // It only ever returns early because something broke. Say so: whoever owns this builds a new one.
            watch.lk().stats.dead = true;
        }).ok();
        Ok(Self { gpu, chain: Some(chain), board, still: None, stop, thread, w, h, card, meter: Arc::new(Meter::default()), tap, voice: Mutex::new(None) })
    } }
    /// An output without a screen: nothing is drawn until `picture` asks for the picture of a given moment. Whoever
    /// asks is the clock. `at`: a desktop point on the display whose card does the work.
    pub fn told(w: u32, h: u32, at: (i32, i32)) -> Result<Self> { unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED); MFStartup(MF_VERSION, MFSTARTUP_LITE)?;
        let named = std::env::var("PLAYOUT_ADAPTER").ok().and_then(|v| v.parse::<u32>().ok()).and_then(|i| CreateDXGIFactory1::<IDXGIFactory1>().ok()?.EnumAdapters1(i).ok()?.cast::<IDXGIAdapter>().ok()).or_else(|| card_at(at));
        let gpu = Arc::new(Gpu::on(named.as_ref())?); let dev = gpu.device.clone(); let dx: IDXGIDevice = dev.cast()?; let name = dx.GetAdapter()?.GetDesc()?.Description; let card = String::from_utf16_lossy(&name[..name.iter().position(|&c| c == 0).unwrap_or(name.len())]);
        let d = D3D11_TEXTURE2D_DESC { Width: w, Height: h, MipLevels: 1, ArraySize: 1, Format: DXGI_FORMAT_B8G8R8A8_UNORM, SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 }, Usage: D3D11_USAGE_DEFAULT, BindFlags: (D3D11_BIND_RENDER_TARGET.0 | D3D11_BIND_SHADER_RESOURCE.0) as u32, ..Default::default() };
        let (mut tex, mut rtv) = (None, None); dev.CreateTexture2D(&d, None, Some(&mut tex))?; dev.CreateRenderTargetView(tex.as_ref().unwrap(), None, Some(&mut rtv))?;
        let still = Still { draw: Draw::new(&dev)?, tex: tex.unwrap(), rtv: rtv.unwrap(), mini: Mini::new(&dev).ok() };
        let g = gpu.clone(); std::thread::spawn(move || g.stock(3, w, h));
        let meter = Arc::new(Meter::default()); meter.on.store(true, Ordering::Relaxed);
        Ok(Self { gpu, chain: None, board: Arc::new(Mutex::new(Board { told: true, ..Default::default() })), still: Some(Mutex::new(still)), stop: Arc::new(AtomicBool::new(false)), thread: None, w, h, card, meter, tap: Arc::new(Tap::default()), voice: Mutex::new(None) })
    } }
    /// Draw the picture for the moment `t`, waiting up to `patience` seconds for one that is still being decoded: this
    /// output has time to spare, so it need never repeat a picture because a disk was slow for a moment.
    pub fn picture(&self, t: f64, period: f64, patience: f64) -> Result<ID3D11Texture2D> { unsafe {
        let mut st = self.still.as_ref().ok_or_else(|| windows::core::Error::from_hresult(DXGI_ERROR_INVALID_CALL))?.lk(); let st = &mut *st; let mut old = vec![]; let began = now();
        let k = loop {
            let mut b = self.board.lk(); if b.stats.dead { return Err(DXGI_ERROR_DEVICE_REMOVED.into()); }
            let k = b.to(t, period, &mut old); if b.air.as_ref().is_none_or(|a| a.starved_at == 0.0) || now() - began >= patience { break k; }
            b.stats.starved = b.stats.starved.saturating_sub(1); drop(b); std::thread::sleep(std::time::Duration::from_millis(2));
        };
        { let mut b = self.board.lk(); b.stats.hz = 1.0 / period; b.stats.refreshes += 1; let b = &*b;
          let small = match &mut st.mini { Some(m) if self.tap.on.load(Ordering::Relaxed) && !m.asked && (t - m.last).abs() >= TAP_EVERY - period * 0.5 => { m.last = t; Some(m) } _ => None };
          st.draw.frame(&self.gpu.ctx, &st.rtv, self.w, self.h, b.air.as_ref(), k, b.fade.as_ref().and_then(|f| f.from.as_ref()), 1.0 - k, b.slate, small)?; }
        self.gpu.ctx.Flush(); if !old.is_empty() { retire(old); }
        if let Some(m) = &mut st.mini { m.fetch(&self.gpu.ctx, &self.tap); }
        if self.gpu.device.GetDeviceRemovedReason().is_err() { self.board.lk().stats.dead = true; return Err(DXGI_ERROR_DEVICE_REMOVED.into()); }
        Ok(st.tex.clone())
    } }
    /// What is to be heard at the moment `t`.
    pub fn heard(&self, t: f64) -> Vec<Want> { self.board.lk().heard(t) }
    /// Play the clips' sound as well (clips loaded from now on). See sound::run for `sink`.
    pub fn sound(&self, sink: &str) {
        let mut v = self.voice.lk(); if v.is_some() { return; }
        self.meter.on.store(true, Ordering::Relaxed);
        let (s, stop, m, b) = (sink.to_string(), self.stop.clone(), self.meter.clone(), self.board.clone());
        *v = std::thread::Builder::new().name("playout-sound".into()).spawn(move || {
            sound::run(s, stop, m, |heard| {
                let b = b.lk(); let frame = if b.stats.hz > 0.0 { 1.0 / b.stats.hz } else { 0.0 };
                // A picture chosen on one refresh is seen two later (see SetMaximumFrameLatency): the sound waits for it.
                let t = heard - 2.0 * frame;
                b.heard(t)
            });
        }).ok();
    }
    /// Show pictures whole, with bars, instead of filling the output.
    pub fn whole(&self, on: bool) { self.gpu.whole.store(on, Ordering::Relaxed); }
    pub fn volume(&self, v: f32) { self.meter.volume.store(v.to_bits(), Ordering::Relaxed); }
    /// Open a clip and hold it on its first picture, off air.
    pub fn load(&self, id: &str, path: &str, looping: bool, start: f64) {
        let clip = Clip::open(self.gpu.clone(), path.into(), self.w, self.h, looping, start, self.meter.on.load(Ordering::Relaxed));
        let deck = Deck { id: id.into(), clip, clock: MediaClock::new(start), cue: true, level: 1.0, path: path.into(), starved_at: 0.0 };
        let old = { let mut b = self.board.lk(); let i = b.decks.iter().position(|d| d.id == id); let o = i.map(|i| b.decks.remove(i)); b.decks.push(deck); o };
        retire(old);
    }
    /// How loud a clip that is not on air yet will be.
    pub fn level(&self, id: &str, v: f32) { if let Some(d) = self.board.lk().decks.iter_mut().find(|d| d.id == id) { d.level = v; } }
    /// It became known how loud a film is while it was already on. Get there so slowly that nobody notices.
    pub fn lean(&self, all: &std::collections::HashMap<String, f32>, step: f32) { let mut b = self.board.lk(); let b = &mut *b; for d in b.decks.iter_mut().chain(b.air.as_mut()) { if let Some(g) = all.get(&d.path) { d.level = g.clamp(d.level / step, d.level * step); } } }
    /// Put a loaded clip on air (None = black), dissolving over `secs`.
    pub fn take(&self, id: Option<&str>, secs: f64, play: bool) -> bool {
        let mut b = self.board.lk(); let t = b.t();
        let next = match id { None => None, Some(id) => match b.decks.iter().position(|d| d.id == id) { Some(i) => Some(b.decks.remove(i)), None => return b.air.as_ref().is_some_and(|a| a.id == id) } };
        let mut next = next; if let Some(d) = &mut next { d.clip.on_air(); if play { d.clock.play(t); } }
        let prev = std::mem::replace(&mut b.air, next);
        if let Some(f) = b.fade.take().and_then(|f| f.from) { b.retired.push(f); }
        if secs > 0.0 { b.fade = Some(Fade { from: prev, start: t, secs }); } else if let Some(p) = prev { b.retired.push(p); }
        let gone = std::mem::take(&mut b.retired); drop(b); retire(gone); true
    }
    /// Take a loaded clip on the refresh nearest to `at` (see now()). Replaces any take still waiting.
    pub fn take_at(&self, id: Option<&str>, at: f64, secs: f64) { self.board.lk().takes = Some(Takes { id: id.map(Into::into), at, secs }); }
    pub fn on_air(&self) -> Option<String> { self.board.lk().air.as_ref().map(|a| a.id.clone()) }
    pub fn loaded(&self) -> Vec<String> { self.board.lk().decks.iter().map(|d| d.id.clone()).collect() }
    /// With nothing to show, show a plain dark blue instead of black: a station must be able to tell the two apart.
    pub fn slate(&self, on: bool) { self.board.lk().slate = on; }
    /// Test only: behave as if the card was reset.
    pub fn break_it(&self) { self.board.lk().stats.dead = true; }
    pub fn with<R>(&self, id: &str, f: impl FnOnce(&mut Deck, f64) -> R) -> Option<R> {
        let mut b = self.board.lk(); let t = b.t();
        if b.air.as_ref().is_some_and(|d| d.id == id) { return b.air.as_mut().map(|d| f(d, t)); }
        b.decks.iter_mut().find(|d| d.id == id).map(|d| f(d, t))
    }
    pub fn unload(&self, id: &str) { let old = { let mut b = self.board.lk(); b.decks.iter().position(|d| d.id == id).map(|i| b.decks.remove(i)) }; retire(old); }
    pub fn seek(&self, id: &str, pos: f64) { self.with(id, |d, t| { d.clip.seek(pos); d.clock.jump(t, pos); d.cue = true; }); }
    pub fn state(&self, id: &str) -> Option<(f64, bool, bool, Info)> { self.with(id, |d, t| { let f = d.clip.finished(); (d.clock.at(t), d.clock.playing, f, d.clip.info()) }) }
    pub fn stats(&self, reset: bool) -> Stats { let mut b = self.board.lk(); let s = b.stats.clone(); if reset { b.stats = Stats { hz: s.hz, dead: s.dead, ..Default::default() }; } s }
}
impl Drop for Engine { fn drop(&mut self) { self.stop.store(true, Ordering::Relaxed); if let Some(t) = self.thread.take() { let _ = t.join(); } if let Some(t) = self.voice.lk().take() { let _ = t.join(); } } }

unsafe fn compile(entry: PCSTR, target: PCSTR) -> Result<Vec<u8>> { let mut b = None; D3DCompile(SHADER.as_ptr() as _, SHADER.len(), None, None, None, entry, target, 0, 0, &mut b, None)?; let b = b.unwrap(); Ok(std::slice::from_raw_parts(b.GetBufferPointer() as *const u8, b.GetBufferSize()).to_vec()) }
impl Draw {
    unsafe fn new(dev: &ID3D11Device) -> Result<Self> {
        let (v, p) = (compile(s!("vs"), s!("vs_5_0"))?, compile(s!("ps"), s!("ps_5_0"))?);
        let (mut vs, mut ps, mut cb) = (None, None, None);
        dev.CreateVertexShader(&v, None, Some(&mut vs))?; dev.CreatePixelShader(&p, None, Some(&mut ps))?;
        let d = D3D11_BUFFER_DESC { ByteWidth: 16, Usage: D3D11_USAGE_DEFAULT, BindFlags: D3D11_BIND_CONSTANT_BUFFER.0 as u32, ..Default::default() };
        dev.CreateBuffer(&d, None, Some(&mut cb))?;
        Ok(Self { vs: vs.unwrap(), ps: ps.unwrap(), cb: cb.unwrap() })
    }
    unsafe fn frame(&self, ctx: &ID3D11DeviceContext, rtv: &ID3D11RenderTargetView, w: u32, h: u32, a: Option<&Deck>, ka: f32, b: Option<&Deck>, kb: f32, slate: bool, mini: Option<&mut Mini>) -> Result<()> {
        let pic = |d: Option<&Deck>| d.and_then(|d| d.clip.current.as_ref()).map(|c| c.pic.srv.clone());
        let empty = slate && pic(a).is_none() && pic(b).is_none();
        let k = [ka, kb, if empty { 1.0 } else { 0.0 }, 0.0f32];
        ctx.UpdateSubresource(&self.cb, 0, None, k.as_ptr() as _, 0, 0);
        ctx.OMSetRenderTargets(Some(&[Some(rtv.clone())]), None);
        ctx.RSSetViewports(Some(&[D3D11_VIEWPORT { Width: w as f32, Height: h as f32, MaxDepth: 1.0, ..Default::default() }]));
        ctx.IASetPrimitiveTopology(D3D_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
        ctx.VSSetShader(&self.vs, None); ctx.PSSetShader(&self.ps, None); ctx.PSSetConstantBuffers(0, Some(&[Some(self.cb.clone())]));
        ctx.PSSetShaderResources(0, Some(&[pic(a), pic(b)])); ctx.Draw(3, 0);
        if let Some(m) = mini {
            ctx.OMSetRenderTargets(Some(&[Some(m.rtv.clone())]), None); ctx.RSSetViewports(Some(&[D3D11_VIEWPORT { Width: PIC_W as f32, Height: PIC_H as f32, MaxDepth: 1.0, ..Default::default() }]));
            ctx.PSSetShader(&m.ps, None); ctx.Draw(3, 0); ctx.CopyResource(&m.out, &m.tex); m.asked = true;
        }
        ctx.PSSetShaderResources(0, Some(&[None, None]));
        Ok(())
    }
}

/// The card whose output shows this desktop point.
pub(crate) unsafe fn card_at((x, y): (i32, i32)) -> Option<IDXGIAdapter> {
    let f = CreateDXGIFactory1::<IDXGIFactory1>().ok()?;
    (0..8).map_while(|i| f.EnumAdapters1(i).ok()).find(|a| (0..8).map_while(|o| a.EnumOutputs(o).ok()).any(|o| o.GetDesc().is_ok_and(|d| { let r = d.DesktopCoordinates; x >= r.left && x < r.right && y >= r.top && y < r.bottom }))).and_then(|a| a.cast().ok())
}

unsafe fn target(dev: &ID3D11Device, chain: &IDXGISwapChain2) -> Option<ID3D11RenderTargetView> { let back: ID3D11Texture2D = chain.GetBuffer(0).ok()?; let mut r = None; dev.CreateRenderTargetView(&back, None, Some(&mut r)).ok()?; r }

struct Loop { gpu: Arc<Gpu>, chain: IDXGISwapChain2, board: Arc<Mutex<Board>>, stop: Arc<AtomicBool>, draw: Draw, tap: Arc<Tap>, mini: std::cell::RefCell<Option<Mini>>, w: u32, h: u32, period: f64 }
unsafe impl Send for Loop {}
impl Loop {
    unsafe fn period() -> f64 {
        let mut t = DWM_TIMING_INFO { cbSize: std::mem::size_of::<DWM_TIMING_INFO>() as u32, ..Default::default() }; let mut f = 0; let _ = QueryPerformanceFrequency(&mut f);
        if DwmGetCompositionTimingInfo(HWND::default(), &mut t).is_ok() && t.qpcRefreshPeriod > 0 { t.qpcRefreshPeriod as f64 / f as f64 } else { 1.0 / 60.0 }
    }
    fn run(self) { unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        // Windows' own scheduling class for playback: this thread runs ahead of ordinary work.
        let mut ix = 0; let _ = AvSetMmThreadCharacteristicsW(windows::core::w!("Playback"), &mut ix).map(|h| AvSetMmThreadPriority(h, AVRT_PRIORITY_CRITICAL));
        let wait: HANDLE = self.chain.GetFrameLatencyWaitableObject();
        let mut mini = self.mini.borrow_mut().take(); let mut refresh = Refresh::new(self.period); let (mut last, mut base, mut longest_from) = (0.0f64, None::<(u32, u32)>, 0.0f64);
        while !self.stop.load(Ordering::Relaxed) {
            let t0 = now(); WaitForSingleObjectEx(wait, 100, BOOL(1));
            let woke = now(); let missed0 = refresh.missed; let t = refresh.tick(woke); let period = refresh.period;
            let mut old: Vec<Deck> = vec![];
            {
                let mut b = self.board.lk(); if b.stats.dead { break; } let b = &mut *b; let locked = now();
                let st = &mut b.stats; st.hz = 1.0 / period; st.refreshes += 1; st.missed += refresh.missed - missed0;
                if last > 0.0 { st.longest_ms = st.longest_ms.max((woke - last) * 1e3); } last = woke;
                let k = b.to(t, period, &mut old);
                let from = b.fade.as_ref().and_then(|f| f.from.as_ref());
                let small = match &mut mini { Some(m) if self.tap.on.load(Ordering::Relaxed) && !m.asked && t - m.last >= TAP_EVERY - period * 0.5 => { m.last = t; Some(m) } _ => None };
                if let Some(rtv) = target(&self.gpu.device, &self.chain) { let _ = self.draw.frame(&self.gpu.ctx, &rtv, self.w, self.h, b.air.as_ref(), k, from, 1.0 - k, b.slate, small); }
                for (i, v) in [woke - t0, locked - woke, now() - locked].into_iter().enumerate() { b.stats.worst[i] = b.stats.worst[i].max(v * 1e3); }
            }
            let p = now(); let lost = self.chain.Present(1, DXGI_PRESENT(0)).is_err(); let p = (now() - p) * 1e3;
            if !old.is_empty() { retire(old); }
            if lost { break; }
            // After the picture is on its way, with the rest of the refresh to spare.
            if let Some(m) = &mut mini { m.fetch(&self.gpu.ctx, &self.tap); }
            let mut fs = DXGI_FRAME_STATISTICS::default();
            if self.chain.GetFrameStatistics(&mut fs).is_ok() && fs.PresentCount > 0 {
                let mut b = self.board.lk();
                if b.stats.refreshes <= 1 || base.is_none() || longest_from > b.stats.refreshes as f64 { base = Some((fs.PresentCount, fs.PresentRefreshCount)); }
                longest_from = b.stats.refreshes as f64;
                b.stats.worst[3] = b.stats.worst[3].max(p);
                let (p0, r0) = base.unwrap(); b.stats.stats_ok = true;
                b.stats.presented = fs.PresentCount.wrapping_sub(p0) as u64; b.stats.display_refreshes = fs.PresentRefreshCount.wrapping_sub(r0) as u64;
            }
        }
        let _ = CloseHandle(wait);
    } }
}

/// Closing a clip waits for its decoder: never on the output or the caller's thread.
fn retire<T: Send + 'static>(t: T) { let _ = std::thread::Builder::new().spawn(move || drop(t)); }

fn step(d: &mut Deck, t: f64, period: f64, st: Option<&mut Stats>) {
    let info = d.clip.info();
    let fd = if info.fps > 0.0 { 1.0 / info.fps } else { 0.0 };
    // A clip taken before its first picture was decoded starts when that picture is here, not part way in.
    if d.cue { let (_, got) = d.clip.advance(d.clock.at(t)); if !got && d.clip.current.is_none() { let p = d.clock.at(t); if d.clock.playing { let r = d.clock.rate; let x = d.clock.exact; d.clock = MediaClock::new(p); d.clock.exact = x; d.clock.rate = r; d.clock.play(t + period); } return; } d.cue = false; }
    let pos = d.clock.sample(t, fd, period);
    let (skipped, got) = d.clip.advance(pos);
    let starved = d.clock.playing && d.clip.starved(pos);
    if !starved { d.starved_at = 0.0; } else if d.starved_at == 0.0 { d.starved_at = t; }
    if let Some(s) = st { s.shown += got as u64; s.skipped += skipped as u64; s.starved += starved as u64; }
}
