# Plajah Singer — sung vocals for the channels

Status: demo built 2026-12-04 (Blue Lantern 8.9 ballad with a smoky contralto). Not on air.

## What it is

One singing pipeline shared by every channel that wants a voice:

1. **Lyrics + chords → melody** (`services/singer/lyricSetter.ts`). Lyrics are written with syllable
   breaks (`Mer-cer`), a `'` on the stressed syllable of longer words (`a-'noth-er`) and `~` on a
   word the singer may turn. The setter places stressed syllables on the beat and light ones on the
   swung "and", lands each line on a long guide tone, and sings every A section to the same tune.
   A `SingerStyle` sets range, centre, lay-back, anticipation and blue notes.
2. **Melody → model score** (`services/singer/soulxScore.ts`): segments at breaths, `<SP>` rests,
   note types (2 = word starts, 3 = word carries on).
3. **Score → voice** (`scripts/singer/soulx_sing.py`) with **SoulX-Singer** (Apache-2.0 code and
   weights, commercial use allowed). Zero-shot: it sings in the voice of a 5–15 s prompt clip
   (`scripts/singer/soulx_prompt.py` builds the prompt from a clip plus word timings).
4. **Mix** (`scripts/singer/mix_vocal.py`): high-pass, 3:1 compression, air, short plate, band dips
   2 dB under the voice, −16 LUFS.

Demo: `scripts/singer/jazzVocalDemo.ts` renders the band (lead horn laid out under the voice) and the
vocal score; outputs in `D:/plajah-tmp/singer/demo`.

## Not real time

SoulX-Singer renders ahead; it does not stream. Channels already plan every hour ahead of the clock,
so vocals are rendered when a tune is planned and stored like any other asset, then played in sync.
Live, mic-driven singing (voice conversion) is a separate later piece: Seed-VC is GPL-3.0 and
archived, so it would need its own decision.

## Where it renders

Desktop-first rule: the render is a GPU job (RTX 4070: fp16 model ~3 GB VRAM). Options, to decide:
- render on a Plajah GPU worker ahead of air and store vocals in Storage (`singer/v1/<tune>.flac`),
- or on the Plajah desktop app's native engine for creator tools (Chora Studio).
Never as a long batch on the dev laptop (green-screen rule): one song at a time.

## Voices

Each voice is a prompt clip we own. The smoky contralto prompt comes from an original Suno song made
on the Premier plan for this purpose ("Lantern Low (voice reference)"), vocal stem only. No real
singer's voice is copied without written consent.

## Per channel (next)

- **8.9 Blue Lantern**: ballads and slow standards get a singer on the head (and the last eight of
  the out chorus); the lead horn lays out under her. Needs a lyric bank (original lyrics per tune
  shape) and the vocal render step in the tune planner.
- **Pulse 8.x EDM**: hooks and toplines, `SingerStyle` with straight time, no lay-back, wider range;
  vocal chops can come from the same render.
- **Opus 8.4**: art-song and aria lines need a classical prompt voice (and legato phrasing settings).
- **Kids 8.5–8.7**: bright, clear, slow voices, simple diatonic tunes; lyrics reviewed by a person.

## Direction from Kenne (2026-12-04, after the first demo)

"Great." Not real time: **just in time** is enough. Proposed shape, not built yet:

1. **Songs written ahead, sung just in time.** Tune plans are already deterministic from the clock,
   so a vocal tune's audio can be rendered any time before it airs. A render worker keeps the next
   2–3 hours sung; minimum lead is render time plus upload (about 5–10 min on one GPU). If a vocal
   is late, the tune plays as an instrumental (the horn takes the head), so air never breaks.
2. **Deterministic vocal slots.** The hour planner marks which tunes she sings (for example ballads
   and slow standards, or set "her hours" through the day), decided from the clock like everything else.
3. **Songwriter Council** (new, original personas like the Composer/Producer councils) writes
   lyrics to a brief; the Composer + Producer councils shape melody and arrangement. Text runs on
   the default text lane (Pokee, Gemini fallback): owner-side, not user-facing.
4. **Quality gates before a song is accepted:** meter fits the tune (syllables and stresses per
   line), real rhymes on the rhyme scheme (CMU pronouncing dictionary), no filler or cliché list
   hits, a clear image or story per verse, a hook that returns, no quoting or near-quoting existing
   lyrics, family-safe for daytime. A critic seat scores it; below threshold it goes back for a
   rewrite. A person can approve songs before first air.
5. **One song, many versions.** The same lyrics and tune re-arranged per stop: ballad, swing, bossa,
   big band, bebop with scat, a late-night trio. Each version is a band plan with that song's chart
   forced plus its own vocal render.
6. **Wordless vocals too:** scat ("doo-bah"), humming, "ooh/aah" pads, vocalese lines; the same
   pipeline sings syllables instead of words. Useful for Pulse chops as well.
7. **Her as a character in the Legend of Elohim** who graces the jazz channel through the day:
   name, story and place in the world come from Kenne (no invented canon).

## Known limits

- Output is 24 kHz (fine for a vocal in a mix; the top octave is thin).
- English g2p mispronounces some names and coined words; add a pronunciation map when it matters.
- The melody writer is rule-based; good enough for a demo, wants a listening pass per style.
