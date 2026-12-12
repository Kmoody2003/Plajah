/**
 * forgeIo.ts — writing the Forge's shipped files (the character GLB, its kit) while a game server may hold them open.
 * A dev server that has served a GLB can keep it mapped, and on Windows a plain write onto it then fails with UNKNOWN /
 * EPERM / EBUSY. Writing a sibling temp file and renaming it over the target goes through; if the rename is refused too,
 * it retries for a few seconds before giving up with the real error.
 */
import fs from 'node:fs';

export function writeShipped(file: string, data: string | NodeJS.ArrayBufferView) {
  const tmp = `${file}.tmp-forge`;
  fs.writeFileSync(tmp, data);
  for (let attempt = 0; ; attempt++) {
    try { fs.renameSync(tmp, file); return; }
    catch (e) {
      if (attempt >= 20) { try { fs.unlinkSync(tmp); } catch { /* left for the next run to overwrite */ } throw e; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
    }
  }
}
