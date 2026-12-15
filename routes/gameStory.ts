// POST /api/gamestudio/breakdown — Story Intelligence turns a story (typed idea, pasted chapter, script)
// into a Game Story breakdown through the Gemini lane. Signed-in users only; the answer is repaired and
// validated by services/gamestudio/story/prompt.ts before it goes back. Nothing is saved here: the Studio
// keeps the breakdown with the project.

import { Router, Request } from 'express';
import { verifyIdToken } from '../services/firebaseAdminRest';
import { geminiConfigured, geminiGenerate, laneModel } from '../services/ai/geminiLane';
import { breakdownPrompt, MAX_STORY_CHARS, parseBreakdown } from '../services/gamestudio/story/prompt';
import { allLevels, type GameStory } from '../services/gamestudio/story/schema';
import type { GameProject, TemplateId } from '../services/gamestudio/schema';
import {
  actionScopeFromGameLevel,
  craftContextFromGameStory,
  crossMediumAdaptTask,
  deterministicBeatDevelopment,
  deterministicCrossMediumAdaptation,
  deterministicStoryDiscovery,
  developStoryBeatTask,
  discoverStoryFromGameProject,
  discoverStoryLayersTask,
  normalizeBeatDevelopment,
  normalizeCrossMediumAdaptation,
  normalizeStoryDiscovery,
} from '../services/storyIntel/storyCraft';

const TEMPLATES = ['auto', 'arena-shooter', 'racer', 'fighter', 'platformer', 'adventure', 'picture-walk', 'party'];

function parseJsonLoose(text: string): any {
  const cleaned = String(text || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  const m = cleaned.match(/\{[\s\S]*\}/);
  return JSON.parse(m ? m[0] : cleaned);
}

export interface GameStoryDeps {
  callerUid?: (req: Request) => Promise<string | null>;
  generate?: (system: string, user: string) => Promise<string>;
}

export function createGameStoryRouter(deps: GameStoryDeps = {}): Router {
  const caller = deps.callerUid || (async (req: Request) => {
    const a = req.headers.authorization;
    return a?.startsWith('Bearer ') ? verifyIdToken(a.slice(7)) : null;
  });
  const generate = deps.generate || (async (system: string, user: string) => (await geminiGenerate({
    model: laneModel('GAME_STORY_MODEL'), system, contents: user, json: true, maxTokens: 8000, temperature: 0.4, timeoutMs: 120_000,
  })).text);
  const r = Router();

  r.post('/breakdown', async (req, res) => {
    const uid = await caller(req).catch(() => null);
    if (!uid) return res.status(401).json({ error: 'Sign in to use Story Intelligence.' });
    if (!deps.generate && !geminiConfigured()) return res.status(503).json({ error: 'The cloud assistant is not configured yet. You can still write a breakdown by hand.' });
    const text = String(req.body?.text ?? '').trim();
    const template = TEMPLATES.includes(req.body?.template) ? req.body.template as TemplateId | 'auto' : 'auto';
    if (text.length < 20) return res.status(400).json({ error: 'Give Story Intelligence a little more story to work with.' });
    if (text.length > MAX_STORY_CHARS) return res.status(413).json({ error: `Stories up to ${MAX_STORY_CHARS.toLocaleString()} characters for now.` });
    try {
      const { system, user } = breakdownPrompt(text, template);
      const answer = await generate(system, user);
      const out = parseBreakdown(answer, { kind: 'idea' });
      if (!out.story) return res.status(422).json({ error: 'Story Intelligence could not shape that into a game. Try again or add more detail.', details: out.errors.slice(0, 8) });
      res.json({ story: out.story, repairs: out.repairs });
    } catch (e: any) {
      res.status(502).json({ error: 'Story Intelligence is busy. Try again in a moment.', detail: String(e?.message ?? e).slice(0, 200) });
    }
  });

  const canUseAi = () => Boolean(deps.generate || geminiConfigured());

  // Live Story Intelligence on Games: discover character arcs, hidden threads, mechanic-story links,
  // and action set-piece opportunities from an existing GameStory OR directly from a live GameProject.
  r.post('/discover', async (req, res) => {
    const uid = await caller(req).catch(() => null);
    if (!uid) return res.status(401).json({ error: 'Sign in to use Story Intelligence.' });
    const rawStory = req.body?.story as GameStory | undefined;
    const rawProject = req.body?.project as GameProject | undefined;
    const creatorAsk = typeof req.body?.creatorAsk === 'string' ? req.body.creatorAsk.trim().slice(0, 500) : undefined;

    let story: GameStory | null = rawStory?.chapters?.length ? rawStory : null;
    let seededStory: GameStory | undefined;
    if (!story && rawProject?.levels?.length) {
      seededStory = discoverStoryFromGameProject(rawProject);
      story = seededStory;
    }
    if (!story) return res.status(400).json({ error: 'Provide a GameStory or GameProject to discover story layers.' });

    const ctx = craftContextFromGameStory(story, creatorAsk);
    if (req.body?.offline === true || !canUseAi()) {
      return res.json({ discovery: deterministicStoryDiscovery(ctx), ...(seededStory ? { seededStory } : {}), mode: 'deterministic' });
    }
    try {
      const task = discoverStoryLayersTask(ctx);
      const raw = parseJsonLoose(await generate(task.system, task.user));
      return res.json({ discovery: normalizeStoryDiscovery(raw, ctx), ...(seededStory ? { seededStory } : {}), mode: 'ai' });
    } catch {
      return res.json({ discovery: deterministicStoryDiscovery(ctx), ...(seededStory ? { seededStory } : {}), mode: 'deterministic' });
    }
  });

  // Live Story Intelligence beat co-crafting: deepen a specific level with subtext, character turn,
  // environmental tells, playable choice + consequence, dialogue barks, and an Action Council scope seed.
  r.post('/develop', async (req, res) => {
    const uid = await caller(req).catch(() => null);
    if (!uid) return res.status(401).json({ error: 'Sign in to use Story Intelligence.' });
    const story = req.body?.story as GameStory | undefined;
    const levelId = String(req.body?.levelId ?? '').trim();
    const ask = typeof req.body?.ask === 'string' ? req.body.ask.trim().slice(0, 500) : undefined;
    if (!story?.chapters?.length || !levelId) return res.status(400).json({ error: 'Provide story and levelId.' });
    const level = allLevels(story).find(l => l.id === levelId);
    if (!level) return res.status(404).json({ error: `No level "${levelId}" in this story.` });

    const ctx = craftContextFromGameStory(story, ask);
    const placeName = story.places.find(p => p.id === level.place)?.name || level.place;
    const participants = level.cast.map(lc => story.cast.find(c => c.id === lc.castId)?.name).filter((x): x is string => !!x);
    const target = { beatId: level.id, title: level.title, currentStory: level.story, beatKind: level.beat, place: placeName, verb: level.verb, participants, ask };
    const actionScopeSeed = actionScopeFromGameLevel(story, level);

    if (req.body?.offline === true || !canUseAi()) {
      const dev = deterministicBeatDevelopment(ctx, target);
      return res.json({ development: { ...dev, actionScopeSeed }, mode: 'deterministic' });
    }
    try {
      const task = developStoryBeatTask(ctx, target);
      const raw = parseJsonLoose(await generate(task.system, task.user));
      const dev = normalizeBeatDevelopment(raw, ctx, target);
      return res.json({ development: { ...dev, actionScopeSeed }, mode: 'ai' });
    } catch {
      const dev = deterministicBeatDevelopment(ctx, target);
      return res.json({ development: { ...dev, actionScopeSeed }, mode: 'deterministic' });
    }
  });

  // Cross-Medium Story Development: translate a game story or beat cleanly into Fabula Edit, Comics, and Worlds.
  r.post('/cross-medium', async (req, res) => {
    const uid = await caller(req).catch(() => null);
    if (!uid) return res.status(401).json({ error: 'Sign in to use Story Intelligence.' });
    const story = req.body?.story as GameStory | undefined;
    const focusLevelId = typeof req.body?.focusLevelId === 'string' ? req.body.focusLevelId.trim() : undefined;
    if (!story?.chapters?.length) return res.status(400).json({ error: 'Provide a GameStory.' });
    const ctx = craftContextFromGameStory(story);
    if (req.body?.offline === true || !canUseAi()) {
      return res.json({ adaptation: deterministicCrossMediumAdaptation(ctx, focusLevelId), mode: 'deterministic' });
    }
    try {
      const task = crossMediumAdaptTask(ctx, focusLevelId);
      const raw = parseJsonLoose(await generate(task.system, task.user));
      return res.json({ adaptation: normalizeCrossMediumAdaptation(raw, ctx, focusLevelId), mode: 'ai' });
    } catch {
      return res.json({ adaptation: deterministicCrossMediumAdaptation(ctx, focusLevelId), mode: 'deterministic' });
    }
  });

  return r;
}
