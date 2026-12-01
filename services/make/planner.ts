// services/make/planner.ts — turn what the user said into a plan of steps. Pure except planRequest's lane.
// Order: on-device model (Gemma via the desktop app) → cloud text lane → rules. Whatever a model returns
// is clamped to the catalog, so a model can never invent an engine, a price or a duration.

import { ENGINES, getEngine } from '../genCloud/catalog';
import type { Aspect, MakeContext, MakePlan, MakeStep, StepKind } from './types';
import { parsePartRequest, partCatalogLine, partStep, seedFor, wantsPart } from './parts';
import { normalizeParams } from '../../playkit/parts/build';
import { getFamily } from '../../playkit/parts/registry';

const KINDS: StepKind[] = ['image', 'edit', 'video', 'voice', 'music', 'place', 'part'];
const ROOMS_THAT_PLACE = new Set(['fabula', 'chora', 'tela']);
const NUM_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, a: 1, an: 1, single: 1, couple: 2, few: 3 };

const has = (t: string, re: RegExp) => re.test(t);

function numberBefore(t: string, nouns: string): number | undefined {
  const m = t.match(new RegExp(`\\b(\\d+|one|two|three|four|a|an|single|couple|few)\\s+(?:\\w+\\s+)?(?:${nouns})`));
  if (!m) return undefined;
  return /^\d+$/.test(m[1]) ? Number(m[1]) : NUM_WORDS[m[1]];
}

function aspectFrom(t: string, ctx: MakeContext): Aspect | undefined {
  const m = t.match(/\b(1:1|16:9|9:16|4:3|3:4|4:5)\b/);
  if (m) return m[1] as Aspect;
  if (has(t, /\b(vertical|portrait|story|reel|tiktok|phone)\b/)) return '9:16';
  if (has(t, /\bsquare\b/)) return '1:1';
  if (has(t, /\b(widescreen|landscape|cinematic|banner)\b/)) return '16:9';
  return ctx.aspect;
}

function moveFrom(t: string): MakeStep['move'] {
  if (has(t, /push(ing)?[- ]?in|dolly in|zoom in|slow push/)) return 'push_in';
  if (has(t, /pull(ing)?[- ]?(out|back)|zoom out/)) return 'pull_out';
  if (has(t, /pan(ning)? left/)) return 'pan_left';
  if (has(t, /pan(ning)?( right)?\b/)) return 'pan_right';
  if (has(t, /orbit|circle around/)) return 'orbit';
  return undefined;
}

/** Snap seconds to what the engine allows (closest, ties go longer). */
export function snapSeconds(engineId: string, want?: number): number | undefined {
  const d = getEngine(engineId)?.durations;
  if (!d?.length) return want;
  if (!want) return d.includes(6) ? 6 : d[0];
  return [...d].sort((a, b) => Math.abs(a - want) - Math.abs(b - want) || b - a)[0];
}

const STOP_END = /^(the|a|an|of|for|to|in|on|at|under|over|with|and|but|from|this|my|our)$/i;

function titleFrom(text: string): string {
  const clause = text.split(/[,.;:!?]/)[0] || text;
  let words = clause.replace(/^(i (need|want)|make( me)?|can you( make)?|please|give me|create|generate|add|put|let's (make|do)|we need)\s+/i, '')
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ').split(/\s+/).filter(Boolean).slice(0, 7);
  while (words.length > 1 && STOP_END.test(words[words.length - 1])) words = words.slice(0, -1);
  const s = words.join(' ');
  return s ? s[0].toUpperCase() + s.slice(1) : 'New make';
}

const quoted = (text: string) => text.match(/["“](.+?)["”]/)?.[1];

/** The deterministic planner. Always returns a plan (at least one step). */
export function ruleParse(text: string, ctx: MakeContext): MakePlan {
  const raw = text.trim();
  const t = raw.toLowerCase();
  // a game part ("rune-etched bone dagger, 40 cm") is written as code, not generated as a picture
  if (wantsPart(raw, ctx.source)) {
    const req = parsePartRequest(raw)!;
    const notes = req.notes.length ? ` ${req.notes.join(' ')}` : '';
    return {
      title: req.label, steps: [partStep('s1', req)], plannedBy: 'rules',
      reply: `I'll build the ${req.label.toLowerCase()} from code on this device: free, checked for holes, budget and sockets, then saved as a GLB.${notes}`,
    };
  }
  const aspect = aspectFrom(t, ctx);
  const steps: MakeStep[] = [];
  let n = 0;
  const id = () => `s${++n}`;
  const ref = ctx.refImageUrl ? ` Match the look of ${ctx.refLabel || 'the selected frame'}.` : '';

  const wantsVideo = has(t, /\b(video|clip|shot|footage|animate|animation|motion|moving|b-?roll|\d+\s*(s|sec|secs|seconds)\b)/) || !!moveFrom(t);
  const wantsMusic = has(t, /\b(pads?|beats?|loops?|music|drums?|bass ?lines?|melod(y|ies)|chords?|songs?|beds?|stingers?|intro music|underscore)\b/);
  const wantsVoice = has(t, /\b(voice ?over|voice|narrat\w*|read (this|it|out)|say|speak|announce\w*)\b/) && !wantsMusic;
  const wantsEdit = has(t, /\b(upscale|variations?|expand|outpaint|relight|remove (the )?background|sharpen)\b/);
  const pro = has(t, /\b(detailed|high[- ]quality|hq|pro|print|poster|flyer)\b/);

  if (wantsMusic) {
    // "a pad" still gets three options to choose from (free on the PC); a real number is honoured.
    const asked = numberBefore(t, 'pads?|loops?|beats?|ideas?|options?|versions?|takes?');
    const count = Math.min(4, asked && asked > 1 ? asked : 3);
    const bars = Number(t.match(/(\d+)\s*bars?/)?.[1]) || ctx.bars || 8;
    const key = ctx.key ? `, ${ctx.key}` : '';
    const bpm = ctx.bpm ? `, ${ctx.bpm} BPM` : '';
    steps.push({ id: id(), kind: 'music', label: `${count} ${count === 1 ? 'idea' : 'ideas'}, ${bars} bars${key}${bpm}`, prompt: raw, count });
  } else if (wantsVoice && !wantsVideo) {
    const say = quoted(raw) ?? raw;
    steps.push({ id: id(), kind: 'voice', label: 'Read it in a warm narrator voice', prompt: say, engine: has(t, /studio|premium|broadcast/) ? 'voice-studio' : 'voice' });
  } else if (wantsEdit && ctx.refImageUrl) {
    const what = t.match(/\b(upscale|variations?|expand|outpaint|relight|remove (?:the )?background|sharpen)\b/)?.[1] ?? 'edit';
    steps.push({ id: id(), kind: 'edit', label: `${what[0].toUpperCase()}${what.slice(1)} ${ctx.refLabel || 'the selected image'}`, prompt: raw, engine: 'edit-image', count: 1, aspect });
  } else if (wantsVideo) {
    const withSound = has(t, /\b(with (sound|audio)|dialogue|sound effects|sfx|ambien\w+ sound)\b/);
    const engine = has(t, /\b4k\b/) ? 'cinema-4k' : withSound ? 'cinema' : has(t, /\b(lite|draft|quick|rough)\b/) ? 'motion-lite' : 'motion';
    const want = Number(t.match(/(\d+)\s*(s|sec|secs|seconds)\b/)?.[1]) || undefined;
    const seconds = snapSeconds(engine, want);
    const resolution = engine === 'cinema-4k' ? '4k' : has(t, /\b720p?\b/) && engine.startsWith('motion') ? '720p' : '1080p';
    const straight = has(t, /\b(no stills|skip (the )?stills|straight to video|just the video)\b/);
    let from: string | undefined;
    if (ctx.refImageUrl && has(t, /\b(this|selected|my) (frame|image|photo|still)\b/)) {
      // animate what the room has selected — no stills step
    } else if (!straight) {
      from = id();
      steps.push({ id: from, kind: 'image', label: '4 stills to pick a frame', prompt: raw + ref, engine: 'spark-image', count: 4, aspect: aspect ?? '16:9' });
    }
    const move = moveFrom(t);
    const moveWord = move ? ` ${move.replace('_', '-')}` : '';
    steps.push({
      id: id(), kind: 'video', label: `${from ? 'Animate your pick' : 'Make the clip'}, ${seconds} s${moveWord}, ${resolution}`,
      prompt: raw + ref, engine, seconds, resolution, aspect: aspect ?? '16:9', move, fromStep: from,
    });
  } else {
    const count = Math.min(4, numberBefore(t, 'images?|photos?|pictures?|stills?|options?|versions?|ideas?|shots?|frames?|posters?|flyers?') ?? 4);
    steps.push({
      id: id(), kind: 'image', label: `${count} ${count === 1 ? 'image' : 'images'}${aspect ? ` · ${aspect}` : ''}`,
      prompt: raw + ref, engine: pro ? 'pro-image' : 'spark-image', count, aspect,
    });
  }

  if (ROOMS_THAT_PLACE.has(ctx.source) && steps.length) {
    const last = steps[steps.length - 1];
    const where = ctx.placeTarget ?? (ctx.source === 'fabula' ? 'the timeline at the playhead' : ctx.source === 'chora' ? 'the empty track' : 'the page');
    steps.push({ id: id(), kind: 'place', label: `Place your pick on ${where}`, prompt: '', fromStep: last.id });
  }

  const what = steps[0].kind === 'music' ? 'some ideas' : steps.some(s => s.kind === 'video') ? 'the shot' : steps[0].kind === 'voice' ? 'the read' : 'a few options';
  const look = ctx.refImageUrl ? ` I took the look from ${ctx.refLabel || 'your selection'}.` : ctx.key ? ` I matched ${ctx.key}${ctx.bpm ? ` at ${ctx.bpm} BPM` : ''}.` : '';
  return { title: titleFrom(raw), reply: `Here's how I'll make ${what}.${look} Change anything before I run it.`, steps, plannedBy: 'rules' };
}

// ── model planner contract ────────────────────────────────────────────────────────────────────

export function plannerPrompt(text: string, ctx: MakeContext): { system: string; user: string } {
  const engines = ENGINES.filter(e => !e.adultOnly).map(e =>
    `${e.id} (${e.kind}${e.durations ? `, seconds ${e.durations.join('/')}` : ''}${e.resolutions ? `, ${e.resolutions.join('/')}` : ''})`).join('; ');
  const system = [
    'You plan creative generation for Plajah. Reply with JSON only:',
    '{"title": string (≤6 words), "reply": string (one friendly sentence), "steps": [{"id":"s1","kind":"image|edit|video|voice|music|place","label": string (≤10 words),"prompt": string,"engine"?: string,"count"?: 1-4,"seconds"?: number,"resolution"?: "720p|1080p|4k","aspect"?: "1:1|16:9|9:16|4:3|3:4|4:5","move"?: "push_in|pull_out|pan_left|pan_right|orbit|static","fromStep"?: string}]}',
    `Engines: ${engines}. Music has no engine (made on the user's PC).`,
    `Game parts (3D props, weapons, cosmetics) use kind "part" with "part": {"family","params"} and no engine. Families: ${partCatalogLine()}.`,
    'Prefer few steps. For a video, first make 4 stills to pick a frame, then animate the pick (fromStep), unless the user says otherwise.',
    'If the room can place results (fabula, chora, tela), end with a "place" step whose fromStep is the last step.',
    'Never invent prices. Never name model providers.',
  ].join('\n');
  const user = `Room: ${JSON.stringify(ctx)}\nRequest: ${text}`;
  return { system, user };
}

/** Validate and clamp a model's plan. Returns null when it is unusable (caller falls back to rules). */
export function parsePlanJson(reply: string, ctx: MakeContext): MakePlan | null {
  const json = reply.match(/\{[\s\S]*\}/)?.[0];
  if (!json) return null;
  let p: any;
  try { p = JSON.parse(json); } catch { return null; }
  if (!p || !Array.isArray(p.steps) || !p.steps.length || p.steps.length > 6) return null;
  const seen = new Set<string>();
  const steps: MakeStep[] = [];
  for (const [i, s] of p.steps.entries()) {
    if (!s || !KINDS.includes(s.kind)) return null;
    const id = typeof s.id === 'string' && /^[\w-]{1,12}$/.test(s.id) && !seen.has(s.id) ? s.id : `s${i + 1}`;
    const step: MakeStep = { id, kind: s.kind, label: String(s.label || s.kind).slice(0, 80), prompt: String(s.prompt || '').slice(0, 2000) };
    if (s.kind === 'part') {
      const fam = getFamily(String(s.part?.family ?? ''));
      if (!fam) return null;
      const seed = Number.isFinite(Number(s.part?.seed)) ? Math.floor(Number(s.part.seed)) >>> 0 : seedFor(`${fam.id} ${step.label}`);
      step.part = { family: fam.id, params: normalizeParams(fam, s.part?.params && typeof s.part.params === 'object' ? s.part.params : {}), seed };
      seen.add(id);
      steps.push(step);
      continue;
    }
    const engineKind = s.kind === 'edit' ? 'image' : s.kind;
    if (s.kind === 'edit') step.engine = 'edit-image';
    else if (s.kind !== 'music' && s.kind !== 'place') {
      const e = getEngine(String(s.engine || ''));
      step.engine = e && e.kind === engineKind && !e.adultOnly ? e.id : ENGINES.find(x => x.kind === engineKind && !x.adultOnly)!.id;
    }
    if (s.count !== undefined) step.count = Math.max(1, Math.min(4, Math.round(Number(s.count)) || 1));
    if (step.kind === 'video' && step.engine) {
      step.seconds = snapSeconds(step.engine, Number(s.seconds) || undefined);
      const res = getEngine(step.engine)?.resolutions ?? [];
      step.resolution = res.includes(s.resolution) ? s.resolution : res.includes('1080p') ? '1080p' : res[0];
    }
    if (['1:1', '16:9', '9:16', '4:3', '3:4', '4:5'].includes(s.aspect)) step.aspect = s.aspect;
    else if (ctx.aspect && (step.kind === 'image' || step.kind === 'video')) step.aspect = ctx.aspect;
    if (['push_in', 'pull_out', 'pan_left', 'pan_right', 'orbit', 'static'].includes(s.move)) step.move = s.move;
    if (typeof s.fromStep === 'string' && seen.has(s.fromStep)) step.fromStep = s.fromStep;
    if (step.kind === 'place' && !step.fromStep) step.fromStep = steps[steps.length - 1]?.id;
    if (step.kind === 'place' && !step.fromStep) return null;
    seen.add(id);
    steps.push(step);
  }
  return {
    title: String(p.title || titleFrom('')).slice(0, 60),
    reply: String(p.reply || "Here's the plan. Change anything before I run it.").slice(0, 240),
    steps, plannedBy: 'cloud',
  };
}

export type PlannerLane = (system: string, user: string) => Promise<string>;

/** Model first (device or cloud lane), rules when there is no lane or the model's plan is unusable. */
export async function planRequest(text: string, ctx: MakeContext, lane?: { fn: PlannerLane; kind: 'device' | 'cloud' }): Promise<MakePlan> {
  if (lane) {
    try {
      const { system, user } = plannerPrompt(text, ctx);
      const plan = parsePlanJson(await lane.fn(system, user), ctx);
      if (plan) return { ...plan, plannedBy: lane.kind };
    } catch { /* fall through to rules */ }
  }
  return ruleParse(text, ctx);
}

// ── follow-ups ("use the second one", "make it 4 seconds") ────────────────────────────────────

export interface Revision { plan: MakePlan; pick?: { stepId: string; index: number }; mode?: 'auto' | 'local' | 'cloud'; understood: boolean; note?: string }

const ORDINALS: Record<string, number> = { first: 0, '1st': 0, second: 1, '2nd': 1, third: 2, '3rd': 2, fourth: 3, '4th': 3, last: -1 };

export function revisePlan(plan: MakePlan, text: string): Revision {
  const t = text.toLowerCase();
  let steps = plan.steps.map(s => ({ ...s }));
  let understood = false;
  const notes: string[] = [];
  let pick: Revision['pick'];
  let mode: Revision['mode'];

  const ord = t.match(/\b(first|1st|second|2nd|third|3rd|fourth|4th|last)\b(?: one| image| still| take| option)?/);
  if (ord && has(t, /\b(use|pick|take|go with|choose|i like)\b/)) {
    const multi = steps.find(s => (s.count ?? 1) > 1) ?? steps[0];
    const n = multi.count ?? 1;
    const idx = ORDINALS[ord[1]] < 0 ? n - 1 : Math.min(ORDINALS[ord[1]], n - 1);
    pick = { stepId: multi.id, index: idx };
    understood = true; notes.push(`Picked #${idx + 1}`);
  }
  const sec = t.match(/(\d+)\s*(s|sec|secs|seconds)\b/);
  if (sec) {
    for (const s of steps) if (s.kind === 'video' && s.engine) {
      s.seconds = snapSeconds(s.engine, Number(sec[1]));
      s.label = s.label.replace(/\d+ s\b/, `${s.seconds} s`);
      understood = true; notes.push(`${s.seconds} seconds`);
    }
  }
  const asp = aspectFrom(t, { source: 'app' });
  if (asp && has(t, /\b(make it|switch|change|go|vertical|square|portrait|widescreen|landscape|\d+:\d+)\b/)) {
    for (const s of steps) if (s.kind === 'image' || s.kind === 'video') s.aspect = asp;
    understood = true; notes.push(asp);
  }
  if (has(t, /\b(no stills|skip (the )?stills|straight to video)\b/)) {
    const still = steps.find(s => s.kind === 'image' && steps.some(v => v.kind === 'video' && v.fromStep === s.id));
    if (still) {
      steps = steps.filter(s => s.id !== still.id).map(s => s.fromStep === still.id ? { ...s, fromStep: undefined, label: s.label.replace('Animate your pick', 'Make the clip') } : s);
      understood = true; notes.push('No stills');
    }
  }
  const cnt = t.match(/\b(\d|one|two|three|four)\s+(images?|stills?|options?|versions?|ideas?)\b/);
  if (cnt) {
    const n = /^\d$/.test(cnt[1]) ? Number(cnt[1]) : NUM_WORDS[cnt[1]];
    const s = steps.find(x => x.kind === 'image' || x.kind === 'music');
    if (s && n >= 1 && n <= 4) { s.count = n; s.label = s.label.replace(/^\d+/, String(n)); understood = true; notes.push(`${n} options`); }
  }
  for (const s of steps) if (s.kind === 'part' && s.part) {
    if (has(t, /\b((another|different|new) (one|take|version|variant)|reroll|re-roll)\b/)) { s.part = { ...s.part, seed: (s.part.seed + 1) >>> 0 }; understood = true; notes.push('New take'); }
    const size = t.match(/(\d+(?:\.\d+)?)\s*(cm|mm|m)\b/);
    const fam = getFamily(s.part.family);
    if (size && fam) {
      const key = ({ bow: 'span', pauldron: 'size', clasp: 'size', chest: 'width', lantern: 'height' } as Record<string, string>)[fam.id] ?? 'length';
      const m = Number(size[1]) / (size[2] === 'cm' ? 100 : size[2] === 'mm' ? 1000 : 1);
      s.part = { ...s.part, params: normalizeParams(fam, { ...s.part.params, [key]: m }) };
      s.label = `Build ${(fam.name?.(s.part.params) ?? fam.label).toLowerCase()} from code · checked + GLB`;
      understood = true; notes.push(`${Math.round(m * 100)} cm`);
    }
  }
  if (has(t, /\b(on (my|this) (pc|computer|machine)|locally|local only|free only)\b/)) { mode = 'local'; understood = true; notes.push('This PC'); }
  else if (has(t, /\b(use (the )?cloud|in the cloud|best quality)\b/)) { mode = 'cloud'; understood = true; notes.push('Cloud'); }
  if (has(t, /\b(higher quality|more detail|pro)\b/)) {
    for (const s of steps) if (s.engine === 'spark-image') s.engine = 'pro-image';
    understood = true; notes.push('Pro Image');
  }
  return { plan: { ...plan, steps }, pick, mode, understood, note: notes.join(' · ') || undefined };
}
