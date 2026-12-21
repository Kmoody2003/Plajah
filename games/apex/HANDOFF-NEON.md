# Handoff — Neon (Vegetation Assets & Variants)

- **Date:** 2026-12-19
- **Owner:** Neon (requested alongside Antigravity Strata lane by user)
- **Base revision:** `0803417f7` (handoff checkpoint) / current HEAD `a0f7a6a14`
- **Owned scope:** `games/apex/tools/foliage/`, `games/apex/src/foliage/`, `games/apex/tests/foliage.test.ts` (no edits to `region.ts`, `ezforest.ts`, `buildingShaders.ts`, `tsl/*`, `vite.config.mjs`, `package.json`, `public/`, or `playkit/world/radiance/`).

## Status summary

| Item | State | Notes |
| --- | --- | --- |
| Original procedural PBR botanical textures (`games/apex/tools/foliage/proceduralTextures.ts`, `mipCoverage.ts`) | implemented, tested | 100% first-party CC0 procedural art: 512×512 conifer & deciduous sprays (`col`, `nrm`, `rgh`, `thick`) with RGB edge dilation and alpha-coverage-preserving mipmaps (levels 0–6), plus 512×512 seamless periodic domain-warped Worley bark (`col`, `nrm`, `rgh`). |
| Procedural conifer & deciduous tree generator + variants (`games/apex/tools/foliage/generateAssets.ts`) | implemented, tested | Hero `conifer_douglas_fir` + `conifer_douglas_fir_b`, hero `deciduous_white_oak` + `deciduous_white_oak_b`. Irregular missing-sector whorls / asymmetric scaffold bays, bare bole stubs, watertight parallel-transport bark rings with socket tuck, root buttresses anchored to `y = -0.35 m`, 3D V-cupped arched sprays, baked canopy AO, per-vertex leaf thickness, and hierarchical pivot wind weights. 3 matching 3D LODs per variant. |
| Offline 8×8 hemi-octahedral impostor baker (`games/apex/tools/foliage/bakeEntry.ts`, `bakeImpostors.mjs`) | implemented, tested, visually inspected | Headless Chrome + SwiftShader WebGL2 baker producing 1024×1024 delit albedo+alpha AND tree-local normal+alpha atlases (64 views, 128×128 px/cell, tight vertex bounding sphere, RGB dilation). |
| Switchable runtime adapter (`games/apex/src/foliage/types.ts`, `adapter.ts`, `index.ts`) | implemented, tested | Version 1 contract (`meters`, `Y` up, `linear-srgb`), zero-copy `.bin` loader, WebGL2 PBR bark/leaf shaders (interior AO, leaf-thickness backlit SSS, pivot wind, rain wetness sheen), relightable 1/π Lambertian 8×8 impostor shader (2 tris), hysteresis LOD selector, and declarative `createFoliageTslSpec` descriptor for `tsl/worldTsl.ts`. |
| Lookdev capture harness (`games/apex/tools/foliage/compareEntry.ts`, `captureCompare.mjs`) | implemented, captured (Round 1 → 3) | Captures 10 / 35 / 90 / 200 m in sun and rain, 2×2 side views (0/90/180/270°), LOD0-vs-impostor side-by-side, wind pixel-diff check, texture sheet, and `comparison-report.json`. |
| Unit / acceptance tests (`games/apex/tests/foliage.test.ts`) | tested | 3/3 passing (manifest/rights, LOD bounds/AO/thickness/indices/impostors/hysteresis, mip-coverage & seamless bark seams). |
| Cliff Raceway scene integration / Intel Arc GPU FPS measurement | proposed | Needs integrator flag wiring (`?neonfoliage=0|1`) inside `ezforest.ts` / `worldTsl.ts` and measurement on actual Arc hardware. |

## Asset metrics (generated manifest v1)

| Variant | Height | Crown R | LOD0 tris | LOD1 tris | LOD2 tris | LOD3 impostor | Binary size |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `conifer_douglas_fir` (hero) | 25.648 m | 8.409 m | 9,736 | 7,138 | 2,632 | 2 tris (8×8, 1024², R=13.59 m, avgCov 24.9%) | 1,980.8 KiB |
| `conifer_douglas_fir_b` | 23.148 m | 7.008 m | 9,772 | 7,100 | 2,632 | 2 tris (8×8, 1024², R=12.36 m, avgCov 23.8%) | 1,978.5 KiB |
| `deciduous_white_oak` (hero) | 22.205 m | 12.963 m | 6,030 | 3,044 | 686 | 2 tris (8×8, 1024², R=15.40 m, avgCov 27.0%) | 1,010.3 KiB |
| `deciduous_white_oak_b` | 20.682 m | 15.649 m | 6,204 | 3,132 | 710 | 2 tris (8×8, 1024², R=15.07 m, avgCov 27.3%) | 1,044.1 KiB |

### Texture sizes & mip-coverage curve (cutoff 0.38)

- All bark & spray maps: **512×512 PNG** (14 texture files in `games/apex/src/foliage/generated/textures/`).
- All impostor atlases: **1024×1024 PNG** × 2 per variant (8 files in `games/apex/src/foliage/generated/impostors/`).
- `conifer_spray` mip coverage: `L0=32.7% L1=32.7% L2=32.7% L3=32.7% L4=32.8% L5=32.8% L6=32.8%`
- `deciduous_spray` mip coverage: `L0=43.0% L1=43.0% L2=43.0% L3=43.1% L4=43.1% L5=43.0% L6=43.8%`

### Source rights

- **100% original Plajah procedural geometry & textures** generated offline by `games/apex/tools/foliage/generateAssets.ts`, `proceduralTextures.ts`, and `bakeImpostors.mjs` (first-party / CC0 internal asset — zero external image scans or third-party meshes bundled).
- Existing `public/games/ravencrest/assets/trees/SOURCES.md` CC0 Poly Haven / TextureCan bark references remain untouched and available if the integrator prefers scanned bark swaps later.

## Lookdev rounds & captures (`games/apex/tools/foliage/captures/`)

- **Round 1 → 2:** Fixed white specular flashes on dry oak leaves, corrected 1/π Lambertian brightness mismatch on impostors (matched LOD0 closely), lifted rain ambient/exposure so rain silhouettes read lush/misty instead of crushed black, tightened bounding-sphere impostor packing (`avgCov` 14% → 25–27%), replaced periodic-grid ground dots with PRNG turf, eliminated `/favicon.ico` 404 (0 browser errors), and fixed `lod0_vs_impostor` camera-right separation at 90° yaw.
- **Round 2 → 3:** Replaced per-segment bark ring frames with continuous parallel-transport rings + fork socket tuck, eliminating horizontal sky-slit gaps across the oak trunk at 10 m close-up; raised dry leaf roughness floor (`0.62`) and lowered normalScale (`0.42`).
- **Wind verification (Round 3):** `t0_vs_t1_3_pct = 12.15%`, `t0_vs_t2_6_pct = 10.35%` pixel change at 36 m while trunks remain planted at `y = -0.35 m`.
- **Key captures:** `pair_{10,35,90,200}m_{sun,rain}.png`, `side_views_{conifer,deciduous}.png`, `lod0_vs_impostor_{conifer,deciduous}.png`, `wind_t0.png`, `wind_t1_3.png`, `textures_preview.png`, `comparison-report.json`.

## Exact test & build commands / results

```powershell
# Asset generation + impostor bake + visual captures
node node_modules/tsx/dist/cli.mjs games/apex/tools/foliage/generateAssets.ts
node games/apex/tools/foliage/bakeImpostors.mjs
node games/apex/tools/foliage/captureCompare.mjs

# Unit & regression suite (exit 0: 22/22 passed after tightening LOD2 scale & deciduous AO bound)
node node_modules/tsx/dist/cli.mjs --test games/apex/tests/foliage.test.ts
node node_modules/tsx/dist/cli.mjs --test games/apex/tests/strata.test.ts games/apex/tests/viewDetail.test.ts games/apex/tests/probeGrid.test.ts games/apex/tests/cliffFoliage.test.ts games/apex/tests/ironportLighting.test.ts

# Typecheck (0 errors in strata or foliage; pre-existing errors elsewhere in apex)
npm run typecheck:apex

# Temporary Vite production build (exit 0, 694 modules, 1m 19s; public/games/apex/play untouched)
$dest = Join-Path $env:TEMP ("apex-verify-" + [guid]::NewGuid())
npm run apex:build -- --outDir $dest
```

## Touched / created files

- `games/apex/src/foliage/types.ts` (new)
- `games/apex/src/foliage/adapter.ts` (new)
- `games/apex/src/foliage/index.ts` (new)
- `games/apex/src/foliage/generated/foliage-manifest.json` + 4 `.bin` files + 14 `textures/*.png` + 8 `impostors/*.png` (new)
- `games/apex/tools/foliage/mipCoverage.ts` (new)
- `games/apex/tools/foliage/proceduralTextures.ts` (new)
- `games/apex/tools/foliage/generateAssets.ts` (new)
- `games/apex/tools/foliage/bakeEntry.ts` (new)
- `games/apex/tools/foliage/bakeImpostors.mjs` (new)
- `games/apex/tools/foliage/compareEntry.ts` (new)
- `games/apex/tools/foliage/captureCompare.mjs` (new)
- `games/apex/tools/foliage/captures/*.png` + `comparison-report.json` (new)
- `games/apex/tests/foliage.test.ts` (new)
- `games/apex/HANDOFF-NEON.md` (new)

## Flags & integration contract

- No global flag enabled; current `ezforest.ts` path stays default.
- Proposed integrator flag: `?neonfoliage=0|1` (default `0`).
- Assets obey `units: 'meters'`, `upAxis: 'Y'`, `colorSpace: 'linear-srgb'`, `version: 1`.

## Open issues & honest untested items

- **LOD2 capture staleness after final clamp:** To prevent `deciduous_white_oak` LOD2 height from drifting +2.5 m above LOD0, LOD2 `sizeBoost` was tightened from `1.74 → 1.38` (and LOD1 `1.26 → 1.18`) and `generateAssets.ts` + `foliage.test.ts` were re-run (3/3 pass, existing LOD0 impostors preserved). `captures/pair_35m_*.png` and `captures/pair_90m_*.png` were captured right before that final clamp — re-run `node games/apex/tools/foliage/captureCompare.mjs` if pixel-updated LOD1/LOD2 stills are wanted.
- **Minor pale specular shimmer on upper-left deciduous cluster:** At 35 m sun/rain, steep `DoubleSide` cards facing the sun directly still show subtle sage-white glints (looks fine as wet sheen in rain, slightly bright in sun). Adding explicit vertex tangents or `alphaToCoverage` in WebGPU/TSL will remove this cleanly.
- **WebGPU/TSL runtime material not yet wired:** `createFoliageTslSpec` is defined, but actual `MeshStandardNodeMaterial` + `worldTsl.ts` shader integration belongs to the integrator.
- **No Arc/discrete/mobile FPS measurement yet:** Captures ran on headless Chrome + SwiftShader (software rasterizer), so frame timings are not representative of Intel Arc hardware.

## Next executable step

1. Integrator wires `loadFoliageRuntimeHandle` / `createFoliageTslSpec` behind `?neonfoliage=1` on **Cliff Raceway**, keeping the existing `EzTreeField` fallback when `0`.
2. Re-run `node games/apex/tools/foliage/captureCompare.mjs` to refresh LOD1/LOD2 stills after the `1.18/1.38` clamp, then run Gemini's baseline + enabled perf capture on Intel Arc hardware over three identical laps.

## Session 2 | 2026-12-19

- **Context check:** Confirmed `RENDERING_HANDOFF.md` Checkpoints 02–05 are present; integrator wired `heroTrees.ts` (seeds `107` and `409`) directly into `EzTreeField` (verified in `ApexHeroPreview.png` and `heroTrees.test.ts`). Left `heroTrees.ts`, `fronds.ts`, and all integrator files untouched.
- **Status:** Outer-ring 8×8 impostor adapter, specular glint fix, refreshed post-clamp LOD1/LOD2 stills, and layered forest-grove previews **implemented, tested, and visually inspected**.
- **Touched / created files:**
  - `games/apex/src/foliage/impostorRing.ts` (new): single-draw-call `InstancedMesh` outer-ring adapter for baked 8×8 hemi-octahedral albedo+normal atlases, aligned directly to `trees.ts`'s `cardLodUniforms.uNearR` IGN cross-fade band (`uNearR - 12 .. uNearR + 14`), with per-instance yaw normal rotation, `1/π` Lambertian sun/sky/SSS lighting, rain wetness sheen, `FogExp2` mist, and `createImpostorRingTslSpec`.
  - `games/apex/src/foliage/index.ts` (updated): exports `impostorRing`.
  - `games/apex/src/foliage/adapter.ts` (updated): lowered leaf `normalScale` (`0.42 → 0.28`) and damped dry grazing specular (`reflectedLight.directSpecular *= mix(0.20, 0.68, uWet)`), **eliminating** the pale sage-white glints visible on upper oak leaves at 35 m.
  - `games/apex/tools/foliage/compareEntry.ts` & `captureCompare.mjs` (updated): added `mode=grove` previewing all 4 hero/B 3D variants + 48 instanced 8×8 outer-ring impostors flanking a wet/dry corridor (`grove_sun.png`, `grove_rain.png`), and refreshed all `pair_*` / `side_views_*` / `lod0_vs_impostor_*` stills post-`1.18/1.38` clamp.
  - `games/apex/tests/foliage.test.ts` (updated): added `createImpostorRingTslSpec` contract assertions.
- **Capture results (`captureCompare.mjs`, 0 browser errors):**
  - `pair_35m_sun.png` & `pair_90m_sun.png`: refreshed post-clamp; matching height & silhouette, zero white leaf glints.
  - `grove_sun.png` & `grove_rain.png`: `28,134` tris, `21` draws (8 near 3D trees across all 4 variants + 48 instanced impostors in 2 draws receding into rain mist & aerial perspective).
  - Wind delta: `t0_vs_t1_3_pct = 10.88%`, `t0_vs_t2_6_pct = 9.3%`.
- **Regression suite:** All 12 Apex rendering test files **48/48 passed in 6.3 s** (including `heroTrees.test.ts` and `fronds.test.ts`).
- **Next executable step:** Integrator wires `createImpostorRingBatch` / `createImpostorRingTslSpec` to `cardLodUniforms.uNearR` (replacing or augmenting the outer sprite ring for hero trees behind a switchable flag) and runs three identical laps comparing `heroTrees=0` vs `heroTrees=1` on Intel Arc hardware.

## Job C | `impostorRing.ts` WebGPU/TSL + WebGL2 integration note for Claude (`?impostorRing=1`)

- **Scope:** covers **only** the outer sprite-card ring beyond `cardLodUniforms.uNearR` (replacing/augmenting `trees.ts` cards) — NOT `EzTreeField` far trees handled by `TreeAtlasBatch`.
- **WebGPU/TSL API:** `createImpostorRingNodeMaterial(variant, { albedo, normal }, opts)` (`MeshStandardNodeMaterial` built with `three/tsl`, exported from `games/apex/src/foliage/impostorRing.ts`). Keep `createImpostorRingBatch(...)` for the WebGL2 fallback.
- **Uniforms read:** `uNearR` (`cardLodUniforms.uNearR` or a TSL `uniform()` node — live refs exposed at `mat.userData.impostorRingUniforms`), `uTime`, `uWind`, `uWet`; fades in across `[uNearR - fadeInnerM (12), uNearR + fadeOuterM (14)]` with `ign >= 1.0 - fadeIn` (exact complement to `treeAtlas.ts`'s fade-out `ign < 1.0 - fadeOut`).
- **Geometry / per-instance inputs:** `PlaneGeometry(1, 1)` `InstancedMesh` (one draw per variant/species) with identity `instanceMatrix` and two `InstancedBufferAttribute`s:
  - `aPosScale` (`vec4`): `(x, y, z, scale)` in world metres, Y up (`scale: 1` = native variant height).
  - `aYawTint` (`vec2`): `(yawRad, tintScalar)` (rotates view vector `-yaw` into tree-local hemi-oct frame and normal `+yaw` back to world; cell UV `uv * 0.976 + 0.012` matches `treeAtlas.ts`).
- **Load failure fallback:** require BOTH `albedo` and `normal` textures + `variant.impostor` before creating the ring mesh/material; on any fetch/decode error or missing metadata, catch, warn once, skip adding the ring, and leave existing `trees.ts` cards active.
- **Cleanup:** caller disposes `albedo`/`normal` textures; call `ring.dispose()` or `geo.dispose(); mat.dispose()` when rebuilding a field.
- **Verification:** `games/apex/tests/foliage.test.ts` (4/4 pass) compiles `createImpostorRingNodeMaterial` via `WebGPURenderer.backend.createNodeBuilder` (`@vertex`, `@fragment`, 2 `textureSample`s, zero `NaN`/`undefined`/`Infinity`). Runtime rendering of `?impostorRing=1` in Apex is untested until wired by Claude.
