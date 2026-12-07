import manifest from '../../data/landingClips.json';

/**
 * Landing-page background clips (encoded by scripts/encodeLandingClips.mjs into public/landing/).
 *   d/<slug>.mp4|webp  desktop 1280x720      m/<slug>.mp4|webp  phone 404x720 portrait crop
 *
 * IN_APP clips also ship inside the Android APK (assets/landing/m, copied by
 * `node scripts/encodeLandingClips.mjs --android`); the app serves them under the real plajah.com
 * URL, so they play instantly with no network. The phone player starts on one of these and falls
 * back to them whenever a downloaded clip is not ready yet — the background is never empty.
 */

export interface LandingClip { slug: string; seconds: number }
export type ClipTier = 'd' | 'm';

export const LANDING_CLIPS: LandingClip[] = manifest as LandingClip[];

/** A spread across what Plajah is for: cities, nature, music, film, school, calm, art. */
export const IN_APP: string[] = [
  'sunrise-over-city-skyline-f3cb5a7c',
  'drone-flying-over-tropical-rainf-c29f2baa',
  'band-recording-music-in-studio-8972d677',
  'teacher-guiding-students-in-clas-5945309e',
  'sunrise-over-mountains-and-lake-59cd91c2',
  'film-crew-operating-camera-crane-742bb900',
  'humpback-whales-swimming-in-ocean-d92663cd',
  'people-meditating-on-outdoor-deck-e475eefa',
  'art-exhibit-in-museum-gallery-35752ea8',
  'drone-flying-over-coastal-city-f8f64ad3',
  'songwriters-gathered-around-piano-0977215f',
  'golden-eagle-soaring-mountain-peaks-8efbf975',
];

/** The clip the next visit opens on. index.html reads this key to preload its poster before the
 *  bundle loads, so the first paint is already the picture. */
export const LEAD_KEY = 'plajah.landingLead.v1';

export const clipUrl = (slug: string, tier: ClipTier, kind: 'mp4' | 'webp') => `/landing/${tier}/${slug}.${kind}`;

export const isAndroidApp = () => typeof navigator !== 'undefined' && /Plajah\/[\d.]+ Android/.test(navigator.userAgent);

const known = (slug: string | null) => !!slug && LANDING_CLIPS.some(c => c.slug === slug);

export function readLead(): string {
  try { const s = localStorage.getItem(LEAD_KEY); if (known(s)) return s as string; } catch { /* private mode */ }
  return IN_APP.find(known) || LANDING_CLIPS[0]?.slug || IN_APP[0];
}

/** Pick (and remember) a different in-app clip to open the next visit. */
export function rollNextLead(current: string) {
  const pool = IN_APP.filter(s => s !== current && known(s));
  if (!pool.length) return;
  try { localStorage.setItem(LEAD_KEY, pool[Math.floor(Math.random() * pool.length)]); } catch { /* */ }
}

const shuffle = <T,>(a: T[]) => { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };

/** Play order after the lead: everything else, shuffled. */
export const playOrder = (lead: string): string[] => shuffle(LANDING_CLIPS.map(c => c.slug).filter(s => s !== lead));
