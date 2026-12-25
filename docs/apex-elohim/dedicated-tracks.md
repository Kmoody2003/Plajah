# The three dedicated tracks

Written 2026-12-25. Plan: `games/apex/tools/plan_tracks.py` → `region/track_roads.json`; dressing: `src/lumina/trackDressing.ts`; lap measurements: `tools/track_eval.py`, AI races: `tools/courseRace.ts`.

These are permanent: kerbs, run-off, walls, marshal posts, boards, stands and a paddock on a public road stay all year. The barrier gates close for a race.

| Track | Length | Why it is there | What it asks of a driver |
|---|---|---|---|
| Vintner's Vale Circuit | 4.7 km, 9 corners, clockwise | A club circuit since 1958 on the service roads of a hill estate east of Lumina. | Wide and forgiving. A blind crest at Press House, esses down through the vines, a hairpin at the foot of the hill. |
| Strait Point Circuit | 5.7 km, 9 corners, anticlockwise | The old coast-guard road along the lake bluff and over Signal Hill. | Two hard stops, a 45 m climb, and a downhill run to Bluff Hairpin. |
| Fjordgate Ring | 10.3 km, 37 corners, clockwise, 420 m of climbing | The mine's haul road over the mountain, from the canyon mouth to the head of the fjord and back along the gorge rim. | Save the brakes: the last third falls 400 m. |

**Corner names**
- Vintner's Vale: Gatehouse, Press House, Chapel Row, Trellis Esses, Cellar Drop, The Cellar, Oak Barrel, Harvest.
- Strait Point: Lantern, Keeper's Kink, Foghorn, Signal Hill, Saddle, Lookout, Plunge, Breaker, Bluff Hairpin.
- Fjordgate: Pass Bridge, Timberline, Powder House, Fjord Head, Skywall, Cairn, Summit, Avalanche, Second Bridge, Gorge Rim, Eagle's Drop, Haul Road, Mine Gate, Valley Right.

**Checks**
- `node scripts/apex-hold.mjs <jobs>` keeps one game page open; then `node scripts/apex-held.mjs <jobs> probe id,id` finds anything standing on a course, steps and over-steep places in seconds, and `… lap id` drives it.
- The probe reads the highest surface, so a bridge crossing over a course shows as a 7–8 m step. That is expected at Strait Point's service bridge, the Terminal Flyover, Ironworks' highway bridge and Fjordgate over the Superior Range road.


## Walls and rails

- On level ground the concrete wall stands past the run-off (`face`). Where the ground falls away more than 2 m beside the road, a guardrail stands at the edge
  of the asphalt instead (`scenicRoads.ts`, `railOff`), and no concrete is built where it would hang in the air (`lumina/courses.ts`).
- `railRoadIndex` leaves a permanent track out of the list of courses. With it in, the track's own course counted as a road crossing it and cut away every rail.
- `scenicRailHit` walks the way a car came since the last frame, so a slow frame cannot carry it through a rail.
- The rail stands wherever the ground falls more than 1.2 m, never opens for fewer than 16 posts between two such places, and opens only for a road at its own
  level (the paddock access roads); a road passing under a bridge does not open the rail above it.
- The hidden back roads are planned when the game starts; `planHiddenRoads` is given the tracks as ground to keep off (`keepOff`), 40 m either side.
