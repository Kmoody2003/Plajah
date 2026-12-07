// services/files/fileSources.ts — The places a Plajah Files pane can show, as transfer-engine adapters.
//
//   local      a folder on this PC (Windows app) or phone (Android app)
//   connector  FTP / FTPES / FTPS / SFTP / WebDAV / SMB location (native connector in the Windows app;
//              WebDAV also browses from the web)
//   drive      Plajah Drive — yours or an org's
//
// Also resolves how a file previews from where it lives: local files stream from disk, server files stream
// through the Windows app's localmedia.plajah/__remote proxy (no download), Drive files from a signed URL.

import type { DriveApi, DriveItem, PartSender } from '../drive/client';
import {
  classifyMediaKind,
  guessMimeType,
  joinUnifiedPath,
  type ConnectedLocationMeta,
  type StageMediaItem,
  type StorageRoot,
  type UnifiedEntry,
} from './unifiedVfs';
import {
  copyWindowsEntries,
  createWindowsFolder,
  deleteWindowsEntries,
  getWindowsTransferTempDir,
  cancelWindowsTransfer,
  downloadUrlToWindowsLocal,
  invokeWindowsConnectorOp,
  listWindowsDirectory,
  newTransferProgressId,
  onWindowsTransferProgress,
  uploadWindowsFileRange,
  moveWindowsEntries,
  registerWindowsConnectorStream,
  renameWindowsEntry,
  windowsEntryToUnified,
} from './windowsExplorerBridge';
import {
  copyAndroidEntries,
  createAndroidFolder,
  deleteAndroidEntries,
  isAndroidFilesAvailable,
  listAndroidDirectory,
  moveAndroidEntries,
  renameAndroidEntry,
} from './androidFilesBridge';
import { readStageItemAsFile } from './nativeFileBridges';
import { listWebDavBrowser, resolveConnectorSecret } from '../storageConnectors/connectorRegistry';
import { isWindowsApp } from '../windowsBridgeService';
import type { SourceAdapter } from './transferEngine';

export type PaneSource =
  | { kind: 'local'; root: StorageRoot; path: string }
  | { kind: 'connector'; location: ConnectedLocationMeta; path: string }
  | { kind: 'drive'; org?: string; orgName?: string; folderId: string | null; trail: Array<{ id: string | null; name: string }> };

export function sourceLabel(s: PaneSource): string {
  if (s.kind === 'local') return s.root.label;
  if (s.kind === 'connector') return s.location.name;
  return s.orgName ? `${s.orgName} Drive` : 'My Plajah Drive';
}

/** The folder a pane is showing, in the form its adapter takes (path, or Drive folder id; '' = Drive root). */
export function sourceDir(s: PaneSource): string {
  if (s.kind === 'drive') return s.folderId || '';
  return s.path;
}

export function sameSourceFolder(a: PaneSource, b: PaneSource): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'local' && b.kind === 'local') return a.path.toLowerCase() === b.path.toLowerCase();
  if (a.kind === 'connector' && b.kind === 'connector') return a.location.id === b.location.id && a.path === b.path;
  if (a.kind === 'drive' && b.kind === 'drive') return (a.org || '') === (b.org || '') && a.folderId === b.folderId;
  return false;
}

const ensure = <T extends { success?: boolean; error?: string }>(r: T, what: string): T => {
  if (r && r.success === false) throw new Error(r.error || `${what} failed`);
  return r;
};

const baseName = (p: string) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p;

/** Run a native transfer with live byte progress; the listener is removed when it settles. */
async function withNativeProgress<T>(onBytes: ((n: number) => void) | undefined, run: (progressId?: string) => Promise<T>): Promise<T> {
  if (!onBytes || !isWindowsApp()) return run(undefined);
  const id = newTransferProgressId();
  const off = onWindowsTransferProgress(id, done => onBytes(done));
  try {
    return await run(id);
  } finally {
    off();
  }
}

/**
 * Drive part sender for files on this PC: the Windows app reads each byte range from disk and PUTs it,
 * so a 50 GB file uploads in parallel parts without ever being loaded into the page.
 */
export function diskPartSender(localPath: string): PartSender {
  return (url, start, end, headers, onBytes, signal) => withNativeProgress(onBytes, async progressId => {
    const onAbort = () => { if (progressId) void cancelWindowsTransfer(progressId); };
    signal.addEventListener('abort', onAbort, { once: true });
    try {
      const r = await uploadWindowsFileRange(localPath, url, start, end - start, headers, progressId);
      if (r.cancelled || signal.aborted) throw new DOMException('Upload cancelled', 'AbortError');
      if (!r.success) throw new Error(r.error || `Upload failed (${r.status ?? 'network'})`);
      if (!r.etag) throw Object.assign(new Error('Storage didn’t confirm a part.'), { code: 'no_etag' });
      return r.etag;
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
  });
}

/** Upload a file on this PC to Drive the fast way when the app can, else through the page. */
export async function uploadLocalFileToDrive(
  api: DriveApi, scope: Parameters<DriveApi['upload']>[0], localPath: string, name: string,
  parentId: string | null, onBytes?: (n: number) => void, signal: AbortSignal = new AbortController().signal,
  knownSize?: number,
): Promise<DriveItem> {
  if (isWindowsApp() && api.uploadFromDisk) {
    const size = knownSize !== undefined && knownSize > 0 ? knownSize : await localFileSize(localPath);
    if (size !== null) {
      return api.uploadFromDisk(scope, { name, size, mime: guessMimeType(name) }, parentId, diskPartSender(localPath), n => onBytes?.(n), signal);
    }
  }
  const file = await readStageItemAsFile({
    name, fullPath: localPath, url: `https://localmedia.plajah/${encodeURIComponent(name)}?path=${encodeURIComponent(localPath)}`,
  });
  return api.upload(scope, file, parentId, n => onBytes?.(n), signal);
}

/** Size of a file on this PC, from a one-byte ranged read of the local media route (doesn't read the file). */
async function localFileSize(localPath: string): Promise<number | null> {
  try {
    const r = await fetch(`https://localmedia.plajah/f?path=${encodeURIComponent(localPath)}`, { headers: { Range: 'bytes=0-0' } });
    const cr = r.headers.get('Content-Range');
    const total = cr ? Number(cr.split('/')[1]) : Number(r.headers.get('Content-Length'));
    await r.body?.cancel().catch(() => {});
    return Number.isFinite(total) && total >= 0 ? total : null;
  } catch {
    return null;
  }
}

// ── Remote preview tokens (one per location per run) ──────────────────────────────────────────────

const streamTokens = new Map<string, Promise<{ token?: string; smbRoot?: string | null }>>();

async function streamTokenFor(loc: ConnectedLocationMeta) {
  const key = `${loc.id}|${loc.host}|${loc.port}|${loc.user}|${loc.protocol}`;
  let p = streamTokens.get(key);
  if (!p) {
    p = (async () => {
      const secret = await resolveConnectorSecret(loc.id);
      const r = await registerWindowsConnectorStream(loc, secret);
      if (!r.success) throw new Error(r.error || 'Could not open a stream to this location');
      return { token: r.token, smbRoot: r.smbRoot };
    })();
    streamTokens.set(key, p);
    p.catch(() => streamTokens.delete(key));
  }
  return p;
}

export function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i >= 0 ? name.slice(i + 1).toLowerCase() : '';
}

/**
 * How a server file previews without downloading it. Browser-native formats get a ranged stream URL;
 * MPEG-2 / MXF / AVI / WMA… also get a `remotePlayableUrl` the stage polls for a live HLS stream.
 */
export async function remotePreviewUrls(loc: ConnectedLocationMeta, remotePath: string, name: string): Promise<{
  url?: string;
  remotePlayableUrl?: string;
  smbPath?: string;
}> {
  if (!isWindowsApp()) return {};
  if (loc.protocol === 'sftp') return {};
  const { token, smbRoot } = await streamTokenFor(loc);
  if (!token) return {};
  const p = encodeURIComponent(remotePath);
  // Audio/video also get a live-HLS fallback: used at once for MPEG-2/MXF/AVI/WMA… and when a direct
  // stream fails to decode (HEVC .mov, AC-3 .mkv…). See usePlayableSource.
  const kind = classifyMediaKind(name);
  const remotePlayableUrl = kind === 'VIDEO' || kind === 'AUDIO'
    ? `https://localmedia.plajah/__remote_playable?t=${token}&p=${p}`
    : undefined;
  if (smbRoot) {
    // SMB is a UNC path: the ordinary local-file route streams it with full seeking.
    const unc = `${smbRoot}\\${remotePath.replace(/^\/+/, '').replace(/\//g, '\\')}`;
    return {
      url: `https://localmedia.plajah/${encodeURIComponent(name)}?path=${encodeURIComponent(unc)}`,
      remotePlayableUrl,
      smbPath: unc,
    };
  }
  return { url: `https://localmedia.plajah/__remote?t=${token}&p=${p}&n=${encodeURIComponent(name)}`, remotePlayableUrl };
}

/** Attach live preview URLs to server entries (cheap: one token per location, no network per file). */
export async function withRemotePreview(loc: ConnectedLocationMeta, entries: UnifiedEntry[]): Promise<UnifiedEntry[]> {
  if (!isWindowsApp() || loc.protocol === 'sftp') return entries;
  try {
    await streamTokenFor(loc);
  } catch {
    return entries;
  }
  return Promise.all(entries.map(async e => {
    if (e.isDirectory) return e;
    const urls = await remotePreviewUrls(loc, e.path, e.name);
    return {
      ...e,
      streamUrl: urls.url,
      downloadUrl: urls.url,
      remotePlayableUrl: urls.remotePlayableUrl,
      // Small images are worth a thumbnail straight off the server; video/doc thumbs would pull too much.
      thumbUrl: e.mediaKind === 'IMAGE' && e.size > 0 && e.size < 12 * 1024 * 1024 ? urls.url : undefined,
    } as UnifiedEntry;
  }));
}

// ── Listing ────────────────────────────────────────────────────────────────────────────────────────

function driveItemToEntry(it: DriveItem, src: Extract<PaneSource, { kind: 'drive' }>): UnifiedEntry {
  const isDir = it.kind === 'folder';
  const mime = it.mime || (isDir ? 'inode/directory' : guessMimeType(it.name));
  return {
    id: `drive:${src.org || 'u'}:${it.id}`,
    name: it.name,
    path: it.id,
    parentPath: it.parentId || '',
    kind: 'drive',
    isDirectory: isDir,
    size: it.size || 0,
    lastModified: it.updatedAt || it.createdAt || 0,
    createdAt: it.createdAt,
    mimeType: mime,
    extension: isDir ? '' : extOf(it.name),
    mediaKind: isDir ? 'OTHER' : classifyMediaKind(it.name, mime),
    driveItemId: it.id,
  };
}

// ── Adapters ───────────────────────────────────────────────────────────────────────────────────────

export interface AdapterContext {
  driveApi?: DriveApi;
}

export function createAdapter(src: PaneSource, ctx: AdapterContext): SourceAdapter {
  if (src.kind === 'local') return localAdapter(src.root);
  if (src.kind === 'connector') return connectorAdapter(src.location);
  if (!ctx.driveApi) throw new Error('Plajah Drive is not available here');
  return driveAdapter(src, ctx.driveApi);
}

function localAdapter(root: StorageRoot): SourceAdapter {
  const win = isWindowsApp();
  const android = !win && isAndroidFilesAvailable();
  return {
    placeId: 'local',
    label: win ? 'this PC' : android ? 'this phone' : 'this device',
    onDisk: win || android,
    async list(dir) {
      if (win) {
        const r = await listWindowsDirectory(dir);
        if (r.error && !r.entries.length) throw new Error(r.error);
        return r.entries;
      }
      if (android) return (await listAndroidDirectory(dir)).entries;
      throw new Error('Open the Plajah app on your PC or phone to browse its folders.');
    },
    async mkdir(parent, name) {
      if (win) {
        const r = ensure(await createWindowsFolder(parent, name), 'New folder');
        return r.path || joinUnifiedPath(parent, name);
      }
      ensure(await createAndroidFolder(parent, name) as any, 'New folder');
      return joinUnifiedPath(parent, name);
    },
    async remove(entry) {
      if (win) ensure(await deleteWindowsEntries([entry.path], true), 'Delete');
      else ensure(await deleteAndroidEntries([entry.path]) as any, 'Delete');
    },
    async rename(entry, newName) {
      if (win) ensure(await renameWindowsEntry(entry.path, newName), 'Rename');
      else ensure(await renameAndroidEntry(entry.path, newName) as any, 'Rename');
    },
    childPath: (parent, name) => joinUnifiedPath(parent, name),
    async moveWithin(entry, dstParent, newName) {
      if (win) {
        ensure(await moveWindowsEntries([entry.path], dstParent), 'Move');
        if (newName !== entry.name) {
          ensure(await renameWindowsEntry(joinUnifiedPath(dstParent, entry.name), newName), 'Rename');
        }
      } else {
        ensure(await moveAndroidEntries([entry.path], dstParent) as any, 'Move');
      }
    },
    async copyLocalInto(entries, dstDir, mode) {
      const paths = entries.map(e => e.path);
      if (win) ensure(mode === 'copy' ? await copyWindowsEntries(paths, dstDir) : await moveWindowsEntries(paths, dstDir), mode === 'copy' ? 'Copy' : 'Move');
      else ensure((mode === 'copy' ? await copyAndroidEntries(paths, dstDir) : await moveAndroidEntries(paths, dstDir)) as any, mode === 'copy' ? 'Copy' : 'Move');
    },
    async toLocalFile(entry) {
      return { localPath: entry.path, temp: false };
    },
    async fromLocalFile(localPath, dstParent, name) {
      // Only reached for a file staged elsewhere (e.g. Drive → PC already lands in place); copy + rename.
      ensure(await copyWindowsEntries([localPath], dstParent), 'Copy');
      if (baseName(localPath) !== name) await renameWindowsEntry(joinUnifiedPath(dstParent, baseName(localPath)), name);
    },
    async toBlob(entry) {
      return readStageItemAsFile({
        name: entry.name, fullPath: entry.path, url: entry.streamUrl || '', mimeType: entry.mimeType, size: entry.size,
      });
    },
    async cleanupTemp(localPath) {
      if (win) await deleteWindowsEntries([localPath], false);
    },
  };
}

function connectorAdapter(loc: ConnectedLocationMeta): SourceAdapter {
  const win = isWindowsApp();
  const op = async (
    name: Parameters<typeof invokeWindowsConnectorOp>[1],
    params: Parameters<typeof invokeWindowsConnectorOp>[2],
    onBytes?: (n: number) => void,
  ) => {
    if (!win) throw new Error(`${loc.protocol.toUpperCase()} changes run in the Plajah app for Windows.`);
    const secret = await resolveConnectorSecret(loc.id);
    return withNativeProgress(onBytes, async progressId =>
      ensure(await invokeWindowsConnectorOp(loc, name, { ...params, secret, progressId }), name));
  };
  const remoteJoin = (parent: string, name: string) => `${(parent || '/').replace(/\/+$/, '')}/${name}`;
  const isWebDav = loc.protocol === 'webdav' || loc.protocol === 'webdavs';
  // Every location type can carry on mid-file: FTP (REST / APPE), SFTP (reget / reput), NAS shares (seek),
  // WebDAV (Range down; append up when the server allows it, else a full send).
  const canResume = /^(ftp|sftp|smb|webdav)/i.test(String(loc.protocol || ''));

  return {
    placeId: `conn:${loc.id}`,
    label: loc.name,
    onDisk: false,
    async list(dir) {
      if (win) {
        const res = await op('list', { remotePath: dir });
        const mapped = (res.entries || []).map(r => ({
          ...windowsEntryToUnified(r, dir),
          kind: 'connector' as const,
          id: `conn:${loc.id}:${r.fullPath}`,
          path: r.fullPath,
          parentPath: dir,
          streamUrl: undefined,
          downloadUrl: undefined,
          thumbUrl: undefined,
        }));
        return withRemotePreview(loc, mapped);
      }
      if (isWebDav) return listWebDavBrowser(loc, dir, await resolveConnectorSecret(loc.id));
      throw new Error(`${loc.protocol.toUpperCase()} locations open in the Plajah app for Windows.`);
    },
    async mkdir(parent, name) {
      const p = remoteJoin(parent, name);
      await op('mkdir', { remotePath: p });
      return p;
    },
    async remove(entry) {
      // FTP servers refuse to remove a folder that still has files: empty it first.
      if (entry.isDirectory && loc.protocol !== 'smb' && !isWebDav) {
        const kids = (await op('list', { remotePath: entry.path })).entries || [];
        for (const k of kids) {
          await this.remove({ ...entry, name: k.name, path: k.fullPath, isDirectory: k.isDirectory });
        }
      }
      await op('delete', { remotePath: entry.path });
    },
    async rename(entry, newName) {
      await op('rename', { remotePath: entry.path, newName });
    },
    childPath: remoteJoin,
    async moveWithin(entry, dstParent, newName) {
      // A full path as the new name moves it between folders on the same server.
      await op('rename', { remotePath: entry.path, newName: remoteJoin(dstParent, newName) });
    },
    // An older Windows app ignores `offset` and sends the whole file, which is still correct, just slower.
    resumableDownload: canResume,
    resumableUpload: canResume,
    async toLocalFile(entry, wantedPath, onBytes, resumeFrom) {
      const offset = canResume && wantedPath && resumeFrom ? resumeFrom : undefined;
      const r = await op('download_to_local', { remotePath: entry.path, localPath: wantedPath, offset }, onBytes);
      return { localPath: r.localPath || wantedPath || '', temp: true };
    },
    async fromLocalFile(localPath, dstParent, name, onBytes, _size, resumeFrom) {
      const offset = canResume && resumeFrom ? resumeFrom : undefined;
      await op('upload_from_local', { localPath, remotePath: remoteJoin(dstParent, name), offset }, onBytes);
    },
    async toBlob(entry) {
      const urls = await remotePreviewUrls(loc, entry.path, entry.name);
      const url = urls.url || entry.streamUrl;
      if (!url) throw new Error('This server file can only be copied in the Plajah app for Windows.');
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Download failed (${res.status})`);
      return res.blob();
    },
    async cleanupTemp(localPath) {
      await deleteWindowsEntries([localPath], false).catch(() => {});
    },
  };
}

function driveAdapter(src: Extract<PaneSource, { kind: 'drive' }>, api: DriveApi): SourceAdapter {
  const org = src.org;
  const scope = org ? { kind: 'o' as const, orgId: org } : { kind: 'u' as const };
  return {
    placeId: `drive:${org || 'u'}`,
    label: sourceLabel(src),
    onDisk: false,
    async list(dir) {
      const r = await api.list(org, dir || null);
      return r.items.filter(i => !i.trashedAt).map(i => driveItemToEntry(i, src));
    },
    async mkdir(parent, name) {
      return (await api.createFolder(org, name, parent || null)).id;
    },
    async remove(entry) {
      // Drive deletes go to its Trash (30-day restore), never straight away.
      await api.trash(org, entry.path);
    },
    async rename(entry, newName) {
      await api.update(org, entry.path, { name: newName });
    },
    childPath: () => '',
    async moveWithin(entry, dstParent, newName) {
      await api.update(org, entry.path, newName !== entry.name ? { parentId: dstParent || null, name: newName } : { parentId: dstParent || null });
    },
    // Drive → PC/server: the Windows app downloads the signed URL straight to disk (no browser memory).
    ...(isWindowsApp()
      ? {
          async toLocalFile(entry: UnifiedEntry, wantedPath?: string, onBytes?: (n: number) => void) {
            const url = await api.downloadUrl(org, entry.path);
            const target = wantedPath || `${(await getWindowsTransferTempDir()).path}\\${entry.name}`;
            // Parallel ranged connections straight to disk, with live bytes.
            const r = await withNativeProgress(onBytes, id => downloadUrlToWindowsLocal(url, target, undefined, id));
            if (!r.success) throw new Error(r.error || 'Download failed');
            return { localPath: r.path || target, temp: !wantedPath };
          },
          async cleanupTemp(localPath: string) {
            await deleteWindowsEntries([localPath], false).catch(() => {});
          },
          async fromLocalFile(localPath: string, dstParent: string, name: string, onBytes?: (n: number) => void, size?: number) {
            // Parts read straight off the disk by the app, several in parallel — never loaded into the page.
            await uploadLocalFileToDrive(api, scope, localPath, name, dstParent || null, onBytes, undefined, size);
          },
        }
      : {}),
    async toBlob(entry) {
      const url = await api.downloadUrl(org, entry.path);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Download failed (${res.status})`);
      return res.blob();
    },
    async fromBlob(blob, dstParent, name, onBytes) {
      const file = blob instanceof File && blob.name === name ? blob : new File([blob], name, { type: blob.type || guessMimeType(name) });
      await api.upload(scope, file, dstParent || null, n => onBytes?.(n), new AbortController().signal);
    },
  };
}

/** Staging folder for server → server and server ↔ Drive copies (Windows app). */
export async function transferTempDir(): Promise<string> {
  const r = await getWindowsTransferTempDir();
  if (!r.success || !r.path) throw new Error(r.error || 'No staging folder');
  return r.path;
}

/** Everything the media stage needs to preview a file from wherever it lives. */
export async function previewItemFor(src: PaneSource, entry: UnifiedEntry, api?: DriveApi): Promise<StageMediaItem> {
  const base: StageMediaItem = {
    id: entry.id,
    name: entry.name,
    url: entry.streamUrl || entry.downloadUrl || '',
    thumbUrl: entry.thumbUrl,
    size: entry.size,
    lastModified: entry.lastModified,
    mimeType: entry.mimeType || guessMimeType(entry.name),
    mediaKind: entry.mediaKind,
    locationKind: entry.kind,
  };
  if (src.kind === 'local') {
    return { ...base, fullPath: entry.path, folderPath: entry.parentPath, isLocal: true };
  }
  if (src.kind === 'connector') {
    const urls = await remotePreviewUrls(src.location, entry.path, entry.name).catch(() => ({} as Awaited<ReturnType<typeof remotePreviewUrls>>));
    return {
      ...base,
      url: urls.url || base.url,
      remotePlayableUrl: urls.remotePlayableUrl,
      // SMB paths are real paths: the stage can read text and zip listings natively.
      fullPath: urls.smbPath,
      isLocal: false,
      remoteLabel: `${src.location.name} · ${entry.path}`,
    };
  }
  const url = api ? await api.downloadUrl(src.org, entry.path, true) : base.url;
  return { ...base, url, driveItemId: entry.path, isLocal: false, remoteLabel: `${sourceLabel(src)} · ${entry.name}` };
}
