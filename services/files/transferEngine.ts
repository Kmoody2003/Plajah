// services/files/transferEngine.ts — Copy / move between any two Plajah Files places.
//
// A "place" is anything a pane can show: a folder on this PC, an FTP / FTPES / SFTP / WebDAV / SMB location,
// or Plajah Drive (yours or an org's). Each place is reached through a SourceAdapter; this module only plans
// and runs transfers over adapters, so it is pure and unit-tested (tests/transferEngine.test.ts).
//
// Routes, best first:
//   1. same place, move           → adapter.moveWithin (a server-side rename / Drive re-parent; nothing is copied)
//   2. both on this disk          → adapter.copyLocalInto (the OS copies whole folders natively)
//   3. source can land on disk     → src.toLocalFile → dst.fromLocalFile (FTP ↔ PC, FTP → another server via temp)
//   4. otherwise                   → src.toBlob → dst.fromBlob (browser-side: Drive ↔ WebDAV on the web, etc.)
// Folders are walked recursively for routes 3–4: the folder is made on the far side, then its files go across.

import type { UnifiedEntry } from './unifiedVfs';

/**
 * 'resume' = pick up an interrupted transfer: a file already at the destination with the same size is
 * done (skipped). A shorter one is a broken partial: when both ends can resume (a server ⇄ this PC) the rest
 * is appended from where it stopped, otherwise it is sent again (replaced).
 */
export type ConflictPolicy = 'keepBoth' | 'replace' | 'skip' | 'resume';
export type TransferMode = 'copy' | 'move';

export interface LocalFileHandle {
  /** Absolute path on this PC. */
  localPath: string;
  /** True when it is a staging copy the engine should clean up after use. */
  temp: boolean;
  /** True when the adapter already wrote it straight to `wantedPath` (no second hop needed). */
  placed?: boolean;
}

export interface SourceAdapter {
  /** Same id = same place (same server login, same Drive scope, this PC). */
  readonly placeId: string;
  readonly label: string;
  /** 'disk' adapters hold real paths on this PC. */
  readonly onDisk: boolean;
  list(dirPath: string): Promise<UnifiedEntry[]>;
  /** Make `name` inside `parentPath`; returns the new folder's path (or id, for Drive). */
  mkdir(parentPath: string, name: string): Promise<string>;
  remove(entry: UnifiedEntry): Promise<void>;
  rename(entry: UnifiedEntry, newName: string): Promise<void>;
  /** Where a child named `name` of `parentPath` would live (paths); Drive returns '' (ids come from mkdir). */
  childPath(parentPath: string, name: string): string;

  moveWithin?(entry: UnifiedEntry, dstParent: string, newName: string): Promise<void>;
  /** Disk → same disk: copy/move these entries (files or whole folders) into dstDir. */
  copyLocalInto?(entries: UnifiedEntry[], dstDir: string, mode: TransferMode): Promise<void>;
  /**
   * Put this file on disk; `wantedPath` is the final spot when the destination is this PC.
   * `resumeFrom` > 0 = `wantedPath` already holds that many bytes: fetch only the rest and append.
   */
  toLocalFile?(entry: UnifiedEntry, wantedPath?: string, onBytes?: (moved: number) => void, resumeFrom?: number): Promise<LocalFileHandle>;
  /**
   * `size` is the file's size when the engine knows it (saves a lookup before a Drive upload).
   * `resumeFrom` > 0 = the far side already holds that many bytes of this file: send only the rest.
   */
  fromLocalFile?(localPath: string, dstParent: string, name: string, onBytes?: (sent: number) => void, size?: number, resumeFrom?: number): Promise<void>;
  /** toLocalFile honours `resumeFrom` (an FTP download can start mid-file). */
  readonly resumableDownload?: boolean;
  /** fromLocalFile honours `resumeFrom` (an FTP upload can append to a partial file). */
  readonly resumableUpload?: boolean;
  toBlob?(entry: UnifiedEntry): Promise<Blob>;
  fromBlob?(blob: Blob, dstParent: string, name: string, onBytes?: (sent: number) => void): Promise<void>;
  /** Remove a staging file made by toLocalFile. */
  cleanupTemp?(localPath: string): Promise<void>;
}

export interface TransferItem {
  entry: UnifiedEntry;
  /** Destination folder (path or Drive folder id). */
  dstParent: string;
  name: string;
}

export interface TransferProgress {
  filesDone: number;
  filesTotal: number;
  bytesDone: number;
  bytesTotal: number;
  current?: string;
  skipped: number;
  failed: Array<{ name: string; error: string }>;
}

export interface TransferOptions {
  mode: TransferMode;
  conflict: ConflictPolicy;
  onProgress?: (p: TransferProgress) => void;
  /** Checked between files; return true to stop. */
  isCancelled?: () => boolean;
  /** Needed for disk staging when neither side is this PC (server → server, server → Drive). */
  getTempDir?: () => Promise<string>;
  /** Files sent at once (default 1). Many small files over FTP / to Drive go far faster with 3–4. */
  parallelFiles?: number;
  /**
   * Waits between "did it arrive after all?" checks when a send errors out. Servers often finish a big
   * upload (rename from a hidden temp name, flush to disk) seconds after the connection broke.
   */
  arrivalCheckDelaysMs?: number[];
  /** There at the wrong size and unchanged this long = really cut off (default 1 minute). */
  arrivalStalledMs?: number;
  /** Not showing up at all (or size unknown) this long = it isn't coming (default 10 minutes). */
  arrivalNeverShowedMs?: number;
  /** Waits before reading a destination folder again when listing it fails (default 1.5 s, then 4 s). */
  listRetryDelaysMs?: number[];
  /**
   * The names this job has started writing, by destination folder + source path. Pass the same object to every
   * attempt of a job: with it, a 'resume' only continues or replaces files the job itself started, and a file
   * that merely shares the name is settled by `firstPolicy` instead.
   */
  ledger?: Record<string, string>;
  /** The conflict choice the job was started with (default 'keepBoth'); used by 'resume' with a ledger. */
  firstPolicy?: Exclude<ConflictPolicy, 'resume'>;
}

/** Quick looks first, then every 10 s (the last wait repeats) for as long as the file is still changing. */
const DEFAULT_ARRIVAL_CHECK_DELAYS_MS = [0, 2000, 3000, 5000, 10_000];
const DEFAULT_ARRIVAL_STALLED_MS = 60_000;
const DEFAULT_ARRIVAL_NEVER_SHOWED_MS = 10 * 60_000;
const DEFAULT_LIST_RETRY_DELAYS_MS = [1500, 4000];

export interface TransferResult extends TransferProgress {
  cancelled: boolean;
}

/** "Clip.mp4" → "Clip (2).mp4", skipping names already taken. */
export function uniqueName(name: string, taken: Set<string>): string {
  const lower = (s: string) => s.toLowerCase();
  if (!taken.has(lower(name))) return name;
  const dot = name.lastIndexOf('.');
  const hasExt = dot > 0 && dot < name.length - 1;
  const stem = hasExt ? name.slice(0, dot) : name;
  const ext = hasExt ? name.slice(dot) : '';
  const m = stem.match(/^(.*) \((\d+)\)$/);
  const base = m ? m[1] : stem;
  let n = m ? Number(m[2]) + 1 : 2;
  while (taken.has(lower(`${base} (${n})${ext}`))) n++;
  return `${base} (${n})${ext}`;
}

function samePath(a: string, b: string): boolean {
  const n = (p: string) => p.replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase();
  return n(a) === n(b);
}

/** True when `dst` is `src` itself or inside it (a folder can't be copied into itself). */
export function isInside(srcPath: string, dstPath: string): boolean {
  const norm = (p: string) => p.replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase();
  const s = norm(srcPath);
  const d = norm(dstPath);
  return d === s || d.startsWith(`${s}/`);
}

/** Pick the route for one file between two adapters (exported for tests and the UI's "how" hint). */
export function chooseRoute(
  src: SourceAdapter,
  dst: SourceAdapter,
  mode: TransferMode,
): 'moveWithin' | 'localCopy' | 'viaDisk' | 'viaBlob' | 'none' {
  if (mode === 'move' && src.placeId === dst.placeId && src.moveWithin) return 'moveWithin';
  if (src.onDisk && dst.onDisk && src.copyLocalInto) return 'localCopy';
  // Cloud ↔ cloud (Drive → org Drive): straight through, no detour via a temp folder on this PC.
  if (!src.onDisk && !dst.onDisk && src.toBlob && dst.fromBlob) return 'viaBlob';
  if (src.toLocalFile && dst.fromLocalFile) return 'viaDisk';
  if (src.toBlob && dst.fromBlob) return 'viaBlob';
  return 'none';
}

/** Total files and bytes under the selection (folders walked), for the progress bar. */
export async function measure(src: SourceAdapter, entries: UnifiedEntry[], isCancelled?: () => boolean) {
  let files = 0;
  let bytes = 0;
  const walk = async (list: UnifiedEntry[]) => {
    for (const e of list) {
      if (isCancelled?.()) return;
      if (e.isDirectory) await walk(await src.list(e.path));
      else { files++; bytes += e.size || 0; }
    }
  };
  await walk(entries);
  return { files, bytes };
}

export async function runTransfer(
  src: SourceAdapter,
  dst: SourceAdapter,
  entries: UnifiedEntry[],
  dstDir: string,
  opts: TransferOptions,
): Promise<TransferResult> {
  const progress: TransferProgress = { filesDone: 0, filesTotal: 0, bytesDone: 0, bytesTotal: 0, skipped: 0, failed: [] };
  const report = () => opts.onProgress?.({ ...progress, failed: [...progress.failed] });
  const cancelled = () => Boolean(opts.isCancelled?.());

  for (const e of entries) {
    if (src.placeId === dst.placeId && e.isDirectory && isInside(e.path, dstDir)) {
      throw new Error(`Can't put “${e.name}” inside itself.`);
    }
  }

  const route = chooseRoute(src, dst, opts.mode);
  if (route === 'none') throw new Error(`Plajah can't move files from ${src.label} to ${dst.label} on this device yet.`);

  // Names already in each destination folder, read once per folder.
  const takenCache = new Map<string, Set<string>>();
  const existingCache = new Map<string, Map<string, UnifiedEntry>>();
  const loadDst = async (dir: string) => {
    if (!existingCache.has(dir)) {
      // An unreadable folder is NOT an empty one: treating it as empty after a dropped connection sent files
      // from byte 0 over finished ones. (Folders this transfer makes are cached as empty and never listed.)
      let list: UnifiedEntry[] | undefined;
      const waits = opts.listRetryDelaysMs ?? DEFAULT_LIST_RETRY_DELAYS_MS;
      for (let i = 0; !list; i++) {
        try {
          list = await dst.list(dir);
        } catch (err: any) {
          if (opts.conflict === 'replace') { list = []; break; } // overwriting is what was asked for
          if (i >= waits.length || cancelled()) {
            throw new Error(`Nothing was sent, because the destination folder could not be read: ${err?.message || err}`);
          }
          await new Promise(r => setTimeout(r, waits[i]));
        }
      }
      existingCache.set(dir, new Map(list.map(x => [x.name.toLowerCase(), x])));
      takenCache.set(dir, new Set(list.map(x => x.name.toLowerCase())));
    }
    return { existing: existingCache.get(dir)!, taken: takenCache.get(dir)! };
  };

  /** Settle the destination name for one item; null = skip it. */
  const resolveName = async (dir: string, name: string, isDir: boolean, size?: number, canAppend = false, ownName?: string): Promise<{ name: string; replace?: UnifiedEntry; merge?: UnifiedEntry; resumeFrom?: number } | null> => {
    const { existing, taken } = await loadDst(dir);
    // A retry goes back to the name this job was writing ("Clip (2).mp4"), not the original one.
    if (ownName) name = ownName;
    const clash = existing.get(name.toLowerCase());
    if (!clash) { taken.add(name.toLowerCase()); return { name }; }
    // Folder onto folder of the same name: merge contents (what every file manager does).
    if (isDir && clash.isDirectory) return { name, merge: clash };
    // Same size = it already made it across.
    if (opts.conflict === 'resume' && !isDir && !clash.isDirectory && size && (clash.size || 0) === size) return null;
    // Resuming, but this job never wrote that file: it is someone's own file, so the first choice applies.
    const policy = opts.conflict === 'resume' && opts.ledger && !ownName ? opts.firstPolicy ?? 'keepBoth' : opts.conflict;
    if (policy === 'skip') return null;
    if (policy === 'resume') {
      // A shorter partial: carry on from its last byte when both ends can.
      if (canAppend && !isDir && !clash.isDirectory && size && clash.size && clash.size > 0 && clash.size < size) {
        return { name, resumeFrom: clash.size };
      }
      // A clearly shorter partial that can't be appended to: send it again over the top.
      if (!isDir && !clash.isDirectory && size && clash.size && clash.size > 0 && clash.size < size) {
        return { name, replace: clash };
      }
      // Size unknown (listing says 0), bigger, or file vs folder: a resume must NEVER erase what is
      // already there — that wiped finished uploads when a listing reported the size wrong. Keep both.
      const fresh = uniqueName(name, taken);
      taken.add(fresh.toLowerCase());
      return { name: fresh };
    }
    if (policy === 'replace') return { name, replace: clash };
    const fresh = uniqueName(name, taken);
    taken.add(fresh.toLowerCase());
    return { name: fresh };
  };

  // ── Route 1 / 2: whole selection in one go ──
  if (route === 'moveWithin' || route === 'localCopy') {
    const m = await measure(src, entries, cancelled).catch(() => ({ files: entries.length, bytes: 0 }));
    progress.filesTotal = m.files;
    progress.bytesTotal = m.bytes;
    report();
    const plain: UnifiedEntry[] = [];
    for (const e of entries) {
      if (cancelled()) break;
      // The OS copy already keeps both on a clash ("name (2).ext"), so keep-both needs no renaming here.
      if (route === 'localCopy' && opts.conflict === 'keepBoth') { plain.push(e); continue; }
      const settled = await resolveName(dstDir, e.name, e.isDirectory, e.size);
      if (!settled) { progress.skipped++; continue; }
      try {
        if (settled.replace) await dst.remove(settled.replace);
        if (route === 'moveWithin' && !settled.merge) {
          progress.current = e.name; report();
          await src.moveWithin!(e, dstDir, settled.name);
        } else if (!settled.merge) {
          plain.push(e);
          continue;
        } else {
          // Folder onto a same-named folder (replace / skip): merge, deciding file by file.
          await runTransfer(src, dst, await src.list(e.path), settled.merge.path, opts).then(r => {
            progress.failed.push(...r.failed); progress.skipped += r.skipped;
          });
          if (opts.mode === 'move') await src.remove(e).catch(() => {});
        }
        progress.filesDone += e.isDirectory ? 0 : 1;
        progress.bytesDone += e.isDirectory ? 0 : e.size || 0;
      } catch (err: any) {
        progress.failed.push({ name: e.name, error: err?.message || String(err) });
      }
      report();
    }
    if (plain.length && !cancelled()) {
      progress.current = plain.length === 1 ? plain[0].name : `${plain.length} items`;
      report();
      try {
        await src.copyLocalInto!(plain, dstDir, opts.mode);
        progress.filesDone = progress.filesTotal - progress.skipped - progress.failed.length;
        progress.bytesDone = progress.bytesTotal;
      } catch (err: any) {
        progress.failed.push({ name: progress.current || 'files', error: err?.message || String(err) });
      }
    }
    progress.current = undefined;
    report();
    return { ...progress, cancelled: cancelled() };
  }

  // ── Route 3 / 4: walk folders, file by file ──
  const m = await measure(src, entries, cancelled);
  progress.filesTotal = m.files;
  progress.bytesTotal = m.bytes;
  report();

  let tempDir: string | null = null;
  const ensureTemp = async () => {
    if (!tempDir) {
      if (!opts.getTempDir) throw new Error('No staging folder available for this transfer.');
      tempDir = await opts.getTempDir();
    }
    return tempDir;
  };

  // Bytes: finished files + whatever each in-flight file has moved so far (several run at once).
  let settledBytes = 0;
  const inflight = new Map<UnifiedEntry, number>();
  const syncBytes = () => {
    let sum = settledBytes;
    for (const v of inflight.values()) sum += v;
    progress.bytesDone = Math.min(sum, Math.max(progress.bytesTotal, sum));
    report();
  };

  // Resuming mid-file works for one hop between this PC and a server that supports it (FTP, SFTP, NAS, WebDAV).
  const canAppend = route === 'viaDisk' && (
    (src.onDisk && !dst.onDisk && Boolean(dst.resumableUpload))
    || (!src.onDisk && dst.onDisk && Boolean(src.resumableDownload)));

  /**
   * Did the file arrive after all? Servers often drop the final "transfer complete" reply on big files
   * (an idle control connection gets cut while the data is still flowing) even though every byte landed.
   * The file often shows up (or reaches full size) only a little later: many servers store uploads under a
   * hidden temp name and rename it once done, are still flushing to disk, or scan it first — and a slow
   * confirmation is not a failure. So keep looking for as long as the file is still changing, and call it
   * failed only when it is clearly cut short (there, wrong size, unchanged for a minute) or never shows up.
   */
  const arrivedWhole = async (dir: string, name: string, size: number): Promise<boolean> => {
    if (!size) return false;
    const delays = opts.arrivalCheckDelaysMs ?? DEFAULT_ARRIVAL_CHECK_DELAYS_MS;
    const stalledMs = opts.arrivalStalledMs ?? DEFAULT_ARRIVAL_STALLED_MS;
    const neverShowedMs = opts.arrivalNeverShowedMs ?? DEFAULT_ARRIVAL_NEVER_SHOWED_MS;
    const started = Date.now();
    let lastSeen: number | undefined | null = null; // null = not looked yet
    let lastChange = started;
    let sameLooks = 0;
    for (let i = 0; ; i++) {
      const wait = delays[Math.min(i, delays.length - 1)] || 0;
      if (wait > 0) await new Promise(r => setTimeout(r, wait));
      if (cancelled()) return false;
      let seen: number | undefined;
      try {
        const there = (await dst.list(dir)).find(x => !x.isDirectory && x.name.toLowerCase() === name.toLowerCase());
        seen = there ? there.size || 0 : undefined;
      } catch {
        seen = undefined; // the server is busy or the link is still down: keep looking
      }
      if (seen === size) return true;
      if (seen !== lastSeen) {
        // Growing (or just appearing) = the server is still working on it: keep waiting, however long.
        lastSeen = seen;
        lastChange = Date.now();
        sameLooks = 0;
        continue;
      }
      sameLooks++;
      const still = Date.now() - lastChange;
      // A real size that stays wrong = cut off. Missing, or a listing's 0 (size unknown) = wait longer.
      if (seen !== undefined && seen > 0 && sameLooks >= 2 && still >= stalledMs) return false;
      if ((seen === undefined || seen === 0) && still >= neverShowedMs) return false;
    }
  };

  const sendFile = async (e: UnifiedEntry, dir: string): Promise<boolean> => {
    const size = e.size || 0;
    const ledgerKey = `${dir}\n${e.path}`;
    const settled = await resolveName(dir, e.name, false, size, canAppend, opts.ledger?.[ledgerKey]);
    if (!settled) { progress.skipped++; settledBytes += size; syncBytes(); return false; }
    progress.current = e.name;
    const resumeFrom = settled.resumeFrom || 0;
    inflight.set(e, resumeFrom);
    // A file staged through this PC crosses the wire twice; each hop counts for half of its size.
    // A resumed hop already holds `resumeFrom` bytes; never let a progress report move the bar backwards.
    const hop = (share: number, offset: number) => (n: number) => {
      inflight.set(e, Math.max(offset + Math.min(n, size || n) * share, resumeFrom));
      syncBytes();
    };
    try {
      let clear = true;
      if (settled.replace) await dst.remove(settled.replace).catch(() => { clear = false; });
      // From here the file under this name is ours. (Old one still there = not ours: a retry must not append to it.)
      if (clear && opts.ledger) opts.ledger[ledgerKey] = settled.name;
      if (route === 'viaDisk') {
        // Disk destination: land the file straight in its final spot. Otherwise stage it in a temp folder.
        const finalSpot = dst.onDisk ? dst.childPath(dir, settled.name) : undefined;
        const twoHops = !src.onDisk && !dst.onDisk;
        const wanted = finalSpot ?? (src.onDisk ? undefined : `${await ensureTemp()}\\${settled.name}`);
        const staged = await src.toLocalFile!(e, wanted, src.onDisk ? undefined : hop(twoHops ? 0.5 : 1, 0), !src.onDisk && resumeFrom ? resumeFrom : undefined);
        const placed = Boolean(staged.placed) || (finalSpot !== undefined && samePath(staged.localPath, finalSpot));
        try {
          if (!placed) await dst.fromLocalFile!(staged.localPath, dir, settled.name, hop(twoHops ? 0.5 : 1, twoHops ? size / 2 : 0), size || undefined, src.onDisk && resumeFrom ? resumeFrom : undefined);
        } finally {
          if (staged.temp && !placed) await src.cleanupTemp?.(staged.localPath).catch(() => {});
        }
      } else {
        const blob = await src.toBlob!(e);
        await dst.fromBlob!(blob, dir, settled.name, hop(1, 0));
      }
      progress.filesDone++;
      return true;
    } catch (err: any) {
      // Every byte made it but the server's last word got lost: count it, don't send it again.
      if (!cancelled() && await arrivedWhole(dir, settled.name, size)) {
        progress.filesDone++;
        return true;
      }
      progress.failed.push({ name: e.name, error: err?.message || String(err) });
      return false;
    } finally {
      inflight.delete(e);
      settledBytes += size;
      syncBytes();
    }
  };

  const sendOneFile = async (e: UnifiedEntry, dir: string): Promise<boolean> => {
    const ok = await sendFile(e, dir);
    if (ok && opts.mode === 'move') await src.remove(e).catch(err => progress.failed.push({ name: e.name, error: `copied, but not removed: ${err?.message || err}` }));
    return ok;
  };

  /**
   * Send a folder's worth of items: files several at a time (opts.parallelFiles), sub-folders one after another.
   * Returns true when everything arrived (so a move may delete the source).
   */
  const sendList = async (items: UnifiedEntry[], dir: string): Promise<boolean> => {
    const files = items.filter(x => !x.isDirectory);
    const folders = items.filter(x => x.isDirectory);
    let all = true;
    const width = Math.max(1, Math.min(opts.parallelFiles || 1, files.length));
    let next = 0;
    // Settle names up front, in order, so "keep both" numbering is the same however the uploads finish.
    try {
      await loadDst(dir);
    } catch (err: any) {
      progress.failed.push(...items.map(x => ({ name: x.name, error: err?.message || String(err) })));
      report();
      return false;
    }
    const lane = async () => {
      while (next < files.length && !cancelled()) {
        const f = files[next++];
        if (!(await sendOneFile(f, dir))) all = false;
      }
    };
    await Promise.all(Array.from({ length: width }, lane));
    if (cancelled()) return false;
    for (const f of folders) {
      if (cancelled()) return false;
      if (!(await sendFolder(f, dir))) all = false;
    }
    return all;
  };

  const sendFolder = async (e: UnifiedEntry, dir: string): Promise<boolean> => {
    const settled = await resolveName(dir, e.name, true);
    if (!settled) { progress.skipped++; return false; }
    let childDir: string;
    try {
      childDir = settled.merge ? settled.merge.path : await dst.mkdir(dir, settled.name);
    } catch (err: any) {
      progress.failed.push({ name: e.name, error: err?.message || String(err) });
      return false;
    }
    // A folder we just made is empty: skip listing it. A merged folder is listed on first use.
    if (!settled.merge) {
      existingCache.set(childDir, new Map());
      takenCache.set(childDir, new Set());
    }
    const all = await sendList(await src.list(e.path), childDir);
    if (all && opts.mode === 'move') await src.remove(e).catch(() => {});
    return all;
  };

  await sendList(entries, dstDir);
  progress.current = undefined;
  report();
  return { ...progress, cancelled: cancelled() };
}

/** Delete a selection; folders on servers that refuse non-empty RMD are emptied first. */
export async function removeEntries(adapter: SourceAdapter, entries: UnifiedEntry[], recursiveEmpty: boolean) {
  const failed: Array<{ name: string; error: string }> = [];
  const del = async (e: UnifiedEntry): Promise<void> => {
    if (e.isDirectory && recursiveEmpty) {
      for (const c of await adapter.list(e.path)) await del(c);
    }
    await adapter.remove(e);
  };
  for (const e of entries) {
    try { await del(e); } catch (err: any) { failed.push({ name: e.name, error: err?.message || String(err) }); }
  }
  return failed;
}
