// Apex railway structures (games/apex/src/structures/railStructures.ts): every bridge is held up at proper spans and ends on abutments, the big
// mountain viaducts are arches and trusses, the city viaduct stands on columns, every tunnel mouth has a portal, every road bridge has its abutments.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { layoutRail } from '../games/apex/src/sim/rail';
import { buildRoadGraph } from '../games/apex/src/sim/network';
import { featuresToSim } from '../games/apex/src/sim/data';
import { buildRailStructures, planRailStructures } from '../games/apex/src/structures/railStructures';
import { loadGenRoads, loadHeights, loadMap } from '../games/apex/tools/railData';
import * as THREE from 'three';

const haveMap = fs.existsSync(path.resolve(import.meta.dirname, '../public/games/apex/region/height2.u16'));

test('the real network: spans, types, portals and road-bridge abutments', { skip: !haveMap && 'no height map' }, () => {
  const data = featuresToSim(loadMap(), loadGenRoads()), net = layoutRail(data.rails, data.stations, loadHeights(), buildRoadGraph(data.roads));
  const plan = planRailStructures(net);
  const byLine = (name: string) => plan.bridges.filter((b) => net.lines[b.line].name.startsWith(name));
  // the canyon viaduct (deck 150 m over the floor) is a truss; the scenic lines have arch viaducts; the crosstown's viaduct is a city viaduct
  assert.ok(byLine('Finger Lake & Canyon').some((b) => b.type === 'truss' && b.height > 100), 'canyon truss');
  assert.ok([...byLine('Superior Scenic'), ...byLine('Finger Lake & Canyon')].some((b) => b.type === 'arch'), 'an arch viaduct');
  assert.ok(byLine('Ironport Crosstown').some((b) => b.type === 'city' && (b.to - b.from) * 10 > 500), 'city viaduct');
  assert.ok(plan.arches.length > 10 && plan.beams.length > 100, `arches ${plan.arches.length}, truss members ${plan.beams.length}`);
  // spans: no gap between supports longer than the type allows (abutments count as supports; NYC 'city' El portal bents straddle the carriageway laterally!)
  for (const b of plan.bridges) {
    const P = net.lines[b.line].profile, lim = b.type === 'truss' ? 75 : b.type === 'city' ? 40 : 52;
    const tol = b.type === 'city' ? 9.0 : 0.5;
    const sup = [
      P.cum[b.from],
      ...plan.piers
        .map((p) => {
          let bestI = -1, bestD = tol;
          for (let i = b.from; i <= b.to; i++) {
            const d = Math.hypot(P.pts[i][0] - p.x, P.pts[i][1] - p.z);
            if (d < bestD) { bestD = d; bestI = i; }
          }
          return bestI >= 0 ? P.cum[bestI] : -1;
        })
        .filter((s) => s >= 0),
      P.cum[b.to],
    ].sort((x, y) => x - y);
    for (let k = 1; k < sup.length; k++) assert.ok(sup[k] - sup[k - 1] <= lim, `${net.lines[b.line].name} ${b.type} span ${(sup[k] - sup[k - 1]).toFixed(0)} m`);
    for (const p of plan.piers) assert.ok(p.y1 > p.y0, 'piers stand up');
  }
  const tunnels = net.lines.reduce((a, l) => a + l.profile.tunnels.length, 0);
  assert.equal(plan.portals.length, tunnels * 2, 'two portals per tunnel');
  assert.ok(plan.portals.some((p) => p.box) && plan.portals.some((p) => !p.box), 'box mouths under streets and arched portals');
  const roadOver = net.crossings.filter((c) => c.kind === 'roadOver').length;
  assert.ok(plan.walls.length >= plan.bridges.length * 6 + roadOver * 2, 'abutments, wing walls, road-bridge walls');
  // the meshes build, with finite positions
  const G = buildRailStructures(plan, { concrete: new THREE.MeshBasicMaterial(), steel: new THREE.MeshBasicMaterial() });
  let n = 0;
  G.traverse((o) => { const g = (o as THREE.Mesh).geometry; if (!g) return; const p = g.getAttribute('position'); for (let k = 0; k < p.count; k++) { assert.ok(Number.isFinite(p.getX(k) + p.getY(k) + p.getZ(k))); n++; } });
  assert.ok(n > 1000);
});
