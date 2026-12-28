// aired — what really went out on a day, from the playout server's own log, for people and for a spreadsheet.
import { seenOnAir } from './adSales';
import { cell } from './listFile';
export interface Showing { from: number; to: number; title: string; kind: 'programme' | 'advert' | 'nothing'; file: string; still: boolean }
/** Everything on air between two moments, in order. Pieces of the same thing with less than two seconds between them are one. */
export function showings(days: string[][], since: number, until: number): Showing[] {
  const raw: Array<Showing & { key: string }> = []; seenOnAir(days, (key, a, z, w) => { if (z <= since || a >= until) return; const name = key.split('@')[0]; const ad = name.includes('/ad-'); const none = name.startsWith('fill'); raw.push({ key: key.replace(/#\d+$/, ''), from: Math.max(a, since), to: Math.min(z, until), title: none ? 'Nothing planned' : w.title || (w.path ?? '').replace(/^.*[\\/]/, '') || 'Without a name', kind: none ? 'nothing' : ad ? 'advert' : 'programme', file: w.path ?? '', still: !!w.still && z <= until }); });
  raw.sort((a, b) => a.from - b.from); const out: Array<Showing & { key: string }> = []; for (const r of raw) { const p = out[out.length - 1]; if (p && r.to <= p.to) continue; if (p && (p.key === r.key || p.kind === 'nothing' && r.kind === 'nothing') && r.from - p.to < 2000) { p.to = r.to; p.still = r.still; } else out.push({ ...r, from: p ? Math.max(r.from, p.to) : r.from }); } return out.filter((r) => r.to - r.from >= 100).map(({ key: _, ...r }) => r);
}
const two = (n: number) => String(n).padStart(2, '0'); const at = (ms: number) => { const d = new Date(ms); return [`${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`]; };
export const airedCsv = (l: Showing[]): string => `\ufeff${[['Date', 'On air', 'Off air', 'Seconds', 'Title', 'Type', 'File'], ...l.map((r) => [...at(r.from), at(r.to)[1], ((r.to - r.from) / 1000).toFixed(1), r.title, r.kind, r.file])].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
/** A day here, as moments, and the UTC days whose logs cover it. */
export function dayHere(day: string): { since: number; until: number; logs: string[] } { const [y, m, d] = day.split('-').map(Number); const since = +new Date(y, m - 1, d), until = +new Date(y, m - 1, d + 1); const logs: string[] = []; for (let t = since; t < until + 86_400_000; t += 86_400_000) { const u = new Date(Math.min(t, until)).toISOString().slice(0, 10); if (!logs.includes(u)) logs.push(u); } return { since, until, logs }; }
