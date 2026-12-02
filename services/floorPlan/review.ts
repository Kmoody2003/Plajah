/**
 * Client review: versions, a readable change list between versions, comments pinned to a spot on the plan, and
 * approvals — replacing "here's v7_final_FINAL.pdf, reply with changes".
 *
 * Pure logic (testable). Persistence and sharing live in reviewService.ts (a review thread per plan on the
 * existing chat backbone, so the review meeting, the files and the comments are all in one place).
 */
import { fixture } from './fixtures';
import { seatsAt } from './layout';
import { buildBom } from './materials';
import type { FloorPlan, Pt } from './model';

export type ReviewRole = 'PLANNER' | 'CLIENT' | 'VENUE' | 'VENDOR' | 'CREW';

export interface PlanVersion { id: string; number: number; note: string; authorUid: string; authorName: string; createdAt: number; plan: FloorPlan; /** integrity.planFingerprintOf at publish time. */ fingerprint?: string }
export interface PlanComment { id: string; versionId: string; authorUid: string; authorName: string; role: ReviewRole; text: string; at?: Pt; itemId?: string; createdAt: number; resolved?: boolean }
export interface PlanDecision { id: string; versionId: string; authorUid: string; authorName: string; role: ReviewRole; decision: 'APPROVED' | 'CHANGES_REQUESTED'; note?: string; createdAt: number }

export type ReviewEntry =
  | ({ kind: 'VERSION' } & PlanVersion)
  | ({ kind: 'COMMENT' } & PlanComment)
  | ({ kind: 'DECISION' } & PlanDecision);

export interface PlanAttachment { id: string; name: string; url: string; mime: string; size: number; kind: 'VENUE_DIAGRAM' | 'PHOTO' | 'VIDEO' | 'CONTRACT' | 'INSPIRATION' | 'RENDER' | 'EXPORT' | 'OTHER'; addedAt: number }

export interface PlanDiff {
  added: { fixture: string; n: number }[];
  removed: { fixture: string; n: number }[];
  moved: number;
  briefChanges: string[];
  seatsDelta: number;
  costDelta: number;
  lines: string[];
}

const label = (fid: string) => fixture(fid).name;

export function diffPlans(a: FloorPlan, b: FloorPlan): PlanDiff {
  const count = (p: FloorPlan) => { const m = new Map<string, number>(); for (const i of p.items) m.set(i.fixtureId, (m.get(i.fixtureId) || 0) + 1); return m; };
  const ca = count(a), cb = count(b);
  const added: PlanDiff['added'] = [], removed: PlanDiff['removed'] = [];
  for (const k of new Set([...ca.keys(), ...cb.keys()])) {
    const d = (cb.get(k) || 0) - (ca.get(k) || 0);
    if (d > 0) added.push({ fixture: k, n: d }); else if (d < 0) removed.push({ fixture: k, n: -d });
  }
  const byId = new Map(a.items.map(i => [i.id, i]));
  let moved = 0;
  for (const i of b.items) { const o = byId.get(i.id); if (o && (Math.hypot(o.x - i.x, o.y - i.y) > 0.5 || Math.abs(o.rot - i.rot) > 1)) moved++; }
  const briefChanges: string[] = [];
  const ba = a.brief as any, bb = b.brief as any;
  const nice: Record<string, string> = { guestCount: 'Guest count', style: 'Layout style', service: 'Service', tableFixtureId: 'Tables', chairFixtureId: 'Chairs', linenColor: 'Linen colour', linenFabric: 'Linen fabric', linenDrop: 'Linen drop', accentColor: 'Accent colour', theme: 'Theme', budgetTier: 'Décor tier', regionKey: 'Region', budgetUsd: 'Budget' };
  for (const k of Object.keys(nice)) if (ba[k] !== bb[k]) {
    const fmt = (v: any) => (k.endsWith('FixtureId') && v ? label(v) : String(v));
    briefChanges.push(`${nice[k]}: ${fmt(ba[k])} → ${fmt(bb[k])}`);
  }
  for (const k of new Set([...Object.keys(ba.features || {}), ...Object.keys(bb.features || {})])) {
    if (JSON.stringify(ba.features?.[k]) !== JSON.stringify(bb.features?.[k])) briefChanges.push(`${k}: ${ba.features?.[k] ?? '—'} → ${bb.features?.[k] ?? '—'}`);
  }
  const seats = (p: FloorPlan) => p.items.reduce((n, i) => n + seatsAt(i), 0);
  const seatsDelta = seats(b) - seats(a);
  const costDelta = Math.round(buildBom(b).total - buildBom(a).total);
  const lines = [
    ...briefChanges,
    ...added.map(x => `+ ${x.n} × ${label(x.fixture)}`),
    ...removed.map(x => `− ${x.n} × ${label(x.fixture)}`),
    ...(moved ? [`${moved} item(s) moved`] : []),
    ...(seatsDelta ? [`Seats ${seatsDelta > 0 ? '+' : ''}${seatsDelta}`] : []),
    ...(costDelta ? [`Estimate ${costDelta > 0 ? '+' : '−'}$${Math.abs(costDelta).toLocaleString()}`] : []),
  ];
  return { added, removed, moved, briefChanges, seatsDelta, costDelta, lines };
}

export interface ReviewState {
  versions: PlanVersion[];
  latest?: PlanVersion;
  comments: PlanComment[];
  openComments: number;
  decisions: PlanDecision[];
  /** Status of the latest version: approved by a client/venue with no newer change requests. */
  status: 'DRAFT' | 'IN_REVIEW' | 'CHANGES_REQUESTED' | 'APPROVED';
  approvedBy: string[];
}

export function reviewState(entries: ReviewEntry[]): ReviewState {
  const versions = entries.filter((e): e is { kind: 'VERSION' } & PlanVersion => e.kind === 'VERSION').sort((a, b) => a.number - b.number);
  const comments = entries.filter((e): e is { kind: 'COMMENT' } & PlanComment => e.kind === 'COMMENT').sort((a, b) => a.createdAt - b.createdAt);
  const decisions = entries.filter((e): e is { kind: 'DECISION' } & PlanDecision => e.kind === 'DECISION').sort((a, b) => a.createdAt - b.createdAt);
  const latest = versions[versions.length - 1];
  if (!latest) return { versions, comments, openComments: 0, decisions, status: 'DRAFT', approvedBy: [] };
  const onLatest = decisions.filter(d => d.versionId === latest.id);
  // Latest decision per person wins.
  const per = new Map<string, PlanDecision>(); for (const d of onLatest) per.set(d.authorUid, d);
  const finals = [...per.values()];
  const approvedBy = finals.filter(d => d.decision === 'APPROVED' && d.role !== 'PLANNER').map(d => d.authorName);
  const status = finals.some(d => d.decision === 'CHANGES_REQUESTED') ? 'CHANGES_REQUESTED' : approvedBy.length ? 'APPROVED' : 'IN_REVIEW';
  return { versions, latest, comments, openComments: comments.filter(c => !c.resolved && c.versionId === latest.id).length, decisions, status, approvedBy };
}

/** What each role may do in a shared plan. */
export const ROLE_CAN: Record<ReviewRole, { edit: boolean; comment: boolean; approve: boolean; seePrices: boolean }> = {
  PLANNER: { edit: true, comment: true, approve: false, seePrices: true },
  CLIENT: { edit: false, comment: true, approve: true, seePrices: true },
  VENUE: { edit: false, comment: true, approve: true, seePrices: false },
  VENDOR: { edit: false, comment: true, approve: false, seePrices: false },
  CREW: { edit: false, comment: false, approve: false, seePrices: false },
};
