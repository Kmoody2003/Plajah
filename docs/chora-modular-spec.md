# Chora Modular: ensembles you build yourself

Status: Phase 1 is built on `claude/modular-ensemble` and has not been pushed. This document is the design for the whole thing. The "Phase" notes mark what exists today and what comes later.

Chora Modular lets anyone build their own instrument or effect from modules joined by cables, much like Reaktor. A single patch system covers both:

- **Instruments** take notes, play polyphonic voices and appear in the instrument factory next to VOLTA, LYRA, FULGUR and the rest.
- **Effects** take audio in, from a track insert, a send or the master, and appear in the FX device browser under **Modular**.

A finished patch is an **ensemble**. Each ensemble has two faces:

1. **The front panel.** Up to 16 macro knobs (8 on an FX insert) with good names and ranges. This is all most people ever touch. Starter ensembles open on their front panel.
2. **The patch canvas.** The modules, the cables and every module's own knobs. This is where ensembles get built and taken apart.

---

## 1. How it runs: one processor, no JS audio nodes

An ensemble never becomes a web of Web Audio nodes. It is compiled into a single Rust graph (`rust/plajah-modular`), and that graph runs inside the processor that already exists:

| Mode | Host | How the patch gets there |
|---|---|---|
| Instrument | `plajah-audio` engine (the instrument worklet, `pa_*` ABI 28) | `pa_modular_load(ptr, len)` reads the compiled blob from the upload buffer. A loaded graph replaces the voice engine for that instrument. |
| FX | `plajah-fx` / The Pressing (ABI 6), device kind **60 `modular`** | The blob goes through the existing `ir_begin / ir_write / ir_end` upload path, the same one convolution IRs use. |

One graph has no per-module JS, no cross-thread hop per cable and no per-block allocation. The offline renderer (`services/melos/beats/render.ts`) loads the same wasm with the same blob, so a bounce uses the same code as live playback.

### 1.1 The compiled graph

`Graph::compile(spec)` does the following:

1. **Decode and check** every module kind, port index and parameter count. A bad blob returns `CompileError` and the old instrument keeps playing.
2. **Order** the modules. An iterative depth-first search starts at the modules with nothing feeding them, and the result is reversed post-order. Any cable that closes a loop becomes a **feedback cable**.
3. **Feedback cables** read from a ring buffer that is exactly **Q = 32 samples** late. Loops are allowed anywhere (FM feedback, delay networks, self-patching) and are never silently broken.
4. **Voicing** spreads forward from `Note In` until nothing changes:
   - A module fed by anything polyphonic becomes polyphonic and keeps one copy per voice.
   - Modules that are mono by nature (`Out`, `Audio In`, `Delay`, `Reverb`, `Compressor`) **sum the voices** at their input.
   - A module can be forced to poly or mono with `voice` (0 auto, 1 poly, 2 mono).
5. **Inputs** with no cable use their default value, or are **normalled** to another input. Right is normalled to left, so a mono cable into a stereo effect feeds both sides. Several cables into one input are summed, each scaled by its own `amount`.

### 1.2 Same output at any block size

Live playback runs in 128-frame blocks, offline renders use bigger blocks, and native hosts use anything at all. Phase 1 guarantees that the output is **bit-identical** whatever the block size:

- Processing is cut into segments that never cross a multiple of Q (an absolute sample position) and that also split at every scheduled event (note on, note off, parameter change).
- Control-rate work (`update()`: coefficient maths, envelope stage changes, LFO steps) runs only on Q boundaries, or when a voice starts fresh.
- The feedback delay is exactly Q, so a loop sees the same history whatever the block size.
- Note offs carry their sample offset (`pa_note_off_offset`), the same as note ons.

Tests check this. In Rust, block sizes of 128, 1024 and random sizes match bit for bit. In TS, a live 128-frame worklet run matches a scheduled offline run, and SIMD matches scalar, for every starter.

### 1.3 Voices

An ensemble sets `voices` (1–16).

- **Allocation:** the lowest free voice is used first. If none is free, the oldest released voice is taken, and if every voice is held, the oldest is stolen.
- **`voices: 1`** plays mono legato: a new note moves the pitch and gate without resetting envelopes.
- **Retiring a voice:** once its gate is off and every poly module reports `idle()` (for example, the envelope has finished its release), the voice is freed and costs nothing.

### 1.4 Macros

There are up to 16 macros per ensemble. Each one has **bindings** `(module, param, min, max, curve)`, where the curve is linear, exponential or stepped. One macro can drive several parameters at once, such as cutoff up while resonance goes down. Moving a macro writes the bound parameters at the next control tick. Nothing recompiles.

### 1.5 Editing while it plays

`applyModularPatch` (`services/melos/instruments/modular/host.ts`) compares the new ensemble with the one already loaded:

- **Same topology** (same modules, kinds and cables): parameters and macros are sent one by one, through `pa_modular_param` for an instrument or `fx_set_param(16 + module·64 + param)` for FX. There is no click and no reload.
- **Anything structural** (a module or cable added or removed): the blob is recompiled and reloaded. Phase 2 will carry voice and delay-line state across a reload when the module ids match.

---

## 2. Modules

### 2.1 Phase 1 core (built)

There are 21 kinds. Rust (`kinds.rs`) and TS (`catalog.ts`) share one signature file, `rust/plajah-modular/catalog.sig`, and a test fails if they drift apart.

| Kind | Module | Ports in → out | Notes |
|---|---|---|---|
| 0 | **Out** | L, R → | Sums all voices; level |
| 1 | **Note In** | → pitch, gate, velocity, mod wheel | The voice source; bend range |
| 2 | **Audio In** | → L, R, Side L, Side R | FX input; sidechain pair |
| 3 | **Oscillator** | pitch, pitch mod, phase mod, width mod → out | PolyBLEP saw/pulse, triangle, sine; octave, fine, PW |
| 4 | **FM Operator** | pitch, phase mod, amp → out | Sine at a ratio, with self-feedback |
| 5 | **Noise** | → white, pink | |
| 6 | **Filter** | in, cutoff mod, res mod → out, LP, BP, HP | Zero-delay SVF; LP/BP/HP/notch; 12/24 dB; drive; key tracking |
| 7 | **Envelope** | gate, velocity → env | ADSR with velocity amount |
| 8 | **LFO** | rate mod, reset → ±, 0..1 | Sine/tri/saw/square/S&H; free or locked to the song |
| 9 | **Amp** | in, CV → out | VCA |
| 10 | **Mixer** | A–D → out | Four levels and a master |
| 11 | **Math** | A, B → out | add, sub, mul, min, max, compare, abs, quantise to semitone, S&H; ×scale + offset |
| 12 | **Value** | → out | A constant: bind it to a macro to send a knob anywhere |
| 13 | **Step Sequencer** | clock, reset, transpose → pitch, gate, velocity | 16 steps, on the song clock or an external clock, swing. Stateless against the transport, so it starts in the right place on any bar |
| 14 | **Shaper** | in, drive mod → out | Soft clip, wavefold, hard clip, bit crush, rectify |
| 15 | **Delay** | L, R, time mod, feedback mod → L, R | Up to 2.5 s; synced/free; ping-pong; darkening feedback |
| 16 | **Reverb** | L, R → L, R | Eight-line FDN with Hadamard mixing, pre-delay, damping |
| 17 | **Compressor** | L, R, key → L, R, duck | Keyed when Key is patched; Duck is a CV output |
| 18 | **Follower** | in → env | Envelope follower |
| 19 | **Slew** | in → out | Glide and lag |
| 20 | **Pan** | in, pan mod → L, R | Equal power |

Signals are plain floats. The UI marks each port's kind with a colour: audio, CV, gate or pitch (pitch is MIDI note numbers, so `60` is middle C and `+12` is up an octave). Any port can be patched into any other, and a kind mismatch is a hint, never a block.

### 2.2 Engine wrappers (external modules, kinds ≥ 200)

`plajah-modular` exposes an `ExternalFactory` trait. A host registers extra module kinds, and the graph treats them exactly like core modules.

- **Every Pressing FX device is a module (built).** `plajah-fx` registers kind `200 + pressingKind` for all of its devices. The `Amp in a Room` starter uses **kind 240 (`amprig`)** with an FDN reverb after it.
- **The guitar-rig amp/cab block (planned).** When the guitar-rig-rack session lands the standalone FULGUR/LYRA amp and cab as Pressing kinds (planned for 47–59), they become modules **247–259** with no further work. The TS side picks them up through `registerPressingModules(DEVICES, RUST_KINDS)`, which builds module specs from each device descriptor's params.
- **Instrument engines as voices (Phase 2).** `plajah-audio` registers VOLTA, LYRA, FULGUR, GRAVIS, KLASMA, TONOS and the brass and sax cores as poly source modules. Each has inputs for pitch, gate and velocity plus its main mod destinations, and stereo outputs. The engine instance runs in "voice-slave" mode, with its own allocator off and one engine voice per ensemble voice. That gives "FULGUR string into the modular filter and delay", or "LYRA body excited by a modular noise burst".

### 2.3 Phase 2 and later

| Module | Phase | Notes |
|---|---|---|
| Wavetable oscillator | 2 | Mip-mapped tables from the Plajah set plus user tables; position input |
| Physical oscillators | 2 | Karplus string, modal bar and tube, sharing LYRA/TONOS cores |
| Sample player | 2 | Reads a sample from the track's sample pool through the same upload path; start/loop/pitch inputs; velocity layers via MEKA kits |
| Granular | 2 | Grains over a sample or over live Audio In (a ring buffer); density, size, spray, pitch |
| Multimode delay / tape / pitch shift | 2 | |
| Gate / expander / limiter / multiband | 2 | Dynamics beyond the comp |
| Logic: clock divider, counter, trigger, comparator, flip-flop, quantiser to the song key | 2 | |
| Euclidean and probability sequencers, a pattern from a MEKA lane | 2 | |
| Macro out / sub-ensemble ("macro module") | 3 | **Nested ensembles are not supported in Phase 1.** Phase 3 adds them by flattening at compile time, so they cost nothing at runtime |
| Scope / tuner / meter taps | 2 | Read-only taps the panel polls; no audio effect |

---

## 3. Instrument mode and FX mode

`mode` is part of the ensemble:

- **`instrument`**: has a `Note In`. Voices are from 1 to 16. It is created from the factory (`type: 'modular'`, the MODULAR card in teal `#14B8A6`) and plays from clips, the piano roll, a MIDI keyboard or the computer keys, just as VOLTA does.
- **`fx`**: has an `Audio In`. It runs mono with no voices. A `Note In` inside an FX patch is allowed, so a keyboard can play an effect's pitch, but Phase 1 FX inserts are not sent notes.

The places an FX ensemble can live are the same as for any Pressing device:

| Where | Audio In L/R | Side L/R |
|---|---|---|
| Track insert | The track's signal at that point in the chain | The sidechain source (Phase 2: picked in the device header) |
| Send / return bus | The summed send | Same |
| Master | The mix | Same |

**Sidechain:** the ports exist now (`Audio In → Side L/R`, `Compressor → Key`) and are zero today. Phase 2 adds a second input to the Pressing worklet. The engine already passes four audio channels in `Ctx.audio`, so only host routing is missing.

The FX device exposes 11 parameters to automation and the rack: **Ensemble** (which starter), **Mix**, **Output** (dB) and **Macro 1–8**. Automation lanes, MIDI learn and the device's own presets all work through these, like any other device.

---

## 4. Saving and sharing

### 4.1 The ensemble document

```ts
{
  format: 'plajah.ensemble', version: 1,
  id, name, mode: 'instrument' | 'fx', voices,
  modules: [{ id, kind, x, y, params: number[], voice?, label?, device? }],
  cables:  [{ id, from: { module, port }, to: { module, port }, amount }],
  macros:  [{ label, value, bindings: [{ module, param, min, max, curve }] }],
  description?, author?, tags?, color?
}
```

- **Instrument track:** `track.instrument.patch` is `serializeModularPatch({ ensemble })`. It saves with the groove document, syncs like every other patch and co-edits like any patch.
- **FX instance:** `FxInstance.params` holds the 11 automatable values, and `FxInstance.data.ensemble` holds a custom ensemble when someone has edited one. Without `data`, the **Ensemble** parameter picks a starter.
- **Wire format to Rust:** `compileEnsemble()` produces an f32 blob: a header (`MAGIC 7341, VERSION 1, mode, voices, counts`), then modules, cables, bindings and macro values. Module ids become dense indices at compile time, so editing the canvas never renumbers anything the user sees.

### 4.2 Share codes and presets

- `ensembleShareCode(e)` returns `PJE1.` followed by the base64url JSON. Pasting it into the canvas loads the ensemble, and `parseShareCode` checks it fully with `validateEnsemble` before anything compiles.
- `missingEngines(e)` lists the external modules an ensemble needs that this build does not have, so a patch shared from a newer build says what it is missing instead of failing silently.
- **Preset hub (Phase 2):** ensembles join the Chora preset library as their own kind, with author, tags and a front-panel thumbnail. They follow the existing rule for user presets (cloud-saved, owner or org-visible, shareable link), and rights follow the Chora preset terms.

---

## 5. Where ensembles show up in Chora

- **Instrument factory** (`instrumentFactory.ts`): a **MODULAR** card. A new track opens the *Mono Bass* starter, and the panel's starter picker switches between the five instrument starters or starts a blank patch.
- **FX device browser** (`DeviceBrowser.tsx`): a **Modular** category after Amp. **Modular** is one device whose presets are the five FX starters (`FX_PRESETS.modular`). Dropping it on an insert, send or master works like any device.
- **Instrument panel** (`ModularPanel.tsx`): the front panel with macros and the starter picker, plus the **patch canvas**:
  - modules are boxes with their ports; a cable is drawn by dragging from a port to a port;
  - clicking a cable deletes it, and a slider sets its amount;
  - an add-module menu groups modules by category;
  - each module has knobs;
  - poly modules get a badge, and feedback cables are dashed (both come from `analyzeEnsemble`, the TS mirror of the Rust compile);
  - a share code can be copied or pasted.
- **Native / Windows host (follow-up):** the native audio path (nativeStream) does not load modular yet. It needs the same `pa_modular_load` call in the C# host.

---

## 6. Starter ensembles (Phase 1)

| Instrument | Voices | What it is |
|---|---|---|
| **Mono Bass** | 1 (legato) | Two oscillators an octave apart with glide, a 24 dB filter with its own envelope, and drive |
| **Glass Pad** | 8 | Detuned saws per voice, a slow filter drift, voices spread across the stereo field into echo and hall |
| **FM Bells** | 8 | Two-operator FM with a decaying modulator: bells, glass, mallets, digital keys |
| **Step Arp** | 4 | Hold a key and a 16-step pattern runs from it on the song clock; hold a chord and each note runs its own |
| **Fold Lead** | 6 | A triangle through a wavefolder that opens with each note, vibrato on the mod wheel, a dotted echo |

| FX | What it is |
|---|---|
| **Tape Echo** | A worn tape loop: drifting time, saturated repeats that darken as they fade |
| **Auto-Wah** | An envelope follower opens a resonant band-pass as you play harder |
| **Tempo Pump** | Sidechain-style pumping locked to the song tempo, with no kick needed |
| **Chorus Hall** | A slow chorus into a large hall, glued by a gentle compressor |
| **Amp in a Room** | The Pressing **amprig** device as a module (comp, amp, cab, mics) into a small room: the proof for the wrapper path |

Each starter has named macros (Cutoff, Drive, Space and so on). FX starters use only Macro 1–8.

### 6.1 The preset library

Beyond the starters, `services/melos/instruments/modular/library/` holds about 100 instruments and 120 effects. Every one is an ordinary ensemble: open it on the canvas and every cable and knob is there to change. The pickers (canvas, Modular panel, FX rack presets) show them on shelves.

| Instruments (`library/instruments.ts`) | |
|---|---|
| Psychedelic Pads & Leads | Kaleido Pad, Lysergic Swirl, Melting Clock, Paisley Strings, Fractal Bloom, Acid Sunrise, Theremin Ghost, Wah Fuzz, Sitar Drone, Spiral Arp, Mirror Lead, Cosmic Organ |
| Meditation & Transcendence | Singing Bowl (inharmonic FM), Tanpura Drone, Om Breath, Crystal Bowl Choir, Theta Pulse (6 Hz), Alpha Shimmer (10 Hz), Temple Gong, Monk Chant, Stillness, Lotus Drone 432, Healing Rain, Inner Light Bells |
| House & EDM | Supersaw, Trance Pluck, Detroit chord memory, deep-house chords, organ bass, Reese, wobble, Acid 303, Hoover, big-room lead, future-bass chords, pumping pad, house piano, garage organ, techno rumble, minimal blip, electro brass, dubstep growl, trance gate, progressive arp, offbeat stabs, 808 glide, laser, euphoric pluck |
| Heavy | Drop-D sub grind, nu-metal wobble, djent chug, doom drone, grunge fuzz lead, industrial scream, post-grunge power synth, metal choir, shred lead, breakdown drop, bit-crushed riff bass |
| Neo Soul | FM Rhodes with a 14:1 tine, Wurli, Dilla warble keys, velvet pad, sub and finger basses, gospel organ, smoky square, flute, clav, lofi haze, silk strings, vibes, analog lead |
| Soundscapes | Two dozen evolving patches: slow LFOs at unrelated rates, sample-and-hold, noise winds and oceans, odd-length step patterns against the bar (13, 11, 15 steps), long progressions and near-endless echoes, so a held chord never repeats itself |

Instruments are written as data for one shared voice architecture (`library/voice.ts`): up to seven sources (oscillators, FM pairs, noise), an optional step sequencer, glide, pitch envelope, shaper, filter and envelopes, LFOs routed to cutoff, resonance, pitch (direct or on the mod wheel), pulse width, pan, drive or amplitude, then chorus, delay, reverb and tempo pump. Knobs are generated from what a preset uses (Cutoff, Resonance, Index, Env Amount, Drive, Motion, Attack, Release, Glide, Space, Pump …).

| Effects (`library/effects.ts`) | |
|---|---|
| Vocal — Polish & Shine | EQ → compressor → de-esser → exciter → plate chains for pop, radio, R&B, intimate, breathy, rap, trap, gospel, backing glue, podcast, rock, neo soul, EDM topline, indie, metal scream; plus Pristine Restore. Knobs: Air, Body, Squash, De-ess, Presence, Sparkle, Space, Throw/Double |
| Vocal — Space & Doubles | Wide double, slapback, throw delay, plate, ballad hall, shimmer halo, reverse swell, choir stack, ping-pong, dub echo, octave ghost |
| Vocal — Vocoders | Built from the modular parts: the voice is split into 8–14 band-pass bands, an envelope follower on each drives a VCA on the same band of a synth carrier (a chord of oscillators, plus noise for breath), and the consonants pass through a high-pass so the words stay clear. Classic robot, disco talkbox, choir, synthwave, house diva (pumping), trap, dark techno, gospel organ, whisper, alien, neo soul, hip-hop talkbox; plus the Pressing vocoder as Monotone Robot. Knobs: Pitch, Formant, Articulation, Response, Resonance, Chorus, Space, Echo |
| Vocal — Character | Telephone, megaphone, walkie-talkie, chipmunk, demon, robot ring, underwater, radio ghost, stutter chop, glitch, formant comb, alien shift, lo-fi bedroom |
| Vocal — Genre Chains | House diva, hyperpop, drill, reggae, country, lo-fi hip-hop, worship, emo/alt, nu-metal verse, 60s psychedelic, meditation guide voice |
| Creative | Shimmer, granular freeze, barberpole shifter, comb resonator, reverse bloom, S&H filter, glitch chopper, ducking delay, breathing wavefolder, infinite drone, underwater, bit rot, jet flanger, swirl phaser, canyon echo, gothic cathedral, space radio, cassette, noise riser, ring mod, widener, beat repeat, rotary, dynamic tremolo |
| Amp Rigs | Nu-metal wall, thrash, doom sludge, post-grunge crunch, grunge fuzz, djent, parallel bass grind, metalcore lead, alt-rock clean, stoner wah fuzz |
| House & EDM Tools | Filter rise, trance gate, big-room hall, dub-techno echo, bitcrush build, telephone drop, 1/8 pump, house chord space, club loudness, acid squelch filter |
| Psychedelic & Meditation Spaces · Neo Soul Colour | Kaleidoscope, Tibetan hall, breath space, lotus bloom, astral drift, ocean mind, Om resonance, third eye · Rhodes tremolo room, warm tape bus, dusty vinyl, soulful phase, late-night plate, Leslie organ |

Presets are written with a small builder (`builder.ts`): modules and cables by name, Pressing devices as `fx:<type>` with every parameter filled from `pressingDefaults.ts` (generated from the device table by `scripts/gen-modular-pressing-defaults.ts`, because the Rust host starts an unset device parameter at zero), and knobs whose stored value matches the patch.

**Levels.** `scripts/calibrate-modular-levels.ts` renders every library preset through the shipped wasm and writes each one's `Out` gain to `library/levels.generated.ts`: instruments to the same playing loudness (a held chord and a melody, ≈0.15 RMS, peak ≤ 0.8), effects to the loudness of what goes in (voice, guitar and drums, peak ≤ 0.95). Rerun it after changing a preset.

**Order.** An FX instance stores its ensemble as an index into `FX_ENSEMBLES` (starters, then the shelves in order), so new effects are only ever appended to the last shelf or a new shelf at the end.

---

## 7. Quality bar and tests

- **Bit-identical everywhere:** live equals offline, SIMD equals scalar, and any block size gives the same output (§1.2). This is tested for every starter and two presets from each library shelf; every library preset is also rendered for level and clipping.
- **Catalog contract:** the Rust and TS kinds, ports and parameter counts share `catalog.sig`. Regenerate it with `MODULAR_WRITE_SIG=1 cargo test -p plajah-modular`.
- **Safety:**
  - a bad blob never replaces a working instrument;
  - non-finite blob values, parameters, macros and tempos are rejected;
  - every kind renders finite output with random parameters (tested);
  - the module count, cable count, ports and params all have caps (128 / 512 / 8 / 64).
- **Cost:** a module that is not patched still runs at its default value. Phase 2 will skip modules that do not reach `Out`.
- **Follow-up:** add a final NaN/Inf guard at `Out`, so a runaway feedback patch made by hand fails quiet instead of loud.

Tests:

- `cargo test -p plajah-modular` (12)
- `cargo test -p plajah-audio --lib modular` (2)
- `cargo test -p plajah-fx --lib modular` (3)
- `npx tsx --test tests/choraModular.test.ts` (17)
- typecheck: `tsc -p tsconfig.chora-modular.json`

## 8. Lab

`node node_modules/vite/bin/vite.js --config modular-lab.vite.config.mjs` serves **http://127.0.0.1:3209/modular-lab.html**. It runs the real canvas on a real instrument worklet and a real Modular FX insert, the latter playing a looping groove with a Bypass A/B. `window.modLab` exposes the state.

## 9. Phase plan

1. **Phase 1 (built):**
   - the runtime with 21 modules and the Pressing-device wrapper;
   - instrument and FX hosts; the patch model, share codes and tests;
   - the patch-canvas panel; 5 + 5 starters.
2. **Phase 2:**
   - instrument-engine wrappers and the amp/cab block's kinds;
   - wavetable, sample, granular and physical modules;
   - sidechain routing; FX-instance canvas editing from the rack;
   - state carried across reloads; the preset hub; the native host.
3. **Phase 3:** nested ensembles (macro modules), and per-voice modulation from MPE.
