# The "at" Family: voice production script

Status: Chora test clip generated 2026-12-04 (180 credits), first listen: the stretched sound-outs were fairly good, the single letters were not. Keep the sound-outs
as written here. Second listen: M, A, B and C asked for as in `letter-sound-prompts.md` all passed. Nothing else generated. No educator or speech-language specialist has reviewed it.

## Setup

Model: Seed Audio (`seed_audio_1_0`, Magnific `audio_tts`), one character per generation, as for the earlier kids lines.

| Character | Voice reference (`@Audio1`) | Direction | Job in this lesson |
|---|---|---|---|
| Chora | `xSm2961jfW` | same girl, soft, whimsical, unhurried | Teaches the blend slowly |
| Tutto | `gOCYRZgSXO` | same girl, confident, cheerful, unhurried | Confirms the word |
| Reello | `8aAjF0rIrU` | same boy, slightly raspy, mischievous, unhurried | Hands the child a turn |

## Pronunciation key

| On screen | Written in the prompt | Meant sound | Must not become |
|---|---|---|---|
| m | `mmmmmm` | lips closed, humming | "em", "muh" |
| h | `hhhhh` | breath only | "aitch", "huh" |
| a | `aaaaa` | the vowel in "cat" | "ay", "ah" |
| c | `k` | one tiny crisp click of breath | "see", "kuh" |
| b | `b` | one tiny lip pop | "bee", "buh" |
| at | `at` | the whole ending | "a, tee" |
| mat, hat, cat, bat | regular spelling | the whole word | spelled out letter by letter |

The blend is first sound, then ending, then word. `m` and `h` can be held, so they come first. `c` and `b` cannot be
held and synthetic voices tend to add "uh", so each has a Plan B that never says the letter alone.

Teaching order: **mat, hat, cat, bat**.

## Test first (Chora, about 20 s)

One held sound and one clipped sound. Listen before generating anything else.

```text
[Dry, close, natural voice recording. No music, no sound effects, no echo. A full second of silence after every line.]
[Pronunciation notes, never spoken aloud: this is a reading lesson. Say SOUNDS, never letter names. "mmmmmm" is a hum with closed lips, not "em". "k" is one tiny crisp breath sound, not "kay" and not "kuh". No "uh" after any sound.]
Chora (voiced by @Audio1, same girl, soft, whimsical, unhurried) says, holding the hum: "mmmmmm."
[Silence, one second.]
Chora (voiced by @Audio1) says: "at."
[Silence, one second.]
Chora (voiced by @Audio1) slides the hum straight into the ending with no break: "mmmmmaaat."
[Silence, one second.]
Chora (voiced by @Audio1) says at normal speed: "mat."
[Silence, one second.]
Chora (voiced by @Audio1) says one tiny crisp sound, no vowel after it: "k."
[Silence, one second.]
Chora (voiced by @Audio1) stretches it: "kaaaat."
[Silence, one second.]
Chora (voiced by @Audio1) says at normal speed: "cat."
[Silence, one second.]
```

Pass only if you hear no letter name and no "uh". If `k` fails alone but `kaaaat` is good, use Plan B for c and b.

## Chora: the blend (about 40 s)

```text
[Dry, close, natural voice recording. No music, no sound effects, no echo. A full second of silence after every line.]
[Pronunciation notes, never spoken aloud: this is a reading lesson. Say SOUNDS, never letter names. "mmmmmm" is a closed-lip hum (letter m). "hhhhh" is breath only (letter h). "k" is a tiny crisp sound (letter c). "b" is a tiny lip pop (letter b). "aaa" is the vowel in the word cat. No "uh" after any sound.]
Chora (voiced by @Audio1, same girl, soft, whimsical, unhurried) says: "Here is the ending: at."
[Silence, one second.]
Chora (voiced by @Audio1) says: "Now a new letter goes first."
[Silence, one second.]
Chora (voiced by @Audio1) says: "at."
[Silence, one second.]
Chora (voiced by @Audio1) slides them together with no break: "mmmmmaaat."
[Silence, one second.]
Chora (voiced by @Audio1) slides them together with no break: "hhhhaaat."
[Silence, one second.]
Chora (voiced by @Audio1) stretches the vowel: "kaaaat."
[Silence, one second.]
Chora (voiced by @Audio1) stretches the vowel: "baaaat."
[Silence, one second.]
```

The first sound on its own is cut from the letter recordings (`letter-sound-prompts.md`), not asked for here.

## Tutto: the word (about 30 s)

The player already has recordings of "It says cat!" and "Read it with me. Cat." and the same for hat, bat and mat.
These are the new lines.

```text
[Dry, close, natural voice recording. No music, no sound effects, no echo. A full second of silence after every line.]
[Pronunciation notes, never spoken aloud: "mat", "hat", "cat", "bat" are ordinary words that rhyme. Never spell them out.]
Tutto (voiced by @Audio1, same girl, confident, cheerful, unhurried) says: "Slide it together. Mat!"
[Silence, one second.]
Tutto (voiced by @Audio1) says: "Slide it together. Hat!"
[Silence, one second.]
Tutto (voiced by @Audio1) says: "Slide it together. Cat!"
[Silence, one second.]
Tutto (voiced by @Audio1) says: "Slide it together. Bat!"
[Silence, one second.]
Tutto (voiced by @Audio1) says slowly: "Mat. Hat. Cat. Bat."
[Silence, one second.]
```

## Reello: your turn (about 30 s)

```text
[Dry, close, natural voice recording. No music, no sound effects, no echo. A full second of silence after every line.]
[Pronunciation notes, never spoken aloud: say SOUNDS, never letter names. "mmmaaat" is the word mat said very slowly in one breath. "hhhaaat" is hat, "kaaaat" is cat, "baaaat" is bat. No "uh" sounds.]
Reello (voiced by @Audio1, same boy, slightly raspy, mischievous, unhurried) says: "Your turn. Slide with me."
[Silence, one second.]
Reello (voiced by @Audio1) says very slowly in one breath: "mmmmmaaat."
[Silence, one second.]
Reello (voiced by @Audio1) says very slowly in one breath: "hhhhaaat."
[Silence, one second.]
Reello (voiced by @Audio1) says very slowly in one breath: "kaaaat."
[Silence, one second.]
Reello (voiced by @Audio1) says very slowly in one breath: "baaaat."
[Silence, one second.]
Reello (voiced by @Audio1) says: "Now say it fast!"
[Silence, one second.]
```

## How it plays, per word

| Beat | Voice | Heard | Screen |
|---|---|---|---|
| 1 | Chora | first sound | the new letter lights |
| 2 | Chora | "at" | "a t" lights |
| 3 | Chora | slow blend | letters light left to right |
| 4 | Reello | slow blend, then 4 s of silence for the child | letters light left to right |
| 5 | Tutto | "It says mat!" (already recorded) | picture |

## Cost and checks

About 135 s in all. At the 9 credits a second used for the earlier batches, that is about 1,200 credits; the test
alone is about 180. Retakes cost extra. Check the quoted price before generating.

A person has to judge the sounds by ear. Word-timing tools confirm words, not whether a sound is right.

## Recorded 2026-12-04 (Magnific creations; all passed by ear)

| Recording | Creation | Credits |
|---|---|---|
| Chora letters A to H | iGx1s5P3uK | 504 |
| Chora letters I to P | 0eyJ97uTfW | 504 |
| Chora letters Q to W | LwvmCm5swO | 441 |
| Chora X, Y, Z, SH, CH, both TH | iGx1sr63uK | 441 |
| Chora WH, NG, long vowels | vQWnVnva47 | 441 |
| Chora "at" blend | eIiN2iNdqL | 360 |
| Tutto "at" words | mEnG0WahJQ | 270 |
| Reello "at" your turn | tCzAcWkmZJ | 270 |

The sixteen "at" lines are cut, in storage (`kids/voice/v1/at-*.mp3`), listed in `services/kids/voiceLinesPhonics.ts`
and playing in the lesson. Proof of concept; refine later:
- Chora's "baaaat" ends right at the end of its recording and may be clipped.
- The alphabet recordings are not cut: pauses inside lines match the pauses between them. Next time, record with a
  longer or marked gap between lines, or cut with word timings or by hand. Raw files: `D:\plajah-tmp\kids\letters\raw`
  (temporary; the originals stay in Magnific).
