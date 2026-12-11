# Rig Rack: a Guitar Rig–style rack for Chora Studio

The Rig Rack is one insert device (`rigrack`) that holds a whole guitar rig, laid out as rack
hardware: stomp boxes, amp heads, cabinets with mics, studio rack FX, splits with a crossfader for
parallel chains, and eight macro knobs. It ships with 24 named rigs. It can be inserted on any
Chora track and on the master (it is in `DEVICES`, so **Add FX** offers it everywhere), and the
offline bounce prints the same graph that plays live.

![Dual Amp Crunch in the rack: a parallel split into two Tube Amp heads and cabs, then reverb](img/rig-rack-dual-amp-crunch.jpg)

| Piece | Where |
|---|---|
| Rust amp/cab block (shared with FULGUR) | `rust/plajah-audio/src/fulgur_amp.rs` |
| Tube Amp insert (Pressing kind 47) | `rust/plajah-fx/src/tube_amp.rs` |
| Pitch Shifter (Pressing kind 48) | `rust/plajah-fx/src/pitch.rs` |
| TS param mirror and latency | `services/melos/beats/fx/tubeAmp.ts`, `rustFx.ts` (`RUST_KINDS`, ABI 6) |
| Rack model, serialization, Web Audio graph | `services/melos/beats/fx/rigRack.ts` |
| 24 rigs | `services/melos/beats/fx/rigPresets.ts` |
| Device registration | `services/melos/beats/fx/devices.ts` (`tubeamp`, `pitch`, `rigrack`) |
| UI | `components/melos/beats/project/RigRackEditor.tsx` (full rack + compact `RigRackCard`), opened from `FxRack.tsx` |
| Tests | `tests/rigRack.test.ts`, `rust/plajah-fx` unit tests, `rust/plajah-fx/test/wasm.test.mjs` |
| Lab | `rig-rack-lab.html` → `labs/rig-rack/main.tsx` (port 3207) |

## What was there before

- **`amprig`** (`devices.ts`, the "Amp Rack"): a fast Web Audio amp. Waveshaper stages voiced by
  `ampModels.ts`, two pedals, a cab built from biquads, dual mic. It is cheap and stays in the rack
  as the **Voiced Amp** module (10 voicings, including bass and doom). It is not circuit-accurate.
- **FULGUR** (`rust/plajah-audio/src/fulgur*.rs`): the electric guitar *instrument*. Its rig is
  lab-grade: five amps and two pedals solved by the DK nodal method from Electronics Lab schematics
  (`fulgur_circuits.rs`, `fulgur_dk.rs`), 2× halfband oversampling, a power amp, and
  minimum-phase cab + mic IRs with a room, run through partitioned convolution (`bodyconv.rs`).
  It could only process FULGUR's own strings.
- **LYRA** (`lyra.rs`, around line 2129) has a simpler voiced amp for its pickup modes. FULGUR's
  rig is the better one, so the rack uses FULGUR's and leaves LYRA alone.

## Step 1: FULGUR's rig as a standalone block

`fulgur_amp.rs` now holds everything FULGUR's amp path needs: `Chain` (gate, pedal, preamp
stages, power amp), the halfband resampler (`Up2`/`Down2`), the cab and room IR synthesis
(`cab_ir`, `room_ir`, `speaker_ir`, `single_speaker_ir`), and `AMP_NORM`. `fulgur.rs` imports it,
and the FULGUR instrument is unchanged: its tests still pass and the IRs use the same seeds.

`plajah-fx` includes the same source files with `#[path]` (the crate cannot depend on
`plajah-audio`), so there is one copy of the circuits. **The modular-ensemble work should wrap
`fulgur_amp::Chain` + `single_speaker_ir` the same way**, or just instantiate Pressing kind 47.

### Tube Amp (kind 47), 22 params

`amp` (0–4 = American clean, British stack, British chime, Modern high gain, Tweed; 5 = none),
`input` dB, `gate`, `pedal` (0 none, 1 mid overdrive, 2 fuzz), `pedalDrive`, `pedalLevel`,
`gain`, `bass`, `mid`, `treble`, `presence`, `cut`, `master` (0.75 = stock), `cab` (0–5; 6 = none),
`mic` (dynamic / ribbon / condenser / dynamic+ribbon), `micPos`, `room`, `width`, `lowCut`,
`highCut`, `output` dB, `mix` %.

- Stereo in is summed to mono into the amp (as a guitar is), and the cab and room come out stereo.
- **Latency:** with an amp or pedal running, the 2× resampler pair delays 33.5 samples below
  80 kHz (0 at 88.2/96 kHz). The dry path rides its own resampler pair, so Mix never combs.
  `fx_latency` reports 0; the rack aligns lanes with the exact figure (`tubeAmpLatency`).
- With amp = none and pedal = none it is a cab/mic/room box with no resampling and no latency.
- **Level match:** a per-amp trim (`LEVEL_TRIM_DB`) puts every amp at stock knobs at about
  +6 dB RMS over a DI that peaks at −12 dBFS. FULGUR balances its amps with preset output knobs
  instead, and a rack amp shouldn't jump 13 dB when you switch heads.
- Knob moves glide (10 ms) under signal and land at once before the first signal and after
  silence. Goes to sleep after 2 s of silence once its tail has rung out.

### Pitch Shifter (kind 48)

A two-head harmonizer: 16k-sample buffers, Hermite reads, sin² crossfades. Params are `semis`,
`cents`, `window` (10–100 ms), `mix`, and `octave` (blend of a voice an octave down). Latency is
3 + window/2 samples, and the rack compensates for it.

## Step 3: the rack

### Components

| Kind | Modules (code) |
|---|---|
| Stomps | Mid Overdrive 1, Fuzz 2 (FULGUR pedals), Drive 3, Boost 4, Squeeze 5, Wah 6, Octaver 7, Crusher 8, Noise Gate 9, Tremolo 10, Chorus 11 |
| Amps | Tube Amp Head 20, Tube Combo 21 (with its own cab), Voiced Amp 22 (`amprig`) |
| Cab | Cabinet & Mic 30 |
| Rack FX | comp, glue, EQ, console EQ, chorus, ensemble, flanger, phaser, rotary, vibrato, delay, echo, reverb, spaces, shimmer, pitch, freq shift, ring mod, tape, exciter, de-esser, limiter, imager, lo-fi, radio, stutter, gater, comb, filter, transient, freeze (40–70) |
| Utility | Gain 80 |
| Routing | Split 90: mode (parallel / crossover / L-R), crossfader, crossover frequency, level and pan per lane |

Every module is a real device from the Pressing catalog. A module is a device type plus `fixed`
params (for example, the Fuzz is a `tubeamp` with amp = none, cab = none, pedal = fuzz), its own
defaults, and the knobs it shows. Module codes are **permanent and append-only**: saved rigs store
codes.

### Signal flow

```
input ─► In gain ─► [group] ─► [group] ─► … ─► wet ─► Out gain ─► output
   └──────────────► dry delay (= rack latency) ─────────► dry ──┘   (Mix)
```

A **group** is either one main-lane module, or a **split**:

```
        ┌► lane A: crossfade × level A, pan A ─► modules… ─► lane delay ┐
 in ─► split                                                            ├─► sum ─►
        └► lane B: crossfade × level B, pan B ─► modules… ─► lane delay ┘
```

- **Parallel:** both lanes get the full signal. The crossfader is linear (1−x, x).
- **Crossover:** a Linkwitz–Riley 4th-order split at `freq`. Lows go to A, highs to B, and the
  two sum flat. This is the bass rigs' clean-lows / dirty-highs trick.
- **L/R:** a channel splitter. Left goes to A, right goes to B.
- In crossover and L/R the crossfader is a balance (min(1, 2(1−x)) and min(1, 2x)), so the
  centre is both at full level.
- **Latency compensation:** each lane's latency is the sum of its modules' latencies (Tube Amp
  33.5, Pitch 3 + W/2, any Rust kind's `fx_latency`). The shorter lane is delayed to match, and
  the dry path is delayed by the whole rack's latency, so Mix and parallel lanes never comb. It
  re-runs after each Rust module reports ready.
- **Rewires only on topology change** (a module added, removed, moved or switched, or a split mode
  change). Knob and macro moves just push params to the live nodes.

### Macros

Eight macro knobs. Each one drives up to six targets, mapping 0–1 onto its own `lo`–`hi` range
of a module param. The UI's learn mode (⊕ on a knob) assigns targets. Macros are applied first,
then `fixed` params, so a macro can never break a module's identity. Macro knobs are the rack's
own descriptor params, which makes them automatable like any device knob.

### Serialization

`FxInstance.params` is `Record<string, number>` everywhere (doc sync, undo, presets, automation),
so the whole rack is flattened into numbered keys. There are no strings, no nesting, and no dots:

```
input, output, mix, macro1..macro8         rack knobs
n, nid                                     slot count, next slot id
s{i}_id  s{i}_c  s{i}_on  s{i}_ln          slot i: stable id, module code, on, lane (0 main, 1 A, 2 B)
s{i}__{key}                                slot i's module param
t{m}_n, t{m}_{j}_id/_p/_lo/_hi             macro m's targets: slot id, param index, range
```

A split is followed by its lane slots, and the next lane-0 slot closes it. `decodeRig` and
`normalizeRig` clamp everything and drop unknown codes, so a damaged or future doc still loads.
Edits go through `onReplace` (replace, not merge), so a removed slot's keys really go away.

### UI

- **`RigRackCard`:** the compact card in the FX rack. It has the rig picker, an **Open rack**
  button, the chain as chips, and the assigned macro knobs.
- **`RigRackEditor`** is the full-size rack, in a portal modal:
  - The top bar has the rig browser (by category, with prev/next), in/out meters, and the Input,
    Output and Mix knobs.
  - The macro strip has the 8 macro knobs with learn/link.
  - A module browser on the left: search, drag into the rack, or click to append.
  - The rack is drawn as hardware units: power LED, meters, choice params as selects, knobs with
    macro badges, drop zones between units, and the Split unit with its lane A/B columns.

## Rust/WASM versus Web Audio

| Runs in Rust (Pressing worklet, one wasm per context) | Runs in Web Audio |
|---|---|
| Tube Amp (amps, pedals, cabs), Pitch, and every catalog device that has a Rust kind (comp, gate, EQ, saturator, chorus, phaser, delay, reverb, tape, …) | The rack's routing: gains, splitters, LR4 crossovers, lane and dry delays, the crossfade; the Voiced Amp (`amprig`) |

The wasm grew from 474 KB to 685 KB, mostly from FULGUR's generated circuits. No new worklet:
kinds 47 and 48 run in the same Pressing processor as everything else.

## Live versus offline

The offline render builds the same graph in an `OfflineAudioContext` and awaits
`airwindowsSettled` / `host.ready()`. The lab's **Live vs offline** check renders 3 s of the
current rig both ways and compares them sample by sample. The live side is captured exactly by a
recorder worklet that starts on a quantum boundary.

Three things used to make them differ. All three are fixed:

1. **Glides from defaults.** Offline, the Tube Amp's gains glided from their defaults over the
   first notes, while live they had already settled during the pre-roll. The fix: knob moves land
   at once until the first signal.
2. **Gates starting open.** The Pressing gate and FULGUR's built-in gate started open. Live, the
   silence before the first note had already shut them. The fix: they now start shut, as silence
   leaves them.
3. **Free-running modulation.** Live, LFOs (chorus, flanger, phaser, rotary, tremolo, wah, tape
   wow, pitch heads) ran through the pre-roll, so their phase at the first note was arbitrary.
   The fix is generic, in the Pressing dispatcher (`fx_process`): a device does not run until
   signal first reaches it. Before that its input is silence and it has no tail, so skipping it
   changes nothing except that its free-running state starts at the first note. This applies to
   every Pressing device on any Chora track, not only the rack.

Two limits remain. Modulation phase is anchored to a device's first signal, not to the song
position, so starting playback mid-song live still gives a different LFO phase than a bounce from
the top would. Transport-locked LFOs would be a separate change. Also, on a heavily loaded machine
the live capture can drop a render quantum. The lab retries a failed rig once before reporting it.

## Rigs (24)

- **Clean:** Glass Clean, Jazz Box, Surf Spring, Ambient Swell
- **Crunch:** British Crunch (default), Tweed Breakup, Chime Jangle, Dual Amp Crunch
- **Metal:** Modern Djent, Thrash Scoop, Doom Sludge, Shred Lead
- **Bass:** Bass Split Drive (crossover), Vintage Bass, Bass Grind, Octave Fuzz Bass
- **Vocal:** Telephone Vocal, Vocal Through Amp, Harmony Stack, Distorted Vocal
- **Synth-mangle:** Ring Box, Crushed Gate, Synth Stack, Freeze Shimmer

Every rig assigns its macros (for example Gain, Tone, Space, Mix). `tests/rigRack.test.ts`
checks that every rig decodes, stays in range, round-trips, and builds a live graph.
