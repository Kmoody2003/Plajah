/**
 * Prints a chair's LYRA parameters as the Rust tests want them (offsets from the LYRA base), so
 * the native learners and checks in rust/plajah-audio play the chair exactly as the rig sets it.
 *   npx tsx scripts/opus/dumpJazzParams.ts jzCornet jzTrombone
 */
import { OPUS_RIGS } from '../../services/opus/orchestraRigs';

for (const id of process.argv.slice(2)) {
  const spec = (OPUS_RIGS as Record<string, { buildParams: (o: { chamber: boolean }) => Array<[number, number]> }>)[id];
  if (!spec) {
    console.log(`// ${id}: no such rig`);
    continue;
  }
  const ly = spec
    .buildParams({ chamber: false })
    .filter(([k]) => k >= 1900 && k < 1960)
    .map(([k, v]) => `(${k - 1900}, ${Number(Number(v).toFixed(4))})`);
  console.log(`// ${id}\n&[${ly.join(', ')}],`);
}
