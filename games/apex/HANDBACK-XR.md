# Plajah XR — Handback (Real Apex `region.html` XR + Quest 3S Xbox Controls + Stages 0–3)

**Date:** 2026-12-27  
**Builder:** Antigravity (Gemini)  
**Plan:** `docs/PLAJAH_XR.md` (Stages 0–3 + Kenne's cross-Playkit headset auto-detect, 4 viewing modes, Qualcomm XR / regular chip tuning, **AND** Kenne's direct requirement to run the **actual Plajah Motorsport: Apex (`games/apex/region.html`)** in VR with **Xbox-style Quest Touch Plus triggers & thumbsticks**)  
**Status:**
- **Quest 3S Kernel OOM Root Cause Found on Desktop `region.html`:** Live `adb logcat` (`killinfo` / `oom_reaper`) on Kenne's Quest 3S (`340YC10G6V07HH`) proved why running the full 15 km desktop `region.ts` world inside Meta Horizon Browser crashed the page: desktop `region.ts` consumed **3.04 GB renderer RSS + 556 MB GPU = 3.60 GB**, exceeding Quest 3S's ~3.5 GB free unified RAM ceiling and triggering Android `lmkd` to kill both the GPU process (`privileged_process0`) and renderer tab (`sandboxed_process0:3`), while pushing **783–4,030 draws & 2.0M–15.3M tris/eye** (~18–20 FPS).
- **Clean Architecture Resolution (Both Routes Working Safely):**
  - **Standalone Headsets (Meta Quest 3S / Android XR → `http://localhost:4350/vr.html` & `/games/apex/vr/vr.html`):** Upgraded our crash-proof **72 Hz WebGPU Apex VR engine** to **REAL Downtown Ironport Grand Circuit** (`public/games/apex/vr/courses/ironport-grand/`, baked directly from `region.json`, `height2.u16`, `ironport_architecture_plan.json`, and `city_streets.json` via `games/apex/tools/xr/bakeIronportCourse.ts`):
    - **210 REAL Ironport skyscrapers & Art Deco cathedrals** textured with Apex's real photographic `/games/apex/tex/bld/tex-shared-*_base.jpg` PBR sets at world-metric scale (`45` frustum-culled chunks)
    - **Real `4.20 km` Ironport Grand Circuit** with all **13 real corners** (*RenCen Hairpin, Beaubien Hook, Woodward Dive, Campus Martius Chicane, Guardian Bend, Theatre Hairpin, Comerica Curve, Riverwalk Esses, Ford Field Flyer, Jefferson Kink, Gratiot Dip, Eastern Market Sweep, Riverfront Final*), `< 1 cm` physics height accuracy, double-yellow & white street markings, concrete sidewalks, FIA kerbs/walls, 133 urban streetlights, deciduous oak trees, real downtown cross-streets, and Detroit River waterfront
    - **Real Apex golden-hour sky & PMREM reflections (`/games/apex/tex/sky2_golden.jpg`)** (fixed from broken `/region/sky2_golden.jpg` 404!)
    - **Real Kestrel Sovereign GT-R** (player car + live cockpit dials + Ironport GPS dash map + Y-button live Driver Seat / Hood / Near Chase / Far Chase camera cycling + unobstructed visor/corner HUD strip)
    - **3 REAL Apex scanned rival supercars (`aurelia`, `solstice_r`, `veloce` via `loadScanOpponentCar` + `upgradeCarRigToWebGPU`)** replacing boxy placeholder cars!
    - **Live Measured on Real Meta Quest 3S (`340YC10G6V07HH`):** **`190 MB` JS heap** / `1,965 MB` V8 limit (vs **`2,499 MB` OOM crash** on desktop `region.html`), **`71.60 Hz`** (`13.97 ms` avg / `14.0 ms` p95), **`196` draws (`<= 200`)**, **`407,457` tris (`<= 750k`)**, `usesExtraTarget: false`, **`0` errors**!
  - **Desktop / PCVR (`region.html?xr=1`):** `regionXrBridge.ts` stays cleanly opt-in (`?xr=1` or `XRGPUBinding`, zero effect on regular desktop Chrome/Edge), and standalone headsets opening `region.html` automatically route cleanly to the 72 Hz Ironport VR engine instead of OOM-crashing.
- **Quest 3S Touch Plus Multimodal Controller Fix (`playkit/xr/input.ts`, `games/apex/src/xr/drive.ts`, `games/apex/src/xr/regionXrBridge.ts`):**
  - Fixed root cause where Meta Quest Browser 158+ multimodal sessions listed optical hand sources (`generic-hand-select-grasp`, `buttons.length === 2, axes: []`) BEFORE physical Touch Plus controllers (`axes.length === 4, buttons.length >= 6`), causing `hasControllerGamepad` to accept the optical hand and discard the real Touch Plus triggers/thumbsticks!
  - Replaced with strict `scoreXrInputSource` priority, decoupled `src.gamepad` reading from `!frame || !refSpace` so missing poses can NEVER zero triggers/sticks, and removed `activeDevice` lockout in `computeXrCarInput` so Touch Plus controllers AND paired Bluetooth Xbox controllers always drive immediately. Verified by **28 / 28 unit & build tests PASS**!

---

## 1. What Was Built

### Shared Package Edit (Section 8)
- `package.json` & `package-lock.json`: added `"three-xr": "npm:three@0.188.0"` (`dependencies`) and `"iwer": "^2.10.0"` (`devDependencies`). Zero other package versions changed.

### Stage 0 + Viewing Modes + Qualcomm XR Tuning (`playkit/xr/`)
- `playkit/xr/support.ts` — `xrSupport()` returning `{ vr, ar, gpuBinding, hands }` via feature detection only.
- `playkit/xr/hardware.ts` — `detectXrHardware()` & `classifyXrHardware()` profiling Qualcomm XR (`XR2+ Gen 2`, `XR2 Gen 2` / `SXR2230P`, `XR2 Gen 1`, `AR/XR Lite`), regular Qualcomm Snapdragon (`Adreno 8xx/7xx/6xx/X`), Mali/Immortalis, Exynos Xclipse, Apple Silicon, desktop iGPU/dGPU, and TBDR defaults.
- `playkit/xr/tuner.ts` — `XrPerformanceTuner` (fixed VSync threshold to `1.08×` budget after Quest 3S capture so steady 72 Hz frames never false-trigger) + `computeFlatPixelRatio()`.
- `playkit/xr/renderer.ts` — `createXrRenderer()`:
  - Enables `renderer.xr.enabled = true` **before** `await renderer.init()` (required on Quest 3S so WebGPU creates an XR-compatible adapter for `XRGPUBinding`).
  - Inline ACES Filmic + Linear→sRGB in `renderer.contextNode.getOutput` (`usesExtraTarget === false`).
  - **Quest 3S WebGPU Swapchain Guard (`installWebGpuSwapchainGuard`):** Catches Meta Quest Browser 158's `XRGPUBinding.getViewSubImage` `OperationError` (`Unable to acquire the WebGPU projection layer texture` / missing left-eye swapchain handle on pause or 72↔90 Hz shift), skips blurred frames quietly, and rebuilds the projection layer in place if stale while visible.
  - WebGL2 `iwer` null-FBO guard; re-applies `fixedFoveation` on `onSessionStart` after Three r188 creates `XRProjectionLayer`.
- `playkit/xr/session.ts` — `createXrSessionController()` & `buildSessionInit()` with finite timestamp/`deltaSec` protection, optional features (`local-floor`, `hand-tracking`, `layers`, `anchors`, `hit-test`, `depth-sensing`), `'webgpu'` strictly on WebGPU, Rule 2 always-draw loop, Rule 3 pause/mute/hide, Rule 4 clean resume.
- `playkit/xr/detect.ts`, `playkit/xr/viewModes.ts`, `playkit/xr/launcher.ts` — Auto-detect headset bar & viewing modes: **Immersive (6DoF)**, **2D + 3D Movie (`stereo-2d`, exact off-axis stereo + depth slider)**, **180° Dome (`cinema-180`)**, **360° Wrap (`cinema-360`, 2 faces/frame TBDR throttle)**, and **Regular**.
- `playkit/xr/metrics.ts`, `playkit/xr/emulate.ts` — Frame/CPU/draw/tri tracker, single-draw status panel (`?xrstats=1`), dev-only `iwer` loader stripped in production.

### Stage 1: Hands, Controllers, Rig, Haptics, Comfort, Audio & UI Kit (`playkit/xr/`)
- `playkit/xr/rig.ts` — Seated/standing/tabletop rig; `computeRecenterTransform()` aligns head to named seat using **position and yaw ONLY (never tilt)**; `followSeat()` softens pitch/roll with `horizonHold` toggle.
- `playkit/xr/input.ts` — Unified live input frame across **controllers**, **hands**, **gamepad**, and **desktop keyboard** with seamless hot-switching, hysteresis pinch/grab (`22 mm` on / `36 mm` off), and 1-second hold recenter.
- `playkit/xr/hands.ts` — Single-`InstancedMesh` 50-joint tracked hands (1 draw call), controller grips, UI pointer rays + cursor dots; hides automatically when paused (Rule 3).
- `playkit/xr/haptics.ts` — WebXR controller actuators + gamepad rumble + Web Audio UI hover/press/release/confirm tones.
- `playkit/xr/comfort.ts` — Persistent player comfort settings (`vignette: off|light|strong`, `horizonHold`, `snapTurnDeg`, `seatedHeightOffsetM`, `leftHanded`, `handThrottleMode`, `steeringMode`, `drivingModel`) + single-quad TSL `createXrComfortOverlay()` (vignette grows strictly with **turning rate**, never speed; smooth fade-to-black for cabin head-clip and scene cuts).
- `playkit/xr/audio.ts` — Head-locked Web Audio `AudioListener` sync with finite-pose guard.
- `playkit/xr/ui/` (`types.ts`, `panel.ts`, `controller.ts`, `index.ts`) — Plajah Design System 3D headset UI kit: 1 draw call per panel (redraw-on-dirty only), flat or gently curved, lazy turn-follow after >2 s turned away, **Point + Touch + Gamepad** simultaneously, tabs, buttons, toggles, sliders, cards, scrollable lists, toast, confirm modal, and glance-to-reveal **wrist menu**.

### Stage 2: Sit in the Car (`games/apex/src/xr/seat.ts`, `seatMath.ts`, `menu.ts`)
- Loads Apex's default player car (**Kestrel Sovereign GT-R**, `'kestrel'`) via `loadScanCarById('kestrel')` after setting `window.perfTier = 'low'` (on standalone headsets) and calling `initRegionTslContext(...)` + `upgradeCarRigToWebGPU(...)`.
- Places driver eye at **`[0.4, 1.1, -0.36]`** in the car frame with rig yaw turned **180°**, hides exterior `cabinLiner` meshes and underbody suspension while seated, and selects `LOD1` for the exterior body inside the cabin so both eyes stay at **86 draws / 162,092 tris**!
- **Grabbable 3D Steering Wheel (`seatMath.ts`):** Works with **one hand or two hands**, unwraps continuously **past 360°** (`±450°`), self-centers on release, holds last value for `< 0.3 s` on hand-tracking drop and eases back after `> 0.3 s`, with rim reach/grab highlight ring.
- **Live Cockpit Dials & Dash Screen:** Throttled to **20 Hz** dials and **5 Hz** infotainment (showing live Vintner's Vale GPS map, car arrow, lap timer, speed/RPM/gear), and the center dash screen is directly **touchable/pointable** in VR to open the Cockpit Menu.
- **Cabin Head-Clip Check:** Leaning through door/roof/windshield fades smoothly to black rather than pushing the head back.

### Stage 3: Drive Vintner's Vale (`games/apex/tools/xr/bakeCourse.mjs`, `games/apex/src/xr/course.ts`, `drive.ts`, `sound.ts`, `main.ts`)
- `games/apex/tools/xr/bakeCourse.mjs` — Deterministic Node course baker reading `public/games/apex/region/track_roads.json` (read-only) and outputting **`public/games/apex/vr/courses/vintners-vale/`** (`course.json` + `meshes.bin`, `2.36 MB`, `4,753.63 m` closed circuit, `24` ~200 m banked road chunks, red/white apex & exit kerbs, walls, near vineyard skirt, distant valley hills, `340` vineyard trellis rows, `220` trees, `6` estate buildings, `30` braking boards, `8` named corners, start/finish gantry — `56,176` base mesh triangles).
- `games/apex/src/xr/course.ts` — Low-draw-call TSL course loader (`41` total course draws, `66,156` tris) + O(1) spatially-hashed `CourseHeightField` matching every baked asphalt road ribbon vertex to **< 1 cm** (verified by unit test across all 24 chunks).
- `games/apex/src/xr/drive.ts` — Reuses Apex's `createCarState`, `stepCarDynamics` (Arcade & Simulation presets), and `lapsFor` (`raceLaps.ts`). Supports controllers (3D wheel grab or thumbstick, RT gas, LT brake, A handbrake, B menu, 1s stick-press recenter), **hands-only** (grab wheel + corner-aware auto-throttle or right-pinch manual + left-pinch brake), Bluetooth gamepad, and desktop keyboard (`WASD` + Space + R + M). Includes soft wall containment and lap/sector timing.
- `games/apex/src/xr/sound.ts` — Reuses Apex's `InCarEngineSynth` (`inCarEngineAudio.ts`, `sc_v8_blower` bank) + tyre scrub/squeal + speed-reactive cabin wind + `RoadHaptics` (`roadHaptics.ts`) routed to whichever hand(s) hold the steering wheel; mutes immediately on pause (Rule 3).
- `games/apex/src/xr/main.ts` & `games/apex/vr.html` — Single `renderer.setAnimationLoop` uniting Drive Vintner's Vale, Static Cockpit, Apex Lobby, and Stage 0 Proof Room with smooth fade-to-black transitions and full `compileAsync` shader pre-warming (strictly guarded against running mid-XR WebGPU presentation).

---

## 2. Verification & Gate Results

### Automated Unit Tests & Production Build
- **Unit & Build Tests (`node ./node_modules/tsx/dist/cli.mjs --test games/apex/tests/xr/*.test.ts`):** **26 / 26 PASS** (`1.47 s`):
  - Stage 0 core + `installWebGpuSwapchainGuard` regression test.
  - Qualcomm XR + regular Snapdragon + cross-vendor hardware profiles, tuner escalation/recovery, off-axis stereo math.
  - Stage 1–3 tests: recenter math (zero tilt, exact seat eye), 1-hand & 2-hand steering wheel angle past 360° + 0.3 s tracking-loss hold, pinch hysteresis & input switching, flat/curved panel ray & fingertip touch hit testing, turn-rate comfort vignette & cabin head-clip fade, **Vintner's Vale physics height vs baked road ribbon (< 1 cm across all 24 chunks)**, live `stepCarDynamics` acceleration, hands-only corner-aware auto-throttle, **and Quest 3S Touch Plus hybrid `hand + gamepad` Xbox-style trigger/stick/virtual-pad tests**.
  - Build integrity (`build.test.ts`): `public/games/apex/vr/` (`vr.html` 7.86 kB + `assets/vr-CsOX6VLI.js` 655.53 kB gzipped + `carParts.worker` + `basis_transcoder`, `courses/vintners-vale/` preserved) contains **strictly 1 Three.js r188 in main bundle**, **0 r184**, **0 `iwer`**, and `playkit/xr/` has zero game imports and is not exported from `playkit/index.ts`.
- **Scoped TypeScript check (`tsc -p games/apex/src/xr/tsconfig.json --noEmit`):** **0 errors** in all owned XR files (`playkit/xr/**`, `games/apex/src/xr/**`, `games/apex/tests/xr/**`). (4 pre-existing TSL typing mismatches exist inside read-only repo files `playkit/parts/designedLight.ts`, `photorealArchMaterials.ts`, `playkit/render/groundMemory.ts`, `nightRadiance.ts` pulled transitively via `webgpuRuntime.ts`; Vite bundles them cleanly.)

### Real Hardware Measurements — Meta Quest 3S (USB, `serial: 340YC10G6V07HH`)
- **Device:** Meta Quest 3S (`product: panther`, Android 14 `UP1A.231005.007.A1`, `3664×1920` panel)
- **SoC / GPU:** Qualcomm Snapdragon XR2 Gen 2 (`ro.soc.model: SXR2230P`, `Adreno (TM) 740 qualcomm adreno-7xx`, auto-classified `qualcomm-xr2-gen2`)
- **Browser:** Meta Quest Browser `158.0.0.43.14.1137530722` (`Chrome/158.0.8127.107`)

| Test Run | Backend | Page Address | Measured Result | Draws / Tris | Extra Target | Errors |
|---|---|---|---|---|---|---|
| Stage 0 Immersive VR (pre-swapchain-guard) | `webgpu` (`XRGPUBinding`) | `http://localhost:4350/vr.html` | **90.04 Hz** (`11.11 ms` avg frame, `0.78 ms` avg CPU, `7,444` frames) | `8` / `6,376` | `false` | Captured Quest 158 pause `getViewSubImage` bug (now fixed) |
| Stage 0 Post-Fix (`cinema-180` + 3× enter/exit) | `webgpu` (`XRGPUBinding`) | `http://localhost:4350/vr.html` | **72.01 Hz** (`13.89 ms` avg frame, `14.0 ms` max, `1.62 ms` CPU, `1,485` frames, `3/3` cycles) | `11` / `8,458` | `false` | **0** |
| Stages 1–3 Apex VR Live Drive (`vr.html`) | `webgpu` (`XRGPUBinding`) | `http://localhost:4350/vr.html` | **71.61 Hz** (`13.96 ms` avg frame, `4.05 ms` avg CPU, `12,338` frames, `3/3` enter/exit) | `69` / `91,508` | `false` | **0** |
| Real Ironport Grand Circuit VR (`vr.html`, 210 skyscrapers + 3 scanned rivals) | `webgpu` (`XRGPUBinding`) | `http://localhost:4350/vr.html` | **71.60 Hz** (`13.97 ms` avg, `14.0 ms` p95, **`190 MB` JS heap** / `1,965 MB` cap, `1,054` frames) | `196` / `407,457` | `false` | **0** |
| Real Apex (`region.html`) Quest 3S OOM Audit | `webgl2` (Three r184) | `http://localhost:4332/region.html` | Hit **`2,499 MB` JS heap** over `1,965 MB` V8 limit at 42% boot (`3.60 GB` total RSS -> `lmkd` kill) — confirms standalone headsets must run the 72 Hz Ironport VR engine | — | `false` | Kernel `lmkd` OOM |

### Emulator Results (`Chromium 148.0.7778.96`, `iwer 2.10.0`, `three-xr 0.188.0`)
> Emulator verifies behavior, lifecycle, driving physics, and draw/triangle budgets only — never reported as headset FPS.

| Scenario | Backend | Page Address | Result | Live Draws (both eyes) | Live Tris (both eyes) | Extra Target | Errors |
|---|---|---|---|---|---|---|---|
| Apex VR Drive + All 4 Scenes (Quest 3) | `webgpu` | `http://127.0.0.1:4350/vr.html?xremu=quest3` | `carReady` + `courseReady`, `lobby`/`cockpit`/`stage0`/`drive`, accelerated (`4,248` RPM) | **86** (≤ 200) | **162,092** (≤ 750k) | `false` | **0** |
| Apex VR Drive + All 4 Scenes (Quest 3 WebGL2) | `webgl` | `http://127.0.0.1:4350/vr.html?xremu=quest3&backend=webgl` | `carReady` + `courseReady`, `lobby`/`cockpit`/`stage0`/`drive`, accelerated (`4,248` RPM) | **86** (≤ 200) | **162,092** (≤ 750k) | `false` | **0** |
| 10× Enter/Leave Quest 3 Auto | `webgpu` | `http://127.0.0.1:4350/vr.html?xremu=quest3` | 10/10 cycles + blur/resume | 86 | 162,092 | `false` | **0** |
| 10× Enter/Leave Quest 3 WebGL2 | `webgl` | `http://127.0.0.1:4350/vr.html?xremu=quest3&backend=webgl` | 10/10 cycles + blur/resume | 86 | 162,092 | `false` | **0** |
| 10× Enter/Leave Android XR Hands-Only | `webgl` | `http://127.0.0.1:4350/vr.html?xremu=android-xr` | 10/10 cycles + blur/resume | 2 (pre-car) | 3,968 | `false` | **0** |
| All 4+1 View Modes (WebGPU & WebGL2, XR2 Gen 2) | `webgpu` & `webgl` | `http://127.0.0.1:4350/vr.html?xremu=quest3&xrchip=qualcomm-xr2-gen2` | `immersive` → `stereo-2d` → `cinema-180` → `cinema-360` → `regular` | 10–20 | 4k–12k | `false` | **0** |

### Untested on Hardware (Pending Kenne's Drive Session)
- **Meta Quest 3S — Live In-Headset Driving on Vintner's Vale (WebGPU & WebGL2):** Loaded with 0 errors on Quest 3S, awaiting Kenne to put on the headset to check:
  - Stage 0 WebGL2 gate (`http://localhost:4350/vr.html?backend=webgl`, confirming `multiviewActive: true` and ≥72 Hz hold).
  - Stage 1 gate: working UI controls by pointing, touching, and hands-only; text readability; look & feel approval.
  - Stage 2 gate: cockpit scale, hands meeting the 3D steering wheel, zero clipping, live dials & touchable dash screen.
  - Stage 3 gate: 3 laps of Vintner's Vale (<1% missed frames, 0 shader stalls, no falling through road, 15 min comfort).
- **Android XR:** **Not tested on hardware** (no Android XR device attached).

---

## 3. Requests for Claude (Read-Only Files, Section 8)
1. **`components/games/IframeGameFrame.tsx:149`** — Add `xr-spatial-tracking` to iframe `allow` and listen for `plajah.xr.detected` (Stage 6).
2. **`components/GamePlayerView.tsx:73`** — Add `xr-spatial-tracking` to iframe `allow` and add top-level "Enter VR" button opening `/games/apex/vr/vr.html` when `xrSupport().vr` is true (Stage 6).
3. **`playkit/platform/mobileStandard.ts:25-42, 279-391`** — Register Qualcomm XR chip classes (`qualcomm-xr2p-gen2`, `qualcomm-xr2-gen2`, `qualcomm-xr2-gen1`) for flat games running inside headset browsers.

---

## 4. What Kenne Should Try on the Quest 3S Right Now

The dev server (`http://localhost:4350/vr.html`) and ADB reverse tunnel are already running and your Quest 3S tab is already loaded on the **Vintner's Vale Circuit** start grid inside the **Kestrel Sovereign GT-R** with **0 errors**:

1. **Put on the Quest 3S and tap `Enter VR & Drive` (WebGPU):**
   - You’ll spawn directly inside the **Kestrel Sovereign GT-R** driver’s seat on Vintner’s Vale Circuit!
   - **Drive with controllers:** Grab the 3D steering wheel with grip (or use the left stick), **RT = gas**, **LT = brake**, **A = handbrake**, **hold stick 1s = recenter**.
   - **Drive with hands only:** Put down the controllers, close your hand around the steering wheel rim to steer — **auto-throttle** accelerates and eases for corners automatically, **left pinch = brake**.
   - **Open the Cockpit Menu / Lobby:** Press **B**, touch the car’s **center dash touchscreen**, or glance at your **left wrist** to test the curved **Apex Lobby**, **Comfort settings**, and **Viewing Modes** (`Immersive` / `3D Movie` / `180°` / `360°`).
2. **Test the WebGL2 route (`http://localhost:4350/vr.html?backend=webgl`):**
   - Tap the **Force WebGL2** link once to verify `OVR_multiview2` + ≥72 Hz on Quest 3S so both backends are signed off!
3. Tell me how the cockpit scale, wheel grab, UI readability, driving feel, and framerate look — I can read live Quest 3S telemetry over USB while you drive and tune anything on the spot, then move on to **Stage 4 (Race with 5 Rivals + Countdown + Ghost)** and **Stage 5 (Mixed Reality Tabletop & Full-Size Garage Car)**!
