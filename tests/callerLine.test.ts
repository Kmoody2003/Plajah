import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { DeskRules } from '../services/callers/desk';
import { createCallerLineRouter, LINE_ALIVE_MS, lineRoom, type CallerLineDeps } from '../routes/callerLine';
import { liveInputsOnAir } from '../services/ambo/callerAudio';
import type { LiveStack } from '../services/ambo/showModel';

function decodeJwtPayload(jwt: string): Record<string, any> {
  const parts = jwt.split('.');
  assert.equal(parts.length, 3);
  return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
}

test('DeskRules: callers stay silent until taken on Program or Voice-on-air', () => {
  const r = new DeskRules();
  r.join('c:alice');
  r.join('c:bob');
  assert.equal(r.live('c:alice'), false);
  assert.equal(r.audible('c:alice'), false);

  // Cueing does not call program(); taking on switcher puts Alice on air
  r.program('switcher', ['c:alice']);
  assert.equal(r.live('c:alice'), true);
  assert.equal(r.audible('c:alice'), true);
  assert.equal(r.audible('c:bob'), false);

  // Switching away silences Alice again
  r.program('switcher', []);
  assert.equal(r.live('c:alice'), false);
  assert.equal(r.audible('c:alice'), false);

  // Stage and switcher can both be active; leaving one desk keeps the other on air
  r.program('stage', ['c:alice']);
  r.program('switcher', ['c:alice']);
  r.deskGone('switcher');
  assert.equal(r.audible('c:alice'), true);
  r.deskGone('stage');
  assert.equal(r.audible('c:alice'), false);

  // Voice-on-air puts audio through without picture
  r.setVoice('c:bob', true);
  assert.equal(r.voice('c:bob'), true);
  assert.equal(r.liveHere('c:bob'), true);
  assert.equal(r.audible('c:bob'), true);
  r.setVoice('c:bob', false);
  assert.equal(r.audible('c:bob'), false);
});

test('DeskRules: private solo talk and on-air never overlap, and leaving clears everything', () => {
  const r = new DeskRules();
  r.join('c:alice');
  r.join('c:bob');

  // Solo works while off-air and keeps caller silent on program
  assert.equal(r.setSolo('c:alice'), true);
  assert.equal(r.solo, 'c:alice');
  assert.equal(r.audible('c:alice'), false);

  // Taking Alice live on Program immediately ends the private talk
  r.program('switcher', ['c:alice']);
  assert.equal(r.solo, null);
  assert.equal(r.audible('c:alice'), true);

  // Cannot start solo with a caller who is live locally or on a teammate's desk
  assert.equal(r.setSolo('c:alice'), false);
  r.elsewhere('p:teammate', ['c:bob']);
  assert.equal(r.live('c:bob'), true);
  assert.equal(r.liveHere('c:bob'), false);
  assert.equal(r.audible('c:bob'), false);
  assert.equal(r.setSolo('c:bob'), false);

  // Teammate taking Bob off air allows solo again; teammate taking Bob live ends solo
  r.elsewhere('p:teammate', []);
  assert.equal(r.setSolo('c:bob'), true);
  r.elsewhere('p:teammate', ['c:bob']);
  assert.equal(r.solo, null);

  // Leaving clears solo, voice, and desk state
  r.elsewhere('p:teammate', null);
  r.setVoice('c:bob', true);
  r.leave('c:bob');
  assert.equal(r.callers.has('c:bob'), false);
  assert.equal(r.voice('c:bob'), false);
  assert.equal(r.live('c:bob'), false);
  assert.equal(r.audible('c:bob'), false);
});

test('liveInputsOnAir: extracts only LIVE layers with inputIds', () => {
  const stack: LiveStack = {
    background: { content: { kind: 'LIVE', inputId: 'caller:user_u1:alice' } } as any,
    media: { content: { kind: 'IMAGE', url: 'x.jpg' } } as any,
    pip: { content: { kind: 'LIVE', inputId: 'caller:user_u1:alice' } } as any,
    overlay: { content: { kind: 'LIVE', inputId: 'switcher:pgm' } } as any,
  };
  assert.deepEqual(liveInputsOnAir(stack).sort(), ['caller:user_u1:alice', 'switcher:pgm']);
  assert.deepEqual(liveInputsOnAir({}), []);
});

test('callerLine router: open/close, heartbeat expiry, auth, minor/block/ban gates, signed roles', async () => {
  let clock = 1_700_000_000_000;
  const docs = new Map<string, Record<string, any>>();
  const removedCalls: Array<{ room: string; identity: string }> = [];
  const blocked = new Set<string>(['blocked-user']);

  const deps: CallerLineDeps = {
    verify: async (tok) => (tok.startsWith('u:') ? tok.slice(2) : null),
    get: async (path) => (docs.has(path) ? structuredClone(docs.get(path)!) : null),
    patch: async (path, data) => {
      docs.set(path, { ...(docs.get(path) ?? {}), ...data });
      return true;
    },
    user: async (uid) => {
      if (uid === 'kid') return { name: 'Kid', isChild: true };
      if (uid === 'ghost') return null;
      return { name: `User ${uid}`, isChild: false };
    },
    canRun: async (uid, kind, id) => (kind === 'user' && id === uid) || (kind === 'org' && id === 'org1' && uid === 'prod'),
    mine: async (uid) => [{ kind: 'user', id: uid, name: 'My profile' }, ...(uid === 'prod' ? [{ kind: 'org' as const, id: 'org1', name: 'Detroit Org' }] : [])],
    blockedFor: async (uid) => (blocked.has(uid) ? new Set(['prod']) : new Set()),
    livekit: () => ({ url: 'wss://lk.example.test', apiKey: 'devkey', apiSecret: 'super-secret-signing-key-32-chars!!' }),
    removeFromRoom: async (room, identity) => { removedCalls.push({ room, identity }); },
    now: () => clock,
  };

  const app = express();
  app.use('/api/caller-line', createCallerLineRouter(deps));
  const srv = await new Promise<ReturnType<typeof app.listen>>((res) => {
    const s = app.listen(0, '127.0.0.1', () => res(s));
  });
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/caller-line`;
  const req = async (path: string, opts?: { token?: string; body?: object }) => {
    const r = await fetch(`${base}${path}`, {
      method: opts?.body ? 'POST' : 'GET',
      headers: {
        ...(opts?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(opts?.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      },
      body: opts?.body ? JSON.stringify(opts.body) : undefined,
    });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };

  try {
    // /mine requires sign-in and lists runnable pages
    assert.equal((await req('/mine')).status, 401);
    const mine = await req('/mine', { token: 'u:prod' });
    assert.equal(mine.status, 200);
    assert.equal(mine.body.lines.length, 2);

    // Closed line status + caller refused with 409
    assert.deepEqual((await req('/org/org1')).body, { open: false, title: '' });
    assert.equal((await req('/org/org1/call', { token: 'u:caller1', body: {} })).status, 409);

    // Producer can join desk BEFORE opening the line; non-team gets 403
    assert.equal((await req('/org/org1/desk', { token: 'u:caller1', body: {} })).status, 403);
    const desk = await req('/org/org1/desk', { token: 'u:prod', body: {} });
    assert.equal(desk.status, 200);
    assert.match(desk.body.identity, /^p:prod:/);
    const deskPayload = decodeJwtPayload(desk.body.token);
    assert.equal(deskPayload.video.room, lineRoom('org', 'org1'));
    assert.equal(JSON.parse(deskPayload.metadata).role, 'producer');

    // Non-team cannot open; team opens with title
    assert.equal((await req('/org/org1/open', { token: 'u:caller1', body: { title: 'Hi' } })).status, 403);
    assert.equal((await req('/org/org1/open', { token: 'u:prod', body: { title: 'Town Hall Q&A' } })).status, 200);
    assert.deepEqual((await req('/org/org1')).body, { open: true, title: 'Town Hall Q&A' });

    // Child, missing profile, and blocked callers are refused
    assert.equal((await req('/org/org1/call', { token: 'u:kid', body: {} })).status, 403);
    assert.equal((await req('/org/org1/call', { token: 'u:ghost', body: {} })).status, 403);
    assert.equal((await req('/org/org1/call', { token: 'u:blocked-user', body: {} })).status, 403);

    // Allowed adult caller gets signed caller token
    const call = await req('/org/org1/call', { token: 'u:caller1', body: {} });
    assert.equal(call.status, 200);
    assert.equal(call.body.identity, 'c:caller1');
    const callPayload = decodeJwtPayload(call.body.token);
    assert.equal(callPayload.video.room, lineRoom('org', 'org1'));
    assert.equal(JSON.parse(callPayload.metadata).role, 'caller');

    // Remove caller kicks from room and enforces 24h ban; rejects non-caller identities
    assert.equal((await req('/org/org1/remove', { token: 'u:prod', body: { identity: 'p:prod:abc' } })).status, 400);
    const rem = await req('/org/org1/remove', { token: 'u:prod', body: { identity: 'c:caller1' } });
    assert.equal(rem.status, 200);
    assert.deepEqual(removedCalls, [{ room: lineRoom('org', 'org1'), identity: 'c:caller1' }]);
    assert.equal((await req('/org/org1/call', { token: 'u:caller1', body: {} })).status, 403);

    // Heartbeat expiry auto-closes the line
    clock += LINE_ALIVE_MS + 1;
    assert.deepEqual((await req('/org/org1')).body, { open: false, title: '' });
    assert.equal((await req('/org/org1/call', { token: 'u:caller2', body: {} })).status, 409);

    // Reopen then explicit close
    assert.equal((await req('/org/org1/open', { token: 'u:prod', body: { title: 'Part 2' } })).status, 200);
    assert.equal((await req('/org/org1/close', { token: 'u:prod', body: {} })).status, 200);
    assert.deepEqual((await req('/org/org1')).body, { open: false, title: '' });
  } finally {
    await new Promise<void>((res) => srv.close(() => res()));
  }
});
