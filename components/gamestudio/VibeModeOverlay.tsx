// components/gamestudio/VibeModeOverlay.tsx
//
// Wave 1 "Vibe Door" floating overlay inside GameStudioRoom:
//   - Full-bleed live playable viewport with a bottom Aria Vibe prompt bar & 1-click Remix Chips
//   - Top-right 1-click Invite Friends / Live Co-Build room pill (services/realtime 'studio-vibe')
//   - Role controls (Host / Co-Builder / Player) & deterministic LiveTalk voice room hook
//   - Instant graduation button into Pro Studio rooms (Characters, Motion, Props, Logic, Story)

import React, { useState } from 'react';
import {
  Check,
  Copy,
  Flame,
  Globe2,
  Link2,
  Mic,
  MicOff,
  Music2,
  RotateCcw,
  Send,
  Sparkles,
  Trophy,
  Undo2,
  Users,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import { VIBE_REMIX_CHIPS, type VibeTurnResult } from '../../services/gamestudio/ariaVibeDirector';
import { buildVibeInviteUrl, type CoBuildSnapshot } from '../../services/gamestudio/coBuildClient';
import type { StudioRoomId } from '../../services/gamestudio/rooms';
import type { BehaviorHudSnapshot } from '../../services/gamestudio/runtime';
import type { ScriptBehavior } from '../../services/gamestudio/schema';
import { VIBE_ARENA_STARTERS } from '../../services/gamestudio/vibeStarters';

export interface VibeModeOverlayProps {
  busy: boolean;
  canUndo: boolean;
  lastResult: VibeTurnResult | null;
  coBuild: CoBuildSnapshot;
  voiceActive: boolean;
  musicActive?: boolean;
  musicLabel?: string;
  behaviorHud?: BehaviorHudSnapshot | null;
  activeBehaviors?: readonly ScriptBehavior[];
  onPrompt: (prompt: string) => Promise<void> | void;
  onUndo: () => void;
  onToggleMusic?: () => void;
  onResetRound?: () => void;
  onRemoveBehavior?: (behaviorId: string) => void;
  onLoadStarter?: (starterId: string) => void;
  onHostRoom: () => Promise<void> | void;
  onJoinCode: (code: string) => Promise<void> | void;
  onLeaveRoom: () => void;
  onSetPeerRole: (seat: number, role: 'builder' | 'player') => void;
  onToggleVoice: () => void;
  onOpenRoom: (room: StudioRoomId) => void;
  onOpenMaps: () => void;
  onExitVibe: () => void;
}

const GLASS = {
  background: 'rgba(11, 10, 18, 0.86)',
  backdropFilter: 'blur(14px)',
  border: '1px solid rgba(255, 255, 255, 0.12)',
} as const;

export function VibeModeOverlay({
  busy,
  canUndo,
  lastResult,
  coBuild,
  voiceActive,
  musicActive = false,
  musicLabel,
  behaviorHud,
  activeBehaviors = [],
  onPrompt,
  onUndo,
  onToggleMusic,
  onResetRound,
  onRemoveBehavior,
  onLoadStarter,
  onHostRoom,
  onJoinCode,
  onLeaveRoom,
  onSetPeerRole,
  onToggleVoice,
  onOpenRoom,
  onOpenMaps,
  onExitVibe,
}: VibeModeOverlayProps) {
  const [prompt, setPrompt] = useState('');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [showJoinBox, setShowJoinBox] = useState(false);
  const [showPeers, setShowPeers] = useState(false);
  const [showStarters, setShowStarters] = useState(false);
  const [copied, setCopied] = useState(false);

  const canEdit = !coBuild.connected || coBuild.role === 'host' || coBuild.role === 'builder';

  const submit = async (text = prompt) => {
    const clean = text.trim();
    if (!clean || busy || !canEdit) return;
    if (text === prompt) setPrompt('');
    await onPrompt(clean);
  };

  const copyInvite = async () => {
    if (!coBuild.code) return;
    const url = buildVibeInviteUrl(coBuild.code);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard may be blocked in non-HTTPS contexts */
    }
  };

  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between p-3" data-testid="gs-vibe-overlay">
      {/* Top bar: Vibe badge + Multiplayer Invite + Room Graduation */}
      <div className="flex items-start justify-between gap-2">
        <div className="pointer-events-auto flex flex-col items-start gap-2">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full text-[12px]" style={GLASS}>
            <Sparkles size={14} className="text-sky-400" />
            <span className="font-bold text-white">Vibe Mode</span>
            <span className="text-white/50">· Live Play &amp; Co-Build</span>
            <button
              onClick={onExitVibe}
              className="ml-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-white/10 hover:bg-white/20 text-white/90 flex items-center gap-1"
              title="Switch to full World Editor"
              data-testid="gs-vibe-to-edit"
            >
              <Wrench size={11} /> Editor
            </button>
            {onLoadStarter && (
              <button
                onClick={() => setShowStarters(v => !v)}
                className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/30 text-amber-100 flex items-center gap-1"
                title="Load one of 5 instant multiplayer creator starters"
                data-testid="gs-vibe-starters-btn"
              >
                <Flame size={11} /> Starters
              </button>
            )}
            <button
              onClick={() => onOpenRoom('characters')}
              className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-white/5 hover:bg-white/15 text-white/75"
              title="Open Character Forge, Mocap, Props, or Story rooms"
              data-testid="gs-vibe-graduate"
            >
              Studio Rooms
            </button>
            <button
              onClick={onOpenMaps}
              className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/30 text-sky-100 flex items-center gap-1"
              title="Publish this arena or browse player-created maps"
              data-testid="gs-vibe-maps"
            >
              <Globe2 size={11} /> Publish / Maps
            </button>
            {onToggleMusic && (
              <button
                onClick={onToggleMusic}
                className="px-2 py-0.5 rounded-full text-[11px] font-semibold flex items-center gap-1 transition-colors"
                style={{
                  background: musicActive ? 'rgba(192, 132, 252, 0.28)' : 'rgba(255,255,255,0.08)',
                  border: `1px solid ${musicActive ? 'rgba(192, 132, 252, 0.55)' : 'rgba(255,255,255,0.12)'}`,
                  color: musicActive ? '#f3e8ff' : 'rgba(255,255,255,0.75)',
                }}
                title="Toggle live adaptive Vibe soundtrack (steered by music prompts)"
                data-testid="gs-vibe-music-toggle"
              >
                {musicActive ? <Music2 size={11} className="animate-pulse" /> : <VolumeX size={11} />}
                <span>{musicActive ? (musicLabel || 'Live Music') : 'Music'}</span>
              </button>
            )}
          </div>

          {showStarters && onLoadStarter && (
            <div className="w-80 p-2 rounded-2xl space-y-1 shadow-2xl" style={GLASS} data-testid="gs-vibe-starters-panel">
              <div className="flex items-center justify-between px-1.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wider text-white/50">
                <span>Instant Multiplayer Starters</span>
                <button onClick={() => setShowStarters(false)} className="hover:text-white"><X size={12} /></button>
              </div>
              {VIBE_ARENA_STARTERS.map(s => (
                <button
                  key={s.id}
                  onClick={() => {
                    onLoadStarter(s.id);
                    setShowStarters(false);
                  }}
                  className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-white/10 transition-colors flex items-start justify-between gap-2"
                  data-testid={`gs-vibe-starter-${s.id}`}
                >
                  <div className="min-w-0">
                    <div className="text-[12px] font-bold text-white truncate">{s.name}</div>
                    <div className="text-[11px] text-white/55 leading-snug">{s.tagline}</div>
                  </div>
                  <span className="shrink-0 text-[9.5px] font-black px-1.5 py-0.5 rounded bg-sky-500/25 text-sky-200">{s.badge}</span>
                </button>
              ))}
            </div>
          )}

          {/* Wave 2 Live Multiplayer Game-Mode Scoreboard HUD */}
          {(behaviorHud || activeBehaviors.length > 0) && (
            <div className="w-72 p-2.5 rounded-2xl text-[12px] space-y-1.5 shadow-xl" style={GLASS} data-testid="gs-vibe-mode-hud">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Trophy size={13} className="text-amber-400 shrink-0" />
                  <span className="font-bold text-white truncate">
                    {behaviorHud?.modeName ?? activeBehaviors[0]?.name ?? 'Custom Mode'}
                  </span>
                </div>
                {onResetRound && (
                  <button
                    onClick={onResetRound}
                    className="shrink-0 px-2 py-0.5 rounded-md bg-white/10 hover:bg-white/20 text-[10.5px] font-semibold text-white/85 flex items-center gap-1"
                    title="Restart round and clear scores"
                    data-testid="gs-vibe-reset-round"
                  >
                    <RotateCcw size={10} /> Reset
                  </button>
                )}
              </div>

              {behaviorHud && (
                <div className={behaviorHud.pausedError ? 'text-[11px] text-amber-300' : behaviorHud.winnerName ? 'text-[11.5px] font-bold text-amber-300' : 'text-[11px] text-sky-200/90'}>
                  {behaviorHud.statusText}
                </div>
              )}

              {behaviorHud && behaviorHud.scores.length > 0 && (
                <div className="space-y-0.5 pt-0.5 border-t border-white/10">
                  {behaviorHud.scores.slice(0, 6).map((row, idx) => (
                    <div key={row.seat} className="flex items-center justify-between text-[11.5px] tabular-nums">
                      <span className="truncate text-white/90 flex items-center gap-1.5">
                        <span className="text-white/40 w-3">{idx + 1}.</span>
                        <span className="truncate">{row.name}</span>
                        {row.tag && <span className="px-1 rounded text-[9.5px] font-black bg-red-500/30 text-red-200">{row.tag}</span>}
                      </span>
                      <span className="font-bold text-sky-300">
                        {row.score}{behaviorHud.targetScore ? `/${behaviorHud.targetScore}` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {activeBehaviors.length > 0 && canEdit && onRemoveBehavior && (
                <div className="flex flex-wrap gap-1 pt-1 border-t border-white/10">
                  {activeBehaviors.map(b => (
                    <span key={b.id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/10 text-white/80">
                      {b.name}
                      <button
                        onClick={() => onRemoveBehavior(b.id)}
                        className="hover:text-red-300"
                        title={`Remove ${b.name}`}
                        data-testid={`gs-vibe-remove-mode-${b.id}`}
                      >
                        <X size={10} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Multiplayer Co-Build + Voice Comms Controls */}
        <div className="pointer-events-auto flex flex-col items-end gap-1.5">
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[12px]" style={GLASS}>
            {!coBuild.connected ? (
              <>
                <button
                  onClick={() => void onHostRoom()}
                  disabled={coBuild.connecting}
                  className="px-2.5 py-1 rounded-full font-semibold bg-sky-500/25 hover:bg-sky-500/35 border border-sky-400/40 text-sky-100 flex items-center gap-1.5 disabled:opacity-50"
                  data-testid="gs-vibe-invite"
                >
                  <Link2 size={13} /> {coBuild.connecting ? 'Opening…' : 'Invite Friends'}
                </button>
                <button
                  onClick={() => setShowJoinBox(v => !v)}
                  className="px-2.5 py-1 rounded-full font-semibold bg-white/10 hover:bg-white/20 text-white/85"
                  data-testid="gs-vibe-join-toggle"
                >
                  Join Code
                </button>
              </>
            ) : (
              <>
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span className="font-mono font-bold tracking-wider text-emerald-200" data-testid="gs-vibe-room-code">
                  {coBuild.code || coBuild.matchId.slice(0, 6).toUpperCase()}
                </span>
                <button
                  onClick={copyInvite}
                  className="px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/20 text-white/90 flex items-center gap-1 text-[11px] font-semibold"
                  title="Copy multiplayer invite link"
                  data-testid="gs-vibe-copy-link"
                >
                  {copied ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
                  {copied ? 'Copied' : 'Copy Link'}
                </button>
                <button
                  onClick={() => setShowPeers(v => !v)}
                  className="px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/20 text-white/90 flex items-center gap-1 text-[11px] font-semibold"
                  data-testid="gs-vibe-peers-btn"
                >
                  <Users size={11} /> {coBuild.players.length || 1}
                </button>
                <button
                  onClick={onToggleVoice}
                  className="px-2 py-0.5 rounded-full flex items-center gap-1 text-[11px] font-semibold"
                  style={{
                    background: voiceActive ? 'rgba(74, 222, 128, 0.25)' : 'rgba(255,255,255,0.08)',
                    color: voiceActive ? '#bbf7d0' : 'rgba(255,255,255,0.8)',
                  }}
                  title={coBuild.voiceRoomId ? `Plajah Voice Comms (${coBuild.voiceRoomId})` : 'Toggle Live Voice Comms'}
                  data-testid="gs-vibe-voice"
                >
                  {voiceActive ? <Mic size={11} /> : <MicOff size={11} />} Voice
                </button>
                <button
                  onClick={onLeaveRoom}
                  className="p-1 rounded-full hover:bg-red-500/20 text-white/60 hover:text-red-300"
                  title="Leave live co-build room"
                  data-testid="gs-vibe-leave"
                >
                  <X size={12} />
                </button>
              </>
            )}
          </div>

          {showJoinBox && !coBuild.connected && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (joinCodeInput.trim()) {
                  void onJoinCode(joinCodeInput.trim());
                  setShowJoinBox(false);
                  setJoinCodeInput('');
                }
              }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl"
              style={GLASS}
              data-testid="gs-vibe-join-form"
            >
              <input
                value={joinCodeInput}
                onChange={e => setJoinCodeInput(e.target.value.toUpperCase())}
                placeholder="6-char code"
                maxLength={12}
                className="w-28 bg-white/10 rounded-lg px-2 py-1 text-[12px] font-mono text-white outline-none"
                data-testid="gs-vibe-join-input"
              />
              <button
                type="submit"
                className="px-2.5 py-1 rounded-lg text-[12px] font-semibold bg-sky-500/30 text-sky-100 hover:bg-sky-500/40"
                data-testid="gs-vibe-join-submit"
              >
                Join
              </button>
            </form>
          )}

          {showPeers && coBuild.connected && (
            <div className="w-64 p-2.5 rounded-xl text-[12px] space-y-1.5" style={GLASS} data-testid="gs-vibe-peers-panel">
              <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-white/50 font-bold">
                <span>Live Room ({coBuild.players.length})</span>
                <span>Role: {coBuild.role}</span>
              </div>
              {coBuild.players.map(p => (
                <div key={p.seat} className="flex items-center justify-between gap-2 py-0.5">
                  <span className="truncate text-white/90">
                    {p.name} {p.seat === coBuild.seat ? '(You)' : ''}
                  </span>
                  {coBuild.role === 'host' && p.seat !== coBuild.seat ? (
                    <button
                      onClick={() => onSetPeerRole(p.seat, p.role === 'builder' ? 'player' : 'builder')}
                      className="px-2 py-0.5 rounded-md text-[10.5px] font-semibold bg-white/10 hover:bg-white/20 text-sky-200"
                    >
                      {p.role === 'builder' ? 'Builder' : 'Player'}
                    </button>
                  ) : (
                    <span className="text-[10.5px] uppercase text-white/50">{p.role ?? 'player'}</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom floating Aria Vibe Director prompt bar + 1-click Remix Chips */}
      <div className="pointer-events-auto mx-auto w-full max-w-[740px] space-y-2">
        {lastResult && (
          <div
            className="px-3 py-1.5 rounded-xl text-[12px] flex items-center justify-between gap-2"
            style={{
              ...GLASS,
              borderColor: lastResult.ok ? 'rgba(56, 189, 248, 0.35)' : 'rgba(248, 113, 113, 0.45)',
            }}
            data-testid="gs-vibe-status"
          >
            <span className={lastResult.ok ? 'text-sky-100 truncate' : 'text-red-200 truncate'}>
              {lastResult.summary}
            </span>
            {lastResult.ok && canUndo && (
              <button
                onClick={onUndo}
                className="shrink-0 px-2 py-0.5 rounded-md bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-white flex items-center gap-1"
                data-testid="gs-vibe-quick-undo"
              >
                <Undo2 size={11} /> Undo
              </button>
            )}
          </div>
        )}

        {/* Quick Remix Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5" style={{ scrollbarWidth: 'none' }}>
          {VIBE_REMIX_CHIPS.map(chip => (
            <button
              key={chip.id}
              disabled={busy || !canEdit}
              onClick={() => void submit(chip.prompt)}
              className="shrink-0 px-2.5 py-1 rounded-full text-[11.5px] font-semibold text-white/85 hover:text-white hover:bg-sky-500/25 disabled:opacity-40 transition-colors"
              style={GLASS}
              data-testid={`gs-vibe-chip-${chip.id}`}
            >
              {chip.label}
            </button>
          ))}
        </div>

        {/* Prompt Input Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          className="flex items-center gap-2 p-1.5 pl-3.5 rounded-2xl shadow-2xl"
          style={GLASS}
          data-testid="gs-vibe-form"
        >
          <Sparkles size={16} className={busy ? 'text-sky-400 animate-spin shrink-0' : 'text-sky-400 shrink-0'} />
          <input
            value={prompt}
            onChange={e => setPrompt(e.target.value)}
            disabled={busy || !canEdit}
            placeholder={
              canEdit
                ? 'Tell Aria what to change live… (e.g. "lunar gravity, neon storm, build a Fable tavern")'
                : 'Player mode — ask the host for Co-Builder access to prompt Aria'
            }
            className="flex-1 bg-transparent text-[13px] text-white placeholder:text-white/45 outline-none min-w-0"
            data-testid="gs-vibe-input"
          />
          {canUndo && (
            <button
              type="button"
              onClick={onUndo}
              title="Undo last change (Ctrl+Z)"
              className="h-8 w-8 grid place-items-center rounded-xl bg-white/5 hover:bg-white/15 text-white/80"
              data-testid="gs-vibe-undo"
            >
              <Undo2 size={14} />
            </button>
          )}
          <button
            type="submit"
            disabled={busy || !canEdit || !prompt.trim()}
            className="h-8 px-3.5 rounded-xl text-[12.5px] font-bold bg-sky-500 hover:bg-sky-400 text-slate-950 disabled:opacity-40 flex items-center gap-1.5"
            data-testid="gs-vibe-send"
          >
            <Send size={13} /> {busy ? 'Building…' : 'Vibe'}
          </button>
        </form>
      </div>
    </div>
  );
}
