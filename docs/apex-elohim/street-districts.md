# Street districts and their temporary courses

Written 2026-12-25. Plan: `games/apex/tools/plan_street_districts.py` → `region/district_roads.json`.

**The rule.** A street course is a lap plotted along streets that exist for another reason. The streets are laid first: where people arrive, park, deliver and work. Barriers, tyre stacks, stands and gates belong to the race weekend and are gone in free roam. A short version runs inside the main lap with different detours, so the two never cut across each other's walls.

| Course | Streets it borrows | What they do the rest of the year |
|---|---|---|
| Civic Riverfront Street Circuit | Riverwalk Drive, Monument Street, Civic Boulevard, Amphitheatre Way, Crown Avenue, Museum Street, Opera Place | The way to the riverwalk, beach, amphitheatre, museums and opera. Every hall has a car park behind it and a drive to a street. |
| Riverwalk Arts Short Course | Riverwalk Drive, Monument Street, Civic Boulevard, Amphitheatre Way | The same lap, turned back at Amphitheatre Way. |
| Harbor District Street Circuit | Harbor Boulevard, Breakwater Road, Wharf Road, Terminal Road, Cooper Street | The port's truck roads. While the course is closed, trucks use Depot Road and the Terminal Flyover, so the yards keep working. |
| Ironworks Industrial Circuit | its own line, unchanged | The public road round the steelworks. The works' gate road, weighbridge and dispatch gate meet it at gates in the race wall. |
| Belle Isle Street Circuit, Heritage Course | Sunset Drive, Casino Way, Central Avenue, Handball Way, Loiter Way, Picnic Way, Strand Drive, Fountain Drive | The island's park roads, on the real island's plan from OpenStreetMap. |

**The riverfront** (`src/riverWalk.ts`, `src/civicRiverfrontPark.ts`, `tools/plan_seawall.py`): a continuous river wall, a timber boardwalk on the water, a stone promenade with palms, overlooks, cafés and pergolas, lawns and gardens behind it, two boat basins and a sand beach.

**The port** (`src/harborYards.ts`, `tools/plan_harbor_yards.py`): a container yard with gantry cranes and a bulk yard with tanks and stockpiles, each fenced with a gatehouse on Wharf Road.

**Order to rebuild the data:** `plan_seawall.py` (always restarts from its backup), `scripts/games/packApexHeight.mjs`, `plan_street_districts.py`, `plan_district_sites.py`, `plan_harbor_yards.py`, `plan_plaza_aprons.py`, `plan_landscape.py`, `plan_street_edges.py`.

**Traps found**
- Every road that anything joins must be given to `repairNetworkAsync` as `fixed`. The district streets were not, so all their driveways counted as islands and were dropped.
- `joinRoadEnds` is for two mountain roads meeting in a V. Streets (`civic`) are left out, or it puts a 16 m switchback in the junction.

**Sources.** Island roads and shore: © OpenStreetMap contributors (ODbL). Course layout checked against Wikimedia Commons "Detroit Grand Prix on Belle Isle 2015.svg" (CC BY-SA 3.0). In the game it is always "Belle Isle Street Circuit"; no event or sponsor names.
