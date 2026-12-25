// Every file the Parlor uses, at final quality. Optional filter: pieces | checkers | boards | dominoes | table | rooms
import fs from 'node:fs';
import path from 'node:path';

// Soft shadows run past a sprite's box; fade the last few pixels at the sides and bottom so none ends in a hard line.
export async function feather(sharp, input, f = .13) {
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true }), { width: w, height: h } = info, s = v => { v = Math.max(0, Math.min(1, v)); return v * v * (3 - 2 * v); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[(y * w + x) * 4 + 3] *= s(Math.min(x, w - 1 - x) / (w * f)) * s((h - 1 - y) / (h * f * .8));
  return sharp(data, { raw: { width: w, height: h, channels: 4 } });
}

export async function all(job, out, sharp, only) {
  fs.mkdirSync(out, { recursive: true });
  const want = k => !only || only.split(',').includes(k), save = (img, name, q = 84) => img.webp({ quality: q, alphaQuality: 88, effort: 6 }).toFile(path.join(out, name + '.webp'));
  if (want('table')) {
    await save(sharp((await job('timber', {})).buf), 'timber', 70);
    // Tileable felt nap: fine crossed fibres, mid-grey, blended over each venue's felt colour.
    const n = 256, a = new Float32Array(n * n); let s = 9; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 16000; i++) { let x = r() * n, y = r() * n, t = r() * Math.PI * 2; const v = r() < .5 ? -1 : 1, l = 4 + r() * 9; for (let k = 0; k < l; k++) { a[((y | 0) + n) % n * n + ((x | 0) + n) % n] += v * .5; x += Math.cos(t); y += Math.sin(t); t += (r() - .5) * .5; } }
    await sharp(Buffer.from(a.map(v => Math.max(0, Math.min(255, 128 + v * 22)))), { raw: { width: n, height: n, channels: 1 } }).webp({ quality: 60 }).toFile(path.join(out, 'felt.webp'));
  }
  if (want('dominoes')) { // atlas: 7 pip counts across; rows = top, bottom, left and right half of a tile
    const p = 132, comp = [];
    for (let v = 0; v <= 6; v++) for (const flat of [false, true]) { const img = (await job('domino', { a: v, b: v, px: p, spp: 700, flat })).buf; for (const k of [0, 1]) comp.push({ input: await sharp(img).extract({ left: flat ? k * p : 0, top: flat ? 0 : k * p, width: p, height: p }).toBuffer(), left: v * p, top: ((flat ? 2 : 0) + k) * p }); }
    await save(sharp({ create: { width: p * 7, height: p * 4, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(comp), 'dominoes');
  }
  if (want('checkers')) for (const key of ['Rm', 'Rk', 'Bm', 'Bk']) await save(await feather(sharp, (await job('checker', { key, spp: 900 })).buf, .08), `checker-${key}`);
  if (want('pieces')) for (const c of 'wb') for (const t of 'prnbqk') await save(await feather(sharp, (await job('chess', { key: c + t, spp: 900 })).buf), `chess-${c}${t}`);
  if (want('boards')) { const meta = {}; for (const kind of ['chess', 'checkers']) { const r = await job('board', { kind, w: 1400, spp: 420 }); meta[kind] = r.meta; await save(sharp(r.buf), `board-${kind}`, 82); } fs.writeFileSync(path.join(out, 'boards.json'), JSON.stringify(meta)); }
  if (want('rooms')) for (const kind of ['grand-parlor', 'blue-lantern-club', 'midnight-express']) { if (process.env.ROOM && process.env.ROOM !== kind) continue; const { buf } = await job('room', { kind, w: 1600, h: 1000, spp: Number(process.env.SPP ?? 800) }); if ((await sharp(buf).removeAlpha().stats()).channels.every(c => c.stdev < 4)) throw new Error(`${kind} rendered blank (lost GPU context?): run it alone with ROOM=${kind}`); await save(sharp(buf).removeAlpha().median(3), `room-${kind}`, 74); }
}
