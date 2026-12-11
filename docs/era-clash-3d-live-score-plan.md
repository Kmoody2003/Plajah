# Era Clash 3D: real-time adaptive score (plan)

## Built (2026-12-10): the fixed score and the live layers, mixed

Kenne: keep the existing score and mix the two. What runs now:

- **Layers.** `services/melos/eraClash3dScore.ts` gives explore, combat and boss a `layers` map (which voices are
  `lead`, which `drive`; the rest is `bed`). The lab bounces them (`eraclash-score-lab.html?auto=1&cues=…&stems=bed,lead,drive`),
  and `buildEraClashAudio.ts score3d <ids> --layers` puts them and the SOMA stem (`drums`) through the fixed mix's
  own tone chain and gain, limits their *sum* to the fixed mix's loudness with one shared envelope, and cuts them on
  the fixed file's timeline: `music-<cue>-{bed,lead,drive,drums}.mp3`. The manifest entry gains `layers` and a
  `sections` phrase map (each 4-bar section's start/end in the file and its 0–1 energy). Explore: the four layers
  sum to -19.6 dB RMS like the fixed file, 0 samples apart; the renders are 0.79 correlated (physical models never
  print identically twice), which is why the director switches between fixed and layers rather than holding a blend.
- **Director** (`games/era-clash-3d/src/music.ts`). Each state has a neutral tension. `main.ts` reports the fight
  every frame (`music.tension(engaged, hp)`). Inside ±0.12 of neutral the **fixed cue plays as written**. Outside it
  the director fades (0.6 s) to the layers and rebalances them: drive and drums follow the tension both ways, the lead
  barely moves, the bed holds. Half a second before each phrase ends it may jump to the section whose energy fits
  (a long calm on the road can bring round the koto clearing; a swarm can pull combat into its tutti); the fixed
  file and all layers jump together on the downbeat with a 12 ms crossfade, never twice in a row. Cues without
  layers (shrine, narration, the 3d-ch1 fallback) play exactly as before.

What is still plan (below): phrase-only stems with their own tails, the council's sequencing rules beyond "nearest
energy", and the desktop live-print tier.

Kenne asked (2026-12-10) whether the campaign can compose in real time like the FAST channels. Short answer:
yes, the way the channels actually do it, which is not voice-by-voice synthesis on the audio thread.

## How the channels "compose live"

Pulse 8.3 (`services/fast/pulseBroadcast.ts` over `services/pulse`) generates a song (`generatePulseTrack`),
then **prints it ahead** in 4-bar phrases (`renderPulsePhrase`, `PHRASE_BEATS = 16`) inside an
`OfflineAudioContext` on the real instrument stack, keeps about 90 s printed ahead of the playhead, and plays
the printed buffers on two decks with planned transitions (`DjDeckMixer`, `planDjTransition`). A budget
(`PulseAudioBudget`, tiers `studio` / `tv-hybrid` / `tv-fast`) drops to lighter renders when printing falls
behind. The music is composed live; the audio thread only ever plays finished buffers.

## Why the game can't copy that 1:1 today

The campaign's voices are the expensive physical models: TONOS string physics, ARCO bowed sections (every
player simulated), SOMA taiko. A full bounce of one cue takes 2–6 min for 60–114 s of music, i.e. 1–3× slower
than real time on Kenne's PC, while the game is also rendering WebGPU. Printing those voices ahead during play
would starve on most machines, and on phones and TV it would not keep up at all.

## The plan: phrase-level adaptive score (horizontal + vertical), printed offline

The score is already built from 4-bar phrases with a shared tonic, scale and a 2:1 tempo grid
(`services/melos/eraClash3dScore.ts`). Use that.

1. **Phrase bank (offline, the existing pipeline).** The lab bounces each cue's body sections as separate
   4-bar phrases, in three stems each: `bed` (koto/harp/low strings), `drive` (taiko + ostinato strings),
   `lead` (theme voice). The build script masters them to one shared loudness and writes a
   `phrases` block next to each cue in `manifest.json` (`{ id, cue, bars, bpm, stems, tags: ['calm'|'build'|
   'peak'|'drop'], next: [...] }`). Every phrase carries a 100 ms tail-in so cuts land inside continuous audio
   (same trick as the current loop cut).
2. **Director (game side, `games/era-clash-3d/src/music.ts`).** Replace "cross-fade two looping files" with a
   phrase sequencer on the Web Audio clock: schedule the next phrase ~1 s before the current one ends, chosen
   from its `next` list by the game state and an intensity value 0–1 (enemies near, player health, boss phase).
   Vertical layering inside a phrase: `drive` and `lead` gains follow intensity, so the same phrase gets busier
   without a cut. State changes wait for the next bar line (fast) or phrase end (normal); combat entry may cut
   on the next bar with a taiko stinger (the `sting-*` SOMA bounces already exist).
3. **Composition stays live in the choice, not the waveform.** The council rules become sequencing rules:
   no phrase twice in a row, a "drop" phrase after N peaks, the road theme only after two hint phrases
   (Elsbeth Moor's note), the boss lament only once per fight. A seeded RNG per session makes each playthrough
   different and reproducible.
4. **Fallback.** The fixed cue files stay in the manifest and remain what plays if the phrase bank is missing,
   fails to decode or the device is low tier (same `FALLBACK` path `music.ts` uses for `3d-ch1` today).
5. **Later, a live-print tier (desktop only).** Once the director works on phrases, a desktop with spare CPU can
   print *new* phrases ahead in a worker the Pulse way (`stemPool.renderStemInWorker`), only for the cheap voices
   (TONOS koto/shamisen solo lines, harp) over pre-printed taiko and strings, gated by a `PulseAudioBudget`-style
   governor and the game's frame budget. This is the step that actually writes new melody during play.

## Cost and order of work

- Phase 1 (lab + build: phrase stems and manifest `phrases`): about a day; bounce time ~15 min per cue.
- Phase 2 (director in `music.ts` with intensity + layering, fallback kept): about a day, plus play-testing.
- Phase 3 (live-print tier): only after Kenne has played phases 1–2; needs a CPU budget test on the Quadro PC
  and the Intel laptop.

Size: phrase stems at 32 kHz VBR MP3 come to roughly 3× today's cue files (about 12 MB for the chapter);
load explore first and the rest after the first phrase plays, as `warm()` does now.
