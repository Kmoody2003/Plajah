# Mesa Lights — Google Flow asset brief

Themed show #4 for the slideshow generator (after Lantern Garden, Classic, Back Yard).
Working title **Mesa Lights**; rename freely.

**The idea.** A photoreal, cinematic journey through the American desert Southwest: canyon
rims, slot canyons, mesas, a ghost-town saloon, caves and grottos. It mixes two worlds: the
**Old West** (sepia tintypes, wanted posters, saloon walls) and **the unexplained** (lights
over the mesa, strange figures painted on cave walls, crop circles in a lone wheat field).
The tone is wonder and awe. Big skies, golden and blue hours, volumetric light and slow,
confident camera moves. It is **never** cartoonish, campy or horror. No little green men,
no B-movie saucers.

The user's photos appear *inside* the world:
- tintypes and cabinet cards on saloon walls
- wanted posters nailed to posts and hanging off saguaros
- framed prints on a mantel
- ochre cave paintings on grotto walls, beside the strange old drawings
- giant crop-circle patterns pressed into a wheat field, seen from the air

---

## 1. How these assets get used (read this before generating)

This works like Back Yard. Flow makes **plates**: stills and short loops with **flat grey
placeholder windows**. Code finds each grey window, warps the user's photo into it, relights
it with the plate's shading, and adds the period treatment (tintype, sepia, halftone, cave
pigment, wheat relief). **Flow never puts a real photo in a window.** It only leaves the
grey card.

### The grey window rule (very important)

The detector looks for pixels that are **neutral grey, flat and mid-bright**. In numbers:
saturation under ~15%, brightness 28–84%, with almost no texture.

- **Every photo spot = a blank, flat, matte, mid-grey card** (about #8A8A8A). No texture,
  no print, no writing, no gradient, no frame shadow across it.
- **Keep everything else out of neutral grey.** In this theme the danger is:
  - weathered barn wood → make it **warm brown / honey**, never silver-grey
  - grey limestone or granite → use **red, orange and ochre sandstone**
  - overcast sky → **clear or dramatic skies only**
  - galvanized tin, steel, gun metal → **keep small, dark or rusty**
  - craft hulls → **dark, backlit or glowing**, never flat mid-grey
- Windows can be tilted, in perspective, partly covered by nails, tacks, rope, cactus spines
  or other papers. The code handles overlaps.
- Windows cut off by the frame edge are fine; the code extends them.

### Paired plates (for cave paintings and crop circles)

Cave paintings and crop circles need the real surface **under** the photo: rock grain or
wheat, so the photo can be "painted" or "pressed" into it. For those, make **two versions of
the same image**:

1. **Clean**: the rock panel or field area is empty and natural.
2. **Marked**: the *identical* image, with only that area replaced by a flat grey shape
   (rectangle on rock, circle or ellipse on wheat).

In Flow, generate the clean one first. Then use the image edit with that image as the
ingredient: *"Keep everything identical. Replace only the smooth rock panel in the centre
with a flat matte mid-grey rectangle."* Download both. The code reads the shape from
**Marked** and the texture from **Clean**.

### Format

- **Stills:** 16:9, the largest Flow allows (Back Yard plates were 1376×768; bigger is
  better). Download the original, not a screenshot.
- **Video:** 16:9, 8 s, upscale to 1080p when offered. **No audio needed** (music is the
  user's).
- **Loops:** Frames-to-video with the **same image as first and last frame**, so it loops
  seamlessly.
- **No text, logos, watermarks or legible words** anywhere. The code draws all text
  ("WANTED", names, rewards, dates) in period type so it can use the person's real name.
  Ask for poster lettering as *unreadable, blurred or blank*.
- **No people, faces or hands** on plates, except as silhouettes far away. The people are
  the user's photos.

### Where to put them

Drop everything into:

```
D:\Plajah slide show assets\Desert 1\
```

Keep Flow's file names. If you like, put the shot code in front (`W03_…`) to save me the
mapping, but it isn't required. Include the rejects you liked too: design-direction images
are useful even when they don't ship.

---

## 2. Style bible: paste this in front of every prompt

> Photorealistic cinematic film still, American desert Southwest. Shot on 35mm anamorphic,
> shallow depth of field, gentle film grain, subtle anamorphic lens flare. Warm golden hour
> or deep blue hour light, long shadows, volumetric light through dust. Palette: burnt
> orange and red sandstone, ochre, sage green, dusty teal sky, warm honey wood, and a cool
> blue-white otherworldly light accent. Sense of wonder and quiet awe, grounded and
> believable, like a prestige 1980s adventure film. No cartoon, no illustration, no CGI
> look, no text, no logos, no people.

For **video** add:

> Slow, smooth, motivated camera move. Natural motion only (dust, heat shimmer, drifting
> cloud, swaying grass). No cuts.

---

## 3. Shot list

Aim for roughly 60 generations. Shoot the ★ shots first: they are enough for a first
playable version.

### A. Openings (3 video + 2 still) — no windows

| Code | Type | Prompt (after the style bible) |
|---|---|---|
| ★ O01 | video 8 s | High aerial drone shot gliding over the rim of a vast layered canyon at sunrise, the river a thin ribbon far below, camera slowly pushing forward and tilting down into the depth. |
| O02 | video 8 s | Low drone skimming fast over red desert floor toward towering sandstone buttes at golden hour, long shadows, dust lifting behind. |
| O03 | video 8 s | Wide static shot of a lone two-lane desert highway to the horizon at blue hour, a single faint light hanging motionless above a distant mesa. |
| ★ O04 | still | Epic wide establishing view of mesas and buttes at golden hour, enormous sky with soft cirrus. |
| O05 | still | Abandoned frontier main street at dusk: saloon, general store, water tower, warm lamplight in one window, empty. |

### B. Saloon wall — tintypes and cabinet cards (stills, windows)

The photos become sepia tintypes in oval and rectangular frames.

| Code | Type | Prompt |
|---|---|---|
| ★ W01 | still | Interior of an 1880s frontier saloon, warm oil-lamp light. Close on a honey-brown plank wall with **one** ornate oval wooden frame holding a blank flat matte mid-grey card. |
| ★ W02 | still | Same saloon wall, **three** frames of different sizes (oval, rectangle, small cabinet card), each holding a blank flat matte mid-grey card, slightly crooked. |
| ★ W03 | still | Wide saloon wall above the bar with **five to seven** antique frames, each a blank flat matte mid-grey card; bottles, a brass lamp and a steer skull below. Warm wood, no grey boards. |
| W04 | still | Mantel above a stone fireplace in a ranch house: **two** standing tintype frames with blank flat mid-grey cards, a candle, spurs, a lantern. |
| W05 | still | Close macro of a single tarnished tintype case, open on a table, the photo area a blank flat mid-grey card, dust in the lamp light. |
| W06 | video loop | W03 wall, lamp flame flickering, dust drifting through a window light shaft. Camera locked. Same first and last frame. |

### C. Wanted posters (stills + loops, windows)

The photos become engraved, halftone or sepia portraits on aged paper. Code adds
"WANTED", the name and the reward.

| Code | Type | Prompt |
|---|---|---|
| ★ P01 | still | One aged, torn, sun-bleached wanted poster nailed to a weathered **brown** wooden post, desert behind at golden hour. The portrait area is a blank flat matte mid-grey rectangle; the lettering is blurred and unreadable. |
| ★ P02 | still | A wanted poster pinned by its corner on the spines of a tall saguaro cactus, poster curling in the wind, sunset behind. Portrait area is a blank flat mid-grey rectangle. |
| P03 | still | Board outside the sheriff's office with **four** overlapping wanted posters, each portrait area a blank flat mid-grey rectangle, unreadable lettering. |
| P04 | still | Low angle: three wanted posters on three saguaros in a row along a trail, each with a blank flat mid-grey portrait, golden hour. |
| ★ P05 | video loop | P02, the poster flapping gently in the wind on the cactus, dust blowing past. Same first and last frame. |
| P06 | video loop | P03 board, papers fluttering, a tumbleweed rolls past in the background. Same first and last frame. |

### D. Caves and grottos — paintings (paired stills)

The code turns the user's photo into an **ochre, red-earth and charcoal cave painting**
(simplified shapes, pigment soaked into the rock) and places it on a panel. Around it, Flow
paints the **strange old drawings**: tall figures with round haloed heads, spirals, rayed
discs in the sky, figures pointing up. They should be **original and invented**, in the
spirit of Southwest rock art. Don't copy a real named panel; real sites are sacred to living
tribes.

| Code | Type | Prompt |
|---|---|---|
| ★ C01 clean | still | Inside a red sandstone alcove, warm sunlight bouncing in from outside. The wall is covered with ancient ochre and charcoal pictographs: tall elongated figures with round haloed heads, spirals, a rayed disc above them. In the centre is a **smooth, empty, unpainted** rock panel. |
| ★ C01 marked | edit | Same image. Replace only the smooth empty panel with a flat matte mid-grey rectangle following the rock's angle. |
| C02 clean / marked | still + edit | Deep grotto lit by a single shaft of sunlight from a hole above, dust in the beam, pictographs on the curved wall, **two** smooth empty panels → two grey rectangles. |
| C03 clean / marked | still + edit | Lantern-lit cave interior at night, warm flame light and cool blue light spilling from deeper inside, pictographs of figures beneath a large glowing disc, **one** empty panel → grey. |
| C04 | video 8 s | Slow push into a cave mouth from the bright desert, eyes adjusting, the pictograph wall revealed (no windows: a "breath" shot). |
| C05 | video loop | C02 grotto, sun shaft slowly shifting, dust drifting. Camera locked. Same first and last frame. **Clean version only** (code tracks the panel from C02 marked). |

### E. Crop circles (paired stills + video)

The code presses the user's photo into wheat as a giant pattern: flattened and standing
stalks, read from above. Flow makes the field.

| Code | Type | Prompt |
|---|---|---|
| ★ F01 clean | still | High aerial top-down view of a lone golden wheat field in a desert valley at dawn, red mesas at the edges, long shadows, tractor lines. A large **untouched** area of wheat in the centre. |
| ★ F01 marked | edit | Same image. Replace only the centre wheat with a flat matte mid-grey **circle**. |
| F02 clean / marked | still + edit | Low-oblique aerial at golden hour, the wheat field in perspective toward a mesa → grey **ellipse**. |
| F03 clean / marked | still + edit | Blue-hour aerial of the field with a faint cool light glowing on the wheat from above out of frame → grey circle. |
| F04 | video 8 s | Drone rising slowly from the wheat to reveal the full field at dawn (no windows: code draws the pattern on the field in the final frame). |

### F. Breaths (soft backdrops, no windows)

Used between chapters and behind cards and full-page photos. Mostly video loops (same
first and last frame).

| Code | Type | Prompt |
|---|---|---|
| ★ B01 | loop | Night desert sky, Milky Way over a saguaro silhouette, very slow star drift. |
| ★ B02 | loop | Heat shimmer over the desert floor at noon, soft focus, mesas melting in the distance. |
| B03 | loop | Golden dust motes drifting in a light shaft in a dark slot canyon, out-of-focus sandstone curves. |
| B04 | loop | Campfire embers rising into a blue-hour sky, out of focus. |
| B05 | loop | Clouds racing over a mesa in time-lapse, light sweeping the rock. |
| B06 | loop | Defocused soft points of cool blue-white light drifting in the night sky over a dark ridge (the "lights" bokeh). |
| B07 | video 8 s | Walking dolly through a narrow slot canyon, swirling orange walls, light beams from above. |
| B08 | still ×4 | Soft out-of-focus plates: canyon wall glow, sunset sky, saloon lamp bokeh, starry sky. |

### G. Closings (video + still) — no windows

| Code | Type | Prompt |
|---|---|---|
| ★ X01 | video 8 s | Wide blue-hour shot of a mesa. Above it a soft circle of warm and cool lights slowly brightens, then rises silently into the stars. Wonder, not threat. Camera holds, then gently tilts up. |
| X02 | video 8 s | Lone horse standing on a ridge at sunset, looking up as a light streaks quietly across the sky. Slow push in. |
| X03 | still | The ghost town main street at night, every window warmly lit, sky full of stars and one gentle light overhead. |

### H. Design direction (not shipped, very useful)

- A **sheet of the strange pictographs** alone on plain sandstone (several variations), so
  the code-made paintings match their pigment, line weight and palette.
- A **wanted poster design sheet** (blank portrait, blurred lettering) showing paper age,
  stains, nail holes and tears.
- **Tintype and frame sheet**: oval, rectangle and cabinet-card frames.
- One **mood board** of the whole palette.

---

## 4. Quick checks before downloading

- [ ] Every window is a **flat, plain grey card**: no picture, face, texture or text in it.
- [ ] Nothing else in the frame is flat neutral grey (wood brown, rock red, sky clear).
- [ ] No readable words or logos; no people except far silhouettes.
- [ ] Paired plates line up exactly; only the grey shape differs.
- [ ] Loops start and end on the same frame.
- [ ] Looks like a film, not a game or a cartoon.

---

## 5. What the code does with them (for reference)

- `scripts/slideshow/build_desert_theme.py`: same pipeline as Back Yard. It curates the
  folder into `public/slideshow/desert/`, finds grey windows (stills and per-frame in loops)
  and writes `manifest.json`. Pair-aware: it takes the quad from *marked* and ships *clean*.
- `renderers/desert.ts`: the Back Yard compositor (homography, grey mask, relight), plus
  **photo treatments** on the GPU, picked by window role:
  - **tintype / albumen**: sepia or collodion tone, vignette, silvering, scratches
  - **wanted**: engraving or halftone portrait, foxed paper, period type for WANTED / name /
    reward / "DEAD OR ALIVE" (or the memorial-safe "IN LOVING MEMORY")
  - **cave**: posterized ochre, red-earth and charcoal shapes multiplied into the clean rock
    texture, edges broken by grain
  - **crop circle**: the photo's tones turned into flattened and standing wheat with
    directional lay and radial rings, lit by the plate's sun
- Planner: open on the canyon flight → saloon and posters → cave chapter → crop-circle
  chapter → close on the lights over the mesa, with breaths between events. Same
  no-exposed-grey guarantee as Back Yard.
