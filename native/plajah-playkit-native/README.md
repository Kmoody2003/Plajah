# PlajahPlaykitNative (Desktop Ultra Runtime — Phase A1 Foundation)

Data-driven native C++20 runtime for Plajah Desktop Ultra (`DX12` / `Vulkan` + `NVIDIA Streamline` / `AMD FSR 3.1` / `Intel XeSS 2` + native Rust `plajah-physics-native`).

## Architecture
- **Embedded Host:** Launched by [NativePlaykitHost.cs](../../windows-native/Plajah.WinUI/NativePlaykitHost.cs) behind a transparent WebView2 HUD overlay so all React HUDs and Game Studio chrome work unchanged.
- **Zero-Copy Frame Bus:** Shared memory (`PlaykitSharedBus` in `include/playkit_ipc.h`) exchanges input and 60–240 Hz telemetry with `<0.05 ms` overhead; Named Pipe carries lifecycle and `applyLiveOp` JSON updates.
- **Shared Shaders:** Compiles `playkit/shaders/*.slang` into DXIL (using `dxcompiler.dll` already shipped in `Plajah.WinUI.csproj`), SPIR-V (Windows/Linux/Android Vulkan), and MSL (macOS/iOS Metal 3).
- **Upscaler Bridge:** One G-Buffer + Motion Vector (`RG16F`) + Reversed-Z Depth + Reactive Mask contract drives NVIDIA Streamline (DLSS 4 + Reflex), AMD FSR 3.1, and Intel XeSS 2. Optional vendor DLLs live in `%LOCALAPPDATA%\Plajah\Runtime\upscalers` so the base WinUI MSIX stays lean.

## Build Prerequisites (Not Installed in Default Dev Sandbox)
1. Visual Studio 2022 Build Tools (Desktop development with C++) + CMake 3.24+
2. Optional SDKs for Phase A2/A3:
   - NVIDIA NVRHI (`-DPLAJAH_ENABLE_NVRHI=ON`)
   - NVIDIA Streamline SDK (`-DPLAJAH_ENABLE_STREAMLINE=ON`)
   - AMD FidelityFX FSR 3.1 (`-DPLAJAH_ENABLE_FSR3=ON`)
   - Intel XeSS 2 (`-DPLAJAH_ENABLE_XESS=ON`)
   - Slang compiler (`slangc`) for compiling `playkit/shaders/*.slang`
3. Build native Rust physics DLL first:
   ```powershell
   cargo build --release --manifest-path rust/plajah-physics-native/Cargo.toml
   ```
4. Configure & build native executable:
   ```powershell
   cmake -S native/plajah-playkit-native -B native/plajah-playkit-native/build
   cmake --build native/plajah-playkit-native/build --config Release
   ```
