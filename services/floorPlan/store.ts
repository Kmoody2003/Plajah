/**
 * Local plan library + undo history. Plans autosave to this browser (works offline on site); the review thread
 * (reviewService.ts) is where versions are shared. Storage can be blocked (private mode) — every access is guarded.
 */
import { autoLayout } from './layout';
import { newPlan, rectRoom, ROOM_TEMPLATES } from './model';
import type { EventBrief, FloorPlan } from './model';

const KEY = 'plajah.floorPlans.v1';

export function listPlans(): FloorPlan[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
export function savePlan(p: FloorPlan) {
  try { const all = listPlans().filter(x => x.id !== p.id); localStorage.setItem(KEY, JSON.stringify([p, ...all].slice(0, 40))); } catch { /* quota / blocked */ }
}
export function deletePlan(id: string) {
  try { localStorage.setItem(KEY, JSON.stringify(listPlans().filter(p => p.id !== id))); } catch { /* blocked */ }
}

/** A ready-to-edit plan from a venue template and an event brief. */
export function starterPlan(templateKey = 'ballroom_mid', brief: Partial<EventBrief> = {}): FloorPlan {
  const t = ROOM_TEMPLATES.find(x => x.key === templateKey) || ROOM_TEMPLATES[2];
  const room = rectRoom(t.label, t.w, t.d, { ceilingFt: t.ceiling });
  return autoLayout(newPlan(brief.title || 'New event', room, brief)).plan;
}

/** Bounded undo/redo over immutable plan snapshots. */
export class History {
  private past: FloorPlan[] = [];
  private future: FloorPlan[] = [];
  constructor(private limit = 80) {}
  push(prev: FloorPlan) { this.past.push(prev); if (this.past.length > this.limit) this.past.shift(); this.future = []; }
  undo(cur: FloorPlan): FloorPlan | null { const p = this.past.pop(); if (!p) return null; this.future.push(cur); return p; }
  redo(cur: FloorPlan): FloorPlan | null { const n = this.future.pop(); if (!n) return null; this.past.push(cur); return n; }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
}
