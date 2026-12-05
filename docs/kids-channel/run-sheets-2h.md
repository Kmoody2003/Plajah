# Two-hour loops for the kids channels: run sheets and what to make (2026-12-04)

Built from [toddler.md](research/toddler.md), [prek.md](research/prek.md) and [kindergarten.md](research/kindergarten.md).
The run sheets, amounts and order are **design judgement**. No study found sets a loop length, segment mix or repeat ratio.
Nothing here has been reviewed by an early-childhood educator or tried with children.

A 2-hour loop is a broadcast schedule, **not a recommended sitting**. Each visit ends with a goodbye and "go play".

## Where we are

| Channel | Have (unique) | A first 2-hour loop wants | About to make |
|---|---|---|---|
| Toddler 8.5 | 10 min (about 6 min a good fit) | 54 min | 48 min |
| Pre-K 8.6 | 21 min | 82 min | 60 min |
| K–2 8.7 | 30 min | 60–70 min | 30–40 min |

About 140–150 new minutes, roughly 35 segments and books at 4 minutes each.

## Toddler: six 20-minute visits, order A B C A B C

| Segment | Min | Versions | Have |
|---|---|---|---|
| Hello song and ritual | 1.5 | 1 | no |
| Words-in-a-routine story | 4 | 3 | no |
| Movement song | 2.5 | 3 | no |
| Picture book | 3.5 | 3 | Beep Block Street (written for 3–5) |
| Play-along: pretend, matching, nature | 3 | 3 | Balloon Colours (colour naming is a low-ranked goal) |
| "Now you try", still screen | 1.5 | 3 | no |
| Feelings or calm song | 2.5 | 3 | no |
| Goodbye and off-ramp | 1.5 | 1 | no |

Themes use the same 4–6 words in the story, song, book and prompt. Every segment gives the adult one thing to say or do.

## Pre-K: four 30-minute half hours

| Segment | Min | Unique min in the loop | Have |
|---|---|---|---|
| Hello and goal preview | 1.5 | 1.5 | no |
| Number, shape or pattern | 4 | 12 | Shape Parade |
| Picture book A | 3.5 | with B | Beep Block Street, Orbit Party |
| Movement song | 2.5 | 5 | no |
| Sounds and letters | 4 | 12 | Same Start |
| Feelings and friendship | 4 | 12 | Kind Words, One Drum |
| Wonder: science, people, places | 3 | 9 | no |
| Picture book B | 3.5 | 21 (six books, A and B) | see above |
| Self-control, making or pretend | 2.5 | 7.5 | no |
| Recap, "go play", goodbye | 1.5 | 1.5 | no |

## K–2: four 30-minute half hours

| Segment | Min | Unique min in the loop | Have |
|---|---|---|---|
| Hello song and goal | 1.5 | with recap, 3.5 | no |
| Sounds and phonics | 5 | 10 | "at" Family (fix first) |
| Movement | 2 | 6–8 with move/breathe | no |
| Maths | 5 | 10 | Painting Day (counting on) |
| Picture book | 6 | 18 | Little Fox, Below the Blue, Golden Thread |
| Move or breathe | 1.5 | in movement | no |
| Feelings (1, 3) or science (2, 4) | 4 | 8 | Spilled Paint |
| Decodable read-along or word song | 3 | 6 | no |
| Recap, off-screen task, goodbye | 2 | with hello | no |

## Fix before adding more

1. **K–2 "at" Family** says letter names ("C, A, T", `services/kids/segments/phonics.ts` line 84). It should blend recorded letter sounds.
2. **Toddler bedtime block:** pediatric advice is no screens for an hour before bed. Make bedtime audio only.
3. **Toddler characters:** drop deliberate mistakes (Mumble) and shape-changing tricks (Dot) for this age.
4. **Picture books:** no taps during the story; give the adult a question per spread.
5. **Standards file:** `data/educationStandards.ts` has no kindergarten maths (4 ELA, 2 science entries only).

## Build order

1. One complete visit per age (about 20, 30 and 30 minutes). Review the look, voice and teaching.
2. Change the channel clock from a 3-hour block to 2 hours (`BLOCK_SECONDS` and line-ups in `services/kids/channel.ts`).
3. Fill the remaining visits.
4. Educator and speech-language review, then a few families.

## Unread primary documents

Michigan's 2022 early childhood standards and the American Academy of Pediatrics' 2026 policy refused fetching.
Read both before claiming alignment or quoting screen-time figures.
