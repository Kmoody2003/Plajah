import test from 'node:test';
import assert from 'node:assert/strict';
import { carveHiddenRoads, designHiddenRoad, findTunnelShortcut, routeWay, STEP } from '../src/secrets/hiddenRoads';

// a round hill 200 m high at the origin, flat land at 20 m around it
const hill = (x: number, z: number): number => 20 + 200 * Math.exp(-(x * x + z * z) / (2 * 260 * 260));

test('the surveyor contours round a hill instead of going straight over it, and holds the grade', () => {
  const way = routeWay([-1200, 0], [1200, 0], hill, 0.08);
  const far = Math.max(...way.map((p) => Math.abs(p[1])));
  assert.ok(far > 250, `swung wide of the summit: ${far.toFixed(0)} m off the line`);
  const r = designHiddenRoad({ id: 't', name: 'Test', surface: 'paved', half: 3.4, speed: 60, way: [[-1200, 0], [1200, 0]] }, hill);
  let mg = 0; for (let i = 1; i < r.y.length; i++) mg = Math.max(mg, Math.abs(r.y[i] - r.y[i - 1]) / STEP);
  assert.ok(mg <= 0.1001, `grade ${mg}`);
  const worst = Math.max(...r.y.map((y, i) => Math.abs(y - r.ground[i])));
  assert.ok(worst < 15, `the road rides the land: worst cut or fill ${worst.toFixed(1)} m`);
  assert.equal(r.tunnels.length, 0);
});

test('a bored span straight through the hill is a tunnel with real cover; the ends meet the land', () => {
  const r = designHiddenRoad({ id: 'b', name: 'Bore', surface: 'paved', half: 3.4, speed: 60, straight: true, way: [[-900, 0], [-500, 0], [500, 0], [900, 0]], tunnels: [[1, 2]] }, hill);
  assert.equal(r.tunnels.length, 1);
  const t = r.tunnels[0];
  assert.ok((t.to - t.from) * STEP > 500, `bore ${(t.to - t.from) * STEP} m`);
  const mid = (t.from + t.to) >> 1;
  assert.ok(r.ground[mid] - r.y[mid] > 150, 'deep under the summit');
  assert.ok(r.lid[mid].length === 9 && r.lid[0].length === 0, 'the lid samples the ground over the tunnel only');
  assert.ok(Math.abs(r.y[0] - hill(-900, 0)) < 0.5);
});

// a long steep spur running north to a tip at z = 150: a road across it winds round the tip
const spur = (x: number, z: number): number => 20 + 300 * Math.exp(-(x * x) / (2 * 90 * 90)) / (1 + Math.exp((z - 150) / 40));

test('a road that winds round the end of a spur gets a secret shortcut tunnel through it', () => {
  const r = designHiddenRoad({ id: 'w', name: 'Winding Road', surface: 'paved', half: 3.4, speed: 60, way: [[-500, -300], [500, -300]] }, spur);
  assert.ok(Math.max(...r.xz.map((p) => p[1])) > 150, 'went round the tip');
  const sc = findTunnelShortcut(r, spur, 'w-t', 'Winding Tunnel');
  assert.ok(sc, 'found one');
  const t = designHiddenRoad(sc!, spur);
  assert.ok(t.tunnels.length === 1 && (t.tunnels[0].to - t.tunnels[0].from) * STEP > 100, JSON.stringify(t.tunnels));
  assert.ok(Math.abs(t.y[0] - sc!.y0!) < 0.01 && Math.abs(t.y[t.y.length - 1] - sc!.y1!) < 0.01, 'the portals meet the road');
});

test('grading: a bench at the road surface under the open road; only a narrow cutting under the tunnel', () => {
  const W = 400, H = 400, mpp = 6, heights = new Float32Array(W * H);
  const at = (x: number, z: number) => [Math.round(x / mpp + W / 2), Math.round(z / mpp + H / 2)];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) heights[j * W + i] = hill((i - W / 2) * mpp, (j - H / 2) * mpp);
  const r = designHiddenRoad({ id: 'b', name: 'Bore', surface: 'paved', half: 3.4, speed: 60, straight: true, way: [[-900, 0], [-500, 0], [500, 0], [900, 0]], tunnels: [[1, 2]] }, hill);
  const flat = carveHiddenRoads(heights, W, H, mpp, [r]);
  const [ci, cj] = at(-780, 0), k = cj * W + ci, i780 = Math.round((780 - 0) / STEP) - Math.round(0);
  assert.equal(flat[k], 1);
  const near = r.xz.reduce((b, p, q) => (Math.abs(p[0] + 780) < Math.abs(r.xz[b][0] + 780) ? q : b), 0);
  assert.ok(Math.abs(heights[k] - r.y[near]) < 0.6, `bench ${heights[k].toFixed(2)} vs road ${r.y[near].toFixed(2)} (${i780})`);
  // over the tunnel: the centre is cut to road level, 30 m to the side the hill is untouched
  const [mi, mj] = at(0, 0), [si, sj] = at(0, 30);
  assert.ok(Math.abs(heights[mj * W + mi] - r.y[(r.tunnels[0].from + r.tunnels[0].to) >> 1]) < 1);
  assert.ok(Math.abs(heights[sj * W + si] - hill(0, (sj - H / 2) * mpp)) < 0.01, 'the hill beside the tunnel is left alone');
});

test('a hidden road goes round ground it must keep off (a race track)', () => {
  const flat = () => 20, keepOff = (x: number, z: number) => Math.abs(x) < 60 && z > -400 && z < 5000;   // a track across the straight way, open past z = -400
  const way = routeWay([-1200, 0], [1200, 0], flat, 0.1, keepOff);
  assert.ok(way.some((p) => p[1] < -380), 'it goes round the end');
  for (let i = 0; i + 1 < way.length; i++) for (let t = 0; t <= 1; t += 0.02) {
    const x = way[i][0] + (way[i + 1][0] - way[i][0]) * t, z = way[i][1] + (way[i + 1][1] - way[i][1]) * t;
    assert.ok(!(Math.abs(x) < 45 && z > -385), `on the track at ${Math.round(x)}, ${Math.round(z)}`);
  }
});
