// filesDrag — what is being dragged inside Plajah Files (single pane, dual pane, sidebar).
// DataTransfer only carries strings, so the entries ride here while the drag lasts.

import type { UnifiedEntry } from '../../services/files/unifiedVfs';
import type { PaneSource } from '../../services/files/fileSources';

export interface FilesDragPayload {
  pane: string;
  source: PaneSource;
  entries: UnifiedEntry[];
}

let current: FilesDragPayload | null = null;

export const FILES_DRAG_MIME = 'application/x-plajah-files';

export function startFilesDrag(ev: React.DragEvent, payload: FilesDragPayload) {
  current = payload;
  ev.dataTransfer.setData(FILES_DRAG_MIME, String(payload.entries.length));
  ev.dataTransfer.effectAllowed = 'copyMove';
}

export function peekFilesDrag(): FilesDragPayload | null {
  return current;
}

export function takeFilesDrag(): FilesDragPayload | null {
  const p = current;
  current = null;
  return p;
}

export function endFilesDrag() {
  current = null;
}

/**
 * Files dropped from Windows Explorer / the desktop. In the Windows app they come back as real paths
 * (whole folders included) so the transfer engine copies from disk; in a browser only the file contents
 * are available (folders can't be read that way).
 */
export async function readOsDrop(dt: DataTransfer): Promise<
  | { kind: 'paths'; entries: UnifiedEntry[]; folder: string }
  | { kind: 'files'; files: File[]; skippedFolders: number }
  | null
> {
  const files = Array.from(dt.files || []);
  if (!files.length) return null;
  const items = Array.from(dt.items || []);
  const dirNames = new Set(
    items.map(it => (it as any).webkitGetAsEntry?.()).filter((x: any) => x?.isDirectory).map((x: any) => x.name as string),
  );
  const { resolveDroppedFilePaths } = await import('../../services/files/windowsExplorerBridge');
  const { classifyMediaKind, guessMimeType, parentUnifiedPath } = await import('../../services/files/unifiedVfs');
  const paths = await resolveDroppedFilePaths(files);
  if (paths.length === files.length) {
    const entries: UnifiedEntry[] = paths.map((p, i) => ({
      id: `drop:${p}`,
      name: files[i].name,
      path: p,
      parentPath: parentUnifiedPath(p),
      kind: 'local',
      isDirectory: dirNames.has(files[i].name),
      size: files[i].size,
      lastModified: files[i].lastModified,
      mimeType: files[i].type || guessMimeType(files[i].name),
      mediaKind: classifyMediaKind(files[i].name, files[i].type),
      streamUrl: `https://localmedia.plajah/${encodeURIComponent(files[i].name)}?path=${encodeURIComponent(p)}`,
    }));
    return { kind: 'paths', entries, folder: parentUnifiedPath(paths[0]) };
  }
  const plain = files.filter(f => !dirNames.has(f.name));
  return { kind: 'files', files: plain, skippedFolders: files.length - plain.length };
}
