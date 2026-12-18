// components/scripture/StageMultiCorderModal.tsx
// Stage Record Mode & MultiCorder Console.
//
// Gives Stage operators full MultiCorder control:
//   · Secondary Record Bus ('ambo:record-bus' — Stage Program Mix Feed)
//   · Every Stage Output (PROGRAM, KEY, STAGE, AUX, STREAM, LOOP, SIGNAGE, LED_WALL)
//   · Clean Feeds for incoming live video (raw live camera/NDI/OMT/SRT without Stage overlays)
//   · Tied Built-In Switcher ISO Recorder Device (locks camera ISOs to Stage's master clock)
//   · Authorized Live Stream Feeds (Account / Reello / Plajah TV — strictly permission-checked)
//   · Auto Timecoded Transcription whenever incoming audio is present
//   · 1-Click "Send to Fabula Project & Workflow" (brings ALL Stage assets + recordings + live
//     stream captures + alpha PNG graphics into a Fabula Media Bin & jumpstarts an Edit!)
//   · 1-Click "Open in Cue Graphics" for custom Lower Thirds & Full-Page Alpha PNGs.

import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  X, Radio, Circle, Square, Download, Clapperboard, Layers, ShieldCheck,
  Lock, Mic, MonitorPlay, Video, RefreshCw, Sparkles, Check, AlertTriangle, FileText,
} from 'lucide-react';
import {
  stageMultiCorder,
  type MultiCorderTrackTarget,
  type StageMultiCorderSession,
} from '../../services/ambo/stageMultiCorder';
import type { AmboOutput } from '../../services/ambo/outputRouter';
import type { LiveStack } from '../../services/ambo/showModel';
import type { AmboProject } from '../../services/ambo/amboProjectModel';
import { getActiveMediaEngine } from '../../services/mediaEngine/engine';
import {
  discoverRecordableLiveFeeds,
  type DiscoveredLiveFeed,
  type LiveFeedRecordActor,
} from '../../services/productionWorkflow/liveFeedPermissions';
import { launchFabulaWorkflow } from '../../services/productionWorkflow/fabulaWorkflowBridge';
import { formatTimecode, segmentsToSrt } from '../../services/transcriptGraphics/mediaTranscriber';
import { triggerBlobDownload } from '../../services/transcriptGraphics/graphicRenderer';
import { downloadLocalRecording } from '../../services/localRecordingStore';
import { stageProductionLock } from '../../services/ambo/stageProductionLock';

export interface StageMultiCorderModalProps {
  open: boolean;
  onClose: () => void;
  project: AmboProject;
  outputs: AmboOutput[];
  getLiveStack: () => LiveStack;
  liveVideoInputs: Array<{ id: string; label: string }>;
}

const fmtBytes = (b: number) =>
  b < 1024 ? `${b} B` : b < 1e6 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1e6).toFixed(1)} MB`;

const StageMultiCorderModal: React.FC<StageMultiCorderModalProps> = ({
  open,
  onClose,
  project,
  outputs,
  getLiveStack,
  liveVideoInputs,
}) => {
  const snap = useSyncExternalStore(stageMultiCorder.subscribe, stageMultiCorder.getSnapshot);

  const [sessionTitle, setSessionTitle] = useState(`${project.name || 'Stage Service'} · Live Record`);
  const [tieSwitcherIso, setTieSwitcherIso] = useState(true);
  const [autoTranscribe, setAutoTranscribe] = useState(true);
  const [audioSource, setAudioSource] = useState<'program-mix' | 'mic' | 'device'>('program-mix');
  const [audioDeviceId, setAudioDeviceId] = useState('');
  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);

  // Permission-checked Live Stream Feeds (User Account / Reello / Plajah TV)
  const [actor, setActor] = useState<LiveFeedRecordActor | null>(null);
  const [authorizedFeeds, setAuthorizedFeeds] = useState<DiscoveredLiveFeed[]>([]);
  const [deniedFeeds, setDeniedFeeds] = useState<DiscoveredLiveFeed[]>([]);
  const [loadingFeeds, setLoadingFeeds] = useState(false);
  const [includedFeedIds, setIncludedFeedIds] = useState<Set<string>>(new Set());

  // Armed MultiCorder target overrides
  const [armedMap, setArmedMap] = useState<Record<string, boolean>>({});
  const [autoScriptureForFabula, setAutoScriptureForFabula] = useState(true);
  const [handoffStatus, setHandoffStatus] = useState('');
  const [handoffError, setHandoffError] = useState('');

  const refreshFeeds = async () => {
    setLoadingFeeds(true);
    try {
      const res = await discoverRecordableLiveFeeds();
      setActor(res.actor);
      setAuthorizedFeeds(res.authorized);
      setDeniedFeeds(res.denied);
    } catch { /* ignore */ }
    finally { setLoadingFeeds(false); }
  };

  useEffect(() => {
    if (!open) return;
    setSessionTitle(`${project.name || 'Stage Service'} · ${new Date().toLocaleDateString()}`);
    void refreshFeeds();
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.enumerateDevices) {
      navigator.mediaDevices.enumerateDevices()
        .then((devs) => setAudioInputs(devs.filter((d) => d.kind === 'audioinput')))
        .catch(() => {});
    }
  }, [open, project.name]);

  const switcherEngine = getActiveMediaEngine();
  const switcherSources = switcherEngine?.getState().router.sources || [];

  // Combine Stage live inputs + active Switcher video sources as available Clean Feeds
  const mergedLiveVideoInputs = useMemo(() => {
    const map = new Map<string, { id: string; label: string }>();
    for (const l of liveVideoInputs) map.set(l.id, l);
    for (const s of switcherSources) {
      if (s.kind !== 'ambo' && !map.has(s.id)) {
        map.set(s.id, { id: s.id, label: `${s.label} (${s.kind.toUpperCase()})` });
      }
    }
    return [...map.values()];
  }, [liveVideoInputs, switcherSources]);

  const includedFeeds = useMemo(
    () => authorizedFeeds.filter((d) => includedFeedIds.has(d.feed.id)).map((d) => d.feed),
    [authorizedFeeds, includedFeedIds],
  );

  const targets: MultiCorderTrackTarget[] = useMemo(() => {
    const base = stageMultiCorder.buildTargets({
      outputs,
      liveVideoInputs: mergedLiveVideoInputs,
      liveFeeds: includedFeeds,
    });
    return base.map((t) => ({
      ...t,
      armed: armedMap[t.id] !== undefined ? armedMap[t.id] : t.armed,
    }));
  }, [outputs, mergedLiveVideoInputs, includedFeeds, armedMap]);

  if (!open) return null;

  const armedCount = targets.filter((t) => t.armed).length;

  const handleToggleRecord = async () => {
    setHandoffError('');
    if (snap.active) {
      await stageMultiCorder.stop();
    } else {
      await stageMultiCorder.start({
        title: sessionTitle.trim() || project.name || 'Stage Recording',
        projectId: project.id,
        targets,
        outputs,
        getLiveStack,
        tieSwitcherIso,
        autoTranscribe,
        transcribeAudioSource: audioSource,
        transcribeDeviceId: audioDeviceId,
        actor,
      });
    }
  };

  const handleSendSessionToFabula = async (session: StageMultiCorderSession) => {
    setHandoffError('');
    const locked = stageProductionLock.getSnapshot().locked;
    if (locked) {
      setHandoffStatus('Stage is Production Locked — saving to Fabula in the background (keeping Stage live)…');
    } else {
      setHandoffStatus('Hydrating MultiCorder & ISO recordings...');
    }
    try {
      const hydrated = await stageMultiCorder.hydrateSessionBlobs(session);
      await launchFabulaWorkflow(
        {
          title: hydrated.title || `${project.name} · Edit`,
          stageProject: project,
          multiCorderSession: hydrated,
          liveFeeds: includedFeeds,
          actor,
          transcript: hydrated.transcript,
          autoGenerateScriptureGraphics: autoScriptureForFabula,
        },
        {
          // Never drop live Stage output while Production Lock is active — prepare the Fabula project silently!
          openFabula: !locked,
          onProgress: (m) => setHandoffStatus(m),
        },
      );
      if (locked) {
        setHandoffStatus('Saved directly into Fabula Media Bin & Edit! Stage stayed live & locked.');
      } else {
        setHandoffStatus('');
        onClose();
      }
    } catch (e: any) {
      setHandoffStatus('');
      setHandoffError(e?.message || 'Could not launch Fabula workflow.');
    }
  };

  const handleOpenInCueGraphics = async (session: StageMultiCorderSession) => {
    if (stageProductionLock.getSnapshot().locked) {
      setHandoffError('Production Lock is active — hold LOCKED in Stage to unlock before switching to Cue Graphics.');
      stageProductionLock.notifyBlockedNavigation('Cue Graphics');
      return;
    }
    const hydrated = await stageMultiCorder.hydrateSessionBlobs(session);
    const primary = hydrated.tracks.find((t) => t.blob && t.kind === 'secondary-bus-mix') || hydrated.tracks.find((t) => t.blob);
    const file = primary?.blob
      ? new File([primary.blob], `${hydrated.title.replace(/[^\w\-]+/g, '_')}.webm`, { type: primary.mime || 'video/webm' })
      : undefined;
    (window as any).__plajahCueGraphicsHandoff = {
      transcript: hydrated.transcript || undefined,
      file,
    };
    window.dispatchEvent(new CustomEvent('OPEN_TRANSCRIPT_GRAPHICS', { detail: {} }));
    onClose();
  };

  const activeSession = snap.lastSession;

  return (
    <div className="fixed inset-0 z-[220] bg-black/80 backdrop-blur-xl flex items-center justify-center p-4">
      <div className="w-full max-w-5xl max-h-[92vh] rounded-2xl border border-white/15 bg-[#0e0b18] text-white shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <header className="px-5 py-3.5 border-b border-white/10 bg-black/40 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center border ${snap.active ? 'bg-red-600/25 border-red-500/60 text-red-400 animate-pulse' : 'bg-[#FF8C00]/15 border-[#FF8C00]/40 text-[#FF8C00]'}`}>
              <Radio size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-black uppercase tracking-wider">Stage Record Mode &amp; MultiCorder</h2>
                <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-widest bg-white/10 text-[#00DAF3]">
                  Secondary Bus · Clean + Mix · ISO
                </span>
              </div>
              <p className="text-[11px] text-white/50">
                Record Stage mix feeds, per-output buses, live video clean feeds, Switcher ISOs, authorized Live Streams &amp; auto timecoded transcription.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {snap.active && (
              <div className="px-3 py-1.5 rounded-full bg-red-600/20 border border-red-500/50 text-red-300 font-mono text-xs font-black flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                <span>REC {formatTimecode(snap.durationSec, true)}</span>
              </div>
            )}
            <button onClick={onClose} className="p-2 rounded-lg bg-white/5 hover:bg-white/15 text-white/60 hover:text-white">
              <X size={16} />
            </button>
          </div>
        </header>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 custom-scrollbar">
          {/* Session Title & Primary Transport Bar */}
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 flex flex-col md:flex-row md:items-center gap-3">
            <div className="flex-1 space-y-1">
              <label className="text-[9.5px] font-black uppercase tracking-widest text-white/40">Recording Session Name</label>
              <input
                value={sessionTitle}
                onChange={(e) => setSessionTitle(e.target.value)}
                disabled={snap.active}
                className="w-full bg-black/50 border border-white/15 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-[#FF8C00] disabled:opacity-50"
              />
            </div>

            <button
              onClick={handleToggleRecord}
              disabled={!snap.active && armedCount === 0}
              className={`px-6 py-3 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all shadow-lg shrink-0 ${
                snap.active
                  ? 'bg-red-600 hover:bg-red-500 text-white'
                  : 'bg-gradient-to-r from-red-600 via-[#D40055] to-[#FF8C00] hover:brightness-110 text-white disabled:opacity-40'
              }`}
            >
              {snap.active ? <Square size={14} fill="currentColor" /> : <Circle size={14} fill="currentColor" />}
              <span>{snap.active ? 'Stop MultiCorder' : `Start MultiCorder (${armedCount} Tracks)`}</span>
            </button>
          </div>

          {(snap.error || handoffError || handoffStatus) && (
            <div className={`px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
              handoffError || snap.error
                ? 'border-red-500/40 bg-red-500/15 text-red-200'
                : 'border-[#00DAF3]/40 bg-[#00DAF3]/10 text-[#00DAF3]'
            }`}>
              {handoffError || snap.error ? <AlertTriangle size={14} /> : <RefreshCw size={14} className="animate-spin" />}
              <span>{handoffError || snap.error || handoffStatus}</span>
            </div>
          )}

          {/* 2-Column MultiCorder Matrix */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* LEFT: Stage Secondary Bus, Outputs & Live Video Clean Feeds */}
            <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[10.5px] font-black uppercase tracking-widest text-[#FF8C00] flex items-center gap-1.5">
                  <MonitorPlay size={13} /> Stage Buses, Outputs &amp; Clean Feeds
                </h3>
                <span className="text-[9.5px] font-mono text-white/45">ambo:record-bus</span>
              </div>

              <div className="space-y-1.5">
                {targets.filter((t) => t.kind !== 'live-stream').map((t) => {
                  const liveTrack = snap.tracks.find((tr) => tr.id === t.id);
                  return (
                    <label
                      key={t.id}
                      className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border cursor-pointer transition-all ${
                        t.armed ? 'border-[#FF8C00]/45 bg-[#FF8C00]/[0.06]' : 'border-white/10 bg-black/30 opacity-65'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          disabled={snap.active}
                          checked={t.armed}
                          onChange={(e) => setArmedMap((m) => ({ ...m, [t.id]: e.target.checked }))}
                          className="accent-[#FF8C00]"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-bold truncate">{t.label}</p>
                          <p className="text-[9.5px] text-white/45">
                            {t.kind === 'secondary-bus-mix'
                              ? 'Secondary record bus · Stage assets + audio mix'
                              : t.kind === 'clean-feed'
                                ? 'Clean feed · Raw live video WITHOUT Stage overlays'
                                : t.alphaKey
                                  ? 'Key / Alpha output bus'
                                  : 'Independent Stage output bus mix'}
                          </p>
                        </div>
                      </div>
                      {liveTrack && (
                        <span className={`font-mono text-[10px] shrink-0 ${liveTrack.active ? 'text-red-400' : liveTrack.error ? 'text-amber-300' : 'text-emerald-300'}`}>
                          {liveTrack.active ? `● ${fmtBytes(liveTrack.bytes)}` : liveTrack.error ? 'ERR' : fmtBytes(liveTrack.bytes)}
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>

              {/* Switcher ISO Recorder Tie-In */}
              <div className="pt-3 border-t border-white/10 space-y-2">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <div>
                    <p className="text-xs font-bold flex items-center gap-1.5">
                      <Video size={13} className="text-[#00DAF3]" />
                      Tie to Built-In Switcher ISO Recorder Device
                    </p>
                    <p className="text-[10px] text-white/45">
                      Starts/stops the Switcher’s Multi-ISO recorder on the exact same master clock ({switcherSources.length} live switcher source{switcherSources.length === 1 ? '' : 's'}).
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    disabled={snap.active}
                    checked={tieSwitcherIso}
                    onChange={(e) => setTieSwitcherIso(e.target.checked)}
                    className="accent-[#00DAF3]"
                  />
                </label>
              </div>
            </div>

            {/* RIGHT: Auto Timecoded Transcription + Permission-Gated Live Stream Feeds */}
            <div className="space-y-4">
              {/* Auto Timecoded Transcription */}
              <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={snap.active}
                      checked={autoTranscribe}
                      onChange={(e) => setAutoTranscribe(e.target.checked)}
                      className="accent-[#D4AF37]"
                    />
                    <span className="text-[10.5px] font-black uppercase tracking-widest text-[#D4AF37] flex items-center gap-1.5">
                      <Mic size={13} /> Auto Timecoded Transcription
                    </span>
                  </label>
                  <span className="text-[9.5px] font-mono text-white/50 truncate max-w-[160px]">
                    {snap.transcriberStatus}
                  </span>
                </div>

                {autoTranscribe && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-3 gap-1 bg-black/40 p-1 rounded-lg border border-white/10">
                      {([
                        ['program-mix', 'Stage Mix Audio'],
                        ['mic', 'Default Mic'],
                        ['device', 'Audio Input'],
                      ] as const).map(([id, lbl]) => (
                        <button
                          key={id}
                          disabled={snap.active}
                          onClick={() => setAudioSource(id)}
                          className={`py-1 rounded text-[10px] font-bold ${
                            audioSource === id ? 'bg-[#D4AF37] text-black' : 'text-white/55 hover:text-white'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>

                    {audioSource === 'device' && (
                      <select
                        disabled={snap.active}
                        value={audioDeviceId}
                        onChange={(e) => setAudioDeviceId(e.target.value)}
                        className="w-full bg-black/50 border border-white/15 rounded-lg px-2.5 py-1.5 text-[11px]"
                      >
                        <option value="" className="bg-[#120e20]">Select Audio Input Device...</option>
                        {audioInputs.map((d) => (
                          <option key={d.deviceId} value={d.deviceId} className="bg-[#120e20]">
                            {d.label || `Audio Input (${d.deviceId.slice(0, 8)})`}
                          </option>
                        ))}
                      </select>
                    )}

                    {/* Live Timecoded Transcript Ticker */}
                    <div className="rounded-xl bg-black/50 border border-white/10 p-2.5 max-h-32 overflow-y-auto space-y-1 font-mono text-[10.5px]">
                      {snap.transcriptSegments.length === 0 && !snap.liveHeard ? (
                        <p className="text-white/35">
                          Timecoded speech cues will record automatically while audio is coming in.
                        </p>
                      ) : (
                        <>
                          {snap.transcriptSegments.slice(-8).map((s) => (
                            <div key={s.id} className="text-white/80">
                              <span className="text-[#00DAF3] mr-2">[{formatTimecode(s.startSec)}]</span>
                              <span>{s.text}</span>
                            </div>
                          ))}
                          {snap.liveHeard && snap.active && (
                            <div className="text-[#D4AF37] italic">… {snap.liveHeard}</div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Permission-Gated Live Stream Feeds (Account / Reello / Plajah TV) */}
              <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[10.5px] font-black uppercase tracking-widest text-emerald-300 flex items-center gap-1.5">
                    <ShieldCheck size={13} /> Include Authorized Live Stream Feeds
                  </h3>
                  <button
                    onClick={() => void refreshFeeds()}
                    disabled={loadingFeeds}
                    className="text-[10px] text-[#00DAF3] hover:underline flex items-center gap-1 font-bold"
                  >
                    <RefreshCw size={10} className={loadingFeeds ? 'animate-spin' : ''} /> Refresh
                  </button>
                </div>
                <p className="text-[10px] text-white/45 leading-relaxed">
                  Only your own account streams, your own Reello / Plajah TV channels, or org &amp; group feeds where you hold recording permission can be armed.
                </p>

                <div className="space-y-1.5 max-h-40 overflow-y-auto custom-scrollbar">
                  {authorizedFeeds.length === 0 && deniedFeeds.length === 0 && (
                    <div className="text-[10.5px] text-white/40 py-2">
                      No active Account, Reello, or Plajah TV live feeds detected right now.
                    </div>
                  )}

                  {authorizedFeeds.map(({ feed, verdict }) => {
                    const checked = includedFeedIds.has(feed.id);
                    return (
                      <label
                        key={feed.id}
                        className={`flex items-center justify-between gap-2 p-2 rounded-xl border cursor-pointer ${
                          checked ? 'border-emerald-400/50 bg-emerald-500/10' : 'border-white/10 bg-black/30'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            disabled={snap.active}
                            checked={checked}
                            onChange={(e) =>
                              setIncludedFeedIds((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) next.add(feed.id);
                                else next.delete(feed.id);
                                return next;
                              })
                            }
                            className="accent-emerald-400"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-bold truncate">{feed.title}</p>
                            <p className="text-[9.5px] text-emerald-300/80 truncate">
                              {feed.origin.toUpperCase()} · {verdict.reason}
                            </p>
                          </div>
                        </div>
                        <Check size={12} className="text-emerald-400 shrink-0" />
                      </label>
                    );
                  })}

                  {deniedFeeds.map(({ feed, verdict }) => (
                    <div
                      key={feed.id}
                      className="flex items-center justify-between gap-2 p-2 rounded-xl border border-white/8 bg-black/40 opacity-50"
                      title={verdict.reason}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate flex items-center gap-1.5">
                          <Lock size={11} className="text-amber-400 shrink-0" />
                          {feed.title}
                        </p>
                        <p className="text-[9.5px] text-amber-300/80 truncate">{verdict.reason}</p>
                      </div>
                      <span className="text-[8.5px] uppercase font-black px-1.5 py-0.5 rounded bg-white/10 text-white/50 shrink-0">
                        Denied
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Completed Session -> Fabula Project Workflow & Cue Graphics Handoff */}
          {activeSession && !snap.active && (
            <div className="rounded-2xl border border-[#D0BCFF]/35 bg-gradient-to-r from-[#6B0099]/20 via-[#150f26] to-[#D4AF37]/15 p-4 space-y-3">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Sparkles size={15} className="text-[#D4AF37]" />
                    <h3 className="text-xs font-black uppercase tracking-wider">
                      Ready for Fabula Workflow · {activeSession.title}
                    </h3>
                  </div>
                  <p className="text-[11px] text-white/60 mt-0.5">
                    {activeSession.tracks.length} MultiCorder track(s) · {formatTimecode(activeSession.durationSec)} ·{' '}
                    {activeSession.transcript?.segments.length || 0} timecoded transcript cues
                    {activeSession.switcherIsoSession ? ` · ${activeSession.switcherIsoSession.tracks.length} Switcher ISO(s)` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1.5 text-[10.5px] text-[#F6E2A0] bg-black/35 px-2.5 py-1.5 rounded-lg border border-[#D4AF37]/30 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoScriptureForFabula}
                      onChange={(e) => setAutoScriptureForFabula(e.target.checked)}
                      className="accent-[#D4AF37]"
                    />
                    Auto Scripture Alpha PNGs
                  </label>
                  <button
                    onClick={() => void handleOpenInCueGraphics(activeSession)}
                    className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-black uppercase tracking-wider flex items-center gap-1.5"
                  >
                    <Layers size={13} className="text-[#D4AF37]" />
                    <span>Open in Cue Graphics</span>
                  </button>
                  <button
                    onClick={() => void handleSendSessionToFabula(activeSession)}
                    disabled={!!handoffStatus}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#D0BCFF] via-[#FF8C00] to-[#D4AF37] text-black text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-lg disabled:opacity-50"
                  >
                    <Clapperboard size={14} />
                    <span>Send All to Fabula Project &amp; Edit</span>
                  </button>
                </div>
              </div>

              {/* Individual Track Downloads */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 pt-2 border-t border-white/10">
                {activeSession.tracks.map((tr) => (
                  <div
                    key={tr.id}
                    className="rounded-xl bg-black/40 border border-white/10 px-3 py-2 flex items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <p className="font-bold truncate">{tr.label}</p>
                      <p className="text-[9.5px] text-white/45 font-mono">
                        {tr.error ? tr.error : `${fmtBytes(tr.bytes)} · ${formatTimecode(tr.durationSec)}`}
                      </p>
                    </div>
                    {!tr.error && (
                      <button
                        onClick={() => {
                          if (tr.blob) triggerBlobDownload(tr.blob, `${tr.label.replace(/[^\w\-]+/g, '_')}.webm`);
                          else if (tr.recordingId) void downloadLocalRecording(tr.recordingId, `${tr.label.replace(/[^\w\-]+/g, '_')}.webm`);
                        }}
                        className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white/80 shrink-0"
                        title="Download recording track"
                      >
                        <Download size={12} />
                      </button>
                    )}
                  </div>
                ))}
                {activeSession.transcript && (
                  <div className="rounded-xl bg-black/40 border border-[#00DAF3]/30 px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                    <div className="min-w-0">
                      <p className="font-bold text-[#00DAF3] flex items-center gap-1">
                        <FileText size={11} /> Timecoded Transcript (.SRT)
                      </p>
                      <p className="text-[9.5px] text-white/50 font-mono">
                        {activeSession.transcript.segments.length} cues
                      </p>
                    </div>
                    <button
                      onClick={() =>
                        triggerBlobDownload(
                          new Blob([segmentsToSrt(activeSession.transcript!.segments)], { type: 'text/plain;charset=utf-8' }),
                          `${activeSession.title.replace(/[^\w\-]+/g, '_')}.srt`,
                        )
                      }
                      className="p-1.5 rounded-lg bg-[#00DAF3]/20 hover:bg-[#00DAF3]/35 text-[#00DAF3] shrink-0"
                    >
                      <Download size={12} />
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default StageMultiCorderModal;
