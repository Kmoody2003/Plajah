# The Pressing → Rust/WASM (`rust/plajah-fx`)

Status: all four batches built and tested (2026-12-04), ABI 4, 47 kinds (45 catalog devices plus
the mastering chain and Spectra EQ). Nothing committed.

## Why

The Pressing suite (`services/melos/beats/fx/devices.ts`) is built from Web Audio nodes. Three of them
limit how good it can sound:

- **WaveShaperNode**: a 2048-point lookup table with linear interpolation. Inputs past ±1 are clamped
  to the table ends, which adds a hard corner. The browser's `'4x'` oversampling uses short filters.
  Together these give the grainy "amp rack" fog.
- **DynamicsCompressorNode**: one fixed design (6 ms pre-delay, hidden auto-makeup, fixed detector).
  There is no real lookahead limiter and no choice of knee or detector.
- **Biquad lowpass/highpass**: their `Q` is in dB, not linear. "Q 0.7071" in our LR4 crossovers is
  really about 1.08, which puts a small bump at every split.

The Rust port keeps every device's **type, parameter keys, ranges and units** as they are, so saved
projects in Melos, Fabula and Ambo load and sound the same or better. The DSP underneath is new.

## Shape

- Crate `rust/plajah-fx`, which compiles to `services/melos/beats/engine/dsp/plajah_fx.wasm`.
  The `.wasm` file is committed; build it with `npm run fx:build`.
- Flat C ABI, with no wasm-bindgen:
  - `fx_abi_version`
  - `fx_create(kind, sr) → handle`
  - `fx_set_param(h, index, value)`
  - `fx_buf(ch)`
  - `fx_process(h, frames)`
  - `fx_gr(h)`
  - `fx_latency(h)`
  - `fx_set_tempo(h, bpm)` (tempo-synced devices; worklet message `{type:'tempo'}`)
  - `fx_ir_begin(h, frames, ch)` / `fx_ir_write(h, ch, offset, n)` / `fx_ir_end(h)`: library IR
    upload for spaces and cosmos (worklet message `{type:'ir', channels}`; `PressingChain.loadIr`)
  - `fx_destroy(h)`
- One module can hold many devices (handles). The AudioWorklet runs one device per processor, like
  Airwindows. Offline callers such as Pulse run a whole chain in one main-thread instance on plain
  Float32Arrays.
- Parameters are sent by **index in the descriptor's `params` order**, in the same real units the
  JS `setParams` reads (Hz, dB, ms, %).
- TS host `services/melos/beats/fx/rustFx.ts`:
  - `RustFxNode` implements `FxNode`.
  - The Web Audio device stays in the path until the worklet is ready, so live play never goes
    dry.
  - If the worklet fails, the Web Audio device stays in place.
  - `ready()` resolves once the Rust device is in the path, so offline bounces await it through
    `FxChainHost.ready()`.
  - `setPressingEngine('webaudio')` forces the old path for A/B tests.

## Shared DSP (`dsp.rs`, `dynamics.rs`)

- Cytomic/Simper trapezoidal SVF for LP, HP, BP, bell, both shelves and allpass. It is safe to
  modulate, and its curves match the RBJ responses `deviceCurveDb` draws.
- True Butterworth LR4 crossovers, with an allpass on the low band so the three bands sum flat in
  magnitude.
- 4× oversampler: two linear-phase Kaiser halfband stages (71 and 19 taps), about 90 dB of image
  rejection, and a fixed integer latency (40 samples) so dry/wet mixes stay phase-aligned.
- Shaping curves are computed analytically (tanh, arctan, diode, fold) for every oversampled sample,
  with no table and no clamp.
- Compressor core: log-domain gain computer with a quadratic soft knee and decoupled
  attack/release smoothing. It applies Chromium's auto-makeup formula (0.6 × full-range gain) so
  saved mixes keep their level.
- Lookahead true-peak limiter: sliding-min hold, a box-filter ramp, program-dependent release,
  then an oversampled soft clip to the ceiling.

## Batches

| Batch | Devices | State |
|---|---|---|
| 1 | eq, consoleeq, comp, gate, gluecomp, multiband, upexp, saturator (+ `mode`), tape, exciter, imager, limiter, transient, trim | done |
| 2 | chorus, ensemble, flanger, phaser, tremolo, autopan, vibrato, rotary, comb, ringmod, freqshift, autofilter, gater, beatmasher, stutter, bitcrush | done |
| 3 | reverb, spaces, delay, echo, cosmos, freeze, vocoder, deess, dehum, pristine | done |
| 4 | amprig (ampModels), lofi, chipmunk, radio, boost, MasteringChain, SpectraEQ | done |

Pulse 8.3 moves its seat and master stages onto batch 1 as soon as it lands: saturation, bass
multiband, exciter air, M/S width and drum crush.

## What the measurements said (2026-12-04)

- **WaveShaper.** On two-tone tests, Chrome's `'4x'` WaveShaper measured about as clean as the
  Rust shaper. Its oversampler is good. The table clamp only matters past ±1 (fold, hot tape).
  Where Rust really pulls ahead is extreme drive: with ADAA and 4× oversampling, a 15 kHz tone at
  full drive aliases at −53 dB, against −11 dB for a bare shaper.
- **DynamicsCompressor** is the part that behaves differently. It has a hidden 6 ms pre-delay,
  auto-makeup of 0.6 × the full-range gain, and a "time to move 10 dB" definition for attack and
  release. The Rust compressors emulate all three, so saved mixes keep their balance. Before
  that, kicks came through up to 5 dB hotter.
- **Memory.** Each device must not get its own wasm instance: Pulse ran Chrome out of wasm memory
  after a few hundred inserts. The worklet now shares one instance per AudioContext.
- **Pulse.** Moving Pulse to Rust, with the master exciter, imager and compressors on Rust:
  - side signal +1–3 dB and air +1 dB;
  - mud up 1–2 dB relative;
  - fog mixed (better in dubstep, worse in trance).
  The listening A/B is in `PULSE_CLIP_AB=fx`.

## Batch 2: what changed against Web Audio

- **Feedback loops.** Web Audio clamps any feedback through a DelayNode to at least 128 samples.
  The comb, flanger and phaser feedback never sat where the knobs said: a 2 kHz comb rang near
  375 Hz. In Rust, feedback is one sample, so the comb rings at its knob frequency (tested).
- **Modulated delays** (chorus, ensemble, flanger, vibrato, rotary) use 4-point Hermite
  interpolation instead of linear.
- **Frequency shifter.** A zero-latency 90° allpass pair (Niemitalo). The opposite sideband sits
  about 49 dB down.
- **Bitcrush** really reduces the sample rate (sample and hold). The Web Audio "rate" knob was
  only a low-pass filter.
- **Stutter and Beatmasher.**
  - Steps are sample-accurate on the audio thread. The Web Audio version used a main-thread
    `setInterval`, which jittered by several ms.
  - The freeze edges crossfade over 3 ms.
  - Parameter changes keep the grid instead of restarting the clock.
- **Rotary.** The horn and drum spin up and down (about 0.8 s and 2.5 s) instead of jumping
  speed. The horn's level is a rotation (L and R in quadrature).
- **AutoFilter drive** is oversampled 4× with ADAA.

## Batch 3: reverbs and repair

- **Convolution (`conv.rs`)** has zero latency:
  - the first 128 IR taps run as a direct FIR;
  - IR 128–4096 uses partitions of 128 (FFT 256);
  - the tail uses partitions of 2048 (FFT 4096), with its multiply-adds spread over the 16 small
    blocks of each period.
  - Chrome's IR normalisation (−58 dB calibration at 44.1 kHz, power-based) is applied, so reverb
    levels in saved mixes stay the same.
- **IRs rebuild in slices**: generation, then partition FFTs, a little each block. The first IR
  builds at once, so offline renders and the first play are never dry. After that, the new
  convolver takes the input over 30 ms while the old one rings out its own tail, so turning a
  knob never cuts the tail.
- **Spaces** uses the same seeded generator as the TS `makeSpaceIR`, so every preset sounds like
  itself. **Reverb** is seeded too; the TS used `Math.random`, so it differed on every load.
- **Hosts must refresh their wasm views after `fx_process`.** Reverbs allocate while they build,
  so memory can grow inside the call. The worklet, `PressingChain` and the tests all do this.
- **Cost** (wasm in Node, one 128-frame block = 2.67 ms):
  - a long reverb uses about 7–12% of one core; the worst steady block was about 0.9 ms on a
    quiet machine;
  - the first build takes 30–80 ms (once, at insert);
  - memory levels off at about 54 MB for the longest IR plus its ringing predecessor;
  - while an old IR rings out after a change, both run (about 2× cost for up to the IR length).

Defects in the Web Audio versions that the port fixes:

| Device | Web Audio defect | Rust |
|---|---|---|
| De-ess | DynamicsCompressor auto-makeup *raised* the band above the split (+13 dB at the defaults on quiet passages). Non-complementary 12 dB split. | Band only ever reduced; LR4 split. |
| Pristine shimmer | The same makeup lifted the 6 kHz band it is meant to tame. | Reduce only. |
| Pristine punch | Chrome's 6 ms compressor pre-delay against the parallel dry path: a comb filter on everything. | Aligned. |
| Dehum | "Off" notches used Q 0.0001, which in Chrome mutes the midrange. Any setting under 8 harmonics hollowed the track. | Off notches bypassed. |
| Freeze | Four taps fed back at up to 0.99 each (loop gain near 4): it ran away. | Normalised tap sum, soft-limited; 100% is a true hold. |
| Cosmos | The octave rectifier fed DC into the loop. | DC-blocked, loop soft-limited. |
| Delay / Echo | Feedback loops clamped to ≥128 samples. | Repeats land on the knob time. |
| Shared bandpass (`Mode::Bp`) | The Rust SVF bandpass peaked at gain Q (batch-2 autofilter BP mode was too loud). | 0 dB peak, like Web Audio. |

## Batch 4: amp, DJ colour, master bus

- **Kinds 40–46**: amprig, lofi, chipmunk, radio, boost (`batch4.rs`); mastering, spectra
  (`master.rs`). The last two are not in the `DEVICES` catalog. The TS classes keep their public
  APIs and send flat parameter lists:
  - `MasteringChain` sends `MASTERING_PARAMS` (13 values). Bypass still routes input straight to
    output; when on, audio goes through the Rust device, then the analyser.
  - `SpectraEQ` sends `on`, `solo`, then 48 band slots of 8 values (`SPECTRA_MAX_BANDS`).
    Linear-phase mode stays on the Web Audio ConvolverNode path.
  - Both use `createRustNode` (rustFx.ts), so the old Web Audio class is the stand-in while the
    worklet loads and the fallback where it can't.
- **Nonlinearities** run 4× oversampled with first-order ADAA on analytic curves: clipCurve (tanh
  plus the hard-clip blend), the lofi and radio shapers, and the mastering drive. The amp runs its
  whole front end (pedals, bright cap, preamp stages, coupling HPs) inside one oversampler per
  channel. Latency is 40 samples, and dry paths are aligned.
- **Spectra dynamic bands are sample-accurate** inside the device (10 ms detector, ~60 ms gain
  motion, coefficients every 16 samples), so they print in bounces. `tickDynamics()` only reads
  meters: there is a new export, `fx_meter(h, i)`, and a worklet `meters` message about every
  12 blocks.
- **Web Audio Q semantics** are kept: hp/lp Q is in dB, shelves are S = 1, bell/notch Q is
  linear. `curveMagnitudeDb` now draws exactly that (it drew hp/lp and shelves with linear Q),
  so the drawn curve, the linear-phase FIR and the sound agree.
- **Offline renders wait for every Rust insert.** `RustFxNode` registers its ready promise with
  `trackAsyncInsert` (airwindows.ts), so `airwindowsSettled()` (already called by render.ts and
  masterProject.ts) waits for batch 1–4 devices and the mastering chain. Pulse awaits
  `pressing.ready()`.
- **Boost's compressor uses Chromium's exact static curve** (`ChromeKnee` in dynamics.rs): a knee
  that runs from the threshold up to threshold + knee, and makeup from it.
- **Cost** (wasm in Node, % of one core at 48 kHz):

  | Device | Cost |
  |---|---|
  | amprig | ~15% |
  | boost | ~7% |
  | radio | ~6% |
  | lofi | ~5% |
  | mastering (drive on) | ~5% |
  | spectra (30 bands, 5 dynamic) | ~2% |
  | chipmunk | ~1% |

A/B in Chrome (offline renders, same program, Web Audio vs Rust):

| Device | Result |
|---|---|
| amprig defaults / recto at high gain | within 0.4 / 0.7 dB in every band |
| lofi, chipmunk | identical within 0.2 dB |
| boost | within 0.12 dB from −40 dBFS to hot, at every drive |
| mastering (1928, 1972, 2013, Now) | within 0.1 dB in every band, side level within 0.5 dB |
| spectra (static) | identical; dynamic band cuts 1.2 dB deeper (sample-accurate follower vs 60 Hz rAF) |

Defects in the Web Audio versions that the port fixes:

| Device | Web Audio defect | Rust |
|---|---|---|
| Amp Rack | Switching any pedal on silenced the amp. The repatch disconnected each pedal's level → wet link and never remade it. | Pedals work. |
| Radio | Asymmetric grit with no DC block, plus a wrong constant offset: +0.23 DC on program at the defaults. | Curve is zero at zero, followed by a coupling cap. |
| Chipmunk | sin grain windows sum to 1.41 mid-grain: a 3 dB tremolo at the grain rate. | Hann windows sum to 1. Level matched to the old one (+1.5 dB makeup). |
| Boost | The comp's 6 ms pre-delay was not on the dry path, so mixes under 100% combed. The maximizer table was laid out over ±2 but read over ±1 (a hidden 2× drive, hard stop at ±1). | Aligned; the same 2× drive, without the hard stop. |
| Mastering drive | WaveShaper clamp: a hard corner on every peak over 0 dBFS. | Analytic, anti-aliased. |
| Spectra dynamics | Only moved while the panel was open (rAF), at 60 Hz, never in a bounce. | Sample-accurate, prints. |

**Compressor curve (fixed 2026-12-04, all CompCore users):** the compressors (`comp`,
`gluecomp`, `multiband`, Pristine punch, amp sag, Boost) now run Chromium's exact static curve
(`ChromeKnee`, set in `CompCore::set`). Its knee runs from the threshold *up* to threshold + knee,
and the auto-makeup is taken from that curve. The old centred quadratic knee started compressing
knee/2 *below* the threshold, and its makeup was too high, so Rust compressors were 1–6 dB louder
than Web Audio on quiet material and 2–7 dB quieter on loud material. Chrome A/B after the fix
(Rust − Web Audio, 1 kHz tone at −40 / −20 / −6 dBFS):

| Device | Δ |
|---|---|
| comp, defaults | 0.00 / 0.00 / +0.28 dB |
| comp, knee 30 | 0.00 / 0.01 / +0.09 dB |
| comp, hard knee 4:1 | 0.00 / 0.00 / +0.45 dB |
| comp, opto | 0.00 / 0.00 / +0.07 dB |
| gluecomp | 0.00 / 0.00 / +0.09 dB |
| amprig | +0.25 / +0.08 / +0.21 dB |
| boost | 0.00 / 0.00 / +0.10 dB |
| multiband | −2.07 / −1.28 / −0.23 dB: the Web Audio crossover used dB-Q filters (+1.9 dB humps near the splits); Rust's LR4 sums flat (intended) |
| pristine | −1.36 / −1.00 / −0.45 dB: shimmer makeup removed (intended, batch 3) |

## Tests

- `cargo test -p plajah-fx`: oversampler passband and rejection, SVF bell gain at f0, LR4 sum
  flatness, limiter ceiling; comb pitch, frequency-shifter sideband, gater tempo, bitcrush
  aliasing; partitioned convolution against brute force; library IR upload (tap position and
  Chrome gain); reverb rebuild keeps the tail; dehum off-notches transparent; de-ess never lifts
  quiet highs; freeze at 100% bounded over 10 s.
- `node --test rust/plajah-fx/test/wasm.test.mjs`: ABI, parameter counts against `DEVICES`,
  finite output for every kind at its defaults, the ceiling holding on loud noise, and aliasing
  below −80 dBFS on a 15 kHz drive test, gater tempo via `fx_set_tempo`, comb pitch, IR upload through the ABI, delay repeat timing;
  master-bus parameter counts against mastering.ts / spectraEq.ts, the Spectra dynamic cut and its meter, every amp model sounding and bounded.
- Batch-4 Rust tests: clipCurve antiderivative against the curve, every amp × cab finite, radio
  adds no DC, chipmunk pitch and flat windows, boost dry alignment, lofi crackle finite, mastering
  flat/bypass transparency and era settings, Spectra Web Audio Q semantics and dynamic band.
