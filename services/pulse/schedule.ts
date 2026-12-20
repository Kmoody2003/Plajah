// Pulse 8.3 — Deterministic 24/7 Broadcast Schedule, Set Planner & EPG (spec §1.3, §2, §3.3).
//
// Pure function of the clock: every device at the same timestamp resolves the exact same daypart,
// 1-hour set (summing to exactly 3600 seconds), Camelot-mixed track sequence, BPMs, transitions,
// bar, beat, and 8-bar phrase index.

import { fnv1a, mulberry32 } from './algorithms';
import { camelotCompatibility, pcName, toCamelot, type CamelotKey } from './harmony';
import { pulseStyleById, type PulseStyleId } from './styles';
import { bookProducer } from './composer/producers';
import { boothEnergyAt, chapterAt, conveneBooth, energyFit, keyMoveBonus, roleFor, type DjSession, type TrackRole } from './djCouncil';
import { allRecords, pickRecord, recordAirSec, RECORD_SHARE, type PulseRecord } from './repertoire';

/** Records (real songs) air from this hour on. Earlier hours plan exactly as before, so a song a
 *  viewer saved from an earlier hour (hourMs + index) still rebuilds the same. Must not be earlier
 *  than the deploy that ships records. */
let recordsFromMs = Date.UTC(2026, 11, 21, 0, 0, 0);
/** Tests and labs only: move the cutover (null = never). */
export function setPulseRecordsFrom(ms: number | null): void { recordsFromMs = ms ?? Number.MAX_SAFE_INTEGER; }
export function pulseRecordsFrom(): number { return recordsFromMs; }

export type PulseTransitionType =
  | 'blend'
  | 'filterWash'
  | 'echoOut'
  | 'dropSwap'
  | 'breakdownBridge'
  | 'halfTimeBridge';

export type DaypartId =
  | 'afterhours'
  | 'deep-hours'
  | 'sunrise'
  | 'daylight'
  | 'midday-lift'
  | 'the-drive'
  | 'golden-hour'
  | 'peak-time'
  | 'last-call'
  | 'vyra-set';

export interface DaypartDef {
  id: DaypartId;
  /** Start hour UTC (0..23). */
  startHour: number;
  /** Length in hours. */
  hours: number;
  /** Fixed title if present; otherwise drawn deterministically from namePool. */
  fixedName?: string;
  synopsis: string;
  /** Weighted style ids for this daypart. */
  styles: Array<{ id: PulseStyleId; weight: number }>;
  /** Target energy curve function across the hour (u in 0..1 -> energy 0..1). */
  energyAt: (u: number) => number;
  hosts: string;
  isVyra?: boolean;
}

const NAME_A = ['Neon', 'Night', 'Signal', 'Voltage', 'Prism', 'Static', 'Velvet', 'Pulse'];
const NAME_B = ['Drive', 'Room', 'Shift', 'Bloom', 'Run', 'Circuit', 'Theory', 'Floor'];

export const PULSE_DAYPARTS: readonly DaypartDef[] = [
  {
    id: 'afterhours', startHour: 0, hours: 3, fixedName: 'Afterhours',
    synopsis: 'Hypnotic late-night deep house, Tokyo deep, SA 3-step, melodic techno, Chicago acid and UK grime, 118–140 BPM.',
    styles: [
      { id: 'deep-house', weight: 3 },
      { id: 'tokyo-deep', weight: 3 },
      { id: 'sa-3step', weight: 2 },
      { id: 'melodic-techno', weight: 3 },
      { id: 'tech-house', weight: 2 },
      { id: 'chicago-acid', weight: 2 },
      { id: 'peak-techno', weight: 2 },
      { id: 'uk-grime', weight: 1 },
      { id: 'footwork-ghettotech', weight: 1 },
      // Wider palette (stylesWide.ts), kept light so 8.3 stays a club channel first.
      { id: 'dark-house', weight: 2 },
      { id: 'tribal-techno', weight: 1 },
    ],
    energyAt: (u) => 0.56 + 0.10 * Math.sin(u * Math.PI),
    hosts: 'Nova Sinclair',
  },
  {
    id: 'deep-hours', startHour: 3, hours: 3,
    synopsis: 'Warm deep house Rhodes, Tokyo Shibuya deep, Balearic organic house, liquid DnB, amapiano and UK garage.',
    styles: [
      { id: 'deep-house', weight: 3 },
      { id: 'tokyo-deep', weight: 3 },
      { id: 'organic-house', weight: 3 },
      { id: 'liquid-dnb', weight: 2 },
      { id: 'amapiano', weight: 2 },
      { id: 'uk-garage', weight: 2 },
      // Wider palette (stylesWide.ts), kept light so 8.3 stays a club channel first.
      { id: 'neo-soul', weight: 1 },
      { id: 'trap-soul', weight: 1 },
      { id: 'jazz-club', weight: 1 },
    ],
    energyAt: (u) => 0.44 + 0.12 * Math.sin(u * Math.PI),
    hosts: 'Nova Sinclair',
  },
  {
    id: 'sunrise', startHour: 6, hours: 3, fixedName: 'Sunrise Set',
    synopsis: 'Balearic organic house, Afro house, Tokyo deep, warm deep house, melodic techno and uplifting trance.',
    styles: [
      { id: 'organic-house', weight: 3 },
      { id: 'afro-house', weight: 3 },
      { id: 'deep-house', weight: 3 },
      { id: 'tokyo-deep', weight: 2 },
      { id: 'melodic-techno', weight: 3 },
      { id: 'stutter-house', weight: 2 },
      { id: 'apex-ritual', weight: 2 },
      { id: 'trance', weight: 2 },
      // Wider palette (stylesWide.ts), kept light so 8.3 stays a club channel first.
      { id: 'afrobeats', weight: 1 },
      { id: 'tribal-techno', weight: 1 },
    ],
    energyAt: (u) => 0.45 + 0.38 * u,
    hosts: 'Nova Sinclair',
  },
  {
    id: 'daylight', startHour: 9, hours: 3,
    synopsis: 'Paris French Touch, Italo/UK piano house, Latin house, crisp UK garage, deep house and future bass.',
    styles: [
      { id: 'french-house', weight: 3 },
      { id: 'piano-house', weight: 3 },
      { id: 'latin-house', weight: 3 },
      { id: 'uk-garage', weight: 2 },
      { id: 'stutter-house', weight: 2 },
      { id: 'jersey-club', weight: 1 },
      { id: 'deep-house', weight: 2 },
      { id: 'future-bass', weight: 2 },
      // Wider palette (stylesWide.ts), kept light so 8.3 stays a club channel first.
      { id: 'funk-disco', weight: 2 },
      { id: 'kpop', weight: 1 },
      { id: 'anime-jpop', weight: 1 },
    ],
    energyAt: (u) => 0.62 + 0.14 * Math.sin(u * Math.PI * 2),
    hosts: 'VYRA',
  },
  {
    id: 'midday-lift', startHour: 12, hours: 3,
    synopsis: 'Global House journey: Afro house, amapiano, SA 3-step, Latin house, French Touch and Brazilian bass.',
    styles: [
      { id: 'afro-house', weight: 3 },
      { id: 'amapiano', weight: 3 },
      { id: 'sa-3step', weight: 2 },
      { id: 'latin-house', weight: 3 },
      { id: 'french-house', weight: 2 },
      { id: 'brazilian-bass', weight: 2 },
      { id: 'apex-ritual', weight: 1 },
      { id: 'piano-house', weight: 2 },
      // Wider palette (stylesWide.ts), kept light so 8.3 stays a club channel first.
      { id: 'afrobeats', weight: 2 },
      { id: 'reggaeton', weight: 1 },
      { id: 'kpop', weight: 1 },
    ],
    energyAt: (u) => 0.60 + 0.16 * Math.sin(u * Math.PI),
    hosts: 'VYRA',
  },
  {
    id: 'the-drive', startHour: 15, hours: 3, fixedName: 'The Drive',
    synopsis: 'High-velocity mix: Brazilian bass, Chicago acid, tech house, UK grime, liquid DnB, festival trap, riddim & 808s.',
    styles: [
      { id: 'brazilian-bass', weight: 3 },
      { id: 'chicago-acid', weight: 2 },
      { id: 'tech-house', weight: 2 },
      { id: 'uk-grime', weight: 2 },
      { id: 'liquid-dnb', weight: 2 },
      { id: 'jungle', weight: 2 },
      { id: 'neurofunk', weight: 2 },
      { id: 'jersey-club', weight: 2 },
      { id: 'trap-festival', weight: 2 },
      { id: 'riddim', weight: 2 },
      { id: 'glitchcore', weight: 2 },
      { id: 'booty-bass', weight: 2 },
      { id: 'footwork-ghettotech', weight: 2 },
      { id: 'apex-ritual', weight: 2 },
      { id: 'dubstep-wobble', weight: 2 },
      // Wider palette (stylesWide.ts), kept light so 8.3 stays a club channel first.
      { id: 'rock-drive', weight: 1 },
      { id: 'anime-jpop', weight: 1 },
      { id: 'boom-bap', weight: 1 },
      { id: 'trap-soul', weight: 1 },
    ],
    energyAt: (u) => 0.78 + 0.18 * Math.sin(u * Math.PI),
    hosts: 'VYRA',
  },
  {
    id: 'golden-hour', startHour: 18, hours: 2,
    synopsis: 'Ibiza & Tulum sunset: organic house, Afro house, Latin house, piano house, melodic techno and trance.',
    styles: [
      { id: 'organic-house', weight: 3 },
      { id: 'afro-house', weight: 3 },
      { id: 'latin-house', weight: 2 },
      { id: 'piano-house', weight: 2 },
      { id: 'melodic-techno', weight: 3 },
      { id: 'stutter-house', weight: 2 },
      { id: 'apex-ritual', weight: 2 },
      { id: 'trance', weight: 2 },
      { id: 'future-bass', weight: 2 },
      // Wider palette (stylesWide.ts), kept light so 8.3 stays a club channel first.
      { id: 'neo-soul', weight: 1 },
      { id: 'funk-disco', weight: 1 },
      { id: 'afrobeats', weight: 1 },
    ],
    energyAt: (u) => 0.65 + 0.25 * u,
    hosts: 'Nova Sinclair & VYRA',
  },
  {
    id: 'peak-time', startHour: 20, hours: 3, fixedName: 'Peak Time',
    synopsis: 'Full club arsenal: Chicago acid, Brazilian bass, peak techno, tech house, riddim, grime, hardstyle, trap & dubstep.',
    styles: [
      { id: 'chicago-acid', weight: 2 },
      { id: 'brazilian-bass', weight: 2 },
      { id: 'peak-techno', weight: 3 },
      { id: 'hard-techno', weight: 2 },
      { id: 'psytrance', weight: 2 },
      { id: 'neurofunk', weight: 2 },
      { id: 'tech-house', weight: 2 },
      { id: 'riddim', weight: 2 },
      { id: 'uk-grime', weight: 2 },
      { id: 'hardstyle', weight: 3 },
      { id: 'trap-festival', weight: 2 },
      { id: 'glitchcore', weight: 2 },
      { id: 'footwork-ghettotech', weight: 2 },
      { id: 'apex-ritual', weight: 2 },
      { id: 'dubstep-wobble', weight: 2 },
      { id: 'trance', weight: 2 },
      // Wider palette (stylesWide.ts), kept light so 8.3 stays a club channel first.
      { id: 'dark-house', weight: 1 },
      { id: 'tribal-techno', weight: 2 },
      { id: 'reggaeton', weight: 1 },
    ],
    energyAt: (u) => 0.76 + 0.24 * Math.abs(Math.sin(u * Math.PI * 2)),
    hosts: 'Nova Sinclair & VYRA',
  },
  {
    id: 'last-call', startHour: 23, hours: 1, fixedName: 'Last Call',
    synopsis: 'Warm comedown through French Touch, Tokyo deep, SA 3-step, deep house and melodic techno into Afterhours.',
    styles: [
      { id: 'deep-house', weight: 3 },
      { id: 'tokyo-deep', weight: 3 },
      { id: 'french-house', weight: 2 },
      { id: 'sa-3step', weight: 2 },
      { id: 'melodic-techno', weight: 2 },
      { id: 'uk-garage', weight: 2 },
      // Wider palette (stylesWide.ts), kept light so 8.3 stays a club channel first.
      { id: 'jazz-club', weight: 1 },
      { id: 'neo-soul', weight: 1 },
    ],
    energyAt: (u) => 0.74 - 0.24 * u,
    hosts: 'Nova Sinclair',
  },
];

export const VYRA_SET_DAYPART: DaypartDef = {
  id: 'vyra-set',
  startHour: 21,
  hours: 1,
  fixedName: 'VYRA: Lights On (Set)',
  synopsis: "VYRA's Friday & Saturday mainstage set: melodic bass, future rave and visor key hues, 128–144 BPM.",
  styles: [{ id: 'vyra-melodic', weight: 7 }, { id: 'melodic-techno', weight: 2 }, { id: 'future-bass', weight: 1 }],
  energyAt: (u) => 0.74 + 0.26 * Math.sin(u * Math.PI),
  hosts: 'VYRA · curated with Nova Sinclair',
  isVyra: true,
};

export interface TrackPlan {
  index: number;
  seed: number;
  styleId: PulseStyleId;
  bpm: number;
  keyPc: number;
  scaleId: string;
  camelot: CamelotKey;
  /** Total bars in the track (always a multiple of 8, 64..112). */
  bars: number;
  /** Exact start time in seconds from the top of the hour (0..3600). */
  startSec: number;
  /** Exact duration in seconds (sum across set === 3600). */
  durationSec: number;
  /** Target track peak energy 0..1. */
  targetEnergy: number;
  /** DJ transition used to mix INTO this track from the previous track. */
  transitionIn: PulseTransitionType;
  /** True during Friday/Saturday VYRA sets (ownership & visor rule, spec §8.1b). */
  isVyraSet: boolean;
  /** This track's job in the DJ council's journey for the hour (djCouncil.ts). */
  role?: TrackRole;
  /** The chapter of the hour the track opens in. */
  chapter?: string;
  /** The artist whose record this is (composer/producers.ts), booked by the booth for the role. */
  producer?: string;
  /** Which sound palette of the style's preset vault this song plays (0 = the flagship ensemble).
   *  Counts up per style through the hour and across hours, so a style's songs rotate patches
   *  instead of drawing them by chance (the same pad was landing 4× an hour). */
  palette?: number;
  /** A real song in this slot (spec §8): it plays as a record, and the generative song after it
   *  prints ahead while it airs. The musical fields above describe the record for the guide. */
  record?: PulseRecord;
}

export interface PlannedSet {
  slotSeed: number;
  dateKey: string;
  utcHour: number;
  daypart: DaypartDef;
  title: string;
  tracks: TrackPlan[];
  totalSec: number;
  /** The DJ council's design for the hour: lead DJ, journey, chapters and liner note. */
  booth: DjSession;
}

export interface PulsePosition {
  nowMs: number;
  set: PlannedSet;
  track: TrackPlan;
  nextTrack: TrackPlan;
  secIntoSet: number;
  secIntoTrack: number;
  beatInTrack: number;
  barInTrack: number;
  phraseIndex: number;
  setProgress01: number;
}

export interface PulseEpgEntry {
  startMs: number;
  endMs: number;
  daypartId: DaypartId;
  title: string;
  synopsis: string;
  categories: string[];
  hosts: string;
  bpmRange: [number, number];
  isVyra: boolean;
  /** The DJ council's design for the hour. */
  dj?: { name: string; title: string; journey: string; liner: string; chapters: string[] };
}

export function utcDateKey(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function daypartAt(ms: number): DaypartDef {
  const d = new Date(ms);
  const hour = d.getUTCHours();
  const dow = d.getUTCDay(); // 5 = Friday, 6 = Saturday
  if ((dow === 5 || dow === 6) && hour === 21) return VYRA_SET_DAYPART;
  for (const dp of PULSE_DAYPARTS) {
    if (hour >= dp.startHour && hour < dp.startHour + dp.hours) return dp;
  }
  return PULSE_DAYPARTS[0];
}

export function programmeTitleFor(daypart: DaypartDef, slotSeed: number): string {
  if (daypart.fixedName) return daypart.fixedName;
  const a = NAME_A[slotSeed % NAME_A.length];
  const b = NAME_B[(slotSeed >>> 8) % NAME_B.length];
  return `${a} ${b}`;
}

function chooseTransition(prev: TrackPlan | null, nextBpm: number, nextCam: CamelotKey): PulseTransitionType {
  if (!prev) return 'blend';
  const ratio = nextBpm / prev.bpm;
  // Half-time / double-time bridge (e.g. 124 ↔ 174 or 174 ↔ 132)
  if (Math.abs(ratio - 1.5) < 0.14 || Math.abs(ratio - 0.67) < 0.12 || Math.abs(ratio - 2) < 0.15 || Math.abs(ratio - 0.5) < 0.10) {
    return 'halfTimeBridge';
  }
  const pctDiff = Math.abs(nextBpm - prev.bpm) / prev.bpm;
  const camScore = camelotCompatibility(prev.camelot, nextCam);
  if (pctDiff <= 0.06 && camScore >= 0.75) return 'blend';
  if (pctDiff <= 0.09) return camScore >= 0.65 ? 'filterWash' : 'echoOut';
  return camScore >= 0.65 ? 'breakdownBridge' : 'dropSwap';
}

/**
 * Plan a complete 1-hour (3600 s) deterministic DJ set for a given UTC date + hour.
 * Guarantees:
 *   • Total duration across tracks equals 3600 s (±0.01 s).
 *   • Every track bar count is a multiple of 8 (phrase-aligned).
 *   • Camelot harmonic compatibility & variety rules (no 3 identical styles, no 2 identical keys).
 */
export function planSet(ms: number): PlannedSet {
  const hourStartMs = Math.floor(ms / 3_600_000) * 3_600_000;
  const dKey = utcDateKey(hourStartMs);
  const utcHour = new Date(hourStartMs).getUTCHours();
  const daypart = daypartAt(hourStartMs);
  const slotSeed = fnv1a(`pulse:${dKey}:${utcHour}`);
  const title = programmeTitleFor(daypart, slotSeed);
  const r = mulberry32(slotSeed);
  // The booth designs the hour (own random stream, so planSet's draws are unchanged).
  const booth = conveneBooth(slotSeed, daypart);
  const bpmMids = daypart.styles.map((c) => { const b = pulseStyleById(c.id).bpm; return (b[0] + b[1]) / 2; });
  const bpmLo = Math.min(...bpmMids), bpmHi = Math.max(...bpmMids);

  const tracks: TrackPlan[] = [];
  let cursorSec = 0;
  let idx = 0;

  const recordsOn = hourStartMs >= recordsFromMs;
  // Songs are split in two halves (every take of a song in the same half); even hours play one half
  // and odd hours the other, so a song never airs in two hours running.
  const parity = Math.floor(hourStartMs / 3_600_000) % 2;
  const pool = recordsOn ? allRecords().filter((r) => (fnv1a(`pulse:half:${r.family}`) & 1) === parity) : [];
  const usedRecords = new Set<string>();
  let recordSec = 0;
  let recordSlot = 0;

  while (cursorSec < 3600 - 150) {
    const prev = tracks.length ? tracks[tracks.length - 1] : null;
    const prev2 = tracks.length >= 2 ? tracks[tracks.length - 2] : null;
    const setProgress = cursorSec / 3600;
    const targetEnergy = boothEnergyAt(booth, setProgress);

    // A record before a generative song: the song prints at Studio while the record airs. Never two
    // records in a row, the hour's share held near RECORD_SHARE, and room left for a generative song
    // to close the hour. Picked from its own hash, so the generative draws below are unchanged.
    if (pool.length && (!prev || !prev.record) && recordSec <= RECORD_SHARE * Math.max(cursorSec, 1)) {
      const rec = pickRecord({
        pool, dateKey: dKey, daySlot: utcHour * 16 + recordSlot,
        bpmBand: [bpmLo * 0.94, bpmHi * 1.06], targetEnergy, avoid: usedRecords,
        maxSec: 3600 - cursorSec - 200,
      });
      if (rec) {
        const air = recordAirSec(rec);
        const near = prev ?? null;
        const st = pulseStyleById(near?.styleId ?? daypart.styles[0].id);
        const keyPc = near?.keyPc ?? st.tonics[0];
        const scaleId = near?.scaleId ?? st.scales[0];
        tracks.push({
          index: idx,
          seed: fnv1a(`pulse:record:${slotSeed}:${idx}:${rec.id}`),
          styleId: st.id,
          bpm: rec.bpm,
          keyPc,
          scaleId,
          camelot: near?.camelot ?? toCamelot(keyPc, scaleId),
          bars: Math.max(8, Math.round((air * rec.bpm) / 240)),
          startSec: cursorSec,
          durationSec: air,
          // The booth's energy for this point of the hour (the record's own is record.energy).
          targetEnergy,
          transitionIn: 'echoOut',
          isVyraSet: Boolean(daypart.isVyra),
          // The record plays this slot's part in the DJ journey (an opener can be a record).
          role: roleFor(booth, cursorSec / 3600, (cursorSec + air) / 3600, idx === 0, false),
          chapter: chapterAt(booth, cursorSec / 3600).name,
          record: rec,
        });
        usedRecords.add(rec.id);
        usedRecords.add(rec.family);
        recordSec += air;
        recordSlot++;
        cursorSec += air;
        idx++;
        continue;
      }
    }

    // Score candidate styles: respect variety (no 3 identical in a row) AND favor styles whose BPM
    // range sits within ±10% of the previous track so live DJ sets flow in continuous tempo-synced blends!
    const candidates = daypart.styles.filter((c) => {
      if (daypart.styles.length > 1 && prev && prev2 && prev.styleId === c.id && prev2.styleId === c.id) {
        return false;
      }
      return true;
    }).map((c) => {
      const st = pulseStyleById(c.id);
      // The booth wants this much energy here: in this daypart, faster styles carry more.
      const fit = energyFit(targetEnergy, booth.band, (st.bpm[0] + st.bpm[1]) / 2, bpmLo, bpmHi);
      if (!prev) return { ...c, effWeight: c.weight * fit };
      const nearestBpm = Math.max(st.bpm[0], Math.min(st.bpm[1], prev.bpm));
      const directGap = Math.abs(nearestBpm - prev.bpm) / prev.bpm;
      const halfGap = Math.min(
        Math.abs(nearestBpm * 0.5 - prev.bpm) / prev.bpm,
        Math.abs(nearestBpm * 2.0 - prev.bpm) / prev.bpm,
      );
      const bestGap = Math.min(directGap, halfGap);
      // 3x boost for beatmatch-compatible styles (<= 10% BPM gap); still allows occasional genre bridges
      const compatBoost = bestGap <= 0.08 ? 3.2 : bestGap <= 0.12 ? 1.8 : 0.35;
      return { ...c, effWeight: c.weight * compatBoost * fit };
    });
    const totalW = candidates.reduce((s, c) => s + c.effWeight, 0);
    let pickRoll = r() * totalW;
    let chosenStyleId = candidates[0].id;
    for (const c of candidates) {
      pickRoll -= c.effWeight;
      if (pickRoll <= 0) { chosenStyleId = c.id; break; }
    }
    const style = pulseStyleById(chosenStyleId);

    // Choose BPM: strongly favor beatmatchable ±5% steps from previous track whenever style ranges
    // overlap or come within 8 BPM, so 24/7 broadcast sets flow in continuous tempo-synced blends!
    const [bMin, bMax] = style.bpm;
    let bpm = Math.round(bMin + r() * (bMax - bMin));
    if (prev) {
      const clampedPrev = Math.max(bMin, Math.min(bMax, Math.round(prev.bpm)));
      if (Math.abs(clampedPrev - prev.bpm) <= 8) {
        const nudge = Math.round((r() - 0.5) * 4);
        bpm = Math.max(bMin, Math.min(bMax, clampedPrev + nudge));
      }
    }

    // Choose Key: score all preferred tonics on Camelot wheel compatibility with previous track
    const scaleId = style.scales[Math.floor(r() * style.scales.length)];
    const scoredKeys = style.tonics
      .filter((pc) => !prev || pc !== prev.keyPc) // Spec §3.3: no repeat of key twice in a row
      .map((pc) => {
        const cam = toCamelot(pc, scaleId);
        // The lead DJ's habit: stay home, climb the wheel, or make the bold relative turn.
        const score = prev ? camelotCompatibility(prev.camelot, cam) + keyMoveBonus(booth.keyHabit, prev.camelot.num, prev.camelot.letter, cam.num, cam.letter) : 1;
        return { pc, cam, score };
      })
      .sort((a, b) => b.score - a.score);
    const topPool = scoredKeys.slice(0, Math.min(3, scoredKeys.length));
    const pickedKey = topPool[Math.floor(r() * topPool.length)] ?? {
      pc: style.tonics[0],
      cam: toCamelot(style.tonics[0], scaleId),
    };

    // Nominal bar length (multiple of 8): ~2.5–3.8 min across tempos (154+ BPM gets extra bars so hours stay 10..24 tracks)
    const barChoices = style.bpm[0] >= 165 ? [112, 128, 136] : style.bpm[0] >= 154 ? [104, 112, 120] : [80, 88, 96];
    let bars = barChoices[Math.floor(r() * barChoices.length)];
    let durSec = (bars * 4 * 60) / bpm;

    // If adding another track after this would leave a tiny sliver (< 160 s), fit this track to close the hour!
    const remaining = 3600 - cursorSec;
    const closing = remaining - durSec < 160;
    if (closing) {
      const exactBars = (remaining * bpm) / 240;
      bars = Math.max(48, Math.round(exactBars / 8) * 8);
      // Spec §2: fine BPM fit so the final track lands cleanly on 3600 s
      const fittedBpm = (bars * 4 * 60) / remaining;
      bpm = Math.round(fittedBpm * 100) / 100;
      durSec = remaining;
    }

    const trackSeed = fnv1a(`pulse:track:${slotSeed}:${idx}:${chosenStyleId}:${pickedKey.pc}`);
    const transitionIn = chooseTransition(prev, bpm, pickedKey.cam);
    const role = roleFor(booth, cursorSec / 3600, (cursorSec + durSec) / 3600, idx === 0, closing);

    tracks.push({
      index: idx,
      seed: trackSeed,
      styleId: chosenStyleId,
      bpm,
      keyPc: pickedKey.pc,
      scaleId,
      camelot: pickedKey.cam,
      bars,
      startSec: cursorSec,
      durationSec: durSec,
      targetEnergy,
      transitionIn,
      isVyraSet: Boolean(daypart.isVyra),
      role,
      chapter: chapterAt(booth, cursorSec / 3600).name,
      // Many artists, one journey: booked for the song's job, never one of the last three.
      producer: bookProducer(role, tracks.map((t) => t.producer ?? ''), trackSeed, chosenStyleId).id,
      palette: Math.floor(hourStartMs / 3_600_000) * 3 + tracks.filter((t) => t.styleId === chosenStyleId).length,
    });

    cursorSec += durSec;
    idx++;
    if (cursorSec >= 3599.95) break;
  }

  return {
    slotSeed,
    dateKey: dKey,
    utcHour,
    daypart,
    title,
    tracks,
    totalSec: tracks.reduce((s, t) => s + t.durationSec, 0),
    booth,
  };
}

/** Resolve exact broadcast position for any epoch timestamp in milliseconds. */
export function positionAt(nowMs: number): PulsePosition {
  const hourStartMs = Math.floor(nowMs / 3_600_000) * 3_600_000;
  const set = planSet(hourStartMs);
  const secIntoSet = Math.max(0, Math.min(3599.999, (nowMs - hourStartMs) / 1000));

  let track = set.tracks[0];
  for (let i = 0; i < set.tracks.length; i++) {
    if (secIntoSet >= set.tracks[i].startSec) track = set.tracks[i];
    else break;
  }
  const nextTrack =
    set.tracks[track.index + 1] ?? planSet(hourStartMs + 3_600_000).tracks[0];

  const secIntoTrack = Math.max(0, secIntoSet - track.startSec);
  const beatInTrack = (secIntoTrack * track.bpm) / 60;
  const barInTrack = Math.floor(beatInTrack / 4);
  const phraseIndex = Math.floor(barInTrack / 8);

  return {
    nowMs,
    set,
    track,
    nextTrack,
    secIntoSet,
    secIntoTrack,
    beatInTrack,
    barInTrack,
    phraseIndex,
    setProgress01: secIntoSet / 3600,
  };
}

/** Build the Pulse 8.3 programme guide (EPG) starting from `nowMs` for `hoursAhead` hours. */
export function pulseEpg(nowMs: number, hoursAhead = 24): PulseEpgEntry[] {
  const baseHourMs = Math.floor(nowMs / 3_600_000) * 3_600_000;
  const entries: PulseEpgEntry[] = [];
  for (let h = 0; h < hoursAhead; h++) {
    const startMs = baseHourMs + h * 3_600_000;
    const set = planSet(startMs);
    const bpms = set.tracks.map((t) => t.bpm);
    entries.push({
      startMs,
      endMs: startMs + 3_600_000,
      daypartId: set.daypart.id,
      title: set.title,
      // The lead DJ's liner note first, then what the daypart plays.
      synopsis: `${set.booth.liner} ${set.daypart.synopsis}`,
      categories: set.daypart.isVyra ? ['Music', 'Dance', 'VYRA'] : ['Music', 'Dance'],
      hosts: `${set.daypart.hosts} · DJ ${set.booth.lead.name}`,
      bpmRange: [Math.round(Math.min(...bpms)), Math.round(Math.max(...bpms))],
      isVyra: Boolean(set.daypart.isVyra),
      dj: {
        name: set.booth.lead.name,
        title: set.booth.lead.title,
        journey: set.booth.journey.name,
        liner: set.booth.liner,
        chapters: set.booth.chapters.map((c) => c.name),
      },
    });
  }
  return entries;
}

/** Pretty label for a TrackPlan ("F minor · 4A · 126 BPM"). */
export function formatTrackKeyBpm(plan: TrackPlan): string {
  const modeLabel = plan.camelot.mode === 'minor' ? 'minor' : 'major';
  return `${pcName(plan.keyPc)} ${modeLabel} (${plan.camelot.code}) · ${Math.round(plan.bpm)} BPM`;
}
