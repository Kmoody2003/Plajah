// services/resumeLookup.ts — turn a Continue Watching id back into the title, wherever it lives.
// The web and TV Cinema screens each had their own list of places to look, and neither knew the private locker.

import type { Album, Video } from '../types';
import type { ArchiveVideo } from './archiveContentService';

export type ResumeMatch = { kind: 'ITEM'; item: Video | Album } | { kind: 'ARCHIVE'; archive: ArchiveVideo };

export interface ResumeSources {
  personal: (id: string) => Promise<Video | null>;
  video: (id: string) => Promise<Video | null>;
  album: (id: string) => Promise<Album | null>;
  archive: (id: string) => Promise<ArchiveVideo | null>;
}

/** Ids minted by uploadPersonalVideo. */
export const isLockerVideoId = (id: string): boolean => id.startsWith('pvid_');

export async function findWatchedTitle(rawId: string, from: ResumeSources): Promise<ResumeMatch | null> {
  const id = rawId.replace(/-main$/, '');
  // A locker id is answered by the locker alone: it must never be looked up in a public collection.
  if (isLockerVideoId(id)) {
    const own = await from.personal(id).catch(() => null);
    return own ? { kind: 'ITEM', item: own } : null;
  }
  const item = (await from.video(id).catch(() => null)) || (await from.album(id).catch(() => null));
  if (item) return { kind: 'ITEM', item };
  const archive = await from.archive(id).catch(() => null);
  return archive ? { kind: 'ARCHIVE', archive } : null;
}
