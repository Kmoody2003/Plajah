# Playkit Hybrid Cloud-World & Universal Auto-Scaling Roadmap (Q1–Q2 → Summer)

## Goal
Make **Playkit / Plajah Render** the most widely reachable real-time 3D engine on the market: every game profiles its host silicon automatically at boot (`playkit/platform/mobileStandard.ts`) and scales cleanly from \$150–\$300 **TCL / Android TV sets** and **Amazon Fire TV Sticks** (24–30 FPS local ultra-low, or optional Hybrid Cloud-World split rendering) up to **Mobile APKs/Browsers, Meta Quest, Xbox, PlayStation, Intel/AMD/ARM iGPUs, and NVIDIA RTX / Spark GB10 desktops**—while always prioritizing **input responsiveness over aesthetics**.

---

## 1. What Is Already Built & Verified (Baseline)

| Layer | File(s) | Status |
| :--- | :--- | :--- |
| **Universal Silicon, TV, Quest & Console Auto-Scaling** | `playkit/platform/mobileStandard.ts`, `playkit/platform/workerBudget.ts`, `playkit/platform/npuRuntime.ts`, `playkit/world/ground/recipes.ts`, `playkit/core/engine.ts`, `services/gamePackages/tiers.ts` | Built & unit-tested (75/75 pass). Auto-emits `AutoScalePlan` (`local-full`, `local-lean`, `local-ultra-low`, `hybrid-cloud-world`). |
| **Input-First Responsiveness Scheduler** | `playkit/render/workPace.ts`, `games/apex/src/inputs.ts`, `games/apex/src/region.ts` | Built & gate-verified (7/7 `check:game` PASS). Yields non-urgent background builds/textures during active live steering/braking & frame pressure; adds Fire TV/TCL remote D-pad keys & snappier brake trigger response. |
| **Adaptive Low-Latency Multiplayer** | `playkit/net/networkAdaptive.ts`, `playkit/net/remoteMotion.ts`, `services/realtime/client.ts`, `games/apex/src/onlineMultiplayer.ts` | Built & verified. RTT/jitter-adaptive send pacing (30→15 Hz), WebSocket backpressure guard (> 4 KB), zero-GC `RemoteMotion` pooling, online-protected asset fetch concurrency. |
| **Hybrid Cloud-World Client Runtime & Metering Contract** | `playkit/render/hybridCloudStage.ts` | Built & unit-tested. Strict ultra-low eligibility gate (`evaluateHybridCloudEligibility`), WebRTC + `pk-cloud-pose` DataChannel client, rotational backdrop reprojection (`computeBackdropReprojection`), ambient light probe sync (`decodeHybridLightProbe`), creator billing/metering contract (`CreatorCloudAssistPolicy`), automatic `local-ultra-low` fallback. |

---

## 2. How Hybrid Cloud-World + Local-Hero Split Rendering Works

Pure cloud streaming streams the player's own vehicle too, making steering feel laggy over 40–100 ms network RTT. **Playkit Hybrid Split Rendering** splits the frame cleanly across the device's actual strengths:

1. **Local Ultra-Low Device (TCL TV / Fire TV Stick):**
   - Runs **physics, input polling, HUD, and ONLY the local hero entity** (plus contact blob shadow and optional nearest 2–3 rivals: ~15–25k triangles, ~8 draw calls).
   - Hardware video decoder chip (present on every TCL/Android TV and Fire Stick) decodes the incoming **720p30 H.264/HEVC WebRTC backdrop** at ~1–2% GPU load.
   - Applies sub-millisecond **rotational homography timewarp** (`computeBackdropReprojection`) from the cloud frame's pose tag to the live local camera pose so steering never lags behind the road.
   - Applies the cloud node's **compact lighting probe** (`sunDir`, `sunColor`, `skyColor`, `groundColor`, `wetness`, `exposure`) to local hero materials so the car seamlessly matches tunnels, dusk, and rain.
2. **Cloud GPU World Node (Opt-In Online Only):**
   - Receives quantized 30–60 Hz camera poses (`encodeHybridPosePacket`, < 120 bytes) over an unreliable zero-retransmit WebRTC DataChannel (`pk-cloud-pose`).
   - Renders the full 3D environment (city, terrain, sky, weather, distant world) without the local hero, encodes zero-B-frame low-latency `720p30` H.264/HEVC via NVENC/VAAPI, and attaches pose + lighting probe metadata.
3. **Strict Cost Discipline:**
   - `evaluateHybridCloudEligibility()` activates **ONLY** on ultra-low devices (`tv-android-ultra-low`, `tv-fire-stick`, `mobile-powervr-low`, `software`, `<= 2.5 GB RAM`, or sustained `< 22 FPS` local fallback) during online sessions with healthy RTT (`<= 140 ms`) and `saveData: false`.
   - Capable phones, consoles, Quest headsets, laptops, and desktops (~90%+ of sessions) run **100% locally at \$0 cloud GPU cost**.

---

## 3. Q1 → Q2 → Summer Proof-Out Plan

### Q1 — End-to-End Prototype & Physical Hardware Validation
- **Headless Cloud World Renderer Service (1-GPU Proof Node):**
  - Stand up `POST /api/cloud-world/offer` WebRTC signaling + headless WebGPU/Vulkan world renderer running NVENC low-latency H.264 (`540p30` / `720p30`, zero B-frames, IDR on scene cut).
  - Connect `PlaykitHybridCloudStage` in Apex (behind `?hybridcloud=1` lab flag) to hide local city/terrain/trees and composite the local car over the live WebRTC video texture + reprojection quad.
- **Physical Device Matrix Lab Pass:**
  - Benchmark physical **TCL Android/Google TV**, **Amazon Fire TV Stick 4K / 4K Max**, **Fire TV Cube**, **Meta Quest 3 / 3S (Horizon Browser & APK)**, **Xbox Series S/X**, **PlayStation 5**, and **Snapdragon / MediaTek Android devices** on both `local-ultra-low` / `local-lean` AND `hybrid-cloud-world`.
  - Target Q1 exit metrics on TCL TV / Fire Stick:
    - `local-ultra-low`: stable **24–30 FPS** offline & online, **0 OOM kills** over 15-minute soak.
    - `hybrid-cloud-world`: **30–60 FPS** local hero + input latency `< 25 ms` at `60 ms` cloud RTT.

### Q2 — Depth Occlusion, GPU Packing Density & Creator Metering
- **Occlusion Compositing (Packed Depth Strip):**
  - Pack a 1/4-resolution 8-bit logarithmic depth band alongside the 720p30 color frame (e.g., `1280×900` single H.264 frame: top `1280×720` color + bottom `320×180` depth tile) so the local car cleanly passes *behind* bridge pillars, tunnel entrances, and foreground buildings.
- **Multi-Tenant Cloud GPU Density & Unit Economics:**
  - Pack **4–8 concurrent 720p30 world streams per cloud GPU** (L4 / T4 / RTX-class node) via shared scene geometry/textures across sessions on the same map shard.
  - Validate target unit cost of **\$0.05–\$0.25 per ultra-low player-hour** and auto-scale regional GPU pools cleanly to zero when idle.
- **Creator Cloud-Assist Billing & Controls:**
  - Expose `CreatorCloudAssistPolicy` (`free-local-only`, `creator-cloud-assist-standard`, `creator-cloud-assist-pro`) in Plajah Studio with per-title monthly cap controls and 15-second session metering (`onMeterTick`).

### Summer — General Playkit Platform Feature Launch
- Graduate **Universal Hardware Auto-Scaling** + **Optional Creator Cloud-Assist** from Apex pilot to a toggleable Playkit engine capability for all online Playkit games (racers, open-world RPGs, arenas, social worlds).
- Ship automated soak tests and regional edge failover (`hybrid-cloud-world` → seamless `local-ultra-low` handoff with zero disconnect if cloud RTT spikes > 140 ms).
