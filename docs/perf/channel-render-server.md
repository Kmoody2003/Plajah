# Channel render server (Mac mini) — scope

Status: scoped 2026-12-05, not started. Test planned week of 2026-12-07.

## Goal
Render the procedural FAST channels (8.1–8.9) once, on a Mac mini, and push them as
ordinary live streams into the existing Livewire origin + Bunny CDN. TVs and weak
devices play the HLS stream; strong devices may keep rendering locally.

## Flow
1. Mac mini runs each channel in its own headless Chrome page (same player code
   viewers run, driven by the broadcast clock).
2. Capture picture + sound per page → VideoToolbox H.264 hardware encode → SRT/RTMP push.
3. plajah-live-1 (MediaMTX, Hetzner Ashburn) ingests each channel as a stream.
   Passthrough, no re-encode, so the 2 vCPU box copes.
4. Bunny pull zone `plajahlive` caches and delivers to everyone. Viewer count never
   reaches the Mac or the origin.
5. App: TVs / weak phones play Bunny HLS; strong devices may render locally and hand back
   to the stream.

## Why the Mac mini over the AX102 (mobile-silicon-plan.md)
- Hardware video encoder (AX102 has no GPU → software x264 ×9).
- Native GPU for the WebGL/canvas visuals (AX102 would fall back to software GL).
- Apple silicon runs the wasm DSP (incl. the SIMD core) well.

## Hardware (estimate, not measured)
- M4 Pro 14-core, 48 GB. 24 GB likely tight for 9 Chrome pages.
- Base M4: probably 4–5 channels.

## Alternatives to the Mac mini (not measured yet)
- **AMD Ryzen AI Max+ 395 mini PC (Strix Halo, 64–128 GB)**: closest Windows match.
  Strong iGPU, shared memory, AMF hardware encoder.
- **Intel Core Ultra mini PC (64 GB)**: Quick Sync handles many streams at once. Its
  GPU is weaker for the visuals.
- **Mini PC with a GeForce card**: consumer NVENC is limited to about 8 encodes at
  once, which is fewer than 9 channels plus a ladder. Avoid unless it's a pro card.
- **NVIDIA RTX Spark desktop (N1X, Windows on ARM)**: strong contender, checked
  2026-12-05. 20-core Grace CPU, 6,144-core Blackwell GPU, up to 128 GB unified memory,
  one 9th-gen NVENC, 140 W (Surface dev box quoted at 100 W). Desktops from ASUS, Dell,
  MSI; Surface Laptop Ultra uses the same chip. It could also run local AI (voices,
  models). Must check before buying: whether its NVENC is capped at about 8 encodes at
  once like GeForce, and that Chrome ARM64 + our encode/push tools all run natively.
  (The Linux DGX Spark is the older AI-only box, so skip it.)

## Risks
- Upload: ~5 Mbps/channel ≈ 45 Mbps steady; with a 1080/720/480 ladder ≈ 80–100 Mbps.
  Needs symmetric fiber if hosted at home.
- Uptime: home power/internet loss = all server-rendered channels dark. UPS + app
  fallback to local render on stream drop. Later: data-centre Mac (MacStadium/Scaleway).
- Heaviest channel: 8.9 Blue Lantern (physical sax/brass). Test it first.

## Handoff design (must be built on purpose)
HLS runs ~6–10 s behind real time. A device switching between stream and local render
must play its local engine at `broadcastClock − streamDelay` so the music doesn't jump.
Engines are clock/seed-driven, so this is feasible. Votes, polls and the Pulse remix
claim stay client-side and never touch the broadcast.

## Test plan (first step, on the dev PC before buying)
1. One channel (start with 8.9, then 8.3) in headless Chrome.
2. Hardware encode (NVENC/QSV on the PC as stand-in for VideoToolbox) → push to
   plajah-live-1 with a signed Livewire token.
3. Play back through `plajahlive.b-cdn.net`.
4. Record per-channel CPU, GPU, RAM, encode load, upload bitrate, glass-to-glass delay.
5. Use the numbers to size the Mac (channels per box, RAM, ladder or single rendition).

## Open questions
- Capture method: in-page WebCodecs/MediaRecorder → WHIP/SRT, vs ScreenCaptureKit/ffmpeg.
- Single rendition vs ABR ladder (encode on Mac vs add a transcode step).
- Home-hosted vs rented data-centre Mac.
- Purchase is Kenne's call.
