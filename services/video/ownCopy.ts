// services/video/ownCopy.ts — Mux is no longer used. Schedules and records saved before that still name
// Mux addresses; this turns one into our own copy of the same film, when we have uploaded one.
import { MUX_FILM_REGISTRY } from '../../data/muxFilmRegistry';
import { OWN_FILM_REGISTRY } from '../../data/ownFilmRegistry';
import { bunnyHlsUrl } from '../bunnyStream/core';

const MUX_ID_IN_URL = /stream\.mux\.com\/([A-Za-z0-9]+)/i;

export type OwnCopies = Record<string, { bunnyVideoId: string; bunnyCdnHost: string; seconds: number; oldMuxId?: string }>;

/** film id and Mux id → our copy. Split out so it can be tested with a made-up registry. */
export function ownCopyIndex(own: OwnCopies, mux: Record<string, { muxPlaybackId: string }>) {
  const byMux = new Map<string, string>(), video = new Map<string, { host: string; guid: string }>();
  for (const [film, o] of Object.entries(own)) {
    const id = o.oldMuxId || mux[film]?.muxPlaybackId;
    if (!id) continue;
    byMux.set(id, bunnyHlsUrl(o.bunnyCdnHost, o.bunnyVideoId));
    video.set(id, { host: o.bunnyCdnHost, guid: o.bunnyVideoId });
  }
  return {
    byMuxId: (id?: string | null): string => (id && byMux.get(id)) || '',
    byFilm: (film?: string | null): string => {
      const o = film ? own[film.replace(/^public_domain_/, '')] : undefined;
      return o ? bunnyHlsUrl(o.bunnyCdnHost, o.bunnyVideoId) : '';
    },
    /** Our copy for a record that only knows its Mux id or Mux address. */
    video: (v: { muxPlaybackId?: string | null; url?: string | null }) =>
      video.get(v.muxPlaybackId || v.url?.match(MUX_ID_IN_URL)?.[1] || '') ?? null,
    /** The address to play: ours when it was a Mux address we hold a copy for, else unchanged. */
    address: (url: string): string => (url && byMux.get(url.match(MUX_ID_IN_URL)?.[1] || '')) || url,
  };
}

export const ownCopy = ownCopyIndex(OWN_FILM_REGISTRY, MUX_FILM_REGISTRY);
