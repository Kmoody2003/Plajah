# Playkit World Compiler: plan (Claude, December 21)

Picks up ChatGPT's plan (World Compiler, Strata visibility, shader scheduling, threading, cross-tier benchmarks) and folds in work already done: Strata worker decode, predictive prefetch, the PJS2 wire pack with Cache Storage, Radiance on a worker and the lean ez-tree bundle (commit 0a32f79ff).

## Step 1 result: what the 0.40 fps actually is

Production build, `pjpkRace.mjs`, tier low, Ironport Grand Circuit, a 20 s sample after GO, same machine, 2×2 matrix. The harness can now pick the GPU with `BROWSER=chrome`, prints the WebGPU adapter it got, and counts main-thread long tasks during the sample.

| Run | Adapter | GO | fps | long tasks in sample | longest |
|---|---|---|---|---|---|
| Arc, stream on | intel xe-lpg (hardware) | 125 s | 4.6 | 11.3 s | 0.65 s |
| Arc, stream off | intel xe-lpg | 100 s | 5.2 | 14.6 s | 2.9 s |
| NVIDIA 4070, stream on | nvidia lovelace | 111 s | 1.5 | 17.8 s | 5.1 s |
| NVIDIA 4070, stream off | nvidia lovelace | 118 s | 0.25 | 17.1 s | 5.9 s |

Rerun at 14:21 on the same build with DaVinci Resolve closed and the NVIDIA GPU idle at the start (0 %, 130 MiB), because Resolve holds NVIDIA memory and CPU and may have been open for the first round:

| Run | GO | fps | long tasks in sample | longest |
|---|---|---|---|---|
| Arc, stream on | 109 s | 3.2 | 12.5 s | 3.4 s |
| Arc, stream off | 90 s | 0.7 | 19.7 s | 8.1 s |
| NVIDIA 4070, stream on | 118 s | 4.4 | 13.8 s | 0.7 s |
| NVIDIA 4070, stream off | 141 s | 1.8 | 17.4 s | 8.3 s |

With nothing else on the GPU, NVIDIA and Arc land in the same range. The first round's "NVIDIA worse" was noise or background load, not the card. The conclusion stands: the main thread is blocked for 12–20 s of every 20 s sample on either GPU. Single multi-second tasks (up to 8 s) decide each run's fps.

- The discrete GPU is not faster, and streaming on vs off changes little. The stall is **main-thread CPU**, not GPU load, the driver or delivery. The earlier 0.40 fps was a genuine hardware-WebGPU run, not a software fallback.
- Run-to-run variance is large (0.25–5 fps) because the result depends on which builder happens to be holding the thread during the 20 s window.
- Triangles at the low tier: 3.8–8.4 M. Biggest meshes: yards (362k + 177k + 137k), trackkit tyres (239k), parked cars (110–150k each), street canopies (141k).

A CPU profile of 15 s of racing (dev server, NVIDIA, ~6 fps) breaks down as follows.
- In the frame (7.3 s):
  - three render traversal and bindings, ~2 s;
  - TSL node builds for newly seen instanced meshes, ~1.5 s (163 builds in 15 s; three keys every InstancedMesh's shader on its uuid);
  - `copyExternalImageToTexture` image uploads on first draw, 0.9 s;
  - vegetation `genCell`, 0.4 s;
  - driving, AI and HUD, 0.45 s.
- Off the frame:
  - async node builds, 1.9 s;
  - a post-boot vegetation filter still running after GO (`filterSliced`/`vegOk`), 2 s;
  - native/(program), 3.9 s.
- Fixed: `industrialEarthwork` (0.8 s self, called for every vegetation candidate) now returns early outside the course's box. The result is unchanged. In a re-profile of the same 15 s, `vegOk` dropped from 1.76 s to 0.52 s inclusive and `industrialEarthwork` left the top list. Race fps barely moved (6.0 → 5.9), because the other costs above still dominate.

**Conclusion:** the game is still assembling its world during the race. No GPU-side change gets to 60 fps until world construction, shader builds and first-draw uploads are out of the frame. That is the World Compiler's job.

## One engine rule (Kenne, December 28)

Playkit and the Plajah renderer power every version: browser, desktop app, Android, iOS and XR/VR headsets, from the same code. World blocks and the level loader are built once for all of them. Only texture sharpness, view distance, shadows and resolution differ per device. The loader takes its limits (memory, work per frame, reach) from the device, headsets included.

## World Compiler

A build-time pass (`games/apex/tools/compileWorld.ts`, library in `playkit/world/compiler/`) runs the same builders Apex runs at boot, headless, and writes their output into PJPK cells. The runtime then loads ready geometry instead of generating it.

1. **Bake what is deterministic.**
   - Inputs: road grading, terrain (snapshot exists already), the vegetation scatter (`vegOk`/`grassOk` filters → instance transforms per cell), verges, yards, town extras, harbor, civic, street lights, rail.
   - Output per 256 m cell: instance lists `(prototype id, transform)` and merged static geometry per material in the PJS2 codec (delta + byte-plane + deflate-raw). The format and decoder already exist for Strata; it generalises to `playkit/world/compiler/cellCodec.ts`.
   - Collision and nav: the same cell holds `worldPhys` solids (cylinders, boxes) so physics registration is a bulk copy.
   - Racing lines, traffic lanes and Radiance probe grids go in as their own entries.
   - Each bake is keyed on a hash of its inputs (map JSON, generator version), so a stale cell falls back to the live builder. This is the same rule the terrain snapshot uses today.
2. **Load by cell, prioritised by the camera.**
   - `StreamPack.focus` and Strata's velocity prediction already give the order. Decode runs on the Strata decoder worker.
   - Main-thread work per cell is: create buffers, add to the scene, register physics. Each step is time-sliced through `FrameBudget.workMs`.
3. **Fewer, longer-lived shaders.**
   - With baked cells, each material gets one `InstancedMesh` per cell *type* that is re-used as cells stream: instance count and matrices change, the mesh object does not. Its shader is built once, so three's uuid-keyed rebuild stops.
   - All prototypes are compiled behind the menu (`compileAsync`) before START. Today they are first built mid-race.
4. **Uploads out of the frame.**
   - Images decode to `ImageBitmap` on a worker; KTX2 where available.
   - At most one large upload per frame, through ChatGPT's `FrameUploads`.
   - The race does not start until the course corridor's textures are resident.

Order of work:
1. the vegetation scatter (largest and simplest: transforms only);
2. verges, yards and town extras;
3. harbor and civic;
4. the shared-instanced-mesh runtime and the pre-race compile list;
5. per-tier benchmark (Arc integrated, NVIDIA discrete, Apple and ARM via Kenne's devices).

Each step lands with the 2×2 matrix above as its gate.

Meanwhile the "Fast browser game delivery" session is slicing the same post-boot builders into per-frame budgets. That is the immediate fix. Baked cells replace the sliced builders later without changing their output.

## Built: compiled levels and the level loader (December 28)

The first compiled layer is Apex's woods. The core is `playkit/world/compiler/` and knows nothing about Apex.

- **Compile:** `npm run compile:apex-world` opens the real game, lets the whole city stand, runs the game's own planting rules and writes the result per 1,800 m cell to `public/games/apex/world/` (237,375 trees, 132 cells, 3.7 MB).
- **Load:** `LevelLoader` brings in the nearest cells first and looks 2 s ahead. A worker decodes and works out the matrices; the game thread only adds finished cells, inside a time budget.
- **Key:** the pack carries a hash of the 56 map data files it was made from. If they no longer match, the game plants live as before. The key does not cover code: in development the game checks every tree once the city stands and warns when more than 40 no longer fit. Compile again after changing roads, buildings or planting rules in code, then rebuild Apex.
- **Off switch:** `?worldpack=0`.

Built game, high tier, menu left alone, one run each on the throttled laptop:

| | Live planting | Compiled |
|---|---|---|
| First woods after the splash | between 48 and 57 s | about 4 s |
| All the woods | by 57 s | about 24 s |

Game thread work for the forest (development build): 4.6 s live, about 0.85 s compiled. Tree lists: 241,859 live, 241,868 compiled, about 165 differ. The check found 0 of 237,375 trees standing where nothing may grow.

Not run yet: a phone or a headset, and the path for a device whose ground heights differ from the compiled ones. The frame rate just after the splash is still poor (longest frames 0.2 to 0.5 s) with or without the pack; the other builders cause it.

The woods grew to 289,754 trees on December 30: `roadsideTrees` in `region.ts` plants stands beside the country roads (`?worldpack=0&roadside=0` plants the map without them).

To add a layer: split its builder into "decide" and "place", return the decided rows as a table from the compile hook, and give the loader an `apply` that places one cell. Ground plants cost only 0.3 s and are not worth it.

Tools: `games/apex/tools/perf/woodsWhen.mjs` (trees per second after the splash), `woodsShots.mjs` (pictures and tree list), `builderCost.mjs`. Tests: `npm run test:playkit-world`.

### Kerbs and town extras (December 28, later)

Four more layers, the whole level now 7.4 MB:

- `kerbs` (9 cells): not finished geometry but the 116,151 measured places along the kerb lines. The level worker lays the gutter, kerb and walk with the same code the live game runs (`games/apex/src/curbStrips.ts`), including what the Plajah renderer takes.
- `districtKerbs` (one block): the same for the riverfront, port and Lumina. One block, because cars drive on them and the surface grid wants them all at once.
- `walks` (13 cells): the town's sidewalks and kerbs as finished meshes (`playkit/world/compiler/bakedMesh.ts`); normals and bounds are worked out in the worker with three's own sums.
- `town` (one block): 11,248 parked cars, the reference scenes' dressing and where the walks run.

A game's own makers live in its own worker file (`games/apex/src/apexLevelWorker.ts`, `provide(name, maker)`). `LevelLoader.add(layer)` brings a layer in when its materials exist; `lost` hands a cell that failed back to the game. Each layer carries heights of the ground at some of its places: on a device with other ground the layer is refused and built live. Coordinates are kept to the millimetre.

| | Live | Compiled |
|---|---|---|
| Game thread, city kerbs (development build) | 5.3 s | about 0.05 s |
| Game thread, town extras (development build) | 2.7 s | about 0.1 s |
| From the start of the kerbs to the town being done (built game, menu) | 43 s | 12 s |
| All kerbs standing | 32 s | 10.5 s |

The frame rate in the first half minute did not improve: the compiled game drew 217 frames in 30 s, the live one 283 (one run each), because the work after the kerbs now falls in that time too. What remains is shader building and the other steps.

Compile with `npm run compile:apex-world` (it adds `compile=1`, which keeps what the live builders decide). Compare with `games/apex/tools/perf/kerbShots.mjs`. Tests: `games/apex/tests/kerbPack.test.ts`.

## Built: shader list and publishing check (December 28)

**Shader list** (`playkit/render/shaderList.ts`). A test run writes down every pipeline the game asks the graphics card for; the next start hands the whole list to the driver while the game loads, and the game is given finished pipelines. It sits on the WebGPU device, so three.js and the Plajah renderer are both served. A pipeline is handed over only when text, layouts and settings are identical, so an old list cannot draw anything wrong; it is given up after 24 requests with fewer than 6 hits. three numbers its buffers across the whole program, so names are renumbered within each shader (`plainNames`), or any code change would spoil the list.

- Record from the **built** game: build, `npm run record:apex-shaders`, then `npm run check:game -- --game apex`. The file is `public/games/apex/world/shaders-high.bin` (382 pipelines, 686 KB).
- One list per starting quality (`high` only so far). Other qualities, phones and the WebGL headset path run as before.
- `?shaderlist=0` turns it off, `?warmground=0` turns off the ground's preparation.
- Not solved by the list: three still writes each shader's text on the game thread, about 5 s in the first 30 s of a drive.

**The white downtown ground.** The ground tile's shader waited in line on the game thread behind the towers, because the line runs largest first. The ground and road decks now go first (`isGround`), and their shaders for the drive are made from the menu (`warmGround`).

| Built game, one run each | Without | With |
|---|---|---|
| Ground drawn after arriving downtown | 11.4 s | 1.2 s |
| Longest freeze there | 3.95 s | 1.1 s |
| Pictures a second there, first 15 s | 2.0 | 4.3 |
| Pictures a second, race start | 9.1 | 8.5 |

**Publishing check** (`scripts/games/checkGame.ts`, rules in `gameCheck.ts`). Plays the built game's test run (`games/<game>/playkit.test-run.json`) and compares it with the limits in that file. It writes `games/<game>/playkit.check.json`, tied to the exact files; `buildGamePackage.ts` and `publishGamePackageToB2.ts` refuse a game whose receipt is missing, failed or older than the build (`--unchecked` builds a test package). A game without a test run is not covered yet. Not wired in: the website deploy and Game Studio's user-made games. Today's limits only stop things getting worse; the goals stand beside them.

## Targets (unchanged from ChatGPT's plan)

| Measure | Target | Now |
|---|---|---|
| Menu | under 2 s | ~35–50 s to viewer |
| Playable race | under 10 s | 100–125 s to GO |
| Repeat load | under 3 s | — |
| Arc, in race | 60 fps | 4.6–5.2 fps |
| Largest single upload | under 2 ms | 180–260 ms |

Headless runs check the harness only. Real fps comes from a headed run on each device.

## Step 1 detail: where the multi-second blocks are (December 21, current tree)

Dev server, installed Chrome, NVIDIA, tier low. Every main-thread long task from the menu to 30 s into the race was matched against a 1 ms CPU profile. Tool: scratchpad `longTasks.mjs`.

With the other session's builder slicing in the tree, the race itself is mostly clear: 0.6–1.8 s of long tasks in 30 s, longest 1.2 s. The blocks have moved into the **countdown** (startDrive → GO), 25–28 s of long tasks there:

| Cause | Countdown time | Where |
|---|---|---|
| First frames of the race view | 11–13 s in 2–3 tasks (up to 11.4 s) | inside `renderer.render` |
| ↳ shader node builds for non-instanced meshes (synchronous; deferredBuilds covers instanced only) | 4.1 s | three `getForRender` |
| ↳ bind groups and texture views | 2.1 s | `createBindGroup`/`createView`; varies 0.03–2 s between runs, GPU-process back-pressure |
| ↳ texture uploads | 2.1 s | `copyExternalImageToTexture` from `<img>` |
| ↳ bounding spheres computed on first cull | 1.8 s | `computeBoundingSphere` |
| Player avatar (driver) build | 5–6.5 s | `createPlayerAvatar`: garments `smoothFields` 1.5–2 s, `getAaaHairAtlas` 1.2 s, `refineHead` 0.9–1.1 s, skin pores |
| Town sidewalks, tree variants, city batch flushes | 0.4–1.1 s each | post-boot queue still running |

Trial fix landed behind a flag, **`?bitmaps=1`** (`games/apex/src/bitmapTextures.ts`): on WebGPU, TextureLoader fetches and decodes to an ImageBitmap off the main thread.
- Measured: an `<img>` upload costs ~14–16 ms per megapixel even when pre-decoded with `img.decode()`; an ImageBitmap costs ~1.8 ms.
- A/B, same build: uploads in countdown plus race went from 2.55 s to 0.84 s, and race-time uploads from 0.70 s to 0.01 s.
- 183 textures went through the new path, 0 fell back, and 43 duplicate URLs shared one decode.
- Race screenshots look right (orientation, colour). This was a spot check, not a pixel compare.
- Still on `<img>`: the sky and landclass maps, which load before the renderer exists or through other loaders.
- Keep the flag off until there is a headed look on Arc.

Next, by size:
1. Defer the countdown's synchronous shader builds for non-instanced meshes, and hold GO until pending builds reach 0, so the countdown absorbs them without freezing.
2. Prebuild the driver avatar while the menu is idle, or cache its hair atlas and garment fields.
3. Give merged geometry its bounding sphere where it is built (sliced), not on first cull.

## Countdown shader builds (December 21, later)

**Drive-time deferral** (`deferredBuilds.deferMesh` plus a GO hold in region.ts):
- While driving, ordinary world meshes also build their shaders off the frame. The player's car and anything outside the world scene are never deferred.
- The countdown waits up to 10 s for pending builds before GO.
- A/B on the same tree: countdown long tasks went from 20.4 s to 15.9 s, and render-frame time inside them from ~8.5 s to ~3.9 s.
- **Black cars, fixed; now on by default (`?syncdrive=1` turns it off).**
  - Cause: build starts were capped at 3 per frame. The countdown's frames were ~1 s apart with 300–1,200 first-time shaders waiting, so most meshes sat out: AI car bodies, the grandstand, fences, start lights.
  - Fix: what a frame can't start is queued with the renderer view pinned at its draw. A MessageChannel pump starts the queue between frames in slices (12 ms in the countdown, 4 ms racing), and GO holds while builds are pending or queued (cap 10 s).
  - Result: 300–500 builds finish before GO (was ~120). Render-checked on high&pace=1, high and low plus WebGL2: everything drawn and coloured.
  - A/B on a loaded machine: countdown long tasks 54.9 → 43.9 s, race 10.7 → 9.5 s.

**ImageBitmap textures are now on by default** (`?bitmaps=0` turns them off). Render-checked on tier high&pace=1, high and low (WebGPU) plus WebGL2, which doesn't install it: correct orientation and colour, 0 fallbacks.

## Bounding spheres in the countdown (December 21)

Of the ~1.8 s spent computing bounding spheres in the countdown, 1.43 s was the seated driver avatar.
- three's renderer depth-sorts by `geometry.boundingSphere` and computes it on first draw, walking every morph target. The body alone took 1.2 s.
- `seat()` in `avatar/playerAvatar.ts` now gives morphing driver geometry a fixed person-sized sphere and turns off culling. The driver is always in view in the player's car.
- Countdown bounds time went from 1.86 s to 0.69 s. The rest is ordinary geometry at 10–30 ms each, plus cityBatch's already-sliced flushes.

## Re-baseline (December 21, evening)

Build: HEAD ebceba49f plus the GPU-class fix, production build, Resolve closed, no other session running. 20 s race sample after GO, `tests/pjpkRace.mjs`.

| Run | Time to GO | Long tasks in 20 s | Longest task | Headless fps* |
|---|---|---|---|---|
| Arc, stream off | 125.6 s | 8.0 s | 0.75 s | 1.1 |
| Arc, stream on | 122.8 s | 14.9 s | 1.59 s | 2.3 |
| NVIDIA, stream off | 123.0 s | 15.4 s | 1.64 s | 2.7 |
| NVIDIA, stream on | 133.4 s | 8.0 s | 1.66 s | 0.2 |

\* Headless frame pacing only proves the harness ran; it is not a real fps figure.

- The earlier round blocked 12.5–19.7 s in every run, so the long tasks are lower. The spread between runs (8–15 s) is now larger than the difference between GPUs or between stream on and off.
- The race is still CPU-bound right after GO. The whole frame function is most of the time, up to 5.7 s in a single frame.
- Uploads are no longer the stall: the peak is 277 ms, with previews swapped in later.

## Race frame 25 s after GO (December 21)

Measured on NVIDIA with `?previews=0`, development build, with a 10 s CPU profile (`raceLoop.mjs` in the scratchpad). The median frame is about 150 ms, and the renderer's own work (traversal, bindings, draw encoding) is only about 20 ms of it. The rest is the world still being built while the car moves:

| Work per 10 s | Before | After |
|---|---|---|
| City cells (`cityBatch` append and flush) | 2.42 s | 1.23 s |
| Shader node builds (`buildAsync`) | 1.7–2.3 s | same |
| Verges (`buildVerges` → `groundH` / `surfaceTop`) | 0.75–1.5 s | the other session's surfGrid work |
| Grass and vegetation cells (`genCell`, `grassOk`) | 0.7–0.85 s | World Compiler bake |
| Shadow pass | 0.7 s | — |

- **City cells.** The bounds of each city cell now come from the vertex pass that already writes `cityHeight`. Each part also drops its copied bounds before `applyMatrix4`, which otherwise recomputed them for every part. `computeBoundingSphere` went from 1.04 s to nothing.
- **Shader builds.** These are about 60 builds per 10 s. three r184 puts `object.uuid` in the cache key of every instanced or morphing mesh (`RenderObject.getDynamicCacheKey`), because the built node graph holds that object's own instance buffer. So every new InstancedMesh builds its own shader. The biggest sources are parked cars (9 objects, 4 materials), track tyres (9 objects, 3 materials), forest (7 objects) and the shadow pass of merged meshes. Fix: fewer, larger InstancedMeshes per material, or prebuild them before GO.

## Race started straight from the menu (December 21)

`startDrive('ironworks_industrial_circuit')` as soon as the menu appears, development build, low tier: 42–50 s from START to GO, 25–30 s of it in long tasks, and single frames of 5–9 s (`startProfile.mjs` in the scratchpad).

| Start to GO | Before | After |
|---|---|---|
| Texture uploads over 3 ms | 4.6 s | 1.4 s |
| Driver body morph texture | 4096×8×212 float, 111 MB, 1.2 s | 4096×8×37, 19 MB, 0.65 s |
| Race-suit morph texture | 4096×2×175 float, 23 MB, 0.27 s | gone (no face shapes) |
| Synchronous shader builds (player car, cockpit, driver) | 2.1 s | 1.9 s (unchanged by design) |

- **Driver morphs.** three keeps every morph target of a mesh in one float texture, uploads it with the first frame and walks it in the vertex shader every frame. The seated driver's body sliders and sculpt (`body_*`, `sculpt_*`) never change in a race. `bakeStaticMorphs()` in `avatar/playerAvatar.ts` folds their weights into the driver's own position and normal arrays and keeps only the face shapes FaceDriver animates. The template geometry is still shared and untouched. `?fullmorphs=1` turns it off. The countdown close-up of the driver's face is identical with and without the bake.
- **Compressed texture.** One run showed a 1024² BPTC texture taking 2.2 s to upload. It did not recur.
- **Still open:** the remaining 1.9 s of synchronous shader builds is the player's car and driver, which never defer. A 24-megapixel `<img>` texture outside TextureLoader takes 0.3 s.
- **Destroyed-buffer warning.** The "[Buffer] used in submit while destroyed" warning seen in the other session's runs did not show in 3 runs here.
