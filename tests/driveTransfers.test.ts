// tests/driveTransfers.test.ts — Send Transfers API & service tests (plan limits, scrypt password lock,
// expiry, download limits, revoke cleanup). Run: npx tsx --test tests/driveTransfers.test.ts

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  beginTransfer,
  completeTransfer,
  inspectTransferPublic,
  listMyTransfers,
  revokeTransfer,
  signTransferParts,
  sendAllowance,
  ownerFileLink,
  uploadProgress,
  PREVIEW_FREE_BYTES,
  unlockTransferWithPassword,
  type TransferDeps,
} from '../services/drive/transfersService';
import type { DrivePlan } from '../services/drive/plans';

function makeFakeDeps(planMap: Record<string, DrivePlan> = { u_free: 'free', u_glow: 'glow' }) {
  const docs = new Map<string, Record<string, any>>();
  const storedSizes = new Map<string, number>();
  let nowMs = Date.UTC(2026, 10, 13, 10, 0, 0);
  let seq = 0;

  const s3Cfg = {
    endpoint: 'https://s3.us-west-004.backblazeb2.com',
    region: 'us-west-004',
    bucket: 'plajah-drive-test',
    keyId: 'testKeyId',
    appKey: 'testAppKey',
  };

  const fakeFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const u = new URL(url);
    const key = decodeURIComponent(u.pathname.replace(/^\/plajah-drive-test\//, ''));
    const method = (init?.method || 'GET').toUpperCase();
    if (method === 'HEAD') {
      const sz = storedSizes.get(key);
      if (sz === undefined) return new Response('', { status: 404 });
      return new Response('', { status: 200, headers: { 'content-length': String(sz) } });
    }
    if (method === 'DELETE') {
      storedSizes.delete(key);
      return new Response('', { status: 204 });
    }
    return new Response('', { status: 200 });
  };

  const deps: TransferDeps = {
    store: {
      async get(path) {
        return docs.get(path) ? structuredClone(docs.get(path)!) : null;
      },
      async set(path, data) {
        docs.set(path, structuredClone(data));
        return true;
      },
      async query(collection, field, value) {
        const prefix = `${collection}/`;
        const out: Array<{ id: string; data: Record<string, any> }> = [];
        for (const [k, v] of docs.entries()) {
          if (k.startsWith(prefix) && v[field] === value) {
            out.push({ id: k.slice(prefix.length), data: structuredClone(v) });
          }
        }
        return out;
      },
      async remove(path) {
        return docs.delete(path);
      },
    },
    s3: () => s3Cfg,
    fetch: fakeFetch,
    planOf: async uid => planMap[uid] || 'free',
    now: () => nowMs,
    newId: () => `id_${++seq}_abcdefgh`,
    tokenSecret: 'unit-test-secret-key',
  };

  return {
    deps,
    storedSizes,
    advanceMs: (ms: number) => { nowMs += ms; },
  };
}

test('transfers: free plan refuses password-protected send; glow plan creates scrypt-locked link & unlocks cleanly', async () => {
  const { deps, storedSizes } = makeFakeDeps();

  await assert.rejects(
    () => beginTransfer('u_free', { password: 'secret', files: [{ name: 'mix.wav', size: 1024, mime: 'audio/wav' }] }, deps),
    (err: any) => err.code === 'plan_limit' && err.status === 403,
  );

  const begun = await beginTransfer(
    'u_glow',
    {
      title: 'Studio Masters',
      days: 14,
      password: 'correct-horse-battery',
      maxDownloads: 2,
      files: [{ name: 'master.flac', size: 5_000_000, mime: 'audio/flac' }],
    },
    deps,
  );

  assert.equal(begun.folder, 30);
  assert.equal(begun.passwordProtected, true);
  assert.equal(begun.files[0].mode, 'single');
  assert.ok(begun.files[0].key.startsWith(`transfers/30d/${begun.transferId}/`));

  // Simulate browser PUT landing on B2 before completeTransfer HEADs it.
  storedSizes.set(begun.files[0].key, 5_000_000);
  await completeTransfer('u_glow', begun.transferId, {}, deps);

  const locked = await inspectTransferPublic(begun.transferId, {}, deps);
  assert.equal(locked.locked, true);
  assert.equal(locked.files[0].downloadUrl, undefined);

  await assert.rejects(
    () => unlockTransferWithPassword(begun.transferId, 'wrong-password', deps),
    (err: any) => err.code === 'bad_password' && err.status === 403,
  );

  const unlocked = await unlockTransferWithPassword(begun.transferId, 'correct-horse-battery', deps);
  assert.equal(unlocked.locked, false);
  assert.ok(typeof unlocked.unlockToken === 'string' && unlocked.unlockToken.length > 10);
  // Links go out only with a counted download (so the limits can't be skipped).
  assert.equal(unlocked.files[0].downloadUrl, undefined);

  const dl1 = await inspectTransferPublic(begun.transferId, { unlockToken: unlocked.unlockToken, countDownload: true }, deps);
  assert.equal(dl1.downloadCount, 1);
  assert.ok(dl1.files[0].downloadUrl?.includes('X-Amz-Signature'));
  const dl2 = await inspectTransferPublic(begun.transferId, { unlockToken: unlocked.unlockToken, countDownload: true }, deps);
  assert.equal(dl2.downloadCount, 2);

  await assert.rejects(
    () => inspectTransferPublic(begun.transferId, { unlockToken: unlocked.unlockToken, countDownload: true }, deps),
    (err: any) => err.code === 'limit_reached' && err.status === 410,
  );
});

test('transfers: expiry enforcement, listing without leaking passwordHash, and revoke removes B2 object', async () => {
  const { deps, storedSizes, advanceMs } = makeFakeDeps();
  const begun = await beginTransfer(
    'u_glow',
    { title: 'Deck', days: 7, password: 'secret', files: [{ name: 'deck.pdf', size: 2048 }] },
    deps,
  );
  storedSizes.set(begun.files[0].key, 2048);
  await completeTransfer('u_glow', begun.transferId, {}, deps);

  const mine = await listMyTransfers('u_glow', deps);
  assert.equal(mine.length, 1);
  assert.equal((mine[0] as any).passwordHash, undefined);
  assert.equal(mine[0].passwordProtected, true);

  advanceMs(8 * 86_400_000);
  await assert.rejects(
    () => inspectTransferPublic(begun.transferId, {}, deps),
    (err: any) => err.code === 'expired' && err.status === 410,
  );

  await revokeTransfer('u_glow', begun.transferId, deps);
  assert.equal(storedSizes.has(begun.files[0].key), false);
  assert.equal((await listMyTransfers('u_glow', deps)).length, 0);
});

test('transfers: single files can be re-signed (queued or resumed sends); staff sends are never refused', async () => {
  const { deps } = makeFakeDeps();
  const begun = await beginTransfer('u_free', { files: [{ name: 'a.jpg', size: 2_000_000, mime: 'image/jpeg' }] }, deps);
  const again = await signTransferParts('u_free', begun.transferId, begun.files[0].fileId, [1], deps);
  assert.equal(again.urls.length, 1);
  assert.ok(again.urls[0].url.includes('X-Amz-Signature'));
  assert.equal(again.urls[0].headers?.['Content-Type'], 'image/jpeg');
  await assert.rejects(() => signTransferParts('u_free', begun.transferId, begun.files[0].fileId, [2], deps), (e: any) => e.code === 'bad_part');

  const staffDeps = { ...deps, isStaff: async (uid: string) => uid === 'u_admin' };
  // Size past the plan is covered in drive.test.ts (checkTransfer); here: length + password on a free-plan admin.
  const staff = await beginTransfer('u_admin', { days: 365, password: 'pw', files: [{ name: 'master.mov', size: 3_000_000, mime: 'video/quicktime' }] }, staffDeps);
  assert.deepEqual(staff.soft, ['too_long', 'password_not_included']);
  await assert.rejects(() => beginTransfer('u_free', { days: 365, files: [{ name: 'm.mov', size: 3_000_000, mime: 'video/quicktime' }] }, staffDeps), (e: any) => e.code === 'plan_limit');
});

test('transfers: names stored on the object; downloads go through Bunny when configured, previews stay on B2', async () => {
  const { deps, storedSizes } = makeFakeDeps();
  const cdnDeps = { ...deps, cdn: () => ({ host: 'drive.b-cdn.net', tokenKey: 'k' }) };
  const begun = await beginTransfer('u_free', { files: [{ name: 'Sermón.mov', size: 4_000_000, mime: 'video/quicktime' }] }, cdnDeps);
  assert.match(begun.files[0].headers?.['Content-Disposition'] || '', /^attachment; filename="Serm_n\.mov"/);
  assert.ok(begun.files[0].url?.includes('content-disposition'), 'disposition is a signed header');
  storedSizes.set(begun.files[0].key, 4_000_000);
  await completeTransfer('u_free', begun.transferId, {}, cdnDeps);

  const dl = await inspectTransferPublic(begun.transferId, { countDownload: true }, cdnDeps);
  const u = new URL(dl.files[0].downloadUrl!);
  assert.equal(u.host, 'drive.b-cdn.net');
  assert.ok(u.searchParams.get('token') && Number(u.searchParams.get('expires')) > 0);
  const preview = await inspectTransferPublic(begun.transferId, { inline: true }, cdnDeps);
  assert.ok(preview.files[0].downloadUrl!.includes('X-Amz-Signature'));
  const noCdn = await inspectTransferPublic(begun.transferId, { countDownload: true }, deps);
  assert.ok(noCdn.files[0].downloadUrl!.includes('X-Amz-Signature'));
});

const GB = 1024 ** 3;
const monthKey = (now: number) => new Date(now).toISOString().slice(0, 7).replace('-', '');

async function readySend(deps: any, storedSizes: Map<string, number>, uid: string, files: Array<{ name: string; size: number }>, extra: Record<string, any> = {}) {
  // Small files keep the fake store off multipart; the allowance is tested by pre-loading usage.
  const begun = await beginTransfer(uid, { files: files.map(f => ({ ...f, mime: 'video/mp4' })), ...extra }, deps);
  for (const f of begun.files) storedSizes.set(f.key, f.size);
  await completeTransfer(uid, begun.transferId, {}, deps);
  return begun;
}

test('allowance: free senders stop at 100 GB a month; each download charges the file it fetched', async () => {
  const { deps, storedSizes } = makeFakeDeps();
  const begun = await readySend(deps, storedSizes, 'u_free', [{ name: 'a.mp4', size: 4_000_000 }, { name: 'b.mp4', size: 1_000_000 }]);
  const page = await inspectTransferPublic(begun.transferId, {}, deps);
  assert.equal(page.adSupported, true);
  assert.equal(page.files[0].downloadUrl, undefined);

  const one = await inspectTransferPublic(begun.transferId, { countDownload: true, fileId: begun.files[1].fileId }, deps);
  assert.equal(one.files.length, 1);
  assert.equal((await sendAllowance('u_free', deps)).usedBytes, 1_000_000);

  await deps.store.set(`driveSendUsage/u_free_${monthKey(deps.now())}`, { bytes: 100 * GB - 2_000_000, emails: 0 });
  await assert.rejects(
    () => inspectTransferPublic(begun.transferId, { countDownload: true, fileId: begun.files[0].fileId }, deps),
    (e: any) => e.code === 'allowance_reached' && e.status === 402,
  );
  const a = await sendAllowance('u_free', deps);
  assert.equal(a.hard, true);
  assert.equal(a.limitBytes, 100 * GB);
});

test('allowance: paid plans get an ad-free pool, then an ad-supported overflow, then a hard stop; staff are unlimited', async () => {
  const { deps, storedSizes } = makeFakeDeps();
  const begun = await readySend(deps, storedSizes, 'u_glow', [{ name: 'a.mp4', size: 3_000_000 }]);
  const usageKey = `driveSendUsage/u_glow_${monthKey(deps.now())}`;

  // Inside the 25 GB pool: no ad.
  const dl = await inspectTransferPublic(begun.transferId, { countDownload: true }, deps);
  assert.ok(dl.files[0].downloadUrl);
  assert.equal(dl.adSupported, false);
  const a = await sendAllowance('u_glow', deps);
  assert.equal(a.limitBytes, 25 * GB);
  assert.equal(a.overflowBytes, 100 * GB);
  assert.equal(a.ceilingBytes, 125 * GB);
  assert.equal(a.hard, true);

  // Pool used: downloads still work, with an ad on the page.
  await deps.store.set(usageKey, { bytes: 30 * GB, emails: 0 });
  const over = await inspectTransferPublic(begun.transferId, { countDownload: true }, deps);
  assert.ok(over.files[0].downloadUrl);
  assert.equal(over.adSupported, true);
  assert.equal((await sendAllowance('u_glow', deps)).adSupported, true);

  // Past pool + overflow: stopped.
  await deps.store.set(usageKey, { bytes: 125 * GB - 1_000_000, emails: 0 });
  await assert.rejects(
    () => inspectTransferPublic(begun.transferId, { countDownload: true }, deps),
    (e: any) => e.code === 'allowance_reached' && e.status === 402,
  );

  const staffDeps = { ...deps, isStaff: async (uid: string) => uid === 'u_admin' };
  const s2 = await readySend(staffDeps, storedSizes, 'u_admin', [{ name: 'a.mp4', size: 3_000_000 }]);
  await deps.store.set(`driveSendUsage/u_admin_${monthKey(deps.now())}`, { bytes: 900 * GB, emails: 0 });
  assert.ok((await inspectTransferPublic(s2.transferId, { countDownload: true }, staffDeps)).files[0].downloadUrl);
  assert.equal((await inspectTransferPublic(s2.transferId, {}, staffDeps)).adSupported, false);
  assert.equal((await sendAllowance('u_admin', staffDeps)).limitBytes, null);
});

test('email: the link is emailed once the upload finishes; bad or too many addresses are refused', async () => {
  const { deps, storedSizes } = makeFakeDeps();
  const sent: Array<{ to: string; subject: string; text: string; replyTo?: string }> = [];
  const mailDeps = {
    ...deps,
    appUrl: 'https://plajah.com',
    mailer: {
      send: async (to: string, mail: any, replyTo?: string) => { sent.push({ to, subject: mail.subject, text: mail.text, replyTo }); return true; },
      sender: async () => ({ name: 'Pastor Kim', email: 'kim@example.org' }),
    },
  };
  const tiny = [{ name: 'a.mp4', size: 10, mime: 'video/mp4' }];
  await assert.rejects(() => beginTransfer('u_free', { recipients: ['not-an-email'], files: tiny }, mailDeps), (e: any) => e.code === 'bad_recipients');
  const eleven = Array.from({ length: 11 }, (_, i) => `p${i}@example.com`);
  await assert.rejects(() => beginTransfer('u_free', { recipients: eleven, files: tiny }, mailDeps), (e: any) => e.code === 'too_many_recipients');
  await assert.rejects(() => beginTransfer('u_free', { recipients: ['a@example.com'], files: tiny }, deps), (e: any) => e.code === 'email_off');

  const begun = await readySend(mailDeps, storedSizes, 'u_free', [{ name: 'Sunday service.mp4', size: 2_000_000 }],
    { recipients: 'Ana@Example.com, ana@example.com; ben@example.com', message: 'Here is the recording' });
  assert.deepEqual(sent.map(m => m.to), ['ana@example.com', 'ben@example.com']);
  assert.equal(sent[0].subject, 'Pastor Kim sent you Sunday service.mp4');
  assert.ok(sent[0].text.includes(`https://plajah.com/?view=transfer&id=${begun.transferId}`));
  assert.ok(sent[0].text.includes('Here is the recording'));
  assert.equal(sent[0].replyTo, 'kim@example.org');
  assert.equal((await sendAllowance('u_free', mailDeps)).emailsUsed, 2);
  await completeTransfer('u_free', begun.transferId, {}, mailDeps);
  assert.equal(sent.length, 2, 'completing again never re-sends');
});

test('resume: progress comes from B2 itself (paged ListParts + HEAD for single files)', async () => {
  const { deps, storedSizes } = makeFakeDeps();
  const MB = 1024 * 1024;
  const id = 'tr_resumeAbcdefgh';
  await deps.store.set(`driveTransfers/${id}`, {
    id, ownerUid: 'u_glow', status: 'uploading', title: 'Footage', createdAt: deps.now(), expiresAt: deps.now() + 86_400_000, totalBytes: 300 * MB + 5,
    files: [
      { fileId: 'f_bigAbcdefgh', name: 'a.mov', mime: 'video/quicktime', size: 300 * MB, key: 'transfers/30d/tr_resumeAbcdefgh/f_bigAbcdefgh', mode: 'multipart', uploadId: 'UP1', partSize: 64 * MB, parts: 5 },
      { fileId: 'f_smlAbcdefgh', name: 'b.txt', mime: 'text/plain', size: 5, key: 'transfers/30d/tr_resumeAbcdefgh/f_smlAbcdefgh', mode: 'single' },
    ],
  });
  storedSizes.set('transfers/30d/tr_resumeAbcdefgh/f_smlAbcdefgh', 5);
  const pages: string[] = [
    '<ListPartsResult><IsTruncated>true</IsTruncated><NextPartNumberMarker>1</NextPartNumberMarker><Part><PartNumber>1</PartNumber><ETag>&quot;e1&quot;</ETag><Size>67108864</Size></Part></ListPartsResult>',
    '<ListPartsResult><IsTruncated>false</IsTruncated><Part><PartNumber>3</PartNumber><ETag>"e3"</ETag><Size>67108864</Size></Part></ListPartsResult>',
  ];
  const baseFetch = deps.fetch!;
  const seen: string[] = [];
  const pdeps = {
    ...deps,
    fetch: (async (input: any, init: any) => {
      const url = String(input);
      if ((init?.method || 'GET') === 'GET' && url.includes('uploadId=UP1')) {
        seen.push(new URL(url).searchParams.get('part-number-marker') || '0');
        return new Response(pages.shift() || '<ListPartsResult/>', { status: 200 });
      }
      return baseFetch(input, init);
    }) as typeof fetch,
  };
  const pr = await uploadProgress('u_glow', id, pdeps);
  assert.deepEqual(seen, ['0', '1'], 'second page asked from the marker');
  const big = pr.files.find(f => f.fileId === 'f_bigAbcdefgh')!;
  assert.deepEqual(big.done, { 1: '"e1"', 3: '"e3"' });
  assert.equal(big.doneBytes, 2 * 64 * MB);
  assert.deepEqual(pr.files.find(f => f.fileId === 'f_smlAbcdefgh')!.done, { 1: 'single' });
  assert.equal(pr.doneBytes, 2 * 64 * MB + 5);
  await assert.rejects(() => uploadProgress('u_free', id, pdeps), (e: any) => e.status === 404, 'only the owner');
});

test('manager: owner preview/download links are not counted; list shows who it was emailed to', async () => {
  const { deps, storedSizes } = makeFakeDeps();
  const begun = await readySend(deps, storedSizes, 'u_free', [{ name: 'clip.mp4', size: 3_000_000 }]);
  const inline = await ownerFileLink('u_free', begun.transferId, begun.files[0].fileId, 'inline', deps);
  assert.ok(inline.url.includes('inline'));
  const dl = await ownerFileLink('u_free', begun.transferId, begun.files[0].fileId, 'download', deps);
  assert.ok(dl.url.includes('attachment'));
  await assert.rejects(() => ownerFileLink('u_glow', begun.transferId, begun.files[0].fileId, 'inline', deps), (e: any) => e.status === 404);
  assert.equal((await sendAllowance('u_free', deps)).usedBytes, 0);
  const pub = await inspectTransferPublic(begun.transferId, {}, deps);
  assert.equal(pub.downloadCount, 0);
});

test('previews: small files free, big previews charge the allowance, no-file previews only list small files', async () => {
  const { deps } = makeFakeDeps();
  const id = 'tr_previewAbcdefgh';
  const big = PREVIEW_FREE_BYTES + 1;
  await deps.store.set(`driveTransfers/${id}`, {
    id, ownerUid: 'u_free', status: 'ready', expiresAt: deps.now() + 86_400_000, totalBytes: big + 10, downloadCount: 0,
    files: [
      { fileId: 'f_filmAbcdefgh', name: 'film.mp4', mime: 'video/mp4', size: big, key: 'transfers/7d/tr_previewAbcdefgh/f_filmAbcdefgh', disp: true },
      { fileId: 'f_noteAbcdefgh', name: 'note.txt', mime: 'text/plain', size: 10, key: 'transfers/7d/tr_previewAbcdefgh/f_noteAbcdefgh', disp: true },
    ],
  });
  const embed = await inspectTransferPublic(id, { inline: true }, deps);
  assert.equal(embed.files.length, 2, 'every file stays listed');
  assert.equal(embed.files.find(f => f.fileId === 'f_filmAbcdefgh')!.downloadUrl, undefined, 'no link for the big file without asking for it');
  assert.ok(embed.files.find(f => f.fileId === 'f_noteAbcdefgh')!.downloadUrl);

  await inspectTransferPublic(id, { inline: true, fileId: 'f_noteAbcdefgh' }, deps);
  assert.equal((await sendAllowance('u_free', deps)).usedBytes, 0, 'small preview is free');
  const film = await inspectTransferPublic(id, { inline: true, fileId: 'f_filmAbcdefgh' }, deps);
  assert.ok(film.files.find(f => f.fileId === 'f_filmAbcdefgh')!.downloadUrl);
  assert.equal((await sendAllowance('u_free', deps)).usedBytes, big, 'playing a big file counts');
  assert.equal(film.downloadCount, 0, 'a preview is not a download');
});

test('list: rows carry emailedTo, last download and file mode for the manager', async () => {
  const { deps, storedSizes } = makeFakeDeps();
  const mailDeps = { ...deps, mailer: { send: async () => true, sender: async () => ({ name: 'K' }) } };
  const begun = await readySend(mailDeps, storedSizes, 'u_free', [{ name: 'a.mp4', size: 1000 }], { recipients: ['x@example.com'] });
  await inspectTransferPublic(begun.transferId, { countDownload: true }, deps);
  const rows = await listMyTransfers('u_free', deps);
  const row = rows.find(r => r.id === begun.transferId)!;
  assert.deepEqual(row.emailedTo, ['x@example.com']);
  assert.ok(row.lastDownloadAt);
  assert.equal(row.files[0].mode, 'single');
});
