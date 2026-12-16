// Pulse 8.3 — Safe Localhost-Only Audio Folder Scanner & Opaque-Token Registry (Node only).
//
// Never accepts raw paths in stream GET requests: `registerFolder(dirPath)` validates the directory
// once, assigns opaque hex IDs to supported audio files only, and `resolveStreamFile(token, id)`
// serves ONLY registered files strictly inside that scanned directory.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  isSupportedAudioFilename,
  normalizedDuplicateStem,
  parseTrackTitleFromFilename,
} from './fileDeck';

export const DEFAULT_LOCAL_PULSE_DECK_DIR =
  process.env.PULSE_DECK_DIR || 'D:\\plajah game assets deign from promtps\\racer\\Music apex elohim';

const MIME_BY_EXT: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.opus': 'audio/opus',
  '.webm': 'audio/webm',
};

export interface ScannedLocalTrack {
  id: string;
  title: string;
  filename: string;
  sizeBytes: number;
  mimeType: string;
  folderName: string;
  url: string;
}

export interface LocalFolderScanResult {
  token: string;
  folderName: string;
  folderPath: string;
  tracks: ScannedLocalTrack[];
  skippedDuplicates: number;
}

interface RegisteredEntry {
  absPath: string;
  sizeBytes: number;
  mimeType: string;
  filename: string;
}

interface RegisteredFolder {
  rootDir: string;
  createdAt: number;
  files: Map<string, RegisteredEntry>;
}

const MAX_REGISTERED_FOLDERS = 16;

export function isLoopbackAddress(addr: string | undefined | null): boolean {
  if (!addr) return false;
  const s = String(addr).trim().toLowerCase();
  return s === '127.0.0.1' || s === '::1' || s === '::ffff:127.0.0.1' || s === 'localhost';
}

export function mimeTypeForAudioFile(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

export class LocalDeckRegistry {
  private readonly folders = new Map<string, RegisteredFolder>();
  private readonly streamPrefix: string;

  constructor(streamPrefix = '/api/pulse/deck/stream') {
    this.streamPrefix = streamPrefix.replace(/\/+$/, '');
  }

  registerFolder(
    folderPath: string,
    opts: { dedupeBySizeAndStem?: boolean } = { dedupeBySizeAndStem: true },
  ): LocalFolderScanResult {
    const raw = String(folderPath || '').trim();
    if (!raw || raw.includes('\0')) {
      throw new Error('Folder path is required.');
    }
    const resolved = path.resolve(raw);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(resolved);
    } catch {
      throw new Error(`Folder not found: ${resolved}`);
    }
    if (!stat.isDirectory()) {
      throw new Error(`Not a directory: ${resolved}`);
    }

    const entries = fs.readdirSync(resolved, { withFileTypes: true });
    const audioFiles = entries
      .filter((e) => e.isFile() && isSupportedAudioFilename(e.name))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

    const token = crypto.randomBytes(12).toString('hex');
    const folderName = path.basename(resolved) || resolved;
    const files = new Map<string, RegisteredEntry>();
    const tracks: ScannedLocalTrack[] = [];
    const seenSizeStem = new Set<string>();
    let skippedDuplicates = 0;

    for (const entry of audioFiles) {
      const absPath = path.resolve(resolved, entry.name);
      // Containment check: file must stay directly inside `resolved`.
      if (path.dirname(absPath) !== resolved) continue;
      let fileStat: fs.Stats;
      try {
        fileStat = fs.statSync(absPath);
      } catch {
        continue;
      }
      if (!fileStat.isFile() || fileStat.size <= 0) continue;

      if (opts.dedupeBySizeAndStem !== false) {
        const sig = `${fileStat.size}:${normalizedDuplicateStem(entry.name)}`;
        if (seenSizeStem.has(sig)) {
          skippedDuplicates++;
          continue;
        }
        seenSizeStem.add(sig);
      }

      const id = crypto.createHash('sha1').update(`${resolved}\0${entry.name}`).digest('hex').slice(0, 16);
      const mimeType = mimeTypeForAudioFile(entry.name);
      files.set(id, {
        absPath,
        sizeBytes: fileStat.size,
        mimeType,
        filename: entry.name,
      });
      tracks.push({
        id,
        title: parseTrackTitleFromFilename(entry.name),
        filename: entry.name,
        sizeBytes: fileStat.size,
        mimeType,
        folderName,
        url: `${this.streamPrefix}/${token}/${id}`,
      });
    }

    this.folders.set(token, { rootDir: resolved, createdAt: Date.now(), files });
    while (this.folders.size > MAX_REGISTERED_FOLDERS) {
      const oldest = this.folders.keys().next().value;
      if (!oldest) break;
      this.folders.delete(oldest);
    }

    return { token, folderName, folderPath: resolved, tracks, skippedDuplicates };
  }

  resolveStreamFile(token: string, id: string): RegisteredEntry | null {
    if (!/^[a-f0-9]{16,32}$/i.test(token) || !/^[a-f0-9]{12,32}$/i.test(id)) return null;
    const folder = this.folders.get(token);
    if (!folder) return null;
    const item = folder.files.get(id);
    if (!item) return null;
    if (path.dirname(item.absPath) !== folder.rootDir) return null;
    if (!fs.existsSync(item.absPath)) return null;
    return item;
  }
}

/** Parse a single HTTP `Range: bytes=start-end` header against `totalSize`. */
export function parseByteRange(
  rangeHeader: string | undefined,
  totalSize: number,
): { start: number; end: number } | 'unsatisfiable' | null {
  if (!rangeHeader || !rangeHeader.startsWith('bytes=')) return null;
  const spec = rangeHeader.slice(6).split(',')[0].trim();
  const dash = spec.indexOf('-');
  if (dash < 0) return 'unsatisfiable';
  const a = spec.slice(0, dash).trim();
  const b = spec.slice(dash + 1).trim();

  if (a === '' && b === '') return 'unsatisfiable';
  let start: number;
  let end: number;
  if (a === '') {
    const suffix = Number(b);
    if (!Number.isInteger(suffix) || suffix <= 0) return 'unsatisfiable';
    start = Math.max(0, totalSize - suffix);
    end = totalSize - 1;
  } else {
    start = Number(a);
    end = b === '' ? totalSize - 1 : Number(b);
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= totalSize || end < start) {
      return 'unsatisfiable';
    }
    end = Math.min(end, totalSize - 1);
  }
  return { start, end };
}
