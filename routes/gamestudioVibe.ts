// routes/gamestudioVibe.ts
//
// Quota-gated server route for Aria Vibe Co-Director (/api/gamestudio/vibe).
//   - Registered signed-in users (admin or staged beta via resolveStudioBetaAccess)
//   - Enforces durable daily quotas via services/usageQuota.ts (bumpQuota(..., failClosed=true))
//     so cloud AI prompting never burns uncapped cost; refunds on error.
//   - Runs AriaVibeDirector and returns ONE validated, atomic undoable Op ready for History & realtime broadcast.

import { Router, type Request, type Response, type RequestHandler } from 'express';
import { AriaVibeDirector, type VibeLlmAdapter } from '../services/gamestudio/ariaVibeDirector';
import { validateProject } from '../services/gamestudio/validate';
import { resolveStudioBetaAccess, studioBetaModeFromEnv, type StudioBetaMode } from '../services/gamestudio/access';
import {
  ARIA_VIBE_FREE_DAILY_LIMIT,
  ARIA_VIBE_PLUS_DAILY_LIMIT,
  bumpQuota,
  refundQuota,
} from '../services/usageQuota';
import type { GameProject, Vec3 } from '../services/gamestudio/schema';
import type { QualityTier } from '../playkit/core/engine';

export interface GameStudioVibeRouteDeps {
  auth: RequestHandler;
  isAdmin: (req: Request) => Promise<boolean>;
  isPaid: (uid: string) => Promise<boolean>;
  betaMode?: () => StudioBetaMode;
  bump?: (kind: string, subject: string, limit: number, failClosed?: boolean) => Promise<boolean>;
  refund?: (kind: string, subject: string) => Promise<unknown>;
  freeLimit?: () => number;
  plusLimit?: () => number;
  llm?: VibeLlmAdapter;
}

const VALID_TIERS: QualityTier[] = ['low', 'medium', 'high', 'ultra', 'desktop-ultra'];

export function createGameStudioVibeRouter(deps: GameStudioVibeRouteDeps): Router {
  const router = Router();
  const director = new AriaVibeDirector({ privateLlm: deps.llm });
  const getBetaMode = deps.betaMode ?? (() => studioBetaModeFromEnv());
  const bump = deps.bump ?? bumpQuota;
  const refund = deps.refund ?? refundQuota;
  const freeLimit = deps.freeLimit ?? ARIA_VIBE_FREE_DAILY_LIMIT;
  const plusLimit = deps.plusLimit ?? ARIA_VIBE_PLUS_DAILY_LIMIT;

  router.post('/', deps.auth, async (req: Request, res: Response) => {
    const uid = String((req as any).uid ?? '');
    if (!uid || (req as any).isAnonymous) {
      return res.status(401).json({ error: 'Sign in with a Plajah account to use Aria Vibe.' });
    }

    const [admin, paid] = await Promise.all([
      deps.isAdmin(req).catch(() => false),
      deps.isPaid(uid).catch(() => false),
    ]);
    const access = resolveStudioBetaAccess({ isAdmin: admin, isPaid: paid, betaMode: getBetaMode() });
    if (!access.admin && !access.beta) {
      return res.status(403).json({ error: 'Plajah Game Studio Vibe Mode is not enabled for this account yet.' });
    }

    const { prompt, project, levelId, anchorPos, targetTier } = req.body || {};
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 800) {
      return res.status(400).json({ error: 'Prompt must be 1 to 800 characters.' });
    }
    if (typeof levelId !== 'string' || !levelId.trim()) {
      return res.status(400).json({ error: 'levelId is required.' });
    }
    const v = validateProject(project);
    if (!v.ok) {
      return res.status(400).json({ error: `Invalid project: ${v.errors[0]?.path} ${v.errors[0]?.message}` });
    }

    const limit = admin ? Number.MAX_SAFE_INTEGER : paid ? plusLimit() : freeLimit();
    const counted = !admin;
    if (counted) {
      const exceeded = await bump('aria_vibe', uid, limit, true);
      if (exceeded) {
        return res.status(429).json({
          error: paid
            ? `Daily Aria Vibe limit reached (${limit}/day). Use Plajah Desktop for unlimited local AI.`
            : `Daily free Aria Vibe limit reached (${limit}/day). Upgrade to Plajah Plus or use Plajah Desktop for unlimited local AI.`,
          limit,
        });
      }
    }

    const safeAnchor: Vec3 | undefined =
      Array.isArray(anchorPos) && anchorPos.length === 3 && anchorPos.every(n => typeof n === 'number' && Number.isFinite(n))
        ? [anchorPos[0], anchorPos[1], anchorPos[2]]
        : undefined;
    const safeTier: QualityTier = VALID_TIERS.includes(targetTier) ? targetTier : 'medium';

    try {
      const result = await director.direct({
        prompt: prompt.trim(),
        project: project as GameProject,
        levelId,
        anchorPos: safeAnchor,
        targetTier: safeTier,
        authorUid: uid,
      });
      if (!result.ok) {
        if (counted) await refund('aria_vibe', uid).catch(() => null);
        return res.status(422).json({ ok: false, summary: result.summary, errors: result.errors ?? [] });
      }
      return res.json({
        ok: true,
        op: result.op,
        summary: result.summary,
        appliedSteps: result.appliedSteps,
        qaNotes: result.qaNotes,
        limit: admin ? null : limit,
      });
    } catch (e: any) {
      if (counted) await refund('aria_vibe', uid).catch(() => null);
      return res.status(500).json({ error: String(e?.message || 'Aria Vibe failed.') });
    }
  });

  return router;
}
