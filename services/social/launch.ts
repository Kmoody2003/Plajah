// Social is the main street; Games, Chora, Reello, Cinema and Lorea are the buildings on it.
// Every way into one of those apps from Social goes through launch(), so Social never reaches into an
// app's internals: it names a target and the router turns it into the app's own navigation.
//
// Depths: 'inline' (plays inside a feed card) and 'sheet' (pulls up over the feed) arrive in phase 2;
// today every launch is 'full' and they fall through to the app itself.
//
// Kept free of Firebase/React imports: App.tsx does the fetching when an event needs it.

export type LaunchApp = 'games' | 'chora' | 'reello' | 'cinema' | 'lorea';
export type LaunchDepth = 'inline' | 'sheet' | 'full';
/** 'home' opens the app; 'create' opens the place you make things in it. */
export type LaunchIntent = 'home' | 'create';

export interface LaunchTarget {
  app: LaunchApp;
  /** A specific item: an album/track (Chora), video (Reello), title (Cinema) or book (Lorea). */
  id?: string;
  intent?: LaunchIntent;
  /** Where to pick up. Read by the apps as they learn to resume (phase 2). */
  resume?: { t?: number; page?: number; chapter?: string };
  depth?: LaunchDepth;
}

export const LAUNCH_APPS: Record<LaunchApp, { label: string; slug: string; createSlug: string }> = {
  // Games lead the street: the biggest draw for coming back.
  games:  { label: 'Games',  slug: 'games',  createSlug: 'games' },
  chora:  { label: 'Chora',  slug: 'chora',  createSlug: 'chora_studio' },
  reello: { label: 'Reello', slug: 'reello', createSlug: 'reello' },
  cinema: { label: 'Cinema', slug: 'cinema', createSlug: 'cinema' },
  lorea:  { label: 'Lorea',  slug: 'lorea',  createSlug: 'lorea_studio' },
};

/** App.tsx turns this into setView(experienceView(slug)). */
export const OPEN_EXPERIENCE_EVENT = 'plajah:open-experience';
/** Same event name ReelloUploadDock listens for (kept as a string so this file stays light). */
const REELLO_UPLOADER_EVENT = 'reello:open-uploader';

const RETURN_KEY = 'plajah.social.return';
const RETURN_TTL_MS = 30 * 60_000;

/**
 * Places off Social that aren't one of the five apps: the Front Row / Learn / Elevate / Plajah TV tabs and the Create
 * menu's New document (Tela), Make a movie or video (Fabula) and Build something real (Plajah Build).
 */
export type SocialPlace = 'front' | 'learn' | 'research' | 'elevate' | 'tv' | 'doc' | 'fabula' | 'build';
const PLACES: Record<SocialPlace, true> = { front: true, learn: true, research: true, elevate: true, tv: true, doc: true, fabula: true, build: true };
/** Where the trip went: one of the apps or one of the places. */
export type SocialTrip = LaunchApp | SocialPlace;
export interface SocialReturn { app: SocialTrip; at: number }

const emit = (name: string, detail?: unknown) => {
  try { window.dispatchEvent(new CustomEvent(name, { detail })); } catch { /* no window */ }
};
const openExperience = (slug: string) => emit(OPEN_EXPERIENCE_EVENT, { slug });
const navigate = (target: string, params?: Record<string, unknown>) => emit('NAVIGATE', { target, params });

/** Remember that the user walked off Social into an app, so the app can offer the way back. */
export function markSocialReturn(app: SocialTrip): void {
  try { sessionStorage.setItem(RETURN_KEY, JSON.stringify({ app, at: Date.now() } satisfies SocialReturn)); } catch { /* */ }
  emit('plajah:social-return-changed');
}

export function readSocialReturn(now = Date.now()): SocialReturn | null {
  try {
    const raw = sessionStorage.getItem(RETURN_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as SocialReturn;
    if (!v || (!LAUNCH_APPS[v.app as LaunchApp] && !PLACES[v.app as SocialPlace]) || typeof v.at !== 'number' || now - v.at > RETURN_TTL_MS) return null;
    return v;
  } catch { return null; }
}

export function clearSocialReturn(): void {
  try { sessionStorage.removeItem(RETURN_KEY); } catch { /* */ }
  emit('plajah:social-return-changed');
}

/** Which app opens a Plajah release (an `albums` doc) by its type. Photos and untyped releases play in the player. */
export function appForRelease(type: string | undefined): LaunchApp {
  switch (type) {
    case 'VIDEO': return 'cinema';
    case 'BOOK': return 'lorea';
    case 'GAME': return 'games';
    default: return 'chora';
  }
}

/** What a target resolves to. Exported so it can be tested without a window. */
export type LaunchStep =
  | { kind: 'experience'; slug: string }
  | { kind: 'navigate'; target: string; params?: Record<string, unknown> }
  | { kind: 'event'; name: string; detail?: unknown; thenSlug?: string };

export function resolveLaunch(t: LaunchTarget): LaunchStep {
  const app = LAUNCH_APPS[t.app];
  if (t.intent === 'create') {
    // Reello's maker is the Upload Studio, which opens over whatever view is showing.
    if (t.app === 'reello') return { kind: 'event', name: REELLO_UPLOADER_EVENT, detail: {}, thenSlug: app.slug };
    return { kind: 'experience', slug: app.createSlug };
  }
  if (t.id) {
    switch (t.app) {
      case 'chora':  return { kind: 'navigate', target: 'PLAYER', params: { albumId: t.id } };
      case 'reello': return { kind: 'navigate', target: 'RELLO', params: { videoId: t.id } };
      case 'cinema': return { kind: 'event', name: 'plajah:open-movie', detail: { id: t.id } };
      case 'lorea':  return { kind: 'event', name: 'plajah:open-book', detail: { id: t.id } };
    }
  }
  return { kind: 'experience', slug: app.slug };
}

/** What opening a place resolves to. Learn and Elevate use App's portal doors when signed in, so each person
 *  lands on their own home (student home, org hub); signed out, the public pages. */
export function resolvePlace(place: SocialPlace, signedIn: boolean): LaunchStep {
  switch (place) {
    case 'front':   return { kind: 'navigate', target: 'DASHBOARD' };
    case 'learn':   return signedIn ? { kind: 'navigate', target: 'PORTAL', params: { portal: 'academia' } } : { kind: 'experience', slug: 'learn' };
    case 'elevate': return signedIn ? { kind: 'navigate', target: 'PORTAL', params: { portal: 'elevate' } } : { kind: 'experience', slug: 'elevate' };
    case 'research': return { kind: 'experience', slug: 'museion' };
    case 'tv':      return { kind: 'navigate', target: 'LIVE_HUB' };
    case 'doc':     return { kind: 'event', name: 'plajah:openTela', detail: { newDoc: true } };
    case 'fabula':  return { kind: 'experience', slug: 'fabula' };
    case 'build':   return { kind: 'experience', slug: 'build' };
  }
}

function run(step: LaunchStep): void {
  switch (step.kind) {
    case 'experience': openExperience(step.slug); break;
    case 'navigate': navigate(step.target, step.params); break;
    case 'event':
      if (step.thenSlug) openExperience(step.thenSlug);
      emit(step.name, step.detail);
      break;
  }
}

/** Leave Social for a tab destination or a Create-menu maker, with the way back. */
export function openPlace(place: SocialPlace, signedIn: boolean): void {
  markSocialReturn(place);
  run(resolvePlace(place, signedIn));
}

/** The Front Row tab: the site's Front Row home (carousels from across Plajah). */
export function openFrontRow(): void { openPlace('front', true); }

/** Walk off Social into an app. The single entry point every door, card and menu item uses. */
export function launch(t: LaunchTarget): void {
  markSocialReturn(t.app);
  run(resolveLaunch(t));
}
