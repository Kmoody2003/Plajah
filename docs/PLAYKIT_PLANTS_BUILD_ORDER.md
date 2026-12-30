# Plants in Playkit: build order

**Goal (2026-12-29):** huge amounts of dense plant life inside the frame time, in every game: better city grass and planting, high-quality models and pictures that load as the camera gets close, leaves and branches lit from within to the standard of our skin, real roots, and a plant simulation underneath, so ecosystems behave like living ones.

**Rule for every step:** a frame-time limit on the NVIDIA laptop and an Intel chip, pictures compared before and after, no popping in view. Time saved is spent on more and better plants.

## What we have (survey, 2026-12-29)

- `services/vegetation/` is the shared system: grown trees, grass, shrubs, fungi, bark, wind. Rift Realm and Lexicon use it. Apex, Era Clash and Ravencrest have their own; Museion has its own grower.
- `services/terrain/eco` places plants by height, slope, wetness and competition for spots, once, at load. Only Rift Realm uses it.
- Leaf light is an added glow, not real light: leaves in shadow can still glow, and most have no thickness. Our skin works inside the lighting itself.
- Roots are a flare at the foot of the trunk; city trees have none.
- Not there at all: plant culling on the graphics card, close-up models and pictures that stream in, any growth, ageing, water or competition over time.
- The Plajah renderer draws no plants yet.

## Order

1. **Many shapes in one draw.** `playkit/render/manyShapes.ts` + `pictureLayers.ts`: all grown trees, tree cards and palms of a map in a few draws. In Apex first. This is the layout step 2 needs.
2. **The graphics card picks the plants.** Position, distance step and visibility of every plant decided on the card, written into step 1's table. Plants behind buildings and hills are skipped. Then grass, shrubs and flowers join. *Done when:* ten times today's plants near the camera at the same frame time.
   **Built 2026-12-29** for grass, verge plants, crops, ferns, flowers, shrubs and rocks: `playkit/render/plantField.ts`, density in `CARD` (`games/apex/src/vegetation.ts`), `?plantcard=0` goes back. Within 60 m: 4,646 to 47,488 plants at the cliff raceway, 3,418 to 40,278 on the riverfront; all plants drawn alone take about 1 to 2 ms on the NVIDIA laptop (0.7 to 2 ms before). Blades have real widths near the eye and no holes in them. **Left:** grown trees, tree cards and palms are still picked on the processor; the cost on an Intel chip is not measured; where plants may grow is still worked out while playing (about 1 s for a whole surroundings) and belongs in the World Compiler.
3. **Leaf light.** One two-sided leaf model inside the lighting: what reflects, what passes through, by thickness, green, water and veins; shadows count. Shared by trees, shrubs and grass; built the way `playkit/character/skinLight.ts` is. *Done when:* backlit leaves glow only where sun reaches them, and photo comparisons beat today's.
   **Built 2026-12-29** in Apex for grown trees, tree cards, shrubs, ferns, flowers, crops and grass: `playkit/render/leafLight.ts` (`lightAsLeaf`), checked against its own numbers on the card by `node labs/leaves/run.mjs`; `?leaflight=0` goes back to the painted glow; pictures and cost with `games/apex/tools/perf/leafCheck.ts`. All leaves drawn alone on the NVIDIA laptop, one run each: 10.8 ms against 11.0 before in the woods, 5.4 against 4.5 on the riverfront. **Left:** veins are only on grass (the middle rib) until step 4 brings leaf pictures with veins; compared by eye with how leaves behave, not yet beside measured photographs; the cost on an Intel chip; Apex's palms and the other games (step 8).
4. **Close-up quality on demand.** Real leaf shapes, twigs and bark relief for the nearest plants, streamed with Playkit's packs and dropped when left behind, blended in without a pop. *Done when:* a leaf at arm's length holds up, within a fixed memory limit per device.
5. **City planting.** Lawns with mown edges and wear, verges, tree pits, hedges with leaves instead of boxes, beds with more species, all swaying and lit by step 3. Every plant has a reason to be where it is.
6. **Roots.** Grown with the tree: surface roots that follow the ground, lifted paving, roots showing in banks and cuts, tree pits that fit them.
7. **The living simulation.** Each plant has age, size, health, water and light; soil holds water and food. Plants shade and crowd each other, seed, age and die. Runs slowly off the frame in Rust (with a TypeScript fallback), at a map-square level far away and per plant nearby. It drives what steps 2 to 6 draw. Starts from `services/terrain/eco`.
8. **One system.** Era Clash, Ravencrest, Rift Realm and Museion move over, the parallel systems are retired, and the Plajah renderer draws the plants.

Steps 2 and 3 do not depend on each other. Step 7 can start any time after 2.
