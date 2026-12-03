# Pulse — channel 8.3, the generative EDM channel

**Status:** spec only. Nothing here is built. Written 2026-12-02 against branch `feat/apex-elohim`.
**One line:** The Endless Hour's opposite. A DJ set that never ends and is never repeated, made live on
each viewer's device from the clock, played on Plajah's own instruments, with a phone that can ask for
the drop.

Pulse is meant to be the shop window for the Plajah music stack. Each track on air is a real Melos Beats
groove, played by ONDA, BAJO, AURA, LYRA, VELA, KERA and the Session Band, mixed through Airwindows. A
viewer who likes a track can open that exact groove in Chora and keep working on it (see §9.3).

---

## 0. What to reuse and what is new

Pulse copies The Endless Hour's architecture instead of building a parallel one. The table maps each
part to the existing code it follows.

| Concern | Endless Hour (exists) | Pulse (new, same pattern) |
|---|---|---|
| Channel address | `services/fast/channelNumbers.ts` → `PLAJAH_CHANNELS` `sub: 1` | `sub: 3` (the next one after Horror Classics' 8.2) |
| Clock → programme | `services/fast/generativeChannel.ts` (`programmeAt`, `arcPositionAt`, FNV seed of date + slot) | `services/fast/pulseSchedule.ts`: same hash, `pulse:` namespace, slot → **set** → **track** → **phrase** |
| One running channel | `services/fast/endlessHour.ts` (`EndlessHour`: shared render, tick loop, song crossfade) | `services/fast/pulse.ts` (`PulseChannel`) |
| The music | `services/ora/stillness/sessionRunner.ts` (`StillnessSession`) | `services/pulse/trackGenerator.ts` → a **GrooveDoc** per track, played by `services/pulse/deckRunner.ts` |
| Private branch | `services/fast/sola.ts` + `solaController.ts` (burst, tiers, converge back) | `PulseBranch`: the phone forks this screen into a private set, which then **beatmatches back** into the shared one |
| Second screen | `services/fast/endlessHourCompanion.ts` + `/api/endless-hour/companion/*` in `server.ts` (~line 10362) | `services/fast/pulseCompanion.ts` + `/api/pulse/companion/*` |
| Real songs | `services/fast/inflection.ts` (`sharedSongAt`, `sharedInflectionAt`, pool at `systemConfig/endlessHour`) | Feature records (§8): beatmatched, key-mixed, pool at `systemConfig/pulse` |
| Visuals | `components/plajahPixels/engine/presets/scenescapes.ts` + `STILLNESS_PRELUDE`/`safe()` | `presets/pulseScenes.ts` + `PULSE_PRELUDE`/`pulseSafe()` + a flash governor (§6.2) |
| Per-device look | `services/fast/deviceSignature.ts` (`deviceSeed`, `signatureGlsl`) | Same `deviceSeed()`, new high-energy palette builder (§6.3) |
| Device tiers | `sola.ts` `DeviceTier` + `solaController.ts` `provisionalTier()` | Same tiers, plus a measured **audio budget ladder** (§4.4) |
| Player | `components/tv/EndlessHourPlayer.tsx` | `components/tv/PulsePlayer.tsx` |
| Promos (no ad breaks) | (8.1 has none) the FAST break timeline: `breakPlan.ts`, `AdBreakBumper.tsx`, `stationIdents.ts` | one Plajah promo at each set boundary, reserved in `planSet` (§11) |
| Live sets | (8.1 has none) Livewire: `services/livewire/originLive.ts`, `components/dj/StreamStudio.tsx` | booked DJ sets with a beatmatched handoff in and out (§10) |

**Shared code that is not an Endless Hour file but may need small, additive changes:**
`services/melos/beats/engine/InstrumentHost.ts` (an option to skip analysers, §4.3),
`services/melos/beats/band/styles.ts` (EDM genre styles, §3.4), and `services/melos/beats/genrePresets.ts`
(more drum grids). Endless Hour files stay untouched until the work in progress there has been committed.
§13 lists the later extractions that would let both channels share helpers.

---

## 1. Concept and channel slot

### 1.1 The address: 8.3

`channelNumbers.ts` puts Plajah's own channels in band 8 as sub-channels. A new channel always takes
`nextPlajahSub()`, which is max + 1 (never length + 1), so a retired number is never reissued. Today the
lineup holds 8.1 The Endless Hour (`generative`, `onAir: false`) and 8.2 Plajah Horror Classics
(`fast`). **Pulse is 8.3.**

The entry to append (Phase 0):

```ts
{
  id: 'pulse',
  sub: 3,
  name: 'Pulse',
  tagline: 'A DJ set made live on your screen. Ask for the drop.',
  kind: 'generative',
  onAir: false, // until Phase 6
}
```

Tests to add to `tests/channelNumbers.test.ts`, following `'The Endless Hour is 8.1'`:
- `'Pulse is 8.3'`: `plajahNumber(findPlajahChannel('pulse')!) === '8.3'`.
- The existing invariants then cover Pulse automatically: unique subs, `^8\.\d+$`, max + 1, and the
  "loss register" tagline check. The tagline above passes it.

### 1.2 What it feels like

| | The Endless Hour (8.1) | Pulse (8.3) |
|---|---|---|
| Unit of time | the breath and the arc (20–45 min) | the beat, the 8-bar phrase, the track (3–7 min), the set (60 min) |
| Shape | arrival → depth → turn → return | intro → build → drop → breakdown → build → drop → outro |
| Transitions | tails ring out under the next arc | DJ mixes: beatmatched, key-compatible, phrase-aligned |
| Visuals | nothing faster than a breath; luminance floor | beat-locked motion and colour, still under hard flash limits |
| Phone | "how are you arriving?" (asked once) | "more energy / drop it / switch genre" (repeatable, rate-limited) |
| Private branch | Sola burst (unrepeatable, then converges back) | your own set fork, beatmatched back into the shared one at a track boundary |

### 1.3 The broadcast day (the programme)

This is the Pulse version of `GENERATIVE_DAY`: a day with a real shape, so the guide reads like a
programme schedule and not a screensaver. Times are UTC slots, exactly as in `generativeChannel.ts`.
An open question (§14) asks whether they should follow the viewer's local time instead.

| UTC hour | Form id | Name style | Genres (weighted) | BPM | Set energy arc |
|---|---|---|---|---|---|
| 00 | `afterhours` | fixed: **Afterhours** | minimal / deep techno, tech house | 122–130 | flat, hypnotic |
| 03 | `deep-hours` | pool | deep house, lo-fi house, liquid DnB | 118–124 / 170–174 | low, warm |
| 06 | `sunrise` | fixed: **Sunrise Set** | progressive house, melodic techno, trance | 122–136 | rising across the whole slot |
| 09 | `daylight` | pool | house, UK garage, future bass | 122–134 / 140–150 | mid, bright |
| 12 | `midday-lift` | pool | disco house, amapiano, afro house | 112–124 | mid, groovy |
| 15 | `the-drive` | fixed: **The Drive** | DnB, breaks, garage | 130–174 | high, fast |
| 18 | `golden-hour` | pool | melodic house, future bass, progressive trance | 122–150 | rising |
| 20 | `peak-time` | fixed: **Peak Time** | peak techno, big room, uplifting trance | 128–140 | peaks twice an hour |
| 23 | `last-call` | fixed: **Last Call** | melodic techno → deep house | 126 → 120 | comedown, hands off to Afterhours |
| Fridays + Saturdays, one Peak Time hour | `vyra-set` | fixed: **VYRA: Lights On (Set)** | VYRA's sound (§8.1b) | 126–150 | builds into big drops, her count-ins |

Named-programme pools (`namePool`) follow the generativeChannel pattern, with Pulse vocabulary, for
example `['Neon', 'Night', 'Signal', 'Voltage', 'Prism', 'Static']` × `['Drive', 'Room', 'Shift',
'Bloom', 'Run', 'Circuit']`.

---

## 2. Time model: clock → slot → set → track → phrase

The Endless Hour finds its position with `arcPositionAt()`: seconds into the slot divided by a fixed
`arcSec`. Pulse cannot divide like that, because tracks have different lengths and tempos. Instead it
**walks a short deterministic plan**. That stays cheap: about 12–18 tracks per hour.

```
slot seed   = fnv(`pulse:${dateKey(t)}:${slotHour}`)          // 'pulse:' namespace: never equal to 8.1's seed
set (1 h)   = planSet(slotSeed, form, hourIndexInSlot)          // ordered TrackPlan[], ends exactly on the hour
track       = TrackPlan { seed, genre, bpm, key, form, bars, transitionIn }
position    = walk the set's tempo map → { trackIdx, bar, beat, phraseIdx, secIntoTrack }
```

- **Sets are one hour long and start on the hour.** `planSet` makes the track lengths add up to exactly
  3600 s. Bar counts move in multiples of 8. The last track's outro takes up the remainder, with a tempo
  nudge of at most ±0.5 BPM. A set boundary is just another transition (§3.3). Last Call is written to
  hand off to Afterhours without a seam, as Descent does for Undertow on 8.1.
- **The tempo map is piecewise.** It is constant within a track and ramps linearly across a tempo-bridge
  transition. `services/melos/beats/tempoMap.ts` (`songTime`) already converts beats to seconds for
  Melos Beats and is the code to reuse.
- **Phrases are the action quantum.** Everything the viewer or the system changes takes effect on an
  8-bar phrase boundary, as a DJ would mix (15 s at 128 BPM, 11 s at 174). That rule also hides
  latency for the rendering modes in §4.2.
- **Ticks are detected by identity, not proximity.** This copies `endlessHour.ts`: the key
  `${slotSeed}:${hourIdx}:${trackIdx}:${phraseIdx}` changes, and the tick reacts. A backgrounded tab
  ticking at about 1 Hz cannot miss a boundary.
- **Multi-screen sync.** On 8.1, ±200 ms of clock skew between two TVs in one room does not matter. On a
  kick drum it is an audible flam. `Date.now()` is not good enough, so Pulse needs a server time offset
  (a single `/api/time` round-trip, NTP-style, taking the median of 5 samples) applied to the
  channel clock. If the platform already has a time endpoint, use it (to check in Phase 0).

`pulseSchedule.ts` should be pure and fully unit-tested, as `generativeChannel.ts` is. Required
properties: the same instant gives the same position on every call; a set sums to 3600 s; no transition
straddles an hour boundary unplanned; and `upcoming()` / `pulseEpg()` give the guide 14 days ahead.

---

## 3. Music engine

### 3.1 Genres, sub-styles and tempo

One table, `services/pulse/styles.ts`, is the single source for the generator, the guide copy and the
phone's genre picker. Where a style exists already, Pulse **extends existing data** instead of copying
it: drum grids from `services/melos/beats/genrePresets.ts` (`house`, `techno`, `bigroom`, `future-bass`,
`dnb`, `dubstep`, `amapiano`, `afrobeats` all exist today) and band idioms from
`services/melos/beats/band/styles.ts` (`house` exists).

| Family | Sub-styles | BPM | Feel | Phrase | Signature parts |
|---|---|---|---|---|---|
| House | deep, disco/filter, tech, afro, melodic, garage-house | 118–128 | 4/4, swing 0.05–0.15 | 8 / 16 | piano or organ stabs (LYRA), offbeat hats, rolling bass |
| Techno | minimal, peak-time, melodic, hypnotic | 124–138 | 4/4, straight | 8 / 16 / 32 | rumble kick, 303-style acid line (BAJO), stab sequences, long filter sweeps |
| Trance | progressive, uplifting, psy-lite | 128–140 | 4/4, rolling offbeat bass | 16 / 32 | supersaw leads, gated pads, big breakdowns with choir (VELA/CANTUS) |
| Drum & Bass | liquid, rollers, jump-up-lite | 170–176 | breakbeat, half-time sections | 16 / 32 | Reese bass (BAJO), amen-style breaks, pads |
| Future bass | standard, kawaii-lite | 140–160 (half-time feel) | half-time | 8 / 16 | sidechained supersaw chords (ONDA), vocal chops (KERA) |
| UK garage / 2-step | 2-step, speed garage | 130–136 | shuffled, swing 0.2–0.3 | 8 / 16 | chopped vocals (KERA), organ bass, skippy drums |
| Breaks | nu-skool, electro | 126–136 | broken 4/4 | 8 / 16 | electro bass (AURA/VOLTA), break drums |
| Amapiano / afro house | log-drum amapiano, afro house | 112–124 | swung, percussive | 8 / 16 | log drum (SOMA deep hit), shakers, piano |

Dubstep and trap stay out of the default rotation because they are too far from the DJ-mix grammar.
Both have drum grids already and could appear as single "bridge" tracks in The Drive.

### 3.2 Track form: the "programme" of a single track

On 8.1 an **arc** is the unit with an emotional shape. On Pulse that unit is the **track form**: a list
of sections, each a whole number of phrases, each carrying an energy target and a set of active parts.

```ts
type Section = 'intro' | 'groove' | 'build' | 'drop' | 'breakdown' | 'bridge' | 'outro';
interface FormStep { section: Section; bars: 8 | 16 | 32; energy: number /*0..1*/; parts: PartRole[]; risers?: boolean }
```

Template forms, one is picked per track and varied by the seed:

| Form | Sequence (bars) | Used by |
|---|---|---|
| `club` | intro 16 · groove 16 · build 8 · drop 32 · breakdown 16 · build 8 · drop 32 · outro 16 | house, techno, garage |
| `anthem` | intro 16 · build 16 · drop 16 · breakdown 32 · build 16 · drop 32 · outro 16 | trance, big room |
| `roller` | intro 32 · drop 32 · switch 16 · drop 32 · outro 32 | DnB |
| `hypnotic` | intro 32 · groove 64 (slow layer adds) · peak 32 · outro 32 | minimal / hypnotic techno, Afterhours |
| `halftime` | intro 8 · verse-groove 16 · build 8 · drop 16 · breakdown 16 · build 8 · drop 16 · outro 8 | future bass |

**DJ-friendly edges are a hard rule.** Intros and outros keep a steady, beatmatchable drum bed with no
bassline and no full-range melodic content. Without that, transitions (§3.3) cannot be clean.

**The set arc** sits above the track forms. Each form in §1.3 has an energy curve across the hour, and
the planner picks each track's genre, BPM and form to follow it, for example "peak twice an hour" for
Peak Time.

### 3.3 The DJ transition model

Both tracks are deterministic, so a transition is planned once in `planSet` and is identical on every
device. That determinism is what lets a joining viewer land mid-mix.

**Choosing the next track** (scored, then seeded pick among the top 3):
- **Tempo:** within ±6 % of the outgoing BPM means a direct blend. Otherwise use a bridge: half or
  double time (87 ↔ 174, 70 ↔ 140), a tempo ramp across a 16-bar breakdown, or a hard cut on a drop.
- **Key:** Camelot-wheel neighbours (same number, ±1, or relative major/minor) for melodic blends.
  Clashing keys are allowed only when the overlap is drums-only.
- **Energy:** the next track's intro energy must be within 0.15 of the set curve at that point.
- **Variety:** no repeat of genre and sub-style three times in a row, and no repeat of a key twice in a
  row.

**Transition types:**

| Type | Overlap | Mechanics |
|---|---|---|
| `blend` | 16–32 bars | Outro and intro overlap. **Bass swap** on a phrase boundary: one low end at a time. High-pass the incoming track until the swap, then low-pass the outgoing one as it leaves |
| `filterWash` | 8–16 bars | Outgoing track goes through a sweeping low-pass with resonance; incoming enters under it |
| `echoOut` | 4–8 bars | Outgoing track gets a tempo-synced delay throw and stops dead; incoming comes in on the next downbeat |
| `dropSwap` | 0 bars (cut) | Outgoing build into the incoming track's drop. Used across big tempo or key gaps |
| `breakdownBridge` | 16 bars | Both tracks strip to pads and risers; tempo ramps; incoming track's build takes over |
| `halfTimeBridge` | 16 bars | DnB ↔ 87/140 half-time; the drums re-pattern and the tempo never jumps |

**Transitions are also how the CPU budget is kept.** In a `blend` the outgoing track sheds parts as the
incoming one adds them (bass swap, then lead swap, then pads). The **seat count stays constant** across
the mix instead of doubling. On 8.1 the arc handoff runs two full sessions at once, and the
`sessionRunner.ts` teardown comment (~line 1066) records that this is where underruns happened. Pulse
avoids the overlap by design (§4.3).

### 3.4 Who plays what

Each track is written as a **Melos Beats `GrooveDoc`**. That is the showcase: the channel plays the same
document format that users make in Chora, through the same engine. `trackGenerator.ts` takes
`(trackSeed, style, form, key, bpm)` and returns a GrooveDoc, composed from existing code:

| Part (`PartRole`) | Composed by | Played by (default → alternates by style) |
|---|---|---|
| Kick, clap, hats, snare | drum grids from `genrePresets.ts`, varied per bar by the Session Band drummer (`band/performer.ts` `playBar` with Marcus's personas, e.g. Clockwork for techno) | **MEKA Drum Synth** (`drumSynth.ts` + `engine/drumSynthVoice.ts`), using the **Pulse kit** tuned for this channel (§3.6), through **`engine/hitCache.ts`**: rendered once, then played as buffers. Not a worklet. All Pulse drums are MEKA; no samples |
| Percussion and world colour | Amara's personas (`band/roster.ts`: Griot polyrhythm, Shaker Ghost) | **SOMA deep hits** (`instruments/soma/deep/somaDeep.ts` `requestDeep`): pre-rendered buffers, so no live physical model on the audio thread. Log drum for amapiano |
| Bassline | `rulesArranger.ts` `arrangeRole('bass', …)` from the bar chords, then re-rhythmed by Dwayne's `house` / `808` bass styles; new EDM bass styles (`rolling`, `acid`, `reese`, `offbeat`) added to `band/styles.ts` | **BAJO** (per-step wobble and gate suit acid, Reese and wobble) |
| Chords / pads / stabs | `rulesArranger.ts` `regionChords` + `voiceChord` (smooth voice leading); stab rhythm from the style | **ONDA** (supersaw, stab, pluck) → **AURA** (vintage poly for deep house and disco) → **VOLTA** (electro, acid) |
| Lead / topline / arp | `rulesArranger.ts` `fallbackMelody` / `fallbackCounter` from a `Mood` derived from section energy; arps share the ONDA voice as `sessionRunner.ts` does (~line 230) | **ONDA** (same instance as chords, when the tier allows only one) |
| Piano / organ stabs | rulesArranger chords, house stab rhythm | **LYRA** tine e-piano or piano (house, garage, amapiano) |
| Breakdown choir / air | sustained chord tones | **VELA / CANTUS** (trance and melodic breakdowns only: one seat, borrowed while drums are out) |
| Vocal chops, FX one-shots | rhythmic slicing of chop sources | **KERA** (sampler). Needs a cleared chop library (§14, Q6) |
| Bus FX | style-specific chains | **Airwindows** (`fx/airwindows.ts`) on the master and returns: tape and console saturation, a cheap reverb send, a tempo-synced delay throw for `echoOut`, and filter automation for washes. `fx/mastering.ts` on the output for loudness |

**The council and the Band in Pulse.** `council/rulesArranger.ts` is model-free and deterministic, so
it is safe for a shared broadcast. The model-backed council (`composeCouncil.ts`, `councilModel.worker.ts`)
is **not** used live: it is not guaranteed to be deterministic, it costs CPU, and the phrase deadline
cannot wait for it. The Session Band supplies **per-bar variation**, such as fills into a drop, ghost
notes and hat rolls in builds, through `playBar` and `rng(seed)`. Those are pure.

**Determinism traps found while reading the code:**
- `BandSession`'s constructor defaults `seed = Date.now() % 100000` (`band/session.ts:73`). Pulse must
  always pass the track seed.
- `applyGenrePreset(doc, preset, seed = Date.now())` (`genrePresets.ts:168`): same issue, always pass a
  seed.
- `BandSession` itself is built around a running transport with talkback and teaching. Pulse should call
  the pure layer (`performer.playBar`, `direction.energyAt`, `chords.chordMap`) from its own phrase
  scheduler rather than run a `BandSession`.
- Shared means **the same score at the same time**, not bit-identical samples. Browsers' Web Audio
  nodes (biquads, convolvers) differ slightly. The 8.1 comment claims bit-identical output; Pulse should
  not.

**Showcase credits.** Every track carries metadata such as "Bass: BAJO · Keys: LYRA · Drums: Marcus
(Clockwork)" for the lower-third and for "Take this track" (§9.3).

### 3.5 Shared broadcast vs per-device

| What | Shared (clock seed, identical everywhere) | Per-device |
|---|---|---|
| Set plan, track list, keys, BPMs, transitions | ✓ | |
| Every note, hit, automation lane | ✓ | |
| Feature records and their timing (§8) | ✓ | |
| Visual scene choice per section | ✓ | |
| Palette, composition, light position | | ✓ (`deviceSeed()`) |
| Mix fidelity (how many seats, FX quality) | | ✓ (budget ladder, §4.4) |
| Phone requests | | ✓ (this screen only, §7) |

A lower tier hears **the same song, arranged lighter**, never a different song. Dropping a seat removes
a doubling layer (the Colour seat first), not the bass or the hook.

### 3.6 The Pulse kit: MEKA drums tuned for this channel

Every drum on Pulse is a **MEKA Drum Synth** patch (`services/melos/beats/drumSynth.ts`: 6 engines,
models per engine, parameters in real units). The kit lives in a new `services/pulse/pulseKit.ts` as
plain `DrumSynthPatch` data. It shows up in Chora's drum-synth slots like any other MEKA patch, so
"Open in Chora" (§9.3) opens with the same drums.

**The kick is tuned to the track's key.** Each track's kick `tune` is the root note of the track's key,
taken from one octave, D1 to C#2 (36.7–69.3 Hz): for example F1 = 43.7 Hz, G1 = 49.0 Hz, A1 = 55.0 Hz.
So the kick and BAJO's bass agree instead of beating against each other. Each key gives one hitCache
entry per velocity bucket. The next track's kit is rendered into the cache during the outgoing track's
breakdown, so the first hit of a new track is never a live drum graph. If `hitCache.ts` has no warm-up
call, add one.

**Sidechain from the score.** The kick times are known ahead, so the "pump" on BAJO and the Harmony
seat is sample-accurate gain automation scheduled from the score. That needs no compressor on the audio
thread, which is cheaper and tighter.

**Kicks** (`engine: 'kick'`; values in the units of `PARAMS.kick`; `tune` = key root unless noted):

| Patch | Used by | model | decay s | pitchAmt st | pitchDecay s | click | drive | tone | noise | fm |
|---|---|---|---|---|---|---|---|---|---|---|
| `pulse-kick-club` | house, tech house, garage | analog | 0.42 | 26 | 0.030 | 0.45 | 0.22 | 0.55 | 0 | 0.10 |
| `pulse-kick-rumble` | peak and hypnotic techno (plus a low-passed reverb send for the rumble) | analog | 0.65 | 30 | 0.022 | 0.55 | 0.38 | 0.42 | 0 | 0.18 |
| `pulse-kick-anthem` | trance, big room | analog | 0.55 | 34 | 0.026 | 0.60 | 0.45 | 0.62 | 0.05 | 0.25 |
| `pulse-kick-dnb` | DnB, breaks (`tune` one octave up from the key root, so it punches above the Reese) | analog | 0.28 | 36 | 0.018 | 0.70 | 0.30 | 0.70 | 0 | 0.10 |
| `pulse-kick-deep` | deep house, amapiano, afro house | dusty | 0.50 | 18 | 0.040 | 0.25 | 0.20 | 0.40 | 0.08 | 0.05 |
| `pulse-kick-sub` | future bass and half-time drops (under the main kick) | sub | 1.20 | 12 | 0.060 | 0.20 | 0.15 | 0.50 | 0 | 0 |

**Snares and claps** (`engine: 'snare'` / `'clap'`):

| Patch | Used by | Values |
|---|---|---|
| `pulse-snare-crack` | DnB, breaks | snare/analog · tune 210 Hz · decay 0.14 · noiseDecay 0.20 · mix 0.65 · tone 0.68 · snap 0.75 · pitchAmt 8 · detune 1.62 · drive 0.25 |
| `pulse-snare-tight` | techno, tech house (layered under the clap) | snare/analog · tune 230 · decay 0.09 · noiseDecay 0.12 · mix 0.55 · tone 0.60 · snap 0.60 · pitchAmt 4 · drive 0.10 |
| `pulse-snare-anthem` | trance and big-room builds, future bass | snare/analog · tune 190 · decay 0.20 · noiseDecay 0.45 · mix 0.75 · tone 0.50 · snap 0.50 · pitchAmt 6 · drive 0.30 |
| `pulse-snare-garage` | UK garage, 2-step | snare/bit · tune 240 · decay 0.12 · noiseDecay 0.16 · mix 0.50 · tone 0.65 · snap 0.55 · drive 0.20 |
| `pulse-clap-club` | house, techno, garage backbeat | clap/analog · tune 1500 · decay 0.28 · spread 0.012 · bursts 3 · q 0.55 |
| `pulse-clap-wide` | trance and future-bass drops | clap/room · tune 1250 · decay 0.45 · spread 0.016 · bursts 4 · q 0.40 |

**Build rolls.** In a build, `pulse-snare-anthem` rolls up in density (8ths, 16ths, 32nds) and in
pitch. The pitch rise is **quantised to 4 steps** (+0, +3, +7, +12 st) instead of a smooth sweep,
because every new `tune` value is a new hitCache entry. That keeps a build to about 16 cache entries
(4 pitches × 4 velocity buckets), within the cache's `MAX_ENTRIES = 160`.

**Hats and percussion** use MEKA `hat` (metal for 909-style open hats, noise for tight 16ths) and `perc`
(shaker, FM blips). They are not tuned per track.

**These are starting values, not finished tuning.** Phase 1 tunes them by ear in `pulse-lab`, one bounce
per patch at each style's tempo. Two checks also run: the kick's measured fundamental must match the key
root within ±2 Hz, and no patch may clip at velocity 1.0 after `drive`.

---

## 4. Rendering, CPU budget and overruns

### 4.1 What is known about the cost

- Every `Instrument` is **its own `AudioWorkletNode` with its own WASM instance**
  (`InstrumentHost.ts` `Instrument.create`). The module compiles once, but every instance runs its own
  `process()` on the audio thread.
- Every `Instrument` also creates **two `AnalyserNode`s and a channel splitter** in its constructor, for
  meters. Pulse never reads them; its visuals come from the score (§6.1).
- On 8.1, dropouts came from too many worklets: the comments in `sessionRunner.ts` (one shared ONDA for
  pad, melody and arp, ~line 230; strings skipped on small devices, ~line 835; faster teardown at arc
  handoffs, ~line 1066) and in `hitCache.ts` (synth drum graphs overran the audio thread).
- The audio thread's deadline per render quantum is 128 frames / 48 kHz = **2.67 ms**.

There are no per-engine cost numbers in the repo yet. Phase 2 starts by measuring them (§12).

### 4.2 Three render modes

| Mode | How | When | Latency to a phone request |
|---|---|---|---|
| **Live** | GrooveDoc events scheduled into a fixed seat pool of worklets, like 8.1 | `continuous` tier, and `burst` tier with the ladder | next phrase (≤ 15 s at 128 BPM) |
| **Phrase-ahead** | Each 8-bar phrase is bounced through `services/melos/beats/render.ts` `renderGroove` (OfflineAudioContext, seeded, already byte-deterministic) one to two phrases ahead, and played as `AudioBufferSourceNode`s with sample-accurate starts | Devices that overrun in Live, Intel iGPU laptops, older phones | next phrase + 1 (≤ 30 s) |
| **Stream** | A server-rendered HLS feed of the shared set (Livewire origin + Bunny) | TV sticks and the `stream` tier. Same idea as 8.1's carriage path | none (private branch unavailable; the phone controls visuals only) |

**Phrase-ahead is the main structural fix for dropouts.** Offline rendering does not compete with the
real-time audio thread's deadline. A slow render shows up as a late phrase, which can be detected and
covered (repeat the last phrase's drum bed with a filter), not as a crackle. It works because Pulse is
already phrase-quantised and the shared score is known ahead of time. It needs a check in Phase 2 that
OfflineAudioContext with `audioWorklet.addModule` and the DSP module is fast enough across 20+ phrases on
low-end hardware.

**Native engine (Windows app).** `engine/nativeStream.ts` already renders sequenced notes on the
multi-core native host and streams the audio back into the graph. Pulse in the Windows app should use it
when `chora.nativeEngine` is on. That matches the desktop-first direction and removes the worklet limit
entirely there.

### 4.3 The seat pool (Live mode)

Pulse allocates **fixed seats once** and re-patches them instead of creating and disposing instruments
per track:

| Seat | Engine(s) it hosts | Notes |
|---|---|---|
| Drums | none (buffer playback via `hitCache` + SOMA deep hits) | ~0 worklet cost |
| Bass | BAJO | always on |
| Harmony | ONDA / AURA / VOLTA (one at a time) | chords, pads, arps, and lead when Lead is off |
| Lead | ONDA / LYRA | optional |
| Colour | VELA·CANTUS / LYRA / KERA (one at a time) | first to go |
| Handoff spare | whichever engine the next track's Harmony needs, if different | alive only during a blend. Pre-warmed during the outgoing track's breakdown, patched while silent, released after the swap |

**Maximum worklets alive: 4 (+1 during a blend), compared with 8.1's peak of two sessions' worth at an
arc handoff.** An engine change on a seat happens only in a phrase where that seat is silent, such as
the outgoing outro (no bass) or the incoming intro (drums only). That is why the DJ-friendly edges in
§3.2 are a hard rule.

Proposed small additive change to `InstrumentHost.ts`: `InstrumentOptions.analysers?: boolean` (default
`true`), so Pulse can skip the two analysers and the splitter per seat. It is opt-out, so no existing
caller changes behaviour.

### 4.4 Overrun detection and the budget ladder

**Detection** (the signals are combined, and each is feature-detected):
1. `AudioContext.renderCapacity` (Chromium, where exposed): average and peak load.
2. `AudioContext.playoutStats` (Chromium, where exposed): fallback / underrun frame counts.
3. **Scheduler lateness**, which works everywhere: the phrase scheduler records how close to its deadline
   each batch was posted. If `ctx.currentTime` already passed an event's lookahead, that counts as a
   strike.
4. Worklet-side: the DSP processor reports `process()` time per block where the global scope allows it
   (to check in Phase 2).

**The ladder.** Steps happen at phrase boundaries only, so a change in the mix sounds like an arranger's
choice, not a fault.

| Level | Live seats | FX | Trigger down | Trigger up |
|---|---|---|---|---|
| L0 Full | Bass, Harmony, Lead, Colour + spare | full Airwindows chain, reverb | — | — |
| L1 | drop Colour; spare only at blends | reverb → cheaper Airwindows room | 2 strikes in 30 s, or average load > 70 % | 3 min clean at L1 |
| L2 | Bass + Harmony (lead folds into Harmony's ONDA) | delay and saturation only | 2 more strikes, or load > 80 % | 5 min clean |
| L3 | Bass + Harmony, no spare; transitions forced to `echoOut` / `dropSwap` | master saturation only | any underrun at L2 | 10 min clean |
| L4 | switch to **Phrase-ahead** (§4.2) | full (offline) | sustained strikes at L3 | stays for the session |
| L5 | switch to **Stream** if available | — | phrase-ahead late twice in a row | stays for the session |

The measured level is stored per device in localStorage, as the comment on `provisionalTier()` says the
real answer must be measured. The next session starts at the remembered level, and a soak test in Phase
2 calibrates the thresholds. Stepping down is immediate; stepping up uses hysteresis.

---

## 5. Pulse private branch (the Sola equivalent)

On 8.1, a Sola burst is a private session that converges back to the shared stream by state. On Pulse,
a phone request that changes the music (energy, drop, genre) **forks this screen** into a private set:

- Seed from entropy, as `sola.ts` does. It is written nowhere and is unrepeatable.
- The fork starts with a transition from the current shared track, so it sounds like the DJ reacting.
- **Convergence is a beatmatch.** The shared set is a pure function of the clock, so the branch can
  compute the shared track, BPM and phase at any future phrase boundary. It plans its last track to
  `blend` into the shared track at that point. Convergence happens at a shared track boundary, at most
  about 20 minutes later, sooner if the viewer stops asking.
- Allowed only on `continuous` / `burst` tiers with Live or Phrase-ahead rendering. On `stream`, the
  phone controls visual intensity only.
- An on-screen marker reads "Your mix" while forked, and "Back on Pulse" at convergence. That copy goes
  through the same notice rules as `sola.ts` `SOLA_COPY`.

`SolaController`'s crossfade and notice machinery is the model. Its convergence is breath-state based,
so Pulse writes its own `PulseBranch` that reuses `sola.ts` `planBurst` / `TIER_POLICY` for whether a
fork is allowed and how long it lasts.

---

## 6. Visuals

### 6.1 Drivers come from the score, not from an FFT

`StillnessDriverSampler` feeds 8.1's shaders from session state. Pulse's `PulseDriverSampler` reads the
**score it is about to play**, so the picture is exactly on the beat with no analyser latency, and the
seats need no analysers (§4.3). Drivers:

- `beatPhase`, `barPhase`, `phrasePhase` (0..1 sawtooth)
- `kickEnv` (a shaped envelope per scheduled kick)
- `energy` (the section's target energy, smoothed)
- `section` and `dropAmt` (0 → 1 across a drop's first bar, then decays)
- `riser` (0..1 across a build)

`ShaderLayer`'s contract is fixed at four uniforms (see the comment above `signatureGlsl`). Pulse packs
`[beatPhase, energy, kickEnvSafe, dropAmtSafe]` and derives bar and phrase phase in the shader from
`beatPhase` plus a per-section constant baked into the source. The `*Safe` values are the governor's
output (§6.2).

`components/plajahPixels/engine/audioDrivers.ts` (FFT beat detection) is used only for feature records
(§8), and even then the record's stored beat grid from `trackAnalysis` is preferred.

### 6.2 Photosensitivity: hard limits

EDM visuals usually rely on strobes. Pulse has none. The rules follow WCAG 2.3.1 and the broadcast
flash guidance (ITU-R BT.1702 and Ofcom's guidance, based on the Harding test):

1. **No more than 3 flashes in any 1-second window, anywhere on screen. No exceptions, including a
   drop.** A flash is a pair of opposing changes in relative luminance of ≥ 10 % where the darker state
   is below 0.80.
2. **Beat-locked luminance changes are capped below the flash threshold.** A full-frame luminance pulse
   on the kick may move mean relative luminance by **< 8 %**. Above 128 BPM (a beat rate over ~2.1 Hz),
   full-frame luminance pulses go to **half-time**: DnB at 174 BPM pulses at 87. Above that rate, the
   beat is shown through **motion, scale, hue rotation and geometry**, which carry no flash risk, not
   brightness.
3. **No saturated-red transitions.** The palette builder caps red chroma (§6.3), and `pulseSafe()`
   clamps any transition into or out of saturated red (R / (R+G+B) ≥ 0.8) to the same < 8 % rule.
4. **No hazardous patterns.** No high-contrast stripes or checkerboards with more than 5 light/dark
   pairs that flash, oscillate or move against the beat. Tunnels and grids stay low-contrast or blurred.
5. **The "drop" moment is designed under these limits.** A colour inversion is not a flash if it is
   eased over at least 300 ms. Use a radial bloom, scene cut with a 250 ms dissolve, or camera push.

**How the limits are enforced.** A shader cannot see the previous frame, so the limits live in two
places, as `safe()` does for 8.1:
- **The driver governor** (TypeScript, `services/pulse/flashGovernor.ts`, pure and unit-tested). It
  clamps the amplitude and rate of `kickEnv` and `dropAmt` before they reach the GPU, and keeps a
  1-second ring buffer of luminance-direction changes it has allowed. A 4th change in a window is
  refused (eased instead).
- **The luminance guard** (runtime). Once per frame, the rendered frame is downsampled to a tiny
  mip such as 8×8, and its mean and peak luminance are read back asynchronously. If two opposing
  ≥ 10 % changes happen inside 1 s, a global smoothing gain is applied for the next second. This is a
  backstop for shader bugs.
- **`pulseSafe(col, …)`** at the end of every scene, like `safe()`: luminance floor and ceiling, red
  clamp, and no pure-white full frame.
- **Tests:** for each scene, feed worst-case driver sequences at each style's BPM range (including drop
  plus fill plus riser) and assert the governor's output never exceeds 3 flashes per second. Add a
  headless render check in the lab that measures frame luminance over 60 s of each scene at 174 BPM.
- **Viewer controls:** honour `prefers-reduced-motion` (beat motion becomes slow drift, the same
  intensity as 8.1), and offer a **"Calm visuals"** toggle on screen and on the phone.
- **Copy:** a short photosensitivity line in the channel's guide info, not a modal wall.

### 6.3 Scenes and the per-device signature

A new `components/plajahPixels/engine/presets/pulseScenes.ts`. Like `scenescapes.ts`, every pixel is
computed (no textures, models or video) and every scene ends in `pulseSafe()`. Starter set:

| Scene | Look | Beat mapping |
|---|---|---|
| `pulse-tunnel` | soft-edged neon tunnel, fog | camera speed follows energy; ring spacing follows `beatPhase` (motion, not luminance) |
| `pulse-grid` | retro horizon grid, low contrast | grid scroll locked to bars; sun scale swells on the kick |
| `pulse-bloom` | flowing ink / fluid field | turbulence follows energy; a radial bloom on the drop |
| `pulse-shards` | refracting glass shards | rotation on beats; refraction on the riser |
| `pulse-waveform` | the score drawn as ribbons, one per seat | each ribbon follows its seat's notes, so viewers can see BAJO and ONDA playing (showcase) |
| `pulse-crowd` | abstract silhouettes and light beams (no strobe; beams sweep) | beam sweep on bars; silhouettes on the kick |

**Scene choice is shared**, made by section from the clock, so everyone is "in the same room". **Palette
and composition are per device**, using `deviceSeed()` from `deviceSignature.ts`. `buildPalette()` there
is deliberately muted (low chroma, cool hues, less warm saturation), which is right for 8.1 and wrong for
Pulse. Pulse adds `buildPulsePalette(seed)`:
- same seed, so a device's Pulse palette is "its 8.1 colours, turned up": same base hue, higher chroma;
- neon-friendly chroma ladder, with a red-chroma ceiling (rule 3 in §6.2);
- the same GLSL constant names (`PAL0..PAL4`, `ACCENT`, `DSEED`…) through a `pulseSignatureGlsl()`, so
  helper code can be shared between scene files.

This needs `oklchToSrgb` / `chromaFor` exported from `deviceSignature.ts`, which is a one-line export
change to an Endless Hour file. **Do it after the current 8.1 work is committed**, or copy them into
Pulse for now and merge them later.

---

## 7. Interaction: the phone second screen

### 7.1 Flow

The same flow as 8.1. The screen opens a room and shows a QR code plus an 8-character code; the phone
opens `/?pulseTune=CODE`; no sign-in is needed (the code is the capability); the screen polls. Code
alphabet, secret hash, `timingSafeEqual`, `apiLimiter` and Firestore-via-server are all copied from
`server.ts` ~10362–10430.

**Differences from 8.1:**

| | 8.1 companion | Pulse companion |
|---|---|---|
| Payload | one `CheckIn {feeling, intention}` | a stream of `PulseRequest`s |
| Frequency | once | repeatable: 1 request per 8 s per room, and 1 `drop` per track |
| Data class | health-adjacent, deleted on collect | not sensitive, but still deleted on collect and never logged |
| Effect | private Sola session on that screen | private branch (§5) on that screen, or visual intensity only on `stream` tier |
| Feedback to phone | none | a lightweight `status` poll for the phone: "Drop lands in 6 bars", "Switching to DnB at the next track", plus now-playing and instrument credits |

```ts
type PulseRequest =
  | { kind: 'energy'; delta: -2 | -1 | 1 | 2 }        // "take it down" … "lift it"
  | { kind: 'drop' }                                  // build → drop at the next legal point
  | { kind: 'genre'; styleId: string }                // from services/pulse/styles.ts
  | { kind: 'visuals'; calm: boolean };               // photosensitivity / calm toggle — always allowed
```

### 7.2 How requests become music

All requests are **musical**, quantised to phrase boundaries, and made by the arranger, not jumped to:
- **energy ±:** shifts the branch's set curve and picks the next section or track accordingly. +2 inside
  a groove becomes "build at the next phrase".
- **drop:** within a groove or breakdown, insert an 8-bar build (Session Band fill plus riser), then the
  drop. If a drop is already under way, the phone shows "You're in it". Rate-limited to 1 per track.
- **genre:** the branch plans the next track in that style, chooses a transition type by the tempo gap
  (§3.3), and mixes into it at the current track's next legal exit point.
- **visuals.calm:** immediate. It does not fork the audio.

### 7.3 Routes (new, mirroring 8.1's)

- `POST /api/pulse/companion/start` → `{ code, secret, expiresInSec }` (collection `pulseCompanions`,
  3 h TTL)
- `POST /api/pulse/companion/request` (phone): validates `PulseRequest` against a whitelist, enforces
  rate limits server-side with the room's `lastAt` and `dropsThisTrack`, and queues at most 3 requests
- `POST /api/pulse/companion/poll` (screen, with secret): returns and **deletes** the queued requests;
  the screen writes back a short `status` string
- `GET /api/pulse/companion/status?code=` (phone): the status string and now-playing only

**Later consolidation (§13):** 8.1's and Pulse's companion routes share about 80 % of their code.
Extracting a `secondScreenRoom(prefix, validate)` helper in `server.ts` is worth doing once both exist,
but not while 8.1's routes are being edited.

---

## 8. Integrations: real songs from the library ("feature records")

On 8.1, Inflection Points crossfade a real song over the bed and then bend the bed toward it. On Pulse a
library song is **played like a record in a DJ set**: beatmatched, key-mixed and phrase-aligned.

**The generator follows the record.** A record's tempo is fixed (no live time-stretch, so the artist's
master is never altered on the shared stream). The generative tracks on either side are free to ramp
their tempo to the record's BPM and choose a compatible key. That is the reverse of a normal DJ, and it
is possible only because the rest of the set is generated.

**What a feature record needs**, beyond `InflectionSong` (key, mode, energy, brightness, duration):

```ts
interface PulseRecord extends InflectionSong {
  bpm: number;
  /** First downbeat, seconds; plus the beat grid from trackAnalysis. */
  downbeatSec: number;
  /** Bars where a mix may start/end (cue points). Defaults derived from the analysis' sections. */
  mixInBar: number; mixOutBar: number;
  styleId?: string;           // which Pulse family it sits in, for scheduling
}
```

- **The beat grid already exists:** `services/djAnalysis.ts` reads precomputed waveform plus beat grid
  from `trackAnalysis/{trackId}`, computed at upload by Music Intelligence. Track theory (key) is there
  too (`loadTrackTheory`). The Pulse admin pool reads these and does not analyse in the browser.
- **The schedule is a pure function of the day**, like `songTimelineForDay` / `sharedSongAt`, keyed with
  `pulse:` and scheduled **as a track slot in `planSet`**, not as an overlay. The previous generated
  track's outro and the next one's intro are planned around the record's cue points.
- **Policy:** feature records count toward the **40 % real-song share** (§8.1). The pool and weights are
  admin-set at `systemConfig/pulse`, with the same enable and weight shape as `InflectionPolicy`.
- **Afterwards:** the next generated tracks borrow the record's key and energy, decaying over 2–3
  tracks. This is `sharedInflectionAt`'s idea, applied to the set planner.
- **Playback:** an `HTMLAudioElement` through a `MediaElementAudioSourceNode`, seeked so every viewer is
  at the same position, as `EndlessHour.startSong` does. For a sample-accurate beatmatch the record should
  be **decoded into an `AudioBuffer` ahead of its slot** and started with `start(when, offset)`. Media
  elements drift by tens of milliseconds, which is fine for 8.1's 8-second crossfade and audible against
  a kick.
- **Rights:** only tracks cleared for this use are eligible (see the track rights and clearance work).
  Lower-third credit with a link to the track in Chora, and plays counted through the existing
  server-side metrics ingestion.
- **Private branch:** may surface a record from the pool with its own entropy, as `pickSolaSong` does.

### 8.1 Host-curated crates: songs from Chora and Audius, picked by the radio hosts

Feature records (above) are admin-picked songs. **Crates** go further. A Plajah radio host
curates whole blocks of real songs from **across Plajah (Chora) and Audius**, mixes them as a DJ would,
and talks between them. The generative engine fills the rest of the hour and the gaps between songs.

**Sources:**

| Source | How it is read (existing code) | Beat grid and key |
|---|---|---|
| **Chora / Plajah library** (artist uploads, the virtual artists such as VYRA, EDM) | the platform's `Track` records (`audioUrl`, cover, artist) | `trackAnalysis/{trackId}` and track theory, computed at upload by Music Intelligence (`services/djAnalysis.ts`) |
| **Audius** | `services/audiusService.ts`: `fetchAudiusChartsByGenre`, `fetchAudiusTrending(genre)`, `fetchAudiusUnderground`, playlists, `searchAudius`; audio via `getAudiusStreamUrl` | none stored. Computed by the crate job (below) with the same shared analysis core (`trackAnalysisCore` `analysisFromMono`), cached as `trackAnalysis/audius_<id>`, if Audius's terms allow it (Q24) |

**The hosts.** The radio hosts already exist in `services/onair/`: hosts in `hosts.ts`, a station clock
in US Eastern time in `station.ts`, links and break voice in `segments.ts` (`planLink`, `hostBreak`,
`shouldTalk`), and safety rules in `policy.ts` (`STATION_RULES`, `checkLine`: a host may only state
facts it is given). **Pulse's host is Nova Sinclair** (Kenne, 2026-12-02), the DJ persona already in
`hosts.ts`, who hosts Afterglow on Plajah FM nightly 2–6 a.m. Nova curates every Pulse crate (Nova's
`PersonaSheet` taste drives the crate job's scoring) and does the talk-ups over intros. Host voices are
blocked on the ElevenLabs invoice, so until then Nova's lines run as on-screen captions in the style of
`HostCaption`. Nova's hours on Pulse versus Plajah FM are open question Q22.

**How a crate is built: once a day, on the server.** Audius trending changes by the hour, so viewers
cannot each work out the crate on their own device. A daily job (Cloud Run, after midnight station
time) writes `pulseCrates/{date}`: for each crate block, the host, the ordered track ids, their source
(`chora` | `audius`), BPM, key, and cue points (`mixInBar`, `mixOutBar`, and an intro length for host
talk). The job:
1. pulls candidates by the block's style from Chora (rights cleared for broadcast only) and Audius (by
   genre chart, trending and underground, with a share reserved for **Plajah artists first**);
2. scores them by the host's taste (`PersonaSheet` genres and energy), the daypart's BPM band and the
   set's energy curve; orders them by tempo and Camelot key so they mix; and drops anything without a
   usable beat grid;
3. writes the crate with a `version`. Clients read it like the bookings document, and `planSet` treats
   each crate song as a fixed track slot, as it does feature records.

**On air:**
- **Mixing:** the same as feature records. Songs are decoded ahead into `AudioBuffer`s and beatmatched,
  and the generative tracks around them ramp to their tempo. An Audius stream that cannot be decoded
  (CORS on the content node, to check in Phase 5) plays through a media element with an
  `echoOut` / `filterWash` transition instead of a beatmatch.
- **Host talk:** only over the analysed intro bars before the first vocal or drop, or over an outro;
  **never over a drop**. The bed ducks under the voice. Lines are fact-grounded (title, artist, source,
  play counts given to the host) and pass `checkLine`.
- **Credits:** a lower-third with title, artist and source ("on Audius" or "on Plajah"), with **Add to
  Library**, **Follow** and a link back to the track on its own platform. Plajah plays are counted
  through the server-side metrics ingestion.
- **The mix: 40 % real, 60 % generative** (Kenne, 2026-12-02), measured by airtime **in every set**
  (hour), not just across the day. That is about 24 minutes of real songs an hour (roughly 5–7 songs,
  crate songs and feature records together) and about 36 minutes of generative tracks. `planSet`
  interleaves them so real songs are spread through the hour, never all in one block, and it holds the
  share within ±5 % (the track-length fitting from §2 absorbs the rest). Generative tracks carry the
  transitions between real songs: they ramp tempo and move key from one record to the next. The host's
  show hours change who curates and talks, not the ratio. Promo time (§11) and live DJ sets (§10) are
  outside the count. The admin can pin, swap or veto tracks in a crate before it locks, and change the
  ratio in `systemConfig/pulse` (`realShare: 0.4`).
- **Catalogue depth:** 40 % of every hour means roughly **120–170 real songs a day**. The crate job
  must find that many mixable tracks with beat grids every day. A song may not repeat within 24 h, and
  an artist may not appear more than 3 times in 3 h. If a day's crate comes up short, `planSet` fills
  with generative tracks and logs the shortfall, rather than repeating songs.

### 8.1a The Pulse co-host: VYRA

**Pulse's co-host is VYRA** (Kenne, 2026-12-02), the virtual EDM artist already defined in
`services/onair/artists.ts`, alongside Nova as host. VYRA is the **energy and the machine**; Nova is
the **ear and the crate**. Nova's sheet is deliberately quiet (energy 0.2, talkiness 0.15), and VYRA
brings energy 0.85 without becoming a chatterbox (talkiness 0.2). Pulse stays music-first.

**Why VYRA fits, from the existing sheet:**
- **Sound:** melodic bass, progressive house, future rave, 126–150 BPM. That is Pulse's Golden Hour and
  Peak Time.
- **Tools:** her `choraTools` already list `meka`, `meka-drum-synth`, `meka-sampler`, `aura`,
  `airwindows` and `mastering`, the same stack Pulse plays on (§3.4, §3.6). That makes her the natural
  voice for "How it's made".
- **Live show:** "drop count-ins on the mic" and sets on the `RIG_*` concert stages, matching §8.2. Her
  catchphrases are "Lights on." and "Three. Two."
- **Relationship:** Nova was first to play her, and VYRA premieres every single on Afterglow. The duo
  already has a story.

**On-air jobs, in her voice** (short, deliberate lines, one at a time):

| VYRA | Nova |
|---|---|
| Drop count-ins: one line in the 2 bars before a drop ("Three. Two."), **never over the drop** | Crate curation (`PersonaSheet` taste drives the crate job) |
| Instrument call-outs, terse ("Bass is BAJO. Built live.") | Back-announcing real songs, including VYRA's own |
| Phone activity, without names ("Three screens want the drop.") | The set-opening line |
| Live-set intros and the pre-show countdown | Overnight hours, where VYRA steps back |
| The set-boundary promo intro ("Lights on.") | — |

**Hours:** VYRA leads 9 a.m.–midnight (daytime and Peak Time) and Nova leads overnight. Both are on the
evening sets (Golden Hour into Peak Time), where the dynamic shows. VYRA gives Nova a little more to
react to, and Nova slows VYRA down.

**Rules for an artist who is also a host:**
- **No self-promotion.** VYRA never back-announces or hypes her own tracks. When one of her songs is in a
  crate (it counts as a Plajah artist), Nova introduces it. Her tracks follow the same crate rules as
  everyone else (no repeat within 24 h, artist cap).
- `STATION_RULES` and `checkLine` apply as they do to every persona: facts only from FACTS, and she says
  plainly that she is an AI character if asked. Her sheet already carries the shared `DISCLOSURE`.
- Her `neverSays` stands (no claims that anyone else made her music, no naming a real artist she
  "sounds like"). Add: nothing over a drop, and no crowd or play numbers that are not in FACTS.

**Schema change (small, additive).** VYRA is `kind: 'artist'`, and `services/onair/types.ts` validates
that only a `host` has a `show`. Rather than change her kind, add an optional field to `PersonaSheet`,
for example `cohost?: { channel: 'pulse'; hours: [number, number]; jobs: string[] }`, and let the station
clock (`station.ts`) find co-hosts by channel. That keeps her artist profile, releases and Chora page
intact. The change is to shared on-air code, not to an Endless Hour file.

**Voice:** like Nova, VYRA speaks in captions until the ElevenLabs voices are unblocked. Her sheet has
`kokoroFallback: 'af_jessica'` for an on-device stand-in, and the casting notes already ask for "a drop
count-in with real power".

### 8.1b VYRA sets

**Pulse runs regular VYRA sets** (Kenne, 2026-12-02): generative sets in VYRA's sound, billed in the
guide as hers. They are the public road to her live album, **"Lights On (Live)"** (her sheet's "Era 2:
Main Stage"), which is now a Plajah Plan project (`docs/plan-seeds/vyra-lights-on-live.md`).

- **When:** **Fridays and Saturdays** (Kenne, 2026-12-02), in a Peak Time hour. The weekday comes from
  the same `dateKey`, so the slot stays a pure function of the clock. Guide title: `VYRA: Lights On
  (Set)`.
- **Sound:** the set planner takes VYRA's `artist.soundBrief` as its style profile: 126–150 BPM, melodic
  bass and progressive house, huge emotional builds into clean, punchy drops, pads and basses resampled
  from electrical hum (KERA / MEKA sampler), sidechain that breathes, one vocal-chop hook per track.
  Drums use the Pulse MEKA kit (§3.6) with VYRA's own variants.
- **Real songs:** the 40 % real share (§8.1) holds, and VYRA's released singles (the Era 1 "neon colour"
  tracks as they ship) take part of it. Nova introduces them, never VYRA (§8.1a).
- **On air:** VYRA leads with her count-ins. Visuals use the concert stage rigs (§8.2), and the scene
  palette follows her **visor rule**: the visor glows in the colour of the song's key, so each key maps
  to one hue, a fixed table shared by every screen, under the §6.2 limits.
- **Ownership:** tracks generated in a VYRA set **belong to VYRA's catalogue** (Kenne, 2026-12-02), not
  to Pulse. They are credited to VYRA, can be released under her name, and "Open in Chora" opens them as
  her sessions.
- **Toward the album:** each VYRA set is logged (seeds, tracks, transitions, phone drop requests and
  reactions). The strongest moments are candidates for the album's set list. "Open in Chora" on a VYRA
  set track opens the exact groove for the album sessions.

### 8.2 Visuals for real songs: the concert stage rigs

For crate songs, feature records and live sets, Pulse can switch from the abstract scenes in §6.3 to
the **concert stage rigs** already built: 40 `RIG_*` generators of ray-traced venues with truss, LED
walls, haze beams and lasers, in four tiers (laser, high, mid, mellow). The code is in
`components/plajahPixels/engine/core/` (`generatorsStage.ts`, `stageRigsEnergetic.ts`,
`stageRigsGentle.ts`, catalogue in `stageRigs.ts`). Their lighting is cued by `stageAudio.ts` (kick,
snare and hat onsets, a musical clock with flywheel, drop, energy).

- **Cue source:** for generative tracks, the score feeds `stageAudio`'s cues directly, so the lighting
  is exact. For real songs, the cues come from the stored beat grid, with the analyser for onsets.
  `GenContext.clock` already accepts media time.
- **Tier by daypart:** mellow and mid rigs for Afterhours and Deep Hours, high and laser rigs for Peak
  Time. Only `RIG_MELLOW_*` are envelope-smoothed today (`CALM_AUDIO_MODES`).
- **Flash safety still applies:** the laser and high rigs include **strobes, blinders and pyro**, which
  break §6.2 as they are. The flash governor sits between `stageAudio`'s cues and the rig's uniforms
  (`iStage` / `iStage2`). It caps strobe and blinder cues at 3 per second, turns blinders into ramps of
  at least 300 ms under the < 8 % luminance rule, and turns strobes into beam sweeps. Every rig on 8.3
  also passes the luminance guard. That needs a Pulse-safe mode in the rig code, not a fork of it.
- **GPU cost:** the venues are ray-traced and heavy on integrated GPUs, so they follow the device
  detail tier. On low tiers they fall back to the §6.3 scenes.

---

## 9. Player, guide and showcase

### 9.1 `components/tv/PulsePlayer.tsx`

Mirrors `EndlessHourPlayer.tsx`: a ShaderLayer crossfade stack, a QR companion panel, `getPerfTier()`
from `services/tvPerformance.ts`, and timer-based (not rAF) channel ticking so audio survives a hidden
tab. Adds a lower-third with now-playing, BPM, key and instrument credits, a "Your mix" / "Back on Pulse"
marker, and a "Calm visuals" toggle.

### 9.2 Guide / EPG

`pulseEpg()` modelled on `generativeEpg()`: one entry per set (hour). The title comes from the form
(fixed name or pool), with categories `Music` / `Dance`. Synopses come from the form table in §1.3, for
example "Peak Time: two peaks an hour, techno into trance, 128–140 BPM."

### 9.3 "Take this track": the showcase hook

Each generated track is a GrooveDoc derived from its seed, so the player can offer **"Open in Chora"**.
It regenerates the doc from `(trackSeed, style, form, key, bpm)` and opens it in Melos Beats, with every
part on the instrument that played it. That turns the channel into a funnel for the music tools. It
needs the generator to output a clean, editable doc (named tracks, scenes per section through
`songSections.ts`, automation lanes for the filter washes), not an opaque event list.

Ownership of a seeded track that a user then edits is open question Q7.

---

## 10. Scheduled live DJ sets

When a set is booked, Pulse hands the air to a real DJ and takes it back afterwards. The generative
engine plays the same role a resident DJ does: it warms the room up, mixes into the guest, covers if the
feed drops, and takes the room home.

### 10.1 Booking, schedule and guide

- **Bookings are published server state**, read the same way as the feature-record pool. They are not
  part of the hash. A server-only collection, `pulseBookings/{id}`, holds `{ djUid, displayName,
  startMs, endMs, openingBpm?, styleId?, streamId, status: 'booked' | 'live' | 'ended' | 'cancelled',
  recordVod, version }`. It is written through an admin route (and
  later a DJ application flow, Q16).
- **`planSet(slotSeed, form, hourIdx, bookings)`** receives the bookings as input, as it receives the
  record pool. An hour with a booking becomes a `live` slot. The generative tracks before and after
  are planned around it (§10.3). Every client resolves the same plan from the same bookings document.
- **Alignment and lock.** Sets start and end on a half hour or full hour. A booking locks 24 h before
  air: after that it can be cancelled (the slot reverts to generative) but not moved, so cached guides
  stay right. The `version` field lets clients notice a late cancellation.
- **Guide / EPG.** `pulseEpg()` merges bookings over the generative forms: title `LIVE: <DJ name>`,
  category `Music · Live`, synopsis from the booking. The guide row shows a live badge, and "Remind
  me" uses the platform's existing notifications.

### 10.2 Ingest: reuse Livewire

The live path is the production Livewire stack: MediaMTX origin plus the Bunny `plajahlive` pull zone,
selected by `LIVE_PROVIDER=livewire`, with code in `services/livewire/originLive.ts`
(`newOriginStreamId`, `originIngest`, `originPlaybackUrl`, `originIsLive`).

| DJ source | Path | Notes |
|---|---|---|
| **Plajah DJ Console** (preferred) | `components/dj/StreamStudio.tsx` → `publishProgramStream` → Go Live relay (`liveMuxRelayServer` livewire branch) → origin → Bunny | Already taps the decks' master bus. It can also send the **beat clock** (§10.3), because the console knows each deck's BPM and grid (`services/djAnalysis.ts`, `djAudioCore.ts`) |
| OBS / hardware mixer | RTMP or SRT to the origin with a signed `originIngest` token (12 h TTL) | No beat clock unless the DJ enters a BPM; the handoff falls back to a filter wash |
| Back-to-back guests | Stage (WebRTC) into the DJ's console, which mixes and publishes | Stage carries guests only; air still goes through the origin |

The booking creates its `lw_` stream id ahead of time, and the console shows a **sound check** window
(T−30 min): the feed is live on the origin but not on air, so the DJ can check levels and the beat
clock.

### 10.3 The handoff in and out: beatmatched, not cut

**The problem.** The generative set runs on the shared clock and is exact on every device. The live feed
reaches each device 6–15 s late, by a different amount per device (2-second fMP4 segments plus CDN).
So the handoff has to happen **on each device, against that device's playback position in the live
feed**, not on the shared clock.

**The beat clock.** The DJ Console embeds **timed metadata** in the stream (ID3 in the fMP4 segments,
or a sidecar JSON keyed by presentation time) every bar: `{ pts, bpm, downbeat: true, key?, trackId? }`.
The device maps stream presentation time to its own audio time and so knows when the DJ's next
downbeat will play on that screen.

**Into the set (T−2 tracks to T):**
1. The planner ramps the tempo of the last two generative tracks toward the booking's `openingBpm`.
2. The device starts buffering the live feed muted about 60 s early.
3. When the beat clock arrives, the last generative track's outro **beatmatches** to it: tempo locked,
   phase aligned to the DJ's downbeat. The overlap is drums-only (the DJ's key is unknown until the
   metadata says), with a 16-bar `blend` and a bass swap onto the DJ.
4. With no beat clock (OBS path), the transition is an 8-bar `filterWash` plus `echoOut` into the feed.
   It is tempo-ramped and phrase-aligned, but not phase-locked.

**Out of the set:**
1. The DJ presses **Hand back** in the console, or the booked end arrives. The console sends a
   `handback` marker in-stream, 16 bars ahead.
2. Each device starts a generative track at the DJ's last BPM and phase: a drums-only intro that blends
   in as the DJ's last record fades.
3. This device's set is now slightly out of phase with the shared clock. It converges the same way the
   private branch does (§5): it beatmatches into the shared set at the next shared track boundary.

During the live set the generative engine is idle, which frees CPU. It keeps a **rescue track** armed:
seats warm and silent, tracking the beat clock.

**If the feed drops** (HLS stall > 3 s, no new segments, or `originIsLive` false):
- **0–3 s:** the player's buffer covers it.
- **> 3 s:** the rescue track comes in under a filter wash at the DJ's last BPM, so the room never goes
  silent. A small badge says **"DJ <name> will be right back"**.
- **Feed returns within 10 min:** the device mixes back to the DJ on the next phrase (beatmatched if the
  beat clock is back).
- **Longer:** generative Pulse continues, the booking is marked `ended`, and the admin is notified.

### 10.4 Pre-show countdown

- **T−10 min:** a lower-third, "LIVE at 21:00 · DJ <name>", with the DJ's avatar.
- **T−60 s:** a full-screen countdown. The number changes on the bar line and the visuals build like a
  riser. It is all governed by §6.2: the number changes by motion and scale, never by a luminance flash.
- **T−0:** the handoff (§10.3). The countdown ends on the DJ's first downbeat on that screen, not on the
  wall clock, so it never says "0" over silence.
- **Phone:** shows the same countdown, plus "Remind me" and "Follow DJ".

### 10.5 The phone during a live set

| Feature | During live |
|---|---|
| Energy / drop / genre requests | **Off.** The music belongs to the DJ. The buttons are replaced by a short line ("DJ <name> is on the decks") |
| **Reactions** | **On.** Emoji bursts shown on screen, throttled per room and aggregated, so a big audience reads as a wave, not spam. Following the existing live-emote work (`docs/REELLO_LIVE_EMOTES.md`) |
| **"What's this track?"** | **On.** Read from the beat-clock `trackId`, with "Add to Library" when it is a Plajah track |
| **Support the DJ** | **On.** Tips go **directly to the DJ** through the existing payments flow. Plajah never holds the money |
| Calm visuals | Always available |

Reactions on the shared screen are a new channel from the DJ's audience **to** the DJ: the console shows
the aggregated wave too.

### 10.6 Visuals during a live set

Two modes, chosen per booking:
- **Audio-only feed + Pulse visuals:** the default and the safest. The scenes from §6.3 run on the beat
  clock, so they stay beat-locked to the DJ, and §6.2 applies unchanged.
- **DJ program video:** Stream Studio's composite (camera, Pixels backdrop, lower-third). The video is
  not Pulse's, so it cannot be governed at the source:
  - the console's Pixels backdrop must run through `pulseSafe()`;
  - the player applies the **luminance guard** from §6.2 to the decoded video. The Livewire feed is
    same-origin through Bunny with CORS, so frames can be sampled. On a breach it applies temporal
    smoothing and dimming.
  - The DJ agrees to the flash rules at booking.

### 10.7 Rights, royalties, recording and VOD

To verify with counsel before the first booking (Q18). These are the working assumptions:
- **Live set = non-interactive webcast.** It needs public-performance licences for the compositions (the
  US PROs: ASCAP, BMI, SESAC, GMR) and the sound recordings (SoundExchange statutory webcasting
  licence). The statutory licence has programming limits (the "sound recording performance
  complement", which caps tracks per album and per artist within a 3-hour window). The booking terms
  should tell DJs about it.
- **Cue sheet.** Every track played is logged with timestamps from the beat-clock `trackId`, or entered
  after the set for the OBS path. That serves reporting and the "What's this track?" history.
- **Plajah library tracks** played in a set are paid through the existing split-payout ledger. Plays are
  counted through the server-side metrics ingestion, as for radio.
- **DJ pay** (a booking fee, a revenue share of the slot's ads, tips, or a mix) is paid directly to the
  DJ under the no-held-money rule (Q19).
- **Recording.** The origin already records every stream (fMP4, kept 7 days). It is not auto-uploaded
  yet; the VOD upload path is the Bunny Stream migration.
- **VOD / replay.** A statutory webcast licence does **not** cover on-demand replays. Default:
  **no public VOD** unless every track in the cue sheet is cleared for on-demand use (Plajah library
  tracks with rights, or the DJ's own productions). A set that qualifies can be published to the DJ's
  channel and shown in the Pulse guide as **Replay**. Others stay private to the DJ as a reference
  recording.

---

## 11. Plajah promos between sets (no commercial breaks)

**Pulse has no commercial breaks** (Kenne, 2026-12-02). There are no paid ads, Google or direct. The
only interruptions are **short Plajah promos between arcs**. Plajah does not take Google ads on FAST
channels in any case.

**The Pulse "arc" is the set:** one hour from warm-up to peak to comedown (§1.3, §2), the counterpart of
an Endless Hour arc. So promos air **once an hour, at the set boundary**, plus at the handoff into and
out of a live DJ set (§10). They never interrupt a track, a build or a drop.

### 11.1 What airs

- **Plajah's own promos only:** other Plajah channels (8.1 The Endless Hour, 8.2 Horror Classics), an
  upcoming live DJ set on Pulse, a featured Plajah or Chora artist, Chora itself ("everything you just
  heard was made in Chora"), and Plajah products. They come from the existing promo pipeline (Plajah's
  own spots) and the station idents in `services/fast/stationIdents.ts`.
- **Promo pool:** `systemConfig/pulse.promos` holds `{ id, url, durSec, audience, enabled, weight }`. An
  admin edits it alongside the feature-record pool. Promos are not ads, so no campaign, billing or
  `reportAdEvent` revenue path is involved. Plays are still counted, for the promo owner's reach.
- **Shared and deterministic:** which promo airs at each set boundary is a hash of the slot seed over the
  enabled pool, like `sharedSongAt`, so every viewer sees the same promo at the same time.
- **Audience:** a promo marked unsuitable for restricted audiences (children, under-18, education:
  `adAudienceFor` classifies the viewer) is swapped for a station ident for those viewers.

### 11.2 The set boundary, step by step

`planSet` reserves the promo time inside the hour, so the hour still sums to 3600 s.
1. The last track of the set ends with an `echoOut`.
2. A **Pulse sting**: a 4-bar generative ident in the outgoing key and tempo, deterministic from the
   seed, carrying the "8.3 Pulse" mark.
3. **One promo, 15–45 s.** The Pulse bed (pads and a filtered groove) sits under it, and is fully
   ducked while the promo's own audio plays. Proposed cap: **60 s total** from sting to count-in (Q12).
4. An **up-next card** names the next set's programme, style and BPM band, or "LIVE next: DJ <name>".
5. A 4–8 bar **drum count-in** (riser and kick), then the next set opens with its first track's intro.
   A new set is a fresh start, so its key and tempo follow its own daypart (§1.3), with no need to match
   the previous set.

**Reuse:** `planBreak` (`services/fast/breakPlan.ts`) already lays out "ident, spots, up-next, fill" as
one back-to-back timeline, and `components/tv/AdBreakBumper.tsx` plays one. A promo boundary can be a
`planBreak` with `spots` = the one chosen promo, `reservedSpot` never set, and the fill switched from
Plajah FM to the Pulse bed (a small additive `fill` prop on the bumper). The bumper's network-ad path
(`fetchAdNetwork`, `videoTagFor`, `VastAdPlayer`) must stay off for FAST channels. Today it adds the
Google spot whenever network ads are enabled, so a FAST guard is needed in shared code before network
ads are ever switched on.

### 11.3 Live sets

- **No breaks during a live set.** The DJ plays through, so the booking needs no break rules and the
  console has no "Go to break" button.
- **A promo slot sits at each handoff.** The pre-show (§10.4) can run one promo, often "LIVE next" for
  this or another set, before the countdown's last minute. After the DJ hands back, the first set
  boundary works as normal.

### 11.4 Plajah+ and promos

There are no ads, so there is nothing to make ad-free. Promos are part of the channel's voice and air
for everyone by default. Q14 asks whether Plajah+ viewers should skip them. If they do, they get the
§5 interlude (the private branch plays through the promo's length, then beatmatches back) instead of
the promo.

### 11.5 Photosensitivity

§6.2 applies to everything on 8.3:
- Stings, idents, the up-next card and the count-in are generated in-engine and governed like scenes.
- **Every promo is checked when it is added to the pool:** an offline flash and red-flash analysis of the
  file, using §6.2's thresholds. A failing promo is rejected with the reason. Only Plajah's own checked
  files air, and the runtime luminance guard is a backstop.

---

## 12. Phased build plan

Effort is rough and counts focused agent-days, including tests and a lab page on its own port, as other
generative work in the repo does.

| Phase | Scope | Deliverables | Effort |
|---|---|---|---|
| **0 — Slot and schedule** | Channel entry (`onAir: false`), time model | `PLAJAH_CHANNELS` entry + `'Pulse is 8.3'` test; `services/fast/pulseSchedule.ts` (forms, `planSet`, `positionAt`, `upcoming`, `pulseEpg`) + `tests/pulseSchedule.test.ts`; time-offset helper | 1.5–2 d |
| **1 — Track generator** | Styles, forms, GrooveDoc writer | `services/pulse/styles.ts`, `trackGenerator.ts`; EDM additions to `band/styles.ts` and `genrePresets.ts`; determinism tests (same seed → same doc, no `Date.now`/`Math.random` reachable); `pulse-lab.html` that bounces a track to WAV with `renderGroove` for listening; **Pulse MEKA kit** (`services/pulse/pulseKit.ts`, key-tuned kick, tuned by ear + fundamental and clipping checks, §3.6) | 6–9 d |
| **2 — Live rendering and budget** | Seat pool, phrase scheduler, transitions, ladder | `services/pulse/deckRunner.ts`, `transitions.ts`, `budget.ts`; `analysers` opt-out in `InstrumentHost`; **bench first** (per-engine cost on the Intel iGPU laptop and a TV-class device); phrase-ahead mode; 6-hour soak; native-engine path in the Windows app | 7–10 d |
| **3 — Visuals and safety** | Drivers, scenes, flash safety | `PulseDriverSampler`, `pulseScenes.ts` (4–6 scenes), `flashGovernor.ts` + tests, luminance guard, `buildPulsePalette`, reduced-motion / Calm mode | 5–7 d |
| **4 — Phone and private branch** | Interaction | `/api/pulse/companion/*`, `services/fast/pulseCompanion.ts`, phone UI, `PulseBranch` with beatmatched convergence | 4–6 d |
| **5 — Feature records** | Library integration | `systemConfig/pulse` pool + admin page (copy `AdminEndlessHour` once 8.1 work lands), `PulseRecord` from `trackAnalysis`, buffer-decoded beatmatched playback, after-effect on the planner | 3–5 d |
| **6 — Ship** | Player and guide | `PulsePlayer.tsx`, guide wiring, telemetry, "Open in Chora", `onAir: true` | 3–4 d |
| **7 — Promos between sets** | §11 | promo slot reserved in `planSet` at each set boundary (+ tests: only at set boundaries and live handoffs, hour sums to 3600 s); `systemConfig/pulse.promos` pool + deterministic pick; Pulse sting, up-next and count-in; `AdBreakBumper` `fill` prop with Pulse bed; flash check when a promo is added; network VAST path off for FAST channels in `AdBreakBumper` | 2–3 d |
| **8 — Live DJ sets** | §10 | `pulseBookings` + admin booking route; bookings into `planSet` / `pulseEpg`; beat-clock timed metadata from Stream Studio; per-device handoff in and out (beatmatched, plus a filter-wash fallback); rescue track and feed-drop handling; countdown; phone live mode (reactions, track ID, tips); cue sheet; luminance guard on DJ video; VOD gate | 9–13 d |
| **9 — Host-curated crates** | §8.1, §8.2 | daily crate job (Chora + Audius candidates, host-taste scoring, tempo and key ordering, `pulseCrates/{date}`); Audius beat-grid analysis cache; crate slots in `planSet`; host talk over intros through `services/onair` (captions until voices); VYRA as co-host: the optional `cohost` field on `PersonaSheet`, station-clock lookup by channel, VYRA's Pulse lines and the Nova/VYRA hand-off rules (§8.1a); VYRA sets: `vyra-set` form, soundBrief style profile, visor key-colour table, set logging for the album (§8.1b); credits and Add to Library; Pulse-safe mode for the `RIG_*` stage rigs (cue governor, blinder and strobe conversion) driven by score or beat grid | 9–13 d |
| **Later** | | crowd steer of the shared set (Q3), server-rendered Stream tier (Q4), shared helpers with 8.1 (§13), DJ application flow (Q16) | — |

**Total for a shippable channel (Phases 0–6): about 30–43 agent-days. With promos and live sets
(Phases 0–8): about 41–59 agent-days. With host-curated crates, VYRA as co-host and VYRA sets (Phase 9): about 50–72.** Phase 2 carries the most risk. Its bench decides whether Live
mode is realistic on mid-range devices or whether Phrase-ahead becomes the default. Phase 7 can ship
right after Phase 6. Phase 8 needs the rights answers (Q18) before the first booking airs, but not
before it is built.

---

## 13. Later shared extractions with The Endless Hour (after 8.1 work is committed)

- `generativeChannel.ts`'s private `hash` and `unit` (FNV and mulberry) are duplicated in `inflection.ts`
  and would be a third time in Pulse. Move them to `services/fast/generativeClock.ts`.
- One `secondScreenRoom` server helper for both companions (§7.3).
- `deviceSignature.ts`: export the OKLCH helpers so `buildPulsePalette` can share them (§6.3).
- The song-and-record pool admin could become one page with two tabs.

---

## 14. Open questions for Kenne

1. **Name and number.** Is "Pulse" the final name, and is 8.3 right? 8.3 is the next free address; it is
   never reissued once given.
2. **UTC or local dayparts?** 8.1 uses UTC slots, so "Peak Time" at 20:00 UTC is 3 PM in Detroit.
   Options: keep a world-shared UTC day, or seed by the viewer's local hour. That keeps the timetable
   local, but viewers in different time zones would no longer be in the same set.
3. **Crowd steering.** Should phone requests ever move the *shared* set, for example a vote that picks
   the next genre for everyone? That breaks "a pure function of the clock" unless it is published as
   server state that all clients read with a lag of about two phrases. `services/fast/voteSchedule.ts`
   could be the basis. Default in this spec: private branch only.
4. **Stream tier.** Is there a server-side renderer for generative channels (headless Web Audio or the
   native Rust engine on Cloud Run), or is it a later project? Without one, TV sticks get either no Pulse
   or a lighter Phrase-ahead mix.
5. **Device floor.** What is the minimum device for Live mode? The proposal: anything below `burst` gets
   Phrase-ahead, and Live becomes the default only after the Phase 2 bench.
6. **Vocal chops for KERA.** Which source is allowed: generated vocal one-shots, a cleared sample pack,
   or stems from consenting library artists? It needs the rights rules from the track rights and
   clearance work.
7. **"Open in Chora" ownership.** When a viewer opens a seeded Pulse track and builds on it, who owns
   the result, and does Pulse get a credit line on release?
8. **Feature records' artists.** Opt-in per artist, or admin-curated like the Inflection Points pool?
   Should feature plays pay out the same way as a radio play?
9. **Showcase vs comfort.** Should the lower-third credit instruments all the time ("Bass: BAJO"), or
   only on the phone and in a "How this is made" overlay?
10. ~~Ads.~~ **Answered (Kenne, 2026-12-02):** no commercial breaks and no Google ads, only Plajah promos between sets (§11).
11. **Loudness target.** Broadcast (about −23/−24 LUFS) to match the other channels, or club-style
    (about −14 LUFS)? It affects how hard `fx/mastering.ts` drives.

**Promos (§11)**

12. **Promo length and frequency.** One promo an hour at the set boundary, at most 60 s from sting to
    count-in? Or every other set overnight?
13. **Promo sources.** Admin-picked pool only, or also automatic promos (the next live set, a new
    Chora release from a Plajah artist)?
14. **Plajah+ and promos.** Should Plajah+ viewers skip promos (they get the interlude instead), or do
    promos air for everyone as part of the channel's voice?
15. **Promos for others.** Plajah promos only, or can Plajah artists and orgs have their releases and
    events promoted here (still free, not sold as ads)?

**Live DJ sets (§10)**

16. **Who can book?** Admin-booked only at first, or a DJ application flow (any Plajah account with the
    DJ Console, reviewed by staff)? Does a DJ need a minimum standing?
17. **Video or audio-only?** Default to audio-only with Pulse visuals (safest, fully governed), or allow
    DJ camera feeds from day one?
18. **Licensing.** Does Plajah hold, or plan to hold, PRO and SoundExchange webcast licences? Until it
    does, should live sets be limited to the DJ's own productions and cleared Plajah library tracks?
19. **DJ pay.** A booking fee, tips only, or both? All of it goes
    directly to the DJ.
20. **Replays.** Is "no public VOD unless every track is cleared" the right default, or should
    uncleared sets never be recorded beyond the origin's 7-day copy?
21. **Live and the private branch.** If a viewer is in their own mix (§5) when a live set starts, should
    they be pulled into the live set at the countdown, or should they finish their mix and join late?
    The proposal: pulled in at T−60 s.

**Crates, hosts and drums (§3.6, §8.1, §8.2)**

22. ~~Pulse's host.~~ **Answered (Kenne, 2026-12-02): Nova Sinclair.** Still open: Nova already hosts
    Afterglow on Plajah FM (2–6 a.m. ET). Should Pulse carry Nova around the clock, with FM's Afterglow
    becoming a simulcast of Pulse at those hours? Or should Nova be live-voiced on one channel at a time,
    with Pulse captions only during Afterglow?
23. ~~Mix of real songs and generative tracks.~~ **Answered (Kenne, 2026-12-02):** 40 % real, 60 %
    generative, held in every hour (§8.1).
24. **Audius terms.** Do Audius's API terms allow playing tracks on a broadcast-style channel, and
    storing a beat-grid analysis of Audius audio on the server? To be checked against their current
    developer terms before Phase 5. If not, Audius tracks play unanalysed with filter transitions, or are left out.
25. **Plajah-first share.** What share of each crate should be Plajah and Chora artists versus Audius
    (proposed: at least 50 % Plajah)?
26. **Stage rigs on 8.3.** Should the concert rigs be the main look for crates and live sets, with the
    abstract scenes for generative tracks? Or should viewers be able to choose?
27. ~~The co-host.~~ **Answered (Kenne, 2026-12-02):** VYRA co-hosts (§8.1a); VYRA sets run Fridays and
    Saturdays, and their tracks belong to VYRA's catalogue (§8.1b). "Lights On (Live)" is a Plajah Plan project.
