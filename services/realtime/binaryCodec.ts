// services/realtime/binaryCodec.ts
//
// Zero-dependency packed binary wire codec for Plajah Realtime hot-path `state` (client -> server)
// and `tick` (server -> client) frames. Cuts 20–60 Hz multiplayer bandwidth ~60–75% vs JSON with
// deterministic bounds checking, working identically in Node 24, browsers, WebView2, Android, and iOS.

export const BIN_MAGIC = 0x50; // 'P'
export const BIN_VERSION = 1;
export const BIN_KIND_STATE = 1;
export const BIN_KIND_TICK = 2;
/** Second generation (hello { v: 2 }): updates carry when they were taken, and only what changed is sent. */
export const BIN_KIND_STATE2 = 3;
export const BIN_KIND_TICK2 = 4;

const KEY_DICT = [
  'x', 'y', 'z', 'yaw', 'pitch', 'vx', 'vy', 'vz',
  'speed', 'lap', 'splineT', 'hp', 'score', 'steer', 'gear', 'rpm',
  'drift', 'boost', 'action', 'car', 'vessel', 'team', 'grounded', 'alive',
  // Second-generation frames only: a first-generation reader refuses ids it does not know. Add at the end.
  'spd', 'brake', 'paint', 'foot', 'aim', 'crouch', 'weapon', 'anim', 'mount', 'level', 'role',
  'by', 'act', 'room', 'px', 'py', 'pz', 'pyaw', 'roll',
] as const;
const V1_KEYS = 24;

const KEY_TO_ID = new Map<string, number>(KEY_DICT.map((k, i) => [k, i]));
const CUSTOM_KEY_TAG = 0xff;

const VAL_FALSE = 0;
const VAL_TRUE = 1;
const VAL_INT16 = 2;
const VAL_F32 = 3;
const VAL_F64 = 4;
const VAL_STR = 5;

const MAX_KEYS = 24;
const MAX_KEY_BYTES = 24;
const MAX_STR_BYTES = 48;
const MAX_SEATS_PER_TICK = 64;

const enc = new TextEncoder();
const dec = new TextDecoder();

export type BinaryStateMap = Record<string, number | boolean | string>;
export type BinaryTickState = BinaryStateMap & { seat: number };

class Writer {
  private buf: Uint8Array;
  private view: DataView;
  private pos = 0;

  constructor(initial = 128, private keys = V1_KEYS) {
    this.buf = new Uint8Array(initial);
    this.view = new DataView(this.buf.buffer);
  }

  private grow(need: number) {
    if (this.pos + need <= this.buf.length) return;
    let next = this.buf.length * 2;
    while (next < this.pos + need) next *= 2;
    const copy = new Uint8Array(next);
    copy.set(this.buf);
    this.buf = copy;
    this.view = new DataView(this.buf.buffer);
  }

  u8(v: number) { this.grow(1); this.buf[this.pos++] = v & 0xff; }
  u16(v: number) { this.grow(2); this.view.setUint16(this.pos, v, true); this.pos += 2; }
  i16(v: number) { this.grow(2); this.view.setInt16(this.pos, v, true); this.pos += 2; }
  u32(v: number) { this.grow(4); this.view.setUint32(this.pos, v >>> 0, true); this.pos += 4; }
  f32(v: number) { this.grow(4); this.view.setFloat32(this.pos, v, true); this.pos += 4; }
  f64(v: number) { this.grow(8); this.view.setFloat64(this.pos, v, true); this.pos += 8; }
  bytes(b: Uint8Array) { this.grow(b.length); this.buf.set(b, this.pos); this.pos += b.length; }

  writeMap(map: BinaryStateMap, skipSeat = false) {
    const entries: Array<[string, number | boolean | string]> = [];
    for (const [k, v] of Object.entries(map)) {
      if (skipSeat && k === 'seat') continue;
      if (entries.length >= MAX_KEYS) break;
      if (typeof v === 'number' && !Number.isFinite(v)) continue;
      if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') {
        entries.push([k, v]);
      }
    }
    this.u8(entries.length);
    for (const [k, v] of entries) {
      const id = KEY_TO_ID.get(k);
      if (id !== undefined && id < this.keys) {
        this.u8(id);
      } else {
        const kb = enc.encode(k.slice(0, MAX_KEY_BYTES));
        this.u8(CUSTOM_KEY_TAG);
        this.u8(Math.min(MAX_KEY_BYTES, kb.length));
        this.bytes(kb.subarray(0, MAX_KEY_BYTES));
      }
      if (typeof v === 'boolean') {
        this.u8(v ? VAL_TRUE : VAL_FALSE);
      } else if (typeof v === 'number') {
        if (Number.isInteger(v) && v >= -32768 && v <= 32767) {
          this.u8(VAL_INT16);
          this.i16(v);
        } else if (Math.abs(v) <= 1e7) {
          this.u8(VAL_F32);
          this.f32(v);
        } else {
          this.u8(VAL_F64);
          this.f64(v);
        }
      } else {
        const sb = enc.encode(v.slice(0, MAX_STR_BYTES));
        this.u8(VAL_STR);
        this.u8(Math.min(MAX_STR_BYTES, sb.length));
        this.bytes(sb.subarray(0, MAX_STR_BYTES));
      }
    }
  }

  finish(): Uint8Array {
    return this.buf.subarray(0, this.pos);
  }
}

class Reader {
  private view: DataView;
  private pos = 0;

  constructor(private buf: Uint8Array) {
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  private need(n: number): boolean { return this.pos + n <= this.buf.byteLength; }
  u8(): number | null { if (!this.need(1)) return null; return this.buf[this.pos++]; }
  u16(): number | null { if (!this.need(2)) return null; const v = this.view.getUint16(this.pos, true); this.pos += 2; return v; }
  i16(): number | null { if (!this.need(2)) return null; const v = this.view.getInt16(this.pos, true); this.pos += 2; return v; }
  u32(): number | null { if (!this.need(4)) return null; const v = this.view.getUint32(this.pos, true); this.pos += 4; return v; }
  f32(): number | null { if (!this.need(4)) return null; const v = this.view.getFloat32(this.pos, true); this.pos += 4; return v; }
  f64(): number | null { if (!this.need(8)) return null; const v = this.view.getFloat64(this.pos, true); this.pos += 8; return v; }

  readMap(): BinaryStateMap | null {
    const count = this.u8();
    if (count === null || count > MAX_KEYS) return null;
    const out: BinaryStateMap = {};
    for (let i = 0; i < count; i++) {
      const kTag = this.u8();
      if (kTag === null) return null;
      let key: string;
      if (kTag === CUSTOM_KEY_TAG) {
        const kLen = this.u8();
        if (kLen === null || kLen === 0 || kLen > MAX_KEY_BYTES || !this.need(kLen)) return null;
        key = dec.decode(this.buf.subarray(this.pos, this.pos + kLen));
        this.pos += kLen;
      } else if (kTag < KEY_DICT.length) {
        key = KEY_DICT[kTag];
      } else {
        return null;
      }

      const vTag = this.u8();
      if (vTag === null) return null;
      switch (vTag) {
        case VAL_FALSE: out[key] = false; break;
        case VAL_TRUE: out[key] = true; break;
        case VAL_INT16: { const n = this.i16(); if (n === null) return null; out[key] = n; break; }
        case VAL_F32: { const n = this.f32(); if (n === null || !Number.isFinite(n)) return null; out[key] = Math.round(n * 1000) / 1000; break; }
        case VAL_F64: { const n = this.f64(); if (n === null || !Number.isFinite(n)) return null; out[key] = Math.round(n * 1000) / 1000; break; }
        case VAL_STR: {
          const sLen = this.u8();
          if (sLen === null || sLen > MAX_STR_BYTES || !this.need(sLen)) return null;
          out[key] = dec.decode(this.buf.subarray(this.pos, this.pos + sLen));
          this.pos += sLen;
          break;
        }
        default: return null;
      }
    }
    return out;
  }
}

export function encodeClientState(state: BinaryStateMap): Uint8Array {
  const w = new Writer(96);
  w.u8(BIN_MAGIC);
  w.u8(BIN_VERSION);
  w.u8(BIN_KIND_STATE);
  w.writeMap(state, false);
  return w.finish();
}

export function encodeServerTick(tickN: number, at: number, states: BinaryTickState[]): Uint8Array {
  const w = new Writer(32 + states.length * 64);
  w.u8(BIN_MAGIC);
  w.u8(BIN_VERSION);
  w.u8(BIN_KIND_TICK);
  w.u32(tickN);
  w.f64(at);
  const count = Math.min(MAX_SEATS_PER_TICK, states.length);
  w.u16(count);
  for (let i = 0; i < count; i++) {
    w.u16(states[i].seat);
    w.writeMap(states[i], true);
  }
  return w.finish();
}

/** Client -> server, second generation. `at` = server time the state was taken; `ack` = newest tick received. */
export function encodeClientState2(state: BinaryStateMap, at: number, ack: number): Uint8Array {
  const w = new Writer(96, KEY_DICT.length);
  w.u8(BIN_MAGIC); w.u8(BIN_VERSION); w.u8(BIN_KIND_STATE2);
  w.f64(at); w.u32(ack);
  w.writeMap(state, false);
  return w.finish();
}

/** One player's changed fields, encoded once and shared by everyone who needs the same change. */
export function encodeStateMap(map: BinaryStateMap): Uint8Array {
  const w = new Writer(96, KEY_DICT.length);
  w.writeMap(map, true);
  return w.finish();
}
export const SEAT_FULL = 1, SEAT_GONE = 2;
/** full: replaces what the client had. gone: out of view, forget them. Otherwise merge over the last state. */
export interface TickEntry { seat: number; flags: number; ageMs: number; body: Uint8Array | null }
export const TICK2_HEAD_BYTES = 17, TICK2_SEAT_BYTES = 5;
export function encodeServerTick2(tickN: number, at: number, entries: TickEntry[]): Uint8Array {
  let size = TICK2_HEAD_BYTES;
  for (const e of entries) size += TICK2_SEAT_BYTES + (e.body?.length ?? 1);
  const w = new Writer(size);
  w.u8(BIN_MAGIC); w.u8(BIN_VERSION); w.u8(BIN_KIND_TICK2);
  w.u32(tickN); w.f64(at); w.u16(entries.length);
  for (const e of entries) {
    w.u16(e.seat); w.u8(e.flags); w.u16(Math.max(0, Math.min(65535, Math.round(e.ageMs))));
    if (e.body) w.bytes(e.body); else w.u8(0);
  }
  return w.finish();
}

export type DecodedBinaryFrame =
  | { kind: 'state2'; state: BinaryStateMap; at: number; ack: number }
  | { kind: 'tick2'; n: number; at: number; seats: Array<{ seat: number; flags: number; at: number; state: BinaryStateMap }> }
  | { kind: 'state'; state: BinaryStateMap }
  | { kind: 'tick'; n: number; at: number; states: BinaryTickState[] };

export function toUint8Array(raw: unknown): Uint8Array | null {
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (ArrayBuffer.isView(raw)) return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  return null;
}

export function decodeBinaryFrame(raw: unknown): DecodedBinaryFrame | null {
  const buf = toUint8Array(raw);
  if (!buf || buf.byteLength < 4) return null;
  const r = new Reader(buf);
  const magic = r.u8();
  const version = r.u8();
  const kind = r.u8();
  if (magic !== BIN_MAGIC || version !== BIN_VERSION) return null;

  if (kind === BIN_KIND_STATE) {
    const state = r.readMap();
    return state ? { kind: 'state', state } : null;
  }
  if (kind === BIN_KIND_STATE2) {
    const at = r.f64(), ack = r.u32(), state = r.readMap();
    return at !== null && Number.isFinite(at) && ack !== null && state ? { kind: 'state2', state, at, ack } : null;
  }
  if (kind === BIN_KIND_TICK2) {
    const n = r.u32(), at = r.f64(), count = r.u16();
    if (n === null || at === null || !Number.isFinite(at) || count === null || count > 1024) return null;
    const seats: Array<{ seat: number; flags: number; at: number; state: BinaryStateMap }> = [];
    for (let i = 0; i < count; i++) {
      const seat = r.u16(), flags = r.u8(), age = r.u16(), state = r.readMap();
      if (seat === null || flags === null || age === null || !state) return null;
      seats.push({ seat, flags, at: at - age, state });
    }
    return { kind: 'tick2', n, at, seats };
  }
  if (kind === BIN_KIND_TICK) {
    const n = r.u32();
    const at = r.f64();
    const count = r.u16();
    if (n === null || at === null || !Number.isFinite(at) || count === null || count > MAX_SEATS_PER_TICK) return null;
    const states: BinaryTickState[] = [];
    for (let i = 0; i < count; i++) {
      const seat = r.u16();
      const map = r.readMap();
      if (seat === null || !map) return null;
      states.push({ ...map, seat });
    }
    return { kind: 'tick', n, at, states };
  }
  return null;
}
