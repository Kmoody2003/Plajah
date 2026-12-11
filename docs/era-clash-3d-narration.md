# Era Clash 3D: narration and Haru's voice (Chapter I)

The campaign is spoken by two voices:

| Role | Direction | Voice used |
|---|---|---|
| **Narrator**, the tale's teller | Japanese woman, soft, wise and unhurried. Warm, never theatrical. | Magnific TTS (eleven_v4), voice "Chihiro Fujimoto" |
| **Haru**, the Crimson Blade | Japanese man about thirty. Low, calm, few words, steel under courtesy. | Magnific TTS (eleven_v4), voice "Kenji Nakagawa" |

- **The script:** `games/era-clash-3d/src/narration.ts`. Each line's id is its clip name.
- **The clips:** `public/games/era-clash/3d/assets/voice/<id>.mp3` (40 clips, normalized mono MP3, about 2.8 MB in total).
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

## Re-recording a line

1. Edit the text in `narration.ts`.
2. Generate it again with the same voice and direction. Keep the audio tags light: `[softly]`, `[warmly]`, `[calm]`.
3. Normalize it to mono MP3 and save it as `<id>.mp3`.
4. If it is a new line, add its id to `voice.json`.
