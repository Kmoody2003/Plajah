# Apex north star: the FH6 "Racers Paradise" reveal trailer

On 2026-12-11 Kenne asked that the Forza Horizon 6 *Racers Paradise* reveal trailer (https://youtu.be/1pM1-WsXtVs) be Apex's visual north star and standard. It is a **quality bar only**: we never copy its cars, places, branding or UI. It sits on top of the existing standards:
- the 17 reference scenes (`reference-scenes.md`, `src/referenceScenes.ts`)
- art-fidelity scoring to ≥95%
- no pop-in

Everything here is judged on the **RTX 4070 laptop GPU at `?tier=high`** (WebGPU), never in the Intel Arc browser pane.

## 1. Reference frames

There are 23 frames at 1080p, each named by its trailer time. They live in `docs/apex-elohim/north-star-ref/`, which is untracked (listed in `.git/info/exclude`). The frame index is `north-star-ref/index.md`.

How they were captured:
- Muted: headless Chromium with `--mute-audio`, the player seeked, then the `<video>` drawn to a canvas.
- The video file was never downloaded.
- The app's browser pane blocks a YouTube page from reaching a local port, so its frames could not be saved from there.

To recapture them on another machine: `scripts/apex-northstar-frames.mjs`.

| Category | Reference frames |
|---|---|
| lighting / shadows / GI | t33.5 golden dirt road · t27.5 garage shade · t44.0 dusk car park |
| sky / atmosphere | t39.5 cumulus over a car at speed · t30.5 coastal aerial · t26.0 haze over forest · t00.5 night |
| car paint + reflections | t36.5 sunset close-up · t15.5 iridescent wrap · t05.0 night wet-look · t51.5 |
| car model detail + LOD | t38.0 · t48.5 · t06.5 |
| tyres + suspension | t08.0 wheel and arch · t38.0 wheel blur |
| vegetation | t15.5 forest road · t24.5 jungle cliff · t14.0 / t26.0 far canopy |
| terrain / roads / shoulders | t17.0 · t14.0 · t33.5 dirt |
| water | t24.5 river and bridge · t30.5 sea · t32.0 splash |
| post (TAA, motion blur, DOF, bloom, grade) | t41.0 chase · t12.5 zoom blur · t42.5 sun flare · t53.0 |

## 2. Scorecard

### How a category is scored

Each category is matched to Apex shots taken from the same kind of camera, at a matching time of day. Three numbers go in:

- **Tone (0-100).** `scripts/apex-tone.mjs` measures both frames the same way on a 960×540 copy: mean, median, p5 and p95 luma, contrast (luma std), mean saturation, warmth (R−B) and dark clip. The score is 100 minus weighted distances: a 0.10 miss costs about 15 points in mean luma, 20 in contrast, 10 in saturation and 10 in warmth. This is the tone check from `reference-scenes.md`, now a script.
- **Detail (0-100).** Three ratios against the reference: Sobel gradient (structure), edge share, and fine energy (|luma − 3×3 blur|). Each ratio scores by how close it is to 1, in either direction:
  - Below 1 is missing detail.
  - Above 1 is aliasing, grain and shimmer, which the trailer's TAA and motion blur resolve away. Apex often reads 1.5-3× here, and that is noise, not richness.
- **Eye (0-100).** Five checks per category against the paired frame: pass 1, partial 0.5, fail 0. They catch what statistics can't, such as a reflection that shows the wrong world.

**Category score = 0.25 × tone + 0.15 × detail + 0.60 × eye.** The eye checks carry the most weight, because two frames can share statistics and still look nothing alike.

The shots come from `scripts/apex-northstar.mjs`: headless, muted, RTX 4070 via `--force_high_performance_gpu`, WebGPU, `?tier=high`, 1920×1080. Scenery uses the reference-scene camera spots (`window.refScenes`). Car shots use the player's car in free roam, with the camera in the car's own frame.

### Today's Apex (2026-12-12, master acfd90ca + this branch's tooling, RTX 4070, `?tier=high`)

| # | Category | Apex shot ↔ reference | Tone | Detail | Eye | **Score** |
|---|---|---|---|---|---|---|
| 1 | Lighting / shadows / GI | light-barn ↔ t33.5 | 72 | 88 | 40 | **55** |
| 2 | Sky / atmosphere | sky-farm ↔ t39.5, aerial-cliff ↔ t30.5 | 34 | 63 | 30 | **36** |
| 3 | Car paint + reflections | car-front34 ↔ t36.5, car-side-day ↔ t15.5 | 43 | 86 | 30 | **42** |
| 4 | Car model detail + LOD | car-rear34 ↔ t38.0 | 9 | 42 | 50 | **39** |
| 5 | Tyres + suspension motion | car-wheel ↔ t08.0 | 10 | 89 | 50 | **46** |
| 6 | Vegetation | veg-bridge ↔ t15.5, veg-dune-circuit ↔ t44.0 | 49 | 71 | 40 | **47** |
| 7 | Terrain / roads / shoulders | road-dune ↔ t17.0 | 24 | 86 | 50 | **49** |
| 8 | Water | water-bridge ↔ t24.5 | 26 | 89 | 30 | **38** |
| 9 | Post (TAA, blur, DOF, bloom, grade) | chase-speed ↔ t41.0 | 16 | 51 | 30 | **30** |
| 10 | Performance | 16.7 ms budget at 1080p | | | | **33** |
| | **Overall (mean)** | | | | | **41.5** |

This is the "before" table: headless Chromium on the RTX 4070 (WebGPU adapter "nvidia lovelace", WebGL "GeForce RTX 4070 Laptop GPU"), 1080p.
After pillar 1 (section 5), category 3 is **54** and the overall mean is **42.7**.

### Eye checks and measured gaps, per category

1. **Lighting.**
   - Sun-cast shadows readable on the ground ✗: at golden hour the barn throws almost nothing.
   - Warm bounce matches the sun ½.
   - Contact AO grounds objects ½: GTAO is on.
   - Surfaces respond to light ✗: the barn is a flat, untextured red box.
   - No crushed or blown range ✓.
   - The image is lit mostly by Playkit GI, which is shared with other games, so sun/hemi multipliers barely change it (see `apex_cine_haze` notes).
2. **Sky.**
   - Lit volumetric cumulus ✗: the panoramas are flat.
   - Aerial perspective in layers ½.
   - Sky colour true to time of day ✗: `clear` reads pink and overcast in 3 of 5 noon shots, and blue in the other 2.
   - Sun glow ½.
   - Clean horizon ½.
   - Aerial-cliff misses the reference mean luma by 0.20: Apex is dark and brown where the trailer is bright, with sea glare.
3. **Car paint.**
   - Reflections show the real surroundings ✗: sky PMREM only while driving.
   - Crisp clearcoat highlight ½: the textured hero shell has clearcoat 0.3.
   - Fresnel / horizon line on the flanks ½.
   - Flake ½.
   - Paint free of artefacts ✗: yellow-green baked splotches on the hood and front fender (the generated shell's paint map).
4. **Car model.**
   - Proportion and silhouette ✓.
   - Lamp depth ½.
   - Diffuser and underbody ½.
   - Shell texture clean ✗.
   - The 12-10 "dark low-LOD car in replay" was fixed in replay round 2 (forced hero LOD, b5af8b16 in master) but not re-shot here ½.
5. **Tyres.**
   - Sidewall detail and lettering ✗.
   - Rim, disc and caliper ✓.
   - Clean arch cutout ✗: a dark smear around the front arch at close range.
   - Spin blur ✓ (`wheelBlur.ts`).
   - Visible suspension travel ½.
6. **Vegetation.**
   - Dense near canopy ✗: single trees with sky between them.
   - Leaves lit, no black cards ✓: the 12-10 black-slab foliage was fixed in replay round 2 (leaf normal space) and no slabs show in these shots.
   - Species and understory ½.
   - Distant forest reads as one canopy ✗: thin dotted lines of trees.
   - Grass ½: sparse, the blades too neon.
   - Saturation runs +0.10 to +0.20 over the reference.
7. **Roads.**
   - Asphalt wear and skid marks ½.
   - Shoulder transition ½: `shoulderMaterial.ts` covers scenic roads only; the dune road shoulder is a flat strip, the 12-10 "flat brown shoulders".
   - Roadside props ½.
   - Drift / sand decals ✗: the dune drifts are flat beige discs on the asphalt.
   - Markings ✓.
8. **Water.**
   - Sun glint ✗.
   - Depth colour / transparency ✗.
   - Bank reflections ✓.
   - Flow and ripples ½.
   - Shore foam / wet edge ✗.
   - Contrast is 0.16 under the reference: the water is a flat mirror.
9. **Post.**
   - Temporal stability ✗: FXAA only, no TRAA, and fine energy runs 2.5-3× the trailer at speed.
   - Per-object motion blur ½: radial speed blur only.
   - DOF ½.
   - Bloom / flare ½.
   - Grade ✗: Apex is more saturated than the trailer in 9 of 12 shots (+0.08 to +0.33). The `era-clash-cinema` LUT and the clarity/vibrance stage push it.
10. **Performance** (budget: 16.7 ms median at 1080p on the 4070 high tier).
    - Measured medians: 33 ms (open scenery) to 50-67 ms (car shots), up to 117 ms; p95 50-133 ms. Score = 100 × 16.7 / 50.
    - The region loop's own split (`window.__seg`): sim 2 ms, mid 5-9 ms, cull 1.5-2 ms, **render submit 49-97 ms**, with the GPU near idle.
    - **The high tier is CPU-bound on WebGPU command submission in three.js**, not GPU-bound.
    - Caveat: the machine sat at about 84% CPU from other sessions during these runs, so absolute numbers are pessimistic. Same-page A/B deltas are the reliable comparison.

The four known gaps from the 12-10 play clip:

| Gap | State now |
|---|---|
| Foliage cards render as black slabs | Fixed (replay round 2, in master); not seen in any shot |
| Flat brown shoulders | Still open off the scenic roads (pillar 6) |
| Dark low-LOD car in replay | Fixed by the forced hero LOD in round 2; not re-shot here |
| Weak car reflections | Pillar 1, built on this branch (below) |

## 3. Platform ceiling: what WebGPU in a browser can and can't reach

Apex runs on three.js r18x `WebGPURenderer` (Dawn on D3D12 on Windows). On the RTX 4070 laptop GPU, the high tier gets the Playkit post stack (`playkit/render/unifiedPost.ts`): GTAO, half-res SSR, bloom, FXAA, a LUT, and the Apex stylize stage (speed blur, DOF, lens rain, grain).

**Can't reach in the browser, at any tier:**
- **Hardware ray tracing.** WebGPU has no ray-query or acceleration-structure API: no RT reflections, RT shadows or RT GI. The trailer's car paint, wet-road and window reflections mostly look RT (off-screen objects reflected correctly, no screen-edge fade).
- **Mesh shaders, sampler feedback, DirectStorage, hardware VRS.** Nanite-style geometry density or streaming at the trailer's scale isn't available. Draw calls are about 0.1 ms CPU each in r184, so batching has to stand in.
- **DLSS / FSR 2-3 / XeSS upscalers and frame generation.** These are vendor SDKs that aren't exposed to the web. Temporal upscaling has to be our own TSL pass (three's TRAA is the base).
- **Big VRAM budgets.** A tab is killed well before the 4070's 8 GB is in use, and textures upload through JS. 4K texture sets on every surface are out; 2K hero plus 1K world is the practical ceiling.
- **Async compute and multi-queue.** WebGPU has one queue, so GI, probes and post can't overlap the main pass.

**Can reach, with the work listed in the roadmap:**
- **Reflections:**
  - screen-space reflections (SSR, already on for high)
  - local cube probes captured in-engine (`carProbe.ts`; live on high after pillar 1)
  - box-projected baked probes for tunnels and garages
  - planar reflection for one water plane at a time
- **GI:**
  - baked lightmaps / SH probe grids (Playkit SH9 GI exists)
  - GTAO
  - screen-space bounce (SSGI) at half res
  - sky-visibility (bent-normal) AO baked into terrain and vegetation
- **Shadows:**
  - cascaded shadow maps, plus contact shadows (screen-space ray march on the depth buffer)
  - PCSS soft shadows on the near cascade
- **Anti-aliasing and temporal stability:** TRAA (three's temporal AA, with motion vectors from the velocity MRT). This is the single biggest lever for foliage shimmer.
- **Paint:** physical clearcoat, flakes, and pearl/iridescence (three has an iridescence lobe). All of these are just shading cost.
- **Atmosphere:** analytic height fog plus aerial perspective (the cine haze pass) and a Hillaire-style sky LUT.
- **Motion blur and DOF:** per-object velocity blur, which needs the velocity MRT that TRAA also needs, plus bokeh DOF at half res.

**Needs the native desktop high tier** (the WinUI native GPU engine: D3D12 + DXR):
- RT reflections on paint, glass, wet roads and water (DXR 1.1 inline ray queries), or a hybrid RT + SSR
- RTGI or path-traced bounce in tunnels, garages and forest canopies; in the browser, baked probes stand in
- DLSS 3 / FSR 3 frame generation, and DLSS / XeSS temporal upscaling to 4K
- Large streaming worlds with mesh shaders or virtualised geometry for dense forests and city detail at distance
- 4K texture sets and 8K hero car paint / livery maps
- The trailer's "no visible LOD transition" at the horizon. In the browser the no-pop-in dissolve stays the answer.

Honest bottom line: with the roadmap below, a browser on an RTX 4070 can get to about 80-85 on this scorecard. The last 15 points are reflection accuracy, GI in occluded spaces and geometry density at distance, which need the native tier.

## 4. Roadmap: pillars by visual payoff per effort

Payoff is how much of every frame a pillar changes and how many scorecard points it can move. Effort is S (a session), M (2-3 sessions) or L (a week or more).

| Order | Pillar | Payoff | Effort | Moves | Notes |
|---|---|---|---|---|---|
| **gate** | **CPU render submission** | unlocks all | M-L | perf 33 → 70+ | **In progress, see section 6.** Fixed so far: a render error that froze the page and grew the heap after a tier drop; one shader per instanced mesh; the scene's matrix walk ran 3× per frame (−11 ms render CPU).<br>Round 2: froze about 8.6k static city transforms (small win); crossing signs instanced, all-pass draws 1,657 → 1,321 (−20%). Traffic-car batching needs a decision: every car on the road is a different model.<br>Still over budget, CPU-bound in `renderer.render`.<br>Next: traffic far LOD, take static districts out of the per-frame matrix walk, shadow-caster culling, `RenderBundle`s. |
| 1 | **Car paint + live reflections** | very high (a car is in every frame) | S | 3, 4 | **Built on this branch**, see section 5. |
| 2 | Grade + temporal AA | high (whole frame) | S-M | 9, 6, 2 | Pull saturation back to the reference (+0.1-0.3 today: LUT strength, vibrance).<br>Velocity MRT, then TRAA instead of FXAA (kills foliage and fence shimmer), then per-object motion blur from the same velocities. |
| 3 | Sun, sky and shadow contrast | high | M | 1, 2 | Make `clear` read as clear.<br>Cloud panoramas with lit and shadowed sides per time of day.<br>Rebalance Apex's sun against the Playkit GI (Apex-side multipliers, not the shared default).<br>Longer far shadow cascade at golden hour. |
| 4 | Vegetation mass | high | L | 6, 2 | Near canopy density and understory shrubs along roads.<br>Forest impostor belts so far hills read as one canopy.<br>Grass colour toward the reference. |
| 5 | Water | medium | M | 8 | Sun glint lobe, depth absorption colour, shore foam / wet band, flow normals.<br>Planar reflection for the one river in frame. |
| 6 | Roads and shoulders | medium | M | 7 | Shoulder material on every road edge, not just scenic.<br>Sand and leaf drifts as blended decals, not discs.<br>Skid-mark and patch decals. |
| 7 | Car shell clean-up + tyres | medium | M | 4, 5 | Clean the generated paint maps (splotches); sidewall normal and lettering; arch cutout. |

## 5. Pillar 1 (built): car paint + live reflections on the high tier

### What changed
- **The car probe runs while driving on the high tier**, not only in replays.
  - `region.ts`: on WebGPU with `perfTier === 'high'` (not Intel iGPU, not TV mode) the `CarProbe` cube is warmed at once and re-captured every 3rd frame. Road furniture is hidden from the capture, to keep its cost down.
  - The paint therefore reflects the road, verge, trees and sky around the car instead of the fixed sky PMREM.
  - `?liveprobe=0` restores the old sky-only paint. `regionViewer.liveProbe(on)` switches it in a running page, which is how the A/B runs.
  - Medium and low tiers are unchanged.
- **Full-gloss clearcoat on the textured hero shell, only under the probe.**
  - `scancar.ts` tags the paint with `userData.probeLook` = clearcoat 1, coat roughness 0.035. That applies to the gloss finish only; matte, satin and chrome finishes keep their own values.
  - `carProbe.ts` applies the look when the probe takes the material and puts the sky-safe 0.3 / 0.1 coat back when it lets go. If the finish changed while the probe held the material, the new finish's values stand.
  - Against the fixed sky, a full coat had whitewashed the grazing haunches. With the probe, the lower half of the reflection is the real road.

### Before / after (RTX 4070, `?tier=high`, 1080p, same page, same frame; left probe off, right probe on)

![front three-quarter, golden hour](north-star-shots/pillar1-front34-off-on.jpg)
![side, clear day](north-star-shots/pillar1-side-off-on.jpg)

The difference is easiest to see on the front three-quarter shot:
- the hood, roof and windshield now carry the lilac sky and tree line as a glossy coat over the orange;
- the flanks get a road-dark lower half, so the body reads as lacquer rather than lit plastic.

From the side at midday the change is smaller: a crisper highlight line along the shoulder and darker sills.

### Score change

| Shot ↔ reference | Tone off → on | Detail off → on |
|---|---|---|
| car-side-day ↔ t15.5 | 68 → 71 | 62 → 61 |
| car-front34 ↔ t36.5 | 41 → 42 | 82 → 81 |

Eye checks for category 3:
- Reflections show the real surroundings: ✗ → ½. It is a capture of the world around the car, but road furniture is left out and the cube is low resolution.
- Crisp clearcoat highlight: ½ → ✓.
- The other three are unchanged: Fresnel ½, flake ½, paint artefacts ✗. The yellow-green splotches are in the generated paint map, which is pillar 7.

Eye moves from 30 to 50.

| Category | Before | After |
|---|---|---|
| 3 Car paint + reflections (tone 43→45, detail 86→85, eye 30→50) | 42 | **54** |
| Overall mean | 41.5 | **42.7** |

Category 4 (model) is not moved by this pillar. The A/B shots were taken without the scorecard's UI-hiding, so the absolute tone numbers differ from section 2. The off→on deltas were applied to section 2's numbers.

### Cost

Interleaved in one page at the side pose, off/on three times each, about 120 frames per sample. The best median per mode is the comparison, because other processes only ever add time.

| | Frame median | Frame p95 | `renderer.render` CPU |
|---|---|---|---|
| Probe off | 50.0 ms | 66.7 ms | 44.1 ms |
| Probe on | 50.0 ms | 66.6 ms | 41.5 ms |

- No measurable cost: the samples on either side spread more (50-83 ms) than any gap between them.
- An earlier build re-captured every frame with furniture included and cost about +8 ms of render CPU. The every-3rd-frame stride and hidden furniture are what removed it.
- Adapter check, the same launch flags on a blank page:
  - WebGPU: "nvidia | lovelace".
  - WebGL: "ANGLE (NVIDIA GeForce RTX 4070 Laptop GPU, D3D11)".
  - So these are RTX numbers, not the Arc's. **Correction:** that check ran on a localhost page, but the A/B ran in Playwright's headless shell, which cannot create a WebGPU device on Windows (`requestDevice` fails loading dxil.dll). Three's WebGPURenderer then falls back to WebGL2 without saying so, so this table is the RTX on the WebGL2 backend. See section 6 for real-WebGPU numbers and the renderer label fix.
- Frame times are quantised to vsync steps (16.7 / 33.3 / 50 ms).
- **The high tier is still far over the 16.7 ms budget with or without the probe.** The cause is CPU render submission (the "gate" row in section 4), and this pillar does not change that.

### Known gaps
- **Fixed since, in section 6:** on WebGPU, releasing the probe when the tier dropped off high threw inside three's material observer, and that froze the page and grew the heap. The cost table above ran in the WebGL2 fallback, where the bug doesn't occur.
- The rear three-quarter pose (`car-rear34`) hangs the headless page at screenshot time, at a camera close behind the car. Two runs stalled there, so it has no A/B; worth a look with the gate work.
- The live probe is high-tier only. Medium keeps the sky-only paint until the CPU budget allows more.

## 6. Gate: CPU render submission (in progress)

All numbers in this section are on real WebGPU on the RTX 4070 (adapter "nvidia lovelace"), `?tier=high`, 1080p, free roam at the golden-hour start, parked unless noted.
- They come from new headless Chromium (`channel: 'chromium'`). The scripts now use it, and they log `renderer.backend.isWebGPUBackend` so a silent fallback shows up.
- The machine was shared with other sessions: CPU load 10-45% during the runs, 4-5 GB RAM free.

### Renderer label now tells the truth
- `performance.ts` read the adapter before `renderer.init()`, so a browser that fell back to WebGL2 still showed "WebGPU · lovelace". It now reads `renderer.backend.isWebGPUBackend` after init and shows **"WebGL2 (fallback)"** when it fell back.
- `region.ts` sets `apexBackend` from the same check. A fallback no longer auto-picks the high tier (it gets mid unless the tier is pinned with `?tier=`).
- The 30-second `perf` telemetry event carries `backend` (`webgpu` / `webgl2-fallback` / `webgl2`), rolled up as `backend.*` in the admin dashboard.

### Where a frame goes (before this work)
- **Draws:** about 730 per frame. Main pass about 690:
  - sim-layer 346, traffic cars 182 (6 meshes each), furniture 178, city 81, terrain 78, air 58, player car 53, forest 50.
  - Shadow about 17 (re-rendered on about 1 frame in 5 when parked). Probe about 12.
- **Scene size:** 25-29k objects, about 14k with `matrixAutoUpdate`; 540-600 visible materials.
- **CPU profile:** main render 49%, of which shadow 12%.
  - `updateMatrixWorld` self 12.5%: three walks the whole scene graph inside every `renderer.render`, so the main, shadow and probe passes each walked it.
  - Bindings `updateGroup` 9%, `_projectObject` 4-6%, vegetation 6%, car probe 6%.

### Fix 1: the page froze and the heap grew after the first tier drop (the "14 MB/s heap")
- **What players saw:** after 1-2 minutes on the high tier, a run went from about 13 fps to one frame every 5 s and never recovered. Meanwhile `performance.memory` climbed about 14 MB/s.
- **What the heap actually was:**
  - Forced-GC live heap, parked: 599 → 671 MB in 3 minutes, so about 0.4 MB/s of real retention.
  - The rest of the 14 MB/s was garbage waiting for collection (`performance.memory` read 2.7-3.1 GB against about 630 MB live).
  - The retained part was all three's render state: render objects, bindings and node graphs. Apex had no unbounded buffer of its own.
- **Cause, in three steps:**
  1. The frame governor drops the tier from high to mid when frames run long. That turns off pillar 1's live car probe, and `CarProbe.release()` sets the paint's `envMap` back to `null`.
  2. In three r184, `NodeMaterialObserver` remembers that slot as a texture and reads `.isTexture` on it every frame. On `null` it throws, mid-render.
  3. A throw inside `renderer.render` skips three's clean-up: the call depth stays raised, and the render target, MRT and render context stay those of the failed pass. Apex then turned the post pipeline off and drew directly, still inside the broken state, so every later frame threw too.
- **Why that froze the page and leaked:** the call depth is part of three's render-context key. Each frame got a brand-new context (logged: 4 new contexts per 20 s window, depth 5, 6, 7 … 22). Every object then built a new render object for it, about 2,450 per window, and none of the old ones were ever freed.
- **Fix:**
  - `NodeMaterialObserver.prototype.equals` is wrapped so that a cleared slot counts as a change instead of a throw. This covers any code that clears a map, not just the probe.
  - The frame loop's catch calls `resetRendererAfterThrow()`, which puts back the call depth, render context, object functions, render target and MRT. One bad frame can no longer poison the frames after it.
- **After:** same run, the tier dropped high → mid → low at 100-120 s with 0 render errors, the post pipeline still on and the call depth at rest. The page kept 11-13 fps throughout, against 4 frames per 20 s before.
- **Heap, 3 minutes driving (W held), forced GC every 30 s:** 631, 632, 632, 633, 632, 633, 633 MB. Flat, within 2 MB.

### Fix 2: one shader per instanced mesh
- **Cause:** three r184 gives an `InstancedMesh` with few instances its matrices through a per-mesh uniform buffer, and writes that buffer's id into the shader text (`NodeBuffer_926865` vs `NodeBuffer_929245`). So every instanced city part (`city/generic/*`) compiled its own shader program and pipeline, and did it again for the probe and shadow passes.
- **Measured:** in the window after streaming, 630 new shader programs and 579 pipelines in 20 s, with one shared city material compiling 81 times. The page drew 24 frames in that window.
- **Fix:** on the WebGPU backend, `getUniformBufferLimit()` returns 0, so instance matrices come in as instanced vertex attributes. Those name themselves by build order, so it's one shader per material and vertex layout. `?instubo=1` restores three's default.
- **After:** the same window has 53 programs and 52 pipelines (−91%), and steady state 0-12 per window.

### Fix 3: the scene's matrix walk ran once per pass
- `region.ts` wraps `scene.updateMatrixWorld`: the post/main render walks it once per frame, and the probe pass (whose cube camera updates itself) skips it.
- **A/B in one page, alternating rounds, parked:** `renderer.render` CPU 74.2 / 74.5 / 72.7 ms off vs 63.5 / 62.1 ms on (**−11 ms, −15%**). Frame median 100 → 83 ms (vsync-quantised).
- `?matdedupe=0` or `regionViewer.matDedupe(false)` turns it off.

### Before → after so far

| | Before | After |
|---|---|---|
| Draws per frame | about 730 | about 730 (no batching yet) |
| `renderer.render` CPU, parked | 74 ms | 63 ms |
| Frame median, parked | 100 ms | 83 ms |
| After the first tier drop | 1 frame per 5 s, never recovers | 11-13 fps, no errors |
| Live heap over 3 min | +72 MB (parked) | +2 MB (driving) |
| New pipelines, first window after streaming | 579 | 52 |

### Gate round 2: the three batching steps (2026-12-12)

**How these were measured.** Each step has a switch in a running page, and `gate-ab.mjs` flips it in alternating rounds (off, on, off, on…) with the frame governor pinned (`window.govOff`), so the tier and render scale don't move between rounds.
- **Draw counts here are `renderer.info.render.drawCalls` for the whole frame: main, shadow, probe and post passes together.** That is about 1,660 a frame. The "about 730" above was a hand tally of the main pass only, so the two numbers aren't comparable.
- Absolute frame times swing with the other sessions on the machine: step 1 ran at 21-56% CPU load, step 3 on a quiet machine. **Compare off with on inside one step, not across steps.**

**Where the ~1,660 draws go** (all passes, parked at the start, `drawtally.mjs`):

| Owner | Draws |
|---|---|
| rail-scenes direct meshes (crossing boards) | 361 |
| traffic cars | 314 |
| city | 280 |
| player car | 128 |
| terrain tiles | 96 |
| forest | 86 |
| air | 58 |
| furniture: rural detail, curve signs, yards, cliff raceway (instanced chunks) | 126 |
| rail departure boards (canvas faces) | 47 |
| verges, gravel shoulders, airport statics, airport life | about 45 |

#### Step 1: freeze static transforms (city, terrain, forest)
- The same `MatrixFreezer` the furniture uses now also runs on the city, forest and terrain groups. It stops recomposing an object's matrix once it has been still for 3 s, and wakes again if the object moves. Traffic, trains, aircraft, wildlife, the player car and anything animated are left alone (they live in other groups).
- **Frozen:** the city went from 9,529 to 890 objects composing their matrix every frame (about 8.6k frozen).
- `?freezestatic=0` or `regionViewer.freezeStatic(false)` turns it off.

| 8 rounds, parked | Off | On |
|---|---|---|
| Draws per frame | 1,655-1,670 | 1,655-1,670 (unchanged, as expected) |
| `renderer.render` CPU, median | 87.5 ms | 87.8 ms |
| `renderer.render` CPU, best round | 86.9 ms | 83.9 ms |
| Frame median | 133 ms | 117 ms (one vsync step) |

- **Result: small.** three r184 still recurses into every child in `updateMatrixWorld` even when the matrix itself is skipped, so the walk is still paid. The win is the matrix compose on about 8.6k objects: a few ms in the best rounds, lost in the noise of a loaded machine. The real fix is to take static districts out of the per-frame walk (see "Next").

#### Step 2: batch the traffic cars: not done, a decision for Kenne
- **Finding:** every traffic car is a different model. The 18 cars on the road are 18 of the 58 `traffic: true` fleet models: 21 meshes each, 378 geometries for 378 meshes, 165 materials.
- So `InstancedMesh` or `BatchedMesh` per model/LOD gives batches of one car, and saves nothing. The 314 draws (all passes) don't come down without changing what's on the road.
- **Options:**
  1. **A smaller pool on screen:** draw the traffic from 4-6 models at a time, instanced per model with per-instance paint colour. 314 → about 40 draws, at the cost of seeing repeats.
  2. **A cheap far LOD:** past about 60 m, swap the scan car for the procedural 6-mesh car (`makeRivalCar`), batched across all far cars. Near cars keep their variety. 314 → roughly 60-120, depending on how many are close.
  3. **One `BatchedMesh` per material class** (paint, glass, tyre, trim, lights), with every model's geometry in it and per-instance colour. This keeps all 58 models at about 5-8 draws per pass, but it's the biggest job: the paint shader's `onBeforeCompile` patch has to move to a per-instance colour, and the car probe's envMap has to be shared.
- **My recommendation is option 2 now and option 3 later.** I didn't build it here because it changes what players see on the road.

#### Step 3: static sim-layer merge
- **The biggest single owner was the level-crossing signs.** Each crossing had 8 separate board meshes (2 posts × 2 words × 2 faces, so the words read the right way from both sides). Across all passes that was about 360 draws.
- They are now 4 instanced meshes (word × front/back; only the fronts cast shadows, as before). Same positions, same textures, so no visual change and no pop-in. Each instanced mesh has its bounding sphere, so it still frustum-culls.
- `?railsigns=0` or `regionViewer.batchStatic(false)` switches back to the loose boards.

| 4 + 4 alternating rounds, parked | Off | On |
|---|---|---|
| Draws per frame | 1,657 | **1,321 (−336, −20%)** |
| `renderer.render` CPU, median | 38.5 ms | 37.2 ms |
| `renderer.render` CPU, best round | 33.4 ms | 33.4 ms |
| Frame median | 50.1 ms | 50.1 ms (same vsync step) |

- **The rest of the sim-layer and the furniture were already batched.** Furniture is split into per-cell instanced chunks with distance and shadow culling (`chunkInstanced` / `cullPlaces`), and the airport statics and stations already go through `mergeStaticScenery` per 500 m cell. A further 600 m merge there gains a few draws, not hundreds.
- What's left in those groups: the 30 curve-sign kinds, each with its own canvas texture (an atlas would make them 2-3 draws), and the departure boards (47 draws, live canvas text).

#### Where the gate stands after round 2
- **Draws per frame (all passes): about 1,660 → about 1,320.** The renderer is still CPU-bound: about 33-38 ms `renderer.render` CPU on a quiet machine, about 85 ms under load.
- **Next, in order of payoff:**
  1. **Traffic far LOD** (step 2, option 2), once Kenne picks an option: about −200 draws.
  2. **Take static districts out of the per-frame walk:** parent them under a group whose `updateMatrixWorld` is a no-op after the first frame (`matrixWorldAutoUpdate = false`). This is what step 1 couldn't do through `MatrixFreezer`.
  3. **Shadow pass:** cull the shadow casters to the sun's cascade, and keep small props (signs, bollards) out of the shadow map.
  4. **Curve-sign atlas:** −25 draws.
  5. **`RenderBundle`s** for static districts.

## 7. Hero block: one intersection held to SamG's city clip (2026-12-12)

The bar: SamG's three.js/WebGPU city clip, a sunny intersection with brick and stone faces, crisp sun shadows, soft sky fill and a neutral grade.
It's a quality bar only, so no assets were taken from it. Reference stills are f005, f065 and f095 (city) in the untracked `north-star-ref/samg/`.

**Spot:** refScenes #12 `hero-block`, Leverette x Trumbull 4-way stop (centre 7010.8, 11.6).
- The car waits on the south approach (`HERO_BLOCK_CAR`, use `regionViewer.freeAt(p, q)`) with a chase camera looking NNW.
- At noon the sun is front-left, so shadows fall toward the camera and the facades are lit.
- The first spot (north approach) had the sun behind the camera, so every shadow fell out of view. That looked like "no shadows"; shadows were rendering all along.

### What changed (high tier only; each switch `=0` brings back the old path)

| Switch | Change |
|---|---|
| `?herolight=0` | Sun-dominant clear day: hemi ×0.55, environment ×0.62, Playkit SH9 GI 0.22 → 0.10, so the sun and sky multipliers drive the image. |
| `?heroshadow=0` | Sun shadow map 4096 (was 2048). The fit box shrinks to ±120 m (was 170) and leans 0.45·box ahead of the camera along the view, so the texels land where you look. Texel snapping is kept. |
| `?herograde=0` | Neutral grade: the era-clash-cinema LUT (0.22) becomes neutral at 0; `look.warm` 0.04 → 0; vibrance 0.12 → 0. |
| `?heroaa=0` | TRAA replaces FXAA. |
| `?herotex=0` | World-space tiled PBR at real scale, from our own library. Facade sets (brick 0.9 m, limestone 1.6 m, concrete 2.4–3 m, …) use world UVs and a world-space normal frame (no tangents needed). Ground: asphalt 2 m and sidewalk 6.8 m tiles with our asphalt/sidewalk normal and roughness maps, faded out past 60–220 m. |

### Score (apex-tone vs f005 / f065 / f095, same spot, 1080p)

| | f005 | f065 | f095 | Saturation | 
|---|---|---|---|---|
| Before (all five `=0`) | 53 | 81 | 59 | 0.202 |
| After (all on) | **64** | **85** | **72** | 0.202 |

- The reference sits at saturation 0.24–0.25 and Apex at about 0.20 either way. So "neutral grade" here meant clean whites and no warm cast, not lower saturation; the score moves on contrast and black/white points.
- Side by side: `north-star-ref/hero/before-after.jpg` (local and untracked, like the refs; top before, bottom after).

### Eye checks

- **Better:** the asphalt cracks are finer, the sidewalk slabs read at real size, the shadow edges under the awning are crisp, and whites are cleaner.
- **Still short of the bar:**
  - Shadow fill is too blue (the reference is neutral grey).
  - There's no contact AO under cars and kerbs.
  - Traffic cars at this distance are blobby low LODs.
  - The dark commercial block on the right has thin, synthetic facades.
- Facade texel density was already close to real on the brick houses, so `herotex` mostly shows on the ground and the commercial walls.

### Cost

Not measured yet: the machine was loaded during these runs, with frame medians of 300–2,900 ms per page.
- The draw count barely moves (5,123 → 5,299; the extra draws are TRAA's velocity pass).
- Expected costs from the passes:
  - TRAA: one full-screen resolve plus a velocity target.
  - 4096 shadows: 4× the shadow-map memory; shadow-pass fill rises, its draw count doesn't.
  - `herotex`: 2–4 extra texture taps per facade and ground pixel.
- Measure with alternating in-page A/B on an idle machine before turning these on for everyone.

### Scaling the look across the map: impostors

The hero look holds within about 200 m. Past that, the draw budget can't hold full-detail buildings and trees, so:
- **Buildings:** an octahedral impostor per city building class (8×8 views, albedo + normal + depth atlas) baked in the Playkit pipeline. Past ~350 m, swap in one instanced quad per building. That's one draw per atlas for the whole skyline instead of ~1 draw per building.
- **Trees:** the same for each species in services/vegetation, past ~150 m. Cross-fade with dithered alpha so nothing pops.
- **Lighting:** the impostors take the same sun and sky (normal atlas), so the grade and shadows still match up close. Far shadows come from a low-res cascade or the baked AO only.
- **Asset session's procedural block:** `?assetblock=1` on `claude/great-goldberg-bc46ac` (51 buildings in 10 draws) is the source for those impostor bakes. It's also the way to give this corner real brick storefronts.

## 8. Lighting round: Forza Horizon bar (2026-12-13)

Kenne's ask (relayed by the asset session, approved by the coordinator): "prioritize the texture and lighting, get in Forza Horizon territory".
- The asset session owns materials; this round is lighting.
- Every step is on the high tier only and has a `?…` switch.
- Scored with apex-tone against SamG f005/f065/f095 at refScenes #12 `hero-block`.
- GPU time is the median of 90 frames of WebGPU timestamp queries (`?gputime=1`, `renderer.resolveTimestampsAsync`). The CPU was 90% busy with other work, so CPU frame times are noise; GPU time isn't affected by CPU load.

### Steps and what each did

| Step | Switch | Default | Result |
|---|---|---|---|
| 1. Cascaded sun shadows (three's `CSMShadowNode`, 3 × 2048, 0–420 m, fade) | `?herocsm=1` | **off** | The cascades didn't draw at the hero spot: −9 tone points from lost shadows, and +270 ms render CPU (three shadow passes on the gate's CPU-bound frame). Off per the budget rule; the 4096 fitted single map from section 7 stays. |
| 2. Full-res, sun-aware GTAO + screen-space contact shadows (`playkit/render/contactShadow.ts`: 12-step march toward the sun, 0.9 m, TRAA-resolved) | `?heroao=0` | on | Contact darkening under cars, at pole bases and kerbs. AO now mostly hits shaded pixels rather than greying sunlit walls. +6 tone points versus without it in the all-on set. |
| 3. Height fog + aerial perspective in the WebGPU post (`playkit/render/aerialPerspective.ts`: analytic exp-height optical depth, blue-first extinction, sun forward lobe; same density/colour as the WebGL atmosphere pass; sky pixels untouched) | `?herofog=0` | on | The skyline hazes blue-grey with depth. It costs about 4 tone points against SamG's clear-air stills: the first version hazed the sky too (−15); with the sky left out it's −4. |
| 4. Tone map: AgX / Khronos PBR Neutral | `?herotone=agx` / `neutral` | **ACES stays** | AgX scored −31 (saturation 0.135, flat). Neutral scored 54/65/64 and oversaturated (0.32 vs the reference's 0.25). ACES matches the reference best, so it stays. |
| 5. District probe grids from the asset pipeline (`games/apex/src/probeGrid.ts`; format sh2-rgb-f16-x2, terrain layers) | `?heroprobes=0`, live `regionViewer.probeGrids(on)` | on | Inside a baked block the GI hemisphere colours are scaled by grid ÷ open-sky reference (a ratio, so the tuned exposure holds), with the bake's sun bounce following the live sun. In the Grand Circuit block: sky-facing GI red +16%, blue −5%, i.e. warm street bounce. Loads `games/apex/probes/index.json`; nothing ships until the asset branch lands its files. |

### Before / after (all new steps off vs the new defaults, two alternating rounds)

| | apex-tone f005 / f065 / f095 | Saturation | GPU median | GPU p90 | Draws |
|---|---|---|---|---|---|
| Off (`?heroao=0&herofog=0&heroprobes=0`) | 61 / 83 / 68 (both rounds) | 0.197 | 45.1 / 44.0 ms | 73.0 / 72.8 ms | 5,467 / 4,585 |
| On (defaults) | 61 / 82 / 70 (both rounds) | 0.184 | 48.8 / 48.5 ms | 79.3 / 73.3 ms | 5,491 / 5,232 |
| On without fog | **65 / 85 / 73** | 0.201 | 46.2 ms | 73.7 ms | 2,707 (streaming differed) |

- **Cost:** +4.1 ms GPU (about 9%) for AO + contact shadows + fog + probes. Render CPU was about +45 ms, but noisy.
- **Score:** flat overall. The fog's −4 cancels the AO's gain against these clear-air references. It still reads as depth, which the FH6 trailer has. If Kenne prefers the crisper SamG look, `?herofog=0` gives 65/85/73.
- Side by side (local and untracked): `north-star-ref/lighting/before-after.jpg`, top off, bottom on.

### Still open

- **Cascades:** find out why the cascades don't draw (each cascade's shadow update and fit vs the chase camera). Then cut their CPU cost: far cascades every 4th update already; the next step is static-caster caching. Only then turn them on.
- **AO on sunlit pixels:** GTAO still multiplies the whole lit colour (sun-aware weighting only approximates it). The right fix is an MRT split of direct and indirect light so AO touches only the indirect.
- **Fog colour:** the fog doesn't yet pick up the sky's horizon colour per view direction, which would remove its −4.
- **Probe grids:** more blocks from the asset pipeline. The GI strength (0.10 on the high tier) limits how much the bounce shows.

## How to re-run

```
# dev server from the repo (or a worktree): any free port
node node_modules/vite/bin/vite.js --config games/apex/vite.config.mjs
# scorecard shots + tone/detail scores against the reference frames (RTX: the script asks Chromium for the high-performance GPU)
APEX_URL=http://127.0.0.1:4332 node scripts/apex-northstar.mjs <outDir>
# car shots only, the live probe off and on at each pose, plus an interleaved frame-time A/B
APEX_URL=http://127.0.0.1:4332 node scripts/apex-northstar.mjs <outDir> --only car-front34,car-rear34,car-wheel,car-side-day --ab --perf
# the lean pillar-1 A/B used for section 5 (steady camera, shoots without hiding the UI; the scorecard run above can stall on a loaded machine)
APEX_URL=http://127.0.0.1:4332 POSES=car-side-day,car-front34 node scripts/apex-northstar-probe-ab.mjs <outDir>
# rescore a shot folder after changing the scoring
node scripts/apex-tone.mjs --rescore <outDir>
```

Notes:
- The first run with a fresh browser profile spends 5-10 minutes compiling the world's pipelines. `PROFILE_DIR` (default `D:/plajah-tmp/northstar/profile`) keeps Dawn's cache for the runs after.
- One Apex page needs 2-4 GB of RAM: run one at a time.
- To recapture the reference frames (muted, headless, no download): `node scripts/apex-northstar-frames.mjs docs/apex-elohim/north-star-ref png 0.5 5.0 ...`
