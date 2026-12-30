import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { better, fingerprint, folderOf, judge, onlyTimes, receiptPath, shipped, whyNot } from '../scripts/games/gameCheck';

const limits = { 'menu s': { max: 60, time: true }, 'ready %': { min: 85 }, errors: { max: 0 } };
test('limits, and what was not measured fails', () => {
  assert.ok(judge({ 'menu s': 60, 'ready %': 85, errors: 0 }, limits).every((v) => v.ok)); assert.deepEqual(judge({ 'menu s': 61, errors: 1 }, limits).map((v) => v.ok), [false, false, false]);
  assert.ok(onlyTimes(judge({ 'menu s': 90, 'ready %': 90, errors: 0 }, limits), limits)); assert.ok(!onlyTimes(judge({ 'menu s': 90, 'ready %': 10, errors: 0 }, limits), limits)); assert.ok(!onlyTimes(judge({ 'menu s': null, 'ready %': 90, errors: 0 }, limits), limits));
  assert.deepEqual(better({ 'menu s': 50, errors: 0 }, { 'menu s': 70, errors: 2 }, limits), { 'menu s': 50, errors: 2 });
});
test('a game is published only as it was checked', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'check-')), w = (f: string, t: string) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), t); };
  try {
    fs.mkdirSync(path.join(root, 'games')); assert.equal(whyNot('g', root), null); w('games/g/playkit.test-run.json', '{"packages":["g-long"]}'); w('public/games/g/play/a.js', '1'); assert.equal(folderOf('g-long', root), 'g'); assert.equal(folderOf('x', root), 'x'); assert.match(whyNot('g', root)!, /has not been/);
    const r = (passed: boolean) => w(receiptPath('g'), JSON.stringify({ game: 'g', passed, failed: ['menu s 90'], files: fingerprint(shipped('g').map((p) => path.join(root, p).replace(/\\/g, '/'))) }));
    r(false); assert.match(whyNot('g', root)!, /failed .*menu s 90/); r(true); assert.equal(whyNot('g', root), null); w('public/games/g/play/a.js', '2'); assert.match(whyNot('g', root)!, /built again/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
