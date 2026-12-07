# Pulse 8.3: song review loop, DJ council, VJ + artist councils, note-seeded visuals

Kenne's direction (2026-12-05):
- Songs need a feedback review loop so the channel keeps improving.
- A DJ council designs each set's flow and energy arc, with a philosophy behind it: where the set takes the listener.
- A VJ council and an artist council direct the visuals.
- The visuals become far more procedural, seeded from the song's own notes, so picture and music feel symbiotic.
- A VJ show moves on purpose between three sources: the procedural engine, Pulse's existing scenes, and the visualizer library. Lower-powered hardware goes all procedural.
- The procedural engine is unique to the FAST channels. It is also reusable as a Tela device in documents, and in Stage, Pixels and Fabula.

Rules that still hold:
- Everything stays deterministic from the clock and seeds. Every screen at the same moment gets the same set, the same song and the same show, apart from the "only yours" imprint.
- Personas are original. `inspiredBy` is never read or shown.
- No AI model call per song on viewers' screens. Councils are code with written taste. Learning happens offline from votes and review scores.

---

## 1. Song review loop ("the listening room")

**Now:** the council votes on levers before the song is written. Nobody checks the finished song.

**New:** `services/pulse/composer/review.ts`
1. `reviewSong(track)` scores the finished `PulseTrack` (0–100 per dimension, pure code):
   - **harmony**: lead and hook notes clashing with the chord under them (strong beats count double).
   - **arc**: section energies against the set's target for this slot (from the DJ council, §2), and whether the drop is the highest point.
   - **contrast**: drop vs breakdown density gap; a build that actually builds (density and riser rise).
   - **hook**: `critique()` score, plus whether the hook returns as the lead producer wanted.
   - **groove**: kick and percussion density inside the genre grammar's range, without crowded bars.
   - **taste fit**: how well the result matches the lead producer's levers.
2. The lead producer gives a verdict: the lowest dimension under its bar becomes a **note**, for example "harmony 61: the hook rubs the bVI in drop 2".
3. **Revision:** each note maps to a targeted rewrite on a derived seed, such as re-picking the hook, re-voicing the progression, thinning the drop, or re-shaping the build. The rewrite is kept only if the total score rises. At most 2 passes; it stays deterministic because the revision seed derives from the song seed.
4. The review goes on the track (`track.review`: scores, notes, what changed) and into the credits/council panel ("Revised by Juno Ratchett: hook moved off the bVI").

**Improving over time (the loop):**
- Every listener 👍/👎 (already in taste.ts) is joined with the song's review scores and levers.
- A nightly job, `/api/pulse/learn` (server, plajah-ops store), fits per-lever and per-dimension weights: which levers and review bars line up with 👍 for each genre and daypart.
- Those weights ship as the next day's `tasteDay` (same path as `pulseTasteForHour`). The council's lever votes and the review bars shift a little each day: a slow, bounded drift (±0.05 per day, clamped), so the channel learns without lurching.
- An admin page shows score trends per genre, the most common notes, and the drift.

## 2. DJ council ("the booth")

**Now:** each daypart has one fixed `energyAt(u)` curve. Transitions are picked by key and BPM alone.

**New:** `services/pulse/djCouncil.ts`, built on the councilRoom pattern.
- **Eight original DJ personas.** Each has:
  - a **philosophy**: one written sentence about where they take people.
  - **arc shapes** they favour.
  - a **key journey** style: stay home, climb the Camelot wheel, or bold relative-minor turns.
  - **tempo path**, **transition taste** and **risk**.
- **Each hour:** a lead DJ is drawn by seed, weighted to fit the daypart. Two support DJs vote at a lighter weight.
- **The set's intent:**
  - a **journey** (for example "descent and return", "the long climb", "two peaks and a valley", "slow sunrise", "the drive home").
  - the **liner note** shown on screen: the lead DJ's line about this hour.
  - **chapters**: 2–4 named parts, each with an energy target and a mood word.
- **Energy arc:** built from the journey's shape, clamped inside the daypart's band, so afterhours stays afterhours. It replaces the plain `energyAt` sample for each track's `targetEnergy`.
- **Track by track:** the council sets
  - each track's role (opener, lifter, peak, breather, turn, closer).
  - the key move (Camelot step chosen to fit the journey).
  - the transition chosen on purpose (a dropSwap into a peak, an echoOut into a breather).
- The songwriter reads the role: a "breather" gets a longer breakdown, a "peak" gets the second drop.
- **On screen:** the set title, lead DJ, liner note, and the current chapter in the guide and the info card.

## 3. VJ council + artist council ("the gallery")

**New:** `services/pulse/vjCouncil.ts`
- **Six original VJ personas** (show design, cutting, restraint vs spectacle) and **six artist personas** (colour, form, texture, movement). Artists vote at a lighter weight, like the Composer Council.
- **Per song:** they write a **show**, a list of cues, one per section. Each cue has:
  - **source**: `notefield` (procedural, §4), `pulse-scene` (the 6 current scenes), or `library` (a signature shader or flux scene from the Pixels/Stage library).
  - **look**: palette shift, density, camera/motion, how strongly it follows the notes.
  - **intent**: a written line, for example "the breakdown holds one slow form so the drop has somewhere to go".
- **Show grammar** (so it's always on purpose):
  - drops cut on the downbeat.
  - builds stay on one source and intensify.
  - breakdowns reduce.
  - the "only yours" section always goes procedural.
  - a library piece is only used when its tags fit the genre/mood, and never twice in an hour.
- **Hardware:**
  - When the budget is tv-fast, or WebGL is weak, every cue becomes `notefield` at a low preset.
  - Hybrid caps library use to light works.
  - The show itself (the intent and cue timing) stays the same; only the source changes.

## 4. The procedural engine: NoteField (unique to FAST)

`services/visual/notefield/`: pure core plus WebGL1 renderers, no three.js. It runs on TVs.
- **Input:** a `NoteFieldScore`: the song's notes, hits, sections, key, progression, fx and automation. Built from a `PulseTrack` by `fromPulseTrack()`, and from any MIDI-like note list for other apps.
- **Mapping:** each choice follows the music, not just the loudness.
  - **pitch class → angle** on the circle of fifths, so consonant notes sit close and chords make shapes.
  - **octave → radius**, **velocity → size and brightness**, **duration → trail length**.
  - **seat → layer and material**: bass = ground form, chords = polygon of the current chord, lead = bright filaments, pad = slow field.
  - **hits:** kick = radial pulse, snare = shear, hats = sparks.
  - **sections** choose the composition: intro sparse, build converging, drop full, breakdown one form.
  - **key + mood → palette** (OKLCH); **automation (filter/cutoff) → blur/focus**.
- **Determinism:** the same score and beat give the same frame on every device. The device imprint (`prismVariant`) only nudges the palette and the variant.
- **Rendering:** each frame packs the notes sounding now plus a short look-back (≤128 events) into a data texture. One fragment shader draws the layers. Presets low/medium/high set the event cap, layers, trails and resolution.
- **Uniqueness:** the look comes from harmony geometry, the circle of fifths drawn live from the actual voicings. It is unique to FAST because it draws the song as written (the score), not a loudness FFT: no other visualizer here knows the chords.

## 5. Reuse across apps

- **Stage:** `NOTEFIELD:` source prefix in `layerSources.createSource`, as a `LayerSource`. It can take a live score from Chora/Melos or listen to MIDI.
- **Tela ("Tutto"):** a `TelaVisualizerSpec.value` of `NOTEFIELD:<preset>` inside the existing VISUALIZER vector object. It gets a poster still for print, plays when on screen, and its score comes from the attached media or a linked Chora project. A full `NOTEFIELD` device kind can follow if documents need it standalone.
- **Pixels:** a `VisualizerMode` entry plus a `SCENE_CATALOG` row (kind 'gl').
- **Fabula:** through the Stage source, as a timeline layer.

---

## Phases

1. **Phase 1 (now):**
   - review.ts with scoring, notes and one revision pass, on the track and in the credits.
   - djCouncil.ts with personas, journeys, the arc wired into planSet's targetEnergy, and track roles.
   - The NoteField core and Pulse renderer.
   - vjCouncil.ts cues choosing notefield vs pulse-scene, wired into PulsePlayer.
   - Tests.
2. **Phase 2 (built):**
   - Library cues: the VJ can play a Signature Series work (2D only) picked by mood (fierce drops, flowing grooves, calm breakdowns). It is fed by `scoreSpectrum`, a 512×2 audio texture written from the score, so it follows the written song on every screen. WebGL2 only; low power and WebGL1 screens stay on NoteField.
   - The songwriter follows the booth: `applyBoothRole` scales section energy to the slot's target, gives breathers a thinner breakdown with no dares, lifts the peak's last drop an octave, eases the opener in and lets the closer go.
   - Learning: thumbs record `dj:`, `journey:`, `vj:`, `artist:` and `review:<dimension>-hi|lo`. The day's snapshot tilts who designs the show and how the room weighs each review dimension. `GET /api/pulse/trends` lists the leaders per group.
   - The room reviews the shared song only; a listener's personal copy is composed with the same decision, so every screen agrees.
   - Guide: the Live TV+ "now" line shows the set, DJ and journey; the player card shows the chapter and liner.
   - Booth taste does not change planSet yet (it would desync server rebuilds); those votes are recorded for later.
3. **Phase 3:** the Stage `NOTEFIELD:` source, the Tela visualizer value, the Pixels mode and the Fabula layer.
