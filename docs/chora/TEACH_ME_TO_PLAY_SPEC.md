# Chora — Teach Me to Play (spec, 2026-12-11)

Plajah's music service comes with a teaching staff. The Session Band players (Marcus, Amara, Dwayne…)
and the Composer teach you to play, hear and read music on whatever controller is in front of you,
learn how *you* play, and grow you over time. Short daily wins, like Duolingo, built on what works in
music teaching (Kodály sound-before-symbol, Suzuki listen-and-imitate, Gordon audiation, spaced
repetition, deliberate practice at the edge of ability).

## What already exists (build on it, don't fork it)

| Piece | File | Reuse |
|---|---|---|
| Players, personas, per-player `lessons`, knowledge | `services/melos/beats/band/roster.ts` | Teachers + their voice |
| Local explain/answer/lesson walker | `services/melos/beats/band/teach.ts` | Lesson step runner |
| Teacher system prompt (level, justPlayed, project) | `services/melos/beats/band/teacherPrompt.ts` | Add learner profile + device |
| Web MIDI in/out | `services/melos/midiInput.ts` | Note/CC input, MIDI out |
| MIDI learn / map | `services/melos/midiLearn.ts`, `midiMap.ts` | Macro auto-map writes here |
| Theory | `services/melos/theory.ts` | Scales, chords, intervals |
| NI device detection (Maschine Studio, Komplete Kontrol, Maschine Jam) | `components/plajahPixels/services/midiService.ts` `detectDeviceType` | Seed of the controller profiles |
| Premapped NI controllers → pad / note / macro (CC 14–21) / mod wheel / pitch bend / sustain / transport, plus generic 8-knob banks (KeyLab, Launchkey, MPK, M-Audio) | `services/melos/midiMap.ts` | Expressive auto-map builds on this |
| WebHID NI driver (vendor 0x17cc): Maschine MK3 pad LEDs + pad input, Labs flag `plajah_labs_beats_hid`, falls back to MIDI when NI services hold the device | `services/melos/beats/nksHid.ts`, `components/melos/beats/useBeatsHid.ts` | Light Guide goes here as a second report |
| NKS browser / index | `services/melos/beats/nks/`, `components/melos/beats/machine/NksBrowser.tsx` | Preset side |

Missing: Light Guide on the Kontrol keys (the HID driver only does Maschine pads today), lights on
non-NI controllers, model-level profiles (key count/range, aftertouch, strips), a learner model, a
guide-play scorer, and the classroom project type.

## 1. Guide Play (the core loop)

A song or exercise is a target note stream (from any Chora project, a lesson, or a player's part).

- **On screen:** falling-note lane over a keyboard / pad grid / fretboard / fingerboard drawn to match
  the real device. Next notes glow in the hand colour (left/right), the current one pulses, a
  look-ahead ghost shows what's after.
- **Modes:** *Wait* (song waits for the right note — beginners), *Flow* (keeps time, scores),
  *Loop + slow* (bar range, tempo ramps up 5% after each clean pass), *Hands separate*.
- **Scoring per note:** pitch right/wrong, timing error in ms, velocity vs target, duration. Kept as raw
  events, not just a grade — the learner model needs them.
- **Fun:** streaks, a daily goal, XP per clean bar, the band playing along behind you (they fill in
  the parts you're not playing), the teacher reacting in voice/text at phrase ends — never mid-phrase.

## 2. Lights on the controller

**Can we drive the Native Instruments Light Guide over MIDI? Not through official MIDI.**

- NI's documented MIDI/host control covers knobs, pages, presets, plug-in switching — not the Light
  Guide. Official access is through the NKS SDK (NKS partner programme), and it only lights from a
  plug-in hosted inside Komplete Kontrol.
- **It works over USB HID.** The S-series MK2 Light Guide takes a raw HID report with one colour byte
  per key; the open-source SynthesiaKontrol project lights keys from Synthesia this way. On the web
  that's **WebHID** (Chrome/Edge, user picks the device once); on desktop it's hidapi in the native app.
  Catch: NI's background agent (NIHIA) holds the device, so we may need it stopped or to talk *through*
  it. MK1 has a similar report; **MK3 has to be tested on hardware before we promise it.**
- We already open NI devices over WebHID for the Maschine MK3 pads (`services/melos/beats/nksHid.ts`),
  including the NI-services-hold-the-device fallback. The Light Guide is the same path with the
  Kontrol's key-LED report added.
- Plan: `services/melos/controllers/lights.ts` with one interface, `setKeys(map: note→colour)`, and
  drivers:
  - `nkHid` — extend `nksHid.ts`: Maschine pads (done) + Kontrol S key Light Guide (MK2 first, MK3
    after a hardware test). WebHID + native hidapi.
  - `midiNote` — documented MIDI lighting: Novation Launchkey/Launchpad, Akai APC/MPK pads, Ableton
    Push (user mode), Arturia KeyLab pads, ROLI LUMI (SysEx). Pads light from note-on velocity = palette colour.
  - `none` — screen-only fallback.
- The light colours follow the on-screen ones: next note, the note after that, wrong note (brief red), scale/zone.

## 3. Controller profiles ("learns your controller")

`services/melos/controllers/profiles.ts` — grows out of `detectDeviceType` + `midiMap.ts` (which
already know the NI family and the common knob banks), adding one profile per model:
key count + lowest note, has velocity / aftertouch (channel vs poly) / MPE, pads (count, grid, notes),
knobs/faders/buttons (CC numbers), mod wheel, pitch wheel, touch strips, light driver.

- **Detect** by MIDI port name / HID vendor+product id; fall back to a 30-second *"play your lowest
  key, highest key, move every knob"* wizard that builds a custom profile and saves it to the account
  (synced everywhere).
- The profile decides what's teachable: 25 keys → one-hand ranges and transposed exercises; pads only →
  drum and finger-drumming lessons, chords as one-pad triggers first.

## 4. Expressive auto-map

When an instrument opens, map its most expressive parameters to the hardware automatically
(through `midiMap.ts`, so users can still re-learn anything):

| Control | Keys / pads | Bass | Guitar (FULGUR) | Strings/violin | Brass/sax |
|---|---|---|---|---|---|
| Mod wheel | vibrato depth | — | vibrato | vibrato depth | vibrato |
| Pitch wheel | bend | slide | bend | portamento | lip bend |
| Aftertouch / MPE pressure | swell/filter | — | sustain | **bow pressure** | **breath** |
| Touch strip | filter / Leslie | slide glide | whammy | bow position | growl |
| Knobs 1–8 | tone, attack, release, reverb… | tone, attack, mute | drive, amp, pickup… | articulation, bow speed… | brightness, mute… |
| Sustain pedal | sustain | let ring | let ring | legato | legato |

Each instrument engine declares its own `expressive` list in priority order; the mapper assigns them
by what the controller has. Recording captures these as expression lanes.

## 5. Teach any instrument on the controller you own

The teacher is chosen by the *music*, the lesson adapts to the *device*:

- **Dwayne teaches bass on keys:** left-hand register, one note at a time, root → fifth → walk-up;
  velocity = finger attack, mod wheel = slide, a "mute" pad for dead notes; then *"on a real bass this
  is the 5th fret of the E string"* — fretboard shown next to the keys.
- **Guitar on keys:** strum exercises with the strum-mode keyboard (chord held + key triggers strum),
  power chords as root+fifth shapes, bends on the pitch wheel.
- **Violin on keys:** single line, legato via overlapping notes, bow pressure on aftertouch, vibrato
  on the mod wheel, phrasing taught as "breath" between bow strokes.
- **Pads:** drum kit (Marcus), percussion (Amara), chord pads with the Composer.
- The same lesson object has `targets` (notes) plus `adaptations` per device class
  (`keys25|keys49+|pads|mpe|guitarMidi|real-instrument-audio`).

## 6. The learner model (the most important part)

`services/melos/teach/learner.ts`, stored per user, synced.

- **Skills graph:** ~150 small skills (read treble C–G, steady quarter notes at 80, C major scale RH,
  minor triad by ear, syncopation, velocity control, left-hand independence…), each with prerequisites.
- **Mastery per skill:** Bayesian knowledge tracing updated from every scored note; spaced repetition
  (FSRS-style) decides when it comes back.
- **Style fingerprint:** timing tendency (rushes/drags, by beat position), velocity range and
  evenness, hand balance, favourite registers, which errors repeat (always misses F#, always early on
  the "and" of 4). Kept as numbers, not chat text.
- **What the teacher does with it:** each session = 1 warm-up you're strong at, 1–2 skills at your edge,
  1 review that's due, 1 fun piece. The weak spot turns into a 60-second targeted drill.
- Pokee reasons over the profile summary to plan the week and write the teacher's words, in the
  player's persona (`teacherPrompt.ts` gets `learnerSummary` + `device`). Gemma handles multimodal:
  hearing an acoustic instrument through the mic, looking at hand position on camera (opt-in), reading
  a photo of sheet music into an exercise. Scoring itself is always local and deterministic — the model
  never decides if a note was right.

## 7. Hear and read

- **Ear:** call-and-response with the band (player plays 2 bars, you answer), interval/chord
  recognition by singing or playing it back, "find the bass note".
- **Read:** staff notation appears in stages — piano roll → roll + note names → roll + staff →
  staff only. Rhythm reading via clap/tap on a pad.

## 8. Classroom projects in the DAW

A new Chora project kind, `classroom`: a lesson track (targets + teacher cues), the band tracks, your
take lanes (every attempt kept, best one marked), and a progress sidebar. Teachers (human, from
Teacher Tools / Conservatory) can make classroom projects, assign them to a class and see scores.
Kids get the kids-safe teacher voices and the student chat rules.

## 9. Ages

Same engine, different skins: under 8 (colours and animals instead of note names, single keys, big
pads, no scores shown), 8–14 (quests and streaks), teens/adults (songs they know, genre paths),
returning adults (theory fast-track, "skip what I know" placement test).

## Build order

1. **Guide Play on screen** with Web MIDI input, Wait/Flow/Loop, per-note scoring, using an existing
   lesson from `roster.ts`. Demo in the Chora lab before anything ships.
2. Controller profiles + detection wizard + expressive auto-map.
3. Lights: add the Kontrol Light Guide report to the existing `nksHid.ts` (Maschine pads already
   light), then the `midiNote` driver for Launchkey/APC/Push.
4. Learner model + skills graph + spaced review; teacher words from Pokee with the learner summary.
5. Cross-instrument adaptations (bass/guitar/violin on keys), ear + reading modes.
6. Classroom project kind + Teacher Tools assignment; age skins.

## Status (2026-12-12)

- **Step 1 built (lab):** `services/melos/teach/guidePlay.ts` (engine), `exercises.ts` (6 lessons: Theo ×3, Hez, Dwayne bass-on-keys, Marcus pads — all fit C3–C5), `coach.ts` (teacher lines), `components/melos/teach/GuidePlay.tsx`, tests `tests/guidePlay.test.ts`. Lab: `guide-play-lab` in launch.json → http://127.0.0.1:3321/guide-play-lab.html (`?ex=bass-root-fifth`). Progress is localStorage for now; moves to the synced learner model in step 4.
- **Kenne's controller: Komplete Kontrol S25 MK1.** MK1 keys have full RGB LEDs (MK2 uses an indexed palette), so the light-guide driver sends RGB per key. Report layout to be confirmed on the hardware with NI services stopped.

## Open questions for Kenne

- Mic/camera for real acoustic instruments in v1, or controllers only first?
