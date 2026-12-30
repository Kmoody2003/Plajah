// Where the building stands. The floor plan knows only itself and the survey often leaves the building out, but the site
// plan draws both. Its outline of the building is found by size, then carried onto the survey by the heights they share.
import { footprints } from '../cad/rooms';
import { levelsOf, levelView } from '../cad/levels';
import { MM_PER_UNIT, type CadModel } from '../cad/model';
import { nameOf, phrases } from './readSheet';
import type { Issue, PlanSheet, Site } from './types';

type P = [number, number];
const M_FT = 0.3048, mPerPt = (s: PlanSheet) => { const r = [...new Set(s.scales.filter(x => x.ratio > 0).map(x => Math.round(x.ratio * 100) / 100))]; return r.length === 1 ? r[0] * 0.0254 / 72 : 0; };
const boxOf = (o: P[]) => [Math.min(...o.map(p => p[0])), Math.min(...o.map(p => p[1])), Math.max(...o.map(p => p[0])), Math.max(...o.map(p => p[1]))];

/** The building's own outline on the ground floor, in metres. */
export function footOf(m?: CadModel): P[] | undefined { if (!m || m.units === 'unitless') return; const k = MM_PER_UNIT[m.units] / 1000, area = (o: P[]) => { const [a, b, c, d] = boxOf(o); return (c - a) * (d - b); }; return footprints(levelView(m, levelsOf(m)[0].id).entities).map(o => o.map(p => [p[0] * k, p[1] * k] as P)).sort((a, b) => area(b) - area(a))[0]; }

/** Closed shapes drawn on a sheet: each stroke is followed from end to end until it comes back. */
function loops(s: PlanSheet): P[][] {
  const at = new Map<string, Array<{ to: P; i: number }>>(), key = (x: number, y: number) => `${Math.round(x)},${Math.round(y)}`, l = (s.strokes ?? []).filter(q => Math.hypot(q[2] - q[0], q[3] - q[1]) > 6); if (l.length > 60000) return [];
  l.forEach((q, i) => { for (const [a, b] of [[[q[0], q[1]], [q[2], q[3]]], [[q[2], q[3]], [q[0], q[1]]]] as Array<[P, P]>) { const k = key(...a); at.set(k, [...(at.get(k) ?? []), { to: b, i }]); } });
  const used = new Set<number>(), out: P[][] = [];
  l.forEach((q, i) => { if (used.has(i)) return; const path: P[] = [[q[0], q[1]], [q[2], q[3]]], mine = [i], home = key(q[0], q[1]); for (let n = 0; n < 60; n++) { const end = path[path.length - 1]; if (key(...end) === home) { mine.forEach(k => used.add(k)); path.pop(); if (path.length > 2) out.push(path); return; } const next = (at.get(key(...end)) ?? []).filter(x => !mine.includes(x.i)); if (next.length !== 1) return; mine.push(next[0].i); path.push(next[0].to); } });
  return out;
}

export interface OnSite { building?: P[]; floor?: Site['floor']; /** the number that is the floor and not the ground */ notGround?: string; sheet: PlanSheet }
/** The building and its floor height as a site sheet draws them, in that sheet's metres (y up). */
export function onSheet(s: PlanSheet, foot?: P[]): OnSite {
  const k = mPerPt(s), out: OnSite = { sheet: s }, f = phrases(s.words, 1.2).map(p => ({ p, m: /\b(?:F\.?F\.?E?\.?|FIN(?:ISH|ISHED|\.)? (?:FIRST )?FLOOR(?: ELEV?\.?(?:ATION)?)?)\s*[:=]?\s*(\d{1,4}\.\d{1,3})\b/i.exec(p.t) })).find(x => x.m);
  if (f) { const metric = /\bMET(?:ER|RE)S?\b/i.test(s.text) || s.scales.some(x => /^1\s*:/.test(x.label)); out.floor = { value: Number(f.m![1]) * (metric ? 1 : M_FT), from: { sheet: s.id, box: [f.p.x, f.p.y, f.p.w, f.p.h], words: f.p.t } }; out.notGround = f.m![1]; }
  if (!k || !foot) return out; const [a, b, c, d] = boxOf(foot), want = [c - a, d - b].sort((x, y) => x - y);
  const fits = loops(s).map(o => { const q = boxOf(o), size = [(q[2] - q[0]) * k, (q[3] - q[1]) * k].sort((x, y) => x - y), off = Math.max(Math.abs(size[0] / want[0] - 1), Math.abs(size[1] / want[1] - 1)), named = s.words.some(w => /^(HOUSE|BUILDING|BLDG\.?|RESIDENCE|DWELLING|GARAGE|FFE?)$/i.test(w.t) && w.x > q[0] && w.x < q[2] && w.y > q[1] && w.y < q[3]); return { o, off: off - (named ? 0.05 : 0), ok: off < (named ? 0.12 : 0.04) }; }).filter(x => x.ok).sort((x, y) => x.off - y.off)[0];
  if (fits) out.building = fits.o.map(p => [p[0] * k, (s.paper[1] - p[1]) * k] as P); return out;
}

/** How far to move the sheet so its heights land on the survey's. Needs three or more that agree, and no other answer as good. */
export function shiftTo(sheet: Site, survey: Site): P | null {
  const a = sheet.points.slice(0, 200), b = survey.points.slice(0, 1500), same = (p: { z: number }, q: { z: number }) => Math.abs(p.z - q.z) < 0.008, tries: Array<{ d: P; n: number }> = [];
  for (const p of a) for (const q of b) { if (!same(p, q)) continue; const d: P = [q.x - p.x, q.y - p.y]; if (tries.some(t => Math.hypot(t.d[0] - d[0], t.d[1] - d[1]) < 0.8)) continue; tries.push({ d, n: a.filter(r => b.some(s => same(r, s) && Math.hypot(r.x + d[0] - s.x, r.y + d[1] - s.y) < 1.5)).length }); if (tries.length > 4000) return null; }
  tries.sort((x, y) => y.n - x.n); return tries[0] && tries[0].n >= 3 && tries[0].n > (tries[1]?.n ?? 0) ? tries[0].d : null;
}

export interface Settled { site: Site; notes: string[]; /** what a person should know when the place is a guess */ issue?: Issue }
/** Puts the building on the site from what the sheets show, and says how. The middle of the site is used only when nothing shows it. */
export function settle(site: Site, own: PlanSheet | null, sheets: PlanSheet[], read: (s: PlanSheet) => Site | null, model?: CadModel): Settled {
  const foot = footOf(model), notes: string[] = [], out: Site = { ...site };
  for (const s of sheets) { if (out.building && out.floor) break; const g = onSheet(s, foot); if (!g.building && !g.floor) continue; let d: P | null = [0, 0]; if (s !== own) { const r = read(s); d = r && shiftTo({ ...r, points: r.points.filter(p => !p.from || p.from.words !== g.notGround) }, site); }
    if (s === own && g.notGround) out.points = out.points.filter(p => !p.from?.words?.includes(g.notGround!));
    if (g.floor && !out.floor) { const zs = out.points.map(p => p.z), lo = Math.min(...zs), hi = Math.max(...zs); if (g.floor.value > lo - 4 && g.floor.value < hi + 6) { out.floor = g.floor; notes.push(`The ground floor height comes from “${typeof g.floor.from === 'object' ? g.floor.from.words : ''}” on ${nameOf(s)}.`); } }
    if (g.building && d && !out.building) { out.building = g.building.map(p => [p[0] + d![0], p[1] + d![1]] as P); notes.push(s === own ? `The building stands where ${nameOf(s)} draws it.` : `The building stands where ${nameOf(s)} draws it, lined up with the survey by the heights they share.`); } }
  if (out.building || !foot || !out.points.length) return { site: out, notes };
  const [a, b, c, d] = boxOf([...out.points.map(p => [p.x, p.y] as P), ...out.lines.flatMap(l => l.pts.map(p => [p[0], p[1]] as P))]), [e, f, g, h] = boxOf(foot), dx = (a + c) / 2 - (e + g) / 2, dy = (b + d) / 2 - (f + h) / 2; out.building = foot.map(p => [p[0] + dx, p[1] + dy] as P); const say = 'No sheet shows where the building stands on the survey, so it was put in the middle of the surveyed ground.'; notes.push(say);
  return { site: out, notes, issue: { id: 'site-where', topic: 'site', level: 'look', title: 'Where the building stands is not shown', says: say, why: 'Drainage, snow and floor height next to the building depend on where it stands. Until this is known, those findings are only a guide.', fix: 'Add the site plan or grading plan that shows the building on the same survey.', where: own ? [{ sheet: own.id }] : [] } };
}
