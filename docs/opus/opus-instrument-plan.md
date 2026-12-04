# Opus 8.4: a plan to make the orchestra sound real

2026-12-04. Companion to `opus-channel-spec.md`, written the same way as `docs/pulse/pulse-composition-plan.md`: measure first, then fix. Nothing in §3–§6 has been built yet.

## 1. Why the lab keeps playing the same few things (a bug, not a demo shortcut)

| Problem | Evidence | Where |
|---|---|---|
| **The built-in "masterworks" are short hand-typed excerpts** | Measured lengths: Beethoven 5 is **53 s**, Vivaldi Spring 30 s, Für Elise 39 s, Mozart 40 73 s, Beethoven 9 "Ode" 112 s. None of the 21 is longer than 2 min 40 s. | `repertoireCatalog.ts` (e.g. "the opening 24 bars") |
| **Each hour slot draws from 3–6 of those excerpts** | Symphony Hour (18–20 UTC) = Beethoven 5, Beethoven 9 Ode, Mozart 40: about 4 minutes of music for a 2-hour slot. | `schedule.ts` `OPUS_DAY_SLOTS[].masterworkIds` |
| **"Next" loops inside a 4-item bill** | In live mode, `pickNextWork()` takes the next item of the current hour's 4-item bill and wraps around, so a 1-minute excerpt comes back every few minutes. | `labs/opus/main.ts:821` |
| **The complete symphonies are never scheduled** | The archive holds **22 complete orchestral works in 96 movements** (Beethoven 1–9, Brahms 1–4, Haydn 104, Schubert 5, Bruckner 5, Beach "Gaelic", Brandenburg 3 + 4, B minor Mass, German Requiem, Boulanger), plus **196 complete string quartets**. They play only when you press "Full Symphonies" or pick from the Library. The broadcast bill never uses them. | `platformScores.ts`, `catalog.json` source `OPENSCORE_ORCHESTRA` |
| **The full scores would play wrong notes** | The MusicXML reader ignores `<transpose>`, so horns in F, clarinets in B♭/A and trumpets in B♭/D/E♭ sound at *written* pitch, a 2nd to a 6th away from what Beethoven wrote. | `musicXmlBridge.ts` (no `transpose` handling) |
| **The score's own performance markings are thrown away** | It reads one dynamic per bar (the first match, applied from the barline). Grace notes are skipped. It does not read hairpins, slurs, staccato, accents, tenuto, fermatas, pizz./arco, tremolo, ppp, fff, sf or fp, or tempo words (rit., a tempo). `pp` maps to 0.36 and `ff` to 0.88, so the score's own range is narrow before the renderer narrows it again. | `musicXmlBridge.ts:139-157` |

**Fix:** the broadcast bill should be made of *complete works*, with movements in order, sized by real duration (§5 Phase 1). The excerpts can stay as short "Listen For" interludes, labelled as excerpts.

## 2. The instruments today (measured, not guessed)

`scripts/opus/auditInstruments.ts` renders every chair alone through the real `plajah_audio.wasm` (48 kHz, hall off) and measures the tone. `--alt` seats the flagship orchestral engines in the chairs that Opus gives to LYRA. WAVs and TSVs are in `D:\plajah-tmp\opus-audit\`.

How to read the numbers. The "real" values are typical figures from published instrument acoustics. They are targets, not measurements of a reference recording; §5 Phase 0 adds those.

| Metric | What it tells you | Real instrument |
|---|---|---|
| **f0 sd** | Pitch movement on a held note (vibrato, drift). 0 is synth-perfect. | Strings with vibrato 15–35 ¢; flute and oboe 8–20 ¢; brass and clarinet without vibrato 3–8 ¢ |
| **flux** | How much the spectrum changes from frame to frame. Near 0 is a frozen tone. | A living player is clearly above 0.1 |
| **dynRange** | Loudness from pp to ff, in dB | 25–40 dB (strings ~30, brass ~35–40, clarinet ~40) |
| **brightRise** | Spectral centroid at ff ÷ centroid at pp | Brass 2–4×, woodwinds 1.5–2.5×, strings 1.3–2× |
| **attack** | 10→90 % rise of a legato note | Bowed 50–150 ms, winds and brass 30–80 ms |

### 2.1 What the current chairs measure

| Chair (engine) | f0 sd ¢ | flux | dynRange dB | brightRise | attack ms | Verdict |
|---|---|---|---|---|---|---|
| 1st violins (LYRA solo Strad) | **3.1** | 0.15 | **5.8** | 1.29 | 122 | One solo violin with no vibrato, playing a 14-player part |
| 2nd violins / violas / cellos (LYRA) | **3.1–3.4** | **0.09** | 10–14 | **0.8–1.1** | 150–**349** | Frozen; they get *darker* when louder |
| Basses / quartet / string orchestra (ARCO) | 10–12 | 0.19–0.24 | **2.4–2.5** | 1.05–1.2 | 113–364 | Alive, but pp and ff are almost the same level |
| Flute / piccolo (AULOS) | **1.1–1.7** | **0.05** | **4.5–5** | 1.06–1.09 | 52–158 | No vibrato, flat dynamics |
| Clarinet / bass clarinet (AULOS) | 1.0–1.4 | **0.008–0.009** | **4.4** | 1.04 | 36–73 | The most frozen tone in the orchestra |
| Bassoon / contrabassoon (AULOS) | 3–5 | 0.015–0.05 | **4** | 1.06 | 85–287 | Frozen and very dark (>5 kHz at −82 to −95 dB) |
| Oboe / cor anglais (LYRA) | 1.1–1.3 | 0.06 | **20.7** | **1.7–1.9** | 60–96 | Best woodwinds; no vibrato |
| Horn / trumpets / trombones / tuba (LYRA) | 1.3–3.3 | 0.03–0.10 | **17** | **2.1–4.3** | 35–73 | Best dynamics in the orchestra; brass brightens properly |
| Concert grand (CLAVIS) | – | – | 13.9 | 1.61 | 24 | Dull at ff (centroid 804 Hz) |
| Timpani (SOMA) | **77** | – | 5.6 | – | 4 | Pitch reads 58 ¢ sharp; check the tuning |
| Choir (CHORUS) | 7.4 | 0.32 | **3.5** | 1.08 | 301 | Alive, but no dynamics |

### 2.2 The flagship engines in the same chairs (`--alt`)

| Chair | Engine | f0 sd ¢ | flux | dynRange | brightRise | attack | Verdict |
|---|---|---|---|---|---|---|---|
| Violins / violas / cellos | **ARCO** | **16–31** | **0.36–0.64** | 7–8.5 | 1.1–1.3 | 55–**399** | Real vibrato and a living bow, about 4–7× more movement than LYRA. Still too little dynamic range, and slow attacks on viola and cello. |
| Horn / trumpet / trombone / tuba | **CORNU** | 11–20 | 0.10–0.18 | 14–15 | **1.09–1.18** | 62–124 | Does not blare at ff: this is the "synth/MIDI brass" you heard in November. The pitch wobbles but the level doesn't, which is the lipping loop hunting. |
| Oboe | **AULOS** | 16 | **4.4** | **−18.5** | – | 243 | Broken: it cracks and sits 16 ¢ off. |
| Cor anglais / bass clarinet | AULOS | 6 | 0.05–0.13 | 7.6–9.2 | 1.03–1.08 | 167–394 | Slightly more alive than now, still flat |

### 2.3 What the Opus renderer does to the sound (on top of the engines)

1. **The flagship engines are not on stage.** The violins, violas and cellos were moved from ARCO to LYRA (an STK-style bowed model, a new bow stroke per note) "for speed". All brass was moved from CORNU to LYRA. The comments still say ARCO and CORNU.
2. **One instrument plays a whole section.** "1st Violins" is a single 1715 Strad model playing every note of a 14-player part. ARCO can simulate up to 8 players per section, with their own detuning, timing and bow changes. That is what makes a section sound like a section.
3. **Dynamics are flattened four times over.** (a) The score reader maps pp–ff to 0.36–0.88. (b) The renderer caps velocity at 0.78–0.90 and floors it at 0.14. (c) The bow and breath control (CC1) is held between 0.44 and 0.94, "never choked down to ppp". (d) `tuttiScale` *lowers* every chair as more chairs join, so a full-orchestra fortissimo comes out quieter per player than a duet. A real tutti gets louder.
4. **A fixed lowpass and "tame" cut on every chair**, at 3.8 to 13 kHz. Brass and woodwinds lose 4–9 dB of air above 5 kHz compared with the raw engine. The engines' own physics already brighten with dynamics, so this cut takes away the brilliance that tells the ear it is a real instrument.
5. **Articulation is set per section, not per note.** `applyArticulationIfChanged` changes the whole engine's mode. A staccato note in one voice re-articulates every note still ringing in that chair, and the pooled string ensemble can only play one articulation at a time.
6. **Wrong instruments in some chairs.** ~~Celesta and glockenspiel are the *concert grand piano* preset.~~ Correction 2026-12-04: both load that preset but override `CL.MODEL` to 8, CLAVIS's real felt/steel-bar celesta model, so they are bar instruments. Piccolo uses the concert-flute preset, contrabassoon the bassoon preset, and bass clarinet the clarinet preset, even though `aulos-bass-clarinet-thriller` exists.
7. **Rubato is a pair of sine waves** (4.8 s and 11.5 s) applied to everything, whatever the music is doing. A conductor stretches time at cadences, phrase ends, fermatas and climaxes, and nowhere else.
8. **The hall is synthetic only.** It uses image-source reflections and a 16-line FDN. The repo already has measured hall impulse responses (`public/irs/openair/`), and the November orchestra demos sounded best through convolution with them.

**Conclusion.** The engines are better than what Opus lets you hear. The biggest gains, in order: put ARCO strings back, stop flattening dynamics, remove the fixed lowpasses, and articulate per note. These are mostly renderer changes. Engine (Rust) work comes after: CORNU's ff brightness, AULOS motion and stability, ARCO's attack and dynamic range.

## 3. How a real recording gets this sound, and what the engine should copy

1. **Sections, not soloists.** Fourteen violinists are never exactly in tune or in time. The spread (about ±5–10 ¢, ±10–25 ms, each with their own vibrato rate) *is* the lush string sound. Section sizes on a classical stage: 14 / 12 / 10 / 8 / 6 strings, winds in pairs (a2 doubling), and 4 horns.
2. **Vibrato is continuous and expressive.** Strings use 5–6.5 Hz at ±15–35 ¢, widening at the peak of a phrase and narrowing at its end. Flute and oboe use vibrato. Clarinet and horn traditionally don't, but still drift a few cents.
3. **Timbre carries the dynamics more than level does.** The same note at ff has many more upper partials: brass "blares" (its centroid rises 2–4×), and strings get a gritty bow edge. A listener judges loudness by brightness first.
4. **The attack changes with articulation:** bow bite (marcato), brushed start (legato), lifted bounce (spiccato), tongued "t" or "d" on winds, and a hard-tongued "brassy" front on accents.
5. **Legato has transitions:** a portamento slide on a string shift, a slur over the break on clarinet, a lip slur on horn. Notes are not re-triggered.
6. **Players breathe and shape the line:** winds need breaths every few bars, every phrase has an arc, and the last note of a phrase is softer and shorter.
7. **Recording technique:** a main pair or Decca tree over the conductor, outriggers for width, spot mics on soloists, and convolution in a real hall. The orchestra is placed in depth: strings dry and close, brass and timpani further back and wetter. Mastering is gentle, with 15–20 dB of real crest factor.

## 4. Targets per family

| Family | Must reach |
|---|---|
| Strings | ARCO sections; f0 sd 15–35 ¢ with phrase-shaped vibrato; dynRange ≥ 25 dB; brightRise ≥ 1.4; legato attack ≤ 150 ms (detaché ≤ 60 ms); true slurs and shifts |
| Woodwinds | No cracks (0 in 100 notes); flux > 0.1 on sustains; vibrato on flute and oboe (8–20 ¢); dynRange ≥ 20 dB; brightRise ≥ 1.5 |
| Brass | brightRise ≥ 2.0 at ff (LYRA already does this; CORNU must); pitch steady (f0 sd ≤ 8 ¢ without vibrato); dynRange ≥ 30 dB |
| Keyboards and percussion | Correct instrument in every chair; piano ff centroid ≥ 1.5 kHz; timpani in tune to ±10 ¢ |
| Whole orchestra | A tutti is louder than a duet; −23 to −18 LUFS integrated, ≥ 15 dB crest; no fixed lowpass on any chair |

## 5. Phases

| Phase | Work | Done when |
|---|---|---|
| **0. Harness + references** | `auditInstruments.ts` (done) gains the targets above as pass/fail columns. Add reference recordings of single notes at pp/mf/ff. The University of Iowa Musical Instrument Samples are free to use; the download needs your OK. The audit then also scores *distance from the real instrument* (spectral envelope per register, attack shape, vibrato). Add an A/B listening page in opus-lab (old vs new, 20 s) so your ear tunes the weights. | Baseline table for every chair, against real recordings |
| **1. Full works on air** | The schedule builds each hour from complete works (archive symphonies with movements in order, complete quartets, the piano repertoire), sized by real duration. Pre-fetch and cache each score in Storage, not GitHub. Fix transposition. Read hairpins, slurs, staccato/accent/tenuto, fermatas, grace notes, pizz./arco, tremolo, ppp–fff/sf/fp, and tempo words, each at its exact position. Excerpts become short interludes. | A 24-hour EPG has no work repeated within a day; Beethoven 5 plays all four movements in tune |
| **2. Right engine in every chair** | ARCO back on violins, violas and cellos as sections (keep RTF with block-size tuning and GPU sections later); keep LYRA brass until CORNU passes; LYRA oboe and cor anglais; the real presets for bass clarinet; METALLON or a proper CLAVIS bar model for celesta and glockenspiel; dedicated piccolo and contrabassoon. | Every chair passes its family's targets for f0 sd, flux and brightRise |
| **3. Dynamics + articulation** | Map score dynamics to the full range (ppp 0.08 → fff 1.0). Remove the velocity caps, CC1 floors and `tuttiScale`; keep headroom on the master bus instead. Remove the fixed per-chair lowpasses (keep only the gentle body EQ). Articulate per note: per-voice articulation in the engine, or a short-note sister instance per section. | dynRange ≥ 25 dB per chair; tutti louder than solo; no audible re-articulation of held notes |
| **4. Performance layer** | Rubato from the score's structure (cadences, fermatas, phrase ends, rit./a tempo). Section spread (tuning, timing, vibrato phase) per desk. Breath placement for winds. Vibrato shaped across each phrase. String portamento on wide legato shifts. | A/B: you prefer new over old on 3 works |
| **5. Engine work (Rust)** | CORNU: ff brightness with the shock-wave read that already gave LYRA brightRise 3.1, and lipping-loop damping (pitch wobble 11–20 ¢ → ≤ 8). AULOS: oboe stability (reed at the centre of its window, as LYRA's winds do), breath noise and micro-drift on clarinet (flux 0.009 → > 0.1), flute vibrato. ARCO: attack speed on viola and cello (300–400 ms → ≤ 150), wider bow-force range for dynamics. CLAVIS: hammer brightness at ff. SOMA: timpani pitch. Re-run `cornu_learn_habits` after any brass change. | Each engine passes its targets standalone, then in Opus |
| **6. Hall + recording chain** | Convolution with measured hall IRs on the concert tier (FDN stays on the low tiers); a virtual Decca tree + outriggers + spot mics; gentle classical mastering with an LUFS/crest critic. | Hall A/B approved by ear; loudness and crest inside target |

Phase 1 fixes what you noticed (repeats) and is independent of the sound work. Phases 2 and 3 give the biggest jump in realism and are renderer-only (`services/opus/`). Phase 5 is Rust and needs a WASM rebuild plus a `DSP_ABI_VERSION` bump if parameters change.

## 6. Open questions for Kenne
1. OK to download the University of Iowa instrument samples (free, about 2–3 GB for the orchestral set) as the "real instrument" reference for the audit?
2. ARCO strings cost more CPU than LYRA. On weak devices (the 32 kHz tier), should Opus drop to smaller sections or fall back to LYRA strings?
3. Should the built-in excerpts stay on air as short interludes between full works, or come off the broadcast entirely?
4. Which three works should be the A/B reference set? Suggested: Beethoven 5/i (orchestra), a Haydn quartet (strings), and Clair de lune (piano).

## 7. Progress (2026-12-04)

**Phase 1 done** (baa0d176). Complete works on air from the archive (615 works, ~120 h), reader fixes, orchestra scores mirrored to Firebase Storage `scores/v1`. Instrument Focus stretches also play complete works.

**Phase 2 done in the renderer** (commit after baa0d176), measured in `D:/plajah-tmp/opus-audit/metrics-p2.tsv`:

| Chair | Before | After |
|---|---|---|
| Violins / violas / cellos | LYRA solo, f0 sd 3 ¢, flux 0.09–0.15 | ARCO sections (3/2/2/2 players), f0 sd 11–12 ¢, flux 0.18–0.39 |
| Flute | AULOS flux 0.046, brightRise 1.08, 4.3 dB | LYRA flux 0.22, brightRise 1.90, 15.7 dB, intonation corrected to −1 ¢ |
| Clarinet / bass clarinet | AULOS flux 0.008, 4.4 dB | LYRA flux 0.05–0.08, brightRise 1.73–1.86, 16 dB |
| Bassoon / contrabassoon | AULOS flux 0.015–0.05, 4 dB | LYRA brightRise 2.2–2.5, 19.7 dB |

Kept: LYRA brass (CORNU still fails brightRise), LYRA oboe and cor anglais, AULOS piccolo (LYRA piccolo is ±28 ¢ unstable).

**Engine leaks found and fixed** (Rust, uncommitted alongside another session's engine work):
- AULOS flute/piccolo: the jet's speed floor kept breath noise driving the tube at −65 dB after release, so no flute voice ever ended (a 32-note line cost 228 % of real time). Jet drive now gated by breath pressure.
- ARCO: a 2-player section playing two notes gives each note one player (divisi), which then counted as a solo and rang ~10 s. Section notes now fade once 30 dB under their peak or 1.5 s after release.
- Result: Beethoven 5 finale 0.41× → ~1.0–1.1× real time at 48 kHz in Node; first movement 1.47× → 1.8×.

**Still failing, for Phase 3–5:** string dynRange 1–7 dB (raw ARCO has 10–16; the renderer squashes it, Phase 3); ARCO brightRise ~1.05 even raw (engine, Phase 5); no audible vibrato on held flute/oboe notes (Phase 4); ARCO cello/bass attack ~360 ms (Phase 5); timpani cost ~20 % of real time per chair (rings 3 s, legitimate but expensive). Dense tuttis (Beethoven 9/i, 5/iv) drop to 32 kHz in the browser lab.


### 7.1 Phase 3 and 4, and start-up (2026-12-04, uncommitted)

Measured with the same harnesses (pp = velocity 0.22, ff = 0.88, six-note legato phrase through the full Opus chain, hall off):

| Chair | pp→ff before | after |
|---|---|---|
| Violins / viola / cello / bass | 2.2–4.8 dB | 15–19 dB (audit B test: violin 22 dB) |
| Flute / oboe / clarinet / bassoon | 14–18 dB | 15–19 dB, plus wider score velocities (pp 0.22 → 0.16) |
| Timpani | 4.8 dB | 21.8 dB |

- **Dynamics (renderer):** the velocity caps (0.78–0.90) and the 0.14 floor have been removed. Phrase arcs now follow the written level; before, every phrase was pinned to a CC1 of 0.57–0.76. ARCO's wheel receives the phrase level directly, plus a ±5 dB level ride, because ARCO's bow-speed curve has a floor. The tutti headroom ride is halved. Struck percussion gets a per-stroke level, since SOMA and METALLON move only about 5 dB on their own.
- **Vibrato (engine, LYRA):** flute and double-reed pitch vibrato now reaches ±17 ¢ at full depth, up from ±3.5 ¢. In the reed and clarinet models the bore delay and the forced reed were moving in opposite directions and partly cancelled each other. Opus flute, oboe and cor anglais now measure f0 sd 7.7–9 ¢, up from about 1 ¢. DAW LYRA wind presets also get the vibrato their settings always asked for.
- **Timpani cost (engine, SOMA):** a drum struck again while it still rings now re-strikes the same membrane instead of opening a new voice. On Beethoven 5/iv timpani cost dropped from 37 % to 14 % of real time, and the whole movement went from 0.72× to 1.09× at 48 kHz in Node (5/i from 1.14× to 1.66×). A roll keeps the same level and shape.
- **Start-up (stream engine):** a pre-roll holds the first chunks, measures render speed, picks 32 kHz before the music starts if needed, and queues 0–9 s depending on the speed.
- **Stage:** a frame-budget governor sheds DoF, live shadows, resolution and then frame rate when frames run long. In the browser lab the 3D stage's `renderer.render` took 3–4 s per frame while other sessions were loading the PC. Each such stall drains the audio queue. This is still open: profile the stage on an idle machine.
