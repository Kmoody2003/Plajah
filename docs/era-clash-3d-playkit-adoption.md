# Era Clash 3D: adopting the Playkit systems it does not use yet (2026-12-22)

Goal, in order: (1) lower the steady per-frame CPU (Kenne's Chrome: 28 fps falling to 12-15; target 60, floor 30);
(2) load faster with streaming. One system at a time, each behind a URL flag, measured at sea and in the village with
`?fps` and the F9 perf log (`core/perfLog.ts`). The existing guards stay: `installAsyncPipelines`, `installBuildBudget`,
`warmFoes`, `prerenderFirstView`. Nothing is committed until Kenne asks.

## How it is measured

- `node scripts/eraclash3d/playkitBench.mjs [flags] [--profile]`: headless Chrome (WebGPU, D3D11) against a separate
  no-reload server (`.claude/launch.json` "eraclash-3d-playkit", port 4352, so the :4342 play-test server is never restarted).
  Two fresh loads: **sea** (the opening raid, on the boat) and **village** (`?nosea`, warped to the merchant street, z = 10).
  Each spot settles `SETTLE` s (default 20), then averages the F9 perf log's per-second rows over `SECS` s (default 12):
  fps, CPU ms a frame, GPU ms, draws, worst frame. Also counts shader builds and budget-deferred builds in the window and,
  with `--profile`, the V8 self/inclusive time per function and the heaviest paths into the profile hotspots.
- Always at `?fps60` (no 30 lock, so the CPU cost shows) `&hour=10&sky=clear` (the same light every run).
- The machine is shared with other sessions (CPU load measured at 96 %), so absolute numbers are noisy and slower than on
  Kenne's Chrome. Compare A/B pairs that ran back to back, never numbers from different hours.

## What the profile says (baseline, before any change)

Scene at sea: 6,709 objects (all `matrixAutoUpdate`), 3,245 meshes, 1,030 skinned meshes, 11 point lights. 610 draws a
frame: ~326 in the sun shadow pass and ~274 in the view pass. Haru alone is ~86 draws per pass (the rig cast's garments and
body parts are separate meshes), the boats ~110, the village static world ~115.

| Inclusive time (village, after a 60 s settle) | share of main-thread time |
|---|---|
| `getForRender` → node **builds** (TSL) in live frames | 70 % |
| sun **shadow pass** (`renderShadow`) | 42 % |
| `getMaterialCacheKey` per draw (both passes) | 8.5 % |
| `updateMatrixWorld` | 4 % |
| `_projectObject` | ~2 % |

The big one is not on the list it was expected on: shader builds still run in live frames a minute into play (443 new
node builds in 12 s in the village, 0 deferred). **`installBuildBudget` never defers anything**: it skips its check when
`renderObject._nodeBuilderState !== undefined`, but three r184 initialises that field to `null`, so every build bypassed
the budget. Fixing that is step 0. It is a fix to an existing guard, not a new Playkit system.

## The systems: which replaces what

| Playkit system | Replaces / touches | Verdict | Flag |
|---|---|---|---|
| (guard fix) `installBuildBudget` | `core/fastCompile.ts` | **Step 0**: the per-frame budget actually applies; over-budget objects draw a frame or two later instead of stalling the frame | `?nobudget` (existing) turns it off |
| `playkit/render/renderBundles` (not on the "unused" list, but it is the Playkit answer to `getMaterialCacheKey` / per-draw CPU; Apex measured ~50 µs a draw) | `campaign.ts`: the static village, castle and harbour meshes under `chapter1` move into a few spatial `BundleGroup`s after warm-up; replayed bundles skip the per-object material key, node update and bindings | **Step 1** | `?pkbundles` |
| `playkit/stream` (PJPK) | `campaign.ts` asset loading: `installStream()` after `installResolver()`, exactly as Apex `?stream=1`; a pack built by `scripts/games/buildStreamPack.ts` from a boot trace | **Step 2** (load time) | `?stream=1` |
| `playkit/render/gpuCuller` | `core/forest.ts` `cull()` | Not adopted. Forest already does Apex's packed per-instance culling. gpuCuller's CPU path is the same sphere/frustum test, and its WGSL kernel needs indirect draws, which only pay off inside render bundles (step 1) | — |
| `playkit/render/csmShadows` | `core/speed.ts` `StridedCSM` (high/ultra only; browser medium uses one map) | Not adopted for CPU. `StridedCSM` already redraws far cascades every 4th frame or on view/sun change; `PlaykitCSMShadowNode` does the same (farCascadeStride 2-3). The tight forward-biased single map only re-aims the box: same casters, same CPU | — |
| `playkit/render/clusteredLights`, `liveLighting` | `core/lights.ts` `LightPool` | Not adopted. `LightPool` is not used anywhere: the campaign has 11 point lights. `liveLighting` still drives real three PointLights from a slot pool (three's forward shading has no cluster lookup), so it would only add per-frame binning | — |
| `playkit/render/froxelFog`, `probesGi`, `localRadianceGi`, `world/radiance` | `core/post.ts` fog, `core/architectureLight.ts` | Not adopted. GPU-quality features; they add work. The radiance path needs a baked SH9 probe grid that Era Clash does not have | — |
| `playkit/render/unifiedPost` | `core/post.ts` | Not adopted. The same passes (GTAO, bloom, godrays, SMAA/TRAA, LUT); swapping them changes the look and saves no CPU | — |
| `playkit/world/strata` | `core/forest.ts` impostors | Not adopted. An atlas/frond vegetation streamer; the forest's impostors already draw one call per species | — |
| Rust mesh kernels (`rust/plajah-mesh` via `playkit/mesh/meshWasm`) | — | Not adopted. The kernel is the garment smoothing pass (`smoothFieldsWasm`), which runs only when a garment is fitted, not per frame. The playkit wardrobe already uses it with a TS fallback | — |

## Larger levers found on the way (not Playkit systems; follow-ups)

- **Draws per figure.** Haru is ~86 draws per pass, a raider 25-30. Merging a figure's skinned parts by material (same
  skeleton) would cut the view and shadow passes more than any system above.
- **Shadow pass casters.** The shadow pass is 42 % of the main thread. Small parts (eyes, tear lines, teeth, buckles) could
  stop casting.
- **Per-spawn shader builds.** The raiders' painted physical materials (`jerkin_painted`, `obi_painted`, ...) built again
  in the village a minute in. `warmFoes` may not cover every spawned variant.

## Results

Filled in per step below: before/after at sea and in the village, back-to-back runs.
