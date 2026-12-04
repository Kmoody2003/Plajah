// Moves childActivityLog / screenTimeSummary off the world-readable users/{uid} doc into
// users/{uid}/childActivity/{log,screenTime}. Dry run unless --apply.
//
//   npx tsx --env-file=.env.local scripts/migrateChildActivity.ts [--apply]
//
// Order: deploy firestore.rules first (they stop old clients writing the fields back), ship the client,
// then run this. Safe to rerun: a public field is removed only after its private copy reads back.
import { fsGetStrict, fsList, fsPatch } from '../services/firebaseAdminRest';
import { migrateUserActivity } from '../services/childActivityCore';

const apply = process.argv.includes('--apply');
const LIMIT = 200000;
const users = await fsList('users', { strict: true, pageSize: 300, maxDocs: LIMIT });
const io = { get: fsGetStrict, patch: fsPatch };

const count = { 'would-move': 0, moved: 0, failed: 0, none: 0 };
for (const { id, data } of users) {
  try {
    const r = await migrateUserActivity(io, id, data, apply);
    count[r]++;
    if (r === 'failed') console.log(`Failed: ${id} (public copy kept)`);
  } catch (e) {
    count.failed++;
    console.log(`Failed: ${id} (public copy kept): ${(e as Error).message}`);
  }
}
console.log(`${apply ? `Moved ${count.moved}` : `Would move ${count['would-move']}`} of ${users.length} users. Failed: ${count.failed}.`);
if (users.length >= LIMIT) console.log(`Hit the ${LIMIT} row limit: raise it and run again.`);
process.exit(count.failed ? 1 : 0);
