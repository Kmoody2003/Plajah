// ACE Music v1 Flash local client — body, discovery and the session/event/wav loop against a fake service.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFlashSessionBody, findFlashInstaller, flashInstallCommand, flashPlatform, flashSessionId, pickFlashInstaller, probeAceFlash, readFlashEvents, retakeAceFlash, runAceFlash } from '../services/melos/generation/aceMusicFlash';

const ID = '71e7e6b03f0445e683e8959004475084';
const BASE = 'http://127.0.0.1:23765';

test('body sends only what the person set', () => {
  assert.deepEqual(buildFlashSessionBody({ caption: '  Synth pop, bright female vocal ' }), { caption: 'Synth pop, bright female vocal', streaming: false });
  const b = buildFlashSessionBody({ caption: 'x', lyrics: '[Verse]\nhi', duration: 9999, seed: 42, bpm: 118, keyscale: 'Bb major', timesignature: 4, abc: true });
  assert.equal(b.duration, 600); assert.equal(b.seed, 42); assert.equal(b.bpm, 118); assert.equal(b.keyscale, 'B♭ major');
  assert.equal(b.timesignature, 4); assert.equal(b.abc, true); assert.equal(b.lyrics, '[Verse]\nhi');
  const n = buildFlashSessionBody({ caption: 'x', seed: -1, bpm: 5, timesignature: 4.5 });
  assert.equal('seed' in n, false); assert.equal('bpm' in n, false); assert.equal('timesignature' in n, false);
  assert.throws(() => buildFlashSessionBody({ caption: '   ' }));
});

test('session ids are checked', () => {
  assert.equal(flashSessionId({ id: ID }), ID);
  assert.throws(() => flashSessionId({ id: '../../etc' }));
  assert.throws(() => flashSessionId({}));
});

test('events advance since, read seconds, errors and seed', () => {
  const r = readFlashEvents({ status: 'running', events: [
    { seq: 3, event: 'metadata', seed: 7, bpm: 120 },
    { seq: 4, event: 'audio', start: 0, end: 480000, sample_rate: 48000 },
  ] }, 0);
  assert.equal(r.since, 5); assert.equal(r.seconds, 10); assert.equal(r.seed, 7); assert.equal(r.stage, 'audio');
  const f = readFlashEvents({ status: 'failed', events: [{ seq: 9, event: 'error', message: 'out of memory' }] }, 5);
  assert.equal(f.error, 'out of memory'); assert.equal(f.status, 'failed');
});

function fakeService(opts: { identity?: unknown; failAt?: number } = {}) {
  let polls = 0; const seen: string[] = [];
  const f = (async (input: URL | string, init?: RequestInit) => {
    const url = new URL(String(input)); seen.push(`${init?.method || 'GET'} ${url.pathname}${url.search}`);
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } });
    if (url.pathname === '/api/identity') return json(opts.identity ?? { service: 'acemusic', version: '0.1.0' });
    if (url.pathname === '/api/info') return json({ readiness: 'ready', busy: false, flash_precision: '4-bit', audio_device: 'gpu' });
    if (url.pathname === '/api/sessions' && init?.method === 'POST') return json({ id: ID, status: 'running' });
    if (url.pathname === `/api/sessions/${ID}/retake`) return json({ id: ID.replace(/^7/, '8'), status: 'running' });
    if (url.pathname.endsWith('/events')) {
      polls++;
      if (opts.failAt === polls) return json({ status: 'failed', events: [{ seq: polls, event: 'error', message: 'boom' }] });
      return json(polls < 2 ? { status: 'running', events: [{ seq: 0, event: 'dit' }] }
        : { status: 'complete', events: [{ seq: 1, event: 'audio', start: 0, end: 96000, sample_rate: 48000 }] });
    }
    if (url.pathname.endsWith('/wav')) return new Response(new Uint8Array([82, 73, 70, 70, 0, 0]), { headers: { 'Content-Type': 'audio/wav' } });
    return json({ error: 'unknown' }, 404);
  }) as typeof fetch;
  return { f, seen };
}

test('probe accepts only an acemusic service', async () => {
  const ok = await probeAceFlash(BASE, fakeService().f);
  assert.equal(ok?.readiness, 'ready'); assert.equal(ok?.precision, '4-bit');
  assert.equal(await probeAceFlash(BASE, fakeService({ identity: { service: 'something-else' } }).f), null);
});

test('run creates a session, polls until complete, fetches the wav', async () => {
  const { f, seen } = fakeService();
  const stages: string[] = [];
  const take = await runAceFlash({ caption: 'lofi hip-hop', duration: 2 }, { baseUrl: BASE, fetchImpl: f, pollMs: 1, progress: t => stages.push(t) });
  assert.equal(take.sessionId, ID); assert.equal(take.seconds, 2); assert.equal(take.audio.size, 6);
  assert.ok(seen.includes(`GET /api/sessions/${ID}/events?since=1`), seen.join('\n'));
  assert.ok(stages.includes('Rendering the music…'));
});

test('a failed song surfaces the service error', async () => {
  await assert.rejects(runAceFlash({ caption: 'x' }, { baseUrl: BASE, fetchImpl: fakeService({ failAt: 1 }).f, pollMs: 1 }), /boom/);
});

test('retake follows the new session', async () => {
  const { f } = fakeService();
  const take = await retakeAceFlash(ID, 30, { baseUrl: BASE, fetchImpl: f, pollMs: 1 });
  assert.notEqual(take.sessionId, ID);
  await assert.rejects(retakeAceFlash('nope', 1, { baseUrl: BASE, fetchImpl: f }));
});

const DL = 'https://github.com/ACE-Music/ACE-Music-V1-Flash/releases/download/v0.1.0/';
const RELEASE = { tag_name: 'v0.1.0', assets: [
  { name: 'ACE.Music_0.1.0_x64_en-US.msi', browser_download_url: DL + 'ACE.Music_0.1.0_x64_en-US.msi', size: 291e6 },
  { name: 'ACE.Music_0.1.0_x64-setup.exe', browser_download_url: DL + 'ACE.Music_0.1.0_x64-setup.exe', size: 292e6, digest: 'sha256:' + 'c'.repeat(64) },
  { name: 'ACE.Music_0.1.0_aarch64.dmg', browser_download_url: DL + 'ACE.Music_0.1.0_aarch64.dmg', size: 9e6 },
  { name: 'ACE.Music_0.1.0_amd64.AppImage', browser_download_url: 'https://evil.example/ACE.Music_0.1.0_amd64.AppImage', size: 85e6 },
] };

test('platform from the browser', () => {
  assert.equal(flashPlatform({ platform: 'Win32', userAgent: 'Mozilla/5.0 (Windows NT 10.0)' }), 'windows');
  assert.equal(flashPlatform({ platform: 'MacIntel', userAgent: 'Macintosh' }), 'mac');
  assert.equal(flashPlatform({ platform: 'Linux x86_64', userAgent: 'X11; Linux' }), 'linux');
  assert.equal(flashPlatform({ platform: 'Linux armv8', userAgent: 'Android 14' }), 'other');
  assert.equal(flashInstallCommand('other'), null);
  assert.match(flashInstallCommand('windows')!, /install\.ps1 \| iex$/);
});

test('installer comes only from the official GitHub release', () => {
  const win = pickFlashInstaller(RELEASE, 'windows')!;
  assert.equal(win.name, 'ACE.Music_0.1.0_x64-setup.exe'); assert.equal(win.version, '0.1.0'); assert.equal(win.sha256, 'c'.repeat(64));
  assert.equal(pickFlashInstaller(RELEASE, 'mac')!.name, 'ACE.Music_0.1.0_aarch64.dmg');
  assert.equal(pickFlashInstaller(RELEASE, 'linux'), null); // off-site URL refused
  assert.equal(pickFlashInstaller(RELEASE, 'other'), null);
});

test('falls back to the releases page when GitHub cannot be reached', async () => {
  const down = (async () => { throw new Error('offline'); }) as any;
  assert.equal((await findFlashInstaller('windows', down)).url, 'https://github.com/ACE-Music/ACE-Music-V1-Flash/releases/latest');
  const ok = (async () => new Response(JSON.stringify(RELEASE), { status: 200 })) as any;
  assert.equal((await findFlashInstaller('windows', ok)).url, DL + 'ACE.Music_0.1.0_x64-setup.exe');
});
