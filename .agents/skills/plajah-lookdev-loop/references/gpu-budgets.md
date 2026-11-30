# Plajah Multi-Chip GPU & Performance Budgets

Every visual upgrade must hit these frame-time targets without collapsing visual
identity on integrated or mobile silicon.

## 1. Frame-Time & Tier Targets

| Platform / Silicon | Target FPS | Frame Budget | Internal Scale | Draw Calls | Shadow Strategy | Post-FX Floor |
|---|---|---|---|---|---|---|
| **Desktop Discrete** (RTX / RX / Arc A7xx–B5xx) | **60 fps** | `≤ 16.6 ms` | `1.0×` (up to `1.25–1.5×` DPR) | `≤ 450` | 2K–4K CSM (2–3 cascades) | Full Playkit Post (GTAO + blur, optional SSR, Godrays/shafts, 5-mip Bloom, TRAA/FXAA, 3D LUT) |
| **Intel Arc iGPU** (Xe-LPG / Xe2 / Iris) | **35–60 fps** | `16.6–28.5 ms` | `0.78–0.90×` + crisp CAS/FSR1 | `≤ 260` | 1024–1536 single/tight frustum, throttled stride if static | **Never `null`!** Lean single-pass inline grade/vignette/CAS + quarter-res lean bloom (`3` passes) + 3D LUT; avoid full-res multi-target MRT copies |
| **Mobile Flagship & Mid** (Qualcomm Adreno, MediaTek Mali/Immortalis, Samsung Exynos Xclipse/Mali) | **60 fps** | `≤ 16.6 ms` | `0.65–0.85×` DPR-capped (`≤ 1.0–1.25`) | `≤ 150` | Tight 1024 shadow map (hero-only) OR crisp projected contact shadows + baked vertex AO | **TBDR-friendly:** Zero multi-target SSR/GTAO MRT storms; fuse tone-mapping + color grade/LUT + optional quarter-res lean bloom |
| **Windows on ARM** *(later pass)* (Snapdragon X Elite / X Plus · Adreno X1/X2 on D3D12) | **35–60 fps** | `16.6–28.5 ms` | `0.75–0.85×` + CAS/FSR1 | `≤ 240` | 1024 single/tight hero frustum | Same lean single-pass/zero-MRT post floor as Intel Arc iGPU; avoid tile-resolve stalls at desktop 1080p/1440p viewports |
| **NVIDIA Spark / GB10** *(later pass)* (Grace Blackwell ARM64 desktop) | **60 fps** | `≤ 16.6 ms` | `1.0×` (up to `1.25–1.5×` DPR) | `≤ 450` | 2K–4K CSM (2–3 cascades) | Full `high`/`ultra` Playkit Post; ensure ARM64/Linux Vulkan WebGPU adapter strings classify as `high`, not fallback `mid` |

## 2. Mobile Chip-Specific Optimization Rules (TBDR & Thermal Safety)

### Qualcomm Adreno (Adreno 7xx/8xx flagship, Adreno 6xx mid)
- **Tile-binning / FlexRender:** Every extra offscreen `RenderTarget` switch forces
  a tile resolve + DRAM store/load. Keep post-processing to **≤ 2–3 passes total**
  on mobile (scene → optional quarter-res bloom → fused display grade/tonemap).
- **Alpha overdraw kills 60 fps:** Foliage cards, grass strands, and smoke sprites
  must use tight alpha-cutout masks (`alphaTest`), distance culling, and low overlap.
- **Textures:** Ship KTX2 (ASTC 4×4/6×6 or ETC2) compressed maps at 512–1K; set
  anisotropy to `4` on mobile (`8` desktop).

### MediaTek Dimensity (ARM Mali-G7xx / Immortalis-G7xx/G9xx)
- **Texture-fetch & ALU sensitive:** Pack AO/Roughness/Metalness (`ORM` or `ARD`)
  into one RGBA texture—never sample 3 separate grayscale maps per material.
- **Avoid heavy per-pixel procedural noise loops:** Keep mobile/lean TSL materials
  to `≤ 2–3` cheap hash/noise ops or tiled detail maps instead of 4+ octave fBm.
- **Shadow casters:** Cull small props/distant buildings out of shadow passes; cap
  active dynamic `PointLight`s to `≤ 4` (prefer shader-space analytical lights /
  headlight cones and baked SH9 GI uniforms).

### Samsung Exynos (Xclipse 9xx AMD RDNA2/3 & Legacy Mali)
- **Shader compilation & pipeline stalls:** Never toggle `PointLight.visible`,
  `fog`, or material defines mid-gameplay (causes frame-freezing WGSL/GLSL
  recompiles). Keep light pools fixed-size and fade intensity to `0`.
- **Strict NaN/Inf hygiene:** Guard `pow(max(x, 1e-5), p)`, `sqrt(max(x, 1e-5))`,
  and `1.0 / max(denom, 1e-4)` across all TSL/GLSL shaders and clamp HDR inputs
  before tone mapping/bloom so RDNA/D3D11 drivers never poison bloom targets with
  black squares.
- **Thermal sustainability:** 60 fps for 10 seconds followed by thermal throttling
  to 28 fps is a failure. Target `< 13 ms` steady GPU work on mobile so sustained
  play stays locked at 60 fps.

## 3. Secondary Platform Notes (Optimize After Primary Targets)

- **Windows on ARM (Snapdragon X / Adreno X1–X2):** Desktop monitor resolutions
  paired with a tile-based Adreno laptop GPU over D3D12 WebGPU. Keep draw calls
  and MRT targets lean (Intel Arc `mid` budget), avoid x86-only native helpers,
  and rely on dynamic resolution scaling rather than stripping color grade/bloom.
- **NVIDIA Spark / GB10 (Blackwell ARM64):** Discrete/workstation-class GPU
  performance with unified memory, but runs on ARM64 Linux/Vulkan drivers. Match
  `gb10|blackwell|nvidia` explicitly so it gets the `high`/`ultra` tier instead
  of falling through to `mid` on an unrecognized ARM64 host.

## 4. Tier Classification Checklist

When touching tier detection (`services/gamePackages/tiers.ts`,
`games/apex/src/enginePerf.ts`, `games/ravencrest/src/main.ts`,
`games/era-clash-3d/src/main.ts`):
- **Primary optimization order:** Discrete Desktop (60 fps) → Intel Arc iGPU
  (35–60 fps) → Mobile (Qualcomm Adreno, MediaTek Mali/Immortalis, Samsung
  Exynos Xclipse/Mali at 60 fps) → *later:* Windows on ARM (Adreno X1/X2) &
  NVIDIA Spark / GB10.
- Explicitly recognize **Qualcomm Adreno**, **MediaTek Mali / Immortalis**,
  **Samsung Exynos Xclipse**, **Snapdragon Adreno X1/X2**, and **NVIDIA GB10 /
  Blackwell** (`xclipse|samsung|exynos|mali|immortalis|adreno|gb10|blackwell`).
- Target `16.7 ms` (60 fps) on capable mobile chips via dynamic resolution scaling
  (`0.65–0.85×`) + lean draw-call/pass budgets rather than hard-capping phones at
  30 fps (`33.3 ms`) by default.
- Never allow a visual feature to tank Intel Arc iGPU below 35 fps or discrete GPU
  below 60 fps—always add a zero-allocation lean path when adding high-tier FX.
