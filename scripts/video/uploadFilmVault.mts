// scripts/video/uploadFilmVault.mts — put our own film masters on our own streaming (Bunny) and a copy of
// each master on Backblaze, then write data/ownFilmRegistry.ts, which every player and schedule reads.
//
//   npx tsx scripts/video/uploadFilmVault.mts <vault folder> horror|all|<film id,film id>          # only says what it would do
//   npx tsx scripts/video/uploadFilmVault.mts <vault folder> horror --go [--no-backblaze]          # does it
//
// Safe to stop and start again: a film already in the registry is skipped, one half way is picked up again
// from the log. Never deletes anything and never writes to Firestore.
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { execFileSync } from 'node:child_process';
import { bunnyStreamConfig, videoStatusState } from '../../services/bunnyStream/core.ts';
import { createVideo, getVideo, uploadVideoBody } from '../../services/bunnyStream/server.ts';
import { abortMultipart, completeMultipart, createMultipart, headSize, partUrl, putUrl, type S3Config } from '../../services/objectStore/s3ops.ts';
import { OWN_FILM_REGISTRY } from '../../data/ownFilmRegistry.ts';
import { HORROR_CLASSICS_FILM_IDS } from '../../data/horrorClassicsChannel.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const LOG = 'D:/plajah-masters/film-vault.log.jsonl';
const REGISTRY = path.join(ROOT, 'data/ownFilmRegistry.ts');
const [vault, which, ...flags] = process.argv.slice(2);
if (!vault || !which) { console.error('uploadFilmVault <vault folder> horror|all|<ids>|@list.txt [--go] [--no-backblaze]'); process.exit(2); }
const GO = flags.includes('--go'), B2 = !flags.includes('--no-backblaze');

const env: Record<string, string> = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8').split(/\r?\n/)
  .filter(l => /^[A-Z0-9_]+=/.test(l)).map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')]; }));
const bunny = bunnyStreamConfig({ ...env, BUNNY_STREAM_ENABLED: '1' });
if (!bunny) { console.error('Bunny Stream settings are missing from .env.local'); process.exit(1); }
const b2: S3Config = { endpoint: env.OBJECT_STORE_ENDPOINT, region: env.OBJECT_STORE_REGION, bucket: env.OBJECT_STORE_BUCKET, keyId: env.OBJECT_STORE_KEY_ID, appKey: env.OBJECT_STORE_APP_KEY };
if (B2 && Object.values(b2).some(v => !v)) { console.error('Backblaze settings are missing from .env.local'); process.exit(1); }

const registry = { ...OWN_FILM_REGISTRY };
const begun = new Map<string, string>();
if (fs.existsSync(LOG)) for (const l of fs.readFileSync(LOG, 'utf8').split('\n')) try { const e = JSON.parse(l); if (e.film && e.uploaded) begun.set(e.film, e.uploaded); } catch { /* a torn last line */ }
const note = (o: object) => { fs.mkdirSync(path.dirname(LOG), { recursive: true }); fs.appendFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), ...o }) + '\n'); };
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const read = (file: string) => Readable.toWeb(fs.createReadStream(file, { highWaterMark: 1 << 20 })) as ReadableStream;

function save() {
  const rows = Object.entries(registry).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},\n`).join('');
  const src = fs.readFileSync(REGISTRY, 'utf8');
  const head = src.slice(0, src.indexOf('= {\n') + 4);
  fs.writeFileSync(REGISTRY + '.new', head + rows + '};\n');
  fs.renameSync(REGISTRY + '.new', REGISTRY);
}

const ids = which === 'all' ? fs.readdirSync(vault) : which === 'horror' ? HORROR_CLASSICS_FILM_IDS : which.startsWith('@') ? fs.readFileSync(which.slice(1), 'utf8').split(/\s+/).filter(Boolean) : which.split(',');
const films = ids.map(id => ({ id, file: path.join(vault, id, 'video.mp4') }))
  .filter(f => fs.existsSync(f.file) || void console.log(`not in the vault: ${f.id}`))
  .map(f => ({ ...f, size: fs.statSync(f.file).size }));
const todo = films.filter(f => !registry[f.id]).sort((a, b) => a.size - b.size);
console.log(`${films.length} films, ${films.length - todo.length} already ours, ${todo.length} to upload, ${(todo.reduce((n, f) => n + f.size, 0) / 1e9).toFixed(1)} GB${B2 ? `, masters also to Backblaze (${b2.bucket})` : ''}`);
if (!GO) process.exit(0);

/** A dropped connection is normal in a run of hours. */
async function again<T>(work: () => Promise<T>): Promise<T> {
  for (let n = 1; ; n++) try { return await work(); } catch (e: any) { if (n === 4) throw e; console.error(`  trying again: ${e.message}`); await wait(n * 15_000); }
}
async function whole(key: string, file: string, size: number) {
  const r = await fetch(putUrl(b2, key, size, 'video/mp4', 6 * 3600), { method: 'PUT', body: read(file), duplex: 'half', headers: { 'content-type': 'video/mp4', 'content-length': String(size) } } as RequestInit);
  if (!r.ok) throw new Error(`Backblaze ${r.status}`);
}
/** Backblaze takes at most 5 GB in one go. */
async function parts(key: string, file: string, size: number) {
  const id = await createMultipart(b2, key, 'video/mp4'), step = 100e6, done: { partNumber: number; etag: string }[] = [], h = await fs.promises.open(file);
  try {
    for (let at = 0; at < size; at += step) {
      const buf = Buffer.alloc(Math.min(step, size - at)); await h.read(buf, 0, buf.length, at);
      const partNumber = done.length + 1;
      done.push({ partNumber, etag: await again(async () => { const r = await fetch(partUrl(b2, key, id, partNumber), { method: 'PUT', body: buf }); if (!r.ok) throw new Error(`Backblaze part ${partNumber}: ${r.status}`); return r.headers.get('etag')!; }) });
    }
    await completeMultipart(b2, key, id, done);
  } catch (e) { await abortMultipart(b2, key, id); throw e; } finally { await h.close(); }
}

let bad = 0;
async function one(f: (typeof todo)[number]) { try {
  // The picture's length: a master's sound can run on after it, and the streaming copy stops with the picture.
  const seconds = Number(execFileSync(path.join(ROOT, 'windows-native/third_party/ffmpeg/win-x64/ffprobe.exe'), ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=duration', '-of', 'csv=p=0', f.file], { encoding: 'utf8' }));
  if (!(seconds > 0)) throw new Error('the master cannot be read');
  if (B2) {
    const key = `masters/films/${f.id}/video.mp4`;
    if (await headSize(b2, key) !== f.size) {
      await again(() => f.size > 4e9 ? parts(key, f.file, f.size) : whole(key, f.file, f.size));
      if (await headSize(b2, key) !== f.size) throw new Error('the Backblaze copy has the wrong size');
    }
  }
  let guid = begun.get(f.id);
  if (!guid) {
    const id = guid = (await createVideo(bunny, `film:${f.id}`)).guid;
    await again(() => uploadVideoBody(bunny, id, read(f.file), f.size));
    note({ film: f.id, uploaded: guid });
  }
  for (const end = Date.now() + 3 * 3600e3; ;) {
    const id = guid, v = await again(() => getVideo(bunny, id)), s = videoStatusState(v.status);
    if (s === 'errored') throw new Error('Bunny could not convert it');
    if (s === 'ready') {
      if (Math.abs(v.length - seconds) > 2) throw new Error(`the streaming copy is ${v.length} s, the master ${seconds} s`);
      break;
    }
    if (Date.now() > end) throw new Error('still converting after 3 hours; run again later');
    await wait(15_000);
  }
  registry[f.id] = { bunnyVideoId: guid, bunnyCdnHost: bunny.cdnHost, seconds: Math.round(seconds * 100) / 100 };
  save(); note({ film: f.id, done: guid }); console.log(`done: ${f.id}`);
} catch (e: any) { bad++; note({ film: f.id, error: e.message }); console.error(`FAILED ${f.id}: ${e.message}`); } }
// Three at a time: converting is the slow part and happens at Bunny.
const queue = [...todo];
await Promise.all([0, 1, 2].map(async () => { for (let f; (f = queue.shift());) await one(f); }));
process.exit(bad ? 1 : 0);
