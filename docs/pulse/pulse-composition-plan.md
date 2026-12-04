# Pulse 8.3: a plan to write tracks that sound produced

2026-12-03. Companion to `pulse-channel-spec.md`. Nothing here has been built yet.

## 1. What is wrong today (measured, not guessed)

These numbers come from running `generatePulseTrack` headless on 6 to 20 seeds for every style.

| Problem | Evidence | Where |
|---|---|---|
| **The melody fights the chords** | In 20 of 26 styles, 19–58 % of held lead notes are a semitone or a tritone off the chord or bass sounding under them (deep house 45 %, tokyo-deep 58 %, french house 52 %, trance 39 %). Only the short-note styles (acid, techno, dubstep) score 0. | `composeBarLead` (`algorithms.ts:2420`) places hook degrees from the **key root**, not from the current chord. The `voicing` argument is passed in but never used. |
| **Every track in a genre has the same melody** | `FOUR_BAR_HOOK_LIBRARY` holds 11 hooks in total (3 anthem, 3 melodic, 3 house, 2 acid), and each is transposed by at most a lift of +2 degrees. Six deep-house seeds gave 18 distinct lead bars between them. | `algorithms.ts:316` |
| **The same chords keep coming back** | Over 20 seeds, the top progression wins about 1 in 3 picks (`i9 – i9 – iv9 – iv9` ×6, `i – i – i – i` ×7). Deep house, trance and melodic techno all landed on `VI – iv – i – v` for the same seed. | `buildStyleProgressionPool` and the single `r()` pick in `trackGenerator.ts:301` |
| **Rules subtract music instead of writing it** | "ZERO lead in the intro", "ZERO lead in the groove", "no lead for the first 8 bars of Drop 1", "breathe every other bar". The deep house drop had 6 lead notes in 16 bars. Each rule was a patch against an earlier "arcade" complaint, and together they leave tracks with no idea in them. | `composeBarLead`, `composeBarBass` |
| **Genres are if-chains, not grammars** | 97 `style.id === '…'` checks in `algorithms.ts`. All 26 styles share one bar-by-bar skeleton. | `algorithms.ts` |
| **The music is written one bar at a time** | Every bar is composed fresh from `BarContext`. Nothing writes a 4- or 8-bar loop and then develops it, which is how dance records are made. | `trackGenerator.ts:437` |
| **The instruments are played like a preset browser** | Pulse never automates the engines' own filters, wavetable position, unison detune or macros (`phraseRenderer.ts:1006`: "NO continuous filter sweeps"). Sweeps are a post-render biquad. It never calls `setMacro`, `setRoute`, mod wheel, pitch bend or MPE. BAJO's wobble lane and gate grid are not written per track. | `phraseRenderer.ts` |
| **MEKA does not play the drums** | Drums come from `clubDrums.ts`, Pulse's own one-shot synth. The key-tuned MEKA patch only goes into the GrooveDoc export. The spec says MEKA plays every drum. | `clubDrums.ts:724`, `toGrooveDoc.ts:71` |
| **The finishing chain is thin** | The "limiter" is a compressor at ratio 18. Airwindows (one drive plugin) and The Pressing run only on the `studio` tier. The desktop default is `tv-hybrid`. Console7, Pressure4, DrumSlam, Galactic and the FX Rack limiter, multiband and transient devices are never used. Risers and impacts are raw oscillators, even though ONDA, VOLTA and BAJO ship designed FX presets. | `phraseRenderer.ts:415-501`, `audioBudget.ts:103` |

**Conclusion.** The instruments are not the bottleneck. The composer has no musical model: no chord-aware melody, no loop-and-develop, no taste filter. On top of that, the renderer uses about a tenth of what the engines can do.

## 2. How a producer actually makes one of these, and how the engine should copy it

1. **Write the drop loop first:** 8 bars of drums, bass, chords and hook that work together. Everything else is derived from it.
2. **Make the hook chord-aware.** Strong beats land on chord tones and weak beats carry passing tones. A rhythmic motif is stated, repeated, and then answered (AA′ or AB, call and response).
3. **Build the arrangement by subtraction and filtering.** The intro is the drop loop with the bass and hook removed. The build adds tension: snare rolls, riser, filter opening, pitch lift. The breakdown is the chords and hook on a pad without drums. Drop 2 is drop 1 plus a switch-up.
4. **Use ear candy on phrase boundaries:** fills, reverse crashes, delay throws and tape stops every 4/8/16 bars, not at random.
5. **Make sound design part of the composition.** The filter opens across the build. The supersaw detune widens into the drop. The bass macro moves bar to bar. One signature sound per track.
6. **Mix to a target.** Kick and sub own the low end, sidechain shape follows the genre, loudness is club level.
7. **Throw most ideas away.** The producer's real skill is picking the one good one.

Step 7 is the key to quality that holds up *continuously*: **generate many candidates, score them, keep the best.** It is cheap, deterministic, works on a TV, and gets better every time the scoring improves.

## 3. The new architecture

```
GenreGrammar (data) ──► SongIdea (drop loop: chords + bass + hook + groove)
                          │   N candidates → Critic scores → best
                          ▼
                    Arrangement (matrix: which layers play in each 8-bar phrase,
                          │      variations, fills, ear candy, switch-up)
                          ▼
                    Performance (groove template, velocity curves, articulation,
                          │      slides, ghost notes)
                          ▼
                    SoundPlan (per seat: engine + preset + automation lanes on
                          │      real engine params / macros, signature sound)
                          ▼
                    Render + Mix (MEKA drums, in-engine automation, sidechain shapes,
                                 Airwindows bus, real limiter, LUFS target)
                          ▼
                    Audio Critic (loudness, spectral balance vs genre curve) → re-mix
```

### 3.1 GenreGrammar: data instead of if-chains
One typed record per genre, `services/pulse/grammar/<genre>.ts`:
- Tempo range and feel: straight, swung, halftime, or 2-step.
- **Groove templates:** 1- and 2-bar drum loops on a 16th grid, with velocities and micro-timing per voice. Six to twelve per genre, plus a fill set for each phrase position.
- **Bass archetype:** rolling offbeat, pumping 8ths, 303 line, Reese, wobble, log drum, 808 glide. Each has rhythm cells and a rule for choosing notes.
- **Harmonic vocabulary:** chord qualities, loop lengths (1/2/4/8 chords), harmonic rhythm, borrowed chords, pedal points. These are weighted, not uniform.
- **Hook rules:** register, note-density range, syncopation target, interval profile, how much repetition, and whether it is call-and-response.
- **Arrangement template:** the layer matrix (§3.3) and section lengths.
- **Sound palette:** two to four coherent seat sets, plus automation recipes and a signature-sound slot.
- **Mix target:** LUFS, sidechain depth and shape, a spectral tilt curve, and stereo width per band.

The existing `styles.ts` and `edmKnowledge.ts` already hold half of this (presets, charts, swing). It moves into the grammar, and `algorithms.ts` stops branching on genre names.

### 3.2 SongIdea and the Critic: the quality engine
**Generators.** All are chord-aware and seeded.
- *Progression:* a weighted Markov walk over the grammar's vocabulary, with cadence rules, built on the Chora progression repository. It is checked against the last 20 progressions so it doesn't repeat.
- *Hook:* a rhythm motif is chosen first, from the grammar's cell library or made by Euclidean or syncopation rules. Pitches are then set per beat: chord tones on strong steps, scale tones on weak ones. It is developed with sequence, inversion, displacement and an answer phrase, in an AA′BA′ or call-and-response shape over 4 or 8 bars.
- *Bassline:* follows the archetype's rhythm, uses the chord's root, fifth or octave plus approach notes, and leaves room for the kick.
- *Counter-line and arp:* derived from the chord tones and placed in the gaps the hook leaves.

**Critic.** Each candidate gets a score, and the engine keeps the best of 32 to 64. This is milliseconds of work.
- Harmony: chord-tone ratio on strong beats; clash rate on held notes (target under 3 %, against today's ~45 %).
- Melody: contour arc, range, leap recovery (a big leap is followed by a step back), and an ending on a stable tone.
- Rhythm: syncopation inside the genre's band, note density, and repetition versus novelty (an autocorrelation target: repeats enough to be catchy, not so much it's a loop).
- Fit: the hook doesn't land on the bass in the same register and doesn't fill every gap. Kick-and-bass overlap is penalised.
- Freshness: distance from every hook and progression aired in the last *N* hours (a rolling fingerprint store).
- Taste: weights learned from Kenne's ratings (§5). This starts as hand-tuned weights.

This one change fixes the clashes and the sameness.

### 3.3 Arrangement matrix
Each section is a set of 8-bar phrases. Each phrase turns layers on or off and applies variations:

| Phrase | Kick | Perc | Bass | Chords | Hook | Pad | FX |
|---|---|---|---|---|---|---|---|
| intro A | ✓ | hats | – | filtered | – | ✓ | – |
| intro B | ✓ | full | tease | filtered↑ | – | ✓ | fill at end |
| build | rolls | rising | – | ✓ open↑ | hook tease | ✓ | riser, snare roll, cutoff↑, pitch↑ |
| drop 1 A | ✓ | full | ✓ | ✓ | ✓ | – | impact |
| drop 1 B | ✓ | full+ | ✓ variation | ✓ | ✓ answer | – | fill, delay throw |
| breakdown | – | – | – | pad chords | hook on keys | ✓ | downlifter |
| drop 2 | ✓ | full+ | ✓ switch-up | ✓ | ✓ +octave or counter-line | ✓ | bigger impact |
| outro | ✓ | full→hats | – | filtered↓ | – | – | DJ-clean |

Every genre has its own matrix: techno barely has a breakdown, and dubstep's drop 2 is a new bass pattern. The "no lead here" rules go away. Restraint now comes from the matrix, deliberately.

### 3.4 Performance layer
Genre groove templates replace a single swing number: per-voice timing offsets, velocity curves and ghost notes. Articulation by seat: legato and slides on 303 and Reese, staccato on stabs, humanised note lengths.

### 3.5 Getting the most out of the Chora instruments
All of this is already in the engine API. Pulse just doesn't call it.
- **In-engine automation through `paramsAt`.** Filter cutoff and resonance across builds. Wavetable morph (ONDA 100+). Unison detune and width (5-8), widening into the drop. Drive. Macros 900+, so one curve moves a whole preset the way its designer intended.
- **Per-track BAJO programming.** Write its wobble lane (1448-1463) and its 4×16 Ghost Gate grid (1488-1551) from the bass rhythm, so dubstep and riddim wobbles follow the song.
- **Expression.** Pitch bend for 303 slides and bass dives, mod wheel for vibrato on leads, MPE timbre on held notes.
- **Designed FX instead of raw noise.** Hyperspace Festival Riser, Seismic Sub Drop Impact and Quantum Downlifter (ONDA); fx-bjt-riser and fx-psu-sub-drop (VOLTA); fx-seismic-sub-bomb (BAJO).
- **Engines Pulse ignores:**
  - CHORUS (SATB choir) for trance and melodic breakdowns.
  - VELA shimmer and freeze for pads.
  - METALLON and SOMA for organic and afro percussion.
  - KERA for vocal chops, once a Plajah-owned chop library exists (VYRA's voice is the obvious source).
- **Arps.** Write arp notes in the composer (the host-side arpeggiator doesn't run when Pulse writes notes), using the arp presets' rate and gate settings.
- **MEKA for the drums,** as the spec says. Render key-tuned MEKA patches through `drumSynthVoice` and cache them through `hitCache`, and keep `clubDrums` only as layers.
- **Signature sound.** Each track picks one "hero" preset and gives it the most automation and a feature moment.

### 3.6 Mix and master
- Kick-triggered sidechain with a shape per genre: house pump, techno tight, future bass deep.
- A real limiter from the FX Rack. The Airwindows chain on the bus: Console7Channel/Buss, DrumSlam on drums, Pressure4 glue, Galactic for the breakdown space, Wider on the pads. The Pressing on every rendered set.
- **Audio critic** on each rendered phrase: integrated LUFS (target -8 to -6 for club styles), crest factor, the spectrum compared with the genre's tilt curve, and mono compatibility below 120 Hz. Seat levels are corrected automatically on the next phrase.

## 4. Where the music is made: live, always, and never twice

**Decided 2026-12-04 (Kenne):** Pulse stays procedural and live at every hour. Some of the day is composed on the device, some is composed live on a server and streamed. Nothing is pre-made, nothing is stored, and a moment that has passed does not come back.

| Daypart | Where it is composed and rendered | Why |
|---|---|---|
| **Day (on-device live)** | Each device composes and renders the shared set from the clock seed, as now (Live / Phrase-ahead). The "only yours" section is unique to the device. | Most personal; the music is literally being made on your screen |
| **Prime time (server live)** | A live worker composes about 60 s ahead on the `studio` tier (every engine, in-engine automation, Airwindows, The Pressing) and streams it over Livewire + Bunny. Devices still render their own "only yours" section on top. | Full quality for the hours with the most viewers, and TVs stop being the ceiling |

Which hours belong to which daypart is set in the schedule (`schedule.ts`), so it can move without code changes.

**"It won't come back" is a rule, not a slogan:**
- Seeds are made from the wall clock (plus, for "only yours", the device seed and a non-stored salt). Time never repeats, so the music never repeats.
- The freshness store fingerprints every aired hook and progression (rhythm plus intervals), and the critic rejects anything too close to what aired in the last 30 days.
- The server stream has **no DVR, no VOD and no recording** of generative sets. The HLS window is a few segments long and is never archived. Real songs and live DJ sets keep their own rules (spec §8, §10).
- The guide may say what *was* playing ("You missed: Afterglow Protocol, Deep House in F minor"), but there is no replay button.

The live worker is Node with an OfflineAudioContext polyfill and the WASM core, on Cloud Run or a home PC. It needs no GPU and no LLM. If it falls behind, devices fall back to composing on-device; that path is always ready.

## 5. The quality loop

1. **Headless harness** (`scripts/pulse/audit.ts`): generates N tracks per genre and prints the critic metrics: clash, repetition, freshness, progression variety, notes per section. The first version of this produced §1.
2. **A/B listening page in pulse-lab:** two 30-second drop excerpts, Kenne picks one. The picks tune the critic weights for each genre.
3. **Regression gate:** the harness metrics must not get worse on any genre before a push.
4. **Optional, later:** use Magenta RT2 (already in Chora, not yet run on the real model) as one more hook-candidate generator feeding the same critic.

## 6. Phases

| Phase | Work | Done when |
|---|---|---|
| **0. Harness** | `scripts/pulse/audit.ts` metrics, the A/B page | Baseline table recorded for all 26 genres |
| **1. Chord-aware hook + Critic** | Hook, bass and progression generators; candidate scoring; freshness store | Clash under 3 % on every genre; under 10 % hook repeats across 20 seeds; Kenne prefers new over old in the A/B |
| **2. Grammar + arrangement** | Grammar records for 4 flagship genres first (Kenne picks), the layer matrix, groove templates, fills | Those 4 genres approved by ear, then the remaining 22 ported |
| **3. Instrument depth** | `paramsAt` automation lanes, macros, BAJO wobble and gate programming, designed FX presets, MEKA drums, CHORUS and VELA in breakdowns | Each flagship genre has a signature sound with in-engine moves |
| **4. Mix + master** | Sidechain shapes, Airwindows bus, real limiter, LUFS and spectrum critic | Within ±1 LU of target, spectrum inside the genre band |
| **5. Live worker + dayparts** | Server live composer (~60 s ahead), short HLS window with no archive, daypart switch in the schedule, fallback to on-device | 24 h soak, no gaps, no stored audio |

Phases 1 and 2 give the biggest jump and touch only `services/pulse/` (composition). Phase 3 onward touches the renderer.

## 6a. Status (2026-12-04)

Phase 0 and the melody half of Phase 1 are built (uncommitted):
- `scripts/pulse/audit.ts`: headless metrics per genre; `--legacy` runs the old composer on the same seeds.
- `scripts/pulse/renderClips.mjs`: before/after WAVs on the real Chora render path (needs the lab on :3318).
- `services/pulse/composer/hookWriter.ts`: rhythm-first, chord-aware hook writer; 48 candidates per track, critic picks the best.
- `services/pulse/composer/progressionWriter.ts`: pool loop / re-coloured or turned loop / genre Markov walk.
- `trackGenerator.ts`: uses both, bass yields to held hook notes, `hookReport` on every track, `composer: 'legacy'` switch for A/B.

| 12 seeds × 26 genres | Old composer | New composer |
|---|---|---|
| Held lead notes that clash | 17 % (trance 40 %) | 0.4 % (worst 2.2 %) |
| Strong-beat notes on chord tones | 62 % | 94.5 % |
| Distinct hooks per 12 seeds | 6.1 (dubstep/riddim/grime: 1) | 12 |
| Distinct progressions per 12 seeds | 5.6 | 8.8 |

Not done yet in Phase 1: the 30-day freshness store (the `avoid` fingerprint hook is in place), the A/B page in the lab, and bass/counter-line generators. Arrangement rules ("no lead in the first 8 bars of drop 1") are untouched until Phase 2.

### Phase 2 status (2026-12-04, uncommitted)

Built for the four flagship genres (deep house, melodic techno, trance, dubstep); the other 22 keep the legacy arrangement until ported:
- `composer/grammar.ts`: genre-as-data types; drum lanes written as step strings (`'x...x...x...x...'`); `fitForm` lands any form on the planned bar count.
- `composer/grooveEngine.ts`: plays 1- and 2-bar templates as loops with swing and per-voice pocket; fills only on a phrase's last bar (snare16, tom, kickDrop, openHat, ratchet, snareFlam); build rolls quarters → 8ths → 16ths → 32nds, rising in pitch, with a half-beat breath before the drop.
- `composer/arranger.ts`: walks sections → 8-bar phrases; each phrase sets every layer's mode (on, thin, tease, filtered, rising, swell, pedal, soft, answer, octave, roll); writes per-seat cutoff lanes per phrase; crashes, delay throws and reverse crashes on phrase edges; per-bar seeded randomness so the device-only section can never change the shared drops.
- `composer/grammars/*.ts`: the four genres (grooves, fills, form).
- Fixed on the way (all genres): pad and bass notes now snap to the track's own scale, not the genre's default; the pad's suspension is a 9→8 on the root only (it used to make sus/augmented rubs).

Audit, 12 seeds × 26 genres: clashes 0 % on average (worst 0.2 %), strong-beat chord tones 95.6 %, 12/12 distinct hooks in every genre. `npm run test:pulse`: 20/20, including 6 new composer/arrangement tests.

### Phase 3 status (2026-12-04, uncommitted)

Instrument depth, on the render path (`renderPulsePhrase(..., { instrumentDepth: 'full' | 'basic' })`, default `'full'`; `'basic'` is the Phase 2 path kept for A/B; `depthParts` switches single parts off):
- `instrumentLanes.ts`: the arrangement's cutoff lane now drives each engine's OWN filter with frame-stamped `paramsAt` writes, 8 per beat (ONDA/AURA/BAJO VCF 1; VOLTA ladder + SVF). It is relative to the preset: 0.85 = as designed. The filter envelope amount follows the lane so a closed filter stays closed, and ONDA/AURA chord, lead and pad stacks widen detune/width through builds. LYRA and VELA (physical models, no VCF) keep the post-render filter. Where the engine takes the lane, the post-render biquad becomes a fixed tone ceiling, and the stem auto-level gives back the level the lane removed (otherwise it would lift a closed build back to full).
- `mekaShots.ts`: the key-tuned MEKA kit is now heard. Sub kick, toms, perc, rim, cowbell, shaker and ghost snare play through the MEKA drum synth, peak-matched to the club one-shot they replace. Kick, snare, clap, hats and cymbals stay on the club layer. Not on tv-fast.
- `designedFx.ts`: risers, sub drops and downlifters play Chora's ONDA FX patches (Hyperspace Festival Riser, Seismic Sub Drop Impact, Quantum Downlifter Meltdown). Each riser's Env 2 attack is set from its length so the climb peaks on the drop, and it is cut on beat 1. Each event is rendered whole and cached, so one that spans two phrases sounds the same in both. Not on tv-fast.
- BAJO wobble lock: in dubstep the wobble LFO's phase is offset at every wobble note, so each cycle restarts on the note instead of drifting against the beat. Held subs without a rate play clean.
- `InstrumentHost.paramValue(id)`: read-only getter for a stored param (the lanes read the preset's cutoff from it).

`npm run test:pulse`: 23/23. Clips: `scripts/pulse/renderClips.mjs` with `PULSE_CLIP_AB=depth` (A = Phase 2 render, B = Phase 3, same composition). Objective check: a trance drop opens about 3 dB brighter. Full-mix brightness measures are otherwise dominated by drums, so the verdict is by ear.

### Phase 4 (mix) first pass (2026-12-04, uncommitted)

Kenne's listening notes on Phase 3: mud in the mids and upper mids; distortion sounds like one cheap guitar amp laid over everything; weak separation and placement; snares all alike. Measured cause: up to six stacked full-band distortion stages, none of them oversampled. The bass growl was distorted only from 135 Hz to 3.4 kHz. The master limiter was a fast DynamicsCompressor riding the bass waveform, and the Pressing ran tape drive over the finished mix. `renderPulsePhrase(..., { mix: 'modern' | 'legacy' })`, default modern; `bypass` switches single stages off for measurement.
- `masterLimiter.ts`: lookahead true-peak limiter on the finished buffer: 4× sinc true-peak, 5 ms lookahead, program-dependent release, ceiling −1 dBTP. It replaces the compressor-as-limiter. The Pressing keeps its EQ, width and mono-sub; its drive goes to ≤ 0.03. The Airwindows bus drive is lighter. The master top cap opens from 15–16.6 kHz to 19.5 kHz.
- `mixChains.ts`: typed saturation curves (tube, tape, diode, fold) and every shaper oversampled 4×. Multiband bass on LR4 crossovers: clean mono sub below 120 Hz, a tube-warmed body with a 360 Hz box dip, and the genre's growl band above 0.9–1.4 kHz, open to 11 kHz (fold for dubstep, diode for neuro/trap/acid, tube for techno/trance, tape for house). Synth saturators work only above 220 Hz. The drum crush works only on 95 Hz – 2.5 kHz.
- Separation: harmony and pad dip 4–5 dB around 2 kHz while the lead plays (an unmasking envelope from the lead stem). Lead reverb gets a 35 ms pre-delay. Chorus no longer goes on the lead; it stays mainly on the pad.
- `snareDesigns.ts`: ten snare designs (tight 909, fat 808, acoustic crack, garage rim, trap snap, dubstep stomp, dusty break, techno metal, anthem big, house soft). Each has shell modes, a wire colour, and rim/clap/room/ring layers, lightly clipped and level-matched. Each genre archetype allows a set and the seed picks one.

Measured on build 2 → drop 2, loudness-matched to within 0.4 dB of the Phase 3 render:
- 1–6 kHz spectral flatness (fog): 0.308→0.249 deep house, 0.355→0.287 trance, 0.320→0.279 dubstep.
- 250–600 Hz share: down 1.3–3 dB.
- Still to judge by ear: 8–16 kHz is 2–3.5 dB lower (part of the old "air" was aliasing) and the side channel is 2–4.6 dB narrower.
- `test:pulse` 26/26.

## 7. Open questions for Kenne
1. ~~Where is it rendered?~~ Decided: hybrid. Day on-device live, prime time server live and streamed; never stored, never repeated.
2. ~~Which 4 genres go first?~~ Deep house, melodic techno, trance, dubstep (agreed 2026-12-04).
3. Reference tracks per genre: which records should each genre "feel like"? The critic learns statistics from them (density, syncopation, register), never their melodies.
4. Vocal chops: record a VYRA chop library for KERA?
