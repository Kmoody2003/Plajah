# Plajah XR: VR and mixed reality for Plajah Games

Plan and build brief, 2026-12-27. Asked for by Kenne. Written by Claude, to be built by Antigravity. Nothing here is built yet.

**Goal:** Plajah games feel native in a headset: tracked head and hands, menus you touch and grab, a steady frame rate, and mixed reality
that uses the player's own room. Meta Quest and Android XR come first. Games come first, together with the headset UI they need. **Apex is the first VR game.**

## 1. Decisions

| Question | Decision | Why |
|---|---|---|
| How it reaches headsets | WebXR in the headset's browser. Store packages come later (stage 6). | One build covers both platforms, and our games already run on the web. |
| Where the toolset lives | `playkit/xr/`, usable by any game | Apex proves it, then other games use it. |
| Apex in VR | **Its own page and its own light world**, not `region.html` with a VR button | See 1.1. |
| First experience | Driver's seat, hot lap, **Vintner's Vale Circuit** | A fixed cabin around you is the most comfortable way to move fast in VR. The track is 4.7 km, wide and forgiving, and it isn't in the city. |
| Renderer | three's `WebGPURenderer` with TSL materials, on WebGPU where the headset allows it and on its WebGL2 backend elsewhere | See 1.2. One set of materials for both. |
| three.js version | **0.188.0 for the VR page only**, installed under the alias `three-xr`. The rest of the repo stays on 0.184. | 0.184 refuses headset sessions on WebGPU. Many `playkit/render` files patch 0.184's internals, so a repo-wide upgrade is a separate job. |
| Mixed reality for Apex | The race as a model on your table, and a car at real size in your room (stage 5) | Mixed reality needs small scenes, which also suits the hardware. |

### 1.1 Why Apex gets its own VR page

- A headset draws every frame twice at high resolution. Meta's figures for standalone headsets are in the low hundreds of draw calls. The full Apex
  world is far above that.
- `region.ts` is 16,991 lines and its `frame()` returns early in many states (map open, menus, titles, films, uploads). In a headset a
  skipped frame is a visible freeze that makes people ill.
- In an immersive session the page's own `requestAnimationFrame` can stop. The loop has to be the session's.
- Other people are editing `region.ts` now, and it has uncommitted work. A separate page can be built without touching it.

The VR page reuses Apex's car, cockpit, driving model, course data and audio. It leaves out the open world.

### 1.2 What the headsets support (checked 2026-12-27)

| | Meta Quest Browser | Chrome on Android XR |
|---|---|---|
| WebXR on WebGL2 | Yes | Yes |
| WebXR on WebGPU (`XRGPUBinding`) | From version 156, 13 November 2026, no flags. Foveation on this route is still marked experimental. | **Not confirmed.** Google's page doesn't mention it. Treat it as absent and detect it. |
| Input | Controllers and hands | **Hands are the default.** Controllers can't be assumed. |
| Mixed reality | `immersive-ar` | `immersive-ar`, hit test, anchors, depth, light estimation |

So:
- pick the backend once, at start-up, by testing for `XRGPUBinding`. Never test the user agent string;
- the WebGL2 route is a full route, not an emergency one: Android XR probably depends on it;
- everything must work with **hands only**.

Three facts from the 0.188 source:
- a WebGPU session must be requested with the `webgpu` feature, or `setSession` throws;
- `examples/jsm/webxr/WebGLXRFallback.js` swaps renderers when the session starts. We choose earlier, because a swap rebuilds every shader;
- r184's `XRManager` throws on a WebGPU backend, which is why the version matters.

Sources: [Android XR web](https://developer.android.com/develop/xr/web) ·
[Quest Browser release notes](https://developers.meta.com/horizon/documentation/web/browser-release-notes/) ·
[three.js releases](https://github.com/mrdoob/three.js/releases) ·
[xrblocks PR 741](https://github.com/google/xrblocks/pull/741) ·
[Meta WebXR performance](https://developers.meta.com/horizon/documentation/web/webxr-perf-bp/) ·
[Meta WebXR frame rates](https://developers.meta.com/horizon/documentation/web/webxr-frames/)

## 2. The frame budget

Starting numbers, on Kenne's Quest 3S. Android XR is measured when a device is available.

| | Budget |
|---|---|
| Frame rate | 72 Hz held (13.9 ms). 90 Hz (11.1 ms) is a later goal. |
| Our CPU work per frame | 7 ms or less |
| Draws submitted per frame, **both eyes counted** | 200 or fewer |
| Triangles per frame, both eyes counted | 750,000 or fewer |
| Textures in memory | 400 MB or less, compressed (KTX2) |
| Shader builds while driving | None. Everything is built behind the loading room. |
| First load to seated in the car | 20 s or less on home Wi-Fi |

- **No post-processing chain.** Anti-aliasing is 4x MSAA. Check whether tone mapping makes three draw through an extra full-size target. If it does,
  put the tone curve in the material output.
- **Baked light.** One sun, one small shadow map for the player's car, and baked shade for the world. No screen-space effects.
- **When frames run long:** raise foveation, then lower the render scale to 0.8 at the least, then shorten the draw distance. Resolution can only change
  between sessions, so choose it before entering.
- **Never lower the frame rate silently.** Record it (section 6).

## 3. The toolset: `playkit/xr/`

Small files with typed interfaces. No game imports inside it.

| File | What it does |
|---|---|
| `support.ts` | `xrSupport()` returns `{ vr, ar, gpuBinding, hands }`. Fails quietly on browsers without WebXR. |
| `renderer.ts` | `createXrRenderer()` picks the backend, sets `xr.enabled`, MSAA, foveation and render scale. On WebGL2 it asks for multiview. |
| `session.ts` | Enter, exit, pause and resume. Requests `local-floor`, and hands, layers, anchors, hit test and depth as **optional** features. Adds `webgpu` only on that backend. Owns the frame loop through `renderer.setAnimationLoop`. |
| `rig.ts` | The player rig: seated, standing and tabletop. `recenter()` puts the player's real head at a named seat point, using position and heading only, never tilt. |
| `input.ts` | One frame of input from controllers, hands or a gamepad: aim ray, grip pose, pinch strength, trigger, stick, buttons. The active device can change at any moment. |
| `hands.ts` | Draws hands and controllers, and tracks grab, pinch and poke with separate on and off thresholds so they don't flicker. |
| `haptics.ts` | Pulses with a strength and length. Does nothing where unsupported. |
| `comfort.ts` | Vignette, snap turn, horizon hold, seated height, and left-handed mode. Saved per player. |
| `audio.ts` | Moves the Web Audio listener with the head every frame. |
| `anchors.ts` | Surfaces and anchors for mixed reality, with a manual "place it here" fallback. |
| `metrics.ts` | Frame times, missed frames, draws and triangles, plus a small readout in the headset (`?xrstats=1`). |
| `ui/` | The headset interface, section 4. |
| `emulate.ts` | Development only: loads `iwer` with `?xremu=quest3`. It must not be in the production build. |

`services/ora/stillness/xrSession.ts` already runs a small WebXR session for Stillness. Read it for its comfort rules. Don't change it.

Don't export `playkit/xr` from `playkit/index.ts`. Games import it by path, so flat games never load it.

### Rules for every XR game

1. **The head camera belongs to the player.** No shake, no field-of-view kick, no forced turn, no cut without a fade to black.
2. **Draw every frame.** Loading, paused and menu states still draw a head-tracked room.
3. When the session is `visible-blurred` or `hidden`, pause the game, mute, and hide the hands.
4. Taking the headset off and putting it back on resumes cleanly.
5. One metre is one unit, and real heights are real.
6. Everything works seated, with one hand, and with hands only.
7. The room camera, room shape and hand data stay on the device. They are never recorded, logged or sent.

## 4. The headset UI: `playkit/xr/ui/`

HTML can't be relied on inside an immersive session, so this is our own panel kit, drawn in the scene in Plajah's design language (`docs/PLAJAH_DESIGN_SYSTEM.md`).

**Parts:** panel (flat or gently curved), button, toggle, slider, list with scroll, tabs, card with a picture, toast, confirm, and a wrist menu.

**How it is drawn:** each panel is one canvas texture on one mesh, redrawn only when something changes, so a panel costs one draw. On devices with composition layers,
text panels can move to a quad layer for sharper text. That is an optional improvement, not a requirement.

**Three ways to use every control:**
- **Point:** a ray from the controller or hand, with trigger or pinch.
- **Touch:** press it with a fingertip when it's within reach.
- **Pad:** a gamepad moves a focus ring, as Apex's menus do now.

**Starting sizes, to be tuned on a real headset** (at 1 m, scale with distance):

| | Size |
|---|---|
| Body text height | 22 mm or more |
| Button | 60 mm or more, with 12 mm gaps |
| Fingertip button in reach | 30 mm or more |
| Panel distance | 1.2 to 2 m, a little below eye level |
| Contrast | At least 4.5:1, over any passthrough background |

**Behaviour:**
- Panels stay where they are put. They never stick to the face. If the player turns away for more than 2 s, the panel eases round to them.
- Hover, press and release each have a sound, a colour change and a haptic tick.
- The keyboard is the headset's own, and it's avoided where a list or voice will do.
- In the car, the menu is the car's own dash screen, with a panel only for things that don't fit there.

**The lobby:** a quiet Plajah room with a floor, a horizon and one light, where the player picks the game, the seat and the comfort settings. It is also the loading room.
In mixed reality the player's own room takes its place.

## 5. Apex VR

### 5.1 Files

```
games/apex/vr.html                the page
games/apex/vite.xr.config.mjs     its own dev server and build
games/apex/src/xr/main.ts         start-up and the loop
games/apex/src/xr/course.ts       loads the course pack, ground height and surface queries
games/apex/src/xr/seat.ts         eye point, cabin, wheel in the hands
games/apex/src/xr/drive.ts        input to CarInput, physics step
games/apex/src/xr/sound.ts        engine, tyres, wind
games/apex/src/xr/menu.ts         lobby, dash screen, results
games/apex/src/xr/table.ts        stage 5
games/apex/tools/xr/bakeCourse.mjs   makes the course pack
games/apex/tests/xr/*.test.ts
```

- **Dev server:** port 4350, strict. Check it's free first.
- **Build output:** `public/games/apex/vr/`. It must never empty or write to `public/games/apex/play/`.
- **Aliases:** in this config only, send `three`, `three/webgpu`, `three/tsl`, `three/addons/*` and `three/examples/jsm/*` to `three-xr`. A test must prove the built page contains
  exactly one three.js, revision 188.

### 5.2 What to reuse

| Need | Use | Note |
|---|---|---|
| Driving | `stepCarDynamics` in `vehicleDynamics.ts`, `createCarState` in `physics.ts` | They take ground height, surface and colliders as arguments, so they don't need `region.ts`. |
| Car and cabin | `loadScanCarById` in `scancar.ts`; the cockpit is at `car.userData.kit.cockpit` | `region.ts:9864` shows how the cockpit is set up. `Cockpit` in `carKit.ts` has `steeringWheel` and `update()`. |
| Dials and dash screen | `drawClusterCanvas`, `drawInfotainmentCanvas` in `cockpitInfotainment.ts` | Limit redraws: dials 20 times a second, screen 5. |
| Driver's eye | `[0.4, 1.1, -0.36]` in the car's frame, `region.ts:13774` | The car faces +z and a camera looks down -z, so turn the rig 180°. |
| Course | `public/games/apex/region/track_roads.json`, `Vintner's Vale Circuit`: `xz`, `y`, `bank`, `half` | `docs/apex-elohim/dedicated-tracks.md` describes the place. |
| Engine sound | `inCarEngineAudio.ts` | |
| Rumble | `roadHaptics.ts` | Send it to the hand holding the wheel. |
| Laps | `raceLaps.ts` | |
| Rivals (stage 4) | `racingAI.ts` | |

**Traps:**
- `WebGPURenderer` ignores `onBeforeCompile` and GLSL `ShaderMaterial`, on both backends. The cars have TSL versions that need the context from `initRegionTslContext` in
  `tsl/webgpuRuntime.ts`. Start it before loading a car.
- Several `playkit/render` files patch r184's private parts (`fastBindings`, `settledDraws`, `uniformArena`, `asyncPipelines`, `backgroundCompile`, `shaderShare`,
  `sharedInstancing`, `renderBundles`, `steadyShadowKeys`). **Don't install any of them on the VR page.**
- `scancar.ts` chooses its lighter car build from `window.perfTier` (line 1633). Set that before loading a car, and count the car's draws and triangles before building anything round it.
- Don't use the shake or the field-of-view changes from `speedFeel.ts`. Speed comes from the road, sound, wind and near objects.

### 5.3 The course pack

`bakeCourse.mjs` runs in Node, reads the region files and writes `public/games/apex/vr/courses/vintners-vale/`:
- the road ribbon with its banking, kerbs, shoulders and lines, cut into chunks of about 200 m;
- the ground near the road in detail, and the hills beyond as one light mesh;
- walls, rails, vines, trees and estate buildings, merged or instanced by material. Far trees are cards;
- baked shade in vertex colours or one lightmap;
- a height and surface grid for the physics, matching the drawn road to within 1 cm.

It must be repeatable: the same input gives the same bytes. It reads the region files and never changes them. No Blender and no local AI batch jobs.

### 5.4 In the seat

- **Cabin:** fixed to the car, with the player's head free inside it. The rig follows the car's position and heading fully. Pitch and roll are softened by default, with a
  "full motion" switch.
- **Near plane** 0.1 m, so the wheel and door don't clip. Check the far hills for depth flicker.
- **Seat fit:** hold a button or a pinch for one second to recentre. Offer it at the start of every session.
- **Leaning out:** when the head passes through the door or roof, fade to black. Don't push the head back.
- **Mirrors:** one centre mirror, small, redrawn every other frame at most. Drop it if the budget needs it.
- **Vignette:** off, light or strong. It is light by default, and it grows with turning, not with speed.

**Driving input**

| Device | Steering | Throttle and brake | Other |
|---|---|---|---|
| Controllers | Hold the wheel with either or both grips and turn it. Stick steering is a choice. | Right trigger, left trigger | A handbrake, B look at the menu, press the stick to recentre |
| Hands only | Close a hand round the wheel and turn it | Automatic throttle that eases for corners. Left pinch brakes. A manual choice uses right pinch for throttle. | Touch the dash screen |
| Gamepad | Left stick | Triggers | As in Apex now |

Letting go of the wheel lets it return to centre. Losing hand tracking for less than 0.3 s holds the last value. Longer than that, ease off the throttle and centre the wheel.

## 6. Stages and gates

Build in order. **Stop at the end of each stage, write the handback, and wait for Kenne.** A stage is done only when its gate is met. Emulator results never pass a gate marked "headset".

**Stage 0: proof of the route**
- Add `three-xr` and `iwer`, the config, the page, `support.ts`, `renderer.ts`, `session.ts`, `metrics.ts` and `emulate.ts`.
- A plain room with a floor and 100 instanced boxes.
- *Gate:* enters and leaves a session ten times in the emulator with no errors. In a headset: the backend in use is shown on a panel, and 72 Hz holds. Quest is tested on both WebGPU and WebGL2 (`?backend=webgl`).

**Stage 1: hands, controllers and the UI kit**
- `input.ts`, `hands.ts`, `rig.ts`, `haptics.ts`, `comfort.ts` and `ui/`, shown in the lobby room.
- *Gate, headset:* Kenne can work every control by pointing, by touching and with hands only. Text is easy to read. **Kenne approves the look and feel.**

**Stage 2: sit in the car**
- The car and cabin, live dials, a wheel you can hold and turn, dash menu, parked on a plain floor.
- *Gate, headset:* the scale feels right, the hands meet the wheel, nothing clips, and it is within budget.

**Stage 3: drive Vintner's Vale**
- Course pack, driving, sound, haptics, comfort settings, lap times.
- *Gate, headset:* three laps with under 1% missed frames, no shader builds while driving, no falls through the road, and **Kenne drives for 15 minutes without discomfort.**

**Stage 4: a race**
- Up to five rivals as light car models, grid, countdown, results, and a time-trial ghost.
- *Gate, headset:* the same frame numbers with every car in view at the first corner.

**Stage 5: mixed reality**
- **Table:** the circuit about 1.2 m across on the player's real table, with a race running, walked around and grabbed to turn or scale.
- **Garage:** a car at real size on the floor, with doors that open and a seat to sit in.
- *Gate, headset:* it stays put as the player walks round it, and works when the headset gives no surfaces.

**Stage 6: getting it to players**
- An "Enter VR" button on Apex's page, shown only when a headset can use it. The link opens the VR page on its own, not inside a frame.
- Meta Horizon Store package, which needs a signed package and Digital Asset Links. The Android XR store route still has to be researched.
- **Publishing, store accounts and deploys are Kenne's decisions.**

**After Apex:** Pool in mixed reality is the natural second game, with a full-size table in the player's room. After that, the Blue Lantern rooms, Opus and the Parlor games.

## 7. Testing

- **Unit tests** (`tsx --test`): recentre maths, wheel angle from one and two hands (including passing a full turn), pinch thresholds, input switching, panel hit testing, course height against the
  ribbon, and one three.js in the build.
- **Emulator** (`?xremu=quest3`): sessions, input and UI. It only stands in for the browser's XR interface: it says nothing about speed, and shouldn't be counted as a test of the WebGPU route.
- **Quest Link on this PC:** Meta's runtime is installed here, so desktop Chrome can be tried for quick looks. It uses the PC's graphics card, so its frame rate doesn't count.
- **Real Quest by USB:** `adb reverse tcp:4350 tcp:4350`, then open `http://localhost:4350/vr.html` in the headset. WebXR needs a secure page and localhost counts as one. `adb.exe` is in
  `C:/Users/Kenne/AppData/Local/Android/Sdk/platform-tools/`.
- **Android XR:** the Android Studio emulator for behaviour, a real device for speed. If there is no device, the handback says "Android XR not tested on hardware".
- **Every number in a handback** names the device, browser version, backend and page address.

## 8. Rules for the builder

**You own, and may create or edit:** `playkit/xr/**`, `games/apex/src/xr/**`, `games/apex/vr.html`, `games/apex/vite.xr.config.mjs`, `games/apex/tools/xr/**`, `games/apex/tests/xr/**`,
`public/games/apex/vr/**`, and the handback file `games/apex/HANDBACK-XR.md`.

**The one shared edit you may make:** add `three-xr` (`npm:three@0.188.0`) and `iwer` (development only) to `package.json` and `package-lock.json`. Both files already hold someone else's uncommitted changes, so check
the diff before and after, and add only these entries. Stop if npm wants to change any other version.

**Everything else is read-only,** including `region.ts`, `scancar.ts`, `carKit.ts`, `playkit/render/**` and `vite.config.mjs`. If you need a change there, write it in the handback under "Requests", with the
file, the line and the reason. Claude makes it.

**Known requests, for Claude at stage 6** (the two `allow` lists were done 2026-12-28, the button was not): add `xr-spatial-tracking` to the `allow` list in `components/games/IframeGameFrame.tsx:149` and `components/GamePlayerView.tsx:73`, and add the "Enter VR" button.

- No commits, pushes, stashes, resets, checkouts or merges. A push to `master` goes live.
- Never copy with `/MIR`, and never delete through a linked `node_modules`.
- Temporary files go in `D:/plajah-tmp/xr/`. Check free space first.
- No repo-wide TypeScript check. Use a small `tsconfig` for the XR files.
- Stop only processes you started.
- Say plainly what wasn't tested. Never report a frame rate from the emulator or a desktop as a headset result.

**Handback after each stage,** in `games/apex/HANDBACK-XR.md`: what works, the gate results with device details, what wasn't tested, requests, and what Kenne should look at.

## 9. Open questions for Kenne

1. **Answered 2026-12-27:** Kenne has a Quest 3S (confirmed over USB), so every "headset" gate runs on that. The 3S has lower-resolution
   screens. There is no Android XR device, so that route is checked in the emulator and marked "not tested on hardware" until one is available.
2. Which car should be first? Unless told otherwise, use Apex's default player car.

## 10. Prompt to paste into Antigravity

```
Build Plajah XR, stage 0 only. Read docs/PLAJAH_XR.md in full first: it is the plan, the file list and the rules.
This job replaces the Chora assignment in GEMINI.md for this session.
Work in C:/Users/Kenne/plajah on the current branch. Edit only the files section 8 says you own.
Don't commit or push. Finish stage 0, test it against its gate, write games/apex/HANDBACK-XR.md, then stop and wait for me.
The test headset is my Quest 3S, connected by USB. If a headset is needed and it isn't connected, say so in the handback instead of claiming the gate.
```

## 11. Every Playkit game is VR native (Kenne, 2026-12-27)

The rule: a Playkit game run on a VR device **is** the VR version. VR is a default output of Playkit, not a port. Apex proves it first.

A game is ready when, on a headset:

- it opens in the browser window and can be played there, on the same page as on a phone;
- one button enters immersive mode, through `playkit/xr/` (Apex uses its light page, section 1.1);
- its world gives the focus field a detail level per object (below), and keeps the rules in section 3.

### Focus rendering

`playkit/xr/focus.ts` (`XrFocusField`, tested, **not yet connected to a game**). Things in the middle 22 degrees are at full detail. Detail falls to half
by 52 degrees and to 0.3 behind you. Anything within 8 m stays full, a turn of the head is anticipated by 90 ms, and detail is held 0.7 s so it does not flicker.
It works beside fixed foveation (`tuner.ts`), which softens pixels at the lens edge: this one saves geometry and draws.
The Quest 3S has no eye tracking, so focus follows the head there. Next step, in `playkit/xr/` and `games/apex/src/xr/` (Antigravity's files): call `update` once a frame with the head pose,
and use `detail(key, ...)` when choosing a model's level.

## 12. Qualcomm chips: Android, mobile browsers, Android XR, Quest

Measured on Kenne's Quest 3S (Adreno 740 class, 7.9 GB shared memory, Meta browser, WebGL2), full Apex in the browser window, Ironport circuit. The test
drove its own frames, because the headset was not being worn, so these are work per frame, **not** smoothness seen in the headset.

| | Before | After |
|---|---|---|
| Race start | tab killed for memory, or frozen on the show | film, driver show, countdown, GO, then racing with five rivals |
| Frame's draw step, on the grid | 70 ms | about 25 ms |
| of which the city | 42 ms, 335 batches | about 3 ms, 102 batches, few in view |
| Frames per second, on the grid | about 10 | about 20 |
| Frames per second, racing at 150-230 km/h | never got there | 15-17 as tested; about 23 by the work done (34 ms drawing, 8-9 ms other). To be measured again |
| Graphics memory in use while racing | - | about 2.9 GB, with 0.4 GB of the headset free: still tight |

**Correction, 2026-12-28:** the test's own timer added about 13 ms of idle time to every frame, before and after alike, so all the frames-per-second figures here are too low.
The milliseconds are right. The graphics chip has not been shown to be the limit.

What was wrong, and the rule each one leaves for Playkit:

1. **A WebGPU-only material on WebGL throws and ends the frame loop.** Ask which renderer is running, never what the browser could run. `webglMaterialGuard.ts` keeps the loop alive.
2. **Lean budgets asked for WebGPU**, so the headset loaded the desktop's 12-car grid. Budgets follow the device (`leanDevice()`).
3. **The same picture uploaded up to four times, at 2048 px, uncompressed.** `leanTextures.ts` shares and reduces it.
4. **Hundreds of materials that differ only in their pictures.** `surfaceArrayBatch.ts` makes the pictures layers of one texture: same pixels, a few draws.
   Memory is taken eight layers at a time, and a metalness picture on a material with no metalness is not counted: that saved about 550 MB.
   This is how looks stay close to desktop: spend less on *changing* materials, not on the materials.
5. **Small uploads in the middle of a frame** (about 350 of them) are slow on tiled chips. Upload only when something changed.
6. **Rhea's figure is about 1 GB of graphics memory.** On headsets she is heard, not seen, and the course films play (Kenne, 2026-12-27). `?anchor=1` builds her.

7. **Animated figures trailed behind on frames without shadows** (a three.js r184 quirk, WebGL only): the driver hung behind the car. `keepSkinsFresh()` in
   `webglMaterialGuard.ts`; every Playkit WebGL game that skips shadow frames should call it.
8. **The wet-road code was put on a plain-colour tunnel road**, which then failed to draw on WebGL. It now skips materials without lighting.

While racing, no single part of the scene is the cost: leaving out the rival cars saves about 7 ms of drawing, and every other group 4 ms or less.

### Second pass, 2026-12-28 (72 Hz test timer, headset still not worn)

| Racing at Ironport | Start of this pass | Now |
|---|---|---|
| First 14 s after GO | 20.5 fps, about 20 stalls of 0.1-0.7 s | 24.6 fps, 3 stalls, the worst 0.34 s |
| After that | 24 fps with live reflections off; up to 5.4 s freezes with them on | about 26 fps (25.6-27.1), a few stalls of 0.1-0.2 s |
| First tunnel | 5 s freeze | gone |
| Graphics memory | 2.8 GB | 2.9 GB |

**The processor is the limit, not the graphics chip**: a picture cut down to 8 x 8 pixels was no faster. Lower resolution or focus rendering will not raise this
frame rate by itself; fewer draws and less work per frame will. That changes once immersive mode draws two eyes at full size.

What this pass found, and the rule each one leaves for Playkit:

1. **Quest's browser cannot build shaders in the background** (no `KHR_parallel_shader_compile`); each takes 0.03-0.3 s. `playkit/render/warmShaders.ts` builds them
   one at a time behind the film and the grid. Shadow shaders are not covered yet: they are three of the last five built while racing.
2. **three.js builds the number of lights into every lit shader.** Switching the lamp pool on at the first tunnel rebuilt about 28 shaders. `steadyPool` in `webglLighting.ts` keeps it on, dark.
3. **An instanced mesh that gets its colours late changes shader.** Give it `instanceColor` when it is made (`ezforest.ts`).
4. **Live car reflections** rebuilt every car shader in the race. Off on phones and headsets; `?liveprobe=1` brings them back.
5. **Reading pixels back stalls the frame.** `blackGuard.ts` now collects them later.
6. **Repeated identical audio settings cost time.** `playkit/audio/leanParams.ts` drops about 40 % of the calls.
7. **The driver behind the glass was 49 draws.** From the chase cameras on phones and headsets the inner hair layers, eyes, collar, soles and watch are left out (`figureFar`).

### Third pass, 2026-12-28 (same test: 72 Hz timer, headset not worn)

About 30 fps once racing (28.5-30.4 across runs, second lap 30.4 before the city was made to show further). The first 14 s after GO still vary, 21-24 fps, with three shaders built late.

1. **Four wheels, about 4 draws a car instead of 28** (`playkit/render/rigidSkin.ts`, `joinWheels` in `carFold.ts`).
2. **Too small or too far is not drawn, and hidden things sit out the matrix walk** (`playkit/render/leanWorld.ts`): the walk went from 3.9 to 1.5 ms a frame. `?leanworld=0` compares.
3. **Tunnel trim merged** (`jeffersonTunnel.ts`, every device) and the map line skips points under 2 px apart (`racingHud.ts`, every device).
4. **Glass towers had no walls.** `surfaceArrayBatch.ts` assumed 4-byte indices; a batch under 65,536 vertices has 2-byte ones, so its glass drew from the wrong place. The "floating slabs" were their floors and roofs.
5. **Ground through the road, buried barriers (found by Kenne).** Terrain tiles are 2,880 m wide on the headset and went coarse 1,200 m from their centre, so near a corner the coarse ground
   was drawn under the car, up to 1.27 m above the road edge. `terrainLodDistances` (`enginePerf.ts`) keeps a tile at full detail until the camera is clear of its corners. Desktop's high setting had the same flaw.
   **Rule: a detail distance measured to a tile's centre must be larger than the tile's own radius.**
6. **Buildings popping in.** The batched city shows from 28 times its radius up to 900 m (was 14 times, 480 m): `leanCity` in `region.ts`, about 1-2 ms a frame. Not fixed for everything: roofs, rail
   and roadside pieces still have their own shorter limits.

Next, in order: the towers and roadside pieces (about 70 draws each); the player's car (about 34); rail scenery; the HUD map
(about 4 %); shadow shaders in the warm-up; one 0.17 s stall that comes back while racing, cause not found; compressed textures for memory.

Targets: **36 fps, then 72, in the browser window; 72 held in immersive mode.** For comparison, a review of the Quest 2 port of GRID Legends gives about 1080 x 1188 per eye
([UploadVR](https://uploadvr.com/grid-legends-meta-quest-2-review/)). No published Quest 3S figures were found for racing games, and no Android XR racer was found.

Local install: not started. It is the same web build in an Android package, so these fixes carry over.

### Controllers, 2026-12-28

Cause: on Quest 3S the browser gives a page no controllers (`navigator.getGamepads()` was all empty). Triggers and sticks only point and scroll there. They are readable inside a VR session, and the race ran in the page.

Now START on a headset opens a VR session with the game on a big screen (3.2 m wide, 2.2 m away): `playkit/xr/bigScreen.ts`. The game draws exactly what it drew before, once; the finished picture is copied to a layer the headset's system shows, with the page's HUD (`hudMirror.ts`) and the course film on layers of their own. Any Playkit WebGL2 game can use it. `?bigscreen=0` stays in the page. Leaving pauses the race and shows PLAY WITH CONTROLLERS.

| Control | Racing | Menus and replay |
|---|---|---|
| Right trigger / left trigger | go / brake, then reverse | |
| Left stick / right stick | steer / look | move / |
| Right grip / left grip | handbrake / look back | next / previous |
| A / B | action (get out or in) / camera | yes / back |
| X / Y | reset to track / replay | |
| Left menu button | pause menu | closes it; settings on the map |
| Left stick press / right stick press | next radio station / centre view and screen | |

Map: `playkit/xr/racePad.ts`, tests in `games/apex/tests/xr/racePad.test.ts`. For Antigravity: `regionXrBridge.ts` gained only `pad()`; its own modes keep their older map, which should move to `racePad`.

Checked on the PC with a stand-in session. Still to check on the headset: that the session opens, the picture's size and sharpness, and its cost.

### Immersive mode, 2026-12-28

The real game (`region.html`), not the light VR page. When the page opens on a headset the player picks **IMMERSIVE** or **FLAT SCREEN**; the choice is remembered.
`?immersive=0` leaves it out, `?xrscale=0.4..1` sets the picture size (0.8 when not given).

| Part | File | What it does |
|---|---|---|
| Both eyes in one pass | `playkit/xr/eyes.ts` | OVR_multiview2 for three's WebGLRenderer. One line added at the end of each vertex shader moves the point from the middle of the head into each eye, so no material has to change. The eye picture has its own colour space name, which is what makes three keep separate shaders for it. |
| The mode itself | `playkit/xr/immersive.ts` | Session, head, floor map, controllers, films. `putOn` / `takeOff` lend the game's camera to the head for culling and drawing. |
| Floating menus | `playkit/xr/floatingPage.ts`, `pagePainter.ts` | Every visible part of the page becomes its own panel (a headset layer, so text stays sharp). Point and pull the trigger to press. `data-xr="skip"` keeps an element out. |
| Page frames | `playkit/xr/pageFrames.ts` | One place that hands `requestAnimationFrame` to the session; the flat big screen uses it too. |

- **Map:** the live 3D region at 1:1500 or closer, on the floor. The course in hand slides to the player's feet. Right stick turns and zooms it.
- **Race:** the picked camera view with a free head; pitch is a quarter of the car's and roll is off, so the horizon stays level.
- **Rules learned:** no GL timer query may run while drawing for both eyes (every draw is refused); the sun's shadow picture must exist before the first lit draw.
- **180, 360 and 3D movie** were upside down in `viewModes.ts`: 360 looked up the opposite direction, the other two read the game's own picture bottom row first. Measured with a red sky and blue ground on WebGPU and WebGL; now upright.
- Checked on the PC with a stand-in headset (map, briefing, START, drive, brake, pause, resume, replay, leave).
- Course films play on a big screen in a dark room. The fly-down to the grid and the countdown camera cuts are off in immersive: the player stands behind the car from START to GO.
- Not yet run on the real Quest: speed, memory, sharpness, controllers. Stalls after GO are still open.

#### After Kenne's first try on the Quest, 2026-12-28

Reported: works, close to the real game; black then the city on a head turn, odd textures loading in, no way to pause, menus lost out of view.

- **The left menu button opens and closes the pause menu** (always the left controller's last button: 7 of 8 in Meta's published profile, 12 of 13 on a Quest 3S today, where 7 is a finger sensor that paused races by itself until 2026-12-28; where a browser does not pass it on, the left stick press does it). The hint in the race says so, large; the whole list shows while the car stands.
- **Menus follow the head** (`menuTurn` in `floatingPage.ts`): looking past the edge brings the whole menu round; looking down at the map keeps it at the top of the view.
- **`playkit/render/firstSight.ts`** sends what is out of view to the graphics chip ahead of time. First 120 degree turn at Ironport on the PC: 185 buffers, 1,018 ms before; 5 buffers, 12 ms after.
- **City culling** runs over three frames: it now gets a wider view, turned to where the head is going (`XrImmersive.soon`).
- **Surround layer** under the eye picture with the sky's colours, for the edge that shows when the head outruns the pictures. Whether it shows there has to be seen on the headset.
- **Shared wall pictures** (`surfaceArrayBatch.ts`) go up one layer a frame in a race; a larger set takes over only when complete, a building shows only with its pictures. Before: about 700 uploads in one frame, 2.5 s, some seconds after GO.
- With the opening show on, 1 shader was still built after GO on the PC (trees at the roadside, 0.76 s); with `intro=off` 23 were, so measure stalls with the show on.

#### Second try on the Quest, 2026-12-28

Reported: no more black; but trees, cars and buildings flickered with some ghosting, the pause menu's sub-menus crashed the game, choosing a course started the race.

- **The crash was memory.** Android's exit record: the browser's graphics process killed at 2.9 GB. Counted in the page at Ironport: 1,427 MB of pictures and shapes, about 150 MB of it from sending ahead. Now 1,110-1,190 MB: sending ahead stops at 110 MB, counts pictures too, and leaves out small far things; relief and gloss maps are 512 px on a headset.
- **Flicker: not reproduced on the PC**, neither standing, driving nor turning the head (objects per frame counted, instance counts compared). Three device-only suspects were removed: memory at its limit; pictures sent in the middle of the eye pass (now before it, `initTexture`); see-through alpha in the eye picture over the new sky layer (`Eyes.end` seals it). `?ahead=0` and `?sky=0` turn the two new steps off, to tell them apart on the headset.
- **One press counted twice** (`inputs.ts`): the frame and the 8 ms poller each read the same A, so A on a course also pressed START. Any pad on a slow frame had it.
- **Map:** the chosen place comes to the floor in front of the player (`mapFor`, `mapFace`); not pointing at a menu, left stick moves over the map, right stick turns and zooms.
- Tree cards planted during the race get their shader built beforehand (`tree-card-sample`).

## 2026-12-28 (evening): stalls, black starts, menus, 3D window

What stopped the game on a Quest 3S, and what was done:

- **Never ask WebGL a question in the frame.** `Eyes` asked each new shader for its block index (22 s of a 24 s stop at a race start on a PC) and read the clear colour back at the end of every picture (the page waited for the chip each frame). Both are gone: the eye matrices live at uniform block 0, and three.js's own state is set, not read.
- **Shaders are handed over, not waited for** (`playkit/render/warmShaders.ts`): three at a time, a fence behind them, finished once the fence is passed. They are also built while a track's page is open. The world is not drawn behind titles or film until they are in.
- **Memory.** The headset had 49 MB left and the browser was closed. `playkit/render/restingPictures.ts` lets go of the canvases behind finished signs (520 MB in Apex); kerbs are packed (171 MB to about 60); the idle showcase film does not start on a headset.
- **Flicker, suspected cause:** a BatchedMesh keeps one draw list, rewritten between the shadow pass and the picture. `playkit/render/steadyBatches.ts` gives the shadow its own list and sends the picture's before the pass begins. Never seen on a PC, so only the headset can confirm it. `?steady=0` turns it off.
- **Menus.** One hand leads, slow hand movement is smoothed, a press lands on the button it began on, the trigger or A counts once, buttons have a little room round them, and a card that lifts under the pointer no longer has its panel rebuilt. The menu holds still while it is pointed at.
- **Map.** It moves only for a selection or the sticks (left moves, right turns and zooms). A stick scrolls instead only while its own hand points at a menu.
- **FLAT SCREEN has depth**: `immersive.enter('window')` shows the game's own view on a 3.2 m screen, once for each eye. The car's distance lies on the glass. `?flat3d=0` goes back to the plain screen.

Switches for finding faults: `?steady=0`, `?rest=0`, `?packkerbs=0`, `?ahead=0`, `?sky=0`, `?flat3d=0`, `?warmgl=0`.

**FLAT SCREEN on the first Quest try went black (2026-12-28).** The Quest throws "Unsupported GL format" for a quad layer that names `colorFormat` / `depthFormat`, although a projection layer takes the same values. Name neither. If the texture-array window is still refused, `immersive.ts` draws two pictures of its own and lays them side by side (`stereo-left-right`). The window is hung only once it holds a picture, and FLAT now opens on the click, not at START. A PC stand-in must refuse what the headset refuses.

**The flicker, found and measured on the Quest (2026-12-28, night).** The browser on a Quest 3S writes new data over what the chip is still drawing with, and puts data sent after a picture in front of it. Result: cars with holes or gone, trees and signs on and off. In an immersive race 23 of 24 sampled pictures were broken. Rules, all three in the code:
1. `gl.finish()` before the lists, bones and changed pictures are sent (`immersive.ts`, `eyes.before`): 0 of 24 broken. Waiting only after sending still broke 1 of 24.
2. `gl.flush()` between sending and drawing (`eyes.ts`, `draw`).
3. `gl.flush()` right after every picture, before anything for the next is sent. Alone it still broke one check picture.
Cost: about 2 frames a second (19.8 to 17.7 with the test tools on). What did not help: a depth picture per frame, keeping the depth, no antialiasing, shadows on every frame, naming the surface side again before every draw.
How to test for it: never read a picture back while measuring (that makes the chip wait and hides the fault). Draw, copy on the chip, draw the same moment again, copy, and compare them only after the run.

**Earlier the same day: uploads in the middle of a picture (real, but not the cause of the flicker).** The Quest's chip records a whole picture and draws it later, in tiles. Data changed in the middle of a picture can reach part of a surface. Counted on a PC by wrapping the WebGL calls during `Eyes.draw`: the wheels' bones every frame, SurfaceArrayBatch's draw lists about once a frame, LED walls; and in FLAT SCREEN the room drawn after the race rewrote every city list with the room's camera. `SteadyBatches.begin(camera, scene)` now sends lists, bones and changed pictures before the picture; the room no longer triggers it; the eye matrices take turns in eight buffers. Rule: nothing that changes every frame may be sent while an eye picture is being drawn.

**One thing lit at a time.** `onPoint` puts out the stick's focus, the menu's own light and the page's focus; a clear sheet (`#xrSheet`) keeps the parked page cursor off the buttons; a pointing hand's session gives the pad no menu stick.

## Frame rate (2026-12-28)

- `playkit/render/nearOnly.ts`: meshes that go all round the map (fences, barriers, rails, road studs) stay one draw but hold only the pieces near the camera. PC stand-in, Ironport: 3.9 to 2.6 million triangles a frame, same picture. Sorted in small steps while the menu is up. A/B: `nearOnly.enabled`, `?nearonly=0`.
- `placeForDrawing` (`leanWorld.ts`): hidden objects skip the matrix walk in VR as well; the steady batches had moved that walk outside the render, which switched the skip off.
- Race HUD: each instrument is its own small panel, painted only when it changes. It was one page-sized sheet, painted and sent nine times a second.
- Quest 3S, live Ironport race, three alternating rounds of 2.6 s (test tools attached; ms per frame, game script, graphics chip): as it is 39 / 27 / 32; `nearOnly` off 49 / 29 / 41; 2x smoothing instead of 4x 38 / 27 / 20; no shadow pass 39 / 26 / 31.
- With nothing drawn at all: 18.5 ms a frame, 14 ms of it game script (one sample). 72 fps leaves 13.9 ms. About 430 draws a frame.
- So both the processor and the chip are over. 2x smoothing frees the chip but buys no frames until the draws come down. Next: fewer draws, then the script outside drawing.

## Black pause, and the sense of speed (2026-12-28)

- **The page does not animate during a headset session**, so an `animate().onfinish` never comes. The course film waited for one before it removed itself; it stayed in the page and hung, black (its picture is from another site and may not be sent to the chip), before the pause menu and the replay. It now also removes itself on a timer, is never hung as a panel, and `FloatingPage` drops anything whose picture is refused. Found by recording panels and errors on the headset; the PC stand-in skips the film (`intro=off`).
- **Speed cues in VR**: no widening lens, shake or blur (sickness). Instead the seat comes down 30% and in 15% as speed builds, `playkit/render/speedAir.ts` draws air and dust that stand still in the world (one draw; `?speedair=0`), and the controllers hum lightly above 24 m/s.
- Closed out of VR during a race: Resume and Restart go back into VR.

## Merged draws (2026-12-29)

- `playkit/render/oneDraw.ts`: plain (untextured, unhooked) still props under 8,000 triangles share a few draws. Each point carries its material's number; a 256-wide palette picture holds colour, roughness, metal and glow, compared with the materials every frame, so lamps still go on at night. Copies are listed again every 30 m of travel; what moves or is repainted draws itself again. Only things within 2.5 km are taken in (all of the map was about 60 MB, this is 27).
- `oneShadow()`: the Ironport towers' thirty materials cast one shadow. Shadows are redrawn every second frame, so this also evens the frames out.
- A/B: `oneDraw.enabled`, `?onedraw=0`. PC stand-in, Ironport: 422 to 359 draws a frame before the tower shadows; paused pictures equal (mean difference 0.02 of 255).
- Left, by size: player car 25 (moving parts), terrain tiles 24 (one material), towers about 40 (world-space pictures, own shader hooks), rail about 39 (long pieces `nearOnly` holds, signs, glass).

## Pause menu, hint and speed, second round (2026-12-29)

- **Measured on a Quest 3S in a race:** merging draws did not raise the frame rate (45.6 ms merged, 42.5 ms apart, 40.8 ms merged with lighter smoothing; samples 37 to 50 ms). Draws are not the limit.
- **Black pause:** the menu press reached the game and the page went on running, so something black hung in front. It could not be shown on the PC; the exact cover is not proven. While a race stands still the headset now shows only the pause menu (or Settings), whole, on one panel (`only` in region.ts), so nothing left on the page can cover it. `runFades` (playkit/xr/pageFrames.ts) also moves the page's fades on when the headset stops their clock.
- **Pause menu:** EXIT IMMERSIVE is there whenever the game is in a headset view (Resume goes back in); the page's full screen is left out there.
- **Hint:** on the grid and for five seconds after GO, then gone.
- **Speed air:** 260 long faint specks low by the road, nothing within 27 degrees of the gaze or of the way ahead, only at higher speed. No motion blur: the graphics chip is over its budget.
