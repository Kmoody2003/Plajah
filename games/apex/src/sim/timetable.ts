import type { RailLine, Stop } from './rail';
import type { RailProfile } from './railProfile';

/**
 * The railway timetable. Every passenger and freight service is a trip with a clock time at each stop it calls at: the run between two stops
 * is timed by driving a train over the real profile (the same acceleration, curve limits and braking `TrainSim` uses), plus recovery time,
 * so a train that keeps to its curve is a little early and waits for its departure minute. Times are absolute seconds: day d, 00:00 is d * 86400.
 * Railway time runs 1:1 with real time (Kenne, 2026-12-02): a 6-minute ride shows as 6 minutes on the boards.
 */
export type TrainKind = 'passenger' | 'freight';
export const ACCEL = { passenger: 0.85, freight: 0.38 }, DECEL = { passenger: 0.95, freight: 0.52 }, CRUISE = { passenger: 38, freight: 22 };
export const CONSIST = { passenger: { cars: 5, carLen: 24 }, freight: { cars: 11, carLen: 16 } };
export const DAY = 86400;
/** how long a train stands at the origin platform before it leaves (it comes in from the sidings) */
export const PREP = 240;

export interface Trip {
  id: number; line: number; kind: TrainKind; dir: 1 | -1;
  /** the headcode on the boards, e.g. LM 1214, and the name of the service */
  serviceNo: string; name: string;
  /** the stops it calls at, in order (indices into line.stops), and the clock time it arrives and leaves at each */
  calls: number[]; arr: number[]; dep: number[];
  /** where it is going: the last call's name */
  dest: string;
}

/** a timed run between two calls: time from leaving, metres travelled, every 2 s */
export interface RunCurve { t: number[]; d: number[]; T: number }

export const trainLen = (kind: TrainKind): number => CONSIST[kind].cars * CONSIST[kind].carLen;
/** where the front of a train stands at a stop when it arrives travelling in `dir`: centred on the platform */
export const stopFront = (stop: Stop, dir: 1 | -1, len: number): number => stop.s + dir * Math.min(len, 120) * 0.5;

/** the speed limit at arc length s on a profile (curves), for a train of this kind */
export function curveLimit(P: RailProfile, s: number, kind: TrainKind): number {
  return P.vmax[Math.max(0, Math.min(P.pts.length - 1, Math.round(s / 10)))] * (kind === 'freight' ? 0.7 : 1);
}

/** drive one train from `from` to `to` (front positions, arc length) and record the run; the physics is TrainSim's, so the times match */
export function timeRun(P: RailProfile, kind: TrainKind, from: number, to: number): RunCurve {
  const dir = to >= from ? 1 : -1, a = ACCEL[kind], dc = DECEL[kind], dist = Math.abs(to - from);
  const t: number[] = [0], d: number[] = [0];
  let s = from, v = 0, time = 0, travelled = 0, rec = 0;
  const dt = 0.25;
  for (let guard = 0; guard < 200000; guard++) {
    const dRem = dist - travelled;
    if (dRem < 0.4 || (dRem < 6 && v < 0.5)) break;
    let vt = CRUISE[kind];
    for (let q = 0; q <= 160; q += 40) vt = Math.min(vt, curveLimit(P, s + dir * q, kind));
    vt = Math.min(vt, Math.sqrt(2 * dc * Math.max(0, dRem - 3)) + 0.3);
    v += Math.max(-dc * 1.3 * dt, Math.min(a * dt, vt - v)); if (v < 0) v = 0;
    s += dir * v * dt; travelled += v * dt; time += dt; rec += dt;
    if (rec >= 2) { rec = 0; t.push(time); d.push(travelled); }
  }
  t.push(time); d.push(dist);
  return { t, d, T: time };
}

/** distance along a run at time `tt` from leaving, and the speed there */
export function runAt(c: RunCurve, tt: number): { d: number; v: number } {
  if (tt <= 0) return { d: 0, v: 0 };
  if (tt >= c.T) return { d: c.d[c.d.length - 1], v: 0 };
  let lo = 0, hi = c.t.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c.t[m] <= tt) lo = m; else hi = m; }
  const span = c.t[hi] - c.t[lo] || 1, f = (tt - c.t[lo]) / span;
  return { d: c.d[lo] + (c.d[hi] - c.d[lo]) * f, v: (c.d[hi] - c.d[lo]) / span };
}

/** the scheduled time for a run: the physics time plus recovery (8 % and 20 s), so a punctual train waits a little at each stop */
export const scheduled = (run: number): number => Math.ceil((run * 1.08 + 20) / 30) * 30;

/** minutes between departures from each end, by hour: more at the peaks, fewer at night; freight runs round the clock and a bit more at night */
export function headwayMin(line: RailLine, kind: TrainKind, hour: number): number {
  const peak = (hour >= 7 && hour < 9.5) || (hour >= 16 && hour < 19), night = hour < 5 || hour >= 23;
  // the mountain lines run like tourist railways: hourly trains (two-hourly freight), which single track with passing at the stations can keep to time
  if (line.scenic) return kind === 'freight' ? 120 : night ? 120 : 60;
  if (kind === 'freight') return night ? 45 : 60;
  const base = line.kind === 'double' ? 15 : 30;
  return night ? base * 2 : peak ? Math.max(10, base * 0.67) : base;
}

/** which stops a train of this kind calls at */
export function callsAt(stop: Stop, kind: TrainKind): boolean {
  return stop.kind === 'terminus' || (kind === 'passenger' ? stop.kind !== 'freight' : stop.kind === 'freight');
}
export function dwellAt(stop: Stop, kind: TrainKind): number {
  if (kind === 'freight') return stop.kind === 'freight' ? 240 : 60;
  return stop.kind === 'station' ? 45 : stop.kind === 'halt' ? 25 : 60;
}

/** a short code for a line from its name (Lakeshore Main Line -> LM, Port Branch -> PB) */
export function lineCode(name: string): string {
  const w = name.replace(/\(.*?\)/g, '').split(/\s+/).filter((x) => /^[A-Za-z]/.test(x) && !/^(line|the|of|and)$/i.test(x));
  return ((w[0]?.[0] ?? 'R') + (w[1]?.[0] ?? w[0]?.[1] ?? 'L')).toUpperCase();
}

const SERVICE_NAMES: Record<TrainKind, string[]> = {
  passenger: ['Express', 'Local', 'Limited', 'Stopper', 'Flyer', 'Commuter'],
  freight: ['Manifest', 'Intermodal', 'Ore', 'Grain', 'Timber', 'Tanker'],
};

/** the runs a line's trains make, per kind and direction, between consecutive calls (cached: they depend only on the profile) */
export class LineRuns {
  private cache = new Map<string, { calls: number[]; runs: RunCurve[]; sched: number[] }>();
  constructor(readonly line: RailLine) {}
  get(kind: TrainKind, dir: 1 | -1): { calls: number[]; runs: RunCurve[]; sched: number[] } | null {
    const key = kind + dir, hit = this.cache.get(key); if (hit) return hit;
    const st = this.line.stops, len = trainLen(kind);
    const calls = st.map((_, i) => i).filter((i) => i === 0 || i === st.length - 1 || callsAt(st[i], kind));   // every train runs end to end
    if (dir < 0) calls.reverse();
    if (calls.length < 2) return null;
    const runs: RunCurve[] = [], sched: number[] = [];
    for (let k = 0; k + 1 < calls.length; k++) {
      // leaving call k: the front stands where it arrived (or, at the origin, where a train in this direction is placed)
      const from = stopFront(st[calls[k]], dir, len), to = stopFront(st[calls[k + 1]], dir, len);
      const r = timeRun(this.line.profile, kind, from, to);
      runs.push(r); sched.push(scheduled(r.T));
    }
    const out = { calls, runs, sched };
    this.cache.set(key, out);
    return out;
  }
}

/**
 * The day's trips for a line: departures from each end at the headway for the hour, the two directions half a headway apart and the lines
 * staggered so trains do not all leave on the hour. Deterministic: the same line gives the same timetable every day.
 */
export function dayTrips(line: RailLine, runs: LineRuns, day: number, idBase: number): Trip[] {
  const out: Trip[] = [];
  const kinds: TrainKind[] = line.service === 'freight' ? ['freight'] : line.service === 'passenger' ? ['passenger'] : ['passenger', 'freight'];
  const code = lineCode(line.name);
  let n = 0;
  for (const kind of kinds) for (const dir of [1, -1] as const) {
    const R = runs.get(kind, dir); if (!R) continue;
    const st = line.stops;
    // stagger: each line and kind its own minute past the hour, the return half a headway later
    let t = ((line.index * 7 + (kind === 'freight' ? 23 : 0)) % 15) * 60 + (dir < 0 ? headwayMin(line, kind, 0) * 30 : 0);
    while (t < DAY) {
      const hour = t / 3600, arr: number[] = [], dep: number[] = [];
      let c = day * DAY + t;
      for (let k = 0; k < R.calls.length; k++) {
        const stop = st[R.calls[k]];
        if (k === 0) { arr.push(c - PREP); dep.push(c); continue; }
        c += R.sched[k - 1];
        arr.push(c);
        const dw = k === R.calls.length - 1 ? 0 : dwellAt(stop, kind);
        c += dw; dep.push(c);
      }
      const seq = n++;
      const num = (kind === 'passenger' ? 1000 : 5000) + line.index * 200 + (seq % 200);
      out.push({
        id: idBase + seq, line: line.index, kind, dir, calls: R.calls, arr, dep,
        serviceNo: `${code} ${num}`,
        name: `${line.name.replace(/\s*\(.*\)$/, '')} ${SERVICE_NAMES[kind][(line.index + seq) % SERVICE_NAMES[kind].length]}`,
        dest: st[R.calls[R.calls.length - 1]].name,
      });
      t += headwayMin(line, kind, hour) * 60;
    }
  }
  return out;
}

/** HH:MM for an absolute time */
export function clockText(sec: number): string {
  const m = Math.floor((((sec % DAY) + DAY) % DAY) / 60);
  return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
}
