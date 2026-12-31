/**
 * MobileLiveStreamer — Phone-first live broadcast interface.
 *
 * Streamer view: portrait camera preview, bottom control dock, slide-up chat.
 * Viewer view: full-screen video, overlay chat, reaction animations.
 *
 * Stream lifecycle (the platform-wide operational logic for live):
 *   GO LIVE  → stream doc + auto-post on the author's timeline + follower
 *              notification + FIRST_LIVE_STREAM achievement + recording starts.
 *   LIVE     → WebRTC broadcast to viewers (offer/answer per viewer — this is
 *              what makes "is actually live" verifiable), live viewer count +
 *              total views, camera flip via replaceTrack (recording unaffected
 *              because it captures a canvas mix, not the raw camera track).
 *   END      → prompt: SAVE (recording → Reello "Past Live Streams" + the
 *              timeline post becomes the replay) or DELETE (post removed).
 *
 * Layout: everything is contained — fixed inset-0 + real pt-safe/pb-safe
 * utilities + dvh-based sheets so no control ever renders off-screen.
 */

import { studioKey } from '../services/fabula/fabulaSync';
import { createPortal } from 'react-dom';
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Radio, X, Camera, CameraOff, Video, Mic, MicOff, FlipHorizontal2, MessageCircle,
  Users, Share2, Check, Heart, Send, ChevronDown, Eye, Zap, Sparkles,
  Clock, Settings, Volume2, VolumeX, RotateCcw, ArrowLeft, Save, Trash2,
  LayoutGrid, Monitor, UserSquare2, Columns2, MonitorSmartphone, Plus, BarChart3,
  FileText, HardDriveDownload, FolderOpen, Download, ShieldCheck, Clapperboard, Smile, SmilePlus, Music2, Gamepad2,
} from 'lucide-react';
// Live party games launched from the stream (Sketch Rush, Brain Rush, Crowd Says, Impostor Night).
const LiveGameDock = React.lazy(() => import('./liveGames/LiveGameDock'));
import { LiveComposer, type ComposerMode, LOOKS, type LookId, AMBIENT_FX, type AmbientFx } from '../services/liveComposer';
import type { LensId } from '../services/lenses/lensEngine';
import { LensPicker, LensVideoOverlay } from './LensVideoOverlay';
import { tapToFrame } from '../services/lenses/auraOrbs';
import { buildVTuberFromSheet, KAIJU_VTUBER_PRESETS } from '../services/vtuber/avatarFactory';
import { buildBodyRig } from '../services/vtuber/bodyPuppet';
import { VoiceFX, VOICE_EFFECTS, type VoiceEffectId } from '../services/voiceFX';
import {
  auth, db, createPost, updatePost, deletePost, notifyFollowers, uploadVideo, finalizeLiveRecording, addReplayToFastChannel, allocateChannelNumber, setChannelName, scheduleLiveInterrupt,
} from '../services/backendService';
import { startCloudRecording, type LiveCloudSink } from '../services/liveCloudRecorder';
import { LiveAudioMixer, type MixSourceState } from '../services/liveAudioMixer';
import { startMuxRelay, type MuxRelayHandle, type MuxRelayStatus } from '../services/liveMuxRelay';
import { attachLiveHls } from '../services/liveHlsPlayback';
import { LiveSoundSheet } from './live/LiveSoundSheet';
import { LevelMeter } from './live/LevelMeter';
import { CINEMATIC_LUTS, generate3dCubeText } from '../services/color/cinematicLutLibrary';
import { LutStrip } from './live/LiveMediaSheet';
import LiveDocDock from './live/LiveDocDock';

import { usePresence } from '../hooks/usePresence';
import { CallControlBar } from './call/CallControls';
import { unlockAchievementByTrigger } from '../services/achievementService';
import { publishLiveDiscovery, endLiveDiscovery, endLiveDiscoveryByStream, saveSessionRecording, heartbeatLiveDiscovery } from '../services/liveStreamService';
import { HEARTBEAT_INTERVAL_MS } from '../services/liveFeedLiveness';
import { buildShareUrl } from '../services/deepLinkService';
import { useRtcSession } from '../hooks/useRtcSession';
import { HQ_AUDIO, IS_MOBILE_DEVICE, tuneVideoTrack } from '../services/rtcCore';
import { beginBroadcastProfile, endBroadcastProfile, fpsBitrateFactor, setStreamFps, STREAM_FPS_OPTIONS, type StreamFps } from '../services/streamFps';
import { CameraRig, isPhoneLike, type RigState } from '../services/camera/cameraRig';
import { closeNativeLive, flipNativeLive, nativeLiveAvailable, nativeRecordingBlob, onNativeLive, openNativeLive, saveNativeToGallery, setNativeMute, setNativeZoom, startNativeLive, type NativeLiveHandle, type NativeLiveStatus } from '../services/nativeLive';
import { CameraProblem, CameraSheet, CamModeToggle, LensPills, NativeZoomPills, LensRow, loadCamUiMode, PillChoice, ProPanel, saveCamUiMode, SheetToggle, type CamUiMode, type ProTab } from './live/CameraDeck';
import { set as idbSet } from 'idb-keyval';

// Bump on each camera/flip change so we can confirm on-device which build is actually running
// (shown on the Go-Live setup screen). If the visible tag doesn't match, the device is on cached code.
const CAM_BUILD = 'rig-1';
import {
  startLocalRecording, pickRecordingFile, supportsFilePicker,
  downloadLocalRecording, markLocalRecordingUploaded, deleteLocalRecording,
  listPendingLocalRecordings, assembleLocalRecording, type LiveRecordingSink, type LocalRecordingMeta,
} from '../services/localRecordingStore';
import StreamRecoveryList from './StreamRecoveryList';
import { LiveEmoteLayer, type LiveEmoteLayerHandle } from './emotes/LiveEmoteLayer';
import { EmoteTray } from './emotes/EmoteTray';
import { EmotePicker } from './emotes/EmotePicker';
import { EmoteChatText, EmoteSuggest } from './emotes/EmoteChatText';
import { EmoteStudioSheet } from './emotes/EmoteStudioSheet';
import { useChannelEmotes, useViewerEmoteAccess } from '../services/emotes/emoteLive';
import { smartLightingService } from '../services/smartLightingService';
import { emoteById, emoteByCode } from '../services/emotes/emoteLibrary';
import { ACCESS_LABEL, canUseEmote, completeEmote, isEmoteOnly, parseEmoteText } from '../services/emotes/emoteEngine';
import type { StreamEmoteSettings } from '../services/emotes/emoteTypes';
import {
  doc, collection, addDoc, setDoc, updateDoc, increment, deleteDoc,
  query, orderBy, limit, arrayUnion, arrayRemove,
} from 'firebase/firestore';
import { onSnapshot } from '../services/safeSnapshot';
import { postableDepartments, type PostableOrg } from '../services/reello/orgChannels';
import { CANVAS_BRAND } from '../services/tela/telaBrand';

// ─── ICE + helpers ────────────────────────────────────────────────────────────

const ICE = { iceServers: [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
] };

const uid4 = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

// ─── Types ────────────────────────────────────────────────────────────────────

interface ChatMsg { id: string; user: string; text: string; ts: number }
interface Reaction { id: string; emoji: string; x: number }

export interface MobileLiveStreamerProps {
  /** 'streamer' = broadcaster; 'viewer' = watcher */
  mode: 'streamer' | 'viewer';
  /** Required for viewer mode */
  streamId?: string;
  /** Stream title set by broadcaster */
  title?: string;
  ownerName?: string;
  /** Optional club scoping — when set the stream is tagged to the club. */
  clubId?: string;
  /** Private (club-only) stream: skips the public timeline post + follower ping. */
  isPrivate?: boolean;
  /** Extra producer UI drawn over the live screen (e.g. the sports scorebug panel), keyed to the stream id. */
  liveOverlay?: (streamId: string) => React.ReactNode;
  /** Offered in stream settings: leave the camera for TV Studio and the pro modes. */
  onOpenStudio?: () => void;
  /** Streamer: pre-filled stream title (e.g. a game match "A vs B"). */
  initialTitle?: string;
  /** Streamer: drawn onto every program frame viewers receive (e.g. a live game board). Engages the composer. */
  programOverlay?: (ctx: CanvasRenderingContext2D, W: number, H: number, dt: number) => void;
  /** Streamer: called once with the stream id when the broadcast starts. */
  onLive?: (streamId: string) => void;
  onClose: () => void;
}

/** A control in the live dock. */
const DockButton: React.FC<{ label: string; onClick: () => void; on?: boolean; alert?: boolean; children: React.ReactNode }> = ({ label, onClick, on, alert, children }) => (
  <button onClick={onClick} aria-label={label} aria-pressed={on} className="flex flex-col items-center gap-1 text-white">
    <div className={`w-12 h-12 rounded-full backdrop-blur flex items-center justify-center active:scale-90 transition-transform ${alert ? 'bg-red-500' : on ? 'bg-white text-black' : 'bg-black/35'}`}>{children}</div>
    <span className="text-[10px] font-semibold">{label}</span>
  </button>
);

// ─── Shared hook: live chat subscription ──────────────────────────────────────

function useLiveChat(streamId: string | null) {
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  useEffect(() => {
    if (!streamId) return;
    const q = query(
      collection(db, 'streams', streamId, 'chat'),
      orderBy('ts', 'desc'),
      limit(50),
    );
    return onSnapshot(q, snap => {
      setMsgs(snap.docs.map(d => ({ id: d.id, ...d.data() } as ChatMsg)).reverse());
    });
  }, [streamId]);
  return msgs;
}

/** Sends a chat line. Resolves to null on success, or a message to show — never fails silently
 *  (a signed-out viewer or a rejected write used to just make the message vanish). */
async function sendChat(streamId: string, text: string): Promise<string | null> {
  const user = auth.currentUser;
  const body = text.trim().slice(0, 500);
  if (!body) return null;
  if (!user) return 'Sign in to chat.';
  try {
    await addDoc(collection(db, 'streams', streamId, 'chat'), {
      user: user.displayName || 'Viewer',
      text: body,
      ts: Date.now(),
      uid: user.uid,
    });
    return null;
  } catch (e: any) {
    console.warn('[live chat] send failed', e?.code || e?.message);
    return e?.code === 'permission-denied' ? "You can't chat in this stream." : "Message didn't send — check your connection and try again.";
  }
}

// ─── Audience emotes + polls (Twitch-style, on the same Firestore rails as chat) ──────

// Emotes moved to the Reello Live emote system (components/emotes, services/emotes): a 190-emote
// library, chorus, Crowd Light, kaiju summons. Old clients' `{type:'emote', emoji}` events still map
// onto library emotes via their `unicode`.

const HOST_ACCESS = { isCreator: true };

/** Chat send gate for emote-only mode. Returns an error string, or null when the message may go. */
function emoteOnlyBlock(text: string, settings: StreamEmoteSettings, channel: ReturnType<typeof useChannelEmotes>): string | null {
  if (!settings.emoteOnly || !text.trim()) return null;
  return isEmoteOnly(parseEmoteText(text, c => emoteByCode(c, channel))) ? null : 'Emote-only chat is on — send emotes (tap the 🙂 button or type :code:).';
}

/** Viewer → host: "I tapped here" (normalized frame coords) for the Aura lens's collectible orbs. */
async function sendOrbTap(streamId: string, x: number, y: number) {
  const user = auth.currentUser;
  if (!user) return;
  await addDoc(collection(db, 'streams', streamId, 'events'), {
    type: 'orbTap', x, y, name: (user.displayName || 'Viewer').slice(0, 24), uid: user.uid, ts: Date.now(),
  });
}

/** Host-side: fires for each NEW audience event — emotes become on-stream bursts, orb taps collect orbs. */
function useLiveEvents(streamId: string | null, onEmote: (emoji: string) => void, onOrbTap?: (x: number, y: number, who: string) => void) {
  const cbRef = useRef(onEmote); cbRef.current = onEmote;
  const orbRef = useRef(onOrbTap); orbRef.current = onOrbTap;
  useEffect(() => {
    if (!streamId) return;
    const since = Date.now();
    const qy = query(collection(db, 'streams', streamId, 'events'), orderBy('ts', 'desc'), limit(24));
    return onSnapshot(qy, (snap: any) => {
      snap.docChanges().forEach((ch: any) => {
        if (ch.type !== 'added') return;
        const d = ch.doc.data();
        if (d?.ts > since && d?.type === 'emote' && typeof d.emoji === 'string') cbRef.current(d.emoji.slice(0, 8));
        else if (d?.ts > since && d?.type === 'orbTap' && Number.isFinite(d.x) && Number.isFinite(d.y)) {
          orbRef.current?.(Math.max(0, Math.min(1, d.x)), Math.max(0, Math.min(1, d.y)), String(d.name || 'Viewer').slice(0, 24));
        }
      });
    });
  }, [streamId]);
}

interface LivePoll { id: string; q: string; options: string[]; closed?: boolean; createdAt: number }

/** Both sides: the active poll (on the stream doc) + live vote tallies + my vote. */
function usePoll(streamId: string | null) {
  const [poll, setPoll] = useState<LivePoll | null>(null);
  const [counts, setCounts] = useState<number[]>([]);
  const [myVote, setMyVote] = useState<number | null>(null);
  useEffect(() => {
    if (!streamId) return;
    return onSnapshot(doc(db, 'streams', streamId), (snap: any) => setPoll(snap.data()?.activePoll ?? null));
  }, [streamId]);
  const pollId = poll?.id;
  useEffect(() => {
    setCounts([]); setMyVote(null);
    if (!streamId || !pollId) return;
    return onSnapshot(collection(db, 'streams', streamId, 'polls', pollId, 'votes'), (snap: any) => {
      const c: number[] = []; let mine: number | null = null;
      snap.forEach((d: any) => {
        const opt = d.data()?.opt;
        if (typeof opt === 'number') { c[opt] = (c[opt] || 0) + 1; if (d.id === auth.currentUser?.uid) mine = opt; }
      });
      setCounts(c); setMyVote(mine);
    });
  }, [streamId, pollId]);
  return { poll, counts, myVote };
}

async function castVote(streamId: string, pollId: string, opt: number) {
  const user = auth.currentUser; if (!user) return;
  await setDoc(doc(db, 'streams', streamId, 'polls', pollId, 'votes', user.uid), { opt, ts: Date.now() });
}

/** Parse a dictated poll: "Your question…? option A or option B or option C". */
export function parsePollDictation(text: string): { q: string; options: string[] } {
  const t = text.trim();
  const qm = t.indexOf('?');
  if (qm > 0) {
    const q = t.slice(0, qm + 1).trim();
    const options = t.slice(qm + 1).split(/\s+or\s+|,/i).map(s => s.trim()).filter(Boolean).slice(0, 4);
    return { q, options: options.length >= 2 ? options : [] };
  }
  return { q: t, options: [] };
}

/** Voice dictation via the Web Speech API (Chrome/Android; no-op elsewhere). */
function useDictation(onText: (t: string) => void) {
  const [listening, setListening] = useState(false);
  const recRef = useRef<any>(null);
  const onTextRef = useRef(onText); onTextRef.current = onText;
  const SR = typeof window !== 'undefined' ? ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition) : null;
  const start = () => {
    if (!SR || listening) return;
    const rec = new SR();
    rec.lang = navigator.language || 'en-US';
    rec.interimResults = false; rec.maxAlternatives = 1; rec.continuous = false;
    rec.onresult = (e: any) => { const t = e.results?.[0]?.[0]?.transcript; if (t) onTextRef.current(t); };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec; setListening(true);
    try { rec.start(); } catch { setListening(false); }
  };
  const stop = () => { try { recRef.current?.stop(); } catch { /* */ } };
  return { listening, supported: !!SR, start, stop };
}

/** The animated poll card — shared by streamer (results + end) and viewers (tap to vote). */
const LivePollCard: React.FC<{
  poll: LivePoll; counts: number[]; myVote: number | null;
  onVote?: (i: number) => void; onEnd?: () => void;
}> = ({ poll, counts, myVote, onVote, onEnd }) => {
  const total = counts.reduce((a, b) => a + (b || 0), 0);
  const max = Math.max(0, ...counts.map(c => c || 0));
  return (
    <motion.div
      initial={{ opacity: 0, y: -18, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -12, scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 380, damping: 28 }}
      className="rounded-2xl overflow-hidden border border-white/15 bg-[#141019]/85 backdrop-blur-xl shadow-2xl pointer-events-auto">
      <div className="h-1 bg-gradient-to-r from-[#6B0099] via-[#FF8C00] to-[#6B0099] bg-[length:200%_100%] animate-[gradient-x_3s_linear_infinite]" />
      <div className="px-3 pt-2.5 pb-1.5">
        <p className="text-[13px] font-black text-white leading-snug">📊 {poll.q}</p>
      </div>
      <div className="px-2.5 pb-2 space-y-1.5">
        {poll.options.map((opt, i) => {
          const n = counts[i] || 0;
          const pct = total ? Math.round((n / total) * 100) : 0;
          const won = !!poll.closed && n === max && max > 0;
          return (
            <button key={i} disabled={!onVote || !!poll.closed} onClick={() => onVote?.(i)}
              className={`relative w-full rounded-xl overflow-hidden border text-left transition-all active:scale-[0.98] ${myVote === i ? 'border-orange-400' : 'border-white/10'} ${won ? 'ring-2 ring-yellow-400/80' : ''}`}>
              <div className="absolute inset-y-0 left-0 bg-gradient-to-r from-[#6B0099]/75 to-[#FF8C00]/75 transition-[width] duration-700 ease-out"
                style={{ width: total ? `${Math.max(pct, 5)}%` : '0%' }} />
              <div className="relative flex items-center justify-between gap-2 px-3 py-2">
                <span className="text-[12px] font-bold text-white truncate">{won ? '🏆 ' : ''}{opt}{myVote === i ? ' ✓' : ''}</span>
                <span className="text-[11px] font-black text-white/85 tabular-nums shrink-0">{pct}%</span>
              </div>
            </button>
          );
        })}
      </div>
      <div className="px-3 pb-2 flex items-center justify-between">
        <span className="text-[10px] text-white/40">{total} vote{total === 1 ? '' : 's'}{poll.closed ? ' · final 🎉' : onVote ? ' · tap to vote' : ''}</span>
        {onEnd && !poll.closed && <button onClick={onEnd} className="text-[10px] font-black text-orange-300 uppercase tracking-wide">End poll</button>}
      </div>
    </motion.div>
  );
};

/** Poll creation sheet — type it, or dictate it ("Question…? A or B or C"). */
const PollComposer: React.FC<{ onLaunch: (q: string, options: string[]) => void; onClose: () => void }> = ({ onLaunch, onClose }) => {
  const [q, setQ] = useState('');
  const [opts, setOpts] = useState<string[]>(['', '']);
  const dict = useDictation(t => {
    const parsed = parsePollDictation(t);
    if (parsed.q) setQ(parsed.q);
    if (parsed.options.length >= 2) setOpts(parsed.options);
  });
  const clean = opts.map(o => o.trim()).filter(Boolean);
  const valid = q.trim().length > 1 && clean.length >= 2;
  return (
    <div className="fixed inset-0 z-[240] bg-black/70 backdrop-blur-sm flex items-end justify-center" onClick={onClose}>
      <div className="w-full max-w-md bg-[#17121e] border border-white/12 rounded-t-3xl p-4 pb-8" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <p className="text-white font-black text-sm">📊 New poll</p>
          <div className="flex items-center gap-2">
            {dict.supported && (
              <button onClick={() => (dict.listening ? dict.stop() : dict.start())}
                className={`px-3 py-1.5 rounded-full text-[11px] font-bold flex items-center gap-1.5 ${dict.listening ? 'bg-red-500 text-white animate-pulse' : 'bg-white/10 text-white/80'}`}>
                <Mic size={12} /> {dict.listening ? 'Listening…' : 'Dictate'}
              </button>
            )}
            <button onClick={onClose} className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center"><X size={14} className="text-white" /></button>
          </div>
        </div>
        {dict.supported && <p className="text-[10px] text-white/35 mb-2">Say: “Your question? option A <b>or</b> option B <b>or</b> option C”</p>}
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Ask your audience…"
          className="w-full bg-white/[0.06] border border-white/12 rounded-xl px-3 py-2.5 text-white text-sm placeholder-white/30 focus:outline-none focus:border-orange-400/60 mb-2" />
        {opts.map((o, i) => (
          <div key={i} className="flex gap-1.5 mb-1.5">
            <input value={o} onChange={e => setOpts(p => p.map((x, j) => (j === i ? e.target.value : x)))} placeholder={`Option ${i + 1}`}
              className="flex-1 bg-white/[0.06] border border-white/12 rounded-xl px-3 py-2 text-white text-sm placeholder-white/30 focus:outline-none focus:border-orange-400/60" />
            {opts.length > 2 && (
              <button onClick={() => setOpts(p => p.filter((_, j) => j !== i))} className="w-9 rounded-xl bg-white/[0.06] text-white/50 flex items-center justify-center"><X size={13} /></button>
            )}
          </div>
        ))}
        {opts.length < 4 && (
          <button onClick={() => setOpts(p => [...p, ''])} className="text-[11px] font-bold text-white/50 flex items-center gap-1 mb-3"><Plus size={12} /> Add option</button>
        )}
        <button disabled={!valid} onClick={() => onLaunch(q.trim(), clean)}
          className="w-full py-3 rounded-2xl font-black text-sm bg-gradient-to-r from-[#6B0099] to-[#FF8C00] text-white disabled:opacity-40">
          🚀 Launch poll
        </button>
      </div>
    </div>
  );
};

// ─── Crash containment ────────────────────────────────────────────────────────
// A failure inside the live UI must NEVER take down the whole platform. This
// boundary contains it to the overlay, shows the real error (so it's
// diagnosable, not a white screen), and lets the user close back to the app.

class LiveErrorBoundary extends React.Component<
  { onClose: () => void; children: React.ReactNode },
  { error: string | null }
> {
  state = { error: null as string | null };
  static getDerivedStateFromError(e: any) {
    return { error: String(e?.message || e).slice(0, 300) };
  }
  componentDidCatch(e: any, info: any) {
    console.error('[Live] UI crashed:', e, info?.componentStack);
  }
  render() {
    if (this.state.error) {
      return (
        <div className="fixed inset-0 z-[210] bg-black/95 flex flex-col items-center justify-center gap-4 px-8 text-center">
          <Radio size={32} className="text-red-400" />
          <p className="text-white font-black">The live screen hit an error</p>
          <p className="text-white/45 text-xs leading-relaxed break-words max-w-sm">{this.state.error}</p>
          <button onClick={this.props.onClose}
            className="mt-2 px-8 py-3.5 bg-white/10 border border-white/15 rounded-2xl text-white font-bold text-sm">
            Close
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

// ─── Manual pro camera controls ───────────────────────────────────────────────
// Driven entirely by the device's real MediaStreamTrack.getCapabilities() — we only
// render a control the hardware actually exposes, and apply it live via
// applyConstraints. Some controls (focus distance, shutter, ISO, colour temperature)
// require flipping the matching *Mode to 'manual' first, done in the same call.
const PRO_CAPS: { key: string; label: string; mode?: string }[] = [
  { key: 'zoom', label: 'Zoom' },
  { key: 'focusDistance', label: 'Focus', mode: 'focusMode' },
  { key: 'exposureCompensation', label: 'Exposure' },
  { key: 'exposureTime', label: 'Shutter', mode: 'exposureMode' },
  { key: 'iso', label: 'ISO', mode: 'exposureMode' },
  { key: 'colorTemperature', label: 'White balance', mode: 'whiteBalanceMode' },
  { key: 'brightness', label: 'Brightness' },
  { key: 'contrast', label: 'Contrast' },
  { key: 'saturation', label: 'Saturation' },
  { key: 'sharpness', label: 'Sharpness' },
];
const CameraProControls: React.FC<{ track: MediaStreamTrack | null }> = ({ track }) => {
  const [caps, setCaps] = useState<any>(null);
  const [vals, setVals] = useState<Record<string, number>>({});
  const [torch, setTorch] = useState(false);

  useEffect(() => {
    if (!track || track.kind !== 'video') { setCaps(null); return; }
    try {
      const c: any = track.getCapabilities?.() ?? {};
      const s: any = track.getSettings?.() ?? {};
      setCaps(c);
      const v: Record<string, number> = {};
      PRO_CAPS.forEach(({ key }) => { if (c[key]) v[key] = typeof s[key] === 'number' ? s[key] : c[key].min; });
      setVals(v); setTorch(!!s.torch);
    } catch { setCaps(null); }
  }, [track]);

  if (!track) return <p className="text-[11px] text-white/40 px-3 py-2">Start the camera to adjust controls.</p>;
  const apply = (adv: any) => { track.applyConstraints({ advanced: [adv] }).catch(() => {}); };
  const numeric = caps ? PRO_CAPS.filter(({ key }) => caps[key] && typeof caps[key].min === 'number' && caps[key].max > caps[key].min) : [];
  const hasTorch = !!caps?.torch;
  // Frame rate lives in the stream picker (24/30/60), which sets it for the whole pipeline — a
  // camera-only switch here left the program/encoder at another rate (judder).
  if (!numeric.length && !hasTorch) return <p className="text-[11px] text-white/40 px-3 py-2">This camera doesn't expose manual controls in the browser.</p>;

  return (
    <div className="px-1 pb-1 space-y-3">
      {hasTorch && (
        <div className="flex gap-2">
          <button onClick={() => { const t = !torch; setTorch(t); apply({ torch: t }); }} className={`flex-1 py-2 rounded-lg text-[11px] font-bold ${torch ? 'bg-orange-500 text-black' : 'bg-white/8 text-white'}`}>Torch {torch ? 'on' : 'off'}</button>
        </div>
      )}
      {numeric.map(({ key, label, mode }) => {
        const c = caps[key];
        return (
          <div key={key}>
            <div className="text-[10px] text-white/50 mb-1">{label}</div>
            <input type="range" min={c.min} max={c.max} step={c.step || (c.max - c.min) / 100} value={vals[key] ?? c.min}
              onChange={e => { const val = parseFloat(e.target.value); setVals(p => ({ ...p, [key]: val })); apply(mode ? { [mode]: 'manual', [key]: val } : { [key]: val }); }}
              className="w-full accent-orange-500" />
          </div>
        );
      })}
    </div>
  );
};

// If the demo asset is the full character SHEET (squarish, large), crop to the clear
// front-facing face close-up (lower-right) so the puppet is a clean talking head — the
// face tracker builds from one detected face, not a multi-view sheet. A pre-cropped
// portrait (non-square) is passed through unchanged.
// A built-in demo character: a multi-view sheet + the face region to crop (as fractions of
// the sheet). Each drawing lays the face out differently, so the crop rect is per-character.
// `body` describes the FULL-BODY view for the pose-driven paper doll: where it is on the
// sheet, where the head splits, and (when the arms hang clear of the body) the arm regions.
type DemoAvatar = {
  id: string; name: string; emoji: string; url: string;
  crop: { sx: number; sy: number; sw: number; sh: number };
  /** Face-swap performance anchors (fractions of the FACE crop): jaw hinge, eyes, mouth. */
  puppet?: { jawSplit?: number; face?: { eyeL?: { x: number; y: number; r: number }; eyeR?: { x: number; y: number; r: number }; mouth?: { x: number; y: number; w: number } } };
  body?: { crop: { sx: number; sy: number; sw: number; sh: number }; headSplit: number; arms?: { w: number; y0: number; y1: number } };
};
const DEMO_AVATARS: DemoAvatar[] = [
  { id: 'anime',   name: 'Aiko',  emoji: '🎌', url: '/vtuber/demo-character.png', crop: { sx: 0.785, sy: 0.485, sw: 0.215, sh: 0.29 },
    puppet: { jawSplit: 0.7, face: { eyeL: { x: 0.36, y: 0.47, r: 0.09 }, eyeR: { x: 0.64, y: 0.47, r: 0.09 }, mouth: { x: 0.5, y: 0.78, w: 0.26 } } },
    body: { crop: { sx: 0.005, sy: 0.03, sw: 0.30, sh: 0.96 }, headSplit: 0.21 } }, // hands in pockets — no arm cut
  { id: 'cartoon', name: 'Kal',   emoji: '🎨', url: '/vtuber/demo-southpark.png', crop: { sx: 0.02,  sy: 0.01,  sw: 0.29,  sh: 0.36 },
    puppet: { jawSplit: 0.76, face: { eyeL: { x: 0.38, y: 0.45, r: 0.12 }, eyeR: { x: 0.62, y: 0.45, r: 0.12 }, mouth: { x: 0.5, y: 0.8, w: 0.3 } } },
    body: { crop: { sx: 0.02, sy: 0.01, sw: 0.30, sh: 0.46 }, headSplit: 0.52, arms: { w: 0.18, y0: 0.52, y1: 0.85 } } },
];
// Default body proportions for uploaded drawings (assumes a standing A-pose character).
const UPLOAD_BODY = { headSplit: 0.22, arms: { w: 0.2, y0: 0.2, y1: 0.62 } };

// Crop one face out of a character sheet and key its backdrop to transparent (so the
// face-swap overlays just the character, not a rectangle). Sampled from a corner, so it
// works for both a solid studio backdrop and a plain white sheet.
async function cropSheetFace(blob: Blob, crop: DemoAvatar['crop']): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(blob);
    const sx = Math.round(bmp.width * crop.sx), sy = Math.round(bmp.height * crop.sy);
    const sw = Math.round(bmp.width * crop.sw), sh = Math.round(bmp.height * crop.sh);
    const c = document.createElement('canvas'); c.width = sw; c.height = sh;
    const cx = c.getContext('2d')!;
    cx.drawImage(bmp, sx, sy, sw, sh, 0, 0, sw, sh);
    bmp.close();
    try {
      const img = cx.getImageData(0, 0, sw, sh), d = img.data;
      const br = d[0], bg = d[1], bb = d[2];
      const tol = 66;
      for (let i = 0; i < d.length; i += 4) {
        const dist = Math.abs(d[i] - br) + Math.abs(d[i + 1] - bg) + Math.abs(d[i + 2] - bb);
        if (dist < tol) d[i + 3] = 0;
        else if (dist < tol * 1.7) d[i + 3] = Math.round(((dist - tol) / (tol * 0.7)) * 255);
      }
      cx.putImageData(img, 0, 0);
    } catch { /* keep opaque if imagedata is blocked */ }
    const out = await new Promise<Blob | null>(r => c.toBlob(b => r(b), 'image/png'));
    if (out) return out;
  } catch { /* fall through to the original */ }
  return blob;
}

// ─── Main component ───────────────────────────────────────────────────────────

/** A remote peer's live video in a compact tile (guest on stage). Attaches the MediaStream to a
 *  <video> and shows the name + an optional remove (host) control. */
const PeerTile: React.FC<{ stream: MediaStream; name?: string; onRemove?: () => void }> = ({ stream, name, onRemove }) => {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream; }, [stream]);
  return (
    <div className="relative w-24 h-32 rounded-xl overflow-hidden bg-black border border-white/20 shrink-0 shadow-lg">
      <video ref={ref} autoPlay playsInline className="w-full h-full object-cover" />
      <div className="absolute bottom-1 left-1 right-1 flex items-center justify-between gap-1">
        <span className="text-[7px] font-black uppercase tracking-widest text-white bg-black/60 px-1 py-0.5 rounded truncate">{name || 'Guest'}</span>
        {onRemove && <button onClick={onRemove} className="text-white bg-red-500/90 rounded-full w-4 h-4 flex items-center justify-center text-[9px] leading-none shrink-0">×</button>}
      </div>
    </div>
  );
};

const MobileLiveStreamer: React.FC<MobileLiveStreamerProps> = ({
  mode, streamId: initStreamId, title: initTitle, ownerName, clubId, isPrivate, liveOverlay, onOpenStudio, initialTitle, programOverlay, onLive, onClose,
}) => {
  // Portal to <body>: rendered in place, an ancestor with a CSS transform makes
  // position:fixed anchor to that ancestor (the overlay appears at the page TOP
  // and the user has to scroll up). The portal pins it to the real viewport.
  return createPortal(
    <LiveErrorBoundary onClose={onClose}>
      {mode === 'viewer' && initStreamId
        ? <MobileViewer streamId={initStreamId} title={initTitle} ownerName={ownerName} onClose={onClose} />
        : <MobileStreamer clubId={clubId} isPrivate={isPrivate} liveOverlay={liveOverlay} onOpenStudio={onOpenStudio} initialTitle={initialTitle} programOverlay={programOverlay} onLive={onLive} onClose={onClose} />}
    </LiveErrorBoundary>,
    document.body,
  );
};

export default MobileLiveStreamer;

// ─── Unified public API ───────────────────────────────────────────────────────
// The whole app goes live and watches through these two — one engine, one
// `streams` collection, one signaling scheme. (Names read better than
// "MobileLiveStreamer mode=…" at the call sites.)

/** The single broadcaster. Surfaced by LiveHub, Reello, Feed, VideoTab, Clubs. */
export const LiveStudio: React.FC<{
  clubId?: string; isPrivate?: boolean; onClose: () => void;
}> = ({ clubId, isPrivate, onClose }) => (
  <MobileLiveStreamer mode="streamer" clubId={clubId} isPrivate={isPrivate} onClose={onClose} />
);

/** The single viewer. Drop-in for the old LiveStreamViewer (same props). */
export const LiveViewer: React.FC<{
  streamId: string; title?: string; ownerName?: string; onClose: () => void;
}> = ({ streamId, title, ownerName, onClose }) => (
  <MobileLiveStreamer mode="viewer" streamId={streamId} title={title} ownerName={ownerName} onClose={onClose} />
);

// ─────────────────────────────────────────────────────────────────────────────
//  STREAMER SIDE
// ─────────────────────────────────────────────────────────────────────────────

/** Native camera mode: the page goes see-through so the camera behind the WebView shows; only the Go Live screen paints. */
const NATIVE_CAM_CSS = `html.native-cam,html.native-cam body,html.native-cam #root{background:transparent!important}
html.native-cam body *:not([data-native-cam-root],[data-native-cam-root] *){visibility:hidden}
html.native-cam [data-native-cam-root]{visibility:visible}`;

function MobileStreamer({ onClose, clubId, isPrivate, liveOverlay, onOpenStudio, initialTitle, programOverlay, onLive }: { onClose: () => void; clubId?: string; isPrivate?: boolean; liveOverlay?: (streamId: string) => React.ReactNode; onOpenStudio?: () => void; initialTitle?: string; programOverlay?: (ctx: CanvasRenderingContext2D, W: number, H: number, dt: number) => void; onLive?: (streamId: string) => void }) {
  const [step, setStep] = useState<'setup' | 'live' | 'ended'>('setup');
  // Broadcast frame rate (24/30/60, default 30) at 720p — one setting for the whole pipeline.
  const [streamFps, setStreamFpsState] = useState<StreamFps>(() => { setStreamFps(30); beginBroadcastProfile(); return 30; });
  useEffect(() => { beginBroadcastProfile(); return () => endBroadcastProfile(); }, []);
  const [fpsNote, setFpsNote] = useState('');
  const [title, setTitle] = useState(initialTitle ?? '');
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [mirror, setMirror] = useState(true); // mirror the preview for front cameras only
  const [isLive, setIsLive] = useState(false);
  // Stable id from mount → the rtc session + preview start immediately; goLive
  // just publishes the streams doc + flips it live.
  const [streamId] = useState(() => uid4());
  const [postId, setPostId] = useState<string | null>(null);
  const [startTime, setStartTime] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [viewerCount, setViewerCount] = useState(0);
  const [peakViewers, setPeakViewers] = useState(0);
  const [totalViews, setTotalViews] = useState(0);
  const [showChat, setShowChat] = useState(false);
  const [gamesOpen, setGamesOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [reactions, setReactions] = useState<Reaction[]>([]);
  // Emotes: the host's overlay layer (also the chorus authority), studio sheet, picker, channel emotes.
  const emoteLayerRef = useRef<LiveEmoteLayerHandle>(null);
  const [emoteSettings, setEmoteSettings] = useState<StreamEmoteSettings>({});
  const [emoteStudioOpen, setEmoteStudioOpen] = useState(false);
  const [emotePicker, setEmotePicker] = useState(false);
  const [roomLights, setRoomLights] = useState(false);
  const channelEmotes = useChannelEmotes(auth.currentUser?.uid);
  const [copied, setCopied] = useState(false);
  const [permError, setPermError] = useState('');
  const [goLiveError, setGoLiveError] = useState('');
  const discoveryFeedIdRef = useRef<string | null>(null);
  // Heartbeat keeps the discovery mirror trusted as live; stopping it lets the feed go stale on its own
  // (services/liveFeedLiveness). Cleared on end AND on unmount, so navigating away stops the heartbeat
  // and the stream correctly reads as ended rather than lingering as live.
  const heartbeatTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => () => { if (heartbeatTimerRef.current) clearInterval(heartbeatTimerRef.current); }, []);
  const [saving, setSaving] = useState<'idle' | 'saving' | 'done' | 'error'>('idle');

  const videoRef = useRef<HTMLVideoElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const [bottomH, setBottomH] = useState(0); // measured height of the chat + dock stack
  const chatEndRef = useRef<HTMLDivElement>(null);
  const chatMsgs = useLiveChat(streamId || null);
  const recordedBlobRef = useRef<Blob | null>(null);

  // ── Local recording (crash-safe on-device copy) ─────────────────────────────
  // The stream is committed to on-device storage AS it records, so a failed upload
  // or a closed tab never loses it. `storeLocal` is on by default; on desktop the
  // user can also pick an exact file to mirror the recording into.
  const [storeLocal, setStoreLocal] = useState(true);
  const [asChannel, setAsChannel] = useState(false);       // surface this Reello stream as its own live channel
  // Stream for an org department (its own Reello channel under the org). Empty = my own channel.
  const [deptOrgs, setDeptOrgs] = useState<PostableOrg[]>([]);
  const [deptKey, setDeptKey] = useState('');
  useEffect(() => { if (!clubId) postableDepartments().then(setDeptOrgs).catch(() => {}); }, [clubId]);
  const [interruptFast, setInterruptFast] = useState(false); // cut into my FAST channel with this live stream
  const localSinkRef = useRef<LiveRecordingSink | null>(null);
  const cloudSinkRef = useRef<LiveCloudSink | null>(null);            // real-time cloud upload sink
  const cloudFinalizedRef = useRef<{ segments: number } | null>(null); // set on end if cloud segments landed
  const fileWritableRef = useRef<FileSystemWritableFileStream | null>(null);
  const [fileChosen, setFileChosen] = useState(false); // user picked a desktop file target
  const [savedToDevice, setSavedToDevice] = useState(false);
  const [sentToFabula, setSentToFabula] = useState(false);
  const [addToChannel, setAddToChannel] = useState(true); // auto-schedule the replay onto the user's FAST channel
  const [channelName, setChannelNameInput] = useState(''); // optional custom channel name (vs. the display name)
  const [pendingRec, setPendingRec] = useState<LocalRecordingMeta | null>(null); // recovery from a prior crash
  const [showRecovery, setShowRecovery] = useState(false);

  // On mount, surface any prior recording that never got saved (crash/close mid-stream).
  useEffect(() => {
    listPendingLocalRecordings().then(list => {
      const prior = list.sort((a, b) => b.startedAt - a.startedAt)[0];
      if (prior) setPendingRec(prior);
    }).catch(() => {});
  }, []);

  // ── Camera modes: front · rear · both · screen+cam · screen+cut-out person ──
  // Composed modes route through a canvas mix that we publish in place of the raw
  // camera; switching among them is instant (no track swap). front/rear stay native
  // until the user picks an advanced mode, then everything runs through the composer.
  const composerRef = useRef<LiveComposer | null>(null);
  const composerPublishedRef = useRef(false);
  const rigFacingRef = useRef<string>('user');
  const lastTapRef = useRef(0);      // double-tap-to-flip detector (onDoubleClick doesn't fire on mobile touch)
  // Pinch-to-zoom: two fingers on the preview drive the rig's virtual zoom (.5 ultra-wide → 1 → tele).
  const pinchPtsRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{ d0: number; z0: number } | null>(null);
  const pinchedRef = useRef(false);   // a pinch just ended → its finger-lift isn't a tap
  const [zoomBadge, setZoomBadge] = useState<string | null>(null);
  const zoomBadgeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showZoom = (v: number) => {
    setZoomBadge(`${v < 1 ? v.toFixed(1).replace(/^0/, '') : v.toFixed(1)}×`);
    if (zoomBadgeTimer.current) clearTimeout(zoomBadgeTimer.current);
    zoomBadgeTimer.current = setTimeout(() => setZoomBadge(null), 900);
  };
  const pinchDist = () => { const [a, b] = [...pinchPtsRef.current.values()]; return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0; };
  // The Android app's native camera (Simple mode). Set below, read here by pinch.
  const nativeRef = useRef<NativeLiveStatus | null>(null);
  const [nat, setNat] = useState<NativeLiveStatus | null>(null);
  nativeRef.current = nat;
  const nativeZoom = (v: number) => setNativeZoom(v, z => setNat(s => (s ? { ...s, zoom: z } : s)));
  // With effects on, the composer owns the camera: pinch drives that track's hardware zoom directly.
  const fxCamZoom = (): { track: MediaStreamTrack; min: number; max: number; value: number } | null => {
    const t = composerPublishedRef.current ? composerRef.current?.getActiveCameraTrack() : null;
    const c: any = t?.getCapabilities?.() ?? {};
    if (!t || !c.zoom || typeof c.zoom.max !== 'number') return null;
    return { track: t, min: c.zoom.min ?? 1, max: Math.min(c.zoom.max, 10), value: (t.getSettings() as any).zoom ?? c.zoom.min ?? 1 };
  };
  const fxZoomBusy = useRef(false);
  const fxZoomWant = useRef<number | null>(null);
  const fxZoomTo = (track: MediaStreamTrack, v: number) => {
    fxZoomWant.current = v;
    if (fxZoomBusy.current) return;
    fxZoomBusy.current = true;
    const step = () => {
      const z = fxZoomWant.current; fxZoomWant.current = null;
      if (z == null) { fxZoomBusy.current = false; return; }
      track.applyConstraints({ advanced: [{ zoom: z } as any] }).catch(() => {}).finally(() => requestAnimationFrame(step));
    };
    step();
  };
  const onPreviewPointerDown = (e: React.PointerEvent) => {
    pinchPtsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinchPtsRef.current.size !== 2) return;
    if (nativeRef.current?.open) { pinchRef.current = { d0: Math.max(1, pinchDist()), z0: nativeRef.current.zoom ?? 1 }; pinchedRef.current = true; return; }
    const fx = fxCamZoom();
    const z0 = fx ? fx.value : (!composerPublishedRef.current && rigRef.current ? rigRef.current.virtualZoom() : null);
    if (z0 == null) return;
    pinchRef.current = { d0: Math.max(1, pinchDist()), z0 };
    pinchedRef.current = true;
  };
  const onPreviewPointerMove = (e: React.PointerEvent) => {
    if (!pinchPtsRef.current.has(e.pointerId)) return;
    pinchPtsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = pinchRef.current;
    if (!p || pinchPtsRef.current.size < 2) return;
    const n = nativeRef.current;
    if (n?.open) {
      const v = Math.min(Math.min(n.zoomMax ?? 1, 10), Math.max(n.zoomMin ?? 1, p.z0 * (pinchDist() / p.d0)));
      nativeZoom(v); showZoom(v);
      return;
    }
    const fx = fxCamZoom();
    if (fx) {
      const v = Math.min(fx.max, Math.max(fx.min, p.z0 * (pinchDist() / p.d0)));
      fxZoomTo(fx.track, v); showZoom(v);
      return;
    }
    const rig = rigRef.current;
    if (!rig || composerPublishedRef.current) return;
    const { min, max } = rig.zoomRange();
    const v = Math.min(max, Math.max(min, p.z0 * (pinchDist() / p.d0)));
    rig.zoomTo(v); showZoom(v);
  };
  const onPreviewPointerEnd = (e: React.PointerEvent) => {
    pinchPtsRef.current.delete(e.pointerId);
    if (pinchPtsRef.current.size < 2) pinchRef.current = null;
  };
  const [camMode, setCamMode] = useState<ComposerMode>('front');
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [lensRowOpen, setLensRowOpen] = useState(false);
  // Simple: camera + zoom + Go Live. Pro: everything, in one tabbed panel.
  const [camUi, setCamUiState] = useState<CamUiMode>(loadCamUiMode);
  const setCamUi = (m: CamUiMode) => { setCamUiState(m); saveCamUiMode(m); };
  const [proTab, setProTab] = useState<ProTab>('camera');
  // Phones fill the screen like a native camera. A desktop window shows the whole frame.
  const [previewFit] = useState<'cover' | 'contain'>(() => (isPhoneLike() ? 'cover' : 'contain'));
  const shownMode: ComposerMode = camMode === 'front' && rigFacingRef.current === 'environment' ? 'rear' : camMode;
  const [docPick, setDocPick] = useState(0);
  const [fxError, setFxError] = useState<string | null>(null); // surfaced FX/composer failure (device diag)
  const [modeTab, setModeTab] = useState(0);            // active slide in the horizontal feature carousel
  const modeScrollRef = useRef<HTMLDivElement>(null);
  const scrollToTab = (i: number) => {
    setModeTab(i);
    const el = modeScrollRef.current; if (el) el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' });
  };
  const onModeScroll = () => {
    const el = modeScrollRef.current; if (!el) return;
    const i = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
    if (i !== modeTab) setModeTab(i);
  };
  // Mode menu ⇄ chat are mutually exclusive (both dock above the shrunken video).
  const openModeMenu = () => { setShowChat(false); setModeMenuOpen(o => !o); };
  const [modeBusy, setModeBusy] = useState(false);
  const canScreen = typeof navigator !== 'undefined' && typeof (navigator.mediaDevices as any)?.getDisplayMedia === 'function';

  // Device pickers — tap the camera / mic control to choose a specific input.
  const [deviceMenu, setDeviceMenu] = useState<'none' | 'camera' | 'mic'>('none');
  const [micDeviceId, setMicDeviceId] = useState<string | null>(null); // set when we switched the mic around the session (FX/mixer chain)
  const openDeviceMenu = (which: 'camera' | 'mic') => { setDeviceMenu(m => m === which ? 'none' : which); rtc.refreshDevices(); };
  // The live camera track (composer source when composing, else the raw RTC camera) so
  // the pro controls apply to the real hardware in every mode.
  const getActiveCamTrack = (): MediaStreamTrack | null => rigRef.current?.getTrack() ?? composerRef.current?.getActiveCameraTrack() ?? null;

  // The composer engages once, the first time anything needs it. Concurrent callers share the one engage,
  // and it publishes only after a real composed frame exists, so going from raw camera to effects can't flash black.
  const engageRef = useRef<Promise<LiveComposer> | null>(null);
  const ensureComposer = (): Promise<LiveComposer> => {
    if (composerPublishedRef.current && composerRef.current) return Promise.resolve(composerRef.current);
    engageRef.current ??= (async () => {
      if (!composerRef.current) composerRef.current = new LiveComposer(() => { applyMode('front', true); });
      const comp = composerRef.current;
      // ADOPT the camera that's already live (whatever lens) as the composer's source, never open a second
      // one. RTC keeps the source alive (publishExternalVideo keeps the old track).
      const cam = rigRef.current?.getTrack() ?? rtc.localStream?.getVideoTracks()[0];
      if (cam && cam.readyState === 'live') await comp.adoptFrontTrack(cam);
      await comp.setMode('front');
      await comp.waitForComposedFrame();
      await rtc.publishExternalVideo(comp.getStream().getVideoTracks()[0]);
      composerPublishedRef.current = true;
      return comp;
    })().finally(() => { engageRef.current = null; });
    return engageRef.current;
  };

  // 'front' / 'rear' mean "this side of the phone" and are one camera either way, so they go through the
  // rig. The composer's single-camera mode draws whichever camera the rig has open.
  // keepSide: an automatic return to the camera (screen share ended, avatar off), not a pick of front or rear.
  const applyMode = async (mode: ComposerMode, keepSide = false) => {
    if (modeBusy) return;
    const prevMode = camMode;
    setModeBusy(true);
    try {
      const comp = await ensureComposer();
      if (mode === 'front' || mode === 'rear') {
        await comp.setMode('front');
        const live = comp.getFrontTrack();
        if (live && !rigRef.current?.getTrack()) await rigRef.current?.adopt(live);   // back from a composer-run mode: same camera, rig resumes
        if (!keepSide) await rigRef.current?.selectFacing(mode === 'rear' ? 'environment' : 'user');
        setCamMode('front');
      } else {
        rigRef.current?.release();      // the composer now runs these cameras itself
        await comp.setMode(mode);
        setCamMode(mode);
      }
      setCamOn(true);
      setFxError(null);
    } catch (e: any) {
      // Dual-camera (both) needs simultaneous front+rear, which many phones can't do. Stay on what works.
      const dual = mode === 'both';
      setFxError(dual
        ? "This phone can't run the front + rear cameras at once, so you're staying on your current camera."
        : (e?.message || 'Could not switch to that mode on this device.'));
      try { await composerRef.current?.setMode(prevMode === 'both' ? 'front' : prevMode); } catch { /* */ }
      const live = composerRef.current?.getFrontTrack();
      if (live) await rigRef.current?.adopt(live);
    } finally { setModeBusy(false); }
  };

  useEffect(() => () => { composerRef.current?.dispose(); composerRef.current = null; }, []);

  // Lock to portrait while streaming. A rotating phone rotates the camera feed, which
  // throws off MediaPipe face tracking (sideways face → not identified) and the avatar
  // orientation. Best-effort: works in an installed PWA / some Android browsers; a hard
  // lock elsewhere needs the native app.
  useEffect(() => {
    const so: any = (typeof screen !== 'undefined') ? (screen as any).orientation : null;
    try { so?.lock?.('portrait-primary')?.catch?.(() => { try { so?.lock?.('portrait')?.catch?.(() => {}); } catch { /* */ } }); } catch { /* unsupported */ }
    return () => { try { so?.unlock?.(); } catch { /* */ } };
  }, []);

  // Real-time voice changer — routes the mic through a Web Audio effect and publishes
  // the processed track. The raw mic keeps feeding the effect; switching effects is
  // instant (rewires the graph, same output track).
  const voiceFxRef = useRef<VoiceFX | null>(null);
  const rawMicRef = useRef<MediaStreamTrack | null>(null);
  const [voiceId, setVoiceId] = useState<VoiceEffectId>('none');
  const applyVoiceEffect = async (id: VoiceEffectId) => {
    try {
      if (id === 'none') {
        if (voiceFxRef.current) { voiceFxRef.current.dispose(); voiceFxRef.current = null; }
        await republishAudio();
        setVoiceId('none');
        return;
      }
      if (!rawMicRef.current) rawMicRef.current = rtc.localStream?.getAudioTracks()[0] || null;
      if (!rawMicRef.current) { alert('Microphone not ready yet.'); return; }
      if (!voiceFxRef.current) {
        voiceFxRef.current = new VoiceFX(new MediaStream([rawMicRef.current]));
        await republishAudio();
      }
      voiceFxRef.current.setEffect(id);
      setVoiceId(id);
    } catch (e: any) { alert(e?.message || 'Could not apply that voice effect.'); }
  };
  useEffect(() => () => { voiceFxRef.current?.dispose(); voiceFxRef.current = null; }, []);

  // ── Shared sound: talk OVER device audio / screen audio / a played file (services/liveAudioMixer).
  // Engaged lazily on the first shared source, like the composer — the default path stays
  // mic → stream with zero extra audio graph. Chain: raw mic → (voice FX) → mixer → published track.
  const mixerRef = useRef<LiveAudioMixer | null>(null);
  const [mixState, setMixState] = useState<MixSourceState[]>([]);
  const [soundOpen, setSoundOpen] = useState(false);
  const micOnRef = useRef(true);
  const voiceTrack = () => voiceFxRef.current?.getStream().getAudioTracks()[0] || rawMicRef.current;
  const republishAudio = async () => {
    const v = voiceTrack();
    const m = mixerRef.current;
    if (m) { if (v) m.setTrack('mic', v); await rtc.publishExternalAudio(m.track); }
    else if (v) await rtc.publishExternalAudio(v);
  };
  const ensureMixer = async (): Promise<LiveAudioMixer> => {
    if (mixerRef.current) return mixerRef.current;
    if (!rawMicRef.current) rawMicRef.current = rtc.localStream?.getAudioTracks()[0] || null;
    const m = new LiveAudioMixer();
    m.onChange = () => setMixState(m.state());
    mixerRef.current = m;
    m.resume();
    await republishAudio();
    // Mic mute now gates the RAW mic only, so shared music keeps playing while you're muted.
    if (rawMicRef.current) rawMicRef.current.enabled = micOnRef.current;
    rtc.setAudio(true);
    setMixState(m.state());
    return m;
  };
  useEffect(() => () => { mixerRef.current?.dispose(); mixerRef.current = null; }, []);
  // Party voice (Gamer Network): only members who agreed to be heard, mixed under the mic while it's offered.
  useEffect(() => {
    let off: (() => void) | null = null; let alive = true;
    void import('../services/gamerNet/partyStreamBus').then(bus => {
      if (!alive) return;
      off = bus.onPartyStreamTrack(t => {
        if (t) ensureMixer().then(m => m.setTrack('party', t)).catch(() => {});
        else mixerRef.current?.remove('party');
      });
    });
    return () => { alive = false; off?.(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Choosing a mic. Plain path: the session swaps the published track. With voice FX or the mixer
  // engaged the published track is THEIR output — the session's swap would stop it (a mixer's
  // destination track can't restart) and send the raw mic instead — so open the new mic ourselves
  // and feed it into the chain.
  const pickMicDevice = async (deviceId: string) => {
    setDeviceMenu('none');
    if (!mixerRef.current && !voiceFxRef.current) { rtc.switchAudioDevice(deviceId); return; }
    try {
      const st = await navigator.mediaDevices.getUserMedia({ audio: { ...HQ_AUDIO, deviceId: { exact: deviceId } }, video: false });
      const t = st.getAudioTracks()[0];
      if (!t) return;
      const old = rawMicRef.current;
      rawMicRef.current = t;
      if (voiceFxRef.current) {
        voiceFxRef.current.dispose();
        voiceFxRef.current = new VoiceFX(new MediaStream([t]));
        voiceFxRef.current.setEffect(voiceId);
      }
      if (mixerRef.current) t.enabled = micOnRef.current;
      await republishAudio();
      if (old && old !== t) old.stop();
      setMicDeviceId(deviceId);
    } catch (e: any) { setFxError(e?.message || "Couldn't open that microphone."); }
  };
  // Screen-share modes bring the shared tab/system sound with them → lay it under the mic.
  useEffect(() => {
    const screenish = camMode === 'screen-pip' || camMode === 'screen-mask';
    const a = screenish ? composerRef.current?.getScreenAudioTrack() : null;
    if (a) ensureMixer().then(m => m.setTrack('screen', a)).catch(() => {});
    else mixerRef.current?.remove('screen');
  }, [camMode]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Audience on Mux: the program (host + guests + mixed audio) is relayed to a Mux live stream
  // and viewers watch HLS on Plajah (services/liveMuxRelay). Guests stay on the real-time stage.
  // Private / club streams stay direct-only (a Mux public playback id would be watchable by link).
  const relayRef = useRef<MuxRelayHandle | null>(null);
  const [relayStatus, setRelayStatus] = useState<MuxRelayStatus>('off');
  const [relayDetail, setRelayDetail] = useState('');
  useEffect(() => () => { relayRef.current?.stop(); relayRef.current = null; }, []);

  // Color grade / LUTs — grading lives in the composer, so picking a look first ensures
  // the composer is publishing (entering plain front mode if it wasn't).
  // 'custom' = an uploaded .cube; 'lut:<id>' = one of the platform's cinematic LUTs (services/color).
  const [lookId, setLookId] = useState<LookId | 'custom' | `lut:${string}`>('none');
  const [nightOn, setNightOn] = useState(false);
  const cubeInputRef = useRef<HTMLInputElement>(null);
  // Applying an effect ADOPTS the camera that's already live (mode 'front' = "draw the adopted
  // primary source"), whatever lens it is — it never opens a second camera, so a look reliably
  // applies to what's on screen (front OR back). applyMode derives the mirror from the adopted lens.
  const applyLook = async (look: LookId) => {
    setLookId(look);
    (await ensureComposer()).setLook(look);
  };
  // Snap-style lenses (googly eyes / cardboard / matrix). Lives in the composer like looks do, so it
  // is baked into the published + recorded frame. Camera modes only: it drops a screen-share or
  // avatar mode back to the camera first, since those can't carry a lens.
  const [lensId, setLensId] = useState<LensId>('none');
  const [lensStatus, setLensStatus] = useState('');
  const [setupFxOpen, setSetupFxOpen] = useState(false);
  // The highlight moves on the tap and the newest pick always wins, so you can run through lenses as
  // fast as you can tap. Nothing is disabled while one loads; slow models fill in on their own.
  const lensWantRef = useRef<LensId>('none');
  const pickLens = async (id: LensId) => {
    lensWantRef.current = id;
    setLensId(id);
    setFxError(null);
    try {
      if (id !== 'none') {
        const comp = await ensureComposer();
        if (camMode !== 'front' && camMode !== 'rear' && camMode !== 'both') await applyMode('front', true);
        if (lensWantRef.current === id) await comp.setLens(id);
      } else {
        await composerRef.current?.setLens('none');
      }
    } catch (e: any) {
      if (lensWantRef.current === id) setFxError(e?.message || "Couldn't start that lens on this device.");
    }
  };
  // Have the lens code ready before the first tap.
  useEffect(() => {
    const load = () => { void import('../services/lenses/lensEngine'); };
    const ric = (window as any).requestIdleCallback;
    const id = ric ? ric(load, { timeout: 2500 }) : window.setTimeout(load, 800);
    return () => { if (ric) (window as any).cancelIdleCallback?.(id); else clearTimeout(id); };
  }, []);
  const [auraInfo, setAuraInfo] = useState<ReturnType<LiveComposer['getAuraInfo']>>(null);
  useEffect(() => {
    if (lensId === 'none') { setLensStatus(''); setAuraInfo(null); return; }
    const t = setInterval(() => {
      setLensStatus(composerRef.current?.getLensStatus() ?? '');
      setAuraInfo(lensId === 'aura' ? composerRef.current?.getAuraInfo() ?? null : null);
    }, 800);
    return () => clearInterval(t);
  }, [lensId]);
  // Tell viewers when orbs are in play, so their taps are worth sending (viewers read this off the stream doc).
  useEffect(() => {
    if (!isLive || !streamId) return;
    updateDoc(doc(db, 'streams', streamId), { auraOn: lensId === 'aura' }).catch(() => {});
  }, [lensId, isLive, streamId]);
  const applyPlatformLut = async (id: string) => {
    const lut = CINEMATIC_LUTS.find(l => l.id === id);
    if (!lut) return;
    if ((await ensureComposer()).setCubeLut(generate3dCubeText(lut, 17))) setLookId(`lut:${id}`);
    else setFxError("LUTs need WebGL on this device.");
  };
  const uploadCube = async (file?: File | null) => {
    if (!file) return;
    const ok = (await ensureComposer()).setCubeLut(await file.text());
    if (ok) setLookId('custom');
    else alert("Couldn't load that LUT — needs a 3D .cube file (LUT_3D_SIZE), and WebGL on this device.");
  };

  // Audience fun layer — ambient FX, on-stream emote bursts (audience-triggered), polls.
  const [ambientId, setAmbientId] = useState<AmbientFx>('none');
  const applyAmbient = (fx: AmbientFx) => { composerRef.current?.setAmbient(fx); setAmbientId(fx); };
  useLiveEvents(streamId || null, () => { /* emotes: LiveEmoteLayer */ },
    (x, y, who) => { composerRef.current?.tapLens(x, y, who); });
  const [pollOpen, setPollOpen] = useState(false);
  const { poll, counts } = usePoll(streamId || null);
  const launchPoll = async (q: string, options: string[]) => {
    setPollOpen(false);
    if (!streamId) return;
    const p: LivePoll = { id: uid4(), q, options, createdAt: Date.now(), closed: false };
    await updateDoc(doc(db, 'streams', streamId), { activePoll: p }).catch(() => {});
  };
  const endPoll = async () => {
    if (!streamId || !poll) return;
    const popper = emoteById('core.popper');
    if (popper) emoteLayerRef.current?.send(popper, 18);
    await updateDoc(doc(db, 'streams', streamId), { activePoll: { ...poll, closed: true } }).catch(() => {});
    setTimeout(() => { updateDoc(doc(db, 'streams', streamId), { activePoll: null }).catch(() => {}); }, 8000);
  };

  // VTuber — build a face-tracked avatar from an uploaded character sheet, then go live as it.
  const sheetInputRef = useRef<HTMLInputElement>(null);
  const [avatarBuilt, setAvatarBuilt] = useState(false);
  const [avatarBuilding, setAvatarBuilding] = useState(false);
  const [buildMsg, setBuildMsg] = useState('');
  const [demoId, setDemoId] = useState<string | null>(null);
  const [avatarKind, setAvatarKind] = useState<'puppet' | 'vrm' | null>(null);
  const buildAvatarFromBlob = async (blob: Blob, puppet?: DemoAvatar['puppet']) => {
    if (!composerRef.current) composerRef.current = new LiveComposer(() => { applyMode('front', true); });
    const desc = await buildVTuberFromSheet(blob, {
      path: 'PUPPET2D', puppet,
      onProgress: (s: string, p: number) => setBuildMsg(`${s} · ${Math.round(p * 100)}%`),
    });
    composerRef.current.setAvatar(desc);
    setAvatarBuilt(true); setAvatarKind('puppet');
    await applyMode('vtuber');
  };
  // Upload a real 3D .vrm model — the engine drives its humanoid bones + ARKit blendshapes
  // from your face/pose (industry-standard VTuber path). Loaded from a local object URL.
  const vrmInputRef = useRef<HTMLInputElement>(null);
  const loadVrm = async (file?: File | null) => {
    if (!file) return;
    setAvatarBuilding(true); setBuildMsg('Loading 3D model…'); setDemoId(null);
    try {
      if (!composerRef.current) composerRef.current = new LiveComposer(() => { applyMode('front', true); });
      const url = URL.createObjectURL(file);
      composerRef.current.setAvatar({ kind: 'VRM', url, source: 'upload' } as any);
      setAvatarBuilt(true); setAvatarKind('vrm'); setVtuberStyleState('face');
      await applyMode('vtuber');
    } catch (e: any) { alert(e?.message || 'Could not load that .vrm model.'); }
    finally { setAvatarBuilding(false); }
  };
  // Full-body paper doll: cut the body view (keyed) into a pose-driven rig — instant,
  // zero CV on the artwork (all tracking runs on the streamer's real body).
  const buildBodyFromBlob = async (raw: Blob, crop: { sx: number; sy: number; sw: number; sh: number }, cfg: { headSplit: number; arms?: { w: number; y0: number; y1: number } }) => {
    if (!composerRef.current) composerRef.current = new LiveComposer(() => { applyMode('front', true); });
    const keyed = await cropSheetFace(raw, crop); // same crop+key helper the face path uses
    const rig = await buildBodyRig(keyed, cfg);
    composerRef.current.setBodyAvatar({ kind: 'BODY2D', rig });
  };
  const buildAvatar = async (file?: File | null) => {
    if (!file) return;
    setAvatarBuilding(true); setBuildMsg('Building avatar…'); setDemoId(null);
    try {
      await buildBodyFromBlob(file, { sx: 0, sy: 0, sw: 1, sh: 1 }, UPLOAD_BODY).catch(() => {});
      await buildAvatarFromBlob(file);
    }
    catch (e: any) { alert(e?.message || 'Could not build that character into an avatar.'); }
    finally { setAvatarBuilding(false); }
  };
  // Built-in demo characters so any user can test VTuber with one tap (no upload).
  const useDemoAvatar = async (demo: DemoAvatar) => {
    setAvatarBuilding(true); setBuildMsg(`Loading ${demo.name}…`); setDemoId(demo.id);
    try {
      const res = await fetch(demo.url);
      if (!res.ok) throw new Error(`${demo.name} isn't available yet.`);
      const raw = await res.blob();
      if (demo.body) await buildBodyFromBlob(raw, demo.body.crop, demo.body).catch(() => {});
      await buildAvatarFromBlob(await cropSheetFace(raw, demo.crop), demo.puppet);
    } catch (e: any) { alert(e?.message || 'Could not load that character.'); setDemoId(null); }
    finally { setAvatarBuilding(false); }
  };
  // Kaiju characters (Lorik / Lumi): ready-made face-tracked VTuber presets — no upload, full continuous face rig.
  const useKaijuPreset = async (preset: typeof KAIJU_VTUBER_PRESETS[number]) => {
    setAvatarBuilding(true); setBuildMsg(`Loading ${preset.name}…`); setDemoId(preset.id);
    try {
      if (!composerRef.current) composerRef.current = new LiveComposer(() => { applyMode('front', true); });
      composerRef.current.setAvatar(preset.descriptor as any);
      setAvatarBuilt(true); setAvatarKind('vrm'); setVtuberStyleState('face');   // face-driven (no body rig yet), so the face/body toggle stays hidden
      await applyMode('vtuber');
    } catch (e: any) { alert(e?.message || 'Could not load that character.'); setDemoId(null); }
    finally { setAvatarBuilding(false); }
  };
  // Face swap ↔ full body — restarts the engine live.
  const [vtuberStyle, setVtuberStyleState] = useState<'face' | 'body'>('face');
  const applyVtuberStyle = async (s: 'face' | 'body') => {
    setVtuberStyleState(s);
    await composerRef.current?.setVtuberStyle(s);
    if (camMode !== 'vtuber' && avatarBuilt) await applyMode('vtuber');
  };
  // Green-screen / OBS mode — render the avatar on a chroma key instead of over live video.
  const [greenOn, setGreenOn] = useState(false);
  const toggleGreen = async () => { const on = !greenOn; setGreenOn(on); await composerRef.current?.setGreenScreen(on); };

  // ── Media + peers now run on the unified rtcCore backbone (broadcast topology:
  //    this host publishes, viewers subscribe). The session is live from mount so
  //    the setup-screen preview works; viewers connect once they join. ──────────
  // 'stage' topology (not 'broadcast'): the host still publishes to every viewer exactly as before,
  // but it ALSO lets an approved viewer publish — that's how a guest comes "on stage". Viewers stay
  // recv-only ('viewer' role) until the host promotes them (streams/{id}.guests).
  const rtc = useRtcSession({
    sessionId: streamId,
    topology: 'stage',
    role: 'host',
    media: { audio: HQ_AUDIO, video: { facingMode: 'user' } }, // HQ_AUDIO = full-fidelity mic (no voice-DSP) for the broadcast
    displayName: auth.currentUser?.displayName || 'Creator',
  });

  // ── Guests on stage ────────────────────────────────────────────────────────
  const [guestRequests, setGuestRequests] = useState<Array<{ uid: string; name: string; photo?: string }>>([]);
  const [guests, setGuests] = useState<Array<{ uid: string; name: string; photo?: string }>>([]);
  const [showGuestPanel, setShowGuestPanel] = useState(false);
  useEffect(() => {
    if (!streamId) return;
    return onSnapshot(doc(db, 'streams', streamId), (snap: any) => {
      const d = snap.data() || {};
      setGuestRequests(Array.isArray(d.guestRequests) ? d.guestRequests : []);
      setGuests(Array.isArray(d.guests) ? d.guests : []);
    });
  }, [streamId]);
  const approveGuest = async (g: { uid: string; name: string; photo?: string }) => {
    try { await updateDoc(doc(db, 'streams', streamId), { guests: arrayUnion(g), guestRequests: arrayRemove(g) }); } catch { /* */ }
  };
  const denyRequest = async (g: { uid: string; name: string; photo?: string }) => {
    try { await updateDoc(doc(db, 'streams', streamId), { guestRequests: arrayRemove(g) }); } catch { /* */ }
  };
  const removeGuest = async (g: { uid: string; name: string; photo?: string }) => {
    try { await updateDoc(doc(db, 'streams', streamId), { guests: arrayRemove(g) }); } catch { /* */ }
  };
  // Live guest video tiles — remote publishers that are participants (not the host = us).
  const guestPeers = rtc.remotePeers.filter(p => p.role === 'participant');

  // Preview ← backbone local stream.
  // play() after every swap: Android Chrome doesn't always resume an autoplay element whose old track ended.
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = rtc.localStream;
    if (rtc.localStream) el.play().catch(() => {});
  }, [rtc.localStream]);
  // Only a session that never got a picture is a camera problem. Signalling errors mid-session aren't.
  useEffect(() => { setPermError(rtc.error && !rtc.localStream ? rtc.error : ''); }, [rtc.error, rtc.localStream]);

  // ── The camera rig: the one thing that opens and closes the physical camera on this screen. ──────
  const rigRef = useRef<CameraRig | null>(null);
  const [rigState, setRigState] = useState<RigState>({ phase: 'idle', facing: 'user', mirror: true, cameras: [], zoom: null, error: null, lastSwitchMs: null });
  const rtcPublishRef = useRef(rtc.publishExternalVideo);
  rtcPublishRef.current = rtc.publishExternalVideo;
  useEffect(() => {
    const rig = new CameraRig({
      // Effects on: the composer's canvas stays on air and just draws the new camera. Otherwise the camera
      // itself is what's published. Either way the viewer's connection is never touched.
      publish: async track => {
        if (composerPublishedRef.current && composerRef.current) await composerRef.current.adoptFrontTrack(track);
        else await rtcPublishRef.current(track);
      },
      tune: tuneVideoTrack,
      onState: setRigState,
    });
    rigRef.current = rig;
    (window as any).__cameraRig = rig;
    return () => { rig.release(); rig.dispose(); rigRef.current = null; };
  }, []);
  const rigReadoptRef = useRef(false);   // the web camera came back after the native one: re-adopt it
  // Hand the session's first capture to the rig.
  useEffect(() => {
    const cam = rtc.localStream?.getVideoTracks()[0];
    const phase = rigRef.current?.getState().phase;
    // Only the session's own capture (first open, or after Try again). The rig's switches come through here too.
    if (cam && !composerPublishedRef.current && rigRef.current && (phase === 'idle' || phase === 'failed' || rigReadoptRef.current)) { rigReadoptRef.current = false; void rigRef.current.adopt(cam); }
  }, [rtc.localStream]);
  rigFacingRef.current = rigState.facing;
  // A failed switch that left the camera running is a passing note, not a state to sit in.
  useEffect(() => {
    if (!rigState.error || rigState.phase !== 'live') return;
    const t = setTimeout(() => rigRef.current?.clearError(), 5000);
    return () => clearTimeout(t);
  }, [rigState.error, rigState.phase]);
  useEffect(() => { setMirror(camMode === 'front' && rigState.mirror); }, [rigState.mirror, camMode]);

  // NO composer-always-on: the raw RTC camera streams directly by default (zero GPU cost —
  // an idle stream never spins up the compositor, so the phone stays cool). The composer
  // only engages the FIRST time the user picks an effect (look / LUT / VTuber / camera mode)
  // — see applyMode's first-publish, which adopts the live RTC camera as the source. Running
  // a full WebGL compositor + trackers every frame when nobody asked for an effect was
  // pegging the GPU (overheating, lag, frozen viewport) for no benefit.
  // Bridge the existing mic/cam/flip UI setters to the backbone.
  useEffect(() => {
    micOnRef.current = micOn;
    if (mixerRef.current && rawMicRef.current) { rawMicRef.current.enabled = micOn; rtc.setAudio(true); }
    else rtc.setAudio(micOn);
  }, [micOn]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { rtc.setVideo(camOn); }, [camOn]); // eslint-disable-line react-hooks/exhaustive-deps
  // Double-tap and the flip button. In both-cameras mode the two are already open, so flip swaps them.
  // ── Native camera (Android app, Simple mode) ───────────────────────────────────────────────────
  // The phone's own camera → hardware H.264 → RTMP to our origin. No canvas, no MediaRecorder, no
  // server transcode: smooth at 30/60 with one zoom across the lenses. Pro mode (effects, looks,
  // VTuber, screen share, guests) and private/club streams keep the WebView pipeline.
  const [nativeOk, setNativeOk] = useState(false);
  useEffect(() => { void nativeLiveAvailable().then(setNativeOk); }, []);
  const nativeLiveRef = useRef<NativeLiveHandle | null>(null);
  const stepRef = useRef(step); stepRef.current = step;
  const streamFpsRef = useRef(streamFps); streamFpsRef.current = streamFps;
  // Wait for the WebView's own first camera open to settle, so it can't grab the camera after native has it.
  const [webCamSettled, setWebCamSettled] = useState(false);   // latched: once settled, stays settled
  useEffect(() => { if (rtc.localStream || rtc.error) setWebCamSettled(true); }, [rtc.localStream, rtc.error]);
  const wantNative = nativeOk && webCamSettled && camUi === 'simple' && !isPrivate && !clubId && !programOverlay && step !== 'ended';
  useEffect(() => {
    if (!wantNative) return;
    let cancelled = false;
    // Android lets one owner have the camera and mic: the WebView lets go first.
    rigRef.current?.release();
    rtc.localStream?.getTracks().forEach(t => t.stop());
    document.documentElement.classList.add('native-cam');
    const offCam = onNativeLive('camera', d => { if (!cancelled) setNat(d); });
    const offErr = onNativeLive('error', d => { if (!cancelled) setGoLiveError(d?.message || 'The camera stopped.'); });
    openNativeLive(rigFacingRef.current === 'user', streamFpsRef.current)
      .then(st => { if (!cancelled) setNat(st); })
      .catch(() => { if (!cancelled) setNativeOk(false); });   // → effect cleanup gives the WebView its camera back
    return () => {
      cancelled = true; offCam(); offErr();
      setNat(null);
      document.documentElement.classList.remove('native-cam');
      nativeLiveRef.current?.stop(); nativeLiveRef.current = null;
      void closeNativeLive().then(() => {
        // Back to the WebView camera only on the setup screen (Simple → Pro). Ended/unmounted: nothing to reopen.
        if (stepRef.current === 'setup') { rigReadoptRef.current = true; rtc.rejoin(); }
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantNative]);
  useEffect(() => { if (nat?.open) void setNativeMute({ audio: !micOn, video: !camOn }); }, [micOn, camOn, nat?.open]);
  // A WebView capture that shows up while native owns the camera (e.g. a session restart) is let go at once.
  useEffect(() => { if (wantNative) rtc.localStream?.getTracks().forEach(t => { if (t.readyState === 'live') t.stop(); }); }, [rtc.localStream, wantNative]);

  const flipCamera = () => {
    if (nativeRef.current?.open) { void flipNativeLive().then(setNat).catch(() => {}); return; }
    if (camMode === 'both') { composerRef.current?.swapBothCameras(); return; }
    void rigRef.current?.flip();
  };
  const pickCameraDevice = (deviceId: string) => {
    void rigRef.current?.selectCamera(deviceId);
    setDeviceMenu('none');
  };
  // Live viewer count / peak ← backbone participants; mirrored to the streams doc
  // so the viewer side can display it.
  const audiencePresence = usePresence(streamId ? `live_${streamId}` : null, { publishSelf: false });
  useEffect(() => {
    if (!isLive) return;
    const c = Math.max(rtc.participants.length, audiencePresence.count);
    setViewerCount(c);
    setPeakViewers(prev => {
      const peak = Math.max(prev, c);
      updateDoc(doc(db, 'streams', streamId), { viewerCount: c, peakViewers: peak }).catch(() => {});
      return peak;
    });
  }, [rtc.participants, audiencePresence.count, isLive]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live timer
  useEffect(() => {
    if (!isLive) return;
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - startTime) / 1000)), 1000);
    return () => clearInterval(id);
  }, [isLive, startTime]);

  // Lifetime view count ← streams doc (viewers increment it on join).
  useEffect(() => {
    if (!streamId) return;
    return onSnapshot(doc(db, 'streams', streamId), snap => {
      setTotalViews(snap.data()?.totalViews ?? 0);
    });
  }, [streamId]);

  // Auto-scroll chat
  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [chatMsgs]);
  // Measure the chat + dock stack so the camera can shrink to sit above it (not under it).
  useEffect(() => {
    const el = bottomRef.current;
    if (!el || step !== 'live') { setBottomH(0); return; }
    const measure = () => setBottomH(el.offsetHeight);
    measure();
    const ro = new ResizeObserver(measure); ro.observe(el);
    return () => ro.disconnect();
  }, [step, showChat, modeMenuOpen]);

  const fmt = (s: number) => `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  // (Recording is handled by the rtcCore backbone — rtc.startRecording/stopRecording.)

  const [hostChatError, setHostChatError] = useState<string | null>(null);
  const hostSendChat = () => {
    const text = chatInput;
    if (!text.trim()) return;
    setChatInput(''); setHostChatError(null);
    sendChat(streamId, text).then(err => { if (err) { setHostChatError(err); setChatInput(t => t || text); } });
  };

  const pickFps = (f: StreamFps) => {
    setStreamFps(f); setStreamFpsState(f);
    // The physical camera first (when effects are on, rtc's track is the composer canvas, which has no real fps).
    const cams = [composerRef.current?.getActiveCameraTrack?.(), rtc.localStream?.getVideoTracks()[0]].filter(Boolean) as MediaStreamTrack[];
    Promise.all(cams.map(t => t.applyConstraints({ frameRate: { ideal: f } }).catch(() => {}))).then(() => {
      const got = Math.round(cams[0]?.getSettings?.().frameRate || f);
      setFpsNote(f === 60 && got < 50 ? `This camera tops out at ${got} fps — streaming at ${got}.` : '');
    });
  };

  const goLive = async () => {
    const user = auth.currentUser;
    if (!user) { setGoLiveError('Sign in to go live.'); return; }
    setGoLiveError('');
    const finalTitle = title.trim() || 'Live Stream';
    if (!title.trim()) setTitle(finalTitle);
    const id = streamId;
    try {
    await setDoc(doc(db, 'streams', id), {
      title: finalTitle,
      ownerName: user?.displayName || 'Creator',
      ownerUid: user?.uid,
      viewerCount: 0,
      totalViews: 0,
      peakViewers: 0,
      startedAt: Date.now(),
      isLive: true,
      ...(clubId ? { clubId, isPrivate: !!isPrivate } : {}),
    });
    } catch (e: any) {
      // Surface the real failure (e.g. permissions) instead of doing nothing.
      setGoLiveError(e?.message || 'Could not start the stream. Try again.');
      return;
    }
    setStartTime(Date.now());
    setIsLive(true);
    setStep('live');
    onLive?.(id);
    // A program overlay (e.g. a game board) is burned into what viewers get, so it rides on the composer.
    if (programOverlay) ensureComposer().then(c => c.setOverlayDrawer(programOverlay)).catch(() => {});

    if (nativeRef.current?.open) {
      // Native camera: the phone publishes to our origin itself and records the replay MP4 on the device.
      nativeLiveRef.current?.stop();
      nativeLiveRef.current = startNativeLive({
        streamId: id,
        fps: streamFps,
        getToken: () => auth.currentUser?.getIdToken() ?? Promise.resolve(null),
        onStatus: (st, d) => { setRelayStatus(st); setRelayDetail(d || ''); },
      });
    } else {
    // Durable on-device recording: commit every chunk as it records so a failed
    // upload or a closed tab never loses the stream. Best-effort — if the local
    // store can't init, the live still records to memory + uploads as before.
    if (storeLocal) {
      try {
        localSinkRef.current = await startLocalRecording({
          title: finalTitle,
          mime: 'video/webm',
          streamId: id,
          fileWritable: fileWritableRef.current,
        });
        fileWritableRef.current = null; // ownership handed to the sink
      } catch { localSinkRef.current = null; }
    }
    // Real-time CLOUD recording: upload the recording to Storage as it happens, so ending the
    // stream needs no big device upload. The on-device sink stays as the high-quality backup.
    try { cloudSinkRef.current = startCloudRecording({ streamId: id, mime: 'video/webm' }); } catch { cloudSinkRef.current = null; }
    // Feed every chunk to BOTH sinks (cloud primary + local backup). Always request onData now.
    // Program/recording canvas runs at the broadcast rate (it was a fixed 24 fps, which the relay then
    // re-timed to 30 — the judder viewers saw). Bitrate scales with the rate.
    rtc.startRecording({
      fps: streamFps,
      videoBitsPerSecond: Math.round((IS_MOBILE_DEVICE ? 2_500_000 : 6_000_000) * fpsBitrateFactor(streamFps)),
      onData: c => { localSinkRef.current?.write(c); cloudSinkRef.current?.write(c); },
    });
    if (!isPrivate && !clubId) {
      relayRef.current?.stop();
      relayRef.current = startMuxRelay({
        streamId: id,
        program: () => rtc.programStream(),
        getToken: () => auth.currentUser?.getIdToken() ?? Promise.resolve(null),
        onStatus: (st, d) => { setRelayStatus(st); setRelayDetail(d || ''); },
        // Phones share one (often cellular) uplink with the live recording upload — a lighter relay
        // keeps the audience feed flowing instead of backing up and restarting.
        videoBitsPerSecond: Math.round((IS_MOBILE_DEVICE ? 1_600_000 : 2_500_000) * fpsBitrateFactor(streamFps)),
        fps: streamFps,
      });
    }
    }

    // ── Lifecycle side effects (all fire-and-forget; the stream never blocks) ──
    if (user) {
      // 0. Discovery mirror → live_feeds so every "what's live now" surface +
      //    the unified viewer find THIS stream (the one source of truth). Stamp the account's bound
      //    channel number on it so the Live Hub numbers live-only accounts (N.1/N.2) correctly.
      allocateChannelNumber(user.uid).catch(() => null).then(channelNumber => {
        publishLiveDiscovery({
          streamId: id, title: finalTitle,
          ownerName: user.displayName || 'Creator', ownerPhoto: user.photoURL || '',
          clubId, isPublic: !isPrivate,
          ...(typeof channelNumber === 'number' ? { channelNumber } : {}),
          ...(asChannel ? { asChannel: true } : {}),
          ...(deptKey && !isPrivate ? { department: { orgId: deptKey.split('::')[0], departmentId: deptKey.split('::')[1] } } : {}),
        }).then(fid => {
          discoveryFeedIdRef.current = fid;
          // Begin heartbeating so this stream reads as genuinely live — and stops reading live the
          // moment the heartbeats stop (end, crash, or navigate-away).
          if (fid) {
            heartbeatLiveDiscovery(fid);
            if (heartbeatTimerRef.current) clearInterval(heartbeatTimerRef.current);
            heartbeatTimerRef.current = setInterval(() => heartbeatLiveDiscovery(fid), HEARTBEAT_INTERVAL_MS);
          }
        }).catch(() => {});
      });

      // Interrupt my FAST channel: cut the looping channel over to this live stream a few seconds
      // in (viewers get the "being pre-empted" warning), for up to an hour.
      if (interruptFast) scheduleLiveInterrupt(user.uid, Date.now() + 4000, 3600).catch(() => {});

      // Public-only side effects — skipped for private/club streams.
      if (!isPrivate) {
        // 1. Auto-post on the author's timeline
        createPost({
          text: `🔴 Live now: ${finalTitle}`,
          isLiveNow: true,
          liveStreamId: id,
        }).then(pid => { if (pid) setPostId(pid); }).catch(() => {});
        // 2. Dedicated "is live" notification to followers
        notifyFollowers(user.uid, 'CONTENT', '🔴 Live Now',
          `${user.displayName || 'A creator you follow'} is live: ${finalTitle}`,
          'LIVE_HUB', id).catch(() => {});
      }
      // 3. First-stream achievement (always)
      unlockAchievementByTrigger(user.uid, 'FIRST_LIVE_STREAM').catch(() => {});
    }
  };

  // ── End flow: stop everything, then prompt save vs delete ──────────────────
  const endStream = async () => {
    const nativeLive = nativeLiveRef.current;
    if (nativeLive) {
      // Native camera: stop publishing (viewers see "ended"), then pick up the replay MP4 it recorded.
      nativeLiveRef.current = null;
      const file = await nativeLive.end().catch(() => ({ path: null as string | null }));
      if (file?.path) {
        if (storeLocal) saveNativeToGallery(file.path).catch(() => {});
        recordedBlobRef.current = await nativeRecordingBlob(file.path);
      }
    } else {
    // Tell the relay first so the Mux live stream is torn down (viewers see "ended", not a stall).
    relayRef.current?.end(); relayRef.current = null;
    // Stop + keep the recording (the save/delete prompt uses it), then leave.
    try { recordedBlobRef.current = await rtc.stopRecording(); } catch {}
    // Finalize the cloud upload (flush the last segment + write the manifest) — the replay is now
    // already in the cloud, so saveRecording won't need to upload the device file.
    try { cloudFinalizedRef.current = (await cloudSinkRef.current?.finalize()) || null; } catch { cloudFinalizedRef.current = null; }
    // Finalize the on-device copy (the high-quality backup).
    try { await localSinkRef.current?.close(false); } catch {}
    }
    if (streamId) {
      await updateDoc(doc(db, 'streams', streamId), { isLive: false, endedAt: Date.now() }).catch(() => {});
    }
    // Drop the discovery mirror out of "what's live now" — by feedId AND by streamId, so it clears
    // even if the in-memory feedId was lost (publish resolved late, reload, etc.).
    if (heartbeatTimerRef.current) { clearInterval(heartbeatTimerRef.current); heartbeatTimerRef.current = null; }
    endLiveDiscovery(discoveryFeedIdRef.current);
    if (streamId) endLiveDiscoveryByStream(streamId);
    rtc.leave();
    setIsLive(false);
    setStep('ended');
  };

  const saveRecording = async () => {
    setSaving('saving');
    // Needed by the FAST-channel step below. Without it that step threw a
    // ReferenceError which the catch swallowed as "save failed" — after the upload
    // had already succeeded, so the replay was safe but reported as lost.
    const user = auth.currentUser;
    try {
      const finalTitle = title.trim() || 'Live Stream';
      const meta = {
        title: `${finalTitle} (Live Replay)`,
        description: `Recorded live on ${new Date().toLocaleDateString()} · peak ${peakViewers} viewers · ${totalViews} views`,
        isLiveRecording: true as const,
        isPrivate: !!isPrivate,
        duration: elapsed,
        genre: 'Live',
      };
      let video: any = null;

      // 1) Preferred: the recording is ALREADY in the cloud (uploaded live). Finalize server-side
      //    (assemble segments → Mux) with NO device upload, then write the replay doc client-side.
      if (cloudFinalizedRef.current?.segments) {
        try {
          const { muxPlaybackId, url } = await finalizeLiveRecording(streamId);
          if (muxPlaybackId || url) {
            video = await uploadVideo({
              ...meta,
              ...(muxPlaybackId ? { muxPlaybackId } : {}),
              ...(url ? { url } : {}),
            } as any);
          }
        } catch (e) {
          console.warn('[Live] cloud finalize failed — falling back to device upload', e);
        }
      }

      // 2) Fallback: upload the on-device blob (previous behavior) — guarantees a replay if the
      //    live cloud upload didn't complete (flaky network, server/Mux down, etc.).
      if (!video) {
        const blob = recordedBlobRef.current || await rtc.stopRecording();
        if (!blob || blob.size < 1000) throw new Error('No recording captured');
        const isMp4 = /mp4/.test(blob.type);
        const file = new File([blob], `live-${Date.now()}.${isMp4 ? 'mp4' : 'webm'}`, { type: blob.type || 'video/webm' });
        video = await uploadVideo({ file, ...meta });
      }
      // The timeline post becomes the replay. Carry the Mux playback id + poster so the social
      // feed can preview + play it (Mux videos have an empty url) — and if Mux is still
      // transcoding, PostVideo recovers both by looking the video up by id.
      if (postId) {
        const replayMedia: any = { type: 'VIDEO', url: (video as any).url || '', id: video.id, title: finalTitle };
        if ((video as any).muxPlaybackId) replayMedia.muxPlaybackId = (video as any).muxPlaybackId;
        const poster = (video as any).thumbnailUrl || (video as any).coverImageUrl;
        if (poster) replayMedia.thumbnail = poster;
        await updatePost(postId, {
          text: `${finalTitle} — live stream replay`,
          isLiveNow: false,
          media: [replayMedia],
        }).catch(() => {});
      }
      if (streamId) await updateDoc(doc(db, 'streams', streamId), { recordingVideoId: video.id }).catch(() => {});
      // FAST-channel flywheel: schedule this replay onto the user's channel (opt-out toggle below),
      // so their channel keeps playing and this stream is attributed to their channel — not a
      // one-off guide row. Non-fatal; never blocks the save.
      if (addToChannel && user && video?.id) {
        if (channelName.trim()) setChannelName(user.uid, channelName).catch(() => {});
        addReplayToFastChannel(user.uid, video).catch(() => {});
      }
      // The cloud replay is safe. KEEP the on-device copy as the user's high-quality local backup
      // (they asked for this) — just flag it as uploaded. They can delete it from the library later.
      const localId = localSinkRef.current?.id;
      if (localId) { try { await markLocalRecordingUploaded(localId); } catch {} }
      setSaving('done');
      setTimeout(onClose, 1200);
    } catch (e) {
      console.warn('[Live] save failed', e);
      // Upload failed — but the on-device copy is intact. Tell the user it's safe.
      setSaving('error');
    }
  };

  // Download the on-device copy to the device (Downloads folder on Android / save
  // dialog on desktop). The lifeline when the cloud upload fails.
  const saveToDevice = async () => {
    const finalTitle = title.trim() || 'Live Stream';
    const localId = localSinkRef.current?.id;
    let ok = false;
    if (localId) ok = await downloadLocalRecording(localId, `${finalTitle.replace(/[^\w.\-]+/g, '_')}.webm`).catch(() => false);
    // Fallback to the in-memory blob if the store never engaged.
    if (!ok && recordedBlobRef.current) {
      const url = URL.createObjectURL(recordedBlobRef.current);
      const a = document.createElement('a');
      a.href = url; a.download = `${finalTitle.replace(/[^\w.\-]+/g, '_')}.webm`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch {} }, 10_000);
      ok = true;
    }
    if (ok) setSavedToDevice(true);
  };

  // Send the recorded clip straight into the Fabula editor. Hands the Blob off via idb, then opens
  // Fabula (its boot handoff imports it as a new edit). Works alongside Save/Discard — the replay
  // and the on-device backup are untouched.
  const sendToFabula = async () => {
    let blob = recordedBlobRef.current;
    if ((!blob || blob.size < 1000) && localSinkRef.current?.id) {
      try { blob = await assembleLocalRecording(localSinkRef.current.id); } catch { /* */ }
    }
    if (!blob || blob.size < 1000) { alert('No recording to send yet.'); return; }
    const finalTitle = (title.trim() || 'Live Stream').replace(/[^\w.\-]+/g, '_');
    try {
      await idbSet(studioKey('fabula:incomingClip'), { blob, name: `${finalTitle}.webm`, mime: blob.type || 'video/webm' });
      await idbSet(studioKey('studio:handoff'), { importClip: true });
      setSentToFabula(true);
      window.dispatchEvent(new CustomEvent('OPEN_FABULA'));
      setTimeout(onClose, 800);
    } catch (e: any) { alert(e?.message || 'Could not open Fabula.'); }
  };

  const discardRecording = async () => {
    // Stream not saved → the auto-post comes down too (no dead "live" posts).
    if (postId) await deletePost(postId).catch(() => {});
    // Explicit delete → drop the on-device copy too (the user chose not to keep it).
    const localId = localSinkRef.current?.id;
    if (localId) { try { await deleteLocalRecording(localId); } catch {} }
    recordedBlobRef.current = null;
    onClose();
  };

  // Setup-time "save to a file" pick. Called from the toggle's click (a user gesture,
  // which showSaveFilePicker requires) so the handle is ready before Go Live.
  const chooseLocalFile = async () => {
    const w = await pickRecordingFile(`${(title.trim() || 'live-stream')}.webm`);
    if (w) { fileWritableRef.current = w; setFileChosen(true); setStoreLocal(true); }
  };

  const addReaction = (emoji: string) => {
    const r: Reaction = { id: uid4(), emoji, x: 20 + Math.random() * 60 };
    setReactions(prev => [...prev, r]);
    setTimeout(() => setReactions(prev => prev.filter(x => x.id !== r.id)), 2500);
  };

  const copyLink = () => {
    const url = buildShareUrl('livestream', streamId);
    navigator.clipboard.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); });
  };

  const shareStream = async () => {
    const url = buildShareUrl('livestream', streamId);
    if (navigator.share) {
      await navigator.share({ title: title || 'Live Stream', url }).catch(() => {});
    } else {
      copyLink();
    }
  };

  const lensPills = nat?.open
    ? <NativeZoomPills status={nat} onZoom={nativeZoom} />
    : <LensPills rig={rigState} onLens={id => rigRef.current?.selectCamera(id)} onZoom={z => rigRef.current?.setZoom(z)} />;
  const proTabs: Partial<Record<ProTab, React.ReactNode>> = {
    camera: (
      <div className="space-y-3">
        <div className="flex justify-center">{lensPills}</div>
        {step === 'setup' && (
          <PillChoice label="720p" options={STREAM_FPS_OPTIONS} value={streamFps} onPick={pickFps} render={f => `${f} fps`} />
        )}
        {fpsNote && step === 'setup' && <p className="text-[11px] text-amber-300">{fpsNote}</p>}
        <button onClick={async () => { const on = !nightOn; setNightOn(on); await (await ensureComposer()).setNightMode(on); }} role="switch" aria-checked={nightOn}
          className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left ${nightOn ? 'bg-indigo-500/25' : 'bg-white/[0.06]'}`}>
          <span className="text-[16px]">🌙</span>
          <span className="flex-1 text-[13px] font-bold text-white">Low light</span>
          <span className={`text-[10px] font-black uppercase ${nightOn ? 'text-indigo-300' : 'text-white/35'}`}>{nightOn ? 'On' : 'Off'}</span>
        </button>
        {rigState.cameras.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            {rigState.cameras.map((c, i) => (
              <button key={c.deviceId} onClick={() => pickCameraDevice(c.deviceId)} aria-pressed={rigState.deviceId === c.deviceId}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold max-w-[160px] truncate ${rigState.deviceId === c.deviceId ? 'bg-white text-black' : 'bg-white/10 text-white/80'}`}>
                {c.label || `Camera ${i + 1}`}
              </button>
            ))}
          </div>
        )}
        <CameraProControls track={getActiveCamTrack()} />
      </div>
    ),
    look: (
      <div className="space-y-2">
        <div className="flex flex-wrap gap-1.5">
          {LOOKS.map(l => (
            <button key={l.id} onClick={() => applyLook(l.id)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold ${lookId === l.id ? 'bg-white text-black' : 'bg-white/10 text-white/80'}`}>{l.label}</button>
          ))}
          <button onClick={() => cubeInputRef.current?.click()}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold ${lookId === 'custom' ? 'bg-white text-black' : 'bg-white/10 text-white/80'}`}>+ .cube LUT</button>
        </div>
        <LutStrip lookId={lookId} onPick={applyPlatformLut} />
      </div>
    ),
    effects: <div className="-mx-3"><LensRow value={lensId} onChange={pickLens} status={lensStatus} /></div>,
    audio: (
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <Mic size={14} className="text-white/60 shrink-0" />
          <select aria-label="Microphone" value={(micDeviceId ?? rtc.activeDevices.micId) || ''}
            onFocus={() => rtc.refreshDevices()} onChange={e => pickMicDevice(e.target.value)}
            className="flex-1 min-w-0 bg-transparent text-[12px] font-bold text-white focus:outline-none [&>option]:bg-zinc-900">
            {rtc.devices.mics.length === 0 && <option value="">Default microphone</option>}
            {rtc.devices.mics.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Microphone ${i + 1}`}</option>)}
          </select>
        </div>
        <LevelMeter source={rtc.localAudioTrack} label="Level" muted={!micOn} />
        <button onClick={() => setMicOn(m => !m)} className={`w-full py-2 rounded-xl text-[12px] font-bold ${micOn ? 'bg-white/10 text-white' : 'bg-red-500/90 text-white'}`}>
          {micOn ? 'Mic on' : 'Mic muted'}
        </button>
      </div>
    ),
  };

  return (
    <div data-native-cam-root className={`fixed inset-0 z-[200] flex flex-col select-none overflow-hidden ${nat?.open ? 'bg-transparent' : 'bg-black'}`} style={{ height: '100dvh' }}>
      {nat?.open && <style>{NATIVE_CAM_CSS}</style>}
      <input ref={cubeInputRef} type="file" accept=".cube" className="hidden"
        onChange={e => { uploadCube(e.target.files?.[0]); e.currentTarget.value = ''; }} />
      {/* Camera preview — shrinks to sit above the chat + dock stack when chat is open */}
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        onPointerDown={onPreviewPointerDown}
        onPointerMove={onPreviewPointerMove}
        onPointerCancel={onPreviewPointerEnd}
        onPointerUp={e => {
          onPreviewPointerEnd(e);
          // The fingers lifting at the end of a pinch are not taps (no accidental double-tap flip).
          if (pinchedRef.current) { if (pinchPtsRef.current.size === 0) pinchedRef.current = false; lastTapRef.current = 0; return; }
          // Aura lens: a tap that lands on an orb collects it (and is NOT the first half of a flip double-tap).
          if (lensId === 'aura' && composerRef.current) {
            const pt = tapToFrame(e, e.currentTarget, mirror, previewFit);
            if (pt && composerRef.current.tapLens(pt.x, pt.y, auth.currentUser?.displayName || 'Host')) { lastTapRef.current = 0; return; }
          }
          // Double-tap-to-flip (mobile-safe): onDoubleClick never fires on touch, so detect two
          // taps within 300ms ourselves. A single tap does nothing (chat/controls own single taps).
          if (step === 'ended') return;
          const now = Date.now();
          if (now - lastTapRef.current < 300) { lastTapRef.current = 0; flipCamera(); }
          else { lastTapRef.current = now; }
        }}
        className={`absolute top-0 left-0 right-0 w-full ${previewFit === 'cover' ? 'object-cover' : 'object-contain'} bg-black transition-[height,filter] duration-200`}
        style={{ height: step === 'live' && (showChat || modeMenuOpen) ? `calc(100% - ${bottomH}px)` : '100%', transform: mirror ? 'scaleX(-1)' : 'none', filter: rigState.phase === 'opening' ? 'blur(14px) brightness(.8)' : 'none', touchAction: 'none', ...(nat?.open ? { opacity: 0 } : {}) }}
      />
      {zoomBadge && (
        <div className="absolute left-1/2 -translate-x-1/2 z-[7] pointer-events-none px-3 py-1.5 rounded-full bg-black/55 backdrop-blur text-[14px] font-black text-amber-300"
          style={{ top: '42%' }}>{zoomBadge}</div>
      )}
      {(permError || rigState.phase === 'failed') && step !== 'ended' && !nat?.open && !wantNative && (
        <CameraProblem message={rigState.error || permError}
          onRetry={() => { setPermError(''); if (rigState.phase === 'failed') void rigRef.current?.retry(); else rtc.rejoin(); }} onClose={onClose} />
      )}

      {step === 'live' && (
        <div className="absolute right-3 z-[6] flex flex-col gap-2" style={{ top: 'calc(env(safe-area-inset-top) + 60px)' }}>
          <button onClick={flipCamera} title="Switch camera (or double-tap the preview)" aria-label="Switch camera"
            className="w-11 h-11 rounded-full bg-black/35 backdrop-blur flex items-center justify-center active:scale-90 transition-transform">
            <FlipHorizontal2 size={20} className="text-white" />
          </button>
          <button onClick={() => { setShowChat(false); setModeMenuOpen(false); setLensRowOpen(o => !o); }} aria-label="Lenses" aria-pressed={lensRowOpen}
            className={`w-11 h-11 rounded-full backdrop-blur flex items-center justify-center active:scale-90 transition-transform ${lensRowOpen || lensId !== 'none' ? 'bg-white text-black' : 'bg-black/35 text-white'}`}>
            <Sparkles size={20} />
          </button>
        </div>
      )}

      {/* Dim overlay when cam off */}
      {!camOn && step !== 'ended' && (
        <div className="absolute inset-0 bg-black/80 flex items-center justify-center">
          <CameraOff size={48} className="text-white/30" />
        </div>
      )}

      {/* Setup: the camera, a title, the lens row, Go Live. Everything else is in the settings sheet. */}
      {step === 'setup' && (
        <div className="absolute inset-0 flex flex-col justify-between pointer-events-none">
          <div className="flex items-start justify-between px-3 pt-safe pointer-events-auto">
            <button onClick={onClose} aria-label="Close" className="w-11 h-11 rounded-full bg-black/35 backdrop-blur flex items-center justify-center">
              <X size={20} className="text-white" />
            </button>
            <div className="pt-1.5"><CamModeToggle value={camUi} onChange={setCamUi} /></div>
            <div className="flex flex-col items-center gap-2">
              <button onClick={flipCamera} title="Switch camera" aria-label="Switch camera" className="w-11 h-11 rounded-full bg-black/35 backdrop-blur flex items-center justify-center active:scale-90 transition-transform">
                <FlipHorizontal2 size={20} className="text-white" />
              </button>
              <button onClick={() => setMicOn(m => !m)} aria-label={micOn ? 'Mute microphone' : 'Unmute microphone'}
                className={`w-11 h-11 rounded-full backdrop-blur flex items-center justify-center ${micOn ? 'bg-black/35' : 'bg-red-500/90'}`}>
                {micOn ? <Mic size={20} className="text-white" /> : <MicOff size={20} className="text-white" />}
              </button>
              <button onClick={() => setSetupFxOpen(true)} aria-label="Stream settings" className="relative w-11 h-11 rounded-full bg-black/35 backdrop-blur flex items-center justify-center">
                <Settings size={20} className="text-white" />
                {pendingRec && <span className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-amber-400" />}
              </button>
            </div>
          </div>
          <div className="pointer-events-auto flex flex-col items-center gap-3 bg-gradient-to-t from-black/70 via-black/25 to-transparent pt-10" style={{ paddingBottom: 'max(14px, env(safe-area-inset-bottom))' }}>
            {camUi === 'pro'
              ? <div className="w-full px-3"><ProPanel tab={proTab} onTab={setProTab}>{proTabs}</ProPanel></div>
              : lensPills}
            <div className="w-full max-w-md px-4 flex flex-col gap-2.5">
              <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Add a title" maxLength={80} aria-label="Stream title"
                className="w-full bg-transparent text-center text-[15px] font-semibold text-white placeholder-white/60 focus:outline-none py-1 drop-shadow" />
              {(goLiveError || fxError || rigState.error) && (
                <button onClick={() => { setFxError(null); }} className="text-[12px] font-semibold text-white bg-red-500/85 rounded-xl px-3 py-2 text-center">{goLiveError || fxError || rigState.error}</button>
              )}
              <button onClick={goLive} disabled={!rtc.localStream}
                className="w-full py-3.5 rounded-full bg-red-500 active:scale-[.98] transition-transform font-bold text-white text-[15px] flex items-center justify-center gap-2 disabled:opacity-50">
                <Radio size={17} /> Go Live
              </button>
            </div>
          </div>
        </div>
      )}
      {step === 'setup' && setupFxOpen && (
        <CameraSheet title="Stream settings" onClose={() => setSetupFxOpen(false)}>
          <button onClick={() => { setSetupFxOpen(false); setCamUi('pro'); }} className="w-full flex items-center gap-3 px-3 py-3 text-left rounded-2xl bg-white/[0.05]">
            <Camera size={18} className="text-white/60" />
            <span className="flex-1"><span className="block text-[13px] font-semibold text-white">Camera, look, effects &amp; audio</span><span className="block text-[11px] text-white/45">In Pro mode, under the picture</span></span>
            <span className="text-white/50">›</span>
          </button>
          <SheetToggle on={storeLocal} onToggle={() => setStoreLocal(v => !v)} icon={<HardDriveDownload size={18} />}
            title="Save a copy on this device" hint="Recorded as you stream, so a failed upload never loses it." />
              {storeLocal && supportsFilePicker() && (
                <div className="px-4 pb-3 -mt-1">
                  <button onClick={chooseLocalFile}
                    className={`w-full flex items-center justify-center gap-2 py-2 rounded-xl text-[11px] font-bold border ${fileChosen ? 'bg-green-500/15 border-green-500/30 text-green-300' : 'bg-white/8 border-white/15 text-white/70 hover:text-white'}`}>
                    {fileChosen ? <><Check size={13} /> Saving to your chosen file</> : <><FolderOpen size={13} /> Choose where to save…</>}
                  </button>
                </div>
              )}
              {storeLocal && !supportsFilePicker() && (
                <p className="px-4 pb-3 -mt-1 text-[10px] text-white/40 leading-snug">
                  Saved to this device's storage. After the stream you can download it or save the replay to Reello.
                </p>
              )}
          {deptOrgs.length > 0 && !isPrivate && (
            <label className="block px-4 py-3">
              <span className="block text-[13px] font-semibold text-white">Stream for</span>
              <span className="block text-[11px] text-white/45 mb-2">Streaming for a department puts it on that department’s Reello channel, under the organization.</span>
              <select value={deptKey} onChange={e => setDeptKey(e.target.value)} className="w-full bg-white/[0.06] border border-white/10 rounded-xl px-3 py-2 text-[13px] text-white">
                <option value="">My channel</option>
                {deptOrgs.map(o => (
                  <optgroup key={o.orgId} label={o.orgName}>
                    {o.departments.map(d => <option key={d.id} value={`${o.orgId}::${d.id}`}>{d.iconEmoji ? `${d.iconEmoji} ` : ''}{o.orgName} · {d.name}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
          )}
          <SheetToggle on={asChannel} onToggle={() => setAsChannel(v => !v)} icon={<Radio size={18} />}
            title="Show as a live channel" hint="List this stream as its own channel in the Plajah TV guide." />
          <SheetToggle on={interruptFast} onToggle={() => setInterruptFast(v => !v)} icon={<Zap size={18} />}
            title="Interrupt my FAST channel" hint="Cut your channel over to this stream. Viewers are told they're being pre-empted." />
            {pendingRec && (
              <button onClick={() => setShowRecovery(true)}
                className="w-full rounded-2xl bg-amber-500/10 border border-amber-500/30 px-4 py-3 flex items-center gap-3 text-left hover:bg-amber-500/15 transition-colors">
                <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-400 grid place-items-center shrink-0"><HardDriveDownload size={16} /></div>
                <div className="flex-1 min-w-0">
                  <p className="text-[12px] font-bold text-amber-300">Unsaved live recordings</p>
                  <p className="text-[10px] text-white/50 leading-snug">Tap to review, retry the upload, or download them before they're lost.</p>
                </div>
                <span className="text-amber-300 text-lg shrink-0">›</span>
              </button>
            )}
          <button onClick={() => { setSetupFxOpen(false); setDocPick(n => n + 1); }} className="w-full flex items-center gap-3 px-3 py-3 text-left rounded-2xl bg-white/[0.05]">
            <FileText size={18} className="text-white/60" />
            <span className="flex-1 text-[13px] font-semibold text-white">Present a {CANVAS_BRAND} document</span>
            <span className="text-white/50">›</span>
          </button>
          {onOpenStudio && (
            <button onClick={onOpenStudio} className="w-full flex items-center gap-3 px-3 py-3 text-left rounded-2xl bg-white/[0.05]">
              <Monitor size={18} className="text-white/60" />
              <span className="flex-1"><span className="block text-[13px] font-semibold text-white">TV Studio &amp; pro modes</span><span className="block text-[11px] text-white/45">Sports, OBS/RTMP, external stream</span></span>
              <span className="text-white/50">›</span>
            </button>
          )}
          <p className="text-[11px] text-white/40 leading-relaxed px-1">Going live posts to your timeline and notifies your followers. When you end, you choose to save the replay to Reello or delete it.</p>
          <p className="text-center text-[9px] font-bold uppercase tracking-[0.2em] text-white/25">Camera build {CAM_BUILD}{rigState.lastSwitchMs != null ? ` · last switch ${rigState.lastSwitchMs} ms` : ''}</p>
        </CameraSheet>
      )}

      {/* Live UI */}
      {step === 'live' && liveOverlay?.(streamId)}
      {step === 'live' && (
        <React.Suspense fallback={null}>
          <LiveGameDock
            streamId={streamId} open={gamesOpen} onClose={() => setGamesOpen(false)}
            setOverlay={fn => { ensureComposer().then(c => c.setOverlayDrawer(fn ?? programOverlay ?? null)).catch(() => {}); }}
          />
        </React.Suspense>
      )}
      {step === 'live' && (
        <>
          {/* FX engine status + error — always visible so on-device failures are diagnosable
              (tap to dismiss the error). 'FX ready' = composer publishing; 'raw camera' = not. */}
          <div className="absolute left-0 right-0 z-20 flex flex-col items-center gap-1 pointer-events-none"
            style={{ top: 'calc(max(env(safe-area-inset-top), 10px) + 44px)' }}>
            {fxError && (
              <button onClick={() => setFxError(null)}
                className="pointer-events-auto max-w-[92%] px-3 py-1.5 rounded-full bg-red-500/90 text-white text-[11px] font-bold shadow-lg">
                ⚠️ {fxError} (tap)
              </button>
            )}
            {rigState.error && rigState.phase !== 'failed' && (
              <span className="max-w-[92%] px-3 py-1.5 rounded-full bg-black/60 text-white text-[11px] font-semibold">{rigState.error}</span>
            )}
          </div>
          {/* Top bar */}
          <div className="absolute top-0 left-0 right-0 flex items-start justify-between px-3 pt-safe z-10">
            <div className="flex items-center gap-2">
              {/* LIVE badge */}
              <div className="flex items-center gap-1.5 px-3 py-1.5 bg-red-500 rounded-full shadow-[0_4px_16px_rgba(239,68,68,0.6)]">
                <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                <span className="text-[10px] font-black uppercase tracking-widest text-white">Live</span>
              </div>
              {/* Timer */}
              <div className="flex items-center gap-1 px-2.5 py-1.5 bg-black/60 backdrop-blur rounded-full">
                <Clock size={11} className="text-white/60" />
                <span className="text-[11px] font-bold text-white/80 font-mono">{fmt(elapsed)}</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {/* Viewers (live) */}
              <div className="flex items-center gap-1 px-2.5 py-1.5 bg-black/60 backdrop-blur rounded-full">
                <Eye size={11} className="text-white/60" />
                <span className="text-[11px] font-bold text-white/80">{viewerCount}</span>
              </div>
              {/* Audience delivery: Mux (scales) vs direct P2P (fallback). */}
              {relayStatus !== 'off' && (
                <div title={relayDetail || undefined}
                  className={`flex items-center gap-1 px-2 py-1.5 backdrop-blur rounded-full text-[9px] font-black uppercase tracking-widest ${
                    relayStatus === 'live' ? 'bg-emerald-500/80 text-white'
                    : relayStatus === 'connecting' || relayStatus === 'reconnecting' ? 'bg-amber-500/80 text-black'
                    : 'bg-black/60 text-white/60'}`}>
                  {relayStatus === 'live' ? 'Broadcasting' : relayStatus === 'connecting' ? 'Linking' : relayStatus === 'reconnecting' ? 'Relinking' : 'Direct'}
                </div>
              )}
              {/* Sound — share device audio / a file under your mic */}
              <button onClick={() => setSoundOpen(v => !v)} aria-label="Sound"
                className={`w-9 h-9 rounded-full backdrop-blur flex items-center justify-center ${mixState.some(x => x.active && x.id !== 'mic') ? 'bg-red-500/80' : 'bg-black/60'}`}>
                <Music2 size={16} className="text-white" />
              </button>
              {/* Guests — bring viewers on stage. Badge shows pending requests. */}
              <button onClick={() => setShowGuestPanel(v => !v)}
                className="relative w-9 h-9 rounded-full bg-black/60 backdrop-blur flex items-center justify-center">
                <Users size={16} className="text-white" />
                {guestRequests.length > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[9px] font-black flex items-center justify-center">{guestRequests.length}</span>
                )}
              </button>
              {/* Share */}
              <button onClick={shareStream}
                className="w-9 h-9 rounded-full bg-black/60 backdrop-blur flex items-center justify-center">
                {copied ? <Check size={16} className="text-green-400" /> : <Share2 size={16} className="text-white" />}
              </button>
            </div>
          </div>

          {/* Guests-on-stage: live video tiles for approved guests */}
          {guestPeers.length > 0 && (
            <div className="absolute left-3 right-3 flex gap-2 overflow-x-auto z-10" style={{ top: 'calc(max(env(safe-area-inset-top), 12px) + 128px)' }}>
              {guestPeers.map(p => {
                const g = guests.find(x => x.uid === p.peerId);
                return <PeerTile key={p.peerId} stream={p.stream} name={p.name || g?.name} onRemove={g ? () => removeGuest(g) : undefined} />;
              })}
            </div>
          )}

          {soundOpen && (
            <LiveSoundSheet mixer={mixerRef.current} state={mixState} ensureMixer={ensureMixer} onClose={() => setSoundOpen(false)} directMic={rtc.localAudioTrack} />
          )}

          {/* Guest management panel — approve requests, remove guests */}
          {showGuestPanel && (
            <div className="absolute top-0 bottom-0 right-0 w-72 max-w-[85vw] bg-[#0c0c0e]/95 backdrop-blur-xl border-l border-white/10 z-30 flex flex-col">
              <div className="flex items-center justify-between px-4 py-4 border-b border-white/10">
                <span className="text-[11px] font-black uppercase tracking-widest text-white">Guests on stage</span>
                <button onClick={() => setShowGuestPanel(false)} className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center text-white/60"><X size={14} /></button>
              </div>
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {guestRequests.length > 0 && (
                  <div>
                    <p className="text-[9px] font-black uppercase tracking-widest text-white/40 mb-2">Requests</p>
                    {guestRequests.map(g => (
                      <div key={g.uid} className="flex items-center gap-2 mb-2">
                        <img src={g.photo || `https://api.dicebear.com/7.x/avataaars/svg?seed=${g.uid}`} className="w-8 h-8 rounded-full object-cover" alt="" />
                        <span className="flex-1 text-[11px] font-bold text-white truncate">{g.name}</span>
                        <button onClick={() => approveGuest(g)} className="px-2.5 py-1 rounded-full bg-green-500/90 text-white text-[9px] font-black uppercase">Bring on</button>
                        <button onClick={() => denyRequest(g)} className="px-2 py-1 rounded-full bg-white/10 text-white/60 text-[9px] font-black uppercase">No</button>
                      </div>
                    ))}
                  </div>
                )}
                <div>
                  <p className="text-[9px] font-black uppercase tracking-widest text-white/40 mb-2">On stage ({guests.length})</p>
                  {guests.length === 0 && <p className="text-[10px] text-white/30">No guests yet. Approve a request to bring someone on.</p>}
                  {guests.map(g => (
                    <div key={g.uid} className="flex items-center gap-2 mb-2">
                      <img src={g.photo || `https://api.dicebear.com/7.x/avataaars/svg?seed=${g.uid}`} className="w-8 h-8 rounded-full object-cover" alt="" />
                      <span className="flex-1 text-[11px] font-bold text-white truncate">{g.name}</span>
                      <button onClick={() => removeGuest(g)} className="px-2.5 py-1 rounded-full bg-red-500/80 text-white text-[9px] font-black uppercase">Remove</button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Title overlay */}
          <div className="absolute left-4 right-4" style={{ top: 'calc(max(env(safe-area-inset-top), 12px) + 52px)' }}>
            {title && (
              <div className="bg-black/50 backdrop-blur rounded-xl px-3 py-1.5 inline-flex max-w-full">
                <p className="text-xs font-bold text-white truncate">{title}</p>
              </div>
            )}
          </div>

          {/* Active poll — streamer sees live results + can end it */}
          <div className="absolute left-3 right-3 max-w-sm mx-auto pointer-events-none z-10"
            style={{ top: 'calc(max(env(safe-area-inset-top), 12px) + 88px)' }}>
            <AnimatePresence>
              {poll && <LivePollCard key={poll.id} poll={poll} counts={counts} myVote={null} onEnd={endPoll} />}
            </AnimatePresence>
          </div>

          {/* Reello Live emotes on the host preview (+ chorus authority, Crowd Light, room lights, bake) */}
          <LiveEmoteLayer ref={emoteLayerRef} streamId={isLive ? streamId : null} role="host" audience={viewerCount}
            roomLights={roomLights} composer={composerPublishedRef.current ? composerRef.current : null} onSettings={setEmoteSettings} />

          {/* Floating reactions */}
          <div className="absolute inset-0 pointer-events-none overflow-hidden">
            <AnimatePresence>
              {reactions.map(r => (
                <motion.div
                  key={r.id}
                  initial={{ y: 0, opacity: 1, scale: 1 }}
                  animate={{ y: -300, opacity: 0, scale: 1.4 }}
                  exit={{}}
                  transition={{ duration: 2.4, ease: 'easeOut' }}
                  className="absolute bottom-32 text-3xl"
                  style={{ left: `${r.x}%` }}
                >
                  {r.emoji}
                </motion.div>
              ))}
            </AnimatePresence>
          </div>

          {/* Tap-out: tapping the exposed video (or anywhere outside the panel) closes the
              feature carousel. Sits above the video (z-auto) but below the dock (z-10). */}
          {modeMenuOpen && <div className="fixed inset-0 z-[5]" onClick={() => setModeMenuOpen(false)} />}

          {/* Bottom stack — chat anchored at the very bottom, controls above it, camera above both.
              flex-col-reverse renders the first child (chat) at the bottom and the dock above it. */}
          <div ref={bottomRef} className="absolute inset-x-0 bottom-0 z-10 flex flex-col-reverse">
            {/* Live chat — in flow, above the dock */}
            <AnimatePresence>
              {showChat && (
                <motion.div
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 16 }}
                  transition={{ duration: 0.22, ease: 'easeOut' }}
                  className="h-[46dvh] bg-black/85 backdrop-blur-xl rounded-t-3xl flex flex-col overflow-hidden"
                >
                  <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 shrink-0">
                    <p className="text-sm font-black text-white">Live Chat</p>
                    <button onClick={() => setShowChat(false)} className="text-white/40 hover:text-white"><ChevronDown size={20} /></button>
                  </div>
                  <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5 min-h-0">
                    {chatMsgs.length === 0 && <p className="text-[12px] text-white/30 text-center py-6">No messages yet — say hello 👋</p>}
                    {chatMsgs.map(m => (
                      <div key={m.id} className="flex items-start gap-2">
                        <span className="text-[11px] font-black text-orange-400 shrink-0 mt-0.5">{(m.user || 'Viewer').split(' ')[0]}</span>
                        <span className="text-[13px] text-white/90 leading-relaxed"><EmoteChatText text={m.text} channelEmotes={channelEmotes} /></span>
                      </div>
                    ))}
                    <div ref={chatEndRef} />
                  </div>
                  {hostChatError && <p className="px-4 pt-2 text-[11px] text-amber-300">{hostChatError}</p>}
                  <div className="flex items-center gap-2 px-4 py-3 border-t border-white/10 shrink-0">
                    <input
                      value={chatInput}
                      onChange={e => setChatInput(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') hostSendChat(); }}
                      placeholder="Say something…"
                      className="flex-1 bg-white/10 border border-white/15 rounded-full px-4 py-2.5 text-sm text-white placeholder-white/30 focus:outline-none"
                    />
                    <button
                      onClick={hostSendChat}
                      className="w-10 h-10 rounded-full bg-orange-500 flex items-center justify-center shrink-0"
                    >
                      <Send size={16} className="text-white" />
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Dock (controls) */}
            <div className="flex flex-col items-center gap-3 px-4 pb-safe pt-4 bg-gradient-to-t from-black/80 via-black/40 to-transparent">
            {/* ── Feature carousel — swipe LEFT/RIGHT through features; the video sits ABOVE
                   this panel so you always see what each feature does to the image ── */}
            <AnimatePresence>
              {modeMenuOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 16 }}
                  transition={{ duration: 0.22, ease: 'easeOut' }}
                  className="w-full max-w-md mx-auto bg-black/55 backdrop-blur-2xl rounded-2xl border border-white/10 overflow-hidden">
                  {/* Tab bar (also swipeable) */}
                  <div className="flex items-center gap-1 px-2 pt-2 pb-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    {[['📷', 'Camera'], ['🎨', 'Looks'], ['👀', 'Lenses'], ['🎭', 'Avatar'], ['🎙️', 'Voice'], ['🎉', 'Fun']].map(([icon, label], i) => (
                      <button key={label} onClick={() => scrollToTab(i)}
                        className={`px-2.5 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap transition-all ${modeTab === i ? 'bg-orange-500 text-black' : 'bg-white/[0.06] text-white/70'}`}>
                        {icon} {label}
                      </button>
                    ))}
                    <button onClick={() => setModeMenuOpen(false)} className="ml-auto shrink-0 text-white/40 px-1"><ChevronDown size={18} /></button>
                  </div>
                  {/* Horizontal snap carousel */}
                  <div ref={modeScrollRef} onScroll={onModeScroll}
                    className="flex overflow-x-auto snap-x snap-mandatory h-[30dvh] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    {/* Slide 1 · Camera + Night */}
                    <div className="w-full shrink-0 snap-center overflow-y-auto px-2 py-1">
                      {([
                        { id: 'front', label: 'Front camera', icon: <UserSquare2 size={17} />, on: true },
                        { id: 'rear', label: 'Rear camera', icon: <Camera size={17} />, on: true },
                        { id: 'both', label: 'Both cameras', icon: <Columns2 size={17} />, on: true },
                        { id: 'screen-pip', label: 'Screen + camera', icon: <MonitorSmartphone size={17} />, on: canScreen },
                        { id: 'screen-mask', label: 'Screen + cut-out you', icon: <Monitor size={17} />, on: canScreen },
                      ] as { id: ComposerMode; label: string; icon: React.JSX.Element; on: boolean }[]).map(m => (
                        <button key={m.id} disabled={!m.on || modeBusy} onClick={() => applyMode(m.id)}
                          className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-all ${shownMode === m.id ? 'bg-orange-500/20' : 'hover:bg-white/[0.06]'} disabled:opacity-35`}>
                          <span className={shownMode === m.id ? 'text-orange-400' : 'text-white/70'}>{m.icon}</span>
                          <span className="flex-1 text-[13px] font-bold text-white">{m.label}</span>
                          {!m.on && <span className="text-[8px] font-black uppercase tracking-wider text-white/30">Desktop</span>}
                          {shownMode === m.id && m.on && <Check size={15} className="text-orange-400" />}
                        </button>
                      ))}
                      <button onClick={() => openDeviceMenu('camera')} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left hover:bg-white/[0.06]">
                        <span className="text-white/70"><Settings size={17} /></span>
                        <span className="flex-1 text-[13px] font-bold text-white">Choose camera &amp; manual controls</span>
                      </button>
                      <button onClick={async () => { const on = !nightOn; setNightOn(on); await (await ensureComposer()).setNightMode(on); }}
                        className={`mt-1.5 w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-all ${nightOn ? 'bg-indigo-500/25' : 'hover:bg-white/[0.06]'}`}>
                        <span className="text-[17px]">🌙</span>
                        <span className="flex-1 text-[13px] font-bold text-white">Night mode <span className="text-white/40 font-medium">· low light</span></span>
                        <span className={`text-[9px] font-black uppercase tracking-wider ${nightOn ? 'text-indigo-300' : 'text-white/30'}`}>{nightOn ? 'On' : 'Off'}</span>
                      </button>
                    </div>
                    {/* Slide 2 · Looks */}
                    <div className="w-full shrink-0 snap-center overflow-y-auto px-2 py-1">
                      <p className="text-[9px] font-black uppercase tracking-widest text-white/40 px-1 pb-2">Color grade — live preview above</p>
                      <div className="flex flex-wrap gap-1.5">
                        {LOOKS.map(l => (
                          <button key={l.id} onClick={() => applyLook(l.id)}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all ${lookId === l.id ? 'bg-orange-500 text-black' : 'bg-white/[0.06] text-white/80'}`}>
                            {l.label}
                          </button>
                        ))}
                        <button onClick={() => cubeInputRef.current?.click()}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all ${lookId === 'custom' ? 'bg-orange-500 text-black' : 'bg-white/[0.06] text-white/80'}`}>
                          + .cube LUT
                        </button>
                      </div>
                      <LutStrip lookId={lookId} onPick={applyPlatformLut} />
                    </div>
                    {/* Slide 3 · Lenses */}
                    <div className="w-full shrink-0 snap-center overflow-y-auto px-2 py-1">
                      <p className="text-[9px] font-black uppercase tracking-widest text-white/40 px-1 pb-2">Live lenses — baked into your stream</p>
                      <LensPicker value={lensId} onChange={pickLens} status={lensStatus} />
                      {lensId === 'aura' && (
                        <div className="mt-2 rounded-xl bg-white/[0.06] px-3 py-2">
                          <p className="text-[11px] font-black text-white">
                            {auraInfo ? `${auraInfo.icon} ${auraInfo.label}` : '🔮 Reading your aura…'}
                            <span className="text-white/40 font-medium"> · estimated from your expression</span>
                          </p>
                          <p className="text-[10px] text-white/55 pt-1 leading-snug">Tap the floating orbs on your preview to collect them — your viewers can tap them too.</p>
                          {!!auraInfo?.leaderboard.length && (
                            <p className="text-[10px] text-orange-300 pt-1 font-bold">
                              {auraInfo.leaderboard.map((l, i) => `${['🥇', '🥈', '🥉', '4.', '5.'][i]} ${l.who.split(' ')[0]} ${l.pts}`).join('  ')}
                            </p>
                          )}
                        </div>
                      )}
                      <p className="text-[9px] text-white/30 pt-1.5 leading-snug">
                        {lensId !== 'none' && camMode !== 'front' && camMode !== 'rear' && camMode !== 'both'
                          ? 'Paused — lenses work on the camera views, not screen share or avatar.'
                          : 'Stacks with Looks. Works on front and rear camera.'}
                      </p>
                    </div>
                    {/* Slide 4 · Avatar */}
                    <div className="w-full shrink-0 snap-center overflow-y-auto px-2 py-1">
                      <div className="grid grid-cols-3 gap-1.5">
                        {KAIJU_VTUBER_PRESETS.map(pre => {
                          const active = demoId === pre.id;
                          return (
                            <button key={pre.id} onClick={() => useKaijuPreset(pre)} disabled={avatarBuilding} title={pre.blurb}
                              className={`relative rounded-xl overflow-hidden aspect-square border-2 transition-all disabled:opacity-50 ${active ? 'border-orange-400 ring-2 ring-orange-400/40' : 'border-white/12'}`}
                              style={{ background: pre.id === 'kaiju-lorik' ? 'linear-gradient(160deg,#6B0099,#D40055 60%,#FF8C00)' : 'linear-gradient(160deg,#1F2B52,#B3430F 70%,#FF8C00)' }}>
                              <span className="absolute inset-0 flex items-center justify-center text-3xl">{pre.emoji}</span>
                              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-1 pt-3 pb-1">
                                <span className="text-[10px] font-bold text-white flex items-center gap-0.5">{pre.name} · kaiju</span>
                              </div>
                              {active && avatarBuilding && (
                                <div className="absolute inset-0 bg-black/60 flex items-center justify-center"><div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" /></div>
                              )}
                            </button>
                          );
                        })}
                        {DEMO_AVATARS.map(demo => {
                          const active = demoId === demo.id;
                          return (
                            <button key={demo.id} onClick={() => useDemoAvatar(demo)} disabled={avatarBuilding}
                              className={`relative rounded-xl overflow-hidden aspect-square border-2 transition-all disabled:opacity-50 ${active ? 'border-orange-400 ring-2 ring-orange-400/40' : 'border-white/12'}`}>
                              <img src={demo.url} alt={demo.name} loading="lazy"
                                className="absolute inset-0 w-full h-full object-cover" style={{ objectPosition: `${(demo.crop.sx + demo.crop.sw / 2) * 100}% ${(demo.crop.sy + demo.crop.sh / 2) * 100}%`, transform: 'scale(2.6)' }} />
                              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-1 pt-3 pb-1">
                                <span className="text-[10px] font-bold text-white flex items-center gap-0.5"><span>{demo.emoji}</span>{demo.name}</span>
                              </div>
                              {active && avatarBuilding && (
                                <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                </div>
                              )}
                            </button>
                          );
                        })}
                        <button onClick={() => sheetInputRef.current?.click()} disabled={avatarBuilding}
                          className="rounded-xl aspect-square border-2 border-dashed border-white/20 flex flex-col items-center justify-center gap-1 text-white/60 disabled:opacity-50">
                          <Plus size={18} />
                          <span className="text-[9px] font-bold leading-none">Upload</span>
                        </button>
                      </div>
                      {avatarBuilt && avatarKind === 'puppet' && (
                        <div className="flex gap-1.5 mt-2">
                          {([['face', '👤 Face swap'], ['body', '🕺 Full body']] as const).map(([s, label]) => (
                            <button key={s} onClick={() => applyVtuberStyle(s)}
                              className={`flex-1 py-2 rounded-lg text-[11px] font-bold transition-all ${vtuberStyle === s ? 'bg-orange-500 text-black' : 'bg-white/[0.06] text-white/80'}`}>
                              {label}
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {camMode === 'vtuber' ? (
                          <button onClick={() => applyMode('front', true)}
                            className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-red-500 text-white flex items-center gap-1">
                            <CameraOff size={13} /> Turn off avatar
                          </button>
                        ) : avatarBuilt && (
                          <button onClick={() => applyMode('vtuber')}
                            className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-gradient-to-r from-[#6B0099] to-[#FF8C00] text-white">
                            Go live as avatar
                          </button>
                        )}
                        <button onClick={() => vrmInputRef.current?.click()} disabled={avatarBuilding}
                          className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white/[0.06] text-white/80 disabled:opacity-50">🧊 .vrm (3D)</button>
                        {avatarBuilt && (
                          <button onClick={toggleGreen}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all ${greenOn ? 'bg-green-500 text-black' : 'bg-white/[0.06] text-white/80'}`}>🟩 Green</button>
                        )}
                      </div>
                      <p className="text-[9px] text-white/30 pt-1.5 leading-snug">
                        {avatarBuilding ? (buildMsg || 'Loading…') : 'Tap a character — your face/body drives it live. Preview stays above.'}
                      </p>
                    </div>
                    {/* Slide 5 · Voice */}
                    <div className="w-full shrink-0 snap-center overflow-y-auto px-2 py-1">
                      <LevelMeter source={rtc.localAudioTrack} size="sm" muted={!micOn && !mixerRef.current}
                        label={mixerRef.current || voiceFxRef.current ? 'Stream' : 'Mic'} className="w-full px-1 pb-2" />
                      <button onClick={() => openDeviceMenu('mic')} className="w-full flex items-center gap-3 px-2 py-2 mb-1 rounded-xl text-left hover:bg-white/[0.06]">
                        <Volume2 size={16} className="text-white/70" /><span className="flex-1 text-[13px] font-bold text-white">Choose microphone</span>
                      </button>
                      <p className="text-[9px] font-black uppercase tracking-widest text-white/40 px-1 pb-2">Voice changer</p>
                      <div className="flex flex-wrap gap-1.5">
                        {VOICE_EFFECTS.map(v => (
                          <button key={v.id} onClick={() => applyVoiceEffect(v.id)}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all ${voiceId === v.id ? 'bg-orange-500 text-black' : 'bg-white/[0.06] text-white/80'}`}>
                            {v.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    {/* Slide 6 · Fun */}
                    <div className="w-full shrink-0 snap-center overflow-y-auto px-2 py-1">
                      <button onClick={() => { setModeMenuOpen(false); setDocPick(n => n + 1); }}
                        className="mb-2 mr-2 px-3 py-2 rounded-xl text-[11px] font-black bg-white/[0.08] text-white inline-flex items-center gap-1.5">
                        <FileText size={13} /> Present a {CANVAS_BRAND} document
                      </button>
                      <button onClick={() => { setModeMenuOpen(false); setPollOpen(true); }}
                        className="mb-2 px-3 py-2 rounded-xl text-[11px] font-black bg-gradient-to-r from-[#6B0099] to-[#FF8C00] text-white flex items-center gap-1.5">
                        <BarChart3 size={13} /> New poll — type or dictate
                      </button>
                      <p className="text-[9px] text-white/35 px-1 pb-1">Ambient effect</p>
                      <div className="flex flex-wrap gap-1.5 pb-1">
                        {AMBIENT_FX.map(f => (
                          <button key={f.id} onClick={() => applyAmbient(f.id)}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all ${ambientId === f.id ? 'bg-orange-500 text-black' : 'bg-white/[0.06] text-white/80'}`}>
                            {f.icon} {f.label}
                          </button>
                        ))}
                      </div>
                      <p className="text-[9px] text-white/35 px-1 pt-1 pb-1">Hype burst (viewers can fire these too)</p>
                      <div className="flex items-center gap-1.5">
                        <EmoteTray access={HOST_ACCESS} slots={5} size={24} onSend={(e, n) => emoteLayerRef.current?.send(e, n)} onOpenPicker={() => setEmotePicker(true)} />
                        <button type="button" onClick={() => setEmoteStudioOpen(true)}
                          className="h-9 px-2.5 rounded-lg bg-white/[0.06] text-[11px] font-bold text-white/80 whitespace-nowrap">Emote studio</button>
                      </div>
                    </div>
                  </div>
                  {/* Dots + engine health */}
                  <div className="flex items-center justify-center gap-1.5 pt-1">
                    {[0, 1, 2, 3, 4, 5].map(i => (
                      <span key={i} className={`h-1.5 rounded-full transition-all ${modeTab === i ? 'w-4 bg-orange-400' : 'w-1.5 bg-white/25'}`} />
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
            {lensRowOpen && !modeMenuOpen && (
              <div className="w-full flex flex-col items-center gap-2">
                {camUi === 'pro'
                  ? <div className="w-full px-1"><ProPanel tab={proTab} onTab={setProTab}>{proTabs}</ProPanel></div>
                  : <>{lensPills}<LensRow value={lensId} onChange={pickLens} status={lensStatus} /></>}
              </div>
            )}
            {/* Controls */}
            <div className="relative flex items-center justify-between w-full max-w-md mx-auto">
              <input ref={sheetInputRef} type="file" accept="image/*" className="hidden"
                onChange={e => { buildAvatar(e.target.files?.[0]); e.currentTarget.value = ''; }} />
              <input ref={vrmInputRef} type="file" accept=".vrm,model/gltf-binary" className="hidden"
                onChange={e => { loadVrm(e.target.files?.[0]); e.currentTarget.value = ''; }} />
              {pollOpen && <PollComposer onLaunch={launchPoll} onClose={() => setPollOpen(false)} />}
              {/* Camera / mic device picker */}
              {deviceMenu !== 'none' && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setDeviceMenu('none')} />
                  <div className="absolute bottom-full mb-4 left-1/2 -translate-x-1/2 z-20 w-[290px] rounded-2xl bg-[#141019]/35 backdrop-blur-2xl border border-white/12 p-2 shadow-2xl max-h-[48vh] overflow-y-auto">
                    <p className="text-[9px] font-black uppercase tracking-widest text-white/40 px-2 pt-1 pb-2">{deviceMenu === 'camera' ? 'Choose camera' : 'Choose microphone'}</p>
                    {deviceMenu === 'mic' && (
                      <div className="px-2 pb-2 space-y-1.5">
                        {(mixerRef.current || voiceFxRef.current) && <LevelMeter source={rawMicRef.current} label="Mic" muted={!micOn} />}
                        <LevelMeter source={rtc.localAudioTrack} label={mixerRef.current || voiceFxRef.current ? 'Stream' : 'Mic'} muted={!micOn && !mixerRef.current} />
                      </div>
                    )}
                    {(deviceMenu === 'camera' ? rigState.cameras as { deviceId: string; label: string }[] : rtc.devices.mics).map((d, i) => {
                      const active = deviceMenu === 'camera' ? rigState.deviceId === d.deviceId : (micDeviceId ?? rtc.activeDevices.micId) === d.deviceId;
                      return (
                        <button key={d.deviceId || i}
                          onClick={() => { if (deviceMenu === 'camera') pickCameraDevice(d.deviceId); else pickMicDevice(d.deviceId); }}
                          className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-all ${active ? 'bg-orange-500/20' : 'hover:bg-white/[0.06]'}`}>
                          <span className={active ? 'text-orange-400' : 'text-white/70'}>{deviceMenu === 'camera' ? <Camera size={16} /> : <Mic size={16} />}</span>
                          <span className="flex-1 text-[13px] font-bold text-white truncate">{d.label || (deviceMenu === 'camera' ? `Camera ${i + 1}` : `Microphone ${i + 1}`)}</span>
                          {active && <Check size={15} className="text-orange-400 shrink-0" />}
                        </button>
                      );
                    })}
                    {(deviceMenu === 'camera' ? rigState.cameras : rtc.devices.mics).length === 0 && (
                      <p className="text-[11px] text-white/40 px-3 py-3">No devices yet — grant camera/mic permission, then reopen.</p>
                    )}
                    {deviceMenu === 'camera' && (
                      <div className="mt-2 pt-2 border-t border-white/10">
                        <p className="text-[9px] font-black uppercase tracking-widest text-white/40 px-2 pb-1">Manual controls</p>
                        <CameraProControls track={getActiveCamTrack()} />
                      </div>
                    )}
                  </div>
                </>
              )}
              <DockButton label="Chat" onClick={() => { setModeMenuOpen(false); setLensRowOpen(false); setShowChat(c => !c); }} on={showChat}><MessageCircle size={21} /></DockButton>
              <DockButton label={micOn ? 'Mute' : 'Muted'} onClick={() => setMicOn(m => !m)} alert={!micOn}>{micOn ? <Mic size={21} /> : <MicOff size={21} />}</DockButton>
              <button onClick={endStream} className="flex flex-col items-center gap-1" aria-label="End stream">
                <div className="w-14 h-14 rounded-full bg-red-500 flex items-center justify-center active:scale-95 transition-transform"><Radio size={23} className="text-white" /></div>
                <span className="text-[10px] text-white font-semibold">End</span>
              </button>
              <DockButton label={camOn ? 'Cam' : 'Hidden'} onClick={() => setCamOn(c => !c)} alert={!camOn}>{camOn ? <Camera size={21} /> : <CameraOff size={21} />}</DockButton>
              <DockButton label="Games" onClick={() => { setModeMenuOpen(false); setLensRowOpen(false); setGamesOpen(o => !o); }} on={gamesOpen}><Gamepad2 size={21} /></DockButton>
              <DockButton label="Tools" onClick={() => { setLensRowOpen(false); openModeMenu(); }} on={modeMenuOpen}>{modeBusy ? <RotateCcw size={20} className="animate-spin" /> : <LayoutGrid size={21} />}</DockButton>
            </div>
          </div>
          </div>
        </>
      )}

      {/* ── Ended: save / delete prompt ───────────────────────────────────────── */}
      {step === 'ended' && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="absolute inset-0 bg-black/92 backdrop-blur-md flex flex-col items-center justify-center px-6 pt-safe pb-safe"
        >
          <div className="w-full max-w-sm space-y-5">
            <div className="text-center space-y-2">
              <div className="w-14 h-14 mx-auto rounded-full bg-red-500/15 border border-red-500/30 flex items-center justify-center">
                <Radio size={24} className="text-red-400" />
              </div>
              <p className="text-lg font-black text-white">Stream ended</p>
              <p className="text-xs text-white/40">{title || 'Live Stream'}</p>
            </div>

            {/* Stats */}
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: 'Duration', value: fmt(elapsed) },
                { label: 'Peak viewers', value: String(peakViewers) },
                { label: 'Total views', value: String(totalViews) },
              ].map(s => (
                <div key={s.label} className="bg-white/[0.05] border border-white/10 rounded-2xl px-2 py-3 text-center">
                  <p className="text-sm font-black text-white">{s.value}</p>
                  <p className="text-[8px] font-bold uppercase tracking-widest text-white/35 mt-0.5">{s.label}</p>
                </div>
              ))}
            </div>

            {saving === 'saving' ? (
              <div className="flex flex-col items-center gap-3 py-4">
                <div className="w-8 h-8 border-2 border-orange-500/30 border-t-orange-500 rounded-full animate-spin" />
                <p className="text-xs text-white/50">Saving your replay to Reello…</p>
              </div>
            ) : saving === 'done' ? (
              <div className="flex flex-col items-center gap-2 py-4">
                <Check size={28} className="text-green-400" />
                <p className="text-xs text-white/60">Saved — it's in Reello under Past Live Streams.</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {saving === 'error' && (
                  <div className="rounded-xl bg-green-500/10 border border-green-500/25 px-3 py-2.5 flex items-start gap-2">
                    <ShieldCheck size={15} className="text-green-400 shrink-0 mt-0.5" />
                    <p className="text-[10px] text-green-200/90 leading-snug">
                      Upload failed — but your recording is safe on this device. Retry the upload, or save it to your device below.
                    </p>
                  </div>
                )}
                {/* Post-stream option: add this replay to your FAST channel so your channel keeps
                    playing it. On by default; toggle off to keep the stream off your channel. */}
                <button onClick={() => setAddToChannel(v => !v)}
                  className="w-full flex items-center gap-3 rounded-2xl bg-white/[0.04] border border-white/10 px-3 py-3">
                  <div className={`w-9 h-9 rounded-xl grid place-items-center shrink-0 ${addToChannel ? 'bg-[#36c5f0]/20 text-[#36c5f0]' : 'bg-white/8 text-white/40'}`}><Monitor size={18} /></div>
                  <div className="flex-1 min-w-0 text-left">
                    <p className="text-[12px] font-black text-white">Add to my FAST channel</p>
                    <p className="text-[10px] text-white/45 leading-snug">Schedules the replay onto your channel in the Plajah TV guide.</p>
                  </div>
                  <div className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 ${addToChannel ? 'bg-[#36c5f0]' : 'bg-white/15'}`}>
                    <div className={`w-5 h-5 rounded-full bg-white transition-transform ${addToChannel ? 'translate-x-4' : ''}`} />
                  </div>
                </button>
                {addToChannel && (
                  <input
                    value={channelName}
                    onChange={e => setChannelNameInput(e.target.value)}
                    placeholder="Name your channel (optional)"
                    maxLength={60}
                    className="w-full -mt-1 px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 text-[12px] text-white placeholder:text-white/30 outline-none focus:border-[#36c5f0]/50"
                  />
                )}
                <button onClick={saveRecording}
                  className="w-full py-4 rounded-2xl bg-orange-500 hover:bg-orange-400 active:scale-95 transition-all font-black text-white text-sm flex items-center justify-center gap-2">
                  <Save size={16} /> {saving === 'error' ? 'Retry — save replay to Reello' : 'Save replay to Reello'}
                </button>
                <p className="text-[9px] text-white/30 text-center leading-relaxed">
                  Saving keeps the recording on your Reello page and turns your live post into the replay.
                </p>
                {storeLocal && (
                  <button onClick={saveToDevice}
                    className={`w-full py-3.5 rounded-2xl border active:scale-95 transition-all font-bold text-sm flex items-center justify-center gap-2 ${savedToDevice ? 'bg-green-500/15 border-green-500/30 text-green-300' : 'bg-white/[0.06] border-white/10 text-white/70 hover:text-white'}`}>
                    {savedToDevice ? <><Check size={15} /> Saved to your device</> : <><Download size={15} /> Save to device</>}
                  </button>
                )}
                <button onClick={sendToFabula}
                  className={`w-full py-3.5 rounded-2xl border active:scale-95 transition-all font-bold text-sm flex items-center justify-center gap-2 ${sentToFabula ? 'bg-violet-500/15 border-violet-500/30 text-violet-300' : 'bg-white/[0.06] border-white/10 text-white/70 hover:text-white'}`}>
                  {sentToFabula ? <><Check size={15} /> Opening in Fabula…</> : <><Clapperboard size={15} /> Send to Fabula editor</>}
                </button>
                <button onClick={discardRecording}
                  className="w-full py-3.5 rounded-2xl bg-white/[0.06] border border-white/10 hover:bg-red-500/15 hover:border-red-500/30 active:scale-95 transition-all font-bold text-white/60 hover:text-red-300 text-sm flex items-center justify-center gap-2">
                  <Trash2 size={15} /> Delete stream
                </button>
              </div>
            )}
          </div>
        </motion.div>
      )}

      {/* Failed / unsaved live recordings — retry upload, download, or delete. */}
      {showRecovery && (
        <StreamRecoveryList onClose={() => {
          setShowRecovery(false);
          listPendingLocalRecordings().then(l => setPendingRec(l.sort((a, b) => b.startedAt - a.startedAt)[0] || null)).catch(() => {});
        }} />
      )}

      {/* Emotes: the full library (host fires on stream) + the creator's emote studio */}
      {isLive && emotePicker && (
        <div className="absolute inset-0 z-[70]" onClick={() => setEmotePicker(false)}>
          <EmotePicker channelEmotes={channelEmotes} channelName="Your channel" access={HOST_ACCESS}
            onClose={() => setEmotePicker(false)} onPick={e => emoteLayerRef.current?.send(e, 1)} />
        </div>
      )}
      {emoteStudioOpen && (
        <div className="absolute inset-0 z-[70]" onClick={() => setEmoteStudioOpen(false)}>
          <EmoteStudioSheet streamId={isLive ? streamId : null} settings={emoteSettings} channelEmotes={channelEmotes}
            roomLights={roomLights} onRoomLights={setRoomLights} roomLightsAvailable={smartLightingService.lights.some(l => l.on)}
            ensureComposer={async () => { await ensureComposer(); }}
            onClose={() => setEmoteStudioOpen(false)} />
        </div>
      )}
      <LiveDocDock sessionKey={streamId} canPresent quiet pickSignal={docPick} hostName={auth.currentUser?.displayName || 'Host'} audience={isPrivate ? 'signedIn' : 'public'} />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
//  VIEWER SIDE — mobile-first full-screen viewer
// ─────────────────────────────────────────────────────────────────────────────

function MobileViewer({ streamId, title, ownerName, onClose }: {
  streamId: string; title?: string; ownerName?: string; onClose: () => void;
}) {
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(true);
  const [streamLive, setStreamLive] = useState(true);
  const [showChat, setShowChat] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [viewerCount, setViewerCount] = useState(0);
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const [muted, setMuted] = useState(false);
  // Mobile browsers block autoplay WITH sound, which left the audience on a black, paused video.
  // We always start playback (muted if we must) and offer a one-tap unmute.
  const [needsUnmute, setNeedsUnmute] = useState(false);
  const [liked, setLiked] = useState(false);
  // Viewer-side lens: filters what THIS viewer sees; never changes the broadcast.
  const [lensId, setLensId] = useState<LensId>('none');
  const [lensStatus, setLensStatus] = useState('');
  const [lensOpen, setLensOpen] = useState(false);
  // Aura orbs: the host's published video carries the orbs; a tap sends normalized coords to the host to referee.
  const [auraOn, setAuraOn] = useState(false);
  const [ripples, setRipples] = useState<{ id: number; x: number; y: number }[]>([]);
  const lastOrbTapRef = useRef(0);
  const [likeCount, setLikeCount] = useState(0);
  const [guests, setGuests] = useState<Array<{ uid: string; name: string; photo?: string }>>([]);
  const [requested, setRequested] = useState(false);
  // Emotes: overlay layer, picker, channel emotes of this stream's creator, stream emote settings.
  const [ownerUid, setOwnerUid] = useState<string | null>(null);
  const emoteLayerRef = useRef<LiveEmoteLayerHandle>(null);
  const [emoteSettings, setEmoteSettings] = useState<StreamEmoteSettings>({});
  const [picker, setPicker] = useState<null | 'send' | 'insert'>(null);
  const channelEmotes = useChannelEmotes(ownerUid);
  const emoteAccess = useViewerEmoteAccess(ownerUid);   // follower / member emotes unlock live
  const chatInputRef = useRef<HTMLInputElement>(null);
  const [chatCaret, setChatCaret] = useState(0);
  const [chatBlock, setChatBlock] = useState<string | null>(null);

  const myUid = auth.currentUser?.uid || '';
  const isGuest = !!myUid && guests.some(g => g.uid === myUid);

  const videoRef = useRef<HTMLVideoElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const chatMsgs = useLiveChat(streamId);

  // Audience on Mux: once the host's relay is live, an audience member watches the Mux HLS program
  // (host + guests composed) instead of pulling a P2P copy from the host's phone. Guests on stage
  // stay real-time on WebRTC. Any HLS failure falls back to P2P for this viewer.
  // playbackId (Mux) or playbackUrl (our origin via Bunny) — liveHlsUrl() takes either.
  const [muxLive, setMuxLive] = useState<{ playbackId?: string; playbackUrl?: string; state?: string } | null>(null);
  const hlsSource = muxLive?.playbackUrl || muxLive?.playbackId || '';
  const [hlsFailed, setHlsFailed] = useState(false);
  // The CDN (Bunny) program is WARMED on its own hidden <video> while the viewer keeps the direct
  // feed. Only once that HLS video is really playing do we switch over and drop the direct feed —
  // switching on the doc flag alone left viewers on a black screen while the first segments loaded
  // (or forever, when the CDN wasn't serving yet). If HLS stalls, the direct feed comes back.
  const hlsWanted = !isGuest && !hlsFailed && !!hlsSource && (muxLive?.state === 'live' || muxLive?.state === 'reconnecting');
  const [hlsPlaying, setHlsPlaying] = useState(false);
  const onMux = hlsWanted && hlsPlaying;
  const hlsVideoRef = useRef<HTMLVideoElement>(null);
  const onMuxRef = useRef(false); onMuxRef.current = onMux;
  // A failed HLS attempt falls back to direct, then tries the CDN again shortly after.
  useEffect(() => {
    if (!hlsFailed) return;
    const t = setTimeout(() => setHlsFailed(false), 20_000);
    return () => clearTimeout(t);
  }, [hlsFailed]);
  usePresence(streamLive ? `live_${streamId}` : null);   // the host counts Mux viewers from presence

  // 'stage' topology: normally a recv-only viewer, but once the host brings me on I re-key as a
  // 'participant' and publish my cam/mic (this is a guest coming on stage). The host's stream is
  // still the main video for everyone; guests render as tiles.
  const rtc = useRtcSession(onMux ? null : {
    sessionId: streamId,
    topology: 'stage',
    role: isGuest ? 'participant' : 'viewer',
    media: isGuest ? { audio: true, video: { facingMode: 'user' } } : { audio: false, video: false },
    displayName: auth.currentUser?.displayName || 'Guest',
  });

  // ── Guest share: screen / screen + cut-out me (composer) and shared sound (mixer) ─────────────
  const guestCompRef = useRef<LiveComposer | null>(null);
  const guestRawCamRef = useRef<MediaStreamTrack | null>(null);
  const [guestShare, setGuestShare] = useState<'camera' | 'screen-pip' | 'screen-mask'>('camera');
  const [guestShareBusy, setGuestShareBusy] = useState(false);
  const [guestMenu, setGuestMenu] = useState<null | 'share' | 'sound'>(null);
  const guestMixerRef = useRef<LiveAudioMixer | null>(null);
  const guestRawMicRef = useRef<MediaStreamTrack | null>(null);
  const [guestMix, setGuestMix] = useState<MixSourceState[]>([]);
  const [guestMicOn, setGuestMicOn] = useState(true);
  const canScreenShare = typeof navigator !== 'undefined' && typeof (navigator.mediaDevices as any)?.getDisplayMedia === 'function';

  const ensureGuestMixer = async (): Promise<LiveAudioMixer> => {
    if (guestMixerRef.current) return guestMixerRef.current;
    const mic = rtc.localStream?.getAudioTracks()[0] || null;
    guestRawMicRef.current = mic;
    const m = new LiveAudioMixer();
    m.onChange = () => setGuestMix(m.state());
    guestMixerRef.current = m;
    m.resume();
    if (mic) { m.setTrack('mic', mic); mic.enabled = guestMicOn; }
    await rtc.publishExternalAudio(m.track);
    // Mute now gates the RAW mic only, so shared sound keeps playing while the guest is muted.
    rtc.setAudio(true);
    setGuestMix(m.state());
    return m;
  };
  const toggleGuestMic = () => {
    if (guestMixerRef.current && guestRawMicRef.current) {
      const on = !guestMicOn; guestRawMicRef.current.enabled = on; setGuestMicOn(on);
    } else { setGuestMicOn(!rtc.audioEnabled); rtc.toggleAudio(); }
  };
  // Device pickers (shared call bar) must go THROUGH the guest's graph when it's engaged: rtc's own
  // switch would replace the published mixer / composer track and silently drop the shared sound
  // or screen. Plain guests just use rtc's hot swap.
  const pickGuestMic = async (deviceId: string) => {
    const m = guestMixerRef.current;
    if (!m) { rtc.switchAudioDevice(deviceId); return; }
    try {
      const st = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: deviceId }, echoCancellation: true, noiseSuppression: true } });
      const t = st.getAudioTracks()[0];
      if (!t) return;
      t.enabled = guestMicOn;
      guestRawMicRef.current?.stop();
      guestRawMicRef.current = t;
      m.setTrack('mic', t);
    } catch (e) { console.warn('[guest] mic switch failed', e); }
  };
  const pickGuestCamera = async (deviceId: string) => {
    const comp = guestCompRef.current;
    if (!comp) { rtc.switchVideoDevice(deviceId); return; }
    try {
      const st = await rtc.cameraStreamForDevice(deviceId);
      const t = st.getVideoTracks()[0];
      if (!t) return;
      await comp.adoptFrontTrack(t.clone());
      guestRawCamRef.current?.stop();
      guestRawCamRef.current = t;
    } catch (e) { console.warn('[guest] camera switch failed', e); }
  };
  const setGuestShareMode = async (mode: 'camera' | 'screen-pip' | 'screen-mask') => {
    if (guestShareBusy || mode === guestShare) { setGuestMenu(null); return; }
    setGuestShareBusy(true);
    try {
      if (mode === 'camera') {
        guestMixerRef.current?.remove('screen');
        // Back to the raw camera — rtc kept it alive under the canvas (publishExternalVideo keepOld).
        const raw = guestRawCamRef.current;
        if (raw && raw.readyState === 'live') await rtc.publishExternalVideo(raw);
        guestCompRef.current?.dispose(); guestCompRef.current = null;
      } else {
        let comp = guestCompRef.current;
        if (!comp) {
          const cam = rtc.localStream?.getVideoTracks()[0] || null;
          comp = new LiveComposer(() => { setGuestShareMode('camera'); });
          // A CLONE feeds the composer, so tearing it down later never stops the real camera.
          if (cam) { guestRawCamRef.current = cam; await comp.adoptFrontTrack(cam.clone()); }
          guestCompRef.current = comp;
          await comp.setMode(mode);
          await rtc.publishExternalVideo(comp.getStream().getVideoTracks()[0]);
        } else {
          await comp.setMode(mode);
        }
        const a = comp.getScreenAudioTrack();
        if (a) (await ensureGuestMixer()).setTrack('screen', a);
      }
      setGuestShare(mode);
    } catch (e: any) {
      alert(e?.message || 'Could not start sharing on this device.');
      const raw = guestRawCamRef.current;
      if (raw && raw.readyState === 'live') rtc.publishExternalVideo(raw).catch(() => {});
      guestCompRef.current?.dispose(); guestCompRef.current = null;
      setGuestShare('camera');
    } finally { setGuestShareBusy(false); setGuestMenu(null); }
  };
  // Leaving the stage (or the host removing me) tears the guest's share graph down.
  useEffect(() => {
    if (isGuest) return;
    guestCompRef.current?.dispose(); guestCompRef.current = null;
    guestMixerRef.current?.dispose(); guestMixerRef.current = null;
    guestRawMicRef.current = null; guestRawCamRef.current = null;
    setGuestShare('camera'); setGuestMix([]); setGuestMenu(null); setGuestMicOn(true);
  }, [isGuest]);
  useEffect(() => () => { guestCompRef.current?.dispose(); guestMixerRef.current?.dispose(); }, []);

  const requestToJoin = async () => {
    if (!myUid) { alert('Sign in to join the stream.'); return; }
    setRequested(true);
    await updateDoc(doc(db, 'streams', streamId), {
      guestRequests: arrayUnion({ uid: myUid, name: auth.currentUser?.displayName || 'Guest', photo: auth.currentUser?.photoURL || '' }),
    }).catch(() => {});
  };
  const leaveStage = async () => {
    const me = guests.find(g => g.uid === myUid);
    if (me) await updateDoc(doc(db, 'streams', streamId), { guests: arrayRemove(me) }).catch(() => {});
    setRequested(false);
  };
  // Other guests on stage (not me) → tiles.
  const guestPeers = rtc.remotePeers.filter(p => p.role === 'participant');

  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [chatMsgs]);

  // Stream metadata (title / live / counts) still lives on the streams doc.
  useEffect(() => {
    return onSnapshot(doc(db, 'streams', streamId), snap => {
      const data = snap.data();
      if (data) {
        setViewerCount(data.viewerCount ?? 0);
        setLikeCount(data.likeCount ?? 0);
        setStreamLive(data.isLive !== false);
        setAuraOn(data.auraOn === true);
        setGuests(Array.isArray(data.guests) ? data.guests : []);
        setOwnerUid(typeof data.ownerUid === 'string' ? data.ownerUid : null);
        const ml = data.muxLive && typeof data.muxLive === 'object' ? data.muxLive : null;
        setMuxLive(ml ? {
          playbackId: typeof ml.playbackId === 'string' && ml.playbackId ? ml.playbackId : undefined,
          // Only our Bunny live paths (the relay writes this; never let a doc point viewers elsewhere).
          playbackUrl: typeof ml.playbackUrl === 'string' && /^https:\/\/[a-z0-9-]+\.b-cdn\.net\/live\/[A-Za-z0-9_-]+\/src\/index\.m3u8$/.test(ml.playbackUrl) ? ml.playbackUrl : undefined,
          state: ml.state,
        } : null);
      }
    });
  }, [streamId]);

  // Count this view once (broadcaster mirrors live count from rtc participants).
  useEffect(() => {
    updateDoc(doc(db, 'streams', streamId), { totalViews: increment(1) }).catch(() => {});
  }, [streamId]);

  // Attach the HOST's stream as the main video — identified by role, not "first" (with guests on
  // stage there are multiple publishers; the first could be a guest). Falls back to any stream.
  // Mux program → the same <video> (lenses, emotes and taps stay bound to it).
  useEffect(() => {
    const v = hlsVideoRef.current;
    if (!hlsWanted || !v || !hlsSource) return;
    v.muted = true;                                   // warm-up is silent; sound follows the switch
    let stallTimer: ReturnType<typeof setTimeout> | null = null;
    const clearStall = () => { if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; } };
    const onPlaying = () => { clearStall(); setHlsPlaying(true); setConnected(true); setConnecting(false); };
    // A stall longer than this hands the viewer back to the direct feed while HLS keeps trying.
    // ('stalled' can fire while playback carries on — iOS native HLS does this — so only fall back if the
    // video has genuinely stopped, and any forward progress cancels the countdown.)
    const onWaiting = () => {
      clearStall();
      stallTimer = setTimeout(() => { if (v.paused || v.readyState < 3) setHlsPlaying(false); }, 8000);
    };
    let lastT = -1;
    const onProgress = () => { if (v.currentTime !== lastT) { lastT = v.currentTime; clearStall(); if (!v.paused) setHlsPlaying(true); } };
    v.addEventListener('playing', onPlaying);
    v.addEventListener('waiting', onWaiting);
    v.addEventListener('stalled', onWaiting);
    v.addEventListener('timeupdate', onProgress);
    const detach = attachLiveHls(v, hlsSource, () => { setHlsPlaying(false); setHlsFailed(true); });
    return () => {
      clearStall();
      v.removeEventListener('playing', onPlaying);
      v.removeEventListener('waiting', onWaiting);
      v.removeEventListener('stalled', onWaiting);
      v.removeEventListener('timeupdate', onProgress);
      detach();
      setHlsPlaying(false);
    };
  }, [hlsWanted, hlsSource]);
  // On the switch, the CDN video takes over the sound (muted if the browser blocks autoplay audio).
  useEffect(() => {
    const v = hlsVideoRef.current;
    if (!v) return;
    if (!onMux) { v.muted = true; return; }
    // The direct feed is gone once we're on the CDN — drop its dead stream so nothing tries to replay it.
    if (videoRef.current && videoRef.current.srcObject) { videoRef.current.pause(); videoRef.current.srcObject = null; }
    if (muted || needsUnmute) { v.muted = true; return; }
    v.muted = false;
    v.play().catch(() => { v.muted = true; v.play().catch(() => {}); setNeedsUnmute(true); });
  }, [onMux]); // eslint-disable-line react-hooks/exhaustive-deps

  const startPlayback = useCallback((v: HTMLVideoElement | null) => {
    if (!v) return;
    v.play().catch(err => {
      if (err?.name !== 'NotAllowedError') return;     // only an autoplay block means "tap to unmute"
      v.muted = true;
      v.play().then(() => setNeedsUnmute(true)).catch(() => setNeedsUnmute(true));
    });
  }, []);

  useEffect(() => {
    if (onMux) return;
    const host = rtc.remotePeers.find(p => p.role === 'host');
    const main = host?.stream || rtc.remotePeers[0]?.stream;
    if (videoRef.current && main) {
      if (videoRef.current.srcObject !== main) {
        videoRef.current.srcObject = main;
        startPlayback(videoRef.current);
      }
      setConnected(true);
      setConnecting(false);
    }
  }, [rtc.remotePeers, onMux, startPlayback]);

  // Phones pause <video> when the app is backgrounded / screen locks — resume on return, and kick
  // playback again if the decoder stalls on a live MediaStream (iOS sometimes freezes on track swap).
  useEffect(() => {
    const vids = [videoRef.current, hlsVideoRef.current].filter(Boolean) as HTMLVideoElement[];
    const hasSrc = (v: HTMLVideoElement) => !!(v.srcObject || v.src || v.currentSrc);
    // Only resume the feed the viewer is actually watching (the hidden one is managed by its own path).
    const visible = (v: HTMLVideoElement) => (v === hlsVideoRef.current) === onMuxRef.current;
    const onVis = () => { if (document.visibilityState === 'visible') vids.forEach(v => { if (visible(v) && v.paused && hasSrc(v)) startPlayback(v); }); };
    const offs = vids.map(v => {
      const onPause = () => { if (document.visibilityState === 'visible' && visible(v) && hasSrc(v)) setTimeout(() => { if (v.paused && visible(v)) startPlayback(v); }, 300); };
      v.addEventListener('pause', onPause);
      return () => v.removeEventListener('pause', onPause);
    });
    document.addEventListener('visibilitychange', onVis);
    return () => { document.removeEventListener('visibilitychange', onVis); offs.forEach(f => f()); };
  }, [startPlayback]);

  // Stop the spinner after a grace period even if nothing connects.
  useEffect(() => {
    const t = setTimeout(() => setConnecting(false), 12000);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (needsUnmute) return;                                            // the browser holds it muted until a tap
    if (videoRef.current) videoRef.current.muted = muted || onMux;      // only the visible feed plays sound
    if (hlsVideoRef.current) hlsVideoRef.current.muted = muted || !onMux;
  }, [muted, needsUnmute, onMux]);
  const unmuteNow = () => {
    const v = onMux ? hlsVideoRef.current : videoRef.current;
    setNeedsUnmute(false); setMuted(false);
    if (v) { v.muted = false; v.play().catch(() => { v.muted = true; setNeedsUnmute(true); }); }
  };

  const addReaction = (emoji: string) => {
    const r: Reaction = { id: uid4(), emoji, x: 10 + Math.random() * 70 };
    setReactions(prev => [...prev, r]);
    sendChat(streamId, emoji).catch(() => null);
    setTimeout(() => setReactions(prev => prev.filter(x => x.id !== r.id)), 2500);
  };

  const toggleLike = async () => {
    setLiked(l => !l);
    await updateDoc(doc(db, 'streams', streamId), { likeCount: increment(liked ? -1 : 1) }).catch(() => {});
    if (!liked) { const h = emoteById('core.heart'); if (h) emoteLayerRef.current?.send(h, 3); }
  };
  const submitChat = () => {
    const locked = parseEmoteText(chatInput, c => emoteByCode(c, channelEmotes)).find(x => x.t === 'emote' && !canUseEmote(x.e, emoteAccess));
    const block = locked && locked.t === 'emote'
      ? `:${locked.code}: is for ${ACCESS_LABEL[locked.e.access ?? 'everyone'].toLowerCase()} of this channel.`
      : emoteOnlyBlock(chatInput, emoteSettings, channelEmotes);
    setChatBlock(block);
    if (block) return;
    const text = chatInput;
    setChatInput(''); setChatCaret(0);
    sendChat(streamId, text).then(err => { if (err) { setChatBlock(err); setChatInput(t => t || text); } });
  };
  const insertEmote = (code: string) => {
    const el = chatInputRef.current, caret = el?.selectionStart ?? chatInput.length;
    const pre = chatInput.slice(0, caret), needsSpace = pre && !/\s$/.test(pre);
    const r = completeEmote(chatInput.slice(0, caret) + (needsSpace ? ' ' : '') + chatInput.slice(caret), caret + (needsSpace ? 1 : 0), code);
    setChatInput(r.text); setChatCaret(r.caret);
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(r.caret, r.caret); });
  };

  const { poll, counts, myVote } = usePoll(streamId);

  const onVideoTap = (e: React.PointerEvent<HTMLVideoElement>) => {
    if (needsUnmute) unmuteNow();                                       // first tap also unmutes (orb taps still count)
    if (!auraOn || !streamLive) return;
    const now = Date.now();
    if (now - lastOrbTapRef.current < 180) return;           // thumbs are fast; the host is rate-limited too
    const pt = tapToFrame(e, e.currentTarget, false, 'cover');
    if (!pt) return;
    lastOrbTapRef.current = now;
    sendOrbTap(streamId, +pt.x.toFixed(4), +pt.y.toFixed(4)).catch(() => {});
    const id = now, x = e.clientX, y = e.clientY;
    setRipples(r => [...r.slice(-5), { id, x, y }]);          // instant local feedback while the host decides
    setTimeout(() => setRipples(r => r.filter(q => q.id !== id)), 500);
  };

  return (
    <div className="fixed inset-0 bg-black z-[200] flex flex-col overflow-hidden" style={{ height: '100dvh' }}>
      {/* Video */}
      {/* CDN (Bunny) program — warmed underneath, shown once it is actually playing */}
      <video
        ref={hlsVideoRef}
        autoPlay
        playsInline
        muted
        onPointerUp={onVideoTap}
        className={`absolute inset-0 w-full h-full object-cover ${onMux ? '' : 'opacity-0 pointer-events-none'}`}
      />
      <video
        ref={videoRef}
        autoPlay
        playsInline
        onLoadedMetadata={e => startPlayback(e.currentTarget)}
        onPointerUp={onVideoTap}
        className={`absolute inset-0 w-full h-full object-cover ${onMux ? 'opacity-0 pointer-events-none' : ''}`}
      />
      <LensVideoOverlay videoRef={onMux ? hlsVideoRef : videoRef} lens={lensId} fit="cover" onStatus={setLensStatus} />
      {needsUnmute && (
        <button type="button" onClick={unmuteNow}
          className="absolute left-1/2 -translate-x-1/2 z-[30] px-4 py-2 rounded-full bg-white text-black text-[12px] font-black uppercase tracking-widest shadow-lg"
          style={{ top: 'calc(max(env(safe-area-inset-top), 12px) + 64px)' }}>
          🔇 Tap to unmute
        </button>
      )}
      {ripples.map(r => (
        <motion.div key={r.id} initial={{ scale: 0.3, opacity: 0.9 }} animate={{ scale: 1.6, opacity: 0 }} transition={{ duration: 0.5 }}
          className="absolute w-14 h-14 -ml-7 -mt-7 rounded-full border-2 border-white/80 pointer-events-none z-10"
          style={{ left: r.x, top: r.y }} />
      ))}
      {auraOn && streamLive && (
        <div className="absolute left-1/2 -translate-x-1/2 z-10 pointer-events-none px-3 py-1.5 rounded-full bg-black/55 backdrop-blur text-[10px] font-black uppercase tracking-widest text-white/90"
          style={{ top: 'calc(max(env(safe-area-inset-top), 12px) + 104px)' }}>
          🔮 Tap the floating orbs to collect them
        </div>
      )}

      {/* Active poll — tap an option to vote, watch the bars race live */}
      <div className="absolute left-3 right-3 max-w-sm mx-auto z-10 pointer-events-none"
        style={{ top: 'calc(max(env(safe-area-inset-top), 12px) + 60px)' }}>
        <AnimatePresence>
          {poll && (
            <LivePollCard key={poll.id} poll={poll} counts={counts} myVote={myVote}
              onVote={i => castVote(streamId, poll.id, i).catch(() => {})} />
          )}
        </AnimatePresence>
      </div>

      {/* Connecting / ended overlay */}
      <AnimatePresence>
        {(connecting || !streamLive) && (
          <motion.div
            initial={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center gap-4 px-8"
          >
            <div className="w-16 h-16 rounded-full bg-red-500/20 border-2 border-red-500/40 flex items-center justify-center">
              <Radio size={28} className={`text-red-400 ${streamLive ? 'animate-pulse' : ''}`} />
            </div>
            <p className="text-white font-bold text-center">
              {streamLive ? 'Connecting to stream…' : 'This stream has ended'}
            </p>
            <p className="text-white/40 text-sm text-center">
              {streamLive ? `${ownerName || 'Creator'} is live` : 'Check their Reello page for the replay'}
            </p>
            {!streamLive && (
              <button onClick={onClose} className="mt-2 px-6 py-3 bg-white/10 rounded-2xl text-white font-bold text-sm">Close</button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top gradient */}
      <div className="absolute top-0 left-0 right-0 h-40 bg-gradient-to-b from-black/70 to-transparent pointer-events-none" />

      {/* Top bar */}
      <div className="absolute top-0 left-0 right-0 flex items-center justify-between px-3 pt-safe z-10">
        <button onClick={onClose}
          className="w-9 h-9 rounded-full bg-black/60 backdrop-blur flex items-center justify-center">
          <ArrowLeft size={18} className="text-white" />
        </button>
        <div className="flex items-center gap-2">
          {/* Verified-live badge: red only while the broadcaster is actually live */}
          <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full ${streamLive ? 'bg-red-500 shadow-[0_4px_16px_rgba(239,68,68,0.5)]' : 'bg-white/15'}`}>
            <span className={`w-1.5 h-1.5 rounded-full bg-white ${streamLive ? 'animate-pulse' : ''}`} />
            <span className="text-[10px] font-black uppercase tracking-widest text-white">{streamLive ? 'Live' : 'Ended'}</span>
          </div>
          <div className="flex items-center gap-1 px-2.5 py-1.5 bg-black/60 backdrop-blur rounded-full">
            <Eye size={11} className="text-white/60" />
            <span className="text-[11px] font-bold text-white/80">{viewerCount}</span>
          </div>
        </div>
        <button onClick={() => { if (needsUnmute) unmuteNow(); else setMuted(m => !m); }}
          className="w-9 h-9 rounded-full bg-black/60 backdrop-blur flex items-center justify-center">
          {muted ? <VolumeX size={16} className="text-red-400" /> : <Volume2 size={16} className="text-white" />}
        </button>
      </div>

      {/* Guests on stage — the host + other guests' live tiles (mine is published, not shown here) */}
      {guestPeers.length > 0 && (
        <div className="absolute left-3 right-3 flex gap-2 overflow-x-auto z-10" style={{ top: 'calc(max(env(safe-area-inset-top), 12px) + 52px)' }}>
          {guestPeers.map(p => <PeerTile key={p.peerId} stream={p.stream} name={p.name} />)}
        </div>
      )}

      {/* Join-the-stream control: request → (host approves) → on stage with mic/cam + leave. */}
      {streamLive && (
        <div className="absolute left-1/2 -translate-x-1/2 z-20 flex items-center gap-2" style={{ bottom: 'calc(env(safe-area-inset-bottom) + 96px)' }}>
          {isGuest ? (
            <div className="flex flex-col items-center gap-2">
              <span className="px-3 py-1.5 rounded-full bg-red-500 text-white text-[9px] font-black uppercase tracking-widest flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" /> You're on stage</span>
              {/* Same call bar as meetings + Shuffle (components/call/CallControls); Share + Sound are
                  Reello's own, and mute / device picks go through the guest's mixer + composer. */}
              <CallControlBar overlay rtc={rtc} onEnd={leaveStage} endLabel="Leave stage" screenShare={false} desktopAudio={false}
                mic={{ on: guestMixerRef.current ? guestMicOn : rtc.audioEnabled, toggle: toggleGuestMic }}
                onPickMic={pickGuestMic} onPickCamera={pickGuestCamera}
                extra={<>
                  {canScreenShare && (
                    <button onClick={() => setGuestMenu(m => m === 'share' ? null : 'share')} aria-label="Share screen"
                      className={`p-3.5 rounded-full transition-all hover:scale-105 ${guestShare !== 'camera' ? 'bg-small-orange text-white' : 'bg-white/10 text-white/60 hover:bg-white/20'}`}><Monitor size={20} /></button>
                  )}
                  <button onClick={() => setGuestMenu(m => m === 'sound' ? null : 'sound')} aria-label="Sound"
                    className={`p-3.5 rounded-full transition-all hover:scale-105 ${guestMix.some(x => x.active && x.id !== 'mic') ? 'bg-small-orange text-white' : 'bg-white/10 text-white/60 hover:bg-white/20'}`}><Music2 size={20} /></button>
                </>} />
            </div>
          ) : requested ? (
            <span className="px-4 py-2 rounded-full bg-black/60 backdrop-blur text-white/70 text-[9px] font-black uppercase tracking-widest">Requested — waiting for host…</span>
          ) : (
            <button onClick={requestToJoin} className="flex items-center gap-2 px-4 py-2 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur text-white text-[9px] font-black uppercase tracking-widest transition-all">
              <Users size={14} /> Ask to join
            </button>
          )}
        </div>
      )}

      {isGuest && guestMenu === 'share' && (
        <div className="absolute left-1/2 -translate-x-1/2 z-30 w-[min(92vw,340px)] rounded-2xl bg-zinc-950/95 border border-white/10 p-2 space-y-1"
          style={{ bottom: 'calc(env(safe-area-inset-bottom) + 204px)' }}>
          {([
            { id: 'camera', label: 'Camera', icon: <Video size={15} /> },
            { id: 'screen-pip', label: 'Screen + camera', icon: <MonitorSmartphone size={15} /> },
            { id: 'screen-mask', label: 'Screen + cut-out me', icon: <Monitor size={15} /> },
          ] as const).map(o => (
            <button key={o.id} disabled={guestShareBusy} onClick={() => setGuestShareMode(o.id)}
              className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[11px] font-bold ${guestShare === o.id ? 'bg-white text-black' : 'text-white hover:bg-white/10'}`}>
              {o.icon} {o.label}
            </button>
          ))}
          <p className="text-[9px] text-white/40 px-2 pt-1">Turn on "Share audio" in the picker to bring the screen's sound too.</p>
        </div>
      )}
      {isGuest && guestMenu === 'sound' && (
        <LiveSoundSheet compact mixer={guestMixerRef.current} state={guestMix} ensureMixer={ensureGuestMixer} onClose={() => setGuestMenu(null)} />
      )}

      {/* Creator info */}
      <div className="absolute left-4" style={{ top: 'calc(max(env(safe-area-inset-top), 12px) + 52px)' }}>
        <div className="bg-black/50 backdrop-blur rounded-xl px-3 py-1.5">
          <p className="text-xs font-black text-white">{ownerName || 'Live Stream'}</p>
          {title && <p className="text-[9px] text-white/50">{title}</p>}
        </div>
      </div>

      {/* Reello Live emotes: the audience's emotes, chorus evolutions, Crowd Light (drawn on this device) */}
      <LiveEmoteLayer ref={emoteLayerRef} streamId={streamLive ? streamId : null} role="viewer" audience={viewerCount} onSettings={setEmoteSettings} className="z-[5]" />

      {/* Floating reactions */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <AnimatePresence>
          {reactions.map(r => (
            <motion.div
              key={r.id}
              initial={{ y: 0, opacity: 1, scale: 0.8 }}
              animate={{ y: -280, opacity: 0, scale: 1.5 }}
              exit={{}}
              transition={{ duration: 2.2, ease: 'easeOut' }}
              className="absolute bottom-32 text-3xl"
              style={{ left: `${r.x}%` }}
            >
              {r.emoji}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {/* Slide-up chat */}
      <AnimatePresence>
        {showChat && (
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 400 }}
            className="absolute inset-x-0 bottom-0 bg-black/85 backdrop-blur-xl rounded-t-3xl flex flex-col"
            style={{ maxHeight: '55dvh' }}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
              <div className="flex items-center gap-2">
                <MessageCircle size={14} className="text-orange-400" />
                <p className="text-sm font-black text-white">Live Chat</p>
              </div>
              <button onClick={() => setShowChat(false)} className="text-white/40"><ChevronDown size={20} /></button>
            </div>
            <div className="flex-1 overflow-y-auto px-4 py-2 space-y-1.5 min-h-0">
              {chatMsgs.map(m => (
                <div key={m.id} className="flex items-start gap-2">
                  <span className="text-[10px] font-black text-orange-400 shrink-0 mt-0.5">{(m.user || 'Viewer').split(' ')[0]}</span>
                  <span className="text-[11px] text-white/80 leading-relaxed"><EmoteChatText text={m.text} channelEmotes={channelEmotes} size={20} /></span>
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>
            <div className="px-4 pt-1"><EmoteSuggest text={chatInput} caret={chatCaret} channelEmotes={channelEmotes} onPick={e => insertEmote(e.code)} /></div>
            {(chatBlock || emoteSettings.emoteOnly) && <p className="px-5 pt-1 text-[10px] text-amber-300/90">{chatBlock || 'Emote-only chat is on.'}</p>}
            <div className="flex items-center gap-2 px-4 py-3 border-t border-white/10 pb-safe">
              <button type="button" onClick={() => setPicker('insert')} aria-label="Add an emote"
                className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center shrink-0">
                <Smile size={16} className="text-white" />
              </button>
              <input
                ref={chatInputRef}
                value={chatInput}
                onChange={e => { setChatInput(e.target.value); setChatCaret(e.target.selectionStart ?? e.target.value.length); setChatBlock(null); }}
                onSelect={e => setChatCaret((e.target as HTMLInputElement).selectionStart ?? 0)}
                onKeyDown={e => { if (e.key === 'Enter') submitChat(); }}
                placeholder={emoteSettings.emoteOnly ? 'Emotes only — try :fire:' : 'Say something…  :fire: for emotes'}
                className="flex-1 bg-white/10 border border-white/15 rounded-full px-4 py-2.5 text-sm text-white placeholder-white/30 focus:outline-none"
              />
              <button onClick={submitChat}
                className="w-9 h-9 rounded-full bg-orange-500 flex items-center justify-center">
                <Send size={14} className="text-white" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bottom gradient */}
      <div className="absolute bottom-0 left-0 right-0 h-48 bg-gradient-to-t from-black/80 to-transparent pointer-events-none" />

      {/* Bottom controls */}
      <div className="absolute bottom-0 left-0 right-0 flex flex-col gap-3 px-5 pb-safe pt-4">
        {/* Quick emotes — tap to send, hold to keep sending; everyone watching sees them fly */}
        {!showChat && streamLive && (
          <EmoteTray access={emoteAccess} onSend={(e, n) => emoteLayerRef.current?.send(e, n)} onOpenPicker={() => setPicker('send')} pinned={channelEmotes.slice(0, 2)} />
        )}
        {lensOpen && (
          <div className="rounded-2xl bg-black/70 backdrop-blur-xl border border-white/10 p-2.5">
            <LensPicker compact value={lensId} onChange={setLensId} status={lensStatus} />
          </div>
        )}
        {/* Action bar */}
        <div className="flex items-center gap-3">
          <button
            onClick={() => setShowChat(s => !s)}
            className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-full border font-bold text-sm transition-all ${showChat ? 'bg-orange-500 border-orange-500 text-white' : 'bg-black/60 backdrop-blur border-white/20 text-white'}`}
          >
            <MessageCircle size={16} />
            Chat
            {chatMsgs.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-white/20 text-[10px]">{chatMsgs.length}</span>
            )}
          </button>
          <button onClick={() => setLensOpen(o => !o)} aria-label="Lenses"
            className={`w-12 h-12 rounded-full border flex items-center justify-center transition-all ${lensId !== 'none' ? 'bg-orange-500 border-orange-500' : 'bg-black/60 backdrop-blur border-white/20'}`}>
            <Sparkles size={20} className="text-white" />
          </button>
          <button onClick={toggleLike}
            className={`w-12 h-12 rounded-full border flex items-center justify-center transition-all ${liked ? 'bg-red-500 border-red-500' : 'bg-black/60 backdrop-blur border-white/20'}`}>
            <Heart size={20} className={`${liked ? 'text-white fill-white' : 'text-white'}`} />
          </button>
          <button
            className="w-12 h-12 rounded-full bg-black/60 backdrop-blur border border-white/20 flex items-center justify-center"
            onClick={() => navigator.share?.({ title: title, url: window.location.href }).catch(() => {})}
          >
            <Share2 size={20} className="text-white" />
          </button>
        </div>
      </div>
      {picker && (
        <div className="absolute inset-0 z-[70]" onClick={() => setPicker(null)}>
          <EmotePicker mode={picker} access={emoteAccess} channelEmotes={channelEmotes} channelName={ownerName} hiddenPacks={emoteSettings.hiddenPacks}
            onClose={() => setPicker(null)}
            onPick={e => { if (picker === 'insert') { insertEmote(e.code); setPicker(null); } else emoteLayerRef.current?.send(e, 1); }} />
        </div>
      )}
      <LiveDocDock sessionKey={streamId} canPresent={false} hostName={ownerName || 'Host'} />
    </div>
  );
}

// ─── Mobile-optimized entry button for LiveHubView ────────────────────────────

export function MobileGoLiveButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-2 px-5 py-3 bg-red-500 hover:bg-red-400 active:scale-95 transition-all rounded-2xl font-black text-white text-sm shadow-[0_8px_24px_rgba(239,68,68,0.4)]"
    >
      <Radio size={16} className="animate-pulse" />
      Go Live
      <span className="px-1.5 py-0.5 bg-white/20 rounded-full text-[9px]">Mobile</span>
    </button>
  );
}
