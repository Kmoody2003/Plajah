// components/gamestudio/GameActionCouncilTab.tsx
//
// Stunt Coordinator & Action Designer Council inside Game Studio's Story room.
// Lets creators pick any level from their GameStory, flesh out character & story
// stakes with Story Intelligence, convene the 5-seat Stunt & Action Council,
// inspect storyboards & Fabula prompts, and program the interactive set piece
// directly into a playable GameProject level via one undoable Op batch!

import React, { useEffect, useMemo, useState } from 'react';
import { Check, Clapperboard, Code2, Copy, Flame, Hammer, Sparkles, Swords } from 'lucide-react';
import type { Op } from '../../services/gamestudio/ops';
import type { GameProject } from '../../services/gamestudio/schema';
import { ruleSentence } from '../../services/gamestudio/rules';
import { allLevels, type GameStory } from '../../services/gamestudio/story/schema';
import { builtLevelId, storyNames } from '../../services/gamestudio/story/build';
import {
  ACTION_COUNCIL_SEATS,
  ACTION_STYLES,
  buildDeterministicActionSequence,
  buildDeterministicFleshOut,
  buildSetPieceOps,
  compileInteractiveSetPiece,
  type ActionSceneScope,
  type ActionSequenceBlueprint,
  type ActionStyle,
  type StoryIntelActionFleshOut,
} from '../../services/actionCouncil';
import { actionScopeFromGameLevel } from '../../services/storyIntel/storyCraft';

const C = {
  line: 'rgba(255,255,255,.08)',
  text: 'rgba(255,255,255,.88)',
  dim: 'rgba(255,255,255,.54)',
  accent: '#38bdf8',
  rose: '#fb7185',
  purple: '#c084fc',
  ok: '#4ade80',
  field: '#0d0c12',
};

const STYLE_LABEL: Record<ActionStyle, string> = {
  martial_duel: 'Martial Duel',
  brawl: 'Close-Quarters Brawl',
  chase: 'Pursuit / Chase',
  stealth_ambush: 'Stealth Ambush',
  boss_encounter: 'Boss Encounter',
  disaster_escape: 'Disaster Escape',
  aerial_vehicle: 'Vehicle / Aerial',
  gun_fu: 'Tactical / Gun-Fu',
  environmental_action: 'Environmental Set Piece',
};

async function authToken(): Promise<string | undefined> {
  try {
    return await (await import('../../services/firebase')).auth.currentUser?.getIdToken();
  } catch {
    return undefined;
  }
}

async function callActionCouncilApi<T>(path: string, body: unknown): Promise<T | null> {
  const token = await authToken();
  if (!token) return null;
  try {
    const res = await fetch(`/api/action-council${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export interface GameActionCouncilTabProps {
  story: GameStory;
  project: GameProject;
  initialLevelId?: string;
  apply: (op: Op) => boolean;
  onOpenLevel: (levelId: string) => void;
}

export function GameActionCouncilTab({
  story,
  project,
  initialLevelId,
  apply,
  onOpenLevel,
}: GameActionCouncilTabProps) {
  const levels = useMemo(() => allLevels(story), [story]);
  const [storyLevelId, setStoryLevelId] = useState(initialLevelId || levels[0]?.id || '');
  useEffect(() => {
    if (initialLevelId) setStoryLevelId(initialLevelId);
  }, [initialLevelId]);

  const level = levels.find((l) => l.id === storyLevelId) || levels[0];
  const baseScope = useMemo<ActionSceneScope | null>(
    () => (level ? actionScopeFromGameLevel(story, level) : null),
    [story, level],
  );

  const [actionStyle, setActionStyle] = useState<ActionStyle>(baseScope?.actionStyle || 'boss_encounter');
  const [premise, setPremise] = useState(baseScope?.premise || '');
  const [stake, setStake] = useState(baseScope?.emotionalStake || '');
  const [hazards, setHazards] = useState((baseScope?.environmentHazards || []).join(', '));
  const [propsText, setPropsText] = useState((baseScope?.keyProps || []).join(', '));

  useEffect(() => {
    if (!baseScope) return;
    setActionStyle(baseScope.actionStyle);
    setPremise(baseScope.premise);
    setStake(baseScope.emotionalStake);
    setHazards(baseScope.environmentHazards.join(', '));
    setPropsText(baseScope.keyProps.join(', '));
  }, [level?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const savedPieces = story.actionSetPieces || [];
  const [fleshOut, setFleshOut] = useState<StoryIntelActionFleshOut | null>(null);
  const [blueprint, setBlueprint] = useState<ActionSequenceBlueprint | null>(
    () => savedPieces.find((p) => p.scope.levelId === level?.id) || savedPieces[0] || null,
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [showCode, setShowCode] = useState(false);
  const [showPrompts, setShowPrompts] = useState(false);

  const names = useMemo(() => storyNames(story, project), [story, project]);

  const currentScope = (): ActionSceneScope | null => {
    if (!baseScope) return null;
    return {
      ...baseScope,
      actionStyle,
      premise: premise.trim() || baseScope.premise,
      emotionalStake: stake.trim() || baseScope.emotionalStake,
      environmentHazards: hazards.split(',').map((s) => s.trim()).filter(Boolean),
      keyProps: propsText.split(',').map((s) => s.trim()).filter(Boolean),
      interactive: true,
    };
  };

  const runFleshOut = async (): Promise<StoryIntelActionFleshOut | null> => {
    const scope = currentScope();
    if (!scope) return null;
    setBusy('Story Intelligence is fleshing out the character & story stakes…');
    setMsg(null);
    const apiRes = await callActionCouncilApi<{ fleshOut: StoryIntelActionFleshOut }>('/flesh-out', { scope });
    const fo = apiRes?.fleshOut ?? buildDeterministicFleshOut(scope);
    setFleshOut(fo);
    setBusy(null);
    return fo;
  };

  const runCouncil = async () => {
    const scope = currentScope();
    if (!scope) return;
    const fo = fleshOut ?? (await runFleshOut());
    if (!fo) return;
    setBusy('Stunt Coordinator & Action Designer Council is choreographing the set piece…');
    setMsg(null);
    const apiRes = await callActionCouncilApi<{ blueprint: ActionSequenceBlueprint }>('/choreograph', { scope, fleshOut: fo });
    const bp = apiRes?.blueprint ?? buildDeterministicActionSequence(scope, fo);
    setBlueprint(bp);
    setBusy(null);

    // Persist on the GameStory (undoable via setStory)
    const nextPieces = [bp, ...(story.actionSetPieces || []).filter((x) => x.id !== bp.id)].slice(0, 20);
    const nextStory: GameStory = {
      ...story,
      updatedAt: Date.now(),
      actionSetPieces: nextPieces,
      chapters: story.chapters.map((ch) => ({
        ...ch,
        levels: ch.levels.map((l) =>
          l.id === level?.id
            ? { ...l, storyLayers: { ...(l.storyLayers || {}), setPieceId: bp.id } }
            : l,
        ),
      })),
    };
    apply({ op: 'setStory', story: nextStory, label: `Action Council choreographed "${bp.title}"` });
    setMsg(`Choreographed ${bp.beats.length} beats, storyboards, Fabula prompts, and interactive set-piece logic.`);
  };

  const programIntoLevel = () => {
    if (!blueprint) return;
    const program = blueprint.interactiveProgram ?? compileInteractiveSetPiece(blueprint);
    const builtId = level ? builtLevelId(level.id) : '';
    const targetLevel =
      project.levels.find((l) => l.id === builtId) ||
      project.levels.find((l) => l.id === level?.id) ||
      project.levels.find((l) => l.id === project.startLevel) ||
      project.levels[0];
    if (!targetLevel) {
      setMsg('No target level found in this Game Project.');
      return;
    }
    const existingIds = targetLevel.markers.map((m) => m.id);
    const op = buildSetPieceOps(program, targetLevel.id, existingIds);
    if (apply(op)) {
      setMsg(`Programmed "${blueprint.title}" into "${targetLevel.name}" (${program.zones.length} zones, ${program.markers.length} camera cues, ${program.rules.length} rules). Ctrl+Z undoes the whole set piece.`);
    }
  };

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setMsg(label);
    } catch {
      setMsg('Clipboard unavailable in this browser.');
    }
  };

  if (!level) {
    return <p className="text-[12px] px-1" style={{ color: C.dim }}>Add at least one level to the story first.</p>;
  }

  const builtTargetId = project.levels.find((l) => l.id === builtLevelId(level.id))?.id || project.startLevel;

  return (
    <div className="space-y-3" data-testid="gs-action-council">
      <section className="p-3 rounded-xl space-y-2" style={{ background: 'rgba(255,255,255,.03)', border: `1px solid ${C.line}` }}>
        <div className="flex items-center gap-2">
          <Swords size={14} style={{ color: C.rose }} />
          <div className="text-[13px] font-bold flex-1">Stunt Coordinator &amp; Action Designer Council</div>
          <span className="text-[10.5px] uppercase tracking-wider px-1.5 py-0.5 rounded" style={{ background: 'rgba(251,113,133,.14)', color: C.rose }}>5 Seats</span>
        </div>
        <p className="text-[11.5px] leading-snug" style={{ color: C.dim }}>
          Pick a level scope. First, Story Intelligence deepens the character turn and story layers; then the council choreographs every beat, generates Fabula storyboards/prompts, and programs the interactive set piece directly into your game level.
        </p>

        <div className="grid sm:grid-cols-2 gap-2">
          <label className="text-[11px]" style={{ color: C.dim }}>Level Scope
            <select value={level.id} onChange={(e) => setStoryLevelId(e.target.value)} className="mt-1 w-full h-8 px-2 rounded-md text-[12.5px] outline-none" style={{ background: C.field, border: `1px solid ${C.line}`, color: C.text }} data-testid="gs-action-level">
              {levels.map((l) => <option key={l.id} value={l.id}>{l.title} ({l.beat})</option>)}
            </select>
          </label>
          <label className="text-[11px]" style={{ color: C.dim }}>Action Style
            <select value={actionStyle} onChange={(e) => setActionStyle(e.target.value as ActionStyle)} className="mt-1 w-full h-8 px-2 rounded-md text-[12.5px] outline-none" style={{ background: C.field, border: `1px solid ${C.line}`, color: C.text }}>
              {ACTION_STYLES.map((st) => <option key={st} value={st}>{STYLE_LABEL[st]}</option>)}
            </select>
          </label>
        </div>

        <textarea value={premise} onChange={(e) => setPremise(e.target.value)} rows={2} placeholder="Sequence scope & physical premise…" className="w-full p-2 rounded-lg text-[12px] outline-none" style={{ background: C.field, border: `1px solid ${C.line}`, color: C.text }} />
        <input value={stake} onChange={(e) => setStake(e.target.value)} placeholder="Emotional & character stake…" className="w-full h-8 px-2 rounded-lg text-[12px] outline-none" style={{ background: C.field, border: `1px solid ${C.line}`, color: C.text }} />
        <div className="grid sm:grid-cols-2 gap-2">
          <input value={hazards} onChange={(e) => setHazards(e.target.value)} placeholder="Environment hazards (comma-separated)" className="w-full h-8 px-2 rounded-lg text-[12px] outline-none" style={{ background: C.field, border: `1px solid ${C.line}`, color: C.text }} />
          <input value={propsText} onChange={(e) => setPropsText(e.target.value)} placeholder="Story props (comma-separated)" className="w-full h-8 px-2 rounded-lg text-[12px] outline-none" style={{ background: C.field, border: `1px solid ${C.line}`, color: C.text }} />
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          <button disabled={!!busy} onClick={() => void runFleshOut()} className="h-8 px-3 rounded-lg text-[12px] font-semibold flex items-center gap-1.5 disabled:opacity-40" style={{ background: 'rgba(192,132,252,.16)', border: `1px solid ${C.purple}` }} data-testid="gs-action-fleshout">
            <Sparkles size={12} />1. Flesh Out with Story Intel
          </button>
          <button disabled={!!busy} onClick={() => void runCouncil()} className="h-8 px-3 rounded-lg text-[12px] font-bold flex items-center gap-1.5 disabled:opacity-40" style={{ background: 'rgba(251,113,133,.2)', border: `1px solid ${C.rose}` }} data-testid="gs-action-choreograph">
            <Flame size={12} />2. Choreograph &amp; Design Set Piece
          </button>
        </div>
        {busy && <p className="text-[11.5px]" style={{ color: C.accent }}>{busy}</p>}
        {msg && <p className="text-[11.5px]" style={{ color: C.ok }} role="status">{msg}</p>}
      </section>

      {(fleshOut || blueprint?.storyFleshOut) && (() => {
        const fo = fleshOut || blueprint!.storyFleshOut;
        return (
          <section className="p-3 rounded-xl space-y-1.5" style={{ background: 'rgba(192,132,252,.06)', border: `1px solid rgba(192,132,252,.3)` }}>
            <div className="text-[11px] font-bold uppercase tracking-[.12em]" style={{ color: C.purple }}>Story Intelligence Flesh-Out</div>
            <div className="text-[12.5px] font-semibold leading-snug">{fo.dramaticQuestion}</div>
            <p className="text-[11.5px] leading-snug" style={{ color: C.dim }}>{fo.thematicLayer} {fo.subtextUnderMovement}</p>
            <div className="grid sm:grid-cols-2 gap-1.5 pt-1">
              {fo.characterArcs.map((a) => (
                <div key={a.name} className="p-2 rounded-lg text-[11.5px]" style={{ background: 'rgba(0,0,0,.25)', border: `1px solid ${C.line}` }}>
                  <div className="font-bold">{a.name}</div>
                  <div style={{ color: C.text }}>{a.entersAs} → <i>{a.midFightTurn}</i> → {a.exitsAs}</div>
                  <div style={{ color: C.dim }}>Tell: {a.fightingTell}</div>
                </div>
              ))}
            </div>
          </section>
        );
      })()}

      {blueprint && (
        <>
          <section className="p-3 rounded-xl space-y-2" style={{ background: 'rgba(255,255,255,.03)', border: `1px solid ${C.line}` }}>
            <div className="flex flex-wrap items-center gap-2">
              <div className="text-[13px] font-bold flex-1">{blueprint.title}</div>
              <span className="text-[10.5px] px-1.5 py-0.5 rounded" style={{ background: 'rgba(56,189,248,.16)', color: C.accent }}>
                Lead: {ACTION_COUNCIL_SEATS[blueprint.deliberation.lead]?.epithet}
              </span>
            </div>
            <p className="text-[12px] leading-snug" style={{ color: C.dim }}>{blueprint.deliberation.synthesis}</p>
            <p className="text-[11.5px] leading-snug" style={{ color: '#fde68a' }}>Tension: {blueprint.deliberation.keyTension}</p>

            <div className="flex flex-wrap gap-2 pt-1">
              <button onClick={programIntoLevel} className="h-8 px-3 rounded-lg text-[12px] font-bold flex items-center gap-1.5" style={{ background: 'rgba(74,222,128,.18)', border: `1px solid ${C.ok}` }} data-testid="gs-action-program">
                <Hammer size={12} />Program Set Piece into Level
              </button>
              {builtTargetId && (
                <button onClick={() => onOpenLevel(builtTargetId)} className="h-8 px-2.5 rounded-lg text-[12px] font-semibold" style={{ border: `1px solid ${C.line}` }}>
                  Open Level in World
                </button>
              )}
              <button onClick={() => setShowPrompts((v) => !v)} className="h-8 px-2.5 rounded-lg text-[12px] font-semibold flex items-center gap-1" style={{ border: `1px solid ${C.line}` }}>
                <Clapperboard size={12} />{showPrompts ? 'Hide Fabula Prompts' : 'Fabula Storyboards & Prompts'}
              </button>
              {blueprint.interactiveProgram && (
                <button onClick={() => setShowCode((v) => !v)} className="h-8 px-2.5 rounded-lg text-[12px] font-semibold flex items-center gap-1" style={{ border: `1px solid ${C.line}` }}>
                  <Code2 size={12} />{showCode ? 'Hide Playkit TS' : 'View Playkit Script'}
                </button>
              )}
            </div>
          </section>

          <div className="space-y-2">
            {blueprint.beats.map((b) => (
              <div key={b.id} className="p-2.5 rounded-xl space-y-1" style={{ background: 'rgba(255,255,255,.03)', border: `1px solid ${C.line}` }}>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded" style={{ background: 'rgba(251,113,133,.18)', color: C.rose }}>{b.slug} · {b.phase}</span>
                  <span className="text-[12.5px] font-semibold flex-1">{b.title}</span>
                  <span className="text-[11px]" style={{ color: C.dim }}>{b.camera.framing} · {b.camera.lens} · {b.durationSec}s</span>
                </div>
                <p className="text-[12px] leading-snug">{b.choreography}</p>
                <p className="text-[11.5px] leading-snug" style={{ color: '#e9d5ff' }}>Story layer: {b.characterLayer}</p>
                {b.interactiveBeat && (
                  <div className="text-[11.5px] pt-1 space-y-0.5" style={{ color: C.dim }}>
                    <div><b style={{ color: C.accent }}>Play ({b.interactiveBeat.mode.replace(/_/g, ' ')}):</b> {b.interactiveBeat.playerGoal}</div>
                    <div><b style={{ color: '#fde68a' }}>Fail-forward:</b> {b.interactiveBeat.failForwardOutcome}</div>
                  </div>
                )}
                {showPrompts && (
                  <div className="pt-1 space-y-1">
                    <div className="flex items-center justify-between text-[11px]" style={{ color: C.dim }}>
                      <span>Storyboard arrows: {b.fabulaPrompts.motionArrows}</span>
                      <button onClick={() => void copy(b.fabulaPrompts.videoPrompt, `Copied ${b.slug} Fabula video prompt.`)} className="underline flex items-center gap-1" style={{ color: C.accent }}>
                        <Copy size={10} />Copy Video Prompt
                      </button>
                    </div>
                    <pre className="p-2 rounded text-[11px] whitespace-pre-wrap" style={{ background: 'rgba(0,0,0,.3)', color: C.text }}>{b.fabulaPrompts.storyboardPrompt}</pre>
                  </div>
                )}
              </div>
            ))}
          </div>

          {blueprint.interactiveProgram && (
            <section className="p-3 rounded-xl space-y-1.5" style={{ background: 'rgba(56,189,248,.06)', border: `1px solid rgba(56,189,248,.3)` }}>
              <div className="flex items-center justify-between">
                <div className="text-[11px] font-bold uppercase tracking-[.12em]" style={{ color: C.accent }}>Compiled Game Rules &amp; Playkit State Machine</div>
                <button onClick={() => void copy(blueprint.interactiveProgram!.playkitScript, 'Copied Playkit TypeScript controller.')} className="text-[11px] underline flex items-center gap-1" style={{ color: C.accent }}>
                  <Copy size={10} />Copy TS Controller
                </button>
              </div>
              <p className="text-[11.5px]" style={{ color: C.dim }}>{blueprint.interactiveProgram.summary}</p>
              <ul className="space-y-0.5 text-[11.5px]" style={{ color: C.text }}>
                {blueprint.interactiveProgram.rules.map((r) => (
                  <li key={r.id} className="flex items-start gap-1.5"><Check size={11} className="mt-0.5 shrink-0" style={{ color: C.ok }} /><span>{ruleSentence(r, names)}</span></li>
                ))}
              </ul>
              {showCode && (
                <pre className="p-2 rounded text-[11px] overflow-auto max-h-[260px]" style={{ background: 'rgba(0,0,0,.4)', color: C.text }}>
                  {blueprint.interactiveProgram.playkitScript}
                </pre>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
