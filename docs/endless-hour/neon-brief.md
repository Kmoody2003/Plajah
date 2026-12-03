# Brief for Neon — The Endless Hour (channel 8.1): meditation music on Plajah's own instruments

## What we are trying to achieve

The Endless Hour is Plajah's meditation channel: a slow, living scene on screen, a breath guide, and music. The music has one job: to make this **an amazing place to meditate**. People should feel whole, balanced and well, and then lifted a little past themselves (transcendence). The music should be calm, melodic and sacred in feeling (hymnal, monastic, devotional), with real melodies, real harmony, healthy variety, and moments of real beauty. It is also a **showcase for the Plajah music stack (Chora)**: every note comes from our own instruments, not from samples or outside AI audio.

It must sound **deliberate**, like a composer wrote it and a producer recorded and mixed it. It must not sound like a generator.

## What has failed so far (do not repeat)

Real-time procedural playback in the browser kept failing. These are the user's own reactions:
- **Dropouts.** Running 3–5 WASM instruments plus a long ConvolverNode in a live AudioContext overloaded the audio thread: up to 25% of the audio was lost (measured with `AudioContext.playbackStats`). That also produced harsh, metallic smears.
- **"Random notes, no melody, not orchestrated."** Textures like sparse drums, single bowl strikes, tintinnabuli and drones read as noodling, not music.
- **"Long sustain notes."** A beat of 1.1–2.4 s per note, held bass under held choir, and drones made a wall of sustain.
- **"Metal slabs," "bell-like swell," "low fidelity."** These came from:
  - CANTUS (modal) choir with a swell envelope;
  - temple-rin bowls and the "deep-wash" gong;
  - comb-filter rooms (short feedback delays);
  - single-sample early reflections in an impulse response.
- **"High-pitched yelps, like a mosquito."** Ney or flute up around C6, and bells an octave above the melody. Keep everything at or below about E5/G5.
- **A ghostly "wheeew."** A synthesized gliding sine "whale song." No pitch glides.
- **"The councils just generate text."** The producer's talkback was a fixed template, and the players' replies were canned lines. If a council or producer speaks, it must be reporting a decision that actually changed the music.

What the user does like:
- **strings** (violin, cello, string quartet);
- **the plucked synth sound** (ONDA `meditationPluck`);
- a **simple gate** or **arpeggiated synth**;
- clear tunes.

## The structural change: render, don't perform live

Stop synthesizing the channel live on viewers' devices. Compose and **render offline** with our own instruments, then **play back audio streams**. Device performance stops being a problem, and every second can be reviewed before it airs.

There are four tiers of music, scheduled together by the channel:

1. **Weekly composed hours (fixed).** Each week, compose several full hours as finished songs: form, melody, harmony, orchestration, mix and master. Render them to stereo masters **and stems** (melody, harmony, bass, arp/pluck, texture). These are the backbone.
2. **Remixable stem hours (procedural on top of rendered audio).** A few more hours of songs whose stems are built to recombine: same key and tempo family, phrase-aligned lengths, clean entries and tails. At play time the channel arranges, mutes, swaps and crossfades stems procedurally. This is light: it's only stream mixing, with no synthesis.
3. **Artist songs.** Straight meditative tracks contributed by artists, through the existing mix library / Inflection Points pool (`services/fast/inflection.ts`, `fetchEndlessHourConfig`), with rights cleared.
4. **The viewer's moment.** Each viewer generates one small element, such as a short pluck motif, a chime-free bell substitute, a breath-timed swell or a name-seeded phrase. It is rendered or synthesized light (one voice at most) and **layered over the base track** in the base track's key, so every session feels personal without heavy live synthesis.

## Your task: one more serious try at composed-by-code meditation music

Build an **offline composition and render pipeline** that produces tier-1 and tier-2 material good enough that a listener would believe a composer and producer made it.

### 1. Compose (math and music theory, with intent)

Write songs, not textures. Each piece needs:
- **A memorable melody.** Phrases of 4–8 bars, singable range (G3–E5), stepwise motion with a few purposeful leaps, call and answer, a peak, and a cadence. Use the hymn tunes in `services/ora/stillness/hymnal.ts` as raw material and as a model; write new ones in the same spirit.
- **Real harmony.** Functional or modal progressions with voice leading. `harmonize()` and `voiceSATB()` in `hymnal.ts` are a start; plain triads and sus or add9 colours, no jazz sevenths. Cadences should breathe: a ritardando at phrase ends (see `phraseTime` in `hymnBand.ts`).
- **Form across a 4–8 minute piece**, for example: intro (pluck arpeggio) → A (melody on violin or cello) → A′ (string quartet takes the harmony) → B (contrast: relative key or new register) → A″ → coda. Plan the energy arc deliberately: arrival, settling, depth, a lift (the Turn), return.
- **Tempo of 54–76 bpm**, with arpeggios or a gated pulse in 8ths or 16ths for motion. The motion keeps it from turning into a wall of sustain.
- **Variety across an hour:** keys, modes (ionian, dorian, mixolydian, aeolian, lydian), lead instrument, texture density, length.

### 2. Perform (the Chora Session Band, for real)

Use the Session Band performers (`services/melos/beats/band/`: `playBar`, personas, `applyDirection`) so the parts have human feel: pocket, dynamics, voicing, phrasing. A sacred style already exists (`styles.ts` id `sacred`).

Make the producer and the councils **agentic**. Run a loop per section:
1. Perform.
2. Measure: rubs against the melody, register collisions, note density, dynamic range, level per stem.
3. The producer decides on a new direction ("Nova, simpler, you're on top of Priya's line").
4. Re-perform.
5. Repeat until the section passes.

Use the composer council's real checks (`services/melos/beats/council/composeCouncil.ts` `critiqueComposition`, `councilRepair.ts`). Log only decisions that changed the take.

### 3. Render with our instruments

Render offline with the real WASM instruments in an `OfflineAudioContext`. See `services/melos/beats/render.ts` and `services/melos/beats/engine/InstrumentHost.ts`; `services/melos/render/headlessProjectRenderer.ts` is the Node/headless path with a WASM hook. Use these instruments only:
- **Violin:** LYRA `lyra-concert-violin`.
- **Cello:** LYRA `lyra-1734-guarneri-cello`, or `lyra-cello-baroque-gut`.
- **String quartet / strings:** ORCHESTRA ARCO `arco-string-quartet`; `arco-sul-tasto-film` only for very soft beds.
- **Pluck / arp synth:** ONDA `meditationPluck`, or another ONDA patch with a gentle gate.
- **Bass:** BAJO `bowed-contrabass` or `fretless-glass`, played softly.
- **Harp or felt piano (sparingly):** LYRA `lyra-orchestral-pedal-harp`, `lyra-nordic-cinematic-felt`.
- **No** CANTUS choir, VELA bowls or gongs, frame drums, ney, or pitch glides unless the user asks for them again.

Since rendering is offline, use a proper **long, high-quality reverb**: a 3–5 s hall or nave convolution, with smooth early reflections and no comb filters. It costs the viewer nothing.

### 4. Mix and master (the Music Council, for real)

Measure each render with `services/shared/meterAnalyser.ts` or `services/musicIntel/dsp.ts` (BS.1770). Apply the Music Council's moves (`services/melos/council/musicCouncilService.ts` `localAdvice`) and re-render until it passes.

Delivery targets:
- integrated loudness **−20 to −16 LUFS**;
- true peak ≤ **−2 dBTP**;
- wide dynamics (PLR 12+);
- **no boost above 3 kHz**, gentle cuts allowed;
- nothing piercing, and the top note at or below E5/G5 on any instrument.

Export:
- a stereo master (48 kHz, 24-bit WAV, plus an AAC/Opus stream copy);
- stems;
- a JSON sidecar: key, mode, bpm, bar map, sections, energy curve, stem roles, and the decisions log.

### 5. Play back

Change the channel player (`components/tv/EndlessHourPlayer.tsx`) to stream the rendered hours and stems, scheduled by the existing day/night and arc logic (`services/fast/endlessHour.ts`, `solaController.ts`), with tier-2 stem arrangement and tier-4 viewer layers on top. Keep the live synthesis path only as a fallback.

## Acceptance

- **The user listens and says it is beautiful and deliberate.** That is the bar, not the tests.
- Zero dropouts on playback (stream only; `playbackStats.underrunDuration` stays flat).
- Every piece has a melody you could hum after hearing it twice.
- No metallic, bell, swell, glide or high-pitched artifacts.
- Loudness and peak within targets, measured.
- A week's tier-1 hours and a tier-2 stem set are rendered, reviewed and scheduled.

## House rules

- **Plajah's own instruments and code only.** No outside AI audio, no samples you didn't make with our engines.
- **Don't run a TypeScript compile across App.tsx or server.ts, and don't raise the Node heap** (it has crashed this machine).
- Temp files and renders go on `D:/plajah-tmp` (C: is short on space).
- Don't commit or push unless asked. Pushing to master deploys to production.
