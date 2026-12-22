# Playkit streaming delivery (PJPK) — 2026-12-21

Goal (Kenne): Plajah games, first-party and user-made, start almost instantly in the browser and stream the rest
while you play, at console quality. Built into playkit so every game is built for it, not optimised after.

## 1. What is built (this pass)

| Piece | File | What it does |
|---|---|---|
| Pack format | `playkit/stream/packFormat.ts` | PJPK: one immutable `<hash>.pjpk` per build + a tiny `stream.json` pointer that carries the whole index. Files laid out in **lanes**: `boot` → world `cell`s by distance from spawn → `rest`. Lanes 64 KB-aligned for edge slicing. Per-entry content hash, optional gzip (skipped for already-compressed formats). |
| Runtime | `playkit/stream/streamPack.ts` | `openStream()` + `installStream()`. Boot lane streamed as 1–3 byte ranges; **each file is handed to the game the moment its last byte lands**. On-demand gets are batched per tick and coalesced into large ranges. `focus(x,z)` re-orders background streaming to the cells around the player. Hash-keyed CacheStorage → repeat visits and new builds only fetch changed files. Falls back to a full GET if an edge ignores Range, and to loose files if there is no pack. `release()` frees bytes once on the GPU. |
| Boot trace | `playkit/stream/bootTrace.ts` | Records (via Resource Timing, so `<img>`, fetch, workers) what a game loads before it is playable and in which world cell. Playtests produce the layout; nobody hand-writes boot lists. `mergeTraces()` unions several runs. |
| Load budget | `playkit/stream/loadBudget.ts` | Boot budgets per class (mobile 8 MB, desktop 16 MB, app 64 MB; max single boot file 2/4/16 MB). Reports where to cut. Meant to gate Game Studio publish for user games exactly as for ours. |
| Builder | `scripts/games/buildStreamPack.ts` | `npm run build:stream-pack -- --game apex --include "games/apex/region/**" --trace t.json --cls web-desktop [--strict]`. Deterministic: same input → same build hash. |
| Tests | `tests/playkitStream.test.ts` | `npm run test:playkit-stream` — 10 tests incl. a fake Bunny edge with dripped bodies, Range-ignoring edge, delta hashes. |

The game code does not change: games already route every load through `services/gamePackages/assetResolver.ts`
(`installResolver`). `installStream()` sits right after it (native HQ packages still win).

## 2. Measured (Chrome in the app's browser pane, local edge simulator: 40 ms RTT, 50 Mbps, HTTP/1.1)

Apex web tier (`region/**` + `tex/web/**`): 255 files, 227 MB raw → 198 MB pack, 5.8 s build, pointer 10 KB gzipped.
Boot set (today's core list, no trace yet): 73 files.

| Run | Requests | Wire | All boot ready |
|---|---|---|---|
| Loose files (today) | 73 | 27.1 MB | 4.55 s |
| PJPK cold | 4 | 25.1 MB | 4.26 s |
| PJPK repeat visit | 1 | 0 MB | ~0.1 s |

Bytes verified identical to the loose files. Decode cost of gzip entries: 9 ms.

**The honest lesson:** cold boot is bandwidth-bound. 25 MB of already-compressed images cannot arrive faster than
the link, whatever the container. The format removes request overhead, makes repeat visits/updates near-free and
makes streaming-by-location possible, but **the cold-start win has to come from cutting boot bytes**, which is why
the budget is part of the engine. The budget flagged Apex at once: boot 25 MB (> 16 MB), `height2.u16.dsgz` 6.7 MB
in boot, and `landclass.before_*.png` / `albedo.before_*.jpg` backup files (~5.8 MB) that should not ship at all.

## 3. Research summary: the fastest ways to start a big game in a browser (2026)

- **Stream by range from one immutable file, index up front.** The browser GTA-V-style ports mount archives over HTTP
  byte ranges and fetch sectors as the player heads toward them; same idea as PJPK lanes.
- **Staged start:** engine shell + coarse world first, interactive in 2–3 s, refine while playing (low mips, coarse
  terrain, proxy meshes → full detail). This is the single largest cold-start lever.
- **GPU-native compressed textures (KTX2/Basis UASTC/ETC1S)**: smaller on the wire *and* no decode/upload stall.
  Already on the canon; needs to become the default output of every pack build.
- **Meshopt geometry** (+ gzip over it) — already used for Era Clash (13.4 → 7.6 MB).
- **Persistent local cache by content hash** (CacheStorage / OPFS / IndexedDB); version mismatches between code and
  cached data are the classic bug, which hashes rule out.
- **Compression Dictionary Transport (RFC 9842, `dcb`/`dcz`)**: delta-compresses JS/JSON against the previous version.
  Chromium 130+ only, HTTPS, same-origin dictionaries; Firefox still working on it. Useful later for engine JS;
  PJPK's per-entry hashes give delta updates on every browser today.
- **Gaussian-splat streaming LOD** (WebGPU, Three.js renderers with camera-driven LOD under a splat budget) is the
  emerging way to show photoreal distant scenery cheaply: a candidate for Apex far-field / skyline, not core gameplay.
- Shader/pipeline warm-up during download (async pipeline creation) — see `apex_shader_warmup_findings`.

## 4. Hosting: B2 origin + Bunny edge (designated, see memory b2_only_designated)

- Upload `<hash>.pjpk` and `stream.json` to the game's B2 bucket path `games/<id>/stream/`.
- Bunny pull zone in front of B2 (B2 → Bunny egress is in Backblaze's free-egress partner program; confirm on the
  account before relying on it).
- Edge rules:
  - `*.pjpk`: `Cache-Control: public, max-age=31536000, immutable`; **turn off Bunny Optimizer / edge compression**
    for this path so ranges index the stored bytes; keep `Accept-Ranges: bytes`; enable Perma-Cache so B2 is hit once
    per build per region; HTTP/3 on.
  - `stream.json`: `Cache-Control: no-cache` (or `max-age=0, s-maxage=30`), Brotli on, purge on publish.
  - CORS `Range` allowed if the pack is on a different host than the page.
- Old packs stay until no pointer references them (rollback = repoint `stream.json`).
- Loose files stay deployed as the fallback; the PWA precache must keep excluding games.

## 5. Does Apex need a server? (MMO question)

**Render on the player's device; use servers only for shared state.** Cloud-rendering every player (pixel streaming)
costs a GPU per concurrent player and wrecks the economics; it also adds input latency, which is bad for a racer.
The economical shape:

- **Assets:** CDN only (Bunny), never game servers. Cost scales with bytes, which PJPK + caching shrink.
- **World state:** small authoritative rooms per race / per map area, 10–30 Hz snapshots, **interest management**
  (spatial grid: each client only receives nearby cars). Bandwidth is a few KB/s per player.
- **Where:** Cloudflare Durable Objects (one object per race or area; single-threaded, has storage; SQLite storage
  is billed since 2026-01-07) or a few small VPS running a Rust relay. Free-roam = area shards that hand players
  between them; races = rooms. The existing rollback-room work (Kith online) is the pattern for low player counts.
- **Persistent data** (garage, career, saves) stays in Firestore / `gameSaves` + `gameSessions`.

## 6. Next steps, in order of cold-start impact

1. **Wire into games** behind `?stream=1`: after `installResolver`, `openStream('/games/<id>/stream/stream.json')`
   → `installStream(pack, THREE.DefaultLoadingManager)` → `await pack.boot()` before world init; `pack.focus()` from the
   game loop; `startBootTrace()` in playtest builds. Apex first.
2. **Cut Apex boot to budget:** drop the `*.before_*` backups, a 1k coarse heightmap in boot with the full height in
   the spawn cell lane, landclass/city_mask as lossless WebP, 512 ground tiers only. Target ≤ 8 MB (≈1.3 s @50 Mbps).
3. **Progressive textures in the pack:** builder writes KTX2 mip tails into boot and upper mips into cell lanes;
   textures sharpen as you drive.
4. **Service worker serving pack paths** so `<img>`, `<audio>` and worker loads hit the pack on first visit too.
5. **Baked world snapshot:** run procedural world generation at build time and ship the result as binary entries;
   boot skips CPU generation (measure Apex init CPU first).
6. **Pipeline warm-up list in the trace:** compile the shaders the boot frame needs while bytes are still arriving.
7. **Game Studio publish:** automated playtest → trace → pack → budget gate → B2 upload → Bunny purge pointer.
   User games get identical treatment.

## Apex preload limits and validation (December 21)

The Apex region page opts in with `?stream=1`. Keep the inline script in sync with
`bootPrefetchScript('/games/apex/stream/stream.json', 8388608)` and the same `eagerBytes`
setting in region.ts. The limit stops at a complete entry. Keep small critical metadata
ahead of large entries in trace order. A same-build localStorage hint skips speculative
network preload. CacheStorage still verifies the bytes and misses go to the edge.

The December 21 dev trace with region and web textures produced a 176.4 MiB boot lane.
The first nine entries through height2.u16.dsgz take 7,594,187 bytes. Assets beyond the
8 MiB eager limit remain accessible on demand. A game can still ask for all of them at
startup. Measure actual bytes through first input, frame times, and GPU uploads on a cold
and warm browser before promoting this path. The strict gate still evaluates the full trace
and rejects this build before writing output. Backup files matching .before_* are excluded.

Apex allows 16 MiB of speculative decoded data in other lanes and pauses speculation
above an 18 ms rolling frame time. Data Saver sets the background allowance to zero.
These limits exclude demand requests and do not cap total residency. Use release() after
upload when CPU copies are no longer needed. Other games can set eagerBytes and
backgroundBytes independently. Both runtime limits default to unlimited for compatibility.

## Runtime scheduling and Apex verification

- `residentBytes` limits decoded file bytes held by StreamPack. Apex selects 32 MiB on phone-class user agents and 96 MiB otherwise. Least recently used entries are released first, with associated object URLs revoked. GPU allocations, live consumers, browser caches and network buffers are separate.
- `focus(x,z,timeMs)` projects movement by at most two seconds or one cell. Camera cuts and long gaps reset prediction. Foreground requests take priority over starting another speculative batch.
- `FrameUploads` spaces optional uploads, defers on slow frames and allows progress after 750 ms. A single texture upload can still exceed a frame budget. Inspect `regionViewer.frameStats().streamUploads` for submission time and `.stream` for retained bytes.
- On eligible streaming desktops, the terrain albedo progresses from 1376 to 4128 pixels wide. Ground arrays initialize separately before a paired uniform swap. This uses existing texture tiers and generated mipmaps. Selected car and cliff maps also stream compressed KTX2 levels.
- Desktop streaming builds terrain on a worker after the final tunnel carve, overlapping cliff surface preparation. The original yielding computation runs if the worker fails. Optional terrain snapshots are keyed to the graded height bytes and projection settings. Existing Strata towers use prebuilt geometry. Hero warm-up compiles the car against scene lighting without compiling every city object.

Run `node games/apex/tests/pjpkBrowser.mjs` with PJPK_APEX_DIR pointing to a local Apex pack. The Chromium fixture intercepts HTTP requests and serves real pack ranges, checks repeat CacheStorage hits, decodes both albedos and runs the worker on a small graded-grid fixture. Its timings include the test harness. It does not launch the full race or measure production CDN latency.

## Compressed levels, terrain bake and end-to-end profiling

For the streaming path, car and Cliff Raceway maps loaded by loadKtxOrPlain can display a small complete mip chain from the first 64 KiB of a KTX2 file. The loader reindexes UASTC/Zstd or ETC1S metadata, then joins the remaining range to the original prefix. The PNG/JPEG loader remains the final fallback. Range requests use the original KTX2 URL. These files do not need to be duplicated inside PJPK. A server that ignores Range delivers the complete asset in one response.

Run these commands from the repository root using a fresh build directory and the local PJPK pack. The profile uses Playwright Chromium at 1280 x 720, the mid preset, and the Iron Port Grand Circuit. It invokes startDrive from the viewer after a five-second wait, so timings include that wait. The benchmark stops with exit code 2 if the 20-second rAF sample falls below 59.5 FPS or p95 exceeds 18 ms. rAF is a browser callback measurement and does not certify unique presented frames.

```powershell
node node_modules/vite/bin/vite.js build --config games/apex/vite.config.mjs --outDir D:/plajah-tmp/temp/apex-benchmark
node games/apex/tests/pjpkMips.mjs
node games/apex/tests/pjpkRace.mjs D:/plajah-tmp/temp/apex-benchmark --bake
node games/apex/tests/pjpkRace.mjs D:/plajah-tmp/temp/apex-benchmark
```

PJPK_APEX_DIR overrides the local pack location. PJPK_GRID_DIR overrides D:/plajah-tmp/temp/pjpk-terrain. RENDERER=webgl2 and APEX_INTRO=off select the alternate backend and skip the broadcast. The bake captures the terrain worker's positions, UVs and normals after grading. Use ?stream=1&baked=1 for local snapshot playback. The worker verifies the snapshot checksum and falls back to the live grid if missing, stale, damaged or too slow. The 2,639,168-vertex snapshot takes about 46 MB compressed. Avoid putting that transfer in browser cold boot by default. Road grading, procedural scenery, traffic, and dynamic objects still run live.

### December 21 local validation

The production build ran against the 558-entry Apex pack in headless Chromium on Intel Arc integrated graphics. With WebGPU, terrain playback, broadcast and the automatic governor enabled, the viewer appeared at 50.48 seconds and GO at 166.08 seconds (including the harness's five-second hold). The following 20-second sample contained only eight rAF callbacks, about 0.40 FPS. The ending frame reported 162 draws, 3,585,277 triangles and the low tier. The largest recorded optional upload took 329 ms. Of 27 KTX previews, 14 had promoted by the last sample. The WebGPU depth copy error observed in an earlier reduced-resolution run did not recur. These are local measurements, not CDN estimates. The performance gate failed.

Keep streaming opt-in. The verified terrain snapshot does not skip road grading and procedural city construction. Remaining profiling needs to separate main-thread world generation, shader compilation and GPU execution. The small preload and the runtime pack residency cap do not bound those costs.

### December 21: where the menu's first minute goes (Claude)

Measured in installed Chrome with real WebGPU (NVIDIA), dev server with reload off (`apex-steady-test`, port 4335), so other
sessions' edits can't restart the page mid-run. Playwright's bundled Chromium can't make a WebGPU device on Windows (no
`dxil.dll`): use `channel: 'chrome'`. The bar reached 100% in 40–77 s depending on machine load.

Once the world is built, the menu is a locked 60 fps (p95 16.8 ms, no frame over 33 ms) and the orbit turns at 0.35
(one turn per ~2:50). The first ~60 s after the splash are not: the post-splash world queue runs builders that each hold
the main thread for seconds. Long tasks (>250 ms) after the splash, attributed with `apex-postboot:N` marks (set in
`waitQuiet`), return visit:

| Step | Long-task total | Longest |
|---|---|---|
| yards + everything after the queue | 16.5 s | 5.1 s |
| road verges | 10.7 s | 4.0 s |
| forest | 8.5 s | 6.8 s |
| town extras | 4.0 s | 1.6 s |
| harbor | 2.4 s | 1.5 s |
| civic | 1.3 s | 1.3 s |

Fixed in this pass:
- The menu orbit used `controls.update()` without dt, so it turned a fixed angle per frame and crawled when the menu paced
  frames; now `controls.update(dt)` at 0.35.
- The menu avatar picture: the build (garments, hair atlas, skin, ~10 s of main-thread work) ran on top of the menu and
  `toDataURL` blocked on its shader compile. Now compiled with `compileAsync` first, the PNG is cached in CacheStorage
  (`apex-avatar-stills`, keyed by model URL + saved look + version), and a first-time build waits for the world queue.
- `buildReferenceDressing` scanned every road segment per hedge spot; a per-road bounding-box skip gives the same result.

Next: slice verges, forest, yards and town extras into per-frame budgets (or bake them at build time, which also
removes them from cold start). Delivery is no longer the limit for Apex.

### December 21: post-splash builders sliced (Claude)

`region.ts` now runs the forest, the drive-surface grid, the verges and the yards clearance in time slices (`sliceSpent` /
`yieldSlice` / `filterSliced`). The budget follows the frame: work gets about the render's own time (6–50 ms; 3 ms
while driving). Results are unchanged: same filters, same order. The surface grid now gets the verges appended
instead of a full rebuild. The attract film waits for `postBootQueueDone`.

Measured (installed Chrome, NVIDIA, 90 s after the splash): menu 10–40 s at 10–18 fps, p95 133–283 ms (was 1–4 fps
with multi-second freezes). The queue reaches the verges at 27 s and the yards at 40 s (22 s / 34 s unsliced).
Left: the attract film's first frame (6–13 s in one task), the first-visit menu avatar build (7.4 s, once per look),
and the render loop's own ~100 ms/frame CPU while the world fills in.

### December 21: menu avatar pictures baked at build time (Claude)

`games/apex/tools/bakeAvatarStills.mjs` renders each roster avatar through the menu's own stage (`avatar-stills.html`,
dev only) and writes `public/games/apex/avatar-stills/<id>-<lookhash>.webp`: lossless, every visible pixel equal to
the render, 7 files, ~1 MB. The menu checks CacheStorage, then the baked file, then builds. A brand-new player's
picture now shows 0.5 s after the splash with no avatar build (it was a ~7 s main-thread build). Re-run the tool after
changing a model, the default look (`public/games/apex/avatar/player.json`) or `STILL_VERSION`. A stale file is never
shown, because the hash changes. Known issue: the Plajah avatar's menu pose is side-on with one arm out (the captured idle),
in the live menu too.

### December 21: shared Rust kernels, plajah-mesh (Claude)

`rust/plajah-mesh` builds to `playkit/mesh/plajah_mesh.wasm` (18.5 KB, committed; `npm run mesh:build`, `npm run test:mesh`).
`playkit/mesh/meshWasm.ts` loads it on import, and each kernel falls back to its TypeScript twin until it is ready. The first kernel
is garment smoothing (`garments.ts` smoothFields, most of an avatar's dressing time). On the driver's real race suit it went
1297 ms → 418 ms (3.1x, WebAssembly SIMD, sums held in registers), with bit-identical output: the rendered avatar matches pixel for
pixel. Next: hair atlas, head refine, then the world builders (shared with the World Compiler), and a worker so none of it
runs on the frame thread.

Defaults: the verified terrain snapshot is now on (`?baked=0` turns it off). Streaming stays opt-in until the pack is on Bunny,
because turning it on skips the loose-file boot prefetch.

### Platform rule: Rust kernels are the default for every Plajah game (Kenne, December 21)

Heavy number-crunching (geometry builders, smoothing, placement, grids, mesh merges) goes into `rust/plajah-mesh` and is
reached through playkit (`playkit/mesh/meshWasm.ts`, exported from `playkit/index.ts`), never per game. A game gets it by
using playkit's builders: Apex and Era Clash already do through the avatar wardrobe. Game Studio and user games get the same
module. Every kernel keeps a TypeScript twin as fallback and must stay bit-identical to it (`npm run test:mesh`). Rendering and
shader building stay in three.js.

### December 21: pack live on Bunny (Claude)

Hosting:
- Private B2 bucket `plajah-games`, reached through Bunny pull zone `plajahgames` (id 7244612).
- The pull zone's origin uses the path style, `https://s3.us-east-005.backblazeb2.com/plajah-games`. Bunny's S3 signing failed with the virtual-host style.
- S3 authentication uses the read-only key `bunny-games-cdn`.
- CORS covers pjpk, json, gz, ktx2, wasm and bin.

Uploads: `scripts/games/uploadStreamPack.ts` sends the pack first and the pointer last, using the `GAMES_STORE_*` settings in `.env.local`.

Live now:
- pack `c3b61ccc` (412 files, 210 MB);
- the terrain snapshot.

Bunny returns exact byte ranges (spot-checked against the local file) and adds no compression.

Apex reads from Bunny everywhere except localhost. On localhost, `?streamcdn=1` forces Bunny.

Cold load from Bunny, home connection, loaded machine:
- **Streaming:** menu at 236 s, 183 MB downloaded, 0 failures.
- **Loose files from localhost:** menu at 150 s, 286 MB.

That comparison isn't fair, because localhost files never touch the network. It shows the path works and downloads 36% less, not that it's faster. Streaming stays opt-in until it's measured against the live site's loose files over the same network.
