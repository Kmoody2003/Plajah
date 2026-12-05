import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addReading, ageStatus, estimatedMaxHr, finishRecording, parseBirthDate, parseHeartRate, sessionsFromDeviceLog,
  startRecording, zoneFor,
} from '../services/health/healthCore';
import { createHealthStore, memoryBackend, type KeyValue } from '../services/health/healthStore';
import { androidBleSource, readPacket, webBluetoothSource, type HeartRateReading, type SensorState } from '../services/health/heartRateSource';

const NOW = Date.UTC(2026, 11, 4, 12);
const DAY = 86400000;

function kv(): KeyValue & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => { map.set(k, v); }, removeItem: (k) => { map.delete(k); } };
}

test('age gate matches the rules: unknown and any sign of a minor stay out', () => {
  const age = (priv: object, pub: object = {}) => ageStatus(pub, priv, NOW);
  assert.equal(age({}), 'unknown');
  assert.equal(age({ birthYear: '1990' }), 'unknown');
  assert.equal(age({ birthYear: 2007 }), 'adult');
  assert.equal(age({ birthYear: 2008 }), 'underage');
  assert.equal(age({ dateOfBirth: NOW - 6580 * DAY }), 'adult');
  assert.equal(age({ dateOfBirth: NOW - 6560 * DAY }), 'underage');
  assert.equal(age({ dateOfBirth: Date.UTC(1950, 0, 1) }), 'adult');
  assert.equal(age({ birthYear: 2012, dateOfBirth: Date.UTC(1980, 0, 1) }), 'underage');
  assert.equal(age({ dateOfBirth: Date.UTC(1980, 0, 1) }, { birthYear: 2012 }), 'underage');
  assert.equal(age({ birthYear: 1990 }, { isChild: true }), 'child');
  assert.equal(age({ birthYear: 1990 }, { accountType: 'CHILD' }), 'child');
  assert.equal(age({ birthYear: 1990, guardianUid: 'p' }), 'child');
  assert.equal(age({ birthYear: 1990, provisionedByTeacherUid: 't' }), 'child');
});

test('birth date input accepts real past dates only', () => {
  assert.equal(parseBirthDate('1990-02-28', NOW), Date.UTC(1990, 1, 28, 12));
  for (const bad of ['', '1990-02-30', '2030-01-01', '1899-01-01', '28/02/1990']) assert.equal(parseBirthDate(bad, NOW), null, bad);
});

test('heart rate packet: 8 and 16 bit, contact and energy flags, truncated packets', () => {
  assert.deepEqual(parseHeartRate([0x00, 72]), { bpm: 72 });
  assert.deepEqual(parseHeartRate([0x01, 0x2c, 0x01]), { bpm: 300 });
  assert.deepEqual(parseHeartRate([0x06, 80]), { bpm: 80, contact: true });
  assert.deepEqual(parseHeartRate([0x04, 80]), { bpm: 80, contact: false });
  assert.deepEqual(parseHeartRate([0x08, 80, 0x10, 0x00]), { bpm: 80, energyKj: 16 });
  assert.deepEqual(parseHeartRate([0x10, 80, 0x00, 0x04]), { bpm: 80 }); // RR intervals ignored
  assert.equal(parseHeartRate([0x00]), null);
  assert.equal(parseHeartRate([0x01, 80]), null);
});

test('noise and lost skin contact never reach the screen', () => {
  const seen: number[] = [];
  const on = { reading: (r: HeartRateReading) => seen.push(r.bpm), state: () => {} };
  for (const packet of [[0x04, 90], [0x00, 0], [0x00, 255], [0x00, 91]]) readPacket(packet, on, 1);
  assert.deepEqual(seen, [91]);
});

test('zones come from the share of maximum heart rate', () => {
  assert.equal(estimatedMaxHr(40), 180);
  assert.deepEqual([89, 90, 126, 144, 162].map((b) => zoneFor(b, 180).id), [0, 1, 3, 4, 5]);
});

test('a recording downsamples, times zones and skips dropouts', () => {
  let r = startRecording({ source: 'vigor', classId: 'full:x', title: 'Full Body', sensor: 'demo', maxHr: 200 }, NOW);
  for (let s = 1; s <= 20; s++) r = addReading(r, 130, NOW + s * 1000);
  r = addReading(r, 170, NOW + 80_000); // after a minute of silence
  const done = finishRecording(r, NOW + 90_000);
  assert.equal(done.zoneSeconds![2], 19); // 65% of 200
  assert.equal(done.zoneSeconds![4], 0);
  assert.equal(done.maxBpm, 170);
  assert.equal(done.avgBpm, 132);
  assert.deepEqual(done.series!.map((p) => p.t), [0, 5, 10, 15, 20, 80]);
  assert.equal(done.endedAt - done.startedAt, 90_000);
});

test('a class logged without a sensor carries no heart rate fields', () => {
  const s = finishRecording(startRecording({ source: 'vigor', title: 'Legs', sensor: 'web-bluetooth', maxHr: 190 }, NOW), NOW);
  assert.equal(s.sensor, 'none');
  assert.ok(!('avgBpm' in s) && !('series' in s) && !('classId' in s));
});

test('the device workout log converts with stable ids', () => {
  const raw = JSON.stringify([{ date: '2026-12-01', exercises: [{ name: 'Squat', sets: [{ reps: 10, weight: 50 }] }] }, { date: '2026-12-02', exercises: [] }]);
  const list = sessionsFromDeviceLog(raw);
  assert.deepEqual(list.map((s) => s.id), ['log-2026-12-01']);
  assert.deepEqual(sessionsFromDeviceLog('nonsense'), []);
  assert.deepEqual(sessionsFromDeviceLog(null), []);
});

const session = (id: string, startedAt = NOW) => ({ id, source: 'fitness' as const, title: 'Workout', startedAt, endedAt: startedAt, sensor: 'none' as const });

test('store: birth date, then consent, then ready; withdrawing keeps the records', async () => {
  const { backend, data } = memoryBackend();
  const store = createHealthStore('u', backend, kv(), () => NOW);
  let changes = 0;
  store.subscribe(() => changes++);
  assert.equal((await store.gate()).state, 'needs-birthdate');
  await assert.rejects(store.declareBirthDate('not a date'));
  assert.equal((await store.declareBirthDate('1986-06-01')).state, 'needs-consent');
  await store.grantConsent();
  const ready = await store.gate();
  assert.ok(ready.state === 'ready' && ready.maxHr === estimatedMaxHr(40) && !ready.maxHrIsOwn);
  await store.setMaxHr(191);
  await assert.rejects(store.setMaxHr(20));
  assert.deepEqual(await store.gate(), { state: 'ready', maxHr: 191, maxHrIsOwn: true });
  await store.save(session('a'));
  await store.withdrawConsent();
  assert.equal((await store.gate()).state, 'needs-consent');
  assert.equal(data.sessions.size, 1);
  assert.ok(changes >= 5);
});

test('store: an old consent version asks again', async () => {
  const { backend, data } = memoryBackend({ priv: { birthYear: 1990 } });
  data.consent = { version: 'older', grantedAt: 1 };
  assert.equal((await createHealthStore('u', backend, kv(), () => NOW).gate()).state, 'needs-consent');
});

test('store: a dropped network keeps the session on the device and sends it later', async () => {
  const { backend, data } = memoryBackend({ priv: { birthYear: 1990 } });
  const local = kv();
  const store = createHealthStore('u', backend, local, () => NOW);
  data.offline = true;
  assert.equal((await store.gate()).state, 'unavailable');
  assert.equal(await store.save(session('a')), 'on-device');
  assert.equal(store.pendingCount(), 1);
  data.offline = false;
  assert.equal(await store.flushPending(), 0);
  assert.equal(data.sessions.size, 1);
  assert.equal(await store.save(session('b', NOW + 1)), 'synced');
  assert.deepEqual((await store.list()).map((s) => s.id), ['b', 'a']);
});

test('store: export holds everything; delete all leaves nothing, on account or device', async () => {
  const { backend, data } = memoryBackend({ priv: { birthYear: 1990 } });
  const local = kv();
  const store = createHealthStore('u', backend, local, () => NOW);
  await store.grantConsent();
  await store.save(session('a'));
  await store.save(session('b'));
  await store.remove('a');
  assert.equal(JSON.parse(await store.exportJson()).sessions.length, 1);
  store.keepDraft(startRecording({ source: 'fitness', title: 'W', sensor: 'demo', maxHr: 190 }, NOW));
  await store.deleteEverything();
  assert.equal(data.sessions.size, 0);
  assert.equal(data.consent, null);
  assert.equal(local.map.size, 0);
});

// A stand-in for a browser Bluetooth device: enough to prove the subscribe, reconnect and close paths.
test('web bluetooth source: reads packets, reconnects after a drop, closes cleanly', async () => {
  const characteristic = Object.assign(new EventTarget(), { startNotifications: async () => {}, stopNotifications: async () => {} });
  let connects = 0, disconnects = 0, filter: unknown;
  const device = Object.assign(new EventTarget(), {
    name: 'Strap',
    gatt: {
      connect: async () => { connects++; return { getPrimaryService: async () => ({ getCharacteristic: async () => characteristic }) }; },
      disconnect: () => { disconnects++; },
    },
  });
  const send = (bytes: number[]) => {
    const e = new Event('characteristicvaluechanged');
    Object.defineProperty(e, 'target', { value: { value: new DataView(new Uint8Array(bytes).buffer) } });
    characteristic.dispatchEvent(e);
  };
  const seen: number[] = [], states: SensorState[] = [];
  const connection = await webBluetoothSource({ requestDevice: async (o: unknown) => { filter = o; return device; } })
    .connect({ reading: (r) => seen.push(r.bpm), state: (s) => states.push(s) });
  assert.deepEqual(filter, { filters: [{ services: ['heart_rate'] }] });
  assert.equal(connection.label, 'Strap');
  send([0x00, 101]);
  device.dispatchEvent(new Event('gattserverdisconnected'));
  await new Promise((r) => setTimeout(r, 1200));
  send([0x00, 102]);
  assert.deepEqual(seen, [101, 102]); // one listener after reconnecting, not two
  assert.deepEqual(states, ['connected', 'reconnecting', 'connected']);
  assert.equal(connects, 2);
  await connection.close();
  send([0x00, 103]);
  device.dispatchEvent(new Event('gattserverdisconnected'));
  assert.deepEqual(seen, [101, 102]);
  assert.equal(disconnects, 1);
  assert.equal(states.length, 3);
});

test('android source: raw bytes reach the same parser; listeners are removed on close and on refusal', async () => {
  const listeners: Record<string, (e: any) => void> = {};
  let removed = 0, disconnected = 0, refuse = false;
  const plugin: any = {
    isAvailable: async () => ({ available: true }),
    connect: async () => { if (refuse) throw new Error('No sensor chosen.'); return { name: 'HRM' }; },
    disconnect: async () => { disconnected++; },
    addListener: async (event: string, cb: (e: any) => void) => { listeners[event] = cb; return { remove: async () => { removed++; } }; },
  };
  const seen: number[] = [];
  const on = { reading: (r: HeartRateReading) => seen.push(r.bpm), state: () => {} };
  const connection = await androidBleSource(plugin).connect(on);
  listeners.reading({ data: [0x01, 150, 0] });
  assert.deepEqual(seen, [150]);
  await connection.close();
  assert.deepEqual([removed, disconnected], [2, 1]);
  refuse = true;
  await assert.rejects(androidBleSource(plugin).connect(on), /No sensor/);
  assert.equal(removed, 4);
});
