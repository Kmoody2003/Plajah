# Exercise illustration check

Status: SPEC, written 2026-12-04. Nothing here is built.

Goal: show our own exercise illustrations in Vigor and Health & Wellness, only after each one has been
checked against a written reference and approved by a qualified person.

## 1. Rules

1. No illustration is shown to the public without a named human approval. The automated screen can reject,
   never approve. The only exception is the draft preview in section 7a.
2. Uncertain means fail.
3. A label does not make a wrong picture acceptable.
4. An approval covers one image file and one card version. Changing either removes it.
5. We make the pictures ourselves. wger's AI images stay hidden, since we do not know what made them or
   whether anyone checked them.
6. No third-party picture is used as a generation reference unless its licence allows that.

## 2. What exists, and what does not

| Piece | State |
|---|---|
| Exercise names, three cues, safety line, muscles | `services/vigor/exercises.ts` (15 moves). Not reviewed by a trainer. |
| Motion for rendered stills | `services/vigor/mocapClips.json` (squat, jumping jack recorded); the other 13 are code-driven and unreviewed. |
| Cloud vision lane | `services/ai/geminiLane.ts` accepts image parts; image calls go to Gemini. |
| On-device vision | `nativeLlmLook` in `services/windowsBridgeService.ts` (Windows app only). |
| Pose landmarks | MediaPipe tasks-vision is already used in the repo. Not tested on drawings. |
| NotebookLM-style service | **Not built.** `docs/GROUNDING_LAYER_SPEC.md` is a design only. |

The check therefore reads its reference cards directly from the repo. When the grounding layer exists, the
card sources become one source pack, so a reviewer can ask questions with citations. The grounding layer
would help write and review cards. It would not judge pictures.

## 3. Reference card

One per exercise and per view, in `data/exerciseCards/<id>.json`.

```ts
interface ExerciseCard {
  id: ExerciseId;
  version: number;
  view: 'side' | 'front' | 'three-quarter';
  phase: 'start' | 'end' | 'hold';
  equipment: string[];             // empty = bodyweight
  checkpoints: Checkpoint[];
  commonFaults: string[];          // what a wrong picture tends to show
  sources: { title: string; url?: string; use: 'reuse' | 'cite-only' }[];
  reviewedBy?: { name: string; qualification: string; date: string };
}
interface Checkpoint {
  id: string;
  question: string;                // neutral, e.g. "Where are the heels relative to the floor?"
  expected: string;                // never sent to the model with the question
  critical: boolean;               // a miss here could cause injury
  angle?: { joints: [string, string, string]; min: number; max: number };
}
```

- Checkpoints start from our own cues. The squat card, for example, covers hip position, knee line against
  the toes and heel contact.
- **Angle ranges are set by the reviewer.** Neither this spec nor a model supplies them.
- Sources follow `docs/vigor/research/open-fitness-data.md`: cite-only material (WHO, for one) is not
  copied into a card.
- A card without `reviewedBy` cannot be used to approve an image.

## 4. Making the picture

Two routes, compared in the pilot:

- **A. Generated** by an image model from the card.
- **B. Rendered** from our avatar rig at the start or end frame. Pose is controllable and repeatable, but a
  wrong motion renders wrong every time, so it gets the same checks.

Each file records route, model and version, prompt or clip and frame, date, and content hash.

## 5. Automated screen

Run in this order; stop at the first failure.

1. **Basic:** one person; no extra or missing limbs; hands and feet intact; no text or logos; the named
   equipment and no other.
2. **Checkpoints:** a vision model answers each `question` in its own call, without the expected answer, the
   exercise cues or other answers. Code, or a separate text comparison, matches the reply to `expected`.
   "Cannot tell" is a failure.
3. **Angles:** pose landmarks give joint angles where the card has a range and the view matches. Low landmark
   confidence is a failure. If landmarks prove unreliable on drawings, drop this step and say so.
4. **Report:** pass or fail per checkpoint, with the model's words, stored beside the image.

The screen's model should differ from the one that made the image. Do not run batches of local models on the
owner's PC; use the cloud lane for the pilot, with a cost cap set before the run.

## 6. Human approval

The reviewer is a certified trainer or comparably qualified person. They see the image, the card and the
screen report, then approve or reject with a reason.

```ts
interface Approval {
  imageHash: string; cardId: ExerciseId; cardVersion: number;
  reviewer: string; qualification: string; date: string;
  decision: 'approved' | 'rejected'; reason?: string;
}
```

The app shows an image only when an `approved` record matches both its hash and the current card version.
No record, no picture: the existing placeholder shows. Withdrawing an approval removes the picture.

## 7. Labels

Shown with the picture, not only on a terms page.

- Generated: **"AI-generated illustration. For illustration only; follow the written cues."**
- Rendered: **"Computer-rendered illustration. For illustration only."**

Do not write "trainer approved" on screen unless the named reviewer has agreed to that wording. The cues and
safety line stay visible next to the picture.

## 7a. Draft preview (demos, investors, beta testers)

Decided 2026-12-04: no reviewer is available yet, and drafts are wanted for demos and feedback.

- **Who sees it:** the owner and admins, anyone signed in with a verified @plajah.com address, plus
  accounts explicitly added to a preview list. Off by default, and never on
  the public site or on air.
- **Label on every picture:** **"Draft AI illustration. Not yet reviewed by a fitness professional. Do not
  use it as exercise instruction."** A rendered still says "Draft computer render" instead.
- **Review status wording** must match the facts. "Professional review not yet started" until a reviewer
  has the images; "Submitted for professional review" only after they have been sent to a named reviewer.
- **Before a draft is added:** it passes the basic check in section 5 step 1, by eye if the screen is not
  built, and anything visibly wrong or unsafe is dropped.
- **Beta testers** are told before they first see it that these are drafts, and get a "Looks wrong" button
  that records the picture's hash and their note. First version: the report goes to the admin error reports
  (context `vigor-draft-looks-wrong`) and hides the picture on that tester's device only. The owner hides it
  for everyone by adding the hash to `PULLED_HASHES` in `components/health/draftIllustrations/drafts.ts`.
- Tester feedback improves the drafts. It is not an approval and never creates an approval record.
- Preview records are kept apart from approvals, so nothing moves to public by accident.

## 8. Pilot

Exercises, all already in the Vigor library: squat, push-up, forearm plank, reverse lunge, glute bridge.

1. Write the five cards and have them reviewed.
2. Make 8 generated images per exercise (40), plus rendered start and end stills where the rig supports them.
3. Add deliberately wrong images (knees caving in, sagging hips, wrong equipment) so misses can be measured.
4. Run the screen. Then the reviewer judges every image **without** seeing the screen result.

Record per route: share of images the reviewer rejects, critical faults the screen passed, good images the
screen rejected, cost and time per approved image.

Continue only if the reviewer finds the approved set usable and the screen removes enough bad images to save
real review time. A screen that passes any critical fault gets fixed and re-run. A sample this size cannot
show that the screen is safe on its own, which is why rule 1 stays after the pilot.

## 9. Build order

| Step | Output |
|---|---|
| 1 | Card schema and five draft cards, with a validator test |
| 2 | Screen script: image plus card in, report out |
| 3 | Pilot images and a simple review page |
| 4 | Approval records, and display gated on them, with the label |
| 5 | Pilot results written up; decide on the remaining ten moves |

## 10. Decisions needed

1. **Who reviews?** Nothing can be approved without this person. Steps 1 to 3 can start before then.
2. Cloud spend cap for the pilot.
3. Illustration style: line diagram or avatar render.
4. Whether approved pictures are limited to Vigor's moves or later cover wger's wider library, where each
   new exercise needs its own card.
