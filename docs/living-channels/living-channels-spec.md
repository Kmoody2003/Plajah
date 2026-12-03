# Living Channels: light interactivity for Plajah's procedural channels

**Status:** spec only. Nothing described as new is built. Revision 2, 2026-12-03, branch `feat/apex-elohim`.
**Working name:** "Living Channels". Not decided.
**One line:** The channels we already generate (8.1, 8.3, 8.4) get simple things to do, such as polls and
true-or-false cards, and each viewer gets something back that is theirs alone.

**Direction (Kenne, 2026-12-03):** build on the procedural channels already started. Interactivity is
light, not game-heavy, but unique for each user. Revision 1's pilot world, seats and always-on world
server are set aside (§11).

---

## 1. Principles

1. **Watching is complete on its own.** No sign-in, no input, nothing lost by ignoring a card.
2. **One tap.** Every interaction is a single choice by TV remote, touch or phone.
3. **Something of your own comes back.** An answer changes *your* screen or leaves *you* a keepsake.
4. **Same clock for everyone.** Cards appear at the same moment on every screen.
5. **The channel never waits for the server.** If polls fail, the channel plays as it does today.
6. **Calm.** Cards follow the Live TV+ calm rules: fade in, one accent, no blinking, no countdown alarm.

## 2. What we start from

| Piece | Exists | Used for |
|---|---|---|
| Clock-driven programmes | `services/fast/generativeChannel.ts`, `pulseBroadcast.ts`, `services/opus/schedule.ts` | When a card appears and which one |
| Per-device signature | `services/fast/deviceSignature.ts` | Making each screen's result its own |
| Private moments | `services/fast/sola.ts` (8.1), `services/pulse/uniqueMoment.ts` (8.3) | The "yours alone" reward |
| Phone second screen | `endlessHourCompanion.ts`, `/api/endless-hour/companion/*` (8.1 only) | Answering from the couch |
| Live polls | `routes/fastVote.ts`, `services/livePollsClient.ts`, `components/tv/PollSpot.tsx` | Shared polls and percentages |
| Programme notes | `services/opus/conservatoryNotes.ts` and its data files | Source of quiz facts |

**New:** an in-programme card, a card schedule, a question bank, channel polls opened by the server (today's
card sits inside ad breaks, which these channels don't use), a personal keepsake shelf, and one shared
phone-pairing service.

## 3. The card types

| Card | What the viewer does | Shared? | Needs a server? |
|---|---|---|---|
| **True or false** | Taps one; sees the answer and a one-line "why" | Same card for everyone | No. Optional "62 % got it" does |
| **Poll** | Picks from 2–4 choices; sees percentages | Yes | Yes |
| **Your choice** | Picks something that changes only this screen | No | No |
| **Moment** | One button, such as "Play my moment" | Offered to all, result is personal | No |

No free text, no chat, no points race, no timers that punish.

## 4. "Unique for you"

- **Your screen answers.** After a card, this screen does something shaped by the device seed and the
  answer: a colour wash, a short solo, a different painting. Two people giving the same answer still get
  different results.
- **Keepsakes.** A moment can be saved as a small record: channel, date, seed and the choice. Where the
  engine can rebuild it exactly, it can be replayed; where it can't (a one-off built from fresh
  randomness), save a still image and the title only, and say so. Saved items sync to the account.
- **No scores to farm.** A private count such as "7 answered tonight" is fine. No leaderboard, no streaks,
  no gamer score.

The device signature never leaves the device. A keepsake stores its own seed, made for that purpose.

## 5. Channel by channel

### 8.1 The Endless Hour: choices, no quizzes
A quiz would break the point of the channel.
- **Your choice**, rarely (at most one every 15 minutes, never during guided breathing): "Water or woods?",
  "Strings or harp?" It changes this screen's private session.
- The existing phone check-in stays as it is.
- **Moment:** "Keep this hour" saves the current scene and seed.
- No polls, no percentages, and a setting to turn cards off.

### 8.3 Pulse: the liveliest one
- **Poll:** "Next set leans: house, techno or liquid?"
- **Ask for the drop:** the phone request already specified in `docs/pulse/pulse-channel-spec.md` §7.
- **True or false** between sets and in breakdowns, never over a drop: instruments, tempo, genre history,
  and how the track on air is made ("The bass you're hearing is BAJO").
- **Moment:** "My solo" opens the listener-unique section.
- Nova and VYRA can read a card or a result as a caption.

### 8.4 Opus: best fit for quizzes
- **True or false** from the programme notes: composer, era, instrument range, hall.
- **Listen for it:** "Is the oboe playing now?" answered from the score, so it is always right.
- **Poll:** "Which hall for the next work?" or "Which painting stays up?"
- **Your choice:** your seat in the hall, which changes your mix.
- **Moment:** a symphony dedicated to your name (described in the Opus spec; not in the TV player today).
- Cards appear **between movements**, not over the music. "Listen for it" is the one exception and is
  silent text.

### 8.2 Horror Classics (not generative)
Already has the nightly Fan Vote. It can take true-or-false film trivia in its breaks later, from the same
card system.

## 6. How it works

### 6.1 Card schedule
Each channel declares its allowed slots (between sets, between movements) and a minimum gap. Which card
appears is a hash of date, channel and slot, the way programme seeds work now. No server call, and every
screen agrees.

```ts
interface ChannelCard {
  id: string;
  channel: 'endless-hour' | 'pulse' | 'opus';
  kind: 'truefalse' | 'poll' | 'choice' | 'moment';
  prompt: string;                 // short enough to read on a TV: about 80 characters
  options: string[];              // 2–4
  answer?: number;                // true/false only
  why?: string;                   // one line
  source?: string;                // where the fact comes from; required for true/false
  effect?: string;                // named effect the player knows how to apply
}
interface CardSlot { startMs: number; showSec: number; cardId: string }
```

### 6.2 Where questions come from
1. **Built from data we hold** (composer dates, instrument ranges, what is playing now). A false statement
   is made by swapping in a value that is clearly wrong, with a test that it is not accidentally true.
2. **A curated bank** per channel, editable by an admin.
3. **AI-drafted questions**, if used, wait for a person to approve them. Nothing unchecked goes on air.

The answer ships to the device, so it can be read by someone who looks. That is acceptable because
nothing is at stake.

### 6.3 Polls
- Reuse the server-mediated pattern: no new Firestore rules, one vote per account, changeable until close.
- The server opens each poll with an id made from channel and slot, so it can never open twice.
- Signed-in viewers vote (as today). Guests see the card and results and can use every other card type.
- **Stage 1: the result is only shown.** **Stage 2: the winner steers the next set or work** on Pulse and
  Opus (decided 2026-12-03: yes, after display-only has run). 8.1 has no polls. At a fixed
  cut-off each screen reads the locked result and uses it as an input to the schedule. A screen that can't
  read it uses the clock's default. This can leave that screen briefly different from the rest, and the
  guide must name the set without promising the winner.
- Today's client re-reads polls every few seconds per viewer. Before a large audience, serve counts from a
  short-lived cache.

### 6.4 Controls
- **TV remote:** left or right to choose, OK to answer, Back to dismiss. A card never steals focus from
  channel-changing until the viewer presses toward it.
- **Touch and mouse:** tap the choice.
- **Phone:** the 8.1 QR pairing becomes one service for all three channels. The phone shows the current
  card and the viewer's keepsakes. It affects only the paired screen, plus that viewer's own vote.

### 6.5 Settings
Cards: **On**, **Quiet** (only your-choice and moments) or **Off**. Remembered per account. Default is On
for 8.3 and 8.4, Quiet for 8.1.

## 7. Live streaming

- **Mirrored or external screens** (Apple TV's native app, Roku, carriage) can't run these web channels.
  They would need a video version, which is not part of this spec. Cards are for web and app players.
- **A host going live** on Pulse (the live DJ sets in the Pulse spec) can fire a poll or true-or-false card
  by hand from the same bank.
- **Creators' own streams** already have party games (`services/liveGames/`). Offering these simple cards
  there is a later, cheap addition.

## 8. Safety and honesty
- Facts only, with a source. A wrong answer gets a plain correction, no jingle or mockery.
- Real percentages only. Hide them until enough people have voted (suggest 20) instead of padding.
- Child accounts: all card types, nothing shown to others.
- Card effects pass the same flash limits as the channel.
- Phone answers about feelings keep today's rule: deleted once collected.
- No Google ads, and no sponsor on a quiz answer.

## 9. Phased build

Start after the current uncommitted work on 8.1, 8.3 and 8.4 is committed, so nothing is built on moving
files.

| Phase | Builds | Done when |
|---|---|---|
| **1. Cards on screen** | Card component, schedule, true/false and your-choice, on Opus first | Two devices show the same card at the same time; remote works; audio never glitches |
| **2. Pulse + moments** | Pulse cards, "My solo", keepsake shelf | A saved item survives reload and shows on a second device |
| **3. Polls** | Server-opened channel polls, cached counts, display only | One vote per account; channel unaffected with the server off |
| **4. Phone** | Shared pairing for all three channels | Phone answers apply only to its own screen |
| **5. Polls that steer** | Locked result feeds the next set or work | Screens agree in a multi-device test, including one that was offline |
| **6. 8.1 choices** | Quiet cards and "Keep this hour" | Judged by Kenne by ear and eye |

Opus goes first because it has natural pauses and a ready source of facts.

**Measure:** share of viewers who answer, how many turn cards off, and whether watch time changes for
those who never answer.

## 10. Decisions and open questions

**Decided (Kenne, 2026-12-03):** polls eventually steer what plays on Pulse and Opus, after display-only
polls have run (phase 3, then phase 5).

Still open:

| # | Question | Suggested answer |
|---|---|---|
| 2 | Cards on 8.1 at all? | Only quiet choices, off during breathing |
| 3 | How often? | One card every 6–8 minutes on 8.3 and 8.4 |
| 4 | Can guests vote in polls? | No, keep today's sign-in rule |
| 5 | Name for the feature? | "Living Channels" until you choose |

## 11. Set aside for later

Revision 1 proposed a persistent shared world, direct-control seats, a server that runs the world and
creator-made channel packages. None of that is needed for cards. Keep one habit so the door stays open:
channels declare their cards and effects as data, not as code inside `LiveTvPlus.tsx`.
