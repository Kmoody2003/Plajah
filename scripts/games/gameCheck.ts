// scripts/games/gameCheck.ts: the rules of the publishing check (checkGame.ts plays the game; this decides, writes the receipt and reads it again)
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface Limit { /** no more than this */ max?: number; /** no less than this */ min?: number; /** where we want to be; shown, never enforced */ goal?: number; /** a time: measured again before it counts as failed, since a busy computer is not the game's fault */ time?: boolean }
export interface Verdict { name: string; got: number | null; limit: string; ok: boolean; goal?: number }
export interface Receipt { game: string; files: string; passed: boolean; at: string; numbers: Record<string, number | null>; failed: string[] }

/** a number that was never measured fails: a check that could not look has not looked */
export function judge(numbers: Record<string, number | null | undefined>, limits: Record<string, Limit>): Verdict[] {
  return Object.entries(limits).map(([name, l]) => {
    const got = numbers[name] ?? null, ok = got !== null && Number.isFinite(got) && (l.max === undefined || got <= l.max) && (l.min === undefined || got >= l.min);
    return { name, got, ok, goal: l.goal, limit: [l.max !== undefined ? `at most ${l.max}` : '', l.min !== undefined ? `at least ${l.min}` : ''].filter(Boolean).join(', ') };
  });
}
/** only times failed: worth a second look */
export const onlyTimes = (v: Verdict[], limits: Record<string, Limit>): boolean => v.some((x) => !x.ok) && v.every((x) => x.ok || (x.got !== null && !!limits[x.name].time));
/** the better of two runs for times, the later run for everything else */
export function better(a: Record<string, number | null>, b: Record<string, number | null>, limits: Record<string, Limit>): Record<string, number | null> {
  const out = { ...a, ...b }; for (const [n, l] of Object.entries(limits)) if (l.time && a[n] != null && b[n] != null) out[n] = l.min !== undefined ? Math.max(a[n]!, b[n]!) : Math.min(a[n]!, b[n]!); return out;
}
/** one number for everything that ships under these folders */
export function fingerprint(folders: string[]): string {
  const h = createHash('sha256'), walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const f of folders) for (const p of (fs.existsSync(f) ? walk(f) : []).map((x) => x.replace(/\\/g, '/')).sort()) { h.update(p.slice(f.length) + '\0'); h.update(createHash('sha256').update(fs.readFileSync(p)).digest()); }
  return h.digest('hex').slice(0, 24);
}
export const shipped = (game: string): string[] => [`public/games/${game}/play`, `public/games/${game}/world`];
export const receiptPath = (game: string): string => `games/${game}/playkit.check.json`;

/** why this game may not be published now; null: it may. A game without a test run is not covered yet */
export function whyNot(game: string, root = '.'): string | null {
  const at = (p: string): string => path.join(root, p).replace(/\\/g, '/');
  if (!fs.existsSync(at(`games/${game}/playkit.test-run.json`))) return null;
  if (!fs.existsSync(at(receiptPath(game)))) return `${game} has not been through the publishing check: npm run check:game -- --game ${game}`;
  const r = JSON.parse(fs.readFileSync(at(receiptPath(game)), 'utf8')) as Receipt;
  if (!r.passed) return `${game} failed the publishing check (${r.failed.join('; ')})`;
  if (r.files !== fingerprint(shipped(game).map(at))) return `${game} was built again after its publishing check: npm run check:game -- --game ${game}`;
  return null;
}
/** package ids are not always folder names (apex-elohim is games/apex) */
export function folderOf(packageId: string, root = '.'): string {
  for (const d of fs.readdirSync(path.join(root, 'games'))) { const p = path.join(root, 'games', d, 'playkit.test-run.json'); if (fs.existsSync(p) && ((JSON.parse(fs.readFileSync(p, 'utf8')) as { packages?: string[] }).packages ?? []).includes(packageId)) return d; }
  return packageId;
}
