// transferEngine.test.ts — Plajah Files copy/move between places (PC, servers, Drive) over fake adapters.
// Run with: npx tsx --test tests/transferEngine.test.ts

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  chooseRoute,
  isInside,
  removeEntries,
  runTransfer,
  uniqueName,
  type SourceAdapter,
} from '../services/files/transferEngine';
import type { UnifiedEntry } from '../services/files/unifiedVfs';

/** In-memory file tree: path → { dir } | { data }. Paths use "/" and start at "/". */
class MemFs {
  nodes = new Map<string, { dir: true } | { data: string }>([['/', { dir: true }]]);
  constructor(files: Record<string, string> = {}, dirs: string[] = []) {
    for (const d of dirs) this.mkdirp(d);
    for (const [p, data] of Object.entries(files)) { this.mkdirp(p.slice(0, p.lastIndexOf('/')) || '/'); this.nodes.set(p, { data }); }
  }
  mkdirp(p: string) {
    let acc = '';
    for (const part of p.split('/').filter(Boolean)) { acc += `/${part}`; if (!this.nodes.has(acc)) this.nodes.set(acc, { dir: true }); }
  }
  children(dir: string) {
    const base = dir === '/' ? '' : dir;
    return [...this.nodes.keys()].filter(k => k !== dir && k.startsWith(`${base}/`) && !k.slice(base.length + 1).includes('/'));
  }
  entry(p: string, kind: UnifiedEntry['kind']): UnifiedEntry {
    const n = this.nodes.get(p)!;
    const name = p.split('/').pop()!;
    return {
      id: `${kind}:${p}`, name, path: p, parentPath: p.slice(0, p.lastIndexOf('/')) || '/', kind,
      isDirectory: 'dir' in n, size: 'data' in n ? n.data.length : 0, lastModified: 0, mediaKind: 'OTHER',
    };
  }
  read(p: string) { const n = this.nodes.get(p); return n && 'data' in n ? n.data : undefined; }
  removeTree(p: string) { for (const k of [...this.nodes.keys()]) if (k === p || k.startsWith(`${p}/`)) this.nodes.delete(k); }
}

const join = (a: string, b: string) => `${a === '/' ? '' : a}/${b}`;

/** A server-like adapter (no disk): staged through "disk" (a shared map standing in for the temp folder). */
function serverAdapter(fs: MemFs, placeId: string, disk: Map<string, string>, calls: string[] = []): SourceAdapter {
  return {
    placeId, label: placeId, onDisk: false,
    async list(dir) { return fs.children(dir).map(p => fs.entry(p, 'connector')); },
    async mkdir(parent, name) { const p = join(parent, name); fs.mkdirp(p); calls.push(`mkdir ${p}`); return p; },
    async remove(e) { fs.removeTree(e.path); calls.push(`rm ${e.path}`); },
    async rename(e, n) { const d = fs.read(e.path)!; fs.removeTree(e.path); fs.nodes.set(join(e.parentPath, n), { data: d }); },
    childPath: join,
    async moveWithin(e, dstParent, newName) {
      calls.push(`mv ${e.path} -> ${join(dstParent, newName)}`);
      for (const k of [...fs.nodes.keys()]) {
        if (k === e.path || k.startsWith(`${e.path}/`)) {
          const n = fs.nodes.get(k)!; fs.nodes.delete(k);
          fs.nodes.set(join(dstParent, newName) + k.slice(e.path.length), n);
        }
      }
    },
    async toLocalFile(e, wanted) { const lp = wanted || `C:\\tmp\\${e.name}`; disk.set(lp, fs.read(e.path)!); calls.push(`get ${e.path} -> ${lp}`); return { localPath: lp, temp: true }; },
    async fromLocalFile(lp, parent, name) { fs.nodes.set(join(parent, name), { data: disk.get(lp)! }); calls.push(`put ${lp} -> ${join(parent, name)}`); },
    async cleanupTemp(lp) { disk.delete(lp); calls.push(`clean ${lp}`); },
  };
}

/** Drive-like: blob only, ids are paths here for simplicity. */
function blobAdapter(fs: MemFs, placeId: string): SourceAdapter {
  return {
    placeId, label: placeId, onDisk: false,
    async list(dir) { return fs.children(dir || '/').map(p => fs.entry(p, 'drive')); },
    async mkdir(parent, name) { const p = join(parent || '/', name); fs.mkdirp(p); return p; },
    async remove(e) { fs.removeTree(e.path); },
    async rename() { /* unused */ },
    childPath: () => '',
    async toBlob(e) { return new Blob([fs.read(e.path)!]); },
    async fromBlob(b, parent, name) { fs.nodes.set(join(parent || '/', name), { data: await b.text() }); },
  };
}

describe('uniqueName', () => {
  test('adds (2), then (3), keeping the extension', () => {
    assert.equal(uniqueName('Clip.mp4', new Set(['clip.mp4'])), 'Clip (2).mp4');
    assert.equal(uniqueName('Clip.mp4', new Set(['clip.mp4', 'clip (2).mp4'])), 'Clip (3).mp4');
    assert.equal(uniqueName('Clip (2).mp4', new Set(['clip (2).mp4'])), 'Clip (3).mp4');
    assert.equal(uniqueName('README', new Set(['readme'])), 'README (2)');
    assert.equal(uniqueName('fresh.txt', new Set(['other.txt'])), 'fresh.txt');
  });
});

describe('isInside', () => {
  test('a folder is inside itself and its parents, not its siblings', () => {
    assert.equal(isInside('/a', '/a/b'), true);
    assert.equal(isInside('/a', '/a'), true);
    assert.equal(isInside('/a', '/ab'), false);
    assert.equal(isInside('C:\\Shows', 'c:/shows/ep1'), true);
  });
});

describe('chooseRoute', () => {
  const disk = new Map<string, string>();
  test('same server move renames; different servers go through disk; Drive goes through blobs', () => {
    const a = serverAdapter(new MemFs(), 'ftp1', disk);
    const b = serverAdapter(new MemFs(), 'ftp2', disk);
    const d = blobAdapter(new MemFs(), 'drive');
    assert.equal(chooseRoute(a, a, 'move'), 'moveWithin');
    assert.equal(chooseRoute(a, a, 'copy'), 'viaDisk');
    assert.equal(chooseRoute(a, b, 'move'), 'viaDisk');
    assert.equal(chooseRoute(d, d, 'copy'), 'viaBlob');
    assert.equal(chooseRoute(a, d, 'copy'), 'none'); // server has no blob side and Drive no disk side here
  });
  test('cloud to cloud prefers blobs even when both can also stage on disk', () => {
    const both = (id: string): SourceAdapter => ({ ...blobAdapter(new MemFs(), id), toLocalFile: async () => ({ localPath: 'x', temp: true }), fromLocalFile: async () => {} });
    assert.equal(chooseRoute(both('drive:u'), both('drive:o1'), 'copy'), 'viaBlob');
  });
});

describe('runTransfer', () => {
  test('copies a folder tree from one server to another through a temp folder, cleaning up', async () => {
    const disk = new Map<string, string>();
    const src = new MemFs({ '/shows/ep1/a.mpg': 'AAAA', '/shows/ep1/sub/b.txt': 'BB', '/shows/c.jpg': 'C' });
    const dst = new MemFs({}, ['/in']);
    const calls: string[] = [];
    const A = serverAdapter(src, 'ftp1', disk);
    const B = serverAdapter(dst, 'ftp2', disk, calls);
    const r = await runTransfer(A, B, [src.entry('/shows', 'connector')], '/in', {
      mode: 'copy', conflict: 'keepBoth', getTempDir: async () => 'C:\\stage',
    });
    assert.equal(r.filesDone, 3);
    assert.equal(r.filesTotal, 3);
    assert.equal(r.bytesTotal, 7);
    assert.equal(dst.read('/in/shows/ep1/a.mpg'), 'AAAA');
    assert.equal(dst.read('/in/shows/ep1/sub/b.txt'), 'BB');
    assert.equal(dst.read('/in/shows/c.jpg'), 'C');
    assert.equal(disk.size, 0, 'staging files removed');
    assert.ok(src.read('/shows/c.jpg'), 'copy leaves the source');
  });

  test('move between servers deletes the source only after each file arrived', async () => {
    const disk = new Map<string, string>();
    const src = new MemFs({ '/d/x.txt': 'X', '/d/y.txt': 'Y' });
    const dst = new MemFs({}, ['/t']);
    const r = await runTransfer(serverAdapter(src, 's1', disk), serverAdapter(dst, 's2', disk), [src.entry('/d', 'connector')], '/t', {
      mode: 'move', conflict: 'keepBoth', getTempDir: async () => 'C:\\stage',
    });
    assert.equal(r.failed.length, 0);
    assert.equal(dst.read('/t/d/x.txt'), 'X');
    assert.equal(src.nodes.has('/d'), false, 'source folder removed once empty');
  });

  test('same-server move is a rename, nothing is copied', async () => {
    const disk = new Map<string, string>();
    const fs = new MemFs({ '/a/clip.mxf': 'MXF' }, ['/b']);
    const calls: string[] = [];
    const S = serverAdapter(fs, 'ftp', disk, calls);
    await runTransfer(S, S, [fs.entry('/a/clip.mxf', 'connector')], '/b', { mode: 'move', conflict: 'keepBoth' });
    assert.deepEqual(calls, ['mv /a/clip.mxf -> /b/clip.mxf']);
    assert.equal(fs.read('/b/clip.mxf'), 'MXF');
  });

  test('conflicts: keep both renames, skip leaves it, replace overwrites', async () => {
    for (const [policy, expectName, expectOld] of [
      ['keepBoth', '/t/f (2).txt', 'old'],
      ['skip', null, 'old'],
      ['replace', null, 'new'],
    ] as const) {
      const disk = new Map<string, string>();
      const src = new MemFs({ '/f.txt': 'new' });
      const dst = new MemFs({ '/t/f.txt': 'old' });
      const r = await runTransfer(serverAdapter(src, 'a', disk), serverAdapter(dst, 'b', disk), [src.entry('/f.txt', 'connector')], '/t', {
        mode: 'copy', conflict: policy, getTempDir: async () => 'C:\\stage',
      });
      assert.equal(dst.read('/t/f.txt'), expectOld, policy);
      if (expectName) assert.equal(dst.read(expectName), 'new', policy);
      if (policy === 'skip') assert.equal(r.skipped, 1);
    }
  });

  test('resume: finished files are skipped, a broken partial is sent again, missing ones are sent', async () => {
    const disk = new Map<string, string>();
    const src = new MemFs({ '/show/done.mpg': 'DONEDONE', '/show/partial.mpg': 'PARTIAL!', '/show/todo.mpg': 'TODO' });
    // A dropped connection left one file complete, one cut short, one never started.
    const dst = new MemFs({ '/t/show/done.mpg': 'DONEDONE', '/t/show/partial.mpg': 'PAR' });
    const calls: string[] = [];
    const r = await runTransfer(serverAdapter(src, 'a', disk), serverAdapter(dst, 'b', disk, calls), [src.entry('/show', 'connector')], '/t', {
      mode: 'copy', conflict: 'resume', getTempDir: async () => 'C:\\stage',
    });
    assert.equal(r.failed.length, 0);
    assert.equal(r.skipped, 1, 'the complete file is not sent again');
    assert.equal(r.filesDone, 2);
    assert.equal(dst.read('/t/show/partial.mpg'), 'PARTIAL!');
    assert.equal(dst.read('/t/show/todo.mpg'), 'TODO');
    assert.equal(dst.nodes.has('/t/show/partial (2).mpg'), false, 'no duplicate copies');
    assert.ok(!calls.some(c => c.includes('done.mpg')), 'done.mpg untouched');
  });

  test('a folder dropped onto a same-named folder merges', async () => {
    const disk = new Map<string, string>();
    const src = new MemFs({ '/Photos/new.jpg': 'N' });
    const dst = new MemFs({ '/t/Photos/old.jpg': 'O' });
    await runTransfer(serverAdapter(src, 'a', disk), serverAdapter(dst, 'b', disk), [src.entry('/Photos', 'connector')], '/t', {
      mode: 'copy', conflict: 'keepBoth', getTempDir: async () => 'C:\\stage',
    });
    assert.equal(dst.read('/t/Photos/old.jpg'), 'O');
    assert.equal(dst.read('/t/Photos/new.jpg'), 'N');
    assert.equal(dst.nodes.has('/t/Photos (2)'), false);
  });

  test('refuses to put a folder inside itself', async () => {
    const disk = new Map<string, string>();
    const fs = new MemFs({ '/a/x.txt': '1' }, ['/a/inner']);
    const S = serverAdapter(fs, 'ftp', disk);
    await assert.rejects(runTransfer(S, S, [fs.entry('/a', 'connector')], '/a/inner', { mode: 'copy', conflict: 'keepBoth' }), /inside itself/);
  });

  test('Drive to Drive (blob route) copies files and reports bytes', async () => {
    const src = new MemFs({ '/x/one.wav': '12345' });
    const dst = new MemFs({}, ['/y']);
    const seen: number[] = [];
    const r = await runTransfer(blobAdapter(src, 'drive:u'), blobAdapter(dst, 'drive:o1'), [src.entry('/x', 'drive')], '/y', {
      mode: 'copy', conflict: 'keepBoth', onProgress: p => seen.push(p.bytesDone),
    });
    assert.equal(dst.read('/y/x/one.wav'), '12345');
    assert.equal(r.bytesDone, 5);
    assert.ok(seen.length > 1);
  });

  test('cancel stops before the next file', async () => {
    const disk = new Map<string, string>();
    const src = new MemFs({ '/1.txt': 'a', '/2.txt': 'b', '/3.txt': 'c' });
    const dst = new MemFs({}, ['/t']);
    let stop = false;
    const r = await runTransfer(serverAdapter(src, 'a', disk), serverAdapter(dst, 'b', disk),
      ['/1.txt', '/2.txt', '/3.txt'].map(p => src.entry(p, 'connector')), '/t', {
        mode: 'copy', conflict: 'keepBoth', getTempDir: async () => 'C:\\stage', isCancelled: () => stop,
        onProgress: p => { if (p.filesDone === 1) stop = true; },
      });
    assert.equal(r.cancelled, true);
    assert.equal(r.filesDone, 1);
  });
});

describe('parallel files', () => {
  test('runs several files at once, keeps names stable and bytes exact', async () => {
    const disk = new Map<string, string>();
    const files: Record<string, string> = {};
    for (let i = 1; i <= 9; i++) files[`/in/clip${i}.mov`] = 'x'.repeat(i * 10);
    const src = new MemFs(files);
    const dst = new MemFs({ '/out/clip1.mov': 'old' });
    const A = serverAdapter(src, 'a', disk);
    const B = serverAdapter(dst, 'b', disk);
    let live = 0;
    let peak = 0;
    const slowPut = B.fromLocalFile!.bind(B);
    B.fromLocalFile = async (lp, parent, name, onBytes) => {
      live++; peak = Math.max(peak, live);
      onBytes?.(5);
      await new Promise(r => setTimeout(r, 15));
      await slowPut(lp, parent, name);
      live--;
    };
    const r = await runTransfer(A, B, src.children('/in').map(p => src.entry(p, 'connector')), '/out', {
      mode: 'copy', conflict: 'keepBoth', getTempDir: async () => 'C:\stage', parallelFiles: 4,
    });
    assert.equal(r.filesDone, 9);
    assert.equal(peak, 4);
    assert.equal(r.bytesDone, r.bytesTotal);
    assert.equal(dst.read('/out/clip1.mov'), 'old');
    assert.equal(dst.read('/out/clip1 (2).mov'), 'x'.repeat(10));
    assert.equal(dst.read('/out/clip9.mov'), 'x'.repeat(90));
  });
});

describe('Drive multipart with a disk part sender', () => {
  test('sends every byte range once, in parallel, and completes with ordered ETags', async () => {
    const { runSignedUpload } = await import('../services/drive/client');
    const size = 10 * 64 + 7;
    const ranges: Array<[number, number]> = [];
    let completed: Array<{ partNumber: number; etag: string }> | undefined;
    let inFlight = 0;
    let peak = 0;
    const out = await runSignedUpload(
      { mode: 'multipart', partSize: 64, parts: 11 },
      { size },
      {
        signParts: async nums => nums.map(n => ({ partNumber: n, url: `https://b2.test/p${n}` })),
        complete: async parts => { completed = parts; return 'done'; },
        abort: async () => {},
      },
      () => {},
      new AbortController().signal,
      async (url, start, end, _h, onBytes) => {
        inFlight++; peak = Math.max(peak, inFlight);
        ranges.push([start, end]);
        await new Promise(r => setTimeout(r, 5));
        onBytes(end - start);
        inFlight--;
        return `"etag-${url.split('p').pop()}"`;
      },
      6,
    );
    assert.equal(out, 'done');
    assert.equal(peak, 6);
    const covered = ranges.sort((a, b) => a[0] - b[0]);
    assert.equal(covered[0][0], 0);
    assert.equal(covered[covered.length - 1][1], size);
    for (let i = 1; i < covered.length; i++) assert.equal(covered[i][0], covered[i - 1][1]);
    assert.deepEqual(completed!.map(p => p.partNumber), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });
});

describe('removeEntries', () => {
  test('reports failures without stopping the rest', async () => {
    const disk = new Map<string, string>();
    const fs = new MemFs({ '/a.txt': '1', '/b.txt': '2' });
    const S = serverAdapter(fs, 's', disk);
    const orig = S.remove.bind(S);
    S.remove = async e => { if (e.name === 'a.txt') throw new Error('550 Permission denied'); return orig(e); };
    const failed = await removeEntries(S, [fs.entry('/a.txt', 'connector'), fs.entry('/b.txt', 'connector')], false);
    assert.deepEqual(failed, [{ name: 'a.txt', error: '550 Permission denied' }]);
    assert.equal(fs.nodes.has('/b.txt'), false);
  });
});

/** This PC: files are their own local paths (the MemFs path doubles as the disk path). */
function pcAdapter(fs: MemFs): SourceAdapter {
  return {
    placeId: 'pc', label: 'pc', onDisk: true,
    async list(dir) { return fs.children(dir).map(p => fs.entry(p, 'local')); },
    async mkdir(parent, name) { const p = join(parent, name); fs.mkdirp(p); return p; },
    async remove(e) { fs.removeTree(e.path); },
    async rename() { /* unused */ },
    childPath: join,
    async toLocalFile(e) { return { localPath: e.path, temp: false }; },
    async fromLocalFile() { throw new Error('unused'); },
  };
}

/** An FTP-like server that can resume (APPE up, REST down); the PC side is `pc`. */
function ftpAdapter(fs: MemFs, pc: MemFs, calls: string[] = [], opts: { loseFinalReply?: boolean } = {}): SourceAdapter {
  return {
    placeId: 'ftp', label: 'ftp', onDisk: false, resumableUpload: true, resumableDownload: true,
    async list(dir) { return fs.children(dir).map(p => fs.entry(p, 'connector')); },
    async mkdir(parent, name) { const p = join(parent, name); fs.mkdirp(p); return p; },
    async remove(e) { fs.removeTree(e.path); calls.push(`rm ${e.path}`); },
    async rename() { /* unused */ },
    childPath: join,
    async toLocalFile(e, wanted, onBytes, resumeFrom) {
      const data = fs.read(e.path)!;
      const from = resumeFrom || 0;
      const have = from ? pc.read(wanted!)! : '';
      pc.nodes.set(wanted!, { data: have + data.slice(from) });
      onBytes?.(data.length);
      calls.push(`get ${e.path} from ${from}`);
      return { localPath: wanted!, temp: true, placed: true };
    },
    async fromLocalFile(lp, parent, name, onBytes, _size, resumeFrom) {
      const data = pc.read(lp)!;
      const from = resumeFrom || 0;
      const p = join(parent, name);
      const have = from ? fs.read(p)! : '';
      fs.nodes.set(p, { data: have + data.slice(from) });
      onBytes?.(data.length);
      calls.push(`put ${p} from ${from}`);
      if (opts.loseFinalReply) throw new Error('The underlying connection was closed: An unexpected error occurred on a receive.');
    },
  };
}

describe('FTP resume and lost final replies', () => {
  test('upload: a half-sent file carries on from its last byte instead of starting over', async () => {
    const pc = new MemFs({ '/C/show.mxf': '0123456789' });
    const srv = new MemFs({ '/up/show.mxf': '0123' });
    const calls: string[] = [];
    const r = await runTransfer(pcAdapter(pc), ftpAdapter(srv, pc, calls), [pc.entry('/C/show.mxf', 'local')], '/up', { mode: 'copy', conflict: 'resume' });
    assert.equal(r.failed.length, 0);
    assert.equal(srv.read('/up/show.mxf'), '0123456789');
    assert.deepEqual(calls, ['put /up/show.mxf from 4'], 'not deleted, appended from byte 4');
  });

  test('download: a partial local file carries on from its last byte', async () => {
    const pc = new MemFs({ '/C/dl/show.mxf': 'abc' });
    const srv = new MemFs({ '/show.mxf': 'abcdefgh' });
    const calls: string[] = [];
    const r = await runTransfer(ftpAdapter(srv, pc, calls), pcAdapter(pc), [srv.entry('/show.mxf', 'connector')], '/C/dl', { mode: 'copy', conflict: 'resume' });
    assert.equal(r.failed.length, 0);
    assert.equal(pc.read('/C/dl/show.mxf'), 'abcdefgh');
    assert.deepEqual(calls, ['get /show.mxf from 3']);
  });

  test('a file whose bytes all landed but whose final reply was lost counts as sent (no resend loop)', async () => {
    const pc = new MemFs({ '/C/big.mov': 'BIGFILEBYTES' });
    const srv = new MemFs({}, ['/up']);
    const calls: string[] = [];
    const r = await runTransfer(pcAdapter(pc), ftpAdapter(srv, pc, calls, { loseFinalReply: true }), [pc.entry('/C/big.mov', 'local')], '/up', { mode: 'copy', conflict: 'keepBoth' });
    assert.equal(r.failed.length, 0, 'not reported as a dropped connection');
    assert.equal(r.filesDone, 1);
    assert.equal(srv.read('/up/big.mov'), 'BIGFILEBYTES');
    // A resume pass afterwards leaves it alone.
    const again = await runTransfer(pcAdapter(pc), ftpAdapter(srv, pc, calls), [pc.entry('/C/big.mov', 'local')], '/up', { mode: 'copy', conflict: 'resume' });
    assert.equal(again.skipped, 1);
    assert.ok(!calls.some(c => c.startsWith('rm')), 'never deleted');
  });

  test('a cut-off upload that did not land whole is still reported as failed', async () => {
    const pc = new MemFs({ '/C/a.bin': 'ABCDEFGH' });
    const srv = new MemFs({}, ['/up']);
    const dst = ftpAdapter(srv, pc);
    dst.fromLocalFile = async (_lp, parent, name) => { srv.nodes.set(join(parent, name), { data: 'ABC' }); throw new Error('Connection reset'); };
    const r = await runTransfer(pcAdapter(pc), dst, [pc.entry('/C/a.bin', 'local')], '/up', { mode: 'copy', conflict: 'keepBoth', arrivalCheckDelaysMs: [0, 5], arrivalStalledMs: 20 });
    assert.equal(r.failed.length, 1);
    assert.equal(r.failed[0].error, 'Connection reset');
  });

  test('a finished upload that the server only shows a moment later is not sent again', async () => {
    // Servers that store uploads under a hidden temp name rename it after the final reply — which got lost.
    const pc = new MemFs({ '/C/big.mov': 'BIGFILEBYTES' });
    const srv = new MemFs({}, ['/up']);
    const dst = ftpAdapter(srv, pc);
    let sends = 0;
    dst.fromLocalFile = async (_lp, parent, name) => {
      sends++;
      setTimeout(() => srv.nodes.set(join(parent, name), { data: 'BIGFILEBYTES' }), 15);
      throw new Error('The operation has timed out');
    };
    const r = await runTransfer(pcAdapter(pc), dst, [pc.entry('/C/big.mov', 'local')], '/up', { mode: 'copy', conflict: 'keepBoth', arrivalCheckDelaysMs: [0, 10, 10, 10] });
    assert.equal(r.failed.length, 0, 'counted as sent once it appeared');
    assert.equal(r.filesDone, 1);
    assert.equal(sends, 1);
  });

  test('a file still growing on the server is waited for, not given up on', async () => {
    const pc = new MemFs({ '/C/big.mov': 'BIGFILEBYTES' });
    const srv = new MemFs({}, ['/up']);
    const dst = ftpAdapter(srv, pc);
    dst.fromLocalFile = async (_lp, parent, name) => {
      const p = join(parent, name);
      srv.nodes.set(p, { data: 'BIG' });
      setTimeout(() => srv.nodes.set(p, { data: 'BIGFILE' }), 5);
      setTimeout(() => srv.nodes.set(p, { data: 'BIGFILEBYTES' }), 15);
      throw new Error('Connection closed');
    };
    const r = await runTransfer(pcAdapter(pc), dst, [pc.entry('/C/big.mov', 'local')], '/up', { mode: 'copy', conflict: 'keepBoth', arrivalCheckDelaysMs: [0, 10, 10, 10] });
    assert.equal(r.failed.length, 0);
  });

  test('a retry never erases a finished upload the server lists with no size (0)', async () => {
    const pc = new MemFs({ '/C/big.mov': 'BIGFILEBYTES' });
    const srv = new MemFs({ '/up/big.mov': 'BIGFILEBYTES' });
    const calls: string[] = [];
    const dst = ftpAdapter(srv, pc, calls);
    const realList = dst.list.bind(dst);
    dst.list = async (dir) => (await realList(dir)).map(x => ({ ...x, size: 0 })); // listing can't read sizes
    const r = await runTransfer(pcAdapter(pc), dst, [pc.entry('/C/big.mov', 'local')], '/up', { mode: 'copy', conflict: 'resume' });
    assert.equal(r.failed.length, 0);
    assert.ok(!calls.some(c => c.startsWith('rm')), 'the file already there was not deleted');
    assert.equal(srv.read('/up/big.mov'), 'BIGFILEBYTES', 'the finished file is untouched');
  });

  test('a retry never erases a server file that is bigger than the one being sent', async () => {
    const pc = new MemFs({ '/C/a.bin': 'ABC' });
    const srv = new MemFs({ '/up/a.bin': 'ABCDEFGH' });
    const calls: string[] = [];
    const r = await runTransfer(pcAdapter(pc), ftpAdapter(srv, pc, calls), [pc.entry('/C/a.bin', 'local')], '/up', { mode: 'copy', conflict: 'resume' });
    assert.equal(r.failed.length, 0);
    assert.ok(!calls.some(c => c.startsWith('rm')));
    assert.equal(srv.read('/up/a.bin'), 'ABCDEFGH');
  });

  test('a listing that briefly shows a short size is waited out, not given up on after two looks', async () => {
    const pc = new MemFs({ '/C/big.mov': 'BIGFILEBYTES' });
    const srv = new MemFs({}, ['/up']);
    const dst = ftpAdapter(srv, pc);
    let sends = 0;
    dst.fromLocalFile = async (_lp, parent, name) => {
      sends++;
      const p = join(parent, name);
      srv.nodes.set(p, { data: 'BIG' }); // server still flushing: two looks show the same short size
      setTimeout(() => srv.nodes.set(p, { data: 'BIGFILEBYTES' }), 15);
      throw new Error('Connection closed');
    };
    const r = await runTransfer(pcAdapter(pc), dst, [pc.entry('/C/big.mov', 'local')], '/up', { mode: 'copy', conflict: 'keepBoth', arrivalCheckDelaysMs: [0, 10], arrivalStalledMs: 1000 });
    assert.equal(r.failed.length, 0);
    assert.equal(sends, 1);
  });

  test('a server that takes far longer than expected to confirm is still not treated as failed', async () => {
    // The file keeps growing slowly long after the old fixed ~1 minute window (scaled down here).
    const pc = new MemFs({ '/C/big.mov': 'BIGFILEBYTES' });
    const srv = new MemFs({}, ['/up']);
    const dst = ftpAdapter(srv, pc);
    let sends = 0;
    dst.fromLocalFile = async (_lp, parent, name) => {
      sends++;
      const p = join(parent, name);
      const full = 'BIGFILEBYTES';
      for (let n = 1; n <= full.length; n++) setTimeout(() => srv.nodes.set(p, { data: full.slice(0, n) }), n * 12);
      throw new Error('The operation has timed out');
    };
    const r = await runTransfer(pcAdapter(pc), dst, [pc.entry('/C/big.mov', 'local')], '/up', { mode: 'copy', conflict: 'keepBoth', arrivalCheckDelaysMs: [0, 8], arrivalStalledMs: 40, arrivalNeverShowedMs: 40 });
    assert.equal(r.failed.length, 0, 'kept waiting while the file grew');
    assert.equal(sends, 1);
  });

  test('a file that never shows up is reported as failed once it has had its chance', async () => {
    const pc = new MemFs({ '/C/a.bin': 'ABCDEFGH' });
    const srv = new MemFs({}, ['/up']);
    const dst = ftpAdapter(srv, pc);
    dst.fromLocalFile = async () => { throw new Error('Connection reset'); };
    const r = await runTransfer(pcAdapter(pc), dst, [pc.entry('/C/a.bin', 'local')], '/up', { mode: 'copy', conflict: 'keepBoth', arrivalCheckDelaysMs: [0, 5], arrivalNeverShowedMs: 30 });
    assert.equal(r.failed.length, 1);
  });

  test('when the folder cannot be read after a drop, nothing is sent over a finished file', async () => {
    const pc = new MemFs({ '/C/big.mov': 'BIGFILEBYTES' });
    const srv = new MemFs({ '/up/big.mov': 'BIGFILEBYTES' });
    const calls: string[] = [];
    const dst = ftpAdapter(srv, pc, calls);
    dst.list = async () => { throw new Error('Connection reset'); };
    for (const conflict of ['resume', 'keepBoth', 'skip'] as const) {
      const r = await runTransfer(pcAdapter(pc), dst, [pc.entry('/C/big.mov', 'local')], '/up', {
        mode: 'move', conflict, listRetryDelaysMs: [0, 1], arrivalCheckDelaysMs: [0, 1], arrivalNeverShowedMs: 5,
      });
      assert.equal(r.filesDone, 0);
      assert.match(r.failed[0].error, /Connection reset/, 'keeps the cause, so the queue reconnects and tries again');
    }
    assert.deepEqual(calls, [], 'the server file was not touched');
    assert.equal(pc.read('/C/big.mov'), 'BIGFILEBYTES', 'a move keeps the original');
  });

  test('a listing that fails once is read again before sending', async () => {
    const pc = new MemFs({ '/C/big.mov': 'BIGFILEBYTES' });
    const srv = new MemFs({ '/up/big.mov': 'BIGFILEBYTES' });
    const calls: string[] = [];
    const dst = ftpAdapter(srv, pc, calls);
    const list = dst.list.bind(dst);
    let n = 0;
    dst.list = async d => { if (n++ === 0) throw new Error('Connection reset'); return list(d); };
    const r = await runTransfer(pcAdapter(pc), dst, [pc.entry('/C/big.mov', 'local')], '/up', { mode: 'copy', conflict: 'resume', listRetryDelaysMs: [0, 1] });
    assert.equal(r.skipped, 1);
    assert.deepEqual(calls, []);
  });

  test('a retry carries on with the name it was sending to, never an older file of the original name', async () => {
    const pc = new MemFs({ '/C/clip.mov': 'NEWCLIPBYTES' });
    const srv = new MemFs({ '/up/clip.mov': 'OLDER' });
    const dst = ftpAdapter(srv, pc);
    const send = dst.fromLocalFile!.bind(dst);
    dst.fromLocalFile = async (_lp, parent, name) => { srv.nodes.set(join(parent, name), { data: 'NEWC' }); throw new Error('Connection reset'); };
    const ledger: Record<string, string> = {};
    const base = { mode: 'copy' as const, ledger, firstPolicy: 'keepBoth' as const, arrivalCheckDelaysMs: [0, 1], arrivalStalledMs: 5 };
    const first = await runTransfer(pcAdapter(pc), dst, [pc.entry('/C/clip.mov', 'local')], '/up', { ...base, conflict: 'keepBoth' });
    assert.equal(first.failed.length, 1);
    dst.fromLocalFile = send;
    await runTransfer(pcAdapter(pc), dst, [pc.entry('/C/clip.mov', 'local')], '/up', { ...base, conflict: 'resume' });
    assert.equal(srv.read('/up/clip.mov'), 'OLDER');
    assert.equal(srv.read('/up/clip (2).mov'), 'NEWCLIPBYTES');
    assert.equal(srv.read('/up/clip (3).mov'), undefined);
  });

  test('a retry of a file that never started leaves a shorter file of that name alone', async () => {
    const pc = new MemFs({ '/C/clip.mov': 'NEWCLIPBYTES' });
    const srv = new MemFs({ '/up/clip.mov': 'OLDER' });
    await runTransfer(pcAdapter(pc), ftpAdapter(srv, pc), [pc.entry('/C/clip.mov', 'local')], '/up', { mode: 'copy', conflict: 'resume', ledger: {}, firstPolicy: 'keepBoth' });
    assert.equal(srv.read('/up/clip.mov'), 'OLDER');
    assert.equal(srv.read('/up/clip (2).mov'), 'NEWCLIPBYTES');
  });
});
