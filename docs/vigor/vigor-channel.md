# 8.8 Vigor — health and fitness channel (first pass, 2026-12-03)

Code-driven, drawn from the viewer's clock. Registered `onAir: false` (like 8.1, 8.3 and 8.4 it can still be tuned).

## A block (30 minutes, local time)
Welcome, warm-up, main circuit (sets and reps with rest), cool-down, then the magazine: the body, herb, headlines,
recipe, mineral, and the timetable board to the half hour. On the hour is Foundations; the half hour is Build
(daytime) or Strong (evening); mornings are always gentle. Classes rotate every half hour (`GENTLE` and `ROTATION` in `services/vigor/schedule.ts`).

## Where things are
| What | File |
|---|---|
| Timetable and class programming | `services/vigor/schedule.ts` |
| Exercise library (15) | `services/vigor/exercises.ts` |
| Hosts, scripts, magazine cards, body topics | `services/vigor/content.ts` |
| Headlines (CDC, FDA MedWatch, WHO; verbatim) | `services/vigor/news.ts` |
| Exercise motion (code, two-bone IK) | `components/tv/vigor/motion.ts` |
| Hosts, studio, anatomy, sound | `components/tv/vigor/` |
| Player | `components/tv/VigorPlayer.tsx` |
| Lab | `vigor-lab` in `.claude/launch.json` (:3341); `?sheet=1` shows every pose, `?at=&seg=&t=&freeze=1` jumps |
| Tests | `npx tsx --test tests/vigor.test.ts`; types `npx tsc -p tsconfig.vigor.json` |

## Before it goes on air
- A certified trainer reviews the exercise library, cues and programming.
- A qualified reviewer checks the herb, mineral and recipe text. It comes straight from `data/holisticHealthData.ts`
  and some of it makes strong claims.
- Recorded or cloud voices (today: the browser's speech synthesis; mouths move but are not matched to sounds).
- Test on real TV hardware.

## Motion capture
Squat (CMU 86_08) and jumping jack (CMU 14_14) are recorded; the other 13 are code-driven. Re-bake with
`npx tsx scripts/vigor/bakeMocap.mjs` (source: `D:\Plajah Models\mocap\cmu-fbxnimations`). The bake edits the
performance: feet planted for the squat, trimmed at about parallel, arms resting at the top, standing height
stretched to full, softer jack landings; the player keeps knees from tracking inside the feet.
Licence: may ship inside products, never resold as data; the credit shows on screen while a clip plays.

## On-screen notice
Every screen says it is a test in active development and to check with your doctor (`NOT_ADVICE`, `TEST_NOTICE`),
and Coach Rae says it at the start of each class. Kenne's formal disclaimer is still to come.

## Next
- More recorded moves: 86_08 and 86_02 also hold stretches; lunge takes are listed but not downloaded; none found
  for floor push-ups or planks.
- Guide listings: `vigorEpg` is not wired into the Live TV+ guide grid.
- Viewer controls (pick a level, skip, log a class into the Health and Fitness tracker).
- More herbs, minerals, recipes and body lessons (10, 4, 4 and 4 today); the full medical courses.
