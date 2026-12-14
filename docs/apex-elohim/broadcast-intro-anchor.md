# Plajah Motorsport Apex: the race-day anchor (proposal)

Status: **proposal for Kenne to approve.** Nothing here has been generated and no credits have been spent. The anchor already appears in the game as on-screen captions and a name strap. The voice is the device's own speech, behind the Settings host-voice switch.

The anchor presents the broadcast intro for circuit races. Festival events keep the Plajah FM radio host who is on air.

---

## 1. Persona

| | |
|---|---|
| Name | **Rhea Castellanos** |
| Role | Apex Race Day anchor (on-screen strap: "Apex Race Day · anchor") |
| Station bug | LIVE · APEX RACE DAY (red #e8283c, gold #ffd166) |
| Background | A former pit-lane reporter who moved up to the anchor desk. She still does her last link of every show from pit lane, which is why the show ends on the player's pit garage. |
| Voice | Warm alto. Calm, quick and precise. Mid-Atlantic broadcast English with a light Latin lilt. She smiles on the welcome and goes quiet and serious for the start. Never shouts; the radio hosts bring the hype. |
| Habits | Likes one stat per link. She calls drivers by car number on air ("car 14"), which also covers names a voice can't say. |
| Sign-off | "Lights out is only the beginning." |
| Label | Virtual presenter, labelled as virtual like the Plajah FM staff. She is not modelled on any real broadcaster. |

## 2. Character design sheet brief

This is the brief for one turnaround sheet. The same sheet becomes the reference for the in-game pit-lane cameo later, using the Plajah avatar system.

- **Build and age:** about 35, athletic, 5'7". Shoulder-length dark brown hair worn back on air. Warm medium-brown skin with light freckles across the nose. Dark eyes.
- **Anchor desk look:** a tailored charcoal blazer with a thin red (#e8283c) piping line on the lapel, a cream shell top, a small gold Apex Race Day pin and a slim earpiece. Simple gold studs, no other jewellery.
- **Pit-lane look:** a team-neutral Apex Race Day field jacket (charcoal with a red shoulder band and a gold "PRESS" tab), a headset with a boom mic, a handheld lip mic with the red flag, and a credential lanyard.
- **Sheet layout:**
  - Front, three-quarter, side and back views, plus the pit-lane look in front and three-quarter.
  - Five expressions: welcome smile, reading a stat, listening on the earpiece, serious "lights out", laughing.
  - Swatches: charcoal #2b2f38, red #e8283c, gold #ffd166, cream #f2efe6.
  - Props: the lip mic, the earpiece, the pin.
- **Style:** photographic "film set" realism to match the FH6 north-star look: soft key light, true skin, no plastic sheen. Plain grey backdrop.

## 3. Voice-over script

How the lines work in the game:
- Every **caption shows the player's real name** (the Plajah name, or the driver name chosen in the menu).
- **Spoken lines say the name only when a voice can be trusted with it.** Otherwise they say "our driver in car N".
- Pre-recorded lines therefore use **car numbers, not names**. Names stay on screen and on the pit garage's team board.
- `{…}` marks text the game fills in.

### Per circuit (recorded once per circuit)

There are 8 circuits: Ironport Grand Circuit, Great Lakes Cliff Raceway, Ironworks Industrial Circuit, Civic Riverfront Street Circuit, Harbor District Street Circuit, Superior Range Circuit, Escarpment Circuit, and Pinewood Rally Stage. Each gets four lines.

1. **Open A:** "Good afternoon and welcome to Apex Race Day, live from the Great Lakes Cliff Raceway."
2. **Open B:** "It's race day at the Great Lakes Cliff Raceway, and we are live on Apex Race Day."
3. **Track A:** "The road course: nine point eight kilometres, a switchback climb and a tunnel. It starts on the beach and finishes a hundred and thirty-five metres above the lake."
4. **Track B:** "Today it's a short one at the Cliff Raceway: nine point eight kilometres, the climb, and that tunnel."

(The other circuits follow the same pattern, using their briefing facts.)

### Shared (recorded once)

**Lineup**
1. "Here is your starting grid."
2. "A full field on the grid today, and the pole sitter leads them away."

**Hero**

The car number is a separate clip, "car one" to "car ninety-nine". There are 98 short clips, or 12 if built from "car" plus the digits.

3. "And all eyes on {car N}. Plenty of work to do from there."
4. "Starting from the back half of the grid: {car N}. Watch this one."
5. "From the front row, {car N}. Everything to lose."

**Filler**

6. "The crews are making their final checks along the grid."
7. "Conditions look good. Tyres are warm, and the grid is set."
8. "A few minutes now to the start. Stay with us."

**Garage and pit lane (the last link, before the camera rises to the sky)**

9. "Down in pit lane, the crew of {car N} have done their work. Now it's up to the driver. Stay with us."
10. "We'll be right back with the start. This is Apex Race Day."
11. "Lights out is only the beginning."

### Weather add-ons (optional, shared)

These are short tags for after a filler line: "Dry and bright." · "Cloud cover, but holding." · "Rain on the way." · "Wet out there, so be careful into turn one."

## 4. What generating it would cost (Magnific credits, from the account's quotes)

| Item | Lines / images | Estimate |
|---|---|---|
| Pilot voice: Cliff Raceway's 4 lines and the 11 shared lines | 15 lines | ≈ 450 credits |
| Full voice: 8 circuits × 4 lines, the shared lines, and the car-number clips built from "car" plus the digits | ≈ 55 lines | ≈ 1,650 credits |
| Full voice with 98 whole car-number clips instead | ≈ 140 lines | ≈ 4,200 credits |
| Character design sheet (one turnaround) | 1 | 145 credits |
| Hero portrait for the strap and promo, generated from the sheet | 1–2 | ≈ 40–80 credits |

The account balance was 14,102 credits when checked. TTS runs about 30 credits a line through Magnific (ElevenLabs voices). Every generation through the MCP spends credits.

**Recommended order:** the character sheet first, then the voice pilot. Kenne picks the voice from a short list of ElevenLabs voices before the full set is made.

## 5. In the game today

- `games/apex/src/broadcast/introScript.ts` holds `RACE_DAY_ANCHOR` (marked `proposal: true`) and the line templates.
- `games/apex/src/broadcast/introDirector.ts` holds the show. It ends at the player's bay on the circuit's pit road (`games/apex/src/pitRoad.ts`).
- When recorded clips exist, they slot in where the director now calls `speechSynthesis`.
