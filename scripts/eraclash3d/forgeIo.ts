/**
 * forgeIo.ts — writing the Forge's shipped files (the character GLB, its kit) while a game server may hold them open.
 * A dev server that has served a GLB can keep it mapped, and on Windows a plain write onto it then fails with UNKNOWN /
 * EPERM / EBUSY. Writing a sibling temp file and renaming it over the target goes through; if the rename is refused too,
 * it retries for up to a minute (a capture browser closing, a server's read finishing) before giving up with the real error.
 */
import fs from 'node:fs';

export function writeShipped(file: string, data: string | NodeJS.ArrayBufferView) {
  const tmp = `${file}.tmp-forge`;
  fs.writeFileSync(tmp, data);
  for (let attempt = 0; ; attempt++) {
    try { fs.renameSync(tmp, file); return; }
    catch (e) {
      // Windows won't replace a file someone has open, but lets the open file be renamed away (a browser streaming the
      // GLB from the dev server can hold it for minutes): after a few tries, move it aside and put the new one in place
      if (attempt === 6) {
        const aside = `${file}.old-forge-${process.pid}`;
        try { fs.renameSync(file, aside); fs.renameSync(tmp, file); try { fs.unlinkSync(aside); } catch { /* still open: sweepAside removes it later */ } return; }
        catch { /* fall back to waiting */ }
      }
      if (attempt >= 120) { try { fs.unlinkSync(tmp); } catch { /* left for the next run to overwrite */ } throw e; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
    }
  }
}

/** Remove files earlier writes moved aside (`<file>.old-forge-<pid>`) once nothing holds them. */
export function sweepAside(dir: string) {
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if (/\.old-forge-\d+$/.test(f)) { try { fs.unlinkSync(`${dir}/${f}`); } catch { /* still held */ } }
}
