// Upload a built PJPK stream pack to the public games bucket (B2, served through a Bunny pull zone): the immutable
// <hash>.pjpk first, then stream.json, so a player never sees a pointer to a pack that isn't there yet. Already-uploaded
// packs (same name, same size) are skipped. Old packs stay: players mid-session may still be reading them.
//
//   npx tsx scripts/games/uploadStreamPack.ts <packDir> <gameId>       e.g. D:/plajah-tmp/pjpk/apex apex
//
// Needs in .env.local (never printed): GAMES_STORE_ENDPOINT, GAMES_STORE_REGION, GAMES_STORE_BUCKET,
// GAMES_STORE_KEY_ID, GAMES_STORE_APP_KEY (a key that can write only that bucket). Objects land at games/<id>/stream/.
import fs from 'node:fs';
import path from 'node:path';
import { presignUrl } from '../../services/objectStore/sigv4';

const [dir, gameId] = process.argv.slice(2);
if (!dir || !gameId || !/^[a-z0-9-]+$/.test(gameId)) { console.error('usage: uploadStreamPack.ts <packDir> <gameId>'); process.exit(2); }
const env: Record<string, string> = {};
for (const l of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) { const m = l.match(/^(GAMES_STORE_[A-Z_]+)=(.*)$/); if (m) env[m[1]] = m[2].trim().replace(/^"|"$/g, ''); }
const need = ['GAMES_STORE_ENDPOINT', 'GAMES_STORE_REGION', 'GAMES_STORE_BUCKET', 'GAMES_STORE_KEY_ID', 'GAMES_STORE_APP_KEY'];
const missing = need.filter((k) => !env[k]);
if (missing.length) { console.error('missing in .env.local:', missing.join(', ')); process.exit(2); }

const sign = (method: 'PUT' | 'HEAD', key: string, headers?: Record<string, string>) => presignUrl({
  method, key, headers, endpoint: env.GAMES_STORE_ENDPOINT, region: env.GAMES_STORE_REGION, bucket: env.GAMES_STORE_BUCKET,
  accessKeyId: env.GAMES_STORE_KEY_ID, secretAccessKey: env.GAMES_STORE_APP_KEY, expiresSec: 3600,
});

async function put(file: string, key: string, type: string, cache: string): Promise<void> {
  const size = fs.statSync(file).size;
  const head = await fetch(sign('HEAD', key), { method: 'HEAD' });
  if (head.ok && Number(head.headers.get('content-length')) === size && key.endsWith('.pjpk')) { console.log(`${key} already there`); return; }
  const headers = { 'content-type': type, 'cache-control': cache };
  const t = performance.now();
  const res = await fetch(sign('PUT', key, headers), { method: 'PUT', headers: { ...headers, 'content-length': String(size) }, body: fs.readFileSync(file) });
  if (!res.ok) throw new Error(`${key}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  console.log(`${key}  ${(size / 1048576).toFixed(1)} MB  ${((performance.now() - t) / 1000).toFixed(1)} s`);
}

const pointer = JSON.parse(fs.readFileSync(path.join(dir, 'stream.json'), 'utf8')) as { pack: string; gameId?: string };
const packFile = path.join(dir, path.basename(pointer.pack));
if (!fs.existsSync(packFile)) throw new Error(`stream.json names ${pointer.pack}, not in ${dir}`);
const prefix = `games/${gameId}/stream/`;
await put(packFile, prefix + path.basename(pointer.pack), 'application/octet-stream', 'public, max-age=31536000, immutable');
await put(path.join(dir, 'stream.json'), prefix + 'stream.json', 'application/json', 'public, max-age=60');
console.log('done: pack first, pointer last');
