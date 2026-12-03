# Plajah Kids Channels: spec, revision 1 (2026-12-03)

Working name only: **Kith Playhouse**. Spec, nothing is built.

## 1. What it is
Three channels of children's programming drawn, animated, scored and scheduled in code, starring the Kith. 2D painted look. Shows are hybrid: people write the frame, generators fill it, the councils write and revise dialogue, and a person approves before anything airs. A phone can join by QR to answer along; on a computer the choices appear on the page.

| Proposed channel | Cohort | Ages |
|---|---|---|
| 8.5 | Toddler | 18 to 36 months, made for watching with an adult |
| 8.6 | Pre-K | 3 to 5 |
| 8.7 | K–2 | 5 to 8 |

No programming is aimed under 18 months. No ads of any kind on these channels.

## 2. Pilot
One **3-hour compressed day per cohort** (9 hours of airtime). A pilot clock drives the light, tempo and programming changes as if a full day passed.

| Block | Length | Feel |
|---|---|---|
| Morning center | 45 min | Bright, greeting songs, movement, one lesson |
| Daytime | 60 min | Lessons, stories, making, outdoor "go play" prompts |
| Evening | 40 min | Slower, feelings, family, tidy-up |
| Bedtime | 25 min | Wind-down, one story, lullabies, no interaction |
| Overnight sample | 10 min | Sound only, near-black screen |

The 3 hours are for adults to review. They are not a suggested sitting for a child.

Estimated unique material: about 90 minutes per cohort, aired about twice with variations. Young children benefit from repetition. Formats and art are shared; level, vocabulary and pacing differ. This estimate is untested until the first segment is built.

## 3. The body-clock design
In the real service the schedule follows **the device's local time**, shifted by the family's wake and bedtime. Because the picture is code, every home gets its own correct day.

| Control | Morning | Day | Evening | Bedtime | Overnight |
|---|---|---|---|---|---|
| Brightness | full | full | reduced | very low | black |
| Colour | fresh, cool | full | warm | amber, deep | none |
| Shortest shot | 4 s | 4 s | 6 s | 12 s | none |
| Music | up to 110 bpm | varied | 70 to 90 | 60 to 70 | slow, quiet, sleep timer |
| Phone interaction | yes | yes | light | off | off |

These numbers are design choices to tune, not research findings.

What the research does say:
- In 36 children aged 3 to 4.9, even dim evening light (5 to 40 lux) suppressed melatonin strongly ([Hartstein et al. 2022](https://pubmed.ncbi.nlm.nih.gov/34997782/)). It tested light, not television. A dim, warm picture is gentler but is not "safe for sleep".
- The [American Academy of Pediatrics 2026 policy](https://publications.aap.org/pediatrics/article/157/2/e2025075320/206129/Digital-Ecosystems-Children-and-Adolescents-Policy) puts sleep, play and reading first and content quality ahead of a single limit; for ages 2 to 5 it mentions under an hour a day as a rough figure. Read from search summaries; read the full text before any public claim.

So:
- Bedtime ends by saying goodnight and suggesting the TV goes off.
- Overnight is **audio**: offer "play on a speaker", turn the screen off where the platform allows, always run a sleep timer.
- The channel runs around the clock; a child's session does not. Sessions end with an off-ramp and respect parental controls. Today Live TV counts as "videos" (45 minutes by default) and `LiveTvPlus` has no child checks of its own, so that has to be wired.
- Never claim it improves sleep or learning without testing.

## 4. Cast
| Kith | Job on the channel | Rig today |
|---|---|---|
| Chora | music, beat | 2D puppet |
| Reello | stories, looking closely | 2D puppet |
| Luma (moon) | bedtime host | still art |
| Moki (forest) | nature, animals | still art |
| Nori (tide) | water, science, calm breathing | still art |
| Zippi | movement breaks | still art |
| Pippa | songs and celebrating | still art |
| Bram | big feelings, patience | still art |
| Tavi | building, counting, shapes | still art |
| Fenn (snow) | seasons, quiet time | still art |

New characters (placeholder names): **Dot**, a painted dot that turns into shapes, letters and numbers (toddlers); **Juniper**, a grown-up neighbour who models how to ask and listen; **Mumble**, a small creature who gets things wrong so children can correct them.

Decide first: the 2D puppets are named Lorik and Lumi in code, while the public names are Chora and Reello.

## 5. Writing: hybrid and agentic
```
Show bible (human)
  → episode skeleton: beats, timing, learning goal (human templates)
  → procedural fill: numbers, letters, items, answers (seeded generators)
  → writer agent drafts the lines
  → council review: findings tied to line numbers, with severity
  → reviser rewrites → council re-checks (2 rounds at most)
  → code gates: answers correct, reading level, length, banned content, flash and loudness limits
  → dry-run render: timing, lip-sync, contact sheet of frames
  → human approval
  → approved library → scheduler
```
Rules:
- **Nothing generated live reaches a child.** At air time the procedure only chooses among approved parts.
- Code checks whether answers are right. A model never decides that.
- Unresolved findings after two rounds send the script to a person.
- Every line records who wrote it: person, generator or model.

### Councils
| Seat | Uses | Gap |
|---|---|---|
| Writers' room (new): head writer, comedy, songwriter, continuity | draft and revise | does not exist |
| Education Council | learning review | covers worksheets from K up; fixes are 9 fixed transforms; needs toddler and pre-K seats, speech-language and sleep seats, and script review |
| Children's-book composer council | age-band music check and fix | its deliberation text is templated |
| Art Directors | look bible | gives direction, edits nothing |
| Motion Council | staging and dance | no revise loop |

The loop itself is new work. Copy the validate-then-repair turn in `services/shaders/looksCouncil.ts` and the checkpointed pipeline in `worker/story/pipeline.ts`. Text runs on the Pokee-first lane.

The council seats are AI personas. Before real children watch, a qualified early-childhood educator should review the pilot.

## 6. All in code: what holds and what does not
| Part | In code? | Plan |
|---|---|---|
| Painted backgrounds | yes | Canvas/WebGL gouache and watercolour brushes, paper grain |
| Characters, animation | yes | `kaijuPose` rig and sprite baking; build 8 rigs |
| Lip-sync | yes | mouth shapes from word timings; new work |
| Instrumental music, effects | yes | Session Band and living-audio engines; children's tunes must be written |
| Games, schedule, sync | yes | below |
| Character speech | partly | synthetic voices rendered once, reviewed, cached |
| Letter sounds | no | record a person saying each English sound; synthetic voices handle isolated sounds badly |
| Singing | no | nothing here sings lyrics; record singers, with code backing |

Recorded voice is the honest exception. Fix `data/kidsLibrary.ts` sounds spelled "buh/kuh" before voicing.

## 7. Second screen
- QR on the TV; an adult scans; no account, no name, no typing, no camera or microphone.
- Large tap targets, 2 or 3 choices. Wrong answers get a kind retry. No scores or rankings.
- The show waits a few seconds, then carries on. It always works with no phone.
- Toddler channel: the phone shows prompts for the **adult** ("ask them to point to the red one").
- Computer: the same choices overlaid on the player.
- Build from the Endless Hour companion, which is one-way, single-slot and polled. This needs two-way, several devices, timed events.
- Session data expires with the session. The amended COPPA rule's compliance date was April 22, 2026; get a legal review of this flow before release.

## 8. Plumbing
- Register 8.5 to 8.7 in `services/fast/channelNumbers.ts`; lazy player in `components/LiveTvPlus.tsx`, following `PulsePlayer`.
- Scheduler copies the date-and-slot seeding of `services/fast/generativeChannel.ts`.
- New: `services/kids/` (schedule, script schema, writers' room), `components/tv/kids/` (renderer, puppets).
- Curriculum: `services/yearCurriculum` skill generators and `data/yearCurriculum` units cover K up. Pre-K is thin and no toddler curriculum was found; both must be authored.
- Never run alongside the music channels' audio.

## 9. Build order
0. **One golden segment**, 4 minutes, K–2: painted set, two Kith talking, one counting game on a phone, one song, written through the full council loop. Judge look, voice and writing here before scaling.
1. Renderer, rigs, lip-sync.
2. Script schema, orchestrator, approval screen.
3. Phone sync.
4. K–2 3-hour pilot.
5. Pre-K, then Toddler.

K–2 goes first because the curriculum generators already exist.

## 10. Open decisions
1. Channel and series names.
2. Lorik/Lumi or Chora/Reello.
3. Voices: synthetic, recorded people, or both. ElevenLabs was blocked on an unpaid invoice when last noted.
4. Pilot shape: 3 hours per cohort (assumed here) or one 3-hour block split three ways.
5. Who is the human educator reviewer.
