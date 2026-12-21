// playkit/world/strata/decodeWorker.ts
//
// Worker side of StrataDecoder: decodes a tower off the main thread and hands the arrays back without copying.

import { decodeTower, decodedTransferables } from './decode';
import { unpackWire } from './packCodec';
import type { StrataManifest } from './types';

/** `packed`: the bytes are PJS2 wire bytes (packCodec.ts), unpacked here first */
export interface DecodeRequest { id: number; manifest: StrataManifest; binary: Uint8Array; ground: number; packed?: boolean }

self.onmessage = async (ev: MessageEvent<DecodeRequest>) => {
  const { id, manifest, binary, ground, packed } = ev.data;
  try {
    const tower = decodeTower(manifest, packed ? await unpackWire(manifest, binary) : binary, ground);
    (self as unknown as Worker).postMessage({ id, ok: true, tower }, decodedTransferables(tower));
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, ok: false, error: String((err as Error)?.message ?? err) });
  }
};
