# Plajah on phones, TVs and Apple silicon: RAM + FAST-channel plan

2026-12-05. Research backing: [instrument-efficiency-research.md](instrument-efficiency-research.md).

## Where we are (measured)

- **The Rust instruments shipped without SIMD.** `rust/plajah-audio/.cargo/config.toml` asks for `+simd128`, but `npm run audio:build` runs cargo from the repo root, so cargo never read that file. `plajah_fx.wasm` and `plajah_airwindows.wasm` have no SIMD either.
- **Every Android device was locked to TV Native,** flagships included. `audioBudget.ts` matched `/Android/` in the user agent and never read the SoC data the APK already injects (`window.__plajahAndroidHardware`).
- **Pulse Studio renders at about 1.16× real time on a 22-core PC,** so on-device Studio quality on a phone is out of reach without the work below.
- **No server render exists for 8.1, 8.3 or 8.9.** Opus has a client-side LAN-offload path (`distributedAudioRelay.ts`), but its server routes were not found. `services/home/distributedComputeService.ts` is mock data only.

## Done in this pass (uncommitted)

| Change | Files | Result |
|---|---|---|
| SIMD DSP core next to the scalar one; picked when `WebAssembly.validate` passes (old TV browsers keep scalar); `localStorage plajah.dsp.simd=off` forces scalar | `InstrumentHost.ts`, `scripts/buildAudioWasm.mjs`, `dsp/plajah_audio.simd.wasm`, `dsp/plajah_audio.build.json`, `tests/dspSimdPair.test.mjs` | Same audio (energy within 1e-3). CPU: ONDA pad 96 → 78 % RT, VELA modal 21 → 17 %, sax 19 → 14 %, piano unchanged (node, this PC). Browser lab loads the SIMD file. |
| Flagship Android starts on the real WASM instruments (Snapdragon 8 Gen 2+, Dimensity 9000+, Tensor G3+, Exynos 2400+, 8 GB+, SIMD); Auto ladder still steps down and remembers | `services/pulse/audioBudget.ts` | Previously TV Native on every Android |
| Phone stem workers capped at 3 (big cores only) | `services/pulse/stemPool.ts` | Less heat and throttling |
| No full-track decode for waveform analysis in phone browsers (10 MB MP3 ≈ 200 MB transient heap) | `contexts/GlobalPlayerContext.tsx` | |
| Preloader `Audio()` built lazily, not on every provider render | `contexts/GlobalPlayerContext.tsx` | |
| Ad rail not mounted below 1024 px (it was CSS-hidden but still played two autoplay videos) | `App.tsx` | |

## Next, in order

### RAM (all devices, biggest first)
1. `fetchAllPublicAlbums` (backendService.ts:4433) loads **every** public album with no limit, at startup and on each return home. Paginate it or use a summary collection.
2. Move `useGlobalPlayerProgress()` out of App (App.tsx:2378). The whole App tree re-renders on every progress tick.
3. Image sizes: zero `srcset` across 1,304 `<img>`. Resize covers and avatars at upload or through the CDN (a 3000² cover is about 36 MB decoded).
4. Add a memory tier to `tvPerformance.ts` (deviceMemory ≤ 4 or APK `totalMemMb`) and gate NebulaBackground, the theme video, the landing globe and `preload="auto"` on it.
5. Add LRU caps: `classicBookChoraProjects` WAV blobs (object URLs never revoked), ProjectView AudioBuffers, irLibrary.
6. Lazy-load `hls.js` and `fx/devices.ts` (194 KB + a 100 KB catalog) out of GlobalPlayerContext. Add `manualChunks`. Load the Cast SDK only where Cast exists.
7. Close the AudioContexts that are never closed (81 modules create one; 31 close it).

### Instruments: high quality on less hardware (the "quantize/distill" track)
1. **SIMD everywhere:** a SIMD build for `plajah-fx` and airwindows (same dual-file pattern), then hand `f32x4` kernels in the hot loops (modal banks, FIR/halfband, unison oscillators). Expect 2.5–4× on those loops versus about 20 % from the compiler alone.
2. **plajah-fx f64 → f32,** keeping f64 only where feedback precision matters (long IIR, modal decays). Use TPT/SVF or coupled-form filters, and flush denormals in code.
3. **Render-once caching:** extend `hitCache` to every engine (render each note or chord once per pitch/velocity bucket, play it back with variation), bake ONDA pads per chord. Expect 5–50× on repeated material.
4. **Mix-aware LOD:** a per-voice mode or partial budget from that voice's final mix level, so background parts render at reduced detail. Expect 3–10× on SOMA/VELA.
5. **Multirate:** bass and strings at 24–32 kHz internally, ADAA in place of oversampling. Add Pulse's missing 32 kHz step (Opus and Endless Hour already have one).
6. Later R&D: neural distillation (DDSP-style students trained on our own engines). It doesn't pay yet, because our physical engines are already cheaper than published students.

### Native apps (Snapdragon, Apple silicon, MediaTek)
- `rust/plajah-audio` already builds as a C ABI DLL. Add an Android NDK `cdylib` (arm64-v8a, NEON on by default) and an iOS/macOS `staticlib`, called from a Capacitor plugin on worker threads. Native NEON runs about 1.5–3× faster than WASM and allows real threads. This is the same path Chora DAW needs on Android tablets.
- Android: query `PROPERTY_OUTPUT_FRAMES_PER_BUFFER`, use the thermal headroom API to step tiers down before throttling, and pin render threads to big cores.

### TVs: server-rendered channels (rent a CPU server, not a GPU)
- **Render once, deliver to everyone:** each channel renders once on a server in native Rust and is encoded as Opus/AAC LL-HLS to Bunny. Compute cost doesn't grow with viewers.
- **Sizing:** nine channels in native Rust need roughly 4–8 desktop-class cores. **Hetzner AX102** (16 cores, about €257/month) carries all nine plus about seven regional variants. Add an AX42 or CAX41 standby, for **about €300–355/month** in total. Confirm the location price before ordering: some regions list the AX102 at €452.
- **CDN:** audio costs about $0.0004 per viewer-hour. Video would cost 25–30× more, so TVs get the server audio plus small scene data (about 20 kbps) and draw visuals locally, with stills on weak TVs.
- **Handoff:** composition is already clock-seeded, so a capable device can render locally and the server stream plays the same music. Switch over at a phrase boundary with a crossfade.
- **"Only yours" moments:** TVs get one of a pool of server-rendered variants; phones layer their private moment over the stream.
- **LAN handoff** (a PC or Mac renders for the TV in the same house) is a later phase on top of the Opus relay protocol. That is where the real shared-compute mesh replaces the mock.
