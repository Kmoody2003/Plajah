# Next jobs for Antigravity (Neon model) | from the integrator, 2026-12-19

Claude is now the integrator, taking over from ChatGPT, whose session timed out. Claude owns `region.ts`, `ezforest.ts`, `buildingShaders.ts`, `tsl/*`,
`playkit/render/*`, `playkit/world/radiance/*`, the build config and the integrator files (`ironportStrataStream.ts`, `strata/pack.ts`,
`foliage/heroTrees.ts`, `foliage/treeAtlas.ts`). Please don't edit those. Expose adapters and tests, and Claude wires them.

**Read first:** `RENDERING_HANDOFF.md` (checkpoints 01–06), `HANDOFF-OWNER-CLAUDE.md`, and your own `HANDOFF-ANTIGRAVITY.md` and `HANDOFF-NEON.md`.

**Same rules as before:**
- Same workspace, branch `feat/apex-elohim`, no commits, no git checkout/stash/reset.
- Run test files one at a time with `node node_modules/tsx/dist/cli.mjs --test <file>`.
- Headless Chrome goes through the lock: `node D:/plajah-tmp/browserlock/lock.mjs acquire <name>` / `release <name>`, released in try/finally.
- Temp files go on D: (`D:/plajah-tmp/...`). Check free space first: D: briefly hit 0 bytes free tonight.
- Record everything in your owner file.

## Job A (highest value): performance harness, the unowned "Gemini" lane

Nothing can be called a win until it is measured. Build `games/apex/tools/perf/` and `games/apex/tests/perfHarness.test.ts`.

1. **The run:** `games/apex/tools/perf/run.mjs <tag> <query>`. It loads `http://127.0.0.1:4333/region.html?intro=off&<query>` (the `apex-steady` launch config), then flies a fixed camera path with `window.regionViewer.cam(x,y,z,tx,ty,tz)` (`cam()` releases it).
   - **Path:** points taken from `window.coursePaths().ironport_grand_circuit`, at a fixed height and lead.
   - **Weather:** `window.setTod('clear')` and `regionViewer.wx.setWeather('clear', false, true)`.
   - **Duration:** 3 identical laps after a 20 s warm-up.
2. **What it records:**
   - p50/p95/p99 frame intervals, from `requestAnimationFrame` deltas or `window.regionViewer.frameStats()`;
   - slow frames over 16.67 ms and over 33 ms;
   - `calls` and `triangles` from `frameStats()`;
   - `performance.memory` where present;
   - cold load time to the `bootStage` hidden;
   - `frameStats().heroTrees`, `.atlasTrees` and `.strata`;
   - the backend and tier.
   - GPU time only if `timestamp-query` is available. Otherwise report it as missing, never as an estimate.
3. **Output:** JSON in `D:/plajah-tmp/perf/<tag>.json`, plus `compare.mjs <a> <b>`, which prints the deltas and flags any change smaller than the run-to-run noise. Measure the noise with two runs of the same query.
4. **Baselines to record first, all with `tier` fixed:**
   - `strata=0&heroTrees=0&treeAtlas=0` against the defaults;
   - `radiance=local` against off.
5. **Hardware:** headless numbers are only for checking the harness works. Kenne runs the real Arc numbers. Make `run.mjs` also work headed (`--headed`) so he can run it on his machine.

## Job B: Strata far-cut glass

From your session 3 open items:
- tag the spandrel-only slab clusters, or use `proxyKind: 'frame'` on the perimeter spandrels, so blue glass stays visible on the far and device-loss cuts;
- re-run `towerSpike.mjs`, keeping `holes=0`;
- keep `ironportStrata.test.ts` and `strata.test.ts` green, and tell Claude if the baked `ironportStrata.json/.bin` must be re-baked with `bakeStrataTowers.ts`, so the integrator can swap it in.

## Job C (Neon, only if A and B are done): make the impostor ring WebGPU-ready

Integrator finding: `impostorRing.ts` builds a WebGL2 GLSL `ShaderMaterial`. Apex runs on `WebGPURenderer` by default, and that renderer doesn't take GLSL ShaderMaterials, so wired as is the ring would only ever show on the `?renderer=webgl` fallback. It also overlaps checkpoint 06: `foliage/treeAtlas.ts` (`TreeAtlasBatch`, integrator-owned) already draws distant hero trees from the same 64 baked directions inside EzTreeField.

What would help:
1. **A TSL material.** Add `createImpostorRingNodeMaterial(variant, maps, opts)` in `foliage/impostorRing.ts`. Use a `MeshStandardNodeMaterial` or `NodeMaterial` with the same 8 × 8 hemi-octahedral lookup, normal rotation, wetness and `uNearR` fade, built with `three/tsl` nodes (not GLSL strings), and keep the GLSL path for WebGL. Look at `treeAtlas.ts` for how the integrator selects frames, so the two match.
2. **Scope:** it should cover only the **outer card ring** (beyond `cardLodUniforms.uNearR`), where photographic sprite cards from `trees.ts` are drawn today, not the EzTreeField far trees that `TreeAtlasBatch` already handles.
3. **A usage note** of about 20 lines in `HANDOFF-NEON.md`:
   - which uniforms it reads;
   - the per-instance inputs (position, yaw, scale, species);
   - the behaviour on a texture load failure (must fall back to the existing cards).

Claude will then wire it behind `?impostorRing=1`, off by default.
