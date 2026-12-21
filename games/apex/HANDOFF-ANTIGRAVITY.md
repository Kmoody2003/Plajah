# Handoff — Antigravity (Strata Prototype)

- **Date:** 2026-12-19
- **Owner:** Antigravity
- **Base revision:** `0803417f7` (handoff checkpoint) / current HEAD `a0f7a6a14`
- **Owned scope:** `playkit/world/strata/` and `games/apex/tests/strata.test.ts` (no edits to `region.ts`, `ezforest.ts`, `buildingShaders.ts`, `tsl/*`, `vite.config.mjs`, `package.json`, or `playkit/world/radiance/`).

## Status summary

| Item | State | Notes |
| --- | --- | --- |
| Strata v1 manifest & cluster contract (`playkit/world/strata/types.ts`) | implemented, tested | World metres, Y up, linear RGB, `STRATA_VERSION = 1`. Stores parent, contiguous `[childStart, childCount)` range, `materialId`, tight AABB + bounding sphere, monotonic geometric `error`, 4-byte-aligned `byteOffset` / `byteLength`. |
| Offline static tower cluster builder (`playkit/world/strata/builder.ts`) | implemented, tested | Multi-material 18-floor tower fixture (`architectural_concrete`, `bronze_mullion`, `curtain_glass`, 17,032 source tris → 299 clusters: 224 leaves, 75 internal, 1,036.9 KiB contiguous binary). Deterministic voxel vertex clustering simplification with measured monotonic error + JSON manifest encoder/decoder + direct byte-range unpacker. |
| Projected-pixel-error selector, hysteresis & LRU residency cache (`playkit/world/strata/selector.ts`) | implemented, tested | Split threshold `T * h` / collapse threshold `T / h` (`h = 1.15`). Keeps parent pinned & resident until ALL selected children are `ready` (zero holes, zero parent+child overlap). Enforces `maxResidentBytes` LRU eviction without evicting pinned active cut. Handles GPU device loss with safe root fallback and recovery. |
| WebGPU compute traversal shader & parity harness (`playkit/world/strata/webgpuCompare.ts`) | implemented, tested (CPU reference parity only) | Real WGSL `@compute @workgroup_size(64)` shader + 64-byte `ClusterGpu` packer + `runWebGpuStrataTraversal(device, ...)` helper + pure-TS WGSL-semantics reference kernel. GPU dispatch timing is **not yet measured** (`measuredOnGpu: false`). |
| Unit / acceptance test suite (`games/apex/tests/strata.test.ts`) | tested | 6/6 tests passing under Node `tsx`. |
| Live tower integration in Apex scene / Intel Arc GPU measurement | proposed | Needs integrator wiring onto one Ironport tower behind a switchable flag and live WebGPU compute dispatch measurement on Arc hardware. |

## Touched / created files

- `playkit/world/strata/types.ts` (new)
- `playkit/world/strata/builder.ts` (new)
- `playkit/world/strata/selector.ts` (new)
- `playkit/world/strata/webgpuCompare.ts` (new)
- `playkit/world/strata/index.ts` (new)
- `games/apex/tests/strata.test.ts` (new)
- `games/apex/HANDOFF-ANTIGRAVITY.md` (new)

## Flags & integration contract

- No global flag enabled in `region.ts` or any shared entry point yet; existing static building rendering stays default.
- Proposed integrator flag: `?strata=0|1` (default `0`).
- Data contract: `units: 'meters'`, `upAxis: 'Y'`, `colorSpace: 'linear-srgb'`, `version: 1`, vertex stride 32 B (`pos3 + nrm3 + uv2` float32), `uint16`/`uint32` indices padded to 4-byte cluster boundaries.

## Exact test commands & results

```powershell
node node_modules/tsx/dist/cli.mjs --test games/apex/tests/strata.test.ts
```

Result (exit 0):
- `[strata] tower: 299 clusters (224 leaves, 75 internal), 1036.9 KiB binary, source tris=17032`
- `[strata] CPU vs WGSL-kernel parity OK (full cut=224 clusters, cpu=1.779ms, refKernel=2.584ms, measuredOnGpu=false)`
- 6 passed, 0 failed (`duration_ms 50168.416`, includes `tsx` startup overhead).

## Open issues & honest untested items

- **Not yet tested on live WebGPU hardware:** `runWebGpuStrataTraversal` has NOT been dispatched on a real `GPUDevice` (Intel Arc / discrete / mobile). Only the WGSL-semantics reference kernel parity was tested in Node.
- **T-junction cracks at cross-LOD boundaries:** Per-cluster voxel vertex clustering does not yet lock shared border vertices between neighboring clusters (`error` is monotonic and parent/child cut has zero missing leaves, so coverage is complete, but close-up visual seams between adjacent coarse/fine clusters should be inspected visually once wired into a viewer).
- **Single-material per cluster tree:** Currently emits 1 root cluster per material (3 roots for the 3-material tower). Fine for batching, though a future mixed-material proxy root may reduce far-distance draw calls further.
- **Frustum-culling parity:** Optional frustum planes exist in `selector.ts`; `webgpuCompare.ts` WGSL shader does not yet test frustum planes (parity test ran without frustum planes).
- **Apex `typecheck:apex`:** 0 errors in `playkit/world/strata/` or `games/apex/src/foliage/` (pre-existing errors remain elsewhere in `games/apex/src/` and `playkit/`).
- **Apex temporary Vite production build:** `apex:build -- --outDir $dest` passed (`exit 0`, 694 modules transformed, `1m 19s`; `public/games/apex/play` untouched).

## Next executable step

1. Add a small browser WebGPU spike (or mount inside `games/apex/arch-lab.html` behind `?strata=1`) that uploads `buildStaticTowerFixture(18)` via `packStrataGpuBuffers`, executes `runWebGpuStrataTraversal(device, ...)`, verifies `exactMatch === true` against `selectStrataCut`, and records real GPU timestamp-query dispatch ms vs CPU ms on Intel Arc and discrete GPU.
2. Add border-edge pinning in `simplifyByVoxelClustering` (lock boundary vertices shared with adjacent clusters) before visual tower integration.

## Session 2 | 2026-12-19

- **Status:** Border-edge pinning, frustum-culling WGSL parity, watertight HLOD box proxies, and live Chrome SwiftShader WebGPU compute spike **implemented, tested, and visually inspected**. Not yet wired into Ironport or measured on actual Intel Arc hardware.
- **Touched / created files:**
  - `playkit/world/strata/builder.ts` (updated): boundary-edge vertex pinning (`findBoundaryVertexMask`) inside `simplifyByVoxelClustering` + watertight outward-CCW child-AABB HLOD box proxy fallback (`buildChildBoxesProxy`) whenever voxel clustering drops `< 72%` surface area (source tower binary `1,036.9 KiB → 1,114.2 KiB`).
  - `playkit/world/strata/webgpuCompare.ts` (updated): added 6-plane frustum culling (`frustumPlanes: array<vec4<f32>, 6>`, `isOutsideFrustum`) matching `selector.ts` in both `STRATA_TRAVERSAL_WGSL` and `simulateParallelKernelCut`, plus uniform buffer packing in `runWebGpuStrataTraversal`.
  - `games/apex/tests/strata.test.ts` (updated): added half-plane and full behind-camera frustum-culling parity checks.
  - `games/apex/tools/strata/towerSpikeEntry.ts` & `towerSpike.mjs` (new): isolated browser submission spike rendering packed byte-range slices across `far`, `mid`, `near`, `heatmap`, `seam`, and `deviceloss` fallback views, plus live `navigator.gpu` compute execution.
  - `games/apex/tools/strata/captures/*.png` + `strata-spike-report.json` (new).
- **Live WebGPU compute verification (Chrome SwiftShader software WebGPU, NOT Intel Arc):**
  - `available: true`, `measuredOnGpu: true`, **`exactMatch: true`** (`gpuClusterCount: 221 === cpuClusterCount: 221`, `dispatchMs: 196.1` including first-time pipeline compile & readback).
  - Earlier pre-proxy cut (`125 === 125`, `dispatchMs: 203`).
- **Tower spike captures (`towerSpike.mjs`, 0 errors, `holes=0` on every view):**
  - `tower_far.png`: `17/299` clusters, `1,242` tris, `18` draws (solid silhouette — eliminated shredded voxel pancakes).
  - `tower_mid.png` / `tower_heatmap.png`: `221/299` clusters, `16,795` tris, `222` draws.
  - `tower_near.png` / `tower_seam.png`: `224/299` clusters, `17,032` tris (crisp concrete/bronze/glass bays, zero seams).
  - `tower_deviceloss.png`: `3/299` root clusters, `304` tris, `4` draws, `fallback=true` (solid, zero blank screen).
- **Open visual polish issue:** Because `bronze_mullion` child AABBs wrap slightly outside `curtain_glass`, the solid bronze box proxy covers the blue glazing on `tower_deviceloss.png` (and on one `L1` mullion patch in `tower_mid.png`). Next step: exclude thin structural mullion frames from solid outer-box expansion (or bake a composite glass/mullion color onto the proxy box) and wire one Ironport tower behind `?strata=1` on real Arc hardware with timestamp queries.
- **Regression suite:** All 12 Apex rendering test files (`strata`, `foliage`, `heroTrees`, `fronds`, `viewDetail`, `probeGrid`, `cliffFoliage`, `ironportLighting`, `districtLight`, `localRadiance`, `radianceMap`, `renderBudget`) **48/48 passed in 6.3 s**.

## Session 3 | 2026-12-19

- **Context check:** Confirmed `RENDERING_HANDOFF.md` Checkpoint 06 and integrator files `playkit/world/strata/pack.ts` (`StrataPack`), `games/apex/src/ironportStrataStream.ts` (`TowerStream`), `games/apex/src/foliage/treeAtlas.ts` (`TreeAtlasBatch`), `games/apex/tests/ironportStrata.test.ts`, and `games/apex/tests/treeAtlas.test.ts` are now present. Left all integrator files untouched (no duplication of `StrataPack` or `TreeAtlasBatch`).
- **Status:** Sparse-frame HLOD proxy fix (`proxyKind: 'frame'`) and fenced virtual texture atlas uploader (`VirtualAtlasRuntime` built on `TexturePages` from `renderBudget.ts`) **implemented, tested, and visually verified**.
- **Touched / created files:**
  - `playkit/world/strata/types.ts` (updated): added optional `proxyKind?: 'solid' | 'frame'` on `StrataSourcePart`.
  - `playkit/world/strata/builder.ts` (updated): added `buildPerimeterFrameProxy` (4 corner piers + sill/cornice collar, 72 tris max) and tagged `bronze_mullion` in `buildStaticTowerFixture` with `proxyKind: 'frame'` (binary `1,158.3 KiB`).
  - `playkit/world/strata/atlasPageCache.ts` (new, exported via `playkit/world/strata/index.ts`): tiled virtual atlas manifest, permanently pinned slot `0` coarse fallback tile, gutter-trimmed UV mapping, pre-eviction byte fetch & validation (failed/truncated fetches never evict a live resident tile), GPU fence-gated physical slot reuse, `Uint16Array` page table, and `VIRTUAL_ATLAS_LOOKUP_WGSL`.
  - `games/apex/tests/atlasPageCache.test.ts` (new): tests fallback slot 0, UV gutters, fenced deferral, fence-retired reuse, and truncated-fetch rollback.
- **Visual verification (`towerSpike.mjs`, 0 errors, `holes=0`):**
  - `tower_mid.png`: `221/299` clusters, `16,819` tris — upper-right `L1` frame patch now shows clean blue glazing right through the bronze corner piers.
  - `tower_far.png`: `10/299` clusters, `598` tris, `11` draws — solid architectural tower silhouette.
  - `tower_deviceloss.png`: `3/299` roots, `264` tris, `4` draws, `fallback=true` — solid concrete/glass silhouette (zero blank screen, bronze no longer swallows the tower).
  - Live WebGPU compute probe (Chrome SwiftShader software WebGPU, **not** Intel Arc): `measuredOnGpu: true`, `exactMatch: true` (`221 === 221`, `dispatchMs: 168.3`).
- **Remaining open items:**
  - `architectural_concrete` floor spandrel bands still expand to solid concrete boxes over the glass core at `tower_far.png` / `tower_deviceloss.png` (next refinement: tag spandrel-only slab clusters or use `proxyKind: 'frame'` on perimeter spandrels so blue glass stays visible on far cuts too).
  - `VirtualAtlasRuntime` is not yet wired to a live WebGPU/WebGL2 `DataTexture` page-table shader or real district tiled asset files (needs tiled texture bake + integrator material lookup).
  - Real Intel Arc, discrete GPU, and mobile timing measurements are still outstanding.

## Session 4 (Jobs A, B, C) | 2026-12-19

- **Integrator ownership respected:** No edits to `region.ts`, `ezforest.ts`, `buildingShaders.ts`, `tsl/*`, `playkit/render/*`, `playkit/world/radiance/*`, `vite.config.mjs`, `package.json`, `public/`, `ironportStrataStream.ts`, `strata/pack.ts`, `foliage/heroTrees.ts`, `foliage/treeAtlas.ts`, or `ironportStrata.json/.bin`.

### Job A — Performance harness (`games/apex/tools/perf/`, `games/apex/tests/perfHarness.test.ts`)
- **Files created/updated:**
  - `games/apex/tools/perf/stats.mjs` — `computeFrameStats` (with stall filtering `< 500 ms` + unfiltered fallback with `usedUnfilteredFallback: true` when **every** frame is `>= 500 ms`), `buildClosedPathMetrics`, `samplePathPose`, `computeNoiseFloor`, `compareReports`, `formatComparisonTable`.
  - `games/apex/tools/perf/run.mjs` — `run.mjs <tag> [query] [--headed] [--warmupSec=20] [--laps=3] [--lapSec=12] [--url=http://127.0.0.1:4333] [--outDir=D:/plajah-tmp/perf] [--width=1280] [--height=720] [--camHeight=6] [--lead=28] [--no-lock] [--loadTimeoutMs=120000]`. Checks free space on `D:` (`>= 256 MiB`), acquires/releases `D:/plajah-tmp/browserlock/lock.mjs` in `try/finally`, uses non-overlapping 15 s boot heartbeats, locks clear weather (`setTod('clear')` + `regionViewer.wx.setWeather('clear', false, true)`), flies `window.coursePaths().ironport_grand_circuit` via `regionViewer.cam(...)` (released in `finally`), records rAF deltas (`p50/p95/p99/fps/>16.67/>33`), `calls/triangles`, `heroTrees/atlasTrees/strata`, `performance.memory`, `coldLoadMs`, `backend/tier`, and probes `timestamp-query` / `EXT_disjoint_timer_query_webgl2` without ever estimating GPU time.
  - `games/apex/tools/perf/compare.mjs` — `compare.mjs <a> <b> [--dir=D:/plajah-tmp/perf] [--noise=<n1>,<n2>]`.
  - `games/apex/tests/perfHarness.test.ts` — **3/3 passed** (`0.98 s`), covering stall filtering, all-slow unfiltered fallback, closed-path lap wrapping, noise-floor flagging, and missing-counter reporting.
- **End-to-end headless SwiftShader smoke check (harness verification ONLY — NOT Arc FPS):**
  - Ran `node games/apex/tools/perf/run.mjs smoke_base_off "webgl=1&tier=mid&strata=0&heroTrees=0&treeAtlas=0" --warmupSec=5 --laps=3 --lapSec=5 --loadTimeoutMs=600000` (exit 0).
  - Saved `D:\plajah-tmp\perf\smoke_base_off.json`: `backend=webgl2`, `tier=mid`, `coldLoadMs=437905` (`7.3 min` software boot), `path.points=700`, `lengthM=4195.9`, `callsMean=476.63`, `trianglesMean=2295209.38`, `counters.{heroTrees:[], atlasTrees:[], strata:[]}`, `frameBudgetReport={p50:258.3, p95:456.1, fps:3.43}`, `gpuTime={supported:true, measuredMs:null}` (timer extension exposed; pass-level query not wired in `region.ts`), `memory={usedJSHeapMB:1553.65, totalJSHeapMB:1598.68, jsHeapLimitMB:4192}`, `consoleErrors=["console: Failed to load resource: net::ERR_CONNECTION_RESET"]`.
  - Verified `compare.mjs smoke_base_off smoke_base_off --noise=smoke_base_off,smoke_base_off` prints clean aligned deltas (exit 0).
  - **Bug found & fixed right after `smoke_base_off.json`:** On SwiftShader every rAF delta exceeded `500 ms` (`droppedStalls=9`, leaving `count=0`, `p50=0, fps=0`), and `missingCounters` was `[]` when `gpuTime.measuredMs === null`. Fixed both in `stats.mjs` + `run.mjs` and verified via `perfHarness.test.ts` (3/3 pass) and `node --check run.mjs` (not re-run for another 7.3 min headless boot).
- **Exact `--headed` commands for Kenne on Intel Arc (NOT yet executed on real Arc hardware):**
  ```powershell
  node games/apex/tools/perf/run.mjs arc_noise_1 "tier=mid" --headed --warmupSec=20 --laps=3 --lapSec=12
  node games/apex/tools/perf/run.mjs arc_noise_2 "tier=mid" --headed --warmupSec=20 --laps=3 --lapSec=12
  node games/apex/tools/perf/run.mjs arc_base_off "tier=mid&strata=0&heroTrees=0&treeAtlas=0" --headed --warmupSec=20 --laps=3 --lapSec=12
  node games/apex/tools/perf/run.mjs arc_base_def "tier=mid" --headed --warmupSec=20 --laps=3 --lapSec=12
  node games/apex/tools/perf/run.mjs arc_rad_on "tier=mid&radiance=local" --headed --warmupSec=20 --laps=3 --lapSec=12
  node games/apex/tools/perf/compare.mjs arc_base_off arc_base_def --noise=arc_noise_1,arc_noise_2
  node games/apex/tools/perf/compare.mjs arc_base_def arc_rad_on --noise=arc_noise_1,arc_noise_2
  ```
- **Why full 4-run matrix was not run on SwiftShader:** One software boot takes ~7.3 min (`>30 min` holding the shared browser lock for software-rasterized noise). Run the `--headed` commands above on Arc for real baselines.

### Job B — Strata far-cut & device-loss blue glass
- **Root causes fixed (`playkit/world/strata/builder.ts`):**
  1. Split `concrete` into `architectural_concrete` (podium, colonnade piers, penthouse — `proxyKind: 'solid'`) and `concrete_spandrel` (thin floor slabs — `proxyKind: 'frame'`).
  2. Added `> 8.0 m` void breaks in `groupSpatially` and `hasLargeVoid` guard in `simplifyByVoxelClustering`.
  3. Fixed `splitTriangles` to split at the widest empty void `> 4.0 m` using per-triangle AABB intervals (eliminated `GC 28`, a single leaf previously bridging `podium_top` at `8.4 m` and `penthouse` at `77.5–79.9 m`).
- **Tests:** `strata.test.ts` **6/6 passed** (`1.45 s`, `280 clusters`, `209 leaves`, `71 internal`, `1151.5 KiB`); `ironportStrata.test.ts` **4/4 passed** (`3.38 s`).
- **Visual verification (`towerSpike.mjs`, Chrome SwiftShader, exit 0, `holes=0` on every view):**
  - `tower_far.png`: `clusters=8/280`, `tris=454`, `draws=9`, `holes=0` — **blue curtain glass cleanly visible** across the shaft between podium (`0–8.4 m`) and rooftop penthouse (`77.5–82.3 m`).
  - `tower_mid.png`: `clusters=206/280`, `tris=16,819`, `draws=207`, `holes=0`.
  - `tower_deviceloss.png`: `clusters=4/280`, `tris=232`, `draws=5`, `fallback=true`, `holes=0` — blue glass core + podium + penthouse + slim perimeter spandrel/mullion cages.
  - Live SwiftShader WebGPU compute probe: `available: true, measuredOnGpu: true, exactMatch: true, dispatchMs: 314.8, gpuClusterCount: 206, cpuClusterCount: 206`.
  - Minor cosmetic follow-up: `bronze_mullion` outer frame cage spans the wider podium lip width (`27 × 23 m`, `8.4–91.2 m`) around the narrower shaft (`18 × 14 m`); transparent, glass reads cleanly.
- **Note for Claude — should `ironportStrata.json/.bin` be re-baked with `bakeStrataTowers.ts`?**
  - **Yes, recommended** (not required for correctness) if you want boundary-edge seam pinning, watertight box proxies, and void-aware splitting baked into pilots `IPT-111`, `IPT-029`, and `IPT-231`.
  - In `games/apex/tools/bakeStrataTowers.ts`, optionally pass `proxyKind: 'frame'` for sparse trim/frame materials present in `ironportStrata.json`: `b_bronze`, `b_titanium`, `b_timber_louver` (so coarse parent HLOD proxies above `maxTrisPerCluster: 2048` never cover `b_glass_warm`, `b_glass_obsidian`, or `b_stained_glass`).

### Job C — `impostorRing.ts` WebGPU/TSL material & usage note
- Added `createImpostorRingNodeMaterial(variant, maps, opts)` (`MeshStandardNodeMaterial` using `three/tsl`) in `games/apex/src/foliage/impostorRing.ts`, keeping `createImpostorRingBatch` for WebGL2. Matches `treeAtlas.ts` hemi-octahedral frame selection and `0.976 + 0.012` cell UV margin, with complementary IGN fade (`ign >= 1.0 - fadeIn`) beyond `cardLodUniforms.uNearR`.
- Updated `games/apex/HANDOFF-NEON.md` with the integration note and verified WGSL node compilation (`@vertex`, `@fragment`, 2 `textureSample`s, no `NaN`/`undefined`/`Infinity`) in `games/apex/tests/foliage.test.ts` (**4/4 passed**). Runtime `?impostorRing=1` rendering in Apex is untested until wired by Claude.

## Session 5 | 2026-12-19

- **Context check:** Read `HANDOFF-OWNER-CLAUDE.md` and `RENDERING_HANDOFF.md` Checkpoint 07 (updated 23:07). Noted Kenne's decision keeping `treeLod`, `groveLight`, `treeAtlas`, `strata` (high), and `heroTrees` (mid/high) on by default and Claude's 5-flag comparison list (`strata=0&heroTrees=0&treeAtlas=0&treeLod=0&groveLight=0`). All work stays strictly inside owned paths.
- **Strata frame cage tightening (`playkit/world/strata/builder.ts`):**
  - Moved the wide `27 × 23 m` podium lip, `15.2 × 12 m` parapet, and spire into `architectural_concrete` so `bronze_mullion` bounds (`X [-9.3, 9.3]`, `Y [9.1, 77.5]`) hug the `curtain_glass` shaft (`X [-8.8, 8.8]`, `Y [9.3, 77.3]`).
  - Re-passed `strata.test.ts` **6/6** (`284` clusters, `212` leaves, `72` internal, `1172.1 KiB`).
  - Re-ran `towerSpike.mjs` (Chrome SwiftShader, exit 0, `holes=0` everywhere, WebGPU compute **`exactMatch: true`**, `212 === 212`, `dispatchMs: 187.3`):
    - `tower_far.png` (`8/284`, `498` tris, `9` draws) — wide outer wireframe cage is **gone**; crisp podium + blue glass shaft + slim mullions + crown.
    - `tower_mid.png` (`212/284`, `17,032` tris) — full detail.
    - `tower_deviceloss.png` (`4/284`, `276` tris, `fallback=true`) — tight blue glass shaft inside slim frame cages.
  - Note: in `tower_far.png` / `tower_deviceloss.png`, the rooftop `penthouse + parapet + spire` merges into one `15.2 × 12 × 13.7 m` crown box (clean silhouette; optional future split if a stepped crown/thin spire is wanted at far LOD).
- **Virtual atlas GPU/TSL adapter (`playkit/world/strata/atlasTextureAdapter.ts`, new):**
  - Kept separate from `playkit/world/strata/index.ts` so pure-TS workers never import Three.js.
  - Wraps `VirtualAtlasRuntime` with portable `RGBA8` `DataTexture`s (`atlasTex`: `LinearFilter` + `ClampToEdgeWrapping`; `pageTableTex`: `NearestFilter` storing `[slotX, slotY, mipLevel, resident?255:0]`, supporting up to `256 × 256` slots without integer-sampler extensions) plus `sampleNode(virtualUv)` using `three/tsl`.
  - Extended `games/apex/tests/atlasPageCache.test.ts` (**2/2 passed**): verifies slot-0 fallback, sub-rect copies, RGBA8 page-table sync, and offline WGSL compilation (`textureLoad(` for page table, `textureSample(` for physical atlas, zero `NaN`/`undefined`/`Infinity`).
  - Untested: not yet wired to real tiled district textures or rendered live in WebGPU/WebGL2.
- **Perf matrix runner & request-failure logging (`games/apex/tools/perf/runMatrix.mjs`, new; `run.mjs` updated):**
  - Added `requestfailed` URL/error logging in `run.mjs` so future `net::ERR_CONNECTION_RESET` entries identify the exact resource URL.
  - Added `runMatrix.mjs` with `--preset=arc` (`noise_1`, `noise_2`, `all_off` = `strata=0&heroTrees=0&treeAtlas=0&treeLod=0&groveLight=0`, `base_def`, `rad_on`) and `--preset=adaptive` (`adaptiveDetail=0` vs `1` + noise pair). Both presets verified via `--dry-run --headed` and `node --check`.
  - **One-command headed Arc runs for Kenne:**
    ```powershell
    node games/apex/tools/perf/runMatrix.mjs --preset=arc --tier=mid --headed
    node games/apex/tools/perf/runMatrix.mjs --preset=adaptive --tier=mid --headed
    ```
- **Untested / remaining:** Real Intel Arc headed runs (`runMatrix.mjs`), live `region.ts` `timestamp-query` GPU pass timing (`gpuTime.measuredMs` stays `null`), live tiled asset hookup for `VirtualAtlasGpuAdapter`, and Claude's re-bake of `ironportStrata.json/.bin` via `bakeStrataTowers.ts` / wiring of `?impostorRing=1`.

## Session 6 | 2026-12-20 — Ironport Street-Level Windows & Turning-Reflection Fix

- **User report:** City window reflections appeared to turn in lockstep with the car/camera (Kenne asked whether `localRadiance` / car local lighting caused it, and prioritized photoreal street-level building materials, lighting, and windows).
- **Diagnosis (verified in source, NOT caused by `localRadiance` or `CarProbe`):**
  - `?radiance=local` (`region.ts:587`) is default-off and diffuse hemisphere GI only.
  - `CarProbe` (`region.ts:14813–14815`) applies only to cars (`driving.car`, `aiGroup`, `trafficGroup`). `DYNAMIC_PROBE` (`region.ts:5240`) is `false`.
  - Actual cause #1: `playkit/parts/photorealArchMaterials.ts:996` (WebGPU) used **direction-only cloud waves** (`sin(Rv.x * 6.5 + Rv.z * 4.2) * sin(Rv.y * 11.0 - Rv.x * 3.1)`) with zero world anchor, sliding the same cloud band across every skyscraper pane when turning.
  - Actual cause #2: `photorealArchMaterials.ts` baked sky reflection + `sunGlint` directly into `emissiveNode` / `totalEmissiveRadiance` on top of `scene.environment` (`envIntensity: 1.65–2.22`) and real `DirectionalLight` specular.
  - Actual cause #3: World-XZ pane hashing (`floor(wp.xz / 2.3)`) sliced diagonal stripes right across rotated doors/facades, `normalScale: 0.80–0.90` created wavy orange-peel ripples, `F0` was `0.16` (4× real glass), sky leaked down to `Rv.y = -0.06` at street level, and ground-floor storefronts had no 3D ray-box room depth.
- **Fixed in `playkit/parts/photorealArchMaterials.ts` (both WebGL `GLSL_GLASS_FRAG` and WebGPU `createPhotorealWebGPUArchMaterial`, preserving existing 2026-12-20 `street_*` / `inverseTransformDirection` / `jamb` edits):**
  1. Lowered `b_glass*` `normalScale` (`0.80–0.90 → 0.14–0.18`), tuned `envIntensity` (`1.65–2.22 → 1.05–1.35`), and lifted `b_glass_obsidian` tint (`0x46505e → 0x6e8094`) so flat plate glass doesn't ripple or blow out.
  2. Switched pane/room grid to **facade-tangent coordinates** (`along = dot(wp.xz, gT.xz)`) with distinct double-height ground storefronts (`4.6 m`) vs upper offices (`3.7 m`), eliminating world-XZ stripes slicing through doors.
  3. Added **ALU 3D ray-box interior room mapping** (ceiling troffers, terrazzo/carpet floor, recessed side/back walls, lower desk/counter silhouette, warm ground-floor lobbies without blinds, upper-floor Venetian blinds, distance fade `140–260 m`).
  4. Replaced direction-only clouds with **world-anchored, grazing-clamped cloud deck** (`rayLen = min(3200, (1500 - y) / max(ry, 0.22))`), lowered Fresnel to physical dielectric `F0 = 0.045`, softened `paneTilt` (`0.055/0.04 → 0.020/0.014`), raised street-canyon horizon mask at low `y` (`canyonVis = mix(0.28, 0.88, smoothstep(3, 38, y))`), faded baked curtain-wall texture bleed on ground storefronts (`0.28 → 0.06`), and **removed unshadowed `sunGlint` from `emissiveNode`** (retaining a calm `F0 = 0.045` canyon-weighted sky bounce so shaded towers like `IPT-029` remain readable without daytime glare sweeping across panes).
  5. Bumped WebGPU glass pipeline cache key to `pj-arch-tsl-v9-glass-${spec.file}`.
- **Verification (0 errors, `gl: 0`, `browserlock` used in `try/finally`):**
  - Before/after captures (temp `D:\plajah-tmp\glass-fix\`): `street_before.png` → `street_after2.png` (`46/46` maps ready, crisp flat glazing, warm 3D recessed lobby behind steel door handles, zero diagonal color stripes, zero shower-glass ripples) and `towers_before.png` → `towers_after2.png` (`39/39` maps ready, `IPT-111`, `IPT-029`, `IPT-231` all readable with recessed bays & blinds).
  - Offline WebGPU WGSL compilation check (`b_glass_blue`, `b_glass_obsidian`, `b_glass_warm`): all compiled cleanly (`29,456` chars, `@vertex` + `@fragment`, zero `NaN`/`undefined`/`Infinity`).
  - `games/apex/tests/ironportStrata.test.ts`: **4/4 passed** (`1.25 s`).
- **Exact surgical fix spec for Claude-owned files (NOT edited by Antigravity):**
  1. `games/apex/src/buildingShaders.ts`: stop triple-counting sky reflection (`envMapIntensity = 4.2` at line 449, `reflSky` in `diffuseColor` at line 549, and `reflSky * 0.28` in `gEmis` at line 560) — lower `envMapIntensity` to `~1.1`, drop `reflSky` from `gEmis` (daytime), and lower `F0` from `0.22` (line 546) to `0.045`.
  2. `games/apex/src/tsl/apexMaterialsTsl.ts`: clamp `max(ry, 0.06)` → `max(ry, 0.22)` and cap ray length at `3200 m` in `archSkyReflectionTsl` (line 278) so grazing street rays don't slide 25 km; lower `F0` from `0.22` (line 656) to `0.045`; exclude `paintedGlass` from `apexHeadlightSpotTsl` on line 503 (`mul(float(1).sub(paintedGlass))`).
  3. `games/apex/src/region.ts` (lines 14626–14650): attenuate `playerHeadlightSpot` / `playerHeadlightNear` intensity during daytime wet weather (`wx.cur.wet`) so WebGL2 headlights don't throw harsh turning specular flashes onto glossy daytime windows.
- **Honest untested items:**
  - Not yet visually inspected inside live moving Ironport gameplay (`region.html` on real Intel Arc WebGPU & WebGL2, turning chase cam past rotated towers & shaded street canyons, rain/dusk/night transitions).
  - Real `node games/apex/tools/perf/runMatrix.mjs --preset=lighting --tier=mid --headed` / `--preset=arc` timings remain open on Kenne's Arc hardware.
  - Note: on `street_after2.png`, `tex-shared-07-glass-curtain-blue_nrm.jpg` still casts subtle flat structural joint lines on the bright right side under `RoomEnvironment`; swapping ground storefronts to a frameless plate-glass normal map (or attenuating `normalScale` to `0.04` for `isGround`) would remove those baked seams completely if desired.

## Session 7 | 2026-12-20 — Remaining 3-File Glass & Daytime Headlight Spec Completed

- **Applied the exact 3-file spec from Session 6 (uncommitted):**
  1. `games/apex/src/buildingShaders.ts`:
     - Clamped `archSkyReflection` cloud deck ray length (`min(3200.0, (1500.0 - wp.y) / max(ry, 0.22))`) so WebGL2 clouds don't slide 25 km at grazing street angles.
     - Lowered `patchFacadeMasonry` hero `envMapIntensity` (`2.6 → 1.35`) and hero glass `F0` (`0.24 → 0.045`, Fresnel clamp `0.10..0.86`).
     - Stopped triple-counting sky reflection in `patchGlassInterior`: lowered `envMapIntensity` (`4.2 → 1.15`), `roughness` (`0.032 → 0.055`), `F0` (`0.22 → 0.045`), softened `gPaneJitter` (`0.055 → 0.022`), and gated `reflSky` in `gEmis` strictly to dusk/night (`0.12 * fres * smoothstep(0.15, 0.90, uNightG)`).
     - Lowered `patchPunchedInterior` `F0` (`0.22 → 0.045`).
  2. `games/apex/src/tsl/apexMaterialsTsl.ts`:
     - Clamped `archSkyReflectionTsl` ray length (`min(3200.0, (1500 - y) / max(ry, 0.22))`).
     - Excluded `paintedGlass` from `apexHeadlightSpotTsl` wall glow (`mul(float(1.0).sub(paintedGlass))`).
     - Lowered `F0` from `0.24` (hero glass) and `0.22` (`createApexGlassTslMaterial`) to `0.045` (clamped `0.10..0.84`).
  3. `games/apex/src/region.ts` (`lines 14722–14742`):
     - Scaled headlight beam throw (`uHlPower`, `playerHeadlightSpot.intensity`, `playerHeadlightNear.intensity`) by `beamScale = 0.18 + 0.82 * Math.max(nk, duskK, interior, Math.min(1, tunnelEye.stops / 2.4))` so daytime rain keeps headlight lenses on without blasting `173`-intensity turning specular flashes onto glossy daytime windows. Full power stays unchanged at dusk/night/interiors/tunnels.
- **Verification:**
  - Offline WebGPU WGSL compilation check: `glass:world:blue:H`, `glass:world:obsidian:H`, `facade:H`, and `facade:G` all compiled cleanly (`@vertex` + `@fragment`, zero `NaN`/`undefined`/`Infinity`).
  - `tsc --noEmit --skipLibCheck --types "" ... games/apex/src/buildingShaders.ts games/apex/src/tsl/apexMaterialsTsl.ts`: exited `0`.
  - `games/apex/tests/ironportLighting.test.ts`: **4/4 passed** (`1.28 s`).
- **Remaining open / untested items:**
  - Live moving chase-cam visual check in `region.html` on real Intel Arc hardware (WebGPU & WebGL2) across dry day, daytime rain, dusk, and night.
  - Real Intel Arc `runMatrix.mjs` FPS timings.
  - Session 3c road-edge follow-ups needing live browser raycast/capture once `D:/plajah-tmp/browserlock/LOCK` (`sheet`) clears: coarse terrain LOD tile above `(2514, 3163)`, downtown Ironport corner aprons, and stray white dash on dirt stub near `(2597, 3192)` (confirmed not in `townStreets.ts`).

## Session 8 | 2026-12-20 — 6-Tower Strata Re-Bake, Full Build, 72/72 Sweep & Live WebGPU Adapter Spikes

- **Strata pilot re-bake (`games/apex/tools/bakeStrataTowers.ts`):**
  - Tagged sparse trim/frame materials (`b_bronze`, `b_titanium`, `b_timber_louver`, `b_steel_frame`, `b_alu`, `b_spandrel`) with `proxyKind: 'frame'`, backed up previous bake to `D:/plajah-tmp/strata-bak/`, and re-baked all 6 pilot towers (`IPT-111`, `IPT-029`, `IPT-231`, `IPT-129`, `IPT-128`, `IPT-133` → `1,264,280` bytes total, `+1,680` bytes over prior `1,262,600`).
  - `ironportStrata.test.ts` **4/4 passed** (every original triangle retained).
- **Temporary Vite production build:**
  - `npm run apex:build -- --outDir D:/plajah-tmp/apex-verify-s8` exited `0` (`717` modules transformed in `24.34 s`, `ironportStrata-CpkT-ovS.bin 1,264.28 kB`; `public/games/apex/play` untouched, temp dir deleted afterwards).
- **Full rendering + city regression sweep (19 test files, run one file at a time):**
  - `strata`, `ironportStrata`, `atlasPageCache`, `foliage`, `heroTrees`, `treeAtlas`, `fronds`, `viewDetail`, `probeGrid`, `cliffFoliage`, `ironportLighting`, `districtLight`, `localRadiance`, `radianceMap`, `renderBudget`, `perfHarness`, `utilityGrid`, `cathedralParishes`, `towerPodiums` → **72/72 passed, `0` failed**.
- **Live Chrome SwiftShader WebGPU adapter spikes (`games/apex/tools/spikes/verifyAdapters.mjs`, new, `browserlock`, `isWebGPU: true`, `errors: []`):**
  - `VirtualAtlasGpuAdapter` (`D:/plajah-tmp/spikes/virtual_atlas_webgpu.png`, `virtual_atlas_evicted_webgpu.png`): unloaded `(0,0)` shows grey coarse fallback slot `0`; streamed coral/emerald/cobalt tiles render cleanly with **zero magenta border-gutter bleed**; eviction during live fence returned `"deferred-fence"`; post-fence eviction replaced `(0,0)` with gold and returned evicted `(1,0)` cleanly to slot `0`.
  - `createImpostorRingNodeMaterial` (`D:/plajah-tmp/spikes/impostor_ring_sun_webgpu.png`, `impostor_ring_rain_webgpu.png`): live WebGPU rendering of baked 8×8 conifer/oak atlases caught pale GGX outline patches on quantized 8-bit normals in rain (`roughness: 0.42`). Fixed in `games/apex/src/foliage/impostorRing.ts` (`roughnessNode = mix(0.94, 0.76, uWetNode)`), re-passed `foliage.test.ts` (**4/4**), and re-captured clean misty rain foliage.
- **Second-title Playkit portability contract (`RENDERING_HANDOFF.md` step 5, ready once Arc numbers confirm wins):**
  - `playkit/world/strata/` (`types`, `builder`, `selector`, `webgpuCompare`, `atlasPageCache`) is **100% pure TS** (zero Three.js / Apex imports); workers & non-WebGPU tools import directly from `playkit/world/strata`.
  - `playkit/world/strata/atlasTextureAdapter.ts` imports only `three` + `three/tsl` (keep separate from `index.ts`); portable RGBA8 page table (`<= 256 × 256` slots, zero integer-sampler extension needed).
  - `playkit/parts/photorealArchMaterials.ts` takes configurable `texBase` (Apex defaults `/games/apex/tex/bld/`); pass another title's texture root + material table to reuse facade-tangent ray-box windows & world-anchored clamped sky reflections.
  - Game-specific assets (`games/apex/src/foliage/generated/`, `ironportStrata.{bin,json}`) stay outside `playkit/`; port the `impostorRing.ts` factory (`createImpostorRingNodeMaterial` / `createImpostorRingBatch`) via the `FoliageVariantManifest` v1 contract (`meters`, `Y-up`, `linear-srgb`).
- **Remaining untested / hardware-only items:**
  - Real Intel Arc headed perf runs (`runMatrix.mjs --preset=arc` / `--preset=adaptive` / `--preset=lighting`) and live moving chase-cam checks in `region.html` (glass reflections, wet daytime headlights, `?radiance=local`, `?grid=1`).
  - Integrator wiring of `?impostorRing=1` and tiled production facade textures into `VirtualAtlasGpuAdapter`.
  - Session 3c road-edge items (coarse terrain LOD tile above `(2514, 3163)`, downtown Ironport corner aprons, stray white dash near `(2597, 3192)`).

## Session 9 | 2026-12-20 — 6-Tower Strata Visual Check, Dirt Stop-Line Fix, Downtown Corner Aprons & Build Verification

- **Re-baked 6-tower Strata visual verification (`games/apex/tools/smokeStrata.mjs`, `browserlock`):**
  - Wave 1 (`D:/plajah-tmp/glass-fix/wave1_after.png`) & Wave 2 (`wave2_after.png`): **`{ maps: 39, ready: 39, bytes: 1264280, gl: 0 }`**, `0` errors, all 6 HTTP range requests succeeded. All 6 pilot towers (`IPT-111`, `IPT-029`, `IPT-231`, `IPT-129`, `IPT-128`, `IPT-133`) render cleanly with zero holes or floating outer cages.
- **Session 3c stray white dash on dirt stub near `(2597, 3192)`:**
  - Live raycast on `D:/plajah-tmp/road-fixes/before_drain.png` identified the exact mesh: `junction-line < intersections < sim-layer < Scene` (`#eeeeea`), painted where `country_roads.json` dirt track `[2580, 3192]` meets a paved street.
  - Updated `games/apex/src/intersections.ts` (`lineOk` loop) to skip `a.cls === 'dirt'` while keeping stop signs.
  - Added regression test in `games/apex/tests/roadMarkings.test.ts` (**5/5 passed**); `tsc --noEmit --skipLibCheck --types "" ... games/apex/src/intersections.ts` exited `0`.
  - Visually & raycast verified in `D:/plajah-tmp/road-fixes/after_drain.png`: `junction-line` is completely gone (top hit is `country-dirt`).
- **Session 3c downtown Ironport corner aprons (`games/apex/src/region.ts` `buildCurbs()`):**
  - Audited `public/games/apex/region/city_curbs.json`: `3,353` lines, `13,582` segs, `3,139` outward-opening corner wedges (up to `108°`) where consecutive `3.7 m` sidewalk slabs fanned apart.
  - Added a `1–4` step corner-wedge arc fan in `buildCurbs()` for continuous vertices (`< 0.6 m`) where `prevSeg.tx * nx + prevSeg.tz * nz > 0.05` (skips inward/overlapping corners, zero road encroachment). Live boot logged `curbs 3353 lines 46240.75 quads 3060 corner aprons`, visually verified in `D:/plajah-tmp/road-fixes/after_downtown.png` (`PAGE_ERRORS: 0`).
- **Session 3c `(2514, 3163)` floating brown sheet check:**
  - Ran `tier=high` twice (`before_corner.png`, `after_corner.png`) with ancestor-filtered raycasting + `terrain` LOD dump (`[2976, 3336]` at `dist=493, lvl=0`). Could **not** reproduce the overhead brown sheet seen in `D:/plajah-tmp/util/p-corner-high.png` (2:49 PM); `after_corner.png` renders cleanly with `0` errors. Worth keeping an eye on if it recurs under overcast/specific travel history on `:4333` or Arc.
- **Additional pre-existing observations logged (not modified):**
  - Console during `verify-road-fixes.mjs` logged `intersections` 4 times and `curbs` twice during boot.
  - Small circular dark planter/shrub beds sit slightly perched on the right-side grassy slope in `after_corner.png` / `after_drain.png`.
  - `before_corner.png` (captured ~10 s after `freeAt` before downtown finished streaming) briefly showed floating white `roofGroup` boxes prior to `cityGroup` load; gone in `after_corner.png`.
  - Updated stale error string in `games/apex/tools/perf/runMatrix.mjs:79` to include `"lighting"` and verified `--preset=lighting --dry-run --tier=mid`.
- **Verification:**
  - Tests (one file at a time): `roadMarkings.test.ts` **5/5**, `perfHarness.test.ts` **3/3**, `roadEdges.test.ts` **7/7**, `streetCleanup.test.ts` **4/4**, `utilityGrid.test.ts` **2/2**.
  - Temp production Vite build: `npm run apex:build -- --outDir D:/plajah-tmp/apex-verify-s9` exited `0` (`724` modules in `38.27 s`, `public/games/apex/play` untouched, temp dir deleted).
- **Still untested (real hardware):** Intel Arc headed gameplay pass (moving chase-cam glass reflections, wet daytime headlights, `?radiance=local`, `?grid=1`) and `node games/apex/tools/perf/runMatrix.mjs --preset=lighting --tier=mid --headed`.
