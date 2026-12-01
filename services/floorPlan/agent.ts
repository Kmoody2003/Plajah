/**
 * Conversational plan editing ("make it 180 guests, 72-inch rounds, move the bar near the entrance").
 *
 * Every model in the stack speaks the same small, typed operation language, so an edit means the same thing
 * whether it came from:
 *   - the offline rule parser below (instant, no model, covers the common commands),
 *   - the on-device model through the Plajah desktop app (services/ai/localLane.ts — nothing leaves the PC),
 *   - Gemini on the server (/api/floor-plan/agent, services/ai/geminiLane.ts).
 * Models never write coordinates directly; they emit ops, the ops are validated here (unknown fixtures dropped,
 * numbers clamped), applied deterministically, and re-checked by the rules engine. The conversation keeps the
 * plan history, so "undo that" and follow-ups ("now make them gold") work across turns and across models.
 */
import { FIXTURES, fixture, hasFixture, matchFixture } from './fixtures';
import { autoLayout, entryFrame, nearestFree, toWorld, seatsAt } from './layout';
import { checkPlan } from './validate';
import { buildBom } from './materials';
import { FABRICS } from './fabrics';
import type { EventBrief, EventStyle, FabricId, FloorPlan, PlacedItem } from './model';
import { uid } from './model';

export interface Selector { ids?: string[]; fixtureId?: string; category?: string; label?: string; tableNumbers?: number[]; all?: boolean }
export type Anchor = 'FOCAL' | 'ENTRY' | 'LEFT' | 'RIGHT' | 'CENTER' | 'BACK_LEFT' | 'BACK_RIGHT' | 'FRONT_LEFT' | 'FRONT_RIGHT';

export type PlanOp =
  | { op: 'set_brief'; patch: Partial<Omit<EventBrief, 'features'>> & { features?: Partial<EventBrief['features']> } }
  | { op: 'relayout' }
  | { op: 'add'; fixtureId: string; count?: number; near?: Anchor; label?: string; w?: number; d?: number }
  | { op: 'remove'; target: Selector }
  | { op: 'move'; target: Selector; to?: Anchor; dx?: number; dy?: number }
  | { op: 'rotate'; target: Selector; deg: number }
  | { op: 'resize'; target: Selector; w?: number; d?: number }
  | { op: 'set_linen'; target?: Selector; color?: string; fabric?: FabricId; drop?: EventBrief['linenDrop'] }
  | { op: 'swap_fixture'; target: Selector; fixtureId: string }
  | { op: 'set_seats'; target: Selector; seats: number }
  | { op: 'lock'; target: Selector; locked: boolean }
  | { op: 'decorate'; prompt: string };

export interface AgentTurn { role: 'user' | 'agent'; text: string; ops?: PlanOp[]; lane?: 'RULES' | 'LOCAL' | 'CLOUD'; at: number }

// ── Colours planners name ───────────────────────────────────────────────────────────────────────────────────────
export const COLOR_WORDS: Record<string, string> = {
  ivory: '#f4efe6', white: '#ffffff', champagne: '#e8d9b5', blush: '#f2c6c2', 'dusty rose': '#c99a9a', rose: '#e8a0a8', gold: '#c9a227',
  silver: '#c0c0c8', black: '#141414', navy: '#1f2a44', 'royal blue': '#2747a8', blue: '#3a6ea5', 'dusty blue': '#8aa5bf', sage: '#9caf88',
  'emerald': '#1f6b4a', green: '#3f7d4e', burgundy: '#7a1f2b', wine: '#6b1d2f', red: '#b3202a', terracotta: '#c56a43', 'burnt orange': '#c2571a',
  orange: '#e07b24', mustard: '#d4a72c', yellow: '#f0d35a', lavender: '#c7b8e0', lilac: '#c8a2c8', purple: '#6b3fa0', plum: '#5e2750',
  teal: '#1f7a7a', grey: '#8a8a8a', gray: '#8a8a8a', charcoal: '#36454f', taupe: '#b3a394', nude: '#e3c9b0', copper: '#b87333', 'rose gold': '#b76e79', peach: '#f6c1a1', mint: '#bfe3c9',
};
export function colorFrom(text: string): string | null {
  const t = text.toLowerCase();
  const hex = t.match(/#[0-9a-f]{6}\b/); if (hex) return hex[0];
  const names = Object.keys(COLOR_WORDS).sort((a, b) => b.length - a.length);
  for (const n of names) if (new RegExp(`\\b${n}\\b`).test(t)) return COLOR_WORDS[n];
  return null;
}

// ── Offline rule parser ─────────────────────────────────────────────────────────────────────────────────────────

const STYLE_WORDS: [RegExp, EventStyle][] = [
  [/\bcabaret\b/, 'CABARET'], [/\btheat(er|re)\b/, 'THEATER'], [/\bceremony\b/, 'CEREMONY'], [/\bclassroom\b/, 'CLASSROOM'],
  [/\bu[- ]?shape\b/, 'CONFERENCE_U'], [/\bboardroom\b/, 'BOARDROOM'], [/hollow square/, 'HOLLOW_SQUARE'], [/\bcocktail\b|standing/, 'COCKTAIL'],
  [/king tables|farm tables|long tables|family[- ]style tables/, 'BANQUET_LONG'], [/\bbanquet\b/, 'BANQUET'], [/\breception\b/, 'RECEPTION'],
];
const NUM_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, another: 1, second: 1 };

function anchorFrom(t: string): Anchor | undefined {
  if (/back left|far left/.test(t)) return 'BACK_LEFT';
  if (/back right|far right/.test(t)) return 'BACK_RIGHT';
  if (/front left|left of the (door|entrance)/.test(t)) return 'FRONT_LEFT';
  if (/front right|right of the (door|entrance)/.test(t)) return 'FRONT_RIGHT';
  if (/entrance|entry|door|front/.test(t)) return 'ENTRY';
  if (/stage|focal|head table|sweetheart|back wall|far wall/.test(t)) return 'FOCAL';
  if (/cent(er|re)|middle/.test(t)) return 'CENTER';
  if (/\bleft\b/.test(t)) return 'LEFT';
  if (/\bright\b/.test(t)) return 'RIGHT';
  return undefined;
}

function selectorFrom(t: string, plan?: FloorPlan): Selector | null {
  const nums = [...t.matchAll(/table\s*#?\s*(\d+)/g)].map(m => Number(m[1]));
  if (nums.length) return { tableNumbers: nums };
  // A named item ("bar 2", "buffet 1", "head table") beats the generic fixture type.
  if (plan) {
    const named = plan.items.filter(i => i.label && new RegExp(`\\b${i.label.toLowerCase().split(/[(,]/)[0].trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(t));
    if (named.length) { const best = Math.max(...named.map(i => i.label!.length)); return { ids: named.filter(i => i.label!.length === best).map(i => i.id) }; }
  }
  const f = matchFixture(t);
  if (f) return { fixtureId: f.id };
  if (/\ball (the )?tables\b|\btables\b/.test(t)) return { category: 'TABLE' };
  return null;
}

/** Parse what the rules can; return null when a model should take it. */
export function parseCommand(text: string, plan: FloorPlan): { ops: PlanOp[]; reply: string } | null {
  const t = text.toLowerCase().trim();
  const ops: PlanOp[] = [];
  const said: string[] = [];

  const guests = t.match(/(\d{2,4})\s*(guests|people|pax|attendees|covers|seats)/) || t.match(/guest count (?:to|of|=)?\s*(\d{2,4})/);
  if (guests) { ops.push({ op: 'set_brief', patch: { guestCount: Number(guests[1]) } }); said.push(`${guests[1]} guests`); }
  for (const [re, style] of STYLE_WORDS) if (re.test(t) && /(style|layout|setup|set up|switch|make it|change to|use)/.test(t)) { ops.push({ op: 'set_brief', patch: { style } }); said.push(`${style.toLowerCase().replace('_', ' ')} layout`); break; }

  const tableSize = t.match(/(\d{2})\s*(?:"|in(?:ch)?(?:es)?|”)\s*rounds?/);
  if (tableSize && hasFixture(`round_${tableSize[1]}`)) { ops.push({ op: 'set_brief', patch: { tableFixtureId: `round_${tableSize[1]}` } }); said.push(`${tableSize[1]}" rounds`); }
  if (/(farm|king) tables/.test(t) && /(use|switch|swap|make)/.test(t)) { ops.push({ op: 'set_brief', patch: { style: 'BANQUET_LONG', tableFixtureId: /farm/.test(t) ? 'farm_8' : 'king_8' } }); said.push(/farm/.test(t) ? 'farm tables' : 'king tables'); }

  const chairM = t.match(/(chiavari|cross[- ]?back|x[- ]?back|ghost|wishbone|padded folding|folding|banquet) chairs?/);
  if (chairM) { const f = matchFixture(chairM[0]); if (f) { ops.push({ op: 'set_brief', patch: { chairFixtureId: f.id } }); said.push(f.name.toLowerCase()); } }

  if (/linen|tablecloth|cloth/.test(t)) {
    const color = colorFrom(t);
    const fab = FABRICS.find(f => t.includes(f.id.toLowerCase().replace('_', ' ')) || t.includes(f.name.split(' ')[0].toLowerCase()));
    const drop: EventBrief['linenDrop'] | undefined = /floor/.test(t) ? 'FLOOR' : /half/.test(t) ? 'HALF' : /lap/.test(t) ? 'LAP' : undefined;
    const sel = selectorFrom(t.replace(/linens?|tablecloths?/g, ''));
    if (color || fab || drop) {
      if (sel && (sel.tableNumbers || (sel.fixtureId && sel.fixtureId !== 'round_60'))) ops.push({ op: 'set_linen', target: sel, color: color || undefined, fabric: fab?.id, drop });
      else ops.push({ op: 'set_brief', patch: { ...(color ? { linenColor: color } : {}), ...(fab ? { linenFabric: fab.id } : {}), ...(drop ? { linenDrop: drop } : {}) } });
      said.push(`${[drop && drop.toLowerCase() + '-length', fab?.name.toLowerCase(), color].filter(Boolean).join(' ')} linens`);
    }
  } else if (/accent|napkins?|sash/.test(t) && colorFrom(t)) { ops.push({ op: 'set_brief', patch: { accentColor: colorFrom(t)! } }); said.push('accent colour'); }

  const toggles: [RegExp, keyof EventBrief['features'], string][] = [
    [/dance ?floor/, 'danceFloor', 'dance floor'], [/\bstage\b/, 'stage', 'stage'], [/\bdj\b/, 'dj', 'DJ'], [/\bband\b/, 'band', 'band'],
    [/photo ?booth/, 'photoBooth', 'photo booth'], [/lounge/, 'lounge', 'lounge'], [/cake table/, 'cakeTable', 'cake table'], [/gift table/, 'giftTable', 'gift table'],
    [/registration|check-?in|escort card/, 'registration', 'registration table'], [/podium|lectern/, 'podium', 'podium'], [/arch|ceremony backdrop/, 'ceremonyArch', 'arch'],
  ];
  const addVerb = /\b(add|include|need|want|put|give|bring)\b/.test(t), removeVerb = /\b(remove|delete|drop|no|without|get rid of|lose|cut)\b/.test(t);
  const moveVerb = /\b(move|put|place|shift|relocate)\b/.test(t) && /\b(to|near|by|next to|in|at)\b/.test(t);
  const plain = ops.length === 0;

  // Bars: "add a second bar", "3 bars", "remove a bar"
  const barN = t.match(/(\d+|two|three|four|five)\s+bars?/);
  if (barN && !moveVerb) { ops.push({ op: 'set_brief', patch: { features: { bars: Number(barN[1]) || NUM_WORDS[barN[1]] } } }); said.push(`${barN[1]} bars`); }
  else if (/\bbar\b/.test(t) && addVerb && !moveVerb) { const n = plan.items.filter(i => fixture(i.fixtureId).category === 'BAR').length; ops.push({ op: 'set_brief', patch: { features: { bars: n + 1 } } }); said.push('another bar'); }
  const bufN = t.match(/(\d+|two|three|four)\s+buffet/);
  if (bufN) { ops.push({ op: 'set_brief', patch: { features: { buffetLines: Number(bufN[1]) || NUM_WORDS[bufN[1]] } } }); said.push(`${bufN[1]} buffet lines`); }

  for (const [re, key, label] of toggles) {
    if (!re.test(t) || moveVerb) continue;
    if (removeVerb) { ops.push({ op: 'set_brief', patch: { features: { [key]: false } } }); said.push(`no ${label}`); }
    else if (addVerb) { ops.push({ op: 'set_brief', patch: { features: { [key]: true } } }); said.push(label); }
  }
  if (/sweetheart/.test(t) && (addVerb || removeVerb) && !moveVerb) { ops.push({ op: 'set_brief', patch: { features: { headTable: removeVerb ? 'NONE' : 'SWEETHEART' } } }); said.push(removeVerb ? 'no sweetheart table' : 'sweetheart table'); }
  if (/head table/.test(t) && (addVerb || removeVerb) && !moveVerb) { ops.push({ op: 'set_brief', patch: { features: { headTable: removeVerb ? 'NONE' : 'HEAD_TABLE' } } }); said.push(removeVerb ? 'no head table' : 'head table'); }
  // Only geometry-affecting changes rebuild the layout; colours and fabrics re-dress it in place.
  const LAYOUT_KEYS = ['guestCount', 'style', 'tableFixtureId', 'features', 'service'];
  if (ops.some(o => o.op === 'set_brief' && Object.keys(o.patch).some(k => LAYOUT_KEYS.includes(k)))) ops.push({ op: 'relayout' });

  if (moveVerb && plain) {
    const [what, where] = t.split(/\b(?:to|near|by|next to|over to|in|at)\b/, 2);
    const sel = selectorFrom(what, plan);
    const to = anchorFrom(where || '');
    if (sel && to) { ops.push({ op: 'move', target: sel, to }, { op: 'lock', target: sel, locked: true }); said.push(`moved ${what.replace(/\b(move|put|place|shift|relocate|the)\b/g, '').trim()} to the ${to.toLowerCase().replace('_', ' ')}`); }
  }
  const rot = t.match(/rotate\s+(.+?)\s+(-?\d+)\s*(?:°|deg)/);
  if (rot) { const sel = selectorFrom(rot[1]); if (sel) { ops.push({ op: 'rotate', target: sel, deg: Number(rot[2]) }); said.push(`rotated ${rot[1]}`); } }
  const seatM = t.match(/(\d{1,2})\s*(?:per|at each|a)\s*table/);
  if (seatM) { ops.push({ op: 'set_seats', target: { category: 'TABLE' }, seats: Number(seatM[1]) }); said.push(`${seatM[1]} per table`); }
  if (/\b(re-?layout|re-?arrange|start over|auto ?layout|redo the layout|optimi[sz]e)\b/.test(t) && !ops.some(o => o.op === 'relayout')) { ops.push({ op: 'relayout' }); said.push('fresh layout'); }
  if (/^(render|visuali[sz]e|decorate|show me|imagine|style it|make it look)/.test(t)) { ops.push({ op: 'decorate', prompt: text }); said.push('rendering the decor'); }
  if (!ops.length) return null;
  return { ops, reply: `Done — ${said.join(', ')}.` };
}

// ── Applying ops ────────────────────────────────────────────────────────────────────────────────────────────────

export function select(plan: FloorPlan, s: Selector): PlacedItem[] {
  return plan.items.filter(i => {
    if (s.all) return true;
    if (s.ids?.length) return s.ids.includes(i.id);
    if (s.tableNumbers?.length) return i.tableNumber != null && s.tableNumbers.includes(i.tableNumber);
    if (s.fixtureId) return i.fixtureId === s.fixtureId;
    if (s.category) return fixture(i.fixtureId).category === s.category;
    if (s.label) return (i.label || '').toLowerCase().includes(s.label.toLowerCase());
    return false;
  });
}

function anchorPoint(plan: FloorPlan, a: Anchor) {
  const room = plan.rooms.find(r => r.id === plan.primaryRoomId) || plan.rooms[0];
  const F = entryFrame(room);
  const w = F.uMax - F.uMin, mid = (F.uMin + F.uMax) / 2;
  const at: Record<Anchor, [number, number]> = {
    FOCAL: [mid, F.vMax - 6], ENTRY: [mid + 10, 6], CENTER: [mid, F.vMax / 2], LEFT: [F.uMin + 5, F.vMax / 2], RIGHT: [F.uMax - 5, F.vMax / 2],
    BACK_LEFT: [F.uMin + 5, F.vMax - 6], BACK_RIGHT: [F.uMax - 5, F.vMax - 6], FRONT_LEFT: [F.uMin + 5, 7], FRONT_RIGHT: [F.uMax - 5, 7],
  };
  void w;
  return toWorld(F, ...at[a]);
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** Validate a model's ops: drop unknown ops/fixtures, clamp numbers. Never trust model output blindly. */
export function sanitizeOps(raw: unknown): PlanOp[] {
  if (!Array.isArray(raw)) return [];
  const out: PlanOp[] = [];
  const sel = (s: any): Selector | null => (s && typeof s === 'object' ? { ids: Array.isArray(s.ids) ? s.ids.map(String).slice(0, 500) : undefined, fixtureId: hasFixture(String(s.fixtureId)) ? String(s.fixtureId) : undefined, category: typeof s.category === 'string' ? s.category.toUpperCase() : undefined, label: typeof s.label === 'string' ? s.label.slice(0, 80) : undefined, tableNumbers: Array.isArray(s.tableNumbers) ? s.tableNumbers.map(Number).filter(Number.isFinite) : undefined, all: s.all === true } : null);
  const anchors: Anchor[] = ['FOCAL', 'ENTRY', 'LEFT', 'RIGHT', 'CENTER', 'BACK_LEFT', 'BACK_RIGHT', 'FRONT_LEFT', 'FRONT_RIGHT'];
  for (const o of raw.slice(0, 40) as any[]) {
    if (!o || typeof o.op !== 'string') continue;
    switch (o.op) {
      case 'set_brief': {
        const p = o.patch || {}; const patch: any = {};
        if (Number.isFinite(p.guestCount)) patch.guestCount = clamp(Math.round(p.guestCount), 1, 5000);
        if (typeof p.style === 'string') patch.style = p.style;
        if (typeof p.type === 'string') patch.type = p.type;
        if (typeof p.service === 'string') patch.service = p.service;
        if (hasFixture(p.tableFixtureId)) patch.tableFixtureId = p.tableFixtureId;
        if (hasFixture(p.chairFixtureId)) patch.chairFixtureId = p.chairFixtureId;
        for (const k of ['linenColor', 'accentColor'] as const) if (typeof p[k] === 'string' && /^#[0-9a-f]{6}$/i.test(p[k])) patch[k] = p[k];
        if (['LAP', 'HALF', 'FLOOR'].includes(p.linenDrop)) patch.linenDrop = p.linenDrop;
        if (FABRICS.some(f => f.id === p.linenFabric)) patch.linenFabric = p.linenFabric;
        if (typeof p.theme === 'string') patch.theme = p.theme.slice(0, 200);
        if (Number.isFinite(p.budgetUsd)) patch.budgetUsd = clamp(p.budgetUsd, 0, 1e8);
        if (['ECONOMY', 'STANDARD', 'PREMIUM', 'LUXURY'].includes(p.budgetTier)) patch.budgetTier = p.budgetTier;
        if (p.features && typeof p.features === 'object') {
          const f: any = {};
          for (const [k, v] of Object.entries(p.features)) {
            if (['bars', 'buffetLines', 'screens'].includes(k) && Number.isFinite(v)) f[k] = clamp(Number(v), 0, 20);
            else if (k === 'headTable' && ['NONE', 'SWEETHEART', 'HEAD_TABLE', 'KING'].includes(String(v))) f[k] = v;
            else if (typeof v === 'boolean') f[k] = v;
          }
          patch.features = f;
        }
        out.push({ op: 'set_brief', patch }); break;
      }
      case 'relayout': out.push({ op: 'relayout' }); break;
      case 'add': if (hasFixture(o.fixtureId)) out.push({ op: 'add', fixtureId: o.fixtureId, count: clamp(Number(o.count) || 1, 1, 50), near: anchors.includes(o.near) ? o.near : undefined, label: typeof o.label === 'string' ? o.label.slice(0, 60) : undefined, w: Number.isFinite(o.w) ? clamp(o.w, 1, 200) : undefined, d: Number.isFinite(o.d) ? clamp(o.d, 1, 200) : undefined }); break;
      case 'remove': { const s = sel(o.target); if (s) out.push({ op: 'remove', target: s }); break; }
      case 'move': { const s = sel(o.target); if (s) out.push({ op: 'move', target: s, to: anchors.includes(o.to) ? o.to : undefined, dx: Number.isFinite(o.dx) ? clamp(o.dx, -300, 300) : undefined, dy: Number.isFinite(o.dy) ? clamp(o.dy, -300, 300) : undefined }); break; }
      case 'rotate': { const s = sel(o.target); if (s && Number.isFinite(o.deg)) out.push({ op: 'rotate', target: s, deg: Number(o.deg) % 360 }); break; }
      case 'resize': { const s = sel(o.target); if (s) out.push({ op: 'resize', target: s, w: Number.isFinite(o.w) ? clamp(o.w, 1, 200) : undefined, d: Number.isFinite(o.d) ? clamp(o.d, 1, 200) : undefined }); break; }
      case 'set_linen': out.push({ op: 'set_linen', target: o.target ? sel(o.target) || undefined : undefined, color: /^#[0-9a-f]{6}$/i.test(o.color || '') ? o.color : undefined, fabric: FABRICS.some(f => f.id === o.fabric) ? o.fabric : undefined, drop: ['LAP', 'HALF', 'FLOOR'].includes(o.drop) ? o.drop : undefined }); break;
      case 'swap_fixture': { const s = sel(o.target); if (s && hasFixture(o.fixtureId)) out.push({ op: 'swap_fixture', target: s, fixtureId: o.fixtureId }); break; }
      case 'set_seats': { const s = sel(o.target); if (s && Number.isFinite(o.seats)) out.push({ op: 'set_seats', target: s, seats: clamp(Math.round(o.seats), 1, 24) }); break; }
      case 'lock': { const s = sel(o.target); if (s) out.push({ op: 'lock', target: s, locked: o.locked !== false }); break; }
      case 'decorate': if (typeof o.prompt === 'string') out.push({ op: 'decorate', prompt: o.prompt.slice(0, 1000) }); break;
    }
  }
  return out;
}

export function applyOps(plan: FloorPlan, ops: PlanOp[]): { plan: FloorPlan; notes: string[]; decorate?: string } {
  let p: FloorPlan = { ...plan, items: plan.items.map(i => ({ ...i })), brief: { ...plan.brief, features: { ...plan.brief.features } } };
  const notes: string[] = [];
  let decorate: string | undefined;
  for (const o of ops) {
    switch (o.op) {
      case 'set_brief': {
        const { features, ...rest } = o.patch;
        p.brief = { ...p.brief, ...rest, features: { ...p.brief.features, ...(features || {}) } };
        if (rest.chairFixtureId) p.items = p.items.map(i => (i.chairFixtureId ? { ...i, chairFixtureId: rest.chairFixtureId } : i));
        break;
      }
      case 'relayout': {
        // Feature switched off → drop its items even if locked; everything AUTO is rebuilt.
        const f = p.brief.features;
        const off = new Set<string>([...(!f.danceFloor ? ['dance_floor'] : []), ...(!f.stage ? ['stage_deck'] : []), ...(!f.photoBooth ? ['photo_booth'] : []), ...(!f.cakeTable ? ['cake_table'] : []), ...(!f.giftTable ? ['gift_table'] : []), ...(!f.podium ? ['podium'] : []), ...(f.headTable === 'NONE' ? ['sweetheart'] : [])]);
        p = { ...p, items: p.items.filter(i => !off.has(i.fixtureId)) };
        const r = autoLayout(p); p = r.plan; notes.push(...r.notes.slice(0, 3)); break;
      }
      case 'add': {
        const at = anchorPoint(p, o.near || 'CENTER');
        for (let k = 0; k < (o.count || 1); k++) {
          const it: PlacedItem = { id: uid('it'), fixtureId: o.fixtureId, roomId: p.primaryRoomId, x: at.x, y: at.y, rot: 0, label: o.label, w: o.w, d: o.d, seats: fixture(o.fixtureId).seats, chairFixtureId: fixture(o.fixtureId).category === 'TABLE' ? p.brief.chairFixtureId : undefined, origin: 'AGENT' };
          const spot = nearestFree(p, it, at);
          if (spot) { it.x = spot.x; it.y = spot.y; } else notes.push(`No clear spot for ${fixture(o.fixtureId).name}; placed it for you to adjust.`);
          p.items.push(it);
        }
        break;
      }
      case 'remove': { const ids = new Set(select(p, o.target).map(i => i.id)); p.items = p.items.filter(i => !ids.has(i.id)); notes.push(`Removed ${ids.size} item(s).`); break; }
      case 'move': {
        const its = select(p, o.target);
        const at = o.to ? anchorPoint(p, o.to) : null;
        for (const i of its) {
          const want = at ? at : { x: i.x + (o.dx || 0), y: i.y + (o.dy || 0) };
          const spot = nearestFree(p, i, want);
          // Never create a collision on the planner's behalf: if nothing fits there, leave it and say so.
          if (spot) { i.x = spot.x; i.y = spot.y; } else notes.push(`No clear spot near there for ${i.label || fixture(i.fixtureId).name} — left it where it was. Free up space or move it by hand.`);
          i.origin = 'AGENT';
        }
        break;
      }
      case 'rotate': for (const i of select(p, o.target)) i.rot = (((i.rot + o.deg) % 360) + 360) % 360; break;
      case 'resize': for (const i of select(p, o.target)) { if (o.w) i.w = o.w; if (o.d) i.d = o.d; } break;
      case 'set_linen': {
        if (!o.target) { p.brief = { ...p.brief, ...(o.color ? { linenColor: o.color } : {}), ...(o.fabric ? { linenFabric: o.fabric } : {}), ...(o.drop ? { linenDrop: o.drop } : {}) }; break; }
        for (const i of select(p, o.target)) i.linen = { ...(i.linen || {}), ...(o.color ? { color: o.color } : {}), ...(o.fabric ? { fabric: o.fabric } : {}), ...(o.drop ? { drop: o.drop } : {}) };
        break;
      }
      case 'swap_fixture': for (const i of select(p, o.target)) { i.fixtureId = o.fixtureId; if (fixture(o.fixtureId).category === 'TABLE') i.seats = Math.min(i.seats ?? 99, fixture(o.fixtureId).maxSeats ?? 8); } break;
      case 'set_seats': for (const i of select(p, o.target)) { const f = fixture(i.fixtureId); if (f.category === 'TABLE' && (i.seats ?? f.seats ?? 0) > 2) i.seats = Math.min(o.seats, f.maxSeats ?? o.seats); } break;
      case 'lock': for (const i of select(p, o.target)) i.locked = o.locked; break;
      case 'decorate': decorate = o.prompt; break;
    }
  }
  p.updatedAt = Date.now();
  return { plan: p, notes, decorate };
}

// ── Model prompts (shared by the local and cloud lanes) ─────────────────────────────────────────────────────────

/** Compact, token-cheap plan summary for a model. */
export function planSummary(plan: FloorPlan): string {
  const room = plan.rooms.find(r => r.id === plan.primaryRoomId) || plan.rooms[0];
  const counts = new Map<string, number>();
  for (const i of plan.items) counts.set(i.fixtureId, (counts.get(i.fixtureId) || 0) + 1);
  const check = checkPlan(plan);
  const bom = buildBom(plan);
  const labelled = plan.items.filter(i => i.label || i.tableNumber).slice(0, 40).map(i => `${i.id}:${i.label || 'T' + i.tableNumber}(${i.fixtureId},${seatsAt(i)}seats)`);
  return JSON.stringify({
    room: { name: room.name, sqft: Math.round(check.stats.roomSqFt), ceilingFt: room.ceilingFt, doors: room.openings.map(o => o.kind) },
    brief: plan.brief,
    items: Object.fromEntries(counts),
    labelled,
    check: { score: check.score, problems: check.issues.filter(i => i.severity !== 'PASS').slice(0, 8).map(i => `${i.severity}: ${i.title}`) },
    estimateUsd: bom.total,
  });
}

export function agentSystemPrompt(): string {
  const fx = FIXTURES.map(f => `${f.id} (${f.name})`).join('; ');
  return [
    'You are the floor-plan agent inside Plajah\'s event planner. You edit a to-scale event floor plan by emitting operations; you never invent coordinates.',
    'Think like a senior event planner: focal point, sightlines, flow from entrance → escort cards → bar → seats, service paths, ADA routes, fire egress, and the client\'s budget.',
    'Reply ONLY with JSON: {"reply": string (1-3 sentences, plain, to the planner), "ops": PlanOp[]}.',
    'PlanOp is one of:',
    '{"op":"set_brief","patch":{guestCount?,style?,type?,service?,tableFixtureId?,chairFixtureId?,linenColor?(#hex),linenFabric?,linenDrop?(LAP|HALF|FLOOR),accentColor?,theme?,budgetUsd?,budgetTier?,features?:{stage?,danceFloor?,dj?,band?,bars?,buffetLines?,headTable?(NONE|SWEETHEART|HEAD_TABLE|KING),cakeTable?,giftTable?,registration?,photoBooth?,lounge?,screens?,podium?,ceremonyArch?}}}',
    '{"op":"relayout"} — rebuild the auto layout after brief changes (hand-placed and locked items are kept).',
    '{"op":"add","fixtureId","count"?,"near"?(FOCAL|ENTRY|LEFT|RIGHT|CENTER|BACK_LEFT|BACK_RIGHT|FRONT_LEFT|FRONT_RIGHT),"label"?}',
    '{"op":"remove"|"lock"|"rotate"|"resize"|"move"|"swap_fixture"|"set_seats"|"set_linen", "target":{ids?|fixtureId?|category?|label?|tableNumbers?|all?}, ...}',
    '{"op":"decorate","prompt"} — when the planner wants to SEE it decorated; write a rich visual brief (palette, florals, lighting, linens, mood).',
    'Styles: BANQUET, BANQUET_LONG, CABARET, THEATER, CEREMONY, CLASSROOM, CONFERENCE_U, BOARDROOM, HOLLOW_SQUARE, COCKTAIL, RECEPTION.',
    'Fabrics: POLYESTER, LAMOUR, SATIN, VELVET, SEQUIN, LINEN, SPANDEX, CRINKLE_TAFFETA, BURLAP, CHIFFON.',
    `Fixtures: ${fx}.`,
    'After set_brief changes that affect layout, add {"op":"relayout"}. If something the planner asks breaks a safety rule (blocking an exit, over capacity), do the safe version and say why.',
  ].join('\n');
}

export function agentUserPrompt(plan: FloorPlan, history: AgentTurn[], message: string): string {
  const recent = history.slice(-8).map(h => `${h.role === 'user' ? 'Planner' : 'Agent'}: ${h.text}`).join('\n');
  return `PLAN:\n${planSummary(plan)}\n\nCONVERSATION:\n${recent}\n\nPlanner: ${message}`;
}

/** Tolerant JSON extraction (local models wrap JSON in prose or fences). */
export function parseAgentJson(text: string): { reply: string; ops: PlanOp[] } {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return { reply: text.slice(0, 400), ops: [] };
  try { const j = JSON.parse(m[0]); return { reply: String(j.reply || 'Updated.').slice(0, 600), ops: sanitizeOps(j.ops) }; }
  catch { return { reply: 'I could not read that edit. Try rephrasing.', ops: [] }; }
}
