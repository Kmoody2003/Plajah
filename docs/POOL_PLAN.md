# Pool: the plan

Status, 2026-12-26: stages 1 (feel), 2 (look), 3 (rules, matches, four opponents), 4 (online) and 5 (lessons, coach, challenges, locker, game page) are built. Stage 4 is tested with two browsers on one computer, not yet on the live service with two signed-in people; the live cue needs the realtime server deployed (without it matches still work). Stage 6 (Apex) is not started. The built game is in `public/games/pool/play`; rebuild and commit it whenever pool's source changes. "Pool" is a working title.

## The goal

A full 3D pool game for Plajah Games: a real table in a beautiful room, balls that behave like real balls, 8-ball and 9-ball, computer opponents worth playing, ranked online matches and coaching. It must run at 60 fps in a browser on a laptop with built-in graphics, and look better on stronger machines.

It is also the first of the seven table and alley sports, so the parts the others need go into Playkit.

## 1. The place: a pool room at the Blue Lantern

The four Blue Lantern rooms have no space for a pool table and the room a player needs around it (about 5.5 x 4.3 m). So pool gets a new room: **the Blue Lantern Pool Room**, behind the Crescent Dance Hall.

- A 9-foot table under a long brass-and-glass lamp, with a second table beyond it for depth.
- Wood floor with light wear, brick and dark panelling, a cue rack, a chalkboard, a small bar and high stools.
- An open archway to the club. The band is seen and heard through it, low, on the Blue Lantern channel clock like the booths.
- Built the way the club rooms are: one room kit, light baked ahead of time, near photoreal.
- The same room can later open from Apex: walk in, press E at the table.
- No pool on the train. A pool table on a moving train makes no sense. The card and board games stay there.

## 2. The balls: real physics

- Regulation sizes: 9-foot table (2.54 x 1.27 m playing surface), 57.15 mm balls, 170 g.
- Sliding then rolling, topspin, backspin, side spin, throw between balls, cushions that react to spin, pocket jaws that rattle, balls that drop and roll away.
- Raised cue for jump and swerve shots.
- Collisions are solved at the exact moment they happen, not on a fixed step, so a hard break never passes through a ball.
- **The same shot gives the same result on every device and on our server.** The code avoids maths functions that differ between browsers (sine, cosine); a shot is sent as whole numbers.
- One pure module, no graphics: `playkit/physics/billiards.ts`. Plain TypeScript first. It moves to our Rust kernels, with matching results, only if the computer opponents need the speed.

## 3. Playing it

One shot takes three steps, the same on every device:

1. **Aim.** Drag to turn the cue around the ball. A second, slower drag fine-tunes.
2. **Spin.** Tap the cue-ball picture and choose where to strike.
3. **Shoot.** Pull the cue back and push it through. The speed of the push is the power.

| Device | Controls |
|---|---|
| Mouse | Move to aim, wheel to fine-tune, hold and pull back, push to shoot |
| Phone | Drag to aim, power slider under the thumb, tap ball for spin |
| Controller | Left stick aims and tips the cue, right stick sideways sets the power and A shoots, or pull back and flick; triggers fine-tune |
| Keyboard | Arrows to aim, hold Space for power |

- **Aim help** has three settings: full (path of the object ball and the cue ball), short line, off. Ranked matches use the short line for both players.
- **Cameras:** down the cue, standing, from above, and a cinematic follow. The camera never moves while you aim unless you move it.
- A shot clock, only in online matches.

## 4. The games

- **First:** 8-ball (call your shot, or relaxed house rules), 9-ball (with push-out), and free practice.
- **Then:** a run of trick-shot and skill challenges, each with three stars.
- **Later, if wanted:** straight pool, bank pool, snooker (it needs its own table).
- Full foul rules: scratch, wrong ball first, no rail, ball in hand, three fouls in 9-ball, early 8.
- Play chips only. No betting.

## 5. Computer opponents

Four levels, from a friendly beginner to a house pro. They plan by trying real shots in the same physics, off the main thread. They miss the way people do: small errors in aim, speed and spin that shrink with skill. Better ones also plan the next ball and play safe. They never get help from the physics.

Each has a name, a look and a way of playing, and stands at the table as a Plajah avatar.

## 6. Online

Pool is a turn-based game, so it fits the match system the Parlor already uses: matchmaking, ratings, friend invites, tournaments, the verified ledger.

- You send the shot. The server plays it with the same physics and rules, and that result is the official one. Nobody can claim a ball they did not pocket.
- Both screens play the shot live from the same numbers, then settle to the server's result.
- **New work:** today the Parlor asks the server for news every 1 to 3 seconds. That is fine for a chess move, but too slow to watch someone line up a shot. The opponent's cue will go through our realtime server, which has to be running and tested with two real accounts.

## 7. Sound and feel

- Ball clicks by impact speed, cushion thuds, the cue tip, chalk, the drop and roll in the pocket, the crack of the break, placed where they happen in the room.
- Sounds start with **recorded, free-to-use samples**, with our own sound engine filling in between them.
- A slow last roll when the winning ball hangs on the lip, a push-in on the 8, a wave of reaction from the club on a run-out. Movement and energy between shots, silence while you aim.
- Rumble on controllers and phones that have it.

## 8. Learning and rewards

- How to Play lessons on the real table: stance and aim, the ghost ball, stun, follow, draw, side spin, banks, the break, the rules.
- The coach suggests a shot, shows the line, and explains a miss ("you hit it thick").
- Cues, cloths, ball sets and table finishes, earned by playing, in the same locker as the card decks.

## 9. How it is put together

| Part | Where |
|---|---|
| Ball physics | `playkit/physics/billiards.ts` (new) |
| Cue stroke and aim input | `playkit/input/` (new part, shared with later sports) |
| Rules, state, server referee | `services/gamerNet/games/pool8.ts`, `pool9.ts` |
| Computer opponents | `services/gamerNet/games/poolBot.ts`, run in a worker |
| The 3D table and room | `games/pool/`, its own bundle in `public/games/pool/play/` |
| The room model | beside the Blue Lantern club kit in `services/jazz/club/` |
| Screen around it: score, lobby, chat | the existing table page |

**Speed budget:** 60 fps on built-in laptop graphics at reduced resolution with upscaling, never under 30. Baked room light, one live lamp with shadows, balls reflecting the lamp and room. Target under 10 MB to first shot.

**Checks before you see each stage:** physics against known results (stop shot, 30-degree rule, bank angles); the same 1,000 shots in Node, Chrome, Firefox and Safari's engine must match exactly; rule tests for every foul; computer-against-computer matches; desktop, tablet and phone.

## 10. Build order

Each stage ends with something you can play.

1. **The feel.** Table, balls, cue, sound, all four controls, plain room. *You decide here whether the balls feel right, before any art.*
2. **The look.** The pool room, lamp, cloth, balls, cues, cameras, the band through the arch.
3. **The game.** 8-ball and 9-ball rules, four opponents, score and match flow.
4. **Online.** Ranked matches, invites, live cue, tournaments.
5. **Learning and rewards.** Lessons, coach, challenges, the locker, catalog page.
6. **Apex.** Open the room from the city.

## What the other six games get from this

- Bowling and skee ball: rolling physics, the stroke control, the room pipeline.
- Air hockey and foosball: exact collisions, live opponent link.
- Darts: aim and release control, the club room.
- Table tennis: starts from Kith Tennis, takes the live link and the room.

## Risks

- **Feel** is the hardest part, which is why it comes first.
- **Matching results on every device** has to be proven in stage 1. If it fails, the server's recorded path is sent and played back instead.
- **The realtime server** has not been tested live with two accounts. Ranked play still works without it; you would just not see the opponent aiming.

## Decisions for Kenne

My choice is first in each.

1. **Room:** a new Blue Lantern pool room, or a separate place with its own identity?
2. **Style:** true to real pool with optional aim help, or faster and more arcade-like?
3. **Name:** keep "Pool" as a working title for now, or do you have a name?
