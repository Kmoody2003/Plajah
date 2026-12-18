// replay cameras: the coast finder, the vista measure, the director's new shot vocabulary (heli, drone, action cam), its rhythm and cut-on-action
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ReplayTrack } from '../src/replayTrack';
import {
  MANUAL_SHOT_ORDER, SHOT_LABEL, cutOnAction, planBroadcastEdit, seawardSide, solveVistaAnchor, vistaFraction,
  type DirectorWorld, type ReplaySample,
} from '../src/replayDirector';

// a cliff road: a 20 m plateau west of x = 100, the lake (bed at -5, surface 2.5) east of it; the road runs north (+z) at x = 60
const coast: DirectorWorld = {
  groundY: (x) => (x > 100 ? -5 : 20),
  blocked2D: () => false,
  waterY: 2.5,
  sunDir: () => ({ x: 0.8, y: 0.25, z: 0.2 }),
};
const inland: DirectorWorld = { groundY: () => 20, blocked2D: () => false, waterY: 2.5 };

function drive(len: number, brakeAt?: number): ReplayTrack {
  const tr = new ReplayTrack();
  for (let t = 0; t <= len; t += 1 / 60) {
    const brake = brakeAt !== undefined && t > brakeAt && t < brakeAt + 1.2 ? 0.9 : 0;
    tr.record({ t, x: 60, y: 20.4, z: 30 * t, yaw: 0, pitch: 0, roll: 0, speed: 30, steerAngle: 0, brake, wetNight: 0, latSpeed: 0 });
  }
  return tr;
}

test('the coast finder: the water side of a car on a cliff road, and none inland', () => {
  assert.equal(seawardSide(coast, 60, 0, 0).side, 1);                  // heading north, l = +x = the lake
  assert.equal(seawardSide(coast, 60, 0, Math.PI).side, -1);           // heading south it is on the other hand
  assert.equal(seawardSide(inland, 60, 0, 0).side, 0);
  assert.equal(seawardSide({ ...coast, waterY: undefined }, 60, 0, 0).side, 0);
});

test('vista fraction: looking out over the lake is mostly water and its sky, looking inland is not', () => {
  const cam = new THREE.Vector3(40, 24, 0);
  const out = vistaFraction(coast, cam, new THREE.Vector3(400, 10, 0), 30);
  const back = vistaFraction(coast, cam, new THREE.Vector3(-400, 18, 0), 30);
  assert.ok(out >= 0.5, `seaward ${out}`);
  assert.ok(back < 0.1, `inland ${back}`);
});

test('a coast shot is placed so the lake fills the frame: the trackside camera stands landward, the heli over the water', () => {
  const tr = drive(8);
  const samples: ReplaySample[] = [];
  for (let k = 0; k < 7; k++) samples.push(tr.sampleAt(1 + k * 0.6));
  const ts = solveVistaAnchor(coast, 'trackside', samples, 1, 0.4);
  assert.ok(ts, 'a landward trackside camera');
  assert.ok(ts!.start.x < 60, `trackside x ${ts!.start.x}`);
  const heli = solveVistaAnchor(coast, 'heli', samples, 1, 0.4);
  assert.ok(heli, 'a heli over the water');
  assert.ok(heli!.start.x > 100 && heli!.start.y > 2.5 + 6, `heli at ${heli!.start.toArray()}`);
  assert.equal(solveVistaAnchor(inland, 'trackside', samples, 1, 0.4), null, 'no lake, no vista shot');
});

test('the director: new shot types, coast shots every few cuts, never the same camera twice running', () => {
  const tr = drive(120);
  const len = tr.length;
  for (const style of ['gt', 'forza', 'auteur'] as const) {
    const shots = planBroadcastEdit(len, style, (t) => tr.sampleAt(t), () => [], coast);
    assert.ok(shots.length > 15, `${style}: ${shots.length} shots`);
    for (let i = 1; i < shots.length; i++) assert.notEqual(shots[i].type, shots[i - 1].type, `${style} repeat at ${i}`);
    const scenic = shots.filter((s) => s.scenic);
    assert.ok(scenic.length >= shots.length / 5, `${style}: ${scenic.length} coast shots of ${shots.length}`);
    let gap = 0, worst = 0;
    for (const s of shots) { gap = s.scenic ? 0 : gap + 1; worst = Math.max(worst, gap); }
    assert.ok(worst <= 5, `${style}: ${worst} cuts without the coast`);
    const types = new Set(shots.map((s) => s.type));
    for (const t of ['heli', 'drone', 'dashcam'] as const) assert.ok(types.has(t), `${style} uses ${t}`);
    for (const s of shots.slice(0, -1)) assert.ok(s.t1 > s.t0 + 1.2, `${style}: a ${(s.t1 - s.t0).toFixed(2)} s shot`);
  }
  const plain = planBroadcastEdit(len, 'gt', (t) => tr.sampleAt(t), () => [], inland);
  assert.equal(plain.filter((s) => s.scenic).length, 0, 'inland: no coast shots');
});

test('cut on action: a cut near a braking onset moves onto it', () => {
  const tr = drive(10, 4.3);
  const t1 = cutOnAction(4.0, 2, tr.length, (t) => tr.sampleAt(t));
  assert.ok(Math.abs(t1 - 4.35) < 0.11, `cut at ${t1}`);
  assert.equal(cutOnAction(7.0, 2, tr.length, (t) => tr.sampleAt(t)), 7.0, 'no event near: unchanged');
});

test('manual cameras: every type has a key (1-9, 0) and a HUD label', () => {
  assert.equal(MANUAL_SHOT_ORDER.length, 10);
  for (const t of MANUAL_SHOT_ORDER) assert.ok(SHOT_LABEL[t]);
  for (const t of ['heli', 'drone', 'dashcam'] as const) assert.ok(MANUAL_SHOT_ORDER.includes(t));
});
