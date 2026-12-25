# The Plajah renderer

Decided 2026-12-22 (Kenne): grow our own WebGPU renderer beside three.js, one stage at a time. It is part of the Plajah platform: a game gets it by being on Plajah. It is not offered as a standalone engine.

## Rules

1. New world data and game code do not depend directly on three.js. In `playkit/world/pjworld/` only `threeHost.ts` may import it (a test enforces this).
2. A stage starts only after the one before it beats three.js in a real game.
3. three.js stays for tools, small games and older devices, perhaps permanently.
4. Effects shared with Fabula, Pixels and Stage take time and random seed as inputs, so a game can run them live and a video export gets the same frames every time.

## Stages

| Stage | What we own | State |
|---|---|---|
| 1 | The world format | v1 written: `format.ts` |
| 2 | The static world: city, roads, terrain, vegetation | Prototype draws Ironport towers in a lab. Not in the game |
| 3 | The frame: shadows, lighting, fog, upscaling | Not started |
| 4 | Moving things: cars, characters, effects | Not started |
| 5 | Native desktop: hardware ray tracing, DLSS, mesh shaders | Not started |

## What exists (`playkit/world/pjworld/`)

- `format.ts`: PJWorld v2 (see "The city's buildings, streamed"). Objects, up to three detail levels each, clusters of up to 124 triangles, one binary file.
- `cull.ts`: the visibility rule in TypeScript, used by the tests and to check the GPU.
- `shaders.ts`: GPU culling in stable draw order, and a WGSL port of Apex's building shader and three r184's lighting.
- `renderer.ts`: the renderer. Per view: two or three small buffer writes, three compute dispatches, and at most three indirect draws, whatever the size of the world.
- `threeHost.ts`: draws a PJWorld inside three's open render pass, sharing device, depth, shadow map and final image. It relies on r184 internals; recheck on every three upgrade.
- Lab: `games/apex/world-lab.html`. Runner: `node games/apex/tools/worldLab.mjs <outDir> shots:190 bench:190:1 bench:650:1`.
- Tests: `games/apex/tests/pjworld.test.ts`.

## Ironport test, 2026-12-22

RTX 4070 Laptop, installed Chrome, 1600x900. The modes drew the same camera positions in rotating order. The machine was shared with other work, so read these as ranges.

CPU time the towers add to `render()`, in ms, two runs each:

| | 190 towers | 650 towers | 190 towers, 2x resolution |
|---|---|---|---|
| three.js, batched as Apex does | 2.36 / 3.73 | 1.62 / 3.52 | 1.26 / 1.51 |
| the same in render bundles | 1.87 / 2.56 | 1.33 / 2.17 | 1.34 / 1.14 |
| three.js, 150 m cells | 10.86 / 15.30 | 21.25 / 26.73 | 6.16 / 4.56 |
| Plajah | 0.08 / 0.07 | 0.16 / 0.85 | 0.30 / 0.13 |

GPU time the towers add, in ms (render passes only; our culling passes are not included):

| | 190 towers | 650 towers | 190 towers, 2x resolution |
|---|---|---|---|
| three.js, batched as Apex does | 1.18 / 1.15 | 6.25 / 5.71 | 3.71 / 3.49 |
| three.js, 150 m cells | 0.93 / 0.92 | 4.02 / 3.70 | 2.87 / 2.71 |
| Plajah | 1.12 / 1.10 | 3.84 / 3.19 | 3.65 / 3.42 |

- **CPU target (5x less than the game's batching):** met in four of six runs (10x to 53x), missed in two (4.1x and 4.3x).
- **GPU:** level with the game's batching for 190 towers, about 40% less for all 650. Cells are cheaper than ours for 190, probably because three sorts them front to back and we do not.
- **Look:** mean difference 0.09 to 0.25 of 255 across four shots, against the corrected three.js shader (see the two faults below).
- **Culling:** the GPU list equalled `cull.ts` exactly in six views (three camera, three shadow).

### What this does not show

- Apex's towers are already well batched: they cost 1 to 4 ms, not the 140 ms measured in dense scenes. The gain has to come from moving the rest of the city (props, streetscape, buildings loaded from files) into this format. That is untested.
- Not supported yet: environment reflections, Radiance, fog, local lights, motion vectors, reversed depth, transparency, streaming, vegetation. The lab lights both renderers with one sun and one sky light only.
- Detail levels are tested on the CPU side; the lab holds only one level.
- One GPU. Nothing measured on Intel, AMD, Apple or phones.

## Two faults found in Apex's building shader, fixed 2026-12-22

In `playkit/parts/photorealArchMaterials.ts`, WebGPU version.

1. **Wrong tints, scale and finish.** Materials with the same texture share one compiled shader, and its inputs were tied to the first material built. Green glass drew blue. The inputs now read the material being drawn (`ArchMaterialReference`). Shaders are still shared, so there are no extra builds.
2. **Speckled windows.** `normalWorld` is the bumped normal once `normalNode` is set, so the room and pane maths jittered. It now uses `normalWorldGeometry`.

Check: in four lab shots the shared shaders match one shader per material exactly (0 pixels differ). `games/apex/tests/ironportLighting.test.ts` covers both and fails on the old file. To compare with an older copy: `BEFORE=<file> node games/apex/tools/worldLab.mjs <outDir> shots:190`.

## Shader port, second pass (2026-12-22)

Another session then changed the game's building shader: wall tints from `getArchWallTint(id)`, uplight strength `1 / gain`, brighter rooms and stronger street reflections in glass (shader keys opaque v8, glass v12). `shaders.ts`, `format.ts` (`heritageLight` is now a number) and `worldLab.ts` have the same values. Mean difference from three.js over the four shots: 0.08 to 0.37 of 255; culling still exact in six views. The timing results above are from before this change. Any later change to the building shader has to be ported here too.

## Shader port, third pass: the drawn walls (2026-12-22)

The game's opaque walls now use drawn textures with real relief (`WALL_SETS`, opaque v9). Ported: per-unit picture swapping, relief and roughness from one map, the grime map. `PJMaterial.wall` holds the pattern, and images shared by several sets are stored once.

- Matches the opaque v9 / glass v12 shader. Mean difference from three.js over the four shots: 0.31, 0.39, 0.52 and 0.13 of 255. Culling still exact in six views, no GPU errors.
- 190 towers, two runs, ms added, three.js as batched vs Plajah: CPU 1.56 / 1.40 vs 0.12 / 0.13; GPU 1.33 / 2.04 vs 1.41 / 2.30. So 11 to 13 times less CPU, but 6 to 13% more GPU.
- **Not ported:** later edits to the same file the same evening (opaque v10, glass v13: street bounce light, daylit rooms, hedges, lobbies). Port them once that work has settled.
- **Known difference:** window edges on some walls sit up to about 14 cm (typically 4) from three.js's, by calculation, since the first port. Likely cause: the pane grid multiplies the wall direction by the distance from the world origin, and our 16-bit normals round that direction. Not yet proven by a run.

## The frame's extra pictures (2026-12-23)

Apex's frame asks every surface for more than colour (`playkit/render/unifiedPost.ts`): the view normal (ambient shading, reflections), metalness and roughness (reflections) and screen motion (anti-aliasing). The renderer used to leave those targets untouched, so its pixels would have had no ambient shading, wrong reflections and smeared anti-aliasing in the game.

- `shaders.ts`: `surfaceWgsl(layers)` writes whichever of `color`, `normal`, `metalRough`, `velocity` the frame's targets ask for, in their order. One shader module per layout.
- `renderer.ts`: `PJTarget.layers`, `PJRenderView.motion` (world to clip without jitter, this frame and the last). The view block grew from 256 to 384 bytes.
- `threeHost.ts`: reads the layout from the names of three's render targets and keeps each camera's last matrix. Jitter is removed by zeroing the projection's off-centre terms.
- Lab: `lab.layers(k)`, runner job `layers:<towers>`. Result for 190 towers, three views, against three.js in the same four targets (values are 0..1; motion is in screen units):

| Layer | Mean difference | 99th percentile | Typical value |
|---|---|---|---|
| Normal | 0.0006 to 0.0014 | 0.0005 to 0.003 | 0.6 |
| Metal + rough | 0.0006 to 0.0016 | 0.0005 to 0.0015 | 0.25 |
| Motion | 0.000001 to 0.00007 | 0.00003 to 0.00024 | 0.015 to 0.11 |

- **Colour is not level in this test:** three.js is 1.2x to 1.6x brighter (median, per pixel), with or without the extra targets. That matches the "Not ported" item above (street bounce light, daylit rooms, lobbies added to the three.js shader after the port). Port those before any picture comparison in the game.
- Not run in the game yet. Still open for the game's frame: environment reflections, Radiance, the fog on `scene.fog`, cascaded shadows (opt-in in Apex), local lights.

## Fourth shader pass, and the first run inside Apex (2026-12-23)

- **Ported** the building shader's later edits (opaque v10, glass v14): light thrown back by the street (`streetBounce`), rooms lit by day, brighter ground-floor rooms and street reflections. `Scene.sunTint` carries the sun's colour without its strength. Not ported: the lobby boxes (`street_lobby`), which need the box's own coordinates, and they are not tower parts.
- **Lab, 190 towers, three views, linear colour before tone mapping:** per-pixel brightness ratio three.js / Plajah has median 1.000 (5th to 95th percentile 0.98 to 1.006); mean difference 0.0004 to 0.0009 where a typical value is 0.04 to 0.09.
- **In the game:** `region.html?pjworld=1` hands the Grand Circuit's front-row towers (wave 1) to the renderer instead of making three meshes; `?pjworld=all` adds the outer skyline. Off by default. `games/apex/src/pjWorldArch.ts` holds the material mapping for the lab and the game; `ironportTowerRuntime.ts` has the `takeWave` hook; `regionViewer.pjWorld()` reports sizes and draws.
- **Result (headless, high tier, one run each):** it draws, sorts correctly against three's objects, takes shadows, and raises no GPU errors. Draws per frame 1,869 to 1,729 at the city block spot and 1,108 to 1,013 on the circuit. CPU time did not move outside run-to-run noise: these towers were already merged into few draws.
- **Picture:** walls drawn by the renderer are visibly darker than three.js's in the game (`D:/plajah-tmp/perf/pj/compare-circuit-66-three-vs-plajah.jpg`). The lab has one sun and one sky light; the game also lights buildings from `scene.environment` and its baked street lighting, which the renderer does not have. That is the next gap. Textures are 1024 px here against 2048 in the game.

## Sky light, and what the rest of the city needs (2026-12-23, later)

- **Environment light is in.** The renderer samples three's prefiltered environment map (`scene.environment`, the packed CubeUV layout) with three's own split of reflection, multi-scatter and diffuse. `threeHost.ts` passes the map and `scene.environmentIntensity`. Lab with an environment (`worldLab.mjs layers:190:env`): mean colours within 2%, per-pixel ratio median 0.997 to 1.001. In the game the tower walls now match three.js (right-hand wall 53/48/45 against 53/47/44 at the circuit spot).
- **The cost of each further group is its shader.** PJWorld vertices carry position and normal only, and every Apex material family is bespoke TSL: city walls (`createApexFacadeTslMaterial`, about 260 lines with relief, SH bounce light and per-building variation), city glass (about 170), roads, terrain, foliage, barriers, car paint. Each must be rewritten in WGSL and matched in the lab; city walls and glass also need UVs, vertex colour and the packed height in the vertex format. Days per family.
- **Draw count is not the whole bottleneck.** Tried inside three.js the same day, measured by switching on and off in one running game (`games/apex/tools/perf/pagesAB.mjs`): city buildings sharing draws (640 render objects in view down to 170) saved no time; street scenery sharing draws (270 to 650 fewer objects) saved 24% in one session and 9% in the next, inside the noise. Both are opt-in (`?citypages=1`, `?paged=1`; `playkit/render/chunkPages.ts`, `pagedGroup.ts`). Before porting more shaders, find where the 75 to 130 ms per frame goes by pass (shadow, main, post) rather than by object.

## The city's buildings, streamed (2026-12-24)

Apex's merged city (the largest group of draws: about 490 view draws and 93 shadow draws at a city block) can now be drawn by the Plajah renderer:
`?pjcity=1`, off by default. Nothing else changes; three.js still draws streets, cars, trees, terrain and the landmark buildings.

What was added to `playkit/world/pjworld/`:

- **PJWorld v2.** A vertex is 32 bytes and carries uv, one spare number (the city's height above its base) and a colour. A part can carry its own
  farthest draw distance. Two new surface classes, `facade` and `cityGlass`, are a WGSL port of Apex's city wall and city glass shaders
  (world-tiled photo, drawn walls, relief, weathering, grime, wet, painted windows, night street light, headlights, street bounce, fog).
  Not ported: the landmark sheets (0.3% of vertices; three keeps them), local radiance probes, and the fine roughness noise.
- **Arenas and pages.** `renderer.addPage(world)` and `removePage(page)` add and remove geometry while the game runs. Geometry lives in arenas of fixed
  size (3M vertices, 4M triangles, 48k clusters, one surface class each, every buffer under WebGPU's default 128 MB binding limit); `ranges.ts` hands out
  and takes back runs inside them. A new arena is made when one is full. Cost per view is per arena, not per page.
- **Named pictures.** `setPicture(kind, name, picture)` puts a picture in a texture array that doubles when full. It takes block-compressed levels as
  they are (BC7 from the game's KTX2 files), an image, or a texture three already has on the card.
- **Distance limits** from the player's eye for the main view and for shadows (`host.range`), as the city had in three.
- **Build workers** (`buildPool.ts`, `buildWorker.ts`): clustering runs off the game thread, arrays handed over without a copy. Any game can use them.

Apex side: `games/apex/src/pjCity.ts` maps the city's materials and pictures; `CityCellBatches.sink` (cityBatch.ts) offers each merged piece to it
and makes no three mesh for a piece it takes. `?pjcity=both` keeps both and `window.pjCityShow(on)` picks one, for measuring. `?pjworkers=0` clusters
on the game thread. `window.pjCity.stats` reports what is held.

**Cascaded sun shadows.** On the high tier the sun's shadow is two cascades (`playkit/render/csmShadows.ts`). The renderer read only the sun's own
map, which is not drawn in that mode, so Plajah-drawn surfaces received no fine shadows. `threeHost.ts` now passes both cascade maps and the shader
blends them as the game does (first two cascades only).

Results, RTX 4070 laptop, headless Chrome, high tier, 2026-12-24. The timings are from one running game that switched the city between the two
renderers in alternating blocks (`toggleAB.mjs` with `pjcity=both`); that mode holds the city twice, so only the difference means anything.

| Spot | Draws per frame | Render time on the game thread, three | Plajah | Frame time, three | Plajah |
| --- | --- | --- | --- | --- | --- |
| City block (hero-block) | 1,768 to 1,242 | 83.4 ms | 61.8 ms (26% less) | 99.8 ms | 76.2 ms |
| Circuit (circuit-66) | 977 with Plajah (three not counted) | 62.9 ms | 55.8 ms (11% less) | 77.5 ms | 67.4 ms |

- Taken: about 5,600 pieces at the first spot, 9.7M triangles in 82k clusters, in 8 arenas (0.92 GB of geometry on the card, 0.37 GB of pictures:
  81 of them, none refused). 15 to 23 pieces stayed with three (landmark sheets).
- Clustering: 28 s of work for the first spot, all of it in the workers (0 ms on the game thread, longest single piece 213 ms, none lost).
  Before the workers it was 19 s on the game thread with pieces of up to 190 ms each.
- Pictures against three.js at the city block (separate runs, same spot): walls, roofs and shadowed ground within 1 level in 255 on average
  (brick 101.8/87.4/79.6 against 101.6/87.3/79.5; an awning with a pole's shadow on it 108.6 against 108.9, 116.1 before the cascades).
- Checks: `pjworld.test.ts` (8), `cityNearOnly.test.ts` (5, two of them new for the sink), the tower lab (`worldLab.mjs shots:190`: GPU and CPU
  culling agree, no shader errors).

Not done: no on/off timing was repeated after the cascade change (it adds one shadow lookup per pixel on the card, nothing on the game thread);
nothing was measured on a real screen or on integrated graphics; arenas are never given back once made; pieces are still merged on the game
thread before they are handed over; the merged city's three shaders are still built at start-up although nothing draws them.

## Curbs and sidewalks, and three loose ends (2026-12-24, later)

- **Curbs, sidewalks, tactile panels and grass strips** (`cityCurbs.ts`, 110 of the 112 street draws at a city block) go through the same switch.
  New surface class `ground`: a port of `lineMaterial('city')` in `games/apex/src/tsl/groundSurf.ts`, drawn two-sided, with four picture arrays of
  its own (two sizes, colour and normal). They have a renderer and host of their own inside the `streets` group, so they show and hide with it, and
  no distance limit (a part's `maxDist` under 0), as in three. The carriageway itself is painted by the terrain shader and is not part of this;
  the two draws of road markings stay in three.
- **Merging is off the game thread.** `CityCellBatches.sinkRaw` offers a square before it is merged, as lists of placed models; `buildPool.buildMerged`
  has a worker transform, merge and cluster them (`merge.ts`, checked against three's own merge: positions and heights equal, normals within 2e-6).
  Each worker is sent a model once. Not used in the measuring mode (`pjcity=both`), which still merges on the game thread for three's copy.
- **Memory is given back.** `renderer.compact()` moves the pages of a class's emptiest arena into the room left in the others (GPU to GPU) and frees
  it; `pjCity` calls it every two seconds when no build is pending. In the test drive it moved 264 pages and freed 2 arenas.
- **three's shaders for taken pieces were never being built**: three builds a pipeline per drawn object, and a taken piece has none. Shader builds
  started in a run: 496 with three drawing the city, 466 with Plajah. The earlier note that they were still built was wrong.
- **Fault fixed in `threeHost.ts`**: three remembers the last pipeline per pass; with two hosts in one pass the second stand-in was drawn with our
  pipeline still set (a WebGPU validation error). The host now clears that memory after drawing.

Results, same machine and method (one running game, `pjcity=both`, alternating blocks), buildings and curbs together:

| Spot | Draws per frame | Render time on the game thread, three | Plajah | Frame time, three | Plajah |
| --- | --- | --- | --- | --- | --- |
| City block (hero-block) | 1,768 to 1,046 | 77.0 ms | 48.9 ms (36% less) | 87.6 ms | 58.1 ms |
| Circuit (circuit-66) | 835 with Plajah | 51.5 ms | 47.0 ms (9% less) | 61.2 ms | 57.6 ms |

Pictures against three.js at the city block (separate runs): sidewalk 62.2/71.5/88.5 against 62.3/71.5/88.5, curb 133.0/128.6/108.7 against
133.3/128.7/109.3, grass strip and shadowed walk within 0.5. Checks: 63 unit tests, the tower lab, Apex bundles. Held at the city block: 1.04 GB of
building geometry in 9 arenas, 0.12 GB of curbs in one. Still headless only; night and rain were not compared for the ground surface.

## Street furniture, first group: the utility pieces (2026-12-24, later still)

- **Three surface classes without pictures**: `plain` (one colour, roughness and metalness: three's MeshStandardMaterial with no maps), `paint` (the same
  laid flush on the ground: depth bias -4/-4, no depth written) and `line` (unlit line segments: a part's indices are pairs, packed two to a word,
  drawn as a line list; clusters are runs of up to 124 segments and are never culled by facing).
- **`pjCity.takeProps(root)`** takes every object under a group that fits one of the three: meshes, instanced meshes (their placements are merged in a
  worker) and LineSegments. Anything else stays with three. Each piece is built when the player comes within its view distance plus 150 m and
  given back 400 m beyond it, so nothing is held for the whole map. Wires have no limit, as in three (the game's culler never indexed lines).
- Two more small renderers: `props` (600k-vertex arenas) and `paint` (60k). The paint host draws after the streets host, because the curbs it lies on
  are now drawn there.
- Taken so far: `utilityGridMeshes.ts`'s street group: manhole lids and rims, valve boxes, vaults, kerb inlets, hydrants, poles, insulators,
  transformers and wires. 2,348 objects map-wide, about 390 held near the player in 4 arenas (about 30 MB). About 100 draws a frame at the city block
  (67 of them wires), 23 at the circuit.
- **Not taken**: parked cars (46 draws, car paint with a colour per instance), signs, yards, fences, the trench and tunnel pieces: they have pictures
  or node materials, so they need a material with maps.

Same-session on/off with buildings, curbs and these pieces: city block 77.2 to 50.6 ms on the game thread (frame 90.4 to 63.2), circuit 59.6 to
48.7 ms (frame 71.5 to 62.3). The city block is unchanged from the run before within noise; the gain there is the draw count. Totals between
separate runs are not comparable: tree draws alone moved by 50 between two runs. Pictures: hydrant, poles, wires, manholes and inlet grates match
three in a same-session pair (daylight only). Checks: 64 unit tests, the tower lab, Apex bundles, no new GPU errors.

## Freezes while driving (2026-12-24, night)

Playtest on the 4070: better frame rate, some stutter. `tools/perf/driveShots.mjs <tag> <query> --profile` profiles from the splash lifting until the build queue is empty;
`tools/perf/freezeTop.mjs <file.cpuprofile>` lists the longest single blocks, cut at frame boundaries (without that cut, slow frames back to back read as one freeze).

- Rival cars were built with no frame between stages (0.6-0.9 s each). `carLoadFast.ts`: `ownFrame()` between stages, `firstHitZ` instead of Raycaster for the lamps,
  a byte histogram instead of a sort for the paint colours. Both give the same results (`tests/carLoadFast.test.ts`).
- The hair texture (`warmAaaHairAtlas`), the utility plan (`planUtilityGridInSteps`), the civic riverfront and the curbs now pause. The hair pixels and the curb buffers are unchanged.
- Plajah's own: `pjCity` sent every new picture in one frame (0.7 s). It now stops after 3 ms and carries on next frame.
- Tried and put back: pausing the verge planner mid-road. It was no freeze, and the verges took over twice as long.
- Left, longest first: the avatar's figure and clothes (about 1 s) and the upload in the frame after it (0.6-0.8 s), town sidewalks and dressing (0.7-0.8 s each),
  the shore search in the utility plan (0.5 s), the music venues and the curve signs (0.5 s each).

## Graphics memory and the unfinished city (2026-12-24, day)

Playtest: choppy, loads incomplete. Edge's graphics process held 9.0 GB on the 8 GB card. `tools/perf/vramTally.mjs` lists every live texture and buffer.

- **Pictures packed on the card**: `playkit/render/gpuTexCompress.ts` turns each picture into BC7 as it uploads (compute shader, mips included, checked against the original,
  kept plain under 34 dB). 196-199 pictures, 1.7 GB less; live total at 1080p 5.26 GB -> about 3.4 GB. Works for any three r184 WebGPU game: `installTextureCompression(renderer)`.
  Plajah's picture arrays use the same packer. `?texbc=0` turns it off for three's pictures. Bench: `tools/perf/texPack.mjs`.
- What Windows reports for the process fell far less (5.1 -> 5.0 GB). Not explained: about 0.5 GB is 2D canvases the page keeps, the rest is unaccounted for.
- **Trees, street lights, rooftops, zones** were not built while the player was driving, so an early start meant a session without them. They now build in slices during the drive.
- Background builders get a quarter of a frame during a drive (was a tenth, at most 10 ms). `tools/perf/loadWatch.mjs` shows the load as a timeline with pictures.
- `?paged=1` costs about 350 MB for little speed: leave it off.

## Next

1. Playtest `?pjcity=1` on a real screen, day and night, then decide on making it the default.
1. The rest of the street furniture and the simulation layer's scenery (parked cars, signs, fences, merged scenery): they need a `plain` class with pictures (base, normal, roughness maps) and a colour per placement.
2. Move the rest of one Ironport block (street furniture, streets) into PJWorld with a general material: that is where the draws are.
2. Add environment light, Radiance and fog, or stage 2 cannot match the game.
3. Sort clusters front to back.

## Outside options reviewed the same day

- **ThreeRT** (Meshy, MIT): its ray tracing needs a native app and a ray-tracing GPU, and it does not cover arbitrary indirect draws. Look again at stage 5.
- **three.js r188**: useful for the three.js side, with lighting changes. Needs its own trial.

## Memory comes before the thread (2026-12-23, night)

A fully loaded Apex session on the laptop used nearly all of its memory (0.3 GB free at worst) while only half the processor threads were busy.
The page process alone held 8.8 GB. Two fixes are in, both on by default, pictures unchanged:

- The merged city is built only within reach of the camera (view distance plus 900 m) and released beyond it. City geometry in memory: 1.7 GB to about 0.9 GB.
- Decoded pictures are closed once the graphics card has them (`playkit/render/freeUploaded.ts`): 252 pictures, 1.29 GB.

Still open: about 150 world textures have no compressed twin (about 2.4 GB on the card); a copied texture gets its own copy on the card in three's
WebGPU path; about 3 GB of page memory is not yet explained. On the game thread, drawing is 58% and game logic about 3%, so workers for
simulation gain little; the per-object settings update inside three's draw path (15%) is the largest single item.

## Steady shadows, solid edges and smooth replays (12-24)

Shared by every Playkit game (`playkit/render/`):

- **Shadow boxes keep their size** (`steadyExtent`, csmShadows.ts). The box used to follow every small lens change, so the shadow grid changed size each
  frame and edges crawled. It now moves in 12% steps with a margin.
- **The shadow grid is measured from near the view**, not from the world's origin, where a tiny turn of the sun slid it by centimetres.
- **`updateTight({ subject })`**: metres from the camera to what the shot is about. The sharp cascade stretches to it, for long trackside lenses.
- **`cut()`** on the post pipeline: call it when the camera cuts. The temporal upscaler starts a new history instead of blending the last shot in.
- **`temporalUpscale: true`** resolves edges at the screen's size even when the governor lowers the drawing size.

In Apex: `replayPacer.ts` shows a replay at the fastest rate the machine holds evenly (`?replaypace=0` turns it off), and the governor never lowers the
quality tier in a replay. Damage goes onto whichever shell the replay draws. Test: `games/apex/tools/perf/replayLab.mjs`.
