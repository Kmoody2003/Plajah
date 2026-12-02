# Plajah First-Class Mobile-Browser & Snapdragon Standard

Every Plajah game — starting with **Plajah Motorsport: Apex** and enforced across **Era Clash 3D**, **Ravencrest**, **Vesselbound / Rift Realm**, **Lexicon**, and all future Playkit titles — must treat **mobile browsers and the Android APK as a first-class 60 FPS target in parity with desktop**, never as a degraded afterthought.

---

## 1. Mandatory Standard for Every Plajah Game

1. **Mobile Browser First, 60 FPS Target by Default**
   - Import `playkit/platform/mobileStandard.ts` (`classifySiliconProfile`, `probeMobileRuntimeAsync`, `computeBudgetedPixelRatio`, `ThermalFrameGovernor`, `installMobileViewportStandard`).
   - Target **60 FPS (`16.67 ms`)** on all capable mobile chips via dynamic internal render scaling (`0.58–0.95×`) and TBDR pass budgets instead of hard-capping phones at 30 FPS (`33.3 ms`). Only TVs and software rasterizers default to 30 FPS.
   - Cap canvas pixels using `computeBudgetedPixelRatio(...)` so 3×–4× OLED mobile displays do not burn 4× fill-rate at 1440p+.

2. **Qualcomm Snapdragon / Adreno Four-Pillar Optimization**
   - **GPU (Adreno 8xx / 7xx / 6xx TBDR over Vulkan WebGPU):**
     - **Zero MRT storms:** Never enable multi-target GTAO + SSR + TRAA on mobile TBDR GPUs.
     - **2-Pass Graded Floor on Flagship Adreno (`mobile-adreno-8xx`, `mobile-adreno-7xx-flagship`):** `scenePass` (internal scale `0.78–0.92×`, zero MRT) → single fused TBDR display pass (1-tap color + filmic cool-shadow/warm-highlight grade + 3D LUT + far Rayleigh haze) straight to swapchain. Zero swapchain resizes mid-drive!
     - **Direct GMEM on Mid/Legacy Adreno (`mobile-adreno-7xx-mid`, `mobile-adreno-6xx`):** Direct swapchain rendering with zero offscreen RTT resolve bandwidth.
     - **Lean Fragment ALU:** Replace 3D MaterialX simplex `mx_fractal_noise_float` loops in high-coverage road/glass/terrain shaders with fast 2D hashes + trig waves (`leanMobile: true`).
     - **Hardware Block Compression (ASTC via KTX2):** Keep all building and world textures in KTX2 (hardware ASTC on Adreno/Mali/Apple, BC7 on desktop) for 4× lower LPDDR bandwidth and VRAM usage.
   - **CPU (Oryon / Kryo big.LITTLE):**
     - Cap KTX2/Basis WASM worker pools to `profile.cpu.ktxWorkers` (`2` on mobile vs `4` on desktop) and network concurrency to `4` so background decoding never starves the V8 main render thread.
     - Time-slice geometry/batch streaming (`bootSliceMs <= 7 ms`, `liveSliceMs <= 3.5 ms`).
     - Inside the Android APK, activate ADPF `PerformanceHintManager` (60 FPS target) + Android 13+ `GameManager.setGameState(...)` (`isLoading = true` during world streaming for CPU Loading Boost, `MODE_GAMEPLAY_UNINTERRUPTIBLE` during live racing).
   - **NPU (Qualcomm Hexagon HTP / NNAPI / W3C WebNN):**
     - Route lightweight quantized/FP16 auxiliary inference through `playkit/platform/npuRuntime.ts` (`PlaykitNpuRuntime`):
       - `FrameDriftPredictor`: 16-frame thermal & frame-time drift forecasting for proactive resolution stepping before thermal throttling hits.
       - `RacerIntentScorer`: batched vectorized AI overtaking/slipstream/braking policy.
     - Prefers W3C WebNN (`deviceType: 'npu'` → `'gpu'` → `'cpu'`) with exact zero-allocation `Float32Array` parity fallback.
   - **Unified LPDDR Memory & Thermal Sustainability:**
     - Target **`13.0–13.5 ms` sustained GPU work** on mobile so 60 FPS holds for 30+ minutes without hitting Android thermal throttling.
     - Subscribe to `ThermalFrameGovernor.onMemoryPressure(...)` (driven by Android `ComponentCallbacks2.onTrimMemory` and `PowerManager` thermal listeners) to immediately flush `THREE.Cache`, evict unused 2K sky panoramas (`sky.evictUnusedSkies()`), and step down LOD smoothly.
     - Never eagerly preload all 24h sky domes on mobile (`profile.memory.lazySkyPanoramas === true`).

3. **Android APK Local Optimized Code + On-Demand Verified Updates**
   - The Android APK carries the **optimized compiled game code** (`play/**`, `basis/**`, brand SVGs) under `android/app/src/main/assets/games/<slug>/` (~2.5 MB compressed for Apex) for zero-latency launch while preserving the real `https://plajah.com` origin.
   - Heavy region packs and code updates stay strictly **on-demand** via `PlajahGameBundleManager` + `PlajahGamePackagesPlugin`:
     1. Installed on-demand update (`getExternalFilesDir("games")/packages/<gameId>/builds/b<N>/`)
     2. APK-bundled optimized code (`assets/games/<slug>/`)
     3. Live network fallback (`https://plajah.com/games/<slug>/`)
   - Every on-demand chunk is resumable (HTTP Range `.part`), verified by **SHA-256**, unpacked cleanly, and activated via an atomic `current.json` pointer swap (retaining `previous.json` for rollback).

---

## 2. Commands (Plajah Motorsport: Apex)

```bash
# Typecheck & build optimized Apex web/mobile bundle
npm run typecheck:apex
npm run apex:build

# Sync optimized Apex game code (~2.5 MB zipped) into Android APK assets
npm run apex:apk-sync

# Build an on-demand Android/Snapdragon delta package + manifest
npm run apex:pkg-mobile

# Run mobile-first standard & game-package test suites
npm run test:mobile-standard
```

---

## 3. New-Game & PR Checklist

- [ ] Calls `installMobileViewportStandard({ gameId, governor })` and declares `viewport-fit=cover` + `touch-action: none` on the canvas.
- [ ] Uses `classifySiliconProfile` / `probeMobileRuntimeAsync` or `pickTier` — zero hardcoded 30 FPS phone caps or blanket `IS_PHONE` texture stripping.
- [ ] Caps DPR via `computeBudgetedPixelRatio` and keeps mobile draw calls `<= 150` with TBDR-safe post (`<= 2` passes, zero MRT on mobile).
- [ ] Handles `onMemoryPressure` & `onThermalChange` cleanly without leaking `THREE.Cache` or unused textures.
- [ ] Provides full touch controls + safe-area HUD insets + optional gamepad parity.
