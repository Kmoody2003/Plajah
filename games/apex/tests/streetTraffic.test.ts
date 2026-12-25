import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three/webgpu';
import { StreetTraffic, type TrafficStreet } from '../src/streetTraffic';
const J = (f: string): any => JSON.parse(fs.readFileSync(new URL('../../../public/games/apex/region/' + f, import.meta.url), 'utf8'));
let seed = 7; const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const roads: TrafficStreet[] = [...J('district_roads.json').roads, ...J('lumina_roads.json').roads].filter((r: any) => r.surface === 'paved' && r.civic !== 'track').map((r: any) => ({ xz: r.xz, half: r.half, speed: 12 }));
test('town traffic keeps to the streets, never jumps and keeps moving, on every new street district', () => {
  for (const [name, x, z] of [['civic', 5900, -1000], ['harbor', 7300, -2700], ['belle isle', -4900, 10050], ['lumina', -5300, 7300]] as const) {
    const t = new StreetTraffic(roads, () => 0, 14, rnd), player = { pos: new THREE.Vector3(x, 0, z), speedMps: 0 };
    let off = 0, frames = 0, moving = 0, jump = 0; const last = t.vehicles.map((v) => v.pos.clone()), trip = t.vehicles.map(() => 0);
    for (let k = 0; k < 60 * 60; k++) {
      t.update(1 / 60, player);
      t.vehicles.forEach((v, i) => { const d = Math.hypot(v.pos.x - last[i].x, v.pos.z - last[i].z), on = v.pos.y > -100 && last[i].y > -100; if (on && d < 60) { jump = Math.max(jump, d); trip[i] += d; } last[i].copy(v.pos);
        if (on && k % 30 === 0 && k > 300) { frames++; if (v.speedMps > 1) moving++; let b = 1e9; for (const r of roads) for (let q = 0; q + 1 < r.xz.length; q++) { const [ax, az] = r.xz[q]; if (Math.abs(ax - v.pos.x) > 60 || Math.abs(az - v.pos.z) > 60) continue; const ex = r.xz[q + 1][0] - ax, ez = r.xz[q + 1][1] - az, u = Math.max(0, Math.min(1, ((v.pos.x - ax) * ex + (v.pos.z - az) * ez) / (ex * ex + ez * ez || 1))); b = Math.min(b, Math.hypot(ax + ex * u - v.pos.x, az + ez * u - v.pos.z) - r.half); } if (b > 0.5) off++; } });
    }
    console.log(name, { cars: frames / 110, off: +(off / frames).toFixed(3), moving: +(moving / frames).toFixed(2), jump: +jump.toFixed(2), meanTrip: Math.round(trip.reduce((a, b) => a + b, 0) / 14) });
    assert.ok(frames > 110 * 8, name + ': cars are out'); assert.ok(off / frames < 0.02, name + ': off the street'); assert.ok(jump < 0.6, name + ': a jump'); assert.ok(moving / frames > 0.7, name + ': standing');
  }
});
