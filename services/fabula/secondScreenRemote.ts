/**
 * Fabula Second-Screen Companion protocol, jog-wheel math, and dual-transport relay.
 *
 * Transport stack:
 * 1. `BroadcastChannel` (`fabula_remote_<CODE>`) — instant (<2 ms) same-device / second-window sync.
 * 2. Firestore room relay (`fabula_remote_rooms/<CODE>`) — phone-to-desktop cross-device pairing,
 *    lazily imported so pure math and serialization helpers can run in Node unit tests without Firebase.
 */

export const REMOTE_PROTOCOL_VERSION = 1 as const;
export const REMOTE_COLLECTION = 'fabula_remote_rooms';
export const REMOTE_CHANNEL_PREFIX = 'fabula_remote_';

/** Unambiguous alphabet for 6-character pairing codes (no 0/O/1/I/L). */
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export const MARKER_SWATCHES = [
  { id: 'orange', label: 'Key', color: '#FF8C00' },
  { id: 'cyan', label: 'B-Roll', color: '#00DAF3' },
  { id: 'magenta', label: 'Fix', color: '#D40055' },
  { id: 'green', label: 'Good', color: '#06D6A0' },
  { id: 'lilac', label: 'Note', color: '#D0BCFF' },
] as const;

export const SHUTTLE_SPEEDS = [-2, -1, 0, 1, 2] as const;

export type RemoteCommand =
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'togglePlay' }
  | { type: 'stop' }
  | { type: 'shuttle'; rate: number }
  | { type: 'seek'; timeSec: number }
  | { type: 'jog'; frames: number }
  | { type: 'jumpEdit'; dir: -1 | 1 }
  | { type: 'addMarker'; color?: string; label?: string }
  | { type: 'splitAtPlayhead' }
  | { type: 'insertClip'; assetId: string }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'ping' };

export interface RemoteMediaSummary {
  id: string;
  name: string;
  type: string;
  duration: number;
  bin?: string;
  thumbUrl?: string;
}

export interface RemoteMarkerSummary {
  id: string;
  t: number;
  label?: string;
  color?: string;
}

export interface RemoteSessionState {
  projectId: string;
  projectTitle: string;
  sequenceTitle: string;
  playhead: number;
  durationSec: number;
  playing: boolean;
  rate: number;
  fps: number;
  dropFrame: boolean;
  aspect: string;
  activeCaption: string;
  activeSpeaker: string;
  activeClipLabel: string;
  activeClipThumb?: string;
  tally: 'idle' | 'playing' | 'shuttle' | 'recording';
  clipsCount: number;
  markers: RemoteMarkerSummary[];
  mediaBin: RemoteMediaSummary[];
  updatedAt: number;
}

export type RemoteEnvelope =
  | {
      v: typeof REMOTE_PROTOCOL_VERSION;
      room: string;
      id: string;
      sender: string;
      ts: number;
      kind: 'cmd';
      payload: RemoteCommand;
    }
  | {
      v: typeof REMOTE_PROTOCOL_VERSION;
      room: string;
      id: string;
      sender: string;
      ts: number;
      kind: 'state';
      payload: RemoteSessionState;
    }
  | {
      v: typeof REMOTE_PROTOCOL_VERSION;
      room: string;
      id: string;
      sender: string;
      ts: number;
      kind: 'presence';
      payload: { role: 'host' | 'companion'; deviceName: string; mode?: string };
    };

export type RemoteTransportStatus = 'idle' | 'connecting' | 'local' | 'cloud' | 'error';

export function normalizePairingCode(raw: string): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

export function isValidPairingCode(raw: string): boolean {
  const code = normalizePairingCode(raw);
  return code.length === 6 && /^[A-Z0-9]{6}$/.test(code);
}

export function formatPairingCode(raw: string): string {
  const code = normalizePairingCode(raw);
  if (code.length <= 3) return code;
  return `${code.slice(0, 3)} · ${code.slice(3)}`;
}

export function generatePairingCode(rng: () => number = Math.random): string {
  let out = '';
  for (let i = 0; i < 6; i++) {
    const idx = Math.floor(Math.max(0, Math.min(0.999999, rng())) * CODE_ALPHABET.length);
    out += CODE_ALPHABET[idx];
  }
  return out;
}

export function createClientId(prefix = 'fab'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}_${Date.now().toString(36)}`;
}

// ── Rotary Jog Wheel Math (pure, frame-accurate) ─────────────────────────────

/** Wraps an angular delta in radians to `(-Math.PI, Math.PI]` across the seam. */
export function normalizeAngleDelta(deltaRad: number): number {
  if (!Number.isFinite(deltaRad)) return 0;
  let d = deltaRad % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d <= -Math.PI) d += Math.PI * 2;
  return d;
}

/** Computes pointer angle around a wheel center `(cx, cy)` in radians. */
export function computeAngleFromCenter(x: number, y: number, cx: number, cy: number): number {
  return Math.atan2(y - cy, x - cx);
}

export interface JogDeltaResult {
  /** Whole signed frames emitted by this pointer movement step. */
  frames: number;
  /** Carry-over fractional frames to feed into the next pointer move. */
  remainder: number;
  /** Equivalent timeline delta in seconds for `fps`. */
  deltaSec: number;
}

/**
 * Converts a rotary pointer angle delta (radians) into whole signed frames plus
 * fractional remainder so slow deliberate jogs never lose sub-frame precision.
 */
export function computeJogFrameDelta(
  deltaRad: number,
  remainder = 0,
  fps = 24,
  framesPerRevolution = 24,
  sensitivity = 1,
): JogDeltaResult {
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 24;
  const safeFpr = Number.isFinite(framesPerRevolution) && framesPerRevolution > 0 ? framesPerRevolution : 24;
  const safeSens = Number.isFinite(sensitivity) && sensitivity > 0 ? sensitivity : 1;
  const safeRem = Number.isFinite(remainder) ? remainder : 0;

  const wrapped = normalizeAngleDelta(deltaRad);
  const rawFrames = (wrapped / (Math.PI * 2)) * safeFpr * safeSens + safeRem;
  const frames = rawFrames >= 0 ? Math.floor(rawFrames) : Math.ceil(rawFrames);
  const nextRemainder = rawFrames - frames;
  const deltaSec = frames / safeFps;

  return {
    frames: frames === 0 ? 0 : frames,
    remainder: Math.abs(nextRemainder) < 1e-9 ? 0 : nextRemainder,
    deltaSec: frames === 0 ? 0 : deltaSec,
  };
}

/** Applies a signed frame delta to a playhead time, clamped to `[0, maxDuration]`. */
export function applyJogFramesToPlayhead(
  playheadSec: number,
  frames: number,
  fps = 24,
  maxDurationSec = Infinity,
): number {
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 24;
  const safePlayhead = Number.isFinite(playheadSec) && playheadSec > 0 ? playheadSec : 0;
  const safeFrames = Number.isFinite(frames) ? Math.trunc(frames) : 0;
  const raw = safePlayhead + safeFrames / safeFps;
  const upper = Number.isFinite(maxDurationSec) && maxDurationSec > 0 ? maxDurationSec : Infinity;
  const clamped = Math.max(0, Math.min(upper, raw));
  return Math.round(clamped * safeFps * 1000) / (safeFps * 1000);
}

// ── Command & Envelope Serialization ─────────────────────────────────────────

const ALLOWED_CMD_TYPES = new Set<RemoteCommand['type']>([
  'play',
  'pause',
  'togglePlay',
  'stop',
  'shuttle',
  'seek',
  'jog',
  'jumpEdit',
  'addMarker',
  'splitAtPlayhead',
  'insertClip',
  'undo',
  'redo',
  'ping',
]);

export function isValidRemoteCommand(cmd: unknown): cmd is RemoteCommand {
  if (!cmd || typeof cmd !== 'object') return false;
  const c = cmd as Record<string, unknown>;
  if (typeof c.type !== 'string' || !ALLOWED_CMD_TYPES.has(c.type as RemoteCommand['type'])) {
    return false;
  }
  switch (c.type) {
    case 'shuttle':
      return typeof c.rate === 'number' && Number.isFinite(c.rate) && Math.abs(c.rate) <= 16;
    case 'seek':
      return typeof c.timeSec === 'number' && Number.isFinite(c.timeSec) && c.timeSec >= 0;
    case 'jog':
      return typeof c.frames === 'number' && Number.isFinite(c.frames) && Math.abs(c.frames) <= 10000;
    case 'jumpEdit':
      return c.dir === -1 || c.dir === 1;
    case 'addMarker':
      return (
        (c.color === undefined || typeof c.color === 'string') &&
        (c.label === undefined || typeof c.label === 'string')
      );
    case 'insertClip':
      return typeof c.assetId === 'string' && c.assetId.trim().length > 0;
    default:
      return true;
  }
}

export function createCommandEnvelope(
  room: string,
  sender: string,
  command: RemoteCommand,
  id = createClientId('cmd'),
  ts = Date.now(),
): RemoteEnvelope {
  return {
    v: REMOTE_PROTOCOL_VERSION,
    room: normalizePairingCode(room),
    id,
    sender,
    ts,
    kind: 'cmd',
    payload: command,
  };
}

export function createStateEnvelope(
  room: string,
  sender: string,
  state: RemoteSessionState,
  id = createClientId('st'),
  ts = Date.now(),
): RemoteEnvelope {
  return {
    v: REMOTE_PROTOCOL_VERSION,
    room: normalizePairingCode(room),
    id,
    sender,
    ts,
    kind: 'state',
    payload: state,
  };
}

export function serializeRemoteMessage(envelope: RemoteEnvelope): string {
  return JSON.stringify(envelope);
}

export function deserializeRemoteMessage(raw: string | unknown): RemoteEnvelope | null {
  try {
    const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!obj || typeof obj !== 'object') return null;
    const e = obj as Record<string, unknown>;
    if (e.v !== REMOTE_PROTOCOL_VERSION) return null;
    if (typeof e.room !== 'string' || !isValidPairingCode(e.room)) return null;
    if (typeof e.id !== 'string' || !e.id) return null;
    if (typeof e.sender !== 'string' || !e.sender) return null;
    if (typeof e.ts !== 'number' || !Number.isFinite(e.ts)) return null;

    const room = normalizePairingCode(e.room);

    if (e.kind === 'cmd') {
      if (!isValidRemoteCommand(e.payload)) return null;
      return {
        v: REMOTE_PROTOCOL_VERSION,
        room,
        id: e.id,
        sender: e.sender,
        ts: e.ts,
        kind: 'cmd',
        payload: e.payload,
      };
    }

    if (e.kind === 'state') {
      const p = e.payload as Record<string, unknown> | null;
      if (!p || typeof p !== 'object') return null;
      if (typeof p.playhead !== 'number' || !Number.isFinite(p.playhead)) return null;
      return {
        v: REMOTE_PROTOCOL_VERSION,
        room,
        id: e.id,
        sender: e.sender,
        ts: e.ts,
        kind: 'state',
        payload: p as unknown as RemoteSessionState,
      };
    }

    if (e.kind === 'presence') {
      const p = e.payload as Record<string, unknown> | null;
      if (!p || typeof p !== 'object') return null;
      if (p.role !== 'host' && p.role !== 'companion') return null;
      return {
        v: REMOTE_PROTOCOL_VERSION,
        room,
        id: e.id,
        sender: e.sender,
        ts: e.ts,
        kind: 'presence',
        payload: {
          role: p.role,
          deviceName: typeof p.deviceName === 'string' ? p.deviceName : 'Fabula Device',
          mode: typeof p.mode === 'string' ? p.mode : undefined,
        },
      };
    }

    return null;
  } catch {
    return null;
  }
}

// ── Dual-Transport Session Controller (BroadcastChannel + Firestore Relay) ──

export interface RemotePeerInfo {
  clientId: string;
  role: 'host' | 'companion';
  deviceName: string;
  lastSeen: number;
}

export interface FabulaRemoteSessionOptions {
  code: string;
  role: 'host' | 'companion';
  deviceName?: string;
  onCommand?: (cmd: RemoteCommand, envelope: RemoteEnvelope) => void;
  onState?: (state: RemoteSessionState) => void;
  onPeerChange?: (peers: RemotePeerInfo[]) => void;
  onStatusChange?: (status: RemoteTransportStatus) => void;
}

export interface FabulaRemoteSession {
  readonly code: string;
  readonly clientId: string;
  sendCommand: (cmd: RemoteCommand) => Promise<void>;
  publishState: (state: RemoteSessionState, immediate?: boolean) => void;
  close: () => void;
}

/**
 * Starts a Fabula Second-Screen pairing session.
 * Automatically bridges `BroadcastChannel` (same browser / second display window)
 * and Firestore `fabula_remote_rooms/{code}` (cross-device phone-to-desktop relay).
 */
export function createFabulaRemoteSession(options: FabulaRemoteSessionOptions): FabulaRemoteSession {
  const code = normalizePairingCode(options.code);
  const clientId = createClientId(options.role === 'host' ? 'host' : 'comp');
  const deviceName =
    options.deviceName ||
    (options.role === 'host' ? 'Fabula Desktop' : 'Fabula Companion');

  let closed = false;
  let status: RemoteTransportStatus = 'connecting';
  const seenIds = new Set<string>();
  const peersMap = new Map<string, RemotePeerInfo>();

  const setStatus = (next: RemoteTransportStatus) => {
    if (status === next) return;
    status = next;
    options.onStatusChange?.(next);
  };

  const notifyPeers = () => {
    const now = Date.now();
    const active: RemotePeerInfo[] = [];
    for (const [id, peer] of peersMap.entries()) {
      if (now - peer.lastSeen < 60_000) {
        active.push(peer);
      } else {
        peersMap.delete(id);
      }
    }
    options.onPeerChange?.(active);
  };

  const markSeen = (id: string): boolean => {
    if (seenIds.has(id)) return false;
    seenIds.add(id);
    if (seenIds.size > 400) {
      const first = seenIds.values().next().value;
      if (first) seenIds.delete(first);
    }
    return true;
  };

  const handleIncoming = (env: RemoteEnvelope | null) => {
    if (!env || closed) return;
    if (env.sender === clientId) return;
    if (env.room !== code) return;
    if (!markSeen(env.id)) return;

    if (env.kind === 'cmd') {
      options.onCommand?.(env.payload, env);
    } else if (env.kind === 'state') {
      options.onState?.(env.payload);
    } else if (env.kind === 'presence') {
      peersMap.set(env.sender, {
        clientId: env.sender,
        role: env.payload.role,
        deviceName: env.payload.deviceName,
        lastSeen: Date.now(),
      });
      notifyPeers();
    }
  };

  // 1. BroadcastChannel (instant same-device sync)
  let bc: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined' && isValidPairingCode(code)) {
    try {
      bc = new BroadcastChannel(`${REMOTE_CHANNEL_PREFIX}${code}`);
      bc.onmessage = (ev) => {
        const env = deserializeRemoteMessage(ev.data);
        handleIncoming(env);
      };
      setStatus('local');
    } catch {
      bc = null;
    }
  }

  // 2. Firestore room relay (`fabula_remote_rooms/{code}`)
  let unsubFirestore: (() => void) | null = null;
  let firestoreWriter: ((patch: Record<string, unknown>) => Promise<void>) | null = null;
  let lastCloudStateWrite = 0;
  let pendingStateTimer: ReturnType<typeof setTimeout> | null = null;
  let latestState: RemoteSessionState | null = null;

  const initFirestore = async () => {
    if (closed || !isValidPairingCode(code) || typeof window === 'undefined') return;
    try {
      const [{ db }, fs] = await Promise.all([
        import('../firebase'),
        import('firebase/firestore'),
      ]);
      if (closed) return;
      const roomRef = fs.doc(db, REMOTE_COLLECTION, code);

      firestoreWriter = async (patch: Record<string, unknown>) => {
        if (closed) return;
        try {
          await fs.setDoc(
            roomRef,
            {
              code,
              updatedAt: Date.now(),
              ...patch,
            },
            { merge: true },
          );
          setStatus('cloud');
        } catch (err) {
          // Stay gracefully on BroadcastChannel if Firestore rules/network block writes.
          console.warn('[FabulaRemote] Firestore write fallback:', (err as Error)?.message);
          if (bc) setStatus('local');
        }
      };

      // Announce presence
      void firestoreWriter({
        [`peers.${clientId}`]: {
          role: options.role,
          deviceName,
          lastSeen: Date.now(),
        },
      });

      unsubFirestore = fs.onSnapshot(
        roomRef,
        (snap) => {
          if (closed || !snap.exists()) return;
          setStatus('cloud');
          const data = snap.data() as Record<string, unknown>;
          if (data.peers && typeof data.peers === 'object') {
            const rawPeers = data.peers as Record<string, Record<string, unknown>>;
            for (const [pid, info] of Object.entries(rawPeers)) {
              if (pid === clientId || !info) continue;
              const role = info.role === 'host' ? 'host' : 'companion';
              peersMap.set(pid, {
                clientId: pid,
                role,
                deviceName: String(info.deviceName || 'Fabula Device'),
                lastSeen: Number(info.lastSeen || Date.now()),
              });
            }
            notifyPeers();
          }
          if (options.role === 'host' && data.lastCommand) {
            handleIncoming(deserializeRemoteMessage(data.lastCommand));
          }
          if (options.role === 'companion' && data.state) {
            const stEnv = deserializeRemoteMessage(data.state);
            if (stEnv && stEnv.kind === 'state') {
              handleIncoming(stEnv);
            } else if (typeof (data.state as Record<string, unknown>)?.playhead === 'number') {
              options.onState?.(data.state as RemoteSessionState);
            }
          }
        },
        (err) => {
          console.warn('[FabulaRemote] Firestore snapshot fallback:', err?.message);
          setStatus(bc ? 'local' : 'error');
        },
      );
    } catch {
      if (!bc) setStatus('error');
    }
  };

  void initFirestore();

  // Periodic local presence heartbeat
  const sendPresence = () => {
    if (closed) return;
    const env: RemoteEnvelope = {
      v: REMOTE_PROTOCOL_VERSION,
      room: code,
      id: createClientId('prs'),
      sender: clientId,
      ts: Date.now(),
      kind: 'presence',
      payload: { role: options.role, deviceName },
    };
    try {
      bc?.postMessage(serializeRemoteMessage(env));
    } catch {
      /* channel closed */
    }
  };
  sendPresence();
  const heartbeat = setInterval(sendPresence, 6000);

  const sendCommand = async (cmd: RemoteCommand): Promise<void> => {
    if (closed || !isValidRemoteCommand(cmd)) return;
    const env = createCommandEnvelope(code, clientId, cmd);
    const serialized = serializeRemoteMessage(env);
    try {
      bc?.postMessage(serialized);
    } catch {
      /* ignore */
    }
    if (firestoreWriter) {
      await firestoreWriter({ lastCommand: env });
    }
  };

  const flushCloudState = () => {
    pendingStateTimer = null;
    if (closed || !latestState || !firestoreWriter) return;
    lastCloudStateWrite = Date.now();
    const env = createStateEnvelope(code, clientId, latestState);
    void firestoreWriter({ state: env });
  };

  const publishState = (state: RemoteSessionState, immediate = false) => {
    if (closed) return;
    latestState = state;
    const env = createStateEnvelope(code, clientId, state);
    try {
      bc?.postMessage(serializeRemoteMessage(env));
    } catch {
      /* ignore */
    }
    if (!firestoreWriter) return;
    const elapsed = Date.now() - lastCloudStateWrite;
    if (immediate || elapsed >= 180) {
      if (pendingStateTimer) {
        clearTimeout(pendingStateTimer);
        pendingStateTimer = null;
      }
      flushCloudState();
    } else if (!pendingStateTimer) {
      pendingStateTimer = setTimeout(flushCloudState, Math.max(40, 180 - elapsed));
    }
  };

  const close = () => {
    closed = true;
    clearInterval(heartbeat);
    if (pendingStateTimer) clearTimeout(pendingStateTimer);
    try {
      bc?.close();
    } catch {
      /* ignore */
    }
    bc = null;
    try {
      unsubFirestore?.();
    } catch {
      /* ignore */
    }
    unsubFirestore = null;
    setStatus('idle');
  };

  return { code, clientId, sendCommand, publishState, close };
}
