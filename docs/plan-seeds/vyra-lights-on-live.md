# Plajah Plan project: VYRA — Lights On (Live)

**Status:** ready to load into Plajah Plan. Plan is committed on `feat/apex-elohim` but not deployed, and
a local server cannot reach Plan's Firestore, so this project is not in anyone's Plan yet.
**Data:** [`vyra-lights-on-live.plan.json`](vyra-lights-on-live.plan.json) holds 1 project and 12 tasks
as Plan sync ops (`{ ops: PlanOp[] }`, the `services/plan/model.ts` shapes). The ids are fixed
(`p_vyra_lights_on_live`, `t_vyra_lol_01…12`), so loading it twice updates it instead of duplicating.

## Brief

VYRA's first live album, "Era 2: Main Stage" on her persona sheet (`services/onair/artists.ts`): a live
set recorded on Plajah Stage on the `RIG_*` concert stages with Flux Canvas visuals, made entirely in
Chora. Pulse (channel 8.3) runs regular VYRA sets as the road to it, with VYRA as co-host next to Nova
Sinclair (`docs/pulse/pulse-channel-spec.md` §8.1a–8.1b).

- **Sound:** 126–150 BPM melodic bass and progressive house; huge builds into clean, punchy drops; pads
  and basses resampled from electrical hum; MEKA drum synth; one vocal-chop hook per track; count-ins in
  a designed, original voice.
- **Rules:** VYRA is an AI character and says so; credits read "made in Chora" plus her producer; every
  visual passes the Pulse flash-safety limits.

## Tasks

| # | Task | Priority | Suggested date |
|---|---|---|---|
| 1 | Set the release date and the album's scope (track count, set length, which Era 1 singles) | high | 2026-12-09 |
| 2 | Check the five Era 1 singles in Chora (Cyan Open, Magenta Rain, Amber Last Call, Ultraviolet, White Noise Market) and finish any not done | high | 2026-12-16 |
| 3 | Build VYRA's sound pack: hum-resampled pads and basses, VYRA variants of the Pulse MEKA kit | — | 2026-12-23 |
| 4 | Arrange the live set in Chora: running order, transitions, extended drops, count-in points | high | — |
| 5 | Pick the concert stage rig and Flux Canvas look per track; visor colour per key; flash-safe pass | — | — |
| 6 | Design VYRA's count-in voice, original and never a clone (*waiting*: ElevenLabs invoice) | — | — |
| 7 | Warm up on Pulse: VYRA sets on 8.3, log the strongest moments (*waiting*: Pulse Phase 9) | — | — |
| 8 | Record the live set on Plajah Stage (multitrack + programme video) | high | — |
| 9 | Mix and master (Chora mastering, Airwindows) | — | — |
| 10 | Album art and track list in VYRA's visual language | — | — |
| 11 | Credits, AI-character disclosure and split payouts | — | — |
| 12 | Release plan: Afterglow premiere with Nova, Pulse premiere, Chora release, Reello live video, Pulse promo slot | high | — |

Dates past the first three are left open on purpose. The release date is task 1 and is Kenne's call.

## Loading it into Plan

When Plan is live on plajah.com, sign in as the owner and send the file to Plan's sync route. Before
sending, replace `__OWNER_UID__` with the owner's uid in both `ownerUid` and `spaceId` (`u_<uid>`):

```
POST /api/plan/sync   body: contents of vyra-lights-on-live.plan.json
```

The server sets `ownerUid` to the signed-in user anyway, and accepts the project only in a Space that
user can use. To put it in an org Space instead, set `spaceId` to `o:<orgId>`.
