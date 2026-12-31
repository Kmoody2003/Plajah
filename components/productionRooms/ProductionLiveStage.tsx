// components/productionRooms/ProductionLiveStage.tsx — Reworked Elevate Live Classroom Studio
// adapted for Production Rooms:
//   1. SOLO_RECORD — Record local video+audio, audio-only voiceover/podcast, or screen+mic straight
//      into the Production Room's Content HQ assets (with crash-safe IndexedDB backup).
//   2. VIDEO       — Multi-participant live video discussion (useRtcSession + LiveKit SFU),
//      split-stage tiles, raise-hand queue, screen share, live Tela document stage (LiveDocStage),
//      and live session recording straight into Room Assets.
//   3. AUDIO       — Audio-only discussion podium + listener rows + live level meters + raise hand
//      + 48 kHz mixed audio recording straight into Room Assets.

import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  Video, VideoOff, Mic, MicOff, MonitorUp, Radio, Circle, Square, Hand,
  FileText, Download, Upload, Loader2, CheckCircle2, PhoneOff, HardDrive,
  Volume2, Camera, AlertCircle, RotateCcw,
} from 'lucide-react';
import { auth } from '../../services/firebase';
import { useRtcSession } from '../../hooks/useRtcSession';
import { useLiveDocSource } from '../../hooks/useLiveDocSource';
import { SessionRecorder } from '../../services/sessionRecorder';
import { startLocalRecording, deleteLocalRecording, type LiveRecordingSink } from '../../services/localRecordingStore';
import { LevelMeter } from '../live/LevelMeter';
import { LiveDocPicker } from '../live/LiveDocDock';
import MeetingRefusal from '../meetings/MeetingRefusal';
import type { ProductionRoom, ProductionRoomQuotaSummary } from '../../types';
import {
  formatStorageBytes,
  setProductionRoomLiveSession,
  uploadProductionRoomFile,
} from '../../services/productionRoomClient';

const LiveDocStage = lazy(() => import('../live/LiveDocStage'));

export type ProductionStageMode = 'SOLO_RECORD' | 'VIDEO' | 'AUDIO';

export interface ProductionLiveStageProps {
  room: ProductionRoom;
  canCollaborate: boolean;
  canManage: boolean;
  quota: ProductionRoomQuotaSummary | null;
  initialMode?: ProductionStageMode;
  onRecordingSaved?: (assetId: string) => void;
}

interface PendingTake {
  blob: Blob;
  url: string;
  audioOnly: boolean;
  durationSec: number;
  suggestedName: string;
  localRecId?: string;
}

const StreamTile: React.FC<{
  stream: MediaStream | null;
  label: string;
  muted?: boolean;
  mirror?: boolean;
  handRaised?: boolean;
}> = ({ stream, label, muted, mirror, handRaised }) => {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  const hasVideo = !!stream?.getVideoTracks().some(t => t.enabled && t.readyState === 'live');
  return (
    <div className="relative aspect-video rounded-2xl overflow-hidden bg-[#141422] border border-white/10">
      <video
        ref={ref}
        autoPlay
        playsInline
        muted={muted}
        className={`w-full h-full object-cover ${hasVideo ? '' : 'opacity-0'}`}
        style={mirror ? { transform: 'scaleX(-1)' } : undefined}
      />
      {!hasVideo && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
          <div className="w-14 h-14 rounded-full bg-small-orange/20 border border-small-orange/40 text-small-orange grid place-items-center text-lg font-black">
            {label.slice(0, 1).toUpperCase()}
          </div>
          <span className="text-xs text-white/60 font-semibold">{label}</span>
        </div>
      )}
      <div className="absolute left-2.5 bottom-2.5 flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/65 backdrop-blur-sm text-[11px] font-bold text-white">
        <span>{label}</span>
        {handRaised && <span className="text-amber-300" title="Hand raised">✋</span>}
      </div>
    </div>
  );
};

const RemoteAudioTag: React.FC<{ stream: MediaStream }> = ({ stream }) => {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  return <audio ref={ref} autoPlay playsInline />;
};

function fmtClock(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const ProductionLiveStage: React.FC<ProductionLiveStageProps> = ({
  room,
  canCollaborate,
  quota,
  initialMode = 'SOLO_RECORD',
  onRecordingSaved,
}) => {
  const me = auth.currentUser;
  const myUid = me?.uid || '';
  const myName = me?.displayName || 'You';

  const [mode, setMode] = useState<ProductionStageMode>(initialMode);
  const [joinedLive, setJoinedLive] = useState(false);

  // Solo input capture state
  const [soloKind, setSoloKind] = useState<'VIDEO' | 'AUDIO' | 'SCREEN'>('VIDEO');
  const [soloStream, setSoloStream] = useState<MediaStream | null>(null);
  const [soloRecording, setSoloRecording] = useState(false);
  const [soloElapsed, setSoloElapsed] = useState(0);
  const soloRecorderRef = useRef<SessionRecorder | null>(null);
  const soloSinkRef = useRef<LiveRecordingSink | null>(null);
  const soloStartAtRef = useRef<number>(0);

  // Live discussion recording + raise-hand + Tela doc stage
  const [liveRecKind, setLiveRecKind] = useState<'VIDEO' | 'AUDIO'>('VIDEO');
  const [liveElapsed, setLiveElapsed] = useState(0);
  const liveSinkRef = useRef<LiveRecordingSink | null>(null);
  const liveStartAtRef = useRef<number>(0);
  const [raisedHands, setRaisedHands] = useState<Record<string, { name: string; at: number }>>({});
  const [myHandRaised, setMyHandRaised] = useState(false);
  const [showDocPicker, setShowDocPicker] = useState(false);

  // Finished take review & save state
  const [pendingTake, setPendingTake] = useState<PendingTake | null>(null);
  const [takeName, setTakeName] = useState('');
  const [savingTake, setSavingTake] = useState(false);
  const [savePct, setSavePct] = useState(0);
  const [error, setError] = useState('');
  const [savedNotice, setSavedNotice] = useState<{ assetId: string; name: string } | null>(null);

  useEffect(() => {
    if (initialMode) setMode(initialMode);
  }, [initialMode]);

  // RTC session — only connects when the user joins a live VIDEO or AUDIO discussion.
  const onRtcData = useCallback((peerId: string, msg: { type: string; payload?: any }) => {
    if (msg.type === 'hand') {
      setRaisedHands(prev => {
        const next = { ...prev };
        if (msg.payload?.raised) next[peerId] = { name: String(msg.payload?.name || 'Member'), at: Date.now() };
        else delete next[peerId];
        return next;
      });
    }
  }, []);

  const isLiveMode = (mode === 'VIDEO' || mode === 'AUDIO') && joinedLive;
  const rtc = useRtcSession(
    isLiveMode
      ? {
          collectionName: `chat_rooms/${room.chatRoomId}/meeting_rtc`,
          sessionId: 'main',
          topology: 'mesh',
          role: 'participant',
          media: { audio: true, video: mode === 'VIDEO' },
          displayName: myName,
          liveness: true,
        }
      : null,
    {
      autoJoin: true,
      allowedPeerIds: room.visibility === 'PUBLIC' ? undefined : room.memberUids,
      onData: onRtcData,
      sfu: { purpose: mode === 'AUDIO' ? 'huddle' : 'meeting' },
    },
  );

  // Live Tela document stage shared by everyone in this Production Room live discussion
  const liveDoc = useLiveDocSource(
    isLiveMode ? `prodroom_${room.id}` : null,
    {
      hostName: myName,
      audience: room.visibility === 'PUBLIC' ? 'public' : 'members',
      memberUids: room.memberUids,
    },
  );

  // Recording elapsed timers
  useEffect(() => {
    if (!soloRecording) return;
    const t = window.setInterval(() => setSoloElapsed(Math.floor((Date.now() - soloStartAtRef.current) / 1000)), 500);
    return () => window.clearInterval(t);
  }, [soloRecording]);

  useEffect(() => {
    if (!rtc.isRecording) return;
    const t = window.setInterval(() => setLiveElapsed(Math.floor((Date.now() - liveStartAtRef.current) / 1000)), 500);
    return () => window.clearInterval(t);
  }, [rtc.isRecording]);

  // Cleanup solo stream on unmount or mode switch
  const stopSoloPreview = useCallback(() => {
    setSoloStream(prev => {
      prev?.getTracks().forEach(t => t.stop());
      return null;
    });
  }, []);

  useEffect(() => () => {
    stopSoloPreview();
    if (pendingTake?.url) URL.revokeObjectURL(pendingTake.url);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Solo Input Preview & Recording ────────────────────────────────────────
  const startSoloPreview = async (kind: 'VIDEO' | 'AUDIO' | 'SCREEN') => {
    setError('');
    stopSoloPreview();
    try {
      let stream: MediaStream;
      if (kind === 'SCREEN') {
        const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
        try {
          const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
          mic.getAudioTracks().forEach(t => display.addTrack(t));
        } catch { /* mic optional for screen capture */ }
        stream = display;
      } else {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
          video: kind === 'VIDEO' ? { width: { ideal: 1280 }, height: { ideal: 720 } } : false,
        });
      }
      setSoloStream(stream);
    } catch (e: any) {
      setError(e?.message || 'Could not access your camera, microphone, or screen.');
    }
  };

  const beginSoloRecord = async () => {
    if (!canCollaborate) {
      setError('Only Production Room members can save recordings against the room owner’s storage.');
      return;
    }
    setError('');
    setSavedNotice(null);
    let stream = soloStream;
    if (!stream || stream.getTracks().every(t => t.readyState !== 'live')) {
      try {
        await startSoloPreview(soloKind);
        // Re-acquire directly so we have the live reference immediately
        if (soloKind === 'SCREEN') {
          stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
        } else {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true },
            video: soloKind === 'VIDEO' ? { width: { ideal: 1280 }, height: { ideal: 720 } } : false,
          });
        }
        setSoloStream(stream);
      } catch (e: any) {
        setError(e?.message || 'Could not open input device to record.');
        return;
      }
    }

    const audioOnly = soloKind === 'AUDIO';
    const title = `${room.title} · ${audioOnly ? 'Audio' : soloKind === 'SCREEN' ? 'Screen' : 'Video'} Take`;
    const sink = await startLocalRecording({ title, streamId: `prodroom:${room.id}` });
    soloSinkRef.current = sink;

    const recorder = new SessionRecorder({
      audioOnly,
      fps: 24,
      maxSize: 1280,
      onData: chunk => { void sink.write(chunk); },
    });
    const activeStream = stream;
    const started = recorder.start(() => (activeStream ? [activeStream] : []));
    if (!started) {
      await sink.close(false);
      setError('Recording is not supported in this browser.');
      return;
    }
    soloRecorderRef.current = recorder;
    soloStartAtRef.current = Date.now();
    setSoloElapsed(0);
    setSoloRecording(true);
    void setProductionRoomLiveSession(room.id, { active: true, mode: 'SOLO_RECORD', recording: true, notify: false }).catch(() => {});
  };

  const finishSoloRecord = async () => {
    const rec = soloRecorderRef.current;
    const sink = soloSinkRef.current;
    const durationSec = Math.max(1, Math.round((Date.now() - soloStartAtRef.current) / 1000));
    setSoloRecording(false);
    void setProductionRoomLiveSession(room.id, { active: false }).catch(() => {});
    if (!rec) return;
    const blob = await rec.stop();
    soloRecorderRef.current = null;
    await sink?.close(false);
    soloSinkRef.current = null;
    if (!blob || !blob.size) {
      setError('No media was captured. Check that your camera or mic is active.');
      return;
    }
    const audioOnly = soloKind === 'AUDIO';
    const ext = blob.type.includes('mp4') ? (audioOnly ? 'm4a' : 'mp4') : 'webm';
    const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');
    const suggestedName = `${audioOnly ? 'Audio_Take' : soloKind === 'SCREEN' ? 'Screen_Take' : 'Video_Take'}_${stamp}.${ext}`;
    if (pendingTake?.url) URL.revokeObjectURL(pendingTake.url);
    setPendingTake({
      blob,
      url: URL.createObjectURL(blob),
      audioOnly,
      durationSec,
      suggestedName,
      localRecId: sink?.id,
    });
    setTakeName(suggestedName);
  };

  // ── Live Discussion Join / Leave / Record ─────────────────────────────────
  const joinLiveDiscussion = async (targetMode: 'VIDEO' | 'AUDIO') => {
    stopSoloPreview();
    setError('');
    setMode(targetMode);
    setJoinedLive(true);
    if (canCollaborate) {
      void setProductionRoomLiveSession(room.id, { active: true, mode: targetMode, recording: false, notify: true }).catch(() => {});
    }
  };

  const leaveLiveDiscussion = async () => {
    if (rtc.isRecording) await stopLiveDiscussionRecording();
    rtc.leave();
    setJoinedLive(false);
    setMyHandRaised(false);
    setRaisedHands({});
    if (canCollaborate) {
      void setProductionRoomLiveSession(room.id, { active: false }).catch(() => {});
    }
  };

  const toggleHand = () => {
    const next = !myHandRaised;
    setMyHandRaised(next);
    rtc.sendData('hand', { raised: next, name: myName });
  };

  const startLiveDiscussionRecording = async () => {
    if (!canCollaborate) return;
    setError('');
    setSavedNotice(null);
    const audioOnly = mode === 'AUDIO' || liveRecKind === 'AUDIO';
    const sink = await startLocalRecording({
      title: `${room.title} · Live ${audioOnly ? 'Audio' : 'Video'} Discussion`,
      streamId: `prodroom:${room.id}`,
    });
    liveSinkRef.current = sink;
    const ok = rtc.startRecording({
      audioOnly,
      fps: 24,
      maxSize: 1280,
      onData: chunk => { void sink.write(chunk); },
    });
    if (!ok) {
      await sink.close(false);
      liveSinkRef.current = null;
      setError('Could not start recording this live discussion.');
      return;
    }
    liveStartAtRef.current = Date.now();
    setLiveElapsed(0);
    void setProductionRoomLiveSession(room.id, { active: true, mode: mode === 'AUDIO' ? 'AUDIO' : 'VIDEO', recording: true, notify: false }).catch(() => {});
  };

  const stopLiveDiscussionRecording = async () => {
    const sink = liveSinkRef.current;
    const durationSec = Math.max(1, Math.round((Date.now() - liveStartAtRef.current) / 1000));
    const blob = await rtc.stopRecording();
    await sink?.close(false);
    liveSinkRef.current = null;
    void setProductionRoomLiveSession(room.id, { active: true, mode: mode === 'AUDIO' ? 'AUDIO' : 'VIDEO', recording: false, notify: false }).catch(() => {});
    if (!blob || !blob.size) return;
    const audioOnly = mode === 'AUDIO' || liveRecKind === 'AUDIO';
    const ext = blob.type.includes('mp4') ? (audioOnly ? 'm4a' : 'mp4') : 'webm';
    const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');
    const suggestedName = `${audioOnly ? 'Live_Audio_Discussion' : 'Live_Video_Discussion'}_${stamp}.${ext}`;
    if (pendingTake?.url) URL.revokeObjectURL(pendingTake.url);
    setPendingTake({
      blob,
      url: URL.createObjectURL(blob),
      audioOnly,
      durationSec,
      suggestedName,
      localRecId: sink?.id,
    });
    setTakeName(suggestedName);
  };

  // ── Save Recorded Take Straight Into Room Assets ──────────────────────────
  const saveTakeToRoom = async () => {
    if (!pendingTake || !canCollaborate) return;
    setSavingTake(true);
    setSavePct(0);
    setError('');
    try {
      const cleanName = (takeName.trim() || pendingTake.suggestedName).replace(/[\\/]/g, '_');
      const res = await uploadProductionRoomFile(room.id, pendingTake.blob, {
        fileName: cleanName,
        origin: pendingTake.audioOnly ? 'RECORDING_AUDIO' : 'RECORDING_VIDEO',
        recordingDurationSec: pendingTake.durationSec,
        onProgress: pct => setSavePct(Math.round(pct)),
      });
      if (pendingTake.localRecId) {
        void deleteLocalRecording(pendingTake.localRecId).catch(() => {});
      }
      URL.revokeObjectURL(pendingTake.url);
      setPendingTake(null);
      setSavedNotice({ assetId: res.asset.id, name: res.asset.name });
    } catch (e: any) {
      setError(
        e?.code === 'OVER_CAP'
          ? `${e.message} Your recording is still safely backed up on this device — download it locally below.`
          : (e?.message || 'Could not save recording to Production Room assets. You can download it locally below.'),
      );
    } finally {
      setSavingTake(false);
    }
  };

  const downloadTakeLocally = () => {
    if (!pendingTake) return;
    const a = document.createElement('a');
    a.href = pendingTake.url;
    a.download = takeName.trim() || pendingTake.suggestedName;
    a.click();
  };

  const discardTake = () => {
    if (!pendingTake) return;
    if (pendingTake.localRecId) void deleteLocalRecording(pendingTake.localRecId).catch(() => {});
    URL.revokeObjectURL(pendingTake.url);
    setPendingTake(null);
  };

  const remainingBytes = quota && quota.capBytes > 0 ? Math.max(0, quota.capBytes - quota.usedBytes) : null;

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#090910] text-white">
      {/* Studio Mode Switcher Bar */}
      <div className="shrink-0 px-4 py-2.5 border-b border-white/10 bg-[#11111b] flex flex-wrap items-center gap-2">
        <div className="inline-flex p-0.5 rounded-xl bg-black/50 border border-white/10 text-xs">
          {([
            ['SOLO_RECORD', 'Record Take (Input)', Camera],
            ['VIDEO', 'Live Video Discussion', Video],
            ['AUDIO', 'Live Audio Discussion', Mic],
          ] as Array<[ProductionStageMode, string, React.ComponentType<{ className?: string }>]>).map(([m, lbl, Icon]) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                if (joinedLive && m === 'SOLO_RECORD') void leaveLiveDiscussion();
                setMode(m);
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold transition-colors ${
                mode === m ? 'bg-small-orange text-black' : 'text-white/65 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{lbl}</span>
            </button>
          ))}
        </div>

        {remainingBytes !== null && (
          <span className="ml-auto flex items-center gap-1.5 text-[11px] text-white/55">
            <HardDrive className="w-3.5 h-3.5 text-small-orange" />
            <span>{formatStorageBytes(remainingBytes)} free in owner storage</span>
          </span>
        )}
      </div>

      {error && (
        <div role="alert" className="shrink-0 px-4 py-2 bg-rose-500/15 border-b border-rose-500/30 text-xs text-rose-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span className="flex-1">{error}</span>
        </div>
      )}

      {savedNotice && (
        <div className="shrink-0 px-4 py-2.5 bg-emerald-500/15 border-b border-emerald-500/30 text-xs text-emerald-200 flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            Saved <strong>{savedNotice.name}</strong> to Room Assets and alerted team members.
          </span>
          {onRecordingSaved && (
            <button
              type="button"
              onClick={() => onRecordingSaved(savedNotice.assetId)}
              className="px-3 py-1 rounded-lg bg-emerald-400 text-black font-black text-[11px]"
            >
              Open in Content HQ Review
            </button>
          )}
        </div>
      )}

      {/* Pending Take Preview & Save Card */}
      {pendingTake && (
        <div className="shrink-0 m-4 p-4 rounded-3xl bg-[#151523] border border-small-orange/40 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-black text-white">Recording Ready ({fmtClock(pendingTake.durationSec)} · {formatStorageBytes(pendingTake.blob.size)})</h4>
              <p className="text-[11px] text-white/55">Preview your take and save it straight into Production Room Assets (reviewable with timecoded comments).</p>
            </div>
            <button type="button" onClick={discardTake} className="text-xs text-white/50 hover:text-rose-300 flex items-center gap-1">
              <RotateCcw className="w-3.5 h-3.5" /> Discard
            </button>
          </div>
          {pendingTake.audioOnly ? (
            <audio src={pendingTake.url} controls className="w-full" />
          ) : (
            <video src={pendingTake.url} controls className="w-full max-h-64 rounded-2xl bg-black" />
          )}
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={takeName}
              onChange={e => setTakeName(e.target.value)}
              placeholder="Take file name..."
              className="flex-1 min-w-[200px] px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs text-white outline-none focus:border-small-orange/60"
            />
            <button
              type="button"
              onClick={downloadTakeLocally}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold"
            >
              <Download className="w-3.5 h-3.5" /> Local Copy
            </button>
            {canCollaborate && (
              <button
                type="button"
                disabled={savingTake}
                onClick={() => void saveTakeToRoom()}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-small-orange text-black text-xs font-black hover:brightness-110 disabled:opacity-50"
              >
                {savingTake ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Saving {savePct}%</> : <><Upload className="w-3.5 h-3.5" /> Save to Room Assets</>}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Stage Area */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 lg:p-6">
        {mode === 'SOLO_RECORD' ? (
          <div className="max-w-3xl mx-auto space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {([
                ['VIDEO', 'Camera + Mic', Video],
                ['AUDIO', 'Audio Only (Voice / Podcast)', Mic],
                ['SCREEN', 'Screen + Mic', MonitorUp],
              ] as Array<['VIDEO' | 'AUDIO' | 'SCREEN', string, React.ComponentType<{ className?: string }>]>).map(([k, lbl, Icon]) => (
                <button
                  key={k}
                  type="button"
                  disabled={soloRecording}
                  onClick={() => { setSoloKind(k); void startSoloPreview(k); }}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${
                    soloKind === k
                      ? 'border-small-orange bg-small-orange/15 text-white'
                      : 'border-white/10 bg-white/[0.04] text-white/65 hover:bg-white/10'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {lbl}
                </button>
              ))}
            </div>

            <div className="rounded-3xl overflow-hidden bg-[#12121e] border border-white/10 p-4 space-y-4">
              {soloKind === 'AUDIO' ? (
                <div className="h-44 rounded-2xl bg-black/40 border border-white/5 flex flex-col items-center justify-center gap-3 p-4">
                  <div className={`w-16 h-16 rounded-full grid place-items-center ${soloRecording ? 'bg-rose-500/25 border-2 border-rose-400 animate-pulse' : 'bg-small-orange/15 border border-small-orange/40'}`}>
                    <Volume2 className={`w-7 h-7 ${soloRecording ? 'text-rose-300' : 'text-small-orange'}`} />
                  </div>
                  <p className="text-xs font-bold text-white/80">
                    {soloRecording ? `Recording 48 kHz audio · ${fmtClock(soloElapsed)}` : soloStream ? 'Microphone armed and ready' : 'Click "Arm Input" or "Start Recording" to capture audio'}
                  </p>
                </div>
              ) : (
                <StreamTile
                  stream={soloStream}
                  label={soloRecording ? `REC ${fmtClock(soloElapsed)} · ${myName}` : myName}
                  muted
                  mirror={soloKind === 'VIDEO'}
                />
              )}

              <LevelMeter source={soloStream} label="Input Level" />

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                {!soloStream && !soloRecording ? (
                  <button
                    type="button"
                    onClick={() => void startSoloPreview(soloKind)}
                    className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold"
                  >
                    Arm Input Preview
                  </button>
                ) : (
                  <span className="text-[11px] text-white/45">
                    {soloRecording ? 'Crash-safe on-device backup active.' : 'Input live — ready to record.'}
                  </span>
                )}

                {soloRecording ? (
                  <button
                    type="button"
                    onClick={() => void finishSoloRecord()}
                    className="flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-black uppercase tracking-wider"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" /> Stop ({fmtClock(soloElapsed)})
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!canCollaborate}
                    onClick={() => void beginSoloRecord()}
                    className="flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-black uppercase tracking-wider disabled:opacity-40"
                  >
                    <Circle className="w-3.5 h-3.5 fill-current" /> Start Recording
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : !joinedLive ? (
          /* Pre-join lobby for Live Video / Live Audio Discussion */
          <div className="max-w-xl mx-auto mt-6 rounded-3xl bg-white/[0.03] border border-white/10 p-6 text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-small-orange/15 border border-small-orange/30 text-small-orange grid place-items-center">
              {mode === 'VIDEO' ? <Video className="w-7 h-7" /> : <Radio className="w-7 h-7" />}
            </div>
            <div>
              <h3 className="text-base font-black">
                {mode === 'VIDEO' ? 'Live Video Discussion Stage' : 'Live Audio Discussion Podium'}
              </h3>
              <p className="text-xs text-white/55 mt-1 leading-relaxed">
                Scoped directly to <strong>{room.title}</strong> ({room.visibility.replace('_', ' ')}). Present live Tutto documents, share your screen, raise hands, and record straight into Room Assets.
              </p>
            </div>
            {room.activeSession && (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-rose-500/15 border border-rose-400/30 text-xs text-rose-200 font-bold">
                <span className="w-2 h-2 rounded-full bg-rose-400 animate-pulse" />
                {room.activeSession.hostName} is live right now
              </div>
            )}
            <div className="flex justify-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => void joinLiveDiscussion(mode === 'AUDIO' ? 'AUDIO' : 'VIDEO')}
                className="flex items-center gap-2 px-6 py-3 rounded-2xl bg-small-orange text-black text-xs font-black hover:brightness-110"
              >
                {mode === 'VIDEO' ? <Video className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                Join {mode === 'VIDEO' ? 'Video' : 'Audio'} Stage
              </button>
            </div>
          </div>
        ) : rtc.refusal ? (
          <div className="max-w-md mx-auto mt-8">
            <MeetingRefusal refusal={rtc.refusal} onClose={() => void leaveLiveDiscussion()} />
          </div>
        ) : (
          /* Active Live Stage (Video Split-Stage or Audio Podium + Live Tela Doc Stage) */
          <div className="h-full flex flex-col gap-4">
            {/* Hidden remote audio tags for audio-only mode */}
            {mode === 'AUDIO' && rtc.remotePeers.map(p => <RemoteAudioTag key={p.peerId} stream={p.stream} />)}

            {/* Recording notice bar */}
            {rtc.isRecording && (
              <div role="status" className="shrink-0 flex items-center gap-2.5 px-4 py-2 rounded-2xl bg-rose-500/20 border border-rose-400/40 text-xs">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-400 animate-pulse" />
                <strong>Recording live discussion</strong>
                <span className="text-white/65 tabular-nums">{fmtClock(liveElapsed)} · crash-safe local backup active</span>
                <button
                  type="button"
                  onClick={() => void stopLiveDiscussionRecording()}
                  className="ml-auto px-3 py-1 rounded-lg bg-white text-black font-black text-[11px]"
                >
                  Stop &amp; Save Take
                </button>
              </div>
            )}

            {/* Live Stage + Optional Live Tela Doc Split */}
            <div className={`flex-1 min-h-0 grid gap-4 ${liveDoc.active ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'}`}>
              {liveDoc.active && (
                <div className="min-h-[340px] rounded-3xl overflow-hidden border border-white/15 flex flex-col">
                  <Suspense fallback={<div className="p-6 text-xs text-white/50">Loading live Tutto document...</div>}>
                    <LiveDocStage src={liveDoc} />
                  </Suspense>
                </div>
              )}

              {mode === 'VIDEO' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 content-start">
                  <StreamTile
                    stream={rtc.sharingScreen ? rtc.screenStream : rtc.localStream}
                    label={`${myName} (You)`}
                    muted
                    mirror={!rtc.sharingScreen}
                    handRaised={myHandRaised}
                  />
                  {rtc.remotePeers.map(p => (
                    <StreamTile
                      key={p.peerId}
                      stream={p.stream}
                      label={p.name || 'Collaborator'}
                      handRaised={!!raisedHands[p.peerId]}
                    />
                  ))}
                </div>
              ) : (
                /* Audio-Only Podium View (Elevate Talk Stage pattern) */
                <div className="rounded-3xl bg-white/[0.03] border border-white/10 p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-black uppercase tracking-widest text-white/55">Audio Discussion Podium</h4>
                    <span className="text-[11px] text-white/50">{1 + rtc.remotePeers.length} connected</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                    <div className="p-4 rounded-2xl bg-small-orange/10 border border-small-orange/35 flex flex-col items-center gap-2 text-center">
                      <div className="w-12 h-12 rounded-full bg-small-orange text-black grid place-items-center font-black">
                        {myName.slice(0, 1).toUpperCase()}
                      </div>
                      <span className="text-xs font-bold truncate max-w-full">{myName} (You)</span>
                      <LevelMeter source={rtc.localAudioTrack} size="sm" muted={!rtc.audioEnabled} className="w-full" />
                    </div>
                    {rtc.remotePeers.map(p => (
                      <div key={p.peerId} className="p-4 rounded-2xl bg-white/[0.05] border border-white/10 flex flex-col items-center gap-2 text-center">
                        <div className="w-12 h-12 rounded-full bg-white/15 text-white grid place-items-center font-black">
                          {(p.name || 'M').slice(0, 1).toUpperCase()}
                        </div>
                        <span className="text-xs font-bold truncate max-w-full">
                          {p.name || 'Collaborator'} {raisedHands[p.peerId] ? '✋' : ''}
                        </span>
                        <LevelMeter source={p.stream} size="sm" className="w-full" />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Control Dock */}
            <div className="shrink-0 p-3 rounded-2xl bg-[#13131f] border border-white/10 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={rtc.toggleAudio}
                className={`p-2.5 rounded-xl ${rtc.audioEnabled ? 'bg-white/10 hover:bg-white/15 text-white' : 'bg-rose-500 text-white'}`}
                title={rtc.audioEnabled ? 'Mute mic' : 'Unmute mic'}
              >
                {rtc.audioEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
              </button>

              {mode === 'VIDEO' && (
                <>
                  <button
                    type="button"
                    onClick={rtc.toggleVideo}
                    className={`p-2.5 rounded-xl ${rtc.videoEnabled ? 'bg-white/10 hover:bg-white/15 text-white' : 'bg-rose-500 text-white'}`}
                    title={rtc.videoEnabled ? 'Turn camera off' : 'Turn camera on'}
                  >
                    {rtc.videoEnabled ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={rtc.toggleScreenShare}
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold ${
                      rtc.sharingScreen ? 'bg-small-orange text-black' : 'bg-white/10 hover:bg-white/15 text-white'
                    }`}
                  >
                    <MonitorUp className="w-4 h-4" /> {rtc.sharingScreen ? 'Stop Share' : 'Share Screen'}
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={toggleHand}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold ${
                  myHandRaised ? 'bg-amber-400 text-black' : 'bg-white/10 hover:bg-white/15 text-white'
                }`}
              >
                <Hand className="w-4 h-4" /> {myHandRaised ? 'Lower Hand' : 'Raise Hand'}
              </button>

              {canCollaborate && (
                <button
                  type="button"
                  onClick={() => setShowDocPicker(true)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white"
                >
                  <FileText className="w-4 h-4 text-small-orange" /> Present Tutto Doc
                </button>
              )}

              {canCollaborate && (
                rtc.isRecording ? (
                  <button
                    type="button"
                    onClick={() => void stopLiveDiscussionRecording()}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500 text-white text-xs font-black"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" /> Stop Rec
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-1">
                    {mode === 'VIDEO' && (
                      <select
                        aria-label="Recording format"
                        value={liveRecKind}
                        onChange={e => setLiveRecKind(e.target.value as 'VIDEO' | 'AUDIO')}
                        className="px-2 py-2 rounded-xl bg-black/50 border border-white/10 text-[11px] text-white outline-none"
                      >
                        <option value="VIDEO">Video</option>
                        <option value="AUDIO">Audio</option>
                      </select>
                    )}
                    <button
                      type="button"
                      onClick={() => void startLiveDiscussionRecording()}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/20 border border-rose-400/40 hover:bg-rose-500/35 text-rose-200 text-xs font-black"
                    >
                      <Circle className="w-3.5 h-3.5 fill-current" /> Record to Room
                    </button>
                  </div>
                )
              )}

              <button
                type="button"
                onClick={() => void leaveLiveDiscussion()}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black"
              >
                <PhoneOff className="w-4 h-4" /> Leave
              </button>
            </div>
          </div>
        )}
      </div>

      {showDocPicker && (
        <LiveDocPicker src={liveDoc} onClose={() => setShowDocPicker(false)} />
      )}
    </div>
  );
};

export default ProductionLiveStage;
