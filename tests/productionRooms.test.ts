// tests/productionRooms.test.ts — Policy + full Express HTTP route tests for Production Rooms.
// Run: npx tsx --test tests/productionRooms.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import {
  buildProductionRoomAlerts,
  buildProductionRoomLink,
  canCollaborateInProductionRoom,
  canGovernProductionRoomStorage,
  canManageProductionRoom,
  canReadProductionRoom,
  defaultProductionRoomId,
  defaultProductionRoomTitle,
  parseProductionRoomLink,
  resolveProductionRoomRoster,
} from '../services/productionRoomsPolicy';
import {
  createProductionRoomsRouter,
  syncProductionRoomsForOrg,
  type ProductionRoomsDeps,
} from '../routes/productionRooms';

type Doc = Record<string, any>;

function createWorld(opts?: { capBytes?: number }) {
  const docs = new Map<string, Doc>([
    ['users/alice', { displayName: 'Alice Owner', photoURL: 'https://img/alice.png' }],
    ['users/bob', { displayName: 'Bob DeptHead' }],
    ['users/carol', { displayName: 'Carol Media' }],
    ['users/dave', { displayName: 'Dave OtherDept' }],
    ['users/eve', { displayName: 'Eve ExternalGuest' }],
    ['users/frank', { displayName: 'Frank OrgAdmin' }],
    ['users/itadmin', { displayName: 'Ivy ITAdmin' }],
    ['users/stranger', { displayName: 'Sam Stranger' }],
    ['users/teacher', { displayName: 'Prof Taylor' }],
    ['users/student1', { displayName: 'Stu One' }],
    ['organizations/org1', {
      id: 'org1',
      name: 'Grace Media Church',
      creatorId: 'alice',
      admins: ['frank'],
      itAdminUids: ['alice', 'itadmin'],
      staffUids: ['frank'],
      ministries: [
        { id: 'dept_media', name: 'Media', headUids: ['bob'] },
        { id: 'dept_music', name: 'Music', headUids: ['dave'] },
      ],
    }],
    ['orgMemberships/m_bob', { orgId: 'org1', userId: 'bob', status: 'ACTIVE', ministryIds: ['dept_media'], ministryRoles: [{ ministryId: 'dept_media', roleKey: 'DEPT_HEAD' }] }],
    ['orgMemberships/m_carol', { orgId: 'org1', userId: 'carol', status: 'ACTIVE', ministryIds: ['dept_media'], ministryRoles: [] }],
    ['orgMemberships/m_dave', { orgId: 'org1', userId: 'dave', status: 'ACTIVE', ministryIds: ['dept_music'], ministryRoles: [] }],
    ['orgMemberships/m_frank', { orgId: 'org1', userId: 'frank', status: 'ACTIVE', role: 'ADMIN', ministryIds: [] }],
    ['businessPages/biz1', { id: 'biz1', businessName: 'Apex Bakery', ownerId: 'alice' }],
    ['businessPages/biz1/private/staff', { staffUids: ['carol'], staffSeats: { carol: { role: 'STAFF' } } }],
    ['classrooms/cls1', { id: 'cls1', title: 'Biology 101', ownerId: 'teacher' }],
    ['classrooms/cls1/private/roster', { enrolledStudents: ['student1'] }],
  ]);

  const gcsBlobs = new Map<string, Buffer>();
  const scanned: string[] = [];
  let t = 1_700_000_000_000;
  let seq = 0;

  const deps: ProductionRoomsDeps = {
    caller: async req => {
      const h = req.headers.authorization;
      if (!h?.startsWith('Bearer ')) return null;
      return { uid: h.slice(7) };
    },
    get: async p => {
      const v = docs.get(p);
      return v ? structuredClone(v) : null;
    },
    set: async (p, d) => {
      docs.set(p, structuredClone(d));
      return true;
    },
    patch: async (p, d) => {
      const cur = docs.get(p) || {};
      docs.set(p, { ...cur, ...structuredClone(d) });
      return true;
    },
    create: async (col, d) => {
      const id = `${col}_${++seq}`;
      docs.set(`${col}/${id}`, { ...structuredClone(d), id });
      return id;
    },
    remove: async p => {
      docs.delete(p);
      return true;
    },
    query: async (col, filters, limit = 500) => {
      const prefix = `${col}/`;
      const out: Array<{ id: string; data: Doc }> = [];
      for (const [key, val] of docs.entries()) {
        if (!key.startsWith(prefix)) continue;
        const rest = key.slice(prefix.length);
        if (rest.includes('/')) continue;
        const ok = filters.every(f => {
          if (f.op === 'ARRAY_CONTAINS') return Array.isArray(val[f.field]) && val[f.field].includes(f.value);
          return val[f.field] === f.value;
        });
        if (ok) out.push({ id: rest, data: structuredClone(val) });
        if (out.length >= limit) break;
      }
      return out;
    },
    capBytes: async () => opts?.capBytes ?? 10 * 1024 ** 3,
    b2Enabled: () => false,
    s3: () => null,
    gcsUpload: async (objectPath, data) => {
      gcsBlobs.set(objectPath, Buffer.from(data));
      return true;
    },
    gcsHeadSize: async objectPath => gcsBlobs.get(objectPath)?.length ?? null,
    triggerScan: async assetId => { scanned.push(assetId); },
    now: () => (t += 1000),
    newId: () => `id_${++seq}`,
  };

  const app = express();
  app.use('/api/production-rooms', createProductionRoomsRouter(deps));

  async function request(method: string, path: string, uid: string | null, body?: any, rawContentType?: string) {
    const server = app.listen(0);
    try {
      const port = (server.address() as AddressInfo).port;
      const headers: Record<string, string> = {};
      if (uid) headers.Authorization = `Bearer ${uid}`;
      let payload: any;
      if (rawContentType) {
        headers['Content-Type'] = rawContentType;
        payload = body;
      } else if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
        payload = JSON.stringify(body);
      }
      const res = await fetch(`http://127.0.0.1:${port}/api/production-rooms/${path}`, { method, headers, body: payload });
      return { status: res.status, body: (await res.json()) as any };
    } finally {
      server.close();
    }
  }

  const advanceClock = (ms: number) => { t += ms; };

  return { docs, deps, gcsBlobs, scanned, request, advanceClock };
}

test('policy: deterministic default IDs, titles, and deep links', () => {
  const u1 = defaultProductionRoomId('user', 'alice');
  assert.equal(u1, 'pr_def_user_alice');
  assert.equal(defaultProductionRoomId('org', 'org1', 'department', 'dept_media'), 'pr_def_org_org1_department_dept_media');
  assert.equal(defaultProductionRoomTitle({ ownerScopeKind: 'org', ownerLabel: 'Grace', subgroupKind: 'department', subgroupLabel: 'Media' }), 'Media Production Room');

  const link = buildProductionRoomLink('pr_1', 'ASSETS', 'asset_9');
  assert.equal(link, 'prodroom:pr_1:ASSETS:asset_9');
  assert.deepEqual(parseProductionRoomLink(link), { roomId: 'pr_1', tab: 'ASSETS', itemId: 'asset_9' });
  assert.equal(parseProductionRoomLink('content-hq:asset_9'), null);
});

test('policy: INVITE_ONLY isolates private room from uninvited org admins & subgroup members', () => {
  const { docs } = createWorld();
  const org = docs.get('organizations/org1')!;
  const members = ['m_bob', 'm_carol', 'm_dave', 'm_frank'].map(k => docs.get(`orgMemberships/${k}`)!);

  const inv = resolveProductionRoomRoster({
    ownerScopeKind: 'org',
    ownerScopeId: 'org1',
    ownerUid: 'alice',
    subgroupKind: 'department',
    subgroupId: 'dept_media',
    visibility: 'INVITE_ONLY',
    invitedUids: ['eve'],
    org,
    orgMembers: members,
  });

  // Owner + dept head (bob) + invited external guest (eve) ONLY.
  assert.deepEqual(inv.memberUids, ['alice', 'bob', 'eve']);
  assert.equal(inv.memberUids.includes('carol'), false, 'uninvited dept member stays out until widened');
  assert.equal(inv.memberUids.includes('frank'), false, 'uninvited org admin stays out of private room');

  // Widening to SUBGROUP brings in carol (Media dept) but NOT dave (Music dept) or frank.
  const sub = resolveProductionRoomRoster({
    ownerScopeKind: 'org',
    ownerScopeId: 'org1',
    ownerUid: 'alice',
    subgroupKind: 'department',
    subgroupId: 'dept_media',
    visibility: 'SUBGROUP',
    invitedUids: ['eve'],
    org,
    orgMembers: members,
  });
  assert.deepEqual(sub.memberUids, ['alice', 'bob', 'carol', 'eve']);
  assert.equal(sub.memberUids.includes('dave'), false);

  // Governance check: org IT Admin (itadmin) can audit/read for governance, regular admin (frank) cannot.
  const room = { visibility: 'INVITE_ONLY' as const, ownerUid: 'alice', ownerScopeKind: 'org' as const, ownerScopeId: 'org1', memberUids: inv.memberUids, leadUids: inv.leadUids };
  assert.equal(canReadProductionRoom('itadmin', room, org), true);
  assert.equal(canGovernProductionRoomStorage('itadmin', room, org), true);
  assert.equal(canReadProductionRoom('frank', room, org), false);
  assert.equal(canManageProductionRoom('frank', room, org), false);
});

test('policy: PUBLIC room lets strangers read/join discussion without allowing uploads', () => {
  const room = {
    visibility: 'PUBLIC' as const,
    ownerUid: 'alice',
    ownerScopeKind: 'user' as const,
    ownerScopeId: 'alice',
    memberUids: ['alice', 'eve'],
    leadUids: ['alice'],
  };
  assert.equal(canReadProductionRoom('stranger', room), true);
  assert.equal(canCollaborateInProductionRoom('stranger', room), false);
  assert.equal(canCollaborateInProductionRoom('eve', room), true);
});

test('policy: alert fan-out excludes actor and respects per-member alertPrefs', () => {
  const alerts = buildProductionRoomAlerts({
    room: {
      id: 'pr_1',
      title: 'Media Room',
      memberUids: ['alice', 'bob', 'carol', 'eve'],
      alertPrefs: { carol: 'MUTED', eve: 'MENTIONS_AND_REVIEWS' },
    },
    kind: 'RECORDING_SAVED',
    actorUid: 'alice',
    actorName: 'Alice',
    itemTitle: 'Sunday_Intro.webm',
    itemId: 'a1',
    durationSec: 135,
  }, 1000);

  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].userId, 'bob');
  assert.match(alerts[0].message, /2m 15s/);
  assert.equal(alerts[0].link, 'prodroom:pr_1:ASSETS:a1');

  // High-priority REVIEW_REQUESTED still reaches MENTIONS_AND_REVIEWS (eve) but not MUTED (carol).
  const rev = buildProductionRoomAlerts({
    room: {
      id: 'pr_1',
      title: 'Media Room',
      memberUids: ['alice', 'bob', 'carol', 'eve'],
      alertPrefs: { carol: 'MUTED', eve: 'MENTIONS_AND_REVIEWS' },
    },
    kind: 'REVIEW_REQUESTED',
    actorUid: 'alice',
    actorName: 'Alice',
    itemTitle: 'Sunday_Intro.webm',
    itemId: 'a1',
  }, 1000);
  assert.deepEqual(rev.map(r => r.userId).sort(), ['bob', 'eve']);
});

test('routes: default room provisioning, private invites, guest upload against owner quota, and 413 over-cap', async () => {
  const w = createWorld({ capBytes: 1000 });

  // 1. Alice ensures her personal default Production Room (born INVITE_ONLY).
  const def = await w.request('POST', 'ensure-default', 'alice', { ownerScopeKind: 'user', ownerScopeId: 'alice' });
  assert.equal(def.status, 200);
  assert.equal(def.body.room.id, 'pr_def_user_alice');
  assert.equal(def.body.room.visibility, 'INVITE_ONLY');
  assert.ok(w.docs.get(`chat_rooms/${def.body.room.chatRoomId}`), 'dedicated chat room provisioned');
  assert.ok(w.docs.get(`collab_projects/${def.body.room.defaultBoardId}`), 'default Tela board provisioned');

  // 2. Uninvited stranger gets 403.
  const denied = await w.request('GET', 'pr_def_user_alice', 'stranger');
  assert.equal(denied.status, 403);

  // 3. Alice invites external guest Eve.
  const inv = await w.request('POST', 'pr_def_user_alice/invites', 'alice', { uids: ['eve'] });
  assert.equal(inv.status, 200);
  assert.deepEqual(inv.body.room.memberUids, ['alice', 'eve']);

  // 4. Eve uploads a 400-byte video recording via server_proxy (since user/{alice} storage is owner-locked).
  const begin = await w.request('POST', 'pr_def_user_alice/assets/begin', 'eve', {
    name: 'Intro_Take_1.webm',
    mime: 'video/webm',
    size: 400,
    origin: 'RECORDING_VIDEO',
    recordingDurationSec: 45,
  });
  assert.equal(begin.status, 200);
  assert.equal(begin.body.transport, 'server_proxy');

  const putBytes = await w.request('PUT', `pr_def_user_alice/assets/${begin.body.uploadId}/bytes`, 'eve', Buffer.alloc(400, 1), 'video/webm');
  assert.equal(putBytes.status, 200);

  const done = await w.request('POST', `pr_def_user_alice/assets/${begin.body.uploadId}/complete`, 'eve', {});
  assert.equal(done.status, 200);
  assert.equal(done.body.asset.productionRoomId, 'pr_def_user_alice');
  assert.equal(done.body.asset.scopeId, 'alice', 'billed against room owner storage');
  assert.equal(done.body.asset.access, 'restricted');
  assert.deepEqual(done.body.asset.accessUids, ['alice', 'eve']);
  assert.equal(w.scanned.includes(done.body.asset.id), true, 'malware scan triggered');

  // Alice got an alert naming Eve + the recording!
  const aliceNotifs = [...w.docs.values()].filter(d => d.userId === 'alice' && d.link?.includes(done.body.asset.id));
  assert.equal(aliceNotifs.length, 1);
  assert.match(aliceNotifs[0].message, /Eve ExternalGuest.*45s.*Intro_Take_1\.webm/);

  // 5. Eve tries to upload 700 more bytes (400 + 700 = 1100 > 1000 cap) → 413 OVER_CAP!
  const overCap = await w.request('POST', 'pr_def_user_alice/assets/begin', 'eve', {
    name: 'Too_Big.mp4',
    mime: 'video/mp4',
    size: 700,
  });
  assert.equal(overCap.status, 413);
  assert.equal(overCap.body.code, 'OVER_CAP');

  // 6. Switch room to PUBLIC: stranger can READ assets, CANNOT upload!
  const pub = await w.request('PATCH', 'pr_def_user_alice', 'alice', { visibility: 'PUBLIC' });
  assert.equal(pub.status, 200);
  const strangerRead = await w.request('GET', 'pr_def_user_alice/assets', 'stranger');
  assert.equal(strangerRead.status, 200);
  assert.equal(strangerRead.body.assets.length, 1);
  const strangerUpload = await w.request('POST', 'pr_def_user_alice/assets/begin', 'stranger', { name: 'spam.png', mime: 'image/png', size: 10 });
  assert.equal(strangerUpload.status, 403);
});

test('routes: org department room widening + automatic revocation on departure + 60s alert collapse', async () => {
  const w = createWorld();

  // Media dept head Bob opens Media Department's default room (born INVITE_ONLY).
  const def = await w.request('POST', 'ensure-default', 'bob', {
    ownerScopeKind: 'org',
    ownerScopeId: 'org1',
    subgroupKind: 'department',
    subgroupId: 'dept_media',
  });
  assert.equal(def.status, 200);
  const roomId = def.body.room.id;
  assert.equal(def.body.room.memberUids.includes('carol'), false);

  // Bob widens visibility to SUBGROUP → Carol (Media dept) gains access, Dave (Music dept) does not.
  const wide = await w.request('PATCH', roomId, 'bob', { visibility: 'SUBGROUP' });
  assert.equal(wide.status, 200);
  assert.equal(wide.body.room.memberUids.includes('carol'), true);
  assert.equal(wide.body.room.memberUids.includes('dave'), false);

  // Carol uploads 2 graphics within 60 seconds → Bob gets ONE collapsed alert ("added 2 files")!
  for (const fname of ['LowerThird_1.png', 'LowerThird_2.png']) {
    const b = await w.request('POST', `${roomId}/assets/begin`, 'carol', { name: fname, mime: 'image/png', size: 120 });
    assert.equal(b.status, 200);
    w.gcsBlobs.set(b.body.storagePath, Buffer.alloc(120, 2));
    const c = await w.request('POST', `${roomId}/assets/${b.body.uploadId}/complete`, 'carol', {});
    assert.equal(c.status, 200);
  }
  const bobUploadAlerts = [...w.docs.values()].filter(d => d.userId === 'bob' && d.batchKey === `pr_upload:${roomId}:carol`);
  assert.equal(bobUploadAlerts.length, 1, 'rapid uploads within 60s collapsed into one notification');
  assert.match(bobUploadAlerts[0].message, /added 2 files/);

  // Carol leaves the Media department → rebuild/sync revokes her from room, chat, and all room orgAssets!
  w.docs.set('orgMemberships/m_carol', { orgId: 'org1', userId: 'carol', status: 'ACTIVE', ministryIds: [] });
  const org = w.docs.get('organizations/org1')!;
  const members = ['m_bob', 'm_carol', 'm_dave', 'm_frank'].map(k => w.docs.get(`orgMemberships/${k}`)!);
  const syncedCount = await syncProductionRoomsForOrg('org1', org, members, w.deps);
  assert.equal(syncedCount, 1);

  const roomAfter = w.docs.get(`productionRooms/${roomId}`)!;
  assert.equal(roomAfter.memberUids.includes('carol'), false, 'carol removed from room');
  const chatAfter = w.docs.get(`chat_rooms/${roomAfter.chatRoomId}`)!;
  assert.equal(chatAfter.participants.includes('carol'), false, 'carol removed from room chat');
  const roomAssets = [...w.docs.entries()].filter(([k, d]) => k.startsWith('orgAssets/') && d.productionRoomId === roomId).map(([, d]) => d);
  assert.equal(roomAssets.length, 2);
  for (const a of roomAssets) {
    assert.equal(a.accessUids.includes('carol'), false, 'carol removed from room asset accessUids');
    assert.equal(a.hqWriteUids.includes('carol'), false, 'carol removed from room asset hqWriteUids');
  }
});

test('routes: classroom & business rooms + extra project rooms + Tela board creation', async () => {
  const w = createWorld();

  // Classroom teacher opens Biology 101 default room and widens to SUBGROUP (enrolled students).
  const clsDef = await w.request('POST', 'ensure-default', 'teacher', {
    ownerScopeKind: 'user',
    ownerScopeId: 'teacher',
    subgroupKind: 'classroom',
    subgroupId: 'cls1',
  });
  assert.equal(clsDef.status, 200);
  const clsRoomId = clsDef.body.room.id;
  await w.request('PATCH', clsRoomId, 'teacher', { visibility: 'SUBGROUP' });
  const studentGet = await w.request('GET', clsRoomId, 'student1');
  assert.equal(studentGet.status, 200);
  assert.equal(studentGet.body.canCollaborate, true);

  // Student creates an additional Tela board inside the classroom room → teacher gets alerted!
  const boardRes = await w.request('POST', `${clsRoomId}/boards`, 'student1', { name: 'Lab Diagram Board' });
  assert.equal(boardRes.status, 200);
  assert.ok(w.docs.get(`collab_projects/${boardRes.body.board.id}`));

  // Business owner creates an extra project-specific Production Room.
  const extra = await w.request('POST', '', 'alice', {
    ownerScopeKind: 'business',
    ownerScopeId: 'biz1',
    title: 'Holiday Promo Shoot',
    visibility: 'ORG_MEMBERS',
  });
  assert.equal(extra.status, 200);
  assert.equal(extra.body.room.isDefault, false);
  assert.deepEqual(extra.body.room.memberUids, ['alice', 'carol']);
});

test('routes: version stacking by invited guest, zero-copy HQ asset linking, and per-member alert mute', async () => {
  const w = createWorld();
  const def = await w.request('POST', 'ensure-default', 'alice', { ownerScopeKind: 'user', ownerScopeId: 'alice' });
  const roomId = def.body.room.id;
  await w.request('POST', `${roomId}/invites`, 'alice', { uids: ['eve'] });

  // Upload v1 as Alice.
  const b1 = await w.request('POST', `${roomId}/assets/begin`, 'alice', { name: 'Script.pdf', mime: 'application/pdf', size: 200 });
  w.gcsBlobs.set(b1.body.storagePath, Buffer.alloc(200, 1));
  const c1 = await w.request('POST', `${roomId}/assets/${b1.body.uploadId}/complete`, 'alice', {});
  assert.equal(c1.status, 200);
  const assetId = c1.body.asset.id;

  // Invited guest Eve uploads v2 via replaceAssetId → bumps versionCount, resets scanStatus, alerts Alice!
  const b2 = await w.request('POST', `${roomId}/assets/begin`, 'eve', {
    name: 'Script_v2.pdf',
    mime: 'application/pdf',
    size: 250,
    replaceAssetId: assetId,
    changeNote: 'Tightened intro dialogue',
  });
  assert.equal(b2.status, 200);
  assert.equal(b2.body.transport, 'server_proxy');
  await w.request('PUT', `${roomId}/assets/${b2.body.uploadId}/bytes`, 'eve', Buffer.alloc(250, 3), 'application/pdf');
  const c2 = await w.request('POST', `${roomId}/assets/${b2.body.uploadId}/complete`, 'eve', {});
  assert.equal(c2.status, 200);
  assert.equal(c2.body.asset.versionCount, 2);
  assert.equal(c2.body.asset.scanStatus, 'PENDING');
  const v2Alerts = [...w.docs.values()].filter(d => d.userId === 'alice' && /uploaded v2/.test(String(d.message || '')));
  assert.equal(v2Alerts.length, 1);

  // Zero-copy link of an existing Content HQ asset in Alice's scope succeeds; cross-scope fails 403.
  w.docs.set('orgAssets/hq_own', { id: 'hq_own', scopeKind: 'user', scopeId: 'alice', name: 'Logo.png', sizeBytes: 500 });
  w.docs.set('orgAssets/hq_other', { id: 'hq_other', scopeKind: 'org', scopeId: 'org1', name: 'Secret.pdf', sizeBytes: 500 });
  const linkOk = await w.request('POST', `${roomId}/assets/link`, 'eve', { assetId: 'hq_own' });
  assert.equal(linkOk.status, 200);
  assert.deepEqual(linkOk.body.linkedAssetIds, ['hq_own']);
  const linkBad = await w.request('POST', `${roomId}/assets/link`, 'eve', { assetId: 'hq_other' });
  assert.equal(linkBad.status, 403);

  // Alice mutes room alerts → Eve's board checkpoint alert does not notify Alice.
  const mute = await w.request('PATCH', `${roomId}/alert-prefs`, 'alice', { level: 'MUTED' });
  assert.equal(mute.status, 200);
  const beforeCount = [...w.docs.values()].filter(d => d.userId === 'alice' && d.link?.startsWith(`prodroom:${roomId}`)).length;
  const nRes = await w.request('POST', `${roomId}/notify`, 'eve', { kind: 'BOARD_CHECKPOINT', itemTitle: 'Storyboard' });
  assert.equal(nRes.status, 200);
  assert.equal(nRes.body.delivered, 0);
  const afterCount = [...w.docs.values()].filter(d => d.userId === 'alice' && d.link?.startsWith(`prodroom:${roomId}`)).length;
  assert.equal(afterCount, beforeCount);
});

