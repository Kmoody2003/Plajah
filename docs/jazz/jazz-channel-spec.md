# Blue Lantern — channel 8.9 (working name)

Jazz, blues, New Orleans, swing, big band, Broadway, bebop, cool and smooth on one FAST channel.
Every hour is a night out that travels from 1920 to 1959. The band writes and plays each tune live,
the way Pulse writes its sets and Opus plays its orchestra.

Status: phase 1 built 2026-12-04 (uncommitted). Hidden from the guide (`onAir: false`) until it has
been heard and approved.

## 1. What it should feel like

- You walk into a New Orleans dance hall in 1920. By the end of the hour you are in a late-1950s
  supper club. Each hour is the same trip, with new tunes, new players and new rooms.
- The year on screen goes up as the night goes on: 1921 … 1927 … 1938 … 1946 … 1958.
- The picture changes with the decade: sepia and gold leaf for the 1920s, Art Deco chrome for the
  ballroom years, marquee lights for Broadway, blue smoke for bebop, and pastel neon for the 1950s.
- No commercial breaks. Only Plajah's own spots, between stops (same rule as Pulse;
  no Google ads on FAST).

## 2. The stops in each hour

| Clock     | Stop                        | Years     | Band                                                                   | Feel |
|-----------|-----------------------------|-----------|------------------------------------------------------------------------|------|
| :00–:09   | New Orleans                 | 1920–1925 | cornet, clarinet, trombone, banjo, tuba, piano, drums (blocks + press rolls) | two-beat, collective improvisation, breaks, a ride-out chorus |
| :09–:16   | Classic blues               | 1923–1931 | barrelhouse piano, cornet, clarinet, string bass, brushes               | slow 12-bar, blue notes, call and response |
| :16–:23   | Kansas City                 | 1932–1938 | tenor, trumpet, trombone, piano, guitar, bass, drums                    | shuffle, riffs stacked on riffs, 4-to-the-bar guitar |
| :23–:32   | Big band ballroom           | 1935–1945 | 4 trumpets, 3 trombones, 5 saxes, piano, guitar, bass, drums            | sax soli, brass shout chorus, Charleston backgrounds, a big ending |
| :32–:40   | Broadway                    | 1927–1957 | pit orchestra: strings, horns, reeds, piano, bass, drums                | verse + 32-bar AABA chorus, a key change up for the last A |
| :40–:47   | Bebop                       | 1945–1950 | alto, trumpet, piano, bass, drums                                       | fast, unison head, long eighth-note lines, trading fours |
| :47–:54   | Cool and ballads            | 1949–1958 | harmon trumpet, tenor, baritone, piano, bass, brushes                   | relaxed, open voicings, rubato-free ballads |
| :54–:60   | After hours (smooth)        | late night | velvet alto, piano, bass, soft drums                                   | straight-eighth smooth jazz, long tones |

Between midnight and 6 a.m. (viewer's clock is not used; UTC day plan) the trip slows down: more
ballads, cool and after-hours. "Smooth jazz" is really a later style; it lives only in the
after-hours stop so the 1920→1959 trip stays honest.

## 3. How the music is made (phase 1)

`services/jazz/` writes every tune from a seed:

- **styles.ts** — the eight stops above: tempo range, swing ratio, form, lineup, drum kit,
  comping style, bass style, solo order and the decade/year range.
- **harmony.ts** — chord symbols, voicings (shells, rootless A/B, drop-2 section voicings, stride
  tenths) and progressions: 12-bar blues (basic, jazz blues, minor blues), "rhythm" A sections,
  AABA standards built from ii–V chains, march strains for New Orleans, show-tune ballad forms.
- **composer.ts** — the band:
  - heads written from a motif (chord tones on the strong beats, approach tones, A′ variation),
    blues riffs for Kansas City, unison bebop heads;
  - New Orleans counterpoint: cornet lead, clarinet obbligato above, trombone tailgate below;
  - walking bass, two-beat tuba/bass, stride and Charleston comping, 4-to-the-bar guitar;
  - big-band section writing: 5-part sax soli, brass shout chorus, background riffs behind solos;
  - solos built from guide tones, enclosures and chromatic passing tones, with swing and accents;
  - drums: ride "spang-a-lang", hi-hat on 2 and 4, feathered bass drum, brushes, press rolls,
    woodblock and choke cymbal for the 1920s, bebop bombs, fills into each section.
  - Real time feel: swing ratio per style, the player's pocket (ahead/behind), small timing drift.
- **schedule.ts** — the day plan. Each UTC day is planned from 00:00, tune after tune, so any TV
  can join mid-tune from the clock (same idea as Opus `onAirJoinPoint`). No tune repeats in a day.
- **names.ts** — invented band names, players, rooms and tune titles (no real people or venues,
  same rule as Opus venues).
- **toOpusScore.ts** — turns a tune into an `OpusScore` that the existing Opus stream engine plays.

The sound is the Opus WASM renderer (`plajah_audio.wasm`) with new jazz chairs: LYRA alto, tenor and
baritone sax, open, cup and harmon trumpet, cornet, trombone, clarinet, banjo, archtop guitar,
pizzicato upright bass, sousaphone; CLAVIS jazz grand and barrelhouse upright; SOMA bass drum,
brushed snare and woodblock; METALLON ride, hi-hat and crash. Three new rooms: a New Orleans dance
hall, a ballroom and a Broadway house, plus a small basement club.
Scores set `groove: true`, which turns off the conductor's rubato so the rhythm section locks.

### 3a. Sound pass (2026-12-04)

- **feel.ts**: the drummer's swing follows the tempo (long-short near 2.4:1 slow, about 1.2:1 at
  300 bpm). Soloists' downbeat lag and offbeat placement come from the Weimar Jazz Database by
  era and tempo (for example, swing era at 180 bpm: downbeats 15 ms late, offbeat at 67.5% of
  the beat; New Orleans players sit almost on the beat).
- **harmony.ts `STANDARDS`**: 14 whole 32-bar charts on the harmonic plans of standard song forms
  (chord changes are common property), the bebop "Bird" blues, and tag turnarounds.
- **vocab.ts**: solos built from phrases and cells (arpeggios, bebop scales, scale runs,
  enclosures, guide-tone landings, blues cells, sequences, chromatic passing and approach
  notes). Phrase length, breath, where phrases start and end, held versus short endings, and the
  share of half steps are set from the database's medians per era.
- **heads.ts**: song melodies (colour tones on long notes, A restated, a high point), blues riffs
  with call and response, and composed bebop lines played identically each time round.
- **composer.ts**: stop-time openings, backgrounds behind soloists, a shout-chorus riff, tag endings.

### 3b. Instrument pass (2026-12-04)

- **BANDSTAND** (`rust/plajah-audio/src/bandstand.rs`, param block 3000): a new physical engine
  for the jazz rhythm section. Kit pieces are modal heads and plates with noise for wires,
  rivets and brushes; the note picks the stroke (snare: 59 brush sweep held, 60 brush tap,
  61 cross-stick, 62 stick, 63 press roll held; hi-hat 78 foot, 80 closed, 82 open; ride 70 edge,
  72 bow, 74 bell; crash 64 choke, 66 crash, 68 big; woodblocks 72/76; toms by pitch). The
  upright bass is a plucked waveguide string (finger or slap, a slight pitch bloom, four body
  resonances, gut to steel by era). The vibraphone has its bar overtones, a motor tremolo and a
  damper pedal.
- **LYRA saxophones**: baritone (variant 2) and soprano (variant 3) next to alto and tenor.
- **New chairs**: toms, vibraphone (soloist in cool and after hours), soprano sax (New Orleans),
  electric archtop (soloist in big band and bebop); the baritone chair is now a real baritone.
- **Drummer**: brush sweeps and taps, press rolls in the 1920s, ride bell in the shout and ride-out,
  an open hi-hat in the big-band shout, fills around the toms, cross-stick in the after-hours lounge.
- Levels set by measured stems: drums 5–12 dB under the band, bass 4–9 dB, soloists about 3–4 dB.
  Bass, baritone, soprano and vibraphone are in tune within 5 cents.

### 3c. Recorded drums (2026-12-04)

- The kick, stick snare, side stick, brush taps, toms, ride (bow and bell) and crash play recorded
  takes from MEKA's factory kits: Karoryfer's Big Rusty (house kit) and the Frankensnare 14" brush,
  both CC0 (`services/jazz/kitSamples.ts`). Pads are picked by name; two round robins per layer.
- BANDSTAND still plays what one-shots can't: brush sweeps, press rolls, the hi-hat, the choke
  cymbal, woodblocks, the bass and the vibraphone. A sampled chair runs both engines side by side
  (`services/opus/sampledChairs.ts`); unlisted notes fall through to the physical one.
- The player fetches about 6.7 MB of FLAC once, decodes it at 44.1 kHz (about 35 MB of PCM, copied
  to each render worker) and waits up to 5 s for it before the first tune; if it can't load, the
  physical kit plays everything.
- Each recorded drum is levelled to within 1.5 dB of the physical stroke it replaces. Ride rings fade
  after 2 s and crashes after 3 s, under the next stroke; the kit engine sleeps between strokes, so
  rendering costs the same as before.
- The player's bottom line credits the Weimar Jazz Database (ODbL) and, as a courtesy, Karoryfer.

### 3d. Expression and arrangement (2026-12-04)

- **Horns breathe** (`services/opus/hornExpression.ts`): each held wind or brass note gets its own
  intonation, a scoop from below on some notes, a vibrato that starts late and varies in width
  and speed, a fall or doit on some phrase ends, and a breath shape (swell, sag, taper, slight
  unsteadiness, running short of air late in a long phrase). The renderer drives it every block
  through per-voice pitch bend and the chair's level; the engine's fixed vibrato is turned off on
  these chairs. Each stop has its own habits (`OpusScore.hornFeel`): wide and quick in the 1920s,
  nearly straight in bebop and cool, slow and lush after hours.
- **Dynamics in the lines**: each solo phrase has its own level, lines get louder as they climb
  and into their peak, inner on-beat notes of a run are ghosted; the walking bass leans on 2 and 4
  and now and then lets a note go dead.
- **Arranger textures** (`plan.ts` `SectionTexture`): some tunes open on solo piano, bass and drums,
  or the horn alone; ballads may play the first eight as horn and piano, and close on an
  unaccompanied cadenza; bebop and cool soloists sometimes stroll without the piano; a big band
  may stop dead for a drum break into the shout. Only some tunes thin out, weighted by era.
- The horns' core tone is still LYRA's. The new saxophone engine (in progress) replaces the sax
  chairs when it lands; brass needs an engine of the same depth.

**Data credit (required by the licence).** Timing and phrasing statistics are derived from the
Weimar Jazz Database (WJazzD 2.1), The Jazzomat Research Project, Hochschule für Musik Franz
Liszt Weimar, made available under the Open Database License
(https://opendatacommons.org/licenses/odbl/1.0/); its contents are under the Database Contents
License (https://opendatacommons.org/licenses/dbcl/1.0/). Only summary numbers are used. No
transcribed solo is stored, played or shipped. Any public credits page for the channel should
carry this line.

## 4. On screen (phase 1)

`components/tv/JazzPlayer.tsx`: a drawn Art Deco stage that changes by decade, the year, the stop,
the room, the tune title, the band and who is soloing now. A lower third names the tune and the
band. The lab is `npm run lab:jazz` (port 3341 is taken by Vigor; the jazz lab is 3343).

## 5. Later phases (not built)

1. **Hosts.** Recorded voices like the Opus hosts (needs voice budget approval). Until then, cards.
2. **Public-domain standards.** US compositions published through 1930 are public domain in 2026
   (e.g. "St. Louis Blues", "Tiger Rag", "Basin Street Blues"). The band could play these like Opus
   plays public-domain masterworks, from sourced lead sheets — never typed from memory.
3. **Public-domain recordings.** US sound recordings published before 1926 are public domain in 2026
   (more each January). A real 78 from the archive could sit between the band's tunes. Needs a
   sourcing and rights pass.
4. **A singer.** Vocal choruses for blues, Broadway and ballads need a singing engine; CHORUS is a
   choir, not a soloist.
5. **3D stage.** Opus's stage system with a bandstand, a 1920s dance floor and a ballroom.
6. **Votes.** Thumbs up/down like Pulse taste, leaning the next hour's tempo, style and soloists.

## 6. Open questions for Kenne

1. The name. "Blue Lantern" is a working name.
2. Is the hourly 1920→1959 trip right, or should each hour stay in one decade and the day travel?
3. Should real public-domain recordings be mixed in (phase 5.3)?
4. Hosts: which voices, and how many?
