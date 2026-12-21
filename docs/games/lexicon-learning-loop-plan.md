# Lexicon: The Unwriting — the learning loop

Plan and phase-1 build record, 2026-12-21. Companion to `docs/games/lexicon-assessment-2026-12-21.html`,
`docs/lexicon-direction.md` and `docs/lexicon-visual-identity.md`.

**The goal.** Lexicon should be one of the richest learning systems anywhere, in edtech or in games. The
learning must stay *inside* the rescue mechanic and the world. No worksheet gets bolted on. Every strike,
rescue, gate and song is a learning event that the game understands, remembers and builds on.

**Where it starts (from the assessment).** It has 46 hard-coded words in 3 tiers. Its challenges are random
within a tier, picked by enemy type, so nothing knows what a child has learned. Its only memory is
"which words are saved". There is no read-aloud and no teacher or parent view, and saves stay on the device.

---

## 1. Principles

1. **The verb is the lesson.** A skill only enters Lexicon if it can live in a game verb: striking and
   rescuing, weighing at a gate, singing on the Lyre, lassoing a wild letter, or a physics puzzle. If it
   can only be a quiz, it waits until we have a verb for it.
2. **Every answer is evidence.** Each attempt updates a per-skill belief. Wrong answers are worth more
   than right ones, because the wrong choice tells us *which* misunderstanding the child has.
3. **The game chooses; the child plays.** The scheduler picks the next challenge from the mastery state.
   The child never sees a "lesson select" screen. Difficulty settings (Explorer, Scribe, Scholar) set
   where we *start*, not a ceiling.
4. **Help teaches and then steps back.** Hints are worked examples that fade as mastery rises.
   Feedback on a wrong answer names the specific slip, never just "wrong".
5. **Kids' data is precious.** Data is first-party only. It never goes to ads or third parties, and
   we keep the minimum. A guest's data stays on the device, and the game says so. A signed-in learner's
   data syncs through Plajah's own game-save store.
6. **Original content.** The words, sentences, lore, misconception catalogue and feedback text are
   written for Plajah. Standards codes are cited only as alignment references.

---

## 2. The skill graph

A skill is the smallest thing we can teach, check and diagnose separately. Each node has:

| field | meaning |
|---|---|
| `id` | stable key, e.g. `morph.prefix.un` |
| `strand` | `phonics`, `spelling`, `morphology`, `vocabulary`, `comprehension`, `number`, `operations`, `algebra`, `integration` |
| `grade` | typical US grade where it is taught (K = 0) |
| `standards` | alignment codes: CCSS (ELA `RF`, `L`, `RL/RI`; Math `OA`, `NBT`, `EE`), plus UK National Curriculum / Cambridge refs where clean |
| `prereqs` | skill ids that should be secure first (DAG, validated by tests) |
| `targets` | misconception tags this skill's practice is designed to repair |
| `verbs` | where it can appear in play: `rescue.word`, `rescue.math`, `rescue.weight`, `gate`, `lyre`, `lasso`, `puzzle` |
| `bkt` | optional overrides for the mastery-model parameters |

### 2.1 Strands and the phase-1 nodes

**Words.**

| id | skill | grade | alignment |
|---|---|---|---|
| `phon.short_vowel` | short vowel in a closed syllable (missing vowel) | 1 | RF.1.3b |
| `spell.vowel_team` | vowel teams: ai, ow, ea, ee, oa | 2 | RF.2.3b |
| `spell.whole_word` | spell a known word (missing letter, any position) | 2 | L.2.2d |
| `spell.double_final` | doubling before -ed / -ing (MEND→MENDED, STOP→STOPPED) | 3 | L.3.2f |
| `morph.suffix` | inflectional suffixes -s, -ed, -ing, -er | 2 | RF.2.3d, L.2.4c |
| `morph.prefix` | un-, re-, pre-, dis- change meaning | 3 | RF.3.3a, L.3.4b |
| `vocab.meaning` | definition to word (the Lexicon bank) | 2–5 | L.3.4, L.4.4 |
| `vocab.antonym` | opposites | 3 | L.4.5c |
| `vocab.context` | a word from context clues in a sentence | 3 | L.3.4a, L.4.4a |
| `comp.inference` *(phase 2)* | what a villager's line implies | 3–5 | RL.3.1, RL.4.1 |
| `comp.main_idea` *(phase 2)* | the point of a recovered scroll | 3–5 | RI.3.2, RI.4.2 |

**Number and operations, up through algebra.**

| id | skill | grade | alignment |
|---|---|---|---|
| `math.add20` | add within 20 | 1 | 1.OA.6 |
| `math.sub20` | subtract within 20 | 1 | 1.OA.6 |
| `math.missing_addend` | `7 + ? = 15` | 1 | 1.OA.8 |
| `math.addsub100` | add and subtract within 100 | 2 | 2.NBT.5 |
| `math.mult` | multiply within 100 | 3 | 3.OA.7 |
| `math.div` | divide within 100 | 3 | 3.OA.7 |
| `math.missing_factor` | `6 × ? = 42` | 3 | 3.OA.4 |
| `math.order_ops` | order of operations | 5 | 5.OA.1 |
| `alg.eval` | evaluate `3n + 2` when n = 4 | 6 | 6.EE.2c |
| `alg.one_step` | `n + 9 = 23`, `4n = 36` | 6 | 6.EE.7 |
| `alg.two_step` | `3n + 5 = 26` | 7 | 7.EE.4a |
| `alg.linear` *(phase 2)* | slope as gear ratio, pendulum and lever puzzles | 8 | 8.EE.5, 8.F.4 |

**Integration (word and math together, the Lexicon signature).**

| id | skill | grade | alignment |
|---|---|---|---|
| `wv.sum` | a word's weight from written-out letter values (multi-addend sum) | 2 | 2.NBT.6 |
| `wv.compare` | which word weighs more (compare sums) | 2 | 2.NBT.4 |
| `wv.target` *(already the Cipher Gate)* | pick words that reach a target sum | 3 | 3.OA.8 |

Phase 1 ships the 23 nodes above that have no *(phase 2)* mark, each with a generator. The graph is data
(`games/lexicon/src/learning/skills.ts`), so phase 2 can move it into the Game Project and let teachers
and creators extend it in Game Studio.

### 2.2 How big the graph needs to grow

For Q2 2027 the target is ~120 nodes across K–8. They come from the year-curriculum engine
(`services/yearCurriculum`, ~90 math and ~45 ELA skill generators already exist) and from about 600 words
in three age bands. The word lists are generated per band from the year curriculum, then reviewed by the
Education Council. Each word carries its morphology (root, prefix, suffix), part of speech, a kid-safe
definition written for Plajah, an antonym where there is one, and a sentence from Lexicon's world.

---

## 3. The mastery model

**Per skill: Bayesian Knowledge Tracing with forgetting.**

Each skill keeps `pKnown`, the probability the learner has it. After each attempt:

```
P(L | correct) = pK(1-S) / (pK(1-S) + (1-pK)G)
P(L | wrong)   = pK·S    / (pK·S    + (1-pK)(1-G))
pK' = P(L|obs) + (1 - P(L|obs))·T
```

with `T` learn rate, `S` slip, `G` guess. Defaults: T = 0.15, S = 0.10, and G = 0.25 for four choices.
G is lowered when the distractors are diagnostic: each well-built wrong answer pulls a child with
that misconception toward it, so guessing right is harder than 1 in 4. Skills can override the defaults.

Three things on top of plain BKT:

1. **Forgetting.** Each skill has a *memory half-life* `h` in days. Retention is estimated as
   `r = 2^(-Δt/h)`, and the effective `pKnown` used for scheduling is `pK·r + prior·(1-r)`. A correct
   retrieval after a gap multiplies `h` (more when the gap was longer and recall was harder). A wrong one
   shrinks it. This is spaced-retrieval maths in the spirit of half-life regression, written fresh for
   Lexicon.
2. **Fluency.** Response time is stored. A correct answer slower than the skill's fluency target counts
   as a slightly weaker success: `h` grows less, and the result is shown separately as "accurate, still
   effortful". Time-outs count as wrong, with tag `timeout`, but are not used to diagnose misconceptions.
3. **Prerequisite evidence.** A secure answer on a harder skill nudges its prerequisites up a little.
   A run of errors whose misconception lives in a prerequisite flags that prerequisite for review.

**States the learner and adults see** (no percentages for children):
`new → practising → secure (pK ≥ 0.85) → mastered (pK ≥ 0.95 and h ≥ 7 days)`.
A mastered skill that comes due again is *reviewing*, not lost.

**Placement.** The difficulty choice sets the priors. Explorer (ages 7–10) starts K–3 skills at 0.25 and
higher grades near 0. Scribe starts grades ≤ 3 at 0.5 and 4–5 at 0.2. Scholar starts ≤ 5 at 0.6 and 6–8
at 0.2. The first ten rescues work as an invisible placement probe, because the scheduler favours
high-information items (pK near 0.5).

---

## 4. Choosing the next challenge (the scheduler)

The game asks: *"An Unwritten of kind K just fell in context C. Which skill?"* Context limits the
candidates by verb: Hushlings and Lurkers → word skills; Numerals and Golems → math skills; Glyphmaws
and the Cavern Beast → integration skills; gates and the Lyre → their own skill sets. Among the
unlocked candidates (all prerequisites at least *practising* with pK ≥ 0.6), each gets a score:

| term | why |
|---|---|
| **Due review** (high weight) | a secure or mastered skill whose retention has fallen below 0.85: spaced retrieval at the moment of forgetting |
| **Desirable difficulty** | prefer pK close to 0.65, so the child succeeds about 70–80% of the time on new learning |
| **Misconception repair** | a tag seen 2+ times in the last 20 attempts boosts skills whose `targets` include it |
| **Interleaving** | a penalty for the skill just used, a smaller one for the one before; a small bonus for switching strand within the context |
| **Story need** | words the player still needs for villagers or gates are preferred as *content* inside the chosen skill (the existing `neededWords()`) |
| **Frustration guard** | after 2 misses in a row, the next pick in the context comes from a secure skill, to win back momentum; this does not count as review |

Picking is deterministic given an RNG, so it is testable. Ties are broken by the RNG.

---

## 5. Error-pattern diagnosis (misconception tags)

Every generated distractor carries a tag that names the slip which produces it. Examples:

| tag | produced by | feedback the child sees |
|---|---|---|
| `math.add_for_sub` | `15 − 7` offers 22 | "That's 15 **plus** 7. Taking away makes it smaller." |
| `math.off_by_one` | ±1 of the answer | "So close: count the last step again." |
| `math.missing_add_inverse` | `7 + ? = 15` offers 22 | "The missing part plus 7 must make 15. What do you add to 7 to reach 15?" |
| `math.mult_as_add` | `6 × 4` offers 10 | "That's 6 + 4. Times means 4 groups of 6." |
| `math.left_to_right` | `3 + 4 × 2` offers 14 | "Multiply first, then add." |
| `alg.inverse_skipped` | `n + 9 = 23` offers 32 | "To undo +9, take 9 away from both sides." |
| `alg.two_step_order` | `3n + 5 = 26` offers the value from dividing first | "Undo the +5 first, then the ×3." |
| `spell.vowel_swap` | the wrong short vowel | "Say it slowly: m-**e**-nd. Which vowel do you hear?" |
| `spell.team_split` | half a vowel team | "Two letters, one sound: *ai* as in RAIN." |
| `spell.no_double` | MENDED vs STOPED | "One vowel, one consonant at the end? Double it: STOP**P**ED." |
| `morph.prefix_meaning` | un- read as "again" | "*un-* means *not* or *undo*. *re-* means *again*." |
| `vocab.near_meaning` | a related but wrong word | "Close in meaning; read the clue's last words again." |
| `wv.letter_value` | ±1 letter slip in a word weight | "Check one letter: is it the right number?" |

The tracker keeps tag counts per skill and a rolling list of recent tags. That gives the scheduler a
repair signal (section 4), it drives the feedback line on a miss, and it puts the adult view in plain
language ("often adds when the sign says take away").

---

## 6. Adaptivity inside the game's verbs

There is no new screen. The same rescue card, timer, choices and payoff carry it all:

* **Rescues** take their skill from the scheduler. The challenge's *content* still comes from the story
  (needed words first), so learning and progress stay the same act.
* **The timer** scales with fluency. A practising skill gets the generous timer. A secure skill gets the
  standard one. Review of a mastered skill gets a "quick recall" timer with a bonus spark. Explorer never
  loses to the clock: a time-out is a soft miss that repeats the item with a hint.
* **Gates** (phase 2) use `wv.target`, with the target set by mastery: two words for practising, three
  for secure.
* **The Lyre** (phase 2): spelling a song from memory is a retrieval event for `spell.whole_word`. A
  misspelled song plays out of tune and the wrong letters glow, which is diagnosis through sound.
* **Lasso** (phase 2): wild letters to lasso are picked to complete words under `spell.*` and `morph.*`
  that need practice.
* **Physics puzzles** (phase 2): gear ratios, levers and the pendulum map to `math.mult`, `math.div`,
  `alg.one_step` and `alg.linear`. Their numbers are drawn so they sit at the learner's frontier.

---

## 7. Hints that teach: worked examples that fade

Each generator returns a **worked example** (ordered steps) and a **nudge** for its item. The hint level
comes from mastery:

| pK | what the card shows before answering |
|---|---|
| < 0.3 | the full worked example of a *sibling* problem, then the real one ("Watch: 6 + 9 → 6 + 4 = 10, 10 + 5 = 15. Now you: 7 + 8") |
| 0.3 – 0.6 | the first-step nudge ("Make a ten first: what goes with 7 to make 10?") |
| 0.6 – 0.85 | a nudge on request (Y / H; phase 2, nothing shown in phase 1) |
| ≥ 0.85 | nothing; review must be retrieval |

After a miss: the misconception feedback line, the correct answer with its worked steps, and then the
same skill again soon with new numbers (not the same item). Hints and worked steps go through read-aloud
(section 9).

Phase 1 ships the worked steps, the nudge and the feedback on every generated item. The rescue card
shows the fading first-step hint and the misconception feedback after a miss.

---

## 8. Teacher and parent view: evidence of growth

Phase 2 builds a Plajah page that reads the same learner document the game writes:

* **Skill map**: the graph laid out by strand and grade. Nodes are coloured by state (new, practising,
  secure, mastered, reviewing). Each node opens its standards, recent attempts and misconceptions.
* **Growth over time**: skills secured per week, retention held (mastered skills still recalled at
  review), and fluency trend. Evidence, not screen time.
* **"What we noticed"**: the top 3 misconceptions in plain language, each with a suggested off-screen
  activity (written by the Education Council).
* **Assign a focus**: a teacher or parent can pin a strand or skill set. The scheduler then adds a
  "focus" weight, but never unlocks skills whose prerequisites are not secure.
* **Class view**: a skills-by-students heatmap for a class roster (Teacher Tools classes), with small
  groups suggested by shared misconceptions.
* **Export**: a standards report per child as PDF/CSV, for school records and IEP progress
  (the learning-support layer's `goals` can link to skill ids).

Phase 1 already exposes `learningSummary()`, the data shape this view needs, and it is tested.

---

## 9. Accessibility

Lexicon is a reading game, so the children who find reading hardest must be served best.

* **Read-aloud everywhere**: prompt, choices, hints and feedback. Phonics lines follow the voice method
  that passed review: letter name in quotes plus a sound tied to a word, never a lone letter. Use
  Plajah Voice first and browser TTS as the fallback.
* **Dyslexia-friendly type**: an option for a dyslexia-friendly typeface, larger letter spacing and line
  height, no all-caps on long text (the bank is upper-case today; the card offers sentence case),
  cream paper background, and a reading ruler on verse prompts.
* **Pacing**: an untimed mode (on by default for Explorer). Reduce-motion skips the slow-mo zoom and the
  erasure shake. Pause any challenge at any time.
* **Input**: 1–4 keys, D-pad, mouse and touch work now. Add switch access (single-button scan) and
  voice answers (phase 3, local ASR).
* **Contrast and size**: text scale 100–200%, and a high-contrast card theme.
* **Learning-support layer**: if a learner has a support plan, its switches (read-aloud, extended time,
  breaks) apply automatically.

---

## 10. Privacy for children

* **COPPA (and the 2025 amendments), FERPA for school use, UK Children's Code / GDPR-K.** Under-13 learner
  data is collected only with verifiable parental consent or school authorization. It is used only to
  teach and report to that child's adults. No ads, no sale, no profiling for any other purpose.
* **Data minimisation.** The learner document holds skill states, attempt outcomes, misconception tags and
  timings. It holds no free text, no voice audio (voice answers are transcribed locally and discarded),
  no location and no device fingerprint. The recent-attempt log is capped (200 entries). Older evidence
  is folded into the per-skill state.
* **First-party only.** Storage is Plajah's own `gameSaves` document in the plajah-ops database. It is
  written through the existing host bridge, under the key `learning`. The game never talks to a
  third-party analytics service. Telemetry stays the anonymous install-id kind and is off for under-13s
  unless a school enables it.
* **Guests stay on device**, and the card says so: "Playing as a guest: your progress stays on this device."
* **Deletion and export.** A parent or teacher can export or delete the learning record. Delete clears
  both the cloud key and the local cache.
* **Retention.** Learning records expire after 2 years without play (school agreements may set shorter).

---

## 11. Against the best in the industry

| | What they do brilliantly | What Lexicon takes | Where Lexicon goes further |
|---|---|---|---|
| **Duolingo** | Spaced repetition driven by a forgetting model; streaks and habit loops; huge A/B testing culture | Per-skill half-life forgetting, short frequent retrieval | Practice is *diegetic*: retrieval happens in combat and song, not in a lesson tree. Wrong answers are diagnosed, not just re-queued. Morphology is a first-class strand. |
| **Khan Academy / Khanmigo** | A mastery ladder with clear states; standards-mapped content; a Socratic AI tutor | Clear mastery states; standards alignment; worked examples | Faded worked examples are built into every generated item and are deterministic and safe for kids without an LLM in the loop. A tutor voice (phase 3) speaks *as a villager*, grounded only in the item's own steps. |
| **DragonBox** | Algebra learned through play before symbols appear; the rules *are* the game | "The verb is the lesson"; concrete → symbolic | It spans words and maths in one world, with a learner model under it. DragonBox teaches one domain beautifully but does not track and schedule across skills. |
| **Prodigy** | An RPG that kids love; curriculum alignment; strong free teacher tools | A teacher dashboard and assignments; a free core | Learning is the *rescue*, not a quiz gate before an attack. Misconception-level reporting rather than right/wrong counts. No pay-to-win and no membership pressure on kids. |
| **ALEKS (knowledge-space theory)** | A precise "ready to learn" frontier over a prerequisite graph | The prerequisite-gated frontier | The same frontier inside an adventure, with forgetting and misconceptions layered in. |

**What no one else combines:** (1) a word *and* maths knowledge graph from phonics to two-step algebra,
plus the integration skills between them (word weights); (2) BKT with forgetting, fluency and
misconception diagnosis feeding one scheduler; (3) all of it expressed through an action-adventure's
existing verbs; (4) a children's-privacy posture that is first-party by design.

---

## 12. Build phases

**Phase 1 (this change, built 2026-12-21)**

* `playkit/learning/skillGraph.ts`: skill node types, DAG validation, unlock and frontier helpers.
* `playkit/learning/mastery.ts`: BKT with forgetting, fluency, misconception counts, state labels,
  merge for multi-device sync, and summary for the adult view.
* `playkit/learning/scheduler.ts`: scoring scheduler (review, desirable difficulty, misconception repair,
  interleaving, frustration guard), deterministic with an RNG.
* `games/lexicon/src/learning/skills.ts`: the 24-node Lexicon skill graph with standards.
* `games/lexicon/src/learning/generators.ts`: one generator per skill. Each returns a 4-choice
  challenge, misconception tags per distractor, worked steps, a nudge and feedback lines.
* `games/lexicon/src/learning/loop.ts`: the Lexicon learning loop (context → skill → challenge → record
  → persist).
* `games/lexicon/src/learning/cloud.ts`: local cache plus Plajah cloud save under the `learning` key, with
  merge-on-conflict.
* `main.ts` hook: rescues ask the loop for their challenge and record the answer. The card shows the
  fading hint and misconception feedback. `__lex.learning` is exposed for debug.
* Tests: `tests/lexiconLearning.test.ts` (21 tests, including a simulated learner who climbs from adding
  within 20 to two-step equations over a few in-game days). Run:
  `node node_modules/tsx/dist/cli.mjs --test tests/lexiconLearning.test.ts`.
* Also fixed: a boot crash in `main.ts` (`post` read before its `let`, from 3eec867b7) that stopped Lexicon from
  starting in dev.

**Phase-1 limits, stated honestly:** only rescues use the loop (gates, Lyre, lasso and Academia puzzle
quizzes are still classic). The timer is scaled but Explorer is not yet untimed. The worked steps show as
on-screen text, with no read-aloud yet. The Chora lyric ciphers no longer appear in rescues, because they
were not skill-tagged; they should come back as `vocab.context` items. The cloud path uses the existing
`plajah.save.*` bridge. It was checked by tests and code review, but not yet in the Plajah frame with a
signed-in account on two devices. The published play bundle (`public/games/lexicon/play`) has not been
rebuilt.

**Phase 2 (Jan–Feb 2027)**: teacher/parent view; read-aloud and dyslexia type on the card; gates, Lyre
and lasso as learning verbs; word bank to ~600 words in project data from the year curriculum; the two
comprehension nodes (villager dialogue and recovered scrolls); evidence export.

**Phase 3 (Mar–May 2027)**: class heatmaps and groups; learning-support plan integration; a villager-voiced
tutor grounded in worked steps; voice answers with local ASR; parameter fitting of BKT and half-life
values from pilot-class data (first-party, consented); a check that the item bank is unbiased by
dialect and reading level.

**Measuring that it works**: pre/post probes built from the same generators (held-out items), retention
at 7 and 30 days, and time-to-secure per skill, compared across pilot classes. Report it honestly in the
open-development changelog.
