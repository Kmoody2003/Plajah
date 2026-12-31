# Radiance and the Plajah Camera Engine

Plan, December 30, 2026. Two engines with one clean border between them:

- **Radiance** works out the light in the world: sun, sky, clouds, haze, lamps, headlights, fire, magic. Its answer is real light, in real units, before any camera sees it.
- **The Camera Engine** turns that light into a picture: lens, aperture, shutter, sensor, colour science, display. It takes a game's light or a real camera's footage, so games and the platform share it.

Lens flare, bloom, glare, bokeh and grain belong to the camera, because the eye does not see them that way and a different lens gives a different flare. Radiance only tells the camera where the bright sources are and how much of each is hidden.

## Where it lives

All of this is Playkit and the Plajah renderer. No light, cloud, effect or camera code belongs to one game: a game only sets the weather, the time, its lamps and its look. Apex uses each step first, then Era Clash, Rift Realm and the rest.

- **Browser, desktop, Android, iOS and VR** run the same systems, with grid sizes and sample counts set by the device.
- **VR** skips lens effects on the player's own eyes (flare, blur, grain); they stay for in-game cameras and replays.
- **The Camera Engine** sits in shared code, so the platform's photo, video and stage tools can use it without loading a game.

## What we have today (read from the code)

| Part | State |
|---|---|
| Bounced light at night and by day (`playkit/world/radiance/nightField.ts`) | **Real.** A grid follows the player, light spreads and bounces off walls |
| Street lamps and headlights (`playkit/render/nightRadiance.ts`) | **Real.** Falls off with the square of the distance, each lamp has a beam shape, cars cast shade |
| Baked light round buildings (`localRadiance.ts`, `radianceMap.ts`) | **Real**, in baked districts |
| Sun shadows, short contact shadows, corner shading | **Real**, but shadow edges are about equally soft at every distance |
| Distance haze (`aerialPerspective.ts`) | **Real but simple.** One colour, thins with height, brightens toward the sun |
| Sun shafts | **Real** through the sun's shadow map. Sun only |
| Volumetric fog lit by every lamp (`froxelFog.ts`) | **Not real yet.** Settings and one of the needed shaders exist; nothing draws it. Headlight beams are shaped meshes |
| Volumetric clouds (`services/sky/clouds.ts`) | **Built**, opt-in in Rift Realm only. Apex uses sky photographs with moving sheets |
| Cloud shadows on the ground | **Missing** everywhere |
| City light on the clouds at night | **Partly.** A glow painted in the sky; it does not light the ground |
| Real light units | **Missing.** Sun, lamps and exposure are hand-tuned numbers |
| Effects (spray, smoke, magic) as light sources, or lit by lamps | **Mostly missing.** Each effect has its own look |
| Lens flare, lens and sensor model | **Missing.** Bloom, vignette, and a blur in some shots |
| Platform colour (`services/color`, `rust/plajah-color`) | Wheels, curves, LUTs, common colour spaces. No camera log curves, no wide working space |
| Camera looks (`cinematicLutLibrary.ts`) | **Not camera science.** Simple contrast curves. The one named for ARRI calls itself "official" and is a power curve. The text must change whatever else we do |

## What makes light look real

**Clear day**
- The sun is the image and the sky is the fill. Open shade gets roughly a tenth to a fifth of full sun, and it is blue, because the sky lights it.
- The sun is about half a degree wide, so a shadow softens with distance from what casts it: about 1 cm for each metre. A kerb's shadow is crisp; a 100 m tower's edge is about a metre soft.
- Sunlit ground and walls throw their own colour into nearby shade.
- Haze takes on the colour of the sky in that direction, bright toward the sun, and fades blue light first.

**Clouds**
- Each one is lit by the sun through its own thickness: bright edges toward the sun, grey bases.
- They shade the land in large moving patches with edges tens of metres soft. This is the strongest cue we lack.
- High thin cloud softens the sun; low cloud moves faster across the view.

**Night in a city**
- Light falls off with the square of the distance, so there are pools and real darkness between them.
- Lamp colour shows the lamp: old sodium is orange, newer LED is white.
- Cloud brightens a city night. A study round Berlin measured overcast skies about 10 times brighter than clear ones inside the city, and about 3 times at its rural site.
- A low beam has a sharp upper cut-off, brightest just below it, higher on the kerb side. A wet road mirrors oncoming lamps and gives the driver less light back.

## How it fits together

1. **One light list.** Sun, sky, lamps, headlights, screens, fire, spells and explosions are all entries with a colour, a real strength, a shape and a lifetime. The most important few hundred near the camera are lit in full; the rest go into the bounce grid.
2. **One air volume.** A 3D grid in front of the camera holds how thick the air is and how much light is in it. Every light in the list goes in once, shadows and cloud shade included. Surfaces, glass, rain, smoke and particles all read it. One pass gives sun shafts, headlight beams, lamp halos and glowing magic together.
3. **One particle system.** The graphics card moves particles. They read the air volume for light, add to it when they glow, and thicken it when they are smoke. That removes the dark-rectangle blending problem at its source.
4. **Sky from physics.** Small tables worked out from air, dust and sun angle give sky colour, sunlight colour and haze that always agree. Photographs stay as an option for a chosen look.
5. **One weather state** drives clouds, their shade, the haze, wetness and the city glow on the cloud base.

Magic follows the same rules: a spell may glow any colour, but its light still falls off, bounces and lights the smoke round it.

## The Camera Engine

The stages, in order:

1. **Lens:** focal length, aperture, depth of field, distortion, falloff to the corners, flare ghosts and starburst from the aperture's shape.
2. **Shutter:** motion blur from the shutter angle; rows read at different times where the camera does that.
3. **Sensor:** size, how each colour channel responds, light noise, read noise, highlight clipping, film grain and halation for film.
4. **Colour science:** a wide working space, then our own picture rendering.
5. **Display:** ordinary, wide-colour and HDR screens, each from the same master.

The same code runs on game light, on Fabula and Crossover footage, on photos and on Stage output.

**Matching real cameras.** Each camera profile states where it came from:
- *Published:* a maker's public specification. ARRI publishes its LogC4 curve and colour primaries, so we can read that footage exactly.
- *Measured:* response measured from a real camera, by us or from open research. One open set covers over 1,000 cameras, mostly stills.
- *Styled:* our own look, never described as a match.

Brand names may only be used to say what footage we can read. Looks get our own names. Makers' licence terms come first (`crossover-camera-raw-licensing.md`).

**How good can it be?** "As good as Blackmagic, then ARRI and IMAX" has to be measurable:

| Test | Goal |
|---|---|
| Colour chart in daylight and tungsten, against measured values | Average error under 2 (Delta E 2000), worst under 5 |
| Skin tones, very light to very dark, from 3 stops under to 3 over | Hue stays steady; no group handled worse than another |
| Saturated lights (tail lamps, neon, stage LED) | No clipped patches or hue jumps |
| Exposure ramp | No banding; smooth roll-off |
| Blind comparison by working colourists | Preferred or tied at least half the time |

The first four are engineering we can do here. The last needs people. IMAX is mainly format: sensor or film size, resolution, lenses and projection. We can simulate its look and deliver large masters; the certified name is theirs. Nobody can recover in software what a cheap sensor never captured.

## Build order

Each step has an off switch, before and after pictures, and a frame-time reading on the same laptop. Budget: about 3 ms of graphics time for all new light work on the high tier. Lower tiers use smaller grids of the same system.

| Step | What | Why here |
|---|---|---|
| 1 | Cloud shade moving over land, city and cars, and shadows that soften with distance | Biggest daylight gain for the least cost |
| 2 | Sky, sunlight and haze from physics, in real units, with exposure to match | Everything after depends on true strengths |
| 3 | The shared air volume: sun shafts, headlight beams, lamp halos, fog banks | The missing volumetric system |
| 4 | Volumetric clouds in Apex, brought up from `services/sky`, lit by the city at night | Uses steps 1 to 3 |
| 5 | Night: lamp types, true headlight beams, cloud glow lighting the ground | Uses steps 2 to 4 |
| 6 | One particle system, lit by and lighting the air | Replaces the separate effects |
| 7 | Camera Engine core in games: lens, flare, shutter, sensor, exposure | Radiance is now in real units |
| 8 | The same engine on the platform: working space, published log curves, our own picture rendering, the tests above | Shared by Fabula, Crossover, Tela, Stage |

Before step 8, and independent of it: correct the camera looks that claim to be official.

## Sources

- [Hillaire, A Scalable and Production Ready Sky and Atmosphere Rendering Technique](https://diglib.eg.org/handle/10.1111/cgf14050)
- [Guerrilla, Nubis Evolved](https://advances.realtimerendering.com/s2022/SIGGRAPH2022-Advances-NubisEvolved-NoVideos.pdf) (their clouds: about 2 ms a frame)
- [Epic, Volumetric Cloud Component](https://dev.epicgames.com/documentation/en-us/unreal-engine/volumetric-cloud-component-in-unreal-engine) (cloud shadow maps)
- [Kyba and others, clouds amplify city light](https://pmc.ncbi.nlm.nih.gov/articles/PMC3047560) and its [press release](https://www.eurekalert.org/news-releases/494935)
- [Hullin and others, Physically-Based Real-Time Lens Flare Rendering](https://resources.mpi-inf.mpg.de/lensflareRendering/pdf/flare.pdf)
- [ARRI LogC4 specification](https://www.afcinema.com/IMG/pdf/9/2/e/arri_logc4_specification.pdf)
- [Solomatov and Akkaynak, sensitivities of 1,000+ cameras](https://arxiv.org/pdf/2304.11549.pdf)

Read as search summaries, not in full; check the papers before building from them. The shade ratio and the shadow softness are standard textbook values, not taken from these. No published Blackmagic colour specification was found in one search.
