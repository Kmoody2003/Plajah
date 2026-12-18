#!/usr/bin/env tsx
/**
 * scripts/sfx/ingestOpenSfxLibrary.ts — Bulk Open-Source CC0 / Public-Domain SFX Library Indexer.
 *
 * Scans local or downloaded verified CC0 / Public Domain audio folders (e.g. Kenney CC0,
 * OpenGameArt CC0, NASA PD, NPS Natural Soundscapes, or your own recorded Foley vault),
 * enforces the `canEnterEssentials()` rights gate, computes SHA-256 deduplication checksums,
 * parses Broadcast Wave (`bext` / `LIST INFO`) metadata, infers UCS category/subcategory tags,
 * and outputs a fast searchable JSON manifest ready to power 10,000–100,000+ SFX in Plajah.
 *
 * Usage:
 *   npx tsx scripts/sfx/ingestOpenSfxLibrary.ts --dir <folder> --out <manifest.json> \
 *     --license CC0 --provider kenney-cc0 --creator "Kenney.nl" --source-url "https://kenney.nl"
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseBroadcastWaveMetadata } from '../../services/sfx/localLibraryStore';
import { canEnterEssentials, createOpenPublicDomainRights, createUserSuppliedRights } from '../../services/sfx/rights';
import { inferUcsCategory } from '../../services/sfx/ucsTaxonomy';
import type { SfxLibraryAsset } from '../../services/sfx/types';

const AUDIO_EXT = /\.(wav|flac|ogg|mp3|aiff|aif|m4a)$/i;

function walkAudioFiles(dir: string, acc: string[] = []): string[] {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkAudioFiles(full, acc);
    else if (AUDIO_EXT.test(entry.name)) acc.push(full);
  }
  return acc;
}

function readWavHeaderInfo(buf: Buffer): { sampleRate: number; channels: 1 | 2; durationSec: number } {
  if (buf.byteLength < 44 || buf.toString('ascii', 0, 4) !== 'RIFF') {
    return { sampleRate: 48000, channels: 2, durationSec: 1.0 };
  }
  const channels = buf.readUInt16LE(22) >= 2 ? 2 : 1;
  const sampleRate = buf.readUInt32LE(24) || 48000;
  const byteRate = buf.readUInt32LE(28) || sampleRate * channels * 2;
  const dataBytes = Math.max(0, buf.byteLength - 44);
  const durationSec = Math.round((dataBytes / Math.max(1, byteRate)) * 1000) / 1000;
  return { sampleRate, channels, durationSec: Math.max(0.05, durationSec) };
}

export interface IngestOptions {
  dir: string;
  outFile?: string;
  license: 'CC0' | 'PD' | 'CC-BY' | 'user-attested';
  provider: string;
  creator?: string;
  sourceUrl?: string;
  essentialsOnly?: boolean;
}

export function ingestOpenSfxDirectory(opts: IngestOptions): {
  totalScanned: number;
  indexed: SfxLibraryAsset[];
  skippedDuplicates: number;
  rejectedByRights: number;
} {
  const files = walkAudioFiles(opts.dir);
  const seenHashes = new Set<string>();
  const indexed: SfxLibraryAsset[] = [];
  let skippedDuplicates = 0;
  let rejectedByRights = 0;

  for (const fullPath of files) {
    const rel = path.relative(opts.dir, fullPath).replace(/\\/g, '/');
    const buf = fs.readFileSync(fullPath);
    const hash = crypto.createHash('sha256').update(buf).digest('hex');
    if (seenHashes.has(hash)) {
      skippedDuplicates++;
      continue;
    }
    seenHashes.add(hash);

    const isWav = /\.wav$/i.test(fullPath);
    const bwf = isWav ? parseBroadcastWaveMetadata(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)) : {};
    const wavInfo = isWav ? readWavHeaderInfo(buf) : { sampleRate: 48000, channels: 2 as const, durationSec: 1.0 };
    const { category, subcategory } = inferUcsCategory(`${rel} ${bwf.description || ''}`);

    const rights =
      opts.license === 'user-attested'
        ? createUserSuppliedRights(rel)
        : createOpenPublicDomainRights({
            provider: (['wikimedia', 'internet-archive', 'openverse', 'freesound'].includes(opts.provider)
              ? opts.provider
              : 'internet-archive') as 'wikimedia' | 'internet-archive' | 'openverse' | 'freesound',
            sourceAssetId: rel,
            sourceUrl: opts.sourceUrl || `local://${rel}`,
            creator: bwf.originator || opts.creator || opts.provider,
            licenseType: opts.license,
          });

    if (opts.essentialsOnly && !canEnterEssentials(rights).allowed) {
      rejectedByRights++;
      continue;
    }

    const ext = path.extname(fullPath).slice(1).toLowerCase();
    const format = (['wav', 'mp3', 'ogg', 'flac', 'aiff', 'm4a'].includes(ext) ? ext : 'wav') as SfxLibraryAsset['format'];
    const title = bwf.title || path.basename(fullPath, path.extname(fullPath)).replace(/[_-]+/g, ' ');
    const folderTags = path
      .dirname(rel)
      .split('/')
      .filter((s) => s && s !== '.')
      .map((s) => s.toLowerCase());

    indexed.push({
      id: `open_${hash.slice(0, 12)}`,
      title,
      description: bwf.description || `${opts.provider} · ${rel}`,
      category,
      subcategory,
      tags: Array.from(new Set([category.toLowerCase(), subcategory.toLowerCase(), ...folderTags])),
      durationSec: wavInfo.durationSec,
      sampleRate: wavInfo.sampleRate,
      channels: wavInfo.channels,
      format,
      localKey: rel,
      checksum: hash,
      rights,
    });
  }

  if (opts.outFile) {
    fs.mkdirSync(path.dirname(opts.outFile), { recursive: true });
    fs.writeFileSync(
      opts.outFile,
      JSON.stringify(
        {
          version: 1,
          generatedAt: new Date().toISOString(),
          provider: opts.provider,
          count: indexed.length,
          assets: indexed,
        },
        null,
        2,
      ),
    );
  }

  return { totalScanned: files.length, indexed, skippedDuplicates, rejectedByRights };
}

// CLI entrypoint
if (process.argv[1] && /ingestOpenSfxLibrary/.test(process.argv[1])) {
  const args = process.argv.slice(2);
  const get = (flag: string) => {
    const idx = args.indexOf(flag);
    return idx >= 0 ? args[idx + 1] : undefined;
  };
  const dir = get('--dir');
  if (!dir) {
    console.error('Usage: npx tsx scripts/sfx/ingestOpenSfxLibrary.ts --dir <folder> [--out manifest.json] [--license CC0|PD|CC-BY|user-attested] [--provider name]');
    process.exit(1);
  }
  const res = ingestOpenSfxDirectory({
    dir,
    outFile: get('--out'),
    license: (get('--license') as IngestOptions['license']) || 'CC0',
    provider: get('--provider') || 'open-cc0',
    creator: get('--creator'),
    sourceUrl: get('--source-url'),
    essentialsOnly: args.includes('--essentials-only'),
  });
  console.log(
    `[sfx-ingest] Scanned ${res.totalScanned} files -> indexed ${res.indexed.length}, duplicates ${res.skippedDuplicates}, rejected ${res.rejectedByRights}`,
  );
}
