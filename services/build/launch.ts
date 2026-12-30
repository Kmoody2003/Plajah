// Plajah Build launch requests and idea routing, shared by the hub and anything that opens a room
// (Academia lessons fire a 'plajah:openBuild' window event or leave the request in sessionStorage).

import { from } from '../drawings/archive';

export type Room = 'elec' | 'cad' | 'sew' | 'bio' | 'exchange' | 'studio' | 'game' | 'plans';
export const ROOM_IDS: Room[] = ['elec', 'cad', 'sew', 'bio', 'exchange', 'studio', 'game', 'plans'];
/** A launch request from elsewhere in Plajah (an Academia lesson, a link): which room, and what to open in it. */
export interface BuildLaunch { room: Room; prompt?: string; template?: string; starter?: string; lesson?: string; /** An archive drawing to trace, or a scanned object to open (CAD room). */ drawing?: ArchiveDrawing; /** Open the CAD room's assemblies: true for the start page, or the id of a starting example. */ assembly?: boolean | string }
/** What travels with a drawing from the museum: enough to show it, scale it and credit it. */
export interface ArchiveDrawing { name: string; full?: string; image?: string; model?: string; paper?: [number, number]; size?: [number, number]; credit: string; rights: string; pageUrl: string }
const ARCHIVES = ['loc.gov', 'wikimedia.org', 'si.edu'];
/** Launch requests can come from outside, so every address must belong to an archive we know. */
export function parseDrawing(v: any): ArchiveDrawing | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const text = (x: unknown, n = 400) => (typeof x === 'string' ? x.slice(0, n) : ''), url = (x: unknown) => from(x, ...ARCHIVES), pair = (x: unknown): [number, number] | undefined => (Array.isArray(x) && x.length === 2 && x.every(n => Number.isFinite(n) && n > 0 && n < 1e6) ? [x[0], x[1]] : undefined);
  const d: ArchiveDrawing = { name: text(v.name, 200) || 'Archive drawing', full: url(v.full), image: url(v.image), model: url(v.model), paper: pair(v.paper), size: pair(v.size), credit: text(v.credit), rights: text(v.rights), pageUrl: url(v.pageUrl) ?? '' };
  return d.full || d.image || d.model ? d : undefined;
}
export const PENDING_BUILD_KEY = 'plajah:pendingBuild';
export const OPEN_BUILD_EVENT = 'plajah:openBuild';
export function parseLaunch(raw: unknown): BuildLaunch | null {
  const v = typeof raw === 'string' ? (() => { try { return JSON.parse(raw); } catch { return null; } })() : raw;
  if (!v || typeof v !== 'object' || !ROOM_IDS.includes((v as BuildLaunch).room)) return null;
  const s = (k: keyof BuildLaunch) => { const x = (v as Record<string, unknown>)[k]; return typeof x === 'string' && x.length <= 2000 ? x : undefined; };
  const drawing = parseDrawing((v as BuildLaunch).drawing), assembly = (v as BuildLaunch).assembly === true || s('assembly');
  return { room: (v as BuildLaunch).room, prompt: s('prompt'), template: s('template'), starter: s('starter'), lesson: s('lesson'), ...(drawing ? { drawing } : {}), ...(assembly ? { assembly } : {}) };
}

/** Open Build from anywhere in Plajah. The request waits in sessionStorage until Build is on screen. */
export function launchBuild(l: BuildLaunch): void {
  try { sessionStorage.setItem(PENDING_BUILD_KEY, JSON.stringify(l)); } catch { /* the event still carries it */ }
  window.dispatchEvent(new CustomEvent(OPEN_BUILD_EVENT, { detail: l }));
}

/** Open Build straight into putting parts together, from any button. Give an example's id ('four-bar', 'linear-stage',
 *  'optical-post') to start with that one, or nothing for the start page. */
export const openAssemblies = (example?: string): void => launchBuild({ room: 'cad', assembly: example || true });

/** Open the place where a set of drawings is checked: the start page, the example house, or the lessons on reading drawings. */
export const openPlans = (start?: 'example' | 'learn', drawing?: ArchiveDrawing): void => launchBuild({ room: 'plans', starter: start, drawing });

/** Which room an idea belongs in. Sewing words pick the pattern; buildings go to CAD. */
export function routeIdea(text: string): { room: Room; template?: string; starter?: string } {
  const t = text.toLowerCase();
  const studio: Array<[RegExp, string]> = [[/key ?chain|key ?ring/, 'keychain'], [/name ?tag|name ?plate/, 'name-tag'], [/phone stand|tablet stand/, 'phone-stand'], [/traffic light/, 'traffic-light'], [/night ?light/, 'nightlight'], [/reaction (game|timer)/, 'reaction-game'], [/servo/, 'servo-sweep'], [/blink/, 'blink'], [/distance (alarm|sensor)|ultrasonic/, 'distance-alarm']];
  for (const [re, starter] of studio) if (re.test(t)) return { room: 'studio', starter };
  const sew: Array<[RegExp, string]> = [[/plush|stuffed|teddy|stuffie|softie|toy animal/, 'plush-pal'], [/\bball\b|sphere/, 'plush-ball'], [/pillow|cushion/, 'pillow-envelope'], [/blanket|throw|quilt/, 'throw'], [/duvet|comforter cover/, 'duvet'], [/fitted sheet|bed sheet|crib sheet|\bsheet\b/, 'fitted-sheet'], [/tote|bag/, 'tote'], [/hoodie|sweatshirt/, 'hoodie'], [/t-?shirt|\btee\b|shirt/, 'tee'], [/skirt/, 'skirt']];
  for (const [re, template] of sew) if (re.test(t)) return { room: 'sew', template };
  if (/house|floor ?plan|building|room layout|kitchen|cabin|shed|church|office layout|\bdwg\b|\bdxf\b|\bifc\b/.test(t)) return { room: 'cad' };
  if (/protein|molecule|enzyme|pathway|sbml|\bpdb\b/.test(t)) return { room: 'bio' };
  return { room: 'elec' };
}
