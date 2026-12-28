// Upload the compressed course films to the public games bucket (B2, served through the Bunny pull zone): each course's clips first and its film.json last,
// so a player never gets a list naming a clip that isn't there. Files already there with the same checksum are skipped; a different file under the same
// name stops the run (browsers keep these for a year, so a reshoot goes in a new version folder: raise FILM_VERSION here and in courseFilm.ts).
//
//   npx tsx scripts/games/uploadCourseFilms.ts <encodedDir> [--check]      --check: upload nothing, compare every file as the CDN serves it
//
// Needs the GAMES_STORE_* lines in .env.local, as uploadStreamPack.ts does (never printed).
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { presignUrl } from '../../services/objectStore/sigv4';

const FILM_VERSION = 'v1', PREFIX = `games/apex/broadcast/film/${FILM_VERSION}/`, CDN = 'https://plajahgames.b-cdn.net/';
const [dir, flag] = process.argv.slice(2); if (!dir) { console.error('usage: uploadCourseFilms.ts <encodedDir> [--check]'); process.exit(2); }
const env: Record<string, string> = {};
for (const l of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) { const m = l.match(/^(GAMES_STORE_[A-Z_]+)=(.*)$/); if (m) env[m[1]] = m[2].trim().replace(/^"|"$/g, ''); }
const missing = ['ENDPOINT', 'REGION', 'BUCKET', 'KEY_ID', 'APP_KEY'].filter((k) => !env[`GAMES_STORE_${k}`]); if (missing.length) { console.error('missing in .env.local: GAMES_STORE_', missing.join(', ')); process.exit(2); }
const sign = (method: 'PUT' | 'HEAD', key: string, headers?: Record<string, string>) => presignUrl({
  method, key, headers, endpoint: env.GAMES_STORE_ENDPOINT, region: env.GAMES_STORE_REGION, bucket: env.GAMES_STORE_BUCKET,
  accessKeyId: env.GAMES_STORE_KEY_ID, secretAccessKey: env.GAMES_STORE_APP_KEY, expiresSec: 3600,
});
const md5 = (b: Buffer) => createHash('md5').update(b).digest('hex');
let sent = 0, same = 0, bytes = 0;
/** ask again when the line drops or the store is busy: B2 answers 503 now and then and expects another try */
async function ask(url: () => string, init: RequestInit): Promise<Response> {
  for (let go = 1; ; go++) {
    const r = await fetch(url(), { ...init, signal: AbortSignal.timeout(120_000) }).catch((e: Error) => e);
    if (r instanceof Response && r.status < 500 && r.status !== 429) return r;
    if (go === 6) throw r instanceof Response ? new Error(`${r.status} after ${go} tries`) : r; await new Promise((ok) => setTimeout(ok, 1500 * go));
  }
}

async function put(file: string, key: string): Promise<void> {
  const body = fs.readFileSync(file), sum = md5(body), json = key.endsWith('.json');
  const head = await ask(() => sign('HEAD', key), { method: 'HEAD' }), tag = head.headers.get('etag')?.replace(/"/g, '');
  if (head.ok) { if (tag === sum) { same++; return; } throw new Error(`${key} is already there and differs: nothing replaced`); }
  if (head.status !== 404) throw new Error(`${key}: cannot look, ${head.status}`);
  const headers = { 'content-type': json ? 'application/json' : 'video/mp4', 'cache-control': json ? 'public, max-age=300' : 'public, max-age=31536000, immutable' };
  const res = await ask(() => sign('PUT', key, headers), { method: 'PUT', headers: { ...headers, 'content-length': String(body.length) }, body });
  if (!res.ok) throw new Error(`${key}: ${res.status}`); if (res.headers.get('etag')?.replace(/"/g, '') !== sum) throw new Error(`${key}: arrived with another checksum`);
  sent++; bytes += body.length;
}
async function check(file: string, key: string): Promise<void> {
  const body = fs.readFileSync(file), r = await ask(() => CDN + key, { headers: { origin: 'https://plajah.com' } }); if (!r.ok) throw new Error(`${key}: CDN answers ${r.status}`);
  if (md5(Buffer.from(await r.arrayBuffer())) !== md5(body)) throw new Error(`${key}: CDN serves other bytes`);
  const type = r.headers.get('content-type') ?? ''; if (!type.startsWith(key.endsWith('.json') ? 'application/json' : 'video/mp4')) throw new Error(`${key}: served as ${type}`);
  if (key.endsWith('.json') && !r.headers.get('access-control-allow-origin')) throw new Error(`${key}: the site may not read it (no CORS)`);
  same++; bytes += body.length;
}
async function each<T>(items: T[], n: number, f: (t: T) => Promise<void>): Promise<void> { const q = [...items]; await Promise.all(Array.from({ length: n }, async () => { for (let t = q.shift(); t !== undefined; t = q.shift()) await f(t); })); }

const courses = fs.readdirSync(dir).filter((d) => fs.existsSync(path.join(dir, d, 'film.json')));
for (const c of courses) for (const s of (JSON.parse(fs.readFileSync(path.join(dir, c, 'film.json'), 'utf8')) as { shots: { file: string }[] }).shots) if (!fs.existsSync(path.join(dir, c, s.file))) throw new Error(`${c}: list names ${s.file}, not on disk`);
const work = flag === '--check' ? check : put;
for (const c of courses) {
  const t = performance.now(), files = fs.readdirSync(path.join(dir, c)).filter((f) => f.endsWith('.mp4'));
  await each(files, 5, (f) => work(path.join(dir, c, f), `${PREFIX}${c}/${f}`)); await work(path.join(dir, c, 'film.json'), `${PREFIX}${c}/film.json`);
  console.log(`${c}  ${files.length} clips  ${((performance.now() - t) / 1000).toFixed(0)} s`);
}
console.log(`done: ${courses.length} courses, ${sent} sent, ${same} ${flag === '--check' ? 'match' : 'already there'}, ${(bytes / 1048576).toFixed(0)} MB`);
