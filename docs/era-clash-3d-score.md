# Era Clash 3D: Chapter I score ("The Falling Petal")

Five looping cues for the 3D campaign's first chapter (Otsu-no-ura, 1570s: the harbour, the forest road
with the hidden shrine glade, the city, the castle). They sit in `public/games/era-clash/audio/manifest.json`
next to `3d-ch1` (kept as the fallback). Every music entry has `loopStart`/`loopEnd` (seconds); the new ones
also carry `bpm` and `key`. Play from 0, then loop `loopStart → loopEnd`.

| cue | title | bpm | key | file length | loop | what it is |
|---|---|---|---|---|---|---|
| `3d-explore` | The Harbour Road | 72 | D in-sen | 113.9 s | 6.82–113.48 s (106.7 s) | forest road and town travel |
| `3d-combat` | Wakō on the Road | 144 | D in-sen | 87.2 s | 6.82–86.82 s (80.0 s) | fights; crossfades with explore |
| `3d-boss` | The Wakō Captain | 144 | D in-sen | 87.2 s | 6.82–86.82 s (80.0 s) | boss fights |
| `3d-shrine` | Glade of the Archangel | 64 | D yo | 68.0 s | 7.65–67.65 s (60.0 s) | the archangel Michael shrine glade |
| `3d-narration` | The Falling Petal (narration) | 72 | D in-sen | 60.5 s | 6.82–60.15 s (53.3 s) | bed under story narration |

Explore, combat and boss share tonic D, the in-sen scale (D E♭ G A C) and a 2:1 tempo (a 16th at 72 is an
8th at 144), so an explore↔combat crossfade stays in key and on the same pulse grid. Combat's theme opens
with the same rising fifth (D→A) as the explore road theme, and the boss cue quotes the road theme in its
breakdown. The shrine is in D yo (D E G A B, no semitones), warm without being Western major; it shares D,
G and A with the others.

## Instruments

All physical models from the platform, rendered by Chora's own offline renderer (`renderGroove`):

| cue | instruments |
|---|---|
| explore | TONOS koto, TONOS lead koto (Fukuyama, the road theme), TONOS shamisen (nagauta), LYRA harp, ARCO solo cello, ARCO full strings (lush swells under the theme, the koto theme and the peak; gone on the road and in the clearing), VOX low men's chorus (basses on D2, baritones an octave up) singing the road theme legato in the koto theme and the peak, SOMA O-Daiko / Chu-Daiko / kotsuzumi role (soft heartbeat) |
| combat | SOMA taiko ensemble (O-Daiko, Chu-Daiko, Shime, hira and kotsuzumi roles; the 3d-ch1 taiko writing), TONOS tsugaru shamisen, TONOS koto (square pick), ARCO spiccato strings, marcato celli, string ensemble + string chords, double basses, solo cello, TONOS lead koto (breakdown only), FULGUR electric guitars kept low (grunge-fuzz chugs in a few sections, a post-punk chime line in the rise), GRAVIS picked electric bass, AURA gated analog pulse (16ths, short notes, no pad), VOX low men's chorus chanting the combat theme marcato over the theme, the answer and the tutti |
| boss | everything in combat but heavier (lead koto in the lament): hammer taiko patterns, TONOS biwa (heike, sawari buzz), ARCO double basses, 16th spiccato ostinato, FULGUR tight modern chugs + grunge fuzz walls + post-punk chime, GRAVIS drop-D bass, AURA pulse, VOX low men's war chant (8 basses + 8 baritones) on the theme and the tutti, and a hushed men's lament |
| shrine | VOX choir (8 low men, 6 women in the third phrase; wordless, sung as melody with breaths), ARCO sul tasto strings + solo viola, TONOS koto, LYRA harp; no drums |
| narration | TONOS koto (muted), ARCO double basses + sul tasto celli |

Left out on purpose:

- **CORNU brass**: the physical brass still fails its 25 dB dynamics test and the straight/Harmon mute spectra (brass_physical_engine notes); Kenne called the brass "synth/MIDI". Not used.
- **AULOS woodwinds**: the cone and jet models were not trusted (no shakuhachi model there anyway).
- **PNEUMA shakuhachi** (removed 2026-12-10): Kenne heard a "weird mosquito sound" in the score. Solo bounces of each
  suspect (lab `?solo=`, stats in the table below) named it: the PNEUMA voice is a VELA-suite resonator synth, not a
  bore model, and it measured a 12–15 cent median pitch waver (the plucked voices 0.3–5.5), the strongest flutter
  (envelope modulation 0.46–0.60 vs 0.23–0.33) and almost no fundamental (0.3% of its energy under 300 Hz in explore):
  a thin, wavering whistle. Its lines (explore's road theme and hints, combat's ma phrase, boss's lament) moved
  unchanged to a second TONOS koto, the heritage Fukuyama instrument (string physics, no sawari buzz, no waver).
  A melody koto over an accompanying koto is ordinary sōkyoku practice. 3d-ch1 (the fallback) still has the
  sparse shakuhachi Kenne liked there; shrine and narration never had it.

  | solo bounce | pitch waver (median cents) | envelope flutter 15–120 Hz | energy under 300 Hz |
  |---|---|---|---|
  | explore shakuhachi | 14.7 | 0.46 | 0.3% |
  | combat shakuhachi | 11.9 | 0.60 | 8.5% |
  | explore koto | 0.3 | 0.23 | 5.5% |
  | explore shamisen (nagauta) | 3.6 | 0.33 | 4.6% |
  | combat shamisen (tsugaru) | 5.5 | 0.33 | 0.1% |
- **No drones or pads**: no ISON, no CANTUS, no synth pad, no LYRA oboe (Kenne, 2026-11-10: "whiny synth"). Everything sustained is bowed (ARCO) or sung (VOX) and moves bar to bar.
### Expression, stage, voices (2026-12-11)

Kenne: "more diverse expression and emotions", "the traditional instruments more realistic", "more immersive
placement in the sound field". All in `eraClash3dScore.ts` for the adaptive cues (explore, combat, boss):

- **Mood per section** (tender, yearning, fierce, grief) drives the rest.
- **Phrase dynamics**: a breath arc over each 2-bar phrase, high notes lean out, the last note of a phrase is let go.
- **Left hand on the plucked lines** (lead koto, shamisen, biwa) as pitch-bend lanes, the instruments' own
  techniques: oshi-de presses (a semitone or whole tone behind the bridge, held, let go), yuri (slow pressed
  vibrato growing into long notes), suri (slide up into an accent), hiki-iro (the pull down at a phrase end).
  Grief presses deeper and slower; fierce only slides and drops. Shamisen and biwa also get the humanize drift.
- **Bow swells** (CC11) on the string chords: swell to full at 60% of the chord, pull back.
- **Stage**: every voice has a seat (azimuth, distance) in one hall (shared reverb size 0.78): soloists front and
  dry, koto and harp a step back, violins left / celli and basses right, the chords across the back, guitars out
  at the sides, the synth at the very back. Reverb send rises with depth; gains are put back for the distance
  fall-off less a little for depth. The engine's spatial path is amplitude panning + distance, so on stereo the
  depth comes from level and reverb, not HRTF.
- **VOX** (`scripts/games/eraClash3dVoxCalls.ts`, about 2 min): a low men's chorus, basses on D2 and baritones an
  octave up, singing the cue's own themes (Kenne, 2026-12-11: the solo woman and the shouted calls were a weird
  choice; wanted louder, more powerful, low). Explore: the road theme legato on "o/u" in the koto theme and the
  peak (5+5). Combat: the theme chanted marcato on "a/o" with an "h" attack on phrase starts (6+6). Boss: the war
  chant (8+8) plus a hushed lament (4+4). Normalised to -20 dBFS active RMS, written to `<cue>-vox`, mixed at
  `mix.vox` (explore 0.13, combat 1.9, boss 2.0: about 1-2 dB under the band) and put on the adaptive `lead`
  layer. Parts land in both passes of the form (the game loops the second).
- **Guitars** (FULGUR since 12-11: physical strings and pickups into pedals and tube amps simulated from their
  schematics, miked cabs; it replaced LYRA's electric). Presets: combat grunge fuzz wall; boss tight modern rhythm +
  grunge fuzz wall; the post-punk chime line on the chime-jangle combo. Each rhythm part is double-tracked as L/R
  takes (+2.5 / -2 cents, hard sides at 44 degrees, FULGUR's own doubler off), split into palm-muted and open
  tracks (PALM 0.7 / 0), with alternate-picking velocity, raked strums and humanize, plus a bend lane (slide-ins,
  vibrato on long walls, dives at phrase ends).
- **Electric bass** (GRAVIS, 12-11): doubles the ARCO basses' roots wherever they drive, in the drive layer.
  Combat: picked 8ths on a tube-stack bass under the long basses. Boss: a drop-D gallop under the pulsing basses.
  Explore stays acoustic.

- **VOX** is not in `renderGroove` yet (it counts VOX tracks as skipped), so the shrine choir is rendered offline by `scripts/games/eraClash3dVox.ts` on the cue's own timeline and mixed in as a stem. Kenne has not heard this choir yet: if it reads as synthetic, set `SHRINE.mix.vox` to 0 and rebuild (the strings then carry the cue).

## Composer Council

`scripts/games/eraClash3dCouncil.ts` runs the Composer Council's deterministic review on a SongBrief per cue
(seat names only; `inspiredBy` is never printed). The brief compiler has no in-sen or yo, so the briefs say
"D minor" / "D major" as the nearest Western label; the cues themselves are modal. What was taken and what
was declined:

**3d-explore** (brief: 72 bpm, koto / shamisen / shakuhachi / soft taiko / harp / cello)
- Elsbeth Moor: *hint the theme for a long time before stating it.* Taken: the lead (now the lead koto) plays two- and four-note fragments of the road theme in the first two phrases; the full theme comes in phrase 3.
- Tavi Rook: *one signature solo source as the protagonist.* Taken: one lead voice owns the theme (the shakuhachi until 2026-12-10, now the lead koto).
- Severin Kade: *mirror-image ostinati.* Taken: the koto ostinato, then the same figure upside down.
- Aldric Vane, Tavi Rook, Brannoch Hale: *more energy contrast.* Taken: a "koto alone" clearing and a peak with the lead + cello in octaves (14 dB between them, measured).
- Iris Calder: *four colours at most.* Mostly taken: no phrase has more than four melodic voices over the soft drums.
- Declined: Lio Marchetti's major/mixolydian (the chapter is in-sen); brass fanfare (no CORNU).

**3d-combat** (144 bpm, taiko ensemble, strings, shamisen, koto)
- Tavi Rook: *record the rhythm section first, score around it.* Taken: the 3d-ch1 taiko writing (call and response, kizami, ma, oroshi) is the spine; everything else fits its gaps.
- Aldric Vane: *open the theme with a rising fifth, answer stepwise.* Taken: D→A, then A G E♭ D; the same fifth opens the explore theme.
- Brannoch Hale: *one small motif layered louder every pass.* Taken: the D-E♭-D spiccato ostinato under everything, joined by marcato celli, then the full strings.
- Elsbeth Moor, Iris Calder: *a section that really drops.* Taken: the ma breakdown (koto, cello, one lead-koto phrase, single O-Daiko strokes), 10 dB under the battle (measured).
- Declined: choir in an invented language (no words, no pads in this chapter's fights); tritone brass (no CORNU).

**3d-boss** (144 bpm, heavier)
- Aldric Vane: *transform the leitmotif.* Taken: the combat motif augmented on the biwa, then fragmented in the shamisen and biwa.
- Brannoch Hale: *a 16th string ostinato against long low notes.* Taken: 16th spiccato over double-bass quarter pulses.
- Severin Kade: *minimal cells that lock and then break.* Taken: a koto cell in the lament that breaks off two bars into the rise.
- Lio Marchetti: *a gentle motif returning as the saddest moment.* Taken: the explore road theme, augmented, on the lead koto (was the shakuhachi) in the breakdown.
- Declined: Iris Calder's ambient drones (Kenne's no-drone rule).

**3d-shrine** (64 bpm, choir, strings, harp, koto)
- Lio Marchetti: *a small theme introduced small, reprised by the strings at the turn.* Taken: koto theme in phrase 1, solo viola takes it in phrase 3.
- Tavi Rook: *one source in front.* Taken: the koto, with the choir under it.
- Declined: Elsbeth Moor, Tavi Rook, Brannoch Hale, Mortimer Glass and Severin Kade wanted minor/dorian/phrygian instead of major. The cue is in yo, not Western major, and the glade is meant to be warm. Also declined: the calls for 35–50 points of energy contrast, because the glade has to stay still. The cue moves only 4 dB, phrase to phrase.

**3d-narration** (72 bpm, koto + low strings)
- Brannoch Hale: *one small motif repeated.* Taken: a three-note muted-koto cell (D E♭ A).
- Iris Calder: *leave the final chord unresolved.* Taken: each pass ends on C/G, so the loop's return to D is the resolution.
- Declined: every call for contrast or a theme you can hum. A narration bed must not draw the ear.

Tensions the council raised on every cue: "start in the lone-line space and earn the tutti" (Iris Calder vs Aldric Vane). Explore and combat follow it: each starts sparse and reaches its full ensemble only in the second half of the loop.

## Measured (listen-check by numbers)

`python check_cues.py public/games/era-clash/audio <ids>` (decodes the MP3s): sample and 4× true peak,
integrated loudness (ITU-R BS.1770-4 gating) over the file and over the loop, and the seam: RMS in 50 ms
windows on both sides of the jump, compared with the loop's own 95th-percentile window-to-window change.

| cue | integrated (file / loop) | sample peak | clipped samples | seam step (50 ms windows) | loop's own p95 step |
|---|---|---|---|---|---|
| 3d-explore | -15.9 / -15.9 LUFS | -1.3 dBFS | 0 | 1.3 dB | 4.6 dB |
| 3d-combat | -16.2 / -16.0 LUFS | -1.0 dBFS | 0 | 0.6 dB | 6.3 dB |
| 3d-boss | -16.1 / -16.0 LUFS | -0.8 dBFS | 0 | 1.6 dB | 5.8 dB |
| 3d-shrine | -16.0 / -15.7 LUFS | -1.5 dBFS | 0 | 1.0 dB | 2.1 dB |
| 3d-narration | -17.5 / -17.1 LUFS | -1.5 dBFS | 0 | 0.1 dB | 1.5 dB |

Every seam steps less than the music itself does from one 50 ms window to the next. Fixes made while checking:
- The first explore render had the shakuhachi lifting the theme sections ~8 dB; it went down 5 dB (now ~5 dB, mostly the added shamisen and taiko).
- The VOX choir sat 12 dB over the shrine's instruments and buried the koto theme; it now sits ~1.5 dB under them.
- The VOX hum measured ~10 dB under the sung vowels, so the hum is pushed and the first phrase sings "oo".
- The loop's last 100 ms used to be the tail's downbeat and are now the body's own.
- Manifest writes now go through a temp file + rename, because a reader held the file once.

Loudness by section (loop RMS, 4-bar phrases): explore -24 / -22.5 / -17.6 / -18 / -30.9 (koto alone) / -23.9 / -16.9 (peak) / -24.9; combat drops 10 dB in the ma; boss drops 9 dB in the lament.

## Rebuild

1. Bounce the projects with Chora's renderer (Browser pane or any browser):
   `npx vite --config eraclash-score-lab.vite.config.mjs`, then
   `http://127.0.0.1:3243/eraclash-score-lab.html?auto=1&cues=3d-explore,3d-combat,3d-boss,3d-shrine,3d-narration`
   (stems land in `D:/Plajah Runtime/cache/era-clash-audio/bounce`; about 2–6 min per cue).
2. The shrine choir: `node node_modules/tsx/dist/cli.mjs scripts/games/eraClash3dVox.ts` (about 70 s, CPU);
   the explore/combat/boss voices: `node node_modules/tsx/dist/cli.mjs scripts/games/eraClash3dVoxCalls.ts` (about 2 min).
3. Mix, master and cut: `node node_modules/tsx/dist/cli.mjs scripts/games/buildEraClashAudio.ts score3d [cueId ...]`.
   It mixes music + SOMA (+ VOX), shapes the tone, masters to the cue's integrated-loudness target
   (`mix.lufs`, -16 LUFS; the narration bed -17.5) through the 5 ms look-ahead limiter (ceiling -1.9 dBFS),
   cuts intro + the second body as the loop (the loop's last 100 ms are the body's own downbeat, so the jump
   lands inside continuous audio), encodes 32 kHz VBR MP3 and writes the manifest entry.
   For explore, combat and boss also bounce the adaptive layers (`&stems=bed,lead,drive`) and build with
   `score3d 3d-explore 3d-combat 3d-boss --layers`; building those cues without `--layers` drops their layers and phrase
   map from the manifest (music.ts then plays the fixed files only). See `docs/era-clash-3d-live-score-plan.md`.
4. Council notes again: `node node_modules/tsx/dist/cli.mjs scripts/games/eraClash3dCouncil.ts`.

The score is `services/melos/eraClash3dScore.ts` (one Chora GrooveDoc per cue, built like the 3d-ch1 project).
`services/melos/beats/render.ts` gained the orchestral branch (ARCO/CORNU/AULOS): before it, an offline
bounce played those tracks as ONDA.

## Real-time scoring

The plan for a live, phrase-level adaptive score (modelled on how Pulse 8.3 prints phrases ahead) is in
`docs/era-clash-3d-live-score-plan.md`. The fixed cue files above stay as its fallback.
