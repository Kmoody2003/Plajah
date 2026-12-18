// node ./node_modules/tsx/dist/cli.mjs --test games/apex/tests/carInterior.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { buildInteriorParts, fitArch, measureShell, travelClearRadius, hwAt, topAt, interiorClassOf } from '../src/carInterior';

const ROOT = new URL('../../../', import.meta.url);

/** the shell's geometry straight from a game-ready GLB (uncompressed, one buffer) */
function readShell(id: string, lod = 'lod1'): THREE.BufferGeometry[] | null {
  const f = new URL(`public/games/apex/car/${id}_hy/${lod}.glb`, ROOT);
  if (!fs.existsSync(f)) return null;
  const b = fs.readFileSync(f);
  const len = b.readUInt32LE(12);
  const j = JSON.parse(b.subarray(20, 20 + len).toString());
  const bin = b.subarray(20 + len + 8);
  const acc = (i: number): Float32Array | Uint32Array | Uint16Array => {
    const a = j.accessors[i], bv = j.bufferViews[a.bufferView], off = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const n = a.count * ({ SCALAR: 1, VEC2: 2, VEC3: 3 } as Record<string, number>)[a.type];
    const T = a.componentType === 5126 ? Float32Array : a.componentType === 5125 ? Uint32Array : Uint16Array;
    return new T(bin.buffer.slice(bin.byteOffset + off, bin.byteOffset + off + n * T.BYTES_PER_ELEMENT));
  };
  const out: THREE.BufferGeometry[] = [];
  for (const m of j.meshes) for (const p of m.primitives) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(acc(p.attributes.POSITION) as Float32Array, 3));
    if (p.indices !== undefined) g.setIndex(new THREE.BufferAttribute(acc(p.indices), 1));
    out.push(g);
  }
  return out;
}
const spec = (id: string) => JSON.parse(fs.readFileSync(new URL(`games/apex/car/${id}/spec.json`, ROOT), 'utf8'));

test('travel clearance: the crown clears full bump, the sides the tyre itself', () => {
  const R = 0.33;
  assert.ok(Math.abs(travelClearRadius(Math.PI / 2, R) - (R + 0.16 + 0.025)) < 1e-3);
  assert.ok(Math.abs(travelClearRadius(0, R) - (R + 0.025)) < 1e-3);
  assert.ok(Math.abs(travelClearRadius(Math.PI, R) - (R + 0.025)) < 1e-3);
});

test('classes', () => {
  assert.equal(interiorClassOf('apex_tcr'), 'track');
  assert.equal(interiorClassOf('solstice'), 'gt');
  assert.equal(interiorClassOf('ironhide'), 'muscle');
  assert.equal(interiorClassOf('nexis_strada'), 'street');
});

for (const id of ['apex_tcr', 'solstice', 'ironhide', 'nexis_strada', 'titan_fx4']) {
  test(`${id}: liners fit the arch, the cabin stays inside the shell`, (t) => {
    const geos = readShell(id);
    if (!geos) { t.skip('no shell on disk'); return; }
    const s = spec(id), W = s.wheels;
    const P = measureShell(geos, [W.frontZ, W.rearZ]);
    // the arch: the lip is found round the top of each wheel, and the tub never sits inside the travel envelope's lip
    const f = fitArch(P, { front: true, left: true, x: W.frontX, z: W.frontZ, hubY: W.centreY, R: W.tyreR, halfW: 0.13 });
    assert.ok(f.lip.every((r) => r > W.tyreR * 0.75 && r < 0.95), `lip ${f.lip.map((r) => r.toFixed(2))}`);
    assert.ok(f.xIn <= Math.max(0.26, W.frontX - 0.5), 'bulkhead inboard of the suspension pickups');
    const parts = buildInteriorParts({ id, probe: P, wheels: W, cabin: s.cabin, accent: Number(s.accent ?? s.paint ?? 0xb9531a) });
    for (const g of [parts.soft, parts.hard, parts.fill, parts.wheel, parts.driver]) {
      assert.ok(g, 'every part built');
      const p = g!.getAttribute('position').array as Float32Array;
      assert.ok(p.every(Number.isFinite), 'finite positions');
    }
    // no cabin vertex outside the skin (with the clamp margin) where the shell is known
    const p = parts.hard!.getAttribute('position') as THREE.BufferAttribute;
    let outside = 0;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), hw = hwAt(P, z, y), tp = topAt(P, z, x);
      // (a "top" well under the belt is a hole in the scan's skin, not a panel: the fit ignores those too)
      if ((hw === hw && Math.abs(x) > hw - 0.02) || (tp === tp && tp > parts.info.belt - 0.25 && y > tp - 0.015)) outside++;
    }
    assert.equal(outside, 0, `${outside} trim vertices outside the shell`);
    // the liner is never what a rising tyre meets first: it clears at least as much bump as the body's own arch lip
    assert.ok(parts.info.bumpRoom >= parts.info.lipRoom - 0.005, `liner bump room ${parts.info.bumpRoom} vs lip ${parts.info.lipRoom}`);
    const tris = parts.info.tris;
    assert.ok(tris.near < 16000, `near tris ${tris.near}`);
    assert.ok(tris.mid < 2500, `mid tris ${tris.mid}`);
    console.log(id, JSON.stringify(parts.info));
  });
}

test('every textured car builds its liners and cabin', (t) => {
  const dir = new URL('games/apex/car/', ROOT);
  const ids = fs.readdirSync(dir).filter((d) => fs.existsSync(new URL(`${d}/spec.json`, dir)) && spec(d).textured);
  let built = 0;
  for (const id of ids) {
    const geos = readShell(id);
    if (!geos) continue;
    const s = spec(id), W = s.wheels;
    const parts = buildInteriorParts({ id, probe: measureShell(geos, [W.frontZ, W.rearZ]), wheels: W, cabin: s.cabin, accent: Number(s.accent ?? s.paint ?? 0xb9531a), lean: true });
    for (const g of [parts.soft, parts.hard, parts.fill, parts.wheel, parts.driver]) assert.ok(g && (g.getAttribute('position').array as Float32Array).every(Number.isFinite), `${id}: finite parts`);
    assert.ok(parts.info.bumpRoom >= parts.info.lipRoom - 0.005, `${id}: liner bump room ${parts.info.bumpRoom} vs lip ${parts.info.lipRoom}`);
    built++;
  }
  if (!built) t.skip('no shells on disk');
  else console.log('built', built, 'of', ids.length);
});
