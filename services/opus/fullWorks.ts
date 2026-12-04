// Opus 8.4: complete works on air.
//
// The broadcast plays whole pieces from Plajah's own score archive, not excerpts:
//   • OpenScore Orchestra: 22 complete orchestral works (Beethoven 1–9, Brahms 1–4, …), movements in order
//   • OpenScore String Quartets: complete quartets, movements in order
//   • Mutopia: complete keyboard, organ and string pieces
//
// `fullWorksManifest.json` is built offline by `scripts/opus/buildFullWorksManifest.ts`, which
// downloads every score once, parses it with the real reader and records each movement's
// performed duration. The schedule plans whole days from those durations; the player fetches
// and joins the movements only when a work goes on air.

import manifestJson from './fullWorksManifest.json';
import type { ScoreCatalog, ScoreEntry } from '../scoreCatalog';
import { getPlatformScoreCatalog, loadPlatformScoreToOpus } from './platformScores';
import type { AcousticVenueId, OpusEra, OpusMovement, OpusRigId, OpusScore } from './types';

export type FullWorkKind = 'symphonic' | 'quartet' | 'keyboard' | 'organ' | 'strings';

export interface FullWorkMovement {
  entryId: string;
  title: string;
  sec: number;
}

export interface FullWork {
  key: string;
  kind: FullWorkKind;
  composer: string;
  title: string;
  era: OpusEra;
  venue: AcousticVenueId;
  forces: string;
  movements: FullWorkMovement[];
  /** Performed length including the pauses between movements. */
  totalSec: number;
  rigs: OpusRigId[];
}

export interface FullWorksManifest {
  builtAt: string;
  works: FullWork[];
}

/** Silence between movements (players settle, the hall rings out, the host may speak). */
export const MOVEMENT_PAUSE_SEC = 7;

export const FULL_WORKS_MANIFEST = manifestJson as unknown as FullWorksManifest;
export const FULL_WORKS: readonly FullWork[] = FULL_WORKS_MANIFEST.works;
const BY_KEY = new Map(FULL_WORKS.map((w) => [w.key, w]));

export function fullWorkByKey(key: string): FullWork | undefined {
  return BY_KEY.get(key);
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI'];

/**
 * Join already-parsed movements into ONE `OpusScore` (one programme item, movements in order),
 * so the renderer, playbill and movement progress treat it as a single work.
 */
export function joinMovementScores(work: FullWork, parts: OpusScore[]): OpusScore {
  if (parts.length === 0) throw new Error(`No movements for ${work.key}`);
  const first = parts[0];
  const movements: OpusMovement[] = [];
  const events: OpusScore['events'] = [];
  let offset = 0;
  parts.forEach((p, i) => {
    const m0 = p.movements[0];
    const label = work.movements[i]?.title ?? p.title;
    const tempo = m0?.title && m0.title !== 'Complete Score' ? m0.title : '';
    const numeral = parts.length > 1 ? `${ROMAN[i] ?? i + 1}. ` : '';
    movements.push({
      ...(m0 ?? first.movements[0]),
      index: i,
      title: `${numeral}${tempo || label}`,
      at: offset,
      end: offset + p.durationSec,
      sections: (m0?.sections ?? []).map((s) => ({ ...s, at: s.at + offset, end: s.end + offset })),
    });
    for (const e of p.events) events.push({ ...e, at: e.at + offset, movementIndex: i });
    offset += p.durationSec + (i < parts.length - 1 ? MOVEMENT_PAUSE_SEC : 0);
  });
  return {
    ...first,
    id: `work-${work.key}`,
    title: work.title,
    composer: work.composer,
    forces: work.forces || first.forces,
    venue: work.venue,
    durationSec: offset,
    movements,
    events,
    programmeNote: parts.length > 1
      ? `The complete work, all ${parts.length} movements, performed from the public-domain score.`
      : first.programmeNote,
  };
}

const workCache = new Map<string, Promise<OpusScore>>();

/** Fetch every movement of a full work and join them into one playable score. Cached per work. */
export function loadFullWorkScore(work: FullWork, catalog?: ScoreCatalog | null): Promise<OpusScore> {
  let p = workCache.get(work.key);
  if (!p) {
    p = (async () => {
      const cat = catalog ?? (await getPlatformScoreCatalog('/scores/catalog.json'));
      if (!cat) throw new Error('Score catalog unavailable');
      const byId = new Map<string, ScoreEntry>(cat.entries.map((e) => [e.id, e]));
      const parts: OpusScore[] = [];
      for (const m of work.movements) {
        const entry = byId.get(m.entryId);
        if (!entry) throw new Error(`Catalog has no entry ${m.entryId}`);
        parts.push(await loadPlatformScoreToOpus(cat, entry));
      }
      return joinMovementScores(work, parts);
    })();
    p.catch(() => workCache.delete(work.key));
    workCache.set(work.key, p);
    // Keep the cache small: a work is a few MB of events
    if (workCache.size > 4) {
      const oldest = workCache.keys().next().value as string;
      if (oldest !== work.key) workCache.delete(oldest);
    }
  }
  return p;
}
