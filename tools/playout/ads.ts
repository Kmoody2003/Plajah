// The playout computer's side of a station's advertising (routes/fastAds.ts): fetches which spot goes in which break,
// and sends back what the server wrote down as aired. Needs the channel key, in PLAJAH_CHANNEL_KEY as "<channel>.plf_…".
//
// ads.json in the channel folder is the last list that arrived. Without a connection the channel keeps airing from it,
// and proof waits in the as-run log until it can be sent.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { FastChannelSlot } from '../../types';
import { airFrom } from '../../services/fast/adSales';

export interface AdLog { at: number; spots: Record<string, { title: string; sec: number; video?: string; url?: string }>; placed: Array<[string, string, number, number, number]> }
type Put = (name: string, body: string) => boolean;
export interface AdGap { atMs: number; seconds: number; title: string; why: 'no file' | 'file too short' }
const json = (p: string, or: any) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return or; } };

export class Ads {
  private asked = 0; private looked = 0; private size = ''; private told = ''; private toldAt = 0; private upTo = 0; private url: string; private key: string; private site: string;
  constructor(private dir: string, private put: Put, code = process.env.PLAJAH_CHANNEL_KEY || '', site = process.env.PLAJAH_SITE || 'https://plajah.com') {
    const [, o, k] = /^\s*([A-Za-z0-9_-]+)\.(plf_[A-Za-z0-9_-]+)\s*$/.exec(code) ?? []; this.site = site.replace(/\/$/, ''); this.url = o ? `${this.site}/api/fast/${encodeURIComponent(o)}/ads/log` : ''; this.key = k ?? '';
  }
  get on() { return !!this.url; }
  private async ask(body?: unknown) { const r = await fetch(this.url, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${this.key}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20_000) }); const j: any = await r.json().catch(() => null); if (!r.ok || !j) throw new Error(j?.error || `answer ${r.status}`); return j; }

  /** The list now: a new one every three minutes, else the last one that came. */
  async list(now = Date.now()): Promise<AdLog | null> {
    if (this.on && now - this.asked > 180_000) { this.asked = now; try { const j = await this.ask(); if (Array.isArray(j.placed) && j.spots) this.put('ads.json', JSON.stringify(j)); } catch (e: any) { this.asked = now - 150_000; console.error(`advertising goes on from the last list: ${e?.message || e}`); } }
    return existsSync(join(this.dir, 'ads.json')) ? json(join(this.dir, 'ads.json'), null) : null;
  }

  /** What aired, from the server's own log. Sent when a spot has finished or its time has gone by without it, and every half hour so that silence means something. */
  async tell(now = Date.now()): Promise<void> {
    if (!this.on || now - this.looked < 30_000) return; this.looked = now; const d = join(this.dir, 'asrun'); if (!existsSync(d)) return;
    // From the day before the last proof that arrived, so that nothing is lost over a midnight or a week without internet.
    const sent: number = json(join(this.dir, 'ads-sent.json'), {}).at ?? now - 7 * 86_400_000; const from = new Date(Math.max(sent, now - 40 * 86_400_000) - 86_400_000).toISOString().slice(0, 10);
    const files = readdirSync(d).filter((f) => /^\d{4}-\d\d-\d\d\.jsonl$/.test(f) && f.slice(0, 10) >= from).sort(); const size = files.map((f) => `${f}${statSync(join(d, f)).size}`).join(); if (size === this.size && now - this.toldAt < 1_800_000) return; this.size = size;
    const air = airFrom(files.map((f) => readFileSync(join(d, f), 'utf8').split('\n'))); if (!air.cover.length) return; const what = JSON.stringify(air.aired); const until = air.cover[air.cover.length - 1][1];
    // A spot that never came leaves no line, so its time going by is news too: its new place should not wait half an hour.
    const due = (json(join(this.dir, 'ads.json'), null)?.placed ?? []).some((p: AdLog['placed'][number]) => { const z = p[2] + (p[3] + p[4]) * 1000; return z > this.upTo && z <= until; });
    if (what === this.told && !due && now - this.toldAt < 1_800_000) return;
    try { await this.ask({ cover: air.cover, aired: air.aired }); this.told = what; this.toldAt = now; this.upTo = until; this.asked = 0; this.put('ads-sent.json', JSON.stringify({ at: now })); } catch (e: any) { this.size = ''; console.error(`the proof of what aired waits: ${e?.message || e}`); }
  }

  /** A sold spot that has a plain web address is fetched like a film: it only has to be in the list of files. */
  stock(log: AdLog | null, media: Record<string, any>, disk: string): boolean {
    let more = false; for (const [id, s] of Object.entries(log?.spots ?? {})) { const u = s.url?.startsWith('/') ? this.site + s.url : s.url ?? ''; if (this.of(media, id, s) || !/^https:\/\/[^?#]+\.(mp4|mov|m4v)$/i.test(u)) continue; media[`ad-${id}`] = { path: `${disk.replace(/[\\/]$/, '')}/ad-${id}.mp4`, from: u, seconds: s.sec, title: s.title }; more = true; } return more;
  }
  private of(media: Record<string, any>, id: string, s: { video?: string; url?: string }): string | null { return [`ad-${id}`, s.video, s.url].find((k) => k && media[k]) ?? null; }

  /** The spots of a break as the rundown wants them; what has no file is told in time. */
  files(log: AdLog | null, media: Record<string, any>, ready: (m: any) => boolean, gaps: AdGap[]) {
    const by = new Map<number, AdLog['placed']>(); for (const p of log?.placed ?? []) { const l = by.get(p[2]); if (l) l.push(p); else by.set(p[2], [p]); }
    return (_: FastChannelSlot, startMs: number) => (by.get(Math.round(startMs)) ?? []).flatMap(([id, spot, brk, at, sec]) => {
      const s = log!.spots[spot]; const m = s && media[this.of(media, spot, s) ?? '']; const gap = (why: AdGap['why'], n = sec) => gaps.push({ atMs: brk + at * 1000, seconds: n, title: `Advert: ${s?.title ?? 'unknown'}`, why });
      if (!m || !ready(m)) { gap('no file'); return []; } if (m.seconds > 0 && sec - m.seconds > 1) gap('file too short', sec - m.seconds); return [{ id: `ad-${id}`, title: s.title, path: m.path as string, at, seconds: sec }];
    });
  }
  coming(log: AdLog | null, media: Record<string, any>, from: number, until: number): Array<[string, number]> { return (log?.placed ?? []).flatMap(([, spot, brk]) => { const s = log!.spots[spot]; const k = s && this.of(media, spot, s); return k && brk >= from && brk < until ? [[k, brk] as [string, number]] : []; }); }
}
