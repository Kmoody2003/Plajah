// Keeps a playout server's rundown in step with a channel's schedule.
//   npx tsx tools/playout/feed.ts <channel id | schedule.json> <channel folder> [--watch] [--hours 26]
// The channel folder is the server's (rust/plajah-playout). media.json in it says which checked file on the
// playout disk stands for which video: { "<video id>": { "path": "D:/air/x.mp4", "seconds": 1234.5 } }, (an address works too)
// and "filler": { "path": ... } for whatever covers a hole. Holes are written to alarms.json with their time.
//
// With a storage.json there (the server's file mover, rust/plajah-playout/src/files.rs) an entry may also say where the
// file comes from: "from" (a folder, a server's share, https or ftp) or "key" (a name in our own object storage). Such
// a film is in the rundown before its file is on the disk, and coming.json tells the mover what airs in the next days.
//
// With the channel key in PLAJAH_CHANNEL_KEY the adverts a station sold are put in its breaks, and what aired is sent back (ads.ts).
//
// If the schedule cannot be read, or comes back empty, the rundown on disk stays as it is: air goes on.
import { existsSync, readFileSync, renameSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastChannelSchedule } from '../../types';
import { buildRundown, comingAirings, keepAired, type Rundown } from '../../services/fast/playoutRundown';
import { notForEverybody } from '../../services/fast/publicFeed';
import { Ads, type AdGap } from './ads';
import { buildPlatformGuide, buildXmltv } from '../../services/fastChannelEpg';
import { presignUrl } from '../../services/objectStore/sigv4';

const [who, dir, ...rest] = process.argv.slice(2);
if (!who || !dir) { console.error('feed <channel id | schedule.json> <channel folder> [--watch] [--hours n]'); process.exit(2); }
const hours = Number(rest[rest.indexOf('--hours') + 1]) || 26;
const json = (p: string) => JSON.parse(readFileSync(p, 'utf8'));

// Firestore's REST form: every value is wrapped in its type.
const plain = (v: any): any => {
  if (!v) return null;
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields ?? {}).map(([k, x]) => [k, plain(x)]));
  if ('arrayValue' in v) return (v.arrayValue.values ?? []).map(plain);
  if ('integerValue' in v) return Number(v.integerValue);
  return Object.values(v)[0];
};
async function schedule(): Promise<FastChannelSchedule> {
  if (existsSync(who)) return json(who);
  const c = json('firebase-applet-config.json');
  const r = await fetch(`https://firestore.googleapis.com/v1/projects/${c.projectId}/databases/${c.firestoreDatabaseId}/documents/fast_channel_schedules/${encodeURIComponent(who)}`, { signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`the schedule could not be read (${r.status})`);
  return plain({ mapValue: await r.json() });
}
// Written beside and moved over: the server never sees half a file.
const put = (name: string, body: string) => { const p = join(dir, name); if (existsSync(p) && readFileSync(p, 'utf8') === body) return false; writeFileSync(`${p}.new`, body); renameSync(`${p}.new`, p); return true; };

// Addresses for films in our own object storage. They work for 12 hours and are made again every 4.
function links(media: Record<string, any>): void {
  const p = join(dir, 'links.json'); const mine = Object.entries(media).filter(([, m]) => m.key); if (!mine.length) return;
  const old = existsSync(p) && Date.now() - statSync(p).mtimeMs < 4 * 3_600_000 ? json(p) : {}; if (mine.every(([id]) => old[id])) return;
  const e = process.env; if (!e.OBJECT_STORE_ENDPOINT || !e.OBJECT_STORE_BUCKET || !e.OBJECT_STORE_KEY_ID || !e.OBJECT_STORE_APP_KEY) { console.error('films in object storage, but this computer has no key for it'); return; }
  put('links.json', JSON.stringify(Object.fromEntries(mine.map(([id, m]) => [id, presignUrl({ method: 'GET', endpoint: e.OBJECT_STORE_ENDPOINT!, region: e.OBJECT_STORE_REGION || 'us-east-005', bucket: e.OBJECT_STORE_BUCKET!, key: m.key, accessKeyId: e.OBJECT_STORE_KEY_ID!, secretAccessKey: e.OBJECT_STORE_APP_KEY!, expiresSec: 43_200 })]))));
}

// A live feed is seen by everybody, signed in or not. Which of the channel's own videos are for members only is asked once
// an hour and written down; one we have never had an answer for stays out until we have.
async function membersOnly(s: FastChannelSchedule): Promise<Set<string>> {
  const p = join(dir, 'everybody.json'); const was: Record<string, { ok: boolean; at: number }> = existsSync(p) ? json(p) : {}; const c = json('firebase-applet-config.json');
  const ids = [...new Set([...(s.slots ?? []), ...Object.values(s.weeklySlots ?? {}).flat(), ...Object.values(s.dateSlots ?? {}).flat()].filter((x) => x?.type === 'VIDEO' && x.videoId).map((x) => String(x.videoId)))];
  const ask = ids.filter((id) => !was[id] || Date.now() - was[id].at > 3_600_000);
  for (let i = 0; i < ask.length; i += 8) await Promise.all(ask.slice(i, i + 8).map(async (id) => {
    const r = await fetch(`https://firestore.googleapis.com/v1/projects/${c.projectId}/databases/${c.firestoreDatabaseId}/documents/videos/${encodeURIComponent(id)}?mask.fieldPaths=isExclusive`, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (r && (r.ok || r.status === 404 || r.status === 403)) was[id] = { ok: r.status === 404 || (r.ok && !plain({ mapValue: await r.json() }).isExclusive), at: Date.now() };
  }));
  if (ask.length) put('everybody.json', JSON.stringify(was));
  return new Set(ids.filter((id) => !was[id]?.ok));
}
/** The live feed is on, and sent somewhere. */
const toEverybody = () => { try { const o = json(join(dir, 'outputs.json')); return !!o.on && (!!o.pack?.on || (o.to ?? []).some((t: any) => t.on)); } catch { return false; } };

const ads = new Ads(dir, put);
async function once(): Promise<void> {
  const s = await schedule(); const sold = await ads.list();
  const media = json(join(dir, 'media.json'));
  const out = toEverybody() ? await membersOnly(s) : null;
  const stocked = existsSync(join(dir, 'storage.json')); if (stocked) { if (ads.stock(sold, media, json(join(dir, 'storage.json')).disk || dir)) put('media.json', JSON.stringify(media, null, 1)); links(media); }
  const find = (u: string, slot: { videoId?: string }) => (media[slot.videoId ?? ''] ? slot.videoId! : media[u] ? u : null);
  // Whole hours, so an unchanged schedule gives an unchanged list; two back, so what is on air is in it.
  const from = Math.floor(Date.now() / 3_600_000) * 3_600_000 - 2 * 3_600_000;
  const there = (m: any) => existsSync(m.path) || (stocked && (m.from || m.key) && m.seconds > 0); const adGaps: AdGap[] = [];
  const { rundown, gaps } = buildRundown(s, { breakFiles: ads.files(sold, media, there, adGaps), fromMs: from, hours: hours + 3, filler: media.filler?.path ?? null, ...(out ? { keepOut: (slot) => notForEverybody(slot, out) } : {}), file: (u, slot) => { const m = media[find(u, slot) ?? '']; return m && there(m) ? m : null; } });
  gaps.push(...adGaps); gaps.sort((a, b) => a.atMs - b.atMs);
  if (!rundown.items.length && !gaps.length) throw new Error('the schedule is empty');
  // While an operator's change is still in play (edits.json, plan.rs), what already aired is what it is counted from.
  const old = existsSync(join(dir, 'rundown.json')) ? (json(join(dir, 'rundown.json')) as Rundown) : null;
  const edits: Array<{ at: number }> = existsSync(join(dir, 'edits.json')) ? json(join(dir, 'edits.json')).edits ?? [] : [];
  if (old && edits.length) rundown.items = keepAired(old, rundown, Math.min(...edits.map((e) => e.at)), Date.now());
  const due = gaps.filter((g) => g.atMs + g.seconds * 1000 > Date.now());
  if (stocked) {
    // Written, or at least touched, every time: the mover clears nothing on a schedule that has gone quiet.
    const until = from + 9 * 24 * 3_600_000; const c = JSON.stringify({ until, items: [...comingAirings(s, from, until, find), ...ads.coming(sold, media, from, until)].sort((a, b) => a[1] - b[1]) });
    if (!put('coming.json', c)) { const now = new Date(); utimesSync(join(dir, 'coming.json'), now, now); }
  }
  const changed = put('rundown.json', JSON.stringify(rundown));
  // The guide for TV platforms, two weeks of it: the server puts it beside the channel (pack.rs).
  const name = existsSync(join(dir, 'output.json')) ? json(join(dir, 'output.json')).name : ''; const id = `plajah.${existsSync(who) ? s.userId || 'channel' : who}`; put('guide.xml', buildXmltv([{ channel: { id, name: name || 'Plajah' }, programmes: buildPlatformGuide(s, from) }]));
  put('alarms.json', JSON.stringify(due, null, 1));
  if (changed) console.log(`${rundown.items.length} items; ${due.length} holes ahead`, due.slice(0, 3).map((g) => `${new Date(g.atMs).toISOString().slice(11, 19)} ${g.title}: ${g.why}`));
}
const watch = rest.includes('--watch');
for (;;) {
  await ads.tell().catch((e) => console.error(`proof: ${e?.message || e}`));
  try { await once(); } catch (e: any) { console.error(`kept the rundown on air: ${e?.message || e}`); if (!watch) process.exit(1); }
  if (!watch) break;
  await new Promise((r) => setTimeout(r, 20_000));
}
