---
name: apex-dry-buildings-and-lighting
description: >-
  Priority 1 lookdev, architecture, dry-daylight racing lighting, and multi-chip
  optimization workflow for Plajah Motorsport: Apex (games/apex). Use when
  upgrading Apex buildings, daytime/golden-hour lighting, dry asphalt corridors,
  hero car speculars, or WebGPU/iGPU/mobile performance without abandoning the
  open-world map, 24h cycle, or existing v4 Neural PBR / TSL pipelines.
---

# Apex — Dry Race Lighting, Buildings & Corridor Lookdev

Make **dry clear daylight and golden-hour racing** look AAA first. Wet roads and
night neon are bonuses—never crutches for washed-out daytime lighting or weak
buildings. Keep the entire Ironport & North Lands world, 24h cycle, and existing
v4 Neural PBR / TSL systems intact and make them work smarter.

Always pair this skill with `plajah-lookdev-loop` and its
[gpu-budgets.md](../plajah-lookdev-loop/references/gpu-budgets.md).

## 1. Locked Dry-Race Hero Cameras

Evaluate every pass from **actual driving perspectives** (chase cam + hood/cockpit
cam + trackside hero shots), never overhead map views. Use
`scripts/apex-hero-shots.mjs` / `games/apex/src/heroScenes.ts` or a locked
Playwright pass covering at least 4 dry scenes (`setTod('clear')` and
`setTod('golden')`, `wx.setWeather('clear', false, true)`, `setPool(0)`):
1. **Downtown Ironport Canyon** (`ironport_grand_circuit` — skyscraper glass + v4 masonry + street shadows).
2. **Civic Riverfront Boulevard** (`cv-race-boulevard` / `cv-race-museum` — landmarks + waterfront + road edges).
3. **Ironworks / Harbor Straight** (`iw-straight` / `hb-containers` — industrial buildings + cranes + containers).
4. **Great Lakes Cliff Raceway** (`great_lakes_cliff_raceway` — coastal terrain + dry asphalt + car clearcoat).

## 2. Priority 1A: Dry Race Lighting & Tier-Safe Post Floor

Audit `games/apex/src/region.ts`, `games/apex/src/apexLighting.ts`,
`games/apex/src/sky.ts`, `games/apex/src/tsl/worldTsl.ts`, and
`games/apex/src/tsl/apexPostTsl.ts`:

- **Fix the `mid`-tier visual cliff:** On Intel Arc iGPUs (`perfTier === 'mid'`)
  and mobile WebGPU, `region.ts` currently drops `webgpuPost = null`, losing filmic
  grade, LUT, CAS sharpening, and bloom simultaneously. Keep a **lean 60 fps
  single-pass/zero-MRT post floor** (inline cool-shadow / warm-highlight grade +
  3D LUT + subtle CAS + optional quarter-res lean bloom) on `mid`, and an inline
  shader-tone/contrast floor on mobile TBDR chips so dry daylight still looks graded.
- **Crisp Sun-to-Fill Contrast (No Milky Noon):**
  - Keep directional sun strong relative to hemisphere fill (`sunInt / hemiInt ≈ 2.8–3.6`
    in clear/golden dry light) so building facades have distinct sunlit faces vs.
    cool blue-tinted shadow faces.
  - Keep `scene.fog` / aerial haze pushed cleanly back on dry clear days so
    foreground and mid-ground buildings (0–400 m) stay deep and contrasty while
    only far skyline/hills pick up Rayleigh depth separation.
  - Ensure exposure (`renderer.toneMappingExposure`) protects sky cloud structure
    and bright limestone/concrete walls from clipping flat white.
- **Grounded Shadows Everywhere:**
  - Verify directional shadows (`sun.shadow` / CSM on discrete, tight hero frustum
    on Intel Arc / flagship mobile) cleanly cast from buildings, bridges, gantries,
    and cars without peter-panning (`bias` / `normalBias`).
  - Strengthen under-car dark grounding shadows and building street-canyon AO so
    nothing floats when GTAO is disabled on `mid`/mobile.

## 3. Priority 1B: Buildings First (Hard-Surface Realism & Asset Parity)

Audit `games/apex/src/tsl/apexMaterialsTsl.ts`, `games/apex/src/buildingShaders.ts`,
`games/apex/src/cityBatch.ts`, `games/apex/src/civicDistrict.ts`,
`games/apex/src/ironworksDistrict.ts`, `games/apex/src/portDistrict.ts`, and
`games/apex/src/library/industrial.ts`:

- **Maximize Existing v4 Neural PBR & Parallax Glass:**
  - Ensure `createApexFacadeTslMaterial` preserves rich masonry crevice contrast,
    per-building tonal/warmth variation, vertical canyon AO (darkest at 0–14 m
    street level, cleaner toward upper floors), and crisp height-parallax mortar
    and window reveals.
  - Tune `createApexGlassTslMaterial` for **dry daylight**: skyscrapers must mirror
    the real daytime sky gradient, crisp sunlit cloud bands, warm sun glints, and
    dark recessed interior rooms behind slim metallic mullions (never flat grey or
    over-emissive in daylight).
  - Add crisp **architectural grounding** around building bases: stone/concrete
    plinths, recessed ground-floor commercial glazing, curb/sidewalk borders, and
    contact darkening where walls meet pavement—zero buildings sitting straight on
    blurry terrain splats.
- **Eliminate Weakest-Link Outliers Incrementally (No District Wipes):**
  - **Rule:** Rectilinear architecture (towers, warehouses, hangars, shipping
    containers, dock cranes, grandstands) belongs in **crisp modular hard-surface
    geometry + PBR normal/roughness/ORM trim**—never bare untextured solid-color
    boxes or lumpy single-mesh image-to-3D blobs sitting beside crisp v4 towers.
  - Upgrade highest-visibility trackside outliers first (e.g., corrugated normal +
    weathered PBR on shipping containers, sharp facade/plinth dressing around
    waterfront landmarks) while preserving all existing placement & batching.

## 4. Priority 1C: Dry Road Corridors & Hero Car Speculars

Audit `games/apex/src/roadpbr.ts`, `games/apex/src/tsl/apexMaterialsTsl.ts`
(`createApexUsRoadTslMaterial`), `games/apex/src/tsl/worldTsl.ts`,
`games/apex/src/carProbe.ts`, and `games/apex/src/tsl/carPaintTsl.ts`:

- **Dry Asphalt Realism (No Wet Crutch):**
  - Dry tarmac reads real via **aggregate micro-grit, longitudinal darker/smoother
    rubber wheel tracks (`roughness ~0.52`) contrasting against rougher sun-bleached
    shoulders/centerlines (`roughness ~0.88`), weathered cracks, and crisp bonded
    US MUTCD paint lines**.
  - Apply the **Forza Corridor Rule** (±40 m of every race circuit): crisp curbs,
    gravel/concrete verges, guardrails, streetlamps, signage, and roadside grass
    skirts hide raw terrain-to-asphalt polygon seams at chase-cam eye height.
- **Hero Car Clearcoat in Dry Sun:**
  - Keep clearcoat/metallic flop razor-sharp in dry daylight: calibrate sun-angle
    specular bands and sky/horizon reflection contrast in `carPaintTsl.ts`, and
    upgrade `CarProbe` (`carProbe.ts`) to sanitized `HalfFloatType` (with explicit
    NaN/Inf clamping rather than 8-bit LDR truncation) where supported so sun and
    skyline ribbons gleam cleanly across curved paint and glass.

## 5. Verification Checklist

Before closing any Apex lookdev pass:
- [ ] Same-camera Round N vs. Round N-1 PNGs inspected in **dry `clear` and `golden`**
  (chase cam + building close-up + trackside hero shot).
- [ ] Zero NaN/black bloom glitches, zero z-fighting on roads/curbs/facades, zero
  console/WebGPU validation errors.
- [ ] Measured median frame time meets `gpu-budgets.md` (discrete 60 fps, Intel
  Arc 35–60 fps, mobile TBDR budget intact).
- [ ] Run `npx tsc --noEmit` (or `npx vite build --config games/apex/vite.config.mjs`)
  to confirm zero build regressions.
