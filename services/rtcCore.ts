/**
 * rtcCore — the single real-time media backbone for the whole platform.
 *
 * ONE engine powers every real-time feature, differing only by topology:
 *   • 'broadcast' — one host publishes, many viewers subscribe (live streaming).
 *   • 'mesh'      — every participant sends+receives (1:1 calls, group calls,
 *                   video rooms, talk rooms). Good up to ~6–8 peers; an SFU
 *                   ('sfu' topology) can be added later for larger rooms.
 *
 * It owns the genuinely hard, easy-to-get-wrong parts so no feature reinvents
 * them again:
 *   - media capture (camera / mic / screen), device switch, mute/cam toggle,
 *     hot track replacement (camera flip / screen share without dropping peers)
 *   - a Map of RTCPeerConnections keyed by peer id
 *   - Firestore signaling over a generic session model
 *   - PERFECT NEGOTIATION (MDN pattern) so simultaneous offers (glare) and
 *     mid-call renegotiation (adding screen share) never wedge a connection
 *   - presence (who's in the session) and clean teardown
 *
 * Signaling model (works for mesh AND broadcast):
 *   rtc_sessions/{sessionId}
 *     participants/{peerId}              { role, name, joinedAt }
 *     signals/{fromId}__{toId}           { description }          (directed edge)
 *       candidates/{auto}                ICE candidate
 *
 * Each peer listens to the inbound edge addressed to it ({other}__{self}) and
 * writes to its outbound edge ({self}__{other}).
 */

import { db, auth } from './backendService';
import {
  doc, collection, setDoc, updateDoc, addDoc, deleteDoc, onSnapshot,
  serverTimestamp, getDocs,
} from 'firebase/firestore';
import { getIceServers, resolveIceServers } from './iceConfig';
import { broadcastFps, fpsBitrateFactor, STREAM_HEIGHT, STREAM_WIDTH } from './streamFps';

export type RtcTopology =
  | 'mesh'       // everyone publishes + subscribes (video rooms, group calls)
  | 'broadcast'  // one host publishes, many viewers subscribe (live streaming)
  | 'stage'      // speakers publish, listeners subscribe (Clubhouse / X Spaces)
  | 'collect';   // many participants publish UP to one host only (multicam contribution:
                 // Sports Director phone cameras → the director). No participant↔participant
                 // links, so a phone on cellular uploads one stream, not one per camera.
export type RtcRole = 'host' | 'viewer' | 'participant' | 'watcher';

export const DEFAULT_ICE: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
];

export interface RtcMediaConfig {
  /** Constraints, not just on/off — the streamer passes HQ_AUDIO here to get a
   *  full-fidelity 48k stereo mic with the voice-DSP chain off. */
  audio?: boolean | MediaTrackConstraints;
  video?: boolean | MediaTrackConstraints;
}

export interface RtcSessionConfig {
  sessionId: string;
  /** Stable id for this peer (defaults to auth uid, else a random id). */
  selfId?: string;
  topology: RtcTopology;
  role: RtcRole;
  media?: RtcMediaConfig;
  /** Publish this stream instead of capturing getUserMedia (e.g. a mixed master). */
  localStream?: MediaStream;
  displayName?: string;
  iceServers?: RTCIceServer[];
  /** Firestore root collection (default 'rtc_sessions'). */
  collectionName?: string;
  /** OPT-IN robustness for rejoin-heavy rooms (Live Talk). When on:
   *   - each join gets a fresh `nonce` written to the participant doc and stamped on every signal
   *     + ICE candidate; signals from another join of either side are ignored (no stale-SDP replay)
   *   - a peer whose nonce changes (they rejoined) is torn down and re-created
   *   - participants heartbeat `lastSeen`; a peer silent for staleAfterMs is dropped
   *  Off by default because it adds participant/signal fields that stricter rule sets (meeting_rtc)
   *  don't allow. */
  liveness?: boolean | { heartbeatMs?: number; staleAfterMs?: number };
  /** Outbound Opus max bitrate (bps). Default: 256k for broadcast/collect (HQ music),
   *  48k for mesh/stage (voice). */
  audioBitrate?: number;
}

export interface RtcParticipant {
  id: string;
  role: RtcRole;
  name?: string;
}

export interface RtcDataMessage { type: string; payload?: any }

export interface RtcEvents {
  onLocalStream?: (stream: MediaStream | null) => void;
  /** The screen-share stream (for showing your own desktop feed locally). */
  onScreenStream?: (stream: MediaStream | null) => void;
  onRemoteStream?: (peerId: string, stream: MediaStream) => void;
  onPeerLeft?: (peerId: string) => void;
  onParticipants?: (participants: RtcParticipant[]) => void;
  onPeerState?: (peerId: string, state: RTCPeerConnectionState) => void;
  /** Low-latency data-channel message from a peer (reactions, polls, synced
   *  playback, cursors, whiteboard strokes, game state, …). */
  onData?: (peerId: string, msg: RtcDataMessage) => void;
  /** Fatal-ish: media capture failed / could not join. */
  onError?: (err: Error) => void;
  /** Transient negotiation/signaling hiccup (glare, stale SDP). The session self-heals; surface
   *  as "reconnecting" at most — never treat it like a mic failure. */
  onSignalWarning?: (peerId: string, err: Error) => void;
}

const edgeId = (from: string, to: string) => `${from}__${to}`;

interface Peer {
  pc: RTCPeerConnection;
  makingOffer: boolean;
  polite: boolean;
  ignoreOffer: boolean;
  dc: RTCDataChannel | null;
  unsubs: Array<() => void>;
  /** The remote peer's join nonce this connection belongs to (liveness mode). */
  remoteNonce?: string;
  initiator: boolean;
  restartTimer?: ReturnType<typeof setTimeout>;
}

/** Strip the liveness stamps before handing a candidate to the browser. */
function cleanCandidate(d: any): RTCIceCandidateInit {
  const { nonce: _n, to: _t, ...rest } = d || {};
  return rest as RTCIceCandidateInit;
}
/** toJSON() can carry undefined fields on some browsers; Firestore rejects undefined. */
const defined = <T extends object>(o: T): T => JSON.parse(JSON.stringify(o));

// ── Camera quality ───────────────────────────────────────────────────────────
// Two things made the stream look like a cheap webcam: (1) we captured with no
// resolution constraints, so browsers hand back ~480p, and (2) WebRTC defaults to
// ~1 Mbps and drops resolution to hold framerate — the classic blocky/soft look.
// We now ask for full-HD capture, tune the device's own image pipeline (continuous
// autofocus / auto-exposure / auto-white-balance for rich, sharp color), hint the
// encoder toward detail, and give the sender real bitrate headroom.
/** Phones/tablets: hardware encoders, thin + flaky uplinks, thermal limits. Everything that
 *  publishes from one gets a lighter profile (720p, H.264 first, adaptive bitrate) so the stream
 *  stays smooth and connected instead of choking the uplink and dropping frames. */
export const IS_MOBILE_DEVICE: boolean = typeof navigator !== 'undefined' && (
  /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '')
  || (navigator.platform === 'MacIntel' && (navigator as any).maxTouchPoints > 1));
// 720p by default on every device; frame rate follows the broadcast setting (services/streamFps).
// Outside a live broadcast (calls, rooms, meetings) the original full-HD profile is unchanged.
function hqVideoBase(): MediaTrackConstraints {
  const fps = broadcastFps();
  if (fps == null) return { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30, max: 60 } };
  // `ideal` only — a hard max could be over-constrained on cameras that only offer 30; the composer
  // and program canvas pace frames to the exact broadcast rate anyway.
  return { width: { ideal: STREAM_WIDTH }, height: { ideal: STREAM_HEIGHT }, frameRate: { ideal: fps } };
}
/** Merge full-HD/framerate targets into the caller's video constraints (facingMode/
 *  deviceId win; HQ fills the rest). `false` stays false. */
export function hqVideo(v: boolean | MediaTrackConstraints | undefined): boolean | MediaTrackConstraints {
  if (v === false) return false;
  if (v === true || v == null) return hqVideoBase();
  return { ...hqVideoBase(), ...v };
}
// High-fidelity MIC capture profile. The browser's default `audio: true` applies the voice-call
// DSP (echo cancellation + noise suppression + auto-gain), which downsamples toward ~16 kHz mono
// and adds the metallic, "compressed/underwater" artifacts. A one-to-many CREATOR broadcast wants
// the raw, full-fidelity signal instead: processing OFF, 48 kHz stereo, 16-bit. IMPORTANT — this is
// OPT-IN per session (the streamer passes it as cfg.media.audio); 2-way CALLS keep the default
// profile with echo cancellation ON, or they'd echo/feed back.
export const HQ_AUDIO: MediaTrackConstraints = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
  channelCount: 2,
  sampleRate: 48000,
  sampleSize: 16,
};
/** Keep the session's audio profile (whatever the caller configured) when switching mic device,
 *  just pinning the chosen deviceId. So a HQ streamer stays HQ, and a call stays on its profile. */
export function withMicDevice(a: boolean | MediaTrackConstraints | undefined, deviceId: string): MediaTrackConstraints {
  const base = (a && typeof a === 'object') ? a : {};
  return { ...base, deviceId: { exact: deviceId } };
}
/** Give the outbound OPUS audio real bitrate + stereo so live viewers hear full-band, not the
 *  ~32 kbps narrowband the WebRTC default settles on. Best-effort; runs once encodings exist. */
export function defaultAudioBitrate(topology: RtcTopology): number {
  return topology === 'broadcast' || topology === 'collect' ? 256_000 : 48_000;
}
function boostAudioSender(pc: RTCPeerConnection, bitrate: number): void {
  const sender = pc.getSenders().find(s => s.track?.kind === 'audio');
  if (!sender) return;
  try {
    const params = sender.getParameters();
    if (params.encodings && params.encodings.length) {
      params.encodings.forEach(e => { e.maxBitrate = bitrate; });
      sender.setParameters(params).catch(() => {});
    }
  } catch { /* encodings not negotiated yet — retried on connect */ }
}

/** Push the capture track to its best: detail content hint + the device's continuous
 *  auto focus/exposure/white-balance, and nudge resolution toward the hardware max. */
/** First capture. One bad piece must not cost the whole session: a busy or blocked mic still gets you a
 *  camera (and the reverse), and a device that rejects the HD targets still opens at its own defaults. */
export async function captureWithFallback(audio: boolean | MediaTrackConstraints, video: boolean | MediaTrackConstraints): Promise<MediaStream> {
  const gum = (c: MediaStreamConstraints) => navigator.mediaDevices.getUserMedia(c);
  try { return await gum({ audio, video }); }
  catch (first: any) {
    console.warn('[rtc] capture failed, retrying with less:', first?.name, first?.message);
    const plainVideo = video && typeof video === 'object' && (video as MediaTrackConstraints).facingMode
      ? { facingMode: (video as MediaTrackConstraints).facingMode }
      : !!video;
    const attempts: MediaStreamConstraints[] = [];
    if (first?.name === 'OverconstrainedError' || first?.name === 'NotReadableError') attempts.push({ audio: !!audio, video: plainVideo });
    if (video && audio) attempts.push({ audio: false, video: plainVideo }, { audio, video: false });
    for (const c of attempts) {
      try { return await gum(c); } catch { /* next */ }
    }
    throw first;
  }
}

/** Open a camera for a hot swap. Phones refuse a second open camera, so if the driver says busy, release
 *  the current one and try again, with short waits while the OS frees the sensor. */
export async function openFreeingCurrent(video: MediaTrackConstraints, current: MediaStreamTrack | undefined): Promise<MediaStream> {
  const gum = () => navigator.mediaDevices.getUserMedia({ audio: false, video });
  try { return await gum(); }
  catch (e: any) {
    if (e?.name !== 'NotReadableError' && e?.name !== 'AbortError') throw e;
    current?.stop();
    for (const wait of [120, 300, 600]) {
      await new Promise(r => setTimeout(r, wait));
      try { return await gum(); } catch { /* still releasing */ }
    }
    return gum();
  }
}

// Tuning runs once per track. Rear phone cameras are the ones that expose focus/exposure/white-balance,
// and on Android an applyConstraints on a live rear track reconfigures the capture session: overlapping
// calls (the swap and the camera rig both tuned the same track) or a resolution change mid-stream could
// stall the sensor, and a switch that awaited it sat on a frozen frame. So: once per track, only the
// modes that aren't already continuous, never resolution (every capture already asks for 1080p when it
// opens), and callers waiting on it are released after a short deadline whatever the driver does.
const TUNE_DEADLINE_MS = 600;
const tunedTracks = new WeakMap<MediaStreamTrack, Promise<void>>();
export function tuneVideoTrack(track?: MediaStreamTrack | null): Promise<void> {
  if (!track || track.kind !== 'video') return Promise.resolve();
  let job = tunedTracks.get(track);
  if (!job) {
    job = applyTuning(track);
    tunedTracks.set(track, job);
  }
  return Promise.race([job, new Promise<void>(r => setTimeout(r, TUNE_DEADLINE_MS))]);
}
async function applyTuning(track: MediaStreamTrack): Promise<void> {
  try { track.contentHint = 'detail'; } catch { /* */ }
  try {
    if (track.readyState !== 'live') return;
    const caps: any = track.getCapabilities?.() ?? {};
    const set: any = track.getSettings?.() ?? {};
    const want = (k: string) => Array.isArray(caps[k]) && caps[k].includes('continuous') && set[k] !== 'continuous';
    const adv: any[] = [];
    for (const k of ['focusMode', 'exposureMode', 'whiteBalanceMode']) if (want(k)) adv.push({ [k]: 'continuous' });
    if (adv.length) await track.applyConstraints({ advanced: adv });
  } catch { /* device doesn't expose advanced controls — capture constraints still apply */ }
}
/** Give the outbound video real bitrate + keep resolution over framerate so the
 *  picture stays sharp instead of collapsing to a soft, blocky 1 Mbps stream. */
function boostVideoSender(pc: RTCPeerConnection, peerCount = 1): void {
  const sender = pc.getSenders().find(s => s.track?.kind === 'video');
  if (!sender) return;
  try {
    const params = sender.getParameters();
    // Phones: 'balanced' lets the encoder trade a little resolution for smooth motion when the
    // uplink dips; 'maintain-resolution' made frames freeze/stutter on cellular. The per-viewer cap
    // shrinks as the direct audience grows, so one phone uplink isn't split N ways at full rate.
    const fps = broadcastFps();
    if (fps == null) {
      // Not a live broadcast: the original call profile.
      (params as any).degradationPreference = 'maintain-resolution';
      if (params.encodings && params.encodings.length) params.encodings.forEach(e => { e.maxBitrate = 3_800_000; (e as any).maxFramerate = 30; });
      sender.setParameters(params).catch(() => {});
      return;
    }
    (params as any).degradationPreference = IS_MOBILE_DEVICE ? 'balanced' : 'maintain-resolution';
    const k = fpsBitrateFactor(fps);
    const cap = IS_MOBILE_DEVICE
      ? Math.round(k * Math.max(500_000, Math.min(1_500_000, Math.floor(3_000_000 / Math.max(1, peerCount)))))
      : Math.round(k * Math.max(1_200_000, Math.min(3_800_000, Math.floor(12_000_000 / Math.max(1, peerCount)))));
    if (params.encodings && params.encodings.length) {
      params.encodings.forEach(e => { e.maxBitrate = cap; (e as any).maxFramerate = fps; });
    }
    sender.setParameters(params).catch(() => {});
  } catch { /* encodings not negotiated yet — retried on connect */ }
}
/** Reorder the transceiver's codec list so the encoder picks VP9 first (much better
 *  quality-per-bit than the VP8 default), then H.264, then VP8. Best-effort — older
 *  browsers lack setCodecPreferences and just keep their default. */
function preferVideoCodecs(pc: RTCPeerConnection): void {
  try {
    const caps = (RTCRtpSender as any).getCapabilities?.('video');
    if (!caps?.codecs) return;
    const rank = (mime: string) => {
      const m = mime.toLowerCase();
      // Phones encode H.264 in hardware; VP9 is usually software there (hot, choppy).
      if (IS_MOBILE_DEVICE) { if (m === 'video/h264') return 0; if (m === 'video/vp8') return 1; if (m === 'video/vp9') return 2; }
      if (m === 'video/vp9') return 0;
      if (m === 'video/h264') return 1;
      if (m === 'video/vp8') return 2;
      if (m === 'video/av1') return 3; // usually SW-encoded → costly; keep available but low
      return 4;
    };
    const ordered = [...caps.codecs].sort((a: any, b: any) => rank(a.mimeType) - rank(b.mimeType));
    pc.getTransceivers().forEach(t => {
      const kind = t.sender?.track?.kind || (t as any).receiver?.track?.kind;
      if (kind === 'video' && typeof (t as any).setCodecPreferences === 'function') {
        try { (t as any).setCodecPreferences(ordered); } catch { /* mixed m-line — skip */ }
      }
    });
  } catch { /* setCodecPreferences unsupported */ }
}

export class RtcSession {
  readonly selfId: string;
  private cfg: Required<Pick<RtcSessionConfig, 'topology' | 'role' | 'collectionName' | 'iceServers'>> & RtcSessionConfig;
  private events: RtcEvents;
  private local: MediaStream | null = null;
  private screen: MediaStream | null = null;
  private peers = new Map<string, Peer>();
  private participantsUnsub: (() => void) | null = null;
  private closed = false;
  private excludedPeers = new Set<string>();
  private allowedPeers: Set<string> | null = null;
  /** Per-join id (liveness mode) — distinguishes this join from a previous one with the same selfId. */
  readonly nonce = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  private lastRaw: Array<RtcParticipant & Record<string, any>> = [];
  private snapshotSeen = false;
  private seen = new Map<string, { v: number | null; at: number }>();
  private timers: Array<ReturnType<typeof setInterval>> = [];
  private onPageHide = () => { void this.leave(); };
  setAllowedPeers(ids?: string[]) {
    this.allowedPeers = ids ? new Set(ids) : null;
    for (const id of [...this.peers.keys()]) if (this.allowedPeers && !this.allowedPeers.has(id)) this.removePeer(id);
    // Newly-allowed peers already present in the session connect now, not on the next snapshot.
    this.reconcile();
  }
  setExcludedPeers(ids: string[]) {
    this.excludedPeers = new Set(ids);
    for (const id of this.excludedPeers) if (this.peers.has(id)) this.removePeer(id);
    this.reconcile();
  }
  private get live(): { heartbeatMs: number; staleAfterMs: number } | null {
    const l = this.cfg.liveness;
    if (!l) return null;
    const o = typeof l === 'object' ? l : {};
    return { heartbeatMs: o.heartbeatMs ?? 15_000, staleAfterMs: o.staleAfterMs ?? 45_000 };
  }
  /** Liveness: has this participant stopped heart-beating? Uses only the LOCAL receipt time of
   *  the last lastSeen change, so device clock skew can't hide a live peer. (A long-dead doc seen
   *  for the first time is tried once, then dropped after staleAfterMs.) */
  private isStale(p: Record<string, any>): boolean {
    const live = this.live;
    if (!live) return false;
    const raw = p.lastSeen;
    const v: number | null = raw == null ? null : typeof raw === 'number' ? raw : (typeof raw?.toMillis === 'function' ? raw.toMillis() : null);
    if (v == null) return false; // legacy / pending write
    const prev = this.seen.get(p.id);
    if (!prev || prev.v !== v) this.seen.set(p.id, { v, at: Date.now() });
    const at = this.seen.get(p.id)!.at;
    return Date.now() - at > live.staleAfterMs;
  }

  constructor(config: RtcSessionConfig, events: RtcEvents = {}) {
    this.selfId = config.selfId || auth.currentUser?.uid || `anon-${Math.random().toString(36).slice(2)}`;
    this.cfg = {
      ...config,
      topology: config.topology,
      role: config.role,
      collectionName: config.collectionName || 'rtc_sessions',
      iceServers: config.iceServers || getIceServers(),
    };
    this.iceProvided = !!config.iceServers;
    this.events = events;
  }
  private readonly iceProvided: boolean;

  // ── Paths ──────────────────────────────────────────────────────────────────
  /** `${collectionName}/${sessionId}` — identifies the signaling space (used to serialize leave→join). */
  get path(): string { return `${this.cfg.collectionName}/${this.cfg.sessionId}`; }
  private get root() { return doc(db, this.cfg.collectionName, this.cfg.sessionId); }
  /** Generic rtc_sessions docs carry the writer's uid so rules can stop anyone else
   *  overwriting or deleting them. Talk + meeting paths have strict key lists — no stamp there. */
  private get ownerStamp(): { owner?: string } {
    const uid = auth.currentUser?.uid;
    return uid && this.cfg.collectionName === 'rtc_sessions' && !this.cfg.sessionId.startsWith('talk_') ? { owner: uid } : {};
  }
  private participantDoc(id: string) { return doc(db, this.cfg.collectionName, this.cfg.sessionId, 'participants', id); }
  private participantsCol() { return collection(db, this.cfg.collectionName, this.cfg.sessionId, 'participants'); }
  private edgeDoc(from: string, to: string) { return doc(db, this.cfg.collectionName, this.cfg.sessionId, 'signals', edgeId(from, to)); }
  private edgeCandidates(from: string, to: string) { return collection(db, this.cfg.collectionName, this.cfg.sessionId, 'signals', edgeId(from, to), 'candidates'); }

  // ── Lifecycle ────────────────────────────────────────────────────────────────

  /** Acquire media (per role) and join the session. */
  async join(): Promise<void> {
    // Fetch short-lived TURN creds IN PARALLEL with mic capture (fast join). Falls back to the
    // static list within ~1.5s; a caller-provided list always wins.
    const icePromise = this.iceProvided ? null : resolveIceServers().catch(() => null);
    // Subscribers (broadcast viewers / stage listeners) don't capture media.
    const publishes = this.selfPublishes;
    if (publishes && (this.cfg.localStream || this.cfg.media?.audio || this.cfg.media?.video)) {
      try {
        // Prefer a provided stream (e.g. a podcast mixed master) over capturing the mic/camera.
        this.local = this.cfg.localStream ?? await captureWithFallback(
          // Verbatim: callers choose their audio profile. Streamers pass HQ_AUDIO (full fidelity);
          // 2-way calls pass true (keeps echo cancellation, or they'd feed back).
          this.cfg.media?.audio ?? true,
          hqVideo(this.cfg.media?.video),
        );
        if (this.closed) { if (!this.cfg.localStream) this.local?.getTracks().forEach(track => track.stop()); this.local = null; return; }
        if (!this.cfg.localStream) await tuneVideoTrack(this.local.getVideoTracks()[0]);
        if (this.closed) { if (!this.cfg.localStream) this.local?.getTracks().forEach(track => track.stop()); this.local = null; return; }
        this.events.onLocalStream?.(this.local);
      } catch (e: any) {
        this.events.onError?.(new Error(e?.message || 'Camera/mic unavailable'));
        throw e;
      }
    }

    if (icePromise) {
      const ice = await icePromise;
      if (ice && ice.length) this.cfg.iceServers = ice;
    }
    if (this.closed) return;
    const live = this.live;
    await setDoc(this.participantDoc(this.selfId), {
      role: this.cfg.role,
      name: this.cfg.displayName || auth.currentUser?.displayName || 'Guest',
      joinedAt: serverTimestamp(),
      ...(live ? { nonce: this.nonce, lastSeen: serverTimestamp() } : {}),
      ...this.ownerStamp,
    });
    if (this.closed) { await deleteDoc(this.participantDoc(this.selfId)).catch(() => {}); return; }

    // Tab closed / app backgrounded for good: free our seat so peers don't wait on a ghost.
    if (typeof window !== 'undefined') window.addEventListener('pagehide', this.onPageHide);

    if (live) {
      this.timers.push(setInterval(() => {
        if (!this.closed) updateDoc(this.participantDoc(this.selfId), { lastSeen: serverTimestamp() }).catch(() => {});
      }, live.heartbeatMs));
      // Re-evaluate staleness even when no snapshot arrives (a crashed peer writes nothing).
      this.timers.push(setInterval(() => this.reconcile(), Math.max(5_000, Math.floor(live.staleAfterMs / 3))));
    }

    // React to who is present.
    this.participantsUnsub = onSnapshot(this.participantsCol(), snap => {
      if (this.closed) return;
      this.lastRaw = snap.docs.map(d => ({ id: d.id, ...(d.data() as any) }));
      this.snapshotSeen = true;
      this.reconcile();
    });
  }

  /** Bring the peer map in line with the latest participant list + allow/exclude/stale filters. */
  private reconcile() {
    if (this.closed || !this.snapshotSeen) return; // nothing seen yet (pre-join)
    const list = this.lastRaw.filter(p => !this.excludedPeers.has(p.id)
      && (!this.allowedPeers || this.allowedPeers.has(p.id) || p.id === this.selfId)
      && (p.id === this.selfId || !this.isStale(p)));
    const others = list.filter(p => p.id !== this.selfId);
    this.events.onParticipants?.(others);
    const live = !!this.live;
    // Establish the connections this topology/role requires.
    for (const p of others) {
      if (!this.shouldConnectTo(p)) continue;
      const existing = this.peers.get(p.id);
      // Liveness: the peer rejoined (new nonce) → its old connection is dead weight; rebuild.
      if (existing && live && p.nonce && existing.remoteNonce !== p.nonce) this.removePeer(p.id);
      if (!this.peers.has(p.id)) this.createPeer(p.id, this.shouldInitiateTo(p), live ? p.nonce : undefined);
    }
    // Tear down peers who left (or are no longer allowed / went stale).
    for (const id of [...this.peers.keys()]) {
      if (!others.find(p => p.id === id && this.shouldConnectTo(p))) this.removePeer(id);
    }
  }

  /** Does a given role publish media in this topology?
   *   watcher → never (a pure spectator in every topology — no camera, recv-only,
   *   used by the video-room "watch" mode where signed-in or guest viewers follow
   *   the conversation without taking a seat);
   *   mesh → everyone else; broadcast → only the host; stage → anyone but a viewer. */
  private isPublisher(role: RtcRole): boolean {
    if (role === 'watcher') return false;
    if (this.cfg.topology === 'mesh') return true;
    if (this.cfg.topology === 'broadcast') return role === 'host';
    if (this.cfg.topology === 'collect') return role === 'participant'; // host only receives
    return role !== 'viewer'; // stage: host/participant = speaker, viewer = listener
  }
  private get selfPublishes(): boolean { return this.isPublisher(this.cfg.role); }

  /** Topology rules (publisher/subscriber model unifies all three topologies):
   *  a publisher connects to EVERYONE; a pure subscriber connects only to
   *  publishers (two subscribers have nothing to exchange). 'collect' is the
   *  exception: every link runs participant↔host and nowhere else. */
  private shouldConnectTo(p: RtcParticipant): boolean {
    if (this.cfg.topology === 'collect') {
      return this.cfg.role === 'host' ? p.role === 'participant' : (this.cfg.role === 'participant' && p.role === 'host');
    }
    if (this.selfPublishes) return true;
    return this.isPublisher(p.role);
  }

  /** Who sends the first offer (deterministic, avoids double-offer):
   *  publisher→subscriber, the publisher initiates; between two publishers the
   *  lower id initiates. Perfect negotiation handles any residual glare. */
  private shouldInitiateTo(p: RtcParticipant): boolean {
    const iPub = this.selfPublishes;
    const oPub = this.isPublisher(p.role);
    if (iPub && !oPub) return true;
    if (!iPub && oPub) return false;
    return this.selfId < p.id;
  }

  // ── Peer connection (perfect negotiation) ─────────────────────────────────────
  private createPeer(peerId: string, initiate: boolean, remoteNonce?: string) {
    const pc = new RTCPeerConnection({ iceServers: this.cfg.iceServers });
    // Polite peer yields on glare. Make the non-initiator polite.
    const peer: Peer = { pc, makingOffer: false, polite: !initiate, ignoreOffer: false, dc: null, unsubs: [], remoteNonce, initiator: initiate };
    this.peers.set(peerId, peer);
    const live = !!this.live;
    // Liveness stamps: who sent it (this join) and which join of the receiver it targets.
    const stamp = live ? { nonce: this.nonce, ...(remoteNonce ? { to: remoteNonce } : {}) } : {};
    /** Is an inbound signal/candidate from the remote join this connection belongs to, aimed at us? */
    const fresh = (d: any) => !live || !remoteNonce || (d?.nonce === remoteNonce && (d?.to == null || d.to === this.nonce));
    // Candidates can land before the offer/answer is applied — queue them instead of dropping.
    const pendingCandidates: RTCIceCandidateInit[] = [];
    const flushCandidates = () => {
      while (pendingCandidates.length) pc.addIceCandidate(pendingCandidates.shift()!).catch(() => {});
    };
    let lastAppliedSdp = '';

    // Data channel for low-latency app messages (reactions, polls, sync, …).
    // The initiator creates it; the other side receives it via ondatachannel.
    const wireData = (dc: RTCDataChannel) => {
      peer.dc = dc;
      dc.onmessage = e => {
        try { this.events.onData?.(peerId, JSON.parse(e.data)); } catch {}
      };
    };
    if (initiate) {
      try { wireData(pc.createDataChannel('plajah')); } catch {}
    }
    pc.ondatachannel = e => wireData(e.channel);

    // Publish our tracks if we're a publisher in this topology; else recv-only.
    const publishes = this.selfPublishes;
    if (publishes && this.local) {
      this.local.getTracks().forEach(t => pc.addTrack(t, this.local!));
    } else if (!publishes) {
      // Viewer is receive-only.
      try { pc.addTransceiver('video', { direction: 'recvonly' }); pc.addTransceiver('audio', { direction: 'recvonly' }); } catch {}
    }
    // Prefer modern codecs (VP9 → H.264 → VP8) — VP9 looks markedly cleaner than the
    // VP8 default at the same bitrate, which is most of the "gorgeous vs. webcam" gap.
    preferVideoCodecs(pc);

    pc.ontrack = e => {
      if (e.streams[0]) this.events.onRemoteStream?.(peerId, e.streams[0]);
    };
    const restartIce = () => {
      // Only the initiator restarts (one offer, no glare); restartIce() fires negotiationneeded.
      if (this.closed || !peer.initiator || pc.connectionState === 'closed') return;
      try { pc.restartIce(); } catch { /* old browser — peer will be rebuilt on rejoin */ }
    };
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      // Apply bitrate/maintain-resolution encoding once the sender's encodings
      // exist (post-negotiation) — this is where the sharpness win lands.
      // Re-apply the cap to EVERY connected peer as the audience grows, so early viewers don't keep
      // the high single-viewer rate and the total stays bounded.
      if (st === 'connected' && publishes) this.peers.forEach(p => { if (p.pc.connectionState === 'connected') boostVideoSender(p.pc, this.peers.size); });
      if (st === 'connected' && publishes) { boostAudioSender(pc, this.cfg.audioBitrate ?? defaultAudioBitrate(this.cfg.topology)); }
      if (peer.restartTimer) { clearTimeout(peer.restartTimer); peer.restartTimer = undefined; }
      if (st === 'failed') restartIce();
      // 'disconnected' often recovers by itself (wifi→cell handover); give it 4s first.
      if (st === 'disconnected') peer.restartTimer = setTimeout(() => { if (pc.connectionState === 'disconnected') restartIce(); }, 4000);
      this.events.onPeerState?.(peerId, st);
    };

    pc.onicecandidate = e => {
      if (e.candidate) addDoc(this.edgeCandidates(this.selfId, peerId), defined({ ...e.candidate.toJSON(), ...stamp, ...this.ownerStamp })).catch(() => {});
    };

    // Perfect negotiation: (re)offer whenever tracks change.
    pc.onnegotiationneeded = async () => {
      // A non-initiator waits for the first offer. A viewer's recv-only transceivers fire this
      // immediately; offering then raced the publisher's offer, and when the polite side rolled
      // back, ICE on the viewer could stall with zero candidates ("Connecting…" forever).
      // The browser re-checks once the first exchange settles, so later renegotiation still runs.
      if (!initiate && !pc.remoteDescription) return;
      try {
        peer.makingOffer = true;
        await pc.setLocalDescription();
        if (this.closed) return;
        await setDoc(this.edgeDoc(this.selfId, peerId), defined({ description: pc.localDescription?.toJSON(), ...stamp, ...this.ownerStamp }), { merge: true });
      } catch (e: any) {
        this.events.onSignalWarning?.(peerId, new Error(e?.message || 'negotiation failed'));
      } finally {
        peer.makingOffer = false;
      }
    };

    // Inbound description (offer/answer) on the edge addressed to us.
    peer.unsubs.push(onSnapshot(this.edgeDoc(peerId, this.selfId), async snap => {
      const data = snap.data();
      const description = data?.description as RTCSessionDescriptionInit | undefined;
      if (!description || !fresh(data)) return;          // stale SDP from an earlier join
      if (description.sdp && description.sdp === lastAppliedSdp) return; // replayed snapshot
      try {
        // An answer only makes sense while our offer is outstanding (a leftover answer from a
        // previous session used to throw here and surface as "signaling failed").
        if (description.type === 'answer' && pc.signalingState !== 'have-local-offer') return;
        const offerCollision = description.type === 'offer'
          && (peer.makingOffer || pc.signalingState !== 'stable');
        peer.ignoreOffer = !peer.polite && offerCollision;
        if (peer.ignoreOffer) return;

        await pc.setRemoteDescription(description);
        lastAppliedSdp = description.sdp || '';
        flushCandidates();
        if (description.type === 'offer') {
          await pc.setLocalDescription();
          await setDoc(this.edgeDoc(this.selfId, peerId), defined({ description: pc.localDescription?.toJSON(), ...stamp, ...this.ownerStamp }), { merge: true });
        }
      } catch (e: any) {
        this.events.onSignalWarning?.(peerId, new Error(e?.message || 'signaling failed'));
      }
    }));

    // Inbound ICE candidates.
    peer.unsubs.push(onSnapshot(this.edgeCandidates(peerId, this.selfId), snap => {
      snap.docChanges().forEach(ch => {
        if (ch.type !== 'added') return;
        const d = ch.doc.data();
        if (!fresh(d)) return; // candidate from an earlier join — would poison ICE
        const cand = cleanCandidate(d);
        if (!pc.remoteDescription) { pendingCandidates.push(cand); return; }
        pc.addIceCandidate(cand).catch(() => { /* late/obsolete candidate */ });
      });
    }));

    // Non-initiators wait for the offer; initiators rely on onnegotiationneeded
    // (fired by addTrack/addTransceiver above) to kick the first offer.
  }

  private removePeer(peerId: string) {
    const peer = this.peers.get(peerId);
    if (!peer) return;
    if (peer.restartTimer) clearTimeout(peer.restartTimer);
    peer.unsubs.forEach(u => u());
    try { peer.dc?.close(); } catch {}
    peer.pc.close();
    this.peers.delete(peerId);
    this.events.onPeerLeft?.(peerId);
  }

  // ── Data channel ──────────────────────────────────────────────────────────────
  /** Broadcast a low-latency message to all connected peers (reactions, polls,
   *  synced playback, cursors, whiteboard, game state). Fire-and-forget. */
  sendData(type: string, payload?: any): void {
    const data = JSON.stringify({ type, payload });
    this.peers.forEach(({ dc }) => {
      if (dc && dc.readyState === 'open') { try { dc.send(data); } catch {} }
    });
  }

  // ── Controls ────────────────────────────────────────────────────────────────
  setAudioEnabled(on: boolean) { this.local?.getAudioTracks().forEach(t => { t.enabled = on; }); }
  setVideoEnabled(on: boolean) { this.local?.getVideoTracks().forEach(t => { t.enabled = on; }); }

  getLocalStream() { return this.local; }

  /** Replace the camera (flip) without dropping any peer — hot track swap.
   *  Uses an EXACT facingMode so phones actually switch to the back camera
   *  (a non-exact facingMode is only a hint and often returns the same camera —
   *  which looked like "the flip just mirrors"). Falls back to non-exact. */
  async switchCamera(facing: 'user' | 'environment') {
    const current = this.local?.getVideoTracks()[0];
    let next: MediaStream;
    try {
      next = await openFreeingCurrent(hqVideo({ facingMode: { exact: facing } }) as MediaTrackConstraints, current);
    } catch {
      next = await openFreeingCurrent(hqVideo({ facingMode: facing }) as MediaTrackConstraints, current);
    }
    await this.swapVideoTrack(next.getVideoTracks()[0]);
  }

  /** Cycle to the NEXT physical camera (front → back → back-wide → back-tele → …
   *  → front). This is the reliable "flip" on multi-camera phones: it walks the
   *  enumerated video inputs by deviceId rather than relying on facingMode hints.
   *  Returns the new camera's facingMode (when the browser reports it) plus a
   *  `mirror` flag — the UI should mirror the preview for front cameras only. */
  async cycleCamera(): Promise<{ facingMode?: 'user' | 'environment'; mirror: boolean }> {
    // Dedupe to DISTINCT physical cameras. Android often lists the same sensor twice
    // (a "logical" multi-camera plus its members), and cycling those made the flip
    // appear to do nothing — skip duplicates by deviceId AND by groupId+label.
    const raw = (await navigator.mediaDevices.enumerateDevices().catch(() => []))
      .filter(d => d.kind === 'videoinput' && d.deviceId);
    const seen = new Set<string>();
    const cams = raw.filter(d => {
      const key = `${d.deviceId}`;
      const groupKey = `${(d as any).groupId || ''}|${(d.label || '').toLowerCase()}`;
      if (seen.has(key) || seen.has(groupKey)) return false;
      seen.add(key); seen.add(groupKey); return true;
    });
    if (cams.length <= 1) {
      // 0–1 enumerated cameras (or labels/ids hidden pre-permission) → toggle facingMode.
      const cur = this.local?.getVideoTracks()[0]?.getSettings().facingMode;
      await this.switchCamera(cur === 'environment' ? 'user' : 'environment');
    } else {
      const curId = this.local?.getVideoTracks()[0]?.getSettings().deviceId;
      const idx = cams.findIndex(c => c.deviceId === curId);
      const next = cams[(idx + 1) % cams.length];
      // exact deviceId is the reliable per-lens selector; if a device rejects it
      // (some WebViews), fall back to a non-exact hint so the flip still switches.
      const current = this.local?.getVideoTracks()[0];
      let s: MediaStream;
      try {
        s = await openFreeingCurrent(hqVideo({ deviceId: { exact: next.deviceId } }) as MediaTrackConstraints, current);
      } catch {
        s = await openFreeingCurrent(hqVideo({ deviceId: next.deviceId }) as MediaTrackConstraints, current);
      }
      await this.swapVideoTrack(s.getVideoTracks()[0]);
    }
    const track = this.local?.getVideoTracks()[0];
    const fm = track?.getSettings().facingMode as 'user' | 'environment' | undefined;
    const label = (track?.label || '').toLowerCase();
    // Mirror front cameras only. When facingMode isn't reported, fall back to the
    // device label (back/rear/environment cameras are never mirrored).
    const mirror = fm === 'user' || (fm == null && /front|user|face|self/.test(label) && !/back|rear|environment|world/.test(label));
    return { facingMode: fm, mirror };
  }

  /** Acquire the NEXT distinct physical camera as a fresh stream WITHOUT swapping the
   *  published track. Used when the compositor owns the published output (a look/mode is
   *  live) so the caller can adopt this camera into the composer while the canvas keeps
   *  streaming — the reliable flip that doesn't fight the composer. Caller owns the stream.
   *  `currentDeviceId` = the camera currently feeding the composer (so we pick the next one). */
  async nextCameraStream(currentDeviceId?: string): Promise<{ stream: MediaStream; facingMode?: 'user' | 'environment'; mirror: boolean }> {
    const raw = (await navigator.mediaDevices.enumerateDevices().catch(() => []))
      .filter(d => d.kind === 'videoinput' && d.deviceId);
    const seen = new Set<string>();
    const cams = raw.filter(d => {
      const key = `${d.deviceId}`;
      const groupKey = `${(d as any).groupId || ''}|${(d.label || '').toLowerCase()}`;
      if (seen.has(key) || seen.has(groupKey)) return false;
      seen.add(key); seen.add(groupKey); return true;
    });
    let stream: MediaStream;
    if (cams.length <= 1) {
      // Can't enumerate distinct cameras → toggle facingMode instead.
      const curFm = this.local?.getVideoTracks()[0]?.getSettings().facingMode;
      const want = curFm === 'environment' ? 'user' : 'environment';
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: hqVideo({ facingMode: { exact: want } }) }); }
      catch { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: hqVideo({ facingMode: want }) }); }
    } else {
      const idx = currentDeviceId ? cams.findIndex(c => c.deviceId === currentDeviceId) : -1;
      const next = cams[(idx + 1) % cams.length];
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: hqVideo({ deviceId: { exact: next.deviceId } }) }); }
      catch { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: hqVideo({ deviceId: next.deviceId }) }); }
    }
    const t = stream.getVideoTracks()[0];
    await tuneVideoTrack(t);
    const fm = t?.getSettings().facingMode as 'user' | 'environment' | undefined;
    const label = (t?.label || '').toLowerCase();
    const mirror = fm === 'user' || (fm == null && /front|user|face|self/.test(label) && !/back|rear|environment|world/.test(label));
    return { stream, facingMode: fm, mirror };
  }

  /** Enumerate the machine's cameras / mics / speakers so the UI can offer a
   *  device picker. Labels are only populated once media permission is granted
   *  (which it is, mid-call), so call this after join(). */
  async listDevices(): Promise<{ cameras: MediaDeviceInfo[]; mics: MediaDeviceInfo[]; speakers: MediaDeviceInfo[] }> {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      return {
        cameras: all.filter(d => d.kind === 'videoinput'),
        mics: all.filter(d => d.kind === 'audioinput'),
        speakers: all.filter(d => d.kind === 'audiooutput'),
      };
    } catch { return { cameras: [], mics: [], speakers: [] }; }
  }

  /** The deviceIds currently being published (for highlighting the active pick). */
  getActiveDevices(): { cameraId?: string; micId?: string } {
    return {
      cameraId: this.local?.getVideoTracks()[0]?.getSettings().deviceId,
      micId: this.local?.getAudioTracks()[0]?.getSettings().deviceId,
    };
  }

  /** Publish an EXTERNAL video track (e.g. a composited canvas from the live composer)
   *  in place of the camera — hot swap, no peer drop. The composer owns its own source
   *  cameras/screen (it may be CONSUMING the very camera track we're replacing), so this
   *  must NOT stop the old track — otherwise the composer's input goes black. */
  async publishExternalVideo(track: MediaStreamTrack) {
    await this.swapVideoTrack(track, true /* keepOld — composer still uses the source */);
  }

  /** Publish an EXTERNAL audio track (e.g. a voice-changer output) in place of the mic.
   *  Does NOT stop the old track — it may still feed the effect graph as its input. */
  async publishExternalAudio(track: MediaStreamTrack) {
    const old = this.local?.getAudioTracks()[0];
    this.peers.forEach(({ pc }) => {
      const sender = pc.getSenders().find(s => s.track?.kind === 'audio');
      sender?.replaceTrack(track).catch(() => {});
    });
    if (this.local) {
      if (old) this.local.removeTrack(old);
      this.local.addTrack(track);
      this.events.onLocalStream?.(this.local);
    }
  }

  /** Switch the CAMERA to a specific device mid-call — hot track swap, no peer drop. */
  async switchVideoDevice(deviceId: string) {
    const current = this.local?.getVideoTracks()[0];
    let next: MediaStream;
    try { next = await openFreeingCurrent(hqVideo({ deviceId: { exact: deviceId } }) as MediaTrackConstraints, current); }
    catch { next = await openFreeingCurrent(hqVideo({ deviceId }) as MediaTrackConstraints, current); }
    await this.swapVideoTrack(next.getVideoTracks()[0]);
  }

  /** Open a selected physical camera without changing the published track. Composer users
   *  need this because their published track is a canvas; swapping it first would stop the
   *  canvas and briefly discard the active look/VTuber mode. Caller owns the returned stream. */
  async cameraStreamForDevice(deviceId: string): Promise<MediaStream> {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: hqVideo({ deviceId: { exact: deviceId } }) });
    } catch {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: hqVideo({ deviceId }) });
    }
    await tuneVideoTrack(stream.getVideoTracks()[0]);
    return stream;
  }

  /** Switch the MICROPHONE to a specific device mid-call — hot track swap, no peer drop. */
  async switchAudioDevice(deviceId: string) {
    const next = await navigator.mediaDevices.getUserMedia({ audio: withMicDevice(this.cfg.media?.audio, deviceId), video: false });
    const newTrack = next.getAudioTracks()[0];
    if (!newTrack) return;
    // Preserve the current mute state on the fresh track.
    const old = this.local?.getAudioTracks()[0];
    if (old) newTrack.enabled = old.enabled;
    this.peers.forEach(({ pc }) => {
      const sender = pc.getSenders().find(s => s.track?.kind === 'audio');
      sender?.replaceTrack(newTrack).catch(() => {});
    });
    if (this.local) {
      if (old) { this.local.removeTrack(old); old.stop(); }
      this.local.addTrack(newTrack);
      this.events.onLocalStream?.(this.local);
    }
  }

  /** Shared camera hot-swap: replace the outbound video track on every peer and
   *  in the local stream, preserving mute state and firing onLocalStream. */
  private async swapVideoTrack(newTrack?: MediaStreamTrack, keepOld = false) {
    if (!newTrack) return;
    const old = this.local?.getVideoTracks()[0];
    if (old) newTrack.enabled = old.enabled;
    // Picture first, tuning after: the swap never waits on the camera driver.
    void tuneVideoTrack(newTrack);
    this.peers.forEach(({ pc }) => {
      const sender = pc.getSenders().find(s => s.track?.kind === 'video');
      sender?.replaceTrack(newTrack).catch(() => {});
    });
    if (this.local) {
      const audio = this.local.getAudioTracks();
      // keepOld: the composer is CONSUMING `old` as its source — stopping it blacks the feed.
      if (old && !keepOld) old.stop();
      // Rebuild as a NEW MediaStream reference. Mutating the same stream in place made
      // React consumers bail on the identity check (setLocalStream(sameRef) is a no-op),
      // so the preview <video> never re-bound its srcObject and stayed frozen on the old
      // camera — the flip appeared to only mirror the image. A fresh reference re-binds it.
      this.local = new MediaStream([newTrack, ...audio]);
      this.events.onLocalStream?.(this.local);
    }
  }

  /** Start/stop screen share via hot track swap (keeps every peer connected).
   *  Requests desktop audio too so it can be shared alongside the screen. */
  async startScreenShare(): Promise<boolean> {
    try {
      this.screen = await (navigator.mediaDevices as any).getDisplayMedia({ video: true, audio: true });
      const track = this.screen!.getVideoTracks()[0];
      this.peers.forEach(({ pc }) => {
        const sender = pc.getSenders().find(s => s.track?.kind === 'video');
        sender?.replaceTrack(track).catch(() => {});
      });
      track.onended = () => this.stopScreenShare();
      this.events.onScreenStream?.(this.screen);   // local preview of your own desktop feed
      return true;
    } catch { return false; }
  }

  stopScreenShare() {
    const camTrack = this.local?.getVideoTracks()[0];
    this.peers.forEach(({ pc }) => {
      const sender = pc.getSenders().find(s => s.track?.kind === 'video');
      if (camTrack) sender?.replaceTrack(camTrack).catch(() => {});
    });
    this.screen?.getTracks().forEach(t => t.stop());
    this.screen = null;
    this.events.onScreenStream?.(null);
  }

  getScreenStream() { return this.screen; }

  /** Use DESKTOP / system audio as the audio source (Teams/Zoom "share system
   *  audio") — captures getDisplayMedia audio and hot-swaps it in for the mic. */
  async useDesktopAudio(): Promise<boolean> {
    try {
      const disp = await (navigator.mediaDevices as any).getDisplayMedia({ video: true, audio: true });
      const audioTrack = disp.getAudioTracks()[0];
      if (!audioTrack) { disp.getTracks().forEach((t: MediaStreamTrack) => t.stop()); return false; }
      // We only want the audio; drop the picker's video track.
      disp.getVideoTracks().forEach((t: MediaStreamTrack) => t.stop());
      const old = this.local?.getAudioTracks()[0];
      if (old) audioTrack.enabled = old.enabled;
      this.peers.forEach(({ pc }) => {
        const sender = pc.getSenders().find(s => s.track?.kind === 'audio');
        sender?.replaceTrack(audioTrack).catch(() => {});
      });
      if (this.local) {
        if (old) { this.local.removeTrack(old); old.stop(); }
        this.local.addTrack(audioTrack);
        this.events.onLocalStream?.(this.local);
      }
      return true;
    } catch { return false; }
  }

  /** Leave the session and release everything. */
  private leaving: Promise<void> | null = null;
  /** Leave the session and release everything. Idempotent (pagehide + unmount may both call it);
   *  resolves once presence is gone, so a re-join with the same selfId can safely await it. */
  leave(): Promise<void> {
    if (this.leaving) return this.leaving;
    this.closed = true;
    this.participantsUnsub?.();
    this.participantsUnsub = null;
    this.timers.forEach(t => clearInterval(t));
    this.timers = [];
    if (typeof window !== 'undefined') window.removeEventListener('pagehide', this.onPageHide);
    [...this.peers.keys()].forEach(id => this.removePeer(id));
    this.local?.getTracks().forEach(t => t.stop());
    this.screen?.getTracks().forEach(t => t.stop());
    this.local = null;
    // Best-effort signaling cleanup for our edges + presence. Presence first: it's what peers
    // react to, and on pagehide it may be the only write that makes it out.
    this.leaving = (async () => {
      try {
        await deleteDoc(this.participantDoc(this.selfId));
        const sigs = await getDocs(collection(db, this.cfg.collectionName, this.cfg.sessionId, 'signals'));
        await Promise.all(sigs.docs
          .filter(d => d.id.startsWith(`${this.selfId}__`) || d.id.endsWith(`__${this.selfId}`))
          .map(async d => {
            // Our OUTBOUND candidates too — they used to pile up forever.
            if (d.id.startsWith(`${this.selfId}__`)) {
              const c = await getDocs(collection(d.ref, 'candidates')).catch(() => null);
              await Promise.all((c?.docs || []).map(x => deleteDoc(x.ref).catch(() => {})));
            }
            await deleteDoc(d.ref).catch(() => {});
          }));
      } catch { /* non-fatal */ }
    })();
    return this.leaving;
  }
}
