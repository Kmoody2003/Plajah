# PlajahPlaykitNative (Desktop Ultra Runtime — Phases A1–A3)

Data-driven native C++20 runtime for Plajah Desktop Ultra (`DX12` / `Vulkan` + `NVIDIA Streamline` / `AMD FSR 3.1` / `Intel XeSS 2` + native Rust `plajah-physics-native`).

## Architecture
- **Embedded Host:** Launched by [NativePlaykitHost.cs](../../windows-native/Plajah.WinUI/NativePlaykitHost.cs) behind a transparent WebView2 HUD overlay so all React HUDs and Game Studio chrome work unchanged.
- **Zero-Copy Frame & Scene Bus:**
  - `PlaykitSharedBus` (`include/playkit_ipc.h`) exchanges input and 60–240 Hz telemetry with `<0.05 ms` overhead.
  - `SceneBusHeader` + `"PKS2"` binary stream (`include/playkit_scene_sync.h`, `src/scene_sync.cpp`) receives differential 4 MiB shared-memory scene snapshots (`playkit/render/nativeSceneSync.ts` & `threeSceneSyncAdapter.ts`) carrying `viewProj`, `prevViewProj`, Halton jitter, PBR materials, B2 mesh refs, instance matrices, and dynamic lights.
  - Named Pipe carries lifecycle and `applyLiveOp` JSON updates.
- **7-Pass Render Graph (`include/render_graph.h`, `src/render_graph.cpp`):** Mirrors `playkit/render/pipeline.ts` (`ShadowAtlas -> GBuffer+MotionVectors -> DeferredLighting+DXR -> VolumetricFroxels -> UpscalerDispatch -> Tonemap -> Present`) with material-sorted draw batching.
- **Shared Shaders:** Compiles `playkit/shaders/*.slang` into DXIL (using `dxcompiler.dll` already shipped in `Plajah.WinUI.csproj`), SPIR-V (Windows/Linux/Android Vulkan), and MSL (macOS/iOS Metal 3).
- **Upscaler Bridge (`src/upscaler_backends.cpp`):** Compile-guarded backends for NVIDIA Streamline (DLSS 4 + Ray Reconstruction + Reflex), AMD FSR 3.1, Intel XeSS 2, and TAAU fallback. Optional vendor DLLs live in `%LOCALAPPDATA%\Plajah\Runtime\upscalers` so the base WinUI MSIX stays lean.

## One-Command Native Build Scripts
- **Windows (x64 / ARM64):**
  ```powershell
  .\scripts\games\buildDesktopUltraNative.ps1 -Config Release
  ```
- **Linux (Vulkan) / macOS (MoltenVK/Metal):**
  ```bash
  ./scripts/games/buildDesktopUltraNative.sh Release
  ```

## Build Prerequisites (Not Installed in Default Dev Sandbox)
1. Visual Studio 2022 Build Tools (Desktop development with C++) + CMake 3.24+
2. Optional SDKs:
   - NVIDIA NVRHI (`-DPLAJAH_ENABLE_NVRHI=ON` / `-EnableNvrhi`)
   - NVIDIA Streamline SDK (`-DPLAJAH_ENABLE_STREAMLINE=ON` / `-EnableStreamline`)
   - AMD FidelityFX FSR 3.1 (`-DPLAJAH_ENABLE_FSR3=ON` / `-EnableFsr3`)
   - Intel XeSS 2 (`-DPLAJAH_ENABLE_XESS=ON` / `-EnableXeSS`)
   - Slang compiler (`slangc`) for compiling `playkit/shaders/*.slang`
