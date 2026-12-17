# Plajah Desktop Ultra & Vibe Mode — Staged Production Rollout Runbook

## 1. Architecture Summary
- **Track A (Desktop Ultra + Mobile Native Packages):**
  - Shared Playkit `"PKS2"` binary scene-sync stream wired into all 5 flagship 3D games (`Apex`, `Rift Realm`, `Era Clash 3D`, `Ravencrest`, `Lexicon`) with zero overhead in web/mobile browsers.
  - WinUI 3 (`Plajah.WinUI`): `WindowsAccelerationService` DXGI/D3D12 hardware probe + `NativePlaykitHost` (4 MiB shared memory scene bus + Named Pipe) + C++20 `PlajahPlaykitNative` (D3D12 flip-discard swapchain, 7-pass RenderGraph, compile-guarded DLSS 4 / FSR 3.1 / XeSS 2 / TAAU).
  - Mobile Native (`Android APK` + `iOS Capacitor`): `PlajahGamePackagesPlugin.kt` (`appassets.androidplatform.net`) and `PlajahGamePackagesPlugin.swift` (`plajah-pkg://local/<gameId>/` `WKURLSchemeHandler`) serving verified 32 MB SHA-256 Backblaze B2 chunks with zero web egress.
- **Track B (Vibe Mode, Co-Build, Sandboxed Modes & Community Maps):**
  - First-party games (`rift-realm`, `lexicon`, `apex`, `era-clash-3d`, `ravencrest`) remain strictly locked to Plajah (`isFirstPartyProject === true`).
  - Creators build, remix, co-build live, and publish multiplayer arenas & courses strictly on `rift-mp-arena` and `kith-circuit` templates (plus 5 instant playable creator starters).

## 2. Backblaze B2 Zero-Egress Package Publishing (Staff Only)
1. Ensure Cloud Run has `OBJECT_STORE_ENDPOINT`, `OBJECT_STORE_REGION`, `OBJECT_STORE_BUCKET`, `OBJECT_STORE_KEY_ID`, and `OBJECT_STORE_APP_KEY` configured.
2. Build & sign a 32 MB chunked HQ package:
   ```powershell
   $env:PLAJAH_PKG_KEY = "secrets/pkg-signing.pkcs8.b64"
   npx tsx scripts/games/buildGamePackage.ts --config games/apex/package.mobile.config.json --out tmp/apex-pkg-android
   ```
3. Dry-run verify locally, then upload chunks first and manifest last:
   ```powershell
   npx tsx scripts/games/publishGamePackageToB2.ts --dir tmp/apex-pkg-android --api https://plajah.com --dry-run
   $env:PLAJAH_STAFF_TOKEN = "<staff-firebase-id-token>"
   npx tsx scripts/games/publishGamePackageToB2.ts --dir tmp/apex-pkg-android --api https://plajah.com
   ```

## 3. Cloud Run Realtime Server (`services/realtime`)
Configure the dedicated `plajah-realtime` Cloud Run service (session affinity enabled, max concurrency 80+):
- `GAMER_RT_TICKET_SECRET` (32+ random bytes, shared with `plajah-api`)
- `GAMER_RT_RESULT_SECRET` (32+ random bytes, shared with `plajah-api`)
- `GAMER_RT_API_URL=https://plajah.com`
- Packed binary ticks (`BIN_MAGIC = 0x50`) negotiate automatically on `hello { bin: true }` while staying backwards-compatible with legacy JSON clients.

## 4. Staged Vibe Mode Rollout Gates (`routes/gamestudioVibe.ts`)
1. **Stage 0 (Default — Shipped Safe):** `GAMESTUDIO_BETA_MODE=admin`
   - Only platform admins can call `/api/gamestudio/vibe`. Verify 2-tab co-build, `?vibeCode=`, `?mapId=`, LiveKit voice (`rt_<matchId>`), and Community Maps publishing.
2. **Stage 1 (Early Access):** `GAMESTUDIO_BETA_MODE=plus`
   - Opens Vibe Mode + Community Arenas to active Plajah Plus subscribers (`ARIA_VIBE_PLUS_DAILY_LIMIT=200`).
3. **Stage 2 (Public):** `GAMESTUDIO_BETA_MODE=all`
   - Opens Vibe Mode to all signed-in users with durable Firestore fail-closed daily quotas (`ARIA_VIBE_FREE_DAILY_LIMIT=15`, auto-refunded on error).

## 5. Native Desktop Runtime Builds (`.github/workflows/build-desktop-ultra-native.yml`)
- Trigger **Actions → Build Desktop Ultra Native Runtime** (Windows x64, Linux x64, macOS arm64).
- Each runner builds `rust/plajah-physics-native`, builds `PlajahPlaykitNative`, executes `--self-test` to verify PKS2 decode + 7-pass RenderGraph, and uploads versioned native binaries.
- Stage `PlajahPlaykitNative.exe` into `%LOCALAPPDATA%\Plajah\Runtime\playkit-native\` (or ship via MSIX optional download) and optional vendor upscaler DLLs into `%LOCALAPPDATA%\Plajah\Runtime\upscalers\`.

## 6. Windows Desktop Acceleration Benefits for Fabula & Chora
- `WindowsAccelerationService.Probe()` broadcasts `ACCELERATION_PROFILE` (DXGI VRAM, D3D12, DXR, Mesh Shaders, NVENC/NVDEC, Intel QSV/OneVPL, DirectML, TensorRT, Qualcomm Hexagon NPU) to WebView2 for the **entire** Plajah Windows app — letting Fabula select optimal hardware video encode/preview tiers and Chora/Melos leverage native DirectML/CUDA/NPU stem separation (`STEM_SEPARATION_REQUEST`) without bundling heavy DLLs into the base MSIX.
- `PlajahPlaykitNative.exe` itself is dedicated to 3D Playkit games; Fabula's video compositor and Chora's Rust/WASM DSP continue running cleanly on WebGPU + WebAudio/AudioWorklet + WinUI native media bridges (and can reuse the exact same child-HWND + shared-memory bus pattern in a future native plugin phase).
