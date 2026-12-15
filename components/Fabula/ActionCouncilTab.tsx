// components/Fabula/ActionCouncilTab.tsx
//
// The Stunt Coordinator & Action Designer Council inside Fabula Edit's Story Intelligence panel.
// Workflow:
//   1. Pick a scene (or custom scope) — auto-populated from Story Intelligence's character wants/fears,
//      continuity ledger, scene bible, and world props.
//   2. Flesh out the sequence WITH Story Intelligence (dramatic question, character fight-arc turns,
//      environmental story payoffs, continuity scars, cross-medium echoes).
//   3. Convene the 5-seat Stunt & Action Council -> beat-by-beat choreography, overhead staging,
//      model-dialect Fabula prompts (Kling, Veo, Runway, Flux, Midjourney, Local Wan), visual
//      storyboards sent straight to Fabula's GeneratePanel, one-click Commit to SLATE Shots, and
//      optional Interactive Set-Piece Programming (Game Studio rules + Playkit TypeScript controller).

import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clapperboard,
  Code2,
  Copy,
  Film,
  Flame,
  Gamepad2,
  Image as ImageIcon,
  Layers,
  Loader,
  Sparkles,
  Swords,
  Video,
} from 'lucide-react';
import {
  ACTION_COUNCIL_LIST,
  ACTION_COUNCIL_SEATS,
  ACTION_STYLES,
  actionCouncilDeliberateTask,
  actionStoryFleshOutTask,
  buildDeterministicActionSequence,
  buildDeterministicFleshOut,
  compileFabulaActionPrompts,
  compileFabulaShotsFromBlueprint,
  normalizeActionSequence,
  normalizeActionStoryFleshOut,
  type ActionSceneScope,
  type ActionSequenceBlueprint,
  type ActionStyle,
  type StoryIntelActionFleshOut,
} from '../../services/actionCouncil';
import { actionScopeFromFabulaScene } from '../../services/storyIntel/storyCraft';
import { connectorById, type ShotSpec } from '../../services/fabula/genAgent';
import { ruleSentence } from '../../services/gamestudio/rules';
import type { CharacterMotivation } from '../../services/fabula/story/performance';
import type { SceneLedger } from '../../services/fabula/story/continuityLedger';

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

const PHASE_COLOR: Record<string, string> = {
  setup: '#60a5fa',
  escalation: '#f59e0b',
  reversal: '#c084fc',
  climax: '#fb7185',
  aftermath: '#34d399',
};

const PREVIEW_CONNECTORS = [
  { id: 'kling', label: 'Kling (Video)' },
  { id: 'veo', label: 'Veo (Video + Audio)' },
  { id: 'runway', label: 'Runway (Terse Video)' },
  { id: 'local_wan', label: 'Wan 2.1 (Local Video)' },
  { id: 'flux', label: 'Flux (Still / Board)' },
  { id: 'midjourney', label: 'Midjourney (Tags)' },
];

export interface ActionCouncilTabProps {
  prod: any;
  flatScenes: Array<{ act: any; scene: any }>;
  initialSceneId?: string;
  motivations: Record<string, CharacterMotivation>;
  ledgerForScene: (scene: any) => SceneLedger | undefined;
  callJson?: (system: string, user: string) => Promise<any>;
  updateProd: (fn: (p: any) => void) => void;
  onGenerate?: (req: { spec: ShotSpec; kind: 'image' | 'video'; title: string }) => void;
  ping?: (msg: string) => void;
}

export default function ActionCouncilTab({
  prod,
  flatScenes,
  initialSceneId,
  motivations,
  ledgerForScene,
  callJson,
  updateProd,
  onGenerate,
  ping,
}: ActionCouncilTabProps) {
  const [pickedSceneId, setPickedSceneId] = useState<string>(initialSceneId || flatScenes[0]?.scene?.id || '');
  const pickedScene = useMemo(
    () => flatScenes.find((x) => x.scene.id === pickedSceneId)?.scene || null,
    [flatScenes, pickedSceneId],
  );

  const hydratedScope = useMemo<ActionSceneScope>(() => {
    if (pickedScene) {
      return actionScopeFromFabulaScene(prod, pickedScene, motivations, ledgerForScene(pickedScene));
    }
    return {
      medium: 'fabula',
      title: prod?.title ? `${prod.title} — Action Sequence` : 'Action Sequence',
      location: prod?.worldCats?.places?.[0]?.name || 'Location',
      premise: prod?.description || 'A decisive confrontation where the characters are tested under physical pressure.',
      actionStyle: 'martial_duel',
      participants: (prod?.cast || []).slice(0, 3).map((c: any, i: number) => ({
        id: c.id,
        name: c.name,
        role: i === 0 ? 'protagonist' : i === 1 ? 'antagonist' : 'ally',
        want: motivations[c.name]?.want,
        fear: motivations[c.name]?.fear,
        visualLock: c.looks,
      })),
      environmentHazards: [],
      keyProps: (prod?.worldCats?.props || []).slice(0, 3).map((p: any) => p.name).filter(Boolean),
      emotionalStake: 'What changes permanently between the characters by the end of the sequence',
      targetDurationSec: 26,
      interactive: false,
      storyContext: { projectTitle: prod?.title, logline: prod?.description },
    };
  }, [pickedScene, prod, motivations, ledgerForScene]);

  const [title, setTitle] = useState(hydratedScope.title);
  const [location, setLocation] = useState(hydratedScope.location);
  const [actionStyle, setActionStyle] = useState<ActionStyle>(hydratedScope.actionStyle);
  const [premise, setPremise] = useState(hydratedScope.premise);
  const [emotionalStake, setEmotionalStake] = useState(hydratedScope.emotionalStake);
  const [hazardsText, setHazardsText] = useState(hydratedScope.environmentHazards.join(', '));
  const [propsText, setPropsText] = useState(hydratedScope.keyProps.join(', '));
  const [interactive, setInteractive] = useState(hydratedScope.interactive);

  useEffect(() => {
    setTitle(hydratedScope.title);
    setLocation(hydratedScope.location);
    setActionStyle(hydratedScope.actionStyle);
    setPremise(hydratedScope.premise);
    setEmotionalStake(hydratedScope.emotionalStake);
    setHazardsText(hydratedScope.environmentHazards.join(', '));
    setPropsText(hydratedScope.keyProps.join(', '));
    setInteractive(hydratedScope.interactive);
  }, [pickedSceneId]); // eslint-disable-line react-hooks/exhaustive-deps

  const savedSequences: ActionSequenceBlueprint[] = prod?.storyIntel?.actionSequences || [];
  const [fleshOut, setFleshOut] = useState<StoryIntelActionFleshOut | null>(null);
  const [blueprint, setBlueprint] = useState<ActionSequenceBlueprint | null>(
    () => savedSequences.find((s) => s.scope.sceneId === pickedSceneId) || savedSequences[0] || null,
  );
  const [connectorId, setConnectorId] = useState('kling');
  const [busy, setBusy] = useState('');
  const [showSeats, setShowSeats] = useState(false);
  const [showCode, setShowCode] = useState(false);

  const currentScope = (): ActionSceneScope => ({
    ...hydratedScope,
    medium: interactive ? 'hybrid' : 'fabula',
    title: title.trim() || hydratedScope.title,
    location: location.trim() || hydratedScope.location,
    actionStyle,
    premise: premise.trim() || hydratedScope.premise,
    emotionalStake: emotionalStake.trim() || hydratedScope.emotionalStake,
    environmentHazards: hazardsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    keyProps: propsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    interactive,
  });

  const copy = async (text: string, label = 'Copied.') => {
    try {
      await navigator.clipboard.writeText(text);
      ping?.(label);
    } catch {
      /* clipboard unavailable */
    }
  };

  const runFleshOut = async (): Promise<StoryIntelActionFleshOut> => {
    const scope = currentScope();
    setBusy('Story Intelligence fleshing out character & story layers…');
    try {
      let out: StoryIntelActionFleshOut;
      if (callJson) {
        try {
          const task = actionStoryFleshOutTask(scope);
          out = normalizeActionStoryFleshOut(await callJson(task.system, task.user), scope);
        } catch {
          out = buildDeterministicFleshOut(scope);
        }
      } else {
        out = buildDeterministicFleshOut(scope);
      }
      setFleshOut(out);
      ping?.('Story Intelligence fleshed out the scene scope.');
      return out;
    } finally {
      setBusy('');
    }
  };

  const runCouncil = async () => {
    const scope = currentScope();
    const fo = fleshOut ?? (await runFleshOut());
    setBusy('Convening Stunt Coordinator & Action Designer Council…');
    try {
      let bp: ActionSequenceBlueprint;
      if (callJson) {
        try {
          const task = actionCouncilDeliberateTask(scope, fo);
          bp = normalizeActionSequence(await callJson(task.system, task.user), scope, fo);
        } catch {
          bp = buildDeterministicActionSequence(scope, fo);
        }
      } else {
        bp = buildDeterministicActionSequence(scope, fo);
      }
      setBlueprint(bp);
      updateProd((p) => {
        p.storyIntel = p.storyIntel || {};
        const prev = Array.isArray(p.storyIntel.actionSequences) ? p.storyIntel.actionSequences : [];
        p.storyIntel.actionSequences = [bp, ...prev.filter((x: any) => x.id !== bp.id)].slice(0, 20);
      });
      ping?.(`Action Council choreographed "${bp.title}" (${bp.beats.length} beats + storyboards).`);
    } finally {
      setBusy('');
    }
  };

  const commitToScene = () => {
    if (!blueprint || !pickedSceneId) return;
    let seq = 0;
    const compiled = compileFabulaShotsFromBlueprint(
      blueprint,
      () => `act_${Date.now().toString(36)}_${++seq}_${Math.random().toString(36).slice(2, 5)}`,
    );
    updateProd((p) => {
      for (const act of p.acts || []) {
        for (const sc of act.scenes || []) {
          if (sc.id !== pickedSceneId) continue;
          sc.mode = 'action';
          sc.shots = [...(sc.shots || []), ...compiled.shots];
          sc.staging = {
            marks: { ...(sc.staging?.marks || {}), ...(compiled.staging.marks || {}) },
            shots: { ...(sc.staging?.shots || {}), ...(compiled.staging.shots || {}) },
          };
          sc.script = [sc.script?.trim(), compiled.scriptBlock].filter(Boolean).join('\n\n');
        }
      }
    });
    ping?.(`Committed ${compiled.shots.length} choreographed action shots, staging marks & prompts into the scene.`);
  };

  const activeConnector = connectorById(connectorId) || connectorById('kling')!;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* ── SCOPE + STORY INTELLIGENCE HANDSHAKE ───────────────────────────── */}
      <div className="si-card">
        <div className="si-card-head">
          <b style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Swords size={13} color="#fb7185" /> STUNT COORDINATOR &amp; ACTION DESIGNER COUNCIL
          </b>
          <span className="si-dim">5 specialist seats · works with Story Intelligence first</span>
        </div>
        <div className="si-dim">
          Define the scene scope below. Story Intelligence first deepens the character turns, subtext, and story stakes — then the 5-seat council choreographs every beat, generates Fabula prompts &amp; storyboards, and (if interactive) programs the playable set piece.
        </div>

        <div className="si-row" style={{ marginTop: 4 }}>
          <select className="si-sel" value={pickedSceneId} onChange={(e) => setPickedSceneId(e.target.value)}>
            <option value="">Custom sequence (production-wide)</option>
            {flatScenes.map((x) => (
              <option key={x.scene.id} value={x.scene.id}>
                {x.act.title} · {x.scene.slugline || x.scene.title}
              </option>
            ))}
          </select>
          <select className="si-sel" style={{ maxWidth: 210 }} value={actionStyle} onChange={(e) => setActionStyle(e.target.value as ActionStyle)}>
            {ACTION_STYLES.map((st) => (
              <option key={st} value={st}>
                {STYLE_LABEL[st]}
              </option>
            ))}
          </select>
        </div>

        <div className="si-row">
          <input className="si-sel" placeholder="Sequence title" value={title} onChange={(e) => setTitle(e.target.value)} />
          <input className="si-sel" placeholder="Location & geography" value={location} onChange={(e) => setLocation(e.target.value)} />
        </div>

        <textarea
          className="si-ta"
          rows={2}
          placeholder="Scene scope & physical premise — who is fighting/chasing/escaping and why?"
          value={premise}
          onChange={(e) => setPremise(e.target.value)}
        />
        <input
          className="si-sel"
          placeholder="Emotional / story stake — what really changes between the characters here?"
          value={emotionalStake}
          onChange={(e) => setEmotionalStake(e.target.value)}
        />

        <div className="si-row">
          <input className="si-sel" placeholder="Environment hazards (comma-separated)" value={hazardsText} onChange={(e) => setHazardsText(e.target.value)} />
          <input className="si-sel" placeholder="Story props in play (comma-separated)" value={propsText} onChange={(e) => setPropsText(e.target.value)} />
        </div>

        <div className="si-row">
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#cfcbe0', cursor: 'pointer' }}>
            <input type="checkbox" checked={interactive} onChange={(e) => setInteractive(e.target.checked)} />
            <Gamepad2 size={12} color="#38bdf8" /> Interactive Set Piece (also program Game Studio rules, zones &amp; Playkit controller)
          </label>
        </div>

        <div className="si-row" style={{ marginTop: 4 }}>
          <button className="si-btn" disabled={!!busy} onClick={runFleshOut}>
            {busy.startsWith('Story') ? <Loader size={12} className="si-spin" /> : <Sparkles size={12} />} 1. Flesh Out with Story Intelligence
          </button>
          <button
            className="si-btn"
            style={{ background: 'rgba(251,113,133,0.2)', borderColor: 'rgba(251,113,133,0.55)' }}
            disabled={!!busy}
            onClick={runCouncil}
          >
            {busy.startsWith('Convening') ? <Loader size={12} className="si-spin" /> : <Flame size={12} />} 2. Choreograph with Action Council
          </button>
          {busy && <span className="si-dim">{busy}</span>}
        </div>
      </div>

      {/* ── STEP 1 RESULT: STORY INTELLIGENCE FLESH-OUT ────────────────────── */}
      {(fleshOut || blueprint?.storyFleshOut) && (() => {
        const fo = fleshOut || blueprint!.storyFleshOut;
        return (
          <div className="si-card" style={{ borderColor: 'rgba(139,92,246,0.35)' }}>
            <div className="si-card-head">
              <b>Story Intelligence Flesh-Out</b>
              <span className="si-state ready">{fo.source === 'ai' ? 'Story Intel AI' : 'Story Intel Engine'}</span>
            </div>
            <div className="si-lead">{fo.dramaticQuestion}</div>
            <div className="si-dim">
              <b>Theme:</b> {fo.thematicLayer}
            </div>
            <div className="si-dim">
              <b>Subtext under movement:</b> {fo.subtextUnderMovement}
            </div>
            <div className="si-read" style={{ marginTop: 4 }}>
              {fo.characterArcs.map((a) => (
                <div key={a.name} className="si-beat">
                  <b>{a.name}</b>
                  <div>{a.entersAs} → <i>{a.midFightTurn}</i> → {a.exitsAs}</div>
                  <div className="si-dim">Fighting tell: {a.fightingTell}</div>
                  <div className="si-dim">Cost: {a.hiddenCost}</div>
                </div>
              ))}
            </div>
            {!!fo.environmentalPayoffs.length && (
              <div className="si-note">
                <b>Environmental story payoffs:</b>{' '}
                {fo.environmentalPayoffs.map((e) => `${e.feature} (${e.payoffBeat}: ${e.storyMeaning})`).join(' · ')}
              </div>
            )}
          </div>
        );
      })()}

      {/* ── STEP 2 RESULT: COUNCIL DELIBERATION + BEATS + STORYBOARDS + CODE ─ */}
      {blueprint && (
        <>
          <div className="si-card">
            <div className="si-card-head">
              <b>Council Deliberation · {blueprint.title}</b>
              <div className="si-row">
                <span className="si-state ready">Lead: {ACTION_COUNCIL_SEATS[blueprint.deliberation.lead]?.epithet}</span>
                <span className="si-state thin">Counter: {ACTION_COUNCIL_SEATS[blueprint.deliberation.counterpoint]?.epithet}</span>
                <button className="si-btn sm off" onClick={() => setShowSeats((v) => !v)}>
                  {showSeats ? 'Hide 5 seats' : 'Show 5 seats'}
                </button>
              </div>
            </div>
            <div>{blueprint.deliberation.synthesis}</div>
            <div className="si-dim">
              <b>Creative tension:</b> {blueprint.deliberation.keyTension}
            </div>
            {showSeats && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                {blueprint.deliberation.contributions.map((c) => {
                  const seat = ACTION_COUNCIL_SEATS[c.seatId];
                  return (
                    <div key={c.seatId} className="si-beat">
                      <b>{seat?.name || c.seatId}</b>
                      <div>{c.proposal}</div>
                      <div className="si-dim">Signature: {c.signatureChoice}</div>
                      {c.objectionTo && (
                        <div className="si-dim">
                          Pushes back on {ACTION_COUNCIL_SEATS[c.objectionTo.seatId]?.epithet}: “{c.objectionTo.why}”
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            <div className="si-row" style={{ marginTop: 4 }}>
              {pickedSceneId && (
                <button className="si-btn" onClick={commitToScene}>
                  <Check size={12} /> Commit {blueprint.beats.length} Beats to Scene Shots &amp; Staging
                </button>
              )}
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#9d98b3' }}>
                <Film size={12} /> Fabula prompt dialect:
                <select className="si-sel" style={{ minWidth: 160 }} value={connectorId} onChange={(e) => setConnectorId(e.target.value)}>
                  {PREVIEW_CONNECTORS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          {/* ── BEAT-BY-BEAT CHOREOGRAPHY, STORYBOARDS & FABULA PROMPTS ────── */}
          {blueprint.beats.map((beat) => {
            const panel = blueprint.storyboards.find((p) => p.beatId === beat.id);
            const compiled = compileFabulaActionPrompts(beat, blueprint, activeConnector, activeConnector.kind === 'video' ? 'video' : 'still');
            const color = PHASE_COLOR[beat.phase] || '#a78bfa';
            return (
              <div key={beat.id} className="si-card" style={{ borderLeft: `3px solid ${color}` }}>
                <div className="si-card-head">
                  <div className="si-row">
                    <span className="si-state" style={{ color, background: `${color}22` }}>
                      {beat.slug} · {beat.phase}
                    </span>
                    <b>{beat.title}</b>
                    <span className="si-dim">
                      {beat.camera.framing} · {beat.camera.lens} · {beat.durationSec}s
                    </span>
                  </div>
                  <span className="si-meter" title={`Intensity ${beat.intensity}/5`}>
                    <i style={{ width: `${beat.intensity * 20}%` }} />
                  </span>
                </div>

                <div>
                  <b style={{ color: '#e9d5ff', fontSize: 10.5, textTransform: 'uppercase' }}>Choreography: </b>
                  {beat.choreography}
                </div>
                <div className="si-note">
                  <b>Character &amp; Story Layer:</b> {beat.characterLayer}
                </div>
                <div className="si-dim">
                  <b>Camera &amp; Axis:</b> {beat.camera.movement} ({beat.camera.rig}) · {beat.camera.axisNote}
                </div>
                <div className="si-dim">
                  <b>Storyboard Arrows:</b> {beat.fabulaPrompts.motionArrows}
                </div>
                {!!beat.continuityDelta.length && (
                  <div className="si-dim">
                    <b>Continuity Shift:</b> {beat.continuityDelta.join(' · ')}
                  </div>
                )}

                {beat.interactiveBeat && (
                  <div className="si-beat">
                    <span className="si-kind">Interactive · {beat.interactiveBeat.mode.replace(/_/g, ' ')}</span>
                    <div>
                      <b>Player Goal:</b> {beat.interactiveBeat.playerGoal}
                    </div>
                    <div className="si-dim">
                      <b>Success:</b> {beat.interactiveBeat.successOutcome}
                    </div>
                    <div className="si-dim">
                      <b>Fail-Forward Branch:</b> {beat.interactiveBeat.failForwardOutcome}
                    </div>
                  </div>
                )}

                <div className="si-beat">
                  <div className="si-card-head">
                    <span className="si-dim">
                      <Clapperboard size={11} style={{ display: 'inline', marginRight: 4 }} />
                      Compiled Fabula Prompt ({activeConnector.name})
                    </span>
                    <div className="si-row">
                      <button className="si-btn sm off" onClick={() => copy(compiled.prompt, `Copied ${beat.slug} prompt for ${activeConnector.name}.`)}>
                        <Copy size={10} /> Copy Prompt
                      </button>
                      {panel && onGenerate && (
                        <>
                          <button
                            className="si-btn sm"
                            onClick={() => onGenerate({ spec: panel.boardSpec, kind: 'image', title: `${beat.slug} · ACTION BOARD` })}
                          >
                            <ImageIcon size={10} /> Generate Board
                          </button>
                          <button
                            className="si-btn sm"
                            onClick={() => onGenerate({ spec: panel.stillSpec, kind: 'image', title: `${beat.slug} · KEYFRAME STILL` })}
                          >
                            <Layers size={10} /> Still
                          </button>
                          <button
                            className="si-btn sm"
                            onClick={() => onGenerate({ spec: panel.videoSpec, kind: 'video', title: `${beat.slug} · ACTION TAKE` })}
                          >
                            <Video size={10} /> Video
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <pre className="si-pre" style={{ marginTop: 4, maxHeight: 120 }}>
                    {compiled.prompt}
                  </pre>
                </div>
              </div>
            );
          })}

          {/* ── INTERACTIVE SET-PIECE PROGRAMMING (WHEN INTERACTIVE/HYBRID) ── */}
          {blueprint.interactiveProgram && (
            <div className="si-card" style={{ borderColor: 'rgba(56,189,248,0.4)' }}>
              <div className="si-card-head">
                <b style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Code2 size={13} color="#38bdf8" /> INTERACTIVE SET-PIECE PROGRAM
                </b>
                <div className="si-row">
                  <button className="si-btn sm off" onClick={() => copy(blueprint.interactiveProgram!.playkitScript, 'Copied Playkit TypeScript controller.')}>
                    <Copy size={10} /> Copy Playkit TS
                  </button>
                  <button className="si-btn sm" onClick={() => setShowCode((v) => !v)}>
                    {showCode ? 'Hide Script' : 'View Playkit Script'}
                  </button>
                </div>
              </div>
              <div className="si-dim">{blueprint.interactiveProgram.summary}</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {blueprint.interactiveProgram.rules.map((r) => (
                  <div key={r.id} className="si-dim">
                    • {ruleSentence(r)}
                  </div>
                ))}
              </div>
              {showCode && (
                <pre className="si-pre" style={{ maxHeight: 280 }}>
                  {blueprint.interactiveProgram.playkitScript}
                </pre>
              )}
            </div>
          )}
        </>
      )}

      {/* ── SAVED COUNCIL SEQUENCES ────────────────────────────────────────── */}
      {savedSequences.length > 1 && (
        <div className="si-card">
          <div className="si-card-head">
            <b>Saved Action Sequences ({savedSequences.length})</b>
            <span className="si-dim">Stored with this production</span>
          </div>
          <div className="si-views">
            {savedSequences.map((s) => (
              <button
                key={s.id}
                className={`si-btn sm ${blueprint?.id === s.id ? '' : 'off'}`}
                onClick={() => {
                  setBlueprint(s);
                  setFleshOut(s.storyFleshOut);
                }}
              >
                {s.title} ({s.beats.length} beats)
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ── COUNCIL ROSTER FOOTER ──────────────────────────────────────────── */}
      <div className="si-dim" style={{ fontSize: 11 }}>
        Seats: {ACTION_COUNCIL_LIST.map((s) => s.epithet).join(' · ')}
      </div>
    </div>
  );
}
