// components/Fabula/FabulaWorkflowModal.tsx
// Stage, MultiCorder, Live Stream & Cue Graphics Workflow Modal inside Fabula.
//
// Lets an editor right inside Fabula:
//   1. Pull a Stage MultiCorder recording session + Stage project assets into a Fabula Media Bin.
//   2. Discover, permission-verify, record, or attach authorized Live Stream Feeds
//      (User Account, Reello, or Plajah TV channel — strictly enforced via `canRecordLiveFeed`).
//   3. Auto-generate Scripture Lower Thirds (address only) & Full Page Alpha PNGs from the
//      recorded timecoded transcript and jumpstart a multitrack Edit!

import React, { useEffect, useState, useSyncExternalStore } from 'react';
import {
  X, Clapperboard, Radio, ShieldCheck, Lock, RefreshCw, Sparkles,
  Layers, Circle, Square, Check, AlertTriangle,
} from 'lucide-react';
import { stageMultiCorder, type StageMultiCorderSession } from '../../services/ambo/stageMultiCorder';
import {
  discoverRecordableLiveFeeds,
  openAuthorizedLiveFeedStream,
  type DiscoveredLiveFeed,
  type LiveFeedRecordActor,
  type CapturedLiveFeedHandle,
} from '../../services/productionWorkflow/liveFeedPermissions';
import { launchFabulaWorkflow } from '../../services/productionWorkflow/fabulaWorkflowBridge';
import { ProgramRecorder } from '../../services/mediaEngine/programRecorder';
import { formatTimecode } from '../../services/transcriptGraphics/mediaTranscriber';
import { listLocalProjects, loadProject } from '../../services/ambo/amboStorageService';
import type { AmboProjectSummary } from '../../services/ambo/amboProjectModel';

export interface FabulaWorkflowModalProps {
  open: boolean;
  onClose: () => void;
  activeProductionId?: string | null;
  activeProductionTitle?: string;
}

const FabulaWorkflowModal: React.FC<FabulaWorkflowModalProps> = ({
  open,
  onClose,
  activeProductionId,
  activeProductionTitle,
}) => {
  const mcSnap = useSyncExternalStore(stageMultiCorder.subscribe, stageMultiCorder.getSnapshot);

  const [workflowTitle, setWorkflowTitle] = useState(activeProductionTitle ? `${activeProductionTitle} · Stage Workflow` : 'Stage & Live Workflow Edit');
  const [importIntoCurrent, setImportIntoCurrent] = useState(!!activeProductionId);
  const [stageProjects, setStageProjects] = useState<AmboProjectSummary[]>([]);
  const [selectedStageProjectId, setSelectedStageProjectId] = useState<string>('');
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [autoGraphics, setAutoGraphics] = useState(true);

  const [actor, setActor] = useState<LiveFeedRecordActor | null>(null);
  const [authorizedFeeds, setAuthorizedFeeds] = useState<DiscoveredLiveFeed[]>([]);
  const [deniedFeeds, setDeniedFeeds] = useState<DiscoveredLiveFeed[]>([]);
  const [selectedFeedIds, setSelectedFeedIds] = useState<Set<string>>(new Set());
  const [loadingFeeds, setLoadingFeeds] = useState(false);

  // Direct Live Stream Recording right inside Fabula!
  const [liveRecFeedId, setLiveRecFeedId] = useState<string | null>(null);
  const [liveRecSec, setLiveRecSec] = useState(0);
  const [liveCapturedBlobs, setLiveCapturedBlobs] = useState<Array<{ feedId: string; label: string; blob: Blob; durationSec: number }>>([]);
  const liveRecRef = React.useRef<{ rec: ProgramRecorder; handle: CapturedLiveFeedHandle; timer: ReturnType<typeof setInterval>; label: string; feedId: string } | null>(null);

  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  const refreshAll = async () => {
    setLoadingFeeds(true);
    try {
      const [projs, feeds] = await Promise.all([
        listLocalProjects().catch(() => []),
        discoverRecordableLiveFeeds(),
      ]);
      setStageProjects(projs);
      if (projs[0] && !selectedStageProjectId) setSelectedStageProjectId(projs[0].id);
      setActor(feeds.actor);
      setAuthorizedFeeds(feeds.authorized);
      setDeniedFeeds(feeds.denied);
      const firstSess = mcSnap.lastSession || mcSnap.recentSessions[0];
      if (firstSess && !selectedSessionId) setSelectedSessionId(firstSess.id);
    } finally {
      setLoadingFeeds(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    void refreshAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    return () => {
      if (liveRecRef.current) {
        clearInterval(liveRecRef.current.timer);
        void liveRecRef.current.rec.stop().catch(() => {});
        liveRecRef.current.handle.stop();
        liveRecRef.current = null;
      }
    };
  }, []);

  if (!open) return null;

  const sessions: StageMultiCorderSession[] = mcSnap.lastSession
    ? [mcSnap.lastSession, ...mcSnap.recentSessions.filter((s) => s.id !== mcSnap.lastSession?.id)]
    : mcSnap.recentSessions;
  const selectedSession = sessions.find((s) => s.id === selectedSessionId) || null;

  const toggleLiveFeedRecord = async (disc: DiscoveredLiveFeed) => {
    setError('');
    if (liveRecRef.current) {
      const cur = liveRecRef.current;
      clearInterval(cur.timer);
      const dur = cur.rec.durationSec || Math.max(1, liveRecSec);
      const blob = await cur.rec.stop().catch(() => null);
      cur.handle.stop();
      liveRecRef.current = null;
      setLiveRecFeedId(null);
      setLiveRecSec(0);
      if (blob && blob.size > 0) {
        setLiveCapturedBlobs((prev) => [...prev, { feedId: cur.feedId, label: `Live · ${cur.label}`, blob, durationSec: dur }]);
      }
      return;
    }

    if (!actor) {
      setError('Sign in required to record live stream feeds.');
      return;
    }
    try {
      const handle = await openAuthorizedLiveFeedStream(actor, disc.feed);
      const rec = new ProgramRecorder();
      rec.start(handle.stream, { timesliceMs: 1000 });
      const started = Date.now();
      const timer = setInterval(() => setLiveRecSec(Math.round((Date.now() - started) / 1000)), 1000);
      liveRecRef.current = { rec, handle, timer, label: disc.feed.title, feedId: disc.feed.id };
      setLiveRecFeedId(disc.feed.id);
      setLiveRecSec(0);
      setSelectedFeedIds((prev) => new Set(prev).add(disc.feed.id));
    } catch (e: any) {
      setError(e?.message || 'Could not start recording live feed.');
    }
  };

  const handleRunWorkflow = async () => {
    setError('');
    setStatus('Building Fabula Project & Workflow...');
    try {
      const stageProject = selectedStageProjectId ? await loadProject(selectedStageProjectId).catch(() => null) : null;
      const hydratedSession = selectedSession ? await stageMultiCorder.hydrateSessionBlobs(selectedSession) : null;

      // Merge any directly captured live stream recordings into the session track list
      const mergedSession: StageMultiCorderSession | null =
        hydratedSession || liveCapturedBlobs.length
          ? {
              id: hydratedSession?.id || `fabula_wf_${Date.now().toString(36)}`,
              title: hydratedSession?.title || workflowTitle,
              startedAt: hydratedSession?.startedAt || Date.now(),
              durationSec: Math.max(
                hydratedSession?.durationSec || 0,
                ...liveCapturedBlobs.map((b) => b.durationSec),
              ),
              tracks: [
                ...(hydratedSession?.tracks || []),
                ...liveCapturedBlobs.map((b, i) => ({
                  id: `fab_live_${i}`,
                  label: b.label,
                  kind: 'live-stream' as const,
                  liveFeedId: b.feedId,
                  mime: b.blob.type || 'video/webm',
                  bytes: b.blob.size,
                  durationSec: b.durationSec,
                  startedAt: Date.now(),
                  active: false,
                  blob: b.blob,
                })),
              ],
              transcript: hydratedSession?.transcript || null,
              switcherIsoSession: hydratedSession?.switcherIsoSession || null,
              includedLiveFeeds: hydratedSession?.includedLiveFeeds || [],
            }
          : null;

      const pickedFeeds = authorizedFeeds.filter((d) => selectedFeedIds.has(d.feed.id)).map((d) => d.feed);

      await launchFabulaWorkflow(
        {
          title: workflowTitle.trim() || 'Stage & Live Workflow',
          stageProject,
          multiCorderSession: mergedSession,
          liveFeeds: pickedFeeds,
          actor,
          transcript: mergedSession?.transcript || null,
          autoGenerateScriptureGraphics: autoGraphics,
          targetProductionId: importIntoCurrent && activeProductionId ? activeProductionId : undefined,
        },
        {
          openFabula: true,
          onProgress: (m) => setStatus(m),
        },
      );
      setStatus('');
      onClose();
    } catch (e: any) {
      setStatus('');
      setError(e?.message || 'Workflow launch failed.');
    }
  };

  return (
    <div className="fixed inset-0 z-[240] bg-black/80 backdrop-blur-xl flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[90vh] rounded-2xl border border-white/15 bg-[#0e0b18] text-white shadow-2xl flex flex-col overflow-hidden">
        <header className="px-5 py-3.5 border-b border-white/10 bg-black/40 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#D0BCFF] via-[#FF8C00] to-[#D4AF37] text-black flex items-center justify-center">
              <Clapperboard size={18} />
            </div>
            <div>
              <h2 className="text-sm font-black uppercase tracking-wider">Stage &amp; Live Stream Workflow</h2>
              <p className="text-[10.5px] text-white/50">
                Bring Stage assets, MultiCorder recordings, authorized Live Streams &amp; Alpha PNG graphics straight into Fabula’s Media Bin and jumpstart an Edit.
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg bg-white/5 hover:bg-white/15 text-white/60 hover:text-white">
            <X size={16} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 custom-scrollbar">
          {(error || status) && (
            <div className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-2 ${error ? 'border-red-500/40 bg-red-500/15 text-red-200' : 'border-[#00DAF3]/40 bg-[#00DAF3]/10 text-[#00DAF3]'}`}>
              {error ? <AlertTriangle size={14} /> : <RefreshCw size={14} className="animate-spin" />}
              <span>{error || status}</span>
            </div>
          )}

          {/* Target Fabula Project */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="text-[9.5px] font-black uppercase tracking-widest text-white/45 block mb-1">
                Workflow / Edit Title
              </label>
              <input
                value={workflowTitle}
                onChange={(e) => setWorkflowTitle(e.target.value)}
                className="w-full bg-black/50 border border-white/15 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-[#D0BCFF]"
              />
            </div>
            <div className="flex flex-col justify-end gap-1.5">
              {activeProductionId && (
                <label className="flex items-center gap-2 text-xs text-white/80 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={importIntoCurrent}
                    onChange={(e) => setImportIntoCurrent(e.target.checked)}
                    className="accent-[#D0BCFF]"
                  />
                  Import into current Fabula project ({activeProductionTitle || 'Active'})
                </label>
              )}
              <label className="flex items-center gap-2 text-xs text-[#F6E2A0] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoGraphics}
                  onChange={(e) => setAutoGraphics(e.target.checked)}
                  className="accent-[#D4AF37]"
                />
                Auto-generate Scripture Lower Thirds &amp; Full Page Alpha PNGs
              </label>
            </div>
          </div>

          {/* 1. Stage Project Assets & MultiCorder Session */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-xl border border-white/10 bg-white/[0.025] p-3.5 space-y-2">
              <label className="text-[10px] font-black uppercase tracking-widest text-[#FF8C00] block">
                1. Stage Project Assets
              </label>
              <select
                value={selectedStageProjectId}
                onChange={(e) => setSelectedStageProjectId(e.target.value)}
                className="w-full bg-black/50 border border-white/15 rounded-lg px-2.5 py-2 text-xs"
              >
                <option value="" className="bg-[#120e20]">None (skip Stage project assets)</option>
                {stageProjects.map((p) => (
                  <option key={p.id} value={p.id} className="bg-[#120e20]">
                    {p.name} ({p.showCount} shows · {p.slideCount} slides)
                  </option>
                ))}
              </select>
            </div>

            <div className="rounded-xl border border-white/10 bg-white/[0.025] p-3.5 space-y-2">
              <label className="text-[10px] font-black uppercase tracking-widest text-[#00DAF3] block">
                2. Stage MultiCorder Session
              </label>
              <select
                value={selectedSessionId}
                onChange={(e) => setSelectedSessionId(e.target.value)}
                className="w-full bg-black/50 border border-white/15 rounded-lg px-2.5 py-2 text-xs"
              >
                <option value="" className="bg-[#120e20]">None (skip MultiCorder session)</option>
                {sessions.map((s) => (
                  <option key={s.id} value={s.id} className="bg-[#120e20]">
                    {s.title} · {s.tracks.length} tracks · {formatTimecode(s.durationSec)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 3. Authorized Live Stream Feeds (Account / Reello / Plajah TV) */}
          <div className="rounded-xl border border-white/10 bg-white/[0.025] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[10.5px] font-black uppercase tracking-widest text-emerald-300 flex items-center gap-1.5">
                <ShieldCheck size={14} /> 3. Live Stream Feeds (Account · Reello · Plajah TV)
              </span>
              <button
                onClick={() => void refreshAll()}
                disabled={loadingFeeds}
                className="text-[10px] text-[#00DAF3] hover:underline flex items-center gap-1 font-bold"
              >
                <RefreshCw size={11} className={loadingFeeds ? 'animate-spin' : ''} /> Refresh Feeds
              </button>
            </div>
            <p className="text-[10.5px] text-white/50">
              Permission-enforced: you can only include or record your own account feeds, your own Reello / Plajah TV channels, or org &amp; group feeds you have recording permissions for.
            </p>

            <div className="space-y-1.5 max-h-52 overflow-y-auto custom-scrollbar">
              {authorizedFeeds.length === 0 && deniedFeeds.length === 0 && (
                <p className="text-xs text-white/40 py-2">No live streams currently active.</p>
              )}

              {authorizedFeeds.map((disc) => {
                const { feed, verdict } = disc;
                const checked = selectedFeedIds.has(feed.id);
                const isRec = liveRecFeedId === feed.id;
                return (
                  <div
                    key={feed.id}
                    className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                      checked ? 'border-emerald-400/50 bg-emerald-500/10' : 'border-white/10 bg-black/35'
                    }`}
                  >
                    <label className="flex items-center gap-2.5 min-w-0 cursor-pointer flex-1">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setSelectedFeedIds((prev) => {
                            const next = new Set(prev);
                            if (e.target.checked) next.add(feed.id);
                            else next.delete(feed.id);
                            return next;
                          })
                        }
                        className="accent-emerald-400"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate flex items-center gap-1.5">
                          <Radio size={11} className="text-emerald-400 shrink-0" />
                          {feed.title}
                        </p>
                        <p className="text-[9.5px] text-emerald-300/80 truncate">
                          {feed.origin.toUpperCase()} · {verdict.reason}
                        </p>
                      </div>
                    </label>
                    <button
                      onClick={() => void toggleLiveFeedRecord(disc)}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1 shrink-0 ${
                        isRec ? 'bg-red-600 text-white' : 'bg-white/10 hover:bg-white/20 text-white/80'
                      }`}
                    >
                      {isRec ? <Square size={10} fill="currentColor" /> : <Circle size={10} fill="currentColor" />}
                      <span>{isRec ? `Stop ${formatTimecode(liveRecSec)}` : 'Record Feed'}</span>
                    </button>
                  </div>
                );
              })}

              {deniedFeeds.map(({ feed, verdict }) => (
                <div
                  key={feed.id}
                  className="p-2.5 rounded-xl border border-white/8 bg-black/40 opacity-50 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold truncate flex items-center gap-1.5">
                      <Lock size={11} className="text-amber-400 shrink-0" />
                      {feed.title}
                    </p>
                    <p className="text-[9.5px] text-amber-300/80 truncate">{verdict.reason}</p>
                  </div>
                  <span className="text-[8.5px] font-black uppercase px-2 py-0.5 rounded bg-white/10 text-white/50">
                    No Permission
                  </span>
                </div>
              ))}
            </div>

            {liveCapturedBlobs.length > 0 && (
              <div className="pt-2 border-t border-white/10 flex flex-wrap gap-1.5">
                {liveCapturedBlobs.map((b, i) => (
                  <span key={i} className="px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 text-[10px] font-bold flex items-center gap-1">
                    <Check size={10} /> Captured: {b.label} ({formatTimecode(b.durationSec)})
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <footer className="px-5 py-3.5 border-t border-white/10 bg-black/40 flex items-center justify-between gap-3 shrink-0">
          <button
            onClick={() => {
              window.dispatchEvent(new CustomEvent('OPEN_TRANSCRIPT_GRAPHICS', { detail: {} }));
              onClose();
            }}
            className="px-3.5 py-2 rounded-xl bg-white/8 hover:bg-white/15 border border-white/12 text-xs font-bold flex items-center gap-1.5 text-[#D4AF37]"
          >
            <Layers size={13} /> Open Cue Graphics Studio
          </button>

          <button
            onClick={() => void handleRunWorkflow()}
            disabled={!!status}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#D0BCFF] via-[#FF8C00] to-[#D4AF37] text-black text-xs font-black uppercase tracking-wider flex items-center gap-2 shadow-lg disabled:opacity-50"
          >
            <Sparkles size={14} />
            <span>Populate Bin &amp; Jumpstart Edit</span>
          </button>
        </footer>
      </div>
    </div>
  );
};

export default FabulaWorkflowModal;
