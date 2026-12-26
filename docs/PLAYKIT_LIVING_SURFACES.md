# Playkit Living Surfaces: design

2026-12-25. Status: step 1 is built, off by default. **Step 2 was built and measured in the lab the same day and surface memory did not earn its place: parts 2 (surface memory) and 4 (stored light) are stopped.** Results: `docs/PLAJAH_RENDERER.md`, last section. It extends the Plajah renderer (`docs/PLAJAH_RENDERER.md`).

## The idea

Most of a game world barely changes between two frames, but we shade all of it again each time. Living Surfaces gives every fixed surface a memory: what it is made of, what has happened to it, and the slow light falling on it. A frame then pays only for what changed and what moves.

It is a Playkit system, so a Plajah game gets it by using Playkit. It is not offered as a standalone engine.

## What a game writes

Names are proposed.

```ts
const world = await createPlajahWorld({ renderer, scene, camera, post, profile, seed });

world.surface('harbour-stone', {
  base:    { set: 'granite', tile: [2, 2] },
  coat:    { kind: 'none' },
  wear:    { from: 'traffic', amount: 0.4 },
  deposit: { kind: 'moss', likes: 'shade+water', amount: 0.3 },
  water:   { soak: 0.6, pool: true },
});

world.add(group);                       // fixed scenery: streamed, culled and remembered
world.weather.set({ rain: 0.7, wind });
world.touch(box, 'light');              // something changed here: refresh it
world.frame({ time, dt });
```

Four rules for the interface:

1. **A material is data, not a shader.** Today each Apex material family is rewritten by hand in WGSL, at days per family. That cannot scale to every game. One shared shader reads recipes.
2. **Defaults are good.** A game that only calls `add()` gets culling, streaming and stored light.
3. **The look belongs to the game.** Era Clash's film look stays in its own `core/post.ts`, and Lexicon's manuscript look stays in the `stylize` step of `unifiedPost.ts`. Living Surfaces supplies the light and matter beneath them, and a recipe may be flat or painted.
4. **Time and seed are inputs**, so replays, Fabula exports and tests can repeat a frame. Wear and water are visual only and never change grip, collision or anything sent over the network.

## The five parts

### 1. Visibility first

- The existing cluster culling stays. A new pass writes one 32-bit number per pixel: 9 bits of arena, 16 bits of cluster, 7 bits of triangle. This fits today's limits (48,000 clusters per arena, 124 triangles per cluster).
- Hidden surfaces then cost no material or light work.
- WebGPU guarantees only 8 storage buffers per shader stage, so one shader cannot see every arena. The screen is sorted into small tiles by arena and surface kind, and each group is shaded by its own indirect draw.
- Inside three.js: the visibility pass is submitted before three's frame. Shading happens in the existing `threeHost.ts` hook, in three's open pass, where this frame's shadow map is ready. It writes the same colour, normal, metal/rough and motion pictures as now, plus depth, so three's cars and characters sort correctly.

### 2. Surface memory

- Surfaces are divided into tiles of 64 x 64 texels with a 4-texel border, at several sizes. Only tiles that are on screen at the size needed are kept.
- Each cluster names a flat chart, and its position on the chart comes from its world position. That adds no per-vertex data. It suits walls, roads, floors, roofs and terrain.
- **Not remembered, shaded directly:** characters, cars, foliage, glass, water and small curved props.
- Each texel holds colour and wear (4 bytes), normal and roughness (4 bytes), and slow light at half resolution (8 bytes per 4 texels). That is 10 bytes a texel, or 51,840 bytes a tile.
- If a tile is missing, a coarser one is used. A surface is never blank.
- `TexturePages` (`world/renderBudget.ts`) and the fenced slots in `strata/atlasPageCache.ts` already solve eviction. The new work is filling tiles on the card instead of from a download.

| Pool | Memory | Meant for |
|---|---|---|
| 1,024 tiles | 53 MB | 720p, phones |
| 2,048 tiles | 106 MB | 1080p |
| 4,096 tiles | 212 MB | 1440p and up |

This assumes about three times as many tiles as a perfect fit (506 at 1080p). That factor is a guess, and the first thing the lab must measure. The pool must be paid for by removing other memory, because Apex already fills an 8 GB card.

### 3. Matter

- Five layers in a fixed order: base, coat, wear, deposit, water.
- Slow maps say where things happen: sun hours, rain exposure, water flow, traffic and touch. The World Compiler bakes them; the game can add to them, such as tire tracks and footprints.
- Rain wets a surface by exposure and soak, runs along the flow map, pools in low spots and dries by sun. Only tiles whose state changed are rebuilt.
- When fine relief gets too small to see, its spread is added to roughness. Distant brick and asphalt then keep the right sheen instead of shimmering.
- Close up, relief comes from the height picture. True displaced geometry waits for the native renderer.

### 4. Light

| Light | Where it is worked out | When |
|---|---|---|
| Sky, bounce, fixed lamps | Stored on the surface | When the source changes, or in rotation |
| Sun and its shadow | Per pixel | Every frame |
| Headlights, muzzle flashes, spells | Per pixel | Every frame |
| Bounce from moving lights | `NightField` grid | Every frame |
| Reflections | Screen, then nearest probe | Every frame, sharpest on wet and glossy surfaces |

- Stored light is fed by what exists: `radiance/`, `nightField.ts` and the environment map.
- Stored light holds only light without direction. Highlights are always worked out live, or they would stick to the wall as the camera moves.
- Each stored value has an age. `touch()` and moving large objects mark tiles stale, and stale tiles go to the front of the queue.

### 5. One budget

- The order of work is: visible, then stale, then large on screen, then moving or in the centre of view.
- The card's work is limited by measured card time where the browser gives it, otherwise by a fixed tile count per tier. `FrameBudget` measures only the time between frames, so it must not be used as card time.
- Under pressure, refresh slows first, then tile sharpness, then resolution. The world and its objects do not change.
- Camera cuts get a short boost. A video export waits until every visible tile is fresh.

## Which devices get what

| Device | Gets |
|---|---|
| Phones and older integrated graphics, WebGPU | Visibility, small pool, recipes with base and water, slow refresh |
| Current integrated graphics, Apple silicon | All five layers, 2,048 tiles |
| Discrete cards | 4,096 tiles, faster refresh, sharper reflections |
| WebGL only | three.js as today, with recipes baked down to ordinary textures |
| Native desktop, later | Ray tracing and displaced geometry |

On phones the extra full-screen pass may cost more than it saves, because their graphics chips already skip hidden pixels. If a phone test shows that, phones keep surface memory but draw directly.

## What it does for each game

| Game | Fit today | Needed first |
|---|---|---|
| Apex | Best. City, curbs and utility pieces already use the renderer behind `?pjcity=1` | Real-screen playtest of that switch |
| Era Clash 3D | Good for villages and castles | Reversed depth. Its larger costs are shadows and about 1,030 skinned meshes, which this does **not** fix |
| Ravencrest | Good for stone, streets and rain | Reversed depth |
| Rift Realm | Good for ground and ruins, not foliage or creatures | Terrain charts |
| Lexicon | Partial. The manuscript look hides much of it | Optional; try last |
| New Game Studio games | On from the start | The interface above |

Reversed depth is the first job for "every game": `threeHost.ts` stops with an error in any game that uses it.

## Build order

Each step stays off by default until it passes. Every comparison alternates on and off within one running session, because this laptop's speed changes between runs.

1. **Open the door.** Reversed depth, and one general material with pictures and a colour per placement. *Passes when* one fixed scene in Era Clash 3D matches three.js in pictures. **Done 12-25**: `docs/PLAJAH_RENDERER.md`, "Era Clash 3D".
2. **Lab: a wet city block at night.** Visibility pass and surface memory for walls and road. *Passes when* total frame time is lower than the current renderer's, the pool stays within its limit, and no stale light is visible at driving speed. **Run 12-25, did not pass.** Shading only what is in front, plus lamp lists, was faster than memory and exact; memory lagged at driving speed. In Apex itself those two gained nothing (`docs/PLAJAH_RENDERER.md`, last section): triangles are the cost there.
3. **Matter.** Recipes, rain and wear on the same block. *Passes when* Kenne prefers it side by side, day and night, wet and dry.
4. **Two games.** The same Playkit code in Apex and Era Clash 3D, with no game names inside Playkit. *Passes when* both gain on a real screen, including the Intel graphics.
5. **Default.** On for new Game Studio games, then for the others one at a time, with a switch to turn it off.
6. **Later.** Moving things, a neural clean-up pass, and native ray tracing.

If step 2 fails on speed, stop there. Step 1 and the recipes are still worth having with the current renderer.

## Risks

| Risk | Answer |
|---|---|
| Memory on an 8 GB card | Fixed pool; measured with `vramTally.mjs` before and after |
| Light trailing behind changes | Age on every tile, `touch()`, live sun and highlights |
| Visible seams between tiles or charts | 4-texel border; seams checked in the lab with a moving camera |
| Fast cameras need many new tiles at once | Coarse tiles first, prefetch along the direction of travel |
| three.js upgrades break the hook | Still one file, `threeHost.ts`, with its own test |
| More shader builds | One recipe shader; the number of variants is capped and tested |

## What is new, and what is not

Visibility buffers, virtual textures, surface light caches and layered materials are established techniques. The combination is ours: one surface memory shared by matter, light and budget, in a browser, behind one small interface for every game. We have not searched for prior work or patents, so do not advertise it as a world first.
