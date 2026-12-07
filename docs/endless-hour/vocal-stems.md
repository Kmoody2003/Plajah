# Endless Hour vocal stems (v1)

Wordless voices for 8.1 The Endless Hour, sung once by the Plajah singing model (SoulX-Singer)
and reused across every composition. The score places them the way it placed the CANTUS monk
chant: on the **exhale**, in sound baths and deep cello movements, plus now and then a wordless
run in the Turn. They are voices, not bells: no metallic or ringing timbres anywhere in the set.

Catalogue (one source for the renderer and the player): `services/ora/stillness/vocalStems.ts`.

## The set

| kind     | voice                 | what it is                                                   | sung roots |
|----------|-----------------------|--------------------------------------------------------------|------------|
| `om`     | monk                  | low sustained "om", the chanted out-breath                   | F#2–E3     |
| `hum`    | monk                  | closed-mouth hum, softer than om                             | F#2–E3     |
| `ah`     | monk                  | open "ah", the warmest and most present                      | F#2–E3     |
| `runmaj` | Vesper (smoke)        | slow melisma over a major-pentatonic cell (1 2 3 5 6)        | C3–A#3     |
| `runmin` | Vesper (smoke)        | slow melisma over a minor-pentatonic cell (1 b3 4 5 b7)      | C3–A#3     |

* **Pitch classes:** every other one is sung (C, D, E, F#, G#, A#). The odd pitch classes play the
  neighbour stem repitched ±1 semitone (a 6 % speed change: inaudible on a held voice). The
  composer picks the direction by its seeded RNG so both neighbours are used.
* **Lengths:** `6` = one exhale (≈5 s sung + room). `12` = a whole deep breath (Depth breathes in
  10–12 s cycles): a tone held 10.8 s, as a schola holds through, or a run of two phrases with a
  catch-breath between (rises, then settles home).
* **Count:** 5 kinds × 6 roots × 2 lengths = **60 stems**, about 9 minutes of singing.
* **Names:** `stems/v1/<kind>-<pc>-<len>.mp3`, pc in lower case with `s` for sharp:
  `om-c-6`, `hum-fs-12`, `runmin-as-6`. Storage: `endless-hour/stems/v1/<id>.mp3`, public token
  `STEM_TOKEN` in the catalogue.

## The phrases

All phrases are written for Plajah, not copied from any singer or recording.

* Tones (`om`, `hum`, `ah`): one note on the root, 5.0 s from 0.3 s; the 12 s stem holds it 10.8 s.
  No vibrato is written; the model's own drift is enough.
* `runmaj` 6 s, on "ah" (seconds, semitones from root):
  `1.0·3rd → 0.5·5th → 0.9·6th → 0.6·5th → 0.6·3rd → 0.5·2nd → 1.4·root`
* `runmaj` 12 s: "ah" `1.0·root → 0.5·2nd → 1.2·3rd → 2.4·5th`, breath, "oh"
  `0.8·6th → 0.6·5th → 0.9·3rd → 0.6·2nd → 2.2·root`
* `runmin` 6 s, on "ah": `1.0·5th → 0.6·b7 → 0.6·5th → 0.7·4th → 0.6·b3 → 2.0·root`
* `runmin` 12 s: "ah" `1.0·root → 0.6·b3 → 1.0·4th → 2.5·5th`, breath, "oh"
  `0.8·b7 → 0.5·5th → 0.8·4th → 0.7·b3 → 2.3·root`

Runs use only pentatonic notes, so they never rub against the movement's mode: `runmaj` for
ionian, lydian and mixolydian movements; `runmin` for dorian, aeolian and phrygian.

## Voices

* **monk:** Plajah has no male singing prompt of its own yet. `scripts/singer/make_monk_prompt.py`
  drops Vesper's smoke prompt (her original take, owned by Plajah) an octave with the formants
  moving too, giving a darker, bigger voice. SoulX won't sing below about F2 with it (asked for C2
  it sang F2), so the monk roots are F#2 G#2 A#2 C3 D3 E3. Swap in a real low male prompt later by
  replacing `D:/plajah-tmp/singer/voice-monk` and re-rendering; no code changes.
* **Vesper (smoke):** her existing prompt, in the low end of her range for the runs.

## Rendering

`tsx scripts/singer/renderStems.ts --sample | --ids a,b | --all` (see the script header):

1. writes each stem's SoulX score (`services/singer/soulxScore.ts`), never `--auto_shift`;
2. sings them in **one sequential GPU job** (`soulx_stems.py`): one model load, one stem at a time.
   Before each stem it reads the GPU temperature; at 85 °C it idles until the card is at 76 °C and
   stops (exit 3) if that takes over 10 minutes. Re-running skips finished stems;
3. checks pitch and masters each (`stem_master.py`): pYIN f0 must be within ½ semitone on ≥90 % of
   voiced frames; high-pass, gentle compression, **dry** (the AetherHall adds the room), trimmed
   to len + 1.5 s with a 1.2 s fade, −20 LUFS, mono 24 kHz MP3 at 128 kbps;
4. `--upload` copies stems that passed to Storage. **Only after Kenne has listened and said OK.**

## Playback

* Rig `vocalStem` (`channelInstruments.ts`): engine `stem`, knob `voices`, centre, hall send 0.5.
* The score event carries `stem` (the id), `stemSemis` (−1/0/+1) and `fallback` (the CANTUS rig).
* `ScoreStreamEngine` fetches and decodes the stems the score uses (browser `decodeAudioData`
  on the main thread: Web Workers have no audio decoder) and hands the PCM to the render worker;
  `ScoreRendererCore` plays each one at its scheduled frame, resampled and repitched, with a 1.5 s
  fade-out at the end of the hold.
* **Fallback:** if a stem hasn't arrived (not uploaded, offline, slow), the event plays on the
  CANTUS `monkChant` rig as before; runs simply rest.

## Placement rules (scoreComposer)

* Monk tones go where `monkChant` went: sound baths and deep cello (sacred chorale) movements, one
  exhale sung and two or three left silent; the 12 s held tone now and then when the breath is
  ≥ 10.5 s. Overtone movements stay on CANTUS (the stems don't overtone-sing). The stems are chosen
  by their own seeded RNG after the chant is placed, so the rest of the score is unchanged.
* Runs: in the Turn only, at most one per movement and two per score, ~35 % of the time, on an exhale, never within
  15 s of the Turn's single struck bowl.
* Every stem starts on an exhale, its pitch stays inside the rig's ceiling, and the choice is
  deterministic per seed.
