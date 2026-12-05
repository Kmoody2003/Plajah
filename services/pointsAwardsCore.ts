/**
 * Points awards — the pure half (no I/O; unit tested). The server half is routes/pointsAwards.ts.
 *
 * users/{uid}.totalPoints is SERVER-ONLY: firestore.rules freezes it for every client write. Each award below
 * is paid by POST /api/points/award/:kind, which re-checks the triggering fact from Firestore itself and pays
 * at most once per award (a claim doc created with exists:false in the same commit as the increment).
 *
 * Awards paid elsewhere on the server (same claim discipline):
 *   • debate win/draw — POST /api/debates/award-points (routes/socialServer.ts, services/socialServerCore.ts)
 */

export type AwardKind = 'welcome' | 'debateChallenge' | 'debateAccepted' | 'debatePost';

export interface AwardSpec {
  points: number;
  /** Max awards of this kind per account per UTC day, or null for one-time awards. */
  dailyCap: number | null;
}

export const AWARDS: Record<AwardKind, AwardSpec> = {
  welcome:         { points: 100, dailyCap: null },
  debateChallenge: { points: 10,  dailyCap: 3 },   // matches DAILY_CHALLENGE_LIMIT in services/debateService.ts
  debateAccepted:  { points: 20,  dailyCap: 10 },
  debatePost:      { points: 5,   dailyCap: 20 },
};

/** A triggering event older than this is not paid: the client claims right after the event, and the window
 *  stops anyone claiming events from before this endpoint existed (those were already paid client-side). */
export const AWARD_FRESH_MS = 60 * 60 * 1000;
/** Tolerated client clock skew for event timestamps written by the client. */
const FUTURE_SKEW_MS = 5 * 60 * 1000;

const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

export function isAwardKind(k: unknown): k is AwardKind {
  return typeof k === 'string' && Object.prototype.hasOwnProperty.call(AWARDS, k);
}

export interface AwardRequest { debateId?: string; postId?: string }

export function parseAwardRequest(kind: AwardKind, body: any): { ok: true; req: AwardRequest } | { ok: false; error: string } {
  const b = body && typeof body === 'object' ? body : {};
  if (kind === 'welcome') return { ok: true, req: {} };
  if (typeof b.debateId !== 'string' || !ID_RE.test(b.debateId)) return { ok: false, error: 'debateId is required.' };
  if (kind === 'debatePost') {
    if (typeof b.postId !== 'string' || !ID_RE.test(b.postId)) return { ok: false, error: 'postId is required.' };
    return { ok: true, req: { debateId: b.debateId, postId: b.postId } };
  }
  return { ok: true, req: { debateId: b.debateId } };
}

/** The Firestore docs a decision needs, read by the server. */
export function factPaths(kind: AwardKind, uid: string, r: AwardRequest): { profile?: string; debate?: string; post?: string } {
  if (kind === 'welcome') return { profile: `users/${uid}` };
  if (kind === 'debatePost') return { debate: `debates/${r.debateId}`, post: `debates/${r.debateId}/posts/${r.postId}` };
  return { debate: `debates/${r.debateId}` };
}

export interface AwardFacts {
  profile?: Record<string, any> | null;
  debate?: Record<string, any> | null;
  post?: Record<string, any> | null;
}

export type AwardDecision =
  | { ok: true; points: number; claimId: string; dailyCap: number | null; profileFields: Record<string, any> }
  | { ok: false; status: number; error: string; alreadyAwarded?: boolean };

function fresh(ts: unknown, now: number): boolean {
  return typeof ts === 'number' && Number.isFinite(ts) && ts <= now + FUTURE_SKEW_MS && now - ts <= AWARD_FRESH_MS;
}

export function decideAward(kind: AwardKind, uid: string, r: AwardRequest, f: AwardFacts, now: number): AwardDecision {
  const { points, dailyCap } = AWARDS[kind];
  const ok = (claimId: string, profileFields: Record<string, any> = {}): AwardDecision => ({ ok: true, points, claimId, dailyCap, profileFields });

  switch (kind) {
    case 'welcome': {
      if (!f.profile) return { ok: false, status: 404, error: 'Profile not found.' };
      // Accounts that saw the welcome achievement before this endpoint existed were paid client-side.
      if (f.profile.welcomeAchievementShown === true) return { ok: false, status: 409, error: 'Already awarded.', alreadyAwarded: true };
      return ok(`welcome_${uid}`, { welcomeAchievementShown: true });
    }
    case 'debateChallenge': {
      const d = f.debate;
      if (!d) return { ok: false, status: 404, error: 'Debate not found.' };
      if (d.challengerId !== uid) return { ok: false, status: 403, error: 'Only the challenger earns this award.' };
      if (!fresh(d.createdAt, now)) return { ok: false, status: 409, error: 'This challenge is too old to award.' };
      return ok(`debateChallenge_${r.debateId}`);
    }
    case 'debateAccepted': {
      const d = f.debate;
      if (!d) return { ok: false, status: 404, error: 'Debate not found.' };
      if (d.defenderId !== uid) return { ok: false, status: 403, error: 'Only the defender earns this award.' };
      if (!['ACTIVE', 'ENDED', 'JUDGED'].includes(d.status)) return { ok: false, status: 409, error: 'The debate has not been accepted.' };
      if (!fresh(d.acceptedAt, now)) return { ok: false, status: 409, error: 'This acceptance is too old to award.' };
      return ok(`debateAccepted_${r.debateId}`);
    }
    case 'debatePost': {
      const d = f.debate, p = f.post;
      if (!d || !p) return { ok: false, status: 404, error: 'Post not found.' };
      if (p.authorId !== uid) return { ok: false, status: 403, error: 'Only the author earns this award.' };
      if (p.isDisqualified === true) return { ok: false, status: 409, error: 'Disqualified posts earn no points.' };
      // The client sets isDisqualified itself, so re-run the civility check for participants here.
      const participant = uid === d.challengerId || uid === d.defenderId;
      if (participant && !checkPostContent(String(p.text ?? '')).ok) return { ok: false, status: 409, error: 'Disqualified posts earn no points.' };
      if (!fresh(p.timestamp, now)) return { ok: false, status: 409, error: 'This post is too old to award.' };
      return ok(`debatePost_${r.debateId}_${r.postId}`);
    }
  }
}

/** UTC day key for the daily cap counter. */
export function dayKey(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

// ── Debate civility check (shared by the client UI and the server award) ──────

// Minimal list — only covers clearest violations; Aria does full review at judgment
const DISQUALIFYING_PATTERNS = [
  /\b(idiot|moron|stupid|dumb|fool|loser|pathetic|ignorant|retard|imbecile)\b/i,
  /\b(shut up|go to hell|go f[^\s]*k yourself|kiss my|f[^\s]*k you)\b/i,
  /\b(racist|sexist|bigot|nazi|fascist)\b.*\byou\b/i,
  // Profanity catch-all (participant posts only)
  /\b(f[u\*]+ck|sh[i\*]+t|b[i\*]+tch|a[s\*]+hole|c[u\*]+nt|d[i\*]+ck)\b/i,
];

export function checkPostContent(text: string): { ok: boolean; reason?: string } {
  for (const re of DISQUALIFYING_PATTERNS) {
    if (re.test(text)) {
      return { ok: false, reason: 'Post contains language that violates civil discourse rules and has been flagged for disqualification.' };
    }
  }
  return { ok: true };
}
