// formats/zip — the package layer for OOXML (.docx) and OpenDocument (.odt): read entries by
// name, write a package. fflate is synchronous and pure JS, so this runs in the browser, the
// offline desktop app, workers and node tests alike.

import { unzipSync, zipSync, strFromU8, strToU8, type Zippable } from 'fflate';

export interface ZipPackage {
  names: string[];
  has(name: string): boolean;
  bytes(name: string): Uint8Array | null;
  text(name: string): string | null;
}

const ZIP_MAGIC = [0x50, 0x4b];

export function isZip(bytes: Uint8Array): boolean {
  return bytes.length > 4 && bytes[0] === ZIP_MAGIC[0] && bytes[1] === ZIP_MAGIC[1];
}

export function readZip(bytes: Uint8Array): ZipPackage {
  if (!isZip(bytes)) throw new Error('This file is not a valid package (it is not a ZIP archive). It may be damaged, or saved in an older format.');
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(bytes); }
  catch (e) { throw new Error(`This file looks damaged and could not be unpacked (${(e as Error)?.message || 'bad archive'}).`); }
  // Entry names are case-sensitive in the spec but some writers vary case; index both.
  const lower = new Map<string, string>();
  for (const k of Object.keys(files)) lower.set(k.toLowerCase(), k);
  const resolve = (name: string) => (name in files ? name : lower.get(name.replace(/^\//, '').toLowerCase()));
  return {
    names: Object.keys(files),
    has: name => !!resolve(name),
    bytes: name => { const k = resolve(name); return k ? files[k] : null; },
    text: name => { const k = resolve(name); return k ? decodeText(files[k]) : null; },
  };
}

/** UTF-8 (with or without BOM) or UTF-16 by BOM. */
export function decodeText(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return strFromU8(b.subarray(3));
  return new TextDecoder('utf-8').decode(b);
}

export interface ZipEntry { name: string; data: string | Uint8Array; store?: boolean }

/** Build a package. `store` entries are written uncompressed (ODF's `mimetype` must be first and stored). */
export function writeZip(entries: ZipEntry[]): Uint8Array {
  const z: Zippable = {};
  for (const e of entries) {
    const data = typeof e.data === 'string' ? strToU8(e.data) : e.data;
    z[e.name] = e.store ? [data, { level: 0 }] : [data, { level: 6 }];
  }
  return zipSync(z, { mtime: new Date('2026-01-01T00:00:00Z') });
}
