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
| **CORNU** | **Physical Brass Section (Lip-Valve & Wave-Steepening Horn Modeling)** | Real brass bore + flared bell radiation (`CN.BELL`, `CN.BRASSINESS`, `CN.TONGUE`, `CN.LIP`, `CN.HAND`, `CN.ENSEMBLE`, `CN.SECTION`, `CN.ARTIC`). **CRITICAL:** Always set `CN.MOD_DYN = 0` for studio/automated parts so note velocity drives horn bite directly rather than waiting on CC1 modwheel! | Explosive 8-player funk/big-band stabs (`cornu-pulse-apex-horn-stabs`), subterranean bass trombone/tuba braams (`cornu-pulse-rodeo-braam`), heroic French horn fanfares (`cornu-pulse-horn-riser-swell`). |
| **ARCO** | **Physical Bowed String Orchestra (Stick-Slip Helmholtz Bow + Bridge Filter)** | Real bow-string physics (`AR.BOW_POS`, `AR.BOW_FORCE`, `AR.BOW_SPEED`, `AR.ROSIN`, `AR.BODY`, `AR.TIGHTNESS`, `AR.BASS_OCTAVE`, `AR.WIDTH`). **CRITICAL:** Always set `AR.MOD_DYN = 0` so note velocity drives bow pressure directly; keep `BASS_OCTAVE <= 0.45` and HPF `>= 220 Hz` on lush club string pads so upright bass and 808 sub stay spotless. | Sweeping 16-player silk cinema strings (`arco-pulse-apex-lush-strings`), razor-tight 12-player 16th spiccato chases (`arco-pulse-apex-spiccato`), intimate noir chamber quartet breakdowns/outros (`arco-pulse-noir-quartet`). |
| **GRAVIS & SOMA** | **Physical Bass String / Close-Miked Acoustic Percussion** | `GRAVIS` physical upright/electric bass body (`RV.MIX = 0.05` front-dry, `140–380 Hz` wood chest + `1.8 kHz` finger attack, lift `MASTER_GAIN` to `2.05–2.25` in hybrid mixes). `SOMA` physical rawhide drum membrane (`pulse-apex-rodeo-tom`, `pulse-heckler-rim-conga`, `RV.MIX = 0.05–0.08`, `MASTER_GAIN = 1.50–1.65`). | Close-miked woody upright bass (`pulse-sultry-upright`), booming 18" rawhide rodeo floor toms (`pulse-apex-rodeo-tom`), dry laughing rimshots & Afro-Latin hand drums. |

---

## 2. Non-Negotiable Sound-Design Hygiene Rules

1. **Zero Hidden Synth Noise Floors:** Always silence unwanted synth noise/hiss generators before rendering unless explicitly crafting a breathy wind instrument:
   - `ONDA_P.NOISE_LEVEL = 0`, param `1102` (ONDA Air Grain) `= 0`
   - `AURA_A.HUM = 0`, `AURA_A.CRACKLE = 0`
   - `VOLTA.NOISE_LVL = 0`
   - `LY.NOISE = 0.04..0.06` (delicate acoustic air only — never `0.30+` white static!)
   - **LYRA Physical Brass Guard (`LY.PHYS = 1`):** Whenever enabling `LY.PHYS = 1` on `LYRA` brass (`lyra-pulse-noir-trumpet`, `lyra-pulse-apex-brass-fanfare`), `MF.ON` (`3400`) **MUST stay `0`** (or WASM outputs silence).
   - **LYRA Bowed vs. Upright Routing Guard:** Never let upright bass presets (`lyra-pulse-velvet-upright`) fall into wide stereo piano branches (`WIDTH` must stay `0.14–0.16`, `RV.MIX = 0.05`), and always ensure `spiccato`/`strings` presets trigger bowed rosin + room mics rather than pluck stripping.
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

Distilled from studying all **28 Apex tracks** (`public/games/apex/music/`: `menu0` + `drive0`–`drive26` including *Block Party King*, *Rodeo of the Damned*, *Hold Still—Then Move*, *My Reins, My Name*, *Heel to the Dirt*, *Ride Close, Ride Rough (Dec 17)*, *Apex Elohim*, and *Ride It Rough / Ride That Rhythm* — full breakdown in `docs/pulse/APEX_ELOHIM_STUDY.md`):

1. **Three-Plane Front/Mid/Rear Depth Staging (Zero-Mud Separation):**
   - **Front Plane (Ultra-Dry `< 8%` verb, crisp `1–6 kHz` transients, wide L/R pan):** Congas, bongos, timbales, darbukka, sharp `2.5–4.4 kHz` dry laughing rimshots (`5 ms` crack), L/R alternating stereo-bouncing offbeat/fill handclaps (keeping beats 2 & 4 center), **2-mode circular membrane floor toms (`1.0x` + `1.59x` J11 Bessel overtone + `6 ms` skin slap)**, plucked acoustic oud/mandolin 16th ostinatos, and upright bass finger attack (`1.2–2.6 kHz`).
   - **Mid Plane (Warm, Intimate, Tactile `200 Hz – 2.5 kHz`):** Sultry/post-grunge deep vocals, woody upright bass body (`140–380 Hz`), weeping muted jazz trumpet (`LY.PHYS = 1`), and chopped rhythmic scat vocals functioning as percussion.
   - **Rear Plane (Wide, Reverberant Cinema Space):** Sweeping 16-player lush velvet strings (`ARCO`: `arco-pulse-apex-lush-strings`, `C4–G5`, gentle HPF `>= 220 Hz`), explosive 8-player brass section stabs (`CORNU`: `cornu-pulse-apex-horn-stabs`, `+3.2 dB @ 2.8 kHz` flared-bell bite), colossal low-brass braams (`CORNU`: `cornu-pulse-rodeo-braam`), urgent 16th spiccato chases (`ARCO`: `arco-pulse-apex-spiccato`), and tribal call-and-response choirs.
2. **Tight Kick + Dual-Bass Handoff (Compact `260–360 ms` Kick + Woody Upright ↔ Mono Portamento 808 Sub):**
   - Keep club/808 kicks tight (`260–360 ms` decay with `95–135 Hz` round chest thump + `3.2 kHz` click; save `0.9 s` long tails solely for dedicated `subKick` drops) so they never smear a separate 808 bassline.
   - Use close-miked woody upright bass (`GRAVIS`: `pulse-sultry-upright` / `LYRA`: `lyra-pulse-velvet-upright`) in noir intros, seductive verses, and stripped breakdowns; hand off to (or layer cleanly above) a strictly mono (`MONO_BELOW >= 0.60`, `< 135 Hz`) portamento 808 sub with subtle warm 2nd-harmonic tube edge (`BAJO`: `pulse-apex-808-slide` / `pulse-rubber-rodeo-sub`) on club drops. Keep the club bass hook stubbornly simple (1–3 notes) so drums and fills escalate freely without muddying the low end.
3. **Micro-Silence Pockets, 4+4 Groove Trading & Chamber Contrasts:**
   - Open with an 8-bar cinematic cold-open + instant hook tease -> sparse tight verse -> lush string pre-chorus -> `1/2` to `2`-beat **dead-air micro-silence stop** -> explosive brass + sliding sub chorus.
   - Trade 4 bars of straight pounding 4/4 club stomp with 4 bars of frantic broken rhythm (footwork scatter / chopped breakbeat).
   - Pair high-velocity club aggression with abrupt stripped-back breakdowns (**intimate 4-player chamber quartet** `arco-pulse-noir-quartet` + upright bass or **bare 2-mode floor-tom/conga drum circle** `pulse-apex-rodeo-tom`), then collide both grooves at full force in the finale and close on a memorable acoustic chamber or dry drum-circle outro.
4. **`Discovered by Pulse` & Apex Physical Suite Library Rule:**
   - Whenever sound-design study discovers a standout custom patch, publish it directly into the owning Chora engine's bank (`services/melos/instruments/**`, using category `Discovered by Pulse` on synth/bass/perc banks and `arco-pulse-*`/`cornu-pulse-*`/`lyra-pulse-*` IDs on physical orchestral banks so both Chora Studio via `presetAuditionCatalog.ts` and Pulse 8.3 share it automatically), add engineer teaching notes in `services/melos/instruments/presetArt.ts`, mirror elite moment soloists into `services/pulse/moments/discoveries.ts`, and verify every patch through `plajah_audio.wasm` (non-silent, zero NaN/Inf, zero clipping, zero hidden noise floor, mono sub on basses).

---

## 5. Verification Checklist After Any Synth Tuning Edit

1. Run `npm run test:pulse` — verifies every preset ID/name across all `PULSE_STYLES` and `EDM_PRESET_VAULT` exists verbatim in Chora's real instrument banks.
2. Run `npx tsc -p tsconfig.pulse.json --noEmit` — confirm 0 TypeScript errors across `services/pulse/`, `labs/pulse/`, and `services/melos/council/edmKnowledge.ts`.
3. Audition live in Pulse Lab (`http://127.0.0.1:3318/`) and verify Peak `-2.0` to `-1.0 dBFS`, RMS `-13.0` to `-10.0 dBFS`, `late 0`, and 0 console/network errors.
