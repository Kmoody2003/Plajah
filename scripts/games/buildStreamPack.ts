// scripts/games/buildStreamPack.ts
//
// Builds a PJPK stream pack (playkit/stream/packFormat.ts) for a web game.
//
//   npx tsx scripts/games/buildStreamPack.ts --game apex --root public \
//       --include "games/apex/region/**" --include "games/apex/tex/web/**" \
//       [--trace traces/apex-*.json] [--boot "games/apex/region/region.json"] [--cls web-desktop] [--out public/games/apex/stream]
//
// Lanes, in pack order:
//   boot   paths any playtest trace needed before interactive (plus --boot globs)
//   cell   paths first needed in a world cell, cells ordered by distance from the spawn cell
//   rest   everything else in --include (streamed last, or on demand)
//
// Output: <out>/<build>.pjpk (immutable) and <out>/stream.json (pointer, no-cache). Upload both to B2; Bunny
// serves the pack with Range support (see docs/PLAYKIT_STREAMING.md).

import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  Codec, PAGE, PJPK_SCHEMA, alignUp, shouldTryGzip, tupleFromEntry, validatePointer,
  type PackEntry, type PackLane, type PackPointer,
} from '../../playkit/stream/packFormat';
import { mergeTraces, type BootTrace } from '../../playkit/stream/bootTrace';
import { checkBootBudget, type LoadClass } from '../../playkit/stream/loadBudget';
import { globRe } from './buildGamePackage';
import { losslessWebp } from './losslessImages';

export interface BuildInput {
  gameId: string;
  /** web path -> raw bytes */
  files: Map<string, Uint8Array>;
  trace?: BootTrace;
  bootGlobs?: string[];
  spawn?: [number, number];
  gzip?: boolean;
}

export interface BuildOutput { pointer: PackPointer; pack: Uint8Array }

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

export function buildStreamPack(inp: BuildInput): BuildOutput {
  const paths = [...inp.files.keys()].sort();
  const bootRes = (inp.bootGlobs ?? []).map(globRe);
  const lanesOf = new Map<string, string>();
  const cellSize = inp.trace?.cellSize ?? 256;
  for (const p of inp.trace?.boot ?? []) if (inp.files.has(p)) lanesOf.set(p, 'boot');
  for (const p of paths) if (!lanesOf.has(p) && bootRes.some((r) => r.test(p))) lanesOf.set(p, 'boot');
  for (const [c, ps] of Object.entries(inp.trace?.cells ?? {})) for (const p of ps) if (inp.files.has(p) && !lanesOf.has(p)) lanesOf.set(p, `cell:${c}`);
  for (const p of paths) if (!lanesOf.has(p)) lanesOf.set(p, 'rest');

  // lane order: boot, cells by distance from spawn, rest
  const spawn = inp.spawn ?? [0, 0];
  const centre = (id: string): [number, number] => { const [cx, cz] = id.slice(5).split(',').map(Number); return [(cx + 0.5) * cellSize, (cz + 0.5) * cellSize]; };
  const laneIds = [...new Set(lanesOf.values())].sort((a, b) => {
    const r = (id: string) => id === 'boot' ? -1 : id === 'rest' ? Infinity : Math.hypot(centre(id)[0] - spawn[0], centre(id)[1] - spawn[1]);
    return r(a) - r(b) || a.localeCompare(b);
  });

  // within boot keep trace request order (the game asks in that order); elsewhere path order
  const bootOrder = new Map((inp.trace?.boot ?? []).map((p, i) => [p, i]));
  const chunks: Uint8Array[] = [];
  const entries: PackEntry[] = [];
  const lanes: PackLane[] = [];
  let off = 0;
  for (const id of laneIds) {
    const members = paths.filter((p) => lanesOf.get(p) === id);
    if (id === 'boot') members.sort((a, b) => (bootOrder.get(a) ?? 1e9) - (bootOrder.get(b) ?? 1e9));
    const start = off;
    const li = lanes.length;
    for (const p of members) {
      const raw = inp.files.get(p)!;
      let stored = raw, codec = Codec.None;
      if (inp.gzip !== false && shouldTryGzip(p) && raw.byteLength > 512) {
        const gz = gzipSync(raw, { level: 9 });
        if (gz.byteLength < raw.byteLength * 0.92) { stored = gz; codec = Codec.Gzip; }
      }
      entries.push({ path: p, offset: off, stored: stored.byteLength, raw: raw.byteLength, codec, hash: sha(raw).slice(0, 32), lane: li });
      chunks.push(stored); off += stored.byteLength;
    }
    const end = off;
    const padTo = alignUp(off, PAGE);
    if (padTo > off) { chunks.push(new Uint8Array(padTo - off)); off = padTo; }
    lanes.push({ id, kind: id === 'boot' ? 'boot' : id === 'rest' ? 'rest' : 'cell', start, end, ...(id.startsWith('cell:') ? { center: centre(id) } : {}) });
  }
  const pack = new Uint8Array(off);
  let o = 0; for (const c of chunks) { pack.set(c, o); o += c.byteLength; }
  const build = sha(pack).slice(0, 32);
  const pointer: PackPointer = {
    schema: PJPK_SCHEMA, gameId: inp.gameId, build, pack: `${build}.pjpk`, bytes: pack.byteLength,
    cellSize, lanes, entries: entries.map(tupleFromEntry),
  };
  const errs = validatePointer(pointer);
  if (errs.length) throw new Error(`invalid pack: ${errs.slice(0, 5).join('; ')}`);
  return { pointer, pack };
}

function walk(dir: string, rel: string, out: string[]) {
  for (const n of readdirSync(dir)) {
    const abs = join(dir, n), r = rel ? `${rel}/${n}` : n;
    if (statSync(abs).isDirectory()) walk(abs, r, out); else out.push(r);
  }
}

function arg(name: string): string[] {
  const out: string[] = [];
  const a = process.argv;
  for (let i = 0; i < a.length; i++) if (a[i] === `--${name}` && a[i + 1]) out.push(a[++i]);
  return out;
}

async function main() {
  const gameId = arg('game')[0];
  if (!gameId) throw new Error('--game required');
  const root = resolve(arg('root')[0] ?? 'public');
  const include = arg('include').map(globRe);
  const all: string[] = []; walk(root, '', all);
  const files = new Map<string, Uint8Array>();
  const eligible = new Set(all.filter(p => !/\.before_[^/]+/i.test(p) && !p.endsWith('.pjpk') && !p.endsWith('/stream.json')));
  for (const p of eligible) if (include.some(r => r.test(p))) files.set(p, readFileSync(join(root, p)));
  const traces = arg('trace').map((f) => JSON.parse(readFileSync(f, 'utf8')) as BootTrace);
  // every file a playtest touched belongs in the pack, whatever --include says
  for (const t of traces) for (const p of [...t.boot, ...Object.values(t.cells).flat()]) {
    if (!files.has(p) && eligible.has(p)) files.set(p, readFileSync(join(root, p)));
  }
  // pixel-identical shrink: PNG -> lossless WebP (verified RGBA-equal per file; see losslessImages.ts)
  if (!process.argv.includes('--no-lossless')) {
    const pngs = [...files.keys()].filter((p) => /\.png$/i.test(p));
    let saved = 0, n = 0, i = 0;
    const tl = Date.now();
    await Promise.all(Array.from({ length: 4 }, async () => {
      while (i < pngs.length) {
        const p = pngs[i++];
        const r = await losslessWebp(files.get(p)!).catch(() => null);
        if (r) { files.set(p, r.bytes); saved += r.savedBytes; n++; }
      }
    }));
    console.log(`[pjpk] lossless images: ${n}/${pngs.length} PNG -> WebP (pixel-identical), ${(saved / 1048576).toFixed(1)} MB saved, ${Date.now() - tl} ms`);
  }
  const spawnArg = arg('spawn')[0]?.split(',').map(Number) as [number, number] | undefined;
  const t0 = Date.now();
  const { pointer, pack } = buildStreamPack({
    gameId, files, trace: traces.length ? mergeTraces(traces) : undefined, bootGlobs: arg('boot'), spawn: spawnArg,
  });
  const out = resolve(arg('out')[0] ?? join(root, 'games', gameId, 'stream'));

  const raw = [...files.values()].reduce((s, b) => s + b.byteLength, 0);
  const boot = pointer.lanes.find((l) => l.kind === 'boot');
  const bootEntries = pointer.entries.filter((t) => pointer.lanes[t[6]]?.kind === 'boot').map((t) => ({ path: t[0], bytes: t[2] }));
  const cls = (arg('cls')[0] ?? 'web-desktop') as LoadClass;
  const rep = checkBootBudget(bootEntries, cls, 2);
  const mb = (n: number) => (n / 1048576).toFixed(1);
  console.log(`[pjpk] ${gameId}: ${files.size} files, ${mb(raw)} MB raw -> ${mb(pack.byteLength)} MB pack, ${pointer.lanes.length} lanes, ${Date.now() - t0} ms`);
  console.log(`[pjpk] pointer ${mb(JSON.stringify(pointer).length)} MB (${(gzipSync(JSON.stringify(pointer)).byteLength / 1024).toFixed(0)} KB gzipped)`);
  console.log(`[pjpk] boot lane ${boot ? mb(boot.end - boot.start) : 0} MB; budget ${cls}: ${rep.ok ? 'OK' : 'OVER'}; est ${rep.estSeconds.mbps20}s @20Mbps, ${rep.estSeconds.mbps50}s @50Mbps`);
  for (const p of rep.problems) console.log(`[pjpk]   ! ${p}`);
  if (process.argv.includes('--strict') && !rep.ok) process.exit(2);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, pointer.pack), pack);
  writeFileSync(join(out, 'stream.json'), JSON.stringify(pointer));
  console.log(`[pjpk] wrote ${join(out, pointer.pack)}`);

}

if (process.argv[1] && /buildStreamPack\.ts$/.test(process.argv[1].replace(/\\/g, '/'))) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
