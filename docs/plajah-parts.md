# Plajah Parts — game parts written as code

Status: first pass (2026-12-01). Engine: `playkit/parts/`. Make route: `services/make/parts.ts` (+ `partStore.ts`).
Lab: `parts-lab` (:4394, `/parts-lab.html`). Tests: `npm run test:parts`.

## Why code, and where it stops

An agent writing geometry as code (the "Blender Python builds a car" demo) is the wrong tool for hero shapes that
must match reference art: a code-lofted Apex Sovereign body scored 80% against a 95% gate. It is the right tool for
hard-surface parts with clear structure: weapons, cosmetics, props, mechanicals, damage pieces. Those come out
deterministic, parameterised, budgeted and checked, with no artist and no paid generation.

Out of scope: characters, creatures, anything organic, cloth. Those stay with Character Forge and the art loop.

## Decision: inside Make, engine core in playkit

Parts are a new Make step kind, `part`, not a parallel system. Make already has the request → plan → run →
history shape, the room contracts and the "never spend without a yes" rule; a part is just a step that always
runs **on this device, free** (`route.ts`: even in Cloud mode and on the web, because it is code). The geometry
itself lives in `playkit/parts/` so every game can rebuild a part at load time from its recipe (a few hundred
bytes) instead of shipping a GLB.

```
"rune-etched bone dagger, 40 cm, Void Stalker tier"
   └─ services/make/parts.ts  parsePartRequest → recipe {family, params, seed}
        └─ Make planner: one `part` step (rules; the model planner may also emit one, clamped to the schema)
             └─ runner → withParts(local) → playkit/parts buildPart → validatePart → exportGlb + manifest
                  └─ partStore.savePart → cloud (creative project `game-part` + users/{uid}/make/parts/{id}.glb|.json)
```

## The part format

| | |
|---|---|
| Recipe | `{ family, params, seed }`. The source of truth; everything else rebuilds from it. Params are clamped and snapped to the family's definitions; the seed varies only small detail (rune glyphs). Same request words → same seed. |
| Generator | `family.id` + `family.version` (bump when output changes for existing recipes). |
| Frame | metres, +Y up, +Z forward. Weapons: grip at the origin, +Y toward the tip/head, edge or strike face +Z. Props stand on y = 0. Pauldrons are built for the left shoulder (+X outward); the manifest says `mirrorX`. |
| Materials | shared library (`materials.ts`): plain PBR numbers that map 1:1 to glTF and `MeshStandardNodeMaterial`, plus an optional TSL look (`tsl.ts`: runePulse, grain, hammered, weave; ALU only, no textures, no per-pixel noise). Palettes take their glow from each vessel's `primaryColor` in `games/rift-realm/src/vessels.ts`. |
| LODs | the generator runs again at detail 1 / 0.5 / 0.25 (fewer segments, not decimation). LOD2 drops `minor` trim; LOD1 drops it only if over its share. |
| Collision | compound primitives (box, capsule, cylinder, sphere) in part space, Rapier-ready. Cosmetics get a fitted box. |
| Sockets | named frames: `grip`, `grip_off` (two-handed), `sheath`, `hip` / `back` (stow), `tip` (FX, spell origin), `shoulder`, `neck`, `chest`, `ground`, `handle`, `light`, `lid`. A moving part (chest lid, lantern hoop) is a group pivoting at the socket of the same name; games turn it about its local X. |
| Budget | per class × GPU tier (`budget.ts`). Baseline `low` = Intel Arc iGPU in a browser at 60 fps: hand 2.5k tris / 4 draws, large 4k / 4, cosmetic 1.5k / 3, prop 2.5k / 4; `high` roughly 2.5×. LOD1 gets 50%, LOD2 25%. Numbers are per unique part: identical parts must be instanced. Over the draw limit, the builder folds the most similar materials together (gem into glow, gilt into steel) and records it in `remaps`. |
| Texture | reserved: v1 materials are untextured; the budget already counts KTX2 tiling sets for when they arrive. |

## Checks (`validate.ts`)

Every build, every LOD: watertight (each directed edge once, its reverse once), no zero-area triangles, every
shell outward (positive volume), inside budget, LODs get lighter, required sockets present / on the part / unique /
every moving group has its pivot, mirror symmetry where the family declares it (seeded glyphs and twisted shafts
excepted and marked), collision covers ≥ 90% of the surface without reaching past it, and determinism (rebuild →
same hash). `makePart` refuses to export a part that fails any check. A seeded fuzz (random params, both tiers) runs
in the tests; a 1,120-build fuzz was clean before commit.

## Files

| File | Job |
|---|---|
| `playkit/parts/types.ts` | Recipe, family, piece, socket, collision, LOD types. |
| `math.ts` / `mesh.ts` | vectors, seeded random, stable hash; closed primitives (loft with ear-clipped caps, sweep with parallel-transport frames, lathe, bevelled box, extrude, torus). |
| `families/*.ts` | 8 generators: blade, haft (axe/hammer/mace), bow, focus (wand/staff) · pauldron, clasp/amulet · chest/crate, lantern. `common.ts` = oriented boxes, rune glyph rows, palette params. |
| `build.ts` | weld, creased normals, box UVs, LODs, draw fitting, hash. |
| `validate.ts` | the checks above. |
| `export.ts` | hand-written GLB (MSFT_lod, socket nodes, pivot nodes, KHR_materials_emissive_strength) + manifest `plajah.part/1`. Byte-identical for the same recipe. |
| `three.ts` / `tsl.ts` | three.js adapter for `three` or `three/webgpu` (THREE.LOD, shared materials, socket objects, `attachToSocket`, overlays); TSL looks. |
| `services/make/parts.ts` | request words → recipe; `wantsPart` (a part vs a picture of one); `withParts` executor wrapper; `makePart`. |
| `services/make/partStore.ts` | cloud save (below) and "add to the Studio library" for admins. |

## Saving (sync everywhere)

`savePart` writes the GLB and manifest once, content-addressed, to `users/{uid}/make/parts/{partId}.glb|.json`
(octet-stream: the owner path accepts it; `model/gltf-binary` is not a listed media type in storage.rules), then
syncs the record (recipe + manifest + file URLs) as creative project kind `game-part` through
`scheduleCreativeSync`, so it is versioned, survives offline, and lists on every signed-in device
(`listSavedParts`). The production Make engine (`components/make/realEngine.ts`) saves every part it builds.
Signed out: the part works in the page and nothing is saved. `addPartToStudioLibrary` puts it on the Game Studio
shelf (pipeline `make-code`, recipe in settings); that shelf is still the admin machine's disk.

## Viewing them: the parts shelf

Photos › Made has a **3D parts** tab (`components/parts/PartsShelf.tsx`, mounted by `appMake.tsx` with
`partsSource={cloudShelf}`). Saved parts are grouped **Weapons → Cosmetics → Props**, then by family (Blade,
Hafted weapon, Bow, Focus, …), newest first, with counts on the filter chips and search over names, families and
palettes (names carry the palette: "Bone dagger, 40 cm · Void Stalker"). Each card shows a cover rendered at save
time (`playkit/parts/thumb.ts`, stored as `{id}.png` and the creative project's cover); parts without one get a
thumbnail rendered in the page from the recipe. Picking a part opens the inspector: a 3D view (drag to turn,
sockets / collision overlays), checks, triangles per LOD, draws, sockets, size, and Download GLB / Manifest /
Copy recipe. The list is one query (`listCloudProjects('game-part')`; the family comes from the id), and a part
is loaded only when opened. Grouping and search are pure (`services/make/partShelf.ts`, tested). Lab:
`/parts-shelf.html` on the parts lab server, over a browser-local shelf the lab's "Save to shelf" fills.

## Not done yet

- Make's thread shows a part as a card (name, triangles, checks, Download GLB); the 3D view lives on the shelf.
- The shelf has no delete or rename yet, and no "use in a game" action beyond copying the recipe.
- No in-game consumer yet: Vesselbound's `loadouts.ts` still loads its sculpted GLBs. Next: a loot entry that names
  a recipe instead of a URL, built at load with `partObject` and instanced.
- Item names and lore are placeholders. Vesselbound has no item tiers in canon; "Void Stalker tier" sets the
  palette only, and the planner says so.
- No art-fidelity score: parts here have no reference art. If a part must match a sheet, it goes through the art
  loop like everything else (≥ 95%).
- An agent writing *new* families (code) is the next step: each new family must pass the same checks and the fuzz
  before it is registered.
