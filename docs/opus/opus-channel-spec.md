# Opus — Channel 8.4, the Classical, Chamber & Generative Symphonic Channel

**Status:** Built and verified (service engine, zero-gap worker renderer, museum + procedural classical painting visuals, standalone lab at `opus-lab.html`, test suite `tests/opusEngine.test.ts`).
**One line:** Public-domain classical masterworks and entire 4-movement symphonies composed live for the broadcast, for your device, or uniquely for you — performed on Plajah's acoustic instruments inside a physically modeled chamber hall, framed by real museum masterpieces and procedural classical paintings.

---

## 0. How Opus builds on The Endless Hour (8.1) and Pulse (8.3)

| Concern | Endless Hour (8.1) | Pulse (8.3) | Opus (8.4) |
|---|---|---|---|
| Channel address | `8.1` (`endless-hour`) | `8.3` (`pulse`) | `8.4` (`opus`) |
| Music source | Sound-healing & meditative scores | Procedural EDM tracks + DJ mixes | Public-domain classical scores (Mozart, Beethoven, Bach, Vivaldi, Chopin, Debussy, Haydn, Schubert, Pachelbel, Satie, Brahms) + MusicXML bridge + **full 4-movement generative symphonies & chamber works** |
| Personalization | Per-device visuals + Sola burst | Per-device imprint + Listener-unique section | **Three provenance tiers:** Shared Concert Broadcast, **Device-Unique Entire Symphony** (derived from `deviceSeed()`), and **User-Unique Dedicated Symphony** (listener name/signature encoded as a classical musical cryptogram motto across all 4 movements!) |
| Instruments | Chora WASM synths + bowls | BAJO/ONDA/AURA/VOLTA/LYRA/VELA + MEKA | Pure acoustic orchestra on `plajah_audio.wasm`: **LYRA** (1715 Cremonese Stradivari violin, sul tasto 2nd violins, Brahms Heroic viola, 1734 Guarneri cello, Sympatico contrabass, dry pizzicato, 1926 Steinway Concert Grand, Viennese fortepiano, Salzedo pedal harp, Baroque continuo clavier), **ARCO** (chamber string quartet, symphonic string orchestra, spiccato strings), **AULOS** (concert flute, oboe, clarinet, bassoon), **CORNU** (French horn, trumpet, trombone), **TONOS** (Renaissance/Baroque lute), **SOMA** (1890 Leipzig calfskin timpani) |
| Acoustic space | AetherHall 8-ch cathedral FDN | Studio club sends + Pressing master | **ChamberAcousticsEngine**: 4 physical shoebox venues (Vienna Salon, Leipzig Stone Nave, Golden Musikverein Hall, Conservatory Stage) with per-seat 3D stage depth, ITD/ILD, distance air absorption, computed 1st/2nd-order image-source wall/ceiling reflections, 16-channel orthogonal Walsh-Hadamard FDN diffuse tail, subtle `-78 dBFS` hall room-air floor, and wide-dynamic classical mastering (`<= -1.5 dBTP`, `12–13 dB` crest) |
| Zero-gap guarantee | Web Worker persistent WASM chunks | Dual-deck pre-rendered buffers + budget ladder | **Dedicated Web Worker (`opusRender.worker.ts`)** with persistent WASM + 3D hall state, 2.5 s fast startup + 8 s chunks keeping 32–44 s lookahead, **Dual-Deck Concert Stage Crossfade** between works, and adaptive sample-rate fidelity (`48 kHz → 44.1 kHz → 32 kHz`) so audio thread CPU stays ~0.1% with **0.00% dropouts** (`2.6×–4.5×` real-time on 8–10 chair symphonies @ 48 kHz) |
| Visuals & Hall Presentation | Procedural GLSL scenescapes | Beat-locked WebGL + Flash Governor | **Grand Concert Hall** proscenium with chandelier energy glow, live 3D Stage Seating Radar, **Plajah Art Collection & Open-Access Museums** (Art Institute of Chicago IIIF, The Met Open Access, Cleveland Museum of Art CC0) paired by era, **Procedural Classical Painting Engine** (6 classical traditions with directional oil brushwork, Belgian linen canvas & craquelure), and **Chora Music Conservatory** live rotating programme cards (composers, era "Listen For" ear-training cues, active instrument physics/ranges, venue acoustics & PD rights) |
| Chora Export | — | GrooveDoc + SMF MIDI export | Full multi-track **Chora `GrooveDoc`** + **Standard MIDI File (`.mid`)** export + **Procedural Painting PNG** export |

---

## 1. Acoustic Architecture: Why It Feels Like a Real Physical Room

Every orchestral chair is assigned a physical 3D stage coordinate `(xMeters, depthMeters)` on the concert stage rather than a flat dry stereo pan:
- **Distance air absorption**: Rear brass and timpani sit further from the virtual stereo ORTF microphone pair than front-row string soloists, naturally rolling off harsh ultra-highs and increasing their hall reflection ratio.
- **Image-source early reflections**: Computed directly from each venue's physical dimensions `(lengthM, widthM, heightM)` at `c = 343 m/s`, delivering genuine lateral reflections (`ASW` — Apparent Source Width) that place the listener in Row 6 of a wood-and-plaster chamber hall.
- **16-channel orthogonal Hadamard FDN**: Mutually-prime delay lines (`29..117 ms`) with dual-slope wood/plaster absorption and sub-millisecond thermal air drift so decays stay dense, natural, and completely free of metallic comb-ringing.
- **Continuous worker state**: All WASM instrument voices and hall delay lines persist across chunk boundaries (`OpusRendererCore.renderChunk`), eliminating clicks, tail truncation, and audio-thread overruns.

---

## 2. Repertoire, On-Platform 3,292-Score Archive & Legal Clarity

- **Native Symbolic Masterworks (`services/opus/repertoireCatalog.ts`)**: 16 zero-network, pre-1928 public-domain works (Mozart K.525/K.550/K.622, Beethoven 5th/9th/Moonlight/Für Elise, Bach Cello Suite 1/WTC Prelude 1/Air on the G String, Vivaldi Spring, Pachelbel 3-voice Canon in D, Chopin Nocturne Op. 9 No. 2, Debussy Clair de lune, Satie Gymnopédie No. 1, Haydn Emperor Quartet), verified via `data/composerLifespans.ts` and performed cleanly by Plajah's own instruments.
- **On-Platform Score Archive Bridge (`services/opus/platformScores.ts`)**: Streams directly from Plajah's existing `public/scores/catalog.json` (`3,292` catalog entries / `3,237` mirrored files on Plajah Firebase Storage via `services/scoreCatalog.ts`: `196` OpenScore String Quartets `.mxl`, `1,462` OpenScore Lieder `.mxl`, and `1,579` Mutopia Classical `.mid`). Automatically unzips `.mxl` archives via `fflate` and parses multi-track SMF `.mid` files (with piecewise tempo maps, GM program-to-orchestra mapping, and CC64 sustain pedal support) straight into `OpusScore` objects for live performance inside any of the 4 physical concert halls.
- **MusicXML Ingestion (`services/opus/musicXmlBridge.ts`)**: Pure-TypeScript `<score-partwise>` MusicXML parser handling `<divisions>`, `<sound tempo>`, `<chord/>`, `<backup>`, `<forward>`, `<rest/>`, `<tie>`, and dynamics.

---

## 3. Whole Symphonies Unique to the Device & Unique to the User

1. **Device-Unique Symphony (`provenance: 'device'`)**: Seeded from `deviceSeed()` (`services/fast/deviceSignature.ts`). Never leaves the device. Produces a complete 4-movement symphony (Sonata-Allegro, Lyrical Adagio, 3/4 Minuet & Trio / Scherzo, Rondo Finale) with its own Opus catalog number, thematic cell, orchestration, acoustic venue, and companion procedural painting.
2. **User-Unique Symphony (`provenance: 'user'`)**: Takes the listener's name or personal dedication (plus optional classical era and ephemeral salt) and translates it via classical **musical cryptogram encoding** (in the lineage of Bach's `B-A-C-H`, Schumann's `A-S-C-H`, and Shostakovich's `D-S-C-H`) into a 4–6 note germinal motto that unifies all four movements of a symphony written solely for that listener.

---

## 4. Grand Concert Hall & Chora Music Conservatory Cards (`services/opus/conservatoryNotes.ts`)

While any masterwork, on-platform catalog score, or generative symphony performs, the Grand Concert Hall stage presents live rotating **Chora Music Conservatory** programme cards sourced verbatim from Plajah's musicology data (`data/musicFigures.ts`, `data/musicHistory.ts`, `data/instrumentPrimers.ts`, and `data/repertoire.ts`):
- **Composer Profile & Legacy** (dates, lineage, historical context)
- **Era "Listen For" Ear-Training Cues** (what harmonic, contrapuntal, or formal details to notice right now)
- **Active Orchestra Instrument Primers** (physical acoustics, sounding range, and role of the instruments currently playing on stage)
- **Concert Hall Acoustics & Cryptogram Programme Notes** (venue dimensions, RT60, cryptogram motto spelling, and verified public-domain provenance)

---

## 5. Running & Verifying

- **Launch standalone Grand Concert Hall lab**: `npm run lab:opus` (`http://127.0.0.1:3319/`)
- **Run full unit + real-WASM acoustic verification suite**: `npm run test:opus`
- **Scoped typecheck**: `npm run typecheck:opus`
