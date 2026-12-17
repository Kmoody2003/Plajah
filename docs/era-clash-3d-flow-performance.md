# Era Clash 3D: Google Flow prompts for voice, performance and motion capture

The companion to `era-clash-3d-flow-prompts.md` (sheets, Chronicle clips, props, environments). This file covers:

1. **Chen's and Roland's lines as performances:** Flow speaks each line and acts it, so we get a voice take, and a face and body to capture onto their rigs.
2. **Motion capture for Haru, Roland and Chen:** each fighting style, plus walking, running, swimming, crouching and climbing, filmed so the motion can be captured.
3. **The new intro, voiced by Lady Sayo:** she introduces herself, and we see her brother die. Her father is in it too. Each line has a Sayo voice prompt and an action prompt for the in-game shot it plays under.

Each prompt is complete on its own: copy one block, paste it into Flow, and run it.

---

## How to hand them back

Drop the results in `D:\Plajah Runtime\forge\flow-in\`, in these folders:

| Folder | What goes in it | File name |
|---|---|---|
| `performance\` | The dialogue clips in part 1 | The line's ID, for example `r-voy1-tease-A.mp4` |
| `mocap\haru\`, `mocap\roland\`, `mocap\chen\` | The movement clips in part 2 | The move's ID, for example `haru-F03-kesa.mp4` |
| `intro\voice\` | Sayo speaking the intro lines in part 3 | `I04-voice.mp4` |
| `intro\action\` | The action clips under each intro line | `I06-action.mp4` |
| `characters\` | The two new character sheets | `kotaro-sheet.png`, `takamine-sheet.png` |

If you make several takes of one ID, add `-t1`, `-t2`. Keep the takes you like; I'll pick by ear and by how well the capture tracks.

**What happens to them:**
- **The voice:** if Flow's voice is better than the one we have, the line uses Flow's audio. I cut it, set it to the game's loudness, and list it in `voice.json`. If not, we keep our recording and only use the acting.
- **The acting:** face and body are tracked from the video and retargeted onto the character's rig. That covers the face's 43 expression shapes and the skeleton.
- **The movement clips:** each becomes an animation clip on the rig.

---

## Rules that make a clip capturable (already written into every prompt)

- **One person in frame.** Nothing passes in front of them, and their head, hands and feet stay in frame.
- **One unbroken shot:** no cuts, no slow motion, no speed ramps, no handheld shake.
- **Even, soft light.** Hard shadows across the face confuse the face tracker.
- **The same costume as their sheet.** The capture reads the body under it.
- **No music and no subtitles.** Dialogue clips carry the voice only, with quiet room tone.
- **Flow clips are 8 seconds.** A line longer than about 20 words is split into parts A, B and C. Each part is spoken as if mid-thought, so the parts join cleanly.

---

## Part 1: Chen's and Roland's lines

The lines are the ones in the game now, as listed in `scripts/eraclash3d/navalVoice.json`. The emotion for each line comes from its direction tag there. The voyage lines are spoken seated in the boat at night, in fog; the hull lines are shouted during the raid. The camera is a locked medium close-up (head, shoulders and hands), so the face reads for capture and the hands carry the gesture.

### Roland

**Who he is on camera:** Roland, an English knight from about 1450, thrown into Sengoku Japan by the Rift. He's in his thirties, broad and hearty, with short wavy brown hair, a short brown beard and a weathered, ruddy face. He wears a full steel plate harness under a deep-red tabard with a gold lion rampant, and a red cloak.

**His voice:** a rough, warm English baritone. He laughs easily and is quick to tease, but there's a soldier's weight under it.

#### `r-voy1-tease-A`: teasing, hearty
```
Medium close-up, locked camera at eye level, front three-quarter view. Roland, an English knight of about 1450 in his thirties, broad and hearty, short wavy brown hair and short brown beard, weathered ruddy face, full steel plate armour under a deep-red tabard with a gold lion, red cloak, sits at the bow of a small wooden rowing boat at night in thick sea fog, lit softly and evenly by a paper lantern beside him. He leans back, grinning, and points a gauntleted finger at someone off camera to his left, teasing. He says, in a rough, hearty English baritone, with a short laugh first: "Ha! Twice since we left the quay you have spoken of the lady on the hill, samurai." Quiet lapping water and creaking wood only, no music, no subtitles. One continuous shot, real-time speed, his face fully visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `r-voy1-tease-B`: teasing, raising an eyebrow
```
Medium close-up, locked camera at eye level, front three-quarter view. Roland, an English knight of about 1450 in his thirties, broad and hearty, short wavy brown hair and short brown beard, weathered ruddy face, full steel plate armour under a deep-red tabard with a gold lion, red cloak, sits at the bow of a small wooden rowing boat at night in thick sea fog, lit softly and evenly by a paper lantern beside him. He leans in toward someone off camera to his left, eyebrows raised, a sly knowing smile, teasing his friend. He says, in a rough, hearty English baritone: "Speak plain — is that fealty to the fortress, or has the noble Crimson Blade caught a tender heart for Lord Takamine's daughter?" Quiet lapping water and creaking wood only, no music, no subtitles. One continuous shot, real-time speed, his face fully visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `r-voy1-love-A`: rueful, the grin falling away
```
Medium close-up, locked camera at eye level, front three-quarter view. Roland, an English knight of about 1450 in his thirties, broad and hearty, short wavy brown hair and short brown beard, weathered ruddy face, full steel plate armour under a deep-red tabard with a gold lion, red cloak, sits at the bow of a small wooden rowing boat at night in thick sea fog, lit softly and evenly by a paper lantern. His grin fades; he lowers his eyes and raises an open hand in apology to the friend he teased, off camera to his left. He says, softer, rueful: "Forgive me, my friend. A jest pushed too far." Quiet lapping water only, no music, no subtitles. One continuous shot, real-time speed, his face fully visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `r-voy1-love-B`: wistful, remembering
```
Medium close-up, locked camera at eye level, front three-quarter view. Roland, an English knight of about 1450 in his thirties, broad and hearty, short wavy brown hair and short brown beard, weathered ruddy face, full steel plate armour under a deep-red tabard with a gold lion, red cloak, sits at the bow of a small wooden rowing boat at night in thick sea fog, lit softly and evenly by a paper lantern. He looks away into the fog, far off, his voice low and wistful, a man remembering a promise. He says: "Before the Rift hurled me onto your shores, there was a woman back home I swore I would return to." Quiet lapping water only, no music, no subtitles. One continuous shot, real-time speed, his face fully visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `r-voy1-love-C`: wistful, nearly a whisper
```
Close-up, locked camera at eye level, front three-quarter view. Roland, an English knight of about 1450 in his thirties, short wavy brown hair and short brown beard, weathered ruddy face, steel plate armour and a deep-red tabard, sits in a small wooden boat at night in thick fog, lit softly by a paper lantern whose glow blurs in the mist. Eyes glistening but steady, a faint sad smile, he watches the lantern light in the fog. He says, quietly, almost to himself: "When the mist blurs the lanterns, I still see her waiting by the wall." Quiet lapping water only, no music, no subtitles. One continuous shot, real-time speed. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `r-voy2-thrill-A`: exhilarated, laughing
```
Medium close-up, locked camera at eye level, front three-quarter view. Roland, an English knight of about 1450 in his thirties, broad and hearty, short wavy brown hair and short brown beard, weathered ruddy face flushed and sweating, steel plate armour spattered with soot under a deep-red tabard with a gold lion, sits in a small wooden boat at night in fog, a burning ship glowing orange behind him, soft even light on his face. Breathless, exhilarated, he throws his head back and laughs, then claps a gauntlet on his knee. He says, booming: "Now that is how you wake a sleeping fleet!" Crackling distant fire and water only, no music, no subtitles. One continuous shot, real-time speed, his face fully visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `r-voy2-thrill-B`: boisterous, boasting
```
Medium close-up, locked camera at eye level, front three-quarter view. Roland, an English knight of about 1450 in his thirties, broad and hearty, short wavy brown hair and short brown beard, weathered ruddy face flushed, soot-streaked steel plate armour under a deep-red tabard with a gold lion, sits in a small wooden boat at night in fog, a burning ship glowing behind him, soft even light on his face. Grinning wide, boasting, he mimes a sword stroke with one hand as he tells it. He says, boisterous and laughing: "Half the rogues in the lower hold had not even set down their cups before my blade sang through them!" Crackling distant fire and water only, no music, no subtitles. One continuous shot, real-time speed, hands and face visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `r-voy3-honor-A`: fierce, steady
```
Medium close-up, locked camera at eye level, front view. Roland, an English knight of about 1450 in his thirties, broad, short wavy brown hair and short brown beard, weathered face set hard, steel plate armour under a deep-red tabard with a gold lion, red cloak, sits forward in a small wooden boat at night in fog, soft even lantern light on his face. No smile now: fierce, certain, his jaw set, looking straight at his friend just off camera. He says, low and fierce: "Brigands burning honest folk in their beds is the same villainy in any century, Haru." Lapping water only, no music, no subtitles. One continuous shot, real-time speed, his face fully visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `r-voy3-honor-B`: fierce, eager
```
Medium close-up, locked camera at eye level, front view. Roland, an English knight of about 1450 in his thirties, broad, short wavy brown hair and short brown beard, weathered face, steel plate armour under a deep-red tabard with a gold lion, sits forward in a small wooden boat at night in fog, soft even lantern light on his face. A fierce grin breaks through; he rolls his sword shoulder and grips the hilt at his hip, eager for the fight. He says, hearty and fierce: "Point me toward the captain's hull — my sword arm is still warm!" Lapping water only, no music, no subtitles. One continuous shot, real-time speed, his face and hands visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `r-voy4-quiet`: quiet, thoughtful
```
Close-up, locked camera at eye level, front three-quarter view. Roland, an English knight of about 1450 in his thirties, short wavy brown hair and short brown beard, weathered face, steel plate armour under a deep-red tabard, sits in a small wooden boat in pale pre-dawn fog, soft grey even light. Quiet and thoughtful, he looks from one companion to the other off camera, then down at his hands, shaking his head slowly in wonder. He says, quietly: "Three strangers torn from three ages... dropped into one wooden skiff on the very night a city needed saving." Soft lapping water only, no music, no subtitles. One continuous shot, real-time speed. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `r-hull-charge`: shouting, eager, mid-action
```
Medium shot, locked camera at chest height. Roland, an English knight of about 1450 in his thirties, broad, short wavy brown hair and short brown beard, steel plate armour under a deep-red tabard with a gold lion, longsword in hand, stands on the deck of a wooden ship at night by an open hatch, torchlight even on his face. He turns his head to shout to a comrade off camera to the right, grinning, then swings one leg over the hatch's edge to drop below. He shouts, eager: "Take the deck, Haru — I'm dropping into the hold to clear the rats below!" Creaking timber and distant shouting only, no music, no subtitles. One continuous shot, real-time speed, his whole upper body in frame. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `r-hull-mid`: laughing, breathless
```
Medium shot, locked camera at chest height. Roland, an English knight of about 1450 in his thirties, short wavy brown hair and short brown beard, flushed and breathless, steel plate armour under a deep-red tabard, longsword lowered, stands in the dim cramped hold of a wooden ship lit evenly by a hanging lantern, wine cups knocked over on a barrel behind him. Chest heaving, he laughs, wiping his brow with the back of a gauntlet. He says, laughing and breathless: "Haha! Three down in the bilge — didn't even spill their wine!" Creaking hull only, no music, no subtitles. One continuous shot, real-time speed, his face fully visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `r-hull-clear`: shouting up, urgent
```
Medium shot, locked camera at chest height, looking slightly up at him. Roland, an English knight of about 1450 in his thirties, short wavy brown hair and short brown beard, steel plate armour under a deep-red tabard, longsword in hand, stands at the foot of a ladder in a ship's hold lit by a lantern, looking up toward the open hatch above, cupping his free hand to his mouth. He shouts, urgent: "Hold is clear, Haru! Put the torch to her and jump!" Creaking timber, distant flames only, no music, no subtitles. One continuous shot, real-time speed, his face visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

### Chen

**Who he is on camera:** Chen, a Chinese warrior-monk of the Ming dynasty in his forties, thrown into Sengoku Japan by the sea's seam. He has a shaved head and a calm, lined face. He wears an ochre-orange robe with rolled sleeves under a red-brown patched kasaya over one shoulder, wooden prayer beads, a sash at the waist and dark trousers with white leg wraps, and carries a long wooden staff on his back.

**His voice:** a warm, gentle baritone with a light Chinese accent. He's unhurried, often wry, and earnest when it matters.

#### `c-voy1-fish-A`: quietly delighted
```
Medium close-up, locked camera at eye level, front three-quarter view. Chen, a Chinese Ming-dynasty warrior-monk in his forties, shaved head, calm lined face, ochre-orange robe with rolled sleeves under a red-brown patched kasaya over one shoulder, wooden prayer beads, a long wooden staff across his back, stands at the stern of a small wooden boat at night in thick fog holding the long sculling oar, lit softly and evenly by a paper lantern. He looks down over the side into the water, and his face lights with quiet delight; he points down with one hand. He says, warm and gentle, with a light Chinese accent: "Look down beside the keel — a silver carp gliding right beneath our oar." Lapping water only, no music, no subtitles. One continuous shot, real-time speed, his face fully visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `c-voy1-fish-B`: gentle, content
```
Medium close-up, locked camera at eye level, front three-quarter view. Chen, a Chinese Ming-dynasty warrior-monk in his forties, shaved head, calm lined face, ochre-orange robe under a red-brown patched kasaya, wooden prayer beads, a staff across his back, stands at the stern of a small wooden boat at night in fog, hands on the sculling oar, lit softly by a paper lantern. He looks up from the water to his companions off camera with a small contented smile and a slight nod. He says, warm and gentle, with a light Chinese accent: "The winds have favored us tonight, my brothers, as well as the waters. A good omen." Lapping water only, no music, no subtitles. One continuous shot, real-time speed, his face fully visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `c-voy2-humor-A`: wry
```
Medium close-up, locked camera at eye level, front three-quarter view. Chen, a Chinese Ming-dynasty warrior-monk in his forties, shaved head, calm lined face with soot on one cheek, ochre-orange robe under a red-brown patched kasaya, wooden prayer beads, stands at the stern of a small wooden boat at night in fog working the sculling oar, a burning ship glowing far behind, soft even light on his face. A dry, amused look; he tilts his head toward each companion off camera in turn as he names them. He says, wry, with a light Chinese accent: "A western knight brings thunder, a samurai brings the silent cut," Lapping water and distant fire only, no music, no subtitles. One continuous shot, real-time speed, his face visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `c-voy2-humor-B`: wry, smiling
```
Medium close-up, locked camera at eye level, front three-quarter view. Chen, a Chinese Ming-dynasty warrior-monk in his forties, shaved head, calm lined face with soot on one cheek, ochre-orange robe under a red-brown patched kasaya, wooden prayer beads, at the stern of a small wooden boat at night in fog, both hands on the sculling oar, soft even light on his face. He lifts the oar slightly as if presenting it, a patient long-suffering smile, then shakes his head, amused. He says, wry and warm, with a light Chinese accent: "and the humble monk is left holding the oar so neither of them drowns. Truly, Heaven builds curious brotherhoods." Lapping water only, no music, no subtitles. One continuous shot, real-time speed, his face visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `c-voy3-tea-A`: wry, a little weary
```
Medium close-up, locked camera at eye level, front three-quarter view. Chen, a Chinese Ming-dynasty warrior-monk in his forties, shaved head, calm lined face, ochre-orange robe under a red-brown patched kasaya, wooden prayer beads, at the stern of a small wooden boat at night in smoky fog, sculling, soft even light on his face. A wry sigh, eyebrows lifting, a little weary. He says, wry, with a light Chinese accent: "And I would far rather be steeping mountain tea than ferrying two madmen into embers and fog." Lapping water only, no music, no subtitles. One continuous shot, real-time speed, his face visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `c-voy3-tea-B`: earnest, resolved
```
Close-up, locked camera at eye level, front view. Chen, a Chinese Ming-dynasty warrior-monk in his forties, shaved head, calm lined face, ochre-orange robe under a red-brown patched kasaya, wooden prayer beads, in a small wooden boat at night in smoky fog, soft even light on his face. The humour leaves his face; he becomes earnest and still, looking straight ahead toward the burning city. He says, quietly and earnestly, with a light Chinese accent: "Yet a temple that closes its doors to a burning city is nothing but empty wood." Lapping water and a distant bell only, no music, no subtitles. One continuous shot, real-time speed. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `c-voy4-past1-A`: quiet, reflective
```
Close-up, locked camera at eye level, front three-quarter view. Chen, a Chinese Ming-dynasty warrior-monk in his forties, shaved head, calm lined face, ochre-orange robe under a red-brown patched kasaya, wooden prayer beads in one hand, sits at the stern of a small wooden boat in pale pre-dawn fog, soft grey even light. Quiet and reflective, he slowly turns the beads through his fingers, looking far off. He says, quietly, with a light Chinese accent: "Before the sea split open and cast me onto your coast, I kept a quiet monastery high across the western mountains." Soft lapping water only, no music, no subtitles. One continuous shot, real-time speed. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `c-voy4-past1-B`: quiet, rueful
```
Close-up, locked camera at eye level, front three-quarter view. Chen, a Chinese Ming-dynasty warrior-monk in his forties, shaved head, calm lined face, ochre-orange robe under a red-brown patched kasaya, sits at the stern of a small wooden boat in pale pre-dawn fog, soft grey even light. He opens his hands and looks down at them, calloused and scarred, a faint rueful smile. He says, quietly, with a light Chinese accent: "Twenty winters I trained my hands to stillness, believing my days of conflict were dust behind me." Soft lapping water only, no music, no subtitles. One continuous shot, real-time speed, face and hands visible. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `c-voy4-past2-A`: gentle wonder
```
Close-up, locked camera at eye level, front three-quarter view. Chen, a Chinese Ming-dynasty warrior-monk in his forties, shaved head, calm lined face, soot on his sleeve, ochre-orange robe under a red-brown patched kasaya, sits in a small wooden boat in pale pre-dawn fog, soft grey even light. He brushes the soot on his sleeve with two fingers and smiles softly in gentle wonder. He says, gently, with a light Chinese accent: "Yet here I sit with soot upon my sleeves," Soft lapping water only, no music, no subtitles. One continuous shot, real-time speed. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `c-voy4-past2-B`: gentle wonder, looking to the dawn
```
Close-up, locked camera at eye level, front three-quarter view. Chen, a Chinese Ming-dynasty warrior-monk in his forties, shaved head, calm lined face, ochre-orange robe under a red-brown patched kasaya, sits in a small wooden boat in pale pre-dawn fog that is beginning to glow, soft even light. He glances at each companion off camera, then lifts his eyes to the brightening horizon. He says, gently, with a light Chinese accent: "between a samurai of Sengoku and a knight of another realm, rowing toward a breaking dawn." Soft lapping water only, no music, no subtitles. One continuous shot, real-time speed. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `c-voy4-fate-A`: soft, searching
```
Close-up, locked camera at eye level, front view. Chen, a Chinese Ming-dynasty warrior-monk in his forties, shaved head, calm lined face, ochre-orange robe under a red-brown patched kasaya, wooden prayer beads, sits in a small wooden boat as the morning mist begins to part, soft warm even light. Soft and searching, he looks from one brother to the other off camera. He says, softly, with a light Chinese accent: "Tell me, my brothers — as the morning mist parts and the bells of Otsu-no-ura wake..." A distant temple bell and soft water only, no music, no subtitles. One continuous shot, real-time speed. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `c-voy4-fate-B`: awed
```
Close-up, locked camera at eye level, front view. Chen, a Chinese Ming-dynasty warrior-monk in his forties, shaved head, calm lined face, ochre-orange robe under a red-brown patched kasaya, sits in a small wooden boat in parting golden morning mist, soft warm even light. Awed and humbled, he lifts his gaze upward as though to the heavens, his voice dropping almost to a whisper by the end. He says, softly, with a light Chinese accent: "what divine force orchestrated our fates, drew three distant worlds together, and placed us side by side for this hour?" Soft water only, no music, no subtitles. One continuous shot, real-time speed. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `c-hold-boat`: calm whisper
```
Medium close-up, locked camera at eye level, front three-quarter view. Chen, a Chinese Ming-dynasty warrior-monk in his forties, shaved head, calm lined face, ochre-orange robe under a red-brown patched kasaya, both hands steady on the sculling oar at the stern of a small wooden boat at night in thick fog, a dark ship's hull looming behind, soft dim even light on his face. Calm and low, he nods toward the water and whispers. He whispers, with a light Chinese accent: "Slip in quiet, both of you. I will hold the skiff here in the mist and have the oar poised for your leap." Near-silent lapping water only, no music, no subtitles. One continuous shot, real-time speed. Grounded photoreal cinematic look, 35 mm film grain.
```

---

## Part 2: Motion capture of Haru, Roland and Chen

**How to shoot every move:**
- **The set:** an empty grey photo studio with a seamless floor and curved wall, flat even light, no shadows across the body.
- **The camera:** at waist height, far enough back that the whole body stays in frame with room to spare.
- **Four camera types:**
  - **360:** the camera orbits the character once at a steady distance and height over the 8 seconds, while he performs on the spot. Use it for stances, fighting moves done in place, and idles.
  - **Track:** the camera dollies sideways alongside him at a steady distance, keeping him centred. Use it for walks, runs and anything that travels.
  - **Front:** a locked camera facing him, for moves done in place.
  - **Side:** a locked camera at 90°.
- **Takes per move:** a 360 take, plus a **side** or **track** take. Two angles of the same move capture far better than one.

**The ending for every movement prompt:** each block below already ends with this line.

> Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.

**Who they are, as written into each prompt:**
- **Haru:** a Japanese samurai, about 30, lean and fast, black hair tied up in a topknot with a long tail. He wears red-and-navy laced lamellar armour (tosei-gusoku) over a navy kosode and hakama, shin guards and straw sandals, with a katana and wakizashi in a navy sash.
- **Roland:** an English knight of about 1450, in his thirties, broad, with short wavy brown hair and a short brown beard. He wears a full steel plate harness under a deep-red tabard with a gold lion, a red cloak, and a longsword at his hip.
- **Chen:** a Chinese Ming-dynasty warrior-monk in his forties with a shaved head. He wears an ochre-orange robe with rolled sleeves under a red-brown patched kasaya, prayer beads, dark trousers with white leg wraps and black cloth shoes, and fights with a long wooden staff.

**What each fights with, in period:**
- **Haru:** Sengoku battlefield swordsmanship. Its cuts are practical and committed, from the three guards the game uses: high (jōdan), middle (chūdan) and low (gedan).
- **Roland:** the 15th-century longsword fought in armour. He cuts and thrusts at the gaps, grips the blade with his left hand (half-sword) to thrust, strikes with the pommel and the cross, and shoulder-charges.
- **Chen:** the Ming warrior-monks' staff (gun). He sweeps, smashes and thrusts, spins the staff in a figure-eight, and fights empty-handed with palm strikes and kicks.

### The moves all three need (one set per character)

In each prompt, swap `[CHARACTER]` for that character's description above. The IDs run `haru-M01`, `roland-M01`, `chen-M01` and so on.

| ID | Move | Camera | Prompt (paste the character in, then the ending line) |
|---|---|---|---|
| `M01-idle` | Combat idle, breathing | 360 | `[CHARACTER] stands in a relaxed ready stance, weight even, breathing slowly, eyes scanning ahead, small natural shifts of weight, weapon held ready.` |
| `M02-walk` | Walk | Track and 360 | `[CHARACTER] walks at a natural steady pace in a straight line across the studio, arms swinging naturally, weapon carried at the hip/back, looking ahead.` (For the 360 take: `walks slowly in a wide circle around the camera`.) |
| `M03-run` | Run | Track | `[CHARACTER] runs at a steady jogging pace in a straight line across the studio, carrying the weight of his gear, weapon held at his side.` |
| `M04-sprint` | Sprint | Track | `[CHARACTER] sprints flat out across the studio, leaning forward, arms pumping, then skids to a hard stop and turns to face the camera.` |
| `M05-turn` | Turns while walking | Front | `[CHARACTER] walks toward the camera, turns sharply 90 degrees to his left, walks three steps, turns 180 degrees, and walks back.` |
| `M06-crouch-idle` | Crouch, waiting | 360 | `[CHARACTER] drops into a low crouch on the balls of his feet, one hand near the floor, weapon held low, motionless and alert, slowly looking left and right.` |
| `M07-sneak` | Sneaking crouch-walk | Track | `[CHARACTER] moves forward in a low crouch, stepping heel-to-toe silently, knees bent, body low, weapon held close, looking ahead.` |
| `M08-jump` | Running jump | Side | `[CHARACTER] runs three steps and leaps forward over a low gap, landing on both feet, absorbing the landing in his knees, and runs on.` |
| `M09-climb-rope` | Climbing a rope up a ship's hull | Side and front | `[CHARACTER] climbs hand over hand up a thick rope hanging against a tall vertical wooden wall, feet braced against the wall, steady rhythm, from the floor to the top of the frame.` |
| `M10-climb-rail` | Pulling up over a ship's rail | Side | `[CHARACTER] hangs from the top of a chest-high wooden rail, pulls himself up, swings a leg over, and drops into a crouch on the other side.` |
| `M11-vault` | Vaulting a low wall | Side | `[CHARACTER] runs at a waist-high wooden barrier, plants one hand, vaults over it sideways, and keeps running.` |
| `M12-ladder` | Climbing a ladder | Side | `[CHARACTER] climbs a steep wooden ladder quickly, hands and feet alternating, from the floor to the top of the frame.` |
| `M13-swim` | Quiet breaststroke | Side and front | `In a large calm indoor pool with clear water and flat even light, [CHARACTER] swims a slow, quiet breaststroke at the surface, head low, only his face above the water, gear on, moving steadily across the frame.` |
| `M14-tread` | Treading water | 360 | `In a large calm indoor pool with clear water and flat even light, [CHARACTER] treads water on the spot, head and shoulders above the surface, looking up toward a tall wall, calm and quiet.` |
| `M15-slip-in` | Slipping into the water from a boat | Side | `[CHARACTER] sits on the edge of a small wooden rowing boat floating in a calm pool, swings his legs over, and slides silently into the water feet first, then turns to swim away low.` |
| `M16-climb-out` | Climbing out of the water into a boat | Side | `In a calm pool, [CHARACTER] swims to the side of a small wooden rowing boat, grips the edge, and hauls himself up and over into the boat, water streaming off him.` |
| `M17-hit-light` | Taking a light hit | Front and side | `[CHARACTER] in his ready stance flinches back from a blow to the chest, staggers one step, and recovers his guard.` |
| `M18-hit-heavy` | Knocked down and back up | Side | `[CHARACTER] is knocked off his feet backward by a heavy blow, lands on his back, rolls to one side, and gets back up into his guard.` |
| `M19-roll` | Dodge roll | Side | `[CHARACTER] dives forward into a shoulder roll across the floor and comes up on his feet in his ready stance.` |
| `M20-throw` | Throwing a grappling hook | Side and front | `[CHARACTER] swings a grappling hook on a rope twice at his side, then throws it high and forward, and pulls the rope taut with both hands.` |
| `M21-torch` | Setting a fire | 360 | `[CHARACTER] crouches, strikes a torch alight, and thrusts it into a heap of rope and timber at his feet, then steps back.` |
| `M22-victory` | Catching his breath after a fight | 360 | `[CHARACTER] lowers his weapon after a hard fight, breathing heavily, straightens up, and rolls his shoulders, looking around.` |

### Haru: Sengoku battlefield swordsmanship

The prompts below already include Haru and the ending line.

#### `haru-F01-draw`: draw-cut from the scabbard (360 and front)
```
Haru, a Japanese samurai about 30, lean and fast, black hair in a topknot with a long tail, red-and-navy laced lamellar armour over a navy kosode and hakama, shin guards, straw sandals, katana and wakizashi in a navy sash, stands relaxed with his hand resting on his katana's hilt, then in one smooth motion draws and cuts horizontally across in a single stroke, ending in a balanced middle guard. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

#### `haru-F02-guards`: the three guards, high, middle and low (360)
```
Haru, a Japanese samurai about 30, lean and fast, black hair in a topknot with a long tail, red-and-navy laced lamellar armour over a navy kosode and hakama, shin guards, straw sandals, katana held in both hands, moves through three sword guards, holding each for two seconds: the middle guard with the blade pointed at an opponent's throat, then the high guard with the sword raised above his head, then the low guard with the blade pointed at the ground ahead, his feet shifting with each. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

#### `haru-F03-kesa`: diagonal downward cut (side and 360)
```
Haru, a Japanese samurai about 30, lean and fast, black hair in a topknot with a long tail, red-and-navy laced lamellar armour over a navy kosode and hakama, shin guards, straw sandals, katana in both hands, steps forward from the high guard and cuts diagonally down from right shoulder to left hip with full commitment, then returns to guard, and repeats the cut from the other side. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

#### `haru-F04-rising`: rising cut, then thrust (side)
```
Haru, a Japanese samurai about 30, lean and fast, black hair in a topknot with a long tail, red-and-navy laced lamellar armour over a navy kosode and hakama, shin guards, straw sandals, katana in both hands, from the low guard sweeps the blade upward in a rising diagonal cut, then steps in and drives a straight two-handed thrust forward at throat height, and recovers to middle guard. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

#### `haru-F05-combo`: three-cut combination while advancing (track)
```
Haru, a Japanese samurai about 30, lean and fast, black hair in a topknot with a long tail, red-and-navy laced lamellar armour over a navy kosode and hakama, shin guards, straw sandals, katana in both hands, advances across the studio with three fast connected cuts: a horizontal cut left to right, a diagonal downward cut, and a final overhead vertical cut, each with a step forward, ending low and still. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

#### `haru-F06-parry`: deflect and counter-cut (side and front)
```
Haru, a Japanese samurai about 30, lean and fast, black hair in a topknot with a long tail, red-and-navy laced lamellar armour over a navy kosode and hakama, shin guards, straw sandals, katana in both hands, raises his blade at an angle to deflect an imagined overhead blow so it slides off to his side, steps off the line, and answers with an instant cut to the opponent's wrist and side. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

#### `haru-F07-unarmed`: punch, elbow, kick and grapple throw (360)
```
Haru, a Japanese samurai about 30, lean and fast, black hair in a topknot with a long tail, red-and-navy laced lamellar armour over a navy kosode and hakama, shin guards, straw sandals, katana sheathed in a navy sash, fights empty-handed in armour: a short straight punch, a rising elbow strike, a front push kick, then he seizes an imagined opponent's collar and arm and turns his hip to throw him over it to the ground. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

#### `haru-F08-bow`: drawing and loosing a bow (side and front)
```
Haru, a Japanese samurai about 30, lean and fast, black hair in a topknot with a long tail, red-and-navy laced lamellar armour over a navy kosode and hakama, shin guards, straw sandals, holds a tall Japanese longbow, nocks an arrow, raises the bow above his head and draws it down to full draw beside his cheek, holds steady for a breath, looses, and follows through. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

#### `haru-F09-finisher`: a decisive finishing cut (360)
```
Haru, a Japanese samurai about 30, lean and fast, black hair in a topknot with a long tail, red-and-navy laced lamellar armour over a navy kosode and hakama, shin guards, straw sandals, katana in both hands, gathers himself in the high guard, then explodes forward two steps with one great overhead cut that ends low with his back knee almost touching the floor, holds still, then rises. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

#### `haru-F10-sheathe`: flicking the blade and sheathing (front and 360)
```
Haru, a Japanese samurai about 30, lean and fast, black hair in a topknot with a long tail, red-and-navy laced lamellar armour over a navy kosode and hakama, shin guards, straw sandals, katana in his right hand, flicks the blade sharply down and to the side to shake it clean, then slides it slowly and precisely back into the scabbard at his left hip, his left hand guiding the mouth of the scabbard, and stands calm. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

#### `haru-F11-block-hit`: taking a blow on the blade (side)
```
Haru, a Japanese samurai about 30, lean and fast, black hair in a topknot with a long tail, red-and-navy laced lamellar armour over a navy kosode and hakama, shin guards, straw sandals, katana in both hands, braces in the middle guard and catches a heavy imagined axe blow on his blade, his arms and knees absorbing the shock and sliding back half a step, then pushes the weight off and resets. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

### Roland: the longsword in armour, c. 1450

#### `roland-F01-guards`: the longsword guards (360)
```
Roland, an English knight of about 1450 in his thirties, broad, short wavy brown hair and short brown beard, full steel plate armour under a deep-red tabard with a gold lion, red cloak, a two-handed longsword in both hands, moves through four guards, holding each for a moment: the sword held high beside his right shoulder, then the point aimed forward from his hip with the hilt low, then the hilt beside his head with the point aimed at an opponent's face, then the blade held out at full length toward the opponent. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

#### `roland-F02-wrath`: the great descending cut (side and 360)
```
Roland, an English knight of about 1450 in his thirties, broad, short wavy brown hair and short brown beard, full steel plate armour under a deep-red tabard with a gold lion, red cloak, a two-handed longsword, steps forward from the high guard by his shoulder and delivers a powerful diagonal descending cut with his whole body behind it, ending with the point threatening forward, then returns to guard. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

#### `roland-F03-crosscut`: horizontal cross-cut (side)
```
Roland, an English knight of about 1450 in his thirties, broad, short wavy brown hair and short brown beard, full steel plate armour under a deep-red tabard with a gold lion, red cloak, a two-handed longsword, steps diagonally forward and swings a flat horizontal cut at head height with his hands high and the blade level, thumb behind the blade, then a second from the other side. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

#### `roland-F04-halfsword`: half-sword thrust at the armour's gaps (side and front)
```
Roland, an English knight of about 1450 in his thirties, broad, short wavy brown hair and short brown beard, full steel plate armour under a deep-red tabard with a gold lion, red cloak, holds his longsword with his right hand on the grip and his gauntleted left hand gripping the middle of the blade, and drives three short precise thrusts forward at an imagined opponent's armpit, visor and groin, stepping in with each. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

#### `roland-F05-pommel`: pommel strike and reversed-sword blow (360)
```
Roland, an English knight of about 1450 in his thirties, broad, short wavy brown hair and short brown beard, full steel plate armour under a deep-red tabard with a gold lion, red cloak, closes in and slams the pommel of his longsword forward into an imagined face, then flips the sword in his hands, gripping the blade with both gauntlets, and swings the cross-guard down like a hammer. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

#### `roland-F06-charge`: shoulder charge and kick (side)
```
Roland, an English knight of about 1450 in his thirties, broad, short wavy brown hair and short brown beard, full steel plate armour under a deep-red tabard with a gold lion, red cloak, longsword in his right hand, runs three heavy steps and drives his armoured shoulder into an imagined opponent, then plants his feet and delivers a hard front kick, and brings his sword back to guard. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

#### `roland-F07-bind`: catching a blow, binding and countering (side)
```
Roland, an English knight of about 1450 in his thirties, broad, short wavy brown hair and short brown beard, full steel plate armour under a deep-red tabard with a gold lion, red cloak, a two-handed longsword, meets an imagined incoming cut with his own blade, holds the blades crossed and pressing, then winds his blade over the other and thrusts in, stepping forward. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

#### `roland-F08-drop`: dropping down through a hatch (side)
```
Roland, an English knight of about 1450 in his thirties, broad, short wavy brown hair and short brown beard, full steel plate armour under a deep-red tabard with a gold lion, red cloak, longsword in hand, swings his legs over the edge of a raised wooden platform about two metres high, drops down feet first, lands heavily in a crouch with his armour clanking, and rises straight into his guard. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

#### `roland-F09-flourish`: a showman's flourish (360)
```
Roland, an English knight of about 1450 in his thirties, broad, short wavy brown hair and short brown beard, full steel plate armour under a deep-red tabard with a gold lion, red cloak, grins and spins his longsword once in a confident one-handed flourish, rests the blade on his armoured shoulder, and beckons an imagined opponent forward with his free hand. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

### Chen: the Ming warrior-monks' staff

#### `chen-F01-ready`: drawing the staff from his back to the ready stance (360)
```
Chen, a Chinese Ming-dynasty warrior-monk in his forties, shaved head, ochre-orange robe with rolled sleeves under a red-brown patched kasaya, prayer beads, dark trousers with white leg wraps and black cloth shoes, reaches over his shoulder, pulls a long wooden staff from his back, swings it around in front of him, and settles into a low wide stance with the staff held diagonally across his body in both hands, calm and centred. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

#### `chen-F02-spin`: figure-eight staff spin, walking forward (track and 360)
```
Chen, a Chinese Ming-dynasty warrior-monk in his forties, shaved head, ochre-orange robe with rolled sleeves under a red-brown patched kasaya, prayer beads, dark trousers with white leg wraps and black cloth shoes, spins a long wooden staff in a fast figure-eight on either side of his body, hands sliding along the staff, stepping steadily forward, then stops it dead in a ready stance. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

#### `chen-F03-sweep`: low sweep and overhead smash (side)
```
Chen, a Chinese Ming-dynasty warrior-monk in his forties, shaved head, ochre-orange robe with rolled sleeves under a red-brown patched kasaya, prayer beads, dark trousers with white leg wraps and black cloth shoes, drops low and sweeps his long wooden staff in a wide arc at ankle height, then rises and swings the staff overhead and brings it smashing straight down in front of him. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

#### `chen-F04-thrusts`: three thrusts with the staff (side and front)
```
Chen, a Chinese Ming-dynasty warrior-monk in his forties, shaved head, ochre-orange robe with rolled sleeves under a red-brown patched kasaya, prayer beads, dark trousers with white leg wraps and black cloth shoes, holds a long wooden staff like a spear and drives three fast straight thrusts forward with the tip, high, middle and low, his rear hand sliding forward with each, then snaps it back. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

#### `chen-F05-block`: blocking high and low with the staff (360)
```
Chen, a Chinese Ming-dynasty warrior-monk in his forties, shaved head, ochre-orange robe with rolled sleeves under a red-brown patched kasaya, prayer beads, dark trousers with white leg wraps and black cloth shoes, raises a long wooden staff horizontally above his head to block an imagined overhead axe, then drops it vertically to his side to block a low cut, then turns and counter-strikes with the staff's end. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

#### `chen-F06-palms`: empty-hand palm strikes and kicks (360)
```
Chen, a Chinese Ming-dynasty warrior-monk in his forties, shaved head, ochre-orange robe with rolled sleeves under a red-brown patched kasaya, prayer beads, dark trousers with white leg wraps and black cloth shoes, a staff on his back, fights empty-handed: a double palm strike to the chest from a low horse stance, a side kick, a spinning back sweep of the leg, and a rising heel kick, ending calm in a ready stance. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

#### `chen-F07-vault`: pole vault on the staff (side)
```
Chen, a Chinese Ming-dynasty warrior-monk in his forties, shaved head, ochre-orange robe with rolled sleeves under a red-brown patched kasaya, prayer beads, dark trousers with white leg wraps and black cloth shoes, runs forward, plants one end of his long wooden staff on the floor, swings his body up and around it, and lands feet first with both legs kicking forward, then settles into his stance. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

#### `chen-F08-scull`: sculling a boat with the stern oar (side and 360)
```
Chen, a Chinese Ming-dynasty warrior-monk in his forties, shaved head, ochre-orange robe with rolled sleeves under a red-brown patched kasaya, prayer beads, dark trousers with white leg wraps and black cloth shoes, stands at the stern of a small wooden rowing boat floating in a calm indoor pool, working a single long oar over the stern with a smooth side-to-side sculling motion of his whole body, feet planted, steady rhythm. Flat even soft light, his whole body in frame at all times, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

#### `chen-F09-meditate`: still meditation, then rising (360)
```
Chen, a Chinese Ming-dynasty warrior-monk in his forties, shaved head, ochre-orange robe with rolled sleeves under a red-brown patched kasaya, prayer beads, dark trousers with white leg wraps and black cloth shoes, sits cross-legged with his staff across his knees, eyes closed, breathing slowly, turning his prayer beads, then opens his eyes, takes up the staff, and rises smoothly to standing. Empty grey photo studio with a seamless floor, flat even soft light, the whole body from head to feet in frame at all times with space around him, nothing in front of him, one continuous shot, real-time speed, no slow motion, no cuts, no camera shake, no music, no text. Grounded photoreal look.
```

---

## Part 3: The new intro, voiced by Lady Sayo

**What changes from the opening in the game now:**
- **Her brother:** she introduces herself and her brother. We see him lead the harbour watch down to the shore and die there in the raiders' first wave.
- **Her father:** he appears twice. First he raises his two children and leaves for the war; then he reads her letter in his camp and sends the three men.
- **The shots:** each line has an in-game shot that shows what she's saying as she says it.

**Proposed, for you to approve or change:**
- Her brother's name, **Kotarō**. That's "Takamine Kotarō", the eldest son. He's about 20 and wears armour.
- **How he dies:** he holds the shore with the watch. He's struck down at the water's edge, and we see it without gore. His war fan drifts in the surf, and Sayo watches from the castle rail.

**Each line has two prompts:**
- **A voice prompt:** Sayo speaks the line on camera. We take Flow's audio if it's better than our recording, and capture her face either way.
- **An action prompt:** the scene under the line. It gives me the timing and the motion of the people in the shot, captured onto their rigs for the in-game cinematic.

**Her voice:** a young Japanese woman of 17, speaking English with a light Japanese accent. It's soft, low and unhurried, warm, and composed beyond her years. Her grief stays under the surface; she's telling it long after.

**Two new character sheets are needed:** the existing `takamine-sheet` prompt from `era-clash-3d-flow-prompts.md`, plus this one.

#### `kotaro-sheet`: Sayo's brother
```
Character model sheet for a 3D game, full-body turnaround: front, three-quarter front, side profile, back, standing in a relaxed A-pose with arms 30° from the body, orthographic, even neutral studio light, plain light-grey background, same scale in every view, plus a front and profile close-up of the face. Takamine Kotarō, eldest son of a Sengoku-era daimyo, about 20, earnest and brave, the same fine features as his sister, black hair in a topknot, a light do-maru armour in dark red lacing over an indigo kosode and hakama, a helmet with a small falling-petal crest held under one arm, katana and wakizashi at his side, a lacquered war fan tucked in his belt. Historically grounded, photoreal, no text, no watermark.
```

**The Sayo line that goes in every voice prompt:** this description is already written into each voice prompt below.

> Lady Sayo, a Japanese young woman of 17, daughter of a Sengoku daimyo, composed and watchful, long black hair tied low at the nape with a white cord, a deep-indigo kosode with a small white wave-and-pine crest, pale rose and ivory under-collars, a wine-red obi.

### The script

| ID | Sayo says | In-game shot under the line |
|---|---|---|
| `I01` | My name is Sayo, daughter of Lord Takamine. I was seventeen the spring the sea opened. | The castle on its hill at dusk, in fog, then Sayo at the keep's rail looking out over the bay. |
| `I02` | My father raised my brother and me alike: to read a field, a council, and a man's silence. | Years before, warm lamplight: Lord Takamine kneels at a campaign map with his two children, moving markers, and the young Sayo answers him. |
| `I03` | When the war called him inland, he took his spears, and left the castle to my brother Kotarō. | Morning at the castle gate: Lord Takamine in armour hands Kotarō his war fan, mounts, and rides out at the head of his spearmen. Kotarō and Sayo bow. |
| `I04` | On the third night the fog came in. The watch bell rang, and did not stop. | Night. Fog rolls into the bay, a seam of light opens over the water, and a monk in the bell tower rings and rings. |
| `I05` | Kotarō took the watch down to the shore. He looked back once, and raised his hand to me. | Kotarō leads the harbour watch running down the castle road with torches. He stops, turns, and raises a hand toward the keep. Sayo at the rail raises hers. |
| `I06` | They came out of the fog in fur and iron. He held the shore as long as one man could. | The beach: longships grind in, and raiders pour into the surf. Kotarō and the watch hold a line of spears, and he fights. He's struck down at the water's edge, and his war fan drifts in the surf. |
| `I07` | By morning I was my father's only heir, and the castle was mine to keep. | Dawn at the rail: smoke on the shore below. Sayo stands very still, closes her eyes once, and turns away into the keep. |
| `I08` | I wrote to him by one lamp: how many ships, where they beached, what they burned. | Her room: one lamp, the low desk, her brush moving down the paper. |
| `I09` | I wrote my brother's name. I did not write that I was afraid. | Close on the brush: she writes one name, pauses, and her hand trembles once. She steadies it and seals the letter with the Takamine crest. |
| `I10` | Hayate was my father's hawk, not mine. But she knew the way to him, and would not wait for dawn. | At the keep's rail she ties the letter to the goshawk's jess. The hawk launches from her arm and flies the coast north over the burning boats. |
| `I11` | My father read it twice. He could not turn an army; the war would not let him. | A war camp inland at dawn, with banners and smoke. The hawk lands on Lord Takamine's arm. He reads the letter, reads it again, and his hand closes on it. |
| `I12` | So he sent three men in one small boat: his sword-arm, Haru, and two strangers the sea had already given us. | Takamine turns to Haru, who kneels, with Chen and Roland behind him. Then the harbour in fog: the three of them in one small boat. |
| `I13` | Under the fog, more ships were coming. The war would be fought on the water first. | Low on the water: three wakō ships come out of the fog. The shot hands straight to the player in the boat. |

All 13 lines are new and need recording. The six recorded lines (`n-open-*`) stay in the game until these replace them.

### Sayo's voice prompts

#### `I01-voice`
```
Close-up, locked camera at eye level, front three-quarter view. Lady Sayo, a Japanese young woman of 17, daughter of a Sengoku daimyo, composed and watchful, long black hair tied low at the nape with a white cord, a deep-indigo kosode with a small white wave-and-pine crest, pale rose and ivory under-collars, a wine-red obi, stands at the wooden rail of a castle keep at dusk in light fog, soft even light on her face. She looks out over the bay, then turns her eyes to the camera, calm and grave. She says, in a soft, low, unhurried voice with a light Japanese accent: "My name is Sayo, daughter of Lord Takamine. I was seventeen the spring the sea opened." Faint wind only, no music, no subtitles. One continuous shot, real-time speed, her face fully visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `I02-voice`
```
Close-up, locked camera at eye level, front three-quarter view. Lady Sayo, a Japanese young woman of 17, daughter of a Sengoku daimyo, composed and watchful, long black hair tied low at the nape with a white cord, a deep-indigo kosode with a small white wave-and-pine crest, pale rose and ivory under-collars, a wine-red obi, kneels in a dim room lit evenly by a paper lamp. A faint fond smile at a memory, then steady again. She says, softly and warmly, with a light Japanese accent: "My father raised my brother and me alike: to read a field, a council, and a man's silence." Quiet room tone only, no music, no subtitles. One continuous shot, real-time speed, her face fully visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `I03-voice`
```
Close-up, locked camera at eye level, front three-quarter view. Lady Sayo, a Japanese young woman of 17, daughter of a Sengoku daimyo, composed and watchful, long black hair tied low at the nape with a white cord, a deep-indigo kosode with a small white wave-and-pine crest, pale rose and ivory under-collars, a wine-red obi, kneels in a dim room lit evenly by a paper lamp. Proud but quiet, her eyes lowering when she says her brother's name. She says, softly, with a light Japanese accent: "When the war called him inland, he took his spears, and left the castle to my brother Kotarō." Quiet room tone only, no music, no subtitles. One continuous shot, real-time speed, her face fully visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `I04-voice`
```
Close-up, locked camera at eye level, front three-quarter view. Lady Sayo, a Japanese young woman of 17, daughter of a Sengoku daimyo, composed and watchful, long black hair tied low at the nape with a white cord, a deep-indigo kosode with a small white wave-and-pine crest, pale rose and ivory under-collars, a wine-red obi, kneels in a dim room lit evenly by a paper lamp. Her voice drops, tense and hushed, as if listening for the bell again. She says, low and hushed, with a light Japanese accent: "On the third night the fog came in. The watch bell rang, and did not stop." Quiet room tone only, no music, no subtitles. One continuous shot, real-time speed, her face fully visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `I05-voice`
```
Close-up, locked camera at eye level, front three-quarter view. Lady Sayo, a Japanese young woman of 17, daughter of a Sengoku daimyo, composed and watchful, long black hair tied low at the nape with a white cord, a deep-indigo kosode with a small white wave-and-pine crest, pale rose and ivory under-collars, a wine-red obi, kneels in a dim room lit evenly by a paper lamp. Tender, holding back grief; she lifts her hand slightly as she remembers him raising his. She says, softly, with a light Japanese accent: "Kotarō took the watch down to the shore. He looked back once, and raised his hand to me." Quiet room tone only, no music, no subtitles. One continuous shot, real-time speed, her face and hand visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `I06-voice`
```
Close-up, locked camera at eye level, front view. Lady Sayo, a Japanese young woman of 17, daughter of a Sengoku daimyo, composed and watchful, long black hair tied low at the nape with a white cord, a deep-indigo kosode with a small white wave-and-pine crest, pale rose and ivory under-collars, a wine-red obi, kneels in a dim room lit evenly by a paper lamp. Grief held under steel: her voice steady, her eyes glistening, she does not look away. She says, low and steady, with a light Japanese accent: "They came out of the fog in fur and iron. He held the shore as long as one man could." Quiet room tone only, no music, no subtitles. One continuous shot, real-time speed, her face fully visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `I07-voice`
```
Close-up, locked camera at eye level, front three-quarter view. Lady Sayo, a Japanese young woman of 17, daughter of a Sengoku daimyo, composed and watchful, long black hair tied low at the nape with a white cord, a deep-indigo kosode with a small white wave-and-pine crest, pale rose and ivory under-collars, a wine-red obi, stands at a castle rail at grey dawn, soft even light. She closes her eyes once, then opens them, resolved; her chin lifts slightly. She says, quietly, with a light Japanese accent: "By morning I was my father's only heir, and the castle was mine to keep." Faint wind only, no music, no subtitles. One continuous shot, real-time speed, her face fully visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `I08-voice`
```
Close-up, locked camera at eye level, front three-quarter view. Lady Sayo, a Japanese young woman of 17, daughter of a Sengoku daimyo, composed and watchful, long black hair tied low at the nape with a white cord, a deep-indigo kosode with a small white wave-and-pine crest, pale rose and ivory under-collars, a wine-red obi, kneels at a low writing desk lit evenly by one paper lamp, brush in hand. Precise, controlled, almost formal, like a report. She says, softly and evenly, with a light Japanese accent: "I wrote to him by one lamp: how many ships, where they beached, what they burned." Quiet room tone and a faint brush on paper only, no music, no subtitles. One continuous shot, real-time speed, her face fully visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `I09-voice`
```
Close-up, locked camera at eye level, front view. Lady Sayo, a Japanese young woman of 17, daughter of a Sengoku daimyo, composed and watchful, long black hair tied low at the nape with a white cord, a deep-indigo kosode with a small white wave-and-pine crest, pale rose and ivory under-collars, a wine-red obi, kneels at a low writing desk lit evenly by one paper lamp. A small catch in her breath on "my brother's name", then composure. She says, very softly, with a light Japanese accent: "I wrote my brother's name. I did not write that I was afraid." Quiet room tone only, no music, no subtitles. One continuous shot, real-time speed, her face fully visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `I10-voice`
```
Close-up, locked camera at eye level, front three-quarter view. Lady Sayo, a Japanese young woman of 17, daughter of a Sengoku daimyo, composed and watchful, long black hair tied low at the nape with a white cord, a deep-indigo kosode with a small white wave-and-pine crest, pale rose and ivory under-collars, a wine-red obi, stands at a castle rail at night, a leather falconry glove on her left hand, soft even light. A faint, sad warmth for the bird; she looks up and off as if watching it go. She says, softly, with a light Japanese accent: "Hayate was my father's hawk, not mine. But she knew the way to him, and would not wait for dawn." Faint wind only, no music, no subtitles. One continuous shot, real-time speed, her face fully visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `I11-voice`
```
Close-up, locked camera at eye level, front three-quarter view. Lady Sayo, a Japanese young woman of 17, daughter of a Sengoku daimyo, composed and watchful, long black hair tied low at the nape with a white cord, a deep-indigo kosode with a small white wave-and-pine crest, pale rose and ivory under-collars, a wine-red obi, kneels in a dim room lit evenly by a paper lamp. Quiet understanding, no blame; she imagines her father reading. She says, softly, with a light Japanese accent: "My father read it twice. He could not turn an army; the war would not let him." Quiet room tone only, no music, no subtitles. One continuous shot, real-time speed, her face fully visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `I12-voice`
```
Close-up, locked camera at eye level, front three-quarter view. Lady Sayo, a Japanese young woman of 17, daughter of a Sengoku daimyo, composed and watchful, long black hair tied low at the nape with a white cord, a deep-indigo kosode with a small white wave-and-pine crest, pale rose and ivory under-collars, a wine-red obi, kneels in a dim room lit evenly by a paper lamp. A faint note of hope and wonder enters her voice. She says, softly, with a light Japanese accent: "So he sent three men in one small boat: his sword-arm, Haru, and two strangers the sea had already given us." Quiet room tone only, no music, no subtitles. One continuous shot, real-time speed, her face fully visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

#### `I13-voice`
```
Close-up, locked camera at eye level, front view. Lady Sayo, a Japanese young woman of 17, daughter of a Sengoku daimyo, composed and watchful, long black hair tied low at the nape with a white cord, a deep-indigo kosode with a small white wave-and-pine crest, pale rose and ivory under-collars, a wine-red obi, stands at a castle rail before dawn in fog, soft even light. Low and resolute, a commander's quiet. She says, low and steady, with a light Japanese accent: "Under the fog, more ships were coming. The war would be fought on the water first." Faint wind and distant surf only, no music, no subtitles. One continuous shot, real-time speed, her face fully visible throughout. Grounded photoreal cinematic look, 35 mm film grain.
```

### The action under each line

The capture rules from part 2 apply where there are people: one continuous shot, real time, bodies in full view. These scenes are in period settings, not a studio, because they also set the look of the in-game shot.

#### `I01-action`
```
Slow push-in at dusk through light fog toward a white-walled Japanese castle keep on a hill above a harbour bay; at the keep's wooden rail stands a young woman in a deep-indigo kosode, long black hair tied low, looking out over the water. One continuous shot, real-time speed, no cuts. Sengoku-era Japan, c. 1570, grounded photoreal cinematic look, muted earthy palette, light atmospheric haze, 35 mm film grain, no music, no text.
```

#### `I02-action`
```
A warm lamplit room in a Sengoku-era castle, years earlier: a daimyo in his fifties, close-cropped grey hair in a topknot and a short grey beard, in a dark formal kosode, kneels at a large painted campaign map on the tatami with his son of about 16 and his daughter of about 12. He moves a wooden marker and looks at the girl; she leans in and moves another marker in answer; the boy laughs and the father nods, impressed. Locked camera at kneeling height, all three in full view, one continuous shot, real-time speed, no cuts. Grounded photoreal cinematic look, warm soft light, 35 mm film grain, no music, no text.
```

#### `I03-action`
```
Morning at the gate of a Sengoku-era Japanese castle: a daimyo in his fifties in full dark-red lacquered armour with a falling-petal crest on his helmet hands a lacquered war fan to his son, about 20, in lighter red armour; the son bows and takes it; beside him his sister, 17, in a deep-indigo kosode, bows low. The father mounts a horse and rides out through the gate at the head of a column of ashigaru spearmen with tall banners. Locked wide camera, everyone in full view, one continuous shot, real-time speed, no cuts. Grounded photoreal cinematic look, soft morning light, 35 mm film grain, no music, no text.
```

#### `I04-action`
```
Night over a Sengoku-era Japanese harbour: thick fog rolls in across the black water; far out, a thin vertical seam of shimmering light opens above the sea; in a wooden bell tower above the town a monk swings the striker into a great bronze bell again and again. Slow camera drift from the sea to the bell tower, one continuous shot, real-time speed, no cuts. Grounded photoreal cinematic look, cold blue night with warm lantern points, light haze, 35 mm film grain, no music, no text.
```

#### `I05-action`
```
Night, a steep stone road down from a Japanese castle to the harbour: a young samurai of about 20 in dark-red laced armour, a war fan in his belt, leads a dozen harbour watchmen with spears and torches running down the road toward the shore; he stops, turns back toward the castle keep above, and raises one hand high; far above, at the keep's rail, a small figure in indigo raises hers. Camera tracks alongside the runners, then holds on him, his full body in view, one continuous shot, real-time speed, no cuts. Grounded photoreal cinematic look, torchlight and fog, 35 mm film grain, no music, no text.
```

#### `I06-action`
```
Night, a pebble beach below a Japanese harbour in fog: Norse-style longships with striped sails grind onto the shore and tall raiders in fur and mail leap into the surf with round shields and bearded axes. A line of Japanese harbour watchmen with spears holds against them, led by a young samurai of about 20 in dark-red laced armour with a katana. He fights hard, cutting down a raider, then is struck by an axe and falls to his knees at the water's edge, and slumps forward into the surf; his lacquered war fan floats away on the foam. Restrained, no gore. Wide camera at human height, the fighters' full bodies in view, one continuous shot, real-time speed, no slow motion, no cuts. Grounded photoreal cinematic look, firelight and fog, 35 mm film grain, no music, no text.
```

#### `I07-action`
```
Grey dawn at the wooden rail of a Japanese castle keep: a young woman of 17 in a deep-indigo kosode, long black hair tied low, stands very still looking down at smoke rising from the shore far below; she closes her eyes once, opens them, and turns away into the keep. Locked camera, her full figure in view, one continuous shot, real-time speed, no cuts. Grounded photoreal cinematic look, cold soft dawn light, light haze, 35 mm film grain, no music, no text.
```

#### `I08-action`
```
A small room in a Japanese castle at night, lit by one paper lamp: a young woman of 17 in a deep-indigo kosode kneels at a low black lacquer writing desk and writes vertical lines of Japanese characters down a sheet of washi with a brush, quickly and precisely, dipping the brush in an inkstone. Locked camera at desk height, her upper body, hands and the paper in view, one continuous shot, real-time speed, no cuts. Grounded photoreal cinematic look, warm lamplight, 35 mm film grain, no music, no text.
```

#### `I09-action`
```
Close on a young woman's hands at a low lacquer desk by lamplight: her brush writes a short name in Japanese characters at the end of a letter, stops; her hand trembles once; she steadies it, lays the brush down, folds the washi sheet small, and presses a small seal with a falling-petal crest into red wax on the fold. Locked camera, hands and letter in view, one continuous shot, real-time speed, no cuts. Grounded photoreal cinematic look, warm lamplight, 35 mm film grain, no music, no text.
```

#### `I10-action`
```
Night at the rail of a Japanese castle keep: a young woman of 17 in a deep-indigo kosode, a leather falconry glove on her left arm, ties a tiny folded letter to the leather jess of a northern goshawk perched on her glove, lifts her arm, and the hawk launches into the dark; the camera follows the hawk out over the town, along the coast, over burning fishing boats and fog. One continuous shot, real-time speed, no cuts. Grounded photoreal cinematic look, night with firelight below, 35 mm film grain, no music, no text.
```

#### `I11-action`
```
Dawn in a Sengoku-era war camp inland: tall banners, smoke from cook fires, ashigaru resting. A daimyo in his fifties in dark-red lacquered armour stands outside a curtained command enclosure; a goshawk lands on his raised armoured forearm; he unties the small letter from its jess, reads it, then reads it again, and his hand slowly closes on the paper; he stands very still. Locked camera at chest height, his full upper body in view, one continuous shot, real-time speed, no cuts. Grounded photoreal cinematic look, soft dawn light, 35 mm film grain, no music, no text.
```

#### `I12-action`
```
Inside a curtained command enclosure in a war camp at dawn: a daimyo in his fifties in dark-red lacquered armour turns to a samurai who kneels before him in red-and-navy laced lamellar armour with a topknot; behind the samurai stand a shaved-head Chinese warrior-monk in an ochre-orange robe with a staff on his back and an English knight in steel plate armour under a deep-red tabard with a gold lion. The daimyo speaks a few quiet words and points toward the sea; the samurai bows low and rises. Locked wide camera, all four in full view, one continuous shot, real-time speed, no cuts. Grounded photoreal cinematic look, soft dawn light, 35 mm film grain, no music, no text.
```

#### `I13-action`
```
Low on the black water before dawn in thick fog: the prows of three long Norse-style ships with striped square sails glide out of the mist toward the camera, tall raiders at the oars; the camera turns to find a small Japanese wooden rowing boat in the fog with three men aboard, a samurai, a monk at the stern oar and a knight in plate armour, rowing toward them. One continuous shot, real-time speed, no cuts. Grounded photoreal cinematic look, cold blue fog, 35 mm film grain, no music, no text.
```

---

## Order that gets the most into the game first

1. `kotaro-sheet` and `takamine-sheet`. Without them, neither the brother nor the father can be built for the intro.
2. The voice prompts `I01-voice` to `I13-voice`. They decide the intro's timing.
3. The action prompts `I06-action` (the brother's death), `I03-action` (the father leaving) and `I11-action` (the father reading).
4. The rest of the intro's action prompts.
5. **Movement for gameplay:** the moves all three need from `M01` to `M16` for Haru first, since he's the player, then his fighting moves `F01` to `F11`.
6. Roland's and Chen's dialogue performances.
7. Roland's and Chen's movement and fighting moves.
