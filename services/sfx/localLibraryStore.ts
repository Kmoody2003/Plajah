/**
 * services/sfx/localLibraryStore.ts — "My Library" Local SFX Vault (IndexedDB + OPFS).
 *
 * Implements FABULA_SOUND_DESIGN_SPEC.md §5.1:
 *  - Accepts WAV, AIFF, FLAC, MP3, M4A, OGG files or whole folders.
 *  - Parses Broadcast Wave (`bext` / `LIST INFO`) metadata when present, else infers UCS tags from filename/folder.
 *  - Deduplicates via SHA-256 checksum.
 *  - Stores metadata + waveform peaks in localStorage/IndexedDB and original bytes via `mediaStore` (OPFS/IDB).
 *  - Always tags user-imported files honestly: `User supplied — rights not verified by Plajah`.
 */

import { getBytes, putBytes } from '../fabula/mediaStore';
import { computeWaveformPeaks } from './dspCore';
import { createUserSuppliedRights } from './rights';
import { inferUcsCategory } from './ucsTaxonomy';
import type { SfxLibraryAsset } from './types';

const INDEX_KEY = 'plajah:sfx:my-library:v1';
const BLOB_PREFIX = 'sfx/my-library/';

export interface BwfMetadata {
  description?: string;
  originator?: string;
  title?: string;
}

/** Parse RIFF Broadcast Wave `bext` or `LIST INFO` (`INAM`/`ICMT`/`IART`) chunks from WAV bytes. */
export function parseBroadcastWaveMetadata(bytes: Uint8Array): BwfMetadata {
  const out: BwfMetadata = {};
  if (bytes.byteLength < 44) return out;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const str = (off: number, len: number) => {
    let s = '';
    for (let i = 0; i < len && off + i < bytes.byteLength; i++) {
      const c = bytes[off + i];
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s.trim();
  };
  if (str(0, 4) !== 'RIFF' || str(8, 4) !== 'WAVE') return out;

  let off = 12;
  while (off + 8 <= bytes.byteLength) {
    const id = str(off, 4);
    const size = view.getUint32(off + 4, true);
    const body = off + 8;
    if (body + size > bytes.byteLength) break;

    if (id === 'bext' && size >= 288) {
      const desc = str(body, 256);
      const orig = str(body + 256, 32);
      if (desc) out.description = desc;
      if (orig) out.originator = orig;
    } else if (id === 'LIST' && size >= 12 && str(body, 4) === 'INFO') {
      let sub = body + 4;
      const end = body + size;
      while (sub + 8 <= end) {
        const sid = str(sub, 4);
        const ssz = view.getUint32(sub + 4, true);
        const val = str(sub + 8, Math.min(ssz, end - (sub + 8)));
        if (sid === 'INAM' && val) out.title = val;
        if (sid === 'ICMT' && val && !out.description) out.description = val;
        if (sid === 'IART' && val && !out.originator) out.originator = val;
        sub += 8 + ssz + (ssz & 1);
      }
    }
    off = body + size + (size & 1);
  }
  return out;
}

export function listLocalLibraryAssets(): SfxLibraryAsset[] {
  try {
    const raw = localStorage.getItem(INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SfxLibraryAsset[]) : [];
  } catch {
    return [];
  }
}

function saveIndex(items: SfxLibraryAsset[]): void {
  try {
    localStorage.setItem(INDEX_KEY, JSON.stringify(items));
  } catch {
    /* ignore quota */
  }
}

async function sha256Hex(ab: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', ab);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Import one or many audio files (or a whole folder) into My Library with SHA-256 deduplication. */
export async function importFilesToLocalLibrary(
  files: FileList | File[],
  audioCtx?: AudioContext | null,
): Promise<{ added: SfxLibraryAsset[]; skippedDuplicates: number }> {
  const existing = listLocalLibraryAssets();
  const byHash = new Set(existing.map((a) => a.checksum).filter(Boolean));
  const added: SfxLibraryAsset[] = [];
  let skippedDuplicates = 0;

  const list = Array.from(files).filter((f) => /\.(wav|aiff|aif|flac|mp3|ogg|m4a)$/i.test(f.name) || f.type.startsWith('audio/'));
  const ctx = audioCtx ?? (typeof AudioContext !== 'undefined' ? new AudioContext() : null);
  const ownedCtx = !audioCtx && !!ctx;

  try {
    for (const file of list) {
      const ab = await file.arrayBuffer();
      const hash = await sha256Hex(ab);
      if (byHash.has(hash)) {
        skippedDuplicates++;
        continue;
      }

      const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      const bwf = /\.wav$/i.test(file.name) ? parseBroadcastWaveMetadata(new Uint8Array(ab)) : {};
      const baseTitle = bwf.title || file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
      const { category, subcategory } = inferUcsCategory(`${relPath} ${bwf.description || ''}`);

      let durationSec = 1.0;
      let sampleRate = 48000;
      let channels: 1 | 2 = 2;
      let waveformPeaks: number[] | undefined;

      if (ctx) {
        try {
          const decoded = await ctx.decodeAudioData(ab.slice(0));
          durationSec = Math.round(decoded.duration * 1000) / 1000;
          sampleRate = decoded.sampleRate;
          channels = decoded.numberOfChannels >= 2 ? 2 : 1;
          const chs = Array.from({ length: decoded.numberOfChannels }, (_, c) => decoded.getChannelData(c));
          waveformPeaks = computeWaveformPeaks(chs, 100);
        } catch {
          /* keep default metadata if browser cannot decode exotic codec */
        }
      }

      const localKey = `${BLOB_PREFIX}${hash}`;
      await putBytes(localKey, new Blob([ab], { type: file.type || 'audio/wav' }));

      const ext = (file.name.split('.').pop() || 'wav').toLowerCase();
      const format = (['wav', 'mp3', 'ogg', 'flac', 'aiff', 'm4a'].includes(ext) ? ext : 'wav') as SfxLibraryAsset['format'];
      const folderTags = relPath
        .split(/[\\/]+/)
        .slice(0, -1)
        .map((s) => s.toLowerCase())
        .filter((s) => s.length >= 2);

      const asset: SfxLibraryAsset = {
        id: `usr_${hash.slice(0, 12)}`,
        title: baseTitle,
        description: bwf.description || `Imported from ${relPath}`,
        category,
        subcategory,
        tags: Array.from(new Set([category.toLowerCase(), subcategory.toLowerCase(), ...folderTags])),
        durationSec,
        sampleRate,
        channels,
        format,
        localKey,
        waveformPeaks,
        checksum: hash,
        rights: createUserSuppliedRights(relPath),
      };
      added.push(asset);
      byHash.add(hash);
    }
  } finally {
    if (ownedCtx && ctx) void ctx.close().catch(() => {});
  }

  if (added.length) {
    saveIndex([...added, ...existing]);
  }
  return { added, skippedDuplicates };
}

export async function loadLocalLibraryBlob(asset: SfxLibraryAsset): Promise<Blob | null> {
  if (!asset.localKey) return null;
  try {
    return (await getBytes(asset.localKey)) ?? null;
  } catch {
    return null;
  }
}

export function removeLocalLibraryAsset(assetId: string): SfxLibraryAsset[] {
  const next = listLocalLibraryAssets().filter((a) => a.id !== assetId);
  saveIndex(next);
  return next;
}
