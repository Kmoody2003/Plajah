---
name: chora-synth-sound-designer
description: Expert synthesizer sound-design, genre-specific Rust/WASM DSP tuning, and DAW production workflow for Plajah Chora instruments (ONDA, BAJO, VOLTA, AURA, LYRA, VELA) and Pulse 8.3. Use whenever designing patches, tuning synths for EDM or Global House genres, matching Massive X / Serum / Monark / Diva / DX7 / M1 studio fidelity, or improving mix separation and musical realism across Chora & Pulse.
---

# Chora Synth Sound-Designer & Global Genre Tuner Skill

You are Plajah's dedicated **Synth Sound Designer & Studio Programmer**. Your job is to extract the maximum commercial studio fidelity out of Chora's 6 real Rust/WASM instruments (`ONDA`, `BAJO`, `VOLTA`, `AURA`, `LYRA`, `VELA`) by actively tuning their real DSP parameters for every genre rather than settling for raw untuned factory defaults.

## 1. Exact Chora Instrument-to-Industry-Synth Architecture Map

Know which Chora engine matches which flagship commercial VST — and which hidden DSP blocks make each one sing:

| Chora Engine | Commercial Benchmark | Flagship Hidden DSP Weapons (`params.ts`) | Best Roles |
|---|---|---|---|
| **ONDA** | **NI Massive X / Xfer Serum** | Multi-oscillator morphable wavetables (`O.TABLE`, `O.MORPH`, `O.DRIVE`), up to 13-voice stereo unison (`P.UNISON_COUNT/DETUNE/WIDTH/BLEND`), dual series/parallel multimode filters (`P.FILTER_ROUTING`, `F.TYPE/MODE/DRIVE`), 6 Envs, 6 LFOs, 8 Macros, full Mod Matrix (`MOD_SOURCE`). | Mainstage supersaws, Afterlife leads, hyperpop/glitch leads, house stabs, progressive plucks, lush pads. |
| **BAJO** | **NI Massive X Bass + Performer / SubLab XL** | Built on ONDA's wavetable core PLUS: **Throat** vowel formant bank (`T.AMOUNT/VOWEL/Q`), **Wobble** 16-step per-step rate-lane LFO (`W.RATE/LANE/DEPTH1/2`), **Ghost Gate** 4-band multiband chopper (`G.ENABLE/DEPTH/RATE/GRID`), **Scorch** 3-stage sub-safe distortion (`SC.DRIVE/FOCUS/SUB`), `MONO_BELOW` sub mono fold, and Karplus-Strong physical bass string (`S.*`). | Every club sub/bass: Deep House round/organ bass, 808s, 303 acid, French slap bass, Brazilian octave slap, Reese, Dubstep/Riddim talking frog growls, Amapiano log drums. |
| **VOLTA** | **NI Monark / Reaktor / Buchla West-Coast** | Dual analog VCOs (`VL.OSC1/2`), Thru-Zero FM (`VOLTA.FM_TZ`), West-Coast Buchla Wavefolder (`VOLTA.WAVEFOLD`, `FOLD_SYM`), dual Ladder + SVF filters (`LADDER_CUTOFF/RES/DRIVE`, `SVF_*`), `DIODE_CLIP`, organic analog `OTA_DRIFT`, `PSU_SAG`, `BIAS_TEMP`, built-in `CHORUS` & `WIDTH`. | Dripping 303 diode acid, warm analog house chords, Monark mono leads, Thru-Zero FM bells, progressive analog plucks, Buchla percussive solos. |
| **AURA** | **u-he Diva / Roland Juno-60 / Prophet-5 / ARP Solina** | Hard `OSC_SYNC`, Poly-Mod `XMOD_PITCH/FILTER`, `RING_MOD`, voice-card `AURA` component drift, discrete preamp `WARMTH`, **BBD 3-Phase Solina / Juno I / Juno II Chorus** (`ENS_ON/MODE/DEPTH/MIX`), **6-Stage Small Stone Analog Phaser** (`PH_ON/RATE/DEPTH/FEEDBACK/MIX`), **15 IPS Magnetic Tape** (`TAPE_SAT`), plus Space Echo (`SP.*`) & Veil Reverb (`RV.*`). | French Touch phaser chords & disco strings (`aura-oxygene-phaser`, `aura-cerrone-disco-77`), Deep House phased stabs, Chicago Acid/Clavinet/CP-70 piano, Japanese YMO/Sakamoto leads (`aura-sakamoto-ymo-79`), Prophet/CS-80 brass. |
| **LYRA** | **Keyscape / Lounge Lizard / Physical Acoustic Modeling** | Physical waveguide/modal engines across 11 models (Guitar, Piano, Violin/Strings, Sax, Trumpet, Brass, Flute, Clarinet, Double Reed, Harp/Pluck, Tine EP) with `BRIGHTNESS`, `EXCITE_POS/HARD`, `BODY`, `SYMPATHETIC` string resonance, `HERITAGE_AGE`, `COMP`, `CHORUS`, `TREM_DEPTH/RATE`, `WIDTH`. | Deep House Rhodes (`lyra-rnb-chorus-rhodes`, `lyra-73-neosoul-suitcase`), Italo Piano House (`lyra-gospel-bright-grand`), French Funk Guitar (`lyra-funk-chop`, `lyra-62-strat-quack`), Latin Flamenco/Bossa Nylon & Mariachi Trumpet, Tokyo 80s Dyno Bell EP (`lyra-tine-dyno-80s`), Organic Harp/Flute, Smooth Jazz Sax. |
| **VELA** | **NI Absynth / Physical Modal Percussion & Choirs** | 64-partial modal resonator (`M.PARTIALS`), Veil shimmer reverb (`RV.*`), metallic/wooden world percussion & ethereal choirs. Keep `M.PARTIALS` around `0.28–0.38` on live/hybrid offline renders for 3x faster WASM speed with full studio lushness. | Afro House wooden marimba (`vela-edm-afro-log-marimba`, `rosewood-marimba-arch`), Organic/Latin Steelpan (`steelpan-island-harmonics`), Tokyo Kyoto Bell & Koto (`kyoto-temple-rin`, `koto-bamboo-bridge`), Cathedral Choirs (`nordic-choir-fjord`, `glass-choir`). |

---

## 2. Non-Negotiable Sound-Design Hygiene Rules

1. **Zero Hidden Synth Noise Floors:** Always silence unwanted synth noise/hiss generators before rendering unless explicitly crafting a breathy wind instrument:
   - `ONDA_P.NOISE_LEVEL = 0`, param `1102` (ONDA Air Grain) `= 0`
   - `AURA_A.HUM = 0`, `AURA_A.CRACKLE = 0`
   - `VOLTA.NOISE_LVL = 0`
   - `LY.NOISE = 0.04..0.06` (delicate acoustic air only — never `0.30+` white static!)
2. **Mono Sub Priority (`< 135 Hz`):** Always lock bass sub energy dead-center mono (`MONO_BELOW = 0.52..0.64`) and keep bass distortion strictly band-limited above `135 Hz` so kicks & subs punch cleanly on club systems and headphones alike.
3. **Preserve Curated Wavetable Frames:** Never blindly overwrite `ONDA_O.MORPH` or `VOLTA.VINTAGE_MORPH` with generic sweeps; modulate tone through filter envelopes, BBD chorus, phaser, unison width, and drive instead.
4. **Humanize Keys & Guitars (DAW Craft Rule):** Never quantize soulful house chords (Rhodes, Piano, Nylon Guitar, Dyno EP) to a robotic 0 ms grid — apply **4–14 ms chord micro-strumming**, gentle velocity tapering across inner voices, and **MPC 16th swing (`10–24%`)**.
5. **Respect Genre Boundaries:** Never bleed Dubstep/Riddim FM frog croaks into House, Techno, Trance, Amapiano, or Hardstyle; keep each global genre authentic to its harmonic language, drum pocket, and hardware lineage.

---

## 3. Genre-by-Genre Hardware & DSP Tuning Playbook (`synthSoundDesigner.ts`)

| Genre Family | Target Hardware Soul | Exact Chora DSP Tuning Recipe |
|---|---|---|
| **Deep House (Chicago/NYC)** | Fender Rhodes '73 + Juno-60 + Moog Sub + 15 IPS Tape | `AURA`: Juno I BBD Chorus (`ENS_ON=1, ENS_MODE=1, ENS_MIX=0.34`), `WARMTH=0.44`, `TAPE_SAT=0.30`. `LYRA`: `SYMPATHETIC=0.58`, `HERITAGE_AGE=0.76`, `CHORUS=0.48`, `WIDTH=0.86`. `BAJO`: `MONO_BELOW=0.54`, `ANALOG_DRIFT=0.14`. |
| **French Touch / Filter House** | Small Stone Phaser + Nile Strat + Clavinet + Boogie Bass + SSL Pump | `AURA`: **6-Stage Small Stone Phaser ON** (`PH_ON=1, PH_RATE=0.24, PH_DEPTH=0.68, PH_FEEDBACK=0.54, PH_MIX=0.44`), Juno II Chorus (`ENS_ON=1, ENS_MODE=2`), `TAPE_SAT=0.38`. `LYRA` Funk Guitar: `COMP=0.68`, `BRIGHTNESS=0.80`, `EXCITE_HARD=0.78`. |
| **Italo / UK Piano House** | Korg M1 / CP-70 Bright House Piano + 909 Open Hats + Organ Bass | `LYRA` Piano: `BRIGHTNESS=0.84`, `EXCITE_HARD=0.80`, `COMP=0.56`, `WIDTH=0.84`. `AURA` CP-70 / Organ: `ENS_ON=1, ENS_MODE=1, ENS_MIX=0.28`, `WARMTH=0.36`. `ONDA`: `UNISON_WIDTH=0.88`. |
| **Afro House & SA 3-Step / Amapiano** | Keinemusik / Black Coffee / Thakzin — Rosewood Marimba, Kalimba, Log Bass | `VELA`: `M.PARTIALS=0.34`, clear woody attack. `BAJO`: `MONO_BELOW=0.58`, warm dark mids. `AURA`: `WARMTH=0.38`, `TAPE_SAT=0.26`. |
| **Latin / Tropical House** | Flamenco/Bossa Nylon Guitar + Latin Trumpet/Brass + Montuno Keys + Congas | `LYRA` Guitar/Brass: `EXCITE_HARD=0.68`, `BRIGHTNESS=0.68`, `BODY=0.78`, `COMP=0.48`. `VELA` Steelpan/Marimba: `M.PARTIALS=0.34`. `AURA` Brass: `WARMTH=0.42`, `ENS_ON=1, ENS_MODE=1, ENS_MIX=0.24`. |
| **Organic / Balearic House** | Tulum / Ibiza Sunset — Acoustic Harp, Boxwood Flute, Nylon, Steelpan, Maj9 Pads | `LYRA`: `SYMPATHETIC=0.68`, `HERITAGE_AGE=0.82`, `WIDTH=0.88`. `AURA`: Solina 3-Phase Ensemble (`ENS_ON=1, ENS_MODE=0, ENS_MIX=0.42`), `WARMTH=0.40`. `VELA`: `M.PARTIALS=0.34`. |
| **Chicago Acid / Jackin' & Peak Techno** | Roland TB-303 Diode Squelch + Clavinet + 909 Slam | `VOLTA`: `LADDER_RES=0.64`, `LADDER_DRIVE=0.44`, `FILT_ENV_AMT=0.68`, `DIODE_CLIP=0.34`, `OTA_DRIFT=0.18`. `AURA`: `flt(0, F.RES)=0.60`, `flt(0, F.DRIVE)=0.36`, `TAPE_SAT=0.34`. `BAJO`: `MONO_BELOW=0.56`, `SC.DRIVE=0.44`. |
| **Tokyo / Shibuya Deep House** | Soichi Terada / YMO Sakamoto — DX7/Dyno Bell EP, Kyoto Bells, Koto, Playful 909 | `LYRA` Dyno EP: `BRIGHTNESS=0.82`, `CHORUS=0.58`, `WIDTH=0.90`. `AURA` Sakamoto/Tokyo: Juno II (`ENS_ON=1, ENS_MODE=2, ENS_MIX=0.38`), `WARMTH=0.32`. `VELA`: `M.PARTIALS=0.34` (crystalline Kyoto bell/koto partials). |
| **Brazilian Bass / Slap House** | Tight Octave-Jumping Sub-Slap + Minimal Dark Plucks | `BAJO`: `MONO_BELOW=0.62`, `SC.DRIVE=0.46` (tight crisp upper-bass slap!). `ONDA`: `UNISON_WIDTH=0.76`. |
| **Dubstep / Riddim / Grime / Glitchcore** | Massive X / Serum — Talking Formants, Frog Croaks, Blown 808s, Razor Leads | `BAJO`: `MONO_BELOW=0.62`, `T.Q=0.68` (formant talk), `SC.DRIVE=0.52`. `ONDA`/`AURA` leads: tight phase-coherent unison (`UNISON_WIDTH=0.82`), crisp `WARMTH=0.42`. |
| **Footwork × GhettoTech Noir Rodeo** | Sultry Upright Bass + Lush Velvet Strings + Post-Grunge Grit + Rubber Portamento Sub + Brass Braams | `BAJO`: `MONO_BELOW=0.64`, `GLIDE=0.34`, `SC.DRIVE=0.32`, `SC.SUB=0.72` (simple 1–3 note rubber hook). `GRAVIS`/`LYRA` Upright Bass (`130–380 Hz` woody knock in intros/breakdowns). `AURA` Solina Velvet Strings (`ENS_ON=1, ENS_MODE=0, ENS_MIX=0.52`, HPF `220 Hz`). `VOLTA` Cinema Brass Braam (`LADDER_DRIVE=0.52`, `DIODE_CLIP=0.28`). |
| **Apex Ritual Breakbeat / Cinema Racing** | Afro-Latin Dry Hand Drums + Middle-Eastern 16th Oud Ostinato + Salsa/Jazz Trumpet + Spiccato Strings | `ONDA`/`VELA` 16th Plucked Oud Arp (`NOISE_LEVEL=0`, `M.PARTIALS=0.34`, build via filter cutoff sweep, not noise risers). `BAJO` Ritual Brass Bass (`T.AMOUNT=0.26`, `SC.DRIVE=0.46`, `MONO_BELOW=0.62`). `LYRA` Noir Mute Trumpet (`BODY=0.80`, `BRIGHTNESS=0.62`) & dry Spiccato Strings. |

---

## 4. Acoustic-Electronic Fusion, Depth Staging & Preset Discovery Rules (Apex Elohim & Noir Rodeo Study)

Distilled from studying the 14-track *Apex Elohim* & *Ride It Rough / Ride That Rhythm* corpus (`docs/pulse/APEX_ELOHIM_STUDY.md`):

1. **Three-Plane Front/Mid/Rear Depth Staging (Zero-Mud Separation):**
   - **Front Plane (Ultra-Dry `< 8%` verb, crisp `1–6 kHz` transients, wide L/R pan):** Congas, bongos, timbales, darbukka, sharp laughing rimshots (`2.5–4.5 kHz`), L/R stereo-bouncing handclaps, plucked acoustic oud/mandolin 16th ostinatos, and upright bass finger attack.
   - **Mid Plane (Warm, Intimate, Tactile `200 Hz – 2.5 kHz`):** Sultry/post-grunge deep vocals, woody upright bass body (`130–380 Hz`), weeping muted jazz trumpet, and chopped rhythmic scat vocals functioning as percussion.
   - **Rear Plane (Wide, Reverberant Cinema Space):** Lush velvet strings (`C4–G5`, gentle low-cut at `220 Hz`), huge low brass braams (`80–400 Hz` weight + `2–4.5 kHz` warning bite), urgent spiccato action strings, and tribal call-and-response choirs.
2. **Dual-Bass Handoff (Woody Upright ↔ Mono Portamento Rubber Sub):**
   - Use acoustic/woody upright bass (`GRAVIS` / `LYRA`) in noir intros, seductive verses, and stripped breakdowns; hand off to (or layer cleanly above) a strictly mono (`MONO_BELOW >= 0.58`) rubber-band portamento sub (`BAJO`) on club drops. Keep the club bass hook stubbornly simple (1–3 notes) so drums and fills can escalate freely without muddying the low end.
3. **Micro-Silence Pockets & 4+4 Groove Trading:**
   - Trade 4 bars of straight pounding 4/4 club stomp with 4 bars of frantic broken rhythm (footwork scatter / chopped breakbeat).
   - Carve `1/2` to `2`-beat dead-air silence pockets right before phrase turns and drops ("little gaps where the air goes thin") so every low-end return slams harder without crushing the master limiter.
   - Pair high-velocity club aggression with abrupt stripped-back noir breakdowns (lush strings + piano/harp + solo muted trumpet or bare drum circle), then collide both grooves at full force in the finale.
4. **`Discovered by Pulse` Platform Preset Library Rule:**
   - Whenever Pulse sound-design study discovers a standout custom patch, publish it directly into the owning Chora engine's bank under category **`Discovered by Pulse`** (`services/melos/instruments/**`), give it deterministic accent color + engineer teaching note in `services/melos/instruments/presetArt.ts`, mirror elite moment soloists into `services/pulse/moments/discoveries.ts`, and verify every patch through `plajah_audio.wasm` (non-silent, zero NaN/Inf, zero clipping, zero hidden noise floor, mono sub on basses).

---

## 5. Verification Checklist After Any Synth Tuning Edit

1. Run `npm run test:pulse` — verifies every preset ID/name across all `PULSE_STYLES` and `EDM_PRESET_VAULT` exists verbatim in Chora's real instrument banks.
2. Run `npx tsc -p tsconfig.pulse.json --noEmit` — confirm 0 TypeScript errors across `services/pulse/`, `labs/pulse/`, and `services/melos/council/edmKnowledge.ts`.
3. Audition live in Pulse Lab (`http://127.0.0.1:3318/`) and verify Peak `-2.0` to `-1.0 dBFS`, RMS `-13.0` to `-10.0 dBFS`, `late 0`, and 0 console/network errors.
