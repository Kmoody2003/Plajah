// routes/actionCouncil.ts
//
// /api/action-council — Server routes for Plajah's Stunt Coordinator & Action Designer Council.
// Works for BOTH Fabula Edit (visual storytelling, storyboards, multi-model prompts) and
// Game Studio / Plajah Games (interactive set pieces, rules, zones, Playkit controllers).
//
// Always performs the Story Intelligence handshake first once the scene scope is known,
// then convenes the 5 specialist seats. Gracefully falls back to the deterministic engine
// when `offline: true` is requested or when cloud AI isn't configured.

import { Router, type Request } from 'express';
import { verifyIdToken } from '../services/firebaseAdminRest';
import { geminiConfigured, geminiGenerate, laneModel } from '../services/ai/geminiLane';
import {
  ACTION_COUNCIL_LIST,
  ACTION_STYLES,
  actionCouncilDeliberateTask,
  actionStoryFleshOutTask,
  buildDeterministicActionSequence,
  buildDeterministicFleshOut,
  normalizeActionSequence,
  normalizeActionStoryFleshOut,
  type ActionMedium,
  type ActionParticipantScope,
  type ActionSceneScope,
  type ActionStyle,
  type StoryIntelActionFleshOut,
} from '../services/actionCouncil';

export interface ActionCouncilRouterDeps {
  callerUid?: (req: Request) => Promise<string | null>;
  generate?: (system: string, user: string) => Promise<string>;
}

const MEDIUMS: ActionMedium[] = ['fabula', 'game', 'hybrid'];

function parseJsonLoose(text: string): any {
  const cleaned = String(text || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  return JSON.parse(match ? match[0] : cleaned);
}

export function sanitizeScope(raw: any): ActionSceneScope | null {
  if (!raw || typeof raw !== 'object') return null;
  const title = String(raw.title ?? '').trim().slice(0, 140);
  const premise = String(raw.premise ?? '').trim().slice(0, 2000);
  if (!title && premise.length < 8) return null;
  const medium: ActionMedium = MEDIUMS.includes(raw.medium) ? raw.medium : 'fabula';
  const actionStyle: ActionStyle = ACTION_STYLES.includes(raw.actionStyle) ? raw.actionStyle : 'martial_duel';
  const participants: ActionParticipantScope[] = (Array.isArray(raw.participants) ? raw.participants : [])
    .slice(0, 8)
    .filter((p: any) => p && typeof p.name === 'string' && p.name.trim())
    .map((p: any) => ({
      id: typeof p.id === 'string' ? p.id.slice(0, 60) : undefined,
      name: String(p.name).trim().slice(0, 80),
      role: ['protagonist', 'antagonist', 'ally', 'rival', 'boss', 'bystander'].includes(p.role) ? p.role : 'protagonist',
      want: typeof p.want === 'string' ? p.want.slice(0, 200) : undefined,
      need: typeof p.need === 'string' ? p.need.slice(0, 200) : undefined,
      fear: typeof p.fear === 'string' ? p.fear.slice(0, 200) : undefined,
      arcInScene: typeof p.arcInScene === 'string' ? p.arcInScene.slice(0, 200) : undefined,
      fightingStyle: typeof p.fightingStyle === 'string' ? p.fightingStyle.slice(0, 200) : undefined,
      injuryOrLimit: typeof p.injuryOrLimit === 'string' ? p.injuryOrLimit.slice(0, 200) : undefined,
      visualLock: typeof p.visualLock === 'string' ? p.visualLock.slice(0, 400) : undefined,
      worldRef: typeof p.worldRef === 'string' ? p.worldRef.slice(0, 100) : undefined,
    }));

  const strList = (v: unknown, max = 8) =>
    (Array.isArray(v) ? v : [])
      .slice(0, max)
      .map((x) => String(x || '').trim().slice(0, 160))
      .filter(Boolean);

  return {
    id: typeof raw.id === 'string' ? raw.id.slice(0, 80) : undefined,
    medium,
    title: title || premise.slice(0, 60),
    location: String(raw.location ?? 'Scene Location').trim().slice(0, 160) || 'Scene Location',
    timeOfDay: typeof raw.timeOfDay === 'string' ? raw.timeOfDay.slice(0, 80) : undefined,
    premise: premise || `Action confrontation in ${String(raw.location ?? 'the location')}.`,
    actionStyle,
    participants,
    environmentHazards: strList(raw.environmentHazards, 8),
    keyProps: strList(raw.keyProps, 8),
    emotionalStake: String(raw.emotionalStake ?? '').trim().slice(0, 320) || 'What the characters risk losing if they yield.',
    targetDurationSec: Number.isFinite(Number(raw.targetDurationSec)) ? Math.max(8, Math.min(180, Math.round(Number(raw.targetDurationSec)))) : undefined,
    interactive: raw.interactive === true || medium === 'game' || medium === 'hybrid',
    sceneId: typeof raw.sceneId === 'string' ? raw.sceneId.slice(0, 80) : undefined,
    levelId: typeof raw.levelId === 'string' ? raw.levelId.slice(0, 80) : undefined,
    storyContext: raw.storyContext && typeof raw.storyContext === 'object'
      ? {
          projectTitle: typeof raw.storyContext.projectTitle === 'string' ? raw.storyContext.projectTitle.slice(0, 160) : undefined,
          logline: typeof raw.storyContext.logline === 'string' ? raw.storyContext.logline.slice(0, 400) : undefined,
          themes: strList(raw.storyContext.themes, 6),
          precedingBeat: typeof raw.storyContext.precedingBeat === 'string' ? raw.storyContext.precedingBeat.slice(0, 320) : undefined,
          followingBeat: typeof raw.storyContext.followingBeat === 'string' ? raw.storyContext.followingBeat.slice(0, 320) : undefined,
          continuityNotes: strList(raw.storyContext.continuityNotes, 10),
          activeThreads: strList(raw.storyContext.activeThreads, 8),
          lightingPlan: typeof raw.storyContext.lightingPlan === 'string' ? raw.storyContext.lightingPlan.slice(0, 260) : undefined,
          environmentLock: typeof raw.storyContext.environmentLock === 'string' ? raw.storyContext.environmentLock.slice(0, 320) : undefined,
        }
      : undefined,
  };
}

export function createActionCouncilRouter(deps: ActionCouncilRouterDeps = {}): Router {
  const caller =
    deps.callerUid ||
    (async (req: Request) => {
      const a = req.headers.authorization;
      return a?.startsWith('Bearer ') ? verifyIdToken(a.slice(7)) : null;
    });
  const generate =
    deps.generate ||
    (async (system: string, user: string) =>
      (
        await geminiGenerate({
          model: laneModel('ACTION_COUNCIL_MODEL'),
          system,
          contents: user,
          json: true,
          maxTokens: 7000,
          temperature: 0.55,
          timeoutMs: 120_000,
        })
      ).text);
  const canUseAi = () => Boolean(deps.generate || geminiConfigured());

  const r = Router();

  r.get('/seats', (_req, res) => {
    res.json({ seats: ACTION_COUNCIL_LIST });
  });

  // Step 1: Story Intelligence handshake — flesh out scope into character & story layers
  r.post('/flesh-out', async (req, res) => {
    const uid = await caller(req).catch(() => null);
    if (!uid) return res.status(401).json({ error: 'Sign in to convene Story Intelligence and the Stunt & Action Council.' });
    const scope = sanitizeScope(req.body?.scope ?? req.body);
    if (!scope) return res.status(400).json({ error: 'Provide a scene scope with a title or premise.' });

    if (req.body?.offline === true || !canUseAi()) {
      return res.json({ fleshOut: buildDeterministicFleshOut(scope), mode: 'deterministic' });
    }
    try {
      const task = actionStoryFleshOutTask(scope);
      const raw = parseJsonLoose(await generate(task.system, task.user));
      return res.json({ fleshOut: normalizeActionStoryFleshOut(raw, scope), mode: 'ai' });
    } catch {
      return res.json({ fleshOut: buildDeterministicFleshOut(scope), mode: 'deterministic' });
    }
  });

  // Step 2: Full Stunt & Action Design Council deliberation -> choreography, Fabula prompts, storyboards & interactive set piece
  r.post('/choreograph', async (req, res) => {
    const uid = await caller(req).catch(() => null);
    if (!uid) return res.status(401).json({ error: 'Sign in to convene the Stunt & Action Council.' });
    const scope = sanitizeScope(req.body?.scope ?? req.body);
    if (!scope) return res.status(400).json({ error: 'Provide a scene scope with a title or premise.' });

    const offline = req.body?.offline === true || !canUseAi();
    let fleshOut: StoryIntelActionFleshOut | undefined =
      req.body?.fleshOut && typeof req.body.fleshOut === 'object'
        ? normalizeActionStoryFleshOut(req.body.fleshOut, scope)
        : undefined;

    if (offline) {
      return res.json({ blueprint: buildDeterministicActionSequence(scope, fleshOut), mode: 'deterministic' });
    }

    try {
      if (!fleshOut) {
        const fTask = actionStoryFleshOutTask(scope);
        fleshOut = normalizeActionStoryFleshOut(parseJsonLoose(await generate(fTask.system, fTask.user)), scope);
      }
      const cTask = actionCouncilDeliberateTask(scope, fleshOut);
      const raw = parseJsonLoose(await generate(cTask.system, cTask.user));
      return res.json({ blueprint: normalizeActionSequence(raw, scope, fleshOut), mode: 'ai' });
    } catch {
      return res.json({ blueprint: buildDeterministicActionSequence(scope, fleshOut), mode: 'deterministic' });
    }
  });

  return r;
}
