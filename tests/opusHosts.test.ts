import assert from 'node:assert/strict';
import { test } from 'node:test';
import { composeWorkIntroAnnouncement, composeWorkOutroAnnouncement } from '../services/opus/broadcastHost';
import { CONCERT_HALLS } from '../services/opus/concertVenues';
import { HALL_PLACES, HOST_SHIFT_MS, OPUS_HOSTS, WORK_LINES, allLinesFor, opusHostAt, spokenOf } from '../services/opus/hostCast';
import { MASTERWORK_CATALOG, buildMasterworkById } from '../services/opus/repertoireCatalog';
import { HOST_CLIPS } from '../services/opus/hostVoiceLines';

test('six hosts, changing every two hours', () => {
  const start = Date.UTC(2026, 11, 3);
  assert.equal(OPUS_HOSTS.length, 6);
  const day = Array.from({ length: 12 }, (_, i) => opusHostAt(start + i * HOST_SHIFT_MS).id);
  day.forEach((id, i) => i && assert.notEqual(id, day[i - 1]));
  assert.equal(new Set(day).size, 6);
  assert.equal(opusHostAt(start).id, opusHostAt(start + HOST_SHIFT_MS - 1).id);
});

test('every catalog work and concert hall has recorded wording', () => {
  for (const w of MASTERWORK_CATALOG) assert.ok(WORK_LINES[w.id], w.id);
  for (const id of Object.keys(CONCERT_HALLS)) assert.ok(HALL_PLACES[id], id);
});

test('recorded wording has no digits and fits one recording per host', () => {
  for (const host of OPUS_HOSTS) {
    const spoken = allLinesFor(host).map(spokenOf);
    for (const line of spoken) assert.doesNotMatch(line, /\d/, `${host.id}: ${line}`);
    assert.ok(spoken.join(' [pause 2s] ').length < 9800, host.id);
  }
});

test('announcements are built only from the lines their host records', () => {
  const work = buildMasterworkById('pd-debussy-clair-de-lune');
  for (let i = 0; i < 6; i++) {
    const now = i * HOST_SHIFT_MS;
    const host = opusHostAt(now);
    const shown = allLinesFor(host).map((l) => l.text);
    for (const a of [
      composeWorkIntroAnnouncement(work, work.venue, i, 'red-rocks-canyon', now),
      composeWorkOutroAnnouncement(work, work.venue, buildMasterworkById('pd-bach-air'), undefined, now),
    ]) {
      assert.equal(a.presenter, host.name);
      let rest = a.text;
      for (const line of [...shown].sort((x, y) => y.length - x.length)) rest = rest.split(line).join('');
      assert.equal(rest.trim(), '', `${host.id}: ${a.text}`);
    }
  }
});

test('every line of every host has a recording, so no announcement is silent', () => {
  for (const host of OPUS_HOSTS) {
    for (const line of allLinesFor(host)) assert.ok(HOST_CLIPS[`${host.id}|${spokenOf(line)}`], `${host.id}: ${spokenOf(line)}`);
  }
});
