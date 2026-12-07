# Instrument efficiency and server-side channel rendering: research report

Date: 2026-12-05. Scope: Plajah's Rust/WASM instrument engines (SaxCore, upright bass, cello arco, brass, ONDA, SOMA, the fx crate) and the 8.1–8.9 procedural music channels.
Status: research only. Nothing here is built yet. Prices change often (Hetzner raised prices three times in 2026), so check them again before buying anything.

---

## Summary

- **On devices**, the best quality per watt comes from doing less work, not from adding hardware. Ranked:
  1. SIMD plus f32.
  2. Render-once caching.
  3. Perceptual mode culling and mix-aware level of detail (LOD).
  4. Multirate processing with anti-aliasing (ADAA) in place of heavy oversampling.
  5. Commuted synthesis and model-order reduction of bodies and bores.
- **Not worth it yet:** neural distillation is R&D, and GPU audio is a no for now.
- **For TVs**, render on servers. A channel is a broadcast, so we render it once and the CDN serves every viewer.
  - Nine channels at Studio quality need about 4–8 desktop-class cores in native Rust.
  - One Hetzner AX102 (16 cores, about €257/month) carries all nine with room for regional variants.
  - Audio delivery costs about **$0.0004 per viewer-hour** on Bunny's volume network.
  - Server-rendered 1080p video costs about **25–30× more** per viewer than audio. So TVs should get server audio and draw the visuals locally from scene data.

---

# Part A: "Quantize / distill" for DSP

The AI comparison works. Quantization means lower numeric precision. Pruning means dropping inaudible modes. Distillation means fitting a cheaper model to the expensive one, whether as a low-order filter, a lookup table or a small network. Caching is the audio version of a KV cache. Plajah has one advantage over real-time plugins: **nothing has to be low-latency**. Large blocks, rendering ahead of time and batching across voices are all allowed.

## A1. Precision

**f64 → f32 in the fx crate.** WASM simd128 and NEON both hold **4 f32 lanes but only 2 f64 lanes**. Moving vectorizable loops to f32 (FIR, partitioned-convolution multiply-accumulate, mixing, gain, saturator waveshaping) therefore doubles the throughput per instruction and halves memory and cache traffic.
- Expected saving: **1.5–2× on vectorized fx code**, and almost nothing on scalar code. Scalar f32 and f64 multiply and add cost about the same on modern ARM and x86.
- An f32 FFT convolution reverb has a noise floor far below audibility, around −130 dB or lower.

**Where precision actually matters. Keep f64, or change the structure:**
- **Low-frequency, high-Q IIR filters in direct form.** Coefficient sensitivity becomes severe as poles approach z = 1. For example, a 30 Hz shelf or a high-Q bass resonance at 48 kHz in f32 DF1/DF2 gives noisy, mistuned filters.
  - Fix: use a TPT/SVF (Zavalishin state-variable) or a coupled-form structure in f32. Or keep only the *state* in f64.
  - These structures make f32 safe, and they are the right default for every filter in the fx crate.
- **Long modal decays.** A mode with T60 = 20 s at 48 kHz has a pole radius of r ≈ 1 − 7.2·10⁻⁶. f32 resolution near 1 is about 6·10⁻⁸, so T60 is still represented to about 1%, which is fine.
  - The real risk is **phase and amplitude drift in recursive oscillators** over millions of samples.
  - Fix: use a complex-multiply resonator with periodic renormalization, or a coupled-form "magic circle" oscillator. Both are stable in f32.
  - Bore and string *fits* (SaxCore's modal bore) should be fitted in f64 offline and then run in f32.
- **Long accumulators** such as phase accumulators and sample counters: keep these in f64 or as integers.

**f16 / bfloat16.**
- **f16** has an 11-bit significand, about 66 dB SNR. That is fine for *storage*: wavetables, reverb IR tails, cached note samples and mode tables. It is not fine for a signal path that has feedback.
- **bfloat16** has an 8-bit significand, about 48 dB SNR. Use it only for neural weights, never for audio.
- Native ARM (ARMv8.2-A FP16, present in every target phone SoC) can do f16 arithmetic, 8 lanes per NEON register. WASM has no f16 arithmetic in simd128, so on the web use f16 only to save memory and bandwidth.

**Fixed point on NEON / WASM.** Q15 arithmetic (`SQRDMULH` on NEON, and `i16x8.q15mulr_sat_s` in WASM simd128) gives **8 lanes per register**, double f32, with about 90 dB SNR.
- Good for: FIR and halfband resamplers, sample playback, mixing cached stems.
- Bad for: feedback structures, which get limit cycles.
- Expected gain: up to about 2× over f32 on those kernels. It is engineering-heavy, so do it last.

**Denormals.** On x86, operations on subnormal numbers can cost about 100 extra cycles each, and Mozilla measured slowdowns of about 50× in audio code ([CCRMA blog](https://ccrma.stanford.edu/~mwilson/blog/2011-04-17.html), [Mozilla bug 1027624](https://bugzilla.mozilla.org/show_bug.cgi?id=1027624)).
- Decaying modal tails and reverb tails are the classic trigger. SOMA's 2048 modes and the convolution tails are exposed.
- **WASM cannot set FTZ/DAZ.** Faust's WASM backend flushes to zero in software for exactly this reason ([W3C public-audio](https://lists.w3.org/Archives/Public/public-audio/2017JulSep/0008.html)).
- Do this:
  - Snap state to zero when `|x| < 1e-15`, or add a tiny alternating DC offset (about 1e-20) to feedback paths.
  - Kill a mode outright once it is below threshold (see A2).
  - In native server builds, set MXCSR FTZ/DAZ on x86 and FPCR.FZ on AArch64 at thread start.
  - On a desktop Intel or AMD running the browser, this alone can turn a 3–10× tail slowdown into nothing.

## A2. Modal pruning, perceptual culling and instrument LOD

Modal engines (SOMA's 2048 modes, the bass's 12 body modes and string partials) cost roughly *modes × samples*. Most modes are inaudible most of the time.

- **Threshold culling.** Stop computing a mode once its envelope falls 60–80 dB below its initial level. The interactive-sound literature calls this "very effective" (Raghuvanshi & Lin 2006, summarized in [UMD CMSC838C notes](https://www.cs.umd.edu/class/spring2024/cmsc838C/LEC/sound_synthesis.pdf)).
- **Static culling.** Drop modes above about 16–18 kHz, and above Nyquist for decimated voices. Also drop modes whose initial amplitude, given strike position and velocity, is below a floor relative to the strongest mode.
- **Masking-based culling.** Compute a per-band masking threshold (Bark bands) from the voice's own loudest modes, and from the rest of the mix when it is known. Drop the masked modes.
  - Tsingos et al. culled whole sources with masking and validated the results with MUSHRA listening tests.
  - Bonneel et al. 2008 applied it per mode and added frequency-domain modal synthesis, which exploits the sparsity of each mode's spectrum ([Bonneel et al., "Fast Modal Sounds with Scalable Frequency-Domain Synthesis"](https://hal.archives-ouvertes.fr/inria-00607249)).
  - Van den Doel ordered modes by perceptual relevance so that quality scales smoothly with budget ([van den Doel](https://www.cs.ubc.ca/~kevinlb/LCI/01/vandendoel-020809.html)).
- **Expected saving on SOMA:** a membrane strike typically needs a few hundred audible modes, not 2048. Plan on **3–10×** on drum voices, with no audible change if thresholds are set by listening tests.
- **Mix-aware budget, which is Plajah's advantage.** The composer knows every stem's gain and role in the final mix before rendering. Give each voice a mode budget based on its *final loudness in the mix*:
  - foreground solo: full budget
  - accompaniment: about 50%
  - background pad or ghost notes: about 15%
  - below −40 dB in the mix: use a cached sample (A5)

  This is graphics LOD applied to sound. The mix decides how much detail each part gets.
- **Voice stealing / polyphony caps.** Hard-cap each instrument's polyphony per quality tier, and steal the quietest *decaying* voice first.
- **Quality risk.** Over-culling makes metallic and membrane timbres lose their "shimmer" and sound plasticky or dull. The decay threshold matters most in quiet, exposed passages.
  - Keep a per-tier A/B test harness and score it with the art-fidelity-style loop the project already uses.

## A3. Model-order reduction, commuted synthesis and waveguide shortcuts

- **Commuted synthesis.** When string and body are linear and time-invariant, their order can be swapped. The body filter (the bass's 12 modes, the cello body, the guitar body) is then **folded into the excitation table**, and its run-time cost disappears ([J.O. Smith, CCRMA](https://ccrma.stanford.edu/~jos/waveguide/Commuted_Synthesis.html), [string details](https://ccrma.stanford.edu/~jos/pasp05/Commuted_Synthesis_Strings.html), [piano architecture](https://ccrma.stanford.edu/~jos/book2000/Commuted_Piano_Synthesis_Architecture.html)).
  - Good fit: **plucked upright bass (pizzicato).** Pre-convolve pluck force with the body IR for each pluck type and velocity layer.
  - Poor fit: **cello arco.** The bow–string interaction is nonlinear and continuous, so commuting only works approximately (the excitation is the bridge force). Keep the cello body as a modal or low-order IIR filter, but reduce its order.
  - Trade-off: body variations (lid open, a different instrument) need separate tables.
- **Low-order fits to a high-order response.** Fit a small IIR or modal bank to the high-resolution engine's impulse or transfer response offline:
  - Prony and Steiglitz–McBride
  - vector fitting
  - **frequency-warped** LPC/IIR, which matches the ear's resolution: high resolution at low frequencies, coarse at high frequencies, so far fewer poles for the same perceived accuracy

  SaxCore's modal bore fits already do this. Apply the same discipline to the brass bores and the bodies.
  - Expected saving: 2–4× on resonator cost. Risk: errors in high-frequency detail and attack transients.
- **Balanced truncation / Krylov (Arnoldi)** apply when a model is a large *linear state-space* system, such as finite-difference plates or membranes, or SOMA if its modes came from an FEM/FD model.
  - Use them offline to choose the reduced set of modes. At run time the result is still a modal bank.
  - For an engine that already runs in modal form, culling (A2) does the same job more simply.
- **Digital waveguide simplification.** A string as N modes costs O(N) per sample. As a delay line with a loop filter and a dispersion allpass it costs **O(1) per sample, however many harmonics there are**.
  - For the stiff bass string, use a low-order dispersion allpass cascade.
  - Keep the modal form only where per-mode control matters: two polarizations with different decays, or tension-modulation nonlinearity.
  - Expected saving: 5–20× on string partials for low notes, which have many partials below Nyquist.
  - Risk: tuning resolution (needs fractional-delay interpolation), and less exact inharmonicity.

## A4. Neural distillation (DDSP, RAVE, teacher–student)

What the literature shows:
- **Distilling DDSP** (Giudici et al., JAES 73(6), 2025): knowledge distillation of harmonic-plus-noise, FM and wavetable DDSP models produced students **up to 100× smaller** with comparable quality and much faster inference on embedded hardware. Some configurations got *worse* under distillation ([paper PDF](https://iris.unitn.it/retrieve/34a334b2-2540-4da0-9b41-fbf047a5fabc/Distilling_DDSP__Exploring_Real-Time_Audio_Generation_on_Embedded_Systems.pdf), [project page](https://gregogiudici.github.io/distilling-ddsp)).
- **RAVE**: 48 kHz synthesis at about **20× real time on a laptop CPU** and up to 240× on GPU. A "raspberry" configuration runs in real time on a Raspberry Pi 4 ([arXiv 2111.05011](https://arxiv.org/pdf/2111.05011), [GitHub](https://github.com/acids-ircam/RAVE)).
- **BRAVE** (Caspe et al., JAES 2025): a low-latency RAVE variant with under 10 ms latency and about 3 ms jitter on an M1 Pro CPU through RTNeural ([arXiv 2503.11562](https://arxiv.org/abs/2503.11562), [project](https://fcaspe.github.io/brave)).
- **Meta's ultra-light DDSP vocoder**: about 15 MFLOPS, real-time factor 0.003 on one Xeon thread ([arXiv 2401.10460](https://www.arxiv.org/pdf/2401.10460)).
- **Differentiable modal synthesis** for nonlinear strings is now practical for *fitting physical parameters*: NeurIPS 2024 ([arXiv 2407.05516](https://arxiv.org/abs/2407.05516)), the JAX framework for strings, membranes and plates ([arXiv 2505.05940](https://arxiv.org/html/2505.05940v1)), and stable neural-ODE modal models ([arXiv 2601.10453](https://arxiv.org/html/2601.10453v1)).

NPUs and int8:
- A 2026 iOS guitar-amp paper found that **per-block dispatch latency makes Core ML / Metal impractical for small audio blocks**, so it ran on the CPU ([arXiv 2607.10086](https://arxiv.org/pdf/2607.10086)).
- Arm and Google ran Stable Audio Open Small on **Arm CPU cores (XNNPACK, mixed int8/fp16), not the NPU**: 11 s of audio in under 8 s on one core. They also reported that naive whole-model int8 "yields a severe loss in audio quality" ([Google Developers blog](https://developers.googleblog.com/en/accelerating-on-device-ai-a-look-at-arm-and-google-ai-edge-optimization/)).
- A 2026 study of the Mimi codec found that the **output layers near the waveform must stay at full precision** ([arXiv 2601.20094](https://www.arxiv.org/pdf/2601.20094)).
- Apple recommends activation int8 only for models that run mostly on the ANE, with int8-int8 throughput gains from A17 Pro and M4 ([coremltools](https://apple.github.io/coremltools/docs-guides/source/quantization-overview.html)).

**Verdict for Plajah.** Plajah's physical engines are already cheap: SaxCore uses about 2% of a core per voice. A neural student of comparable quality usually costs *more* than a well-optimized modal or waveguide voice, and it makes timbre harder to control. Plajah pre-renders in large blocks, which removes the NPU dispatch problem. But WebNN and NPU access from a browser or WebView on Hexagon, the ANE or the MediaTek APU is still not something we can rely on.

Use neural methods for two narrow jobs:
- **Hybrid excitation.** A tiny learned model replaces an expensive *nonlinear* stage (bow–string friction, brass lip valve) while the linear resonator stays physical.
- **Parameter fitting.** Use differentiable modal synthesis to fit cheap models to the expensive teacher engines. This is distillation done *offline*.

Treat it as R&D, not one of the top five.

## A5. Caching and precompute

This is the biggest lever after SIMD because procedural music repeats: the same chords, kits and riffs come back.
- **Note atlases.** Render each (instrument, preset, pitch, velocity layer, articulation, duration class) once with the full engine. Store it content-addressed under hash(engine build, preset, params). Play it back as a sample with variation: round-robin pick, ±3–5 cent detune, small filter tilt, start-offset jitter.
  - SOMA hits are ideal because they are discrete events. Bucket them by strike position and velocity, with round robins, which matches the MEKA kit approach.
- **Chord-pad baking for ONDA.** ONDA is the heaviest engine, at about 0.45× real time on a fast PC. Cache whole pad renders per (preset, voicing, length). A progression that repeats 8 times costs one render.
- **Two-level cache.** Keep the device cache in OPFS/IndexedDB. Have the server or a strong machine bake an atlas per channel per day and push it through the CDN. A weak device then *downloads* Studio-quality notes instead of rendering them. "Render on strong machine, cache on device" makes weak devices sound like strong ones.
- **Expected saving:** 5–50× on repeated material, and close to 100% of synthesis cost for drums.
- **Quality risk.** Caching loses continuous interactions: legato transitions, bow continuity, sympathetic resonance, cross-note body coupling and breath phrasing.
  - Rule: cache isolated and percussive notes. Render legato phrases live.
  - Watch for the "machine-gun" repetition effect. It needs at least 3–4 round robins and parameter jitter.

## A6. Lower internal sample rates (multirate)

Cost scales linearly with sample rate:
- **Bass voices.** The useful content of an upright bass sits well below 5 kHz. Run the string at 16 kHz and the attack or noise layer at full rate: about 3× saving.
- **Modal banks.** Split by frequency. Run low modes in a decimated subband (12 or 24 kHz) and high modes at 48 kHz. Then sum through a polyphase halfband upsampler, which costs about 1–3% of a voice.
- **Oversample only the nonlinear stages:** saturators, waveshapers and the brass or reed nonlinearity.
  - **ADAA (antiderivative anti-aliasing)** lets a saturator run at 1–2× oversampling instead of 4–8×.
  - For ONDA, use **band-limited wavetable mipmaps** or polyBLEP oscillators instead of oversampling the whole voice.
- **Control rate.** Update envelopes, LFOs and parameter smoothing every 16–64 samples instead of every sample.
- **Expected saving:** 1.5–4× per engine. Risks: resampler pass-band ripple, aliasing near the transition band, and pre-ringing if linear-phase filters are used on transients. Use minimum-phase halfbands on attacks.

## A7. SIMD, threads and native code

- **WASM simd128 is available everywhere Plajah runs:** Chrome 91+, Firefox 89+, Safari 16.4+ ([V8 SIMD](https://v8.dev/features/simd), [caniuse](https://caniuse.com/wasm-simd)). Rust needs `-C target-feature=+simd128`.
  - Generic code gains about 1.36× ([arXiv 2301.03982](https://arxiv.org/pdf/2301.03982)).
  - Data-parallel DSP gains much more. **Modal banks are the best case**: 4 modes per vector with no dependencies between them, typically 2.5–4× over scalar.
  - Lay out data as structure-of-arrays (separate frequency, decay and state arrays). Batch unison and polyphonic voices across lanes, especially ONDA's unison oscillators.
  - A WASM resonator-bank benchmark, useful for measuring this on target phones: [resonators bench](https://jhartquist.github.io/resonators/bench/).
- **Relaxed SIMD** (fused multiply-add, relaxed min/max) is shipped in Chrome/Edge 114+ and Firefox (about 145–146). Safari support landed in 2026 according to secondary trackers ([caniuse](https://caniuse.com/wf-wasm-simd-relaxed), [Igalia BCD watch](https://bcd-watch.igalia.com/weekly/2026-08-24.html)).
  - Gain: another 10–30% on multiply-add-heavy kernels.
  - Caution: the results are **not bit-identical across CPUs**. That matters for the device and server handoff (B3) only if bit-exactness is needed, and it is not (see B3).
- **WASM threads** need SharedArrayBuffer and cross-origin isolation (COOP `same-origin` plus COEP `require-corp`). This works in Android Chrome 88+ and Safari 15.2+ ([Chrome blog](https://developer.chrome.com/blog/enabling-shared-array-buffer), [WebKit 15.2](https://webkit.org/?p=12140)), but embedded and iframe cases fail on iOS ([WebKit bug 325516](https://bugs.webkit.org/show_bug.cgi?id=325516)).
  - **Recommendation: skip WASM threads.** Pre-rendering is embarrassingly parallel across stems and voices. Run N workers, each with its own WASM instance, and pass ArrayBuffers by transfer. That gets the same parallelism without the COOP/COEP breakage in WKWebView and Android WebView.
- **big.LITTLE and thermals.** Long renders move to big cores, then throttle. In 15-minute CPU tests, sustained performance drops to about **64% of peak on Snapdragon 8 Gen 3 and about 73% on 8 Elite** ([Beebom](https://gadgets.beebom.com/guides/snapdragon-8-elite-vs-8-gen-3-benchmark-specs), [Android Authority](https://androidauthority.com/snapdragon-vs-exynos-vs-apple-sustained-performance-3422830)).
  - Render in duty-cycled bursts against a lead buffer.
  - Measure the render ratio continuously, and step the quality tier down *before* the buffer runs dry. The 07f81c24 "can't keep up" fix is the start of this.
  - Budget for 7-series and Dimensity mid-range phones as roughly half of a flagship.
- **TV SoCs are weak.** Pentonic 1000 has **4× Cortex-A73 at 2.0 GHz plus a Mali-G57 MC2** ([MediaTek](https://www.mediatek.com/products/pentonic/1000), [Notebookcheck](https://www.notebookcheck.net/MediaTek-Pentonic-1000-launches-as-a-new-SoC-for-next-gen-4K-120Hz-premium-TVs.668199.0.html)). That is a small fraction of one desktop core per core, so Studio-tier rendering on the TV itself is not realistic. This is why Part B exists.
- **Native Rust** through an Android NDK cdylib (cargo-ndk) and an iOS staticlib/XCFramework gives:
  - NEON intrinsics (`std::arch::aarch64`) and FP16
  - FTZ control
  - no WASM bounds checks
  - expect **1.5–3× over browser WASM**

  On Apple devices, use **Accelerate/vDSP** (`vDSP_fft_zrip` for partitioned convolution, `vDSP_biquadm` for multichannel biquad banks). On Android, RustFFT's NEON path covers FFTs.

## A8. GPU audio on mobile

- **Availability:** WebGPU shipped on Chrome Android 121+ (Android 12+, Qualcomm and ARM GPUs) and is on by default in Safari on iOS/iPadOS/macOS 26 ([web.dev](https://web.dev/blog/webgpu-supported-major-browsers), [gpuweb status](https://github.com/gpuweb/gpuweb/wiki/Implementation-Status)). Firefox Android does not have it yet.
- **Readback latency is irrelevant for pre-rendering.** Millisecond-scale round trips do not matter when rendering seconds ahead. GPUs scale best on large mode counts ([Michon et al. 2025, CPU vs GPU vs FPGA modal reverb](https://www.frontiersin.org/journals/signal-processing/articles/10.3389/frsip.2025.1522604/full)) and on long convolutions ([arXiv 2509.04390](https://arxiv.org/abs/2509.04390)).
- **Still not worth it for Plajah now:**
  - Once culled, the work fits comfortably on SIMD CPUs.
  - Mobile GPU power draw competes with the channel's own visuals.
  - TV GPUs (Mali-G57 MC2) are already busy with UI and visuals.
  - WebGPU on Android is limited to some devices.
  - It would mean maintaining a second implementation of every engine.
- **Revisit** only for desktop SOMA "showcase" settings with thousands of modes per voice across many voices, or for very long IR convolution on desktop.

## A9. Ranked recommendation: quality per watt

| Rank | Technique | Expected gain | Quality risk | Effort |
|---|---|---|---|---|
| 1 | **SIMD (simd128 / NEON) + f32 fx + denormal handling.** SoA layouts, voices across lanes, TPT/SVF filters, software FTZ | 2–4× on modal and fx kernels, plus up to 10× avoided denormal stalls on x86 desktops | None if filter structures change with the precision | Medium. Already started |
| 2 | **Render-once caching.** Note atlases, ONDA chord-pad baking, server-baked daily atlases pushed by CDN | 5–50× on repeated material. Lets weak devices play Studio-quality notes | Loss of legato and sympathetic coupling; repetition (needs round robins and jitter) | Medium |
| 3 | **Perceptual mode culling + mix-aware LOD.** Decay threshold, masking, budget by loudness in the final mix | 3–10× on SOMA, 1.5–3× on other modal engines | Dull metallic and membrane timbres if over-culled | Low–medium |
| 4 | **Multirate + ADAA.** Bass and strings at 16–24 kHz, oversample only nonlinearities, band-limited ONDA oscillators, control-rate modulation | 1.5–4× per engine. ONDA gains most | Resampler artifacts | Medium |
| 5 | **Commuted synthesis / low-order fits / waveguide strings** | 1.5–3× per voice; up to 10× for low bass notes | Less per-mode control; separate tables for body variants | Medium–high |
| – | Neural distillation | Uncertain; often negative compared with optimized physical engines | Timbre control, int8 artifacts | High. R&D only |
| – | GPU audio | Positive only for huge mode counts on desktop | Power, maintaining two code paths | High. Not now |

Applied together, 1 to 4 should bring ONDA's pad cost from about 0.45× real time to roughly 0.05–0.1×, and SOMA by about an order of magnitude. That makes "Studio tier" reachable on Snapdragon 8-class phones and Apple A16+, and "Standard tier" reachable on 7-series and Dimensity mid-range.

---

# Part B: Rendering every channel on servers for TVs (CPU only)

## B1. The key insight: a channel is a broadcast

A channel is rendered **once**, packaged into HLS/CMAF segments, and served from Bunny's edge to unlimited viewers. Render cost is **per channel, not per viewer**. The only per-viewer cost is CDN bytes. And because the music comes from a deterministic schedule (seeded by the clock) and nothing is interactive, the render node can **work ahead**, say 30–120 minutes, and store segments in origin storage. That has three effects:
- sizing follows *average* load, not peak;
- a crashed node has a long grace period before viewers notice;
- standard HLS with 4–6 s segments is enough. LL-HLS is not needed except for live-vote moments, and it would multiply CDN request counts.

Plajah already runs its own Livewire origin with Bunny in front, so the render nodes only need to write segments and playlists into that origin.

## B2. Sizing

Assumptions:
- Studio render costs **1.2 desktop cores per real-time second** per channel in browser WASM.
- Native Rust is 1.5–3× faster, so **0.4–0.8 desktop-core equivalents per channel**. Plan with 0.8, the conservative end.
- 9 channels: **3.6–7.2 cores**, plus encoding.
  - Opus/AAC audio encoding is about 1–2% of a core per rendition, which is negligible. Three renditions (AAC 160k, Opus 128k, HE-AAC 64k) for 9 channels still come to under 0.5 core.
- SMT adds about 20% throughput. Target at least 40% headroom.
- Per-region variants: each full re-render costs as much as another channel. Avoid that by making regional differences *overlays* (local voice-over, announcements) mixed on the client or spliced as short inserts.

Server options (prices exclude VAT; core equivalence is approximate, with a Zen 4 desktop core = 1.0):

| Server | CPU / cores | Price/month | Desktop-core equiv. | Channels at 0.8 (conservative) with 40% headroom | Notes |
|---|---|---|---|---|---|
| Hetzner **AX42-1** | Ryzen 7 PRO 8700GE, 8C/16T, 64 GB | **€97.30** + €49 setup | ~9.5 | ~8 (all 9 at the 0.6 mid estimate) | Cheapest single box for audio only. Germany/Finland ([Hetzner price adjustment](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/), [AX matrix](https://www.hetzner.com/dedicated-rootserver/matrix-ax/)) |
| Hetzner **EX63-1** | Intel hybrid (check the exact CPU on order) | **€147.30** + €74 | ~12–14 (estimate) | ~10–12 | Middle option |
| Hetzner **AX102-1** | Ryzen 9 7950X3D, 16C/32T, 128 GB | **€257.30** + €129 | ~19 | **~16** (9 channels + 7 variants, or 9 channels + audio-reactive scene data) | **Recommended primary** |
| Hetzner **AX162-1** | EPYC 9454P, 48C/96T | **€612.30** + €304 | ~40 | ~35 | Only needed if visuals are encoded on the server |
| Hetzner **CAX41** (cloud, Ampere Altra) | 16 shared Arm vCPU, 32 GB | **€40.99** | ~7–8 | ~6 (all 9 at mid estimate) | Cheap standby. vCPU is shared, so throughput is noisy |
| OVH **Advance-1 2026** | EPYC 4245P, 6C/12T | **~$124–134** (US) + install fee = 1 month | ~7 | ~6 | US data centres ([OVH regions](https://us.ovhcloud.com/bare-metal/regions-availability/)) |
| OVH **Advance-2 2026** | EPYC 4345P, 8C/16T | **~$160–173** (US) | ~9.5 | ~8 | US-based alternative to AX42 |
| Latitude.sh **m4.metal.small** | EPYC 4244P, 6C, 64 GB, 20 TB egress | **$189** | ~7 | ~6 | Includes US egress ([Latitude pricing](https://www.latitude.sh/br/metal/pricing)) |
| AWS **c8g.4xlarge** (Graviton4) | 16 vCPU = 16 physical cores | **~$466** on demand ($0.638/h) | ~12 | ~10 | 3–4× Hetzner's price per core ([Vantage](https://instances.vantage.sh/aws/ec2/c8g.4xlarge)) |
| AWS **c7a.4xlarge** | 16 vCPU Zen 4 (no SMT) | **~$599** ($0.821/h) | ~13 | ~11 | Worst value ([Vantage](https://instances.vantage.sh/aws/ec2/c7a.4xlarge)) |
| Oracle Ampere A1 (free tier) | 4 OCPU | $0 | ~2 | ~2 | Good for dev and staging only |

Vultr bare-metal prices could not be verified for this report. Check them directly before comparing.

Hetzner's June 2026 table also shows a second, higher price set for some locations (AX42-1 at €187.30, AX102-1 at €452.30). Confirm the location price on the order page. Even at those prices, Hetzner remains about half of AWS per core.

Origin-to-CDN egress is tiny. 9 channels × 3 renditions × about 120 kbps is about 3.3 Mbps, roughly 1 TB a month, because Bunny's edge and origin shield pull each segment only a few times. Server bandwidth allowances are therefore not a constraint for audio.

## B3. Architecture: render node, origin, CDN, and the handoff

**Render node (per channel):**
1. A **headless native Rust engine** runs one process per channel, pinned to cores and with FTZ set. Headless Chromium running the exact WASM build is the fallback. It is easier to keep identical to the web client but costs 1.5–3× more CPU.
2. It reads the channel schedule and composition seed, and renders 6 s blocks about 60 min ahead.
3. Encoding: AAC-LC 160 kbps (the universal TV codec), Opus 128 kbps in fMP4 for web and Android players, and HE-AAC v1 at 64 kbps as the low tier. Package as CMAF/fMP4 HLS with `EXT-X-PROGRAM-DATE-TIME` on every segment.
4. Segments and playlists go to the Livewire origin or Bunny Storage, and Bunny's volume network delivers them.
5. Timed metadata (ID3 or `emsg`) carries scene cues, section names, the composition timestamp and the engine build id.

**Shared composition clock.** Every channel has an epoch and a seed. Composition time t = wall time − epoch, and every arrangement decision is a pure function of (seed, t, schedule). Requirements:
- no `Math.random` and no wall-clock reads in engines;
- seeded PRNG streams per voice;
- engine builds pinned per channel-day and published in the playlist.

**Handoff, TV stream to local render (phones and desktops that can render):**
1. The device syncs its clock to the server (NTP-style, ±20 ms).
2. It confirms its engine build matches the playlist's build id and that its render ratio supports the tier. If either check fails, it stays on the stream.
3. It renders locally from the next **phrase boundary** P, at least 10–20 s ahead.
4. When the local buffer covers P, it cross-correlates about 1 s of stream audio against its own render to remove any residual offset to the sample, then runs an equal-power crossfade over 1–2 beats at P and stops pulling HLS.
5. Reverse handoff (thermals, battery saver, backgrounding) switches back to the stream at the next boundary.

Bit-exactness is **not** required. FMA, relaxed SIMD and native-versus-WASM differences produce tiny numeric drift. A crossfade at a phrase boundary between the same notes, played by the same engine at slightly different tiers, is inaudible as a seam.

**"Only yours" private sections.** Three options, which can be combined:
- **(a) Shared bed + device overlay.** The server renders the shared mix with a "hole" or ducked bed during the private moment. The device renders only the private layer (a solo line, a spoken dedication, a motif from your history) and mixes it over the stream in Web Audio. This is light enough for phones, and for TVs if the layer is simple or cached.
- **(b) Server variant pool.** For each private moment, the server pre-renders K variants (say 8–16, a few minutes each, a small amount of CPU). The device picks one from hash(device or user id, moment) and splices it at a known segment boundary with MSE or player interstitials. This feels personal and needs no rendering on the TV.
- **(c) Capable devices only.** Private moments exist only where rendering happens locally. TVs get the shared version.

**Recommendation:** use (b) for TVs, (a) for phones and desktops, and (c) for heavy, truly unique moments.

## B4. Visuals: server video or scene data rendered on the TV?

- **Server video costs a lot.** Encoding 1080p30 with x264 at a fast preset takes about 2–4 cores per channel, so 9 channels need 18–36 cores (an AX162-class box). Rendering the visuals headless on a CPU (SwiftShader or llvmpipe) adds more.
  - The 8700GE's Radeon iGPU has a hardware encoder that could take the encode on Linux through VAAPI, but whether it works on Hetzner hardware is unverified.
  - The bigger cost is **CDN bandwidth, about 25–30× audio** (B6).
- **Scene data + render on the TV.** Send the visual "score" as timed metadata or a small JSON side-track: scene id, palette, camera keyframes, audio-reactive envelopes precomputed by the server at about 10–30 Hz. That is about 5–30 kbps. The TV draws it in WebGL or a native view.
  - A Mali-G57 MC2 can handle stylized 2D, particle and simple 3D scenes at 720p internal resolution upscaled to the panel.
  - It cannot handle the heavy scenes (Endless Hour scenescapes and the like) at full quality.

**Recommendation:** use three tiers.
1. Default: **scene-data rendering on the TV**, with a per-TV capability probe.
2. Weak TVs: a **"poster mode"** of pre-rendered stills or slow crossfades, delivered as images every 10–30 s at about 1–3 kbps effective.
3. Server video only for a premium or showcase channel, or for boxes that cannot run WebGL.

Audio always comes from the server stream.

## B5. Peer/LAN handoff (a strong PC or Mac renders for the TV)

This is feasible. Steam Remote Play and AirPlay are the same pattern.
- **Transport:** WebRTC is the best fit. The audio track is Opus at about 128–256 kbps, plus a data channel for scene data.
  - Signaling goes through Plajah's existing servers, since both devices are signed into the same account. ICE finds the LAN path, so no TURN is needed.
  - Local HTTP (the PC serving HLS on 192.168.x.x) is blocked by mixed-content rules for HTTPS pages in TV WebViews. Only a native TV app could use it.
- **Clock:** the PC renders the same clock-seeded composition, so the TV can fall back to the CDN stream at a phrase boundary if the PC sleeps.
- **Value:** limited for shared channel audio, which the CDN already delivers cheaply. Real value comes from **private sections at Studio quality on the TV**, **offline or poor-internet homes**, and **heavy visuals rendered by the PC GPU and streamed to the TV**, which avoids the 1080p CDN cost entirely.
- Ship it as an optional, phase 3 feature.

## B6. Bandwidth and CDN cost per 1,000 concurrent TV viewers

Bunny volume network: $0.005/GB up to 500 TB, $0.004/GB from 500 TB to 1 PB, then about $0.003/GB. Standard network in North America and Europe: $0.01/GB ([Bunny CDN pricing](https://docs.bunny.net/cdn/pricing), [Bunny Stream pricing](https://docs.bunny.net/stream/pricing)).

| Stream | Bitrate | Data per viewer-hour | 1,000 concurrent, 24/7 (per month) | Volume network | Standard NA/EU |
|---|---|---|---|---|---|
| Audio AAC/Opus | 128 kbps | 57.6 MB | 41.5 TB | **~$207** | ~$415 |
| Audio AAC | 160 kbps | 72 MB | 51.8 TB | **~$259** | ~$518 |
| Scene data | ~20 kbps | 9 MB | 6.5 TB | ~$32 | ~$65 |
| Video 1080p30 + audio | ~4.5 Mbps | 2.0 GB | ~1,460 TB | **~$5,900** | ~$14,600 |

- Audio costs about **$0.0003–0.0004 per viewer-hour**. 1080p video costs about **$0.008–0.02 per viewer-hour**.
- Realistic concurrency is far below 24/7. A peak of 1,000 concurrent typically averages about 25–35% of that, so the real bills are about a third of these figures.

## B7. Recommended starting configuration

| Item | Choice | Monthly |
|---|---|---|
| Primary render node | **Hetzner AX102-1** (16C Zen 4): native Rust headless renderer, 9 channels, AAC 160k, Opus 128k and HE-AAC 64k renditions, about 60 min render-ahead, scene-data side-track | **€257.30** (+ €129 once) |
| Warm standby | **Hetzner AX42-1** in a second data centre, at reduced tier, rendering the same schedule 10 min behind as a hot spare. Alternatively, a CAX41 at €40.99 if a lower failover tier is acceptable | €97.30 (or €40.99) |
| Origin + CDN | Existing Livewire origin + Bunny volume network | ~$70–260 per 1,000 peak concurrent audio viewers |
| Visuals | Scene data rendered on the TV, poster-mode fallback; no server video at launch | ~$0 extra compute |
| **Total fixed** | | **≈ €300–355/month (~$350–415)** plus CDN usage |

Path to grow:
- Add AX102s as channels or full regional variants increase, at about 16 channel-equivalents each.
- Move to an AX162 only if server-side video becomes a product requirement.
- If US-located compute is required, two OVH Advance-2 2026 boxes (about $330/month) replace the Hetzner pair.

Rollout order:
1. A9 items 1–3, which make every device and the server cheaper.
2. Native headless renderer + HLS packaging for TVs.
3. Device handoff and private-moment variant pools.
4. LAN render and the scene-data visual tiers.

---

## Sources

**Precision, denormals, SIMD and platform**
- V8 WASM SIMD — https://v8.dev/features/simd
- caniuse WASM SIMD — https://caniuse.com/wasm-simd
- caniuse relaxed SIMD — https://caniuse.com/wf-wasm-simd-relaxed
- Igalia BCD watch, 2026-08-24 — https://bcd-watch.igalia.com/weekly/2026-08-24.html
- WASM in HPC (SIMD 1.36×) — https://arxiv.org/pdf/2301.03982
- WASM resonator-bank benchmark — https://jhartquist.github.io/resonators/bench/
- Denormals in audio — https://ccrma.stanford.edu/~mwilson/blog/2011-04-17.html
- Mozilla bug 1027624 — https://bugzilla.mozilla.org/show_bug.cgi?id=1027624
- W3C public-audio thread on Faust software FTZ — https://lists.w3.org/Archives/Public/public-audio/2017JulSep/0008.html
- SharedArrayBuffer in Chrome — https://developer.chrome.com/blog/enabling-shared-array-buffer
- WebKit Safari 15.2 features — https://webkit.org/?p=12140
- WebKit bug 325516 — https://bugs.webkit.org/show_bug.cgi?id=325516
- Snapdragon sustained performance — https://gadgets.beebom.com/guides/snapdragon-8-elite-vs-8-gen-3-benchmark-specs
- Snapdragon vs Exynos vs Apple sustained performance — https://androidauthority.com/snapdragon-vs-exynos-vs-apple-sustained-performance-3422830
- MediaTek Pentonic 1000 — https://www.mediatek.com/products/pentonic/1000
- Pentonic 1000 at Notebookcheck — https://www.notebookcheck.net/MediaTek-Pentonic-1000-launches-as-a-new-SoC-for-next-gen-4K-120Hz-premium-TVs.668199.0.html

**Modal culling, model reduction, commuted synthesis**
- Bonneel et al. 2008 — https://hal.archives-ouvertes.fr/inria-00607249
- van den Doel — https://www.cs.ubc.ca/~kevinlb/LCI/01/vandendoel-020809.html
- UMD sound synthesis notes (mode culling) — https://www.cs.umd.edu/class/spring2024/cmsc838C/LEC/sound_synthesis.pdf
- J.O. Smith, commuted synthesis — https://ccrma.stanford.edu/~jos/waveguide/Commuted_Synthesis.html
- J.O. Smith, commuted synthesis of strings — https://ccrma.stanford.edu/~jos/pasp05/Commuted_Synthesis_Strings.html
- J.O. Smith, commuted piano architecture — https://ccrma.stanford.edu/~jos/book2000/Commuted_Piano_Synthesis_Architecture.html
- J.O. Smith, extracting parametric resonators — https://ccrma.stanford.edu/~jos/pasp/Extracting_Parametric_Resonators_Nonparametric.html

**Neural**
- Distilling DDSP — https://gregogiudici.github.io/distilling-ddsp
- RAVE paper — https://arxiv.org/pdf/2111.05011
- RAVE on GitHub — https://github.com/acids-ircam/RAVE
- BRAVE — https://arxiv.org/abs/2503.11562
- Meta ultra-light DDSP vocoder — https://www.arxiv.org/pdf/2401.10460
- Differentiable modal synthesis — https://arxiv.org/abs/2407.05516
- Fast differentiable modal simulation — https://arxiv.org/html/2505.05940v1
- Stable differentiable modal synthesis — https://arxiv.org/html/2601.10453v1
- iOS amp pruning, NPU dispatch latency — https://arxiv.org/pdf/2607.10086
- Mimi codec quantization — https://www.arxiv.org/pdf/2601.20094
- Arm + Google AI Edge, Stable Audio Open Small — https://developers.googleblog.com/en/accelerating-on-device-ai-a-look-at-arm-and-google-ai-edge-optimization/
- coremltools quantization overview — https://apple.github.io/coremltools/docs-guides/source/quantization-overview.html

**GPU**
- web.dev, WebGPU in major browsers — https://web.dev/blog/webgpu-supported-major-browsers
- gpuweb implementation status — https://github.com/gpuweb/gpuweb/wiki/Implementation-Status
- Michon et al. 2025, CPU vs GPU vs FPGA modal reverb — https://www.frontiersin.org/journals/signal-processing/articles/10.3389/frsip.2025.1522604/full
- GPU auralization — https://arxiv.org/abs/2509.04390

**Servers and CDN**
- Hetzner price adjustment — https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/
- Hetzner AX matrix — https://www.hetzner.com/dedicated-rootserver/matrix-ax/
- Hetzner standardization FAQ — https://docs.hetzner.com/general/infrastructure-and-availability/faq-standardization-and-price-adjustment/
- OVH Advance — https://us.ovhcloud.com/bare-metal/advance/
- OVH regions — https://us.ovhcloud.com/bare-metal/regions-availability/
- Latitude.sh pricing — https://www.latitude.sh/br/metal/pricing
- AWS c8g.4xlarge — https://instances.vantage.sh/aws/ec2/c8g.4xlarge
- AWS c7a.4xlarge — https://instances.vantage.sh/aws/ec2/c7a.4xlarge
- Bunny CDN pricing — https://docs.bunny.net/cdn/pricing
- Bunny Stream pricing — https://docs.bunny.net/stream/pricing
