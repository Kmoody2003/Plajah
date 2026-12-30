# Playkit ground

Our own ground for every Playkit game: snow, mud and other surfaces with real relief that take footprints and tyre ruts. Native WebGPU, no three.js, no outside code.
State on 2026-12-28: a test scene (`labs/ground`), Era Clash 3D's first chapter, Apex (rally roads, verges, gravel traps) and three Rift Realm maps (snow, mud, ash). Not tried on a real phone.

## How it works
- **Recipe** (`recipes.ts`): a ground as data: colours, relief, softness, rim, water, grip, footstep sound. `bake.ts` turns it into repeating tiles.
- **Marks** (`marks.ts`): kept as strokes, not pictures. The card draws them into 4 m squares (225 held at once); a dropped square is redrawn from its strokes. The game asks the same strokes (`PlayGround.at`), so it never waits for the card.
- **Rings** (`renderer.ts`): a fixed number round the viewer, each with cells twice the size; blocks out of view are skipped.
- **Shape first** (`tier.late`): the rings lay down depth, then each pixel is shaded once. Off on phones.

## The eight recipes
snow, mud, dirt, gravel, sand, turf, litter, ash. Turf, sand and litter are "torn" grounds: the game keeps its own surface and ours shows only where something has broken it. `litter` is written but no game uses it.

## Tiers
| | finest cell | marks | clods shade each other | memory |
|---|---|---|---|---|
| high | 2 cm | 1.6 cm | yes | 72 MB |
| mid | 4 cm | 3.1 cm | no, marks only | 26 MB |
| phone | 8 cm | 6.3 cm | no | 15 MB |
| low | terrain's own shape | 6.3 cm, shading only | no | 14 MB |

## Measured (laptop, 4 samples a pixel, following the walker, median ms on the card for the whole ground)
| | high | mid | phone tier | low |
|---|---|---|---|---|
| NVIDIA 1920x1080 | 0.87 | 0.59 | 0.47 | 0.34 |
| Intel 1280x720 | | 1.0 to 1.8 | | 0.55 |
| Intel 1920x1080 | | 2.0 at full clock, 7 to 8 when it slows | | 1.9 to 5.7 |

First version: high 1.84 on NVIDIA, mid 12.1 on Intel. Drawing marks: under 0.01 ms NVIDIA, about 0.02 ms Intel (few valid readings there). Game thread: 0.1 to 0.3 ms.
Drawn depth against what the game is told: median 2 mm, worst 20 to 27 mm (treads and crumbled edges are drawn only).

## In a three.js game (Era Clash 3D)
- `threeLayer.ts` lays the ground over the terrain a game already has, as a node material, so the game's sun, shadows, sky, fog and effects apply. It reaches 21 m from the player and thins into grit by 29 m.
- `landWindow.ts` asks the game one question (`GroundUnder`: height, slope, bare earth, open to the sky, dip) for a 64 m square, 25 cm apart, and scrolls it.
- Three grounds can meet at a place: snow over earth, and earth going from dry (`DIRT`) to mud with the rain. Water stands in ruts, hollows and prints.
- Tiles are made ahead of time: `npm run bake:ground` writes one file per ground, `public/games/shared/ground/<name>.bin` (1.1 to 1.3 MB each); a game fetches only the ones it uses. Run it after changing a recipe or its shape.
- `games/era-clash-3d/src/softGround.ts`: asks the shared `Footsteps` (`playkit/world/ground/footsteps.ts`) for prints from the real foot bones, one a stride where no skeleton can be read, and a dent where a body falls. Under bare earth the terrain gives way 7 cm. Snow fills prints as it falls.
- `?ground=0` turns it off, `?gtier=high|mid|phone|low` picks a tier, `?resmin=` holds the resolution for timing.

Whole-frame time on the card, ground on against off, same view, turn about (dev build, one run each):
| | on | off |
|---|---|---|
| NVIDIA 1600x900 high, mud | 25.8 ms | 24.5 ms |
| NVIDIA, snow | 21.4 | 20.8 |
| NVIDIA, town in snow | 17.1 | 16.8 |
| Intel 1280x720 medium, snow | 33.7 | 37.9 (it hides the heavier terrain shader) |

Game thread 0.05 to 0.3 ms.

## In Apex
- `games/apex/src/tyreGround.ts`: one layer, several grounds by place (rally road, shoulder, gravel trap, grass, sand, derby mud). Nothing is drawn on tarmac or kerbs. Off in headsets and on WebGL.
- Loose roads and gravel sink 4.5 cm near the car so ruts have depth, but only once the layer has really been drawn (`layer.settled`): Apex builds shaders in the background, and sinking earlier leaves a hole.
- Gravel traps now report `sand`, so they slow a car like deep sand. Before, they drove like a gravel road.
- The publishing test run has a rally stop, so the layer's shaders are in the recorded list. Pictures: `games/apex/tools/perf/tyreGroundShots.mjs`.

Finished build, whole frame, on against off taking turns (NVIDIA, 1600x900, one run): rally 204 / 198 ms, gravel trap 106 / 103, tarmac 142 / 139. The spread inside each is 30 to 100 ms, so this shows no large cost and nothing finer. Game thread 0.05 to 0.08 ms.

## In Rift Realm
- `games/rift-realm/src/softGround.ts`; a map says what lies on it with `group.userData.softFloor`. Citadel snow, marsh mud, Compound ash.
- Elderwood was tried with leaf litter and taken out: grass, roots and pools cover the floor, and on against off could not be told apart.
- Pictures and timing: `node games/rift-realm/tools/groundShots.mjs <outDir> glacial,marsh,volcanic [--bench] [--gpu=intel]` (dev server on 4345).

| whole frame, median ms (dev build, one run) | on | off |
|---|---|---|
| NVIDIA, snow | 15.7 | 15.8 |
| NVIDIA, ash | 31.2 | 30.3 |
| Intel 1280x720, snow | 34.6 | 33.2 |

The phone and low tiers draw correctly there on the NVIDIA chip. That checks the picture, not a phone's speed.

## Not done
**Real phones**: skipped for now, so speed on a phone is unknown. Palmares. Hoof prints: horses only appear in Era Clash's film. Roofs, bushes and props do not carry snow. Rust version of the marks. Headsets, WebGL. Grip and footstep sound do not read the ground yet.

## Tools
`node labs/ground/run.mjs <outDir> "<query>" shot:high:walk,prints bench:high,mid:walk:60 agree:high:40` ("intel" in the query picks the built-in graphics; `mid@shadeSteps=0` tries a changed tier).
Tests: `npx tsx --test tests/playkitGround.test.ts`.

Era Clash pictures and timing: `node scripts/eraclash3d/groundShots.mjs <outDir> snow,mud,dirt,town "resmin=900" bench` (dev server on 4340; `GPU=intel` for the built-in graphics).
