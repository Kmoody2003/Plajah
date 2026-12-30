# Drawing Check and Learn to read drawings

People drop in every drawing and document for a building or product. Plajah reads them on the device, builds a model, runs rain, snow, wind and heat over it, and lists what does not add up, each finding ringed on its sheet. Beginners can have any sheet explained.

It finds things worth a second look. It is not a code review, an engineer's calculation or an approval. `CHECK_NOTE` in `review.ts` says so on every screen and report. Keep it there.

## Where it opens

Build ("Drawing Check"), Museion's Research home ("Check drawings"), and "Explain this drawing" on an archive drawing. In code: `openPlans(start?, drawing?)`.

## How a set is read

| Step | File |
|---|---|
| Files in: PDF, scans (read on the device), DXF, DWG, IFC, Word, survey points, LandXML | `services/plans/intake.ts` |
| Sheet number, scales, sizes, schedules, grids, heights | `readSheet.ts` |
| Do the sheets agree with each other? | `crossCheck.ts` |
| A model from the plans, with heights from sections and openings from schedules | `buildModel.ts` |
| Where the building stands, from the site plan's outline and floor height, lined up with the survey by shared heights | `onSite.ts` |
| Survey, grading, water, snow, structure, warmth | `site/` |
| Moved walls between trades, clashes, access checks, everything ranked | `review.ts` |
| Cost range and alternatives | `cost.ts` |
| Questions answered in the sheets' own words | `ask.ts` |
| Saving on the device, report to Tutto, BCF for BIM tools | `project.ts` |

Slow work runs in `plans.worker.ts`. A plan is sized by its written sizes, which beat the scale note; within 2.5% of a usual scale it takes that scale.

## The reader (`services/plans/learn`, `components/plans/reader`)

A walk through the sheet with a small question at each step, what each mark means, why designs are usually this way, practice, and the ideas behind different schools of design. A reason says "Seen here" only when the sheet shows it. Aria can look at a marked part when asked; everything else works without AI.

## Limits

- Cost is a rough range from counted amounts and national guide prices. People can enter their own.
- A model needs a floor plan with sizes or a scale. Curved walls and complex roofs are simplified, and the notes say what was assumed.
- Scans: small text can be missed. Check anything that matters against the paper.
- The reader misses diagonal dimension lines, stacked fractions and hatches.
- Access checks cover a few ADA sizes only. Local codes are not included.
- Structure covers spans, footings, wind and walls for simple wood houses. Posts, parapets and drains are not checked. Snow follows ASCE 7-16.
- If no sheet shows the building on the survey, it is put in the middle and ground findings are ranked lower.
- Reviews are saved on one device. They are not shared or synced yet.

## Lab

`npx vite --config plans-lab.vite.config.mjs`, then `http://127.0.0.1:3435/plans-lab.html` (`#example`, `#learn`). Types: `tsc -p tsconfig.plans.json` (the screens alone need most of 4 GB, so check them apart). Tests: `tests/plans*.test.ts`. The example house has 14 mistakes planted on purpose.
