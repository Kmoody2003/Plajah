// The slow parts of a project review, away from the screen: finding walls, laying plans over each other, clashes, site.
import type { Sheet as Ink } from '../drawings/tiff';
import { buildModel, inkFrom, type Built } from './buildModel';
import { modelClashes, planDrift, plansToCompare, type Hit3D } from './review';
import type { TradeModel } from './intake';
import type { Issue, PlanSheet, ProjectFacts } from './types';

export type Job = { id: number; do: 'build'; sheets: PlanSheet[]; inks: Record<string, { ink: Ink; q: number }> } | { id: number; do: 'clash'; models: TradeModel[] } | { id: number; do: 'site'; facts: ProjectFacts };
/** Positions as plain numbers, since a function cannot leave the worker: sheet = start + step times mm. */
export interface Place { level: string; sheet: string; x0: number; y0: number; k: number }
export interface BuildOut { built: Omit<Built, 'from'> | null; place: Place[]; drift: Issue[] }
export const placeBack = (l: Place[]): Built['from'] => l.map(p => ({ level: p.level, sheet: p.sheet, at: (x, y) => [p.x0 + x * p.k, p.y0 - y * p.k] }));
const flat = (f: Built['from']): Place[] => f.map(p => { const [x0, y0] = p.at(0, 0), [x1] = p.at(1000, 0); return { level: p.level, sheet: p.sheet, x0, y0, k: (x1 - x0) / 1000 }; });
export async function build(sheets: PlanSheet[], inks: Record<string, { ink: Ink; q: number }>, tick?: (say: string) => void): Promise<BuildOut> {
  const ink = (s: PlanSheet) => inks[s.id] ?? { ink: inkFrom(s.strokes ?? [], s.paper), q: 2 }, built = await buildModel(sheets, ink, tick); if (!built) return { built: null, place: [], drift: [] }; const drift: Issue[] = [];
  for (const s of plansToCompare(sheets)) { if (!inks[s.id] && (s.strokes?.length ?? 0) < 40) continue; tick?.(`Laying ${s.number ?? s.title ?? 'a plan'} over the floor plan`); const o = await buildModel([{ ...s, discipline: 'architecture' }], ink); if (o) drift.push(...planDrift(built, o, sheets)); } const { from, ...rest } = built; return { built: rest, place: flat(from), drift };
}
if (typeof self !== 'undefined' && typeof (self as any).WorkerGlobalScope !== 'undefined') self.onmessage = async (e: MessageEvent<Job>) => { const j = e.data, say = (m: object) => (self as any).postMessage({ id: j.id, ...m }); try { let out: BuildOut | Hit3D[] | Issue[]; if (j.do === 'build') out = await build(j.sheets, j.inks, t => say({ tick: t })); else if (j.do === 'clash') out = await modelClashes(j.models, f => say({ tick: `Looking for clashes, ${Math.round(f * 100)}%` }) as undefined); else { const site: any = await import('./site/checks'); out = site.siteIssues(j.facts); } say({ out }); } catch (x: any) { say({ error: String(x?.message ?? x) }); } };
