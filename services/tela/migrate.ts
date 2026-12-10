// migrate — every Tela document passes through migrateTelaDoc on load (this device, cloud copy,
// shared co-editing copy, version restore, .tela import). Each step upgrades one schema version,
// so a file saved by any earlier build opens in this one; a file from a newer build is left as it
// is (unknown fields survive the JSON round trip) rather than downgraded.

import type { TelaDoc } from '../../types';
import { CANVAS_BRAND } from './telaBrand';

/** Bump when the stored shape changes, and add the step that upgrades from the previous version. */
export const TELA_SCHEMA_VERSION = 1;

type Raw = Record<string, any>;

/** MIGRATIONS[n] upgrades a version-n document to n+1. */
const MIGRATIONS: Array<(d: Raw) => Raw> = [
  // 0 → 1: documents before versioning. Fill the fields every reader assumes are there.
  d => {
    const now = Date.now();
    const frames = Array.isArray(d.frames) ? d.frames.filter((f: unknown) => f && typeof f === 'object') : [];
    const devices = d.devices && typeof d.devices === 'object' && !Array.isArray(d.devices) ? d.devices : {};
    return {
      ...d,
      // The old default name; a title someone typed is never touched.
      title: typeof d.title !== 'string' || d.title === 'Untitled canvas' ? 'Untitled document' : d.title,
      ownerId: typeof d.ownerId === 'string' ? d.ownerId : 'local',
      frames,
      devices,
      createdAt: Number.isFinite(d.createdAt) ? d.createdAt : (Number.isFinite(d.updatedAt) ? d.updatedAt : now),
      updatedAt: Number.isFinite(d.updatedAt) ? d.updatedAt : (Number.isFinite(d.createdAt) ? d.createdAt : now),
    };
  },
];

export function schemaVersionOf(doc: unknown): number {
  const v = (doc as Raw | null)?.schemaVersion;
  return Number.isInteger(v) && v >= 0 ? v : 0;
}

/** True when the file came from a newer build than this one. */
export function isFromNewerBuild(doc: unknown): boolean {
  return schemaVersionOf(doc) > TELA_SCHEMA_VERSION;
}

/** Upgrades a parsed document to the current schema. Throws only when it isn't a document at all. */
export function migrateTelaDoc<T = TelaDoc>(input: unknown): T {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error(`Not a ${CANVAS_BRAND} document`);
  let d = input as Raw;
  if (typeof d.id !== 'string' || !d.id) throw new Error(`Not a ${CANVAS_BRAND} document (no id)`);
  const from = schemaVersionOf(d);
  if (from > TELA_SCHEMA_VERSION) return d as T;
  for (let v = from; v < TELA_SCHEMA_VERSION; v++) d = MIGRATIONS[v](d);
  return (from === TELA_SCHEMA_VERSION ? d : { ...d, schemaVersion: TELA_SCHEMA_VERSION }) as T;
}
