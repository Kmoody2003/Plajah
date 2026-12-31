# Plajah Render Cinema (`plajah.cinema/1`)

**Unified Near-Real-Time Filmic 3D Animation, VFX & Video Render Architecture**

Plajah Render Cinema elevates the shared Playkit / Plajah Render real-time engine into a cohesive high-end filmic renderer (targeting **24 fps cinema**, **30 fps broadcast**, and **60 fps smooth**) that runs across **Browser**, **Windows / macOS Desktop**, and **Android (Qualcomm Snapdragon & ARM)**, while unifying **Argilla 3D**, **Character Rigger**, **Fabula Video**, and **Pixels VFX** under one frame graph.

---

## Core Design Principles

1. **Everyday Simplicity on Top, Blender / Cinema 4D Depth Underneath:**
   - Everyday users choose 1 of 5 presets (`Instant Draft`, `Filmic 24 fps`, `Filmic 30 fps`, `Master 4K Cinema`, `Smooth 60 fps`) and press **Render**.
   - Pro users have direct control over `ReSTIR GI` / `Neural Radiance Cache`, `180°` shutter-angle motion blur, anamorphic bokeh DOF, `AgX / ACES / Kodak 2383` tone curves, highlight halation, deterministic 35mm film grain, predictive keyframe stride, and multi-device farm routing.
2. **One Engine Across 3D Animation AND Video (`playkit/render/cinema/` + `services/render/plajahCinemaEngine.ts`):**
   - **Video techniques accelerate 3D:** Cut-aligned GOP chunking (`gopPlanner`), static-span deduplication (`computeStaticFrameKey`), content-addressed GOP caching (`gopCache`), lossless bitstream splicing (`smartPassthrough`), and direct hardware encoding (`WebCodecs` / `NVENC` / `Intel QSV` / `Android MediaCodec`).
   - **3D techniques elevate Video/VFX:** Exact analytical 3D camera + rig + crowd motion vectors, depth/normal G-buffers, and deterministic frame evaluation drive optical motion blur, G-buffer-guided GI denoising, and ghost-free predictive frame synthesis.
3. **Rule 1 & Rule 4 Strict Compliance (`docs/PLAJAH_RENDERER.md`):**
   - `playkit/render/cinema/*` has **zero Three.js or DOM imports** so it runs identically in WebGPU runtimes, Web Workers, Node tests, Desktop shells, and Android.
   - Every random sequence (35mm grain, crowd motion, farm chunk seeds) is strictly seeded from `(seed, frameIndex)` so multi-device farm renders stitch seamlessly without seams or flicker.

---

## The 5 Architectural Breakthroughs

### 1. Heterogeneous 3-Silicon Pipelined Execution (`siliconScheduler.ts`)
Instead of idling 66% of the silicon in a serial CPU → GPU → Encode loop, Plajah Render Cinema overlaps 3 consecutive frames simultaneously:
- **CPU Lane (Frame `N+1` Lookahead — Multi-core / ARM NEON / WASM SIMD):** Deterministic skeletal pose, WASM soft-body/hair physics, `PlajahCrowdSimulation`, camera splines, and Fabula timeline layer resolution.
- **GPU Lane (Frame `N` Hybrid GI + G-Buffer — WebGPU / Adreno / Mali / Apple / RTX):** Primary visibility + FP16 G-buffer (`albedo`, `normal`, `depth`, `motionVec2D`) + sparse `ReSTIR` / `Neural Radiance Cache` GI at silicon-tuned internal resolution (`58%–90%`).
- **NPU + Media Engine Lane (Frame `N-1` — Qualcomm Hexagon HTP / Intel NPU / Apple ANE / WebNN + MediaCodec / NVENC / QSV):** G-buffer-guided À-Trous / neural GI denoising, single-pass Lanczos-2 GSR super-resolution (`playkit/render/gsrUpscale.ts`), predictive frame synthesis, and zero-copy hardware video encoding.

### 2. Qualcomm Snapdragon & ARM Mobile First-Class Tuning (`PlajahRenderEnginePlugin.kt` + `androidSiliconBridge.ts`)
- Native Capacitor Android plugin inspects `Build.SOC_MODEL`, `Build.SOC_MANUFACTURER`, Qualcomm **Hexagon HTP** (`/vendor/lib64/libQnnHtp.so` / `libcdsprpc.so` / NNAPI), Vulkan 1.1/1.3, `MediaCodecList` hardware HEVC 10-bit / H.264 / AV1 encoders, live `PowerManager.currentThermalStatus`, and battery charging state.
- **Tile-Based GPU Discipline:** Keeps intermediate G-buffers FP16 and fuses GSR upscale + AgX tone mapping into single-pass shaders to stay inside Adreno High-Performance Memory (HPM) / ARM tile SRAM.
- **Thermal & Battery Safety:** Automatically scales internal resolution or pauses Android farm worker participation if unplugged below 20% battery or thermal status reaches `serious`/`critical`.

### 3. Predictive Motion-Vector Frame Synthesis (`predictiveFrameEngine.ts`)
- `planPredictiveKeyframes()` analyzes camera angular velocity and hard cuts across the shot:
  - Smooth filmic moves use `stride = 2` (12 shaded keys → 24 fps, **2× boost**) or `stride = 3` (8 shaded keys → 24 fps, **3× boost**).
  - Hard cuts, whip-pans, and strobe events automatically drop to `stride = 1` (100% shaded keyframes, zero ghosting).
- `synthesizePredictiveFrame()` and `PREDICTIVE_FRAME_SYNTH_WGSL` perform bidirectional motion-compensated warping with photometric disocclusion rejection, paired with `FILMIC_DENOISE_POST_WGSL` for GPU compute edge-stopping GI denoise + AgX roll-off + deterministic 35mm grain.

### 4. Multi-Device Distributed Render Farm (`renderFarm.ts` — `plajah.render.farm/1`)
- **Anywhere Plajah is installed can render frames:** Desktop RTX PCs, laptops, tablets, Android Snapdragon phones, and browser tabs register as `RenderFarmNode`s on the same account/LAN.
- **Straggler-Free Work-Stealing:** Faster desktop nodes lease chunks from the front of the shot while slower mobile nodes steal from the tail, dynamically updating each node's EMA measured FPS. Disconnected or thermally-paused devices automatically release their in-flight GOP chunk with zero lost work.

### 5. Native Opt-In Plajah Cloud GPU Burst (`estimateCloudGpuBurst`)
- Plugs directly into the exact same `RenderChunkTask` farm protocol (`transport: 'cloud-gpu'`).
- Computes upfront local-vs-cloud wall-clock time and Plajah Cloud credit estimates, and **throws unless `cloudBurst.enabled && cloudBurst.consentGranted` are explicitly confirmed by the user**.

---

## Module Map

| Layer | File | Role |
|---|---|---|
| Core Planner | `playkit/render/cinema/cinemaPipeline.ts` | Unified `plajah.cinema/1` job schema, 5 presets, 3D + video parameters (zero Three.js) |
| 3-Silicon Scheduler | `playkit/render/cinema/siliconScheduler.ts` | Snapdragon / ARM / Apple / Desktop Dual-Silicon / Budget profiles & overlapped frame graph |
| Predictive & Filmic Kernel | `playkit/render/cinema/predictiveFrameEngine.ts` | Keyframe cadence planner, RGBA bidirectional synth, AgX/180° motion blur/grain, WGSL compute shaders |
| Distributed Farm & Cloud | `playkit/render/cinema/renderFarm.ts` | Work-stealing GOP chunk farm, battery/thermal guard, consent-gated Cloud GPU burst |
| Android Native Silicon | `android/app/src/main/kotlin/com/plajah/app/PlajahRenderEnginePlugin.kt` | Qualcomm Snapdragon / ARM / Hexagon NPU / MediaCodec / thermal & battery plugin |
| Cross-Platform Bridge | `services/render/androidSiliconBridge.ts` | Unified Android + WinUI + Browser WebGPU/WebNN silicon probe |
| Unified Orchestrator | `services/render/plajahCinemaEngine.ts` | Merges Argilla 3D, Character Rigger, Fabula HyperRender GOP planner, Pixels, Farm & Cloud |
| Argilla 3D Shot Renderer | `services/argilla/shot/renderShot.ts` & `components/argilla/SceneRoom.tsx` | Live Cinema shot rendering with predictive 2×–3×, AgX post, and deterministic crowd stepping |
| Character Rigger Studio | `components/avatar/designer/holisticTabs.ts` & `avatarDesigner.ts` | Live Cinema Turntable render, 3-Silicon monitor, LAN Farm pairing & Cloud burst UI |
