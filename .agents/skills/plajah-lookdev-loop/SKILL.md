---
name: plajah-lookdev-loop
description: >-
  Universal AAA visual lookdev, locked-camera visual critique, and multi-chip
  performance optimization workflow for Plajah Three.js WebGPU/WebGL games
  (Apex, Era Clash 3D, Ravencrest, and Vesselbound / Rift Realm). Use whenever
  improving visual fidelity, lighting, materials, post-processing, VFX, or
  framerate across desktop discrete GPUs, Intel Arc iGPUs, and mobile chips
  (Qualcomm Adreno, MediaTek Mali/Immortalis, Samsung Exynos Xclipse/Mali).
---

# Plajah AAA Lookdev & Multi-Chip Optimization Loop

Upgrade existing worlds, renderers, and asset pipelines in place—**never jettison**
world scale, 24h lighting cycles, dry weather, or gameplay systems to mimic a
single-room tech demo.

## Core Principles

1. **Zero Jettisoning, Maximum Leverage:** Build on `playkit/render/`
   (`unifiedPost.ts`, `liveLighting.ts`, `clusteredLights.ts`), `three/webgpu` +
   TSL, and each game's existing asset/capture stack. Do not overwrite intentional
   stylized art directions (e.g., Lexicon's manuscript look).
2. **Dry Daylight Must Stand On Its Own:** Never rely on rain puddles or pitch-black
   night as a visual crutch. A scene must read as grounded, contrasty, and high-end
   in **dry clear daylight and golden hour** before tuning storm/night presets.
3. **Locked Player-Camera Verification (Round 0 → Round N):**
   - Always capture a **Round 0 baseline** before editing shaders or lighting.
   - Lock 3–4 fixed **player-perspective** cameras (chase cam, cockpit/close-up,
     over-shoulder street/arena view, landmark silhouette)—never evaluate lookdev
     from an overhead map view.
   - Record **median frame time (ms / FPS), draw calls, triangle count, active post
     passes, and console errors** alongside every screenshot round.
4. **Broad-Before-Fine Lookdev Order:**
   1. **Performance headroom & draw-call budget** (see [gpu-budgets.md](./references/gpu-budgets.md)).
   2. **Broad lighting & value hierarchy:** sun elevation, sun-to-fill contrast ratio,
      cool shadow tint vs. warm key highlights, sky/horizon clarity (no blown-out
      white holes or milky midday fog).
   3. **Grounding & contact shadows:** GTAO or crisp projected contact shadows,
      foundation/curb darkening, street-canyon AO so zero objects float.
   4. **Material roughness & metalness separation:** broad specular response first,
      macro world-space wear/grime breakup second, fine normals third.
   5. **Tier-safe post-FX floor:** never drop `mid`/mobile tiers to raw ungraded
      output; preserve filmic tone-mapping + color identity + lean glow across every
      tier.
   6. **Fixture-grounded lights & layered TSL VFX:** only emit light where a real
      physical fixture explains it; build combat/ability VFX as multi-layer TSL
      stacks (ground SDF/Voronoi decal + 3D procedural hero mesh + depth-softened
      smoke/stretched spark sprites + pooled transient flash light).

## Standard Lookdev Round Procedure

1. **Baseline (Round 0):** Run the game's headless capture script (e.g.,
   `scripts/apex-hero-shots.mjs`, `games/rift-realm/rig-viewer.html`, or a locked
   Playwright shot script) and save PNGs + `summary.json` (median ms, FPS, GPU
   tier, active passes, errors) into a scratch directory.
2. **Blind Visual Critique:** Open every captured PNG and critique strictly what is
   visible—list the top 3 visual tells (flat ambient, missing contact shadow,
   melted/untextured outlier prop, washed horizon, clipped highlights, flat
   roughness, shimmering foliage).
3. **Targeted Pass (1–2 Visual Levers per Round):** Change only the highest-impact
   lever (lighting/exposure, building/material response, or post-FX floor) while
   checking every tier budget in [gpu-budgets.md](./references/gpu-budgets.md).
4. **Verify & Compare:** Re-capture the exact same locked cameras. Confirm:
   - Visible improvement side-by-side against the previous round.
   - Zero new console/WebGPU validation errors or NaN/Inf black pixels.
   - Frame-time stays within budget on discrete (60 fps), Intel Arc iGPU
     (35–60 fps), and mobile TBDR budgets (60 fps target).
5. **Iterate or Lock:** Repeat until the locked shots hold up against AAA targets,
   then run TypeScript/Vite build verification before concluding.

## Reference Guides

- Multi-chip hardware budgets and TBDR mobile rules (Primary: Discrete 60 fps,
  Intel Arc 35–60 fps, Qualcomm Adreno / MediaTek Mali-Immortalis / Samsung
  Exynos Xclipse 60 fps; Secondary/later: Windows on ARM & NVIDIA Spark / GB10):
  [references/gpu-budgets.md](./references/gpu-budgets.md).
- For Apex buildings and dry race lighting, load `apex-dry-buildings-and-lighting`.
- For Era Clash 3D & Vesselbound characters/rigs, load `plajah-character-rig-polish`.
