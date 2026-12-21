# Plajah Motorsport Apex: 60 s teaser, council shot plan (v1, 2026-12-21)

Shot entirely in the real game (region.html, WebGPU, real map, real cars, real avatar rig).
Feel: a high-end open-world racing teaser. Builds in scope and scale, not only intensity.

## The room

Platform councils, seated for this spot:

| Seat | From | Owns |
|---|---|---|
| The Action Cinematographer & Storyboard Director | Action Council | lenses, camera paths, axis, rack focus, the cut rhythm |
| The Action & Set-Piece Designer | Action Council | escalation across the map: who we see where, scope growing act by act |
| The Stunt Coordinator | Action Council | weight of the derby hits, the jump, the slow motion |
| The Story Action Dramaturg | Action Council | the through-line: one driver, a living world, a secret under it |
| The Baroque Dramatist | Director Council | light: dawn, golden, overcast, rain, night |
| The Radical Minimalist | Director Council | the edit: what goes, the silence before the drop, the title |

Positions taken in the room:
- **Dramaturg:** the spot is one driver's day across a world that keeps going without them. The world is alive first, then the racing, then the crime.
- **Set-Piece Designer:** every act opens a bigger space. Act 1 starts with one blade of grass, Act 2 covers the whole map, Act 3 puts the city on fire.
- **Cinematographer:** every move has to read at speed. Long lenses (85–200 mm) on the beauty shots, 24 mm only for scale, a rack focus on every detail shot, and no shaky-cam.
- **Stunt Coordinator:** derby hits are held one frame past contact so the crush reads. The jump slows down at the top of its arc, not at take-off.
- **Baroque Dramatist:** the light has to change with the story: sunrise → golden → overcast → rain → night. The title arrives in the dark.
- **Minimalist:** one held breath before the drop. Title text is exactly two lines, and nothing explains the secret.

## Music

**Block Party King** (in-game drive playlist, `drive19.mp3`). Song 66 s → 126 s becomes spot 0 → 60 s:
- song 66–86 s: breakdown, so Act 1 (the living world) is quiet
- song 86 s: the drop, which brings in Act 2 (racing everywhere)
- song 116 s: the second lift, the loudest section, for Act 3 (the heist)
- ring-out under the title card

Game SFX are layered under the music: engines from `sfx/engines`, rotor, sirens, derby crunch, crowd, rain, and the fishing reel.

## Shot list (spot time; ≈44 shots)

### Act 1: the world is alive (0–20 s, breakdown)
1. **Dew** (0–4.5): a macro on real roadside grass beside the Kettle Hills country road at sunrise. Dew on the blades. Light depth of field, so the real road and hills behind still read. A car (the white `continental`) whips through, and the camera whip-pans with it.
2. Kettle lake (4.5–7.5): the hero car is parked at the shore, golden hour. 85 mm, rack focus from the car's tail-lamp to the avatar on the shore casting a line.
3. Close (7.5–9): the avatar's face, a small smile as the line pays out.
4. City park (9–12.5): the hero car pulls into a parking bay at a neighbourhood park. People are on the lawn and walking dogs, children are running.
5. (12.5–15.5): the avatar walks onto the court. A player passes him the ball, and he catches it. Tight 85 mm on the catch.
6. Details (15.5–18): three 0.8 s macros with rack focus: a headlight lit up, a brake caliper through the spokes, a badge with rain beading on it.
7. **Mystery** (18–20): night at the Ironworks. The dark mine headframe. A cut underground to the crystal grotto, glowing, a car's lights sweeping across it. No explanation. Then a held half-second of near silence.

### Act 2: racing everywhere (20–50 s, drop)
8. DROP: an Ironport night street race at ground level. The pack tears past at 24 mm, neon on wet tarmac.
9. Lumina Bay bridge at night: a wide 200 mm compression of cars crossing the lit deck.
10. Superior Range in the rain, overcast: spray off the rear wheels, wipers, a long lens on a hairpin.
11. Escarpment viaduct, overcast: a drone wide that shows the scale of the mountain.
12. Pinewood rally, golden: `stratos_wrc` sideways through the trees, gravel and dust, low lens at the apex.
13. Dune Sea off-road: `dunerunner` cresting a dune, catching air.
14. Oval, Superior Motor Speedway: an open-wheel pack (`apex_sw08`) on the 24° banking, a 300 mm heat-shimmer stack.
15. Speedbowl derby: 8 cars, a T-bone hit held one frame past contact, shrapnel.
16. Pulse Festival, Halcyon Shores main stage at night: LED wall, crowd, a car drifting through the arch.
17. Urban, Ironport Grand Circuit day: different cars side by side through a downtown canyon, 50 mm.
18. Airfield: the hero car pulls up. The avatar gets out and walks to the Heron helicopter, boards, rotor spin-up, liftoff.
19. Aerial over the city: the helicopter's view of the whole map. The biggest scale moment.
20. Quick-cut montage (46–50): 0.33 s cuts, a different car and place each time, getting faster.

### Act 3: the heist (50–60 s, second lift)
21. A bank downtown at night: the getaway driver (avatar) waiting at the wheel, engine ticking, close on their eyes in the mirror.
22. The crew burst out of the doors, sprint, and pile in.
23. Wheelspin and the car takes off; smoke.
24. Pursuit in the rain: police lightbars filling the frame, sirens.
25. The jump: the car launches off a crest, Dukes-style. At the top of the arc it goes to slow motion (0.2×) and the music cuts out.
26. Hard cut to the title (56–60): the APEX logo, then **START PLAYING DEVELOPER BUILDS NOW**, then on a separate line **Exclusively on Plajah**.

Car variety: at least 14 distinct models on screen. The hero car appears in Act 1 and at the airfield; every racing shot uses a different car.

## Presentation

The game itself, presented through a cinematic lens: real gameplay systems, real map, no faked footage.
A disclaimer runs on every gameplay shot (not on the title card): **Pre Alpha In Game Engine**. It is small, very translucent, centred at the bottom of the frame, in disclaimer style. It sits on its own title layer in the Fabula project.

## Quality bar (hard)

- No jitter, shimmer or aliasing. Every frame is rendered at 2× resolution and downsampled. The stepped clock means TRAA has a clean history. Frames are checked for temporal flicker before the cut.
- Depth of field is subtle and driven by a focus distance per shot. Rack focus moves are timed to the beat.
- No placeholder figures on screen. Every person on screen uses the real avatar rig.

## What has to be built first (gaps the game has today)

1. `regionViewer.focus()`: script control of the depth-of-field focus (for rack focus). Today the depth of field is computed automatically each frame.
2. A time-scale hook, for the slow-motion jump.
3. Teaser people on the real avatar rig: park crowd, basketball players, the robber crew, the festival crowd. Today they are capsule placeholders. They need motion clips for the cast, pass, catch, run and cheer.
4. The heist: a real bank front downtown (today it is a placeholder box), the forced getaway-driver variant, and a crest the chase can jump.
5. An all-open-wheel grid at the oval.
6. The dew macro: dew drops on the real roadside grass at the shot position, for the length of the take.
