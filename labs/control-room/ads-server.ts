// The real ad desk routes (routes/fastAds.ts) for the practice channel, kept in one file on this computer.
//   npx tsx labs/control-room/ads-server.ts <channel folder> <file to keep it in>
import express from 'express';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createFastAdsRouter, type AdStore } from '../../routes/fastAds';
import { createFastWatchRouter } from '../../routes/fastWatch';
import { createSignOffice, createTelaSignRouter, memorySignStore } from '../../routes/telaSign';
const [dir, file] = process.argv.slice(2); const db: Record<string, { text: string; v: string; owner: string }> = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}; let v = Date.now();
const store: AdStore = { get: async (c, i) => db[`${c}/${i}`] ?? null, list: async (c, o) => Object.entries(db).filter(([k, x]) => k.startsWith(`${c}/`) && x.owner === o).map(([k, x]) => ({ id: k.split('/')[1], ...x })),
  commit: async (w) => { for (const x of w) { const h = db[`${x.coll}/${x.id}`]; if (x.was === null ? !!h : x.was !== undefined && h?.v !== x.was) return false; } for (const x of w) db[`${x.coll}/${x.id}`] = { text: x.text, owner: x.owner, v: String(v++) }; writeFileSync(`${file}.tmp`, JSON.stringify(db)); renameSync(`${file}.tmp`, file); return true; } };
const app = express(); const next = (_q: any, _s: any, n: any) => n();
app.use('/api/fast/practice/ads/spots', express.static(`${dir}/spots`));
// Signing: envelopes in <file>.sign, emails in <file>.mail instead of sent. An address with "nomail" in it fails.
const sf = `${file}.sign`, signs = memorySignStore(); if (existsSync(sf)) for (const [k, x] of JSON.parse(readFileSync(sf, 'utf8'))) signs.rows.set(k, x); const keep = signs.put; signs.put = async (e) => { const ok = await keep(e); writeFileSync(sf, JSON.stringify([...signs.rows])); return ok; };
const secret = () => 'practice', origin = () => 'http://127.0.0.1:3303', uid = (q: any, s: any, n: any) => { q.uid = q.headers['x-uid']; return q.uid ? n() : s.status(401).json({ error: 'Sign in first.' }); };
const ads = createFastAdsRouter({ sign: createSignOffice({ store: signs, secret, origin }), origin, mail: async (to, m) => { if (to.includes('nomail')) return false; writeFileSync(`${file}.mail`, `${JSON.stringify({ to, ...m })}\n`, { flag: 'a' }); return true; },
   limiter: next, authMiddleware: (q: any, s: any, n: any) => { q.uid = q.headers['x-uid']; return q.uid ? n() : s.status(401).json({ error: 'Sign in first.' }); }, isAdmin: async (q) => q.uid === 'practice', store, schedule: async () => JSON.parse(readFileSync(`${dir}/schedule.json`, 'utf8')), keyOk: async (_o, a) => a === 'Bearer plf_practice_key_for_this_lab', billing: async () => null }); app.use(ads.router);
app.use(createTelaSignRouter({ authMiddleware: uid, optionalUid: async () => 'practice', store: signs, secret, origin, onMove: ads.onMove }));
// Alerts: <file>.watch, and what would reach phones in <file>.push. x-uid says who is asking.
const watch = createFastWatchRouter({ limiter: next, authMiddleware: uid, isAdmin: async (q) => q.uid === 'practice', store, who: async (u) => ({ name: u === 'practice' ? 'Kay' : u === 'sam' ? 'Sam' : u, email: `${u}@example.com` }), push: async (u, m) => { writeFileSync(`${file}.push`, `${JSON.stringify({ at: Date.now(), u, ...m })}\n`, { flag: 'a' }); return u !== 'nophone'; } });
app.use(watch.router); setInterval(() => void watch.sweep(), 10_000);
app.listen(3304, '127.0.0.1', () => console.log('ad desk on 3304'));
