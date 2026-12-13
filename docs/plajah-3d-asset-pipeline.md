# Plajah 3D asset pipeline: AAA city assets without Blender, Unreal or Unity

Kenne, 2026-12-12: get the Ironport Grand Circuit looking like Forza Horizon 6 (the FH6 trailer is the bar). Plajah's
own tools build the assets, so users never need Blender, Unreal or Unity. Upgrade what we already have (procedural
terrain, vegetation, the parts system) rather than replacing it. The Ironport design sheets are the reference.

Companion docs: [plajah-parts.md](plajah-parts.md) (the parts system this builds on), [plajah-vegetation.md](plajah-vegetation.md),
[plajah-3d-game-assets.md](plajah-3d-game-assets.md) (sheet → model for creatures and props). The renderer side
(lighting, grade, TAA, draw submission) belongs to the Apex look work, not this doc.

## 1. What we already had (survey)

| Tool | Where | What it gives the city |
|---|---|---|
| Parts system | `playkit/parts` | recipe → closed shells → weld + creased normals + metre UVs (1 unit = 1 m) → LODs at detail 1 / 0.5 / 0.25 → validation (watertight, budget, LODs lighter, sockets, collision, determinism) → GLB → Make `part` step → Parts Shelf |
| Vegetation | `services/vegetation` | space-colonisation `growTree`, `buildTreeGeometry`, `treeMaterials` (crown-depth shading, translucency, wind), `Forest` (near / coarse / impostor LODs, instanced), hemi-octahedral `bakeImpostor` |
| Argilla | `services/argilla` | SDF clay; `understand/sheetBuild.ts` finds the views on a design sheet (`findSheetViews`, `cutFigure`, `buildFromSheet`) |
| tela-3d | `engines/tela-3d` | image → mesh, paint from several views |
| Game Studio | `compiler/mapBaker.ts`, `retopoLod.ts` | de-lighting albedo, surface-map bakes, retopo LODs |
| Apex kit | `games/apex/src/library/kit.ts`, `botanicalTextures.ts` | shared PBR texture sets, metre UVs, leaf PBR from art |
| Noise | `services/anima/procedural.ts` | noise helpers |

Missing before this pass: any brick, stone or other surface texture made in code; any building generator; any way to
turn a design sheet into a building; a far LOD for buildings that stays right from every side.

## 2. Why Ironport looked soft (the gap)

The baseline shots (`scripts/apex-block-shots.mjs`, high tier, RTX 4070) show flat textured boxes, almost no street
trees and bare sidewalks. The root cause is **texel density**: each building wears one whole-facade image. Ironport
Towers is 152 m × 220 m on one 2048 map, about **10–13 px/m**. From a car at street level you need **≥ 400 px/m**. No
amount of lighting fixes that; the sheets look sharp because they are drawings, and the models threw that detail away
by baking a drawing into one image.

The fix is the way AAA studios build cities: **geometry from the sheet + tiled materials at real scale**. Windows,
piers, sills, cornices and awnings are modelled; brick, stone, glass and metal are small tiling materials at 400–570 px/m
shared by every building. New "high-quality texture sheets" are only needed as **trim sheets / decals at ~512 px/m** for
ornament that is unique to a hero building (terracotta, clocks, marquees, signage). That is phase 2.

## 3. Architecture (phase 1, built)

```
design sheet ──(read by hand now, by Argilla later)──▶ SheetRecipe (playkit/parts/sheets/ironport.ts)
                                                          │
playkit/materials (texgen → library → tsl)                ▼
  tiled PBR maps made in code  ─────────────▶  BUILDING family (playkit/parts/families/building.ts)
                                                          │  buildPart → LOD0/1/2, validate, hash
                                                          ▼
                                   architecture.ts: tiled materials + baked facade impostor
                                                          │
                                   block.ts: lots → merged per material + impostors (one draw per material)
                                                          │
                     services/vegetation: urban species (generated bark + leaf atlas) → Forest
                                                          │
                     games/apex/src/proceduralBlock.ts (?assetblock=1)   labs/assets (asset-lab.html)
```

### 3.1 Material library — `playkit/materials`
- `texgen.ts`: pure TypeScript, no DOM, no copyrighted input. Periodic value noise, fBm and Worley make seamless tiles.
  Each set has a real-world tile size, so density is known: asphalt (4 m, 2048 px), concrete sidewalk (1.5 m slabs),
  concrete, three bricks (240 × 80 mm module, running bond, mortar recess), limestone (600 mm courses), cast stone,
  stucco, glass, aluminium, dark metal, roof membrane, painted wood, canvas, bark (1 × 2 m ridged furrows) and a 4 × 4
  leaf-spray atlas with alpha. Output per set: sRGB albedo, normal from height (`relief` in metres), and ORM with the
  alpha channel holding a macro-variation field for anti-tiling.
- `library.ts`: `materialMaps(id, tier)` / `materialSet(ids, tier)`; IndexedDB cache keyed by id, version and
  resolution; a worker pool (up to 4) with a main-thread fallback. Generation is about 35 s single-threaded for all 17
  sets at full size, then cached (the lab reloads them in 4 ms).
- `tsl.ts`: `mapTextures` (repeat, mipmaps, right colour spaces) and `tiledMaterial` → `MeshStandardNodeMaterial` with
  two decorrelated macro samples against visible tiling, and `uv` or `worldXZ` projection (ground).

### 3.2 Building family — `playkit/parts/families/building.ts`
A part family like any other: it shows on the Parts Shelf under **Buildings** and passes the same validation. Params:
wall (three bricks, limestone, stucco, concrete, metal panel, curtain wall), trim, width / depth / floors / storey
heights / bay, window type (single, paired, triple, tall, ribbon), opening size, sash colour, pane grid, ground floor
(storefront with awnings, plinth, lobby), cornice (simple / classic / bracketed), string courses, lintels, piers,
parapet, party walls, balconies and roof plant. Construction is real geometry: piers between openings, spandrels whose
sides are the window reveals, glass recessed 0.2 m, frame rings, mullions and rails, sills, lintels, mitred cornice
lofts with brackets, coping, storefront bays with awnings and valances. LOD2 is a core box with one glass band per
floor. Budget class `building`: 240k triangles / 12 draws high, 140k / 10 low (the fuzz test found 14-floor paired-window towers near 170k).

Measured (node): the four Ironport sheet recipes build in 130–440 ms each, 23–70k triangles at LOD0, 5–10 draws, all
checks pass.

### 3.3 Sheet → recipe — `playkit/parts/sheets/ironport.ts`
Each `SheetRecipe` names the sheet file, the elevation crop on it, the recipe read off it, and what the grammar cannot
draw yet (`missing`). Four sheets so far: G02 brick office (1920s Chicago school), B35 Woodward Row (1910s brick
retail), G07 mixed use, G10 corner office (1930s Art Deco).

### 3.4 Art-fidelity score
The lab renders the building's front elevation orthographically at the crop's size and scores it against the sheet:
aspect (25) + structure (50: the floor and bay rhythm, profiles of horizontal and vertical edges compared with a 4 %
shift allowed) + facade colour (25: mean Lab ΔE). First pass: G02 47, B35 55, G07 53, G10 39. The ≥ 95 bar from the
art-fidelity rule needs the phase-2 grammar (setbacks, marquees, ornament trims); the score shows where each sheet falls
short.

### 3.5 Facade impostor — `playkit/parts/architecture.ts`
The building's far LOD. LOD0 is rendered once, orthographically, face by face (four sides and the roof) into albedo,
normal and ORM atlases (three passes with basic-material swaps; tone mapping off), and drawn as a 10-triangle box with
a standard PBR material, so the scene's sun relights it. Unlike camera-facing cards it is right from every side. Bakes
take 50–100 ms per building at up to 24 px/m (2048 atlas cap).

Glass gets a room behind it: each window cell (about a bay by a storey, hashed from world position) is a dark office, a
lit room or pale blinds, so a facade in daylight reads as many windows rather than one black sheet. The sky still
reflects on top. (Proper interior mapping is phase 2; Apex can also hand in its own glass through `override`.)

### 3.6 City block — `playkit/parts/block.ts`
`buildCityBlock(renderer, lots)`: identical recipes build once, every building's LOD0 is merged **per material** (one
draw per material for the whole block, whatever its building count), each distinct recipe's impostor is baked once and
merged, and the block swaps between the two by distance. Apex is CPU-bound in draw submission, so merging matters more
than triangles: the lab street (8 buildings) is 150k triangles in 19 draws near, 80 triangles far.

### 3.7 Trees — `services/vegetation` (upgraded, not replaced)
`catalog/urban.ts` adds three city species on the existing grower, mesher, materials, LODs and impostors: street linden
(tall ovate), park shade tree (broad rounded) and a columnar street tree. Bark and leaves are generated
(`playkit/materials` `bark` and `leaf`) and handed to the tree materials through the new `provideTexture()` hook in
`trees/material.ts`, so these trees need no files and no licences. `prepareUrbanTrees()` must run before building a
`Forest` of them.

### 3.8 Street furniture — `playkit/parts/families/street.ts` + `playkit/parts/street.ts`
- **The `street_furniture` family:**
  - Eight kinds:
    - a bench (cast-iron ends, timber slats, optional back);
    - a round litter bin;
    - a dry-barrel fire hydrant (outlets, pumper nozzle, operating nut);
    - a bollard;
    - a coin-operated news box;
    - a parking meter;
    - a bus shelter (glazed back, backlit ad panels, perch);
    - a bike rack of inverted-U hoops.
  - Every kind is built from the building library's materials, so the block merges it into draws it already makes.
    New materials: red enamel, plus one backlit ad-panel material where there are shelters.
- **`layStreetFurniture(lines, opts)`** turns kerb lines into block lots, centre-anchored with no impostor. It uses
  streetscape spacing in two zones:
  - **Kerb (0.55 m behind the kerb):** a meter every 7.5 m, a bin every 36 m, a hydrant every 90 m, a news box every
    70 m.
  - **Frontage side of the clear walk:** a bench every 44 m facing the street, a bike rack every 60 m, an optional bus
    shelter every `busEvery` m.
  - **Bollards** guard the line's ends.
  - A blocked spot (a tree pit, the course, a building front) slides along the kerb before it is skipped.
- **Lab street:** 73 pieces, +1 draw and +27k triangles.
- **Apex:** about 460 pieces at LOD1. The block's near triangles went 639,912 → 547,020 with LOD1; still 15 draws.

### 3.9 Signs and posters — `playkit/materials/signage.ts`

- **The atlas:** one 2048² canvas drawn in code, made once per page and shared by every block.
  - **48 shop signs** (512 × 128 cells): original names, a few Plajah's own (Chora Music, Reello Video, Plajah Store).
    Six sign-writer styles: gilt serif on oxblood, cream on bottle green, block capitals, neon, enamel, deco.
  - **8 posters** (256 × 512): the Ironport Night GP, Apex, Chora, Pulse 8.3, Vigor 8.8 and civic events.
- **Atlas UVs:** a piece can carry a `UvMap` (origin, width and height vectors, and a cell rect).
  `finish()` projects that piece's vertices into the cell instead of the box-projected metre UVs.
- **Draw fitting:** materials marked `atlas` (`b_sign`, `b_ad_panel`) are never folded into, since another piece's
  metre UVs would read the atlas. A test covers it.
- **Shop fascias:** each shop gets a painted board sized to the sign's 4:1 aspect, with a seeded shop name. The board
  replaces the old block letters. It is a little self-lit, as a lit fascia is.
- **Bus shelters:** the panel is split into a backlit poster on the outer face (reading the right way round) and a
  metal back inside. Four shelter seeds give neighbouring shelters different posters.
- **Cost:** +1 draw in the lab (25), triangles flat.
- **Apex towers on shops:** most mid- and high-rises now get a storefront ground floor, so the signs show along the
  circuit (75% of masonry towers, 50% of glass ones; the rest keep a plinth or lobby). Awnings are charcoal, navy or
  none. On the Grand Circuit stretch: 48 storefronts and 3 lobbies; block draws 15 → 19 (sign, shop interior, shopfront
  trim, canvas), near triangles 547k → 570k.

### 3.10 Photo-scanned materials, weathering, baked bounce light

**Scans** (`playkit/materials/scans.ts`, `scans.json`, `scripts/materials-ingest-scans.mjs`):
- **Sets:** nine CC0 photo scans from Poly Haven replace the code-made sets.
  - Bricks: large_red_bricks, brown_brick_02, brick_wall_10.
  - Stone and render: concrete_wall_008 (limestone), beige_wall_001 (stucco), concrete_floor_worn_001.
  - Ground and roof: concrete_pavement (sidewalk), asphalt_02, roof_slates_03.
  - Round two: bitumen (flat roofs), brushed_concrete (cast stone trim, levelled pale), white_planks_clean (painted
    wood) and denim_fabric_05 (awning canvas), both stored neutral grey because the parts tint them, plus bark_brown_02
    (street-tree bark).
  - Left code-made on purpose: glass, leaf cards, and the metals (every CC0 metal scan is rusted or riveted plate).
  - Manifest options: `{ asset, neutral: true }` stores grey for tinted sets; `{ asset, level: n }` scales to a mean
    sRGB brightness. Fabric-size tiles are stored at 512.
- **Ingest:** the script downloads each set's 2K colour, OpenGL normal and ARM maps, then repacks them into our own
  format. It writes albedo, normal and ORM WebP files; the ORM alpha holds a tileable macro-variation channel.
  - Size: ~500 px/m (1K for tiles up to 2.2 m, 2K above), 19 MB for all fourteen.
  - `scans/index.json` records each set's real-world tile size, authors, licence and source page.
- **Runtime:** `materialMaps()` loads a scan when there is one and falls back to the generator. Everything
  downstream is unchanged.
  - `?scans=0` compares against the code-made sets.
  - Scans are decoded from the HTTP-cached WebPs rather than kept in IndexedDB.

**Photo leaves** (`scripts/materials-ingest-leaves.mjs`):
- The `leaf` atlas keeps its 4×4 twig-spray layout but is now built from real leaves: ambientCG CC0 LeafSet024
  (ovate) and LeafSet001 (heart-shaped).
- Each leaf is cut out of the set's mask and placed alternately along a twig, with its normal turned with it.
- The cut-out is its own `leaf.mask.webp`, so the transparent areas keep the leaf colour and mipmaps don't get
  dark halos.
- An atlas loads at its full size (2048 px; 1024 on low).

**Glass:**
- Office glass mirrors the sky in the shader: the view ray is reflected off the pane, then picks a sky gradient
  above the horizon or a street colour below, weighted by the viewing angle.
- This works in any game, with or without a scene environment (three's `envMapIntensity` does not scale
  `scene.environment`).
- Games with a day cycle call `setGlassSky(v)` (Apex scales it with the sun).

**Apex barriers:**
- The Jersey barrier texture is one 3.05 m precast section per repeat (was 8 sections, 42 px/m), drawn over the
  scanned concrete once it loads.

**Wider rebuild:**
- `?assetblock=1` now rebuilds every generic building within 110 m of the stretch (`?assetreach=`), up to 300 m tall:
  153 buildings, 1.07 M near triangles in 27 draws, built in ~100 s on a loaded machine.
- Over 30 floors a building is curtain wall or art deco and uses the new `tower` budget class.

**Weathering** (`weather()` in `playkit/parts/architecture.ts`):
- Applies to walls only, in world space, so it never repeats with the tile.
- Rain streaks: narrow vertical runs, each column its own length.
- Soot and damp: large soft patches.
- `?weather=0` turns it off.

**Probe bake** (`playkit/lighting/probeBake.ts`):
- CPU ray casting against the block's building boxes and the terrain.
- SH L2 RGB ×2: sky plus its bounce, and sun bounce. The basis and units match
  `services/gamestudio/compiler/lightBaker.ts`.
- Grid: 8 m, terrain-relative layers at 0.5/3/8/20 m.
- Output: `games/apex/probes/<block>.probes.{json,bin}` + `index.json`. The Apex look session's
  `games/apex/src/probeGrid.ts` loads it.
- Grand Circuit block: 97×4×91 probes, 3.8 MB, about 4–7 min.
- Rebake: `node scripts/apex-bake-probes.mjs`.

## 4. Apex drop-in — `?assetblock=1` (WebGPU)
`games/apex/src/proceduralBlock.ts`; region.ts only skips the replaced items when drawing and calls
`buildProceduralBlock()` and `update()`. Every **generic** building whose footprint is within 45 m of Grand Circuit path
indices 420–590 (override with `assetblockfrom` / `assetblockto`) keeps its footprint, height and position (so
collision, the map skyline and the layout do not change), turns its front to the circuit, and is drawn from a sheet
recipe picked by its size (≤ 5 floors: Woodward Row variants; 6–9: mixed use / corner office; taller: brick office or
glass tower). Heroes are untouched. Street trees go every ~12 m along both kerbs, off the course. Shots:
`APEX_URL=… IDX=430,455,500,540,580 Q="&assetblock=1" node scripts/apex-block-shots.mjs outDir`.

Measured on the RTX 4070 (WebGPU, high tier): the stretch is **51 buildings from 43 recipes in 10 draws**, 465k
triangles near (set-back second-row lots use LOD1) and 510 far, plus 86 street trees. Building takes about 12–18 s in
the page, sliced into ~30 ms pieces so the game keeps running. Before/after shots at path idx 455 and 540–560 are in the
side-session notes (`asset-pipeline-shots/`).

**Round 2 (2026-12-12), closing the first gaps:**
- **Crowns:** `leaves.inner` (vegetation) puts clusters on inner crown branches, and the urban species use 4 cards per
  tip. Street trees now read as full crowns rather than shells.
- **Rooflines:** the building family's `rooftop` choice adds a timber water tank on a steel stand, brick chimney stacks
  or a set-back penthouse. Apex picks one by height.
- **Storefronts:** a lit interior (`b_shop_interior`: ceiling light, shelves, goods, a light level per shop) sits behind
  the glass, with block-letter signs on each fascia.
- **Glass:** window rooms were lifted, and about one office in twenty is lit.

**Round 3 (2026-12-12), roofs and corners:**
- **Roofs:** the building family's `roof` choice adds `gable` (ridge along the frontage, gable-end walls, barge boards,
  dormers on the street slope), `gable_front` (gable to the street with an attic window) and `mansard` (a steep slate
  slope to a flat top, a curb at the break and a dormer over every window column). Pitch is 20–55°. Chimneys rise
  through a gable near its ridge, and a mansard's flat top still takes a water tank or plant.
- **Street corners:** `corner` can be `chamfer` or `round` (`cornerSize`, `cornerSide`). The footprint becomes a convex
  polygon. A chamfer is a real face with its own windows and shopfront. A rounded corner is 2–6 segments of ribbon glass
  between spandrel bands, with curved shop glass below. Cornices and copings mitre on each corner's bisector.
- **New material:** `slate` (texgen: 250 mm courses, half bond, thick butts, a few rust-stained slates).
- **Apex:** the assetblock picks gables or mansards for low rows (a street gable on narrow lots), sometimes a mansard
  on mid-rises, and a chamfered or rounded corner on about a third of wide mid- and high-rises.
- **Test:** every roof × corner combination at three sizes on both tiers validates closed and in budget.

**Still short of the reference stills (SamG f005/f065, FH6 trailer):**
- Shop names per district or business data (the atlas is a fixed list of 48 for now); signs on tower lobbies.
- Interior parallax.
- Traffic signals and parked cars stay Apex's own (sim/signals.ts, the car library); the furniture above is the sidewalk.
- The Apex grade and exposure, which belong to the look session.


### Districts along the stretch (`districtAt` in proceduralBlock.ts)
- **Old town (first 40% of the stretch):** 2–5 floors. A frontage 18 m or wider is split into a row of ~11 m buildings
  with party walls, each with its own height, depth and facade. These are where the gables, mansards, chimneys,
  coloured awnings and shop signs show.
- **Midtown (next 15%):** 5–9-floor mixed use.
- **Downtown (the rest):** the towers, on shops.
- **Footprints:** the same as before, so Apex's collision and layout are unchanged. Old-town buildings are just
  shorter than the boxes they replace.
- **Override:** `?assetdistrict=oldtown|midtown|downtown` makes the whole stretch one district.
- **Numbers:** 18 low-rise, 11 mid-rise and 23 towers; 27 draws (awning colours, slate, stucco); 533k near triangles.
## 5. The lab — `asset-lab.html`
`npx vite --config parts-lab.vite.config.mjs` → `http://127.0.0.1:4394/asset-lab.html` (the sheets are served from
Kenne's Ironport folder at `/ironport-assets/`). Tabs: **Materials** (every set with px/m and generation time),
**Building** (pick a sheet, LOD0/1/2/impostor, sheet-vs-build score), **Trees** (urban species near and far), **Block** (a
street with sidewalks, kerbs, lane paint and street trees). Headless hooks on `window.assetLab`;
`scripts/asset-lab-shots.mjs` shoots it on the RTX.

## 6. Phases
**Phase 1 (this pass, built):** material library, building family, four sheet recipes with scores, facade impostor,
block merger, urban trees, the lab, the Apex block behind `?assetblock=1`.

**Phase 2:**
1. Read sheets automatically: Argilla `findSheetViews` to find the elevation, then fit the recipe (floors, bays, opening
   sizes, colours) to it by maximising the fidelity score, instead of reading it by hand.
2. Grammar: stepped setbacks (G10 levels 8–10), hipped roofs, entrance marquees, fire escapes, bronze spandrels,
   vertical Art Deco piers proud of the wall (water tanks, chimneys, penthouses, sign blocks, gables, mansards and
   chamfered/rounded corners are done).
3. Trim sheets / decals at ~512 px/m for hero-unique ornament (terracotta, clocks, marquee lettering), generated or
   painted in Tela, mapped by the family's UVs.
4. Interior-mapped glass (cube-room parallax) in place of the per-cell room colours.
5. KTX2 (BC7/ASTC) export of the generated sets for shipping; generation stays the authoring path.
6. Make `part` step and the Parts Shelf for buildings (the family is registered; the shelf preview needs tiled
   materials).
7. Roll out beyond one stretch: every generic Ironport building through the same recipe picker, impostors streamed per
   city cell.
