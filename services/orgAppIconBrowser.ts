// Browser side of the org home-screen icon (see services/orgAppIcon.ts for the design).
//  - renderOrgIcons(): the admin's logo → the four PNG sizes, drawn on a canvas (no server image library).
//  - saveOrgAppIcon(): upload them and return the OrgAppIcon to store on the org.
//  - installOrgIcon(): put the icon on THIS device the way the device allows.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { uploadFile } from './backendService';
import { isWindowsApp, requestNativeResponse } from './windowsBridgeService';
import { DEFAULT_THEME, cleanShortName, cleanThemeColor, installRouteFor, orgAppPath, shortNameFor, type InstallRoute, type OrgAppIcon } from './orgAppIcon';

type Img = ImageBitmap | HTMLImageElement;

async function loadImage(src: Blob): Promise<Img> {
  if (typeof createImageBitmap === 'function') return createImageBitmap(src);
  const url = URL.createObjectURL(src);
  try {
    return await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

/** Draw the logo centred on a solid square. `inset` is the share of the edge left as margin (maskable needs ~20%). */
function draw(img: Img, size: number, bg: string, inset: number): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = bg; g.fillRect(0, 0, size, size);
  const box = size * (1 - inset * 2);
  const w = (img as any).width, h = (img as any).height;
  const s = Math.min(box / w, box / h);
  g.imageSmoothingQuality = 'high';
  g.drawImage(img as any, (size - w * s) / 2, (size - h * s) / 2, w * s, h * s);
  return new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('Could not draw the icon'))), 'image/png'));
}

export interface RenderedIcons { icon192: Blob; icon512: Blob; maskable512: Blob; apple180: Blob }

export async function renderOrgIcons(logo: Blob, bg = DEFAULT_THEME): Promise<RenderedIcons> {
  const img = await loadImage(logo);
  const [icon192, icon512, maskable512, apple180] = await Promise.all([
    draw(img, 192, bg, 0.08), draw(img, 512, bg, 0.08), draw(img, 512, bg, 0.2), draw(img, 180, bg, 0.1),
  ]);
  return { icon192, icon512, maskable512, apple180 };
}

/** The current logo as a Blob. Fails when the image host doesn't allow it; the admin uploads the file instead. */
export async function fetchLogo(url: string): Promise<Blob> {
  const r = await fetch(url, { mode: 'cors' });
  if (!r.ok) throw new Error('Could not load the logo');
  return r.blob();
}

export async function saveOrgAppIcon(orgId: string, logo: Blob, opts: { shortName?: string; themeColor?: string }): Promise<OrgAppIcon> {
  const bg = cleanThemeColor(opts.themeColor) || DEFAULT_THEME;
  const r = await renderOrgIcons(logo, bg);
  const stamp = Date.now();
  const up = (k: keyof RenderedIcons) => uploadFile(`uploads/organizations/${orgId}/appicon_${stamp}_${k}.png`, r[k]);
  const [icon192, icon512, maskable512, apple180] = await Promise.all([up('icon192'), up('icon512'), up('maskable512'), up('apple180')]);
  const out: OrgAppIcon = { icon192, icon512, maskable512, apple180, themeColor: bg, updatedAt: stamp };
  const sn = cleanShortName(opts.shortName);
  if (sn) out.shortName = sn;
  return out;
}

// ── Installing on this device ──────────────────────────────────────────────────

interface LaunchPinPlugin { pinOrgShortcut(o: { orgId: string; label: string; iconBase64: string }): Promise<{ pinned: boolean; reason?: string }> }
const PlajahLaunch = registerPlugin<LaunchPinPlugin>('PlajahLaunch');

const isAndroidApp = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
export const isIos = () => typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && (navigator as any).maxTouchPoints > 1));

// Chrome / Edge fire this once, for the manifest the page loaded with — on /org/<id> that's the org's.
let deferredPrompt: any = null;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: any) => { e.preventDefault(); deferredPrompt = e; });
}

export const currentInstallRoute = (): InstallRoute =>
  installRouteFor({ androidApp: isAndroidApp(), windowsApp: isWindowsApp(), ios: isIos(), canPrompt: !!deferredPrompt });

async function blobToBase64(b: Blob): Promise<string> {
  const buf = new Uint8Array(await b.arrayBuffer());
  let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

/** The org's icon as base64 PNG; `resize` redraws it square at that size (Windows .ico entries max out at 256). */
async function iconBytes(org: { logoUrl?: string; appIcon?: Partial<OrgAppIcon> }, which: 'icon512' | 'maskable512', resize?: number): Promise<string> {
  const url = org.appIcon?.[which] || org.appIcon?.icon512 || org.logoUrl;
  if (!url) return '';
  try {
    let blob = await fetchLogo(url);
    if (resize) blob = await draw(await loadImage(blob), resize, org.appIcon?.themeColor || DEFAULT_THEME, org.appIcon?.icon512 ? 0 : 0.08);
    return await blobToBase64(blob);
  } catch { return ''; }
}

export interface InstallResult {
  ok: boolean;
  route: InstallRoute;
  /** Why it didn't finish on its own; the caller shows steps or sends the browser to /org/<id>. */
  reason?: 'needs-org-page' | 'ios-instructions' | 'browser-instructions' | 'declined' | 'unsupported' | 'error';
  message?: string;
}

/**
 * Put the org's icon on this device. iOS and browsers without a prompt return instructions for the caller to show;
 * a browser that isn't on /org/<id> first has to go there (the install uses the page's own manifest).
 */
export async function installOrgIcon(org: { id: string; name?: string; logoUrl?: string; appIcon?: Partial<OrgAppIcon> }): Promise<InstallResult> {
  const route = currentInstallRoute();
  const label = shortNameFor(org);
  try {
    if (route === 'android-app') {
      const r = await PlajahLaunch.pinOrgShortcut({ orgId: org.id, label, iconBase64: await iconBytes(org, 'maskable512') });
      return r.pinned ? { ok: true, route } : { ok: false, route, reason: 'unsupported', message: r.reason };
    }
    if (route === 'windows-app') {
      const r = await requestNativeResponse<{ success: boolean; error?: string }>('ORG_SHORTCUT_CREATE', 'ORG_SHORTCUT_RESULT',
        { orgId: org.id, name: org.name || label, pngBase64: await iconBytes(org, 'icon512', 256) });
      return r.success ? { ok: true, route } : { ok: false, route, reason: 'error', message: r.error };
    }
    const onOrgPage = typeof location !== 'undefined' && location.pathname.replace(/\/$/, '') === orgAppPath(org.id);
    if (!onOrgPage) return { ok: false, route, reason: 'needs-org-page' };
    if (route === 'ios-share') return { ok: false, route, reason: 'ios-instructions' };
    if (route === 'browser-prompt' && deferredPrompt) {
      const p = deferredPrompt; deferredPrompt = null;
      await p.prompt();
      const choice = await p.userChoice;
      return choice?.outcome === 'accepted' ? { ok: true, route } : { ok: false, route, reason: 'declined' };
    }
    return { ok: false, route, reason: 'browser-instructions' };
  } catch (e: any) {
    return { ok: false, route, reason: 'error', message: e?.message };
  }
}
