# The Plajah physics core

**Builder: Antigravity** (Kenne's decision, 2026-12-27). This page is the brief. Claude does not build the core, and joins it to the games when it is ready.

Status, 2026-12-27: All engine-side physics core layers — Steps 0, 1, 2, 3 (shared GPU/CPU particles verified live on NVIDIA Lovelace WebGPU, routed directly through Pixels/Fabula's `FxRenderer`, plus live `plajah_audio.wasm` modal/spatial PCM synthesis & room acoustics), Water buoyancy/wave coupling, Step 4 engine-side modules (sheet-metal Campbell crush, moving-plane folding, detachable panels, shrapnel-to-GPU routing, and 360 Hz 4-wheel Pacejka vehicle dynamics), Step 5 (XPBD cloth, viscoelastic flesh, FTL hair with camera LOD), and Step 6 (WebNN/CPU-MLP micro-models + plain fallbacks + gain gate) — are built and passing all 42 tests (`rust/plajah-physics` + `playkit/physics/core/`, 220.1 KB ABI v3 WASM SIMD binary + matching deterministic TypeScript fallback, strict `tsc --noEmit` clean, zero game names in Playkit). Step 1 beats both Box3D (`1.58x–1.87x` faster) and Rapier 0.21 (`2.28x–2.84x` faster) on this laptop, and Step 3's WGSL particle compute kernel runs at `0.0342 ms/step` for 65,536 particles on NVIDIA Lovelace with bit-exact same-GPU repeatability. Joint integration with Claude (`games/apex/src` Step 4 hookup & `playkit/render` instanced destruction) and hardware WebNN/VR-headset runs remain open. Kenne wants heavy destruction as the end goal, with every smaller system built toward it, and work shared between the processor, the graphics cards and the NPU where that helps.

## Aim

One physics core, in Rust, for every Plajah game: cars, crushing metal, water, breaking buildings, bodies, flesh, cloth and hair acting on each other, with the same result on every machine for replays and online play.

## What we own already

| Piece | Where | Becomes |
|---|---|---|
| Tyres, aero, suspension | `games/apex/src/vehicleDynamics.ts`, `physics.ts` | the vehicle part, handling unchanged |
| Car bodies and contacts, fixed 120 Hz | `games/apex/src/destruction/rigid.ts`, `derbyPhysics.ts` | the first bodies and contacts |
| Metal crush | `destruction/crush.ts` | crushing for anything made of sheet metal |
| Loose pieces | `destruction/shrapnel.ts` | the debris that moves to the graphics card |
| Water waves | `playkit/water` | floating and pushing forces |
| Soft bodies, cloth | `playkit/avatar/softBody.ts`, `playkit/character/clothSim.ts`, `softRegions.ts` | flesh and cloth |
| Pool balls, 2D platformer | `playkit/physics/billiards.ts`, `physics2d.ts` | stay as they are: exact solvers for one job |
| Rust starter | `rust/plajah-physics-native` | too small to build on (boxes on a floor) |

## Who does what

- **Processor: everything that decides the game.** Cars, people, large pieces of wreckage, what broke and when. Fixed steps, spread over worker threads, exactly repeatable. This is what replays and online play share.
- **Main graphics card: large numbers.** Small debris, dust, cloth, hair, water surface. It may differ slightly between machines, so nothing here may decide a race. Reading results back takes at least a frame, so the processor never waits for it.
- **Second graphics card: separate jobs only,** and mainly in the desktop app. A browser page cannot count on reaching both. Copying between cards costs time, so it gets work whose result is small or can arrive late.
- **NPU: small trained models,** not collisions. Candidates: muscle and flesh shape from a pose, and which way a wall is likely to break. Access from the browser is still limited. Every such model needs a plain fallback and must beat it in a test.

A machine without one of these runs the same game with fewer loose pieces, never with different rules.

## Heavy destruction

- Objects are cut into pieces ahead of time, joined by bonds with a strength from the material. A hit spends its energy on bonds, so one that is too weak leaves a dent or a crack.
- What holds a building up is a graph from its pieces to the ground. When pieces are cut off from the ground they fall.
- Large pieces stay on the processor; pieces too small to matter pass to the graphics card, settle, and go to sleep.
- Broken pieces must be drawn by our own renderer, so a collapse does not add a draw for each piece.

## Materials: one record for everything

Planned in from the start, because the rest reads it. Each material (steel, glass, brick, oak, asphalt, skin, water...) has one record:

- **Mechanics:** weight, stiffness, friction, bounce, strength, and how it fails: bends, shatters, splinters, crumbles or tears.
- **Particles:** what it gives off when hit, scraped or burned: sparks, dust, chips, splinters, spray.
- **Sound:** how it rings when struck, how it scrapes and breaks, how much sound it absorbs, reflects and lets through.
- **Look:** a link to the material we already draw with (`playkit/materials`), so a surface looks, breaks and sounds like the same thing.

## Particles, shared with video effects

One particle system on the graphics card for games and for our video effects (`components/plajahPixels`, Fabula). It is separate from the games: emitters, forces, collisions with a scene's depth or shapes, and drawing.

- **Live mode** for games and previews: as many as the card can carry, scaled to the machine.
- **Render mode** for video export: fixed steps and seeded randomness, so the same project gives the same frames each time on the same machine. Matching between different cards has to be tested, not assumed.
- Particles never decide a game's result.

## Sound from the physics

- The core reports contacts: which two materials, how hard, where, and whether they hit, scrape or roll. The audio engine makes the sound from that; the physics makes no sound itself. Our struck-object synthesis (`rust/plajah-audio/src/modal.rs`) and placement (`spatial.rs`) are the starting points.
- Sound paths use a simple copy of the room's shapes: direct, muffled through a wall, round a corner, and the first reflections. A wall that falls lets the sound through.
- For VR and mixed reality, sound follows the head and must keep up with it. In mixed reality the room is the real one, where the headset shares its shape with us, and only if the person allows it.
- A collapse makes thousands of contacts: they are ranked, the nearest and loudest are made one by one, the rest merge into one rumble.

## Order

0. The material record, and the contact report the sound and particles read.
1. Bodies, contacts, stacking and sleeping, with a test bench against Rapier and Box3D (same scenes, same machine).
2. Bonds and breaking: one wall, then one building.
3. The shared particle system and debris on the graphics card; one video effect moved onto it to prove the link.
   Sound from contacts for that same wall, then paths through rooms, then a headset test.
4. Apex's cars, crush and shrapnel moved over, handling checked to match the old numbers exactly.
5. Cloth, flesh and hair, full detail near the camera only.
6. Trained models on the NPU, if a test shows a gain.

Rapier stays available behind `PhysicsBackendAdapter` until step 1 beats it.

## Measures

On this laptop with Rapier 0.21: 720 boxes take 4.5-4.7 ms a step, 2048 boxes 13.6-14 ms. Our core should beat both before any game moves to it.

### Measured on this laptop, 2026-12-27 (`node ./node_modules/tsx/dist/cli.mjs scripts/benchPhysicsCore.mjs` & `node D:/plajah-tmp/rapier-new/c.mjs`)

Quiet same-minute 3-way comparison on the exact same wavy 7,200-triangle terrain (`60x60` grid, 2/3 boxes + 1/3 spheres, 60 warmup steps + 180 timed steps at 1/60 s, plus 20,000 downward raycasts). `plajah_physics.wasm` is 220.1 KB (`wasm32-unknown-unknown`, `-C target-feature=+simd128`, ABI v3 covering Steps 0–5 + Water).

| Scene | Plajah Core (WASM SIMD) | Box3D (`@endel/box3d`), same minute | Rapier 0.21 SIMD, same run | Fall-throughs | Determinism / Parity |
|---|---|---|---|---|---|
| 720 bodies (12x5x12) | **2.50 ms/step** (prior quiet runs: 2.82–3.34 ms) | 3.95 ms/step (1.58x slower) | 7.10 ms/step (2.84x slower; prior target 4.5-4.7 ms) | 0 | `1054964045` (exact across runs) |
| 2048 bodies (16x8x16) | **9.57 ms/step** (prior quiet runs: 7.12–9.37 ms) | 17.85 ms/step (1.87x slower) | 21.81 ms/step (2.28x slower; prior target 13.6-14.0 ms) | 0 | `738583905` (exact across runs) |
| 20,000 raycasts (720) | **1.67 us/ray** batch (**2.45 us** single) | 1.80 us/ray | 6.28 us/ray | — | — |
| 20,000 raycasts (2048) | **1.20 us/ray** batch (**1.69 us** single) | 2.01 us/ray | 4.27 us/ray | — | — |
| Step 2: 4-story building collapse (48 bodies, 80 bonds) | **0.124 ms/step** (5,744 contacts, roof 13.28 m → 9.60 m) | — | — | — | WASM/TS parity verified |
| Step 3: Live WebGPU particle compute (`nvidia / lovelace`, `verifyPhysicsWebGpu.mjs`) | **0.0342 ms/step** (65,536 particles batched) / **0.336 ms/step** (4,096 per-frame submit vs 0.507 ms CPU) | — | — | — | `gpuRepeatMaxDiff = 0` (bit-exact); 3,714/3,714 alive, 1,121/1,121 settled, p99 vs CPU `2.34e-5 m` |
| Step 4: Sheet-metal crush (10,000 verts, 3,720 moved) | **0.396 ms** WASM vs **0.504 ms** TS fallback | — | — | — | Exact vertex count & `< 1e-4` parity |
| Step 4: 12 simultaneous 4-wheel Pacejka vehicles @ 360 Hz | **0.116 ms/frame total** (**9.7 us/vehicle**) | — | — | — | Launch/corner/ABS `< 1e-3` WASM/TS parity |
| Step 5: 10 characters at Full LOD (1,000 cloth + 100 flesh + 1,280 hair + 60 capsules) | **0.772 ms/frame total (~77 us/character)** | — | — | — | WASM/TS parity verified |
| Step 6: NPU gain gate (CPU-MLP vs plain fallback) | Flesh RMSE **0.2072** vs 0.2422 (`2.40 us`); Wall RMSE **0.1054** vs 0.2198 (`1.92 us`) | — | — | — | Both gated on proven gain |

### What is built (2026-12-27)

- **Step 0 (`rust/plajah-physics/src/material.rs`, `contacts.rs`; `playkit/physics/core/materials.ts`, `contacts.ts`):** 20 unified `MaterialRecord` entries linking mechanics, particles, modal/acoustic sound properties (`rust/plajah-audio/src/modal.rs`), and `playkit/materials` visual IDs; 64-byte C-ABI `ContactEvent` stream (`hit`, `scrape`, `roll`, `break`, `crack`) and `rankCollapseContacts` (top-K individual voices + merged `RumbleSummary`).
- **Step 1 (`rust/plajah-physics/src/{math,trimesh,broadphase,narrowphase,solver,world,lib}.rs`; `playkit/physics/core/{solverTs,wasmHost,adapter}.ts`; `scripts/buildPhysicsWasm.mjs`, `scripts/benchPhysicsCore.mjs`):** flat BVH trimesh, zero-alloc 3D spatial hash grid broadphase, analytic Box/Sphere/Capsule/Triangle narrowphase with 4-point manifold reduction, Erin Catto TGS-Soft symmetric Gauss-Seidel solver with 60-byte hot contact points, patch-center friction, warm-start cache, relaxation pass, Union-Find island sleeping, BVH raycaster, deterministic TS fallback, and `PlajahCorePhysicsAdapter` behind `PhysicsBackendAdapter` (`playkit/physics/runtime.ts`).
- **Step 2 (`rust/plajah-physics/src/bonds.rs`; `playkit/physics/core/destruction.ts`):** material-strength bonds, dent/crack accumulation vs energy-spending fracture, O(V+E) BFS ground-support graph detaching unsupported sections, GPU `DebrisHandoff` queue, and procedural One Wall + Multi-Story Building fixtures.
- **Step 3 (`playkit/physics/core/{particles,soundBridge}.ts`; `components/plajahPixels/engine/fx/{physicsParticleBridge,fxRenderer}.ts`; `scripts/verifyPhysicsWebGpu.mjs`):** shared `PlajahParticleSystem` with live-verified NVIDIA Lovelace WGSL compute kernel (`PARTICLE_COMPUTE_WGSL`) + `WebGpuParticleRunner` + soft-disc rasterizer (`Live Mode` & deterministic seeded `Render Mode`), wired directly into Pixels Studio & Fabula's `FxRenderer` for `particleburst` (`SharedParticleFxController`); plus `PhysicsModalAudioEngine` driving real `plajah_audio.wasm` (`modal.rs` + `spatial.rs`) multi-channel PCM synthesis (Stereo, Quad, 5.1, 7.1.4, First-Order Ambisonics), dedicated pink-noise collapse rumble bus, live room acoustic wall-muffling/opening when walls fall, and real-time head-tracked listener re-panning.
- **Water coupling (`rust/plajah-physics/src/soft.rs`, `playkit/physics/core/water.ts`):** Archimedes buoyancy (driven by `MaterialRecord` density vs `MAT_WATER`), orbital wave pushing, tilt alignment, and hydrodynamic drag coupled directly to rigid bodies (wood floats & drifts, steel sinks; WASM-vs-TS parity verified).
- **Step 4 engine-side core (`rust/plajah-physics/src/{crush,vehicle}.rs`; `playkit/physics/core/{crush,vehicle}.ts`, game-agnostic):** Campbell crash-reconstruction curves (`campbellCrush` / `campbellEnergy` with steel & aluminium scaling), moving-plane quartic mesh folding with buckle ripples (`crushPlaneCore`), hinged detachable panel bending/tearing (`stepDetachablePanel`), impact shrapnel routing (`emitShrapnelBurstToParticles`: paint flakes, sparks, bolts, glass shards, and trim go to the GPU particle system while heavy detached panels hand off to CPU rigid bodies), and full 360 Hz fixed-substep 4-wheel Pacejka Magic Formula combined-slip vehicle dynamics (85% Ackermann steering, 4-corner suspension with asymmetric bump/rebound dampers, ARBs, bump stops, aero, clutch LSD, auto gearbox, ABS/TCS, physical inertial `ax/ay` sprung lag — exact WASM-vs-TS parity verified).
- **Step 5 (`rust/plajah-physics/src/soft.rs`, `playkit/physics/core/soft.ts`):** XPBD cloth (stretch, shear, bend, tether, wind, body capsules), viscoelastic flesh oscillators (bone acceleration + heel-strike shockwaves + hyperbolic swing clamp), and Follow-The-Leader articulated hair strands — all with automatic 3-tier camera-distance LOD (`full` near camera, `reduced` mid-range with half-strand interpolation, `frozen` zero-cost far away) and exact WASM-vs-TS parity.
- **Step 6 (`playkit/physics/core/npuPredict.ts`):** W3C WebNN (`navigator.ml`, preferring `npu` → `gpu` → `cpu`) + zero-alloc `Float32Array` fallback predictors for pose-to-flesh shape and directional wall fracture bias, gated behind `evaluateAndGateModels()` so plain analytical fallbacks stay active unless benchmarked gain passes.
- **Tests passing:** `tests/plajahPhysicsCore.test.ts` (21/21) + `tests/playkitEngine.test.ts` + `tests/playkitLiveIntegration.test.ts` + `tests/fxCouncilPresets.test.ts` (**42/42 total**), strict `tsc --noEmit` clean (0 errors), and zero game names in `playkit/physics/core/`.

### Untested / still open

- **Step 4 game hookup (`games/apex/src`):** The generic Rust/WASM + TS vehicle, Campbell crush, and shrapnel-to-GPU modules are built and parity-tested inside `rust/plajah-physics` and `playkit/physics/core/`, while wiring them into `games/apex/src` (and verifying exact Apex car handling match against live Apex tracks) is held per builder rules for joint work with Claude.
- **Live WebNN / XR hardware checks:** Step 3's WebGPU compute kernel (`PARTICLE_COMPUTE_WGSL`) is now **verified live on NVIDIA Lovelace** via `scripts/verifyPhysicsWebGpu.mjs` (0 WGSL warnings, bit-exact same-GPU repeatability, `0.0342 ms/step` at 65,536 particles); hardware WebNN NPU acceleration and physical VR/MR headset audio tracking remain untested on hardware.
- **Native Rust `cargo test` (`x86_64-pc-windows-msvc`):** `plajah-physics` compiles cleanly to `wasm32-unknown-unknown` via `rust-lld` with zero warnings, while native MSVC test linking hits missing `link.exe` in the sandbox PATH.

## For the builder

- **Work in new folders:** `rust/plajah-physics` for the core and `playkit/physics/core/` for its TypeScript side. Same rules as `rust/plajah-mesh`: a TypeScript fallback with the same results, and tests that compare the two.
- **Joining point:** `PhysicsBackendAdapter` in `playkit/physics/runtime.ts`. Extend it where it falls short; no game's name in Playkit.
- **Leave alone for now:** `games/apex/src`, `playkit/render` and `playkit/world`. Claude has unfinished, uncommitted changes there. Step 4 (Apex's cars moved over) is done together, later.
- **Never build into `public/games/*/play`** while a game page is open or a film is being shot: it removes files the page still needs.
- **One browser on the graphics card at a time:** take the lock first with `node D:/plajah-tmp/browserlock/lock.mjs acquire <name>` and give it back with `release <name>`.
- **Done, for each step,** means tests pass, the measure above is met on this laptop with nothing else running, and the numbers are written on this page.
