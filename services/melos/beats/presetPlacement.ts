// Where a drum preset's patterns go. Adding a preset never loses what you had:
//  - 'new': the preset lands as new pattern(s); the current pattern is untouched.
//  - 'replace': the current pattern takes the preset's groove (so every scene and Timeline clip that
//    uses it plays the new one), and what it held is kept as a copy right after it, named
//    "… (before)", so you can go back to it.

import { grooveUid, type GrooveDoc, type Pattern } from './grooveDoc';
import { patternGroup } from './songSections';

export type PresetPlacement = 'new' | 'replace';

/** Whether the current pattern can take a preset written for `group` (it must be in that Group). */
export function canReplacePattern(doc: GrooveDoc, currentId: string | undefined, group: number): boolean {
  const cur = currentId ? doc.patterns.find((p) => p.id === currentId) : undefined;
  return !!cur && patternGroup(cur) === group;
}

/**
 * Settle patterns a preset just pushed (`newIds`, in order) per `mode`. Returns the ids that now
 * hold the preset, the first being the one to select. Falls back to 'new' when replacing can't
 * apply (no current pattern, or it's in another Group).
 */
export function placePresetPatterns(doc: GrooveDoc, newIds: string[], mode: PresetPlacement, currentId: string | undefined): string[] {
  if (mode !== 'replace' || !newIds.length) return newIds;
  const first = doc.patterns.find((p) => p.id === newIds[0]);
  if (!first || !canReplacePattern(doc, currentId, patternGroup(first))) return newIds;
  const curIdx = doc.patterns.findIndex((p) => p.id === currentId);
  const cur = doc.patterns[curIdx];

  // Keep what it held: a full copy, right after it.
  const backup: Pattern = { ...(JSON.parse(JSON.stringify(cur)) as Pattern), id: grooveUid() + grooveUid(), name: `${cur.name} (before)` };
  doc.patterns.splice(curIdx + 1, 0, backup);

  // The current pattern takes the preset's first pattern, keeping its own id.
  cur.name = first.name;
  cur.length = first.length;
  cur.steps = first.steps;
  if (first.melo) cur.melo = first.melo; else delete cur.melo;
  doc.patterns.splice(doc.patterns.indexOf(first), 1);
  return [cur.id, ...newIds.slice(1)];
}
