# Chora Direct — Gemini Handback

## G1 & G1b ACE-Step edit modes and new engine registry entries (2026-11-13)
Changed: `services/musicEnginePolicy.ts`, `services/melos/generation/types.ts`, `services/melos/generation/adapters.ts`, `services/melos/generation/jobs.ts`, `services/melos/generation/client.ts`, `routes/musicLab.ts`, `scripts/music_lab_worker.py`, `tests/musicEnginePolicy.test.ts`, `tests/melosGeneration.test.ts`, `package.json`, `docs/melos-music-lab.md`, `docs/chora/GEMINI_HANDBACK.md`
Verified:
- Read ACE-Step 1.5 `docs/en/API.md`, `docs/en/INFERENCE.md`, `acestep/constants.py`, and `acestep/api/http/release_task_request_parser.py` to confirm exact `task_type` values (`text2music`, `repaint`, `cover`, `lego`, `extract`, `complete`; no separate `extend` or `audio2audio` task types), multipart upload fields (`src_audio`, `reference_audio`), edit fields (`repainting_start`, `repainting_end`, `chunk_mask_mode="explicit"`, `audio_cover_strength`, `track_name`, `track_classes`, `global_caption`, `instruction`), and pure-`base` checkpoint requirement on `lego`/`extract`/`complete`.
- Read `Soul-AILab/SoulX-Singer` `cli/inference.py` and `preprocess/tools/midi_parser.py` (`notes2meta`, `build_model`, `process(..., control="score")`) and registered `heartmula-rl-3b` (Apache-2.0) and `soulx-singer` (`evaluation` until Hugging Face weights licence tag is confirmed by Kenne; `MuLaCover` and `MuScriptor` excluded due to CC BY-NC 4.0 weights).
- Ran `npm run test:music-lab` (`tsx --test tests/musicEnginePolicy.test.ts` -> 4/4 passed; `node scripts/testMelosGeneration.mjs` -> 20/20 passed, including `VocalRegenRequest` -> `repaint` / `cover` / `reference_audio` multipart fixture round-trips, `/v1/models` `turbo` + `sft` refusal on `lego`/`extract` with `base` checkpoint acceptance, and `soulx-singer` Python subprocess stub round-trip).
Not verified:
- Live GPU execution of ACE-Step `repaint`, `cover`, `reference_audio`, `lego`, `extract`, `complete`, `heartmula-rl-3b`, and `soulx-singer` (no local GPU/model jobs run on this 8 GB laptop per house rules, and `heartmula-rl-3b` / `soulx-singer` weights are not downloaded locally).
Requests for Claude:
- None (`VocalRegenRequest` in `services/melos/direct/vocalScore.ts` already provided all fields needed by `vocalRegenToAceRepaintRequest` and `vocalRegenToSoulxRequest`). Note: when wiring `VocalRegenRequest.audio` from Timeline clips, pass base64 WAV/FLAC/MP3 bytes in the optional `sourceAudioBase64` argument to `vocalRegenToAceRepaintRequest(regen, { sourceAudioBase64 })`.

## G2 Deeper style packs (2026-11-13)
Changed: `services/melos/direct/packs/index.ts`, `services/melos/direct/packs/electronic.ts`, `services/melos/direct/packs/hiphop.ts`, `services/melos/direct/packs/jazz.ts`, `services/melos/direct/packs/cinematic.ts`, `services/melos/direct/packs/classical.ts`, `tests/choraDirectPacks.test.ts`, `package.json`, `docs/chora/GEMINI_HANDBACK.md`
Verified:
- Added 40 deeper style packs across all 5 families (12 electronic, 8 hip-hop, 6 jazz including Afro-Cuban clave direction, 7 cinematic, 7 classical including 3/4 waltz), bringing `STYLE_PACKS` to 75 total packs.
- Ran `npm run test:direct` -> 14/14 passed (all existing pack selections, brief rules, and Session Band chart checks preserved).
- Ran `npm run test:direct-packs` -> 6/6 passed (every new pack selected by its tags and every progression parsed by `parseChord` / `parseChart` across all 12 keys).
Not verified:
- Blind ear-level audio rendering across all 40 new packs (no local audio generation batches run on this laptop).
Requests for Claude:
- Optional cleanup in `services/melos/direct/styleKnowledge.ts`: a few core packs currently list subgenre names inside their `match` regexes (`amapiano|afro house` in `edm-deep-house`, `psytrance|psy[- ]?trance|goa` in `edm-trance`, `jungle|neurofunk` in `edm-dnb`, `idm` in `edm-ambient`, `smooth jazz` in `jazz-fusion`, `string quartet` in `classical-era`, `nocturne|waltz` in `classical-romantic`). Because core packs precede `EXTRA_PACKS` in `STYLE_PACKS`, a single-word exact tie (e.g. bare `"amapiano"` with no second tag) breaks in favour of the earlier core pack unless those subgenre tokens are removed from the core packs (keep `liquid` in `edm-dnb` if `'drum and bass, liquid'` in `tests/choraDirect.test.ts` should still pick `edm-dnb`).


## G3 Audio to MIDI: chords and stems (2026-11-13)
Changed: `services/melos/transcribe/chordsFromAudio.ts`, `services/melos/transcribe/stemTranscribe.ts`, `services/melos/transcribe/index.ts`, `tests/choraTranscribe.test.ts`, `package.json`, `docs/chora/GEMINI_HANDBACK.md`
Verified:
- Implemented `recognizeChordsFromAudio` (`chordsFromAudio.ts`): reuses `services/musicIntel/dsp.ts` (`measureAudio`, `estimateKey`, `fft`) and `services/melos/beats/{tempoMap,songKey}.ts` (`songTime`, `docKey`, `prefersFlats`), extracts parabolic peak-picked chroma per beat, matches 12 roots × 7 qualities (`major`, `minor`, `7`, `maj7`, `m7`, `dim`, `sus4`), smooths over the beat grid via Viterbi, and emits one `parseChord`-valid chord symbol per bar.
- Implemented `transcribeSeparatedStems` (`stemTranscribe.ts`): routes `drums` -> `services/drumTranscription.ts` (`transcribeDrumsFromBuffer`), `vocals` -> `services/melos/beats/voice/pitchTrack.ts` (`trackBuffer` + `eventsToNotes`), `bass` -> `pitchTrack.ts` (`yin` + `NoteSegmenter` configured for 30–360 Hz fundamentals), and `other` -> `services/basicPitchBackend.ts` (`transcribeWithBasicPitch`), converting times via `songTime` / `TempoMap` and `snapGrid` without `60 / bpm`.
- Inspected `services/demucsClient.ts` and recorded what verifying it requires (`DEMUCS_VERIFICATION_REPORT`): (1) vendoring `/models/demucs/htdemucs.onnx` (~90 MB, MIT `facebookresearch/demucs`) and `/models/demucs/ort/*.wasm` into `public/models/demucs/`; (2) confirming the ONNX export embeds real-valued STFT/iSTFT ops matching input `[1, 2, 343980]` (7.8 s @ 44.1 kHz stereo) and output `[1, 4, 2, 343980]` in `['drums', 'bass', 'other', 'vocals']` order; (3) closing `AudioContext` on decode error in `decodeStereo44k` and benchmarking WebGPU/WASM peak memory (~600–900 MB); (4) testing `invokeNativeStemSeparation` returned local file URLs under WebView2 CORS.
- Ran `npm run test:transcribe` -> 3/3 passed on synthesised progressions (`C | Am | F | G7`, `Cmaj7 | Dm7 | Bdim | Gsus4`), single-beat chromatic glitch smoothing + flat spelling (`F | Bbmaj7`), and 4-stem routing with a stepped `TempoMap`.
Not verified:
- Browser WebAudio/WebGL execution of `transcribeWithBasicPitch` against `public/models/basic-pitch/model.json` on real polyphonic stems (tested via injected `basicPitchRunner` fixture in headless Node; headless Node reports `status: 'unavailable'` honestly rather than substituting monophonic/DSP notes under Basic Pitch's name).
- `services/demucsClient.ts` stem separation itself (model weights not in repository; see blockers above).
Requests for Claude:
- None.


## G4 Cloud writer lane for the brief (2026-11-13)
Changed: `routes/choraDirect.ts`, `server.ts`, `tests/choraDirectWrite.test.ts`, `package.json`, `docs/chora/GEMINI_HANDBACK.md`
Verified:
- Created `routes/choraDirect.ts` (`createChoraDirectRouter`) and mounted it at `/api/chora/direct` (`POST /api/chora/direct/write`, `GET /api/chora/direct/ai-info`) in `server.ts` right beside `createMusicLabRouter` (also wired `SOULX_SINGER_EVALUATION_PERMISSION_REF` into `createMusicLabRouter`'s `evaluationPermission` callback).
- Enforces `cloudConsent === true` (returns HTTP `428` with `code: 'CLOUD_CONSENT_REQUIRED'` otherwise), calls `services/ai/geminiLane.ts` (`createGeminiLane` / `laneModel('CHORA_DIRECT_MODEL')`), builds the user prompt strictly from `briefGrounding(brief, { chair, sectionId })` plus the council's `bar beat length pitch` instructions without inventing a second grounding, and validates/re-serialises all returned note lines through `parseNoteLines` and `toLines` in `services/melos/beats/council/noteLines.ts`.
- Ran `npm run test:direct-write` -> 3/3 passed against a local HTTP server with an injected stub `LaneFn` (verifying `428` without `cloudConsent: true`, verbatim `briefGrounding` prompt construction, out-of-region/prose filtering via `parseNoteLines`, 3/4 waltz meter bar validation, and `422` when zero valid note lines are returned).
Not verified:
- Live Gemini API calls against `POST /api/chora/direct/write` (no cloud model traffic run without explicit user consent per house rules; tested with stubbed `LaneFn`).
Requests for Claude:
- None (`POST /api/chora/direct/write` accepts either `{ brief: SongBrief, chair, section, bars, cloudConsent: true }` or pre-rendered `{ grounding: string, chair, section, bars, cloudConsent: true }` and returns both `notes: ComposedNote[]` and `lines: string[]` / `text: string` in `bar beat length pitch` format).


## G5 Evaluation suite (2026-11-13)
Changed: `tests/fixtures/directPrompts.json`, `scripts/evalChoraDirect.ts`, `tests/evalChoraDirect.test.ts`, `package.json`, `docs/chora/GEMINI_HANDBACK.md`
Verified:
- Created `tests/fixtures/directPrompts.json` with 3 prompts per style pack (`plain`, `lyrics`, `marks`) across all 78 packs in `STYLE_PACKS` (`234` total prompts), each recording expected `packId`, `tempoRange`, and `form`.
- Created `scripts/evalChoraDirect.ts`:
  - Mode 1 (`npm run eval:direct`, no audio): compiles all 234 fixtures via `compileSongBrief(parseSongPrompt(...))`, checks `packId`, `tempoRange`, `form`, and lyrics/marks invariants, prints a formatted summary table, and exits non-zero on failure (`234/234` passed across 78 style packs).
  - Mode 2 (`npx tsx scripts/evalChoraDirect.ts --wav-dir <folder>`): decodes PCM/float RIFF/WAVE files in pure TypeScript, runs `measureAudio` from `services/musicIntel/dsp.ts`, and compares measured tempo, key (exact/relative/tonic), and BS.1770 integrated loudness (`integratedLufs`) against the compiled `SongBrief` (`bpm`, `keyName`, `pack.mix.lufs`).
- Ran `npm run test:eval-direct` -> 2/2 passed (including WAV measurement against a synthesised 120 BPM C-major stereo WAV).
Not verified:
- Mode 2 (`--wav-dir`) against full-length ACE-Step / HeartMuLa / SoulX-Singer rendered WAV corpora (no local model rendering batches run on this machine per house rules; tested on synthesised PCM WAV fixtures).
Requests for Claude:
- None.


## Chora Heritage Simulation Instruments & Synthesizer Flagship Upgrade (2026-11-13)
Changed:
- **Heritage Physics & Deep Solvers**: `services/melos/instruments/physics/heritageAcoustics.ts` (new), `services/melos/instruments/soma/deep/deepModes.ts`, `services/melos/instruments/tonos/deep/deepBody.ts`, `services/melos/instruments/tonos/deep/tonosDeep.ts`
- **Rust/WASM DSP Core (`ABI_VERSION = 20`)**: `rust/plajah-audio/src/{params,lfo,lib,engine,filter,shaper,osc,aura,modal,voice,soma,tonos,lyra}.rs`, `services/melos/beats/engine/dsp/plajah_audio.wasm`
- **Host, Motion & NoteFX Engine**: `services/melos/beats/engine/InstrumentHost.ts`, `services/melos/beats/engine/instrumentProcessor.worklet.js`, `services/melos/beats/engine/BeatsEngine.ts`, `services/melos/beats/noteFx.ts`, `services/melos/beats/render.ts`, `services/melos/melosWasmSongEngine.ts`, `services/melos/motion.ts`
- **Instrument Params, Patches & 10 Expanded Preset Banks (Zero Removals)**: `services/melos/instruments/onda/{params,patch,presets}.ts`, `services/melos/instruments/aura/{params,patch,presets}.ts`, `services/melos/instruments/bajo/{params,patch,presets}.ts`, `services/melos/instruments/vela/{patch,presets,suite}.ts`, `services/melos/instruments/kera/{zones,persist}.ts`, `services/melos/instruments/soma/{params,patch,presets}.ts`, `services/melos/instruments/tonos/{params,presets}.ts`, `services/melos/instruments/lyra/{params,presets}.ts`
- **Realtime Simulation & Synthesizer UI Components**: `components/melos/beats/instrument/{SomaPanel,TonosPanel,LyraPanel,LyraBandSeat,OndaEditor,MotionPanel,AuraPanel,AuraEditor,BajoEditor,VelaPanel,VelaEditor,PartialDisplay,KeraPanel,KeraEditor}.tsx`
- **Tests**: `tests/heritageAndSynthAudit.test.ts` (new), `tests/melosAura.test.ts`, `tests/melosSoma.test.ts`, `tests/tonosInstrument.test.ts`, `docs/chora/GEMINI_HANDBACK.md`

Verified:
- **Heritage Physics & CAD/ODE/Circuit Integration (`heritageAcoustics.ts`)**:
  - Built 3D-CT heritage tonewood (`cremonese_spruce`, `bosnian_maple`, `torres_cedar`, `indian_tun`, `aged_gourd`, `kiri_paulownia`, `lenke_hardwood`) & animal hide (`mylar`, `calfskin`, `goatskin`, `cowhide`, `fishskin`) models with Tai/Stoel-Borman hemicellulose hydrolysis & mineral ground aging (`ageTonewood`), Stradivari 1715 "Titian" / Guarneri 1734 "Il Cannone" 3D-CT graduation maps (`evaluateCtPlateThicknessMm`), and orthotropic Kirchhoff-Love + Bridge-Hill admittance eigen-solver (`solveOrthotropicPlateModes`).
  - Integrated Plajah's Dormand-Prince 5(4) / Rosenbrock 2(3) stiff ODE solver (`services/bio/ode.ts`) for Weinreich (1977) 2D string polarization (`simulateWeinreichPolarization`) and Hunt-Crossley (1975) nonlinear viscoelastic snare/jawari contact (`simulateHuntCrossleyRattle`), plus complex MNA RLC/eddy-current/passive tone-stack Bode transfer (`evaluatePickupBodeCurve`) coupled to `fretPosition` (`services/elec/guitar.ts`).
- **Rust `plajah-audio` Core (`ABI_VERSION = 20`)**:
  - **SOMA (`soma.rs`)**: C.V. Raman *syahi*/*karanai* concentric & eccentric paste harmonic loading (`1:2:3:4:5` convergence via `SM_SYAHI_LOAD`), exact $j_{mn}^4$ plate-bending dispersion, dorsal-spine & lacing doublet splitting (`SM_CRAFT_ASYMMETRY`), Hunt-Crossley snare/buzz contact ODE, hand-adzed goblet bore micro-turbulence allpass, aged hide viscoelastic damping (`SM_HERITAGE_AGE`), and Igbo Udu / Ghatam hand-aperture occlusion (`SM_APERTURE_HAND`).
  - **TONOS (`tonos.rs`)**: Weinreich $2\times 2$ coupled vertical/horizontal bridge admittance (two-stage prompt-to-aftersound bloom), longitudinal phantom partial resonators driven by $(v^+)^2$, 4-point cubic Lagrange sympathetic *taraf* waveguide strings with dispersion allpass & bridge feedback, round-robin `TONOS_DEEP_VARIANTS`, and `TN_HERITAGE_AGE` / `TN_CRAFT_ASYMMETRY`.
  - **LYRA (`lyra.rs`)**: Coupled trichord/bicord unison courses with bridge energy exchange, 12-pitch-class sympathetic harp/open-string/duplex resonator (`LY_SYMPATHETIC`), hysteretic felt hammer + longitudinal phantom partials, Smith-Woodhouse thermal rosin bow friction, multi-cell *cuivré* brass shockwave steepening, and `LY_HERITAGE_AGE` / `LY_CRAFT_CHARACTER`.
  - **Synthesizer DSP & Dead-Control Audit**: 4-stage nonlinear transistor `Ladder` (`filter.rs`), OTA-saturated `Svf`, 1st-order $\text{ADAA}_1$ waveshaper (`shaper.rs`), subsample PolyBLAMP hard sync (`osc.rs`), MN3009 BBD dynamic clock anti-aliasing & stateful tape hysteresis (`aura.rs`), per-voice component tolerance matrix, custom 64-point LFO breakpoint upload (`pa_set_lfo_custom`) + `L_PER_VOICE`, wired `O_PAN` (`102/202/302`), `F_MIX` (`508/608`), all 16 previously unmodulated ONDA/AURA targets, and live `ModMatrix` + MPE + pitch bend inside VELA `render_modal` (`voice.rs`).
- **UI Fixes, Realtime 60 fps Physical Simulation Canvases & Additive Presets**:
  - Built live 60 fps physical visualizers in `SomaPanel.tsx`, `TonosPanel.tsx`, and `LyraPanel.tsx` driven by real audio waveform/FFT analysis (`inst.readWaveform` / `inst.readSpectrum`) and physical state.
  - Fixed wavetable loading & VA/SVF controls in `OndaEditor.tsx`, interactive step/curve/ADSR/random Motion editors & non-clobbering `applyCompiledMotions` in `MotionPanel.tsx` / `motion.ts`, `TRAITS[6]` & LFO `3..5` Drift wiring in `VelaPanel`/`VelaEditor`/`PartialDisplay`/`melosWasmSongEngine`, discrete `DELAY_DIVS` + VCO 3 + live 960 step LEDs + `'octave'`/`'seq'` arp fixes in AURA, auto-enabled `Osc B` + wavetable selectors in `BajoEditor.tsx`, `'pluck'` seat in `LyraBandSeat.tsx`, and `KeraVoiceState` persistence + LFO 1 rate knob + `.sfz` file loading in KERA.
  - Added 116 new presets across all 10 banks with zero removals: `ONDA` (`21 -> 37`), `AURA` (`56 -> 70`), `BAJO` (`16 -> 28`), `VELA` (`11 -> 21`), `CANTUS` (`5 -> 9`), `ISON` (`4 -> 8`), `PNEUMA` (`3 -> 7`), `SOMA` (`36 -> 54`), `TONOS` (`24 -> 38`), `LYRA` (`44 -> 60`).
- **Automated Test Suites & Typecheck**:
  - `npm run test:dsp` -> `49/49` passed (`ABI_VERSION = 20`)
  - `npm run test:lyra` -> TS `6/6` + Rust `13/13` passed
  - `npm run test:tonos` -> TS `9/9` + Rust `11/11` passed
  - `npm run test:band` -> `18/18` passed
  - `npm run test:melostime` -> `178/178` passed
  - `npx tsx --test tests/heritageAndSynthAudit.test.ts tests/melosSoma.test.ts tests/melosAura.test.ts tests/velaSuite.test.ts tests/velaPlayer.test.ts tests/melosInstruments.test.ts tests/melosKera.test.ts tests/somaHandMap.test.ts` -> `82/82` passed
  - Scoped `tsc --noEmit` across all 49 modified/created TS & TSX files -> `0` errors (`exit code 0`).
  - Checked `git status`: zero edits to `services/melos/direct/*`, `tests/choraDirect.test.ts`, `arco.rs`, `cornu.rs`, or `aulos.rs`; no `git push` performed.

Not verified:
- Live browser WebAudio + human ear critical listening / gain-staging pass across all 322 total presets and interactive 60 fps canvas ergonomics on physical MIDI/MPE hardware (all DSP stability, spectral/harmonic laws, modulation routing, preset serialization, and TypeScript contracts were verified headlessly in Node + WASM + Rust).

Requests for Claude:
- None.


## Chora 3D CAD Instruments, GPU/Memory Efficiency, TONOS Ring/Runaway Fix & All-Instrument Session Band (2026-11-13)
Changed:
- **TONOS DSP & Audition Stuck-Note Fixes**: `rust/plajah-audio/.cargo/config.toml` (`+simd128`), `rust/plajah-audio/src/{tonos.rs, engine.rs}`, `services/melos/beats/engine/dsp/plajah_audio.wasm`, `components/melos/beats/instrument/useInstrumentKeyboard.ts`, `components/melos/beats/instrument/{TonosPanel,LyraPanel}.tsx`
- **GPU/Worker/Memory & Canvas Optimization**: `services/melos/instruments/soma/deep/{deepUtil.ts, gpuModal.ts, deepWorker.ts, deepModes.ts, somaDeep.ts}`, `services/melos/instruments/tonos/deep/{deepBody.ts, tonosDeep.ts, tonosDeepWorker.ts}`, `services/melos/beats/engine/hitCache.ts`, `components/melos/beats/instrument/{TonosPanel,LyraPanel,SomaPanel,AuraPanel}.tsx`
- **Parametric 3D CAD Instrument Models & Interactive Viewports**: `services/melos/instruments/cad3d/{cadUtils.ts, tonosCadModel.ts, somaCadModel.ts, lyraCadModel.ts, index.ts}` (new), `components/melos/beats/instrument/3d/Instrument3DViewport.tsx` (new), `components/melos/beats/instrument/{TonosPanel,LyraPanel,SomaPanel}.tsx`
- **All-Instrument Session Band Wiring**: `services/melos/instruments/soma/drumKnowledge.ts` (all 54 SOMA presets mapped), `services/melos/beats/band/lore.ts`, `services/melos/beats/band/character/sheets.ts`, `services/melos/beats/band/live/{observations.ts, lineAudio.ts}`, `services/melos/beats/engine/BeatsEngine.ts`, `components/melos/beats/instrument/{InstrumentBandSeat.tsx, InstrumentWindow.tsx, TonosPanel.tsx, BajoPanel.tsx, VelaPanel.tsx, KeraPanel.tsx, InstrumentPanel.tsx, AuraPanel.tsx}`, `components/melos/beats/machine/MachineView.tsx`
- **Tests & Docs**: `tests/cad3dInstruments.test.ts` (new), `docs/chora/GEMINI_HANDBACK.md`

Verified:
- **TONOS Metallic Ring, Runaway Tail & Stuck Notes**:
  - Eliminated longitudinal feedback runaway and metallic sympathetic-bridge ringing in `tonos.rs`/`engine.rs` and rebuilt `plajah_audio.wasm` with `+simd128` via `npm run audio:build`.
  - Replaced boolean audition note tracking with an async `held` `Map` + `releaseAll` on unmount/blur/preset switch and pointer capture release (`onLostPointerCapture`) in `useInstrumentKeyboard.ts`, `TonosPanel.tsx`, and `LyraPanel.tsx`, and fixed pre-existing `!clip.loop` property check in `useInstrumentKeyboard.ts`.
- **GPU, Worker, Memory & Canvas Refinements**:
  - Extracted `deepUtil.ts` (`acquireF64Scratch`, `acquireF32Scratch`, `lruSet`/`lruTouch`, cached radix-2 Cooley-Tukey twiddles, `realPairPowerSpecsInto`, `trimSilenceTail`, `bucketByFrames`) shared across `gpuModal.ts`, `deepWorker.ts`, `deepModes.ts`, `somaDeep.ts`, `hitCache.ts`, `tonosDeep.ts`, `tonosDeepWorker.ts`, and `deepBody.ts`.
  - Added offscreen background canvas caching, pre-allocated frequency analysis buffers, and 120 ms idle-sleep + `wakeSimRef` wakeups in `TonosPanel.tsx`, `LyraPanel.tsx`, `SomaPanel.tsx`, and `AuraPanel.tsx`.
- **Parametric 3D CAD Instrument Simulation (`TONOS`, `SOMA`, `LYRA`)**:
  - Built 3D CAD geometry builders using Plajah's CAD kernel (`cad/model.ts`, `cad/mesh.ts`, `mech/geometry.ts`, `cad/scene.ts`) that dynamically switch morphology across presets and reflect heritage aging, asymmetry, pickups, mutes, strings, membranes, wheels, and bows.
  - Mounted `<Instrument3DViewport />` in `TonosPanel.tsx`, `LyraPanel.tsx`, and `SomaPanel.tsx` with `liveBus.on` reactivity (`SomaPanel.tsx`) and `2D Physics` fallback toggle.
- **Session Band Musicians Wired Across All Panels**:
  - Completed `SOMA_PRESET_DRUM` (`54/54` presets), expanded `lore.ts` (`world-lutes-and-harps`, `world-bowed-fiddles`, `world-zithers-dulcimers`, `sampler`, `spectral-ensemble`), populated `>= 3` demos across all 13 `CHARACTER_SHEETS`, added `KitLens`, and wired `<InstrumentBandSeat />` into `TonosPanel` (Amara/Theo/Ingrid/Priya/Rosa), `BajoPanel` (Dwayne), `VelaPanel` (`vela`/`cantus`/`ison`/`pneuma` -> Elena/Ingrid/Felix), `KeraPanel` (Elena), `InstrumentPanel` (`ONDA` -> Nova), `AuraPanel` (Hez/Nova), and `MachineView` (Marcus).
- **Checks Executed After Final Code Edits**:
  - Scoped `npx tsc --noEmit` across all 34 touched TS/TSX files + `hitCache.ts` -> `0` errors (`exit code 0`).
  - `npx tsx --test tests/cad3dInstruments.test.ts tests/bandLive.test.ts tests/sessionBand.test.ts tests/tonosInstrument.test.ts tests/tonosDeep.test.ts tests/lyraInstrument.test.ts tests/melosSoma.test.ts` -> `58/58` passed (`0` failed, `0` skipped), including all 52 TONOS CAD models, all 54 SOMA CAD + `SOMA_PRESET_DRUM` mappings, all 11 LYRA models, `deepUtil`, `CHARACTER_SHEETS` (`13/13`), `lore.ts`, `PANEL_SEAT_INTROS`, `LYRA_SEAT_INTROS`, and `KitLens`.
  - Earlier in same verification pass (prior to final TS-only edits in `cadUtils.ts`/`SomaPanel.tsx`/`MachineView.tsx`/`useInstrumentKeyboard.ts`): `cargo test --manifest-path rust\plajah-gpu-dsp\Cargo.toml` -> `6/6` passed (`2` unit + `4` `gpu_match`), `npm run test:tonos` -> Rust `13/13` passed (`3` pre-existing ignored), `npm run test:lyra` -> Rust `12/12` passed (`4` pre-existing ignored), `npm run test:dsp` -> `49/49` passed, `npm run test:cad` -> `41/41` passed, `tests/melosTimeAxis.test.ts` -> passed as part of `35/35` combined batch.
  - Dev server smoke check: `GET http://localhost:3000/?view=chora-studio` returned `HTTP 200` (`13186` bytes).
  - Checked `git status --short` against forbidden files (`services/melos/direct`, `tests/choraDirect.test.ts`, `arco.rs`, `cornu.rs`, `aulos.rs`) -> clean (`0` changes).

Not verified:
- Interactive real-browser WebGL rendering visual inspection of `<Instrument3DViewport />`, live WebGPU shader execution on browser canvas, and live ear-level audio listening across all 52 TONOS presets and instrument panels (local Vite dev server returned HTTP 200 and unit/WASM/GPU-Rust tests passed headlessly).
- Full-repo unfiltered `npx tsc --noEmit` (V8 hit the 4 GB heap ceiling during full-monorepo check; scoped `tsc --noEmit` verified all 34 touched files with `0` errors).

Requests for Claude:
- None.


## TONOS Per-Instrument Acoustic Differentiation & Sub-Preset System (2026-11-13)
Changed:
- **TONOS DSP Differentiation (`rust/plajah-audio/src/tonos.rs`, `services/melos/beats/engine/dsp/plajah_audio.wasm`)**: Added the `Voicing` table across all 52 TONOS instruments (`v_modes[0..2]` tuned 3-band cavity/plate/skin formants, per-instrument `lpf_hz`, direct bridge bleed factor `direct`, `damp_mul`, `body_gain`, `slap_hz`, multi-course `rake_ms` stagger, and `pick_tone`), broadened `build_body` resonance bandwidths, shaped contact sample widths (`EX_FINGER`/`EX_NAIL`/`EX_PLECTRUM`/`EX_BACHI`), added bridge pick-chirp & body slap impulses, balanced bridge radiation (`(pl - pl_prev) * norm_d * 0.94 + pl * 0.05` + `form * 0.84`), and added `tonos_instruments_and_subpresets_are_spectrally_distinct` unit test.
- **208 Sub-Presets Across All 52 Instruments (`services/melos/instruments/tonos/presets.ts`)**: Expanded `TONOS_PRESETS` from 81 entries to 208 entries so every instrument (`0..51`) has 4 distinct, playable sub-presets while preserving all existing preset IDs; exported `tonosPresetsForInstrument` and `tonosSubPresetLabel`.
- **Sub-Preset Selector UI (`components/melos/beats/instrument/TonosPanel.tsx`)**: Added an interactive `{inst.name} Sub-Presets` pill strip directly under the instrument buttons showing per-instrument sub-preset labels (`tonosSubPresetLabel`), active highlight, sub-preset description, and kept the synced dropdown selector (`Sub-Preset Select`) and `<Instrument3DViewport />` (`cadData`) aligned.
- **Tests (`tests/tonosInstrument.test.ts`, `docs/chora/GEMINI_HANDBACK.md`)**: Added sub-preset coverage and uniqueness/contrast validation across all 52 instruments.

Verified:
- `cargo test --release --lib tonos -- --nocapture` -> `14 passed; 0 failed; 3 ignored` (including `tonos_jawari_brightens_and_sustains_the_buzz`, `tonos_instruments_and_subpresets_are_spectrally_distinct`, `tonos_deep_body_replays_the_recorded_string`, `tonos_deep_recorder_matches_the_live_voice`, `tonos_no_metallic_ring_or_runaway_tail`, `tonos_in_tune`).
- `cargo test --release --lib tonos_levels -- --ignored --nocapture` -> `1 passed; 0 failed` (`rms` `0.0107`–`0.0948`, `peak` `0.050`–`0.599` across all 52 instruments).
- `npm run audio:build` -> `plajah_audio.wasm` built cleanly (`405.1 KB`, `sha256:90ca12db297a`).
- `npm run test:dsp` -> `49/49` passed (`ABI_VERSION = 20`).
- `node node_modules/tsx/dist/cli.mjs --test tests/tonosInstrument.test.ts tests/tonosDeep.test.ts tests/cad3dInstruments.test.ts tests/melosInstruments.test.ts tests/heritageAndSynthAudit.test.ts` -> `47/47` passed (`totalPresets = 208`, `minSubPresets = 4`, `maxSubPresets = 4`; deep-body WASM calibration and sub-preset contrast verified).
- Scoped `node node_modules/typescript/bin/tsc --noEmit ... services/melos/instruments/tonos/presets.ts components/melos/beats/instrument/TonosPanel.tsx tests/tonosInstrument.test.ts` -> `0` errors (`exit code 0`).
- Dev server smoke check: `GET http://localhost:3000/?view=chora-studio` returned `HTTP 200`.

Not verified:
- Interactive real-browser listening pass and visual WebGL inspection across all 208 TONOS sub-presets (unit, WASM DSP, deep-body calibration, and CAD geometry checks ran headlessly in Rust + Node).
- Full-monorepo unfiltered `tsc --noEmit` (V8 exceeds 8 GB heap on full repo; scoped `tsconfig`-matched `tsc` passed cleanly on all touched TS/TSX files).
- Bare `npm run test:tonos` wrapper failed in this shell because `tsx` is not in the default non-npx PATH; running the exact same test targets via `node node_modules/tsx/dist/cli.mjs --test ...` plus `cargo test --release --lib tonos` passed completely.

Requests for Claude:
- None.


---

## Follow-Up Assignment — Sub-Presets & Activated Virtual Musicians (Verified 2026-11-13)

### Track 1 — All 10 Chora Instruments: Timbral Differentiation & Per-Instrument Sub-Presets
- All 10 Chora instruments (`TONOS`, `LYRA`, `SOMA`, `VELA`, `CANTUS`, `ISON`, `PNEUMA`, `BAJO`, `AURA`, `ONDA`) have distinct preset voices and interactive panel sub-preset pill strips.
- Added/updated verification in `tests/tonosInstrument.test.ts`, `tests/melosSoma.test.ts`, `tests/melosAura.test.ts`, `tests/lyraInstrument.test.ts`, `tests/velaSuite.test.ts`, `tests/heritageAndSynthAudit.test.ts`, and `tests/cad3dInstruments.test.ts`.

### Track 2 — Activated Virtual Musicians (Real-Time Jam, Record Into Song, Audio Ear, Story+Music Research)
- `services/melos/beats/band/studioContext.ts`: summarizes active project BPM, key, time signature, chord chart/progression, tracks, active instrument/preset, and lyrics (`summarizeStudioContext`), and bridges live doc mutations (`registerStudioDocMutator`, `mutateStudioDoc`) plus studied reference broadcasts (`setLatestStudiedReference`, `getLatestStudiedReference`, `subscribeStudiedReference`).
- `services/melos/beats/band/audioEar.ts`: offline-testable PCM analyzer (`analyzeAudioBufferToReference`) extracting BPM, key, chords, melodic contour (`pitchTrack`), and drum/beatbox hits (`beatbox`) from mic humming (`captureMicSnippet`), shared computer/system audio (`captureDeviceAudioSnippet`), current project master mix (`captureProjectMixSnippet`), or uploaded audio files (`studyAudioFile`), and broadcasts `'study'` events on `liveBus` (`publishStudiedReference`).
- `services/melos/beats/band/referenceResearch.ts`: resolves book, movie, song, and style references offline into concrete BPM, key, chords, narrative, and verified Chora preset picks (`researchReferenceOffline`, `researchCreativeReference`), with optional consented cloud escalation to `POST /api/band/research`.
- `services/melos/beats/band/freshTake.ts`: generates scale-locked fresh takes or accompaniments (`composeFreshTake`) across `melody`, `bass`, `comp`, and `percussion`, and commits clips/MEKA pattern steps to the doc (`writeFreshTakeToDoc`).
- `services/melos/beats/band/teacherPrompt.ts` & `services/melos/beats/band/bandMind.ts`: surface `projectSummary`, `referenceSummary`, and `activeInstrument` in both offline answers and cloud prompts.
- `services/melos/beats/band/live/events.ts`: added `'study'` event variant carrying `instrument`, optional `trackId`, `source`, `bpm`, `key`, `chords`, `summary`, and `at`.
- `server.ts` & `services/appCheckServer.ts`: extended `POST /api/band/teach` with studio/reference/instrument context fields and added `POST /api/band/research` strictly gated by `cloudConsent === true` (HTTP `428` otherwise) and included in `APPCHECK_STRICT_PREFIXES`.
- UI & Seats: added `components/melos/beats/band/live/MusicianStageControls.tsx` and wired live jam/record/hear/research controls, voice mic input, and studio mutator binding across `components/melos/beats/instrument/{InstrumentBandSeat,LyraBandSeat,SomaDrumStory}.tsx`, `components/melos/beats/band/{SessionBandConsole.tsx,live/useLiveCharacter.ts}`, and `components/melos/beats/BeatsRoom.tsx`.

### Verification After Final Edits
- **11 Chora Node test suites** (`node ./node_modules/tsx/dist/cli.mjs --test tests/musicianMindAndEar.test.ts tests/bandLive.test.ts tests/sessionBand.test.ts tests/lyraInstrument.test.ts tests/velaSuite.test.ts tests/tonosInstrument.test.ts tests/melosSoma.test.ts tests/melosAura.test.ts tests/heritageAndSynthAudit.test.ts tests/cad3dInstruments.test.ts tests/choraDirect.test.ts`): **103 passed, 0 failed, 0 skipped** (`tests/musicianMindAndEar.test.ts`: 7/7 passed).
- **WASM DSP suite** (`npm run test:dsp`): **53 passed, 0 failed, 0 skipped**.
- **Rust DSP tests** (`cargo test --release --manifest-path rust/plajah-audio/Cargo.toml lyra` and `tonos`): **12 passed / 4 ignored (`lyra`)** and **14 passed / 3 ignored (`tonos`)**, 0 failed (no Rust files edited afterward).
- **Scoped strict TypeScript check**: **0 errors** across all new/touched Track 2 files plus `SomaPanel.tsx`, `keysLens.ts`, `observations.ts`, `director.ts`, and `server.ts` lines 7250–7309 (pre-existing repo-wide `--strict` errors remain outside Chora / in `sheets.ts` and unrelated `server.ts` routes; `tsconfig.json` does not enable `strict`).
- **Forbidden files check**: `git diff --name-only` across `services/melos/direct`, `tests/choraDirect.test.ts`, and `rust/plajah-audio/src/{arco,cornu,aulos}.rs` is empty.
- **Dev server**: `http://localhost:3000` returned HTTP `200`.

### Not Tested Live in Browser / Cloud
- Interactive browser capture (`getUserMedia` mic humming/speech recognition, `getDisplayMedia` system audio capture, real-time WebAudio worklet playback/recording in UI) and live Gemini cloud `/api/band/teach` & `/api/band/research` API round-trips require manual UI session verification with cloud consent granted.

---

## Follow-Up Fix — Hardware MIDI & Instrument Track Routing (Verified 2026-11-13)

### Root Causes Resolved
1. **Concurrent `ensureInstrument` drops (`services/melos/beats/engine/instrumentLoader.ts`, `BeatsEngine.ts`)**: `ensureInstrument` previously tracked `instrumentLoading` with a `Set<string>` and returned `null` while loading, dropping chords, CCs, and concurrent preloads; replaced with `InstrumentLoader` deduplicating in-flight promises and added `prepareUnmutedTracks` / `BeatsEngine.prepareInstruments()`.
2. **Async `noteOn` / sync `noteOff` race & mismatched track off (`components/melos/beats/BeatsRoom.tsx`)**: Added token-guarded `midiHeldTracks` (`Map<number, { track, token }>`) so loaded tracks fire `instrumentNoteOn` synchronously (`this.resume()` inside `BeatsEngine.instrumentNoteOn`), unloaded tracks cancel safely on early key-up, and `noteOff` + recording commit target the exact track where the note started (including pad-owned pitch-roll recording when an instrument window is open).
3. **Open instrument panels & Timeline `36..51` fallback (`services/melos/midiRouting.ts`, `BeatsRoom.tsx`)**: Added pure `resolveMidiRouting` prioritizing `openTrack` (`openInstrumentId`) ahead of `padTrack` and `armedTrack` for hardware MIDI, QWERTY keyboard (`useInstrumentKeyboard`), pitch bend, mod wheel, sustain, and macros, and keeping `instrumentArmed: true` in `timeline` view whenever un-owned Timeline instrument tracks exist so notes `36..51` reach instruments instead of diverting into drum pads before `autoArm()` fires.
4. **Cold-start transport & MIDI file import (`BeatsEngine.ts`, `BeatsRoom.tsx`, `TimelineView.tsx`)**: `BeatsEngine.init()` now calls `syncInstruments()`, all Play / Record / `queuePattern` / `queuePatternSet` entry points await `prepareInstruments()`, Timeline Record starts `'song'` mode from `songStartBeats` (using live `transportActionsRef` for hardware transport CCs and matching mobile `onToggleRecord`), and Timeline `.mid` import calls `BeatsEngine.get().syncInstruments()`.

### Verification After Final Edits
- **12 Chora Node test suites** (`node ./node_modules/tsx/dist/cli.mjs --test tests/midiInstrumentRouting.test.ts tests/musicianMindAndEar.test.ts tests/bandLive.test.ts tests/sessionBand.test.ts tests/lyraInstrument.test.ts tests/velaSuite.test.ts tests/tonosInstrument.test.ts tests/melosSoma.test.ts tests/melosAura.test.ts tests/heritageAndSynthAudit.test.ts tests/cad3dInstruments.test.ts tests/choraDirect.test.ts`): **111 passed, 0 failed, 0 skipped** (`tests/midiInstrumentRouting.test.ts`: 8/8 passed).
- **WASM DSP suite** (`npm run test:dsp`, run before the final TS annotation fix in `midiRouting.ts` & `tests/midiInstrumentRouting.test.ts`; Rust/WASM untouched): **53 passed, 0 failed, 0 skipped**.
- **Scoped strict TypeScript check**: **0 errors** across `services/melos/midiRouting.ts`, `services/melos/beats/engine/instrumentLoader.ts`, `services/melos/beats/engine/BeatsEngine.ts`, `components/melos/beats/BeatsRoom.tsx`, `components/melos/beats/timeline/TimelineView.tsx`, `components/melos/beats/instrument/useInstrumentKeyboard.ts`, and `tests/midiInstrumentRouting.test.ts`.
- **Forbidden files check**: `git diff --name-only` across `services/melos/direct`, `tests/choraDirect.test.ts`, and `rust/plajah-audio/src/{arco,cornu,aulos}.rs` is empty.

### Not Tested Live in Browser / Hardware
- Physical WebMIDI controller input (`navigator.requestMIDIAccess`), live AudioWorklet note/CC playback, and Timeline MIDI recording against `http://localhost:3000` require hands-on browser + hardware verification.


## Phase 5 Headless Project & Brief Renderer + Local Direct Routes (2026-11-13)
Changed: `services/melos/render/headlessProjectRenderer.ts`, `services/melos/render/index.ts`, `routes/choraDirect.ts`, `tests/choraHeadlessRender.test.ts`, `tests/choraDirectRoutes.test.ts`, `package.json`, `docs/chora/GEMINI_HANDBACK.md`
Verified:
- Implemented `renderGrooveHeadless` (`services/melos/render/headlessProjectRenderer.ts`): walks `songTime(doc)` (`TempoMap` / `MeterMap`, never `60 / bpm`), `clipContent.ts` (`noteOccurrences`), and `pattern` drum clips in headless Node.js without browser `OfflineAudioContext`. Supports a zero-dependency pure-TS `'dsp'` backend and an injectable `wasmTrackRenderer` (`'wasm-hybrid'`), flagging partial fallback (`fallbackUsed`) honestly rather than misreporting backends.
- Implemented `renderBriefHeadless` and `buildScoreConditionedAceRequest`: compiles a `SongBrief` into a timed stereo WAV (`16`/`24`-bit PCM), runs `measureAudio` from `services/musicIntel/dsp.ts`, normalizes toward `pack.mix.lufs`, and builds validated ACE-Step `cover` / `lego` `GenerationRequest` payloads (`validateGenerationRequest` compliant).
- Extended `routes/choraDirect.ts` with three local-first, zero-cloud endpoints beside `/write`:
  - `POST /api/chora/direct/compile`: compiles `{ prompt }` or `{ style, lyrics, title }` into `{ parsed, brief, review, ensemblePlan, bandChart, renderRequest, lyricLines, vocalLayer }`.
  - `POST /api/chora/direct/render-preview`: runs `renderBriefHeadless` (clamped `<= 30s`) and returns `wavBase64` + `measured` (`dsp.ts`).
  - `POST /api/chora/direct/transcribe-chords`: accepts `pcmBase64` (`float32le`) or `pcm` sample array + `sampleRate` and runs `recognizeChordsFromAudio`.
- Ran `node node_modules/tsx/dist/cli.mjs --test tests/choraDirectRoutes.test.ts tests/choraHeadlessRender.test.ts tests/choraDirect.test.ts tests/choraDirectPacks.test.ts tests/choraTranscribe.test.ts tests/evalChoraDirect.test.ts` -> **32/32 passed** (`0` failed, in-process Express dispatch for routes + pure-TS tests; `node_modules/.bin/tsx.cmd` is absent in this tree, so invoked via `node_modules/tsx/dist/cli.mjs`).
Not verified:
- Full `plajah_audio.wasm` multi-track rendering through `wasmTrackRenderer` in Node (verified the hook contract and fallback provenance with a mock renderer; no WASM/engine imports in tests per house rule 8).
- End-to-end live ACE-Step `cover` / `lego` server generation from `buildScoreConditionedAceRequest` (no local GPU batch jobs run on this laptop).
Requests for Claude:
- None.


## Phase 3 Vocal Track & Phase 6 ARCO / CORNU / AULOS Orchestra Suite (2026-11-14)
Changed: `services/melos/direct/vocalTimeline.ts`, `components/melos/beats/timeline/VocalTrackPanel.tsx`, `services/melos/instruments/orchestra/{params,presets,patch}.ts`, `components/melos/beats/instrument/OrchestraPanel.tsx`, `services/melos/beats/grooveDoc.ts`, `services/melos/beats/instrumentFactory.ts`, `services/melos/beats/engine/BeatsEngine.ts`, `services/melos/direct/applyBriefToDoc.ts`, `components/melos/beats/timeline/TimelineView.tsx`, `components/melos/beats/BeatsRoom.tsx`, `tests/choraVocalTrack.test.ts`, `tests/choraOrchestraInstruments.test.ts`, `docs/chora/GEMINI_HANDBACK.md`
Verified:
- **Phase 3 (Vocal Track on Timeline)**: Added `vocalLayer?: VocalLayer` on `GrooveDoc` + `'vocal'` on `ArrangeTrack['kind']`; wired `applyBriefToDoc` to populate `doc.vocalLayer = layoutVocal(brief)`; created `vocalTimeline.ts` and `VocalTrackPanel.tsx` (syllables drawn over notes, inline retext, move, split, pitch steps, delivery tags, stale region badges, guide MIDI clip export) mounted via `Vocal` button in `TimelineView.tsx`.
- **Phase 6 (`ARCO`, `CORNU`, `AULOS` + Articulations)**: Added `'arco' | 'cornu' | 'aulos'` to `InstrumentType`, `instrumentFactory.ts`, `BeatsEngine.ts`, and `BeatsRoom.tsx` (`OrchestraPanel`); mirrored Rust `ARCO_BASE` (`2100`), `CORNU_BASE` (`2200`), and `AULOS_BASE` (`2300`) in `services/melos/instruments/orchestra/params.ts`; wired `BeatsEngine.startInstrumentNote` to dispatch `NoteEvent.articulation` into live WASM articulation/mute/bow-pos parameters via `orchestraNoteExpressionParams`.
- `node node_modules/tsx/dist/cli.mjs --test tests/choraVocalTrack.test.ts tests/choraOrchestraInstruments.test.ts tests/choraDirectWire.test.ts tests/choraDirectRoutes.test.ts tests/choraHeadlessRender.test.ts tests/choraDirect.test.ts tests/choraDirectPacks.test.ts tests/choraTranscribe.test.ts tests/evalChoraDirect.test.ts` -> **42/42 passed** (`0` failed).
Not verified:
- Interactive browser UI playback/auditioning of `ARCO`/`CORNU`/`AULOS` and `VocalTrackPanel` against `plajah_audio.wasm` in `npm run dev` (unit tests verify TypeScript dispatch, param IDs, and patch serialization).
Requests for Claude:
- None.

## Phase 2 Chora Direct Studio UI Wiring (2026-11-13)
Changed: `services/melos/direct/applyBriefToDoc.ts`, `components/melos/beats/composer/ChoraDirectPanel.tsx`, `components/melos/beats/composer/GenerationPanel.tsx`, `components/melos/beats/timeline/TimelineView.tsx`, `components/melos/beats/BeatsRoom.tsx`, `tests/choraDirectWire.test.ts`, `package.json`, `docs/chora/GEMINI_HANDBACK.md`
Verified:
- `applyBriefToDoc(doc, brief)` atomically writes `bpm`, clears `tempoMap`, sets `key`, `meter`, `sections`, bar-aligned `lyrics`, `band.genre`/`band.chart`, and `name`; `buildBriefStudioHandoffs(brief)` produces Council grounding, Session Band chart, and Music Lab render request from the same compiled `SongBrief`.
- `ChoraDirectPanel` wired into `TimelineView`'s Create bar (`Direct` button beside `Session Band`), handing off into `CouncilComposerPanel`, `SessionBandConsole`, and `GenerationPanel` (`initialBrief` pre-fills prompt, lyrics, key, bars, and seconds).
- `node node_modules/tsx/dist/cli.mjs --test tests/choraDirectWire.test.ts tests/choraDirectRoutes.test.ts tests/choraHeadlessRender.test.ts tests/choraDirect.test.ts tests/choraDirectPacks.test.ts tests/choraTranscribe.test.ts tests/evalChoraDirect.test.ts` -> **34/34 passed** (`0` failed).
- Scoped `tsc --noEmit` across `ChoraDirectPanel.tsx`, `GenerationPanel.tsx`, `TimelineView.tsx`, `BeatsRoom.tsx`, `applyBriefToDoc.ts`, `routes/choraDirect.ts`, and `headlessProjectRenderer.ts` -> **0 TypeScript errors** in all touched files.
Not verified:
- Interactive browser rendering and click-through of `ChoraDirectPanel` / `GenerationPanel` inside Vite/Electron (`npm run dev`), and git commit on `feat/academia-lessons` (`.git/index.lock: Permission denied` in sandbox).
Requests for Claude:
- None.

## Instrument Realism, MIDI/K1 Focus, Session Band & VOLTA Circuit-Modeled Super-Synth (2026-11-13)
Changed: `rust/plajah-audio/src/{volta,lib,engine,aura}.rs`, `rust/plajah-audio/test/dsp.test.mjs`, `services/melos/instruments/volta/{params,patch,presets,circuitSpec}.ts`, `services/melos/instruments/cad3d/{voltaCadModel,performanceKinematics,cadUtils,lyraCadModel,somaCadModel,tonosCadModel}.ts`, `services/melos/instruments/tonos/presets.ts`, `services/melos/instruments/physics/heritageAcoustics.ts`, `services/melos/{midiMap,midiRouting}.ts`, `services/melos/beats/{focusedParamStore,instrumentFactory}.ts`, `services/melos/beats/engine/instrumentLoader.ts`, `services/elec/designs.ts`, `components/workspace/WorkspaceShell.tsx`, `components/melos/beats/shared/FocusRange.tsx`, `components/melos/beats/instrument/{VoltaPanel,InstrumentWindow,TonosPanel,LyraPanel,SomaPanel,WavetableDisplay}.tsx`, `components/melos/beats/instrument/3d/{Split2D3DWorkspace,Instrument3DViewport}.tsx`, `components/melos/beats/band/SessionBandConsole.tsx`, `components/melos/beats/band/live/{MusicianStageControls,useLiveCharacter}.ts`, `components/melos/beats/timeline/TimelineView.tsx`, `components/melos/beats/BeatsRoom.tsx`, `tests/choraVoltaAndFixes.test.ts`, `docs/chora/GEMINI_HANDBACK.md`
Verified:
- **Which synth models circuitry**: `ONDA` and `AURA` use wavetable / VA synthesis and heuristic DSP effects (3-phase MN3009 BBD chorus/ensemble, 6-stage TPT all-pass phaser, 15 IPS tape hysteresis in `rust/plajah-audio/src/aura.rs`), not electrical nodal simulation. **`VOLTA`** is Chora's first dual-era (`1974` vintage BJT transistor ladder + `2026` Cytomic ZDF SVF) circuit-modeled Super-Synth (`rust/plajah-audio/src/volta.rs`, `ABI_VERSION = 21`, `VOLTA_BASE = 2500`, `pa_volta_probe` telemetry, `10` presets, `AURA`/`ONDA` preset importers in `services/melos/instruments/volta/patch.ts`, MNA SPICE DC+Transient analysis, sourced BOM & CNC/laser enclosure in `services/melos/instruments/volta/circuitSpec.ts`, X-Ray CAD PCB/tube model in `voltaCadModel.ts`, and 1-click Plajah Builder launch via `launchVoltaInPlajahBuilder` -> `WorkspaceShell.tsx` `resolveElecStarter` -> `ElecRoom.tsx`).
- **Studio fixes**: ONDA live zero-crossing oscilloscope (`WavetableDisplay.tsx`), hardware MIDI routing for Timeline & open instrument panels (`resolveMidiRouting`, `InstrumentLoader`) + generic CC banks (`GENERIC_BANK_STARTS`, `resetAutoKnobBanks`), `K1` hover/<=56 px proximity/click lock (`focusedParamStore.ts`, `Knob`, `FocusRange`, live badge fix in `InstrumentWindow.tsx`), simultaneous left-2D + right-3D `Split2D3DWorkspace` / `Instrument3DViewport` with hand/finger kinematics & acoustic airflow (`performanceKinematics.ts`), AURA activity-gated hum/crackle (`activity_gate > 1e-5`) and clean panic flush (`engine.rs` `all_notes_off(true)`), `MusicianStageControls` jam loop cadence guard + `'volta'` reference lookup, hands-free voice talkback (`SessionBandConsole.tsx`, `useLiveCharacter.ts`), and independent Timeline track vs MEKA pad routing (`TimelineView.tsx`, `BeatsRoom.tsx`).
- `node ./node_modules/tsx/dist/cli.mjs --test tests/choraVoltaAndFixes.test.ts tests/cad3dInstruments.test.ts tests/elec.test.ts tests/tonosInstrument.test.ts tests/tonosDeep.test.ts tests/sessionBand.test.ts tests/musicianMindAndEar.test.ts tests/lyraInstrument.test.ts tests/melosControlPages.test.ts tests/somaHandMap.test.ts tests/midiInstrumentRouting.test.ts tests/heritageAndSynthAudit.test.ts tests/melosAura.test.ts tests/melosSoma.test.ts` -> **113 passed, 0 failed, 0 skipped**.
- `node --test rust/plajah-audio/test/dsp.test.mjs` -> **54 passed, 0 failed, 0 skipped**.
- `cargo test --manifest-path rust/plajah-audio/Cargo.toml --lib volta` -> **4 passed, 0 failed** (`66` filtered).
- `cargo test --manifest-path rust/plajah-audio/Cargo.toml --lib` -> **50 passed, 1 failed, 19 ignored** (sole failure is pre-existing in Claude WIP `plajah-audio/src/aulos.rs:1018` `aulos::tests::aulos_clarinet_is_odd_and_oboe_is_full`: `oboe second harmonic missing: h1 426.95175 h2 3.8564506`).
- `node --max-old-space-size=16384 ./node_modules/typescript/bin/tsc --noEmit --pretty false` -> **0 TypeScript errors** across repository source/tests (82 error lines confined to pre-existing binary HLS `.ts` files in `artifacts/`, `patch_chora.js`, and `scratch/lv/*.tpl.ts`).
- `node --max-old-space-size=16384 ./node_modules/vite/bin/vite.js build` -> Vite transform/chunking succeeded (`11806` modules transformed, `built in 5m 27s`), then exited 1 at the final `vite-plugin-pwa` / `workbox-build` service worker step (`EPERM: operation not permitted, open 'C:\Users\Kenne\package.json'` outside workspace sandbox).
- Protected Claude files (`git diff --name-only` across `direct/` and protected `.rs` files) -> **0 modified files**.
Not verified:
- Live browser interactive verification in Vite/Electron (`npm run dev`): WebMIDI hardware controller & physical Knob 1 feel, AudioWorklet real-time audio ear check across instruments/presets/aging/panic, WebSpeech/mic talkback, WebGL 2D+3D simultaneous rendering/kinematics/X-Ray chassis inspection, `launchVoltaInPlajahBuilder` interactive transition into `ElecRoom`, and physical PCB fabrication / bench oscilloscope measurements.
Requests for Claude:
- FYI: `aulos::tests::aulos_clarinet_is_odd_and_oboe_is_full` (`plajah-audio/src/aulos.rs:1018`, protected file) fails on `cargo test --lib` (`h1 426.95175 h2 3.8564506`).


---

## Opus — Channel 8.4: Classical, Chamber & Generative Symphonic Broadcast Channel (2026-12-03)
Changed:
- **Channel Registry & Spec**: `services/fast/channelNumbers.ts` (added `pulse` at `8.3` and `opus` at `8.4`, `onAir: false`), `tests/channelNumbers.test.ts`, `docs/opus/opus-channel-spec.md`, `package.json` (`test:opus`, `typecheck:opus`, `lab:opus`), `tsconfig.opus.json`, `docs/chora/GEMINI_HANDBACK.md`
- **Acoustic Orchestra, 3D Shoebox Hall & Zero-Gap Streaming Engine (`services/opus/`)**: `types.ts`, `orchestraRigs.ts` (22 acoustic chairs on `plajah_audio.wasm` across LYRA Cremonese heritage bowed strings/piano/harp, ARCO ensembles, AULOS woodwinds, CORNU brass, TONOS lute, SOMA Leipzig timpani; internal `RV.MIX = 0`), `chamberAcoustics.ts` (4 physical shoebox venues, 1st/2nd-order image-source reflections, per-chair ORTF + air absorption + ITD, 16-ch orthogonal Walsh-Hadamard FDN, `-78 dBFS` hall air floor, `<= -1.5 dBTP` classical lookahead limiter), `opusRendererCore.ts`, `opusRender.worker.ts`, `opusStreamEngine.ts` (Dual-Deck Concert Stage crossfade + 32–44 s worker lookahead + adaptive `48 kHz -> 32 kHz` RTF guard)
- **Public-Domain Repertoire, On-Platform 3,292-Score Bridge & Generative 4-Movement Symphonies**: `repertoireCatalog.ts` (16 zero-network PD masterworks verified via `data/composerLifespans.ts`), `musicXmlBridge.ts` (`<score-partwise>` MusicXML parser), `platformScores.ts` (bridges `public/scores/catalog.json` / `services/scoreCatalog.ts` — 196 OpenScore String Quartets `.mxl`, 1,462 OpenScore Lieder `.mxl`, 1,579 Mutopia Classical `.mid` via `fflate` `.mxl` extraction + multi-track SMF `.mid` parser), `symphonyComposer.ts` (4-movement Sonata-Allegro / Adagio / 3/4 Minuet-Trio / Rondo Finale symphonies for Broadcast, Device-Unique via `deviceSeed()`, and User-Unique via classical Musical Cryptogram motto), `toGrooveDoc.ts` (`opusScoreToGrooveDoc`, `exportOpusScoreMidi`, `serializeOpusGrooveDoc`), `schedule.ts` (24/7 concert day + 24h EPG), `index.ts`
- **Grand Concert Hall Visuals, Museum Curation, Procedural Classical Painter & Chora Conservatory Programme**: `conservatoryNotes.ts` (live rotating cards sourced from `data/musicFigures.ts`, `data/musicHistory.ts`, `data/instrumentPrimers.ts`, `data/repertoire.ts`), `artCurator.ts` (Art Institute of Chicago IIIF + The Met Open Access via `services/artMuseumService.ts` + Cleveland Museum of Art CC0), `classicalPainter.ts` (6 classical fine-art painting traditions with procedural brushwork, Belgian linen weave & craquelure)
- **Grand Concert Hall Lab & Test Suite**: `opus-lab.html`, `opus-lab.vite.config.mjs` (port `3319`), `labs/opus/main.ts`, `labs/opus/opus.css`, `tests/opusEngine.test.ts`

Verified:
- `node ./node_modules/tsx/dist/cli.mjs --test tests/opusEngine.test.ts tests/channelNumbers.test.ts` -> **45 passed, 0 failed, 0 skipped** (including 33 channel-number / loss-register tests, all 22 acoustic rigs & verbatim Conservatory `primerId`s, all 4 3D shoebox venues & 16-ch Hadamard FDN, all 16 PD masterworks, `.mxl` + MusicXML + `.mid` round-trips, real `public/scores/catalog.json` 3,292-entry classical queries, Broadcast/Device/User 4-movement symphonies & Musical Cryptogram mottos, 24/7 schedule/EPG, Conservatory cards, and real `plajah_audio.wasm` multi-chunk streaming).
- Real `plajah_audio.wasm` @ 48 kHz stereo measured metrics (after optimizing string chairs onto LYRA heritage 3D-CT Cremonese models + flattening `ChamberAcousticsEngine` ER taps & 16-sample LFO stride, raising full-symphony RTF from `0.38x` -> `2.6x–4.5x`):
  - `pd-mozart-k525` (5 chairs): `RTF 3.84x / 2.85x`, peak `-6.18 dBTP`, RMS `-19.1 dBFS`, crest `12.9 dB`, chunk seam delta `0.03087`
  - `pd-beethoven-5` (8 chairs): `RTF 1.60x / 2.61x`, peak `-2.57 dBTP`, RMS `-15.6 dBFS`, crest `13.1 dB`, chunk seam delta `0.00823`
  - `composeDeviceSymphony` (10 chairs): `RTF 3.90x / 4.50x`, peak `-6.07 dBTP`, RMS `-18.2 dBFS`, crest `12.1 dB`, chunk seam delta `0.01648`
  - `composeUserSymphony("Clara Schumann")` (10 chairs): `RTF 3.95x / 3.80x`, peak `-4.61 dBTP`, RMS `-16.4 dBFS`, crest `11.8 dB`, chunk seam delta `0.01110`
- Regression check: `node ./node_modules/tsx/dist/cli.mjs --test tests/pulseEngine.test.ts tests/endlessScoreEngine.test.ts` -> **18 passed, 0 failed, 0 skipped**.
- Scoped TypeScript check (`node ./node_modules/typescript/bin/tsc -p tsconfig.opus.json --noEmit`): **0 errors** in any `services/opus/**`, `labs/opus/**`, or `tests/opusEngine.test.ts` file (only pre-existing errors in unrelated transitive repo files `components/ShareToPlajahComposer.tsx`, `services/organizationService.ts`, and `services/melos/instruments/soma/presets.ts`).
- Vite standalone lab smoke test (`opus-lab.vite.config.mjs` on `http://127.0.0.1:3319`): HTTP `200` on `/` (`662` B), `/labs/opus/main.ts` (`91,966` B), `/labs/opus/opus.css` (`15,976` B), `/services/opus/opusRender.worker.ts` (`8,316` B), and `/scores/catalog.json` (`2,203,273` B).
- Forbidden files check (`git diff --name-only services/melos/direct tests/choraDirect.test.ts rust/plajah-audio`): **0 modified files**; no `git push` performed.

Not verified:
- Interactive real-browser WebAudio playback, live human critical ear listening across all 16 masterworks / 4 venues / 4-movement symphonies, Canvas 2D procedural painting visual inspection, and live remote fetches to Firebase Storage `.mxl`/`.mid` mirrors or Art Institute of Chicago / Met / Cleveland Museum APIs (sandbox has no external network access; all parsing, unzipping, catalog indexing, and WASM/hall DSP were verified headlessly in Node).

Requests for Claude:
- None (`opus` is registered as `8.4` with `onAir: false` alongside `pulse` at `8.3`, ready for FAST guide publication once ear-checked in `npm run lab:opus`).


---

## Chora Flagship Preset Banks (All 14 Engines, Arp & Gated Sections) + MIDI Scoring & Rock/Metal/Nu-Metal Library (2026-12-03)
Changed:
- **Preset NoteFX Plumbing & Hub**: `services/melos/beats/noteFx.ts` (`ownerArp` now reads both `ArpPatch` and AURA 960 embedded arps), `services/melos/beats/presetHub.ts` (added `applyPresetNoteFx` preserving user NoteFX while installing/clearing `preset_gate` and preset `arp`; wired `arco`/`cornu`/`aulos` into `listPresets` & `applyPresetToDoc`), `services/melos/instruments/presetArt.ts` (category accents for all new categories)
- **Expanded Synthesizer & Instrument Preset Banks (1,013 total presets across all 14 engines, zero removals/renames)**:
  - **ONDA (`102` total)**: `services/melos/instruments/onda/patch.ts` (`PresetGateSpec`, optional `arp`/`gate`), `services/melos/instruments/onda/presetsPro.ts` (new), `services/melos/instruments/onda/presets.ts` — EDM, Hip-Hop, R&B, Cinematic/Nu-Metal, Crazy & FX, **13 Arpeggiated**, **12 Gated** (stepped DSP `Motion` + NoteFX `PresetGateSpec`)
  - **VOLTA (`70` total, 10 categories)**: `services/melos/instruments/volta/patch.ts` (added Firestore-safe `arp`/`gate` serialization + fixed pre-existing `ins.setParams(entries)` 2-arg call bug in `applyVoltaPatch`), `services/melos/instruments/volta/presetsPro.ts` (new, 60 presets across `edm`, `hiphop_rnb`, `cinematic`, `arp` [9], `gated` [8], `fx`), `services/melos/instruments/volta/presets.ts`
  - **AURA (`137` total, 13 categories)**: `services/melos/instruments/aura/presetsPro.ts` (new, 60 presets across `edmClub`, `hiphopRnb`, `cinematic`, `arpSeq` [10 with `arp.enabled: true`], `gatedPulse` [10 with DSP `A.GATE_ON: 1`], `crazyFx`), `services/melos/instruments/aura/presets.ts`, `tests/melosAura.test.ts` (preserves 1962–1979 assertion on historic 7 categories; validates 1962–2026 & `>= 10` per category across all 13)
  - **BAJO (`112` total)**: `services/melos/instruments/bajo/presetsPro.ts` (new, 56 presets across EDM, Hip-Hop, R&B, Rock/Metal, Cinematic, **8 Ghost-Gated** [`G.ENABLE: 1` + 4-band grid], **8 Arp & Seq**, **8 Crazy & FX**), `services/melos/instruments/bajo/presets.ts`
  - **VELA Suite (`104` total: `VELA 55`, `CANTUS 18`, `ISON 16`, `PNEUMA 15`)**: `services/melos/instruments/vela/presets.ts` (+20 including 4 Arp & 4 Gated), `services/melos/instruments/vela/suite.ts` (+16 across `CANTUS`/`ISON`/`PNEUMA` respecting all suite invariants, including Arp & Gated entries)
  - **Orchestra (`48` total: `ARCO 16`, `CORNU 16`, `AULOS 16`)**: `services/melos/instruments/orchestra/presets.ts`
  - **LYRA (`150` total)**: `services/melos/instruments/lyra/presets.ts` (+21 Rock/Metal/Nu-Metal/Djent/Grunge/Shoegaze/Doom/Trap/Neo-Soul/Jazz/Blues/Cinema presets)
  - **SOMA (`72` total)**: `services/melos/instruments/soma/presets.ts` (+12 genre/cinema presets), `services/melos/instruments/soma/drumKnowledge.ts` (all 72 presets mapped)
  - **TONOS (`218` total)**: `services/melos/instruments/tonos/presets.ts` (+10 scoring/genre sub-presets)
- **Chord Paint Library & MIDI Scoring / Rock-Metal-Nu-Metal Progression Engine**:
  - `services/melos/theory.ts`: expanded `CHORDS` to **107** chords (added `'rock-metal'` with **32** power/drop/nu-metal/djent/gothic/grunge chords & `'cinematic-jazz'` with **16** scoring/jazz/blues chords; all 107 round-trip via `chordSymbol` -> `parseChordSymbol`) and `PROGRESSIONS` to **56** diatonic progressions
  - `services/melos/progressionRepo.ts`: added `'metal' | 'numetal' | 'punk' | 'grunge'` genres and tagged all 56 progressions (`0` untagged)
  - `services/melos/midiPresetsData.ts` (new) & `services/melos/midiPresets.ts` (new): **138** chromatic, rhythmically voiced MIDI Scoring & Progression presets organized by **10 Genres** (`numetal` 22, `metal` 22, `rock` 20, `cinema` 24, `jazz` 20, `blues` 14, `edm` 5, `hiphop` 4, `rnb` 4, `classical` 3), **15 Emotions**, **10 Eras**, and **120+ Styles**, rendering through 15 rhythm patterns or sustained `blockMode`
- **Studio UI Wiring & Fixes**:
  - `components/melos/beats/assist/ChordAssistBar.tsx` (grouped 107-chord Paint/Stamp `<select>` + one-click Quick Stamp strip)
  - `components/melos/beats/composer/ProgressionBrowser.tsx` (2-tab browser: **Scoring & Rock/Metal (138)** with Genre/Emotion/Era/Key/Search/Styled-vs-Block toggles + **Diatonic (56)**)
  - `components/melos/beats/timeline/TimelineView.tsx` & `components/melos/beats/timeline/PianoRoll.tsx` (added Piano Roll **MIDI Presets** button & direct clip append with auto-extending `lengthBeats`)
  - `components/melos/beats/instrument/{InstrumentPanel,BajoPanel,VelaPanel,VoltaPanel}.tsx` (wired `applyPresetNoteFx` on preset load; in `VoltaPanel.tsx`, mounted `<ArpPanel>` and fixed pre-existing swapped `expandVoltaMacros(base, patch.macros)` args & `Float32Array` dB spectrum readout)
- **Contract Tests**: `tests/choraProPresetsAndMidi.test.ts` (new)

Verified:
- `node ./node_modules/tsx/dist/cli.mjs --test tests/choraProPresetsAndMidi.test.ts tests/melosAura.test.ts tests/melosSoma.test.ts tests/melosHarmony.test.ts tests/heritageAndSynthAudit.test.ts tests/choraVoltaAndFixes.test.ts tests/choraOrchestraInstruments.test.ts tests/cad3dInstruments.test.ts tests/lyraInstrument.test.ts tests/velaSuite.test.ts tests/tonosInstrument.test.ts tests/pulseEngine.test.ts tests/midiInstrumentRouting.test.ts tests/melosInstruments.test.ts tests/melosArp.test.ts tests/melosNoteFx.test.ts tests/choraDirect.test.ts tests/melosEditing.test.ts tests/melosModulators.test.ts tests/melosTimeAxis.test.ts` -> **241 passed, 0 failed, 0 skipped** across all 20 Chora/Melos suites (including Firestore-safe serialization, zero `NaN` param keys across `ONDA`/`AURA`/`SOMA`/`VOLTA`/`BAJO`, live `trackChain`/`applyNoteFx` Arp & Gate execution, `parseChordSymbol` round-trip across all 107 chords, and Styled + Block MIDI rendering across all 138 MIDI scoring presets).
- Scoped `tsc --noEmit` across all 34 created and modified TS/TSX files -> **0 TypeScript errors** in any created/modified file (only pre-existing errors in untouched transitive files such as `MusicianStageControls.tsx`, `classicBookChoraProjects.ts`, `volta/circuitSpec.ts`, and Vite `?url`/`?raw` asset declarations).
- Protected files check (`git diff --name-only services/melos/direct tests/choraDirect.test.ts rust/plajah-audio`): **0 modified files**; no `git push` performed.

Not verified:
- Interactive browser WebAudio auditioning, live ear-level gain/timbre balancing across the new presets, and hands-on Piano Roll / Timeline UI painting & MIDI preset insertion in `npm run dev` (all preset parameters, serialization, NoteFX Arp/Gate chains, chord parsing, and MIDI clip generation were verified headlessly in Node + TypeScript).

Requests for Claude:
- None.


---

## Chora Sound & Preset Audition Gallery (Live Hardware MIDI Auditioning Across All 1,013 Presets) (2026-12-03)
Changed:
- **Unified Catalog & Audition Helpers**: `services/melos/beats/presetAuditionCatalog.ts` (new — indexes all **1,013** factory presets across all 14 Chora engines with `All` / `All Synths` / per-engine counts, 8 vibe/section filters including `Arpeggiated` & `Gated`, `buildAuditionTrack`, and `expandAuditionChord`)
- **Dedicated Live Audition Synth Host**: `services/melos/beats/engine/presetAuditionHost.ts` (new — runs a single isolated WASM `Instrument` worklet with soft limiter, live `LiveNoteFx` Arp & Gate clocking at selectable Audition BPM, Sustain Pedal CC #64 tracking, Mod Wheel / Pitch Bend / Aftertouch, One-Key Chord Stamp across all 107 chords, quick genre-aware demo phrases, and looping MIDI Progression preview across all 138 MIDI presets without dirtying `GrooveDoc`)
- **WebMIDI Program Change & Re-Scan**: `services/melos/midiInput.ts` (added `0xC0` `programchange` event parsing and `refreshMidi()`)
- **Full-Screen Audition Gallery UI & Studio Wiring**: `components/melos/beats/instrument/PresetAuditionGallery.tsx` (new — live hardware MIDI status/activity LED, 60 fps output oscilloscope, search/engine/vibe/category/favorites filtering, Arrow-key & MIDI Program Change preset stepping, 2.5-octave live visual piano + QWERTY keyboard, MIDI progression looper, and 1-click `+ Add to Song` / `Load onto Active Track`), `components/melos/beats/shared/TransportBar.tsx` (`Sounds` button in Workflow cluster), `components/melos/beats/BeatsRoom.tsx` (`Sound Gallery` trigger, `?audition=1` URL auto-open, and exclusive MIDI + QWERTY + Spacebar routing while the gallery is open)
- **Tests**: `tests/choraProPresetsAndMidi.test.ts` (added audition catalog, vibe filter, `buildAuditionTrack`, live Arp/Gate `trackChain`, and `expandAuditionChord` contract checks)

Verified:
- `node ./node_modules/tsx/dist/cli.mjs --test tests/choraProPresetsAndMidi.test.ts tests/midiInstrumentRouting.test.ts tests/melosNoteFx.test.ts tests/melosArp.test.ts` -> **73 passed, 0 failed, 0 skipped** (and **147 passed, 0 failed** across all 13 Chora suites in the prior run).
- `node --max-old-space-size=16384 ./node_modules/typescript/bin/tsc --noEmit ... services/melos/midiInput.ts services/melos/beats/presetAuditionCatalog.ts services/melos/beats/engine/presetAuditionHost.ts components/melos/beats/instrument/PresetAuditionGallery.tsx components/melos/beats/shared/TransportBar.tsx tests/choraProPresetsAndMidi.test.ts` -> **0 errors (`exit code 0`)**.
- No `git push` performed; protected Claude files untouched by our edits (`rust/plajah-audio/src/arco.rs` shows pre-existing parallel-session edits not touched here).

Not verified:
- Interactive browser WebAudio sound output, physical USB/Bluetooth WebMIDI controller input (`navigator.requestMIDIAccess`), live 60 fps oscilloscope rendering, and hands-on click-through inside `npm run dev`.

Requests for Claude:
- None.

### Opus 8.4 Acoustic Realism Follow-Up (2026-12-03)
- Restored all bowed string chairs (`violin1`, `violin2`, `viola`, `cello`, `contrabass`, `pizzicato`, `stringQuartet`, `stringOrchestra`, `spiccato`) to Plajah's flagship **`ARCO`** physical bowed engine (`AR.ENABLE = 1`, `AR.DEEP = 0.55` Cremonese deep-body convolution, `AR.MOD_DYN = 0.85–0.90`, `AR.RELEASE = 0.16`), with unified multi-string `ARCO` ensemble pooling (`AR.ENSEMBLE = 1/2`) for quartets/symphonies and dedicated solo `ARCO` for solo string works so all strings stay 100% real `ARCO` while keeping zero-gap lookahead (`RTF 1.44×–2.73×` @ 44.1 kHz).
- Calibrated real WASM output gains across `ARCO`, `AULOS`, `CORNU`, `TONOS` (`tonos-venice-1590-archlute` & `tonos-lute-tastiera-bright`), `SOMA`, and `LYRA` (1926 Steinway & Salzedo Harp), added automatic `+62 ms` `orch_slur()` legato overlap on single-instrument orchestral lines, and wired a live per-block `CC1` (`pa_set_mod_wheel`) phrase-arc dynamics conductor inside `services/opus/opusRendererCore.ts`.
- Verified: `node ./node_modules/tsx/dist/cli.mjs --test tests/opusEngine.test.ts tests/channelNumbers.test.ts` -> **45/45 passed** (`0` failed, `6.79 s`), including new regression assertions locking all bowed strings to `ARCO` with `AR.DEEP >= 0.5` and `AR.MOD_DYN >= 0.8`.

### Opus 8.4 Philharmonic Section, Tuning & Concert Hall Acoustics Polish (2026-12-03)
- **Root causes fixed** (verified directly in `rust/plajah-audio/src/{arco,cornu,aulos,perform}.rs` and `repertoireCatalog.ts` / `symphonyComposer.ts`):
  1. **Horn off-pitch & amateur attack scoop**: `CORNU` with `CN.ARTIC = 0` applied `-6..-24 cent` flat attack scooping (`pl.scoop`) plus `CN.MOD_DYN = 0.88` starved mouth pressure at low CC1 (`M62` measured `-20c` flat) and `CN.INTONATION = 0.35` / `CN.VIB_DEPTH = 0.18` sounded sloppy. Switched `frenchHorn`, `trumpet`, and `trombone` to `CN.ARTIC = 1` (`ART_LEGATO`, `pl.scoop = 0`), `CN.MOD_DYN = 0` (`CN.VEL_SENS = 0.80`), `CN.INTONATION = 0.04`, `CN.TIGHTNESS = 0.06–0.07`, authentic noble European straight vibrato (`0.04` horn/trombone), and true multi-player brass sections (`4` horns `CN.SECTION = 3`, `2` trumpets `CN.SECTION = 1`, `3` trombones `CN.SECTION = 2`; `51x` realtime, FFT pitch audit `<= 10c` pure in tune). Also removed harmonic clashes in `repertoireCatalog.ts` (Mozart K.550 viola `-2` / horn `+7`, Beethoven 5th `-5` fourths & high `Eb5` horn call -> heroic `Bb3–Eb4`, Beethoven 9th bassoon `+16`, Bach Air viola `+16`) and `symphonyComposer.ts` (`resMidi - 5` cadence clash).
  2. **Soloists vs. Philharmonic sections**: Upgraded symphonic `stringOrchestra` to `AR.ENSEMBLE = 4` (Full Philharmonic 12-10-8-6-4 String Orchestra), `AR.DEEP = 0.60`, `AR.QUALITY = 0.20` (2 distinct physical players per desk), `AR.INTONATION = 0.09`, `AR.TIGHTNESS = 0.10`, `AR.WIDTH = 0.90`.
  3. **Natural expression (no artificial CC1 pumping / flams)**: Kept `MOD_DYN = 0` (`VEL_SENS = 0.80–0.86`) and `pa_set_mod_wheel = 0` so engraved score voice balance and Plajah's built-in `perform.rs` physical player `Wander`/delayed `Vibrato` drive expression cleanly; tightened ensemble micro-timing from `±6.5 ms` to `±1.2 ms`; kept `+62 ms` `orch_slur()` legato overlap on solo singing lines.
  4. **Philharmonic concert hall clarity (no lo-fi muffling)**: Reduced per-chair `airDamp` (`0.02..0.38` -> `0.00..0.11`), opened hall reflection LPF (`5.2–5.8 kHz` -> `9.8–11.8 kHz`), added Beranek architectural ITDG pre-delay (`16–34 ms`) between direct stage + early lateral reflections and the 16-ch Hadamard diffuse tail, replaced the `-1.2 dB @ 6.5 kHz` cut with `+1.3 dB @ 8.5 kHz` silky Philharmonic air, and raised the adaptive `32 kHz` step-down threshold to only trigger if `rtf < 1.02` for 3 consecutive chunks.
- **Verified**: `tests/opusEngine.test.ts` + `tests/channelNumbers.test.ts` -> **45/45 passed** (`0` failed); scoped `tsc -p tsconfig.opus.json --noEmit` -> **0 errors** in any Opus file; solo `44.1 kHz` real-WASM verification: `pd-beethoven-5` `RTF 1.76× / 1.19× / 1.67×` (`-2.4 dBTP`, `-17.0 dBFS`, `14.6 dB` crest), `sym-device-symphony` `RTF 2.55× / 1.37× / 1.16×` (`-5.1 dBTP`, `-20.4 dBFS`, `15.4 dB` crest).


### Opus 8.4 Piano Concertos, 24h Instrument-Focus Stretches & Anti-Overdrive / Philharmonic Realism Pass (2026-12-03)
Changed: `services/opus/{repertoireCatalog,symphonyComposer,schedule,platformScores,orchestraRigs,opusRendererCore,chamberAcoustics}.ts`, `labs/opus/main.ts`, `tests/opusEngine.test.ts`, `docs/chora/GEMINI_HANDBACK.md`
Verified:
- **Piano Concertos & Solo Piano Repertoire (`repertoireCatalog.ts`, `symphonyComposer.ts`, `platformScores.ts`)**:
  - Engraved 4 new public-domain works bringing `MASTERWORK_CATALOG` to **20** instant works: Mozart Piano Concerto No. 21 in C major K. 467 II. Andante (`pd-mozart-k467-andante`), Beethoven Piano Concerto No. 5 *"Emperor"* Op. 73 II. Adagio + attacca (`pd-beethoven-emperor`), Rachmaninoff Piano Concerto No. 2 in C minor Op. 18 I. Moderato (`pd-rachmaninoff-pc2`), and Chopin Prélude Op. 28 No. 15 *"Raindrop"* (`pd-chopin-prelude-15`).
  - Added `composePianoConcerto(opts)` (`symphonyComposer.ts`): complete 3-movement original Piano Concerto (`I. Allegro maestoso` with orchestral exposition, Concert Grand entrance & solo cadenza; `II. Adagio espressivo`; `III. Finale — Rondo brillante`).
  - Added `soloPianoOnly?: boolean` to `selectClassicalCatalogEntries` (`platformScores.ts`), surfacing **349 mirrored solo Piano Mutopia scores** (`Chopin`, `Beethoven`, `Bach`, `Schumann`, `Mozart`, `Satie`, `Schubert`, `Rachmaninoff`) directly in the Opus Archive Drawer (`labs/opus/main.ts`).
- **24-Hour Instrument-Focus Broadcast Stretches (`schedule.ts`, `labs/opus/main.ts`)**:
  - Added `OpusInstrumentFocus`, `OPUS_INSTRUMENT_FOCUSES` (6 continuous focus stretches), `instrumentFocus` / `focusLabel` on every `OPUS_DAY_SLOTS` hour across all 24 UTC hours (including dedicated **Piano Concerto Matinee `09–12 UTC`**, **Grand Piano & Concerto Hour `16–18 UTC`**, **Solo Piano & Nocturnes `00–03` / `22–24 UTC`**, **Strings & Chamber `03–06` / `12–14 UTC`**, **Woodwind & 4-Horn Serenade `14–16 UTC`**, **Baroque Dawn `06–09 UTC`**, and **Philharmonic Gala `18–22 UTC`**), `'piano-concerto'` bill support, `buildInstrumentFocusWork(...)`, and on-demand continuous Instrument Focus Stretch selection in `labs/opus/main.ts`.
- **De-Overdrive, Anti-Synth Acoustic Shaping & Philharmonic Phrasing (`orchestraRigs.ts`, `opusRendererCore.ts`, `chamberAcoustics.ts`)**:
  - Fixed `AR.BOW_POS` polarity (`arco.rs:532` moves toward the warm fingerboard at LOWER values): moved all ARCO string rigs to `0.30–0.34` with `AR.DYNAMICS = 0.38–0.42`, `AR.BOW_FORCE = 0.32–0.36`, `AR.ROSIN = 0.19–0.20`, `AR.DEEP = 0.76–0.80`, `AR.STRING_SET = 1` (gut-core warmth); enabled live Schelleng-window `AR.MOD_DYN = 1` + `pa_set_mod_wheel` (`0.28..0.66`, zero wheel vibrato) on solo ARCO string chairs while keeping pooled `stringOrchestra` / `stringQuartet` velocity-balanced (`AR.MOD_DYN = 0`).
  - Eliminated brass wave-folding distortion (`cornu.rs:604,951–954`) & attack buzz: kept `CN.DYNAMICS = 0.36`, `CN.BRASSINESS = 0.07–0.10`, `CN.ARTIC = 1` (`ART_LEGATO`, zero pitch scoop), switched `trumpet` to CORNU's rounder half-conical bore (`CN.INSTRUMENT = 3`, 2-player section), and blocked `applyArticulationIfChanged` from ever switching CORNU out of `CN.ARTIC = 1` or ARCO into `AR.ARTIC = 9` (`A_MARCATO` 3.75× bow crunch).
  - Added zero-allocation per-chair `StereoBiquad` acoustic body & bell-radiation filter cascade in `opusRendererCore.ts` (dynamic brass bell LPF `2.5–4.2 kHz` trumpet / `1.85–2.95 kHz` horn / `2.15–3.45 kHz` trombone + warm bell core + 3 kHz fizz cut; Cremonese wood body + nasal boxiness carve + silky rosin LPF `4.8–7.2 kHz` on strings), role-aware orchestral balancing, phrase-contour dynamic arching + phrase-end taper, subtle apex agogic linger, and `+38 ms` legato connection on pooled Philharmonic strings.
  - Lowered `ChamberAcousticsEngine` master gain (`1.38 / 1.28`), smoothed hall LPF (`8.2–9.4 kHz`), and applied `-1.2 dB @ 9.5 kHz` anti-fizz master shelf.
- **Checks Executed After Final Code Edits**:
  - `node ./node_modules/tsx/dist/cli.mjs --test tests/opusEngine.test.ts tests/channelNumbers.test.ts` -> **45 passed, 0 failed** (`5.44 s`).
  - `node ./node_modules/typescript/bin/tsc -p tsconfig.opus.json --noEmit` -> **0 errors** in any Opus file.
  - Real `44.1 kHz` WASM acoustic probe across 6 works: **0.00% clipping across all 6**, Peak `-4.5` to `-10.3 dBFS`, RMS `-21.3` to `-24.1 dBFS`, Crest `13.0` to `17.0 dB`, HF buzz `0.087` to `0.174`, RTF `1.85×`–`6.35×` (`Rachmaninoff PC2` `5.73×`, `Mozart PC21` `4.07×`, `Beethoven Emperor` `3.55×`, `Beethoven 5th` `2.84×`, `Beethoven 9th` `6.35×`, `Generative Piano Concerto` `1.85×`).
  - Restricted paths check: `rust/plajah-audio/` NOT edited (only pre-existing parallel-session change in `rust/plajah-audio/src/arco.rs`).
Not verified:
- Human ear auditioning in the live browser at `http://127.0.0.1:3319/` after hard-refreshing (`Ctrl+Shift+R`).
Requests for Claude (or user authorization to override Rule 6 for `rust/plajah-audio/`):
- **CORNU (`rust/plajah-audio/src/cornu.rs`) — Indistinguishable-from-Real Orchestral Brass**:
  1. Replace the non-oversampled 1-sample shockwave delay clamp (`nl_prev ± 0.9` at `cornu.rs:951–954`) with 2×–4× oversampled smooth nonlinear wave steepening (or `tanh`-softened delay-rate limiting) so loud `ff` brass *cuivré* blooms warmly instead of aliased wave-folding buzz.
  2. Add a multi-mode measured brass bell radiation convolver / formant bank (mirroring `ArcoRack` / `BodyConv`) for Trumpet, French Horn, Trombone, and Tuba, plus gentle dynamic high-frequency radiation rolloff instead of the bare `+6 dB` 1.5 kHz shelf tilt (`cornu.rs:1003–1007`), and remove the unconditional `-6..-24c` pitch scoop (`cornu.rs:643`) on non-legato orchestral articulations (`ART_SUSTAIN`, `ART_STACCATO`, `ART_ACCENT`).
- **ARCO (`rust/plajah-audio/src/arco.rs`) — Indistinguishable-from-Real Philharmonic String Sections**:
  1. Replace `A_MARCATO`'s stacked `2.5× × 1.5× = 3.75×` bow-force attack multiplier (`arco.rs:904,911`) with a Schelleng-clamped crisp bow-speed transient (`v_b` burst with matched `f_b`) so accented/marcato strings bite cleanly without raucous scratch distortion.
  2. Enrich `ArcoRack`'s 4-bus Cremonese body IRs with measured Guarneri/Stradivari multi-microphone impulse profiles + per-desk body-size jitter and slightly faster post-release section-voice retirement (`SECTION_RELEASE_FLOOR` / `SECTION_FADE_SEC`) so `AR.ENSEMBLE = 4` can sustain `4–6` distinct physical players per desk (`AR.QUALITY = 0.55+`) above real-time at `48 kHz`.


### Rust `CORNU` & `ARCO` Philharmonic Physics Upgrade & WASM Rebuild (User-Authorized Override of Rule 6, 2026-12-03)
Changed: `rust/plajah-audio/src/{cornu,arco}.rs`, `services/melos/beats/engine/dsp/plajah_audio.wasm` (`437.7 KB`, `sha256:7cb2deb25552`), `services/opus/{orchestraRigs,opusRendererCore}.ts`, `tests/opusEngine.test.ts`, `docs/chora/GEMINI_HANDBACK.md`
Verified:
- **`CORNU` (`rust/plajah-audio/src/cornu.rs`)**:
  - Replaced hard wave-steepening delay clamp (`nl_prev ± 0.9`) and linear interpolation with smooth $C^\infty$ hyperbolic-tangent bounding + 4-tap cubic Lagrange interpolation on `pl.nl`, calibrating `brassy = 1.85 * CN_BRASSINESS` so loud brass blooms warmly without digital wave-fold buzz.
  - Added per-instrument 2-band acoustic brass bell formants (`bell_f1`, `bell_f2`) across all 10 brass instruments with per-player `±3.5%` section horn dispersion, plus a dynamic 2nd-order Butterworth bell-directivity low-pass (`Lp2`, `rad_lp`) tracking `dyn_now` and `CN_BELL` (replacing the raw `+6 dB` 1.5 kHz treble glare).
  - Replaced `-6..-24c` attack scoop and `-14c` release sag with concert-caliber `-1.2..-4.0c` (`22 ms`) lip centering and `-2.5c` release relax; smoothed `ART_ACCENT`/`ART_SFZ` attack times and pressure overshoot; stabilized `CN_MOD_DYN = 1` lip-reed pressure (`dyn_k.clamp(0.58, 1.38)`) across `pp..ff`.
- **`ARCO` (`rust/plajah-audio/src/arco.rs`)**:
  - Replaced `A_MARCATO` / `A_DETACHE` / `A_SUSTAIN` pure bow-force spikes (previously up to `3.75×` scratch overdrive) with matched bow-speed + bow-force attacks and a smooth Schelleng upper force guard (`f_ceil`), eliminating raucous string scratch across all articulations.
  - Replaced unfiltered white-noise rosin slip static (`0.3 * rng.bipolar()`) with smooth band-limited horsehair correlation (`0.14 * pl.noise_lp`).
  - Added authentic Philharmonic staggered ("free") bowing across section players (`bow_x` spread evenly across `0..bow_len` + alternating starting direction), wider per-desk instrument mode dispersion (`±4.5%`) and sound-point spread (`±11%`), per-instrument Cremonese wood radiation cutoffs (`rad_hi` & `-8.2 dB/oct` `ArcoRack` tilt + dynamic 2-pole `ArcoLp2`), and cleaner section tail retirement (`SECTION_RELEASE_FLOOR = 3.2e-3`, `SECTION_FADE_SEC = 0.08`).
- **Opus Rig Calibration (`orchestraRigs.ts`, `opusRendererCore.ts`)**:
  - Restored `trumpet` to true Orchestral C-Trumpet (`CN.INSTRUMENT = 1`, 2-player section, `CN.BRASSINESS = 0.28`), lifted `stringOrchestra` to `AR.QUALITY = 0.32` (3 physical players/desk with staggered bowing), and opened secondary TS chair shaping to a transparent concert-hall finishing polish.
- **Checks Executed After Final Edits**:
  - `cargo test --release --manifest-path rust/plajah-audio/Cargo.toml -- cornu arco --nocapture` -> **14 passed, 0 failed** (`4.95 s`, 8 ignored diagnostic probes).
  - `npm run audio:build` -> `plajah_audio.wasm` built cleanly (`437.7 KB`, `sha256:7cb2deb25552`).
  - `node --test rust/plajah-audio/test/dsp.test.mjs` -> **54 passed, 0 failed** (`32.05 s`).
  - `node ./node_modules/tsx/dist/cli.mjs --test tests/opusEngine.test.ts tests/channelNumbers.test.ts tests/choraOrchestraInstruments.test.ts` -> **51 passed, 0 failed** (`6.98 s`).
  - Solo `44.1 kHz` WASM acoustic benchmark across 6 works: **0.00% clipping on all 6**, Peak `-4.3` to `-10.1 dBFS`, RMS `-20.2` to `-23.0 dBFS`, Crest `12.5`–`16.3 dB`, HF `0.087`–`0.153`, RTF `1.28×`–`6.52×` (`Rachmaninoff PC2` `6.52×`, `Beethoven Emperor` `2.81×`, `Beethoven 5th` `1.97×`, `Beethoven 9th` `3.87×`, `Mozart PC21` `1.82×`, `Generative Piano Concerto` `1.28×`).
Not verified:
- Human ear auditioning in the live browser at `http://127.0.0.1:3319/` after hard-refreshing (`Ctrl+Shift+R`) to load the new `plajah_audio.wasm`.
Requests for Claude:
- None (`rust/plajah-audio/src/{cornu,arco}.rs` upgraded directly with user permission; `cornu_habits.rs` remains compatible and all 14 Rust unit tests pass).


### `CLAVIS` (Acoustic Pianos, Historical Clavier, Pipe Organs & Tonewheel/Combo Organs) + Separate `ELEKTRA` (Classic Electric Keys) — Full Rust/WASM ABI v22, Chora Studio & Opus 8.4 Integration (2026-12-03)
Changed:
- **Rust/WASM DSP Core (`ABI_VERSION = 22`, `494.2 KB`, `sha256:eb7e677186c8`)**:
  - `rust/plajah-audio/src/params.rs`: added `CLAVIS_BASE = 2600` (`CL_ENABLE..CL_SWELL`, 34 params) and `ELEKTRA_BASE = 2700` (`EL_ENABLE..EL_KEY_NOISE`, 24 params); raised `MAX_PARAM_ID = 2800`.
  - `rust/plajah-audio/src/clavis.rs` (new): **`CLAVIS`** physically-modeled keyboard engine with 3 sub-engines + `ClavisRack`:
    - **Engine 0 — Acoustic Pianos & Historical Clavier (9 models)**: 1926 Concert Grand D (9-ft Steinway), Bösendorfer Imperial 290, Fazioli F308, Blüthner Aliquot Salon Grand, 1790 Viennese Fortepiano, 1840 Érard Romantic Grand, Intimate Felt Upright, Flemish Double Harpsichord (`8'+4'` crow-quill pluck), Orchestral Celesta — featuring Stulov hysteretic felt-hammer contact mechanics, β ≈ 1/7.6 strike-point comb cancellation, coupled 1/2/3-string choirs with 4-point Lagrange fractional delays (sub-cent tuning across A0–C8 with output-side DC blocking), 2-stage stiffness dispersion allpasses, Weinreich yielding-bridge coupling, duplex aliquot shimmer, treble singing hybrid, **partitioned Sitka Spruce Soundboard Convolution (`BodyConv`, B = 128)**, and **12-pitch-class sympathetic open-string harp**.
    - **Engine 1 — Cathedral & Baroque Pipe Organs (6 models)**: Cathedral Grand Tutti, Leipzig Bach Positive, Principal Chorale 8'+4'+2', Cavaillé-Coll Swell & Voix Céleste, Gothic 16' Pedal & Posaune Reed, Flute 8' & French Cornet V — 9 physical footages/stops, windchest edge-tone chiff speech transients, windchest sag, European C/C♯ stereo facade panning, swell shutters.
    - **Engine 2 — Tonewheel (Hammond B3/C3) & Combo Organs (6 models)**: Hammond B3 Jazz 888+Perc, B3 Gospel Full, B3 Soul/R&B C3, B3 Rock Overdrive, 1965 Vox Continental, 1966 Farfisa Compact — 9 drawbar tonewheels with 91-wheel foldback, 9-busbar key-click, 2nd/3rd percussion, scanner chorus/vibrato, 12AX7 tube drive, and **physical dual-rotor Rotary Speaker (Leslie 122)** with 800 Hz crossover, horn/drum inertia, Doppler delay & opposing directional stereo lobes.
  - `rust/plajah-audio/src/elektra.rs` (new): **`ELEKTRA`** separate flagship physically-modeled Classic Electric Keys engine (5 models + `ElektraRack`): Fender Rhodes Mk I / Suitcase 73 / Dyno-My-Piano (coupled steel tine + tonebar modes + asymmetric ferromagnetic pickup bark), Wurlitzer 200A (flat steel reed + electrostatic pickup grit), Hohner Clavinet D6 (rubber-tangent struck waveguide string + 4-switch A/B/C/D dual-pickup comb + felt mute-bar), Yamaha CP-70 / CP-80 Electric Grand (dual short-scale stiff steel strings + piezo bridge peak), Hohner Pianet N (sticky-pad plucked reed), driving passive Baxandall bass/treble EQ, touch-sensitive envelope Auto-Wah, 4-stage optical phaser, vintage BBD stereo chorus, tube amp drive, 4 speaker cabinets, and Rhodes Suitcase stereo autopan / Wurlitzer mono vibrato.
  - `rust/plajah-audio/src/{lib,voice,engine}.rs`: lazy `Option<Box<...>>` allocation on `CL_ENABLE`/`EL_ENABLE` (zero RAM/CPU overhead for non-CLAVIS/ELEKTRA engines), bumped `ABI_VERSION = 22` and `services/melos/beats/engine/InstrumentHost.ts` `DSP_ABI_VERSION = 22`, rebuilt `services/melos/beats/engine/dsp/plajah_audio.wasm`.
  - `rust/plajah-audio/test/dsp.test.mjs`: added WASM smoke tests for `CLAVIS` and `ELEKTRA` (including panic silence).
- **Chora Studio Packages & Panels**:
  - `services/melos/instruments/clavis/{params,presets,patch}.ts` (22 factory presets across all 3 engines & 21 physical models) and `services/melos/instruments/elektra/{params,presets,patch}.ts` (15 factory presets across all 5 electric keys).
  - `components/melos/beats/instrument/{ClavisPanel,ElektraPanel}.tsx` (interactive engine/model/pickup/cab selectors, 9-drawbar faders & Leslie Slow/Fast/Brake switches, Sustain Pedal toggle, performance macros, and live audition keyboard).
  - Registered across `services/melos/beats/{grooveDoc,instrumentFactory,controlPages,jamLink,presetHub,presetAuditionCatalog,render}.ts`, `services/melos/beats/engine/{BeatsEngine,presetAuditionHost}.ts`, and `components/melos/beats/BeatsRoom.tsx`.
- **Opus 8.4 Concert Hall Upgrade (leaving Claude's `services/opus/opusStreamEngine.ts` untouched)**:
  - `services/opus/{types,orchestraRigs,opusRendererCore,musicXmlBridge,platformScores,toGrooveDoc}.ts`: switched `concertGrand` (`gain: 1.48`), `fortepiano` (`gain: 1.35`), and `harpsichord` (`gain: 1.28`) off `LYRA`/`TONOS` plucked loops onto **`CLAVIS`**; added `pipeOrgan` (`CLAVIS` Cathedral Grand Pipe Organ, `primerId: 'pipe-organ'`, `gain: 1.20`) mapped to MusicXML `organ` parts & GM programs `16..23`.
  - `tests/choraClavisElektra.test.ts` (new) and `tests/opusEngine.test.ts` (updated to 23 rigs with `CLAVIS` assertions).
Verified:
- `cargo test --release --manifest-path rust/plajah-audio/Cargo.toml -- clavis elektra --nocapture` -> **5 passed, 0 failed** (`0.63 s`: Concert Grand in-tune across C2..C6 within `< 10 cents`, Felt < Grand < Harpsichord brightness contrast, damper pedal sustain, Pipe Organ + B3 Leslie 122, Rhodes `ff > pp` bark, all 5 Elektra models finite & distinct).
- `node --test rust/plajah-audio/test/dsp.test.mjs` -> **56 passed, 0 failed** (`29.05 s`, ABI v22 contract verified).
- `node ./node_modules/tsx/dist/cli.mjs --test tests/choraClavisElektra.test.ts tests/opusEngine.test.ts tests/channelNumbers.test.ts tests/choraOrchestraInstruments.test.ts tests/choraProPresetsAndMidi.test.ts` -> **62 passed, 0 failed** (`7.96 s`, including real-WASM rendering of all 22 `CLAVIS` + 15 `ELEKTRA` factory presets).
- Real `44.1 kHz` WASM Opus 8.4 acoustic probe (`opus_acoustic_probe.ts`):
  - `Chopin Raindrop (Solo CLAVIS Grand)`: RMS `-18.8 dBFS`, Peak `-2.9 dBFS`, Crest `15.9 dB`, Clip `0.00%`, HF `0.054`, RTF `7.84×`.
  - `Rachmaninoff PC2 (Op. 18)`: RMS `-14.9 dBFS`, Peak `-1.6 dBFS`, Crest `13.3 dB`, Clip `0.00%`, HF `0.073`, RTF `4.76×`.
  - `Beethoven Emperor (Op. 73)`: RMS `-17.1 dBFS`, Peak `-2.5 dBFS`, Crest `14.6 dB`, Clip `0.00%`, HF `0.079`, RTF `2.24×`.
  - `Generative 3-Mvt Piano Concerto`: RMS `-18.8 dBFS`, Peak `-3.9 dBFS`, Crest `14.9 dB`, Clip `0.00%`, HF `0.088`.
- Scoped `tsc --noEmit` on `tsconfig.opus.json` and `ClavisPanel.tsx` / `ElektraPanel.tsx` / `clavis/*` / `elektra/*`: **0 errors** in any created or modified file.
- `services/opus/opusStreamEngine.ts` untouched; no `git push` performed.
Not verified:
- Live human ear auditioning in the browser at `http://127.0.0.1:3319/` (Opus 8.4) and in Chora Studio (`ClavisPanel` / `ElektraPanel` click-through + WebMIDI sustain pedal live test).
Requests for Claude:
- FYI: `plajah_audio.wasm` is now at `ABI_VERSION = 22` (`CLAVIS_BASE = 2600`, `ELEKTRA_BASE = 2700`, `MAX_PARAM_ID = 2800`) and `services/opus/opusStreamEngine.ts` was left untouched.


### Forensic Brass (`CORNU`), Strings (`ARCO`), Chord Retrigger (`engine.rs`) & Opus Lab Instant Piano Audition Fixes (2026-12-03)
Changed:
- **`rust/plajah-audio/src/cornu.rs` (Horns & Brass DSP Overhaul)**:
  - Removed destructive **double differentiation (`+12 dB/oct` high-pass)** in bell radiation (`trans = at_bell - refl` followed by `trans - out_x1`) that caused a `29×` volume jump across the horn compass (thin raspy low F2 -> loud hollow sine D5). Replaced with single-order bell transmission -> DC blocker (`pl.out_hp`) × register-leveled acoustic bell projection `pl.rad_k = 0.58 * (f_mid / f_note).powf(0.46).clamp(0.42, 2.45)`.
  - Fixed `CornuVoice::slur()`: now updates `pl.mu` (lip mass), `pl.p_target` (blowing pressure), `pl.rad_k`, `pl.ear_k` (`* 1.12`), resets `pl.ear_period` / `pl.since_ok` / `pl.hi_votes` / `pl.any_cross`, gates ear pitch-trim & slot hunting on `pl.slur_t >= 0.06` so valve/lip glides never corrupt intonation mid-slur, and adds a gentle 28 ms lip-buzz guide (`0.45 * self.buzz`) across partial slurs (eliminating downward horn slur pitch drift: `G4 -> D4` dropped from `+34.0c` to `+8.0c`).
  - Restored natural brass dynamic bloom (`tilt = -0.36 + 1.18 * dyn_now`) and faster fundamental-tracking ear centering (`pt > 0.035`, `ear_k * 1.12`).
- **`rust/plajah-audio/src/arco.rs` (Strings & Violins DSP Overhaul)**:
  - Eliminated pure-derivative nasal resonance on low strings by blending f-hole monopole volume velocity (`0.58 * pr`) + plate dipole (`0.38 * dip`) + **35 Hz DC-blocked** low-body bridge wood coupling (`0.22 * fb_ac`, `Player::fb_dc`) — Violin G3 nasal `h5/h1` dropped from `15.95` to `1.77`, `h2/h1` from `6.41` to `1.19`, and solo quartet voices free cleanly on release (`arco_engine_plays_a_quartet_chord` passes).
  - Capped bow hair ribbon width (`taps <= 14%` of stopped string length `n_stop`), scaled stopped-string bow sound point (`eff_len = 0.35 * n_open + 0.65 * n_stop`, `beta <= 0.24`), and lifted high-register concertmaster projection (`hi_lift = (f / f_ref).powf(0.50).clamp(0.86, 3.25)`) so high E-string violins (`E5–G6`) and high cellos (`C5`) sing clearly instead of collapsing into rosin hiss.
  - Fixed `ArcoVoice::slur()`: retunes torsional waveguide `pl.rl`, sound-point `pl.m_t`/`pl.beta`/`pl.m_r`, string loss `g`/`b`/`pd`, and bow force/speed to the slurred note (eliminating metallic ring-modulation during legato violin passages).
  - Moderated bridge mode Qs (`8.5..25`) and Viola/Cello bridge admittance (`y0: 1.8e-3 / 1.35e-3`) — eliminated Viola open-C3 `-16c` wolf pull (`MIDI 48`: `-16.0c` -> `+2.0c`).
  - Lowered `ArcoRack` `BodyConv` dense-cloud ceiling (`rad_hi: 6400 / 5400 / 4400 / 3400 Hz`, `tilt_db = -10.4`) so unfiltered `4–10.5 kHz` sawtooth fizz no longer bypasses `rad_lp2` on high violins (Violin `E6` `HF` dropped from `0.46` -> `0.29`).
- **`rust/plajah-audio/src/engine.rs`**:
  - Guarded `orch_retrigger` with `&& self.voices[vi].orch.samples() == 0` so staggered string chord onsets (`5–35 ms` apart) never hard-reset already-sounding string voices mid-waveform.
- **`rust/plajah-audio/src/clavis.rs` & `services/opus/orchestraRigs.ts`**:
  - Lowered `CLAVIS` string `b_loss` slightly for richer golden Steinway 2nd/3rd-harmonic sustain; tuned `trumpet` `CN.BRASSINESS = 0.34`, `CN.BELL = 0.56`.
- **`labs/opus/main.ts` & `services/melos/beats/engine/InstrumentHost.ts`**:
  - Added a 1-click **`🎹 Piano Concertos`** button right beside `▶ Enter Concert Hall` in Opus 8.4 Lab to immediately start playback and jump into the `CLAVIS` Concert Grand Piano & Piano Concertos stretch (since the live UTC schedule at afternoon EST may be on an all-orchestral symphony).
  - Bumped WASM cache-bust query to `&rev=4` in `InstrumentHost.ts:53` and installed the rebuilt `services/melos/beats/engine/dsp/plajah_audio.wasm` (`496.4 KB`, `sha256:53af33fa7da3`).
Verified:
- `cargo test --release --manifest-path rust/plajah-audio/Cargo.toml -- cornu arco clavis elektra` -> **19 passed, 0 failed** (8 ignored). *(Note: running the full crate shows 1 pre-existing unrelated failure in untouched `aulos.rs`: `aulos_clarinet_is_odd_and_oboe_is_full`.)*
- `node --test rust/plajah-audio/test/dsp.test.mjs` -> **56 passed, 0 failed** (`27.61 s`).
- `node ./node_modules/tsx/dist/cli.mjs --test tests/choraClavisElektra.test.ts tests/opusEngine.test.ts tests/channelNumbers.test.ts tests/choraOrchestraInstruments.test.ts tests/choraProPresetsAndMidi.test.ts` -> **62 passed, 0 failed** (`8.66 s`).
- `tsc -p tsconfig.opus.json --noEmit` -> **0 errors** in all Opus/Chora files (4 pre-existing unrelated errors in `ShareToPlajahComposer.tsx` and `organizationService.ts`).
- Forensic per-note & slurred-melody WASM audit (`forensic_audit.ts`): **0 flags across all 35 horn/trumpet/trombone notes AND all 5 slurred French horn legato notes** (`+0.0c..+8.0c`, `1.5f/h1 <= 0.01`, `HF 0.039..0.115`), **0 fizz flags on any violin/cello/string note**.
- Real `44.1 kHz` Opus 8.4 acoustic probe (`opus_acoustic_probe.ts`): **0.00% clipping across all 7 works** (`Chopin Raindrop` `-18.7 dBFS` / `RTF 6.58×` / `Piano 0.73`, `Rachmaninoff PC2` `-14.9 dBFS` / `RTF 4.31×` / `Piano 1.00`, `Beethoven Emperor` `-15.9 dBFS` / `RTF 2.28×` / `Piano 0.71`, `Beethoven 5th` `-17.2 dBFS` / `RTF 1.69×`, `Beethoven 9th` `-18.8 dBFS` / `RTF 3.38×`, `Mozart PC21` `-19.9 dBFS` / `RTF 2.79×`, `Generative 3-Mvt Piano Concerto` `-16.6 dBFS` / `RTF 0.99×` / `Piano 0.73`).
- `git diff --name-only services/opus/opusStreamEngine.ts` -> empty (Claude's file completely untouched). No `git push` performed.
Not verified:
- Human ear auditioning in the live browser at `http://127.0.0.1:3319/` after hard-refreshing (`Ctrl+Shift+R`) to pick up `plajah_audio.wasm?abi=22&rev=4` and clicking `🎹 Piano Concertos`.
Requests for Claude:
- None.


### Opus 8.4 — Concert Grand Realism, Full 38-Chair Orchestra (`METALLON` + `CHORUS` ABI v23), Anti-Distortion / 48 kHz Headroom, 10th-Row Orchestra Hall Detroit Acoustics, 3D Concert Hall Stage, Camera Director & Live Broadcast Host (2026-12-03)
Changed:
- **Rust/WASM DSP Core (`ABI_VERSION = 23`, `520.2 KB`, `sha256:68e1cca06900`)**:
  - `rust/plajah-audio/src/clavis.rs`: expanded `EXC_HIST` `96 -> 256` (exact β strike-point comb down to `A0`), dual-layer Stulov wool-felt hammer excitation (warm outer cushion + velocity-compressed hardwood core), pitch-graded steel music-wire loss (`b_loss` `0.14 -> 0.014..0.12`, raising `C4`/`A4` 2nd/3rd harmonic sustain 3–4×), Weinreich two-stage prompt/aftersound trichord decay, woody hammer-shank knock mode, `345 Hz` spruce bridge formant (`belly_hi`), richer sympathetic open-string harp (`Q = 76/88`, pedal bloom `0.115`), and `BOARD_IR_LEN: 4096 -> 2048` (2× faster FFT).
  - `rust/plajah-audio/src/arco.rs`: per-player asynchronous slur speed (`glide_k 0.68..1.38`), zero-feedback 4-tap **Philharmonic Section Desk-Spread Diffuser** in `ArcoRack` (`ens >= 3 || sec >= 3`, bypassed on soloists/quartets), `IR_LEN: 8192 -> 2048` + skipping unused buses `2..3` when `ens == 0` (cuts `violin1`/`cello` init & FFT CPU in half bit-identically).
  - `rust/plajah-audio/src/cornu.rs` & `aulos.rs`: tightened non-legato lip-centering scoop (`-0.6..-2.0c`), pitch-safe `MOD_DYN` bore clamp (`cornu` `[0.80, 1.28]`, `aulos` `[0.78, 1.22]`), fuller dynamic volume/timbre bloom, reduced woodwind release sag (`10c -> 2.8c`).
  - `rust/plajah-audio/src/metallon.rs` (new): **`METALLON`** physical orchestral metallic percussion (`METALLON_BASE = 2800`, 5 models: Piatti Crash Cymbals, Suspended Cymbal Roll/Swell, 36" Tam-Tam Gong with delayed Von Kármán cascade, Forged Steel Triangle, Concert Tambourine).
  - `rust/plajah-audio/src/chorus.rs` (new): **`CHORUS`** physical symphonic SATB Concert Choir (`CHORUS_BASE = 2900`, Rosenberg-LF glottal source + chest fundamental warmth, 5-formant vowel morph `Oo/Oh/Ah/Eh/Mm`, 3 kHz Singer's Formant, auto SATB vocal-tract scaling, choral legato `slur()`, live `CC1` swells).
  - `rust/plajah-audio/src/{params,lib,voice,engine}.rs`, `services/melos/instruments/orchestra/params.ts`, `services/melos/beats/engine/InstrumentHost.ts` (`DSP_ABI_VERSION = 23`, `&rev=5`), `services/melos/beats/engine/dsp/plajah_audio.wasm`, `rust/plajah-audio/test/dsp.test.mjs`.
- **Full 38-Chair Philharmonic Roster, Block-Accurate Articulations, Rubato & Anti-Distortion / 10th-Row Orchestra Hall Acoustics**:
  - `services/opus/{types,orchestraRigs,musicXmlBridge,platformScores,toGrooveDoc}.ts`: expanded from 23 to **38** orchestral chairs (wired `piccolo`, `englishHorn`, `bassClarinet`, `contrabassoon`, `piccoloTrumpet`, `bassTrombone`, `tuba`, `celesta`, `granCassa`, `concertSnare`, `glockenspiel`, `cymbals`, `tamTam`, `triangle`, `symphonicChoir`); upgraded strings/winds/brass/choir to true multi-player Philharmonic sections with `MOD_DYN = 1` and calibrated `QUALITY` for `>= 1.2x–3.6x` 48 kHz headroom.
  - `services/opus/chamberAcoustics.ts`: added `'orchestra-hall-detroit'` (1919 C. Howard Crane shoebox, `38 × 21.5 × 16.2 m`, `RT60 = 2.18 s`); upgraded `projectChairToHall` to true **10th-row listener perspective** with physical front-to-back stage propagation delay (`0..21 ms`), inverse-distance direct-to-hall ratio, deeper warm hall (`revHp 76 Hz`, Beranek bass warmth `175 Hz`, `early * 0.66`, `late * 0.44`); **fixed catastrophic discontinuous limiter step-cliff** (`if (f > 0.835) 0.835 * tanh(...)`) with a smooth **6 ms peak-hold lookahead limiter (`PEAK_CEILING = 0.78`) + C1-continuous soft-knee safety curve (`0.74 -> 0.82`)**; added living concert-hall air & respectful quiet audience room ambience that ducks naturally during loud passages.
  - `services/opus/opusRendererCore.ts`: dedicated `violin1` (14-violin section) and `cello` (10-cello section) chairs for true section legato (`orch_slur`), moved event + articulation dispatch inside the 256-sample (`5.3 ms`) block loop, unlocked all real `ARCO`/`CORNU`/`AULOS`/`METALLON` articulations + Conservatory auto-articulation inference, added shared conductor elastic rubato baton (`conductorRubatoSec`), syncopated Concert Grand pedal automation (`CL.PEDAL`), live `pa_set_mod_wheel` dynamics, per-chair physical stage-depth propagation delay buffers, and automatic tutti headroom scaling.
  - `services/opus/{repertoireCatalog,symphonyComposer,schedule}.ts`: defaulted flagship symphonies & concertos to `'orchestra-hall-detroit'` and enriched Beethoven 9th Finale ("Ode to Joy") + Generative Symphonies with `symphonicChoir`, `piccolo`, `englishHorn`, `tuba`, `trombone`, `cymbals`, `triangle`, and `granCassa`.
- **3D Orchestra Hall · Detroit Stage, Automated Camera Director, Code-Driven Rigged Orchestra & Seated Audience, Projected Art Wall & Live Broadcast Host**:
  - `services/opus/concertCameraDirector.ts` (new): built on Plajah's calibrated `services/cameraRig/rig.ts` (`CameraSpec`, `mmToHfov`), directing 7 calibrated Orchestra Hall shots (`orchestra-wide`, `spotlight-focus`, `conductor-pov`, `piano-profile`, `balcony-vista`, `wings-low`, `brass-choir-risers`) with active-instrument spotlight tracking (`pickLeadChair`) and click-to-lock focus.
  - `services/opus/orchestraHallStage.ts` (new): pure-code Three.js **1919 Orchestra Hall Detroit** architecture (honey-maple stage & curved apron, 4 tiered risers, gilded proscenium arch, coffered ceiling, curved Dress Circle & Grand Balcony, side loge boxes, 5 chandeliers), **behind-orchestra projected classical artwork wall** (`CanvasTexture` synced live to Procedural Atelier / Museum artworks), **contract-skeleton rigged musicians** holding & playing 3D instruments (9-ft Steinway Concert Grand with open lid, bowing violins/violas/cellos/basses, woodwinds, brass, copper timpani, pedal harp, tam-tam, 16-singer SATB choir loft, animated conductor on podium), **240+ GPU-instanced seated audience members** with animated applause clapping, reactive follow-spot + floor halos + click-to-spotlight raycasting.
  - `services/opus/broadcastHost.ts` (new): live broadcast presenter (**Clara Vance · Live from Orchestra Hall**) with work introductions, back-announcements, optional Web Speech API voice + automatic `-9 dB` orchestral gain ducking, and procedural Web Audio stereo **Hall Applause** (`triggerHallApplause`).
  - Wired into `services/opus/index.ts`, `labs/opus/{main.ts,opus.css}`, `components/tv/OpusPlayer.tsx`, and `tests/opusEngine.test.ts`.
Verified:
- `cargo test --release --manifest-path rust/plajah-audio/Cargo.toml -- metallon chorus clavis cornu arco` -> **19 passed, 0 failed** (8 ignored).
- `node --test rust/plajah-audio/test/dsp.test.mjs` -> **58 passed, 0 failed** (`22.2 s`, ABI v23 contract + `CLAVIS`/`ELEKTRA`/`METALLON`/`CHORUS` verified).
- `node ./node_modules/tsx/dist/cli.mjs --test tests/opusEngine.test.ts tests/choraClavisElektra.test.ts tests/channelNumbers.test.ts tests/choraOrchestraInstruments.test.ts tests/choraProPresetsAndMidi.test.ts` -> **63 passed, 0 failed** (`9.67 s`, including new `ConcertCameraDirector` & `OpusBroadcastHost` tests).
- `node ./node_modules/typescript/bin/tsc -p tsconfig.opus.json --noEmit` -> **0 errors** in any Opus, Chora, or `OpusPlayer.tsx` file (4 pre-existing unrelated errors in `ShareToPlajahComposer.tsx` & `organizationService.ts`).
- 48 kHz Headroom & Anti-Distortion Benchmark (`profile_headroom.ts` across 7 works): **0 samples > 0.825 (`0.00%` clipping, zero limiter cliff jumps, `maxJump 0.053–0.081`, Peak `-2.18` to `-7.21 dBFS`)**, `Rachmaninoff PC2` `1.78×` (worst `1.23×`), `Beethoven Emperor` `2.19×` (`1.94×`), `Beethoven 5th` `2.00×` (`1.26×`), `Beethoven 9th Tutti+Choir` `1.39×` (15 simultaneous WASM chairs @ 48 kHz -> `~2.09×` @ 32 kHz), `Mozart PC21` `3.59×` (`2.71×`), `Gen Piano Concerto` `2.27×` (`1.70×`), `Gen 4-Mvt Symphony` `1.79×` (`1.22×`).
- Forensic per-note WASM audit (`forensic_audit.ts`): all 13 `frenchHorn` (`F2–D5`), 8 `trumpet`, 8 `trombone`, 9 `stringOrchestra`, 7 `cello`, and 6 `concertGrand` notes `+0c..+4c` dead-center in tune with zero subharmonics/mode cracks and 3–4× richer Steinway `C4`/`A4`/`E5` harmonics.
- `git diff --name-only services/opus/opusStreamEngine.ts services/melos/direct tests/choraDirect.test.ts` -> empty (protected / Claude files untouched). No `git push` performed.
Not verified:
- Human critical ear listening across all 38 chairs / Orchestra Hall Detroit room distance / live speech host cadence / applause balance at `http://127.0.0.1:3319/`.
Requests for Claude:
- FYI: `plajah_audio.wasm` is now at `ABI_VERSION = 23` (`METALLON_BASE = 2800`, `CHORUS_BASE = 2900`, `MAX_PARAM_ID = 3000`); `services/opus/opusStreamEngine.ts` remains completely untouched.


### Opus 8.4 — Full-Piece Playback Fix, 12 Hourly Indoor/Outdoor Venues, 11-Cam TV Cinematography, Tela Lower Third, Soft British NPR Host, Unique Character Forge Cast, Detailed 3D Instruments, Live Engraved Sheet Music, Smart Home Lighting Sync & LAN Distributed Audio Offload (2026-12-03)
Changed:
- **New Opus Modules**:
  - `services/opus/concertVenues.ts`: 12 hourly-rotating architectural concert halls (**6 Indoor**: Detroit Orchestra Hall, Vienna Golden Hall, Tokyo Cedar Vineyard Hall, Paris Grand Opera Salon, Hamburg Acoustic Wave Hall, Salzburg Baroque Abbey Nave; **6 Outdoor**: LA Concentric Shell, Berkshires Timber Music Shed, Verona Roman Arena, Colorado Red Sandstone Amphitheater, Sydney Harbor Sail Pavilion, Berlin Forest Amphitheater) alternating Indoor ↔ Outdoor each hour.
  - `services/opus/venueStageBuilder.ts`: procedural Three.js architectural geometry & sky/atmosphere builders for all 12 venues, hot-swappable live without rebuilding the musicians.
  - `services/opus/smartLightingSync.ts`: concert-hall reactive lighting solver + opt-in Plajah Smart Home Platform bridge (`services/home/plajahHubClient.ts` Matter/local Hue Bridge + `services/smartLightingService.ts` Hue Cloud / Nanoleaf / Govee / Razer Chroma + `BroadcastChannel('plajah-home-lights')` & `CustomEvent('plajah:opus-lighting-sync')`).
  - `services/opus/telaBroadcastLowerThird.ts`: live television lower-third plate (`OPUS 8.4 TV · <HALL> · POWERED BY TELA`) built directly on Plajah's Tela / Fabula renderer (`services/fabula/lowerThirds.ts` + `components/plajahPixels/engine/core/lowerThirdLayer.ts`), displaying work title, composer, movement, active venue, and musical statistics (kicker pill widened to `840 px` so all 12 hall names + `POWERED BY TELA` fit cleanly without clipping).
  - `services/opus/liveNoteTracker.ts`: $O(\log N)$ live MIDI note sampler (`sampleLiveNotesAt`) driving real note-accurate playing across all 88 piano keys, pianist hand tracking, bowed string fingerboard positions + attack-synced bowing/vibrato/spiccato/pizzicato, trombone 1st–7th slide extension, brass/woodwind articulation, timpani kettle targeting, and harp sweeps.
  - `services/opus/instrumentModels3D.ts`: museum-grade procedural 3D instruments (carved figure-8 Stradivarius violins/violas/cellos/basses with f-holes, bridges, chinrests, 4 pegs & strings; `LatheGeometry` flared brass bells, coiled French horns with rotary valves, 3-valve trumpets, slide trombones, tubas; silver flutes with 11 key cups, maple bassoons with S-bocals; 24-string pedal harps; hammered copper Dresden timpani; Gran Cassa; 36" bronze Tam-Tam; 9-ft Steinway Model D with 88 individual hinged keys & live music rack).
  - `services/opus/sheetMusicEngraver.ts`: procedural double-page `512×320` engraved sheet music `CanvasTexture`s (`conductor`, `violin`, `lowStrings`, `winds`, `brass`, `piano`) rendering the actual work title, composer, movement, clefs, barlines, real sounding notes & active measure highlight on every 3D music stand, conductor podium, and Steinway rack.
  - `services/opus/distributedAudioRelay.ts`: Smart TV hardware profiler (`assessLocalAudioCapability`), lossless 16-bit PCM WAV codec (`encodeStereoPcm16Wav`/`decodeStereoPcm16Wav`), IndexedDB pre-bounced WAV cache (`plajah-opus-bounced-v1`), and `OpusDistributedAudioPlayer` pulling lossless stereo WAV chunks from a viewer's PC/Phone LAN Compute Host with 0% WASM CPU load on the TV.
- **Updated Modules & UI**:
  - `services/opus/orchestraHallStage.ts`: 24-identity diverse Character Forge sculpted cast built from `buildHumanAnatomy` (`services/argilla/creature/human.ts`) + MediaPipe 468-vertex canonical face sculpted per identity via `LM` anatomical groups (`services/vtuber/rigBuilder/arkitShapes.ts`) — unique skin tones, facial landmarks, iris colors, 10 hairstyles, spectacles, facial hair, pearl earrings, and heights/builds; wired 12 venues, museum instruments, live note-accurate playing, live engraved sheet music, and reactive concert lighting.
  - `services/opus/concertCameraDirector.ts`: upgraded to 11 live broadcast concert cameras (`CAM 1`..`CAM 11`, crane/jib, steadicam dolly rail, 66 mm soloist telephoto, piano 88-key close-up, conductor reverse, violin rake, brass/choir risers, stage wings, balcony/sky panorama, audience silhouette) with live director multi-cam cuts.
  - `services/opus/broadcastHost.ts`: locked consistent British/Irish NPR-style female `SpeechSynthesisVoice` (`localStorage` `voiceURI`), soft intimate prosody (`volume = 0.48`, `rate = 0.87`, `pitch = 0.94`), live television broadcast scripts acknowledging the TV broadcast & active concert hall, plus hourly venue-switch announcements.
  - `services/opus/conservatoryNotes.ts`, `services/opus/index.ts`, `services/home/distributedComputeService.ts` (added `'opus-audio-offload'` workload type).
  - `opus-lab.vite.config.mjs`: added same-origin CORS-free `/api/opus/art-img?url=...` museum proxy + live Node.js Rust/WASM ABI v23 LAN Distributed Compute Host (`GET /api/opus/compute/status` + `POST /api/opus/compute/render-chunk` running `OpusRendererCore`).
  - `labs/opus/{main.ts,opus.css}` & `components/tv/OpusPlayer.tsx`: fixed premature 16 s piece cutoffs (monotonic `ctx.currentTime` `getTruePlaybackTimeSec()` + `engine.onWorkEnded`), restored 18 s CORS-free museum/procedural artwork cycling and 12 s Conservatory card cycling with progress bar, and wired all 12 venues, 11 cams, Tela lower third, Smart Home light sync toggle, and Audio Compute Mode selector (`Auto` / `Local WASM` / `LAN Compute` / `Bounced Stream`).
  - `tests/opusEngine.test.ts`: added unit tests for 12 venues, synchronized lighting cues, 11-cam cinematography, TV host/voice locking, live note kinematics & trombone slide positions, Tela lower third, sheet music engraving parts, Smart TV capability detection, and 16-bit PCM WAV codec.
Verified:
- `node ./node_modules/tsx/dist/cli.mjs --test --test-concurrency=1 tests/opusEngine.test.ts tests/choraClavisElektra.test.ts tests/channelNumbers.test.ts tests/choraOrchestraInstruments.test.ts` -> **57 passed, 0 failed, 0 skipped** (`14.00 s`, including real WASM RTF > 1.25× & all new suites).
- `node ./node_modules/typescript/bin/tsc -p tsconfig.opus.json --noEmit` -> **0 errors** across all Opus, Chora, Smart Home, and `OpusPlayer.tsx` files (only 6 pre-existing unrelated errors in `ShareToPlajahComposer.tsx`, `organizationService.ts`, and `services/tela/designs/eras/*`).
- End-to-end live LAN Distributed Audio Compute Host smoke test against `http://127.0.0.1:3319`:
  - `GET /api/opus/compute/status` -> HTTP 200 (`ready: true`, `abiVersion: 23`, `cpuCores: 22`, `plajah_audio.wasm`).
  - `POST /api/opus/compute/render-chunk` -> HTTP 200, returned `352,844` bytes of valid 16-bit 44.1 kHz stereo `RIFF....WAVE` audio (`88,200` frames, `peak 0.5943`, `rms 0.1096`, `rtf: 2.53×`, plus `X-Opus-Telemetry` chair levels & active rigs).
- Live browser verification on `http://127.0.0.1:3319/` (`08074950-4467-4a6b-8cfe-c63e136d373c`): zero JS/WebGL/WASM/museum-image CORS errors; verified 12-hall dropdown + outdoor Hollywood Bowl shell switch + return to Detroit Orchestra Hall, Cam 5 piano/violin close-up (distinct Character Forge faces, detailed 3D instruments, stands, Steinway keys), Tela Broadcast Lower Third canvas overlay (and widened kicker pill from `575` -> `840 px` after spotting Detroit label clipping in screenshot), Conservatory card cycling & progress bar, and CORS-free Met museum artwork switching.
- `git diff --name-only services/opus/opusStreamEngine.ts services/melos/direct tests/choraDirect.test.ts` -> empty (protected / Claude files untouched). No `git push` performed.
Not verified:
- Physical Smart Home bulb sync (Matter / Philips Hue Bridge / Nanoleaf / Govee hardware), cross-device physical Smart TV -> PC LAN Wi-Fi streaming over a real home router, and human critical ear auditioning of the full-length playback, British female Web Speech voice timbre, and hall acoustics at `http://127.0.0.1:3319/`.
- Optional cloud neural voice (`services/onair/voice.ts` ElevenLabs) was intentionally NOT enabled without explicit user consent per house rules.
Requests for Claude:
- None (`services/opus/opusStreamEngine.ts` remains completely untouched).


### Opus 8.4 — Playkit Character Designer Orchestra Cast, Unobstructed Cam 5 Pianist Tight Shot, Plajah Lighting Director Song Cues, 96 Complete CC0 OpenScore Symphonies & CLAVIS Piano Mechanics / Organic Treble / Deep A0 Bass (2026-12-03)
Changed:
- **Playkit Character Designer Orchestra Cast (`services/opus/orchestraAvatarCast.ts` [new], `services/opus/orchestraHallStage.ts`, `services/opus/index.ts`, `opus-lab.vite.config.mjs`)**:
  - Hydrates real Plajah Character Designer `SkinnedMesh` avatars (`/games/apex/avatar/body.glb` + `kit.json`, `refineHead(m, 1)`, all 10 delighted photographic turntable-head looks from `lookHeads.json` placed on Conductor, Concert Grand Pianist, Violin I #1–3, Principal Cello, Principal Viola, Principal Violin II, Horn & Trumpet, plus 24 additional unique fitted `LOOKS` across the remaining orchestra).
  - Dresses every musician in tailored formal Symphony Concert Black (`shirt-white`/`blouse-linen`/`turtle-charcoal` + `blazer-black` + full-length `trousers-black` + formal shoes via `AvatarDresser`), clones independent `MeshPhysicalMaterial` + eye materials per musician for `applySkinTexture` / `applyEyeLook`, bakes static `body_*`/`sculpt_*`/`likeness` morphs into vertices while keeping 26 live FACS channels (`FaceDriver`), mounts detailed 3D instruments/bows/baton/mallets, and drives live two-bone arm/leg IK (`ContractPoser`) synced to sounding MIDI notes.
  - Added `/games/apex/avatar/*` static serving and same-origin `/api/opus/score-file?url=...` proxy to `opus-lab.vite.config.mjs`.
- **Unobstructed Cam 5 Pianist Tight Shot (`services/opus/instrumentModels3D.ts`, `services/opus/orchestraHallStage.ts`, `services/opus/concertCameraDirector.ts`, `labs/opus/opus.css`)**:
  - Re-oriented the 9-ft Steinway Concert Grand rim, strings, and propped lid (`lidPivot` hinged on `+X` bass spine, opening `-X` toward the audience), positioned the piano in an authentic downstage-left soloist corridor (`[-0.82, 0.85, -2.55]`, `rotation.y = 1.26`), kept piano/pianist visible whenever Cam 5 (`piano-profile`) is active, and aimed Cam 5 from the Carnegie Hall treble-cheek vantage (`[-1.85, 2.18, -0.92]` -> `[-1.32, 1.68, -2.68]`, `44 mm`) framing the Playkit Pianist's face, both hands, and 88 ivory/ebony keys with zero lid/violinist occlusion.
  - Raised `.host-banner` clearance (`bottom: 164px`) cleanly above the Tela lower third.
- **Plajah Lighting Director Song-Structured Show (`services/opus/smartLightingSync.ts`, `services/opus/orchestraHallStage.ts`)**:
  - Compiled a genuine multi-act Plajah `LightShow` (`Cue[]`, `FixtureState[]`, `evaluateShow` from `services/lightShowEngine.ts`) per work across 5 stage/house zones (`front-key`, `stage-wash-l`, `stage-wash-r`, `back-rim`, `house-chandeliers`) driving dual theatrical stage wash lights (`stageWashLeft`/`stageWashRight`), `backRimLight`, `followSpot`, house chandeliers, `plajah-ld-screen-sync` BroadcastChannel, and Plajah Smart Home lighting sync.
- **96 Complete CC0 Full-Orchestra Symphonies in Chora's Score Library (`services/scoreCatalog.ts`, `scripts/scores/{buildScoreCatalog,appendOpenScoreOrchestra}.mjs`, `public/scores/catalog.json`, `services/opus/platformScores.ts`, `labs/opus/main.ts`)**:
  - Pulled all **96 complete CC0 1.0 `.mxl` full-orchestra symphony & concerto movements** from OpenScore Orchestra (`MarkGotham/Hauptstimme`: Beethoven Symphonies 1–9 complete, Brahms 1–4 complete, Bach Brandenburg 3 & 4 + B Minor Mass, Bruckner 5, Amy Beach Gaelic Symphony, Haydn 104, Schubert 5, Lili Boulanger), expanding `public/scores/catalog.json` from `3,292 -> 3,388` scores and adding a `'symphonies'` shelf + 1-click **`🎻 Full Symphonies (96)`** button in Opus Lab.
- **CLAVIS Piano Mechanics, Organic High Treble & Deep `A0–C3` Bass Showcase (`rust/plajah-audio/src/clavis.rs`, `services/melos/beats/engine/dsp/plajah_audio.wasm`, `services/melos/beats/engine/InstrumentHost.ts`, `services/opus/{orchestraRigs,repertoireCatalog,schedule}.ts`, `labs/opus/main.ts`)**:
  - Added real **Damper Pedal Rail Mechanics** (`prev_pedal` transitions -> 74 Hz wooden lyre thump + 255 Hz felt-lift whoosh + sympathetic harp excitation on press; 128 Hz felt settle thud on release; key-up damper settle click in `engage_damper`).
  - Replaced pure-sine high-treble `sing_modes` (`C5–C8`) with softly detuned paired singing modes, stiff-steel inharmonic duplex partials, wool-felt hammer impact burst, register-scaled woody hammer-shank knock, and steeper realistic upper-octave `t60` damping.
  - Added fortissimo bass tension pitch-glide (`A0–C3`) and lowered `belly_lo` to `84 Hz`, lowered `concertGrand.floor` `28 -> 21` (`A0`), bumped WASM cache-bust `&rev=5 -> &rev=6`, and added **`pd-rachmaninoff-op3-2`** (*Rachmaninoff: Prelude in C♯ minor, Op. 3 No. 2 — "The Bells of Moscow"*) + 1-click **`🔊 Bass Grand (A0)`** button jumping straight to Cam 5.
- **Tests**: `tests/opusEngine.test.ts` (added unit tests for `pd-rachmaninoff-op3-2` `A0–F♯6` compass, `buildOpusConcertLightShow` multi-cue transitions, 34 unique Playkit `ORCHESTRA_PLAYKIT_LOOK_IDS` & formal trousers concert outfit, and 96 CC0 `OPENSCORE_ORCHESTRA` symphonies in `catalog.json`).
Verified:
- `cargo test --release --manifest-path rust/plajah-audio/Cargo.toml -- clavis --nocapture` -> **3 passed, 0 failed**.
- `npm run audio:build` -> `plajah_audio.wasm` built cleanly (`523.8 KB`, `ABI_VERSION = 23`).
- `node --test rust/plajah-audio/test/dsp.test.mjs` -> **58 passed, 0 failed**.
- `node ./node_modules/tsx/dist/cli.mjs --test --test-concurrency=1 tests/opusEngine.test.ts tests/choraClavisElektra.test.ts tests/channelNumbers.test.ts tests/choraOrchestraInstruments.test.ts` -> **58 passed, 0 failed, 0 skipped**.
- `node ./node_modules/typescript/bin/tsc -p tsconfig.opus.json --noEmit` -> **0 errors** in all Opus, Chora, Playkit, Lighting Director, and Score Catalog files (6 pre-existing unrelated errors remain in `ShareToPlajahComposer.tsx`, `organizationService.ts`, and `services/tela/designs/eras/*`).
- Live browser verification on `http://127.0.0.1:3319/` (`08074950-4467-4a6b-8cfe-c63e136d373c`):
  - Zero HTTP 4xx/5xx errors; zero JS/WebGL/WASM errors; `/games/apex/avatar/body.glb`, `kit.json`, delighted `heads/*.webp`, `skins/*.jpg`, `/scores/catalog.json`, and `plajah_audio.wasm?abi=23&rev=6` all returned HTTP `200`.
  - Verified **`🎻 Full Symphonies (96)`** streamed and played **Bach: Brandenburg Concerto No. 3, BWV 1048 — Movement I (`5m 30s · 12,429 notes`)** cleanly with 0 gaps.
  - Verified **`🔊 Bass Grand (A0)`** (`pd-rachmaninoff-op3-2`) on **Cam 5 (`piano-profile`)** (`final_step_112.png`): Playkit Character Designer pianist (`counsel`) in crisp 3/4 profile with delighted photographic head & formal black blazer/trousers, both hands over the 88 ivory & ebony keys, zero rim/lid/violinist occlusion, formal black trousers on background violinists, deliberate dual-tone Lighting Director stage lights, and unclipped `OPUS 8.4 TV · VIENNA GOLDEN HALL · POWERED BY TELA` lower third.
- Protected/Claude files check (`git diff --name-only services/opus/opusStreamEngine.ts services/opus/hostCast.ts services/opus/hostVoiceLines.ts services/melos/direct tests/choraDirect.test.ts`) -> empty; Claude's active `broadcastHost.ts` / `scripts/opus/*` voice-line work untouched. No `git push` performed.
Not verified:
- Human critical-ear listening of the upgraded `CLAVIS` damper-pedal lyre thump / felt lift whoosh, organic `C5–C8` high treble, and `A0–C♯1` copper-wound bass pitch-glide on physical studio monitors/headphones, plus physical Smart Home bulb sync on real Hue/Matter hardware.
Requests for Claude:
- None (verified `labs/opus/main.ts`, `components/tv/OpusPlayer.tsx`, and all 12 `HALL_PLACES` venue keys remain 100% compatible with your ongoing `broadcastHost.ts` / `hostCast.ts` / `hostVoiceLines.ts` voice-line integration).


### Opus 8.4 — Acoustic Orchestra Realism Fix (3D-CT LYRA Strings/Reeds/Brass + Un-Chorused ARCO + 10th-Row Hall Reverb), Smooth Host Under-Music Mix, Unstuck Auto Broadcast Director, Dark Theatrical Concert Lighting & Camera Depth of Field (2026-12-03)
Changed:
- **Root-Cause Acoustic Realism & Reverb Fix (`services/opus/{orchestraRigs,opusRendererCore,chamberAcoustics}.ts`, `tests/opusEngine.test.ts`)**:
  - Measured why orchestra instruments sounded dry and synth-like compared to `CLAVIS` piano:
    1. `ChamberAcousticsEngine` was double-attenuating FDN injection (`0.28`) and return (`0.44`), yielding **`-15.3 dB` wet/dry** (practically anechoic!). Recalibrated injection (`0.44`), early reflections (`0.76`), and 16-ch Hadamard FDN return (`0.62`) -> authentic 10th-row concert bloom (**Detroit Orchestra Hall `-2.2 dB` wet/dry, Golden Musikverein `-1.2 dB`, Leipzig Stone Nave `+1.2 dB`, Vienna Chamber Salon tighter**).
    2. `ARCO` strings with `AR.QUALITY: 0.16..0.18` + `AR.SECTION >= 5` / `AR.ENSEMBLE: 4` triggered `ArcoRack`'s 4-tap LFO chorus (`6.1..21.3 ms`), adding a 1980s string-synth comb-filter swirl, while `CORNU` trumpet (`H4: -57 dB`) and `AULOS` oboe (`H2: -35 dB`) collapsed toward sine waves.
    3. Routed `violin1` (`lyra-1715-cremona-titian`), `violin2` (`lyra-cinematic-quartet-swell`), `viola` (`lyra-viola-orchestral`), `cello` (`lyra-1734-guarneri-cello`), `oboe` (`lyra-oboe-pastoral-solo`, `H2: 0 dB`, `+0c`), `englishHorn` (`lyra-english-horn-chamber`), `frenchHorn` (`lyra-heroic-cuivre-horns`), `trumpet`/`piccoloTrumpet` (`lyra-trumpet-symphonic-fanfare`, +40 dB richer H3–H6), `trombone`/`bassTrombone` (`lyra-trombone-chorale`), and `tuba` (`lyra-tuba-brass-quintet`) onto Plajah's full-harmonic 3D-CT/lip-reed/double-reed `LYRA` physical models inside `plajah_audio.wasm`, kept `contrabass`/`stringQuartet`/`stringOrchestra`/`pizzicato`/`spiccato` on un-chorused `ARCO` (`AR.ENSEMBLE <= 2`, `AR.SECTION <= 2`, `AR.DEEP >= 0.78`), opened `AULOS` flute/clarinet/bassoon breath dynamics (`0.66`), disabled inner-string pooling so Violin I/II/Viola/Cello render independently, and wired `lyra_slur` legato overlap + gentle vibrato bloom (`mod_wheel <= 0.22`).
- **Smooth Non-Repeating Host Balance (`labs/opus/main.ts`, `components/tv/OpusPlayer.tsx`)**:
  - Set `broadcastHost.voiceVolume = 0.42` (tucked gently under the music) and changed `onDuckAudio` from a heavy `-9.4 dB` slam (`0.34`) to a silky `-1.7 dB` kiss (`0.82`, `0.75 s / 1.05 s` ramp) so the orchestra stays clearly audible.
  - Stopped stepping on bar 1 when starting/switching pieces (visual Tela Lower Third identifies the piece silently), added 32 s cooldown + text deduplication (`announceHostSmoothly`), and timed intermission transitions to let the host outro finish naturally into a `2.8 s` crossfade. (Claude's `broadcastHost.ts`, `hostCast.ts`, `hostVoiceLines.ts` remain untouched.)
- **Unstuck Auto Broadcast Director (`services/opus/concertCameraDirector.ts`, `labs/opus/main.ts`)**:
  - Added `cueOpeningShot(shotId)` so clicking `🔊 Bass Grand (A0)` opens immediately on Cam 5 Pianist Tight Shot while keeping `#sel-camera` in live `'auto'` Broadcast Director mode (`preserveOpeningShot` guards `startOrTransition`), and varied solo-piano auto-shot rotations across crane, dolly, wings, balcony, audience, and Cam 5.
- **Dark Moody Concert Lighting & Real Camera Depth of Field (`services/opus/orchestraHallStage.ts`)**:
  - Dimmed ambient `hemiLight` (`0.16..0.30`), `frontFaceKey` (`0.22..0.44`), `stageFill`, and auditorium `houseLights` (`0.8..8.0` during music, blooming to `32` during applause) while dramatically boosting `followSpot` (`92..190`), visible volumetric beam cone (`opacity 0.14..0.38`), saturated dual-zone Lighting Director washes (`stageWashLeft`/`stageWashRight` `40..124`), and `backRimLight` (`1.15..2.80`).
  - Added live auto-focus cinematic Depth of Field via Three.js `EffectComposer` -> `RenderPass` -> `BokehPass` -> `OutputPass` (focal distance locked to camera target; aperture & maxblur scale physically with lens focal length).
Verified:
- `node ./node_modules/tsx/dist/cli.mjs --test --test-concurrency=1 tests/opusEngine.test.ts tests/choraClavisElektra.test.ts tests/channelNumbers.test.ts tests/choraOrchestraInstruments.test.ts` -> **58 passed, 0 failed, 0 skipped**.
- `node ./node_modules/typescript/bin/tsc -p tsconfig.opus.json --noEmit` -> **0 errors** across all Opus/Chora/Playkit/Postprocessing files.
- 48 kHz WASM benchmark: Mozart K. 525 `3.32×` RTF (`-2.2 dBFS`), Beethoven 5th `1.74×` (`-2.2 dBFS`), Rachmaninoff Op. 3 No. 2 `2.32×` (`-7.2 dBFS`), 10-chair Generative Symphony `2.10×` (`-2.9 dBFS`).
- Live browser verification on `http://127.0.0.1:3319/` (`08074950-4467-4a6b-8cfe-c63e136d373c`, `final_step_130.png`): zero JS/WebGL/`BokehPass`/4xx/5xx errors; confirmed `#btn-bass-piano` kept `#sel-camera = "auto"`, opened on `CAM 5`, stayed silent on bar 1 (no host overlap), and automatically switched to `CAM 3 · DOLLY TRACK`; visually confirmed dark moody crimson/amber/indigo theatrical lighting, volumetric spotlight halo, and foreground `BokehPass` Depth of Field defocus on Berkshires Pavilion (Outdoors).
Not verified:
- Human critical-ear listening of the upgraded `LYRA` 3D-CT Cremonese strings / brass / oboe + `-2 dB` concert hall reverb + `-1.7 dB` under-music host mix on speakers/headphones.
Requests for Claude:
- None.
