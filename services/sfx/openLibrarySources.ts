/**
 * services/sfx/openLibrarySources.ts — Federated Open-Source SFX Catalog & Verified Pack Directory.
 *
 * Connects Plajah Sound Studio to MILLIONS of real-world, open-licensed sound effects & field
 * recordings without violating third-party redistribution terms (FABULA_SOUND_DESIGN_SPEC.md §8):
 *   1. Wikimedia Commons Audio (CC0 / PD / CC-BY) — zero API key, open MediaWiki API
 *   2. Internet Archive Open Sound Effects, NASA Audio & NPS Natural Soundscapes (PD / CC0) — zero API key
 *   3. Openverse CC0 / PD Audio Index — zero API key
 *   4. Optional User BYOK Freesound v2 — strictly user-configured key, never bundled as platform resale
 *   5. Curated Open-Source CC0 Downloadable Packs (Kenney CC0, OpenGameArt CC0, NASA PD, NPS PD)
 *      for bulk ingestion via `scripts/sfx/ingestOpenSfxLibrary.ts` or in-app folder import!
 */

import type { SfxLibraryAsset, UcsCategoryId } from './types';

export interface OpenSfxSourceDescriptor {
  id: 'wikimedia' | 'internet-archive' | 'openverse' | 'freesound';
  name: string;
  blurb: string;
  approxCatalogSize: string;
  licenses: string;
  requiresUserApiKey: boolean;
  liveFederatedSearch: boolean;
  allowedMediaHosts: string[];
}

export const OPEN_SFX_SOURCES: OpenSfxSourceDescriptor[] = [
  {
    id: 'wikimedia',
    name: 'Wikimedia Commons Audio',
    blurb: 'Real-world field recordings, ambiences, doors, nature, crowds, weather & machinery.',
    approxCatalogSize: '180,000+ audio files',
    licenses: 'CC0 · Public Domain · CC-BY (with auto-attribution)',
    requiresUserApiKey: false,
    liveFederatedSearch: true,
    allowedMediaHosts: ['upload.wikimedia.org'],
  },
  {
    id: 'internet-archive',
    name: 'Internet Archive + NASA / NPS Soundscapes',
    blurb: 'Public-domain foley archives, NASA space audio, National Park Service natural soundscapes & vintage FX.',
    approxCatalogSize: '450,000+ audio items',
    licenses: 'Public Domain · CC0',
    requiresUserApiKey: false,
    liveFederatedSearch: true,
    allowedMediaHosts: ['archive.org'],
  },
  {
    id: 'openverse',
    name: 'Openverse CC0 Audio',
    blurb: 'Aggregated Creative Commons Zero & Public Domain recordings indexed by WordPress Openverse.',
    approxCatalogSize: '600,000+ open audio tracks',
    licenses: 'CC0 · Public Domain Mark',
    requiresUserApiKey: false,
    liveFederatedSearch: true,
    allowedMediaHosts: ['upload.wikimedia.org', 'cdn.freesound.org', 'archive.org'],
  },
  {
    id: 'freesound',
    name: 'Freesound v2 (User BYOK)',
    blurb: 'Search 600,000+ community sound effects filtered strictly to CC0 using your own Freesound API token.',
    approxCatalogSize: '600,000+ sounds (BYOK)',
    licenses: 'CC0 filter (User API token)',
    requiresUserApiKey: true,
    liveFederatedSearch: true,
    allowedMediaHosts: ['cdn.freesound.org', 'freesound.org'],
  },
];

export interface CuratedCc0Pack {
  id: string;
  name: string;
  author: string;
  license: 'CC0' | 'PD';
  approxCount: string;
  categories: UcsCategoryId[];
  homepageUrl: string;
  notes: string;
}

/**
 * Verified open-source CC0 / Public Domain packs users or admins can download and bulk-index
 * directly into their Plajah SFX Vault using `scripts/sfx/ingestOpenSfxLibrary.ts` or folder import.
 */
export const CURATED_CC0_OPEN_PACKS: CuratedCc0Pack[] = [
  {
    id: 'kenney-impact-sounds',
    name: 'Kenney Impact, Foley, Interface & Sci-Fi CC0 Collection',
    author: 'Kenney.nl',
    license: 'CC0',
    approxCount: '1,200+ WAV/OGG files',
    categories: ['FGHT', 'FOLEY', 'UI', 'SCIFI', 'MECH'],
    homepageUrl: 'https://kenney.nl/assets?q=audio',
    notes: '100% CC0 Public Domain — impacts, footsteps, UI clicks, doors, sci-fi lasers, RPG foley.',
  },
  {
    id: 'nps-natural-soundscapes',
    name: 'U.S. National Park Service Natural Soundscapes Archive',
    author: 'National Park Service (U.S. Gov)',
    license: 'PD',
    approxCount: '500+ field recordings',
    categories: ['AMB', 'WETH', 'WATR', 'CREA'],
    homepageUrl: 'https://www.nps.gov/subjects/sound/sound-gallery.htm',
    notes: 'U.S. Federal Public Domain — Yellowstone, Yosemite, Grand Canyon wind, rivers, wildlife, storms.',
  },
  {
    id: 'nasa-audio-collection',
    name: 'NASA Open Space & Rocket Audio Collection',
    author: 'NASA (U.S. Gov)',
    license: 'PD',
    approxCount: '350+ recordings',
    categories: ['SCIFI', 'EXPL', 'MECH', 'AMB'],
    homepageUrl: 'https://images.nasa.gov/',
    notes: 'Public Domain — rocket launches, plasma wave sonifications, telemetry beeps, mission ambiences.',
  },
  {
    id: 'opengameart-cc0-foley',
    name: 'OpenGameArt CC0 Foley, Weapons & Ambience Packs',
    author: 'OpenGameArt Contributors',
    license: 'CC0',
    approxCount: '5,000+ CC0 assets',
    categories: ['FGHT', 'WEAP', 'FOLEY', 'AMB', 'CREA', 'EXPL'],
    homepageUrl: 'https://opengameart.org/art-search-advanced?field_art_type_tid[]=13&field_art_licenses_tid[]=4',
    notes: 'Filter strictly by CC0 license on OpenGameArt; import folders directly into Plajah My Library.',
  },
  {
    id: 'wikimedia-sound-effects-cc0',
    name: 'Wikimedia Commons CC0 Field Recordings',
    author: 'Wikimedia Commons',
    license: 'CC0',
    approxCount: '50,000+ CC0/PD audio files',
    categories: ['AMB', 'ROOM', 'CROWD', 'WETH', 'WATR', 'MECH', 'CREA'],
    homepageUrl: 'https://commons.wikimedia.org/wiki/Category:CC-Zero_audio',
    notes: 'Searchable live right inside Plajah Sound Studio without leaving the editor.',
  },
];

/** SSRF-safe allowlist check for remote open-audio proxy URLs. */
export function isAllowedOpenAudioUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return (
      host === 'upload.wikimedia.org' ||
      host === 'archive.org' ||
      host.endsWith('.archive.org') ||
      host === 'cdn.freesound.org' ||
      host === 'freesound.org' ||
      host === 'images-assets.nasa.gov'
    );
  } catch {
    return false;
  }
}

export interface OpenLibrarySearchResponse {
  query: string;
  sourcesQueried: string[];
  results: SfxLibraryAsset[];
  warnings: string[];
}

/** Client helper to call `/api/sfx/library/search` cleanly with graceful offline handling. */
export async function searchOpenSfxLibrary(opts: {
  query: string;
  category?: UcsCategoryId | 'ALL';
  sources?: Array<'wikimedia' | 'internet-archive' | 'openverse' | 'freesound'>;
  cc0Only?: boolean;
  limit?: number;
  signal?: AbortSignal;
}): Promise<OpenLibrarySearchResponse> {
  const params = new URLSearchParams();
  params.set('q', opts.query.trim());
  if (opts.category && opts.category !== 'ALL') params.set('category', opts.category);
  if (opts.sources?.length) params.set('sources', opts.sources.join(','));
  if (opts.cc0Only) params.set('cc0Only', '1');
  if (opts.limit) params.set('limit', String(opts.limit));

  const res = await fetch(`/api/sfx/library/search?${params.toString()}`, {
    signal: opts.signal,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error || `Open SFX search failed (${res.status})`);
  }
  return (await res.json()) as OpenLibrarySearchResponse;
}

/** Build the CORS-clean, SSRF-allowlisted proxy URL for auditioning or cloning a remote open sound. */
export function proxiedOpenAudioUrl(remoteUrl: string): string {
  return `/api/sfx/library/proxy?url=${encodeURIComponent(remoteUrl)}`;
}
