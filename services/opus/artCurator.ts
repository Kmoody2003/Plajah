// Opus 8.4 — Museum & Plajah Art Collection Visual Curator.
//
// Pairs every classical work on air with real, open-access public-domain master paintings from
// Plajah's existing museum services:
//   • Art Institute of Chicago Open Access + IIIF (`api.artic.edu`)
//   • The Metropolitan Museum of Art Open Access (`collectionapi.metmuseum.org`)
//   • Cleveland Museum of Art Open Access CC0 (`openaccess-api.clevelandart.org`)
//   • Plajah's `artMuseumService.ts` (`/api/museum/art` proxy when in main app, direct CORS fallback in labs)
//   • Era-matched curatorial wings: Renaissance, Baroque Chiaroscuro, Classical Salons, Romantic
//     Landscapes, and Impressionist Plein-Air!

import { searchArtworks, type ArtWork } from '../artMuseumService';
import type { OpusEra } from './types';

export interface CuratedMuseumPiece {
  id: string;
  title: string;
  artist: string;
  date: string;
  medium: string;
  institution: string;
  imageUrl: string;
  thumbUrl: string;
  sourceUrl: string;
  era: OpusEra;
  isPublicDomain: true;
}

interface EraWingQuery {
  era: OpusEra;
  queries: string[];
  clevelandQuery: string;
}

const ERA_WINGS: Record<OpusEra, EraWingQuery> = {
  Renaissance: {
    era: 'Renaissance',
    queries: ['Renaissance oil painting landscape', 'Botticelli Raphael Italian Renaissance'],
    clevelandQuery: 'Renaissance painting',
  },
  Baroque: {
    era: 'Baroque',
    queries: ['Rembrandt Vermeer Baroque oil painting', 'Dutch Golden Age still life painting'],
    clevelandQuery: 'Baroque painting',
  },
  Classical: {
    era: 'Classical',
    queries: ['Canaletto Venice painting', 'Neoclassical landscape oil painting 18th century'],
    clevelandQuery: '18th century painting landscape',
  },
  Romantic: {
    era: 'Romantic',
    queries: ['Turner landscape seascape oil painting', 'Romanticism landscape sunset oil painting'],
    clevelandQuery: 'Romantic landscape painting',
  },
  Impressionist: {
    era: 'Impressionist',
    queries: ['Monet Water Lilies Impressionism painting', 'Pissarro Renoir landscape oil painting'],
    clevelandQuery: 'Monet Impressionism painting',
  },
};

const eraMuseumCache = new Map<OpusEra, CuratedMuseumPiece[]>();

function institutionLabel(source: ArtWork['source']): string {
  return source === 'artic' ? 'Art Institute of Chicago' : 'The Metropolitan Museum of Art';
}

/** Direct CORS-open Cleveland Museum of Art CC0 query (always works cleanly even in standalone labs!). */
async function fetchClevelandPaintings(query: string, era: OpusEra, limit = 10): Promise<CuratedMuseumPiece[]> {
  try {
    const url = `https://openaccess-api.clevelandart.org/api/artworks/?q=${encodeURIComponent(query)}&cc0=1&has_image=1&type=Painting&limit=${limit}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(9000) });
    if (!res.ok) return [];
    const json = await res.json();
    const items: any[] = Array.isArray(json?.data) ? json.data : [];
    return items
      .filter((a) => a?.images?.web?.url)
      .map((a): CuratedMuseumPiece => ({
        id: `cleveland-${a.id}`,
        title: a.title || 'Untitled',
        artist: a.creators?.[0]?.description || a.culture?.[0] || 'European Master',
        date: a.creation_date || '',
        medium: a.technique || 'Oil on canvas',
        institution: 'Cleveland Museum of Art (CC0)',
        imageUrl: a.images.web.url,
        thumbUrl: a.images.web.url,
        sourceUrl: a.url || `https://www.clevelandart.org/art/${a.accession_number || a.id}`,
        era,
        isPublicDomain: true,
      }));
  } catch {
    return [];
  }
}

/**
 * Fetch era-matched public-domain master paintings from Plajah's open-access museum network
 * (Art Institute of Chicago, The Met, and Cleveland Museum of Art CC0).
 * Never throws: returns `[]` cleanly when offline so Opus seamlessly displays procedural classical paintings.
 */
export async function fetchCuratedMuseumWing(era: OpusEra, limit = 18): Promise<CuratedMuseumPiece[]> {
  const cached = eraMuseumCache.get(era);
  if (cached && cached.length) return cached;

  const wing = ERA_WINGS[era] ?? ERA_WINGS.Classical;
  const [articMetRes, clevelandRes] = await Promise.allSettled([
    searchArtworks(wing.queries[0], { limit: Math.ceil(limit * 0.7), sources: ['artic', 'met'] }),
    fetchClevelandPaintings(wing.clevelandQuery, era, Math.ceil(limit * 0.6)),
  ]);

  const primary = articMetRes.status === 'fulfilled'
    ? articMetRes.value
      .filter((w) => w.isPublicDomain && w.imageUrl && /oil|canvas|panel|fresco|tempera|paint|watercolor|pastel/i.test(`${w.medium} ${w.title}`))
      .map((w): CuratedMuseumPiece => ({
        id: w.id,
        title: w.title,
        artist: w.artist,
        date: w.date,
        medium: w.medium || 'Oil on canvas',
        institution: institutionLabel(w.source),
        imageUrl: w.imageUrl,
        thumbUrl: w.thumbUrl,
        sourceUrl: w.sourceUrl,
        era,
        isPublicDomain: true,
      }))
    : [];

  const cleveland = clevelandRes.status === 'fulfilled' ? clevelandRes.value : [];

  // Interleave institutions for a rich, museum-quality gallery programme
  const merged: CuratedMuseumPiece[] = [];
  const seen = new Set<string>();
  const maxLen = Math.max(primary.length, cleveland.length);
  for (let i = 0; i < maxLen && merged.length < limit; i++) {
    for (const src of [primary[i], cleveland[i]]) {
      if (src && !seen.has(src.id) && merged.length < limit) {
        seen.add(src.id);
        merged.push(src);
      }
    }
  }

  if (merged.length) eraMuseumCache.set(era, merged);
  return merged;
}

/** Deterministic selection of a museum painting for a work + movement slot. */
export function pickMuseumPieceForWork(
  pieces: readonly CuratedMuseumPiece[],
  workSeed: number,
  movementIdx: number,
): CuratedMuseumPiece | null {
  if (!pieces.length) return null;
  const idx = Math.abs((workSeed ^ Math.imul(movementIdx + 1, 2654435761)) >>> 0) % pieces.length;
  return pieces[idx] ?? pieces[0];
}
