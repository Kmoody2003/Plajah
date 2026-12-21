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

## Targets (unchanged from ChatGPT's plan)

| Measure | Target | Now |
|---|---|---|
| Menu | under 2 s | ~35–50 s to viewer |
| Playable race | under 10 s | 100–125 s to GO |
| Repeat load | under 3 s | — |
| Arc, in race | 60 fps | 4.6–5.2 fps |
| Largest single upload | under 2 ms | 180–260 ms |

Headless runs check the harness only. Real fps comes from a headed run on each device.
