// Plajah Plan — work intent, the scout, and the Post Man calendar bridge.
//   npx tsx --test tests/planIntent.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { characterNames, inferWorkKit, inferWorkKits, musicFacts, songCount, songTitles, workTitle } from '../services/plan/intent';
import { planDocsFor, projectIdFor, scout } from '../services/plan/scout';
import { calEventsToChips, calSourceKey, planTasksToCalEvents, type CalEventLike } from '../services/plan/calendarBridge';
import { blankProject, blankTask, emptyPlanState, sanitizeProject, type PlanState } from '../services/plan/model';

const NOW = new Date(2026, 11, 1, 9, 0); // Tue 1 Dec 2026, 9am
const at = (d: number, h = 10) => new Date(2026, 11, d, h, 0).getTime();
const ev = (id: string, title: string, day: number, extra: Partial<CalEventLike> = {}): CalEventLike =>
  ({ id, title, start: at(day), end: at(day, 11), allDay: false, layer: 'mine', ...extra });

test('story + characters → Tela script, character bible and a Fabula project', () => {
  const k = inferWorkKit({ title: 'Write the screenplay "Night Harbor" and develop characters', notes: 'characters: Mara, Eli and Warden' })!;
  assert.equal(k.id, 'story');
  assert.equal(k.projectName, 'Night Harbor');
  assert.deepEqual(k.seed.characters, ['Mara', 'Eli', 'Warden']);
  assert.deepEqual(k.launches.map(l => l.kind), ['tela-screenplay', 'tela-characters', 'fabula-project']);
  assert.ok(k.confidence >= 0.75);
  const chars = k.tasks.find(t => /characters/i.test(t.title))!;
  assert.deepEqual(chars.checklist, ['Mara: want, wound, voice', 'Eli: want, wound, voice', 'Warden: want, wound, voice']);
});

test('a novel opens a manuscript, not a screenplay', () => {
  const k = inferWorkKit({ title: 'Work on my novel' })!;
  assert.equal(k.id, 'story');
  assert.equal(k.launches[0].kind, 'tela-manuscript');
});

test('song → Chora song with key, tempo and lyrics on the staff pad', () => {
  const k = inferWorkKit({ title: 'Write song "Glass House"', notes: 'in D minor, 84 bpm, 6/8 gospel\nlyrics: I built a house of glass' })!;
  assert.equal(k.id, 'song');
  assert.equal(k.launches[0].kind, 'chora-song');
  assert.equal(k.seed.key, 'D minor');
  assert.equal(k.seed.tempo, 84);
  assert.equal(k.seed.timeSignature, '6/8');
  assert.equal(k.seed.genre, 'gospel');
  assert.equal(k.seed.lyrics, 'I built a house of glass');
});

test('album → one production with every song idea started (named, counted or default)', () => {
  const named = inferWorkKit({ title: 'Album session: Kingdom Come', notes: 'songs: Rise, Undertow, Glass House' })!;
  assert.equal(named.id, 'album');
  assert.deepEqual(named.seed.songs, ['Rise', 'Undertow', 'Glass House']);
  assert.equal(named.projectName, 'Kingdom Come');
  assert.equal(named.launches.length, 1);
  assert.equal(named.launches[0].kind, 'chora-album');
  const counted = inferWorkKit({ title: 'Start recording the EP — six songs' })!;
  assert.equal(counted.seed.songs!.length, 6);
  const ep = inferWorkKit({ title: 'Produce the EP' })!;
  assert.equal(ep.seed.songs!.length, 5);
  assert.equal(songCount('ten tracks'), 10);
  assert.deepEqual(songTitles('- Rise\n- Fall\n- Again'), ['Rise', 'Fall', 'Again']);
});

test('other kinds of work', () => {
  assert.equal(inferWorkKit({ title: 'Prep Sunday sermon on Psalm 23' })!.id, 'sermon');
  assert.equal(inferWorkKit({ title: 'Draw the floor plan for the basement remodel' })!.launches[0].kind, 'build-project');
  assert.equal(inferWorkKit({ title: 'Write lesson plan: fractions' })!.id, 'lesson');
  assert.equal(inferWorkKit({ title: 'Edit the music video' })!.launches[0].kind, 'fabula-project');
  assert.equal(inferWorkKit({ title: 'Record podcast episode 12' })!.id, 'podcast');
  assert.equal(inferWorkKit({ title: 'Design the Easter flyer' })!.id, 'print');
});

test('going to things is not work to set up', () => {
  assert.equal(inferWorkKit({ title: 'Listening party for the new album' }), null);
  assert.equal(inferWorkKit({ title: 'Concert tickets — Kirk Franklin' }), null);
  assert.equal(inferWorkKit({ title: 'Dentist' }), null);
  assert.deepEqual(inferWorkKits({ title: 'Lunch with Dana' }), []);
});

test('titles and names', () => {
  assert.equal(workTitle('Write the story called Night Harbor', 'story'), 'Night Harbor');
  assert.equal(workTitle('Write song', 'song'), 'New song');
  assert.deepEqual(characterNames('develop Mara and Eli tonight'), ['Mara', 'Eli']);
  assert.deepEqual(musicFacts('key: Bb, 120bpm'), { key: 'Bb', tempo: 120 });
});

test('scout: own upcoming events only, once per event, recurring series once', () => {
  const state = emptyPlanState();
  const events = [
    ev('e1', 'Write song "Glass House"', 3),
    ev('e1', 'Write song "Glass House"', 10),                       // next occurrence of the same series
    ev('e2', 'Album release: someone else', 4, { layer: 'releases' }), // others' releases never set up work
    ev('e3', 'Write the screenplay', 90),                              // past the horizon
    ev('e4', 'Dentist', 5),
  ];
  const finds = scout({ events, state, now: NOW, uid: 'u1' });
  assert.equal(finds.length, 1);
  assert.equal(finds[0].key, 'cal:e1');
  assert.equal(finds[0].from.when, '2026-12-03');
  assert.ok(finds[0].auto);
});

test('scout: a set-up (or deleted) project means never again; tasks without a project are read too', () => {
  const st: PlanState = emptyPlanState();
  const p = blankProject('u1', { sourceKey: 'cal:e1', deleted: true });
  st.projects[p.id] = p;
  const t = blankTask('u1', { title: 'Outline the novel', dueDate: '2026-12-08' });
  st.tasks[t.id] = t;
  const finds = scout({ events: [ev('e1', 'Write song', 3)], state: st, now: NOW, uid: 'u1' });
  assert.deepEqual(finds.map(f => f.key), [`task:${t.id}`]);
  const docs = planDocsFor(finds[0], 'u1', st, NOW.getTime());
  assert.equal(docs.tasks[0].id, t.id, 'the meeting/quick-add task joins the new project');
  assert.equal(docs.tasks[0].projectId, docs.project.id);
});

test('planDocsFor: dated back from the event, never already late, same id on every device', () => {
  const [f] = scout({ events: [ev('e9', 'Write the screenplay "Night Harbor"', 4)], state: emptyPlanState(), now: NOW, uid: 'u1' });
  const a = planDocsFor(f, 'u1', emptyPlanState(), NOW.getTime());
  const b = planDocsFor(f, 'u1', emptyPlanState(), NOW.getTime() + 5000);
  assert.equal(a.project.id, b.project.id);
  assert.equal(a.project.id, projectIdFor('u1', 'cal:e9'));
  assert.equal(a.project.sourceKey, 'cal:e9');
  assert.ok(a.tasks.every(t => t.dueDate! >= '2026-12-01'), 'no task due before today');
  assert.equal(a.tasks.at(-1)!.dueDate, '2026-12-04');
  assert.ok(a.tasks.some(t => t.source?.id?.endsWith(':fabula')), 'tasks remember which app they belong to');
  // the server keeps source + links
  const saved = sanitizeProject({ ...a.project, links: [{ app: 'tela', kind: 'tela-screenplay', id: 'tela_1_abc', label: 'Script', params: { docId: 'tela_1_abc' } }] }, 'u1');
  assert.equal(saved!.sourceKey, 'cal:e9');
  assert.equal(saved!.links![0].params!.docId, 'tela_1_abc');
});

test('bridge: Plan tasks ⇄ Post Man calendar', () => {
  const p = blankProject('u1', { name: 'Night Harbor' });
  const timed = blankTask('u1', { title: 'Draft', dueDate: '2026-12-04', dueTime: '14:30', projectId: p.id });
  const allDay = blankTask('u1', { title: 'Outline', dueDate: '2026-12-03' });
  const done = blankTask('u1', { title: 'Old', dueDate: '2026-12-03', status: 'done' });
  const other = blankTask('u2', { title: 'Not mine', dueDate: '2026-12-03' });
  const evs = planTasksToCalEvents([timed, allDay, done, other], [p], 'u1');
  assert.equal(evs.length, 2);
  const d = evs.find(e => e.title === 'Draft')!;
  assert.equal(d.layer, 'plan');
  assert.equal(d.allDay, false);
  assert.equal(new Date(d.start).getHours(), 14);
  assert.equal(d.kindLabel, 'Plan · Night Harbor');
  assert.equal(evs.find(e => e.title === 'Outline')!.allDay, true);
  const chips = calEventsToChips([ev('x', 'Write song', 3), ev('y', 'Someone’s album', 3, { layer: 'releases' }), { ...ev('z', 'Choir', 2), layer: 'google' }]);
  assert.deepEqual(chips.map(c => c.id), ['z', 'x']);
  assert.equal(chips[1].time, '10:00');
  assert.equal(calSourceKey({ id: 'ev 1/2' }), 'cal:ev_1_2');
});
