import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStreamPack } from '../scripts/games/buildStreamPack';
import { coalesce, entryFromTuple, laneOrder, packPath, validatePointer, Codec, PAGE, type PackPointer } from '../playkit/stream/packFormat';
import { StreamPack } from '../playkit/stream/streamPack';
import { mergeTraces } from '../playkit/stream/bootTrace';
import { checkBootBudget } from '../playkit/stream/loadBudget';

const enc = new TextEncoder();
function files(): Map<string, Uint8Array> {
  const m = new Map<string, Uint8Array>();
  m.set('games/x/region.json', enc.encode(JSON.stringify({ roads: Array.from({ length: 400 }, (_, i) => ({ id: i, name: 'road' })) })));
  m.set('games/x/hero.glb', new Uint8Array(70_000).map((_, i) => (i * 7) & 255));
  m.set('games/x/tex/ground.webp', new Uint8Array(30_000).map((_, i) => (i * 13 + 5) & 255));
  m.set('games/x/north/city.json', enc.encode('{"north":true}'.repeat(200)));
  m.set('games/x/south/city.json', enc.encode('{"south":true}'.repeat(200)));
  m.set('games/x/music/theme.ogg', new Uint8Array(50_000).fill(3));
  return m;
}
const trace = {
  gameId: 'x', cellSize: 100,
  boot: ['games/x/region.json', 'games/x/hero.glb', 'games/x/tex/ground.webp'],
  cells: { '0,5': ['games/x/north/city.json'], '0,-1': ['games/x/south/city.json'] },
};

/** A fake Bunny edge: honours Range unless told not to, streams the body in small pieces. */
function edge(pointer: PackPointer, pack: Uint8Array, opts: { range?: boolean; piece?: number; corrupt?: number; status?: number; stallFirst?: number } = {}) {
  const log: string[] = [];
  const fetchFn = async (url: string, init?: RequestInit) => {
    if (url.endsWith('stream.json')) return new Response(JSON.stringify(pointer));
    const h = (init?.headers ?? {}) as Record<string, string>;
    log.push(h.Range ?? 'full');
    let body = pack, status = 200;
    const m = /bytes=(\d+)-(\d+)/.exec(h.Range ?? '');
    if (opts.status) return new Response('gone', { status: opts.status });
    if (m && opts.range !== false) { body = pack.subarray(Number(m[1]), Number(m[2]) + 1); status = 206; }
    if (opts.corrupt && opts.corrupt-- > 0) { body = body.slice(); for (let i = 0; i < body.length; i += 997) body[i] ^= 0xff; }
    if (opts.stallFirst && opts.stallFirst-- > 0) {
      // sends nothing until the client aborts
      const signal = init?.signal;
      return new Response(new ReadableStream<Uint8Array>({ start(c) { signal?.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError'))); } }), { status: 206 });
    }
    const piece = opts.piece ?? 4096;
    let at = 0;
    const stream = new ReadableStream<Uint8Array>({
      async pull(c) {
        await new Promise((r) => setTimeout(r, 1));
        if (at >= body.byteLength) { c.close(); return; }
        c.enqueue(body.slice(at, at + piece)); at += piece;
      },
    });
    return new Response(stream, { status });
  };
  return { fetchFn, log };
}

test('paths normalise like the package resolver', () => {
  assert.equal(packPath('https://plajah.com/games/a%20b/x.jpg?v=2'), 'games/a b/x.jpg');
  assert.equal(packPath('/games/x.json'), 'games/x.json');
});

test('builder lays out boot, then cells nearest spawn, then rest; lanes are page aligned', () => {
  const { pointer, pack } = buildStreamPack({ gameId: 'x', files: files(), trace, spawn: [0, 0] });
  assert.deepEqual(validatePointer(pointer), []);
  assert.deepEqual(pointer.lanes.map((l) => l.id), ['boot', 'cell:0,-1', 'cell:0,5', 'rest']);
  for (const l of pointer.lanes) assert.equal(l.start % PAGE, 0);
  assert.equal(pack.byteLength % PAGE, 0);
  const boot = pointer.entries.filter((t) => t[6] === 0).map((t) => t[0]);
  assert.deepEqual(boot, trace.boot, 'boot keeps request order');
  const json = entryFromTuple(pointer.entries.find((t) => t[0] === 'games/x/region.json')!);
  assert.equal(json.codec, Codec.Gzip);
  assert.ok(json.stored < json.raw / 3);
  const webp = entryFromTuple(pointer.entries.find((t) => t[0].endsWith('.webp'))!);
  assert.equal(webp.codec, Codec.None, 'already-compressed formats are stored');
});

test('same input gives the same build hash; one changed file changes one entry hash', () => {
  const a = buildStreamPack({ gameId: 'x', files: files(), trace }).pointer;
  const b = buildStreamPack({ gameId: 'x', files: files(), trace }).pointer;
  assert.equal(a.build, b.build);
  const f = files(); f.set('games/x/music/theme.ogg', new Uint8Array(50_000).fill(4));
  const c = buildStreamPack({ gameId: 'x', files: f, trace }).pointer;
  assert.notEqual(a.build, c.build);
  const changed = a.entries.filter((t, i) => t[5] !== c.entries[i][5]).map((t) => t[0]);
  assert.deepEqual(changed, ['games/x/music/theme.ogg']);
});

test('coalesce merges near entries and splits far ones', () => {
  const e = (offset: number, stored: number) => ({ path: String(offset), offset, stored, raw: stored, codec: Codec.None, hash: '', lane: 0 });
  const r = coalesce([e(0, 100), e(150, 100), e(1_000_000, 10)], 1000);
  assert.equal(r.length, 2);
  assert.deepEqual([r[0].start, r[0].end], [0, 250]);
});

test('lane order follows the player', () => {
  const lanes = [
    { id: 'rest', kind: 'rest' as const, start: 0, end: 0 },
    { id: 'cell:a', kind: 'cell' as const, start: 0, end: 0, center: [1000, 0] as [number, number] },
    { id: 'cell:b', kind: 'cell' as const, start: 0, end: 0, center: [0, 0] as [number, number] },
    { id: 'boot', kind: 'boot' as const, start: 0, end: 0 },
  ];
  assert.deepEqual(laneOrder(lanes, [0, 0]).map((i) => lanes[i].id), ['boot', 'cell:b', 'cell:a', 'rest']);
  assert.deepEqual(laneOrder(lanes, [990, 0]).map((i) => lanes[i].id), ['boot', 'cell:a', 'cell:b', 'rest']);
});

test('boot streams the whole lane in ONE range and returns exact bytes', async () => {
  const src = files();
  const { pointer, pack } = buildStreamPack({ gameId: 'x', files: src, trace });
  const { fetchFn, log } = edge(pointer, pack);
  const sp = new StreamPack(pointer, 'https://cdn.example/games/x/stream/stream.json', { fetch: fetchFn, background: false });
  const seenAt: number[] = [];
  for (const p of trace.boot) void sp.get(p).then(() => seenAt.push(sp.progress.bootLoaded));
  await sp.boot();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(log.length, 1, `one request for boot, got ${log.join(' | ')}`);
  assert.ok(Math.min(...seenAt) < sp.progress.bootLoaded, 'an entry resolved while the lane was still downloading');
  for (const p of trace.boot) assert.deepEqual(await sp.get(p), src.get(p));
  assert.equal(sp.packUrl, `https://cdn.example/games/x/stream/${pointer.build}.pjpk`);
});

test('on-demand gets coalesce into few ranges; background streams the rest', async () => {
  const src = files();
  const { pointer, pack } = buildStreamPack({ gameId: 'x', files: src, trace });
  const { fetchFn, log } = edge(pointer, pack);
  const sp = new StreamPack(pointer, 'https://cdn.example/s/stream.json', { fetch: fetchFn, background: false });
  const [a, b] = await Promise.all([sp.get('/games/x/north/city.json'), sp.get('games/x/south/city.json?v=9')]);
  assert.deepEqual(a, src.get('games/x/north/city.json'));
  assert.deepEqual(b, src.get('games/x/south/city.json'));
  assert.ok(log.length <= 2);
  await assert.rejects(sp.get('games/x/nope.json'));
});

test('an edge that ignores Range still works (full body once, everything settles)', async () => {
  const src = files();
  const { pointer, pack } = buildStreamPack({ gameId: 'x', files: src, trace });
  const { fetchFn, log } = edge(pointer, pack, { range: false });
  const sp = new StreamPack(pointer, 'https://cdn.example/s/stream.json', { fetch: fetchFn, background: false });
  await sp.boot();
  assert.deepEqual(await sp.get('games/x/music/theme.ogg'), src.get('games/x/music/theme.ogg'));
  assert.equal(log.length, 1);
});

test('traces merge: boot is the union, cells keep the earliest owner', () => {
  const m = mergeTraces([
    { gameId: 'x', cellSize: 100, boot: ['a'], cells: { '0,0': ['b', 'c'] } },
    { gameId: 'x', cellSize: 100, boot: ['c'], cells: { '1,0': ['b', 'd'] } },
  ]);
  assert.deepEqual(m.boot, ['a', 'c']);
  assert.deepEqual(m.cells, { '0,0': ['b'], '1,0': ['d'] });
});

test('boot budget flags heavy boot lanes and names the culprit', () => {
  const ok = checkBootBudget([{ path: 'a', bytes: 1.5e6 }, { path: 'b', bytes: 1.5e6 }], 'web-mobile');
  assert.ok(ok.ok);
  const bad = checkBootBudget([{ path: 'big.glb', bytes: 13e6 }], 'web-mobile');
  assert.ok(!bad.ok);
  assert.ok(bad.problems.some((p) => p.includes('big.glb')));
});

test('a corrupted reply is caught by the hash check and retried; the game gets the true bytes', async () => {
  const src = files();
  const { pointer, pack } = buildStreamPack({ gameId: 'x', files: src, trace });
  const { fetchFn, log } = edge(pointer, pack, { corrupt: 1 });
  const sp = new StreamPack(pointer, 'https://cdn.example/s/stream.json', { fetch: fetchFn, background: false });
  assert.deepEqual(await sp.get('games/x/hero.glb'), src.get('games/x/hero.glb'));
  assert.ok(sp.progress.hashErrors >= 1);
  assert.equal(log.length, 2);
});

test('persistent corruption fails the entry (loose fallback), never hands bad bytes over', async () => {
  const { pointer, pack } = buildStreamPack({ gameId: 'x', files: files(), trace });
  const { fetchFn } = edge(pointer, pack, { corrupt: 99 });
  const sp = new StreamPack(pointer, 'https://cdn.example/s/stream.json', { fetch: fetchFn, background: false, retries: 2 });
  await assert.rejects(sp.get('games/x/hero.glb'));
  assert.equal(sp.has('games/x/hero.glb'), false, 'failed entry now goes to the loose file');
});

test('a missing pack switches the pack off at once', async () => {
  const { pointer, pack } = buildStreamPack({ gameId: 'x', files: files(), trace });
  const { fetchFn, log } = edge(pointer, pack, { status: 404 });
  const sp = new StreamPack(pointer, 'https://cdn.example/s/stream.json', { fetch: fetchFn, background: false });
  await assert.rejects(sp.get('games/x/region.json'));
  assert.ok(sp.degraded);
  assert.equal(sp.has('games/x/hero.glb'), false);
  assert.equal(log.length, 1, 'no retries against a 404');
});

test('a stalled connection is aborted and retried', async () => {
  const src = files();
  const { pointer, pack } = buildStreamPack({ gameId: 'x', files: src, trace });
  const { fetchFn } = edge(pointer, pack, { stallFirst: 1 });
  const sp = new StreamPack(pointer, 'https://cdn.example/s/stream.json', { fetch: fetchFn, background: false, stallMs: 50 });
  assert.deepEqual(await sp.get('games/x/region.json'), src.get('games/x/region.json'));
  assert.equal(sp.progress.retries, 1);
});

test('an edge that ignores Range on a big pack is refused, not downloaded whole', async () => {
  const { pointer, pack } = buildStreamPack({ gameId: 'x', files: files(), trace });
  const { fetchFn } = edge(pointer, pack, { range: false });
  const sp = new StreamPack(pointer, 'https://cdn.example/s/stream.json', { fetch: fetchFn, background: false, maxFullBody: 1000 });
  await assert.rejects(sp.get('games/x/region.json'));
  assert.ok(sp.degraded);
  assert.ok(sp.progress.loaded < 1000);
});

test('background streaming waits while frames run over budget', async () => {
  const { pointer, pack } = buildStreamPack({ gameId: 'x', files: files(), trace });
  const { fetchFn } = edge(pointer, pack);
  const sp = new StreamPack(pointer, 'https://cdn.example/s/stream.json', { fetch: fetchFn, frameBudgetMs: 16.7 });
  sp.frame(40);
  await sp.boot();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(sp.isReady('games/x/music/theme.ogg'), false, 'held while frames are slow');
  for (let i = 0; i < 60; i++) sp.frame(8);
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(sp.isReady('games/x/music/theme.ogg'), true, 'streams once frames recover');
});

test('boot uses the range the page prefetched (no second request)', async () => {
  const src = files();
  const { pointer, pack } = buildStreamPack({ gameId: 'x', files: src, trace });
  const { fetchFn, log } = edge(pointer, pack);
  const lane = pointer.lanes[0];
  const prefetch = { start: lane.start, end: lane.end, response: fetchFn('pack', { headers: { Range: `bytes=${lane.start}-${lane.end - 1}` } }) };
  const sp = new StreamPack(pointer, 'https://cdn.example/s/stream.json', { fetch: fetchFn, background: false });
  await sp.boot(prefetch);
  assert.equal(log.length, 1);
  for (const p of trace.boot) assert.deepEqual(await sp.get(p), src.get(p));
});

test('warm start reads only boot hashes, sharing later disk reads across loaders', async () => {
  const src = files();
  const { pointer, pack } = buildStreamPack({ gameId: 'x', files: src, trace });
  const { fetchFn, log } = edge(pointer, pack);
  const sp = new StreamPack(pointer, 'https://cdn.example/stream.json', { fetch: fetchFn, background: false });
  const reads: string[] = [];
  Object.assign(sp, { cache: { async match(key: string) {
    const path = pointer.entries.find(t => key.endsWith(entryFromTuple(t).hash))![0];
    reads.push(path);
    return new Response(src.get(path)!.slice());
  } } });
  assert.equal(await sp.warmFromCache(), trace.boot.length);
  await sp.boot();
  assert.deepEqual(reads.sort(), [...trace.boot].sort());
  const music = 'games/x/music/theme.ogg';
  assert.equal(sp.isReady(music), false);
  const [a, b] = await Promise.all([sp.get(music), sp.get(music)]);
  assert.equal(a, b);
  assert.deepEqual(a, src.get(music));
  assert.equal(reads.length, trace.boot.length + 1);
  assert.equal(log.length, 0);
});

test('speculation respects decoded byte cap without blocking demand', async () => {
  const { pointer, pack } = buildStreamPack({ gameId: 'x', files: files(), trace });
  const { fetchFn, log } = edge(pointer, pack);
  const sp = new StreamPack(pointer, 'https://cdn.example/stream.json', { fetch: fetchFn, backgroundBytes: 128 });
  await sp.boot();
  assert.equal(log.length, 1);
  assert.equal((await sp.get('games/x/music/theme.ogg')).length, 50000);
  assert.equal(log.length, 2);
});

test('a loader asking during HTML prefetch shares its transfer', async () => {
  const { pointer, pack } = buildStreamPack({ gameId: 'x', files: files(), trace });
  const { fetchFn, log } = edge(pointer, pack);
  const sp = new StreamPack(pointer, 'https://cdn.example/stream.json', { fetch: fetchFn, background: false });
  const { start, end } = pointer.lanes[0];
  const boot = sp.boot({ start, end, response: fetchFn('pack', { headers: { Range: 'bytes=' + start + '-' + (end - 1) } }) });
  await Promise.all([boot, sp.get(trace.boot[2])]);
  assert.equal(log.length, 1);
});

test('HTML and runtime stop at the same complete entry and leave the rest demand accessible', async () => {
  const { bootPrefetchScript } = await import('../playkit/stream/streamPack');
  const { pointer, pack } = buildStreamPack({ gameId: 'x', files: files(), trace });
  const { fetchFn, log } = edge(pointer, pack);
  const eagerBytes = pointer.entries[0][2] + 1;
  const sp = new StreamPack(pointer, 'https://cdn.example/stream.json', { fetch: fetchFn, eagerBytes, background: false });
  for (const warm of [false, true]) {
    const page: any = {};
    const load = (u: string, init: RequestInit) => u === '/stream.json' ? Promise.resolve(Response.json(pointer)) : fetchFn(u, init);
    new Function('window', 'location', 'fetch', 'localStorage', bootPrefetchScript('/stream.json', eagerBytes))(
      page, { href: 'https://cdn.example/' }, load, { getItem: () => warm ? pointer.build : null });
    const pf = await page.__plajahStream.boot;
    if (warm) assert.equal(pf, null);
    else {
      assert.equal(pf.end, pointer.entries[0][2]);
      await sp.boot(pf);
    }
  }
  assert.equal(log.length, 1);
  assert.equal(sp.isReady(trace.boot[1]), false);
  assert.deepEqual(await sp.get(trace.boot[1]), files().get(trace.boot[1]));
});

test('LRU drops cold bytes, retains recently requested assets and supports reload', async () => {
  const src = files();
  const { pointer, pack } = buildStreamPack({ gameId: 'x', files: src, trace });
  const { fetchFn } = edge(pointer, pack);
  const sp = new StreamPack(pointer, 'https://cdn.example/stream.json', { fetch: fetchFn, background: false, residentBytes: 80000 });
  const [json, hero, ground] = trace.boot;
  await sp.get(json);
  await sp.get(hero);
  await sp.get(json);
  await sp.get(ground);
  assert.equal(sp.isReady(json), true);
  assert.equal(sp.isReady(hero), false);
  assert.equal(sp.residency.evictions, 1);
  assert.deepEqual(await sp.get(hero), src.get(hero));
  assert.ok(sp.residency.bytes <= 80000);
  sp.release(hero);
  assert.equal(sp.residency.bytes, 0);
});

test('lookahead anticipates travel but resets after a camera cut', async () => {
  const { pointer, pack } = buildStreamPack({ gameId: 'x', files: files(), trace });
  for (const cut of [false, true]) {
    const { fetchFn } = edge(pointer, pack);
    const sp = new StreamPack(pointer, 'https://cdn.example/stream.json', { fetch: fetchFn, backgroundBytes: 3000 });
    sp.focus(50, cut ? -2000 : 185, 0);
    sp.focus(50, 220, 500);
    await sp.boot();
    const first = cut ? 'games/x/south/city.json' : 'games/x/north/city.json';
    for (let i = 0; !sp.isReady(first) && i < 100; i++) await new Promise(r => setTimeout(r, 10));
    assert.equal(sp.isReady(first), true);
  }
});

test('upload queue defers slow frames, spaces jobs and bounds starvation', async () => {
  const { FrameUploads } = await import('../playkit/stream/frameUploads');
  const queue = new FrameUploads(16, 150);
  const order: number[] = [];
  const jobs = [1, 2].map(n => queue.enqueue(() => order.push(n), 0));
  queue.frame(34, 0);
  assert.deepEqual(order, []);
  queue.frame(16, 20);
  queue.frame(16, 36);
  assert.deepEqual(order, [1]);
  queue.frame(40, 155);
  await Promise.all(jobs);
  assert.deepEqual(order, [1, 2]);
  assert.equal(queue.stats.deferred, 2);
});

test('terrain prebuild matches the yielding path including graded heights and normals', async () => {
  const { terrainGrid } = await import('../games/apex/src/terrainGrid');
  const input = { width: 7, height: 5, ox: 20, oz: 30, mpp: 2, exag: 1.5, heights: Float32Array.from({ length: 35 }, (_, i) => i === 16 ? 10 : 0) };
  const grid = await terrainGrid(input);
  assert.deepEqual(grid, await terrainGrid(input, async () => {}));
  assert.equal(grid.pos[5 * 3 + 1], 15);
  assert.deepEqual([grid.nx, grid.ny], [4, 3]);
  assert.ok(grid.nor.every(Number.isFinite));
  assert.ok(grid.nor[1] > 0);
});

test('KTX prefixes and remaining levels reconstruct the source, including ETC1S dictionaries', async () => {
  const { streamKtx } = await import('../playkit/stream/ktxLevels');
  const { readFileSync } = await import('node:fs');
  for (const path of ['car/apex_sw08_hy/base_2048', 'tex/cliff/asphalt_diff']) {
    const original = new Uint8Array(readFileSync('public/games/apex/' + path + '.ktx2'));
    const ranges: string[] = [];
    let preview = 0;
    const result = await streamKtx('/asset', async data => {
      assert.equal(ranges.length, 1);
      preview = new DataView(data).getUint32(20,true);
    },async (_,init) => {
      const headers = new Headers(init?.headers);
      ranges.push(headers.get('Range')!);
      const start = ranges.length === 1 ? 0 : 65536;
      if (start) assert.equal(headers.get('If-Range'), '"asset"');
      const end = start ? original.length : 65536;
      return new Response(original.slice(start,end), {status:206,headers:{
        'Content-Range':'bytes '+start+'-'+(end-1)+'/'+original.length, ETag:'"asset"'
      }});
    });
    assert.ok(preview > 0 && preview <= 256);
    assert.deepEqual(ranges,['bytes=0-65535','bytes=65536-']);
    assert.deepEqual(new Uint8Array(result),original);
  }
});

test('terrain snapshots validate every input and reject damaged geometry', async () => {
  const {gridKey,readGrid}=await import('../games/apex/src/bakedGrid');
  const {terrainGrid}=await import('../games/apex/src/terrainGrid');
  const {gzipSync}=await import('node:zlib');
  const {createHash}=await import('node:crypto');
  const input={width:5,height:5,ox:1,oz:2,exag:1,mpp:6,heights:new Float32Array(25)};
  const key=await gridKey(input);
  const grid=await terrainGrid(input);
  const bytes=Buffer.concat([grid.pos,grid.uv,grid.nor].map(x=>Buffer.from(x.buffer)));
  const packed=new Uint8Array(Buffer.concat([createHash('sha256').update(bytes).digest(),gzipSync(bytes)]));
  const get:typeof fetch=async url=>String(url).includes(key)?new Response(packed):new Response(null,{status:404});
  assert.deepEqual(await readGrid(input,get),{...grid,baked:true});
  assert.equal(await readGrid({...input,exag:2},get),null);
  packed[0]^=1;
  assert.equal(await readGrid(input,get),null);
  input.heights[12]=5;
  assert.notEqual(await gridKey(input),key);
});

test('overdue speculative uploads cannot run on consecutive stalled frames', async () => {
  const {FrameUploads}=await import('../playkit/stream/frameUploads');
  const q=new FrameUploads();
  const jobs=[q.enqueue(()=>{},0),q.enqueue(()=>{},0)];
  q.frame(100,1000);
  q.frame(100,1100);
  assert.equal(q.stats.pending,1);
  q.frame(16,1200);
  await Promise.all(jobs);
});

test('terrain LOD shares topology, keeps independent bounds, and covers uneven borders', async () => {
  const {populateTerrainLOD}=await import('../games/apex/src/enginePerf');
  const {terrainGrid}=await import('../games/apex/src/terrainGrid');
  const T=await import('three');
  const input={width:39,height:23,ox:1,oz:-3,mpp:6,exag:1,heights:new Float32Array(39*23)};
  const g=await terrainGrid(input);
  const group=new T.Group();
  const material=new T.MeshBasicMaterial();
  const populate=()=>populateTerrainLOD(group,material,g.nx,g.ny,g.pos,g.uv,g.nor,8);
  populate();
  assert.equal(group.children.length,6);
  const mesh=(i:number,j:number)=>(group.children[i] as import('three').LOD).levels[j].object as import('three').Mesh;
  for (let i=0;i<4;i++) {
    assert.equal(mesh(0,i).geometry.index,mesh(1,i).geometry.index);
    assert.notEqual(mesh(0,i).geometry.index,mesh(2,i).geometry.index);
    for(let t=0;t<6;t++){
      const geo=mesh(t,i).geometry;
      const pos=geo.getAttribute('position');
      const idx=geo.getIndex()!;
      assert.ok(geo.boundingBox && geo.boundingSphere);
      assert.notEqual(geo.boundingBox,mesh((t+1)%6,i).geometry.boundingBox);
      for(let k=0;k<idx.count;k++)assert.ok(idx.getX(k)<pos.count);
    }
  }
  const original=mesh(0,0).geometry.index;
  populate();
  assert.notEqual(mesh(0,0).geometry.index,original);
  material.dispose();
});

test('boot previews: small copy before the menu, original after, anything missing loads normally', async () => {
  const { BootPreviews, encodePreviews, decodePreviews } = await import('../playkit/stream/bootPreviews');
  const pack = encodePreviews(new Map([['a/x.png', new Uint8Array([1, 2, 3])], ['b.jpg', new Uint8Array([9])]]));
  const buf = pack.buffer.slice(pack.byteOffset, pack.byteOffset + pack.byteLength) as ArrayBuffer;
  assert.deepEqual([...decodePreviews(buf).get('a/x.png')!], [1, 2, 3]);
  assert.throws(() => decodePreviews(buf.slice(0, buf.byteLength - 1)));
  assert.throws(() => decodePreviews(new ArrayBuffer(4)));

  const p = new BootPreviews(Promise.resolve(buf), { load: 1, show: 1 });
  assert.equal((await p.preview('/a/x.png?v=2'))?.size, 3);
  assert.equal(await p.preview('/other.png'), null);
  const order: string[] = [];
  let tries = 0;
  const load = async () => { if (++tries === 1) throw new Error('network'); return new Blob(['x']); };
  const one = p.upgrade('/a/x.png', load, async () => { order.push('one'); });
  const same = p.upgrade('/a/x.png', load, async () => { order.push('same'); });
  const two = p.upgrade('/b.jpg', async () => new Blob(['y']), async () => { order.push('two'); });
  const bad = p.upgrade('/gone.jpg', async () => { throw new Error('404'); }, async () => { order.push('never'); });
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(order, []);
  p.open();
  await Promise.all([one, same, two, bad]);
  assert.deepEqual([...order].sort(), ['one', 'same', 'two']);
  assert.equal(tries, 2);   // one retry, and one download for both textures of the file
  assert.deepEqual(p.stats, { previews: 1, originals: 3, failed: 1 });
  assert.equal(await p.preview('/a/x.png'), null);

  assert.equal(await new BootPreviews(Promise.reject(new Error('offline'))).preview('/a/x.png'), null);
  assert.equal(await new BootPreviews(new Promise(() => {}), undefined, 5).preview('/a/x.png'), null);
});
