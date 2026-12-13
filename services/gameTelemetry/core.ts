// First-party game telemetry — the pure half: validate an incoming batch, turn it into rollup counter bumps,
// and fold stored rollup shards back into a summary for the admin dashboard. No I/O here, so the router
// (routes/gameTelemetry.ts) and tests share exactly the same rules. Spec: docs/GAME_TELEMETRY.md.
//
// Privacy shape (deliberate): a batch carries a random install id the game made up on this device, never
// an account id, name, email or IP. Free text is limited to error messages (truncated) and short prop values.

import { TELEMETRY_GAMES, STANDARD_EVENTS, catalogFor, type GameCatalog } from './catalog';

export const TELEMETRY_VERSION = 1;
export const MAX_EVENTS_PER_BATCH = 200;
export const MAX_PROPS = 12;
export const ROLLUP_SHARDS = 4;
export const RAW_TTL_DAYS = 30;
/** A batch can be at most this old (client clock, ms since epoch) — older ones are replays or broken clocks. */
export const MAX_BATCH_AGE_MS = 3 * 24 * 3600_000;

export const NAME_RE = /^[a-z][a-z0-9_]{1,39}$/;
export const KEY_RE = /^[a-z][a-z0-9_]{0,23}$/;
export const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

export type PropValue = string | number | boolean;
export interface TelemetryEvent { n: string; t: number; p?: Record<string, PropValue> }
export interface TelemetryBatch {
  v: number;
  game: string;
  build: string;
  install: string;
  session: string;
  /** ms since epoch on the client when the batch was sent */
  sent: number;
  /** device class from the client: desktop | phone | tablet | tv */
  device: string;
  events: TelemetryEvent[];
}

export type ParseResult = { ok: true; batch: TelemetryBatch; dropped: number } | { ok: false; error: string };

const DEVICES = new Set(['desktop', 'phone', 'tablet', 'tv', 'console']);
const clean = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

function cleanProps(p: unknown): Record<string, PropValue> | undefined {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return undefined;
  const out: Record<string, PropValue> = {};
  let n = 0;
  for (const [k, v] of Object.entries(p as Record<string, unknown>)) {
    if (n >= MAX_PROPS || !KEY_RE.test(k)) continue;
    if (typeof v === 'number') { if (!Number.isFinite(v)) continue; out[k] = Math.round(v * 1000) / 1000; }
    else if (typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'string') out[k] = clean(v, k === 'msg' || k === 'stack' ? 300 : 80);
    else continue;
    n++;
  }
  return n ? out : undefined;
}

/** Validate a POSTed body (object or JSON string — sendBeacon sends text/plain). Unknown events are dropped, not fatal. */
export function parseBatch(body: unknown, now: number): ParseResult {
  let b: any = body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { return { ok: false, error: 'bad json' }; } }
  if (!b || typeof b !== 'object') return { ok: false, error: 'no body' };
  if (b.v !== TELEMETRY_VERSION) return { ok: false, error: 'version' };
  const cat = catalogFor(b.game);
  if (!cat) return { ok: false, error: 'unknown game' };
  if (!ID_RE.test(String(b.install)) || !ID_RE.test(String(b.session))) return { ok: false, error: 'ids' };
  const sent = Number(b.sent);
  if (!Number.isFinite(sent) || sent < now - MAX_BATCH_AGE_MS || sent > now + 10 * 60_000) return { ok: false, error: 'clock' };
  if (!Array.isArray(b.events) || b.events.length === 0) return { ok: false, error: 'no events' };
  if (b.events.length > MAX_EVENTS_PER_BATCH) return { ok: false, error: 'too many events' };
  const known = new Set([...Object.keys(STANDARD_EVENTS), ...Object.keys(cat.events)]);
  const events: TelemetryEvent[] = [];
  let dropped = 0, errors = 0;
  for (const e of b.events) {
    const n = String(e?.n ?? '');
    if (!NAME_RE.test(n) || !known.has(n)) { dropped++; continue; }
    if (n === 'error' && ++errors > 5) { dropped++; continue; }      // a crash loop must not flood the store
    const t = Number(e.t);
    events.push({ n, t: Number.isFinite(t) && t >= 0 ? Math.min(Math.round(t), 24 * 3600_000) : 0, p: cleanProps(e.p) });
  }
  if (!events.length) return { ok: false, error: 'no known events' };
  return {
    ok: true, dropped,
    batch: {
      v: TELEMETRY_VERSION, game: cat.id, build: clean(b.build, 32) || 'dev',
      install: String(b.install), session: String(b.session), sent,
      device: DEVICES.has(b.device) ? b.device : 'desktop', events,
    },
  };
}

/** UTC day key, e.g. 2026-11-28 */
export const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400_000);

/** Stable small hash (FNV-1a) — shard choice and error grouping. */
export function fnv(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
export const shardOf = (install: string) => fnv(install) % ROLLUP_SHARDS;
export const rollupId = (game: string, day: string, shard: number) => `${game}_${day}_s${shard}`;

/** A prop value as a map key: only values the catalog lists, so a client can't add fields. No list = no breakdown ('all'). */
const slot = (v: unknown, allowed: readonly string[] | undefined) => {
  if (!allowed) return 'all';
  const s = String(v ?? '').toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 40);
  return s && /^[a-z]/.test(s) && allowed.includes(s) ? s : 'other';
};

export function fpsBucket(fps: number): string {
  if (fps < 20) return 'lt20';
  if (fps < 30) return 'f20_30';
  if (fps < 45) return 'f30_45';
  if (fps < 55) return 'f45_55';
  return 'f55_up';
}

/**
 * The counter bumps one batch makes on its day's rollup shard. Keys are Firestore field paths (dotted =
 * nested maps); every segment is bounded by the catalog, so a hostile client cannot grow a doc without limit.
 */
export function rollupBumps(batch: TelemetryBatch, cat: GameCatalog = catalogFor(batch.game)!): Record<string, number> {
  const inc: Record<string, number> = {};
  const add = (k: string, by = 1) => { if (by) inc[k] = (inc[k] ?? 0) + by; };
  const steps = new Set(cat.tutorialSteps);
  add('batches');
  for (const e of batch.events) {
    const p = e.p ?? {};
    add(`ev.${e.n}`);
    switch (e.n) {
      case 'session_start': add('sessions'); add(`device.${batch.device}`); if (p.mode) add(`mode.${slot(p.mode, cat.modes)}`); break;
      case 'session_end': add('playSec', Math.min(Math.max(0, Number(p.sec) || 0), 6 * 3600)); break;
      case 'tutorial_start': add('tut_start'); break;
      case 'tutorial_done': add(p.skipped ? 'tut_skipped' : 'tut_done'); if (!p.skipped) add('tut_ms', Math.min(Number(p.ms) || 0, 3600_000)); break;
      case 'tutorial_step': {
        const step = String(p.step ?? '');
        const phase = p.phase === 'done' || p.phase === 'skip' || p.phase === 'hint' ? p.phase : 'shown';
        if (!steps.has(step)) break;
        add(`tut.${step}.${phase}`);
        if (phase === 'done') add(`tutms.${step}`, Math.min(Number(p.ms) || 0, 600_000));
        break;
      }
      case 'level_start': add(`lvl.${slot(p.level, cat.levels)}.start`); break;
      case 'level_done': add(`lvl.${slot(p.level, cat.levels)}.done`); add(`lvlms.${slot(p.level, cat.levels)}`, Math.min(Number(p.ms) || 0, 6 * 3600_000)); break;
      case 'level_fail': add(`lvl.${slot(p.level, cat.levels)}.fail`); break;
      case 'death': add(`death.${slot(p.cause, cat.deathCauses)}`); break;
      case 'perf': {
        const fps = Number(p.fps50);
        if (Number.isFinite(fps)) { add(`fps.${fpsBucket(fps)}`); add('fps_n'); add('fps_sum', Math.round(fps)); }
        if (p.tier) add(`tier.${slot(p.tier, ['low', 'mid', 'high', 'ultra', 'intel', 'discrete'])}`);
        if (p.backend) add(`backend.${slot(p.backend, ['webgpu', 'webgl2_fallback', 'webgl2'])}`);   // how many sessions run on three's WebGL2 fallback
        break;
      }
      case 'error': add(`err.e${(fnv(String(p.msg ?? '') + '|' + String(p.src ?? '')) % 0xffffff).toString(16)}`); break;
      default: break;
    }
    // Game-specific breakdowns the catalog declares: dims (bounded values) and sums (numbers to average).
    const spec = cat.events[e.n];
    if (spec?.dims) for (const [prop, values] of Object.entries(spec.dims)) if (prop in p) add(`dim.${e.n}.${prop}.${slot(p[prop], values)}`);
    if (spec?.sums) for (const prop of spec.sums) { const v = Number(p[prop]); if (Number.isFinite(v)) add(`sum.${e.n}.${prop}`, Math.round(v)); }
  }
  return inc;
}

// ── summary (admin dashboard) ─────────────────────────────────────────────────────────────────────

export interface DaySummary { day: string; players: number; newPlayers: number; sessions: number; playSec: number; tutStart: number; tutDone: number; tutSkipped: number; errors: number; fpsAvg: number | null }
export interface TelemetrySummary {
  game: string; title: string; days: number; from: string; to: string;
  totals: { players: number; newPlayers: number; sessions: number; playHours: number; avgSessionMin: number; tutStart: number; tutDone: number; tutSkipped: number; tutCompletion: number | null; tutAvgSec: number | null; retD1: number | null; retD7: number | null };
  series: DaySummary[];
  funnel: Array<{ step: string; label: string; shown: number; done: number; skip: number; hint: number; avgSec: number | null; dropOff: number | null }>;
  levels: Array<{ level: string; start: number; done: number; fail: number; avgMin: number | null }>;
  deaths: Array<{ cause: string; n: number }>;
  fps: Record<string, number>;
  tiers: Record<string, number>;
  devices: Record<string, number>;
  modes: Record<string, number>;
  events: Array<{ name: string; n: number; label: string }>;
  dims: Array<{ event: string; prop: string; values: Record<string, number> }>;
  sums: Array<{ event: string; prop: string; total: number; avg: number | null }>;
  errors: Array<{ id: string; n: number }>;
}

type Doc = Record<string, any>;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);

/** Sum the shards of each day (missing docs = zeros) and shape the dashboard view. */
export function summarize(gameId: string, docsByDay: Array<{ day: string; shards: Array<Doc | null> }>): TelemetrySummary {
  const cat = catalogFor(gameId)!;
  const total: Doc = {};
  const merge = (into: Doc, from: Doc) => {
    for (const [k, v] of Object.entries(from)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) merge((into[k] ??= {}), v);
      else if (typeof v === 'number' || /^-?\d+$/.test(String(v))) into[k] = num(into[k]) + num(v);
    }
  };
  const series: DaySummary[] = docsByDay.map(({ day, shards }) => {
    const d: Doc = {};
    for (const s of shards) if (s) merge(d, s);
    merge(total, d);
    const fpsN = num(d.fps_n);
    return {
      day, players: num(d.players), newPlayers: num(d.newPlayers), sessions: num(d.sessions), playSec: num(d.playSec),
      tutStart: num(d.tut_start), tutDone: num(d.tut_done), tutSkipped: num(d.tut_skipped), errors: num(d.ev?.error),
      fpsAvg: fpsN ? Math.round(num(d.fps_sum) / fpsN) : null,
    };
  });
  const ratio = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 1000 : null);
  const players = series.reduce((a, d) => a + d.players, 0);
  const sessions = num(total.sessions);
  let prevDone: number | null = null;
  const funnel = cat.tutorialSteps.map(step => {
    const t = total.tut?.[step] ?? {};
    const shown = num(t.shown), done = num(t.done);
    const row = {
      step, label: cat.tutorialLabels?.[step] ?? step, shown, done, skip: num(t.skip), hint: num(t.hint),
      avgSec: done ? Math.round(num(total.tutms?.[step]) / done / 100) / 10 : null,
      dropOff: prevDone != null && prevDone > 0 ? Math.round((1 - shown / prevDone) * 1000) / 1000 : null,
    };
    prevDone = done;
    return row;
  });
  const levels = Object.entries(total.lvl ?? {}).map(([level, v]: [string, any]) => ({
    level, start: num(v.start), done: num(v.done), fail: num(v.fail),
    avgMin: num(v.done) ? Math.round(num(total.lvlms?.[level]) / num(v.done) / 6000) / 10 : null,
  })).sort((a, b) => b.start - a.start);
  const flat = (o: Doc | undefined) => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k, num(v)]));
  const dims: TelemetrySummary['dims'] = [];
  for (const [event, props] of Object.entries(total.dim ?? {})) for (const [prop, values] of Object.entries(props as Doc)) dims.push({ event, prop, values: flat(values as Doc) });
  const sums: TelemetrySummary['sums'] = [];
  for (const [event, props] of Object.entries(total.sum ?? {})) for (const [prop, v] of Object.entries(props as Doc)) {
    const n = num(total.ev?.[event]);
    sums.push({ event, prop, total: num(v), avg: n ? Math.round((num(v) / n) * 10) / 10 : null });
  }
  const labelOf = (n: string) => STANDARD_EVENTS[n] ?? cat.events[n]?.label ?? n;
  return {
    game: cat.id, title: cat.title, days: docsByDay.length, from: docsByDay[0]?.day ?? '', to: docsByDay[docsByDay.length - 1]?.day ?? '',
    totals: {
      players, newPlayers: num(total.newPlayers), sessions,
      playHours: Math.round(num(total.playSec) / 360) / 10,
      avgSessionMin: sessions ? Math.round(num(total.playSec) / sessions / 6) / 10 : 0,
      tutStart: num(total.tut_start), tutDone: num(total.tut_done), tutSkipped: num(total.tut_skipped),
      tutCompletion: ratio(num(total.tut_done), num(total.tut_start)),
      tutAvgSec: num(total.tut_done) ? Math.round(num(total.tut_ms) / num(total.tut_done) / 1000) : null,
      retD1: ratio(num(total.ret?.d1), num(total.newPlayers)),
      retD7: ratio(num(total.ret?.d7), num(total.newPlayers)),
    },
    series, funnel, levels,
    deaths: Object.entries(flat(total.death)).map(([cause, n]) => ({ cause, n })).sort((a, b) => b.n - a.n),
    fps: flat(total.fps), tiers: flat(total.tier), devices: flat(total.device), modes: flat(total.mode),
    events: Object.entries(flat(total.ev)).map(([name, n]) => ({ name, n, label: labelOf(name) })).sort((a, b) => b.n - a.n),
    dims, sums,
    errors: Object.entries(flat(total.err)).map(([id, n]) => ({ id, n })).sort((a, b) => b.n - a.n).slice(0, 20),
  };
}

export const telemetryGameIds = () => TELEMETRY_GAMES.map(g => g.id);
