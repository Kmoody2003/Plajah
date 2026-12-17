# Era Clash 3D — Google Flow prompt list (Chapter I: The Falling Petal)

Prompts for Kenne to run in Google Flow. Hand the results back and they get built into the game: character sheets
go through the Forge into rigged 3D models, props and environments become in-engine assets and set dressing, and the
Chronicle clips play as the moving cutscene while Otsu-no-ura loads.

## How to hand them back

- Drop everything in **`D:\Plajah Runtime\forge\flow-in\`**, one folder per section: `characters\`, `chronicle\`,
  `scenes\`, `props\`, `environments\`.
- Name each file by its **ID** below (for example `characters\sayo-sheet.png`, `chronicle\C2-seam.mp4`). Several takes
  of one ID: add `-a`, `-b`.
- Images: the largest size Flow gives, PNG. Character sheets: 16:9 or 3:2 landscape. Videos: 16:9, 1080p or better,
  8 s, no burned-in text, no music. The game adds the voice, captions and score.

## The style line (paste at the end of every prompt)

> Sengoku-era Japan, c. 1570, historically grounded costume and architecture, grounded photoreal cinematic look,
> natural film lighting, muted earthy palette with deep reds and lacquer blacks, light atmospheric haze, 35 mm film
> grain, no text, no watermark, no logos.

For **character sheets**, use this line instead:

> character model sheet for a 3D game, full-body turnaround: front, three-quarter front, side profile, back,
> standing in a relaxed A-pose with arms 30° from the body, orthographic, even neutral studio light, plain light-grey
> background, same scale in every view, plus a front and profile close-up of the face, and close-ups of costume
> details and materials. Historically grounded, photoreal, no text, no watermark.

---

## 1. Character sheets

There is reference art already in `D:\Plajah Runtime\forge\` for Haru, Chen, Roland, Lady Sayo, the chieftain and
four wakō crews. Sayo has art but **no 3D model yet**: she comes first. The others are only needed if you want new
looks; the IDs marked *new* don't exist at all.

| ID | Character | Prompt |
|---|---|---|
| `sayo-sheet` | **Lady Sayo** (first) | Lady Sayo of Takamine, 17-year-old daughter of a Sengoku-era daimyo, composed and watchful, slender but strong posture hinting at quiet training. Long black hair tied low at the nape in a simple ponytail with a white cord. A layered silk kosode in deep indigo over a pale grey under-robe, a narrow obi in muted crimson with the Takamine crest (a single falling cherry petal in a circle) small at the back, a long outer kosode reaching the ankles, tabi and zōri. A small tantō tucked unseen in the obi. No jewellery beyond a plain hair cord. |
| `sayo-expressions` | Lady Sayo, faces | Head-and-shoulders sheet of the same young woman, eight expressions: calm, resolved, grieving, quietly afraid, speaking firmly, listening, faint smile, eyes closed in thought. Front three-quarter view, same lighting. |
| `takamine-sheet` *new* | **Lord Takamine** | Lord Takamine, Sengoku daimyo in his fifties, weathered and stern, close-cropped grey hair in a topknot, short grey beard. Full lacquered dark-red tosei-gusoku armour with gold-lacquered crest of a falling petal on the kabuto, a black jinbaori surcoat over it, war fan at the belt, katana and wakizashi. |
| `kuroda-sheet` *new* | **Magistrate Kuroda** | Magistrate Kuroda, harbour magistrate of Otsu-no-ura, mid-forties, lean, sharp-eyed and careful. Black kamishimo with stiff winged shoulders over a grey kosode, hakama, a lacquered seal box on a cord at his belt, short wakizashi only. |
| `chieftain-sheet` | **The raiders' chieftain** | A huge northern sea-raider chieftain from another century, Norse-like, wild braided red-grey beard, scarred face, mail byrnie under a bear-fur cloak, riveted iron spangenhelm with a nose guard, a painted round shield with an iron boss, a long bearded axe, leather boots wrapped to the knee. |
| `seamcaptain-sheet` *new* | **The seam's captain** | The captain who rides the seam between the ages: tall, gaunt, armour mixing Norse mail with strange smooth black plates that shimmer faintly like oil on water, a long dark cloak whose hem dissolves into mist, a helm with no face showing, a spear whose head looks like cracked glass. Unsettling, not monstrous. |
| `raider-sheet` | **Northern raider** (rank and file) | A tall northern sea-raider from another century, fur cape over a padded tunic and mail, simple iron helmet, round wooden shield with a painted stripe, bearded axe, seax knife at the belt, rough wool trousers and leg wraps. |
| `fisherman-sheet` | **Otsu fisherman** | A Sengoku-era Japanese fisherman, forties, sunburnt, a short indigo hanten jacket over a fundoshi and leg wraps, straw sandals, a hand towel tied around the head, rope burns on his hands. |
| `townsfolk-sheet` *new* | **Townsfolk lineup** | One sheet, front view only: six Otsu-no-ura townsfolk in a row, a market woman with a basket, an old carpenter, a young apprentice boy, a bell-ringer monk, a sake seller, an ashigaru gate guard with a yari spear. Plain everyday cotton kosode in faded indigo, brown and grey. |
| `hayate-sheet` | **Hayate the goshawk** | Northern goshawk, adult female, slate-grey back, finely barred white breast, bright orange-red eye, a leather jess on each leg and a tiny folded washi letter tied to one jess. Views: perched side, perched front, wings fully spread from above, in flight from below. |
| `haru-sheet` | Haru (only if replacing) | Haru, "the Crimson Blade", samurai in his late twenties, lean and fast, lacquered crimson lamellar tosei-gusoku with silk lacing, hakama, katana and wakizashi, a red cord tying back his hair, a scar along the jaw. |
| `chen-sheet` | Chen (only if replacing) | Chen, a Chinese Buddhist warrior monk from another temple and age, forties, shaved head, calm face, saffron and grey layered robes tied for fighting, prayer beads, wrapped forearms, a long hardwood staff. |
| `roland-sheet` | Roland (only if replacing) | Roland, a medieval European knight from another kingdom, thirties, broad and hearty, short brown beard, mail hauberk under a red surcoat with a gold lion, a kite shield, an arming sword, leather boots. |

## 2. The Chronicle (the opening reading, as moving film)

The reading plays while the town loads; these clips replace its still paintings so the whole opening moves. Each
clip sits under one line of the Chronicle. **Video, 16:9, 8 s, slow camera, no text.** Make 2 takes of each.

| ID | Under the line | Prompt |
|---|---|---|
| `C1-peace` | "…Lord Takamine kept one harbour city at peace: Otsu-no-ura, its castle above the bay and the snow mountain behind it." | Slow aerial drift at golden hour over a Sengoku-era Japanese harbour town: tiled roofs, smoke from kitchen fires, fishing boats at a wooden quay, a white-walled castle with a multi-tiered keep on a hill above the bay, a snow-capped mountain behind. Cherry petals drifting past the lens. Peaceful. |
| `C2-lance` | "Far away and long after, men would fire a weapon called the Tehom Lance and cut a seam between the realms." | A distant, alien future plain at night: a colossal lance-like machine fires a single beam of white-blue light into the sky, which splits open in a jagged seam of light. Wide, quiet, ominous, no people visible. |
| `C3-crack` | "The wound ran backward through the years like a crack through ice…" | Macro shot: a crack racing across a sheet of dark ice, glowing faintly blue from inside, the camera tracking alongside it as it branches, reflections of ancient-looking skies sliding beneath. |
| `C4-seam` | "…and in the spring of the war's worst year it reached the bay of Otsu-no-ura, where the sea began to open onto other ages." | The same harbour bay at dusk; far out on the water a thin vertical seam of shimmering light opens above the sea, the water beneath it rippling as if something huge moves under it. Fishermen on the quay stop and stare. |
| `C5-wako` | "Out of the seam came the wakō… tall men of a northern sea and another century, in fur and iron, with round shields and bearded axes…" | Through thick sea fog, the prows of three long Norse-style ships with striped square sails glide out of a shimmering seam of light; tall raiders in fur and mail stand at the oars and the bow, round shields along the rail. Low camera on the water. |
| `C6-three` | "Lord Takamine sent his sword-arm, Haru, the Crimson Blade, and the two strangers…" | A castle courtyard at dawn: a samurai in crimson armour kneels before an armoured daimyo; behind him stand a shaved-head warrior monk with a staff and a European knight in a red surcoat with a lion. Slow push-in on the three. |
| `C7-landing` | "The wakō came with the tide… beaching their longships below the harbour." | Norse longships grind onto a pebble beach below a Japanese harbour at night; raiders leap into the surf with axes and torches, the town's lanterns above them. |
| `C8-fire` | "They fired the fishing fleet and the dock warehouses before the watch bell finished its first song…" | Japanese fishing boats and wooden dock warehouses burning at night, sparks rising, a bell tower in the background with a monk ringing the bell; raiders' silhouettes against the flames. |
| `C9-seal` | "The castle is the prize: Magistrate Kuroda holds the seal that opens its gate…" | Close on a magistrate's hands opening a black lacquer box to reveal a heavy carved stone seal; firelight flickers through a paper window behind him. |
| `C10-chieftain` | "…somewhere in the burning streets the raiders' chieftain is hunting it." | A huge Norse chieftain in a bear-fur cloak strides down a burning Japanese street with an axe, raiders behind him, townsfolk fleeing past the camera. |
| `C11-quest` | "Haru, Chen and Roland must free the people… and reach the castle before the seam's captain does." | The samurai, the monk and the knight run up a smoky lantern-lit street toward a castle gate on the hill, the camera rising behind them to reveal the castle. |

## 3. Lady Sayo's opening — shot keyframes

Sayo's opening is filmed **in the engine** (her model, the real town and sea). These stills are the look to match:
composition, light and mood for each shot. **Image, 16:9.**

| ID | Under the line | Prompt |
|---|---|---|
| `S1-castle` | "My name is Sayo… he left me his castle above the bay." | Lady Sayo, 17, in an indigo kosode, standing alone at the stone parapet of a castle yard at dusk, looking down over a harbour town and the bay, wind in her hair, a snow mountain behind. Medium-wide, from slightly behind her shoulder. |
| `S2-letter` | "On the third night the fog came in… I wrote to him by one lamp." | Inside a small tatami room lit by a single paper lamp, Sayo kneels at a low writing desk brushing a letter on washi paper with an inkstone beside her; shoji walls glow warm, fog pressing grey against the window. |
| `S3-hawk` | "Hayate was his hawk, not mine. But she knew the way to him…" | Sayo on the castle parapet at night releasing a goshawk from her gloved hand, a tiny folded letter on its leg, the bird's wings opening, lanterns of the town far below. |
| `S4-coast` | "She flew the coast north, over the burning boats…" | Over-the-shoulder aerial from behind a goshawk in flight, skimming a fog bank above the sea at night, burning fishing boats glowing orange through the fog along the coast below. |
| `S5-ships` | "Under the fog, more were coming. Long hulls, striped sails…" | Low on the black water inside thick fog, three Norse longships with striped sails emerge one behind another, oars dipping, raiders in fur and iron silhouetted at the rails. |
| `S6-boat` | "He sent three men in one small boat…" | A small Japanese wooden rowing boat (tenma) on a misty pre-dawn sea, a samurai in crimson armour at the bow, a monk at the stern oar, a knight in a red surcoat amidships, a single lantern hooded low. |

## 4. Gameplay scenes (the naval raid) — keyframes

Look targets for the playable mission. **Image, 16:9.**

| ID | Prompt |
|---|---|
| `G1-voyage` | Pre-dawn, the three warriors row a small tenma boat through flat grey fog, silver carp visible under the water beside the hull, a far wakō ship's lantern glowing through the mist. |
| `G2-swim` | The samurai and the knight swim low and silent in dark water toward the towering dark hull of a Norse-style warship, a lantern on its rail above, fog all around. Camera at water level. |
| `G3-grapple` | From the water, the samurai throws a grappling harpoon on a rope that arcs up to hook the warship's rail high above him. |
| `G4-deck` | Fight on the deck of a Norse warship at dawn: the samurai with katana drawn against axe-wielding raiders, rigging and a striped sail overhead, the knight bursting up from the hold. |
| `G5-burn` | The warship burning on the water at first light while the samurai leaps from its rail toward a small boat where the monk waits at the oar. |
| `G6-hostage` | Captured Japanese fishermen tied at the mast of a small fishing boat held by raiders, the harbour town on fire behind them. |

## 5. Props — each on its own, centred, plain light-grey background, three views (front, side, three-quarter)

| ID | Prompt |
|---|---|
| `P-tenma` | A Sengoku-era Japanese tenma rowing boat, about 7.5 m long, planked cedar hull darkened by sea water, a raked bow, a flat transom stern, three thwarts, a long sculling oar (ro) at the stern, a coil of rope and a hooded lantern aboard. |
| `P-longship` | A Norse-style warship about 24 m long: clinker-built oak hull, a carved serpent prow, a red-and-white striped square sail on a single mast, round shields along the rail, oar ports, a raised steering platform at the stern. |
| `P-fishboat` | A small Japanese fishing boat with a single mast and a woven mat sail, nets heaped in the bow, wooden floats, a charcoal brazier. |
| `P-harpoon` | A short grappling harpoon: an iron three-pronged hook on an oak shaft, a hemp rope tied through an iron ring, wrapped grip. |
| `P-katana` | Haru's katana and wakizashi in black lacquered saya with crimson sageo cords, the tsuba a plain iron disc with a falling-petal cut-out. |
| `P-roland-kit` | Roland's arming sword in its leather scabbard and a kite shield painted red with a gold lion. |
| `P-chen-staff` | Chen's long hardwood fighting staff with iron end caps, and a string of wooden prayer beads. |
| `P-raider-kit` | A Norse bearded axe, a round painted shield with an iron boss, a spangenhelm with a nose guard, a seax knife. |
| `P-letter` | Sayo's letter: one sheet of washi folded small, sealed with red wax bearing a falling-petal crest, tied with a silk cord for a hawk's jess. Also the inkstone, ink stick, brush and brush rest on a low lacquered desk. |
| `P-seal` | The castle seal: a heavy carved stone seal in a black lacquer box lined with red silk. |
| `P-bell` | A temple watch bell (bonshō) hanging in a small wooden bell tower with a swinging log striker. |
| `P-dock` | Dock set dressing: rice-straw bales, sake barrels, fishing nets on drying racks, wooden crates, paper lanterns on poles, a wooden handcart. |

## 6. Environments — wide establishing images, 16:9, no characters

| ID | Prompt |
|---|---|
| `E-bay` | The bay of Otsu-no-ura from the sea: a harbour town of tiled roofs around a curved bay, a stone mole and wooden quays, the castle on its hill above, a snow-capped mountain behind, pre-dawn blue light, fog lying low on the water. |
| `E-castle` | The castle of Otsu-no-ura: a white-plastered multi-tier keep on steep stone walls, the gate (ōtemon) at the top of a switchback road, pines on the slopes, looking up from the town at dusk. |
| `E-yard` | The castle yard: gravel, a low stone parapet with a view down over the town and bay, a pine, stone lanterns, the keep's base walls. |
| `E-room` | Sayo's writing room: six-mat tatami room, shoji walls, a single paper floor lamp, a low desk, a tokonoma alcove with a scroll and one branch of cherry blossom. |
| `E-quay` | The harbour quay at night during the raid: burning warehouses, smoke, fishing boats ablaze, paper lanterns, the water reflecting the fire. |
| `E-wall` | The town's Outer Wall and its wooden gate at night, watchtowers, torches, raiders' ladders against the wall. |
| `E-market` | The market street: wooden shopfronts with noren curtains, stalls of fish, rice and pottery, lanterns strung across, smoke drifting in from the burning quay. |
| `E-seam` | The seam over the sea: open water at dusk with a tall, thin rift of shimmering light standing on the horizon, the sea beneath it strangely calm and glassy, faint shapes of other skies visible inside the rift. |
| `E-fog` | Open sea before dawn in thick fog: flat dark water, visibility thirty metres, a faint lantern glow far off. Mood reference for the voyage. |

---

## Order that brings the most to life first

1. `sayo-sheet` + `sayo-expressions`: she gets her real 3D model in the opening.
2. The Chronicle clips `C1`–`C11`: the reading becomes moving film while the town loads.
3. `S1`–`S6` and `E-yard`, `E-room`: Sayo's opening shots matched to them.
4. `takamine-sheet`, `kuroda-sheet`, `chieftain-sheet`, `seamcaptain-sheet`: the story's other faces.
5. Props, then the gameplay keyframes and the remaining environments.
