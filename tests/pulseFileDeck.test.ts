import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import http from 'node:http';
import {
  addTracksToDeck,
  buildEqualPowerCurve,
  clearFileDeck,
  createFileDeckState,
  equalPowerCrossfadeGains,
  formatDeckTime,
  isSupportedAudioFilename,
  normalizedDuplicateStem,
  onFileTrackEnded,
  onLiveTrackBoundary,
  parseDeckPreferences,
  parseTrackTitleFromFilename,
  pickNextDeckTrack,
  removeTrackFromDeck,
  reorderTrackInDeck,
  serializeDeckPreferences,
  setFileDeckMode,
  setFileDeckSettings,
  type FileDeckTrack,
} from '../services/pulse/fileDeck';
import {
  LocalDeckRegistry,
  isLoopbackAddress,
  parseByteRange,
} from '../services/pulse/localDeckScan';
import { createPulseDeckRouter } from '../routes/pulseDeck';

function mkTrack(id: string, filename: string, sizeBytes = 1000): FileDeckTrack {
  return {
    id,
    title: parseTrackTitleFromFilename(filename),
    filename,
    url: `blob:test/${id}`,
    sourceKind: 'blob',
    sizeBytes,
    addedAt: 1000,
  };
}

test('filename filtering, parsing, and duplicate stem detection', () => {
  assert.equal(isSupportedAudioFilename('apex elohim.mp3'), true);
  assert.equal(isSupportedAudioFilename('TRACK_01.FLAC'), true);
  assert.equal(isSupportedAudioFilename('readme.txt'), false);
  assert.equal(parseTrackTitleFromFilename('03 - dark_rodeo_mix.mp3'), 'dark rodeo mix');
  assert.equal(normalizedDuplicateStem('apex elohim.mp3'), normalizedDuplicateStem('apex elohim 2.mp3'));
  assert.equal(normalizedDuplicateStem('apex elohim.mp3'), normalizedDuplicateStem('apex elohim (1).mp3'));
  assert.equal(formatDeckTime(0), '0:00');
  assert.equal(formatDeckTime(125.9), '2:05');
});

test('add, dedupe, reorder, remove, and clear tracks cleanly', () => {
  let state = createFileDeckState();
  const res = addTracksToDeck(
    state,
    [
      mkTrack('a', 'apex elohim.mp3', 4_200_000),
      mkTrack('a2', 'apex elohim 2.mp3', 4_200_000),
      mkTrack('b', 'rodeo.wav', 8_100_000),
      mkTrack('c', 'ignore.png', 500),
    ],
    { dedupeBySizeAndStem: true },
  );
  assert.equal(res.added, 2);
  assert.equal(res.skippedDuplicates, 1);
  assert.deepEqual(res.state.tracks.map((t) => t.id), ['a', 'b']);
  assert.equal(res.state.currentTrackId, 'a');

  state = reorderTrackInDeck(res.state, 'b', -1);
  assert.deepEqual(state.tracks.map((t) => t.id), ['b', 'a']);

  state = removeTrackFromDeck(state, 'a');
  assert.deepEqual(state.tracks.map((t) => t.id), ['b']);
  assert.equal(state.currentTrackId, 'b');

  state = clearFileDeck(state);
  assert.equal(state.tracks.length, 0);
  assert.equal(state.currentTrackId, null);
  assert.equal(state.activeSource, 'live-pulse');
});

test('interleave mode switches to file deck every N live Pulse tracks and returns cleanly', () => {
  let state = createFileDeckState({ mode: 'interleave', interleaveEvery: 2 });
  state = addTracksToDeck(state, [
    mkTrack('t1', 'one.mp3', 1001),
    mkTrack('t2', 'two.mp3', 1002),
    mkTrack('t3', 'three.mp3', 1003),
  ]).state;

  // 1st live boundary: counter increments 0 -> 1, stay on Live Pulse
  const b1 = onLiveTrackBoundary(state);
  assert.equal(b1.shouldSwitchToFile, false);
  assert.equal(b1.state.liveTracksSinceFile, 1);
  assert.equal(b1.state.activeSource, 'live-pulse');

  // 2nd live boundary: triggers file deck track t1
  const b2 = onLiveTrackBoundary(b1.state);
  assert.equal(b2.shouldSwitchToFile, true);
  assert.equal(b2.nextTrack?.id, 't1');
  assert.equal(b2.state.activeSource, 'file-deck');
  assert.equal(b2.state.liveTracksSinceFile, 0);

  // When file track ends in interleave mode, return cleanly to live Pulse
  const endRes = onFileTrackEnded(b2.state);
  assert.equal(endRes.action, 'return-to-live');
  assert.equal(endRes.state.activeSource, 'live-pulse');
  assert.equal(endRes.state.playing, false);

  // Next cycle (2 live tracks later) advances to t2
  const b3 = onLiveTrackBoundary(endRes.state);
  const b4 = onLiveTrackBoundary(b3.state);
  assert.equal(b4.shouldSwitchToFile, true);
  assert.equal(b4.nextTrack?.id, 't2');
});

test('folder-only mode advances continuously across files and shuffle avoids immediate repeats', () => {
  let state = createFileDeckState({ mode: 'folder-only', shuffle: true, loop: true });
  state = addTracksToDeck(state, [
    mkTrack('t1', 'one.mp3', 1001),
    mkTrack('t2', 'two.mp3', 1002),
    mkTrack('t3', 'three.mp3', 1003),
  ]).state;

  state = { ...state, activeSource: 'file-deck', currentTrackId: 't1', recentIds: ['t1'] };
  const r1 = onFileTrackEnded(state, { rng: () => 0 });
  assert.equal(r1.action, 'play-next-file');
  assert.notEqual(r1.nextTrack?.id, 't1');

  const r2 = onFileTrackEnded(r1.state, { rng: () => 0 });
  assert.equal(r2.action, 'play-next-file');
  assert.notEqual(r2.nextTrack?.id, r1.nextTrack?.id);
  assert.notEqual(r2.nextTrack?.id, 't1');

  // Non-looping sequential mode stops cleanly after last track
  const nonLoop = setFileDeckSettings(setFileDeckMode(state, 'folder-only'), { shuffle: false, loop: false });
  const atEnd = { ...nonLoop, currentTrackId: 't3' };
  assert.equal(pickNextDeckTrack(atEnd, { direction: 1 }), null);
  const endNonLoop = onFileTrackEnded(atEnd);
  assert.equal(endNonLoop.action, 'return-to-live');
});

test('equal-power crossfade preserves unity power across [0..1] and preferences round-trip safely', () => {
  for (const t of [0, 0.15, 0.5, 0.85, 1]) {
    const { outGain, inGain } = equalPowerCrossfadeGains(t);
    assert.ok(Math.abs(outGain * outGain + inGain * inGain - 1) < 1e-6);
  }
  const up = buildEqualPowerCurve(0, 0.9, 32);
  assert.ok(Math.abs(up[0] - 0) < 1e-5);
  assert.ok(Math.abs(up[up.length - 1] - 0.9) < 1e-5);

  const down = buildEqualPowerCurve(1, 0, 32);
  assert.ok(Math.abs(down[0] - 1) < 1e-5);
  assert.ok(Math.abs(down[down.length - 1] - 0) < 1e-5);

  const st = createFileDeckState({ mode: 'folder-only', interleaveEvery: 3, shuffle: true, loop: false, crossfadeSec: 6, gain: 0.8 });
  const raw = serializeDeckPreferences(st);
  assert.ok(!raw.includes('blob:'));
  const parsed = parseDeckPreferences(raw);
  assert.equal(parsed.mode, 'folder-only');
  assert.equal(parsed.interleaveEvery, 3);
  assert.equal(parsed.shuffle, true);
  assert.equal(parsed.loop, false);
  assert.equal(parsed.crossfadeSec, 6);
  assert.equal(parsed.gain, 0.8);
});

test('LocalDeckRegistry scans audio files safely, deduplicates identical copies, and parses byte ranges', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-deck-test-'));
  try {
    const payloadA = Buffer.from('ID3-FAKE-AUDIO-DATA-0123456789');
    const payloadB = Buffer.from('RIFF-WAVE-AUDIO-DATA-9876543210-EXTRA');
    fs.writeFileSync(path.join(dir, 'apex elohim.mp3'), payloadA);
    fs.writeFileSync(path.join(dir, 'apex elohim 2.mp3'), payloadA);
    fs.writeFileSync(path.join(dir, '02_rodeo_sub.wav'), payloadB);
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'not audio');

    const reg = new LocalDeckRegistry('/api/pulse/deck/stream');
    const scan = reg.registerFolder(dir, { dedupeBySizeAndStem: true });
    assert.equal(scan.tracks.length, 2);
    assert.equal(scan.skippedDuplicates, 1);
    assert.ok(scan.tracks.every((t) => t.url.startsWith(`/api/pulse/deck/stream/${scan.token}/`)));

    const first = reg.resolveStreamFile(scan.token, scan.tracks[0].id);
    assert.ok(first);
    assert.equal(reg.resolveStreamFile('../etc', scan.tracks[0].id), null);
    assert.equal(reg.resolveStreamFile(scan.token, '../../secret'), null);

    assert.deepEqual(parseByteRange('bytes=0-9', 30), { start: 0, end: 9 });
    assert.deepEqual(parseByteRange('bytes=10-', 30), { start: 10, end: 29 });
    assert.deepEqual(parseByteRange('bytes=-5', 30), { start: 25, end: 29 });
    assert.equal(parseByteRange('bytes=50-60', 30), 'unsatisfiable');
    assert.equal(isLoopbackAddress('127.0.0.1'), true);
    assert.equal(isLoopbackAddress('::ffff:127.0.0.1'), true);
    assert.equal(isLoopbackAddress('203.0.113.5'), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

async function withServer(
  router: express.Router,
  fn: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const app = express();
  app.use('/api/pulse/deck', express.json({ limit: '4kb' }), router);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('createPulseDeckRouter enforces prod/loopback walls and streams HTTP 206 byte ranges', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-deck-route-'));
  try {
    const audioBytes = Buffer.from('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    fs.writeFileSync(path.join(dir, 'test_track.mp3'), audioBytes);

    // 1. Disabled in production -> 403
    await withServer(createPulseDeckRouter({ defaultDir: dir, allowLocalFs: false }), async (base) => {
      const r = await fetch(`${base}/api/pulse/deck/default`);
      assert.equal(r.status, 403);
    });

    // 2. Non-loopback client -> 403
    await withServer(createPulseDeckRouter({ defaultDir: dir, allowLocalFs: true, isLoopback: () => false }), async (base) => {
      const r = await fetch(`${base}/api/pulse/deck/default`);
      assert.equal(r.status, 403);
    });

    // 3. Loopback dev mode -> scans & streams 206 Range + blocks unknown/traversal IDs
    await withServer(createPulseDeckRouter({ defaultDir: dir, allowLocalFs: true }), async (base) => {
      const scanRes = await fetch(`${base}/api/pulse/deck/default`);
      assert.equal(scanRes.status, 200);
      const scan = (await scanRes.json()) as any;
      assert.equal(scan.tracks.length, 1);

      const rangeRes = await fetch(`${base}${scan.tracks[0].url}`, {
        headers: { Range: 'bytes=10-19' },
      });
      assert.equal(rangeRes.status, 206);
      assert.equal(rangeRes.headers.get('content-range'), `bytes 10-19/${audioBytes.length}`);
      assert.equal(await rangeRes.text(), 'ABCDEFGHIJ');

      const badRes = await fetch(`${base}/api/pulse/deck/stream/deadbeefdeadbeef/..%2Ftest_track.mp3`);
      assert.equal(badRes.status, 404);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
