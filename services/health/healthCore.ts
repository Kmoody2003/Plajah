// Health sessions, pure logic: the adult gate, the Bluetooth heart rate packet, zones and the class recorder.
// No Firebase, no DOM. Health data never goes to analytics, ads, telemetry or an AI provider from here or
// anywhere else in services/health.

// ── Adult gate ──────────────────────────────────────────────────────────────
// Mirrors healthAdult() in firestore.rules, which is what actually enforces it. Birth data is self-declared:
// this keeps known and unknown ages out, it does not prove anyone's age.

export type AgeStatus = 'child' | 'underage' | 'unknown' | 'adult';

type Profile = Record<string, any>;

const managed = (p: Profile) =>
  p.isChild === true || p.accountType === 'CHILD' || p.guardianUid != null || p.provisionedByTeacherUid != null;

/** 6575 days: the longest eighteen years can be. */
const EIGHTEEN_MS = 6575 * 86400000;

export function ageStatus(pub: Profile, priv: Profile, now = Date.now()): AgeStatus {
  if (managed(pub) || managed(priv)) return 'child';
  const by = priv.birthYear ?? pub.birthYear ?? null;
  const dob = priv.dateOfBirth ?? pub.dateOfBirth ?? null;
  if (by === null && dob === null) return 'unknown';
  if ((by !== null && typeof by !== 'number') || (dob !== null && typeof dob !== 'number')) return 'unknown';
  const year = new Date(now).getUTCFullYear();
  if (by !== null && year - by < 18) return 'underage';
  if (dob !== null) return dob <= now - EIGHTEEN_MS ? 'adult' : 'underage';
  return year - (by as number) >= 19 ? 'adult' : 'underage';
}

/** Whole years, from whatever the profile holds. Only used to estimate a maximum heart rate. */
export function ageYears(pub: Profile, priv: Profile, now = Date.now()): number | null {
  const dob = priv.dateOfBirth ?? pub.dateOfBirth;
  if (typeof dob === 'number') return Math.floor((now - dob) / (365.2425 * 86400000));
  const by = priv.birthYear ?? pub.birthYear;
  return typeof by === 'number' ? new Date(now).getUTCFullYear() - by : null;
}

/** "YYYY-MM-DD" from a date input, or null if it is not a real, plausible past date. */
export function parseBirthDate(value: string, now = Date.now()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, mo - 1, d, 12);
  const back = new Date(ms);
  if (back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  if (y < 1900 || ms > now) return null;
  return ms;
}

// ── Bluetooth Heart Rate Measurement (service 0x180D, characteristic 0x2A37) ──
export interface HeartRatePacket {
  bpm: number;
  /** false when the sensor reports it has lost skin contact; undefined when it cannot tell */
  contact?: boolean;
  /** cumulative kilojoules since the sensor last reset, only some sensors send it */
  energyKj?: number;
}

export function parseHeartRate(bytes: ArrayLike<number>): HeartRatePacket | null {
  if (bytes.length < 2) return null;
  const flags = bytes[0];
  const wide = (flags & 0x01) !== 0;
  if (wide && bytes.length < 3) return null;
  const bpm = wide ? bytes[1] | (bytes[2] << 8) : bytes[1];
  const out: HeartRatePacket = { bpm };
  if (flags & 0x04) out.contact = (flags & 0x02) !== 0;
  const at = wide ? 3 : 2;
  if (flags & 0x08 && bytes.length >= at + 2) out.energyKj = bytes[at] | (bytes[at + 1] << 8);
  return out;
}

/** Readings outside this are sensor noise (or no contact), not something to show or keep. */
export const plausibleBpm = (bpm: number) => Number.isFinite(bpm) && bpm >= 30 && bpm <= 240;

// ── Zones (guidance only, never an alarm) ───────────────────────────────────
export interface Zone { id: 0 | 1 | 2 | 3 | 4 | 5; name: string; from: number; color: string }
export const ZONES: Zone[] = [
  { id: 0, name: 'Resting', from: 0, color: '#8b8b99' },
  { id: 1, name: 'Very light', from: 0.5, color: '#5b8def' },
  { id: 2, name: 'Light', from: 0.6, color: '#06d6a0' },
  { id: 3, name: 'Moderate', from: 0.7, color: '#f5c518' },
  { id: 4, name: 'Hard', from: 0.8, color: '#ff8c00' },
  { id: 5, name: 'Very hard', from: 0.9, color: '#e63946' },
];

/** Tanaka estimate. People differ by ten beats or more either way, so the user can set their own. */
export const estimatedMaxHr = (age: number) => Math.round(208 - 0.7 * age);

export function zoneFor(bpm: number, maxHr: number): Zone {
  const share = bpm / maxHr;
  let zone = ZONES[0];
  for (const z of ZONES) if (share >= z.from) zone = z;
  return zone;
}

// ── Session record ──────────────────────────────────────────────────────────
export type SessionSource = 'vigor' | 'fitness' | 'trainer' | 'manual';
export type SensorKind = 'web-bluetooth' | 'android-ble' | 'demo' | 'none';

export interface LoggedExercise { name: string; sets: { reps: number; weight: number }[] }

export interface HealthSession {
  id: string;
  source: SessionSource;
  classId?: string;
  title: string;
  startedAt: number;
  endedAt: number;
  sensor: SensorKind;
  sensorName?: string;
  /** absent when no sensor gave a reading */
  avgBpm?: number;
  maxBpm?: number;
  maxHrUsed?: number;
  /** seconds in zones 0..5 */
  zoneSeconds?: number[];
  /** [seconds from start, average bpm] about every five seconds */
  series?: { t: number; bpm: number }[];
  exercises?: LoggedExercise[];
}

export const SERIES_STEP_SEC = 5;
/** A gap longer than this was a dropout; it is not counted as time in any zone. */
const MAX_GAP_SEC = 5;
/** Four hours of points: far under the document size limit. */
const MAX_POINTS = 2880;

export interface RecorderState {
  id: string;
  source: SessionSource;
  classId?: string;
  title: string;
  startedAt: number;
  sensor: SensorKind;
  sensorName?: string;
  maxHr: number;
  count: number;
  sum: number;
  peak: number;
  lastAt: number;
  zoneSeconds: number[];
  series: { t: number; bpm: number }[];
  bucket: { t: number; sum: number; n: number } | null;
}

export type SessionStart = Pick<RecorderState, 'source' | 'classId' | 'title' | 'sensor' | 'sensorName' | 'maxHr'>;

export const newSessionId = (now = Date.now()) => `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function startRecording(info: SessionStart, now = Date.now()): RecorderState {
  return { ...info, id: newSessionId(now), startedAt: now, count: 0, sum: 0, peak: 0, lastAt: 0, zoneSeconds: [0, 0, 0, 0, 0, 0], series: [], bucket: null };
}

const point = (b: NonNullable<RecorderState['bucket']>) => ({ t: b.t, bpm: Math.round(b.sum / b.n) });

export function addReading(r: RecorderState, bpm: number, at = Date.now()): RecorderState {
  if (!plausibleBpm(bpm) || at < r.startedAt) return r;
  const zoneSeconds = [...r.zoneSeconds];
  if (r.lastAt) {
    const gap = (at - r.lastAt) / 1000;
    if (gap > 0 && gap <= MAX_GAP_SEC) zoneSeconds[zoneFor(bpm, r.maxHr).id] += gap;
  }
  const t = Math.floor((at - r.startedAt) / 1000 / SERIES_STEP_SEC) * SERIES_STEP_SEC;
  let { series, bucket } = r;
  if (bucket && bucket.t !== t) { if (series.length < MAX_POINTS) series = [...series, point(bucket)]; bucket = null; }
  bucket = bucket ? { t, sum: bucket.sum + bpm, n: bucket.n + 1 } : { t, sum: bpm, n: 1 };
  return { ...r, count: r.count + 1, sum: r.sum + bpm, peak: Math.max(r.peak, bpm), lastAt: at, zoneSeconds, series, bucket };
}

export function finishRecording(r: RecorderState, now = Date.now()): HealthSession {
  const session: HealthSession = {
    id: r.id, source: r.source, title: r.title, startedAt: r.startedAt, endedAt: Math.max(now, r.startedAt),
    sensor: r.count ? r.sensor : 'none',
  };
  if (r.classId) session.classId = r.classId;
  if (r.count) {
    session.avgBpm = Math.round(r.sum / r.count);
    session.maxBpm = r.peak;
    session.maxHrUsed = r.maxHr;
    session.zoneSeconds = r.zoneSeconds.map(Math.round);
    session.series = r.bucket && r.series.length < MAX_POINTS ? [...r.series, point(r.bucket)] : r.series;
    if (r.sensorName) session.sensorName = r.sensorName;
  }
  return session;
}

/** The old on-device workout log (plajahFitnessLog_<uid>) as sessions. Stable ids, so copying twice is harmless. */
export function sessionsFromDeviceLog(raw: string | null): HealthSession[] {
  let days: any;
  try { days = JSON.parse(raw || '[]'); } catch { return []; }
  if (!Array.isArray(days)) return [];
  return days.flatMap((d): HealthSession[] => {
    const at = Date.parse(`${d?.date}T12:00:00`);
    if (!Number.isFinite(at) || !Array.isArray(d.exercises) || !d.exercises.length) return [];
    return [{
      id: `log-${d.date}`, source: 'fitness', title: 'Workout log', startedAt: at, endedAt: at, sensor: 'none',
      exercises: d.exercises.map((e: any) => ({
        name: String(e?.name ?? 'Exercise').slice(0, 120),
        sets: (Array.isArray(e?.sets) ? e.sets : []).map((s: any) => ({ reps: Number(s?.reps) || 0, weight: Number(s?.weight) || 0 })),
      })),
    }];
  });
}
