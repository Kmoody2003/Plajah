// The asset library on disk, beside the jobs that fill it (the admin's machine). One folder per asset, one per
// version, and an index.json. Files are copied in, so the library keeps working when the job's output is rebuilt.
// Removing an asset moves it to `_trash` (nothing is deleted outright).

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { checkNewAsset, latest, searchAssets, slug, withVersion, type Asset, type AssetKind } from './schema';

export interface LibraryStore {
  root: string;
  list(q?: Parameters<typeof searchAssets>[1]): Asset[];
  get(id: string): Asset | undefined;
  /** Add a new asset, or a new version of one with the same kind and name. */
  addFile(x: { kind: AssetKind; name: string; file: string; source: Asset['source']; tags?: string[]; score?: number; jobId?: string; note?: string; firstParty?: boolean }): { ok: true; asset: Asset } | { ok: false; errors: string[] };
  /** Absolute path of a version's file (latest when n is omitted). */
  filePath(id: string, n?: number): string | undefined;
  remove(id: string): boolean;
}

export function defaultLibraryRoot(e: Record<string, string | undefined> = process.env): string {
  return e.STUDIO_LIBRARY_ROOT || 'D:\\Plajah Studio\\library';
}

export function createLibraryStore(root = defaultLibraryRoot(), now: () => number = Date.now): LibraryStore {
  const indexFile = path.join(root, 'index.json');
  const read = (): Asset[] => { try { return JSON.parse(fs.readFileSync(indexFile, 'utf8')); } catch { return []; } };
  const write = (all: Asset[]) => {
    fs.mkdirSync(root, { recursive: true });
    const tmp = `${indexFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(all, null, 1));
    fs.renameSync(tmp, indexFile);
  };
  const dirOf = (a: Asset, n: number) => path.join(root, a.id, `v${n}`);

  return {
    root,
    list: q => searchAssets(read(), q),
    get: id => read().find(a => a.id === id),
    addFile(x) {
      const errors = checkNewAsset({ kind: x.kind, name: x.name, file: x.file });
      if (!fs.existsSync(x.file)) errors.push(`The file isn't there: ${x.file}`);
      if (errors.length) return { ok: false, errors };
      const all = read();
      const t = now();
      let a = all.find(y => y.kind === x.kind && y.name.toLowerCase() === x.name.trim().toLowerCase());
      if (!a) {
        a = { id: `${slug(x.name)}-${randomUUID().slice(0, 6)}`, kind: x.kind, name: x.name.trim(), source: x.source, tags: (x.tags ?? []).map(s => s.toLowerCase()), versions: [], createdAt: t, updatedAt: t, firstParty: x.firstParty };
        all.push(a);
      }
      const file = path.basename(x.file);
      const next = withVersion(a, { file, bytes: fs.statSync(x.file).size, at: t, score: x.score, jobId: x.jobId, note: x.note });
      next.source = { ...a.source, ...x.source };
      fs.mkdirSync(dirOf(next, latest(next)!.n), { recursive: true });
      fs.copyFileSync(x.file, path.join(dirOf(next, latest(next)!.n), file));
      all[all.indexOf(a)] = next;
      write(all);
      return { ok: true, asset: next };
    },
    filePath(id, n) {
      const a = read().find(y => y.id === id);
      const v = a && (n === undefined ? latest(a) : a.versions.find(x => x.n === n));
      return a && v ? path.join(dirOf(a, v.n), v.file) : undefined;
    },
    remove(id) {
      const all = read();
      const a = all.find(y => y.id === id);
      if (!a) return false;
      const trash = path.join(root, '_trash');
      fs.mkdirSync(trash, { recursive: true });
      if (fs.existsSync(path.join(root, a.id))) fs.renameSync(path.join(root, a.id), path.join(trash, `${a.id}-${now()}`));
      write(all.filter(y => y.id !== id));
      return true;
    },
  };
}
