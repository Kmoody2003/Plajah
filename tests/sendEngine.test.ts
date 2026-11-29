import test from 'node:test';
import assert from 'node:assert/strict';
import {
  runSend, buildJobs, SpeedMeter, loadResume, saveResume, fileSig, defaultConcurrency, formatRate, formatEta,
  RESUME_KEY, SendAbortError, type SendPlanFile, type SignedPart,
} from '../services/drive/sendEngine';

const MB = 1024 * 1024;
const blob = (n: number) => new Blob([new Uint8Array(n)]);
const noSleep = async () => {};

function fakeStorage() {
  let inFlight = 0, peak = 0;
  const puts: string[] = [];
  const signCalls: Array<{ fileId: string; parts: number[] }> = [];
  return {
    get peak() { return peak; }, puts, signCalls,
    sign: async (fileId: string, parts: number[]): Promise<SignedPart[]> => {
      signCalls.push({ fileId, parts });
      return parts.map(n => ({ partNumber: n, url: `https://b2/${fileId}/${n}?v=${signCalls.length}` }));
    },
    put: async (part: SignedPart, body: Blob, onBytes: (n: number) => void) => {
      inFlight++; peak = Math.max(peak, inFlight);
      await new Promise(r => setTimeout(r, 2));
      onBytes(body.size);
      inFlight--;
      puts.push(part.url);
      return `"etag-${part.url.split('/').slice(-2).join('-').split('?')[0]}"`;
    },
  };
}

test('one shared pool runs parts of every file in parallel, up to the limit', async () => {
  const s = fakeStorage();
  const files: SendPlanFile[] = [
    { fileId: 'big', size: 40 * MB, mode: 'multipart', partSize: 5 * MB, parts: 8 },
    { fileId: 'small', size: 1 * MB, mode: 'single' },
  ];
  const out = await runSend({ files, bodies: [blob(40 * MB), blob(MB)], concurrency: 6 }, { put: s.put, sign: s.sign, sleep: noSleep });
  assert.equal(s.peak, 6);
  assert.equal(s.puts.length, 9);
  assert.deepEqual(out.big.map(p => p.partNumber), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(out.small, undefined); // single files need no complete list
  // Parts are signed in batches, not one call per part.
  assert.equal(s.signCalls.filter(c => c.fileId === 'big').length, 1);
});

test('a failed part retries with a freshly signed link; progress and speed are reported', async () => {
  const s = fakeStorage();
  let failed = false;
  const stats: number[] = [];
  let t = 0;
  const out = await runSend({
    files: [{ fileId: 'f1', size: 10 * MB, mode: 'multipart', partSize: 5 * MB, parts: 2 }],
    bodies: [blob(10 * MB)], concurrency: 2,
    onStats: st => stats.push(st.sentBytes),
  }, {
    sign: s.sign, sleep: noSleep, now: () => (t += 500),
    put: async (part, body, onBytes, sig) => {
      if (part.partNumber === 2 && !failed) { failed = true; throw new Error('storage said 403'); }
      return s.put(part, body, onBytes);
    },
  });
  assert.equal(out.f1.length, 2);
  assert.ok(s.signCalls.length >= 2, 'expired link was re-signed');
  assert.equal(stats.at(-1), 10 * MB);
});

test('gives up after the retries and says so', async () => {
  await assert.rejects(runSend({
    files: [{ fileId: 'f1', size: MB, mode: 'single' }], bodies: [blob(MB)], maxRetries: 2,
  }, { sign: fakeStorage().sign, sleep: noSleep, put: async () => { throw new Error('network error'); } }), /after 3 tries/);
});

test('resume: finished parts are skipped; only the rest go up', async () => {
  const s = fakeStorage();
  const files: SendPlanFile[] = [{ fileId: 'f1', size: 20 * MB, mode: 'multipart', partSize: 5 * MB, parts: 4 }];
  const out = await runSend({ files, bodies: [blob(20 * MB)], done: { f1: { 1: '"a"', 2: '"b"' } } }, { put: s.put, sign: s.sign, sleep: noSleep });
  assert.equal(s.puts.length, 2);
  assert.deepEqual(out.f1.map(p => p.etag).slice(0, 2), ['"a"', '"b"']);
  assert.deepEqual(buildJobs(files, { f1: { 1: 'x', 2: 'x', 3: 'x', 4: 'x' } }), []);
});

test('waits for the network to come back instead of failing', async () => {
  const s = fakeStorage();
  let online = false, waited = 0;
  await runSend({ files: [{ fileId: 'f1', size: MB, mode: 'single' }], bodies: [blob(MB)] }, {
    put: s.put, sign: s.sign, sleep: noSleep,
    isOnline: () => online,
    waitOnline: async () => { waited++; online = true; },
  });
  assert.equal(waited, 1);
  assert.equal(s.puts.length, 1);
});

test('stop: an aborted send rejects with SendAbortError', async () => {
  const ctl = new AbortController();
  const p = runSend({ files: [{ fileId: 'f1', size: 10 * MB, mode: 'multipart', partSize: 5 * MB, parts: 2 }], bodies: [blob(10 * MB)], signal: ctl.signal }, {
    sign: fakeStorage().sign, sleep: noSleep,
    put: (_p, _b, _o, sig) => new Promise((_, rej) => sig.addEventListener('abort', () => rej(new SendAbortError()))),
  });
  ctl.abort();
  await assert.rejects(p, SendAbortError);
});

test('resume record matches only the same files and form, and expires', () => {
  const mem = new Map<string, string>();
  const kv = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
  const sig = [fileSig({ name: 'a.mov', size: 5, lastModified: 1 })];
  const now = 1_000_000;
  saveResume(kv, { transferId: 'tr_x', shareExpiresAt: now + 7 * 86_400_000, savedAt: now, sig, optsKey: 'k', files: [], done: {} });
  assert.equal(loadResume(kv, sig, 'k', now + 1000)?.transferId, 'tr_x');
  assert.equal(loadResume(kv, sig, 'other', now), null);
  assert.equal(loadResume(kv, ['b|5|1'], 'k', now), null);
  assert.equal(loadResume(kv, sig, 'k', now + 25 * 3600_000), null);
  saveResume(kv, null);
  assert.equal(mem.has(RESUME_KEY), false);
});

test('speed meter, concurrency defaults and labels', () => {
  const m = new SpeedMeter();
  m.sample(0, 0);
  m.sample(1000, 100 * MB);
  assert.equal(Math.round(m.rate / MB), 100);
  assert.equal(defaultConcurrency({ userAgent: 'Windows NT' }), 8);
  assert.equal(defaultConcurrency({ userAgent: 'iPhone' }), 4);
  assert.equal(defaultConcurrency({ connection: { saveData: true } }), 2);
  assert.equal(formatRate(125_000_000), '1.0 Gbps');
  assert.equal(formatRate(12_500_000), '100 Mbps');
  assert.equal(formatEta(90), '2 min left');
  assert.equal(formatEta(null), 'working out time left…');
});
