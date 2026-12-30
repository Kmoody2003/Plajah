// Launch targets for the per-experience launcher icons and the local-media fast path.
//
// Native shells put a hint in the start URL so it is readable synchronously before React mounts:
//   ?view=<slug>   — an experience icon (Chora, Reello, …) was tapped. App.tsx maps it to an AppView.
//   ?open=media    — the OS opened a local file in Plajah ("Open with", double-click in Explorer).
//                    index.tsx boots the lightweight LocalMediaLaunch shell instead of the full app.
//
// Keep the slugs in sync with: scripts/generate-experience-icons.mjs, AndroidManifest.xml
// (activity-alias meta-data), and windows-native/Plajah.WinUI/Package.appxmanifest (uap10:Parameters).
import type { AppView } from '../../types';

export const EXPERIENCE_VIEWS: Record<string, AppView> = {
  chora: 'MUSIC',
  reello: 'VIDEOS',
  taleo: 'MOVIES_TV',
  fabula: 'FABULA',
  pixels: 'PLAJAH_PIXELS',
  chora_studio: 'MELOS',
  'chora-studio': 'MELOS',
  academia: 'ACADEMIA_HOME',
  // Not launcher icons — hand-off targets from the local-media shell.
  photos: 'GLOBAL_PHOTOS',
  crossover: 'CROSSOVER',
  files: 'PLAJAH_DRIVE',
  drive: 'PLAJAH_DRIVE',
  hq: 'PLAJAH_DRIVE',
  plan: 'PLAN',
  planner: 'PLAN',
  // Default Phone / SMS app intents + call notifications (android/.../telecom/PhoneIntents.kt).
  phone: 'PHONE_HUB',
  // Shared landing-page links (services/deepLinkService 'app' → /share?type=app → /?view=<slug>).
  lorea: 'BOOKS',
  cinema: 'MOVIES_TV',
  sports: 'PLAJAH_SPORTS',
  social: 'FEED',
  games: 'GAMES',
  live: 'LIVE_HUB',
  // Social (services/social/launch.ts): Create menu makers and the signed-out Learn / Elevate tabs.
  lorea_studio: 'BOOK_STUDIO',
  build: 'PLAJAH_BUILD',
  learn: 'ACADEMIA_LANDING',
  elevate: 'PLAJAH_ELEVATE',
  // Social spotlight cards (services/feedSpotlightCore.ts): sneak peeks, museum pieces, the Conservatory.
  labs: 'PLAJAH_LABS',
  // Opens Museion on Research (services/museion/open.ts). ?view=research is the older manifesto page.
  museion: 'PLAJAH_LABS',
  museum: 'ART_GALLERY',
  conservatory: 'CHORA_CONSERVATORY',
};

export function experienceView(slug: string | null | undefined): AppView | null {
  if (!slug) return null;
  return EXPERIENCE_VIEWS[slug.toLowerCase()] ?? null;
}

export function isMediaLaunch(search: string = window.location.search): boolean {
  return new URLSearchParams(search).get('open') === 'media';
}

/**
 * Leave the media shell for the full app without a page reload: rewrite the URL to the
 * destination (so App's synchronous ?view= read picks it up) and let index.tsx swap trees.
 */
export function handOffToFullApp(viewSlug?: string): void {
  const url = viewSlug ? `/?view=${encodeURIComponent(viewSlug)}` : '/';
  try { window.history.replaceState(null, '', url); } catch { /* */ }
  window.dispatchEvent(new CustomEvent('plajah:mount-full-app'));
}

export interface ChannelFocusTarget {
  number?: string;
  ownerId?: string;
  sourceId?: string;
  plajahId?: string;
}

/**
 * Synchronously parse TV channel share / QR parameters from a URL query string and pathname.
 * Supports:
 * - ?channel=<num>&owner=<uid>&source=<id>&plajahId=<id> (buildChannelQrUrl)
 * - /share?type=channel&id=owner:<uid>|plajah:<id>|source:<id>&n=<num>&channel=<num>&source=<id> (buildShareUrl)
 * - ?ch=<num> or /channel/<num> or /ch/<num>
 */
export function parseChannelShareParams(
  search: string = typeof window !== 'undefined' ? window.location.search : '',
  pathname: string = typeof window !== 'undefined' ? window.location.pathname : '',
): ChannelFocusTarget | null {
  try {
    const params = new URLSearchParams(search);
    const shareType = (params.get('type') || '').toLowerCase();
    const rawId = String(params.get('id') || '').trim();
    const pathMatch = /^\/(?:channel|ch)\/([A-Za-z0-9_.:-]+)\/?$/i.exec(pathname);
    const pathChannel = pathMatch ? decodeURIComponent(pathMatch[1]) : null;

    const directChannel =
      params.get('channel') ||
      params.get('ch') ||
      pathChannel ||
      (shareType === 'channel' ? (params.get('n') || params.get('channel')) : null);

    const sourceParam =
      params.get('source') ||
      (rawId.startsWith('source:') ? rawId.slice('source:'.length) : undefined) ||
      undefined;
    const ownerParam =
      params.get('owner') ||
      (rawId.startsWith('owner:') ? rawId.slice('owner:'.length) : undefined) ||
      undefined;
    const plajahParam =
      params.get('plajahId') ||
      (rawId.startsWith('plajah:') ? rawId.slice('plajah:'.length) : undefined) ||
      (shareType === 'channel' && !sourceParam && !ownerParam && !directChannel && rawId && !rawId.startsWith('channel:') ? rawId : undefined) ||
      undefined;

    const isChannelLink =
      Boolean(directChannel) ||
      shareType === 'channel' ||
      Boolean(plajahParam) ||
      Boolean(ownerParam && sourceParam) ||
      (Boolean(sourceParam) && /^(fast_|live_|plajah_|sci_)/.test(sourceParam!));

    if (!isChannelLink) return null;

    const rawNum =
      directChannel ||
      params.get('n') ||
      (rawId.startsWith('channel:') ? rawId.slice('channel:'.length) : undefined);
    const cleanNum = rawNum && rawNum.trim() !== '—' && rawNum.trim() !== '-' ? rawNum.trim() : undefined;

    return {
      number: cleanNum,
      ownerId: ownerParam,
      sourceId: sourceParam,
      plajahId: plajahParam,
    };
  } catch {
    return null;
  }
}

// ── Shared-link launches ─────────────────────────────────────────────────────────────────────
// Captured at module load, i.e. BEFORE App's first navigation rewrites the URL (setView pushes the
// bare pathname, dropping ?id=…&type=…). A person opening a shared link wants the shared thing —
// not the globe launch page, a what's-new panel, the Smart Guide or the first-run letter.
function detectShareLaunch(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (parseChannelShareParams(window.location.search, window.location.pathname)) return true;
    const sp = new URLSearchParams(window.location.search);
    const keys = ['id', 'type', 'collection', 'reello', 'video', 'v', 'org', 'elevate', 'debate', 'club', 'livestream', 'stream',
      'room', 'callin', 'listen', 'invite', 'g', 'party', 'follow', 'recap', 'play', 'atlas', 'channel', 'ch', 'plajahId'];
    if (keys.some(k => sp.get(k))) return true;
    if (/^#g\//.test(window.location.hash)) return true;
    return /^\/(profile|release|event|clubs|athlete|book|artist|reello|video|share|channel|ch)(\/|$)/.test(window.location.pathname);
  } catch { return false; }
}
export const LAUNCHED_VIA_SHARE: boolean = detectShareLaunch();

// ── Reload resumes the current experience ───────────────────────────────────────────────────
// In-app navigation never writes the screen into the URL, so a browser reload used to boot at the
// bare origin (→ home). We remember the last stateless top-level screen per tab and restore it
// only when the page load is a genuine reload.
const RESUME_KEY = 'plajah_resume_view_v1';
const RESUMABLE_VIEWS = new Set<string>([
  ...Object.values(EXPERIENCE_VIEWS),
  'DASHBOARD', 'PLAJAH_HOME', 'FEED', 'LIVE_HUB', 'GAMES', 'BOOKS', 'PLAJAH_SPORTS', 'PLAJAH_LABS',
  'MOVIES_TV', 'VIDEOS', 'MUSIC', 'PLAJAH_BUSINESS', 'PLAJAH_ELEVATE', 'ORA', 'TERRA', 'APPS', 'TELA',
  'PLAJAH_FSE', 'ART_GALLERY', 'GLOBAL_PHOTOS', 'STUDENT_HOME', 'ACADEMIA_HOME',
]);

export function rememberResumeView(view: string, signedIn: boolean): void {
  try {
    if (signedIn && RESUMABLE_VIEWS.has(view)) sessionStorage.setItem(RESUME_KEY, view);
    else if (!signedIn) sessionStorage.removeItem(RESUME_KEY);
  } catch { /* private mode */ }
}

export function readResumeView(): AppView | null {
  try {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (nav?.type !== 'reload') return null;
    const v = sessionStorage.getItem(RESUME_KEY);
    return v && RESUMABLE_VIEWS.has(v) ? (v as AppView) : null;
  } catch { return null; }
}
