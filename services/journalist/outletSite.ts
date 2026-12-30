// An outlet's own website on Plajah: which look it wears, its colour, and how its stories are arranged.
// PURE (no React, no Firebase). The page is components/journalist/OutletSite.tsx.
import type { Article } from '../../types';
import type { Publication } from './types';

export type OutletLook = 'broadsheet' | 'magazine' | 'daily' | 'letter';
/** Kept on publications/{id}.site. Everything is optional: an outlet that never opened the designer still gets a finished page. */
export interface OutletSite {
  look?: OutletLook;
  /** Six-digit hex. Text and buttons adjust so it always stays readable. */
  accent?: string;
  logoUrl?: string;
  /** One line across the top: a call for tips, a fundraiser, a schedule change. */
  notice?: string;
  about?: string;
  /** The story that leads the front, until it is changed. Otherwise the newest one leads. */
  leadId?: string;
}
export const LOOKS: Record<OutletLook, { name: string; line: string; paper: string; ink: string; accent: string; fonts: string }> = {
  broadsheet: { name: 'Broadsheet', line: 'A newspaper front in columns, under a printed nameplate.', paper: '#F4F4F0', ink: '#141414', accent: '#A3161D', fonts: 'family=UnifrakturCook:wght@700&family=Newsreader:ital,opsz,wght@0,6..72,400..800;1,6..72,400..700' },
  magazine: { name: 'Magazine', line: 'The lead story as a full cover, then big pictures.', paper: '#101512', ink: '#F3F5F1', accent: '#F2B705', fonts: 'family=Bodoni+Moda:ital,opsz,wght@0,6..96,500..900;1,6..96,500..700&family=Newsreader:ital,opsz,wght@0,6..72,400..600;1,6..72,400' },
  daily: { name: 'Daily', line: 'Fast and loud. Headlines sit on the pictures.', paper: '#FFFFFF', ink: '#0B0B12', accent: '#3B2BFF', fonts: 'family=Archivo:wdth,wght@62..125,400..900' },
  letter: { name: 'Letter', line: 'One column, newest first, with sign-up at the top.', paper: '#FFFFFF', ink: '#1B1722', accent: '#0A7A5A', fonts: 'family=Bricolage+Grotesque:opsz,wght@12..96,400..800' },
};
export const lookFor = (p: Pick<Publication, 'site'> & { kind?: string }): OutletLook =>
  p.site?.look && LOOKS[p.site.look] ? p.site.look : p.kind === 'newsletter' ? 'letter' : p.kind === 'magazine' || p.kind === 'zine' || p.kind === 'journal' ? 'magazine' : 'broadsheet';

// ── Colour ──
const rgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const hex = (c: number[]) => `#${c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const lum = (h: string) => { const [r, g, b] = rgb(h).map(v => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const mix = (a: string, b: string, t: number) => hex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));
/** The colour itself, or the nearest shade of it that can be read as text on this background. */
export function readable(color: string, on: string): string {
  const to = contrast('#000000', on) > contrast('#ffffff', on) ? '#000000' : '#ffffff';
  for (let t = 0; t <= 1; t += 0.05) { const c = mix(color, to, t); if (contrast(c, on) >= 4.5) return c; }
  return to;
}
export function siteColors(p: Pick<Publication, 'site'> & { kind?: string }) {
  const look = lookFor(p), l = LOOKS[look], accent = /^#[0-9a-f]{6}$/i.test(p.site?.accent ?? '') ? p.site!.accent! : l.accent;
  const paper = look === 'letter' ? mix(accent, '#ffffff', 0.9) : l.paper;
  return { look, paper, ink: l.ink, soft: readable(mix(l.ink, paper, 0.38), paper), line: mix(l.ink, paper, 0.8), accent, onAccent: contrast('#ffffff', accent) >= contrast('#0b0b0b', accent) ? '#ffffff' : '#0b0b0b', accentText: readable(accent, paper) };
}

// ── Stories ──
export const publishedAt = (a: Pick<Article, 'publishedAt' | 'timestamp'>) => a.publishedAt || a.timestamp || 0;
export interface OutletFront { lead?: Article; seconds: Article[]; sections: { name: string; stories: Article[] }[]; rest: Article[] }
/** Lead, then a few beside it, then each section in the outlet's own order. No story shows twice, and none is dropped. */
export function arrange(p: Pick<Publication, 'site' | 'sections'>, articles: Article[], beside = 4): OutletFront {
  const all = [...articles].sort((a, b) => publishedAt(b) - publishedAt(a));
  const lead = all.find(a => a.id === p.site?.leadId) ?? all.find(a => a.coverImage) ?? all[0], others = all.filter(a => a !== lead);
  const seconds = others.slice(0, beside), left = others.slice(beside);
  const sections = (p.sections ?? []).map(name => ({ name, stories: left.filter(a => a.section === name) })).filter(s => s.stories.length);
  return { lead, seconds, sections, rest: left.filter(a => !p.sections?.includes(a.section ?? '')) };
}
/** Sections that have something in them, in the outlet's order. */
export const liveSections = (p: Pick<Publication, 'sections'>, articles: Article[]) => (p.sections ?? []).filter(s => articles.some(a => a.section === s));
export const outletUrl = (origin: string, id: string) => `${origin}/?type=publication&id=${encodeURIComponent(id)}`;
