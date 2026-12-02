# Plajah Motorsport Apex — the hidden life sim

**Direction (Kenne, 2026-12-01).** Apex looks like a racing game. Underneath it is a city and life simulator that players find over time. Every waterway is a fishing spot. The wilderness is for hunting. The mountains are for climbing and skiing. City courts and school fields have pickup games. The stadium hosts a football game you can play or watch. Shops, gas stations and other buildings get interiors that make sense for what they are. A population sim runs every address in the city: people, families, daily schedules and small stories playing out. A player can buy a house and live a virtual life there if they want to. Destruction derby also gets a new laser-tag mode.

## 0. Rules for the whole layer

1. **Found by playing, never pushed.** Nothing in the race menus mentions it. Each activity opens the first time you find its place: a rod rack on the pier, a ski lift, a ball on a court. A short "Discovered" card appears and adds a page to the in-game Journal. The Journal is the only menu for the life layer.
2. **The sim is the truth** (same rule as `apex_satellite_is_guide`). Activities hook into the places the world already builds (`riverfrontWorld`, `harborDetail`, `portDistrict`, `duneDetail`, `ruralDetail`, venues, `sim/zones`). No second world gets built for them.
3. **One shared rig per family.** Fishing, hunting, climbing and skiing each get one engine with data per spot, not one-off code per location. They should be built the way `venues/` and `playkit/parts` are.
4. **On foot uses the walker that already exists** (F, from `apex_wild_air_gps`). Activities start from walking up to something.
5. **In-game money only.** Houses, rods and licences are paid for with Apex credits earned in play. No real-money housing or land market (see `feedback_no_held_money`). If that ever changes, it needs its own decision.

## 1. Activities (open world)

| Activity | Where it lives now | Core loop | Notes |
|---|---|---|---|
| **Fishing** | Pier and quay (`harborDetail`, `portDistrict`), river (`riverfrontWorld`), creeks and marshes (`apex_wild_air_gps` trails), lakes, surf off the Great Dune (`duneDetail`) | Cast → drift/lure → bite window → tension minigame (line strain vs. reel) → land → log | Each body of water has a **species table** by habitat, time of day, weather and season. Boat fishing comes later. **Built from scratch** (Kenne, 2026-12-01: there is no existing fishing sim). |
| **Hunting** | North lands wilderness, forests | Track (sign, wind, sound) → stalk → shot → field dress → log | Reuse the predator/prey AI from Rift Realm (`danger/prey.ts`) and adapt it to deer, turkey and duck. Seasons and licences come from the town hall. Non-lethal **photo hunting** uses the same tracking and also feeds `photo.ts`. |
| **Mountain climbing** | Cliff raceway area, northern peaks | Route pick → handhold grid on the rock mesh → stamina and grip → summit view | Holds are generated from rock-face normals, so any steep face can be climbed. Summit markers go in the Journal. |
| **Skiing / snowboard** | Mountains (needs a snowline band in the terrain plus a lift) | Lift → choose run (green/blue/black) → carve physics → run time and tricks | Carving can reuse the tyre-model slip curves (`apex_physics_tyre_model`). Run times go on leaderboards, like circuits. |
| **Basketball** | City courts, high-school gyms and outdoor courts | Walk up → pickup 1v1, 2v2 or 3v3 against residents | Players come from the population sim (§3): the same people show up on the same court at the same hours. |
| **Football** | High-school fields; the city stadium | Field: pickup / 7-on-7. **Stadium: play "Project Freshlight", or watch a simulated game** | A watched game is a full sim with a box score, broadcast camera from `broadcastReplay`, crowd and tailgate traffic in the lots. Schedules come from the sim calendar (open question 2). |
| **Errands and jobs** | Gas stations, stores, garages | Fuel, buy, work a shift | Built on the interiors in §2. Jobs pay credits and put the player on the population calendar. |

## 2. Buildings with interiors that make sense

A **procedural interior generator** fed by the building's footprint, floor count and use (from `sim/zones` and the city plan):

- **Use templates:** gas station (forecourt, kiosk, cooler wall, restrooms), corner store, supermarket, restaurant, office floor, apartment block, house (by bedroom count), school, gym, church, garage/shop, warehouse.
- **Layout pass:** core first (stairs, lift, riser), then the corridor spine, then rooms packed by template rules (adjacency, window access, minimum sizes). Each floor is solved against the one below so stairs and walls line up.
- **Furnish pass:** props come from the existing libraries (`src/library/*`) and code-built parts. Results are seeded per address, so the same building always has the same inside.
- **Streaming:** interiors are generated only when the player gets close. The exterior keeps its current batched mesh. Windows show the interior at night.

## 3. The population sim (server-side)

The city has a **register**: every address, its household and each person in it.

- **Person:** name, age, household, job/school, home, routine, traits, relationships, car (it drives in the traffic sim already in `sim/world.ts`).
- **Schedules:** day plans on a sim clock (sleep → commute → work/school → errands → leisure → home), with weekends, holidays and events (Chora Fest, stadium games, church).
- **Mini-stories:** small story arcs run by rules: a new job, a move, a wedding, a rivalry at the court, a car that keeps breaking down at the garage. They play out over in-game days and the player can run into them or step in.
- **Where it runs:** one deterministic, seeded tick in shared TS (`games/apex/src/life/`). It runs **on the server** for the shared persistent city (Cloud Run / plajah-api) and **in the client** for offline play and for detail near the player. The server keeps the coarse state (who is where, story progress). The client fills in the fine detail (walking, animation) only near the player. LOD: far-away people are a schedule row, nearby people are an agent, and people in view are a full avatar (`plajah_avatar_system`).
- **Persistence:** the register and story state go in Firestore and cloud-sync per player world (see `feedback_sync_everywhere`).

## 4. Living there: buying a house

- Real-estate signs on houses and flats that are for sale in the register. Walking in shows the generated interior and the price in credits.
- Owning a home gives a spawn point, a garage for your car collection, furniture placement (code-built parts), and neighbours who know you.
- Later: rent, a job ladder, family/roommates, a home business.

## 5. Destruction derby: **Laser Tag** mode

A new mode in `venues/derbyGame.ts`, next to the classic last-car-running mode.

- Every car has a roof-mounted emitter (forward cone) and hit sensors (front/sides/rear panels).
- **Tag:** hold your aim on a rival inside range and cone for 0.4 s, or **ram** them, which gives a double tag. Tagged cars stop shooting for 3 s and their lights flash.
- **Scoring:** points for each tag, with a bonus for rear tags. The round is timed (3 min). Modes: free-for-all, teams (red/blue paint from `PAINTS`), capture the flag (a beacon on the car's roof).
- **Arena pickups:** shield, rapid-fire, EMP pulse that stops all nearby emitters, and a boost pad.
- **Damage:** body damage still builds up from rams (`carKit` dents). At 0 hp a car is out, or it respawns, depending on the mode.
- **AI:** add an `aim` state to the current `charge / backoff / reverseRam` modes, so bots circle to line up a shot instead of always ramming.
- **Visuals:** beam lines, neon hit sparks and arena blacklight at night through the existing post stack.

## 6. Build order (proposed)

1. **Derby Laser Tag**: BUILT 2026-12-01 (`venues/laserTag.ts`, `venues/laserFx.ts`, `tests/laserTag.test.ts`). Free-for-all at Otter Creek, teams at Port Branch. Capture the flag and night blacklight not done yet.
2. **Fishing engine + species tables**: BUILT 2026-12-01 (`src/fishing/`: species.ts 19 Great Lakes species, habitat.ts water-shape classifier, fishingGame.ts cast/bite/fight, journal.ts, fishingFx.ts rod/line/bobber/HUD; `tests/fishing.test.ts`). On foot, E at the water. Boats, rod upgrades, bait shop and ice fishing not done yet.
3. **Population register + schedules**: BUILT 2026-12-01 (`src/life/`: buildings.ts uses from slugs, register.ts 62k residents / 27.9k households / jobs / schools / haunts, schedule.ts stateless daily plans, stories.ts weekly arcs, lifeSim.ts queries, places.ts parks/courts/fishing from data, worker.ts, lifeUi.ts figures + door card + Journal page; `tools/life_census.ts` headless; `tests/life.test.ts`). Still to do: a server endpoint serving the clock and the player's changes, walking along sidewalks instead of straight lines, people inside buildings once interiors exist, and residents driving the traffic cars.
4. **Interior generator**: BUILT 2026-12-01 for houses (1–2 storeys, centre or side hall, stairs) and gas stations / groceries / shops (`src/interiors/`: plan.ts generator + furniture + collision, build.ts meshes, interiorFx.ts set below the world, dollhouse camera, cut-away walls, residents and staff inside; `tests/interiors.test.ts`). E at a door shows the card, E again goes in, E at the front door comes out. Still to do: restaurants, offices, apartment blocks, and **house buying**.
5. **Pickup basketball**: BUILT 2026-12-01 (`src/sports/basketball.ts` half-court street rules 1s & 2s to 11 win by 2, real ball physics, AI; `basketballFx.ts`; `tests/basketball.test.ts`). E on any city court: 1v1-3v3 against the residents who are there.
6. Stadium: watch a simulated game, then Project Freshlight.
7. **Hunting, climbing, skiing**: BUILT 2026-12-01. Hunting (`src/hunting/`): deer, elk, turkey, mallard, cottontail with hearing / sight / scent and wind, tracks and blood trails, rifle / bow ballistics, Michigan seasons, photo hunting; H on foot. Climbing (`src/mountain/climb.ts`): any face over 45 degrees, holds found on the rock, stamina and rests; E facing the rock. Skiing (`ski.ts`): resort on the 694 m summit, 3 pathfound runs, gondola, carving physics, timed runs, a snow blanket over the high ground; E at the bottom station. Tests: hunting, mountain.

## Skate parks (Kenne, 2026-12-02): BUILT as a foundation

Nine concrete parks, each on the nearest flat open ground to its spot (off the roads, out of buildings and water): four in the city (Downtown Plaza,
1st Park, Russell Street Bowl, Far Bank DIY), Dune Line by the dunes, Riverfront Skate Plaza, Summit Village by the ski resort, Millbrook and
Kettle Lakes (`src/skate/`: park.ts layouts with quarter pipes, funbox, flat bar, stair set and handrail, manual pad, bank to ledge, bowls in the big
ones; skate.ts the skater with ramps and coping air, ollie, five flips, five grabs, spins, five grinds, manuals, combos and bails; skateFx.ts the
meshes, the board and the HUD with the controls; `tests/skate.test.ts`). E in a park steps on the board. Still to do: map markers / satnav for
them (with the waypoints item below), a better skater pose, and the feel once it runs at a real frame rate.

## Next when we pick this back up (Kenne, 2026-12-01)

1. **Controls mapped for every mini game.** Keyboard and gamepad bindings for fishing, pickup basketball, hunting, climbing, skiing, laser tag
   and the interiors, set in one place (not scattered key checks in region.ts), shown on the HUD while each game is running, plus a controls page.
   Tune the feel once the game runs on the NVIDIA GPU at a real frame rate.
2. **Locations and waypoints for the real places.** Map markers and satnav (N) destinations so players can find and drive to them: parks and
   their basketball courts, fishing spots by kind of water, the ski resort's gondola station, hunting grounds, climbing crags, gas stations and
   shops you can walk into. Discovered places get added as you find them (the life layer stays hidden until found).
3. Still to start: stadium football ("Project Freshlight"), house buying, derby capture the flag.

## Open questions

1. ~~Fishing sim~~: none exists; we build it (2026-12-01).
2. **Project Freshlight:** is this the football game's title, and does it already exist somewhere?
3. **Shared vs. private city:** does the population run as one shared persistent city for everyone, or one per player (or per party)?

## Hidden roads, secret tunnels, the salt mine (Kenne, 2026-12-02): BUILT as a foundation

- **Hidden roads** (`games/apex/src/secrets/`). The surveyor (`routeWay`) finds the cheapest line across the land on a 16 m grid: steep slopes cost a lot, so the road winds round hills and switches back up slopes instead of going straight over. Five roads are planned:
  - Smugglers' Road (coast to Glacier Pass)
  - Hermit's Track (to the Hermit's Lookout)
  - Old Quarry Road
  - Miners' Road (with an 860 m tunnel where it goes under a ridge)
  - Moonshine Run (a woods lane in the countryside)
- **Shortcut tunnels.** `findTunnelShortcut` adds a straight tunnel where a road goes the long way round a hill. So far that gives Smugglers' Tunnel (560 m) and Hermit's Tunnel (460 m).
- **How tunnels are built.** The terrain is cut down to road level in a trench, a rock lid is laid back over it, and a concrete headwall with an arch frames each end. The tunnel inside is lined and lit with lamps.
- **Map and satnav.** A hidden road stays off the map, satnav and minimap until the player drives on it ("DISCOVERED" banner, saved in the journal). The first drive into each tunnel also counts as a discovery. A road found mid-session shows on the satnav only after it is rebuilt (on the next load).
- **The salt mine** (`games/apex/src/mine/`), 366 m (1,200 ft) under the city. The shaft head (headframe, hoist house, decline portal) sits in the Ironworks, near (3400, 700); driving into the portal takes you down. Inside:
  - room-and-pillar workings, with unused drifts closed off by rubble berms
  - the lagoon cavern with its waterfall
  - the crystal grotto: halite, glowing iridescent crystals that shimmer, geodes
  - the haul yard: dump trucks, loaders, a continuous miner, a roof bolter, a fuel bowser, light towers, an overhead conveyor
  - hazards: falling salt, brine puddles, washboard ruts, a hump, a haul truck that pulls out across a corner, rubble
  - mostly dirt, paved on the start straight and in the haul yard
  - a 1.1 km lap, 3 laps with a countdown, checkpoint gates and wrong-way detection; the best lap is saved
  - the cage at the shaft station takes you back up
- **Tests:** `tests/hiddenRoads.test.ts` and `tests/saltMine.test.ts` pass (14 with skate).
- **Not seen live yet.**

### Next for these
- a satnav rebuild when a road is found
- a map marker for the shaft head once it is discovered
- mine rivals (AI)
- turning the weather off underground
- an eye-check of tunnel portals and lids on the real hills
