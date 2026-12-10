// Theme preferences: the overall look plus an optional look per app (Chora, Reello, Cinema, Stage,
// Fabula, Tela, Lorea). One module so App.tsx (which applies the theme) and Settings (which edits it)
// read and write the same thing.
//
// Rules (2026-11-30):
// - New people default to AUTO: follow the device's light/dark setting.
// - Anyone who already picked a theme keeps it. A saved choice is never rewritten.
// - Each app can override the overall look: Follow overall / Auto / Light / Dark.
// - Media apps (Chora, Reello, Cinema, Stage, Fabula) default to Dark — but ONLY while the overall
//   look is Auto. Someone who chose a theme by hand keeps that theme in every app until they set an
//   app themselves.

import { CANVAS_BRAND } from '../tela/telaBrand';
export type ThemeType = 'LIGHT' | 'DARK' | 'PASTEL' | 'PLAJAH' | 'BIG_SCREEN' | 'PHONE' | 'ETHEREAL' | 'NEBULA' | 'CITRUS';
export type OverallChoice = ThemeType | 'AUTO';
export type AppPref = 'follow' | 'auto' | 'light' | 'dark';
export type AppId = 'chora' | 'reello' | 'cinema' | 'stage' | 'fabula' | 'tela' | 'lorea';

export interface ThemeApp { id: AppId; label: string; media: boolean; views: string[] }

export const THEME_APPS: ThemeApp[] = [
  { id: 'chora',  label: 'Chora',  media: true,  views: ['MUSIC', 'PLAYER', 'PLAYER_DETAIL', 'MIX_PLAYER', 'CHORA_MIXER', 'CHORA_ARTIST', 'CHORA_HISTORY', 'CHORA_CONSERVATORY', 'CHORA_ALBUM_PUBLISHED'] },
  { id: 'reello', label: 'Reello', media: true,  views: ['VIDEOS', 'REELLO', 'RELLO', 'VIDEO_MANAGER'] },
  { id: 'cinema', label: 'Cinema', media: true,  views: ['MOVIES_TV', 'MOVIE_UX'] },
  { id: 'stage',  label: 'Stage',  media: true,  views: ['AMBO', 'AMBO_PRO', 'CROSSOVER'] },
  { id: 'fabula', label: 'Fabula', media: true,  views: ['FABULA'] },
  { id: 'tela',   label: CANVAS_BRAND,   media: false, views: ['TELA'] },
  { id: 'lorea',  label: 'Lorea',  media: false, views: ['BOOKS', 'BOOK_READER', 'BOOK_STUDIO', 'AUDIO_BOOK_STUDIO', 'LOREA_LEXICON', 'LOREA_EXHIBITS'] },
];

const K_OVERALL = 'plajah:theme';          // existing key: a ThemeType, or 'AUTO'. Absent = never chose = AUTO.
const K_APPS = 'plajah:appThemes';         // JSON Partial<Record<AppId, AppPref>> — explicit choices only
const EVT = 'plajah:theme-prefs-changed';

const THEMES: ThemeType[] = ['LIGHT', 'DARK', 'PASTEL', 'PLAJAH', 'BIG_SCREEN', 'PHONE', 'ETHEREAL', 'NEBULA', 'CITRUS'];

export function getOverallChoice(): OverallChoice {
  try {
    const v = localStorage.getItem(K_OVERALL);
    if (v === 'AUTO') return 'AUTO';
    if (v && (THEMES as string[]).includes(v) && v !== 'BIG_SCREEN') return v as ThemeType;
  } catch { /* private mode */ }
  return 'AUTO';
}

export function setOverallChoice(v: OverallChoice) {
  try { localStorage.setItem(K_OVERALL, v); } catch { /* */ }
  emit();
}

export function getAppPrefs(): Partial<Record<AppId, AppPref>> {
  try {
    const raw = localStorage.getItem(K_APPS);
    const o = raw ? JSON.parse(raw) : {};
    return o && typeof o === 'object' ? o : {};
  } catch { return {}; }
}

export function setAppPrefs(prefs: Partial<Record<AppId, AppPref>>) {
  try { localStorage.setItem(K_APPS, JSON.stringify(prefs)); } catch { /* */ }
  emit();
}

export function setAppPref(id: AppId, pref: AppPref | null) {
  const next = { ...getAppPrefs() };
  if (pref === null) delete next[id]; else next[id] = pref;
  setAppPrefs(next);
}

/** What an app is set to right now, including the media-dark default while overall is Auto. */
export function effectiveAppPref(id: AppId, overall: OverallChoice = getOverallChoice(), prefs = getAppPrefs()): AppPref {
  const explicit = prefs[id];
  if (explicit) return explicit;
  const app = THEME_APPS.find(a => a.id === id);
  return overall === 'AUTO' && app?.media ? 'dark' : 'follow';
}

export function appForView(view: string): ThemeApp | undefined {
  return THEME_APPS.find(a => a.views.includes(view));
}

export function systemPrefersLight(): boolean {
  try { return window.matchMedia('(prefers-color-scheme: light)').matches; } catch { return false; }
}

// Dark on a phone is the PHONE look; on desktop it's the Plajah look (the previous default).
const darkFor = (isMobile: boolean): ThemeType => (isMobile ? 'PHONE' : 'PLAJAH');

export function resolveTheme(opts: { view: string; isMobile: boolean; isTV: boolean; systemLight?: boolean }): ThemeType {
  if (opts.isTV) return 'BIG_SCREEN';
  const light = opts.systemLight ?? systemPrefersLight();
  const overall = getOverallChoice();
  const auto = (): ThemeType => (light ? 'LIGHT' : darkFor(opts.isMobile));
  const base: ThemeType = overall === 'AUTO' ? auto() : overall;
  const app = appForView(opts.view);
  if (!app) return base;
  switch (effectiveAppPref(app.id, overall)) {
    case 'light': return 'LIGHT';
    case 'dark': return isDarkFamily(base) ? base : darkFor(opts.isMobile);
    case 'auto': return auto();
    default: return base;
  }
}

/** Themes with a dark canvas — a "dark" app keeps the person's own dark flavour (Nebula, Plajah…). */
export function isDarkFamily(t: ThemeType): boolean {
  return t === 'DARK' || t === 'PLAJAH' || t === 'PHONE' || t === 'NEBULA' || t === 'BIG_SCREEN';
}

export function subscribeThemePrefs(cb: () => void): () => void {
  const onStorage = (e: StorageEvent) => { if (e.key === K_OVERALL || e.key === K_APPS) cb(); };
  let mq: MediaQueryList | null = null;
  try { mq = window.matchMedia('(prefers-color-scheme: light)'); mq.addEventListener('change', cb); } catch { /* */ }
  window.addEventListener(EVT, cb);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(EVT, cb);
    window.removeEventListener('storage', onStorage);
    try { mq?.removeEventListener('change', cb); } catch { /* */ }
  };
}

function emit() {
  try { window.dispatchEvent(new CustomEvent(EVT)); } catch { /* */ }
}
