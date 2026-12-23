# Era Clash 3D: the castle and the town's buildings (architecture spec)

Kenne, 2026-12-22: the castle needs a huge architectural upgrade, above all the parts that hang in the air; it must be historically accurate; every building in Era Clash must reach the same level of architectural detail, with physical base materials weathered to photoreal.

## What was wrong (audit, `era-clash-review/arch/before`)

| Fault | Cause |
|---|---|
| Three corner turrets hang off the hill | 44–47 m out with 8 m half-width bases, on a 46 m radius hilltop that drops 10 m beyond its rim |
| The bailey is a perfect circle | Castle walls are straight runs with corners; a turret needs a corner to stand on |
| The keep is one tier copied five times, 58 m tall | Taller than any keep that survives (Himeji: 46.4 m with its base) |
| The keep's door is a box pasted on a slope | No entry building, no way in |
| The gatehouse floats on four thin posts | Its upper storey should bear on the stone abutments either side |
| Stone smears in an X on the slopes | Triplanar projection on a battered face |
| Gable ends are solid tile | The roof was one extruded prism |

## The model: a borogata keep of the 1590s

The period audit (`era-clash-3d-era-accuracy.md`) puts the town in the 1590s. The nearest real castle is **Matsumoto** (keep begun 1590).

| Element | Evidence | Built as |
|---|---|---|
| Borogata: a small watchtower on a big hip-and-gable hall | Listed for the keeps before Sekigahara: Matsumoto, Okayama, Hiroshima [1] | Two broad storeys under a great irimoya, then a stepped tower |
| White plaster above, black-lacquered boarding below, where the eaves do not cover it | [2] | `board` to about 60% of each storey, `plaster` above |
| Walls about 29 cm thick, mud on a lattice under white plaster | [2] | Windows and loopholes are real recesses; flaked plaster shows the mud |
| Ishi-otoshi at the corners and the middle of each first-floor wall | [2] | Splayed bays over the edge of the stone base |
| Attached entry tower (tsuke-yagura) | [1], [3] | Forebuilding on its own stone base; the quest door is in it |
| Only gables that crown a roof: irimoya, chidori-hafu, kara-hafu; gegyo pendants; shachi on the ridge | [1], [2], [4] | Each gable's ridge runs back into the wall or roof behind it |
| Dry stone, concave batter, nearly vertical near the top | [5] | `ishigaki()` profile |
| Alternating long and short corner stones (sangi-zumi) | [6] | Modelled quoins, following the curve |
| Turrets stand at wall corners and over gates | [7] | Four sumi-yagura, each flush with a corner of the rim |
| Masugata: two gates at right angles round a square court | [7] | Kōraimon outside, yaguramon inside, turned 90° |
| Townhouses: shingle or board roofs held by stones, exposed timber frame | [8] | Modelled battens and stones; tile kept for temple, kura and castle |

**Sources:** [1] [Tenshu, Japanese Wiki Corpus](https://www.japanesewiki.com/building/Tenshu.html). [2] [The Great Keep, Matsumoto (MLIT)](https://www.mlit.go.jp/tagengo-db/common/001652756.docx). [3] [Matsumoto Castle](https://en.wikipedia.org/wiki/Matsumoto_Castle). [4] [Himeji keep, Hyogo study guide](https://www.hyogo-c.ed.jp/~rekihaku-bo/historystation/sp/rekihaku-db/castle/himeji/ca1_en.html). [5] [Ishigaki, JAANUS](https://projects.mcah.columbia.edu/jaanus/record/ishigaki). [6] [Stone walls, Himeji (MLIT)](https://www.mlit.go.jp/tagengo-db/en/R1-00697.html). [7] [Japanese castle](https://en.wikipedia.org/wiki/Japanese_castle). [8] [Machiya, JAANUS](https://projects.mcah.columbia.edu/jaanus/node/2637).

**Not found in a source, so our own judgement:** exact loophole sizes, storey heights, the angle of the batter, dobei brace spacing. They follow the ken (1.82 m) and what a person needs.

## The council's rules

The Plajah Architecture Council (`services/architecture/architectureCouncil.ts`) generates Detroit and New York towers, so its generator does not fit a Japanese castle. Its directors' standards do, and they are used here as the review:

1. **Structural (Takahashi: "zero floating foundations"):** every storey stands on the one below or on stone, and stone goes into the ground. Checked by `scripts/eraclash3d/checkCastle.ts`.
2. **Heritage (Vance):** period proportions on the ken; no part without a use.
3. **Skyline (Sterling):** no tier repeats another.
4. **Materials (Lindqvist):** scanned PBR surfaces; weather where water really goes.
5. **Ground plane (Osei):** the way in can be walked and read.

## Plan (castle-local metres, +z toward the town, yard at 0)

- **Rim:** (38, 40) (16, 40) (16, 46) (−38, 46) (−38, −14) (−34, −14) (−34, −38) (38, −38). The jogs give flanking fire along the wall.
- **Keep:** stone base 25.5 × 21.8 m at the top, 13 m high. Five roofs, about 44 m to the shachi.
- **Way in:** road → kōraimon on the front wall → masugata court → yaguramon on its side → yard → forebuilding door.

## Weathering

Shared by every building (`buildingWeather.ts`), driven by position, slope and height so nothing tiles: rain runs down walls, splashed earth at the foot, flaked plaster over mud, moss and lichen on tiles and stone where they stay damp, silvered timber, and wet surfaces while it rains.

## The town (22 December 2026)

Every building family now uses the same kit through `src/townKit.ts` (merged by surface over 120 m, close-up relief drawn within about 32 m of its 40 m cell): machiya roofs and pent roofs, the town gate, ōtemon, masugata gate, forecourt turret, samurai halls and gates, both temples, both pagodas, the bell houses, the watchtower, the stable, the water gate and every wall cap. The pyramids of fire buckets are gone (Edo period). Forecourt lanterns are halved.

## Materials (22 December 2026, to the Apex subway's standard)
Every kit surface is drawn at real size by `games/era-clash-3d/tools/arch/surfaces.py`, the way `games/apex/tools/subway/surfaces.py` draws the station: colour is measured reflectance with no light painted in, relief is a height in metres that the normals come from, roughness belongs to each stone, tile and board, and hollows lose the sky they cannot see. `src/builtSurfaces.ts` turns a set into a material; `buildingWeather.ts` then ages it where it stands.

| Set | Repeat | What it is |
|---|---|---|
| ishigaki | 5 m | split boulders in rough courses, chinked with small stones, a few with wedge holes |
| granite | 1.2 m | pick-dressed blocks: corners, sills, lanterns, the shrine |
| shikkui | 2.4 m | trowelled lime plaster; tinted, the houses' clay walls |
| kawara | 2 m | smoked round-and-pan tiles, six rolls by seven courses |
| shitami | 2 m | lapped cedar boards, soot-black, worn to brown |
| timber | 0.8 x 1.6 m | adzed wood, grain up v, tinted for posts, decks, poles and lacquer |
| hemp | 0.5 m | tent, curtain and flag cloth |
| bronze | 0.5 m | fittings and iron |

Redraw one: `python tools/arch/surfaces.py ../../public/games/era-clash/3d/assets/textures/built granite`. The difference from the subway: its light is path-traced once because its lamps never change. Outdoors the sun moves, so the game's sun, sky image and shadows light these surfaces live.

Still photo scans or sheets: thatch, board-and-stone roofs, paving, the crates, straw and spring boulders.

## Bridges, storehouses, shrine and camps
- `outworksKit.ts`: timber bridges on braced trestles with separate planks, girders and stone abutments; the kura (thick plaster, stepped eaves, hinged fire doors); stone lanterns; the torii.
- `archangel.ts`: the glade's carved figure, plinth, basin and pool. `campKit.ts`: pegged tents, field curtain, torch rack, fire and pot, rice bales, nobori.
- The era audit asked for flatter town bridges. The channel's came down from 1.2 to 0.95 m of rise; the canal's stay at 0.85, because rafts and their crews pass under both.

## Checks

- `npx tsx scripts/eraclash3d/checkCastle.ts`: every part joins the ground; no stonework stands over the drop.
- `node scripts/eraclash3d/checkRoute.mjs`: the hero's road from the town gate to the keep door, and the temple, through the running game's collision.
- `node scripts/eraclash3d/castleCost.mjs`: what the castle costs the GPU, part by part, on the bench page.
- `node scripts/eraclash3d/archShots.mjs <label> high <views>`: review shots in the game.
