# Kids channels: what is built and what is left (2026-12-03)

Design: [kids-channel-spec.md](kids-channel-spec.md). Sizes are rough: **S** a few hours, **M** a day or two, **L** several days or more.

## Built (uncommitted, lab only)
Run `npx vite --config kids-lab.vite.config.mjs`, then open http://127.0.0.1:3330/. Tests: `npx tsx --test tests/kidsSegment.test.ts`.

| Segment | Age, time of day | Length |
|---|---|---|
| Balloon Colours | Toddler, morning | 3:53 |
| Chora's Shape Parade | Pre-K, morning | 3:45 |
| Tutto's Painting Day (counting on) | K–2, day | 4:00 |
| Goodnight, Garden | Bedtime | about 4:20 |
| Same Start (beginning sounds) | Pre-K, phonics | 3:46 |
| The "at" Family (word family, rhyme) | K–2, phonics | 3:47 |
| Kind Words | Pre-K, courtesy | about 3:50 |
| One Drum, Two Friends | Pre-K, sharing | about 3:50 |
| The Spilled Paint | K–2, solving a conflict | about 3:45 |

- Painted-vinyl puppets for Tutto, Chora and Reello; gouache sets including night; paper grain.
- A segment format with seeded numbers, order and colours; answers by tap or TV remote (left, right, OK), tried with a keyboard, not yet on a TV; prompts for grown-ups.
- "Who's watching?" screen (child, all of us, just watch) and session stats with a grown-up report. In the lab the children are samples and stats stay in the browser tab.
- Original instrumental song tunes with highlighted lyrics; code-made effects.
- Files: `services/kids/`, `components/tv/kids/`, `labs/kids/`.

## Not real yet
| Part | Today |
|---|---|
| Voices | the device's own speech engine, as a placeholder; it differs per device and has not been judged by ear |
| Singing | none; lyrics are shown over an instrumental. Prompts for Suno are in [suno-song-prompts.md](suno-song-prompts.md); syncing is to be built |
| Lip-sync | mouth shapes guessed from the letters, not timed to the voice |
| Writing | all nine scripts were written by hand; no council has reviewed them |
| Phone play | no QR or phone sync |
| Spoken answers | none; remote mic is likely only on Google TV, phone mic elsewhere |
| Channel | not on Live TV; no schedule |
| Safety limits | no parental limit or child check |
| Account stats | not saved to any account (see below) |
| Letter sounds | the phonics segments use whole words only; recorded letter sounds are not made |

## Who is watching, and saving to the account
A TV cannot tell which child is in front of it (no camera), so someone picks. A shared remote cannot show who pressed, so "All of us" is not credited to one child, and "Just watch" keeps nothing.

To save for real: the TV is signed in as the grown-up (existing TV pairing), the picker lists their child profiles, and each segment's minutes, goal and answers are written under the child. The rules already let a guardian write their child's records. **Do not use the current `childActivityLog` / `screenTimeSummary` fields for this:** they sit on `users/{uid}`, which the rules let anyone read. Store them somewhere only the guardians can read first.

## The content gap
A 3-hour pilot per cohort needs about 90 minutes of unique material, aired about twice (an estimate from the spec). At 4 minutes that is about 22 segments per cohort, **about 66 in all**. We have 9. Hand-writing the rest is possible but slow, so the writers' room (work package 3) comes early.

## Work packages, in order
| # | Package | What it covers | Size | Needs |
|---|---|---|---|---|
| 1 | Look and sound sign-off | your notes on art, characters, pacing, tunes | S | your review |
| 2 | Voices | choose synthetic or recorded; one fixed voice per character; render once and cache; timed lip-sync; recorded letter sounds | M, plus recording | decision, voice access |
| 3 | Writers' room | server loop: draft, council findings by line, revise, re-check (2 rounds); add toddler, pre-K, speech and sleep seats to the Education Council; code gates | L | none |
| 4 | Approval desk | read, play, edit, approve or reject a segment; who wrote each line; cloud-saved library | M | 3 |
| 5 | Formats | story, song, movement, science/nature, letters and sounds, feelings, making, quiet time; each a reusable template | L | 1 |
| 6 | Puppet range | side and back poses, walking, holding things, more expressions; close-ups and camera moves | M | 1 |
| 7 | Sets and music | indoor, water, forest, snow, rain sets; fuller arrangements from Session Band; overnight audio | M | 1 |
| 8 | Scheduler | day parts from local time with family wake/bedtime; pilot 3-hour compressed clock; brightness, tempo and shot-length limits | M | some segments |
| 9 | Live TV | register 8.5–8.7, player in `LiveTvPlus`, guide entries, no ads, TV remote and performance on TV hardware | M | 8 |
| 10 | Phone play | QR join, two-way timed events, several phones, nothing personal stored | M | 9 |
| 11 | Child safety | parental limits on this channel, off-ramps, flash and loudness checks, privacy (COPPA) legal review | M | 9, 10 |
| 12 | Content production | about 57 more segments through 3 and 4 | L | 2–5 |
| 13 | Educator review | a qualified early-childhood person reviews the pilot | outside | 12 |
| 14 | More cast | Luma, Moki, Nori, Zippi, Pippa, Bram, Tavi, Fenn rigs; new characters | L | after the pilot |

**Suggested next:** 1, then 2 and 3 in parallel. Everything after depends on how it sounds and how fast good scripts can be produced.

## Decisions needed
1. Voices: synthetic, recorded people, or both.
2. Chora and Reello keep their slanted brows from the character sheets, which can read as stern to small children. Keep, or soften for this channel?
3. Which Tutto take is canon (four exist in Magnific; the puppet follows their shared features).
4. Channel and series names.
5. Who reviews as educator.

## Story time: Living Books on the channel (asked 2026-12-03, not built)
The children's Living Books air as programs that play themselves: each page animates, is read aloud with the words highlighted, then turns.

| Book | Ages | Fits |
|---|---|---|
| Moon Blanket | 2–4 | toddler, bedtime |
| Beep Block Street | 3–5 | toddler, pre-K |
| Orbit Party! | 4–6 | pre-K |
| Little Fox, Big Trees | 5–7 | pre-K, K–2 |
| Below the Blue | 6–8 | K–2 |
| The Golden Thread | 7–9 | older end of K–2 |

**Already there:** page rendering and idle animation (`components/living/TelaLivePage.tsx`), per-page narration and an auto read-aloud setting, the six editions in `data/showcase/living/`.

**To build** (size M):
1. A TV book player that turns the page when the narration ends plus a short pause. Today the reader only turns on a tap; whether a "narration finished" signal exists still needs checking.
2. Auto-play for touch moments: pages built around tap and drag need a scripted "show me" run, or they just wait. Without it they still animate and read.
3. Title and end cards, remote pause/back, and a bed from the channel's music under pages with no score of their own.
4. One chosen narrator voice (same decision as the characters' voices).
5. Bedtime rules: dimmed, slower, no bursts.

## Proof of concept status (2026-12-03, not committed, not shipped)

Built: recorded songs drive lyrics, mouths and dancing (`services/kids/songSync.ts`, `choreo.ts`); instrumental beds under talk;
self-playing Living Books (`components/tv/kids/StoryTime.tsx`); a three-hour loop per age (`services/kids/channel.ts`);
`components/tv/KidsChannelPlayer.tsx` registered as 8.5 to 8.7. Labs: `kids-lab.html`, `kids-channel-lab.html` (port 3330).

Open before the public sees it:
- 11 of 36 song takes saved and timed (Balloon Colours complete, plus the Shape Parade opener). Other songs play the synth tune.
- Child activity history fix is neither committed, deployed nor migrated.
- No parental limit or age gate on these channels. No legal (COPPA) review. Scripts and songs not through the councils or an educator.
- Talking voices are placeholders; book read-aloud uses `/api/aria/speak` or the device voice (cost and consistency not checked).
- Not tried in the full app, a production build, or on TV hardware. Nobody has listened to the audio end to end.
- Below the Blue page 2 text ran off the right edge in the lab (may be lab fonts).
- Chora's resting brows read as cross.
