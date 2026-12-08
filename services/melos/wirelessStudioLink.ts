/**
 * Wireless Studio Link — low-latency protocol & multi-transport layer for
 * MEKA Wireless MIDI Pads and Second-Screen Companion in Chora Studio.
 *
 * Transport priority (automatic):
 *   1. Local same-origin BroadcastChannel (instant same-device / multi-tab testing)
 *   2. WebRTC DataChannels (dual-channel: unordered no-retransmit 'pads' for zero
 *      head-of-line blocking on live hits + ordered 'ctrl' for transport & mixer)
 *      signaled via Firestore `studio_remote_rooms/{roomCode}` (falling back to
 *      `rtc_sessions/studio_remote_{roomCode}` if custom room rules are not yet deployed)
 *   3. Automatic Firestore relay fallback if WebRTC ICE fails or times out (labelled)
 *   4. Optional WebMIDI Output bridge (`navigator.requestMIDIAccess`) on the host so
 *      another DAW / hardware synth receives incoming wireless hits, CCs & pitch bend
 *
 * Pure protocol helpers (velocity mapping, pairing codes, QR matrix, binary/JSON codecs,
 * RTT/clock offset estimation, layout mode classification) have ZERO browser/Firebase
 * top-level side effects so they run cleanly in Node `tsx --test` suites.
 */

// ── Layout classification (Portrait / Landscape / Foldable / Desktop) ────────

export type StudioLayoutMode = 'phone-portrait' | 'phone-landscape' | 'foldable' | 'desktop';

export interface LayoutClassifyOptions {
  foldMode?: 'none' | 'standard' | 'cover' | 'inner' | 'book' | 'tabletop';
  foldPosture?: 'single' | 'spanning';
  maxTouchPoints?: number;
}

/**
 * Classifies the live viewport into one of the four Chora Studio layouts:
 *   - phone-landscape: short landscape viewport (height <= 520 && width > height)
 *   - foldable:        unfolded foldable / spanning hinge OR ~760–1024px near-square two-pane
 *   - phone-portrait:  compact portrait viewport (< 760px width, portrait)
 *   - desktop:         full desktop DAW workspace
 */
export function classifyStudioLayout(
  width: number,
  height: number,
  opts: LayoutClassifyOptions = {},
): StudioLayoutMode {
  const w = Math.max(1, Number.isFinite(width) ? width : 1280);
  const h = Math.max(1, Number.isFinite(height) ? height : 800);
  const isLandscape = w > h;
  const aspect = w / h;

  // 1. Phone landscape (e.g. 844×390, 667×375, 915×412): compact height in landscape
  if (isLandscape && h <= 520 && w <= 1024) {
    return 'phone-landscape';
  }

  // 2. Explicit hardware foldable posture (Android Jetpack WindowManager / Viewport Segments)
  if (opts.foldMode === 'inner' || opts.foldMode === 'book' || opts.foldMode === 'tabletop' || opts.foldPosture === 'spanning') {
    return 'foldable';
  }

  // 3. Foldable open / square two-pane (~760px–1024px, roughly square/book ratio, e.g. 1000×800)
  if (w >= 760 && w <= 1024 && h > 520 && aspect >= 0.7 && aspect <= 1.5) {
    return 'foldable';
  }

  // 4. Phone portrait (< 640px portrait, and narrow portrait phablets < 760px)
  if (w < 640 && !isLandscape) {
    return 'phone-portrait';
  }
  if (w < 760 && !isLandscape) {
    return 'phone-portrait';
  }

  // 5. Fallback for narrow touch landscape screens slightly taller than 520px
  if (w < 760 && isLandscape) {
    return 'phone-landscape';
  }

  return 'desktop';
}

// ── Touch velocity mapping (PointerEvent.pressure + Y-axis fallback) ─────────

export type VelocityMode = 'pressure' | 'position' | 'fixed';
export type VelocityCurve = 'soft' | 'medium' | 'hard';

export interface TouchVelocityInput {
  /** 0 = top edge of pad (hardest), 1 = bottom edge of pad (softest). */
  yRatio: number;
  /** PointerEvent.pressure in [0, 1]. Ignored for mouse or unsupported 0 / 1 defaults. */
  pressure?: number | null;
  /** PointerEvent.pointerType ('touch' | 'pen' | 'mouse'). */
  pointerType?: string;
  mode?: VelocityMode;
  curve?: VelocityCurve;
  fixedVelocity?: number;
}

export interface TouchVelocityResult {
  velocity: number; // 1..127
  source: 'pressure' | 'position' | 'fixed';
  normalized: number; // 0..1 after curve
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function applyVelocityCurve(norm: number, curve: VelocityCurve): number {
  const n = clamp(norm, 0, 1);
  if (curve === 'soft') return Math.pow(n, 0.65);
  if (curve === 'hard') return Math.pow(n, 1.55);
  return n;
}

/**
 * Derives MIDI velocity (1–127) from hardware touch pressure when genuinely reported,
 * smoothly falling back to vertical hit position (top = loud, bottom = soft).
 */
export function computeTouchVelocity(input: TouchVelocityInput): TouchVelocityResult {
  const mode: VelocityMode = input.mode ?? 'pressure';
  const curve: VelocityCurve = input.curve ?? 'medium';

  if (mode === 'fixed') {
    const fixed = Math.round(clamp(input.fixedVelocity ?? 100, 1, 127));
    return { velocity: fixed, source: 'fixed', normalized: fixed / 127 };
  }

  const p = input.pressure;
  const isMouse = input.pointerType === 'mouse';
  // W3C PointerEvents: mice report 0.5 while button down; many touchscreens without force
  // sensors report 0 or 1.0 (or exactly 0.5 on some touch drivers when pointerType is touch
  // and pressure never varies — pen/force-touch report smooth values in (0, 1)).
  const hasRealPressure =
    mode === 'pressure' &&
    !isMouse &&
    typeof p === 'number' &&
    Number.isFinite(p) &&
    p > 0 &&
    p < 1;

  if (hasRealPressure) {
    const curved = applyVelocityCurve(p, curve);
    const velocity = Math.round(clamp(20 + curved * 107, 1, 127));
    return { velocity, source: 'pressure', normalized: curved };
  }

  // Position fallback: yRatio 0 (top) → 1.0 (hardest), yRatio 1 (bottom) → 0.0 (softest)
  const yNorm = 1 - clamp(Number.isFinite(input.yRatio) ? input.yRatio : 0.5, 0, 1);
  const curved = applyVelocityCurve(yNorm, curve);
  const velocity = Math.round(clamp(20 + curved * 107, 1, 127));
  return { velocity, source: 'position', normalized: curved };
}

// ── Pairing codes & shareable pairing URLs ───────────────────────────────────

const PAIRING_CODE_LENGTH = 6;
const PAIRING_CODE_RE = /^[A-Z0-9]{6}$/;

/** Strip whitespace/dashes and uppercase a user-entered pairing code. */
export function normalizePairingCode(raw: string): string {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, PAIRING_CODE_LENGTH);
}

/** Validate a 6-character pairing code (digits or uppercase alphanumeric). */
export function isValidPairingCode(code: string): boolean {
  return PAIRING_CODE_RE.test(normalizePairingCode(code));
}

/** Format a 6-character code for high-legibility display: `482913` → `482 913`. */
export function formatPairingCode(code: string): string {
  const clean = normalizePairingCode(code);
  if (clean.length <= 3) return clean;
  return `${clean.slice(0, 3)} ${clean.slice(3)}`;
}

/**
 * Generates a cryptographically strong 6-digit pairing code (e.g. "482913").
 * Uses Web Crypto when available, with a safe Math.random fallback.
 */
export function generatePairingCode(opts: { alphanumeric?: boolean } = {}): string {
  const alphabet = opts.alphanumeric ? '23456789ABCDEFGHJKLMNPQRSTUVWXYZ' : '0123456789';
  const bytes = new Uint8Array(PAIRING_CODE_LENGTH);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < PAIRING_CODE_LENGTH; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = '';
  for (let i = 0; i < PAIRING_CODE_LENGTH; i++) {
    // Avoid leading '0' in numeric mode so codes never get stripped by numeric inputs
    if (!opts.alphanumeric && i === 0) {
      out += String(1 + (bytes[i] % 9));
    } else {
      out += alphabet[bytes[i] % alphabet.length];
    }
  }
  return out;
}

/** Build a shareable pairing URL with `?studioPair=CODE` (preserving host & path). */
export function buildPairingUrl(code: string, baseHref?: string): string {
  const clean = normalizePairingCode(code);
  const fallback = typeof window !== 'undefined' && window.location?.href
    ? window.location.href
    : 'https://plajah.com/';
  try {
    const url = new URL(baseHref || fallback);
    url.searchParams.set('studioPair', clean);
    return url.toString();
  } catch {
    return `https://plajah.com/?studioPair=${encodeURIComponent(clean)}`;
  }
}

/** Extract and validate `?studioPair=CODE` from a query string or full URL. */
export function parsePairingCodeFromUrl(urlOrSearch: string): string | null {
  if (!urlOrSearch) return null;
  try {
    const search = urlOrSearch.includes('://')
      ? new URL(urlOrSearch).search
      : urlOrSearch.startsWith('?')
        ? urlOrSearch
        : urlOrSearch.includes('?')
          ? urlOrSearch.slice(urlOrSearch.indexOf('?'))
          : `?${urlOrSearch}`;
    const raw = new URLSearchParams(search).get('studioPair');
    if (!raw) return null;
    const clean = normalizePairingCode(raw);
    return isValidPairingCode(clean) ? clean : null;
  } catch {
    return null;
  }
}

// ── Minimal ISO/IEC 18004 Byte-Mode QR Code Matrix Generator (ECC Level L) ──
// Pure TypeScript with zero dependencies so the pairing QR scans on real phones.

const QR_VERSIONS_L: Array<{ ver: number; size: number; dataCw: number; ecCw: number; align: number[] }> = [
  { ver: 1, size: 21, dataCw: 19, ecCw: 7, align: [] },
  { ver: 2, size: 25, dataCw: 34, ecCw: 10, align: [6, 18] },
  { ver: 3, size: 29, dataCw: 55, ecCw: 15, align: [6, 22] },
  { ver: 4, size: 33, dataCw: 80, ecCw: 20, align: [6, 26] },
  { ver: 5, size: 37, dataCw: 108, ecCw: 26, align: [6, 30] },
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsComputeEc(data: number[], ecLen: number): number[] {
  let gen = [1];
  for (let i = 0; i < ecLen; i++) {
    const next = new Array<number>(gen.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < gen.length; j++) {
      next[j] ^= gen[j];
      next[j + 1] ^= gfMul(gen[j], factor);
    }
    gen = next;
  }
  const rem = new Array<number>(ecLen).fill(0);
  for (const byte of data) {
    const lead = byte ^ rem[0];
    rem.shift();
    rem.push(0);
    if (lead !== 0) {
      for (let i = 0; i < ecLen; i++) rem[i] ^= gfMul(gen[i + 1], lead);
    }
  }
  return rem;
}

/**
 * Generates a real scannable QR code boolean matrix (true = dark module) for URLs/codes up to 106 bytes.
 */
export function generateQrMatrix(text: string): boolean[][] {
  const bytes = Array.from(new TextEncoder().encode(text));
  const spec = QR_VERSIONS_L.find((v) => bytes.length + 2 <= v.dataCw) ?? QR_VERSIONS_L[QR_VERSIONS_L.length - 1];
  const payloadBytes = bytes.slice(0, spec.dataCw - 2);

  // Bitstream: Mode 0100 (Byte), 8-bit length, payload, terminator, pad bytes
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4);
  pushBits(payloadBytes.length, 8);
  for (const b of payloadBytes) pushBits(b, 8);
  const maxBits = spec.dataCw * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let cw = 0;
    for (let j = 0; j < 8; j++) cw = (cw << 1) | bits[i + j];
    codewords.push(cw);
  }
  let padIdx = 0;
  while (codewords.length < spec.dataCw) {
    codewords.push(padIdx % 2 === 0 ? 0xec : 0x11);
    padIdx++;
  }
  const allCodewords = [...codewords, ...rsComputeEc(codewords, spec.ecCw)];

  const n = spec.size;
  const grid: boolean[][] = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
  const reserved: boolean[][] = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));

  const setFn = (r: number, c: number, dark: boolean) => {
    if (r < 0 || r >= n || c < 0 || c >= n) return;
    grid[r][c] = dark;
    reserved[r][c] = true;
  };

  // Finder patterns + separators
  const drawFinder = (r0: number, c0: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || r >= n || c < 0 || c >= n) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onRing = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFn(r, c, inOuter && (onRing || inCore));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);

  // Timing patterns
  for (let i = 8; i < n - 8; i++) {
    setFn(6, i, i % 2 === 0);
    setFn(i, 6, i % 2 === 0);
  }

  // Alignment pattern (version >= 2)
  if (spec.align.length >= 2) {
    const center = spec.align[1];
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
        setFn(center + dr, center + dc, dark);
      }
    }
  }

  // Dark module + reserve format info strips
  setFn(4 * spec.ver + 9, 8, true);
  for (let i = 0; i < 9; i++) {
    if (!reserved[8][i]) reserved[8][i] = true;
    if (!reserved[i][8]) reserved[i][8] = true;
  }
  for (let i = 0; i < 8; i++) {
    reserved[8][n - 1 - i] = true;
    reserved[n - 1 - i][8] = true;
  }

  // Place data + EC bits in standard zig-zag with mask 0 ((r + c) % 2 === 0)
  const dataBits: number[] = [];
  for (const cw of allCodewords) {
    for (let b = 7; b >= 0; b--) dataBits.push((cw >> b) & 1);
  }
  let bitIdx = 0;
  let upward = true;
  for (let col = n - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < n; step++) {
      const r = upward ? n - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = col - dx;
        if (reserved[r][c]) continue;
        const rawBit = bitIdx < dataBits.length ? dataBits[bitIdx++] === 1 : false;
        const masked = (r + c) % 2 === 0 ? !rawBit : rawBit;
        grid[r][c] = masked;
      }
    }
    upward = !upward;
  }

  // Write format info for ECC L (01) + Mask 0 (000) -> 15-bit BCH sequence 0x77c4
  const fmt = 0x77c4;
  const fmtBit = (i: number) => ((fmt >> (14 - i)) & 1) === 1;
  const coords1: Array<[number, number]> = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  const coords2: Array<[number, number]> = [
    [n - 1, 8], [n - 2, 8], [n - 3, 8], [n - 4, 8], [n - 5, 8], [n - 6, 8], [n - 7, 8],
    [8, n - 8], [8, n - 7], [8, n - 6], [8, n - 5], [8, n - 4], [8, n - 3], [8, n - 2], [8, n - 1],
  ];
  for (let i = 0; i < 15; i++) {
    const bit = fmtBit(i);
    grid[coords1[i][0]][coords1[i][1]] = bit;
    grid[coords2[i][0]][coords2[i][1]] = bit;
  }

  return grid;
}

// ── Protocol Messages (Compact JSON + Low-Latency Binary Codec) ──────────────

export interface NoteOnMessage {
  type: 'note_on';
  /** 0..15 pad index inside bank, or -1 for keyboard/instrument note */
  pad: number;
  /** MIDI note 0..127 */
  note: number;
  /** Velocity 1..127 */
  vel: number;
  /** MEKA Group bank 0..3 */
  bank?: number;
  trackId?: string;
  ts: number;
  seq?: number;
}

export interface NoteOffMessage {
  type: 'note_off';
  pad: number;
  note: number;
  bank?: number;
  trackId?: string;
  ts: number;
  seq?: number;
}

export interface CcMessage {
  type: 'cc';
  /** MIDI CC number 0..127 (e.g. 1=Mod, 74=Cutoff, 91=Reverb, 20..27=Macros) */
  cc: number;
  /** 0..127 */
  value: number;
  label?: string;
  trackId?: string;
  ts: number;
}

export interface PitchBendMessage {
  type: 'pitch_bend';
  /** -1..+1 */
  value: number;
  trackId?: string;
  ts: number;
}

export type TransportAction =
  | 'play'
  | 'stop'
  | 'record'
  | 'bpm'
  | 'bar'
  | 'loop'
  | 'metronome'
  | 'undo'
  | 'repeat';

export interface TransportMessage {
  type: 'transport';
  action: TransportAction;
  bpm?: number;
  bar?: number;
  beats?: number;
  running?: boolean;
  recording?: boolean;
  loopOn?: boolean;
  metronomeOn?: boolean;
  repeatRate?: number; // 0 = off, else beats per hit (0.5, 0.25, 0.125)
  ts: number;
}

export interface MixerTrackSnapshot {
  id: string;
  name: string;
  color: string;
  kind: 'group' | 'track' | 'master';
  gainDb: number;
  pan: number;
  mute: boolean;
  solo: boolean;
  level?: number; // 0..1 meter
}

export interface MixerStateMessage {
  type: 'mixer_state';
  projectName?: string;
  keyLabel?: string;
  bpm: number;
  bar: number;
  beats: number;
  running: boolean;
  recording: boolean;
  loopOn?: boolean;
  metronomeOn?: boolean;
  activeBank?: number;
  padNames?: string[];
  tracks: MixerTrackSnapshot[];
  markers?: Array<{ id: string; title: string; startBeats: number; color: string }>;
  lyrics?: Array<{ id: string; bar: number; text: string }>;
  chords?: string[];
  ts: number;
}

export interface MixerSetMessage {
  type: 'mixer_set';
  targetId: string;
  kind: 'group' | 'track' | 'master';
  gainDb?: number;
  pan?: number;
  mute?: boolean;
  solo?: boolean;
  ts: number;
}

export interface HeldHeartbeatMessage {
  type: 'held_heartbeat';
  pads: number[];
  notes: number[];
  ts: number;
}

export interface PingMessage {
  type: 'ping';
  id: number;
  t0: number;
}

export interface PongMessage {
  type: 'pong';
  id: number;
  t0: number;
  t1: number;
}

export interface HelloMessage {
  type: 'hello';
  deviceName: string;
  role: StudioLinkRole;
  projectName?: string;
  ts: number;
}

export type StudioLinkMessage =
  | NoteOnMessage
  | NoteOffMessage
  | CcMessage
  | PitchBendMessage
  | TransportMessage
  | MixerStateMessage
  | MixerSetMessage
  | HeldHeartbeatMessage
  | PingMessage
  | PongMessage
  | HelloMessage;

// Binary packet opcodes (Version 1, magic 0xC4 = "Chora")
const BIN_MAGIC = 0xc4;
const OP_NOTE_ON = 1;
const OP_NOTE_OFF = 2;
const OP_CC = 3;
const OP_PITCH_BEND = 4;
const OP_PING = 5;
const OP_PONG = 6;

/**
 * Encodes hot-path realtime MIDI/ping messages into compact 8–22 byte binary frames
 * for ultra-low-latency WebRTC DataChannel transmission. Returns null for richer
 * state messages (which use compact JSON).
 */
export function encodeBinaryMidiMessage(msg: StudioLinkMessage): Uint8Array | null {
  if (msg.type === 'note_on' && !msg.trackId) {
    const buf = new Uint8Array(12);
    const dv = new DataView(buf.buffer);
    buf[0] = BIN_MAGIC;
    buf[1] = OP_NOTE_ON;
    buf[2] = msg.pad < 0 ? 255 : clamp(Math.round(msg.pad), 0, 15);
    buf[3] = clamp(Math.round(msg.note), 0, 127);
    buf[4] = clamp(Math.round(msg.vel), 1, 127);
    buf[5] = clamp(Math.round(msg.bank ?? 0), 0, 15);
    dv.setUint16(6, (msg.seq ?? 0) & 0xffff, true);
    dv.setUint32(8, Math.round(msg.ts) >>> 0, true);
    return buf;
  }
  if (msg.type === 'note_off' && !msg.trackId) {
    const buf = new Uint8Array(12);
    const dv = new DataView(buf.buffer);
    buf[0] = BIN_MAGIC;
    buf[1] = OP_NOTE_OFF;
    buf[2] = msg.pad < 0 ? 255 : clamp(Math.round(msg.pad), 0, 15);
    buf[3] = clamp(Math.round(msg.note), 0, 127);
    buf[4] = 0;
    buf[5] = clamp(Math.round(msg.bank ?? 0), 0, 15);
    dv.setUint16(6, (msg.seq ?? 0) & 0xffff, true);
    dv.setUint32(8, Math.round(msg.ts) >>> 0, true);
    return buf;
  }
  if (msg.type === 'cc' && !msg.trackId && !msg.label) {
    const buf = new Uint8Array(8);
    const dv = new DataView(buf.buffer);
    buf[0] = BIN_MAGIC;
    buf[1] = OP_CC;
    buf[2] = clamp(Math.round(msg.cc), 0, 127);
    buf[3] = clamp(Math.round(msg.value), 0, 127);
    dv.setUint32(4, Math.round(msg.ts) >>> 0, true);
    return buf;
  }
  if (msg.type === 'pitch_bend' && !msg.trackId) {
    const buf = new Uint8Array(8);
    const dv = new DataView(buf.buffer);
    buf[0] = BIN_MAGIC;
    buf[1] = OP_PITCH_BEND;
    const raw14 = Math.round(clamp((msg.value + 1) * 0.5, 0, 1) * 16383);
    dv.setUint16(2, raw14, true);
    dv.setUint32(4, Math.round(msg.ts) >>> 0, true);
    return buf;
  }
  if (msg.type === 'ping') {
    const buf = new Uint8Array(14);
    const dv = new DataView(buf.buffer);
    buf[0] = BIN_MAGIC;
    buf[1] = OP_PING;
    dv.setUint32(2, msg.id >>> 0, true);
    dv.setFloat64(6, msg.t0, true);
    return buf;
  }
  if (msg.type === 'pong') {
    const buf = new Uint8Array(22);
    const dv = new DataView(buf.buffer);
    buf[0] = BIN_MAGIC;
    buf[1] = OP_PONG;
    dv.setUint32(2, msg.id >>> 0, true);
    dv.setFloat64(6, msg.t0, true);
    dv.setFloat64(14, msg.t1, true);
    return buf;
  }
  return null;
}

/** Decodes a binary Chora Wireless MIDI packet back into a structured StudioLinkMessage. */
export function decodeBinaryMidiMessage(input: Uint8Array | ArrayBuffer): StudioLinkMessage | null {
  const buf = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (buf.byteLength < 8 || buf[0] !== BIN_MAGIC) return null;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const op = buf[1];
  if (op === OP_NOTE_ON && buf.byteLength >= 12) {
    return {
      type: 'note_on',
      pad: buf[2] === 255 ? -1 : buf[2],
      note: buf[3],
      vel: Math.max(1, Math.min(127, buf[4])),
      bank: buf[5],
      seq: dv.getUint16(6, true),
      ts: dv.getUint32(8, true),
    };
  }
  if (op === OP_NOTE_OFF && buf.byteLength >= 12) {
    return {
      type: 'note_off',
      pad: buf[2] === 255 ? -1 : buf[2],
      note: buf[3],
      bank: buf[5],
      seq: dv.getUint16(6, true),
      ts: dv.getUint32(8, true),
    };
  }
  if (op === OP_CC && buf.byteLength >= 8) {
    return {
      type: 'cc',
      cc: buf[2],
      value: buf[3],
      ts: dv.getUint32(4, true),
    };
  }
  if (op === OP_PITCH_BEND && buf.byteLength >= 8) {
    const raw14 = dv.getUint16(2, true);
    return {
      type: 'pitch_bend',
      value: Math.round(((raw14 / 16383) * 2 - 1) * 1000) / 1000,
      ts: dv.getUint32(4, true),
    };
  }
  if (op === OP_PING && buf.byteLength >= 14) {
    return {
      type: 'ping',
      id: dv.getUint32(2, true),
      t0: dv.getFloat64(6, true),
    };
  }
  if (op === OP_PONG && buf.byteLength >= 22) {
    return {
      type: 'pong',
      id: dv.getUint32(2, true),
      t0: dv.getFloat64(6, true),
      t1: dv.getFloat64(14, true),
    };
  }
  return null;
}

/** Compact JSON wire serialization (short keys for low payload overhead over JSON channels/relay). */
export function encodeWireMessage(msg: StudioLinkMessage): string {
  switch (msg.type) {
    case 'note_on':
      return JSON.stringify({
        t: 'no', p: msg.pad, n: msg.note, v: msg.vel,
        ...(msg.bank ? { b: msg.bank } : {}),
        ...(msg.trackId ? { k: msg.trackId } : {}),
        ...(msg.seq !== undefined ? { s: msg.seq } : {}),
        ts: Math.round(msg.ts),
      });
    case 'note_off':
      return JSON.stringify({
        t: 'nf', p: msg.pad, n: msg.note,
        ...(msg.bank ? { b: msg.bank } : {}),
        ...(msg.trackId ? { k: msg.trackId } : {}),
        ...(msg.seq !== undefined ? { s: msg.seq } : {}),
        ts: Math.round(msg.ts),
      });
    case 'cc':
      return JSON.stringify({
        t: 'cc', c: msg.cc, v: msg.value,
        ...(msg.label ? { l: msg.label } : {}),
        ...(msg.trackId ? { k: msg.trackId } : {}),
        ts: Math.round(msg.ts),
      });
    case 'pitch_bend':
      return JSON.stringify({
        t: 'pb', v: Math.round(msg.value * 1000) / 1000,
        ...(msg.trackId ? { k: msg.trackId } : {}),
        ts: Math.round(msg.ts),
      });
    case 'transport':
      return JSON.stringify({
        t: 'tr', a: msg.action,
        ...(msg.bpm !== undefined ? { bpm: msg.bpm } : {}),
        ...(msg.bar !== undefined ? { bar: msg.bar } : {}),
        ...(msg.beats !== undefined ? { bts: msg.beats } : {}),
        ...(msg.running !== undefined ? { run: msg.running } : {}),
        ...(msg.recording !== undefined ? { rec: msg.recording } : {}),
        ...(msg.loopOn !== undefined ? { lp: msg.loopOn } : {}),
        ...(msg.metronomeOn !== undefined ? { met: msg.metronomeOn } : {}),
        ...(msg.repeatRate !== undefined ? { rr: msg.repeatRate } : {}),
        ts: Math.round(msg.ts),
      });
    case 'mixer_state':
      return JSON.stringify({ t: 'ms', ...msg });
    case 'mixer_set':
      return JSON.stringify({
        t: 'mx', id: msg.targetId, kd: msg.kind,
        ...(msg.gainDb !== undefined ? { db: Math.round(msg.gainDb * 10) / 10 } : {}),
        ...(msg.pan !== undefined ? { pn: Math.round(msg.pan * 100) / 100 } : {}),
        ...(msg.mute !== undefined ? { m: msg.mute } : {}),
        ...(msg.solo !== undefined ? { s: msg.solo } : {}),
        ts: Math.round(msg.ts),
      });
    case 'held_heartbeat':
      return JSON.stringify({ t: 'hh', p: msg.pads, n: msg.notes, ts: Math.round(msg.ts) });
    case 'ping':
      return JSON.stringify({ t: 'pi', id: msg.id, t0: msg.t0 });
    case 'pong':
      return JSON.stringify({ t: 'po', id: msg.id, t0: msg.t0, t1: msg.t1 });
    case 'hello':
      return JSON.stringify({ t: 'hi', d: msg.deviceName, r: msg.role, pn: msg.projectName, ts: Math.round(msg.ts) });
  }
}

/** Decodes either a binary frame (Uint8Array / ArrayBuffer) or compact JSON wire string. */
export function decodeWireMessage(raw: string | Uint8Array | ArrayBuffer | Record<string, unknown>): StudioLinkMessage | null {
  if (raw instanceof Uint8Array || raw instanceof ArrayBuffer) {
    return decodeBinaryMidiMessage(raw);
  }
  let o: any;
  if (typeof raw === 'string') {
    try { o = JSON.parse(raw); } catch { return null; }
  } else if (raw && typeof raw === 'object') {
    o = raw;
  } else {
    return null;
  }
  if (!o || typeof o !== 'object') return null;

  const tag = o.t ?? o.type;
  switch (tag) {
    case 'no':
    case 'note_on': {
      const pad = Number(o.p ?? o.pad ?? -1);
      const note = Number(o.n ?? o.note ?? 60);
      const vel = clamp(Math.round(Number(o.v ?? o.vel ?? 100)), 1, 127);
      if (!Number.isFinite(pad) || !Number.isFinite(note)) return null;
      return {
        type: 'note_on',
        pad: Math.round(pad),
        note: clamp(Math.round(note), 0, 127),
        vel,
        ...(o.b !== undefined || o.bank !== undefined ? { bank: clamp(Math.round(Number(o.b ?? o.bank)), 0, 15) } : {}),
        ...(typeof (o.k ?? o.trackId) === 'string' ? { trackId: String(o.k ?? o.trackId) } : {}),
        ...(o.s !== undefined || o.seq !== undefined ? { seq: Number(o.s ?? o.seq) } : {}),
        ts: Number(o.ts ?? 0),
      };
    }
    case 'nf':
    case 'note_off': {
      const pad = Number(o.p ?? o.pad ?? -1);
      const note = Number(o.n ?? o.note ?? 60);
      if (!Number.isFinite(pad) || !Number.isFinite(note)) return null;
      return {
        type: 'note_off',
        pad: Math.round(pad),
        note: clamp(Math.round(note), 0, 127),
        ...(o.b !== undefined || o.bank !== undefined ? { bank: clamp(Math.round(Number(o.b ?? o.bank)), 0, 15) } : {}),
        ...(typeof (o.k ?? o.trackId) === 'string' ? { trackId: String(o.k ?? o.trackId) } : {}),
        ...(o.s !== undefined || o.seq !== undefined ? { seq: Number(o.s ?? o.seq) } : {}),
        ts: Number(o.ts ?? 0),
      };
    }
    case 'cc': {
      const cc = Number(o.c ?? o.cc);
      const value = Number(o.v ?? o.value);
      if (!Number.isFinite(cc) || !Number.isFinite(value)) return null;
      return {
        type: 'cc',
        cc: clamp(Math.round(cc), 0, 127),
        value: clamp(Math.round(value), 0, 127),
        ...(typeof (o.l ?? o.label) === 'string' ? { label: String(o.l ?? o.label) } : {}),
        ...(typeof (o.k ?? o.trackId) === 'string' ? { trackId: String(o.k ?? o.trackId) } : {}),
        ts: Number(o.ts ?? 0),
      };
    }
    case 'pb':
    case 'pitch_bend': {
      const value = Number(o.v ?? o.value);
      if (!Number.isFinite(value)) return null;
      return {
        type: 'pitch_bend',
        value: clamp(value, -1, 1),
        ...(typeof (o.k ?? o.trackId) === 'string' ? { trackId: String(o.k ?? o.trackId) } : {}),
        ts: Number(o.ts ?? 0),
      };
    }
    case 'tr':
    case 'transport': {
      const action = (o.a ?? o.action) as TransportAction;
      if (!action) return null;
      return {
        type: 'transport',
        action,
        ...(o.bpm !== undefined ? { bpm: Number(o.bpm) } : {}),
        ...(o.bar !== undefined ? { bar: Number(o.bar) } : {}),
        ...(o.bts !== undefined || o.beats !== undefined ? { beats: Number(o.bts ?? o.beats) } : {}),
        ...(o.run !== undefined || o.running !== undefined ? { running: Boolean(o.run ?? o.running) } : {}),
        ...(o.rec !== undefined || o.recording !== undefined ? { recording: Boolean(o.rec ?? o.recording) } : {}),
        ...(o.lp !== undefined || o.loopOn !== undefined ? { loopOn: Boolean(o.lp ?? o.loopOn) } : {}),
        ...(o.met !== undefined || o.metronomeOn !== undefined ? { metronomeOn: Boolean(o.met ?? o.metronomeOn) } : {}),
        ...(o.rr !== undefined || o.repeatRate !== undefined ? { repeatRate: Number(o.rr ?? o.repeatRate) } : {}),
        ts: Number(o.ts ?? 0),
      };
    }
    case 'ms':
    case 'mixer_state':
      return {
        type: 'mixer_state',
        ...(typeof o.projectName === 'string' ? { projectName: o.projectName } : {}),
        ...(typeof o.keyLabel === 'string' ? { keyLabel: o.keyLabel } : {}),
        bpm: Number(o.bpm ?? 120),
        bar: Number(o.bar ?? 1),
        beats: Number(o.beats ?? 0),
        running: Boolean(o.running),
        recording: Boolean(o.recording),
        ...(o.loopOn !== undefined ? { loopOn: Boolean(o.loopOn) } : {}),
        ...(o.metronomeOn !== undefined ? { metronomeOn: Boolean(o.metronomeOn) } : {}),
        ...(o.activeBank !== undefined ? { activeBank: Number(o.activeBank) } : {}),
        ...(Array.isArray(o.padNames) ? { padNames: o.padNames.map(String) } : {}),
        tracks: Array.isArray(o.tracks) ? o.tracks : [],
        ...(Array.isArray(o.markers) ? { markers: o.markers } : {}),
        ...(Array.isArray(o.lyrics) ? { lyrics: o.lyrics } : {}),
        ...(Array.isArray(o.chords) ? { chords: o.chords.map(String) } : {}),
        ts: Number(o.ts ?? 0),
      };
    case 'mx':
    case 'mixer_set': {
      const targetId = String(o.id ?? o.targetId ?? '');
      const kind = (o.kd ?? o.kind ?? 'track') as 'group' | 'track' | 'master';
      if (!targetId) return null;
      return {
        type: 'mixer_set',
        targetId,
        kind,
        ...(o.db !== undefined || o.gainDb !== undefined ? { gainDb: Number(o.db ?? o.gainDb) } : {}),
        ...(o.pn !== undefined || o.pan !== undefined ? { pan: Number(o.pn ?? o.pan) } : {}),
        ...(o.m !== undefined || o.mute !== undefined ? { mute: Boolean(o.m ?? o.mute) } : {}),
        ...(o.s !== undefined || o.solo !== undefined ? { solo: Boolean(o.s ?? o.solo) } : {}),
        ts: Number(o.ts ?? 0),
      };
    }
    case 'hh':
    case 'held_heartbeat':
      return {
        type: 'held_heartbeat',
        pads: Array.isArray(o.p ?? o.pads) ? (o.p ?? o.pads).map(Number) : [],
        notes: Array.isArray(o.n ?? o.notes) ? (o.n ?? o.notes).map(Number) : [],
        ts: Number(o.ts ?? 0),
      };
    case 'pi':
    case 'ping':
      return { type: 'ping', id: Number(o.id ?? 0), t0: Number(o.t0 ?? 0) };
    case 'po':
    case 'pong':
      return { type: 'pong', id: Number(o.id ?? 0), t0: Number(o.t0 ?? 0), t1: Number(o.t1 ?? 0) };
    case 'hi':
    case 'hello':
      return {
        type: 'hello',
        deviceName: String(o.d ?? o.deviceName ?? 'Device'),
        role: (o.r ?? o.role ?? 'controller') as StudioLinkRole,
        projectName: typeof (o.pn ?? o.projectName) === 'string' ? String(o.pn ?? o.projectName) : undefined,
        ts: Number(o.ts ?? 0),
      };
    default:
      return null;
  }
}

// ── RTT Latency & Timing Offset Estimator ────────────────────────────────────

export interface RttSample {
  rttMs: number;
  oneWayMs: number;
  offsetMs: number;
  at: number;
}

export class LatencyEstimator {
  private readonly window: RttSample[] = [];
  private readonly maxSamples: number;

  constructor(maxSamples = 12) {
    this.maxSamples = Math.max(3, maxSamples);
  }

  /**
   * Records a ping/pong exchange:
   *   t0 = sender timestamp when ping left
   *   t1 = remote timestamp when ping arrived / pong left
   *   t2 = sender timestamp when pong arrived back
   */
  recordPong(t0: number, t1: number, t2: number): RttSample | null {
    const rttMs = t2 - t0;
    if (!Number.isFinite(rttMs) || rttMs < 0 || rttMs > 10_000) return null;
    const sample: RttSample = {
      rttMs,
      oneWayMs: rttMs / 2,
      offsetMs: ((t1 - t0) + (t1 - t2)) / 2,
      at: t2,
    };
    this.window.push(sample);
    if (this.window.length > this.maxSamples) this.window.shift();
    return sample;
  }

  get samples(): readonly RttSample[] {
    return this.window;
  }

  /** Median RTT in ms (rounded) — immune to single Wi-Fi spike outliers. */
  get rttMs(): number | null {
    if (!this.window.length) return null;
    const sorted = this.window.map((s) => s.rttMs).sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const med = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
    return Math.round(med * 10) / 10;
  }

  /** Estimated one-way latency in ms. */
  get oneWayMs(): number | null {
    const r = this.rttMs;
    return r === null ? null : Math.round((r / 2) * 10) / 10;
  }

  /** Best NTP-style clock offset from the lowest-RTT sample in the window. */
  get clockOffsetMs(): number {
    if (!this.window.length) return 0;
    let best = this.window[0];
    for (const s of this.window) if (s.rttMs < best.rttMs) best = s;
    return Math.round(best.offsetMs * 10) / 10;
  }

  /** Jitter (mean absolute deviation of RTT samples in ms). */
  get jitterMs(): number {
    const med = this.rttMs;
    if (med === null || this.window.length < 2) return 0;
    const sum = this.window.reduce((acc, s) => acc + Math.abs(s.rttMs - med), 0);
    return Math.round((sum / this.window.length) * 10) / 10;
  }

  get quality(): 'direct' | 'good' | 'fair' | 'slow' | 'unknown' {
    const r = this.rttMs;
    if (r === null) return 'unknown';
    if (r <= 25) return 'direct';
    if (r <= 60) return 'good';
    if (r <= 140) return 'fair';
    return 'slow';
  }

  reset(): void {
    this.window.length = 0;
  }
}

/**
 * Computes a robust median timing offset from the 8-tap click calibration flow
 * (trims extreme outliers when >= 5 taps are collected).
 */
export function computeTapTimingOffsetMs(tapErrorsMs: number[]): number {
  const valid = tapErrorsMs.filter((n) => Number.isFinite(n) && Math.abs(n) <= 400);
  if (!valid.length) return 0;
  const sorted = [...valid].sort((a, b) => a - b);
  const trimmed = sorted.length >= 5 ? sorted.slice(1, -1) : sorted;
  const avg = trimmed.reduce((a, b) => a + b, 0) / trimmed.length;
  return Math.round(avg);
}

// ── WebMIDI Output Bridge (Host → External DAW / Hardware Synth) ─────────────

export interface WebMidiPortInfo {
  id: string;
  name: string;
  manufacturer?: string;
}

export class StudioWebMidiOut {
  private access: MIDIAccess | null = null;
  private enabled = false;
  private selectedPortId: string | null = null; // null = broadcast to all connected outputs

  get supported(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (on && !this.access) void this.init();
  }

  setPort(portId: string | null): void {
    this.selectedPortId = portId;
  }

  getSelectedPort(): string | null {
    return this.selectedPortId;
  }

  async init(): Promise<WebMidiPortInfo[]> {
    if (!this.supported) return [];
    if (!this.access) {
      try {
        this.access = await navigator.requestMIDIAccess({ sysex: false });
        this.access.outputs.forEach((o) => {
          if (o.state === 'connected' && o.connection === 'closed') void o.open?.();
        });
      } catch {
        return [];
      }
    }
    return this.listOutputs();
  }

  listOutputs(): WebMidiPortInfo[] {
    if (!this.access) return [];
    const list: WebMidiPortInfo[] = [];
    this.access.outputs.forEach((o) => {
      if (o.state === 'connected') {
        list.push({ id: o.id, name: o.name || o.id, manufacturer: o.manufacturer || undefined });
      }
    });
    return list;
  }

  private sendRaw(bytes: number[]): boolean {
    if (!this.enabled || !this.access) return false;
    let sent = false;
    this.access.outputs.forEach((o) => {
      if (o.state !== 'connected') return;
      if (this.selectedPortId && o.id !== this.selectedPortId) return;
      try {
        o.send(bytes);
        sent = true;
      } catch {
        /* ignore closed port */
      }
    });
    return sent;
  }

  sendNoteOn(note: number, velocity: number, channel = 0): boolean {
    return this.sendRaw([
      0x90 | (channel & 0x0f),
      clamp(Math.round(note), 0, 127),
      clamp(Math.round(velocity), 1, 127),
    ]);
  }

  sendNoteOff(note: number, channel = 0): boolean {
    return this.sendRaw([0x80 | (channel & 0x0f), clamp(Math.round(note), 0, 127), 0]);
  }

  sendCc(cc: number, value: number, channel = 0): boolean {
    return this.sendRaw([
      0xb0 | (channel & 0x0f),
      clamp(Math.round(cc), 0, 127),
      clamp(Math.round(value), 0, 127),
    ]);
  }

  sendPitchBend(bendMinus1To1: number, channel = 0): boolean {
    const raw14 = Math.round(clamp((bendMinus1To1 + 1) * 0.5, 0, 1) * 16383);
    return this.sendRaw([0xe0 | (channel & 0x0f), raw14 & 0x7f, (raw14 >> 7) & 0x7f]);
  }

  panic(): void {
    for (let ch = 0; ch < 16; ch++) this.sendRaw([0xb0 | ch, 123, 0]);
  }
}

// ── Live Multi-Transport Link (WebRTC DataChannel + Firestore Relay + Local) ─

export type StudioLinkRole = 'host' | 'controller' | 'companion';
export type StudioLinkTransportKind = 'disconnected' | 'connecting' | 'local' | 'webrtc' | 'relay';

export interface ConnectedStudioPeer {
  id: string;
  deviceName: string;
  role: StudioLinkRole;
  transport: StudioLinkTransportKind;
  rttMs: number | null;
  lastSeenAt: number;
}

export interface StudioLinkStatus {
  roomCode: string;
  role: StudioLinkRole;
  transport: StudioLinkTransportKind;
  rttMs: number | null;
  oneWayMs: number | null;
  jitterMs: number;
  peers: ConnectedStudioPeer[];
  signalingCollection: string;
  error?: string | null;
}

export interface WirelessStudioLinkOptions {
  role: StudioLinkRole;
  roomCode?: string;
  deviceName?: string;
  projectName?: string;
  /** Primary Firestore room signaling collection (default 'studio_remote_rooms'). */
  collectionName?: string;
  /** ICE timeout before automatic Firestore relay fallback (ms, default 6500). */
  iceFallbackMs?: number;
  onMessage?: (peerId: string, msg: StudioLinkMessage) => void;
  onStatus?: (status: StudioLinkStatus) => void;
  /** Called on the host if a held pad/note times out without a note_off or heartbeat. */
  onStaleRelease?: (peerId: string, pads: number[], notes: number[]) => void;
}

interface ActiveRtcPeer {
  pc: RTCPeerConnection;
  padsDc: RTCDataChannel | null; // unordered, maxRetransmits: 0
  ctrlDc: RTCDataChannel | null; // reliable ordered
  polite: boolean;
  makingOffer: boolean;
  unsubs: Array<() => void>;
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Studio Device';
  const ua = navigator.userAgent || '';
  if (/Pixel/i.test(ua)) return 'Pixel Phone';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android Device';
  if (/Mac/i.test(ua)) return 'Studio Mac';
  if (/Windows/i.test(ua)) return 'Studio PC';
  return 'Chora Studio';
}

export class WirelessStudioLink {
  readonly roomCode: string;
  readonly role: StudioLinkRole;
  readonly selfId: string;
  readonly deviceName: string;
  readonly latency = new LatencyEstimator(12);
  readonly midiOut = new StudioWebMidiOut();

  private opts: WirelessStudioLinkOptions;
  private collectionName: string;
  private transport: StudioLinkTransportKind = 'disconnected';
  private error: string | null = null;
  private closed = false;
  private seq = 0;
  private pingId = 0;
  private bc: BroadcastChannel | null = null;
  private rtcPeers = new Map<string, ActiveRtcPeer>();
  private peers = new Map<string, ConnectedStudioPeer>();
  private unsubs: Array<() => void> = [];
  private timers: Array<ReturnType<typeof setInterval | typeof setTimeout>> = [];
  private wakeLock: { release?: () => Promise<void> } | null = null;
  private relayWriteFn: ((msg: StudioLinkMessage) => void) | null = null;
  private relayActive = false;
  private relaySeenIds = new Set<string>();

  // Controller-side held state for 500ms heartbeat; Host-side watchdog so notes never stick.
  private localHeldPads = new Set<number>();
  private localHeldNotes = new Set<number>();
  private remoteHeld = new Map<string, { pads: Set<number>; notes: Set<number>; at: number }>();

  constructor(opts: WirelessStudioLinkOptions) {
    this.opts = opts;
    this.role = opts.role;
    this.roomCode = normalizePairingCode(opts.roomCode || '') || generatePairingCode();
    this.selfId = `${opts.role}_${Math.random().toString(36).slice(2, 10)}`;
    this.deviceName = opts.deviceName || detectDeviceLabel();
    this.collectionName = opts.collectionName || 'studio_remote_rooms';
  }

  get pairingUrl(): string {
    return buildPairingUrl(this.roomCode);
  }

  getStatus(): StudioLinkStatus {
    return {
      roomCode: this.roomCode,
      role: this.role,
      transport: this.transport,
      rttMs: this.latency.rttMs,
      oneWayMs: this.latency.oneWayMs,
      jitterMs: this.latency.jitterMs,
      peers: [...this.peers.values()],
      signalingCollection: this.collectionName,
      error: this.error,
    };
  }

  private emitStatus(): void {
    this.opts.onStatus?.(this.getStatus());
  }

  /** Start hosting or joining the wireless studio room. */
  async start(): Promise<void> {
    if (this.closed) return;
    this.transport = 'connecting';
    this.error = null;
    this.emitStatus();

    // Keep screen awake on controller / companion devices while linked.
    if (this.role !== 'host' && typeof navigator !== 'undefined' && (navigator as any).wakeLock?.request) {
      try {
        this.wakeLock = await (navigator as any).wakeLock.request('screen');
      } catch {
        /* wake lock optional */
      }
    }

    // 1. Instant same-origin local channel (two browser tabs / split-screen on one device)
    this.startBroadcastChannel();

    // 2. WebRTC DataChannel (dual 'pads' + 'ctrl') over Firestore signaling + automatic relay fallback
    void this.startSignalingAndWebRtc();

    // 3. Periodic ping/pong + held-pad heartbeat + host stuck-note watchdog
    this.timers.push(setInterval(() => {
      if (this.closed) return;
      if (this.peers.size > 0 || this.transport === 'webrtc' || this.transport === 'local' || this.transport === 'relay') {
        this.send({ type: 'ping', id: ++this.pingId, t0: nowMs() }, 'ctrl');
      }
    }, 1500));

    this.timers.push(setInterval(() => {
      if (this.closed) return;
      if (this.role !== 'host' && (this.localHeldPads.size > 0 || this.localHeldNotes.size > 0)) {
        this.send({
          type: 'held_heartbeat',
          pads: [...this.localHeldPads],
          notes: [...this.localHeldNotes],
          ts: nowMs(),
        }, 'ctrl');
      }
      if (this.role === 'host') {
        const now = nowMs();
        for (const [peerId, held] of this.remoteHeld.entries()) {
          if ((held.pads.size > 0 || held.notes.size > 0) && now - held.at > 1800) {
            const pads = [...held.pads];
            const notes = [...held.notes];
            held.pads.clear();
            held.notes.clear();
            this.opts.onStaleRelease?.(peerId, pads, notes);
          }
        }
      }
    }, 500));
  }

  async stop(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    for (const t of this.timers) {
      clearInterval(t as ReturnType<typeof setInterval>);
      clearTimeout(t as ReturnType<typeof setTimeout>);
    }
    this.timers = [];
    for (const u of this.unsubs) {
      try { u(); } catch { /* ignore */ }
    }
    this.unsubs = [];
    for (const peer of this.rtcPeers.values()) {
      peer.unsubs.forEach((u) => { try { u(); } catch { /* ignore */ } });
      try { peer.padsDc?.close(); } catch { /* ignore */ }
      try { peer.ctrlDc?.close(); } catch { /* ignore */ }
      try { peer.pc.close(); } catch { /* ignore */ }
    }
    this.rtcPeers.clear();
    try { this.bc?.close(); } catch { /* ignore */ }
    this.bc = null;
    try { await this.wakeLock?.release?.(); } catch { /* ignore */ }
    this.wakeLock = null;
    this.peers.clear();
    this.localHeldPads.clear();
    this.localHeldNotes.clear();
    this.remoteHeld.clear();
    this.transport = 'disconnected';
    this.emitStatus();
  }

  // ── High-level send helpers ────────────────────────────────────────────────

  sendNoteOn(pad: number, note: number, vel: number, extra?: { bank?: number; trackId?: string }): void {
    if (pad >= 0) this.localHeldPads.add(pad);
    else this.localHeldNotes.add(note);
    this.send({
      type: 'note_on',
      pad,
      note,
      vel: clamp(Math.round(vel), 1, 127),
      bank: extra?.bank,
      trackId: extra?.trackId,
      seq: ++this.seq,
      ts: nowMs(),
    }, 'pads');
  }

  /**
   * Sends note-off on the fast unordered channel, then re-sends 18ms later + mirrors on 'ctrl'
   * so dropped UDP packets never leave a stuck note.
   */
  sendNoteOff(pad: number, note: number, extra?: { bank?: number; trackId?: string }): void {
    if (pad >= 0) this.localHeldPads.delete(pad);
    else this.localHeldNotes.delete(note);
    const msg: NoteOffMessage = {
      type: 'note_off',
      pad,
      note,
      bank: extra?.bank,
      trackId: extra?.trackId,
      seq: ++this.seq,
      ts: nowMs(),
    };
    this.send(msg, 'pads');
    this.send(msg, 'ctrl');
    const retry = setTimeout(() => {
      if (!this.closed) this.send(msg, 'pads');
    }, 18);
    this.timers.push(retry);
  }

  sendCc(cc: number, value: number, extra?: { label?: string; trackId?: string }): void {
    this.send({
      type: 'cc',
      cc: clamp(Math.round(cc), 0, 127),
      value: clamp(Math.round(value), 0, 127),
      label: extra?.label,
      trackId: extra?.trackId,
      ts: nowMs(),
    }, 'pads');
  }

  sendPitchBend(value: number, trackId?: string): void {
    this.send({
      type: 'pitch_bend',
      value: clamp(value, -1, 1),
      trackId,
      ts: nowMs(),
    }, 'pads');
  }

  sendTransport(action: TransportAction, patch: Partial<Omit<TransportMessage, 'type' | 'action' | 'ts'>> = {}): void {
    this.send({ type: 'transport', action, ...patch, ts: nowMs() }, 'ctrl');
  }

  sendMixerState(state: Omit<MixerStateMessage, 'type' | 'ts'>): void {
    this.send({ type: 'mixer_state', ...state, ts: nowMs() }, 'ctrl');
  }

  sendMixerSet(patch: Omit<MixerSetMessage, 'type' | 'ts'>): void {
    this.send({ type: 'mixer_set', ...patch, ts: nowMs() }, 'ctrl');
  }

  /** Sends a protocol message over the best active transport (WebRTC -> Local -> Firestore Relay). */
  send(msg: StudioLinkMessage, channel: 'pads' | 'ctrl' = 'ctrl'): void {
    if (this.closed) return;
    let sentDirect = false;

    // 1. WebRTC DataChannel (binary for hot-path MIDI/ping, compact JSON for state)
    const bin = encodeBinaryMidiMessage(msg);
    const wireJson = bin ? null : encodeWireMessage(msg);

    for (const peer of this.rtcPeers.values()) {
      const primary = channel === 'pads' ? (peer.padsDc ?? peer.ctrlDc) : (peer.ctrlDc ?? peer.padsDc);
      if (primary && primary.readyState === 'open') {
        try {
          if (bin) primary.send(bin);
          else primary.send(wireJson!);
          sentDirect = true;
        } catch {
          /* try fallback */
        }
      }
    }

    // 2. Local BroadcastChannel (zero-latency same-origin tab pair)
    if (this.bc) {
      try {
        this.bc.postMessage({ from: this.selfId, wire: wireJson ?? encodeWireMessage(msg) });
        if (this.transport === 'local') sentDirect = true;
      } catch {
        /* ignore */
      }
    }

    // 3. Firestore relay fallback (activated when ICE fails / times out)
    if (!sentDirect && this.relayActive && this.relayWriteFn) {
      this.relayWriteFn(msg);
    }
  }

  // ── Inbound message handling ───────────────────────────────────────────────

  private handleInbound(peerId: string, raw: string | Uint8Array | ArrayBuffer, via: StudioLinkTransportKind): void {
    if (this.closed || peerId === this.selfId) return;
    const msg = decodeWireMessage(raw);
    if (!msg) return;

    const now = nowMs();
    const existing = this.peers.get(peerId);
    if (!existing) {
      this.peers.set(peerId, {
        id: peerId,
        deviceName: msg.type === 'hello' ? msg.deviceName : 'Linked Device',
        role: msg.type === 'hello' ? msg.role : (this.role === 'host' ? 'controller' : 'host'),
        transport: via,
        rttMs: this.latency.rttMs,
        lastSeenAt: now,
      });
      if (this.transport === 'connecting' || (this.transport === 'relay' && via === 'webrtc')) {
        this.transport = via;
      }
      // Greet new peer immediately so both sides know device names & roles
      this.send({
        type: 'hello',
        deviceName: this.deviceName,
        role: this.role,
        projectName: this.opts.projectName,
        ts: now,
      }, 'ctrl');
      this.emitStatus();
    } else {
      existing.lastSeenAt = now;
      existing.transport = via;
      if (msg.type === 'hello') {
        existing.deviceName = msg.deviceName;
        existing.role = msg.role;
        this.emitStatus();
      }
    }

    // Handle internal protocol messages (ping/pong, held heartbeat)
    if (msg.type === 'ping') {
      this.send({ type: 'pong', id: msg.id, t0: msg.t0, t1: now }, 'ctrl');
      return;
    }
    if (msg.type === 'pong') {
      const sample = this.latency.recordPong(msg.t0, msg.t1, now);
      if (sample) {
        const p = this.peers.get(peerId);
        if (p) p.rttMs = this.latency.rttMs;
        this.emitStatus();
      }
      return;
    }

    // Track remote held pads/notes on host so stale notes are auto-released if peer drops
    if (this.role === 'host') {
      let h = this.remoteHeld.get(peerId);
      if (!h) {
        h = { pads: new Set(), notes: new Set(), at: now };
        this.remoteHeld.set(peerId, h);
      }
      if (msg.type === 'note_on') {
        if (msg.pad >= 0) h.pads.add(msg.pad);
        else h.notes.add(msg.note);
        h.at = now;
      } else if (msg.type === 'note_off') {
        if (msg.pad >= 0) h.pads.delete(msg.pad);
        else h.notes.delete(msg.note);
        h.at = now;
      } else if (msg.type === 'held_heartbeat') {
        const nextPads = new Set(msg.pads);
        const nextNotes = new Set(msg.notes);
        const missingPads = [...h.pads].filter((p) => !nextPads.has(p));
        const missingNotes = [...h.notes].filter((n) => !nextNotes.has(n));
        h.pads = nextPads;
        h.notes = nextNotes;
        h.at = now;
        if (missingPads.length || missingNotes.length) {
          this.opts.onStaleRelease?.(peerId, missingPads, missingNotes);
        }
        return;
      }
    }

    // Mirror to WebMIDI out on host when enabled
    if (this.role === 'host' && this.midiOut.isEnabled()) {
      if (msg.type === 'note_on') this.midiOut.sendNoteOn(msg.note, msg.vel);
      else if (msg.type === 'note_off') this.midiOut.sendNoteOff(msg.note);
      else if (msg.type === 'cc') this.midiOut.sendCc(msg.cc, msg.value);
      else if (msg.type === 'pitch_bend') this.midiOut.sendPitchBend(msg.value);
    }

    this.opts.onMessage?.(peerId, msg);
  }

  // ── 1. Local BroadcastChannel ──────────────────────────────────────────────

  private startBroadcastChannel(): void {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      const bc = new BroadcastChannel(`chora-studio-link:${this.roomCode}`);
      this.bc = bc;
      bc.onmessage = (ev) => {
        const d = ev.data as { from?: string; wire?: string } | null;
        if (!d?.from || d.from === this.selfId || !d.wire) return;
        if (this.transport === 'connecting') {
          this.transport = 'local';
          this.emitStatus();
        }
        this.handleInbound(d.from, d.wire, 'local');
      };
      bc.postMessage({
        from: this.selfId,
        wire: encodeWireMessage({
          type: 'hello',
          deviceName: this.deviceName,
          role: this.role,
          projectName: this.opts.projectName,
          ts: nowMs(),
        }),
      });
    } catch {
      /* BroadcastChannel unavailable */
    }
  }

  // ── 2. WebRTC DataChannel + Firestore Signaling + Automatic Relay Fallback ─

  private async startSignalingAndWebRtc(): Promise<void> {
    if (typeof window === 'undefined') return;
    try {
      const [{ db, auth }, fs, { resolveIceServers, getIceServers }] = await Promise.all([
        import('../firebase'),
        import('firebase/firestore'),
        import('../iceConfig'),
      ]);
      if (this.closed) return;

      const uid = auth.currentUser?.uid;
      const ownerStamp = uid ? { owner: uid } : {};

      // Primary collection: `studio_remote_rooms/{roomCode}`. If Firestore rules reject it
      // (e.g. before custom rules deploy), seamlessly fall back to `rtc_sessions/studio_remote_{roomCode}`
      // which uses the existing rtcCore session rules.
      const tryJoinRoom = async (colName: string, docId: string): Promise<boolean> => {
        try {
          const pDoc = fs.doc(db, colName, docId, 'participants', this.selfId);
          await fs.setDoc(pDoc, {
            role: this.role,
            name: this.deviceName,
            projectName: this.opts.projectName || '',
            joinedAt: fs.serverTimestamp(),
            ...ownerStamp,
          });
          this.collectionName = colName;
          return true;
        } catch {
          return false;
        }
      };

      let roomDocId = this.roomCode;
      let joined = await tryJoinRoom(this.collectionName, roomDocId);
      if (!joined && this.collectionName !== 'rtc_sessions') {
        roomDocId = `studio_remote_${this.roomCode}`;
        joined = await tryJoinRoom('rtc_sessions', roomDocId);
      }
      if (!joined || this.closed) {
        // Local BroadcastChannel still works even when signed out / offline
        this.emitStatus();
        return;
      }

      const activeCol = this.collectionName;
      const iceServers = await resolveIceServers(1500).catch(() => getIceServers());
      if (this.closed) return;

      // Clean up participant doc on stop
      const myPartRef = fs.doc(db, activeCol, roomDocId, 'participants', this.selfId);
      this.unsubs.push(() => { void fs.deleteDoc(myPartRef).catch(() => {}); });

      // Setup Firestore relay fallback writer/listener (signals/{from}__{to} or relay subcollection)
      const relayCol = fs.collection(db, activeCol, roomDocId, 'signals');
      const activateRelay = () => {
        if (this.closed || this.relayActive || this.transport === 'webrtc' || this.transport === 'local') return;
        this.relayActive = true;
        this.transport = 'relay';
        this.emitStatus();
        this.send({
          type: 'hello',
          deviceName: this.deviceName,
          role: this.role,
          projectName: this.opts.projectName,
          ts: nowMs(),
        }, 'ctrl');
      };

      this.relayWriteFn = (msg: StudioLinkMessage) => {
        const wire = encodeWireMessage(msg);
        const relayDoc = fs.doc(db, activeCol, roomDocId, 'signals', `relay_${this.selfId}`);
        void fs.setDoc(relayDoc, {
          from: this.selfId,
          wire,
          seq: ++this.seq,
          at: Date.now(),
          ...ownerStamp,
        }, { merge: true }).catch(() => {});
      };

      this.unsubs.push(fs.onSnapshot(relayCol, (snap) => {
        if (this.closed) return;
        snap.docChanges().forEach((ch) => {
          if (!ch.doc.id.startsWith('relay_')) return;
          const d = ch.doc.data() as { from?: string; wire?: string; seq?: number } | undefined;
          if (!d?.from || d.from === this.selfId || !d.wire) return;
          const key = `${d.from}:${d.seq ?? 0}`;
          if (this.relaySeenIds.has(key)) return;
          this.relaySeenIds.add(key);
          if (this.relaySeenIds.size > 400) this.relaySeenIds.clear();
          if (this.transport !== 'webrtc' && this.transport !== 'local') {
            this.relayActive = true;
            this.transport = 'relay';
          }
          this.handleInbound(d.from, d.wire, 'relay');
        });
      }));

      // Fallback timer: if WebRTC does not connect in time, switch cleanly to Firestore relay
      const fallbackTimer = setTimeout(() => {
        if (!this.closed && this.transport === 'connecting') activateRelay();
      }, this.opts.iceFallbackMs ?? 6500);
      this.timers.push(fallbackTimer);

      // Watch participants and negotiate dual-channel WebRTC DataChannels (rtcCore edge model)
      const participantsCol = fs.collection(db, activeCol, roomDocId, 'participants');
      this.unsubs.push(fs.onSnapshot(participantsCol, (snap) => {
        if (this.closed) return;
        const remoteIds = new Set<string>();
        snap.docs.forEach((docSnap) => {
          const pid = docSnap.id;
          if (pid === this.selfId) return;
          const data = docSnap.data() as { role?: StudioLinkRole; name?: string };
          // Only connect host <-> controller/companion
          const compatible = (this.role === 'host') !== (data.role === 'host');
          if (!compatible) return;
          remoteIds.add(pid);
          if (!this.rtcPeers.has(pid) && typeof RTCPeerConnection !== 'undefined') {
            this.createRtcPeer(pid, this.role === 'host', activeCol, roomDocId, iceServers, ownerStamp, db, fs, activateRelay);
          }
        });
        for (const pid of [...this.rtcPeers.keys()]) {
          if (!remoteIds.has(pid)) {
            const p = this.rtcPeers.get(pid);
            p?.unsubs.forEach((u) => { try { u(); } catch { /* ignore */ } });
            try { p?.pc.close(); } catch { /* ignore */ }
            this.rtcPeers.delete(pid);
            const stale = this.remoteHeld.get(pid);
            if (stale && (stale.pads.size || stale.notes.size)) {
              this.opts.onStaleRelease?.(pid, [...stale.pads], [...stale.notes]);
            }
            this.remoteHeld.delete(pid);
            this.peers.delete(pid);
            this.emitStatus();
          }
        }
      }));
    } catch (err) {
      this.error = err instanceof Error ? err.message : 'Wireless signaling unavailable';
      this.emitStatus();
    }
  }

  private createRtcPeer(
    peerId: string,
    initiate: boolean,
    colName: string,
    roomDocId: string,
    iceServers: RTCIceServer[],
    ownerStamp: Record<string, string>,
    db: any,
    fs: any,
    onIceFail: () => void,
  ): void {
    const pc = new RTCPeerConnection({ iceServers });
    const peer: ActiveRtcPeer = {
      pc,
      padsDc: null,
      ctrlDc: null,
      polite: !initiate,
      makingOffer: false,
      unsubs: [],
    };
    this.rtcPeers.set(peerId, peer);

    const wireDc = (dc: RTCDataChannel) => {
      dc.binaryType = 'arraybuffer';
      if (dc.label === 'pads') peer.padsDc = dc;
      else peer.ctrlDc = dc;
      dc.onopen = () => {
        if (this.closed) return;
        this.transport = 'webrtc';
        this.relayActive = false;
        this.send({
          type: 'hello',
          deviceName: this.deviceName,
          role: this.role,
          projectName: this.opts.projectName,
          ts: nowMs(),
        }, 'ctrl');
        this.emitStatus();
      };
      dc.onmessage = (ev) => {
        this.handleInbound(peerId, ev.data as string | ArrayBuffer, 'webrtc');
      };
    };

    if (initiate) {
      // Unordered, zero-retransmit channel for instant pad hits (Claude note s1)
      try { wireDc(pc.createDataChannel('pads', { ordered: false, maxRetransmits: 0 })); } catch { /* ignore */ }
      try { wireDc(pc.createDataChannel('ctrl', { ordered: true })); } catch { /* ignore */ }
    }
    pc.ondatachannel = (e) => wireDc(e.channel);

    const edgeDoc = (from: string, to: string) => fs.doc(db, colName, roomDocId, 'signals', `${from}__${to}`);
    const edgeCands = (from: string, to: string) => fs.collection(db, colName, roomDocId, 'signals', `${from}__${to}`, 'candidates');
    const defined = <T extends object>(o: T): T => JSON.parse(JSON.stringify(o));

    const pendingCands: RTCIceCandidateInit[] = [];
    const flushCands = () => {
      while (pendingCands.length) pc.addIceCandidate(pendingCands.shift()!).catch(() => {});
    };

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        void fs.addDoc(edgeCands(this.selfId, peerId), defined({ ...e.candidate.toJSON(), ...ownerStamp })).catch(() => {});
      }
    };

    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === 'failed' || st === 'disconnected') onIceFail();
    };

    pc.onnegotiationneeded = async () => {
      if (!initiate && !pc.remoteDescription) return;
      try {
        peer.makingOffer = true;
        await pc.setLocalDescription();
        if (this.closed) return;
        await fs.setDoc(edgeDoc(this.selfId, peerId), defined({ description: pc.localDescription?.toJSON(), ...ownerStamp }), { merge: true });
      } catch {
        /* perfect negotiation retries */
      } finally {
        peer.makingOffer = false;
      }
    };

    let lastSdp = '';
    peer.unsubs.push(fs.onSnapshot(edgeDoc(peerId, this.selfId), async (snap: any) => {
      const data = snap.data();
      const desc = data?.description as RTCSessionDescriptionInit | undefined;
      if (!desc || (desc.sdp && desc.sdp === lastSdp)) return;
      try {
        if (desc.type === 'answer' && pc.signalingState !== 'have-local-offer') return;
        const collision = desc.type === 'offer' && (peer.makingOffer || pc.signalingState !== 'stable');
        if (!peer.polite && collision) return;
        await pc.setRemoteDescription(desc);
        lastSdp = desc.sdp || '';
        flushCands();
        if (desc.type === 'offer') {
          await pc.setLocalDescription();
          await fs.setDoc(edgeDoc(this.selfId, peerId), defined({ description: pc.localDescription?.toJSON(), ...ownerStamp }), { merge: true });
        }
      } catch {
        /* transient glare */
      }
    }));

    peer.unsubs.push(fs.onSnapshot(edgeCands(peerId, this.selfId), (snap: any) => {
      snap.docChanges().forEach((ch: any) => {
        if (ch.type !== 'added') return;
        const { owner: _o, ...cand } = ch.doc.data() || {};
        if (!pc.remoteDescription) pendingCands.push(cand);
        else pc.addIceCandidate(cand).catch(() => {});
      });
    }));
  }
}
