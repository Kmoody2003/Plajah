# Plajah Playkit Shared Slang Shaders

One shader source (`*.slang`) compiles cleanly to all four graphics targets:

| Target | Backend | Command (`slangc`) |
| :--- | :--- | :--- |
| **Windows Desktop Ultra (D3D12)** | NVRHI D3D12 + NVIDIA Streamline | `slangc playkit_pbr_gbuffer.slang -target dxil -profile sm_6_6 -entry vsMain -o out/pbr_vs.dxil` |
| **Windows / Linux / Android (Vulkan)** | NVRHI Vulkan / Android NDK | `slangc playkit_pbr_gbuffer.slang -target spirv -profile glsl_460 -entry fsMain -o out/pbr_fs.spv` |
| **macOS / iOS (Metal 3)** | MetalFX / CAMetalLayer | `slangc playkit_pbr_gbuffer.slang -target metal -entry fsMain -o out/pbr_fs.metal` |
| **Browser / WebView2 (WebGPU)** | `playkit/render` parity | `slangc playkit_pbr_gbuffer.slang -target wgsl -entry fsMain -o out/pbr_fs.wgsl` |

## Render Graph Contract (`GBufferOutput`)
Every native frame produces:
1. `SV_Target0`: `R16G16B16A16_FLOAT` jittered linear HDR color
2. `SV_Target1`: `R16G16_FLOAT` screen-space motion vectors (current vs. previous clip position minus Halton jitter)
3. `SV_Target2`: `R16G16B16A16_FLOAT` world normal + linear roughness
4. `SV_Target3` / `SV_Target4`: demodulated diffuse & specular albedo guides (for DLSS Ray Reconstruction / NRD)
5. `SV_Target5`: `R8_UNORM` reactive mask (glass, rain spray, water wakes, emissives)
