// The real Museion routes over an in-memory store, with made-up example papers. Lab only.
import express from 'express';
import type { PlanKit } from '../../services/museion/planLink';
import { createMuseumRouter } from '../../routes/museum';
import { createMuseionRouter, type MuseionStore } from '../../routes/museion';

export async function createLabApi() {
  const db = new Map<string, { data: any; v: number }>();
  const under = (c: string) => [...db].filter(([p]) => p.startsWith(`${c}/`)).map(([p, d]) => ({ id: p.split('/')[1], data: d.data }));
  const store: MuseionStore = {
    get: async p => { const d = db.get(p); return d ? { data: structuredClone(d.data), updateTime: String(d.v) } : null; },
    commit: async ws => {
      if (ws.some(w => (w.mustNotExist && db.has(w.path)) || (w.updateTime && String(db.get(w.path)?.v) !== w.updateTime))) return { ok: false, conflict: true };
      for (const w of ws) db.set(w.path, { data: structuredClone(w.mask ? { ...db.get(w.path)?.data, ...w.data } : w.data), v: (db.get(w.path)?.v ?? 0) + 1 });
      return { ok: true, conflict: false };
    },
    find: async (c, f, v) => under(c).filter(x => x.data[f] === v),
    latest: async (c, f, n) => under(c).sort((a, b) => b.data[f] - a.data[f]).slice(0, n),
  };
  const names: Record<string, string> = { you: 'Lab Visitor', ada: 'Example Author A', ben: 'Example Reviewer B', cy: 'Example Reviewer C' };
  // Plan's own rules over an in-memory store.
  const rows = new Map<string, any>();
  const plan: PlanKit = { orgs: { org: async () => null, membership: async () => null, orgsOf: async () => [] }, store: {
    get: async p => structuredClone(rows.get(p) ?? null), set: async (p, d) => { rows.set(p, structuredClone(d)); return true; }, remove: async p => rows.delete(p),
    query: async (c, f, v, op) => [...rows].filter(([p, d]) => p.startsWith(`${c}/`) && (op === 'ARRAY_CONTAINS' ? (d[f] ?? []).includes(v) : d[f] === v)).map(([, d]) => structuredClone(d)),
  } };
  const app = express();
  app.use(createMuseumRouter({}));
  app.use(createMuseionRouter({ store, plan, verify: async t => ({ uid: t, isAnonymous: false, email: `${t}@example.edu`, emailVerified: true }), txt: async h => [...db].flatMap(([k, d]) => (k.startsWith('museionCampuses/') ? d.data.domains.filter((x: any) => `_plajah.${x.name}` === h).map((x: any) => x.code) : [])) /* the lab pretends every record was added */, nameOf: async u => names[u] ?? null, isChild: async () => false }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as any).port}/api/museion`;
  const post = async (who: string, path: string, body: object) => { const r = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${who}` }, body: JSON.stringify(body) }); const j: any = await r.json(); if (!r.ok) throw new Error(`${path}: ${j.error}`); return j; };
  const paper = (o: object) => ({ kind: 'PAPER', discipline: 'earth', aiUse: 'Edited the wording of the introduction. None in data or analysis.', conflicts: 'None', ...o });
  const a = (await post('ada', '/papers', paper({ title: 'Example: winter cover crops and soil carbon over six seasons', abstract: 'Example paper for this lab. We measured soil carbon in 40 paired plots, with and without winter rye, over six seasons. Carbon rose in the covered plots, t(38) = 2.71, p = .010. The effect was smaller on sandy soil.', dataUrl: 'https://example.org/plots.csv', codeUrl: 'https://example.org/analysis' }))).paper.id;
  const marks = { methods: 'YES', data: 'YES', statistics: 'YES', claims: 'PARTLY', references: 'NOT_CHECKED' };
  await post('ben', `/papers/${a}/reviews`, { version: 1, marks, verdict: 'MINOR', strengths: 'Paired plots and six seasons are a strong design for this question.', problems: 'The summary says “carbon rose” without giving the size of the change. Table 3 has it, so please add it here.', conflicts: 'None', aiUse: 'None', signed: true });
  await post('cy', `/papers/${a}/reviews`, { version: 1, marks: { ...marks, claims: 'YES' }, verdict: 'SOUND', strengths: 'I reran the shared code on the shared data and got the same numbers.', problems: 'Only a small point: the plot map in Figure 1 is missing a scale bar.', conflicts: 'None', aiUse: 'None', signed: false });
  await post('ben', `/papers/${a}/replications`, { outcome: 'CONFIRMED', method: 'Repeated the comparison on 24 plots at a second site, with the same sampling depth and the same lab method.', result: 'Carbon rose by a similar amount, with a wider margin of error.', conflicts: 'None' });
  await post('cy', '/papers', paper({ title: 'Example: no effect of blue light on seedling height', kind: 'NULL_RESULT', discipline: 'biology', abstract: 'Example null result for this lab. We grew 120 seedlings under blue or white light for 21 days and found no difference in height, t(118) = 0.41, p = .683. We share this so others can skip or improve the test.' }));
  const mine = (await post('you', '/papers', paper({ title: 'Example: your own paper, with a question waiting', abstract: 'Example paper owned by the lab visitor, so you can see what an author sees when a reader asks a question before it is public to everyone else.' }))).paper.id;
  await post('ben', `/papers/${mine}/concerns`, { kind: 'DATA', signed: false, text: 'In Table 2, rows 5 to 13 repeat exactly in rows 41 to 49. Were these samples measured twice, or was a block pasted by mistake?' });
  await post('ben', '/profile', { open: true, headline: 'Example: soil and field trials', place: 'Example University', disciplines: ['earth', 'engineering'], skills: ['Field trials', 'Statistics'], helps: ['REVIEWER'] }).catch(e => console.log(e.message));
  // A project with an example instrument that sends a reading every few seconds, so the live view has something to show.
  await post('ada', '/profile', { headline: 'Example profile: fatigue testing of welded steel', disciplines: ['engineering'], skills: ['Fracture mechanics', 'Strain gauges'], helps: ['REVIEWER', 'COLLABORATOR'], open: true });
  const project = (await post('you', '/projects', { title: 'Example: bridge deck fatigue', question: 'Does freezing make small cracks in steel decks grow faster?', discipline: 'engineering' })).project;
  await post('ada', '/projects/join', { code: project.inviteCode });
  await post('you', `/projects/${project.id}/plan`, { expected: 'Cracks grow faster in the cold half of each cycle.', wrongIf: 'Growth per cycle is the same, within measurement error, at both temperatures.', method: 'Eight welded sections, six-hour freeze and thaw cycles, constant load. Strain and temperature logged every minute. Paired comparison across sections.' });
  for (const t of ['Calibrate gauge 3', 'Photograph section B before cycle 40']) await post('you', `/projects/${project.id}/tasks`, { text: t, who: names.ada });
  const { sourceId, key } = await post('you', `/projects/${project.id}/sources`, { kind: 'DEVICE', name: 'Strain gauge 3 (simulated)', unit: 'µε' });
  let k = 0;
  const strain = (i: number) => Number((412 + 28 * Math.sin(i / 14) + i * 0.05 + 3 * Math.sin(i * 7.3)).toFixed(2));
  const send = (readings: object[]) => fetch(`${base}/ingest/${sourceId}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Museion-Key': key }, body: JSON.stringify({ readings }) });
  for (let b = 0; b < 12; b++) await send(Array.from({ length: 15 }, () => ({ t: Date.now() - (180 - k) * 15_000, v: strain(k++) })));
  await post('you', `/projects/${project.id}/figures`, { title: 'Strain over the first cycles', sourceId, drop: 'OUTLIERS', smooth: 5 });
  setInterval(() => void send([{ v: strain(k++) }]).catch(() => {}), 4000).unref();
  await post('ada', '/requests', { kind: 'QUESTION', discipline: 'physics', title: 'Example: why does steel crack if it is stronger than ice?', detail: 'I saw water split a steel pipe last winter and want to understand how.' });
  await post('ben', '/requests', { kind: 'REPLICATION', discipline: 'biology', title: 'Example: repeat our seedling study', detail: 'Ten days, two lamps and 120 seeds. We will send the full method and seed.', skills: ['Plant growth'] });
  return app;
}
