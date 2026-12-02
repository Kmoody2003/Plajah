// Org home-screen icon — a church or nonprofit's own icon on a member's phone or PC that opens straight
// to its Elevate page in Plajah. Not a separate app: one Plajah, many front doors.
//
//   plajah.com/org/<id>                       the org's own installable address (its own web-app manifest)
//   /api/org-app/<id>/manifest.webmanifest    that manifest: org name, org icons, opens /org/<id>
//   Android app  → pinned shortcut (PlajahLaunch.pinOrgShortcut) that opens the org inside the app
//   Windows app  → desktop + Start shortcut (ORG_SHORTCUT_CREATE) via the plajah:// protocol
//   iPhone/iPad  → Share → Add to Home Screen on /org/<id> (Apple lets no app add icons itself)
//
// Pure and dependency-free so server.ts, the browser and tests share it.

export interface OrgAppIcon {
  /** 192×192 PNG, "any" purpose. */
  icon192: string;
  /** 512×512 PNG, "any" purpose. */
  icon512: string;
  /** 512×512 PNG with the safe-zone padding Android's adaptive icons crop to. */
  maskable512: string;
  /** 180×180 PNG for iOS apple-touch-icon. */
  apple180: string;
  /** Label under the icon (≤ 12 characters shows untruncated on most phones). */
  shortName?: string;
  /** Background / theme colour, #rrggbb. */
  themeColor?: string;
  updatedAt: number;
}

/** Firestore auto ids and our own ids: letters, digits, _ and -. */
export const ORG_ID_RE = /^[A-Za-z0-9_-]{4,64}$/;
export const SHORT_NAME_MAX = 12;
export const DEFAULT_THEME = '#020202';

export const orgAppPath = (orgId: string) => `/org/${orgId}`;

/** /org/<id> (optionally with a trailing slash) → the id, else null. */
export function orgIdFromPath(pathname: string): string | null {
  const m = /^\/org\/([^/?#]+)\/?$/.exec(pathname || '');
  return m && ORG_ID_RE.test(m[1]) ? m[1] : null;
}

export function cleanThemeColor(v: unknown): string | undefined {
  const s = typeof v === 'string' ? v.trim() : '';
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toLowerCase() : undefined;
}

/** The label under the icon: the admin's short name, else the org name trimmed at a word boundary. */
export function shortNameFor(org: { name?: string; appIcon?: Partial<OrgAppIcon> }): string {
  const own = (org.appIcon?.shortName || '').replace(/\s+/g, ' ').trim();
  if (own) return own.slice(0, SHORT_NAME_MAX);
  const name = (org.name || 'Plajah').replace(/\s+/g, ' ').trim();
  if (name.length <= SHORT_NAME_MAX) return name;
  const cut = name.slice(0, SHORT_NAME_MAX + 1);
  const sp = cut.lastIndexOf(' ');
  return (sp >= 4 ? cut.slice(0, sp) : name.slice(0, SHORT_NAME_MAX)).trim();
}

export function cleanShortName(v: unknown): string | undefined {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, SHORT_NAME_MAX) : '';
  return s || undefined;
}

/** Only https URLs we host make it into a manifest or the page head. */
const safeUrl = (u: unknown): string | undefined => (typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/.test(u) ? u : undefined);

export interface OrgManifestInput { id: string; name?: string; tagline?: string; logoUrl?: string; appIcon?: Partial<OrgAppIcon> }

/** The org's web-app manifest. Its own id + scope keep it a separate install from the main Plajah app. */
export function buildOrgManifest(org: OrgManifestInput) {
  const path = orgAppPath(org.id);
  const theme = cleanThemeColor(org.appIcon?.themeColor) || DEFAULT_THEME;
  const icons: { src: string; sizes: string; type: string; purpose: string }[] = [];
  const i192 = safeUrl(org.appIcon?.icon192), i512 = safeUrl(org.appIcon?.icon512), mask = safeUrl(org.appIcon?.maskable512);
  if (i192) icons.push({ src: i192, sizes: '192x192', type: 'image/png', purpose: 'any' });
  if (i512) icons.push({ src: i512, sizes: '512x512', type: 'image/png', purpose: 'any' });
  if (mask) icons.push({ src: mask, sizes: '512x512', type: 'image/png', purpose: 'maskable' });
  // No custom icon yet: fall back to Plajah's so the install still works.
  if (!icons.length) icons.push(
    { src: '/plajah-app-icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/plajah-app-icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
  );
  return {
    id: path,
    name: (org.name || 'Plajah').slice(0, 60),
    short_name: shortNameFor(org),
    description: (org.tagline || `${org.name || 'Our community'} on Plajah`).slice(0, 160),
    start_url: `${path}?source=pwa`,
    scope: `${path}`,
    display: 'standalone',
    theme_color: theme,
    background_color: theme,
    icons,
  };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Head tags for /org/<id>: its manifest, the iOS icon + title, theme colour. Replaces the main app's manifest link. */
export function orgHeadTags(org: OrgManifestInput): string {
  const theme = cleanThemeColor(org.appIcon?.themeColor) || DEFAULT_THEME;
  const apple = safeUrl(org.appIcon?.apple180) || safeUrl(org.appIcon?.icon192);
  return [
    `<link rel="manifest" href="/api/org-app/${esc(org.id)}/manifest.webmanifest">`,
    apple ? `<link rel="apple-touch-icon" href="${esc(apple)}">` : '',
    `<meta name="apple-mobile-web-app-title" content="${esc(shortNameFor(org))}">`,
    `<meta name="apple-mobile-web-app-capable" content="yes">`,
    `<meta name="theme-color" content="${theme}">`,
    `<title>${esc(org.name || 'Plajah')}</title>`,
  ].filter(Boolean).join('\n    ');
}

/** Swap the shell's manifest / apple-touch-icon / title for the org's. */
export function injectOrgHead(html: string, org: OrgManifestInput): string {
  const stripped = html
    .replace(/<link[^>]+rel=["']manifest["'][^>]*>\s*/gi, '')
    .replace(/<link[^>]+rel=["']apple-touch-icon["'][^>]*>\s*/gi, '')
    .replace(/<meta[^>]+name=["'](apple-mobile-web-app-title|theme-color)["'][^>]*>\s*/gi, '')
    .replace(/<title>[\s\S]*?<\/title>\s*/i, '');
  return stripped.replace(/<\/head>/i, `    ${orgHeadTags(org)}\n  </head>`);
}

export type InstallRoute = 'android-app' | 'windows-app' | 'browser-prompt' | 'ios-share' | 'browser-menu';

/** Which install path a device gets. Pure so it can be tested; callers pass what they detected. */
export function installRouteFor(d: { androidApp: boolean; windowsApp: boolean; ios: boolean; canPrompt: boolean }): InstallRoute {
  if (d.androidApp) return 'android-app';
  if (d.windowsApp) return 'windows-app';
  if (d.ios) return 'ios-share';
  if (d.canPrompt) return 'browser-prompt';
  return 'browser-menu';
}
