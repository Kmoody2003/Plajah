import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Career, emptyCareer, ME } from '../src/career/career';
import { Story, emptyStory, CHAPTERS, storyContract } from '../src/career/story';
import { emptyTour, LEVEL_XP } from '../src/garage/festTour';

const mk = () => { const career = emptyCareer(), tour = emptyTour(), st = new Story(emptyStory(), () => {}); return { career, tour, st, snap: () => ({ career, tour }) }; };

test('a chapter needs both halves', () => {
  const w = mk();
  w.career.licences.club = 'bronze' as never;
  assert.equal(w.st.check(w.snap()).length, 0, 'career goal alone does not close it');
  w.tour.xp.road = LEVEL_XP[1];
  const out = w.st.check(w.snap());
  assert.equal(out.length, 1);
  assert.equal(out[0].chapter.id, 'garage');
  assert.equal(w.st.chapter?.id, 'rhys');
});

test('beating a rival and watching a set closes chapter 2 with a team offer', () => {
  const w = mk();
  w.career.licences.club = 'bronze' as never; w.tour.xp.road = LEVEL_XP[1]; w.st.check(w.snap());
  w.st.note({ kind: 'round', series: 'club', order: ['costa', ME, 'rhys'] }, w.snap());
  assert.equal(w.st.save.beat.rhys, 1);
  assert.equal(w.st.save.best.club, 2);
  const out = w.st.note({ kind: 'tour', e: { kind: 'show', channel: 'blue-lantern', key: 'x' } }, w.snap());
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].reward.offer, { team: 'bluelantern', series: 'club' });
  const k = storyContract(out[0].reward.offer!)!;
  assert.equal(k.story, true);
  assert.ok(k.salary > 0);
});

test('earlier work closes several chapters at once', () => {
  const w = mk();
  w.career.licences.club = 'bronze' as never;
  for (const d of ['road', 'street', 'dirt', 'skill', 'showcase', 'culture'] as const) w.tour.xp[d] = LEVEL_XP[2];
  w.st.note({ kind: 'round', series: 'club', order: [ME, 'rhys'] }, w.snap());
  w.st.note({ kind: 'tour', e: { kind: 'show', channel: 'blue-lantern', key: 'y' } }, w.snap());
  const out = w.st.note({ kind: 'season', summary: { series: 'club', no: 1, pos: 2, points: 100, wins: 1, podiums: 3, champion: 'x', team: null } }, w.snap());
  assert.deepEqual(out.map((o) => o.chapter.id), ['odessa']);
  assert.equal(w.st.save.done, 3);
});

test('the Apex chapter needs Halloran beaten in the Apex series, not elsewhere', () => {
  const w = mk();
  w.st.save.done = CHAPTERS.length - 1;
  w.tour.finaleWon = true;
  assert.equal(w.st.note({ kind: 'round', series: 'gt', order: [ME, 'halloran'] }, w.snap()).length, 0);
  assert.equal(w.st.note({ kind: 'round', series: 'apex', order: [ME, 'halloran'] }, w.snap()).length, 1);
  assert.ok(w.st.finished);
});

test('story offers survive signing another offer and the end of a season', () => {
  const save = emptyCareer();
  const c = new Career(save, () => {});
  c.addOffer(storyContract({ team: 'chora', series: 'touring' })!);
  save.offers.push({ team: 'ironport', series: 'club', salary: 600, target: 3 });
  assert.equal(c.addOffer(storyContract({ team: 'chora', series: 'touring' })!), false, 'no duplicates');
  c.sign(1);
  assert.equal(save.contract?.team, 'ironport');
  assert.deepEqual(save.offers.map((o) => o.team), ['chora']);
});
