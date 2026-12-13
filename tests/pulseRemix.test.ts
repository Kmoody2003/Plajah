// Pulse 8.3 "Remix this song yourself": the window, the conversion, and the server route.
// Run: npx tsx --test tests/pulseRemix.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import {
  PULSE_REMIX_EARLY_MS, PULSE_REMIX_GRACE_MS, buildPulseRemixProject, checkRemixWindow, formatRemixCountdown,
  parseRemixTicket, rebuildPulseSong, remixProjectId, songWindow,
} from '../services/pulse/remix';
import { planSet } from '../services/pulse/schedule';
import { generatePulseTrack } from '../services/pulse/trackGenerator';
import { deserializeGroove, serializeGroove, type GrooveDoc } from '../services/melos/beats/grooveDoc';
import { createPulseRemixRouter } from '../routes/pulseRemix';

/** Notes in a project: instrument clips plus the pad instruments' pitch-roll notes, section by section. */
function projectNoteCount(doc: GrooveDoc): number {
  let n = doc.arrangement.filter((t) => t.kind === 'instrument').flatMap((t) => t.clips.flatMap((c) => c.notes ?? [])).length;
  const scenes = new Map((doc.scenes ?? []).map((s) => [s.id, s]));
  for (const sec of doc.sections ?? []) {
    for (const pid of Object.values(scenes.get(sec.sceneId)?.slots ?? {})) {
      const pat = doc.patterns.find((p) => p.id === pid);
      if (!pat?.melo) continue;
      const reps = Math.round((sec.bars * 16) / pat.length);
      for (const row of Object.values(pat.melo)) for (const notes of Object.values(row)) n += notes.length * reps;
    }
  }
  return n;
}

const HOUR = Date.UTC(2026, 11, 4, 20); // Peak Time
const SET = planSet(HOUR);
const PLAN = SET.tracks[1];
const START = HOUR + Math.round(PLAN.startSec * 1000);
const END = HOUR + Math.round((PLAN.startSec + PLAN.durationSec) * 1000);
const TICKET = { hourMs: HOUR, index: 1, deviceSeed: 0x1234abcd, ephemeralSalt: 0x0badf00d };

// ── The window ───────────────────────────────────────────────────────────────────

test('the grace window is one constant of ten minutes', () => {
  assert.equal(PULSE_REMIX_GRACE_MS, 10 * 60_000);
});

test('the window follows the schedule: start, end, end + grace', () => {
  const w = songWindow(HOUR, 1)!;
  assert.equal(w.startMs, START);
  assert.equal(w.endMs, END);
  assert.equal(w.closesAtMs, END + PULSE_REMIX_GRACE_MS);
  assert.equal(w.plan.seed, PLAN.seed);
});

test('open while the song plays', () => {
  assert.equal(checkRemixWindow(TICKET, START + 1).ok, true);
  assert.equal(checkRemixWindow(TICKET, Math.round((START + END) / 2)).ok, true);
  assert.equal(checkRemixWindow(TICKET, END).ok, true);
});

test('open through the grace window after the song ends, to the millisecond', () => {
  assert.equal(checkRemixWindow(TICKET, END + PULSE_REMIX_GRACE_MS - 1).ok, true);
  assert.equal(checkRemixWindow(TICKET, END + PULSE_REMIX_GRACE_MS).ok, true);
});

test('closed for good one millisecond after the grace window', () => {
  const c = checkRemixWindow(TICKET, END + PULSE_REMIX_GRACE_MS + 1);
  assert.equal(c.ok, false);
  assert.equal('reason' in c && c.reason, 'closed');
  assert.equal(checkRemixWindow(TICKET, END + 24 * 3_600_000).ok, false);
});

test('a song that has not played yet cannot be claimed (small lead allowed for the DJ blend)', () => {
  assert.equal(checkRemixWindow(TICKET, START - PULSE_REMIX_EARLY_MS + 1).ok, true);
  const c = checkRemixWindow(TICKET, START - PULSE_REMIX_EARLY_MS - 1);
  assert.equal('reason' in c && c.reason, 'not-started');
});

test('unknown songs and malformed tickets are refused', () => {
  assert.equal(songWindow(HOUR + 1, 0), null);
  assert.equal(songWindow(HOUR, 99), null);
  const c = checkRemixWindow({ hourMs: HOUR, index: 99 }, START);
  assert.equal('reason' in c && c.reason, 'unknown-song');
  assert.equal(parseRemixTicket(null), null);
  assert.equal(parseRemixTicket({ hourMs: HOUR + 5, index: 0 }), null);
  assert.equal(parseRemixTicket({ hourMs: HOUR, index: -1 }), null);
  assert.equal(parseRemixTicket({ hourMs: HOUR, index: 1, deviceSeed: -3 }), null);
  assert.equal(parseRemixTicket({ hourMs: HOUR, index: 1, ephemeralSalt: 1.5 }), null);
  assert.deepEqual(parseRemixTicket({ ...TICKET, extra: 'x' }), TICKET);
  assert.deepEqual(parseRemixTicket({ hourMs: String(HOUR), index: '2' }), { hourMs: HOUR, index: 2 });
});

test('countdown reads m:ss', () => {
  assert.equal(formatRemixCountdown(600_000), '10:00');
  assert.equal(formatRemixCountdown(61_200), '1:02');
  assert.equal(formatRemixCountdown(-5), '0:00');
});

// ── The conversion ───────────────────────────────────────────────────────────────

test('the rebuilt song is the exact song the player composed, unique section included', () => {
  const onAir = generatePulseTrack(PLAN, { deviceSeed: TICKET.deviceSeed, enableUniqueSection: true, ephemeralSalt: TICKET.ephemeralSalt, unrepeatable: true });
  const rebuilt = rebuildPulseSong(TICKET, PLAN);
  assert.equal(rebuilt.title, onAir.title);
  assert.deepEqual(rebuilt.notes, onAir.notes);
  assert.deepEqual(rebuilt.hits, onAir.hits);
  assert.equal(rebuilt.uniqueMoment?.momentSeed, onAir.uniqueMoment?.momentSeed);
  assert.ok(rebuilt.uniqueMoment, 'the listener section is there');
});

test('the project carries tempo, key, every part as its own track, arrangement and automation', () => {
  const { doc, origin, track } = buildPulseRemixProject(TICKET, PLAN, 'user-1', START + 1000);
  assert.equal(doc.id, remixProjectId(TICKET));
  assert.equal(doc.ownerId, 'user-1');
  assert.match(doc.name, /Pulse 8\.3 remix$/);
  assert.equal(doc.bpm, Math.round(track.bpm * 100) / 100);
  assert.deepEqual(doc.key, { tonic: PLAN.keyPc, scale: PLAN.scaleId });

  // MEKA: drums in Group A (and percussion in B, the club bass in C), one track per Group from the sections.
  const groups = doc.arrangement.filter((t) => t.songGroup !== undefined);
  assert.ok(groups.some((t) => t.songGroup === 0), 'drums play from MEKA Group A');
  const groupA = groups.find((t) => t.songGroup === 0)!;
  assert.ok(groupA.clips.length > 4, 'drum sections span the song');
  const lastClip = groupA.clips.at(-1)!;
  assert.ok(lastClip.startBeats + lastClip.lengthBeats <= track.bars * 4);
  assert.equal((doc.sections ?? []).reduce((n, s) => n + s.bars, 0), track.bars, 'the sections are the whole song');

  const inst = doc.arrangement.filter((t) => t.kind === 'instrument');
  const names = inst.map((t) => t.name).join(' | ');
  for (const part of ['Bass', 'Harmony / Chords', 'Lead / Hook', 'Pad / Atmosphere', 'Only Yours']) {
    assert.ok(names.includes(part), `${part} is a track (${names})`);
  }
  for (const t of inst) {
    assert.ok(t.instrument?.type, `${t.name} has a synth seat`);
    if (t.padOwned) continue; // the club bass plays from its pad (Group C patterns)
    const notes = t.clips.flatMap((c) => c.notes ?? []);
    assert.ok(notes.length > 0, `${t.name} has notes`);
  }
  assert.equal(projectNoteCount(doc), track.notes.length, 'every note of the song is in the project');
  if (track.automation.some((a) => a.target === 'cutoff')) {
    assert.ok(inst.some((t) => (t.automationLanes ?? []).length > 0), 'filter automation lanes');
  }
  assert.equal(origin.hourMs, HOUR);
  assert.equal(origin.title, track.title);
});

test('the project survives the Firestore round trip and fits in one document', () => {
  const { doc, origin } = buildPulseRemixProject(TICKET, PLAN, 'user-1', START);
  const stored = { ...serializeGroove(doc), pulseOrigin: origin };
  const bytes = Buffer.byteLength(JSON.stringify(stored));
  assert.ok(bytes < 900_000, `under the 1 MiB document cap (${bytes} B)`);
  const nested = (v: unknown): boolean => Array.isArray(v)
    ? v.some((x) => Array.isArray(x) || nested(x))
    : !!v && typeof v === 'object' && Object.values(v).some(nested);
  assert.equal(nested(stored), false, 'Firestore rejects arrays inside arrays');
  const back = deserializeGroove(JSON.parse(JSON.stringify(stored)));
  assert.ok(back);
  assert.equal(back!.arrangement.length, doc.arrangement.length);
});

test('conversion is deterministic: same ticket, same project', () => {
  const a = buildPulseRemixProject(TICKET, PLAN, 'u', 1).doc;
  const b = buildPulseRemixProject(TICKET, PLAN, 'u', 1).doc;
  const strip = (d: unknown) => JSON.stringify(d, (k, v) => (k === 'id' || k === 'patternId' || k === 'createdAt' || k === 'updatedAt' ? undefined : v));
  assert.equal(strip(a), strip(b));
});

// ── The route ────────────────────────────────────────────────────────────────────

async function withServer(nowMs: number, fn: (call: (body: unknown, uid?: string, anon?: boolean) => Promise<{ status: number; data: any }>, store: Map<string, Record<string, unknown>>) => Promise<void>) {
  const store = new Map<string, Record<string, unknown>>();
  const app = express();
  app.use(express.json());
  const authMiddleware = (req: any, res: any, next: any) => {
    if (!req.headers['x-uid']) return res.status(401).json({ error: 'Unauthorized' });
    req.uid = req.headers['x-uid']; req.isAnonymous = req.headers['x-anon'] === '1'; next();
  };
  app.use('/api/pulse/remix', createPulseRemixRouter({
    authMiddleware,
    now: () => nowMs,
    io: {
      get: async (p) => store.get(p) ?? null,
      createOnce: async (col, id, data) => {
        const p = `${col}/${id}`;
        if (store.has(p)) return 'exists';
        store.set(p, data);
        return 'created';
      },
    },
  }));
  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  try {
    await fn(async (body, uid, anon) => {
      const res = await fetch(`http://127.0.0.1:${port}/api/pulse/remix`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(uid ? { 'x-uid': uid } : {}), ...(anon ? { 'x-anon': '1' } : {}) },
        body: JSON.stringify(body),
      });
      return { status: res.status, data: await res.json() };
    }, store);
  } finally {
    server.close();
  }
}

test('route: signed-in claim inside the window writes the project to the user’s Chora Studio', async () => {
  await withServer(END + 60_000, async (call, store) => {
    const r = await call(TICKET, 'alice');
    assert.equal(r.status, 200);
    assert.equal(r.data.prodId, 'scratch_alice');
    assert.equal(r.data.grooveId, `pulse_${HOUR}_1`);
    assert.equal(r.data.alreadyClaimed, false);
    const prod = store.get('melosProductions/scratch_alice')!;
    assert.equal(prod.ownerUid, 'alice');
    assert.deepEqual(prod.memberUids, ['alice']);
    const groove = store.get(`melosProductions/scratch_alice/grooves/pulse_${HOUR}_1`) as any;
    assert.equal(groove.ownerId, 'alice');
    assert.equal(groove.pulseOrigin.index, 1);
    assert.ok(deserializeGroove(groove));

    // The TV sent only which song; the server-written record alone holds the whole song.
    const song = rebuildPulseSong(TICKET, PLAN);
    const inst = groove.arrangement.filter((t: any) => t.kind === 'instrument');
    assert.equal(projectNoteCount(groove), song.notes.length, 'every note');
    assert.ok(inst.every((t: any) => t.instrument?.type && t.instrument?.presetName), 'every instrument named');
    assert.ok(groove.patterns.length > 0 && groove.kit.some((p: any) => p.drumSynth), 'drum patterns and kit sounds');
    assert.equal(groove.bpm, Math.round(song.bpm * 100) / 100);

    // Tapping again opens the same project and never overwrites edits.
    groove.name = 'my edit';
    const again = await call(TICKET, 'alice');
    assert.equal(again.status, 200);
    assert.equal(again.data.alreadyClaimed, true);
    assert.equal((store.get(`melosProductions/scratch_alice/grooves/pulse_${HOUR}_1`) as any).name, 'my edit');
  });
});

test('route: after the window the server refuses with 410 and writes nothing', async () => {
  await withServer(END + PULSE_REMIX_GRACE_MS + 1, async (call, store) => {
    const r = await call(TICKET, 'bob');
    assert.equal(r.status, 410);
    assert.equal(r.data.reason, 'closed');
    assert.equal(store.size, 0);
  });
});

test('route: the client cannot buy time — a body with its own clock is ignored', async () => {
  await withServer(END + PULSE_REMIX_GRACE_MS + 1, async (call, store) => {
    const r = await call({ ...TICKET, nowMs: START, clientNow: START }, 'bob');
    assert.equal(r.status, 410);
    assert.equal(store.size, 0);
  });
});

test('route: signed-out and guest viewers are asked to sign in', async () => {
  await withServer(START + 1000, async (call, store) => {
    assert.equal((await call(TICKET)).status, 401);
    assert.equal((await call(TICKET, 'guest', true)).status, 403);
    assert.equal(store.size, 0);
  });
});

test('route: a scratch space owned by someone else is never written into', async () => {
  await withServer(START + 1000, async (call, store) => {
    store.set('melosProductions/scratch_carol', { ownerUid: 'mallory', memberUids: ['mallory'] });
    const r = await call(TICKET, 'carol');
    assert.equal(r.status, 409);
    assert.equal(store.size, 1);
  });
});

test('route: a song that has not aired, or a bad ticket, is refused', async () => {
  await withServer(HOUR, async (call) => {
    assert.equal((await call({ hourMs: HOUR, index: SET.tracks.length - 1 }, 'dave')).status, 400);
    assert.equal((await call({ hourMs: 'x', index: 0 }, 'dave')).status, 400);
  });
});
