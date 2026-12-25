# Owner file | Claude | Radiance prototype

Lane: Radiance prototype in playkit/world/radiance and matching tests (RENDERING_HANDOFF.md).

## Session 1 | 2026-12-19

- Base revision: 0803417f7 plus the checkpoint 01 working tree (ApexRendering01.patch applied, all 13 of its tests pass).
- Status: **implemented, tested**. Not integrated, not measured on Arc. region.ts, ezforest.ts and the shaders are untouched by this lane.

### Touched files (all new)

- `playkit/world/radiance/localRadiance.ts`: per-object sampling of the existing terrain-layered SH9 grid.
- `playkit/world/radiance/radianceCache.ts`: incremental, budgeted per-object updates.
- `games/apex/tests/localRadiance.test.ts`: 9 tests on a real lightBaker bake (ground, 40 m tower, closed room, low west sun) packed into the probeGrid.ts f16 format and loaded through the real `ProbeGrid`.
- `games/apex/HANDOFF-OWNER-CLAUDE.md`: this file.

### Contract

- **Grid format:** the existing probeGrid.ts format, unchanged. It's read structurally (`LayeredProbeGrid`: meta, sh, ground), so `ProbeGrid` plugs in with no adapter code and Playkit never imports games/apex.
- **Units and conventions:** world metres, Y up, linear RGB; 54 floats per probe (sky SH9 RGB, then unit-sun bounce SH9 RGB).
- **Missing probes:** a missing probe is NaN, which is what an f16 NaN decodes to.
- **Output:** per object, the same three GI ratios the focus path writes today (up, down, horizon; RGB), plus `weight` (0..1) and `enclosed`.

### What it keeps and adds over the focus path

- **Kept:**
  - Open-sky normalisation, a median over the top layer. It's kept per set, so the live sky and sun weights apply separately and a noon bake still fades at dusk.
  - The [0.2, 2] clamp.
  - The edge fade (same rule as `ProbeGrid.edgeWeight`).
- **Added:**
  - Probes behind the surface get a wrap weight with a 0.05 floor.
  - Probes across an occluder drop out. `boxOccluder` covers building footprints and walls.
  - Hidden but valid probes don't reduce confidence. Missing probes do, and the rest are renormalised.
  - Below the terrain (tunnels) the grid fades to neutral over 2 m once 0.5 m down and reports `enclosed`, so the tunnel lighting owns it.
  - Zero light (night) is neutral, never NaN.
  - Cache: re-samples only on a move, a lighting change over 1/32 relative, or a grid add or edit (`invalidate(true)` rebuilds references). At most N per frame, nearest the camera first.

### Results (`node node_modules/tsx/dist/cli.mjs --test games/apex/tests/localRadiance.test.ts`)

- Every test passes.
- **Two facades 30 m apart, same facing, one in the tower's shadow:**
  - sunlit: up 2.00/1.98/1.42, down 1.81, horizon 1.72/1.58/1.37;
  - shaded: up 0.80, down 0.20 (floor), horizon 0.28/0.34/0.41.
  - The focus path gives both facades one value.
- **Wall leak**, sampling just outside a closed room (horizon band, G channel):
  - plain trilinear 0.92 (pulls in the room's dark probes);
  - with normal and occluder 1.77;
  - the true outside column 1.77.
- **Fast path:** the precomputed band weights match `evaluateSH9` to within 1e-5 (tested).
- **Cost:** see "Timing" below.

### Timing

- **Measured** in Node on this desktop under load from other sessions, averaged over 20,000 samples: about 20–25 µs per object sample, down from about 600 µs before the band weights and references were precomputed.
- At a budget of 8 objects per frame that's about 0.2 ms of CPU. A full time-of-day re-sample of 500 buildings spreads over about 60 frames.
- Not measured on Arc or in a browser.

### Open issues

- **Bake format:** the reference test bake (lightBaker `bakeIrradianceProbes`) has no sky bounce in the sky set (a lightBaker limitation), so the down-band sky ratio is mostly occlusion. Real district bakes come from the asset pipeline and may differ.
- **Ratio clamp:** 0.2 and 2 are hit in the test scene (deep shadow, a bright sunlit tower wall right next to the sample). That's the same clamp as today, but per-object ratios will reach it more often than the focus did. Check it on Ironport before changing it.
- **Occluder source:** boxes only. Ironport needs footprints from the building placements, and the tunnel shells from tunnelKit.
- **Shader hookup:** nothing consumes per-object bands yet.

### Next executable step (session 1; superseded by session 2 below)

1. **Hook up the shader.** Wire bands as a per-instance attribute behind a flag, `?radiance=local` (default off), in the Ironport building material: multiply the existing `uPkGiUpper`/`uPkGiLower`/`uPkGiHorizon` hemisphere terms by the instance's bands divided by the focus ratio, so the focus path stays the fallback.
2. **Feed the cache.** Use one item per building at the facade centre with its main facing, and building-footprint boxes as the occluder. Budget 8 items per frame.
3. **Compare.** Save captures with the flag off and on, on WebGPU and WebGL: two adjacent facades with one in shade, night, a tunnel exit, and a rapid 180-degree cut. Record the active probe count (`regionViewer.probeGrids()`) first. Then measure on Arc per handoff step 4.

## Session 2 | 2026-12-19 (evening): wired in, and Claude is now integrator

ChatGPT's session timed out; Kenne handed the integrator role (region.ts, ezforest.ts, shared shader entry points, build config) to
Claude. Next jobs for Antigravity/Neon are in `HANDOFF-NEXT-ANTIGRAVITY.md`.

### Per-place lighting, `?radiance=local` (WebGPU only, default off): **implemented, tested, not yet measured**

- **Why a map and not per-object attributes:** Ironport's buildings are merged or instanced, so they can't carry a per-object value. `playkit/world/radiance/radianceMap.ts` keeps a 64 × 64 map of 4 m street-level cells that follows the camera.
  - **Addressing:** toroidal, so a move only re-samples the strip that changed owner.
  - **Order and budget:** nearest cells first, 48 cells per frame.
  - **Contents:** the luma of the up, down and horizon ratios.
- **Source:** checkpoint 03 found no detailed probe blocks in `public/games/apex`, so the map takes any band source. In region.ts, `localRadCell` uses the same blend as the focus (`DistrictLight` on a detailed block where one exists, the `ironport-bounce` street grid elsewhere), so it works on today's data and picks up detailed blocks when they are baked.
- **Shader:** `playkit/render/localRadianceGi.ts` uploads it as a half-float texture (repeat wrap, linear filter; 32-bit float filtering is optional in WebGPU). `enhanceMaterialWithPlaykitGi` multiplies the hemisphere up and down terms and the horizon lobe by cell ÷ focus.
  - At the focus the result is exactly today's.
  - It fades to neutral from 70 % to 92 % of the half-size, before the wrap can show.
  - It adds one texture per GI material. `opts.localRadiance: false` opts a material out (for one at the 16-texture limit).
- **Refreshes:**
  - the daylight weight moves by more than 1/32: every cell is re-sampled, nearest first;
  - a probe grid or the street grid loads: same;
  - the window moves an eighth of its size: only the new strip is re-sampled.
- **WebGL fallback:** unchanged (the flag is ignored).
- **Touched:**
  - new: `playkit/world/radiance/radianceMap.ts`, `playkit/render/localRadianceGi.ts`, `games/apex/tests/radianceMap.test.ts`;
  - `localRadiance.ts`: added `gridGroundAt`, precomputed band weights, `forgetGridReference`;
  - `radianceCache.ts`: `invalidate(gridsEdited)`;
  - `playkit/render/liveLighting.ts`: `localRadiance` on `PlaykitGiUniforms`, `opts.localRadiance`, multipliers in `enhanceMaterialWithPlaykitGi`;
  - `region.ts`: imports, `localRadCell`, map and GI creation before `initRegionTslContext`, the invalidate hooks on grid load, the step in `stepProbeGrids`, `window.apexLocalRad`.
- **Tests:** `radianceMap.test.ts` 4/4, `localRadiance.test.ts` 9/9. The full render set is 15 files, 56/56 (strata, foliage, heroTrees, fronds, treeAtlas, atlasPageCache, ironportStrata, viewDetail, probeGrid, cliffFoliage, ironportLighting, districtLight, localRadiance, radianceMap, renderBudget). tsc is clean on the new files.
- **Live check, headless, Ironport Grand Circuit, low tier:**
  - WebGPU with `radiance=local`: 0 page errors; the map fills (window values 0.20–1.59, e.g. a shaded street reading 0.40× the focus' ground bounce).
  - WebGL with the flag: map off, 0 errors.
  - The image A/B is still being re-run. The first attempt was invalid because a race was running (cars, HUD and start lights differed between runs); the re-run uses the free viewer with clear day and clear weather.

### Defaults to review (integrator decision, not yet measured on Arc)

- **On for every tier:** `treeLod` (screen-space fronds), `groveLight`, and `treeAtlas` wherever hero trees load.
- **On at higher tiers:** `strata` at high tier (desktop), `heroTrees` at mid and high (desktop).
- The handoff asks for experimental paths to stay switchable with the fallback kept. They are switchable, but none has an Arc measurement yet.

### Session 2, later results

- **Temp production build:** `npm run apex:build -- --outDir D:/plajah-tmp/apex-verify-1797736364` exits 0 in 37 s, with every lane's files in. The chunk hashes are identical to `public/games/apex/play`, which someone rebuilt at 22:01.
  - The `ezforest` chunk is 4.0 MB (3.0 MB gzip) because `@dgreenheck/ez-tree` inlines 20 JPEG and PNG data URIs. This predates tonight, but it is worth splitting out for load speed later.
- **Headless image A/B for `radiance=local`:** abandoned as unreliable.
  - Race mode: cars, the HUD and the start lights differ between runs.
  - Menu mode: the attract slideshow overrides the camera and the map is paused (`mapMode`).
  - Free roam: headless software WebGPU stalls on `page.screenshot` (30 s timeout, twice).
  - Every load had 0 page errors.
  - **Next:** Kenne drives Ironport in Edge on real hardware with and without `?radiance=local`. Once Antigravity's perf harness exists (Job A), measure it there.
- **Neon impostor ring:** not wired. It is a WebGL2 GLSL `ShaderMaterial`, which the default `WebGPURenderer` doesn't take, and it overlaps `TreeAtlasBatch`. Job C in `HANDOFF-NEXT-ANTIGRAVITY.md` now asks for a TSL version scoped to the outer card ring.
- **Next executable step for the integrator:**
  1. Read `HANDOFF-ANTIGRAVITY.md` / `HANDOFF-NEON.md` for Job A/B/C results.
  2. Swap in a re-baked `ironportStrata.json/.bin` if Job B delivers one.
  3. Run the perf harness on the default flags against `strata=0&heroTrees=0&treeAtlas=0&treeLod=0&groveLight=0`, and against `radiance=local`.
  4. Get Kenne's decision on the default-on flags.
- **Decision (Kenne, 2026-12-19):** the default-on render flags stay on. Measure them with the harness; don't turn them off.

### Session 2: per-place lighting on WebGL2

- **What changed:**
  - `playkit/render/webglLighting.ts`:
    - `PK_WEBGL_GI_PARS` gains `#ifdef PK_LOCAL_RAD` uniforms; `buildPlaykitGiInjectGlsl` scales the lower, upper and horizon GI by the map ratio (the same maths as the TSL `relNode`);
    - new `pkWebglGiPars(gi)` adds the define only when the GI uniforms carry `uPkRadMap`;
    - new `createWebglLocalRadiance(map)` makes a half-float texture plus uniforms.
  - `buildingShaders.ts` (facades and glass) and the generic GI patcher opt in. The terrain shader keeps plain `PK_WEBGL_GI_PARS` because it is short of texture units.
  - `region.ts`:
    - the map is now built for both renderers;
    - on WebGL its uniforms are merged into `apexLighting.uniforms` right after construction;
    - `stepProbeGrids` uploads whichever side exists.
- **Checks:**
  - targeted `tsc` exits 0;
  - `typecheck:apex` lists 148 errors, none of them in the touched code.
- **Headless results** at a shaded Ironport street (course point 0.7, with "down" focus 0.40):
  - WebGPU: the map fills from 0.20 to 1.06.
  - WebGL at high tier: 19 programs compile with `PK_LOCAL_RAD` and 0 errors (only the old X4122 and X3595 warnings). The focus is correct, but software GL was too slow to fill the window in 40 s.
- **Test-harness bug, fixed:** `regionViewer.freeAt(p, q)` takes ground points `[x, z]` and `[x, z]`. The earlier scripts passed `[x, y, z]` plus a quaternion and spawned at z ≈ 14, so the free-roam captures before this note were at the wrong place.

### Session 3 (2026-12-20): city layout and Ironworks fixes (uncommitted)

- **Cathedrals** (`src/cathedralParishes.ts`, test `tests/cathedralParishes.test.ts`): Kenne asked for the cathedrals to be spaced like real ones and chose "move to other towns".
  - 5 stay downtown, at least 600 m apart; the other 20 move to level, unblocked neighbourhood lots 1.2–4.5 km out, at least 700 m from any other cathedral.
  - The downtown lots they leave get their city buildings back.
  - In game: minimum spacing 607 m, 0 page errors. `?parishes=0` turns it off.
- **Tower bases** (`src/towerPodiums.ts`, test `tests/towerPodiums.test.ts`; `playkit/parts/families/tower.ts` gains `shaftScale`): Kenne wanted wider bases (retail, lobbies) and some broader traditional towers.
  - Slender towers (height over 4.5× their narrower side) grow a 3–5 storey podium up to 1.8× their footprint, kept off roads, rail and other towers. The tower above keeps its own size.
  - About a quarter of the towers that can grow 1.65× or more become four-step pre-war or Art Deco towers instead: at most 60% of their old height and at most 4× their narrower side (`TRAD_ASPECT`).
  - In game: 70 podiums, 47 traditional, 43 city lots cleared. `?podiums=0` turns it off.
  - Reshaped towers skip the Strata bake, which no longer matches them. A Strata re-bake should pick up the new shapes.
- **Ironworks:**
  - **Doubled road surface:** the concrete bridge deck under the course had its top face 6 cm under the asphalt and z-fought at distance. It now sits 30 cm down (`DECK_TOP` in `industrialCircuit.ts`).
  - **Spiky start-line overpass:** the highway's edge skirt (`countryScenes.ts`) hung a curtain from the 28 m deck to the ground, and the centroid clip cut it into spikes across the course.
    - The skirt is now skipped over bridge spans and never drops more than 1.5 m.
    - Dry-land bridges get solid wall piers where `pierClear` allows (off courses, painted roads and rail).
  - **Buildings floating on hillsides:** industrial buildings took their height from their centre point only. In `region.ts` `startIndustrialArchFn`, they now sit on the lowest ground under their 5×5 footprint sample; lots that fall more than 3.5 m are dropped (25 buildings).
- **Ironworks art pass:** Kenne gave his industrial reference stills to ChatGPT, which owns the "very industrial but visually rich" cleanup. Before editing `industrialCircuit.ts`, `countryScenes.ts` or `startIndustrialArchFn` in `region.ts`, merge with the uncommitted fixes above.
- **Captures:** `D:/plajah-tmp/ind/c-*.png` (overpass, parish), `e-*.png` (towers from above, asphalt on the deck).

## Session 3b — utility grid (2026-12-20, uncommitted)

Kenne: power lines must lead from real sources; the city needs a water works, mains, sewers, manholes and street drainage, map-wide.

- `src/utilityGrid.ts` (pure, tested in `tests/utilityGrid.test.ts`) plans it all from the sim road graph plus the built lots:
  - **Power:** loads from floor area → bulk substations by feeder reach and capacity (90 MW). Idle ones are pruned, and small road fragments take a tap line instead of a yard.
  - **Transmission:** a tree from the river plant and the Millbrook wind farm, closed into loops. It is routed by A* over a 40 m raster: underground through built-up cells, tall towers across rivers ≤ 650 m, lattice towers in open country.
  - **Distribution:** wood poles with transformers on suburban and rural feeders; vault lids in the tower core.
  - **Water:** a treatment works on the shore with its intake, mains, hydrants at the kerb, valve covers, and water towers on high ground per district.
  - **Sewer:** gravity sewers to a sewage works per town, with lift stations, manholes, kerb inlets at the gutter, and storm outfalls. Septic only where no town sewer reaches.
- `src/utilityGridMeshes.ts` builds them: instanced per 400 m cell with `maxDist`; works merged; turbines animate.
- `region.ts` `buildUtilityGridLayer` replaces the old hard-coded `utilities.json` substations, pylons and spans at runtime. The plant still comes from `tools/plan_utilities.py`.
  - `?grid=0` brings back the old lines.
  - `referenceScenes.ts` leaves its Millbrook turbines and autumn-street poles to the grid when it is on.
- Full plan: about 1.5 s at load, after `cityCorePromise`. The log `[apex] utility grid {...}` gives the counts; `window.apexUtilities()` in DEV.

### Session 3b wrap-up (Antigravity, 2026-12-20 — finished after session limit)

- **Found in Session 3b captures (`D:/plajah-tmp/util/s-*.png`):**
  1. `s-substation.png`: `sub-0` overlapped a downtown skyscraper lobby.
  2. `s-water-works.png`: `water-treatment` (`130 × 100 m`) clipped straight through Civic Riverfront monuments/pavilions.
  3. `s-sewage-works.png`: `wastewater-treatment` (`160 × 120 m`) pad hung over the shoreline water edge.
- **Root causes & fixes:**
  - `games/apex/src/region.ts`:
    - `insideBuilding(x, z, margin)` previously inspected only a single `60 m` `colGrid` cell; updated to scan every cell covered by `margin` (deduped with `Set` when multi-cell).
    - `buildUtilityGridLayer` now awaits `civicDone` (set in `buildCivic()` `finally`) alongside `refDress`, adds `blockedArch` (`archTowerLots`), `blockedCivic` (`civicSpots`, `+115 m`), and `blockedFest` (`festivalData.sites`), and checks full radius `r` instead of `r * 0.6` / `r * 0.7`. Also checks `blockedArch(x, z, 0.8)` in `standFree` and `footFree`.
  - `games/apex/src/utilityGrid.ts`:
    - `flatAt` now checks all 8 perimeter points (4 cardinal + 4 diagonal corners at `0.72 * r`) so treatment pads don't hang over water.
    - `placeSub` prefers lots with zero buildings within `45 m` (`bk.sum(px, pz, 45) > 0 ? 1e5 : 0`) inside `720 m`.
    - `shoreSite` uses true half-diagonals (`82 m` for water treatment, `96 / 58 m` for wastewater treatment).
- **Verification:**
  - Tests: `utilityGrid.test.ts` **2/2**, `cathedralParishes.test.ts` **3/3**, `towerPodiums.test.ts` **3/3** passed.
  - Typecheck: `tsc --noEmit --skipLibCheck --types "" ... games/apex/src/utilityGrid.ts games/apex/src/utilityGridMeshes.ts` exited `0`.
  - Live browser (`D:/plajah-tmp/util/verify-fixes.mjs`, `?webgl=1&tier=low`, `browserlock`, **`pageErrors: 0`**):
    - `[apex] utility grid`: `streets: 3740, servedStreets: 3343, loadMW: 587, substations: 16, towers: 212, overheadKm: 47.6, undergroundKm: 7.5, poles: 5830, hydrants: 3465, waterTowers: 6, mainKm: 318.1, sewerKm: 340.5, manholes: 4996, inlets: 13982, lifts: 63, septicBuildings: 232` (`plan 2983 ms, meshes 225 ms`).
    - `wtp nearest civicSpot: festival stage @ 400.5 m` (was `0 m`).
    - Captures visually inspected (`D:/plajah-tmp/util/`): `after-sub.png` (clean empty downtown block, zero skyscraper overlap), `after-wtp.png` (clear waterfront parcel + shoreline intake house), `after-wwtp.png` (grounded entirely on dry land), `after-wtower.png` (clear hilltop beside church & trees).
- **Pre-existing issues observed in `probe.mjs high` captures (NOT modified):**
  - `p-corner-high.png` (`2514, 3163`): floating flat tan rectangles above the street (highway/roof skirt artifact at `tier=high`).
  - `p-drain-high.png`: sidewalk strip slightly floating beside the curved gravel access track; foreground camera sat right behind a traffic-signal mast.
- **Still untested:** Real Intel Arc headed gameplay pass (`?grid=1` default, `?radiance=local`, `p-drain`/`p-corner` close-ups, and our Session 6 `photorealArchMaterials.ts` glass fix in moving chase cam) and `runMatrix.mjs` hardware FPS timings. Also see Session 6 in `HANDOFF-ANTIGRAVITY.md` for the 3-file glass/headlight spec (`buildingShaders.ts`, `tsl/apexMaterialsTsl.ts`, `region.ts`).

## Session 3c — road edges (2026-12-20, uncommitted)

Kenne: the geometry along the roads looked rudimentary. In-game raycasts named the pieces (the `map-roads-overlay` hits are the hidden map-mode overlay; ignore them).
- `townStreets.ts`:
  - Walks are laid a run at a time. A walk standing more than 0.4 m off its ground is dropped, since that ground is a bank.
  - Runs under 20 m are not laid, nor kerbs under 8 m.
  - Each walk is a slab with concrete edges and end faces, so it no longer floats.
  - Kerb runs end with a closed square face.
- `countryScenes.ts`: every ribbon (dirt and drive too, not only paved) gets the edge skirt into the verge. Dead ends away from junctions get an end skirt.
- `utilityGrid.ts`: a sim `dirt` edge is never urban, so no gutter inlets or hydrants appear along a farm track.
- Not done:
  - The brown sheet over the camera at the (2514, 3163) corner is a terrain LOD tile above the drive surface. This is the coarse-terrain follow-up.
  - The downtown Ironport corner aprons.
  - The stray white dash on the dirt stub near (2597, 3192).
- Before/after: `games/apex/road-edges-before-after.png` (review image, not for commit).

### Session 3c follow-up (Antigravity, 2026-12-20)

- **Stray white dash near `(2597, 3192)` — fixed:** Live raycast on `D:/plajah-tmp/road-fixes/before_drain.png` confirmed it was `junction-line` (`#eeeeea`) from `intersections.ts` painted across the `country_roads.json` dirt stub at `[2580, 3192]`. Added `if (a.cls === 'dirt') return;` in `games/apex/src/intersections.ts` (stop signs kept) + regression test in `games/apex/tests/roadMarkings.test.ts` (**5/5**). Verified gone in `D:/plajah-tmp/road-fixes/after_drain.png` (top hit `country-dirt`).
- **Downtown Ironport corner aprons — fixed:** Added outward-opening `1–4` step sidewalk/curb corner-wedge fans in `games/apex/src/region.ts` `buildCurbs()` (`dDot > 0.05`, skips inward/overlapping corners, zero road encroachment). Live boot logged `curbs 3353 lines 46240.75 quads 3060 corner aprons`, visually verified in `D:/plajah-tmp/road-fixes/after_downtown.png` (`PAGE_ERRORS: 0`).
- **Floating brown sheet at `(2514, 3163)` — not reproduced:** Two fresh `tier=high` runs (`D:/plajah-tmp/road-fixes/before_corner.png`, `after_corner.png`, tile `[2976, 3336]` at `dist=493, lvl=0`) did not show the overhead brown sheet from the 2:49 PM `p-corner-high.png` capture. Still unverified whether a specific overcast/weather or camera-travel path triggers it.
- **Pre-existing notes seen in logs/captures (not modified):** `intersections` logged 4× and `curbs` 2× during boot; small circular planter/shrub beds sit slightly perched on the grassy slope in `after_drain.png` / `after_corner.png`. Temp production build (`--outDir D:/plajah-tmp/apex-verify-s9`) exited `0` (`724` modules, `38.27 s`). Intel Arc hardware FPS & moving chase-cam checks remain untested.

## Session 3d — brown planks through buildings (12-20)
- Cause: steelworksDistrict.ts works floor packed cells as `i*65536+j`; cells with negative j (just south of z=0) decoded to z≈524 km and
  shared vertex ids with real z=0 cells, so ~524 km-long triangles crossed the map near ground height (the "brown planks"/overhead sheet,
  e.g. at 2514,3163). Fixed with an offset key ((i+32768)*65536 + (j+32768)). Not the terrain — the earlier "coarse LOD tile" guess was wrong.
- Review image: games/apex/planks-before-after.png (not for commit). Other `*65536` hashes in src are lookup-only and safe.

## Session 3e — suburban landscaping (12-20)
- New src/suburbanLandscape.ts, hooked in region.ts (startLandscape after cityCorePromise; per-frame landscape.update; ?landscape=0 turns it off).
  Streams 96 m cells within 330 m of the camera on town ground (60 m cells within ~70 m of city buildings / rural town lots):
  mounded mulch beds with shrub masses + flower clumps (+ brick edging), brick retaining walls (terraced on steep banks) with hedge rows by
  the streets, raised brick planters by buildings, brush/ornamental grass and boulders on the open turf. 5 instanced plant meshes + one
  mulch and one brick mesh per cell. Leaf cards use a canvas leaf-cluster texture (real cut-out edge).
- Review images: D:/plajah-tmp/util/lc-*.png. Not yet measured on a real GPU (headless fps is meaningless).

## Session 3f — map-wide cleanup + purposeful town landscaping (12-20)
- Verge slopes (region.ts buildVerges): the `verge-slope` meshes along country roads drew in a flat olive colour (big green slabs at
  scenic/jct-south); on WebGPU they now use the terrain material with terrain uvs. WebGL unchanged.
- City items: none on water (3 of 5 footprint samples hAt < 1.6) and none on a venue's site (venues.near). Rural town lots also refuse
  venue sites (a shop stood in the fair's derby bowl wall).
- Halcyon Gateway / Northgate approaches (riverBridges.ts): the 2 m barrier blocks every 10 m (read as posts with no guardrail) are
  replaced by a continuous concrete parapet + steel top rail on posts every 2.5 m.
- Landscaping rebuilt on URBAN-LANDSCAPE-COUNCIL.md (game root): foundation strips along facades, mirrored entry pair (beds or planters)
  on the facade facing the nearest street, retaining walls only where a town street's bank is over 1:6 (hedge along the top), a 14 m
  frontage rhythm of low beds along town streets, gateway beds at town junction corners, erosion bands on banks over 1:4. Lawns stay open.
  New opts: buildings / streets / junctions / frontDir (region.ts startLandscape bins city items + rural lots and reads the sim graph).
  totals.slowestMs reports the worst cell build (205 ms in headless before the facade early-out; watch it on a real GPU).
- Audit tools: D:/plajah-tmp/util/audit.mjs, spots.mjs, land.mjs, deck.mjs. window.apexAuditHooks (DEV) exposes the placement tests.
- Audit follow-up (measured each flagged piece against meshH, D:/plajah-tmp/util/sink.mjs): junction lamps/heads are on their poles
  (5-6 m up is right), the cliff grandstand and pit garages are seat tiers/roofs, the country verge-rail posts sit on the bridge
  approach, rural-town highs are rooftops: no change. Real: Ironport streetscape (ironportStreetscape.ts) laid every plaza piece at the
  building's base, so on a slope the steps/planters were 1-2 m under the ground and the flat apron slab poked through the terrain in
  scallops along the street. Now each piece (not the apron) is lifted by the ground's rise where it lands (groundAt passed from
  ironportTowerRuntime), and the apron is left out where the ground under it varies by more than 0.35 m.

## Session 3g — Neon foliage + impostor ring wired behind flags (12-21, uncommitted)
- Both default OFF; with neither flag the forest is the pre-flag EzTreeField + photographic cards. No region.ts change (flags read in
  src/foliage/flags.ts). Capture URL: `?neonfoliage=1&impostorRing=1` (add `&heroTrees=1` if the machine's tier is 'low' or a phone,
  since region.ts only loads hero trees otherwise). `?impostorRingR=` sets the ring's outer radius (default 640 m, 300..2400).
- `?neonfoliage=1`: heroTrees.loadHeroes loads all four Neon variants keyed by manifest seed (107/211 fir A/B, 409/521 oak A/B = the
  pnw-douglas-fir / nordic-spruce / great-lakes-oak / silver-birch sets EzTreeField already plants) and keeps aPivot (normalized),
  aWind, aLeafThick. Hero buckets draw with src/foliage/neonMaterials.ts: Neon's own bark/spray textures; pivot wind, baked crown AO,
  thickness backlit SSS, rain wetness; EzTreeField's IGN hand-over + instance tint. WebGPU = MeshStandardNodeMaterial (+ Playkit GI),
  WebGL2 = the adapter's GLSL patched for instancing. B variants use their own baked atlases in TreeAtlasBatch (atlasMaps(oak, id)).
- `?impostorRing=1`: src/foliage/impostorRingField.ts, one per EzTreeField: every tree point between the 3D envelope and the outer
  radius drawn as the matching baked impostor (createImpostorRingNodeMaterial on WebGPU, shared across fields; createImpostorRingBatch
  on WebGL2). Inner fade = complement of the 3D/atlas fade-out; new optional outer fade (uFarR) = complement of the cards' fade-in, and
  syncEnvelope moves the cards' uNearR out to it only once every live field has filled its ring (falls back to cards if atlases fail).
  Refresh every 24 m of camera travel; ≤12000 impostors per field (a capped field pulls the card ring back in to what it drew).
- Tests: games/apex/tests/neonFoliage.test.ts (6) + foliage/heroTrees/treeAtlas suites, all pass. NOT yet seen on a GPU.
- Look for in the first GPU run: LOD0→1→2 pops on near Neon trees (26/68 m bands), 3D→atlas swap at ~105-145 m, envelope (~230-250 m)
  and outer (~626 m) dithered seams, far-ring sparkle (atlases have no mips by design), SSS/wet brightness on spray, WebGL2 ring
  colours (its own sun preset; only sun direction + FogExp2 are synced). Autumn street-tree leaf colours are not carried into the ring.
- Assets: src/foliage/generated/impostors/ and generated/textures/ are untracked in git; they must ship with any build that uses these flags.

## Session 4 (2026-12-21): Strata delivery and Radiance scaling (uncommitted)

Kenne's goal: the densest games in a browser at a 60 fps baseline, tuned for delivery over the internet, scaling up by itself on stronger GPUs, and running on MediaTek, Qualcomm, Apple, Intel, AMD and NVIDIA. This session targets network latency and main-thread stalls.

- **`playkit/world/strata/pack.ts`, rewritten:**
  - Reads stay serialised until the host answers. A 200 (no range support) still serves every queued read from one body.
  - After a 206, up to 4 reads run in parallel and share one HTTP/2 or HTTP/3 connection.
  - Identical ranges in flight are shared.
  - Each read carries a Fetch Priority: `high` for a swap the camera needs, `low` for a prefetch. High reads go ahead of queued low ones.
  - Time to first byte and throughput are tracked as moving averages (`latencyMs`, `bytesPerMs`, `leadSeconds(bytes)`).
  - `dispose()` rejects queued reads instead of leaving them hanging.
- **Decoding:**
  - `strata/decode.ts` (pure) merges every leaf of a material into one batch, so a tower costs one draw per material instead of one per cluster.
  - It validates as it reads, with one NaN/Infinity test per vertex and an index bound check, and throws on a corrupt pack.
  - `strata/decoder.ts` + `decodeWorker.ts` run it on one module worker. Bytes are copied, so the pack's cached file is never detached. If the worker dies, decoding falls back to the main thread.
- **`ironportStrataStream.ts`:**
  - `TowerStream.update(t, cam, focalPx, velocity?)` prefetches a tower the camera is heading for. The lead time is round trip + transfer + decode + 0.25 s, bounded to 0.25–3 s.
  - The swap still follows the current camera, so nothing shows early.
  - `status()` adds `prefetched` and `draws`.
  - `detailedTower` (sync) is kept for tests and tools.
- **`ironportTowerRuntime.ts`:** shares one `StrataDecoder`, computes camera velocity on the 4 Hz tick (a jump over 150 m/s counts as a cut and gives zero velocity), and adds `stats.strataNet()`.
- **Radiance:**
  - `RadianceMap.stepFor(budgetMs)` samples until a time budget runs out instead of a fixed 48 cells, and tracks `cellsPerMs`.
  - `FrameBudget.workMs` is 2 / 0.8 / 0.3 ms at pressure 0 / 1 / 2.
  - region.ts uses it (`?adaptiveDetail=0` gives a fixed 1 ms). Faster CPUs fill the map in fewer frames.
- **`frameStats()`** adds `strataNet` and `radiance {pending, cellsPerMs}`.
- **Tests:**
  - new `tests/strataDelivery.test.ts`: 5/5.
  - `ironportStrata` 4/4, `strata` 6/6, `radianceMap` 4/4, `localRadiance` 9/9, `renderBudget` 4/4.
  - Targeted tsc is clean on the touched files.
- **Live checks:**
  - `smokeStrata.mjs`: all 6 ranges over HTTP, 39/39 maps, 0 GL errors, and the towers render intact (`D:/plajah-tmp/strata-v2.png`).
  - In-game: WebGPU loads with the worker decoder started (`strataNet.worker: true`). The browser pane was hidden, so the loop didn't tick and no in-game streaming or FPS was measured.
- **Next:** check in Edge on real hardware that `frameStats().strataNet` and `radiance` fill during an Ironport lap. Then move the radiance sampler itself to a worker, or WebGPU compute.

### Session 4b (2026-12-21): Radiance sampling moved to a worker (uncommitted)

- **New files:**
  - `playkit/world/radiance/streetCell.ts`: `StreetCellSampler` is the one shared cell blend (the district grid through DistrictLight, the street bounce elsewhere). The main thread and the worker both use it.
  - `radianceWorker.ts`: holds its own copies of the street grid and probe grids and answers batches of cell centres with luma triples.
  - `radianceFeed.ts`: the main-thread client.
    - Batch size follows the worker's measured speed (about 6 ms of work per batch, 2 batches in flight, 32 to 1024 cells).
    - If the worker fails, the cells it held are queued again, `alive` goes false, and the main thread takes over.
- **RadianceMap:** new `takeCells`, `applyCells` and `requeueCells`. `applyCells` skips cells whose owner changed while they were out, so cells keep their re-dirty and recentre guarantees. `luma` is exported.
- **region.ts:**
  - `localRadCell` now uses `radCells` (a StreetCellSampler).
  - Grid and street loads also feed the worker.
  - `stepProbeGrids` pumps the feed and only falls back to `stepFor` when there is no worker.
  - `?radianceWorker=0` forces the main thread.
  - `frameStats().radiance` adds `worker`, `workerCellsPerMs` and `workerLanded`.
- **Tests:**
  - new `tests/radianceWorker.test.ts`, 3/3:
    - the shared sampler gives exactly the old ProbeGridSet + DistrictLight + StreetBounce blend;
    - a worker-filled map matches the main-thread map bit for bit (real Ironport street grid plus a real bake);
    - cells whose owner changed while they were out are dropped, and when the worker dies the main thread takes over.
  - Every other radiance and strata test is still green. Targeted tsc is clean.
- **Live check:** headless, `?radiance=local&tier=low`, free roam at Ironport.
  - The worker filled all 4,096 cells; the main thread sampled 0 cells; 0 errors.
  - The worker ran at about 680 cells/ms on street-grid-only data; no district blocks are baked yet.
  - Headless fell back to software WebGL2, so its fps is meaningless.
- **Still open:** the focus sample (one per frame) stays on the main thread on purpose. Measure in Edge on real hardware.

### Session 4c (2026-12-21): smaller Strata delivery and an on-device cache (uncommitted)

- **PJS2 wire format** (`playkit/world/strata/packCodec.ts`), lossless:
  - leaf clusters only;
  - 8 vertex lanes as delta-coded float bits;
  - byte-planed streams;
  - delta-coded indices;
  - raw DEFLATE, decoded by the platform's own `DecompressionStream` (browsers and workers).
  - Range responses from a CDN carry no HTTP compression, so before this the raw pack crossed the wire at full size.
- **Result:** 1,264,280 → 281,713 bytes (4.49×). IPT-111 alone is 8.8×.
- **Tool:** `games/apex/tools/packStrataWire.ts` writes `src/ironportStrata.wire.bin` and adds `wire {offset, bytes}` per record plus `wire {encoding, totalBytes}` to `ironportStrata.json`. It refuses to write unless every leaf round-trips byte for byte. **Re-run it after every `bakeStrataTowers.ts` bake.** Lossy quantization was considered and rejected: UVs are in world metres up to 374, and lossless already gets 4.5×.
- **Decoder and worker:** decode the `packed` form (unpack, then the usual validating `decodeTower`).
- **`StrataPack`:**
  - `encoding` field.
  - Optional `persist` cache name: every range is kept in Cache Storage, keyed by the content-hashed pack URL plus `?pjr=a-b`.
  - Other pack URLs in that cache are cleared on first open; a wrong-length entry is dropped and fetched again; quota errors skip the cache.
  - `cacheHits` counter.
- **`towerPack()`:** uses the wire pack (cache `plajah-strata`) when the index has it and `DecompressionStream` exists, and falls back to the raw `.bin`.
- **Tests:** `strataDelivery.test.ts` 8/8:
  - lossless across all six towers (identical draw arrays);
  - corrupt or truncated input rejected;
  - a wire tower streams end to end, with only the packed bytes on the network;
  - a cache revisit uses no network, old versions are cleared, and a damaged entry is re-fetched.
  - Also `ironportStrata` 4/4 and `strata` 6/6.
- **Live, headless Chrome:** `smokeStrata.mjs <png> first --revisit`, extended to serve both packs and to add a revisit pass:
  - first visit: 6 wire ranges, 281,713 bytes, 39/39 maps, 0 GL errors;
  - revisit: **0 network bytes**, 6 cache hits;
  - the render is pixel-identical to the raw-pack render (0 differing bytes against `D:/plajah-tmp/strata-v2.png`).
- **Production build:** `npm run apex:build` to a temp dir exits 0 and emits `ironportStrata.wire-*.bin`, `decodeWorker-*.js` and `radianceWorker-*.js`. The temp output was deleted (D: has 17 GB free).

### Session 4d (2026-12-21): tree bundle 4 MB → 78 KB (uncommitted)

- **Cause:** Apex uses `@dgreenheck/ez-tree` (MIT) only to grow branch and leaf geometry. EzTreeField draws that geometry with our own bark and leaf textures from `public/games/apex/tex`. The package's prebuilt file inlined its 20 images as base64 and decoded all of them on import, and Apex never used any of them.
- **Fix:** `games/apex/vite.config.mjs` adds the plugin `apex-ez-tree-lean`:
  - it resolves the package to `src/lib/index.js` (its ES source);
  - it swaps the library's `./textures` for `src/ezTreeNoTextures.ts` (empty textures);
  - `optimizeDeps.exclude` keeps the dev prebundle from inlining the images again;
  - the steady config inherits it. Ravencrest and Era Clash are untouched.
- **Size:** the `ezforest` chunk goes from 4,021,674 to 77,572 bytes (gzip 3,010,966 → 24,825), with 0 data-URI images and no image assets emitted.
- **Tests:**
  - new `tests/ezTreeLean.test.ts`: every preset × 3 seeds grows identical bark and leaf geometry (positions, UVs, indices) through the prebuilt package and the lean build;
  - `heroTrees`, `neonFoliage`, `foliage`, `fronds` and `treeAtlas` all green.
- **Live, headless, low tier, free roam at Ironport:** the tree field builds from the source modules plus the stub, with 0 errors.
- **If ez-tree is upgraded:** re-run `ezTreeLean.test.ts`. The plugin depends on the package keeping `src/lib/index.js` and `./textures`.


### Session 5 (2026-12-21): shared shader builds for instanced meshes (uncommitted)

- **Correction:** the "26,600 draw calls" figure was `renderer.info.render.calls`, which on WebGPURenderer counts render passes since page load. `drawCalls` is per frame. `frameStats().calls` now reports it. `calls` in older perf reports is not draws.
- **Cause of the missing city on the high tier:** three keys every InstancedMesh's shader on its own uuid. About 2,700 draws a frame sat out waiting for a build, and 3 builds started per frame.
- **Fix:** `playkit/render/sharedInstancing.ts`. Identical material + vertex layout = one build; each mesh binds its own instance buffers. Static-usage matrices or `userData.staticInstances = true` only; moving instances keep three's path. `?sharedinst=0` turns it off. `deferredBuilds.ts` starts one build per shader key.
- **Measured** (RTX 4070, headless Chromium, WebGPU, `tier=high`, 1080p; the machine was busy, so times are indicative and counts are reliable), Grand Circuit 66 %: off 678 draws, 211 ms render CPU, 683 ms frame; on, two runs: 1,938 draws, 77 ms, 92 ms and 1,913 draws, 154 ms, 189 ms. Timing varied 2x between identical runs and the off run had not finished loading, so do not quote a speedup. Fully built reference (`sharedinst=0&syncbuild=1`), two runs: 1,835 and 1,786 draws, 204 and 142 ms, same buildings and materials at 66 %. No reference picture exists for hero-block (its screenshot timed out).
- **Tools:** `tools/perf/drawTally.mjs` (draws by pass and source, screenshots, `--profile`), `tools/perf/cpuTop.mjs` (reads the profile).
- **Merged city cells on the high tier:** default since `9b266bc38` (another session; `?citycells=0` turns it off). Checked 12-22 on current code: 1,479 draws at hero-block and 1,064 at 66 %; trim, off-screen shadows and variant textures correct. Tests: `tests/cityCells.test.ts`.
- **Open:**
  - With background builds the circuit road at 66 % is dark while the pavement next to it is sunlit; with `syncbuild=1` it is lit. Also happens with `sharedinst=0`, so it predates this change.
  - The shadow pass re-hashes the material key of up to ~1,100 draws a frame: the shared shadow material's version moves whenever `alphaTest` switches between casters.
- **Tests:** `tests/sharedInstancing.test.ts` 4/4.

### Session 6 (2026-12-22): ground paint and earlier city textures (uncommitted)

- **Road paint looked like floating slabs.** Markings built as their own meshes wrote depth 3.5 cm (plus polygon offset) over the road, so GTAO and the contact shadows drew a dark edge round every bar. `playkit/render/groundPaint.ts`: `asGroundPaint(mesh)` stops the depth write and draws after the road; `layOnGround(...)` tilts a plate to the road. Use both for any new marking.
- **Used by:** junction stop lines and crosswalks, street centre and lane lines, parking stalls, scenic, country and industrial road lines, manhole lids, valve and vault covers, gutter grates. Not converted: cliff raceway, airport, pit road, rail crossings, Lumina courses, parking garage.
- **Black scraps by kerbs** were 5 cm thick level lids and grates. They are flat and tilted now; an inlet mouth is drawn only where a kerb stands behind it.
- **City textures on the full high tier** start when the blocks round the player are in (`earlyTextures` in `region.ts`), not after the whole core. At hero-block the walls were flat stand-ins until ~165 s after boot; now textured at the first sample.
- **Tool:** `tools/perf/cellProbe.mjs` (`--closeups=N` photographs crossings). Its `standIn` count also includes materials created after their texture had arrived, so it over-reports.
- **Paint joints measured** (`--seams`): largest step between end-to-end pieces 6.8 mm, 0.31 px. The small jagged steps at distance are aliasing at the 0.65 internal scale.
- **Street cars were one flat colour** because their windows, wheels and lamps were painted by an `onBeforeCompile` patch, which WebGPURenderer ignores.
  - `src/tsl/libraryCarTsl.ts`: `farCarMaterial` (distant cars get glass, tyres and lamps back) and `detailCarMaterial` (textured models).
  - `src/streetCars.ts`: textured `car/<id>_hy` models for traffic and parked cars near the camera. High tier: within 60 m, up to 36 parked. Lean tier: 32 m, 12 parked, 5 models. `?streetcars=0` turns them off.
  - Lab: `street-cars-lab.html`, photographed by `tools/perf/streetCarsLab.mjs`.
  - Known limits: the lettering on the police car, van and mail truck is garbled in the source textures, and the distant police car is plain blue.
  - Cost, high tier: 22 more draws and about 357k triangles at hero-block, none at circuit-33 (no cars within 60 m). Headless frame times were too noisy to use.
- **Parked cars no longer differ between loads.** They read the live `window.perfTier` as their models arrived, and the frame governor lowers that during loading. They now wait for `startsOnFullTier()` (`src/startTier.ts`), settled once in `region.ts`: the full high tier gets 10 distant kinds with shadows, everything else (pace mode included) 4 without. The detailed cars' range uses it too. Use it for anything built once.
- **Open:** traffic still reads the live tier when it is built (`simLayer.ts`: 72 or 240 cars, 5 or 26 kinds).
- **Comparing with `drawTally.mjs`:** a custom query replaces the default `tier=high`, so pass it yourself or the two runs can land on different tiers.
- **Tests (12-22):** 622 of 635 pass. Failing: `gtrPanels` (9), `championshipFit` (2), `atmosphere` (1), none of which load this session's files, and the `life` build-time limit, which passes when run alone.


### Street circuits, New Belle Isle, three tracks and the riverfront (2026-12-25, uncommitted)

- **Rule:** a street course is a lap along working streets; its barriers exist only while it is raced. Plans and reasons: `docs/apex-elohim/street-districts.md`, `docs/apex-elohim/dedicated-tracks.md`.
- **New courses:** Belle Isle Street Circuit, Belle Isle Heritage Course, Vintner's Vale, Strait Point, Fjordgate Ring. Civic, Riverwalk and Harbor were re-laid on real streets under their old ids. Ironworks keeps its line.
- **Map data changed:** `height2.*`, `albedo*.jpg`, `landclass.png`, `water_flow.png`, `civic_riverfront.json`, both architecture plans. Originals: `D:/plajah-backups/apex-before-strait`, `-landscape`, `-seawall`.
- **Faster checks:** `scripts/apex-hold.mjs` keeps one page open; `apex-snap.mjs` (pictures) and `apex-held.mjs` (probe, lap) use it. The probe takes about 3 s for nine courses. It tests real wall edges now, not boxes round them, so older "building on the course" counts for diagonal streets were too high.
- **Fixed on the way:** driveways of the new districts were dropped as islands by the network repair; mountain switchbacks were put into street junctions; paving of the cultural buildings ran over the footway; a 36 % dip in the Pinewood stage beside a railway portal; upside-down pylon legs.
