// Move the text of members-only articles off the public article doc into server-only storage.
//
//   node node_modules/tsx/dist/cli.mjs scripts/journalist/migrateMembersBodies.ts            (dry run: report only)
//   node node_modules/tsx/dist/cli.mjs scripts/journalist/migrateMembersBodies.ts --apply    (writes prod Firestore)
//
// For every article with access SUBSCRIBERS or PAID that belongs to an outlet:
//   1. copy blocks / bodyText / bodyHtml / draft to articles/{id}/private/body (checked by reading it back),
//   2. only then blank those fields on the public doc and set `preview` + `bodyPrivate`,
//   3. move every versions/{vid}.bundleJson into articles/{id}/private/v_{vid}.
// Articles marked members-only with no outlet are reported and skipped: nobody could buy access to them.
// Safe to run again. Running --apply against prod needs Kenne's OK.

import { fsGetStrict, fsPatch, fsQueryStrict, fsSet } from '../../services/firebaseAdminRest';
import { publicDocLeaksBody, splitForMembers } from '../../services/journalist/paywallCore';
import { privatizeVersions } from '../../routes/outletMembership';

const APPLY = process.argv.includes('--apply');

async function main() {
  const rows = [
    ...(await fsQueryStrict('articles', [{ field: 'access', value: 'SUBSCRIBERS' }], 5000)),
    ...(await fsQueryStrict('articles', [{ field: 'access', value: 'PAID' }], 5000)),
  ];
  console.log(`${rows.length} members-only article(s). Mode: ${APPLY ? 'APPLY (writing prod)' : 'dry run'}`);
  let moved = 0, skipped = 0, clean = 0, failed = 0;
  for (const { id, data } of rows) {
    const label = `${id} "${String(data.title || '').slice(0, 60)}"`;
    if (!data.publicationId) { console.log(`  skip (no outlet): ${label}`); skipped++; continue; }
    const leaks = publicDocLeaksBody(data);
    if (!leaks && data.bodyPrivate) {
      if (APPLY) { const v = await privatizeVersions(id); if (v) console.log(`  versions moved (${v}): ${label}`); }
      clean++; continue;
    }
    if (!APPLY) { console.log(`  would move: ${label}`); moved++; continue; }
    try {
      const { publicFields, privateBody } = splitForMembers({ blocks: data.blocks || [], bodyText: data.bodyText || '', bodyHtml: data.bodyHtml || '', draft: data.draft || null });
      const ok = await fsSet(`articles/${id}/private/body`, { ...privateBody, updatedAt: Date.now(), authorId: data.authorId || '', migrated: true });
      const back = ok ? await fsGetStrict(`articles/${id}/private/body`) : null;
      if (!back || (Array.isArray(data.blocks) && (back.blocks || []).length !== data.blocks.length)) throw new Error('private copy did not land');
      const { blocks, bodyText, bodyHtml, draft, preview, bodyPrivate } = publicFields as any;
      if (!(await fsPatch(`articles/${id}`, { blocks, bodyText, bodyHtml, draft, preview, bodyPrivate }))) throw new Error('public doc patch failed');
      const v = await privatizeVersions(id);
      console.log(`  moved: ${label} (+${v} version bundle(s))`);
      moved++;
    } catch (e: any) {
      console.error(`  FAILED: ${label}: ${e?.message || e}`);
      failed++;
    }
  }
  console.log(`done. ${APPLY ? 'moved' : 'to move'}: ${moved} · already private: ${clean} · skipped (no outlet): ${skipped} · failed: ${failed}`);
  if (failed) process.exitCode = 1;
}

main().catch(e => { console.error(e); process.exit(1); });
