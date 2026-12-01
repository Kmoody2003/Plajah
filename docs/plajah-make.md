# Plajah Make — one generation engine, every app

Status: spec + lab (2026-12-01). Lab: `make-lab` (:3270, `/make-lab.html`). Not wired into App yet.
Design board: https://claude.ai/artifact/UFmo269VwQ63qUBc7gN963 (A Thread · B Spark Bar · C Photos HQ).

## 1. What it is

Plajah Make is the one place generation happens. It is not a separate app: every creative room
(Photos, Fabula, Chora, Tela) and Aria open the **same** engine, with the same history, the same
credit balance and the same plan-before-spend rule. Three surfaces, one engine:

| Surface | Where | What it is for |
|---|---|---|
| **Thread** (A) | Aria, and "Make" from any room's menu | Agentic conversation. You say or type what you want; Aria answers with a plan; you change it or press **Run it**. |
| **Spark Bar** (B) | Floating over any room (Alt+Space, long-press on phone) | The fast way in. Reads the room (key, tempo, selection, aspect) so there are no settings to fill. Results drag straight into the room. |
| **Photos HQ gallery** (C) | Photos › Made | The gallery of every run, grouped by run, with lineage. Refine (variations, upscale, expand, animate) and **start a project** from any result. Gallery only lives in Photos. |

The Spark Bar and the Thread are the same conversation: pressing the bar's expand arrow opens the
Thread with the bar's run already in it.

## 2. Rules (non-negotiable)

1. **Agentic by default, not prompt boxes.** Every request becomes a *plan*: ordered steps, each with
   what it makes, where it runs, credits and time. The user can edit the plan in words ("make it 4
   seconds", "use the second one") or with the step controls.
2. **Never spend without a yes.** A plan with any cloud step shows its total in credits **and dollars**
   and runs only after **Run it**. Local-only plans may auto-run (setting, default on).
3. **Local first** (see `feedback_desktop_first_ai`). Run mode is **Auto · This PC · Cloud**:
   - *Auto* — a step runs on the PC when the PC can make it at the asked quality; otherwise cloud.
   - *This PC* — cloud steps are refused and the plan says what cannot be made locally.
   - *Cloud* — everything that has a cloud engine runs in the cloud.
4. **Voice and planning run on device.** Speech → text and the planner use the desktop app's local
   model (Gemma through `nativeLlmChat`) when present. Fallbacks, in order: the Pokee/Gemini text lane
   (cheap, server-side), then the rule planner (no model at all). The browser Web Speech API is the
   web fallback for voice and is labelled as such.
5. **Honest pricing** (see `feedback_honest_direct_pricing`). Credits come from
   `services/genCloud/catalog.ts` via `quote()`; nothing is charged for a failed step (the gateway
   already holds → settles/releases). The balance card says what the credits make in real outputs.
6. **Providers stay hidden.** Users see Plajah engine names only (Spark Image, Motion, Cinema…).
7. **Moderation scope** stays criminal-only (`feedback_gencloud_moderation_scope`).
8. **Everything is saved** to the user's account (Drive + Make history); org rooms spend org credits
   through `setCreditsOrg()`.

## 3. The engine (`services/make/`)

```
request text/voice ─▶ planner ─▶ MakePlan ─▶ router (mode, local caps, catalog) ─▶ priced plan
                                                                         │
                                         user: Run it / edit ◀───────────┘
                                                   │
                                       runner ─▶ executors {local, cloud, room}
                                                   │
                                     MakeRun (history) ─▶ room onUse / gallery
```

| File | Job |
|---|---|
| `types.ts` | `MakeContext` (source room + what the room knows), `MakeStep`, `MakePlan`, `MakeRun`, `RunMode`. |
| `planner.ts` | `ruleParse(text, ctx)` — deterministic intent parser (kind, count, seconds, aspect, push-in, "use the second one"). `plannerPrompt()` + `parsePlanJson()` — model planner contract; anything the model returns is clamped to the catalog. `planRequest()` tries the model lane, falls back to rules. `revisePlan()` applies follow-ups. |
| `route.ts` | `routePlan(plan, mode, caps)` — decides local/cloud per step, prices cloud steps with the catalog, marks impossible steps `blocked` with the reason. |
| `money.ts` | Credits → dollars and "about N quick images" sentences. |
| `runner.ts` | `runPlan()` — runs steps in order, passes a step's chosen output to the next (`fromStep`), refuses cloud steps without approval, stops cleanly on failure, emits progress. |
| `history.ts` | `MakeHistory` store (runs, lineage, star). Lab = localStorage; production = Firestore `makeRuns/{uid}/runs/{id}`. |
| `voice.ts` | Hold-to-talk capture → transcript. Desktop native first, Web Speech fallback. |
| `open.ts` | `openMake({ source, context, onUse, useLabel, surface })` — superset of `openGenCloud()`. |

### Step kinds and where they can run

| Kind | Local (desktop) | Cloud engine (catalog) |
|---|---|---|
| image | Spark Image on FLUX (creativeStudioBridge `cinema_generate`) | spark-image / pro-image / ultra-image |
| edit (variations, upscale, expand, relight) | `detail_enhance`, `relight_scene` | edit-image |
| video | Wan 2.1 `cinema_motion` (3–5 s, slow; Auto prefers cloud) | motion-lite / motion / motion-pro / cinema |
| voice | — (none on device yet) | voice / voice-studio |
| music (pads, beds, loops) | Chora's own generators | — (no cloud engine; This PC only) |
| place (put result in the room) | room's `onUse` | — |
| part (code-built game part: weapon, cosmetic, prop) | always here, any device, free: `playkit/parts` via `withParts` (see `docs/plajah-parts.md`) | — (never cloud; nothing to charge) |

## 4. Room contracts

Each room passes a `MakeContext` and an `onUse`:

| Room | Context it gives | What "Use" does |
|---|---|---|
| Photos | selected photos as refs, album/board | add to the board; gallery shows the run |
| Fabula | selected clip (colour ref, aspect, fps), playhead, free track | add to Bin › Made, optional place on track at playhead |
| Chora | key, BPM, bars, empty track, selection range | drop clip on the track at bar N |
| Tela | page size, selection frame | insert as layer / fill frame |
| Aria | none (asks) | save to Made; offers "start a project" |

**Start a project from a result** (gallery + Thread): Tela flyer/post, Fabula project with the clip
in the bin, Chora song with the clip on track 1, Merch product. Uses the existing project index
(`creative_project_index`) so the project shows up in Drive/HQ.

## 5. UI behaviour

- **Plan card**: numbered steps; each row = label, place pill (`This PC · free` / `Cloud · N credits`),
  time estimate. Footer: total credits + dollars, "Nothing is charged if a step fails", **Edit plan**,
  **Run it**. Blocked rows explain why and offer the fix ("switch to Auto").
- **Results** appear under the step that made them; the first is pre-picked; "use the second one" or a
  click changes the pick, and later steps use the pick.
- **Mic**: hold to talk; while held, live level; on release the transcript lands in the box and sends.
  Shows "transcribed on this PC" or "transcribed by your browser".
- **Run mode switch** lives in every composer. The setting is remembered per room.
- **Spark Bar** never opens a window; tray above the bar; Esc closes; drag a result into the room.
- **Gallery** groups by run (title, count, engine, where, credits, time). Filters: All runs, Images,
  Motion, Starred, From other apps. Inspector: preview, lineage line, Variations / Upscale 4× /
  Expand / Animate, Start a project.
- Plajah design language: #020202, glass panels, purple→magenta only on the mic and brand mark,
  Outfit; touch targets ≥ 44 px; works at 375 px (Spark Bar becomes a bottom sheet).

## 6. Data

`makeRuns/{uid}/runs/{runId}`: `{ title, source, request, plan (steps with engine, where, credits),
outputs[{url, mime, stepId, picked}], parentRunId?, starred, createdAt, creditsSpent }`. Owner-only
rules. Cloud outputs already land in Plajah storage via the gen-cloud gateway; local outputs upload
to Drive (`creative_cloud_autosave`).

## 7. Build order

1. **Lab (this change)**: engine + three surfaces against the real `/api/gen-cloud` router with fake
   providers and fake local executors. Tests: `npm run test:make`.
2. Desktop wiring: local executor → `executeCreativeStudioTask`; planner → `createLocalLane()`;
   voice → native ASR (Ambo / Gemma audio). Verify in the Windows app.
3. Rooms: Photos "Made" view + gallery, Fabula + Tela swap `openGenCloud()` for `openMake()`,
   Chora bar context, Aria "make" intent. `GenCloudStudio` stays as the Credits tab.
4. History in Firestore + rules; start-a-project into the project index.
5. Server planner route `/api/make/plan` (Pokee lane) for web users without a desktop model.

### Status (2026-12-01)

- Lab, engine, tests: done (d51853f5). App wiring — dock, Tela, Fabula, Photos › Made, Aria Halo: done (d8f24e64).
- Chora (Melos Beats) registers key, tempo and song name; music results land on a new audio track (`components/melos/beats/useMakeRoom.ts`).
- Music steps run on Chora's own engines (`services/make/musicExec.ts`: Magenta RT 2 / ACE-Step). Those are admin-only while in evaluation, so music is offered only where they run; no synthesizer fallback.
- Voice: recorded and transcribed on the device with Ambo's Whisper engine (`services/ambo/asrEngine`); the browser recognizer only after on-device transcription has failed on that machine.
- Desktop executor: a video step needs a starting frame and an edit needs an image (the engine otherwise quietly makes a still); this PC does upscale + relight, other edits route to the cloud (`services/make/editOp.ts`).
- History: `users/{uid}/makeRuns/{runId}` with PC-made results uploaded to `users/{uid}/make/`, plus a device copy (`services/make/cloudHistory.ts`). **The `makeRuns` rule must be deployed** before cloud saves succeed.
- Server planner: `POST /api/make/plan` (`routes/make.ts`), signed-in, 150/day, server-owned system prompt, cheap text lane. Order: on-device model → server planner → rules.
- Still open: a run on a real desktop GPU; a signed-in click-through of Tela, Fabula, Photos › Made, Chora and the Halo.

## 8. Open questions for Kenne

- Should local-only plans auto-run, or always show **Run it**? (Spec default: auto-run local.)
- Music has no cloud engine today — add one (e.g. a music model on fal) or keep music local-only?
- Name: "Make" (working name) vs another Plajah product name (`product_naming`).
