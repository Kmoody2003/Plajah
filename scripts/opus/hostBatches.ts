// One recording batch per Opus host, in the shape scripts/kidsDialogueSplit.ts cuts apart.
// Run: npx tsx scripts/opus/hostBatches.ts <batches.json>
// Then, per host: record `tts` with the host's voice, save it as <hostId>-all.wav (16-bit mono PCM), put word timings
// in timings.json, and run: npx tsx scripts/kidsDialogueSplit.ts <batches.json> <timings.json> <wav dir> <out dir>
// The cutter reports any line whose words were not heard, so text and audio are checked before anything ships.
import { writeFileSync } from 'node:fs';
import { OPUS_HOSTS, allLinesFor, spokenOf } from '../../services/opus/hostCast';

const batches = OPUS_HOSTS.map((host) => {
  const spoken = allLinesFor(host).map(spokenOf);
  return {
    id: `${host.id}-1`,
    who: host.id,
    voiceId: host.voiceId,
    lines: spoken,
    spoken,
    tts: `[${host.direction}] ${spoken.join(' [pause 2s] ')}`,
  };
});

for (const b of batches) console.log(`${b.who}: ${b.lines.length} lines, ${b.tts.length} characters`);
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(batches, null, 1));
