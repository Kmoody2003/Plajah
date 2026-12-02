# First-party game telemetry + playthrough tutorials

One shared system for VESSELBOUND (Rift Realm), Era Clash (2D fighter + 3D Falling Petal), Plajah Motorsport Apex,
Project Firstlight and the six Kith Party games: a **playthrough tutorial** that teaches by having the player do each
thing in the live game, and **telemetry** that tells us who plays, where the tutorial loses people, which levels are
too hard, how players die, how fast the game runs and what crashes.

## Pieces

| Piece | File |
|---|---|
| Catalog — every game's events, breakdowns, tutorial step ids | `services/gameTelemetry/catalog.ts` |
| Rules — validate a batch, rollup bumps, dashboard summary | `services/gameTelemetry/core.ts` |
| API — ingest, catalog, admin summary | `routes/gameTelemetry.ts` (mounted at `/api/games/telemetry` in `server.ts`) |
| Game client — batching, beacon flush, fps sampling, errors | `playkit/playthrough/telemetry.ts` |
| Tutorial runtime — DOM overlay, input-aware key chips | `playkit/playthrough/coach.ts` |
| One-call kit (`createPlaythroughKit`) | `playkit/playthrough/index.ts` |
| Tutorial scripts | `playkit/playthrough/scripts/*.ts` |
| Plain-JS bundle (Era Clash 2D) | `public/games/shared/plajah-playthrough.js` ← `npm run build:playthrough` |
| Admin dashboard | Admin → Site Health group → **Game Telemetry** (`components/admin/AdminGameTelemetry.tsx`) |
| Tests | `npm run test:game-telemetry` |

## How a game uses it

```ts
const play = createPlaythroughKit({ game: 'rift-realm', script: RIFT_REALM_PLAYTHROUGH });
play.emit('double_jump');                 // advances the tutorial if it's the current step's signal
play.emit('enemy_killed', { boss: true }); // also sent to the backend, because the catalog lists it
play.coach.start();                        // when gameplay begins; no-op for players who finished/skipped
```

`emit()` always feeds the tutorial; it only sends names the catalog lists, so per-press verbs (jump, fire) never
flood the backend. Replay: `?tutorial=1`, `window.plajahPlaythrough.replay()`, the host posting
`{ type: 'plajah.tutorial.replay' }`, or Rift Realm's pause-menu **Replay tutorial** button.

Tutorial rules: never blocks play, every step skippable, a hint after 20 s, auto-advance after a timeout (so a
broken hook can't trap anyone), key chips follow the input actually in use (keyboard / gamepad / touch), reduced
motion respected, phase changes announced to screen readers. Done/skipped is remembered per device per script
version (`plajah.pt.<game>.<version>`); bump `version` to re-show changed tutorials.

## Hook map (where each game emits)

- **Rift Realm** `games/rift-realm/src/main.ts` — level_start + tutorial on the first `enterRift`; move/look in the
  frame loop; double_jump, dash, fire (after `useRound`), melee, surge / surge_empty, grapple ('fired'), death with
  cause in `downPlayer(toSpawn, cause)`; vessel_switch; pause edge hides the coach. `glide.ts` (glide edge),
  `danger/eat.ts` (forage), `danger/inventory.ts` (bag_open), `enemies.ts` (enemy_killed), `campaign/runner.ts`
  (campaign_step, level_done/fail). `src/playthrough.ts` is lazy so labs/Studio never open a session.
- **Apex** `games/apex/src/region.ts` — tutorial after the first GO; throttle/steer/brake/handbrake from the
  `stepDrive` input; camera, reset, quit in the drive keydown handler (pad buttons arrive as synthetic keys); map;
  level_start/race_start in `startDrive`; race_finish + level_done in `finishRun`; drive_km every 5 min of driving.
- **Era Clash 2D** `public/games/era-clash/index.html` — P1 input edges in `fighterUpdate`; block_hit / combo /
  brutality in `applyHit`; round_end/round_won in `endRound`; match_end in `awardXpAndShow`; fighter_pick;
  chapter_end (Tales). Tutorial starts in the first CPU round; attract-mode demo fights are excluded.
- **Era Clash 3D** `games/era-clash-3d/src/main.ts` — `press()` for punch/kick/blade/block/roll; combo3/combo,
  enemy_ko, super / super_empty, perfect_block, death, section_start, level_done (`actEnd`) / level_fail (`lose`).
- **Firstlight** `components/sports/firstlight/FirstlightGame.tsx` — snap / throw / receiver / qb_move / next_down
  in the handlers; pass (target + result), sack, first_down, touchdown, drive_end from `onPlayEnd`.
- **Kith Party** `components/kithParty/playthrough.ts` (`useKithPlay`, one session per game screen) — GameSession
  (circuit/crystals/rhythm) from inputs + the feedback diff; Tennis/Kombat/Quest from their event streams.

## Privacy

No account id, name, email or IP is stored. A batch carries a random per-device install id (localStorage
`plajah.tm.install`), a per-page session id, device class, GPU family name, screen size and language. Free text is
limited to truncated error messages. Off when `localStorage['plajah.telemetry'] = 'off'` or `?telemetry=off`, and
on dev hosts (localhost/LAN) — use `?tmdebug` to log events to the console there, `?telemetry=on` to send.

## Storage (Firestore `plajah-ops`, server-only — no client rules)

- `gameTelemetryBatches/{auto}` — raw batch, `expireAt` timestamp. **Set the TTL policy once:**
  `gcloud firestore fields ttls update expireAt --collection-group=gameTelemetryBatches --database=plajah-ops --enable-ttl`
- `gameTelemetryDaily/{game}_{day}_s{0-3}` — counters bumped atomically (commit `fieldTransforms.increment`),
  sharded by install so a busy game never hits the 1 write/s per-doc limit. Every map key is bounded by the catalog.
- `gameTelemetrySeen/{game}_{day}_{install}` and `{game}_first_{install}` — daily-player and new-player markers;
  D1/D7/D30 returns are credited back to the player's first day.

Kill switch: `GAME_TELEMETRY=off` on the API (ingest answers 204 and stores nothing). Ingest is rate-limited to
90 batches/min/IP, 48 KB, 200 events, 5 errors per batch.

## What it answers

Players per day, new players, D1/D7 return, sessions and play time; tutorial start/finish/skip, per-step drop-off,
time and hint rate; level starts/clears/fails and clear time; deaths by cause; fps distribution and quality tier;
device and mode mix; per-game breakdowns (race finishing positions, pass results by receiver, round results,
combo length…); top error groups.
