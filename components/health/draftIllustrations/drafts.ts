// Draft exercise illustrations for demos and beta feedback.
// Rules: docs/vigor/exercise-illustration-check-spec.md, section 7a. None of these is approved.

import type { ExerciseId } from '../../../services/vigor/exercises';
import { auth } from '../../../services/firebase';
import { isDraftViewer } from './access';

import squatStart from './img/squat-start.webp';
import squatEnd from './img/squat-end.webp';
import pushUpStart from './img/push-up-start.webp';
import pushUpEnd from './img/push-up-end.webp';
import plankHold from './img/plank-hold.webp';
import lungeStart from './img/reverse-lunge-start.webp';
import lungeEnd from './img/reverse-lunge-end.webp';
import bridgeStart from './img/glute-bridge-start.webp';
import bridgeEnd from './img/glute-bridge-end.webp';

/** Plajah user ids of beta testers who may see drafts. Admins and verified @plajah.com sign-ins always can. */
export const DRAFT_PREVIEW_UIDS: string[] = [];

export const DRAFT_LABEL = 'Draft AI illustration. Not yet reviewed by a fitness professional. Do not use it as exercise instruction.';

// Change to "Submitted for professional review" only after a named reviewer has the pictures.
export const REVIEW_STATUS = 'Professional review not yet started';

// Provenance: all made 2026-12-04 with Magnific, model "Nano Banana 2" (imagen-nano-banana-2-flash),
// from a text description only, no reference pictures. Looked over by eye before adding; that is not an approval.

export interface DraftPicture { phase: 'Start' | 'End' | 'Hold'; src: string; hash: string; }
export interface DraftExercise { id: ExerciseId; pictures: DraftPicture[]; }

export const DRAFTS: DraftExercise[] = [
  { id: 'squat', pictures: [
    { phase: 'Start', src: squatStart, hash: 'a9432efe1ee42bf7' },
    { phase: 'End', src: squatEnd, hash: '17f2bcda7e803b3d' },
  ] },
  { id: 'push-up', pictures: [
    { phase: 'Start', src: pushUpStart, hash: '3f03fdcafb8a3883' },
    { phase: 'End', src: pushUpEnd, hash: '56910fa03d45a2af' },
  ] },
  { id: 'plank', pictures: [{ phase: 'Hold', src: plankHold, hash: '83c8a07e794b8138' }] },
  { id: 'reverse-lunge', pictures: [
    { phase: 'Start', src: lungeStart, hash: '33731ea7c1f93010' },
    { phase: 'End', src: lungeEnd, hash: '68ffc9d2848ea332' },
  ] },
  { id: 'glute-bridge', pictures: [
    { phase: 'Start', src: bridgeStart, hash: 'abe7fa0ccf9ce4fe' },
    { phase: 'End', src: bridgeEnd, hash: 'c81dcedd119f46b9' },
  ] },
];

/** Pictures the owner has pulled after a report. Add the hash and it disappears for everyone. */
export const PULLED_HASHES: string[] = [];

export const canSeeDrafts = (user?: any): boolean => isDraftViewer(user, auth.currentUser, DRAFT_PREVIEW_UIDS);
