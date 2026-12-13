# Era Clash 3D: narration and Haru's voice (Chapter I)

The campaign is spoken by two voices:

| Role | Direction | Voice used |
|---|---|---|
| **Narrator**, the tale's teller | Japanese woman, soft, wise and unhurried. Warm, never theatrical. | Magnific TTS (eleven_v4), voice "Chihiro Fujimoto" |
| **Haru**, the Crimson Blade | Japanese man about thirty. Low, calm, few words, steel under courtesy. | Magnific TTS (eleven_v4), voice "Kenji Nakagawa" |

- **The script:** `games/era-clash-3d/src/narration.ts`. Each line's id is its clip name.
- **The clips:** `public/games/era-clash/3d/assets/voice/<id>.mp3` (46 clips, normalized mono MP3, about 3.2 MB in total).
- **The list of clips:** `voice.json` in the same folder. The game plays only the ids it lists.
- **Without a clip:** a line shows as a subtitle for about the time it would take to speak. There is no robot-voice fallback.
- **The originals** (before normalizing) are in `D:/plajah-tmp/eraclash-voice/orig`.

## Where the lines play

- **Story card:** "▶ Hear the tale" reads the intro and the chapter-one text (the tale's own words, from `tale.ts`). Skip hushes it.
- **Quest steps:** a step's `voice` ids play when the step begins (`quests.ts`). This covers the beach, the forest road, the bridge, the merchant's rumor, the camp, the glade, the wall, the market, the magistrate, the deeds, the seal, the forecourt, the castle, the temple and the end of Act I.
- **Hints:** after about 75 s with no progress, the narrator gives a hint. If Haru is blessed, the Guiding Petals also show the way.
  - Hint lines: `n-hint-lost`, `n-hint-petals`, `n-hint-shrine`, `n-hint-block`, `n-hint-deeds`.
- **Haru's fight calls** (`h-fight-*`, `h-low`, `h-super`, `h-freed`, `h-clear`, `h-deed`):
  - They are barks. They never interrupt story lines.
  - At most one plays every 9 s.
- **While anyone speaks:** the music ducks.

## New story text: proposed, for Kenne to approve

These are not in the tale. I wrote them to carry the new forest content. Change or cut any of them:

- **Ishida the merchant and his wife:** the couple the brigands hold at the river bridge. The names are proposed.
- **The wife's rumor:** she tells of a shrine of the archangel Michael in a glade east of the road, past the river bridge, found by following the lanterns.
- **The blessing:** drinking from the spring at the glade blesses Haru. The narrator speaks it as Michael's protection over the defenders of the weak (`n-blessing`).
- **The Wakō rearguard, the brigands and the scouts:** the three forest fights before the Outer Wall.
- **The raiders' camp:** a hidden camp in the lower forest ("Smoke in the Trees"). Burning it counts as one of the magistrate's deeds.
- **Every narrator and Haru line after the intro:** written for this build in the tale's tone.

## The narrator as a character: Lady Sayo (proposed, for Kenne to approve or rewrite)

The narrator stops being a voice from nowhere: she is a person in the tale, telling it years later.

- **Sayo**, Lady Sayo of Takamine, 17 that spring. Lord Takamine's daughter. She keeps his castle above the bay while he is away.
- **Her father, Lord Takamine.** He is inland with his army at the war, the Sengoku of the tale's first line. He left the harbour with only its watch.
- **The hawk, Hayate** ("gale"). A northern goshawk (ōtaka), her father's hunting hawk. Goshawks were the hawks of lords in Japanese falconry (takagari), which is why it is his bird, not hers. It knows the way to him.
- **The letter.** One sheet of washi, folded small, sealed with the Takamine crest and tied to the hawk's jess. She writes what she saw: how many ships, where they beached, what they burned. Not that she was afraid.
- **Why Haru comes.** Her father can't turn an army, so he sends three men in one small boat: Haru, his sword-arm, and Chen and Roland, the strangers the seam had already thrown at his gate. That is where the naval mission begins.
- **Her brother and the succession (Kenne, 2026-12-13).** Her brother was killed in the raiders' first wave. Sayo is now her father's only blood heir.
- **What her father taught them (Kenne).** Lord Takamine raised both his children to lead, and to think tactically in politics and in warfare. The tale may say this openly.
- **Hidden until later in the campaign (Kenne).** Sayo is a skilled fighter, trained by her father. No line, shot or model detail reveals it yet; her look stays a lord's daughter at home. The reveal is for later in the campaign.
- **Open (Kenne is weighing it).** A side mission for the player with Sayo, or one she gives. To be worked out as the story develops.
- **The recorded opening lines are unchanged.** None of them mentions her brother yet. A one-line hint could go in `n-open-castle` or `n-open-boat` (about 50 credits to re-record a line) if Kenne wants it in the opening.
- **Later:** she can stand in the castle forecourt when Haru reaches it, and be the one who receives the companions in the finale (the tale's "raised a cup at the gate").
- **Subtitles** now name her: "SAYO", where they used to say "NARRATOR". To undo, change `NARRATOR.name` in `narration.ts`.

### The opening (`opening.ts`), played after "To Battle" in Chapter I

Each line is spoken under its own shot, all in-engine. Skip with Esc, Enter, the Skip button or the pad's B button.

| Line id | Shot | Text |
|---|---|---|
| `n-open-castle` | The castle on its hill at dusk, in fog; then Sayo at the keep's rail | My name is Sayo. I was seventeen the spring the sea opened. My father, Lord Takamine, had taken his spears inland to the war, and left me his castle above the bay. |
| `n-open-letter` | Her room: one lamp, the low desk, the brush, the letter | On the third night the fog came in, and the watch bell rang and did not stop. I wrote to him by one lamp. I did not write that I was afraid. I wrote how many ships, and where they beached, and what they burned. |
| `n-open-hawk` | The keep's rail: Hayate on her arm, then gone | Hayate was his hawk, not mine. But she knew the way to him, and she would not wait for the dawn. |
| `n-open-coast` | Following the hawk down the valley, over the town and the harbour, out over the fog | She flew the coast north, over the burning boats, over a fog that lay on the sea like a held breath. |
| `n-open-ships` | Low on the water: three wakō ships come out of the fog | Under the fog, more were coming. Long hulls, striped sails, men in fur and iron at the oars. They had been told our city was theirs. |
| `n-open-boat` | Haru, Chen and Roland in one small boat in the foggy harbour: the naval mission starts here | My father could not turn an army. He sent three men in one small boat: his sword-arm, Haru, and the two strangers the sea had already given us. The war would be fought on the water first. |

All six are recorded (2026-12-13, Kenne approved) in the narrator's own voice and direction (Chihiro Fujimoto, eleven_v4, stability 0.55; the `n-open-ships` line adds "low and ominous"), normalized to −23 LUFS mono like the rest. Kenne kept her design (portrait and turnaround in `D:/Plajah Runtime/forge/sayo-ref/`). Her first Forge build scored 46% against the 95% gate (the head crushed below the art's head line, the arms black), so it was not shipped. The peasant woman stands in for her until the Forge builds her properly (`scripts/eraclash3d/characters/sayo/report.md`).

### At sea and in the harbour (`naval.ts`): the naval opening (proposed, for Kenne to approve or rewrite)

The opening hands off to Haru, Chen and Roland in the small boat (a tenma, sculled with one oar at the stern). Sayo speaks as the lord's daughter who sent the hawk. In order of play:

| Line id | When it plays | Text |
|---|---|---|
| `n-sea-open` | The boat in the fog, once the opening ends | You came. My hawk found you, and you came. But the fog has come in with them: three wakō ships are feeling their way toward the harbour. Stop them on the water, Haru, before they reach the town. |
| `h-sea-open` | Haru, three seconds later | Chen. Roland. Quiet oars. We find them in the fog, we board them, and we burn them. |
| `n-hint-sea` | Hint, if the player drifts | Look for lanterns in the fog. Bring the boat alongside a hull, and board her. |
| `n-ship-sighted` | The first hull comes out of the mist | There. A hull in the mist, and lanterns at her stern. They have not seen you yet. |
| `n-captain` | The captain's ship is sighted | The largest of them. Their captain's ship. He will not give her up lightly. |
| `h-board` | Bark: boarding a ship | Up. Over the side. |
| `h-fire` | Bark: setting a ship alight at the mast | Let her burn. |
| `n-ship-burn-1` | The first ship burns | One ship burns. Two more are somewhere in the grey. |
| `n-ship-burn-2` | The second ship burns | Two burn. The last will be the captain's. |
| `n-ships-done` | All three burn | Three fires on the water. Now row for the harbour. Some of them were already ashore before the fog came in. |
| `n-fishers` | Side quest opens, after some time at sea | Fishing boats in the fog, taken with their crews still aboard. The raiders mean to use them. Free them, if you can. |
| `h-freed-fisher` | Bark: cutting a fisherman free | Take your boat home. Keep close to the shore. |
| `n-fishers-done` | All three fishing boats freed | Every fishing boat is free. The harbour will remember who brought them home. |
| `n-mist-lift` | Near the shore, where the mist thins | The mist thins. The quay, the warehouses, and raiders on the piers. |
| `h-land` | Haru, bringing the boat in | Bring us in. Chen, take the steps. Roland, the pier. |
| `n-port-ship` | Ashore: the raiders' ship moored at the west pier | One of their ships is already in, moored at the west pier. Burn her where she lies, and they have no way home. |
| `n-port-burnt` | The port ship burns: the forest road opens | Their last ship burns at her mooring. The road runs north through the old forest to the Outer Wall, and the raiders have gone before you. |

Also proposed: the side quest "The Fishermen's Boats". Two fishing boats are held at sea and one at the dock. Each fisherman is tied to his mast. Kill the captors and cut him free. None of these lines has a clip yet: they show as subtitles until recorded in the same voices.

## Re-recording a line

1. Edit the text in `narration.ts`.
2. Generate it again with the same voice and direction. Keep the audio tags light: `[softly]`, `[warmly]`, `[calm]`.
3. Normalize it to mono MP3 and save it as `<id>.mp3`.
4. If it is a new line, add its id to `voice.json`.
