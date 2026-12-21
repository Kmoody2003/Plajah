# Plajah rendering handoff | Apex pilot

## Resume here

### Checkpoint 02 verification

Inspect playkit/world/renderBudget.ts and games/apex/tests/renderBudget.test.ts alongside the first checkpoint. Test adaptiveDetail=0 versus adaptiveDetail=1 with the same renderer, traffic and camera. Use window.regionViewer.frameStats() after at least 600 uninterrupted frames. These are rolling frame intervals, excluding pauses of 500 ms or longer. Measure GPU time separately. Record draw calls only where the backend exposes them.

The CPU hierarchy selector needs an offline cluster builder, persistent coarse geometry and real GPU submission. TexturePages manages residency metadata only. Wire it to a tiled asset manifest, atlas uploads and shader lookup before claiming virtual texture streaming. Keep the full fallback mip resident and fence slot reuse. Existing city streaming operates on whole textures.

Read this file and the current diff before editing. The initial working tree was based on 0803417f7 on December 19, 2026. The checkpoint includes untracked files. A fresh checkout of that revision alone lacks the work. Inspect git status --short, including playkit/world and games/apex/tests. Preserve other contributors' edits. Use the same workspace or obtain the complete checkpoint before branching.

The user wants photorealistic trees, realistic cities and countryside, and shared lighting and geometry technology across Plajah titles. Target 60 FPS on Intel Arc integrated graphics. The [wet race reference](https://x.com/3DAIStudio/status/2134329581247103081) shows layered vegetation, dark canopy interiors, mist and wet reflections. The exact engine settings and hardware are unknown.

## Checkpoint 01

- Strata geometry foundation in playkit/world/instanceClusters.ts. EzTreeField queries sparse 80 m pages with 20 m cluster bounds on CPU. Keep the exact circle test and distance sort. All fields share one card fade boundary. Directional culling without matching sprite coverage creates holes on camera cuts.
- playkit/world/viewDetail.ts prioritizes forward shadow casters outside 24 m. Existing caps still apply. The view refresh threshold is about 20 degrees with a 200 ms interval. Test fast spins and stationary replay cuts.
- Radiance foundation in playkit/world/radianceSample.ts. region.ts stepProbeGrids reuses a single SH9 interpolation across six directions. Grid identity, position and both RGB inputs form the key. Invalidate on in-place edits. The reference calculation uses separate scratch storage. This remains a focus-based baked lighting system.
- ezforest.ts, buildingShaders.ts and tsl/{worldTsl,apexMaterialsTsl}.ts split some shading between material color and indirect lighting. Check both backends for crushed foliage and bright glass.
- No GPU mesh streaming, dynamic multi-bounce solver, replacement tree assets or verified GPU speedup yet. The roles below are open assignments. No external worker is presumed active.

## Independent work that can start now

| Owner | Owned work | First deliverable and acceptance test |
| --- | --- | --- |
| Gemini | Performance harness in games/apex/tools and capture scripts | Record the baseline first. Compare identical camera paths, renderer, internal resolution, tier, weather and traffic. Log CPU and GPU time separately where supported, p50/p95/p99 frame times, draws, triangles, memory, cold load and visible tree counts. Report missing counters. |
| Antigravity | Strata prototype in playkit/world/strata and matching tests | Build offline bounded mesh clusters for one static tower. Store parent, child range, material, bounds, geometric error and byte ranges. Select by projected pixel error with hysteresis. Keep parent resident until all selected children are ready. Test no holes, bounded memory and fallback on device loss. Then compare CPU traversal with WebGPU compute. |
| Neon | Vegetation assets and variants in games/apex/tools/foliage and games/apex/src/foliage | Produce one conifer and one deciduous tree with irregular silhouettes, open branch gaps, leaf thickness, bark normals and multiple matching LODs. Bake multi-angle impostors. Document source rights, triangle counts and texture sizes. Compare at 10, 35, 90 and 200 m in rain and sun. Test mip coverage, wind and side views. |
| Claude | Radiance prototype in playkit/world/radiance and matching tests | Extend the existing probeGrid.ts and lightBaker.ts contracts through adapters. First compare local per-object lighting for two adjacent facades with one in shade. Preserve open-sky normalization, separate sky and sun bounce, fade at grid edges and prevent leakage through walls. Test night, tunnels and missing probes. Then budget incremental updates. |

## Integration order

1. Gemini saves reference captures before any experimental path is enabled. Others can build isolated fixtures in parallel. Each contributor records ownership and progress in a separate games/apex/HANDOFF-OWNER.md file.
2. One integrator owns region.ts, ezforest.ts, shared shader entry points and build configuration. Contributors expose small adapters and tests. Agree on world metres, Y up, linear RGB and asset version before exchanging data. Keep experimental paths individually switchable and retain the current fallback.
3. Integrate Neon on Cliff Raceway, Claude on Ironport and Antigravity on one tower. Compare each separately and together. Check cockpit, chase, replay, reverse, tunnel exit and a rapid 180-degree cut. Inspect ground contact, distant shimmer, shadow popping, canopy gaps and glass at night.
4. Target 16.67 ms per frame. Report sustained FPS and slow frames on actual Arc hardware after warm-up over three identical laps. Compare a discrete GPU and mobile separately. Do not infer hardware results from shader generation or headless tests.
5. After measured wins, port adapters to a second title before broad rollout. Keep track-specific assets out of Playkit. Next steps include terrain clusters, per-surface irradiance and weather-driven reflections.

## Reproduce from the repository root

~~~powershell
node node_modules/tsx/dist/cli.mjs --test games/apex/tests/viewDetail.test.ts games/apex/tests/probeGrid.test.ts games/apex/tests/cliffFoliage.test.ts games/apex/tests/ironportLighting.test.ts
$dest = Join-Path $env:TEMP ("apex-verify-" + [guid]::NewGuid())
npm run apex:build -- --outDir $dest
npm run apex:dev
~~~

Checkpoint 01 passed 13 targeted tests an esbuild bundle of region.ts and a full temporary Vite production build. Use the temporary output path to avoid overwriting public/games/apex/play. Verify the running build separately. In the region viewer inspect window.regionViewer.perfTier(), .gi(), .probeGrids() and .shadows() when available. Record active probe count before drawing conclusions about lighting.

## End every work session

In your owner file record date, base revision, touched files, flags, exact test commands, results, captures, open issues and the next executable step. Mark each change proposed, implemented, tested or measured. Include new files in any patch. Leave unrelated files alone. Never assume a chat or process will survive session limits.

## Checkpoint 03 | District and grove lighting

- Playkit world/radiance/districtLight.ts now blends the detailed grid with street lighting using its actual usable weight. Sky and sun bounce are normalized independently of the camera's exposure. The detailed path requires loaded probe blocks. No detailed block files were found under public/games/apex during this pass.
- Ironport has public/games/apex/region/ironport-bounce.json and .bin. With HERO.probes enabled, the 3D EzTreeField compares street light at each nearby trunk with the camera position on instance refresh. The scalar adjustment uses the green channel as a foliage brightness proxy, fades from 80 to 120 m and is bounded from 0.84 to 1.09. It is an approximation applied to instance color. A stationary camera can retain old lighting until the next instance refresh.
- Compare identical moving cameras with groveLight=0 and groveLight=1, leaving adaptiveDetail and weather fixed. Check the active street grid before comparing. Inspect shade boundaries, pop at camera cuts, stationary weather changes and color matching to distant cards. Measure refresh cost on Arc. No FPS or image quality claim from the data test.
- Add games/apex/tests/districtLight.test.ts and games/apex/tests/localRadiance.test.ts to the checkpoint 01 command. The street test uses real shipped data from the repo root. Keep localRadiance.ts and radianceCache.ts with the checkpoint when sharing.

## Checkpoint 04 | Screen-space foliage and bark

Apex now uses playkit/world/strata/fronds.ts in EzTreeField. It validates the six-vertex spray topology, shares attributes and switches only the index stream. Non-shadow foliage can switch at 2.6 px and return at 3.6 px. Keep the near 42 m and shadow batches curved. Unknown layouts retain original geometry. Instance refresh also tracks projection and street daylight changes while stationary. The shared wood generator now uses outward triangle winding.

Compare treeLod=0 and treeLod=1 in the same moving view. Inspect group.userData.flatTrees on each EzTreeField, triangle totals, draw calls and p95 frame intervals. Mixed batches can add one draw per active species. Keep the same weather and resolution. No measured frame-rate claim. The separate generated hero oak assets have updated ambient occlusion and distant crown sizing. They are not substituted into EzTreeField. Re-bake their impostors before shipping those assets.

Additional tests under games/apex/tests include fronds.test.ts, strata.test.ts, foliage.test.ts and radianceMap.test.ts. The standalone Strata tower fixture and simulated GPU comparison do not imply live tower streaming.

## Checkpoint 05 | Live hero trees

The tree field uses the Douglas fir (seed 107) and white oak (409) meshes in the existing botanical materials. Desktop mid/high loads both by default. Compare heroTrees=0 and heroTrees=1 with fixed camera and quality. Low tier and phone need explicit opt-in. The shared request has a 3500 ms timeout and can add to first load. A failed species retains its procedural variant. All three normalized mesh levels are resident. The new impostor textures were rebaked for four variants but the outer ring still uses existing cards.

window.regionViewer.frameStats().heroTrees reports per-field [close, middle, far] counts. Compare both backends through a fast corner, a stationary zoom and a replay camera cut. Run node node_modules/tsx/dist/cli.mjs --test games/apex/tests/heroTrees.test.ts for camera cuts and truncated asset recovery. Run node games/apex/tools/foliage/smokeHeroTrees.mjs ApexHeroPreview.png from the repo root for an isolated software WebGL render. The test supplies a fixed focal scale for reproducibility. Measure actual Arc performance separately.

Remaining work includes atlas alignment with the shared fade ring, WebGPU gameplay checks, Strata tower submission, virtual texture uploads and GPU occlusion. Do not infer live GPU traversal from CPU simulation tests.

## Checkpoint 06 | Directional tree atlases

EzTreeField now draws one instanced quad per eligible distant hero tree, grouped by species. Yaw and camera elevation select one of 64 baked directions. The shader rotates the sampled object-space normals into view space. Albedo and normals must both load before switching. Missing images leave the far mesh active. The existing outer card ring remains in place. Full mesh levels stay resident. This reduces submitted geometry only when a field reaches the switching distance.

Compare treeAtlas=0 with treeAtlas=1 using heroTrees=1 on the same route. window.regionViewer.frameStats().atlasTrees counts quads per field. Selection starts beyond 1.06 times the manifest distance at nominal zoom and returns below 0.92 times that distance. The minimum distance is 105 m. Shadow casters stay on meshes. The atlas has no individual branch wind. Inspect abrupt camera cuts, transitions in dense groves, and per-view color differences on a moving lap. The magnified preview deliberately disables fog and changes the camera FOV after selecting detail.

Run node games/apex/tools/foliage/smokeHeroTrees.mjs ApexTrees06.png ApexAtlas06.png to verify the WebGL route and corrupted oak texture fallback. Add games/apex/tests/treeAtlas.test.ts to the targeted tests for baked frame inversion, hysteresis and offline WGSL generation. Arc timings and live WebGPU validation are outstanding. The next independent work is static tower submission with resident parents and byte-range requests, followed by texture atlas page uploads and GPU occlusion.

## Checkpoint 07 | Integrator change, per-place lighting

- **Who:** ChatGPT's session timed out on 2026-12-19, and Claude is the integrator from here (region.ts, ezforest.ts, shared shader entry points, build config). Antigravity/Neon's next jobs, starting with the performance harness, which nobody owned, are in games/apex/HANDOFF-NEXT-ANTIGRAVITY.md. Claude's notes are in HANDOFF-OWNER-CLAUDE.md.
- **What:** `?radiance=local` (WebGPU, default off) gives every surface its own baked lighting.
  - A camera-following 64 × 64 map of 4 m cells (playkit/world/radiance/radianceMap.ts) samples the same district-plus-street blend as the focus.
  - playkit/render/localRadianceGi.ts uploads it as a half-float texture.
  - enhanceMaterialWithPlaykitGi multiplies the hemisphere and horizon GI by cell ÷ focus. At the focus that's exactly today's result.
  - One texture is added per GI material. `opts.localRadiance: false` opts out a material at the 16-texture limit.
  - WebGL is unchanged.
- **Tests:** add games/apex/tests/radianceMap.test.ts to the targeted set. The full render set (15 files) is 56/56.
- **Image A/B status:** not settled. The menu's attract loop and the race both made runs non-reproducible. The capture now parks in free roam and checks off-vs-off noise before comparing. No visual or FPS claim yet.
- **Defaults to decide before any ship, all unmeasured on Arc:**
  - `treeLod`, `groveLight` and `treeAtlas` default on;
  - `strata` defaults on at high tier;
  - `heroTrees` defaults on at mid and high tier.
- **Decision (Kenne, 2026-12-19):** keep `treeLod`, `groveLight`, `treeAtlas`, `strata` (high tier) and `heroTrees` (mid and high tier) on by default. Don't flip them off; measure them with the perf harness and fix whatever it finds.

## 2026-12-20 — Ironport and race body review

- Codex changed Foundry and Vesper to continuous wheel openings. Reproduce with node games/apex/tools/reviewSeries.mjs SeriesAfter.png and append lean for rivals. Review the scanned circuit fleet separately. Check full bump plus steering, roof pillars and panel seams in moving shots.
- Crosstown passenger stock uses metroCar.ts. The metro argument on reviewSeries.mjs builds a synthetic bridge with real structural batches and metro bodies. Confirm the exact reported river crossing on the live map. Explicit subway and viaduct sections override water width. Other routes retain shipping tunnels and freight.
- Street trees bias eligible sites toward seed 409 with the library loaded. Verify regionViewer.frameStats().heroTrees and frame time on the Ironport grid on Arc. Low tier retains the procedural fallback. Compare haze=classic with the default cinematic setting.
- Three tower pilot pages total 533312 bytes. smokeStrata.mjs verifies range delivery and 33 resident maps in WebGL. Review tinted reflected sky, pane edges, podium detail and masonry up close in both backends. Texture page uploads and hardware timings remain open.
- Shared region.ts and ezforest.ts contain concurrent work. Keep existing unrelated edits intact.

## 2026-12-20 — Street materials and scan finishes

- Street slabs, granite walks, historic marble thresholds, steel frames and glass now use the tower material factory. Test from root with node games/apex/tools/smokeStrata.mjs StreetLightSweep.png street. The isolated WebGL scene checks texture readiness and renders three lamp positions, with no local Radiance or hardware timing claim.
- node games/apex/tools/reviewScans.mjs ScansGloss.png vanguard,veloce,kuronuma,legacy_gtr renders production player rigs and checks gloss restoration. Also reviewed solstice,voltstrike,sidewinder,apex_tcr and zephyr_emotion,ironhide,terracorsa,continental. Voltstrike rear violet reduced. Revisit canopy edge, Solstice glass boundaries, Sidewinder sill patches, distorted Apex TCR livery, Ironhide lower panels and Terracorsa mudflaps. Six further circuit scans still need this review.
- Local Radiance remains opt-in on WebGL and WebGPU. Measure hardware noise floor, local on/off, and Strata alone with identical tree settings. Existing Arc matrix all_off combines multiple switches. Confirm three pilot towers stream during a lap before expanding the bake.

## 2026-12-20 — Reflection capture, cut glass and six Strata towers

- Inspected the final six circuit scans in the WebGL review rig. Use sovereign for the kestrel catalog alias. All 18 now have an isolated visual review. Corsair, Solstice and Voltstrike side windows split paint and trim triangles at measured openings. Check open doors, lower LOD transitions, remaining rear-quarter trim speckle and mirror edges. Body waviness, liveries and protrusions still need mesh work.
- CarProbe captures six faces at one origin. Disabling it, a jump over 48 m between samples, or an interrupted capture resets the partial cube. No changes to live capture tier gates.
- Six Ironport pages total 1,262,600 bytes. IPT-129, IPT-128 and IPT-133 follow the first three. Skip reshaped towers and begin streaming only with the base mesh attached. Run node games/apex/tools/smokeStrata.mjs IronportWave2.png second for the later set. All six HTTP ranges loaded in the isolated WebGL build. Virtual texture sampling is not connected to the production facades yet.
- Run node games/apex/tools/perf/runMatrix.mjs --preset=lighting --tier=mid --headed when the shared GPU is available. The matrix holds vegetation constant. Use --nativeGpu for headless diagnostics, verify the reported adapter, and check for concurrent load. Discard the first Ironport_both sample from before the freeAt fix. It reached Intel Xe-LPG WebGPU but showed zero Strata bytes, 4096 pending local cells and nine omitted stalls. Chrome hardware capability alone says nothing about gameplay FPS. The revised harness enters free roam and rejects missing coverage.
- Production build and 92 targeted tests passed. Project-wide typecheck still has 114 errors. Keep the pilot rollout limited until a moving run confirms coverage and hardware timing.

### Race coachwork review, 2026-12-20
Run node games/apex/tools/refitCoachwork.mjs from repo root after regenerating panels. Keep the twelve refit GLBs together with the specs and scancar loader. Ironhide alignment is baked into the mirrored shell. Check asymmetric decals before shipping.
Run node games/apex/tools/reviewScans.mjs CoachFinal.png ironhide,sidewinder,corsair,aurelia and repeat with CoachProfiles.png and trailing showroom-sides to catch cabin clipping. 104 targeted tests passed including refitCoachwork.test.ts. Production build passed. Next inspect Aurelia outer glass corners, Corsair quarters, Sidewinder lower sill and open doors under moving light. Arc race timing still unverified.

### Playkit sharing and Sovereign review, 2026-12-20
Put reusable techniques in Playkit. Keep art direction, dimensions and vehicle-specific tuning in the game. Document the consuming game and test on another asset or a standalone fixture. Other titles opt into capabilities without inheriting Apex tuning.
- Platform consumers can import findPlatformTextures and selectTextureUrl from playkit/materials/platformTextures. Use findPlatformTextures('brick','surface') to discover public maps. Preserve original URLs and use sRGB for base colour only. The asset tag flags likely UV-specific maps. Names and roles are inferred, so check UVs, map conventions and rights before reusing art. Generated materials and bundled CC0 scans still use materialMaps.
- Run node scripts/importIndustrialSheets.mjs with the Industrial Circuit directory, then node scripts/playkit-texture-catalog.mjs from repository root after any public texture change. Ship public/playkit and the referenced public paths together. This inventory excludes embedded GLB images, private source art and runtime outputs. Validate new roots and unusual suffixes. Board concrete is active on retaining walls. Brick and corrugated siding need a building-specific UV pass. Check tiling and channel registration in motion.
- playkit/parts/vehicleDetails supplies lens projection, swept rails, inlets, rolled outlets and plates. Kestrel Sovereign GT-R uses sovereignOptics.ts. Run node games/apex/tools/reviewScans.mjs HeroNew.png sovereign showroom-detail for lamps and brakes. Next repair scanned chin splitter, grille and bumper ripples, then verify chase and cockpit on hardware. The Vanguard Sovereign XL has a separate body.

### Manufacturing details and fit review
The Sovereign now uses fitted lamp strips and gaskets, a rolled hood edge, a curved grille and separate intake vanes. The shared grille builder also fits Vesper and Foundry through triangulated front openings. Keep grille depth and station profiles specific to each model. The scanned Sovereign shell is recessed under the grille. Its lamp inserts stay on the body. Check open panels and damage in motion before release.
Sidewinder uses the current textured spec wheels, not wheelsScan. Rebuild via node games/apex/tools/refitCoachwork.mjs sidewinder. Check both sides via node games/apex/tools/reviewScans.mjs FitReview.png sovereign,sidewinder showroom-detail-arch. Review the lower rear bumper seams, sill, and the GT-R splitter next. Check live probe transitions on hardware. Mesh tests cover resting wheel clearance only.

### Registered car sheets and GT-R hood
The GT-R now skips the bodyDetail projected outline when its folded hood mesh exists. Verify via reviewScans.mjs with sovereign showroom-hood.
Use fictional in-world sponsors only. Keep source sheet pixels outside public. No. 51 is an unapproved shape candidate. Under games/apex/car use Tela Python -I with sheet_views.py vesper_51/sheet.json and the Race Car Assets folder. Check review.png. For another attempt use run_tela_shell.py --car vesper_51 --views front=0,right=3,back=4 --tag sheetB. Use make_fit.py with the car directory and --sheet --width 2. Conflicting dimensions give provisional L/W/H 4.208/2/1.134 m. Verify wheelbase. Use finish_shell.py with --dims 4.208,2,1.134 --mirror off. Run score_shell.py with car directory and GLB plus --views views --sheet-yaw 0. Current fitted.glb scores front 92.9, side 92.9, back 94.4, top 95.0. Require 95 per view. Next compare turntable frames, separate wheels and refine wing supports. Preview using node games/apex/tools/reviewShell.mjs <glb> <output.png>.

### No. 51 turntable and Sovereign intakes
Eight 240-frame MP4s at 24 fps in Race Car Assets. No. 51 d3a6ab4f skips the head-on view. With Tela Python run turntable_views.py with the vesper_51 folder and source MP4. turntable.json records the inspected frame numbers and platform removal contours. Reconstruct with front=0,left=1,right=2,back=5 and a fresh tag. Fitted video scores front 85.3, rear 86.8, right 91.1, top 94.0. Retain fitted.glb from the sheet as the better candidate. Neither is approved. Do not ship video branding.
Sovereign uses four recessed hood inserts with three slats each. Review with reviewScans.mjs Brow.png sovereign showroom-brow and showroom-hood. Slight highlight irregularity remains at the grille rim.
