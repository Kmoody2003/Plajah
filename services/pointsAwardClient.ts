// Ask the server to pay a points award (routes/pointsAwards.ts). users/{uid}.totalPoints is server-only, so the
// client never writes it; the server re-checks the triggering fact and pays each award at most once.
// Best-effort: never throws; a refused or failed claim simply pays nothing.
import { auth } from './firebase';
import type { AwardKind } from './pointsAwardsCore';

export interface AwardResult { awarded: boolean; points?: number; alreadyAwarded?: boolean }

export async function claimPointsAward(kind: AwardKind, body: { debateId?: string; postId?: string } = {}): Promise<AwardResult | null> {
  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return null;
    const res = await fetch(`/api/points/award/${kind}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    if (!res.ok) return null;
    const j: any = await res.json().catch(() => ({}));
    return { awarded: j.awarded === true, points: j.points, alreadyAwarded: j.alreadyAwarded === true };
  } catch { return null; }
}
